import { Decimal, ZERO, berlinDateOf, yearOf } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { Jurisdiction } from '../jurisdictions/types.js';
import { issueYears } from './issue-year.js';
import type {
  CapitalIncomeRecord,
  Disposal,
  EngineSettings,
  IncomeRecord,
  Issue,
  IssueCode,
  IssueEffect,
  LotMatch,
  RangeQuestion,
  ResultRange,
  TaxPot,
  TaxYearReport,
  YearRange,
} from '../types.js';

/**
 * How far a year's result can move while questions are open: per pot (private sales, other income, capital income)
 * the lowest and the highest result that answers to the open issues can give.
 *
 * Every issue names the parts of the result its other answer would change ({@link PartChange}): a lot of a sale whose
 * gain would not be there, an income that would come in. An answer always counts as a whole, for all its parts, and a
 * part two issues are about cannot fall away twice — so both ends are results that some set of answers really gives,
 * not a sum of worst cases. What a changed result means for the tax (exemption limits, allowances) is law and asked from
 * the jurisdiction. The report for the tax office prints the calculated figure only.
 */

/** What the other answer to an issue does to one part of a year's result. */
export interface PartChange {
  year: number;
  pot: TaxPot;
  /** A lot of a sale, an income, a derivative result; something not in the result yet: a name of its own. */
  part: LotMatch | IncomeRecord | CapitalIncomeRecord | string;
  /** What the part adds to the result now (0 for something not in it). */
  now: Decimal;
  /** The part falls away, or its amount changes by this. */
  change: 'gone' | Decimal;
  /** Several questions name this part and have one answer for it (a setting): it moves the result once. */
  once?: true;
}

/** By how much the change moves the result. */
const moveOf = (c: PartChange): Decimal => (c.change === 'gone' ? c.now.negated() : c.change);

export interface PotMove {
  year: number;
  pot: TaxPot;
  delta: Decimal;
}

/** The changes added up per year and pot, oldest year first; what adds up to nothing is left out. */
export function movesOf(changes: readonly PartChange[]): PotMove[] {
  const sums = new Map<string, PotMove>();
  for (const c of changes) {
    const key = potKey(c.year, c.pot);
    sums.set(key, { year: c.year, pot: c.pot, delta: (sums.get(key)?.delta ?? ZERO).plus(moveOf(c)) });
  }
  return [...sums.values()].filter((m) => !m.delta.isZero()).sort((a, b) => a.year - b.year);
}

export interface OpenQuestion {
  issue: Issue;
  changes: PartChange[];
}

interface RangeContext {
  jurisdiction: Jurisdiction;
  settings: EngineSettings;
  years: TaxYearReport[];
  disposals: Disposal[];
}

const POTS: TaxPot[] = ['private-sales', 'other-income', 'capital-income'];

/** An amount is at stake, but not whether it raises or lowers a result, nor of which pot. */
const WITHOUT_DIRECTION = new Set<IssueCode>(['unusual-trade-price', 'ambiguous-transfer', 'balance-mismatch']);

/** A narrower range is none: the figures shown are rounded to cents. */
const CENT = new Decimal('0.01');

/** The ranges of every year with an open question about it, oldest year first. */
export function yearRanges(questions: OpenQuestion[], ctx: RangeContext): YearRange[] {
  const reports = new Map(ctx.years.map((y) => [y.year, y]));
  const byPot = new Map<string, OpenQuestion[]>();
  for (const { issue, changes } of questions) {
    const own = new Map<string, PartChange[]>();
    for (const c of changes) pushTo(own, potKey(c.year, c.pot), c);
    for (const [key, part] of own) pushTo(byPot, key, { issue, changes: part });
  }
  const unrated = unratedByYear(questions.map((q) => q.issue), ctx);
  const years = new Set([...questions.flatMap((q) => q.changes.map((c) => c.year)), ...unrated.keys()]);
  return [...years]
    .sort((a, b) => a - b)
    .map((year) => ({
      year,
      pots: POTS.flatMap((pot) => rangeOf(year, pot, byPot.get(potKey(year, pot)) ?? [], reports.get(year), ctx.jurisdiction) ?? []),
      unrated: unrated.get(year) ?? [],
    }))
    .filter((r) => r.pots.length > 0 || r.unrated.length > 0);
}

const potKey = (year: number, pot: TaxPot) => `${year}|${pot}`;

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function rangeOf(year: number, pot: TaxPot, questions: OpenQuestion[], report: TaxYearReport | undefined, jurisdiction: Jurisdiction): ResultRange | undefined {
  const lower = furthest(questions, -1);
  const higher = furthest(questions, 1);
  const total = (moves: Map<string, Decimal>) => [...moves.values()].reduce((s, m) => s.plus(m), ZERO);
  const [down, up] = [total(lower), total(higher)];
  if (up.minus(down).lessThan(CENT)) return undefined;
  const result = potResult(report, pot);
  const [low, high] = [result.plus(down), result.plus(up)];
  const [atLow, atHigh] = [jurisdiction.taxEffect(year, report, pot, down), jurisdiction.taxEffect(year, report, pot, up)];
  return {
    pot,
    resultEur: result.toString(),
    lowEur: low.toString(),
    highEur: high.toString(),
    taxableLowEur: atLow.taxableAfter.toString(),
    taxableHighEur: atHigh.taxableAfter.toString(),
    changesTax: atLow.changes || atHigh.changes,
    questions: questions.flatMap(({ issue }): RangeQuestion[] => {
      const [l, h] = [lower.get(issue.id), higher.get(issue.id)];
      return l || h ? [{ issueId: issue.id, lowerEur: (l ?? ZERO).toString(), higherEur: (h ?? ZERO).toString() }] : [];
    }),
    explanation: [
      step('calculation', 'range.result', { pot, year, result: result.toString(), low: low.toString(), high: high.toString() }),
      ...(down.isZero() ? [] : [atLow.explanation]),
      ...(up.isZero() ? [] : [atHigh.explanation]),
      step('assumption', 'range.method', {}),
    ],
  };
}

/**
 * The end of the range in one direction (−1 lower, 1 higher): the questions, the weightiest first, each get the other
 * answer if that moves the result further that way, given the answers before. Returns what each of them moves.
 */
function furthest(questions: OpenQuestion[], direction: 1 | -1): Map<string, Decimal> {
  const parts = new Map<PartChange['part'], { gone: boolean; by: Decimal; once?: true }>();
  const value = (now: Decimal, p: { gone: boolean; by: Decimal }) => (p.gone ? ZERO : now.plus(p.by));
  const after = (c: PartChange) => {
    const was = parts.get(c.part) ?? { gone: false, by: ZERO };
    if (was.once) return { was, then: was };
    if (c.once) return { was, then: { ...was, by: moveOf(c), once: true as const } };
    return { was, then: c.change === 'gone' ? { ...was, gone: true } : { ...was, by: was.by.plus(c.change) } };
  };
  const weight = (q: OpenQuestion) => q.changes.reduce((s, c) => s.plus(moveOf(c)), ZERO).abs();
  const moves = new Map<string, Decimal>();
  const ordered = questions.map((q) => ({ q, weight: weight(q) })).sort((a, b) => b.weight.comparedTo(a.weight));
  for (const { q } of ordered) {
    const move = q.changes.reduce((s, c) => {
      const { was, then } = after(c);
      return s.plus(value(c.now, then).minus(value(c.now, was)));
    }, ZERO);
    if (!move.times(direction).greaterThan(0)) continue;
    for (const c of q.changes) parts.set(c.part, after(c).then);
    moves.set(q.issue.id, move);
  }
  return moves;
}

/** The forms take whole euros. */
const WHOLE_EURO = new Decimal(1);

/**
 * Whether a change that moves nothing alone does at an end of its year's range: with this question answered otherwise as well, another
 * amount is taxable there than without it. `taxable`: of a pot whose result moves by an amount.
 */
export function mattersAtAnEnd(ranges: readonly YearRange[], taxable: (year: number, pot: TaxPot, delta: Decimal) => Decimal): (issue: Issue, effect: IssueEffect) => boolean {
  const pots = new Map(ranges.flatMap((r) => r.pots.map((p) => [potKey(r.year, p.pot), p] as const)));
  return (issue, { year, pot, deltaEur, shared }) => {
    const range = pots.get(potKey(year, pot));
    if (!range?.changesTax) return false;
    const own = range.questions.find((q) => q.issueId === issue.id);
    // a change several questions share is written down with one of them
    const alone = new Decimal(deltaEur);
    const moves = own ? [own.lowerEur, own.higherEur] : shared ? [Decimal.min(alone, ZERO), Decimal.max(alone, ZERO)] : [];
    return moves.some((move, i) => {
      const end = new Decimal(i === 0 ? range.lowEur : range.highEur).minus(range.resultEur);
      return taxable(year, pot, end).minus(taxable(year, pot, end.minus(move))).abs().greaterThanOrEqualTo(WHOLE_EURO);
    });
  };
}

/** The pot's net result as calculated (with what the user entered besides the data). */
function potResult(report: TaxYearReport | undefined, pot: TaxPot): Decimal {
  const eur = { 'private-sales': report?.privateSales.totalNetEur, 'other-income': report?.otherIncome.netEur, 'capital-income': report?.capitalIncome.totalNetEur }[pot];
  return new Decimal(eur ?? 0);
}

/**
 * The issues whose effect no range can show, by year: their own year, every year that sold coins their transactions
 * brought in, and for a balance that differs every year the missing transactions may be in.
 */
function unratedByYear(issues: Issue[], { jurisdiction, settings, disposals, years }: RangeContext): Map<number, string[]> {
  const open = issues.filter((i) => i.impact.level === 'unknown' || (WITHOUT_DIRECTION.has(i.code) && i.impact.level !== 'none'));
  const out = new Map<number, string[]>();
  if (open.length === 0) return out;
  const soldIn = new Map<string, Set<number>>();
  const taxFreeIn = new Map<string, Set<number>>();
  for (const d of disposals) {
    for (const m of d.matches) {
      const years = m.taxable || m.regime === 'capital' ? soldIn : taxFreeIn;
      years.set(m.originTxId, (years.get(m.originTxId) ?? new Set()).add(d.taxYear));
    }
  }
  const yearOfIssue = issueYears(disposals);
  for (const issue of open) {
    const date = berlinDateOf(issue.timestamp);
    const own = jurisdiction.outsideLiability?.(date, settings) ? [] : [yearOfIssue(issue)];
    const touched =
      issue.code === 'balance-mismatch'
        ? years.map((y) => y.year).filter((y) => y <= yearOf(date) && (issue.since === undefined || y >= yearOf(berlinDateOf(issue.since))))
        : // a business's coins never become tax-free
          issue.txIds.flatMap((id) => [...(soldIn.get(id) ?? []), ...(issue.code === 'business-question' ? (taxFreeIn.get(id) ?? []) : [])]);
    for (const year of new Set([...own, ...touched])) pushTo(out, year, issue.id);
  }
  return out;
}
