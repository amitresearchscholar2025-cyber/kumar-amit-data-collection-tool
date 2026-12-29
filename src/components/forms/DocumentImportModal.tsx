import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  convertUploadedFileToQuestionnaire,
  parseRawTextToQuestionnaire,
  type ConversionResult,
  type PdfReadMode,
} from '../../lib/documentConverter';
import type { QuestionDef, QuestionType } from '../../types';
import { QUESTION_TYPE_CATALOG } from '../../data/presets';
import { Modal } from '../ui/Common';

interface DocumentImportModalProps {
  open: boolean;
  onClose: () => void;
  onSaveDraft: (result: ConversionResult) => Promise<void>;
}

export const DocumentImportModal: React.FC<DocumentImportModalProps> = ({
  open,
  onClose,
  onSaveDraft,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [pdfMode, setPdfMode] = useState<PdfReadMode>('auto');
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [pastedTitle, setPastedTitle] = useState('Pasted Research Questionnaire');
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [saving, setSaving] = useState(false);

  const handleFile = async (file: File | undefined, overridePdfMode?: PdfReadMode) => {
    if (!file) return;
    setLastFile(file);
    setError(null);
    setResult(null);
    const chosenMode = overridePdfMode || pdfMode;
    setProgress(
      chosenMode === 'ocr' && /\.pdf$/i.test(file.name)
        ? `Re-reading "${file.name}" with High-Accuracy Hindi+English OCR…`
        : `Reading "${file.name}"…`
    );
    try {
      const converted = await convertUploadedFileToQuestionnaire(
        file,
        (msg) => setProgress(msg),
        { pdfMode: chosenMode }
      );
      setResult(converted);
    } catch (err) {
      setError((err as Error).message || 'Could not parse uploaded file.');
    } finally {
      setProgress(null);
    }
  };

  const handleParsePaste = () => {
    if (!pastedText.trim()) return;
    setError(null);
    const converted = parseRawTextToQuestionnaire(
      pastedText,
      `${pastedTitle.trim() || 'Pasted Questionnaire'}.txt`,
      'paste',
      [{ pageNumber: 1, text: pastedText }],
      false,
      'text/plain',
      new Blob([pastedText]).size
    );
    setResult(converted);
  };

  const updateQuestion = (qId: string, patch: Partial<QuestionDef>) => {
    if (!result) return;
    setResult({
      ...result,
      questions: result.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)),
    });
  };

  const deleteQuestion = (qId: string) => {
    if (!result) return;
    setResult({
      ...result,
      questions: result.questions.filter((q) => q.id !== qId),
    });
  };

  const mergeIntoPreviousAsOption = (qId: string) => {
    if (!result) return;
    const idx = result.questions.findIndex((q) => q.id === qId);
    if (idx <= 0) return;
    const item = result.questions[idx];
    const prev = result.questions[idx - 1];
    const optLabel = item.label.replace(/^(?:\(?[a-zA-Z0-9कखगघङचछजझ]+\)?[.)\-:]|\[\s*[xX✓✔]?\s*\]|[☐☑○●□■▪•✓✔\-*])\s*/, '').trim() || item.label.trim();
    const prevOpts = prev.options ? [...prev.options] : [];
    const code = `opt_${prevOpts.length + 1}`;
    prevOpts.push({ code, label: optLabel });
    const nextType: QuestionType =
      prev.type === 'multiple_choice' || /select all|tick all|multiple|एक से अधिक|सभी चुनें/i.test(prev.label)
        ? 'multiple_choice'
        : 'single_choice';
    const nextQuestions = result.questions
      .filter((q) => q.id !== qId)
      .map((q) =>
        q.id === prev.id
          ? { ...q, type: nextType, options: prevOpts, reviewRequired: false, uncertainReason: undefined }
          : q
      );
    setResult({ ...result, questions: nextQuestions });
  };

  const splitIntoNewSection = (qId: string) => {
    if (!result) return;
    const idx = result.questions.findIndex((q) => q.id === qId);
    if (idx < 0) return;
    const target = result.questions[idx];
    const cleanSecTitle = target.label.replace(/[:।]+$/, '').trim() || `Section ${result.sections.length + 1}`;
    const newSecId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const prevSecIdx = result.sections.findIndex((s) => s.id === target.sectionId);
    const nextSections = [...result.sections];
    nextSections.splice(Math.max(0, prevSecIdx + 1), 0, {
      id: newSecId,
      title: cleanSecTitle,
      order: nextSections.length,
    });
    const reorderedSections = nextSections.map((s, i) => ({ ...s, order: i }));

    // Move this item (if it's info_text, remove the heading item itself; else move it & subsequent items in the old section)
    const oldSecId = target.sectionId;
    const isHeadingOnly = target.type === 'info_text';
    const nextQuestions: QuestionDef[] = [];
    let movedIntoNew = false;
    for (let i = 0; i < result.questions.length; i++) {
      const q = result.questions[i];
      if (i === idx) {
        movedIntoNew = true;
        if (isHeadingOnly) continue; // Heading became section title!
        nextQuestions.push({ ...q, sectionId: newSecId, order: 0 });
        continue;
      }
      if (movedIntoNew && q.sectionId === oldSecId) {
        nextQuestions.push({ ...q, sectionId: newSecId });
      } else {
        nextQuestions.push(q);
      }
    }
    setResult({
      ...result,
      sections: reorderedSections.filter((s) => nextQuestions.some((q) => q.sectionId === s.id)),
      questions: nextQuestions,
    });
  };

  const updateSectionTitle = (secId: string, title: string) => {
    if (!result) return;
    setResult({
      ...result,
      sections: result.sections.map((s) => (s.id === secId ? { ...s, title } : s)),
    });
  };

  const handleSave = async () => {
    if (!result) return;
    setSaving(true);
    try {
      await onSaveDraft(result);
      setResult(null);
      setPastedText('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload Questionnaire & Convert to Digital Form"
      subtitle="Supports PDF (exact Devanagari matra/spacing + High-Accuracy Hindi OCR), DOCX, XLSX, XLS, CSV, TXT, and Copy-Paste."
      size="xl"
      footer={
        result ? (
          <>
            {lastFile && /\.pdf$/i.test(lastFile.name) && (
              <button
                type="button"
                className="ka-btn-secondary"
                disabled={Boolean(progress)}
                onClick={() => {
                  setPdfMode('ocr');
                  void handleFile(lastFile, 'ocr');
                }}
                title="Re-read every PDF page visually using High-Accuracy Hindi+English OCR (fixes broken matras/pai/spacing)"
              >
                <FileText className="w-4 h-4 text-amber-600" />
                Re-read with Hindi OCR
              </button>
            )}
            <button
              type="button"
              className="ka-btn-secondary"
              onClick={() => {
                setResult(null);
                setError(null);
              }}
            >
              Upload Different File
            </button>
            <button type="button" className="ka-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || result.questions.length === 0}
              onClick={handleSave}
              className="ka-btn-primary"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Saving Draft & Original File…' : 'Save Draft + Store Original Document'}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="ka-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            {mode === 'paste' && (
              <button
                type="button"
                disabled={!pastedText.trim()}
                onClick={handleParsePaste}
                className="ka-btn-primary"
              >
                <FileText className="w-4 h-4" />
                Convert & Preview
              </button>
            )}
          </>
        )
      }
    >
      {!result ? (
        <div className="space-y-4">
          <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <button
              type="button"
              onClick={() => setMode('file')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-2 ${
                mode === 'file'
                  ? 'bg-brand-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Upload className="w-4 h-4" />
              Upload File (PDF / DOCX / Excel / CSV / TXT)
            </button>
            <button
              type="button"
              onClick={() => setMode('paste')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-2 ${
                mode === 'paste'
                  ? 'bg-brand-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <ClipboardPaste className="w-4 h-4" />
              Copy-Paste Text
            </button>
          </div>

          {mode === 'file' ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    PDF Reading Mode (Hindi Matra &amp; Spacing Accuracy)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      ['auto', 'Auto (Best)'],
                      ['ocr', 'High-Accuracy Hindi OCR'],
                      ['text', 'Embedded Text Only'],
                    ] as Array<[PdfReadMode, string]>).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPdfMode(m)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition ${
                          pdfMode === m
                            ? 'bg-brand-700 text-white border-brand-700'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  <strong>Tip:</strong> Agar Hindi PDF mein matra / pai / spacing gadbad aa rahi ho (broken font ya scanned PDF), to <strong>High-Accuracy Hindi OCR</strong> chunein — ye har page ko seedhe visual image se (<code>hin+eng</code>) exact padhta hai.
                </p>
              </div>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFile(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileRef.current?.click()}
                className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center cursor-pointer hover:border-brand-600 hover:bg-brand-50/40 dark:hover:bg-brand-950/20 transition-colors"
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.xlsx,.xls,.csv,.txt"
                  className="hidden"
                  onChange={(e) => void handleFile(e.target.files?.[0])}
                />
                {progress ? (
                  <div className="flex flex-col items-center gap-2 text-brand-700 dark:text-brand-300">
                    <Loader2 className="w-8 h-8 animate-spin" />
                    <p className="text-sm font-medium">{progress}</p>
                    <p className="text-xs text-slate-500">High-res Hindi+English OCR runs locally in your browser (first run downloads the free Hindi model once).</p>
                  </div>
                ) : (
                  <>
                    <Upload className="w-10 h-10 text-brand-700 dark:text-brand-400 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Click to select or drag &amp; drop your questionnaire file
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Accepted: PDF (Text, Broken Hindi Font or Scanned OCR), DOCX, XLSX, XLS, CSV, TXT • Original file saved inside project
                    </p>
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-2">
                      Note: Legacy binary <code>.doc</code> files cannot be parsed offline in browsers — convert to <code>.docx</code>, PDF, or use Copy-Paste.
                    </p>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="ka-label">Document / Questionnaire Title</label>
                <input
                  type="text"
                  className="ka-input"
                  value={pastedTitle}
                  onChange={(e) => setPastedTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="ka-label">Paste your complete Hindi or English questionnaire below</label>
                <textarea
                  className="ka-textarea min-h-[200px] font-mono text-xs"
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder={`Section 1: Household Profile\n1. Name of Respondent:\n2. Does this household own livestock? (Yes / No)\n   a) Yes\n   b) No\n3. Select animals owned:\n   [ ] Cow\n   [ ] Buffalo\n   [ ] Goat`}
                />
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary & Warnings */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="ka-badge bg-brand-50 text-brand-700">
              Source: {result.fileName} ({result.pageCount} page{result.pageCount > 1 ? 's' : ''})
            </span>
            <span className="ka-badge bg-emerald-50 text-emerald-700">
              {result.sections.length} Sections • {result.questions.length} Extracted Items
            </span>
            {result.reviewCount > 0 && (
              <span className="ka-badge bg-amber-50 text-amber-800">
                <AlertTriangle className="w-3 h-3 mr-1" />
                {result.reviewCount} Marked Review Required
              </span>
            )}
            {result.ocrUsed && (
              <span className="ka-badge bg-sky-50 text-sky-800">
                OCR Used (eng+hin)
              </span>
            )}
            <span className="ka-badge bg-slate-100 text-slate-700">Draft Only (Not Published)</span>
          </div>

          {result.warnings.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              {result.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          {/* Side-by-Side Comparison Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* LEFT: Original Document */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[54vh]">
              <div className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                <span>Original Document (Verbatim Text)</span>
                <span>{result.fileType.toUpperCase()}</span>
              </div>
              <div className="p-3 overflow-y-auto space-y-3 bg-white dark:bg-slate-950 text-xs">
                {result.pages.map((pg) => (
                  <div key={pg.pageNumber} className="space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-500 border-b border-slate-200 dark:border-slate-800 pb-0.5">
                      <span>Page {pg.pageNumber}</span>
                      {pg.isOcr && (
                        <span className={pg.confidence && pg.confidence < 75 ? 'text-amber-600' : 'text-sky-600'}>
                          OCR Confidence: {pg.confidence ?? '—'}%
                        </span>
                      )}
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                      {pg.text || '(No text extracted from this page)'}
                    </pre>
                  </div>
                ))}
              </div>
            </div>

            {/* RIGHT: Editable Converted Digital Questionnaire */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[54vh]">
              <div className="px-4 py-2 bg-brand-50 dark:bg-brand-950/50 text-xs font-semibold text-brand-800 dark:text-brand-200 flex items-center justify-between">
                <span>Converted Digital Questionnaire (Editable Draft)</span>
                <span>{result.questions.length} items</span>
              </div>
              <div className="p-3 overflow-y-auto space-y-3">
                <div>
                  <label className="text-[10.5px] font-semibold text-slate-500 uppercase">Title</label>
                  <input
                    type="text"
                    className="ka-input py-1 text-xs mt-0.5"
                    value={result.title}
                    onChange={(e) => setResult({ ...result, title: e.target.value })}
                  />
                </div>
                {result.sections.map((sec) => {
                  const secQs = result.questions.filter((q) => q.sectionId === sec.id);
                  return (
                    <div key={sec.id} className="rounded-lg border border-slate-300 dark:border-slate-700 p-2 space-y-1.5 bg-slate-50/40 dark:bg-slate-900/20">
                      <div className="flex items-center justify-between gap-2 bg-slate-200/80 dark:bg-slate-800 px-2 py-1 rounded">
                        <input
                          type="text"
                          className="w-full bg-transparent text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:underline"
                          value={sec.title}
                          onChange={(e) => updateSectionTitle(sec.id, e.target.value)}
                          title="Edit section title"
                        />
                        <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 shrink-0 whitespace-nowrap">
                          {secQs.length} items
                        </span>
                      </div>
                      {secQs.map((q) => {
                        const globalIdx = result.questions.findIndex((x) => x.id === q.id);
                        return (
                        <div
                          key={q.id}
                          className={`p-2 rounded-lg border text-xs space-y-1.5 ${
                            q.reviewRequired
                              ? 'border-amber-400 bg-amber-50/70 dark:bg-amber-950/30'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40'
                          }`}
                        >
                          <div className="flex items-start gap-1.5">
                            <input
                              type="text"
                              className="ka-input py-1 text-xs flex-1"
                              value={q.label}
                              onChange={(e) => updateQuestion(q.id, { label: e.target.value })}
                            />
                            {globalIdx > 0 && (
                              <>
                                <button
                                  type="button"
                                  className="ka-btn-secondary py-1 px-1.5 text-[10px] shrink-0 whitespace-nowrap"
                                  onClick={() => splitIntoNewSection(q.id)}
                                  title="Start a new separate section from this line"
                                >
                                  § Section
                                </button>
                                <button
                                  type="button"
                                  className="ka-btn-secondary py-1 px-1.5 text-[10px] shrink-0 whitespace-nowrap"
                                  onClick={() => mergeIntoPreviousAsOption(q.id)}
                                  title="Merge this line into the previous question as an answer option"
                                >
                                  ↳ Option
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="ka-btn-ghost p-1 text-red-600"
                              onClick={() => deleteQuestion(q.id)}
                              title="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              className="ka-select py-0.5 text-[11px] w-32"
                              value={q.type}
                              onChange={(e) => updateQuestion(q.id, { type: e.target.value as QuestionType })}
                            >
                              {QUESTION_TYPE_CATALOG.map((qt) => (
                                <option key={qt.type} value={qt.type}>
                                  {qt.label}
                                </option>
                              ))}
                            </select>
                            <label className="flex items-center gap-1 text-[10.5px]">
                              <input
                                type="checkbox"
                                checked={q.required}
                                onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
                              />
                              Required
                            </label>
                            {q.sourcePage && (
                              <span className="text-[10px] text-slate-500">p.{q.sourcePage}</span>
                            )}
                            {q.options && q.options.length > 0 && (
                              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                {q.options.length} opts
                              </span>
                            )}
                          </div>
                          {q.options && q.options.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {q.options.map((o, oi) => (
                                <span
                                  key={`${q.id}-opt-${oi}`}
                                  className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 text-[10px]"
                                >
                                  {o.code}: {o.label}
                                </span>
                              ))}
                            </div>
                          )}
                          {q.reviewRequired && (
                            <div className="flex items-center justify-between gap-2 text-[10.5px] text-amber-800 dark:text-amber-300">
                              <span>⚠ Review Required: {q.uncertainReason || 'Verify extracted item'}</span>
                              <button
                                type="button"
                                className="underline font-semibold shrink-0"
                                onClick={() => updateQuestion(q.id, { reviewRequired: false, uncertainReason: undefined })}
                              >
                                Mark OK
                              </button>
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
