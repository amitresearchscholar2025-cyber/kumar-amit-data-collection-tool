import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail as fbSendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, syncRecoveryMirrorFromDB, upsertAppSettings } from '../db/database';
import type {
  GeoUnit,
  LivestockRecord,
  Questionnaire,
  QuestionnaireVersion,
  ResearchProject,
  SurveyResponse,
  SyncQueueItem,
  UserAccount,
} from '../types';
import { generateId, ROLE_DEFAULT_PERMISSIONS } from './security';

export interface FirestoreErrorInfo {
  error: string;
  operationType: 'get' | 'list' | 'create' | 'update' | 'delete' | 'write';
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
  };
}

export type CloudSyncState = 'local' | 'connecting' | 'live' | 'syncing' | 'offline' | 'error';

export type SyncableCollection =
  | 'projects'
  | 'questionnaires'
  | 'geoUnits'
  | 'responses'
  | 'livestockRecords';

const COLLECTION_TO_ENTITY_TYPE: Record<SyncableCollection, SyncQueueItem['entityType']> = {
  projects: 'project',
  questionnaires: 'questionnaire',
  geoUnits: 'geo_unit',
  responses: 'response',
  livestockRecords: 'livestock',
};

const ENTITY_TYPE_TO_COLLECTION: Partial<Record<SyncQueueItem['entityType'], SyncableCollection>> = {
  project: 'projects',
  questionnaire: 'questionnaires',
  geo_unit: 'geoUnits',
  response: 'responses',
  livestock: 'livestockRecords',
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

// Real-time sync state & guards
let activeRealtimeUid: string | null = null;
let activeUnsubscribers: Array<() => void> = [];
let hooksInstalled = false;
let applyingRemoteDepth = 0;
let syncInFlight: Promise<{
  ok: boolean;
  pushed: number;
  pulled: number;
  deleted: number;
  skipped: number;
  message: string;
}> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushInFlight = false;
const dirtyUpserts = new Map<SyncableCollection, Set<string>>();
const dirtyDeletes = new Map<SyncableCollection, Set<string>>();
const statusListeners = new Set<(state: CloudSyncState, lastSyncAt?: string, error?: string) => void>();
let currentSyncState: CloudSyncState = 'local';
let lastSyncedTimestamp: string | undefined;

const UTF8_SAFE_BYTE_LIMIT = 900_000;

const VALID_PROJECT_STATUS = new Set(['active', 'paused', 'completed', 'archived', 'draft']);
const VALID_FORM_STATUS = new Set(['draft', 'published', 'archived']);
const VALID_RESP_STATUS = new Set(['draft', 'submitted', 'under_review', 'approved', 'returned']);

/** Pure helper: returns true only when remote timestamp is strictly newer than local. */
export function shouldApplyRemoteChange(
  localUpdatedAt: string | undefined | null,
  remoteUpdatedAt: string | undefined | null,
  localExists: boolean
): boolean {
  if (!localExists) return true;
  const remMs = remoteUpdatedAt ? Date.parse(remoteUpdatedAt) : NaN;
  const locMs = localUpdatedAt ? Date.parse(localUpdatedAt) : NaN;
  if (!Number.isFinite(remMs)) return false;
  if (!Number.isFinite(locMs)) return true;
  return remMs > locMs;
}

/** Pure helper: never wipe a local record from a remote removal if it has an unsynced local upsert. */
export function shouldDeleteLocalOnRemoteRemoval(hasPendingLocalUpsert: boolean): boolean {
  return !hasPendingLocalUpsert;
}

function emitStatus(state: CloudSyncState, lastSyncAt?: string, error?: string) {
  currentSyncState = state;
  if (lastSyncAt) lastSyncedTimestamp = lastSyncAt;
  for (const cb of statusListeners) {
    try {
      cb(state, lastSyncedTimestamp, error);
    } catch {
      // Ignore listener error
    }
  }
}

export function subscribeCloudSyncStatus(
  listener: (state: CloudSyncState, lastSyncAt?: string, error?: string) => void
): () => void {
  statusListeners.add(listener);
  listener(currentSyncState, lastSyncedTimestamp);
  return () => {
    statusListeners.delete(listener);
  };
}

export function getActiveCloudUid(): string | null {
  return activeRealtimeUid || cachedAuth?.currentUser?.uid || null;
}

async function withRemoteApplyGuard<T>(fn: () => Promise<T>): Promise<T> {
  applyingRemoteDepth++;
  try {
    return await fn();
  } finally {
    applyingRemoteDepth = Math.max(0, applyingRemoteDepth - 1);
  }
}

function addDirty(map: Map<SyncableCollection, Set<string>>, col: SyncableCollection, id: string) {
  if (!id) return;
  let set = map.get(col);
  if (!set) {
    set = new Set<string>();
    map.set(col, set);
  }
  set.add(id);
}

function removeDirty(map: Map<SyncableCollection, Set<string>>, col: SyncableCollection, id: string) {
  map.get(col)?.delete(id);
}

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig?.apiKey &&
      firebaseConfig?.projectId &&
      firebaseConfig?.firestoreDatabaseId
  );
}

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured()) return null;
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(app);
  void setPersistence(cachedAuth, browserLocalPersistence).catch(() => {});
  return cachedAuth;
}

export function getFirebaseFirestore(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  return cachedDb;
}

function buildErrorInfo(
  error: unknown,
  operationType: FirestoreErrorInfo['operationType'],
  path: string | null
): FirestoreErrorInfo {
  const auth = getFirebaseAuth();
  const u = auth?.currentUser;
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
    },
  };
}

function checkByteSize(jsonStr: string, maxChars: number): boolean {
  if (jsonStr.length > maxChars) return false;
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(jsonStr).length <= UTF8_SAFE_BYTE_LIMIT;
  }
  return jsonStr.length <= maxChars;
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/email-already-in-use') return 'This email is already registered. Please go to "Email Login" and Sign In.';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') return 'Incorrect email or password. Use "Forgot / Reset Password" if needed.';
  if (code === 'auth/user-not-found') return 'No account found with this email. Please create an account first.';
  if (code === 'auth/weak-password') return 'Password must be at least 6 characters long.';
  if (code === 'auth/invalid-email') return 'Please enter a valid email address (e.g. yourname@gmail.com).';
  if (code === 'auth/popup-closed-by-user') return 'Google Sign-In window was closed before completing login.';
  if (code === 'auth/popup-blocked') return 'Popup was blocked by the browser. Please allow popups or use Email & Password login.';
  if (code === 'auth/network-request-failed') return 'No internet connection right now. You can continue working offline and sync when back online.';
  return err instanceof Error ? err.message : 'Authentication failed.';
}

async function markQueueUpsertSynced(entityId: string, nowIso: string): Promise<void> {
  try {
    const items = await db.syncQueue
      .where('entityId')
      .equals(entityId)
      .and((q) => q.operation === 'upsert' && (q.status === 'pending' || q.status === 'failed'))
      .toArray();
    for (const it of items) {
      await db.syncQueue.update(it.id, { status: 'synced', lastError: undefined, updatedAt: nowIso });
    }
  } catch {
    // Non-fatal
  }
}

async function queueOfflineDelete(col: SyncableCollection, entityId: string, projectId = ''): Promise<void> {
  try {
    const entityType = COLLECTION_TO_ENTITY_TYPE[col];
    const now = new Date().toISOString();
    const existing = await db.syncQueue.where('entityId').equals(entityId).toArray();
    const pendingDelete = existing.find((q) => q.operation === 'delete');
    // Remove any stale pending upsert for this deleted entity
    for (const q of existing) {
      if (q.operation === 'upsert') await db.syncQueue.delete(q.id);
    }
    if (pendingDelete) {
      await db.syncQueue.update(pendingDelete.id, { status: 'pending', updatedAt: now });
      return;
    }
    await db.syncQueue.put({
      id: generateId('sq'),
      projectId,
      entityType,
      entityId,
      operation: 'delete',
      payload: { id: entityId },
      attempts: 0,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
  } catch {
    // Non-fatal
  }
}

async function pushSingleDocToFirestore(
  fs: Firestore,
  uid: string,
  col: SyncableCollection,
  id: string
): Promise<'pushed' | 'skipped' | 'missing'> {
  const nowIso = new Date().toISOString();

  if (col === 'projects') {
    const p = await db.projects.get(id);
    if (!p) return 'missing';
    const updatedProj: ResearchProject = { ...p, ownerUserId: uid, updatedAt: p.updatedAt || nowIso };
    const payloadJson = JSON.stringify(updatedProj);
    if (!checkByteSize(payloadJson, 250_000)) return 'skipped';
    await setDoc(doc(fs, 'users', uid, 'projects', p.id), {
      id: p.id,
      ownerId: uid,
      code: (p.code || 'PRJ').slice(0, 64),
      title: (p.title || 'Untitled Project').slice(0, 300),
      status: VALID_PROJECT_STATUS.has(p.status) ? p.status : 'active',
      isDeleted: Boolean(p.isDeleted),
      payloadJson,
      updatedAt: updatedProj.updatedAt,
    });
    await markQueueUpsertSynced(p.id, nowIso);
    return 'pushed';
  }

  if (col === 'questionnaires') {
    const q = await db.questionnaires.get(id);
    if (!q || q.isTemplate || !q.projectId) return 'missing';
    const vers = await db.questionnaireVersions.where('questionnaireId').equals(q.id).toArray();
    const updatedQ: Questionnaire = { ...q, ownerUserId: uid, updatedAt: q.updatedAt || nowIso };
    const payloadJson = JSON.stringify({ questionnaire: updatedQ, versions: vers });
    if (!checkByteSize(payloadJson, 700_000)) return 'skipped';
    await setDoc(doc(fs, 'users', uid, 'questionnaires', q.id), {
      id: q.id,
      ownerId: uid,
      projectId: q.projectId.slice(0, 128),
      title: (q.title || 'Untitled Questionnaire').slice(0, 300),
      currentVersion: Math.max(1, Math.round(q.currentVersion || 1)),
      status: VALID_FORM_STATUS.has(q.status) ? q.status : 'draft',
      isDeleted: Boolean(q.isDeleted),
      payloadJson,
      updatedAt: updatedQ.updatedAt,
    });
    await markQueueUpsertSynced(q.id, nowIso);
    return 'pushed';
  }

  if (col === 'geoUnits') {
    const g = await db.geoUnits.get(id);
    if (!g) return 'missing';
    const updatedAt = g.updatedAt || nowIso;
    const payloadJson = JSON.stringify({ ...g, updatedAt });
    if (!checkByteSize(payloadJson, 50_000)) return 'skipped';
    await setDoc(doc(fs, 'users', uid, 'geoUnits', g.id), {
      id: g.id,
      ownerId: uid,
      projectId: (g.projectId || '').slice(0, 128),
      code: (g.code || '').slice(0, 64),
      name: (g.name || '').slice(0, 200),
      payloadJson,
      updatedAt,
    });
    await markQueueUpsertSynced(g.id, nowIso);
    return 'pushed';
  }

  if (col === 'responses') {
    const r = await db.responses.get(id);
    if (!r) return 'missing';
    const cleanResp: SurveyResponse = { ...r, syncStatus: 'synced', updatedAt: r.updatedAt || nowIso };
    const payloadJson = JSON.stringify(cleanResp);
    if (!checkByteSize(payloadJson, 500_000)) return 'skipped';
    await setDoc(doc(fs, 'users', uid, 'responses', r.id), {
      id: r.id,
      ownerId: uid,
      projectId: (r.projectId || '').slice(0, 128),
      questionnaireId: (r.questionnaireId || '').slice(0, 128),
      surveyId: (r.surveyId || r.id).slice(0, 128),
      syncVersion: Math.max(1, Math.round(r.syncVersion || 1)),
      status: VALID_RESP_STATUS.has(r.status) ? r.status : 'draft',
      payloadJson,
      updatedAt: cleanResp.updatedAt,
    });
    if (r.syncStatus !== 'synced') {
      await withRemoteApplyGuard(async () => {
        await db.responses.update(r.id, { syncStatus: 'synced' });
      });
    }
    await markQueueUpsertSynced(r.id, nowIso);
    return 'pushed';
  }

  if (col === 'livestockRecords') {
    const l = await db.livestockRecords.get(id);
    if (!l) return 'missing';
    const updatedAt = l.updatedAt || nowIso;
    const payloadJson = JSON.stringify({ ...l, updatedAt });
    if (!checkByteSize(payloadJson, 50_000)) return 'skipped';
    await setDoc(doc(fs, 'users', uid, 'livestockRecords', l.id), {
      id: l.id,
      ownerId: uid,
      projectId: (l.projectId || '').slice(0, 128),
      responseId: (l.responseId || '').slice(0, 128),
      householdId: (l.householdId || '').slice(0, 128),
      payloadJson,
      updatedAt,
    });
    await markQueueUpsertSynced(l.id, nowIso);
    return 'pushed';
  }

  return 'missing';
}

async function drainPendingCloudDeletes(fs: Firestore, uid: string): Promise<number> {
  const pendingDeletes = await db.syncQueue
    .filter((q) => q.operation === 'delete' && (q.status === 'pending' || q.status === 'failed'))
    .toArray();

  let deleted = 0;
  for (const item of pendingDeletes) {
    const col = ENTITY_TYPE_TO_COLLECTION[item.entityType];
    if (!col) {
      await db.syncQueue.delete(item.id);
      continue;
    }
    try {
      await deleteDoc(doc(fs, 'users', uid, col, item.entityId));
      await db.syncQueue.delete(item.id);
      removeDirty(dirtyDeletes, col, item.entityId);
      deleted++;
    } catch (err) {
      console.warn('Cloud delete retry pending:', buildErrorInfo(err, 'delete', `users/${uid}/${col}/${item.entityId}`));
      await db.syncQueue.update(item.id, {
        status: 'failed',
        attempts: (item.attempts || 0) + 1,
        lastError: err instanceof Error ? err.message : String(err),
        updatedAt: new Date().toISOString(),
      });
    }
  }
  return deleted;
}

function scheduleFlushDirty() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushDirtyToFirebase();
  }, 300);
}

/**
 * Immediately pushes any locally created/edited/deleted documents to Firestore
 * so another device logged into the same account receives updates in real time.
 */
export async function flushDirtyToFirebase(): Promise<void> {
  if (flushInFlight) return;
  const fs = getFirebaseFirestore();
  const uid = getActiveCloudUid();
  if (!fs || !uid) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitStatus('offline');
    return;
  }

  // Snapshot pending sets and clear so concurrent edits reschedule cleanly
  const deletesToRun: Array<[SyncableCollection, string]> = [];
  for (const [col, set] of dirtyDeletes.entries()) {
    for (const id of set) deletesToRun.push([col, id]);
    set.clear();
  }
  const upsertsToRun: Array<[SyncableCollection, string]> = [];
  for (const [col, set] of dirtyUpserts.entries()) {
    for (const id of set) upsertsToRun.push([col, id]);
    set.clear();
  }

  if (deletesToRun.length === 0 && upsertsToRun.length === 0) return;

  flushInFlight = true;
  emitStatus('syncing');
  let hadError = false;

  try {
    // Run deletes first so deleted records are removed before any upserts
    for (const [col, id] of deletesToRun) {
      try {
        await deleteDoc(doc(fs, 'users', uid, col, id));
        const qItems = await db.syncQueue
          .where('entityId')
          .equals(id)
          .and((q) => q.operation === 'delete')
          .toArray();
        for (const it of qItems) await db.syncQueue.delete(it.id);
      } catch (err) {
        hadError = true;
        addDirty(dirtyDeletes, col, id);
        console.warn('Realtime delete failed (queued for retry):', buildErrorInfo(err, 'delete', `users/${uid}/${col}/${id}`));
      }
    }

    for (const [col, id] of upsertsToRun) {
      try {
        await pushSingleDocToFirestore(fs, uid, col, id);
      } catch (err) {
        hadError = true;
        addDirty(dirtyUpserts, col, id);
        console.warn('Realtime push failed (will retry):', buildErrorInfo(err, 'write', `users/${uid}/${col}/${id}`));
      }
    }

    if (hadError) {
      emitStatus('error', undefined, 'Some changes queued for retry.');
    } else {
      const nowIso = new Date().toISOString();
      const cfg = await db.syncConfig.get('default');
      if (cfg) await db.syncConfig.update('default', { lastSyncAt: nowIso });
      emitStatus(activeRealtimeUid ? 'live' : 'local', nowIso);
    }
  } finally {
    flushInFlight = false;
    if (
      Array.from(dirtyUpserts.values()).some((s) => s.size > 0) ||
      Array.from(dirtyDeletes.values()).some((s) => s.size > 0)
    ) {
      scheduleFlushDirty();
    }
  }
}

/**
 * Installs Dexie hooks once so ANY create/update/delete anywhere in the app
 * automatically pushes to Firestore in real time when signed in (zero echo loops!).
 */
function installRealtimePushHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;

  const wireTable = (
    table: typeof db.projects | typeof db.questionnaires | typeof db.geoUnits | typeof db.responses | typeof db.livestockRecords,
    col: SyncableCollection,
    shouldSyncObj?: (obj: Record<string, unknown>) => boolean
  ) => {
    table.hook('creating', function (primKey, obj) {
      if (applyingRemoteDepth > 0 || !getActiveCloudUid()) return;
      const rec = obj as unknown as Record<string, unknown>;
      if (shouldSyncObj && !shouldSyncObj(rec)) return;
      const id = String(rec?.id || primKey || '');
      if (!id) return;
      removeDirty(dirtyDeletes, col, id);
      addDirty(dirtyUpserts, col, id);
      scheduleFlushDirty();
    });

    table.hook('updating', function (mods, primKey, obj) {
      if (applyingRemoteDepth > 0 || !getActiveCloudUid()) return;
      const merged = { ...(obj as unknown as Record<string, unknown>), ...(mods as Record<string, unknown>) };
      if (shouldSyncObj && !shouldSyncObj(merged)) return;
      const id = String(merged?.id || primKey || '');
      if (!id) return;
      removeDirty(dirtyDeletes, col, id);
      addDirty(dirtyUpserts, col, id);
      scheduleFlushDirty();
    });

    table.hook('deleting', function (primKey, obj) {
      if (applyingRemoteDepth > 0 || !getActiveCloudUid()) return;
      const rec = obj as unknown as Record<string, unknown> | undefined;
      if (shouldSyncObj && rec && !shouldSyncObj(rec)) return;
      const id = String(rec?.id || primKey || '');
      if (!id) return;
      const projectId = String(rec?.projectId || '');
      removeDirty(dirtyUpserts, col, id);
      addDirty(dirtyDeletes, col, id);
      // Persist delete tombstone into syncQueue outside synchronous transaction tick
      setTimeout(() => {
        void queueOfflineDelete(col, id, projectId);
      }, 0);
      scheduleFlushDirty();
    });
  };

  wireTable(db.projects, 'projects');
  wireTable(db.questionnaires, 'questionnaires', (q) => !q.isTemplate && Boolean(q.projectId));
  wireTable(db.geoUnits, 'geoUnits');
  wireTable(db.responses, 'responses');
  wireTable(db.livestockRecords, 'livestockRecords');

  // When a QuestionnaireVersion is added or edited, push its parent bundled Questionnaire doc!
  const markParentQ = (obj: unknown) => {
    if (applyingRemoteDepth > 0 || !getActiveCloudUid()) return;
    const v = obj as Partial<QuestionnaireVersion> | undefined;
    if (!v?.questionnaireId || !v?.projectId) return;
    addDirty(dirtyUpserts, 'questionnaires', v.questionnaireId);
    scheduleFlushDirty();
  };
  db.questionnaireVersions.hook('creating', (_pk, obj) => markParentQ(obj));
  db.questionnaireVersions.hook('updating', (mods, _pk, obj) => markParentQ({ ...obj, ...mods }));
}

async function hasPendingQueueOp(
  entityId: string,
  op: 'upsert' | 'delete',
  col?: SyncableCollection
): Promise<boolean> {
  if (col) {
    if (op === 'upsert' && dirtyUpserts.get(col)?.has(entityId)) return true;
    if (op === 'delete' && dirtyDeletes.get(col)?.has(entityId)) return true;
  }
  try {
    const items = await db.syncQueue
      .where('entityId')
      .equals(entityId)
      .and((q) => q.operation === op && (q.status === 'pending' || q.status === 'failed'))
      .count();
    return items > 0;
  } catch {
    return false;
  }
}

/**
 * Starts real-time Firestore `onSnapshot` listeners for ALL 5 user-isolated collections.
 * Any change saved on Laptop appears immediately on Android Mobile (and vice versa) with zero refresh!
 */
export function startRealtimeFirebaseSync(uid: string): () => void {
  const fs = getFirebaseFirestore();
  if (!fs || !uid) return () => {};

  installRealtimePushHooks();

  // Avoid duplicate listeners for the same uid
  if (activeRealtimeUid === uid && activeUnsubscribers.length > 0) {
    return () => stopRealtimeFirebaseSync();
  }

  stopRealtimeFirebaseSync();
  activeRealtimeUid = uid;
  emitStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting');

  const markLive = () => {
    const nowIso = new Date().toISOString();
    emitStatus('live', nowIso);
  };

  const handleListenerError = (colName: string) => (err: unknown) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      emitStatus('offline');
      return;
    }
    console.warn(`Firestore realtime listener error (${colName}):`, buildErrorInfo(err, 'list', `users/${uid}/${colName}`));
    emitStatus('error', undefined, err instanceof Error ? err.message : String(err));
  };

  // 1. Projects listener
  const unsubProjects = onSnapshot(
    collection(fs, 'users', uid, 'projects'),
    async (snap) => {
      let changed = false;
      for (const change of snap.docChanges()) {
        const docId = change.doc.id;
        if (change.type === 'removed') {
          if (shouldDeleteLocalOnRemoteRemoval(await hasPendingQueueOp(docId, 'upsert', 'projects'))) {
            await withRemoteApplyGuard(() => db.projects.delete(docId));
            changed = true;
          }
          continue;
        }
        if (await hasPendingQueueOp(docId, 'delete', 'projects')) continue;
        const raw = change.doc.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as ResearchProject;
          if (!parsed.id) continue;
          const loc = await db.projects.get(parsed.id);
          if (shouldApplyRemoteChange(loc?.updatedAt, String(raw.updatedAt || parsed.updatedAt || ''), Boolean(loc))) {
            await withRemoteApplyGuard(() => db.projects.put(parsed));
            changed = true;
          }
        } catch {
          // Ignore malformed remote doc
        }
      }
      if (changed) void syncRecoveryMirrorFromDB();
      markLive();
    },
    handleListenerError('projects')
  );

  // 2. Questionnaires (+ bundled versions) listener
  const unsubQs = onSnapshot(
    collection(fs, 'users', uid, 'questionnaires'),
    async (snap) => {
      let changed = false;
      for (const change of snap.docChanges()) {
        const docId = change.doc.id;
        if (change.type === 'removed') {
          if (shouldDeleteLocalOnRemoteRemoval(await hasPendingQueueOp(docId, 'upsert', 'questionnaires'))) {
            await withRemoteApplyGuard(async () => {
              await db.questionnaireVersions.where('questionnaireId').equals(docId).delete();
              await db.questionnaires.delete(docId);
            });
            changed = true;
          }
          continue;
        }
        if (await hasPendingQueueOp(docId, 'delete', 'questionnaires')) continue;
        const raw = change.doc.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as {
            questionnaire?: Questionnaire;
            versions?: QuestionnaireVersion[];
          };
          if (!parsed.questionnaire?.id) continue;
          const loc = await db.questionnaires.get(parsed.questionnaire.id);
          if (
            shouldApplyRemoteChange(
              loc?.updatedAt,
              String(raw.updatedAt || parsed.questionnaire.updatedAt || ''),
              Boolean(loc)
            )
          ) {
            await withRemoteApplyGuard(async () => {
              await db.questionnaires.put(parsed.questionnaire!);
              if (parsed.versions && parsed.versions.length > 0) {
                await db.questionnaireVersions.bulkPut(parsed.versions);
              }
            });
            changed = true;
          }
        } catch {
          // Ignore
        }
      }
      if (changed) void syncRecoveryMirrorFromDB();
      markLive();
    },
    handleListenerError('questionnaires')
  );

  // 3. Geographical Units listener
  const unsubGeo = onSnapshot(
    collection(fs, 'users', uid, 'geoUnits'),
    async (snap) => {
      for (const change of snap.docChanges()) {
        const docId = change.doc.id;
        if (change.type === 'removed') {
          if (shouldDeleteLocalOnRemoteRemoval(await hasPendingQueueOp(docId, 'upsert', 'geoUnits'))) {
            await withRemoteApplyGuard(() => db.geoUnits.delete(docId));
          }
          continue;
        }
        if (await hasPendingQueueOp(docId, 'delete', 'geoUnits')) continue;
        const raw = change.doc.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as GeoUnit;
          if (!parsed.id) continue;
          const loc = await db.geoUnits.get(parsed.id);
          if (shouldApplyRemoteChange(loc?.updatedAt, String(raw.updatedAt || parsed.updatedAt || ''), Boolean(loc))) {
            await withRemoteApplyGuard(() => db.geoUnits.put(parsed));
          }
        } catch {
          // Ignore
        }
      }
      markLive();
    },
    handleListenerError('geoUnits')
  );

  // 4. Survey Responses listener
  const unsubResponses = onSnapshot(
    collection(fs, 'users', uid, 'responses'),
    async (snap) => {
      for (const change of snap.docChanges()) {
        const docId = change.doc.id;
        if (change.type === 'removed') {
          if (shouldDeleteLocalOnRemoteRemoval(await hasPendingQueueOp(docId, 'upsert', 'responses'))) {
            await withRemoteApplyGuard(async () => {
              await db.livestockRecords.where('responseId').equals(docId).delete();
              await db.individualAnimals.where('responseId').equals(docId).delete();
              await db.attachments.where('responseId').equals(docId).delete();
              await db.qualityIssues.where('responseId').equals(docId).delete();
              await db.responses.delete(docId);
            });
          }
          continue;
        }
        if (await hasPendingQueueOp(docId, 'delete', 'responses')) continue;
        const raw = change.doc.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as SurveyResponse;
          if (!parsed.id) continue;
          const loc = await db.responses.get(parsed.id);
          if (shouldApplyRemoteChange(loc?.updatedAt, String(raw.updatedAt || parsed.updatedAt || ''), Boolean(loc))) {
            await withRemoteApplyGuard(() => db.responses.put({ ...parsed, syncStatus: 'synced' }));
          }
        } catch {
          // Ignore
        }
      }
      markLive();
    },
    handleListenerError('responses')
  );

  // 5. Livestock Records listener
  const unsubLivestock = onSnapshot(
    collection(fs, 'users', uid, 'livestockRecords'),
    async (snap) => {
      for (const change of snap.docChanges()) {
        const docId = change.doc.id;
        if (change.type === 'removed') {
          if (shouldDeleteLocalOnRemoteRemoval(await hasPendingQueueOp(docId, 'upsert', 'livestockRecords'))) {
            await withRemoteApplyGuard(() => db.livestockRecords.delete(docId));
          }
          continue;
        }
        if (await hasPendingQueueOp(docId, 'delete', 'livestockRecords')) continue;
        const raw = change.doc.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as LivestockRecord;
          if (!parsed.id) continue;
          const loc = await db.livestockRecords.get(parsed.id);
          if (shouldApplyRemoteChange(loc?.updatedAt, String(raw.updatedAt || parsed.updatedAt || ''), Boolean(loc))) {
            await withRemoteApplyGuard(() => db.livestockRecords.put(parsed));
          }
        } catch {
          // Ignore
        }
      }
      markLive();
    },
    handleListenerError('livestockRecords')
  );

  activeUnsubscribers = [unsubProjects, unsubQs, unsubGeo, unsubResponses, unsubLivestock];
  return () => stopRealtimeFirebaseSync();
}

export function stopRealtimeFirebaseSync(): void {
  for (const unsub of activeUnsubscribers) {
    try {
      unsub();
    } catch {
      // Ignore
    }
  }
  activeUnsubscribers = [];
  activeRealtimeUid = null;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  emitStatus('local');
}

async function upsertLocalUserFromFirebase(
  fbUser: User,
  displayName?: string,
  institution?: string
): Promise<UserAccount> {
  const now = new Date().toISOString();
  const prev = await db.users.get(fbUser.uid);
  const cleanEmail = (fbUser.email || prev?.email || '').trim().toLowerCase();
  const finalName = displayName?.trim() || fbUser.displayName?.trim() || prev?.name || cleanEmail.split('@')[0] || 'Researcher';
  const localUser: UserAccount = {
    id: fbUser.uid,
    cloudUserId: fbUser.uid,
    name: finalName,
    email: cleanEmail,
    institution: institution?.trim() || prev?.institution,
    role: prev?.role || 'owner',
    permissions: prev?.permissions || { ...ROLE_DEFAULT_PERMISSIONS.owner },
    emailVerified: Boolean(fbUser.emailVerified),
    authProvider: 'firebase',
    assignedProjectIds: prev?.assignedProjectIds || [],
    assignedGeoUnitIds: prev?.assignedGeoUnitIds || [],
    active: true,
    createdAt: prev?.createdAt || now,
    updatedAt: now,
  };
  await db.users.put(localUser);
  await upsertAppSettings({ currentUserId: fbUser.uid });

  // Mirror user profile into Firestore under /users/{uid} (strictly owner-only)
  const fs = getFirebaseFirestore();
  if (fs && cleanEmail) {
    try {
      const profileRef = doc(fs, 'users', fbUser.uid);
      const existingSnap = await getDoc(profileRef);
      const createdAt = existingSnap.exists()
        ? String(existingSnap.data()?.createdAt || now)
        : now;
      const profilePayload: Record<string, unknown> = {
        uid: fbUser.uid,
        email: existingSnap.exists() ? String(existingSnap.data()?.email || cleanEmail) : cleanEmail,
        displayName: finalName.slice(0, 120),
        createdAt,
        updatedAt: now,
      };
      if (localUser.institution) {
        profilePayload.institution = localUser.institution.slice(0, 200);
      }
      await setDoc(profileRef, profilePayload);
    } catch (e) {
      console.warn('Firestore profile sync warning:', buildErrorInfo(e, 'write', `users/${fbUser.uid}`));
    }
  }
  return localUser;
}

export async function firebaseRegister(
  name: string,
  email: string,
  password: string,
  institution = ''
): Promise<{ ok: boolean; user?: UserAccount; needsEmailVerification?: boolean; message: string }> {
  const auth = getFirebaseAuth();
  if (!auth) return { ok: false, message: 'Firebase Cloud is not configured.' };
  const cleanEmail = email.trim().toLowerCase();
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() }).catch(() => {});
    }
    await sendEmailVerification(cred.user).catch(() => {});
    const localUser = await upsertLocalUserFromFirebase(cred.user, name, institution);
    startRealtimeFirebaseSync(cred.user.uid);
    const syncRes = await syncAllWithFirebase(cred.user.uid);
    return {
      ok: true,
      user: localUser,
      needsEmailVerification: !cred.user.emailVerified,
      message: `Account created & connected to Live Cloud Sync! Verification email sent to ${cleanEmail}. ${syncRes.message}`,
    };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err) };
  }
}

export async function firebaseLogin(
  email: string,
  password: string
): Promise<{ ok: boolean; user?: UserAccount; message: string }> {
  const auth = getFirebaseAuth();
  if (!auth) return { ok: false, message: 'Firebase Cloud is not configured.' };
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    const localUser = await upsertLocalUserFromFirebase(cred.user);
    startRealtimeFirebaseSync(cred.user.uid);
    const syncRes = await syncAllWithFirebase(cred.user.uid);
    return {
      ok: true,
      user: localUser,
      message: syncRes.ok
        ? `Welcome back, ${localUser.name}! Live Sync active (${syncRes.pushed} uploaded, ${syncRes.pulled} downloaded).`
        : `Welcome back, ${localUser.name}! (${syncRes.message})`,
    };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err) };
  }
}

export async function firebaseGoogleLogin(): Promise<{ ok: boolean; user?: UserAccount; message: string }> {
  const auth = getFirebaseAuth();
  if (!auth) return { ok: false, message: 'Firebase Cloud is not configured.' };
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    const localUser = await upsertLocalUserFromFirebase(cred.user);
    startRealtimeFirebaseSync(cred.user.uid);
    const syncRes = await syncAllWithFirebase(cred.user.uid);
    return {
      ok: true,
      user: localUser,
      message: syncRes.ok
        ? `Signed in with Google as ${localUser.email}! Live Sync active (${syncRes.pushed} up, ${syncRes.pulled} down).`
        : `Signed in with Google as ${localUser.email}!`,
    };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err) };
  }
}

export async function firebaseResetPassword(email: string): Promise<{ ok: boolean; message: string }> {
  const auth = getFirebaseAuth();
  if (!auth) return { ok: false, message: 'Firebase Cloud is not configured.' };
  try {
    const cleanEmail = email.trim().toLowerCase();
    await fbSendPasswordResetEmail(auth, cleanEmail);
    return {
      ok: true,
      message: `Password reset email sent to ${cleanEmail}! Check your inbox/spam folder.`,
    };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err) };
  }
}

export async function firebaseResendVerification(): Promise<{ ok: boolean; message: string }> {
  const auth = getFirebaseAuth();
  if (!auth?.currentUser) return { ok: false, message: 'Please sign in first.' };
  try {
    await sendEmailVerification(auth.currentUser);
    return { ok: true, message: `Verification email resent to ${auth.currentUser.email}.` };
  } catch (err) {
    return { ok: false, message: mapFirebaseAuthError(err) };
  }
}

export async function firebaseLogout(): Promise<void> {
  stopRealtimeFirebaseSync();
  const auth = getFirebaseAuth();
  if (auth) {
    await signOut(auth).catch(() => {});
  }
}

export function subscribeFirebaseAuth(
  onUser: (user: UserAccount | null, fbUser: User | null) => void
): () => void {
  const auth = getFirebaseAuth();
  if (!auth) return () => {};
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      stopRealtimeFirebaseSync();
      onUser(null, null);
      return;
    }
    const localUser = await upsertLocalUserFromFirebase(fbUser);
    onUser(localUser, fbUser);
  });
}

/**
 * Full bi-directional Cloud Sync between local Dexie IndexedDB and per-user Firestore (/users/{uid}/...)
 * 1. Drains pending cloud deletes FIRST (so deleted items never resurrect!)
 * 2. Pushes newer local items & clears their pending syncQueue flags
 * 3. Pulls newer remote items without echoing back
 */
export async function syncAllWithFirebase(explicitUid?: string): Promise<{
  ok: boolean;
  pushed: number;
  pulled: number;
  deleted: number;
  skipped: number;
  message: string;
}> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const auth = getFirebaseAuth();
    const fs = getFirebaseFirestore();
    const uid = explicitUid || auth?.currentUser?.uid;
    if (!fs || !uid) {
      emitStatus('local');
      return { ok: false, pushed: 0, pulled: 0, deleted: 0, skipped: 0, message: 'Sign in with Email/Google to sync across devices.' };
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      emitStatus('offline');
      return { ok: false, pushed: 0, pulled: 0, deleted: 0, skipped: 0, message: 'Offline — all changes safely saved locally.' };
    }

    emitStatus('syncing');
    let pushed = 0;
    let pulled = 0;
    let deleted = 0;
    let skipped = 0;
    const nowIso = new Date().toISOString();

    try {
      // 0. Drain pending offline deletes FIRST so Firestore never resurrects deleted items!
      deleted = await drainPendingCloudDeletes(fs, uid);

      // Build set of remaining failed/pending delete IDs so we skip pulling them too
      const pendingDeleteIds = new Set(
        (await db.syncQueue.filter((q) => q.operation === 'delete').toArray()).map((q) => q.entityId)
      );

      // 1. Projects
      const remoteProjMap = new Map<string, { updatedAt: string; data: ResearchProject }>();
      const projSnap = await getDocs(collection(fs, 'users', uid, 'projects'));
      projSnap.forEach((ds) => {
        const raw = ds.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as ResearchProject;
          if (parsed.id) remoteProjMap.set(parsed.id, { updatedAt: String(raw.updatedAt || ''), data: parsed });
        } catch {
          // Ignore malformed remote doc
        }
      });

      const localProjects = await db.projects.toArray();
      const localProjMap = new Map(localProjects.map((p) => [p.id, p]));

      for (const p of localProjects) {
        const rem = remoteProjMap.get(p.id);
        const localTs = new Date(p.updatedAt || nowIso).getTime();
        const remTs = rem ? new Date(rem.updatedAt).getTime() : 0;
        if (!rem || localTs > remTs) {
          const res = await pushSingleDocToFirestore(fs, uid, 'projects', p.id);
          if (res === 'pushed') pushed++;
          else if (res === 'skipped') skipped++;
        }
      }
      for (const [pid, rem] of remoteProjMap.entries()) {
        if (pendingDeleteIds.has(pid)) continue;
        const loc = localProjMap.get(pid);
        if (shouldApplyRemoteChange(loc?.updatedAt, rem.updatedAt, Boolean(loc))) {
          await withRemoteApplyGuard(() => db.projects.put(rem.data));
          pulled++;
        }
      }

      // 2. Questionnaires (bundled with all versions)
      const remoteQMap = new Map<string, { updatedAt: string; q: Questionnaire; versions: QuestionnaireVersion[] }>();
      const qSnap = await getDocs(collection(fs, 'users', uid, 'questionnaires'));
      qSnap.forEach((ds) => {
        const raw = ds.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as {
            questionnaire?: Questionnaire;
            versions?: QuestionnaireVersion[];
          };
          if (parsed.questionnaire?.id) {
            remoteQMap.set(parsed.questionnaire.id, {
              updatedAt: String(raw.updatedAt || ''),
              q: parsed.questionnaire,
              versions: parsed.versions || [],
            });
          }
        } catch {
          // Ignore
        }
      });

      const localQs = await db.questionnaires.filter((q) => !q.isTemplate && Boolean(q.projectId)).toArray();
      const localQMap = new Map(localQs.map((q) => [q.id, q]));

      for (const q of localQs) {
        const rem = remoteQMap.get(q.id);
        const localTs = new Date(q.updatedAt || nowIso).getTime();
        const remTs = rem ? new Date(rem.updatedAt).getTime() : 0;
        if (!rem || localTs > remTs) {
          const res = await pushSingleDocToFirestore(fs, uid, 'questionnaires', q.id);
          if (res === 'pushed') pushed++;
          else if (res === 'skipped') skipped++;
        }
      }
      for (const [qid, rem] of remoteQMap.entries()) {
        if (pendingDeleteIds.has(qid)) continue;
        const loc = localQMap.get(qid);
        if (shouldApplyRemoteChange(loc?.updatedAt, rem.updatedAt, Boolean(loc))) {
          await withRemoteApplyGuard(async () => {
            await db.questionnaires.put(rem.q);
            if (rem.versions.length > 0) await db.questionnaireVersions.bulkPut(rem.versions);
          });
          pulled++;
        }
      }

      // 3. Geographical Units
      const remoteGeoMap = new Map<string, { updatedAt: string; data: GeoUnit }>();
      const geoSnap = await getDocs(collection(fs, 'users', uid, 'geoUnits'));
      geoSnap.forEach((ds) => {
        const raw = ds.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as GeoUnit;
          if (parsed.id) remoteGeoMap.set(parsed.id, { updatedAt: String(raw.updatedAt || ''), data: parsed });
        } catch {
          // Ignore
        }
      });
      const localGeos = await db.geoUnits.toArray();
      const localGeoMap = new Map(localGeos.map((g) => [g.id, g]));
      for (const g of localGeos) {
        const rem = remoteGeoMap.get(g.id);
        if (!rem || new Date(g.updatedAt || nowIso).getTime() > new Date(rem.updatedAt).getTime()) {
          const res = await pushSingleDocToFirestore(fs, uid, 'geoUnits', g.id);
          if (res === 'pushed') pushed++;
          else if (res === 'skipped') skipped++;
        }
      }
      for (const [gid, rem] of remoteGeoMap.entries()) {
        if (pendingDeleteIds.has(gid)) continue;
        const loc = localGeoMap.get(gid);
        if (shouldApplyRemoteChange(loc?.updatedAt, rem.updatedAt, Boolean(loc))) {
          await withRemoteApplyGuard(() => db.geoUnits.put(rem.data));
          pulled++;
        }
      }

      // 4. Survey Responses
      const remoteRespMap = new Map<string, { updatedAt: string; data: SurveyResponse }>();
      const respSnap = await getDocs(collection(fs, 'users', uid, 'responses'));
      respSnap.forEach((ds) => {
        const raw = ds.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as SurveyResponse;
          if (parsed.id) remoteRespMap.set(parsed.id, { updatedAt: String(raw.updatedAt || ''), data: parsed });
        } catch {
          // Ignore
        }
      });
      const localResps = await db.responses.toArray();
      const localRespMap = new Map(localResps.map((r) => [r.id, r]));
      for (const r of localResps) {
        const rem = remoteRespMap.get(r.id);
        if (!rem || new Date(r.updatedAt || nowIso).getTime() > new Date(rem.updatedAt).getTime()) {
          const res = await pushSingleDocToFirestore(fs, uid, 'responses', r.id);
          if (res === 'pushed') pushed++;
          else if (res === 'skipped') skipped++;
        }
      }
      for (const [rid, rem] of remoteRespMap.entries()) {
        if (pendingDeleteIds.has(rid)) continue;
        const loc = localRespMap.get(rid);
        if (shouldApplyRemoteChange(loc?.updatedAt, rem.updatedAt, Boolean(loc))) {
          await withRemoteApplyGuard(() => db.responses.put({ ...rem.data, syncStatus: 'synced' }));
          pulled++;
        }
      }

      // 5. Relational Livestock Records
      const remoteLvMap = new Map<string, { updatedAt: string; data: LivestockRecord }>();
      const lvSnap = await getDocs(collection(fs, 'users', uid, 'livestockRecords'));
      lvSnap.forEach((ds) => {
        const raw = ds.data();
        try {
          const parsed = JSON.parse(String(raw.payloadJson || '{}')) as LivestockRecord;
          if (parsed.id) remoteLvMap.set(parsed.id, { updatedAt: String(raw.updatedAt || ''), data: parsed });
        } catch {
          // Ignore
        }
      });
      const localLv = await db.livestockRecords.toArray();
      const localLvMap = new Map(localLv.map((l) => [l.id, l]));
      for (const l of localLv) {
        const rem = remoteLvMap.get(l.id);
        if (!rem || new Date(l.updatedAt || nowIso).getTime() > new Date(rem.updatedAt).getTime()) {
          const res = await pushSingleDocToFirestore(fs, uid, 'livestockRecords', l.id);
          if (res === 'pushed') pushed++;
          else if (res === 'skipped') skipped++;
        }
      }
      for (const [lid, rem] of remoteLvMap.entries()) {
        if (pendingDeleteIds.has(lid)) continue;
        const loc = localLvMap.get(lid);
        if (shouldApplyRemoteChange(loc?.updatedAt, rem.updatedAt, Boolean(loc))) {
          await withRemoteApplyGuard(() => db.livestockRecords.put(rem.data));
          pulled++;
        }
      }

      const doneAt = new Date().toISOString();
      const cfg = await db.syncConfig.get('default');
      if (cfg) await db.syncConfig.update('default', { lastSyncAt: doneAt });
      await syncRecoveryMirrorFromDB();
      emitStatus(activeRealtimeUid ? 'live' : 'local', doneAt);
      const delNote = deleted > 0 ? `, ${deleted} deleted` : '';
      const skipNote = skipped > 0 ? ` (${skipped} oversized kept locally)` : '';
      return {
        ok: true,
        pushed,
        pulled,
        deleted,
        skipped,
        message: `Live Cloud Synced: ${pushed} uploaded, ${pulled} downloaded${delNote}${skipNote}.`,
      };
    } catch (err) {
      const info = buildErrorInfo(err, 'write', `users/${uid}`);
      console.error('Firebase sync error:', JSON.stringify(info));
      emitStatus('error', undefined, info.error);
      return {
        ok: false,
        pushed,
        pulled,
        deleted,
        skipped,
        message: `Sync paused (local data safe): ${info.error}`,
      };
    }
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}
