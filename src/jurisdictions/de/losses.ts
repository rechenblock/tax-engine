import { Decimal, ZERO } from '../../model/index.js';
import type { Explanation } from '../../explain/explanation.js';
import type { LossCarryover, TaxInputs } from '../../types.js';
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
 * Which earlier year's loss is used first does not matter: § 23 losses never
 * expire, so only the total in the pool counts. Years without data count as
 * years without private sales.
 *
 * Spouses assessed together (joint.ts): every step first for each on their own,
 * then between the two (BMF 05.10.2000, Rz. 41, 42); a loss stays with the one
 * who made it until it is used.
 */

const RULE = 'DE.23.LOSS_CARRYOVER';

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

/** What became of a person's year. The `spouse…` figures are only filled in years assessed together. */
export interface YearState {
  position: YearPosition;
  hasData: boolean;
  /** The tax office's figure, in the first year with data after it: there it is what the losses begin with. */
  official?: { year: number; amount: Decimal; computed: Decimal };
  broughtForward: Decimal;
  used: Decimal;
  carriedBackIn: Decimal;
  carriedBackOut: Decimal;
  waived: boolean;
  remaining: Decimal;
  /** Taxable gain still open for a carry-back from the following year. */
  taxable: Decimal;
  /** Of the spouse's losses taken off this gain: that of the same year, those of earlier years, that of the next year. */
  spouseLoss: Decimal;
  spouseForward: Decimal;
  spouseBack: Decimal;
}

export function carryLosses(positions: YearPosition[], inputs: TaxInputs): Map<number, LossCarryover> {
  if (positions.length === 0) return new Map();
  const [states] = lossesOverYears([{ positions, inputs }], () => false);
  return new Map(positions.map((p) => [p.year, toResult(states!.get(p.year)!, states!.get(p.year - 1)?.hasData ?? false)]));
}

/** The years of one person, or of two spouses who are assessed together in the years `together` names. */
export function lossesOverYears(persons: readonly LossPerson[], together: (year: number) => boolean): Map<number, YearState>[] {
  const starts = persons.flatMap(({ positions, inputs }) => [...positions.map((p) => p.year), ...(inputs.lossCarryForward ? [inputs.lossCarryForward.year + 1] : [])]);
  const ends = persons.flatMap(({ positions }) => positions.map((p) => p.year));
  const all = persons.map(() => new Map<number, YearState>());
  const pools = persons.map(() => ZERO);
  const notices: YearState['official'][] = persons.map(() => undefined);
  /** Each person, then each with the other. */
  const each = persons.map((_, i) => i);
  const pairs = persons.length === 2 ? ([[0, 1], [1, 0]] as const) : [];

  for (let year = Math.min(...starts); year <= Math.max(...ends); year++) {
    const now = persons.map(({ positions, inputs }, i): YearState => {
      const found = positions.find((p) => p.year === year);
      const position = found ?? { year, taxableGain: ZERO, loss: ZERO, belowLimit: false };
      const official = inputs.lossCarryForward;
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
      if (official && year === official.year + 1) {
        const amount = new Decimal(official.amountEur);
        notices[i] = { year: official.year, amount, computed: pools[i]! };
        pools[i] = amount;
      }
      if (found && notices[i]) {
        state.official = notices[i]!;
        notices[i] = undefined;
      }
      state.broughtForward = pools[i]!;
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
    for (const i of each) {
      const previous = all[i]!.get(year - 1);
      if (now[i]!.waived || !previous) continue;
      const x = Decimal.min(loss[i]!, previous.taxable);
      loss[i] = loss[i]!.minus(x);
      now[i]!.carriedBackOut = x;
      previous.taxable = previous.taxable.minus(x);
      previous.carriedBackIn = x;
    }
    // the year before was assessed together too: what is left goes back to the spouse's gain there
    if (joint && together(year - 1)) {
      for (const [of, against] of pairs) {
        const previous = all[against]!.get(year - 1);
        if (now[of]!.waived || !previous) continue;
        const x = Decimal.min(loss[of]!, previous.taxable);
        loss[of] = loss[of]!.minus(x);
        previous.taxable = previous.taxable.minus(x);
        previous.spouseBack = x;
      }
    }
    for (const i of each) {
      pools[i] = pools[i]!.plus(loss[i]!);
      now[i]!.remaining = pools[i]!;
      all[i]!.set(year, now[i]!);
    }
  }
  return all;
}

function toResult(s: YearState, previousHasData: boolean): LossCarryover {
  const { year, taxableGain, loss, belowLimit } = s.position;
  const ex: Explanation = [];

  if (s.official) {
    ex.push(
      step('fact', 'losses.official', { year: s.official.year, amount: s.official.amount.toString(), computed: s.official.computed.toString() }, RULE),
    );
  }
  if (s.broughtForward.greaterThan(0)) {
    const available = s.broughtForward.toString();
    if (s.used.greaterThan(0)) {
      ex.push(step('rule', 'losses.forwardUsed', { available, used: s.used.toString(), gain: taxableGain.toString() }, RULE));
    } else if (belowLimit) {
      ex.push(step('rule', 'losses.forwardBelowLimit', { available }, RULE));
    } else {
      ex.push(step('rule', 'losses.forwardKept', { available }, RULE));
    }
  }
  if (loss.greaterThan(0)) {
    const toYear = year - 1;
    if (s.waived) ex.push(step('fact', 'losses.waived', { toYear }, RULE));
    else if (s.carriedBackOut.greaterThan(0)) {
      ex.push(step('rule', 'losses.carriedBackOut', { amount: s.carriedBackOut.toString(), loss: loss.toString(), toYear }, RULE));
      if (year <= LAST_PARTIAL_WAIVER) ex.push(step('advice', 'losses.partialWaiver', { toYear }, RULE));
    } else if (previousHasData) ex.push(step('rule', 'losses.noCarryBack', { toYear }, RULE));
    else ex.push(step('assumption', 'losses.noCarryBackNoData', { toYear }, RULE));
  }
  if (s.carriedBackIn.greaterThan(0)) {
    ex.push(step('rule', 'losses.carriedBackIn', { amount: s.carriedBackIn.toString(), fromYear: year + 1 }, RULE));
  }
  if (s.used.greaterThan(0) || s.carriedBackIn.greaterThan(0)) {
    ex.push(
      step(
        'calculation',
        'losses.taxable',
        { before: taxableGain.toString(), used: s.used.toString(), back: s.carriedBackIn.toString(), taxable: s.taxable.toString() },
        RULE,
      ),
    );
  }
  if (s.remaining.greaterThan(0)) ex.push(step('calculation', 'losses.remaining', { year, remaining: s.remaining.toString() }, RULE));
  if (ex.length > 0) ex.push(step('assumption', 'losses.estimate', {}, RULE));
  if ([s.used, s.carriedBackIn, s.carriedBackOut].some((v) => v.greaterThan(LOSS_CAP))) ex.push(step('warning', 'losses.limit', {}, RULE));

  return {
    broughtForwardEur: s.broughtForward.toString(),
    usedEur: s.used.toString(),
    carriedBackInEur: s.carriedBackIn.toString(),
    carriedBackOutEur: s.carriedBackOut.toString(),
    remainingEur: s.remaining.toString(),
    taxableEur: s.taxable.toString(),
    explanation: ex,
  };
}
