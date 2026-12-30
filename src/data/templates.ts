import type { Questionnaire, QuestionnaireVersion, RepeatSubField } from '../types';
import { buildSitapurDairyWomenTemplate } from './sitapurDairyWomenTemplate';

export interface TemplateBundle {
  questionnaire: Questionnaire;
  version: QuestionnaireVersion;
}

const DEFAULT_MEMBER_FIELDS: RepeatSubField[] = [
  { id: 'mf_name', variableName: 'member_name', label: 'Member Name', labelHi: 'सदस्य का नाम', type: 'short_text', required: true },
  {
    id: 'mf_rel', variableName: 'relation', label: 'Relation to Head', labelHi: 'मुखिया से संबंध', type: 'dropdown',
    options: [
      { code: 'head', label: 'Head', labelHi: 'मुखिया' },
      { code: 'spouse', label: 'Spouse', labelHi: 'पति/पत्नी' },
      { code: 'son', label: 'Son', labelHi: 'पुत्र' },
      { code: 'daughter', label: 'Daughter', labelHi: 'पुत्री' },
      { code: 'parent', label: 'Parent', labelHi: 'माता-पिता' },
      { code: 'other', label: 'Other', labelHi: 'अन्य' },
    ],
  },
  { id: 'mf_age', variableName: 'member_age', label: 'Age (Years)', labelHi: 'आयु (वर्ष)', type: 'integer', min: 0, max: 120, unit: 'yrs' },
  {
    id: 'mf_sex', variableName: 'member_sex', label: 'Gender', labelHi: 'लिंग', type: 'single_choice',
    options: [
      { code: 'male', label: 'Male', labelHi: 'पुरुष' },
      { code: 'female', label: 'Female', labelHi: 'महिला' },
      { code: 'other', label: 'Other', labelHi: 'अन्य' },
    ],
  },
  {
    id: 'mf_edu', variableName: 'education', label: 'Education', labelHi: 'शिक्षा', type: 'dropdown',
    options: [
      { code: 'illiterate', label: 'Illiterate', labelHi: 'निरक्षर' },
      { code: 'primary', label: 'Primary', labelHi: 'प्राथमिक' },
      { code: 'secondary', label: 'Secondary', labelHi: 'माध्यमिक' },
      { code: 'higher_sec', label: 'Higher Secondary', labelHi: 'उच्च माध्यमिक' },
      { code: 'graduate', label: 'Graduate+', labelHi: 'स्नातक+' },
    ],
  },
  { id: 'mf_occ', variableName: 'occupation', label: 'Occupation', labelHi: 'व्यवसाय', type: 'short_text' },
];

export const DEFAULT_LIVESTOCK_FIELDS: RepeatSubField[] = [
  {
    id: 'lf_type', variableName: 'animal_type', label: 'Livestock Type', labelHi: 'पशु का प्रकार', type: 'dropdown', required: true,
    options: [
      { code: 'buffalo', label: 'Buffalo', labelHi: 'भैंस' },
      { code: 'cow', label: 'Cow', labelHi: 'गाय' },
      { code: 'goat', label: 'Goat', labelHi: 'बकरी' },
      { code: 'sheep', label: 'Sheep', labelHi: 'भेड़' },
      { code: 'poultry', label: 'Poultry', labelHi: 'मुर्गी पालन' },
      { code: 'ox', label: 'Bullock / Ox', labelHi: 'बैल' },
      { code: 'other', label: 'Other', labelHi: 'अन्य' },
    ],
  },
  { id: 'lf_count', variableName: 'count', label: 'Number of Animals', labelHi: 'संख्या', type: 'integer', min: 1, max: 5000, required: true },
  { id: 'lf_breed', variableName: 'breed', label: 'Breed', labelHi: 'नस्ल', type: 'short_text' },
  {
    id: 'lf_purpose', variableName: 'purpose', label: 'Primary Purpose', labelHi: 'मुख्य उद्देश्य', type: 'dropdown',
    options: [
      { code: 'dairy', label: 'Dairy / Milk', labelHi: 'दुग्ध उत्पादन' },
      { code: 'meat', label: 'Meat', labelHi: 'मांस' },
      { code: 'draft', label: 'Agricultural Draft', labelHi: 'कृषि कार्य' },
      { code: 'breeding', label: 'Breeding', labelHi: 'प्रजनन' },
      { code: 'mixed', label: 'Mixed', labelHi: 'मिश्रित' },
    ],
  },
  { id: 'lf_milk', variableName: 'daily_milk_liters', label: 'Daily Milk Yield (L)', labelHi: 'दैनिक दूध (लीटर)', type: 'decimal', min: 0, max: 500, unit: 'L/day' },
];

export const DEFAULT_AGRI_FIELDS: RepeatSubField[] = [
  { id: 'af_crop', variableName: 'crop_name', label: 'Crop Name', labelHi: 'फसल का नाम', type: 'short_text', required: true },
  {
    id: 'af_season', variableName: 'season', label: 'Season', labelHi: 'मौसम', type: 'dropdown',
    options: [
      { code: 'kharif', label: 'Kharif', labelHi: 'खरीफ' },
      { code: 'rabi', label: 'Rabi', labelHi: 'रबी' },
      { code: 'zaid', label: 'Zaid', labelHi: 'जायद' },
      { code: 'annual', label: 'Annual', labelHi: 'वार्षिक' },
    ],
  },
  { id: 'af_area', variableName: 'area_ha', label: 'Area (ha)', labelHi: 'क्षेत्रफल (हेक्टेयर)', type: 'decimal', min: 0, max: 1000, unit: 'ha' },
  { id: 'af_irrig', variableName: 'irrigated', label: 'Irrigated?', labelHi: 'सिंचित?', type: 'yes_no' },
  { id: 'af_yield', variableName: 'yield_quintal', label: 'Production (Quintal)', labelHi: 'उत्पादन (क्विंटल)', type: 'decimal', min: 0, max: 50000, unit: 'qtl' },
];

export const DEFAULT_OBS_FIELDS: RepeatSubField[] = [
  { id: 'of_code', variableName: 'point_code', label: 'Point / Sample Code', labelHi: 'बिंदु कोड', type: 'short_text', required: true },
  { id: 'of_param', variableName: 'parameter', label: 'Observed Parameter', labelHi: 'अवलोकित पैरामीटर', type: 'short_text' },
  { id: 'of_val', variableName: 'measured_value', label: 'Measured Value', labelHi: 'मापित मान', type: 'decimal' },
  { id: 'of_unit', variableName: 'unit', label: 'Unit', labelHi: 'इकाई', type: 'short_text' },
  { id: 'of_note', variableName: 'remarks', label: 'Field Remarks', labelHi: 'टिप्पणी', type: 'short_text' },
];

export const DEFAULT_REPEAT_FIELDS_MAP: Record<string, RepeatSubField[]> = {
  household_members: DEFAULT_MEMBER_FIELDS,
  livestock_records: DEFAULT_LIVESTOCK_FIELDS,
  agricultural_records: DEFAULT_AGRI_FIELDS,
  multiple_observations: DEFAULT_OBS_FIELDS,
  repeating_group: [
    { id: 'rg_label', variableName: 'item_name', label: 'Item / Entry', labelHi: 'मद', type: 'short_text', required: true },
    { id: 'rg_val', variableName: 'item_value', label: 'Value', labelHi: 'मान', type: 'decimal' },
    { id: 'rg_note', variableName: 'notes', label: 'Notes', labelHi: 'टिप्पणी', type: 'short_text' },
  ],
};

function makeTemplate(
  slug: string,
  title: string,
  titleHi: string,
  category: string,
  description: string,
  sections: QuestionnaireVersion['sections'],
  questions: QuestionnaireVersion['questions'],
  validationRules: QuestionnaireVersion['validationRules'] = []
): TemplateBundle {
  const now = new Date().toISOString();
  const qId = `tpl_${slug}`;
  const vId = `tpl_${slug}_v1`;
  return {
    questionnaire: {
      id: qId,
      projectId: null,
      title,
      titleHi,
      description,
      category,
      isTemplate: true,
      currentVersion: 1,
      currentVersionId: vId,
      status: 'published',
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    version: {
      id: vId,
      questionnaireId: qId,
      projectId: null,
      versionNumber: 1,
      versionLabel: 'v1.0',
      changeSummary: 'Initial built-in editable research template',
      sections,
      questions,
      validationRules,
      isPublished: true,
      createdBy: 'system',
      createdAt: now,
    },
  };
}

export function getBuiltInTemplates(): TemplateBundle[] {
  return [
    // 1. Comprehensive Household Survey (showcase of conditional logic + repeating groups + calculated fields + GPS + signature)
    makeTemplate(
      'household',
      'Household Survey',
      'परिवार सर्वेक्षण',
      'Socio-Economic',
      'Comprehensive household schedule with member roster, income, landholding, conditional livestock records, agricultural crops, GPS, and consent signature.',
      [
        { id: 'sec_id', title: '1. Identification & Location', titleHi: '1. पहचान एवं स्थान', order: 0 },
        { id: 'sec_demo', title: '2. Household Demographics', titleHi: '2. पारिवारिक जनसांख्यिकी', order: 1 },
        { id: 'sec_econ', title: '3. Livelihood, Land & Income', titleHi: '3. आजीविका, भूमि एवं आय', order: 2 },
        { id: 'sec_live', title: '4. Livestock Holdings', titleHi: '4. पशुधन विवरण', order: 3 },
        { id: 'sec_agri', title: '5. Agriculture & Amenities', titleHi: '5. कृषि एवं सुविधाएँ', order: 4 },
        { id: 'sec_consent', title: '6. Consent & Verification', titleHi: '6. सहमति एवं सत्यापन', order: 5 },
      ],
      [
        { id: 'q_hh_name', sectionId: 'sec_id', order: 0, type: 'short_text', variableName: 'respondent_name', label: 'Respondent Full Name', labelHi: 'उत्तरदाता का पूरा नाम', required: true, isPersonalIdentifier: true },
        { id: 'q_hh_phone', sectionId: 'sec_id', order: 1, type: 'short_text', variableName: 'contact_phone', label: 'Mobile Number (Optional)', labelHi: 'मोबाइल नंबर (वैकल्पिक)', required: false, isPersonalIdentifier: true, validationPattern: '^[0-9+\\-\\s]{7,15}$', validationMessage: 'Enter a valid phone number' },
        { id: 'q_hh_gps', sectionId: 'sec_id', order: 2, type: 'gps', variableName: 'household_gps', label: 'Household GPS Location', labelHi: 'परिवार का जीपीएस स्थान', required: false },
        { id: 'q_hh_age', sectionId: 'sec_demo', order: 0, type: 'integer', variableName: 'respondent_age', label: 'Age of Respondent', labelHi: 'उत्तरदाता की आयु', required: true, min: 15, max: 115, unit: 'years' },
        {
          id: 'q_hh_gender', sectionId: 'sec_demo', order: 1, type: 'single_choice', variableName: 'gender', label: 'Gender', labelHi: 'लिंग', required: true,
          options: [
            { code: 'Male', label: 'Male', labelHi: 'पुरुष' },
            { code: 'Female', label: 'Female', labelHi: 'महिला' },
            { code: 'Other', label: 'Other', labelHi: 'अन्य' },
          ],
        },
        {
          id: 'q_hh_social', sectionId: 'sec_demo', order: 2, type: 'dropdown', variableName: 'social_category', label: 'Social Category', labelHi: 'सामाजिक वर्ग', required: false,
          options: [
            { code: 'General', label: 'General', labelHi: 'सामान्य' },
            { code: 'OBC', label: 'OBC', labelHi: 'अन्य पिछड़ा वर्ग' },
            { code: 'SC', label: 'SC', labelHi: 'अनुसूचित जाति' },
            { code: 'ST', label: 'ST', labelHi: 'अनुसूचित जनजाति' },
            { code: 'Other', label: 'Prefer not to say', labelHi: 'बताना नहीं चाहते' },
          ],
        },
        { id: 'q_hh_size', sectionId: 'sec_demo', order: 3, type: 'integer', variableName: 'household_size', label: 'Total Family Members', labelHi: 'कुल परिवार के सदस्य', required: true, min: 1, max: 40, unit: 'persons' },
        { id: 'q_hh_members', sectionId: 'sec_demo', order: 4, type: 'household_members', variableName: 'members_roster', label: 'Household Member Records', labelHi: 'परिवार के सदस्यों का विवरण', required: false, repeatGroupKey: 'Household_Members', repeatFields: DEFAULT_MEMBER_FIELDS },
        {
          id: 'q_hh_occ', sectionId: 'sec_econ', order: 0, type: 'dropdown', variableName: 'primary_occupation', label: 'Primary Occupation', labelHi: 'मुख्य व्यवसाय', required: true,
          options: [
            { code: 'Cultivation', label: 'Cultivation / Farming', labelHi: 'कृषि' },
            { code: 'Dairy_Livestock', label: 'Dairy / Livestock', labelHi: 'डेयरी / पशुपालन' },
            { code: 'Agri_Labour', label: 'Agricultural Labour', labelHi: 'कृषि श्रम' },
            { code: 'Business', label: 'Business / Trade', labelHi: 'व्यापार' },
            { code: 'Salaried', label: 'Government / Private Job', labelHi: 'नौकरी' },
            { code: 'Daily_Wage', label: 'Non-farm Daily Wage', labelHi: 'दैनिक मजदूरी' },
          ],
        },
        { id: 'q_hh_income', sectionId: 'sec_econ', order: 1, type: 'decimal', variableName: 'annual_income', label: 'Estimated Annual Household Income', labelHi: 'अनुमानित वार्षिक पारिवारिक आय', required: true, min: 0, max: 50000000, unit: 'INR (₹)', decimalPrecision: 0 },
        { id: 'q_hh_land_irr', sectionId: 'sec_econ', order: 2, type: 'decimal', variableName: 'irrigated_land_ha', label: 'Irrigated Land Area', labelHi: 'सिंचित भूमि क्षेत्रफल', required: false, min: 0, max: 500, unit: 'ha', decimalPrecision: 2 },
        { id: 'q_hh_land_rain', sectionId: 'sec_econ', order: 3, type: 'decimal', variableName: 'rainfed_land_ha', label: 'Rainfed / Unirrigated Land Area', labelHi: 'असिंचित भूमि क्षेत्रफल', required: false, min: 0, max: 500, unit: 'ha', decimalPrecision: 2 },
        { id: 'q_hh_land_total', sectionId: 'sec_econ', order: 4, type: 'calculated', variableName: 'total_land_ha', label: 'Total Operational Land (Calculated)', labelHi: 'कुल कृषि भूमि (गणित)', required: false, unit: 'ha', formula: '{irrigated_land_ha} + {rainfed_land_ha}', decimalPrecision: 2 },
        {
          id: 'q_hh_owns_live', sectionId: 'sec_live', order: 0, type: 'yes_no', variableName: 'owns_livestock', label: 'Does this household own livestock?', labelHi: 'क्या इस परिवार के पास पशुधन है?', required: true,
          options: [
            { code: 'Yes', label: 'Yes', labelHi: 'हाँ' },
            { code: 'No', label: 'No', labelHi: 'नहीं' },
          ],
        },
        {
          id: 'q_hh_live_total', sectionId: 'sec_live', order: 1, type: 'integer', variableName: 'total_livestock', label: 'Total Number of Livestock', labelHi: 'कुल पशुओं की संख्या', required: false, min: 0, max: 5000, unit: 'heads',
          condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
        },
        {
          id: 'q_hh_live_rows', sectionId: 'sec_live', order: 2, type: 'livestock_records', variableName: 'livestock_details', label: 'Livestock Category Breakdown', labelHi: 'पशुधन श्रेणी विवरण', required: false,
          repeatGroupKey: 'Livestock_Records', repeatFields: DEFAULT_LIVESTOCK_FIELDS,
          condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
        },
        {
          id: 'q_hh_live_income', sectionId: 'sec_live', order: 3, type: 'decimal', variableName: 'livestock_annual_income', label: 'Annual Income from Livestock', labelHi: 'पशुधन से वार्षिक आय', required: false, min: 0, max: 20000000, unit: 'INR (₹)',
          condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] },
        },
        {
          id: 'q_hh_agri_rows', sectionId: 'sec_agri', order: 0, type: 'agricultural_records', variableName: 'crop_records', label: 'Major Crops Cultivated', labelHi: 'प्रमुख उगाई गई फसलें', required: false,
          repeatGroupKey: 'Agricultural_Records', repeatFields: DEFAULT_AGRI_FIELDS,
        },
        {
          id: 'q_hh_water', sectionId: 'sec_agri', order: 1, type: 'single_choice', variableName: 'drinking_water_source', label: 'Primary Drinking Water Source', labelHi: 'पीने के पानी का मुख्य स्रोत', required: false,
          options: [
            { code: 'Piped', label: 'Piped Tap Water', labelHi: 'नल का पानी' },
            { code: 'Handpump', label: 'Handpump', labelHi: 'हैंडपंप' },
            { code: 'Borewell', label: 'Borewell / Submersible', labelHi: 'बोरवेल' },
            { code: 'Open_Well', label: 'Open Well', labelHi: 'कुआँ' },
            { code: 'River_Pond', label: 'River / Pond', labelHi: 'नदी / तालाब' },
          ],
        },
        {
          id: 'q_hh_house', sectionId: 'sec_agri', order: 2, type: 'single_choice', variableName: 'house_type', label: 'Type of Dwelling', labelHi: 'मकान का प्रकार', required: false,
          options: [
            { code: 'Pucca', label: 'Pucca (Concrete/Brick)', labelHi: 'पक्का' },
            { code: 'Semi_Pucca', label: 'Semi-Pucca', labelHi: 'अर्ध-पक्का' },
            { code: 'Kutcha', label: 'Kutcha (Mud/Thatch)', labelHi: 'कच्चा' },
          ],
        },
        { id: 'q_hh_sat', sectionId: 'sec_agri', order: 3, type: 'rating_scale', variableName: 'infrastructure_rating', label: 'Satisfaction with Village Infrastructure', labelHi: 'ग्राम बुनियादी ढाँचे से संतुष्टि', required: false, scaleMin: 1, scaleMax: 5 },
        { id: 'q_hh_photo', sectionId: 'sec_consent', order: 0, type: 'image', variableName: 'field_photo', label: 'Optional Field Photograph', labelHi: 'वैकल्पिक क्षेत्र फोटो', required: false },
        { id: 'q_hh_sig', sectionId: 'sec_consent', order: 1, type: 'signature', variableName: 'consent_signature', label: 'Respondent Consent Signature', labelHi: 'उत्तरदाता सहमति हस्ताक्षर', required: false, isPersonalIdentifier: true },
        { id: 'q_hh_notes', sectionId: 'sec_consent', order: 2, type: 'long_text', variableName: 'investigator_notes', label: 'Investigator Field Notes', labelHi: 'अन्वेषक टिप्पणी', required: false },
      ],
      [
        {
          id: 'vr_livestock_conflict',
          name: 'Livestock ownership consistency',
          expression: "owns_livestock == 'No' && total_livestock > 0",
          message: 'Household reported No livestock but entered total livestock > 0.',
          severity: 'warning',
          field: 'total_livestock',
        },
        {
          id: 'vr_livestock_repeat_conflict',
          name: 'Livestock repeat consistency',
          expression: "owns_livestock == 'No' && COUNT_REPEAT(Livestock_Records) > 0",
          message: 'Household reported No livestock but livestock detail rows were recorded.',
          severity: 'warning',
          field: 'livestock_details',
        },
      ]
    ),

    // 2. Village Survey
    makeTemplate(
      'village', 'Village Survey', 'ग्राम सर्वेक्षण', 'Rural Geography',
      'Village-level infrastructure, demographics, market connectivity, schools, health centers, and land profile.',
      [
        { id: 'v_s1', title: '1. Village Profile', titleHi: '1. ग्राम प्रोफ़ाइल', order: 0 },
        { id: 'v_s2', title: '2. Infrastructure & Services', titleHi: '2. बुनियादी ढाँचा एवं सेवाएँ', order: 1 },
      ],
      [
        { id: 'v_q1', sectionId: 'v_s1', order: 0, type: 'short_text', variableName: 'village_name', label: 'Village Name', labelHi: 'गाँव का नाम', required: true },
        { id: 'v_q2', sectionId: 'v_s1', order: 1, type: 'integer', variableName: 'total_households', label: 'Total Households', labelHi: 'कुल परिवार', required: true, min: 1, max: 50000 },
        { id: 'v_q3', sectionId: 'v_s1', order: 2, type: 'integer', variableName: 'total_population', label: 'Total Population', labelHi: 'कुल जनसंख्या', required: true, min: 1, max: 500000 },
        { id: 'v_q4', sectionId: 'v_s1', order: 3, type: 'decimal', variableName: 'geographical_area_ha', label: 'Geographical Area (ha)', labelHi: 'भौगोलिक क्षेत्रफल (हेक्टेयर)', required: false, unit: 'ha' },
        { id: 'v_q5', sectionId: 'v_s2', order: 0, type: 'decimal', variableName: 'distance_to_market_km', label: 'Distance to Nearest Market', labelHi: 'निकटतम बाज़ार की दूरी', required: false, unit: 'km' },
        { id: 'v_q6', sectionId: 'v_s2', order: 1, type: 'decimal', variableName: 'distance_to_phc_km', label: 'Distance to Primary Health Centre', labelHi: 'प्राथमिक स्वास्थ्य केंद्र की दूरी', required: false, unit: 'km' },
        {
          id: 'v_q7', sectionId: 'v_s2', order: 2, type: 'multiple_choice', variableName: 'facilities_available', label: 'Facilities Available in Village', labelHi: 'गाँव में उपलब्ध सुविधाएँ', required: false,
          options: [
            { code: 'primary_school', label: 'Primary School', labelHi: 'प्राथमिक विद्यालय' },
            { code: 'high_school', label: 'High School', labelHi: 'उच्च विद्यालय' },
            { code: 'anganwadi', label: 'Anganwadi', labelHi: 'आंगनवाड़ी' },
            { code: 'bank', label: 'Bank / CSP', labelHi: 'बैंक' },
            { code: 'dairy_coop', label: 'Dairy Cooperative', labelHi: 'दुग्ध सहकारी समिति' },
            { code: 'all_weather_road', label: 'All-Weather Road', labelHi: 'पक्की सड़क' },
          ],
        },
        { id: 'v_q8', sectionId: 'v_s2', order: 3, type: 'gps', variableName: 'village_center_gps', label: 'Village Center GPS', labelHi: 'गाँव केंद्र जीपीएस', required: false },
      ]
    ),

    // 3. Population Survey
    makeTemplate(
      'population', 'Population Survey', 'जनसंख्या सर्वेक्षण', 'Population Geography',
      'Demographic structure, fertility, literacy, migration, and age-sex distribution.',
      [{ id: 'p_s1', title: 'Demographic & Migration Profile', titleHi: 'जनसांख्यिकी एवं प्रवासन', order: 0 }],
      [
        { id: 'p_q1', sectionId: 'p_s1', order: 0, type: 'integer', variableName: 'age', label: 'Age', labelHi: 'आयु', required: true, min: 0, max: 120, unit: 'years' },
        { id: 'p_q2', sectionId: 'p_s1', order: 1, type: 'single_choice', variableName: 'sex', label: 'Sex', labelHi: 'लिंग', required: true, options: [{ code: 'Male', label: 'Male', labelHi: 'पुरुष' }, { code: 'Female', label: 'Female', labelHi: 'महिला' }, { code: 'Other', label: 'Other', labelHi: 'अन्य' }] },
        { id: 'p_q3', sectionId: 'p_s1', order: 2, type: 'yes_no', variableName: 'literate', label: 'Is Respondent Literate?', labelHi: 'क्या उत्तरदाता साक्षर है?', required: true, options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }] },
        { id: 'p_q4', sectionId: 'p_s1', order: 3, type: 'yes_no', variableName: 'migrated', label: 'Any household member migrated?', labelHi: 'क्या परिवार का कोई सदस्य प्रवासित है?', required: false, options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }] },
        { id: 'p_q5', sectionId: 'p_s1', order: 4, type: 'short_text', variableName: 'migration_destination', label: 'Migration Destination', labelHi: 'प्रवासन स्थल', required: false, condition: { logic: 'AND', rules: [{ sourceVariable: 'migrated', operator: 'equals', value: 'Yes' }] } },
        { id: 'p_q6', sectionId: 'p_s1', order: 5, type: 'household_members', variableName: 'individual_members', label: 'Individual Member Roster', labelHi: 'व्यक्तिगत सदस्य सूची', required: false, repeatGroupKey: 'Household_Members', repeatFields: DEFAULT_MEMBER_FIELDS },
      ]
    ),

    // 4. Agricultural Survey
    makeTemplate(
      'agricultural', 'Agricultural Survey', 'कृषि सर्वेक्षण', 'Agricultural Geography',
      'Cropping pattern, landholding, irrigation source, fertilizer/pesticide use, yield, and market access.',
      [{ id: 'a_s1', title: 'Farm & Cropping Details', titleHi: 'खेत एवं फसल विवरण', order: 0 }],
      [
        { id: 'a_q1', sectionId: 'a_s1', order: 0, type: 'decimal', variableName: 'total_land_ha', label: 'Total Landholding', labelHi: 'कुल जोत', required: true, min: 0, max: 1000, unit: 'ha' },
        { id: 'a_q2', sectionId: 'a_s1', order: 1, type: 'single_choice', variableName: 'irrigation_source', label: 'Primary Irrigation Source', labelHi: 'सिंचाई का मुख्य स्रोत', required: true, options: [{ code: 'Canal', label: 'Canal', labelHi: 'नहर' }, { code: 'Tubewell', label: 'Tubewell', labelHi: 'नलकूप' }, { code: 'Rainfed', label: 'Rainfed Only', labelHi: 'वर्षा आधारित' }, { code: 'Tank', label: 'Pond / Tank', labelHi: 'तालाब' }] },
        { id: 'a_q3', sectionId: 'a_s1', order: 2, type: 'decimal', variableName: 'fertilizer_kg_per_ha', label: 'Chemical Fertilizer Usage', labelHi: 'रासायनिक उर्वरक उपयोग', required: false, unit: 'kg/ha' },
        { id: 'a_q4', sectionId: 'a_s1', order: 3, type: 'decimal', variableName: 'annual_agri_income', label: 'Annual Agricultural Income', labelHi: 'वार्षिक कृषि आय', required: false, unit: 'INR (₹)' },
        { id: 'a_q5', sectionId: 'a_s1', order: 4, type: 'agricultural_records', variableName: 'crops', label: 'Crop-wise Records', labelHi: 'फसल-वार विवरण', required: false, repeatGroupKey: 'Agricultural_Records', repeatFields: DEFAULT_AGRI_FIELDS },
      ]
    ),

    // 5. Livestock Survey
    makeTemplate(
      'livestock', 'Livestock Survey', 'पशुधन सर्वेक्षण', 'Livestock Geography',
      'Herd composition, breeds, dairy output, fodder sources, veterinary access, and livestock income.',
      [{ id: 'l_s1', title: 'Livestock & Dairy System', titleHi: 'पशुधन एवं डेयरी प्रणाली', order: 0 }],
      [
        { id: 'l_q1', sectionId: 'l_s1', order: 0, type: 'yes_no', variableName: 'owns_livestock', label: 'Owns Livestock?', labelHi: 'क्या पशुधन है?', required: true, options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }] },
        { id: 'l_q2', sectionId: 'l_s1', order: 1, type: 'livestock_records', variableName: 'livestock_rows', label: 'Livestock Records', labelHi: 'पशुधन रिकॉर्ड', required: false, repeatGroupKey: 'Livestock_Records', repeatFields: DEFAULT_LIVESTOCK_FIELDS, condition: { logic: 'AND', rules: [{ sourceVariable: 'owns_livestock', operator: 'equals', value: 'Yes' }] } },
        { id: 'l_q3', sectionId: 'l_s1', order: 2, type: 'calculated', variableName: 'computed_total_animals', label: 'Total Animals (Auto-Sum)', labelHi: 'कुल पशु (स्वतः योग)', required: false, formula: 'SUM_REPEAT(Livestock_Records, count)' },
        { id: 'l_q4', sectionId: 'l_s1', order: 3, type: 'decimal', variableName: 'distance_vet_km', label: 'Distance to Veterinary Hospital', labelHi: 'पशु चिकित्सालय की दूरी', required: false, unit: 'km' },
        { id: 'l_q5', sectionId: 'l_s1', order: 4, type: 'decimal', variableName: 'monthly_dairy_income', label: 'Monthly Dairy Income', labelHi: 'मासिक डेयरी आय', required: false, unit: 'INR (₹)' },
      ]
    ),

    // 6. Rural Development Survey
    makeTemplate(
      'rural_dev', 'Rural Development Survey', 'ग्रामीण विकास सर्वेक्षण', 'Rural Geography',
      'Access to public schemes, sanitation, electricity, SHGs, roads, and perceived development priorities.',
      [{ id: 'rd_s1', title: 'Welfare Schemes & Infrastructure', titleHi: 'कल्याण योजनाएँ एवं अवसंरचना', order: 0 }],
      [
        { id: 'rd_q1', sectionId: 'rd_s1', order: 0, type: 'multiple_choice', variableName: 'schemes_availed', label: 'Government Schemes Availed', labelHi: 'प्राप्त सरकारी योजनाएँ', required: false, options: [{ code: 'MGNREGA', label: 'MGNREGA', labelHi: 'मनरेगा' }, { code: 'PMAY', label: 'PM Awas Yojana', labelHi: 'पीएम आवास' }, { code: 'PMKISAN', label: 'PM-KISAN', labelHi: 'पीएम-किसान' }, { code: 'JJM', label: 'Jal Jeevan Mission', labelHi: 'जल जीवन मिशन' }, { code: 'UJJWALA', label: 'Ujjwala Yojana', labelHi: 'उज्ज्वला योजना' }] },
        { id: 'rd_q2', sectionId: 'rd_s1', order: 1, type: 'linear_scale', variableName: 'road_quality', label: 'Road Connectivity Rating (1–5)', labelHi: 'सड़क संपर्क रेटिंग', required: false, scaleMin: 1, scaleMax: 5, scaleMinLabel: 'Very Poor', scaleMaxLabel: 'Excellent' },
        { id: 'rd_q3', sectionId: 'rd_s1', order: 2, type: 'integer', variableName: 'electricity_hours', label: 'Daily Electricity Supply (hours)', labelHi: 'दैनिक बिजली आपूर्ति (घंटे)', required: false, min: 0, max: 24, unit: 'hrs' },
        { id: 'rd_q4', sectionId: 'rd_s1', order: 3, type: 'ranking', variableName: 'development_priority', label: 'Top Development Priorities', labelHi: 'शीर्ष विकास प्राथमिकताएँ', required: false, options: [{ code: 'roads', label: 'Roads', labelHi: 'सड़क' }, { code: 'water', label: 'Drinking Water', labelHi: 'पेयजल' }, { code: 'health', label: 'Healthcare', labelHi: 'स्वास्थ्य' }, { code: 'education', label: 'Education', labelHi: 'शिक्षा' }, { code: 'irrigation', label: 'Irrigation', labelHi: 'सिंचाई' }] },
      ]
    ),

    // 7. Socio-Economic Survey
    makeTemplate(
      'socio_econ', 'Socio-Economic Survey', 'सामाजिक-आर्थिक सर्वेक्षण', 'Socio-Economic',
      'Living standards, asset ownership, income brackets, expenditure, education, and credit access.',
      [{ id: 'se_s1', title: 'Socio-Economic Status', titleHi: 'सामाजिक-आर्थिक स्थिति', order: 0 }],
      [
        { id: 'se_q1', sectionId: 'se_s1', order: 0, type: 'decimal', variableName: 'monthly_income', label: 'Monthly Household Income', labelHi: 'मासिक पारिवारिक आय', required: true, min: 0, unit: 'INR (₹)' },
        { id: 'se_q2', sectionId: 'se_s1', order: 1, type: 'decimal', variableName: 'monthly_expenditure', label: 'Monthly Expenditure', labelHi: 'मासिक व्यय', required: false, min: 0, unit: 'INR (₹)' },
        { id: 'se_q3', sectionId: 'se_s1', order: 2, type: 'calculated', variableName: 'monthly_savings', label: 'Net Monthly Savings (Calculated)', labelHi: 'शुद्ध मासिक बचत', required: false, formula: '{monthly_income} - {monthly_expenditure}', unit: 'INR (₹)' },
        { id: 'se_q4', sectionId: 'se_s1', order: 3, type: 'multiple_choice', variableName: 'assets', label: 'Household Assets', labelHi: 'घरेलू संपत्तियाँ', required: false, options: [{ code: 'tv', label: 'Television' }, { code: 'bike', label: 'Two-Wheeler' }, { code: 'tractor', label: 'Tractor' }, { code: 'smartphone', label: 'Smartphone' }, { code: 'fridge', label: 'Refrigerator' }] },
        { id: 'se_q5', sectionId: 'se_s1', order: 4, type: 'yes_no', variableName: 'has_bank_loan', label: 'Active Institutional Loan?', labelHi: 'क्या सक्रिय बैंक ऋण है?', required: false, options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }] },
      ]
    ),

    // 8. Land Use Survey
    makeTemplate(
      'land_use', 'Land Use Survey', 'भूमि उपयोग सर्वेक्षण', 'Land & Spatial',
      'Parcel-level land use / land cover (LULC), ownership, soil type, and recent land-use conversion.',
      [{ id: 'lu_s1', title: 'Land Use Observation', titleHi: 'भूमि उपयोग अवलोकन', order: 0 }],
      [
        { id: 'lu_q1', sectionId: 'lu_s1', order: 0, type: 'gps', variableName: 'parcel_gps', label: 'Plot GPS Coordinates', labelHi: 'भूखंड जीपीएस', required: true },
        { id: 'lu_q2', sectionId: 'lu_s1', order: 1, type: 'dropdown', variableName: 'lulc_class', label: 'Current Land Use Class', labelHi: 'वर्तमान भूमि उपयोग वर्ग', required: true, options: [{ code: 'cropland', label: 'Cropland', labelHi: 'कृषि भूमि' }, { code: 'fallow', label: 'Fallow Land', labelHi: 'परती भूमि' }, { code: 'builtup', label: 'Built-up / Settlement', labelHi: 'बस्ती' }, { code: 'forest', label: 'Forest / Tree Cover', labelHi: 'वन' }, { code: 'waterbody', label: 'Water Body', labelHi: 'जल निकाय' }, { code: 'pasture', label: 'Pasture / Grazing', labelHi: 'चरागाह' }] },
        { id: 'lu_q3', sectionId: 'lu_s1', order: 2, type: 'decimal', variableName: 'parcel_area_ha', label: 'Plot Area', labelHi: 'भूखंड क्षेत्रफल', required: false, unit: 'ha' },
        { id: 'lu_q4', sectionId: 'lu_s1', order: 3, type: 'yes_no', variableName: 'changed_10yr', label: 'Changed in last 10 years?', labelHi: 'पिछले 10 वर्षों में परिवर्तन?', required: false, options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }] },
        { id: 'lu_q5', sectionId: 'lu_s1', order: 4, type: 'image', variableName: 'lulc_photo', label: 'Ground-truth Photo', labelHi: 'सत्यापन फोटो', required: false },
      ]
    ),

    // 9. Water Resource Survey
    makeTemplate(
      'water', 'Water Resource Survey', 'जल संसाधन सर्वेक्षण', 'Physical Geography',
      'Groundwater depth, water quality parameters (pH, TDS), seasonal availability, and conservation structures.',
      [{ id: 'w_s1', title: 'Water Source & Quality', titleHi: 'जल स्रोत एवं गुणवत्ता', order: 0 }],
      [
        { id: 'w_q1', sectionId: 'w_s1', order: 0, type: 'gps', variableName: 'source_gps', label: 'Source GPS Location', labelHi: 'स्रोत जीपीएस', required: true },
        { id: 'w_q2', sectionId: 'w_s1', order: 1, type: 'decimal', variableName: 'water_table_depth_m', label: 'Water Table Depth', labelHi: 'भूजल स्तर गहराई', required: false, min: 0, max: 500, unit: 'm' },
        { id: 'w_q3', sectionId: 'w_s1', order: 2, type: 'decimal', variableName: 'ph_value', label: 'Water pH', labelHi: 'जल pH', required: false, min: 0, max: 14, decimalPrecision: 2 },
        { id: 'w_q4', sectionId: 'w_s1', order: 3, type: 'decimal', variableName: 'tds_ppm', label: 'TDS (mg/L)', labelHi: 'टीडीएस (ppm)', required: false, min: 0, max: 10000, unit: 'ppm' },
        { id: 'w_q5', sectionId: 'w_s1', order: 4, type: 'multiple_observations', variableName: 'seasonal_readings', label: 'Seasonal Observation Records', labelHi: 'मौसमी अवलोकन', required: false, repeatGroupKey: 'Water_Observations', repeatFields: DEFAULT_OBS_FIELDS },
      ]
    ),

    // 10. Physical Geography Survey
    makeTemplate(
      'physical', 'Physical Geography Survey', 'भौतिक भूगोल सर्वेक्षण', 'Physical Geography',
      'Geomorphology, elevation, slope, soil texture, drainage observations, and transect notes.',
      [{ id: 'ph_s1', title: 'Terrain & Site Observation', titleHi: 'स्थलाकृति एवं स्थल अवलोकन', order: 0 }],
      [
        { id: 'ph_q1', sectionId: 'ph_s1', order: 0, type: 'gps', variableName: 'site_gps', label: 'Observation Point GPS', labelHi: 'अवलोकन बिंदु जीपीएस', required: true },
        { id: 'ph_q2', sectionId: 'ph_s1', order: 1, type: 'decimal', variableName: 'elevation_m', label: 'Elevation (MSL)', labelHi: 'ऊँचाई (मीटर)', required: false, unit: 'm' },
        { id: 'ph_q3', sectionId: 'ph_s1', order: 2, type: 'decimal', variableName: 'slope_deg', label: 'Slope Angle', labelHi: 'ढाल कोण', required: false, min: 0, max: 90, unit: '°' },
        { id: 'ph_q4', sectionId: 'ph_s1', order: 3, type: 'dropdown', variableName: 'soil_texture', label: 'Soil Texture', labelHi: 'मृदा बनावट', required: false, options: [{ code: 'alluvial', label: 'Alluvial / Loamy', labelHi: 'जलोढ़ / दोमट' }, { code: 'clay', label: 'Clayey', labelHi: 'चिकनी' }, { code: 'sandy', label: 'Sandy', labelHi: 'बलुई' }, { code: 'black', label: 'Black / Regur', labelHi: 'काली मिट्टी' }, { code: 'red', label: 'Red / Laterite', labelHi: 'लाल मिट्टी' }] },
        { id: 'ph_q5', sectionId: 'ph_s1', order: 4, type: 'multiple_observations', variableName: 'field_observations', label: 'Transect Measurements', labelHi: 'मापन अभिलेख', required: false, repeatGroupKey: 'Site_Observations', repeatFields: DEFAULT_OBS_FIELDS },
      ]
    ),

    // 11. Environmental Survey
    makeTemplate(
      'environment', 'Environmental Survey', 'पर्यावरण सर्वेक्षण', 'Environment',
      'Waste disposal, pollution perception, biodiversity sightings, energy sources, and environmental risk.',
      [{ id: 'env_s1', title: 'Environmental Conditions', titleHi: 'पर्यावरणीय स्थितियाँ', order: 0 }],
      [
        { id: 'env_q1', sectionId: 'env_s1', order: 0, type: 'single_choice', variableName: 'cooking_fuel', label: 'Primary Cooking Fuel', labelHi: 'मुख्य खाना पकाने का ईंधन', required: true, options: [{ code: 'LPG', label: 'LPG Gas' }, { code: 'Firewood', label: 'Firewood', labelHi: 'लकड़ी' }, { code: 'Dung', label: 'Cow Dung Cake', labelHi: 'उपला' }, { code: 'Biogas', label: 'Biogas' }, { code: 'Electric', label: 'Electric / Induction' }] },
        { id: 'env_q2', sectionId: 'env_s1', order: 1, type: 'rating_scale', variableName: 'air_quality_rating', label: 'Perceived Air Quality (1–5)', labelHi: 'वायु गुणवत्ता रेटिंग', required: false, scaleMin: 1, scaleMax: 5 },
        { id: 'env_q3', sectionId: 'env_s1', order: 2, type: 'matrix', variableName: 'environmental_concerns', label: 'Severity of Local Issues', labelHi: 'स्थानीय पर्यावरणीय समस्याएँ', required: false, matrixRows: [{ code: 'flood', label: 'Flooding' }, { code: 'drought', label: 'Drought' }, { code: 'waste', label: 'Solid Waste' }, { code: 'erosion', label: 'Soil Erosion' }], matrixCols: [{ code: 'none', label: 'None' }, { code: 'low', label: 'Low' }, { code: 'moderate', label: 'Moderate' }, { code: 'high', label: 'High' }] },
      ]
    ),

    // 12. Climate & Agriculture Survey
    makeTemplate(
      'climate_agri', 'Climate and Agriculture Survey', 'जलवायु एवं कृषि सर्वेक्षण', 'Climate & Agriculture',
      'Perceived rainfall & temperature shifts, crop loss events, climate adaptation measures, and crop insurance.',
      [{ id: 'ca_s1', title: 'Climate Perception & Adaptation', titleHi: 'जलवायु धारणा एवं अनुकूलन', order: 0 }],
      [
        { id: 'ca_q1', sectionId: 'ca_s1', order: 0, type: 'single_choice', variableName: 'rainfall_trend', label: 'Perceived Rainfall Trend (10 yrs)', labelHi: 'वर्षा प्रवृत्ति (10 वर्ष)', required: true, options: [{ code: 'Increased', label: 'Increased', labelHi: 'बढ़ी है' }, { code: 'Decreased', label: 'Decreased', labelHi: 'घटी है' }, { code: 'Erratic', label: 'More Erratic', labelHi: 'अनियमित' }, { code: 'No_Change', label: 'No Change', labelHi: 'कोई बदलाव नहीं' }] },
        { id: 'ca_q2', sectionId: 'ca_s1', order: 1, type: 'yes_no', variableName: 'crop_loss_5yr', label: 'Faced climate-related crop loss in last 5 yrs?', labelHi: 'पिछले 5 वर्षों में जलवायु से फसल नुकसान?', required: true, options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }] },
        { id: 'ca_q3', sectionId: 'ca_s1', order: 2, type: 'decimal', variableName: 'estimated_loss_inr', label: 'Estimated Crop Loss Value', labelHi: 'अनुमानित फसल नुकसान', required: false, unit: 'INR (₹)', condition: { logic: 'AND', rules: [{ sourceVariable: 'crop_loss_5yr', operator: 'equals', value: 'Yes' }] } },
        { id: 'ca_q4', sectionId: 'ca_s1', order: 3, type: 'multiple_choice', variableName: 'adaptation_measures', label: 'Adaptation Practices Adopted', labelHi: 'अपनाए गए अनुकूलन उपाय', required: false, options: [{ code: 'drought_seed', label: 'Drought-tolerant Seeds' }, { code: 'drip', label: 'Drip / Sprinkler' }, { code: 'crop_div', label: 'Crop Diversification' }, { code: 'insurance', label: 'Crop Insurance (PMFBY)' }, { code: 'shifted_date', label: 'Shifted Sowing Dates' }] },
        { id: 'ca_q5', sectionId: 'ca_s1', order: 4, type: 'yes_no', variableName: 'has_insurance', label: 'Enrolled in Crop Insurance?', labelHi: 'क्या फसल बीमा कराया है?', required: false, options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }] },
      ]
    ),

    // 13. Exact User Questionnaire (newrrr.pdf): Sitapur Dairy Farming & Rural Women Empowerment
    buildSitapurDairyWomenTemplate(),
  ];
}
