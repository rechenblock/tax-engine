import { Decimal, ZERO, homeWallet, isFiat, type AssetSymbol, type LocalDate, type WalletId } from '../model/index.js';
import type { HarvestLot, Lot } from '../types.js';

/** What a sale would take, and in which order: the FIFO queues of the coins still held, for the planner. */

export interface Queue {
  asset: AssetSymbol;
  /** null with a pooled cost basis: one queue for all wallets. */
  wallet: WalletId | null;
  /** Oldest first, as the lot book consumes them. */
  lots: Lot[];
}

/**
 * Open crypto lots per FIFO queue: per wallet and asset, or per asset with a pooled cost basis. Borrowed coins stand in it as well: a sale
 * takes them in their turn, and what it brings is open until they are given back. A place where a protocol
 * holds coins has the queue its wallet will have once they are back; the wallets come before their places.
 */
export function queues(openLots: Lot[], pooled: boolean): Queue[] {
  const out = new Map<string, Queue>();
  // openLots is sorted by acquisition time and stable within a pool, so each queue keeps the pool's order.
  for (const lot of openLots) {
    if (isFiat(lot.asset) || new Decimal(lot.remainingAmount).lessThanOrEqualTo(0)) continue;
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
export function sales(lots: readonly HarvestLot[]): HarvestLot[][] {
  const out: HarvestLot[][] = [];
  for (const lot of lots) {
    const last = out.at(-1);
    if (last && lot.pooledAt !== undefined && last[0]!.pooledAt === lot.pooledAt) last.push(lot);
    else out.push([lot]);
  }
  return out;
}

/** The part of the gain that counts for private sales; undefined if none of it does. */
export function countingGain(lots: readonly HarvestLot[]): Decimal | undefined {
  const counting = lots.filter((l) => l.status === 'taxable');
  return counting.length === 0 ? undefined : counting.reduce((sum, l) => sum.plus(l.gainEur), ZERO);
}

export function harvestLot(lot: Lot, price: Decimal, date: LocalDate): HarvestLot {
  const amount = new Decimal(lot.remainingAmount);
  const value = amount.times(price);
  const borrowed = lot.origin === 'loan';
  const cost = borrowed ? value : lot.remainingCostEur;
  const status: HarvestLot['status'] = borrowed ? 'borrowed' : lot.taxFreeFrom === null ? 'capital' : lot.taxFreeFrom <= date ? 'tax-free' : 'taxable';
  return {
    lotId: lot.id,
    wallet: lot.wallet,
    acquiredDate: lot.acquiredDate,
    amount: amount.toString(),
    costEur: cost.toString(),
    valueEur: value.toString(),
    gainEur: value.minus(cost).toString(),
    status,
    taxFreeFrom: lot.taxFreeFrom,
    ...(lot.pooledAt === undefined ? {} : { pooledAt: lot.pooledAt }),
  };
}
