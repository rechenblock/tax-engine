import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';
import { confirmKey } from '../../src/types.js';

/**
 * A coin exchanged for the same coin. BMF 06.03.2025 Rz. 54: a sale is the transfer "auf Dritte", a swap the exchange "in
 * andere Kryptowerte"; a move recorded as a trade is neither.
 */
const buy = tx('2024-02-01', 'X', 'trade', { out: '40000 EUR', in: '1 BTC' });
const sell = (amount = '1 BTC') => tx('2025-03-01', 'X', 'trade', { out: amount, in: '80000 EUR' });
const book = prices([{ asset: 'BTC', date: '2024-06-01', eur: '62000' }]);
const run = (sides: Parameters<typeof tx>[3], more: ReturnType<typeof tx>[] = []) => {
  const swap = tx('2024-06-01', 'X', 'trade', sides);
  return { swap, r: calculate({ transactions: [...funded('X'), buy, swap, ...more], prices: book }) };
};

describe('a coin exchanged for the same coin', () => {
  it('is no sale: bought in February 2024, sold in March 2025 — 40,000 € tax-free, nothing taxable', () => {
    const { r } = run({ out: '1 BTC', in: '1 BTC' }, [sell()]);
    expect(r.years.map((y) => Number(y.privateSales.losses.taxableEur)).filter((x) => x !== 0)).toEqual([]);
    expect(r.disposals.map((x) => [x.taxYear, Number(x.taxFreeGainEur)])).toEqual([[2025, 40000]]);
  });

  it('is asked about, and says why it is no sale', () => {
    const { swap, r } = run({ out: '1 BTC', in: '1 BTC' });
    expect(r.issues.map((i) => [i.code, i.severity, i.txIds, i.impact.level])).toEqual([['same-coin-trade', 'warning', [swap.id], 'unknown']]);
    expect(textOf(r.neutralEvents.find((e) => e.txIds[0] === swap.id)!.explanation)).toContain('A coin exchanged for the same coin is no sale');
  });

  it('confirmed: the question goes, the figures stay', () => {
    const { swap, r } = run({ out: '1 BTC', in: '1 BTC' });
    const c = calculate({ transactions: [...funded('X'), buy, swap], prices: book, overrides: { confirmed: { [confirmKey(swap.id, 'same-coin-trade')]: true } } });
    expect(c.issues).toEqual([]);
    expect(c.years).toEqual(r.years.map((y) => ({ ...y, issueIds: [] })));
    expect(textOf(c.neutralEvents.find((e) => e.txIds[0] === swap.id)!.explanation)).toContain('You confirmed: the coins were only moved.');
  });

  it('less comes back: the difference is the fee, 0.01 BTC sold for 620 € (cost 400 €)', () => {
    const { r } = run({ out: '1 BTC', in: '0.99 BTC' });
    expect(r.disposals.map((x) => [x.kind, Number(x.amount), Number(x.gainEur)])).toEqual([['fee', 0.01, 220]]);
    expect(holdings(r, 'X', 'BTC')).toMatchObject({ lots: 0.99, ledger: 0.99, cost: 39600 });
  });

  it('more comes back: the rest is a deposit of unknown origin at market value, the old coins keep their date', () => {
    const { r } = run({ out: '1 BTC', in: '1.01 BTC' });
    expect(r.disposals).toEqual([]);
    expect(r.openLots.filter((l) => l.asset === 'BTC').map((l) => [l.origin, l.acquiredDate, Number(l.remainingCostEur)])).toEqual([['purchase', '2024-02-01', 40000], ['deposit-unknown', '2024-06-01', 620]]);
  });

  it('an own fee of the row still counts', () => {
    const { r } = run({ out: '1 BTC', in: '1 BTC', fee: '0.001 BTC' });
    expect(holdings(r, 'X', 'BTC')).toMatchObject({ lots: 0.999, ledger: 0.999 });
  });

  /** Two rows the matching would pair as a transfer by itself; the user said they are none, and linked them as a trade. */
  const linked = (amount: string) => {
    const [out, inn] = [tx('2024-06-01', 'X', 'withdrawal', { out: `${amount} BTC` }), tx('2024-06-01', 'Y', 'deposit', { in: `${amount} BTC` })];
    const overrides = { manualTradeLinks: [{ outgoingId: out.id, incomingId: inn.id }], rejectedTransferLinks: [{ withdrawalId: out.id, depositId: inn.id }] };
    return calculate({ transactions: [...funded('X'), buy, out, inn], prices: book, overrides });
  };

  it('linked by hand from two wallets: the coins move with their date', () => {
    const r = linked('1');
    expect(r.disposals).toEqual([]);
    expect(r.issues.map((i) => i.code)).toEqual(['same-coin-trade']);
    expect(r.openLots.filter((l) => l.asset === 'BTC').map((l) => [l.wallet, l.acquiredDate, Number(l.remainingCostEur)])).toEqual([['Y', '2024-02-01', 40000]]);
  });

  it('linked, with less held than moved: the missing part is asked about as in a transfer', () => {
    expect(linked('1.5').issues.map((i) => [i.code, i.amount])).toEqual([['missing-history', '0.5'], ['same-coin-trade', '1.5']]);
  });
});
