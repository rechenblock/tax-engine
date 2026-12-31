import { Decimal, ZERO } from '../../model/index.js';
import type { Explanation } from '../../explain/explanation.js';
import type { EngineResult, TaxYearReport, ThresholdHeadroom } from '../../types.js';
import type { HarvestFacts, PlanningRules, SaleAmountFacts } from '../types.js';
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
 * so they do not create headroom, but they decide what of a gain at or above the limit is taxed.
 */

const FREIGRENZE = 'DE.23.FREIGRENZE';

/** The limit is one for all private sales of the year: said where none besides the coins were entered. */
const withoutOtherSales = (report: TaxYearReport | undefined): Explanation =>
  new Decimal(report?.privateSales.otherNetEur ?? 0).isZero() ? [step('assumption', 'planner.otherSales', {}, FREIGRENZE)] : [];

/** The loss carry-forward a year without data begins and ends with: the latest notice, or what was left of the last year with data. */
function carriedTo(year: number, { years, taxInputs }: Pick<EngineResult, 'years' | 'taxInputs'>): string {
  const last = years.filter((y) => y.year < year).at(-1);
  const notice = Object.keys(taxInputs.lossCarryForward ?? {}).map(Number).filter((y) => y < year && y >= (last?.year ?? 0)).sort((a, b) => a - b).at(-1);
  return (notice === undefined ? last?.privateSales.losses.remainingEur : taxInputs.lossCarryForward![notice]) ?? '0';
}

/** Losses of other years, and of a spouse assessed together, taken off a gain that reached the limit. */
const setOff = (h: Omit<ThresholdHeadroom, 'explanation'>, report: TaxYearReport | undefined): Explanation =>
  new Decimal(h.lossesUsedEur).greaterThan(0)
    ? [step('calculation', 'planner.lossesSetOff', { used: h.lossesUsedEur, taxable: h.taxableEur, left: h.lossesLeftEur, spouse: report?.privateSales.losses.spouseLossesEur !== undefined }, 'DE.23.LOSS_CARRYOVER')]
    : [];

function headroom(year: number, result: Pick<EngineResult, 'years' | 'taxInputs'>): ThresholdHeadroom {
  const report = result.years.find((y) => y.year === year);
  const limit = privateSalesLimit(year);
  const sales = report?.privateSales;
  const crypto = new Decimal(sales?.netEur ?? 0);
  const other = new Decimal(sales?.otherNetEur ?? 0);
  const amount = new Decimal(sales?.totalNetEur ?? 0);
  const { outcome } = againstLimit(amount, limit);
  const below = outcome !== 'above';
  const taxable = new Decimal(sales?.losses.taxableEur ?? 0);
  const state = {
    year,
    limitEur: limit.toString(),
    amountEur: amount.toString(),
    status: below ? ('below' as const) : ('reached' as const),
    headroomEur: below ? limit.minus(amount).toString() : ZERO.toString(),
    excessEur: below ? ZERO.toString() : amount.minus(limit).toString(),
    taxableEur: taxable.toString(),
    lossesUsedEur: below ? ZERO.toString() : amount.minus(taxable).toString(),
    lossesLeftEur: sales?.losses.remainingEur ?? carriedTo(year, result),
  };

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
    ...setOff(state, report),
    step('rule', 'planner.cliff', { limit: limit.toString() }, FREIGRENZE),
    step('rule', 'planner.longTermIgnored', {}, 'DE.23.HOLDING_PERIOD'),
    step('rule', 'planner.carryForwardAfter', {}, 'DE.23.LOSS_CARRYOVER'),
  );
  explanation.push(...withoutOtherSales(report));

  return { ...state, explanation };
}

function explainChange(before: ThresholdHeadroom, after: ThresholdHeadroom): Explanation {
  const out = againstTheLimit(before, after);
  const [left, leftAfter] = [before.lossesLeftEur, after.lossesLeftEur];
  const used = after.lossesUsedEur;
  if (new Decimal(used).greaterThan(0)) out.push(step('calculation', 'simulation.lossesSetOff', { used, taxable: after.taxableEur }, 'DE.23.LOSS_CARRYOVER'));
  if (!new Decimal(left).equals(leftAfter)) out.push(step('calculation', 'simulation.carryForward', { year: after.year, before: left, after: leftAfter }, 'DE.23.LOSS_CARRYOVER'));
  return out;
}

function againstTheLimit(before: ThresholdHeadroom, after: ThresholdHeadroom): Explanation {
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

/** The gain must stay *below* the limit: in money, by at least one cent. */
function gainRoom(h: ThresholdHeadroom): Decimal | null {
  return h.status === 'below' ? new Decimal(h.headroomEur).minus('0.01') : null;
}

function explainAmounts(f: SaleAmountFacts): Explanation {
  const out: Explanation = [];
  // borrowed coins at the very beginning are the reason, whatever was bought when
  if (f.borrowed?.after.amount !== '0') out.push(step('rule', 'amounts.taxFree', { amount: f.taxFree, all: f.taxFree.amount === f.available.amount, date: f.date, pooled: f.pooled }, 'DE.23.HOLDING_PERIOD'));
  if (f.borrowed) out.push(step('warning', 'amounts.borrowed', { ...f.borrowed, pooled: f.pooled }, 'DE.23.SHORT_SALE'));
  if (f.taxFreeIn !== null) out.push(step('fact', 'amounts.taxFreeIn', f.taxFreeIn, 'DE.23.FIFO_PER_WALLET'));
  if (f.belowLimit === null) out.push(step('rule', 'amounts.reached', { amount: f.headroom.amountEur, limit: f.headroom.limitEur }, FREIGRENZE));
  else out.push(step('rule', 'amounts.belowLimit', { amount: f.belowLimit, before: f.headroom.amountEur, limit: f.headroom.limitEur, margin: f.margin?.toString() ?? null }, FREIGRENZE));
  return out;
}

/** The losses of other years are only used up by a gain that reached the limit: below it nothing is taxed, and they are kept. */
function taxableAfterLoss(h: ThresholdHeadroom, loss: Decimal): Decimal {
  return new Decimal(h.amountEur).minus(loss).lessThan(h.limitEur) ? ZERO : Decimal.max(ZERO, new Decimal(h.taxableEur).minus(loss));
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
  if (f.candidates === 0 && f.behindGains.length === 0) out.push(step('fact', 'harvest.none', { date: f.date }));
  if (f.candidates > 0) out.push(step('fact', 'harvest.available', { loss: f.availableLoss.toString(), count: f.candidates, date: f.date }, 'DE.23.LOSSES'));
  if (f.behindGains.length > 0) out.push(step('fact', 'harvest.behindGains', { date: f.date, assets: f.behindGains.join(', ') }, 'DE.23.FIFO_PER_WALLET'));
  out.push(step('rule', 'harvest.holdingPeriod', {}, 'DE.23.HOLDING_PERIOD'));
  if (f.candidates > 0) out.push(step('rule', 'harvest.fifo', { pooled: f.pooled }, 'DE.23.FIFO_PER_WALLET'));

  if (f.target !== null) {
    out.push(step('rule', 'harvest.target', { amount: h.amountEur, limit: h.limitEur, target: h.excessEur }, FREIGRENZE));
    if (new Decimal(h.lossesUsedEur).greaterThan(0)) out.push(step('rule', 'harvest.lossesCover', { used: h.lossesUsedEur, taxable: h.taxableEur }, 'DE.23.LOSS_CARRYOVER'));
    if (f.targetLoss !== null) {
      out.push(step('calculation', 'harvest.targetSales', { loss: f.targetLoss.toString(), after: amount.minus(f.targetLoss).toString(), limit: h.limitEur }, FREIGRENZE));
      if (f.targetMargin) out.push(step('assumption', 'harvest.margin', { margin: f.targetMargin.toString() }));
    } else if (f.candidates > 0) {
      const p = { amount: h.amountEur, limit: h.limitEur, loss: f.availableLoss.toString(), after: amount.minus(f.availableLoss).toString() };
      out.push(step('rule', 'harvest.notEnough', { ...p, taxable: h.taxableEur, taxableAfter: f.taxableAfter.toString() }, FREIGRENZE));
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
    if (f.sellsBorrowed) out.push(step('warning', 'harvest.sellsBorrowed', {}, 'DE.23.SHORT_SALE'));
    out.push(step('rule', 'harvest.rebuy', {}, 'DE.23.LOSS_REALISATION'));
  }
  if (f.unpriced.length > 0) out.push(step('warning', 'harvest.unpriced', { assets: f.unpriced.join(', ') }));
  if (f.hasCapitalLots) out.push(step('fact', 'harvest.capital', {}, 'DE.REFORM_2027'));
  out.push(step('assumption', 'harvest.prices', { date: f.date }));
  out.push(...withoutOtherSales(f.report));
  return out;
}

export const germanPlanning: PlanningRules = { headroom, explainChange, gainRoom, explainAmounts, lossTarget, taxableAfterLoss, explainHarvest };
