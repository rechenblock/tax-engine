import { ZERO, type Decimal } from '../../model/index.js';

/**
 * An exemption limit (Freigrenze, § 23 Abs. 3 Satz 5 and § 22 Nr. 3 Satz 2 EStG) is no allowance: a gain strictly below it
 * is tax-free, from the limit on all of it is taxable. A loss stays a loss. This is the only place that compares an amount
 * with one: the year's report, the joint return, the planner and the rating of questions all ask here.
 */
export interface AgainstLimit {
  outcome: 'none' | 'loss' | 'below' | 'above';
  /** All of a gain, or nothing. */
  taxableGain: Decimal;
  /** Positive; 0 if there is none. */
  loss: Decimal;
}

export function againstLimit(amount: Decimal, limit: Decimal): AgainstLimit {
  if (amount.isZero()) return { outcome: 'none', taxableGain: ZERO, loss: ZERO };
  if (amount.lessThan(0)) return { outcome: 'loss', taxableGain: ZERO, loss: amount.negated() };
  return amount.lessThan(limit) ? { outcome: 'below', taxableGain: ZERO, loss: ZERO } : { outcome: 'above', taxableGain: amount, loss: ZERO };
}
