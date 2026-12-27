import {
  computeCrossTab,
  computeDescriptive,
  computeFrequency,
} from './statistics';

export { computeCrossTab, computeDescriptive, computeFrequency };

export function isNumericValueLike(v: unknown): boolean {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return false;
  return Number.isFinite(Number(v));
}
