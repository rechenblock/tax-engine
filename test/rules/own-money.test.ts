import { describe, expect, it } from 'vitest';
import { calculate, confirmKey, traceFunds, type EngineResult, type UserOverrides } from '../../src/index.js';
import { MANUAL_ENTRY, type Transaction } from '../../src/model/index.js';
import { prices, textOf, tx } from '../helpers.js';

/*
 * Foreign money somebody paid with out of their pocket or from a bank account that is not in the data: a purchase from a person, abroad.
 * Money of that kind is an asset of § 23 EStG (H 23 EStH, "Fremdwährungsbeträge"), so what it had cost would count. The person says whose
 * money it was; what it had cost stays an assumption, and is named as one.
 */

const byHand = (t: Transaction): Transaction => ({ ...t, source: { ...t.source, importer: MANUAL_ENTRY } });
/** 20,000 RUB of 0.0135 € paid in cash for 1,000 XRP that arrive at an exchange. */
const arrived = tx('2019-03-10', 'Exchange', 'deposit', { in: '1000 XRP' });
const paid = byHand(tx('2019-03-10', 'Cash', 'non-taxable-out', { out: '20000 RUB' }));
const book = prices([{ asset: 'RUB', date: '2019-03-10', eur: '0.0135' }, { asset: 'XRP', date: '2019-03-10', eur: '0.28' }, { asset: 'XRP', date: '2019-06-10', eur: '0.35' }]);
const link: UserOverrides = { manualTradeLinks: [{ outgoingId: paid.id, incomingId: arrived.id }] };
const said = (t: Transaction): UserOverrides => ({ confirmed: { [confirmKey(t.id, 'own-money')]: true } });
const codes = (r: EngineResult) => r.issues.map((i) => `${i.code} ${i.asset}`);

describe('foreign money from outside the accounts in the data', () => {
  it('is asked about until the user says that it was theirs; no figure changes with the answer', () => {
    const asked = calculate({ transactions: [arrived, paid], prices: book, overrides: link });
    const answered = calculate({ transactions: [arrived, paid], prices: book, overrides: { ...link, ...said(paid) } });
    expect([codes(asked), codes(answered)]).toEqual([['missing-history RUB'], []]);
    const figures = (r: EngineResult) => r.disposals.map((d) => [d.asset, d.proceedsEur, d.gainEur, d.taxableGainEur]);
    expect(figures(answered)).toEqual([['RUB', '270', '0', '0']]);
    expect(figures(answered)).toEqual(figures(asked));
    const sales = (r: EngineResult) => r.years.map(({ year, privateSales: p }) => [year, p.netEur, p.foreignMoney?.netEur]);
    expect(sales(answered)).toEqual(sales(asked));
    // the coins cost what the roubles were worth that day
    expect(answered.openLots.map((l) => [l.asset, l.remainingCostEur, l.origin])).toEqual([['XRP', '270', 'purchase']]);
  });

  it('the calculation names the statement and what stays assumed', () => {
    const [sale] = calculate({ transactions: [arrived, paid], prices: book, overrides: { ...link, ...said(paid) } }).disposals;
    expect(sale!.matches.map((m) => m.origin)).toEqual(['own-money']);
    expect(sale!.explanation.find((s) => s.message.key === 'disposal.ownMoney')?.kind).toBe('assumption');
    expect(textOf(sale!.explanation)).toContain('You stated: this money was your own, from outside the accounts in the data.');
  });

  it('without a rate the coins cost what they were worth, or what the user says was paid', () => {
    const [xrp, rub] = [tx('2024-03-10', 'Exchange', 'deposit', { in: '1000 XRP' }), byHand(tx('2024-03-10', 'Cash', 'non-taxable-out', { out: '60000 RUB' }))];
    const overrides: UserOverrides = { manualTradeLinks: [{ outgoingId: rub.id, incomingId: xrp.id }], ...said(rub) };
    const run = (o: UserOverrides) => calculate({ transactions: [xrp, rub], prices: prices([{ asset: 'XRP', date: '2024-03-10', eur: '0.56' }]), overrides: o });
    expect([codes(run(overrides)), run(overrides).openLots[0]!.remainingCostEur]).toEqual([[], '560']);
    const valued = run({ ...overrides, transactionValuesEur: { [rub.id]: '610' } });
    expect([codes(valued), valued.openLots[0]!.remainingCostEur, valued.disposals[0]!.gainEur]).toEqual([[], '610', '0']);
  });

  it('in an account with money of its own only what was lacking came from outside', () => {
    const rows = [tx('2019-03-08', 'X', 'non-taxable-in', { in: '5000 RUB' }), tx('2019-03-10', 'X', 'trade', { out: '20000 RUB', in: '1000 XRP' }), tx('2019-03-12', 'X', 'trade', { out: '100 RUB', in: '5 XRP' })];
    const book = prices([{ asset: 'RUB', date: '2019-03-08', eur: '0.0135' }, { asset: 'RUB', date: '2019-03-10', eur: '0.0135' }, { asset: 'RUB', date: '2019-03-12', eur: '0.0135' }]);
    expect(codes(calculate({ transactions: rows, prices: book }))).toEqual(['missing-history RUB', 'negative-fiat-balance RUB', 'missing-history RUB']);
    const r = calculate({ transactions: rows, prices: book, overrides: said(rows[1]!) });
    expect(r.disposals[0]!.matches.map((m) => [m.origin, m.amount])).toEqual([['non-taxable-in', '5000'], ['own-money', '15000']]);
    // the next purchase lacks money again, and nobody said anything about that
    expect(codes(r)).toEqual(['missing-history RUB', 'negative-fiat-balance RUB']);
    expect(codes(calculate({ transactions: rows, prices: book, overrides: { confirmed: { ...said(rows[1]!).confirmed, ...said(rows[2]!).confirmed } } }))).toEqual([]);
  });

  it('money that leaves without a purchase is asked about no more either', () => {
    const sent = tx('2019-03-10', 'X', 'non-taxable-out', { out: '20000 RUB' });
    expect(codes(calculate({ transactions: [sent], prices: book }))).toEqual(['negative-fiat-balance RUB']);
    expect(codes(calculate({ transactions: [sent], prices: book, overrides: said(sent) }))).toEqual([]);
    const moved = [tx('2019-03-10', 'X', 'withdrawal', { out: '20000 RUB' }), tx('2019-03-10', 'Y', 'deposit', { in: '20000 RUB' })];
    const linked: UserOverrides = { manualTransferLinks: [{ withdrawalId: moved[0]!.id, depositId: moved[1]!.id }] };
    expect(codes(calculate({ transactions: moved, prices: book, overrides: linked }))).toEqual(['missing-history RUB', 'negative-fiat-balance RUB']);
    expect(codes(calculate({ transactions: moved, prices: book, overrides: { ...linked, ...said(moved[0]!) } }))).toEqual([]);
  });

  it('is no answer for coins: what they had cost stays 0 € and asked', () => {
    const sale = tx('2019-06-10', 'Exchange', 'trade', { out: '1000 XRP', in: '350 EUR' });
    const r = calculate({ transactions: [sale], prices: book, overrides: said(sale) });
    expect([codes(r), r.disposals[0]!.gainEur, r.disposals[0]!.matches[0]!.origin]).toEqual([['missing-history XRP'], '350', 'missing-history']);
  });

  it('the source of the funds is money from outside, not something missing', () => {
    const sale = tx('2019-06-10', 'Exchange', 'trade', { out: '1000 XRP', in: '350 EUR' });
    const payout = tx('2019-06-11', 'Exchange', 'non-taxable-out', { out: '350 EUR' });
    const transactions = [arrived, paid, sale, payout];
    const trace = (overrides: UserOverrides) => {
      const t = traceFunds({ result: calculate({ transactions, prices: book, overrides }), transactions, prices: book, overrides }, { kind: 'transaction', txId: payout.id });
      if (t.status !== 'ok') throw new Error(t.status);
      return t;
    };
    expect(trace(link).nodes.filter((n) => n.role === 'origin').map((n) => n.kind)).toEqual(['missing']);
    const t = trace({ ...link, ...said(paid) });
    expect(t.nodes.filter((n) => n.role === 'origin')).toMatchObject([{ kind: 'bank-deposit', detail: 'own-money', amount: { asset: 'RUB', amount: '20000', valueEur: '270' } }]);
    expect(textOf(t.explanation)).toContain('with money from outside the accounts in the data (cash or a bank account), by the owner’s own statement.');
  });
});
