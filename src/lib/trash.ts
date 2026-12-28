import { db, logAudit, syncRecoveryMirrorFromDB, upsertAppSettings } from '../db/database';
import type { UserAccount } from '../types';

export interface ProjectDeletionImpact {
  questionnaires: number;
  responses: number;
  attachments: number;
  geoUnits: number;
  samplingPlans: number;
  livestockRecords: number;
  individualAnimals: number;
  sourceDocuments: number;
}

export interface QuestionnaireDeletionImpact {
  responses: number;
  versions: number;
  attachments: number;
  sourceDocuments: number;
}

export async function getProjectDeletionImpact(projectId: string): Promise<ProjectDeletionImpact> {
  const [questionnaires, responses, attachments, geoUnits, samplingPlans, livestockRecords, individualAnimals, sourceDocuments] =
    await Promise.all([
      db.questionnaires.where('projectId').equals(projectId).filter((q) => !q.isDeleted).count(),
      db.responses.where('projectId').equals(projectId).count(),
      db.attachments.where('projectId').equals(projectId).count(),
      db.geoUnits.where('projectId').equals(projectId).count(),
      db.samplingPlans.where('projectId').equals(projectId).count(),
      db.livestockRecords.where('projectId').equals(projectId).count(),
      db.individualAnimals.where('projectId').equals(projectId).count(),
      db.sourceDocuments.where('projectId').equals(projectId).count(),
    ]);
  return { questionnaires, responses, attachments, geoUnits, samplingPlans, livestockRecords, individualAnimals, sourceDocuments };
}

export async function getQuestionnaireDeletionImpact(questionnaireId: string): Promise<QuestionnaireDeletionImpact> {
  const responses = await db.responses.where('questionnaireId').equals(questionnaireId).toArray();
  const respIds = new Set(responses.map((r) => r.id));
  const [versions, allAttachments, sourceDocuments] = await Promise.all([
    db.questionnaireVersions.where('questionnaireId').equals(questionnaireId).count(),
    responses.length > 0 ? db.attachments.filter((a) => respIds.has(a.responseId)).count() : Promise.resolve(0),
    db.sourceDocuments.where('questionnaireId').equals(questionnaireId).count(),
  ]);
  return {
    responses: responses.length,
    versions,
    attachments: allAttachments,
    sourceDocuments,
  };
}

/**
 * Soft-deletes a project into Recycle Bin / Trash.
 * NEVER touches other projects, and preserves ALL child questionnaires, responses, attachments & sampling data intact!
 */
export async function moveProjectToTrash(projectId: string, user?: UserAccount | null): Promise<void> {
  const proj = await db.projects.get(projectId);
  if (!proj) throw new Error('Project not found.');
  const now = new Date().toISOString();
  await db.projects.put({
    ...proj,
    isDeleted: true,
    deletedAt: now,
    deletedBy: user?.email || user?.name || 'local',
    updatedAt: now,
  });
  const settings = await db.settings.get('app');
  if (settings?.activeProjectId === projectId) {
    const nextActive = await db.projects.filter((p) => !p.isDeleted && p.status !== 'archived' && p.id !== projectId).first();
    await upsertAppSettings({ activeProjectId: nextActive?.id || null });
  }
  await logAudit({
    projectId,
    userId: user?.id || 'local',
    userName: user?.name || 'Researcher',
    action: 'MOVE_PROJECT_TO_TRASH',
    note: `Moved project "${proj.title}" (${proj.code}) to Trash. All linked data preserved for restoration.`,
  });
  await syncRecoveryMirrorFromDB();
}

export async function restoreProjectFromTrash(projectId: string, user?: UserAccount | null): Promise<void> {
  const proj = await db.projects.get(projectId);
  if (!proj) throw new Error('Project not found in Trash.');
  const now = new Date().toISOString();
  await db.projects.put({
    ...proj,
    isDeleted: false,
    deletedAt: undefined,
    deletedBy: undefined,
    updatedAt: now,
  });
  await upsertAppSettings({ activeProjectId: projectId });
  await logAudit({
    projectId,
    userId: user?.id || 'local',
    userName: user?.name || 'Researcher',
    action: 'RESTORE_PROJECT_FROM_TRASH',
    note: `Restored project "${proj.title}" (${proj.code}) with all questionnaires, geo units, and survey responses.`,
  });
  await syncRecoveryMirrorFromDB();
}

/**
 * Permanently deletes ONLY the specified project and its strictly scoped child records.
 * Never affects any other project.
 */
export async function permanentlyDeleteProject(projectId: string, user?: UserAccount | null): Promise<void> {
  const proj = await db.projects.get(projectId);
  if (!proj) return;

  await db.transaction(
    'rw',
    [
      db.projects,
      db.geoUnits,
      db.questionnaires,
      db.questionnaireVersions,
      db.responses,
      db.livestockRecords,
      db.individualAnimals,
      db.attachments,
      db.samplingPlans,
      db.qualityIssues,
      db.geoBoundaries,
      db.sourceDocuments,
      db.auditLogs,
    ],
    async () => {
      await db.projects.delete(projectId);
      await db.geoUnits.where('projectId').equals(projectId).delete();
      await db.questionnaires.where('projectId').equals(projectId).delete();
      await db.questionnaireVersions.where('projectId').equals(projectId).delete();
      await db.responses.where('projectId').equals(projectId).delete();
      await db.livestockRecords.where('projectId').equals(projectId).delete();
      await db.individualAnimals.where('projectId').equals(projectId).delete();
      await db.attachments.where('projectId').equals(projectId).delete();
      await db.samplingPlans.where('projectId').equals(projectId).delete();
      await db.qualityIssues.where('projectId').equals(projectId).delete();
      await db.geoBoundaries.where('projectId').equals(projectId).delete();
      await db.sourceDocuments.where('projectId').equals(projectId).delete();
    }
  );

  const settings = await db.settings.get('app');
  if (settings?.activeProjectId === projectId) {
    const nextActive = await db.projects.filter((p) => !p.isDeleted && p.status !== 'archived').first();
    await upsertAppSettings({ activeProjectId: nextActive?.id || null });
  }

  await logAudit({
    projectId,
    userId: user?.id || 'local',
    userName: user?.name || 'Researcher',
    action: 'PERMANENT_DELETE_PROJECT',
    note: `Permanently deleted project "${proj.title}" (${proj.code}) and its scoped records.`,
  });
  await syncRecoveryMirrorFromDB();
}

/**
 * Soft-deletes a single Questionnaire Form into Trash.
 * Never affects sibling questionnaires in the same project!
 */
export async function moveQuestionnaireToTrash(questionnaireId: string, user?: UserAccount | null): Promise<void> {
  const q = await db.questionnaires.get(questionnaireId);
  if (!q) throw new Error('Questionnaire not found.');
  const now = new Date().toISOString();
  await db.questionnaires.put({
    ...q,
    isDeleted: true,
    deletedAt: now,
    deletedBy: user?.email || user?.name || 'local',
    updatedAt: now,
  });
  // If this was the active questionnaire on its project, clear only that pointer
  if (q.projectId) {
    const proj = await db.projects.get(q.projectId);
    if (proj && proj.activeQuestionnaireId === questionnaireId) {
      const sibling = await db.questionnaires
        .where('projectId')
        .equals(q.projectId)
        .filter((x) => !x.isDeleted && x.id !== questionnaireId)
        .first();
      await db.projects.update(q.projectId, { activeQuestionnaireId: sibling?.id, updatedAt: now });
    }
  }
  await logAudit({
    projectId: q.projectId || 'templates',
    userId: user?.id || 'local',
    userName: user?.name || 'Researcher',
    action: 'MOVE_QUESTIONNAIRE_TO_TRASH',
    note: `Moved questionnaire "${q.title}" to Trash.`,
  });
  await syncRecoveryMirrorFromDB();
}

export async function restoreQuestionnaireFromTrash(questionnaireId: string, user?: UserAccount | null): Promise<void> {
  const q = await db.questionnaires.get(questionnaireId);
  if (!q) throw new Error('Questionnaire not found in Trash.');
  const now = new Date().toISOString();
  await db.questionnaires.put({
    ...q,
    isDeleted: false,
    deletedAt: undefined,
    deletedBy: undefined,
    updatedAt: now,
  });
  await logAudit({
    projectId: q.projectId || 'templates',
    userId: user?.id || 'local',
    userName: user?.name || 'Researcher',
    action: 'RESTORE_QUESTIONNAIRE_FROM_TRASH',
    note: `Restored questionnaire "${q.title}".`,
  });
  await syncRecoveryMirrorFromDB();
}

export async function permanentlyDeleteQuestionnaire(
  questionnaireId: string,
  user?: UserAccount | null,
  deleteResponses = false
): Promise<{ deletedResponses: number; preservedResponses: number }> {
  const q = await db.questionnaires.get(questionnaireId);
  if (!q) return { deletedResponses: 0, preservedResponses: 0 };

  let deletedResponses = 0;
  let preservedResponses = 0;

  await db.transaction(
    'rw',
    [db.questionnaires, db.questionnaireVersions, db.responses, db.livestockRecords, db.individualAnimals, db.attachments, db.sourceDocuments],
    async () => {
      const resps = await db.responses.where('questionnaireId').equals(questionnaireId).toArray();
      const respIds = resps.map((r) => r.id);
      if (deleteResponses && respIds.length > 0) {
        for (const rid of respIds) {
          await db.livestockRecords.where('responseId').equals(rid).delete();
          await db.individualAnimals.where('responseId').equals(rid).delete();
          await db.attachments.where('responseId').equals(rid).delete();
        }
        await db.responses.bulkDelete(respIds);
        deletedResponses = respIds.length;
      } else {
        // Preserve collected survey responses safely! Keep version schema if responses are bound to it.
        preservedResponses = respIds.length;
      }

      if (deleteResponses || preservedResponses === 0) {
        await db.questionnaireVersions.where('questionnaireId').equals(questionnaireId).delete();
      }
      await db.sourceDocuments.where('questionnaireId').equals(questionnaireId).delete();
      await db.questionnaires.delete(questionnaireId);
    }
  );

  await logAudit({
    projectId: q.projectId || 'templates',
    userId: user?.id || 'local',
    userName: user?.name || 'Researcher',
    action: 'PERMANENT_DELETE_QUESTIONNAIRE',
    note: `Permanently deleted questionnaire "${q.title}" (${deletedResponses} response(s) deleted, ${preservedResponses} preserved safely).`,
  });
  await syncRecoveryMirrorFromDB();
  return { deletedResponses, preservedResponses };
}
