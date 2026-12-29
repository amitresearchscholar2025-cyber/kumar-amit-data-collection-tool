import type { FormSection, QuestionDef, QuestionOption, QuestionType } from '../types';
import { generateId } from './security';
import { slugifyVariableName } from './logic';
import { DEFAULT_REPEAT_FIELDS_MAP } from '../data/templates';

export interface GeneratePromptOptions {
  /** Only add standard Respondent Name/Age/Gender/GPS/Consent if explicitly requested. Default: false! */
  includeStandardMeta?: boolean;
  /** Optional free Gemini API key provided by the user (never required, never stored on server). */
  geminiApiKey?: string;
}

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
  modeUsed: 'prompt_parser' | 'gemini_ai' | 'ai_provider' | 'ai_bridge';
  providerLabel?: string;
}

const opts = (arr: Array<[string, string, string?]>): QuestionOption[] =>
  arr.map(([code, label, labelHi]) => ({ code, label, labelHi }));

function isHindiText(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function cleanStudyArea(raw: string): string {
  return raw
    .replace(/^(?:मुझे|हमें|मेरे|हमारे|मैं|हम|एक|इस|कृपया|में|के|लिए|का|की|से|in|of|for|at|from|the|a|an)\s+/gi, '')
    .trim();
}

function extractStudyArea(prompt: string): string {
  // Hindi: "<place> जिले/जिला/तहसील/ब्लॉक/गाँव/शहर"
  const hiMatch = prompt.match(/([^\s,।;:]+(?:\s+[^\s,।;:]+)?)\s+(?:जिले|जिला|तहसील|ब्लॉक|विकास\s*खंड|गाँव|ग्राम|शहर|नगर|क्षेत्र)/);
  if (hiMatch?.[1]) {
    const c = cleanStudyArea(hiMatch[1]);
    if (c && c.length >= 2) return c;
  }
  // English / Hinglish: "in <Place> district/block/village/city"
  const enMatch = prompt.match(/\bin\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)(?:\s+(?:district|block|village|city|town|region|area|state|tehsil))?/);
  if (enMatch?.[1]) return enMatch[1].trim();
  const hglMatch = prompt.match(/([a-zA-Z]+)\s+(?:jile|jila|district|block|gaon|village|shahar|city)\b/i);
  if (hglMatch?.[1]) {
    const c = cleanStudyArea(hglMatch[1]);
    if (c && c.length >= 2) return c.charAt(0).toUpperCase() + c.slice(1);
  }
  return '';
}

function extractRequestedCount(prompt: string): number | null {
  const m = prompt.match(/\b(\d{1,2})\s*(?:questions?|qs?|items?|sawal|sawaal|prashn|प्रश्न|सवाल)\b/i);
  if (m?.[1]) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 40) return n;
  }
  return null;
}

/**
 * Strip boilerplate instruction phrasing so we isolate the EXACT topics / items the user requested.
 */
function extractTopicPhraseBody(prompt: string): { titleHint: string; body: string } {
  const clean = prompt.trim().replace(/\s+/g, ' ');

  // If prompt explicitly says "इसमें / जिसमें / covering / including / with / about / sawal:"
  const bodyMatch = clean.match(
    /(?:(?<=^|\s)(?:इसमें|इनमें|जिसमें|जिनमें|शामिल\s*हों|शामिल\s*करें|ismein|isme|inme|jismein|jisme|jinme|covering|including|containing|includes?|about|regarding|fields?\s*[:\-–]|questions?(?:\s+(?:on|about|like))?|sawal|sawaal|prashn|प्रश्न|सवाल)(?=\s|[:\-–]|$))\s*[:\-–]?\s*(.+)$/i
  );

  if (bodyMatch?.[1] && bodyMatch[1].trim().length >= 3) {
    const idx = clean.indexOf(bodyMatch[0]);
    const head = idx > 3 ? clean.slice(0, idx).trim() : '';
    const cleanedBody = bodyMatch[1]
      .replace(/\s*(?:से\s*संबंधित\s*प्रश्न\s*शामिल\s*हों|से\s*संबंधित\s*प्रश्न|संबंधित\s*प्रश्न|शामिल\s*हों|शामिल\s*करें|के\s*प्रश्न|के\s*सवाल|के\s*लिए\s*बनाएं|का\s*सर्वे\s*बनाना\s*है|बनाना\s*है|बनाएं|बनाओ|तैयार\s*करें|तैयार\s*करो|chahiye|banao|banaye|banana\s*hai|shamil\s*ho|shamil\s*hon|etc\.?)[।.\s]*$/gi, '')
      .replace(/[।.]+$/g, '')
      .trim();
    const cleanedHead = head
      .replace(/^(?:मुझे|हमें|मैं|हम|कृपया|create|build|make|generate|design|prepare|mujh[ey]|hamein)\s+(?:a|an|the|ek|एक)?\s*/gi, '')
      .replace(/^(?:sirf|only|just)\s+\d*\s*/gi, '')
      .replace(/(?:के\s*अध्ययन\s*के\s*लिए|के\s*लिए|के\s*ऊपर|के\s*बारे\s*में|के\s*संदर्भ\s*में|प्रश्नावली|सर्वेक्षण|सर्वे|वैज्ञानिक|शोध|तैयार\s*करनी\s*है|तैयार\s*करो|बनाना\s*है|बनाएं|बनाओ|चाहिए|\b(?:survey|questionnaire|form|research|field|study|adhydyan|sawal|sawaal|prashn|banana\s*hai|banao|tayar\s*karni\s*hai|tayar\s*karo|chahiye|for|on|about|of|in\s+my)\b)/gi, ' ')
      .replace(/(?:^|\s)(?:एक|पर|की|का|के)(?=\s|$|[।.,:;\-–])/g, ' ')
      .replace(/^\d+$/, '')
      .replace(/[।.,:;\-–]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { titleHint: cleanedHead, body: cleanedBody };
  }

  // Otherwise strip generic leading/trailing verbs
  const stripped = clean
    .replace(/^(?:मुझे|हमें|कृपया|create|build|make|generate|design|prepare|mujh[ey]|hamein)\s+(?:a|an|the|ek|एक)?\s*/gi, '')
    .replace(/^(?:sirf|only|just)\s+(?:\d+\s*(?:questions?|sawal|sawaal|prashn|प्रश्न|सवाल)\s*)?(?:ka|ke|ki|of|on|about|for|par)?\s*/gi, '')
    .replace(/\b(?:questionnaire|survey|form)\b|(?:प्रश्नावली|सर्वेक्षण|सर्वे)/gi, ' ')
    .replace(/\b(?:banao|banaye|banana\s*hai|tayar\s*karni\s*hai|tayar\s*karo|chahiye|please|shamil\s*hon?|se\s*sambandhit)\b/gi, ' ')
    .replace(/(?:से\s*संबंधित|शामिल\s*हों|तैयार\s*करनी\s*है|बनाओ|बनाएं|चाहिए|के\s*लिए)[।.\s]*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { titleHint: stripped.slice(0, 70), body: stripped };
}

/**
 * Splits user's prompt into individual exact requested items/questions.
 */
function splitPromptIntoItems(prompt: string): { items: string[]; titleHint: string; explicitList: boolean } {
  const lines = prompt
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Case 1: Multi-line prompt with numbered / bulleted / question lines
  const numberedLines = lines.filter((l) => /^(?:Q\.?\s*|प्र\.?\s*)?\d+[.):\-]\s+|^[\-•*☐]\s+|\?$/.test(l));
  if (lines.length >= 2 && numberedLines.length >= 2) {
    let titleHint = '';
    const firstIsHeader = !/^(?:Q\.?\s*|प्र\.?\s*)?\d+[.):\-]\s+|^[\-•*☐]\s+|\?$/.test(lines[0]);
    const itemLines = firstIsHeader ? lines.slice(1) : lines;
    if (firstIsHeader) titleHint = lines[0];
    return {
      items: itemLines
        .map((l) => l.replace(/^(?:Q\.?\s*|प्र\.?\s*)?\d+[.):\-]\s+|^[\-•*☐]\s+/, '').trim())
        .filter((l) => l.length >= 2),
      titleHint,
      explicitList: true,
    };
  }

  // Case 2: Narrative or comma/and/aur/एवं/और separated prompt
  const { titleHint, body } = extractTopicPhraseBody(prompt);
  // Protect parentheses containing "/" or "," while splitting
  const protectedBody = body.replace(/\([^)]*\)/g, (m) => m.replace(/[,;]/g, '§§'));
  const rawParts = protectedBody
    .split(/\s*(?:,|;|।|\|)\s*|\s+(?:and|aur|तथा|एवं|और|व)\s+/i)
    .map((p) => p.replace(/§§/g, ',').trim())
    .map((p) =>
      p
        .replace(/\s*(?:से\s*संबंधित\s*प्रश्न.*|के\s*प्रश्न.*|प्रश्न\s*शामिल.*|शामिल\s*हों.*|shamil\s*ho.*|ke\s*sawal.*|\s+banao.*|\s+chahiye.*|\.+|।+)$/gi, '')
        .trim()
    )
    .map((p) => p.replace(/^(?:and|aur|तथा|एवं|और|जैसे|such\s*as|like|including|with|about|on|for|jisme|जिसमें|इसमें|कि|की|का|के)\s+/i, '').trim())
    .filter((p) => p.length >= 2 && !/^(?:etc|आदि|वगैरह|अन्य\s*संबंधित)$/i.test(p));

  return {
    items: Array.from(new Set(rawParts)),
    titleHint,
    explicitList: false,
  };
}

function makeVarName(item: string, idx: number, used: Set<string>): string {
  const asciiBase = slugifyVariableName(item);
  // If Devanagari-only so slugify gives fallback 'var_field', assign semantic English code when possible
  const semanticMap: Array<[RegExp, string]> = [
    [/सामाजिक[\s\-]*आर्थिक|socio[\s\-]*economic/i, 'socio_economic_status'],
    [/आजीविका|रोजगार|व्यवसाय|livelihood|occupation|job|business/i, 'livelihood'],
    [/नाम|name/i, 'name'],
    [/उम्र|आयु|\bage\b|\bumar\b/i, 'age'],
    [/लिंग|gender|sex/i, 'gender'],
    [/गाँव|गांव|ग्राम(?![ी])|village|gaon/i, 'village'],
    [/ब्लॉक|block|विकास\s*खंड/i, 'block'],
    [/जिला|जिले|district|jila/i, 'district'],
    [/परिवार|सदस्य|family|household|parivar/i, 'household_size'],
    [/शिक्षा|पढ़ाई|education|school|विद्यालय/i, 'education'],
    [/आय|कमाई|income|salary|vetan|aay/i, 'income'],
    [/खर्च|व्यय|cost|expense|kharch/i, 'expenditure'],
    [/गाय|cow|gaay/i, 'cow_count'],
    [/भैंस|buffalo|bhains/i, 'buffalo_count'],
    [/बकरी|goat|bakri/i, 'goat_count'],
    [/भेड़|sheep|bhed/i, 'sheep_count'],
    [/मुर्गी|poultry|murgi/i, 'poultry_count'],
    [/दूध|दुग्ध|milk|dudh/i, 'milk_yield'],
    [/चिकित्सा|डॉक्टर|टीका|vet|vaccine|hospital|स्वास्थ्य|health|बीमारी|disease/i, 'health_service'],
    [/पशुधन|पशुपालन|पशु|livestock|animal/i, 'livestock'],
    [/फसल|crop|fasal/i, 'crop'],
    [/भूमि|जमीन|खेत|land|area|khet/i, 'land_area'],
    [/सिंचाई|irrigation|sinchai/i, 'irrigation'],
    [/योजना|scheme|yojana|सरकारी/i, 'govt_scheme'],
    [/आजीविका|रोजगार|व्यवसाय|livelihood|occupation|job|business/i, 'livelihood'],
    [/पानी|पेयजल|जल|water|pani/i, 'water_source'],
    [/बिजली|electricity|bijli|power|solar/i, 'electricity'],
    [/सड़क|road|sadak|परिवहन|traffic|transport|vehicle|वाहन/i, 'transport_traffic'],
    [/शोर|ध्वनि|noise|प्रदूषण|pollution/i, 'pollution_level'],
    [/मास्क|mask/i, 'mask_usage'],
    [/शौचालय|toilet|sanitation/i, 'toilet_facility'],
    [/इंटरनेट|internet|मोबाइल|mobile|digital|phone|बैंक|bank|upi/i, 'digital_access'],
    [/वर्षा|बारिश|rainfall|climate|जलवायु|तापमान|temperature/i, 'climate'],
    [/सुझाव|suggestion|समस्या|problem|challenge|टिप्पणी|remark/i, 'remarks'],
    [/दूरी|distance|duri/i, 'distance_km'],
    [/प्रतिशत|percent|%/i, 'percentage'],
    [/तारीख|तिथि|date|tarikh/i, 'date'],
    [/समय|time|samay/i, 'time'],
    [/जीपीएस|gps|location|स्थान/i, 'gps_location'],
    [/फोटो|photo|image|तस्वीर/i, 'photo'],
    [/हस्ताक्षर|signature|sign/i, 'signature'],
    [/संतुष्टि|satisfaction|rating|गुणवत्ता|quality/i, 'rating'],
    [/छात्र|student|विद्यार्थी/i, 'students'],
    [/शिक्षक|teacher|अध्यापक/i, 'teachers'],
    [/पर्यटक|पर्यटन|tourist|tourism/i, 'tourism'],
    [/प्रवास|migration|पलायन/i, 'migration'],
    [/कचरा|waste|garbage|सफाई/i, 'waste_management'],
    [/महिला|women|स्त्री/i, 'women_indicator'],
    [/ऋण|कर्ज|loan|credit|सब्सिडी|subsidy/i, 'credit_loan'],
    [/कीमत|मूल्य|भाव|price|rate|fee|किराया|rent/i, 'amount_inr'],
    [/भोजन|आहार|खाना|meal|food|nutrition|पोषण/i, 'food_meal'],
  ];

  let base = asciiBase;
  if (!base || base === 'var_field') {
    const hit = semanticMap.find(([re]) => re.test(item));
    base = hit ? hit[1] : `q_${idx + 1}`;
  }
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${suffix++}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Smartly crafts a single tailored question directly from one requested item/phrase —
 * preserving the user's language (Hindi / English / Hinglish) and matching the exact best field type & options!
 */
function buildQuestionFromItem(
  item: string,
  secId: string,
  order: number,
  usedVars: Set<string>,
  promptIsHindi: boolean
): QuestionDef {
  const varName = makeVarName(item, order, usedVars);
  const raw = item.trim();
  const itemIsHindi = isHindiText(raw) || promptIsHindi;

  // Check for inline explicit options: e.g. "Gender (Male/Female/Other)" or "Fuel (LPG, Wood, Solar)"
  let cleanLabel = raw;
  let explicitOptions: QuestionOption[] | undefined;
  const optParen = raw.match(/\(([^)]{2,120})\)\s*[?:.]*$/);
  if (optParen?.[1] && /[\/,]/.test(optParen[1])) {
    const parts = optParen[1].split(/[\/,]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.length <= 12) {
      explicitOptions = parts.map((p, i) => ({
        code: slugifyVariableName(p) !== 'var_field' ? slugifyVariableName(p) : `opt_${i + 1}`,
        label: p,
      }));
      cleanLabel = raw.replace(optParen[0], '').trim();
    }
  }

  const extra: Partial<QuestionDef> = {};
  let type: QuestionType = 'short_text';
  let label = cleanLabel;
  let labelHi = itemIsHindi ? cleanLabel : undefined;

  const isAlreadyQuestion = /\?$/.test(raw) || /^(क्या|कब|कहाँ|कैसे|कितना|कितने|कौन|does|do|is|are|have|has|how|what|which|when|where|why|kya|kitna|kitne|kaun)/i.test(raw);

  if (explicitOptions) {
    type = explicitOptions.length === 2 && explicitOptions.some((o) => /^(yes|हाँ|haan)$/i.test(o.label))
      ? 'yes_no'
      : /select\s*all|tick\s*all|multiple|कई|सभी|कौन[\s\-]*कौन/i.test(raw)
        ? 'multiple_choice'
        : 'single_choice';
    extra.options = explicitOptions;
    if (!isAlreadyQuestion) label = `${cleanLabel}`;
  } else if (/^(?:क्या(?=\s|$)|(?:kya|does|do|is|are|have|has)\b)/i.test(raw)) {
    type = 'yes_no';
    extra.options = opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]);
    label = raw.endsWith('?') ? raw : `${raw}?`;
  } else if (/\bgps\b|जीपीएस|latitude|longitude|अक्षांश|देशांतर|coordinates/i.test(raw)) {
    type = 'gps';
    if (!isAlreadyQuestion) label = itemIsHindi ? `${cleanLabel} का जीपीएस स्थान (GPS)` : `GPS Location of ${cleanLabel}`;
  } else if (/signature|हस्ताक्षर|consent\s*sign/i.test(raw)) {
    type = 'signature';
    if (!isAlreadyQuestion) label = itemIsHindi ? `${cleanLabel} (हस्ताक्षर)` : `${cleanLabel} (Signature)`;
  } else if (/photo|image|फोटो|तस्वीर|चित्र/i.test(raw)) {
    type = 'image';
    if (!isAlreadyQuestion) label = itemIsHindi ? `${cleanLabel} (फोटो अपलोड करें)` : `${cleanLabel} (Photo Upload)`;
  } else if (/date\s*(&|and)?\s*time|तिथि\s*(एवं|और)\s*समय/i.test(raw)) {
    type = 'datetime';
  } else if (/\bdate\b|तिथि|तारीख|tarikh|dob|जन्म\s*तिथि/i.test(raw)) {
    type = 'date';
  } else if (/\btime\b|समय|samay|duration\s*\(?(?:hr|min)/i.test(raw)) {
    type = /commute|travel|समय\s*अवधि|duration|minutes|hours|घंटे|मिनट/i.test(raw) ? 'integer' : 'time';
    if (type === 'integer') extra.unit = /hour|घंट/i.test(raw) ? 'hours' : 'minutes';
  } else if (/पशुओं\s*का\s*विवरण|पशुधन\s*विवरण|livestock\s*(?:details|table|records|roster)/i.test(raw)) {
    type = 'livestock_records';
    extra.repeatGroupKey = 'Livestock_Records';
    extra.repeatFields = DEFAULT_REPEAT_FIELDS_MAP.livestock_records;
  } else if (/परिवार\s*के\s*सदस्यों|household\s*members|family\s*roster/i.test(raw)) {
    type = 'household_members';
    extra.repeatGroupKey = 'Household_Members';
    extra.repeatFields = DEFAULT_REPEAT_FIELDS_MAP.household_members;
  } else if (/फसल\s*विवरण|crop\s*(?:details|table|records)/i.test(raw)) {
    type = 'agricultural_records';
    extra.repeatGroupKey = 'Agricultural_Records';
    extra.repeatFields = DEFAULT_REPEAT_FIELDS_MAP.agricultural_records;
  } else if (/(?:\b(?:cow|buffalo|goat|sheep|pig|poultry|ox|calf|heifer)s?\b|गाय|भैंस|बकरी|भेड़|सुअर|मुर्गी|बैल|बछड़ा)/i.test(raw) && !/breed|नस्ल|milk|दूध|दुग्ध|income|आय/i.test(raw)) {
    type = 'integer';
    extra.min = 0;
    extra.unit = 'count';
    if (!isAlreadyQuestion) {
      label = itemIsHindi ? `${cleanLabel} की संख्या` : `Number of ${cleanLabel}`;
    }
  } else if (/लिंग|gender|sex/i.test(raw)) {
    type = 'single_choice';
    extra.options = opts([['Male', 'Male', 'पुरुष'], ['Female', 'Female', 'महिला'], ['Other', 'Other', 'अन्य']]);
  } else if (/शिक्षा|शैक्षिक|education|literacy|पढ़ाई/i.test(raw)) {
    type = 'dropdown';
    extra.options = opts([
      ['Illiterate', 'Illiterate', 'निरक्षर'],
      ['Primary', 'Primary (1–5)', 'प्राथमिक'],
      ['Middle', 'Middle (6–8)', 'उच्च प्राथमिक'],
      ['HighSchool', 'High School (9–10)', 'हाई स्कूल'],
      ['Intermediate', 'Intermediate (11–12)', 'इंटरमीडिएट'],
      ['GraduatePlus', 'Graduate & Above', 'स्नातक एवं अधिक'],
    ]);
    if (!isAlreadyQuestion) label = itemIsHindi ? `${cleanLabel} (शैक्षिक स्तर)` : `Highest ${cleanLabel}`;
  } else if (/सामाजिक\s*वर्ग|जाति|category|caste/i.test(raw)) {
    type = 'dropdown';
    extra.options = opts([
      ['General', 'General', 'सामान्य'],
      ['OBC', 'OBC', 'अन्य पिछड़ा वर्ग'],
      ['SC', 'SC', 'अनुसूचित जाति'],
      ['ST', 'ST', 'अनुसूचित जनजाति'],
    ]);
  } else if (/आय|कमाई|खर्च|व्यय|कीमत|मूल्य|किराया|ऋण|कर्ज|सब्सिडी|\b(?:income|salary|earning|expenditure|cost|price|fee|rent|profit|loss|loan|subsidy|aay|kamai|kharch|vyay|karj|vetan|pagar|keemat|kiraya|inr|rs\.?)\b|₹/i.test(raw)) {
    type = 'currency';
    extra.min = 0;
    extra.unit = 'INR (₹)';
    if (!isAlreadyQuestion) label = itemIsHindi ? `${cleanLabel} (रुपये में)` : `${cleanLabel} (INR ₹)`;
  } else if (/%|\bpercent(?:age)?\b|प्रतिशत|share\s*of/i.test(raw)) {
    type = 'percentage';
    extra.min = 0;
    extra.max = 100;
    extra.unit = '%';
  } else if (/दूध|दुग्ध|उपज|भूमि|जमीन|क्षेत्रफल|दूरी|वजन|वर्षा|तापमान|ध्वनि|\b(?:milk|yield|area|land|distance|weight|height|rainfall|temperature|noise|decibel|aqi|pm2|liters?|litres?|kg|km|hectares?|acres?|dB)\b/i.test(raw)) {
    type = 'decimal';
    extra.min = 0;
    if (/milk|दूध|दुग्ध|liter|litre/i.test(raw)) extra.unit = 'Liters/day';
    else if (/distance|दूरी|\bkm\b/i.test(raw)) extra.unit = 'km';
    else if (/land|भूमि|जमीन|\barea\b|क्षेत्रफल|hectare/i.test(raw)) extra.unit = 'ha';
    else if (/acre/i.test(raw)) extra.unit = 'acres';
    else if (/noise|ध्वनि|decibel|\bdB\b/i.test(raw)) extra.unit = 'dB';
    else if (/temperature|तापमान/i.test(raw)) extra.unit = '°C';
    else if (/rainfall|वर्षा/i.test(raw)) extra.unit = 'mm';
    if (!isAlreadyQuestion) label = itemIsHindi ? `${cleanLabel}` : `${cleanLabel}`;
  } else if (/आयु|उम्र|संख्या|कितने|सदस्य|छात्र|शिक्षक|कमरे|वाहन|दिन|\b(?:age|umar|number|count|how\s*many|members|students|teachers|rooms|days)\b/i.test(raw)) {
    type = 'integer';
    extra.min = 0;
    if (/आयु|उम्र|\bage\b|\bumar\b/i.test(raw)) {
      extra.min = 1;
      extra.max = 120;
      extra.unit = 'years';
    }
  } else if (/सामाजिक[\s\-]*आर्थिक|socio[\s\-]*economic/i.test(raw)) {
    type = 'single_choice';
    extra.options = opts([
      ['High', 'High / Above Average', 'उच्च'],
      ['Middle', 'Middle Class', 'मध्यम'],
      ['LowerMiddle', 'Lower Middle', 'निम्न मध्यम'],
      ['Low', 'Low / BPL', 'निम्न / बीपीएल'],
    ]);
    if (!isAlreadyQuestion) label = itemIsHindi ? `${cleanLabel} का स्तर` : `${cleanLabel} Status`;
  } else if (/संतुष्टि|गुणवत्ता|स्तर|सुविधा|उपलब्धता|प्रदर्शन|स्थिति|\b(?:satisfaction|rating|quality|severity|level|facilit(?:y|ies)|access|availability|performance|condition|status)\b/i.test(raw)) {
    if (/शौचालय|बिजली|मास्क|इंटरनेट|स्मार्ट\s*क्लास|बैंक|टीका|\b(?:toilet|electricity|mask|internet|smart\s*class|bank|vaccin)\b/i.test(raw)) {
      type = 'yes_no';
      extra.options = opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]);
      if (!isAlreadyQuestion) {
        label = itemIsHindi ? `क्या ${cleanLabel} उपलब्ध / उपयोग में है?` : `Is ${cleanLabel} available / used?`;
      }
    } else {
      type = 'rating_scale';
      extra.scaleMin = 1;
      extra.scaleMax = 5;
      extra.scaleMinLabel = itemIsHindi ? 'बहुत खराब' : 'Very Poor';
      extra.scaleMaxLabel = itemIsHindi ? 'बहुत अच्छा' : 'Excellent';
      if (!isAlreadyQuestion) {
        label = itemIsHindi ? `${cleanLabel} (1–5 रेटिंग)` : `${cleanLabel} (Rate 1–5)`;
      }
    }
  } else if (/मास्क|mask|शौचालय|toilet|बिजली|electricity|टीका|vaccination|smart\s*class|इंटरनेट|internet|upi|मोबाइल\s*बैंकिंग|बीमा|insurance|राशन|ration|tractor|ट्रैक्टर/i.test(raw)) {
    type = 'yes_no';
    extra.options = opts([['Yes', 'Yes', 'हाँ'], ['No', 'No', 'नहीं']]);
    if (!isAlreadyQuestion) {
      const noun = cleanLabel.replace(/\s+(?:usage|use|उपयोग|प्रयोग)$/i, '').trim() || cleanLabel;
      label = itemIsHindi
        ? `क्या ${noun} का उपयोग / उपलब्धता है?`
        : /\b(?:usage|use)\b/i.test(cleanLabel)
          ? `Do you use ${noun}?`
          : `Do you have / use ${noun}?`;
    }
  } else if (/योजना|scheme|schemes/i.test(raw)) {
    type = 'multiple_choice';
    extra.allowOtherSpecify = true;
    extra.options = opts([
      ['PMKISAN', 'PM-KISAN', 'पीएम-किसान'],
      ['PMAY', 'PM Awas Yojana', 'पीएम आवास योजना'],
      ['MGNREGA', 'MGNREGA', 'मनरेगा'],
      ['NRLM_SHG', 'NRLM / SHG', 'स्वयं सहायता समूह'],
      ['Dairy_Subsidy', 'Dairy / Livestock Subsidy', 'डेयरी / पशुधन सब्सिडी'],
    ]);
    if (!isAlreadyQuestion) label = itemIsHindi ? `प्राप्त ${cleanLabel} चुनें` : `Select ${cleanLabel} availed`;
  } else if (/वाहन|vehicle|transport|परिवहन|साधन/i.test(raw)) {
    type = 'single_choice';
    extra.allowOtherSpecify = true;
    extra.options = opts([
      ['Walk_Bicycle', 'Walk / Bicycle', 'पैदल / साइकिल'],
      ['TwoWheeler', 'Two-Wheeler', 'दोपहिया'],
      ['Auto_ERickshaw', 'Auto / E-Rickshaw', 'ऑटो / ई-रिक्शा'],
      ['Bus_Public', 'Bus / Public Transport', 'बस / सार्वजनिक वाहन'],
      ['Car', 'Car / Private Vehicle', 'कार / निजी वाहन'],
    ]);
  } else if (/सिंचाई|irrigation|sinchai/i.test(raw)) {
    type = 'dropdown';
    extra.allowOtherSpecify = true;
    extra.options = opts([
      ['Canal', 'Canal', 'नहर'],
      ['Tubewell', 'Tubewell / Borewell', 'नलकूप / बोरवेल'],
      ['Pond', 'Pond / Tank', 'तालाब'],
      ['Rainfed', 'Rainfed', 'वर्षा आधारित'],
    ]);
  } else if (/पानी|पेयजल|water\s*source|drinking\s*water/i.test(raw)) {
    type = 'single_choice';
    extra.allowOtherSpecify = true;
    extra.options = opts([
      ['Piped', 'Piped Tap Water', 'नल का पानी'],
      ['Handpump', 'Handpump', 'हैंडपंप'],
      ['Borewell', 'Borewell', 'बोरवेल'],
      ['Well_Pond', 'Well / Pond', 'कुआँ / तालाब'],
    ]);
  } else if (/आजीविका|व्यवसाय|occupation|livelihood|rozgar/i.test(raw)) {
    type = 'single_choice';
    extra.allowOtherSpecify = true;
    extra.options = opts([
      ['Agriculture', 'Agriculture', 'कृषि'],
      ['Livestock', 'Livestock / Dairy', 'पशुपालन'],
      ['Wage', 'Daily Wage', 'मजदूरी'],
      ['Business', 'Business / Shop', 'व्यवसाय'],
      ['Job', 'Salaried Job', 'नौकरी'],
    ]);
  } else if (/सुझाव|suggestion|समस्या|problem|challenge|issues?|symptoms?|बीमारी|लक्षण|कारण|reason|टिप्पणी|remark|feedback|impact|प्रभाव|अनुभव|experience|describe|explain/i.test(raw)) {
    type = 'long_text';
    extra.placeholder = itemIsHindi ? 'विस्तार से उत्तर लिखें…' : 'Enter detailed response…';
  } else {
    type = 'short_text';
    extra.placeholder = itemIsHindi ? `${cleanLabel} दर्ज करें` : `Enter ${cleanLabel}`;
  }

  return {
    id: generateId('q'),
    sectionId: secId,
    order,
    type,
    variableName: varName,
    exportColumnName: varName,
    label: label.trim(),
    labelHi: labelHi ? labelHi.trim() : undefined,
    required: /\*/.test(raw),
    ...extra,
  };
}

/**
 * Optional Gemini Free Tier AI generator (only runs when user explicitly provides their own free key).
 */
export async function generateQuestionnaireWithGemini(
  prompt: string,
  apiKey: string
): Promise<GeneratedQuestionnaireDraft> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const sys = `You are a survey questionnaire designer. Generate STRICT JSON matching ONLY what the user requested in their prompt. Do NOT add unrequested boilerplate questions.
Allowed question types: short_text, long_text, integer, decimal, currency, percentage, date, time, datetime, yes_no, single_choice, multiple_choice, dropdown, rating_scale, gps, image, signature.
Return ONLY valid JSON (no markdown fences) with shape:
{"title":"...","titleHi":"...","category":"...","sections":[{"title":"...","titleHi":"...","questions":[{"label":"...","labelHi":"...","variableName":"snake_case","type":"...","required":false,"unit":"","options":[{"code":"a","label":"...","labelHi":"..."}]}]}]}`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${sys}\n\nUSER PROMPT:\n${prompt}` }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Gemini API HTTP ${resp.status}: ${errText.slice(0, 180)}`);
  }
  const payload = await resp.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const jsonText = payload.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(jsonText) as {
    title?: string;
    titleHi?: string;
    category?: string;
    sections?: Array<{
      title: string;
      titleHi?: string;
      questions?: Array<{
        label: string;
        labelHi?: string;
        variableName?: string;
        type?: QuestionType;
        required?: boolean;
        unit?: string;
        options?: QuestionOption[];
      }>;
    }>;
  };

  const sections: FormSection[] = [];
  const questions: QuestionDef[] = [];
  const usedVars = new Set<string>();

  (parsed.sections || []).forEach((s, si) => {
    const secId = generateId('sec');
    sections.push({ id: secId, title: s.title || `Section ${si + 1}`, titleHi: s.titleHi, order: si });
    (s.questions || []).forEach((q, qi) => {
      const baseVar = slugifyVariableName(q.variableName || q.label || `q_${si}_${qi}`);
      let vName = baseVar;
      let n = 2;
      while (usedVars.has(vName)) vName = `${baseVar}_${n++}`;
      usedVars.add(vName);
      questions.push({
        id: generateId('q'),
        sectionId: secId,
        order: qi,
        type: q.type || 'short_text',
        variableName: vName,
        exportColumnName: vName,
        label: q.label,
        labelHi: q.labelHi,
        required: Boolean(q.required),
        unit: q.unit || undefined,
        options: q.options?.length ? q.options : undefined,
      });
    });
  });

  if (questions.length === 0) {
    throw new Error('AI returned zero questions — falling back to built-in prompt parser.');
  }

  return {
    title: parsed.title || 'Custom Survey Questionnaire',
    titleHi: parsed.titleHi || parsed.title || 'कस्टम सर्वेक्षण प्रश्नावली',
    description: `Generated strictly from prompt via Gemini AI: "${prompt.slice(0, 200)}"`,
    studyAreaDetected: extractStudyArea(prompt),
    category: parsed.category || 'Custom Research',
    sections,
    questions,
    detectedTopics: sections.map((s) => s.title),
    notes: [
      'Generated strictly from your prompt using your optional Google Gemini API key.',
      'Saved ONLY as a Draft — review & edit before publishing.',
    ],
    modeUsed: 'gemini_ai',
  };
}

/**
 * Expands a single narrative prompt sentence (e.g. "Create a survey on rural dairy farming in Sitapur")
 * into tailored questions matching ONLY the specific topic(s) mentioned — instead of dumping the raw prompt as Question 1!
 */
function expandNarrativeTopics(prompt: string, isHindi: boolean): string[] | null {
  const topics: string[] = [];
  const add = (hi: string, en: string) => topics.push(isHindi ? hi : en);

  if (/पशुधन|पशुपालन|गाय|भैंस|बकरी|भेड़|\b(?:livestock|cattle|pashupalan|pashudhan|animal\s*husbandry|cow|buffalo|goat|sheep)\b/i.test(prompt)) {
    add('क्या परिवार के पास पशुधन है?', 'Does the household own livestock?');
    add('गाय', 'Cow count');
    add('भैंस', 'Buffalo count');
    add('बकरी', 'Goat count');
    add('पशुओं की संख्या', 'Total livestock count');
    add('पशु चिकित्सा सुविधाएँ', 'Veterinary health services rating');
  }
  if (/दूध|दुग्ध|डेयरी|\b(?:milk|dairy|dudh|dugdh)\b/i.test(prompt)) {
    add('दुग्ध उत्पादन (लीटर/दिन)', 'Daily milk production (liters)');
    add('पशुपालन से आय', 'Monthly dairy income (INR)');
    add('क्या दूध बाजार में बेचा जाता है?', 'Do you sell milk in the market?');
  }
  if (/कृषि|खेती|फसल|किसान|सिंचाई|\b(?:agriculture|agricultural|farming|farm|crop|kisan|kheti|fasal|irrigation|sinchai)\b/i.test(prompt)) {
    add('कुल कृषि भूमि (हेक्टेयर में)', 'Total agricultural land area (ha)');
    add('मुख्य फसल का नाम', 'Primary crop grown');
    add('सिंचाई का मुख्य साधन', 'Primary irrigation source');
    add('फसल उत्पादन से वार्षिक आय', 'Annual crop income (INR)');
  }
  if (/पानी|पेयजल|भूजल|जल\s*स्रोत|\b(?:water|drinking\s*water|groundwater|pani|jal)\b/i.test(prompt)) {
    add('पेयजल का मुख्य स्रोत', 'Primary drinking water source');
    add('पेयजल की गुणवत्ता', 'Water quality rating');
    add('क्या गर्मियों में पानी की कमी होती है?', 'Do you face water scarcity in summer?');
  }
  if (/ट्रैफिक|यातायात|शोर|ध्वनि|प्रदूषण|मास्क|वाहन|\b(?:traffic|commute|noise|pollution|air\s*quality|aqi|mask|vehicle)\b/i.test(prompt)) {
    add('दैनिक आने-जाने का समय (मिनट)', 'Daily commute time (minutes)');
    add('मुख्य वाहन प्रकार', 'Primary vehicle type');
    add('ध्वनि प्रदूषण स्तर (dB)', 'Noise level (dB)');
    add('मास्क उपयोग', 'Mask usage');
    add('श्वसन संबंधी समस्याएँ', 'Respiratory issues');
  }
  if (/शिक्षा|स्कूल|विद्यालय|छात्र|शिक्षक|\b(?:education|school|college|student|teacher|literacy|shiksha|vidyalaya)\b/i.test(prompt)) {
    add('शिक्षा का स्तर', 'Education level');
    add('कुल छात्र संख्या', 'Total student count');
    add('कुल शिक्षक संख्या', 'Total teacher count');
    add('क्या विद्यालय में स्मार्ट क्लास उपलब्ध है?', 'Are smart classes available?');
    add('शिक्षण गुणवत्ता', 'Teaching quality rating');
  }
  if (/स्वास्थ्य|अस्पताल|चिकित्सा|बीमारी|टीका|\b(?:health|hospital|clinic|doctor|disease|vaccine|vaccination|swasthya)\b/i.test(prompt)) {
    add('नजदीकी स्वास्थ्य केंद्र की दूरी (किमी)', 'Distance to nearest health facility (km)');
    add('स्वास्थ्य सुविधा की गुणवत्ता', 'Healthcare facility rating');
    add('क्या टीकाकरण उपलब्ध है?', 'Is vaccination available?');
    add('वार्षिक स्वास्थ्य खर्च', 'Annual health expenditure (INR)');
  }
  if (/पर्यटन|पर्यटक|होटल|\b(?:tourism|tourist|hotel|visitor|paryatan)\b/i.test(prompt)) {
    add('पर्यटक आगमन संख्या', 'Monthly tourist arrival count');
    add('औसत खर्च (INR)', 'Average tourist spending (INR)');
    add('स्वच्छता स्तर', 'Cleanliness rating');
    add('पर्यटकों के सुझाव', 'Visitor feedback');
  }
  if (/जलवायु|वर्षा|बारिश|तापमान|पर्यावरण|\b(?:climate|rainfall|weather|temperature|environment|barish)\b/i.test(prompt)) {
    add('क्या वर्षा पैटर्न में बदलाव आया है?', 'Has the rainfall pattern changed?');
    add('औसत तापमान प्रभाव', 'Temperature change impact');
    add('पर्यावरणीय समस्याएँ', 'Major environmental challenges');
  }
  if (/योजना|सरकारी|सब्सिडी|मनरेगा|\b(?:scheme|schemes|yojana|subsidy|pm[\s\-]?kisan|mgnrega)\b/i.test(prompt)) {
    add('सरकारी योजनाएँ', 'Government schemes availed');
    add('क्या योजना से वास्तविक लाभ मिला?', 'Did you receive actual benefit from the scheme?');
  }
  if (/सामाजिक[\s\-]*आर्थिक|आजीविका|रोजगार|आय|विकास|\b(?:socio[\s\-]*economic|livelihood|rural\s*development|income|employment|aajeevika|rozgar)\b/i.test(prompt)) {
    add('परिवार की सामाजिक-आर्थिक स्थिति', 'Socio-economic status');
    add('मुख्य आजीविका / व्यवसाय', 'Primary livelihood / occupation');
    add('वार्षिक पारिवारिक आय', 'Annual household income (INR)');
  }

  return topics.length >= 2 ? Array.from(new Set(topics)) : null;
}

/**
 * Zero-cost, offline, STRICTLY PROMPT-FAITHFUL Questionnaire Generator.
 * Builds ONLY the sections & questions described in the user's prompt — NEVER injects fixed unrelated templates!
 */
export function generateQuestionnaireFromPrompt(
  prompt: string,
  options: GeneratePromptOptions = {}
): GeneratedQuestionnaireDraft {
  const clean = prompt.trim();
  const promptIsHindi = isHindiText(clean);
  const studyArea = extractStudyArea(clean);
  const requestedCount = extractRequestedCount(clean);
  const { items, titleHint, explicitList } = splitPromptIntoItems(clean);

  // Use exact prompt items when user gave a list OR a direct question.
  // If user wrote a single narrative sentence (e.g. "Create a dairy survey in Sitapur"),
  // expand ONLY the detected topic(s) so we NEVER paste the prompt itself verbatim as Question 1!
  let finalItems = items.length > 0 ? items : [clean];
  let expandedFromNarrative = false;
  let unrecognizedNarrative = false;

  if (!explicitList && finalItems.length <= 1 && !clean.endsWith('?')) {
    const expanded = expandNarrativeTopics(clean, promptIsHindi);
    if (expanded && expanded.length >= 2) {
      finalItems = expanded;
      expandedFromNarrative = true;
    } else if (clean.split(/\s+/).length >= 5) {
      unrecognizedNarrative = true;
    }
  }

  if (requestedCount && finalItems.length > requestedCount) {
    finalItems = finalItems.slice(0, requestedCount);
  }

  const sections: FormSection[] = [];
  const questions: QuestionDef[] = [];
  const usedVars = new Set<string>();

  // Optional standard Respondent Identification (ONLY when user explicitly checks it!)
  if (options.includeStandardMeta) {
    const metaId = generateId('sec');
    sections.push({
      id: metaId,
      title: '1. Respondent Identification',
      titleHi: '1. उत्तरदाता पहचान',
      order: sections.length,
    });
    const metaQs: QuestionDef[] = [
      { id: generateId('q'), sectionId: metaId, order: 0, type: 'short_text', variableName: 'respondent_name', exportColumnName: 'respondent_name', label: 'Name of Respondent', labelHi: 'उत्तरदाता का नाम', required: true, isPersonalIdentifier: true },
      { id: generateId('q'), sectionId: metaId, order: 1, type: 'integer', variableName: 'respondent_age', exportColumnName: 'respondent_age', label: 'Age', labelHi: 'आयु', required: false, min: 1, max: 120, unit: 'years' },
      { id: generateId('q'), sectionId: metaId, order: 2, type: 'single_choice', variableName: 'gender', exportColumnName: 'gender', label: 'Gender', labelHi: 'लिंग', required: false, options: opts([['Male', 'Male', 'पुरुष'], ['Female', 'Female', 'महिला'], ['Other', 'Other', 'अन्य']]) },
      { id: generateId('q'), sectionId: metaId, order: 3, type: 'gps', variableName: 'site_gps', exportColumnName: 'site_gps', label: 'GPS Location', labelHi: 'जीपीएस स्थान', required: false },
    ];
    metaQs.forEach((q) => {
      usedVars.add(q.variableName);
      questions.push(q);
    });
  }

  // Group prompt items cleanly (1 section if <= 10 items, split into balanced sections if larger)
  const chunkSize = finalItems.length > 10 ? Math.ceil(finalItems.length / 2) : finalItems.length;
  for (let start = 0; start < finalItems.length; start += chunkSize) {
    const slice = finalItems.slice(start, start + chunkSize);
    const secId = generateId('sec');
    const secNum = sections.length + 1;
    const sampleHeading = slice.slice(0, 2).join(' & ').slice(0, 50);
    sections.push({
      id: secId,
      title: start === 0 && !options.includeStandardMeta
        ? `${secNum}. ${titleHint ? titleHint.slice(0, 55) : sampleHeading}`
        : `${secNum}. ${sampleHeading}`,
      titleHi: promptIsHindi ? `${secNum}. ${titleHint && start === 0 ? titleHint.slice(0, 55) : sampleHeading}` : undefined,
      order: sections.length,
    });

    slice.forEach((item, idx) => {
      const q = buildQuestionFromItem(item, secId, idx, usedVars, promptIsHindi);
      questions.push(q);
    });
  }

  const extraNotes: string[] = [];
  if (expandedFromNarrative) {
    extraNotes.push('Aapne ek sentence prompt diya tha — isliye sirf usmein maujood topic(s) ke tailored sawal banaye gaye hain. Exact custom sawalon ke liye comma-separated list likhein ya Free ChatGPT / Gemini Bridge use karein.');
  } else if (unrecognizedNarrative) {
    extraNotes.push('⚠ Prompt mein alag-alag topics/sawal detect nahi hue. Exact questionnaire ke liye comma-separated/numbered list likhein, ya "Free ChatGPT / Gemini Bridge" / "Direct AI" tab use karein.');
  } else {
    extraNotes.push(`Generated strictly from the ${finalItems.length} item(s) you wrote in your prompt — zero unrelated template questions added.`);
  }

  // Optional Consent section (ONLY if user explicitly checked it!)
  if (options.includeStandardMeta) {
    const cId = generateId('sec');
    const secNum = sections.length + 1;
    sections.push({ id: cId, title: `${secNum}. Verification & Consent`, titleHi: `${secNum}. सत्यापन एवं सहमति`, order: sections.length });
    const sigVar = 'respondent_signature';
    usedVars.add(sigVar);
    questions.push({
      id: generateId('q'), sectionId: cId, order: 0, type: 'signature',
      variableName: sigVar, exportColumnName: sigVar,
      label: 'Respondent Consent Signature', labelHi: 'उत्तरदाता सहमति हस्ताक्षर',
      required: false, isPersonalIdentifier: true,
    });
  }

  // Dynamic title built straight from the user's prompt (NEVER hardcoded to Livestock!)
  const dynamicTopic = (titleHint || finalItems.slice(0, 3).join(', ')).replace(/[,:;।]+$/, '').trim().slice(0, 75) || 'Custom Research Survey';
  const title = studyArea && !dynamicTopic.toLowerCase().includes(studyArea.toLowerCase())
    ? `${studyArea} — ${dynamicTopic}`
    : dynamicTopic;

  const detectedCategory = /पशुधन|livestock|dairy|गाय|भैंस|बकरी|cow|buffalo|goat/i.test(clean)
    ? 'Livestock Geography'
    : /कृषि|agriculture|farm|crop|फसल|किसान/i.test(clean)
      ? 'Agricultural Geography'
      : /traffic|pollution|urban|noise|शहर|प्रदूषण|ट्रैफिक/i.test(clean)
        ? 'Urban & Environmental Geography'
        : /school|education|teacher|student|शिक्षा|विद्यालय|छात्र/i.test(clean)
          ? 'Education & Social Research'
          : /health|hospital|disease|स्वास्थ्य|रोग/i.test(clean)
            ? 'Health Geography'
            : /water|जल|पानी|climate|जलवायु/i.test(clean)
              ? 'Water & Climate Research'
              : 'Custom Research';

  return {
    title,
    titleHi: promptIsHindi ? title : '',
    description: `Built strictly from your prompt (${finalItems.length} requested item(s)${explicitList ? ', exact list' : ''}): "${clean.slice(0, 220)}"`,
    studyAreaDetected: studyArea,
    category: detectedCategory,
    sections,
    questions,
    detectedTopics: finalItems,
    notes: [
      ...extraNotes,
      'Saved ONLY as a Draft — review, edit, add, or remove any question freely.',
    ],
    modeUsed: 'prompt_parser',
  };
}
