import type { AnswerRef, AssetAmount, AssetSymbol, DecimalString, LocalDate, Transaction, TxLabel, WalletId } from './model/index.js';
import type { Explanation, ExplanationStep } from './explain/explanation.js';

/* ------------------------------------------------------------------------ */
/* Input                                                                    */
/* ------------------------------------------------------------------------ */

/** Where a price came from — always shown to the user next to the value. */
export interface PriceSource {
  /** e.g. "bitstamp", "ecb", "manual" */
  provider: string;
  /** e.g. "BTC/EUR", "USD/EUR" */
  pair: string;
  /** e.g. "hourly-close", "daily-close", "ecb-reference-rate" */
  method: string;
  /** Start of the candle / reference date actually used (ISO timestamp or date). */
  at: string;
  /** Free text, e.g. "USD price × ECB USD/EUR rate of 2019-03-11". */
  note?: string;
  /**
   * Nobody traded the pair in the hour of `at`: the price is the last earlier one, repeated by the exchange. Since when, as far as the
   * price source knows (ISO timestamp): nobody has traded from then on, perhaps longer.
   */
  quietSince?: string;
}

/**
 * The same coin's price from a second exchange at the same hour — set by the
 * price source to catch an odd candle of a thin market.
 */
export interface PriceCheck {
  provider: string;
  pair: string;
  method: string;
  at: string;
  eur: DecimalString;
  /** (price − check) ÷ check, e.g. "0.0123" = the price used is 1.23 % above the check. */
  deviation: DecimalString;
}

/** Price of one unit of `asset` in EUR at (around) `timestamp`. */
export interface PricePoint {
  asset: AssetSymbol;
  timestamp: number;
  eur: DecimalString;
  source: PriceSource;
  /** A second source's price for comparison, if one exists. */
  check?: PriceCheck;
  /** A token without a market price, valued by the coins one unit gives back (see {@link TokenRate}). */
  standsFor?: AssetAmount;
}

/** What one unit of a receipt or wrapped token is worth in coins, as the user's deposits and returns show it (1 AWETH = 1 WETH). */
export interface TokenRate {
  token: AssetSymbol;
  asset: AssetSymbol;
  perToken: DecimalString;
  since: number;
}

/** What the engine needs priced — produced by {@link collectPriceRequests}. */
export interface PriceRequest {
  asset: AssetSymbol;
  timestamp: number;
}

/**
 * Read-only price lookup the engine is given. The engine itself never fetches
 * anything; the application resolves {@link PriceRequest}s first (from whatever source it uses)
 * and passes the results in. That keeps the engine pure and testable.
 */
export interface PriceBook {
  get(asset: AssetSymbol, timestamp: number): PricePoint | undefined;
}

/** Decisions the user made on top of the imported data. Imported data itself is never mutated. */
export interface UserOverrides {
  /**
   * What a transaction was worth in euros, all of it: what came, or what left where nothing came, without the fee. Income that is
   * only a part of what came has its share. Where nothing but the fee is worth anything for the tax (coins moved, given away, put
   * into a protocol), it is what the fee was worth.
   */
  transactionValuesEur?: Record<string, DecimalString>;
  /** Transactions to leave out of the calculation (e.g. duplicates). */
  ignoredTransactionIds?: string[];
  /**
   * Coins the user called spam (sent unasked, worthless): every transaction that moves only them is left out; a network
   * fee paid in another coin still counts. One that gave or got another coin for them counts as it is.
   */
  spamAssets?: AssetSymbol[];
  /**
   * Manually linked withdrawal → deposit pairs (own-wallet transfers). They win over automatic matching. Several pairs may share
   * one end: a withdrawal that arrived in parts, or several withdrawals that arrived as one deposit. `answer`: the answer a link
   * came from, where an application asked; it changes nothing.
   */
  manualTransferLinks?: { withdrawalId: string; depositId: string; answer?: AnswerRef }[];
  /**
   * Withdrawal → deposit pairs the automatic matching must not link (the user
   * said they are not one transfer). The matcher then tries the next candidate.
   */
  rejectedTransferLinks?: { withdrawalId: string; depositId: string }[];
  /**
   * Manually linked outgoing → incoming pairs in *different* wallets that are one
   * trade (e.g. EUR paid at one place, coins delivered to another wallet). The one only gives, the other only
   * receives: a link with a row that is a whole trade already is not applied.
   */
  manualTradeLinks?: { outgoingId: string; incomingId: string; answer?: AnswerRef }[];
  /**
   * Type corrections: transaction id → label to use instead of the imported one
   * (e.g. a "deposit" that was a staking reward). Must fit the transaction's
   * sides (`compatibleLabels`), otherwise it is not applied and an issue says so.
   */
  labels?: Record<string, TxLabel>;
  /**
   * Balances the user stated for a wallet ("the exchange shows 0.25 BTC", "this account is closed").
   * Compared with the calculated balance; a difference means transactions are missing.
   */
  statedBalances?: StatedBalance[];
  /**
   * Where two exchanges disagree about a coin's price (issue "uncertain-price"), the user's choice:
   * key {@link priceChoiceKey} (transaction id + asset) → "check" = take the second exchange's price,
   * "primary" = keep the price of the documented order (the user checked it).
   */
  priceChoices?: Record<string, PriceChoice>;
  /**
   * Prices set by hand: coin and hour ({@link manualPriceKey}) → euros for one coin, with the reason. A price counts for
   * every transaction of that coin in that hour, in place of a source's price; the explanation and the report say so
   * (BMF Rz. 90: changes by hand are fine when marked and reasoned).
   */
  manualPrices?: Record<string, ManualPrice>;
  /**
   * The source a coin's prices are asked from first (coin → source id such as "binance", "livecoinwatch"), in place of
   * the documented order; where it has no price for an hour, the documented order answers. Read by whoever fills the
   * price book (the engine itself only gets prices); the report lists each rule.
   */
  priceSources?: Record<AssetSymbol, string>;
  /**
   * A gift received (type "gift-in"): when and for how much the giver bought the coins, which the recipient takes over.
   * Transaction id → its parts (coins the giver bought at different times); the amounts add up to the gift.
   */
  giftOrigins?: Record<string, GiftOrigin[]>;
  /**
   * An airdrop (type "airdrop"): what the user did for it, asked by the issue "airdrop-question". "service" — tasks, posts, personal data
   * beyond the address: calculated as received for a service (type "bounty"); "nothing" and "raffle" (something was
   * done, but a draw decided who received it) keep it an airdrop, now stated instead of assumed.
   */
  airdropAnswers?: Record<string, AirdropAnswer>;
  /**
   * Time corrections: transaction id → the moment (UTC milliseconds) to calculate it at instead of the recorded one. For
   * two records whose clocks differ — a sale recorded seconds before the purchase of the coins it sold (the issue offers the
   * moment just after they arrived, {@link Issue.laterArrival}) — or, with a reason ({@link reasons}), a moment the user
   * knows better than the source. Every result of the transaction names the recorded time.
   */
  timestamps?: Record<string, number>;
  /**
   * Fee corrections: transaction id → the fee really paid, in place of the recorded one or where the source names none;
   * `null` = none was paid. Beside the amounts, like `Transaction.fee`. Every result names what was recorded.
   */
  fees?: Record<string, AssetAmount | null>;
  /**
   * Imported transactions the user replaced with an entry of their own, for what no other correction can say (a wrong
   * amount, coin, wallet): id of the imported one → id of the entry. The imported one is left out ({@link leftOutIds})
   * but stays visible; the entry's results and the report name it. Also where the entry does not count either (it is not in
   * the data, left out, or leads back to the one it replaces): the issue "replacement-missing" says so.
   */
  replacements?: Record<string, string>;
  /** Why the user set a value, a time, a fee, replaced a transaction or left it out: key {@link reasonKey} (BMF Rz. 90: marked and reasoned). */
  reasons?: Record<string, CorrectionReason>;
  /**
   * Coins bought and delivered later, perhaps in parts: a token sale (ICO, IDO), a launchpad, tokens that vest. One
   * payment each, any number of deliveries of one coin; each delivery costs its share of the price.
   */
  tokenSales?: TokenSale[];
  /**
   * Assumptions of the calculation the user looked at and says are right: key {@link confirmKey} (transaction
   * id + which assumption). The figures stay as they are; it is no question any more, and the explanation and the report
   * name it as the user's statement.
   */
  confirmed?: Record<string, true>;
  /**
   * The protocol coins went into or came back from (transaction id → name), where the data do not say it: what came back
   * is looked for among the deposits of the same name first.
   */
  protocols?: Record<string, string>;
  /**
   * Questions the user looked at and leaves as the calculation answers them ({@link acceptedQuestion} makes one of an issue): they
   * know no better, or it does not matter to them. No figure changes. The question stays in the result, marked ({@link Issue.accepted}) and
   * with the user's statement in its explanation, but is open no more: it is no part of {@link EngineResult.ranges}. Once it is about
   * something else (more coins missing, another difference) it is asked again.
   */
  accepted?: AcceptedQuestion[];
}

/** What a question is about, as `UserOverrides.accepted` keeps it. `wallet`: only of a question without transactions (a balance). */
export interface AcceptedQuestion {
  code: IssueCode;
  txIds: string[];
  wallet?: WalletId;
  asset?: AssetSymbol;
  amount?: DecimalString;
}

/**
 * An assumption the user can confirm (`UserOverrides.confirmed`), named like the issue that asks about it. The other answer
 * to "protocol-rest" is "protocol-gone": what the protocol kept will not come back, the coins are lost. The other answer to
 * "transfer-loss" (what did not arrive was the fee) is "transfer-rest": the coins are somewhere else or lost, and not sold.
 * "lost-coins": they are lost, and no loss is deducted for them (the default view of `EngineSettings.lostCoins`).
 * "forced-liquidation", "loan-view", "pool-view", "prediction-market": the view that counts stays, for these transactions; a new
 * one is asked about again. "hard-fork-simplified": the coins stay acquired for 0 €. What is no part of the calculation and
 * looked after elsewhere: "money-interest" (taxed by the bank or entered in the return), "foreign-currency", "reportable-trade".
 * "unmatched-withdrawal": the coins went to a wallet of the user's own that is not in the data.
 * "possible-cross-wallet-trade", "possible-delisting-trade": the two are no trade; confirmed for both of them.
 * "own-money": foreign money the account did not have was the user's own, from outside the accounts in the data (cash, a bank account
 * abroad). It answers "missing-history" for money only, and it stays counted without a currency gain. Coins have no such answer.
 */
export type ConfirmedAssumption = 'protocol-surplus' | 'transfer-loss' | 'transfer-rest' | 'came-back' | 'business-question' | 'same-coin-trade' | 'unusual-trade-price' | 'protocol-mix' | 'protocol-rest' | 'protocol-gone' | 'lost-coins'
  | 'forced-liquidation' | 'loan-view' | 'pool-view' | 'prediction-market' | 'hard-fork-simplified' | 'money-interest' | 'foreign-currency' | 'reportable-trade'
  | 'unmatched-withdrawal' | 'possible-cross-wallet-trade' | 'possible-delisting-trade' | 'own-money';

/** Key of `UserOverrides.confirmed`: one answer per transaction and assumption. */
export const confirmKey = (txId: string, what: ConfirmedAssumption): string => `${txId}|${what}`;

/** Transaction id and assumption of a `confirmed` key. */
export function parseConfirmKey(key: string): { txId: string; what: ConfirmedAssumption } {
  const at = key.lastIndexOf('|');
  return { txId: key.slice(0, at), what: key.slice(at + 1) as ConfirmedAssumption };
}

/** What a reason is given for; for a replacement the transaction is the user's own entry. */
export type ReasonedCorrection = 'value' | 'time' | 'fee' | 'replacement' | 'left-out';

/** Why something was corrected by hand (`UserOverrides.reasons`). */
export interface CorrectionReason {
  /** In the user's words (printed in the report). */
  reason: string;
  /** What proves it, if the user said so: an invoice, a statement, a link. */
  evidence?: string;
}

/** Key of `UserOverrides.reasons`: one reason per transaction and what was corrected. */
export const reasonKey = (txId: string, what: ReasonedCorrection): string => `${txId}|${what}`;

/** Transaction id and corrected thing of a `reasons` key. */
export function parseReasonKey(key: string): { txId: string; what: ReasonedCorrection } {
  const at = key.lastIndexOf('|');
  return { txId: key.slice(0, at), what: key.slice(at + 1) as ReasonedCorrection };
}

/** A reason and its evidence, as explanations show it; '' if none was given. */
export const reasonWords = (r: CorrectionReason | undefined): string => (!r ? '' : r.evidence ? `${r.reason}; ${r.evidence}` : r.reason);

/** The reason given for a correction, in words. */
export const reasonText = (overrides: Pick<UserOverrides, 'reasons'>, txId: string, what: ReasonedCorrection): string => reasonWords(overrides.reasons?.[reasonKey(txId, what)]);

/** Transactions that do not count: left out by the user, or replaced with an entry of their own. */
export const leftOutIds = (overrides: Pick<UserOverrides, 'ignoredTransactionIds' | 'replacements'>): Set<string> =>
  new Set([...(overrides.ignoredTransactionIds ?? []), ...Object.keys(overrides.replacements ?? {})]);

/** One of {@link leftOutIds}. */
export const isLeftOut = (overrides: Pick<UserOverrides, 'ignoredTransactionIds' | 'replacements'>, txId: string): boolean =>
  overrides.replacements?.[txId] !== undefined || (overrides.ignoredTransactionIds?.includes(txId) ?? false);

/** A purchase paid once and delivered later (`UserOverrides.tokenSales`). */
export interface TokenSale {
  /** The payment: a transaction with an outgoing side (the coins or money paid). */
  paymentId: string;
  /** The deliveries: transactions with only an incoming side, all of the same coin. */
  deliveryIds: string[];
  /** Coins bought in all, when more are still to come (the vesting is not over); else the deliveries together. */
  total?: DecimalString;
  /**
   * The day the purchase was agreed counts for the holding period, because the user keeps documents of it; else each
   * delivery counts from when it arrived, the time the wallet or the platform shows.
   */
  contractDate?: true;
}

export type AirdropAnswer = 'nothing' | 'service' | 'raffle';

/** A part of a gift as the giver bought it. */
export interface GiftOrigin {
  amount: DecimalString;
  /** The giver's day of purchase (Berlin). */
  acquiredDate: LocalDate;
  /** What the giver paid for this part, in euros. */
  costEur: DecimalString;
}

export type PriceChoice = 'primary' | 'check';

/** A price set by hand (`UserOverrides.manualPrices`). */
export interface ManualPrice {
  /** Euros for one coin. */
  eur: DecimalString;
  /** Why, in the user's words (printed in the report). */
  reason: string;
  /** Where the price comes from, if the user said so: a link, a document. */
  evidence?: string;
}

const HOUR_MS = 3_600_000;

/** Key of `UserOverrides.manualPrices`: the coin (upper case) and the start of the hour in UTC, "BTC|2024-02-12T10:00:00Z". */
export const manualPriceKey = (asset: AssetSymbol, timestamp: number): string =>
  `${asset.toUpperCase()}|${new Date(timestamp - (((timestamp % HOUR_MS) + HOUR_MS) % HOUR_MS)).toISOString().replace('.000Z', 'Z')}`;

/** Coin and start of the hour (ms) of a `manualPrices` key. */
export function parseManualPriceKey(key: string): { asset: AssetSymbol; hour: number } {
  const at = key.lastIndexOf('|');
  return { asset: key.slice(0, at), hour: Date.parse(key.slice(at + 1)) };
}

/** Key of `UserOverrides.priceChoices`: one choice per transaction and coin. */
export const priceChoiceKey = (txId: string, asset: AssetSymbol): string => `${txId}|${asset}`;

/** Transaction id and coin of a `priceChoices` key. */
export function parsePriceChoiceKey(key: string): { txId: string; asset: AssetSymbol } {
  const at = key.lastIndexOf('|');
  return { txId: key.slice(0, at), asset: key.slice(at + 1) };
}

/** A real balance of one coin in one wallet at a point in time, as stated by the user. */
export interface StatedBalance {
  wallet: WalletId;
  asset: AssetSymbol;
  /** The moment the balance refers to (UTC ms): when it was entered, or the end of 31 December. */
  at: number;
  amount: DecimalString;
  /** "entered": typed in from the platform; "account-closed": the user said the account is empty. */
  source: 'entered' | 'account-closed';
}

/** A balance an imported file states (a statement with a balance column). */
export interface FileBalance extends Omit<StatedBalance, 'source'> {
  source: 'export';
  file: string;
  /** Differences up to this are rounding in the file. */
  tolerance: DecimalString;
  /** Where the file and the transactions first part, if they do: between here and `at` something is missing or doubled. */
  since?: number;
  /** Stated by the blockchain (a wallet read by address), not by an exchange's file. */
  blockchain?: true;
}

export type CostBasisScope =
  /** Separate FIFO queue per wallet/exchange account (BMF 06.03.2025 Rz. 61). Default. */
  | 'per-wallet'
  /** One FIFO queue per asset across all wallets. */
  | 'universal';

/**
 * Which units leave first. The calculation is "fifo"; the others exist only to see whether somebody else calculated that
 * way (compare/) and are no setting.
 */
export type LotOrder = 'fifo' | 'lifo' | 'average';

export interface EngineSettings {
  jurisdiction: 'DE';
  costBasisScope: CostBasisScope;
  /**
   * Max time between withdrawal and deposit to auto-link them as a transfer. Up to 48 hours they are linked as well if at least 99 % of
   * the coins arrived and no other movement fits.
   */
  transferMatchWindowMs: number;
  /** Minimum share of the sent amount that must arrive (the rest is the network fee; far more than a fee takes is asked about). */
  transferMinReceivedRatio: number;
  /**
   * Fees paid in crypto (network fees, fees in a token other than the trade's):
   *  - "disposal": paying with coins is a disposal of those coins (default; consistent with BMF Rz. 54/60)
   *  - "neutral": the coins just leave the balance.
   * Disputed — see docs/rules-de.md.
   */
  cryptoFeeTreatment: 'disposal' | 'neutral';
  /**
   * The fee of a swap of two coins, which is a sale and a purchase in one:
   *  - "selling-cost": cost of selling the coin given (default; BMF Rz. 59 sentence 2)
   *  - "acquisition-cost": part of what the coin received cost (the other view).
   * Disputed — see docs/rules-de.md.
   */
  swapFees: 'selling-cost' | 'acquisition-cost';
  /** Track foreign fiat (USD, …) as § 23 assets with lots (H 23 EStH "Fremdwährungsbeträge"). */
  trackForeignFiat: boolean;
  /** Whether selling airdropped coins (received without service) within one year is taxable under § 23. Disputed. */
  airdropSaleTaxable: boolean;
  /**
   * Coins that leave the collateral balance to settle a derivative loss or fee:
   *  - "disposal": giving up the coins is a disposal of them at market value (default; like paying with crypto, BMF Rz. 54)
   *  - "neutral": the coins just leave the balance; only the derivative result counts.
   * A profit paid out in coins is always an acquisition at market value. Disputed — see docs/rules-de.md.
   */
  derivativeLossSettlement: 'disposal' | 'neutral';
  /**
   * Coins borrowed and paid back in kind:
   *  - "loan": borrowing is no purchase and paying back no sale; selling borrowed coins is a short sale whose
   *    cost is the price of the coins that replace them (default; BFH 30.11.2010, VIII R 58/07 on foreign-currency loans)
   *  - "market-value": coins received are a purchase at market value, paying back is a sale (the other view).
   * Disputed — see docs/rules-de.md.
   */
  cryptoLoans: 'loan' | 'market-value';
  /**
   * Receipt and wrapped tokens (aETH, cUSDC, WETH, collateral):
   *  - "neutral": the token stands for the coins, their date and cost continue (default)
   *  - "swap": getting and giving back the token are swaps.
   */
  receiptTokens: 'neutral' | 'swap';
  /**
   * Liquidity pools (coins ↔ LP tokens): "neutral" (default; the tax administration's provisional view of 2026)
   * or "swap" (part of the literature).
   */
  liquidityPools: 'neutral' | 'swap';
  /**
   * Planned reform of crypto taxation from 2027 (BMF Referentenentwurf of 30.09.2026 — not law):
   *  - "off": current law only (default while the reform is not enacted)
   *  - "draft": coins acquired from 01.01.2027 are "new holdings" whose gains are capital income
   *    (no holding period), staking/lending income from 2027 is capital income.
   * Flip the default here once the law is enacted.
   */
  cryptoReform2027: 'off' | 'draft';
  /**
   * The day the user became resident in Germany (moved here: a home or habitual abode, § 1 Abs. 1 EStG); undefined =
   * resident throughout. Sales and income before it are not German income and in no total; coins bought before keep
   * their date and cost.
   */
  residentSince?: LocalDate;
  /**
   * The user's answer per coin: is it a security in token form (a certificate on a share or ETF, a derivative contract,
   * a share)? An answer wins over the list of known ones (`knownTokenisedSecurity`); a coin without one follows the list.
   */
  securityTokens?: Record<AssetSymbol, boolean>;
  /**
   * Coins lost or stolen (lost keys, a hack, a scam, a platform's insolvency — the label "lost"):
   *  - "neutral": they just leave; losing coins is no sale, so no loss (default; the prevailing view, the tax
   *    administration's answer of 2022)
   *  - "loss": a disposal for 0 €, a loss when they were held one year or less (the other view).
   * Disputed — see docs/rules-de.md.
   */
  lostCoins: 'neutral' | 'loss';
  /**
   * Collateral the platform sold or took to pay a debt back (the label "liquidation"):
   *  - "disposal": a sale like any other: whoever could have prevented it by paying sells by their own will (default;
   *    BFH 12.11.2024, IX R 6/24 on forced auctions)
   *  - "neutral": lost against one's will, no sale, neither gain nor loss (after BFH 23.07.2019, IX R 28/18 on expropriation).
   * Disputed for crypto — see docs/rules-de.md.
   */
  forcedLiquidation: 'disposal' | 'neutral';
  /**
   * Results of prediction-market positions (shares on the outcome of an event; types "prediction-profit" and
   * "prediction-loss"):
   *  - "private-sale": the shares are tokens like other crypto assets, closing the position (selling or redeeming them)
   *    is a private sale; only its result is known: the gain or loss, the position bought within the year (default)
   *  - "derivative": a forward transaction, a binary option on the event: capital income
   *  - "bet": a bet: no income of any kind, the result counts nowhere.
   * Disputed, no word of the tax administration — see docs/rules-de.md.
   */
  predictionMarkets: 'private-sale' | 'derivative' | 'bet';
}

export const DEFAULT_SETTINGS: EngineSettings = {
  jurisdiction: 'DE',
  costBasisScope: 'per-wallet',
  transferMatchWindowMs: 2 * 60 * 60 * 1000,
  transferMinReceivedRatio: 0.9,
  cryptoFeeTreatment: 'disposal',
  swapFees: 'selling-cost',
  trackForeignFiat: true,
  airdropSaleTaxable: true,
  derivativeLossSettlement: 'disposal',
  cryptoLoans: 'loan',
  receiptTokens: 'neutral',
  liquidityPools: 'neutral',
  cryptoReform2027: 'off',
  lostCoins: 'neutral',
  forcedLiquidation: 'disposal',
  predictionMarkets: 'private-sale',
};

/**
 * Figures from outside the imported transactions that the yearly result depends
 * on, entered by the user. The jurisdiction interprets them (Germany: § 23 Abs. 3
 * EStG — Freigrenze test and loss offsetting across all private sales).
 */
export interface TaxInputs {
  /** Per tax year. */
  years?: Record<number, TaxYearInput>;
  /**
   * Remaining loss carry-forward from private sales at the end of a year, as stated in the tax office's notices
   * (Verlustfeststellungsbescheide), by year: `{ 2023: '1200', 2025: '300' }`. Each replaces the computed carry-forward from
   * the year after it on; and a loss it still names did not go back to the year before.
   */
  lossCarryForward?: Record<number, DecimalString>;
}

/**
 * The other person of a joint return (Germany: §§ 26, 26b EStG). They take part in the losses only, because what a loss of the one took
 * off the other's gain is not there for another year of the one; and in the one line of the Anlage KAP that asks about both. The joint
 * figures themselves: `assessJointly`.
 */
export interface SpouseInput {
  /** What the person of this calculation and the spouse are called in the explanations. */
  myName: string;
  name: string;
  /** The first year assessed together; left out: every year. */
  from?: number;
  /** What `personFigures` gives for the spouse's own calculation. */
  figures: SpouseFigures;
}

/** Capital income from the data and entered, and what banks used of the allowance for income not declared, as entered. */
export interface SpouseCapital {
  netEur: DecimalString;
  otherNetEur: DecimalString;
  allowanceUsedElsewhereEur?: DecimalString;
}

export interface SpouseFigures {
  years: { year: number; sales: { netEur: DecimalString; otherNetEur: DecimalString; waiveLossCarryBack?: true }; capital?: SpouseCapital }[];
  /** As {@link TaxInputs.lossCarryForward}. */
  lossCarryForward?: Record<number, DecimalString>;
}

export interface TaxYearInput {
  /** Net gain (+) or loss (−) from other private sales of the year: gold, foreign currency, real estate, other assets. */
  otherPrivateSalesEur?: DecimalString;
  /**
   * Income from services besides the imported rewards (commissions, letting things now and then), before costs. Germany:
   * § 22 Nr. 3 EStG has one exemption limit for all of it.
   */
  otherServicesIncomeEur?: DecimalString;
  /** Costs of the year's income from services, the rewards and the other: hardware, power, software (Germany: Werbungskosten). */
  servicesCostsEur?: DecimalString;
  /** Do not carry this year's loss back to the previous year (application under § 10d Abs. 1 S. 6 EStG). */
  waiveLossCarryBack?: boolean;
  /**
   * Net capital income (+) or loss (−) of the year that is not in the imported data: bank interest,
   * dividends, fund and share gains, … Germany: shares the saver's allowance and the loss offset of § 20 EStG. Losses on
   * shares belong in it only as far as there are gains on shares (§ 20 Abs. 6 Satz 4 EStG).
   */
  otherCapitalIncomeEur?: DecimalString;
  /**
   * How much of the saver's allowance banks used for income that is neither in the data nor in `otherCapitalIncomeEur`.
   * Germany: exemption orders (Freistellungsaufträge, § 44a EStG); the bank's yearly tax statement names the amount.
   */
  allowanceUsedElsewhereEur?: DecimalString;
}

export interface EngineInput {
  transactions: Transaction[];
  prices: PriceBook;
  settings?: Partial<EngineSettings>;
  overrides?: UserOverrides;
  taxInputs?: TaxInputs;
  /** The other person of a joint return. */
  spouse?: SpouseInput;
  /** Balances the imported files state, to compare with the calculated ones. */
  fileBalances?: FileBalance[];
  /**
   * What coins bought or sold for money were worth at the market in the hour of the trade, where the caller knows (the trades: `moneyTrades`).
   * Nothing is valued with them, the money paid is the price: a trade far from them is asked about (`unusual-trade-price`). Without them nobody asks.
   */
  marketPrices?: PricePoint[];
  /** Only for looking for the reason why another calculation differs (compare/): never a result to report. */
  lotOrder?: LotOrder;
}

/* ------------------------------------------------------------------------ */
/* Output                                                                   */
/* ------------------------------------------------------------------------ */

/** How a lot came into existence. Drives tax treatment of its later disposal. */
export type LotOrigin =
  | 'purchase' // bought with fiat
  | 'swap' // received in a crypto-to-crypto trade
  | 'income' // § 22 Nr. 3 income (staking, lending, …)
  | 'airdrop'
  | 'hard-fork'
  | 'gift'
  | 'deposit-unknown' // deposit we could not link to one of the user's wallets
  | 'non-taxable-in'
  | 'derivative' // paid out as the profit of a derivative position, acquired at market value
  | 'prediction' // paid out by a prediction-market position, acquired at market value
  | 'loan' // borrowed: not the user's purchase; the cost is only the market value when it was received
  | 'pay' // received as pay for work whose income is declared elsewhere (wages, business income), acquired at market value
  | 'missing-history' // synthetic lot created to cover a disposal larger than known holdings
  | 'own-money' // foreign money from outside the accounts in the data, by the user's word; counted without a currency gain
  | 'position'; // a position known only by its result (a prediction market's): bought within the year, assumed

export interface Lot {
  id: string;
  asset: AssetSymbol;
  /** Wallet the lot currently sits in. */
  wallet: WalletId;
  /** Wallet where it was originally acquired. */
  acquiredIn: WalletId;
  acquiredAt: number;
  acquiredDate: LocalDate;
  originalAmount: DecimalString;
  remainingAmount: DecimalString;
  /** Cost of the remaining amount (proportional), EUR. */
  remainingCostEur: DecimalString;
  origin: LotOrigin;
  /** Transaction that created the lot. */
  originTxId: string;
  /**
   * First calendar day on which a disposal is tax-free (German holding period);
   * null if it never becomes tax-free (a new holding under the 2027 reform draft).
   */
  taxFreeFrom: LocalDate | null;
  /**
   * Only a share of a liquidity pool: when its coins went in. The tokens of one deposit leave together, the oldest deposit
   * first: a part of them takes the same part of each of its lots.
   */
  pooledAt?: number;
}

/** A piece taken out of a lot. */
export interface LotOutflow {
  timestamp: number;
  txId: string;
  amount: DecimalString;
  /**
   * Id of the lot the piece became in another wallet (a transfer). Absent: the
   * piece left the holdings — sold, swapped, spent, given away, lost, sent to an
   * unknown address or paid as a fee.
   */
  movedTo?: string;
}

/** Part of a lot's cost that went to the coins of a hard fork: the coins stay, what is left of them cost less from then on. */
export interface LotCostMove {
  /** The moment of the fork. */
  timestamp: number;
  /** The transaction that credited the forked coins (perhaps later). */
  txId: string;
  /** The coin that took the cost over. */
  to: AssetSymbol;
  costEur: DecimalString;
  /** How many of the lot's `outflows` came before it. */
  after: number;
}

/**
 * The life of one lot — generic lot accounting, no tax meaning: when and by which
 * transaction it came into its wallet, and every piece taken out since. A part
 * moved to another wallet becomes a new lot there (`movedFrom` points back), so
 * following `movedFrom` gives the path of coins from their acquisition to a sale.
 * With a pooled cost basis lots never move (they stay in the acquiring wallet).
 */
export interface LotHistory {
  id: string;
  asset: AssetSymbol;
  wallet: WalletId;
  acquiredIn: WalletId;
  acquiredAt: number;
  acquiredDate: LocalDate;
  origin: LotOrigin;
  originTxId: string;
  /** Amount that came into the wallet with this lot, and its cost (EUR). */
  amount: DecimalString;
  costEur: DecimalString;
  /** Fees in that cost, if any. Not on a lot moved here (`movedFrom`): it took its share of the earlier lot's cost. */
  feesEur?: DecimalString;
  /** When it came into the wallet: the acquisition, or the arrival of a transfer. */
  since: number;
  sinceTxId: string;
  /** The lot it was split off from when moved here. */
  movedFrom?: string;
  outflows: LotOutflow[];
  /** Cost that went to the coins of a hard fork, in order (absent: none). `lotChanges` replays it with the outflows. */
  costMoved?: LotCostMove[];
  remainingAmount: DecimalString;
  /** As on {@link Lot}. */
  taxFreeFrom: LocalDate | null;
}

export interface LotMatch {
  lotId: string;
  asset: AssetSymbol;
  amount: DecimalString;
  acquiredIn: WalletId;
  acquiredAt: number;
  acquiredDate: LocalDate;
  origin: LotOrigin;
  originTxId: string;
  costEur: DecimalString;
  proceedsEur: DecimalString;
  feesEur: DecimalString;
  gainEur: DecimalString;
  daysHeld: number;
  /** null: never tax-free (capital-income regime). */
  taxFreeFrom: LocalDate | null;
  /** true → counts for § 23 (private sales); false → outside the holding period, not taxable, or under `regime: 'capital'`. */
  taxable: boolean;
  /** The gain is capital income instead (Germany: § 20 EStG for new holdings under the 2027 reform draft). */
  regime?: 'capital';
  /**
   * The units were borrowed when they were sold. "covered": replaced by units bought later — `acquiredDate` is after
   * the sale, the holding period does not apply. "open": not replaced yet — the purchase price is unknown and the
   * result counted as 0 €.
   */
  short?: 'covered' | 'open';
  /** Why this lot is (not) taxable. */
  holding: ExplanationStep;
}

/** settlement: coins given up from the collateral to settle a derivative loss or fee. */
/** `liquidation`: collateral or margin coins sold by the platform to pay a debt; not under `forcedLiquidation: 'neutral'`. */
/** `lost`: coins lost or stolen, a disposal for 0 € only under the setting `lostCoins: 'loss'`. */
/** `position`: a position known only by its result (a prediction market's), closed: its gain or loss. */
export type DisposalKind = 'sale' | 'swap' | 'payment' | 'fee' | 'settlement' | 'liquidation' | 'lost' | 'position';

/** A § 23 relevant disposal of one asset. */
export interface Disposal {
  id: string;
  txId: string;
  timestamp: number;
  date: LocalDate;
  /** The year it counts in: that of `date`, or a later one (`receivedOn`). */
  taxYear: number;
  /** The day its proceeds were received, only where that puts it into a later year than the day of the sale. */
  receivedOn?: LocalDate;
  /** Before the user became resident (`EngineSettings.residentSince`): outside the country's tax, in no total. */
  outsideLiability?: true;
  wallet: WalletId;
  asset: AssetSymbol;
  amount: DecimalString;
  kind: DisposalKind;
  /** What was received, for display ("0.5 BTC → 21,000 EUR"). */
  counterAsset?: AssetSymbol;
  counterAmount?: DecimalString;
  proceedsEur: DecimalString;
  costEur: DecimalString;
  feesEur: DecimalString;
  gainEur: DecimalString;
  /** Gain of the parts that count for § 23 (private sales). */
  taxableGainEur: DecimalString;
  /** Gain of the parts outside the holding period (tax-free). */
  taxFreeGainEur: DecimalString;
  /** Gain of the parts that are capital income (matches with `regime: 'capital'`); only present if there are any. */
  capitalGainEur?: DecimalString;
  matches: LotMatch[];
  /** true if some of the sold units had no known purchase (missing history). */
  hasMissingHistory: boolean;
  explanation: Explanation;
}

export type IncomeCategory = 'staking' | 'interest' | 'mining' | 'masternode' | 'bounty' | 'cashback' | 'defi' | 'other';

/** § 22 Nr. 3 EStG income (staking, lending, …). */
export interface IncomeRecord {
  id: string;
  txId: string;
  timestamp: number;
  date: LocalDate;
  taxYear: number;
  /** Before the user became resident (`EngineSettings.residentSince`): outside the country's tax, in no total. */
  outsideLiability?: true;
  wallet: WalletId;
  asset: AssetSymbol;
  amount: DecimalString;
  category: IncomeCategory;
  valueEur: DecimalString;
  /** Capital income instead of other income (Germany: § 20 Abs. 1 Nr. 12 EStG-E, 2027 reform draft). */
  regime?: 'capital';
  explanation: Explanation;
}

export type CapitalIncomeKind =
  /** Realised profit of a derivative position (or funding received). */
  | 'derivative-profit'
  /** Realised loss of a derivative position (or funding paid). */
  | 'derivative-loss'
  /** Trading fee of a derivative position without a result in the same row. */
  | 'derivative-fee';

/**
 * Capital income (Germany: § 20 EStG) recorded from one transaction — today the
 * settled results of derivative positions. Every record carries its explanation.
 */
export interface CapitalIncomeRecord {
  id: string;
  txId: string;
  timestamp: number;
  date: LocalDate;
  taxYear: number;
  /** Before the user became resident (`EngineSettings.residentSince`): outside the country's tax, in no total. */
  outsideLiability?: true;
  wallet: WalletId;
  kind: CapitalIncomeKind;
  /** Settlement asset and amount of the result (for a fee-only record: of the fee). Always positive. */
  asset: AssetSymbol;
  amount: DecimalString;
  /** Result in EUR, signed: + profit, − loss, 0 for a fee-only record. */
  resultEur: DecimalString;
  /** Fees directly connected with the position, in EUR (≥ 0). */
  feesEur: DecimalString;
  /** resultEur − feesEur. */
  netEur: DecimalString;
  explanation: Explanation;
}

/** Tax-neutral events worth showing (transfers, gifts, airdrops, lost coins, …). */
export interface NeutralEvent {
  id: string;
  txIds: string[];
  timestamp: number;
  date: LocalDate;
  taxYear: number;
  kind:
    | 'transfer'
    | 'token-migration'
    | 'airdrop'
    | 'hard-fork'
    | 'gift-in'
    | 'gift-out'
    /** Utility tokens given back for the product or service they were issued for. */
    | 'redeemed'
    | 'lost'
    | 'unmatched-withdrawal'
    | 'unmatched-deposit'
    | 'non-taxable-in'
    | 'non-taxable-out'
    | 'transfer-fee'
    /** Collateral that left to settle a derivative loss or fee without a disposal (setting). */
    | 'derivative-settlement'
    /** Collateral taken in a forced liquidation, counted as no sale (setting). */
    | 'liquidation'
    /** Borrowed coins arrived / were paid back. */
    | 'loan-received'
    | 'loan-repaid'
    /** Coins became a receipt or LP token, or came back for it; date and cost continue. */
    | 'receipt-token'
    | 'liquidity-pool'
    /** Coins went into a protocol / came back from it. */
    | 'defi-deposit'
    | 'defi-withdrawal'
    /** Interest or fee of a margin position: a cost of the margin sales. */
    | 'margin-fee'
    /** Coins bought to replace coins sold before they were owned. */
    | 'short-cover'
    /** Coins received as pay for work: the income is declared elsewhere, the coins count as bought at market value. */
    | 'pay-received'
    /** Money paid for coins delivered later (a token sale); paid in coins, the payment is a disposal instead. */
    | 'token-sale-paid'
    /** Coins of a token sale delivered: bought for their share of the price. */
    | 'token-sale-delivery'
    /** The result of a prediction-market position counted as a bet: no income (setting). */
    | 'prediction-bet';
  wallet: WalletId;
  toWallet?: WalletId;
  asset: AssetSymbol;
  amount: DecimalString;
  valueEur?: DecimalString;
  /** Purchase lots that left / moved (documents moves between wallets, BMF Rz. 103). */
  lots?: LotMovement[];
  /** 'pay-received': wages or pay of a business. */
  pay?: PayKind;
  /** The moment whose market prices the explanation names, if not `timestamp` ('hard-fork': the fork, not the credit). */
  pricedAt?: number;
  explanation: Explanation;
}

/** Pay for work received in coins: wages from an employer, or pay for an invoice of a business or freelance work. */
export type PayKind = 'wage' | 'business';

/**
 * Coins received as pay in one year. The income is declared outside this report (Germany: wages in Anlage N from the
 * payslip, business income in the business's accounts); it is listed so the cost of the coins can be traced to it.
 */
export interface PayReceivedYear {
  eventIds: string[];
  wageEur: DecimalString;
  businessEur: DecimalString;
  explanation: Explanation;
}

/** Borrowed assets and how far they are paid back. */
export interface LoanRecord {
  txId: string;
  timestamp: number;
  date: LocalDate;
  wallet: WalletId;
  asset: AssetSymbol;
  amount: DecimalString;
  /** Still owed after the last transaction. */
  outstanding: DecimalString;
  repayments: { txId: string; timestamp: number; amount: DecimalString }[];
}

/** A (part of a) purchase lot that was moved or left without a sale. */
export interface LotMovement {
  lotId: string;
  amount: DecimalString;
  costEur: DecimalString;
  acquiredIn: WalletId;
  acquiredAt: number;
  acquiredDate: LocalDate;
  origin: LotOrigin;
}

export type IssueSeverity = 'error' | 'warning' | 'info';

export type IssueCode =
  | 'missing-history'
  | 'missing-price'
  | 'unmatched-deposit'
  | 'unmatched-withdrawal'
  | 'unsupported-transaction'
  | 'negative-fiat-balance'
  | 'foreign-currency'
  | 'gift-received'
  /** An airdrop with a market value: did the user do anything for it? Assumed not, until answered. */
  | 'airdrop-question'
  /** Interest paid on euros or dollars: capital income that is not in any total. */
  | 'money-interest'
  | 'hard-fork-simplified'
  | 'possible-cross-wallet-trade'
  /** A coin the platform took on delisting and what it paid for it later, booked apart: probably one trade. */
  | 'possible-delisting-trade'
  /** Foreign money left one wallet and about as much arrived in another within days: perhaps the same money. */
  | 'possible-money-transfer'
  /** A large trade on a platform abroad that may have to be reported beside the tax (Bundesbank); no effect on the tax. */
  | 'reportable-trade'
  | 'ambiguous-transfer'
  /** Coins left a wallet and about as many came back to it within days: counted as the same coins, asked. */
  | 'came-back'
  | 'label-correction-ignored'
  /** The user replaced a transaction with an entry of their own, and that entry is not in the data: neither counts. */
  | 'replacement-missing'
  | 'balance-mismatch'
  | 'uncertain-price'
  /** Nobody had traded at the market price used for a day or longer, and no second exchange had one to compare it with. */
  | 'old-price'
  /** Borrowed coins were sold and not replaced yet: the result of that sale is still open. */
  | 'open-short-sale'
  /** Coins were paid back for a loan that is not in the data. */
  | 'unknown-loan'
  /**
   * A trade whose two sides are worth very different amounts at the market: entered by hand or paid in money probably a typo, else
   * a price that is hardly that of these coins.
   */
  | 'unusual-trade-price'
  /** A coin known as a security in token form (a share or ETF certificate): counted as one until the user answers. */
  | 'security-token'
  /** Coins lost or stolen within their holding period: no loss is deducted (a disputed view; the setting `lostCoins`). */
  | 'lost-coins'
  /** Collateral sold by the platform: a sale in a disputed view (the setting `forcedLiquidation`), or its price is not in the data. */
  | 'forced-liquidation'
  /** Results of prediction-market positions in a year, counted in a disputed view (the setting `predictionMarkets`). */
  | 'prediction-market'
  /** Loans in coins: the other view of borrowing and paying back (the setting `cryptoLoans`) would noticeably change a year's tax. */
  | 'loan-view'
  /** Liquidity pools: the other view of joining and leaving one (the setting `liquidityPools`) would noticeably change a year's tax. */
  | 'pool-view'
  /** Many times what had gone in came back from a protocol: counted as its yield, but a deposit may be missing. */
  | 'protocol-surplus'
  /** More was lost between a withdrawal and its deposit than a network fee usually takes: no sale until the user says that it was the fee. */
  | 'transfer-loss'
  /** Mining or a node of the user's own in a year: private, or a business? Counted as private until answered. */
  | 'business-question'
  /** A trade gave a coin and received the same coin: counted as a move, no sale. */
  | 'same-coin-trade'
  /** Several deposits in protocols the data do not name are open, and what came back may be one of them with its yield. */
  | 'protocol-mix'
  /** Most of a deposit came back from a protocol, the rest never did. */
  | 'protocol-rest';

/** Something the user should review. Issues never block the calculation; they are listed with their impact. */
export interface Issue {
  id: string;
  code: IssueCode;
  severity: IssueSeverity;
  txIds: string[];
  timestamp: number;
  /** The issue is about the time from here to `timestamp` (a balance that differs: since when). */
  since?: number;
  wallet?: WalletId;
  asset?: AssetSymbol;
  /**
   * Quantity of `asset` concerned, where one is known (e.g. the shortfall of "sold more than you had"); in euros for an
   * "unusual-trade-price" (the gap), a "prediction-market" (the year's result) and a "business-question" (the year's rewards).
   */
  amount?: DecimalString;
  /** The two prices of an "uncertain-price" issue. */
  price?: PriceDoubt;
  /** The price of an "old-price" issue. */
  oldPrice?: OldPrice;
  /**
   * What was given and what was received, at the market, of an "unusual-trade-price" issue. `counted`: the side whose value
   * the calculation takes for both, because its coin has the more reliable price; without it both values count.
   */
  sides?: { givenEur: DecimalString; receivedEur: DecimalString; counted?: 'given' | 'received' };
  /**
   * A "missing-history" issue whose coins arrived in the wallet soon after (two records' clocks may differ): the arrivals
   * that cover the shortfall and a moment just after them, to calculate the transaction at ({@link UserOverrides.timestamps}).
   */
  laterArrival?: LaterArrival;
  /**
   * An "unmatched-withdrawal", "unmatched-deposit" or "possible-money-transfer" issue: the links ({@link UserOverrides.manualTransferLinks}) that would
   * make a transfer of it, because the amounts and times fit: coins that came back later, in parts, or in another wallet.
   */
  links?: { withdrawalId: string; depositId: string }[];
  /** A "protocol-mix" issue: the deposits still open, one of which may have come back. */
  deposits?: ProtocolDeposit[];
  explanation: Explanation;
  /** What the issue means for the tax result. */
  impact: IssueImpact;
  /** The user left it as calculated ({@link UserOverrides.accepted}): open no more. */
  accepted?: true;
}

/** Coins put into a protocol at one moment and not back yet. */
export interface ProtocolDeposit {
  /** Everything put in at that moment, other coins of a pool too. */
  txIds: string[];
  timestamp: number;
  /** What is still there of the coin the issue is about. */
  amount: DecimalString;
}

/** Coins that arrived just after a wallet lacked them: the transactions that brought them and the moment after the last. */
export interface LaterArrival {
  txIds: string[];
  /** One second after the last of them arrived. */
  at: number;
}

/** A market price a second exchange does not confirm (issue "uncertain-price"). */
export interface PriceDoubt {
  /** The price used (documented order), with the second exchange's price in `check`. */
  point: PricePoint & { check: PriceCheck };
  /** Value of the issue's amount at the price used and at the second exchange's price. */
  valueEur: DecimalString;
  checkValueEur: DecimalString;
  /** What the value is used for: where the other price would change the result. */
  uses: PriceUse[];
}

/** A market price from a time long before, which nothing confirms (issue "old-price"). */
export interface OldPrice {
  /** The price used; `source.quietSince` says since when nobody has traded there. */
  point: PricePoint;
  /** Value of the issue's amount at this price. */
  valueEur: DecimalString;
  /** What the value is used for: where a better price would change the result. */
  uses: PriceUse[];
}

export type PriceUse =
  /** Proceeds of disposing of `asset` (a sale, swap, payment, fee paid in coins). */
  | { kind: 'proceeds'; asset: AssetSymbol }
  /** Purchase price of the coins acquired (`asset`): matters when they are sold. */
  | { kind: 'cost'; asset: AssetSymbol }
  /** An income (its value, and the purchase price of the coins received). */
  | { kind: 'income' }
  /** A derivative result settled in coins: + profit, − loss or fee. */
  | { kind: 'derivative'; sign: 1 | -1 };

/** How much an issue can change the tax result. */
export type IssueImpactLevel =
  /** An assumption the engine made changes a taxable amount (e.g. coins counted as bought for 0 €). */
  | 'changes-tax'
  /** The assumption itself creates no tax, but the real facts may (e.g. a deposit that was a reward). */
  | 'may-change'
  /** The amount involved is not known (no price, transaction not calculated). */
  | 'unknown'
  /** Changes no tax amount, whatever the facts (e.g. the year stays below the exemption limit either way). */
  | 'none';

/** The parts of a tax year's result an issue can touch. */
export type TaxPot = 'private-sales' | 'other-income' | 'capital-income';

/** What an issue means for one pot of one tax year. */
export interface IssueEffect {
  year: number;
  pot: TaxPot;
  /**
   * "assumption": the amount is in the result because of an assumption (a gain on "bought for 0 €");
   * "possibility": the amount is not in the result but would be if the facts differ (a deposit that was a reward).
   */
  basis: 'assumption' | 'possibility';
  /** Alone the change moves nothing; with the other open questions of the year it can ('may-change'). */
  together?: true;
  /** The same change stands with every question of this kind: one answer (a setting) settles all of them, and it counts once. */
  shared?: IssueCode;
  /** Change of the pot's net result if the facts differ from the assumption: − an assumed gain, + a possible income, … */
  deltaEur: DecimalString;
  /** Whether that change moves the taxable amount ('changes-tax' / 'may-change') or not ('none'). */
  level: Exclude<IssueImpactLevel, 'unknown'>;
  /** Taxable amount of the pot without and with the change (exemption limit / allowance applied, before loss offsets). */
  taxableBeforeEur: DecimalString;
  taxableAfterEur: DecimalString;
  explanation: Explanation;
}

export interface IssueImpact {
  /** The strongest level of the effects; without effects the level of the issue kind. */
  level: IssueImpactLevel;
  /** Euro amount at stake: the largest change of the effects, else the value concerned; absent if unknown. */
  amountEur?: DecimalString;
  /** Per year and pot, oldest year first. */
  effects: IssueEffect[];
  /** What the issue is about in euros, followed by the effects' explanations. */
  explanation: Explanation;
}

/** What the open issues leave open in a tax year (only years that have one). */
export interface YearRange {
  year: number;
  /** The pots whose result can move, each with its lowest and highest result. */
  pots: ResultRange[];
  /** Ids of issues that may change the year by an amount nobody can say yet (no price, not calculated): no range holds them. */
  unrated: string[];
}

/** The lowest and highest net result of a pot that answers to the open issues can give; the report prints `resultEur` only. */
export interface ResultRange {
  pot: TaxPot;
  /** As calculated, with the user's other private sales or capital income: the figure the limit or allowance is tested on. */
  resultEur: DecimalString;
  lowEur: DecimalString;
  highEur: DecimalString;
  /** Taxable amounts at both ends (exemption limit / allowance applied, before loss offsets). */
  taxableLowEur: DecimalString;
  taxableHighEur: DecimalString;
  /** At one of the ends another amount is taxable than as calculated. */
  changesTax: boolean;
  /** The issues behind the range, in the order of the result's issues. */
  questions: RangeQuestion[];
  explanation: Explanation;
}

/** What an issue moves at the ends of a range: the results of all of them add up to low − result and high − result. */
export interface RangeQuestion {
  issueId: string;
  /** ≤ 0 */
  lowerEur: DecimalString;
  /** ≥ 0 */
  higherEur: DecimalString;
}

/** A stated balance compared with the calculation. */
export interface BalanceCheck extends Omit<StatedBalance, 'source'> {
  source: StatedBalance['source'] | FileBalance['source'];
  /** From a file: its name, and where the two first part. */
  file?: string;
  since?: number;
  /** The "file" is a wallet read from the blockchain. */
  blockchain?: true;
  /** Calculated balance at `at` (from the ledger). */
  calculated: DecimalString;
  /** stated − calculated. */
  difference: DecimalString;
  /** "more" / "less": the real balance is higher / lower than calculated; "match": within the precision of the entry. */
  status: 'match' | 'more' | 'less';
  /** Largest difference still counted as a match: half a unit of the last digit entered (none for 0: then nothing is left), rounding in the file. */
  tolerance: DecimalString;
  /** Market value of the difference at `at`, if priced. */
  differenceEur?: DecimalString;
  explanation: Explanation;
}

export interface TransferMatch {
  withdrawalId: string;
  depositId: string;
  asset: AssetSymbol;
  /** What left for this deposit: the withdrawal's amount, or in a {@link TransferSplit} its part. */
  sent: DecimalString;
  /** What arrived of it: the deposit's amount, or in a {@link TransferSplit} its part. */
  received: DecimalString;
  how: 'auto' | 'manual';
  /** Linked automatically because both ends name the same blockchain transaction (hash). */
  byHash?: true;
  /**
   * Linked automatically although the deposit came later than `transferMatchWindowMs`, up to two days: nearly all of the coins
   * arrived, and no other movement fits.
   */
  late?: true;
  /** The coins left the wallet and came back to it: by themselves an assumption (issue "came-back"), by hand the user's word. */
  cameBack?: true;
  /**
   * Linked by hand, and far less arrived than left: what is missing is no fee. It stayed where the coins went, which the data
   * do not show, and is asked about like any withdrawal without a counterpart.
   */
  restOutside?: true;
  /** One of several pairs of one movement: one withdrawal arrived as several own deposits, or several arrived as one. */
  split?: TransferSplit;
}

/**
 * One transfer with more than one end on one side: a withdrawal that paid several own deposits (`shared: 'withdrawal'`,
 * e.g. one sending to two own wallets), or several withdrawals that paid one deposit (`shared: 'deposit'`, two own wallets
 * read apart paying together). Found by the blockchain transaction all ends name, or linked by hand. Each pair moves its
 * part: every part but the last is what its own movement shows; the last (by hash the largest, by hand the latest) also
 * carries the rest (the network fee, or what arrived on top) and the fees of the shared side.
 */
export interface TransferSplit {
  shared: 'withdrawal' | 'deposit';
  /** This pair's place, 1-based; the pairs are processed in this order. */
  part: number;
  /** How many pairs share the transaction. */
  of: number;
  /** The shared side's whole amount. */
  total: DecimalString;
}

/** Running balance per wallet & asset after a transaction ("ledger mode"). */
export interface LedgerEntry {
  txId: string;
  timestamp: number;
  wallet: WalletId;
  asset: AssetSymbol;
  change: DecimalString;
  balance: DecimalString;
  role: 'incoming' | 'outgoing' | 'fee';
}

export interface ThresholdResult {
  /** Legal threshold for the year (Freigrenze). */
  limitEur: DecimalString;
  /** Amount compared against the limit. */
  amountEur: DecimalString;
  /** true → below the limit → the whole amount is tax-free. */
  belowLimit: boolean;
  /** What remains taxable after applying the threshold. */
  taxableEur: DecimalString;
  explanation: Explanation;
}

export interface FormLine {
  form: string; // "Anlage SO"
  line: string; // "Zeile 54"
  label: string;
  valueEur: DecimalString;
  /** What to type into the form: whole euros (the fields take no cents), rounded in the taxpayer's favour. */
  entryEur: DecimalString;
  /** The entry the line belongs to where the form wants one per coin and platform (Anlage SO from 2026). Enter a 0, too. */
  about?: { asset: AssetSymbol; wallet: WalletId };
  explanation: Explanation;
}

/**
 * Private-sale losses carried between years. An estimate from the data in the
 * transactions plus the user's entries — the tax office determines the official figures.
 */
export interface LossCarryover {
  /** Loss from earlier years available at the start of the year. */
  broughtForwardEur: DecimalString;
  /** Part of it offset against this year's gain. */
  usedEur: DecimalString;
  /** Loss of the following year carried back into this year. */
  carriedBackInEur: DecimalString;
  /** This year's loss carried back to the previous year. */
  carriedBackOutEur: DecimalString;
  /** Joint return: losses of the spouse taken off this year's gain. Only when there are any. */
  spouseLossesEur?: DecimalString;
  /** Joint return: own losses taken off the spouse's gain, of this year or the year before. Only when there are any. */
  usedBySpouseEur?: DecimalString;
  /** Loss carry-forward left at the end of the year (verbleibender Verlustvortrag), as calculated. */
  remainingEur: DecimalString;
  /** What the tax office's notice names as left at the end of this very year (`TaxInputs.lossCarryForward`): from the next year on it counts. Only when there is one. */
  noticeEur?: DecimalString;
  /** Taxable private-sale income after the Freigrenze and all loss offsets. */
  taxableEur: DecimalString;
  explanation: Explanation;
}

/** Gains, losses and fees of one kind of capital income in a year (EUR; losses and fees as positive numbers). */
export interface CapitalTotals {
  gainsEur: DecimalString;
  lossesEur: DecimalString;
  feesEur: DecimalString;
  /** gains − losses − fees */
  netEur: DecimalString;
}

/**
 * Capital income of a year (Germany: § 20 EStG, Anlage KAP). An estimate from
 * the transactions plus the user's entries; the tax office assesses it.
 */
export interface CapitalIncomeYear {
  /** Capital income records of the year (derivative results). */
  recordIds: string[];
  /** Disposals with parts under the capital-income regime as new holdings (2027 reform draft). */
  disposalIds: string[];
  /** Disposals of shares and ETFs in token form (security tokens). */
  securityDisposalIds: string[];
  /** Income records under the capital-income regime (staking, lending … from 2027, reform draft). */
  incomeIds: string[];
  /** Derivative positions (Termingeschäfte). */
  derivatives: CapitalTotals;
  /** Disposals of security tokens: gains, losses and selling costs. */
  securitySales: CapitalTotals;
  /** Disposals of new holdings (reform draft): gains, losses and selling costs of their capital parts. */
  cryptoSales: CapitalTotals;
  /** Staking, lending, mining income under the capital-income regime (reform draft). */
  cryptoIncomeEur: DecimalString;
  /** Net result of all crypto capital income of the year (derivatives + security tokens + new holdings + income). */
  netEur: DecimalString;
  /** Other capital income of the year entered by the user (bank interest, dividends, …). */
  otherNetEur: DecimalString;
  /** Crypto + other. */
  totalNetEur: DecimalString;
  /** Capital-income loss carried forward from earlier years and available at the start of the year. */
  lossBroughtForwardEur: DecimalString;
  /** Part of it offset against this year's income. */
  lossUsedEur: DecimalString;
  /** Loss carried forward at the end of the year. */
  lossRemainingEur: DecimalString;
  /** Saver's allowance (Sparer-Pauschbetrag) of the year and the part used. */
  allowanceEur: DecimalString;
  allowanceUsedEur: DecimalString;
  /** Part of the allowance that banks used for income not declared here (`TaxYearInput.allowanceUsedElsewhereEur`), at most all of it. */
  allowanceUsedElsewhereEur: DecimalString;
  /** Taxable capital income after loss offset and allowance. */
  taxableEur: DecimalString;
  /** Flat tax on `taxableEur` (25 % + solidarity surcharge, no church tax) — an estimate. */
  estimatedTaxEur: DecimalString;
  /** Anlage KAP lines. */
  formLines: FormLine[];
  explanation: Explanation;
}

export interface TaxYearReport {
  year: number;
  privateSales: {
    disposalIds: string[];
    proceedsEur: DecimalString;
    costEur: DecimalString;
    feesEur: DecimalString;
    gainsEur: DecimalString;
    lossesEur: DecimalString;
    /** Net result of the disposals in the data (taxable parts): crypto and foreign money. */
    netEur: DecimalString;
    /** The part of the figures above that is foreign money (USD, …), when there is any: it has form lines of its own. */
    foreignMoney?: { count: number; proceedsEur: DecimalString; costEur: DecimalString; feesEur: DecimalString; netEur: DecimalString };
    /** Net result of other private sales entered by the user (gold, real estate, …). */
    otherNetEur: DecimalString;
    /** Crypto + other: the year's total private-sale result, tested against the Freigrenze. */
    totalNetEur: DecimalString;
    freigrenze: ThresholdResult;
    losses: LossCarryover;
    /** Gains on units held longer than the holding period — tax-free, shown for completeness. */
    taxFreeGainEur: DecimalString;
    taxFreeProceedsEur: DecimalString;
    explanation: Explanation;
  };
  otherIncome: {
    incomeIds: string[];
    /** The rewards in the data, before costs. */
    totalEur: DecimalString;
    /** Entered by the user: other income of this kind, and the costs of all of it. */
    otherEur: DecimalString;
    costsEur: DecimalString;
    /** Rewards + other − costs: the exemption limit is tested on this. */
    netEur: DecimalString;
    byCategory: Partial<Record<IncomeCategory, DecimalString>>;
    freigrenze: ThresholdResult;
    explanation: Explanation;
  };
  /** Anlage SO lines. */
  formLines: FormLine[];
  /** § 20 EStG — present in every year; all zero when the year has no capital income. */
  capitalIncome: CapitalIncomeYear;
  issueIds: string[];
  /** Sales and income of the year from before the user became resident in Germany (`EngineSettings.residentSince`). */
  beforeResidence?: BeforeResidence;
  /** Coins received as pay for work this year (declared elsewhere), when there were any. */
  payReceived?: PayReceivedYear;
  /** Rules that change this year's taxable amount and are not calculated: its figures are not the final ones. Only when there are any. */
  notCalculated?: NotCalculated[];
}

/** A rule of the law this calculation leaves out, in a year where it matters. The explanation of the pot says the same. */
export interface NotCalculated {
  code:
    /** Costs above the income from services of another year: they reduce the income of this kind here. */
    | 'services-loss'
    /** Losses of other years above 1 million €: the law caps what may be deducted. */
    | 'loss-cap'
    /** Losses on tokens that may be shares themselves: they would only offset gains from shares. */
    | 'share-losses';
  pot: TaxPot;
  explanation: Explanation;
}

/** What a year held before the move to Germany: in no total; in the year of the move perhaps for the tax rate. */
export interface BeforeResidence {
  residentSince: LocalDate;
  /** The year of the move (resident for a part of it). */
  moveYear: boolean;
  /** Net of the sales within the holding period, as German law would count them. */
  privateSalesNetEur: DecimalString;
  otherIncomeEur: DecimalString;
  capitalIncomeEur: DecimalString;
  explanation: Explanation;
}

export interface EngineResult {
  settings: EngineSettings;
  /** The user's tax inputs the result was computed with (listed in the report). */
  taxInputs: TaxInputs;
  transfers: TransferMatch[];
  disposals: Disposal[];
  incomes: IncomeRecord[];
  /** Capital income (derivative results). */
  capitalIncome: CapitalIncomeRecord[];
  neutralEvents: NeutralEvent[];
  /** Everything borrowed, in order (empty with `cryptoLoans: 'market-value'`). */
  loans: LoanRecord[];
  /** Lots still held after the last transaction. */
  openLots: Lot[];
  /** Every lot ever created, with where its pieces went (creation order). */
  lotHistory: LotHistory[];
  ledger: LedgerEntry[];
  /** What receipt and wrapped tokens stand for, in the order it became known (prices of tokens no exchange trades). */
  tokenRates: TokenRate[];
  /** Stated balances compared with the calculation (one per statement, oldest first). */
  balanceChecks: BalanceCheck[];
  issues: Issue[];
  /** How far each year's result can move while issues are open, oldest year first. */
  ranges: YearRange[];
  years: TaxYearReport[];
}

/* ------------------------------------------------------------------------ */
/* Planning (what-if, no effect on the calculation)                         */
/* ------------------------------------------------------------------------ */

/**
 * Where a year stands against the private-sales exemption limit and how much
 * more taxable gain it can take. Germany: the Freigrenze is a cliff, not an
 * allowance — at or above the limit the *whole* net gain is taxable.
 */
export interface ThresholdHeadroom {
  year: number;
  limitEur: DecimalString;
  /** Net result tested against the limit so far (crypto + other private sales entered). */
  amountEur: DecimalString;
  /**
   * - "below": net gain below the limit (or a loss) → the year is tax-free so far
   * - "reached": at or above the limit → the whole net gain is taxable
   */
  status: 'below' | 'reached';
  /** "below": further net taxable gain must stay *strictly below* this amount to keep the year tax-free; "reached": 0. */
  headroomEur: DecimalString;
  /** "reached": the net result would have to drop by *more* than this (e.g. by realising losses) to be tax-free again; "below": 0. */
  excessEur: DecimalString;
  /** What of `amountEur` is taxed once the losses of other years (and of a spouse assessed together) are set off; "below": 0. */
  taxableEur: DecimalString;
  /** Those losses, as far as they are set off against this year's gain. */
  lossesUsedEur: DecimalString;
  /** Loss carry-forward left at the end of the year. */
  lossesLeftEur: DecimalString;
  explanation: Explanation;
}

/** A hypothetical sale for the simulator. Nothing is stored or changed. */
export interface SaleSimulationInput {
  asset: AssetSymbol;
  amount: DecimalString;
  /** When the sale would happen (UTC ms). Must not be before the last imported transaction; on the day of that one it is taken as right after it. */
  timestamp: number;
  /** Assumed price of one unit in EUR. */
  priceEur: DecimalString;
  /** What the sale costs in EUR (the platform's fee): it lowers the gain. */
  feeEur?: DecimalString;
  /**
   * Wallet to sell from. A place where a protocol holds coins ("Kraken · DeFi"): they come back into their wallet first,
   * which sells them with what it has. Omitted: the wallets holding the asset, largest holding
   * first, as many as needed, coins in a protocol last (with a pooled cost basis the wallet does not
   * change which lots are used).
   */
  wallet?: WalletId;
  /** Where `priceEur` came from, shown in the explanation; omitted = entered by the user. */
  priceSource?: PriceSource;
}

/** One state of the sale's tax year, before or after the hypothetical sale. */
export type SimulatedYear = ThresholdHeadroom;

/** A lot (part) the hypothetical sale would use. */
export interface SimulatedLot extends LotMatch {
  /** Wallet the units would be sold from. */
  wallet: WalletId;
}

export interface SaleSimulationOk {
  status: 'ok';
  asset: AssetSymbol;
  amount: DecimalString;
  date: LocalDate;
  taxYear: number;
  unitPriceEur: DecimalString;
  /** Wallets sold from and how much from each. */
  legs: { wallet: WalletId; amount: DecimalString }[];
  /** Coins that have to come back from staking, lending or another protocol first, by the place they are in. */
  broughtBack: { wallet: WalletId; amount: DecimalString }[];
  proceedsEur: DecimalString;
  costEur: DecimalString;
  gainEur: DecimalString;
  /** Gain on units held one year or less (counts for § 23). */
  taxableGainEur: DecimalString;
  /** Gain on units held longer (tax-free). */
  taxFreeGainEur: DecimalString;
  /** Gain on units under the capital-income regime (new holdings, 2027 reform draft). */
  capitalGainEur: DecimalString;
  /** Units sold under the capital-income regime. */
  capitalAmount: DecimalString;
  /** Capital income of the sale's year without and with the sale (taxable after losses and allowance; flat-tax estimate). */
  capital: { taxableBeforeEur: DecimalString; taxableAfterEur: DecimalString; taxBeforeEur: DecimalString; taxAfterEur: DecimalString };
  /** Units sold within / after the holding period. */
  taxableAmount: DecimalString;
  taxFreeAmount: DecimalString;
  lots: SimulatedLot[];
  /** First day on which the same sale would be outside the holding period, units in `capitalAmount` aside; null if it already is. */
  fullyTaxFreeFrom: LocalDate | null;
  /** The sale's tax year without and with the sale. */
  year: { before: SimulatedYear; after: SimulatedYear };
  /** Other years whose taxable private-sale income changes (loss carry-back / carry-forward). */
  otherYears: { year: number; taxableBeforeEur: DecimalString; taxableAfterEur: DecimalString }[];
  /** The hypothetical disposals exactly as the engine computed them. */
  disposals: Disposal[];
  explanation: Explanation;
}

export interface SaleSimulationRejected {
  status: 'invalid-amount' | 'invalid-price' | 'invalid-fee' | 'insufficient-balance' | 'before-last-transaction';
  /** Units of the asset that could be sold (from the chosen wallet, or all wallets). */
  availableAmount: DecimalString;
  explanation: Explanation;
}

export type SaleSimulation = SaleSimulationOk | SaleSimulationRejected;

/** A sale whose amount is still open: how much could it be? */
export interface SaleAmountsInput extends Pick<SaleSimulationInput, 'asset' | 'timestamp' | 'priceEur' | 'wallet'> {
  /** How much higher the price may be when it is sold, with the year still below the limit ("0.01": 1 %). Omitted: not at all. */
  priceMargin?: DecimalString;
}

/** Amounts of a sale at which something changes. A fee is left out: it lowers the gain, so with one they hold all the more. */
export interface SaleAmounts {
  /** What there is to sell: in the wallet, or in all, borrowed coins included. */
  availableAmount: DecimalString;
  /** The most that can be sold before the first unit whose gain would count or that is borrowed (first in, first out). */
  taxFreeAmount: DecimalString;
  /** No wallet was chosen, and this one alone has more to sell before the first unit whose gain would count; null: none has. */
  taxFreeIn: { wallet: WalletId; amount: DecimalString } | null;
  /** The most that can be sold with the year staying below its exemption limit, and before the first borrowed unit; null where the year has reached it already. */
  belowLimitAmount: DecimalString | null;
  explanation: Explanation;
}

/** Several hypothetical sales, one after the other. */
export interface SalesSimulation {
  /** Each as it would be after those before it, by day; one that is not possible is left out of those that follow. */
  sales: { input: SaleSimulationInput; simulation: SaleSimulation }[];
  /** All possible ones together. */
  proceedsEur: DecimalString;
  gainEur: DecimalString;
  taxableGainEur: DecimalString;
  taxFreeGainEur: DecimalString;
  /** Their tax years without any of them and with all. */
  years: { year: number; before: SimulatedYear; after: SimulatedYear }[];
}

/** Units of an asset that become tax-free on one day (end of the holding period). */
export interface TaxFreeUnlock {
  date: LocalDate;
  asset: AssetSymbol;
  amount: DecimalString;
  /** Purchase cost of these units. */
  costEur: DecimalString;
  lotIds: string[];
  wallets: WalletId[];
}

/** Holding-period overview of one asset still held. */
export interface AssetTaxFreeSchedule {
  asset: AssetSymbol;
  amount: DecimalString;
  costEur: DecimalString;
  /** Units already outside the holding period on the reference day. */
  taxFreeAmount: DecimalString;
  /** Units still inside it. */
  taxableAmount: DecimalString;
  /** Units that never become tax-free (new holdings under the 2027 reform draft: capital income). */
  capitalAmount: DecimalString;
  /** Upcoming unlocks after the reference day (until the optional end day), oldest first. */
  unlocks: TaxFreeUnlock[];
  /** Day from which every unit held is tax-free, those in `capitalAmount` aside, which never are; null if that is already the case. */
  fullyTaxFreeFrom: LocalDate | null;
}

/** Input of the loss-harvesting planner. Nothing is stored or changed. */
export interface LossHarvestInput {
  /** When the sales would happen (UTC ms); its Berlin day and tax year are planned for. */
  timestamp: number;
  /** Price of one unit in EUR per asset on that day (e.g. the latest known price). Assets without one are skipped. */
  pricesEur: Record<AssetSymbol, DecimalString>;
  /** How much higher the prices may be when it is sold, with `targetSales` still sufficient ("0.01": 1 %). Omitted: not at all. */
  priceMargin?: DecimalString;
}

/** One open lot as a sale on the planned day would see it. */
export interface HarvestLot {
  lotId: string;
  wallet: WalletId;
  acquiredDate: LocalDate;
  amount: DecimalString;
  costEur: DecimalString;
  valueEur: DecimalString;
  /** value − cost (negative: a loss). */
  gainEur: DecimalString;
  /**
   * - "taxable": held one year or less on the day — its gain or loss counts for private sales
   * - "tax-free": held longer — neither a gain nor a loss counts
   * - "capital": a new holding under the 2027 reform draft (capital income, not part of this plan)
   * - "borrowed": a lender's — a short sale, whose result is known and counts once they are given back (cost = value until then)
   */
  status: 'taxable' | 'tax-free' | 'capital' | 'borrowed';
  taxFreeFrom: LocalDate | null;
  /** Lots of one deposit into a liquidity pool, which are sold together ({@link Lot.pooledAt}). */
  pooledAt?: number;
}

/**
 * Selling from one FIFO queue — a wallet, or all wallets with a pooled cost
 * basis — from the oldest lot up to the point where the loss that counts is
 * largest. The coins cannot be picked: older lots in front are sold first.
 */
export interface HarvestCandidate {
  asset: AssetSymbol;
  /**
   * Wallet to sell from; null with a pooled cost basis (one queue for all wallets). A place where a protocol holds coins
   * ("Kraken · DeFi"): its coins come back first and are sold with the free ones of the wallet, see `lots`.
   */
  wallet: WalletId | null;
  amount: DecimalString;
  proceedsEur: DecimalString;
  costEur: DecimalString;
  /** Result that counts for private sales (negative: the loss realised). */
  taxableResultEur: DecimalString;
  /** Older units sold first (FIFO) whose result does not count because they are tax-free. */
  taxFreeAmount: DecimalString;
  taxFreeGainEur: DecimalString;
  /** Borrowed units sold first (FIFO), whose result is open until they are given back. */
  borrowedAmount: DecimalString;
  /** Units still in the holding period sold with a gain (FIFO): their gain reduces the loss. */
  taxableGainAmount: DecimalString;
  /** Last day on which the sale realises this loss in the planned year (31.12., or earlier when a loss lot becomes tax-free). */
  sellBy: LocalDate;
  /** The lots sold, oldest first. */
  lots: HarvestLot[];
}

/** One sale of a plan: how much to sell from where, and the loss it realises. */
export interface HarvestSale {
  asset: AssetSymbol;
  wallet: WalletId | null;
  amount: DecimalString;
  proceedsEur: DecimalString;
  /** Loss that counts (positive). */
  lossEur: DecimalString;
}

/** A loss a sale cannot reach alone (first in, first out). */
export interface LossBehindGain {
  asset: AssetSymbol;
  /** null with a pooled cost basis: one queue for all wallets. */
  wallet: WalletId | null;
  /** The losses of the purchases that lost (positive), and the gains of those sold before the last of them. */
  lossEur: DecimalString;
  gainEur: DecimalString;
}

export interface LossHarvestPlan {
  year: number;
  date: LocalDate;
  /** The year against the private-sales exemption limit before any of these sales. */
  headroom: ThresholdHeadroom;
  /** Largest loss first. */
  candidates: HarvestCandidate[];
  /** All candidates' losses together (positive). */
  availableLossEur: DecimalString;
  /** The smallest loss that changes what is taxable at the limit (Germany: brings the year below the exemption limit); null if no such amount. */
  targetLossEur: DecimalString | null;
  /** The sales with the smallest proceeds whose loss reaches the target; null without a target or if all losses together do not reach it. */
  targetSales: HarvestSale[] | null;
  /** The `priceMargin` they allow; null where none was asked for or the losses are not enough for it. */
  targetMargin: DecimalString | null;
  /** What of the year's net gain would still be taxed after all these sales (`headroom.taxableEur`: without them). */
  taxableAfterEur: DecimalString;
  /** Coins with a loss that would count, in queues that offer no loss: older purchases with a larger gain are sold before it. */
  behindGains: LossBehindGain[];
  /** Crypto held without a price for the day (not looked at). */
  unpriced: AssetSymbol[];
  explanation: Explanation;
}
