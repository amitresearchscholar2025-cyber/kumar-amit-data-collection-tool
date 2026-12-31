import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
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
import {
  type CloudSyncState,
  flushDirtyToFirebase,
  getActiveCloudUid,
  isFirebaseConfigured,
  startRealtimeFirebaseSync,
  stopRealtimeFirebaseSync,
  subscribeCloudSyncStatus,
  subscribeFirebaseAuth,
  syncAllWithFirebase,
} from '../lib/firebaseCloud';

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
  navHistory: NavSection[];
  canGoBack: boolean;
  goBack: () => void;
  registerModalClose: (id: string, onClose: () => void) => () => void;
  registerSubViewBack: (id: string, onBack: () => boolean) => () => void;
  exitConfirmOpen: boolean;
  setExitConfirmOpen: (v: boolean) => void;
  confirmExitApp: () => void;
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
  cloudSyncState: CloudSyncState;
  lastCloudSyncAt?: string;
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
  const [nav, setNavState] = useState<NavSection>('dashboard');
  const [navHistory, setNavHistory] = useState<NavSection[]>([]);
  const navRef = useRef<NavSection>('dashboard');
  const navHistoryRef = useRef<NavSection[]>([]);
  const modalStackRef = useRef<Array<{ id: string; close: () => void }>>([]);
  const subViewStackRef = useRef<Array<{ id: string; back: () => boolean }>>([]);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const exitConfirmOpenRef = useRef(false);
  const mobileMenuOpenRef = useRef(false);

  const [pendingFormAction, setPendingFormAction] = useState<PendingFormAction>(null);
  const [editingResponseId, setEditingResponseId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>('local');
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | undefined>(undefined);
  const lastCatchupSyncRef = useRef<number>(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [mobileMenuOpen, setMobileMenuOpenState] = useState(false);

  const setMobileMenuOpen = useCallback((v: boolean) => {
    mobileMenuOpenRef.current = v;
    setMobileMenuOpenState(v);
  }, []);

  useEffect(() => {
    navRef.current = nav;
  }, [nav]);
  useEffect(() => {
    navHistoryRef.current = navHistory;
  }, [navHistory]);
  useEffect(() => {
    exitConfirmOpenRef.current = exitConfirmOpen;
  }, [exitConfirmOpen]);

  const navigateTo = useCallback((next: NavSection) => {
    const cur = navRef.current;
    if (next === cur) {
      mobileMenuOpenRef.current = false;
      setMobileMenuOpenState(false);
      return;
    }
    setNavHistory((prev) => {
      const updated = [...prev.slice(-30), cur];
      navHistoryRef.current = updated;
      return updated;
    });
    navRef.current = next;
    setNavState(next);
    mobileMenuOpenRef.current = false;
    setMobileMenuOpenState(false);
    setExitConfirmOpen(false);
    if (typeof window !== 'undefined' && window.history?.pushState) {
      try {
        window.history.pushState({ kaApp: true, nav: next }, '', window.location.href);
      } catch {
        // Ignore security errors in restricted contexts
      }
    }
  }, []);

  const registerModalClose = useCallback((id: string, close: () => void) => {
    modalStackRef.current = [...modalStackRef.current.filter((m) => m.id !== id), { id, close }];
    return () => {
      modalStackRef.current = modalStackRef.current.filter((m) => m.id !== id);
    };
  }, []);

  const registerSubViewBack = useCallback((id: string, back: () => boolean) => {
    subViewStackRef.current = [...subViewStackRef.current.filter((s) => s.id !== id), { id, back }];
    return () => {
      subViewStackRef.current = subViewStackRef.current.filter((s) => s.id !== id);
    };
  }, []);

  const goBack = useCallback(() => {
    // 1. Close exit confirm if already open and user presses back again
    if (exitConfirmOpenRef.current) {
      exitConfirmOpenRef.current = false;
      setExitConfirmOpen(false);
      return;
    }
    // 2. Close topmost open Modal/Popup first
    if (modalStackRef.current.length > 0) {
      const top = modalStackRef.current[modalStackRef.current.length - 1];
      modalStackRef.current = modalStackRef.current.slice(0, -1);
      top.close();
      return;
    }
    // 3. Close mobile drawer if open
    if (mobileMenuOpenRef.current) {
      mobileMenuOpenRef.current = false;
      setMobileMenuOpenState(false);
      return;
    }
    // 4. Ask active module's topmost sub-view handler (e.g. Form Builder -> Forms List)
    while (subViewStackRef.current.length > 0) {
      const topSub = subViewStackRef.current[subViewStackRef.current.length - 1];
      const handled = topSub.back();
      if (handled) return;
      subViewStackRef.current = subViewStackRef.current.slice(0, -1);
    }
    // 5. Pop ONE screen from navigation history
    if (navHistoryRef.current.length > 0) {
      const prevHist = [...navHistoryRef.current];
      const prevScreen = prevHist.pop()!;
      navHistoryRef.current = prevHist;
      setNavHistory(prevHist);
      navRef.current = prevScreen;
      setNavState(prevScreen);
      return;
    }
    // 6. If not on dashboard yet, go back one step to dashboard
    if (navRef.current !== 'dashboard') {
      navRef.current = 'dashboard';
      setNavState('dashboard');
      return;
    }
    // 7. At root Dashboard: never exit abruptly — show Exit Confirmation!
    exitConfirmOpenRef.current = true;
    setExitConfirmOpen(true);
  }, []);

  const confirmExitApp = useCallback(() => {
    setExitConfirmOpen(false);
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.exitApp();
    } else if (typeof window !== 'undefined') {
      window.history.back();
    }
  }, []);

  // Wire Browser Back button (popstate) AND Android hardware Back button (@capacitor/app)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Ensure a sentinel history entry exists so pressing Back fires popstate inside the app
    try {
      if (!window.history.state?.kaSentinel) {
        window.history.pushState({ kaSentinel: true, nav: 'dashboard' }, '', window.location.href);
      }
    } catch {
      // Ignore in restricted frames
    }

    const onPopState = () => {
      // Keep app alive by re-arming sentinel entry when still inside the app
      try {
        window.history.pushState({ kaSentinel: true, nav: navRef.current }, '', window.location.href);
      } catch {
        // Ignore
      }
      goBack();
    };
    window.addEventListener('popstate', onPopState);

    let removeCapListener: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('backButton', () => {
        goBack();
      })
        .then((handle) => {
          removeCapListener = () => {
            void handle.remove();
          };
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('popstate', onPopState);
      removeCapListener?.();
    };
  }, [goBack]);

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

  // Subscribe to real-time Firebase Cloud Sync status indicator
  useEffect(() => {
    return subscribeCloudSyncStatus((state, lastAt) => {
      setCloudSyncState(state);
      if (lastAt) setLastCloudSyncAt(lastAt);
    });
  }, []);

  // Network listeners + visibility/focus catch-up sync when signed in to Firebase
  useEffect(() => {
    const runCatchup = (force = false) => {
      if (!isFirebaseConfigured()) return;
      const uid = getActiveCloudUid();
      if (!uid) return;
      const now = Date.now();
      if (!force && now - lastCatchupSyncRef.current < 3000) return;
      lastCatchupSyncRef.current = now;
      void flushDirtyToFirebase().then(() => syncAllWithFirebase(uid));
    };

    const on = () => {
      setIsOnline(true);
      runCatchup(true);
    };
    const off = () => setIsOnline(false);
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        runCatchup(false);
      }
    };
    const onFocus = () => {
      if (navigator.onLine) {
        runCatchup(false);
      }
    };

    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Keep Firebase Auth session & real-time onSnapshot listeners synchronized across devices
  useEffect(() => {
    if (!ready || !isFirebaseConfigured()) return;
    const unsubAuth = subscribeFirebaseAuth((fbLocalUser) => {
      if (fbLocalUser) {
        startRealtimeFirebaseSync(fbLocalUser.id);
        void syncAllWithFirebase(fbLocalUser.id);
      } else {
        stopRealtimeFirebaseSync();
      }
    });
    return () => {
      unsubAuth();
      stopRealtimeFirebaseSync();
    };
  }, [ready]);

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

  // Periodic background retry when signed in & online if anything is queued or errored
  useEffect(() => {
    if (!ready || !isOnline || !isFirebaseConfigured()) return;
    if (pendingSyncCount === 0 && cloudSyncState !== 'error') return;
    const timer = setInterval(() => {
      const uid = getActiveCloudUid();
      if (!uid || !navigator.onLine) return;
      void flushDirtyToFirebase().then(() => syncAllWithFirebase(uid));
    }, 20000);
    return () => clearInterval(timer);
  }, [ready, isOnline, pendingSyncCount, cloudSyncState]);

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
      navigateTo('dashboard');
    }
  }, [settings.appMode, nav, navigateTo]);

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
        setNav: navigateTo,
        navHistory,
        canGoBack: nav !== 'dashboard' || navHistory.length > 0,
        goBack,
        registerModalClose,
        registerSubViewBack,
        exitConfirmOpen,
        setExitConfirmOpen,
        confirmExitApp,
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
        cloudSyncState,
        lastCloudSyncAt,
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
