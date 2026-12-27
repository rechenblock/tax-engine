import { sum, type Decimal } from './decimal.js';

/*
 * Dividing amounts of euros and adding them up again without losing or making any. Not exported by the package: whoever
 * reads a result finds the totals in it.
 */

/**
 * Where a part of an amount of euros is cut. A third of 200 € has no end; cut at a fixed place, what is left after taking
 * it is exact, so the parts of an amount add up to the amount and nothing else.
 */
const PART_PLACES = 24;
/**
 * Where a total of euros ends. Parts of amounts that are not used up (a third of each of three lots) can still miss their
 * true sum in the last places of a part: not in a million of them as far as this place. A limit, a line of a form and a
 * text must all see the same total, so it is taken from here and never from a sum of parts of one's own.
 */
const TOTAL_PLACES = 15;

/** `part` of `whole` units of an amount of euros; all of it for the whole. */
export function euroPart(euros: Decimal, part: Decimal, whole: Decimal): Decimal {
  if (part.equals(whole)) return euros;
  const share = euros.times(part).dividedBy(whole).toDecimalPlaces(PART_PLACES);
  return share.abs().greaterThan(euros.abs()) ? euros : share;
}

/** Divides an amount of euros by weights. The parts add up to it: the last one gets what the others leave. */
export function divideEuros(euros: Decimal, weights: readonly Decimal[]): Decimal[] {
  const whole = sum(weights);
  let left = euros;
  return weights.map((weight, i) => {
    const share = i === weights.length - 1 ? left : euroPart(euros, weight, whole);
    const part = share.abs().greaterThan(left.abs()) ? left : share;
    left = left.minus(part);
    return part;
  });
}

/** A total of euros: a sum without what the cutting of its parts left in the last places. */
export function euroTotal(sumOfParts: Decimal): Decimal {
  return sumOfParts.toDecimalPlaces(TOTAL_PLACES);
}
