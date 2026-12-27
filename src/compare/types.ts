import type { AssetSymbol, DecimalString, LocalDate, WalletId } from '../model/index.js';
import type { Explanation } from '../explain/explanation.js';

/**
 * A calculation of the user's own (a spreadsheet, a notebook, another program) next to ours: they enter some of its
 * figures, the engine looks for what the other calculation does differently. See compare/search.ts.
 */

/**
 * What another calculation may do differently from this one. Each is a way people really calculate, right or wrong; what
 * the law says about it is the jurisdiction's (`Jurisdiction.explainWay`).
 */
export type WayId =
  /** Moves between own wallets counted as a sale here and a purchase there. */
  | 'transfers-sold'
  /** What arrives in another own wallet counted as bought that day, without a sale. */
  | 'transfers-new-purchase'
  /** One queue per coin over all wallets, where this calculation has one per wallet, or the other way round. */
  | 'one-queue'
  | 'queue-per-wallet'
  /** The coins bought last are sold first. */
  | 'last-in-first-out'
  | 'average-cost'
  /** Fees left out altogether, or coins paid as a fee not counted as sold. */
  | 'fees-left-out'
  | 'fee-coins-not-sold'
  /** The fee of a swap on the other side of it. */
  | 'swap-fee-in-cost'
  | 'swap-fee-in-sale'
  /** Only sales for money count; a coin swapped for another keeps its date and cost. */
  | 'swaps-not-sold'
  /** Coins received as a reward cost nothing when they are sold, or are missing altogether. */
  | 'rewards-cost-nothing'
  | 'rewards-left-out'
  /** Gains after the holding period counted too. */
  | 'tax-free-too'
  /** Rewards added to the result of the sales. */
  | 'rewards-added'
  /** One wallet is missing. */
  | 'wallet-left-out';

/**
 * Ways the user can choose in the settings instead, or that depend on something they can check. One queue for all wallets
 * is a setting too, but no advice: the calculation it differs from follows the BMF letter.
 */
export type AdvisedWay = Extract<
  WayId,
  'transfers-sold' | 'transfers-new-purchase' | 'queue-per-wallet' | 'fee-coins-not-sold' | 'swap-fee-in-cost' | 'swap-fee-in-sale' | 'wallet-left-out'
>;

/**
 * Names one figure of a year: the whole year, a coin, a month of a coin, one sale, what is left of a coin at the year's
 * end. Built with {@link figureKey}, never taken apart.
 */
export type FigureKey = string;

/** The user's own figures of one year: euros, for what is left of a coin its amount. */
export type OwnFigures = Record<FigureKey, DecimalString>;

export const figureKey = {
  year: 'year' as FigureKey,
  coin: (asset: AssetSymbol): FigureKey => `coin:${asset}`,
  month: (asset: AssetSymbol, month: string): FigureKey => `month:${month}:${asset}`,
  sale: (asset: AssetSymbol, txId: string): FigureKey => `sale:${txId}:${asset}`,
  left: (asset: AssetSymbol): FigureKey => `left:${asset}`,
};

/** Everything one transaction disposed of one coin: a line of the user's table. */
export interface SaleFigure {
  key: FigureKey;
  txId: string;
  asset: AssetSymbol;
  timestamp: number;
  date: LocalDate;
  /** The part that counts for the year's result, and with the part after the holding period. */
  taxableEur: DecimalString;
  gainEur: DecimalString;
  /** Of its sale price and cost, how much rests on market prices (0: everything was paid in euros). */
  atMarketEur: DecimalString;
  /** Only coins paid as a fee: tables of one's own seldom have them. */
  onlyFee: boolean;
  /** Some of the coins have no known purchase: the figure rests on an assumption. */
  assumed: boolean;
  disposalIds: string[];
}

export interface WayReason {
  way: WayId;
  /** The wallet that is missing ("wallet-left-out"). */
  wallet?: WalletId;
  /** What it moves the compared result by, after the reasons before it. */
  changeEur: DecimalString;
  /** What the other calculation does, what this one does and by which rule. */
  explanation: Explanation;
}

/** One set of reasons that leads (almost) from our figures to the user's. */
export interface OtherWay {
  reasons: WayReason[];
  /** Every figure entered is met, but for what other prices may change. */
  fits: boolean;
  /** Ours → yours for the year (or for the coins entered, without a figure of the year). */
  oursEur: DecimalString;
  yoursEur: DecimalString;
  /** What the reasons do not explain. */
  restEur: DecimalString;
  /** Of the figures that differ, those these reasons lead to. */
  explains: FigureKey[];
}

export interface FigureComparison {
  year: number;
  /** Figures entered, and how many of them differ from ours. */
  entered: number;
  differing: number;
  /** The differences are so small that other price sources alone can make them. */
  pricesMayExplain: boolean;
  /** The simplest reasons that explain the figures best; undefined: nothing differs, or none of the known ways helps. */
  best?: OtherWay;
  /** Others that meet every figure as well: the figures do not tell them apart yet. Simplest first. */
  alternatives: OtherWay[];
}
