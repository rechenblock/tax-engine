import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import type { Transaction } from '../model/index.js';
import { funded, holdings, prices, textOf, tx } from '../../test/helpers.js';

/** Margin trading: with real coins (§ 23) and settled in cash (§ 20). Whole histories with the same mechanics: cases/. */

const usdt = (date: string, eur: string) => ({ asset: 'USDT', date, eur });
const none = prices([]);

describe('long positions with real coins (LabMargin1, LabMargin4)', () => {
  const transactions = [
    tx('2024-01-15', 'Kraken', 'trade', { out: '4000 EUR', in: '0.1 BTC' }),
    tx('2024-02-10', 'Kraken', 'margin-trade', { out: '4500 EUR', in: '0.1 BTC' }),
    tx('2024-03-10T12:00:00Z', 'Kraken', 'margin-trade', { out: '0.1 BTC', in: '6000 EUR' }),
    tx('2024-03-10T12:05:00Z', 'Kraken', 'margin-fee', { out: '12 EUR' }),
    tx('2024-04-10', 'Kraken', 'trade', { out: '0.1 BTC', in: '6500 EUR' }),
  ];
  const r = calculate({ transactions, prices: none });

  it('are trades in the FIFO order of the wallet', () => {
    expect(r.disposals.map((d) => [d.proceedsEur, d.costEur])).toEqual([['6000', '4000'], ['6500', '4500']]);
    expect(r.disposals[0]!.explanation.map((s) => s.rule)).toContain('DE.23.MARGIN');
    expect(r.disposals[1]!.explanation.map((s) => s.rule)).not.toContain('DE.23.MARGIN');
  });

  it('the margin fee is a cost of the last margin sale', () => {
    // the position is closed, although FIFO sold the older coins and those bought on margin are still there
    expect(r.disposals[0]).toMatchObject({ feesEur: '12', gainEur: '1988' });
    expect(r.disposals[1]).toMatchObject({ feesEur: '0' });
    const closed = calculate({ transactions: transactions.slice(1, 4), prices: none });
    expect(closed.disposals[0]).toMatchObject({ feesEur: '12', gainEur: '1488', taxableGainEur: '1488' });
    expect(closed.disposals[0]!.matches[0]).toMatchObject({ feesEur: '12', gainEur: '1488' });
    expect(textOf(closed.disposals[0]!.explanation)).toContain('A margin fee of €12.00 belongs to this position');
    expect(r.capitalIncome).toEqual([]);
  });

  it('fees while a position is open belong to the sale that closes it', () => {
    const hourly = [1, 2, 3].map((d) => tx(`2024-02-1${d}`, 'Kraken', 'margin-fee', { out: '1 EUR' }));
    const x = calculate({ transactions: [transactions[1]!, ...hourly, transactions[2]!], prices: none });
    expect(x.disposals[0]).toMatchObject({ feesEur: '3', gainEur: '1497' });
    expect(textOf(x.disposals[0]!.explanation)).toContain('3 margin fees of €3.00 in total');
    expect(x.disposals[0]!.explanation.filter((s) => s.message.key === 'margin.costs')).toHaveLength(1);
  });

  it('a fee of a position that never closes waits, and says so', () => {
    const x = calculate({ transactions: [...transactions.slice(0, 2), tx('2024-02-20', 'Kraken', 'margin-fee', { out: '3 EUR' }), transactions[4]!], prices: none });
    expect(x.disposals[0]).toMatchObject({ feesEur: '0' });
    expect(textOf(x.neutralEvents.find((n) => n.kind === 'margin-fee')!.explanation)).toContain('still open');
  });

  it('euros below zero are borrowed money, no missing deposit', () => {
    expect(r.issues).toEqual([]);
  });

  describe('a charge with a fee beside it: both were paid', () => {
    const [open, close] = [tx('2025-02-01', 'Kraken', 'margin-trade', { out: '20000 EUR', in: '1 BTC' }), tx('2025-03-01', 'Kraken', 'margin-trade', { out: '1 BTC', in: '22000 EUR' })];
    const charged = (fee: string, more: Transaction[] = [], book = none) =>
      calculate({ transactions: [...more, open, tx('2025-02-10', 'Kraken', 'margin-fee', { out: '50 EUR', fee }), close], prices: book });

    it('in one currency', () => {
      const r = charged('30 EUR');
      expect(r.disposals).toMatchObject([{ asset: 'BTC', feesEur: '80', gainEur: '1920' }]);
      expect(r.neutralEvents.filter((e) => e.kind === 'margin-fee').map((e) => `${e.amount} ${e.asset}`)).toEqual(['50 EUR', '30 EUR']);
      expect(textOf(r.disposals[0]!.explanation)).toContain('2 margin fees of €80.00 in total');
    });

    it('in coins: they leave the wallet, sold for what they were worth, and are a cost of the position', () => {
      const eth = [tx('2025-01-01', 'Kraken', 'trade', { out: '1000 EUR', in: '1 ETH' })];
      const r = charged('1 ETH', eth, prices([{ asset: 'ETH', date: '2025-02-10', eur: '1700' }]));
      expect(holdings(r, 'Kraken', 'ETH')).toMatchObject({ lots: 0, ledger: 0 });
      // 2,000 − 50 − 1,700 of the position, 700 of the ether: below the limit of 1,000 €
      expect(r.disposals.map((d) => [d.asset, d.kind, d.gainEur])).toEqual([['ETH', 'fee', '700'], ['BTC', 'sale', '250']]);
      expect(r.years.at(-1)!.privateSales.losses.taxableEur).toBe('0');
    });

    it('in coins that are not there: owed to the exchange, but no position, so this charge and the next stay with the one that is', () => {
      const r = calculate({
        transactions: [open, tx('2025-02-10', 'Kraken', 'margin-fee', { out: '50 EUR', fee: '1 ETH' }), tx('2025-02-11', 'Kraken', 'margin-fee', { out: '20 EUR' }), close],
        prices: prices([{ asset: 'ETH', date: '2025-02-10', eur: '1700' }]),
      });
      expect(r.disposals.map((d) => [d.asset, d.feesEur, d.gainEur])).toEqual([['ETH', '0', '0'], ['BTC', '1770', '230']]);
      const alone = calculate({ transactions: [open, tx('2025-02-10', 'Kraken', 'margin-fee', { out: '1 ETH' }), close], prices: prices([{ asset: 'ETH', date: '2025-02-10', eur: '1700' }]) });
      expect(alone.disposals.map((d) => [d.asset, d.feesEur])).toEqual([['ETH', '0'], ['BTC', '1700']]);
    });

    it('in one coin: a value entered for the row is that of both', () => {
      const eth = [tx('2025-01-01', 'Kraken', 'trade', { out: '3000 EUR', in: '3 ETH' })];
      const both = tx('2025-02-10', 'Kraken', 'margin-fee', { out: '0.3 ETH', fee: '0.1 ETH' });
      const r = calculate({ transactions: [...eth, open, both, close], prices: none, overrides: { transactionValuesEur: { [both.id]: '600' } } });
      expect(r.disposals.map((d) => [d.asset, d.proceedsEur, d.feesEur])).toEqual([['ETH', '450', '0'], ['ETH', '150', '0'], ['BTC', '22000', '600']]);
    });
  });
});

describe('short positions (LabMargin2, LabMargin5)', () => {
  const sale = tx('2024-04-01', 'Kraken', 'margin-trade', { out: '1 ETH', in: '3000 EUR' });
  const fee = tx('2024-04-10', 'Kraken', 'margin-fee', { fee: '5 EUR' });
  const cover = tx('2024-04-20', 'Kraken', 'margin-trade', { out: '2600 EUR', in: '1 ETH' });

  it('bought back: the purchase is the cost of the sale, no coins stay', () => {
    const r = calculate({ transactions: [sale, fee, cover], prices: none });
    expect(r.disposals).toHaveLength(1);
    expect(r.disposals[0]).toMatchObject({ proceedsEur: '3000', costEur: '2600', feesEur: '5', gainEur: '395', taxableGainEur: '395', hasMissingHistory: false });
    expect(r.disposals[0]!.matches[0]).toMatchObject({ short: 'covered', originTxId: cover.id });
    expect(r.neutralEvents.map((n) => n.kind)).toEqual(['margin-fee', 'short-cover']);
    expect(holdings(r, 'Kraken', 'ETH')).toMatchObject({ lots: 0, ledger: 0 });
    expect(r.issues).toEqual([]);
  });

  it('bought back in parts, and more than was sold', () => {
    const r = calculate({
      transactions: [sale, tx('2024-04-12', 'Kraken', 'margin-trade', { out: '1000 EUR', in: '0.4 ETH' }), tx('2024-04-20', 'Kraken', 'margin-trade', { out: '2000 EUR', in: '0.8 ETH' })],
      prices: none,
    });
    expect(r.disposals[0]!.matches.map((m) => [m.amount, m.costEur])).toEqual([['0.4', '1000'], ['0.6', '1500']]);
    expect(r.disposals[0]).toMatchObject({ gainEur: '500' });
    expect(holdings(r, 'Kraken', 'ETH')).toMatchObject({ lots: 0.2, cost: 500 });
  });

  it('still open at the end: 0 € for now, with an issue', () => {
    const r = calculate({ transactions: [sale, fee], prices: none });
    expect(r.disposals[0]).toMatchObject({ gainEur: '0', taxableGainEur: '0', feesEur: '5', costEur: '2995' });
    expect(r.issues).toMatchObject([{ code: 'open-short-sale', asset: 'ETH', amount: '1', impact: { level: 'unknown' } }]);
    expect(textOf(r.issues[0]!.explanation)).toContain('set the type of that purchase to “Margin trade”');
  });

  it('a normal trade without coins is missing history as before', () => {
    const r = calculate({ transactions: [{ ...sale, label: 'trade' }], prices: none });
    expect(r.disposals[0]).toMatchObject({ gainEur: '3000', hasMissingHistory: true });
  });

  it('borrowed stablecoins: the position gets the interest, the USDT their own result', () => {
    const r = calculate({
      transactions: [
        tx('2024-05-01', 'Binance', 'margin-trade', { out: '1000 USDT', in: '0.02 BTC' }),
        tx('2024-05-02', 'Binance', 'margin-fee', { out: '2 USDT' }),
        tx('2024-05-10', 'Binance', 'margin-trade', { out: '0.02 BTC', in: '1200 USDT' }),
      ],
      prices: prices([usdt('2024-05-01', '0.93'), usdt('2024-05-02', '0.93'), usdt('2024-05-10', '0.92'), { asset: 'BTC', date: '2024-05-01', eur: '46500' }, { asset: 'BTC', date: '2024-05-10', eur: '55200' }]),
    });
    const btc = r.disposals.find((d) => d.asset === 'BTC')!;
    expect(btc).toMatchObject({ proceedsEur: '1104', costEur: '930', feesEur: '1.86', gainEur: '172.14' });
    // 1000 USDT sold short at 0.93 and replaced at 0.92; the 2 USDT interest were borrowed, too
    const short = r.disposals.find((d) => d.asset === 'USDT' && d.kind === 'swap')!;
    expect(short.matches[0]).toMatchObject({ short: 'covered', gainEur: '10' });
  });
});

describe('margin positions settled in cash (LabMargin3)', () => {
  const r = calculate({
    transactions: [
      ...funded('Bybit'),
      tx('2024-01-11', 'Bybit', 'trade', { out: '4600 EUR', in: '5000 USDT' }),
      tx('2024-05-01', 'Bybit', 'derivative-profit', { in: '500 USDT' }),
      tx('2024-05-15T12:00:00Z', 'Bybit', 'derivative-loss', { out: '200 USDT' }),
      tx('2024-05-15T12:05:00Z', 'Bybit', 'margin-fee', { out: '5 USDT' }),
    ],
    prices: prices([usdt('2024-05-01', '0.9352'), usdt('2024-05-15T12:00:00Z', '0.92055'), usdt('2024-05-15T12:05:00Z', '0.92055')]),
  });

  it('are capital income, the fee included', () => {
    expect(r.capitalIncome.map((c) => [c.kind, Number(Number(c.netEur).toFixed(2))])).toEqual([
      ['derivative-profit', 467.6],
      ['derivative-loss', -184.11],
      ['derivative-fee', -4.6],
    ]);
  });
});
