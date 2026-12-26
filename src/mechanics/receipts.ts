import { Decimal, ZERO, type AssetAmount, type AssetSymbol, type Transaction, pushTo } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { InternalLot, LotSlice } from '../lots/lot-book.js';
import { isPriced } from '../valuation/valuate.js';
import { exchangeInPool, isDust, sumOf } from './pool-exchange.js';
import { amt, type EngineRun } from './run.js';

/** Remainders of shares of an amount (no asset has more than 18 decimals). */
const EPSILON = new Decimal('1e-18');

/**
 * Tokens that stand for coins given away for a while: receipts of lending protocols (aETH,
 * cUSDC), wrapped coins (WETH), collateral tokens, shares of a liquidity pool. The coins' lots
 * live on in the token — date and cost continue — and remember what one token stands for. When
 * the token goes back, that tells what should come back:
 *
 *   - as much as expected       → the lots live on in the coins,
 *   - more                      → the surplus is income,
 *   - less                      → the missing coins are gone without a deductible loss,
 *   - a pool: less of one coin
 *     and more of another       → the pool exchanged them (pool-exchange.ts).
 *
 * The rows of one exit (a pool gives two coins back: two rows, each with half of the pool tokens)
 * are settled together.
 */
export class Receipts {
  private readonly done = new Set<string>();
  /** The rows of a pool that leave it together, by {@link exitKey}. */
  private readonly exits: ReadonlyMap<string, Transaction[]>;
  private readonly poolTokens: ReadonlySet<AssetSymbol>;

  constructor(
    private readonly run: EngineRun,
    transactions: readonly Transaction[],
  ) {
    const rows = transactions.filter((t) => t.label === 'liquidity-pool' && t.outgoing && t.incoming);
    this.exits = groupRows(rows, Receipts.exitKey);
    this.poolTokens = poolTokensOf(rows, this.exits);
  }

  private static exitKey(tx: Transaction): string {
    return `${tx.wallet}\u0000${tx.timestamp}\u0000${tx.outgoing!.asset}`;
  }

  process(tx: Transaction, pool: boolean, regime: 'capital' | undefined): void {
    if (this.done.has(tx.id)) return;
    const { run } = this;
    const out = tx.outgoing!;
    const inn = tx.incoming!;
    if (out.asset === inn.asset) return;
    const returning = run.lots.lotsOf(tx.wallet, out.asset).some((l) => l.wraps && l.wraps.pool === pool && (pool || l.wraps.asset === inn.asset));
    if (returning) {
      const rows = pool ? (this.exits.get(Receipts.exitKey(tx)) ?? [tx]) : [tx];
      this.giveBack(rows, pool, regime);
      return;
    }
    // a token that goes back without a deposit in the data was bought, or the data begin later
    this.convert(tx, pool, this.isToken(out, inn, tx));
  }

  /**
   * Whether the thing given is the token and the other the coin it stands for. Taken the wrong way round, the coins would
   * later be measured by a rate that changes: wrapping them again would seem to lose or to earn some.
   */
  private isToken(given: AssetAmount, other: AssetAmount, tx: Transaction): boolean {
    if (this.poolTokens.has(given.asset) !== this.poolTokens.has(other.asset)) return this.poolTokens.has(given.asset);
    // a token carries the name of its coin: WETH, aUSDC, wstETH
    const [a, b] = [given.asset.toUpperCase(), other.asset.toUpperCase()];
    if (a.length !== b.length && (a.includes(b) || b.includes(a))) return a.length > b.length;
    // a thing without a price for a coin with one
    return !isPriced(this.run.market(given, tx.timestamp, tx.id)) && isPriced(this.run.market(other, tx.timestamp, tx.id));
  }

  /** Coins → token: the lots go on as token lots. */
  private convert(tx: Transaction, pool: boolean, unknownDeposit: boolean): void {
    const { run } = this;
    const out = tx.outgoing!;
    const inn = tx.incoming!;
    const coins = new Decimal(out.amount);
    const tokens = new Decimal(inn.amount);
    const { slices, steps } = run.removeNeutral(tx.wallet, out, tx.id, tx.timestamp);
    const taken = slices.map((s) => s.amount);
    const amounts = shareOut(sum(taken).times(tokens).dividedBy(coins), taken);
    slices.forEach((s, i) => {
      run.lots.rebook(s, {
        asset: inn.asset,
        wallet: tx.wallet,
        amount: amounts[i]!,
        wraps: unknownDeposit ? undefined : { asset: out.asset, coins, tokens, pool, ...(s.lot.wraps ? { inner: s.lot.wraps } : {}) },
      });
    });
    if (!pool) run.tokenRate(...(unknownDeposit ? ([out, inn] as const) : ([inn, out] as const)), tx.timestamp);
    this.record([tx], pool, out, slices, [
      step('fact', unknownDeposit ? 'receipt.returnedUnknown' : 'receipt.entered', { given: out, received: inn, wallet: tx.wallet, lots: slices.length }),
      ...steps,
    ]);
  }

  /** Token → coins. */
  private giveBack(rows: Transaction[], pool: boolean, regime: 'capital' | undefined): void {
    const { run } = this;
    const first = rows[0]!;
    const { wallet, timestamp } = first;
    for (const row of rows) this.done.add(row.id);
    const given = sumOf(rows.map((r) => r.outgoing!));
    const taken = rows.flatMap((row) => this.takeTokens(row, pool));
    run.lots.setContext({ txId: first.id, timestamp });

    const parts = this.expected(taken, run.lots.lotsOf(wallet, given.asset).filter((l) => l.wraps?.pool === pool), timestamp, first.id);
    const received = new Map<AssetSymbol, { amount: Decimal; row: Transaction }>();
    for (const row of rows) {
      const { asset, amount } = row.incoming!;
      const before = received.get(asset);
      received.set(asset, { amount: (before?.amount ?? ZERO).plus(amount), row: before?.row ?? row });
    }

    const coins = [...new Set([...parts.keys(), ...received.keys()])].map((asset) => {
      const list = parts.get(asset) ?? [];
      const due = sum(list.map((p) => p.units));
      const got = received.get(asset);
      const difference = (got?.amount ?? ZERO).minus(due).toDecimalPlaces(18);
      return { asset, list, due, got: got?.amount ?? ZERO, row: got?.row ?? first, difference: isDust(difference, due) ? ZERO : difference };
    });
    const missing = coins.filter((c) => c.difference.lessThan(0));
    const surplus = coins.filter((c) => c.difference.greaterThan(0));
    const exchanged = missing.length > 0 && surplus.length > 0;

    const steps: ExplanationStep[] = [step('fact', 'receipt.returned', { given, received: rows.map((r) => r.incoming!), wallet, lots: taken.length })];
    const exchangeLots = new Map<AssetSymbol, Set<string>>();
    for (const c of coins) {
      if (c.due.isZero()) continue;
      const gone = c.difference.lessThan(0) && !exchanged;
      // Gone coins take their cost with them; rounding changes only the number of units.
      const due = c.list.map((p) => p.units);
      const units = c.difference.isZero() || gone ? shareOut(c.got, due) : due;
      const ids = new Set<string>();
      c.list.forEach((p, i) => {
        if (units[i]!.isZero()) return;
        const lot = run.lots.rebook(p.slice, {
          asset: c.asset,
          wallet,
          amount: units[i]!,
          cost: gone ? p.slice.cost.times(units[i]!).dividedBy(p.units) : p.slice.cost,
          wraps: p.slice.lot.wraps?.inner,
          arrival: { txId: c.row.id, timestamp },
        });
        ids.add(lot.id);
      });
      exchangeLots.set(c.asset, ids);
      if (gone) steps.push(step('rule', 'receipt.lost', { amount: amt(c.asset, c.difference.abs()) }, pool ? run.m.liquidityPool : run.m.receiptToken));
    }
    this.record(rows, pool, given, taken, steps);
    if (!pool) run.tokenRate(given, first.incoming!, timestamp);

    if (exchanged) {
      exchangeInPool(run, {
        missing: missing.map((c) => ({ amount: amt(c.asset, c.difference.abs()), wallet, select: { only: (l) => exchangeLots.get(c.asset)!.has(l.id) } })),
        surplus: surplus.map((c) => ({ amount: amt(c.asset, c.difference), txId: c.row.id })),
        txId: first.id,
        timestamp,
        wallet,
        assumed: false,
      });
    } else {
      for (const c of surplus) {
        const amount = amt(c.asset, c.difference);
        run.earn({
          txId: c.row.id,
          timestamp,
          wallet,
          amount,
          category: 'defi',
          regime,
          fact: step('fact', 'receipt.surplus', { amount, token: given.asset }),
          rule: run.m.protocolIncome,
          valuation: run.value(amount, timestamp, c.row.id, [{ kind: 'income' }]),
        });
      }
    }
  }

  /** The token lots of one row: the oldest deposit first, from all coins of a deposit alike. */
  private takeTokens(row: Transaction, pool: boolean): LotSlice[] {
    const { run } = this;
    const token = row.outgoing!;
    run.lots.setContext({ txId: row.id, timestamp: row.timestamp });
    let open = new Decimal(token.amount);
    const slices: LotSlice[] = [];
    if (pool) {
      const deposits = new Map<number, InternalLot[]>();
      for (const l of run.lots.lotsOf(row.wallet, token.asset)) pushTo(deposits, l.since, l);
      for (const [, lots] of [...deposits].sort(([a], [b]) => a - b)) {
        if (!open.greaterThan(0)) break;
        const there = sum(lots.map((l) => l.remaining));
        const all = open.greaterThanOrEqualTo(there.minus(EPSILON));
        const take = all ? there : open;
        for (const { id, amount } of lots.map((l) => ({ id: l.id, amount: all ? l.remaining : l.remaining.times(take).dividedBy(there) }))) {
          slices.push(...run.lots.consume(row.wallet, token.asset, amount, { only: (l) => l.id === id }).slices);
        }
        open = open.minus(take);
      }
    } else {
      const taken = run.lots.consume(row.wallet, token.asset, open);
      slices.push(...taken.slices);
      open = taken.shortfall;
    }
    if (open.greaterThan(EPSILON)) slices.push(...run.removeNeutral(row.wallet, amt(token.asset, open), row.id, row.timestamp).slices);
    return slices;
  }

  /**
   * The coins each token lot stands for. Lots that do not know (a reward in tokens, bought tokens) stand for the same mix as
   * the others: those that go back with them or, where only such lots go back, those that stay (`others`).
   */
  private expected(taken: LotSlice[], others: readonly InternalLot[], timestamp: number, txId: string): Map<AssetSymbol, { slice: LotSlice; units: Decimal }[]> {
    const parts = new Map<AssetSymbol, { slice: LotSlice; units: Decimal }[]>();
    const add = (asset: AssetSymbol, slice: LotSlice, units: Decimal) => pushTo(parts, asset, { slice, units });
    const known = taken.filter((s) => s.lot.wraps);
    for (const s of known) add(s.lot.wraps!.asset, s, exact(s.amount.times(s.lot.wraps!.coins).dividedBy(s.lot.wraps!.tokens)));
    const plain = taken.filter((s) => !s.lot.wraps);
    if (plain.length === 0) return parts;

    const model = known.length > 0 ? known.map((s) => ({ amount: s.amount, wraps: s.lot.wraps! })) : others.flatMap((l) => (l.wraps ? [{ amount: l.remaining, wraps: l.wraps }] : []));
    if (model.length === 0) return parts;
    const tokens = sum(model.map((s) => s.amount));
    const units = new Map<AssetSymbol, Decimal>();
    for (const { amount, wraps } of model) units.set(wraps.asset, (units.get(wraps.asset) ?? ZERO).plus(amount.times(wraps.coins).dividedBy(wraps.tokens)));
    const mix = [...units].map(([asset, all]) => ({ asset, perToken: all.dividedBy(tokens) }));
    const worth = mix.map((x) => (mix.length === 1 ? new Decimal(1) : this.run.market(amt(x.asset, x.perToken), timestamp, txId).eur));
    const total = sum(worth);
    const shares = worth.map((w) => (worth.some((x) => x.isZero()) ? new Decimal(1).dividedBy(mix.length) : w.dividedBy(total)));
    for (const s of plain) {
      const split = mix.length === 1 ? [s] : this.run.lots.split(s, shares);
      mix.forEach((x, i) => add(x.asset, split[i]!, exact(s.amount.times(x.perToken))));
    }
    return parts;
  }

  private record(rows: Transaction[], pool: boolean, amount: AssetAmount, slices: LotSlice[], steps: ExplanationStep[]): void {
    const { run } = this;
    const tx = rows[0]!;
    run.neutralEvent({
      kind: pool ? 'liquidity-pool' : 'receipt-token',
      txIds: rows.map((r) => r.id),
      timestamp: tx.timestamp,
      wallet: tx.wallet,
      amount,
      explanation: [...steps, step('rule', pool ? 'receipt.poolRule' : 'receipt.rule', {}, pool ? run.m.liquidityPool : run.m.receiptToken)],
      slices,
    });
    for (const row of rows) {
      if (!row.fee) continue;
      run.lots.setContext({ txId: row.id, timestamp: row.timestamp });
      run.feePaid(row.fee, row.wallet, row.timestamp, row.id, 'network');
    }
    run.lots.setContext({ txId: tx.id, timestamp: tx.timestamp });
  }
}

const sum = (list: Decimal[]) => list.reduce((s, x) => s.plus(x), ZERO);
/** No asset has more than 18 decimals: shares of amounts are rounded to that. */
const exact = (amount: Decimal) => amount.toDecimalPlaces(18);

/** Divides `total` like `weights`, to the last digit: the last part takes the rounding. */
function shareOut(total: Decimal, weights: Decimal[]): Decimal[] {
  const all = sum(weights);
  let left = exact(total);
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : exact(total.times(w).dividedBy(all));
    left = left.minus(part);
    return part;
  });
}

/** Tokens of pools: what was given for two coins at once, or came for two. */
function poolTokensOf(rows: readonly Transaction[], exits: ReadonlyMap<string, Transaction[]>): Set<AssetSymbol> {
  const entries = groupRows(rows, (t) => `${t.wallet}\u0000${t.timestamp}\u0000${t.incoming!.asset}`);
  const several = (group: Transaction[], side: 'outgoing' | 'incoming') => new Set(group.map((t) => t[side]!.asset)).size > 1;
  return new Set([
    ...[...exits.values()].filter((g) => several(g, 'incoming')).map((g) => g[0]!.outgoing!.asset),
    ...[...entries.values()].filter((g) => several(g, 'outgoing')).map((g) => g[0]!.incoming!.asset),
  ]);
}

/** Groups rows that belong to one action. */
export function groupRows(transactions: readonly Transaction[], keyOf: (tx: Transaction) => string | undefined): Map<string, Transaction[]> {
  const groups = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const key = keyOf(tx);
    if (key === undefined) continue;
    const list = groups.get(key);
    if (list) list.push(tx);
    else groups.set(key, [tx]);
  }
  return groups;
}
