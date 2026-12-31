import { Decimal, ZERO } from '../../model/index.js';
import type { Explanation } from '../../explain/explanation.js';
import { euroTotal } from '../../model/euros.js';
import { isYearName } from '../../prepare/figures-given.js';
import type { LossCarryover, SpouseFigures, SpouseInput, TaxInputs } from '../../types.js';
import { againstLimit } from './freigrenze.js';
import { step } from './step.js';
import { LAST_PARTIAL_WAIVER, LOSS_CAP, privateSalesLimit } from './thresholds.js';

/**
 * Private-sale losses across years (§ 23 Abs. 3 Sätze 7–8 EStG, § 10d EStG).
 *
 * Order of operations:
 *   1. Within a year all private sales are netted (crypto + other sales the user
 *      entered) — done by the caller.
 *   2. The Freigrenze is tested on that net result — also by the caller. A gain
 *      below the limit is tax-free and uses up no losses; a gain at or above it
 *      stays taxable after losses are offset (BFH 11.01.2005, IX R 27/04).
 *   3. Here: the loss carry-forward from earlier years is offset against the
 *      year's taxable gain.
 *   4. Here: a loss of the year goes back to the *immediately* preceding year
 *      (§ 23 allows one year, unlike the two years of § 10d Abs. 1 S. 2) unless
 *      the user waived the carry-back (§ 10d Abs. 1 S. 6; losses of 2021 and
 *      before could also be kept back in part, which is said, not calculated);
 *      the rest is carried forward without time limit.
 *
 * The tax office's notice of a year (§ 10d Abs. 4) says what is left at its end: the loss of the year less what went back,
 * plus what was left before (S. 2). So it replaces the computed figure, and a loss it still names did not go back to the
 * year before, whatever the reason ({@link lossesOverYears}).
 *
 * Which earlier year's loss is used first does not matter: § 23 losses never
 * expire, so only the total in the pool counts. Years without data count as
 * years without private sales.
 *
 * Spouses assessed together (joint.ts): every step first for each on their own,
 * then between the two (BMF 05.10.2000, Rz. 41, 42); a loss stays with the one
 * who made it until it is used. So the last year before the joint ones gets back only what the spouse's gain of the first
 * joint year left of a loss: § 10d Abs. 1 S. 1 EStG carries back what the year itself did not offset, and a loss of a joint
 * year goes back into a year assessed singly for the one who made it (§ 62d Abs. 1 EStDV).
 */

const RULE = 'DE.23.LOSS_CARRYOVER';
const JOINT = 'DE.JOINT.SALES';

/** A year's private-sale result after the Freigrenze, before losses of other years. */
export interface YearPosition {
  year: number;
  /** Taxable gain after the Freigrenze (0 if below the limit or a loss). */
  taxableGain: Decimal;
  /** Loss of the year not offset within the year (positive; 0 if none). */
  loss: Decimal;
  /** The net result was a gain below the Freigrenze. */
  belowLimit: boolean;
}

export function yearPosition(year: number, total: Decimal): YearPosition {
  const { outcome, taxableGain, loss } = againstLimit(total, privateSalesLimit(year));
  // an amount that is no number stays in its year: the losses would carry it into every other
  return { year, taxableGain: taxableGain.greaterThan(0) ? taxableGain : ZERO, loss, belowLimit: outcome === 'below' };
}

/** One person's private sales across the years. */
export interface LossPerson {
  positions: YearPosition[];
  inputs: TaxInputs;
}

/** A spouse as their own calculation left them (`personFigures`). */
export const spousePerson = ({ years, lossCarryForward }: SpouseFigures): LossPerson => ({
  positions: years.map((y) => yearPosition(y.year, totalSales(y))),
  inputs: {
    years: Object.fromEntries(years.filter((y) => y.sales.waiveLossCarryBack).map((y) => [y.year, { waiveLossCarryBack: true }])),
    ...(lossCarryForward ? { lossCarryForward } : {}),
  },
});

/** The figures of a spouse may have been stored by an earlier version, whose totals still held traces of divided amounts. */
export const totalSales = ({ sales }: SpouseFigures['years'][number]): Decimal => euroTotal(new Decimal(sales.netEur).plus(sales.otherNetEur));

/** What a notice names as left at the end of its year. */
interface Notice {
  year: number;
  amount: Decimal;
}

/** The notices of a person, the earliest first. */
function noticesOf({ lossCarryForward = {} }: TaxInputs): Notice[] {
  return Object.entries(lossCarryForward)
    .map(([year, amount]) => {
      if (!isYearName(year)) throw new Error(`lossCarryForward: ${JSON.stringify(year)} is no year ({ "2023": "1200" })`);
      return { year: Number(year), amount: new Decimal(amount) };
    })
    .sort((a, b) => a.year - b.year);
}

/** What became of a person's year. The `spouse…` figures are only filled in years assessed together. */
export interface YearState {
  position: YearPosition;
  hasData: boolean;
  /** What a notice names as left at the end of this very year; until then the calculated figure counts. */
  notice?: Decimal;
  /** The tax office's figure, in the first year with data after it: there it is what the losses begin with. */
  official?: Notice & { computed: Decimal };
  broughtForward: Decimal;
  used: Decimal;
  carriedBackIn: Decimal;
  carriedBackOut: Decimal;
  waived: boolean;
  /** The part of the loss that would have gone back, but a notice (of this year or a later one) still names it. */
  named?: Notice;
  remaining: Decimal;
  /** Taxable gain still open for a carry-back from the following year. */
  taxable: Decimal;
  /** Of the spouse's losses taken off this gain: that of the same year, those of earlier years, that of the next year. */
  spouseLoss: Decimal;
  spouseForward: Decimal;
  spouseBack: Decimal;
}

export function carryLosses(positions: YearPosition[], inputs: TaxInputs, spouse?: SpouseInput): Map<number, LossCarryover> {
  if (positions.length === 0) return new Map();
  const me: LossPerson = { positions, inputs };
  const from = spouse?.from ?? -Infinity;
  const [mine, theirs] = lossesOverYears(spouse ? [me, spousePerson(spouse.figures)] : [me], (year) => year >= from);
  return new Map(
    positions.map(({ year }) => {
      const other = spouse && theirs ? { names: spouse, year: theirs.get(year)!, before: theirs.get(year - 1) } : undefined;
      return [year, toResult(mine!.get(year)!, mine!.get(year - 1)?.hasData ?? false, other)];
    }),
  );
}

/** Of the losses of some years what did not go back, because a notice still names it. */
type Stays = ReadonlyMap<number, Notice>;

/**
 * The years of one person, or of two spouses who are assessed together in the years `together` names.
 *
 * First every loss goes back as far as it can. Where less is left at the end of a year than its notice names, too much went
 * back: as little as possible stays instead, of the last loss before the notice first. The years are calculated again with it,
 * so whatever used up losses in between counts, the gains of the spouse and the losses of the spouse, too. A notice that names
 * more than there ever was leaves all of it.
 */
export function lossesOverYears(persons: readonly LossPerson[], together: (year: number) => boolean): Map<number, YearState>[] {
  const given = persons.map(({ inputs }) => noticesOf(inputs));
  let stays: Stays[] = persons.map(() => new Map());
  for (const year of [...new Set(given.flat().map((n) => n.year))].sort((a, b) => a - b)) {
    // two notices of one year: each found without the other, so neither spouse comes first
    stays = stays.map((mine, i) => {
      const at = given[i]!.findIndex((n) => n.year === year);
      if (at < 0) return mine;
      const calculate = (tried: Stays) => overYears(persons, given, stays.map((s, k) => (k === i ? tried : s)), together)[i]!;
      return whatStays(given[i]![at]!, given[i]![at - 1]?.year ?? -Infinity, mine, calculate);
    });
  }
  return overYears(persons, given, stays, together);
}

/** What of the losses after the notice before (`since`) has to stay for this one to be right. */
function whatStays(notice: Notice, since: number, before: Stays, calculate: (stays: Stays) => Map<number, YearState>): Stays {
  const stays = new Map(before);
  const missing = () => {
    const left = [...calculate(stays).values()].filter((s) => s.position.year <= notice.year).at(-1)?.remaining ?? ZERO;
    return notice.amount.minus(left);
  };
  const losses = [...calculate(stays).values()].map((s) => s.position).filter((p) => p.loss.greaterThan(0) && p.year > since && p.year <= notice.year);
  for (const { year, loss } of losses.reverse()) {
    if (!missing().greaterThan(0)) break;
    const amount = least(loss, (some) => {
      stays.set(year, { year: notice.year, amount: some });
      return missing();
    });
    stays.set(year, { year: notice.year, amount });
  }
  return stays;
}

/** The least amount up to `most` that leaves nothing missing, or all of it. What is missing falls with the amount, by no more than it grows. */
function least(most: Decimal, missing: (amount: Decimal) => Decimal): Decimal {
  if (missing(most).greaterThan(0)) return most;
  let [low, high] = [ZERO, most];
  for (let gap = missing(low); gap.greaterThan(0); gap = missing(low)) {
    // it takes at least what is missing …
    low = low.plus(gap);
    if (low.greaterThanOrEqualTo(high)) return high;
    // … and more where a gain in between uses up a part
    const middle = low.plus(high).dividedBy(2).toDecimalPlaces(2, Decimal.ROUND_DOWN);
    if (middle.lessThanOrEqualTo(low)) continue;
    if (missing(middle).greaterThan(0)) low = middle;
    else high = middle;
  }
  return low;
}

/** One year after the other, with what stays of each loss given. */
function overYears(persons: readonly LossPerson[], given: readonly Notice[][], stays: readonly Stays[], together: (year: number) => boolean): Map<number, YearState>[] {
  const starts = persons.flatMap(({ positions }, i) => [...positions.map((p) => p.year), ...given[i]!.map((n) => n.year + 1)]);
  const ends = persons.flatMap(({ positions }) => positions.map((p) => p.year));
  const all = persons.map(() => new Map<number, YearState>());
  const pools = persons.map(() => ZERO);
  /** The figure of the tax office until a year with data names it. */
  const toName: YearState['official'][] = persons.map(() => undefined);
  /** Each person, then each with the other. */
  const each = persons.map((_, i) => i);
  const pairs = persons.length === 2 ? ([[0, 1], [1, 0]] as const) : [];

  for (let year = Math.min(...starts); year <= Math.max(...ends); year++) {
    const now = persons.map(({ positions, inputs }, i): YearState => {
      const found = positions.find((p) => p.year === year);
      const position = found ?? { year, taxableGain: ZERO, loss: ZERO, belowLimit: false };
      const state: YearState = {
        position,
        hasData: found !== undefined,
        broughtForward: ZERO,
        used: ZERO,
        carriedBackIn: ZERO,
        carriedBackOut: ZERO,
        waived: position.loss.greaterThan(0) && inputs.years?.[year]?.waiveLossCarryBack === true,
        remaining: ZERO,
        taxable: position.taxableGain,
        spouseLoss: ZERO,
        spouseForward: ZERO,
        spouseBack: ZERO,
      };
      // The tax office's figure replaces our estimate from here on.
      const official = given[i]!.find((n) => n.year === year - 1);
      if (official) {
        toName[i] = { ...official, computed: pools[i]! };
        pools[i] = official.amount;
      }
      if (found && toName[i]) {
        state.official = toName[i]!;
        toName[i] = undefined;
      }
      state.broughtForward = pools[i]!;
      const own = given[i]!.find((n) => n.year === year);
      if (own) state.notice = own.amount;
      return state;
    });
    const loss = now.map((s) => s.position.loss);
    const joint = pairs.length > 0 && together(year);

    // the year's own losses come before those of other years
    if (joint) {
      for (const [of, against] of pairs) {
        const x = Decimal.min(loss[of]!, now[against]!.taxable);
        loss[of] = loss[of]!.minus(x);
        now[against]!.spouseLoss = x;
        now[against]!.taxable = now[against]!.taxable.minus(x);
      }
    }
    for (const i of each) {
      const s = now[i]!;
      s.used = Decimal.min(pools[i]!, s.taxable);
      pools[i] = pools[i]!.minus(s.used);
      s.taxable = s.taxable.minus(s.used);
    }
    if (joint) {
      for (const [of, against] of pairs) {
        const x = Decimal.min(pools[of]!, now[against]!.taxable);
        pools[of] = pools[of]!.minus(x);
        now[against]!.spouseForward = x;
        now[against]!.taxable = now[against]!.taxable.minus(x);
      }
    }
    // what a notice still names does not go back
    const stay = each.map((i) => stays[i]!.get(year));
    const goBack = (of: number, against: number): Decimal => {
      const previous = all[against]!.get(year - 1);
      if (now[of]!.waived || !previous) return ZERO;
      const x = Decimal.min(Decimal.max(ZERO, loss[of]!.minus(stay[of]?.amount ?? ZERO)), previous.taxable);
      loss[of] = loss[of]!.minus(x);
      previous.taxable = previous.taxable.minus(x);
      return x;
    };
    for (const i of each) {
      const s = now[i]!;
      s.carriedBackOut = goBack(i, i);
      const previous = all[i]!.get(year - 1);
      if (previous) previous.carriedBackIn = s.carriedBackOut;
    }
    // the year before was assessed together too: what is left goes back to the spouse's gain there
    const bothBefore = joint && together(year - 1);
    if (bothBefore) {
      for (const [of, against] of pairs) {
        const x = goBack(of, against);
        if (x.greaterThan(0)) all[against]!.get(year - 1)!.spouseBack = x;
      }
    }
    for (const i of each) {
      const s = now[i]!;
      // the gains it would have gone back to are still there
      const open = (bothBefore ? each : [i]).reduce((sum, k) => sum.plus(all[k]!.get(year - 1)?.taxable ?? ZERO), ZERO);
      const held = Decimal.min(stay[i]?.amount ?? ZERO, loss[i]!, open);
      if (held.greaterThan(0) && !s.waived) s.named = { year: stay[i]!.year, amount: held };
      pools[i] = pools[i]!.plus(loss[i]!);
      now[i]!.remaining = pools[i]!;
      all[i]!.set(year, now[i]!);
    }
  }
  return all;
}

/** The spouse's side of a year: the year itself, and the one before, into which an own loss can have gone back. */
interface OtherSide {
  names: Pick<SpouseInput, 'myName' | 'name'>;
  year: YearState;
  before: YearState | undefined;
}

function toResult(s: YearState, previousHasData: boolean, other: OtherSide | undefined): LossCarryover {
  const { year, taxableGain, loss, belowLimit } = s.position;
  const ex: Explanation = [];
  const spouseLosses = s.spouseLoss.plus(s.spouseForward).plus(s.spouseBack);
  // own losses that went into the spouse's gain: of this year, of earlier ones, and of this year into the year before
  const [lossToSpouse, forwardToSpouse, backToSpouse] = [other?.year.spouseLoss ?? ZERO, other?.year.spouseForward ?? ZERO, other?.before?.spouseBack ?? ZERO];
  const usedBySpouse = lossToSpouse.plus(forwardToSpouse).plus(backToSpouse);
  const mine = { name: other?.names.myName ?? '', spouse: other?.names.name ?? '' };
  const theirs = { name: mine.spouse, spouse: mine.name };

  if (s.official) {
    ex.push(
      step('fact', 'losses.official', { year: s.official.year, amount: s.official.amount.toString(), computed: s.official.computed.toString() }, RULE),
    );
  }
  if (s.spouseLoss.greaterThan(0)) ex.push(step('rule', 'joint.spouseLoss', { ...mine, amount: s.spouseLoss.toString() }, JOINT));
  if (lossToSpouse.greaterThan(0)) ex.push(step('rule', 'joint.spouseLoss', { ...theirs, amount: lossToSpouse.toString() }, JOINT));
  if (s.broughtForward.greaterThan(0)) {
    const available = s.broughtForward.toString();
    if (s.used.greaterThan(0)) {
      ex.push(step('rule', 'losses.forwardUsed', { available, used: s.used.toString(), gain: taxableGain.toString() }, RULE));
    } else if (belowLimit) {
      ex.push(step('rule', 'losses.forwardBelowLimit', { available }, RULE));
    } else if (taxableGain.isZero() && forwardToSpouse.isZero()) {
      ex.push(step('rule', 'losses.forwardKept', { available }, RULE));
    }
  }
  if (s.spouseForward.greaterThan(0)) ex.push(step('rule', 'joint.spouseForward', { ...mine, amount: s.spouseForward.toString() }, JOINT));
  if (forwardToSpouse.greaterThan(0)) ex.push(step('rule', 'joint.spouseForward', { ...theirs, amount: forwardToSpouse.toString() }, JOINT));
  if (loss.greaterThan(lossToSpouse)) {
    const toYear = year - 1;
    if (s.waived) ex.push(step('fact', 'losses.waived', { toYear }, RULE));
    else {
      if (s.carriedBackOut.greaterThan(0)) {
        ex.push(step('rule', 'losses.carriedBackOut', { amount: s.carriedBackOut.toString(), loss: loss.toString(), toYear }, RULE));
        if (year <= LAST_PARTIAL_WAIVER) ex.push(step('advice', 'losses.partialWaiver', { toYear }, RULE));
      }
      if (backToSpouse.greaterThan(0)) ex.push(step('rule', 'losses.backToSpouse', { amount: backToSpouse.toString(), spouse: mine.spouse, toYear }, JOINT));
      if (s.named) ex.push(step('fact', 'losses.namedByNotice', { amount: s.named.amount.toString(), year: s.named.year, toYear }, RULE));
      else if (s.carriedBackOut.plus(backToSpouse).isZero()) ex.push(previousHasData ? step('rule', 'losses.noCarryBack', { toYear }, RULE) : step('assumption', 'losses.noCarryBackNoData', { toYear }, RULE));
    }
  }
  if (s.carriedBackIn.greaterThan(0)) {
    ex.push(step('rule', 'losses.carriedBackIn', { amount: s.carriedBackIn.toString(), fromYear: year + 1 }, RULE));
  }
  if (s.spouseBack.greaterThan(0)) ex.push(step('rule', 'joint.spouseBack', { ...mine, amount: s.spouseBack.toString(), fromYear: year + 1 }, JOINT));
  if (s.used.greaterThan(0) || s.carriedBackIn.greaterThan(0) || spouseLosses.greaterThan(0)) {
    ex.push(
      step(
        'calculation',
        'losses.taxable',
        {
          before: taxableGain.toString(),
          used: s.used.toString(),
          back: s.carriedBackIn.toString(),
          ...(spouseLosses.greaterThan(0) ? { spouse: spouseLosses.toString() } : {}),
          taxable: s.taxable.toString(),
        },
        RULE,
      ),
    );
  }
  if (s.remaining.greaterThan(0)) ex.push(step('calculation', 'losses.remaining', { year, remaining: s.remaining.toString() }, RULE));
  if (s.notice && !s.notice.equals(s.remaining)) ex.push(step('fact', 'losses.noticeDiffers', { year, amount: s.notice.toString(), computed: s.remaining.toString() }, RULE));
  if (ex.length > 0) ex.push(step('assumption', 'losses.estimate', {}, RULE));
  if ([s.used, s.carriedBackIn, s.carriedBackOut, spouseLosses, usedBySpouse].some((v) => v.greaterThan(LOSS_CAP))) ex.push(step('warning', 'losses.limit', {}, RULE));

  return {
    broughtForwardEur: s.broughtForward.toString(),
    usedEur: s.used.toString(),
    carriedBackInEur: s.carriedBackIn.toString(),
    carriedBackOutEur: s.carriedBackOut.toString(),
    ...(spouseLosses.greaterThan(0) ? { spouseLossesEur: spouseLosses.toString() } : {}),
    ...(usedBySpouse.greaterThan(0) ? { usedBySpouseEur: usedBySpouse.toString() } : {}),
    remainingEur: s.remaining.toString(),
    ...(s.notice ? { noticeEur: s.notice.toString() } : {}),
    taxableEur: s.taxable.toString(),
    explanation: ex,
  };
}
