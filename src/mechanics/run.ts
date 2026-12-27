import { Decimal, type AssetAmount, type AssetSymbol, type Transaction, type WalletId } from '../model/index.js';
import type { Explanation, ExplanationStep } from '../explain/explanation.js';
import type { PendingIssue } from '../impact/issue-impact.js';
import type { Jurisdiction, MechanicsRules } from '../jurisdictions/types.js';
import type { InternalLot, LotBook, LotSelection, LotSlice } from '../lots/lot-book.js';
import type { ConfirmedAssumption, Disposal, DisposalKind, EngineSettings, IncomeCategory, Issue, IssueCode, IssueSeverity, LotOrigin, NeutralEvent, PayKind, PriceUse } from '../types.js';
import type { Valuation } from '../valuation/valuate.js';

/**
 * What the calculation offers the mechanics next to it (loans, margin costs, receipt tokens,
 * protocols) and the checks of the data (checks/): valuing amounts, taking and adding lots, and recording results with their
 * explanation. Implemented by the calculation run in engine.ts.
 */
export interface EngineRun {
  readonly jurisdiction: Jurisdiction;
  readonly m: MechanicsRules;
  readonly settings: EngineSettings;
  readonly lots: LotBook;

  /** Is this asset tracked with lots (crypto always, foreign fiat if enabled, EUR never)? */
  tracked(asset: AssetSymbol): boolean;
  /** Market value; may be missing. */
  market(amount: AssetAmount, timestamp: number, txId: string): Valuation;
  /** Market value that must exist: a missing or doubtful price is an issue. */
  value(amount: AssetAmount, timestamp: number, txId: string, uses?: PriceUse[]): Valuation;
  /** The value the user entered for a transaction. */
  manual(txId: string, amount: AssetAmount): Valuation | undefined;
  /** The user looked at this assumption and says it is right (`UserOverrides.confirmed`). */
  confirmed(txId: string, what: ConfirmedAssumption): boolean;

  dispose(p: DisposalInput): Disposal;
  acquire(p: AcquisitionInput): InternalLot;
  /** Coins leave without a sale; what the wallet does not have is an issue. */
  removeNeutral(wallet: WalletId, amount: AssetAmount, txId: string, timestamp: number): TakenNeutrally;
  /** The step for coins a wallet lacks only by a difference of rounding. */
  heldLess(wallet: WalletId, missing: AssetAmount): ExplanationStep;
  /** Records income at market value and the purchase that goes with it. */
  earn(p: IncomeInput): void;
  /** Pays a fee: coins are disposed of or leave neutrally (setting); `margin`: see {@link DisposalInput.margin}, `more`: what else is to say about it. Returns its euro value. */
  feePaid(fee: AssetAmount, wallet: WalletId, timestamp: number, txId: string, context?: 'trade' | 'network' | 'receipt', margin?: boolean, more?: ExplanationStep[]): Decimal;
  /** Records a tax-neutral event. */
  neutralEvent(p: NeutralInput): NeutralEvent;
  issue(code: IssueCode, severity: IssueSeverity, txIds: string[], timestamp: number, explanation: Explanation, extra?: IssueDetails): PendingIssue;
  nextId(prefix: string): string;
  /** Coins were given for a token, or it gave them back: from now on the token is worth as many. */
  tokenRate(token: AssetAmount, coins: AssetAmount, timestamp: number): void;
}

/** What an issue is about besides its transactions. */
export type IssueDetails = Pick<Issue, 'wallet' | 'asset' | 'amount' | 'since' | 'price' | 'sides' | 'laterArrival' | 'deposits'>;

export interface DisposalInput {
  txId: string;
  timestamp: number;
  wallet: WalletId;
  amount: AssetAmount;
  kind: DisposalKind;
  proceeds: Decimal;
  fees: Decimal;
  counter?: AssetAmount | undefined;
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

export interface TakenNeutrally {
  slices: LotSlice[];
  shortfall: Decimal;
  /** Where the coins came from, if not simply from the wallet (see protocol.ts). */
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

/** A fee in the coin that arrives: what it takes from the arrival, what is left of that, and what coins held before pay. */
export function feeOnArrival(arriving: Decimal, fee: Decimal): { taken: Decimal; left: Decimal; rest: Decimal } {
  const taken = Decimal.min(arriving, fee);
  return { taken, left: arriving.minus(taken), rest: fee.minus(taken) };
}
