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

export type PdfReadMode = 'auto' | 'ocr' | 'text';

export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

const DEVA_COMBINING_START_RE = /^[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963\u200C\u200D]/;
const DEVA_CHAR_RE = /[\u0900-\u097F]/;

/**
 * Safely normalizes Unicode NFC and removes illegal whitespace inserted by PDF text streams
 * inside Devanagari matras (ा, ी, ु, ू, े, ै, ो, ौ, ं, ँ, ः, ़) and halant conjuncts (्),
 * WITHOUT altering or rewriting any actual words.
 * NOTE: Deliberately keeps space before \u093F (ि) if it sits at a word boundary so garbled
 * visual-order Hindi PDFs (like Chrome/Word "एवं िवकास") are detected accurately and sent to OCR!
 */
export function fixDevanagariMatraSpacing(text: string): string {
  if (!text) return '';
  return text
    .normalize('NFC')
    // Replace non-breaking / exotic spaces with regular space (preserve ZWJ/ZWNJ for conjuncts!)
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ')
    // Remove space directly before Devanagari combining marks (excluding leading visual-order \u093F check on raw!)
    .replace(/ +(?=[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963])/g, '')
    // Remove space directly after halant (्) when followed by a Devanagari consonant (rejoins broken conjuncts like "स म स ् य ा" -> "समस्या")
    .replace(/\u094D +(?=[\u0915-\u0939\u0958-\u095F])/g, '\u094D')
    // Remove stray space before closing punctuation / Hindi danda (।) and after opening brackets
    .replace(/ +([,.:;?!।॥)\]])/g, '$1')
    .replace(/([(\[]) +/g, '$1')
    // Collapse multiple horizontal spaces
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Reconstructs exact reading order & word spacing from pdf.js text items using real X/Y coordinates
 * and glyph widths — so Devanagari syllables and matras stay joined exactly as rendered in the PDF.
 */
export function reconstructPdfPageLines(items: PdfTextItemLike[]): string {
  interface Positioned {
    str: string;
    x: number;
    y: number;
    w: number;
    fontSize: number;
    hasEOL: boolean;
  }

  const placed: Positioned[] = [];
  for (const item of items) {
    const rawStr = typeof item.str === 'string' ? item.str : '';
    if (!rawStr) continue;
    const t = item.transform || [10, 0, 0, 10, 0, 0];
    const fontSize = Math.max(6, Math.hypot(t[0] || 0, t[1] || 0) || Math.abs(item.height || 0) || 10);
    placed.push({
      str: rawStr,
      x: t[4] || 0,
      y: t[5] || 0,
      w: typeof item.width === 'number' && item.width >= 0 ? item.width : rawStr.length * fontSize * 0.45,
      fontSize,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  if (placed.length === 0) return '';

  // Group into visual rows sorted top-to-bottom (higher PDF Y = higher on page)
  placed.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Positioned[][] = [];
  for (const p of placed) {
    const lastRow = rows[rows.length - 1];
    const refY = lastRow ? lastRow[0].y : 0;
    const tol = Math.min(6, Math.max(2.5, p.fontSize * 0.45));
    if (lastRow && Math.abs(p.y - refY) <= tol) {
      lastRow.push(p);
    } else {
      rows.push([p]);
    }
  }

  const lines: string[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let line = '';
    let prev: Positioned | null = null;
    for (const cur of row) {
      if (!cur.str) continue;
      // Pure whitespace run: treat as separator only if we already have text
      if (!cur.str.trim()) {
        if (line && !line.endsWith(' ')) line += ' ';
        prev = cur;
        continue;
      }
      if (!prev || !line) {
        line = cur.str.replace(/^\s+/, '');
        prev = cur;
        continue;
      }
      const gap = cur.x - (prev.x + prev.w);
      const refSize = Math.max(prev.fontSize, cur.fontSize);
      const curTrimmedStart = cur.str.replace(/^\s+/, '');
      const prevEndsHalant = /\u094D$/.test(line);
      const curStartsCombining = DEVA_COMBINING_START_RE.test(curTrimmedStart);
      const prevHasDeva = DEVA_CHAR_RE.test(line.slice(-2));
      const curHasDeva = DEVA_CHAR_RE.test(curTrimmedStart.slice(0, 2));
      const hasExplicitSpace = /\s$/.test(prev.str) || /^\s/.test(cur.str);

      // Slightly tighter threshold for Devanagari keeps matras/syllables welded together
      const spaceThreshold = prevHasDeva && curHasDeva ? refSize * 0.28 : refSize * 0.22;
      const shouldAddSpace =
        !curStartsCombining &&
        !prevEndsHalant &&
        !line.endsWith(' ') &&
        !/[([{"']$/.test(line) &&
        !/^[,.:;?!।॥)\]]/.test(curTrimmedStart) &&
        (hasExplicitSpace || gap > spaceThreshold);

      line += shouldAddSpace ? ` ${curTrimmedStart}` : curTrimmedStart;
      prev = cur;
    }

    const cleaned = fixDevanagariMatraSpacing(line);
    if (cleaned) lines.push(cleaned);
  }

  return lines.join('\n').trim();
}

/**
 * Detects scanned pages or broken Hindi PDF font/CMap text layers (null bytes \x00 for broken conjuncts,
 * PUA/replacement chars, impossible visual-order Hindi ि matra positions, KrutiDev/DevLys ASCII, or
 * heavily fragmented single-letter Devanagari runs).
 */
export function isGarbledPdfText(text: string): { garbled: boolean; reason?: string } {
  const clean = text.trim();
  if (clean.length < 25) {
    return { garbled: true, reason: 'Page appears scanned / image-only' };
  }
  // Real Chrome / Word / LibreOffice Hindi PDFs emit \x00 (null) or control chars for broken conjuncts (ग्र, र्व, स्र, प्र, क्ष, र्थ)!
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(clean)) {
    return { garbled: true, reason: 'Broken Devanagari conjunct encoding (null/control glyph) detected' };
  }
  const replacementCount = (clean.match(/[\uFFFD\uE000-\uF8FF]/g) || []).length;
  const hasDeva = DEVA_CHAR_RE.test(clean);
  if ((hasDeva && replacementCount >= 1) || replacementCount / clean.length > 0.015) {
    return { garbled: true, reason: 'Broken PDF font encoding (missing Unicode map)' };
  }
  // Impossible Unicode Hindi sequences emitted by visual-order PDF text streams (e.g. कृिष, सुिवधा, सामािजक, आिथ, िस्थित, एवंिव):
  if (/(?:^|[\s([{"'])[\u093E-\u094F\u0901-\u0903]/.test(clean)) {
    return { garbled: true, reason: 'Broken visual-order Hindi matra encoding detected' };
  }
  if (/[\u0901-\u0914\u093E-\u094C]\u093F/.test(clean)) {
    return { garbled: true, reason: 'Broken visual-order Hindi ि (chhoti i) matra inside word detected' };
  }
  // KrutiDev / DevLys legacy non-Unicode Hindi font signature (pure ASCII gibberish!)
  if (!hasDeva) {
    const krutiHits = (clean.match(/\b(?:ifjokj|vk;|xzke|iz'u|i'kq|ek\/;e|f'k\{kk|fuoklh|dqy|eq\[;|lzksr|D;k|ugha)\b/g) || []).length;
    if (krutiHits >= 2 || (clean.match(/gS\\|gSa\\/g) || []).length >= 2) {
      return { garbled: true, reason: 'Legacy KrutiDev/DevLys non-Unicode Hindi font detected' };
    }
  }
  // Fragmented Devanagari like "प र ि व ा र" (many 1-char Devanagari tokens separated by spaces)
  const tokens = clean.split(/\s+/).filter(Boolean);
  const singleDevaTokens = tokens.filter((t) => /^[\u0904-\u0939]$/.test(t)).length;
  if (tokens.length >= 12 && singleDevaTokens / tokens.length > 0.25) {
    return { garbled: true, reason: 'Fragmented Hindi glyph layer detected' };
  }
  return { garbled: false };
}

/**
 * Safely fixes common Tesseract hin+eng OCR quirks ONLY on OCR output (never alters real words!).
 */
export function cleanHindiOcrText(raw: string): string {
  const lines = raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .split(/\r?\n/)
    .map((ln) => fixDevanagariMatraSpacing(ln))
    .filter(Boolean);

  let lastQNum = 0;
  const fixed = lines.map((ln, idx) => {
    let s = ln;
    // End-of-sentence ASCII pipe "|" right after Hindi text -> proper Devanagari danda "।"
    s = s.replace(/(?<=[\u0900-\u097F])\s*\|\s*$/, '।');
    // OCR misread of "Q1." -> "Qt." / "Ql." / "QI."
    s = s.replace(/^[Qq0O]\s*[tlI|]\s*([.):\-])\s+/, 'Q1$1 ');
    // OCR misread of "Q2." -> "(02." / "(Q2."
    s = s.replace(/^\(\s*[0OQ](\d)\s*([.):\-])\s+/, 'Q$1$2 ');
    // Track Q numbering so "(23." immediately after "Q2." restores to "Q3." (never touches real "(23.")
    const qm = s.match(/^Q(\d{1,2})[.):\-]\s+/i);
    if (qm) {
      lastQNum = Number(qm[1]);
    } else if (lastQNum >= 1 && lastQNum <= 8) {
      const m2 = s.match(/^\(\s*2(\d)\s*([.):\-])\s+(.+)$/);
      if (m2 && Number(m2[1]) === lastQNum + 1) {
        s = `Q${m2[1]}${m2[2]} ${m2[3]}`;
        lastQNum = Number(m2[1]);
      }
    }
    // OCR misread of "1." as "ग." right before a line starting with "2."
    const nextLine = lines[idx + 1] || '';
    if (/^ग\s*[.)]\s+/.test(s) && /^2\s*[.)]\s+/.test(nextLine)) {
      s = s.replace(/^ग\s*[.)]\s+/, '1. ');
    }
    // Stray period after Hindi हाँ./नहीं. inside option lines like "(क) हाँ. (ख) नहीं"
    s = s.replace(/(हाँ|नहीं)\.(?=\s+\()/g, '$1');
    return s;
  });

  return fixed.join('\n').trim();
}

/**
 * Extract structured text page-by-page from a PDF using pdfjs-dist (zero cost, runs locally).
 * Uses X/Y geometry reconstruction for exact Devanagari matra/spacing, and runs high-res white-bg
 * Tesseract.js OCR (hin+eng) automatically if a page is scanned, has broken Hindi encoding
 * (including \x00 conjuncts, visual-order ि, or KrutiDev fonts), or mode === 'ocr'.
 */
async function extractFromPdf(
  file: File,
  onProgress?: (msg: string) => void,
  pdfMode: PdfReadMode = 'auto'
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
  const pdf = await pdfjsLib.getDocument({ data: buf, useSystemFonts: true }).promise;
  const pages: ConversionResult['pages'] = [];
  let ocrUsed = false;

  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(`Reading PDF page ${p} of ${pdf.numPages}…`);
    const page = await pdf.getPage(p);
    let text = '';
    let garbleCheck: { garbled: boolean; reason?: string } = { garbled: false };

    if (pdfMode !== 'ocr') {
      const tc = await page.getTextContent();
      text = reconstructPdfPageLines(tc.items as PdfTextItemLike[]);
      garbleCheck = isGarbledPdfText(text);
    }

    const shouldRunOcr = pdfMode === 'ocr' || (pdfMode === 'auto' && garbleCheck.garbled);

    if (shouldRunOcr) {
      const reasonMsg =
        pdfMode === 'ocr'
          ? 'High-Accuracy Hindi OCR requested'
          : garbleCheck.reason || 'Scanned / broken Hindi font layer';
      onProgress?.(`Page ${p}/${pdf.numPages}: ${reasonMsg} — running exact Hindi+English OCR…`);
      try {
        // High resolution (up to 3x, capped at 3000px for mobile safety) + solid white background!
        const baseVp = page.getViewport({ scale: 1 });
        const targetScale = Math.min(3.0, 2600 / Math.max(baseVp.width, baseVp.height, 1));
        const viewport = page.getViewport({ scale: Math.max(2.0, targetScale) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const Tesseract = await import('tesseract.js');
          // Hindi primary (hin+eng) reads matras (ि, ी, ु, ू, े, ै, ो, ौ, ं, ँ) & conjuncts accurately!
          const ocrRes = await Tesseract.recognize(canvas, 'hin+eng');
          const finalOcr = cleanHindiOcrText(ocrRes.data?.text || '');
          const conf = Math.round(ocrRes.data?.confidence || 0);
          ocrUsed = true;
          pages.push({ pageNumber: p, text: finalOcr, isOcr: true, confidence: conf });
          if (garbleCheck.reason && pdfMode === 'auto' && garbleCheck.reason !== 'Page appears scanned / image-only') {
            warnings.push(`Page ${p}: ${garbleCheck.reason} — automatically re-read visually with Hindi+English OCR (${conf}% confidence).`);
          }
          if (conf < 75) {
            warnings.push(`Page ${p} OCR confidence is ${conf}% — please double-check highlighted lines against the original PDF.`);
          }
          continue;
        }
      } catch (err) {
        warnings.push(`OCR could not run on page ${p}: ${(err as Error).message}. Check internet for first-time Hindi OCR model download or try again.`);
      }
    }

    // Never leave raw null/control glyphs in embedded text output
    text = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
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
  const cleaned = (res.value || '')
    .split(/\r?\n/)
    .map((ln) => fixDevanagariMatraSpacing(ln))
    .join('\n')
    .trim();
  return { text: cleaned, warnings };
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
        const line = fixDevanagariMatraSpacing(raw);
        if (line) taggedLines.push({ line, pageNumber: pg.pageNumber, isOcr: pg.isOcr, confidence: pg.confidence });
      }
    }
  } else {
    for (const raw of fullText.split(/\r?\n/)) {
      const line = fixDevanagariMatraSpacing(raw);
      if (line) taggedLines.push({ line, pageNumber: 1 });
    }
  }

  const explicitSectionRe =
    /^(?:(?:section|sec\.?|part|pt\.?|module|chapter|unit|group|schedule|appendix|annexure)\s*(?:[-–—:]\s*)?(?:\(?[A-Za-z0-9IVX]+\)?)(?:[\s.:–—\-]|$)|(?:भाग|उप[\s\-]?भाग|खंड|खण्ड|उप[\s\-]?खंड|अनुभाग|अध्याय|प्रपत्र|परिशिष्ट|अंश)\s*(?:[-–—:]\s*)?(?:\(?[A-Za-z0-9IVXकखगघङचछजझटठडढणतथदधनअआइईउऊएऐओऔबस०-९]+\)?)(?:[\s.:–—\-]|$))/i;

  const namedSectionKeywordRe =
    /^(?:general\s+information|respondent\s+identification|identification\s+(?:details|particulars)|household\s+(?:profile|information|details)|socio[\s\-]?economic\s+(?:profile|status|details)|demographic\s+(?:profile|details)|livestock\s+(?:details|profile|information|holdings|records)|agricultural?\s+(?:details|profile|information|practices)|land[\s\-]?use\s+(?:details|profile)|water\s+resources?|health\s+(?:and|&)\s+sanitation|government\s+schemes?|income\s+(?:and|&)\s+expenditure|migration\s+details|verification\s+(?:and|&)\s+consent|सामान्य\s+जानकारी|उत्तरदाता\s+(?:की\s+)?पहचान|परिवार\s+(?:का|की)\s+(?:विवरण|परिचय|सामान्य\s+जानकारी)|सामाजिक[\s\-]?आर्थिक\s+(?:स्थिति|प्रोफाइल|विवरण)|पशुपालन\s+(?:विवरण|जानकारी|गतिविधियाँ)|कृषि\s+(?:विवरण|जानकारी)|जल\s+संसाधन|सरकारी\s+योजनाएँ|आय\s+(?:एवं|और)\s+व्यय|स्वास्थ्य\s+(?:एवं|और)\s+स्वच्छता|सत्यापन\s+(?:एवं|और)\s+सहमति)\s*[:\-–—.]?\s*$/i;

  const sectionHintWordRe =
    /\b(?:information|profile|details|particulars|identification|status|holdings|practices|resources?|schemes?|income|expenditure|summary|consent|verification|background|overview|demograph\w*|socio[\s\-]?economic|livestock|agricultur\w*|health|sanitation|education|livelihood|infrastructure|environment|climate|migration)\b|जानकारी|विवरण|परिचय|पहचान|स्थिति|प्रोफाइल|पशुपालन|कृषि|आजीविका|योजनाएँ|योजना|स्वास्थ्य|शिक्षा|आय|व्यय|संसाधन|पर्यावरण|जलवायु|सत्यापन|सहमति/i;

  const upperRomanSecRe = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)[.):\-–—]\s+(.{3,85})$/;
  const upperAlphaSecRe = /^([A-H])[.):\-–—]\s+(.{3,85})$/;
  const numSectionCapsRe = /^(\d{1,2})\s*[.):\-–—]\s+([A-Z][A-Z0-9\s&/,()\-:]{4,70})$/;

  const isSectionHeading = (ln: string, activeQ: QuestionDef | null): boolean => {
    const s = ln.trim();
    if (!s || s.length > 110 || s.endsWith('?')) return false;
    if (explicitSectionRe.test(s)) return true;
    if (namedSectionKeywordRe.test(s)) return true;

    // Numbered ALL-CAPS section like "1. GENERAL INFORMATION" / "2. LIVESTOCK DETAILS"
    const nc = s.match(numSectionCapsRe);
    if (nc && /[A-Z]{3,}/.test(nc[2]) && (!activeQ || nc[2].split(/\s+/).length >= 2)) {
      return true;
    }

    // Uppercase Roman numeral heading like "II. SOCIO-ECONOMIC PROFILE" or "III. Livestock Details:"
    const ur = s.match(upperRomanSecRe);
    if (ur) {
      const rest = ur[2].trim();
      const isAllCaps = rest === rest.toUpperCase() && /[A-Z]{2,}/.test(rest);
      if (isAllCaps || rest.endsWith(':') || sectionHintWordRe.test(rest) || !activeQ) {
        return true;
      }
    }

    // Uppercase letter heading like "B. LIVESTOCK DETAILS" or "B. Livestock Profile:" (NOT short options like "B. Male" or "B. Cow")
    const ua = s.match(upperAlphaSecRe);
    if (ua) {
      const rest = ua[2].trim();
      const isAllCapsMulti = rest === rest.toUpperCase() && rest.split(/\s+/).length >= 2 && /[A-Z]{3,}/.test(rest);
      const hasAlphaLowerOptsOnPrev = Boolean(activeQ?.options?.some((o) => /^[a-h]$/.test(o.code) || /^\d+$/.test(o.code)));
      if (isAllCapsMulti || rest.endsWith(':') || (sectionHintWordRe.test(rest) && (rest.split(/\s+/).length >= 2 || hasAlphaLowerOptsOnPrev || !activeQ))) {
        return true;
      }
    }

    // Standalone ALL-CAPS multi-word heading like "HOUSEHOLD PROFILE" / "LIVESTOCK HOLDINGS"
    if (
      /^[A-Z][A-Z0-9\s&/,()\-:]{6,75}$/.test(s) &&
      s.split(/\s+/).length >= 2 &&
      !/(?:SELECT|TICK|PLEASE|YES|NO|NONE|OTHER)\b/.test(s)
    ) {
      return true;
    }

    return false;
  };

  let title = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded Questionnaire';
  let firstLineConsumed = false;
  if (taggedLines.length > 0) {
    const first = taggedLines[0].line;
    if (!/^(\d+\.|q\.?\s*\d+)/i.test(first) && !isSectionHeading(first, null) && first.length <= 140) {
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
    if (
      currentQuestion.options &&
      currentQuestion.options.length > 0 &&
      !['single_choice', 'multiple_choice', 'dropdown', 'ranking', 'yes_no', 'matrix'].includes(currentQuestion.type)
    ) {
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

  const pageFooterRe = /^(?:page\s*\d+(?:\s*of\s*\d+)?|पृष्ठ\s*\d+(?:\s*\/\s*\d+)?|[-–—]\s*\d+\s*[-–—]|\d{1,3})$/i;
  const qPrefixRe = /^(?:Q\.?\s*|प्र\.?\s*|प्रश्न\s*)(\d+(?:\.\d+)*)[.):\-]?\s*(.+)$/i;
  const plainNumRe = /^(\d{1,3})(?:\.(\d+))?\s*([.)\-:])\s*(.+)$/;
  const parenNumOptRe = /^\((\d{1,2})\)\s*(.+)$/;
  const hindiLetterOptRe = /^\(?([कखगघङचछजझटठडढणतथदधन])\)?[.)\-:]\s*(.+)$/;
  const alphaOptRe = /^\(?([a-zA-Z])\)?[.)]\s*(.+)$/;
  const romanOptRe = /^\(?(i{1,3}|iv|vi{0,3}|ix|x)\)?[.)]\s*(.+)$/i;
  const symbolOptRe = /^(?:\[\s*[xX✓✔]?\s*\]|[☐☑○●□■▪•✓✔–—\-*])\s*(.+)$/;
  const skipHintRe = /(if\s+yes|if\s+no|skip\s+to|go\s+to|यदि\s+हाँ|यदि\s+नहीं|जाएँ)/i;

  let currentQNum: number | null = null;
  let currentQPrefixed = false;
  let lastOptNum: number | null = null;

  const addOptionToCurrent = (optText: string, optCode?: string) => {
    if (!currentQuestion) return;
    const cleaned = optText.trim().replace(/[।,;]+$/, '').trim();
    if (!cleaned) return;
    if (currentOptsInferred) {
      currentQuestion.options = [];
      currentOptsInferred = false;
    }
    currentQuestion.options = currentQuestion.options || [];
    const code = optCode || (slugifyVariableName(cleaned) !== 'var_field' ? slugifyVariableName(cleaned) : `opt_${currentQuestion.options.length + 1}`);
    if (!currentQuestion.options.some((o) => o.label.toLowerCase() === cleaned.toLowerCase())) {
      currentQuestion.options.push({ code, label: cleaned });
    }
    if (/other\s*\(?specify|अन्य\s*\(?लिखें/i.test(cleaned)) {
      currentQuestion.allowOtherSpecify = true;
    }
  };

  /**
   * Splits multiple inline options merged onto one PDF line, e.g.:
   *   "5. Gender:  a) Male   b) Female   c) Other"
   *   "☐ Cow  ☐ Buffalo  ☐ Goat"
   *   "(1) Yes  (2) No"
   *   "(क) नहर  (ख) नलकूप  (ग) तालाब"
   */
  const splitInlineOptions = (line: string): { head: string; opts: Array<{ code: string; label: string; num?: number }> } | null => {
    // Pattern A: checkbox / circle / bullet repeated >= 2 times on one line
    const symSplit = line.split(/\s*(?:\[\s*[xX✓✔]?\s*\]|[☐☑○●□■▪•✓✔])\s*/).map((s) => s.trim());
    if (symSplit.length >= 3) {
      const head = symSplit[0];
      const opts = symSplit
        .slice(1)
        .filter((s) => s.length >= 1 && s.length <= 80)
        .map((s, idx) => ({
          code: slugifyVariableName(s) !== 'var_field' ? slugifyVariableName(s) : `opt_${idx + 1}`,
          label: s,
        }));
      if (opts.length >= 2) return { head, opts };
    }

    // Pattern B: labeled markers repeated >= 2 times: a) / (a) / (क) / क) / (1) / 1) / (i)
    const markerRe = /(?:^|\s)(?:\(([a-zA-Z]|[कखगघङचछजझटठडढणतथदधन]|\d{1,2}|i{1,3}|iv|vi{0,2}|ix|x)\)|([a-zA-Z]|[कखगघङचछजझटठडढणतथदधन]|\d{1,2})[)])\s+/g;
    const matches = Array.from(line.matchAll(markerRe));
    if (matches.length >= 2) {
      const firstIdx = matches[0].index ?? 0;
      const head = line.slice(0, firstIdx).trim();
      const opts: Array<{ code: string; label: string; num?: number }> = [];
      for (let m = 0; m < matches.length; m++) {
        const start = (matches[m].index ?? 0) + matches[m][0].length;
        const end = m + 1 < matches.length ? (matches[m + 1].index ?? line.length) : line.length;
        const lbl = line.slice(start, end).trim();
        const rawCode = (matches[m][1] || matches[m][2] || `${m + 1}`).toLowerCase();
        if (lbl && lbl.length <= 80) {
          const isNum = /^\d+$/.test(rawCode);
          opts.push({ code: rawCode, label: lbl, ...(isNum ? { num: Number(rawCode) } : {}) });
        }
      }
      if (opts.length >= 2) return { head, opts };
    }
    return null;
  };

  /**
   * Extracts inline bracket options like "Caste (General / OBC / SC / ST)" -> options array
   */
  const extractTrailingParenOptions = (text: string): Array<{ code: string; label: string }> | null => {
    const m = text.match(/\(([^)]{3,120})\)\s*[?:.]*$/);
    if (!m?.[1] || !/[\/]/.test(m[1])) return null;
    const parts = m[1].split(/\s*\/\s*/).map((s) => s.trim()).filter((s) => s.length >= 1 && s.length <= 40);
    if (parts.length >= 2 && parts.length <= 10 && !/^specify|लिखें|optional/i.test(parts[0])) {
      return parts.map((p, idx) => ({
        code: slugifyVariableName(p) !== 'var_field' ? slugifyVariableName(p) : `opt_${idx + 1}`,
        label: p,
      }));
    }
    return null;
  };

  const startNewQuestion = (
    fullLabel: string,
    bodyText: string,
    pageNumber: number,
    isOcr: boolean | undefined,
    confidence: number | undefined,
    qNum: number | null,
    prefixed: boolean
  ) => {
    finalizeQuestion();
    if (!currentSection) currentSection = ensureSection('1. General Section');
    const inferred = inferQuestionType(bodyText);
    const lowConf = Boolean(isOcr && (confidence ?? 100) < 75);
    const varName = makeUniqueVar(bodyText, questions.length + 1);
    const hasSkip = skipHintRe.test(fullLabel);
    const bracketOpts = !inferred.options ? extractTrailingParenOptions(bodyText) : null;

    currentQuestion = {
      id: generateId('q'),
      sectionId: currentSection.id,
      order: questions.filter((q) => q.sectionId === currentSection!.id).length,
      type: bracketOpts ? (bracketOpts.length === 2 && bracketOpts.some((o) => /^(yes|हाँ)$/i.test(o.label)) ? 'yes_no' : 'single_choice') : inferred.type,
      variableName: varName,
      exportColumnName: varName,
      label: fullLabel.trim(),
      required: /\*/.test(fullLabel),
      options: inferred.options || (bracketOpts || undefined),
      originalText: fullLabel.trim(),
      sourcePage: pageNumber,
      reviewRequired: (!bracketOpts && inferred.reviewRequired) || lowConf || hasSkip,
      uncertainReason: lowConf
        ? `OCR confidence ${confidence}% (page ${pageNumber}) — verify text carefully`
        : hasSkip
          ? 'Skip/conditional hint detected — configure rule in builder'
          : bracketOpts
            ? undefined
            : inferred.uncertainReason,
    };
    currentOptsInferred = Boolean(inferred.options?.length && !bracketOpts);
    currentQNum = qNum;
    currentQPrefixed = prefixed;
    lastOptNum = null;
  };

  const startIdx = firstLineConsumed ? 1 : 0;
  for (let i = startIdx; i < taggedLines.length; i++) {
    const { line, pageNumber, isOcr, confidence } = taggedLines[i];

    // Skip empty/noise page headers/footers like "Page 2 of 5", "- 3 -", standalone "2"
    if (pageFooterRe.test(line)) continue;

    // 1. Section heading detection (Hindi भाग/खंड/अनुभाग, Sec/Part, Roman II., Letter B., ALL-CAPS & named headers)
    if (isSectionHeading(line, currentQuestion)) {
      finalizeQuestion();
      currentSection = ensureSection(line);
      currentQNum = null;
      currentQPrefixed = false;
      lastOptNum = null;
      continue;
    }

    // 2. Check inline multi-column options on a SINGLE line (super common in PDFs!)
    const inline = splitInlineOptions(line);
    if (inline) {
      if (inline.head && inline.head.length >= 4) {
        // E.g. "5. Gender:  a) Male  b) Female  c) Other"
        const qpm = inline.head.match(qPrefixRe);
        const pnm = !qpm ? inline.head.match(plainNumRe) : null;
        const bodyText = qpm ? qpm[2] : pnm ? pnm[4] : inline.head;
        const qNum = qpm ? Number(qpm[1]) : pnm ? Number(pnm[1]) : null;
        startNewQuestion(inline.head, bodyText, pageNumber, isOcr, confidence, qNum, Boolean(qpm));
      }
      if (currentQuestion) {
        for (const o of inline.opts) {
          addOptionToCurrent(o.label, o.code);
          if (o.num !== undefined) lastOptNum = o.num;
        }
        continue;
      }
    }

    // 3. Explicit Q-prefixed question (e.g. "Q1. ...", "प्र. 2 ...", "प्रश्न 3: ...")
    const qpm = line.match(qPrefixRe);
    if (qpm && qpm[2].length >= 2) {
      startNewQuestion(line, qpm[2], pageNumber, isOcr, confidence, Number(qpm[1]), true);
      continue;
    }

    // 4. Parenthesized numeric option "(1) Option", "(2) Option" -> ALWAYS option if a question is open!
    const pno = line.match(parenNumOptRe);
    if (pno && currentQuestion && pno[2].length <= 120 && !pno[2].endsWith('?')) {
      addOptionToCurrent(pno[2], pno[1]);
      lastOptNum = Number(pno[1]);
      continue;
    }

    // 5. Letter / Hindi Devanagari letter / Roman / checkbox symbol option -> CHECK BEFORE questionRe!
    if (currentQuestion) {
      const hlo = line.match(hindiLetterOptRe);
      if (hlo && hlo[2].length <= 140) {
        addOptionToCurrent(hlo[2], hlo[1]);
        continue;
      }
      const rmo = line.match(romanOptRe);
      // Avoid hijacking single-letter 'I.' sentence or 'X.' when clearly long question
      if (rmo && rmo[2].length <= 140 && !rmo[2].endsWith('?')) {
        addOptionToCurrent(rmo[2], rmo[1].toLowerCase());
        continue;
      }
      const alo = line.match(alphaOptRe);
      if (alo && alo[2].length <= 140 && !alo[2].endsWith('?')) {
        addOptionToCurrent(alo[2], alo[1].toLowerCase());
        continue;
      }
      const syo = line.match(symbolOptRe);
      if (syo && syo[1].length <= 140) {
        addOptionToCurrent(syo[1]);
        continue;
      }
    }

    // 6. Plain numbered line: "1. Text", "2) Text", "1.1 Text" — carefully distinguish QUESTION vs NUMBERED OPTION!
    const pnm = line.match(plainNumRe);
    if (pnm && pnm[4].length >= 1) {
      const num = Number(pnm[1]);
      const isSubDecimal = Boolean(pnm[2]);
      const sep = pnm[3];
      const text = pnm[4].trim();

      const looksLikeNewQuestion =
        text.endsWith('?') ||
        text.endsWith(':') ||
        isSubDecimal ||
        text.length > 95 ||
        (currentQNum !== null && num === currentQNum + 1 && !currentQPrefixed && (lastOptNum === null || num !== lastOptNum + 1));

      const looksLikeNumberedOption =
        Boolean(currentQuestion) &&
        !isSubDecimal &&
        !text.endsWith('?') &&
        text.length <= 95 &&
        !looksLikeNewQuestion &&
        (
          (lastOptNum !== null && num === lastOptNum + 1) ||
          (num === 1 && currentQPrefixed) ||
          (num === 1 && currentQNum !== null && sep === ')') ||
          (num === 1 && currentQNum !== null && (currentQuestion!.label.endsWith('?') || currentQuestion!.label.endsWith(':') || num <= currentQNum)) ||
          (currentQNum !== null && num < currentQNum && num >= 1 && num <= 12)
        );

      if (looksLikeNumberedOption) {
        addOptionToCurrent(text, String(num));
        lastOptNum = num;
        continue;
      }

      if (text.length >= 2) {
        startNewQuestion(line, text, pageNumber, isOcr, confidence, num, false);
        continue;
      }
    }

    // 7. Skip instruction line attached to current question
    const activeQ = currentQuestion as QuestionDef | null;
    if (activeQ && skipHintRe.test(line)) {
      activeQ.description = activeQ.description ? `${activeQ.description} ${line}` : line;
      activeQ.reviewRequired = true;
      activeQ.uncertainReason = activeQ.uncertainReason || 'Skip/conditional instruction found — review logic';
      continue;
    }

    // 8. Standalone unnumbered question ending with '?'
    if (line.endsWith('?') && line.length >= 6) {
      startNewQuestion(line, line, pageNumber, isOcr, confidence, null, false);
      continue;
    }

    // 9. Continuation line: append to current question description or preserve as info_text so NOTHING is dropped
    if (activeQ) {
      activeQ.description = activeQ.description ? `${activeQ.description} ${line}` : line;
      if (activeQ.options && activeQ.options.length > 0 && !activeQ.reviewRequired) {
        activeQ.reviewRequired = true;
        activeQ.uncertainReason = 'Extra text after options preserved in description — verify if it is a separate question/note';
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
  onProgress?: (msg: string) => void,
  options: { pdfMode?: PdfReadMode } = {}
): Promise<ConversionResult> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'doc') {
    throw new Error('Legacy binary .doc files cannot be reliably parsed offline in browsers. Please save as .docx in Word/LibreOffice, convert to PDF, or paste the questionnaire text using Copy-Paste.');
  }
  const originalDataUrl = await readAsDataUrl(file);

  if (ext === 'pdf') {
    const { pages, ocrUsed, warnings } = await extractFromPdf(file, onProgress, options.pdfMode || 'auto');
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
