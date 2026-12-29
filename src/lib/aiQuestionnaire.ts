import type {
  ConditionGroup,
  ConditionOperator,
  FormSection,
  QuestionDef,
  QuestionOption,
  QuestionType,
} from '../types';
import { DEFAULT_REPEAT_FIELDS_MAP } from '../data/templates';
import { slugifyVariableName } from './logic';
import { generateId } from './security';
import {
  generateQuestionnaireFromPrompt,
  type GeneratedQuestionnaireDraft,
} from './promptGenerator';

export type AiProviderId = 'gemini' | 'openai' | 'groq' | 'openrouter' | 'custom';

export interface AiProviderPreset {
  id: AiProviderId;
  name: string;
  shortName: string;
  badge: string;
  defaultModel: string;
  defaultBaseUrl: string;
  keyUrl: string;
  keyPlaceholder: string;
  helperText: string;
  suggestedModels: string[];
}

export const AI_PROVIDER_PRESETS: Record<AiProviderId, AiProviderPreset> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini (Free Tier)',
    shortName: 'Gemini',
    badge: 'FREE KEY',
    defaultModel: 'gemini-2.5-flash',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AIza...',
    helperText: 'Google AI Studio se free API key banayein (no credit card needed for free tier).',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  },
  groq: {
    id: 'groq',
    name: 'Groq (Free Tier — Llama 3.3)',
    shortName: 'Groq',
    badge: 'FREE & FAST',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_...',
    helperText: 'Groq Console se free API key banayein — Hindi & English dono mein bahut fast JSON banata hai.',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b'],
  },
  openai: {
    id: 'openai',
    name: 'OpenAI ChatGPT',
    shortName: 'ChatGPT',
    badge: 'API KEY',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-...',
    helperText: 'Apni OpenAI API key lagayein (ChatGPT Plus web subscription aur API billing alag hote hain). Free ke liye Gemini/Groq ya Copy-Paste Bridge use karein.',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter (Free & Paid Models)',
    shortName: 'OpenRouter',
    badge: 'FREE MODELS',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-v1-...',
    helperText: 'OpenRouter se ":free" models (Llama / DeepSeek / Gemini / Qwen) ek hi key se chala sakte hain.',
    suggestedModels: [
      'meta-llama/llama-3.3-70b-instruct:free',
      'google/gemini-2.0-flash-exp:free',
      'deepseek/deepseek-chat-v3-0324:free',
      'openai/gpt-4o-mini',
    ],
  },
  custom: {
    id: 'custom',
    name: 'Custom OpenAI-Compatible AI',
    shortName: 'Custom',
    badge: 'ANY AI',
    defaultModel: 'deepseek-chat',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    keyUrl: '',
    keyPlaceholder: 'sk-... (optional for local Ollama)',
    helperText: 'DeepSeek, Mistral, Together, ya local Ollama (http://localhost:11434/v1) jaisa koi bhi endpoint jodein.',
    suggestedModels: ['deepseek-chat', 'mistral-small-latest', 'llama3.2'],
  },
};

export interface AiConfig {
  provider: AiProviderId;
  keys: Partial<Record<AiProviderId, string>>;
  models: Partial<Record<AiProviderId, string>>;
  customBaseUrl: string;
}

const AI_CONFIG_STORAGE = 'kumaramit_ai_config_v1';
const LEGACY_GEMINI_KEY_STORAGE = 'kumaramit_gemini_api_key';

export function getDefaultAiConfig(): AiConfig {
  return {
    provider: 'gemini',
    keys: {},
    models: {
      gemini: AI_PROVIDER_PRESETS.gemini.defaultModel,
      groq: AI_PROVIDER_PRESETS.groq.defaultModel,
      openai: AI_PROVIDER_PRESETS.openai.defaultModel,
      openrouter: AI_PROVIDER_PRESETS.openrouter.defaultModel,
      custom: AI_PROVIDER_PRESETS.custom.defaultModel,
    },
    customBaseUrl: AI_PROVIDER_PRESETS.custom.defaultBaseUrl,
  };
}

export function loadAiConfig(): AiConfig {
  const base = getDefaultAiConfig();
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiConfig>;
      const provider: AiProviderId =
        parsed.provider && parsed.provider in AI_PROVIDER_PRESETS ? parsed.provider : 'gemini';
      return {
        provider,
        keys: { ...base.keys, ...(parsed.keys || {}) },
        models: { ...base.models, ...(parsed.models || {}) },
        customBaseUrl: parsed.customBaseUrl || base.customBaseUrl,
      };
    }
    // One-time silent migration from old single Gemini key
    const legacy = localStorage.getItem(LEGACY_GEMINI_KEY_STORAGE);
    if (legacy && legacy.trim()) {
      base.keys.gemini = legacy.trim();
    }
  } catch {
    // ignore storage errors
  }
  return base;
}

export function saveAiConfig(config: AiConfig): void {
  try {
    localStorage.setItem(AI_CONFIG_STORAGE, JSON.stringify(config));
    // Keep legacy key synced if user clears or updates Gemini key
    if (config.keys.gemini?.trim()) {
      localStorage.setItem(LEGACY_GEMINI_KEY_STORAGE, config.keys.gemini.trim());
    } else {
      localStorage.removeItem(LEGACY_GEMINI_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

export function getActiveModel(config: AiConfig): string {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  return (config.models[config.provider] || '').trim() || preset.defaultModel;
}

export function getActiveApiKey(config: AiConfig): string {
  return (config.keys[config.provider] || '').trim();
}

export function getActiveBaseUrl(config: AiConfig): string {
  if (config.provider === 'custom') {
    return (config.customBaseUrl || '').trim().replace(/\/+$/, '');
  }
  return AI_PROVIDER_PRESETS[config.provider].defaultBaseUrl;
}

const VALID_TYPES = new Set<QuestionType>([
  'short_text',
  'long_text',
  'integer',
  'decimal',
  'date',
  'time',
  'datetime',
  'percentage',
  'currency',
  'single_choice',
  'multiple_choice',
  'dropdown',
  'yes_no',
  'rating_scale',
  'linear_scale',
  'gps',
  'image',
  'document',
  'signature',
  'calculated',
  'section_heading',
  'info_text',
  'matrix',
  'ranking',
  'repeating_group',
  'household_members',
  'livestock_records',
  'agricultural_records',
  'multiple_observations',
]);

const TYPE_ALIASES: Record<string, QuestionType> = {
  text: 'short_text',
  string: 'short_text',
  shorttext: 'short_text',
  textarea: 'long_text',
  paragraph: 'long_text',
  longtext: 'long_text',
  number: 'decimal',
  float: 'decimal',
  int: 'integer',
  count: 'integer',
  money: 'currency',
  inr: 'currency',
  rupee: 'currency',
  rupees: 'currency',
  percent: 'percentage',
  radio: 'single_choice',
  single: 'single_choice',
  mcq: 'single_choice',
  choice: 'single_choice',
  checkbox: 'multiple_choice',
  checkboxes: 'multiple_choice',
  multi: 'multiple_choice',
  multiselect: 'multiple_choice',
  multiple: 'multiple_choice',
  select: 'dropdown',
  boolean: 'yes_no',
  yesno: 'yes_no',
  yn: 'yes_no',
  rating: 'rating_scale',
  likert: 'rating_scale',
  scale: 'linear_scale',
  location: 'gps',
  geo: 'gps',
  coordinates: 'gps',
  photo: 'image',
  picture: 'image',
  file: 'document',
  upload: 'document',
  sign: 'signature',
  formula: 'calculated',
  calc: 'calculated',
  heading: 'section_heading',
  info: 'info_text',
  note: 'info_text',
  grid: 'matrix',
  rank: 'ranking',
  repeat: 'repeating_group',
  livestock: 'livestock_records',
  household: 'household_members',
  agriculture: 'agricultural_records',
  date_time: 'datetime',
};

const VALID_OPERATORS = new Set<ConditionOperator>([
  'equals',
  'not_equals',
  'contains',
  'greater_than',
  'greater_or_equal',
  'less_than',
  'less_or_equal',
  'is_empty',
  'is_not_empty',
  'in',
]);

function normalizeQuestionType(raw?: string): QuestionType {
  if (!raw) return 'short_text';
  const cleaned = raw.trim().toLowerCase().replace(/[\s\-]+/g, '_');
  if (VALID_TYPES.has(cleaned as QuestionType)) return cleaned as QuestionType;
  const compact = cleaned.replace(/_/g, '');
  if (TYPE_ALIASES[cleaned]) return TYPE_ALIASES[cleaned];
  if (TYPE_ALIASES[compact]) return TYPE_ALIASES[compact];
  return 'short_text';
}

function normalizeOptions(raw: unknown): QuestionOption[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: QuestionOption[] = [];
  const used = new Set<string>();
  raw.forEach((item, idx) => {
    let label = '';
    let labelHi: string | undefined;
    let rawCode = '';
    if (typeof item === 'string' || typeof item === 'number') {
      label = String(item).trim();
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      label = String(obj.label ?? obj.text ?? obj.name ?? obj.value ?? obj.code ?? '').trim();
      if (obj.labelHi !== undefined && obj.labelHi !== null && String(obj.labelHi).trim()) {
        labelHi = String(obj.labelHi).trim();
      }
      rawCode = String(obj.code ?? obj.value ?? '').trim();
    }
    if (!label) return;
    let code = slugifyVariableName(rawCode || label);
    if (!code || code === 'var_field') code = `opt_${idx + 1}`;
    let uniqueCode = code;
    let n = 2;
    while (used.has(uniqueCode)) uniqueCode = `${code}_${n++}`;
    used.add(uniqueCode);
    out.push({ code: uniqueCode, label, ...(labelHi ? { labelHi } : {}) });
  });
  return out.length > 0 ? out : undefined;
}

function normalizeCondition(
  raw: unknown,
  knownVars: Set<string>
): ConditionGroup | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  // Shorthand single rule: { sourceVariable, operator, value }
  if (typeof obj.sourceVariable === 'string') {
    const src = obj.sourceVariable.trim();
    if (!knownVars.has(src)) return undefined;
    const op = String(obj.operator || 'equals').trim() as ConditionOperator;
    return {
      logic: 'AND',
      rules: [
        {
          sourceVariable: src,
          operator: VALID_OPERATORS.has(op) ? op : 'equals',
          value: (obj.value as string | number | boolean | string[]) ?? 'Yes',
        },
      ],
    };
  }
  if (Array.isArray(obj.rules)) {
    const rules = obj.rules
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((r) => {
        const src = String(r.sourceVariable || '').trim();
        const op = String(r.operator || 'equals').trim() as ConditionOperator;
        return {
          sourceVariable: src,
          operator: VALID_OPERATORS.has(op) ? op : 'equals',
          value: (r.value as string | number | boolean | string[]) ?? 'Yes',
        };
      })
      .filter((r) => knownVars.has(r.sourceVariable));
    if (rules.length === 0) return undefined;
    return {
      logic: obj.logic === 'OR' ? 'OR' : 'AND',
      rules,
    };
  }
  return undefined;
}

export function buildAiSystemPrompt(includeStandardMeta = false): string {
  const metaInstruction = includeStandardMeta
    ? 'Include a brief Respondent Identification section (Name, Age, Gender, GPS) and a final Consent Signature section.'
    : 'DO NOT add unrequested boilerplate questions like Respondent Name, Age, Gender, GPS, or Consent Signature unless the user explicitly asked for them.';

  return `You are a precision academic & geographical survey questionnaire architect for KumarAmit Data Collection Tool.

STRICT RULES:
1. Build ONLY the exact sections, questions, options, and language (Hindi / English / Hinglish / Bilingual) requested in the user prompt.
2. NEVER add unrelated template questions or ignore items the user explicitly asked for.
3. ${metaInstruction}
4. Preserve the user's exact wording & Hindi/English script where provided. When prompt is in Hindi, put Hindi in "labelHi" AND also populate "label" clearly (Hindi or bilingual).
5. Use the MOST accurate field type from this exact allowed list:
   short_text, long_text, integer, decimal, currency, percentage, date, time, datetime, yes_no, single_choice, multiple_choice, dropdown, rating_scale, linear_scale, gps, image, document, signature, calculated, info_text, matrix, ranking, household_members, livestock_records, agricultural_records, repeating_group
6. Every question MUST have a unique snake_case ASCII "variableName".
7. Add "options" for single_choice, multiple_choice, dropdown, ranking, and yes_no (e.g. [{"code":"Yes","label":"Yes","labelHi":"हाँ"},{"code":"No","label":"No","labelHi":"नहीं"}]).
8. Add "unit", "min", "max", "allowOtherSpecify", "scaleMin"/"scaleMax", "matrixRows"/"matrixCols", "formula", and "condition" ONLY when genuinely appropriate.
9. Return ONLY valid JSON (no markdown explanation outside JSON) using this exact structure:
{
  "title": "Exact survey title",
  "titleHi": "हिंदी शीर्षक (if Hindi relevant, else empty string)",
  "category": "Geography / Research category",
  "sections": [
    {
      "title": "1. Section Title",
      "titleHi": "1. अनुभाग शीर्षक",
      "questions": [
        {
          "label": "Question text",
          "labelHi": "हिंदी प्रश्न (if applicable)",
          "variableName": "unique_snake_case",
          "type": "single_choice",
          "required": false,
          "unit": "",
          "placeholder": "",
          "allowOtherSpecify": false,
          "options": [{"code": "opt_1", "label": "Option 1", "labelHi": "विकल्प 1"}],
          "condition": {"sourceVariable": "earlier_var", "operator": "equals", "value": "Yes"}
        }
      ]
    }
  ]
}`;
}

/**
 * Generates a ready-to-copy prompt for FREE web ChatGPT / Gemini / Claude users (0 API key needed!).
 */
export function buildExternalAiBridgePrompt(userPrompt: string, includeStandardMeta = false): string {
  return `${buildAiSystemPrompt(includeStandardMeta)}\n\nUSER QUESTIONNAIRE REQUEST:\n${userPrompt.trim()}\n\nRemember: Reply with ONLY the raw JSON object so I can paste it directly back into KumarAmit Data Collection Tool.`;
}

function extractJsonObjectString(rawText: string): string | null {
  const trimmed = rawText.trim();
  // Try markdown fenced JSON block first
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    const inside = fenceMatch[1].trim();
    if (inside.startsWith('{') && inside.endsWith('}')) return inside;
  }
  // Otherwise locate outermost { ... }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

interface RawAiQuestion {
  label?: string;
  question?: string;
  title?: string;
  labelHi?: string;
  description?: string;
  variableName?: string;
  var?: string;
  name?: string;
  type?: string;
  required?: boolean;
  unit?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  allowOtherSpecify?: boolean;
  formula?: string;
  options?: unknown;
  matrixRows?: unknown;
  matrixCols?: unknown;
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  condition?: unknown;
}

interface RawAiSection {
  title?: string;
  titleHi?: string;
  description?: string;
  questions?: RawAiQuestion[];
}

interface RawAiPayload {
  title?: string;
  titleHi?: string;
  description?: string;
  category?: string;
  studyArea?: string;
  sections?: RawAiSection[];
  questions?: RawAiQuestion[];
}

/**
 * Safely parses & validates JSON returned by ANY AI (Gemini, ChatGPT, Groq, OpenRouter, or pasted web output).
 * If non-JSON plain text is pasted in Bridge mode, gracefully falls back to the prompt parser.
 */
export function parseAiQuestionnaireOutput(
  rawText: string,
  originalPrompt: string,
  meta: {
    modeUsed: 'gemini_ai' | 'ai_provider' | 'ai_bridge';
    providerLabel: string;
    allowPlainTextFallback?: boolean;
    includeStandardMeta?: boolean;
  }
): GeneratedQuestionnaireDraft {
  const jsonCandidate = extractJsonObjectString(rawText);
  if (!jsonCandidate) {
    const trimmed = rawText.trim();
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const looksLikeQuestionnaireText =
      lines.filter((l) => /^(?:Q\.?\s*|प्र\.?\s*)?\d+[.):\-]\s+|^[\-•*☐]\s+|\?$/.test(l)).length >= 2 ||
      lines.filter((l) => l.endsWith('?')).length >= 2;

    if (meta.allowPlainTextFallback && looksLikeQuestionnaireText) {
      const fallback = generateQuestionnaireFromPrompt(trimmed, {
        includeStandardMeta: meta.includeStandardMeta,
      });
      return {
        ...fallback,
        modeUsed: meta.modeUsed,
        providerLabel: `${meta.providerLabel} (Text Parsed)`,
        notes: [
          'Input was plain text rather than JSON — parsed cleanly into editable questions preserving your wording & order.',
          'Tip: For exact options & conditional logic, paste the ready prompt into ChatGPT/Gemini so it returns JSON.',
        ],
      };
    }
    if (meta.allowPlainTextFallback) {
      throw new Error(
        'Ye JSON ya numbered questionnaire nahi lag raha — shayad aapne apna prompt hi yahan paste kar diya hai! Step 2 ka "Copy Ready AI Prompt" dabakar ChatGPT/Gemini mein paste karein, aur uska JSON jawab Step 3 mein paste karein.'
      );
    }
    throw new Error('AI ne valid JSON return nahi kiya. Kripya dubara try karein ya JSON reply paste karein.');
  }

  let parsed: RawAiPayload;
  try {
    parsed = JSON.parse(jsonCandidate) as RawAiPayload;
  } catch (err) {
    throw new Error(
      `AI JSON format mein error hai (${err instanceof Error ? err.message : 'invalid syntax'}). Kripya dubara generate/paste karein.`
    );
  }

  const rawSections: RawAiSection[] =
    Array.isArray(parsed.sections) && parsed.sections.length > 0
      ? parsed.sections
      : Array.isArray(parsed.questions) && parsed.questions.length > 0
        ? [{ title: '1. Survey Questions', questions: parsed.questions }]
        : [];

  if (rawSections.length === 0) {
    throw new Error('AI response mein koi sections ya questions nahi mile.');
  }

  const sections: FormSection[] = [];
  const questions: QuestionDef[] = [];
  const usedVars = new Set<string>();
  const pendingConditions: Array<{ qIndex: number; rawCondition: unknown }> = [];

  rawSections.forEach((s) => {
    const qs = Array.isArray(s.questions) ? s.questions : [];
    if (qs.length === 0) return;
    const secId = generateId('sec');
    sections.push({
      id: secId,
      title: (s.title || `Section ${sections.length + 1}`).trim(),
      titleHi: s.titleHi ? String(s.titleHi).trim() : undefined,
      description: s.description ? String(s.description).trim() : undefined,
      order: sections.length,
    });

    qs.forEach((rq, qi) => {
      const label = String(rq.label ?? rq.question ?? rq.title ?? '').trim();
      if (!label) return;
      const type = normalizeQuestionType(rq.type);
      const rawVar = String(rq.variableName ?? rq.var ?? rq.name ?? label).trim();
      let baseVar = slugifyVariableName(rawVar);
      if (!baseVar || baseVar === 'var_field') baseVar = `q_${sections.length}_${qi + 1}`;
      let vName = baseVar;
      let n = 2;
      while (usedVars.has(vName)) vName = `${baseVar}_${n++}`;
      usedVars.add(vName);

      let options = normalizeOptions(rq.options);
      if (type === 'yes_no' && (!options || options.length === 0)) {
        options = [
          { code: 'Yes', label: 'Yes', labelHi: 'हाँ' },
          { code: 'No', label: 'No', labelHi: 'नहीं' },
        ];
      }

      const q: QuestionDef = {
        id: generateId('q'),
        sectionId: secId,
        order: qi,
        type,
        variableName: vName,
        exportColumnName: vName,
        label,
        labelHi: rq.labelHi ? String(rq.labelHi).trim() : undefined,
        description: rq.description ? String(rq.description).trim() : undefined,
        required: Boolean(rq.required),
        ...(rq.unit ? { unit: String(rq.unit).trim() } : {}),
        ...(typeof rq.min === 'number' && Number.isFinite(rq.min) ? { min: rq.min } : {}),
        ...(typeof rq.max === 'number' && Number.isFinite(rq.max) ? { max: rq.max } : {}),
        ...(rq.placeholder ? { placeholder: String(rq.placeholder).trim() } : {}),
        ...(rq.allowOtherSpecify ? { allowOtherSpecify: true } : {}),
        ...(rq.formula ? { formula: String(rq.formula).trim() } : {}),
        ...(options ? { options } : {}),
      };

      if (type === 'rating_scale' || type === 'linear_scale') {
        q.scaleMin = typeof rq.scaleMin === 'number' ? rq.scaleMin : 1;
        q.scaleMax = typeof rq.scaleMax === 'number' ? rq.scaleMax : 5;
        if (rq.scaleMinLabel) q.scaleMinLabel = String(rq.scaleMinLabel).trim();
        if (rq.scaleMaxLabel) q.scaleMaxLabel = String(rq.scaleMaxLabel).trim();
      }

      if (type === 'matrix') {
        const rows = normalizeOptions(rq.matrixRows);
        const cols = normalizeOptions(rq.matrixCols);
        if (rows) q.matrixRows = rows;
        if (cols) q.matrixCols = cols;
      }

      if (type === 'livestock_records') {
        q.repeatGroupKey = 'Livestock_Records';
        q.repeatFields = DEFAULT_REPEAT_FIELDS_MAP.livestock_records;
      } else if (type === 'household_members') {
        q.repeatGroupKey = 'Household_Members';
        q.repeatFields = DEFAULT_REPEAT_FIELDS_MAP.household_members;
      } else if (type === 'agricultural_records') {
        q.repeatGroupKey = 'Agricultural_Records';
        q.repeatFields = DEFAULT_REPEAT_FIELDS_MAP.agricultural_records;
      }

      if (rq.condition) {
        pendingConditions.push({ qIndex: questions.length, rawCondition: rq.condition });
      }
      questions.push(q);
    });
  });

  if (questions.length === 0) {
    throw new Error('AI response mein 0 valid questions mile.');
  }

  // Resolve conditional logic now that all variableNames are finalized
  pendingConditions.forEach(({ qIndex, rawCondition }) => {
    const cond = normalizeCondition(rawCondition, usedVars);
    if (cond && cond.rules.every((r) => r.sourceVariable !== questions[qIndex].variableName)) {
      questions[qIndex].condition = cond;
    }
  });

  return {
    title: String(parsed.title || 'AI Generated Survey Questionnaire').trim(),
    titleHi: String(parsed.titleHi || '').trim(),
    description:
      String(parsed.description || '').trim() ||
      `Generated via ${meta.providerLabel} strictly from prompt: "${originalPrompt.slice(0, 200)}"`,
    studyAreaDetected: String(parsed.studyArea || '').trim(),
    category: String(parsed.category || 'Custom Research').trim(),
    sections,
    questions,
    detectedTopics: sections.map((s) => s.title),
    notes: [
      `Generated strictly from your request via ${meta.providerLabel}.`,
      `${sections.length} section(s), ${questions.length} question(s) ready to review & edit.`,
      'Saved ONLY as a Draft — nothing is published until you approve.',
    ],
    modeUsed: meta.modeUsed,
    providerLabel: meta.providerLabel,
  };
}

function formatHttpError(provider: AiProviderPreset, status: number, bodyText: string): string {
  const snippet = bodyText.slice(0, 180).replace(/\s+/g, ' ');
  if (status === 401 || status === 403) {
    return `${provider.shortName}: API key galat hai ya permission nahi hai (HTTP ${status}). Key check karein.`;
  }
  if (status === 429) {
    return `${provider.shortName}: Free limit / quota khatam ya rate limit lagi hai (HTTP 429). Thodi der baad try karein ya Copy-Paste Bridge use karein.`;
  }
  if (status === 404) {
    return `${provider.shortName}: Model name nahi mila (HTTP 404). Model field check karein.`;
  }
  return `${provider.shortName} HTTP ${status}: ${snippet}`;
}

async function callGeminiText(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userText: string
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nUSER PROMPT:\n${userText}` }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.15 },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(formatHttpError(AI_PROVIDER_PRESETS.gemini, resp.status, errText));
  }
  const payload = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return payload.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function callOpenAiCompatibleText(
  config: AiConfig,
  systemPrompt: string,
  userText: string,
  requireJsonMode = true
): Promise<string> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const baseUrl = getActiveBaseUrl(config);
  const apiKey = getActiveApiKey(config);
  const model = getActiveModel(config);

  if (!baseUrl) {
    throw new Error('Custom AI Base URL khali hai (e.g. https://api.deepseek.com/v1).');
  }
  if (!apiKey && config.provider !== 'custom') {
    throw new Error(`${preset.shortName} API key daalna zaroori hai (ya "Free ChatGPT/Gemini Bridge" tab use karein).`);
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = typeof window !== 'undefined' ? window.location.origin : 'https://localhost';
    headers['X-Title'] = 'KumarAmit Data Collection Tool';
  }

  const makeBody = (withJsonFormat: boolean) => ({
    model,
    temperature: 0.15,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userText },
    ],
    ...(withJsonFormat ? { response_format: { type: 'json_object' } } : {}),
  });

  const url = `${baseUrl}/chat/completions`;
  let resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(makeBody(requireJsonMode && config.provider !== 'openrouter')),
  });

  // Some free/custom models reject response_format: json_object — gracefully retry once without it
  if (resp.status === 400 && requireJsonMode && config.provider !== 'openrouter') {
    resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(makeBody(false)),
    });
  }

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(formatHttpError(preset, resp.status, errText));
  }

  const payload = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return payload.choices?.[0]?.message?.content || '';
}

/**
 * Generates a complete exact questionnaire using the user's connected AI provider.
 */
export async function generateQuestionnaireWithAi(
  prompt: string,
  config: AiConfig,
  options: { includeStandardMeta?: boolean } = {}
): Promise<GeneratedQuestionnaireDraft> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const apiKey = getActiveApiKey(config);
  const model = getActiveModel(config);

  if (!apiKey && config.provider !== 'custom') {
    throw new Error(`${preset.shortName} API key enter karein (ya Free ChatGPT/Gemini Bridge tab use karein).`);
  }

  const sys = buildAiSystemPrompt(Boolean(options.includeStandardMeta));
  const rawText =
    config.provider === 'gemini'
      ? await callGeminiText(apiKey, model, sys, prompt.trim())
      : await callOpenAiCompatibleText(config, sys, prompt.trim(), true);

  return parseAiQuestionnaireOutput(rawText, prompt, {
    modeUsed: config.provider === 'gemini' ? 'gemini_ai' : 'ai_provider',
    providerLabel: `${preset.shortName} • ${model}`,
    includeStandardMeta: options.includeStandardMeta,
  });
}

/**
 * Lightweight ping to verify the user's API key & model actually work before building a full survey.
 */
export async function testAiProviderConnection(config: AiConfig): Promise<{ ok: boolean; message: string }> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const apiKey = getActiveApiKey(config);
  const model = getActiveModel(config);
  if (!apiKey && config.provider !== 'custom') {
    return { ok: false, message: `${preset.shortName} API key pehle enter karein.` };
  }
  const sys = 'Return ONLY valid JSON: {"ok":true,"provider":"ready"}';
  try {
    const out =
      config.provider === 'gemini'
        ? await callGeminiText(apiKey, model, sys, 'Reply with {"ok":true}')
        : await callOpenAiCompatibleText(config, sys, 'Reply with {"ok":true}', false);
    if (out.trim()) {
      return { ok: true, message: `${preset.shortName} (${model}) connected successfully!` };
    }
    return { ok: false, message: `${preset.shortName} ne empty response bheja.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Connection failed.' };
  }
}
