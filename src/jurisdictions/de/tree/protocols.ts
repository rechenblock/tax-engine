import type { Branch } from '../../../tree/types.js';

const BOUGHT = '2025-01-10,Wallet,buy,1,ETH,2000,EUR,,,bought';
const LOCKED = ['2025-01-10,Wallet,buy,10,SOL,1500,EUR,,,bought', '2025-02-01,Wallet,defi-deposit,,,10,SOL,,,locked'];

export const protocols: Branch = {
  id: 'protocols',
  title: { en: 'I gave them to a protocol (DeFi)', de: 'Ich habe sie einem Protokoll gegeben (DeFi)' },
  questions: [
    {
      ask: { en: 'What did you get for them?', de: 'Was haben Sie dafür bekommen?' },
      answers: [
        {
          if: { en: 'Nothing: they were only locked', de: 'Nichts: Sie wurden nur gesperrt' },
          questions: [
            {
              ask: { en: 'How much came back of 10 SOL?', de: 'Wie viel kam von 10 SOL zurück?' },
              answers: [
                {
                  id: 'locked-and-returned',
                  if: { en: '10 SOL', de: '10 SOL' },
                  rows: [...LOCKED, '2025-06-01,Wallet,defi-withdrawal,10,SOL,,,,,returned'],
                  about: ['locked', 'returned'],
                  prices: { SOL: { '2025-06-01': '150' } },
                  rules: ['DE.PROTOCOL'],
                  taxable: {},
                  cases: ['coins-locked-in-a-protocol'],
                },
                {
                  id: 'returned-with-a-yield',
                  if: { en: '12 SOL', de: '12 SOL' },
                  rows: [...LOCKED, '2025-06-01,Wallet,defi-withdrawal,12,SOL,,,,,returned'],
                  prices: { SOL: { '2025-06-01': '150' } },
                  rules: ['DE.22.3.PROTOCOL', 'DE.PROTOCOL'],
                  taxable: { 2025: { income: '300' } },
                  cases: ['stake-returned-with-its-yield', 'two-protocols-by-name', 'protocol-returns-another-mix', 'a-value-for-all-that-came-back'],
                  note: { en: 'Only what came on top is income.', de: 'Einkünfte sind nur, was obendrauf kam.' },
                },
              ],
            },
          ],
        },
        {
          if: { en: 'A receipt or a wrapped token (aUSDC, WETH)', de: 'Eine Quittung oder einen Wrapped Token (aUSDC, WETH)' },
          rows: [BOUGHT, '2025-06-01,Wallet,receipt-token,1,WETH,1,ETH,,,wrapped'],
          prices: { ETH: { '2025-06-01': '3500' }, WETH: { '2025-06-01': '3500' } },
          rules: ['DE.RECEIPT_TOKEN'],
          cases: ['receipt-token-with-growing-balance', 'receipt-token-with-growing-price', 'interest-in-tokens-returned-first', 'wrapped-token-bought-and-unwrapped'],
          views: [
            { id: 'receipt-stands-for-the-coins', if: { en: 'It stands for the coins', de: 'Er steht für die Coins' }, settings: { receiptTokens: 'neutral' }, taxable: {} },
            { id: 'receipt-is-a-swap', if: { en: 'It is another coin: a swap', de: 'Er ist ein anderer Coin: ein Tausch' }, settings: { receiptTokens: 'swap' }, taxable: { 2025: { sales: '1500' } } },
          ],
        },
        {
          if: { en: 'A share of a liquidity pool', de: 'Einen Anteil an einem Liquiditätspool' },
          rows: [BOUGHT, '2025-06-01,Wallet,liquidity-pool,10,LP,1,ETH,,,pool'],
          prices: { ETH: { '2025-06-01': '3500' } },
          rules: ['DE.LIQUIDITY_POOL'],
          cases: ['pool-left-in-two-steps', 'pool-returns-another-mix', 'pool-returns-more-of-both', 'pool-tokens-moved-in-part', 'pool-fees-written-three-ways'],
          views: [
            { id: 'pool-is-no-swap', if: { en: 'The coins stay yours', de: 'Die Coins bleiben Ihre' }, settings: { liquidityPools: 'neutral' }, taxable: {} },
            { id: 'pool-is-a-swap', if: { en: 'A swap for the shares', de: 'Ein Tausch gegen die Anteile' }, settings: { liquidityPools: 'swap' }, taxable: { 2025: { sales: '1500' } } },
          ],
        },
      ],
    },
  ],
};
