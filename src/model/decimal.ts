import { Decimal as DecimalJs } from 'decimal.js';

/**
 * Arbitrary-precision decimal used for every amount and every euro value.
 *
 * Floating point is never used for money or token quantities: crypto amounts
 * have up to 18 fractional digits and FIFO lot splitting accumulates rounding
 * errors quickly. Rounding to cents happens only at presentation / report time.
 */
export const Decimal = DecimalJs.clone({
  precision: 40,
  rounding: DecimalJs.ROUND_HALF_UP,
  // decimal strings never use exponent notation ("0.0000001", not "1e-7")
  toExpNeg: -40,
  toExpPos: 40,
});
export type Decimal = InstanceType<typeof Decimal>;

/** Canonical, JSON-safe representation of a decimal value (e.g. "0.00050000"). */
export type DecimalString = string;

export const ZERO = new Decimal(0);

export function dec(value: DecimalJs.Value): Decimal {
  return new Decimal(value);
}

export function sum(values: Iterable<Decimal>): Decimal {
  let total = ZERO;
  for (const v of values) total = total.plus(v);
  return total;
}

export function min(a: Decimal, b: Decimal): Decimal {
  return a.lessThan(b) ? a : b;
}

/** Parse a user / file supplied number. Accepts "1234.56"; "1,234.56" and an exponent beyond three digits are NOT accepted on purpose. */
export function parseDecimal(raw: string): Decimal | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d{1,3})?$/.test(trimmed)) return undefined;
  return new Decimal(trimmed);
}
