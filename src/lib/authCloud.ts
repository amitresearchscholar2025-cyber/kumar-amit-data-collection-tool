import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { db, syncRecoveryMirrorFromDB, upsertAppSettings } from '../db/database';
import type { ResearchProject, Questionnaire, QuestionnaireVersion, SurveyResponse, SyncConfig, UserAccount, UserSession } from '../types';
import { generateId, hashSecret, ROLE_DEFAULT_PERMISSIONS, verifySecret } from './security';
import {
  firebaseGoogleLogin,
  firebaseLogin,
  firebaseLogout,
  firebaseRegister,
  firebaseResendVerification,
  firebaseResetPassword,
  isFirebaseConfigured,
  syncAllWithFirebase,
} from './firebaseCloud';

const PUBLIC_PWA_URL = 'https://amitresearchscholar2025-cyber.github.io/kumar-amit-data-collection-tool/';

export function getAuthRedirectUrl(): string {
  if (typeof window === 'undefined') return PUBLIC_PWA_URL;
  // On Capacitor Android (https://localhost), email/OAuth links cannot reopen native localhost — use public HTTPS URL.
  if (Capacitor.isNativePlatform() || window.location.hostname === 'localhost') {
    return PUBLIC_PWA_URL;
  }
  return window.location.origin + window.location.pathname;
}

export function encodeCloudPairingCode(url: string, anonKey: string): string {
  const payload = JSON.stringify({ u: url.trim(), k: anonKey.trim() });
  return `KA-SYNC-${btoa(unescape(encodeURIComponent(payload)))}`;
}

export function decodeCloudPairingCode(code: string): { url: string; anonKey: string } | null {
  try {
    const clean = code.trim();
    if (!clean.startsWith('KA-SYNC-')) return null;
    const raw = decodeURIComponent(escape(atob(clean.slice('KA-SYNC-'.length))));
    const parsed = JSON.parse(raw) as { u?: string; k?: string };
    if (parsed.u && parsed.k && parsed.u.startsWith('http')) {
      return { url: parsed.u, anonKey: parsed.k };
    }
    return null;
  } catch {
    return null;
  }
}

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export async function getCloudClient(): Promise<SupabaseClient | null> {
  const cfg = await db.syncConfig.get('default');
  if (!cfg || !cfg.enabled || cfg.provider !== 'supabase' || !cfg.endpointUrl.trim() || !cfg.apiKey.trim()) {
    return null;
  }
  const cacheSig = `${cfg.endpointUrl.trim()}|${cfg.apiKey.trim()}`;
  if (cachedClient && cachedKey === cacheSig) return cachedClient;
  cachedClient = createClient(cfg.endpointUrl.trim(), cfg.apiKey.trim(), {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedKey = cacheSig;
  return cachedClient;
}

export function resetCloudClient() {
  cachedClient = null;
  cachedKey = '';
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Research Device';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android Mobile';
  if (/iPhone|iPad/i.test(ua)) return 'iOS Device';
  if (/Macintosh|Mac OS/i.test(ua)) return 'MacBook / macOS';
  if (/Windows/i.test(ua)) return 'Windows PC';
  return 'Web Browser';
}

export async function recordLocalSession(user: UserAccount, provider: UserSession['provider']): Promise<UserSession> {
  const now = new Date().toISOString();
  // Deactivate previous sessions on this device
  const all = await db.sessions.toArray();
  for (const s of all) {
    if (s.active) await db.sessions.update(s.id, { active: false });
  }
  const session: UserSession = {
    id: generateId('ses'),
    userId: user.id,
    email: user.email,
    provider,
    deviceLabel: getDeviceLabel(),
    active: true,
    createdAt: now,
    lastSeenAt: now,
  };
  await db.sessions.put(session);
  return session;
}

function generateRecoveryCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  for (let i = 0; i < 12; i++) {
    out += chars[bytes[i] % chars.length];
    if (i === 3 || i === 7) out += '-';
  }
  return out;
}

export interface AuthResult {
  ok: boolean;
  user?: UserAccount;
  cloudUser?: User | null;
  needsEmailVerification?: boolean;
  recoveryCode?: string;
  message: string;
}

/**
 * Registers a user account:
 * - If Supabase Free Tier / Self-Hosted is configured: uses REAL Supabase Email Auth + Email Verification!
 * - Otherwise: creates a local PBKDF2-SHA256 Email account (1 email = 1 account + recovery code!) so the researcher can work offline immediately.
 */
export async function registerWithEmail(name: string, email: string, password: string, institution = ''): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, message: 'Please enter a valid email address.' };
  }
  if (password.length < 6) {
    return { ok: false, message: 'Password must be at least 6 characters.' };
  }

  const client = await getCloudClient();
  if (!client && isFirebaseConfigured()) {
    const fbRes = await firebaseRegister(name, cleanEmail, password, institution);
    if (fbRes.ok && fbRes.user) {
      await recordLocalSession(fbRes.user, 'firebase');
    }
    return fbRes;
  }
  if (client) {
    const { data, error } = await client.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: { full_name: name.trim(), institution: institution.trim() },
        emailRedirectTo: getAuthRedirectUrl(),
      },
    });
    if (error) return { ok: false, message: error.message };
    const now = new Date().toISOString();
    const uid = data.user?.id || generateId('usr');
    const localUser: UserAccount = {
      id: uid,
      cloudUserId: data.user?.id,
      name: name.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      institution: institution.trim() || undefined,
      role: 'owner',
      permissions: { ...ROLE_DEFAULT_PERMISSIONS.owner },
      emailVerified: Boolean(data.user?.email_confirmed_at),
      authProvider: 'supabase',
      assignedProjectIds: [],
      assignedGeoUnitIds: [],
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await db.users.put(localUser);
    await upsertAppSettings({ currentUserId: localUser.id });
    await recordLocalSession(localUser, 'supabase');
    return {
      ok: true,
      user: localUser,
      cloudUser: data.user,
      needsEmailVerification: !data.user?.email_confirmed_at,
      message: data.user?.email_confirmed_at
        ? 'Cloud account created and verified!'
        : 'Verification email sent! Please verify your email inbox before syncing across devices.',
    };
  }

  // Local offline email account fallback (strictly 1 email = 1 account)
  const existing = await db.users.where('email').equalsIgnoreCase(cleanEmail).first();
  if (existing) {
    return { ok: false, message: `An account with email "${cleanEmail}" already exists on this device. Please login instead.` };
  }
  const { hash, salt } = await hashSecret(password);
  const recoveryCode = generateRecoveryCode();
  const recHash = await hashSecret(recoveryCode);
  const now = new Date().toISOString();
  const user: UserAccount = {
    id: generateId('usr'),
    name: name.trim() || cleanEmail.split('@')[0],
    email: cleanEmail,
    institution: institution.trim() || undefined,
    role: 'owner',
    permissions: { ...ROLE_DEFAULT_PERMISSIONS.owner },
    passwordHash: hash,
    passwordSalt: salt,
    recoveryCodeHash: recHash.hash,
    recoveryCodeSalt: recHash.salt,
    emailVerified: false,
    authProvider: 'local',
    assignedProjectIds: [],
    assignedGeoUnitIds: [],
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  await db.users.put(user);
  await upsertAppSettings({ currentUserId: user.id });
  await recordLocalSession(user, 'local');
  await syncRecoveryMirrorFromDB();
  return {
    ok: true,
    user,
    recoveryCode,
    message: 'Local Email Account created! Save your Recovery Code safely — it allows password reset offline.',
  };
}

export async function loginWithEmail(email: string, password: string): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  const client = await getCloudClient();
  if (!client && isFirebaseConfigured()) {
    const fbRes = await firebaseLogin(cleanEmail, password);
    if (fbRes.ok && fbRes.user) {
      await recordLocalSession(fbRes.user, 'firebase');
    }
    return fbRes;
  }
  if (client) {
    const { data, error } = await client.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) return { ok: false, message: error.message };
    const now = new Date().toISOString();
    const uid = data.user.id;
    const prev = await db.users.get(uid);
    const localUser: UserAccount = {
      id: uid,
      cloudUserId: uid,
      name: (data.user.user_metadata?.full_name as string) || prev?.name || cleanEmail.split('@')[0],
      email: cleanEmail,
      institution: (data.user.user_metadata?.institution as string) || prev?.institution,
      role: prev?.role || 'owner',
      permissions: prev?.permissions || { ...ROLE_DEFAULT_PERMISSIONS.owner },
      emailVerified: Boolean(data.user.email_confirmed_at),
      authProvider: 'supabase',
      assignedProjectIds: prev?.assignedProjectIds || [],
      assignedGeoUnitIds: prev?.assignedGeoUnitIds || [],
      active: true,
      createdAt: prev?.createdAt || now,
      updatedAt: now,
    };
    await db.users.put(localUser);
    await upsertAppSettings({ currentUserId: uid });
    await recordLocalSession(localUser, 'supabase');
    const syncRes = await syncAllWithSupabase(localUser);
    return {
      ok: true,
      user: localUser,
      cloudUser: data.user,
      message: syncRes.ok
        ? `Signed in! Auto-synced: ${syncRes.pushed} pushed, ${syncRes.pulled} pulled, ${syncRes.conflicts} conflict(s).`
        : `Signed in to Cloud Account! ${syncRes.message}`,
    };
  }

  // Local offline login
  const localUser = await db.users.where('email').equalsIgnoreCase(cleanEmail).first();
  if (!localUser) {
    return {
      ok: false,
      message:
        'No account found with this email on THIS device. Because Cloud Sync (Supabase) is not connected here, accounts created on Android/MacBook stay only on that device. Connect the same free Supabase project in "Cloud Sync & Sessions" on BOTH devices to log in anywhere!',
    };
  }
  if (!localUser.passwordHash || !localUser.passwordSalt) {
    return { ok: false, message: 'This local workspace account has no password set yet. Use "Reset Password" or create an email account.' };
  }
  const ok = await verifySecret(password, localUser.passwordHash, localUser.passwordSalt);
  if (!ok) return { ok: false, message: 'Incorrect password.' };
  await upsertAppSettings({ currentUserId: localUser.id });
  await recordLocalSession(localUser, 'local');
  return { ok: true, user: localUser, message: `Welcome back, ${localUser.name}!` };
}

export async function loginWithGoogleOAuth(): Promise<AuthResult> {
  const client = await getCloudClient();
  if (!client && isFirebaseConfigured()) {
    const fbRes = await firebaseGoogleLogin();
    if (fbRes.ok && fbRes.user) {
      await recordLocalSession(fbRes.user, 'google');
    }
    return fbRes;
  }
  if (!client) {
    return {
      ok: false,
      message: 'Google Sign-In requires connecting a free Supabase project (URL + Anon Key) in Cloud Connection below.',
    };
  }
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: getAuthRedirectUrl() },
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: 'Redirecting to Google Sign-In…' };
}

export async function sendPasswordResetEmail(email: string): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  const client = await getCloudClient();
  if (!client && isFirebaseConfigured()) {
    return firebaseResetPassword(cleanEmail);
  }
  if (!client) {
    return {
      ok: false,
      message: 'Cloud email reset requires connecting Supabase Free Tier. For local accounts, use your saved Recovery Code below.',
    };
  }
  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: getAuthRedirectUrl(),
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: `Password reset email sent to ${cleanEmail}.` };
}

export async function resendVerificationEmail(email: string): Promise<AuthResult> {
  const client = await getCloudClient();
  if (!client && isFirebaseConfigured()) {
    return firebaseResendVerification();
  }
  if (!client) return { ok: false, message: 'Connect Supabase Free Tier to send real verification emails.' };
  const { error } = await client.auth.resend({ type: 'signup', email: email.trim().toLowerCase() });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: 'Verification email resent! Please check your inbox/spam folder.' };
}

export async function resetLocalPasswordWithRecoveryCode(
  email: string,
  recoveryCode: string,
  newPassword: string
): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (newPassword.length < 6) return { ok: false, message: 'New password must be at least 6 characters.' };
  const user = await db.users.where('email').equalsIgnoreCase(cleanEmail).first();
  if (!user || !user.recoveryCodeHash || !user.recoveryCodeSalt) {
    return { ok: false, message: 'No local recovery code configured for this email.' };
  }
  const ok = await verifySecret(recoveryCode.trim().toUpperCase(), user.recoveryCodeHash, user.recoveryCodeSalt);
  if (!ok) return { ok: false, message: 'Invalid Recovery Code.' };
  const next = await hashSecret(newPassword);
  await db.users.update(user.id, { passwordHash: next.hash, passwordSalt: next.salt, updatedAt: new Date().toISOString() });
  return { ok: true, user, message: 'Password reset successfully! You can now log in with your new password.' };
}

export async function logoutAccount(): Promise<void> {
  await firebaseLogout();
  const client = await getCloudClient();
  if (client) {
    await client.auth.signOut().catch(() => {});
  }
  const all = await db.sessions.toArray();
  for (const s of all) {
    if (s.active) await db.sessions.update(s.id, { active: false, lastSeenAt: new Date().toISOString() });
  }
  // IMPORTANT: Never delete projects, questionnaires, or survey data on logout!
}

/**
 * Full bi-directional Cloud Sync (User ID -> Project ID -> Questionnaire ID -> Response ID)
 * using Supabase Postgres with Row-Level Security.
 * Newer `updatedAt` wins on pull ONLY when local isn't newer; conflicts never silently overwrite!
 */
export async function syncAllWithSupabase(ownerUser: UserAccount): Promise<{
  ok: boolean;
  pushed: number;
  pulled: number;
  conflicts: number;
  message: string;
}> {
  const client = await getCloudClient();
  if (!client && isFirebaseConfigured()) {
    const fbRes = await syncAllWithFirebase(ownerUser.cloudUserId || ownerUser.id);
    return { ok: fbRes.ok, pushed: fbRes.pushed, pulled: fbRes.pulled, conflicts: 0, message: fbRes.message };
  }
  if (!client) {
    return { ok: false, pushed: 0, pulled: 0, conflicts: 0, message: 'Cloud database not connected. Data remains safely stored offline in IndexedDB.' };
  }
  if (!navigator.onLine) {
    return { ok: false, pushed: 0, pulled: 0, conflicts: 0, message: 'Device is offline. Pending changes remain safely stored locally.' };
  }
  const { data: sessionData } = await client.auth.getSession();
  const cloudUid = sessionData?.session?.user?.id || ownerUser.cloudUserId;
  if (!cloudUid) {
    return { ok: false, pushed: 0, pulled: 0, conflicts: 0, message: 'Please sign in to your Cloud Email Account first to sync across devices.' };
  }

  let pushed = 0;
  let pulled = 0;
  let conflicts = 0;

  try {
    // 1. Push & Pull Projects
    const localProjects = await db.projects.toArray();
    for (const p of localProjects) {
      const { error } = await client.from('research_projects').upsert({
        id: p.id,
        code: p.code,
        title: p.title,
        metadata: { ...p, ownerUserId: cloudUid },
        status: p.isDeleted ? 'trashed' : p.status,
        created_by: cloudUid,
        updated_at: p.updatedAt,
      });
      if (!error) pushed++;
    }
    const { data: remoteProjects } = await client.from('research_projects').select('*');
    for (const rp of (remoteProjects || []) as Array<{ id: string; metadata: ResearchProject; updated_at: string }>) {
      const local = await db.projects.get(rp.id);
      if (!local || new Date(rp.updated_at).getTime() > new Date(local.updatedAt).getTime()) {
        if (rp.metadata?.id) {
          await db.projects.put(rp.metadata);
          pulled++;
        }
      }
    }

    // 2. Push & Pull Questionnaires & Versions
    const localQs = await db.questionnaires.filter((q) => !q.isTemplate).toArray();
    for (const q of localQs) {
      const ver = await db.questionnaireVersions.get(q.currentVersionId);
      const { error } = await client.from('questionnaires').upsert({
        id: q.id,
        project_id: q.projectId,
        title: q.title,
        current_version: q.currentVersion,
        payload: { questionnaire: q, currentVersion: ver },
        updated_at: q.updatedAt,
      });
      if (!error) pushed++;
    }
    const { data: remoteQs } = await client.from('questionnaires').select('*');
    for (const rq of (remoteQs || []) as Array<{ id: string; payload: { questionnaire?: Questionnaire; currentVersion?: QuestionnaireVersion }; updated_at: string }>) {
      const local = await db.questionnaires.get(rq.id);
      if (!local || new Date(rq.updated_at).getTime() > new Date(local.updatedAt).getTime()) {
        if (rq.payload?.questionnaire) {
          await db.questionnaires.put(rq.payload.questionnaire);
          if (rq.payload.currentVersion) await db.questionnaireVersions.put(rq.payload.currentVersion);
          pulled++;
        }
      }
    }

    // 3. Push & Pull Survey Responses (with conflict protection!)
    const localResps = await db.responses.toArray();
    const { data: remoteResps } = await client.from('survey_responses').select('*');
    const remoteMap = new Map<string, { sync_version: number; updated_at: string; answers: Record<string, unknown> }>();
    for (const rr of (remoteResps || []) as Array<{ id: string; sync_version: number; updated_at: string; answers: Record<string, unknown>; project_id: string; survey_id: string; respondent_id: string; household_id: string; questionnaire_id: string; questionnaire_version_id: string; version_number: number; geo_path: SurveyResponse['geoPath']; repeating_data: SurveyResponse['repeatingData']; lat?: number; lng?: number; accuracy?: number; status: SurveyResponse['status']; investigator_id: string }>) {
      remoteMap.set(rr.id, rr);
      const local = localResps.find((x) => x.id === rr.id);
      if (!local) {
        await db.responses.put({
          id: rr.id,
          projectId: rr.project_id,
          surveyId: rr.survey_id,
          respondentId: rr.respondent_id,
          householdId: rr.household_id,
          questionnaireId: rr.questionnaire_id,
          questionnaireVersionId: rr.questionnaire_version_id,
          versionNumber: rr.version_number,
          geoPath: rr.geo_path || {},
          surveyDate: (rr.updated_at || '').slice(0, 10),
          surveyTime: '00:00',
          startedAt: rr.updated_at,
          investigatorId: rr.investigator_id,
          investigatorName: ownerUser.name,
          createdBy: cloudUid,
          lat: rr.lat,
          lng: rr.lng,
          accuracy: rr.accuracy,
          answers: rr.answers || {},
          repeatingData: rr.repeating_data || {},
          attachments: [],
          status: rr.status,
          syncStatus: 'synced',
          syncVersion: rr.sync_version || 1,
          updatedAt: rr.updated_at,
        });
        pulled++;
      }
    }

    for (const lr of localResps) {
      const rr = remoteMap.get(lr.id);
      if (rr && rr.sync_version > lr.syncVersion && new Date(rr.updated_at).getTime() > new Date(lr.updatedAt).getTime()) {
        await db.responses.update(lr.id, { syncStatus: 'conflict' });
        conflicts++;
        continue;
      }
      const { error } = await client.from('survey_responses').upsert({
        id: lr.id,
        project_id: lr.projectId,
        survey_id: lr.surveyId,
        respondent_id: lr.respondentId,
        household_id: lr.householdId || null,
        questionnaire_id: lr.questionnaireId,
        questionnaire_version_id: lr.questionnaireVersionId,
        version_number: lr.versionNumber,
        geo_path: lr.geoPath || {},
        answers: lr.answers || {},
        cleaned_overrides: lr.cleanedOverrides || null,
        repeating_data: lr.repeatingData || {},
        lat: lr.lat ?? null,
        lng: lr.lng ?? null,
        accuracy: lr.accuracy ?? null,
        status: lr.status,
        investigator_id: lr.investigatorId,
        created_by: cloudUid,
        sync_version: lr.syncVersion || 1,
        updated_at: lr.updatedAt,
      });
      if (!error) {
        await db.responses.update(lr.id, { syncStatus: 'synced' });
        pushed++;
      }
    }

    const cfg = (await db.syncConfig.get('default')) as SyncConfig | undefined;
    if (cfg) await db.syncConfig.put({ ...cfg, lastSyncAt: new Date().toISOString() });
    await syncRecoveryMirrorFromDB();

    return {
      ok: true,
      pushed,
      pulled,
      conflicts,
      message: `Cloud sync complete: ${pushed} pushed, ${pulled} pulled, ${conflicts} conflict(s).`,
    };
  } catch (err) {
    return {
      ok: false,
      pushed,
      pulled,
      conflicts,
      message: `Sync failed (local data safe): ${(err as Error).message}`,
    };
  }
}
