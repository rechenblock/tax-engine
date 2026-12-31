import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { traceFunds } from '../../src/funds/trace.js';
import { confirmKey, type EngineResult, type UserOverrides } from '../../src/types.js';
import { funded, prices, textOf, tx } from '../helpers.js';

/*
 * Coins that left a wallet and came back are still the user's: neither sold nor bought, § 23 needs a transfer to someone
 * else (BMF letter of 06.03.2025, Rz. 32, 54). What is linked by itself is an assumption and asked about; what only might
 * belong together is proposed.
 */

const btc = (date: string, eur: string) => ({ asset: 'BTC', date: `${date}T10:00:00Z`, eur });
const book = prices([btc('2024-02-01', '40000'), btc('2024-02-03', '41000'), btc('2024-02-05', '41000'), btc('2024-06-03', '60000'), btc('2024-07-01', '64000')]);
const bought = [...funded('Exchange'), tx('2022-05-01', 'Exchange', 'trade', { out: '30000 EUR', in: '1 BTC' })];
const left = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' });
const deposit = (at: string, amount: string, wallet = 'Exchange') => tx(at, wallet, 'deposit', { in: `${amount} BTC` });
const sale = (at: string, amount: string, eur: string, wallet = 'Exchange') => tx(at, wallet, 'trade', { out: `${amount} BTC`, in: `${eur} EUR` });
const calc = (transactions: Transaction[], overrides: UserOverrides = {}) => calculate({ transactions: [...bought, ...transactions], prices: book, overrides });
const gains = (r: EngineResult) => r.disposals.filter((d) => d.kind !== 'fee').map((d) => [Number(d.taxableGainEur), Number(d.taxFreeGainEur)]);
const issues = (r: EngineResult) => r.issues.map((i) => i.code);
const link = (w: Transaction, d: Transaction) => ({ withdrawalId: w.id, depositId: d.id });

describe('coins back in their wallet within a week', () => {
  const back = deposit('2024-02-03T10:00:00Z', '1');
  const sold = sale('2024-06-01', '1', '60000');

  it('keep their purchase: assumed, asked, and quiet once confirmed', () => {
    const r = calc([left, back, sold]);
    expect([gains(r), issues(r)]).toEqual([[[0, 30000]], ['came-back']]);
    const [asked] = r.issues;
    expect(asked).toMatchObject({ severity: 'warning', txIds: [left.id, back.id], wallet: 'Exchange', asset: 'BTC', amount: '1' });
    expect(asked!.explanation.map((s) => s.kind)).toEqual(['warning', 'assumption', 'advice']);
    const [moved] = r.neutralEvents.filter((n) => n.kind === 'transfer');
    expect(textOf(moved!.explanation)).toContain('Assumed: the same coins came back.');

    const confirmed = calc([left, back, sold], { confirmed: { [confirmKey(left.id, 'came-back')]: true } });
    expect([gains(confirmed), issues(confirmed)]).toEqual([[[0, 30000]], []]);
    expect(textOf(confirmed.neutralEvents.find((n) => n.kind === 'transfer')!.explanation)).toContain('You confirmed: the same coins came back.');
  });

  it('were other coins: the user undoes the pair, and what arrived counts as bought that day, as the question says', () => {
    const r = calc([left, back, sold]);
    // 60,000 less the price of 03.02. instead of a tax-free sale
    expect(gains(r)).toEqual([[0, 30000]]);
    // and each end may be what every movement without a counterpart may be: here what arrived, an income
    expect(r.issues[0]!.impact!.effects).toEqual([
      expect.objectContaining({ year: 2024, pot: 'private-sales', deltaEur: '19000' }),
      expect.objectContaining({ year: 2024, pot: 'other-income', deltaEur: '41000' }),
    ]);
    expect(textOf(r.issues[0]!.impact!.explanation)).toContain('count as bought on 2024-02-03 for €41,000.00');
    expect(gains(calc([left, back, sold], { rejectedTransferLinks: [link(left, back)] }))).toEqual([[19000, 0]]);
  });

  it('are not in the wallet in between: what is sold there meanwhile are other coins', () => {
    const more = tx('2024-02-02T10:00:00Z', 'Exchange', 'trade', { out: '20500 EUR', in: '0.5 BTC' });
    const r = calc([left, more, sale('2024-02-02T12:00:00Z', '0.5', '21000'), back, sold]);
    expect(gains(r)).toEqual([[500, 0], [0, 30000]]);
    // with all of them gone there is nothing to sell
    const nothing = calc([left, sale('2024-02-02T12:00:00Z', '0.5', '21000'), back]);
    expect(issues(nothing)).toContain('missing-history');
    expect(nothing.openLots.filter((l) => l.asset === 'BTC').map((l) => [l.acquiredDate, l.remainingAmount])).toEqual([['2022-05-01', '1']]);
  });
});

describe('coins that might have come back', () => {
  const late = deposit('2024-06-03T10:00:00Z', '0.999');
  const sold = sale('2024-07-01', '0.999', '64000');

  it('are proposed as a link with both questions, and the arrival says what it would change', () => {
    const r = calc([left, late, sold]);
    const [out, inn] = [r.issues.find((i) => i.code === 'unmatched-withdrawal')!, r.issues.find((i) => i.code === 'unmatched-deposit')!];
    expect([out.links, inn.links]).toEqual([[link(left, late)], [link(left, late)]]);
    expect(textOf(inn.explanation)).toContain('These may belong together: 1 BTC left “Exchange” on 2024-02-01; 0.999 BTC arrived in “Exchange” on 2024-06-03.');
    // 64,000 − 0.999 × 60,000 = 4,060 € is taxable now; linked, the coins of 2022 were sold tax-free
    expect(gains(r)).toEqual([[4060, 0]]);
    expect(textOf(inn.impact!.explanation)).toContain('adds €0.00 to the taxable result instead of €4,060.00');
    const linked = calc([left, late, sold], { manualTransferLinks: inn.links! });
    expect([gains(linked), issues(linked)]).toEqual([[[0, 34030]], []]);
  });

  it('are not proposed again once the user said no', () => {
    const r = calc([left, late, sold], { rejectedTransferLinks: [link(left, late)] });
    expect(r.issues.map((i) => [i.code, i.links])).toEqual([['unmatched-withdrawal', undefined], ['unmatched-deposit', undefined]]);
  });

  it('several arrivals of one withdrawal, linked together', () => {
    const [a, b] = [deposit('2024-02-03T10:00:00Z', '0.4', 'Ledger'), deposit('2024-02-05T10:00:00Z', '0.5999', 'Ledger')];
    const r = calc([left, a, b, sale('2024-06-01', '0.9999', '60000', 'Ledger')]);
    const links = [link(left, a), link(left, b)];
    expect(r.issues.filter((i) => i.links).map((i) => i.links)).toEqual([links, links, links]);
    const linked = calc([left, a, b, sale('2024-06-01', '0.9999', '60000', 'Ledger')], { manualTransferLinks: links });
    expect([gains(linked), issues(linked)]).toEqual([[[0, 30003]], []]);
    // 0.0001 BTC paid to the network, once
    expect(linked.disposals.filter((d) => d.kind === 'fee').map((d) => d.amount)).toEqual(['0.0001']);
  });
});

describe('a link by hand whose amounts differ', () => {
  it('less came back: the rest is still outside, no fee and no sale', () => {
    const part = deposit('2024-06-03T10:00:00Z', '0.6');
    const r = calc([left, part], { manualTransferLinks: [link(left, part)] });
    expect([r.disposals, issues(r)]).toEqual([[], ['unmatched-withdrawal']]);
    expect(r.issues[0]).toMatchObject({ amount: '0.4', txIds: [left.id] });
    expect(r.issues[0]!.links).toBeUndefined();
    expect(r.neutralEvents.filter((n) => n.txIds.includes(left.id)).map((n) => [n.kind, n.amount])).toEqual([['transfer', '0.6'], ['unmatched-withdrawal', '0.4']]);
    expect(r.openLots.filter((l) => l.asset === 'BTC').map((l) => [l.acquiredDate, l.remainingAmount, l.remainingCostEur])).toEqual([['2022-05-01', '0.6', '18000']]);
  });

  it('more came back: what is on top counts as bought that day at the market', () => {
    const more = deposit('2024-06-03T10:00:00Z', '1.2');
    const r = calc([left, more], { manualTransferLinks: [link(left, more)] });
    expect(r.openLots.filter((l) => l.asset === 'BTC').map((l) => [l.acquiredDate, l.remainingAmount, l.remainingCostEur])).toEqual([['2022-05-01', '1', '30000'], ['2024-06-03', '0.2', '12000']]);
    expect(r.issues.map((i) => [i.code, i.amount, i.txIds])).toEqual([['unmatched-deposit', '0.2', [more.id]]]);
    expect(textOf(r.issues[0]!.explanation)).toContain('Of the 1.2 BTC that arrived, 0.2 BTC are more than had left');
    // a value stated for the whole deposit counts for its part
    const valued = calc([left, more], { manualTransferLinks: [link(left, more)], transactionValuesEur: { [more.id]: '66000' } });
    expect(valued.openLots.find((l) => l.acquiredDate === '2024-06-03')!.remainingCostEur).toBe('11000');
  });

  it('the source of funds follows both parts to where they came from', () => {
    const more = deposit('2024-06-03T10:00:00Z', '1.2');
    const paid = tx('2024-07-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1.2 BTC' });
    const transactions = [...bought, left, more, paid];
    const overrides = { manualTransferLinks: [link(left, more)] };
    const result = calculate({ transactions, prices: book, overrides });
    const trace = traceFunds({ result, transactions, prices: book }, { kind: 'transaction', txId: paid.id });
    if (trace.status !== 'ok') throw new Error(trace.status);
    const amounts = Object.fromEntries(trace.nodes.map((n) => [n.id, [n.kind, n.amount.amount, n.amount.valueEur]]));
    expect(amounts[`deposit:${more.id}`]).toEqual(['crypto-deposit', '0.2', '12000']);
    expect(amounts[left.id]).toEqual(['transfer', '1', '30000']);
  });
});
