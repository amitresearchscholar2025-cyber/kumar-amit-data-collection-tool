import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  AuditLogEntry,
  BackupSnapshot,
  DataQualityIssue,
  GeoBoundaryLayer,
  GeoUnit,
  IndividualAnimalRecord,
  LivestockCategoryDef,
  LivestockRecord,
  Questionnaire,
  QuestionnaireVersion,
  ResearchProject,
  SamplingPlan,
  StoredAttachment,
  SurveyResponse,
  SyncConfig,
  SyncQueueItem,
  UploadedSourceDocument,
  UserAccount,
  UserSession,
} from '../types';
import { HIERARCHY_PRESETS } from '../data/presets';
import { getBuiltInTemplates } from '../data/templates';
import { SITAPUR_EXACT_TEMPLATE_ID } from '../data/sitapurDairyWomenTemplate';
import { getDefaultLivestockCategoryObjects } from '../data/livestockPresets';
import { convertLegacyRepeatToLivestockRecords } from '../lib/livestock';
import { ROLE_DEFAULT_PERMISSIONS, generateId } from '../lib/security';
import { loadRecoveryMirror, saveRecoveryMirror } from '../lib/persistence';

export class KumarAmitDB extends Dexie {
  users!: Table<UserAccount, string>;
  projects!: Table<ResearchProject, string>;
  geoUnits!: Table<GeoUnit, string>;
  questionnaires!: Table<Questionnaire, string>;
  questionnaireVersions!: Table<QuestionnaireVersion, string>;
  responses!: Table<SurveyResponse, string>;
  attachments!: Table<StoredAttachment, string>;
  samplingPlans!: Table<SamplingPlan, string>;
  qualityIssues!: Table<DataQualityIssue, string>;
  auditLogs!: Table<AuditLogEntry, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  syncConfig!: Table<SyncConfig, string>;
  geoBoundaries!: Table<GeoBoundaryLayer, string>;
  backups!: Table<BackupSnapshot, string>;
  settings!: Table<AppSettings, string>;
  // v2 Relational Livestock Tables (non-destructive migration)
  livestockCategories!: Table<LivestockCategoryDef, string>;
  livestockRecords!: Table<LivestockRecord, string>;
  individualAnimals!: Table<IndividualAnimalRecord, string>;
  // v3 Source Documents & Session Management (non-destructive migration)
  sourceDocuments!: Table<UploadedSourceDocument, string>;
  sessions!: Table<UserSession, string>;

  constructor() {
    super('KumarAmitResearchDB');

    // Keep version 1 schema IDENTICAL to preserve existing user databases safely
    this.version(1).stores({
      users: 'id, email, role, active',
      projects: 'id, code, status, createdAt, updatedAt',
      geoUnits: 'id, projectId, levelId, parentId, code, name, levelOrder',
      questionnaires: 'id, projectId, isTemplate, category, status',
      questionnaireVersions: 'id, questionnaireId, projectId, versionNumber, isPublished',
      responses: 'id, projectId, surveyId, respondentId, householdId, questionnaireId, questionnaireVersionId, primaryGeoUnitId, investigatorId, status, syncStatus, surveyDate, isSyntheticTest, updatedAt',
      attachments: 'id, responseId, projectId, questionId',
      samplingPlans: 'id, projectId',
      qualityIssues: 'id, projectId, responseId, ruleType, severity, status',
      auditLogs: 'id, projectId, responseId, userId, timestamp',
      syncQueue: 'id, projectId, entityType, entityId, status, createdAt',
      syncConfig: 'id',
      geoBoundaries: 'id, projectId',
      backups: 'id, type, projectId, createdAt',
      settings: 'id',
    });

    // Version 2: Add relational livestock tables + non-destructive data migration
    this.version(2)
      .stores({
        users: 'id, email, role, active',
        projects: 'id, code, status, createdAt, updatedAt',
        geoUnits: 'id, projectId, levelId, parentId, code, name, levelOrder',
        questionnaires: 'id, projectId, isTemplate, category, status',
        questionnaireVersions: 'id, questionnaireId, projectId, versionNumber, isPublished',
        responses: 'id, projectId, surveyId, respondentId, householdId, questionnaireId, questionnaireVersionId, primaryGeoUnitId, investigatorId, status, syncStatus, surveyDate, isSyntheticTest, updatedAt',
        attachments: 'id, responseId, projectId, questionId',
        samplingPlans: 'id, projectId',
        qualityIssues: 'id, projectId, responseId, ruleType, severity, status',
        auditLogs: 'id, projectId, responseId, userId, timestamp',
        syncQueue: 'id, projectId, entityType, entityId, status, createdAt',
        syncConfig: 'id',
        geoBoundaries: 'id, projectId',
        backups: 'id, type, projectId, createdAt',
        settings: 'id',
        livestockCategories: 'id, projectId, code, order, isCustom',
        livestockRecords: 'id, projectId, responseId, surveyId, householdId, respondentId, blockId, villageId, categoryId, categoryCode, updatedAt',
        individualAnimals: 'id, projectId, responseId, livestockRecordId, householdId, villageId, blockId, categoryCode',
      })
      .upgrade(async (tx) => {
        // Non-destructively migrate any existing v1 repeatingData.Livestock_Records into relational livestockRecords
        const existingResponses = await tx.table('responses').toArray();
        const migrated: LivestockRecord[] = [];
        for (const r of existingResponses as SurveyResponse[]) {
          const legacyRows = r.repeatingData?.Livestock_Records;
          if (Array.isArray(legacyRows) && legacyRows.length > 0) {
            migrated.push(
              ...convertLegacyRepeatToLivestockRecords(legacyRows, {
                projectId: r.projectId,
                responseId: r.id,
                surveyId: r.surveyId,
                householdId: r.householdId || r.surveyId,
                respondentId: r.respondentId,
                blockId: r.geoPath?.block?.unitId,
                blockCode: r.geoPath?.block?.code,
                blockName: r.geoPath?.block?.name,
                villageId: r.geoPath?.village?.unitId,
                villageCode: r.geoPath?.village?.code,
                villageName: r.geoPath?.village?.name,
                createdAt: r.startedAt || r.updatedAt,
              })
            );
          }
        }
        if (migrated.length > 0) {
          await tx.table('livestockRecords').bulkPut(migrated);
        }
      });

    // Version 3: Add sourceDocuments (uploaded PDF/DOCX/XLSX originals), sessions, and soft-delete/owner indexes (100% non-destructive)
    this.version(3).stores({
      users: 'id, email, role, active',
      projects: 'id, code, status, ownerUserId, isDeleted, createdAt, updatedAt',
      geoUnits: 'id, projectId, levelId, parentId, code, name, levelOrder',
      questionnaires: 'id, projectId, ownerUserId, isTemplate, category, status, isDeleted',
      questionnaireVersions: 'id, questionnaireId, projectId, versionNumber, isPublished',
      responses: 'id, projectId, surveyId, respondentId, householdId, questionnaireId, questionnaireVersionId, primaryGeoUnitId, investigatorId, status, syncStatus, surveyDate, isSyntheticTest, updatedAt',
      attachments: 'id, responseId, projectId, questionId',
      samplingPlans: 'id, projectId',
      qualityIssues: 'id, projectId, responseId, ruleType, severity, status',
      auditLogs: 'id, projectId, responseId, userId, timestamp',
      syncQueue: 'id, projectId, entityType, entityId, status, createdAt',
      syncConfig: 'id',
      geoBoundaries: 'id, projectId',
      backups: 'id, type, projectId, createdAt',
      settings: 'id',
      livestockCategories: 'id, projectId, code, order, isCustom',
      livestockRecords: 'id, projectId, responseId, surveyId, householdId, respondentId, blockId, villageId, categoryId, categoryCode, updatedAt',
      individualAnimals: 'id, projectId, responseId, livestockRecordId, householdId, villageId, blockId, categoryCode',
      sourceDocuments: 'id, projectId, questionnaireId, fileName, uploadedAt',
      sessions: 'id, userId, active, createdAt',
    });
  }
}

export const db = new KumarAmitDB();

export const DEFAULT_OWNER_ID = 'user_owner_local';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  id: 'app',
  appMode: 'single',
  language: 'both',
  theme: 'light',
  dateFormat: 'DD/MM/YYYY',
  numberFormat: 'en-IN',
  unitSystem: 'metric',
  surveyLayout: 'section',
  activeProjectId: null,
  currentUserId: DEFAULT_OWNER_ID,
  autoBackupEnabled: true,
  autoBackupIntervalMinutes: 30,
  exportAnonymizeDefault: false,
  showHindiLabels: true,
};

/**
 * Safely writes a compact recovery mirror of critical structural metadata to localStorage.
 * Never deletes or overwrites IndexedDB.
 */
export async function syncRecoveryMirrorFromDB(): Promise<boolean> {
  try {
    const [projects, settings, geoUnits, questionnaires, questionnaireVersions, livestockCategories, responseCount] =
      await Promise.all([
        db.projects.toArray(),
        db.settings.get('app'),
        db.geoUnits.toArray(),
        db.questionnaires.filter((q) => !q.isTemplate).toArray(),
        db.questionnaireVersions.filter((v) => v.projectId !== null).toArray(),
        db.livestockCategories.filter((c) => c.projectId !== null).toArray(),
        db.responses.count(),
      ]);
    return saveRecoveryMirror({
      savedAt: new Date().toISOString(),
      projects,
      settings,
      geoUnits,
      questionnaires,
      questionnaireVersions,
      livestockCategories,
      responseCount,
    });
  } catch {
    return false;
  }
}

export async function initializeDatabase(): Promise<{ recoveredFromMirror: boolean }> {
  let recoveredFromMirror = false;

  // Ensure DB is explicitly opened first (surfaces schema/version/permission errors clearly)
  await db.open();

  // 1. Ensure default local researcher account exists (Single User Mode ready immediately)
  const existingOwner = await db.users.get(DEFAULT_OWNER_ID);
  if (!existingOwner) {
    const now = new Date().toISOString();
    await db.users.put({
      id: DEFAULT_OWNER_ID,
      name: 'Dr. Amit Kumar (Lead Researcher)',
      email: 'researcher@local.device',
      institution: 'Department of Geography',
      role: 'owner',
      permissions: { ...ROLE_DEFAULT_PERMISSIONS.owner },
      assignedProjectIds: [],
      assignedGeoUnitIds: [],
      active: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 2. Ensure all built-in questionnaire templates exist (non-destructive per-ID upsert so existing users also get newly added/updated exact templates without touching cloned project forms or responses!)
  const bundles = getBuiltInTemplates();
  for (const b of bundles) {
    const exists = await db.questionnaires.get(b.questionnaire.id);
    const shouldRefreshExactTemplate =
      Boolean(exists?.isTemplate) &&
      b.questionnaire.id === SITAPUR_EXACT_TEMPLATE_ID &&
      (exists?.updatedAt || '') < b.questionnaire.updatedAt;
    if (!exists || shouldRefreshExactTemplate) {
      await db.questionnaires.put(b.questionnaire);
      await db.questionnaireVersions.put(b.version);
    }
  }

  // 3. Ensure default 10 livestock categories exist (Cow, Buffalo, Ox/Bull, Calf, Heifer, Goat, Sheep, Pig, Poultry, Other)
  const defaultCats = getDefaultLivestockCategoryObjects();
  for (const cat of defaultCats) {
    const exists = await db.livestockCategories.get(cat.id);
    if (!exists) {
      await db.livestockCategories.put(cat);
    }
  }

  // 4. Ensure default app settings exist (never overwrite existing user settings!)
  const existingSettings = await db.settings.get('app');
  if (!existingSettings) {
    await db.settings.put({ ...DEFAULT_APP_SETTINGS });
  }

  // 5. Ensure default sync config exists (disabled by default; zero mandatory cloud)
  const existingSync = await db.syncConfig.get('default');
  if (!existingSync) {
    await db.syncConfig.put({
      id: 'default',
      enabled: false,
      provider: 'none',
      endpointUrl: '',
      apiKey: '',
      autoSyncOnOnline: false,
      conflictStrategy: 'manual',
    });
  }

  // 6. Auto-recovery check: if IndexedDB has 0 projects, check if localStorage mirror holds saved projects!
  const projectCount = await db.projects.count();
  if (projectCount === 0) {
    const mirror = loadRecoveryMirror();
    if (mirror && mirror.projects.length > 0) {
      await db.transaction(
        'rw',
        [db.projects, db.geoUnits, db.questionnaires, db.questionnaireVersions, db.livestockCategories, db.settings],
        async () => {
          await db.projects.bulkPut(mirror.projects);
          if (mirror.geoUnits?.length) await db.geoUnits.bulkPut(mirror.geoUnits);
          if (mirror.questionnaires?.length) await db.questionnaires.bulkPut(mirror.questionnaires);
          if (mirror.questionnaireVersions?.length) await db.questionnaireVersions.bulkPut(mirror.questionnaireVersions);
          if (mirror.livestockCategories?.length) await db.livestockCategories.bulkPut(mirror.livestockCategories);
          if (mirror.settings) await db.settings.put(mirror.settings);
        }
      );
      recoveredFromMirror = true;
    }
  }

  // 7. Backfill relational livestockRecords for any pre-v2 responses missing relational rows (idempotent & non-destructive)
  const existingLRecCount = await db.livestockRecords.count();
  if (existingLRecCount === 0) {
    const allResps = await db.responses.toArray();
    const backfilled: LivestockRecord[] = [];
    for (const r of allResps) {
      const legacyRows = r.repeatingData?.Livestock_Records;
      if (Array.isArray(legacyRows) && legacyRows.length > 0) {
        backfilled.push(
          ...convertLegacyRepeatToLivestockRecords(legacyRows, {
            projectId: r.projectId,
            responseId: r.id,
            surveyId: r.surveyId,
            householdId: r.householdId || r.surveyId,
            respondentId: r.respondentId,
            blockId: r.geoPath?.block?.unitId,
            blockCode: r.geoPath?.block?.code,
            blockName: r.geoPath?.block?.name,
            villageId: r.geoPath?.village?.unitId,
            villageCode: r.geoPath?.village?.code,
            villageName: r.geoPath?.village?.name,
            createdAt: r.startedAt || r.updatedAt,
          })
        );
      }
    }
    if (backfilled.length > 0) {
      await db.livestockRecords.bulkPut(backfilled);
    }
  }

  // 8. Refresh mirror snapshot safely if IndexedDB already has projects
  if ((await db.projects.count()) > 0) {
    await syncRecoveryMirrorFromDB();
  }

  return { recoveredFromMirror };
}

/**
 * Guaranteed-safe settings upsert (never silently fails when row 'app' is absent).
 */
export async function upsertAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = (await db.settings.get('app')) || { ...DEFAULT_APP_SETTINGS };
  const merged: AppSettings = { ...current, ...patch, id: 'app' };
  await db.settings.put(merged);
  void syncRecoveryMirrorFromDB();
  return merged;
}

/**
 * Atomically saves a survey response AND its linked relational livestock category rows + individual animal rows.
 * Preserves full relational linkage (projectId, householdId, villageId, blockId, respondentId).
 */
export async function saveResponseAtomically(
  record: SurveyResponse,
  livestockRecords?: LivestockRecord[],
  individualAnimals?: IndividualAnimalRecord[]
): Promise<void> {
  await db.transaction(
    'rw',
    [db.responses, db.livestockRecords, db.individualAnimals],
    async () => {
      await db.responses.put(record);
      if (livestockRecords !== undefined) {
        await db.livestockRecords.where('responseId').equals(record.id).delete();
        if (livestockRecords.length > 0) {
          await db.livestockRecords.bulkPut(livestockRecords);
        }
      }
      if (individualAnimals !== undefined) {
        await db.individualAnimals.where('responseId').equals(record.id).delete();
        if (individualAnimals.length > 0) {
          await db.individualAnimals.bulkPut(individualAnimals);
        }
      }
    }
  );
  void syncRecoveryMirrorFromDB();
}

/**
 * Atomically deletes one or more survey responses along with their linked relational child records
 * (livestockRows, individualAnimals, attachments, qualityIssues) without affecting any other records.
 */
export async function deleteResponsesAtomically(
  ids: string[],
  projectId: string,
  actor?: { id: string; name: string },
  reason = 'Manual deletion'
): Promise<number> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const existingRecords = (await db.responses.bulkGet(uniqueIds)).filter(
    (r): r is SurveyResponse => Boolean(r && r.projectId === projectId)
  );
  if (existingRecords.length === 0) return 0;

  const deleteIds = existingRecords.map((r) => r.id);
  const cfg = await db.syncConfig.get('default');

  await db.transaction(
    'rw',
    [db.responses, db.livestockRecords, db.individualAnimals, db.attachments, db.qualityIssues, db.syncQueue],
    async () => {
      for (const id of deleteIds) {
        await db.livestockRecords.where('responseId').equals(id).delete();
        await db.individualAnimals.where('responseId').equals(id).delete();
        await db.attachments.where('responseId').equals(id).delete();
        await db.qualityIssues.where('responseId').equals(id).delete();
        await db.responses.delete(id);

        if (!cfg?.enabled) {
          // Ensure a deleted local-only response is never uploaded later if cloud sync is enabled.
          await db.syncQueue
            .where('entityId')
            .equals(id)
            .and((q) => q.operation === 'upsert')
            .delete();
        }
      }
    }
  );

  for (const r of existingRecords) {
    if (cfg?.enabled) {
      await queueSyncChange(projectId, 'response', r.id, 'delete', { id: r.id, surveyId: r.surveyId });
    }
    await logAudit({
      projectId,
      responseId: r.id,
      userId: actor?.id || 'local',
      userName: actor?.name || 'Researcher',
      action: 'DELETE_RESPONSE',
      note: `${reason}: deleted ${r.surveyId} (Respondent: ${r.respondentId}, status: ${r.status})`,
    });
  }

  void syncRecoveryMirrorFromDB();
  return existingRecords.length;
}

export async function logAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<void> {
  try {
    await db.auditLogs.put({
      ...entry,
      id: generateId('aud'),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Audit log write warning:', err);
  }
}

export async function queueSyncChange(
  projectId: string,
  entityType: SyncQueueItem['entityType'],
  entityId: string,
  operation: SyncQueueItem['operation'],
  payload: unknown
): Promise<void> {
  try {
    const cfg = await db.syncConfig.get('default');
    const now = new Date().toISOString();
    if (cfg?.enabled || operation === 'upsert') {
      const existing = await db.syncQueue
        .where('entityId')
        .equals(entityId)
        .and((q) => q.status === 'pending' || q.status === 'failed')
        .first();
      if (existing) {
        await db.syncQueue.update(existing.id, { payload, operation, status: 'pending', updatedAt: now });
      } else {
        await db.syncQueue.put({
          id: generateId('sq'),
          projectId,
          entityType,
          entityId,
          operation,
          payload,
          attempts: 0,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  } catch (err) {
    console.warn('Sync queue write warning:', err);
  }
}

/**
 * Generates a clearly marked SYNTHETIC test research project (with realistic Uttar Pradesh-style blocks/villages,
 * multi-category relational livestock records including Cow, Buffalo, Ox/Bull, Calf, Heifer, Goat, Sheep, Poultry,
 * GPS coordinates, and intentional data quality anomalies).
 */
export async function generateSyntheticDemoProject(recordCount = 60, ownerId = DEFAULT_OWNER_ID): Promise<string> {
  const now = new Date().toISOString();
  const projectId = generateId('proj_syn');
  const owner = await db.users.get(ownerId);

  const project: ResearchProject = {
    id: projectId,
    code: `SYN-${new Date().getFullYear()}`,
    title: '[SYNTHETIC TEST] Rural Livelihood & Livestock Geography Study',
    topic: 'Synthetic Demonstration Dataset — Safe to Delete',
    objectives: 'Verify persistent storage, offline field collection, multi-category livestock surveys (Cow + Buffalo + Calf + Heifer + Goat + Sheep), statistical tests, 14+ & 9 livestock Excel sheets, and QGIS GeoJSON output.',
    researchQuestions: '1. How does household annual income vary across development blocks?\n2. What is the multi-category livestock composition per household & village?\n3. Does livestock ownership differ significantly by block?',
    studyArea: 'Synthetic Sample Region (Lucknow–Barabanki Corridor)',
    methodology: 'Multistage stratified random sampling (synthetic test records only).',
    researchPeriod: '2026–2027',
    dataCollectionPeriod: 'Oct 2026 – Dec 2026',
    dataType: 'primary',
    samplingTechnique: 'multistage',
    targetSampleSize: Math.max(recordCount, 60),
    description: 'Clearly marked synthetic dataset for testing all application modules. Never mix with real PhD research records.',
    status: 'active',
    gpsEnabled: true,
    anonymizeByDefault: false,
    defaultLanguage: 'both',
    hierarchyLevels: HIERARCHY_PRESETS.indian_admin.levels.map((l) => ({ ...l })),
    createdBy: ownerId,
    createdAt: now,
    updatedAt: now,
  };

  const tplQ = await db.questionnaires.get('tpl_household');
  const tplV = await db.questionnaireVersions.get('tpl_household_v1');
  if (!tplQ || !tplV) throw new Error('Household template missing');

  const qId = generateId('q');
  const vId = generateId('qv');
  const projectQ: Questionnaire = {
    ...tplQ,
    id: qId,
    projectId,
    isTemplate: false,
    currentVersion: 1,
    currentVersionId: vId,
    title: 'Rural Household & Multi-Category Livestock Schedule (Synthetic)',
    createdBy: ownerId,
    createdAt: now,
    updatedAt: now,
  };
  const projectV: QuestionnaireVersion = {
    ...tplV,
    id: vId,
    questionnaireId: qId,
    projectId,
    createdBy: ownerId,
    createdAt: now,
  };
  project.activeQuestionnaireId = qId;

  const units: GeoUnit[] = [];
  const mkUnit = (
    levelId: string,
    levelOrder: number,
    parentId: string | null,
    code: string,
    name: string,
    nameHi: string,
    lat?: number,
    lng?: number,
    population?: number
  ): GeoUnit => {
    const u: GeoUnit = {
      id: generateId('geo'),
      projectId,
      levelId,
      levelOrder,
      parentId,
      code,
      name,
      nameHi,
      lat,
      lng,
      population,
      assignedInvestigatorIds: [ownerId],
      createdAt: now,
      updatedAt: now,
    };
    units.push(u);
    return u;
  };

  const country = mkUnit('country', 0, null, 'IN', 'India', 'भारत');
  const state = mkUnit('state', 1, country.id, 'ST-UP', 'Uttar Pradesh (Sample)', 'उत्तर प्रदेश (नमूना)');
  const dist = mkUnit('district', 2, state.id, 'DT-01', 'Sample District', 'नमूना जिला', 26.85, 80.95, 450000);
  const tehsil = mkUnit('tehsil', 3, dist.id, 'TH-01', 'Sadar Tehsil', 'सदर तहसील');

  const blocks = [
    { unit: mkUnit('block', 4, tehsil.id, 'BL-01', 'Mohanlalganj', 'मोहनलालगंज', 26.68, 80.98, 120000), incomeBias: 18000, landBias: 0.9 },
    { unit: mkUnit('block', 4, tehsil.id, 'BL-02', 'Bakshi Ka Talab', 'बख्शी का तालाब', 26.99, 80.91, 135000), incomeBias: 36000, landBias: 1.5 },
    { unit: mkUnit('block', 4, tehsil.id, 'BL-03', 'Gosainganj', 'गोसाईंगंज', 26.78, 81.11, 110000), incomeBias: 24000, landBias: 1.1 },
  ];

  const villageSpecs = [
    { blockIdx: 0, code: 'VL-0101', name: 'Rampur Kalan', nameHi: 'रामपुर कलां', lat: 26.665, lng: 80.962, pop: 2400 },
    { blockIdx: 0, code: 'VL-0102', name: 'Gopalpur', nameHi: 'गोपालपुर', lat: 26.698, lng: 81.004, pop: 1850 },
    { blockIdx: 1, code: 'VL-0201', name: 'Shivpur', nameHi: 'शिवपुर', lat: 27.012, lng: 80.892, pop: 3100 },
    { blockIdx: 1, code: 'VL-0202', name: 'Kishunpur', nameHi: 'किशुनपुर', lat: 26.968, lng: 80.935, pop: 2250 },
    { blockIdx: 2, code: 'VL-0301', name: 'Madhavpur', nameHi: 'माधवपुर', lat: 26.762, lng: 81.095, pop: 1980 },
    { blockIdx: 2, code: 'VL-0302', name: 'Haripur', nameHi: 'हरिपुर', lat: 26.799, lng: 81.132, pop: 2600 },
  ];

  const villages = villageSpecs.map((vs) => {
    const bl = blocks[vs.blockIdx];
    const gp = mkUnit('gp', 5, bl.unit.id, `GP-${vs.code.slice(3)}`, `${vs.name} GP`, `${vs.nameHi} ग्राम पंचायत`);
    const v = mkUnit('village', 6, gp.id, vs.code, vs.name, vs.nameHi, vs.lat, vs.lng, vs.pop);
    return { unit: v, gp, block: bl };
  });

  const samplingPlan: SamplingPlan = {
    id: generateId('smp'),
    projectId,
    totalPopulation: 14180,
    targetSampleSize: Math.max(recordCount, 60),
    technique: 'multistage',
    plannedBlocks: blocks.length,
    plannedVillages: villages.length,
    plannedHouseholds: Math.max(recordCount, 60),
    plannedRespondents: Math.max(recordCount, 60),
    allocations: villages.map((vl) => ({
      geoUnitId: vl.unit.id,
      geoUnitCode: vl.unit.code,
      geoUnitName: vl.unit.name,
      levelName: 'Village',
      population: vl.unit.population,
      plannedSample: Math.ceil(Math.max(recordCount, 60) / villages.length),
    })),
    confidenceNote: 'Synthetic allocation — representative status is NOT automatically assumed.',
    notes: 'Equal allocation across 6 synthetic villages in 3 development blocks.',
    updatedAt: now,
  };

  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

  const names = ['Ramesh Verma', 'Sunita Devi', 'Mahesh Yadav', 'Kavita Sharma', 'Dinesh Rawat', 'Anita Singh', 'Rajesh Kumar', 'Geeta Pal', 'Suresh Tiwari', 'Rekha Mishra', 'Prakash Maurya', 'Savita Gupta'];
  const occupations = ['Cultivation', 'Dairy_Livestock', 'Agri_Labour', 'Business', 'Salaried', 'Daily_Wage'];
  const categories = ['General', 'OBC', 'SC', 'ST'];
  const waters = ['Piped', 'Handpump', 'Borewell', 'Open_Well'];
  const houses = ['Pucca', 'Semi_Pucca', 'Kutcha'];
  const statuses: SurveyResponse['status'][] = ['approved', 'approved', 'submitted', 'under_review', 'draft', 'returned'];

  const responses: SurveyResponse[] = [];
  const allLivestockRecords: LivestockRecord[] = [];
  const allIndividualAnimals: IndividualAnimalRecord[] = [];

  for (let i = 0; i < recordCount; i++) {
    const vl = villages[i % villages.length];
    const respDbId = generateId('resp');
    const surveyId = `SV-SYN-${String(i + 1).padStart(4, '0')}`;
    const gender = rand() > 0.42 ? 'Male' : 'Female';
    const age = i === 3 ? 250 : Math.floor(22 + rand() * 52);
    const irrigated = Math.round((0.2 + rand() * 2.4 * vl.block.landBias) * 100) / 100;
    const rainfed = Math.round((0.1 + rand() * 1.3) * 100) / 100;
    const totalLand = Math.round((irrigated + rainfed) * 100) / 100;
    const ownsLive = i === 7 ? 'No' : rand() > 0.25 ? 'Yes' : 'No';
    const hhSize = Math.floor(2 + rand() * 7);

    // Showcase multi-category simultaneous livestock ownership!
    const hhLivestockRecs: LivestockRecord[] = [];
    const livestockRepeatRows: Array<Record<string, unknown>> = [];
    const respId = i === 12 ? 'RP-SYN-0002' : `RP-SYN-${String(i + 1).padStart(4, '0')}`;
    const hhId = `HH-${vl.unit.code}-${String(i + 1).padStart(3, '0')}`;

    let totalLive = 0;
    if (ownsLive === 'Yes') {
      const specs = i === 0
        ? [
            // First household mirrors the researcher's exact multi-category example!
            { code: 'cow', name: 'Cow', total: 3, male: 0, female: 3, ind: 2, cross: 1, indB: 'Sahiwal', crossB: 'HF Cross', milk: 18, purpose: ['Dairy / Milk'] },
            { code: 'buffalo', name: 'Buffalo', total: 5, male: 1, female: 4, ind: 4, cross: 1, indB: 'Murrah', crossB: 'Mehsana', milk: 34, purpose: ['Dairy / Milk', 'Sale / Income'] },
            { code: 'calf', name: 'Calf', total: 2, male: 1, female: 1, ind: 2, cross: 0, indB: 'Desi Cow Calf', crossB: '', milk: 0, purpose: ['Future Dairy'] },
            { code: 'heifer', name: 'Heifer', total: 1, male: 0, female: 1, ind: 1, cross: 0, indB: 'Murrah Heifer', crossB: '', milk: 0, purpose: ['Future Dairy'] },
            { code: 'goat', name: 'Goat', total: 7, male: 2, female: 5, ind: 7, cross: 0, indB: 'Barbari', crossB: '', milk: 3.5, purpose: ['Meat', 'Sale / Income'] },
            { code: 'sheep', name: 'Sheep', total: 4, male: 1, female: 3, ind: 4, cross: 0, indB: 'Muzaffarnagari', crossB: '', milk: 0, purpose: ['Wool', 'Meat'] },
          ]
        : [
            { code: 'cow', name: 'Cow', total: Math.floor(rand() * 4), male: 0, female: 0, ind: 0, cross: 0, indB: 'Sahiwal', crossB: 'Jersey Cross', milk: 0, purpose: ['Dairy / Milk'] },
            { code: 'buffalo', name: 'Buffalo', total: Math.floor(rand() * 5), male: 0, female: 0, ind: 0, cross: 0, indB: 'Murrah', crossB: '', milk: 0, purpose: ['Dairy / Milk'] },
            { code: 'calf', name: 'Calf', total: rand() > 0.55 ? Math.floor(1 + rand() * 2) : 0, male: 0, female: 0, ind: 0, cross: 0, indB: 'Local Calf', crossB: '', milk: 0, purpose: ['Future Dairy'] },
            { code: 'goat', name: 'Goat', total: rand() > 0.45 ? Math.floor(1 + rand() * 6) : 0, male: 0, female: 0, ind: 0, cross: 0, indB: 'Barbari', crossB: '', milk: 0, purpose: ['Meat', 'Sale / Income'] },
            { code: 'sheep', name: 'Sheep', total: rand() > 0.78 ? Math.floor(1 + rand() * 4) : 0, male: 0, female: 0, ind: 0, cross: 0, indB: 'Marwari', crossB: '', milk: 0, purpose: ['Wool'] },
            { code: 'poultry', name: 'Poultry', total: rand() > 0.7 ? Math.floor(4 + rand() * 12) : 0, male: 0, female: 0, ind: 0, cross: 0, indB: 'Desi / Backyard', crossB: '', milk: 0, purpose: ['Eggs'] },
          ];

      for (const s of specs) {
        if (s.total <= 0) continue;
        const male = i === 0 ? s.male : Math.floor(s.total * 0.25);
        const female = i === 0 ? s.female : s.total - male;
        const ind = i === 0 ? s.ind : Math.ceil(s.total * 0.7);
        const cross = i === 0 ? s.cross : s.total - ind;
        const milk =
          i === 0
            ? s.milk
            : s.code === 'cow' || s.code === 'buffalo'
              ? Math.round(female * (s.code === 'buffalo' ? 6.5 : 5) * 10) / 10
              : 0;

        const lrId = generateId('lrec');
        const lr: LivestockRecord = {
          id: lrId,
          projectId,
          responseId: respDbId,
          surveyId,
          householdId: hhId,
          respondentId: respId,
          blockId: vl.block.unit.id,
          blockCode: vl.block.unit.code,
          blockName: vl.block.unit.name,
          villageId: vl.unit.id,
          villageCode: vl.unit.code,
          villageName: vl.unit.name,
          categoryId: `lcat_${s.code}`,
          categoryCode: s.code,
          categoryName: s.name,
          entryMode: 'aggregate',
          totalCount: s.total,
          maleCount: male,
          femaleCount: female,
          indigenousCount: ind,
          indigenousBreed: s.indB,
          crossbredCount: cross,
          crossbredBreed: s.crossB || undefined,
          ageYoungCount: s.code === 'calf' ? s.total : 0,
          ageAdultCount: s.code === 'calf' ? 0 : s.total,
          ageOldCount: 0,
          dailyMilkLiters: milk,
          purpose: s.purpose,
          purposeText: s.purpose.join(', '),
          includedInParentTotal: false,
          createdAt: now,
          updatedAt: now,
        };
        hhLivestockRecs.push(lr);
        allLivestockRecords.push(lr);
        totalLive += s.total;
        livestockRepeatRows.push({
          id: lrId,
          animal_type: s.code,
          categoryCode: s.code,
          categoryName: s.name,
          count: s.total,
          totalCount: s.total,
          maleCount: male,
          femaleCount: female,
          indigenousCount: ind,
          crossbredCount: cross,
          breed: s.indB,
          purpose: s.purpose.join(', '),
          daily_milk_liters: milk,
        });

        // Add sample individual animal rows for household #1 cows to showcase individual mode too
        if (i === 0 && s.code === 'cow') {
          for (let a = 1; a <= s.total; a++) {
            allIndividualAnimals.push({
              id: generateId('ani'),
              projectId,
              responseId: respDbId,
              livestockRecordId: lrId,
              surveyId,
              householdId: hhId,
              respondentId: respId,
              blockId: vl.block.unit.id,
              blockName: vl.block.unit.name,
              villageId: vl.unit.id,
              villageName: vl.unit.name,
              categoryCode: 'cow',
              categoryName: 'Cow',
              animalTag: `H001-C${a}`,
              sex: 'female',
              breedType: a <= 2 ? 'indigenous' : 'crossbred',
              breedName: a <= 2 ? 'Sahiwal' : 'HF Cross',
              ageMonths: 36 + a * 8,
              ageGroup: 'adult',
              lactationStatus: a <= 2 ? 'lactating' : 'pregnant',
              dailyMilkLiters: a <= 2 ? 9 : 0,
              purpose: 'Dairy / Milk',
              healthStatus: 'Healthy',
              createdAt: now,
              updatedAt: now,
            });
          }
        }
      }
    }
    if (i === 7) totalLive = 5; // Intentional inconsistency on record #8!

    const annualIncome = Math.round((45000 + vl.block.incomeBias + totalLand * 42000 + totalLive * 8500 + (rand() - 0.5) * 35000) / 500) * 500;
    const dayOffset = Math.floor(rand() * 45);
    const dateObj = new Date(Date.now() - dayOffset * 86400000);
    const surveyDate = dateObj.toISOString().slice(0, 10);

    const memberRows: Array<Record<string, unknown>> = [];
    for (let m = 0; m < Math.min(hhSize, 4); m++) {
      memberRows.push({
        member_name: m === 0 ? names[i % names.length] : `Member ${m + 1}`,
        relation: m === 0 ? 'head' : m === 1 ? 'spouse' : m % 2 === 0 ? 'son' : 'daughter',
        member_age: m === 0 ? age : Math.max(4, Math.floor(age - 22 * (m >= 2 ? 1 : 0) - rand() * 5)),
        member_sex: m === 0 ? gender.toLowerCase() : rand() > 0.5 ? 'male' : 'female',
        education: pick(['illiterate', 'primary', 'secondary', 'higher_sec', 'graduate']),
        occupation: m === 0 ? pick(occupations) : 'Student/Household',
      });
    }

    const agriRows: Array<Record<string, unknown>> = totalLand > 0.3 ? [
      { crop_name: 'Wheat', season: 'rabi', area_ha: Math.round(totalLand * 0.6 * 100) / 100, irrigated: 'Yes', yield_quintal: Math.round(totalLand * 22 * 10) / 10 },
      { crop_name: 'Paddy', season: 'kharif', area_ha: Math.round(totalLand * 0.5 * 100) / 100, irrigated: 'Yes', yield_quintal: Math.round(totalLand * 25 * 10) / 10 },
    ] : [];

    const lat = (vl.unit.lat || 26.85) + (rand() - 0.5) * 0.022;
    const lng = (vl.unit.lng || 80.95) + (rand() - 0.5) * 0.022;

    responses.push({
      id: respDbId,
      projectId,
      surveyId,
      respondentId: respId,
      householdId: hhId,
      questionnaireId: qId,
      questionnaireVersionId: vId,
      versionNumber: 1,
      geoPath: {
        country: { levelId: 'country', levelName: 'Country', unitId: country.id, code: country.code, name: country.name },
        state: { levelId: 'state', levelName: 'State', unitId: state.id, code: state.code, name: state.name },
        district: { levelId: 'district', levelName: 'District', unitId: dist.id, code: dist.code, name: dist.name },
        tehsil: { levelId: 'tehsil', levelName: 'Tehsil', unitId: tehsil.id, code: tehsil.code, name: tehsil.name },
        block: { levelId: 'block', levelName: 'Development Block', unitId: vl.block.unit.id, code: vl.block.unit.code, name: vl.block.unit.name },
        gp: { levelId: 'gp', levelName: 'Gram Panchayat', unitId: vl.gp.id, code: vl.gp.code, name: vl.gp.name },
        village: { levelId: 'village', levelName: 'Village', unitId: vl.unit.id, code: vl.unit.code, name: vl.unit.name },
      },
      primaryGeoUnitId: vl.unit.id,
      surveyDate,
      surveyTime: `${String(8 + Math.floor(rand() * 9)).padStart(2, '0')}:${String(Math.floor(rand() * 60)).padStart(2, '0')}`,
      startedAt: new Date(dateObj.getTime() - 480000).toISOString(),
      submittedAt: dateObj.toISOString(),
      durationSeconds: i === 5 ? 18 : Math.floor(240 + rand() * 600),
      investigatorId: ownerId,
      investigatorName: owner?.name || 'Lead Researcher',
      createdBy: ownerId,
      lat: Math.round(lat * 1000000) / 1000000,
      lng: Math.round(lng * 1000000) / 1000000,
      accuracy: Math.round((4 + rand() * 14) * 10) / 10,
      locationSource: 'gps',
      answers: {
        respondent_name: `${names[i % names.length]} #${i + 1}`,
        contact_phone: `98000${String(10000 + i).slice(0, 5)}`,
        respondent_age: age,
        gender,
        social_category: pick(categories),
        household_size: hhSize,
        primary_occupation: pick(occupations),
        annual_income: Math.max(12000, annualIncome),
        irrigated_land_ha: irrigated,
        rainfed_land_ha: rainfed,
        total_land_ha: totalLand,
        owns_livestock: ownsLive,
        livestock_counting_method: 'separate_categories',
        total_livestock: totalLive,
        livestock_annual_income: ownsLive === 'Yes' ? totalLive * 9000 : null,
        drinking_water_source: pick(waters),
        house_type: pick(houses),
        infrastructure_rating: Math.floor(1 + rand() * 5),
        investigator_notes: 'Synthetic test record for QA & demo.',
      },
      repeatingData: {
        Household_Members: memberRows,
        Livestock_Records: livestockRepeatRows,
        Agricultural_Records: agriRows,
      },
      attachments: [],
      status: statuses[i % statuses.length],
      syncStatus: i % 5 === 0 ? 'pending' : 'local',
      syncVersion: 1,
      isSyntheticTest: true,
      updatedAt: now,
    });
  }

  await db.transaction(
    'rw',
    [
      db.projects, db.questionnaires, db.questionnaireVersions, db.geoUnits,
      db.samplingPlans, db.responses, db.livestockRecords, db.individualAnimals, db.settings,
    ],
    async () => {
      await db.projects.put(project);
      await db.questionnaires.put(projectQ);
      await db.questionnaireVersions.put(projectV);
      await db.geoUnits.bulkPut(units);
      await db.samplingPlans.put(samplingPlan);
      await db.responses.bulkPut(responses);
      if (allLivestockRecords.length > 0) await db.livestockRecords.bulkPut(allLivestockRecords);
      if (allIndividualAnimals.length > 0) await db.individualAnimals.bulkPut(allIndividualAnimals);
      const curSettings = (await db.settings.get('app')) || { ...DEFAULT_APP_SETTINGS };
      await db.settings.put({ ...curSettings, activeProjectId: projectId });
    }
  );

  await syncRecoveryMirrorFromDB();

  await logAudit({
    projectId,
    userId: ownerId,
    userName: owner?.name || 'Lead Researcher',
    action: 'GENERATE_SYNTHETIC_PROJECT',
    note: `Created synthetic test project with ${recordCount} records, ${allLivestockRecords.length} multi-category livestock rows across 3 blocks and 6 villages.`,
  });

  return projectId;
}
