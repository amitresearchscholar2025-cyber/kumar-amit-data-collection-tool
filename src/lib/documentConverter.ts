import * as XLSX from 'xlsx';
import type {
  FormSection,
  QuestionDef,
  QuestionOption,
  QuestionType,
  UploadedSourceDocument,
} from '../types';
import { generateId } from './security';
import { slugifyVariableName } from './logic';
import { DEFAULT_REPEAT_FIELDS_MAP } from '../data/templates';

export interface ConversionResult {
  title: string;
  description: string;
  fileName: string;
  fileType: UploadedSourceDocument['fileType'];
  pageCount: number;
  ocrUsed: boolean;
  rawText: string;
  pages: Array<{ pageNumber: number; text: string; isOcr?: boolean; confidence?: number }>;
  sections: FormSection[];
  questions: QuestionDef[];
  reviewCount: number;
  warnings: string[];
  originalDataUrl?: string;
  mimeType: string;
  sizeBytes: number;
}

function readAsDataUrl(file: File): Promise<string | undefined> {
  if (typeof FileReader === 'undefined' || file.size > 10 * 1024 * 1024) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => resolve(undefined);
    r.readAsDataURL(file);
  });
}

/**
 * Extract structured text page-by-page from a PDF using pdfjs-dist (zero cost, runs locally).
 * If a page contains almost no embedded text, runs free client-side OCR via tesseract.js (eng+hin).
 */
async function extractFromPdf(
  file: File,
  onProgress?: (msg: string) => void
): Promise<{ pages: ConversionResult['pages']; ocrUsed: boolean; warnings: string[] }> {
  const warnings: string[] = [];
  const pdfjsLib = await import('pdfjs-dist');
  // Use Vite bundled worker URL so it works offline & on GitHub Pages!
  try {
    const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  } catch {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '';
  }

  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const pages: ConversionResult['pages'] = [];
  let ocrUsed = false;

  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(`Reading PDF page ${p} of ${pdf.numPages}…`);
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    // Reconstruct lines using Y-coordinate proximity so original order is preserved
    const items = tc.items as Array<{ str?: string; transform?: number[] }>;
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;
    for (const item of items) {
      const str = (item.str || '').trim();
      if (!str) continue;
      const y = item.transform ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = str;
      } else {
        currentLine = currentLine ? `${currentLine} ${str}` : str;
      }
      lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    let text = lines.join('\n').trim();

    // Scanned PDF fallback: run client-side OCR via Tesseract.js if page text is empty/minimal
    if (text.length < 25) {
      onProgress?.(`Page ${p} appears scanned — running free client-side OCR (Hindi + English)…`);
      try {
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const Tesseract = await import('tesseract.js');
          const ocrRes = await Tesseract.recognize(canvas, 'eng+hin');
          text = (ocrRes.data?.text || '').trim();
          const conf = Math.round(ocrRes.data?.confidence || 0);
          ocrUsed = true;
          pages.push({ pageNumber: p, text, isOcr: true, confidence: conf });
          if (conf < 75) {
            warnings.push(`Page ${p} OCR confidence is ${conf}% — please review highlighted items manually.`);
          }
          continue;
        }
      } catch (err) {
        warnings.push(`OCR could not run on page ${p}: ${(err as Error).message}. You can paste its text manually.`);
      }
    }

    pages.push({ pageNumber: p, text, isOcr: false });
  }

  return { pages, ocrUsed, warnings };
}

/**
 * Extract structured text + tables from DOCX Word file using Mammoth (zero cost, local).
 */
async function extractFromDocx(file: File): Promise<{ text: string; warnings: string[] }> {
  const mammoth = await import('mammoth');
  const buf = await file.arrayBuffer();
  const res = await mammoth.extractRawText({ arrayBuffer: buf });
  const warnings = (res.messages || []).map((m) => m.message).filter(Boolean);
  return { text: (res.value || '').trim(), warnings };
}

/**
 * Extract structured questionnaire directly from XLSX / XLS / CSV spreadsheet rows.
 * Supports EITHER:
 *  - Structured table with columns like Section, Question, Type, Options, Required, Unit
 *  - Freeform single-column/multi-column questionnaire sheet
 */
function parseSpreadsheetFile(
  fileBuf: ArrayBuffer,
  fileName: string,
  fileType: UploadedSourceDocument['fileType'],
  mimeType: string,
  sizeBytes: number
): ConversionResult {
  const wb = XLSX.read(fileBuf, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  const warnings: string[] = [];

  if (rows.length === 0) {
    return {
      title: fileName.replace(/\.[^.]+$/, ''),
      description: 'Empty spreadsheet uploaded.',
      fileName,
      fileType,
      pageCount: 1,
      ocrUsed: false,
      rawText: '',
      pages: [{ pageNumber: 1, text: '' }],
      sections: [{ id: generateId('sec'), title: '1. Imported Questions', order: 0 }],
      questions: [],
      reviewCount: 0,
      warnings: ['No rows found in the first worksheet.'],
      mimeType,
      sizeBytes,
    };
  }

  const keys = Object.keys(rows[0]).map((k) => k.toLowerCase());
  const findCol = (pats: string[]) =>
    Object.keys(rows[0]).find((k) => pats.some((p) => k.toLowerCase().includes(p)));

  const qCol = findCol(['question', 'label', 'prompt', 'प्रश्न', 'item', 'field']);
  const secCol = findCol(['section', 'part', 'भाग', 'category', 'group']);
  const typeCol = findCol(['type', 'field_type', 'प्रकार']);
  const optCol = findCol(['option', 'choice', 'विकल्प', 'answers', 'values']);
  const reqCol = findCol(['required', 'mandatory', 'अनिवार्य']);
  const unitCol = findCol(['unit', 'इकाई']);
  const varCol = findCol(['variable', 'var', 'code', 'column']);
  const hiCol = findCol(['hindi', 'hi', 'हिंदी']);

  // Structured spreadsheet conversion
  if (qCol && keys.length >= 2) {
    const secMap = new Map<string, string>();
    const sections: FormSection[] = [];
    const questions: QuestionDef[] = [];
    const usedVars = new Set<string>();
    let reviewCount = 0;

    rows.forEach((row, idx) => {
      const qText = String(row[qCol] || '').trim();
      if (!qText) return;
      const secName = secCol ? String(row[secCol] || '').trim() || 'General' : 'Imported Questions';
      let secId = secMap.get(secName);
      if (!secId) {
        secId = generateId('sec');
        secMap.set(secName, secId);
        sections.push({ id: secId, title: secName, order: sections.length });
      }
      const rawType = typeCol ? String(row[typeCol] || '').toLowerCase().trim() : '';
      const rawOpts = optCol ? String(row[optCol] || '').trim() : '';
      const inferred = inferQuestionType(qText, rawType, rawOpts);
      const options = rawOpts
        ? rawOpts.split(/[;|,\n]+/).map((s) => s.trim()).filter(Boolean).map((lbl) => ({ code: slugifyVariableName(lbl) || lbl, label: lbl }))
        : inferred.options;

      let vName = varCol && String(row[varCol] || '').trim()
        ? slugifyVariableName(String(row[varCol]))
        : slugifyVariableName(qText);
      let sfx = 2;
      while (usedVars.has(vName)) vName = `${slugifyVariableName(qText)}_${sfx++}`;
      usedVars.add(vName);

      const reqStr = reqCol ? String(row[reqCol] || '').toLowerCase().trim() : '';
      const required = ['yes', 'true', '1', 'y', 'हाँ', 'required'].includes(reqStr);
      if (inferred.reviewRequired) reviewCount++;

      questions.push({
        id: generateId('q'),
        sectionId: secId,
        order: idx,
        type: inferred.type,
        variableName: vName,
        exportColumnName: vName,
        label: qText, // Original text preserved verbatim!
        labelHi: hiCol ? String(row[hiCol] || '').trim() || undefined : undefined,
        required,
        options,
        unit: unitCol ? String(row[unitCol] || '').trim() || undefined : undefined,
        originalText: qText,
        sourcePage: 1,
        reviewRequired: inferred.reviewRequired,
        uncertainReason: inferred.uncertainReason,
      });
    });

    const rawText = rows.map((r) => Object.values(r).filter(Boolean).join(' | ')).join('\n');
    return {
      title: fileName.replace(/\.[^.]+$/, ''),
      description: `Converted from spreadsheet "${fileName}" (${questions.length} questions preserved verbatim).`,
      fileName,
      fileType,
      pageCount: wb.SheetNames.length,
      ocrUsed: false,
      rawText,
      pages: [{ pageNumber: 1, text: rawText }],
      sections,
      questions,
      reviewCount,
      warnings,
      mimeType,
      sizeBytes,
    };
  }

  // Fallback: freeform rows treated as text document lines
  const freeText = rows.map((r) => Object.values(r).filter(Boolean).join(' ')).join('\n');
  const parsed = parseRawTextToQuestionnaire(freeText, fileName, fileType, [{ pageNumber: 1, text: freeText }], false, mimeType, sizeBytes);
  parsed.warnings.push(...warnings);
  return parsed;
}

function inferQuestionType(
  text: string,
  explicitType = '',
  rawOptions = ''
): { type: QuestionType; options?: QuestionOption[]; reviewRequired: boolean; uncertainReason?: string } {
  const t = explicitType.toLowerCase();
  if (t.includes('multi') || t.includes('checkbox')) return { type: 'multiple_choice', reviewRequired: false };
  if (t.includes('single') || t.includes('radio')) return { type: 'single_choice', reviewRequired: false };
  if (t.includes('drop') || t.includes('select')) return { type: 'dropdown', reviewRequired: false };
  if (t.includes('yes') || t.includes('bool')) return { type: 'yes_no', options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }], reviewRequired: false };
  if (t.includes('int') || t.includes('whole')) return { type: 'integer', reviewRequired: false };
  if (t.includes('dec') || t.includes('float') || t.includes('num')) return { type: 'decimal', reviewRequired: false };
  if (t.includes('datetime')) return { type: 'datetime', reviewRequired: false };
  if (t.includes('date')) return { type: 'date', reviewRequired: false };
  if (t.includes('time')) return { type: 'time', reviewRequired: false };
  if (t.includes('percent') || t.includes('%')) return { type: 'percentage', reviewRequired: false };
  if (t.includes('curren') || t.includes('money') || t.includes('₹')) return { type: 'currency', reviewRequired: false };
  if (t.includes('gps') || t.includes('coord')) return { type: 'gps', reviewRequired: false };
  if (t.includes('long') || t.includes('para')) return { type: 'long_text', reviewRequired: false };
  if (t.includes('rating')) return { type: 'rating_scale', reviewRequired: false };
  if (t.includes('livestock')) return { type: 'livestock_records', reviewRequired: false };
  if (t.includes('matrix') || t.includes('table')) return { type: 'matrix', reviewRequired: true, uncertainReason: 'Verify table rows & columns' };
  if (t.includes('text') || t.includes('string')) return { type: 'short_text', reviewRequired: false };

  const low = text.toLowerCase();
  if (/(\(yes\s*\/\s*no\)|हाँ\s*\/\s*नहीं|\byes\s+or\s+no\b|हाँ\s+या\s+नहीं)/i.test(text)) {
    return { type: 'yes_no', options: [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }], reviewRequired: false };
  }
  if (/tick all|select all|multiple|एक से अधिक|सभी चुनें/i.test(text)) {
    return { type: 'multiple_choice', reviewRequired: false };
  }
  if (/\bgps\b|latitude|longitude|अक्षांश|देशांतर/i.test(text)) {
    return { type: 'gps', reviewRequired: false };
  }
  if (/date\s*(&|and)?\s*time|तिथि\s*(एवं|और)\s*समय/i.test(text)) {
    return { type: 'datetime', reviewRequired: false };
  }
  if (/\bdate\b|तिथि|तारीख|जन्म\s*तिथि/i.test(text)) {
    return { type: 'date', reviewRequired: false };
  }
  if (/\btime\b|समय/i.test(text)) {
    return { type: 'time', reviewRequired: false };
  }
  if (/\bincome\b|\bcost\b|\bexpenditure\b|\bprice\b|\bloan\b|₹|\brs\.?\b|\binr\b|आय|खर्च|व्यय|कीमत|मूल्य|रुपये/i.test(text)) {
    return { type: 'currency', reviewRequired: false };
  }
  if (/%|percent|percentage|प्रतिशत/i.test(text)) {
    return { type: 'percentage', reviewRequired: false };
  }
  if (/\bage\b|number of|how many|count|total\s+members|आयु|उम्र|संख्या|कितने/i.test(text)) {
    return { type: 'integer', reviewRequired: false };
  }
  if (/\barea\b|\bweight\b|\bdistance\b|\byield\b|\bmilk\b|\bheight\b|litre|liter|kg|ha|acre|km|क्षेत्रफल|दूरी|दूध|दुग्ध|उत्पादन|वजन/i.test(text)) {
    return { type: 'decimal', reviewRequired: false };
  }
  if (/suggest|remark|comment|explain|describe|why|notes|सुझाव|टिप्पणी|कारण|विवरण लिखें/i.test(text)) {
    return { type: 'long_text', reviewRequired: false };
  }
  if (/livestock\s+(details|table|records)|पशुधन\s+विवरण\s+तालिका/i.test(low)) {
    return { type: 'livestock_records', reviewRequired: true, uncertainReason: 'Detected repeating livestock table — verify fields' };
  }
  if (rawOptions) {
    return { type: 'single_choice', reviewRequired: false };
  }
  return { type: 'short_text', reviewRequired: true, uncertainReason: 'Field type auto-defaulted to Short Text — verify manually' };
}

/**
 * Parses raw text (from PDF, DOCX, TXT, OCR, or Copy-Paste) into Sections, Questions, Options & Conditions
 * while PRESERVING ORIGINAL WORDING, LANGUAGE, AND ORDER VERBATIM (no rewriting, no dropping!).
 */
export function parseRawTextToQuestionnaire(
  fullText: string,
  fileName: string,
  fileType: UploadedSourceDocument['fileType'],
  pages: ConversionResult['pages'],
  ocrUsed: boolean,
  mimeType = 'text/plain',
  sizeBytes = fullText.length
): ConversionResult {
  const warnings: string[] = [];
  const sections: FormSection[] = [];
  const questions: QuestionDef[] = [];
  const usedVars = new Set<string>();

  const ensureSection = (title: string): FormSection => {
    const sec: FormSection = { id: generateId('sec'), title: title.trim(), order: sections.length };
    sections.push(sec);
    return sec;
  };

  // Detect lines with page tracking
  const taggedLines: Array<{ line: string; pageNumber: number; isOcr?: boolean; confidence?: number }> = [];
  if (pages.length > 0) {
    for (const pg of pages) {
      for (const raw of pg.text.split(/\r?\n/)) {
        const line = raw.trim();
        if (line) taggedLines.push({ line, pageNumber: pg.pageNumber, isOcr: pg.isOcr, confidence: pg.confidence });
      }
    }
  } else {
    for (const raw of fullText.split(/\r?\n/)) {
      const line = raw.trim();
      if (line) taggedLines.push({ line, pageNumber: 1 });
    }
  }

  let title = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded Questionnaire';
  let firstLineConsumed = false;
  if (taggedLines.length > 0) {
    const first = taggedLines[0].line;
    if (!/^(\d+\.|q\.?\s*\d+|section|part|भाग|खंड)/i.test(first) && first.length <= 140) {
      title = first;
      firstLineConsumed = true;
    }
  }

  let currentSection: FormSection | null = null;
  let currentQuestion: QuestionDef | null = null;
  let currentOptsInferred = false;
  let reviewCount = 0;

  const finalizeQuestion = () => {
    if (!currentQuestion) return;
    // Detect inline Yes/No or options embedded in label
    if (!currentQuestion.options && /\b(yes\s*\/\s*no|हाँ\s*\/\s*नहीं)\b/i.test(currentQuestion.label)) {
      currentQuestion.type = 'yes_no';
      currentQuestion.options = [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }];
    }
    if (currentQuestion.options && currentQuestion.options.length > 0 && currentQuestion.type === 'short_text') {
      currentQuestion.type = /tick all|select all|multiple|एक से अधिक|सभी चुनें/i.test(currentQuestion.label)
        ? 'multiple_choice'
        : 'single_choice';
      currentQuestion.reviewRequired = Boolean(currentQuestion.uncertainReason?.includes('OCR'));
    }
    if (currentQuestion.type === 'livestock_records' && !currentQuestion.repeatFields) {
      currentQuestion.repeatGroupKey = 'Livestock_Records';
      currentQuestion.repeatFields = DEFAULT_REPEAT_FIELDS_MAP.livestock_records;
    }
    if (currentQuestion.reviewRequired) reviewCount++;
    questions.push(currentQuestion);
    currentQuestion = null;
    currentOptsInferred = false;
  };

  const makeUniqueVar = (text: string, idx: number): string => {
    const base = slugifyVariableName(text) || `q_${idx}`;
    let v = base.length >= 2 ? base : `q_${idx}`;
    let n = 2;
    while (usedVars.has(v)) v = `${base}_${n++}`;
    usedVars.add(v);
    return v;
  };

  const sectionRe = /^(section|part|module|भाग|खंड|अनुभाग|अध्याय)\s*[A-Za-z0-9IVX]+[:.\-–\s]*/i;
  const questionRe = /^(?:Q\.?\s*|प्र\.?\s*|प्रश्न\s*)?(\d+(?:\.\d+)*)[.):\-]\s+(.+)$/i;
  const optionRe = /^(?:\(?([a-hA-H]|[ivx]{1,4}|[1-9])\)?[.)]|\[\s*[xX✓✔]?\s*\]|[☐☑○●□▪•\-*])\s+(.+)$/;
  const skipHintRe = /(if\s+yes|if\s+no|skip\s+to|go\s+to|यदि\s+हाँ|यदि\s+नहीं|जाएँ)/i;

  const startIdx = firstLineConsumed ? 1 : 0;
  for (let i = startIdx; i < taggedLines.length; i++) {
    const { line, pageNumber, isOcr, confidence } = taggedLines[i];

    // 1. Section heading detection
    if (sectionRe.test(line)) {
      finalizeQuestion();
      currentSection = ensureSection(line);
      continue;
    }

    // 2. Numbered question detection (preserves exact numbering & wording!)
    const qm = line.match(questionRe);
    if (qm && qm[2].length >= 2) {
      finalizeQuestion();
      if (!currentSection) currentSection = ensureSection('1. General Section');
      const fullLabel = line; // Preserve original numbering & exact wording!
      const inferred = inferQuestionType(qm[2]);
      const lowConf = Boolean(isOcr && (confidence ?? 100) < 75);
      const varName = makeUniqueVar(qm[2], questions.length + 1);
      const hasSkip = skipHintRe.test(line);

      currentQuestion = {
        id: generateId('q'),
        sectionId: currentSection.id,
        order: questions.filter((q) => q.sectionId === currentSection!.id).length,
        type: inferred.type,
        variableName: varName,
        exportColumnName: varName,
        label: fullLabel,
        required: /\*/.test(line),
        options: inferred.options,
        originalText: line,
        sourcePage: pageNumber,
        reviewRequired: inferred.reviewRequired || lowConf || hasSkip,
        uncertainReason: lowConf
          ? `OCR confidence ${confidence}% (page ${pageNumber}) — verify text carefully`
          : hasSkip
            ? 'Skip/conditional hint detected — configure rule in builder'
            : inferred.uncertainReason,
      };
      currentOptsInferred = Boolean(inferred.options?.length);
      continue;
    }

    // 3. Option detection (attach to active question without reordering; replace inferred defaults!)
    const om = line.match(optionRe);
    if (om && currentQuestion && om[2].length <= 140) {
      const optText = om[2].trim();
      const optCode = om[1] ? om[1].toLowerCase() : slugifyVariableName(optText) || `opt_${(currentQuestion.options?.length || 0) + 1}`;
      if (currentOptsInferred) {
        currentQuestion.options = [];
        currentOptsInferred = false;
      }
      currentQuestion.options = currentQuestion.options || [];
      currentQuestion.options.push({ code: optCode, label: optText });
      if (/other\s*\(?specify|अन्य\s*\(?लिखें/i.test(optText)) {
        currentQuestion.allowOtherSpecify = true;
      }
      continue;
    }

    // 4. Inline slash-separated options or skip instruction line
    if (currentQuestion && skipHintRe.test(line)) {
      currentQuestion.description = currentQuestion.description ? `${currentQuestion.description} ${line}` : line;
      currentQuestion.reviewRequired = true;
      currentQuestion.uncertainReason = currentQuestion.uncertainReason || 'Skip/conditional instruction found — review logic';
      continue;
    }

    // 5. Standalone unnumbered question ending with '?'
    if (line.endsWith('?') && line.length >= 6) {
      finalizeQuestion();
      if (!currentSection) currentSection = ensureSection('1. General Section');
      const inferred = inferQuestionType(line);
      const varName = makeUniqueVar(line, questions.length + 1);
      currentQuestion = {
        id: generateId('q'),
        sectionId: currentSection.id,
        order: questions.filter((q) => q.sectionId === currentSection!.id).length,
        type: inferred.type,
        variableName: varName,
        exportColumnName: varName,
        label: line,
        required: /\*/.test(line),
        options: inferred.options,
        originalText: line,
        sourcePage: pageNumber,
        reviewRequired: inferred.reviewRequired || Boolean(isOcr && (confidence ?? 100) < 75),
        uncertainReason: inferred.uncertainReason,
      };
      continue;
    }

    // 6. Continuation line: append to current question description or preserve as info_text so NOTHING is ever dropped!
    if (currentQuestion) {
      currentQuestion.description = currentQuestion.description ? `${currentQuestion.description} ${line}` : line;
      if (currentQuestion.options && currentQuestion.options.length > 0 && !currentQuestion.reviewRequired) {
        currentQuestion.reviewRequired = true;
        currentQuestion.uncertainReason = 'Extra text after options preserved in description — verify if it is a separate question/note';
      }
    } else if (line.length > 3) {
      if (!currentSection) currentSection = ensureSection('1. General Section');
      const varName = makeUniqueVar(line, questions.length + 1);
      questions.push({
        id: generateId('q'),
        sectionId: currentSection.id,
        order: questions.filter((q) => q.sectionId === currentSection!.id).length,
        type: 'info_text',
        variableName: varName,
        label: line,
        required: false,
        originalText: line,
        sourcePage: pageNumber,
        reviewRequired: true,
        uncertainReason: 'Unclassified line preserved verbatim — convert to question or remove if unneeded',
      });
      reviewCount++;
    }
  }
  finalizeQuestion();

  if (sections.length === 0) {
    sections.push({ id: generateId('sec'), title: '1. Imported Questionnaire', order: 0 });
  }
  if (questions.length === 0) {
    warnings.push('No questions were automatically recognized. Review the extracted text and add/split questions manually.');
  }
  if (ocrUsed) {
    warnings.push('Client-side OCR (Tesseract.js eng+hin) was used for scanned pages. Please carefully verify every OCR-flagged line against the original page.');
  }

  return {
    title,
    description: `Converted verbatim from "${fileName}" (${pages.length || 1} page(s), ${questions.length} extracted items, ${reviewCount} marked for review).`,
    fileName,
    fileType,
    pageCount: pages.length || 1,
    ocrUsed,
    rawText: fullText,
    pages,
    sections,
    questions,
    reviewCount,
    warnings,
    mimeType,
    sizeBytes,
  };
}

export async function convertUploadedFileToQuestionnaire(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ConversionResult> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'doc') {
    throw new Error('Legacy binary .doc files cannot be reliably parsed offline in browsers. Please save as .docx in Word/LibreOffice, convert to PDF, or paste the questionnaire text using Copy-Paste.');
  }
  const originalDataUrl = await readAsDataUrl(file);

  if (ext === 'pdf') {
    const { pages, ocrUsed, warnings } = await extractFromPdf(file, onProgress);
    const fullText = pages.map((p) => p.text).join('\n\n');
    const res = parseRawTextToQuestionnaire(fullText, file.name, 'pdf', pages, ocrUsed, file.type || 'application/pdf', file.size);
    res.warnings.unshift(...warnings);
    res.originalDataUrl = originalDataUrl;
    return res;
  }

  if (ext === 'docx') {
    onProgress?.('Extracting Word (.docx) document text and structure…');
    const { text, warnings } = await extractFromDocx(file);
    const res = parseRawTextToQuestionnaire(text, file.name, 'docx', [{ pageNumber: 1, text }], false, file.type, file.size);
    res.warnings.unshift(...warnings);
    res.originalDataUrl = originalDataUrl;
    return res;
  }

  if (ext === 'doc') {
    throw new Error('Legacy binary .doc files cannot be reliably parsed offline in browsers. Please save as .docx in Word/LibreOffice, convert to PDF, or paste the questionnaire text using Copy-Paste.');
  }

  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    onProgress?.('Reading spreadsheet rows & columns…');
    const buf = await file.arrayBuffer();
    const ft: UploadedSourceDocument['fileType'] = ext === 'xlsx' ? 'xlsx' : ext === 'xls' ? 'xls' : 'csv';
    const res = parseSpreadsheetFile(buf, file.name, ft, file.type, file.size);
    res.originalDataUrl = originalDataUrl;
    return res;
  }

  // TXT / fallback
  onProgress?.('Reading plain text questionnaire…');
  const text = await file.text();
  const res = parseRawTextToQuestionnaire(text, file.name, 'txt', [{ pageNumber: 1, text }], false, file.type || 'text/plain', file.size);
  res.originalDataUrl = originalDataUrl;
  return res;
}
