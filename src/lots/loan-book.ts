import { Decimal, ZERO, min, type AssetSymbol, type WalletId } from '../model/index.js';
import type { Disposal, LoanRecord, LotMatch } from '../types.js';

/**
 * Borrowed assets — jurisdiction-agnostic bookkeeping next to the lot book.
 *
 * - **Loans**: what was borrowed and what is still owed, per asset. Borrowed coins
 *   sit in the lot book as lots of origin "loan": they have an owner's date and
 *   cost only once the user pays for them.
 * - **Short sales**: borrowed units that were sold (swapped, spent). Their
 *   purchase price is not known yet — it is the price of the units that later
 *   replace them. Each open part stays linked to its disposal until it is covered.
 */

/** A part of a disposal that sold borrowed units and is not covered yet. */
export interface OpenShort {
  disposal: Disposal;
  /** The open part in `disposal.matches`. */
  match: LotMatch;
  asset: AssetSymbol;
  wallet: WalletId;
  amount: Decimal;
  /**
   * Margin sale without a loan in the data: the exchange lent the coins, and buying them
   * back closes the position. With a loan of its own the repayment closes it.
   */
  implicit: boolean;
}

interface OpenLoan {
  record: LoanRecord;
  outstanding: Decimal;
}

/** Loans and short sales in the same wallet come first, then the oldest. */
const sameWalletFirst = (wallet: WalletId) => (a: { wallet: WalletId }, b: { wallet: WalletId }) =>
  Number(b.wallet === wallet) - Number(a.wallet === wallet);

export class LoanBook {
  private readonly loans: OpenLoan[] = [];
  private shorts: OpenShort[] = [];

  borrow(record: Omit<LoanRecord, 'outstanding' | 'repayments'>): void {
    this.loans.push({ record: { ...record, outstanding: record.amount, repayments: [] }, outstanding: new Decimal(record.amount) });
  }

  /** Units of `asset` still owed, over all wallets (a loan may be repaid from another wallet). */
  owed(asset: AssetSymbol): Decimal {
    return this.loans.filter((l) => l.record.asset === asset).reduce((sum, l) => sum.plus(l.outstanding), ZERO);
  }

  /**
   * How much of a repayment from `wallet` pays debts back. A wallet that owes the asset itself pays its own debt, and
   * what goes beyond it is interest there, not the debt of another platform — unless it is more than the wallet ever
   * borrowed: then loans of other wallets are paid back from here, too.
   */
  payable(asset: AssetSymbol, wallet: WalletId, amount: Decimal): Decimal {
    const own = this.loans.filter((l) => l.record.asset === asset && l.record.wallet === wallet);
    const owed = own.reduce((sum, l) => sum.plus(l.outstanding), ZERO);
    const borrowed = own.reduce((sum, l) => sum.plus(l.record.amount), ZERO);
    const ownOnly = owed.greaterThan(0) && amount.minus(owed).lessThanOrEqualTo(borrowed);
    return min(amount, ownOnly ? owed : this.owed(asset));
  }

  /** Pays `amount` units back (at most what is owed). */
  repay(asset: AssetSymbol, wallet: WalletId, amount: Decimal, by: { txId: string; timestamp: number }): void {
    let open = amount;
    const loans = this.loans.filter((l) => l.record.asset === asset && l.outstanding.greaterThan(0));
    for (const loan of loans.sort((a, b) => sameWalletFirst(wallet)(a.record, b.record))) {
      if (!open.greaterThan(0)) break;
      const part = min(open, loan.outstanding);
      loan.outstanding = loan.outstanding.minus(part);
      loan.record.outstanding = loan.outstanding.toString();
      loan.record.repayments.push({ ...by, amount: part.toString() });
      open = open.minus(part);
    }
  }

  addShort(short: OpenShort): void {
    this.shorts.push(short);
  }

  /** Open short sales of `asset`: those of `wallet` first, then the oldest. */
  openShorts(asset: AssetSymbol, wallet: WalletId, implicit: boolean): OpenShort[] {
    return this.shorts.filter((s) => s.asset === asset && s.implicit === implicit && (!implicit || s.wallet === wallet)).sort(sameWalletFirst(wallet));
  }

  /** Reduces a short sale by the covered units. */
  close(short: OpenShort, amount: Decimal): void {
    short.amount = short.amount.minus(amount);
    if (!short.amount.greaterThan(0)) this.shorts = this.shorts.filter((s) => s !== short);
  }

  allShorts(): readonly OpenShort[] {
    return this.shorts;
  }

  records(): LoanRecord[] {
    return this.loans.map((l) => l.record);
  }
}
