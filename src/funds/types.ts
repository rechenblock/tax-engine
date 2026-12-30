import type { AssetSymbol, DecimalString, LocalDate, WalletId } from '../model/index.js';
import type { Explanation } from '../explain/explanation.js';
import type { IncomeCategory, PricePoint, PriceSource } from '../types.js';

/**
 * Source of funds (Mittelherkunftsnachweis): where the money of one outflow came
 * from. Banks and exchanges ask for it before they accept a large payout or
 * deposit. The trace is plain bookkeeping, no tax law: it follows the coins with
 * the same FIFO lots as the tax calculation and euros through the accounts in the
 * order they arrived, back to where the money entered the data (a bank deposit,
 * a reward, coins from outside, …).
 */

/** What to explain. */
export type FundsTarget =
  /** An outflow in the data: a withdrawal, a fiat payout, a payment, a transfer to another own wallet, … */
  | { kind: 'transaction'; txId: string }
  /**
   * A payout that has not happened yet: `amount` of `asset` leaving `wallet` after the
   * last transaction. `timestamp` and `priceEur` only value it (default: the price book at `timestamp`);
   * `priceSource` names where `priceEur` came from (omitted: entered by the user).
   */
  | { kind: 'planned'; wallet: WalletId; asset: AssetSymbol; amount: DecimalString; timestamp: number; priceEur?: DecimalString; priceSource?: PriceSource };

/** Where money entered the data: a leaf of the trace. */
export type FundsOriginKind =
  /** Fiat paid in from outside (bank transfer, card, cash). */
  | 'bank-deposit'
  /** Pay for work received in coins (wages, an invoice of a business). */
  | 'pay'
  /** A reward: staking, lending interest, mining, … (crypto or fiat). */
  | 'income'
  | 'airdrop'
  | 'hard-fork'
  | 'gift'
  /** Crypto that arrived from an address not in the data (a deposit of unknown origin, a non-taxable deposit). */
  | 'crypto-deposit'
  /** Paid out as the profit of a derivative position. */
  | 'derivative'
  /** Paid out by a prediction-market position. */
  | 'prediction'
  /** Borrowed: a loan paid out, or coins an exchange lent for a margin sale. */
  | 'loan'
  /** What was left of a sale of borrowed coins once they were bought back: the profit of a margin position. */
  | 'margin'
  /** More was spent or sent than the data holds: the origin of this part is unknown. */
  | 'missing'
  | 'other';

/**
 * How far the data tell where an origin's money came from: to its source (a bank account, a reward, a loan), only to its arrival (nobody
 * in the data sent it, or a gift, whose giver is not in the data), or not even how it arrived ("missing").
 */
export type FundsKnown = 'origin' | 'arrival' | 'nothing';

/** A transaction on the way between an origin and the target. */
export type FundsStepKind =
  /** One asset exchanged for another: a purchase, a sale, a swap, a currency exchange. */
  | 'trade'
  /** Moved between two own wallets. */
  | 'transfer'
  /** Coins became a token that stands for them, or came back for it (receipt, pool, new token version). */
  | 'conversion';

export interface FundsAmount {
  asset: AssetSymbol;
  amount: DecimalString;
  /**
   * Euro value of the amount: what it was worth when it came in — the purchase cost
   * of coins (their market value for rewards and deposits), the nominal value of
   * euros; for the target its market value when it left. null: no price known.
   */
  valueEur: DecimalString | null;
}

export interface FundsNode {
  /** "target", the id of the transaction (the first one for a transfer or a linked trade), or "missing:…". */
  id: string;
  role: 'target' | 'step' | 'origin';
  kind: 'target' | FundsStepKind | FundsOriginKind;
  /** The transactions behind the node (a transfer: withdrawal and deposit); empty for a planned target and a missing part. */
  txIds: string[];
  timestamp: number;
  date: LocalDate;
  wallet: WalletId;
  /** A transfer: the receiving wallet; the target: where it went (the receiving own wallet of a transfer). */
  toWallet?: WalletId;
  /** 1 = the target; every other node is one below the lowest of what it paid for (longest path). */
  level: number;
  /** The followed part of what this transaction brought in and passed on (the target: what left). */
  amount: FundsAmount;
  /** The followed part of what was given for it (a trade: the assets paid incl. fees; a transfer: what was sent). */
  given: FundsAmount[];
  /** amount − given (a trade: its gain or loss on the followed part; the target: price change since the coins came in). */
  changeEur?: DecimalString | null;
  /** An income category, the lot origin or the transaction label behind an origin. */
  detail?: IncomeCategory | string;
}

/** Money flowing from the transaction that brought it in to the one that used it. */
export interface FundsEdge {
  from: string;
  to: string;
  asset: AssetSymbol;
  amount: DecimalString;
  /** Value when it came in (see {@link FundsAmount.valueEur}). */
  valueEur: DecimalString | null;
}

export interface FundsOriginTotal {
  kind: FundsOriginKind;
  known: FundsKnown;
  /** Sum of the origins of this kind; unknown values count as 0 (see `unpriced`). */
  valueEur: DecimalString;
  /** Some of them have no known value: there was no price on the day they came in. */
  unpriced?: true;
  /** Share of all origins (0…1); null: some origin has no known value, so nobody can say. */
  share: DecimalString | null;
  nodeIds: string[];
}

export interface FundsTrace {
  status: 'ok';
  target: FundsTarget;
  /** What left (or would leave). */
  wallet: WalletId;
  toWallet?: WalletId;
  asset: AssetSymbol;
  amount: DecimalString;
  timestamp: number;
  date: LocalDate;
  /** Value of the outflow: euros at face value; crypto at the market price (planned: the price given), else at cost. */
  valueEur: DecimalString | null;
  valueSource: 'eur' | 'market' | 'entered' | 'cost' | 'none';
  price?: PricePoint;
  nodes: FundsNode[];
  edges: FundsEdge[];
  /** By kind, largest first. */
  origins: FundsOriginTotal[];
  /** How far all of the money is known: as far as the origin that is known least. */
  known: FundsKnown;
  originsEur: DecimalString;
  /** valueEur − originsEur: gains and losses on the way (trades, price changes until the payout, fees). null: one of the two is not known. */
  changeEur: DecimalString | null;
  /** false if some value is unknown (no price) — sums count it as 0. */
  complete: boolean;
  /** Issues concerning a transaction on the path (or the wallets and coins of a balance difference). */
  issueIds: string[];
  /** Wallets on the path with their number of transactions in the trace. */
  wallets: { wallet: WalletId; transactions: number }[];
  /** First and last day of the trace. */
  period: { from: LocalDate; to: LocalDate };
  explanation: Explanation;
}

export interface FundsRejected {
  status: 'unknown-transaction' | 'no-outflow' | 'invalid-amount' | 'before-last-transaction' | 'pooled-transfer';
  explanation: Explanation;
}

export type FundsResult = FundsTrace | FundsRejected;
