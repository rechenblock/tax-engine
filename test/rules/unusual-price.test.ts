import { describe, expect, it } from 'vitest';
import { MANUAL_ENTRY, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';

const p = prices([
  { asset: 'BTC', date: '2024-03-01', eur: '60000' },
  { asset: 'ETH', date: '2024-03-01', eur: '3000' },
]);

const byHand = (t: Transaction): Transaction => ({ ...t, source: { ...t.source, importer: MANUAL_ENTRY } });
const issuesOf = (transactions: Transaction[], overrides = {}) =>
  calculate({ transactions, prices: p, overrides }).issues.filter((i) => i.code === 'unusual-trade-price');

describe('a trade entered by hand far from the market price', () => {
  it('is asked about: 0.5 BTC for 1,000 € (a misplaced decimal point)', () => {
    const entry = byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '0.5 BTC' }));
    const [issue] = issuesOf([entry]);
    expect(issue).toMatchObject({ severity: 'warning', txIds: [entry.id], wallet: 'Cash', asset: 'BTC', amount: '29000' });
    expect(issue!.explanation.find((s) => s.kind === 'warning')!.message).toMatchObject({ key: 'issue.unusualTradePrice', params: { times: 30 } });
    // what is at stake: the gap between the two sides
    expect(issue!.impact).toMatchObject({ level: 'may-change', amountEur: '29000' });
  });

  it('a swap is compared by what both sides are worth', () => {
    expect(issuesOf([byHand(tx('2024-03-01', 'W', 'trade', { out: '2 ETH', in: '1 BTC' }))])).toHaveLength(1);
    expect(issuesOf([byHand(tx('2024-03-01', 'W', 'trade', { out: '20 ETH', in: '1 BTC' }))])).toHaveLength(0);
  });

  it('not for a usual price, a small value, an import, a confirmed value or without a market price', () => {
    expect(issuesOf([byHand(tx('2024-03-01', 'Cash', 'trade', { out: '33000 EUR', in: '0.5 BTC' }))])).toHaveLength(0);
    expect(issuesOf([byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1 EUR', in: '0.0001 BTC' }))])).toHaveLength(0);
    expect(issuesOf([tx('2024-03-01', 'Ex', 'trade', { out: '1000 EUR', in: '0.5 BTC' })])).toHaveLength(0);
    const entry = byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '0.5 BTC' }));
    expect(issuesOf([entry], { transactionValuesEur: { [entry.id]: '1000' } })).toHaveLength(0);
    expect(issuesOf([byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '5 XYZ' }))])).toHaveLength(0);
  });
});
