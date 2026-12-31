import React, { useEffect, useMemo, useState } from 'react';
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
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, Award, Download, FileSpreadsheet, FileText, Info } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { QuestionDef } from '../../types';
import { getEffectiveAnswers } from '../../lib/dataQuality';
import { formatLabel } from '../../lib/logic';
import { downloadWordReport } from '../../lib/wordExport';
import { AnalysisNoteCard } from '../ui/AnalysisNoteCard';
import {
  buildComparativeNote,
  buildCompositeIndexNote,
  buildCorrelationRegressionNote,
  buildCrossTabNote,
  buildDescriptiveNote,
  buildFrequencyNote,
  buildHypothesisTestNote,
  buildMatrixNote,
  buildMultiSelectNote,
  buildOverviewNote,
  buildRankingNote,
  buildWeiNote,
} from '../../lib/analysisNotes';
import {
  computeCompositeIndex,
  computeCorrelation,
  computeCrossTab,
  computeDescriptive,
  computeFrequency,
  computeHistogram,
  computeIndependentTTest,
  computeLinearRegression,
  computeMatrixAnalysis,
  computeMultipleResponse,
  computeOneWayAnova,
  computePairedTTest,
  computeRankingAnalysis,
  computeSitapurEmpowermentScores,
  extractNumericValues,
  formatPValue,
  hasSitapurEmpowermentVars,
  round,
} from '../../lib/statistics';
import { sanitizeCsvCell } from '../../lib/security';
import { triggerFileDownload } from '../../lib/excelExport';
import { EmptyState, NoProjectBanner, PageHeader } from '../ui/Common';

type StatTab =
  | 'overview'
  | 'descriptive'
  | 'special'
  | 'comparative'
  | 'crosstab'
  | 'correlation'
  | 'hypothesis'
  | 'index';

const PALETTE = ['#0f5c52', '#d9a441', '#0284c7', '#059669', '#dc2626', '#64748b', '#0f766e', '#b45309'];

const NUMERIC_TYPES = new Set([
  'integer',
  'decimal',
  'currency',
  'percentage',
  'calculated',
  'rating_scale',
  'linear_scale',
]);
const CATEGORICAL_TYPES = new Set(['single_choice', 'dropdown', 'yes_no']);

export const StatsView: React.FC = () => {
  const { activeProject, settings, setNav, notify } = useApp();
  const [tab, setTab] = useState<StatTab>('overview');
  const [selectedFormId, setSelectedFormId] = useState<string>('all');
  const [blockFilter, setBlockFilter] = useState('all');
  const [excludeDrafts, setExcludeDrafts] = useState(true);
  const [missingStrategy, setMissingStrategy] = useState<'exclude' | 'zero'>('exclude');
  const [chartTitle, setChartTitle] = useState('');
  const [wordBusy, setWordBusy] = useState(false);

  // Variable selectors
  const [descVar, setDescVar] = useState('');
  const [freqVar, setFreqVar] = useState('');
  const [compGroupBy, setCompGroupBy] = useState('');
  const [compMetric, setCompMetric] = useState('');
  const [ctRow, setCtRow] = useState('');
  const [ctCol, setCtCol] = useState('');
  const [corrX, setCorrX] = useState('');
  const [corrY, setCorrY] = useState('');
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>('pearson');
  const [hypTest, setHypTest] = useState<'ttest_ind' | 'ttest_paired' | 'anova'>('anova');
  const [hypGroupVar, setHypGroupVar] = useState('');
  const [hypMetricA, setHypMetricA] = useState('');
  const [hypMetricB, setHypMetricB] = useState('');
  const [indexVars, setIndexVars] = useState<Array<{ key: string; weight: number; direction: 'positive' | 'negative' }>>([]);
  const [indexMethod, setIndexMethod] = useState<'minmax' | 'zscore'>('minmax');
  const [indexGroupBy, setIndexGroupBy] = useState('');
  const [weiGroupBy, setWeiGroupBy] = useState('');

  const rawResponses =
    useLiveQuery(
      () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];

  const projectForms =
    useLiveQuery(
      () => (activeProject ? db.questionnaires.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];

  const versions =
    useLiveQuery(
      () => (activeProject ? db.questionnaireVersions.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];

  // Default questionnaire selector to project's active form (when it has responses) or 'all'
  useEffect(() => {
    if (!activeProject) return;
    if (selectedFormId !== 'all' && projectForms.some((f) => f.id === selectedFormId)) return;
    const activeId = activeProject.activeQuestionnaireId;
    if (activeId && rawResponses.some((r) => r.questionnaireId === activeId)) {
      setSelectedFormId(activeId);
    } else if (rawResponses.length > 0) {
      setSelectedFormId(rawResponses[0].questionnaireId);
    } else if (activeId) {
      setSelectedFormId(activeId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, projectForms.length, rawResponses.length]);

  const formScopedResponses = useMemo(() => {
    if (selectedFormId === 'all') return rawResponses;
    return rawResponses.filter((r) => r.questionnaireId === selectedFormId);
  }, [rawResponses, selectedFormId]);

  const draftCount = useMemo(
    () => formScopedResponses.filter((r) => r.status === 'draft').length,
    [formScopedResponses]
  );

  // If ALL records are drafts, automatically include drafts so analytics aren't blank unexpectedly!
  const effectiveExcludeDrafts = excludeDrafts && formScopedResponses.some((r) => r.status !== 'draft');

  const blocks = useMemo(
    () => Array.from(new Set(formScopedResponses.map((r) => r.geoPath?.block?.name).filter(Boolean) as string[])).sort(),
    [formScopedResponses]
  );
  const villages = useMemo(
    () => Array.from(new Set(formScopedResponses.map((r) => r.geoPath?.village?.name).filter(Boolean) as string[])).sort(),
    [formScopedResponses]
  );

  const filteredResponses = useMemo(
    () =>
      formScopedResponses
        .filter((r) => (effectiveExcludeDrafts ? r.status !== 'draft' : true))
        .filter((r) => (blockFilter === 'all' ? true : r.geoPath?.block?.name === blockFilter)),
    [formScopedResponses, effectiveExcludeDrafts, blockFilter]
  );

  const effectiveAnswersList = useMemo(
    () => filteredResponses.map((r) => getEffectiveAnswers(r)),
    [filteredResponses]
  );

  // Pick exact schema matching the selected questionnaire (plus merge any older version vars & observed numeric keys)
  const schema = useMemo(() => {
    const qMap = new Map<string, QuestionDef>();
    const scopedVersions =
      selectedFormId === 'all'
        ? versions
        : versions.filter((v) => v.questionnaireId === selectedFormId);
    const sortedVersions = [...(scopedVersions.length > 0 ? scopedVersions : versions)].sort(
      (a, b) => a.versionNumber - b.versionNumber
    );
    for (const v of sortedVersions) {
      for (const q of v.questions) {
        if (!q.variableName || q.type === 'section_heading' || q.type === 'info_text') continue;
        qMap.set(q.variableName, q);
      }
    }

    const nums: string[] = [];
    const cats: string[] = [];
    const multiQs: QuestionDef[] = [];
    const rankingQs: QuestionDef[] = [];
    const matrixQs: QuestionDef[] = [];
    const labels = new Map<string, string>();
    const optionLabelMaps = new Map<string, Map<string, string>>();

    for (const q of qMap.values()) {
      const displayLabel = formatLabel(q.label, q.labelHi, settings.language) + (q.unit ? ` (${q.unit})` : '');
      labels.set(q.variableName, displayLabel);

      if (q.options?.length) {
        const m = new Map<string, string>();
        for (const o of q.options) {
          m.set(String(o.code).trim(), formatLabel(o.label, o.labelHi, settings.language));
        }
        optionLabelMaps.set(q.variableName, m);
      }

      if (NUMERIC_TYPES.has(q.type)) nums.push(q.variableName);
      else if (CATEGORICAL_TYPES.has(q.type)) {
        cats.push(q.variableName);
        if (q.type === 'yes_no' && !optionLabelMaps.has(q.variableName)) {
          optionLabelMaps.set(
            q.variableName,
            new Map([
              ['Yes', formatLabel('Yes', 'हाँ', settings.language)],
              ['No', formatLabel('No', 'नहीं', settings.language)],
            ])
          );
        }
      } else if (q.type === 'multiple_choice') multiQs.push(q);
      else if (q.type === 'ranking') rankingQs.push(q);
      else if (q.type === 'matrix') matrixQs.push(q);
    }

    // Fallback: discover any numeric keys directly in observed answers not declared in schema
    const seenKeys = new Set([...nums, ...cats, ...multiQs.map((q) => q.variableName), ...rankingQs.map((q) => q.variableName), ...matrixQs.map((q) => q.variableName)]);
    for (const row of effectiveAnswersList) {
      for (const [k, v] of Object.entries(row)) {
        if (seenKeys.has(k) || k.endsWith('__other') || k === 'livestock_counting_method') continue;
        if (typeof v === 'number' && Number.isFinite(v)) {
          nums.push(k);
          labels.set(k, k.replace(/_/g, ' '));
          seenKeys.add(k);
        }
      }
    }

    return {
      allVars: Array.from(qMap.keys()),
      numericVars: nums,
      categoricalVars: cats,
      multiQs,
      rankingQs,
      matrixQs,
      varLabels: labels,
      optionLabelMaps,
    };
  }, [versions, selectedFormId, settings.language, effectiveAnswersList]);

  const { numericVars, categoricalVars, multiQs, rankingQs, matrixQs, varLabels, optionLabelMaps, allVars } = schema;

  const resolveOption = (varName: string, rawVal: unknown): string => {
    if (rawVal === null || rawVal === undefined || rawVal === '') return 'Missing';
    const key = String(rawVal).trim();
    return optionLabelMaps.get(varName)?.get(key) || key;
  };

  const getGroupValue = (idx: number, key: string): string => {
    const r = filteredResponses[idx];
    if (key === '__block') return r.geoPath?.block?.name || 'Unassigned';
    if (key === '__village') return r.geoPath?.village?.name || 'Unassigned';
    if (key === '__respondent') return `${r.respondentId} (${r.surveyId})`;
    return resolveOption(key, effectiveAnswersList[idx]?.[key]);
  };

  const hasWei = useMemo(() => hasSitapurEmpowermentVars(allVars), [allVars]);

  // Smart default selections (works whether or not Block/Village exist!)
  const defaultGeoGroup = blocks.length > 0 ? '__block' : villages.length > 0 ? '__village' : categoricalVars[0] || '__respondent';
  const activeDescVar = numericVars.includes(descVar) ? descVar : numericVars[0] || '';
  const activeFreqVar = categoricalVars.includes(freqVar) ? freqVar : categoricalVars[0] || '';
  const activeCompMetric = numericVars.includes(compMetric) ? compMetric : numericVars[0] || '';
  const activeCompGroupBy = compGroupBy || defaultGeoGroup;
  const activeCtRow = categoricalVars.includes(ctRow) ? ctRow : categoricalVars[0] || '';
  const activeCtCol = categoricalVars.includes(ctCol) ? ctCol : categoricalVars[1] || categoricalVars[0] || '';
  const activeCorrX = numericVars.includes(corrX) ? corrX : numericVars[0] || '';
  const activeCorrY = numericVars.includes(corrY) ? corrY : numericVars[1] || numericVars[0] || '';
  const activeHypMetricA = numericVars.includes(hypMetricA) ? hypMetricA : numericVars[0] || '';
  const activeHypMetricB = numericVars.includes(hypMetricB) ? hypMetricB : numericVars[1] || numericVars[0] || '';
  const activeHypGroupVar = hypGroupVar || defaultGeoGroup;
  const activeIndexGroupBy = indexGroupBy || (villages.length >= 2 ? '__village' : blocks.length >= 2 ? '__block' : '__respondent');
  const activeWeiGroupBy = weiGroupBy || categoricalVars.find((v) => ['education_level', 'age_group', 'family_type', 'land_availability', 'shg_or_dairy_member'].includes(v)) || defaultGeoGroup;

  // Derived analyses
  const descResult = useMemo(
    () => (activeDescVar ? computeDescriptive(effectiveAnswersList.map((a) => a[activeDescVar]), missingStrategy) : null),
    [activeDescVar, effectiveAnswersList, missingStrategy]
  );

  const descHistogram = useMemo(
    () =>
      activeDescVar
        ? computeHistogram(extractNumericValues(effectiveAnswersList.map((a) => a[activeDescVar]), missingStrategy).values)
        : [],
    [activeDescVar, effectiveAnswersList, missingStrategy]
  );

  const freqResult = useMemo(() => {
    if (!activeFreqVar) return null;
    const raw = effectiveAnswersList.map((a) => a[activeFreqVar]);
    const res = computeFrequency(raw);
    return {
      ...res,
      rows: res.rows.map((row) => ({ ...row, label: resolveOption(activeFreqVar, row.category) })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFreqVar, effectiveAnswersList, optionLabelMaps]);

  // Overview numeric summary table (ALL numeric vars incl. currency & percentage)
  const numericSummaryRows = useMemo(() => {
    return numericVars.map((v) => {
      const st = computeDescriptive(effectiveAnswersList.map((a) => a[v]), missingStrategy);
      return { key: v, label: varLabels.get(v) || v, stats: st };
    });
  }, [numericVars, effectiveAnswersList, missingStrategy, varLabels]);

  // Special question analyses (Multiple Choice, Ranking, Matrix)
  const multiResults = useMemo(
    () =>
      multiQs.map((q) => ({
        question: q,
        label: formatLabel(q.label, q.labelHi, settings.language),
        result: computeMultipleResponse(
          effectiveAnswersList.map((a) => a[q.variableName]),
          (q.options || []).map((o) => ({ code: o.code, label: formatLabel(o.label, o.labelHi, settings.language) }))
        ),
      })),
    [multiQs, effectiveAnswersList, settings.language]
  );

  const rankingResults = useMemo(
    () =>
      rankingQs.map((q) => ({
        question: q,
        label: formatLabel(q.label, q.labelHi, settings.language),
        result: computeRankingAnalysis(
          effectiveAnswersList.map((a) => a[q.variableName]),
          (q.options || []).map((o) => ({ code: o.code, label: formatLabel(o.label, o.labelHi, settings.language) }))
        ),
      })),
    [rankingQs, effectiveAnswersList, settings.language]
  );

  const matrixResults = useMemo(
    () =>
      matrixQs.map((q) => ({
        question: q,
        label: formatLabel(q.label, q.labelHi, settings.language),
        result: computeMatrixAnalysis(
          effectiveAnswersList.map((a) => a[q.variableName]),
          (q.matrixRows || []).map((r) => ({ code: r.code, label: formatLabel(r.label, r.labelHi, settings.language) })),
          (q.matrixCols || []).map((c) => ({ code: c.code, label: formatLabel(c.label, c.labelHi, settings.language) }))
        ),
      })),
    [matrixQs, effectiveAnswersList, settings.language]
  );

  // Comparative group summary
  const comparativeData = useMemo(() => {
    if (!activeCompMetric) return [];
    const groups = new Map<string, number[]>();
    filteredResponses.forEach((_, idx) => {
      const g = getGroupValue(idx, activeCompGroupBy);
      const val = effectiveAnswersList[idx][activeCompMetric];
      const n = Number(val);
      if (val !== null && val !== undefined && val !== '' && Number.isFinite(n)) {
        const list = groups.get(g) || [];
        list.push(n);
        groups.set(g, list);
      }
    });
    return Array.from(groups.entries())
      .map(([group, vals]) => {
        const st = computeDescriptive(vals, 'exclude')!;
        return { group, n: st.n, mean: st.mean, median: st.median, sd: st.sdSample, min: st.min, max: st.max, sum: st.sum };
      })
      .sort((a, b) => b.mean - a.mean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompMetric, activeCompGroupBy, filteredResponses, effectiveAnswersList, optionLabelMaps]);

  // Cross-tab with human-readable labels
  const crossTabRes = useMemo(() => {
    if (!activeCtRow || !activeCtCol || activeCtRow === activeCtCol) return null;
    const rowsLabeled = effectiveAnswersList.map((a) => {
      const v = a[activeCtRow];
      return v === null || v === undefined || v === '' ? '' : resolveOption(activeCtRow, v);
    });
    const colsLabeled = effectiveAnswersList.map((a) => {
      const v = a[activeCtCol];
      return v === null || v === undefined || v === '' ? '' : resolveOption(activeCtCol, v);
    });
    return computeCrossTab(rowsLabeled, colsLabeled);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCtRow, activeCtCol, effectiveAnswersList, optionLabelMaps]);

  const corrRes = useMemo(
    () =>
      activeCorrX && activeCorrY
        ? computeCorrelation(
            effectiveAnswersList.map((a) => a[activeCorrX]),
            effectiveAnswersList.map((a) => a[activeCorrY]),
            corrMethod
          )
        : null,
    [activeCorrX, activeCorrY, corrMethod, effectiveAnswersList]
  );

  const regRes = useMemo(
    () =>
      activeCorrX && activeCorrY && activeCorrX !== activeCorrY
        ? computeLinearRegression(
            effectiveAnswersList.map((a) => a[activeCorrX]),
            effectiveAnswersList.map((a) => a[activeCorrY])
          )
        : null,
    [activeCorrX, activeCorrY, effectiveAnswersList]
  );

  // Scatter + OLS trendline points
  const scatterTrendData = useMemo(() => {
    if (!regRes || regRes.points.length === 0) return { obs: [], line: [] };
    const xs = regRes.points.map((p) => p.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    return {
      obs: regRes.points,
      line: [
        { x: minX, yLine: round(regRes.intercept + regRes.slope * minX, 3) },
        { x: maxX, yLine: round(regRes.intercept + regRes.slope * maxX, 3) },
      ],
    };
  }, [regRes]);

  // Hypothesis testing
  const { anovaRes, indTTestRes, pairedTTestRes } = useMemo(() => {
    const groupBuckets = new Map<string, number[]>();
    if (hypTest !== 'ttest_paired' && activeHypMetricA) {
      filteredResponses.forEach((_, idx) => {
        const g = getGroupValue(idx, activeHypGroupVar);
        const raw = effectiveAnswersList[idx][activeHypMetricA];
        const n = Number(raw);
        if (raw !== null && raw !== undefined && raw !== '' && Number.isFinite(n)) {
          const list = groupBuckets.get(g) || [];
          list.push(n);
          groupBuckets.set(g, list);
        }
      });
    }
    const anova = hypTest === 'anova' ? computeOneWayAnova(groupBuckets) : null;
    const indEntries = Array.from(groupBuckets.entries()).filter(([, vals]) => vals.length >= 2);
    const indT =
      hypTest === 'ttest_ind' && indEntries.length >= 2
        ? computeIndependentTTest(indEntries[0][1], indEntries[1][1], indEntries[0][0], indEntries[1][0])
        : null;
    const pairedT =
      hypTest === 'ttest_paired' && activeHypMetricA && activeHypMetricB
        ? computePairedTTest(
            effectiveAnswersList.map((a) => a[activeHypMetricA]),
            effectiveAnswersList.map((a) => a[activeHypMetricB]),
            varLabels.get(activeHypMetricA) || activeHypMetricA,
            varLabels.get(activeHypMetricB) || activeHypMetricB
          )
        : null;
    return { anovaRes: anova, indTTestRes: indT, pairedTTestRes: pairedT };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hypTest, activeHypMetricA, activeHypMetricB, activeHypGroupVar, filteredResponses, effectiveAnswersList, varLabels, optionLabelMaps]);

  // Sitapur Women Empowerment Index (0–100)
  const weiRes = useMemo(
    () => (hasWei ? computeSitapurEmpowermentScores(effectiveAnswersList) : null),
    [hasWei, effectiveAnswersList]
  );

  const weiSubgroups = useMemo(() => {
    if (!weiRes) return [];
    const buckets = new Map<string, number[]>();
    weiRes.scoresByIndex.forEach((sc, idx) => {
      if (!sc) return;
      const g = getGroupValue(idx, activeWeiGroupBy);
      const list = buckets.get(g) || [];
      list.push(sc.score);
      buckets.set(g, list);
    });
    return Array.from(buckets.entries())
      .map(([group, vals]) => {
        const st = computeDescriptive(vals, 'exclude')!;
        return { group, n: st.n, mean: st.mean, median: st.median, sd: st.sdSample };
      })
      .sort((a, b) => b.mean - a.mean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weiRes, activeWeiGroupBy, filteredResponses, effectiveAnswersList, optionLabelMaps]);

  // Custom Composite Index Builder
  const activeIndicators = useMemo(
    () =>
      indexVars.length > 0
        ? indexVars.filter((i) => numericVars.includes(i.key))
        : numericVars.slice(0, 4).map((k) => ({ key: k, weight: 1, direction: 'positive' as const })),
    [indexVars, numericVars]
  );

  const compositeRes = useMemo(() => {
    if (activeIndicators.length === 0) return [];
    if (activeIndexGroupBy === '__respondent') {
      const unitRows = filteredResponses.map((_, idx) => {
        const values: Record<string, number | null> = {};
        for (const ind of activeIndicators) {
          const raw = effectiveAnswersList[idx][ind.key];
          const n = Number(raw);
          values[ind.key] = raw !== null && raw !== undefined && raw !== '' && Number.isFinite(n) ? n : null;
        }
        return { unit: getGroupValue(idx, '__respondent'), values };
      });
      return computeCompositeIndex(unitRows, activeIndicators, indexMethod);
    }
    const groups = new Map<string, Array<Record<string, unknown>>>();
    filteredResponses.forEach((_, idx) => {
      const g = getGroupValue(idx, activeIndexGroupBy);
      const list = groups.get(g) || [];
      list.push(effectiveAnswersList[idx]);
      groups.set(g, list);
    });
    const unitMeans = Array.from(groups.entries()).map(([unit, rows]) => {
      const values: Record<string, number | null> = {};
      for (const ind of activeIndicators) {
        const { values: nums } = extractNumericValues(rows.map((x) => x[ind.key]), 'exclude');
        values[ind.key] = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      }
      return { unit, values };
    });
    return computeCompositeIndex(unitMeans, activeIndicators, indexMethod);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndicators, activeIndexGroupBy, filteredResponses, effectiveAnswersList, indexMethod, optionLabelMaps]);

  if (!activeProject) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;
  if (rawResponses.length === 0) {
    return (
      <EmptyState
        icon={<AlertCircle className="w-6 h-6" />}
        title="No Data Available for Analysis"
        description="Collect survey responses or load the synthetic test project to perform descriptive, comparative, multi-select, ranking, matrix, empowerment, and inferential statistical analysis."
        action={
          <button type="button" className="ka-btn-primary" onClick={() => setNav('collect')}>
            Go to Field Collection
          </button>
        }
      />
    );
  }

  const exportStatsCsv = (headers: string[], rows: Array<Array<string | number | null>>, name: string) => {
    const csv =
      '\uFEFF' +
      [headers.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.map(sanitizeCsvCell).join(','))].join('\r\n');
    triggerFileDownload(csv, `${activeProject.code}_${name}.csv`, 'text/csv;charset=utf-8');
    notify(`Exported ${name}.csv`, 'success');
  };

  const exportFullOverviewCsv = () => {
    const out: Array<Array<string | number | null>> = [];
    out.push(['--- NUMERIC VARIABLES SUMMARY ---', '', '', '', '', '', '', '', '']);
    out.push(['Variable', 'Valid N', 'Missing', 'Mean', 'Median', 'SD', 'Min', 'Max', 'Sum']);
    for (const r of numericSummaryRows) {
      if (!r.stats) {
        out.push([r.label, 0, filteredResponses.length, '', '', '', '', '', '']);
        continue;
      }
      out.push([r.label, r.stats.n, r.stats.missing, r.stats.mean, r.stats.median, r.stats.sdSample, r.stats.min, r.stats.max, r.stats.sum]);
    }
    out.push(['', '', '', '', '', '', '', '', '']);
    out.push(['--- CATEGORICAL FREQUENCY ---', '', '', '', '']);
    out.push(['Variable', 'Option', 'Count', '% of Total', 'Valid %']);
    for (const v of categoricalVars) {
      const f = computeFrequency(effectiveAnswersList.map((a) => a[v]));
      for (const row of f.rows) {
        out.push([varLabels.get(v) || v, resolveOption(v, row.category), row.frequency, row.percentage, row.validPercentage]);
      }
    }
    for (const mr of multiResults) {
      out.push(['', '', '', '', '']);
      out.push([`--- MULTI-SELECT: ${mr.label} ---`, `Valid n=${mr.result.validRespondents}`, '', '', '']);
      out.push(['Option', 'Count', '% of Respondents', '% of Total Selections', '']);
      for (const row of mr.result.rows) {
        out.push([row.label, row.count, row.pctOfRespondents, row.pctOfResponses, '']);
      }
    }
    for (const rk of rankingResults) {
      out.push(['', '', '', '', '']);
      out.push([`--- RANKING: ${rk.label} ---`, `Valid n=${rk.result.validCount}`, '', '', '']);
      out.push(['Item', 'Overall Rank', 'Mean Rank', 'Borda Score', '% of Max']);
      for (const row of rk.result.rows) {
        out.push([row.label, row.overallRank, row.meanRank ?? '', row.bordaScore, row.pctOfMaxScore]);
      }
    }
    for (const mx of matrixResults) {
      out.push(['', '', '', '', '']);
      out.push([`--- MATRIX: ${mx.label} ---`, `Valid n=${mx.result.validRecords}`, ...mx.result.cols.map((c) => `${c.label} (n / %)`)]);
      for (const row of mx.result.rows) {
        out.push([row.rowLabel, row.totalResponses, ...mx.result.cols.map((c) => `${row.counts[c.code]} (${row.percentages[c.code]}%)`)]);
      }
    }
    if (weiRes && weiRes.stats) {
      out.push(['', '', '', '', '']);
      out.push(['--- SITAPUR WOMEN EMPOWERMENT INDEX (0-100) ---', `Scored n=${weiRes.scoredCount}`, `Mean=${weiRes.stats.mean}`, `Median=${weiRes.stats.median}`, `SD=${weiRes.stats.sdSample}`]);
      for (const lv of weiRes.levels) {
        out.push([lv.level, lv.count, `${lv.pct}%`, '', '']);
      }
    }
    const csv = '\uFEFF' + out.map((r) => r.map(sanitizeCsvCell).join(',')).join('\r\n');
    triggerFileDownload(csv, `${activeProject.code}_Full_Analysis_Report.csv`, 'text/csv;charset=utf-8');
    notify('Exported complete analysis report CSV!', 'success');
  };

  const exportFullWordReport = async () => {
    if (filteredResponses.length === 0) {
      notify('No records available to export.', 'warning');
      return;
    }
    setWordBusy(true);
    try {
      const geoUnits = await db.geoUnits.where('projectId').equals(activeProject.id).toArray();
      const scopedVersions =
        selectedFormId === 'all'
          ? versions
          : versions.filter((v) => v.questionnaireId === selectedFormId);
      const summary = await downloadWordReport({
        project: activeProject,
        responses: filteredResponses,
        geoUnits,
        versions: scopedVersions.length > 0 ? scopedVersions : versions,
        language: settings.language,
        anonymize: false,
        includeFlowCharts: true,
        includeCharts: true,
        includeCodebook: true,
        includeRawDataAppendix: false,
      });
      notify(
        `Downloaded ${summary.fileName} (${summary.flowchartCount} flow chart(s), ${summary.chartCount} chart(s)).`,
        'success'
      );
    } catch (err) {
      notify(`Word export failed: ${(err as Error).message}`, 'error');
    } finally {
      setWordBusy(false);
    }
  };

  const specialCount = multiQs.length + rankingQs.length + matrixQs.length;

  return (
    <div>
      <PageHeader
        title="Statistical Analysis Workspace"
        subtitle="Exact, offline, locally executed analysis for EVERY question type: Continuous (incl. ₹ Currency & %), Single Choice, Multiple Choice, Ranking, Matrix, Hypothesis Tests, and Women Empowerment Index."
        badge={`n = ${filteredResponses.length} analyzed`}
        actions={
          <>
            <button
              type="button"
              disabled={wordBusy || filteredResponses.length === 0}
              className="ka-btn-primary text-xs bg-blue-700 hover:bg-blue-800 border-blue-700"
              onClick={exportFullWordReport}
            >
              <FileText className="w-3.5 h-3.5" /> {wordBusy ? 'Building Word…' : 'Word Report (.docx)'}
            </button>
            <button type="button" className="ka-btn-secondary text-xs" onClick={() => setNav('export')}>
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel Export
            </button>
            <button type="button" className="ka-btn-secondary text-xs" onClick={exportFullOverviewCsv}>
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </>
        }
      />

      {/* Global Analysis Controls */}
      <div className="ka-card p-3.5 mb-4 flex flex-wrap items-center gap-3 text-xs">
        {projectForms.length > 1 && (
          <label className="inline-flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Questionnaire:</span>
            <select
              className="ka-select py-1 text-xs w-52"
              value={selectedFormId}
              onChange={(e) => {
                setSelectedFormId(e.target.value);
                setDescVar('');
                setFreqVar('');
                setCompMetric('');
                setCompGroupBy('');
                setCtRow('');
                setCtCol('');
                setCorrX('');
                setCorrY('');
                setHypMetricA('');
                setHypMetricB('');
                setHypGroupVar('');
                setIndexVars([]);
              }}
            >
              <option value="all">All Project Forms ({rawResponses.length})</option>
              {projectForms.map((f) => {
                const cnt = rawResponses.filter((r) => r.questionnaireId === f.id).length;
                return (
                  <option key={f.id} value={f.id}>
                    {f.title.slice(0, 34)} ({cnt})
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {blocks.length > 0 && (
          <label className="inline-flex items-center gap-1.5">
            <span className="font-semibold text-slate-500">Block Filter:</span>
            <select className="ka-select py-1 text-xs w-36" value={blockFilter} onChange={(e) => setBlockFilter(e.target.value)}>
              <option value="all">All Blocks</option>
              {blocks.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="inline-flex items-center gap-1.5">
          <span className="font-semibold text-slate-500">Missing Values:</span>
          <select
            className="ka-select py-1 text-xs w-44"
            value={missingStrategy}
            onChange={(e) => setMissingStrategy(e.target.value as 'exclude' | 'zero')}
          >
            <option value="exclude">Exclude Pairwise (Recommended)</option>
            <option value="zero">Impute as Zero (Caution)</option>
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={effectiveExcludeDrafts}
            disabled={draftCount === formScopedResponses.length && draftCount > 0}
            onChange={(e) => setExcludeDrafts(e.target.checked)}
          />
          <span>Exclude Drafts ({draftCount})</span>
        </label>
        <input
          className="ka-input py-1 text-xs w-48 ml-auto"
          placeholder="Custom chart title…"
          value={chartTitle}
          onChange={(e) => setChartTitle(e.target.value)}
        />
      </div>

      {/* Clear Draft Hint */}
      {draftCount > 0 && effectiveExcludeDrafts && (
        <div className="mb-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0" />
            <span>
              <strong>{draftCount}</strong> draft record(s) are excluded from analysis so only submitted/approved data is shown.
            </span>
          </span>
          <button type="button" className="font-semibold underline" onClick={() => setExcludeDrafts(false)}>
            Include Drafts Too
          </button>
        </div>
      )}
      {draftCount > 0 && draftCount === formScopedResponses.length && (
        <div className="mb-4 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 px-4 py-2.5 text-xs text-sky-800 dark:text-sky-200 inline-flex items-center gap-2 w-full">
          <Info className="w-4 h-4 shrink-0" />
          <span>All {draftCount} saved records are currently drafts — showing them automatically so you can review live statistics.</span>
        </div>
      )}

      {/* Analysis Tabs */}
      <div className="flex flex-wrap gap-1.5 mb-5">
        {([
          ['overview', 'Overview Report / पूरी रिपोर्ट'],
          ['descriptive', 'Descriptive & Frequency'],
          ...(specialCount > 0 ? [['special', `Multi / Ranking / Matrix (${specialCount})`]] : []),
          ['comparative', 'Comparative'],
          ['crosstab', 'Cross-Tab & Chi-Square'],
          ['correlation', 'Correlation & Regression'],
          ['hypothesis', 'T-Test & ANOVA'],
          ['index', hasWei ? 'Empowerment & Index' : 'Composite Index'],
        ] as Array<[StatTab, string]>).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              tab === k
                ? 'bg-brand-700 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: FULL AUTO OVERVIEW REPORT */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Analyzed Records', filteredResponses.length],
              ['Numeric Variables', numericVars.length],
              ['Choice / Yes-No', categoricalVars.length],
              ['Multi / Rank / Matrix', specialCount],
            ].map(([k, v]) => (
              <div key={String(k)} className="ka-card p-4">
                <span className="text-[11px] text-slate-500 block">{k}</span>
                <span className="text-2xl font-bold font-mono text-brand-700 dark:text-brand-400">{v}</span>
              </div>
            ))}
          </div>

          {/* Highlight Women Empowerment Index summary when Sitapur form is active */}
          {weiRes && weiRes.stats && (
            <div className="ka-card p-5 border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Women Empowerment Index (WEI, 0–100) / महिला सशक्तिकरण सूचकांक
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Scored n = {weiRes.scoredCount} respondent(s)
                      {weiRes.excludedInsufficient > 0 ? ` (${weiRes.excludedInsufficient} skipped — <3 indicators answered)` : ''}
                    </p>
                  </div>
                </div>
                <button type="button" className="ka-btn-secondary text-xs py-1" onClick={() => setTab('index')}>
                  Open Detailed Index →
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900"><span className="text-slate-400 block">Mean WEI</span><span className="font-mono font-bold text-lg text-emerald-700">{weiRes.stats.mean}</span></div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900"><span className="text-slate-400 block">Median / SD</span><span className="font-mono font-bold">{weiRes.stats.median} / {weiRes.stats.sdSample}</span></div>
                {weiRes.levels.map((lv) => (
                  <div key={lv.level} className="p-2.5 rounded-lg bg-white dark:bg-slate-900">
                    <span className="text-slate-400 block">{lv.level}</span>
                    <span className="font-mono font-bold">{lv.count} ({lv.pct}%)</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Continuous Variables Table */}
          {numericSummaryRows.length > 0 && (
            <div className="ka-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">Continuous & Numeric Variables Summary (incl. ₹ Currency & %)</h3>
                <button
                  type="button"
                  className="ka-btn-secondary text-xs py-1"
                  onClick={() =>
                    exportStatsCsv(
                      ['Variable', 'Valid_N', 'Missing', 'Mean', 'Median', 'SD', 'Min', 'Max', 'Sum'],
                      numericSummaryRows.map((r) => [
                        r.label,
                        r.stats?.n ?? 0,
                        r.stats?.missing ?? filteredResponses.length,
                        r.stats?.mean ?? '',
                        r.stats?.median ?? '',
                        r.stats?.sdSample ?? '',
                        r.stats?.min ?? '',
                        r.stats?.max ?? '',
                        r.stats?.sum ?? '',
                      ]),
                      'Numeric_Summary'
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className="ka-th">Variable</th>
                      <th className="ka-th text-right">N</th>
                      <th className="ka-th text-right">Miss</th>
                      <th className="ka-th text-right">Mean</th>
                      <th className="ka-th text-right">Median</th>
                      <th className="ka-th text-right">SD</th>
                      <th className="ka-th text-right">Min</th>
                      <th className="ka-th text-right">Max</th>
                      <th className="ka-th text-right">Total Sum</th>
                    </tr>
                  </thead>
                  <tbody>
                    {numericSummaryRows.map((r) => (
                      <tr key={r.key}>
                        <td className="ka-td font-medium">{r.label}</td>
                        <td className="ka-td font-mono text-right">{r.stats?.n ?? 0}</td>
                        <td className="ka-td font-mono text-right text-slate-400">{r.stats?.missing ?? filteredResponses.length}</td>
                        <td className="ka-td font-mono text-right font-semibold">{r.stats ? r.stats.mean : '—'}</td>
                        <td className="ka-td font-mono text-right">{r.stats ? r.stats.median : '—'}</td>
                        <td className="ka-td font-mono text-right">{r.stats ? r.stats.sdSample : '—'}</td>
                        <td className="ka-td font-mono text-right">{r.stats ? r.stats.min : '—'}</td>
                        <td className="ka-td font-mono text-right">{r.stats ? r.stats.max : '—'}</td>
                        <td className="ka-td font-mono text-right">{r.stats ? r.stats.sum.toLocaleString('en-IN') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Categorical Quick Summary Cards */}
          {categoricalVars.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {categoricalVars.map((v) => {
                const f = computeFrequency(effectiveAnswersList.map((a) => a[v]));
                return (
                  <div key={v} className="ka-card p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">{varLabels.get(v) || v}</h4>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">n={f.validCount}</span>
                    </div>
                    {f.rows.length === 0 ? (
                      <p className="text-[11px] text-slate-400">No responses recorded yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {f.rows.map((row, idx) => (
                          <div key={row.category} className="text-[11px]">
                            <div className="flex items-center justify-between gap-2 mb-0.5">
                              <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                                {resolveOption(v, row.category)}
                              </span>
                              <span className="font-mono shrink-0 text-slate-600 dark:text-slate-400">
                                {row.frequency} ({row.validPercentage}%)
                              </span>
                            </div>
                            <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${row.validPercentage}%`, backgroundColor: PALETTE[idx % PALETTE.length] }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Shortcut to Special Questions on Overview */}
          {specialCount > 0 && (
            <div className="ka-card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span>
                <strong>Special Analyses Ready:</strong> {multiQs.length} Multiple-Choice, {rankingQs.length} Ranking (Priority Score), and {matrixQs.length} Matrix question(s).
              </span>
              <button type="button" className="ka-btn-primary text-xs py-1.5" onClick={() => setTab('special')}>
                View Multi-Select, Ranking & Matrix →
              </button>
            </div>
          )}

          <AnalysisNoteCard
            note={buildOverviewNote({
              totalRecords: filteredResponses.length,
              numericCount: numericVars.length,
              categoricalCount: categoricalVars.length,
              multiCount: multiQs.length,
              rankingCount: rankingQs.length,
              matrixCount: matrixQs.length,
              draftsExcluded: effectiveExcludeDrafts,
              blockFilter,
              lang: settings.language,
            })}
          />
        </div>
      )}

      {/* TAB 2: DESCRIPTIVE & FREQUENCY */}
      {tab === 'descriptive' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Numeric descriptive */}
          <div className="ka-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Descriptive Statistics (Continuous)</h3>
              <select className="ka-select py-1 text-xs w-56" value={activeDescVar} onChange={(e) => setDescVar(e.target.value)}>
                {numericVars.map((v) => (
                  <option key={v} value={v}>
                    {varLabels.get(v) || v}
                  </option>
                ))}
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
                  Box Plot Summary — Whiskers: [{descResult.whiskerLow}, {descResult.whiskerHigh}] · Outliers: <strong>{descResult.outliers.length}</strong>
                  {descResult.outliers.length > 0 && ` (${descResult.outliers.slice(0, 5).join(', ')})`}
                </div>
                <div className="h-56">
                  <div className="text-xs font-semibold text-center mb-1">
                    {chartTitle || `Histogram & Frequency Polygon: ${varLabels.get(activeDescVar) || activeDescVar}`}
                  </div>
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
                <AnalysisNoteCard
                  note={buildDescriptiveNote({
                    variablesText: varLabels.get(activeDescVar) || activeDescVar,
                    validN: descResult.n,
                    missingCount: descResult.missing,
                    missingStrategy,
                    lang: settings.language,
                  })}
                />
              </>
            ) : (
              <p className="text-xs text-slate-400">Select a numeric variable with valid observations.</p>
            )}
          </div>

          {/* Categorical Frequency */}
          <div className="ka-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Frequency Distribution (Categorical)</h3>
              <select className="ka-select py-1 text-xs w-56" value={activeFreqVar} onChange={(e) => setFreqVar(e.target.value)}>
                {categoricalVars.map((v) => (
                  <option key={v} value={v}>
                    {varLabels.get(v) || v}
                  </option>
                ))}
              </select>
            </div>
            {freqResult && freqResult.rows.length > 0 ? (
              <>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={freqResult.rows}
                        dataKey="frequency"
                        nameKey="label"
                        cx="50%"
                        cy="48%"
                        outerRadius={62}
                        label={(e) => `${e.value}`}
                      >
                        {freqResult.rows.map((_, i) => (
                          <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className="ka-th">Option</th>
                        <th className="ka-th text-right">Freq</th>
                        <th className="ka-th text-right">%</th>
                        <th className="ka-th text-right">Valid %</th>
                        <th className="ka-th text-right">Cum %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {freqResult.rows.map((row) => (
                        <tr key={row.category}>
                          <td className="ka-td font-medium">{row.label}</td>
                          <td className="ka-td font-mono text-right">{row.frequency}</td>
                          <td className="ka-td font-mono text-right">{row.percentage}%</td>
                          <td className="ka-td font-mono text-right">{row.validPercentage}%</td>
                          <td className="ka-td font-mono text-right">{row.cumulativePercentage}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="ka-btn-secondary text-xs py-1"
                    onClick={() =>
                      exportStatsCsv(
                        ['Category', 'Frequency', 'Pct_Total', 'Valid_Pct', 'Cumulative_Pct'],
                        freqResult.rows.map((r) => [r.label, r.frequency, r.percentage, r.validPercentage, r.cumulativePercentage]),
                        `Frequency_${activeFreqVar}`
                      )
                    }
                  >
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                </div>
                <AnalysisNoteCard
                  note={buildFrequencyNote({
                    variablesText: varLabels.get(activeFreqVar) || activeFreqVar,
                    validN: freqResult.validCount,
                    missingCount: freqResult.missingCount,
                    lang: settings.language,
                  })}
                />
              </>
            ) : (
              <p className="text-xs text-slate-400">No responses recorded for this categorical variable yet.</p>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MULTI-SELECT, RANKING & MATRIX */}
      {tab === 'special' && (
        <div className="space-y-6">
          {/* Multiple Choice (Multiple Response Sets) */}
          {multiResults.map(({ question, label, result }) => (
            <div key={question.id} className="ka-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-brand-700 dark:text-brand-400">Multiple Choice / Multiple Response Set</span>
                  <h3 className="text-sm font-bold">{label}</h3>
                  <p className="text-xs text-slate-500">
                    Valid Respondents: <strong>{result.validRespondents}</strong> · Missing: {result.missingCount} · Total Selections: {result.totalSelections} · Avg/Respondent: {result.avgSelectionsPerRespondent}
                  </p>
                </div>
                <button
                  type="button"
                  className="ka-btn-secondary text-xs py-1"
                  onClick={() =>
                    exportStatsCsv(
                      ['Option', 'Count', 'Pct_of_Respondents', 'Pct_of_Total_Selections'],
                      result.rows.map((r) => [r.label, r.count, r.pctOfRespondents, r.pctOfResponses]),
                      `MultiSelect_${question.variableName}`
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={result.rows} layout="vertical" margin={{ left: 16, right: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis type="number" tick={{ fontSize: 10 }} unit="%" />
                    <YAxis type="category" dataKey="label" width={190} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(val) => `${val}% of respondents`} />
                    <Bar dataKey="pctOfRespondents" name="% of Respondents" fill="#0f5c52" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className="ka-th">Option</th>
                      <th className="ka-th text-right">Count</th>
                      <th className="ka-th text-right">% of Respondents</th>
                      <th className="ka-th text-right">% of Total Selections</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r) => (
                      <tr key={r.code}>
                        <td className="ka-td font-medium">{r.label}</td>
                        <td className="ka-td font-mono text-right">{r.count}</td>
                        <td className="ka-td font-mono text-right font-semibold">{r.pctOfRespondents}%</td>
                        <td className="ka-td font-mono text-right text-slate-500">{r.pctOfResponses}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {/* Ranking (Mean Rank & Borda Score) */}
          {rankingResults.map(({ question, label, result }) => (
            <div key={question.id} className="ka-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">Priority Ranking (Mean Rank & Weighted Borda Score)</span>
                  <h3 className="text-sm font-bold">{label}</h3>
                  <p className="text-xs text-slate-500">
                    Valid n = <strong>{result.validCount}</strong> · Lower Mean Rank & Higher Borda Score = Higher Priority (#1)
                  </p>
                </div>
                <button
                  type="button"
                  className="ka-btn-secondary text-xs py-1"
                  onClick={() =>
                    exportStatsCsv(
                      ['Overall_Rank', 'Item', 'Mean_Rank', 'Borda_Score', 'Pct_of_Max', ...Array.from({ length: result.rankCount }, (_, i) => `Rank_${i + 1}_Count`)],
                      result.rows.map((r) => [r.overallRank, r.label, r.meanRank ?? '', r.bordaScore, r.pctOfMaxScore, ...r.rankCounts]),
                      `Ranking_${question.variableName}`
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={result.rows} layout="vertical" margin={{ left: 16, right: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis type="category" dataKey="label" width={190} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="bordaScore" name="Weighted Priority Score (Borda)" fill="#d9a441" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className="ka-th w-16">Rank</th>
                      <th className="ka-th">Item</th>
                      {Array.from({ length: result.rankCount }, (_, i) => (
                        <th key={i} className="ka-th text-right">#{i + 1}</th>
                      ))}
                      <th className="ka-th text-right">Mean Rank</th>
                      <th className="ka-th text-right">Score</th>
                      <th className="ka-th text-right">% Max</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r) => (
                      <tr key={r.code}>
                        <td className="ka-td font-mono font-bold text-brand-700">#{r.overallRank}</td>
                        <td className="ka-td font-medium">{r.label}</td>
                        {r.rankCounts.map((cnt, i) => (
                          <td key={i} className="ka-td font-mono text-right">{cnt}</td>
                        ))}
                        <td className="ka-td font-mono text-right">{r.meanRank ?? '—'}</td>
                        <td className="ka-td font-mono text-right font-semibold">{r.bordaScore}</td>
                        <td className="ka-td font-mono text-right">{r.pctOfMaxScore}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {/* Matrix / Grid Questions */}
          {matrixResults.map(({ question, label, result }) => (
            <div key={question.id} className="ka-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-sky-700 dark:text-sky-400">Matrix / Decision Participation Breakdown</span>
                  <h3 className="text-sm font-bold">{label}</h3>
                  <p className="text-xs text-slate-500">Valid Respondents: <strong>{result.validRecords}</strong></p>
                </div>
                <button
                  type="button"
                  className="ka-btn-secondary text-xs py-1"
                  onClick={() =>
                    exportStatsCsv(
                      ['Statement', 'Valid_N', ...result.cols.flatMap((c) => [`${c.label}_Count`, `${c.label}_Pct`])],
                      result.rows.map((r) => [
                        r.rowLabel,
                        r.totalResponses,
                        ...result.cols.flatMap((c) => [r.counts[c.code], r.percentages[c.code]]),
                      ]),
                      `Matrix_${question.variableName}`
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={result.rows.map((r) => {
                      const entry: Record<string, string | number> = { name: r.rowLabel };
                      for (const c of result.cols) entry[c.label] = r.percentages[c.code];
                      return entry;
                    })}
                    layout="vertical"
                    margin={{ left: 16, right: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 10 }} />
                    <YAxis type="category" dataKey="name" width={190} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(val) => `${val}%`} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {result.cols.map((c, idx) => (
                      <Bar key={c.code} dataKey={c.label} stackId="a" fill={PALETTE[idx % PALETTE.length]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className="ka-th">Statement / Area</th>
                      <th className="ka-th text-right">Valid N</th>
                      {result.cols.map((c) => (
                        <th key={c.code} className="ka-th text-right">{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r) => (
                      <tr key={r.rowCode}>
                        <td className="ka-td font-medium">{r.rowLabel}</td>
                        <td className="ka-td font-mono text-right">{r.totalResponses}</td>
                        {result.cols.map((c) => (
                          <td key={c.code} className="ka-td font-mono text-right">
                            <strong>{r.counts[c.code]}</strong> <span className="text-slate-400">({r.percentages[c.code]}%)</span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {multiResults.length > 0 && (
            <AnalysisNoteCard
              note={buildMultiSelectNote({
                variablesText: multiResults.map((m) => m.question.variableName).join(', '),
                validRespondents: Math.max(...multiResults.map((m) => m.result.validRespondents)),
                totalSelections: multiResults.reduce((s, m) => s + m.result.totalSelections, 0),
                lang: settings.language,
              })}
            />
          )}
          {rankingResults.length > 0 && (
            <AnalysisNoteCard
              note={buildRankingNote({
                variablesText: rankingResults.map((r) => r.question.variableName).join(', '),
                validN: Math.max(...rankingResults.map((r) => r.result.validCount)),
                rankCount: Math.max(...rankingResults.map((r) => r.result.rankCount)),
                lang: settings.language,
              })}
            />
          )}
          {matrixResults.length > 0 && (
            <AnalysisNoteCard
              note={buildMatrixNote({
                variablesText: matrixResults.map((m) => m.question.variableName).join(', '),
                validRecords: Math.max(...matrixResults.map((m) => m.result.validRecords)),
                rowCount: matrixResults[0].result.rows.length,
                colCount: matrixResults[0].result.cols.length,
                lang: settings.language,
              })}
            />
          )}
        </div>
      )}

      {/* TAB 4: COMPARATIVE */}
      {tab === 'comparative' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500">Compare</span>
              <select className="ka-select py-1 text-xs w-56" value={activeCompMetric} onChange={(e) => setCompMetric(e.target.value)}>
                {numericVars.map((v) => (
                  <option key={v} value={v}>
                    {varLabels.get(v) || v}
                  </option>
                ))}
              </select>
              <span className="font-semibold text-slate-500">by</span>
              <select className="ka-select py-1 text-xs w-56" value={activeCompGroupBy} onChange={(e) => setCompGroupBy(e.target.value)}>
                {blocks.length > 0 && <option value="__block">Development Block</option>}
                {villages.length > 0 && <option value="__village">Village</option>}
                {categoricalVars.map((v) => (
                  <option key={v} value={v}>
                    {varLabels.get(v) || v}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="ka-btn-secondary text-xs py-1"
              onClick={() =>
                exportStatsCsv(
                  ['Group', 'N', 'Mean', 'Median', 'SD', 'Min', 'Max', 'Sum'],
                  comparativeData.map((d) => [d.group, d.n, d.mean, d.median, d.sd, d.min, d.max, d.sum]),
                  `Comparative_${activeCompMetric}`
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparativeData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="group" tick={{ fontSize: 10 }} />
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
          {comparativeData.length > 0 && (
            <AnalysisNoteCard
              note={buildComparativeNote({
                groupLabel:
                  activeCompGroupBy === '__block'
                    ? 'Development Block'
                    : activeCompGroupBy === '__village'
                    ? 'Village'
                    : varLabels.get(activeCompGroupBy) || activeCompGroupBy,
                metricLabel: varLabels.get(activeCompMetric) || activeCompMetric,
                groupCount: comparativeData.length,
                totalN: comparativeData.reduce((s, d) => s + d.n, 0),
                lang: settings.language,
              })}
            />
          )}
        </div>
      )}

      {/* TAB 5: CROSS-TAB & CHI-SQUARE */}
      {tab === 'crosstab' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5">
                Row:
                <select className="ka-select py-1 text-xs w-52" value={activeCtRow} onChange={(e) => setCtRow(e.target.value)}>
                  {categoricalVars.map((v) => (
                    <option key={v} value={v}>
                      {varLabels.get(v) || v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                Column:
                <select className="ka-select py-1 text-xs w-52" value={activeCtCol} onChange={(e) => setCtCol(e.target.value)}>
                  {categoricalVars.map((v) => (
                    <option key={v} value={v}>
                      {varLabels.get(v) || v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {crossTabRes && (
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1"
                onClick={() =>
                  exportStatsCsv(
                    [activeCtRow, ...crossTabRes.colLabels, 'Row_Total'],
                    crossTabRes.rowLabels.map((rl, i) => [rl, ...crossTabRes.observed[i], crossTabRes.rowTotals[i]]),
                    `CrossTab_${activeCtRow}_vs_${activeCtCol}`
                  )
                }
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            )}
          </div>
          {crossTabRes ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className="ka-th">{varLabels.get(activeCtRow) || activeCtRow} \ {varLabels.get(activeCtCol) || activeCtCol}</th>
                      {crossTabRes.colLabels.map((c) => (
                        <th key={c} className="ka-th text-right">
                          {c}
                        </th>
                      ))}
                      <th className="ka-th text-right">Row Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crossTabRes.rowLabels.map((r, i) => (
                      <tr key={r}>
                        <td className="ka-td font-semibold">{r}</td>
                        {crossTabRes.colLabels.map((_, j) => {
                          const rowPct = crossTabRes.rowTotals[i] > 0 ? round((crossTabRes.observed[i][j] / crossTabRes.rowTotals[i]) * 100, 1) : 0;
                          return (
                            <td key={j} className="ka-td font-mono text-right">
                              <strong>{crossTabRes.observed[i][j]}</strong>{' '}
                              <span className="text-[10px] text-slate-500">({rowPct}%)</span>{' '}
                              <span className="text-[10px] text-slate-400">[E={crossTabRes.expected[i][j]}]</span>
                            </td>
                          );
                        })}
                        <td className="ka-td font-mono text-right font-bold">{crossTabRes.rowTotals[i]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={crossTabRes.rowLabels.map((rl, i) => {
                      const obj: Record<string, string | number> = { row: rl };
                      crossTabRes.colLabels.forEach((cl, j) => {
                        obj[cl] = crossTabRes.observed[i][j];
                      });
                      return obj;
                    })}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="row" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {crossTabRes.colLabels.map((cl, j) => (
                      <Bar key={cl} dataKey={cl} stackId="ct" fill={PALETTE[j % PALETTE.length]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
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
              <AnalysisNoteCard
                note={buildCrossTabNote({
                  rowLabel: varLabels.get(activeCtRow) || activeCtRow,
                  colLabel: varLabels.get(activeCtCol) || activeCtCol,
                  validN: crossTabRes.grandTotal,
                  df: crossTabRes.df,
                  hasChiSq: crossTabRes.chiSquare !== null && crossTabRes.pValue !== null,
                  lang: settings.language,
                })}
              />
            </>
          ) : (
            <p className="text-xs text-slate-400">Select two distinct categorical variables with saved responses.</p>
          )}
        </div>
      )}

      {/* TAB 6: CORRELATION & REGRESSION */}
      {tab === 'correlation' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              X (Independent):
              <select className="ka-select py-1 text-xs w-52" value={activeCorrX} onChange={(e) => setCorrX(e.target.value)}>
                {numericVars.map((v) => (
                  <option key={v} value={v}>
                    {varLabels.get(v) || v}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Y (Dependent):
              <select className="ka-select py-1 text-xs w-52" value={activeCorrY} onChange={(e) => setCorrY(e.target.value)}>
                {numericVars.map((v) => (
                  <option key={v} value={v}>
                    {varLabels.get(v) || v}
                  </option>
                ))}
              </select>
            </label>
            <select className="ka-select py-1 text-xs w-36" value={corrMethod} onChange={(e) => setCorrMethod(e.target.value as 'pearson' | 'spearman')}>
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
                <span>
                  <strong>OLS Regression Equation:</strong> <code className="font-mono text-sm ml-1">{regRes.equation}</code>
                </span>
                <span className="font-mono">
                  R² = {regRes.rSquared} · Adj R² = {regRes.adjRSquared} · F(1, {regRes.dfResidual}) = {regRes.fStat} · p = {formatPValue(regRes.pValue)}
                </span>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis type="number" dataKey="x" name={varLabels.get(activeCorrX) || activeCorrX} domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="y" name={varLabels.get(activeCorrY) || activeCorrY} domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                    <Scatter name="Observations" data={scatterTrendData.obs} fill="#0f5c52" fillOpacity={0.8} />
                    <Line
                      name="OLS Trendline"
                      data={scatterTrendData.line}
                      dataKey="yLine"
                      type="linear"
                      stroke="#d9a441"
                      strokeWidth={2.5}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
          {corrRes?.warnings.map((w, i) => (
            <p key={i} className="text-xs text-slate-500 italic">{w}</p>
          ))}
          {corrRes && (
            <AnalysisNoteCard
              note={buildCorrelationRegressionNote({
                xLabel: varLabels.get(activeCorrX) || activeCorrX,
                yLabel: varLabels.get(activeCorrY) || activeCorrY,
                method: corrMethod,
                n: corrRes.n,
                lang: settings.language,
              })}
            />
          )}
        </div>
      )}

      {/* TAB 7: T-TEST & ANOVA */}
      {tab === 'hypothesis' && (
        <div className="ka-card p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select className="ka-select py-1 text-xs w-48" value={hypTest} onChange={(e) => setHypTest(e.target.value as typeof hypTest)}>
              <option value="anova">One-Way ANOVA</option>
              <option value="ttest_ind">Independent T-Test (Welch)</option>
              <option value="ttest_paired">Paired T-Test</option>
            </select>
            <select className="ka-select py-1 text-xs w-52" value={activeHypMetricA} onChange={(e) => setHypMetricA(e.target.value)}>
              {numericVars.map((v) => (
                <option key={v} value={v}>
                  {varLabels.get(v) || v}
                </option>
              ))}
            </select>
            {hypTest === 'ttest_paired' ? (
              <select className="ka-select py-1 text-xs w-52" value={activeHypMetricB} onChange={(e) => setHypMetricB(e.target.value)}>
                {numericVars.map((v) => (
                  <option key={v} value={v}>
                    {varLabels.get(v) || v}
                  </option>
                ))}
              </select>
            ) : (
              <select className="ka-select py-1 text-xs w-52" value={activeHypGroupVar} onChange={(e) => setHypGroupVar(e.target.value)}>
                {blocks.length > 0 && <option value="__block">Group by Block</option>}
                {villages.length > 0 && <option value="__village">Group by Village</option>}
                {categoricalVars.map((v) => (
                  <option key={v} value={v}>
                    Group by {varLabels.get(v) || v}
                  </option>
                ))}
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
                <thead>
                  <tr>
                    <th className="ka-th">Group</th>
                    <th className="ka-th text-right">n</th>
                    <th className="ka-th text-right">Mean</th>
                    <th className="ka-th text-right">SD</th>
                    <th className="ka-th text-right">Min–Max</th>
                  </tr>
                </thead>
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
              {anovaRes.warnings.map((w, i) => (
                <p key={i} className="text-xs text-slate-500 italic">{w}</p>
              ))}
            </div>
          )}

          {hypTest === 'anova' && !anovaRes && (
            <p className="text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 border border-amber-200 dark:border-amber-800">
              One-Way ANOVA needs at least 2 distinct groups with valid numeric values and more observations than groups.
            </p>
          )}

          {(hypTest === 'ttest_ind' ? indTTestRes : hypTest === 'ttest_paired' ? pairedTTestRes : null) &&
            (() => {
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
          {hypTest === 'ttest_ind' && !indTTestRes && (
            <p className="text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 border border-amber-200 dark:border-amber-800">
              Welch&apos;s T-Test requires at least 2 groups with ≥2 numeric observations each.
            </p>
          )}
          {hypTest === 'ttest_paired' && !pairedTTestRes && (
            <p className="text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 border border-amber-200 dark:border-amber-800">
              Paired T-Test requires at least 2 records having valid numbers in both selected variables.
            </p>
          )}
          <AnalysisNoteCard
            note={buildHypothesisTestNote({
              testType: hypTest,
              labelA: varLabels.get(activeHypMetricA) || activeHypMetricA,
              labelB:
                hypTest === 'ttest_paired'
                  ? varLabels.get(activeHypMetricB) || activeHypMetricB
                  : activeHypGroupVar === '__block'
                  ? 'Development Block'
                  : activeHypGroupVar === '__village'
                  ? 'Village'
                  : varLabels.get(activeHypGroupVar) || activeHypGroupVar,
              n:
                hypTest === 'anova'
                  ? anovaRes
                    ? anovaRes.groups.reduce((s, g) => s + g.n, 0)
                    : 0
                  : hypTest === 'ttest_paired'
                  ? pairedTTestRes?.nA ?? 0
                  : (indTTestRes?.nA ?? 0) + (indTTestRes?.nB ?? 0),
              lang: settings.language,
            })}
          />
        </div>
      )}

      {/* TAB 8: EMPOWERMENT & COMPOSITE INDEX */}
      {tab === 'index' && (
        <div className="space-y-5">
          {/* Sitapur Women Empowerment Index (0–100) */}
          {weiRes && (
            <div className="ka-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-emerald-700 dark:text-emerald-400">
                    Sitapur Questionnaire Specialized Index
                  </span>
                  <h3 className="text-sm font-bold">
                    Rural Women Empowerment Index (WEI, 0–100) / ग्रामीण महिला सशक्तिकरण सूचकांक
                  </h3>
                  <p className="text-xs text-slate-500">
                    Scored n = <strong>{weiRes.scoredCount}</strong> / {weiRes.applicableCount} respondent(s)
                    {weiRes.excludedInsufficient > 0 && ` (${weiRes.excludedInsufficient} skipped — <3 answered empowerment indicators)`}
                  </p>
                </div>
                <button
                  type="button"
                  className="ka-btn-secondary text-xs py-1"
                  onClick={() =>
                    exportStatsCsv(
                      ['Respondent_ID', 'Survey_ID', 'WEI_Score_0_100', 'Level', 'Economic_Pct', 'Savings_Pct', 'Socio_Decisional_Pct', 'Answered_Indicators'],
                      weiRes.scoresByIndex
                        .map((sc, idx) =>
                          sc
                            ? [
                                filteredResponses[idx].respondentId,
                                filteredResponses[idx].surveyId,
                                sc.score,
                                sc.level,
                                sc.economicPct ?? '',
                                sc.savingsPct ?? '',
                                sc.socialPct ?? '',
                                sc.answeredIndicators,
                              ]
                            : null
                        )
                        .filter((x): x is Array<string | number> => x !== null),
                      'Sitapur_Women_Empowerment_Index'
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" /> Export Respondent Scores CSV
                </button>
              </div>

              {weiRes.stats ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40"><span className="text-slate-500 block">Mean WEI</span><span className="font-mono font-bold text-xl text-emerald-700">{weiRes.stats.mean}</span></div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Median</span><span className="font-mono font-bold text-lg">{weiRes.stats.median}</span></div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Std. Dev</span><span className="font-mono font-bold text-lg">{weiRes.stats.sdSample}</span></div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">Min / Max</span><span className="font-mono font-bold">{weiRes.stats.min} / {weiRes.stats.max}</span></div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60"><span className="text-slate-400 block">95% CI</span><span className="font-mono font-bold text-[11px]">[{weiRes.stats.ci95Low}, {weiRes.stats.ci95High}]</span></div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="h-56">
                      <div className="text-xs font-semibold mb-1">Dimension Scores (Average %)</div>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={weiRes.dimensionMeans}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                          <XAxis dataKey="dimension" tick={{ fontSize: 10 }} />
                          <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 10 }} />
                          <Tooltip formatter={(val) => `${val}%`} />
                          <Bar dataKey="meanPct" name="Mean Score %" fill="#0f5c52" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="h-56">
                      <div className="text-xs font-semibold mb-1">Empowerment Level Distribution</div>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={weiRes.levels}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                          <XAxis dataKey="level" tick={{ fontSize: 10 }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="count" name="Respondents" radius={[4, 4, 0, 0]}>
                            <Cell fill="#dc2626" />
                            <Cell fill="#d9a441" />
                            <Cell fill="#059669" />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold">Subgroup Comparison of Mean WEI</span>
                      <select className="ka-select py-1 text-xs w-56" value={activeWeiGroupBy} onChange={(e) => setWeiGroupBy(e.target.value)}>
                        {blocks.length > 0 && <option value="__block">Development Block</option>}
                        {villages.length > 0 && <option value="__village">Village</option>}
                        {categoricalVars.map((v) => (
                          <option key={v} value={v}>
                            {varLabels.get(v) || v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <table className="w-full text-xs">
                      <thead>
                        <tr>
                          <th className="ka-th">Group</th>
                          <th className="ka-th text-right">n</th>
                          <th className="ka-th text-right">Mean WEI</th>
                          <th className="ka-th text-right">Median</th>
                          <th className="ka-th text-right">SD</th>
                        </tr>
                      </thead>
                      <tbody>
                        {weiSubgroups.map((g) => (
                          <tr key={g.group}>
                            <td className="ka-td font-medium">{g.group}</td>
                            <td className="ka-td font-mono text-right">{g.n}</td>
                            <td className="ka-td font-mono text-right font-bold text-emerald-700">{g.mean}</td>
                            <td className="ka-td font-mono text-right">{g.median}</td>
                            <td className="ka-td font-mono text-right">{g.sd}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-400">
                  Fill at least 3 empowerment indicators (bank account, DBT, income decision, ATM/UPI, savings, matrix decisions, social respect, SHG membership) per respondent to compute WEI scores.
                </p>
              )}

              <p className="text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-900/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <strong>Methodology / Formula (Thesis-ready):</strong> {weiRes.formulaNote}
              </p>
            </div>
          )}

          {/* General Custom Composite Index Builder */}
          <div className="ka-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">Custom Composite Indicator & Ranking</h3>
                <p className="text-xs text-slate-500">Min-Max Normalization (0–1, UNDP-style) or Z-Score across Respondents, Blocks, Villages, or any Category.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select className="ka-select py-1 text-xs w-44" value={activeIndexGroupBy} onChange={(e) => setIndexGroupBy(e.target.value)}>
                  <option value="__respondent">By Respondent</option>
                  {blocks.length > 0 && <option value="__block">By Block</option>}
                  {villages.length > 0 && <option value="__village">By Village</option>}
                  {categoricalVars.map((v) => (
                    <option key={v} value={v}>
                      By {varLabels.get(v) || v}
                    </option>
                  ))}
                </select>
                <select className="ka-select py-1 text-xs w-40" value={indexMethod} onChange={(e) => setIndexMethod(e.target.value as 'minmax' | 'zscore')}>
                  <option value="minmax">Min-Max (0 to 1)</option>
                  <option value="zscore">Z-Score</option>
                </select>
                <button
                  type="button"
                  className="ka-btn-secondary text-xs py-1"
                  onClick={() =>
                    exportStatsCsv(
                      ['Rank', 'Unit', ...activeIndicators.map((i) => `Norm_${i.key}`), 'Composite_Index'],
                      compositeRes.map((r) => [r.rank, r.unit, ...activeIndicators.map((i) => r.normalizedValues[i.key] ?? ''), r.compositeIndex]),
                      'Composite_Index'
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {numericVars.map((v) => {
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
                    className={`px-2.5 py-1 rounded-lg border ${
                      selected ? 'bg-brand-700 text-white border-brand-700' : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {selected ? '✓ ' : ''}
                    {varLabels.get(v) || v}
                  </button>
                );
              })}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="ka-th w-16">Rank</th>
                    <th className="ka-th">Unit / Group</th>
                    {activeIndicators.map((ind) => (
                      <th key={ind.key} className="ka-th text-right">
                        {ind.key}
                      </th>
                    ))}
                    <th className="ka-th text-right">Composite Index</th>
                  </tr>
                </thead>
                <tbody>
                  {compositeRes.slice(0, 100).map((row) => (
                    <tr key={row.unit}>
                      <td className="ka-td font-mono font-bold text-brand-700">#{row.rank}</td>
                      <td className="ka-td font-semibold">{row.unit}</td>
                      {activeIndicators.map((ind) => (
                        <td key={ind.key} className="ka-td font-mono text-right">
                          {row.normalizedValues[ind.key] ?? '—'}
                        </td>
                      ))}
                      <td className="ka-td font-mono text-right font-bold">{row.compositeIndex}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {weiRes && weiRes.scoredCount > 0 && (
            <AnalysisNoteCard
              note={buildWeiNote({
                scoredCount: weiRes.scoredCount,
                excludedInsufficient: weiRes.excludedInsufficient,
                lang: settings.language,
              })}
            />
          )}
          <AnalysisNoteCard
            note={buildCompositeIndexNote({
              indicatorKeys: activeIndicators.map((ind) => ind.key),
              method: indexMethod,
              groupLabel:
                activeIndexGroupBy === '__village'
                  ? 'Village'
                  : activeIndexGroupBy === '__block'
                  ? 'Development Block'
                  : 'Respondent',
              unitCount: compositeRes.length,
              lang: settings.language,
            })}
          />
        </div>
      )}
    </div>
  );
};
