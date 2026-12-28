import { Decimal, ZERO, berlinDateOf, chainSplitOf, type AssetAmount, type AssetSymbol, type Transaction, type WalletId } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { InternalLot } from '../lots/lot-book.js';
import { isPriced, valuationStep } from '../valuation/valuate.js';
import { amt, type Coins, type Law, type Values } from './run.js';

/**
 * Hard forks. Whoever held the original coins at the last block both chains share has the same coins on the new chain,
 * whenever a platform credits them: the new coins take over the purchase dates of what the wallet held **at that
 * moment**, and a share of its cost — in the ratio of the two market prices then. So the holdings are divided at the
 * moment of the fork, before anything sold or bought later, and the coins credited (days or months after it, perhaps in
 * several rows) are given their part when they arrive.
 *
 * Without a price for the new coin the whole cost stays with the original coins. Only forks named in
 * `chainSplitOf` (core) have a known moment.
 */

/** What one lot of the original coins gives to the new ones. */
interface Share {
  lot: InternalLot;
  units: Decimal;
  /** Cost not handed to a credited row yet. */
  cost: Decimal;
  costLeft: Decimal;
}

interface Split {
  wallet: WalletId;
  coin: AssetSymbol;
  parent: AssetSymbol;
  at: number;
  /** The rows that credit the new coins. */
  rows: Transaction[];
  credited: Decimal;
  /** Rows not processed yet: the last one takes what is left of the cost. */
  open: number;
  /** Set once the holdings are divided; empty: none of the original coins were in the wallet. */
  shares?: Share[];
  /** How the cost was divided. */
  steps: ExplanationStep[];
}

export class Forks {
  /** In order of time. */
  private readonly splits: Split[];
  private readonly byRow = new Map<string, Split>();
  private next = 0;

  /** `rows`: the transactions that credit coins of a hard fork. */
  constructor(private readonly run: Law & Values & Pick<Coins, 'lots' | 'acquire'>, rows: Transaction[]) {
    const splits = new Map<string, Split>();
    for (const tx of rows) {
      const coin = tx.incoming!.asset;
      const fork = chainSplitOf(coin);
      if (!fork) continue;
      const key = `${run.settings.costBasisScope === 'universal' ? '*' : tx.wallet}\u0000${coin}`;
      let split = splits.get(key);
      if (!split) splits.set(key, (split = { wallet: tx.wallet, coin, parent: fork.parent, at: fork.at, rows: [], credited: ZERO, open: 0, steps: [] }));
      split.rows.push(tx);
      split.credited = split.credited.plus(tx.incoming!.amount);
      split.open++;
      // a file that knows only the day dates the coins before the block
      split.at = Math.min(split.at, tx.timestamp);
      this.byRow.set(tx.id, split);
    }
    this.splits = [...splits.values()].sort((a, b) => a.at - b.at);
  }

  /** Everything up to a moment before `timestamp` is processed: divides the holdings for the forks in between. */
  advance(timestamp: number): void {
    for (; this.next < this.splits.length && this.splits[this.next]!.at < timestamp; this.next++) this.divide(this.splits[this.next]!);
  }

  /** The coins a row credits, with the dates and cost they take over; undefined: the original coins are unknown. */
  credited(tx: Transaction): { lots: InternalLot[]; at: number; explanation: ExplanationStep[] } | undefined {
    const split = this.byRow.get(tx.id);
    if (!split) return undefined;
    this.divide(split);
    const { run } = this;
    run.lots.setContext({ txId: tx.id, timestamp: tx.timestamp });
    const shares = split.shares!;
    const inn = tx.incoming!;
    const last = --split.open === 0;
    if (shares.length === 0) return undefined;
    const part = split.credited.isZero() ? ZERO : new Decimal(inn.amount).dividedBy(split.credited);
    let left = new Decimal(inn.amount);
    const lots = shares.map((s, i) => {
      const amount = i === shares.length - 1 ? left : s.units.times(part);
      left = left.minus(amount);
      const cost = last ? s.costLeft : s.cost.times(part);
      s.costLeft = s.costLeft.minus(cost);
      return run.acquire({ txId: tx.id, timestamp: tx.timestamp, acquiredAt: s.lot.acquiredAt, wallet: tx.wallet, amount: amt(inn.asset, amount), cost, origin: 'hard-fork' });
    });
    const at = berlinDateOf(split.at);
    return {
      lots,
      at: split.at,
      explanation: [
        step('rule', 'neutral.hardFork', { amount: inn, wallet: tx.wallet, parent: split.parent, lots: lots.length, at }, run.m.hardFork),
        ...(berlinDateOf(tx.timestamp) === at ? [] : [step('fact', 'neutral.hardForkLater', { parent: split.parent, at, credited: berlinDateOf(tx.timestamp) }, run.m.hardFork)]),
        ...split.steps,
        ...(split.rows.length > 1 ? [step('calculation', 'neutral.hardForkPart', { amount: inn, total: amt(split.coin, split.credited), cost: lots.reduce((sum, l) => sum.plus(l.cost), ZERO).toString() }, run.m.hardFork)] : []),
      ],
    };
  }

  /** Lot changes are recorded at the moment of the fork; whoever goes on processing sets the context again. */
  private divide(split: Split): void {
    if (split.shares) return;
    const { run } = this;
    const row = split.rows[0]!;
    run.lots.setContext({ txId: row.id, timestamp: split.at });
    const held = [...run.lots.lotsOf(split.wallet, split.parent)];
    const balance = held.reduce((sum, l) => sum.plus(l.remaining), ZERO);
    split.shares = [];
    if (balance.greaterThan(0)) {
      // borrowed coins are owed, not bought: what stands as their cost is only information
      const cost = held.reduce((sum, l) => (l.origin === 'loan' ? sum : sum.plus(l.remainingCost)), ZERO);
      const share = this.shareOf(split, amt(split.parent, balance), cost);
      split.shares = held.map((lot) => {
        const moved = lot.origin === 'loan' ? ZERO : lot.remainingCost.times(share);
        run.lots.moveCost(lot, moved, split.coin);
        return { lot, units: lot.remaining.times(split.credited).dividedBy(balance), cost: moved, costLeft: moved };
      });
    }
  }

  /** The new coins' share of the cost: their market value at the fork against that of both coins together. */
  private shareOf(split: Split, original: AssetAmount, cost: Decimal): Decimal {
    const { run } = this;
    // Coins that cost nothing have nothing to divide: a missing price is no issue then. The prices are asked all the same,
    // because in the dry run that collects the prices to fetch (price-requests.ts) every cost still is 0 €.
    const priced = (amount: AssetAmount, txId: string) => (cost.isZero() ? run.market(amount, split.at, txId) : run.value(amount, split.at, txId));
    const news = split.rows.map((tx) => run.manual(tx.id, tx.incoming!) ?? priced(tx.incoming!, tx.id));
    const old = priced(original, split.rows[0]!.id);
    if (cost.isZero()) return ZERO;
    split.steps.push(...news.map((v) => valuationStep(v, run.m.valuation)), valuationStep(old, run.m.valuation));
    if (!isPriced(old) || !news.every(isPriced)) {
      split.steps.push(step('assumption', 'neutral.hardForkNoPrice', { coin: isPriced(old) ? split.coin : split.parent, parent: split.parent, cost: cost.toString() }, run.m.hardFork));
      return ZERO;
    }
    const value = news.reduce((sum, v) => sum.plus(v.eur), ZERO);
    const both = value.plus(old.eur);
    const share = both.isZero() ? ZERO : value.dividedBy(both);
    split.steps.push(
      step(
        'calculation',
        'neutral.hardForkCost',
        { coins: amt(split.coin, split.credited), value: value.toString(), original, originalValue: old.eur.toString(), cost: cost.toString(), moved: cost.times(share).toString(), share: share.toString() },
        run.m.hardFork,
      ),
    );
    return share;
  }
}
