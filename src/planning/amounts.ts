import { Decimal, ZERO, berlinDateOf, homeWallet, yearOf } from '../model/index.js';
import { byText } from '../model/order.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import type { EngineInput, EngineResult, HarvestLot, SaleAmounts, SaleAmountsInput, SaleSimulationInput } from '../types.js';
import { countingGain, harvestLot, queues, sales, type Queue } from './queues.js';
import { withSales } from './simulate.js';

/**
 * "How much of it can I sell without tax?" The sale takes the coins in the order `simulateSale` does: of the wallet chosen its oldest
 * first, otherwise wallet after wallet, the largest holding first, and coins in a protocol last. Along this order two amounts are looked
 * for: up to the first unit whose gain counts, and up to where the year's gain would reach its exemption limit. Both end before the first
 * borrowed coins: what their sale brings is known, and counts, only once they are given back.
 *
 * `others`: sales planned besides this one, taken as made.
 */
export function saleAmounts(input: EngineInput, asked: SaleAmountsInput, baseline: EngineResult, others: readonly SaleSimulationInput[] = []): SaleAmounts {
  const result = others.length === 0 ? baseline : withSales(input, others, baseline);
  const date = berlinDateOf(asked.timestamp);
  const planning = jurisdictionFor(result.settings).planning;
  const headroom = planning.headroom(yearOf(date), result);
  const pooled = result.settings.costBasisScope === 'universal';
  const margin = new Decimal(asked.priceMargin ?? 0);
  // gains grow with the price: what stays below the limit at the highest one does at every lower one
  const price = new Decimal(asked.priceEur).times(margin.plus(1));
  const held = queues(result.openLots, pooled).filter((q) => q.asset === asked.asset);
  const sold = (wallet: string | undefined) => inOrderOfSale(held, wallet).map((l) => harvestLot(l, price, date));
  const lots = sold(asked.wallet);

  const available = lots.reduce((sum, l) => sum.plus(l.amount), ZERO);
  const taxFree = beforeFirstTaxable(lots);
  const taxFreeIn = asked.wallet === undefined && !pooled ? mostTaxFree(held.map((q) => ({ wallet: q.wallet!, amount: beforeFirstTaxable(sold(q.wallet!)) })), taxFree) : null;
  const room = planning.gainRoom(headroom);
  const own = beforeBorrowed(lots);
  const belowLimit = room && upTo(room, own);
  const lent = amountOf(lots.filter((l) => l.status === 'borrowed'));
  // named where they are what ends one of the amounts
  const reached = lent.greaterThan(0) && [taxFree, belowLimit].some((amount) => amount?.equals(amountOf(own)));
  const of = (amount: Decimal) => ({ asset: asked.asset, amount: amount.toString() });
  return {
    availableAmount: available.toString(),
    taxFreeAmount: taxFree.toString(),
    taxFreeIn: taxFreeIn && { wallet: taxFreeIn.wallet, amount: taxFreeIn.amount.toString() },
    belowLimitAmount: belowLimit?.toString() ?? null,
    explanation: planning.explainAmounts({ date, headroom, available: of(available), taxFree: of(taxFree), taxFreeIn: taxFreeIn && { wallet: taxFreeIn.wallet, amount: of(taxFreeIn.amount) }, belowLimit: belowLimit && of(belowLimit), borrowed: reached ? { amount: of(lent), after: of(amountOf(own)) } : null, margin: margin.greaterThan(0) ? margin : null, pooled }),
  };
}

/** The lots of one coin as a sale takes them. */
function inOrderOfSale(held: Queue[], wallet: string | undefined): Queue['lots'] {
  if (held.length <= 1 && wallet === undefined) return held[0]?.lots ?? [];
  // a place's queue has the free coins of its wallet, too
  if (wallet !== undefined && held[0]?.wallet !== null) return held.find((q) => q.wallet === wallet)?.lots ?? [];
  if (held[0]?.wallet === null) return held[0].lots;
  const own = held.map((q) => ({ wallet: q.wallet!, lots: q.lots.filter((l) => l.wallet === q.wallet) }));
  const size = new Map(own.map((q) => [q.wallet, q.lots.reduce((sum, l) => sum.plus(l.remainingAmount), ZERO)]));
  const inProtocol = (w: string) => Number(homeWallet(w) !== w);
  return own.sort((a, b) => inProtocol(a.wallet) - inProtocol(b.wallet) || size.get(b.wallet)!.comparedTo(size.get(a.wallet)!) || byText(a.wallet, b.wallet)).flatMap((q) => q.lots);
}

const amountOf = (lots: readonly HarvestLot[]) => lots.reduce((sum, l) => sum.plus(l.amount), ZERO);

/** What a sale takes before it comes to borrowed coins; a deposit into a pool with some of them is sold as one. */
function beforeBorrowed(lots: readonly HarvestLot[]): HarvestLot[] {
  const all = sales(lots);
  const end = all.findIndex((sale) => sale.some((l) => l.status === 'borrowed'));
  return (end < 0 ? all : all.slice(0, end)).flat();
}

function beforeFirstTaxable(lots: readonly HarvestLot[]): Decimal {
  let amount = ZERO;
  for (const sale of sales(lots)) {
    if (sale.some((l) => l.status !== 'tax-free')) break;
    amount = amount.plus(amountOf(sale));
  }
  return amount;
}

/** The wallet with the most to sell before a gain counts, if that is more than `found`; of two alike the first by name. */
function mostTaxFree(wallets: { wallet: string; amount: Decimal }[], found: Decimal): { wallet: string; amount: Decimal } | null {
  const [most] = wallets.sort((a, b) => b.amount.comparedTo(a.amount) || byText(a.wallet, b.wallet));
  return most?.amount.greaterThan(found) ? most : null;
}

/** The largest amount whose counting gain is no more than `room`, to 8 decimals where it ends within a purchase. */
function upTo(room: Decimal, lots: readonly HarvestLot[]): Decimal {
  let sold = ZERO;
  let gain = ZERO;
  let most = ZERO;
  for (const sale of sales(lots)) {
    const units = amountOf(sale);
    const more = countingGain(sale) ?? ZERO;
    const after = gain.plus(more);
    if (after.lessThanOrEqualTo(room)) most = sold.plus(units);
    else if (gain.lessThanOrEqualTo(room)) most = sold.plus(units.times(room.minus(gain)).dividedBy(more).toDecimalPlaces(8, Decimal.ROUND_DOWN));
    sold = sold.plus(units);
    gain = after;
  }
  return most;
}
