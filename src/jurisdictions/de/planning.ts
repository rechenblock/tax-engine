import { Decimal, ZERO } from '../../model/index.js';
import type { Explanation } from '../../explain/explanation.js';
import type { TaxYearReport, ThresholdHeadroom } from '../../types.js';
import type { HarvestFacts, PlanningRules } from '../types.js';
import { privateSalesLimit } from './thresholds.js';
import { againstLimit } from './freigrenze.js';
import { step } from './step.js';

/**
 * Planner rules for Germany: where a year stands against the § 23 Freigrenze.
 *
 * The Freigrenze is tested on the year's *net* private-sale result (gains minus
 * losses of the year, crypto plus other private sales). Strictly below the
 * limit the year is tax-free; at or above it the whole net gain is taxable —
 * a cliff, not an allowance (§ 23 Abs. 3 S. 5 EStG). Only units held one year
 * or less count; loss carry-forwards are applied after the test (BFH IX R 27/04),
 * so they do not create headroom.
 */

const FREIGRENZE = 'DE.23.FREIGRENZE';

/** The limit is one for all private sales of the year: said where none besides the coins were entered. */
const withoutOtherSales = (report: TaxYearReport | undefined): Explanation =>
  new Decimal(report?.privateSales.otherNetEur ?? 0).isZero() ? [step('assumption', 'planner.otherSales', {}, FREIGRENZE)] : [];

function headroom(year: number, report: TaxYearReport | undefined): ThresholdHeadroom {
  const limit = privateSalesLimit(year);
  const sales = report?.privateSales;
  const crypto = new Decimal(sales?.netEur ?? 0);
  const other = new Decimal(sales?.otherNetEur ?? 0);
  const amount = new Decimal(sales?.totalNetEur ?? 0);
  const { outcome } = againstLimit(amount, limit);
  const below = outcome !== 'above';

  const explanation: Explanation = [
    step('fact', 'planner.netSoFar', { year, crypto: crypto.toString(), other: other.toString(), total: amount.toString() }, 'DE.23.GAIN'),
  ];
  if (outcome === 'above') {
    explanation.push(step('rule', 'planner.reached', { amount: amount.toString(), limit: limit.toString(), excess: amount.minus(limit).toString() }, FREIGRENZE));
  } else if (outcome === 'below') {
    explanation.push(step('rule', 'planner.below', { amount: amount.toString(), limit: limit.toString(), headroom: limit.minus(amount).toString() }, FREIGRENZE));
  } else {
    explanation.push(step('rule', 'planner.noGain', { amount: amount.toString(), limit: limit.toString(), headroom: limit.minus(amount).toString() }, FREIGRENZE));
  }
  explanation.push(
    step('rule', 'planner.cliff', { limit: limit.toString() }, FREIGRENZE),
    step('rule', 'planner.longTermIgnored', {}, 'DE.23.HOLDING_PERIOD'),
    step('rule', 'planner.carryForwardAfter', {}, 'DE.23.LOSS_CARRYOVER'),
  );
  explanation.push(...withoutOtherSales(report));

  return {
    year,
    limitEur: limit.toString(),
    amountEur: amount.toString(),
    status: below ? 'below' : 'reached',
    headroomEur: below ? limit.minus(amount).toString() : ZERO.toString(),
    excessEur: below ? ZERO.toString() : amount.minus(limit).toString(),
    explanation,
  };
}

function explainChange(before: ThresholdHeadroom, after: ThresholdHeadroom): Explanation {
  const p = { limit: after.limitEur, before: before.amountEur, after: after.amountEur };
  if (before.status === 'below' && after.status === 'reached') return [step('warning', 'planner.crossesLimit', p, FREIGRENZE)];
  if (before.status === 'reached' && after.status === 'below') return [step('rule', 'planner.dropsBelowLimit', p, FREIGRENZE)];
  if (after.status === 'below') return [step('rule', 'planner.staysBelow', { ...p, headroom: after.headroomEur }, FREIGRENZE)];
  return [step('rule', 'planner.staysAbove', p, FREIGRENZE)];
}

/**
 * A realised loss changes what is taxable at the limit only when the year has
 * reached it: the net result must then drop by *more* than the excess — in
 * money, by at least one cent more.
 */
function lossTarget(h: ThresholdHeadroom): Decimal | null {
  return h.status === 'reached' ? new Decimal(h.excessEur).plus('0.01') : null;
}

/**
 * What realising the losses found would do to the year. Losses count only on
 * coins still in the holding period (the planner already filtered by the lots'
 * dates); within the year they reduce the net result *before* the Freigrenze
 * test, so they can make the whole gain tax-free; a remaining loss of the year
 * is carried back one year, then forward.
 */
function explainHarvest(f: HarvestFacts): Explanation {
  const h = f.headroom;
  const year = h.year;
  const amount = new Decimal(h.amountEur);
  const out: Explanation = [];
  if (f.candidates === 0) out.push(step('fact', 'harvest.none', { date: f.date }));
  else out.push(step('fact', 'harvest.available', { loss: f.availableLoss.toString(), count: f.candidates, date: f.date }, 'DE.23.LOSSES'));
  out.push(step('rule', 'harvest.holdingPeriod', {}, 'DE.23.HOLDING_PERIOD'));
  if (f.candidates > 0) out.push(step('rule', 'harvest.fifo', { pooled: f.pooled }, 'DE.23.FIFO_PER_WALLET'));

  if (f.target !== null) {
    out.push(step('rule', 'harvest.target', { amount: h.amountEur, limit: h.limitEur, target: h.excessEur }, FREIGRENZE));
    if (f.targetLoss !== null) {
      out.push(step('calculation', 'harvest.targetSales', { loss: f.targetLoss.toString(), after: amount.minus(f.targetLoss).toString(), limit: h.limitEur }, FREIGRENZE));
    } else if (f.candidates > 0) {
      out.push(step('rule', 'harvest.notEnough', { amount: h.amountEur, limit: h.limitEur, loss: f.availableLoss.toString(), after: amount.minus(f.availableLoss).toString() }, FREIGRENZE));
    }
  } else if (amount.greaterThan(0)) {
    out.push(step('rule', 'harvest.below', { amount: h.amountEur, limit: h.limitEur }, FREIGRENZE));
  } else {
    out.push(step('rule', 'harvest.noGain', { amount: h.amountEur }, 'DE.23.LOSSES'));
  }
  // A loss beyond the year's net gain becomes a loss of the year.
  if (f.candidates > 0 && f.availableLoss.greaterThan(Decimal.max(amount, 0))) out.push(step('rule', 'harvest.lossYear', { year }, 'DE.23.LOSS_CARRYOVER'));

  if (f.candidates > 0) {
    out.push(step('rule', 'harvest.deadline', { year }, 'DE.23.HOLDING_PERIOD'));
    if (f.sellsTaxFree) out.push(step('warning', 'harvest.sellsTaxFree', {}, 'DE.23.HOLDING_PERIOD'));
    out.push(step('rule', 'harvest.rebuy', {}, 'DE.23.LOSS_REALISATION'));
  }
  if (f.unpriced.length > 0) out.push(step('warning', 'harvest.unpriced', { assets: f.unpriced.join(', ') }));
  if (f.hasCapitalLots) out.push(step('fact', 'harvest.capital', {}, 'DE.REFORM_2027'));
  out.push(step('assumption', 'harvest.prices', { date: f.date }));
  out.push(...withoutOtherSales(f.report));
  return out;
}

export const germanPlanning: PlanningRules = { headroom, explainChange, lossTarget, explainHarvest };
