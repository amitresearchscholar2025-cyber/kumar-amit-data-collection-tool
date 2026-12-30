/**
 * Local, zero-cost, mathematically verified Statistical Analysis Engine
 * for KumarAmit Data Collection Tool.
 *
 * Includes exact special functions (logGamma, regularized incomplete gamma P/Q,
 * regularized incomplete beta I_x) so p-values for Chi-Square, t-tests, F-tests (ANOVA),
 * Pearson/Spearman correlations, and Linear Regression are computed accurately offline
 * without any server or paid statistical package.
 */

export function round(val: number, digits = 4): number {
  if (!Number.isFinite(val)) return NaN;
  const f = Math.pow(10, digits);
  return Math.round(val * f) / f;
}

// Lanczos approximation of ln(Gamma(z))
export function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const z1 = z - 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) x += p[i] / (z1 + i);
  const t = z1 + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z1 + 0.5) * Math.log(t) - t + Math.log(x);
}

// Upper regularized incomplete gamma Q(a, x) — used for Chi-Square p-value
export function gammaQ(a: number, x: number): number {
  if (x < 0 || a <= 0) return NaN;
  if (x === 0) return 1;
  if (x < a + 1) {
    return 1 - gammaPSeries(a, x);
  }
  return gammaQCF(a, x);
}

function gammaPSeries(a: number, x: number): number {
  const EPS = 1e-12;
  const MAXIT = 200;
  let sum = 1 / a;
  let del = sum;
  let ap = a;
  for (let n = 1; n <= MAXIT; n++) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * EPS) break;
  }
  return sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
}

function gammaQCF(a: number, x: number): number {
  const EPS = 1e-12;
  const FPMIN = 1e-300;
  const MAXIT = 200;
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= MAXIT; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
}

// Regularized incomplete beta I_x(a, b) — used for Student-t and F-distribution p-values
export function betai(a: number, b: number, x: number): number {
  if (x < 0 || x > 1) return NaN;
  if (x === 0) return 0;
  if (x === 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 1e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

export function chiSquarePValue(chiSq: number, df: number): number {
  if (!Number.isFinite(chiSq) || chiSq < 0 || df <= 0) return NaN;
  return Math.max(0, Math.min(1, gammaQ(df / 2, chiSq / 2)));
}

export function tTwoTailedPValue(t: number, df: number): number {
  if (!Number.isFinite(t) || df <= 0) return NaN;
  const x = df / (df + t * t);
  return Math.max(0, Math.min(1, betai(df / 2, 0.5, x)));
}

export function fUpperPValue(f: number, df1: number, df2: number): number {
  if (!Number.isFinite(f) || f < 0 || df1 <= 0 || df2 <= 0) return NaN;
  const x = df2 / (df2 + df1 * f);
  return Math.max(0, Math.min(1, betai(df2 / 2, df1 / 2, x)));
}

export function extractNumericValues(rawValues: unknown[], missingStrategy: 'exclude' | 'zero' = 'exclude'): { values: number[]; missing: number } {
  const values: number[] = [];
  let missing = 0;
  for (const v of rawValues) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') {
      missing++;
      if (missingStrategy === 'zero') values.push(0);
      continue;
    }
    const n = Number(v);
    if (Number.isFinite(n)) values.push(n);
    else {
      missing++;
      if (missingStrategy === 'zero') values.push(0);
    }
  }
  return { values, missing };
}

export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * p;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export interface DescriptiveResult {
  n: number;
  missing: number;
  total: number;
  sum: number;
  mean: number;
  median: number;
  modes: number[];
  min: number;
  max: number;
  range: number;
  q1: number;
  q2: number;
  q3: number;
  iqr: number;
  varianceSample: number;
  variancePop: number;
  sdSample: number;
  sdPop: number;
  seMean: number;
  ci95Low: number;
  ci95High: number;
  skewness: number;
  whiskerLow: number;
  whiskerHigh: number;
  outliers: number[];
}

export function computeDescriptive(rawValues: unknown[], missingStrategy: 'exclude' | 'zero' = 'exclude'): DescriptiveResult | null {
  const { values, missing } = extractNumericValues(rawValues, missingStrategy);
  const n = values.length;
  if (n === 0) return null;

  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((a, b) => a + b, 0);
  const mean = sum / n;
  const median = quantile(sorted, 0.5);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;

  // Mode(s)
  const counts = new Map<number, number>();
  let maxFreq = 0;
  for (const v of values) {
    const c = (counts.get(v) || 0) + 1;
    counts.set(v, c);
    if (c > maxFreq) maxFreq = c;
  }
  const modes = maxFreq > 1 ? Array.from(counts.entries()).filter(([, c]) => c === maxFreq).map(([v]) => v).sort((a, b) => a - b) : [];

  const sumSq = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0);
  const variancePop = sumSq / n;
  const varianceSample = n > 1 ? sumSq / (n - 1) : 0;
  const sdPop = Math.sqrt(variancePop);
  const sdSample = Math.sqrt(varianceSample);
  const seMean = n > 0 ? sdSample / Math.sqrt(n) : NaN;
  const ci95Low = mean - 1.96 * seMean;
  const ci95High = mean + 1.96 * seMean;

  let skewness = NaN;
  if (n >= 3 && sdSample > 0) {
    const m3 = values.reduce((acc, v) => acc + Math.pow((v - mean) / sdSample, 3), 0);
    skewness = (n / ((n - 1) * (n - 2))) * m3;
  }

  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;
  const nonOutliers = sorted.filter((v) => v >= lowerFence && v <= upperFence);
  const outliers = sorted.filter((v) => v < lowerFence || v > upperFence);

  return {
    n,
    missing,
    total: rawValues.length,
    sum: round(sum, 4),
    mean: round(mean, 4),
    median: round(median, 4),
    modes: modes.slice(0, 5),
    min: sorted[0],
    max: sorted[sorted.length - 1],
    range: round(sorted[sorted.length - 1] - sorted[0], 4),
    q1: round(q1, 4),
    q2: round(median, 4),
    q3: round(q3, 4),
    iqr: round(iqr, 4),
    varianceSample: round(varianceSample, 4),
    variancePop: round(variancePop, 4),
    sdSample: round(sdSample, 4),
    sdPop: round(sdPop, 4),
    seMean: round(seMean, 4),
    ci95Low: round(ci95Low, 4),
    ci95High: round(ci95High, 4),
    skewness: Number.isFinite(skewness) ? round(skewness, 4) : NaN,
    whiskerLow: nonOutliers.length ? nonOutliers[0] : sorted[0],
    whiskerHigh: nonOutliers.length ? nonOutliers[nonOutliers.length - 1] : sorted[sorted.length - 1],
    outliers,
  };
}

export interface FrequencyRow {
  category: string;
  frequency: number;
  percentage: number; // of total incl missing
  validPercentage: number;
  cumulativePercentage: number;
}

export function computeFrequency(rawValues: unknown[]): { rows: FrequencyRow[]; total: number; validCount: number; missingCount: number } {
  const counts = new Map<string, number>();
  let missingCount = 0;

  for (const v of rawValues) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) {
      missingCount++;
      continue;
    }
    if (Array.isArray(v)) {
      for (const item of v) {
        const key = String(item);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    } else {
      const key = String(v);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  const total = rawValues.length;
  const validCount = total - missingCount;
  const sortedEntries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);

  let cum = 0;
  const rows: FrequencyRow[] = sortedEntries.map(([category, frequency]) => {
    const validPct = validCount > 0 ? (frequency / validCount) * 100 : 0;
    cum += validPct;
    return {
      category,
      frequency,
      percentage: round(total > 0 ? (frequency / total) * 100 : 0, 2),
      validPercentage: round(validPct, 2),
      cumulativePercentage: round(Math.min(100, cum), 2),
    };
  });

  return { rows, total, validCount, missingCount };
}

export interface HistogramBin {
  label: string;
  low: number;
  high: number;
  midpoint: number;
  count: number;
}

export function computeHistogram(values: number[], numBins?: number): HistogramBin[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const k = numBins || Math.max(4, Math.min(12, Math.ceil(1 + 3.322 * Math.log10(values.length))));
  if (min === max) {
    return [{ label: `${round(min, 2)}`, low: min, high: max, midpoint: min, count: values.length }];
  }
  const width = (max - min) / k;
  const bins: HistogramBin[] = Array.from({ length: k }, (_, i) => {
    const low = min + i * width;
    const high = i === k - 1 ? max : low + width;
    return {
      label: `${round(low, 1)}–${round(high, 1)}`,
      low: round(low, 2),
      high: round(high, 2),
      midpoint: round((low + high) / 2, 2),
      count: 0,
    };
  });
  for (const v of values) {
    const idx = Math.min(k - 1, Math.floor((v - min) / width));
    bins[idx].count++;
  }
  return bins;
}

export interface CrossTabResult {
  rowLabels: string[];
  colLabels: string[];
  observed: number[][];
  expected: number[][];
  rowTotals: number[];
  colTotals: number[];
  grandTotal: number;
  chiSquare: number | null;
  df: number;
  pValue: number | null;
  cramersV: number | null;
  lowExpectedCellsPct: number;
  warnings: string[];
}

export function computeCrossTab(rows: unknown[], cols: unknown[]): CrossTabResult | null {
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < Math.min(rows.length, cols.length); i++) {
    const r = rows[i];
    const c = cols[i];
    if (r === null || r === undefined || r === '' || c === null || c === undefined || c === '') continue;
    pairs.push([String(r), String(c)]);
  }
  if (pairs.length === 0) return null;

  const rowLabels = Array.from(new Set(pairs.map((p) => p[0]))).sort();
  const colLabels = Array.from(new Set(pairs.map((p) => p[1]))).sort();
  const rIdx = new Map(rowLabels.map((l, i) => [l, i]));
  const cIdx = new Map(colLabels.map((l, i) => [l, i]));

  const observed = rowLabels.map(() => colLabels.map(() => 0));
  for (const [r, c] of pairs) observed[rIdx.get(r)!][cIdx.get(c)!]++;

  const rowTotals = observed.map((r) => r.reduce((a, b) => a + b, 0));
  const colTotals = colLabels.map((_, j) => observed.reduce((a, r) => a + r[j], 0));
  const grandTotal = pairs.length;

  const expected = rowLabels.map((_, i) => colLabels.map((_, j) => (rowTotals[i] * colTotals[j]) / grandTotal));
  const warnings: string[] = [];

  const R = rowLabels.length;
  const C = colLabels.length;
  const df = (R - 1) * (C - 1);

  let lowExp = 0;
  const totalCells = R * C;
  let chiSq = 0;
  for (let i = 0; i < R; i++) {
    for (let j = 0; j < C; j++) {
      const e = expected[i][j];
      if (e < 5) lowExp++;
      if (e > 0) chiSq += Math.pow(observed[i][j] - e, 2) / e;
    }
  }
  const lowExpectedCellsPct = round((lowExp / totalCells) * 100, 1);

  if (df <= 0) {
    warnings.push('Chi-Square requires at least 2 categories in both row and column variables.');
    return { rowLabels, colLabels, observed, expected, rowTotals, colTotals, grandTotal, chiSquare: null, df, pValue: null, cramersV: null, lowExpectedCellsPct, warnings };
  }
  if (lowExpectedCellsPct > 20) {
    warnings.push(`${lowExpectedCellsPct}% of cells have expected count < 5. Chi-Square asymptotic approximation may be unreliable (consider Fisher's exact test or merging sparse categories).`);
  }
  if (grandTotal < 20) {
    warnings.push(`Small sample size (n = ${grandTotal}). Interpret p-value cautiously.`);
  }

  const pValue = chiSquarePValue(chiSq, df);
  const kMin = Math.min(R - 1, C - 1);
  const cramersV = kMin > 0 ? Math.sqrt(chiSq / (grandTotal * kMin)) : 0;

  return {
    rowLabels,
    colLabels,
    observed,
    expected: expected.map((r) => r.map((v) => round(v, 2))),
    rowTotals,
    colTotals,
    grandTotal,
    chiSquare: round(chiSq, 4),
    df,
    pValue: round(pValue, 5),
    cramersV: round(cramersV, 4),
    lowExpectedCellsPct,
    warnings,
  };
}

function rankWithTies(arr: number[]): number[] {
  const indexed = arr.map((val, idx) => ({ val, idx })).sort((a, b) => a.val - b.val);
  const ranks = new Array<number>(arr.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].val === indexed[i].val) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].idx] = avgRank;
    i = j + 1;
  }
  return ranks;
}

export interface CorrelationResult {
  n: number;
  method: 'pearson' | 'spearman';
  r: number | null;
  rSquared: number | null;
  tStat: number | null;
  df: number;
  pValue: number | null;
  strength: string;
  warnings: string[];
}

export function computeCorrelation(rawX: unknown[], rawY: unknown[], method: 'pearson' | 'spearman' = 'pearson'): CorrelationResult {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < Math.min(rawX.length, rawY.length); i++) {
    const xv = Number(rawX[i]);
    const yv = Number(rawY[i]);
    if (
      rawX[i] !== null && rawX[i] !== undefined && rawX[i] !== '' &&
      rawY[i] !== null && rawY[i] !== undefined && rawY[i] !== '' &&
      Number.isFinite(xv) && Number.isFinite(yv)
    ) {
      xs.push(xv);
      ys.push(yv);
    }
  }
  const n = xs.length;
  const warnings: string[] = [];
  if (n < 3) {
    warnings.push(`At least 3 paired numeric observations are required (found n = ${n}).`);
    return { n, method, r: null, rSquared: null, tStat: null, df: Math.max(0, n - 2), pValue: null, strength: 'Insufficient data', warnings };
  }

  const a = method === 'spearman' ? rankWithTies(xs) : xs;
  const b = method === 'spearman' ? rankWithTies(ys) : ys;
  const meanA = a.reduce((s, v) => s + v, 0) / n;
  const meanB = b.reduce((s, v) => s + v, 0) / n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }

  if (denA === 0 || denB === 0) {
    warnings.push('One or both variables have zero variance (all values are identical). Correlation is undefined.');
    return { n, method, r: null, rSquared: null, tStat: null, df: n - 2, pValue: null, strength: 'Undefined', warnings };
  }

  const r = num / Math.sqrt(denA * denB);
  const clamped = Math.max(-1, Math.min(1, r));
  const df = n - 2;
  const tStat = Math.abs(clamped) >= 0.9999999 ? Infinity : (clamped * Math.sqrt(df)) / Math.sqrt(1 - clamped * clamped);
  const pValue = Number.isFinite(tStat) ? tTwoTailedPValue(tStat, df) : 0;

  if (n < 30 && method === 'pearson') {
    warnings.push('Sample size < 30: Pearson r assumes bivariate normality and is sensitive to outliers.');
  }

  const absR = Math.abs(clamped);
  const strength =
    absR >= 0.8 ? 'Very Strong' :
    absR >= 0.6 ? 'Strong' :
    absR >= 0.4 ? 'Moderate' :
    absR >= 0.2 ? 'Weak' : 'Very Weak / Negligible';

  return {
    n,
    method,
    r: round(clamped, 4),
    rSquared: round(clamped * clamped, 4),
    tStat: Number.isFinite(tStat) ? round(tStat, 4) : null,
    df,
    pValue: round(pValue, 5),
    strength: `${strength} (${clamped >= 0 ? 'Positive' : 'Negative'})`,
    warnings,
  };
}

export interface RegressionResult {
  n: number;
  slope: number;
  intercept: number;
  r: number;
  rSquared: number;
  adjRSquared: number;
  stdErrorEstimate: number;
  slopeSE: number;
  tStat: number;
  fStat: number;
  dfRegression: number;
  dfResidual: number;
  pValue: number;
  equation: string;
  points: Array<{ x: number; y: number; predicted: number; residual: number }>;
  warnings: string[];
}

export function computeLinearRegression(rawX: unknown[], rawY: unknown[]): RegressionResult | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < Math.min(rawX.length, rawY.length); i++) {
    const xv = Number(rawX[i]);
    const yv = Number(rawY[i]);
    if (
      rawX[i] !== null && rawX[i] !== undefined && rawX[i] !== '' &&
      rawY[i] !== null && rawY[i] !== undefined && rawY[i] !== '' &&
      Number.isFinite(xv) && Number.isFinite(yv)
    ) {
      xs.push(xv);
      ys.push(yv);
    }
  }
  const n = xs.length;
  if (n < 3) return null;

  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - meanX) ** 2;
    sxy += (xs[i] - meanX) * (ys[i] - meanY);
    syy += (ys[i] - meanY) ** 2;
  }
  if (sxx === 0 || syy === 0) return null;

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const rawPredicted = xs.map((x) => intercept + slope * x);
  const points = xs.map((x, i) => ({
    x,
    y: ys[i],
    predicted: round(rawPredicted[i], 4),
    residual: round(ys[i] - rawPredicted[i], 4),
  }));

  const sse = rawPredicted.reduce((a, pred, i) => a + (ys[i] - pred) ** 2, 0);
  const ssr = Math.max(0, syy - sse);
  const rSquared = ssr / syy;
  const adjRSquared = 1 - ((1 - rSquared) * (n - 1)) / (n - 2);
  const dfResidual = n - 2;
  const mse = sse / dfResidual;
  const stdErrorEstimate = Math.sqrt(mse);
  const slopeSE = Math.sqrt(mse / sxx);
  const tStat = slopeSE > 0 ? slope / slopeSE : Infinity;
  const fStat = mse > 0 ? ssr / mse : Infinity;
  const pValue = Number.isFinite(tStat) ? tTwoTailedPValue(tStat, dfResidual) : 0;
  const r = Math.sign(slope) * Math.sqrt(Math.max(0, rSquared));

  const warnings: string[] = [];
  if (n < 20) warnings.push(`Small sample (n = ${n}). Check linearity and residual normality.`);
  warnings.push('Assumptions: linear relationship, independent errors, homoscedasticity, and approximately normal residuals.');

  return {
    n,
    slope: round(slope, 4),
    intercept: round(intercept, 4),
    r: round(r, 4),
    rSquared: round(rSquared, 4),
    adjRSquared: round(adjRSquared, 4),
    stdErrorEstimate: round(stdErrorEstimate, 4),
    slopeSE: round(slopeSE, 4),
    tStat: Number.isFinite(tStat) ? round(tStat, 4) : 0,
    fStat: Number.isFinite(fStat) ? round(fStat, 4) : 0,
    dfRegression: 1,
    dfResidual,
    pValue: round(pValue, 5),
    equation: `Y = ${round(intercept, 3)} ${slope >= 0 ? '+' : '-'} ${Math.abs(round(slope, 3))}·X`,
    points,
    warnings,
  };
}

export interface TTestResult {
  testType: 'independent_welch' | 'paired';
  groupALabel: string;
  groupBLabel: string;
  nA: number;
  nB: number;
  meanA: number;
  meanB: number;
  sdA: number;
  sdB: number;
  meanDiff: number;
  tStat: number | null;
  df: number | null;
  pValue: number | null;
  cohensD: number | null;
  warnings: string[];
}

export function computeIndependentTTest(a: number[], b: number[], groupALabel = 'Group A', groupBLabel = 'Group B'): TTestResult | null {
  if (a.length < 2 || b.length < 2) return null;
  const mA = a.reduce((s, v) => s + v, 0) / a.length;
  const mB = b.reduce((s, v) => s + v, 0) / b.length;
  const vA = a.reduce((s, v) => s + (v - mA) ** 2, 0) / (a.length - 1);
  const vB = b.reduce((s, v) => s + (v - mB) ** 2, 0) / (b.length - 1);
  const se2 = vA / a.length + vB / b.length;

  const warnings: string[] = [];
  if (se2 === 0) {
    warnings.push('Zero variance in both groups — t-statistic is undefined.');
    return { testType: 'independent_welch', groupALabel, groupBLabel, nA: a.length, nB: b.length, meanA: round(mA, 4), meanB: round(mB, 4), sdA: 0, sdB: 0, meanDiff: round(mA - mB, 4), tStat: null, df: null, pValue: null, cohensD: null, warnings };
  }

  // Welch's t-test (robust to unequal variances & unequal sample sizes)
  const tStat = (mA - mB) / Math.sqrt(se2);
  const df = Math.pow(se2, 2) / (Math.pow(vA / a.length, 2) / (a.length - 1) + Math.pow(vB / b.length, 2) / (b.length - 1));
  const pValue = tTwoTailedPValue(tStat, df);
  const pooledSD = Math.sqrt(((a.length - 1) * vA + (b.length - 1) * vB) / (a.length + b.length - 2));
  const cohensD = pooledSD > 0 ? (mA - mB) / pooledSD : null;

  if (a.length < 15 || b.length < 15) {
    warnings.push('One or both groups have fewer than 15 observations. Verify approximate normality.');
  }

  return {
    testType: 'independent_welch',
    groupALabel,
    groupBLabel,
    nA: a.length,
    nB: b.length,
    meanA: round(mA, 4),
    meanB: round(mB, 4),
    sdA: round(Math.sqrt(vA), 4),
    sdB: round(Math.sqrt(vB), 4),
    meanDiff: round(mA - mB, 4),
    tStat: round(tStat, 4),
    df: round(df, 2),
    pValue: round(pValue, 5),
    cohensD: cohensD !== null ? round(cohensD, 4) : null,
    warnings,
  };
}

export function computePairedTTest(rawA: unknown[], rawB: unknown[], labelA = 'Variable 1', labelB = 'Variable 2'): TTestResult | null {
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < Math.min(rawA.length, rawB.length); i++) {
    const va = Number(rawA[i]);
    const vb = Number(rawB[i]);
    if (
      rawA[i] !== null && rawA[i] !== undefined && rawA[i] !== '' &&
      rawB[i] !== null && rawB[i] !== undefined && rawB[i] !== '' &&
      Number.isFinite(va) && Number.isFinite(vb)
    ) {
      a.push(va);
      b.push(vb);
    }
  }
  const n = a.length;
  if (n < 2) return null;

  const diffs = a.map((v, i) => v - b[i]);
  const meanD = diffs.reduce((s, v) => s + v, 0) / n;
  const varD = diffs.reduce((s, v) => s + (v - meanD) ** 2, 0) / (n - 1);
  const sdD = Math.sqrt(varD);
  const seD = sdD / Math.sqrt(n);
  const mA = a.reduce((s, v) => s + v, 0) / n;
  const mB = b.reduce((s, v) => s + v, 0) / n;
  const sdA = Math.sqrt(a.reduce((s, v) => s + (v - mA) ** 2, 0) / (n - 1));
  const sdB = Math.sqrt(b.reduce((s, v) => s + (v - mB) ** 2, 0) / (n - 1));

  const warnings: string[] = [];
  if (seD === 0) {
    warnings.push('Zero variance in paired differences — t-statistic is undefined.');
    return { testType: 'paired', groupALabel: labelA, groupBLabel: labelB, nA: n, nB: n, meanA: round(mA, 4), meanB: round(mB, 4), sdA: round(sdA, 4), sdB: round(sdB, 4), meanDiff: round(meanD, 4), tStat: null, df: n - 1, pValue: null, cohensD: null, warnings };
  }

  const tStat = meanD / seD;
  const df = n - 1;
  const pValue = tTwoTailedPValue(tStat, df);
  return {
    testType: 'paired',
    groupALabel: labelA,
    groupBLabel: labelB,
    nA: n,
    nB: n,
    meanA: round(mA, 4),
    meanB: round(mB, 4),
    sdA: round(sdA, 4),
    sdB: round(sdB, 4),
    meanDiff: round(meanD, 4),
    tStat: round(tStat, 4),
    df,
    pValue: round(pValue, 5),
    cohensD: round(meanD / sdD, 4),
    warnings,
  };
}

export interface AnovaGroupStat {
  group: string;
  n: number;
  mean: number;
  sd: number;
  min: number;
  max: number;
}

export interface AnovaResult {
  groups: AnovaGroupStat[];
  grandMean: number;
  ssBetween: number;
  ssWithin: number;
  ssTotal: number;
  dfBetween: number;
  dfWithin: number;
  dfTotal: number;
  msBetween: number;
  msWithin: number;
  fStat: number | null;
  pValue: number | null;
  etaSquared: number | null;
  warnings: string[];
}

export function computeOneWayAnova(groupsMap: Map<string, number[]>): AnovaResult | null {
  const entries = Array.from(groupsMap.entries()).filter(([, vals]) => vals.length > 0);
  if (entries.length < 2) return null;

  const allVals = entries.flatMap(([, vals]) => vals);
  const N = allVals.length;
  const k = entries.length;
  if (N <= k) return null;

  const grandMean = allVals.reduce((s, v) => s + v, 0) / N;
  let ssBetween = 0;
  let ssWithin = 0;

  const groups: AnovaGroupStat[] = entries.map(([group, vals]) => {
    const n = vals.length;
    const mean = vals.reduce((s, v) => s + v, 0) / n;
    const ssW = vals.reduce((s, v) => s + (v - mean) ** 2, 0);
    ssWithin += ssW;
    ssBetween += n * (mean - grandMean) ** 2;
    const sd = n > 1 ? Math.sqrt(ssW / (n - 1)) : 0;
    return { group, n, mean: round(mean, 4), sd: round(sd, 4), min: Math.min(...vals), max: Math.max(...vals) };
  });

  const ssTotal = ssBetween + ssWithin;
  const dfBetween = k - 1;
  const dfWithin = N - k;
  const msBetween = ssBetween / dfBetween;
  const msWithin = ssWithin / dfWithin;
  const fStat = msWithin > 0 ? msBetween / msWithin : null;
  const pValue = fStat !== null ? fUpperPValue(fStat, dfBetween, dfWithin) : null;
  const etaSquared = ssTotal > 0 ? ssBetween / ssTotal : null;

  const warnings: string[] = [];
  if (groups.some((g) => g.n < 5)) {
    warnings.push('One or more groups have fewer than 5 observations.');
  }
  warnings.push('Assumptions: independent samples, approximately normal residuals within groups, and homogeneity of variance.');

  return {
    groups,
    grandMean: round(grandMean, 4),
    ssBetween: round(ssBetween, 4),
    ssWithin: round(ssWithin, 4),
    ssTotal: round(ssTotal, 4),
    dfBetween,
    dfWithin,
    dfTotal: N - 1,
    msBetween: round(msBetween, 4),
    msWithin: round(msWithin, 4),
    fStat: fStat !== null ? round(fStat, 4) : null,
    pValue: pValue !== null ? round(pValue, 5) : null,
    etaSquared: etaSquared !== null ? round(etaSquared, 4) : null,
    warnings,
  };
}

export interface CompositeIndexRow {
  unit: string;
  normalizedValues: Record<string, number>;
  compositeIndex: number;
  rank: number;
}

/**
 * Min-Max Normalization & Weighted Composite Index Construction (UNDP-style / Geography Index).
 * Supports positive indicators (higher = better) and negative indicators (lower = better).
 */
export function computeCompositeIndex(
  units: Array<{ unit: string; values: Record<string, number | null> }>,
  indicators: Array<{ key: string; weight: number; direction: 'positive' | 'negative' }>,
  method: 'minmax' | 'zscore' = 'minmax'
): CompositeIndexRow[] {
  const totalWeight = indicators.reduce((s, ind) => s + Math.max(0, ind.weight), 0) || 1;
  const stats = new Map<string, { min: number; max: number; mean: number; sd: number }>();

  for (const ind of indicators) {
    const vals = units.map((u) => u.values[ind.key]).filter((v): v is number => v !== null && Number.isFinite(v));
    if (vals.length === 0) continue;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length > 1 ? vals.length - 1 : 1));
    stats.set(ind.key, { min, max, mean, sd });
  }

  const rows = units.map((u) => {
    const normalizedValues: Record<string, number> = {};
    let weightedSum = 0;
    let wUsed = 0;
    for (const ind of indicators) {
      const val = u.values[ind.key];
      const st = stats.get(ind.key);
      if (val === null || !Number.isFinite(val) || !st) continue;
      let norm = 0;
      if (method === 'minmax') {
        if (st.max === st.min) norm = 0.5;
        else norm = ind.direction === 'positive' ? (val - st.min) / (st.max - st.min) : (st.max - val) / (st.max - st.min);
      } else {
        norm = st.sd === 0 ? 0 : ind.direction === 'positive' ? (val - st.mean) / st.sd : (st.mean - val) / st.sd;
      }
      normalizedValues[ind.key] = round(norm, 4);
      weightedSum += norm * (Math.max(0, ind.weight) / totalWeight);
      wUsed += Math.max(0, ind.weight) / totalWeight;
    }
    const compositeIndex = wUsed > 0 ? weightedSum / wUsed : 0;
    return { unit: u.unit, normalizedValues, compositeIndex: round(compositeIndex, 4), rank: 0 };
  });

  const sorted = [...rows].sort((a, b) => b.compositeIndex - a.compositeIndex);
  sorted.forEach((r, idx) => {
    r.rank = idx + 1;
  });
  return sorted;
}

export function formatPValue(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return 'N/A';
  if (p < 0.001) return '< 0.001 ***';
  if (p < 0.01) return `${p.toFixed(4)} **`;
  if (p < 0.05) return `${p.toFixed(4)} *`;
  return `${p.toFixed(4)} (ns)`;
}

// ============================================================================
// MULTIPLE RESPONSE (multiple_choice) ANALYSIS
// ============================================================================
export interface MultipleResponseRow {
  code: string;
  label: string;
  count: number;
  pctOfRespondents: number; // count / validRespondents * 100 (can exceed 100% total)
  pctOfResponses: number;   // count / totalSelections * 100 (sums to 100%)
}

export interface MultipleResponseResult {
  totalRecords: number;
  validRespondents: number;
  missingCount: number;
  totalSelections: number;
  avgSelectionsPerRespondent: number;
  rows: MultipleResponseRow[];
}

export function computeMultipleResponse(
  rawValues: unknown[],
  options: Array<{ code: string; label: string }> = []
): MultipleResponseResult {
  const labelMap = new Map(options.map((o) => [String(o.code).trim(), o.label]));
  const counts = new Map<string, number>();
  for (const o of options) {
    counts.set(String(o.code).trim(), 0);
  }

  let validRespondents = 0;
  let missingCount = 0;
  let totalSelections = 0;

  for (const v of rawValues) {
    let arr: string[] = [];
    if (Array.isArray(v)) {
      arr = Array.from(new Set(v.map((x) => String(x).trim()).filter(Boolean)));
    } else if (typeof v === 'string' && v.trim()) {
      arr = Array.from(new Set(v.split(/[,;]+/).map((x) => x.trim()).filter(Boolean)));
    }
    if (arr.length === 0) {
      missingCount++;
      continue;
    }
    validRespondents++;
    for (const code of arr) {
      counts.set(code, (counts.get(code) || 0) + 1);
      totalSelections++;
    }
  }

  const rows: MultipleResponseRow[] = Array.from(counts.entries())
    .map(([code, count]) => ({
      code,
      label: labelMap.get(code) || code,
      count,
      pctOfRespondents: validRespondents > 0 ? round((count / validRespondents) * 100, 2) : 0,
      pctOfResponses: totalSelections > 0 ? round((count / totalSelections) * 100, 2) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalRecords: rawValues.length,
    validRespondents,
    missingCount,
    totalSelections,
    avgSelectionsPerRespondent: validRespondents > 0 ? round(totalSelections / validRespondents, 2) : 0,
    rows,
  };
}

// ============================================================================
// RANKING QUESTION ANALYSIS (Mean Rank, Rank Counts & Weighted Borda Score)
// ============================================================================
export interface RankingAnalysisRow {
  code: string;
  label: string;
  rankCounts: number[]; // rankCounts[0] = # times ranked 1st, rankCounts[1] = 2nd, ...
  timesRanked: number;
  meanRank: number | null; // lower = higher priority
  bordaScore: number;      // sum of (K - rank + 1)
  pctOfMaxScore: number;   // bordaScore / (validCount * K) * 100
  overallRank: number;
}

export interface RankingAnalysisResult {
  totalRecords: number;
  validCount: number;
  missingCount: number;
  rankCount: number;
  rows: RankingAnalysisRow[];
}

export function computeRankingAnalysis(
  rawValues: unknown[],
  options: Array<{ code: string; label: string }>
): RankingAnalysisResult {
  const K = options.length;
  const labelMap = new Map(options.map((o) => [String(o.code).trim(), o.label]));
  const rankCountsMap = new Map<string, number[]>();
  const rankSums = new Map<string, number>();
  const timesMap = new Map<string, number>();

  for (const o of options) {
    const code = String(o.code).trim();
    rankCountsMap.set(code, Array(K).fill(0));
    rankSums.set(code, 0);
    timesMap.set(code, 0);
  }

  let validCount = 0;
  let missingCount = 0;

  for (const v of rawValues) {
    if (!Array.isArray(v) || v.length === 0) {
      missingCount++;
      continue;
    }
    const clean = v.map((x) => String(x).trim()).filter((x) => rankCountsMap.has(x));
    if (clean.length === 0) {
      missingCount++;
      continue;
    }
    validCount++;
    clean.forEach((code, idx) => {
      if (idx >= K) return;
      const arr = rankCountsMap.get(code)!;
      arr[idx] += 1;
      rankSums.set(code, (rankSums.get(code) || 0) + (idx + 1));
      timesMap.set(code, (timesMap.get(code) || 0) + 1);
    });
  }

  const maxPossible = validCount * K;
  const rows: RankingAnalysisRow[] = options.map((o) => {
    const code = String(o.code).trim();
    const rankCounts = rankCountsMap.get(code) || Array(K).fill(0);
    const timesRanked = timesMap.get(code) || 0;
    const bordaScore = rankCounts.reduce((acc, cnt, idx) => acc + cnt * (K - idx), 0);
    const meanRank = timesRanked > 0 ? round((rankSums.get(code) || 0) / timesRanked, 2) : null;
    const pctOfMaxScore = maxPossible > 0 ? round((bordaScore / maxPossible) * 100, 1) : 0;
    return {
      code,
      label: labelMap.get(code) || code,
      rankCounts,
      timesRanked,
      meanRank,
      bordaScore,
      pctOfMaxScore,
      overallRank: 0,
    };
  });

  rows.sort((a, b) => {
    if (b.bordaScore !== a.bordaScore) return b.bordaScore - a.bordaScore;
    if (a.meanRank === null) return 1;
    if (b.meanRank === null) return -1;
    return a.meanRank - b.meanRank;
  });
  rows.forEach((r, idx) => {
    r.overallRank = idx + 1;
  });

  return {
    totalRecords: rawValues.length,
    validCount,
    missingCount,
    rankCount: K,
    rows,
  };
}

// ============================================================================
// MATRIX / GRID ANALYSIS (Row × Column Frequency & Percentage)
// ============================================================================
export interface MatrixAnalysisRow {
  rowCode: string;
  rowLabel: string;
  totalResponses: number;
  counts: Record<string, number>;
  percentages: Record<string, number>;
}

export interface MatrixAnalysisResult {
  totalRecords: number;
  validRecords: number;
  cols: Array<{ code: string; label: string }>;
  rows: MatrixAnalysisRow[];
}

export function computeMatrixAnalysis(
  rawValues: unknown[],
  matrixRows: Array<{ code: string; label: string }>,
  matrixCols: Array<{ code: string; label: string }>
): MatrixAnalysisResult {
  let validRecords = 0;
  const countsMap = new Map<string, Record<string, number>>();
  for (const r of matrixRows) {
    const init: Record<string, number> = {};
    for (const c of matrixCols) init[c.code] = 0;
    countsMap.set(r.code, init);
  }

  for (const v of rawValues) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const obj = v as Record<string, unknown>;
    let hadAny = false;
    for (const r of matrixRows) {
      const cell = obj[r.code];
      if (cell === undefined || cell === null || cell === '') continue;
      const code = String(cell).trim();
      const bucket = countsMap.get(r.code)!;
      if (bucket[code] !== undefined) {
        bucket[code]++;
        hadAny = true;
      }
    }
    if (hadAny) validRecords++;
  }

  const rows: MatrixAnalysisRow[] = matrixRows.map((r) => {
    const counts = countsMap.get(r.code)!;
    const totalResponses = Object.values(counts).reduce((a, b) => a + b, 0);
    const percentages: Record<string, number> = {};
    for (const c of matrixCols) {
      percentages[c.code] = totalResponses > 0 ? round((counts[c.code] / totalResponses) * 100, 1) : 0;
    }
    return {
      rowCode: r.code,
      rowLabel: r.label,
      totalResponses,
      counts,
      percentages,
    };
  });

  return {
    totalRecords: rawValues.length,
    validRecords,
    cols: matrixCols,
    rows,
  };
}

// ============================================================================
// SITAPUR RURAL WOMEN EMPOWERMENT INDEX (0–100 Transparent Academic Score)
// ============================================================================
export interface EmpowermentRespondentScore {
  index: number;
  score: number;
  level: 'Low' | 'Moderate' | 'High';
  economicPct: number | null;
  savingsPct: number | null;
  socialPct: number | null;
  answeredIndicators: number;
}

export interface SitapurEmpowermentResult {
  applicableCount: number;
  scoredCount: number;
  excludedInsufficient: number;
  stats: DescriptiveResult | null;
  dimensionMeans: Array<{ dimension: string; dimensionHi: string; meanPct: number; maxWeight: number }>;
  levels: Array<{ level: 'Low (<40)' | 'Moderate (40–69.9)' | 'High (≥70)'; count: number; pct: number }>;
  scoresByIndex: Array<EmpowermentRespondentScore | null>;
  formulaNote: string;
}

const EMPOWERMENT_KEYS = [
  'milk_money_receiver',
  'bank_single_account',
  'milk_money_dbt',
  'income_spending_decision',
  'atm_mobile_banking_use',
  'savings_location',
  'decision_participation_matrix',
  'social_respect_change',
  'shg_or_dairy_member',
];

export function hasSitapurEmpowermentVars(variableNames: string[]): boolean {
  const set = new Set(variableNames);
  const hits = EMPOWERMENT_KEYS.filter((k) => set.has(k)).length;
  return hits >= 4;
}

export function computeSitapurEmpowermentScores(rows: Array<Record<string, unknown>>): SitapurEmpowermentResult {
  const scoresByIndex: Array<EmpowermentRespondentScore | null> = [];
  const allScores: number[] = [];
  const econList: number[] = [];
  const saveList: number[] = [];
  const socList: number[] = [];
  let low = 0;
  let mod = 0;
  let high = 0;
  let excludedInsufficient = 0;

  rows.forEach((a, idx) => {
    let earned = 0;
    let maxPossible = 0;
    let answered = 0;

    let econEarned = 0;
    let econMax = 0;
    let saveEarned = 0;
    let saveMax = 0;
    let socEarned = 0;
    let socMax = 0;

    // 1. Economic & Financial (max 40)
    const recv = String(a.milk_money_receiver ?? '').trim();
    if (recv === 'A' || recv === 'B' || recv === 'C') {
      econMax += 10;
      econEarned += recv === 'A' ? 10 : recv === 'C' ? 5 : 0;
      answered++;
    }
    const bank = String(a.bank_single_account ?? '').trim();
    if (bank === 'Yes' || bank === 'No') {
      econMax += 8;
      econEarned += bank === 'Yes' ? 8 : 0;
      answered++;
    }
    const dbt = String(a.milk_money_dbt ?? '').trim();
    if (bank === 'No') {
      // Conditional skip: no bank account implies no direct DBT into own account
      econMax += 7;
    } else if (dbt === 'Yes' || dbt === 'No') {
      econMax += 7;
      econEarned += dbt === 'Yes' ? 7 : 0;
      answered++;
    }
    const spend = String(a.income_spending_decision ?? '').trim();
    if (spend === 'A' || spend === 'B' || spend === 'C') {
      econMax += 10;
      econEarned += spend === 'A' ? 10 : spend === 'C' ? 5 : 0;
      answered++;
    }
    const atm = String(a.atm_mobile_banking_use ?? '').trim();
    if (atm === 'A' || atm === 'B' || atm === 'C') {
      econMax += 5;
      econEarned += atm === 'A' ? 5 : atm === 'B' ? 2.5 : 0;
      answered++;
    }

    // 2. Savings Inclusion (max 15)
    const savRaw = a.savings_location;
    const savArr = Array.isArray(savRaw)
      ? savRaw.map((x) => String(x).trim()).filter(Boolean)
      : typeof savRaw === 'string' && savRaw.trim()
        ? savRaw.split(/[,;]+/).map((x) => x.trim()).filter(Boolean)
        : [];
    if (savArr.length > 0) {
      saveMax += 15;
      if (savArr.includes('A') || savArr.includes('B')) saveEarned += 15;
      else if (savArr.includes('C')) saveEarned += 7.5;
      else saveEarned += 0;
      answered++;
    }

    // 3. Socio-Decisional (max 45)
    const mat = a.decision_participation_matrix;
    if (mat && typeof mat === 'object' && !Array.isArray(mat)) {
      const m = mat as Record<string, unknown>;
      for (const key of ['A', 'B', 'C']) {
        const val = String(m[key] ?? '').trim();
        if (val === 'Yes' || val === 'No') {
          socMax += 8;
          socEarned += val === 'Yes' ? 8 : 0;
          answered++;
        }
      }
    }
    const resp = String(a.social_respect_change ?? '').trim();
    if (resp === 'A' || resp === 'B' || resp === 'C') {
      socMax += 12;
      socEarned += resp === 'A' ? 12 : resp === 'B' ? 6 : 0;
      answered++;
    }
    const shg = String(a.shg_or_dairy_member ?? '').trim();
    if (shg === 'Yes' || shg === 'No') {
      socMax += 9;
      socEarned += shg === 'Yes' ? 9 : 0;
      answered++;
    }

    earned = econEarned + saveEarned + socEarned;
    maxPossible = econMax + saveMax + socMax;

    if (answered < 3 || maxPossible === 0) {
      excludedInsufficient++;
      scoresByIndex.push(null);
      return;
    }

    const score = round((earned / maxPossible) * 100, 2);
    const economicPct = econMax > 0 ? round((econEarned / econMax) * 100, 1) : null;
    const savingsPct = saveMax > 0 ? round((saveEarned / saveMax) * 100, 1) : null;
    const socialPct = socMax > 0 ? round((socEarned / socMax) * 100, 1) : null;

    const level: 'Low' | 'Moderate' | 'High' = score >= 70 ? 'High' : score >= 40 ? 'Moderate' : 'Low';
    if (level === 'High') high++;
    else if (level === 'Moderate') mod++;
    else low++;

    allScores.push(score);
    if (economicPct !== null) econList.push(economicPct);
    if (savingsPct !== null) saveList.push(savingsPct);
    if (socialPct !== null) socList.push(socialPct);
    scoresByIndex.push({ index: idx, score, level, economicPct, savingsPct, socialPct, answeredIndicators: answered });
  });

  const avg = (arr: number[]) => (arr.length ? round(arr.reduce((s, v) => s + v, 0) / arr.length, 1) : 0);
  const scoredCount = allScores.length;

  return {
    applicableCount: rows.length,
    scoredCount,
    excludedInsufficient,
    stats: scoredCount > 0 ? computeDescriptive(allScores, 'exclude') : null,
    dimensionMeans: [
      { dimension: 'Economic & Digital Control', dimensionHi: 'आर्थिक एवं डिजिटल नियंत्रण', meanPct: avg(econList), maxWeight: 40 },
      { dimension: 'Financial Savings Inclusion', dimensionHi: 'बचत एवं वित्तीय समावेशन', meanPct: avg(saveList), maxWeight: 15 },
      { dimension: 'Socio-Decisional Empowerment', dimensionHi: 'सामाजिक एवं निर्णय क्षमता', meanPct: avg(socList), maxWeight: 45 },
    ],
    levels: [
      { level: 'Low (<40)', count: low, pct: scoredCount > 0 ? round((low / scoredCount) * 100, 1) : 0 },
      { level: 'Moderate (40–69.9)', count: mod, pct: scoredCount > 0 ? round((mod / scoredCount) * 100, 1) : 0 },
      { level: 'High (≥70)', count: high, pct: scoredCount > 0 ? round((high / scoredCount) * 100, 1) : 0 },
    ],
    scoresByIndex,
    formulaNote:
      'WEI (0–100) = Normalized weighted sum of answered indicators: Economic & Digital (40 pts: Receiver 10, Single Bank A/c 8, DBT 7, Spending Decision 10, ATM/UPI 5) + Savings (15 pts: Bank/SHG 15, Cash 7.5, None 0) + Socio-Decisional (45 pts: 3 Matrix Decisions × 8 = 24, Social Respect 12, SHG/Dairy Member 9). Requires ≥3 answered indicators per respondent.',
  };
}
