import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import type { EngineResult, IssueCode, UserOverrides } from '../../src/types.js';
import { prices, tx } from '../helpers.js';

const p = prices([{ asset: 'BTC', date: '2024-05-01', eur: '60000' }]);
const run = (transactions: ReturnType<typeof tx>[], overrides: UserOverrides = {}) => calculate({ transactions, prices: p, overrides });
const about = (r: EngineResult, code: IssueCode) => r.issues.filter((i) => i.code === code);

describe('two transactions that are not one trade', () => {
  it('money out here and coins in there: once told apart, they are asked about each by itself', () => {
    const paid = tx('2024-05-01', 'Broker', 'withdrawal', { out: '3000 EUR' });
    const got = tx('2024-05-01', 'Ledger', 'deposit', { in: '0.05 BTC' });
    expect(about(run([paid, got]), 'possible-cross-wallet-trade')).toHaveLength(1);
    const apart = run([paid, got], { confirmed: { [`${paid.id}|possible-cross-wallet-trade`]: true, [`${got.id}|possible-cross-wallet-trade`]: true } });
    expect(about(apart, 'possible-cross-wallet-trade')).toEqual([]);
    expect(about(apart, 'unmatched-deposit')).toHaveLength(1);
    // one of them with another partner is another question
    expect(about(run([paid, got], { confirmed: { [`${paid.id}|possible-cross-wallet-trade`]: true } }), 'possible-cross-wallet-trade')).toHaveLength(1);
  });

  it('a coin taken on delisting and a payment for something else', () => {
    const taken = { ...tx('2024-04-01', 'Binance', 'payment', { out: '100 FOO' }), delisting: 'taken' as const };
    const paid = { ...tx('2024-04-03', 'Binance', 'deposit', { in: '80 USDC' }), delisting: 'paid' as const };
    const history = [tx('2024-01-02', 'Binance', 'trade', { out: '90 EUR', in: '100 FOO' }), taken, paid];
    const asked = about(run(history), 'possible-delisting-trade');
    expect(asked).toHaveLength(1);
    const confirmed = Object.fromEntries(asked[0]!.txIds.map((id) => [`${id}|possible-delisting-trade`, true as const]));
    expect(about(run(history, { confirmed }), 'possible-delisting-trade')).toEqual([]);
  });
});
