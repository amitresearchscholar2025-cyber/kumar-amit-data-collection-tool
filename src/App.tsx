import React, { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/ui/Common';
import { DashboardView } from './components/modules/DashboardView';
import { ProjectsView } from './components/modules/ProjectsView';
import { GeoUnitsView } from './components/modules/GeoUnitsView';
import { FormBuilderView } from './components/modules/FormBuilderView';
import { FieldCollectionView } from './components/modules/FieldCollectionView';
import { SamplingView } from './components/modules/SamplingView';
import { RespondentsView } from './components/modules/RespondentsView';
import { DataManagementView } from './components/modules/DataManagementView';
import { DataQualityView } from './components/modules/DataQualityView';
import { StatsView } from './components/modules/StatsView';
import { GisMapView } from './components/modules/GisMapView';
import { ExportView } from './components/modules/ExportView';
import { TeamView } from './components/modules/TeamView';
import { BackupView } from './components/modules/BackupView';
import { SettingsView } from './components/modules/SettingsView';
import { TrashView } from './components/modules/TrashView';
import { AccountView } from './components/modules/AccountView';
import { verifySecret } from './lib/security';
import { Lock } from 'lucide-react';

const PinLockGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { settings } = useApp();
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  if (!settings.pinLockEnabled || !settings.pinLockHash || !settings.pinLockSalt || unlocked) {
    return <>{children}</>;
  }

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifySecret(pin, settings.pinLockHash!, settings.pinLockSalt!);
    if (ok) {
      setUnlocked(true);
      setError('');
    } else {
      setError('Incorrect PIN / passphrase.');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f4f6f4] dark:bg-[#0d1212] p-4">
      <form onSubmit={handleUnlock} className="ka-card max-w-sm w-full p-6 space-y-4 text-center">
        <div className="w-12 h-12 rounded-xl bg-brand-700 text-white flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">KumarAmit Data Collection Tool</h1>
          <p className="text-xs text-slate-500 mt-0.5">Enter your local device PIN to unlock research workspace</p>
        </div>
        <input
          type="password"
          autoFocus
          className="ka-input text-center font-mono"
          placeholder="PIN / Passphrase"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
        />
        {error && <p className="text-xs text-red-600 font-medium">{error}</p>}
        <button type="submit" className="ka-btn-primary w-full">Unlock Workspace</button>
      </form>
    </div>
  );
};

const MainRouter: React.FC = () => {
  const { ready, nav } = useApp();

  if (!ready) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f4f6f4] dark:bg-[#0d1212] gap-3">
        <img src="./icon.svg" alt="KumarAmit" className="w-14 h-14 rounded-2xl shadow-md animate-pulse" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Initializing local IndexedDB research workspace…
        </p>
      </div>
    );
  }

  const views = {
    dashboard: <DashboardView />,
    projects: <ProjectsView />,
    geo: <GeoUnitsView />,
    forms: <FormBuilderView />,
    collect: <FieldCollectionView />,
    sampling: <SamplingView />,
    respondents: <RespondentsView />,
    data: <DataManagementView />,
    quality: <DataQualityView />,
    stats: <StatsView />,
    gis: <GisMapView />,
    export: <ExportView />,
    account: <AccountView />,
    team: <TeamView />,
    trash: <TrashView />,
    backup: <BackupView />,
    settings: <SettingsView />,
  };

  return (
    <PinLockGate>
      <Layout>{views[nav] || <DashboardView />}</Layout>
      <ToastContainer />
    </PinLockGate>
  );
};

export function App() {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
}

export default App;
