import type { Formatter } from '../explain/messages.js';
import { formatterOf } from '../explain/render.js';
import { Decimal, type DecimalString } from '../model/index.js';
import type { NeutralEvent } from '../types.js';
import type { Verdict, Working } from './outcome.js';
import type { Pot, Text, TreeLanguage } from './types.js';

/** The short words for an outcome. Why it is so stands in the explanation of the engine, never here. */

const KEPT: Text = { en: 'no sale: day and price of the purchase are kept', de: 'kein Verkauf: Tag und Preis des Kaufs bleiben' };
const NO_SALE: Text = { en: 'no sale', de: 'kein Verkauf' };
const AS_BOUGHT: Text = { en: 'count as bought that day', de: 'gelten als an diesem Tag gekauft' };

const NEUTRAL: Record<NeutralEvent['kind'], Text> = {
  transfer: KEPT,
  'token-migration': KEPT,
  'receipt-token': KEPT,
  'liquidity-pool': KEPT,
  'defi-deposit': NO_SALE,
  'defi-withdrawal': KEPT,
  airdrop: { en: 'no income, cost of €0', de: 'keine Einkünfte, Kosten 0 €' },
  'hard-fork': { en: 'no income, the cost is divided', de: 'keine Einkünfte, die Kosten werden aufgeteilt' },
  'gift-in': { en: 'no income', de: 'keine Einkünfte' },
  'gift-out': NO_SALE,
  redeemed: NO_SALE,
  lost: { en: 'no sale, no loss', de: 'kein Verkauf, kein Verlust' },
  'unmatched-withdrawal': { en: 'no sale until you say more', de: 'kein Verkauf, bis Sie mehr sagen' },
  'unmatched-deposit': AS_BOUGHT,
  'non-taxable-in': { en: 'no income, count as bought that day', de: 'keine Einkünfte, gelten als an diesem Tag gekauft' },
  'non-taxable-out': NO_SALE,
  'transfer-fee': { en: 'fee without a sale', de: 'Gebühr ohne Verkauf' },
  'derivative-settlement': { en: 'collateral leaves without a sale', de: 'Sicherheit geht ab, ohne Verkauf' },
  liquidation: NO_SALE,
  'loan-received': { en: 'loan: no purchase, no income', de: 'Darlehen: kein Kauf, keine Einkünfte' },
  'loan-repaid': { en: 'loan returned: no sale', de: 'Darlehen zurückgezahlt: kein Verkauf' },
  'margin-fee': { en: 'cost of the margin sales', de: 'Kosten der Margin-Verkäufe' },
  'short-cover': { en: 'replaces the coins sold before', de: 'ersetzt die vorher verkauften Coins' },
  'pay-received': { en: 'declared elsewhere, count as bought that day', de: 'an anderer Stelle zu erklären, gelten als an diesem Tag gekauft' },
  'token-sale-paid': { en: 'paid, delivered later', de: 'bezahlt, Lieferung später' },
  'token-sale-delivery': { en: 'delivered: bought for what was paid', de: 'geliefert: gekauft für das Bezahlte' },
  'prediction-bet': { en: 'bet: not taxed', de: 'Wette: nicht steuerbar' },
};

/** The law a sum of the year belongs to. */
export const POT_NAMES: Record<Pot, string> = { sales: '§ 23', income: '§ 22 Nr. 3', capital: '§ 20' };

const WORDS = {
  en: {
    taxFree: 'tax-free',
    doesNotCount: 'does not count',
    beforeResidence: 'before the move: not taxed in Germany',
    income: (eur: string) => `income of ${eur}`,
    purchase: (eur: string) => `bought for ${eur}, nothing to tax`,
    question: 'asks you',
    hint: 'a hint',
    sale: 'Sale',
    received: 'Received',
    result: 'Result',
    neutral: 'Not taxed',
    questionTitle: 'What the engine asks',
    hintTitle: 'What the engine points out',
    year: (year: number, pot: string) => `${pot} in ${year}`,
  },
  de: {
    taxFree: 'steuerfrei',
    doesNotCount: 'zählt nicht',
    beforeResidence: 'vor dem Umzug: in Deutschland nicht steuerbar',
    income: (eur: string) => `Einkünfte ${eur}`,
    purchase: (eur: string) => `gekauft für ${eur}, nichts zu versteuern`,
    question: 'fragt nach',
    hint: 'Hinweis',
    sale: 'Verkauf',
    received: 'Zufluss',
    result: 'Ergebnis',
    neutral: 'Nicht besteuert',
    questionTitle: 'Was die Engine fragt',
    hintTitle: 'Worauf die Engine hinweist',
    year: (year: number, pot: string) => `${pot} im Jahr ${year}`,
  },
} satisfies Record<TreeLanguage, unknown>;

const signed = (eur: DecimalString, f: Formatter) => `${new Decimal(eur).isPositive() && !new Decimal(eur).isZero() ? '+' : ''}${f.eur(eur)}`;

/** A verdict in a few words: "§ 23 · 1 ETH: +€1,500.00". */
export function verdictText(verdict: Verdict, language: TreeLanguage, f: Formatter = formatterOf(language)): string {
  const words = WORDS[language];
  switch (verdict.kind) {
    case 'sale': {
      const what = f.amount(verdict.what);
      if (verdict.as === 'before-residence') return `${what} ${words.beforeResidence}`;
      const how = verdict.as !== 'not-taxed' ? POT_NAMES[verdict.as] : new Decimal(verdict.gainEur).isNegative() ? words.doesNotCount : words.taxFree;
      return `${how} · ${what}: ${signed(verdict.gainEur, f)}`;
    }
    case 'income':
      return `${POT_NAMES[verdict.as]} · ${words.income(f.eur(verdict.valueEur))}`;
    case 'result':
      return `${POT_NAMES.capital} · ${signed(verdict.netEur, f)}`;
    case 'neutral':
      return NEUTRAL[verdict.event][language];
    case 'purchase':
      return words.purchase(f.eur(verdict.costEur));
    case 'question':
    case 'hint':
      return words[verdict.kind];
  }
}

/** The heading of a part of the working: "Sale, 1 ETH, 2025-06-10". */
export function workingTitle({ about }: Working, language: TreeLanguage, f: Formatter = formatterOf(language)): string {
  const words = WORDS[language];
  switch (about.kind) {
    case 'year':
      return words.year(about.year, POT_NAMES[about.pot]);
    case 'question':
      return words.questionTitle;
    case 'hint':
      return words.hintTitle;
    default:
      return `${{ sale: words.sale, income: words.received, result: words.result, neutral: words.neutral }[about.kind]}, ${f.amount(about.what)}, ${f.date(about.date)}`;
  }
}
