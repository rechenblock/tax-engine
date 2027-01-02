import type { Branch } from '../../../tree/types.js';

const BOUGHT = '2025-01-10,Exchange,buy,1,ETH,2000,EUR,,,bought';

export const circumstances: Branch = {
  id: 'circumstances',
  title: { en: 'Something is special', de: 'Etwas ist besonders' },
  questions: [
    {
      ask: { en: 'What is it?', de: 'Was ist es?' },
      answers: [
        {
          if: { en: 'I moved to Germany on 1 July 2025', de: 'Ich bin am 01.07.2025 nach Deutschland gezogen' },
          questions: [
            {
              ask: { en: 'When were the coins sold?', de: 'Wann wurden die Coins verkauft?' },
              answers: [
                {
                  id: 'sold-before-the-move',
                  if: { en: 'Before the move', de: 'Vor dem Umzug' },
                  rows: [BOUGHT, '2025-06-10,Exchange,sell,3500,EUR,1,ETH,,,sale'],
                  settings: { residentSince: '2025-07-01' },
                  rules: ['DE.RESIDENCE'],
                  taxable: {},
                  cases: ['moved-to-germany'],
                },
                {
                  id: 'sold-after-the-move',
                  if: { en: 'After it, less than a year after they were bought', de: 'Danach, weniger als ein Jahr nach dem Kauf' },
                  rows: [BOUGHT, '2025-08-10,Exchange,sell,3500,EUR,1,ETH,,,sale'],
                  settings: { residentSince: '2025-07-01' },
                  rules: ['DE.23.HOLDING_PERIOD'],
                  taxable: { 2025: { sales: '1500' } },
                  note: { en: 'Day and price of the real purchase count, although it was before the move.', de: 'Es zählen Tag und Preis des echten Kaufs, obwohl er vor dem Umzug lag.' },
                },
              ],
            },
          ],
        },
        {
          id: 'no-price-known',
          if: { en: 'Nobody knows the price of the coins', de: 'Niemand kennt den Kurs der Coins' },
          rows: ['2025-01-10,Wallet,buy,1000,ABC,1500,EUR,,,bought', '2025-06-01,Wallet,swap,5,DEF,1000,ABC,,,swap'],
          rules: ['DE.VALUATION'],
          taxable: { 2025: { sales: '0' } },
          cases: ['a-price-nobody-has', 'swap-with-the-price-of-another-coin'],
        },
        {
          if: { en: 'Bought and sold in dollars, and the dollar fell', de: 'In Dollar gekauft und verkauft, und der Dollar ist gefallen' },
          rows: ['2025-01-10,Exchange,buy,30000,USD,29100,EUR,,,dollars', '2025-02-01,Exchange,buy,0.3,BTC,30000,USD,,,bought', '2025-06-01,Exchange,sell,36000,USD,0.3,BTC,,,sale', '2025-09-01,Exchange,sell,30600,EUR,36000,USD,,,back'],
          about: ['bought', 'sale', 'back'],
          prices: { USD: { '2025-02-01': '0.96', '2025-06-01': '0.88' } },
          rules: ['DE.FOREIGN_CURRENCY'],
          cases: ['trading-in-dollars', 'dollars-moved-between-two-accounts', 'ruling-dollars-spent-and-earned-again'],
          views: [
            { id: 'dollars-count', if: { en: 'Dollars are assets, too', de: 'Auch Dollar sind Wirtschaftsgüter' }, settings: { trackForeignFiat: true }, taxable: { 2025: { sales: '1500' } } },
            { id: 'only-the-coin-counts', if: { en: 'Only the coin counts', de: 'Nur der Coin zählt' }, settings: { trackForeignFiat: false }, taxable: { 2025: { sales: '2880' } } },
          ],
        },
        {
          id: 'money-without-a-rate',
          if: { en: 'Sold for money of which no rate is published (roubles)', de: 'Gegen Geld verkauft, für das kein Kurs veröffentlicht wird (Rubel)' },
          rows: ['2025-01-10,Exchange,buy,1,BTC,55000,EUR,,,bought', '2025-04-10,Exchange,sell,6000000,RUB,1,BTC,,,sale'],
          prices: { BTC: { '2025-04-10': '60000' } },
          rules: ['DE.FOREIGN_CURRENCY', 'DE.VALUATION'],
          taxable: { 2025: { sales: '5000' } },
          cases: ['bitcoin-bought-with-roubles', 'coins-bought-with-money-from-abroad'],
        },
        {
          id: 'large-trade-abroad',
          if: { en: 'A trade above €50,000 on a platform abroad', de: 'Ein Handel über 50.000 € auf einer Plattform im Ausland' },
          rows: ['2025-03-03,Binance,buy,1,BTC,82000,EUR,,,bought'],
          rules: ['DE.AWV'],
          taxable: {},
          cases: ['large-trade-on-a-platform-abroad'],
        },
        {
          if: { en: 'Bought in January 2027, sold 14 months later (a reform is planned, not enacted)', de: 'Im Januar 2027 gekauft, 14 Monate später verkauft (eine Reform ist geplant, nicht beschlossen)' },
          rows: ['2027-01-05,Exchange,buy,1,ETH,2000,EUR,,,bought', '2028-03-05,Exchange,sell,3500,EUR,1,ETH,,,sale'],
          rules: ['DE.REFORM_2027'],
          cases: ['planned-reform-of-2027'],
          views: [
            { id: 'law-as-it-is', if: { en: 'The law as it is', de: 'Geltendes Recht' }, settings: { cryptoReform2027: 'off' }, taxable: { 2028: { sales: '0' } } },
            { id: 'planned-reform', if: { en: 'The draft of the reform', de: 'Der Entwurf der Reform' }, settings: { cryptoReform2027: 'draft' }, taxable: { 2028: { capital: '500' } } },
          ],
        },
      ],
    },
  ],
};
