import type { Branch } from '../../../tree/types.js';

const BOUGHT = '2025-01-10,Exchange,buy,1,ETH,2000,EUR,,,bought';
const BOUGHT_2024 = '2024-03-10,Exchange,buy,1,ETH,2000,EUR,,,bought';

export const sold: Branch = {
  id: 'sold',
  title: { en: 'I sold, swapped or spent them', de: 'Ich habe sie verkauft, getauscht oder ausgegeben' },
  questions: [
    {
      ask: { en: 'What did you get for them?', de: 'Was haben Sie dafür bekommen?' },
      answers: [
        {
          id: 'sold-for-euros',
          if: { en: 'Euros', de: 'Euro' },
          rows: [BOUGHT, '2025-06-10,Exchange,sell,3500,EUR,1,ETH,,,sale'],
          rules: ['DE.23.DISPOSAL', 'DE.23.GAIN'],
          taxable: { 2025: { sales: '1500' } },
          cases: ['billions-of-a-cheap-coin'],
        },
        {
          id: 'swapped-for-a-coin',
          if: { en: 'Another coin', de: 'Einen anderen Coin' },
          rows: [BOUGHT, '2025-06-10,Exchange,swap,0.035,BTC,1,ETH,,,swap'],
          prices: { ETH: { '2025-06-10': '3500' }, BTC: { '2025-06-10': '100000' } },
          rules: ['DE.23.SWAP'],
          taxable: { 2025: { sales: '1500' } },
          cases: ['ruling-bitcoin-ether-monero', 'same-coin-on-both-sides'],
          note: { en: 'A swap is a sale of one coin and a purchase of the other: the holding period of the new one starts that day.', de: 'Ein Tausch ist der Verkauf des einen und der Kauf des anderen Coins: Für den neuen beginnt die Haltefrist an diesem Tag.' },
        },
        {
          id: 'swapped-for-an-nft',
          if: { en: 'An NFT', de: 'Ein NFT' },
          rows: [BOUGHT, '2025-06-10,Exchange,swap,1,NFT-7,1,ETH,,,swap'],
          prices: { ETH: { '2025-06-10': '3500' } },
          rules: ['DE.23.NFT'],
          taxable: { 2025: { sales: '1500' } },
          cases: ['nft-paid-with-ether', 'nft-for-an-nft'],
        },
        {
          id: 'spent',
          if: { en: 'Goods or a service', de: 'Eine Ware oder Dienstleistung' },
          rows: [BOUGHT, '2025-06-10,Exchange,payment,,,1,ETH,,,payment'],
          prices: { ETH: { '2025-06-10': '3500' } },
          rules: ['DE.23.DISPOSAL'],
          taxable: { 2025: { sales: '1500' } },
        },
        {
          id: 'new-version-of-the-token',
          if: { en: 'The new version of the same token', de: 'Die neue Version desselben Tokens' },
          rows: ['2025-01-10,Wallet,buy,1000,OLD,500,EUR,,,bought', '2025-06-10,Wallet,token-migration,1000,NEW,1000,OLD,,,migration'],
          prices: { OLD: { '2025-06-10': '2' }, NEW: { '2025-06-10': '2' } },
          rules: ['DE.TOKEN_MIGRATION'],
          taxable: {},
          cases: ['token-moved-to-a-new-version'],
        },
      ],
    },
    {
      ask: { en: 'How long had you held them? Bought on 10 March 2024, sold on …', de: 'Wie lange haben Sie sie gehalten? Gekauft am 10.03.2024, verkauft …' },
      answers: [
        {
          id: 'sold-after-exactly-a-year',
          if: { en: '10 March 2025, exactly one year later', de: 'am 10.03.2025, genau ein Jahr später' },
          rows: [BOUGHT_2024, '2025-03-10,Exchange,sell,3500,EUR,1,ETH,,,sale'],
          rules: ['DE.23.HOLDING_PERIOD'],
          taxable: { 2025: { sales: '1500' } },
          cases: ['last-day-of-the-holding-period'],
        },
        {
          id: 'sold-a-day-later',
          if: { en: '11 March 2025, one day more', de: 'am 11.03.2025, einen Tag später' },
          rows: [BOUGHT_2024, '2025-03-11,Exchange,sell,3500,EUR,1,ETH,,,sale'],
          rules: ['DE.23.HOLDING_PERIOD'],
          taxable: { 2025: { sales: '0' } },
        },
        {
          id: 'two-purchases-one-sale',
          if: { en: 'Two purchases in one sale: one from March 2024, one from January 2025', de: 'Zwei Käufe in einem Verkauf: einer vom März 2024, einer vom Januar 2025' },
          rows: ['2024-03-10,Exchange,buy,1,ETH,2000,EUR,,,first', '2025-01-10,Exchange,buy,1,ETH,2000,EUR,,,second', '2025-06-10,Exchange,sell,7000,EUR,2,ETH,,,sale'],
          rules: ['DE.23.FIFO_PER_WALLET', 'DE.23.HOLDING_PERIOD'],
          taxable: { 2025: { sales: '1500' } },
          cases: ['fifo-across-two-years', 'letter-change-of-a-bitcoin-payment', 'savings-plan', 'form-of-2026-per-coin-and-platform'],
          note: { en: 'One sale is divided: the oldest purchase leaves first.', de: 'Ein Verkauf wird aufgeteilt: Der älteste Kauf geht zuerst.' },
        },
      ],
    },
    {
      ask: { en: 'What did all sales of the year come to?', de: 'Was ergaben alle Verkäufe des Jahres zusammen?' },
      answers: [
        {
          id: 'gain-below-the-limit',
          if: { en: 'A gain of €999.99', de: 'Einen Gewinn von 999,99 €' },
          rows: [BOUGHT, '2025-06-10,Exchange,sell,2999.99,EUR,1,ETH,,,sale'],
          rules: ['DE.23.FREIGRENZE'],
          taxable: { 2025: { sales: '0' } },
          cases: ['just-below-both-limits', 'gain-below-the-limit-uses-no-loss', 'years-around-the-old-limits'],
        },
        {
          id: 'gain-at-the-limit',
          if: { en: 'A gain of €1,000', de: 'Einen Gewinn von 1.000 €' },
          rows: [BOUGHT, '2025-06-10,Exchange,sell,3000,EUR,1,ETH,,,sale'],
          rules: ['DE.23.FREIGRENZE'],
          taxable: { 2025: { sales: '1000' } },
          cases: ['exactly-at-both-limits', 'sold-in-six-parts-at-the-limit', 'gold-and-crypto-share-one-limit'],
          note: { en: 'A limit, not an allowance: one cent more, and the whole gain is taxable.', de: 'Eine Freigrenze, kein Freibetrag: ein Cent mehr, und der ganze Gewinn ist steuerpflichtig.' },
        },
        {
          id: 'loss-after-a-gain',
          if: { en: 'A loss, after a gain in the year before', de: 'Einen Verlust, nach einem Gewinn im Jahr davor' },
          rows: ['2024-02-01,Exchange,buy,1,ETH,2000,EUR,,,first', '2024-06-01,Exchange,sell,4500,EUR,1,ETH,,,gain', '2025-02-01,Exchange,buy,1,ETH,3000,EUR,,,second', '2025-06-01,Exchange,sell,2000,EUR,1,ETH,,,loss'],
          rules: ['DE.23.LOSSES', 'DE.23.LOSS_CARRYOVER'],
          taxable: { 2024: { sales: '1500' }, 2025: { sales: '0' } },
          cases: ['loss-carried-back-and-forward', 'losses-named-by-notices', 'ruling-loss-carried-back-into-2017', 'ruling-sold-and-bought-back-the-same-day'],
        },
        {
          id: 'loss-before-a-gain',
          if: { en: 'A loss, before a gain in the next year', de: 'Einen Verlust, vor einem Gewinn im nächsten Jahr' },
          rows: ['2025-02-01,Exchange,buy,1,ETH,3000,EUR,,,first', '2025-06-01,Exchange,sell,2000,EUR,1,ETH,,,loss', '2026-02-01,Exchange,buy,1,ETH,2000,EUR,,,second', '2026-06-01,Exchange,sell,4500,EUR,1,ETH,,,gain'],
          about: ['loss'],
          rules: ['DE.23.LOSS_CARRYOVER'],
          taxable: { 2025: { sales: '0' }, 2026: { sales: '1500' } },
        },
        {
          id: 'loss-after-more-than-a-year',
          if: { en: 'A gain of €1,500, and a loss of €1,000 on coins held for two years', de: 'Einen Gewinn von 1.500 € und 1.000 € Verlust mit zwei Jahre alten Coins' },
          rows: ['2023-05-01,Exchange,buy,1,ETH,3000,EUR,,,old', '2025-01-10,Exchange,buy,0.1,BTC,5000,EUR,,,new', '2025-06-10,Exchange,sell,6500,EUR,0.1,BTC,,,gain', '2025-06-11,Exchange,sell,2000,EUR,1,ETH,,,loss'],
          rules: ['DE.23.HOLDING_PERIOD'],
          taxable: { 2025: { sales: '1500' } },
          cases: ['losses-within-and-after-a-year', 'sold-at-a-loss-and-bought-back'],
          note: { en: 'After a year a loss counts as little as a gain.', de: 'Nach einem Jahr zählt ein Verlust so wenig wie ein Gewinn.' },
        },
      ],
    },
    {
      ask: { en: 'Did the trade cost a fee of €20?', de: 'Hat der Handel 20 € Gebühr gekostet?' },
      answers: [
        {
          id: 'fee-of-a-sale',
          if: { en: 'Yes, and it was a sale for euros', de: 'Ja, und es war ein Verkauf gegen Euro' },
          rows: [BOUGHT, '2025-06-10,Exchange,sell,3500,EUR,1,ETH,20,EUR,sale'],
          rules: ['DE.23.FEES'],
          taxable: { 2025: { sales: '1480' } },
        },
        {
          if: { en: 'Yes, and it was a swap', de: 'Ja, und es war ein Tausch' },
          rows: [BOUGHT, '2025-06-10,Exchange,swap,0.035,BTC,1,ETH,20,EUR,swap'],
          prices: { ETH: { '2025-06-10': '3500' }, BTC: { '2025-06-10': '100000' } },
          rules: ['DE.23.SWAP_FEES'],
          cases: ['swaps-and-their-fees', 'nft-gas-written-four-ways'],
          views: [
            { id: 'swap-fee-of-the-coin-given', if: { en: 'It is a cost of the coin given', de: 'Sie gehört zum abgegebenen Coin' }, settings: { swapFees: 'selling-cost' }, taxable: { 2025: { sales: '1480' } } },
            { id: 'swap-fee-of-the-coin-received', if: { en: 'It is part of the price of the coin received', de: 'Sie gehört zum Preis des erhaltenen Coins' }, settings: { swapFees: 'acquisition-cost' }, taxable: { 2025: { sales: '1500' } } },
          ],
        },
      ],
    },
    {
      ask: { en: 'Is the same coin in another wallet, too?', de: 'Liegt derselbe Coin auch in einer anderen Wallet?' },
      answers: [
        {
          if: { en: 'Yes: an old one in the wallet, a new one on the exchange, and the new one was sold', de: 'Ja: ein alter in der Wallet, ein neuer auf der Börse, und der neue wurde verkauft' },
          rows: ['2023-05-01,Wallet,buy,1,ETH,1700,EUR,,,old', '2025-01-10,Exchange,buy,1,ETH,2000,EUR,,,new', '2025-06-10,Exchange,sell,3500,EUR,1,ETH,,,sale'],
          rules: ['DE.23.FIFO_PER_WALLET'],
          cases: ['one-queue-per-wallet', 'sold-while-another-coin-is-on-its-way'],
          views: [
            { id: 'one-queue-per-wallet', if: { en: 'Each wallet has a queue of its own', de: 'Jede Wallet hat ihre eigene Reihenfolge' }, settings: { costBasisScope: 'per-wallet' }, taxable: { 2025: { sales: '1500' } } },
            { id: 'one-queue-for-all-wallets', if: { en: 'One queue for all wallets', de: 'Eine Reihenfolge für alle Wallets' }, settings: { costBasisScope: 'universal' }, taxable: { 2025: { sales: '0' } } },
          ],
        },
      ],
    },
    {
      ask: { en: 'When did the money come?', de: 'Wann kam das Geld?' },
      answers: [
        {
          id: 'paid-in-the-next-year',
          if: { en: 'In the next year: taken by the platform in December 2025, paid in February 2026', de: 'Erst im nächsten Jahr: im Dezember 2025 von der Plattform eingezogen, im Februar 2026 bezahlt' },
          rows: ['2025-01-10,Exchange,buy,1000,ABC,2000,EUR,,,bought', '2025-12-16,Exchange,withdrawal,,,1000,ABC,,,taken', '2026-02-10,Exchange,deposit,3500,EUR,,,,,paid'],
          about: ['taken'],
          overrides: { manualTradeLinks: [{ outgoingId: 'taken', incomingId: 'paid' }] },
          rules: ['DE.23.YEAR'],
          taxable: { 2026: { sales: '1500' } },
          cases: ['sold-in-one-year-paid-in-the-next'],
        },
      ],
    },
    {
      ask: { en: 'Is the purchase in the data?', de: 'Steht der Kauf in den Daten?' },
      answers: [
        {
          id: 'purchase-missing',
          if: { en: 'No', de: 'Nein' },
          rows: ['2025-06-10,Exchange,sell,3500,EUR,1,ETH,,,sale'],
          rules: ['DE.MISSING_HISTORY'],
          taxable: { 2025: { sales: '3500' } },
          cases: ['sold-without-a-purchase', 'sold-a-hundred-millionth-more', 'sale-recorded-before-its-purchase', 'sold-and-bought-in-the-same-minute', 'bought-and-moved-in-the-same-minute'],
        },
      ],
    },
  ],
};
