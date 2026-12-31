import { Decimal, ZERO, isFiat, type AssetAmount, type AssetSymbol, type Transaction, type WalletId, pushTo } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { InternalLot } from '../lots/lot-book.js';
import type { Disposal, NeutralEvent } from '../types.js';
import { addSellingCost, refreshResult } from './disposal-result.js';
import type { Loans } from './loans.js';
import { feesTogether, rowOf, type Law, type Results } from './run.js';

/**
 * Interest and fees of margin positions traded with real coins: costs of the sale that closes
 * (or opened) the position. The files do not say which position a fee belongs to, so:
 *
 *   - a short position is open in the wallet     → its sale,
 *   - coins bought on margin are still there     → the next margin sale (the position is open),
 *   - nothing is open                            → the last margin sale.
 */

/** What a position is usually paid in: buying coins with it opens a position, it is not itself one. */
const STABLECOINS: ReadonlySet<AssetSymbol> = new Set(['USDT', 'USDC', 'BUSD', 'DAI', 'TUSD', 'FDUSD', 'USDP', 'PYUSD', 'EURC', 'EURT', 'EURI']);
export const isQuote = (asset: AssetSymbol) => isFiat(asset) || STABLECOINS.has(asset);

interface WaitingFee {
  event: NeutralEvent;
  eur: Decimal;
}

export class MarginCosts {
  private readonly waiting = new Map<WalletId, WaitingFee[]>();
  private readonly lastSale = new Map<WalletId, Disposal>();
  private readonly bought = new Map<WalletId, InternalLot[]>();
  /** Coins bought minus coins sold on margin: FIFO may sell older coins first, so the lots alone do not tell. */
  private readonly position = new Map<WalletId, Map<AssetSymbol, Decimal>>();
  /** Fees per sale, for one summary step in its explanation instead of one per (hourly) charge. */
  private readonly perSale = new Map<Disposal, { count: number; total: Decimal }>();

  constructor(
    private readonly run: Law & Results,
    private readonly loans: Loans,
    /** Wallets with margin trades in real coins: their margin fees are costs of those trades. */
    readonly wallets: ReadonlySet<WalletId>,
  ) {}

  /** Are coins bought and sold on margin in this wallet? */
  trades(wallet: WalletId): boolean {
    return this.wallets.has(wallet);
  }

  /** A margin trade disposed of coins: a position was sold, unless they only paid for one. */
  sold(disposal: Disposal): void {
    if (isQuote(disposal.asset) && !(disposal.counterAsset && isQuote(disposal.counterAsset))) return;
    this.lastSale.set(disposal.wallet, disposal);
    this.move(disposal.wallet, disposal.asset, new Decimal(disposal.amount).negated());
    for (const fee of this.waiting.get(disposal.wallet) ?? []) this.assign(fee, disposal);
    this.waiting.delete(disposal.wallet);
  }

  boughtLot(lot: InternalLot): void {
    if (isQuote(lot.asset)) return;
    this.bought.set(lot.wallet, [...this.openLots(lot.wallet), lot]);
    this.move(lot.wallet, lot.asset, lot.remaining);
  }

  private move(wallet: WalletId, asset: AssetSymbol, by: Decimal): void {
    const held = this.position.get(wallet) ?? new Map<AssetSymbol, Decimal>();
    held.set(asset, Decimal.max(ZERO, (held.get(asset) ?? ZERO).plus(by)));
    this.position.set(wallet, held);
  }

  private openLots(wallet: WalletId): InternalLot[] {
    const held = this.position.get(wallet);
    return (this.bought.get(wallet) ?? []).filter((l) => l.remaining.greaterThan(0) && (held?.get(l.asset) ?? ZERO).greaterThan(0));
  }

  /** A charge, and what else the row names as a fee. */
  charged(tx: Transaction, fee: AssetAmount, beside?: AssetAmount): void {
    const valueIsOf = feesTogether(fee, beside);
    this.charge(tx, fee, valueIsOf);
    if (beside) this.charge(tx, beside, valueIsOf);
  }

  private charge(tx: Transaction, fee: AssetAmount, valueIsOf: AssetAmount): void {
    const { run } = this;
    const { wallet, timestamp } = tx;
    const eur = run.feePaid({ ...rowOf(tx), fee, paidFor: 'network', margin: true, valueIsOf });
    const event = run.neutralEvent({
      kind: 'margin-fee',
      txIds: [tx.id],
      timestamp,
      wallet,
      amount: fee,
      explanation: [step('fact', 'margin.fee', { amount: fee, wallet, value: eur.toString() })],
      valueEur: eur,
    });
    const open = this.loans.openPosition(wallet, (asset) => !isQuote(asset));
    const sale = open ?? (this.openLots(wallet).length > 0 ? undefined : this.lastSale.get(wallet));
    if (sale) this.assign({ event, eur }, sale);
    else pushTo(this.waiting, wallet, { event, eur });
  }

  private assign({ event, eur }: WaitingFee, sale: Disposal): void {
    const { m } = this.run;
    const sum = this.perSale.get(sale) ?? { count: 0, total: ZERO };
    const now = { count: sum.count + 1, total: sum.total.plus(eur) };
    this.perSale.set(sale, now);
    addSellingCost(sale, eur);
    refreshResult(sale, m, [
      step('fact', 'margin.costs', { count: now.count, total: now.total.toString() }, m.margin),
      step('calculation', 'disposal.fees', { fees: sale.feesEur }, m.fees),
    ], ['margin.costs', 'disposal.fees']);
    event.explanation.push(step('rule', 'margin.feeOfSale', { asset: sale.asset, date: sale.date }, m.margin));
  }

  /** Positions still open when the data ends: their costs wait for the sale. */
  finish(): void {
    for (const fees of this.waiting.values()) {
      for (const { event } of fees) event.explanation.push(step('assumption', 'margin.feeWaiting', {}, this.run.m.margin));
    }
  }
}
