import { Decimal, ZERO, addDays, berlinDateOf, formatLocalDate, homeWallet, min, yearOf, type AssetSymbol, type LocalDate, type WalletId } from '../model/index.js';
import { byText } from '../model/order.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import type { EngineResult, HarvestCandidate, HarvestLot, HarvestSale, LossBehindGain, LossHarvestInput, LossHarvestPlan } from '../types.js';
import { countingGain, harvestLot, queues, sales, type Queue } from './queues.js';

/**
 * Loss-harvesting planner: "which coins could I sell at a loss this year, and
 * what would it change?" Pure, on top of a finished calculation; prices and the
 * day come in.
 *
 * Generic mechanics only. A sale cannot pick its coins: it takes the oldest lot
 * of its FIFO queue first (a wallet, or all wallets with a pooled cost basis).
 * So for each queue the planner walks the lots oldest first and keeps the
 * running result that counts — lots still in the holding period count, tax-free
 * ones and new holdings under the reform draft do not (`Lot.taxFreeFrom`, set by
 * the jurisdiction), borrowed ones not yet — and suggests selling up to the point where that loss is
 * largest. Shares of a liquidity pool are sold by deposit: its lots go together, in
 * equal parts. Coins in staking or another protocol are sold by their wallet once they are back, so its own coins stand in
 * the same queue; a wallet is suggested once, with or without them. What the loss means for the year (exemption limit, carry-back) is the
 * jurisdiction's part (`PlanningRules.lossTarget`, `explainHarvest`).
 *
 * The smallest sale for the target misses it once the price is a little higher than it was when somebody planned: with `priceMargin` the
 * suggested sales still suffice at a price that much higher. If the losses are not enough for that, they are those without a margin.
 */

export function planLossHarvest(result: EngineResult, input: LossHarvestInput): LossHarvestPlan {
  const date = berlinDateOf(input.timestamp);
  const year = yearOf(date);
  const yearEnd = formatLocalDate(year, 12, 31);
  const planning = jurisdictionFor(result.settings).planning;
  const report = result.years.find((y) => y.year === year);
  const headroom = planning.headroom(year, result);

  const pooled = result.settings.costBasisScope === 'universal';
  const held = queues(result.openLots, pooled);
  const { candidates, behindGains, unpriced, hasCapitalLots } = lookThrough(held, input.pricesEur, date, yearEnd);

  const availableLoss = candidates.reduce((sum, c) => sum.minus(c.taxableResultEur), ZERO);
  const target = planning.lossTarget(headroom);
  const margin = new Decimal(input.priceMargin ?? 0);
  const withMargin = target && margin.greaterThan(0) ? salesAtHigherPrice(held, target, input.pricesEur, margin, date, yearEnd) : null;
  const targetSales = withMargin ?? (target ? salesForTarget(candidates, target, input.pricesEur) : null);
  const taxableAfter = planning.taxableAfterLoss(headroom, availableLoss);
  const targetLoss = targetSales ? targetSales.reduce((sum, s) => sum.plus(s.lossEur), ZERO) : null;

  return {
    year,
    date,
    headroom,
    candidates,
    availableLossEur: availableLoss.toString(),
    targetLossEur: target?.toString() ?? null,
    targetSales,
    targetMargin: withMargin ? margin.toString() : null,
    taxableAfterEur: taxableAfter.toString(),
    behindGains,
    unpriced,
    explanation: planning.explainHarvest({
      date,
      headroom,
      report,
      candidates: candidates.length,
      availableLoss,
      taxableAfter,
      behindGains: [...new Set(behindGains.map((b) => b.asset))].sort(),
      target,
      targetLoss,
      targetMargin: withMargin ? margin : null,
      sellsTaxFree: candidates.some((c) => new Decimal(c.taxFreeAmount).greaterThan(0)),
      sellsBorrowed: candidates.some((c) => new Decimal(c.borrowedAmount).greaterThan(0)),
      unpriced,
      hasCapitalLots,
      pooled,
    }),
  };
}

/** What each queue offers at these prices: its best sale, or a loss that lies behind a gain. */
function lookThrough(held: readonly Queue[], pricesEur: Record<AssetSymbol, string>, date: LocalDate, yearEnd: LocalDate) {
  const unpriced = new Set<AssetSymbol>();
  let hasCapitalLots = false;
  const best = new Map<string, HarvestCandidate>();
  const behind = new Map<string, LossBehindGain>();
  for (const { asset, wallet, lots } of held) {
    if (lots.every((l) => l.origin === 'loan')) continue; // no loss of one's own to look for
    const price = pricesEur[asset];
    if (price === undefined) {
      unpriced.add(asset);
      continue;
    }
    const walked = lots.map((l) => harvestLot(l, new Decimal(price), date));
    if (walked.some((l) => l.status === 'capital')) hasCapitalLots = true;
    const candidate = bestSale(asset, wallet, walked, new Decimal(price), yearEnd);
    // the free coins of a wallet and those with what a protocol holds: the same coins must not be counted twice
    const key = `${wallet === null ? '' : homeWallet(wallet)}\u0000${asset}`;
    if (!candidate) {
      const unreachable = lossBehindGain(walked);
      if (unreachable && !behind.has(key)) behind.set(key, { asset, wallet: wallet === null ? null : homeWallet(wallet), ...unreachable });
      continue;
    }
    const other = best.get(key);
    if (!other || new Decimal(candidate.taxableResultEur).lessThan(other.taxableResultEur)) best.set(key, candidate);
  }
  return {
    candidates: [...best.values()].sort((a, b) => new Decimal(a.taxableResultEur).comparedTo(b.taxableResultEur) || byText(a.asset, b.asset)),
    behindGains: [...behind].filter(([key]) => !best.has(key)).map(([, b]) => b).sort((a, b) => new Decimal(b.lossEur).comparedTo(a.lossEur) || byText(a.asset, b.asset)),
    unpriced: [...unpriced].sort(),
    hasCapitalLots,
  };
}

/** Selling the queue's lots up to the one after which the counting result is lowest — if that is a loss. */
function bestSale(asset: AssetSymbol, wallet: WalletId | null, lots: HarvestLot[], price: Decimal, yearEnd: LocalDate): HarvestCandidate | null {
  let running = ZERO;
  let best = ZERO;
  let end = 0;
  let walked = 0;
  for (const sale of sales(lots)) {
    walked += sale.length;
    const gain = countingGain(sale);
    if (!gain) continue;
    running = running.plus(gain);
    if (running.lessThan(best)) {
      best = running;
      end = walked;
    }
  }
  if (end === 0) return null;
  const sold = lots.slice(0, end);
  const sum = (pick: (l: HarvestLot) => string, filter: (l: HarvestLot) => boolean = () => true) => sold.filter(filter).reduce((a, l) => a.plus(pick(l)), ZERO);
  const amount = sum((l) => l.amount);
  const taxFree = (l: HarvestLot) => l.status === 'tax-free';
  // A loss lot stops counting on the day it becomes tax-free.
  const sellBy = sold
    .filter((l) => l.status === 'taxable' && new Decimal(l.gainEur).isNegative())
    .map((l) => addDays(l.taxFreeFrom!, -1))
    .reduce((min, d) => (d < min ? d : min), yearEnd);
  return {
    asset,
    wallet,
    amount: amount.toString(),
    proceedsEur: amount.times(price).toString(),
    costEur: sum((l) => l.costEur).toString(),
    taxableResultEur: best.toString(),
    taxFreeAmount: sum((l) => l.amount, taxFree).toString(),
    taxFreeGainEur: sum((l) => l.gainEur, taxFree).toString(),
    borrowedAmount: sum((l) => l.amount, (l) => l.status === 'borrowed').toString(),
    taxableGainAmount: sum((l) => l.amount, (l) => l.status === 'taxable' && !new Decimal(l.gainEur).isNegative()).toString(),
    sellBy,
    lots: sold,
  };
}

/** Purchases that lost, all behind older ones whose gain is larger (`bestSale` found nothing); undefined without any. */
function lossBehindGain(lots: HarvestLot[]): Pick<LossBehindGain, 'lossEur' | 'gainEur'> | undefined {
  const counting = sales(lots).flatMap((sale) => countingGain(sale) ?? []);
  const last = counting.map((gain) => gain.isNegative()).lastIndexOf(true);
  if (last < 0) return undefined;
  const sum = (gains: Decimal[]) => gains.reduce((a, g) => a.plus(g), ZERO);
  return { lossEur: sum(counting.filter((g) => g.isNegative())).negated().toString(), gainEur: sum(counting.slice(0, last).filter((g) => !g.isNegative())).toString() };
}

/** The sales that reach `target` even at prices higher by `margin`, with what they bring at `pricesEur`; null if none do. */
function salesAtHigherPrice(held: readonly Queue[], target: Decimal, pricesEur: Record<AssetSymbol, string>, margin: Decimal, date: LocalDate, yearEnd: LocalDate): HarvestSale[] | null {
  const risen = Object.fromEntries(Object.entries(pricesEur).map(([asset, price]) => [asset, new Decimal(price).times(margin.plus(1)).toString()]));
  return (
    salesForTarget(lookThrough(held, risen, date, yearEnd).candidates, target, risen)?.map((sale) => {
      const price = new Decimal(pricesEur[sale.asset]!);
      const { lots } = held.find((q) => q.asset === sale.asset && q.wallet === sale.wallet)!;
      const loss = countingResult(lots.map((l) => harvestLot(l, price, date)), new Decimal(sale.amount)).negated();
      return { ...sale, proceedsEur: price.times(sale.amount).toString(), lossEur: loss.toString() };
    }) ?? null
  );
}

/** What counts of selling the first `amount` units of a queue. */
function countingResult(lots: readonly HarvestLot[], amount: Decimal): Decimal {
  let rest = amount;
  let result = ZERO;
  for (const sale of sales(lots)) {
    if (!rest.greaterThan(0)) break;
    const units = sale.reduce((sum, l) => sum.plus(l.amount), ZERO);
    const take = min(rest, units);
    result = result.plus((countingGain(sale) ?? ZERO).times(take).dividedBy(units));
    rest = rest.minus(take);
  }
  return result;
}

/**
 * Sales whose loss reaches `target`, with the smallest proceeds: one queue
 * alone if one suffices (the cheapest of those), otherwise the largest losses
 * first, the last one only as far as needed; null if all of them do not reach it.
 */
function salesForTarget(candidates: HarvestCandidate[], target: Decimal, prices: Record<AssetSymbol, string>): HarvestSale[] | null {
  if (candidates.reduce((sum, c) => sum.minus(c.taxableResultEur), ZERO).lessThan(target)) return null;
  const single = candidates
    .filter((c) => new Decimal(c.taxableResultEur).negated().greaterThanOrEqualTo(target))
    .map((c) => partialSale(c, target, new Decimal(prices[c.asset]!)))
    .sort((a, b) => new Decimal(a.proceedsEur).comparedTo(b.proceedsEur));
  if (single.length > 0) return [single[0]!];
  const sales: HarvestSale[] = [];
  let rest = target;
  for (const c of candidates) {
    const loss = new Decimal(c.taxableResultEur).negated();
    if (loss.greaterThanOrEqualTo(rest)) {
      sales.push(partialSale(c, rest, new Decimal(prices[c.asset]!)));
      break;
    }
    sales.push({ asset: c.asset, wallet: c.wallet, amount: c.amount, proceedsEur: c.proceedsEur, lossEur: loss.toString() });
    rest = rest.minus(loss);
  }
  return sales;
}

/** The smallest amount (to 8 decimals) of the candidate's queue, oldest first, whose counting loss reaches `target`. */
function partialSale(c: HarvestCandidate, target: Decimal, price: Decimal): HarvestSale {
  let amount = ZERO;
  let running = ZERO;
  const sold: HarvestLot[] = [];
  for (const sale of sales(c.lots)) {
    sold.push(...sale);
    const lotAmount = sale.reduce((sum, l) => sum.plus(l.amount), ZERO);
    const gain = countingGain(sale);
    if (gain?.isNegative() && running.plus(gain).lessThanOrEqualTo(target.negated())) {
      // Within the lot (or the deposit) the loss grows in proportion to the amount: running + a × (gain / amount) ≤ −target.
      const perUnit = gain.dividedBy(lotAmount);
      const take = Decimal.min(target.negated().minus(running).dividedBy(perUnit).toDecimalPlaces(8, Decimal.ROUND_UP), lotAmount);
      amount = amount.plus(take);
      running = running.plus(take.times(perUnit));
      break;
    }
    amount = amount.plus(lotAmount);
    if (gain) running = running.plus(gain);
  }
  // nothing has to come back for coins that are all free
  const wallet = c.wallet !== null && sold.every((l) => l.wallet === homeWallet(c.wallet!)) ? homeWallet(c.wallet) : c.wallet;
  return { asset: c.asset, wallet, amount: amount.toString(), proceedsEur: amount.times(price).toString(), lossEur: running.negated().toString() };
}
