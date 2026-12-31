import { describe, expect, it } from 'vitest';
import { Decimal, type Transaction } from '../model/index.js';
import { calculate } from '../engine.js';
import { LANGUAGES, createFormatter, renderExplanation } from '../explain/render.js';
import { prices as priceBook, ts, tx } from '../../test/helpers.js';
import type { EngineSettings, PriceBook, UserOverrides } from '../types.js';
import { fundsPriceRequests, traceFunds } from './trace.js';
import type { FundsTarget, FundsTrace } from './types.js';

const fmt = createFormatter('de-DE');

function trace(transactions: Transaction[], target: FundsTarget, opts: { prices?: PriceBook; settings?: Partial<EngineSettings>; overrides?: UserOverrides } = {}) {
  const prices = opts.prices ?? priceBook([]);
  const result = calculate({ transactions, prices, settings: opts.settings, overrides: opts.overrides });
  return traceFunds({ result, transactions, prices, overrides: opts.overrides }, target);
}

function ok(r: ReturnType<typeof traceFunds>): FundsTrace {
  if (r.status !== 'ok') throw new Error(`expected ok, got ${r.status}`);
  return r;
}

const node = (t: FundsTrace, id: string) => t.nodes.find((n) => n.id === id)!;
const origins = (t: FundsTrace) => Object.fromEntries(t.origins.map((o) => [o.kind, o.valueEur]));

/** Value of the outflow = origins + every change on the way (trades and the target). */
function expectBalanced(t: FundsTrace) {
  const changes = t.nodes.reduce((acc, n) => acc.plus(n.changeEur ?? 0), new Decimal(0));
  expect(new Decimal(t.originsEur).plus(changes).toFixed(10)).toBe(new Decimal(t.valueEur!).toFixed(10));
}

describe('traceFunds', () => {
  it('a sale of a hundred-millionth more than was bought: all of it comes from the purchase', () => {
    const deposit = tx('2025-01-10', 'Ex', 'non-taxable-in', { in: '100 EUR' });
    const buy = tx('2025-01-15', 'Ex', 'trade', { out: '100 EUR', in: '1000 DOGE' });
    const sell = tx('2025-03-01', 'Ex', 'trade', { out: '1000.00000001 DOGE', in: '300 EUR' });
    const payout = tx('2025-03-05', 'Ex', 'non-taxable-out', { out: '300 EUR' });
    const t = ok(trace([deposit, buy, sell, payout], { kind: 'transaction', txId: payout.id }));
    expect(origins(t)).toEqual({ 'bank-deposit': '100' });
    expect(t.changeEur).toBe('200');
    expectBalanced(t);
  });

  it('follows a euro payout back through a sale and a purchase to the bank deposit', () => {
    const deposit = tx('2025-01-10', 'Ex', 'non-taxable-in', { in: '9000 EUR' });
    const buy = tx('2025-01-15', 'Ex', 'trade', { out: '9000 EUR', in: '0.1 BTC' });
    const sell = tx('2025-03-01', 'Ex', 'trade', { out: '0.1 BTC', in: '12000 EUR' });
    const payout = tx('2025-03-05', 'Ex', 'non-taxable-out', { out: '12000 EUR' });
    const t = ok(trace([deposit, buy, sell, payout], { kind: 'transaction', txId: payout.id }));
    expect(t.valueEur).toBe('12000');
    expect(t.valueSource).toBe('eur');
    // the payout's 12,000 € are the sale's; the sale's BTC were bought with 9,000 € of the deposit
    expect(node(t, sell.id)).toMatchObject({ role: 'step', kind: 'trade', level: 2, changeEur: '3000' });
    expect(node(t, buy.id)).toMatchObject({ role: 'step', kind: 'trade', level: 3, changeEur: '0' });
    expect(node(t, deposit.id)).toMatchObject({ role: 'origin', kind: 'bank-deposit', level: 4, amount: { asset: 'EUR', amount: '9000', valueEur: '9000' } });
    expect(origins(t)).toEqual({ 'bank-deposit': '9000' });
    expect(t.changeEur).toBe('3000');
    expect(t.edges).toHaveLength(3);
    expectBalanced(t);
  });

  it('traces a marketplace purchase paid by bank transfer to the bank, not to a missing deposit', () => {
    const buy = { ...tx('2025-01-15', 'Bitcoin.de', 'trade', { out: '4000 EUR', in: '0.1 BTC' }), paidOutside: true as const };
    const payout = tx('2025-03-01', 'Bitcoin.de', 'withdrawal', { out: '0.1 BTC' });
    const p = priceBook([{ asset: 'BTC', date: '2025-03-01', eur: '50000' }]);
    const t = ok(trace([buy, payout], { kind: 'transaction', txId: payout.id }, { prices: p }));
    expect(origins(t)).toEqual({ 'bank-deposit': '4000' });
    expect(t.nodes.find((n) => n.kind === 'bank-deposit')).toMatchObject({ role: 'origin', detail: 'paid-outside', amount: { asset: 'EUR', amount: '4000', valueEur: '4000' } });
    expect(t.explanation.some((s) => s.message.key === 'funds.paidOutside')).toBe(true);
    expectBalanced(t);
  });

  it('matches a partly followed result with the first part of what was given (FIFO inside a transaction)', () => {
    // 40 SOL sold: 36 from a swap, 0.5 staking, 3.5 from an unknown deposit; 4,000 of the 4,200 € paid out
    const p = priceBook([
      { asset: 'BTC', date: '2025-03-05', eur: '80000' },
      { asset: 'SOL', date: '2025-03-05', eur: '130' },
      { asset: 'SOL', date: '2025-03-20', eur: '120' },
      { asset: 'SOL', date: '2025-04-01', eur: '110' },
    ]);
    const txs = [
      tx('2025-01-10', 'Ex', 'non-taxable-in', { in: '4800 EUR' }),
      tx('2025-01-15', 'Ex', 'trade', { out: '4800 EUR', in: '0.06 BTC' }),
      tx('2025-03-05', 'Ex', 'trade', { out: '0.06 BTC', in: '36 SOL' }),
      tx('2025-03-20', 'Ex', 'staking', { in: '0.5 SOL' }),
      tx('2025-04-01', 'Ex', 'deposit', { in: '10 SOL' }),
      tx('2025-04-10', 'Ex', 'trade', { out: '40 SOL', in: '4200 EUR' }),
      tx('2025-05-02', 'Ex', 'non-taxable-out', { out: '4000 EUR' }),
    ];
    const t = ok(trace(txs, { kind: 'transaction', txId: txs[6]!.id }, { prices: p }));
    const sale = node(t, txs[5]!.id);
    // 4,000 / 4,200 of the 40 SOL = 38.095… SOL: all 36 of the swap, all 0.5 staking, 1.595… of the deposit
    expect(new Decimal(sale.given[0]!.amount).toFixed(9)).toBe('38.095238095');
    expect(node(t, txs[2]!.id).amount.amount).toBe('36');
    expect(node(t, txs[3]!.id)).toMatchObject({ kind: 'income', detail: 'staking', amount: { amount: '0.5', valueEur: '60' } });
    expect(new Decimal(node(t, txs[4]!.id).amount.amount).toFixed(9)).toBe('1.595238095');
    expect(node(t, txs[4]!.id).kind).toBe('crypto-deposit');
    expect(origins(t)['bank-deposit']).toBe('4800');
    expectBalanced(t);
    expect(t.explanation.some((s) => s.message.key === 'funds.cryptoDeposit')).toBe(true);
  });

  it('nets a fee paid from the proceeds: the sale brings in one piece of the net amount', () => {
    const txs = [
      tx('2025-01-10', 'Ex', 'non-taxable-in', { in: '1000 EUR' }),
      tx('2025-01-15', 'Ex', 'trade', { out: '1000 EUR', in: '10 SOL' }),
      tx('2025-02-01', 'Ex', 'trade', { out: '10 SOL', in: '1010 EUR', fee: '10 EUR' }),
      tx('2025-02-02', 'Ex', 'non-taxable-out', { out: '500 EUR' }),
    ];
    const t = ok(trace(txs, { kind: 'transaction', txId: txs[3]!.id }));
    // 500 of the net 1,000 € → the first 5 SOL → 500 € of the deposit
    expect(node(t, txs[2]!.id).given).toEqual([{ asset: 'SOL', amount: '5', valueEur: '500' }]);
    expect(origins(t)).toEqual({ 'bank-deposit': '500' });
  });

  it('includes trading fees in what a purchase cost', () => {
    const txs = [
      tx('2025-01-10', 'Ex', 'non-taxable-in', { in: '1000 EUR' }),
      tx('2025-01-15', 'Ex', 'trade', { out: '990 EUR', in: '1 ETH', fee: '10 EUR' }),
      tx('2025-02-01', 'Ex', 'withdrawal', { out: '1 ETH' }),
    ];
    const t = ok(trace(txs, { kind: 'transaction', txId: txs[2]!.id }, { prices: priceBook([{ asset: 'ETH', date: '2025-02-01', eur: '1200' }]) }));
    expect(t).toMatchObject({ valueEur: '1200', valueSource: 'market', originsEur: '1000', changeEur: '200' });
    expect(node(t, 'target').changeEur).toBe('200');
    expectBalanced(t);
  });

  it('one blockchain transaction to two own wallets: the withdrawal is traced as a whole, each part on its own', () => {
    const hash = 'cd'.repeat(32);
    const deposit = tx('2025-01-10', 'Bank Ex', 'non-taxable-in', { in: '10000 EUR' });
    const buy = tx('2025-01-15', 'Bank Ex', 'trade', { out: '10000 EUR', in: '0.1 BTC' });
    const sent = { ...tx('2025-02-10T10:00:00Z', 'Bank Ex', 'withdrawal', { out: '0.1 BTC' }), externalId: hash };
    const cold = { ...tx('2025-02-10T10:10:00Z', 'Cold', 'deposit', { in: '0.06 BTC' }), externalId: hash };
    const other = { ...tx('2025-02-10T10:10:00Z', 'Other', 'deposit', { in: '0.0399 BTC' }), externalId: hash };
    const later = tx('2025-03-01T10:00:00Z', 'Other', 'withdrawal', { out: '0.0399 BTC' });
    const txs = [deposit, buy, sent, cold, other, later];
    const whole = ok(trace(txs, { kind: 'transaction', txId: sent.id }));
    expect(whole).toMatchObject({ wallet: 'Bank Ex', amount: '0.0999', valueSource: 'cost', valueEur: '9990' });
    expect(whole.toWallet).toBeUndefined();
    // the coins of one part, sent on later: back through the split to the bank
    const part = ok(trace(txs, { kind: 'transaction', txId: later.id }));
    expect(part).toMatchObject({ wallet: 'Other', amount: '0.0399', valueEur: '3990' });
    expect(origins(part)).toEqual({ 'bank-deposit': '3990' });
    expectBalanced(part);
  });

  it('one deposit out of several withdrawals: each of them is followed', () => {
    const buyA = tx('2025-01-10', 'A', 'trade', { out: '1000 EUR', in: '1 ETH' });
    const buyB = tx('2025-01-10', 'B', 'trade', { out: '5000 EUR', in: '2.5 ETH' });
    const a = tx('2025-02-02', 'A', 'withdrawal', { out: '1 ETH' });
    const b = tx('2025-02-03', 'B', 'withdrawal', { out: '2 ETH' });
    const c = tx('2025-02-04', 'C', 'deposit', { in: '3 ETH' });
    const overrides = { manualTransferLinks: [b, a].map((w) => ({ withdrawalId: w.id, depositId: c.id })) };
    const opts = { overrides, prices: priceBook([{ asset: 'ETH', date: '2025-02-02', eur: '3000' }, { asset: 'ETH', date: '2025-02-03', eur: '3000' }]) };
    const t = ok(trace([buyA, buyB, a, b, c], { kind: 'transaction', txId: c.id }, opts));
    // 1,000 € and 2 of 2.5 ETH for 5,000 €
    expect(t).toMatchObject({ amount: '3', valueEur: '9000', toWallet: 'C', timestamp: b.timestamp, originsEur: '5000', changeEur: '4000' });
    expect(node(t, buyA.id).amount).toMatchObject({ amount: '1', valueEur: '1000' });
    expect(node(t, buyB.id).amount).toMatchObject({ amount: '2', valueEur: '4000' });
    expectBalanced(t);
    // one of the withdrawals is its own part only
    expect(ok(trace([buyA, buyB, a, b, c], { kind: 'transaction', txId: a.id }, opts))).toMatchObject({ amount: '1', valueEur: '3000', originsEur: '1000' });
  });

  it('goes by the corrected time of a transaction, as the calculation does', () => {
    const buy = tx('2025-01-10', 'Ex', 'trade', { out: '1000 EUR', in: '1 BTC' });
    const sent = tx('2025-02-03', 'Ex', 'withdrawal', { out: '1 BTC' });
    const opts = { overrides: { timestamps: { [sent.id]: ts('2025-03-03') } }, prices: priceBook([{ asset: 'BTC', date: '2025-02-03', eur: '3000' }, { asset: 'BTC', date: '2025-03-03', eur: '4000' }]) };
    expect(ok(trace([buy, sent], { kind: 'transaction', txId: sent.id }, opts))).toMatchObject({ date: '2025-03-03', valueEur: '4000', period: { from: '2025-01-10', to: '2025-03-03' } });
    // a payout planned between the recorded and the corrected moment would come before it
    expect(trace([buy, sent], { kind: 'planned', wallet: 'Ex', asset: 'EUR', amount: '1', timestamp: ts('2025-02-10') }, opts).status).toBe('before-last-transaction');
  });

  it('follows coins through moves between own wallets, network fee left out', () => {
    const deposit = tx('2025-01-10', 'Bank Ex', 'non-taxable-in', { in: '10000 EUR' });
    const buy = tx('2025-01-15', 'Bank Ex', 'trade', { out: '9000 EUR', in: '0.1 BTC' });
    const w1 = tx('2025-02-10T10:00:00Z', 'Bank Ex', 'withdrawal', { out: '0.0998 BTC', fee: '0.0002 BTC' });
    const d1 = tx('2025-02-10T10:10:00Z', 'Cold', 'deposit', { in: '0.0998 BTC' });
    const w2 = tx('2025-03-01T10:00:00Z', 'Cold', 'withdrawal', { out: '0.06 BTC' });
    const d2 = tx('2025-03-01T10:10:00Z', 'Other Ex', 'deposit', { in: '0.06 BTC' });
    const txs = [deposit, buy, w1, d1, w2, d2];

    // the second move as the target: 0.06 BTC of the 0.1 BTC bought → 60 % of 9,000 €
    const t = ok(trace(txs, { kind: 'transaction', txId: w2.id }));
    expect(t).toMatchObject({ wallet: 'Cold', toWallet: 'Other Ex', amount: '0.06', valueSource: 'cost', valueEur: '5400' });
    expect(node(t, w1.id)).toMatchObject({ kind: 'transfer', txIds: [w1.id, d1.id], wallet: 'Bank Ex', toWallet: 'Cold', level: 2 });
    expect(origins(t)).toEqual({ 'bank-deposit': '5400' });
    expect(t.explanation.map((s) => s.message.key)).toContain('funds.valueAtCost');
    // the deposit side gives the same trace
    expect(ok(trace(txs, { kind: 'transaction', txId: d2.id })).originsEur).toBe('5400');
    expect(t.wallets).toEqual([
      { wallet: 'Bank Ex', transactions: 3 },
      { wallet: 'Cold', transactions: 2 },
      { wallet: 'Other Ex', transactions: 1 },
    ]);
  });

  it('marks euros spent beyond the deposits and coins sent beyond the holdings as missing history', () => {
    const txs = [
      tx('2025-01-12', 'Ex', 'non-taxable-in', { in: '590 EUR' }),
      tx('2025-02-15', 'Ex', 'trade', { out: '2500 EUR', in: '1 ETH' }),
      tx('2025-06-02', 'Ex', 'withdrawal', { out: '1.5 ETH' }),
    ];
    const t = ok(trace(txs, { kind: 'transaction', txId: txs[2]!.id }, { prices: priceBook([{ asset: 'ETH', date: '2025-06-02', eur: '2000' }]) }));
    const missing = t.nodes.filter((n) => n.kind === 'missing');
    // 0.5 ETH never arrived (valued at the market price when sent); 1,910 € of the purchase never deposited
    expect(missing.map((n) => `${n.amount.amount} ${n.amount.asset} ${n.amount.valueEur}`).sort()).toEqual(['0.5 ETH 1000', '1910 EUR 1910']);
    expect(origins(t)).toEqual({ missing: '2910', 'bank-deposit': '590' });
    expect(t.explanation.filter((s) => s.message.key === 'funds.missing')).toHaveLength(2);
    // what to do about it is its own step, which documents leave out
    expect(t.explanation.filter((s) => s.kind === 'advice' && s.message.key === 'advice.fundsMissing')).toHaveLength(2);
    expect(t.issueIds.length).toBeGreaterThan(0);
  });

  it('traces a planned payout from what is left after the last transaction', () => {
    const txs = [
      tx('2025-01-10', 'Ex', 'non-taxable-in', { in: '3000 EUR' }),
      tx('2025-01-15', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' }),
      tx('2025-02-15', 'Ex', 'staking', { in: '0.1 ETH' }),
    ];
    const p = priceBook([{ asset: 'ETH', date: '2025-02-15', eur: '1500' }]);
    const eth = ok(trace(txs, { kind: 'planned', wallet: 'Ex', asset: 'ETH', amount: '1.05', timestamp: ts('2025-07-01'), priceEur: '2000' }, { prices: p }));
    expect(eth).toMatchObject({ valueEur: '2100', valueSource: 'entered', originsEur: '1075' }); // 1,000 € + 0.05 ETH × 1,500 €
    expect(eth.explanation[0]!.message.key).toBe('funds.planned');
    const quoted = ok(trace(txs, { kind: 'planned', wallet: 'Ex', asset: 'ETH', amount: '1', timestamp: ts('2025-07-01'), priceEur: '2000', priceSource: { provider: 'bitstamp', pair: 'ETH/EUR', method: 'hourly-close', at: '2025-07-01T10:00Z' } }));
    expect(quoted).toMatchObject({ valueSource: 'market', price: { eur: '2000', source: { provider: 'bitstamp' } } });
    const eur = ok(trace(txs, { kind: 'planned', wallet: 'Ex', asset: 'EUR', amount: '2500', timestamp: ts('2025-07-01') }));
    expect(origins(eur)).toEqual({ 'bank-deposit': '2000', missing: '500' });
    expect(trace(txs, { kind: 'planned', wallet: 'Ex', asset: 'ETH', amount: '0', timestamp: ts('2025-07-01') }).status).toBe('invalid-amount');
    expect(trace(txs, { kind: 'planned', wallet: 'Ex', asset: 'ETH', amount: '1', timestamp: ts('2025-02-01') }).status).toBe('before-last-transaction');
  });

  it('follows a trade linked across wallets (euros paid at a broker, coins delivered to a wallet)', () => {
    const txs = [
      tx('2025-01-10', 'Broker', 'non-taxable-in', { in: '3000 EUR' }),
      tx('2025-05-01T10:00:00Z', 'Broker', 'withdrawal', { out: '3000 EUR' }),
      tx('2025-05-01T10:00:00Z', 'Ledger', 'deposit', { in: '0.05 BTC' }),
      tx('2025-06-01', 'Ledger', 'withdrawal', { out: '0.05 BTC' }),
    ];
    const overrides: UserOverrides = { manualTradeLinks: [{ outgoingId: txs[1]!.id, incomingId: txs[2]!.id }] };
    const t = ok(trace(txs, { kind: 'transaction', txId: txs[3]!.id }, { overrides }));
    expect(node(t, txs[1]!.id)).toMatchObject({ kind: 'trade', txIds: [txs[1]!.id, txs[2]!.id], wallet: 'Broker', toWallet: 'Ledger' });
    expect(origins(t)).toEqual({ 'bank-deposit': '3000' });
  });

  it('refuses what cannot be traced', () => {
    const w = tx('2025-02-10T10:00:00Z', 'A', 'withdrawal', { out: '1 BTC' });
    const d = tx('2025-02-10T10:10:00Z', 'B', 'deposit', { in: '1 BTC' });
    const txs = [tx('2025-01-10', 'A', 'trade', { out: '100 EUR', in: '1 BTC' }), w, d];
    expect(trace(txs, { kind: 'transaction', txId: 'nope' }).status).toBe('unknown-transaction');
    expect(trace(txs, { kind: 'transaction', txId: txs[0]!.id }).status).toBe('ok'); // a trade gives something away too
    expect(trace([...txs, tx('2025-03-01', 'B', 'staking', { in: '1 ETH' })], { kind: 'transaction', txId: `t${Number(d.id.slice(1)) + 2}` }).status).toBe('no-outflow');
    expect(trace(txs, { kind: 'transaction', txId: w.id }, { settings: { costBasisScope: 'universal' } }).status).toBe('pooled-transfer');
  });

  it('counts coins received free of charge at their market value that day, through every move (tax cost stays 0 €)', () => {
    // a gift of 0.5 BTC (worth 20,000 € that day), moved to an exchange (21,000 € by then) and sold for 25,000 €
    const gift = tx('2025-02-01', 'Grandma Cold', 'gift-in', { in: '0.5 BTC' });
    const w = tx('2025-02-10T10:00:00Z', 'Grandma Cold', 'withdrawal', { out: '0.5 BTC' });
    const d = tx('2025-02-10T10:10:00Z', 'Ex', 'deposit', { in: '0.5 BTC' });
    const sell = tx('2025-03-01', 'Ex', 'trade', { out: '0.5 BTC', in: '25000 EUR' });
    const payout = tx('2025-03-05', 'Ex', 'non-taxable-out', { out: '25000 EUR' });
    const txs = [gift, w, d, sell, payout];
    const p = priceBook([
      { asset: 'BTC', date: '2025-02-01', eur: '40000' },
      { asset: 'BTC', date: '2025-02-10T10:00:00Z', eur: '42000' },
      { asset: 'BTC', date: '2025-03-01', eur: '50000' },
    ]);
    const result = calculate({ transactions: txs, prices: p });
    expect(result.lotHistory.find((l) => l.originTxId === gift.id)!.costEur).toBe('0');
    expect(fundsPriceRequests({ result, transactions: txs }, { kind: 'transaction', txId: payout.id })).toContainEqual({ asset: 'BTC', timestamp: ts('2025-02-01') });
    const t = ok(traceFunds({ result, transactions: txs, prices: p }, { kind: 'transaction', txId: payout.id }));
    expect(origins(t)).toEqual({ gift: '20000' });
    // the move carries the value of the day of the gift, not the price on the day of the move
    expect(node(t, w.id).amount.valueEur).toBe('20000');
    expect(node(t, sell.id).changeEur).toBe('5000');
    expect(t.changeEur).toBe('5000');
    expect(t.complete).toBe(true);
    expectBalanced(t);
    const free = t.explanation.find((s) => s.message.key === 'funds.free')!;
    expect(free.message.params).toMatchObject({ kind: 'gift', value: '20000' });
    expect(renderExplanation([free], fmt, 'de')[0]).toContain('unentgeltlich');
  });

  it('foreign money given is a gift as coins are: its value that day, whatever the giver had paid', () => {
    const gift = tx('2025-02-01', 'Bank', 'gift-in', { in: '20000 USD' });
    const change = tx('2025-03-01', 'Bank', 'trade', { out: '20000 USD', in: '19000 EUR' });
    const txs = [gift, change, tx('2025-03-05', 'Bank', 'non-taxable-out', { out: '19000 EUR' })];
    const p = priceBook([{ asset: 'USD', date: '2025-02-01', eur: '0.9' }]);
    const overrides = { giftOrigins: { [gift.id]: [{ amount: '20000', acquiredDate: '2022-01-01', costEur: '16000' }] } };
    for (const o of [{}, overrides]) {
      const t = ok(traceFunds({ result: calculate({ transactions: txs, prices: p, overrides: o }), transactions: txs, prices: p, overrides: o }, { kind: 'transaction', txId: txs[2]!.id }));
      expect([origins(t), t.changeEur]).toEqual([{ gift: '18000' }, '1000']);
    }
  });

  it('coins without a price on the day they came: their value is unknown, and so is what was gained on the way', () => {
    const drop = tx('2025-02-01', 'Ex', 'airdrop', { in: '1000 NEWTOKEN' });
    const reward = tx('2025-02-02', 'Ex', 'staking', { in: '1000 NEWTOKEN' });
    const sell = tx('2025-03-01', 'Ex', 'trade', { out: '2000 NEWTOKEN', in: '600 EUR' });
    const bank = tx('2025-03-02', 'Ex', 'non-taxable-in', { in: '400 EUR' });
    const payout = tx('2025-03-05', 'Ex', 'non-taxable-out', { out: '1000 EUR' });
    const t = ok(trace([drop, reward, sell, bank, payout], { kind: 'transaction', txId: payout.id }, { prices: priceBook([{ asset: 'NEWTOKEN', date: '2025-03-01', eur: '0.3' }]) }));
    expect(t.origins.map((o) => [o.kind, o.valueEur, o.unpriced ?? false, o.share])).toEqual([['bank-deposit', '400', false, null], ['income', '0', true, null], ['airdrop', '0', true, null]]);
    expect(t.changeEur).toBeNull();
    expect(t.complete).toBe(false);
    expect(node(t, drop.id).amount.valueEur).toBeNull();
    expect(t.explanation.find((s) => s.message.key === 'funds.free')!.message.params).toMatchObject({ kind: 'airdrop', value: null });
    const said = t.explanation.map((s) => s.message.key);
    expect(said).toContain('funds.unpriced');
    expect(said).not.toContain('funds.result');
    for (const lang of LANGUAGES) expect(renderExplanation(t.explanation, fmt, lang).join(' ')).not.toContain('undefined');
  });

  it('says how far the money is known: to where it came from, only to its arrival, or not even that', () => {
    const payout = tx('2025-05-05', 'Ex', 'non-taxable-out', { out: '3000 EUR' });
    const bank = tx('2025-01-10', 'Ex', 'non-taxable-in', { in: '1000 EUR' });
    const sale = (day: string, coins: string) => tx(day, 'Ex', 'trade', { out: coins, in: '1000 EUR' });
    const prices = priceBook(['2025-02-01', '2025-02-02', '2025-02-03'].map((date) => ({ asset: 'ETH', date, eur: '1000' })));
    const known = (...txs: Transaction[]) => {
      const t = ok(trace([...txs, payout], { kind: 'transaction', txId: payout.id }, { prices }));
      return [t.known, Object.fromEntries(t.origins.map((o) => [o.kind, o.known]))];
    };
    const reward = [tx('2025-02-01', 'Ex', 'staking', { in: '1 ETH' }), sale('2025-03-01', '1 ETH')];
    const outside = [tx('2025-02-02', 'Ex', 'deposit', { in: '1 ETH' }), sale('2025-03-02', '1 ETH')];
    const gift = [tx('2025-02-03', 'Ex', 'gift-in', { in: '1 ETH' }), sale('2025-03-03', '1 ETH')];
    expect(known(bank, tx('2025-01-11', 'Ex', 'non-taxable-in', { in: '1000 EUR' }), ...reward)).toEqual(['origin', { 'bank-deposit': 'origin', income: 'origin' }]);
    // an address that is not in the data, and a gift: the data end where the coins arrived, whoever sent them
    expect(known(bank, ...outside, ...gift)).toEqual(['arrival', { 'bank-deposit': 'origin', 'crypto-deposit': 'arrival', gift: 'arrival' }]);
    expect(known(bank, ...outside)).toEqual(['nothing', { 'bank-deposit': 'origin', 'crypto-deposit': 'arrival', missing: 'nothing' }]);
  });

  it('lists the price lookups it needs and explains itself in every language', () => {
    const txs = [tx('2025-01-15', 'Ex', 'deposit', { in: '1 ETH' }), tx('2025-02-01', 'Ex', 'withdrawal', { out: '1 ETH' })];
    const result = calculate({ transactions: txs, prices: priceBook([]) });
    const requests = fundsPriceRequests({ result, transactions: txs }, { kind: 'transaction', txId: txs[1]!.id });
    expect(requests).toContainEqual({ asset: 'ETH', timestamp: ts('2025-02-01') });
    const t = ok(traceFunds({ result, transactions: txs, prices: priceBook([]) }, { kind: 'transaction', txId: txs[1]!.id }));
    expect(t.complete).toBe(false);
    for (const lang of LANGUAGES) expect(renderExplanation(t.explanation, fmt, lang).join(' ')).not.toContain('undefined');
    expect(renderExplanation(t.explanation, fmt)[0]).toContain('1 ETH');
  });
});

describe('loans, margin, receipt tokens and pools', () => {
  const p = priceBook([
    { asset: 'ETH', date: '2025-02-01', eur: '3000' },
    { asset: 'USDC', date: '2025-06-01', eur: '0.9' },
    { asset: 'ETH', date: '2025-06-01', eur: '3500' },
    { asset: 'ETH', date: '2025-09-01', eur: '4000' },
  ]);
  const payin = tx('2025-01-02', 'Ex', 'non-taxable-in', { in: '9000 EUR' });

  it('money from borrowed coins comes from a loan, also after it was paid back', () => {
    const loan = tx('2025-02-01', 'Ex', 'loan-received', { in: '1 ETH' });
    const sell = tx('2025-02-05', 'Ex', 'trade', { out: '1 ETH', in: '3100 EUR' });
    const payout = tx('2025-02-06', 'Ex', 'non-taxable-out', { out: '3100 EUR' });
    const t = ok(trace([loan, sell, payout, tx('2025-02-07', 'Ex', 'non-taxable-in', { in: '2500 EUR' }), tx('2025-03-01', 'Ex', 'trade', { out: '2500 EUR', in: '1 ETH' }), tx('2025-03-02', 'Ex', 'loan-repaid', { out: '1 ETH' })], { kind: 'transaction', txId: payout.id }, { prices: p }));
    expect(origins(t)).toEqual({ loan: '3000' });
    expect(node(t, loan.id)).toMatchObject({ role: 'origin', kind: 'loan' });
    expectBalanced(t);
  });

  it('a euro loan is a loan, no bank deposit', () => {
    const loan = tx('2025-02-01', 'Nexo', 'loan-received', { in: '5000 EUR' });
    const payout = tx('2025-02-06', 'Nexo', 'non-taxable-out', { out: '5000 EUR' });
    expect(origins(ok(trace([loan, payout], { kind: 'transaction', txId: payout.id })))).toEqual({ loan: '5000' });
  });

  it('a margin short sale: the exchange lent the coins; covering them uses up the money spent on it', () => {
    const short = tx('2025-02-05', 'Ex', 'margin-trade', { out: '1 ETH', in: '3000 EUR' });
    const cover = tx('2025-02-10', 'Ex', 'margin-trade', { out: '3600 EUR', in: '1.2 ETH' });
    const all = tx('2025-02-06', 'Ex', 'non-taxable-out', { out: '12000 EUR' });
    expect(origins(ok(trace([payin, short, all], { kind: 'transaction', txId: all.id })))).toEqual({ 'bank-deposit': '9000', loan: '3000' });
    const rest = tx('2025-09-01', 'Ex', 'withdrawal', { out: '0.2 ETH' });
    // 0.2 of the 1.2 ETH bought stayed: they cost 600 of the 3,600 €
    expect(origins(ok(trace([payin, short, cover, rest], { kind: 'transaction', txId: rest.id }, { prices: p })))).toEqual({ 'bank-deposit': '600' });
  });

  it('a margin position that is closed: the loan is paid back from the sale, and what is left of it is its profit', () => {
    const own = tx('2025-02-01', 'Margin', 'non-taxable-in', { in: '1000 EUR' });
    const short = tx('2025-02-05', 'Margin', 'margin-trade', { out: '1 ETH', in: '3000 EUR' });
    const cover = (amount: string, eur: string) => tx('2025-02-10', 'Margin', 'margin-trade', { out: `${eur} EUR`, in: `${amount} ETH` });
    const payout = (eur: string) => tx('2025-03-01', 'Margin', 'non-taxable-out', { out: `${eur} EUR` });
    const originsOf = (...rest: Transaction[]) => origins(ok(trace([own, short, ...rest], { kind: 'transaction', txId: rest.at(-1)!.id }, { prices: p })));
    expect(originsOf(cover('1', '2600'), payout('1400'))).toEqual({ 'bank-deposit': '1000', margin: '400' });
    // a loss: the loan took a part of the own money
    expect(originsOf(cover('1', '3600'), payout('400'))).toEqual({ 'bank-deposit': '400' });
    // half of it bought back: 1.500 € are still borrowed
    expect(originsOf(cover('0.5', '1300'), payout('2700'))).toEqual({ 'bank-deposit': '1000', loan: '1500', margin: '200' });
    // paid out while it was open: borrowed money, whatever came later
    expect(originsOf(payout('4000'))).toEqual({ 'bank-deposit': '1000', loan: '3000' });
  });

  it('follows coins through a receipt token to their purchase', () => {
    const buy = tx('2025-01-03', 'Ex', 'trade', { out: '9000 EUR', in: '3 ETH' });
    const into = tx('2025-02-01', 'Ex', 'receipt-token', { out: '2 ETH', in: '1.6 RETHX' });
    const back = tx('2025-06-01', 'Ex', 'receipt-token', { out: '0.8 RETHX', in: '1.1 ETH' });
    const sell = tx('2025-06-02', 'Ex', 'trade', { out: '2.1 ETH', in: '7350 EUR' });
    const payout = tx('2025-06-03', 'Ex', 'non-taxable-out', { out: '7350 EUR' });
    const t = ok(trace([payin, buy, into, back, sell, payout], { kind: 'transaction', txId: payout.id }, { prices: p }));
    // 2 ETH bought with 6,000 € — one of them through the token — and 0.1 ETH of yield
    expect(origins(t)).toEqual({ 'bank-deposit': '6000', income: '350' });
    expect(t.nodes.filter((n) => n.kind === 'conversion').map((n) => [n.txIds[0], n.amount.asset, n.given.map((g) => g.asset)])).toEqual([
      [back.id, 'ETH', ['RETHX']],
      [into.id, 'RETHX', ['ETH']],
    ]);
    expectBalanced(t);
    // the deposit into the protocol can be a target itself
    expect(origins(ok(trace([payin, buy, into], { kind: 'transaction', txId: into.id }, { prices: p })))).toEqual({ 'bank-deposit': '6000' });
  });

  it('follows coins through a pool that exchanged a part of them', () => {
    const txs = [
      payin,
      tx('2025-01-03', 'Ex', 'trade', { out: '3000 EUR', in: '1 ETH' }),
      tx('2025-01-04', 'Ex', 'trade', { out: '2700 EUR', in: '3000 USDC' }),
      tx('2025-02-01', 'Ex', 'liquidity-pool', { out: '1 ETH', in: '5 LPX' }),
      tx('2025-02-01', 'Ex', 'liquidity-pool', { out: '3000 USDC', in: '5 LPX' }),
      tx('2025-06-01', 'Ex', 'liquidity-pool', { out: '5 LPX', in: '0.8 ETH' }),
      tx('2025-06-01', 'Ex', 'liquidity-pool', { out: '5 LPX', in: '3800 USDC' }),
      tx('2025-06-02', 'Ex', 'trade', { out: '3800 USDC', in: '3500 EUR' }),
    ];
    const payout = tx('2025-06-03', 'Ex', 'non-taxable-out', { out: '3500 EUR' });
    // only these euros are paid out: the bank deposit's rest was spent before
    const spent = tx('2025-01-05', 'Ex', 'non-taxable-out', { out: '3300 EUR' });
    const t = ok(trace([...txs.slice(0, 3), spent, ...txs.slice(3), payout], { kind: 'transaction', txId: payout.id }, { prices: p }));
    // 3,000 USDC from 2,700 €; 800 USDC from 0.2 ETH that cost 600 €
    expect(Number(origins(t)['bank-deposit'])).toBeCloseTo(3300, 10);
    expect(t.complete).toBe(true);
    expectBalanced(t);

    // withdrawn straight from the pool's exit: its rows bring two coins, so each coin gets a node of its own
    const out = tx('2025-06-03', 'Ex', 'withdrawal', { out: '3800 USDC' });
    const direct = ok(trace([...txs.slice(0, 3), spent, ...txs.slice(3, 7), out], { kind: 'transaction', txId: out.id }, { prices: p }));
    const exit = direct.nodes.filter((n) => n.date === '2025-06-01').map((n) => [n.kind, `${n.amount.amount} ${n.amount.asset}`, n.txIds]);
    expect(exit.sort()).toEqual([
      ['conversion', '0.2 ETH', [txs[5]!.id]],
      ['conversion', '3000 USDC', [txs[6]!.id]],
      ['trade', '800 USDC', [txs[6]!.id]],
    ]);
    expect(Number(origins(direct)['bank-deposit'])).toBeCloseTo(3300, 10);
    expectBalanced(direct);
  });

  it('coins in a protocol and back keep their origin', () => {
    const buy = tx('2025-01-03', 'Ex', 'trade', { out: '9000 EUR', in: '3 ETH' });
    const into = tx('2025-02-01', 'Ex', 'defi-deposit', { out: '3 ETH' });
    const back = tx('2025-06-01', 'Ex', 'defi-withdrawal', { in: '3.1 ETH' });
    const out = tx('2025-09-01', 'Ex', 'withdrawal', { out: '3.1 ETH' });
    const t = ok(trace([payin, buy, into, back, out], { kind: 'transaction', txId: out.id }, { prices: p }));
    expect(origins(t)).toEqual({ 'bank-deposit': '9000', income: '350' });
    expectBalanced(t);
  });

  it('an NFT sold for coins leads back to what it was bought with', () => {
    const buy = tx('2025-01-03', 'Ex', 'trade', { out: '3000 EUR', in: '1 ETH' });
    const nft = tx('2025-02-01', 'Ex', 'trade', { out: '1 ETH', in: '1 APE #7' });
    const sell = tx('2025-06-01', 'Ex', 'trade', { out: '1 APE #7', in: '2 ETH' });
    const out = tx('2025-09-01', 'Ex', 'withdrawal', { out: '2 ETH' });
    const t = ok(trace([payin, buy, nft, sell, out], { kind: 'transaction', txId: out.id }, { prices: p }));
    expect(origins(t)).toEqual({ 'bank-deposit': '3000' });
    expectBalanced(t);
  });
});
