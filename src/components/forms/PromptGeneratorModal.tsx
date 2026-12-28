import React, { useState } from 'react';
import { Check, Edit3, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  generateQuestionnaireFromPrompt,
  type GeneratedQuestionnaireDraft,
} from '../../lib/promptGenerator';
import type { QuestionDef, QuestionType } from '../../types';
import { QUESTION_TYPE_CATALOG } from '../../data/presets';
import { Modal } from '../ui/Common';

const EXAMPLE_PROMPT_HI =
  'मुझे सीतापुर जिले में ग्रामीण पशुपालन एवं ग्रामीण विकास के अध्ययन के लिए एक वैज्ञानिक प्रश्नावली तैयार करनी है। इसमें परिवार की सामाजिक-आर्थिक स्थिति, गाय, भैंस, बकरी, पशुओं की संख्या, दुग्ध उत्पादन, पशुपालन से आय, पशु चिकित्सा सुविधाएँ, सरकारी योजनाएँ और ग्रामीण आजीविका से संबंधित प्रश्न शामिल हों।';

const EXAMPLE_PROMPT_EN =
  'Create a PhD field survey questionnaire for agricultural geography and water resources in Barabanki district covering household socio-economic status, landholding, crop pattern, irrigation sources, groundwater depletion, climate change impact, and government schemes.';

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
  const [saving, setSaving] = useState(false);

  const handleGenerate = () => {
    if (!prompt.trim()) return;
    const result = generateQuestionnaireFromPrompt(prompt);
    setDraft(result);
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

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await onSaveDraft(draft);
      setPrompt('');
      setDraft(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Questionnaire Using Prompt"
      subtitle="Zero-cost offline Hindi / English / Hinglish questionnaire generator. Always previews first and saves ONLY as a Draft."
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
              disabled={!prompt.trim()}
              onClick={handleGenerate}
              className="ka-btn-primary"
            >
              <Sparkles className="w-4 h-4" />
              Generate Preview
            </button>
          </>
        )
      }
    >
      {!draft ? (
        <div className="space-y-4">
          <div>
            <label className="ka-label">Describe your research questionnaire (Hindi, English, or Hinglish)</label>
            <textarea
              className="ka-textarea min-h-[140px] text-sm"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="उदाहरण: मुझे सीतापुर जिले में ग्रामीण पशुपालन एवं ग्रामीण विकास के अध्ययन के लिए एक वैज्ञानिक प्रश्नावली तैयार करनी है..."
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Quick Example Prompts:</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1.5"
                onClick={() => setPrompt(EXAMPLE_PROMPT_HI)}
              >
                <Plus className="w-3.5 h-3.5" />
                Sitapur Livestock Survey (Hindi)
              </button>
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1.5"
                onClick={() => setPrompt(EXAMPLE_PROMPT_EN)}
              >
                <Plus className="w-3.5 h-3.5" />
                Agriculture & Water Resources (English)
              </button>
            </div>
          </div>

          <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-3 text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
            <strong>100% Free & Offline:</strong> Runs locally inside your browser using structured geography research blueprints — no paid AI API key or internet required. Automatically detects study area, sections, field types, repeating groups, conditional/skip logic, and Hindi/English labels.
          </div>
        </div>
      ) : (
        <div className="space-y-4">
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
              {draft.studyAreaDetected && (
                <span className="ka-badge bg-emerald-50 text-emerald-700">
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
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{sec.title}</div>
                      {sec.titleHi && <div className="text-xs text-slate-500">{sec.titleHi}</div>}
                    </div>
                    <span className="text-xs text-slate-500">{secQs.length} items</span>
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
                            {q.condition && (
                              <span className="ka-badge bg-amber-50 text-amber-800">
                                Conditional Logic
                              </span>
                            )}
                            {q.options && q.options.length > 0 && (
                              <span>{q.options.length} options</span>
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
