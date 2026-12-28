import type { FormSection, QuestionDef, QuestionOption, QuestionType } from '../types';
import { generateId } from './security';
import { slugifyVariableName } from './logic';
import { DEFAULT_REPEAT_FIELDS_MAP } from '../data/templates';

export interface GeneratedQuestionnaireDraft {
  title: string;
  titleHi: string;
  description: string;
  studyAreaDetected: string;
  category: string;
  sections: FormSection[];
  questions: QuestionDef[];
  detectedTopics: string[];
  notes: string[];
}

interface TopicBlueprint {
  id: string;
  keywords: string[];
  titleEn: string;
  titleHi: string;
  category: string;
  buildQuestions: (secId: string, qCounter: () => number) => QuestionDef[];
}

const mkQ = (
  secId: string,
  order: number,
  type: QuestionType,
  varName: string,
  label: string,
  labelHi: string,
  extra: Partial<QuestionDef> = {}
): QuestionDef => ({
  id: generateId('q'),
  sectionId: secId,
  order,
  type,
  variableName: varName,
  label,
  labelHi,
  required: false,
  ...extra,
});

const opts = (arr: Array<[string, string, string]>): QuestionOption[] =>
  arr.map(([code, label, labelHi]) => ({ code, label, labelHi }));

const TOPIC_BLUEPRINTS: TopicBlueprint[] = [
  {
    id: 'identification',
    keywords: ['__always__'],
    titleEn: 'Identification & Socio-Economic Profile',
    titleHi: 'पहचान एवं सामाजिक-आर्थिक विवरण',
    category: 'Socio-Economic',
    buildQuestions: (secId, next) => [
      mkQ(secId, next(), 'short_text', 'respondent_name', 'Name of Respondent', 'उत्तरदाता का नाम', { required: true, isPersonalIdentifier: true, placeholder: 'Enter full name' }),
      mkQ(secId, next(), 'integer', 'respondent_age', 'Age of Respondent', 'उत्तरदाता की आयु', { required: true, min: 15, max: 115, unit: 'years' }),
      mkQ(secId, next(), 'single_choice', 'gender', 'Gender', 'लिंग', { required: true, options: opts([['Male', 'Male', 'पुरुष'], ['Female', 'Female', 'महिला'], ['Other', 'Other', 'अन्य']]) }),
      mkQ(secId, next(), 'dropdown', 'education_level', 'Highest Education Level', 'शैक्षिक योग्यता', {
        options: opts([
          ['Illiterate', 'Illiterate', 'निरक्षर'],
          ['Primary', 'Primary (1–5)', 'प्राथमिक'],
          ['Middle', 'Middle (6–8)', 'उच्च प्राथमिक'],
          ['HighSchool', 'High School (9–10)', 'हाई स्कूल'],
          ['Intermediate', 'Intermediate (11–12)', 'इंटरमीडिएट'],
          ['GraduatePlus', 'Graduate & Above', 'स्नातक एवं अधिक'],
        ]),
      }),
      mkQ(secId, next(), 'dropdown', 'social_category', 'Social Category', 'सामाजिक वर्ग', {
        options: opts([['General', 'General', 'सामान्य'], ['OBC', 'OBC', 'अन्य पिछड़ा वर्ग'], ['SC', 'SC', 'अनुसूचित जाति'], ['ST', 'ST', 'अनुसूचित जनजाति']]),
      }),
      mkQ(secId, next(), 'integer', 'household_size', 'Total Family Members', 'परिवार में कुल सदस्यों की संख्या', { required: true, min: 1, max: 40, unit: 'persons' }),
      mkQ(secId, next(), 'currency', 'annual_household_income', 'Annual Household Income', 'वार्षिक पारिवारिक आय', { required: true, min: 0, unit: 'INR (₹)' }),
      mkQ(secId, next(), 'gps', 'household_gps', 'GPS Location of Household / Site', 'घर / स्थल का जीपीएस स्थान'),
      mkQ(secId, next(), 'household_members', 'family_members_roster', 'Household Members Roster', 'परिवार के सदस्यों का विवरण', {
        repeatGroupKey: 'Household_Members',
        repeatFields: DEFAULT_REPEAT_FIELDS_MAP.household_members,
      }),
    ],
  },
  {
    id: 'livestock',
    keywords: ['livestock', 'पशुधन', 'पशुपालन', 'dairy', 'डेयरी', 'cow', 'गाय', 'buffalo', 'भैंस', 'goat', 'बकरी', 'sheep', 'भेड़', 'animal', 'पशु', 'milk', 'दुग्ध', 'दूध'],
    titleEn: 'Livestock Holdings & Dairy Production',
    titleHi: 'पशुधन स्वामित्व एवं दुग्ध उत्पादन',
    category: 'Livestock Geography',
    buildQuestions: (secId, next) => [
      mkQ(secId, next(), 'yes_no', 'owns_livestock', 'Does this household own livestock?', 'क्या इस परिवार के पास पशुधन है?', {
        required: true,
        options: opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]),
      }),
      mkQ(secId, next(), 'multiple_choice', 'livestock_categories_owned', 'Select all livestock animals owned by the household', 'परिवार के पास उपलब्ध सभी पशु चुनें', {
        condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
        allowOtherSpecify: true,
        options: opts([
          ['cow', 'Cow', 'गाय'],
          ['buffalo', 'Buffalo', 'भैंस'],
          ['ox_bull', 'Ox / Bull', 'बैल / सांड'],
          ['calf', 'Calf', 'बछड़ा / पाड़ा'],
          ['heifer', 'Heifer', 'बछिया / पड़िया'],
          ['goat', 'Goat', 'बकरी'],
          ['sheep', 'Sheep', 'भेड़'],
          ['pig', 'Pig', 'सुअर'],
          ['poultry', 'Poultry', 'मुर्गी पालन'],
        ]),
      }),
      mkQ(secId, next(), 'livestock_records', 'livestock_category_details', 'Multi-Category Livestock Details (Cow, Buffalo, Goat, etc.)', 'बहु-श्रेणी पशुधन विवरण', {
        repeatGroupKey: 'Livestock_Records',
        repeatFields: DEFAULT_REPEAT_FIELDS_MAP.livestock_records,
        condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
      }),
      mkQ(secId, next(), 'decimal', 'daily_milk_production_l', 'Total Daily Milk Production', 'कुल दैनिक दुग्ध उत्पादन', {
        unit: 'Liters/day',
        min: 0,
        condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
      }),
      mkQ(secId, next(), 'yes_no', 'sells_milk', 'Does the household sell milk?', 'क्या परिवार दूध बेचता है?', {
        options: opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]),
        condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
      }),
      mkQ(secId, next(), 'decimal', 'daily_milk_sold_l', 'Quantity of Milk Sold Daily', 'प्रतिदिन बेचे जाने वाले दूध की मात्रा', {
        unit: 'Liters/day',
        min: 0,
        condition: { logic: 'AND', rules: [{ sourceVariable: 'sells_milk', operator: 'equals', value: 'Yes' }] },
      }),
      mkQ(secId, next(), 'currency', 'annual_livestock_income', 'Annual Income from Livestock / Dairy', 'पशुपालन / डेयरी से वार्षिक आय', {
        unit: 'INR (₹)',
        min: 0,
        condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
      }),
      mkQ(secId, next(), 'calculated', 'total_livestock_calc', 'Total Livestock Count (Auto-Calculated)', 'कुल पशुधन संख्या (स्वतः गणित)', {
        formula: 'SUM_REPEAT(Livestock_Records, count)',
        condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
      }),
    ],
  },
  {
    id: 'veterinary',
    keywords: ['veterinary', 'पशु चिकित्सा', 'vet', 'doctor', 'टीका', 'vaccination', 'disease', 'रोग', 'treatment', 'इलाज', 'medicine'],
    titleEn: 'Veterinary Services & Animal Health',
    titleHi: 'पशु चिकित्सा सुविधाएँ एवं पशु स्वास्थ्य',
    category: 'Livestock Geography',
    buildQuestions: (secId, next) => [
      mkQ(secId, next(), 'decimal', 'vet_hospital_distance_km', 'Distance to Nearest Veterinary Hospital / Centre', 'निकटतम पशु चिकित्सालय की दूरी', { unit: 'km', min: 0 }),
      mkQ(secId, next(), 'yes_no', 'regular_vaccination', 'Are animals vaccinated regularly?', 'क्या पशुओं का नियमित टीकाकरण होता है?', { options: opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]) }),
      mkQ(secId, next(), 'single_choice', 'vet_service_access', 'Availability of Veterinary Doctor when needed', 'आवश्यकता पड़ने पर पशु चिकित्सक की उपलब्धता', {
        options: opts([['Always', 'Always Available', 'हमेशा उपलब्ध'], ['Sometimes', 'Sometimes Available', 'कभी-कभी'], ['Rarely', 'Rarely Available', 'कदाचित'], ['Never', 'Not Available', 'उपलब्ध नहीं']]),
      }),
      mkQ(secId, next(), 'currency', 'annual_vet_expenditure', 'Annual Expenditure on Animal Healthcare', 'पशु चिकित्सा पर वार्षिक व्यय', { unit: 'INR (₹)', min: 0 }),
      mkQ(secId, next(), 'rating_scale', 'vet_satisfaction', 'Satisfaction with Veterinary Facilities (1–5)', 'पशु चिकित्सा सुविधाओं से संतुष्टि (1–5)', { scaleMin: 1, scaleMax: 5 }),
    ],
  },
  {
    id: 'agriculture',
    keywords: ['agriculture', 'agricultural', 'कृषि', 'farm', 'farming', 'खेत', 'crop', 'फसल', 'land', 'भूमि', 'irrigation', 'सिंचाई', 'farmer', 'किसान'],
    titleEn: 'Agricultural Profile & Cropping Pattern',
    titleHi: 'कृषि विवरण एवं फसल प्रतिरूप',
    category: 'Agricultural Geography',
    buildQuestions: (secId, next) => [
      mkQ(secId, next(), 'decimal', 'irrigated_land_ha', 'Irrigated Operational Land', 'सिंचित कृषि भूमि', { unit: 'ha', min: 0, decimalPrecision: 2 }),
      mkQ(secId, next(), 'decimal', 'rainfed_land_ha', 'Rainfed / Unirrigated Land', 'असिंचित कृषि भूमि', { unit: 'ha', min: 0, decimalPrecision: 2 }),
      mkQ(secId, next(), 'calculated', 'total_land_ha', 'Total Operational Land (Calculated)', 'कुल कृषि भूमि (स्वतः गणित)', { unit: 'ha', formula: '{irrigated_land_ha} + {rainfed_land_ha}' }),
      mkQ(secId, next(), 'dropdown', 'primary_irrigation_source', 'Primary Source of Irrigation', 'सिंचाई का मुख्य स्रोत', {
        allowOtherSpecify: true,
        options: opts([['Canal', 'Canal', 'नहर'], ['Tubewell', 'Tubewell / Borewell', 'नलकूप / बोरवेल'], ['Pond', 'Pond / Tank', 'तालाब'], ['Rainfed', 'Rainfed Only', 'वर्षा आधारित']]),
      }),
      mkQ(secId, next(), 'agricultural_records', 'crop_details', 'Crop-wise Cultivation Records', 'फसल-वार खेती विवरण', {
        repeatGroupKey: 'Agricultural_Records',
        repeatFields: DEFAULT_REPEAT_FIELDS_MAP.agricultural_records,
      }),
      mkQ(secId, next(), 'currency', 'annual_agri_income', 'Annual Income from Agriculture', 'कृषि से वार्षिक आय', { unit: 'INR (₹)', min: 0 }),
    ],
  },
  {
    id: 'schemes',
    keywords: ['scheme', 'योजना', 'government', 'सरकारी', 'rural development', 'ग्रामीण विकास', 'livelihood', 'आजीविका', 'welfare', 'सब्सिडी', 'subsidy', 'loan', 'ऋण'],
    titleEn: 'Government Schemes & Rural Livelihood',
    titleHi: 'सरकारी योजनाएँ एवं ग्रामीण आजीविका',
    category: 'Rural Development',
    buildQuestions: (secId, next) => [
      mkQ(secId, next(), 'yes_no', 'received_govt_scheme', 'Has the household benefited from any government scheme?', 'क्या परिवार को किसी सरकारी योजना का लाभ मिला है?', {
        required: true,
        options: opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]),
      }),
      mkQ(secId, next(), 'multiple_choice', 'govt_schemes_availed', 'Select Government Schemes Availed', 'प्राप्त सरकारी योजनाओं का चयन करें', {
        allowOtherSpecify: true,
        condition: { logic: 'AND', rules: [{ sourceVariable: 'received_govt_scheme', operator: 'equals', value: 'Yes' }] },
        options: opts([
          ['PMKISAN', 'PM-KISAN', 'पीएम-किसान'],
          ['PMAY', 'PM Awas Yojana', 'पीएम आवास योजना'],
          ['MGNREGA', 'MGNREGA', 'मनरेगा'],
          ['NRLM_SHG', 'NRLM / Self Help Group', 'स्वयं सहायता समूह'],
          ['KCC_DAIRY', 'KCC / Dairy Subsidy', 'केसीसी / डेयरी सब्सिडी'],
          ['JJM', 'Jal Jeevan Mission', 'जल जीवन मिशन'],
        ]),
      }),
      mkQ(secId, next(), 'single_choice', 'primary_livelihood_source', 'Primary Source of Household Livelihood', 'परिवार की आजीविका का मुख्य स्रोत', {
        allowOtherSpecify: true,
        options: opts([
          ['Agriculture', 'Agriculture', 'कृषि'],
          ['Livestock_Dairy', 'Livestock & Dairy', 'पशुपालन एवं डेयरी'],
          ['Wage_Labour', 'Daily Wage / Labour', 'दैनिक मजदूरी'],
          ['Business', 'Small Business / Shop', 'व्यवसाय'],
          ['Salaried', 'Salaried Job', 'नौकरी'],
        ]),
      }),
      mkQ(secId, next(), 'percentage', 'livestock_income_share_pct', 'Share of Livestock / Secondary Income in Total Income', 'कुल आय में पशुपालन आय का प्रतिशत', { min: 0, max: 100, unit: '%' }),
      mkQ(secId, next(), 'linear_scale', 'livelihood_improvement_rating', 'Perceived Improvement in Livelihood (Last 5 Years)', 'पिछले 5 वर्षों में आजीविका में सुधार (1–5)', { scaleMin: 1, scaleMax: 5, scaleMinLabel: 'Declined', scaleMaxLabel: 'Greatly Improved' }),
      mkQ(secId, next(), 'long_text', 'major_challenges_suggestions', 'Major Challenges & Suggestions for Rural Development', 'प्रमुख समस्याएँ एवं विकास हेतु सुझाव', { placeholder: 'Record open-ended field response' }),
    ],
  },
  {
    id: 'water_env',
    keywords: ['water', 'जल', 'पानी', 'environment', 'पर्यावरण', 'climate', 'जलवायु', 'rainfall', 'वर्षा', 'drought', 'सूखा', 'flood', 'बाढ़'],
    titleEn: 'Water Resources, Climate & Environment',
    titleHi: 'जल संसाधन, जलवायु एवं पर्यावरण',
    category: 'Environmental Geography',
    buildQuestions: (secId, next) => [
      mkQ(secId, next(), 'single_choice', 'drinking_water_source', 'Primary Drinking Water Source', 'पेयजल का मुख्य स्रोत', {
        allowOtherSpecify: true,
        options: opts([['Piped', 'Piped Tap Water', 'नल का पानी'], ['Handpump', 'Handpump', 'हैंडपंप'], ['Borewell', 'Borewell', 'बोरवेल'], ['OpenWell', 'Open Well', 'कुआँ']]),
      }),
      mkQ(secId, next(), 'single_choice', 'rainfall_trend_10yr', 'Perceived Rainfall Trend (Last 10 Years)', 'वर्षा की प्रवृत्ति (पिछले 10 वर्ष)', {
        options: opts([['Increased', 'Increased', 'बढ़ी है'], ['Decreased', 'Decreased', 'घटी है'], ['Erratic', 'More Erratic', 'अनियमित'], ['Unchanged', 'No Change', 'अपरिवर्तित']]),
      }),
      mkQ(secId, next(), 'yes_no', 'faced_climate_shock', 'Faced drought, flood or heatwave impact in last 5 years?', 'क्या पिछले 5 वर्षों में सूखा/बाढ़/लू का प्रभाव हुआ?', { options: opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]) }),
      mkQ(secId, next(), 'currency', 'estimated_climate_loss', 'Estimated Economic Loss Due to Climate Event', 'जलवायु घटना से अनुमानित आर्थिक हानि', {
        unit: 'INR (₹)', min: 0,
        condition: { logic: 'AND', rules: [{ sourceVariable: 'faced_climate_shock', operator: 'equals', value: 'Yes' }] },
      }),
    ],
  },
  {
    id: 'consent',
    keywords: ['__always_end__'],
    titleEn: 'Verification & Respondent Consent',
    titleHi: 'सत्यापन एवं उत्तरदाता सहमति',
    category: 'Verification',
    buildQuestions: (secId, next) => [
      mkQ(secId, next(), 'datetime', 'interview_datetime', 'Interview Date & Time', 'साक्षात्कार की तिथि एवं समय'),
      mkQ(secId, next(), 'image', 'field_photo', 'Optional Field Photograph', 'वैकल्पिक क्षेत्र फोटो'),
      mkQ(secId, next(), 'signature', 'respondent_signature', 'Respondent Consent Signature', 'उत्तरदाता सहमति हस्ताक्षर', { isPersonalIdentifier: true }),
      mkQ(secId, next(), 'long_text', 'investigator_remarks', 'Investigator Field Notes', 'अन्वेषक टिप्पणी'),
    ],
  },
];

function extractStudyArea(prompt: string): string {
  // Hindi pattern: "<place> जिले/जिला/तहसील/ब्लॉक/गाँव"
  const hiMatch = prompt.match(/([^\s,।]+(?:\s+[^\s,।]+)?)\s+(?:जिले|जिला|तहसील|ब्लॉक|विकास\s*खंड|गाँव|ग्राम)/);
  if (hiMatch?.[1]) {
    const cleaned = hiMatch[1]
      .replace(/^(?:मुझे|हमें|मेरे|हमारे|मैं|हम|एक|इस|कृपया|में|के|लिए|का|की|से)\s+/g, '')
      .trim();
    if (cleaned) return cleaned;
  }
  // English pattern: "in <Place> district/block/village/region"
  const enMatch = prompt.match(/\bin\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)(?:\s+district|\s+block|\s+village|\s+region|\s+area)?/);
  if (enMatch?.[1]) return enMatch[1].trim();
  return '';
}

/**
 * Zero-cost, offline-capable, deterministic Prompt-to-Questionnaire Generator.
 * Supports Hindi (Devanagari), English, and Hinglish research prompts without requiring any paid AI API.
 */
export function generateQuestionnaireFromPrompt(prompt: string): GeneratedQuestionnaireDraft {
  const clean = prompt.trim();
  const low = clean.toLowerCase();
  const studyArea = extractStudyArea(clean);

  const matchedBlueprints: TopicBlueprint[] = [];
  const seenIds = new Set<string>();

  // Always include Identification
  matchedBlueprints.push(TOPIC_BLUEPRINTS[0]);
  seenIds.add('identification');

  // Match relevant domain sections from prompt keywords
  for (const bp of TOPIC_BLUEPRINTS) {
    if (bp.id === 'identification' || bp.id === 'consent') continue;
    const hit = bp.keywords.some((kw) => low.includes(kw.toLowerCase()));
    if (hit && !seenIds.has(bp.id)) {
      matchedBlueprints.push(bp);
      seenIds.add(bp.id);
    }
  }

  // Fallback: if prompt is very short/custom, still create a custom topic section based on the prompt keywords
  const customOnly = matchedBlueprints.length === 1;
  if (customOnly) {
    const tokens = clean.split(/[\s,।;]+/).filter((t) => t.length > 3).slice(0, 4);
    const label = tokens.join(' ') || 'Core Research';
    matchedBlueprints.push({
      id: 'custom_core',
      keywords: [],
      titleEn: `Core Research Variables (${label})`,
      titleHi: `मुख्य शोध चर (${label})`,
      category: 'Custom Research',
      buildQuestions: (secId, next) => [
        mkQ(secId, next(), 'long_text', `${slugifyVariableName(label)}_overview`, `Primary observations related to: ${clean.slice(0, 120)}`, 'प्रमुख अवलोकन विवरण'),
        mkQ(secId, next(), 'single_choice', 'perceived_status', 'Overall Current Status / Condition', 'वर्तमान स्थिति का मूल्यांकन', {
          options: opts([['VeryGood', 'Very Good', 'बहुत अच्छा'], ['Good', 'Good', 'अच्छा'], ['Average', 'Average', 'सामान्य'], ['Poor', 'Poor', 'खराब']]),
        }),
        mkQ(secId, next(), 'rating_scale', 'severity_rating', 'Severity / Priority Rating (1–5)', 'प्राथमिकता / गंभीरता रेटिंग (1–5)', { scaleMin: 1, scaleMax: 5 }),
        mkQ(secId, next(), 'currency', 'economic_impact_inr', 'Estimated Economic Value / Impact', 'अनुमानित आर्थिक मूल्य / प्रभाव', { unit: 'INR (₹)' }),
        mkQ(secId, next(), 'multiple_observations', 'custom_observations', 'Multiple Field Observations', 'बहु क्षेत्रीय अवलोकन', {
          repeatGroupKey: 'Observation_Records',
          repeatFields: DEFAULT_REPEAT_FIELDS_MAP.multiple_observations,
        }),
      ],
    });
  }

  // Always include Verification & Consent at end
  matchedBlueprints.push(TOPIC_BLUEPRINTS[TOPIC_BLUEPRINTS.length - 1]);

  const sections: FormSection[] = [];
  const questions: QuestionDef[] = [];
  const usedVars = new Set<string>();

  matchedBlueprints.forEach((bp, sIdx) => {
    const secId = generateId('sec');
    sections.push({
      id: secId,
      title: `${sIdx + 1}. ${bp.titleEn}`,
      titleHi: `${sIdx + 1}. ${bp.titleHi}`,
      order: sIdx,
    });
    let qIdx = 0;
    const built = bp.buildQuestions(secId, () => qIdx++);
    for (const q of built) {
      // Ensure strictly unique variable names (zero duplicates!)
      let vName = q.variableName;
      let suffix = 2;
      while (usedVars.has(vName)) {
        vName = `${q.variableName}_${suffix++}`;
      }
      usedVars.add(vName);
      questions.push({ ...q, variableName: vName, exportColumnName: vName });
    }
  });

  const isLivestock = seenIds.has('livestock');
  const isAgri = seenIds.has('agriculture');
  const category = isLivestock ? 'Livestock Geography' : isAgri ? 'Agricultural Geography' : 'Rural & Social Geography';

  const titlePrefix = studyArea ? `${studyArea} — ` : '';
  const mainTitle = isLivestock
    ? `${titlePrefix}Rural Livestock & Development Survey Questionnaire`
    : isAgri
      ? `${titlePrefix}Agricultural & Rural Livelihood Survey`
      : `${titlePrefix}Research Field Survey Questionnaire`;
  const mainTitleHi = isLivestock
    ? `${studyArea ? `${studyArea} — ` : ''}ग्रामीण पशुपालन एवं ग्रामीण विकास सर्वेक्षण प्रश्नावली`
    : isAgri
      ? `${studyArea ? `${studyArea} — ` : ''}कृषि एवं ग्रामीण आजीविका सर्वेक्षण प्रश्नावली`
      : `${studyArea ? `${studyArea} — ` : ''}क्षेत्रीय शोध सर्वेक्षण प्रश्नावली`;

  return {
    title: mainTitle,
    titleHi: mainTitleHi,
    description: `Generated locally from prompt: "${clean.slice(0, 220)}"`,
    studyAreaDetected: studyArea,
    category,
    sections,
    questions,
    detectedTopics: matchedBlueprints.filter((b) => b.id !== 'consent').map((b) => b.titleEn),
    notes: [
      'Generated 100% offline using the built-in zero-cost Research Prompt Engine (no paid AI API used).',
      'Saved ONLY as a Draft after your review — edit any question, option, logic, or Hindi label freely.',
      `Included ${sections.length} structured sections and ${questions.length} unique questions with conditional & calculated fields.`,
    ],
  };
}
