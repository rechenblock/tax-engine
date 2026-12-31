import { Decimal, type AssetAmount, type AssetSymbol, type Transaction, type WalletId } from '../model/index.js';
import type { Explanation, ExplanationStep } from '../explain/explanation.js';
import type { PendingIssue } from '../impact/issue-impact.js';
import type { Jurisdiction, MechanicsRules } from '../jurisdictions/types.js';
import type { InternalLot, LotBook, LotSelection, LotSlice } from '../lots/lot-book.js';
import type { ConfirmedAssumption, Disposal, DisposalKind, EngineSettings, IncomeCategory, IssueCode, IssueSeverity, LotOrigin, NeutralEvent, PayKind, PriceUse } from '../types.js';
import type { Valuation } from '../valuation/valuate.js';

/*
 * What a part of the calculation may use of the running one. Each part names the roles it needs, so its first lines say what
 * it can do: a check of the data (checks/) asks, but records no result. Implemented by the run in engine.ts.
 */

/** The law, and the settings it is asked with. */
export interface Law {
  readonly jurisdiction: Jurisdiction;
  readonly m: MechanicsRules;
  readonly settings: EngineSettings;
}

/** What is asked of the user, and what they answered. */
export interface Questions {
  issue(code: IssueCode, severity: IssueSeverity, txIds: string[], timestamp: number, explanation: Explanation, extra?: IssueDetails): PendingIssue;
  /** The user looked at this assumption and says it is right (`UserOverrides.confirmed`). */
  confirmed(txId: string, what: ConfirmedAssumption): boolean;
}

/** What amounts are worth in euros. */
export interface Values {
  /** Market value, with the price the user chose where two exchanges disagree; may be missing. */
  market(amount: AssetAmount, timestamp: number, txId: string): Valuation;
  /** Market value that must exist: a missing or doubtful price is an issue. `uses`: what the value counts for. */
  value(amount: AssetAmount, timestamp: number, txId: string, uses?: PriceUse[]): Valuation;
  /**
   * The value the user entered for a transaction. It is that of `whole`, what the row moved; `amount` has its share where it is
   * only a part of that (what came back on top, one of two fees).
   */
  manual(txId: string, amount: AssetAmount, whole?: AssetAmount): Valuation | undefined;
}

/** The coins, lot by lot. */
export interface Coins {
  readonly lots: LotBook;
  /** Is this asset tracked with lots (crypto always, foreign fiat if enabled, EUR never)? */
  tracked(asset: AssetSymbol): boolean;
  acquire(p: AcquisitionInput): InternalLot;
  /** Coins leave without a sale (gift, loss, neutral fee, conversion); what the wallet does not have is an issue. */
  removeNeutral(wallet: WalletId, amount: AssetAmount, txId: string, timestamp: number): TakenNeutrally;
}

/** What goes into the result, with its explanation. */
export interface Results {
  dispose(p: DisposalInput): Disposal;
  /** Records income at market value and the purchase that goes with it. */
  earn(p: IncomeInput): void;
  /** Pays a fee: its coins are sold or leave neutrally. Returns its euro value. */
  feePaid(p: FeeInput): Decimal;
  /** Records a tax-neutral event. */
  neutralEvent(p: NeutralInput): NeutralEvent;
  nextId(prefix: string): string;
}

export interface EngineRun extends Law, Questions, Values, Coins, Results {}

/** What the checks of the data use. */
export type Checking = Law & Questions & Pick<Values, 'market' | 'manual'>;

/** What an issue is about besides its transactions. */
export type IssueDetails = Pick<PendingIssue, 'wallet' | 'asset' | 'amount' | 'since' | 'price' | 'oldPrice' | 'sides' | 'laterArrival' | 'links' | 'deposits' | 'yieldEur'>;

export interface DisposalInput {
  txId: string;
  timestamp: number;
  wallet: WalletId;
  amount: AssetAmount;
  kind: DisposalKind;
  proceeds: Decimal;
  fees: Decimal;
  counter?: AssetAmount | undefined;
  /** When `counter` came, if later than the coins left. */
  receivedAt?: number | undefined;
  steps: ExplanationStep[];
  /** Take these lots instead of the oldest ones. */
  select?: LotSelection;
  /** Units the wallet does not have were lent by the exchange: a short sale, no missing history. */
  margin?: boolean;
  /** A position known only by its result: no lots are taken, it counts as bought for `cost` within the holding period. */
  position?: { cost: Decimal };
}

export interface AcquisitionInput {
  txId: string;
  timestamp: number;
  wallet: WalletId;
  amount: AssetAmount;
  cost: Decimal;
  /** Fees in `cost` (default: none). */
  fees?: Decimal;
  origin: LotOrigin;
  acquiredAt?: number;
}

/** What a fee was paid for: a trade, moving coins, receiving them. */
export type FeePurpose = 'trade' | 'network' | 'receipt';

export interface FeeInput {
  txId: string;
  timestamp: number;
  wallet: WalletId;
  fee: AssetAmount;
  paidFor: FeePurpose;
  /** Paid for a margin position: see {@link DisposalInput.margin}. */
  margin?: boolean;
  /** What else is to say about it. */
  more?: ExplanationStep[];
  /**
   * What a value entered for the row is that of, where `paidFor` does not say it. A row that only moves coins has nothing but its
   * fee that is worth anything for the tax, so the value is the fee's; on a trade or a receipt it is that of the coins, and the
   * fee has its own price. `coins`: they are worth something here, too. An amount: all that was paid as a fee on the row, this
   * one a part of it.
   */
  valueIsOf?: 'coins' | AssetAmount;
}

export interface TakenNeutrally {
  slices: LotSlice[];
  shortfall: Decimal;
  /** Where the coins came from, if not simply from the wallet (see protocols.ts). */
  steps: ExplanationStep[];
}

export interface IncomeInput {
  txId: string;
  timestamp: number;
  wallet: WalletId;
  amount: AssetAmount;
  category: IncomeCategory;
  regime?: 'capital' | undefined;
  /** What happened (first step of the explanation). */
  fact: ExplanationStep;
  /** What else is to say about it, before the value. */
  more?: ExplanationStep[];
  /** Rule that makes it income (default: the jurisdiction's income rule). */
  rule?: string;
  valuation: Valuation;
  /** How that value came about, where it takes more than the usual step. */
  valued?: ExplanationStep[];
}

export interface NeutralInput {
  kind: NeutralEvent['kind'];
  txIds: string[];
  timestamp: number;
  wallet: WalletId;
  toWallet?: WalletId | undefined;
  amount: AssetAmount;
  explanation: Explanation;
  valueEur?: Decimal | undefined;
  slices?: LotSlice[];
  pay?: PayKind;
  pricedAt?: number;
}

export const amt = (asset: AssetSymbol, amount: Decimal): AssetAmount => ({ asset, amount: amount.toString() });

/** What an event of its own takes from its transaction. */
export const eventOf = (tx: Transaction): Pick<NeutralInput, 'txIds' | 'timestamp' | 'wallet'> => ({ txIds: [tx.id], timestamp: tx.timestamp, wallet: tx.wallet });

/** What a lot, a sale or a fee takes from its transaction. */
export const rowOf = (tx: Transaction): { txId: string; timestamp: number; wallet: WalletId } => ({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet });

/**
 * What a fee is worth that is paid in the same coin as a side of its row: at the price of that side (`eur` for `amount`).
 * Money can be 0, coins sold for nothing for example; such a side has no price, so the fee counts at the market's.
 */
export function feeAtPriceOf(side: { eur: Decimal; amount: string }, fee: AssetAmount, atMarket: () => Valuation): Decimal {
  const amount = new Decimal(side.amount);
  return amount.isZero() ? atMarket().eur : side.eur.times(fee.amount).dividedBy(amount);
}

/** All that was paid as a fee on one row, for a value entered for it: the second fee as well, if it is of the same coin. */
export const feesTogether = (first: AssetAmount, second: AssetAmount | undefined): AssetAmount =>
  second?.asset === first.asset ? amt(first.asset, new Decimal(first.amount).plus(second.amount)) : first;

/** A fee in the coin that arrives: what it takes from the arrival, what is left of that, and what coins held before pay. */
export function feeOnArrival(arriving: Decimal, fee: Decimal): { taken: Decimal; left: Decimal; rest: Decimal } {
  const taken = Decimal.min(arriving, fee);
  return { taken, left: arriving.minus(taken), rest: fee.minus(taken) };
}
