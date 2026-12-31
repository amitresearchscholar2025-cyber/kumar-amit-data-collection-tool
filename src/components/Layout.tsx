import React from 'react';
import {
  Archive,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  ClipboardList,
  Database,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Globe2,
  LayoutDashboard,
  MapPin,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  Target,
  Trash2,
  UserCircle2,
  Users,
  UserCheck,
  Wifi,
  WifiOff,
  X,
  FileEdit,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { NavSection } from '../types';
import { runSyncCycle } from '../lib/sync';
import { getActiveCloudUid, isFirebaseConfigured, syncAllWithFirebase } from '../lib/firebaseCloud';
import { ConfirmModal } from './ui/Common';

interface NavItem {
  id: NavSection;
  label: string;
  labelHi: string;
  icon: React.FC<{ className?: string }>;
  group: 'Research' | 'Fieldwork' | 'Analysis & GIS' | 'System';
  multiOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', labelHi: 'डैशबोर्ड', icon: LayoutDashboard, group: 'Research' },
  { id: 'projects', label: 'Research Projects', labelHi: 'शोध परियोजनाएँ', icon: FolderKanban, group: 'Research' },
  { id: 'geo', label: 'Geographical Units', labelHi: 'भौगोलिक इकाइयाँ', icon: MapPin, group: 'Research' },
  { id: 'forms', label: 'Form Builder', labelHi: 'प्रश्नावली निर्माता', icon: FileEdit, group: 'Research' },
  { id: 'sampling', label: 'Sampling Management', labelHi: 'प्रतिचयन प्रबंधन', icon: Target, group: 'Research' },

  { id: 'collect', label: 'Field Data Collection', labelHi: 'क्षेत्र डेटा संग्रह', icon: ClipboardList, group: 'Fieldwork' },
  { id: 'respondents', label: 'Respondents', labelHi: 'उत्तरदाता', icon: UserCheck, group: 'Fieldwork' },
  { id: 'data', label: 'Data Management', labelHi: 'डेटा प्रबंधन', icon: Database, group: 'Fieldwork' },
  { id: 'quality', label: 'Data Quality', labelHi: 'डेटा गुणवत्ता', icon: ShieldCheck, group: 'Fieldwork' },

  { id: 'stats', label: 'Statistical Analysis', labelHi: 'सांख्यिकीय विश्लेषण', icon: BarChart3, group: 'Analysis & GIS' },
  { id: 'gis', label: 'GIS & Maps', labelHi: 'जीआईएस एवं मानचित्र', icon: Globe2, group: 'Analysis & GIS' },
  { id: 'export', label: 'Excel Export', labelHi: 'एक्सेल निर्यात', icon: FileSpreadsheet, group: 'Analysis & GIS' },

  { id: 'account', label: 'Account & Cloud Sync', labelHi: 'खाता एवं क्लाउड सिंक', icon: UserCircle2, group: 'System' },
  { id: 'team', label: 'Team Management', labelHi: 'टीम प्रबंधन', icon: Users, group: 'System', multiOnly: true },
  { id: 'trash', label: 'Trash / Recycle Bin', labelHi: 'रीसायकल बिन / ट्रैश', icon: Trash2, group: 'System' },
  { id: 'backup', label: 'Backup & Restore', labelHi: 'बैकअप एवं पुनर्स्थापन', icon: Archive, group: 'System' },
  { id: 'settings', label: 'Settings', labelHi: 'सेटिंग्स', icon: Settings, group: 'System' },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    nav,
    setNav,
    canGoBack,
    goBack,
    exitConfirmOpen,
    setExitConfirmOpen,
    confirmExitApp,
    settings,
    updateSettings,
    projects,
    trashCount,
    activeProject,
    setActiveProjectId,
    isOnline,
    pendingSyncCount,
    notify,
    mobileMenuOpen,
    setMobileMenuOpen,
    currentUser,
    dbError,
    pwaCanInstall,
    promptPwaInstall,
    swUpdateAvailable,
    applySwUpdate,
    cloudSyncState,
    lastCloudSyncAt,
  } = useApp();

  const [syncing, setSyncing] = React.useState(false);

  const visibleItems = NAV_ITEMS.filter((i) => !i.multiOnly || settings.appMode === 'multi');
  const groups = ['Research', 'Fieldwork', 'Analysis & GIS', 'System'] as const;

  const handleSync = async () => {
    setSyncing(true);
    try {
      if (isFirebaseConfigured()) {
        const res = await syncAllWithFirebase(getActiveCloudUid() || undefined);
        notify(res.message, res.ok ? 'success' : 'info');
      } else {
        const res = await runSyncCycle();
        notify(res.message, res.success ? 'success' : 'info');
      }
    } finally {
      setSyncing(false);
    }
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand identity */}
      <div className="px-4 py-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="./icon.svg" alt="KumarAmit Logo" className="w-9 h-9 rounded-lg shrink-0 shadow-sm" />
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-900 dark:text-slate-100 leading-tight truncate">
                KumarAmit
              </div>
              <div className="text-[11px] font-medium text-brand-700 dark:text-brand-400 truncate">
                Data Collection Tool
              </div>
            </div>
          </div>
          <button
            type="button"
            className="lg:hidden ka-btn-ghost p-1.5"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-2 tracking-wide">
          Smart Research. Accurate Data. Better Analysis.
        </p>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {groups.map((grp) => {
          const items = visibleItems.filter((i) => i.group === grp);
          if (items.length === 0) return null;
          return (
            <div key={grp}>
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {grp}
              </div>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = nav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setNav(item.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors text-left ${
                        active
                          ? 'bg-brand-700 text-white shadow-sm'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`} />
                      <span className="truncate flex-1">
                        {settings.language === 'hi' ? item.labelHi : item.label}
                      </span>
                      {item.id === 'trash' && trashCount > 0 && (
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${active ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>
                          {trashCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer status */}
      <div className="p-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
        <div className="flex items-center justify-between text-xs px-2">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Mode</span>
          <span className="ka-badge bg-slate-100 text-slate-700 ring-slate-300/60 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
            {settings.appMode === 'single' ? 'Single Researcher' : 'Multi-User Team'}
          </span>
        </div>
        {currentUser && settings.appMode === 'multi' && (
          <div className="text-[11px] px-2 text-slate-500 dark:text-slate-400 truncate">
            Active: <span className="font-medium text-slate-700 dark:text-slate-200">{currentUser.name}</span> ({currentUser.role})
          </div>
        )}
        <div className="text-[10px] text-center text-slate-400 dark:text-slate-500 pt-1">
          Zero-Cost Local-First Research Engine
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f4f6f4] dark:bg-[#0d1212]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white dark:bg-[#111818] border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full bg-white dark:bg-[#111818] shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-[#111818]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden ka-btn-ghost p-2 -ml-1"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            {canGoBack && (
              <button
                type="button"
                onClick={goBack}
                className="ka-btn-ghost p-1.5 px-2 text-xs font-semibold flex items-center gap-1 border border-slate-200 dark:border-slate-700 shrink-0"
                aria-label="Go back one step"
                title="Go back one step"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}

            <div className="flex items-center gap-2 min-w-0 max-w-md flex-1">
              <span className="hidden sm:inline text-xs font-semibold uppercase tracking-wide text-slate-400 shrink-0">
                Project
              </span>
              <select
                value={activeProject?.id || ''}
                onChange={(e) => setActiveProjectId(e.target.value || null)}
                className="ka-select py-1.5 text-xs sm:text-sm font-medium max-w-xs truncate"
                aria-label="Active research project"
              >
                {projects.length === 0 && <option value="">No projects yet</option>}
                {projects
                  .filter((p) => p.status !== 'archived')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Offline / Online / Live Real-Time Sync indicator */}
            {(() => {
              const formattedTime = lastCloudSyncAt
                ? new Date(lastCloudSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                : undefined;
              const isLive = isOnline && cloudSyncState === 'live';
              const isBusySync = isOnline && (cloudSyncState === 'syncing' || cloudSyncState === 'connecting');
              const isErr = isOnline && cloudSyncState === 'error';
              const badgeClass = !isOnline
                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                : isErr
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                : isLive
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : isBusySync
                ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
              const label = !isOnline
                ? 'Offline'
                : isErr
                ? 'Sync Retry'
                : isBusySync
                ? 'Syncing…'
                : isLive
                ? 'Live Sync'
                : 'Online';
              const title = !isOnline
                ? 'Offline Mode — all edits save locally to IndexedDB'
                : isErr
                ? 'Sync paused — will retry automatically. Local data is safe.'
                : isLive
                ? `Real-time sync active across all devices${formattedTime ? ` • Last: ${formattedTime}` : ''}`
                : isBusySync
                ? 'Syncing changes with your cloud account…'
                : 'Connected — sign in to enable real-time multi-device sync';
              return (
                <div
                  className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${badgeClass}`}
                  title={title}
                >
                  {!isOnline ? (
                    <WifiOff className="w-3.5 h-3.5" />
                  ) : isLive ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                  ) : (
                    <Wifi className="w-3.5 h-3.5" />
                  )}
                  <span>{label}</span>
                </div>
              );
            })()}

            {/* Sync button */}
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="ka-btn-secondary py-1.5 px-2.5 text-xs"
              title="Synchronize pending offline records"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Sync</span>
              {pendingSyncCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-ochre-500 text-white text-[10px] font-bold tabular-nums">
                  {pendingSyncCount}
                </span>
              )}
            </button>

            {/* Language quick toggle */}
            <button
              type="button"
              onClick={() =>
                updateSettings({
                  language: settings.language === 'both' ? 'en' : settings.language === 'en' ? 'hi' : 'both',
                })
              }
              className="ka-btn-ghost px-2 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700"
              title="Switch label language (English / Hindi / Both)"
            >
              {settings.language === 'both' ? 'EN/हि' : settings.language === 'hi' ? 'हिं' : 'EN'}
            </button>

            {/* Install PWA button (shown when browser supports native install prompt) */}
            {pwaCanInstall && (
              <button
                type="button"
                onClick={async () => {
                  const res = await promptPwaInstall();
                  if (res === 'accepted') notify('App installed successfully!', 'success');
                }}
                className="ka-btn-primary py-1.5 px-2.5 text-xs"
                title="Install KumarAmit Data Collection Tool for offline launch"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Install App</span>
              </button>
            )}

            {/* Theme toggle */}
            <button
              type="button"
              onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              className="ka-btn-ghost p-2"
              aria-label="Toggle theme"
              title="Toggle Light / Dark Mode"
            >
              {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Persistent Database Error Banner (never swallow storage issues) */}
        {dbError && (
          <div role="alert" className="bg-red-600 text-white px-4 py-2.5 text-xs font-medium flex items-center gap-2 no-print">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="flex-1">{dbError}</span>
          </div>
        )}

        {/* Service Worker Update Banner */}
        {swUpdateAvailable && (
          <div className="bg-brand-700 text-white px-4 py-2 text-xs font-medium flex items-center justify-between gap-2 no-print">
            <span>A new version of KumarAmit Data Collection Tool is available. All saved data is safe.</span>
            <button type="button" onClick={applySwUpdate} className="underline font-bold shrink-0">
              Update & Reload
            </button>
          </div>
        )}

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Exit Confirmation Modal when Back is pressed on Dashboard */}
      <ConfirmModal
        open={exitConfirmOpen}
        title="Exit KumarAmit Data Collection Tool?"
        message="All saved projects, questionnaires, and draft responses are safely stored offline. Are you sure you want to exit the app?"
        confirmLabel="Exit App"
        danger={false}
        onConfirm={confirmExitApp}
        onCancel={() => setExitConfirmOpen(false)}
      />
    </div>
  );
};
