import { Decimal, isFiat, type AssetAmount, type LocalDate } from '../model/index.js';
import type { Explanation, Message } from './explanation.js';
import { de } from './messages.de.js';
import { ru } from './messages.ru.js';
import { tr } from './messages.tr.js';
import { en, type Formatter, type MessageKey, type Messages } from './messages.js';
import { LANGUAGES, type Language } from './languages.js';

export { LANGUAGES, type Language };

/** Euros, amounts and dates in the conventions of a locale; without one the German ones (the figures go to a German tax office). */
export function createFormatter(locale = 'de-DE'): Formatter {
  const eurFmt = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const numFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 8 });
  const priceFmt = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumSignificantDigits: 8 });
  // like the others made once: making a formatter takes far longer than using it, and tables have thousands of amounts
  const wholeFmt = new Intl.NumberFormat(locale);
  return {
    eur: (v) => eurFmt.format(new Decimal(v).toDecimalPlaces(2).toNumber()),
    price: (v) => {
      const n = new Decimal(v);
      return n.abs().greaterThanOrEqualTo(100) ? eurFmt.format(n.toDecimalPlaces(2).toNumber()) : priceFmt.format(n.toNumber());
    },
    amount: (a: AssetAmount) => `${formatQuantity(a.amount, wholeFmt, locale, isFiat(a.asset) ? 2 : 0)} ${a.asset}`,
    date: (d: LocalDate) => {
      const [y, m, day] = d.split('-');
      return locale.startsWith('de') ? `${day}.${m}.${y}` : d;
    },
    num: (v) => numFmt.format(Number(v)),
  };
}

/**
 * Quantities keep their full precision (no asset has more than 18 decimals) but drop trailing zeros; money keeps its cents
 * ("1.600,00 EUR", "2.345.678,90 EUR"), and more decimals only where the data has them.
 */
function formatQuantity(value: string, whole: Intl.NumberFormat, locale: string, minDecimals = 0): string {
  const dec = new Decimal(value).toDecimalPlaces(18);
  const [int, plain] = dec.toFixed().split('.');
  const frac = minDecimals > 0 ? (plain ?? '').padEnd(minDecimals, '0') : plain;
  const intFmt = whole.format(BigInt(int!.replace('-', '') || '0'));
  const sign = dec.isNegative() ? '-' : '';
  const sep = locale.startsWith('de') ? ',' : '.';
  return frac ? `${sign}${intFmt}${sep}${frac}` : `${sign}${intFmt}`;
}

const usual = new Map<string, Formatter>();

/** The formatter used where none is given: English writes "€1,234.50" and ISO dates, the other languages what German forms show. */
export function formatterOf(language: Language): Formatter {
  const locale = language === 'en' ? 'en-GB' : 'de-DE';
  const formatter = usual.get(locale) ?? createFormatter(locale);
  usual.set(locale, formatter);
  return formatter;
}

const CATALOGS: Record<Language, Messages> = { en, de, ru, tr };

/** One step of an explanation as a sentence. */
export function renderMessage(message: Message, formatter?: Formatter, language: Language = 'en'): string {
  const catalog = CATALOGS[language] ?? en;
  const fn = catalog[message.key as MessageKey] as (p: unknown, f: Formatter) => string;
  return fn(message.params, formatter ?? formatterOf(language));
}

export function renderExplanation(explanation: Explanation, formatter?: Formatter, language: Language = 'en'): string[] {
  return explanation.map((s) => renderMessage(s.message, formatter, language));
}
