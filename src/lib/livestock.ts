import type {
  IndividualAnimalRecord,
  LivestockCategoryDef,
  LivestockCountingMethod,
  LivestockRecord,
} from '../types';

export interface LivestockSummaryStats {
  totalCows: number;
  totalBuffaloes: number;
  totalOxBull: number;
  totalCalves: number;
  totalHeifers: number;
  totalGoats: number;
  totalSheep: number;
  totalPigs: number;
  totalPoultry: number;
  totalOther: number;
  totalMale: number;
  totalFemale: number;
  totalIndigenous: number;
  totalCrossbred: number;
  totalDailyMilkLiters: number;
  rawSumAllCategories: number;
  excludedYoungCount: number; // Excluded when countingMethod === 'young_inside_parent'
  totalLivestock: number; // Validated non-double-counted total!
  byCategory: Array<{
    code: string;
    name: string;
    count: number;
    male: number;
    female: number;
    percentage: number;
    dailyMilkLiters: number;
    includedInTotal: boolean;
  }>;
  warnings: string[];
}

export function isYoungStockCategory(code: string, categories?: LivestockCategoryDef[]): boolean {
  if (code === 'calf' || code === 'heifer') return true;
  const def = categories?.find((c) => c.code === code);
  return Boolean(def?.isYoungStock);
}

/**
 * Computes validated household or multi-household livestock totals with explicit double-counting protection.
 * - `separate_categories`: Calves & Heifers are NOT included inside Cow/Buffalo counts, so ALL categories sum into Total Livestock.
 * - `young_inside_parent`: Calves & Heifers are subsets already counted inside Cow/Buffalo totals, so they are EXCLUDED from Total Livestock sum.
 */
export function computeLivestockSummary(
  records: LivestockRecord[],
  countingMethod: LivestockCountingMethod = 'separate_categories',
  categories?: LivestockCategoryDef[],
  individualAnimals?: IndividualAnimalRecord[]
): LivestockSummaryStats {
  const warnings: string[] = [];
  const catTotals = new Map<
    string,
    { code: string; name: string; count: number; male: number; female: number; milk: number; included: boolean }
  >();

  let totalMale = 0;
  let totalFemale = 0;
  let totalIndigenous = 0;
  let totalCrossbred = 0;
  let totalDailyMilkLiters = 0;
  let rawSumAllCategories = 0;
  let excludedYoungCount = 0;
  let totalLivestock = 0;

  for (const r of records) {
    const qty = Math.max(0, Number(r.totalCount) || 0);
    const male = Math.max(0, Number(r.maleCount) || 0);
    const female = Math.max(0, Number(r.femaleCount) || 0);
    const ind = Math.max(0, Number(r.indigenousCount) || 0);
    const cross = Math.max(0, Number(r.crossbredCount) || 0);
    const milk = Math.max(0, Number(r.dailyMilkLiters) || 0);

    const young = isYoungStockCategory(r.categoryCode, categories);
    const shouldExclude =
      Boolean(r.includedInParentTotal) || (countingMethod === 'young_inside_parent' && young);

    rawSumAllCategories += qty;
    if (shouldExclude) {
      excludedYoungCount += qty;
    } else {
      totalLivestock += qty;
      totalMale += male;
      totalFemale += female;
      totalIndigenous += ind;
      totalCrossbred += cross;
    }
    totalDailyMilkLiters += milk;

    // Validate category-level breakdowns
    if (male + female > qty) {
      warnings.push(`${r.categoryName} (${r.householdId}): Male (${male}) + Female (${female}) exceeds Total (${qty}).`);
    }
    if (ind + cross > qty) {
      warnings.push(`${r.categoryName} (${r.householdId}): Indigenous (${ind}) + Crossbred (${cross}) exceeds Total (${qty}).`);
    }
    const ageSum = (Number(r.ageYoungCount) || 0) + (Number(r.ageAdultCount) || 0) + (Number(r.ageOldCount) || 0);
    if (ageSum > qty) {
      warnings.push(`${r.categoryName} (${r.householdId}): Age breakdown sum (${ageSum}) exceeds Total (${qty}).`);
    }

    const prev = catTotals.get(r.categoryCode) || {
      code: r.categoryCode,
      name: r.categoryName,
      count: 0,
      male: 0,
      female: 0,
      milk: 0,
      included: !shouldExclude,
    };
    prev.count += qty;
    prev.male += male;
    prev.female += female;
    prev.milk += milk;
    prev.included = !shouldExclude;
    catTotals.set(r.categoryCode, prev);
  }

  // Cross-check individual animal count if provided
  if (individualAnimals && individualAnimals.length > 0) {
    const indByCat = new Map<string, number>();
    for (const a of individualAnimals) {
      indByCat.set(a.categoryCode, (indByCat.get(a.categoryCode) || 0) + 1);
    }
    for (const [code, cnt] of indByCat.entries()) {
      const cat = catTotals.get(code);
      if (cat && cat.count > 0 && cnt !== cat.count) {
        warnings.push(`${cat.name}: Individual animal rows (${cnt}) differ from aggregate count (${cat.count}).`);
      }
    }
  }

  const getC = (code: string) => catTotals.get(code)?.count || 0;
  const knownCodes = new Set(['cow', 'buffalo', 'ox_bull', 'calf', 'heifer', 'goat', 'sheep', 'pig', 'poultry']);
  let totalOther = 0;
  for (const [code, v] of catTotals.entries()) {
    if (!knownCodes.has(code)) totalOther += v.count;
  }

  const denom = totalLivestock > 0 ? totalLivestock : 1;
  const byCategory = Array.from(catTotals.values()).map((c) => ({
    code: c.code,
    name: c.name,
    count: c.count,
    male: c.male,
    female: c.female,
    percentage: c.included && totalLivestock > 0 ? Math.round((c.count / denom) * 1000) / 10 : 0,
    dailyMilkLiters: Math.round(c.milk * 100) / 100,
    includedInTotal: c.included,
  }));

  return {
    totalCows: getC('cow'),
    totalBuffaloes: getC('buffalo'),
    totalOxBull: getC('ox_bull'),
    totalCalves: getC('calf'),
    totalHeifers: getC('heifer'),
    totalGoats: getC('goat'),
    totalSheep: getC('sheep'),
    totalPigs: getC('pig'),
    totalPoultry: getC('poultry'),
    totalOther,
    totalMale,
    totalFemale,
    totalIndigenous,
    totalCrossbred,
    totalDailyMilkLiters: Math.round(totalDailyMilkLiters * 100) / 100,
    rawSumAllCategories,
    excludedYoungCount,
    totalLivestock,
    byCategory,
    warnings,
  };
}

/**
 * Converts a legacy flat repeatingData.Livestock_Records array into structured LivestockRecord rows
 * without losing any historical data.
 */
export function convertLegacyRepeatToLivestockRecords(
  legacyRows: Array<Record<string, unknown>>,
  meta: {
    projectId: string;
    responseId: string;
    surveyId: string;
    householdId: string;
    respondentId: string;
    blockId?: string;
    blockCode?: string;
    blockName?: string;
    villageId?: string;
    villageCode?: string;
    villageName?: string;
    createdAt?: string;
  }
): LivestockRecord[] {
  const now = meta.createdAt || new Date().toISOString();
  const mapCode = (s: string) => {
    const low = s.toLowerCase();
    if (low.includes('cow')) return { code: 'cow', name: 'Cow' };
    if (low.includes('buff')) return { code: 'buffalo', name: 'Buffalo' };
    if (low.includes('ox') || low.includes('bull')) return { code: 'ox_bull', name: 'Ox / Bull' };
    if (low.includes('heifer')) return { code: 'heifer', name: 'Heifer' };
    if (low.includes('calf')) return { code: 'calf', name: 'Calf' };
    if (low.includes('goat')) return { code: 'goat', name: 'Goat' };
    if (low.includes('sheep')) return { code: 'sheep', name: 'Sheep' };
    if (low.includes('pig')) return { code: 'pig', name: 'Pig' };
    if (low.includes('poultry') || low.includes('chicken')) return { code: 'poultry', name: 'Poultry' };
    return { code: low.replace(/[^a-z0-9]+/g, '_') || 'other', name: s || 'Other' };
  };

  return legacyRows
    .filter((row) => row && (row.animal_type || row.categoryName || row.count))
    .map((row, idx) => {
      const cat = mapCode(String(row.categoryCode || row.categoryName || row.animal_type || 'other'));
      const total = Math.max(0, Number(row.totalCount ?? row.count ?? 0) || 0);
      return {
        id: String(row.id || `lrec_mig_${meta.responseId}_${idx}`),
        projectId: meta.projectId,
        responseId: meta.responseId,
        surveyId: meta.surveyId,
        householdId: meta.householdId,
        respondentId: meta.respondentId,
        blockId: meta.blockId,
        blockCode: meta.blockCode,
        blockName: meta.blockName,
        villageId: meta.villageId,
        villageCode: meta.villageCode,
        villageName: meta.villageName,
        categoryId: `lcat_${cat.code}`,
        categoryCode: cat.code,
        categoryName: cat.name,
        entryMode: (row.entryMode === 'individual' ? 'individual' : 'aggregate'),
        totalCount: total,
        maleCount: row.maleCount !== undefined ? Number(row.maleCount) : undefined,
        femaleCount: row.femaleCount !== undefined ? Number(row.femaleCount) : undefined,
        indigenousCount: row.indigenousCount !== undefined ? Number(row.indigenousCount) : undefined,
        indigenousBreed: row.indigenousBreed ? String(row.indigenousBreed) : (row.breed ? String(row.breed) : undefined),
        crossbredCount: row.crossbredCount !== undefined ? Number(row.crossbredCount) : undefined,
        crossbredBreed: row.crossbredBreed ? String(row.crossbredBreed) : undefined,
        dailyMilkLiters: row.dailyMilkLiters !== undefined ? Number(row.dailyMilkLiters) : (row.daily_milk_liters !== undefined ? Number(row.daily_milk_liters) : undefined),
        purpose: Array.isArray(row.purpose) ? row.purpose.map(String) : row.purpose ? [String(row.purpose)] : undefined,
        purposeText: row.purposeText ? String(row.purposeText) : (typeof row.purpose === 'string' ? row.purpose : undefined),
        includedInParentTotal: Boolean(row.includedInParentTotal),
        createdAt: now,
        updatedAt: now,
      };
    });
}
