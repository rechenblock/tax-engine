import type { AssetSymbol } from './assets.js';
import type { DecimalString } from './decimal.js';

/**
 * Normalized transaction model.
 *
 * Importers produce `Transaction`s; nothing downstream knows about file formats.
 * The model is plain JSON (amounts are decimal strings) so it can be stored in
 * IndexedDB, sent to a Web Worker, and diffed easily.
 *
 * A transaction describes *what happened* in one wallet/account — never how it
 * is taxed. Tax treatment is decided exclusively by the tax engine's
 * jurisdiction rules (src/jurisdictions).
 */

/** Wallet, exchange account or any other place that holds assets. */
export type WalletId = string;

export interface AssetAmount {
  asset: AssetSymbol;
  /** Always positive; the side (incoming/outgoing/fee) gives the direction. */
  amount: DecimalString;
}

/**
 * What kind of economic event a transaction represents.
 * The names intentionally follow the labels common in exports and other tools,
 * so imported labels map 1:1 wherever possible.
 */
export const TX_LABELS = {
  // two-sided
  trade: { direction: 'both', description: 'Exchanged one asset for another in the same wallet.' },
  transfer: { direction: 'both', description: 'Moved assets between two of your own wallets.' },
  'token-migration': { direction: 'both', description: 'Old token version swapped 1:1 for a new version of the same project.' },
  'margin-trade': { direction: 'both', description: 'Bought or sold coins on the spot market with borrowed money or borrowed coins (leverage).' },
  liquidation: {
    direction: 'both',
    description: 'Forced sale: the platform sold coins of yours (collateral of a loan or a margin account) to pay the debt back. The debt paid with them is a loan repaid.',
  },
  'receipt-token': {
    direction: 'both',
    description: 'Deposited coins and got a receipt or wrapped token for them (aETH, cUSDC, WETH, collateral) — or gave it back for the coins.',
  },
  'liquidity-pool': { direction: 'both', description: 'Put coins into a liquidity pool for LP tokens, or gave LP tokens back for coins.' },

  // incoming
  deposit: { direction: 'in', description: 'Assets arrived from outside this wallet (often from one of your other wallets).' },
  'non-taxable-in': { direction: 'in', description: 'Non-taxable deposit, typically fiat from your bank account.' },
  airdrop: { direction: 'in', description: 'Received tokens for free, without doing anything for it.' },
  'hard-fork': { direction: 'in', description: 'Received new coins because a blockchain split (e.g. BCH from BTC).' },
  staking: { direction: 'in', description: 'Reward for staking (proof of stake).' },
  interest: { direction: 'in', description: 'Interest for lending out assets.' },
  mining: { direction: 'in', description: 'Reward for mining.' },
  masternode: { direction: 'in', description: 'Reward for running a masternode / validator.' },
  bounty: { direction: 'in', description: 'Received tokens in exchange for a (minor) service, e.g. marketing tasks.' },
  cashback: { direction: 'in', description: 'Cashback / rewards for purchases.' },
  'income-other': { direction: 'in', description: 'Other income received in crypto.' },
  salary: { direction: 'in', description: 'Wages paid in crypto by an employer (taxed as wages on the payslip).' },
  'business-income': { direction: 'in', description: 'Paid in crypto for an invoice of your business or freelance work (taxed as business income).' },
  'gift-in': { direction: 'in', description: 'Received assets as a gift.' },
  'loan-received': { direction: 'in', description: 'Borrowed assets: they have to be paid back in kind.' },
  'defi-withdrawal': { direction: 'in', description: 'Coins came back from a protocol (staking, lending, pool) that gave no token for them.' },

  // outgoing
  withdrawal: { direction: 'out', description: 'Assets left this wallet (often to one of your other wallets).' },
  'non-taxable-out': { direction: 'out', description: 'Non-taxable withdrawal, typically fiat to your bank account.' },
  payment: { direction: 'out', description: 'Paid for goods or services with crypto.' },
  fee: { direction: 'out', description: 'Standalone network or platform fee.' },
  'gift-out': { direction: 'out', description: 'Gave assets away as a gift.' },
  redeemed: { direction: 'out', description: 'Gave a utility token back for the product or service it was issued for (spent as money: a payment).' },
  lost: { direction: 'out', description: 'Assets lost (forgotten keys, theft, scam, …).' },
  'loan-repaid': { direction: 'out', description: 'Paid back borrowed assets (with interest, if more than was borrowed).' },
  'defi-deposit': { direction: 'out', description: 'Coins locked in a protocol (staking, lending, pool) that gives no token for them. They stay yours.' },
  'margin-fee': { direction: 'out', description: 'Interest or fee for borrowed money or coins of a margin position.' },

  // results of derivative positions (futures, perpetuals, options, CFDs) and of margin positions
  // settled in cash only — the settled amounts, not the positions
  'derivative-profit': {
    direction: 'in',
    description: 'Realised profit of a derivative or margin position (futures, perpetual, option, CFD) or funding received, paid out in an asset.',
  },
  'derivative-loss': {
    direction: 'out',
    description: 'Realised loss of a derivative or margin position or funding paid, settled from your collateral.',
  },
  'derivative-fee': { direction: 'out', description: 'Trading fee for opening or closing a derivative position.' },

  // results of prediction-market positions (shares on the outcome of an event) — the settled amounts, not the shares
  'prediction-profit': { direction: 'in', description: 'Realised profit of a prediction-market position (shares on the outcome of an event), paid out in an asset.' },
  'prediction-loss': { direction: 'out', description: 'Realised loss of a prediction-market position: the stake lost, settled in an asset.' },

  // anything the current engine does not understand (stock purchases, …)
  unsupported: { direction: 'both', description: 'A transaction type this version cannot calculate yet.' },
} as const satisfies Record<string, { direction: 'in' | 'out' | 'both'; description: string }>;

export type TxLabel = keyof typeof TX_LABELS;

/**
 * Labels a transaction can be given without amounts it does not have: two-sided
 * ones stay exchanges (trade, margin trade, liquidation, receipt token, pool, migration), incoming-only ones take
 * incoming labels, outgoing-only ones outgoing labels or a liquidation whose proceeds the source does not name, a bare
 * fee stays a fee or payment.
 * Used to validate user relabelling.
 */
export function compatibleLabels(tx: { incoming?: unknown; outgoing?: unknown; fee?: unknown }): TxLabel[] {
  const all = Object.keys(TX_LABELS) as TxLabel[];
  if (tx.incoming && tx.outgoing) return ['trade', 'margin-trade', 'liquidation', 'receipt-token', 'liquidity-pool', 'token-migration', 'unsupported'];
  if (tx.incoming) return all.filter((l) => TX_LABELS[l].direction === 'in' || l === 'unsupported');
  if (tx.outgoing) return all.filter((l) => TX_LABELS[l].direction === 'out' || l === 'liquidation' || l === 'unsupported');
  if (tx.fee) return ['fee', 'payment', 'derivative-fee', 'margin-fee', 'unsupported'];
  return [];
}

/**
 * Groups transactions that the source describes the same way: same file format,
 * wallet, type as written in the file, imported label, direction and assets.
 * One type correction can then be applied to all of them (e.g. every weekly
 * staking reward that an exchange exports as a plain deposit). Amounts and
 * dates do not matter.
 */
export function similarityKey(tx: Pick<Transaction, 'wallet' | 'label' | 'incoming' | 'outgoing' | 'fee' | 'source'>): string {
  const feeOnly = !tx.incoming && !tx.outgoing;
  return JSON.stringify([
    tx.source.importer,
    tx.wallet,
    tx.source.rawLabel,
    tx.label,
    tx.outgoing?.asset ?? null,
    tx.incoming?.asset ?? null,
    feeOnly ? (tx.fee?.asset ?? null) : null,
  ]);
}

/**
 * Importer id of transactions the user entered by hand instead of importing
 * them from a file (no file name, line 0). Unlike imported ones they can be
 * edited and deleted; the report lists them (BMF Rz. 90).
 */
export const MANUAL_ENTRY = 'manual-entry';

export function isManualEntry(tx: Pick<Transaction, 'source'>): boolean {
  return tx.source.importer === MANUAL_ENTRY;
}

/**
 * The place where coins of `wallet` are while a protocol holds them ("defi-deposit" … "defi-withdrawal"):
 * they still belong to the user, with their purchase dates and costs, but cannot be sold from the wallet. Each protocol
 * the data name has a place of its own; `no` tells apart places that would be called the same.
 */
export function protocolWallet(wallet: WalletId, protocol?: string, no = 1): WalletId {
  return `${wallet}${PLACE}${no > 1 ? ` (${no})` : ''}${protocol ? `: ${shortAddress(protocol)}` : ''}`;
}

const PLACE = ' · DeFi';

/** The wallet a protocol place belongs to; any other wallet is its own. */
export function homeWallet(wallet: WalletId): WalletId {
  for (let at = wallet.indexOf(PLACE); at >= 0; at = wallet.indexOf(PLACE, at + 1)) {
    if (/^(?: \(\d+\))?(?:: .+)?$/.test(wallet.slice(at + PLACE.length))) return wallet.slice(0, at);
  }
  return wallet;
}

/** A blockchain address as people compare it, "0xC364…FE88"; a name stays as it is. */
const shortAddress = (text: string): string => (/^[0-9A-Za-z:_-]{25,}$/.test(text) ? `${text.slice(0, 6)}…${text.slice(-4)}` : text);

/**
 * The answer behind an entry or a link that an application added for its user ("these coins came from another wallet of mine"). The
 * calculation does not read it: with it the application can say what was answered, and take all of it back.
 */
export interface AnswerRef {
  /** Which answer, by the application's own name for it. */
  id: string;
  /** The same for everything that came from one answer. */
  group: string;
  /** The transaction the question was about. */
  about: string;
  /** Of an entry: its time or its amount is a guess of the application's, not the user's word. */
  placeholder?: true;
}

/** Where a transaction came from — kept for audit trail and for pointing users back to the source row. */
export interface SourceRef {
  /** Importer id, e.g. "csv". */
  importer: string;
  fileName: string;
  /** 1-based line number in the source file (header = line 1). */
  line: number;
  /**
   * All source lines merged into this transaction, when the format spreads one
   * event over several rows (e.g. Binance: bought coin, spent coin and fee).
   */
  lines?: number[];
  /** Label / type exactly as written in the source. */
  rawLabel: string;
  /** e.g. "API", "Manual" — provenance reported by the source tool, if any. */
  origin?: string;
  /** The import (file, wallet, API reading) this row belongs to; set when the dataset is assembled. */
  sourceId?: string;
  /**
   * Number of the account at the exchange, if the file states it: files of two accounts are told apart by it.
   * Of an entry made by hand: the account it belongs to (key of one of its views, importers' `accounts/`).
   */
  account?: string;
  /**
   * Of an entry made by hand from a proposal the user's own AI wrote into its spreadsheet (`Neue Einträge`): the
   * proposal's key, so the proposal counts as taken; the report says where the entry came from.
   */
  proposal?: string;
  /** Of an entry an application added because of an answer of its user: that answer. */
  answer?: AnswerRef;
}

/**
 * The blockchain transaction hash an id names (64 hex digits, with or without 0x, any case — Bitcoin, Litecoin, Ethereum and
 * its kin; a Solana signature: 86–88 base58 characters, a Sui digest: 43–44, both kept as written because case matters
 * there), written the same way for every source; undefined for exchange ids, counters and other formats. Two sources that
 * name the same hash show the same transaction on the chain.
 */
export function chainHashOf(id: string | undefined): string | undefined {
  if (!id) return undefined;
  const text = id.trim();
  if (/^[1-9A-HJ-NP-Za-km-z]{86,88}$/.test(text) || /^[1-9A-HJ-NP-Za-km-z]{43,44}$/.test(text)) return text;
  return /^(?:0x)?([0-9a-f]{64})$/i.exec(text)?.[1]?.toLowerCase();
}

export interface Transaction {
  /**
   * Unique within a dataset. For imported transactions it is derived from their content (importers'
   * `contentId`), so the same event keeps its id — and the user's corrections — in every later export.
   */
  id: string;
  /** UTC epoch milliseconds. */
  timestamp: number;
  wallet: WalletId;
  label: TxLabel;
  outgoing?: AssetAmount;
  incoming?: AssetAmount;
  fee?: AssetAmount;
  /** Exchange / blockchain transaction id, if known. */
  externalId?: string;
  /**
   * Blockchain addresses on the other side, as the source names them: where a withdrawal went, where a deposit came
   * from (never the wallet's own addresses). Kept to recognise the user's other wallets and for the tax office.
   */
  counterparties?: string[];
  /**
   * The protocol the coins went into or came back from, as the source names it: a name or the address of the contract
   * the wallet called. Read only for types that say so ("defi-deposit", "defi-withdrawal"); no part of the id.
   */
  protocol?: string;
  comment?: string;
  /**
   * One half of an exchange a platform booked in two parts, often months apart: a coin taken away when it was delisted
   * ("taken") and what was paid for it later ("paid"). An issue offers to join the two into one trade.
   */
  delisting?: 'taken' | 'paid';
  /**
   * A reward that grew without transactions and was paid out only now (a stake taken out on Sui): when it began to
   * grow (Unix ms). The law may count the part earned before a cut-off as received then (in Germany: the end of each
   * calendar year).
   */
  accruedSince?: number;
  /**
   * What that reward grew on, where the source shows it: from each moment on (Unix ms, oldest first) so many coins were
   * staked or voted with, 0 = no longer any. The reward is taken to have grown in proportion; without it, evenly.
   */
  accruedOn?: { from: number; stake: string }[];
  /**
   * The money side of the trade was paid by bank transfer between buyer and seller, never through an account at the
   * platform (a marketplace such as Bitcoin.de): the platform holds no money, so its money balance is not followed.
   */
  paidOutside?: true;
  /**
   * The platform took `fee` out of the `incoming` it credited, before anything arrived (its commission on a staking
   * reward): `incoming` − `fee` is what the wallet got. Without it the fee was paid from coins that were there, like a
   * network fee. Only where the source shows it: one-sided, both in the same coin.
   */
  feeWithheld?: true;
  source: SourceRef;
  /** The same event in the user's other sources (a yearly and an all-time statement, the exchange and a tax tool); it counts once. */
  alsoIn?: SourceRef[];
  /** Ids the same event has when it is read from its other formats only: corrections made under them apply here. */
  mergedIds?: string[];
  /** Ids of rows in other formats that show this as a part of them: an order of which this is one fill. */
  partOf?: string[];
  /** The type was taken from this other source: the first one only says that something arrived or left. */
  labelFrom?: SourceRef;
  /** The time was taken from this other source: the first one only knows the minute. */
  timeFrom?: SourceRef;
}

/** Every source row that shows this transaction: the one it was taken from first. */
export function sourceRefs(tx: Pick<Transaction, 'source' | 'alsoIn'>): SourceRef[] {
  return tx.alsoIn ? [tx.source, ...tx.alsoIn] : [tx.source];
}
