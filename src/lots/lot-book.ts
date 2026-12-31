import { Decimal, ZERO, berlinDateOf, min, pushTo, type AssetSymbol, type LocalDate, type WalletId } from '../model/index.js';
import { divideEuros, euroPart } from '../model/euros.js';
import type { CostBasisScope, Lot, LotHistory, LotOrder, LotOrigin } from '../types.js';

/** A hard fork that took part of these coins' cost to the new coin (kept when the coins move on). */
export interface CostSplit {
  /** The new coin. */
  asset: AssetSymbol;
  date: LocalDate;
  /** Share of the cost that went to it (0 … 1). */
  share: Decimal;
}

/** Cost that left a lot while its coins stayed (recorded on the lot, see {@link LotBook.moveCost}). */
export interface InternalCostMove {
  timestamp: number;
  txId: string;
  to: AssetSymbol;
  cost: Decimal;
  /** Number of outflows before it. */
  after: number;
}

/**
 * Jurisdiction-agnostic lot accounting.
 *
 * Holds FIFO queues of acquisition lots, keyed by (scope, asset) where scope is
 * the wallet (per-wallet cost basis) or "*" (universal pool). It knows nothing
 * about taxes: it only answers "which units leave, at what cost, acquired when".
 *
 * It also keeps every lot's life (see {@link LotHistory}): when it came into its
 * wallet, which transaction took how much of it, and where a moved part went.
 * The engine names the transaction being processed with {@link LotBook.setContext}.
 */

/**
 * What a receipt token (aETH, cUSDC, WETH, an LP token) stands for: `tokens` of it were given for
 * `coins` units of `asset`. `inner`: that asset was itself a receipt (an LP token in a vault).
 */
export interface Wrapped {
  asset: AssetSymbol;
  coins: Decimal;
  tokens: Decimal;
  /** A share of a liquidity pool: what comes back may be another mix of coins than what went in. */
  pool: boolean;
  /** When these coins went in. */
  at: number;
  inner?: Wrapped;
}

/** When the coins a share of a pool stands for went in, also of a share that lies in another token; undefined: no share of a pool. */
function pooledAt(wraps: Wrapped | undefined): number | undefined {
  for (let w = wraps; w; w = w.inner) if (w.pool) return w.at;
  return undefined;
}

const remainingOf = (lots: readonly InternalLot[]): Decimal => lots.reduce((sum, l) => sum.plus(l.remaining), ZERO);

/** Remainders of shares of an amount (no asset has more than 18 decimals). */
const EPSILON = new Decimal('1e-18');

/** The transaction a lot change belongs to. */
export interface LotContext {
  txId: string;
  timestamp: number;
}

/** A piece taken out of a lot (recorded on the lot). */
export interface InternalOutflow {
  timestamp: number;
  txId: string;
  amount: Decimal;
  /** Id of the lot the piece lives on as: in another wallet (a move) or as another asset (a conversion). */
  movedTo?: string;
}

export interface InternalLot {
  id: string;
  asset: AssetSymbol;
  wallet: WalletId;
  acquiredIn: WalletId;
  acquiredAt: number;
  acquiredDate: LocalDate;
  originalAmount: Decimal;
  remaining: Decimal;
  remainingCost: Decimal;
  origin: LotOrigin;
  originTxId: string;
  /** Monotonic sequence for stable ordering of lots of one transaction. */
  seq: number;
  /** Amount and cost when the lot came into its wallet. */
  amount: Decimal;
  cost: Decimal;
  /** Fees in `cost`. */
  fees: Decimal;
  /** When and by which transaction it came into its wallet (acquisition or arrival of a transfer). */
  since: number;
  sinceTxId: string;
  /** The lot it was split off from when moved here or converted into this asset. */
  movedFrom?: string;
  /** The coins this receipt token was given for (the lot keeps their date and cost). */
  wraps?: Wrapped;
  /** Every piece taken out, in order (shared by the copies handed out in slices). */
  outflows: InternalOutflow[];
  /** Cost that went to forked coins, in order (shared like `outflows`). */
  costMoves: InternalCostMove[];
  /** Hard forks these coins went through that took part of their cost, here or in a wallet before. */
  splits?: readonly CostSplit[];
}

/** A piece of a lot taken out of a pool. */
export interface LotSlice {
  lot: InternalLot;
  amount: Decimal;
  cost: Decimal;
  /** The record of this piece on the lot. */
  outflow: InternalOutflow;
}

export interface ConsumeResult {
  slices: LotSlice[];
  /** Units requested but not covered by any lot (missing purchase history). */
  shortfall: Decimal;
  /** Units taken although by their record they arrive only later ({@link LotBook.consume}): how many, and how many milliseconds later. */
  ahead?: { amount: Decimal; by: number };
}

export interface NewLot {
  asset: AssetSymbol;
  wallet: WalletId;
  acquiredAt: number;
  acquiredDate?: LocalDate;
  amount: Decimal;
  cost: Decimal;
  /** Fees in `cost` (default: none). */
  fees?: Decimal | undefined;
  origin: LotOrigin;
  originTxId: string;
  /** Keep the original wallet when a lot is re-created after a move. */
  acquiredIn?: WalletId;
  /** Arrival of a moved part (default: the current context). */
  arrival?: LotContext;
  movedFrom?: string;
  wraps?: Wrapped | undefined;
  splits?: readonly CostSplit[] | undefined;
}

/** Which lots to take; without it the oldest first. */
export interface LotSelection {
  /** Take only these lots. */
  only?: (lot: InternalLot) => boolean;
  /** Lower ranks first; the oldest first within a rank. */
  rank?: (lot: InternalLot) => number;
}

export class LotBook {
  private readonly pools = new Map<string, InternalLot[]>();
  /** Every lot ever created, in creation order. */
  private readonly all: InternalLot[] = [];
  /** Assets that are shares of a pool, or tokens for such shares. */
  private readonly shares = new Set<AssetSymbol>();
  /** When the last of the coins on their way into a queue arrives; only queues that had some. */
  private readonly expected = new Map<string, number>();
  private seq = 0;
  private context: LotContext | undefined;

  /**
   * @param order anything but the oldest first only to see how somebody else calculated (compare/).
   * @param place where a transaction stands in the data: of coins that came at one moment those listed first leave first,
   * in whatever order the moment was calculated (prepare/moments.ts).
   */
  constructor(
    private readonly scope: CostBasisScope,
    private readonly order: LotOrder = 'fifo',
    private readonly place: (txId: string) => number = () => 0,
  ) {}

  /** The transaction being processed: lot changes from now on are recorded with it. */
  setContext(context: LotContext): void {
    this.context = context;
  }

  /** The queue the coins of a wallet are in: its own, or one for all wallets. */
  key(wallet: WalletId, asset: AssetSymbol): string {
    return `${this.scope === 'per-wallet' ? wallet : '*'}\u0000${asset}`;
  }

  private pool(wallet: WalletId, asset: AssetSymbol): InternalLot[] {
    const k = this.key(wallet, asset);
    let p = this.pools.get(k);
    if (!p) {
      p = [];
      this.pools.set(k, p);
    }
    return p;
  }

  /** The oldest acquisition first; of one moment, what stands first in the data. */
  private readonly byAge = (a: InternalLot, b: InternalLot): number =>
    a.acquiredAt - b.acquiredAt || this.place(a.originTxId) - this.place(b.originTxId) || a.seq - b.seq;

  /** Insert keeping FIFO order. */
  private insert(pool: InternalLot[], lot: InternalLot): void {
    let i = pool.length;
    while (i > 0 && this.byAge(pool[i - 1]!, lot) > 0) i--;
    pool.splice(i, 0, lot);
  }

  add(input: NewLot): InternalLot {
    const seq = ++this.seq;
    const at = input.arrival ?? this.context;
    const lot: InternalLot = {
      id: `L${seq}`,
      asset: input.asset,
      wallet: input.wallet,
      acquiredIn: input.acquiredIn ?? input.wallet,
      acquiredAt: input.acquiredAt,
      acquiredDate: input.acquiredDate ?? berlinDateOf(input.acquiredAt),
      originalAmount: input.amount,
      remaining: input.amount,
      remainingCost: input.cost,
      origin: input.origin,
      originTxId: input.originTxId,
      seq,
      amount: input.amount,
      cost: input.cost,
      fees: input.fees ?? ZERO,
      since: at?.timestamp ?? input.acquiredAt,
      sinceTxId: at?.txId ?? input.originTxId,
      ...(input.movedFrom ? { movedFrom: input.movedFrom } : {}),
      ...(input.wraps ? { wraps: input.wraps } : {}),
      ...(input.splits ? { splits: input.splits } : {}),
      outflows: [],
      costMoves: [],
    };
    if (pooledAt(input.wraps) !== undefined) this.shares.add(input.asset);
    this.insert(this.pool(input.wallet, input.asset), lot);
    if (this.context && lot.since > this.context.timestamp) {
      const key = this.key(input.wallet, input.asset);
      this.expected.set(key, Math.max(lot.since, this.expected.get(key) ?? 0));
    }
    this.all.push(lot);
    return lot;
  }

  /**
   * Take `amount` units out of the pool: oldest first, unless `selection` says otherwise. Coins of a transfer that are still on
   * their way are not in the wallet: they come last, for what it lacks otherwise. Shares of a liquidity pool leave by deposit, see
   * {@link consumeShares}.
   */
  consume(wallet: WalletId, asset: AssetSymbol, amount: Decimal, selection: LotSelection = {}): ConsumeResult {
    const pool = this.pool(wallet, asset);
    if (this.order === 'average') this.levelCost(pool);
    const now = this.context?.timestamp;
    const key = this.key(wallet, asset);
    const expected = this.expected.get(key);
    if (expected === undefined || now === undefined) return this.takeOut(pool, asset, amount, selection);
    if (expected <= now) {
      this.expected.delete(key);
      return this.takeOut(pool, asset, amount, selection);
    }
    const { only = () => true } = selection;
    const here = this.takeOut(pool, asset, amount, { ...selection, only: (l) => l.since <= now && only(l) });
    if (!here.shortfall.greaterThan(0)) return here;
    const { slices, shortfall } = this.takeOut(pool, asset, here.shortfall, selection);
    const ahead = slices.length > 0 ? { ahead: { amount: here.shortfall.minus(shortfall), by: Math.max(...slices.map((s) => s.lot.since)) - now } } : {};
    return { slices: [...here.slices, ...slices], shortfall, ...ahead };
  }

  private takeOut(pool: InternalLot[], asset: AssetSymbol, amount: Decimal, selection: LotSelection): ConsumeResult {
    if (this.shares.has(asset) && !selection.rank) return this.consumeShares(pool, amount, selection.only);
    const slices: LotSlice[] = [];
    let open = amount;
    for (const lot of this.queue(pool, selection)) {
      if (!open.greaterThan(0)) break;
      const take = min(open, lot.remaining);
      slices.push(this.takeFrom(pool, lot, take));
      open = open.minus(take);
    }
    return { slices, shortfall: open };
  }

  /** Whether an asset is a share of a liquidity pool, or a token for such a share. */
  isPoolShare(asset: AssetSymbol): boolean {
    return this.shares.has(asset);
  }

  /**
   * The tokens a pool gave for one deposit are lots of every coin that went in, but no token stands for one of them alone:
   * whatever part leaves (moved, sold, given back) takes the same part of each purchase in it. The oldest deposit goes first;
   * tokens that were bought or earned are a deposit of their own, of the day they came.
   */
  private consumeShares(pool: InternalLot[], amount: Decimal, only: LotSelection['only']): ConsumeResult {
    const deposits = new Map<number, Map<string, InternalLot[]>>();
    for (const lot of only ? pool.filter(only) : pool) {
      const at = pooledAt(lot.wraps) ?? lot.acquiredAt;
      const purchases = deposits.get(at) ?? new Map<string, InternalLot[]>();
      deposits.set(at, purchases);
      // the pieces of one purchase at one price are all the same: taken one after the other, they do not fall into ever smaller ones
      const price = lot.remainingCost.dividedBy(lot.remaining).toSignificantDigits(8);
      pushTo(purchases, [lot.wraps?.asset, lot.acquiredAt, lot.originTxId, lot.origin, price].join('\u0000'), lot);
    }
    const slices: LotSlice[] = [];
    let open = amount;
    for (const [, deposit] of [...deposits].sort(([a], [b]) => (this.order === 'lifo' ? b - a : a - b))) {
      if (!open.greaterThan(0)) break;
      const purchases = [...deposit.values()].map((lots) => ({ lots, held: remainingOf(lots) }));
      const there = purchases.reduce((sum, p) => sum.plus(p.held), ZERO);
      const take = min(open, there);
      const parts = purchases.map((p) => (take.equals(there) ? p.held : p.held.times(take).dividedBy(there).toDecimalPlaces(18, Decimal.ROUND_DOWN)));
      let rest = parts.reduce((left, part) => left.minus(part), take); // of the rounding
      purchases.forEach(({ lots, held }, i) => {
        const more = min(rest, held.minus(parts[i]!));
        rest = rest.minus(more);
        let part = parts[i]!.plus(more);
        for (const lot of lots) {
          if (!part.greaterThan(0)) break;
          const piece = min(part, lot.remaining);
          slices.push(this.takeFrom(pool, lot, piece));
          part = part.minus(piece);
        }
      });
      open = open.minus(take);
    }
    return { slices, shortfall: open.greaterThan(EPSILON) ? open : ZERO };
  }

  /** Takes a part out of one lot and records it there. */
  private takeFrom(pool: InternalLot[], lot: InternalLot, take: Decimal): LotSlice {
    const cost = euroPart(lot.remainingCost, take, lot.remaining);
    const outflow: InternalOutflow = { timestamp: this.context?.timestamp ?? lot.since, txId: this.context?.txId ?? '', amount: take };
    lot.outflows.push(outflow);
    const slice = { lot: { ...lot }, amount: take, cost, outflow };
    lot.remaining = lot.remaining.minus(take);
    lot.remainingCost = lot.remainingCost.minus(cost);
    if (lot.remaining.isZero()) pool.splice(pool.indexOf(lot), 1);
    return slice;
  }

  /** The lots of a pool in the order they are taken (a copy: taking lots changes the pool). */
  private *queue(pool: InternalLot[], { only, rank }: LotSelection): Generator<InternalLot> {
    if (!only && !rank) {
      // the usual case: always the head of the queue, without copying it
      while (pool.length > 0) yield this.order === 'lifo' ? pool[pool.length - 1]! : pool[0]!;
      return;
    }
    const lots = only ? pool.filter(only) : [...pool];
    if (rank) lots.sort((a, b) => rank(a) - rank(b)); // stable: the oldest first within a rank
    yield* lots;
  }

  /** Every unit of the pool costs the same from now on (average cost); the dates stay. */
  private levelCost(pool: InternalLot[]): void {
    if (pool.length < 2) return;
    let [amount, cost] = [ZERO, ZERO];
    for (const lot of pool) {
      amount = amount.plus(lot.remaining);
      cost = cost.plus(lot.remainingCost);
    }
    if (amount.isZero()) return;
    const each = cost.dividedBy(amount);
    for (const lot of pool) lot.remainingCost = each.times(lot.remaining);
  }

  /** A cost of receiving these coins (a network fee): spread over them by amount. */
  addCost(lots: readonly InternalLot[], cost: Decimal): void {
    const held = lots.filter((l) => l.remaining.greaterThan(0));
    const shares = divideEuros(cost, held.map((l) => l.remaining));
    for (const [i, lot] of held.entries()) {
      const share = shares[i]!;
      lot.cost = lot.cost.plus(share);
      lot.fees = lot.fees.plus(share);
      lot.remainingCost = lot.remainingCost.plus(share);
    }
  }

  /**
   * Part of the cost of what is left of a lot goes to other coins (those of a hard fork): the coins stay with their
   * date, and from now on they cost less. Recorded with the current context.
   */
  moveCost(lot: InternalLot, cost: Decimal, to: AssetSymbol): void {
    if (cost.isZero()) return;
    const { timestamp, txId } = this.context ?? { timestamp: lot.since, txId: '' };
    const share = cost.dividedBy(lot.remainingCost);
    lot.costMoves.push({ timestamp, txId, to, cost, after: lot.outflows.length });
    lot.splits = [...(lot.splits ?? []), { asset: to, date: berlinDateOf(timestamp), share }];
    lot.remainingCost = lot.remainingCost.minus(cost);
  }

  /**
   * Units that arrived beyond what was booked out because two records round the amount differently: they join `lot`
   * with its purchase date, at no cost. Only a lot that has given up nothing yet (one that has just arrived), so that the
   * cost of its pieces and its history stay as they were.
   */
  grow(lot: InternalLot, amount: Decimal): void {
    lot.amount = lot.amount.plus(amount);
    lot.originalAmount = lot.originalAmount.plus(amount);
    lot.remaining = lot.remaining.plus(amount);
  }

  /** Every open lot of any asset and wallet that fits, oldest first. */
  find(fits: (lot: InternalLot) => boolean): InternalLot[] {
    return [...this.pools.values()].flatMap((pool) => pool.filter(fits)).sort(this.byAge);
  }

  /**
   * Move units between wallets keeping acquisition date and cost. In the
   * universal pool there is nothing to move — location does not matter (lots
   * stay where they were acquired, also in their history).
   */
  move(from: WalletId, to: WalletId, asset: AssetSymbol, amount: Decimal): ConsumeResult {
    if (this.scope === 'universal') {
      const available = this.balance(from, asset);
      return { slices: [], shortfall: amount.greaterThan(available) ? amount.minus(available) : ZERO };
    }
    const result = this.consume(from, asset, amount);
    for (const s of result.slices) this.rebook(s, { asset, wallet: to, amount: s.amount, wraps: s.lot.wraps });
    return result;
  }

  /**
   * A piece taken out lives on as a new lot — in another wallet or as another asset — with its
   * purchase date, cost (or the `cost` given) and origin.
   */
  rebook(s: LotSlice, to: Pick<NewLot, 'asset' | 'wallet' | 'amount' | 'wraps' | 'arrival'> & { cost?: Decimal }): InternalLot {
    const lot = this.add({
      ...to,
      cost: to.cost ?? s.cost,
      acquiredIn: s.lot.acquiredIn,
      acquiredAt: s.lot.acquiredAt,
      acquiredDate: s.lot.acquiredDate,
      origin: s.lot.origin,
      originTxId: s.lot.originTxId,
      movedFrom: s.lot.id,
      splits: s.lot.splits,
    });
    s.outflow.movedTo = lot.id;
    return lot;
  }

  /** Divides a piece by `shares` (they add up to 1), so that each part can go its own way. */
  split(s: LotSlice, shares: Decimal[]): LotSlice[] {
    let left = { amount: s.amount, cost: s.cost };
    const parts = shares.map((share, i) => {
      const part = i === shares.length - 1 ? left : { amount: s.amount.times(share), cost: s.cost.times(share) };
      left = { amount: left.amount.minus(part.amount), cost: left.cost.minus(part.cost) };
      return { lot: s.lot, ...part, outflow: { ...s.outflow, amount: part.amount } };
    });
    s.lot.outflows.splice(s.lot.outflows.indexOf(s.outflow), 1, ...parts.map((p) => p.outflow));
    return parts;
  }

  balance(wallet: WalletId, asset: AssetSymbol): Decimal {
    return this.pool(wallet, asset).reduce((acc, l) => acc.plus(l.remaining), ZERO);
  }

  /** How much of `amount` is not in the wallet; counts no further than needed. */
  missing(wallet: WalletId, asset: AssetSymbol, amount: Decimal): Decimal {
    let open = amount;
    for (const lot of this.pools.get(this.key(wallet, asset)) ?? []) {
      if (!open.greaterThan(lot.remaining)) return ZERO;
      open = open.minus(lot.remaining);
    }
    return open;
  }

  /** Lots of `asset` currently in `wallet`, oldest first (live objects — do not mutate outside the book). */
  lotsOf(wallet: WalletId, asset: AssetSymbol): readonly InternalLot[] {
    return this.pool(wallet, asset);
  }

  snapshot(taxFreeFrom: (lot: InternalLot) => LocalDate | null): Lot[] {
    const out: Lot[] = [];
    for (const pool of this.pools.values()) {
      for (const l of pool) {
        if (l.remaining.isZero()) continue;
        out.push({
          id: l.id,
          asset: l.asset,
          wallet: l.wallet,
          acquiredIn: l.acquiredIn,
          acquiredAt: l.acquiredAt,
          acquiredDate: l.acquiredDate,
          originalAmount: l.originalAmount.toString(),
          remainingAmount: l.remaining.toString(),
          remainingCostEur: l.remainingCost.toString(),
          origin: l.origin,
          originTxId: l.originTxId,
          taxFreeFrom: taxFreeFrom(l),
          ...(this.shares.has(l.asset) ? { pooledAt: pooledAt(l.wraps) ?? l.acquiredAt } : {}),
        });
      }
    }
    return out.sort((a, b) => a.acquiredAt - b.acquiredAt);
  }

  /** Every lot ever created (also the closed ones), in creation order. */
  history(taxFreeFrom: (lot: InternalLot) => LocalDate | null): LotHistory[] {
    return this.all.map((l) => ({
      id: l.id,
      asset: l.asset,
      wallet: l.wallet,
      acquiredIn: l.acquiredIn,
      acquiredAt: l.acquiredAt,
      acquiredDate: l.acquiredDate,
      origin: l.origin,
      originTxId: l.originTxId,
      amount: l.amount.toString(),
      costEur: l.cost.toString(),
      ...(l.fees.isZero() ? {} : { feesEur: l.fees.toString() }),
      since: l.since,
      sinceTxId: l.sinceTxId,
      ...(l.movedFrom ? { movedFrom: l.movedFrom } : {}),
      outflows: l.outflows.map((o) => ({ timestamp: o.timestamp, txId: o.txId, amount: o.amount.toString(), ...(o.movedTo ? { movedTo: o.movedTo } : {}) })),
      ...(l.costMoves.length > 0 ? { costMoved: l.costMoves.map((c) => ({ timestamp: c.timestamp, txId: c.txId, to: c.to, costEur: c.cost.toString(), after: c.after })) } : {}),
      remainingAmount: l.remaining.toString(),
      taxFreeFrom: taxFreeFrom(l),
    }));
  }
}
