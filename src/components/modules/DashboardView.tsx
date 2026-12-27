import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from 'recharts';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  FlaskConical,
  FolderKanban,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { db, generateSyntheticDemoProject } from '../../db/database';
import { useApp } from '../../context/AppContext';
import { PageHeader, StatCard, StatusBadge } from '../ui/Common';
import { runDataQualityAudit } from '../../lib/dataQuality';

const STATUS_COLORS: Record<string, string> = {
  approved: '#0f766e',
  submitted: '#0284c7',
  under_review: '#d97706',
  draft: '#64748b',
  returned: '#dc2626',
};

export const DashboardView: React.FC = () => {
  const { projects, activeProject, users, pendingSyncCount, setNav, notify, currentUser } = useApp();
  const [generating, setGenerating] = useState(false);

  const allResponses = useLiveQuery(() => db.responses.toArray(), [], []) || [];
  const projectResponses = useMemo(
    () => (activeProject ? allResponses.filter((r) => r.projectId === activeProject.id) : allResponses),
    [allResponses, activeProject]
  );

  const projectGeoUnits = useLiveQuery(
    () => (activeProject ? db.geoUnits.where('projectId').equals(activeProject.id).toArray() : db.geoUnits.toArray()),
    [activeProject?.id],
    []
  ) || [];

  const versions = useLiveQuery(() => db.questionnaireVersions.toArray(), [], []) || [];

  const qualitySummary = useMemo(() => {
    if (!activeProject || projectResponses.length === 0) return null;
    const vMap = new Map(versions.map((v) => [v.id, v]));
    return runDataQualityAudit(activeProject.id, projectResponses, vMap);
  }, [activeProject, projectResponses, versions]);

  const completed = projectResponses.filter((r) => r.status !== 'draft').length;
  const approved = projectResponses.filter((r) => r.status === 'approved').length;
  const pendingReview = projectResponses.filter((r) => r.status === 'submitted' || r.status === 'under_review').length;
  const targetSample = activeProject?.targetSampleSize || 0;
  const samplePct = targetSample > 0 ? Math.min(100, Math.round((projectResponses.length / targetSample) * 1000) / 10) : 0;

  const statusChartData = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of projectResponses) counts[r.status] = (counts[r.status] || 0) + 1;
    return Object.entries(counts).map(([name, value]) => ({
      name: name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      key: name,
      value,
    }));
  }, [projectResponses]);

  const blockDistribution = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of projectResponses) {
      const block = r.geoPath?.block?.name || r.geoPath?.district?.name || 'Unassigned';
      map.set(block, (map.get(block) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [projectResponses]);

  const timelineData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of projectResponses) {
      if (r.surveyDate) map.set(r.surveyDate, (map.get(r.surveyDate) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, count]) => ({ date: date.slice(5), count }));
  }, [projectResponses]);

  const handleLoadDemo = async () => {
    setGenerating(true);
    try {
      await generateSyntheticDemoProject(60, currentUser?.id);
      notify('Loaded synthetic test project with 60 sample records (clearly marked [SYNTHETIC TEST]).', 'success');
    } catch (e) {
      notify(`Failed to generate demo: ${(e as Error).message}`, 'error');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Research Dashboard"
        subtitle="Smart Research. Accurate Data. Better Analysis. Overview of fieldwork progress, geographical coverage, data quality, and offline sync status."
        badge={activeProject ? activeProject.code : 'Local Workspace'}
        actions={
          <>
            <button type="button" className="ka-btn-secondary" onClick={() => setNav('projects')}>
              <Plus className="w-4 h-4" /> New Project
            </button>
            <button type="button" className="ka-btn-primary" onClick={() => setNav('collect')}>
              <ClipboardList className="w-4 h-4" /> Start Field Survey
            </button>
          </>
        }
      />

      {/* Welcome card if zero projects */}
      {projects.length === 0 && (
        <div className="ka-card p-6 sm:p-8 mb-6 bg-gradient-to-br from-brand-700 to-brand-900 text-white border-0 shadow-card">
          <div className="max-w-2xl">
            <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/15 text-brand-100 mb-3">
              Zero-Cost · Offline-First · PhD Research Ready
            </span>
            <h2 className="text-2xl font-bold tracking-tight">
              Welcome to KumarAmit Data Collection Tool
            </h2>
            <p className="text-sm text-brand-100 mt-2 leading-relaxed">
              Design customized bilingual (Hindi + English) questionnaires with conditional logic & repeating household/livestock groups, manage hierarchical Indian geographical units, collect field data completely offline, perform statistical tests (Descriptive, Chi-Square, Pearson/Spearman, Regression, T-Test, ANOVA, Composite Index), export QGIS GeoJSON, and generate 14-sheet research Excel workbooks directly in your browser.
            </p>
            <div className="flex flex-wrap items-center gap-3 mt-5">
              <button
                type="button"
                onClick={() => setNav('projects')}
                className="inline-flex items-center gap-2 rounded-lg bg-white text-brand-800 hover:bg-brand-50 font-semibold text-sm px-4 py-2.5 shadow-sm transition-colors"
              >
                <Plus className="w-4 h-4" /> Create First Research Project
              </button>
              <button
                type="button"
                onClick={handleLoadDemo}
                disabled={generating}
                className="inline-flex items-center gap-2 rounded-lg bg-ochre-500 hover:bg-ochre-400 text-slate-950 font-semibold text-sm px-4 py-2.5 transition-colors disabled:opacity-60"
              >
                <FlaskConical className="w-4 h-4" />
                {generating ? 'Generating…' : 'Load Synthetic Test Project (60 Records)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          label="Research Projects"
          value={projects.length}
          hint={`${projects.filter((p) => p.status === 'active').length} active`}
          icon={<FolderKanban className="w-5 h-5" />}
          tone="brand"
        />
        <StatCard
          label="Survey Records"
          value={projectResponses.length}
          hint={activeProject ? `${completed} completed · ${projectResponses.length - completed} draft` : 'Across all projects'}
          icon={<ClipboardList className="w-5 h-5" />}
          tone="sky"
        />
        <StatCard
          label="Approved Records"
          value={approved}
          hint={`${pendingReview} pending review`}
          icon={<CheckCircle2 className="w-5 h-5" />}
          tone="emerald"
        />
        <StatCard
          label="Geographical Units"
          value={projectGeoUnits.length}
          hint={activeProject ? `${activeProject.hierarchyLevels.length} hierarchy levels` : 'All projects'}
          icon={<MapPin className="w-5 h-5" />}
          tone="ochre"
        />
      </div>

      {/* Secondary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          label="Sampling Progress"
          value={targetSample > 0 ? `${samplePct}%` : '—'}
          hint={targetSample > 0 ? `${projectResponses.length} / ${targetSample} target` : 'Set target in Sampling'}
          icon={<Target className="w-5 h-5" />}
          tone="brand"
        />
        <StatCard
          label="Field Completeness"
          value={qualitySummary ? `${qualitySummary.completenessScore}%` : '—'}
          hint={
            qualitySummary
              ? `${qualitySummary.recordsWithErrors} errors · ${qualitySummary.recordsWithWarnings} warnings`
              : 'Collect data to audit'
          }
          icon={<ShieldCheck className="w-5 h-5" />}
          tone={qualitySummary && qualitySummary.recordsWithErrors > 0 ? 'red' : 'emerald'}
        />
        <StatCard
          label="Investigators"
          value={users.filter((u) => u.active).length}
          hint="Active local/team users"
          icon={<Users className="w-5 h-5" />}
          tone="slate"
        />
        <StatCard
          label="Pending Sync Queue"
          value={pendingSyncCount}
          hint="Safely saved in IndexedDB"
          icon={<RefreshCw className="w-5 h-5" />}
          tone={pendingSyncCount > 0 ? 'ochre' : 'emerald'}
        />
      </div>

      {/* Sampling progress bar for active project */}
      {activeProject && (
        <div className="ka-card p-5 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Project Progress: {activeProject.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeProject.studyArea || 'Study area not specified'} · {activeProject.samplingTechnique.replace(/_/g, ' ')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={activeProject.status} />
              <span className="text-sm font-mono font-semibold text-brand-700 dark:text-brand-400">
                {projectResponses.length} / {activeProject.targetSampleSize}
              </span>
            </div>
          </div>
          <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-brand-700 dark:bg-brand-500 rounded-full transition-all duration-500"
              style={{ width: `${samplePct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
            Note: Progress reflects record count vs. target sample size; it does not automatically establish statistical representativeness.
          </p>
        </div>
      )}

      {/* Charts Grid */}
      {projectResponses.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          {/* Status Pie */}
          <div className="ka-card p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Survey Status Distribution
            </h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={78}
                    paddingAngle={2}
                  >
                    {statusChartData.map((entry) => (
                      <Cell key={entry.key} fill={STATUS_COLORS[entry.key] || '#0f5c52'} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-2 justify-center mt-2">
              {statusChartData.map((entry) => (
                <span key={entry.key} className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS[entry.key] || '#0f5c52' }} />
                  {entry.name} ({entry.value})
                </span>
              ))}
            </div>
          </div>

          {/* Geographical Distribution Bar */}
          <div className="ka-card p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Records by Block / Unit
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={blockDistribution} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-20} textAnchor="end" interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0f5c52" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Timeline Area Chart */}
          <div className="ka-card p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Collection Timeline (Recent Dates)
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="count" stroke="#0f5c52" fill="#0f5c52" fillOpacity={0.18} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Recent Records Table */}
      {projectResponses.length > 0 && (
        <div className="ka-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Survey Records
              </h3>
            </div>
            <button type="button" className="ka-btn-ghost text-xs text-brand-700 dark:text-brand-400" onClick={() => setNav('data')}>
              View All Records →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="ka-th">Survey ID</th>
                  <th className="ka-th">Respondent ID</th>
                  <th className="ka-th">Block / Village</th>
                  <th className="ka-th">Date</th>
                  <th className="ka-th">Status</th>
                  <th className="ka-th">Sync</th>
                </tr>
              </thead>
              <tbody>
                {[...projectResponses]
                  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                  .slice(0, 6)
                  .map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="ka-td font-mono text-xs font-medium">
                        {r.surveyId}
                        {r.isSyntheticTest && (
                          <span className="ml-1.5 px-1 py-0.5 text-[10px] rounded bg-ochre-100 text-ochre-800 dark:bg-ochre-950 dark:text-ochre-300">
                            SYN
                          </span>
                        )}
                      </td>
                      <td className="ka-td font-mono text-xs">{r.respondentId}</td>
                      <td className="ka-td text-xs">
                        {r.geoPath?.block?.name || '—'} / {r.geoPath?.village?.name || '—'}
                      </td>
                      <td className="ka-td text-xs tabular-nums">{r.surveyDate}</td>
                      <td className="ka-td"><StatusBadge status={r.status} /></td>
                      <td className="ka-td"><StatusBadge status={r.syncStatus} /></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
