import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';

/** A fee in the coin that arrives, larger than what arrives: the rest leaves coins held before (BMF 06.03.2025 Rz. 54, 60). */
const book = prices([
  { asset: 'BTC', date: '2024-01-10', eur: '40000' },
  { asset: 'USDT', date: '2024-02-01', eur: '0.9' },
]);

describe('a fee larger than the coins it is taken from', () => {
  const bought = tx('2023-06-01', 'X', 'trade', { out: '3000 EUR', in: '0.1 BTC' });
  const small = (fee: string) => calculate({ transactions: [...funded('X'), bought, tx('2024-01-10', 'X', 'trade', { out: '10 EUR', in: '0.001 BTC', fee })], prices: book });

  it('of a purchase: 0.001 BTC of the older ones are sold for it, 40 € − 30 € = 10 €', () => {
    const r = small('0.002 BTC');
    expect(r.disposals.map((x) => [x.kind, Number(x.amount), Number(x.gainEur)])).toEqual([['fee', 0.001, 10]]);
    const h = holdings(r, 'X', 'BTC');
    expect([h.lots, h.ledger, h.cost]).toEqual([0.099, 0.099, 2970]);
    expect(textOf(r.disposals[0]!.explanation)).toContain('is higher than what arrived (0.001 BTC): the other 0.001 BTC came out of coins held before');
  });

  it('exactly as large: nothing bought, nothing sold, and the 10 € are explained', () => {
    const r = small('0.001 BTC');
    expect(r.disposals).toEqual([]);
    expect(holdings(r, 'X', 'BTC')).toMatchObject({ lots: 0.1, ledger: 0.1, cost: 3000 });
    const event = r.neutralEvents.find((e) => e.kind === 'transfer-fee')!;
    expect([event.amount, event.valueEur]).toEqual(['0', '10']);
    expect(textOf(event.explanation)).toContain('The fee took all of the 0.001 BTC bought');
  });

  it('smaller: fewer units arrive for the same money, as before', () => {
    expect(holdings(small('0.0005 BTC'), 'X', 'BTC')).toMatchObject({ lots: 0.1005, ledger: 0.1005, cost: 3010 });
  });

  it('of a swap: the coins given bear all of it as a selling cost', () => {
    const r = calculate({ transactions: [...funded('X'), bought, tx('2023-07-01', 'X', 'trade', { out: '20 EUR', in: '40 ADA' }), tx('2024-01-10', 'X', 'trade', { out: '40 ADA', in: '0.001 BTC', fee: '0.002 BTC' })], prices: book });
    const ada = r.disposals.find((x) => x.asset === 'ADA')!;
    expect([ada.proceedsEur, ada.feesEur, ada.gainEur].map(Number)).toEqual([40, 80, -60]);
    expect(holdings(r, 'X', 'BTC')).toMatchObject({ lots: 0.099, ledger: 0.099 });
  });

  const collateral = [...funded('F'), tx('2024-01-02', 'F', 'trade', { out: '90 EUR', in: '100 USDT' })];

  it('of a derivative: 5 USDT won, 8 USDT charged — 3 USDT leave the collateral, the result stays −2.70 €', () => {
    const r = calculate({ transactions: [...collateral, tx('2024-02-01', 'F', 'derivative-profit', { in: '5 USDT', fee: '8 USDT' })], prices: book });
    expect(Number(r.capitalIncome[0]!.netEur)).toBeCloseTo(-2.7, 10);
    expect(holdings(r, 'F', 'USDT')).toMatchObject({ lots: 97, ledger: 97 });
    expect(r.disposals.map((x) => [x.kind, Number(x.amount), Number(x.proceedsEur)])).toEqual([['settlement', 3, 2.7]]);
  });

  it.each(['private-sale', 'derivative', 'bet'] as const)('of a prediction market (view %s)', (predictionMarkets) => {
    const r = calculate({ transactions: [...collateral, tx('2024-02-01', 'F', 'prediction-profit', { in: '5 USDT', fee: '8 USDT' })], prices: book, settings: { predictionMarkets } });
    expect(holdings(r, 'F', 'USDT')).toMatchObject({ lots: 97, ledger: 97 });
  });
});
