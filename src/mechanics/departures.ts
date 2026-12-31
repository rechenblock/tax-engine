import { ZERO, berlinDateOf, isFiat, type AssetAmount, type Transaction, type WalletId } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { Treatment } from '../jurisdictions/types.js';
import { valuationStep } from '../valuation/valuate.js';
import type { MarginCosts } from './margin.js';
import type { Outflows } from './outflows.js';
import { eventOf, feesTogether, rowOf, type EngineRun } from './run.js';

type NeutralKind = Extract<Treatment, { kind: 'neutral-outflow' }>['neutralKind'];

/** Coins leave and nothing comes back on the row: payments, collateral taken, lost coins, gifts, withdrawals nobody knows the end of. */
export class Departures {
  /** Liquidations whose proceeds are not in the data: counted at market value. */
  readonly liquidatedAtMarket = new Set<string>();

  constructor(
    private readonly run: EngineRun,
    private readonly outflows: Outflows,
    private readonly margin: MarginCosts,
  ) {}

  /** … and that is a disposal. */
  disposal(tx: Transaction, kind: Extract<Treatment, { kind: 'disposal' }>['disposalKind']): void {
    const { run } = this;
    const out = tx.outgoing ?? tx.fee;
    if (!out) return;
    if (kind === 'fee' || !tx.outgoing) {
      // a fee beside what is a fee itself: both were paid
      const beside = tx.outgoing && tx.fee;
      const valueIsOf = feesTogether(out, beside);
      run.feePaid({ ...rowOf(tx), fee: out, paidFor: 'network', valueIsOf });
      if (beside) run.feePaid({ ...rowOf(tx), fee: beside, paidFor: 'network', valueIsOf });
      return;
    }
    if (kind === 'lost') {
      // nothing came back for them: proceeds 0 €, whatever the coins were worth; a fee is a network fee, as when neutral
      run.dispose({ ...rowOf(tx), amount: out, kind: 'lost', proceeds: ZERO, fees: ZERO, steps: [] });
      if (tx.fee) run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'network', valueIsOf: 'coins' });
      return;
    }
    const v = run.manual(tx.id, out) ?? run.value(out, tx.timestamp, tx.id, [{ kind: 'proceeds', asset: out.asset }]);
    const feeEur = tx.fee ? run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'trade' }) : ZERO;
    const forced = kind === 'liquidation';
    const margin = forced && this.margin.trades(tx.wallet);
    // What the platform counted for the collateral is not in the data (a value entered by the user is).
    const assumed = forced && v.method !== 'manual' ? [step('assumption', 'liquidation.marketValue', {}, run.m.liquidation), step('advice', 'advice.liquidationValue', {})] : [];
    if (assumed.length > 0) this.liquidatedAtMarket.add(tx.id);
    const disposal = run.dispose({
      ...rowOf(tx),
      amount: out,
      kind: forced ? 'liquidation' : 'payment',
      proceeds: v.eur,
      fees: feeEur,
      steps: [valuationStep(v, run.m.valuation), ...assumed],
      margin,
    });
    if (margin) this.margin.sold(disposal);
  }

  /** … and that is none. */
  neutral(tx: Transaction, kind: NeutralKind): void {
    const { run } = this;
    const out = tx.outgoing!;
    if (kind === 'liquidation') this.liquidated(tx.id, tx.timestamp, tx.wallet, out, null);
    else if (kind === 'unmatched-withdrawal') this.leftForUnknown(tx, out);
    else this.gone(tx, out, kind);
    if (tx.fee) run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'network' });
  }

  /** Coins that are no longer the user's: given away, lost, redeemed. */
  private gone(tx: Transaction, out: AssetAmount, kind: Exclude<NeutralKind, 'liquidation' | 'unmatched-withdrawal'>): void {
    const { run } = this;
    const { slices, steps } = run.removeNeutral(tx.wallet, out, tx.id, tx.timestamp);
    const key = ({
      'gift-out': 'neutral.giftOut',
      redeemed: 'neutral.redeemed',
      lost: 'neutral.lost',
      'non-taxable-out': 'neutral.nonTaxableOut',
    } as const)[kind];
    const own: Partial<Record<typeof kind, string>> = { 'gift-out': run.m.gift, redeemed: run.m.redeemed, lost: run.m.lost };
    const rule = own[kind] ?? (isFiat(out.asset) ? run.m.foreignCurrency : run.m.transfer);
    // No file says what a token was issued for: only the person knows.
    const basis = kind === 'redeemed' ? [step('assumption', 'neutral.redeemedBasis', {}, rule)] : [];
    run.neutralEvent({ ...eventOf(tx), kind, amount: out, explanation: [step('rule', key, { amount: out, wallet: tx.wallet }, rule), ...basis, ...steps], slices });
  }

  /** Collateral taken in a forced liquidation that counts as no sale (setting): it leaves with its lots, without a gain or loss. */
  liquidated(txId: string, timestamp: number, wallet: WalletId, amount: AssetAmount, received: AssetAmount | null): void {
    const { run } = this;
    const { slices, steps } = this.outflows.removeNeutral(wallet, amount, txId, timestamp, !this.margin.trades(wallet));
    const explanation = [
      step('fact', 'disposal.liquidation', { amount, wallet, date: berlinDateOf(timestamp), received }),
      step('assumption', 'neutral.liquidation', {}, run.m.liquidation),
      ...steps,
    ];
    run.neutralEvent({ kind: 'liquidation', txIds: [txId], timestamp, wallet, amount, explanation, slices });
  }

  /** Coins that went where the data do not follow: they leave with their purchase dates and costs, not sold. */
  staysOutside(tx: Transaction, out: AssetAmount, about: ExplanationStep[] = []): void {
    const { run } = this;
    const { slices, steps } = run.removeNeutral(tx.wallet, out, tx.id, tx.timestamp);
    run.neutralEvent({
      ...eventOf(tx),
      kind: 'unmatched-withdrawal',
      amount: out,
      explanation: [...about, step('rule', 'neutral.unmatchedWithdrawal', { amount: out, wallet: tx.wallet }, isFiat(out.asset) ? run.m.foreignCurrency : run.m.transfer), ...steps],
      slices,
    });
  }

  /** … and where they are is asked about. `about` says that it is the rest of a transfer. */
  leftForUnknown(tx: Transaction, out: AssetAmount, about: ExplanationStep[] = []): void {
    const { run } = this;
    const own = run.confirmed(tx.id, 'unmatched-withdrawal');
    this.staysOutside(tx, out, own ? [...about, step('fact', 'issue.confirmed', { what: 'unmatched-withdrawal' })] : about);
    if (own || isFiat(out.asset)) return;
    run.issue('unmatched-withdrawal', 'warning', [tx.id], tx.timestamp, [
      ...about,
      step('warning', 'issue.unmatchedWithdrawal', { amount: out, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, run.m.transfer),
      step('assumption', 'issue.assumedOwnWallet', {}, run.m.transfer),
      step('advice', about.length > 0 ? 'advice.restOutside' : 'advice.unmatchedWithdrawal', {}),
    ], { wallet: tx.wallet, asset: out.asset, ...(about.length > 0 ? { amount: out.amount } : {}) });
  }
}
