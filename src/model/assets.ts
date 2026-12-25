/** Asset symbols are upper-case tickers as they appear in the source ("BTC", "EUR"). */
export type AssetSymbol = string;

/** The currency all German tax figures are expressed in. */
export const BASE_CURRENCY: AssetSymbol = 'EUR';

/** What a position known only by its result is called where it is sold (a prediction market's, closed). */
export const MARKET_POSITION: AssetSymbol = 'Position';

/**
 * Fiat currencies we recognise. Fiat is not lot-tracked for § 23 purposes in the
 * current engine version (see docs/rules-de.md, "Foreign currency").
 */
const FIAT = new Set([
  'EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'PLN', 'CZK', 'SEK', 'NOK', 'DKK',
  'HUF', 'TRY', 'NZD', 'SGD', 'HKD', 'BRL', 'MXN', 'ZAR', 'KRW', 'INR', 'RON', 'BGN',
]);

export function isFiat(asset: AssetSymbol): boolean {
  return FIAT.has(asset.toUpperCase());
}

export function normalizeAsset(raw: string): AssetSymbol {
  return raw.trim().toUpperCase();
}

/**
 * A non-fungible token: every piece is an asset of its own, written "COLLECTION #id" (wallet import) or
 * "GENERIC-NFT-7" (a placeholder some exports write). It has no market price — its value comes from the other side of a
 * trade or from the user — so no price source is ever asked for it.
 */
export function isNft(asset: AssetSymbol): boolean {
  return asset.includes('#') || /^(GENERIC-)?NFT\b/i.test(asset);
}

/**
 * Whether a price source can be asked for this asset: a ticker of letters, digits, dots and dashes ("BTC", "USDC.e",
 * "ETH-f6a572"), not an NFT. Tokens name themselves freely — spaces, "₮", emoji, a link, "0x1234…" when they have no
 * symbol (mostly spam) —; such a name has no market and never leaves the browser: its value is missing, like any other
 * price nobody has.
 */
export function isPriceable(asset: AssetSymbol): boolean {
  return /^[A-Za-z0-9.-]{1,20}$/.test(asset) && !isNft(asset);
}

/** A hard fork: the coin the new one split from, and when. */
export interface ChainSplit {
  parent: AssetSymbol;
  /** Time of the last block both chains share (UTC ms): whoever held the original coins then has the new ones. */
  at: number;
}

/** Coins created by a chain split (block times read from the chains: the last common block's height behind each). */
const CHAIN_SPLITS: Record<AssetSymbol, ChainSplit> = {
  BCH: { parent: 'BTC', at: Date.parse('2017-08-01T13:16:14Z') }, // 478558
  BTG: { parent: 'BTC', at: Date.parse('2017-10-24T01:17:35Z') }, // 491406
  BSV: { parent: 'BCH', at: Date.parse('2018-11-15T17:52:01Z') }, // 556766
  XEC: { parent: 'BCH', at: Date.parse('2020-11-15T14:13:29Z') }, // 661647
  ETHW: { parent: 'ETH', at: Date.parse('2022-09-15T06:42:42Z') }, // 15537393
};

/** The hard fork a coin comes from, if it is a known one. */
export function chainSplitOf(asset: AssetSymbol): ChainSplit | undefined {
  return CHAIN_SPLITS[asset.toUpperCase()];
}

/** The original asset a forked coin split from, if it is a known hard fork. */
export function forkParentOf(asset: AssetSymbol): AssetSymbol | undefined {
  return chainSplitOf(asset)?.parent;
}
