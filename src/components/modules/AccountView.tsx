import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  KeyRound,
  Laptop,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  Shield,
  UserPlus,
  AlertCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../db/database';
import {
  decodeCloudPairingCode,
  encodeCloudPairingCode,
  getCloudClient,
  loginWithEmail,
  loginWithGoogleOAuth,
  logoutAccount,
  registerWithEmail,
  resendVerificationEmail,
  resetCloudClient,
  resetLocalPasswordWithRecoveryCode,
  sendPasswordResetEmail,
  syncAllWithSupabase,
} from '../../lib/authCloud';
import { getActiveCloudUid, isFirebaseConfigured, syncAllWithFirebase } from '../../lib/firebaseCloud';
import type { SyncConfig } from '../../types';
import { PageHeader } from '../ui/Common';

export const AccountView: React.FC = () => {
  const { currentUser, isOnline, notify, pendingSyncCount, cloudSyncState, lastCloudSyncAt } = useApp();
  const [tab, setTab] = useState<'login' | 'register' | 'reset' | 'cloud'>('login');

  // Form states
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Cloud config
  const [cloudUrl, setCloudUrl] = useState('');
  const [cloudAnonKey, setCloudAnonKey] = useState('');
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [autoSyncOnline, setAutoSyncOnline] = useState(true);
  const [cloudReady, setCloudReady] = useState(() => isFirebaseConfigured());
  const [usingFirebase, setUsingFirebase] = useState(() => isFirebaseConfigured());
  const [lastSyncAt, setLastSyncAt] = useState<string | undefined>();
  const [syncing, setSyncing] = useState(false);
  const [pairingInput, setPairingInput] = useState('');

  const sessions = useLiveQuery(async () => db.sessions.orderBy('createdAt').reverse().limit(15).toArray(), [], []) || [];

  useEffect(() => {
    (async () => {
      const cfg = await db.syncConfig.get('default');
      if (cfg) {
        setCloudUrl(cfg.endpointUrl || '');
        setCloudAnonKey(cfg.apiKey || '');
        setCloudEnabled(Boolean(cfg.enabled && cfg.provider === 'supabase'));
        setAutoSyncOnline(cfg.autoSyncOnOnline ?? true);
        setLastSyncAt(cfg.lastSyncAt);
      }
      const c = await getCloudClient();
      const fb = isFirebaseConfigured();
      setUsingFirebase(!c && fb);
      setCloudReady(Boolean(c) || fb);
    })();
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setIssuedRecoveryCode(null);
    try {
      const res = await registerWithEmail(name, email, password, institution);
      notify(res.message, res.ok ? 'success' : 'error');
      if (res.ok && res.recoveryCode) {
        setIssuedRecoveryCode(res.recoveryCode);
      }
      if (res.ok) {
        setPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await loginWithEmail(email, password);
      notify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setBusy(true);
    try {
      const res = await loginWithGoogleOAuth();
      notify(res.message, res.ok ? 'info' : 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleResetEmail = async () => {
    if (!email.trim()) {
      notify('Enter your email address first.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await sendPasswordResetEmail(email);
      notify(res.message, res.ok ? 'success' : 'info');
    } finally {
      setBusy(false);
    }
  };

  const handleLocalReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await resetLocalPasswordWithRecoveryCode(email, recoveryCodeInput, newPassword);
      notify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        setRecoveryCodeInput('');
        setNewPassword('');
        setTab('login');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await logoutAccount();
    notify('Signed out safely. ALL research projects, forms, and survey records remain preserved!', 'success');
  };

  const handleSaveCloudConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const cfg: SyncConfig = {
      id: 'default',
      enabled: cloudEnabled,
      provider: 'supabase',
      endpointUrl: cloudUrl.trim(),
      apiKey: cloudAnonKey.trim(),
      autoSyncOnOnline: autoSyncOnline,
      conflictStrategy: 'manual',
      lastSyncAt,
    };
    await db.syncConfig.put(cfg);
    resetCloudClient();
    const client = await getCloudClient();
    setCloudReady(Boolean(client));
    notify(
      client
        ? 'Supabase Free Tier / Self-Hosted connected! You can now register/login with real Email Verification & Multi-Device Sync.'
        : 'Cloud sync saved in offline-only mode. All data stays safely in local IndexedDB.',
      'success'
    );
  };

  const handleSyncNow = async () => {
    if (!currentUser) {
      notify('Please sign in first.', 'warning');
      return;
    }
    setSyncing(true);
    try {
      const uid = getActiveCloudUid();
      const res =
        usingFirebase && uid
          ? await syncAllWithFirebase(uid)
          : await syncAllWithSupabase(currentUser);
      notify(res.message, res.ok ? 'success' : 'warning');
      if (res.ok) {
        const cfg = await db.syncConfig.get('default');
        setLastSyncAt(cfg?.lastSyncAt || new Date().toISOString());
      }
    } finally {
      setSyncing(false);
    }
  };

  const effectiveLastSyncAt = lastCloudSyncAt || lastSyncAt;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account, Email Login & Cloud Sync"
        subtitle="Manage your Researcher Email Account, Recovery Code, Active Sessions, and automatic real-time multi-device Cloud Sync."
        badge={
          usingFirebase
            ? cloudSyncState === 'live'
              ? 'Live Real-Time Sync Active'
              : 'Built-In Cloud Active (Email + Google)'
            : cloudReady
            ? 'Cloud Connected (Supabase)'
            : 'Offline Local Account Mode'
        }
        actions={
          currentUser && (
            <button type="button" onClick={handleLogout} className="ka-btn-secondary">
              <LogOut className="w-4 h-4" />
              Secure Logout
            </button>
          )
        }
      />

      {/* Cross-Device Login Status Banner */}
      {cloudReady ? (
        <div className="ka-card p-4 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200">
          <div className="space-y-1">
            <div className="font-bold flex items-center gap-1.5 flex-wrap">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Real-Time Multi-Device Sync Ready! (तुरंत लाइव सिंक)</span>
              {usingFirebase && cloudSyncState === 'live' && isOnline && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  LIVE
                </span>
              )}
            </div>
            <p className="leading-relaxed">
              किसी भी Android मोबाइल, MacBook या कंप्यूटर पर सीधे अपने <strong>Gmail / Email और Password</strong> (या <strong>Continue with Google</strong>) से लॉगिन करें। अब एक डिवाइस पर किया गया कोई भी बदलाव — Project, Questionnaire, Survey Record या Delete — <strong>बिना Refresh किए उसी समय</strong> दूसरे डिवाइस पर भी अपने आप अपडेट होगा!
            </p>
            {effectiveLastSyncAt && (
              <p className="text-[11px] opacity-80">
                Last cloud sync: <strong>{new Date(effectiveLastSyncAt).toLocaleString()}</strong>
                {cloudSyncState === 'error' ? ' • Retrying automatically in background…' : ''}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div role="alert" className="ka-card p-4 bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <p className="leading-relaxed">
            Currently in Local-Only Mode. Connect a free cloud backend in <strong>Cloud Sync &amp; Sessions</strong> to sync across devices.
          </p>
          <button type="button" className="ka-btn-primary text-xs shrink-0" onClick={() => setTab('cloud')}>
            Connect Cloud
          </button>
        </div>
      )}

      {/* Current Active Researcher Banner */}
      <div className="ka-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-brand-700 text-white flex items-center justify-center font-bold text-lg shrink-0">
            {(currentUser?.name || 'R')[0].toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {currentUser?.name || 'Researcher Workspace'}
              </h2>
              {currentUser?.authProvider === 'firebase' || currentUser?.authProvider === 'supabase' || currentUser?.authProvider === 'google' ? (
                <span className="ka-badge bg-emerald-50 text-emerald-700 ring-emerald-600/20">
                  <Cloud className="w-3 h-3 mr-1" />
                  {currentUser.authProvider === 'supabase' ? 'Supabase Cloud' : 'Cloud Account'}
                </span>
              ) : (
                <span className="ka-badge bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300">
                  <CloudOff className="w-3 h-3 mr-1" />
                  Local Device Account
                </span>
              )}
              {sessions.length > 0 && !sessions[0].active && (
                <span className="ka-badge bg-slate-100 text-slate-600 ring-slate-300 dark:bg-slate-800 dark:text-slate-400">
                  Signed Out (Local Data Preserved)
                </span>
              )}
              {currentUser?.emailVerified ? (
                <span className="ka-badge bg-emerald-50 text-emerald-700 ring-emerald-600/20">
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                  Email Verified
                </span>
              ) : (
                currentUser?.email && (
                  <span className="ka-badge bg-amber-50 text-amber-800 ring-amber-600/20">
                    <AlertCircle className="w-3 h-3 mr-1" />
                    Unverified
                  </span>
                )
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {currentUser?.email || 'No email set'} • Unique ID:{' '}
              <span className="font-mono">{currentUser?.id || '—'}</span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Logout or closing the browser <strong>never deletes</strong> your saved projects, questionnaires, or survey data.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!currentUser?.emailVerified && (currentUser?.authProvider === 'firebase' || currentUser?.authProvider === 'supabase') && currentUser.email && (
            <button
              type="button"
              className="ka-btn-secondary text-xs"
              onClick={async () => {
                const res = await resendVerificationEmail(currentUser.email);
                notify(res.message, res.ok ? 'success' : 'warning');
              }}
            >
              <Mail className="w-3.5 h-3.5" />
              Resend Verification
            </button>
          )}
          <button
            type="button"
            disabled={syncing || !cloudReady}
            onClick={handleSyncNow}
            className="ka-btn-primary text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing…' : `Sync Now (${pendingSyncCount} pending)`}
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'login', label: 'Email Login', icon: LogIn },
          { id: 'register', label: 'Create Email Account', icon: UserPlus },
          { id: 'reset', label: 'Forgot / Reset Password', icon: KeyRound },
          { id: 'cloud', label: 'Cloud Sync & Sessions', icon: Cloud },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
                tab === t.id
                  ? 'bg-brand-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Issued Local Recovery Code Alert */}
      {issuedRecoveryCode && (
        <div className="ka-card p-4 bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
            <KeyRound className="w-4 h-4" />
            Save Your Offline Recovery Code!
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-300">
            Copy this recovery code somewhere safe. It lets you reset your local account password without internet or paid email services:
          </p>
          <div className="flex items-center gap-2">
            <code className="px-3 py-2 rounded bg-white dark:bg-slate-900 border border-amber-300 font-mono text-base font-bold tracking-widest">
              {issuedRecoveryCode}
            </code>
            <button
              type="button"
              className="ka-btn-secondary text-xs"
              onClick={() => {
                navigator.clipboard?.writeText(issuedRecoveryCode);
                notify('Recovery code copied!', 'success');
              }}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy
            </button>
          </div>
        </div>
      )}

      {/* Login Tab */}
      {tab === 'login' && (
        <form onSubmit={handleLogin} className="ka-card p-6 max-w-lg space-y-4">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Sign In with Email</h3>
          <div>
            <label className="ka-label">Email Address</label>
            <input
              type="email"
              required
              className="ka-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="researcher@university.edu"
            />
          </div>
          <div>
            <label className="ka-label">Password</label>
            <input
              type="password"
              required
              className="ka-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="ka-btn-primary">
              <LogIn className="w-4 h-4" />
              {busy ? 'Signing in…' : 'Sign In'}
            </button>
            <button type="button" disabled={busy} onClick={handleGoogle} className="ka-btn-secondary">
              Sign in with Google
            </button>
          </div>
          <p className="text-xs text-slate-500">
            {usingFirebase
              ? 'Built-in Firebase Cloud is active! Sign in with the same Gmail/Email + Password or Google account on Android, MacBook, or any browser — all your Projects, Forms & Responses sync automatically.'
              : cloudReady
                ? 'Connected to Supabase Auth — signing in on any mobile or laptop loads your synced projects.'
                : 'Currently in Local Offline Mode.'}
          </p>
        </form>
      )}

      {/* Register Tab */}
      {tab === 'register' && (
        <form onSubmit={handleRegister} className="ka-card p-6 max-w-lg space-y-4">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Create New Researcher Account (1 Email = 1 Account)
          </h3>
          <div>
            <label className="ka-label">Full Name</label>
            <input
              type="text"
              required
              className="ka-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Amit Kumar"
            />
          </div>
          <div>
            <label className="ka-label">Institution / University (optional)</label>
            <input
              type="text"
              className="ka-input"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Department of Geography"
            />
          </div>
          <div>
            <label className="ka-label">Email Address</label>
            <input
              type="email"
              required
              className="ka-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
            />
          </div>
          <div>
            <label className="ka-label">Password (min 6 characters)</label>
            <input
              type="password"
              required
              minLength={6}
              className="ka-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="ka-btn-primary">
              <UserPlus className="w-4 h-4" />
              {busy ? 'Creating Account…' : 'Create Email Account'}
            </button>
            <button type="button" disabled={busy} onClick={handleGoogle} className="ka-btn-secondary">
              Continue with Google
            </button>
          </div>
        </form>
      )}

      {/* Reset Tab */}
      {tab === 'reset' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="ka-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Option A: Cloud Email Reset Link (Supabase)
            </h3>
            <p className="text-xs text-slate-500">
              Sends a secure password reset link directly to your registered email inbox when connected to Supabase Free Tier.
            </p>
            <input
              type="email"
              className="ka-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="researcher@example.com"
            />
            <button type="button" disabled={busy} onClick={handleResetEmail} className="ka-btn-secondary">
              <Mail className="w-4 h-4" />
              Send Reset Email
            </button>
          </div>

          <form onSubmit={handleLocalReset} className="ka-card p-6 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Option B: Offline Recovery Code Reset
            </h3>
            <input
              type="email"
              required
              className="ka-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Account email"
            />
            <input
              type="text"
              required
              className="ka-input font-mono uppercase"
              value={recoveryCodeInput}
              onChange={(e) => setRecoveryCodeInput(e.target.value)}
              placeholder="XXXX-XXXX-XXXX"
            />
            <input
              type="password"
              required
              minLength={6}
              className="ka-input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 6 chars)"
            />
            <button type="submit" disabled={busy} className="ka-btn-primary">
              <KeyRound className="w-4 h-4" />
              Reset Local Password
            </button>
          </form>
        </div>
      )}

      {/* Cloud Sync & Sessions Tab */}
      {tab === 'cloud' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveCloudConfig} className="ka-card p-6 space-y-4">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Optional Zero-Cost Cloud Sync (Supabase Free Tier / Self-Hosted)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Connect your own free Supabase project to enable real Email Verification, Google Sign-In, Password Reset Emails, and Multi-Device Sync (MacBook ↔ Android Mobile) with PostgreSQL Row-Level Security.
                </p>
              </div>
              <span className={`ka-badge ${isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                {isOnline ? 'Network Online' : 'Network Offline'}
              </span>
            </div>

            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={cloudEnabled}
                onChange={(e) => setCloudEnabled(e.target.checked)}
                className="rounded border-slate-300"
              />
              Enable Supabase Cloud Authentication & Multi-Device Sync
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="ka-label">Supabase Project URL</label>
                <input
                  type="url"
                  className="ka-input font-mono text-xs"
                  value={cloudUrl}
                  onChange={(e) => setCloudUrl(e.target.value)}
                  placeholder="https://xyzcompany.supabase.co"
                />
              </div>
              <div>
                <label className="ka-label">Supabase Anon Public Key</label>
                <input
                  type="password"
                  className="ka-input font-mono text-xs"
                  value={cloudAnonKey}
                  onChange={(e) => setCloudAnonKey(e.target.value)}
                  placeholder="eyJhbGciOiJIUzI1NiIs..."
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={autoSyncOnline}
                onChange={(e) => setAutoSyncOnline(e.target.checked)}
                className="rounded border-slate-300"
              />
              Auto-sync pending offline responses when internet reconnects
            </label>

            <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Quick Device Pairing (MacBook ↔ Android)
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <input
                  type="text"
                  className="ka-input font-mono text-xs flex-1"
                  value={pairingInput}
                  onChange={(e) => setPairingInput(e.target.value)}
                  placeholder="Paste Pairing Code (KA-SYNC-...) from other device"
                />
                <button
                  type="button"
                  className="ka-btn-secondary text-xs shrink-0"
                  onClick={() => {
                    const parsed = decodeCloudPairingCode(pairingInput);
                    if (!parsed) {
                      notify('Invalid Pairing Code. Expected format starting with KA-SYNC-.', 'error');
                      return;
                    }
                    setCloudUrl(parsed.url);
                    setCloudAnonKey(parsed.anonKey);
                    setCloudEnabled(true);
                    setPairingInput('');
                    notify('Pairing Code loaded! Click "Save & Connect Cloud" to complete pairing.', 'success');
                  }}
                >
                  Apply Pairing Code
                </button>
                {cloudUrl.trim() && cloudAnonKey.trim() && (
                  <button
                    type="button"
                    className="ka-btn-secondary text-xs shrink-0"
                    onClick={() => {
                      const code = encodeCloudPairingCode(cloudUrl, cloudAnonKey);
                      navigator.clipboard?.writeText(code);
                      notify('Copied Device Pairing Code! Paste it on your other device (Android/MacBook).', 'success');
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Pairing Code
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button type="submit" className="ka-btn-primary">
                <Shield className="w-4 h-4" />
                Save & Connect Cloud
              </button>
              <button
                type="button"
                disabled={!cloudReady || syncing}
                onClick={handleSyncNow}
                className="ka-btn-secondary"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                Sync Now
              </button>
              {lastSyncAt && (
                <span className="text-xs text-slate-500">
                  Last synced: {new Date(lastSyncAt).toLocaleString()}
                </span>
              )}
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 p-4 text-xs space-y-2 border border-slate-200 dark:border-slate-800">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Free Tier Limits & Zero-Cost Policy (No Credit Card Required)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                      <th className="py-1.5 pr-3">Service</th>
                      <th className="py-1.5 pr-3">Free Tier Limit</th>
                      <th className="py-1.5">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    <tr>
                      <td className="py-1.5 pr-3 font-medium">Supabase Postgres DB</td>
                      <td className="py-1.5 pr-3">500 MB</td>
                      <td className="py-1.5">Run <code>docs/supabase_schema.sql</code> for strict RLS isolation</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 font-medium">Supabase Auth (Email + Google)</td>
                      <td className="py-1.5 pr-3">50,000 MAU</td>
                      <td className="py-1.5">Email verification & password reset included free</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 font-medium">Supabase File Storage</td>
                      <td className="py-1.5 pr-3">1 GB</td>
                      <td className="py-1.5">Optional; app stores local backups & files offline in IndexedDB</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 font-medium">Self-Hosted Supabase (Docker)</td>
                      <td className="py-1.5 pr-3">Unlimited (your server)</td>
                      <td className="py-1.5">Open-source Community Edition alternative</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </form>

          {/* Active Sessions */}
          <div className="ka-card p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Laptop className="w-4 h-4 text-brand-700" />
              Recent Login Sessions (This Device)
            </h3>
            {sessions.length === 0 ? (
              <p className="text-xs text-slate-500">No recorded login sessions yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {sessions.map((s) => (
                  <div key={s.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {s.deviceLabel} • {s.email}
                      </div>
                      <div className="text-slate-500">
                        Provider: {s.provider} • Started: {new Date(s.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span
                      className={`ka-badge ${
                        s.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {s.active ? 'Active' : 'Signed Out'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
