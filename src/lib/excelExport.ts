import * as XLSX from 'xlsx';
import type {
  DataQualityIssue,
  GeoUnit,
  IndividualAnimalRecord,
  LivestockRecord,
  QuestionnaireVersion,
  ResearchProject,
  SamplingPlan,
  SurveyResponse,
} from '../types';
import { getEffectiveAnswers, runDataQualityAudit } from './dataQuality';
import { computeCrossTab, computeDescriptive, computeFrequency, isNumericValueLike } from './exportStatsBridge';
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
  };
  selectedVariables?: string[];
  crossTabRowVar?: string;
  crossTabColVar?: string;
  filename?: string;
}

function getPersonalIdentifierVars(versions: QuestionnaireVersion[]): Set<string> {
  const s = new Set<string>();
  for (const v of versions) {
    for (const q of v.questions) {
      if (q.isPersonalIdentifier) s.add(q.variableName);
    }
  }
  return s;
}

function formatCellValue(v: unknown): string | number | null {
  if (v === undefined || v === null || v === '') return null; // Keep missing separate from zero!
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.join('; ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function autoFitColumns(rows: Array<Record<string, unknown>>): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((k) => {
    let maxLen = k.length;
    for (let i = 0; i < Math.min(rows.length, 200); i++) {
      const v = rows[i][k];
      if (v !== null && v !== undefined) {
        maxLen = Math.max(maxLen, String(v).length);
      }
    }
    return { wch: Math.min(48, Math.max(10, maxLen + 2)) };
  });
}

function appendSheet(wb: XLSX.WorkBook, rawName: string, rows: Array<Record<string, unknown>>) {
  const safeName = rawName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
  const safeRows = rows.length > 0 ? rows : [{ Note: 'No records available for this sheet' }];
  const ws = XLSX.utils.json_to_sheet(safeRows, { skipHeader: false });
  ws['!cols'] = autoFitColumns(safeRows);
  XLSX.utils.book_append_sheet(wb, ws, safeName);
}

function buildFlatRows(
  responses: SurveyResponse[],
  versions: QuestionnaireVersion[],
  project: ResearchProject,
  useCleaned: boolean,
  anonymize: boolean,
  selectedVariables?: string[]
): Array<Record<string, unknown>> {
  const piiVars = getPersonalIdentifierVars(versions);
  const allVars: string[] = [];
  const seen = new Set<string>();

  for (const v of versions) {
    for (const q of v.questions) {
      if (
        ['section_heading', 'info_text', 'household_members', 'livestock_records', 'agricultural_records', 'multiple_observations', 'repeating_group'].includes(q.type)
      ) {
        continue;
      }
      if (!seen.has(q.variableName)) {
        seen.add(q.variableName);
        allVars.push(q.variableName);
      }
    }
  }
  for (const r of responses) {
    const src = useCleaned ? getEffectiveAnswers(r) : r.answers;
    for (const k of Object.keys(src)) {
      if (!seen.has(k)) {
        seen.add(k);
        allVars.push(k);
      }
    }
  }

  const finalVars = selectedVariables && selectedVariables.length > 0
    ? allVars.filter((v) => selectedVariables.includes(v))
    : allVars;

  return responses.map((r) => {
    const row: Record<string, unknown> = {
      Survey_ID: r.surveyId,
      Project_Code: project.code,
      Questionnaire_Version: `v${r.versionNumber}.0`,
      Respondent_ID: anonymize ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId,
      Household_ID: r.householdId || null,
      Survey_Date: r.surveyDate,
      Survey_Time: r.surveyTime,
      Investigator_ID: r.investigatorId,
      Investigator_Name: anonymize ? 'Redacted' : r.investigatorName,
      Status: r.status,
      Is_Synthetic_Test: r.isSyntheticTest ? 'Yes' : 'No',
    };

    for (const lvl of project.hierarchyLevels) {
      const entry = r.geoPath?.[lvl.id];
      if (entry) {
        row[`${lvl.name.replace(/\s+/g, '_')}_Code`] = entry.code;
        row[`${lvl.name.replace(/\s+/g, '_')}_Name`] = entry.name;
      }
    }

    row.Latitude = anonymize && r.lat !== undefined ? Math.round(r.lat * 100) / 100 : r.lat ?? null;
    row.Longitude = anonymize && r.lng !== undefined ? Math.round(r.lng * 100) / 100 : r.lng ?? null;
    row.GPS_Accuracy_m = r.accuracy ?? null;

    const src = useCleaned ? getEffectiveAnswers(r) : r.answers;
    for (const vName of finalVars) {
      if (anonymize && piiVars.has(vName)) continue;
      row[vName] = formatCellValue(src[vName]);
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
    ...(options.includeSheets || {}),
  };

  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: project.title,
    Subject: project.topic,
    Author: 'KumarAmit Data Collection Tool',
    CreatedDate: new Date(),
  };

  const versionsMap = new Map(versions.map((v) => [v.id, v]));
  const latestVersion = [...versions].sort((a, b) => b.versionNumber - a.versionNumber)[0];

  // Collect numeric & categorical variables from latest schema
  const numericVars: string[] = [];
  const categoricalVars: string[] = [];
  const piiVars = getPersonalIdentifierVars(versions);

  if (latestVersion) {
    for (const q of latestVersion.questions) {
      if (anonymize && piiVars.has(q.variableName)) continue;
      if (selectedVariables && selectedVariables.length > 0 && !selectedVariables.includes(q.variableName)) continue;
      if (['integer', 'decimal', 'calculated', 'rating_scale', 'linear_scale'].includes(q.type)) {
        numericVars.push(q.variableName);
      } else if (['single_choice', 'dropdown', 'yes_no'].includes(q.type)) {
        categoricalVars.push(q.variableName);
      }
    }
  }

  // 1. Raw_Data
  if (inc.rawData) {
    appendSheet(wb, 'Raw_Data', buildFlatRows(responses, versions, project, false, anonymize, selectedVariables));
  }

  // 2. Cleaned_Data
  if (inc.cleanedData) {
    appendSheet(wb, 'Cleaned_Data', buildFlatRows(responses, versions, project, true, anonymize, selectedVariables));
  }

  // 3. Geographical_Information
  if (inc.geoInfo) {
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
    appendSheet(wb, 'Geographical_Information', geoRows);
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
      for (const nv of numericVars.slice(0, 6)) {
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

  // 4. Block_Wise_Summary
  if (inc.blockSummary) {
    appendSheet(wb, 'Block_Wise_Summary', buildGeoSummary('block', 'Block'));
  }

  // 5. Village_Wise_Summary
  if (inc.villageSummary) {
    appendSheet(wb, 'Village_Wise_Summary', buildGeoSummary('village', 'Village'));
  }

  // 6. Frequency_Distribution
  if (inc.frequency) {
    const freqRows: Array<Record<string, unknown>> = [];
    for (const cv of categoricalVars) {
      const res = computeFrequency(responses.map((r) => getEffectiveAnswers(r)[cv]));
      for (const f of res.rows) {
        freqRows.push({
          Variable: cv,
          Category: f.category,
          Frequency: f.frequency,
          Total_Percent: f.percentage,
          Valid_Percent: f.validPercentage,
          Cumulative_Percent: f.cumulativePercentage,
          Missing_Count: res.missingCount,
        });
      }
    }
    appendSheet(wb, 'Frequency_Distribution', freqRows);
  }

  // 7. Descriptive_Statistics
  if (inc.descriptive) {
    const descRows: Array<Record<string, unknown>> = [];
    for (const nv of numericVars) {
      const st = computeDescriptive(responses.map((r) => getEffectiveAnswers(r)[nv]), 'exclude');
      if (!st) continue;
      descRows.push({
        Variable: nv,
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
    appendSheet(wb, 'Descriptive_Statistics', descRows);
  }

  // 8. Cross_Tabulation
  if (inc.crossTab) {
    const rowVar = options.crossTabRowVar || categoricalVars[0];
    const colVar = options.crossTabColVar || categoricalVars[1];
    const ctRows: Array<Record<string, unknown>> = [];
    if (rowVar && colVar && rowVar !== colVar) {
      const ct = computeCrossTab(
        responses.map((r) => getEffectiveAnswers(r)[rowVar]),
        responses.map((r) => getEffectiveAnswers(r)[colVar])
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
    appendSheet(wb, 'Cross_Tabulation', ctRows);
  }

  // 9. Statistical_Analysis (metadata & methodology note)
  if (inc.statisticalAnalysis) {
    const metaRows: Array<Record<string, unknown>> = [
      { Metric: 'Project Title', Value: project.title },
      { Metric: 'Project Code', Value: project.code },
      { Metric: 'Study Area', Value: project.studyArea },
      { Metric: 'Methodology', Value: project.methodology },
      { Metric: 'Sampling Technique', Value: project.samplingTechnique },
      { Metric: 'Total Observations Exported', Value: responses.length },
      { Metric: 'Missing Value Policy', Value: 'Kept distinct from zero (blank/null). Excluded pairwise in descriptive & inferential tests.' },
      { Metric: 'Anonymization Applied', Value: anonymize ? 'YES (Personal identifiers redacted)' : 'NO (Full identifiers included)' },
      { Metric: 'Generated By', Value: 'KumarAmit Data Collection Tool (Zero-Cost Local Engine)' },
      { Metric: 'Generated At', Value: new Date().toISOString() },
    ];
    appendSheet(wb, 'Statistical_Analysis', metaRows);
  }

  // 10. Charts_Data
  if (inc.chartsData) {
    const chartRows = buildGeoSummary('village', 'Village').map((r) => ({
      Village: r.Unit,
      Survey_Count: r.Total_Records,
      Approved_Count: r.Approved,
    }));
    appendSheet(wb, 'Charts', chartRows);
  }

  // 11. Codebook
  if (inc.codebook) {
    const cbRows: Array<Record<string, unknown>> = [];
    for (const v of versions) {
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
          Conditional_Logic: q.condition?.rules?.length ? JSON.stringify(q.condition) : null,
          Repeating_Group_Sheet: q.repeatGroupKey || null,
        });
      }
    }
    appendSheet(wb, 'Codebook', cbRows);
  }

  // 12. Data_Quality_Report
  if (inc.qualityReport) {
    const qa = runDataQualityAudit(project.id, responses, versionsMap);
    const qaRows: Array<Record<string, unknown>> = qa.issues.map((i: DataQualityIssue) => ({
      Survey_ID: i.surveyId,
      Rule_Type: i.ruleType,
      Severity: i.severity,
      Field: i.field || null,
      Issue_Message: i.message,
      Current_Value: i.currentValue !== undefined ? String(i.currentValue) : null,
      Suggested_Value: i.suggestedValue !== undefined ? String(i.suggestedValue) : null,
      Status: i.status,
    }));
    appendSheet(wb, 'Data_Quality_Report', qaRows);
  }

  // 13. Sampling_Summary
  if (inc.samplingSummary) {
    const sRows: Array<Record<string, unknown>> = [];
    if (samplingPlan) {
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
    } else {
      sRows.push({
        Note: 'No explicit sampling allocation saved yet.',
        Target_Sample_Size: project.targetSampleSize,
        Actual_Sample_Size: responses.length,
      });
    }
    appendSheet(wb, 'Sampling_Summary', sRows);
  }

  // 14. Investigator_Summary
  if (inc.investigatorSummary) {
    const invMap = new Map<string, SurveyResponse[]>();
    for (const r of responses) {
      const k = anonymize ? r.investigatorId : `${r.investigatorName} (${r.investigatorId})`;
      const list = invMap.get(k) || [];
      list.push(r);
      invMap.set(k, list);
    }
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
    appendSheet(wb, 'Investigator_Summary', invRows);
  }

  // Linked Repeating Group Sheets (Household_Members, Livestock_Records, Agricultural_Records, custom)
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
            row[fk] = formatCellValue(fv);
          }
          bucket.push(row);
        });
        groupBuckets.set(groupKey, bucket);
      }
    }
    for (const [groupKey, rows] of groupBuckets.entries()) {
      appendSheet(wb, groupKey, rows);
    }
  }

  // Dedicated 9 Multi-Category Livestock Excel Sheets (+ Individual_Animal_Records)
  const shouldIncludeLivestock = options.includeSheets?.livestockSheets !== false;
  if (shouldIncludeLivestock) {
    // Use relational livestockRecords when provided; otherwise convert from legacy repeatingData gracefully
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

    // Filter to exported responses scope & optional selected livestock categories
    const respIdSet = new Set(responses.map((r) => r.id));
    lRecs = lRecs.filter((lr) => respIdSet.has(lr.responseId));
    if (options.selectedLivestockCategories && options.selectedLivestockCategories.length > 0) {
      const allowed = new Set(options.selectedLivestockCategories.map((c) => c.toLowerCase()));
      lRecs = lRecs.filter((lr) => allowed.has(lr.categoryCode.toLowerCase()));
    }

    const indAnis = (options.individualAnimals || []).filter((a) => respIdSet.has(a.responseId));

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

    // Group records by household (using householdId + responseId)
    const hhMap = new Map<string, { resp: SurveyResponse; recs: LivestockRecord[] }>();
    for (const r of responses) {
      hhMap.set(r.id, { resp: r, recs: [] });
    }
    for (const lr of lRecs) {
      const b = hhMap.get(lr.responseId);
      if (b) b.recs.push(lr);
    }

    // 1. Household_Livestock_Summary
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

    if (lRecs.length > 0 || options.includeSheets?.livestockSheets === true) {
      appendSheet(wb, 'Household_Livestock_Summary', hhSummaryRows);
      // 2. Cow_Details
      appendSheet(wb, 'Cow_Details', lRecs.filter((x) => x.categoryCode === 'cow').map(toDetailRow));
      // 3. Buffalo_Details
      appendSheet(wb, 'Buffalo_Details', lRecs.filter((x) => x.categoryCode === 'buffalo').map(toDetailRow));
      // 4. Goat_Details
      appendSheet(wb, 'Goat_Details', lRecs.filter((x) => x.categoryCode === 'goat').map(toDetailRow));
      // 5. Sheep_Details
      appendSheet(wb, 'Sheep_Details', lRecs.filter((x) => x.categoryCode === 'sheep').map(toDetailRow));
      // 6. Other_Livestock (Ox/Bull, Calf, Heifer, Pig, Poultry, Other, custom)
      appendSheet(
        wb,
        'Other_Livestock',
        lRecs.filter((x) => !['cow', 'buffalo', 'goat', 'sheep'].includes(x.categoryCode)).map(toDetailRow)
      );
      // 7. Total_Livestock_By_Household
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
        }))
      );

      // Helper for Block / Village livestock aggregation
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

      // 8. Block_Wise_Livestock
      appendSheet(wb, 'Block_Wise_Livestock', buildGeoLivestock('blockName', 'Block'));
      // 9. Village_Wise_Livestock
      appendSheet(wb, 'Village_Wise_Livestock', buildGeoLivestock('villageName', 'Village'));

      // Bonus: Individual_Animal_Records when individual mode rows exist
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
          }))
        );
      }
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = options.filename || `${project.code}_Research_Workbook_${stamp}${anonymize ? '_ANONYMIZED' : ''}.xlsx`;
  return { workbook: wb, fileName };
}

export function downloadExcelWorkbook(options: ExcelExportOptions): string {
  const { workbook, fileName } = generateResearchExcelWorkbook(options);
  const arrayBuf = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([arrayBuf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerFileDownload(blob, fileName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return fileName;
}

export function generateCsvContent(
  project: ResearchProject,
  responses: SurveyResponse[],
  versions: QuestionnaireVersion[],
  anonymize = false,
  useCleaned = true,
  selectedVariables?: string[]
): string {
  const rows = buildFlatRows(responses, versions, project, useCleaned, anonymize, selectedVariables);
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
  appendSheet(wb, 'GeoUnits_Import', sampleRows);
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
