import type { Branch } from '../../../tree/types.js';

const BOUGHT = '2025-01-10,Wallet,buy,1,ETH,2000,EUR,,,bought';

export const left: Branch = {
  id: 'left',
  title: { en: 'They left', de: 'Sie sind weggegangen' },
  questions: [
    {
      ask: { en: 'Where to?', de: 'Wohin?' },
      answers: [
        {
          if: { en: 'To another wallet of mine, with a network fee of 0.01 ETH', de: 'In eine andere Wallet von mir, mit 0,01 ETH Netzwerkgebühr' },
          rows: ['2025-01-10,Wallet,buy,1.01,ETH,2020,EUR,,,bought', '2025-06-01 12:00,Wallet,withdrawal,,,1,ETH,0.01,ETH,out', '2025-06-01 12:10,Other wallet,deposit,1,ETH,,,,,in'],
          about: ['out', 'in'],
          prices: { ETH: { '2025-06-01': '3500' } },
          rules: ['DE.NETWORK_FEE', 'DE.TRANSFER'],
          views: [
            { id: 'network-fee-as-a-sale', if: { en: 'The fee is a sale of 0.01 ETH', de: 'Die Gebühr ist ein Verkauf von 0,01 ETH' }, settings: { cryptoFeeTreatment: 'disposal' }, taxable: { 2025: { sales: '0' } } },
            { id: 'network-fee-as-no-sale', if: { en: 'The fee is no sale', de: 'Die Gebühr ist kein Verkauf' }, settings: { cryptoFeeTreatment: 'neutral' }, taxable: {} },
          ],
        },
        {
          id: 'fee-on-its-own',
          if: { en: 'Only as a fee, for example for a contract', de: 'Nur als Gebühr, zum Beispiel für einen Smart Contract' },
          rows: [BOUGHT, '2025-06-01,Wallet,fee,,,0.1,ETH,,,fee'],
          prices: { ETH: { '2025-06-01': '3500' } },
          rules: ['DE.NETWORK_FEE'],
          taxable: { 2025: { sales: '0' } },
        },
        {
          id: 'given-away',
          if: { en: 'I gave them away', de: 'Ich habe sie verschenkt' },
          rows: [BOUGHT, '2025-06-01,Wallet,gift-out,,,1,ETH,,,gift'],
          prices: { ETH: { '2025-06-01': '3500' } },
          rules: ['DE.GIFT'],
          taxable: {},
          cases: ['gift-sent-and-coins-lost'],
        },
        {
          if: { en: 'They cost €2,000 and were stolen, in a year with a gain of €1,500', de: 'Sie haben 2.000 € gekostet und wurden gestohlen, in einem Jahr mit 1.500 € Gewinn' },
          rows: [BOUGHT, '2025-01-11,Wallet,buy,0.1,BTC,5000,EUR,,,other', '2025-05-01,Wallet,sell,6500,EUR,0.1,BTC,,,gain', '2025-06-01,Wallet,lost,,,1,ETH,,,stolen'],
          rules: ['DE.LOST'],
          cases: ['lost-coins-within-a-year'],
          views: [
            { id: 'stolen-without-a-loss', if: { en: 'No sale, so no loss', de: 'Kein Verkauf, also kein Verlust' }, settings: { lostCoins: 'neutral' }, taxable: { 2025: { sales: '1500' } } },
            { id: 'stolen-as-a-loss', if: { en: 'A sale for €0, so a loss', de: 'Ein Verkauf für 0 €, also ein Verlust' }, settings: { lostCoins: 'loss' }, taxable: { 2025: { sales: '0' } } },
          ],
        },
        {
          id: 'utility-token-redeemed',
          if: { en: 'I redeemed a utility token for the service it was made for', de: 'Ich habe einen Utility-Token für die Leistung eingelöst, für die es ihn gibt' },
          rows: ['2025-01-10,Wallet,buy,100,UTIL,400,EUR,,,bought', '2025-06-01,Wallet,redeemed,,,100,UTIL,,,redeemed'],
          prices: { UTIL: { '2025-06-01': '5' } },
          rules: ['DE.UTILITY_TOKEN'],
          taxable: {},
          cases: ['utility-token-redeemed'],
        },
        {
          id: 'unknown-destination',
          if: { en: 'I do not know', de: 'Das weiß ich nicht' },
          rows: [BOUGHT, '2025-06-01,Wallet,withdrawal,,,1,ETH,,,out'],
          prices: { ETH: { '2025-06-01': '3500' } },
          rules: ['DE.TRANSFER'],
          taxable: {},
        },
      ],
    },
  ],
};
