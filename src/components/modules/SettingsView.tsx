import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  HardDrive,
  Lock,
  Moon,
  RefreshCw,
  Shield,
  Smartphone,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { hashSecret } from '../../lib/security';
import { PageHeader } from '../ui/Common';

export const SettingsView: React.FC = () => {
  const {
    settings,
    updateSettings,
    notify,
    currentUser,
    storagePersisted,
    pwaCanInstall,
    pwaInstalled,
    isIosSafari,
    promptPwaInstall,
    swUpdateAvailable,
    applySwUpdate,
    runManualHealthBackup,
  } = useApp();
  const [storageInfo, setStorageInfo] = useState<{ usageMB: string; quotaMB: string } | null>(null);
  const [newPin, setNewPin] = useState('');

  useEffect(() => {
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then((est) => {
        setStorageInfo({
          usageMB: ((est.usage || 0) / (1024 * 1024)).toFixed(2),
          quotaMB: ((est.quota || 0) / (1024 * 1024)).toFixed(0),
        });
      });
    }
  }, []);

  const handleSetPin = async () => {
    if (newPin.trim().length < 4) {
      notify('Please enter at least 4 characters for your local lock PIN.', 'warning');
      return;
    }
    const { hash, salt } = await hashSecret(newPin.trim());
    await updateSettings({ pinLockEnabled: true, pinLockHash: hash, pinLockSalt: salt });
    setNewPin('');
    notify('Local device PIN lock enabled (hashed with PBKDF2-SHA256).', 'success');
  };

  const handleInstallClick = async () => {
    const outcome = await promptPwaInstall();
    if (outcome === 'accepted') {
      notify('Installation started! You can now launch KumarAmit offline from your Home Screen or Desktop.', 'success');
    } else if (outcome === 'dismissed') {
      notify('Installation cancelled — you can install anytime from this button.', 'info');
    } else {
      notify('Use your browser menu (Chrome Android: ⋮ → Install app / Add to Home screen) to install over HTTPS.', 'info');
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title="Application Settings"
        subtitle="Customize Single vs. Multi-User Mode, install the PWA, manage persistent storage, bilingual Hindi / English labels, formats, appearance, and privacy defaults."
      />

      {/* Install App (PWA) & Updates */}
      <div className="ka-card p-5 space-y-3 border-brand-200 dark:border-brand-800/70">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Install App (PWA & Offline Standalone Mode)
              </h3>
              <p className="text-xs text-slate-500">
                Install KumarAmit Data Collection Tool on Android Chrome or Desktop browsers for offline launch & persistent storage.
              </p>
            </div>
          </div>
          {pwaInstalled ? (
            <span className="ka-badge bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" /> Installed (Standalone)
            </span>
          ) : pwaCanInstall ? (
            <button type="button" className="ka-btn-primary text-xs" onClick={handleInstallClick}>
              <Download className="w-4 h-4" /> Install App
            </button>
          ) : null}
        </div>

        {swUpdateAvailable && (
          <div className="rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 p-3 flex items-center justify-between gap-2 text-xs text-sky-900 dark:text-sky-200">
            <span>A newer version of KumarAmit Data Collection Tool is ready (your data is preserved).</span>
            <button type="button" className="ka-btn-primary py-1 px-2.5 text-xs" onClick={applySwUpdate}>
              <RefreshCw className="w-3.5 h-3.5" /> Update & Reload
            </button>
          </div>
        )}

        {!pwaInstalled && !pwaCanInstall && (
          <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 rounded-lg p-3 space-y-1">
            {isIosSafari ? (
              <p><strong>iPhone / iPad Safari:</strong> Tap the <strong>Share</strong> icon → <strong>Add to Home Screen</strong> to install.</p>
            ) : (
              <>
                <p><strong>Android Chrome:</strong> Open over HTTPS, then tap <strong>Menu (⋮) → Install app</strong> (or <em>Add to Home screen</em>).</p>
                <p><strong>Desktop Chrome / Edge:</strong> Click the <strong>Install icon</strong> in the right side of the address bar.</p>
                <p className="text-slate-500">Note: PWA install prompts only activate on HTTPS websites (not on <code>file://</code> local previews).</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Operating Mode */}
      <div className="ka-card p-5 space-y-3">
        <h3 className="text-sm font-bold">Application Mode (Both Modes Supported)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              updateSettings({ appMode: 'single' });
              notify('Switched to Single Researcher Mode (Team menu hidden).', 'info');
            }}
            className={`p-4 rounded-xl border text-left transition-all ${
              settings.appMode === 'single' ? 'border-brand-600 bg-brand-50/50 dark:bg-brand-950/40 ring-2 ring-brand-600/30' : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm"><User className="w-4 h-4 text-brand-700" /> Single Researcher Mode</div>
            <p className="text-xs text-slate-500 mt-1">Independent local workspace. No cloud server or team creation required.</p>
          </button>
          <button
            type="button"
            onClick={() => {
              updateSettings({ appMode: 'multi' });
              notify('Switched to Multi-User Team Mode (Team Management enabled).', 'info');
            }}
            className={`p-4 rounded-xl border text-left transition-all ${
              settings.appMode === 'multi' ? 'border-brand-600 bg-brand-50/50 dark:bg-brand-950/40 ring-2 ring-brand-600/30' : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm"><Users className="w-4 h-4 text-brand-700" /> Multiple User Team Mode</div>
            <p className="text-xs text-slate-500 mt-1">Role-based access control, investigator assignments, reviewer workflow, and optional self-hosted sync.</p>
          </button>
        </div>
      </div>

      {/* Language, Theme & Formats */}
      <div className="ka-card p-5 space-y-4">
        <h3 className="text-sm font-bold">Language, Appearance & Localization</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="ka-label">Interface / Form Labels</label>
            <select className="ka-select text-xs" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as typeof settings.language })}>
              <option value="both">Bilingual (English + हिंदी)</option>
              <option value="en">English Only</option>
              <option value="hi">Hindi / हिंदी Only</option>
            </select>
          </div>
          <div>
            <label className="ka-label">Date Format</label>
            <select className="ka-select text-xs" value={settings.dateFormat} onChange={(e) => updateSettings({ dateFormat: e.target.value as typeof settings.dateFormat })}>
              <option value="DD/MM/YYYY">DD/MM/YYYY (India)</option>
              <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY</option>
            </select>
          </div>
          <div>
            <label className="ka-label">Number Format</label>
            <select className="ka-select text-xs" value={settings.numberFormat} onChange={(e) => updateSettings({ numberFormat: e.target.value as typeof settings.numberFormat })}>
              <option value="en-IN">Indian (1,00,000)</option>
              <option value="en-US">International (100,000)</option>
            </select>
          </div>
          <div>
            <label className="ka-label">Default Survey Layout</label>
            <select className="ka-select text-xs" value={settings.surveyLayout} onChange={(e) => updateSettings({ surveyLayout: e.target.value as typeof settings.surveyLayout })}>
              <option value="section">Complete Section-Wise</option>
              <option value="single">One Question at a Time</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2">
          <button type="button" className="ka-btn-secondary text-xs" onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}>
            {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            Switch to {settings.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          </button>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={settings.autoBackupEnabled} onChange={(e) => updateSettings({ autoBackupEnabled: e.target.checked })} />
            <span>Enable automatic local backups (every {settings.autoBackupIntervalMinutes}m)</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={settings.exportAnonymizeDefault} onChange={(e) => updateSettings({ exportAnonymizeDefault: e.target.checked })} />
            <span>Anonymize personal identifiers by default</span>
          </label>
        </div>
      </div>

      {/* Security & Privacy */}
      <div className="ka-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-brand-700" />
          <h3 className="text-sm font-bold">Security & Local Privacy Lock</h3>
        </div>
        <p className="text-xs text-slate-500">
          Current account: <strong>{currentUser?.name}</strong> ({currentUser?.role}). Optional local PIN is stored only as a PBKDF2-SHA256 hash.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input type="password" className="ka-input text-xs w-48" placeholder="New PIN / passphrase (min 4)" value={newPin} onChange={(e) => setNewPin(e.target.value)} />
          <button type="button" className="ka-btn-primary text-xs" onClick={handleSetPin}>
            <Shield className="w-3.5 h-3.5" /> {settings.pinLockEnabled ? 'Update PIN' : 'Enable PIN Lock'}
          </button>
          {settings.pinLockEnabled && (
            <button type="button" className="ka-btn-secondary text-xs" onClick={() => updateSettings({ pinLockEnabled: false, pinLockHash: undefined, pinLockSalt: undefined })}>
              Disable Lock
            </button>
          )}
        </div>
      </div>

      {/* Local Storage Persistence Health */}
      <div className="ka-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <HardDrive className="w-5 h-5 text-brand-700" />
          <div>
            <h3 className="text-sm font-bold">Offline Device Storage (IndexedDB v2 + Recovery Mirror)</h3>
            <p className="text-xs text-slate-500">
              {storageInfo ? `Using ${storageInfo.usageMB} MB of ~${storageInfo.quotaMB} MB quota` : 'Browser IndexedDB storage active'}
              {' · '}
              {storagePersisted ? 'Persistent storage GRANTED (eviction-protected)' : 'Dual localStorage safety mirror active'}
            </p>
            {settings.lastBackupAt && (
              <p className="text-[11px] text-slate-400 mt-0.5">
                Last backup: {new Date(settings.lastBackupAt).toLocaleString()}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="ka-btn-secondary text-xs" onClick={runManualHealthBackup}>
            Save Snapshot Now
          </button>
          <span className="ka-badge bg-emerald-50 text-emerald-700 ring-emerald-600/20">Persistent</span>
        </div>
      </div>
    </div>
  );
};
