/**
 * Zero-cost, offline, thesis-grade Microsoft Word (.docx) Research Report Generator
 * with embedded high-DPI Flow Charts & Statistical Charts (Hindi/Devanagari safe!).
 *
 * Uses open-source `docx` + HTML5 Canvas (client-side only, no server/API required).
 * Works on Desktop browsers, Mobile PWA, and native Capacitor Android APK.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import type {
  ConditionGroup,
  GeoUnit,
  QuestionDef,
  QuestionnaireVersion,
  ResearchProject,
  SurveyResponse,
} from '../types';
import { getEffectiveAnswers, runDataQualityAudit } from './dataQuality';
import { triggerFileDownload } from './excelExport';
import { formatLabel } from './logic';
import {
  computeCrossTab,
  computeDescriptive,
  computeFrequency,
  computeHistogram,
  computeMatrixAnalysis,
  computeMultipleResponse,
  computeRankingAnalysis,
  computeSitapurEmpowermentScores,
  formatPValue,
  hasSitapurEmpowermentVars,
  round,
} from './statistics';
import {
  type AnalysisNote,
  buildCrossTabNote,
  buildDataQualityNote,
  buildDescriptiveNote,
  buildFrequencyNote,
  buildMatrixNote,
  buildMultiSelectNote,
  buildOverviewNote,
  buildRankingNote,
  buildWeiNote,
} from './analysisNotes';

export interface WordExportOptions {
  project: ResearchProject;
  responses: SurveyResponse[];
  geoUnits?: GeoUnit[];
  versions?: QuestionnaireVersion[];
  language?: 'en' | 'hi' | 'both';
  anonymize?: boolean;
  includeFlowCharts?: boolean;
  includeCharts?: boolean;
  includeCodebook?: boolean;
  includeRawDataAppendix?: boolean;
  filename?: string;
}

export interface WordReportSummary {
  fileName: string;
  recordCount: number;
  sectionsIncluded: string[];
  flowchartCount: number;
  chartCount: number;
}

const NUMERIC_TYPES = new Set([
  'integer',
  'decimal',
  'currency',
  'percentage',
  'rating',
  'linear_scale',
  'calculated',
]);
const CATEGORICAL_TYPES = new Set(['single_choice', 'dropdown', 'yes_no']);
const NON_DATA_TYPES = new Set([
  'section_heading',
  'info_text',
  'repeating_group',
  'household_members',
  'livestock_records',
  'agricultural_records',
  'multiple_observations',
]);

const PALETTE = {
  primary: '0F4C5C', // Deep research teal-navy
  accent: '0F766E', // Emerald teal
  dark: '1E293B',
  muted: '475569',
  subtle: '64748B',
  zebra: 'F8FAFC',
  tint: 'ECFDF5',
  tintBlue: 'F0F9FF',
  border: 'CBD5E1',
  lightBorder: 'E2E8F0',
};

const CHART_COLORS = [
  '#0F4C5C',
  '#0F766E',
  '#2563EB',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#059669',
  '#0284C7',
  '#EA580C',
  '#4F46E5',
];

const CANVAS_FONT = '"Noto Sans Devanagari", "Nirmala UI", "Mangal", "Inter", system-ui, -apple-system, sans-serif';
const DOCX_FONT = 'Calibri';

interface RenderedPng {
  data: Uint8Array;
  width: number; // Word display width (px)
  height: number; // Word display height (px)
}

function dataUrlToUint8(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function canUseCanvas(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext && c.getContext('2d'));
  } catch {
    return false;
  }
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (!canUseCanvas()) return null;
  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  return { canvas, ctx };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2): string[] {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (lines.length < maxLines && current) {
    const remainingStart = lines.join(' ').length;
    const rest = cleaned.slice(remainingStart).trim();
    if (rest && ctx.measureText(rest).width > maxWidth) {
      let truncated = rest;
      while (truncated.length > 3 && ctx.measureText(`${truncated}…`).width > maxWidth) {
        truncated = truncated.slice(0, -1);
      }
      lines.push(`${truncated}…`);
    } else {
      lines.push(current);
    }
  }
  return lines;
}

function drawArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color = '#475569') {
  const head = 8;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFlowBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  stepLabel: string,
  title: string,
  subtitle: string,
  fill: string,
  border: string,
  titleColor = '#0F172A'
) {
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.strokeStyle = border;
  ctx.stroke();

  // Step pill
  if (stepLabel) {
    ctx.font = `700 10px ${CANVAS_FONT}`;
    ctx.fillStyle = border;
    ctx.textAlign = 'center';
    ctx.fillText(stepLabel.toUpperCase(), x + w / 2, y + 18);
  }

  // Title
  ctx.font = `700 12.5px ${CANVAS_FONT}`;
  ctx.fillStyle = titleColor;
  ctx.textAlign = 'center';
  const tLines = wrapText(ctx, title, w - 18, 2);
  tLines.forEach((ln, idx) => ctx.fillText(ln, x + w / 2, y + (stepLabel ? 36 : 28) + idx * 16));

  // Subtitle
  if (subtitle) {
    ctx.font = `500 10.5px ${CANVAS_FONT}`;
    ctx.fillStyle = '#475569';
    const subY = y + (stepLabel ? 36 : 28) + tLines.length * 16 + 4;
    const sLines = wrapText(ctx, subtitle, w - 18, 2);
    sLines.forEach((ln, idx) => ctx.fillText(ln, x + w / 2, subY + idx * 14));
  }
  ctx.restore();
}

function finalizeChart(canvas: HTMLCanvasElement, logicalW: number, logicalH: number, maxDocW = 600): RenderedPng {
  const scale = Math.min(1, maxDocW / logicalW);
  return {
    data: dataUrlToUint8(canvas.toDataURL('image/png')),
    width: Math.round(logicalW * scale),
    height: Math.round(logicalH * scale),
  };
}

// ============================================================================
// FLOW CHART RENDERERS (100% Dynamic from Live Project Data)
// ============================================================================

function renderResearchWorkflowFlowchart(params: {
  project: ResearchProject;
  sectionCount: number;
  questionCount: number;
  recordCount: number;
  issueCount: number;
  activeMethodCount: number;
}): RenderedPng | null {
  const W = 760;
  const H = 310;
  const made = makeCanvas(W, H);
  if (!made) return null;
  const { canvas, ctx } = made;

  // Header strip
  roundRect(ctx, 10, 10, W - 20, H - 20, 12);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#0F4C5C';
  ctx.font = `700 15px ${CANVAS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('Research Methodology & Data Workflow Flowchart', W / 2, 38);
  ctx.fillStyle = '#64748B';
  ctx.font = `500 11px ${CANVAS_FONT}`;
  ctx.fillText(`${params.project.code} — ${params.project.studyArea || params.project.topic || params.project.title}`.slice(0, 88), W / 2, 56);

  const bw = 206;
  const bh = 90;
  const x1 = 36;
  const x2 = 277;
  const x3 = 518;
  const y1 = 78;
  const y2 = 196;

  // Row 1 (Left → Right)
  drawFlowBox(
    ctx, x1, y1, bw, bh, 'Stage 1',
    'Project & Study Design',
    `${params.project.methodology || 'Primary Survey'} · Target: ${params.project.targetSampleSize || 'Custom'}`,
    '#EFF6FF', '#2563EB'
  );
  drawFlowBox(
    ctx, x2, y1, bw, bh, 'Stage 2',
    'Digital Questionnaire',
    `${params.sectionCount} Section(s) · ${params.questionCount} Variable(s)`,
    '#ECFDF5', '#0F766E'
  );
  drawFlowBox(
    ctx, x3, y1, bw, bh, 'Stage 3',
    'Field Data Collection',
    `n = ${params.recordCount} Respondent(s) collected`,
    '#F0FDFA', '#0F4C5C'
  );

  // Row 2 (Right → Left snake flow so arrows are crisp and uncluttered!)
  drawFlowBox(
    ctx, x3, y2, bw, bh, 'Stage 4',
    'Data Quality Audit',
    params.issueCount === 0 ? '0 critical anomalies detected' : `${params.issueCount} review warning(s) flagged`,
    params.issueCount === 0 ? '#ECFDF5' : '#FFFBEB',
    params.issueCount === 0 ? '#059669' : '#D97706'
  );
  drawFlowBox(
    ctx, x2, y2, bw, bh, 'Stage 5',
    'Statistical Analysis',
    `${params.activeMethodCount} active method(s) applied`,
    '#F5F3FF', '#7C3AED'
  );
  drawFlowBox(
    ctx, x1, y2, bw, bh, 'Stage 6',
    'Research Outputs',
    'Word (.docx) · Excel (.xlsx) · GIS',
    '#ECFEFF', '#0284C7'
  );

  // Arrows
  drawArrow(ctx, x1 + bw + 4, y1 + bh / 2, x2 - 4, y1 + bh / 2, '#0F4C5C');
  drawArrow(ctx, x2 + bw + 4, y1 + bh / 2, x3 - 4, y1 + bh / 2, '#0F4C5C');
  drawArrow(ctx, x3 + bw / 2, y1 + bh + 4, x3 + bw / 2, y2 - 4, '#0F4C5C');
  drawArrow(ctx, x3 - 4, y2 + bh / 2, x2 + bw + 4, y2 + bh / 2, '#0F4C5C');
  drawArrow(ctx, x2 - 4, y2 + bh / 2, x1 + bw + 4, y2 + bh / 2, '#0F4C5C');

  return finalizeChart(canvas, W, H, 610);
}

function renderDataPipelineFlowchart(params: {
  total: number;
  approved: number;
  submitted: number;
  draft: number;
  methods: string[];
}): RenderedPng | null {
  const W = 760;
  const H = 265;
  const made = makeCanvas(W, H);
  if (!made) return null;
  const { canvas, ctx } = made;

  roundRect(ctx, 10, 10, W - 20, H - 20, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#0F4C5C';
  ctx.font = `700 14.5px ${CANVAS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('Data Processing & Analytical Pipeline Flowchart', W / 2, 36);

  // Left: Total Collected
  drawFlowBox(ctx, 28, 102, 140, 82, 'Input', `n = ${params.total}`, 'Total Responses', '#EFF6FF', '#2563EB');

  // Middle column: Status split
  const statusItems = [
    { label: `Approved: ${params.approved}`, color: '#059669', fill: '#ECFDF5', y: 56 },
    { label: `Submitted: ${params.submitted}`, color: '#0F4C5C', fill: '#F0FDFA', y: 118 },
    { label: `Draft: ${params.draft}`, color: '#D97706', fill: '#FFFBEB', y: 180 },
  ];
  for (const s of statusItems) {
    roundRect(ctx, 218, s.y, 148, 48, 8);
    ctx.fillStyle = s.fill;
    ctx.fill();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 12px ${CANVAS_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(s.label, 218 + 74, s.y + 29);

    drawArrow(ctx, 170, 143, 215, s.y + 24, '#64748B');
    drawArrow(ctx, 368, s.y + 24, 413, 143, '#64748B');
  }

  // Center-right: Clean Analysis Engine
  drawFlowBox(ctx, 416, 102, 134, 82, 'Engine', 'Exact Analysis', 'Offline JS Stats', '#F5F3FF', '#7C3AED');

  // Far right: Active Methods list box
  const mList = params.methods.length > 0 ? params.methods : ['Descriptive Stats'];
  const boxH = Math.max(110, Math.min(188, mList.length * 24 + 26));
  const boxY = Math.max(54, 143 - boxH / 2);
  roundRect(ctx, 588, boxY, 152, boxH, 10);
  ctx.fillStyle = '#F0F9FF';
  ctx.fill();
  ctx.strokeStyle = '#0284C7';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = '#0369A1';
  ctx.font = `700 10.5px ${CANVAS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('APPLIED OUTPUTS', 588 + 76, boxY + 18);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1E293B';
  ctx.font = `600 10.5px ${CANVAS_FONT}`;
  mList.slice(0, 7).forEach((m, i) => {
    const line = wrapText(ctx, `• ${m}`, 136, 1)[0];
    ctx.fillText(line, 598, boxY + 38 + i * 21);
  });

  drawArrow(ctx, 552, 143, 585, 143, '#0F4C5C');

  return finalizeChart(canvas, W, H, 610);
}

function summarizeCondition(cond: ConditionGroup | undefined): string {
  if (!cond?.rules?.length) return '';
  return cond.rules
    .map((r) => `${r.sourceVariable} ${r.operator} ${Array.isArray(r.value) ? r.value.join('/') : String(r.value ?? '')}`)
    .join(` ${cond.logic} `);
}

function renderQuestionnaireLogicFlowchart(
  version: QuestionnaireVersion | undefined,
  language: 'en' | 'hi' | 'both'
): RenderedPng | null {
  if (!version || version.sections.length === 0) return null;
  const sections = [...version.sections].sort((a, b) => a.order - b.order);
  const cols = sections.length <= 3 ? sections.length : 3;
  const rows = Math.ceil(sections.length / cols);
  const W = 760;
  const cellW = Math.floor((W - 60 - (cols - 1) * 24) / cols);
  const cellH = 88;
  const rowGap = 32;
  const H = Math.max(220, 86 + rows * (cellH + rowGap) + 28);

  const made = makeCanvas(W, H);
  if (!made) return null;
  const { canvas, ctx } = made;

  roundRect(ctx, 10, 10, W - 20, H - 20, 12);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#0F4C5C';
  ctx.font = `700 14.5px ${CANVAS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('Questionnaire Structure & Skip-Logic Flow Diagram', W / 2, 36);
  ctx.fillStyle = '#64748B';
  ctx.font = `500 10.5px ${CANVAS_FONT}`;
  ctx.fillText(
    `${sections.length} Section(s) · ${version.questions.filter((q) => !NON_DATA_TYPES.has(q.type)).length} Data Variable(s) · v${version.versionNumber}`,
    W / 2,
    54
  );

  const centers: Array<{ x: number; y: number; row: number }> = [];
  sections.forEach((sec, idx) => {
    const r = Math.floor(idx / cols);
    const colRaw = idx % cols;
    // Snake direction for clean arrows between rows
    const c = r % 2 === 0 ? colRaw : cols - 1 - colRaw;
    const x = 30 + c * (cellW + 24);
    const y = 74 + r * (cellH + rowGap);
    const secQs = version.questions.filter((q) => q.sectionId === sec.id && !NON_DATA_TYPES.has(q.type));
    const condCount = secQs.filter((q) => q.condition?.rules?.length).length;
    const secTitle = formatLabel(sec.title, sec.titleHi, language);
    const sub = `${secQs.length} Qs${condCount > 0 ? ` · ${condCount} conditional` : ''}`;

    drawFlowBox(
      ctx,
      x,
      y,
      cellW,
      cellH,
      `Section ${idx + 1}`,
      secTitle,
      sub,
      condCount > 0 ? '#FFFBEB' : '#ECFDF5',
      condCount > 0 ? '#D97706' : '#0F766E'
    );
    centers.push({ x: x + cellW / 2, y: y + cellH / 2, row: r });

    if (idx > 0) {
      const prev = centers[idx - 1];
      if (prev.row === r) {
        const dir = r % 2 === 0 ? 1 : -1;
        drawArrow(ctx, prev.x + (dir * cellW) / 2 + dir * 2, prev.y, x + cellW / 2 - (dir * cellW) / 2 - dir * 2, y + cellH / 2, '#0F4C5C');
      } else {
        drawArrow(ctx, prev.x, prev.y + cellH / 2 + 2, x + cellW / 2, y - 2, '#0F4C5C');
      }
    }
  });

  // Footer note for conditional skip rules count
  const skipNotes = version.questions
    .filter((q) => q.condition?.rules?.length)
    .slice(0, 2)
    .map((q) => `${q.variableName} ⇐ (${summarizeCondition(q.condition)})`);
  if (skipNotes.length > 0) {
    ctx.fillStyle = '#475569';
    ctx.font = `500 9.5px ${CANVAS_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`Sample Skip Logic: ${skipNotes.join('  |  ')}`.slice(0, 115), W / 2, H - 22);
  }

  return finalizeChart(canvas, W, H, 610);
}

// ============================================================================
// STATISTICAL CHART RENDERERS (High-DPI PNG)
// ============================================================================

function renderVerticalBarChartPng(
  title: string,
  subtitle: string,
  items: Array<{ label: string; count: number; pct: number }>,
  accent = '#0F4C5C'
): RenderedPng | null {
  if (items.length === 0) return null;
  const W = 720;
  const H = 310;
  const made = makeCanvas(W, H);
  if (!made) return null;
  const { canvas, ctx } = made;

  ctx.fillStyle = '#0F4C5C';
  ctx.font = `700 13.5px ${CANVAS_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(wrapText(ctx, title, W - 44, 1)[0], 22, 26);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 10.5px ${CANVAS_FONT}`;
  ctx.fillText(subtitle, 22, 43);

  const padL = 48;
  const padR = 24;
  const padT = 62;
  const padB = 80;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(1, ...items.map((d) => d.count));

  // Gridlines
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gy = padT + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(W - padR, gy);
    ctx.stroke();

    const tick = round(maxVal * (1 - i / 4), 1);
    ctx.fillStyle = '#64748B';
    ctx.font = `500 10px ${CANVAS_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(tick), padL - 8, gy + 3);
  }

  // Axes
  ctx.strokeStyle = '#94A3B8';
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, padT + plotH);
  ctx.lineTo(W - padR, padT + plotH);
  ctx.stroke();

  const slotW = plotW / items.length;
  const barW = Math.min(62, Math.max(18, slotW * 0.62));

  items.forEach((d, idx) => {
    const bh = (d.count / maxVal) * plotH;
    const x = padL + idx * slotW + (slotW - barW) / 2;
    const y = padT + plotH - bh;

    roundRect(ctx, x, y, barW, Math.max(2, bh), 4);
    ctx.fillStyle = accent;
    ctx.fill();

    // Value label above bar
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 10px ${CANVAS_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${d.count} (${d.pct}%)`, x + barW / 2, Math.max(padT - 4, y - 5));

    // X-axis wrapped label
    ctx.fillStyle = '#334155';
    ctx.font = `500 9.5px ${CANVAS_FONT}`;
    const lines = wrapText(ctx, d.label, Math.max(58, slotW - 6), 3);
    lines.forEach((ln, li) => ctx.fillText(ln, x + barW / 2, padT + plotH + 14 + li * 12));
  });

  return finalizeChart(canvas, W, H, 585);
}

function renderHorizontalBarChartPng(
  title: string,
  subtitle: string,
  items: Array<{ label: string; value: number; display: string }>,
  accent = '#0F766E'
): RenderedPng | null {
  if (items.length === 0) return null;
  const shown = items.slice(0, 12);
  const rowH = 30;
  const W = 720;
  const H = Math.max(175, 86 + shown.length * rowH);
  const made = makeCanvas(W, H);
  if (!made) return null;
  const { canvas, ctx } = made;

  ctx.fillStyle = '#0F4C5C';
  ctx.font = `700 13.5px ${CANVAS_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(wrapText(ctx, title, W - 44, 1)[0], 22, 26);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 10.5px ${CANVAS_FONT}`;
  ctx.fillText(subtitle, 22, 43);

  const labelW = 240;
  const padL = labelW + 16;
  const padR = 96;
  const plotW = W - padL - padR;
  const maxVal = Math.max(1, ...shown.map((d) => d.value));

  shown.forEach((d, idx) => {
    const cy = 62 + idx * rowH;
    const lbl = wrapText(ctx, d.label, labelW - 12, 1)[0];
    ctx.fillStyle = '#1E293B';
    ctx.font = `500 10.5px ${CANVAS_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(lbl, labelW, cy + 16);

    // Track
    roundRect(ctx, padL, cy + 4, plotW, 17, 4);
    ctx.fillStyle = '#F1F5F9';
    ctx.fill();

    // Fill
    const bw = (Math.max(0, d.value) / maxVal) * plotW;
    if (bw > 0) {
      roundRect(ctx, padL, cy + 4, Math.max(4, bw), 17, 4);
      ctx.fillStyle = idx === 0 ? '#0F4C5C' : accent;
      ctx.fill();
    }

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 10px ${CANVAS_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(d.display, padL + Math.max(4, bw) + 8, cy + 16);
  });

  return finalizeChart(canvas, W, H, 585);
}

function renderStackedMatrixChartPng(
  title: string,
  subtitle: string,
  rows: Array<{ label: string; percentages: Record<string, number> }>,
  cols: Array<{ code: string; label: string }>
): RenderedPng | null {
  if (rows.length === 0 || cols.length === 0) return null;
  const rowH = 32;
  const W = 720;
  const H = Math.max(195, 114 + rows.length * rowH);
  const made = makeCanvas(W, H);
  if (!made) return null;
  const { canvas, ctx } = made;

  ctx.fillStyle = '#0F4C5C';
  ctx.font = `700 13.5px ${CANVAS_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(wrapText(ctx, title, W - 44, 1)[0], 22, 26);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 10.5px ${CANVAS_FONT}`;
  ctx.fillText(subtitle, 22, 43);

  // Legend
  let lx = 22;
  cols.forEach((c, ci) => {
    ctx.fillStyle = CHART_COLORS[ci % CHART_COLORS.length];
    roundRect(ctx, lx, 54, 12, 12, 2);
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.font = `600 10px ${CANVAS_FONT}`;
    const shortLbl = wrapText(ctx, c.label, 120, 1)[0];
    ctx.fillText(shortLbl, lx + 16, 64);
    lx += Math.min(145, ctx.measureText(shortLbl).width + 32);
  });

  const labelW = 240;
  const padL = labelW + 16;
  const padR = 24;
  const plotW = W - padL - padR;

  rows.forEach((r, ri) => {
    const cy = 84 + ri * rowH;
    const lbl = wrapText(ctx, r.label, labelW - 12, 1)[0];
    ctx.fillStyle = '#1E293B';
    ctx.font = `500 10.5px ${CANVAS_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(lbl, labelW, cy + 16);

    let cx = padL;
    cols.forEach((c, ci) => {
      const pct = Math.max(0, Number(r.percentages[c.code] || 0));
      const sw = (pct / 100) * plotW;
      if (sw > 0.5) {
        ctx.fillStyle = CHART_COLORS[ci % CHART_COLORS.length];
        ctx.fillRect(cx, cy + 3, sw, 20);
        if (sw >= 34) {
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 9.5px ${CANVAS_FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText(`${round(pct, 0)}%`, cx + sw / 2, cy + 16);
        }
        cx += sw;
      }
    });
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(padL, cy + 3, plotW, 20);
  });

  return finalizeChart(canvas, W, H, 585);
}

function renderHistogramPng(
  title: string,
  subtitle: string,
  bins: Array<{ label: string; count: number }>,
  accent = '#2563EB'
): RenderedPng | null {
  if (bins.length === 0) return null;
  const total = bins.reduce((s, b) => s + b.count, 0);
  return renderVerticalBarChartPng(
    title,
    subtitle,
    bins.map((b) => ({
      label: b.label,
      count: b.count,
      pct: total > 0 ? round((b.count / total) * 100, 1) : 0,
    })),
    accent
  );
}

// ============================================================================
// DOCX TABLE & TYPOGRAPHY HELPERS
// ============================================================================

const THIN_BORDER = { style: BorderStyle.SINGLE, size: 4, color: PALETTE.lightBorder };
const HEADER_BORDER = { style: BorderStyle.SINGLE, size: 8, color: PALETTE.primary };

function pHeading(text: string, level: typeof HeadingLevel[keyof typeof HeadingLevel] = HeadingLevel.HEADING_1): Paragraph {
  const isH1 = level === HeadingLevel.HEADING_1;
  return new Paragraph({
    heading: level,
    spacing: { before: isH1 ? 260 : 180, after: isH1 ? 100 : 70 },
    border: isH1 ? { bottom: { style: BorderStyle.SINGLE, size: 12, color: PALETTE.primary, space: 4 } } : undefined,
    children: [
      new TextRun({
        text,
        bold: true,
        font: DOCX_FONT,
        size: isH1 ? 28 : 22,
        color: isH1 ? PALETTE.primary : PALETTE.dark,
      }),
    ],
  });
}

function pBody(text: string, opts?: { bold?: boolean; italic?: boolean; size?: number; color?: string; after?: number }): Paragraph {
  return new Paragraph({
    spacing: { before: 40, after: opts?.after ?? 80 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold,
        italics: opts?.italic,
        font: DOCX_FONT,
        size: opts?.size ?? 20,
        color: opts?.color ?? PALETTE.dark,
      }),
    ],
  });
}

function pImage(img: RenderedPng, caption: string): Array<Paragraph> {
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 100, after: 40 },
      children: [
        new ImageRun({
          type: 'png',
          data: img.data,
          transformation: { width: img.width, height: img.height },
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 140 },
      children: [
        new TextRun({
          text: caption,
          italics: true,
          font: DOCX_FONT,
          size: 17,
          color: PALETTE.subtle,
        }),
      ],
    }),
  ];
}

function styledTable(headers: string[], rows: Array<Array<string | number>>, colWidthsPct?: number[]): Table {
  const numCols = headers.length;
  const pct = colWidthsPct && colWidthsPct.length === numCols ? colWidthsPct : headers.map(() => Math.round(100 / numCols));

  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h, ci) =>
        new TableCell({
          width: { size: pct[ci], type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: PALETTE.primary },
          verticalAlign: VerticalAlign.CENTER,
          borders: { top: HEADER_BORDER, bottom: HEADER_BORDER, left: THIN_BORDER, right: THIN_BORDER },
          margins: { top: 80, bottom: 80, left: 90, right: 90 },
          children: [
            new Paragraph({
              alignment: ci === 0 ? AlignmentType.LEFT : AlignmentType.CENTER,
              children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', font: DOCX_FONT, size: 17 })],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (r, ri) =>
      new TableRow({
        children: r.map(
          (val, ci) =>
            new TableCell({
              width: { size: pct[ci], type: WidthType.PERCENTAGE },
              shading: ri % 2 === 1 ? { type: ShadingType.CLEAR, color: 'auto', fill: PALETTE.zebra } : undefined,
              verticalAlign: VerticalAlign.CENTER,
              borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
              margins: { top: 60, bottom: 60, left: 90, right: 90 },
              children: [
                new Paragraph({
                  alignment: ci === 0 ? AlignmentType.LEFT : AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: val === null || val === undefined || val === '' ? '—' : String(val),
                      font: DOCX_FONT,
                      size: 17,
                      color: PALETTE.dark,
                    }),
                  ],
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

function pNoteBox(note: AnalysisNote): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: PALETTE.tintBlue },
            borders: {
              top: THIN_BORDER,
              bottom: THIN_BORDER,
              right: THIN_BORDER,
              left: { style: BorderStyle.SINGLE, size: 20, color: PALETTE.primary },
            },
            margins: { top: 90, bottom: 90, left: 130, right: 110 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 45 },
                children: [
                  new TextRun({ text: note.title, bold: true, size: 17, color: PALETTE.primary, font: DOCX_FONT }),
                ],
              }),
              new Paragraph({
                spacing: { before: 15, after: 30 },
                children: [
                  new TextRun({ text: 'Kaun sa data liya (Data Used): ', bold: true, size: 16, color: PALETTE.primary, font: DOCX_FONT }),
                  new TextRun({ text: note.dataUsed, size: 16, color: PALETTE.dark, font: DOCX_FONT }),
                ],
              }),
              new Paragraph({
                spacing: { before: 15, after: 30 },
                children: [
                  new TextRun({ text: 'Kyu kiya (Why): ', bold: true, size: 16, color: PALETTE.accent, font: DOCX_FONT }),
                  new TextRun({ text: note.whyDone, size: 16, color: PALETTE.dark, font: DOCX_FONT }),
                ],
              }),
              new Paragraph({
                spacing: { before: 15, after: 0 },
                children: [
                  new TextRun({ text: 'Kaise kiya (How): ', bold: true, size: 16, color: '6D28D9', font: DOCX_FONT }),
                  new TextRun({ text: note.howDone, size: 16, color: PALETTE.dark, font: DOCX_FONT }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function formatOptLabel(q: QuestionDef | undefined, code: unknown, lang: 'en' | 'hi' | 'both'): string {
  const s = String(code ?? '').trim();
  if (!q) return s;
  if (q.type === 'yes_no') {
    if (s.toLowerCase() === 'yes') return formatLabel('Yes', 'हाँ', lang);
    if (s.toLowerCase() === 'no') return formatLabel('No', 'नहीं', lang);
  }
  const opt = q.options?.find((o) => String(o.code).trim() === s);
  if (!opt) return s;
  return formatLabel(opt.label, opt.labelHi, lang);
}

// ============================================================================
// MAIN WORD DOCUMENT BUILDER
// ============================================================================

export function buildResearchWordDocument(options: WordExportOptions): {
  doc: Document;
  summary: WordReportSummary;
} {
  const {
    project,
    responses,
    geoUnits = [],
    versions = [],
    language = 'both',
    anonymize = false,
    includeFlowCharts = true,
    includeCharts = true,
    includeCodebook = true,
    includeRawDataAppendix = false,
  } = options;

  const sortedVersions = [...versions].sort((a, b) => a.versionNumber - b.versionNumber);
  const latestVersion = sortedVersions[sortedVersions.length - 1];
  const qMap = new Map<string, QuestionDef>();
  for (const v of sortedVersions) {
    for (const q of v.questions) {
      if (!NON_DATA_TYPES.has(q.type) && q.variableName) qMap.set(q.variableName, q);
    }
  }
  const questions = Array.from(qMap.values()).filter((q) => !(anonymize && q.isPersonalIdentifier));
  const answersList = responses.map((r) => getEffectiveAnswers(r));

  const numericQs = questions.filter((q) => NUMERIC_TYPES.has(q.type));
  const categoricalQs = questions.filter((q) => CATEGORICAL_TYPES.has(q.type));
  const multiQs = questions.filter((q) => q.type === 'multiple_choice');
  const rankingQs = questions.filter((q) => q.type === 'ranking');
  const matrixQs = questions.filter((q) => q.type === 'matrix');
  const hasWei = hasSitapurEmpowermentVars(questions.map((q) => q.variableName));

  // Quality audit (suppress false geo mismatch when project has no geoUnits)
  const versionsMap = new Map(versions.map((v) => [v.id, v]));
  const rawAudit = runDataQualityAudit(project.id, responses, versionsMap);
  const realIssues = rawAudit.issues.filter((i) => !(geoUnits.length === 0 && i.ruleType === 'geo_mismatch'));

  const approvedCount = responses.filter((r) => r.status === 'approved').length;
  const submittedCount = responses.filter((r) => r.status === 'submitted').length;
  const draftCount = responses.filter((r) => r.status === 'draft').length;

  const appliedMethods: string[] = [];
  if (numericQs.length > 0) appliedMethods.push('Descriptive Stats');
  if (categoricalQs.length > 0) appliedMethods.push('Frequency Analysis');
  if (multiQs.length > 0) appliedMethods.push('Multiple-Response');
  if (rankingQs.length > 0) appliedMethods.push('Borda & Mean Rank');
  if (matrixQs.length > 0) appliedMethods.push('Matrix / Grid');
  if (hasWei) appliedMethods.push('Empowerment Index');
  if (categoricalQs.length >= 2) appliedMethods.push('Cross-Tab & χ² Test');

  const children: Array<Paragraph | Table> = [];
  const sectionsIncluded: string[] = [];
  const methodologyNotes: AnalysisNote[] = [];
  const addNoteBox = (note: AnalysisNote) => {
    methodologyNotes.push(note);
    children.push(new Paragraph({ spacing: { before: 70, after: 0 }, children: [] }));
    children.push(pNoteBox(note));
    children.push(new Paragraph({ spacing: { before: 0, after: 70 }, children: [] }));
  };
  let flowchartCount = 0;
  let chartCount = 0;

  // ── COVER / TITLE PAGE ───────────────────────────────────────────────────
  children.push(
    new Paragraph({ spacing: { before: 1200, after: 180 }, alignment: AlignmentType.CENTER, children: [
      new TextRun({ text: 'RESEARCH DATA ANALYSIS REPORT', bold: true, color: PALETTE.accent, size: 22, font: DOCX_FONT }),
    ]}),
    new Paragraph({ spacing: { before: 120, after: 200 }, alignment: AlignmentType.CENTER, children: [
      new TextRun({ text: project.title, bold: true, color: PALETTE.primary, size: 42, font: DOCX_FONT }),
    ]}),
    new Paragraph({ spacing: { before: 60, after: 320 }, alignment: AlignmentType.CENTER, children: [
      new TextRun({ text: project.topic || project.studyArea || 'Geographical & Social Science Research', italics: true, color: PALETTE.muted, size: 24, font: DOCX_FONT }),
    ]}),
    new Paragraph({
      spacing: { before: 100, after: 400 },
      alignment: AlignmentType.CENTER,
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: PALETTE.primary, space: 12 } },
      children: [new TextRun({ text: `Project Code: ${project.code}  •  Sample Analyzed: n = ${responses.length}`, bold: true, size: 22, color: PALETTE.dark, font: DOCX_FONT })],
    })
  );

  const metaRows: Array<[string, string]> = [
    ['Study Area', project.studyArea || '—'],
    ['Research Methodology', project.methodology || 'Primary Survey'],
    ['Sampling Technique', project.samplingTechnique || '—'],
    ['Target Sample Size', project.targetSampleSize ? String(project.targetSampleSize) : '—'],
    ['Collected Records (n)', String(responses.length)],
    ['Questionnaire Version', latestVersion ? `v${latestVersion.versionNumber} (${latestVersion.sections.length} sections, ${questions.length} variables)` : `${questions.length} variables`],
    ['Research Period', project.researchPeriod || '—'],
    ['Report Generated', new Date().toLocaleString()],
    ['Privacy Mode', anonymize ? 'Anonymized (PII Hidden)' : 'Standard Full Research Copy'],
  ];
  children.push(styledTable(['Research Metadata', 'Value'], metaRows, [38, 62]));
  children.push(
    new Paragraph({
      spacing: { before: 460 },
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: 'Generated offline by KumarAmit Data Collection Tool — Zero-Cost Research Suite', italics: true, size: 18, color: PALETTE.subtle, font: DOCX_FONT })],
    }),
    new Paragraph({ children: [new PageBreak()] })
  );

  // ── 1. EXECUTIVE OVERVIEW ───────────────────────────────────────────────
  sectionsIncluded.push('Executive Summary');
  children.push(pHeading('1. Executive Summary & Dataset Overview'));
  if (project.objectives) {
    children.push(pBody(`Research Objectives: ${project.objectives}`, { size: 19, color: PALETTE.muted }));
  }
  const overviewRows: Array<Array<string | number>> = [
    ['Total Survey Records Analyzed (n)', responses.length],
    ['Approved / Submitted / Draft', `${approvedCount} / ${submittedCount} / ${draftCount}`],
    ['Total Questionnaire Sections', latestVersion?.sections.length ?? 0],
    ['Total Analyzed Variables', questions.length],
    ['Numeric / Currency / % Variables', numericQs.length],
    ['Single-Choice / Categorical Variables', categoricalQs.length],
    ['Multiple-Choice / Ranking / Matrix', `${multiQs.length} / ${rankingQs.length} / ${matrixQs.length}`],
    ['Data Quality Warnings', realIssues.length],
  ];
  children.push(styledTable(['Indicator', 'Count / Value'], overviewRows, [62, 38]));
  addNoteBox(
    buildOverviewNote({
      totalRecords: responses.length,
      numericCount: numericQs.length,
      categoricalCount: categoricalQs.length,
      multiCount: multiQs.length,
      rankingCount: rankingQs.length,
      matrixCount: matrixQs.length,
      lang: language,
    })
  );

  // ── 2. FLOW CHARTS ──────────────────────────────────────────────────────
  if (includeFlowCharts) {
    const wf = renderResearchWorkflowFlowchart({
      project,
      sectionCount: latestVersion?.sections.length ?? 0,
      questionCount: questions.length,
      recordCount: responses.length,
      issueCount: realIssues.length,
      activeMethodCount: appliedMethods.length,
    });
    const pipe = renderDataPipelineFlowchart({
      total: responses.length,
      approved: approvedCount,
      submitted: submittedCount,
      draft: draftCount,
      methods: appliedMethods,
    });
    const qFlow = renderQuestionnaireLogicFlowchart(latestVersion, language);

    sectionsIncluded.push('Research & Methodology Flow Charts');
    children.push(pHeading('2. Research Workflow & Methodology Flow Charts'));
    children.push(pBody('Visual flow diagrams automatically generated from your live project structure, questionnaire sections, skip logic, and collected sample.', { italic: true, size: 18, color: PALETTE.subtle }));

    if (wf) {
      children.push(...pImage(wf, `Figure 1. End-to-End Research Methodology & Data Workflow Flowchart (${project.code}, n = ${responses.length}).`));
      flowchartCount++;
    } else {
      children.push(pBody('• Stages: Project Design → Digital Questionnaire → Field Collection (n=' + responses.length + ') → Quality Audit → Statistical Analysis → Word/Excel/GIS Outputs.', { size: 18 }));
    }
    if (pipe) {
      children.push(...pImage(pipe, `Figure 2. Data Processing & Analytical Pipeline Flowchart (Approved: ${approvedCount}, Submitted: ${submittedCount}, Draft: ${draftCount}).`));
      flowchartCount++;
    }
    if (qFlow) {
      children.push(...pImage(qFlow, `Figure 3. Questionnaire Structure & Skip-Logic Flow Diagram (${latestVersion?.sections.length ?? 0} sections).`));
      flowchartCount++;
    }
  }

  let sectionNo = includeFlowCharts ? 3 : 2;
  let figNo = flowchartCount + 1;

  // ── 3. DESCRIPTIVE STATISTICS ───────────────────────────────────────────
  const descEntries = numericQs
    .map((q) => {
      const vals = answersList.map((a) => a[q.variableName]);
      const stat = computeDescriptive(vals, 'exclude');
      return stat ? { q, stat, vals } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  if (descEntries.length > 0) {
    sectionsIncluded.push('Descriptive Statistics');
    children.push(pHeading(`${sectionNo++}. Descriptive Statistics (Continuous, Currency & Percentage Variables)`));
    children.push(pBody('Missing/blank values are kept separate from zero (missing-value strategy: pairwise exclude).', { italic: true, size: 18, color: PALETTE.subtle }));

    const dRows = descEntries.map(({ q, stat }) => [
      formatLabel(q.label, q.labelHi, language) + (q.unit ? ` (${q.unit})` : ''),
      stat.n,
      stat.missing,
      round(stat.mean, 2),
      round(stat.median, 2),
      round(stat.sdSample, 2),
      round(stat.min, 2),
      round(stat.max, 2),
      round(stat.q1, 2),
      round(stat.q3, 2),
    ]);
    children.push(
      styledTable(
        ['Variable', 'N', 'Miss', 'Mean', 'Median', 'SD', 'Min', 'Max', 'Q1', 'Q3'],
        dRows,
        [34, 6, 7, 9, 9, 8, 7, 7, 6.5, 6.5]
      )
    );

    if (includeCharts) {
      for (const { q, stat, vals } of descEntries.slice(0, 8)) {
        const nums = vals.map((v) => Number(v)).filter((n) => Number.isFinite(n));
        if (nums.length >= 2 && stat.max > stat.min) {
          const bins = computeHistogram(nums, Math.min(6, Math.max(3, Math.ceil(Math.sqrt(nums.length)))));
          const png = renderHistogramPng(
            formatLabel(q.label, q.labelHi, language),
            `n = ${stat.n}  |  Mean = ${round(stat.mean, 2)}  |  Median = ${round(stat.median, 2)}  |  SD = ${round(stat.sdSample, 2)}`,
            bins,
            '#2563EB'
          );
          if (png) {
            children.push(...pImage(png, `Figure ${figNo++}. Distribution of ${q.label} (n = ${stat.n}).`));
            chartCount++;
          }
        }
      }
    }

    addNoteBox(
      buildDescriptiveNote({
        variablesText: descEntries.map((d) => d.q.variableName).join(', '),
        validN: Math.max(...descEntries.map((d) => d.stat.n)),
        missingCount: descEntries.reduce((s, d) => s + d.stat.missing, 0),
        missingStrategy: 'exclude',
        lang: language,
      })
    );
  }

  // ── 4. FREQUENCY DISTRIBUTION ───────────────────────────────────────────
  const freqEntries = categoricalQs
    .map((q) => {
      const f = computeFrequency(answersList.map((a) => a[q.variableName]));
      return f.validCount > 0 ? { q, f } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  if (freqEntries.length > 0) {
    sectionsIncluded.push('Frequency Distribution');
    children.push(pHeading(`${sectionNo++}. Frequency Distribution (Categorical & Yes/No Variables)`));
    freqEntries.forEach(({ q, f }, idx) => {
      const lbl = formatLabel(q.label, q.labelHi, language);
      children.push(pHeading(`${sectionNo - 1}.${idx + 1} ${lbl}`, HeadingLevel.HEADING_2));
      const rows = f.rows.map((r) => [
        formatOptLabel(q, r.category, language),
        r.frequency,
        `${r.percentage}%`,
        `${r.validPercentage}%`,
        `${r.cumulativePercentage}%`,
      ]);
      children.push(styledTable(['Category / Response', 'Freq.', '% Total', 'Valid %', 'Cum. %'], rows, [46, 12, 14, 14, 14]));

      if (includeCharts && idx < 20) {
        const png = renderVerticalBarChartPng(
          lbl,
          `Valid n = ${f.validCount}${f.missingCount > 0 ? `  |  Missing = ${f.missingCount}` : ''}`,
          f.rows.slice(0, 10).map((r) => ({
            label: formatOptLabel(q, r.category, language),
            count: r.frequency,
            pct: round(r.validPercentage, 1),
          })),
          CHART_COLORS[idx % CHART_COLORS.length]
        );
        if (png) {
          children.push(...pImage(png, `Figure ${figNo++}. ${q.label} (Valid n = ${f.validCount}).`));
          chartCount++;
        }
      }
    });

    addNoteBox(
      buildFrequencyNote({
        variablesText: freqEntries.map((d) => d.q.variableName).join(', '),
        validN: Math.max(...freqEntries.map((d) => d.f.validCount)),
        missingCount: freqEntries.reduce((s, d) => s + d.f.missingCount, 0),
        lang: language,
      })
    );
  }

  // ── 5. MULTIPLE-CHOICE (MULTI-SELECT) ANALYSIS ──────────────────────────
  if (multiQs.length > 0) {
    const validMulti = multiQs
      .map((q) => {
        const opts = (q.options || []).map((o) => ({ code: o.code, label: formatLabel(o.label, o.labelHi, language) }));
        const mr = computeMultipleResponse(answersList.map((a) => a[q.variableName]), opts);
        return mr.validRespondents > 0 ? { q, mr } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (validMulti.length > 0) {
      sectionsIncluded.push('Multiple-Choice Analysis');
      children.push(pHeading(`${sectionNo++}. Multiple-Choice (Multiple Response) Analysis`));
      children.push(pBody('Note: Respondents may choose multiple options simultaneously; "% of Respondents" can sum above 100%, while "% of Selections" sums to 100%.', { italic: true, size: 18, color: PALETTE.subtle }));
      validMulti.forEach(({ q, mr }, idx) => {
        const lbl = formatLabel(q.label, q.labelHi, language);
        children.push(pHeading(`${sectionNo - 1}.${idx + 1} ${lbl}`, HeadingLevel.HEADING_2));
        children.push(
          styledTable(
            ['Option', 'Selections', '% of Respondents', '% of Selections'],
            mr.rows.map((r) => [r.label, r.count, `${r.pctOfRespondents}%`, `${r.pctOfResponses}%`]),
            [48, 16, 18, 18]
          )
        );
        if (includeCharts) {
          const png = renderHorizontalBarChartPng(
            lbl,
            `Valid Respondents = ${mr.validRespondents}  |  Total Selections = ${mr.totalSelections}  |  Avg/Resp = ${mr.avgSelectionsPerRespondent}`,
            mr.rows.map((r) => ({
              label: r.label,
              value: r.pctOfRespondents,
              display: `${r.count} (${r.pctOfRespondents}%)`,
            })),
            '#0F766E'
          );
          if (png) {
            children.push(...pImage(png, `Figure ${figNo++}. Multiple-Choice Responses — ${q.label}.`));
            chartCount++;
          }
        }
      });

      addNoteBox(
        buildMultiSelectNote({
          variablesText: validMulti.map((m) => m.q.variableName).join(', '),
          validRespondents: Math.max(...validMulti.map((m) => m.mr.validRespondents)),
          totalSelections: validMulti.reduce((s, m) => s + m.mr.totalSelections, 0),
          lang: language,
        })
      );
    }
  }

  // ── 6. RANKING ANALYSIS ─────────────────────────────────────────────────
  if (rankingQs.length > 0) {
    const validRank = rankingQs
      .map((q) => {
        const opts = (q.options || []).map((o) => ({ code: o.code, label: formatLabel(o.label, o.labelHi, language) }));
        const rk = computeRankingAnalysis(answersList.map((a) => a[q.variableName]), opts);
        return rk.validCount > 0 ? { q, rk } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (validRank.length > 0) {
      sectionsIncluded.push('Ranking Analysis');
      children.push(pHeading(`${sectionNo++}. Priority Ranking Analysis (Mean Rank & Borda Score)`));
      children.push(pBody('Lower Mean Rank indicates higher priority (#1 = highest priority). Higher Weighted Borda Score reflects stronger overall preference.', { italic: true, size: 18, color: PALETTE.subtle }));
      validRank.forEach(({ q, rk }, idx) => {
        const lbl = formatLabel(q.label, q.labelHi, language);
        children.push(pHeading(`${sectionNo - 1}.${idx + 1} ${lbl}`, HeadingLevel.HEADING_2));
        const rankHeaders = ['Rank', 'Item', 'Mean Rank', 'Borda Score', '% Max', ...Array.from({ length: Math.min(rk.rankCount, 5) }, (_, i) => `#${i + 1}`)];
        const rankRows = rk.rows.map((r) => [
          `#${r.overallRank}`,
          r.label,
          r.meanRank ?? '—',
          r.bordaScore,
          `${r.pctOfMaxScore}%`,
          ...r.rankCounts.slice(0, Math.min(rk.rankCount, 5)),
        ]);
        children.push(styledTable(rankHeaders, rankRows));
        if (includeCharts) {
          const png = renderHorizontalBarChartPng(
            `${lbl} — Borda Score`,
            `Valid n = ${rk.validCount}  |  Higher Borda Score = Higher Priority`,
            rk.rows.map((r) => ({
              label: `#${r.overallRank} ${r.label}`,
              value: r.bordaScore,
              display: `Borda ${r.bordaScore} (Mean ${r.meanRank ?? '—'})`,
            })),
            '#7C3AED'
          );
          if (png) {
            children.push(...pImage(png, `Figure ${figNo++}. Priority Ranking — ${q.label}.`));
            chartCount++;
          }
        }
      });

      addNoteBox(
        buildRankingNote({
          variablesText: validRank.map((r) => r.q.variableName).join(', '),
          validN: Math.max(...validRank.map((r) => r.rk.validCount)),
          rankCount: Math.max(...validRank.map((r) => r.rk.rankCount)),
          lang: language,
        })
      );
    }
  }

  // ── 7. MATRIX / GRID ANALYSIS ───────────────────────────────────────────
  if (matrixQs.length > 0) {
    const validMatrix = matrixQs
      .map((q) => {
        const mRows = (q.matrixRows || []).map((r) => ({ code: r.code, label: formatLabel(r.label, r.labelHi, language) }));
        const mCols = (q.matrixCols || []).map((c) => ({ code: c.code, label: formatLabel(c.label, c.labelHi, language) }));
        const mx = computeMatrixAnalysis(answersList.map((a) => a[q.variableName]), mRows, mCols);
        return mx.validRecords > 0 ? { q, mx } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (validMatrix.length > 0) {
      sectionsIncluded.push('Matrix / Grid Analysis');
      children.push(pHeading(`${sectionNo++}. Matrix / Grid Cross-Item Analysis`));
      validMatrix.forEach(({ q, mx }, idx) => {
        const lbl = formatLabel(q.label, q.labelHi, language);
        children.push(pHeading(`${sectionNo - 1}.${idx + 1} ${lbl}`, HeadingLevel.HEADING_2));
        const hdrs = ['Statement / Dimension', 'n', ...mx.cols.map((c) => c.label)];
        const rows = mx.rows.map((r) => [
          r.rowLabel,
          r.totalResponses,
          ...mx.cols.map((c) => `${r.counts[c.code] || 0} (${r.percentages[c.code] || 0}%)`),
        ]);
        children.push(styledTable(hdrs, rows));
        if (includeCharts) {
          const png = renderStackedMatrixChartPng(
            lbl,
            `Valid Records = ${mx.validRecords} (Row % stacked to 100%)`,
            mx.rows.map((r) => ({ label: r.rowLabel, percentages: r.percentages })),
            mx.cols
          );
          if (png) {
            children.push(...pImage(png, `Figure ${figNo++}. Stacked Response Distribution — ${q.label}.`));
            chartCount++;
          }
        }
      });

      addNoteBox(
        buildMatrixNote({
          variablesText: validMatrix.map((m) => m.q.variableName).join(', '),
          validRecords: Math.max(...validMatrix.map((m) => m.mx.validRecords)),
          rowCount: validMatrix[0].mx.rows.length,
          colCount: validMatrix[0].mx.cols.length,
          lang: language,
        })
      );
    }
  }

  // ── 8. WOMEN EMPOWERMENT INDEX (AUTO FOR SITAPUR SURVEY) ────────────────
  if (hasWei) {
    const wei = computeSitapurEmpowermentScores(answersList);
    if (wei.scoredCount > 0) {
      sectionsIncluded.push('Women Empowerment Index (0–100)');
      children.push(pHeading(`${sectionNo++}. Women Empowerment Index (0–100 Composite Score)`));
      children.push(pBody(wei.formulaNote, { italic: true, size: 18, color: PALETTE.subtle }));

      if (wei.stats) {
        children.push(
          styledTable(
            ['Scored Respondents', 'Excluded (<3 answered)', 'Mean Score', 'Median', 'SD', 'Min', 'Max'],
            [[wei.scoredCount, wei.excludedInsufficient, round(wei.stats.mean, 2), round(wei.stats.median, 2), round(wei.stats.sdSample, 2), round(wei.stats.min, 2), round(wei.stats.max, 2)]]
          )
        );
      }

      children.push(pBody('Empowerment Level Breakdown:', { bold: true, size: 19, color: PALETTE.dark }));
      children.push(
        styledTable(
          ['Empowerment Level', 'Count', 'Percentage'],
          wei.levels.map((l) => [l.level, l.count, `${l.pct}%`]),
          [50, 25, 25]
        )
      );

      if (includeCharts) {
        const lvlPng = renderVerticalBarChartPng(
          'Women Empowerment Index — Level Distribution',
          `Scored n = ${wei.scoredCount}  |  Scale: 0–100`,
          wei.levels.map((l) => ({ label: l.level, count: l.count, pct: l.pct })),
          '#059669'
        );
        if (lvlPng) {
          children.push(...pImage(lvlPng, `Figure ${figNo++}. Empowerment Level Distribution (n = ${wei.scoredCount}).`));
          chartCount++;
        }
        const dimPng = renderHorizontalBarChartPng(
          'WEI Dimension-Wise Average Score (%)',
          'Normalized performance across Economic, Savings & Social dimensions',
          wei.dimensionMeans.map((d) => ({
            label: formatLabel(d.dimension, d.dimensionHi, language),
            value: d.meanPct,
            display: `${d.meanPct}% (wt ${d.maxWeight})`,
          })),
          '#0F4C5C'
        );
        if (dimPng) {
          children.push(...pImage(dimPng, `Figure ${figNo++}. WEI Dimension Means (%).`));
          chartCount++;
        }
      }

      // Individual Respondent Scores (capped nicely to first 100 rows in Word doc)
      const indRows = wei.scoresByIndex
        .map((sc, idx) => {
          if (!sc) return null;
          const r = responses[idx];
          const idLabel = anonymize ? `RESP-${String(idx + 1).padStart(3, '0')}` : r.respondentId || r.surveyId;
          return [idLabel, sc.score, sc.level, sc.economicPct !== null ? `${sc.economicPct}%` : '—', sc.savingsPct !== null ? `${sc.savingsPct}%` : '—', sc.socialPct !== null ? `${sc.socialPct}%` : '—'];
        })
        .filter((x): x is Array<string | number> => Boolean(x))
        .slice(0, 100);
      if (indRows.length > 0) {
        children.push(pBody('Individual Respondent Scores:', { bold: true, size: 19 }));
        children.push(styledTable(['Respondent ID', 'WEI (0–100)', 'Level', 'Economic', 'Savings', 'Social'], indRows, [24, 16, 15, 15, 15, 15]));
      }

      addNoteBox(
        buildWeiNote({
          scoredCount: wei.scoredCount,
          excludedInsufficient: wei.excludedInsufficient,
          lang: language,
        })
      );
    }
  }

  // ── 9. CROSS-TABULATION & CHI-SQUARE ────────────────────────────────────
  if (categoricalQs.length >= 2 && responses.length >= 2) {
    const preferredPairs: Array<[string, string]> = [
      ['education_level', 'bank_single_account'],
      ['age_group', 'shg_or_dairy_member'],
      ['land_availability', 'milk_money_receiver'],
    ];
    const chosenPairs: Array<[QuestionDef, QuestionDef]> = [];
    for (const [a, b] of preferredPairs) {
      const qa = qMap.get(a);
      const qb = qMap.get(b);
      if (qa && qb) chosenPairs.push([qa, qb]);
    }
    if (chosenPairs.length === 0) {
      chosenPairs.push([categoricalQs[0], categoricalQs[1]]);
    }

    const ctResults = chosenPairs
      .map(([qa, qb]) => {
        const res = computeCrossTab(
          answersList.map((a) => formatOptLabel(qa, a[qa.variableName], language)),
          answersList.map((a) => formatOptLabel(qb, a[qb.variableName], language))
        );
        return res && res.grandTotal >= 2 ? { qa, qb, res } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (ctResults.length > 0) {
      sectionsIncluded.push('Cross-Tabulation & Chi-Square');
      children.push(pHeading(`${sectionNo++}. Cross-Tabulation & Pearson Chi-Square (χ²) Tests`));
      ctResults.forEach(({ qa, qb, res }, idx) => {
        children.push(
          pHeading(
            `${sectionNo - 1}.${idx + 1} ${qa.label} × ${qb.label}`,
            HeadingLevel.HEADING_2
          )
        );
        const hdrs = [`${qa.label} \\ ${qb.label}`, ...res.colLabels, 'Total'];
        const rows = res.rowLabels.map((rl, ri) => [rl, ...res.observed[ri], res.rowTotals[ri]]);
        rows.push(['Total', ...res.colTotals, res.grandTotal]);
        children.push(styledTable(hdrs, rows));
        const sigText =
          res.chiSquare !== null && res.pValue !== null
            ? `χ² = ${round(res.chiSquare, 3)}, df = ${res.df}, p = ${formatPValue(res.pValue)}, Cramér's V = ${round(res.cramersV ?? 0, 3)}.`
            : 'Chi-Square requires at least 2×2 variation with non-zero marginals.';
        children.push(pBody(`Test Statistic (n = ${res.grandTotal}): ${sigText}${res.warnings.length ? `  [Note: ${res.warnings.join(' ')}]` : ''}`, { italic: true, size: 18, color: PALETTE.muted }));
        addNoteBox(
          buildCrossTabNote({
            rowLabel: qa.variableName,
            colLabel: qb.variableName,
            validN: res.grandTotal,
            df: res.df,
            hasChiSq: res.chiSquare !== null && res.pValue !== null,
            lang: language,
          })
        );
      });
    }
  }

  // ── 10. DATA QUALITY REPORT (ONLY IF REAL ISSUES EXIST) ─────────────────
  if (realIssues.length > 0) {
    sectionsIncluded.push('Data Quality Report');
    children.push(pHeading(`${sectionNo++}. Data Quality & Validation Warnings`));
    children.push(
      styledTable(
        ['Survey ID', 'Severity', 'Rule', 'Message'],
        realIssues.slice(0, 60).map((i) => [i.surveyId, i.severity.toUpperCase(), i.ruleType, i.message]),
        [18, 12, 18, 52]
      )
    );
    addNoteBox(buildDataQualityNote({ issueCount: realIssues.length, totalRecords: responses.length, lang: language }));
  }

  // ── METHODOLOGY SUMMARY (CONSOLIDATED: DATA USED / WHY / HOW) ───────────
  if (methodologyNotes.length > 0) {
    sectionsIncluded.push('Methodology Summary (Data Used, Why & How)');
    children.push(pHeading(`${sectionNo++}. Methodology Summary — Data Used, Why & How (सारांश)`));
    children.push(pBody('Quick thesis-ready reference summarizing which data was taken, why each method was selected, and how every calculation was performed.', { italic: true, size: 18, color: PALETTE.subtle }));
    children.push(
      styledTable(
        ['Analysis', 'Kaun sa Data Liya (Data Used)', 'Kyu Kiya (Why)', 'Kaise Kiya (How)'],
        methodologyNotes.map((n) => [n.title.replace(/^Methodology Note:\s*/i, ''), n.dataUsed, n.whyDone, n.howDone]),
        [20, 27, 25, 28]
      )
    );
  }

  // ── 11. CODEBOOK APPENDIX ───────────────────────────────────────────────
  if (includeCodebook && questions.length > 0) {
    sectionsIncluded.push('Codebook');
    children.push(pHeading(`${sectionNo++}. Questionnaire Codebook & Variable Reference`));
    const cbRows = questions.map((q) => {
      const opts = q.options?.length
        ? q.options.map((o) => `${o.code}=${o.label}`).join('; ').slice(0, 140)
        : q.unit
        ? `Unit: ${q.unit}`
        : '—';
      const skip = summarizeCondition(q.condition) || '—';
      return [q.variableName, q.type, formatLabel(q.label, q.labelHi, language), opts, skip];
    });
    children.push(styledTable(['Variable', 'Type', 'Question Label', 'Options / Unit', 'Skip Rule'], cbRows, [20, 13, 30, 22, 15]));
  }

  // ── 12. OPTIONAL RAW DATA APPENDIX ──────────────────────────────────────
  if (includeRawDataAppendix && responses.length > 0) {
    sectionsIncluded.push('Respondent Data Appendix');
    children.push(pHeading(`${sectionNo++}. Respondent Data Appendix (Summary Table)`));
    children.push(pBody('Showing key respondent attributes (use Excel export for full wide matrix with every variable).', { italic: true, size: 18, color: PALETTE.subtle }));
    const pickQs = questions.slice(0, 6);
    const hdrs = ['Survey ID', 'Date', 'Status', ...pickQs.map((q) => q.variableName)];
    const rRows = responses.slice(0, 150).map((r, idx) => {
      const a = answersList[idx];
      return [
        anonymize ? `ANON-${String(idx + 1).padStart(3, '0')}` : r.surveyId,
        r.surveyDate || '—',
        r.status,
        ...pickQs.map((q) => {
          const val = a[q.variableName];
          if (Array.isArray(val)) return val.join(', ');
          if (val && typeof val === 'object') return JSON.stringify(val);
          return formatOptLabel(q, val, language);
        }),
      ];
    });
    children.push(styledTable(hdrs, rRows));
  }

  const safeCode = (project.code || 'RESEARCH').replace(/[^a-zA-Z0-9_-]/g, '_');
  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = options.filename || `${safeCode}_Analysis_Report_${dateStr}${anonymize ? '_ANON' : ''}.docx`;

  const doc = new Document({
    creator: 'KumarAmit Data Collection Tool',
    title: `${project.title} — Research Analysis Report`,
    description: `Generated offline from n=${responses.length} survey records.`,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 900, right: 820, bottom: 900, left: 820 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: PALETTE.lightBorder, space: 4 } },
                children: [
                  new TextRun({ text: `${project.code} — ${project.title}`.slice(0, 72), italics: true, size: 16, color: PALETTE.subtle, font: DOCX_FONT }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: PALETTE.lightBorder, space: 4 } },
                children: [
                  new TextRun({ text: 'KumarAmit Data Collection Tool   •   Page ', size: 16, color: PALETTE.subtle, font: DOCX_FONT }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: PALETTE.subtle, font: DOCX_FONT }),
                  new TextRun({ text: ' of ', size: 16, color: PALETTE.subtle, font: DOCX_FONT }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: PALETTE.subtle, font: DOCX_FONT }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return {
    doc,
    summary: {
      fileName,
      recordCount: responses.length,
      sectionsIncluded,
      flowchartCount,
      chartCount,
    },
  };
}

export async function downloadWordReport(options: WordExportOptions): Promise<WordReportSummary> {
  const { doc, summary } = buildResearchWordDocument(options);
  const blob = await Packer.toBlob(doc);
  triggerFileDownload(
    blob,
    summary.fileName,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  return summary;
}
