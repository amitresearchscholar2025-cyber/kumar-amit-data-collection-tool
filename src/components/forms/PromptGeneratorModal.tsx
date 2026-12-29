import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Edit3,
  ExternalLink,
  KeyRound,
  Loader2,
  PlugZap,
  Plus,
  Sparkles,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {
  generateQuestionnaireFromPrompt,
  type GeneratedQuestionnaireDraft,
} from '../../lib/promptGenerator';
import {
  AI_PROVIDER_PRESETS,
  buildExternalAiBridgePrompt,
  generateQuestionnaireWithAi,
  getActiveApiKey,
  loadAiConfig,
  parseAiQuestionnaireOutput,
  saveAiConfig,
  testAiProviderConnection,
  type AiConfig,
  type AiProviderId,
} from '../../lib/aiQuestionnaire';
import type { QuestionDef, QuestionType } from '../../types';
import { generateId } from '../../lib/security';
import { slugifyVariableName } from '../../lib/logic';
import { QUESTION_TYPE_CATALOG } from '../../data/presets';
import { Modal } from '../ui/Common';

type GeneratorTab = 'bridge' | 'direct_ai' | 'offline';

const EXAMPLE_PROMPT_HI =
  'मुझे सीतापुर जिले में ग्रामीण पशुपालन एवं ग्रामीण विकास के अध्ययन के लिए एक वैज्ञानिक प्रश्नावली तैयार करनी है। इसमें परिवार की सामाजिक-आर्थिक स्थिति, गाय, भैंस, बकरी, पशुओं की संख्या, दुग्ध उत्पादन, पशुपालन से आय, पशु चिकित्सा सुविधाएँ, सरकारी योजनाएँ और ग्रामीण आजीविका से संबंधित प्रश्न शामिल हों।';

const EXAMPLE_PROMPT_URBAN =
  'Create a field survey in Lucknow covering commute time, vehicle type, noise level in dB, mask usage, and respiratory issues.';

const EXAMPLE_PROMPT_SHORT_HGL =
  'Sirf 5 sawal: gaon ka naam, kisan ki umar, fasal ka naam, kya aapke paas tractor hai, varshik aay';

const PROVIDER_ORDER: AiProviderId[] = ['gemini', 'groq', 'openai', 'openrouter', 'custom'];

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
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => loadAiConfig());
  const [tab, setTab] = useState<GeneratorTab>(() => {
    const initial = loadAiConfig();
    return getActiveApiKey(initial) ? 'direct_ai' : 'bridge';
  });
  const [prompt, setPrompt] = useState('');
  const [aiReplyPaste, setAiReplyPaste] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [draft, setDraft] = useState<GeneratedQuestionnaireDraft | null>(null);
  const [includeStandardMeta, setIncludeStandardMeta] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activePreset = AI_PROVIDER_PRESETS[aiConfig.provider];
  const activeKey = getActiveApiKey(aiConfig);

  const bridgePromptText = useMemo(
    () => (prompt.trim() ? buildExternalAiBridgePrompt(prompt, includeStandardMeta) : ''),
    [prompt, includeStandardMeta]
  );

  const updateAiConfig = (next: AiConfig) => {
    setAiConfig(next);
    saveAiConfig(next);
    setTestResult(null);
    setErrorMsg(null);
  };

  const handleProviderSelect = (provider: AiProviderId) => {
    updateAiConfig({ ...aiConfig, provider });
  };

  const handleKeyChange = (val: string) => {
    updateAiConfig({
      ...aiConfig,
      keys: { ...aiConfig.keys, [aiConfig.provider]: val },
    });
  };

  const handleModelChange = (val: string) => {
    updateAiConfig({
      ...aiConfig,
      models: { ...aiConfig.models, [aiConfig.provider]: val },
    });
  };

  const handlePromptChange = (val: string) => {
    setPrompt(val);
    if (draft) setDraft(null);
    if (warning) setWarning(null);
    if (errorMsg) setErrorMsg(null);
    if (copiedPrompt) setCopiedPrompt(false);
  };

  const handleCopyBridgePrompt = async () => {
    if (!bridgePromptText) {
      setErrorMsg('Pehle apni questionnaire requirement upar likhein.');
      return;
    }
    setErrorMsg(null);
    try {
      await navigator.clipboard.writeText(bridgePromptText);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 3500);
    } catch {
      // Fallback for restricted WebViews
      const ta = document.createElement('textarea');
      ta.value = bridgePromptText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 3500);
    }
  };

  const handleTestConnection = async () => {
    setTestingKey(true);
    setTestResult(null);
    setErrorMsg(null);
    try {
      const res = await testAiProviderConnection(aiConfig);
      setTestResult(res);
    } finally {
      setTestingKey(false);
    }
  };

  const handleGenerateDirectAi = async () => {
    const clean = prompt.trim();
    if (!clean) return;
    setErrorMsg(null);
    setWarning(null);
    setGenerating(true);
    try {
      const aiDraft = await generateQuestionnaireWithAi(clean, aiConfig, {
        includeStandardMeta,
      });
      setDraft(aiDraft);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed.';
      setErrorMsg(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleImportBridgeReply = () => {
    const reply = aiReplyPaste.trim();
    if (!reply) {
      setErrorMsg('Pehle ChatGPT / Gemini ka jawab neeche box mein paste karein.');
      return;
    }
    setErrorMsg(null);
    setWarning(null);
    try {
      const imported = parseAiQuestionnaireOutput(reply, prompt || reply, {
        modeUsed: 'ai_bridge',
        providerLabel: 'ChatGPT / Gemini Bridge',
        allowPlainTextFallback: true,
        includeStandardMeta,
      });
      setDraft(imported);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Paste kiye gaye text ko parse nahi kar paaye.');
    }
  };

  const handleGenerateOffline = () => {
    const clean = prompt.trim();
    if (!clean) return;
    setErrorMsg(null);
    setWarning(null);
    const result = generateQuestionnaireFromPrompt(clean, { includeStandardMeta });
    setDraft(result);
  };

  const handlePrimaryAction = () => {
    if (tab === 'direct_ai') void handleGenerateDirectAi();
    else if (tab === 'bridge') handleImportBridgeReply();
    else handleGenerateOffline();
  };

  const primaryDisabled =
    generating ||
    (tab === 'direct_ai' && !prompt.trim()) ||
    (tab === 'bridge' && !aiReplyPaste.trim()) ||
    (tab === 'offline' && !prompt.trim());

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
      setAiReplyPaste('');
      setDraft(null);
      setWarning(null);
      setErrorMsg(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(null);
    setWarning(null);
    setErrorMsg(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Questionnaire Using AI / Prompt"
      subtitle="Connect ChatGPT, Google Gemini, Groq, OpenRouter — OR use the 100% Free Copy-Paste Bridge (no API key needed!). Always saves ONLY as a Draft."
      size="xl"
      footer={
        draft ? (
          <>
            <button type="button" className="ka-btn-secondary" onClick={handleReset}>
              <Edit3 className="w-4 h-4" />
              Back to Prompt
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
            {tab === 'direct_ai' && !activeKey && aiConfig.provider !== 'custom' ? (
              <button
                type="button"
                className="ka-btn-secondary"
                onClick={() => setTab('bridge')}
              >
                <ClipboardCopy className="w-4 h-4" />
                Use Free Bridge (No Key)
              </button>
            ) : null}
            <button
              type="button"
              disabled={primaryDisabled}
              onClick={handlePrimaryAction}
              className="ka-btn-primary"
            >
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {generating
                ? `Generating via ${activePreset.shortName}…`
                : tab === 'direct_ai'
                  ? `Generate Exact Form (${activePreset.shortName})`
                  : tab === 'bridge'
                    ? 'Import Exact Questionnaire'
                    : 'Generate Offline Preview'}
            </button>
          </>
        )
      }
    >
      {!draft ? (
        <div className="space-y-4">
          {/* Mode Tabs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => {
                setTab('bridge');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${
                tab === 'bridge'
                  ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              Free ChatGPT / Gemini Bridge
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('direct_ai');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${
                tab === 'direct_ai'
                  ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              Direct AI (API Key)
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('offline');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${
                tab === 'offline'
                  ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              Offline Parser
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div>{errorMsg}</div>
                {tab === 'direct_ai' && (
                  <button
                    type="button"
                    className="underline font-semibold"
                    onClick={() => {
                      setErrorMsg(null);
                      setTab('bridge');
                    }}
                  >
                    Switch to Free ChatGPT / Gemini Copy-Paste Bridge →
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Direct AI Provider Connection Panel */}
          {tab === 'direct_ai' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {PROVIDER_ORDER.map((id) => {
                  const p = AI_PROVIDER_PRESETS[id];
                  const hasKey = Boolean((aiConfig.keys[id] || '').trim());
                  const selected = aiConfig.provider === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleProviderSelect(id)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition ${
                        selected
                          ? 'bg-brand-600 text-white border-brand-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-brand-400'
                      }`}
                    >
                      <span>{p.shortName}</span>
                      <span
                        className={`text-[9.5px] px-1.5 py-0.5 rounded font-semibold ${
                          selected
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {hasKey ? 'KEY SET' : p.badge}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="text-[11.5px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <span>{activePreset.helperText}</span>
                {activePreset.keyUrl && (
                  <a
                    href={activePreset.keyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-brand-700 dark:text-brand-400 font-semibold underline shrink-0"
                  >
                    Get {activePreset.shortName} Key
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {aiConfig.provider === 'custom' && (
                <div>
                  <label className="ka-label text-[11px]">Base URL (OpenAI-compatible)</label>
                  <input
                    type="text"
                    className="ka-input py-1.5 text-xs"
                    value={aiConfig.customBaseUrl}
                    onChange={(e) => updateAiConfig({ ...aiConfig, customBaseUrl: e.target.value })}
                    placeholder="https://api.deepseek.com/v1"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="md:col-span-2">
                  <label className="ka-label text-[11px] flex items-center gap-1">
                    <KeyRound className="w-3 h-3 text-brand-600" />
                    {activePreset.shortName} API Key (Stored ONLY in your browser)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="password"
                      className="ka-input py-1.5 text-xs flex-1"
                      value={aiConfig.keys[aiConfig.provider] || ''}
                      onChange={(e) => handleKeyChange(e.target.value)}
                      placeholder={activePreset.keyPlaceholder}
                      autoComplete="off"
                    />
                    {activeKey && (
                      <button
                        type="button"
                        className="ka-btn-secondary py-1.5 px-2.5 text-xs"
                        onClick={() => handleKeyChange('')}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label className="ka-label text-[11px]">Model</label>
                  <input
                    type="text"
                    list={`models-${aiConfig.provider}`}
                    className="ka-input py-1.5 text-xs"
                    value={aiConfig.models[aiConfig.provider] ?? activePreset.defaultModel}
                    onChange={(e) => handleModelChange(e.target.value)}
                    placeholder={activePreset.defaultModel}
                  />
                  <datalist id={`models-${aiConfig.provider}`}>
                    {activePreset.suggestedModels.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={testingKey || (!activeKey && aiConfig.provider !== 'custom')}
                  onClick={handleTestConnection}
                  className="ka-btn-secondary py-1 px-2.5 text-xs"
                >
                  {testingKey ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="w-3.5 h-3.5" />
                  )}
                  Test Connection
                </button>
                {testResult && (
                  <span
                    className={`text-xs font-medium flex items-center gap-1 ${
                      testResult.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    {testResult.message}
                  </span>
                )}
              </div>
              <p className="text-[10.5px] text-slate-500">
                Privacy: Your API key stays strictly inside this device&apos;s local storage — it is never uploaded to our servers or Firestore. Direct AI works automatically with one click once a key is added.
              </p>
            </div>
          )}

          {/* Prompt Textarea (shared across all 3 modes) */}
          <div>
            <label className="ka-label">
              {tab === 'bridge'
                ? 'Step 1: Describe your exact questionnaire (Hindi, English, or Hinglish)'
                : 'Describe your exact questionnaire (Hindi, English, or Hinglish)'}
            </label>
            <textarea
              className="ka-textarea min-h-[115px] text-sm"
              value={prompt}
              onChange={(e) => handlePromptChange(e.target.value)}
              placeholder="उदाहरण: मुझे सीतापुर जिले में ग्रामीण पशुपालन पर 12 सवालों की प्रश्नावली चाहिए जिसमें गाय, भैंस, बकरी की संख्या, दूध उत्पादन, आय, टीकाकरण (हाँ/नहीं), और सरकारी योजनाएँ शामिल हों..."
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
                Unchecked = strictly ONLY the questions written in your prompt.
              </span>
            </span>
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ka-btn-secondary text-xs py-1"
              onClick={() => handlePromptChange(EXAMPLE_PROMPT_HI)}
            >
              <Plus className="w-3 h-3" />
              Sitapur Livestock (Hindi)
            </button>
            <button
              type="button"
              className="ka-btn-secondary text-xs py-1"
              onClick={() => handlePromptChange(EXAMPLE_PROMPT_URBAN)}
            >
              <Plus className="w-3 h-3" />
              Urban Traffic & Health (English)
            </button>
            <button
              type="button"
              className="ka-btn-secondary text-xs py-1"
              onClick={() => handlePromptChange(EXAMPLE_PROMPT_SHORT_HGL)}
            >
              <Plus className="w-3 h-3" />
              Short 5 Questions (Hinglish)
            </button>
          </div>

          {/* Step 2 & 3 for Zero-Key Free ChatGPT / Gemini Bridge */}
          {tab === 'bridge' && (
            <div className="rounded-xl border border-brand-200 dark:border-brand-900 bg-brand-50/50 dark:bg-brand-950/20 p-3.5 space-y-3">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-brand-900 dark:text-brand-200">
                  Step 2: Copy Ready AI Prompt &amp; paste in free ChatGPT / Gemini / Claude (0 API key needed!)
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!prompt.trim()}
                    onClick={handleCopyBridgePrompt}
                    className="ka-btn-primary py-1.5 text-xs"
                  >
                    {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                    {copiedPrompt ? 'Copied! Paste in ChatGPT / Gemini' : 'Copy Ready AI Prompt'}
                  </button>
                  <a
                    href="https://chatgpt.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="ka-btn-secondary py-1.5 text-xs"
                  >
                    Open ChatGPT
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href="https://gemini.google.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="ka-btn-secondary py-1.5 text-xs"
                  >
                    Open Gemini
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="space-y-1">
                <label className="ka-label text-xs text-brand-900 dark:text-brand-200">
                  Step 3: Paste ChatGPT / Gemini&apos;s JSON reply (or plain questions) below
                </label>
                <textarea
                  className="ka-textarea min-h-[115px] text-xs font-mono"
                  value={aiReplyPaste}
                  onChange={(e) => {
                    setAiReplyPaste(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder={'Paste the JSON output from ChatGPT / Gemini / Claude here…\n{\n  "title": "...",\n  "sections": [ ... ]\n}'}
                />
              </div>
            </div>
          )}

          {tab === 'offline' && (
            <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-3 text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
              <strong>100% Offline &amp; Free Parser:</strong> Internet ya API key ke bina chalta hai. Behtar exact result ke liye comma-separated ya numbered list (<code>1. ...</code>) aur bracket mein options (<code>Crop (Wheat/Rice)</code>) likhein. Complex AI reasoning ke liye upar <strong>Free ChatGPT / Gemini Bridge</strong> ya <strong>Direct AI</strong> tab use karein.
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {warning && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          )}

          {draft.notes && draft.notes.length > 0 && (
            <div className="rounded-lg bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 px-3 py-2 text-[11px] text-sky-900 dark:text-sky-200 space-y-0.5">
              {draft.notes.map((n, ni) => (
                <div key={ni}>• {n}</div>
              ))}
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
                  draft.modeUsed === 'prompt_parser'
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-purple-50 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300'
                }`}
              >
                {draft.providerLabel ||
                  (draft.modeUsed === 'gemini_ai'
                    ? 'Gemini AI'
                    : draft.modeUsed === 'ai_bridge'
                      ? 'ChatGPT / Gemini Bridge'
                      : draft.modeUsed === 'ai_provider'
                        ? 'Direct AI'
                        : 'Offline Prompt Parser')}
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
                              <span
                                className="truncate max-w-xs"
                                title={q.options.map((o) => o.label).join(', ')}
                              >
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
