import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  generateQuestionnaireFromPrompt,
  generateQuestionnaireWithGemini,
  type GeneratedQuestionnaireDraft,
} from '../../lib/promptGenerator';
import type { QuestionDef, QuestionType } from '../../types';
import { generateId } from '../../lib/security';
import { slugifyVariableName } from '../../lib/logic';
import { QUESTION_TYPE_CATALOG } from '../../data/presets';
import { Modal } from '../ui/Common';

const GEMINI_KEY_STORAGE = 'kumaramit_gemini_api_key';

const EXAMPLE_PROMPT_HI =
  'मुझे सीतापुर जिले में ग्रामीण पशुपालन एवं ग्रामीण विकास के अध्ययन के लिए एक वैज्ञानिक प्रश्नावली तैयार करनी है। इसमें परिवार की सामाजिक-आर्थिक स्थिति, गाय, भैंस, बकरी, पशुओं की संख्या, दुग्ध उत्पादन, पशुपालन से आय, पशु चिकित्सा सुविधाएँ, सरकारी योजनाएँ और ग्रामीण आजीविका से संबंधित प्रश्न शामिल हों।';

const EXAMPLE_PROMPT_URBAN =
  'Create a field survey in Lucknow covering commute time, vehicle type, noise level in dB, mask usage, and respiratory issues.';

const EXAMPLE_PROMPT_SHORT_HGL =
  'Sirf 5 sawal: gaon ka naam, kisan ki umar, fasal ka naam, kya aapke paas tractor hai, varshik aay';

interface PromptGeneratorModalProps {
  open: boolean;
  onClose: () => void;
  onSaveDraft: (draft: GeneratedQuestionnaireDraft) => Promise<void>;
}

export const PromptGeneratorModal: React.FC<PromptGeneratorModalProps> = ({
  open,
  onClose,
  onSaveDraft,
}) => {
  const [prompt, setPrompt] = useState('');
  const [draft, setDraft] = useState<GeneratedQuestionnaireDraft | null>(null);
  const [includeStandardMeta, setIncludeStandardMeta] = useState(false);
  const [showAiOptions, setShowAiOptions] = useState(false);
  const [geminiApiKey, setGeminiApiKey] = useState(() => {
    try {
      return localStorage.getItem(GEMINI_KEY_STORAGE) || '';
    } catch {
      return '';
    }
  });
  const [generating, setGenerating] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handlePromptChange = (val: string) => {
    setPrompt(val);
    if (draft) setDraft(null);
    if (warning) setWarning(null);
  };

  const persistGeminiKey = (val: string) => {
    setGeminiApiKey(val);
    try {
      if (val.trim()) localStorage.setItem(GEMINI_KEY_STORAGE, val.trim());
      else localStorage.removeItem(GEMINI_KEY_STORAGE);
    } catch {
      // ignore storage quota errors
    }
  };

  const handleGenerate = async () => {
    const clean = prompt.trim();
    if (!clean) return;
    setWarning(null);
    setGenerating(true);
    try {
      const key = geminiApiKey.trim();
      if (key) {
        try {
          const aiDraft = await generateQuestionnaireWithGemini(clean, key);
          setDraft(aiDraft);
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gemini request failed';
          setWarning(`Optional Gemini AI unavailable (${msg}). Built strictly from your prompt using the free offline parser instead.`);
        }
      }
      const result = generateQuestionnaireFromPrompt(clean, { includeStandardMeta });
      setDraft(result);
    } finally {
      setGenerating(false);
    }
  };

  const updateQuestion = (qId: string, patch: Partial<QuestionDef>) => {
    if (!draft) return;
    setDraft({
      ...draft,
      questions: draft.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)),
    });
  };

  const deleteQuestion = (qId: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      questions: draft.questions.filter((q) => q.id !== qId),
    });
  };

  const addQuestionToSection = (sectionId: string) => {
    if (!draft) return;
    const secQs = draft.questions.filter((q) => q.sectionId === sectionId);
    const used = new Set(draft.questions.map((q) => q.variableName));
    let n = draft.questions.length + 1;
    let varName = `custom_q_${n}`;
    while (used.has(varName)) {
      n += 1;
      varName = slugifyVariableName(`custom_q_${n}`);
    }
    const newQ: QuestionDef = {
      id: generateId('q'),
      sectionId,
      order: secQs.length,
      type: 'short_text',
      variableName: varName,
      exportColumnName: varName,
      label: 'New Question',
      required: false,
    };
    setDraft({
      ...draft,
      questions: [...draft.questions, newQ],
    });
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await onSaveDraft(draft);
      setPrompt('');
      setDraft(null);
      setWarning(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(null);
    setWarning(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Questionnaire Using Prompt"
      subtitle="Builds ONLY what you write in your prompt (Hindi, English, or Hinglish). Always previews first and saves ONLY as a Draft."
      size="xl"
      footer={
        draft ? (
          <>
            <button type="button" className="ka-btn-secondary" onClick={handleReset}>
              <Edit3 className="w-4 h-4" />
              Edit Prompt
            </button>
            <button type="button" className="ka-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || draft.questions.length === 0}
              onClick={handleSave}
              className="ka-btn-primary"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Saving Draft…' : 'Save as Draft & Open in Builder'}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="ka-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!prompt.trim() || generating}
              onClick={handleGenerate}
              className="ka-btn-primary"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {generating ? 'Generating…' : 'Generate Preview'}
            </button>
          </>
        )
      }
    >
      {!draft ? (
        <div className="space-y-4">
          <div>
            <label className="ka-label">
              Write exact questions or topics (comma-separated, numbered list, or sentence)
            </label>
            <textarea
              className="ka-textarea min-h-[140px] text-sm"
              value={prompt}
              onChange={(e) => handlePromptChange(e.target.value)}
              placeholder={
                'Example 1: Sirf 5 sawal: gaon ka naam, kisan ki umar, fasal ka naam, kya aapke paas tractor hai, varshik aay\n\nExample 2:\n1. Respondent village name\n2. Daily commute time (minutes)\n3. Primary vehicle (Walk/Bike/Car/Bus)\n4. Noise level in dB'
              }
              autoFocus
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={includeStandardMeta}
              onChange={(e) => setIncludeStandardMeta(e.target.checked)}
            />
            <span>
              <strong>Also add standard Respondent Name / Age / Gender / GPS / Consent fields</strong>
              <span className="block text-[11px] text-slate-500">
                Leave unchecked to generate strictly ONLY the questions written in your prompt.
              </span>
            </span>
          </label>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Try 3 Different Example Prompts:</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1.5"
                onClick={() => handlePromptChange(EXAMPLE_PROMPT_HI)}
              >
                <Plus className="w-3.5 h-3.5" />
                Sitapur Livestock (Hindi)
              </button>
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1.5"
                onClick={() => handlePromptChange(EXAMPLE_PROMPT_URBAN)}
              >
                <Plus className="w-3.5 h-3.5" />
                Urban Traffic & Health (English)
              </button>
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1.5"
                onClick={() => handlePromptChange(EXAMPLE_PROMPT_SHORT_HGL)}
              >
                <Plus className="w-3.5 h-3.5" />
                Short Exact 5 Questions (Hinglish)
              </button>
            </div>
          </div>

          {/* Optional Gemini Free Tier API Key */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAiOptions((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <span className="flex items-center gap-2">
                <KeyRound className="w-3.5 h-3.5 text-brand-600" />
                Optional: Free Google Gemini API Key (Not Required)
                {geminiApiKey.trim() && (
                  <span className="ka-badge bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px]">
                    Key Saved Locally
                  </span>
                )}
              </span>
              {showAiOptions ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showAiOptions && (
              <div className="p-3.5 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <p>
                  By default, the built-in offline parser runs 100% free without any API key or internet. If you want deeper natural-language AI generation, you can optionally paste your own free Google AI Studio (Gemini) API key — it is stored only in this browser&apos;s local storage.
                </p>
                <div className="flex gap-2">
                  <input
                    type="password"
                    className="ka-input py-1.5 text-xs flex-1"
                    value={geminiApiKey}
                    onChange={(e) => persistGeminiKey(e.target.value)}
                    placeholder="AIza... (optional)"
                    autoComplete="off"
                  />
                  {geminiApiKey && (
                    <button
                      type="button"
                      className="ka-btn-secondary py-1.5 text-xs"
                      onClick={() => persistGeminiKey('')}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-3 text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
            <strong>Strictly Prompt-Faithful (100% Free & Offline):</strong> No fixed templates or unrelated questions are injected. Tip: You can put options inside brackets like <code>Fuel (LPG/Wood/Solar)</code> or type a numbered list — the generator preserves your exact wording, language, and order.
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {warning && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          )}

          {/* Editable Title */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-900/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <div>
              <label className="ka-label">Questionnaire Title (English)</label>
              <input
                type="text"
                className="ka-input"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </div>
            <div>
              <label className="ka-label">Questionnaire Title (Hindi)</label>
              <input
                type="text"
                className="ka-input"
                value={draft.titleHi}
                onChange={(e) => setDraft({ ...draft, titleHi: e.target.value })}
              />
            </div>
            <div className="md:col-span-2 flex flex-wrap gap-1.5 text-[11px]">
              <span className="ka-badge bg-brand-50 text-brand-700">
                Draft Preview (Not Published)
              </span>
              <span
                className={`ka-badge ${
                  draft.modeUsed === 'gemini_ai'
                    ? 'bg-purple-50 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300'
                    : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                }`}
              >
                {draft.modeUsed === 'gemini_ai' ? 'Gemini AI' : 'Prompt-Faithful Parser'}
              </span>
              {draft.studyAreaDetected && (
                <span className="ka-badge bg-sky-50 text-sky-700">
                  Study Area: {draft.studyAreaDetected}
                </span>
              )}
              <span className="ka-badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {draft.sections.length} Sections • {draft.questions.length} Questions
              </span>
            </div>
          </div>

          <div className="space-y-4 max-h-[52vh] overflow-y-auto pr-1">
            {draft.sections.map((sec) => {
              const secQs = draft.questions.filter((q) => q.sectionId === sec.id);
              return (
                <div key={sec.id} className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800/70 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <input
                        type="text"
                        className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:underline"
                        value={sec.title}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            sections: draft.sections.map((s) =>
                              s.id === sec.id ? { ...s, title: e.target.value } : s
                            ),
                          })
                        }
                      />
                      {sec.titleHi && <div className="text-xs text-slate-500 truncate">{sec.titleHi}</div>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs text-slate-500">{secQs.length} items</span>
                      <button
                        type="button"
                        className="ka-btn-secondary py-1 px-2 text-[11px]"
                        onClick={() => addQuestionToSection(sec.id)}
                      >
                        <Plus className="w-3 h-3" />
                        Add Question
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {secQs.map((q) => (
                      <div key={q.id} className="p-3 flex flex-col sm:flex-row sm:items-start gap-2.5">
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <input
                            type="text"
                            className="ka-input py-1 text-xs font-medium"
                            value={q.label}
                            onChange={(e) => updateQuestion(q.id, { label: e.target.value })}
                          />
                          {q.labelHi !== undefined && (
                            <input
                              type="text"
                              className="ka-input py-1 text-xs text-slate-600 dark:text-slate-300"
                              value={q.labelHi || ''}
                              onChange={(e) => updateQuestion(q.id, { labelHi: e.target.value })}
                              placeholder="Hindi label"
                            />
                          )}
                          <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-500">
                            <span className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                              {q.variableName}
                            </span>
                            {q.unit && (
                              <span className="ka-badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                Unit: {q.unit}
                              </span>
                            )}
                            {q.condition && (
                              <span className="ka-badge bg-amber-50 text-amber-800">
                                Conditional Logic
                              </span>
                            )}
                            {q.options && q.options.length > 0 && (
                              <span className="truncate max-w-xs" title={q.options.map((o) => o.label).join(', ')}>
                                {q.options.length} options: {q.options.map((o) => o.label).join(', ')}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <select
                            className="ka-select py-1 text-xs w-36"
                            value={q.type}
                            onChange={(e) => updateQuestion(q.id, { type: e.target.value as QuestionType })}
                          >
                            {QUESTION_TYPE_CATALOG.map((qt) => (
                              <option key={qt.type} value={qt.type}>
                                {qt.label}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1 text-[11px] whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={q.required}
                              onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
                            />
                            Req
                          </label>
                          <button
                            type="button"
                            className="ka-btn-ghost p-1 text-red-600"
                            onClick={() => deleteQuestion(q.id)}
                            title="Remove question"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Modal>
  );
};
