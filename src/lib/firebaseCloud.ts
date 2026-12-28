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
  doc,
  getDoc,
  getDocs,
  getFirestore,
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
  UserAccount,
} from '../types';
import { ROLE_DEFAULT_PERMISSIONS } from './security';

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

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

const UTF8_SAFE_BYTE_LIMIT = 900_000;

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
    const syncRes = await syncAllWithFirebase(cred.user.uid);
    return {
      ok: true,
      user: localUser,
      needsEmailVerification: !cred.user.emailVerified,
      message: `Account created & connected to Cloud! Verification email sent to ${cleanEmail}. ${syncRes.message}`,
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
    const syncRes = await syncAllWithFirebase(cred.user.uid);
    return {
      ok: true,
      user: localUser,
      message: syncRes.ok
        ? `Welcome back, ${localUser.name}! Synced: ${syncRes.pushed} uploaded, ${syncRes.pulled} downloaded.`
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
    const syncRes = await syncAllWithFirebase(cred.user.uid);
    return {
      ok: true,
      user: localUser,
      message: syncRes.ok
        ? `Signed in with Google as ${localUser.email}! Synced: ${syncRes.pushed} up, ${syncRes.pulled} down.`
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
      onUser(null, null);
      return;
    }
    const localUser = await upsertLocalUserFromFirebase(fbUser);
    onUser(localUser, fbUser);
  });
}

const VALID_PROJECT_STATUS = new Set(['active', 'paused', 'completed', 'archived', 'draft']);
const VALID_FORM_STATUS = new Set(['draft', 'published', 'archived']);
const VALID_RESP_STATUS = new Set(['draft', 'submitted', 'under_review', 'approved', 'returned']);

/**
 * Full bi-directional Cloud Sync between local Dexie IndexedDB and per-user Firestore (/users/{uid}/...)
 * Strictly honors offline-first safety: local data is NEVER deleted on failure or offline.
 */
export async function syncAllWithFirebase(explicitUid?: string): Promise<{
  ok: boolean;
  pushed: number;
  pulled: number;
  skipped: number;
  message: string;
}> {
  const auth = getFirebaseAuth();
  const fs = getFirebaseFirestore();
  const uid = explicitUid || auth?.currentUser?.uid;
  if (!fs || !uid) {
    return { ok: false, pushed: 0, pulled: 0, skipped: 0, message: 'Sign in with Email/Google to sync across devices.' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, pushed: 0, pulled: 0, skipped: 0, message: 'Offline — all changes safely saved locally.' };
  }

  let pushed = 0;
  let pulled = 0;
  let skipped = 0;
  const nowIso = new Date().toISOString();

  try {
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
        const updatedProj = { ...p, ownerUserId: uid, updatedAt: p.updatedAt || nowIso };
        const payloadJson = JSON.stringify(updatedProj);
        if (!checkByteSize(payloadJson, 250_000)) {
          skipped++;
          continue;
        }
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
        pushed++;
      }
    }
    for (const [pid, rem] of remoteProjMap.entries()) {
      const loc = localProjMap.get(pid);
      if (!loc || new Date(rem.updatedAt).getTime() > new Date(loc.updatedAt || 0).getTime()) {
        await db.projects.put(rem.data);
        pulled++;
      }
    }

    // 2. Questionnaires (bundled with all versions so historical schema stays linked!)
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
        const vers = await db.questionnaireVersions.where('questionnaireId').equals(q.id).toArray();
        const updatedQ = { ...q, ownerUserId: uid, updatedAt: q.updatedAt || nowIso };
        const payloadJson = JSON.stringify({ questionnaire: updatedQ, versions: vers });
        if (!checkByteSize(payloadJson, 700_000)) {
          skipped++;
          continue;
        }
        await setDoc(doc(fs, 'users', uid, 'questionnaires', q.id), {
          id: q.id,
          ownerId: uid,
          projectId: (q.projectId || 'global').slice(0, 128),
          title: (q.title || 'Untitled Questionnaire').slice(0, 300),
          currentVersion: Math.max(1, Math.round(q.currentVersion || 1)),
          status: VALID_FORM_STATUS.has(q.status) ? q.status : 'draft',
          isDeleted: Boolean(q.isDeleted),
          payloadJson,
          updatedAt: updatedQ.updatedAt,
        });
        pushed++;
      }
    }
    for (const [qid, rem] of remoteQMap.entries()) {
      const loc = localQMap.get(qid);
      if (!loc || new Date(rem.updatedAt).getTime() > new Date(loc.updatedAt || 0).getTime()) {
        await db.questionnaires.put(rem.q);
        if (rem.versions.length > 0) await db.questionnaireVersions.bulkPut(rem.versions);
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
        const payloadJson = JSON.stringify(g);
        if (!checkByteSize(payloadJson, 50_000)) { skipped++; continue; }
        await setDoc(doc(fs, 'users', uid, 'geoUnits', g.id), {
          id: g.id,
          ownerId: uid,
          projectId: (g.projectId || '').slice(0, 128),
          code: (g.code || '').slice(0, 64),
          name: (g.name || '').slice(0, 200),
          payloadJson,
          updatedAt: g.updatedAt || nowIso,
        });
        pushed++;
      }
    }
    for (const [gid, rem] of remoteGeoMap.entries()) {
      const loc = localGeoMap.get(gid);
      if (!loc || new Date(rem.updatedAt).getTime() > new Date(loc.updatedAt || 0).getTime()) {
        await db.geoUnits.put(rem.data);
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
        const cleanResp: SurveyResponse = { ...r, syncStatus: 'synced', updatedAt: r.updatedAt || nowIso };
        const payloadJson = JSON.stringify(cleanResp);
        if (!checkByteSize(payloadJson, 500_000)) { skipped++; continue; }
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
          await db.responses.update(r.id, { syncStatus: 'synced' });
        }
        pushed++;
      }
    }
    for (const [rid, rem] of remoteRespMap.entries()) {
      const loc = localRespMap.get(rid);
      if (!loc || new Date(rem.updatedAt).getTime() > new Date(loc.updatedAt || 0).getTime()) {
        await db.responses.put({ ...rem.data, syncStatus: 'synced' });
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
        const payloadJson = JSON.stringify(l);
        if (!checkByteSize(payloadJson, 50_000)) { skipped++; continue; }
        await setDoc(doc(fs, 'users', uid, 'livestockRecords', l.id), {
          id: l.id,
          ownerId: uid,
          projectId: (l.projectId || '').slice(0, 128),
          responseId: (l.responseId || '').slice(0, 128),
          householdId: (l.householdId || '').slice(0, 128),
          payloadJson,
          updatedAt: l.updatedAt || nowIso,
        });
        pushed++;
      }
    }
    for (const [lid, rem] of remoteLvMap.entries()) {
      const loc = localLvMap.get(lid);
      if (!loc || new Date(rem.updatedAt).getTime() > new Date(loc.updatedAt || 0).getTime()) {
        await db.livestockRecords.put(rem.data);
        pulled++;
      }
    }

    await syncRecoveryMirrorFromDB();
    const note = skipped > 0 ? ` (${skipped} oversized item(s) kept locally)` : '';
    return {
      ok: true,
      pushed,
      pulled,
      skipped,
      message: `Cloud synced: ${pushed} uploaded, ${pulled} downloaded${note}.`,
    };
  } catch (err) {
    const info = buildErrorInfo(err, 'write', `users/${uid}`);
    console.error('Firebase sync error:', JSON.stringify(info));
    return {
      ok: false,
      pushed,
      pulled,
      skipped,
      message: `Sync paused (local data safe): ${info.error}`,
    };
  }
}
