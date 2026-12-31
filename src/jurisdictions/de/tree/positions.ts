import type { Branch } from '../../../tree/types.js';

export const positions: Branch = {
  id: 'positions',
  title: { en: 'Futures, margin, prediction markets, shares as tokens', de: 'Futures, Margin, Prognosemärkte, Aktien als Token' },
  questions: [
    {
      ask: { en: 'What was it?', de: 'Was war es?' },
      answers: [
        {
          if: { en: 'A future, perpetual, option or CFD', de: 'Ein Future, Perpetual, eine Option oder ein CFD' },
          questions: [
            {
              ask: { en: 'How did it end?', de: 'Wie ging es aus?' },
              answers: [
                {
                  id: 'derivative-with-a-profit',
                  if: { en: 'With a profit of 3,000 USDT, worth €2,700', de: 'Mit 3.000 USDT Gewinn, 2.700 € wert' },
                  rows: ['2025-06-01,Platform,derivative-profit,3000,USDT,,,,,profit'],
                  prices: { USDT: { '2025-06-01': '0.9' } },
                  rules: ['DE.20.DERIVATIVES', 'DE.20.ALLOWANCE', 'DE.20.FLAT_TAX'],
                  taxable: { 2025: { capital: '1700' } },
                  cases: ['futures-in-stablecoins-and-coins', 'allowance-used-by-a-bank', 'margin-settled-in-cash'],
                  note: { en: 'Capital income has an allowance: €1,000 a year stay tax-free.', de: 'Für Kapitalerträge gibt es einen Freibetrag: 1.000 € im Jahr bleiben steuerfrei.' },
                },
                {
                  id: 'derivative-with-fees',
                  if: { en: 'With a profit of €3,000 and fees of €100', de: 'Mit 3.000 € Gewinn und 100 € Gebühren' },
                  rows: ['2025-06-01,Platform,derivative-profit,3000,EUR,,,,,profit', '2025-06-02,Platform,derivative-fee,,,100,EUR,,,fee'],
                  about: ['profit', 'fee'],
                  rules: ['DE.20.COSTS'],
                  taxable: { 2025: { capital: '1900' } },
                  cases: ['letter-option-closed'],
                },
                {
                  id: 'derivative-loss-before-a-profit',
                  if: { en: 'With a loss of €3,000, and in the next year a profit of €5,000', de: 'Mit 3.000 € Verlust, und im nächsten Jahr mit 5.000 € Gewinn' },
                  rows: ['2025-06-01,Platform,derivative-loss,,,3000,EUR,,,loss', '2026-06-01,Platform,derivative-profit,5000,EUR,,,,,profit'],
                  about: ['loss', 'profit'],
                  rules: ['DE.20.LOSSES'],
                  taxable: { 2025: { capital: '0' }, 2026: { capital: '1000' } },
                  cases: ['capital-losses-and-the-allowance', 'letter-losses-of-two-brokers'],
                },
                {
                  if: { en: 'With a loss of 1 ETH out of my collateral, bought for €2,000 and now worth €3,500', de: 'Mit 1 ETH Verlust aus meiner Sicherheit, gekauft für 2.000 € und jetzt 3.500 € wert' },
                  rows: ['2025-01-10,Platform,buy,1,ETH,2000,EUR,,,bought', '2025-06-01,Platform,derivative-loss,,,1,ETH,,,loss'],
                  prices: { ETH: { '2025-06-01': '3500' } },
                  rules: ['DE.20.SETTLEMENT'],
                  cases: ['perpetual-with-coin-collateral'],
                  views: [
                    { id: 'collateral-given-up-is-sold', if: { en: 'The coins given up are sold', de: 'Die abgegebenen Coins sind verkauft' }, settings: { derivativeLossSettlement: 'disposal' }, taxable: { 2025: { sales: '1500', capital: '0' } } },
                    { id: 'collateral-given-up-is-not-sold', if: { en: 'They only leave', de: 'Sie gehen nur ab' }, settings: { derivativeLossSettlement: 'neutral' }, taxable: { 2025: { capital: '0' } } },
                  ],
                },
              ],
            },
          ],
        },
        {
          if: { en: 'A margin trade with real coins', de: 'Ein Margin-Handel mit echten Coins' },
          questions: [
            {
              ask: { en: 'What came first?', de: 'Was kam zuerst?' },
              answers: [
                {
                  id: 'margin-long',
                  if: { en: 'The purchase, with €50 interest for the borrowed money', de: 'Der Kauf, mit 50 € Zinsen für das geliehene Geld' },
                  rows: ['2025-04-01,Exchange,margin-trade,1,ETH,2000,EUR,,,opened', '2025-05-01,Exchange,margin-fee,,,50,EUR,,,interest', '2025-05-01 12:00,Exchange,margin-trade,3500,EUR,1,ETH,,,closed'],
                  rules: ['DE.23.MARGIN'],
                  taxable: { 2025: { sales: '1450' } },
                  cases: ['margin-long', 'margin-charge-with-a-fee-in-coins'],
                },
                {
                  id: 'margin-short',
                  if: { en: 'The sale, of borrowed coins', de: 'Der Verkauf, mit geliehenen Coins' },
                  rows: ['2025-04-01,Exchange,margin-trade,3500,EUR,1,ETH,,,opened', '2025-05-01,Exchange,margin-trade,1,ETH,2000,EUR,,,closed'],
                  about: ['opened'],
                  rules: ['DE.23.SHORT_SALE'],
                  taxable: { 2025: { sales: '1500' } },
                  cases: ['margin-short', 'short-sale-still-open', 'short-sale-before-the-move'],
                },
              ],
            },
          ],
        },
        {
          if: { en: 'The platform sold my collateral to pay the debt', de: 'Die Plattform hat meine Sicherheit verkauft, um die Schuld zu begleichen' },
          rows: ['2025-01-10,Platform,buy,1,ETH,2000,EUR,,,bought', '2025-06-01,Platform,liquidation,3300,EUR,1,ETH,,,liquidated'],
          prices: { ETH: { '2025-06-01': '3500' } },
          rules: ['DE.23.LIQUIDATION'],
          cases: ['forced-liquidation'],
          views: [
            { id: 'liquidation-is-a-sale', if: { en: 'It is a sale of mine', de: 'Das ist ein Verkauf von mir' }, settings: { forcedLiquidation: 'disposal' }, taxable: { 2025: { sales: '1300' } } },
            { id: 'liquidation-is-no-sale', if: { en: 'It is no sale of mine', de: 'Das ist kein Verkauf von mir' }, settings: { forcedLiquidation: 'neutral' }, taxable: {} },
          ],
        },
        {
          if: { en: 'A prediction market: €3,000 won, €500 lost', de: 'Ein Prognosemarkt: 3.000 € gewonnen, 500 € verloren' },
          rows: ['2025-06-01,Platform,prediction-profit,3000,EUR,,,,,won', '2025-06-02,Platform,prediction-loss,,,500,EUR,,,lost'],
          about: ['won', 'lost'],
          rules: ['DE.PREDICTION'],
          cases: ['prediction-market'],
          views: [
            { id: 'prediction-as-a-private-sale', if: { en: 'Private sales', de: 'Private Veräußerungen' }, settings: { predictionMarkets: 'private-sale' }, taxable: { 2025: { sales: '2500' } } },
            { id: 'prediction-as-a-derivative', if: { en: 'Forward transactions, so capital income', de: 'Termingeschäfte, also Kapitalerträge' }, settings: { predictionMarkets: 'derivative' }, taxable: { 2025: { capital: '1500' } } },
            { id: 'prediction-as-a-bet', if: { en: 'Bets, not taxed', de: 'Wetten, nicht steuerbar' }, settings: { predictionMarkets: 'bet' }, taxable: {} },
          ],
        },
        {
          if: { en: 'A share as a token, held for a year and a half', de: 'Eine Aktie als Token, anderthalb Jahre gehalten' },
          rows: ['2024-01-10,Exchange,buy,10,TSLAX,2000,EUR,,,bought', '2025-07-10,Exchange,sell,3500,EUR,10,TSLAX,,,sale'],
          rules: ['DE.20.SECURITY_TOKEN'],
          cases: ['share-as-a-token'],
          views: [
            { id: 'share-token-as-a-share', if: { en: 'Like a share: capital income, whatever the holding period', de: 'Wie eine Aktie: Kapitalertrag, egal wie lange gehalten' }, settings: {}, taxable: { 2025: { capital: '500' } } },
            { id: 'share-token-as-a-coin', if: { en: 'Like a coin: tax-free after a year', de: 'Wie ein Coin: nach einem Jahr steuerfrei' }, settings: { securityTokens: { TSLAX: false } }, taxable: { 2025: { sales: '0' } } },
          ],
        },
      ],
    },
  ],
};
