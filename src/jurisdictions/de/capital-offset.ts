import { Decimal, ZERO, min } from '../../model/index.js';
import { CAPITAL_LOSSES_SHARED_FROM, saverAllowance } from './thresholds.js';

/**
 * The order of § 20 EStG, for one person or for two assessed together (BMF 14.05.2025, Rz. 118, 119b, 274):
 *
 *   1. a loss brought forward reduces a positive result of the year (Abs. 6 S. 3),
 *   2. the saver's allowance reduces what is left (Abs. 9): for spouses half each, what one does not need goes to the other,
 *   3. a loss of the year reduces what the spouse has left (Abs. 6 S. 3 Hs. 2),
 *   4. what remains of a loss is carried forward by the one who made it: no carry-back, no other kind of income.
 *
 * Like `lossesOverYears` for private sales (losses.ts), one calculation for both cases: what one person's report and the
 * joint return say about a year assessed singly cannot differ. A year without data is a year without capital income.
 */

/** A person's capital income of a year, all of it netted. */
export interface CapitalPosition {
  year: number;
  total: Decimal;
  /** Of the allowance, what banks used for income that is not declared (§ 44a EStG). */
  allowanceElsewhere: Decimal;
}

/** What became of it. The `spouse…` figure is only filled in years assessed together. */
export interface CapitalState {
  position: CapitalPosition;
  broughtForward: Decimal;
  /** Taken off it: the loss brought forward, the allowance, the spouse's loss of the year. */
  used: Decimal;
  allowance: Decimal;
  spouseLoss: Decimal;
  taxable: Decimal;
  /** Of one's own part of the allowance, what banks have left (before `allowance`). */
  allowanceLeft: Decimal;
  /** The year's own loss that nobody could use. */
  lossLeft: Decimal;
  /** Carried forward at the end of the year. */
  remaining: Decimal;
}

const PAIRS = [[0, 1], [1, 0]] as const;

/** The years of one person, or of two spouses who are assessed together in the years `together` names. `positions`: each person's, by year. */
export function capitalOverYears(persons: readonly ReadonlyMap<number, CapitalPosition>[], together: (year: number) => boolean): Map<number, CapitalState>[] {
  const all = persons.map(() => new Map<number, CapitalState>());
  const pools = persons.map(() => ZERO);
  for (const year of [...new Set(persons.flatMap((p) => [...p.keys()]))].sort((a, b) => a - b)) {
    const joint = persons.length === 2 && together(year);
    const now = persons.map((p, i): CapitalState => {
      const position = p.get(year) ?? { year, total: ZERO, allowanceElsewhere: ZERO };
      const income = position.total.greaterThan(0) ? position.total : ZERO;
      const used = min(pools[i]!, income);
      return {
        position,
        broughtForward: pools[i]!,
        used,
        allowance: ZERO,
        spouseLoss: ZERO,
        taxable: income.minus(used),
        allowanceLeft: ZERO,
        lossLeft: position.total.lessThan(0) ? position.total.negated() : ZERO,
        remaining: ZERO,
      };
    });

    const own = saverAllowance(year);
    /** What a person's banks used beyond that person's part comes off the spouse's. */
    const beyond = (s: CapitalState | undefined) => (joint && s ? Decimal.max(ZERO, s.position.allowanceElsewhere.minus(own)) : ZERO);
    now.forEach((s, i) => (s.allowanceLeft = Decimal.max(ZERO, own.minus(s.position.allowanceElsewhere).minus(beyond(now[1 - i])))));
    now.forEach((s, i) => {
      const spouse = joint ? now[1 - i]! : undefined;
      const fromSpouse = spouse ? spouse.allowanceLeft.minus(min(spouse.allowanceLeft, spouse.taxable)) : ZERO;
      s.allowance = min(s.taxable, s.allowanceLeft.plus(fromSpouse));
    });
    for (const s of now) s.taxable = s.taxable.minus(s.allowance);

    if (joint && year >= CAPITAL_LOSSES_SHARED_FROM) {
      for (const [from, to] of PAIRS) {
        const x = min(now[from]!.lossLeft, now[to]!.taxable);
        now[from]!.lossLeft = now[from]!.lossLeft.minus(x);
        now[to]!.taxable = now[to]!.taxable.minus(x);
        now[to]!.spouseLoss = x;
      }
    }
    now.forEach((s, i) => {
      s.remaining = pools[i] = pools[i]!.minus(s.used).plus(s.lossLeft);
      all[i]!.set(year, s);
    });
  }
  return all;
}
