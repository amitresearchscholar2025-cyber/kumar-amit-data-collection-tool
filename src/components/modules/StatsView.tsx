import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, Download } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import { getEffectiveAnswers } from '../../lib/dataQuality';
import {
  computeCompositeIndex,
  computeCorrelation,
  computeCrossTab,
  computeDescriptive,
  computeFrequency,
  computeHistogram,
  computeIndependentTTest,
  computeLinearRegression,
  computeOneWayAnova,
  computePairedTTest,
  extractNumericValues,
  formatPValue,
} from '../../lib/statistics';
import { sanitizeCsvCell } from '../../lib/security';
import { triggerFileDownload } from '../../lib/excelExport';
import { EmptyState, NoProjectBanner, PageHeader } from '../ui/Common';

type StatTab = 'descriptive' | 'comparative' | 'crosstab' | 'correlation' | 'hypothesis' | 'index';

const PALETTE = ['#0f5c52', '#d9a441', '#0284c7', '#059669', '#dc2626', '#64748b', '#0f766e', '#b45309'];

export const StatsView: React.FC = () => {
  const { activeProject, setNav, notify } = useApp();
  const [tab, setTab] = useState<StatTab>('descriptive');
  const [blockFilter, setBlockFilter] = useState('all');
  const [excludeDrafts, setExcludeDrafts] = useState(true);
  const [missingStrategy, setMissingStrategy] = useState<'exclude' | 'zero'>('exclude');
  const [chartTitle, setChartTitle] = useState('');

  // Selected variables
  const [descVar, setDescVar] = useState('');
  const [freqVar, setFreqVar] = useState('');
  const [compGroupBy, setCompGroupBy] = useState('__block');
  const [compMetric, setCompMetric] = useState('');
  const [ctRow, setCtRow] = useState('');
  const [ctCol, setCtCol] = useState('');
  const [corrX, setCorrX] = useState('');
  const [corrY, setCorrY] = useState('');
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>('pearson');
  const [hypTest, setHypTest] = useState<'ttest_ind' | 'ttest_paired' | 'anova'>('anova');
  const [hypGroupVar, setHypGroupVar] = useState('__block');
  const [hypMetricA, setHypMetricA] = useState('');
  const [hypMetricB, setHypMetricB] = useState('');
  const [indexVars, setIndexVars] = useState<Array<{ key: string; weight: number; direction: 'positive' | 'negative' }>>([]);
  const [indexMethod, setIndexMethod] = useState<'minmax' | 'zscore'>('minmax');

  const rawResponses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const versions = useLiveQuery(
    () => (activeProject ? db.questionnaireVersions.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const blocks = useMemo(
    () => Array.from(new Set(rawResponses.map((r) => r.geoPath?.block?.name).filter(Boolean) as string[])).sort(),
    [rawResponses]
  );

  const filteredResponses = useMemo(
    () =>
      rawResponses
        .filter((r) => (excludeDrafts ? r.status !== 'draft' : true))
        .filter((r) => (blockFilter === 'all' ? true : r.geoPath?.block?.name === blockFilter)),
    [rawResponses, excludeDrafts, blockFilter]
  );

  // Discover variables & types from schema + observed data
  const { numericVars, categoricalVars, varLabels } = useMemo(() => {
    const nums = new Set<string>();
    const cats = new Set<string>();
    const labels = new Map<string, string>();
    const latest = [...versions].sort((a, b) => b.versionNumber - a.versionNumber)[0];
    if (latest) {
      for (const q of latest.questions) {
        labels.set(q.variableName, q.label + (q.unit ? ` (${q.unit})` : ''));
        if (['integer', 'decimal', 'calculated', 'rating_scale', 'linear_scale'].includes(q.type)) {
          nums.add(q.variableName);
        } else if (['single_choice', 'dropdown', 'yes_no'].includes(q.type)) {
          cats.add(q.variableName);
        }
      }
    }
    return {
      numericVars: Array.from(nums),
      categoricalVars: Array.from(cats),
      varLabels: labels,
    };
  }, [versions]);

  // Defaults
  const activeDescVar = descVar || numericVars[0] || '';
  const activeFreqVar = freqVar || categoricalVars[0] || '';
  const activeCompMetric = compMetric || numericVars[0] || '';
  const activeCtRow = ctRow || categoricalVars[0] || '';
  const activeCtCol = ctCol || categoricalVars[1] || categoricalVars[0] || '';
  const activeCorrX = corrX || numericVars[0] || '';
  const activeCorrY = corrY || numericVars[1] || numericVars[0] || '';
  const activeHypMetricA = hypMetricA || numericVars[0] || '';
  const activeHypMetricB = hypMetricB || numericVars[1] || numericVars[0] || '';

  const getGroupValue = (r: typeof filteredResponses[number], key: string): string => {
    if (key === '__block') return r.geoPath?.block?.name || 'Unassigned';
    if (key === '__village') return r.geoPath?.village?.name || 'Unassigned';
    return String(getEffectiveAnswers(r)[key] ?? 'Missing');
  };

  if (!activeProject) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;
  if (rawResponses.length === 0) {
    return (
      <EmptyState
        icon={<AlertCircle className="w-6 h-6" />}
        title="No Data Available for Analysis"
        description="Collect survey responses or load the synthetic test project to perform descriptive, comparative, and inferential statistical analysis."
        action={<button type="button" className="ka-btn-primary" onClick={() => setNav('collect')}>Go to Field Collection</button>}
      />
    );
  }

  const descResult = activeDescVar
    ? computeDescriptive(filteredResponses.map((r) => getEffectiveAnswers(r)[activeDescVar]), missingStrategy)
    : null;
  const descHistogram = activeDescVar
    ? computeHistogram(extractNumericValues(filteredResponses.map((r) => getEffectiveAnswers(r)[activeDescVar]), missingStrategy).values)
    : [];
  const freqResult = activeFreqVar
    ? computeFrequency(filteredResponses.map((r) => getEffectiveAnswers(r)[activeFreqVar]))
    : null;

  // Comparative group summary
  const comparativeData = (() => {
    if (!activeCompMetric) return [];
    const groups = new Map<string, number[]>();
    for (const r of filteredResponses) {
      const g = getGroupValue(r, compGroupBy);
      const val = getEffectiveAnswers(r)[activeCompMetric];
      const n = Number(val);
      if (val !== null && val !== undefined && val !== '' && Number.isFinite(n)) {
        const list = groups.get(g) || [];
        list.push(n);
        groups.set(g, list);
      }
    }
    return Array.from(groups.entries()).map(([group, vals]) => {
      const st = computeDescriptive(vals, 'exclude')!;
      return { group, n: st.n, mean: st.mean, median: st.median, sd: st.sdSample, min: st.min, max: st.max, sum: st.sum };
    }).sort((a, b) => b.mean - a.mean);
  })();

  const crossTabRes =
    activeCtRow && activeCtCol && activeCtRow !== activeCtCol
      ? computeCrossTab(
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeCtRow]),
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeCtCol])
        )
      : null;

  const corrRes =
    activeCorrX && activeCorrY
      ? computeCorrelation(
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeCorrX]),
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeCorrY]),
          corrMethod
        )
      : null;

  const regRes =
    activeCorrX && activeCorrY && activeCorrX !== activeCorrY
      ? computeLinearRegression(
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeCorrX]),
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeCorrY])
        )
      : null;

  // Hypothesis testing
  const groupBuckets = new Map<string, number[]>();
  if (hypTest !== 'ttest_paired' && activeHypMetricA) {
    for (const r of filteredResponses) {
      const g = getGroupValue(r, hypGroupVar);
      const raw = getEffectiveAnswers(r)[activeHypMetricA];
      const n = Number(raw);
      if (raw !== null && raw !== undefined && raw !== '' && Number.isFinite(n)) {
        const list = groupBuckets.get(g) || [];
        list.push(n);
        groupBuckets.set(g, list);
      }
    }
  }
  const anovaRes = hypTest === 'anova' ? computeOneWayAnova(groupBuckets) : null;
  const indTTestRes = (() => {
    if (hypTest !== 'ttest_ind') return null;
    const entries = Array.from(groupBuckets.entries()).filter(([, vals]) => vals.length >= 2);
    if (entries.length < 2) return null;
    return computeIndependentTTest(entries[0][1], entries[1][1], entries[0][0], entries[1][0]);
  })();
  const pairedTTestRes =
    hypTest === 'ttest_paired' && activeHypMetricA && activeHypMetricB
      ? computePairedTTest(
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeHypMetricA]),
          filteredResponses.map((r) => getEffectiveAnswers(r)[activeHypMetricB]),
          varLabels.get(activeHypMetricA) || activeHypMetricA,
          varLabels.get(activeHypMetricB) || activeHypMetricB
        )
      : null;

  // Composite Index Builder
  const activeIndicators = indexVars.length > 0 ? indexVars : numericVars.slice(0, 3).map((k) => ({ key: k, weight: 1, direction: 'positive' as const }));
  const compositeRes = (() => {
    const groups = new Map<string, Array<Record<string, unknown>>>();
    for (const r of filteredResponses) {
      const g = getGroupValue(r, '__village');
      const list = groups.get(g) || [];
      list.push(getEffectiveAnswers(r));
      groups.set(g, list);
    }
    const unitMeans = Array.from(groups.entries()).map(([unit, rows]) => {
      const values: Record<string, number | null> = {};
      for (const ind of activeIndicators) {
        const { values: nums } = extractNumericValues(rows.map((x) => x[ind.key]), 'exclude');
        values[ind.key] = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      }
      return { unit, values };
    });
    return computeCompositeIndex(unitMeans, activeIndicators, indexMethod);
  })();

  const exportStatsCsv = (headers: string[], rows: Array<Array<string | number | null>>, name: string) => {
    const csv = '\uFEFF' + [headers.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.map(sanitizeCsvCell).join(','))].join('\r\n');
    triggerFileDownload(csv, `${activeProject.code}_${name}.csv`, 'text/csv;charset=utf-8');
    notify(`Exported ${name}.csv`, 'success');
  };

  return (
    <div>
      <PageHeader
        title="Statistical Analysis Workspace"
        subtitle="Zero-cost, locally executed statistical engine with exact p-values, assumption checks, missing-value handling, composite indicators, and interactive charts. Original data is never overwritten."
        badge={`n = ${filteredResponses.length} observations`}
      />

      {/* Global Analysis Controls */}
      <div className="ka-card p-3.5 mb-5 flex flex-wrap items-center gap-3 text-xs">
        <label className="inline-flex items-center gap-1.5">
          <span className="font-semibold text-slate-500">Block Filter:</span>
          <select className="ka-select py-1 text-xs w-40" value={blockFilter} onChange={(e) => setBlockFilter(e.target.value)}>
            <option value="all">All Blocks</option>
            {blocks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <span className="font-semibold text-slate-500">Missing Values:</span>
          <select className="ka-select py-1 text-xs w-44" value={missingStrategy} onChange={(e) => setMissingStrategy(e.target.value as 'exclude' | 'zero')}>
            <option value="exclude">Exclude Pairwise (Recommended)</option>
            <option value="zero">Impute as Zero (Caution)</option>
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={excludeDrafts} onChange={(e) => setExcludeDrafts(e.target.checked)} />
          <span>Exclude Draft / Incomplete</span>
        </label>
        <input className="ka-input py-1 text-xs w-52 ml-auto" placeholder="Custom chart title (optional)…" value={chartTitle} onChange={(e) => setChartTitle(e.target.value)} />
      </div>

      {/* Analysis Tabs */}
      <div className="flex flex-wrap gap-1.5 mb-5">
        {([
          ['descriptive', 'Descriptive & Frequency'],
          ['comparative', 'Comparative (Block / Village)'],
          ['crosstab', 'Cross-Tab & Chi-Square'],
          ['correlation', 'Correlation & Regression'],
          ['hypothesis', 'T-Test & ANOVA'],
          ['index', 'Composite Index'],
        ] as Array<[StatTab, string]>).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              tab === k ? 'bg-brand-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* DESCRIPTIVE & FREQUENCY */}
      {tab === 'descriptive' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Numeric descriptive */}
            <div className="ka-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">Descriptive Statistics (Continuous)</h3>
                <select className="ka-select py-1 text-xs w-48" value={activeDescVar} onChange={(e) => setDescVar(e.target.value)}>
                  {numericVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
                </select>
              </div>
              {descResult ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    {[
                      ['Valid N', descResult.n],
                      ['Missing', descResult.missing],
                      ['Mean', descResult.mean],
                      ['Median (Q2)', descResult.median],
                      ['Mode', descResult.modes.join(', ') || 'None'],
                      ['Std. Deviation', descResult.sdSample],
                      ['Variance', descResult.varianceSample],
                      ['Minimum', descResult.min],
                      ['Maximum', descResult.max],
                      ['Range', descResult.range],
                      ['Q1 / Q3', `${descResult.q1} / ${descResult.q3}`],
                      ['IQR', descResult.iqr],
                      ['Sum', descResult.sum.toLocaleString('en-IN')],
                      ['SE of Mean', descResult.seMean],
                      ['95% CI', `[${descResult.ci95Low}, ${descResult.ci95High}]`],
                    ].map(([k, v]) => (
                      <div key={String(k)} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">{k}</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Box Plot Summary — Whiskers: [{descResult.whiskerLow}, {descResult.whiskerHigh}] · Outliers detected: <strong>{descResult.outliers.length}</strong>
                    {descResult.outliers.length > 0 && ` (${descResult.outliers.slice(0, 5).join(', ')})`}
                  </div>
                  <div className="h-56">
                    <div className="text-xs font-semibold text-center mb-1">{chartTitle || `Histogram & Frequency Polygon: ${varLabels.get(activeDescVar) || activeDescVar}`}</div>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={descHistogram}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#0f5c52" radius={[4, 4, 0, 0]} />
                        <Line type="monotone" dataKey="count" stroke="#d9a441" strokeWidth={2} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-400">Select a numeric variable with valid observations.</p>
              )}
            </div>

            {/* Categorical Frequency */}
            <div className="ka-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">Frequency Distribution (Categorical)</h3>
                <select className="ka-select py-1 text-xs w-48" value={activeFreqVar} onChange={(e) => setFreqVar(e.target.value)}>
                  {categoricalVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
                </select>
              </div>
              {freqResult && (
                <>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={freqResult.rows} dataKey="frequency" nameKey="category" cx="50%" cy="50%" outerRadius={75} label={(e) => `${e.name}: ${e.value}`}>
                          {freqResult.rows.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr>
                          <th className="ka-th">Category</th>
                          <th className="ka-th text-right">Freq</th>
                          <th className="ka-th text-right">%</th>
                          <th className="ka-th text-right">Valid %</th>
                          <th className="ka-th text-right">Cum %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {freqResult.rows.map((row) => (
                          <tr key={row.category}>
                            <td className="ka-td font-medium">{row.category}</td>
                            <td className="ka-td font-mono text-right">{row.frequency}</td>
                            <td className="ka-td font-mono text-right">{row.percentage}%</td>
                            <td className="ka-td font-mono text-right">{row.validPercentage}%</td>
                            <td className="ka-td font-mono text-right">{row.cumulativePercentage}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* COMPARATIVE */}
      {tab === 'comparative' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500">Compare</span>
              <select className="ka-select py-1 text-xs w-48" value={activeCompMetric} onChange={(e) => setCompMetric(e.target.value)}>
                {numericVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
              </select>
              <span className="font-semibold text-slate-500">by</span>
              <select className="ka-select py-1 text-xs w-48" value={compGroupBy} onChange={(e) => setCompGroupBy(e.target.value)}>
                <option value="__block">Development Block</option>
                <option value="__village">Village</option>
                {categoricalVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
              </select>
            </div>
            <button
              type="button"
              className="ka-btn-secondary text-xs py-1"
              onClick={() => exportStatsCsv(['Group', 'N', 'Mean', 'Median', 'SD', 'Min', 'Max', 'Sum'], comparativeData.map((d) => [d.group, d.n, d.mean, d.median, d.sd, d.min, d.max, d.sum]), `Comparative_${activeCompMetric}`)}
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparativeData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="group" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="mean" name="Mean" fill="#0f5c52" radius={[4, 4, 0, 0]} />
                <Bar dataKey="median" name="Median" fill="#d9a441" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="ka-th">Group</th>
                  <th className="ka-th text-right">N</th>
                  <th className="ka-th text-right">Mean</th>
                  <th className="ka-th text-right">Median</th>
                  <th className="ka-th text-right">SD</th>
                  <th className="ka-th text-right">Min</th>
                  <th className="ka-th text-right">Max</th>
                  <th className="ka-th text-right">Sum</th>
                </tr>
              </thead>
              <tbody>
                {comparativeData.map((d) => (
                  <tr key={d.group}>
                    <td className="ka-td font-medium">{d.group}</td>
                    <td className="ka-td font-mono text-right">{d.n}</td>
                    <td className="ka-td font-mono text-right font-semibold">{d.mean}</td>
                    <td className="ka-td font-mono text-right">{d.median}</td>
                    <td className="ka-td font-mono text-right">{d.sd}</td>
                    <td className="ka-td font-mono text-right">{d.min}</td>
                    <td className="ka-td font-mono text-right">{d.max}</td>
                    <td className="ka-td font-mono text-right">{d.sum.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CROSS-TAB & CHI-SQUARE */}
      {tab === 'crosstab' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">Row:
              <select className="ka-select py-1 text-xs w-44" value={activeCtRow} onChange={(e) => setCtRow(e.target.value)}>
                {categoricalVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">Column:
              <select className="ka-select py-1 text-xs w-44" value={activeCtCol} onChange={(e) => setCtCol(e.target.value)}>
                {categoricalVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
              </select>
            </label>
          </div>
          {crossTabRes ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className="ka-th">{activeCtRow} \ {activeCtCol}</th>
                      {crossTabRes.colLabels.map((c) => <th key={c} className="ka-th text-right">{c}</th>)}
                      <th className="ka-th text-right">Row Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crossTabRes.rowLabels.map((r, i) => (
                      <tr key={r}>
                        <td className="ka-td font-semibold">{r}</td>
                        {crossTabRes.colLabels.map((_, j) => (
                          <td key={j} className="ka-td font-mono text-right">
                            {crossTabRes.observed[i][j]} <span className="text-[10px] text-slate-400">(E={crossTabRes.expected[i][j]})</span>
                          </td>
                        ))}
                        <td className="ka-td font-mono text-right font-bold">{crossTabRes.rowTotals[i]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Pearson χ²</span><span className="font-mono font-bold text-lg">{crossTabRes.chiSquare ?? 'N/A'}</span></div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Degrees of Freedom</span><span className="font-mono font-bold text-lg">{crossTabRes.df}</span></div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">p-value</span><span className="font-mono font-bold text-lg">{formatPValue(crossTabRes.pValue)}</span></div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Cramér&apos;s V</span><span className="font-mono font-bold text-lg">{crossTabRes.cramersV ?? 'N/A'}</span></div>
              </div>
              {crossTabRes.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 border border-amber-200 dark:border-amber-800">{w}</p>
              ))}
            </>
          ) : (
            <p className="text-xs text-slate-400">Select two distinct categorical variables.</p>
          )}
        </div>
      )}

      {/* CORRELATION & REGRESSION */}
      {tab === 'correlation' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">X (Independent):
              <select className="ka-select py-1 text-xs w-44" value={activeCorrX} onChange={(e) => setCorrX(e.target.value)}>
                {numericVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">Y (Dependent):
              <select className="ka-select py-1 text-xs w-44" value={activeCorrY} onChange={(e) => setCorrY(e.target.value)}>
                {numericVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
              </select>
            </label>
            <select className="ka-select py-1 text-xs w-40" value={corrMethod} onChange={(e) => setCorrMethod(e.target.value as 'pearson' | 'spearman')}>
              <option value="pearson">Pearson r</option>
              <option value="spearman">Spearman ρ</option>
            </select>
          </div>

          {corrRes && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">n (Pairs)</span><span className="font-mono font-bold text-lg">{corrRes.n}</span></div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">{corrMethod === 'pearson' ? 'Pearson r' : 'Spearman ρ'}</span><span className="font-mono font-bold text-lg">{corrRes.r ?? 'N/A'}</span></div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">R²</span><span className="font-mono font-bold text-lg">{corrRes.rSquared ?? 'N/A'}</span></div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">p-value</span><span className="font-mono font-bold text-lg">{formatPValue(corrRes.pValue)}</span></div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Strength</span><span className="font-semibold text-xs">{corrRes.strength}</span></div>
            </div>
          )}

          {regRes && (
            <>
              <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-800 text-xs flex flex-wrap items-center justify-between gap-2">
                <span><strong>OLS Regression Equation:</strong> <code className="font-mono text-sm ml-1">{regRes.equation}</code></span>
                <span className="font-mono">R² = {regRes.rSquared} · Adj R² = {regRes.adjRSquared} · F(1, {regRes.dfResidual}) = {regRes.fStat} · p = {formatPValue(regRes.pValue)}</span>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis type="number" dataKey="x" name={activeCorrX} tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="y" name={activeCorrY} tick={{ fontSize: 11 }} />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                    <Scatter name="Observations" data={regRes.points} fill="#0f5c52" fillOpacity={0.75} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
          {corrRes?.warnings.map((w, i) => (
            <p key={i} className="text-xs text-slate-500 italic">{w}</p>
          ))}
        </div>
      )}

      {/* T-TEST & ANOVA */}
      {tab === 'hypothesis' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select className="ka-select py-1 text-xs w-48" value={hypTest} onChange={(e) => setHypTest(e.target.value as typeof hypTest)}>
              <option value="anova">One-Way ANOVA</option>
              <option value="ttest_ind">Independent T-Test (Welch)</option>
              <option value="ttest_paired">Paired T-Test</option>
            </select>
            <select className="ka-select py-1 text-xs w-44" value={hypMetricA} onChange={(e) => setHypMetricA(e.target.value)}>
              {numericVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
            </select>
            {hypTest === 'ttest_paired' ? (
              <select className="ka-select py-1 text-xs w-44" value={hypMetricB} onChange={(e) => setHypMetricB(e.target.value)}>
                {numericVars.map((v) => <option key={v} value={v}>{varLabels.get(v) || v}</option>)}
              </select>
            ) : (
              <select className="ka-select py-1 text-xs w-44" value={hypGroupVar} onChange={(e) => setHypGroupVar(e.target.value)}>
                <option value="__block">Group by Block</option>
                <option value="__village">Group by Village</option>
                {categoricalVars.map((v) => <option key={v} value={v}>Group by {v}</option>)}
              </select>
            )}
          </div>

          {hypTest === 'anova' && anovaRes && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">F-Statistic</span><span className="font-mono font-bold text-lg">{anovaRes.fStat ?? 'N/A'}</span></div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">df (Between, Within)</span><span className="font-mono font-bold text-lg">{anovaRes.dfBetween}, {anovaRes.dfWithin}</span></div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">p-value</span><span className="font-mono font-bold text-lg">{formatPValue(anovaRes.pValue)}</span></div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Effect Size (η²)</span><span className="font-mono font-bold text-lg">{anovaRes.etaSquared ?? 'N/A'}</span></div>
              </div>
              <table className="w-full text-xs">
                <thead><tr><th className="ka-th">Group</th><th className="ka-th text-right">n</th><th className="ka-th text-right">Mean</th><th className="ka-th text-right">SD</th><th className="ka-th text-right">Min–Max</th></tr></thead>
                <tbody>
                  {anovaRes.groups.map((g) => (
                    <tr key={g.group}>
                      <td className="ka-td font-medium">{g.group}</td>
                      <td className="ka-td font-mono text-right">{g.n}</td>
                      <td className="ka-td font-mono text-right font-semibold">{g.mean}</td>
                      <td className="ka-td font-mono text-right">{g.sd}</td>
                      <td className="ka-td font-mono text-right">{g.min} – {g.max}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {anovaRes.warnings.map((w, i) => <p key={i} className="text-xs text-slate-500 italic">{w}</p>)}
            </div>
          )}

          {(hypTest === 'ttest_ind' ? indTTestRes : hypTest === 'ttest_paired' ? pairedTTestRes : null) && (() => {
            const res = hypTest === 'ttest_ind' ? indTTestRes! : pairedTTestRes!;
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">t-Statistic</span><span className="font-mono font-bold text-lg">{res.tStat ?? 'N/A'}</span></div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">df</span><span className="font-mono font-bold text-lg">{res.df ?? 'N/A'}</span></div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">p-value (two-tailed)</span><span className="font-mono font-bold text-lg">{formatPValue(res.pValue)}</span></div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Cohen&apos;s d</span><span className="font-mono font-bold text-lg">{res.cohensD ?? 'N/A'}</span></div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>{res.groupALabel}</strong> (n={res.nA}, M={res.meanA}, SD={res.sdA}) vs. <strong>{res.groupBLabel}</strong> (n={res.nB}, M={res.meanB}, SD={res.sdB}) — Mean Diff = {res.meanDiff}.
                </p>
              </div>
            );
          })()}
        </div>
      )}

      {/* COMPOSITE INDEX & NORMALIZATION */}
      {tab === 'index' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold">Composite Indicator & Ranking (Village-Wise)</h3>
              <p className="text-xs text-slate-500">Min-Max Normalization (0–1, UNDP-style) or Z-Score Standardization across geographical units.</p>
            </div>
            <div className="flex gap-2">
              <select className="ka-select py-1 text-xs w-44" value={indexMethod} onChange={(e) => setIndexMethod(e.target.value as 'minmax' | 'zscore')}>
                <option value="minmax">Min-Max (0 to 1)</option>
                <option value="zscore">Z-Score Standardization</option>
              </select>
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1"
                onClick={() => exportStatsCsv(['Rank', 'Village', 'Composite_Index'], compositeRes.map((r) => [r.rank, r.unit, r.compositeIndex]), 'Composite_Index')}
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            {numericVars.slice(0, 6).map((v) => {
              const selected = activeIndicators.some((i) => i.key === v);
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    const cur = [...activeIndicators];
                    if (selected && cur.length > 1) setIndexVars(cur.filter((i) => i.key !== v));
                    else if (!selected) setIndexVars([...cur, { key: v, weight: 1, direction: 'positive' }]);
                  }}
                  className={`px-2.5 py-1 rounded-lg border ${selected ? 'bg-brand-700 text-white border-brand-700' : 'border-slate-300 dark:border-slate-700'}`}
                >
                  {selected ? '✓ ' : ''}{v}
                </button>
              );
            })}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="ka-th w-16">Rank</th>
                  <th className="ka-th">Village</th>
                  {activeIndicators.map((ind) => <th key={ind.key} className="ka-th text-right">Norm: {ind.key}</th>)}
                  <th className="ka-th text-right">Composite Index</th>
                </tr>
              </thead>
              <tbody>
                {compositeRes.map((row) => (
                  <tr key={row.unit}>
                    <td className="ka-td font-mono font-bold text-brand-700">#{row.rank}</td>
                    <td className="ka-td font-semibold">{row.unit}</td>
                    {activeIndicators.map((ind) => (
                      <td key={ind.key} className="ka-td font-mono text-right">{row.normalizedValues[ind.key] ?? '—'}</td>
                    ))}
                    <td className="ka-td font-mono text-right font-bold">{row.compositeIndex}</td>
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
