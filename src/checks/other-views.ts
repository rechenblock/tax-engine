import { Decimal, ZERO, berlinDateOf, yearOf, type Transaction } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { PotMove } from '../impact/result-range.js';
import type { Checking } from '../mechanics/run.js';
import type { EngineResult, EngineSettings, Issue, IssueCode, NeutralEvent, TaxPot, TaxYearReport } from '../types.js';

/*
 * Disputed treatments whose other view moves a whole chain of lots (loans, liquidity pools): what it would give cannot be
 * read off one sale, so the same data is calculated a second time with the other setting and the years are compared.
 */

/** The same data under another setting, without asking about other views again. */
export type Recalculate = (change: Partial<EngineSettings>) => Pick<EngineResult, 'years' | 'issues'>;

/** What the other view does to the years, by the question that asks about it. */
export type ViewMoves = ReadonlyMap<IssueCode, readonly PotMove[]>;

type Asked = Pick<Issue, 'code' | 'txIds' | 'asset'>;

/** From this change of a year's taxable amount on the question is worth asking; less would only be noise. In euros. */
const NOTICEABLE = new Decimal(100);

const RESULT: Record<TaxPot, (y: TaxYearReport | undefined) => string | undefined> = {
  'private-sales': (y) => y?.privateSales.totalNetEur,
  'other-income': (y) => y?.otherIncome.netEur,
  'capital-income': (y) => y?.capitalIncome.totalNetEur,
};

/**
 * One question per disputed view that would noticeably change what is taxable in a year. A view that needs a price nobody
 * has is not compared: its figures would be wrong. Nor is one the user has decided on for every transaction it concerns: the
 * view that counts stays, and what they said stands with it (`neutral`).
 */
export function flagOtherViews(run: Checking, transactions: readonly Transaction[], own: { years: readonly TaxYearReport[]; issues: readonly Asked[]; neutral: readonly NeutralEvent[] }, recalculate: Recalculate): ViewMoves {
  const moves = new Map<IssueCode, readonly PotMove[]>();
  const unpriced = new Set(own.issues.flatMap(missingPrice));
  for (const { code, view, change, rule, concerns } of run.jurisdiction.otherViews?.(run.settings) ?? []) {
    const about = transactions.filter(concerns).sort((a, b) => a.timestamp - b.timestamp);
    if (about.length === 0) continue;
    if (about.every((t) => run.confirmed(t.id, code))) {
      const ids = new Set(about.map((t) => t.id));
      for (const event of own.neutral) if (event.txIds.some((id) => ids.has(id))) event.explanation.push(step('fact', 'issue.confirmed', { what: code }));
      continue;
    }
    const other = recalculate(change);
    if (other.issues.flatMap(missingPrice).some((key) => !unpriced.has(key))) continue;
    const moved = difference(own.years, other.years);
    const most = mostTaxed(run, own.years, moved);
    if (!most || most.by.lessThan(NOTICEABLE)) continue;
    // asked in the year it matters most in: at the last of these transactions up to then
    const at = about.filter((t) => yearOf(berlinDateOf(t.timestamp)) <= most.year).at(-1) ?? about[0]!;
    run.issue(code, 'info', about.map((t) => t.id), at.timestamp, [
      step('assumption', 'issue.otherView', { view, count: about.length }, rule),
      step('advice', 'advice.otherView', { view }),
    ]);
    moves.set(code, moved);
  }
  return moves;
}

/**
 * What counting foreign money would do to the years, while a setting leaves it out: the other answer to every question about a currency
 * exchange. undefined: nobody asked, or it needs prices nobody has.
 */
export function foreignMoneyMoves(own: { years: readonly TaxYearReport[]; issues: readonly Asked[] }, recalculate: Recalculate): readonly PotMove[] | undefined {
  if (!own.issues.some((i) => i.code === 'foreign-currency')) return undefined;
  const other = recalculate({ trackForeignFiat: true });
  const unpriced = new Set(own.issues.flatMap(missingPrice));
  if (other.issues.flatMap(missingPrice).some((key) => !unpriced.has(key))) return undefined;
  return difference(own.years, other.years);
}

const missingPrice = (i: Asked): string[] => (i.code === 'missing-price' ? [`${i.txIds[0]}|${i.asset}`] : []);

/** By how much the results of the years differ, oldest year first. */
function difference(own: readonly TaxYearReport[], other: readonly TaxYearReport[]): PotMove[] {
  const years = [...new Set([...own, ...other].map((y) => y.year))].sort((a, b) => a - b);
  return years.flatMap((year) => {
    const [a, b] = [own, other].map((list) => list.find((y) => y.year === year));
    return (Object.keys(RESULT) as TaxPot[])
      .map((pot) => ({ year, pot, delta: new Decimal(RESULT[pot](b) ?? 0).minus(RESULT[pot](a) ?? 0) }))
      .filter((m) => !m.delta.isZero());
  });
}

/** The year in which the most becomes taxable, or stops being it. */
function mostTaxed(run: Checking, own: readonly TaxYearReport[], moves: readonly PotMove[]): { year: number; by: Decimal } | undefined {
  const byYear = new Map<number, Decimal>();
  for (const m of moves) {
    const effect = run.jurisdiction.taxEffect(m.year, own.find((y) => y.year === m.year), m.pot, m.delta);
    byYear.set(m.year, (byYear.get(m.year) ?? ZERO).plus(effect.taxableAfter.minus(effect.taxableBefore).abs()));
  }
  return [...byYear].map(([year, by]) => ({ year, by })).sort((a, b) => b.by.comparedTo(a.by) || a.year - b.year)[0];
}
