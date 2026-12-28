import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  DEFAULT_APP_SETTINGS,
  initializeDatabase,
  syncRecoveryMirrorFromDB,
  upsertAppSettings,
} from '../db/database';
import type {
  AppSettings,
  NavSection,
  PermissionSet,
  Questionnaire,
  ResearchProject,
  UserAccount,
} from '../types';
import { hasPermission } from '../lib/security';
import { isIndexedDbUsable, requestPersistentStorage } from '../lib/persistence';
import { createBackupSnapshot } from '../lib/backup';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
}

export type PendingFormAction = 'blank' | 'prompt' | 'upload' | null;

interface AppContextValue {
  ready: boolean;
  dbError: string | null;
  storagePersisted: boolean;
  recoveredFromMirror: boolean;
  nav: NavSection;
  setNav: (s: NavSection) => void;
  pendingFormAction: PendingFormAction;
  setPendingFormAction: (a: PendingFormAction) => void;
  editingResponseId: string | null;
  setEditingResponseId: (id: string | null) => void;
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  projects: ResearchProject[];
  trashedProjects: ResearchProject[];
  trashedQuestionnaires: Questionnaire[];
  trashCount: number;
  activeProject: ResearchProject | null;
  setActiveProjectId: (id: string | null) => Promise<void>;
  users: UserAccount[];
  currentUser: UserAccount | null;
  can: (perm: keyof PermissionSet) => boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  toasts: Toast[];
  notify: (message: string, type?: Toast['type']) => void;
  dismissToast: (id: string) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (v: boolean) => void;
  // PWA Install & Update State
  pwaCanInstall: boolean;
  pwaInstalled: boolean;
  isIosSafari: boolean;
  promptPwaInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  swUpdateAvailable: boolean;
  applySwUpdate: () => void;
  runManualHealthBackup: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [storagePersisted, setStoragePersisted] = useState(false);
  const [recoveredFromMirror, setRecoveredFromMirror] = useState(false);
  const [nav, setNav] = useState<NavSection>('dashboard');
  const [pendingFormAction, setPendingFormAction] = useState<PendingFormAction>(null);
  const [editingResponseId, setEditingResponseId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // PWA state
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [pwaCanInstall, setPwaCanInstall] = useState(false);
  const [pwaInstalled, setPwaInstalled] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  });
  const [swUpdateAvailable, setSwUpdateAvailable] = useState(false);

  const isIosSafari =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as Window & { MSStream?: unknown }).MSStream;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message: string, type: Toast['type'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4600);
  }, []);

  // Initialize DB with explicit health check, persistent storage request & recovery mirror
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const health = await isIndexedDbUsable();
      if (!health.ok) {
        if (!cancelled) {
          setDbError(
            `Persistent database error: ${health.error || 'IndexedDB blocked'}. Check browser privacy settings (avoid Incognito/Private mode) and export backups regularly.`
          );
          setReady(true);
        }
        return;
      }

      try {
        const persist = await requestPersistentStorage();
        if (!cancelled) setStoragePersisted(persist.persisted);
        const initRes = await initializeDatabase();
        if (!cancelled) {
          setRecoveredFromMirror(initRes.recoveredFromMirror);
          setDbError(null);
          if (initRes.recoveredFromMirror) {
            notify('Recovered previously saved research projects from local safety mirror!', 'success');
          }
          setReady(true);
        }
      } catch (err) {
        console.error('DB init error:', err);
        if (!cancelled) {
          setDbError(
            `Database failed to open: ${(err as Error).message}. Your existing data was NOT deleted.`
          );
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify]);

  // Network listeners
  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // PWA install prompt & update listeners
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setPwaCanInstall(true);
    };
    const onAppInstalled = () => {
      deferredPromptRef.current = null;
      setPwaCanInstall(false);
      setPwaInstalled(true);
      notify('KumarAmit Data Collection Tool installed! Your data persists offline.', 'success');
    };
    const onSwUpdate = () => setSwUpdateAvailable(true);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('kumaramit:sw-update', onSwUpdate);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('kumaramit:sw-update', onSwUpdate);
    };
  }, [notify]);

  const settings =
    useLiveQuery(async () => (ready ? (await db.settings.get('app')) || DEFAULT_APP_SETTINGS : DEFAULT_APP_SETTINGS), [ready], DEFAULT_APP_SETTINGS) ||
    DEFAULT_APP_SETTINGS;

  const allProjects =
    useLiveQuery(async () => (ready ? db.projects.orderBy('updatedAt').reverse().toArray() : []), [ready], []) || [];

  const projects = allProjects.filter((p) => !p.isDeleted);
  const trashedProjects = allProjects.filter((p) => Boolean(p.isDeleted));

  const trashedQuestionnaires =
    useLiveQuery(
      async () => (ready ? db.questionnaires.filter((q) => Boolean(q.isDeleted)).toArray() : []),
      [ready],
      []
    ) || [];

  const trashCount = trashedProjects.length + trashedQuestionnaires.length;

  const users = useLiveQuery(async () => (ready ? db.users.toArray() : []), [ready], []) || [];

  const pendingSyncCount =
    useLiveQuery(
      async () =>
        ready ? db.syncQueue.where('status').anyOf('pending', 'failed', 'conflict').count() : 0,
      [ready],
      0
    ) || 0;

  // Keep recovery mirror updated automatically whenever projects change
  useEffect(() => {
    if (!ready || dbError || allProjects.length === 0) return;
    const t = setTimeout(() => {
      void syncRecoveryMirrorFromDB();
    }, 800);
    return () => clearTimeout(t);
  }, [ready, dbError, allProjects]);

  // Automatic local backup scheduler (runs genuinely in IndexedDB when enabled)
  useEffect(() => {
    if (!ready || dbError || !settings.autoBackupEnabled || projects.length === 0) return;
    const intervalMs = Math.max(5, settings.autoBackupIntervalMinutes || 30) * 60 * 1000;
    const tick = () => {
      createBackupSnapshot('auto', `Auto Backup (${new Date().toLocaleString()})`).catch((e) =>
        console.warn('Auto-backup warning:', e)
      );
    };
    // Initial check: if no backup yet or older than interval, create one safely
    const lastTs = settings.lastBackupAt ? new Date(settings.lastBackupAt).getTime() : 0;
    if (Date.now() - lastTs > intervalMs) {
      const startupTimer = setTimeout(tick, 4000);
      const timer = setInterval(tick, intervalMs);
      return () => {
        clearTimeout(startupTimer);
        clearInterval(timer);
      };
    }
    const timer = setInterval(tick, intervalMs);
    return () => clearInterval(timer);
  }, [ready, dbError, settings.autoBackupEnabled, settings.autoBackupIntervalMinutes, settings.lastBackupAt, projects.length]);

  // Apply dark mode class
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [settings.theme]);

  // Ensure team nav hidden if switched to single user mode
  useEffect(() => {
    if (settings.appMode === 'single' && nav === 'team') {
      setNav('dashboard');
    }
  }, [settings.appMode, nav]);

  const activeProject =
    projects.find((p) => p.id === settings.activeProjectId) ||
    projects.find((p) => p.status !== 'archived') ||
    null;

  const currentUser =
    users.find((u) => u.id === settings.currentUserId) ||
    users.find((u) => u.role === 'owner') ||
    null;

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    try {
      await upsertAppSettings(patch);
    } catch (err) {
      console.error('Failed to save settings:', err);
      notify(`Could not save setting: ${(err as Error).message}`, 'error');
    }
  }, [notify]);

  const setActiveProjectId = useCallback(async (id: string | null) => {
    try {
      await upsertAppSettings({ activeProjectId: id });
    } catch (err) {
      console.error('Failed to switch project:', err);
      notify(`Could not switch active project: ${(err as Error).message}`, 'error');
    }
  }, [notify]);

  const can = useCallback(
    (perm: keyof PermissionSet) => hasPermission(currentUser, perm, settings.appMode),
    [currentUser, settings.appMode]
  );

  const promptPwaInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEv = deferredPromptRef.current;
    if (!promptEv) return 'unavailable';
    try {
      await promptEv.prompt();
      const choice = await promptEv.userChoice;
      deferredPromptRef.current = null;
      setPwaCanInstall(false);
      if (choice.outcome === 'accepted') setPwaInstalled(true);
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }, []);

  const applySwUpdate = useCallback(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        window.location.reload();
      });
    } else {
      window.location.reload();
    }
  }, []);

  const runManualHealthBackup = useCallback(async () => {
    await syncRecoveryMirrorFromDB();
    await createBackupSnapshot('manual', `Verified Snapshot (${new Date().toLocaleDateString()})`);
    notify('Saved persistent backup & recovery mirror successfully.', 'success');
  }, [notify]);

  return (
    <AppContext.Provider
      value={{
        ready,
        dbError,
        storagePersisted,
        recoveredFromMirror,
        nav,
        setNav: (s) => {
          setNav(s);
          setMobileMenuOpen(false);
        },
        pendingFormAction,
        setPendingFormAction,
        editingResponseId,
        setEditingResponseId,
        settings,
        updateSettings,
        projects,
        trashedProjects,
        trashedQuestionnaires,
        trashCount,
        activeProject,
        setActiveProjectId,
        users,
        currentUser,
        can,
        isOnline,
        pendingSyncCount,
        toasts,
        notify,
        dismissToast,
        mobileMenuOpen,
        setMobileMenuOpen,
        pwaCanInstall,
        pwaInstalled,
        isIosSafari,
        promptPwaInstall,
        swUpdateAvailable,
        applySwUpdate,
        runManualHealthBackup,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
