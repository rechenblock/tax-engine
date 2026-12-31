import type { AssetAmount, AssetSymbol, Decimal, LocalDate, Transaction, WalletId } from '../model/index.js';
import type { WayId } from '../compare/types.js';
import type { Explanation, ExplanationStep } from '../explain/explanation.js';
import type {
  CapitalIncomeRecord,
  ConfirmedAssumption,
  Disposal,
  EngineResult,
  EngineSettings,
  IncomeCategory,
  IncomeRecord,
  Issue,
  IssueCode,
  LotOrigin,
  NeutralEvent,
  PayKind,
  SpouseInput,
  TaxInputs,
  TaxPot,
  TaxYearReport,
  ThresholdHeadroom,
} from '../types.js';

/**
 * The seam between generic mechanics and tax law.
 *
 * The engine (engine.ts) knows how to move lots, value amounts and record
 * events. *Everything that is law* — how a label is treated, when a disposal is
 * taxable, which thresholds apply, which form lines get which numbers — lives
 * behind this interface, one implementation per country.
 */

export interface LegalReference {
  label: string;
  url?: string;
}

export interface RuleDefinition {
  id: string;
  title: string;
  /** Plain-language explanation for users. */
  summary: string;
  refs: LegalReference[];
  /** The legal situation is unclear; the engine follows a documented default. */
  disputed?: boolean;
}

/** How the engine must process a transaction (decided by the jurisdiction). */
export type Treatment =
  /**
   * `margin`: with borrowed money or coins — coins the wallet does not have are sold short. `forced`: a liquidation by
   * the platform; the coins given are sold, or (`neutral`) leave without a sale.
   */
  | { kind: 'trade'; margin?: true; forced?: 'disposal' | 'neutral' }
  /** `regime: 'capital'`: capital income instead of other income (2027 reform draft). */
  | { kind: 'income'; category: IncomeCategory; regime?: 'capital' }
  /**
   * Acquisition without purchase (airdrop, gift): cost basis 0 €. `newHoldingReceipt`: a receipt
   * that the 2027 reform draft taxes only on sale (bounties: 0 € cost instead of income).
   */
  | { kind: 'free-acquisition'; origin: Extract<LotOrigin, 'airdrop' | 'gift'>; newHoldingReceipt?: true }
  /**
   * Acquisition valued at market price (unknown deposits, non-taxable deposits, cashback). `pay`: coins received as
   * pay for work whose income is declared elsewhere (origin 'pay').
   */
  | { kind: 'acquire-at-market'; origin: Extract<LotOrigin, 'deposit-unknown' | 'non-taxable-in'> }
  | { kind: 'acquire-at-market'; origin: 'pay'; pay: PayKind }
  | { kind: 'hard-fork' }
  | { kind: 'migration' }
  /**
   * `lost`: coins lost or stolen, a disposal for 0 € (the setting that deducts the loss). `liquidation`: collateral
   * taken by the platform, what it brought not in the data.
   */
  | { kind: 'disposal'; disposalKind: 'payment' | 'fee' | 'lost' | 'liquidation' }
  | { kind: 'neutral-outflow'; neutralKind: Extract<NeutralEvent['kind'], 'gift-out' | 'redeemed' | 'lost' | 'liquidation' | 'unmatched-withdrawal' | 'non-taxable-out'> }
  /**
   * Settled result of a derivative position (capital income). A profit paid out in
   * coins is an acquisition at market value; coins given up for a loss or fee
   * leave the collateral as a disposal or neutrally (`lossSettlement`).
   */
  | { kind: 'derivative'; result: 'profit' | 'loss' | 'fee'; lossSettlement: 'disposal' | 'neutral' }
  /** The result of a prediction-market position, counted by `view` (a disputed setting). */
  | { kind: 'prediction'; result: 'profit' | 'loss'; view: 'private-sale' | 'derivative' | 'bet'; lossSettlement: 'disposal' | 'neutral' }
  /** Cost of a margin position: of the margin sales of its wallet, or (cash settlement only) of the derivative results. */
  | { kind: 'margin-fee'; lossSettlement: 'disposal' | 'neutral' }
  /** Borrowed in kind: neither a purchase nor, when paid back, a sale. */
  | { kind: 'loan'; direction: 'received' | 'repaid' }
  /**
   * Coins become a receipt or LP token and come back for it; date and cost continue. More coins
   * back than given are income (`incomeRegime`), in a pool first an exchange for what is missing.
   */
  | { kind: 'receipt'; pool: boolean; incomeRegime?: 'capital' }
  /** Coins go into a protocol without a token for them, or come back (more than went in: income). */
  | { kind: 'protocol'; direction: 'in' | 'out'; incomeRegime?: 'capital' }
  /** Interest on money, not on coins: taxed elsewhere, so it is named to the user instead of being counted. */
  | { kind: 'money-interest' }
  | { kind: 'ignore' }
  | { kind: 'unsupported' };

/** Which side of a trade bears its fee: the sale of what was given or the purchase of what was received. `Rule`: see {@link MechanicsRules}. */
export interface TradeFeeSide<Rule extends string = string> {
  side: 'sale' | 'purchase';
  rule: Rule;
}

export type ExchangeSide = 'given' | 'received';

/** Rule ids the generic mechanics cite in explanations. `Rule`: the ids of a jurisdiction's own catalogue, which checks them there. */
export interface MechanicsRules<Rule extends string = string> {
  disposal: Rule;
  swap: Rule;
  costBasisOrder: Rule;
  gain: Rule;
  fees: Rule;
  networkFee: Rule;
  valuation: Rule;
  transfer: Rule;
  income: Rule;
  incomeAcquisition: Rule;
  airdrop: Rule;
  hardFork: Rule;
  gift: Rule;
  /** Utility tokens given back for what they were issued for. */
  redeemed: Rule;
  lost: Rule;
  liquidation: Rule;
  missingHistory: Rule;
  unknownDeposit: Rule;
  /** Coins received that are no income: a rebate, or what the user marked so. */
  nonTaxableIn: Rule;
  foreignCurrency: Rule;
  tokenMigration: Rule;
  /** Interest on money (not on coins). */
  moneyInterest: Rule;
  /** Results of derivative positions are capital income. */
  derivative: Rule;
  /** Fees directly connected with a derivative position. */
  derivativeCosts: Rule;
  /** What happens to the coins a derivative result is settled in. */
  derivativeSettlement: Rule;
  /** Lots and income under a capital-income regime (2027 reform draft). */
  newHoldings: Rule;
  /** Shares and ETFs in token form. */
  securityToken: Rule;
  /** Coins received as pay for work (wages, business income declared elsewhere). */
  pay: Rule;
  /** Spot trades with borrowed money or coins. */
  margin: Rule;
  /** Selling units before they are bought. */
  shortSale: Rule;
  /** Borrowing and paying back in kind. */
  loan: Rule;
  receiptToken: Rule;
  liquidityPool: Rule;
  /** Coins locked in a protocol stay the user's. */
  protocol: Rule;
  /** Yield of protocols and pools. */
  protocolIncome: Rule;
  nft: Rule;
  /** Coins bought and delivered later (token sales, launchpads, vesting). */
  tokenSale: Rule;
  /** Results of prediction-market positions. */
  prediction: Rule;
  /** A rule of its own for some kinds of income (where only that kind is disputed); others cite `income`. */
  incomeOf?: Partial<Record<IncomeCategory, Rule>>;
  /** Kinds of income that may be those of a business, which the data do not show: the rule that says so. The user is asked. */
  businessOf?: Partial<Record<IncomeCategory, Rule>>;
  /** A reward claimed later than it was earned: when it counts as received. */
  accrual?: Rule;
}

export interface HoldingAssessment {
  /** Counts for the private-sales result (§ 23). */
  taxable: boolean;
  /** null: never tax-free. */
  taxFreeFrom: LocalDate | null;
  /** The gain is capital income instead of a private sale. */
  regime?: 'capital';
  daysHeld: number;
  explanation: ExplanationStep;
}

export interface YearReportInput {
  disposals: Disposal[];
  incomes: IncomeRecord[];
  capitalIncome: CapitalIncomeRecord[];
  issues: Pick<Issue, 'id' | 'timestamp' | 'txIds'>[];
  /** Coins received as pay for work ('pay-received' events): listed per year, in no total. */
  pay: NeutralEvent[];
  settings: EngineSettings;
  taxInputs: TaxInputs;
  spouse?: SpouseInput;
}

/** What changing a pot's net result by some amount means for the taxable amount of a year. */
export interface TaxEffect {
  changes: boolean;
  /** Taxable amount without / with the change (exemption limits, allowances; before loss offsets). */
  taxableBefore: Decimal;
  taxableAfter: Decimal;
  explanation: ExplanationStep;
}

/** A disputed treatment and the setting for its other view: what that would change is asked, if it is much (checks/other-views.ts). */
export interface OtherView {
  /** The question about it, and the user's answer that the view which counts stays. */
  code: Extract<IssueCode, ConfirmedAssumption>;
  /** Which words the question uses. */
  view: 'loan' | 'pool';
  change: Partial<EngineSettings>;
  rule: string;
  /** The transactions the view is about. */
  concerns(tx: Transaction): boolean;
}

export interface Jurisdiction {
  id: string;
  name: string;
  rules: Record<string, RuleDefinition>;
  mechanics: MechanicsRules;
  treatment(tx: Transaction, settings: EngineSettings): Treatment;
  /** Asked only where there is a choice: a trade of two assets that are both tracked with lots. */
  tradeFee(trade: { given: AssetSymbol; received: AssetSymbol }, settings: EngineSettings): TradeFeeSide;
  /**
   * Whether coins paid as a fee are sold with it, or just leave; asked for whatever is tracked with lots. `paidFor`: a
   * trade, moving coins, receiving them.
   */
  feeIsSale(fee: { asset: AssetSymbol; paidFor: 'trade' | 'network' | 'receipt' }, settings: EngineSettings): boolean;
  /**
   * Two coins exchanged, without money on either side and without a value the user knows: which side's market value the
   * coins given were sold for, and which one the coins received cost. A side without a price is valued by the other.
   * `settledIn`: the platform sold the coins by force; the side it counts in.
   */
  exchangeValues(exchange: { settledIn?: ExchangeSide }): { proceeds: ExchangeSide; cost: ExchangeSide };
  /** First day a lot can be sold tax-free; null if never (e.g. a new holding under a capital-income regime). */
  taxFreeFrom(lot: { acquiredDate: LocalDate; asset: AssetSymbol; origin?: LotOrigin }, settings: EngineSettings): LocalDate | null;
  /** Is the disposal of (a part of) a lot taxable? */
  assessHolding(
    lot: { acquiredDate: LocalDate; origin: LotOrigin; asset: AssetSymbol },
    disposalDate: LocalDate,
    settings: EngineSettings,
  ): HoldingAssessment;
  /** Units sold before they were bought: is the result taxable? `acquiredDate` is after the sale. */
  assessShortSale(lot: { acquiredDate: LocalDate; asset: AssetSymbol }, disposalDate: LocalDate, settings: EngineSettings): HoldingAssessment;
  /**
   * A sale paid for on a later day than it was made: the year it counts in, with the step that says so, where that is not the
   * year of the sale.
   */
  yearOfReceipt?(sale: SalePaidLater, settings: EngineSettings): { taxYear: number; explanation: ExplanationStep } | undefined;
  buildYearReports(input: YearReportInput): TaxYearReport[];
  /**
   * Whether changing the net result of a pot of `year` by `deltaEur` changes what is taxable
   * (`report` is undefined for a year without data). Used to rate data issues.
   */
  taxEffect(year: number, report: TaxYearReport | undefined, pot: TaxPot, deltaEur: Decimal): TaxEffect;
  /** What-if planning on top of a finished calculation (sale simulator, exemption-limit planner). */
  planning: PlanningRules;
  /**
   * A duty beside the tax: a trade of this value that may have to be reported to a statistics authority (in Germany the
   * Bundesbank), with the threshold it exceeds; undefined if not.
   */
  reportableTrade?(tx: Transaction, valueEur: Decimal): { threshold: string; rule: string } | undefined;
  /**
   * A reward that grew from `since` and was claimed at `claimed`: the moments in between by which the part earned so far
   * counts as received anyway, each the last millisecond of a day (oldest first; empty if none).
   */
  accrualCuts?(since: number, claimed: number): number[];
  /**
   * Another calculation does something differently (compare/): what it does, what the law says and why this one does it
   * its way. `wallet`: the one that is missing there.
   */
  explainWay(way: WayId, wallet?: WalletId): Explanation;
  /** The disputed treatments these settings leave at the usual view, each with the setting for the other one. */
  otherViews?(settings: EngineSettings): OtherView[];
  /** Income received on this day is outside the country's tax (the user lived elsewhere): the step that says so. */
  outsideLiability?(date: LocalDate, settings: EngineSettings): ExplanationStep | undefined;
}

export interface SalePaidLater {
  sold: LocalDate;
  received: LocalDate;
  proceeds: AssetAmount;
}

/** The law behind the planner: how much gain a year can still take, and what a change means. */
export interface PlanningRules {
  /** Where `year` stands against the private-sales exemption limit; it need not have any data. */
  headroom(year: number, result: Pick<EngineResult, 'years' | 'taxInputs'>): ThresholdHeadroom;
  /** Explains how a hypothetical sale moves the year against the limit. */
  explainChange(before: ThresholdHeadroom, after: ThresholdHeadroom): Explanation;
  /** The smallest realised loss (in whole cents) that changes what is taxable at the limit; null if there is no such amount. */
  lossTarget(headroom: ThresholdHeadroom): Decimal | null;
  /** The largest further gain (in whole cents) that keeps the year free of tax; null once the limit is reached. */
  gainRoom(headroom: ThresholdHeadroom): Decimal | null;
  /** Explains the amounts of a sale up to which nothing is taxed. */
  explainAmounts(facts: SaleAmountFacts): Explanation;
  /** What of the year's net gain is still taxed once `loss` is realised as well. */
  taxableAfterLoss(headroom: ThresholdHeadroom, loss: Decimal): Decimal;
  /** Explains what realising the losses found would do to the year (the loss-harvesting planner). */
  explainHarvest(facts: HarvestFacts): Explanation;
}

/** Up to where a sale costs no tax, for the jurisdiction's explanation. */
export interface SaleAmountFacts {
  date: LocalDate;
  headroom: ThresholdHeadroom;
  available: AssetAmount;
  taxFree: AssetAmount;
  /** The wallet with more of it than the order of the sale reaches. */
  taxFreeIn: { wallet: string; amount: AssetAmount } | null;
  belowLimit: AssetAmount | null;
  /** Borrowed coins at which one of these amounts ends, and what is sold before them; null: none. */
  borrowed: { amount: AssetAmount; after: AssetAmount } | null;
  /** As asked for; null: none. */
  margin: Decimal | null;
  pooled: boolean;
}

/** What the loss-harvesting planner found, for the jurisdiction's explanation. */
export interface HarvestFacts {
  date: LocalDate;
  headroom: ThresholdHeadroom;
  /** The year as it stands. */
  report: TaxYearReport | undefined;
  /** Number of FIFO queues (wallet × coin) whose sale would realise a loss that counts. */
  candidates: number;
  availableLoss: Decimal;
  /** As returned by `taxableAfterLoss` for all of them. */
  taxableAfter: Decimal;
  /** Coins whose loss cannot be reached: older purchases with a larger gain are sold before it. */
  behindGains: string[];
  /** As returned by `lossTarget`. */
  target: Decimal | null;
  /** Loss realised by the suggested sales for the target, if they exist. */
  targetLoss: Decimal | null;
  /** How much higher the prices may be for that; null: not at all. */
  targetMargin: Decimal | null;
  /** Some suggested sales sell tax-free coins first (FIFO). */
  sellsTaxFree: boolean;
  /** Some sell borrowed coins first: their result is open until they are given back. */
  sellsBorrowed: boolean;
  /** Coins held without a price for the day. */
  unpriced: string[];
  /** New holdings under the 2027 reform draft are held (not part of the plan). */
  hasCapitalLots: boolean;
  /** Pooled cost basis: one FIFO queue per coin across all wallets. */
  pooled: boolean;
}
