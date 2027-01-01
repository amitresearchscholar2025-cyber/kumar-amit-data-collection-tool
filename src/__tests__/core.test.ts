import { describe, expect, it } from 'vitest';
import {
  computeCompositeIndex,
  computeCorrelation,
  computeCrossTab,
  computeDescriptive,
  computeFrequency,
  computeIndependentTTest,
  computeLinearRegression,
  computeOneWayAnova,
  computePairedTTest,
} from '../lib/statistics';
import {
  evaluateCondition,
  evaluateConsistencyExpression,
  evaluateFormula,
  validateQuestionValue,
} from '../lib/logic';
import { runDataQualityAudit } from '../lib/dataQuality';
import {
  generateCsvContent,
  generateGeoJson,
  generateResearchExcelWorkbook,
} from '../lib/excelExport';
import { hashSecret, sanitizeCsvCell, verifySecret } from '../lib/security';
import { HIERARCHY_PRESETS } from '../data/presets';
import { getBuiltInTemplates } from '../data/templates';
import type { GeoUnit, ResearchProject, SurveyResponse } from '../types';

describe('Statistical Analysis Engine (Verified Against Textbook Values)', () => {
  it('computes accurate descriptive statistics keeping missing values separate from zero', () => {
    const res = computeDescriptive([10, 20, 20, 30, 40, null, '', undefined], 'exclude')!;
    expect(res.n).toBe(5);
    expect(res.missing).toBe(3);
    expect(res.mean).toBe(24);
    expect(res.median).toBe(20);
    expect(res.modes).toEqual([20]);
    expect(res.sum).toBe(120);
    expect(res.min).toBe(10);
    expect(res.max).toBe(40);
    expect(res.range).toBe(30);
    expect(res.varianceSample).toBe(130);
    expect(res.sdSample).toBeCloseTo(11.4018, 3);
    expect(res.q1).toBe(20);
    expect(res.q3).toBe(30);
    expect(res.iqr).toBe(10);
  });

  it('computes frequency distribution with valid and cumulative percentages', () => {
    const freq = computeFrequency(['Yes', 'Yes', 'Yes', 'No', null]);
    expect(freq.total).toBe(5);
    expect(freq.validCount).toBe(4);
    expect(freq.missingCount).toBe(1);
    expect(freq.rows[0].category).toBe('Yes');
    expect(freq.rows[0].frequency).toBe(3);
    expect(freq.rows[0].percentage).toBe(60);
    expect(freq.rows[0].validPercentage).toBe(75);
    expect(freq.rows[1].cumulativePercentage).toBe(100);
  });

  it('computes Cross-Tabulation and Pearson Chi-Square accurately', () => {
    // Classic 2x2 table: (Yes,A)=30, (Yes,B)=10, (No,A)=10, (No,B)=30 => chiSq = 20, df=1, p < 0.0001
    const rows: string[] = [];
    const cols: string[] = [];
    const push = (r: string, c: string, n: number) => { for (let i = 0; i < n; i++) { rows.push(r); cols.push(c); } };
    push('Yes', 'A', 30); push('Yes', 'B', 10);
    push('No', 'A', 10); push('No', 'B', 30);
    const ct = computeCrossTab(rows, cols)!;
    expect(ct.grandTotal).toBe(80);
    expect(ct.df).toBe(1);
    expect(ct.chiSquare).toBeCloseTo(20, 3);
    expect(ct.pValue).toBeLessThan(0.0001);
    expect(ct.cramersV).toBeCloseTo(0.5, 3);
  });

  it('computes exact Pearson r, Spearman rho, and OLS Linear Regression', () => {
    const x = [1, 2, 3, 4, 5];
    const y = [2, 4, 5, 4, 5];
    const pearson = computeCorrelation(x, y, 'pearson');
    expect(pearson.r).toBeCloseTo(0.7746, 3);
    const spearman = computeCorrelation(x, y, 'spearman');
    expect(spearman.r).toBeCloseTo(0.7379, 3);

    // Zero variance guard (never fabricate significance!)
    const zeroVar = computeCorrelation([5, 5, 5, 5], [1, 2, 3, 4], 'pearson');
    expect(zeroVar.r).toBeNull();
    expect(zeroVar.pValue).toBeNull();

    const reg = computeLinearRegression([1, 2, 3, 4, 5], [3, 5, 7, 9, 11])!;
    expect(reg.slope).toBeCloseTo(2, 4);
    expect(reg.intercept).toBeCloseTo(1, 4);
    expect(reg.rSquared).toBeCloseTo(1, 4);
  });

  it('computes Independent Welch T-Test, Paired T-Test, and One-Way ANOVA', () => {
    const tInd = computeIndependentTTest([10, 12, 14, 16, 18], [20, 22, 24, 26, 28], 'A', 'B')!;
    expect(tInd.meanDiff).toBe(-10);
    expect(tInd.tStat).toBeCloseTo(-5, 3);
    expect(tInd.pValue).toBeLessThan(0.01);

    const tPair = computePairedTTest([10, 12, 15, 18, 20], [8, 10, 11, 15, 16])!;
    // Differences: [2, 2, 4, 3, 4] => mean = 3.0, SD = 1.0, t = 3 / (1/sqrt(5)) = 6.7082
    expect(tPair.meanDiff).toBeCloseTo(3.0, 3);
    expect(tPair.tStat).toBeCloseTo(6.7082, 3);

    const groups = new Map<string, number[]>([
      ['Block1', [10, 12, 14]],
      ['Block2', [20, 22, 24]],
      ['Block3', [30, 32, 34]],
    ]);
    const anova = computeOneWayAnova(groups)!;
    expect(anova.fStat).toBeCloseTo(75, 2);
    expect(anova.dfBetween).toBe(2);
    expect(anova.dfWithin).toBe(6);
    expect(anova.pValue).toBeLessThan(0.001);
  });

  it('constructs weighted Composite Index and ranks units correctly', () => {
    const ranked = computeCompositeIndex(
      [
        { unit: 'Village A', values: { income: 100, illiteracy: 10 } },
        { unit: 'Village B', values: { income: 50, illiteracy: 50 } },
        { unit: 'Village C', values: { income: 0, illiteracy: 90 } },
      ],
      [
        { key: 'income', weight: 1, direction: 'positive' },
        { key: 'illiteracy', weight: 1, direction: 'negative' },
      ],
      'minmax'
    );
    expect(ranked[0].unit).toBe('Village A');
    expect(ranked[0].compositeIndex).toBe(1);
    expect(ranked[0].rank).toBe(1);
    expect(ranked[2].unit).toBe('Village C');
    expect(ranked[2].compositeIndex).toBe(0);
  });
});

describe('Conditional Logic, Formulas & Validation', () => {
  it('evaluates conditional visibility rules accurately', () => {
    const cond = {
      logic: 'AND' as const,
      rules: [{ sourceVariable: 'owns_livestock', operator: 'equals' as const, value: 'Yes' }],
    };
    expect(evaluateCondition(cond, { owns_livestock: 'Yes' })).toBe(true);
    expect(evaluateCondition(cond, { owns_livestock: 'No' })).toBe(false);
  });

  it('safely evaluates arithmetic and repeating-group formulas without eval', () => {
    const ans = { irrigated_land_ha: 2.5, rainfed_land_ha: 1.25 };
    const rep = { Livestock_Records: [{ count: 3 }, { count: 2 }, { count: 5 }] };
    expect(evaluateFormula('{irrigated_land_ha} + {rainfed_land_ha}', ans, rep)).toBe(3.75);
    expect(evaluateFormula('SUM_REPEAT(Livestock_Records, count)', ans, rep)).toBe(10);
    expect(evaluateFormula('COUNT_REPEAT(Livestock_Records)', ans, rep)).toBe(3);
    expect(evaluateFormula('alert(1)', ans, rep)).toBeNull();
  });

  it('detects cross-variable consistency rule violations', () => {
    const expr = "owns_livestock == 'No' && total_livestock > 0";
    expect(evaluateConsistencyExpression(expr, { owns_livestock: 'No', total_livestock: 5 })).toBe(true);
    expect(evaluateConsistencyExpression(expr, { owns_livestock: 'Yes', total_livestock: 5 })).toBe(false);
  });

  it('validates numeric bounds and required fields', () => {
    const q = {
      id: 'q1', sectionId: 's1', order: 0, type: 'integer' as const,
      variableName: 'age', label: 'Age', required: true, min: 0, max: 120,
    };
    expect(validateQuestionValue(q, '', {})).toBeTruthy();
    expect(validateQuestionValue(q, 250, {})).toBeTruthy();
    expect(validateQuestionValue(q, 45, {})).toBeNull();
  });
});

describe('500-Record Data Quality, Multi-Sheet Excel Export & QGIS GeoJSON', () => {
  it('audits 500 synthetic records and exports all 14+ Excel sheets & GeoJSON', () => {
    const tpl = getBuiltInTemplates()[0]; // Household Survey
    const project: ResearchProject = {
      id: 'proj_test',
      code: 'TST-500',
      title: '500 Record Verification Project',
      topic: 'QA Test',
      objectives: '', researchQuestions: '', studyArea: 'Test District',
      methodology: 'Synthetic', researchPeriod: '2026', dataCollectionPeriod: '2026',
      dataType: 'primary', samplingTechnique: 'simple_random', targetSampleSize: 500,
      description: '', status: 'active', gpsEnabled: true, anonymizeByDefault: false,
      defaultLanguage: 'both', hierarchyLevels: HIERARCHY_PRESETS.indian_admin.levels,
      createdBy: 'owner', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    const geoUnits: GeoUnit[] = [
      { id: 'b1', projectId: 'proj_test', levelId: 'block', levelOrder: 4, parentId: null, code: 'BL-1', name: 'Block Alpha', assignedInvestigatorIds: [], createdAt: '', updatedAt: '' },
      { id: 'v1', projectId: 'proj_test', levelId: 'village', levelOrder: 6, parentId: 'b1', code: 'VL-1', name: 'Village One', lat: 26.8, lng: 80.9, assignedInvestigatorIds: [], createdAt: '', updatedAt: '' },
    ];

    const responses: SurveyResponse[] = Array.from({ length: 500 }, (_, i) => ({
      id: `r_${i}`,
      projectId: 'proj_test',
      surveyId: `SV-${String(i + 1).padStart(4, '0')}`,
      respondentId: i === 5 ? 'RP-0001' : `RP-${String(i + 1).padStart(4, '0')}`,
      householdId: `HH-${String(i + 1).padStart(4, '0')}`,
      questionnaireId: tpl.questionnaire.id,
      questionnaireVersionId: tpl.version.id,
      versionNumber: 1,
      geoPath: {
        block: { levelId: 'block', levelName: 'Development Block', unitId: 'b1', code: 'BL-1', name: 'Block Alpha' },
        village: { levelId: 'village', levelName: 'Village', unitId: 'v1', code: 'VL-1', name: 'Village One' },
      },
      primaryGeoUnitId: 'v1',
      surveyDate: '2026-12-01',
      surveyTime: '10:00',
      startedAt: '2026-12-01T09:50:00Z',
      submittedAt: '2026-12-01T10:00:00Z',
      durationSeconds: i === 2 ? 12 : 300,
      investigatorId: 'inv1',
      investigatorName: 'Investigator One',
      createdBy: 'inv1',
      lat: 26.8 + (i % 10) * 0.001,
      lng: 80.9 + (i % 10) * 0.001,
      accuracy: 6.5,
      answers: {
        respondent_name: `Person ${i + 1}`,
        respondent_age: i === 3 ? 250 : 25 + (i % 45),
        gender: i % 2 === 0 ? 'Male' : 'Female',
        household_size: 4,
        primary_occupation: 'Cultivation',
        annual_income: 50000 + i * 200,
        owns_livestock: i === 4 ? 'No' : 'Yes',
        total_livestock: i === 4 ? 5 : 3,
      },
      repeatingData: {
        Household_Members: [{ member_name: `Member ${i}`, relation: 'head', member_age: 35 }],
        Livestock_Records: i === 4 ? [] : [{ animal_type: 'buffalo', count: 3, breed: 'Murrah' }],
      },
      attachments: [],
      status: 'approved',
      syncStatus: 'local',
      syncVersion: 1,
      isSyntheticTest: true,
      updatedAt: '2026-12-01T10:00:00Z',
    }));

    const vMap = new Map([[tpl.version.id, tpl.version]]);
    const qa = runDataQualityAudit('proj_test', responses, vMap);
    expect(qa.totalRecords).toBe(500);
    expect(qa.duplicateRespondents).toBe(1);
    expect(qa.issues.some((i) => i.ruleType === 'out_of_range' && i.currentValue === 250)).toBe(true);
    expect(qa.issues.some((i) => i.ruleType === 'inconsistent_answer')).toBe(true);
    expect(qa.issues.some((i) => i.ruleType === 'fast_submission')).toBe(true);

    // Excel workbook verification (legacy full 14-sheet mode incl. placeholders + linked repeating sheets)
    const { workbook } = generateResearchExcelWorkbook({
      project,
      responses,
      geoUnits,
      versions: [tpl.version],
      anonymize: true,
      cleanWorkbook: false,
    });
    expect(workbook.SheetNames).toContain('Raw_Data');
    expect(workbook.SheetNames).toContain('Cleaned_Data');
    expect(workbook.SheetNames).toContain('Geographical_Information');
    expect(workbook.SheetNames).toContain('Block_Wise_Summary');
    expect(workbook.SheetNames).toContain('Village_Wise_Summary');
    expect(workbook.SheetNames).toContain('Frequency_Distribution');
    expect(workbook.SheetNames).toContain('Descriptive_Statistics');
    expect(workbook.SheetNames).toContain('Cross_Tabulation');
    expect(workbook.SheetNames).toContain('Statistical_Analysis');
    expect(workbook.SheetNames).toContain('Charts');
    expect(workbook.SheetNames).toContain('Codebook');
    expect(workbook.SheetNames).toContain('Data_Quality_Report');
    expect(workbook.SheetNames).toContain('Sampling_Summary');
    expect(workbook.SheetNames).toContain('Investigator_Summary');
    expect(workbook.SheetNames).toContain('Household_Members');
    expect(workbook.SheetNames).toContain('Livestock_Records');

    // CSV anonymization & injection check
    const csv = generateCsvContent(project, responses.slice(0, 5), [tpl.version], true);
    expect(csv).not.toContain('Person 1');
    expect(csv).toContain('ANON-');

    // GeoJSON RFC 7946 [lng, lat] order check
    const gj = generateGeoJson(project, responses.slice(0, 5), [tpl.version], false);
    expect(gj.type).toBe('FeatureCollection');
    expect(gj.features.length).toBe(5);
    expect(gj.features[0].geometry.coordinates).toEqual([80.9, 26.8]);
  });
});

describe('Security Utilities', () => {
  it('hashes and verifies secrets with PBKDF2-SHA256', async () => {
    const { hash, salt } = await hashSecret('MyPhdSecret2026!');
    expect(hash).not.toContain('MyPhdSecret2026!');
    expect(await verifySecret('MyPhdSecret2026!', hash, salt)).toBe(true);
    expect(await verifySecret('WrongPassword', hash, salt)).toBe(false);
  });

  it('sanitizes CSV formula injection payloads', () => {
    expect(sanitizeCsvCell('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
    expect(sanitizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvCell('Normal Value')).toBe('Normal Value');
  });
});

describe('Multi-Category Livestock System & 9-Sheet Excel Export', () => {
  it('supports simultaneous categories (H001: Cow 3, Buffalo 5, Calf 2, Heifer 1, Goat 7, Sheep 4) with double-counting protection', async () => {
    const { computeLivestockSummary, convertLegacyRepeatToLivestockRecords } = await import('../lib/livestock');
    const base = {
      projectId: 'p1', responseId: 'r1', surveyId: 'SV-1', householdId: 'H001', respondentId: 'RP-1',
      blockId: 'b1', blockCode: 'BL1', blockName: 'Mohanlalganj',
      villageId: 'v1', villageCode: 'VL1', villageName: 'Rampur',
      entryMode: 'aggregate' as const, createdAt: '', updatedAt: '',
    };
    const records = [
      { ...base, id: 'l1', categoryId: 'lcat_cow', categoryCode: 'cow', categoryName: 'Cow', totalCount: 3, maleCount: 0, femaleCount: 3, indigenousCount: 2, crossbredCount: 1, dailyMilkLiters: 18 },
      { ...base, id: 'l2', categoryId: 'lcat_buffalo', categoryCode: 'buffalo', categoryName: 'Buffalo', totalCount: 5, maleCount: 1, femaleCount: 4, indigenousCount: 4, crossbredCount: 1, dailyMilkLiters: 34 },
      { ...base, id: 'l3', categoryId: 'lcat_calf', categoryCode: 'calf', categoryName: 'Calf', totalCount: 2, maleCount: 1, femaleCount: 1, indigenousCount: 2, crossbredCount: 0 },
      { ...base, id: 'l4', categoryId: 'lcat_heifer', categoryCode: 'heifer', categoryName: 'Heifer', totalCount: 1, maleCount: 0, femaleCount: 1, indigenousCount: 1, crossbredCount: 0 },
      { ...base, id: 'l5', categoryId: 'lcat_goat', categoryCode: 'goat', categoryName: 'Goat', totalCount: 7, maleCount: 2, femaleCount: 5, indigenousCount: 7, crossbredCount: 0 },
      { ...base, id: 'l6', categoryId: 'lcat_sheep', categoryCode: 'sheep', categoryName: 'Sheep', totalCount: 4, maleCount: 1, femaleCount: 3, indigenousCount: 4, crossbredCount: 0 },
    ];

    // Mode 1: Separate categories (3+5+2+1+7+4 = 22)
    const sep = computeLivestockSummary(records, 'separate_categories');
    expect(sep.totalLivestock).toBe(22);
    expect(sep.totalCows).toBe(3);
    expect(sep.totalBuffaloes).toBe(5);
    expect(sep.totalCalves).toBe(2);
    expect(sep.totalHeifers).toBe(1);
    expect(sep.totalGoats).toBe(7);
    expect(sep.totalSheep).toBe(4);
    expect(sep.totalMale).toBe(5);
    expect(sep.totalFemale).toBe(17);
    expect(sep.totalDailyMilkLiters).toBe(52);
    expect(sep.excludedYoungCount).toBe(0);
    expect(sep.warnings).toHaveLength(0);

    // Mode 2: Calves & Heifers already counted inside Cow/Buffalo totals (3+5+7+4 = 19, no double-count!)
    const noDup = computeLivestockSummary(records, 'young_inside_parent');
    expect(noDup.totalLivestock).toBe(19);
    expect(noDup.excludedYoungCount).toBe(3);
    expect(noDup.rawSumAllCategories).toBe(22);

    // Validation warning when Male + Female > Total
    const bad = computeLivestockSummary([{ ...records[0], maleCount: 2, femaleCount: 3, totalCount: 3 }], 'separate_categories');
    expect(bad.warnings.length).toBeGreaterThan(0);

    // Legacy repeat conversion preserves data
    const migrated = convertLegacyRepeatToLivestockRecords(
      [{ animal_type: 'buffalo', count: 4, breed: 'Murrah', daily_milk_liters: 20 }],
      { projectId: 'p1', responseId: 'r_old', surveyId: 'SV-OLD', householdId: 'HH-OLD', respondentId: 'RP-OLD' }
    );
    expect(migrated).toHaveLength(1);
    expect(migrated[0].categoryCode).toBe('buffalo');
    expect(migrated[0].totalCount).toBe(4);

    // All 9 dedicated Livestock Excel sheets + Individual_Animal_Records verification
    const tpl = getBuiltInTemplates()[0];
    const proj: ResearchProject = {
      id: 'p1', code: 'LV-TEST', title: 'Livestock Test', topic: '', objectives: '', researchQuestions: '',
      studyArea: '', methodology: '', researchPeriod: '', dataCollectionPeriod: '', dataType: 'primary',
      samplingTechnique: 'purposive', targetSampleSize: 10, description: '', status: 'active',
      gpsEnabled: false, anonymizeByDefault: false, defaultLanguage: 'both',
      hierarchyLevels: HIERARCHY_PRESETS.indian_admin.levels, createdBy: 'u1', createdAt: '', updatedAt: '',
    };
    const resp: SurveyResponse = {
      id: 'r1', projectId: 'p1', surveyId: 'SV-1', respondentId: 'RP-1', householdId: 'H001',
      questionnaireId: tpl.questionnaire.id, questionnaireVersionId: tpl.version.id, versionNumber: 1,
      geoPath: {
        block: { levelId: 'block', levelName: 'Development Block', unitId: 'b1', code: 'BL1', name: 'Mohanlalganj' },
        village: { levelId: 'village', levelName: 'Village', unitId: 'v1', code: 'VL1', name: 'Rampur' },
      },
      surveyDate: '2026-12-27', surveyTime: '10:00', startedAt: '', investigatorId: 'u1', investigatorName: 'Amit',
      createdBy: 'u1', answers: { owns_livestock: 'Yes', livestock_counting_method: 'young_inside_parent', total_livestock: 19 },
      repeatingData: {}, attachments: [], status: 'approved', syncStatus: 'local', syncVersion: 1, updatedAt: '',
    };
    const { workbook } = generateResearchExcelWorkbook({
      project: proj,
      responses: [resp],
      geoUnits: [],
      versions: [tpl.version],
      livestockRecords: records,
      individualAnimals: [{
        id: 'a1', projectId: 'p1', responseId: 'r1', livestockRecordId: 'l1', surveyId: 'SV-1',
        householdId: 'H001', respondentId: 'RP-1', categoryCode: 'cow', categoryName: 'Cow',
        animalTag: 'H001-C1', sex: 'female', breedType: 'indigenous', breedName: 'Sahiwal',
        dailyMilkLiters: 9, createdAt: '', updatedAt: '',
      }],
    });
    for (const sheet of [
      'Household_Livestock_Summary',
      'Cow_Details',
      'Buffalo_Details',
      'Goat_Details',
      'Sheep_Details',
      'Other_Livestock',
      'Total_Livestock_By_Household',
      'Block_Wise_Livestock',
      'Village_Wise_Livestock',
      'Individual_Animal_Records',
    ]) {
      expect(workbook.SheetNames).toContain(sheet);
    }

    // Verify Excel row values directly (no double-counting in Household_Livestock_Summary!)
    const XLSX = await import('xlsx');
    const summaryJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets.Household_Livestock_Summary);
    expect(summaryJson[0].Household_ID).toBe('H001');
    expect(summaryJson[0].Cows).toBe(3);
    expect(summaryJson[0].Buffaloes).toBe(5);
    expect(summaryJson[0].Goats).toBe(7);
    expect(summaryJson[0].Sheep).toBe(4);
    expect(summaryJson[0].Total_Livestock).toBe(19);
    expect(summaryJson[0].Excluded_Young_Subset).toBe(3);

    // Category filter check (only cow & goat exported — empty Buffalo_Details omitted cleanly!)
    const filteredWb = generateResearchExcelWorkbook({
      project: proj, responses: [resp], geoUnits: [], versions: [tpl.version],
      livestockRecords: records, selectedLivestockCategories: ['cow', 'goat'],
    });
    expect(filteredWb.workbook.SheetNames).toContain('Cow_Details');
    expect(filteredWb.workbook.SheetNames).toContain('Goat_Details');
    expect(filteredWb.workbook.SheetNames).not.toContain('Buffalo_Details');
  });
});

describe('Master Upgrade: Prompt Generator & Document Converter', () => {
  it('generates Sitapur Hindi Livestock questionnaire strictly from requested topics without unrequested boilerplate', async () => {
    const { generateQuestionnaireFromPrompt } = await import('../lib/promptGenerator');
    const prompt =
      'मुझे सीतापुर जिले में ग्रामीण पशुपालन एवं ग्रामीण विकास के अध्ययन के लिए एक वैज्ञानिक प्रश्नावली तैयार करनी है। इसमें परिवार की सामाजिक-आर्थिक स्थिति, गाय, भैंस, बकरी, पशुओं की संख्या, दुग्ध उत्पादन, पशुपालन से आय, पशु चिकित्सा सुविधाएँ, सरकारी योजनाएँ और ग्रामीण आजीविका से संबंधित प्रश्न शामिल हों।';
    const draft = generateQuestionnaireFromPrompt(prompt);
    expect(draft.modeUsed).toBe('prompt_parser');
    expect(draft.studyAreaDetected).toContain('सीतापुर');
    expect(draft.questions.length).toBe(10);
    const vars = draft.questions.map((q) => q.variableName);
    expect(new Set(vars).size).toBe(vars.length);
    expect(vars).not.toContain('gender');
    expect(vars).not.toContain('respondent_signature');
    expect(draft.questions.some((q) => q.label.includes('गाय') && q.type === 'integer')).toBe(true);
    expect(draft.questions.some((q) => q.label.includes('भैंस') && q.type === 'integer')).toBe(true);
    expect(draft.questions.some((q) => q.label.includes('बकरी') && q.type === 'integer')).toBe(true);
    expect(draft.questions.some((q) => q.label.includes('दुग्ध') && q.type === 'decimal')).toBe(true);
    expect(draft.questions.some((q) => q.label.includes('आय') && q.type === 'currency')).toBe(true);
    expect(draft.questions.some((q) => q.label.includes('सामाजिक-आर्थिक') && q.type === 'single_choice')).toBe(true);
    expect(draft.questions.some((q) => q.label.includes('सरकारी योजनाएँ') && q.type === 'multiple_choice')).toBe(true);
    expect(draft.questions.some((q) => q.variableName === 'health_service')).toBe(true);
  });

  it('produces completely different questionnaires for different prompts (Urban Traffic vs Livestock)', async () => {
    const { generateQuestionnaireFromPrompt } = await import('../lib/promptGenerator');
    const urban = generateQuestionnaireFromPrompt(
      'Create a field survey in Lucknow covering commute time, vehicle type, noise level in dB, mask usage, and respiratory issues.'
    );
    expect(urban.studyAreaDetected).toBe('Lucknow');
    expect(urban.questions.length).toBe(5);
    const combinedLabels = urban.questions.map((q) => q.label.toLowerCase()).join(' ');
    expect(combinedLabels).not.toContain('livestock');
    expect(combinedLabels).not.toContain('cow');
    expect(combinedLabels).not.toContain('buffalo');
    expect(combinedLabels).not.toContain('milk');

    const noise = urban.questions.find((q) => q.variableName.includes('noise_level'));
    expect(noise?.type).toBe('decimal');
    expect(noise?.unit).toBe('dB');

    const mask = urban.questions.find((q) => q.variableName.includes('mask_usage'));
    expect(mask?.type).toBe('yes_no');

    const vehicle = urban.questions.find((q) => q.variableName.includes('vehicle'));
    expect(vehicle?.type).toBe('single_choice');

    const commute = urban.questions.find((q) => q.variableName === 'commute_time');
    expect(commute?.type).toBe('integer');
    expect(commute?.unit).toBe('minutes');
    expect(urban.questions.some((q) => q.variableName === 'respiratory_issues')).toBe(true);
    expect(mask?.label).toBe('Do you use mask?');
  });

  it('preserves exact wording, order, and inline bracket options for numbered lists', async () => {
    const { generateQuestionnaireFromPrompt } = await import('../lib/promptGenerator');
    const draft = generateQuestionnaireFromPrompt(
      [
        'Farm Check',
        '1. Respondent Village Name',
        '2. Total farmland in acres',
        '3. Do you use drip irrigation?',
        '4. Primary crop grown (Wheat/Rice/Sugarcane)',
      ].join('\n')
    );
    expect(draft.questions.length).toBe(4);
    expect(draft.questions[0].label).toContain('Respondent Village Name');
    expect(draft.questions[1].type).toBe('decimal');
    expect(draft.questions[2].type).toBe('yes_no');
    expect(draft.questions[3].type).toBe('single_choice');
    expect(draft.questions[3].options?.map((o) => o.label)).toEqual(['Wheat', 'Rice', 'Sugarcane']);
  });

  it('generates exact requested count for short Hinglish prompts and adds meta ONLY when requested', async () => {
    const { generateQuestionnaireFromPrompt } = await import('../lib/promptGenerator');
    const shortDraft = generateQuestionnaireFromPrompt(
      'Sirf 4 sawal: gaon ka naam, umar, kya bijli hai, varshik aay'
    );
    expect(shortDraft.title.toLowerCase()).not.toBe('sirf 4');
    expect(shortDraft.questions.length).toBe(4);
    expect(shortDraft.questions[0].type).toBe('short_text');
    expect(shortDraft.questions[1].type).toBe('integer');
    expect(shortDraft.questions[2].type).toBe('yes_no');
    expect(shortDraft.questions[3].type).toBe('currency');
    expect(shortDraft.questions.some((q) => q.variableName === 'gender')).toBe(false);

    const withMeta = generateQuestionnaireFromPrompt(
      'Sirf 4 sawal: gaon ka naam, umar, kya bijli hai, varshik aay',
      { includeStandardMeta: true }
    );
    expect(withMeta.questions.length).toBe(9); // 4 id + 4 prompt + 1 consent signature
    expect(withMeta.questions.some((q) => q.variableName === 'gender')).toBe(true);
    expect(withMeta.questions.some((q) => q.variableName === 'respondent_signature')).toBe(true);
  });

  it('converts pasted Hindi/English questionnaire verbatim preserving wording and marking reviewRequired', async () => {
    const { parseRawTextToQuestionnaire } = await import('../lib/documentConverter');
    const raw = [
      'Sitapur Rural Livestock Survey',
      'Section 1: Household Profile',
      '1. क्या परिवार के पास पशुधन है? (हाँ / नहीं)',
      'a) हाँ',
      'b) नहीं',
      '2. कुल दुग्ध उत्पादन (लीटर प्रतिदिन):',
      '3. Daily milk yield (liters):',
      '4. Select all animals owned:',
      '[ ] Cow',
      '[ ] Buffalo',
      '[ ] Goat',
      'Miscellaneous unnumbered note line',
    ].join('\n');
    const res = parseRawTextToQuestionnaire(
      raw,
      'sitapur_survey.txt',
      'paste',
      [{ pageNumber: 1, text: raw }],
      false,
      'text/plain',
      raw.length
    );
    expect(res.title).toContain('Sitapur Rural Livestock Survey');
    expect(res.sections.length).toBeGreaterThanOrEqual(1);
    const yn = res.questions.find((q) => q.label.includes('क्या परिवार के पास पशुधन है'));
    expect(yn).toBeTruthy();
    expect(yn?.options?.length).toBe(2);
    expect(res.questions.some((q) => q.label.includes('कुल दुग्ध उत्पादन'))).toBe(true);
    const milk = res.questions.find((q) => q.label.includes('Daily milk yield (liters)'));
    expect(milk?.type).toBe('decimal');
    const mc = res.questions.find((q) => q.label.includes('Select all animals owned'));
    expect(mc).toBeTruthy();
    expect(mc?.options?.length).toBe(3);
    expect(res.reviewCount).toBeGreaterThanOrEqual(1);
  });

  it('converts XLSX/CSV questionnaire rows into digital questions cleanly', async () => {
    const XLSX = await import('xlsx');
    const { convertUploadedFileToQuestionnaire } = await import('../lib/documentConverter');
    const ws = XLSX.utils.aoa_to_sheet([
      ['Section', 'Question', 'Type', 'Options', 'Required'],
      ['Profile', 'Village Name', 'short_text', '', 'yes'],
      ['Profile', 'Owns Livestock?', 'yes_no', 'Yes|No', 'yes'],
      ['Livestock', 'Daily Milk Yield (L)', 'decimal', '', 'no'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Questions');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const file = new File([bytes], 'questionnaire.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const res = await convertUploadedFileToQuestionnaire(file);
    expect(res.fileType).toBe('xlsx');
    expect(res.sections.length).toBe(2);
    expect(res.questions.length).toBe(3);
    expect(res.questions[0].required).toBe(true);
    expect(res.questions[1].type).toBe('yes_no');
  });

  it('rejects legacy binary .doc files with clear guidance instead of silently corrupting', async () => {
    const { convertUploadedFileToQuestionnaire } = await import('../lib/documentConverter');
    const fakeDoc = new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'old_form.doc', {
      type: 'application/msword',
    });
    await expect(convertUploadedFileToQuestionnaire(fakeDoc)).rejects.toThrow(/\.docx/i);
  });
});

describe('Bug Fixes: Multiple Choice Toggle, Single Choice Deselect & Cloud Pairing Code', () => {
  it('toggles multiple choice options cleanly with zero duplicates (Cow + Buffalo + Goat -> remove Buffalo -> Cow + Goat)', async () => {
    const { toggleMultipleChoice, normalizeMultiChoiceArray } = await import('../lib/logic');
    let selected: string[] = [];
    selected = toggleMultipleChoice(selected, 'Cow');
    selected = toggleMultipleChoice(selected, 'Buffalo');
    selected = toggleMultipleChoice(selected, 'Goat');
    expect(selected).toEqual(['Cow', 'Buffalo', 'Goat']);

    // Deselect middle option ("Buffalo")
    selected = toggleMultipleChoice(selected, 'Buffalo');
    expect(selected).toEqual(['Cow', 'Goat']);

    // Legacy comma-string input & duplicate elimination
    expect(normalizeMultiChoiceArray('Cow, Buffalo, Cow, Goat')).toEqual(['Cow', 'Buffalo', 'Goat']);
    expect(toggleMultipleChoice('Cow, Buffalo, Goat', 'Buffalo')).toEqual(['Cow', 'Goat']);
  });

  it('keeps single choice selected by default and deselects only when allowDeselect is true', async () => {
    const { selectSingleChoice } = await import('../lib/logic');
    expect(selectSingleChoice('Yes', 'Yes', false)).toBe('Yes');
    expect(selectSingleChoice('Yes', 'No', false)).toBe('No');
    expect(selectSingleChoice('Yes', 'Yes', true)).toBe('');
  });

  it('round-trips Android/MacBook Supabase Pairing Codes cleanly', async () => {
    const { encodeCloudPairingCode, decodeCloudPairingCode } = await import('../lib/authCloud');
    const code = encodeCloudPairingCode('https://example.supabase.co', 'anon-test-key-123');
    expect(code.startsWith('KA-SYNC-')).toBe(true);
    expect(decodeCloudPairingCode(code)).toEqual({
      url: 'https://example.supabase.co',
      anonKey: 'anon-test-key-123',
    });
    expect(decodeCloudPairingCode('invalid')).toBeNull();
  });
});

describe('Multi-Provider AI & Free ChatGPT/Gemini Bridge', () => {
  it('builds a strict zero-boilerplate bridge prompt for ChatGPT / Gemini / Claude', async () => {
    const { buildExternalAiBridgePrompt, AI_PROVIDER_PRESETS } = await import('../lib/aiQuestionnaire');
    expect(Object.keys(AI_PROVIDER_PRESETS)).toEqual(['gemini', 'groq', 'openai', 'openrouter', 'custom']);
    const p = buildExternalAiBridgePrompt('Sitapur dairy survey: cow count, milk yield, vaccine yes/no', false);
    expect(p).toContain('Sitapur dairy survey: cow count, milk yield, vaccine yes/no');
    expect(p).toContain('DO NOT add unrequested boilerplate');
    expect(p).toContain('ONLY valid JSON');
  });

  it('parses fenced ChatGPT/Gemini JSON with prose, string options, type aliases, repeating groups, and conditional logic', async () => {
    const { parseAiQuestionnaireOutput } = await import('../lib/aiQuestionnaire');
    const chatGptReply = `Sure! Here is your exact survey questionnaire:
\`\`\`json
{
  "title": "Sitapur Dairy Field Survey",
  "titleHi": "सीतापुर डेयरी क्षेत्र सर्वेक्षण",
  "category": "Livestock Geography",
  "sections": [
    {
      "title": "1. Dairy Questions",
      "questions": [
        {"label": "Do you own livestock?", "labelHi": "क्या आपके पास पशुधन है?", "variableName": "owns_livestock", "type": "boolean", "required": true},
        {"label": "Primary Animal", "variableName": "primary_animal", "type": "radio", "options": ["Cow", "Buffalo", "Goat"], "condition": {"sourceVariable": "owns_livestock", "operator": "equals", "value": "Yes"}},
        {"label": "Daily Milk Yield", "variableName": "milk_yield", "type": "number", "unit": "Liters/day", "condition": {"sourceVariable": "non_existent_var", "operator": "equals", "value": "Yes"}},
        {"label": "Livestock Details", "variableName": "livestock_tbl", "type": "livestock_records"},
        {"label": "Livestock Details Copy", "variableName": "livestock_tbl", "type": "checkbox", "options": ["Vaccination", "Insurance"]}
      ]
    }
  ]
}
\`\`\`
Let me know if you want changes!`;

    const draft = parseAiQuestionnaireOutput(chatGptReply, 'Sitapur dairy', {
      modeUsed: 'ai_bridge',
      providerLabel: 'ChatGPT / Gemini Bridge',
    });
    expect(draft.title).toBe('Sitapur Dairy Field Survey');
    expect(draft.questions.length).toBe(5);
    expect(draft.questions[0].type).toBe('yes_no');
    expect(draft.questions[0].options?.length).toBe(2);
    expect(draft.questions[1].type).toBe('single_choice');
    expect(draft.questions[1].options?.map((o) => o.label)).toEqual(['Cow', 'Buffalo', 'Goat']);
    expect(draft.questions[1].condition?.rules[0].sourceVariable).toBe('owns_livestock');
    expect(draft.questions[2].type).toBe('decimal');
    expect(draft.questions[2].condition).toBeUndefined(); // invalid ref dropped safely!
    expect(draft.questions[3].repeatGroupKey).toBe('Livestock_Records');
    expect(draft.questions[3].repeatFields?.length).toBeGreaterThan(0);
    expect(draft.questions[4].type).toBe('multiple_choice');
    expect(draft.questions[4].variableName).toBe('livestock_tbl_2'); // deduped!
  });

  it('gracefully falls back to plain-text parsing when user pastes non-JSON ChatGPT text in Bridge mode', async () => {
    const { parseAiQuestionnaireOutput } = await import('../lib/aiQuestionnaire');
    const plain = `Varanasi Survey\n1. Village Name\n2. Daily Income (INR)\n3. Do you have tap water?`;
    const draft = parseAiQuestionnaireOutput(plain, '', {
      modeUsed: 'ai_bridge',
      providerLabel: 'ChatGPT / Gemini Bridge',
      allowPlainTextFallback: true,
    });
    expect(draft.questions.length).toBe(3);
    expect(draft.questions[1].type).toBe('currency');
    expect(draft.questions[2].type).toBe('yes_no');
  });

  it('rejects accidentally pasted single-sentence raw prompts in Bridge Step 3', async () => {
    const { parseAiQuestionnaireOutput } = await import('../lib/aiQuestionnaire');
    expect(() =>
      parseAiQuestionnaireOutput(
        'Mujhe Sitapur jile mein pashupalan aur dudh utpadan par prashnavali chahiye',
        '',
        { modeUsed: 'ai_bridge', providerLabel: 'ChatGPT / Gemini Bridge', allowPlainTextFallback: true }
      )
    ).toThrow(/Copy Ready AI Prompt|JSON/i);
  });
});

describe('PDF Option Parsing & Narrative Prompt Fixes', () => {
  it('attaches numbered options restarting at 1 under Q-prefixed & plain numbered questions (never turns options into questions)', async () => {
    const { parseRawTextToQuestionnaire } = await import('../lib/documentConverter');
    const pdfText = [
      'Sitapur Household Survey',
      'Q1. परिवार की आय का मुख्य स्रोत क्या है?',
      '1. कृषि',
      '2. पशुपालन',
      '3. मजदूरी',
      '4. नौकरी',
      'Q2. क्या आपके पास पशुधन है?',
      '1. हाँ',
      '2. नहीं',
      'Page 2 of 5',
      '- 2 -',
      '1. Education level:',
      '1. Illiterate',
      '2. Primary',
      '3. High School',
      '4. Graduate',
      '2. Primary occupation:',
      '1. Farming',
      '2. Dairy',
      '3. Wage labour',
    ].join('\n');

    const res = parseRawTextToQuestionnaire(pdfText, 'survey.pdf', 'pdf', [{ pageNumber: 1, text: pdfText }], false);
    expect(res.questions.length).toBe(4);
    expect(res.questions[0].type).toBe('single_choice');
    expect(res.questions[0].options?.map((o) => o.label)).toEqual(['कृषि', 'पशुपालन', 'मजदूरी', 'नौकरी']);
    expect(res.questions[1].options?.map((o) => o.label)).toEqual(['हाँ', 'नहीं']);
    expect(res.questions[2].options?.map((o) => o.label)).toEqual(['Illiterate', 'Primary', 'High School', 'Graduate']);
    expect(res.questions[3].options?.map((o) => o.label)).toEqual(['Farming', 'Dairy', 'Wage labour']);
  });

  it('parses Devanagari (क)/(ख)/(ग)/(घ), paren (1)/(2), inline multi-column PDF options, checkboxes, and bracket options', async () => {
    const { parseRawTextToQuestionnaire } = await import('../lib/documentConverter');
    const pdfText = [
      'Rural Field Schedule',
      '1. पीने के पानी का मुख्य स्रोत क्या है?',
      '(क) हैंडपंप',
      '(ख) नल',
      '(ग) कुआँ',
      '(घ) बोरवेल',
      '2. Land ownership type?',
      '(1) Owned',
      '(2) Leased in',
      '(3) Sharecropping',
      '3. Gender:  a) Male   b) Female   c) Other',
      '4. Animals owned:  ☐ Cow  ☐ Buffalo  ☐ Goat  ☐ Sheep',
      '5. Social Category (General / OBC / SC / ST)',
      '6. सिंचाई का साधन:  (क) नहर  (ख) नलकूप  (ग) तालाब',
    ].join('\n');

    const res = parseRawTextToQuestionnaire(pdfText, 'hindi_survey.pdf', 'pdf', [{ pageNumber: 1, text: pdfText }], false);
    expect(res.questions.length).toBe(6);
    expect(res.questions[0].options?.map((o) => o.label)).toEqual(['हैंडपंप', 'नल', 'कुआँ', 'बोरवेल']);
    expect(res.questions[1].options?.map((o) => o.label)).toEqual(['Owned', 'Leased in', 'Sharecropping']);
    expect(res.questions[2].options?.map((o) => o.label)).toEqual(['Male', 'Female', 'Other']);
    expect(res.questions[3].options?.map((o) => o.label)).toEqual(['Cow', 'Buffalo', 'Goat', 'Sheep']);
    expect(res.questions[4].options?.map((o) => o.label)).toEqual(['General', 'OBC', 'SC', 'ST']);
    expect(res.questions[5].options?.map((o) => o.label)).toEqual(['नहर', 'नलकूप', 'तालाब']);
  });

  it('expands single-sentence narrative prompts into tailored topic questions instead of pasting the prompt verbatim', async () => {
    const { generateQuestionnaireFromPrompt } = await import('../lib/promptGenerator');
    const en = generateQuestionnaireFromPrompt('Create a survey on rural dairy farming in Sitapur');
    expect(en.questions.length).toBeGreaterThanOrEqual(3);
    expect(en.questions[0].label.toLowerCase()).not.toContain('create a survey');
    expect(en.questions.some((q) => /milk|dairy/i.test(q.label))).toBe(true);

    const hi = generateQuestionnaireFromPrompt('मुझे सीतापुर जिले में ग्रामीण पशुपालन पर एक प्रश्नावली चाहिए');
    expect(hi.questions.length).toBeGreaterThanOrEqual(5);
    expect(hi.questions[0].label).not.toContain('मुझे सीतापुर');
    expect(hi.questions.some((q) => /गाय|भैंस|बकरी|पशुधन/.test(q.label))).toBe(true);
  });

  it('repairs broken Devanagari PDF matra/halant spacing without corrupting real Hindi word spaces', async () => {
    const { fixDevanagariMatraSpacing } = await import('../lib/documentConverter');
    expect(fixDevanagariMatraSpacing('परिव ा र  की  समस ् याएँ  ।')).toBe('परिवा र की समस्याएँ।');
    expect(fixDevanagariMatraSpacing('परिव ार  की  समस ् याएँ  ।')).toBe('परिवार की समस्याएँ।');
    expect(fixDevanagariMatraSpacing('स ् वास ् थ ् य   सुविध ाएँ ?')).toBe('स्वास्थ्य सुविधाएँ?');
    expect(fixDevanagariMatraSpacing('( क )  पश ुपालन')).toBe('(क) पशुपालन');
    // Preserves legitimate word spaces (including after ा!) untouched!
    expect(fixDevanagariMatraSpacing('सीतापुर जिले का नाम क्या जा रहा है')).toBe('सीतापुर जिले का नाम क्या जा रहा है');
  });

  it('reconstructs PDF lines from X/Y coordinates without inserting bogus spaces inside Hindi words', async () => {
    const { reconstructPdfPageLines } = await import('../lib/documentConverter');
    // Simulate pdf.js returning fragmented Devanagari runs for "परिवार की आय" on one line
    const items = [
      { str: 'परि', transform: [12, 0, 0, 12, 50, 700], width: 14 },
      { str: 'वा', transform: [12, 0, 0, 12, 64, 700], width: 10 },
      { str: 'र', transform: [12, 0, 0, 12, 74, 700], width: 6 },
      { str: 'की', transform: [12, 0, 0, 12, 88, 700], width: 10 }, // gap = 8 > 12*0.28 = 3.36 => word space!
      { str: 'आ', transform: [12, 0, 0, 12, 106, 700], width: 10 }, // gap = 8 => word space!
      { str: 'य', transform: [12, 0, 0, 12, 116, 700], width: 6 },
      // Second line out of order (test Y/X sorting)
      { str: 'है?', transform: [12, 0, 0, 12, 72, 680], width: 12 },
      { str: 'क्या', transform: [12, 0, 0, 12, 50, 680], width: 14 },
    ];
    expect(reconstructPdfPageLines(items)).toBe('परिवार की आय\nक्या है?');
  });

  it('auto-detects scanned, broken-font, null-byte conjunct, visual-order matra, KrutiDev, and fragmented Hindi PDFs for OCR fallback', async () => {
    const { isGarbledPdfText } = await import('../lib/documentConverter');
    expect(isGarbledPdfText('short').garbled).toBe(true);
    expect(isGarbledPdfText('सीतापुर ग\x00ामीण पशुपालन एवं िवकास सव\x00क्षण').garbled).toBe(true);
    expect(isGarbledPdfText('Q1. \uFFFD\uFFFD\uFFFD \uE012\uE013 broken font output line here').garbled).toBe(true);
    expect(isGarbledPdfText('िपरवार का मुख्य िकसान व्यवसाय है और आय').garbled).toBe(true);
    expect(isGarbledPdfText('1. कृिष और सुिवधाएँ एवं सामािजक आिथक विकास').garbled).toBe(true);
    expect(isGarbledPdfText("iz'u 1- ifjokj dh vk; dk eq[; lzksr D;k gS\\").garbled).toBe(true);
    expect(isGarbledPdfText('प र ि व ा र क ी म ु ख ् य आ य क ् य ा ह ै').garbled).toBe(true);
    expect(isGarbledPdfText('1. परिवार की आय का मुख्य स्रोत क्या है? कृपया सही विकल्प चुनें।').garbled).toBe(false);
  });

  it('cleans common Tesseract hin+eng OCR quirks without altering real Hindi words', async () => {
    const { cleanHindiOcrText } = await import('../lib/documentConverter');
    const raw = [
      'Qt. परिवार की आय का मुख्य स्रोत क्या है?',
      'ग. कृषि',
      '2. पशुपालन',
      '(02. क्या आपके परिवार के पास पशुधन उपलब्ध है?',
      '(क) हाँ. (ख) नहीं',
      '(23. प्रतिदिन कुल दुग्ध उत्पादन बताइए |',
    ].join('\n');
    const cleaned = cleanHindiOcrText(raw);
    expect(cleaned).toContain('Q1. परिवार की आय का मुख्य स्रोत क्या है?');
    expect(cleaned).toContain('1. कृषि');
    expect(cleaned).toContain('Q2. क्या आपके परिवार के पास पशुधन उपलब्ध है?');
    expect(cleaned).toContain('(क) हाँ (ख) नहीं');
    expect(cleaned).toContain('Q3. प्रतिदिन कुल दुग्ध उत्पादन बताइए।');
  });

  it('keeps every PDF section separate across Hindi (भाग क/खंड-अ), Roman (I./II.), Letter (A./B.), ALL-CAPS, and named headings', async () => {
    const { parseRawTextToQuestionnaire } = await import('../lib/documentConverter');

    // Case 1: Hindi lettered sections (भाग क / खंड - ख / अनुभाग 3)
    const hindiText = [
      'सीतापुर शोध सर्वेक्षण',
      'भाग क: सामान्य जानकारी',
      '1. गाँव का नाम क्या है?',
      '2. उत्तरदाता की आयु कितनी है?',
      'खंड - ख: पशुपालन विवरण',
      '1. क्या आपके पास पशुधन है?',
      '(क) हाँ',
      '(ख) नहीं',
      'अनुभाग (3) सरकारी योजनाएँ',
      '1. कौन-सी योजना का लाभ मिला?',
    ].join('\n');
    const hiRes = parseRawTextToQuestionnaire(hindiText, 'hindi.pdf', 'pdf', [{ pageNumber: 1, text: hindiText }], false);
    expect(hiRes.sections.length).toBe(3);
    expect(hiRes.sections.map((s) => s.title)).toEqual([
      'भाग क: सामान्य जानकारी',
      'खंड - ख: पशुपालन विवरण',
      'अनुभाग (3) सरकारी योजनाएँ',
    ]);
    expect(hiRes.questions.filter((q) => q.sectionId === hiRes.sections[0].id).length).toBe(2);
    expect(hiRes.questions.filter((q) => q.sectionId === hiRes.sections[1].id).length).toBe(1);
    expect(hiRes.questions.filter((q) => q.sectionId === hiRes.sections[2].id).length).toBe(1);

    // Case 2: Roman, uppercase letter, and ALL-CAPS headings (NO word "Section")
    const engText = [
      'A. GENERAL INFORMATION',
      '1. Village Name:',
      '2. Respondent Age:',
      'B. LIVESTOCK DETAILS',
      '1. Total Cows:',
      'II. AGRICULTURAL PROFILE',
      '1. Total farmland in acres:',
      'VERIFICATION AND CONSENT',
      '1. Signature:',
    ].join('\n');
    const enRes = parseRawTextToQuestionnaire(engText, 'eng.pdf', 'pdf', [{ pageNumber: 1, text: engText }], false);
    expect(enRes.sections.length).toBe(4);
    expect(enRes.sections.map((s) => s.title)).toEqual([
      'A. GENERAL INFORMATION',
      'B. LIVESTOCK DETAILS',
      'II. AGRICULTURAL PROFILE',
      'VERIFICATION AND CONSENT',
    ]);
    expect(enRes.questions.filter((q) => q.sectionId === enRes.sections[0].id).length).toBe(2);
    expect(enRes.questions.filter((q) => q.sectionId === enRes.sections[1].id).length).toBe(1);
    expect(enRes.questions.filter((q) => q.sectionId === enRes.sections[2].id).length).toBe(1);
    expect(enRes.questions.filter((q) => q.sectionId === enRes.sections[3].id).length).toBe(1);
  });

  it('includes the exact digitized Sitapur Dairy Women Empowerment questionnaire (newrrr.pdf) with 6 sections, English/Hindi separation, no village option, multi-select, and allowDeselect', async () => {
    const { getBuiltInTemplates } = await import('../data/templates');
    const { SITAPUR_EXACT_TEMPLATE_ID } = await import('../data/sitapurDairyWomenTemplate');
    const { formatLabel } = await import('../lib/logic');
    const bundle = getBuiltInTemplates().find((b) => b.questionnaire.id === SITAPUR_EXACT_TEMPLATE_ID);
    expect(bundle).toBeTruthy();
    const { sections, questions } = bundle!.version;
    expect(sections.length).toBe(6);
    expect(sections.map((s) => s.title.split(':')[0])).toEqual([
      'Part A',
      'Part B',
      'Part C',
      'Part D',
      'Part E',
      "Respondent's Special Views / Case Study Notes (Field Investigator's Note)",
    ]);
    expect(sections.map((s) => (s.titleHi || '').split(':')[0])).toEqual([
      'भाग ए',
      'भाग बी',
      'भाग सी',
      'भाग डी',
      'भाग ई',
      'उत्तरदाता के विशेष विचार / केस स्टडी नोट्स',
    ]);
    // Village/block question must be removed
    expect(questions.some((q) => q.variableName === 'village_and_block' || q.id === 'sdw_a_q2')).toBe(false);
    // No Devanagari inside English titles/labels/options/matrix rows/cols
    const hasDevanagari = (s: string) => /[\u0900-\u097F]/.test(s);
    for (const s of sections) {
      expect(hasDevanagari(s.title)).toBe(false);
      expect(hasDevanagari(s.titleHi || '')).toBe(true);
      expect(s.title).not.toBe(s.titleHi);
    }
    for (const q of questions) {
      expect(hasDevanagari(q.label)).toBe(false);
      expect(hasDevanagari(q.labelHi || '')).toBe(true);
      expect(q.label).not.toBe(q.labelHi);
      for (const o of [...(q.options || []), ...(q.matrixRows || []), ...(q.matrixCols || [])]) {
        expect(hasDevanagari(o.label)).toBe(false);
        expect(hasDevanagari(o.labelHi || '')).toBe(true);
        expect(o.label).not.toBe(o.labelHi);
      }
    }
    // formatLabel guards against identical duplicates
    expect(formatLabel('Age', 'उम्र', 'both')).toBe('Age / उम्र');
    expect(formatLabel('उम्र', 'उम्र', 'both')).toBe('उम्र');
    // Every variable name must be unique
    const vars = questions.map((q) => q.variableName);
    expect(new Set(vars).size).toBe(vars.length);
    // Every choice / yes_no / matrix question must support deselecting!
    const selectable = questions.filter((q) =>
      ['single_choice', 'yes_no', 'multiple_choice', 'matrix'].includes(q.type)
    );
    expect(selectable.every((q) => q.allowDeselect === true)).toBe(true);
    // Multi-select questions properly configured
    expect(questions.find((q) => q.variableName === 'milk_selling_channels')?.type).toBe('multiple_choice');
    expect(questions.find((q) => q.variableName === 'savings_location')?.type).toBe('multiple_choice');
    expect(questions.find((q) => q.variableName === 'dairy_problems_faced')?.type).toBe('multiple_choice');
    // Conditional DBT rule linked to bank_single_account === Yes
    const dbt = questions.find((q) => q.variableName === 'milk_money_dbt');
    expect(dbt?.condition?.rules[0].sourceVariable).toBe('bank_single_account');
    expect(dbt?.condition?.rules[0].value).toBe('Yes');
    // Ranking (भाग डी Q1) & Matrix (भाग डी Q2)
    expect(questions.find((q) => q.variableName === 'dairy_income_priority')?.type).toBe('ranking');
    expect(questions.find((q) => q.variableName === 'decision_participation_matrix')?.type).toBe('matrix');
    // Auto-calculated totals
    expect(questions.find((q) => q.variableName === 'cow_total_count')?.formula).toContain('cow_indigenous_count');
    expect(questions.find((q) => q.variableName === 'total_milch_animals')?.formula).toContain('buffalo_count');
  });

  it('prevents respondent ID collisions after deletions and groups duplicate respondents cleanly keeping the best record', async () => {
    const { getNextSequenceNumber, findDuplicateRespondentGroups } = await import('../lib/logic');

    // Gap-safe sequence numbers (deleting RP-0002 must not regenerate RP-0003!)
    expect(getNextSequenceNumber([])).toBe(1);
    expect(getNextSequenceNumber(['RP-0001', 'RP-0003'])).toBe(4);
    expect(getNextSequenceNumber(['SIT-SV-0010', 'SIT-SV-0007', 'manual'])).toBe(11);

    // Duplicate respondent grouping (case-insensitive, trimmed)
    const sample = [
      { id: 'r1', surveyId: 'SV-0001', respondentId: 'RP-0001', status: 'draft', updatedAt: '2026-12-30T10:00:00Z', answers: { name: 'A' } },
      { id: 'r2', surveyId: 'SV-0002', respondentId: ' rp-0001 ', status: 'submitted', updatedAt: '2026-12-30T10:05:00Z', answers: { name: 'A', age: 30 } },
      { id: 'r3', surveyId: 'SV-0003', respondentId: 'RP-0002', status: 'submitted', updatedAt: '2026-12-30T10:10:00Z', answers: { name: 'B' } },
      { id: 'r4', surveyId: 'SV-0004', respondentId: 'RP-0002', status: 'approved', updatedAt: '2026-12-30T10:08:00Z', answers: { name: 'B' } },
      { id: 'r5', surveyId: 'SV-0005', respondentId: 'RP-0003', status: 'submitted', updatedAt: '2026-12-30T10:15:00Z', answers: { name: 'C' } },
    ];
    const dup = findDuplicateRespondentGroups(sample);
    expect(dup.duplicateIdCount).toBe(2);
    expect(dup.duplicateRecordIds.size).toBe(4);
    expect(dup.recommendedKeepIds.has('r2')).toBe(true); // submitted beats draft
    expect(dup.recommendedKeepIds.has('r4')).toBe(true); // approved beats submitted
    expect(dup.extraDuplicateIds.sort()).toEqual(['r1', 'r3']);
    expect(dup.duplicateRecordIds.has('r5')).toBe(false); // unique untouched
  });

  it('computes exact Multiple Response, Ranking (Mean Rank/Borda), Matrix, and Sitapur Women Empowerment Index scores', async () => {
    const {
      computeMultipleResponse,
      computeRankingAnalysis,
      computeMatrixAnalysis,
      computeSitapurEmpowermentScores,
      hasSitapurEmpowermentVars,
    } = await import('../lib/statistics');

    // 1. Multiple Choice (Multiple Response Set)
    const mr = computeMultipleResponse(
      [['A', 'B'], ['A', 'A', 'C'], [], null, ['B']],
      [
        { code: 'A', label: 'Fodder shortage' },
        { code: 'B', label: 'Vet gap' },
        { code: 'C', label: 'Loan issue' },
      ]
    );
    expect(mr.validRespondents).toBe(3);
    expect(mr.missingCount).toBe(2);
    expect(mr.totalSelections).toBe(5);
    expect(mr.rows[0].code).toBe('A'); // tie 2 vs 2
    expect(mr.rows.find((r) => r.code === 'A')?.pctOfRespondents).toBe(66.67);
    expect(mr.rows.find((r) => r.code === 'A')?.pctOfResponses).toBe(40);

    // 2. Ranking (Mean Rank & Borda Score)
    const rk = computeRankingAnalysis(
      [
        ['A', 'B', 'C'],
        ['A', 'C', 'B'],
        ['B', 'A', 'C'],
        [],
      ],
      [
        { code: 'A', label: 'Education' },
        { code: 'B', label: 'Ration' },
        { code: 'C', label: 'Health' },
      ]
    );
    expect(rk.validCount).toBe(3);
    expect(rk.rows[0].code).toBe('A'); // ranked 1st twice, 2nd once -> Borda = 3+3+2 = 8
    expect(rk.rows[0].overallRank).toBe(1);
    expect(rk.rows[0].bordaScore).toBe(8);
    expect(rk.rows[0].meanRank).toBe(1.33);
    expect(rk.rows[0].rankCounts).toEqual([2, 1, 0]);

    // 3. Matrix (Row × Col)
    const mx = computeMatrixAnalysis(
      [
        { A: 'Yes', B: 'No', C: 'Yes' },
        { A: 'Yes', B: 'Yes', C: 'No' },
        { A: 'No', B: 'Yes' },
      ],
      [
        { code: 'A', label: 'Education' },
        { code: 'B', label: 'Health' },
        { code: 'C', label: 'Assets' },
      ],
      [
        { code: 'Yes', label: 'Yes' },
        { code: 'No', label: 'No' },
      ]
    );
    expect(mx.validRecords).toBe(3);
    expect(mx.rows[0].counts).toEqual({ Yes: 2, No: 1 });
    expect(mx.rows[0].percentages.Yes).toBe(66.7);
    expect(mx.rows[2].totalResponses).toBe(2);

    // 4. Sitapur Women Empowerment Index (0–100)
    expect(hasSitapurEmpowermentVars(['milk_money_receiver', 'bank_single_account', 'shg_or_dairy_member', 'social_respect_change'])).toBe(true);
    expect(hasSitapurEmpowermentVars(['respondent_age', 'total_land_ha'])).toBe(false);

    const wei = computeSitapurEmpowermentScores([
      {
        // High empowerment respondent -> 100/100
        milk_money_receiver: 'A',
        bank_single_account: 'Yes',
        milk_money_dbt: 'Yes',
        income_spending_decision: 'A',
        atm_mobile_banking_use: 'A',
        savings_location: ['A', 'B'],
        decision_participation_matrix: { A: 'Yes', B: 'Yes', C: 'Yes' },
        social_respect_change: 'A',
        shg_or_dairy_member: 'Yes',
      },
      {
        // Low empowerment respondent -> 0/100 (bank='No' skips DBT validly with 0 pts)
        milk_money_receiver: 'B',
        bank_single_account: 'No',
        income_spending_decision: 'B',
        atm_mobile_banking_use: 'C',
        savings_location: ['D'],
        decision_participation_matrix: { A: 'No', B: 'No', C: 'No' },
        social_respect_change: 'C',
        shg_or_dairy_member: 'No',
      },
      {
        // Insufficient (<3 answered) -> excluded safely
        bank_single_account: 'Yes',
      },
    ]);
    expect(wei.scoredCount).toBe(2);
    expect(wei.excludedInsufficient).toBe(1);
    expect(wei.scoresByIndex[0]?.score).toBe(100);
    expect(wei.scoresByIndex[0]?.level).toBe('High');
    expect(wei.scoresByIndex[1]?.score).toBe(0);
    expect(wei.scoresByIndex[1]?.level).toBe('Low');
    expect(wei.scoresByIndex[2]).toBeNull();
    expect(wei.stats?.mean).toBe(50);
  });

  it('generates a complete zero-fluff Sitapur Excel workbook with all data & analytics and NO empty/meaningless sheets or columns', async () => {
    const XLSX = await import('xlsx');
    const { buildSitapurDairyWomenTemplate } = await import('../data/sitapurDairyWomenTemplate');
    const tpl = buildSitapurDairyWomenTemplate();
    const project: ResearchProject = {
      id: 'proj_sitapur_clean',
      code: 'SIT',
      title: 'Sitapur Dairy Farming Study',
      topic: 'Dairy & Women Empowerment',
      objectives: '', researchQuestions: '', studyArea: 'Sitapur',
      methodology: 'Primary Survey', researchPeriod: '2026', dataCollectionPeriod: '2026',
      dataType: 'primary', samplingTechnique: 'purposive', targetSampleSize: 100,
      description: '', status: 'active', gpsEnabled: false, anonymizeByDefault: false,
      defaultLanguage: 'both', hierarchyLevels: HIERARCHY_PRESETS.indian_admin.levels,
      createdBy: 'owner', createdAt: '2026-12-30T00:00:00Z', updatedAt: '2026-12-30T00:00:00Z',
    };

    const responses: SurveyResponse[] = [
      {
        id: 's1', projectId: 'proj_sitapur_clean', surveyId: 'SIT-SV-0001', respondentId: 'RP-0001', householdId: 'SIT-SV-0001',
        questionnaireId: tpl.questionnaire.id, questionnaireVersionId: tpl.version.id, versionNumber: 1,
        geoPath: {}, surveyDate: '2026-12-30', surveyTime: '10:00',
        startedAt: '2026-12-30T09:50:00Z', submittedAt: '2026-12-30T10:00:00Z', durationSeconds: 600,
        investigatorId: 'u1', investigatorName: 'Amit', createdBy: 'u1',
        answers: {
          respondent_name: 'Sunita',
          age_group: 'A',
          education_level: 'D',
          family_type: 'B',
          land_availability: 'C',
          cow_indigenous_count: 2,
          cow_jersey_hf_count: 1,
          cow_total_count: 3,
          buffalo_count: 2,
          total_milch_animals: 5,
          daily_milk_production_l: 20,
          milk_home_use_l: 4,
          milk_sold_l: 16,
          milk_selling_channels: ['A', 'B'],
          daily_livestock_hours: 'B',
          monthly_dairy_net_income: 15000,
          milk_money_receiver: 'A',
          bank_single_account: 'Yes',
          milk_money_dbt: 'Yes',
          income_spending_decision: 'A',
          atm_mobile_banking_use: 'A',
          savings_location: ['A', 'B'],
          dairy_income_priority: ['A', 'B', 'C', 'D'],
          decision_participation_matrix: { A: 'Yes', B: 'Yes', C: 'Yes' },
          social_respect_change: 'A',
          shg_or_dairy_member: 'Yes',
          govt_support_status: 'A',
          dairy_problems_faced: ['A', 'D'],
        },
        repeatingData: {},
        attachments: [],
        status: 'submitted',
        syncStatus: 'local',
        syncVersion: 1,
        updatedAt: '2026-12-30T10:00:00Z',
      },
      {
        id: 's2', projectId: 'proj_sitapur_clean', surveyId: 'SIT-SV-0002', respondentId: 'RP-0002', householdId: 'SIT-SV-0002',
        questionnaireId: tpl.questionnaire.id, questionnaireVersionId: tpl.version.id, versionNumber: 1,
        geoPath: {}, surveyDate: '2026-12-30', surveyTime: '10:30',
        startedAt: '2026-12-30T10:20:00Z', submittedAt: '2026-12-30T10:30:00Z', durationSeconds: 600,
        investigatorId: 'u1', investigatorName: 'Amit', createdBy: 'u1',
        answers: {
          respondent_name: 'Meera',
          age_group: 'B',
          education_level: 'B',
          family_type: 'A',
          land_availability: 'B',
          cow_indigenous_count: 1,
          cow_jersey_hf_count: 0,
          cow_total_count: 1,
          buffalo_count: 1,
          total_milch_animals: 2,
          daily_milk_production_l: 8,
          milk_home_use_l: 2,
          milk_sold_l: 6,
          milk_selling_channels: ['A'],
          daily_livestock_hours: 'C',
          monthly_dairy_net_income: 5000,
          milk_money_receiver: 'C',
          bank_single_account: 'No',
          income_spending_decision: 'C',
          atm_mobile_banking_use: 'C',
          savings_location: ['C'],
          dairy_income_priority: ['B', 'A', 'D', 'C'],
          decision_participation_matrix: { A: 'Yes', B: 'No', C: 'No' },
          social_respect_change: 'B',
          shg_or_dairy_member: 'No',
          govt_support_status: 'C',
          dairy_problems_faced: ['A', 'C'],
        },
        repeatingData: {},
        attachments: [],
        status: 'submitted',
        syncStatus: 'local',
        syncVersion: 1,
        updatedAt: '2026-12-30T10:30:00Z',
      },
    ];

    const { workbook } = generateResearchExcelWorkbook({
      project,
      responses,
      geoUnits: [],
      versions: [tpl.version],
      anonymize: false,
      cleanWorkbook: true,
    });

    // Must contain ALL real data + exact analytical sheets
    expect(workbook.SheetNames).toContain('Raw_Data');
    expect(workbook.SheetNames).toContain('Cleaned_Data');
    expect(workbook.SheetNames).toContain('Descriptive_Statistics');
    expect(workbook.SheetNames).toContain('Frequency_Distribution');
    expect(workbook.SheetNames).toContain('Multi_Select_Summary');
    expect(workbook.SheetNames).toContain('Ranking_Summary');
    expect(workbook.SheetNames).toContain('Matrix_Summary');
    expect(workbook.SheetNames).toContain('Women_Empowerment_Index');
    expect(workbook.SheetNames).toContain('Cross_Tabulation');
    expect(workbook.SheetNames).toContain('Codebook');

    // Must NOT contain empty / irrelevant fluff sheets!
    expect(workbook.SheetNames).not.toContain('Geographical_Information');
    expect(workbook.SheetNames).not.toContain('Block_Wise_Summary');
    expect(workbook.SheetNames).not.toContain('Village_Wise_Summary');
    expect(workbook.SheetNames).not.toContain('Charts');
    expect(workbook.SheetNames).not.toContain('Sampling_Summary');
    expect(workbook.SheetNames).not.toContain('Investigator_Summary');
    expect(workbook.SheetNames).not.toContain('Data_Quality_Report');
    expect(workbook.SheetNames).not.toContain('Household_Livestock_Summary');
    expect(workbook.SheetNames).not.toContain('Cow_Details');

    // Descriptive_Statistics must include currency variable monthly_dairy_net_income!
    const descRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets.Descriptive_Statistics);
    const incRow = descRows.find((r) => r.Variable === 'monthly_dairy_net_income');
    expect(incRow?.Mean).toBe(10000);

    // Cleaned_Data must use readable labels, expanded matrix columns, and NO unused metadata columns!
    const cleanRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets.Cleaned_Data);
    expect(cleanRows[0].age_group).toBe('18–30 years');
    expect(cleanRows[0].milk_selling_channels).toContain('Local village milkman');
    expect(cleanRows[0].dairy_income_priority).toContain('#1 ');
    expect(cleanRows[0].decision_participation_matrix_A).toBe('Yes');
    expect(Object.keys(cleanRows[0])).not.toContain('Is_Synthetic_Test');
    expect(Object.keys(cleanRows[0])).not.toContain('Latitude');
    expect(Object.keys(cleanRows[0])).not.toContain('Longitude');
  });

  it('guards real-time multi-device sync conflict resolution and pending local edits against overwrite/loss', async () => {
    const { shouldApplyRemoteChange, shouldDeleteLocalOnRemoteRemoval } = await import('../lib/firebaseCloud');

    // Non-existent local doc should always apply remote
    expect(shouldApplyRemoteChange(undefined, '2026-12-31T08:00:00Z', false)).toBe(true);
    expect(shouldApplyRemoteChange(null, '2026-12-31T08:00:00Z', false)).toBe(true);

    // Strictly newer remote applies; equal or older remote MUST NOT overwrite newer local edit
    expect(shouldApplyRemoteChange('2026-12-31T08:00:00Z', '2026-12-31T08:00:05Z', true)).toBe(true);
    expect(shouldApplyRemoteChange('2026-12-31T08:00:05Z', '2026-12-31T08:00:05Z', true)).toBe(false);
    expect(shouldApplyRemoteChange('2026-12-31T08:00:10Z', '2026-12-31T08:00:05Z', true)).toBe(false);

    // Invalid timestamp handling
    expect(shouldApplyRemoteChange('2026-12-31T08:00:00Z', '', true)).toBe(false);
    expect(shouldApplyRemoteChange('not-a-date', '2026-12-31T08:00:05Z', true)).toBe(true);

    // Remote deletion removes local doc ONLY when there is no unsynced local upsert
    expect(shouldDeleteLocalOnRemoteRemoval(false)).toBe(true);
    expect(shouldDeleteLocalOnRemoteRemoval(true)).toBe(false);
  });

  it('builds a valid thesis-grade Word (.docx) analysis report with all Sitapur analytics and flowcharts', async () => {
    const { Packer } = await import('docx');
    const { buildResearchWordDocument } = await import('../lib/wordExport');
    const { buildSitapurDairyWomenTemplate } = await import('../data/sitapurDairyWomenTemplate');
    const tpl = buildSitapurDairyWomenTemplate();

    const project: ResearchProject = {
      id: 'proj_word_test',
      code: 'SIT',
      title: 'Sitapur Dairy Women Empowerment Study',
      topic: 'Dairy & Women Empowerment',
      objectives: 'Assess income control and empowerment.',
      researchQuestions: '',
      studyArea: 'Sitapur, UP',
      methodology: 'Primary Field Survey',
      researchPeriod: '2026',
      dataCollectionPeriod: '2026',
      dataType: 'primary',
      samplingTechnique: 'purposive',
      targetSampleSize: 100,
      description: '',
      status: 'active',
      gpsEnabled: false,
      anonymizeByDefault: false,
      defaultLanguage: 'both',
      hierarchyLevels: HIERARCHY_PRESETS.indian_admin.levels,
      createdBy: 'owner',
      createdAt: '2026-12-30T00:00:00Z',
      updatedAt: '2026-12-30T00:00:00Z',
    };

    const responses: SurveyResponse[] = [
      {
        id: 'w1',
        projectId: project.id,
        surveyId: 'SIT-SV-0001',
        respondentId: 'RP-0001',
        householdId: 'SIT-SV-0001',
        questionnaireId: tpl.questionnaire.id,
        questionnaireVersionId: tpl.version.id,
        versionNumber: 1,
        geoPath: {},
        surveyDate: '2026-12-30',
        surveyTime: '10:00',
        startedAt: '2026-12-30T09:50:00Z',
        submittedAt: '2026-12-30T10:00:00Z',
        durationSeconds: 600,
        investigatorId: 'u1',
        investigatorName: 'Amit',
        createdBy: 'u1',
        answers: {
          respondent_name: 'Sunita Devi',
          age_group: 'A',
          education_level: 'D',
          family_type: 'B',
          land_availability: 'C',
          cow_total_count: 3,
          buffalo_count: 2,
          total_milch_animals: 5,
          daily_milk_production_l: 20,
          monthly_dairy_net_income: 15000,
          milk_selling_channels: ['A', 'B'],
          milk_money_receiver: 'A',
          bank_single_account: 'Yes',
          milk_money_dbt: 'Yes',
          income_spending_decision: 'A',
          atm_mobile_banking_use: 'A',
          savings_location: ['A', 'B'],
          dairy_income_priority: ['A', 'B', 'C', 'D'],
          decision_participation_matrix: { A: 'Yes', B: 'Yes', C: 'Yes' },
          social_respect_change: 'A',
          shg_or_dairy_member: 'Yes',
        },
        repeatingData: {},
        attachments: [],
        status: 'approved',
        syncStatus: 'local',
        syncVersion: 1,
        updatedAt: '2026-12-30T10:00:00Z',
      },
      {
        id: 'w2',
        projectId: project.id,
        surveyId: 'SIT-SV-0002',
        respondentId: 'RP-0002',
        householdId: 'SIT-SV-0002',
        questionnaireId: tpl.questionnaire.id,
        questionnaireVersionId: tpl.version.id,
        versionNumber: 1,
        geoPath: {},
        surveyDate: '2026-12-30',
        surveyTime: '10:30',
        startedAt: '2026-12-30T10:20:00Z',
        submittedAt: '2026-12-30T10:30:00Z',
        durationSeconds: 600,
        investigatorId: 'u1',
        investigatorName: 'Amit',
        createdBy: 'u1',
        answers: {
          respondent_name: 'Meera Devi',
          age_group: 'B',
          education_level: 'B',
          family_type: 'A',
          land_availability: 'B',
          cow_total_count: 1,
          buffalo_count: 1,
          total_milch_animals: 2,
          daily_milk_production_l: 8,
          monthly_dairy_net_income: 5000,
          milk_selling_channels: ['A'],
          milk_money_receiver: 'C',
          bank_single_account: 'No',
          income_spending_decision: 'C',
          atm_mobile_banking_use: 'C',
          savings_location: ['C'],
          dairy_income_priority: ['B', 'A', 'D', 'C'],
          decision_participation_matrix: { A: 'Yes', B: 'No', C: 'No' },
          social_respect_change: 'B',
          shg_or_dairy_member: 'No',
        },
        repeatingData: {},
        attachments: [],
        status: 'submitted',
        syncStatus: 'local',
        syncVersion: 1,
        updatedAt: '2026-12-30T10:30:00Z',
      },
    ];

    const { doc, summary } = buildResearchWordDocument({
      project,
      responses,
      geoUnits: [],
      versions: [tpl.version],
      language: 'both',
      anonymize: true,
      includeFlowCharts: true,
      includeCharts: true,
      includeCodebook: true,
      includeRawDataAppendix: true,
    });

    expect(summary.fileName).toMatch(/^SIT_Analysis_Report_.*_ANON\.docx$/);
    expect(summary.recordCount).toBe(2);
    expect(summary.sectionsIncluded).toContain('Executive Summary');
    expect(summary.sectionsIncluded).toContain('Research & Methodology Flow Charts');
    expect(summary.sectionsIncluded).toContain('Descriptive Statistics');
    expect(summary.sectionsIncluded).toContain('Frequency Distribution');
    expect(summary.sectionsIncluded).toContain('Multiple-Choice Analysis');
    expect(summary.sectionsIncluded).toContain('Ranking Analysis');
    expect(summary.sectionsIncluded).toContain('Matrix / Grid Analysis');
    expect(summary.sectionsIncluded).toContain('Women Empowerment Index (0–100)');
    expect(summary.sectionsIncluded).toContain('Cross-Tabulation & Chi-Square');
    expect(summary.sectionsIncluded).toContain('Methodology Summary (Data Used, Why & How)');
    expect(summary.sectionsIncluded).toContain('Codebook');
    expect(summary.sectionsIncluded).toContain('Respondent Data Appendix');
    // Must not falsely generate Data Quality warnings when geoUnits is empty
    expect(summary.sectionsIncluded).not.toContain('Data Quality Report');

    const buf = await Packer.toBuffer(doc);
    // Valid OOXML PKZIP signature: "PK\x03\x04"
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf.byteLength).toBeGreaterThan(5000);

    // Toggle off codebook & appendix cleanly
    const slim = buildResearchWordDocument({
      project,
      responses,
      versions: [tpl.version],
      includeCodebook: false,
      includeRawDataAppendix: false,
    });
    expect(slim.summary.sectionsIncluded).not.toContain('Codebook');
    expect(slim.summary.sectionsIncluded).not.toContain('Respondent Data Appendix');
  });

  it('produces clear Data Used / Why / How methodology explanations across EN, HI, and Both', async () => {
    const notes = await import('../lib/analysisNotes');
    for (const lang of ['en', 'hi', 'both'] as const) {
      const d = notes.buildDescriptiveNote({ variablesText: 'monthly_dairy_net_income', validN: 12, missingCount: 1, lang });
      const w = notes.buildWeiNote({ scoredCount: 10, excludedInsufficient: 2, lang });
      expect(d.dataUsed).toContain('12');
      expect(d.whyDone.length).toBeGreaterThan(20);
      expect(d.howDone.length).toBeGreaterThan(20);
      expect(w.dataUsed).toContain('10');
      expect(w.howDone).toContain('100');
    }
  });

  it('strictly shows ONLY villages linked to the selected Block code/id (no orphans, no leaks, skips empty levels)', async () => {
    const {
      filterGeoUnitsBySelectedAncestors,
      filterDependentDropdownOptions,
      getVillagesForBlock,
    } = await import('../lib/logic');

    const levels = [
      { id: 'district', name: 'District' },
      { id: 'block', name: 'Block' },
      { id: 'gram_panchayat', name: 'Gram Panchayat' }, // empty intermediate level!
      { id: 'village', name: 'Village' },
    ];
    const units = [
      { id: 'blk_a', levelId: 'block', parentId: null, code: 'BLK-01', name: 'Mishrikh' },
      { id: 'blk_b', levelId: 'block', parentId: null, code: 'BLK-02', name: 'Laharpur' },
      { id: 'vil_1', levelId: 'village', parentId: 'blk_a', code: 'VIL-01', name: 'Rampur' },
      { id: 'vil_2', levelId: 'village', parentId: 'BLK-01', code: 'VIL-02', name: 'Sitapur Khas' }, // code fallback
      { id: 'vil_3', levelId: 'village', parentId: 'blk_b', code: 'VIL-03', name: 'Kamlapur' },
      { id: 'vil_orphan', levelId: 'village', parentId: null, code: 'VIL-99', name: 'Unlinked Village' },
    ];

    // Before selecting a block -> MUST wait for Block (no dump of all villages!)
    const waiting = filterGeoUnitsBySelectedAncestors(units, levels, 3, {});
    expect(waiting.waitingForParentName).toBe('Block');
    expect(waiting.candidates).toEqual([]);

    // Block A selected -> ONLY Rampur & Sitapur Khas (excludes Laharpur's Kamlapur AND orphan!)
    const forA = filterGeoUnitsBySelectedAncestors(units, levels, 3, { block: 'blk_a' });
    expect(forA.waitingForParentName).toBeNull();
    expect(forA.candidates.map((u) => u.name)).toEqual(['Rampur', 'Sitapur Khas']);

    // Block B selected -> ONLY Kamlapur
    const forB = filterGeoUnitsBySelectedAncestors(units, levels, 3, { block: 'blk_b' });
    expect(forB.candidates.map((u) => u.name)).toEqual(['Kamlapur']);

    // Dependent dropdown strictly matches normalized parentCode & hides unlinked options
    const opts = [
      { code: 'V1', label: 'Village 1', parentCode: 'blk-01' },
      { code: 'V2', label: 'Village 2', parentCode: 'BLK-02' },
      { code: 'V3', label: 'Unlinked' },
    ];
    expect(filterDependentDropdownOptions(opts, 'block_code', '').length).toBe(0);
    expect(filterDependentDropdownOptions(opts, 'block_code', ' BLK-01 ').map((o) => o.code)).toEqual(['V1']);

    // Filter dropdown helper for DataManagement / Export
    const resps = [
      { geoPath: { block: { name: 'Mishrikh', code: 'BLK-01' }, village: { name: 'Rampur', code: 'VIL-01' } } },
      { geoPath: { block: { name: 'Laharpur', code: 'BLK-02' }, village: { name: 'Kamlapur', code: 'VIL-03' } } },
    ];
    expect(getVillagesForBlock(resps, 'BLK-01')).toEqual(['Rampur']);
    expect(getVillagesForBlock(resps, 'Laharpur')).toEqual(['Kamlapur']);
    expect(getVillagesForBlock(resps, 'all')).toEqual(['Kamlapur', 'Rampur']);
  });
});

