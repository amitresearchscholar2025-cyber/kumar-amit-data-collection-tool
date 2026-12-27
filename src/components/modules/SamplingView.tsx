import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Save, Target, Wand2 } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { SampleAllocation, SamplingPlan, SamplingTechnique } from '../../types';
import { SAMPLING_TECHNIQUE_LABELS } from '../../data/presets';
import { generateId } from '../../lib/security';
import { NoProjectBanner, PageHeader, StatCard } from '../ui/Common';

export const SamplingView: React.FC = () => {
  const { activeProject, notify, setNav } = useApp();

  const existingPlan = useLiveQuery(
    () => (activeProject ? db.samplingPlans.where('projectId').equals(activeProject.id).first() : undefined),
    [activeProject?.id]
  );

  const geoUnits = useLiveQuery(
    () => (activeProject ? db.geoUnits.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const responses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const [totalPopulation, setTotalPopulation] = useState(10000);
  const [targetSampleSize, setTargetSampleSize] = useState(200);
  const [technique, setTechnique] = useState<SamplingTechnique>('multistage');
  const [plannedBlocks, setPlannedBlocks] = useState(3);
  const [plannedVillages, setPlannedVillages] = useState(6);
  const [plannedHouseholds, setPlannedHouseholds] = useState(200);
  const [plannedRespondents, setPlannedRespondents] = useState(200);
  const [notes, setNotes] = useState('');
  const [allocations, setAllocations] = useState<SampleAllocation[]>([]);

  useEffect(() => {
    if (existingPlan) {
      setTotalPopulation(existingPlan.totalPopulation);
      setTargetSampleSize(existingPlan.targetSampleSize);
      setTechnique(existingPlan.technique);
      setPlannedBlocks(existingPlan.plannedBlocks);
      setPlannedVillages(existingPlan.plannedVillages);
      setPlannedHouseholds(existingPlan.plannedHouseholds);
      setPlannedRespondents(existingPlan.plannedRespondents);
      setNotes(existingPlan.notes);
      setAllocations(existingPlan.allocations || []);
    } else if (activeProject) {
      setTargetSampleSize(activeProject.targetSampleSize || 200);
      setTechnique(activeProject.samplingTechnique);
      setPlannedHouseholds(activeProject.targetSampleSize || 200);
      setPlannedRespondents(activeProject.targetSampleSize || 200);
      setAllocations([]);
    }
  }, [existingPlan, activeProject]);

  if (!activeProject) {
    return <NoProjectBanner onGoProjects={() => setNav('projects')} />;
  }

  const primaryLevel = activeProject.hierarchyLevels.find((l) => l.isPrimaryUnit) || activeProject.hierarchyLevels[activeProject.hierarchyLevels.length - 1];
  const primaryUnits = geoUnits.filter((u) => u.levelId === primaryLevel?.id);

  const autoAllocate = (mode: 'equal' | 'proportional') => {
    if (primaryUnits.length === 0) {
      notify('Add geographical units (e.g., Villages) first to allocate samples.', 'warning');
      return;
    }
    const totalPop = primaryUnits.reduce((s, u) => s + (u.population || 0), 0);
    const next: SampleAllocation[] = primaryUnits.map((u) => {
      const share =
        mode === 'proportional' && totalPop > 0 && u.population
          ? Math.round((u.population / totalPop) * targetSampleSize)
          : Math.ceil(targetSampleSize / primaryUnits.length);
      return {
        geoUnitId: u.id,
        geoUnitCode: u.code,
        geoUnitName: u.name,
        levelName: primaryLevel?.name || 'Unit',
        population: u.population,
        plannedSample: share,
      };
    });
    setAllocations(next);
    notify(`Applied ${mode === 'proportional' ? 'PPS (population-proportional)' : 'equal'} allocation across ${next.length} units.`, 'success');
  };

  const handleSave = async () => {
    const plan: SamplingPlan = {
      id: existingPlan?.id || generateId('smp'),
      projectId: activeProject.id,
      totalPopulation,
      targetSampleSize,
      technique,
      plannedBlocks,
      plannedVillages,
      plannedHouseholds,
      plannedRespondents,
      allocations,
      confidenceNote: 'Statistical representativeness depends on sampling frame quality, randomization, and non-response — never claimed automatically.',
      notes,
      updatedAt: new Date().toISOString(),
    };
    await db.samplingPlans.put(plan);
    await db.projects.update(activeProject.id, { targetSampleSize, samplingTechnique: technique });
    notify('Sampling plan saved.', 'success');
  };

  const actualTotal = responses.length;
  const remainingTotal = Math.max(0, targetSampleSize - actualTotal);
  const completionPct = targetSampleSize > 0 ? Math.round((actualTotal / targetSampleSize) * 1000) / 10 : 0;

  const chartData = allocations.map((a) => {
    const actual = responses.filter(
      (r) =>
        r.primaryGeoUnitId === a.geoUnitId ||
        Object.values(r.geoPath || {}).some((g) => g.unitId === a.geoUnitId)
    ).length;
    return { name: a.geoUnitName, Planned: a.plannedSample, Actual: actual };
  });

  return (
    <div>
      <PageHeader
        title="Sampling Management"
        subtitle="Define sampling technique, population frame, target size, and geographical allocation. Compare planned vs. actual survey progress."
        badge={activeProject.code}
        actions={
          <button type="button" className="ka-btn-primary" onClick={handleSave}>
            <Save className="w-4 h-4" /> Save Sampling Plan
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Planned Sample" value={targetSampleSize} hint={`Population: ${totalPopulation.toLocaleString('en-IN')}`} icon={<Target className="w-5 h-5" />} tone="brand" />
        <StatCard label="Actual Collected" value={actualTotal} hint="All saved records" icon={<Target className="w-5 h-5" />} tone="emerald" />
        <StatCard label="Remaining Sample" value={remainingTotal} hint="To reach target" icon={<Target className="w-5 h-5" />} tone="ochre" />
        <StatCard label="Completion Rate" value={`${completionPct}%`} hint="Count ratio (not representativeness)" icon={<Target className="w-5 h-5" />} tone="sky" />
      </div>

      {/* Config Form */}
      <div className="ka-card p-5 mb-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="ka-label">Total Study Population (N)</label>
            <input type="number" min={0} className="ka-input" value={totalPopulation} onChange={(e) => setTotalPopulation(Number(e.target.value))} />
          </div>
          <div>
            <label className="ka-label">Target Sample Size (n)</label>
            <input type="number" min={1} className="ka-input" value={targetSampleSize} onChange={(e) => setTargetSampleSize(Number(e.target.value))} />
          </div>
          <div>
            <label className="ka-label">Sampling Technique</label>
            <select className="ka-select" value={technique} onChange={(e) => setTechnique(e.target.value as SamplingTechnique)}>
              {Object.entries(SAMPLING_TECHNIQUE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="ka-label">Planned Blocks</label>
            <input type="number" min={0} className="ka-input" value={plannedBlocks} onChange={(e) => setPlannedBlocks(Number(e.target.value))} />
          </div>
          <div>
            <label className="ka-label">Planned Villages</label>
            <input type="number" min={0} className="ka-input" value={plannedVillages} onChange={(e) => setPlannedVillages(Number(e.target.value))} />
          </div>
          <div>
            <label className="ka-label">Planned Households</label>
            <input type="number" min={0} className="ka-input" value={plannedHouseholds} onChange={(e) => setPlannedHouseholds(Number(e.target.value))} />
          </div>
          <div>
            <label className="ka-label">Planned Respondents</label>
            <input type="number" min={0} className="ka-input" value={plannedRespondents} onChange={(e) => setPlannedRespondents(Number(e.target.value))} />
          </div>
        </div>

        <div>
          <label className="ka-label">Sampling Frame Notes</label>
          <textarea rows={2} className="ka-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Describe inclusion criteria, stratification variables, random number seed, etc." />
        </div>

        <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 border border-amber-200 dark:border-amber-800">
          <strong>Methodological Disclaimer:</strong> Meeting the target sample count does not automatically establish statistical representativeness. Researchers must evaluate sampling frame coverage, randomization, and non-response bias.
        </p>
      </div>

      {/* Geographical Allocation Table + Chart */}
      <div className="ka-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Allocation by {primaryLevel?.name || 'Geographical Unit'}
          </h3>
          <div className="flex gap-2">
            <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={() => autoAllocate('equal')}>
              <Wand2 className="w-3.5 h-3.5" /> Equal Allocation
            </button>
            <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={() => autoAllocate('proportional')}>
              <Wand2 className="w-3.5 h-3.5" /> PPS (Population Share)
            </button>
          </div>
        </div>

        {chartData.length > 0 && (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Planned" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Actual" fill="#0f5c52" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="ka-th">Code</th>
                <th className="ka-th">Geographical Unit</th>
                <th className="ka-th">Population</th>
                <th className="ka-th w-32">Planned Sample</th>
                <th className="ka-th">Actual</th>
                <th className="ka-th">Remaining</th>
                <th className="ka-th">Progress</th>
              </tr>
            </thead>
            <tbody>
              {allocations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="ka-td text-center py-6 text-slate-400">
                    Click <strong>Equal Allocation</strong> or <strong>PPS</strong> above to distribute your target sample across geographical units.
                  </td>
                </tr>
              ) : (
                allocations.map((a, idx) => {
                  const actual = responses.filter(
                    (r) =>
                      r.primaryGeoUnitId === a.geoUnitId ||
                      Object.values(r.geoPath || {}).some((g) => g.unitId === a.geoUnitId)
                  ).length;
                  const rem = Math.max(0, a.plannedSample - actual);
                  const pct = a.plannedSample > 0 ? Math.min(100, Math.round((actual / a.plannedSample) * 1000) / 10) : 0;
                  return (
                    <tr key={a.geoUnitId}>
                      <td className="ka-td font-mono text-xs">{a.geoUnitCode}</td>
                      <td className="ka-td font-medium">{a.geoUnitName}</td>
                      <td className="ka-td text-xs tabular-nums">{a.population?.toLocaleString('en-IN') ?? '—'}</td>
                      <td className="ka-td">
                        <input
                          type="number"
                          min={0}
                          className="ka-input py-1 text-xs w-24 font-mono"
                          value={a.plannedSample}
                          onChange={(e) => {
                            const next = [...allocations];
                            next[idx] = { ...next[idx], plannedSample: Number(e.target.value) };
                            setAllocations(next);
                          }}
                        />
                      </td>
                      <td className="ka-td font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">{actual}</td>
                      <td className="ka-td font-mono text-xs">{rem}</td>
                      <td className="ka-td text-xs font-mono">{pct}%</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
