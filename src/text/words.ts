import type { Language } from '../explain/languages.js';

/** The few words around the explanations of {@link describeResult}. */
export interface Words {
  year: (year: number) => string;
  privateSales: string;
  otherIncome: string;
  capitalIncome: string;
  pay: string;
  beforeResidence: string;
  formLines: string;
  sales: string;
  income: string;
  events: string;
  issues: string;
  gain: string;
  lots: string;
  /** One lot: how much, bought when. */
  lot: (amount: string, day: string) => string;
  footer: string;
}

export const WORDS: Record<Language, Words> = {
  en: {
    year: (y) => `Tax year ${y}`,
    privateSales: 'Private sales (§ 23 EStG)',
    otherIncome: 'Other income (§ 22 Nr. 3 EStG)',
    capitalIncome: 'Capital income (§ 20 EStG)',
    pay: 'Pay in coins (declared elsewhere)',
    beforeResidence: 'Before the move to Germany',
    formLines: 'Lines of the tax return',
    sales: 'Sales, swaps and coins spent',
    income: 'Income received',
    events: 'Results of derivatives',
    issues: 'Open points',
    gain: 'gain',
    lots: 'Lots',
    lot: (amount, day) => `${amount}, bought ${day}`,
    footer: 'A calculation, not tax advice.',
  },
  de: {
    year: (y) => `Steuerjahr ${y}`,
    privateSales: 'Private Veräußerungsgeschäfte (§ 23 EStG)',
    otherIncome: 'Einkünfte aus Leistungen (§ 22 Nr. 3 EStG)',
    capitalIncome: 'Einkünfte aus Kapitalvermögen (§ 20 EStG)',
    pay: 'Vergütung in Kryptowerten (an anderer Stelle zu erklären)',
    beforeResidence: 'Vor dem Zuzug nach Deutschland',
    formLines: 'Zeilen der Steuererklärung',
    sales: 'Verkäufe, Tauschgeschäfte und ausgegebene Coins',
    income: 'Erhaltene Einkünfte',
    events: 'Ergebnisse aus Derivaten',
    issues: 'Offene Punkte',
    gain: 'Gewinn',
    lots: 'Anschaffungen',
    lot: (amount, day) => `${amount}, angeschafft am ${day}`,
    footer: 'Eine Berechnung, keine Steuerberatung.',
  },
  ru: {
    year: (y) => `Налоговый год ${y}`,
    privateSales: 'Частные продажи (§ 23 EStG)',
    otherIncome: 'Прочие доходы (§ 22 Nr. 3 EStG)',
    capitalIncome: 'Доходы с капитала (§ 20 EStG)',
    pay: 'Оплата труда в монетах (декларируется отдельно)',
    beforeResidence: 'До переезда в Германию',
    formLines: 'Строки декларации',
    sales: 'Продажи, обмены и потраченные монеты',
    income: 'Полученные доходы',
    events: 'Результаты деривативов',
    issues: 'Открытые вопросы',
    gain: 'прибыль',
    lots: 'Лоты',
    lot: (amount, day) => `${amount}, куплено ${day}`,
    footer: 'Это расчёт, а не налоговая консультация.',
  },
  tr: {
    year: (y) => `Vergi yılı ${y}`,
    privateSales: 'Özel satışlar (§ 23 EStG)',
    otherIncome: 'Diğer gelirler (§ 22 Nr. 3 EStG)',
    capitalIncome: 'Sermaye gelirleri (§ 20 EStG)',
    pay: 'Coin olarak alınan ücret (başka yerde beyan edilir)',
    beforeResidence: 'Almanya’ya taşınmadan önce',
    formLines: 'Beyanname satırları',
    sales: 'Satışlar, takaslar ve harcanan coinler',
    income: 'Alınan gelirler',
    events: 'Türev işlem sonuçları',
    issues: 'Açık noktalar',
    gain: 'kazanç',
    lots: 'Lotlar',
    lot: (amount, day) => `${amount}, alış tarihi ${day}`,
    footer: 'Bu bir hesaplamadır, vergi danışmanlığı değildir.',
  },
};
