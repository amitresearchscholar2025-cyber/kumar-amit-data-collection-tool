/**
 * Single source of truth for transparent academic methodology notes
 * ("Kaun sa data liya / Kyu kiya / Kaise kiya" — Data Used, Why & How)
 * attached to the end of EVERY analysis in:
 *   1. Live Statistical Analysis Workspace (StatsView)
 *   2. Downloaded Microsoft Word Report (.docx)
 *   3. Excel Statistical_Analysis sheet (.xlsx)
 */

export interface AnalysisNote {
  title: string;
  dataUsed: string;
  whyDone: string;
  howDone: string;
}

export type NoteLang = 'en' | 'hi' | 'both';

function pick(en: string, hi: string, lang: NoteLang = 'both'): string {
  if (lang === 'en') return en;
  if (lang === 'hi') return hi;
  return `${en} | ${hi}`;
}

export function buildOverviewNote(params: {
  totalRecords: number;
  numericCount: number;
  categoricalCount: number;
  multiCount: number;
  rankingCount: number;
  matrixCount: number;
  draftsExcluded?: boolean;
  blockFilter?: string;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  const filterInfo = [
    params.draftsExcluded ? 'drafts excluded' : 'all statuses included',
    params.blockFilter && params.blockFilter !== 'all' ? `block=${params.blockFilter}` : 'all areas',
  ].join(', ');
  return {
    title: pick('Methodology Note: Complete Dataset Overview', 'विश्लेषण नोट: संपूर्ण डेटासेट सारांश', l),
    dataUsed: pick(
      `n = ${params.totalRecords} records (${filterInfo}); ${params.numericCount} numeric/currency/% variables, ${params.categoricalCount} categorical, ${params.multiCount} multi-choice, ${params.rankingCount} ranking, and ${params.matrixCount} matrix variables.`,
      `कुल n = ${params.totalRecords} रिकॉर्ड (${filterInfo}); ${params.numericCount} संख्यात्मक/₹/%, ${params.categoricalCount} श्रेणीगत, ${params.multiCount} बहु-विकल्पीय, ${params.rankingCount} रैंकिंग एवं ${params.matrixCount} मैट्रिक्स प्रश्न लिए गए।`,
      l
    ),
    whyDone: pick(
      'To give a complete first-look profile of every question type in the survey without mixing incompatible scales into a single misleading table.',
      'पूरी प्रश्नावली के प्रत्येक प्रश्न-प्रकार का स्पष्ट और सही प्रारंभिक दृश्य देने के लिए, ताकि अलग-अलग तरह के डेटा आपस में न मिलें।',
      l
    ),
    howDone: pick(
      'Each variable is auto-routed by its questionnaire field type: continuous/currency/% → descriptive stats, single-choice/yes-no → frequency %, multi-choice → multiple-response %, ranking → Borda/mean rank, matrix → row×col %.',
      'हर प्रश्न को उसके प्रकार के अनुसार अलग विधि से विश्लेषित किया गया: संख्या/₹/% → वर्णनात्मक सांख्यिकी, एकल विकल्प → आवृत्ति %, बहु-विकल्प → रिस्पॉन्डेंट %, रैंकिंग → बोर्डा स्कोर, मैट्रिक्स → पंक्ति×स्तंभ %।',
      l
    ),
  };
}

export function buildDescriptiveNote(params: {
  variablesText: string;
  validN: number;
  missingCount: number;
  missingStrategy?: 'exclude' | 'zero';
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  const missRule =
    params.missingStrategy === 'zero'
      ? pick('blank/missing values treated as 0', 'खाली मानों को 0 माना गया', l)
      : pick('blank/missing values kept separate from zero (excluded pairwise)', 'खाली मानों को शून्य से अलग रखकर छोड़ा गया (pairwise exclude)', l);
  return {
    title: pick('Methodology Note: Descriptive Statistics', 'विश्लेषण नोट: वर्णनात्मक सांख्यिकी (Descriptive Stats)', l),
    dataUsed: pick(
      `Variable(s): ${params.variablesText}. Valid observations n = ${params.validN}, missing/blank = ${params.missingCount}.`,
      `वेरिएबल: ${params.variablesText}। मान्य उत्तर n = ${params.validN}, खाली/अनुपलब्ध = ${params.missingCount}।`,
      l
    ),
    whyDone: pick(
      'Numeric, currency (₹), percentage (%), rating, and calculated variables require measures of central tendency (average) and spread (variation/quartiles) to summarize typical values and extreme outliers accurately.',
      'संख्यात्मक, रुपये (₹), प्रतिशत (%) और रेटिंग डेटा का औसत, फैलाव और सबसे बड़े/छोटे मान समझने के लिए यह विश्लेषण किया गया।',
      l
    ),
    howDone: pick(
      `Calculated offline: Mean = Σx/n, Median = 50th percentile (Q2), Sample SD = √[Σ(x−x̄)²/(n−1)], IQR = Q3−Q1, with ${missRule}. Histograms bin values into balanced intervals.`,
      `ऑफलाइन सूत्र: माध्य = Σx/n, माध्यिका = 50वाँ पर्सेंटाइल, मानक विचलन (SD) = √[Σ(x−x̄)²/(n−1)], IQR = Q3−Q1। नियम: ${missRule}।`,
      l
    ),
  };
}

export function buildFrequencyNote(params: {
  variablesText: string;
  validN: number;
  missingCount: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Frequency Distribution', 'विश्लेषण नोट: आवृत्ति वितरण (Frequency)', l),
    dataUsed: pick(
      `Categorical / Yes-No variable(s): ${params.variablesText}. Valid n = ${params.validN}, missing = ${params.missingCount}.`,
      `श्रेणीगत / हाँ-नहीं वेरिएबल: ${params.variablesText}। मान्य n = ${params.validN}, अनुपलब्ध = ${params.missingCount}।`,
      l
    ),
    whyDone: pick(
      'Mean/SD are meaningless for coded text categories (like Education or Age Group). Counts and percentages accurately show the dominant and minority groups in the sample.',
      'श्रेणी वाले प्रश्नों (जैसे शिक्षा, आयु वर्ग, हाँ/नहीं) का औसत नहीं निकाला जाता; इसलिए सटीक संख्या और प्रतिशत से हर वर्ग का अनुपात दिखाया गया।',
      l
    ),
    howDone: pick(
      'Each unique code is mapped back to its readable label. % Total = (count / total N)×100; Valid % = (count / answered n)×100; Cumulative % sums Valid % sequentially.',
      'हर कोड को उसके असली नाम से जोड़कर गिना गया। कुल % = (संख्या / कुल N)×100; मान्य % = (संख्या / उत्तरित n)×100; संचयी % क्रमिक योग है।',
      l
    ),
  };
}

export function buildMultiSelectNote(params: {
  variablesText: string;
  validRespondents: number;
  totalSelections: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Multiple-Choice Analysis', 'विश्लेषण नोट: बहु-विकल्पीय (Multi-Select) विश्लेषण', l),
    dataUsed: pick(
      `Multi-select variable(s): ${params.variablesText}. Valid respondents = ${params.validRespondents}, total option selections = ${params.totalSelections}.`,
      `बहु-विकल्पीय प्रश्न: ${params.variablesText}। मान्य उत्तरदाता = ${params.validRespondents}, कुल चुने गए विकल्प = ${params.totalSelections}।`,
      l
    ),
    whyDone: pick(
      'Respondents could select MORE than one option simultaneously (e.g., multiple milk channels or problems). Standard single-choice frequency would lose or distort overlapping choices.',
      'एक ही उत्तरदाता ने एक से अधिक विकल्प चुने हैं (जैसे कई दूध बिक्री माध्यम या समस्याएँ); इसलिए सामान्य एकल-विकल्प तालिका गलत परिणाम देती।',
      l
    ),
    howDone: pick(
      'Duplicate codes inside one record are deduplicated first. "% of Respondents" = (option count / valid respondents)×100 (can exceed 100%); "% of Selections" = (option count / total selections)×100 (sums to 100%).',
      'एक रिकॉर्ड में दोहराए विकल्प हटाकर गणना की गई। "उत्तरदाताओं का %" = (विकल्प संख्या / मान्य उत्तरदाता)×100 (100% से अधिक संभव); "कुल चयन का %" = (विकल्प / कुल चयन)×100 (योग = 100%)।',
      l
    ),
  };
}

export function buildRankingNote(params: {
  variablesText: string;
  validN: number;
  rankCount: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Priority Ranking Analysis', 'विश्लेषण नोट: प्राथमिकता रैंकिंग विश्लेषण', l),
    dataUsed: pick(
      `Ranking variable(s): ${params.variablesText}. Valid ranked responses n = ${params.validN} across K = ${params.rankCount} rank positions.`,
      `रैंकिंग प्रश्न: ${params.variablesText}। मान्य उत्तर n = ${params.validN}, कुल K = ${params.rankCount} रैंक स्थान।`,
      l
    ),
    whyDone: pick(
      'Ordinal priorities (#1, #2, #3…) show which item respondents value MOST overall, rather than just counting how many times an item was selected.',
      'केवल गिनती से यह पता नहीं चलता कि उत्तरदाताओं की पहली या दूसरी प्राथमिकता कौन-सी है; इसलिए रैंक के आधार पर सही प्राथमिकता क्रम निकाला गया।',
      l
    ),
    howDone: pick(
      `Mean Rank = average rank position (lower = higher priority). Weighted Borda Score assigns K−rank+1 points (e.g., #1 gets ${params.rankCount} pts, last gets 1 pt); % Max = Borda / (n × K) × 100.`,
      `औसत रैंक = सभी रैंकों का औसत (कम मान = अधिक प्राथमिकता)। बोर्डा स्कोर में #1 को ${params.rankCount} अंक और अंतिम को 1 अंक देकर कुल भारित स्कोर जोड़ा गया।`,
      l
    ),
  };
}

export function buildMatrixNote(params: {
  variablesText: string;
  validRecords: number;
  rowCount: number;
  colCount: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Matrix / Grid Analysis', 'विश्लेषण नोट: मैट्रिक्स / ग्रिड विश्लेषण', l),
    dataUsed: pick(
      `Matrix variable(s): ${params.variablesText}. Valid records = ${params.validRecords} (${params.rowCount} statements × ${params.colCount} response options).`,
      `मैट्रिक्स प्रश्न: ${params.variablesText}। मान्य रिकॉर्ड = ${params.validRecords} (${params.rowCount} कथन × ${params.colCount} उत्तर विकल्प)।`,
      l
    ),
    whyDone: pick(
      'Multiple related statements (e.g., household decisions on education, health, assets) share identical answer columns, so a side-by-side matrix reveals patterns across dimensions quickly.',
      'एक जैसे विकल्पों वाले सभी कथनों (जैसे शिक्षा, स्वास्थ्य, संपत्ति पर निर्णय) को एक साथ तुलना करने के लिए मैट्रिक्स विश्लेषण किया गया।',
      l
    ),
    howDone: pick(
      'For each statement row, counts of every column option are tallied and divided by that row’s valid responses to compute row-wise % (each row sums to 100%).',
      'प्रत्येक कथन के लिए हर कॉलम की संख्या गिनकर उस पंक्ति के मान्य उत्तरों से भाग देकर पंक्ति-% (कुल 100%) निकाला गया।',
      l
    ),
  };
}

export function buildComparativeNote(params: {
  groupLabel: string;
  metricLabel: string;
  groupCount: number;
  totalN: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Comparative Group Analysis', 'विश्लेषण नोट: समूह-वार तुलनात्मक विश्लेषण', l),
    dataUsed: pick(
      `Grouping variable: "${params.groupLabel}" (${params.groupCount} groups) × Numeric metric: "${params.metricLabel}" (total valid n = ${params.totalN}).`,
      `समूह वेरिएबल: "${params.groupLabel}" (${params.groupCount} समूह) × संख्यात्मक माप: "${params.metricLabel}" (कुल मान्य n = ${params.totalN})।`,
      l
    ),
    whyDone: pick(
      'To identify differences in average income, production, or scores across geographical units or socio-economic subgroups.',
      'अलग-अलग ब्लॉक, गाँव या सामाजिक-आर्थिक वर्गों के बीच औसत आय, उत्पादन या स्कोर का अंतर देखने के लिए।',
      l
    ),
    howDone: pick(
      'Valid numeric rows are bucketed by the selected group label; Mean, Median, Sample SD, Min, Max, and Sum are computed independently inside each group (missing excluded).',
      'डेटा को चुने गए समूह के अनुसार बाँटकर हर समूह के भीतर अलग-अलग माध्य, माध्यिका, SD, न्यूनतम, अधिकतम और योग निकाला गया।',
      l
    ),
  };
}

export function buildCrossTabNote(params: {
  rowLabel: string;
  colLabel: string;
  validN: number;
  df?: number;
  hasChiSq: boolean;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Cross-Tabulation & Chi-Square (χ²)', 'विश्लेषण नोट: क्रॉस-टैब एवं काई-स्क्वायर (χ²) परीक्षण', l),
    dataUsed: pick(
      `Categorical pair(s): "${params.rowLabel}" × "${params.colLabel}". Complete paired observations n = ${params.validN}.`,
      `दो श्रेणीगत वेरिएबल: "${params.rowLabel}" × "${params.colLabel}"। दोनों में उत्तरित जोड़े n = ${params.validN}।`,
      l
    ),
    whyDone: pick(
      'To test whether two categorical traits are statistically independent or associated (e.g., education level vs. own bank account).',
      'यह जाँचने के लिए कि क्या दो श्रेणीगत कारक आपस में जुड़े हैं या स्वतंत्र हैं (जैसे शिक्षा स्तर बनाम बैंक खाता)।',
      l
    ),
    howDone: pick(
      params.hasChiSq
        ? `Contingency table built with observed counts O; expected E = (rowTotal × colTotal)/n; Pearson χ² = Σ(O−E)²/E (df = ${params.df ?? '—'}); exact p-value via regularized incomplete gamma Q(df/2, χ²/2); effect size Cramér's V = √[χ²/(n × min(r−1, c−1))].`
        : 'Contingency table built with observed counts. Chi-Square requires ≥2×2 non-zero rows and columns; p-values are intentionally withheld when assumptions are unmet.',
      params.hasChiSq
        ? `प्रेक्षित आवृत्ति (O) और अपेक्षित मान E = (पंक्ति×स्तंभ)/n से χ² = Σ(O−E)²/E (df=${params.df ?? '—'}), गामा फलन से p-value और Cramér's V प्रभाव-आकार निकाला गया।`
        : 'प्रेक्षित तालिका बनाई गई; 2×2 से कम डेटा होने पर जानबूझकर गलत p-value नहीं दिखाया गया।',
      l
    ),
  };
}

export function buildCorrelationRegressionNote(params: {
  xLabel: string;
  yLabel: string;
  method: 'pearson' | 'spearman';
  n: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  const methodName = params.method === 'spearman' ? "Spearman's rank correlation (ρ)" : "Pearson's correlation (r)";
  return {
    title: pick('Methodology Note: Correlation & Linear Regression', 'विश्लेषण नोट: सहसंबंध एवं रैखिक प्रतिगमन', l),
    dataUsed: pick(
      `Numeric pair: X = "${params.xLabel}" vs Y = "${params.yLabel}" (complete paired records n = ${params.n}).`,
      `दो संख्यात्मक वेरिएबल: X = "${params.xLabel}" बनाम Y = "${params.yLabel}" (दोनों उत्तरित जोड़े n = ${params.n})।`,
      l
    ),
    whyDone: pick(
      'To measure direction and strength of relationship between two numeric factors (e.g., milk production vs. net dairy income) and estimate the linear trend.',
      'दो संख्यात्मक कारकों के बीच संबंध की दिशा और मजबूती मापने (जैसे दूध उत्पादन बनाम शुद्ध आय) और सीधी रेखा का अनुमान लगाने के लिए।',
      l
    ),
    howDone: pick(
      `${methodName} computed on pairwise complete rows; p-value via two-tailed t-distribution (df = n−2). Trendline fitted with Ordinary Least Squares (OLS: Y = a + bX) reporting R² (explained variance).`,
      `${methodName} से संबंध, t-वितरण (df = n−2) से p-value, और OLS विधि (Y = a + bX) से ट्रेंडलाइन एवं R² निकाला गया।`,
      l
    ),
  };
}

export function buildHypothesisTestNote(params: {
  testType: 'anova' | 'ttest_ind' | 'ttest_paired';
  labelA: string;
  labelB?: string;
  n: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  if (params.testType === 'anova') {
    return {
      title: pick('Methodology Note: One-Way ANOVA', 'विश्लेषण नोट: वन-वे एनोवा (One-Way ANOVA)', l),
      dataUsed: pick(
        `Metric "${params.labelA}" grouped by "${params.labelB || 'Group'}" (total valid n = ${params.n}).`,
        `वेरिएबल "${params.labelA}" को समूह "${params.labelB || 'समूह'}" के आधार पर बाँटा गया (कुल मान्य n = ${params.n})।`,
        l
      ),
      whyDone: pick(
        'To test whether 3 or more group means differ significantly without inflating false-positive error from multiple separate t-tests.',
        'जब 3 या अधिक समूहों के औसत की तुलना एक साथ करनी हो (बिना बार-बार t-टेस्ट से त्रुटि बढ़ाए), तब ANOVA सबसे सही है।',
        l
      ),
      howDone: pick(
        'Partitions total variance into Between-Group (SSB) and Within-Group (SSW): F = MSB / MSW; exact p-value via upper regularized incomplete beta I_x; effect size η² = SSB / SST.',
        'कुल विचलन को समूहों के बीच (SSB) और भीतर (SSW) बाँटकर F = MSB/MSW, बीटा फलन से p-value और प्रभाव-आकार η² = SSB/SST निकाला गया।',
        l
      ),
    };
  }
  if (params.testType === 'ttest_paired') {
    return {
      title: pick('Methodology Note: Paired Samples T-Test', 'विश्लेषण नोट: पेयर्ड टी-टेस्ट (Paired T-Test)', l),
      dataUsed: pick(
        `Same respondents measured on "${params.labelA}" vs "${params.labelB || 'Variable 2'}" (valid pairs n = ${params.n}).`,
        `उन्हीं उत्तरदाताओं के दो जुड़े हुए माप: "${params.labelA}" बनाम "${params.labelB || 'दूसरा वेरिएबल'}" (मान्य जोड़े n = ${params.n})।`,
        l
      ),
      whyDone: pick(
        'To compare two matched measurements from the exact same respondent (e.g., before vs. after, or two linked quantities).',
        'एक ही उत्तरदाता के दो आपस में जुड़े मानों के बीच सार्थक अंतर जाँचने के लिए।',
        l
      ),
      howDone: pick(
        "Computes d = (X₁ − X₂) per respondent; t = d̄ / (s_d / √n), df = n − 1, two-tailed p-value via incomplete beta function, Cohen's d = d̄ / s_d.",
        "हर उत्तरदाता का अंतर d = (X₁ − X₂) लेकर t = d̄/(s_d/√n), df = n−1, two-tailed p-value और Cohen's d निकाला गया।",
        l
      ),
    };
  }
  return {
    title: pick("Methodology Note: Welch's Independent T-Test", 'विश्लेषण नोट: वेल्च इंडिपेंडेंट टी-टेस्ट', l),
    dataUsed: pick(
      `Metric "${params.labelA}" compared across two groups of "${params.labelB || 'Group'}" (combined valid n = ${params.n}).`,
      `वेरिएबल "${params.labelA}" की तुलना "${params.labelB || 'समूह'}" के दो वर्गों के बीच (कुल मान्य n = ${params.n})।`,
      l
    ),
    whyDone: pick(
      'To test whether two independent groups differ significantly on a numeric measure without assuming equal variances.',
      'दो अलग-अलग समूहों के औसत में अंतर जाँचने के लिए — बिना यह माने कि दोनों का फैलाव (variance) बराबर है।',
      l
    ),
    howDone: pick(
      "Uses Welch's unpooled standard error √(s₁²/n₁ + s₂²/n₂), Welch–Satterthwaite degrees of freedom, exact two-tailed p-value via incomplete beta function, and Cohen's d.",
      "Welch मानक त्रुटि √(s₁²/n₁ + s₂²/n₂), Welch–Satterthwaite df, बीटा फलन से p-value और Cohen's d की गणना की गई।",
      l
    ),
  };
}

export function buildWeiNote(params: {
  scoredCount: number;
  excludedInsufficient: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Sitapur Women Empowerment Index (0–100)', 'विश्लेषण नोट: महिला सशक्तिकरण सूचकांक (0–100)', l),
    dataUsed: pick(
      `9 indicators from Economic Control (milk_money_receiver, bank_single_account, milk_money_dbt, income_spending_decision, atm_mobile_banking_use), Savings (savings_location), and Social Participation (decision_participation_matrix, social_respect_change, shg_or_dairy_member). Scored n = ${params.scoredCount}, excluded (<3 answered) = ${params.excludedInsufficient}.`,
      `3 आयामों के 9 सूचक: आर्थिक नियंत्रण (40 अंक), बचत (15 अंक) एवं सामाजिक भागीदारी (45 अंक)। स्कोर किए गए n = ${params.scoredCount}, अपर्याप्त (<3 उत्तर) = ${params.excludedInsufficient}।`,
      l
    ),
    whyDone: pick(
      'Single yes/no questions cannot capture multidimensional empowerment. A composite 0–100 index lets researchers compare empowerment levels fairly across women, education groups, and dairy scale.',
      'केवल एक प्रश्न से सशक्तिकरण नहीं मापा जा सकता; 0–100 का समग्र सूचकांक विभिन्न शिक्षा/आयु/परिवार वर्गों की निष्पक्ष तुलना संभव बनाता है।',
      l
    ),
    howDone: pick(
      'Each answered indicator scores normalized points weighted across Economic (40), Savings (15), and Social (45). Score = (earned / applicable max) × 100. Levels: Low (<40), Moderate (40–69.9), High (≥70).',
      'उत्तरित सूचकों को आर्थिक (40), बचत (15) व सामाजिक (45) भार देकर (प्राप्त अंक / लागू अधिकतम अंक) × 100 सूत्र से स्कोर निकाला गया। स्तर: निम्न (<40), मध्यम (40–69.9), उच्च (≥70)।',
      l
    ),
  };
}

export function buildCompositeIndexNote(params: {
  indicatorKeys: string[];
  method: 'minmax' | 'zscore';
  groupLabel: string;
  unitCount: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  const methodDesc =
    params.method === 'zscore'
      ? pick('Z-Score standardization: (x − mean) / SD', 'Z-स्कोर मानकीकरण: (x − औसत) / SD', l)
      : pick('Min–Max normalization (0–100 scale)', 'मिन-मैक्स मानकीकरण (0–100 स्केल)', l);
  return {
    title: pick('Methodology Note: Weighted Composite Index', 'विश्लेषण नोट: भारित समग्र सूचकांक (Composite Index)', l),
    dataUsed: pick(
      `Indicators (${params.indicatorKeys.length}): ${params.indicatorKeys.join(', ') || 'auto-selected'}. Grouped by "${params.groupLabel}" across ${params.unitCount} unit(s).`,
      `सूचक (${params.indicatorKeys.length}): ${params.indicatorKeys.join(', ') || 'स्वचालित चयन'}। "${params.groupLabel}" के आधार पर ${params.unitCount} इकाइयाँ।`,
      l
    ),
    whyDone: pick(
      'To combine indicators measured in different units (e.g., litres, ₹ income, animal counts) into a single comparable development/performance score and ranking.',
      'अलग-अलग इकाइयों (जैसे लीटर, रुपये ₹, पशु संख्या) वाले संकेतकों को मिलाकर एक समान तुलनात्मक स्कोर और रैंक बनाने के लिए।',
      l
    ),
    howDone: pick(
      `Each indicator is normalized using ${methodDesc} (flipped for negative-direction indicators), multiplied by its assigned weight, summed, and ranked descending.`,
      `हर संकेतक को ${methodDesc} द्वारा मानकीकृत करके भार से गुणा किया गया और जोड़कर अवरोही रैंक दी गई।`,
      l
    ),
  };
}

export function buildDataQualityNote(params: {
  issueCount: number;
  totalRecords: number;
  lang?: NoteLang;
}): AnalysisNote {
  const l = params.lang || 'both';
  return {
    title: pick('Methodology Note: Data Quality Audit', 'विश्लेषण नोट: डेटा गुणवत्ता जाँच', l),
    dataUsed: pick(
      `All n = ${params.totalRecords} records scanned against questionnaire rules (${params.issueCount} warning(s) flagged).`,
      `सभी n = ${params.totalRecords} रिकॉर्ड प्रश्नावली नियमों से जाँचे गए (${params.issueCount} चेतावनियाँ मिलीं)।`,
      l
    ),
    whyDone: pick(
      'To catch missing mandatory fields, out-of-range values, duplicate IDs, or inconsistent answers before citing findings in reports or theses.',
      'रिपोर्ट या थीसिस में परिणाम लिखने से पहले छूटे हुए प्रश्न, असामान्य मान या डुप्लिकेट आईडी की पहचान करने के लिए।',
      l
    ),
    howDone: pick(
      'Rule-based local checks run read-only; original responses are never auto-modified or deleted.',
      'नियम-आधारित जाँच केवल पढ़कर रिपोर्ट बनाती है; मूल उत्तर कभी अपने आप नहीं बदले या हटाए जाते।',
      l
    ),
  };
}
