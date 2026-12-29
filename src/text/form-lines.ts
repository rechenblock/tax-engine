import { Decimal } from '../model/index.js';
import type { Explanation } from '../explain/explanation.js';
import type { FormLine, TaxYearReport } from '../types.js';

/**
 * The lines of a year's return somebody has to fill in: those with an amount, and those whose 0 is an entry, too. That is every
 * line of a coin's own block (Anlage SO from 2026) and every line of Anlage KAP, which has one only where the form asks for it:
 * the allowance banks used ("ggf. 0"), gains and losses that cancel out.
 */
export const formLinesToEnter = ({ formLines, capitalIncome }: Pick<TaxYearReport, 'formLines' | 'capitalIncome'>): FormLine[] => [
  ...formLines.filter((l) => l.about !== undefined || !new Decimal(l.valueEur).isZero()),
  ...capitalIncome.formLines,
];

/** What stands behind a line and nobody should miss: a form that is not out yet, an amount assumed or put in the wrong line. Each once. */
export const formNotes = (lines: readonly FormLine[]): Explanation => {
  const notes = lines.flatMap((l) => l.explanation.filter((s) => s.kind === 'warning' || s.kind === 'assumption'));
  return [...new Map(notes.map((s) => [JSON.stringify(s), s])).values()];
};
