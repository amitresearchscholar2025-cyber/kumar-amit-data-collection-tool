import * as XLSX from 'xlsx';
import type {
  DataQualityIssue,
  GeoUnit,
  IndividualAnimalRecord,
  LivestockRecord,
  QuestionDef,
  QuestionnaireVersion,
  ResearchProject,
  SamplingPlan,
  SurveyResponse,
} from '../types';
import { getEffectiveAnswers, runDataQualityAudit } from './dataQuality';
import { computeCrossTab, computeDescriptive, computeFrequency, isNumericValueLike } from './exportStatsBridge';
import {
  computeMatrixAnalysis,
  computeMultipleResponse,
  computeRankingAnalysis,
  computeSitapurEmpowermentScores,
  hasSitapurEmpowermentVars,
} from './statistics';
import {
  buildCrossTabNote,
  buildDescriptiveNote,
  buildFrequencyNote,
  buildMatrixNote,
  buildMultiSelectNote,
  buildOverviewNote,
  buildRankingNote,
  buildWeiNote,
} from './analysisNotes';
import { computeLivestockSummary, convertLegacyRepeatToLivestockRecords } from './livestock';
import { sanitizeCsvCell } from './security';

export interface ExcelExportOptions {
  project: ResearchProject;
  responses: SurveyResponse[];
  geoUnits: GeoUnit[];
  versions: QuestionnaireVersion[];
  samplingPlan?: SamplingPlan | null;
  livestockRecords?: LivestockRecord[];
  individualAnimals?: IndividualAnimalRecord[];
  selectedLivestockCategories?: string[];
  anonymize?: boolean;
  /** Default true: omits empty/unused sheets & irrelevant columns so workbook has zero fluff. */
  cleanWorkbook?: boolean;
  /** Force livestock sheets even when 0 relational rows exist (used only by Livestock-only export button). */
  forceLivestockSheets?: boolean;
  includeSheets?: {
    rawData?: boolean;
    cleanedData?: boolean;
    geoInfo?: boolean;
    blockSummary?: boolean;
    villageSummary?: boolean;
    frequency?: boolean;
    descriptive?: boolean;
    crossTab?: boolean;
    statisticalAnalysis?: boolean;
    chartsData?: boolean;
    codebook?: boolean;
    qualityReport?: boolean;
    samplingSummary?: boolean;
    investigatorSummary?: boolean;
    repeatingGroups?: boolean;
    livestockSheets?: boolean;
    multiSelectSummary?: boolean;
    rankingSummary?: boolean;
    matrixSummary?: boolean;
    empowermentIndex?: boolean;
  };
  selectedVariables?: string[];
  crossTabRowVar?: string;
  crossTabColVar?: string;
  filename?: string;
}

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
const NON_FLAT_TYPES = new Set([
  'section_heading',
  'info_text',
  'household_members',
  'livestock_records',
  'agricultural_records',
  'multiple_observations',
  'repeating_group',
]);

function getPersonalIdentifierVars(versions: QuestionnaireVersion[]): Set<string> {
  const s = new Set<string>();
  for (const v of versions) {
    for (const q of v.questions) {
      if (q.isPersonalIdentifier) s.add(q.variableName);
    }
  }
  return s;
}

function getScopedVersions(responses: SurveyResponse[], versions: QuestionnaireVersion[]): QuestionnaireVersion[] {
  if (responses.length === 0) return versions;
  const usedQIds = new Set(responses.map((r) => r.questionnaireId));
  const usedVIds = new Set(responses.map((r) => r.questionnaireVersionId));
  const matched = versions.filter((v) => usedVIds.has(v.id) || usedQIds.has(v.questionnaireId));
  return matched.length > 0 ? matched : versions;
}

function buildQuestionDefMap(versions: QuestionnaireVersion[]): Map<string, QuestionDef> {
  const map = new Map<string, QuestionDef>();
  const sorted = [...versions].sort((a, b) => a.versionNumber - b.versionNumber);
  for (const v of sorted) {
    for (const q of v.questions) {
      if (NON_FLAT_TYPES.has(q.type)) continue;
      map.set(q.variableName, q);
    }
  }
  return map;
}

function formatOptionLabel(q: QuestionDef | undefined, rawCode: unknown): string {
  if (rawCode === undefined || rawCode === null || rawCode === '') return '';
  const code = String(rawCode).trim();
  const opt = q?.options?.find((o) => String(o.code).trim() === code);
  if (opt) return opt.label;
  if (q?.type === 'yes_no') {
    if (code.toLowerCase() === 'yes') return 'Yes';
    if (code.toLowerCase() === 'no') return 'No';
  }
  return code;
}

function formatRawCellValue(v: unknown): string | number | null {
  if (v === undefined || v === null || v === '') return null; // Keep missing separate from zero!
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.join('; ') : null;
  if (typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>).filter(([, val]) => val !== '' && val !== null && val !== undefined);
    return entries.length ? entries.map(([k, val]) => `${k}=${String(val)}`).join('; ') : null;
  }
  return String(v);
}

function formatReadableAnswer(q: QuestionDef | undefined, v: unknown): string | number | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';

  if (q && CATEGORICAL_TYPES.has(q.type)) {
    return formatOptionLabel(q, v);
  }
  if (q?.type === 'multiple_choice') {
    const arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;]+/) : [];
    const labels = Array.from(new Set(arr.map((x) => formatOptionLabel(q, x)).filter(Boolean)));
    return labels.length ? labels.join('; ') : null;
  }
  if (q?.type === 'ranking' && Array.isArray(v)) {
    const parts = v.map((code, idx) => `#${idx + 1} ${formatOptionLabel(q, code)}`).filter(Boolean);
    return parts.length ? parts.join('; ') : null;
  }
  return formatRawCellValue(v);
}

function formatReadableCondition(q: QuestionDef): string | null {
  if (!q.condition?.rules?.length) return null;
  const joiner = ` ${q.condition.logic || 'AND'} `;
  return q.condition.rules
    .map((rule) => `${rule.sourceVariable} ${rule.operator.replace(/_/g, ' ')} ${Array.isArray(rule.value) ? rule.value.join('/') : String(rule.value)}`)
    .join(joiner);
}

function autoFitColumns(rows: Array<Record<string, unknown>>): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  return keys.map((k) => {
    let maxLen = k.length;
    for (let i = 0; i < Math.min(rows.length, 200); i++) {
      const v = rows[i][k];
      if (v !== null && v !== undefined) {
        maxLen = Math.max(maxLen, String(v).length);
      }
    }
    return { wch: Math.min(52, Math.max(10, maxLen + 2)) };
  });
}

function appendSheet(wb: XLSX.WorkBook, rawName: string, rows: Array<Record<string, unknown>>, allowEmpty = false) {
  if (!allowEmpty && rows.length === 0) return false;
  const safeName = rawName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
  // Avoid duplicate sheet names cleanly
  let finalName = safeName;
  let suffix = 2;
  while (wb.SheetNames.includes(finalName)) {
    finalName = `${safeName.slice(0, 28)}_${suffix++}`;
  }
  const safeRows = rows.length > 0 ? rows : [{ Note: 'No records available for this sheet' }];
  const ws = XLSX.utils.json_to_sheet(safeRows, { skipHeader: false });
  ws['!cols'] = autoFitColumns(safeRows);
  XLSX.utils.book_append_sheet(wb, ws, finalName);
  return true;
}

function buildFlatRows(
  responses: SurveyResponse[],
  versions: QuestionnaireVersion[],
  project: ResearchProject,
  useCleaned: boolean,
  anonymize: boolean,
  selectedVariables?: string[],
  cleanWorkbook = true
): Array<Record<string, unknown>> {
  const piiVars = getPersonalIdentifierVars(versions);
  const qDefMap = buildQuestionDefMap(versions);
  const allVars: string[] = [];
  const seen = new Set<string>();

  for (const v of [...versions].sort((a, b) => a.versionNumber - b.versionNumber)) {
    for (const q of v.questions) {
      if (NON_FLAT_TYPES.has(q.type)) continue;
      if (!seen.has(q.variableName)) {
        seen.add(q.variableName);
        allVars.push(q.variableName);
      }
    }
  }
  for (const r of responses) {
    const src = useCleaned ? getEffectiveAnswers(r) : r.answers;
    for (const k of Object.keys(src)) {
      if (k === 'livestock_counting_method' && !cleanWorkbook) {
        if (!seen.has(k)) { seen.add(k); allVars.push(k); }
        continue;
      }
      if (!seen.has(k) && k !== 'livestock_counting_method') {
        seen.add(k);
        allVars.push(k);
      }
    }
  }

  const finalVars =
    selectedVariables && selectedVariables.length > 0
      ? allVars.filter((v) => selectedVariables.includes(v))
      : allVars;

  // Detect optional metadata columns so clean workbooks never carry empty/meaningless columns!
  const hasAnyGps = responses.some((r) => typeof r.lat === 'number' && typeof r.lng === 'number' && Number.isFinite(r.lat) && Number.isFinite(r.lng));
  const hasAnySynthetic = responses.some((r) => Boolean(r.isSyntheticTest));
  const hasDistinctHouseholdId = responses.some((r) => Boolean(r.householdId) && r.householdId !== r.surveyId);
  const distinctInvestigators = new Set(responses.map((r) => r.investigatorId)).size;
  const distinctVersions = new Set(responses.map((r) => r.versionNumber)).size;
  const activeGeoLevels = project.hierarchyLevels.filter((lvl) => responses.some((r) => Boolean(r.geoPath?.[lvl.id])));

  return responses.map((r) => {
    const row: Record<string, unknown> = {
      Survey_ID: r.surveyId,
      Respondent_ID: anonymize ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId,
    };

    if (!cleanWorkbook || hasDistinctHouseholdId) {
      row.Household_ID = r.householdId || null;
    }
    if (!cleanWorkbook) {
      row.Project_Code = project.code;
    }
    if (!cleanWorkbook || distinctVersions > 1) {
      row.Questionnaire_Version = `v${r.versionNumber}.0`;
    }
    row.Survey_Date = r.surveyDate;
    row.Survey_Time = r.surveyTime;
    if (!cleanWorkbook || distinctInvestigators > 1) {
      row.Investigator_ID = r.investigatorId;
      row.Investigator_Name = anonymize ? 'Redacted' : r.investigatorName;
    }
    row.Status = r.status;
    if (!cleanWorkbook || hasAnySynthetic) {
      row.Is_Synthetic_Test = r.isSyntheticTest ? 'Yes' : 'No';
    }

    for (const lvl of activeGeoLevels) {
      const entry = r.geoPath?.[lvl.id];
      const prefix = lvl.name.replace(/\s+/g, '_');
      row[`${prefix}_Code`] = entry?.code ?? null;
      row[`${prefix}_Name`] = entry?.name ?? null;
    }

    if (!cleanWorkbook || hasAnyGps) {
      row.Latitude = anonymize && r.lat !== undefined ? Math.round(r.lat * 100) / 100 : r.lat ?? null;
      row.Longitude = anonymize && r.lng !== undefined ? Math.round(r.lng * 100) / 100 : r.lng ?? null;
      row.GPS_Accuracy_m = r.accuracy ?? null;
    }

    const src = useCleaned ? getEffectiveAnswers(r) : r.answers;
    for (const vName of finalVars) {
      if (anonymize && piiVars.has(vName)) continue;
      const q = qDefMap.get(vName);
      if (useCleaned && q?.type === 'matrix' && q.matrixRows?.length) {
        // Expand matrix into clean readable columns instead of ugly JSON strings!
        const obj = src[vName] && typeof src[vName] === 'object' && !Array.isArray(src[vName])
          ? (src[vName] as Record<string, unknown>)
          : {};
        for (const mr of q.matrixRows) {
          const colVal = obj[mr.code];
          const colOpt = q.matrixCols?.find((c) => c.code === String(colVal ?? '').trim());
          row[`${vName}_${mr.code}`] = colVal === undefined || colVal === null || colVal === ''
            ? null
            : (colOpt?.label || String(colVal));
        }
        continue;
      }
      row[vName] = useCleaned ? formatReadableAnswer(q, src[vName]) : formatRawCellValue(src[vName]);
    }
    return row;
  });
}

export function generateResearchExcelWorkbook(options: ExcelExportOptions): { workbook: XLSX.WorkBook; fileName: string } {
  const {
    project,
    responses,
    geoUnits,
    versions,
    samplingPlan,
    anonymize = false,
    cleanWorkbook = true,
    forceLivestockSheets = false,
    selectedVariables,
  } = options;
  const inc = {
    rawData: true,
    cleanedData: true,
    geoInfo: true,
    blockSummary: true,
    villageSummary: true,
    frequency: true,
    descriptive: true,
    crossTab: true,
    statisticalAnalysis: true,
    chartsData: true,
    codebook: true,
    qualityReport: true,
    samplingSummary: true,
    investigatorSummary: true,
    repeatingGroups: true,
    multiSelectSummary: true,
    rankingSummary: true,
    matrixSummary: true,
    empowermentIndex: true,
    ...(options.includeSheets || {}),
  };

  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: project.title,
    Subject: project.topic,
    Author: 'KumarAmit Data Collection Tool',
    CreatedDate: new Date(),
  };

  const scopedVersions = getScopedVersions(responses, versions);
  const versionsMap = new Map(versions.map((v) => [v.id, v]));
  const qDefMap = buildQuestionDefMap(scopedVersions);
  const piiVars = getPersonalIdentifierVars(scopedVersions);

  // Collect variables accurately from scoped schema (including currency & percentage!)
  const numericVars: string[] = [];
  const categoricalVars: string[] = [];
  const multiQs: QuestionDef[] = [];
  const rankingQs: QuestionDef[] = [];
  const matrixQs: QuestionDef[] = [];

  for (const q of qDefMap.values()) {
    if (anonymize && piiVars.has(q.variableName)) continue;
    if (selectedVariables && selectedVariables.length > 0 && !selectedVariables.includes(q.variableName)) continue;
    if (NUMERIC_TYPES.has(q.type)) numericVars.push(q.variableName);
    else if (CATEGORICAL_TYPES.has(q.type)) categoricalVars.push(q.variableName);
    else if (q.type === 'multiple_choice') multiQs.push(q);
    else if (q.type === 'ranking') rankingQs.push(q);
    else if (q.type === 'matrix') matrixQs.push(q);
  }

  const hasBlocks = responses.some((r) => Boolean(r.geoPath?.block));
  const hasVillages = responses.some((r) => Boolean(r.geoPath?.village));
  const effectiveAnswersList = responses.map((r) => getEffectiveAnswers(r));

  // 1. Raw_Data (exact untouched coded entries; missing kept null)
  if (inc.rawData) {
    appendSheet(
      wb,
      'Raw_Data',
      buildFlatRows(responses, scopedVersions, project, false, anonymize, selectedVariables, cleanWorkbook),
      true
    );
  }

  // 2. Cleaned_Data (human-readable labels, expanded matrix columns, accepted fixes applied)
  if (inc.cleanedData) {
    appendSheet(
      wb,
      'Cleaned_Data',
      buildFlatRows(responses, scopedVersions, project, true, anonymize, selectedVariables, cleanWorkbook),
      true
    );
  }

  // 3. Geographical_Information (skip if no geoUnits exist in clean mode!)
  if (inc.geoInfo && (!cleanWorkbook || geoUnits.length > 0)) {
    const unitMap = new Map(geoUnits.map((u) => [u.id, u]));
    const geoRows = geoUnits.map((u) => ({
      Unit_Code: u.code,
      Level: project.hierarchyLevels.find((l) => l.id === u.levelId)?.name || u.levelId,
      Name_EN: u.name,
      Name_HI: u.nameHi || null,
      Parent_Code: u.parentId ? unitMap.get(u.parentId)?.code || null : null,
      Parent_Name: u.parentId ? unitMap.get(u.parentId)?.name || null : null,
      Latitude: u.lat ?? null,
      Longitude: u.lng ?? null,
      Population: u.population ?? null,
      Households: u.householdsCount ?? null,
      Assigned_Investigators: u.assignedInvestigatorIds.length,
    }));
    appendSheet(wb, 'Geographical_Information', geoRows, !cleanWorkbook);
  }

  // Helper for group-wise summaries
  const buildGeoSummary = (levelKey: string, fallbackName: string) => {
    const groups = new Map<string, SurveyResponse[]>();
    for (const r of responses) {
      const entry = Object.values(r.geoPath || {}).find(
        (g) => g.levelId === levelKey || g.levelName.toLowerCase().includes(levelKey)
      );
      const label = entry ? `${entry.name} (${entry.code})` : `Unassigned ${fallbackName}`;
      const list = groups.get(label) || [];
      list.push(r);
      groups.set(label, list);
    }
    return Array.from(groups.entries()).map(([label, list]) => {
      const row: Record<string, unknown> = {
        Unit: label,
        Total_Records: list.length,
        Approved: list.filter((x) => x.status === 'approved').length,
        Submitted: list.filter((x) => x.status === 'submitted').length,
        Draft: list.filter((x) => x.status === 'draft').length,
      };
      for (const nv of numericVars.slice(0, 8)) {
        const vals = list.map((x) => getEffectiveAnswers(x)[nv]).filter((v) => isNumericValueLike(v)).map(Number);
        if (vals.length > 0) {
          const sum = vals.reduce((a, b) => a + b, 0);
          row[`Mean_${nv}`] = Math.round((sum / vals.length) * 100) / 100;
          row[`Sum_${nv}`] = Math.round(sum * 100) / 100;
        } else {
          row[`Mean_${nv}`] = null;
          row[`Sum_${nv}`] = null;
        }
      }
      return row;
    });
  };

  // 4. Block_Wise_Summary (only when blocks exist in clean mode!)
  if (inc.blockSummary && (!cleanWorkbook || hasBlocks)) {
    appendSheet(wb, 'Block_Wise_Summary', buildGeoSummary('block', 'Block'), !cleanWorkbook);
  }

  // 5. Village_Wise_Summary (only when villages exist in clean mode!)
  if (inc.villageSummary && (!cleanWorkbook || hasVillages)) {
    appendSheet(wb, 'Village_Wise_Summary', buildGeoSummary('village', 'Village'), !cleanWorkbook);
  }

  // 6. Descriptive_Statistics (includes integer, decimal, currency, percentage, calculated, scales)
  if (inc.descriptive) {
    const descRows: Array<Record<string, unknown>> = [];
    for (const nv of numericVars) {
      const q = qDefMap.get(nv);
      const st = computeDescriptive(effectiveAnswersList.map((a) => a[nv]), 'exclude');
      if (!st) continue;
      descRows.push({
        Variable: nv,
        Label: q?.label || nv,
        Unit: q?.unit || null,
        Valid_N: st.n,
        Missing: st.missing,
        Mean: st.mean,
        Median: st.median,
        Mode: st.modes.join(', ') || 'None',
        Min: st.min,
        Max: st.max,
        Range: st.range,
        Sum: st.sum,
        Q1: st.q1,
        Q3: st.q3,
        IQR: st.iqr,
        Variance_Sample: st.varianceSample,
        SD_Sample: st.sdSample,
        SE_Mean: st.seMean,
        CI_95_Low: st.ci95Low,
        CI_95_High: st.ci95High,
        Skewness: Number.isFinite(st.skewness) ? st.skewness : null,
      });
    }
    appendSheet(wb, 'Descriptive_Statistics', descRows, !cleanWorkbook);
  }

  // 7. Frequency_Distribution (human-readable option labels!)
  if (inc.frequency) {
    const freqRows: Array<Record<string, unknown>> = [];
    for (const cv of categoricalVars) {
      const q = qDefMap.get(cv);
      const res = computeFrequency(effectiveAnswersList.map((a) => a[cv]));
      for (const f of res.rows) {
        freqRows.push({
          Variable: cv,
          Question: q?.label || cv,
          Code: f.category,
          Option_Label: formatOptionLabel(q, f.category),
          Frequency: f.frequency,
          Total_Percent: f.percentage,
          Valid_Percent: f.validPercentage,
          Cumulative_Percent: f.cumulativePercentage,
          Missing_Count: res.missingCount,
        });
      }
    }
    appendSheet(wb, 'Frequency_Distribution', freqRows, !cleanWorkbook);
  }

  // 7b. Multi_Select_Summary (multiple_choice questions — only when present!)
  if (inc.multiSelectSummary && multiQs.length > 0) {
    const msRows: Array<Record<string, unknown>> = [];
    for (const q of multiQs) {
      const mr = computeMultipleResponse(
        effectiveAnswersList.map((a) => a[q.variableName]),
        (q.options || []).map((o) => ({ code: o.code, label: o.label }))
      );
      if (cleanWorkbook && mr.validRespondents === 0) continue;
      for (const r of mr.rows) {
        msRows.push({
          Variable: q.variableName,
          Question: q.label,
          Code: r.code,
          Option_Label: r.label,
          Count: r.count,
          Valid_Respondents: mr.validRespondents,
          Pct_of_Respondents: r.pctOfRespondents,
          Pct_of_Total_Selections: r.pctOfResponses,
        });
      }
    }
    appendSheet(wb, 'Multi_Select_Summary', msRows, false);
  }

  // 7c. Ranking_Summary (ranking questions — Mean Rank, Borda Score & rank counts!)
  if (inc.rankingSummary && rankingQs.length > 0) {
    const rkRows: Array<Record<string, unknown>> = [];
    for (const q of rankingQs) {
      const rk = computeRankingAnalysis(
        effectiveAnswersList.map((a) => a[q.variableName]),
        (q.options || []).map((o) => ({ code: o.code, label: o.label }))
      );
      if (cleanWorkbook && rk.validCount === 0) continue;
      for (const r of rk.rows) {
        const rowObj: Record<string, unknown> = {
          Variable: q.variableName,
          Question: q.label,
          Overall_Rank: r.overallRank,
          Item: r.label,
          Valid_N: rk.validCount,
          Mean_Rank: r.meanRank,
          Borda_Score: r.bordaScore,
          Pct_of_Max: r.pctOfMaxScore,
        };
        r.rankCounts.forEach((cnt, idx) => {
          rowObj[`Rank_${idx + 1}_Count`] = cnt;
        });
        rkRows.push(rowObj);
      }
    }
    appendSheet(wb, 'Ranking_Summary', rkRows, false);
  }

  // 7d. Matrix_Summary (matrix questions — Row × Col counts & %!)
  if (inc.matrixSummary && matrixQs.length > 0) {
    const mxRows: Array<Record<string, unknown>> = [];
    for (const q of matrixQs) {
      const mx = computeMatrixAnalysis(
        effectiveAnswersList.map((a) => a[q.variableName]),
        (q.matrixRows || []).map((r) => ({ code: r.code, label: r.label })),
        (q.matrixCols || []).map((c) => ({ code: c.code, label: c.label }))
      );
      if (cleanWorkbook && mx.validRecords === 0) continue;
      for (const r of mx.rows) {
        const rowObj: Record<string, unknown> = {
          Variable: q.variableName,
          Question: q.label,
          Statement: r.rowLabel,
          Valid_N: r.totalResponses,
        };
        for (const c of mx.cols) {
          rowObj[`${c.label}_Count`] = r.counts[c.code];
          rowObj[`${c.label}_Pct`] = r.percentages[c.code];
        }
        mxRows.push(rowObj);
      }
    }
    appendSheet(wb, 'Matrix_Summary', mxRows, false);
  }

  // 7e. Women_Empowerment_Index (Sitapur form only, when scored respondents exist!)
  if (inc.empowermentIndex && hasSitapurEmpowermentVars(Array.from(qDefMap.keys()))) {
    const wei = computeSitapurEmpowermentScores(effectiveAnswersList);
    if (wei.scoredCount > 0) {
      const weiRows: Array<Record<string, unknown>> = [];
      wei.scoresByIndex.forEach((sc, idx) => {
        if (!sc) return;
        const r = responses[idx];
        weiRows.push({
          Survey_ID: r.surveyId,
          Respondent_ID: anonymize ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId,
          WEI_Score_0_100: sc.score,
          Level: sc.level,
          Economic_Digital_Pct: sc.economicPct,
          Savings_Pct: sc.savingsPct,
          Socio_Decisional_Pct: sc.socialPct,
          Answered_Indicators: sc.answeredIndicators,
        });
      });
      appendSheet(wb, 'Women_Empowerment_Index', weiRows, false);
    }
  }

  // 8. Cross_Tabulation (readable option labels!)
  if (inc.crossTab) {
    const rowVar = options.crossTabRowVar || categoricalVars[0];
    const colVar = options.crossTabColVar || categoricalVars[1];
    const ctRows: Array<Record<string, unknown>> = [];
    if (rowVar && colVar && rowVar !== colVar) {
      const rQ = qDefMap.get(rowVar);
      const cQ = qDefMap.get(colVar);
      const ct = computeCrossTab(
        effectiveAnswersList.map((a) => (a[rowVar] === undefined || a[rowVar] === null || a[rowVar] === '' ? '' : formatOptionLabel(rQ, a[rowVar]))),
        effectiveAnswersList.map((a) => (a[colVar] === undefined || a[colVar] === null || a[colVar] === '' ? '' : formatOptionLabel(cQ, a[colVar])))
      );
      if (ct) {
        for (let i = 0; i < ct.rowLabels.length; i++) {
          const obj: Record<string, unknown> = { [`${rowVar} \\ ${colVar}`]: ct.rowLabels[i] };
          for (let j = 0; j < ct.colLabels.length; j++) {
            obj[ct.colLabels[j]] = ct.observed[i][j];
          }
          obj.Row_Total = ct.rowTotals[i];
          ctRows.push(obj);
        }
        const totObj: Record<string, unknown> = { [`${rowVar} \\ ${colVar}`]: 'TOTAL' };
        for (let j = 0; j < ct.colLabels.length; j++) totObj[ct.colLabels[j]] = ct.colTotals[j];
        totObj.Row_Total = ct.grandTotal;
        ctRows.push(totObj);
        ctRows.push({
          [`${rowVar} \\ ${colVar}`]: 'Chi-Square Test',
          [ct.colLabels[0] || 'Stat']: `χ² = ${ct.chiSquare ?? 'N/A'}, df = ${ct.df}, p = ${ct.pValue ?? 'N/A'}, Cramér's V = ${ct.cramersV ?? 'N/A'}`,
        });
      }
    }
    appendSheet(wb, 'Cross_Tabulation', ctRows, !cleanWorkbook);
  }

  // 9. Statistical_Analysis (concise metadata + Kaun sa Data / Kyu / Kaise methodology table)
  if (inc.statisticalAnalysis) {
    const metaRows: Array<Record<string, unknown>> = [
      { Metric: 'Project Title', Value: project.title, Why_Done: '', How_Done: '' },
      { Metric: 'Project Code', Value: project.code, Why_Done: '', How_Done: '' },
      { Metric: 'Total Observations Exported', Value: responses.length, Why_Done: '', How_Done: '' },
      { Metric: 'Missing Value Policy', Value: 'Blank/null kept distinct from zero. Excluded pairwise in statistics.', Why_Done: 'Prevent skewing averages with false zeros', How_Done: 'Pairwise exclusion' },
      { Metric: 'Anonymization Applied', Value: anonymize ? 'YES (Personal identifiers redacted)' : 'NO (Full identifiers included)', Why_Done: 'Protect respondent privacy', How_Done: 'Mask PII vars & blur GPS when ON' },
      { Metric: 'Generated At', Value: new Date().toISOString(), Why_Done: '', How_Done: '' },
    ];
    if (project.studyArea) metaRows.splice(2, 0, { Metric: 'Study Area', Value: project.studyArea, Why_Done: '', How_Done: '' });
    if (project.methodology) metaRows.splice(3, 0, { Metric: 'Methodology', Value: project.methodology, Why_Done: '', How_Done: '' });
    if (project.samplingTechnique) metaRows.splice(4, 0, { Metric: 'Sampling Technique', Value: project.samplingTechnique, Why_Done: '', How_Done: '' });

    const noteList = [
      buildOverviewNote({
        totalRecords: responses.length,
        numericCount: numericVars.length,
        categoricalCount: categoricalVars.length,
        multiCount: multiQs.length,
        rankingCount: rankingQs.length,
        matrixCount: matrixQs.length,
        lang: 'en',
      }),
      ...(numericVars.length > 0
        ? [buildDescriptiveNote({ variablesText: numericVars.join(', '), validN: responses.length, missingCount: 0, missingStrategy: 'exclude', lang: 'en' })]
        : []),
      ...(categoricalVars.length > 0
        ? [buildFrequencyNote({ variablesText: categoricalVars.join(', '), validN: responses.length, missingCount: 0, lang: 'en' })]
        : []),
      ...(multiQs.length > 0
        ? [buildMultiSelectNote({ variablesText: multiQs.map((q) => q.variableName).join(', '), validRespondents: responses.length, totalSelections: 0, lang: 'en' })]
        : []),
      ...(rankingQs.length > 0
        ? [buildRankingNote({ variablesText: rankingQs.map((q) => q.variableName).join(', '), validN: responses.length, rankCount: Math.max(...rankingQs.map((q) => q.options?.length || 1)), lang: 'en' })]
        : []),
      ...(matrixQs.length > 0
        ? [buildMatrixNote({ variablesText: matrixQs.map((q) => q.variableName).join(', '), validRecords: responses.length, rowCount: matrixQs[0].matrixRows?.length || 0, colCount: matrixQs[0].matrixCols?.length || 0, lang: 'en' })]
        : []),
      ...(hasSitapurEmpowermentVars(Array.from(qDefMap.keys()))
        ? [buildWeiNote({ scoredCount: responses.length, excludedInsufficient: 0, lang: 'en' })]
        : []),
      ...(categoricalVars.length >= 2
        ? [buildCrossTabNote({ rowLabel: categoricalVars[0], colLabel: categoricalVars[1], validN: responses.length, hasChiSq: true, lang: 'en' })]
        : []),
    ];
    for (const n of noteList) {
      metaRows.push({
        Metric: n.title.replace(/^Methodology Note:\s*/i, ''),
        Value: n.dataUsed,
        Why_Done: n.whyDone,
        How_Done: n.howDone,
      });
    }
    appendSheet(wb, 'Statistical_Analysis', metaRows, true);
  }

  // 10. Charts (skip completely when no village data exists in clean mode!)
  if (inc.chartsData && (!cleanWorkbook || hasVillages)) {
    const chartRows = buildGeoSummary('village', 'Village').map((r) => ({
      Village: r.Unit,
      Survey_Count: r.Total_Records,
      Approved_Count: r.Approved,
    }));
    appendSheet(wb, 'Charts', chartRows, !cleanWorkbook);
  }

  // 11. Codebook (clean, readable codes & readable conditional logic!)
  if (inc.codebook) {
    const cbRows: Array<Record<string, unknown>> = [];
    for (const v of scopedVersions) {
      for (const q of v.questions) {
        if (q.type === 'section_heading' || q.type === 'info_text') continue;
        cbRows.push({
          Version: `v${v.versionNumber}.0`,
          Variable_Name: q.variableName,
          Question_Type: q.type,
          Label_EN: q.label,
          Label_HI: q.labelHi || null,
          Unit: q.unit || null,
          Required: q.required ? 'Yes' : 'No',
          Min: q.min ?? null,
          Max: q.max ?? null,
          Formula: q.formula || null,
          Answer_Codes: q.options ? q.options.map((o) => `${o.code}=${o.label}`).join('; ') : null,
          Personal_Identifier: q.isPersonalIdentifier ? 'Yes' : 'No',
          Conditional_Logic: formatReadableCondition(q),
          Repeating_Group_Sheet: q.repeatGroupKey || null,
        });
      }
    }
    appendSheet(wb, 'Codebook', cbRows, !cleanWorkbook);
  }

  // 12. Data_Quality_Report (skip when 0 real issues in clean mode!)
  if (inc.qualityReport) {
    const qa = runDataQualityAudit(project.id, responses, versionsMap);
    const projectUsesGeo = geoUnits.length > 0 || responses.some((r) => Object.keys(r.geoPath || {}).length > 0);
    const relevantIssues = cleanWorkbook && !projectUsesGeo
      ? qa.issues.filter((i: DataQualityIssue) => i.ruleType !== 'geo_mismatch')
      : qa.issues;
    const qaRows: Array<Record<string, unknown>> = relevantIssues.map((i: DataQualityIssue) => ({
      Survey_ID: i.surveyId,
      Rule_Type: i.ruleType,
      Severity: i.severity,
      Field: i.field || null,
      Issue_Message: i.message,
      Current_Value: i.currentValue !== undefined ? String(i.currentValue) : null,
      Suggested_Value: i.suggestedValue !== undefined ? String(i.suggestedValue) : null,
      Status: i.status,
    }));
    appendSheet(wb, 'Data_Quality_Report', qaRows, !cleanWorkbook);
  }

  // 13. Sampling_Summary (skip placeholder when no sampling plan saved in clean mode!)
  if (inc.samplingSummary && (!cleanWorkbook || Boolean(samplingPlan?.allocations?.length))) {
    const sRows: Array<Record<string, unknown>> = [];
    if (samplingPlan?.allocations?.length) {
      for (const alloc of samplingPlan.allocations) {
        const actual = responses.filter(
          (r) =>
            r.primaryGeoUnitId === alloc.geoUnitId ||
            Object.values(r.geoPath || {}).some((g) => g.unitId === alloc.geoUnitId)
        ).length;
        sRows.push({
          Level: alloc.levelName,
          Geo_Code: alloc.geoUnitCode,
          Geo_Unit: alloc.geoUnitName,
          Population: alloc.population ?? null,
          Planned_Sample: alloc.plannedSample,
          Actual_Sample: actual,
          Remaining: Math.max(0, alloc.plannedSample - actual),
          Completion_Pct: alloc.plannedSample > 0 ? Math.round((actual / alloc.plannedSample) * 1000) / 10 : 0,
        });
      }
    } else if (!cleanWorkbook) {
      sRows.push({
        Note: 'No explicit sampling allocation saved yet.',
        Target_Sample_Size: project.targetSampleSize,
        Actual_Sample_Size: responses.length,
      });
    }
    appendSheet(wb, 'Sampling_Summary', sRows, !cleanWorkbook);
  }

  // 14. Investigator_Summary (skip in clean mode when only 1 investigator collected all records)
  if (inc.investigatorSummary) {
    const invMap = new Map<string, SurveyResponse[]>();
    for (const r of responses) {
      const k = anonymize ? r.investigatorId : `${r.investigatorName} (${r.investigatorId})`;
      const list = invMap.get(k) || [];
      list.push(r);
      invMap.set(k, list);
    }
    if (!cleanWorkbook || invMap.size > 1) {
      const invRows = Array.from(invMap.entries()).map(([inv, list]) => ({
        Investigator: inv,
        Total_Collected: list.length,
        Approved: list.filter((x) => x.status === 'approved').length,
        Submitted: list.filter((x) => x.status === 'submitted').length,
        Under_Review: list.filter((x) => x.status === 'under_review').length,
        Returned: list.filter((x) => x.status === 'returned').length,
        Draft: list.filter((x) => x.status === 'draft').length,
        Avg_Duration_Sec: (() => {
          const durs = list.map((x) => x.durationSeconds).filter((d): d is number => typeof d === 'number' && d > 0);
          return durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
        })(),
      }));
      appendSheet(wb, 'Investigator_Summary', invRows, !cleanWorkbook);
    }
  }

  // Linked Repeating Group Sheets (only non-empty groups!)
  if (inc.repeatingGroups) {
    const groupBuckets = new Map<string, Array<Record<string, unknown>>>();
    for (const r of responses) {
      if (!r.repeatingData) continue;
      for (const [groupKey, records] of Object.entries(r.repeatingData)) {
        if (!Array.isArray(records) || records.length === 0) continue;
        const bucket = groupBuckets.get(groupKey) || [];
        records.forEach((rec, idx) => {
          const row: Record<string, unknown> = {
            Survey_ID: r.surveyId,
            Household_ID: r.householdId || null,
            Respondent_ID: anonymize ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId,
            Record_Index: idx + 1,
          };
          for (const [fk, fv] of Object.entries(rec)) {
            if (anonymize && /name|phone|mobile/i.test(fk)) continue;
            row[fk] = formatRawCellValue(fv);
          }
          bucket.push(row);
        });
        groupBuckets.set(groupKey, bucket);
      }
    }
    for (const [groupKey, rows] of groupBuckets.entries()) {
      appendSheet(wb, groupKey, rows, false);
    }
  }

  // Dedicated Multi-Category Livestock Excel Sheets (ONLY when livestock rows actually exist, or forced by Livestock-only export!)
  const shouldIncludeLivestock = options.includeSheets?.livestockSheets !== false;
  if (shouldIncludeLivestock) {
    let lRecs: LivestockRecord[] = options.livestockRecords ? [...options.livestockRecords] : [];
    if (lRecs.length === 0) {
      for (const r of responses) {
        const legacy = r.repeatingData?.Livestock_Records;
        if (Array.isArray(legacy) && legacy.length > 0) {
          lRecs.push(
            ...convertLegacyRepeatToLivestockRecords(legacy, {
              projectId: project.id,
              responseId: r.id,
              surveyId: r.surveyId,
              householdId: r.householdId || r.surveyId,
              respondentId: r.respondentId,
              blockId: r.geoPath?.block?.unitId,
              blockCode: r.geoPath?.block?.code,
              blockName: r.geoPath?.block?.name,
              villageId: r.geoPath?.village?.unitId,
              villageCode: r.geoPath?.village?.code,
              villageName: r.geoPath?.village?.name,
              createdAt: r.startedAt || r.updatedAt,
            })
          );
        }
      }
    }

    const respIdSet = new Set(responses.map((r) => r.id));
    lRecs = lRecs.filter((lr) => respIdSet.has(lr.responseId));
    if (options.selectedLivestockCategories && options.selectedLivestockCategories.length > 0) {
      const allowed = new Set(options.selectedLivestockCategories.map((c) => c.toLowerCase()));
      lRecs = lRecs.filter((lr) => allowed.has(lr.categoryCode.toLowerCase()));
    }
    const indAnis = (options.individualAnimals || []).filter((a) => respIdSet.has(a.responseId));

    if (lRecs.length > 0 || forceLivestockSheets) {
      const toDetailRow = (lr: LivestockRecord) => ({
        Survey_ID: lr.surveyId,
        Household_ID: lr.householdId,
        Respondent_ID: anonymize ? `ANON-${lr.surveyId.slice(-6)}` : lr.respondentId,
        Block_Code: lr.blockCode || null,
        Block_Name: lr.blockName || null,
        Village_Code: lr.villageCode || null,
        Village_Name: lr.villageName || null,
        Category: lr.categoryName,
        Entry_Mode: lr.entryMode,
        Total_Count: lr.totalCount,
        Male_Count: lr.maleCount ?? null,
        Female_Count: lr.femaleCount ?? null,
        Indigenous_Count: lr.indigenousCount ?? null,
        Indigenous_Breed: lr.indigenousBreed || null,
        Crossbred_Count: lr.crossbredCount ?? null,
        Crossbred_Breed: lr.crossbredBreed || null,
        Age_Young: lr.ageYoungCount ?? null,
        Age_Adult: lr.ageAdultCount ?? null,
        Age_Old: lr.ageOldCount ?? null,
        Daily_Milk_Liters: lr.dailyMilkLiters ?? null,
        Purpose: lr.purposeText || (lr.purpose || []).join(', ') || null,
        Subset_Of_Parent_Total: lr.includedInParentTotal ? 'Yes (Excluded from sum)' : 'No',
        Notes: lr.notes || null,
      });

      const hhMap = new Map<string, { resp: SurveyResponse; recs: LivestockRecord[] }>();
      for (const r of responses) hhMap.set(r.id, { resp: r, recs: [] });
      for (const lr of lRecs) {
        const b = hhMap.get(lr.responseId);
        if (b) b.recs.push(lr);
      }

      const hhSummaryRows = Array.from(hhMap.values()).map(({ resp, recs }) => {
        const method = resp.answers?.livestock_counting_method === 'young_inside_parent' ? 'young_inside_parent' : 'separate_categories';
        const st = computeLivestockSummary(recs, method);
        return {
          Survey_ID: resp.surveyId,
          Household_ID: resp.householdId || resp.surveyId,
          Respondent_ID: anonymize ? `ANON-${resp.surveyId.slice(-6)}` : resp.respondentId,
          Block: resp.geoPath?.block?.name || null,
          Village: resp.geoPath?.village?.name || null,
          Owns_Livestock: resp.answers?.owns_livestock || (recs.length > 0 ? 'Yes' : 'No'),
          Counting_Method: method,
          Categories_Selected: recs.map((x) => x.categoryName).join(', ') || 'None',
          Cows: st.totalCows,
          Buffaloes: st.totalBuffaloes,
          Ox_Bull: st.totalOxBull,
          Calves: st.totalCalves,
          Heifers: st.totalHeifers,
          Goats: st.totalGoats,
          Sheep: st.totalSheep,
          Pigs: st.totalPigs,
          Poultry: st.totalPoultry,
          Other: st.totalOther,
          Excluded_Young_Subset: st.excludedYoungCount,
          Total_Livestock: st.totalLivestock,
          Male_Total: st.totalMale,
          Female_Total: st.totalFemale,
          Daily_Milk_Liters: st.totalDailyMilkLiters,
        };
      });

      appendSheet(wb, 'Household_Livestock_Summary', hhSummaryRows, true);
      appendSheet(wb, 'Cow_Details', lRecs.filter((x) => x.categoryCode === 'cow').map(toDetailRow), forceLivestockSheets);
      appendSheet(wb, 'Buffalo_Details', lRecs.filter((x) => x.categoryCode === 'buffalo').map(toDetailRow), forceLivestockSheets);
      appendSheet(wb, 'Goat_Details', lRecs.filter((x) => x.categoryCode === 'goat').map(toDetailRow), forceLivestockSheets);
      appendSheet(wb, 'Sheep_Details', lRecs.filter((x) => x.categoryCode === 'sheep').map(toDetailRow), forceLivestockSheets);
      appendSheet(
        wb,
        'Other_Livestock',
        lRecs.filter((x) => !['cow', 'buffalo', 'goat', 'sheep'].includes(x.categoryCode)).map(toDetailRow),
        forceLivestockSheets
      );
      appendSheet(
        wb,
        'Total_Livestock_By_Household',
        hhSummaryRows.map((row) => ({
          Household_ID: row.Household_ID,
          Survey_ID: row.Survey_ID,
          Block: row.Block,
          Village: row.Village,
          Cow: row.Cows,
          Buffalo: row.Buffaloes,
          Goat: row.Goats,
          Sheep: row.Sheep,
          Calf: row.Calves,
          Heifer: row.Heifers,
          Ox_Bull: row.Ox_Bull,
          Pig: row.Pigs,
          Poultry: row.Poultry,
          Other: row.Other,
          Total_Livestock: row.Total_Livestock,
          Counting_Method: row.Counting_Method,
        })),
        true
      );

      const buildGeoLivestock = (key: 'blockName' | 'villageName', label: string) => {
        const gMap = new Map<string, { hhIds: Set<string>; recs: LivestockRecord[] }>();
        for (const lr of lRecs) {
          const g = lr[key] || `Unassigned ${label}`;
          const entry = gMap.get(g) || { hhIds: new Set<string>(), recs: [] };
          entry.hhIds.add(lr.householdId);
          entry.recs.push(lr);
          gMap.set(g, entry);
        }
        return Array.from(gMap.entries()).map(([unitName, { hhIds, recs }]) => {
          const st = computeLivestockSummary(recs, 'separate_categories');
          return {
            [label]: unitName,
            Households_With_Livestock: hhIds.size,
            Cows: st.totalCows,
            Buffaloes: st.totalBuffaloes,
            Ox_Bull: st.totalOxBull,
            Calves: st.totalCalves,
            Heifers: st.totalHeifers,
            Goats: st.totalGoats,
            Sheep: st.totalSheep,
            Pigs: st.totalPigs,
            Poultry: st.totalPoultry,
            Other: st.totalOther,
            Male_Total: st.totalMale,
            Female_Total: st.totalFemale,
            Total_Livestock: st.totalLivestock,
            Daily_Milk_Liters: st.totalDailyMilkLiters,
          };
        });
      };

      if (!cleanWorkbook || hasBlocks || forceLivestockSheets) {
        appendSheet(wb, 'Block_Wise_Livestock', buildGeoLivestock('blockName', 'Block'), forceLivestockSheets);
      }
      if (!cleanWorkbook || hasVillages || forceLivestockSheets) {
        appendSheet(wb, 'Village_Wise_Livestock', buildGeoLivestock('villageName', 'Village'), forceLivestockSheets);
      }

      if (indAnis.length > 0) {
        appendSheet(
          wb,
          'Individual_Animal_Records',
          indAnis.map((a) => ({
            Survey_ID: a.surveyId,
            Household_ID: a.householdId,
            Respondent_ID: anonymize ? `ANON-${a.surveyId.slice(-6)}` : a.respondentId,
            Block: a.blockName || null,
            Village: a.villageName || null,
            Category: a.categoryName,
            Animal_Tag: a.animalTag || null,
            Sex: a.sex,
            Breed_Type: a.breedType,
            Breed_Name: a.breedName || null,
            Age_Months: a.ageMonths ?? null,
            Age_Group: a.ageGroup || null,
            Lactation_Status: a.lactationStatus || null,
            Daily_Milk_Liters: a.dailyMilkLiters ?? null,
            Purpose: a.purpose || null,
            Health_Status: a.healthStatus || null,
            Notes: a.notes || null,
          })),
          false
        );
      }
    }
  }

  // Fallback guarantee: Excel requires at least 1 sheet
  if (wb.SheetNames.length === 0) {
    appendSheet(wb, 'Raw_Data', [{ Note: 'No matching records to export.' }], true);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = options.filename || `${project.code}_Research_Workbook_${stamp}${anonymize ? '_ANONYMIZED' : ''}.xlsx`;
  return { workbook: wb, fileName };
}

export function downloadExcelWorkbook(options: ExcelExportOptions): { fileName: string; sheetNames: string[] } {
  const { workbook, fileName } = generateResearchExcelWorkbook(options);
  const arrayBuf = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([arrayBuf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerFileDownload(blob, fileName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return { fileName, sheetNames: workbook.SheetNames };
}

export function generateCsvContent(
  project: ResearchProject,
  responses: SurveyResponse[],
  versions: QuestionnaireVersion[],
  anonymize = false,
  useCleaned = true,
  selectedVariables?: string[]
): string {
  const scopedVersions = getScopedVersions(responses, versions);
  const rows = buildFlatRows(responses, scopedVersions, project, useCleaned, anonymize, selectedVariables, true);
  if (rows.length === 0) return '';
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const lines = [headers.map((h) => sanitizeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => sanitizeCsvCell(row[h])).join(','));
  }
  return '\uFEFF' + lines.join('\r\n'); // BOM ensures crisp UTF-8 Hindi Devanagari display in Excel!
}

export function generateGeoJson(
  project: ResearchProject,
  responses: SurveyResponse[],
  versions: QuestionnaireVersion[],
  anonymize = false
) {
  const piiVars = getPersonalIdentifierVars(versions);
  const features = responses
    .filter((r) => typeof r.lat === 'number' && typeof r.lng === 'number' && Number.isFinite(r.lat) && Number.isFinite(r.lng))
    .map((r) => {
      const lat = anonymize ? Math.round(r.lat! * 100) / 100 : r.lat!;
      const lng = anonymize ? Math.round(r.lng! * 100) / 100 : r.lng!;
      const ans = getEffectiveAnswers(r);
      const safeAns: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(ans)) {
        if (anonymize && piiVars.has(k)) continue;
        safeAns[k] = v;
      }
      const geoProps: Record<string, unknown> = {};
      for (const lvl of project.hierarchyLevels) {
        if (r.geoPath?.[lvl.id]) {
          geoProps[`${lvl.id}_code`] = r.geoPath[lvl.id].code;
          geoProps[`${lvl.id}_name`] = r.geoPath[lvl.id].name;
        }
      }
      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [lng, lat], // RFC 7946: [longitude, latitude]
        },
        properties: {
          survey_id: r.surveyId,
          project_code: project.code,
          respondent_id: anonymize ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId,
          household_id: r.householdId || null,
          survey_date: r.surveyDate,
          status: r.status,
          accuracy_m: r.accuracy ?? null,
          version: r.versionNumber,
          is_synthetic_test: Boolean(r.isSyntheticTest),
          ...geoProps,
          ...safeAns,
        },
      };
    });

  return {
    type: 'FeatureCollection' as const,
    name: `${project.code}_Survey_Points`,
    crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
    features,
  };
}

/**
 * Reliable cross-platform download helper:
 * 1. Inside native Capacitor Android WebView: writes to Cache/Documents & opens native Share/Save dialog
 * 2. On standard desktop & mobile browsers: triggers standard Blob URL anchor download
 */
export function triggerFileDownload(content: string | Blob, fileName: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });

  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const base64 = String(reader.result || '').split(',')[1] || '';
        const { Filesystem, Directory } = await import('@capacitor/filesystem');
        const { Share } = await import('@capacitor/share');
        const saved = await Filesystem.writeFile({
          path: fileName,
          data: base64,
          directory: Directory.Cache,
        });
        await Share.share({
          title: fileName,
          url: saved.uri,
          dialogTitle: `Save or Share ${fileName}`,
        });
      } catch (err) {
        console.warn('Native share fallback failed, trying anchor download:', err);
        anchorDownload(blob, fileName);
      }
    };
    reader.readAsDataURL(blob);
    return;
  }

  anchorDownload(blob, fileName);
}

function anchorDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 4000);
}

export function downloadGeoUnitTemplateExcel(project: ResearchProject) {
  const sampleRows = project.hierarchyLevels.slice(0, 4).map((lvl, idx) => ({
    Level_ID: lvl.id,
    Code: `${lvl.codePrefix}-0${idx + 1}`,
    Name_EN: `Sample ${lvl.name}`,
    Name_HI: lvl.nameHi || '',
    Parent_Code: idx === 0 ? '' : `${project.hierarchyLevels[idx - 1].codePrefix}-0${idx}`,
    Latitude: idx === 2 ? 26.85 : '',
    Longitude: idx === 2 ? 80.95 : '',
    Population: idx === 2 ? 2500 : '',
  }));
  const wb = XLSX.utils.book_new();
  appendSheet(wb, 'GeoUnits_Import', sampleRows, true);
  XLSX.writeFile(wb, `${project.code}_GeoUnits_Template.xlsx`);
}

export async function parseGeoUnitsFromExcel(file: File): Promise<Array<{
  levelId: string;
  code: string;
  name: string;
  nameHi?: string;
  parentCode?: string;
  lat?: number;
  lng?: number;
  population?: number;
}>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  return rows
    .filter((r) => String(r.Code || r.code || '').trim() && String(r.Name_EN || r.Name || r.name || '').trim())
    .map((r) => {
      const latRaw = r.Latitude ?? r.lat;
      const lngRaw = r.Longitude ?? r.lng;
      const popRaw = r.Population ?? r.population;
      return {
        levelId: String(r.Level_ID || r.level_id || r.Level || 'village').trim().toLowerCase(),
        code: String(r.Code || r.code).trim(),
        name: String(r.Name_EN || r.Name || r.name).trim(),
        nameHi: String(r.Name_HI || r.name_hi || '').trim() || undefined,
        parentCode: String(r.Parent_Code || r.parent_code || '').trim() || undefined,
        lat: latRaw !== '' && Number.isFinite(Number(latRaw)) ? Number(latRaw) : undefined,
        lng: lngRaw !== '' && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : undefined,
        population: popRaw !== '' && Number.isFinite(Number(popRaw)) ? Number(popRaw) : undefined,
      };
    });
}
