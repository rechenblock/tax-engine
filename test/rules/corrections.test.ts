import { describe, expect, it } from 'vitest';
import type { Transaction, TxLabel } from '../../src/model/index.js';
import { correctedTransactions, correctionsByTransaction, correctionsOf, type Correction } from '../../src/corrections.js';
import { calculate } from '../../src/engine.js';
import { prices, ts } from '../helpers.js';
import { manualPriceKey, type UserOverrides } from '../../src/types.js';

const DAY = '2024-03-05';
const tx = (id: string, label: TxLabel, sides: Pick<Transaction, 'incoming' | 'outgoing' | 'fee'>, wallet = 'A'): Transaction => ({
  id,
  timestamp: ts(DAY),
  wallet,
  label,
  source: { importer: 'test', fileName: 'test.csv', line: 1, rawLabel: label },
  ...sides,
});
const btc = (amount: string) => ({ asset: 'BTC', amount });
const eur = (amount: string) => ({ asset: 'EUR', amount });

const buy = tx('buy', 'trade', { outgoing: eur('4000'), incoming: btc('0.1') });
const out = tx('out', 'withdrawal', { outgoing: btc('0.05'), fee: btc('0.0001') });
const into = tx('in', 'deposit', { incoming: btc('0.05') }, 'B');
const gift = tx('gift', 'gift-in', { incoming: btc('1') });
const drop = tx('drop', 'airdrop', { incoming: { asset: 'ARB', amount: '10' } });
const junk = tx('junk', 'deposit', { incoming: { asset: 'JUNK', amount: '9' } });
const entry = tx('entry', 'deposit', { incoming: btc('0.06') }, 'B');
const all = [buy, out, into, gift, drop, junk, entry];

/** The kinds and the transactions they name, "value buy". */
const listed = (o: UserOverrides, transactions = all) =>
  correctionsOf(transactions, o).map((c) => [c.kind, ...(c.kind === 'price-source' ? [c.asset] : correctedTransactions(c).map((t) => t.id))].join(' '));

describe('the user’s corrections as facts', () => {
  it('name the transactions they are about, with what was said and why', () => {
    const reason = { reason: 'invoice' };
    expect(correctionsOf(all, { fees: { out: null }, reasons: { 'out|fee': reason } })).toEqual([{ kind: 'fee', tx: out, to: null, reason }]);
    expect(correctionsOf(all, { labels: { in: 'staking' } })).toEqual([{ kind: 'label', tx: into, to: 'staking' }] satisfies Correction[]);
    expect(listed({ tokenSales: [{ paymentId: 'buy', deliveryIds: ['drop', 'gone'] }] })).toEqual(['token-sale buy drop']);
    expect(listed({ priceSources: { BTC: 'kraken' } })).toEqual(['price-source BTC']);
    // a price counts for every transaction of the coin in its hour, also where the coin only paid the fee
    expect(listed({ manualPrices: { [manualPriceKey('BTC', ts(DAY))]: { eur: '40000', reason: 'statement' } } })).toEqual(['price-by-hand buy out in gift entry']);
    expect(listed({ spamAssets: ['JUNK'] })).toEqual(['spam junk']);
  });

  it('are about transactions that are there: a link needs both', () => {
    const link = [{ withdrawalId: 'out', depositId: 'in' }];
    expect(listed({ manualTransferLinks: link, transactionValuesEur: { gone: '1' } })).toEqual(['transfer-link out in']);
    expect(listed({ manualTransferLinks: link, rejectedTransferLinks: link, ignoredTransactionIds: ['gone'], spamAssets: ['GONE'] }, [out])).toEqual([]);
  });

  it('do not count where they say what the file says, or what cannot be', () => {
    expect(listed({ labels: { in: 'deposit' }, timestamps: { in: into.timestamp }, fees: { out: btc('0.0001') } })).toEqual([]);
    expect(listed({ timestamps: { in: Number.NaN, out: -5 }, fees: { in: btc('-1') }, transactionValuesEur: { buy: 'much' } })).toEqual([]);
  });

  it('of a replaced transaction only that it was, whatever was said before; the entry in its place names it, too', () => {
    const o: UserOverrides = {
      replacements: { in: 'entry' },
      labels: { in: 'staking' },
      ignoredTransactionIds: ['in'],
      manualTransferLinks: [{ withdrawalId: 'out', depositId: 'in' }],
      reasons: { 'entry|replacement': { reason: 'wrong amount' } },
    };
    expect(listed(o)).toEqual(['replaced in entry']);
    const by = correctionsByTransaction(correctionsOf(all, o));
    expect([...by.keys()]).toEqual(['in', 'entry']);
    expect(by.get('in')).toEqual(by.get('entry'));
    // the entry is gone (damaged data): still left out by the calculation, so still named
    expect(listed(o, [out, into])).toEqual(['replaced in']);
  });

  it('are those the calculation applies: a type that does not fit, a gift or an airdrop of another type are not', () => {
    const parts = [{ amount: '1', acquiredDate: '2020-01-01', costEur: '7000' }];
    expect(listed({ giftOrigins: { gift: parts, in: parts }, airdropAnswers: { drop: 'nothing', in: 'service' } })).toEqual(['gift-origin gift', 'airdrop-answer drop']);
    expect(listed({ giftOrigins: { gift: [{ ...parts[0]!, amount: '2' }] } })).toEqual([]);
    expect(listed({ giftOrigins: { gift: parts }, labels: { gift: 'deposit' } })).toEqual(['label gift']);
    const o: UserOverrides = { labels: { buy: 'staking', in: 'staking' } };
    const refused = calculate({ transactions: all, prices: prices([]), overrides: o }).issues.filter((i) => i.code === 'label-correction-ignored').flatMap((i) => i.txIds);
    expect(refused).toEqual(['buy']);
    expect(listed(o)).toEqual(['label in']);
  });
});
