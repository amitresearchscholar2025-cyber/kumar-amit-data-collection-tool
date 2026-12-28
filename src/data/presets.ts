import type { GeoLevelDef, QuestionType } from '../types';

export const HIERARCHY_PRESETS: Record<string, { name: string; description: string; levels: GeoLevelDef[] }> = {
  indian_admin: {
    name: 'Indian Administrative (Default)',
    description: 'Country → State → District → Tehsil → Block → Gram Panchayat → Village → Household → Respondent',
    levels: [
      { id: 'country', name: 'Country', nameHi: 'देश', order: 0, codePrefix: 'IN' },
      { id: 'state', name: 'State', nameHi: 'राज्य', order: 1, codePrefix: 'ST' },
      { id: 'district', name: 'District', nameHi: 'जिला', order: 2, codePrefix: 'DT' },
      { id: 'tehsil', name: 'Tehsil', nameHi: 'तहसील', order: 3, codePrefix: 'TH' },
      { id: 'block', name: 'Development Block', nameHi: 'विकास खंड', order: 4, codePrefix: 'BL' },
      { id: 'gp', name: 'Gram Panchayat', nameHi: 'ग्राम पंचायत', order: 5, codePrefix: 'GP' },
      { id: 'village', name: 'Village', nameHi: 'ग्राम', order: 6, codePrefix: 'VL', isPrimaryUnit: true },
      { id: 'household', name: 'Household', nameHi: 'परिवार', order: 7, codePrefix: 'HH' },
      { id: 'respondent', name: 'Respondent', nameHi: 'उत्तरदाता', order: 8, codePrefix: 'RP' },
    ],
  },
  agricultural: {
    name: 'Agricultural Geography',
    description: 'District → Block → Village → Farm → Farmer',
    levels: [
      { id: 'district', name: 'District', nameHi: 'जिला', order: 0, codePrefix: 'DT' },
      { id: 'block', name: 'Development Block', nameHi: 'विकास खंड', order: 1, codePrefix: 'BL' },
      { id: 'village', name: 'Village', nameHi: 'ग्राम', order: 2, codePrefix: 'VL', isPrimaryUnit: true },
      { id: 'farm', name: 'Farm', nameHi: 'खेत', order: 3, codePrefix: 'FM' },
      { id: 'farmer', name: 'Farmer', nameHi: 'किसान', order: 4, codePrefix: 'FR' },
    ],
  },
  population: {
    name: 'Population Geography',
    description: 'District → Block → Village → Household → Individual',
    levels: [
      { id: 'district', name: 'District', nameHi: 'जिला', order: 0, codePrefix: 'DT' },
      { id: 'block', name: 'Development Block', nameHi: 'विकास खंड', order: 1, codePrefix: 'BL' },
      { id: 'village', name: 'Village', nameHi: 'ग्राम', order: 2, codePrefix: 'VL', isPrimaryUnit: true },
      { id: 'household', name: 'Household', nameHi: 'परिवार', order: 3, codePrefix: 'HH' },
      { id: 'individual', name: 'Individual', nameHi: 'व्यक्ति', order: 4, codePrefix: 'IN' },
    ],
  },
  livestock: {
    name: 'Livestock Geography',
    description: 'District → Block → Village → Household → Livestock Category',
    levels: [
      { id: 'district', name: 'District', nameHi: 'जिला', order: 0, codePrefix: 'DT' },
      { id: 'block', name: 'Development Block', nameHi: 'विकास खंड', order: 1, codePrefix: 'BL' },
      { id: 'village', name: 'Village', nameHi: 'ग्राम', order: 2, codePrefix: 'VL', isPrimaryUnit: true },
      { id: 'household', name: 'Household', nameHi: 'परिवार', order: 3, codePrefix: 'HH' },
      { id: 'livestock_cat', name: 'Livestock Category', nameHi: 'पशुधन श्रेणी', order: 4, codePrefix: 'LC' },
    ],
  },
  physical: {
    name: 'Physical Geography / Watershed',
    description: 'District → Watershed → Sampling Site → Observation Point',
    levels: [
      { id: 'district', name: 'District', nameHi: 'जिला', order: 0, codePrefix: 'DT' },
      { id: 'watershed', name: 'Watershed', nameHi: 'जलग्रहण क्षेत्र', order: 1, codePrefix: 'WS' },
      { id: 'sampling_site', name: 'Sampling Site', nameHi: 'नमूना स्थल', order: 2, codePrefix: 'SS', isPrimaryUnit: true },
      { id: 'obs_point', name: 'Observation Point', nameHi: 'अवलोकन बिंदु', order: 3, codePrefix: 'OP' },
    ],
  },
};

export const QUESTION_TYPE_CATALOG: Array<{
  type: QuestionType;
  label: string;
  labelHi: string;
  group: 'Text & Numbers' | 'Choice & Scale' | 'Field & Media' | 'Structure & Logic' | 'Repeating Records';
  description: string;
}> = [
  { type: 'short_text', label: 'Short Text', labelHi: 'संक्षिप्त पाठ', group: 'Text & Numbers', description: 'Single-line text response' },
  { type: 'long_text', label: 'Long Text', labelHi: 'विस्तृत पाठ', group: 'Text & Numbers', description: 'Multi-line narrative or notes' },
  { type: 'integer', label: 'Integer', labelHi: 'पूर्णांक संख्या', group: 'Text & Numbers', description: 'Whole numbers (e.g., age, count)' },
  { type: 'decimal', label: 'Decimal', labelHi: 'दशमलव संख्या', group: 'Text & Numbers', description: 'Continuous measurement with units' },
  { type: 'date', label: 'Date', labelHi: 'तिथि', group: 'Text & Numbers', description: 'Calendar date picker' },
  { type: 'time', label: 'Time', labelHi: 'समय', group: 'Text & Numbers', description: '24h / local time picker' },
  { type: 'datetime', label: 'Date & Time', labelHi: 'तिथि एवं समय', group: 'Text & Numbers', description: 'Combined timestamp picker' },
  { type: 'percentage', label: 'Percentage', labelHi: 'प्रतिशत (%)', group: 'Text & Numbers', description: '0–100% numeric share input' },
  { type: 'currency', label: 'Currency', labelHi: 'मुद्रा (₹)', group: 'Text & Numbers', description: 'Monetary amount (INR / custom unit)' },
  { type: 'single_choice', label: 'Single Choice', labelHi: 'एकल विकल्प', group: 'Choice & Scale', description: 'Radio buttons — one option' },
  { type: 'multiple_choice', label: 'Multiple Choice', labelHi: 'बहु विकल्प', group: 'Choice & Scale', description: 'Checkboxes — select multiple' },
  { type: 'dropdown', label: 'Dropdown', labelHi: 'ड्रॉपडाउन सूची', group: 'Choice & Scale', description: 'Compact list, supports cascading' },
  { type: 'yes_no', label: 'Yes / No', labelHi: 'हाँ / नहीं', group: 'Choice & Scale', description: 'Binary toggle for skip logic' },
  { type: 'rating_scale', label: 'Rating Scale', labelHi: 'रेटिंग स्केल', group: 'Choice & Scale', description: '1–5 star/point satisfaction rating' },
  { type: 'linear_scale', label: 'Linear Scale', labelHi: 'रेखीय स्केल', group: 'Choice & Scale', description: 'Custom Likert / ordinal scale' },
  { type: 'matrix', label: 'Matrix Question', labelHi: 'मैट्रिक्स प्रश्न', group: 'Choice & Scale', description: 'Grid of rows × columns' },
  { type: 'ranking', label: 'Ranking Question', labelHi: 'रैंकिंग प्रश्न', group: 'Choice & Scale', description: 'Order items by priority' },
  { type: 'gps', label: 'GPS Location', labelHi: 'जीपीएस स्थान', group: 'Field & Media', description: 'Capture latitude, longitude & accuracy' },
  { type: 'image', label: 'Image Upload', labelHi: 'फोटो अपलोड', group: 'Field & Media', description: 'Photo stored offline in IndexedDB' },
  { type: 'document', label: 'Document Upload', labelHi: 'दस्तावेज़ अपलोड', group: 'Field & Media', description: 'Attach PDF/doc/image locally' },
  { type: 'signature', label: 'Signature', labelHi: 'हस्ताक्षर', group: 'Field & Media', description: 'Touch/mouse respondent consent signature' },
  { type: 'calculated', label: 'Calculated Field', labelHi: 'गणित क्षेत्र', group: 'Structure & Logic', description: 'Auto-compute formula from answers' },
  { type: 'section_heading', label: 'Section Heading', labelHi: 'अनुभाग शीर्षक', group: 'Structure & Logic', description: 'Visual divider inside a section' },
  { type: 'info_text', label: 'Information Text', labelHi: 'सूचना निर्देश', group: 'Structure & Logic', description: 'Read-only note for investigators' },
  { type: 'repeating_group', label: 'Repeating Group', labelHi: 'दोहराया समूह', group: 'Repeating Records', description: 'Custom linked multi-row sub-table' },
  { type: 'household_members', label: 'Household Member Records', labelHi: 'परिवार के सदस्य', group: 'Repeating Records', description: 'One-to-many family roster sheet' },
  { type: 'livestock_records', label: 'Livestock Records', labelHi: 'पशुधन विवरण', group: 'Repeating Records', description: 'Species, breed, count & purpose' },
  { type: 'agricultural_records', label: 'Agricultural Records', labelHi: 'कृषि विवरण', group: 'Repeating Records', description: 'Crop, season, area, yield & income' },
  { type: 'multiple_observations', label: 'Multiple Observation Records', labelHi: 'बहु अवलोकन', group: 'Repeating Records', description: 'Repeated spatial/field measurements' },
];

export const SAMPLING_TECHNIQUE_LABELS: Record<string, { label: string; labelHi: string; desc: string }> = {
  simple_random: { label: 'Simple Random Sampling', labelHi: 'सरल यादृच्छिक प्रतिचयन', desc: 'Equal probability selection from frame' },
  systematic: { label: 'Systematic Sampling', labelHi: 'व्यवस्थित प्रतिचयन', desc: 'Every k-th unit after random start' },
  stratified: { label: 'Stratified Sampling', labelHi: 'स्तरीकृत प्रतिचयन', desc: 'Subgroups (blocks/strata) sampled separately' },
  cluster: { label: 'Cluster Sampling', labelHi: 'गुच्छ प्रतिचयन', desc: 'Intact geographical clusters sampled' },
  multistage: { label: 'Multistage Sampling', labelHi: 'बहुस्तरीय प्रतिचयन', desc: 'Hierarchical stages (Block → Village → HH)' },
  purposive: { label: 'Purposive Sampling', labelHi: 'उद्देश्यपूर्ण प्रतिचयन', desc: 'Non-probability targeted selection' },
  convenience: { label: 'Convenience Sampling', labelHi: 'सुविधाजनक प्रतिचयन', desc: 'Accessible units sampled' },
  custom: { label: 'Custom Sampling Design', labelHi: 'कस्टम प्रतिचयन', desc: 'Researcher-defined allocation rules' },
};

export const INDIAN_UNITS = {
  area: ['Hectare (ha)', 'Acre', 'Bigha', 'Sq. km', 'Sq. m'],
  weight: ['kg', 'Quintal', 'Tonne', 'Gram'],
  distance: ['m', 'km', 'cm', 'mm'],
  currency: ['INR (₹)', 'USD ($)'],
};
