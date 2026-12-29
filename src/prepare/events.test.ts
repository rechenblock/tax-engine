import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { funded, prices, tx } from '../../test/helpers.js';

/** Files give a second, not an order: whatever happened in one second is read so that nothing leaves before it came. */

describe('several things in the same second', () => {
  const second = '2024-03-01T12:00:00Z';
  const p = prices([{ asset: 'BTC', date: second, eur: '50000' }, { asset: 'ETH', date: second, eur: '3000' }]);
  const run = (...rows: ReturnType<typeof tx>[]) => {
    const r = calculate({ transactions: [...funded('A', 'B'), ...rows], prices: p });
    return { missing: r.issues.filter((i) => i.code === 'missing-history'), sold: r.disposals.map((d) => [d.asset, d.wallet, d.costEur]) };
  };

  it('coins come in, then they are exchanged, then spent, in whatever order the rows stand', () => {
    const spent = tx(second, 'A', 'payment', { out: '10 ETH' });
    const swapped = tx(second, 'A', 'trade', { out: '1 BTC', in: '10 ETH' });
    const received = tx(second, 'A', 'staking', { in: '1 BTC' });
    // 1 BTC of 50,000 € becomes 10 ETH of 50,000 €
    for (const rows of [[spent, swapped, received], [swapped, spent, received], [received, swapped, spent]]) {
      expect(run(...rows)).toEqual({ missing: [], sold: [['BTC', 'A', '50000'], ['ETH', 'A', '50000']] });
    }
  });

  it('a transfer between own wallets comes after what arrives and before what is sold there', () => {
    const sold = tx(second, 'B', 'trade', { out: '1 BTC', in: '50000 EUR' });
    const [sent, arrived] = [tx(second, 'A', 'withdrawal', { out: '1 BTC' }), tx(second, 'B', 'deposit', { in: '1 BTC' })];
    const received = tx(second, 'A', 'staking', { in: '1 BTC' });
    expect(run(sold, sent, arrived, received)).toEqual({ missing: [], sold: [['BTC', 'B', '50000']] });
  });
});

/** What the two kinds of order above leave open: coins that only another trade, or a transfer, of the same moment brings. */
describe('one record of a moment needs the coins another one brings', () => {
  const minute = '2024-03-01T12:00:00Z';
  const p = prices([
    { asset: 'ETH', date: minute, eur: '3000' },
    { asset: 'USDT', date: minute, eur: '0.9' },
    { asset: 'BNB', date: minute, eur: '300' },
  ]);
  const run = (rows: ReturnType<typeof tx>[], settings = {}) => calculate({ transactions: [...funded('A', 'B'), ...rows], prices: p, settings });
  const codes = (r: ReturnType<typeof run>) => r.issues.map((i) => i.code);
  const sales = (r: ReturnType<typeof run>) => r.disposals.map((d) => [d.asset, Number(d.costEur), Number(d.gainEur)]);
  const waited = (r: ReturnType<typeof run>) => [...r.disposals, ...r.neutralEvents].filter((x) => x.explanation.some((s) => s.message.key === 'order.sameMoment'));

  it('bought and moved in the same minute: the coins move with their cost', () => {
    const bought = tx(minute, 'A', 'trade', { out: '3000 EUR', in: '1 ETH' });
    const sent = tx(minute, 'A', 'withdrawal', { out: '1 ETH' });
    const arrived = tx('2024-03-01T12:09:00Z', 'B', 'deposit', { in: '1 ETH' });
    const sold = tx('2024-03-02', 'B', 'trade', { out: '1 ETH', in: '3100 EUR' });
    for (const rows of [[bought, sent, arrived, sold], [sold, arrived, sent, bought]]) {
      for (const costBasisScope of ['per-wallet', 'universal'] as const) {
        const r = run(rows, { costBasisScope });
        expect(codes(r)).toEqual([]);
        expect(sales(r)).toEqual([['ETH', 3000, 100]]);
        expect(waited(r).map((x) => ('kind' in x ? x.kind : ''))).toEqual(['transfer']);
      }
    }
  });

  it('a chain of trades and a transfer listed backwards is taken from its beginning, balances too', () => {
    const buy = tx(minute, 'A', 'trade', { out: '900 EUR', in: '1000 USDT' });
    const swap = tx(minute, 'A', 'trade', { out: '1000 USDT', in: '0.3 ETH' });
    const [sent, arrived] = [tx(minute, 'A', 'withdrawal', { out: '0.3 ETH' }), tx(minute, 'B', 'deposit', { in: '0.3 ETH' })];
    const sold = tx(minute, 'B', 'trade', { out: '0.3 ETH', in: '950 EUR' });
    const r = run([sold, arrived, sent, swap, buy]);
    expect(codes(r)).toEqual([]);
    expect(sales(r)).toEqual([['USDT', 900, 0], ['ETH', 900, 50]]);
    expect(r.ledger.filter((e) => Number(e.balance) < 0)).toEqual([]);
  });

  it('a fee in a coin bought in the same minute waits too; one paid out of what arrives does not', () => {
    const swap = tx(minute, 'A', 'trade', { out: '3000 EUR', in: '1 ETH', fee: '0.01 BNB' });
    const bnb = tx(minute, 'A', 'trade', { out: '290 EUR', in: '1 BNB' });
    expect(sales(run([swap, bnb]))).toEqual([['BNB', 2.9, 0.1]]);
    const own = tx(minute, 'A', 'trade', { out: '3000 EUR', in: '1 ETH', fee: '0.01 ETH' });
    const more = tx(minute, 'A', 'trade', { out: '3000 EUR', in: '1 ETH' });
    expect(waited(run([own, more]))).toEqual([]);
  });

  it('coins of an older purchase suffice: the order of the rows stays', () => {
    const old = tx('2023-01-10', 'A', 'trade', { out: '1000 EUR', in: '1 ETH' });
    const [sell, buy] = [tx(minute, 'A', 'trade', { out: '1 ETH', in: '3000 EUR' }), tx(minute, 'A', 'trade', { out: '3000 EUR', in: '1 ETH' })];
    const r = run([old, sell, buy]);
    expect([sales(r), waited(r), r.ledger.filter((e) => e.asset === 'ETH').map((e) => e.balance)]).toEqual([[['ETH', 1000, 2000]], [], ['1', '0', '1']]);
  });

  it('what no record of the moment brings is still missing, and only that much', () => {
    const [sell, buy] = [tx(minute, 'A', 'trade', { out: '3 ETH', in: '9000 EUR' }), tx(minute, 'A', 'trade', { out: '3000 EUR', in: '1 ETH' })];
    const r = run([sell, buy]);
    expect(r.issues.map((i) => [i.code, i.amount])).toEqual([['missing-history', '2']]);
    expect(sales(r)).toEqual([['ETH', 3000, 6000]]);
    // the purchase of another wallet is none of this one
    const elsewhere = tx(minute, 'B', 'trade', { out: '3000 EUR', in: '1 ETH' });
    expect(run([sell, elsewhere]).issues.map((i) => [i.code, i.amount])).toEqual([['missing-history', '3']]);
  });

  it('two that wait for each other: the first goes as before, and is asked about', () => {
    const a = tx(minute, 'A', 'trade', { out: '1000 USDT', in: '0.3 ETH' });
    const b = tx(minute, 'A', 'trade', { out: '0.3 ETH', in: '1000 USDT' });
    const r = run([a, b]);
    expect(r.issues.map((i) => [i.code, i.asset])).toEqual([['missing-history', 'USDT']]);
    expect(r.disposals.map((d) => d.asset)).toEqual(['USDT', 'ETH']);
  });

  it('coins sold on margin before they are bought were lent: a short sale does not wait', () => {
    const short = tx(minute, 'A', 'margin-trade', { out: '1 ETH', in: '3000 EUR' });
    const cover = tx(minute, 'A', 'margin-trade', { out: '2900 EUR', in: '1 ETH' });
    const [sale] = run([short, cover]).disposals;
    expect(sale!.matches.map((x) => x.short)).toEqual(['covered']);
  });

  it('money that comes in the same moment, listed after what it paid for, is not missing', () => {
    const [buy, bank] = [tx(minute, 'C', 'trade', { out: '3000 EUR', in: '1 ETH' }), tx(minute, 'C', 'non-taxable-in', { in: '3000 EUR' })];
    expect(codes(run([buy, bank]))).toEqual([]);
    expect(codes(run([buy, tx('2024-03-01T12:01:00Z', 'C', 'non-taxable-in', { in: '3000 EUR' })]))).toEqual(['negative-fiat-balance']);
  });
});

/** Which of them is used up first is another question than what has to be there first. */
describe('coins that came at one moment are used up in the order of the rows', () => {
  const day = '2025-01-02T11:00:00Z';
  const p = prices([{ asset: 'BTC', date: day, eur: '1100' }]);
  const bought = () => tx(day, 'A', 'trade', { out: '100 EUR', in: '1 BTC' });
  const reward = () => tx(day, 'A', 'staking', { in: '1 BTC' });
  const sold = (wallet = 'A') => tx('2025-01-03', wallet, 'trade', { out: '1 BTC', in: '2100 EUR' });
  const run = (rows: ReturnType<typeof tx>[], settings = {}) => calculate({ transactions: [...funded('A'), ...rows], prices: p, settings });
  const gains = (r: ReturnType<typeof run>) => r.disposals.map((d) => Number(d.gainEur));

  it('a purchase and a reward: the one listed first is sold first', () => {
    for (const costBasisScope of ['per-wallet', 'universal'] as const) {
      // 2,100 − 100; 2,100 − 1,100
      expect(gains(run([bought(), reward(), sold()], { costBasisScope }))).toEqual([2000]);
      expect(gains(run([reward(), bought(), sold()], { costBasisScope }))).toEqual([1000]);
    }
  });

  it('as if each had come a millisecond after the one before, and in a wallet they are moved to as well', () => {
    const later = { ...reward(), timestamp: reward().timestamp + 1 };
    const moved = (amount: string) => [tx('2025-01-02T15:00:00Z', 'A', 'withdrawal', { out: `${amount} BTC` }), tx('2025-01-02T15:05:00Z', 'B', 'deposit', { in: `${amount} BTC` })];
    for (const second of [reward(), later]) {
      expect(gains(run([bought(), second, sold()]))).toEqual([2000]);
      expect(gains(run([bought(), second, ...moved('2'), sold('B')]))).toEqual([2000]);
      expect(gains(run([bought(), second, ...moved('1'), sold('B')]))).toEqual([2000]);
      expect(run([bought(), second, sold()]).openLots.map((l) => l.origin)).toEqual(['income']);
    }
  });

  it('coins of an earlier day still go first, wherever their row stands', () => {
    const old = tx('2024-06-01', 'A', 'trade', { out: '500 EUR', in: '1 BTC' });
    expect(gains(run([bought(), reward(), sold(), old]))).toEqual([1600]);
  });
});
