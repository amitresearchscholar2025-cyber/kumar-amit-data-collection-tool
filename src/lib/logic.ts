import type { ConditionGroup, ConditionRule, QuestionDef } from '../types';

export function evaluateRule(rule: ConditionRule, answers: Record<string, unknown>): boolean {
  const rawVal = answers[rule.sourceVariable];
  const target = rule.value;

  switch (rule.operator) {
    case 'is_empty':
      return (
        rawVal === undefined ||
        rawVal === null ||
        rawVal === '' ||
        (Array.isArray(rawVal) && rawVal.length === 0)
      );
    case 'is_not_empty':
      return !(
        rawVal === undefined ||
        rawVal === null ||
        rawVal === '' ||
        (Array.isArray(rawVal) && rawVal.length === 0)
      );
    case 'equals':
      if (Array.isArray(rawVal)) return rawVal.map(String).includes(String(target));
      return String(rawVal ?? '').trim().toLowerCase() === String(target ?? '').trim().toLowerCase();
    case 'not_equals':
      if (Array.isArray(rawVal)) return !rawVal.map(String).includes(String(target));
      return String(rawVal ?? '').trim().toLowerCase() !== String(target ?? '').trim().toLowerCase();
    case 'contains':
      if (Array.isArray(rawVal)) {
        return rawVal.some((v) => String(v).toLowerCase().includes(String(target).toLowerCase()));
      }
      return String(rawVal ?? '').toLowerCase().includes(String(target ?? '').toLowerCase());
    case 'in': {
      const list = Array.isArray(target)
        ? target.map((v) => String(v).toLowerCase())
        : String(target)
            .split(',')
            .map((v) => v.trim().toLowerCase());
      if (Array.isArray(rawVal)) {
        return rawVal.some((v) => list.includes(String(v).toLowerCase()));
      }
      return list.includes(String(rawVal ?? '').toLowerCase());
    }
    case 'greater_than':
      return isNumeric(rawVal) && Number(rawVal) > Number(target);
    case 'greater_or_equal':
      return isNumeric(rawVal) && Number(rawVal) >= Number(target);
    case 'less_than':
      return isNumeric(rawVal) && Number(rawVal) < Number(target);
    case 'less_or_equal':
      return isNumeric(rawVal) && Number(rawVal) <= Number(target);
    default:
      return true;
  }
}

export function evaluateCondition(
  condition: ConditionGroup | undefined,
  answers: Record<string, unknown>
): boolean {
  if (!condition || !condition.rules || condition.rules.length === 0) return true;
  if (condition.logic === 'OR') {
    return condition.rules.some((r) => evaluateRule(r, answers));
  }
  return condition.rules.every((r) => evaluateRule(r, answers));
}

export function isNumeric(val: unknown): boolean {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return false;
  const n = Number(val);
  return Number.isFinite(n);
}

/**
 * Safe mathematical expression evaluator (no eval / no Function constructor).
 * Supports {varName} placeholders, +, -, *, /, %, (), numbers, and SUM_REPEAT(groupKey, fieldName), COUNT_REPEAT(groupKey).
 */
export function evaluateFormula(
  formula: string,
  answers: Record<string, unknown>,
  repeatingData?: Record<string, Array<Record<string, unknown>>>
): number | string | null {
  if (!formula || !formula.trim()) return null;

  try {
    // 1. Handle aggregate helpers for repeating groups
    let expr = formula.replace(
      /COUNT_REPEAT\(\s*([a-zA-Z0-9_]+)\s*\)/g,
      (_m, key: string) => String((repeatingData?.[key] || []).length)
    );
    expr = expr.replace(
      /SUM_REPEAT\(\s*([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_]+)\s*\)/g,
      (_m, key: string, field: string) => {
        const rows = repeatingData?.[key] || [];
        const total = rows.reduce((acc, row) => {
          const v = row[field];
          return acc + (isNumeric(v) ? Number(v) : 0);
        }, 0);
        return String(total);
      }
    );

    // 2. Replace {variable} placeholders with numeric values
    expr = expr.replace(/\{([a-zA-Z0-9_]+)\}/g, (_m, varName: string) => {
      const val = answers[varName];
      if (isNumeric(val)) return String(Number(val));
      return '0';
    });

    // 3. Tokenize & safe recursive-descent arithmetic parser
    if (!/^[0-9+\-*/().\s%]+$/.test(expr)) {
      return null;
    }

    const result = parseArithmetic(expr);
    if (!Number.isFinite(result)) return null;
    return Math.round(result * 10000) / 10000;
  } catch {
    return null;
  }
}

function parseArithmetic(input: string): number {
  const tokens = input.match(/\d*\.?\d+|[+\-*/()%]/g) || [];
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parseFactor();
      if (op === '*') left *= right;
      else if (op === '/') left = right === 0 ? NaN : left / right;
      else left = right === 0 ? NaN : left % right;
    }
    return left;
  }

  function parseFactor(): number {
    const tok = peek();
    if (tok === '-') {
      consume();
      return -parseFactor();
    }
    if (tok === '+') {
      consume();
      return parseFactor();
    }
    if (tok === '(') {
      consume();
      const val = parseExpr();
      if (peek() === ')') consume();
      return val;
    }
    consume();
    return Number(tok);
  }

  const out = parseExpr();
  return out;
}

/**
 * Safe boolean consistency rule evaluator for Data Quality custom rules.
 * Example: "owns_livestock == 'No' && total_livestock > 0"
 */
export function evaluateConsistencyExpression(
  expression: string,
  answers: Record<string, unknown>,
  repeatingData?: Record<string, Array<Record<string, unknown>>>
): boolean {
  if (!expression.trim()) return false;
  // Support splitting by || then &&
  const orParts = expression.split('||').map((s) => s.trim());
  return orParts.some((orPart) => {
    const andParts = orPart.split('&&').map((s) => s.trim());
    return andParts.every((clause) => evaluateSimpleClause(clause, answers, repeatingData));
  });
}

function resolveOperand(
  raw: string,
  answers: Record<string, unknown>,
  repeatingData?: Record<string, Array<Record<string, unknown>>>
): unknown {
  const s = raw.trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1);
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === 'undefined') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s.startsWith('COUNT_REPEAT(') || s.startsWith('SUM_REPEAT(')) {
    return evaluateFormula(s, answers, repeatingData);
  }
  return answers[s];
}

function evaluateSimpleClause(
  clause: string,
  answers: Record<string, unknown>,
  repeatingData?: Record<string, Array<Record<string, unknown>>>
): boolean {
  const m = clause.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
  if (!m) return false;
  const left = resolveOperand(m[1], answers, repeatingData);
  const op = m[2];
  const right = resolveOperand(m[3], answers, repeatingData);

  switch (op) {
    case '==':
      if (isNumeric(left) && isNumeric(right)) return Number(left) === Number(right);
      return String(left ?? '').toLowerCase() === String(right ?? '').toLowerCase();
    case '!=':
      if (isNumeric(left) && isNumeric(right)) return Number(left) !== Number(right);
      return String(left ?? '').toLowerCase() !== String(right ?? '').toLowerCase();
    case '>':
      return isNumeric(left) && isNumeric(right) && Number(left) > Number(right);
    case '>=':
      return isNumeric(left) && isNumeric(right) && Number(left) >= Number(right);
    case '<':
      return isNumeric(left) && isNumeric(right) && Number(left) < Number(right);
    case '<=':
      return isNumeric(left) && isNumeric(right) && Number(left) <= Number(right);
    default:
      return false;
  }
}

export function validateQuestionValue(
  question: QuestionDef,
  value: unknown,
  answers: Record<string, unknown>
): string | null {
  if (!evaluateCondition(question.condition, answers)) return null;
  if (question.type === 'section_heading' || question.type === 'info_text') return null;

  const isEmpty =
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0);

  if (question.required && isEmpty) {
    return question.validationMessage || `Required: ${question.label}`;
  }
  if (isEmpty) return null;

  if (question.type === 'integer') {
    const n = Number(value);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return question.validationMessage || 'Please enter a whole number (integer).';
    }
    if (question.min !== undefined && n < question.min) {
      return question.validationMessage || `Value must be at least ${question.min}.`;
    }
    if (question.max !== undefined && n > question.max) {
      return question.validationMessage || `Value must be at most ${question.max}.`;
    }
  }

  if (question.type === 'decimal') {
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return question.validationMessage || 'Please enter a valid decimal number.';
    }
    if (question.min !== undefined && n < question.min) {
      return question.validationMessage || `Value must be at least ${question.min}.`;
    }
    if (question.max !== undefined && n > question.max) {
      return question.validationMessage || `Value must be at most ${question.max}.`;
    }
  }

  if (question.validationPattern && typeof value === 'string') {
    try {
      const re = new RegExp(question.validationPattern);
      if (!re.test(value)) {
        return question.validationMessage || 'Format does not match required pattern.';
      }
    } catch {
      // Ignore malformed user regex
    }
  }

  return null;
}

export function slugifyVariableName(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9\s_]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48) || 'var_field';
}

export function formatLabel(
  en: string,
  hi: string | undefined,
  mode: 'en' | 'hi' | 'both'
): string {
  if (mode === 'hi' && hi) return hi;
  if (mode === 'both' && hi && hi.trim() !== en.trim()) return `${en} / ${hi}`;
  return en;
}

/**
 * Normalizes any stored multiple-choice value (array, legacy comma-string, or scalar)
 * into a deduplicated string array.
 */
export function normalizeMultiChoiceArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return Array.from(new Set(val.map((v) => String(v).trim()).filter(Boolean)));
  }
  if (typeof val === 'string' && val.trim()) {
    return Array.from(new Set(val.split(',').map((s) => s.trim()).filter(Boolean)));
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return [String(val)];
  }
  return [];
}

/**
 * Pure toggle logic for Multiple Choice questions:
 * - First click selects option code (no duplicates).
 * - Second click on the same option deselects ONLY that option.
 * - All other selected options remain untouched.
 */
export function toggleMultipleChoice(current: unknown, optionCode: string | number): string[] {
  const code = String(optionCode).trim();
  const list = normalizeMultiChoiceArray(current);
  if (list.includes(code)) {
    return list.filter((x) => x !== code);
  }
  return [...list, code];
}

/**
 * Pure selection logic for Single Choice / Yes-No questions:
 * - Selecting another option replaces the previous choice.
 * - Clicking the already-selected option deselects ONLY when allowDeselect is true (default false).
 */
export function selectSingleChoice(
  current: unknown,
  optionCode: string | number,
  allowDeselect = false
): string {
  const code = String(optionCode).trim();
  const prev = String(current ?? '').trim();
  if (prev === code && allowDeselect) return '';
  return code;
}

/**
 * Computes the next unused positive sequence number from existing formatted IDs
 * (e.g., ["RP-0001", "RP-0003"] -> 4), avoiding collisions after records are deleted.
 */
export function getNextSequenceNumber(existingIds: string[]): number {
  let maxSeq = 0;
  for (const raw of existingIds) {
    const m = String(raw || '').trim().match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return maxSeq + 1;
}

export interface DuplicateRespondentGroup {
  normalizedId: string;
  displayRespondentId: string;
  records: Array<{
    id: string;
    surveyId: string;
    respondentId: string;
    status: string;
    updatedAt?: string;
    answeredCount: number;
    isRecommendedKeep: boolean;
  }>;
  keepId: string;
  extraIds: string[];
}

const STATUS_PRIORITY: Record<string, number> = {
  approved: 5,
  under_review: 4,
  submitted: 3,
  returned: 2,
  draft: 1,
};

function countFilledAnswers(answers?: Record<string, unknown>): number {
  if (!answers) return 0;
  let count = 0;
  for (const v of Object.values(answers)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    count++;
  }
  return count;
}

/**
 * Groups responses sharing the same normalized respondentId (case-insensitive, trimmed).
 * Recommends keeping the highest-status, most-complete, newest record per duplicate respondent.
 */
export function findDuplicateRespondentGroups<
  T extends {
    id: string;
    surveyId: string;
    respondentId: string;
    status: string;
    updatedAt?: string;
    answers?: Record<string, unknown>;
  }
>(responses: T[]): {
  groups: DuplicateRespondentGroup[];
  duplicateRecordIds: Set<string>;
  recommendedKeepIds: Set<string>;
  extraDuplicateIds: string[];
  duplicateIdCount: number;
} {
  const buckets = new Map<string, T[]>();
  for (const r of responses) {
    const norm = String(r.respondentId || '').trim().toLowerCase();
    if (!norm) continue;
    const list = buckets.get(norm);
    if (list) list.push(r);
    else buckets.set(norm, [r]);
  }

  const groups: DuplicateRespondentGroup[] = [];
  const duplicateRecordIds = new Set<string>();
  const recommendedKeepIds = new Set<string>();
  const extraDuplicateIds: string[] = [];

  for (const [normalizedId, list] of buckets.entries()) {
    if (list.length < 2) continue;
    const scored = [...list].sort((a, b) => {
      const pa = STATUS_PRIORITY[a.status] || 0;
      const pb = STATUS_PRIORITY[b.status] || 0;
      if (pb !== pa) return pb - pa;
      const fa = countFilledAnswers(a.answers);
      const fb = countFilledAnswers(b.answers);
      if (fb !== fa) return fb - fa;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });

    const keepId = scored[0].id;
    recommendedKeepIds.add(keepId);
    const extraIds = scored.slice(1).map((r) => r.id);
    extraDuplicateIds.push(...extraIds);
    for (const r of scored) duplicateRecordIds.add(r.id);

    groups.push({
      normalizedId,
      displayRespondentId: scored[0].respondentId,
      keepId,
      extraIds,
      records: scored.map((r) => ({
        id: r.id,
        surveyId: r.surveyId,
        respondentId: r.respondentId,
        status: r.status,
        updatedAt: r.updatedAt,
        answeredCount: countFilledAnswers(r.answers),
        isRecommendedKeep: r.id === keepId,
      })),
    });
  }

  return {
    groups,
    duplicateRecordIds,
    recommendedKeepIds,
    extraDuplicateIds,
    duplicateIdCount: groups.length,
  };
}

export function normalizeGeoCode(value: string | undefined | null): string {
  return String(value ?? '').trim().toUpperCase();
}

export interface MinimalGeoUnit {
  id: string;
  levelId: string;
  parentId?: string | null;
  code: string;
  name: string;
}

export interface MinimalGeoLevel {
  id: string;
  name: string;
}

/**
 * Strictly filters child geographical units (e.g. Villages) so ONLY units
 * belonging to the selected ancestor (e.g. Block code/id) are shown.
 * - Walks parentId links up through any skipped intermediate levels (e.g. empty Gram Panchayat).
 * - Excludes orphan units with no parentId whenever an ancestor level has units.
 * - Returns waitingForParentName when an ancestor has units but isn't selected yet.
 */
export function filterGeoUnitsBySelectedAncestors<T extends MinimalGeoUnit>(
  allUnits: T[],
  orderedLevels: MinimalGeoLevel[],
  levelIdx: number,
  selectedGeoIds: Record<string, string>
): { candidates: T[]; waitingForParentName: string | null } {
  const level = orderedLevels[levelIdx];
  if (!level) return { candidates: [], waitingForParentName: null };

  const levelUnits = allUnits.filter((u) => u.levelId === level.id);
  if (levelUnits.length === 0) return { candidates: [], waitingForParentName: null };

  // Find the nearest ancestor level that actually has units configured in this project
  let ancestorLvl: MinimalGeoLevel | null = null;
  for (let i = levelIdx - 1; i >= 0; i--) {
    const candidateLvl = orderedLevels[i];
    if (allUnits.some((u) => u.levelId === candidateLvl.id)) {
      ancestorLvl = candidateLvl;
      break;
    }
  }

  if (!ancestorLvl) {
    return { candidates: levelUnits, waitingForParentName: null };
  }

  const selectedAncestorId = selectedGeoIds[ancestorLvl.id];
  if (!selectedAncestorId) {
    return { candidates: [], waitingForParentName: ancestorLvl.name };
  }

  const unitById = new Map(allUnits.map((u) => [u.id, u]));
  const selectedAncestor = unitById.get(selectedAncestorId);
  const selectedCodeNorm = normalizeGeoCode(selectedAncestor?.code);

  const belongsToSelectedAncestor = (unit: T): boolean => {
    const visited = new Set<string>();
    let currParentId = unit.parentId || null;
    while (currParentId && !visited.has(currParentId)) {
      visited.add(currParentId);
      if (currParentId === selectedAncestorId) return true;
      const parentUnit = unitById.get(currParentId);
      if (!parentUnit) {
        // Fallback if parentId stored a block code instead of internal id
        return Boolean(selectedCodeNorm && normalizeGeoCode(currParentId) === selectedCodeNorm);
      }
      if (selectedCodeNorm && normalizeGeoCode(parentUnit.code) === selectedCodeNorm) return true;
      currParentId = parentUnit.parentId || null;
    }
    return false;
  };

  return {
    candidates: levelUnits.filter(belongsToSelectedAncestor),
    waitingForParentName: null,
  };
}

/**
 * Strictly filters dependent dropdown options (e.g. Village dropdown linked to Block Code).
 * - When parent value is blank, returns [] so the user selects the parent first.
 * - Excludes unlinked options with empty parentCode so other blocks' villages never leak in.
 */
export function filterDependentDropdownOptions<T extends { parentCode?: string }>(
  options: T[],
  parentDropdownVariable: string | undefined,
  parentValue: unknown
): T[] {
  if (!parentDropdownVariable) return options;
  const parentNorm = normalizeGeoCode(parentValue === null || parentValue === undefined ? '' : String(parentValue));
  if (!parentNorm) return [];
  return options.filter((o) => {
    const optParentNorm = normalizeGeoCode(o.parentCode);
    return Boolean(optParentNorm && optParentNorm === parentNorm);
  });
}

/**
 * Returns sorted unique village names strictly belonging to the selected block name/code.
 */
export function getVillagesForBlock(
  responses: Array<{ geoPath?: Record<string, { name?: string; code?: string } | undefined> }>,
  blockFilter: string
): string[] {
  const normBlock = normalizeGeoCode(blockFilter);
  const scoped =
    !blockFilter || blockFilter === 'all'
      ? responses
      : responses.filter((r) => {
          const blk = r.geoPath?.block;
          if (!blk) return false;
          return normalizeGeoCode(blk.name) === normBlock || normalizeGeoCode(blk.code) === normBlock;
        });
  return Array.from(
    new Set(scoped.map((r) => r.geoPath?.village?.name).filter((n): n is string => Boolean(n && n.trim())))
  ).sort();
}

