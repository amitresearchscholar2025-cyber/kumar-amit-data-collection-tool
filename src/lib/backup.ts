import { db, syncRecoveryMirrorFromDB } from '../db/database';
import type { BackupSnapshot } from '../types';
import { computeChecksum, generateId } from './security';

export interface BackupPayload {
  schemaVersion: number;
  app: string;
  exportedAt: string;
  scope: 'full' | 'project';
  projectId?: string;
  checksum?: string;
  data: {
    users?: unknown[];
    projects: unknown[];
    geoUnits: unknown[];
    questionnaires: unknown[];
    questionnaireVersions: unknown[];
    responses: unknown[];
    livestockCategories?: unknown[];
    livestockRecords?: unknown[];
    individualAnimals?: unknown[];
    attachments?: unknown[];
    samplingPlans: unknown[];
    qualityIssues: unknown[];
    auditLogs: unknown[];
    geoBoundaries: unknown[];
    sourceDocuments?: unknown[];
    sessions?: unknown[];
    settings?: unknown[];
  };
}

export async function createBackupSnapshot(
  type: BackupSnapshot['type'],
  name: string,
  projectId?: string
): Promise<BackupSnapshot> {
  const isProject = Boolean(projectId);
  const data = {
    users: isProject ? undefined : await db.users.toArray(),
    projects: isProject
      ? (await db.projects.get(projectId!)) ? [await db.projects.get(projectId!)] : []
      : await db.projects.toArray(),
    geoUnits: isProject
      ? await db.geoUnits.where('projectId').equals(projectId!).toArray()
      : await db.geoUnits.toArray(),
    questionnaires: isProject
      ? await db.questionnaires.where('projectId').equals(projectId!).toArray()
      : await db.questionnaires.toArray(),
    questionnaireVersions: isProject
      ? await db.questionnaireVersions.where('projectId').equals(projectId!).toArray()
      : await db.questionnaireVersions.toArray(),
    responses: isProject
      ? await db.responses.where('projectId').equals(projectId!).toArray()
      : await db.responses.toArray(),
    livestockCategories: isProject
      ? await db.livestockCategories.filter((c) => c.projectId === projectId || c.projectId === null).toArray()
      : await db.livestockCategories.toArray(),
    livestockRecords: isProject
      ? await db.livestockRecords.where('projectId').equals(projectId!).toArray()
      : await db.livestockRecords.toArray(),
    individualAnimals: isProject
      ? await db.individualAnimals.where('projectId').equals(projectId!).toArray()
      : await db.individualAnimals.toArray(),
    attachments: isProject
      ? await db.attachments.where('projectId').equals(projectId!).toArray()
      : await db.attachments.toArray(),
    samplingPlans: isProject
      ? await db.samplingPlans.where('projectId').equals(projectId!).toArray()
      : await db.samplingPlans.toArray(),
    qualityIssues: isProject
      ? await db.qualityIssues.where('projectId').equals(projectId!).toArray()
      : await db.qualityIssues.toArray(),
    auditLogs: isProject
      ? await db.auditLogs.where('projectId').equals(projectId!).toArray()
      : await db.auditLogs.toArray(),
    geoBoundaries: isProject
      ? await db.geoBoundaries.where('projectId').equals(projectId!).toArray()
      : await db.geoBoundaries.toArray(),
    sourceDocuments: isProject
      ? await db.sourceDocuments.where('projectId').equals(projectId!).toArray()
      : await db.sourceDocuments.toArray(),
    sessions: isProject ? undefined : await db.sessions.toArray(),
    settings: isProject ? undefined : await db.settings.toArray(),
  };

  const payload: BackupPayload = {
    schemaVersion: 3,
    app: 'KumarAmit Data Collection Tool',
    exportedAt: new Date().toISOString(),
    scope: isProject ? 'project' : 'full',
    projectId,
    data,
  };

  const dataStr = JSON.stringify(data);
  const checksum = await computeChecksum(dataStr);
  payload.checksum = checksum;
  const payloadJson = JSON.stringify(payload, null, 2);

  const existing = await db.backups.toArray();
  const dup = existing.find((b) => b.checksum === checksum && b.type === type && b.projectId === projectId);
  if (dup && type === 'auto') {
    return dup;
  }

  const snapshot: BackupSnapshot = {
    id: generateId('bkp'),
    name,
    type,
    projectId,
    checksum,
    sizeBytes: new Blob([payloadJson]).size,
    recordCount: data.responses.length,
    projectCount: data.projects.length,
    payloadJson,
    createdAt: payload.exportedAt,
  };

  await db.backups.put(snapshot);
  const cur = await db.settings.get('app');
  if (cur) {
    await db.settings.put({ ...cur, lastBackupAt: payload.exportedAt });
  }

  if (type === 'auto') {
    const autos = (await db.backups.where('type').equals('auto').toArray()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    if (autos.length > 10) {
      await db.backups.bulkDelete(autos.slice(10).map((a) => a.id));
    }
  }

  return snapshot;
}

export async function verifyBackupJson(rawJson: string): Promise<{
  valid: boolean;
  checksumMatch: boolean;
  duplicateOf?: BackupSnapshot;
  payload?: BackupPayload;
  error?: string;
}> {
  try {
    const parsed = JSON.parse(rawJson) as BackupPayload;
    if (!parsed || parsed.app !== 'KumarAmit Data Collection Tool' || !parsed.data) {
      return { valid: false, checksumMatch: false, error: 'Unrecognized backup file format.' };
    }
    const computed = await computeChecksum(JSON.stringify(parsed.data));
    const checksumMatch = !parsed.checksum || parsed.checksum === computed;
    const allBackups = await db.backups.toArray();
    const duplicateOf = allBackups.find((b) => b.checksum === computed);
    return { valid: true, checksumMatch, duplicateOf, payload: parsed };
  } catch (e) {
    return { valid: false, checksumMatch: false, error: (e as Error).message };
  }
}

export async function restoreFromBackupPayload(
  payload: BackupPayload,
  mode: 'merge' | 'replace' = 'merge'
): Promise<{ projectsRestored: number; responsesRestored: number; livestockRestored: number }> {
  const { data } = payload;

  if (mode === 'replace' && payload.scope === 'full') {
    await db.transaction(
      'rw',
      [
        db.projects, db.geoUnits, db.questionnaires, db.questionnaireVersions,
        db.responses, db.livestockCategories, db.livestockRecords, db.individualAnimals,
        db.attachments, db.samplingPlans, db.qualityIssues, db.auditLogs, db.geoBoundaries,
        db.sourceDocuments, db.sessions,
      ],
      async () => {
        await Promise.all([
          db.projects.clear(),
          db.geoUnits.clear(),
          db.questionnaires.filter((q) => !q.isTemplate).delete(),
          db.questionnaireVersions.filter((v) => v.projectId !== null).delete(),
          db.responses.clear(),
          db.livestockRecords.clear(),
          db.individualAnimals.clear(),
          db.attachments.clear(),
          db.samplingPlans.clear(),
          db.qualityIssues.clear(),
          db.auditLogs.clear(),
          db.geoBoundaries.clear(),
          db.sourceDocuments.clear(),
        ]);
      }
    );
  }

  await db.transaction(
    'rw',
    [
      db.users, db.projects, db.geoUnits, db.questionnaires, db.questionnaireVersions,
      db.responses, db.livestockCategories, db.livestockRecords, db.individualAnimals,
      db.attachments, db.samplingPlans, db.qualityIssues, db.auditLogs, db.geoBoundaries,
      db.sourceDocuments, db.sessions,
    ],
    async () => {
      if (data.users?.length) await db.users.bulkPut(data.users as never[]);
      if (data.projects?.length) await db.projects.bulkPut(data.projects as never[]);
      if (data.geoUnits?.length) await db.geoUnits.bulkPut(data.geoUnits as never[]);
      if (data.questionnaires?.length) await db.questionnaires.bulkPut(data.questionnaires as never[]);
      if (data.questionnaireVersions?.length) await db.questionnaireVersions.bulkPut(data.questionnaireVersions as never[]);
      if (data.responses?.length) await db.responses.bulkPut(data.responses as never[]);
      if (data.livestockCategories?.length) await db.livestockCategories.bulkPut(data.livestockCategories as never[]);
      if (data.livestockRecords?.length) await db.livestockRecords.bulkPut(data.livestockRecords as never[]);
      if (data.individualAnimals?.length) await db.individualAnimals.bulkPut(data.individualAnimals as never[]);
      if (data.attachments?.length) await db.attachments.bulkPut(data.attachments as never[]);
      if (data.samplingPlans?.length) await db.samplingPlans.bulkPut(data.samplingPlans as never[]);
      if (data.qualityIssues?.length) await db.qualityIssues.bulkPut(data.qualityIssues as never[]);
      if (data.auditLogs?.length) await db.auditLogs.bulkPut(data.auditLogs as never[]);
      if (data.geoBoundaries?.length) await db.geoBoundaries.bulkPut(data.geoBoundaries as never[]);
      if (data.sourceDocuments?.length) await db.sourceDocuments.bulkPut(data.sourceDocuments as never[]);
      if (data.sessions?.length) await db.sessions.bulkPut(data.sessions as never[]);
    }
  );

  await syncRecoveryMirrorFromDB();

  return {
    projectsRestored: data.projects.length,
    responsesRestored: data.responses.length,
    livestockRestored: data.livestockRecords?.length || 0,
  };
}
