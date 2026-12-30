import { Decimal, ZERO, addDays, berlinDateOf, formatLocalDate, homeWallet, isFiat, yearOf, type AssetSymbol, type LocalDate, type WalletId } from '../model/index.js';
import { byText } from '../model/order.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import type { EngineResult, HarvestCandidate, HarvestLot, HarvestSale, Lot, LossBehindGain, LossHarvestInput, LossHarvestPlan } from '../types.js';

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
 * the jurisdiction) — and suggests selling up to the point where that loss is
 * largest. Shares of a liquidity pool are sold by deposit: its lots go together, in
 * equal parts. Coins in staking or another protocol are sold by their wallet once they are back, so its own coins stand in
 * the same queue; a wallet is suggested once, with or without them. What the loss means for the year (exemption limit, carry-back) is the
 * jurisdiction's part (`PlanningRules.lossTarget`, `explainHarvest`).
 */

export function planLossHarvest(result: EngineResult, input: LossHarvestInput): LossHarvestPlan {
  const date = berlinDateOf(input.timestamp);
  const year = yearOf(date);
  const yearEnd = formatLocalDate(year, 12, 31);
  const planning = jurisdictionFor(result.settings).planning;
  const report = result.years.find((y) => y.year === year);
  const headroom = planning.headroom(year, result);

  const pooled = result.settings.costBasisScope === 'universal';
  const unpriced = new Set<AssetSymbol>();
  let hasCapitalLots = false;
  const best = new Map<string, HarvestCandidate>();
  const behind = new Map<string, LossBehindGain>();
  for (const { asset, wallet, lots } of queues(result.openLots, pooled)) {
    const price = input.pricesEur[asset];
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
  const candidates = [...best.values()];
  candidates.sort((a, b) => new Decimal(a.taxableResultEur).comparedTo(b.taxableResultEur) || byText(a.asset, b.asset));

  const availableLoss = candidates.reduce((sum, c) => sum.minus(c.taxableResultEur), ZERO);
  const target = planning.lossTarget(headroom);
  const targetSales = target && availableLoss.greaterThanOrEqualTo(target) ? salesForTarget(candidates, target, input.pricesEur) : null;
  const taxableAfter = planning.taxableAfterLoss(headroom, availableLoss);
  const behindGains = [...behind].filter(([key]) => !best.has(key)).map(([, b]) => b).sort((a, b) => new Decimal(b.lossEur).comparedTo(a.lossEur) || byText(a.asset, b.asset));
  const targetLoss = targetSales ? targetSales.reduce((sum, s) => sum.plus(s.lossEur), ZERO) : null;

  return {
    year,
    date,
    headroom,
    candidates,
    availableLossEur: availableLoss.toString(),
    targetLossEur: target?.toString() ?? null,
    targetSales,
    taxableAfterEur: taxableAfter.toString(),
    behindGains,
    unpriced: [...unpriced].sort(),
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
      sellsTaxFree: candidates.some((c) => new Decimal(c.taxFreeAmount).greaterThan(0)),
      unpriced: [...unpriced].sort(),
      hasCapitalLots,
      pooled,
    }),
  };
}

interface Queue {
  asset: AssetSymbol;
  /** null with a pooled cost basis: one queue for all wallets. */
  wallet: WalletId | null;
  /** Oldest first, as the lot book consumes them. */
  lots: Lot[];
}

/**
 * Open crypto lots per FIFO queue: per wallet and asset, or per asset with a pooled cost basis. A place where a protocol
 * holds coins has the queue its wallet will have once they are back; the wallets come before their places.
 */
function queues(openLots: Lot[], pooled: boolean): Queue[] {
  const out = new Map<string, Queue>();
  // openLots is sorted by acquisition time and stable within a pool, so each queue keeps the pool's order.
  for (const lot of openLots) {
    // borrowed coins are not the user's: selling them realises nothing until they are replaced
    if (isFiat(lot.asset) || lot.origin === 'loan' || new Decimal(lot.remainingAmount).lessThanOrEqualTo(0)) continue;
    const key = pooled ? lot.asset : `${lot.wallet}\u0000${lot.asset}`;
    const queue = out.get(key) ?? { asset: lot.asset, wallet: pooled ? null : lot.wallet, lots: [] };
    queue.lots.push(lot);
    out.set(key, queue);
  }
  const places = [...out.values()].filter((q) => q.wallet !== null && homeWallet(q.wallet) !== q.wallet);
  for (const place of places) {
    const free = out.get(`${homeWallet(place.wallet!)}\u0000${place.asset}`);
    if (free) place.lots = [...free.lots, ...place.lots].sort((a, b) => a.acquiredAt - b.acquiredAt);
  }
  for (const queue of out.values()) if (queue.lots.some((l) => l.pooledAt !== undefined)) queue.lots.sort((a, b) => (a.pooledAt ?? a.acquiredAt) - (b.pooledAt ?? b.acquiredAt));
  return [...out.values()].sort((a, b) => Number(places.includes(a)) - Number(places.includes(b)));
}

/** The lots of a queue as they are sold: one after the other, those of one deposit into a pool together. */
function sales(lots: readonly HarvestLot[]): HarvestLot[][] {
  const out: HarvestLot[][] = [];
  for (const lot of lots) {
    const last = out.at(-1);
    if (last && lot.pooledAt !== undefined && last[0]!.pooledAt === lot.pooledAt) last.push(lot);
    else out.push([lot]);
  }
  return out;
}

/** The part of the gain that counts for private sales; undefined if none of it does. */
function countingGain(lots: readonly HarvestLot[]): Decimal | undefined {
  const counting = lots.filter((l) => l.status === 'taxable');
  return counting.length === 0 ? undefined : counting.reduce((sum, l) => sum.plus(l.gainEur), ZERO);
}

function harvestLot(lot: Lot, price: Decimal, date: LocalDate): HarvestLot {
  const amount = new Decimal(lot.remainingAmount);
  const value = amount.times(price);
  const status: HarvestLot['status'] = lot.taxFreeFrom === null ? 'capital' : lot.taxFreeFrom <= date ? 'tax-free' : 'taxable';
  return {
    lotId: lot.id,
    wallet: lot.wallet,
    acquiredDate: lot.acquiredDate,
    amount: amount.toString(),
    costEur: lot.remainingCostEur,
    valueEur: value.toString(),
    gainEur: value.minus(lot.remainingCostEur).toString(),
    status,
    taxFreeFrom: lot.taxFreeFrom,
    ...(lot.pooledAt === undefined ? {} : { pooledAt: lot.pooledAt }),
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

/**
 * Sales whose loss reaches `target`, with the smallest proceeds: one queue
 * alone if one suffices (the cheapest of those), otherwise the largest losses
 * first, the last one only as far as needed.
 */
function salesForTarget(candidates: HarvestCandidate[], target: Decimal, prices: Record<AssetSymbol, string>): HarvestSale[] {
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
