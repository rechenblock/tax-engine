import type { AssetSymbol } from './assets.js';

/**
 * Securities in token form: a token that stands for a share, an ETF or another security — a certificate that tracks
 * its price, a derivative contract on it, or the share itself. What it is follows from the issuer's terms, not from the
 * blockchain; how it is taxed is the jurisdiction's business. Here only the tokens known by name.
 */
export interface TokenisedSecurity {
  /** Who issues it ("xStocks"). */
  issuer: string;
  /** What the holder has, by the issuer's terms. */
  kind: 'certificate' | 'derivative' | 'share';
  /** Ticker of the share or ETF it tracks. */
  underlying: string;
}

/**
 * xStocks (Backed Assets (JE) Limited): tracker certificates on US shares and ETFs under Swiss law, base prospectus
 * approved by the FMA Liechtenstein; no shareholder rights, dividends reinvested. Named "<ticker>x" ("TSLAx"), upper-case
 * here like every symbol. Only those Kraken offers and the most traded of the issuer's list (both read 23.12.2026) whose
 * ticker has three letters or more and whose symbol no coin of the coin lists shares: "MAx" (Mastercard) is also the
 * ticker of several coins, so are "HDx", "WMTx", "GMEx"; "Vx", "KOx", "PGx" are too short to be sure. A token the list
 * misses or names wrongly the user answers per coin.
 */
const XSTOCKS = [
  'AAPL', 'ABBV', 'ABT', 'ACN', 'AMZN', 'APP', 'AVGO', 'AZN', 'BAC', 'BRK.B', 'CMCSA', 'COIN', 'CRCL', 'CRM', 'CRWD',
  'CSCO', 'CVX', 'DHR', 'GLD', 'GOOGL', 'HON', 'HOOD', 'IBM', 'INTC', 'JNJ', 'JPM', 'LIN', 'LLY', 'MCD', 'MDT', 'META',
  'MRK', 'MRVL', 'MSFT', 'MSTR', 'NFLX', 'NVDA', 'NVO', 'ORCL', 'PEP', 'PFE', 'PLTR', 'QQQ', 'SGOV', 'SOXL', 'SPY',
  'TMO', 'TQQQ', 'TSLA', 'UNH', 'VTI', 'XOM',
];

const KNOWN = new Map<AssetSymbol, TokenisedSecurity>(XSTOCKS.map((ticker) => [`${ticker}X`, { issuer: 'xStocks', kind: 'certificate', underlying: ticker }]));

/** A token known to be a security (`XSTOCKS`); undefined for every other asset, which may still be one. */
export function knownTokenisedSecurity(asset: AssetSymbol): TokenisedSecurity | undefined {
  return KNOWN.get(asset.toUpperCase());
}
