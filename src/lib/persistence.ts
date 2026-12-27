import type {
  AppSettings,
  GeoUnit,
  LivestockCategoryDef,
  Questionnaire,
  QuestionnaireVersion,
  ResearchProject,
} from '../types';

const MIRROR_KEY = 'kumaramit_dct_recovery_mirror_v1';

export interface RecoveryMirrorPayload {
  savedAt: string;
  projects: ResearchProject[];
  settings?: AppSettings;
  geoUnits: GeoUnit[];
  questionnaires: Questionnaire[];
  questionnaireVersions: QuestionnaireVersion[];
  livestockCategories?: LivestockCategoryDef[];
  responseCount: number;
}

/**
 * Dual-layer persistence helper:
 * IndexedDB (Dexie) is ALWAYS the primary relational database for unlimited survey data.
 * A compact JSON mirror is ALSO written to localStorage for critical structural metadata
 * (projects, active settings, geo units, forms, custom livestock categories) so that if
 * a browser ever evicts/corrupts IndexedDB on reopen, projects can be recovered immediately.
 */
export function saveRecoveryMirror(payload: RecoveryMirrorPayload): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const json = JSON.stringify(payload);
    // Keep safely under typical 5 MB localStorage quota
    if (json.length > 3_800_000) return false;
    localStorage.setItem(MIRROR_KEY, json);
    return true;
  } catch {
    return false;
  }
}

export function loadRecoveryMirror(): RecoveryMirrorPayload | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(MIRROR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecoveryMirrorPayload;
    if (!parsed || !Array.isArray(parsed.projects)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearRecoveryMirror(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(MIRROR_KEY);
    }
  } catch {
    // ignore
  }
}

export async function requestPersistentStorage(): Promise<{ supported: boolean; persisted: boolean }> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
      const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      if (already) return { supported: true, persisted: true };
      const granted = await navigator.storage.persist();
      return { supported: true, persisted: granted };
    }
    return { supported: false, persisted: false };
  } catch {
    return { supported: false, persisted: false };
  }
}

export async function isIndexedDbUsable(): Promise<{ ok: boolean; error?: string }> {
  if (typeof indexedDB === 'undefined') {
    return { ok: false, error: 'IndexedDB is not available in this browser context.' };
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('__kumaramit_healthcheck__', 1);
      req.onerror = () => resolve({ ok: false, error: req.error?.message || 'IndexedDB open blocked' });
      req.onsuccess = () => {
        try {
          req.result.close();
          indexedDB.deleteDatabase('__kumaramit_healthcheck__');
        } catch {
          // ignore cleanup failure
        }
        resolve({ ok: true });
      };
    } catch (e) {
      resolve({ ok: false, error: (e as Error).message });
    }
  });
}
