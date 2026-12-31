import { Decimal, ZERO, type AssetAmount, type AssetSymbol, type Transaction, pushTo } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { InternalLot, LotSlice, Wrapped } from '../lots/lot-book.js';
import type { TokenRate } from '../types.js';
import { isPriced } from '../valuation/valuate.js';
import { exchangeInPool, isDust, sumOf } from './pool-exchange.js';
import { amt, rowOf, type Coins, type Law, type Results, type Values } from './run.js';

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
 * A token may stand for another token: a share of a pool put into a vault or into a second pool. The lots remember every layer.
 *
 * The rows of one exit (a pool gives two coins back: two rows, each with half of the pool tokens)
 * are settled together.
 */
/** What a token lot gives back: `units` of a coin, which may itself stand for others (`inner`). */
interface Part {
  slice: LotSlice;
  units: Decimal;
  inner: Wrapped | undefined;
}

export class Receipts {
  /** What the tokens were worth in coins, each time some were given for the other; may still grow. */
  readonly rates: TokenRate[] = [];
  private readonly done = new Set<string>();
  /** The rows of a pool that leave it together, by {@link exitKey}. */
  private readonly exits: ReadonlyMap<string, Transaction[]>;
  /** Shares of pools, each with the coins that went in or came out together. */
  private readonly pools: ReadonlyMap<AssetSymbol, ReadonlySet<AssetSymbol>>;

  constructor(
    private readonly run: Law & Values & Coins & Results,
    transactions: readonly Transaction[],
  ) {
    const rows = transactions.filter((t) => t.label === 'liquidity-pool' && t.outgoing && t.incoming);
    this.exits = groupRows(rows, Receipts.exitKey);
    this.pools = poolsOf(rows, this.exits);
  }

  private static exitKey(tx: Transaction): string {
    return `${tx.wallet}\u0000${tx.timestamp}\u0000${tx.outgoing!.asset}`;
  }

  process(tx: Transaction, pool: boolean, regime: 'capital' | undefined): void {
    if (this.done.has(tx.id)) return;
    const { run } = this;
    const out = tx.outgoing!;
    const inn = tx.incoming!;
    if (out.asset === inn.asset) {
      // nothing happens but the fee
      if (tx.fee) run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'receipt' });
      return;
    }
    const returning = run.lots.lotsOf(tx.wallet, out.asset).some((l) => l.wraps && l.wraps.pool === pool && (pool || l.wraps.asset === inn.asset));
    const rows = pool ? (this.exits.get(Receipts.exitKey(tx)) ?? [tx]) : [tx];
    if (returning && !(pool && rows.every((row) => this.goesOn(row)))) {
      this.giveBack(rows, pool, regime);
      return;
    }
    // a token that goes back without a deposit in the data was bought, or the data begin later
    this.convert(tx, pool, this.isToken(out, inn, tx, pool));
  }

  /** A share of a pool given for the share of another one it did not come from: it goes into the second pool, not out of its own. */
  private goesOn(row: Transaction): boolean {
    const to = row.incoming!.asset;
    return this.pools.has(to) && !this.run.lots.lotsOf(row.wallet, row.outgoing!.asset).some((l) => l.wraps?.asset === to);
  }

  /**
   * Whether the thing given is the token and the other the coin it stands for. Taken the wrong way round, the coins would
   * later be measured by a rate that changes: wrapping them again would seem to lose or to earn some.
   */
  private isToken(given: AssetAmount, other: AssetAmount, tx: Transaction, pool: boolean): boolean {
    const [gives, stands] = [this.pools.get(given.asset), this.pools.get(other.asset)];
    if (gives && stands && gives.has(other.asset) !== stands.has(given.asset)) return gives.has(other.asset);
    // in a pool its share is the token; put into a vault, it is the coin
    if (!gives !== !stands) return (gives !== undefined) === pool;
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
        wraps: unknownDeposit ? undefined : { asset: out.asset, coins, tokens, pool, at: tx.timestamp, ...(s.lot.wraps ? { inner: s.lot.wraps } : {}) },
      });
    });
    if (!pool) this.rated(...(unknownDeposit ? ([out, inn] as const) : ([inn, out] as const)), tx.timestamp);
    this.record([tx], pool, out, slices, [
      step('fact', unknownDeposit ? 'receipt.returnedUnknown' : 'receipt.entered', { given: out, received: inn, wallet: tx.wallet, lots: slices.length }),
      ...steps,
    ]);
  }

  /** Coins were given for a token, or it gave them back: from now on the token is worth as many. */
  private rated(token: AssetAmount, coins: AssetAmount, timestamp: number): void {
    if (new Decimal(token.amount).isZero()) return;
    const perToken = new Decimal(coins.amount).dividedBy(token.amount).toSignificantDigits(18).toString();
    const last = this.rates.filter((r) => r.token === token.asset).at(-1);
    if (last?.asset === coins.asset && last.perToken === perToken) return;
    this.rates.push({ token: token.asset, asset: coins.asset, perToken, since: timestamp });
  }

  /** Token → coins. */
  private giveBack(rows: Transaction[], pool: boolean, regime: 'capital' | undefined): void {
    const { run } = this;
    const first = rows[0]!;
    const { wallet, timestamp } = first;
    for (const row of rows) this.done.add(row.id);
    const given = sumOf(rows.map((r) => r.outgoing!));
    const taken = rows.flatMap((row) => this.takeTokens(row));
    run.lots.setContext({ txId: first.id, timestamp });

    const parts = this.expected(taken, run.lots.lotsOf(wallet, given.asset).filter((l) => l.wraps?.pool === pool), timestamp, first.id, new Set(rows.map((r) => r.incoming!.asset)));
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
          wraps: p.inner,
          arrival: { txId: c.row.id, timestamp },
        });
        ids.add(lot.id);
      });
      exchangeLots.set(c.asset, ids);
      if (gone) steps.push(step('rule', 'receipt.lost', { amount: amt(c.asset, c.difference.abs()) }, pool ? run.m.liquidityPool : run.m.receiptToken));
    }
    this.record(rows, pool, given, taken, steps, new Set([...surplus.map((c) => c.row.id), ...(exchanged ? [first.id] : [])]));
    if (!pool) this.rated(given, first.incoming!, timestamp);

    if (exchanged) {
      exchangeInPool(run, {
        missing: missing.map((c) => ({ amount: amt(c.asset, c.difference.abs()), wallet, select: { only: (l) => exchangeLots.get(c.asset)!.has(l.id) } })),
        surplus: surplus.map((c) => ({ amount: amt(c.asset, c.difference), txId: c.row.id, of: c.row.incoming! })),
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
          valuation: run.manual(c.row.id, amount, c.row.incoming!) ?? run.value(amount, timestamp, c.row.id, [{ kind: 'income' }]),
        });
      }
    }
  }

  /** The token lots of one row. */
  private takeTokens(row: Transaction): LotSlice[] {
    const { run } = this;
    const token = row.outgoing!;
    run.lots.setContext({ txId: row.id, timestamp: row.timestamp });
    const { slices, shortfall } = run.lots.consume(row.wallet, token.asset, new Decimal(token.amount));
    if (shortfall.greaterThan(0)) slices.push(...run.removeNeutral(row.wallet, amt(token.asset, shortfall), row.id, row.timestamp).slices);
    return slices;
  }

  /**
   * The coins each token lot stands for. Lots that do not know (a reward in tokens, bought tokens) stand for the same mix as
   * the others: those that go back with them or, where only such lots go back, those that stay (`others`). `received`: the
   * coins that came; a pool in a pool may be left down to its coins in one step.
   */
  private expected(taken: LotSlice[], others: readonly InternalLot[], timestamp: number, txId: string, received: ReadonlySet<AssetSymbol>): Map<AssetSymbol, Part[]> {
    const parts = new Map<AssetSymbol, Part[]>();
    const add = (asset: AssetSymbol, slice: LotSlice, units: Decimal, inner?: Wrapped) => pushTo(parts, asset, { slice, units: exact(units), inner });
    const known = taken.filter((s) => s.lot.wraps);
    const opened = openedTokens([...known.map((s) => s.lot.wraps!), ...others.flatMap((l) => l.wraps ?? [])], received);
    for (const s of known) {
      const coin = coinOf(s.lot.wraps!, opened);
      add(coin.asset, s, s.amount.times(coin.perToken), coin.inner);
    }
    const plain = taken.filter((s) => !s.lot.wraps);
    if (plain.length === 0) return parts;

    const model = known.length > 0 ? known.map((s) => ({ amount: s.amount, wraps: s.lot.wraps! })) : others.flatMap((l) => (l.wraps ? [{ amount: l.remaining, wraps: l.wraps }] : []));
    if (model.length === 0) return parts;
    const tokens = sum(model.map((s) => s.amount));
    const units = new Map<AssetSymbol, Decimal>();
    for (const { amount, wraps } of model) {
      const coin = coinOf(wraps, opened);
      units.set(coin.asset, (units.get(coin.asset) ?? ZERO).plus(amount.times(coin.perToken)));
    }
    const mix = [...units].map(([asset, all]) => ({ asset, perToken: all.dividedBy(tokens) }));
    const worth = mix.map((x) => (mix.length === 1 ? new Decimal(1) : this.run.market(amt(x.asset, x.perToken), timestamp, txId).eur));
    const total = sum(worth);
    const shares = worth.map((w) => (worth.some((x) => x.isZero()) ? new Decimal(1).dividedBy(mix.length) : w.dividedBy(total)));
    for (const s of plain) {
      const split = mix.length === 1 ? [s] : this.run.lots.split(s, shares);
      mix.forEach((x, i) => add(x.asset, split[i]!, s.amount.times(x.perToken)));
    }
    return parts;
  }

  /** `worth`: rows whose coins are worth something for the tax themselves: income, or a part of an exchange. */
  private record(rows: Transaction[], pool: boolean, amount: AssetAmount, slices: LotSlice[], steps: ExplanationStep[], worth: ReadonlySet<string> = new Set()): void {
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
      run.feePaid({ ...rowOf(row), fee: row.fee, paidFor: 'network', ...(worth.has(row.id) ? { valueIsOf: 'coins' } : {}) });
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

/** Tokens that did not come back themselves, but coins they stand for did. */
function openedTokens(wraps: readonly Wrapped[], received: ReadonlySet<AssetSymbol>): ReadonlySet<AssetSymbol> {
  const opened = new Set<AssetSymbol>();
  for (const outer of wraps) {
    const layers: AssetSymbol[] = [];
    for (let w: Wrapped | undefined = outer; w; w = w.inner) {
      if (received.has(w.asset)) {
        for (const token of layers) opened.add(token);
        break;
      }
      layers.push(w.asset);
    }
  }
  return opened;
}

/** The coin a token stands for, through the layers that were `opened`. */
function coinOf(wraps: Wrapped, opened: ReadonlySet<AssetSymbol>): { asset: AssetSymbol; perToken: Decimal; inner: Wrapped | undefined } {
  let w = wraps;
  let perToken = w.coins.dividedBy(w.tokens);
  while (opened.has(w.asset) && w.inner) {
    w = w.inner;
    perToken = perToken.times(w.coins).dividedBy(w.tokens);
  }
  return { asset: w.asset, perToken, inner: w.inner };
}

/** Shares of pools, what was given for two coins at once or came for two, with those coins. */
function poolsOf(rows: readonly Transaction[], exits: ReadonlyMap<string, Transaction[]>): Map<AssetSymbol, Set<AssetSymbol>> {
  const entries = groupRows(rows, (t) => `${t.wallet}\u0000${t.timestamp}\u0000${t.incoming!.asset}`);
  const pools = new Map<AssetSymbol, Set<AssetSymbol>>();
  const add = (groups: Iterable<Transaction[]>, token: 'outgoing' | 'incoming', coins: 'outgoing' | 'incoming') => {
    for (const group of groups) {
      const several = new Set(group.map((t) => t[coins]!.asset));
      if (several.size < 2) continue;
      const share = group[0]![token]!.asset;
      pools.set(share, new Set([...(pools.get(share) ?? []), ...several]));
    }
  };
  add(exits.values(), 'outgoing', 'incoming');
  add(entries.values(), 'incoming', 'outgoing');
  return pools;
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
