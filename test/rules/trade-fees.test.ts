import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';
import type { EngineSettings } from '../../src/types.js';

const p = prices([
  { asset: 'ETH', date: '2024-03-01', eur: '2000' },
  { asset: 'BTC', date: '2024-03-01', eur: '40000' },
  { asset: 'BNB', date: '2024-03-01', eur: '400' },
  { asset: 'USD', date: '2024-02-01', eur: '0.90' },
  { asset: 'USD', date: '2024-03-01', eur: '0.90' },
]);

/** 1 BTC given for 20 ETH; the fee is worth 20 € whatever it is paid in. */
const SWAP_FEES = { 'coin given': '0.0005 BTC', 'coin received': '0.01 ETH', 'third coin': '0.05 BNB', euros: '20 EUR' };

function swap(fee: string, swapFees: EngineSettings['swapFees'] | undefined, bought = '2024-01-01') {
  const r = calculate({
    transactions: [
      tx(bought, 'Ex', 'trade', { out: '30015 EUR', in: '1.0005 BTC' }), // 30,000 € per BTC
      tx('2024-01-01', 'Ex', 'trade', { out: '20 EUR', in: '0.05 BNB' }),
      tx('2024-03-01', 'Ex', 'trade', { out: '1 BTC', in: '20 ETH', fee }),
    ],
    prices: p,
    settings: swapFees ? { swapFees } : {},
  });
  const sale = r.disposals.find((d) => d.kind === 'swap')!;
  const eth = r.openLots.find((l) => l.asset === 'ETH')!;
  return { r, sale, eth, keys: sale.explanation.map((s) => s.message.key) };
}

describe('the fee of a swap (BMF Rz. 59)', () => {
  it.each(Object.entries(SWAP_FEES))('%s: a selling cost of the coin given', (coin, fee) => {
    const { sale, eth, keys } = swap(fee, undefined);
    expect(sale.feesEur).toBe('20');
    // 40,000 − 30,000 − 20; paid in BTC, the fee coins are sold with it: 5 € of their own
    expect(sale.gainEur).toBe(coin === 'coin given' ? '9985' : '9980');
    // what arrived costs the market value of what was given for it, not the fee
    expect(Number(eth.remainingCostEur) / Number(eth.remainingAmount)).toBeCloseTo(2000, 8);
    expect(keys).toContain('trade.feeOfSale');
  });

  it.each(Object.entries(SWAP_FEES))('%s, as a setting: part of what the coin received cost', (coin, fee) => {
    const { sale, eth, keys } = swap(fee, 'acquisition-cost');
    expect(sale.feesEur).toBe('0');
    expect(sale.gainEur).toBe(coin === 'coin given' ? '10005' : '10000');
    if (coin === 'coin received') expect([eth.remainingAmount, eth.remainingCostEur]).toEqual(['19.99', '40000']);
    else expect([eth.remainingAmount, eth.remainingCostEur]).toEqual(['20', '40020']);
    expect(keys).toContain('trade.feeOfPurchase');
  });

  it('the coin given held for more than a year: its fee is as little deductible as the gain is taxable (Rz. 57)', () => {
    const { r, sale } = swap(SWAP_FEES.euros, undefined, '2022-01-01');
    expect([sale.gainEur, sale.taxableGainEur]).toEqual(['9980', '0']);
    expect(r.years.find((y) => y.year === 2024)!.privateSales.feesEur).toBe('0');
  });
});

describe('a purchase or a sale for foreign money: the coin of the fee does not matter', () => {
  const usd = (out: string, inn: string, fee: string, swapFees: EngineSettings['swapFees']) =>
    calculate({
      transactions: [
        tx('2024-02-01', 'Ex', 'non-taxable-in', { in: '2000 USD' }),
        tx('2024-02-01', 'Ex', 'trade', { out: '4000 EUR', in: '2 ETH' }),
        tx('2024-03-01', 'Ex', 'trade', { out, in: inn, fee }),
      ],
      prices: p,
      settings: { swapFees },
    });

  it.each(['selling-cost', 'acquisition-cost'] as const)('bought with dollars: the fee is part of the price (swaps: %s)', (swapFees) => {
    // 1,000 USD = 900 € and a fee of 9 €
    for (const [fee, amount, cost] of [
      ['10 USD', '0.0225', '909'],
      ['9 EUR', '0.0225', '909'],
      ['0.000225 BTC', '0.022275', '900'],
    ] as const) {
      const r = usd('1000 USD', '0.0225 BTC', fee, swapFees);
      const btc = r.openLots.find((l) => l.asset === 'BTC')!;
      expect([btc.remainingAmount, btc.remainingCostEur]).toEqual([amount, cost]);
      expect(r.disposals.map((d) => [d.asset, d.feesEur, Number(d.gainEur)])).toEqual([['USD', '0', 0]]);
    }
  });

  it.each(['selling-cost', 'acquisition-cost'] as const)('sold for dollars: the fee is a selling cost (swaps: %s)', (swapFees) => {
    for (const fee of ['10 USD', '9 EUR']) {
      const sale = usd('1 ETH', '2300 USD', fee, swapFees).disposals[0]!;
      expect([sale.asset, sale.feesEur, sale.gainEur]).toEqual(['ETH', '9', '61']); // 2,070 − 2,000 − 9
    }
  });
});
