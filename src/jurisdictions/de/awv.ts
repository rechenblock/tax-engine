import { berlinDateOf, Decimal, type LocalDate, type Transaction } from '../../model/index.js';
import type { DeRuleId } from './rules.js';

/**
 * Reporting to the Deutsche Bundesbank (§ 67 AWV): foreign-trade statistics, not tax. A resident reports payments, and
 * transfers of crypto with a change of ownership, to or from someone abroad above a threshold. On a platform the
 * counterparty counts; where it is not known, the platform's seat. Moves between one's own accounts and wallets are not
 * reported (§ 67 Abs. 2 AWV). Following the Bundesbank's explanations of 30.06.2026, a trade on a platform abroad above
 * the threshold is named as possibly reportable — never more than a hint.
 */

/** More than this is reported: 12,500 € up to the reporting month December 2024, 50,000 € from January 2025. */
export function awvThreshold(date: LocalDate): Decimal {
  return new Decimal(date >= '2025-01-01' ? 50_000 : 12_500);
}

/**
 * Platforms whose company for customers in Germany has its seat abroad, by the importer that read the row or a word of
 * the wallet's name. Not listed: platforms with a German company (BISON, Trade Republic, Coinbase since 2021) and
 * person-to-person markets, where the counterparty is a person whose country is not known.
 */
const ABROAD = ['binance', 'kraken', 'bitstamp', 'bitvavo', 'bitpanda', 'cryptocom', 'crypto.com', 'nexo', 'bybit', 'kucoin', 'okx', 'bitget', 'gate', 'bitfinex', 'mexc', 'etoro'];

export function onPlatformAbroad(tx: Transaction): boolean {
  const importer = tx.source.importer.toLowerCase();
  const words = tx.wallet.toLowerCase().split(/[^a-z0-9.]+/);
  return ABROAD.some((p) => importer.startsWith(p) || words.includes(p));
}

/** The threshold a trade worth `valueEur` on a platform abroad exceeds, if it does. */
export function reportableTrade(tx: Transaction, valueEur: Decimal): { threshold: string; rule: DeRuleId } | undefined {
  const threshold = awvThreshold(berlinDateOf(tx.timestamp));
  return onPlatformAbroad(tx) && valueEur.greaterThan(threshold) ? { threshold: threshold.toString(), rule: 'DE.AWV' } : undefined;
}
