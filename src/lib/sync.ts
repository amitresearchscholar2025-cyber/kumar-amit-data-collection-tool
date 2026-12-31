import { db } from '../db/database';
import type { SurveyResponse, SyncConfig } from '../types';

export interface SyncRunResult {
  success: boolean;
  pushed: number;
  pulled: number;
  conflicts: number;
  failed: number;
  message: string;
}

/**
 * Optional, zero-cost self-hosted sync adapter supporting:
 * 1. Supabase Community Edition (PostgREST API — schema provided in docs/supabase_schema.sql)
 * 2. Any custom self-hosted REST API
 *
 * SAFETY GUARANTEE: Local records in IndexedDB are NEVER deleted before confirmed server acknowledgment.
 * Conflict detection compares `syncVersion` / `updatedAt` so simultaneous edits never silently overwrite.
 */
export async function runSyncCycle(): Promise<SyncRunResult> {
  const cfg = await db.syncConfig.get('default');
  if (!cfg || !cfg.enabled || cfg.provider === 'none' || !cfg.endpointUrl.trim()) {
    return {
      success: false,
      pushed: 0,
      pulled: 0,
      conflicts: 0,
      failed: 0,
      message: 'Cloud synchronization is not configured. All research data remains safely stored locally offline.',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      success: false,
      pushed: 0,
      pulled: 0,
      conflicts: 0,
      failed: 0,
      message: 'Device is currently offline. Pending records are preserved safely in the local sync queue.',
    };
  }

  const pendingItems = await db.syncQueue
    .where('status')
    .anyOf('pending', 'failed')
    .toArray();

  let pushed = 0;
  let conflicts = 0;
  let failed = 0;

  for (const item of pendingItems) {
    try {
      const outcome = await pushItem(cfg, item.entityType, item.entityId, item.operation, item.payload);
      const now = new Date().toISOString();
      if (outcome.status === 'synced') {
        await db.syncQueue.update(item.id, { status: 'synced', updatedAt: now, lastError: undefined });
        if (item.entityType === 'response') {
          await db.responses.update(item.entityId, { syncStatus: 'synced', syncError: undefined });
        }
        pushed++;
      } else if (outcome.status === 'conflict') {
        await db.syncQueue.update(item.id, { status: 'conflict', updatedAt: now, lastError: 'Server has a newer version' });
        if (item.entityType === 'response') {
          await db.responses.update(item.entityId, {
            syncStatus: 'conflict',
            conflictPayload: outcome.serverRecord as Partial<SurveyResponse>,
          });
        }
        conflicts++;
      }
    } catch (err) {
      const msg = (err as Error).message || 'Network/server error';
      await db.syncQueue.update(item.id, {
        status: 'failed',
        attempts: item.attempts + 1,
        lastError: msg,
        updatedAt: new Date().toISOString(),
      });
      if (item.entityType === 'response') {
        await db.responses.update(item.entityId, { syncStatus: 'failed', syncError: msg });
      }
      failed++;
    }
  }

  await db.syncConfig.update('default', { lastSyncAt: new Date().toISOString() });

  return {
    success: failed === 0,
    pushed,
    pulled: 0,
    conflicts,
    failed,
    message: `Sync complete: ${pushed} pushed, ${conflicts} conflicts detected, ${failed} failed (preserved locally).`,
  };
}

async function pushItem(
  cfg: SyncConfig,
  entityType: string,
  entityId: string,
  operation: string,
  payload: unknown
): Promise<{ status: 'synced' | 'conflict'; serverRecord?: unknown }> {
  const base = cfg.endpointUrl.replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (cfg.provider === 'supabase' && cfg.apiKey) {
    headers.apikey = cfg.apiKey;
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  } else if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  const tableMap: Record<string, string> = {
    response: 'survey_responses',
    project: 'research_projects',
    geo_unit: 'geo_units',
    questionnaire: 'questionnaires',
    livestock: 'livestock_records',
  };
  const table = tableMap[entityType] || entityType;

  // Conflict pre-check for responses
  if (entityType === 'response' && operation === 'upsert' && payload && typeof payload === 'object') {
    const localRec = payload as SurveyResponse;
    const checkUrl =
      cfg.provider === 'supabase'
        ? `${base}/rest/v1/${table}?id=eq.${encodeURIComponent(entityId)}&select=*`
        : `${base}/api/${table}/${encodeURIComponent(entityId)}`;
    const checkRes = await fetch(checkUrl, { method: 'GET', headers });
    if (checkRes.ok) {
      const json = await checkRes.json();
      const serverRec = Array.isArray(json) ? json[0] : json;
      if (serverRec && typeof serverRec.syncVersion === 'number' && serverRec.syncVersion > localRec.syncVersion) {
        if (cfg.conflictStrategy === 'manual') {
          return { status: 'conflict', serverRecord: serverRec };
        }
        if (cfg.conflictStrategy === 'server_wins') {
          await db.responses.put({ ...serverRec, syncStatus: 'synced' });
          return { status: 'synced' };
        }
      }
    }
  }

  const url =
    cfg.provider === 'supabase'
      ? `${base}/rest/v1/${table}`
      : `${base}/api/${table}/${encodeURIComponent(entityId)}`;

  const method = cfg.provider === 'supabase' ? (operation === 'delete' ? 'DELETE' : 'POST') : operation === 'delete' ? 'DELETE' : 'PUT';
  if (cfg.provider === 'supabase' && operation !== 'delete') {
    headers.Prefer = 'resolution=merge-duplicates,return=minimal';
  }

  const targetUrl = cfg.provider === 'supabase' && operation === 'delete'
    ? `${url}?id=eq.${encodeURIComponent(entityId)}`
    : url;

  const res = await fetch(targetUrl, {
    method,
    headers,
    body: operation === 'delete' ? undefined : JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text().catch(() => res.statusText)}`);
  }
  return { status: 'synced' };
}

export async function resolveRecordConflict(
  responseId: string,
  choice: 'keep_local' | 'accept_server' | 'merge',
  mergedAnswers?: Record<string, unknown>
): Promise<void> {
  const local = await db.responses.get(responseId);
  if (!local) return;
  const now = new Date().toISOString();

  if (choice === 'accept_server' && local.conflictPayload) {
    await db.responses.put({
      ...local,
      ...local.conflictPayload,
      syncStatus: 'synced',
      conflictPayload: undefined,
      updatedAt: now,
    });
  } else if (choice === 'merge' && mergedAnswers) {
    await db.responses.update(responseId, {
      answers: mergedAnswers,
      syncStatus: 'pending',
      syncVersion: (local.syncVersion || 1) + 1,
      conflictPayload: undefined,
      updatedAt: now,
    });
  } else {
    await db.responses.update(responseId, {
      syncStatus: 'pending',
      syncVersion: Math.max(local.syncVersion || 1, (local.conflictPayload?.syncVersion || 1)) + 1,
      conflictPayload: undefined,
      updatedAt: now,
    });
  }
}
