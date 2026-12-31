import { describe, expect, it } from 'vitest';
import type { Transaction, TxLabel } from '../../src/model/index.js';
import { correctedTransactions, correctionsByTransaction, correctionsOf, type Correction } from '../../src/corrections.js';
import { calculate } from '../../src/engine.js';
import { prices, ts } from '../helpers.js';
import { confirmKey, manualPriceKey, priceChoiceKey, type UserOverrides } from '../../src/types.js';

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
    expect(listed({ tokenSales: [{ paymentId: 'out', deliveryIds: ['drop', 'gone'] }] })).toEqual(['token-sale out drop']);
    expect(listed({ priceSources: { BTC: 'kraken' } })).toEqual(['price-source BTC']);
    // a price counts for every transaction of the coin in its hour, also where the coin only paid the fee
    expect(listed({ manualPrices: { [manualPriceKey('BTC', ts(DAY))]: { eur: '40000', reason: 'statement' } } })).toEqual(['price-by-hand buy out in gift entry']);
    expect(listed({ spamAssets: ['JUNK'] })).toEqual(['spam junk']);
  });

  it('name what the user answered: a price, a protocol, an airdrop, an assumption that is right', () => {
    expect(correctionsOf(all, { priceChoices: { [priceChoiceKey('buy', 'BTC')]: 'check', [priceChoiceKey('gone', 'BTC')]: 'check' } })).toEqual([{ kind: 'price-choice', tx: buy, asset: 'BTC', choice: 'check' }]);
    expect(correctionsOf(all, { confirmed: { [confirmKey('drop', 'came-back')]: true, [confirmKey('gone', 'came-back')]: true } })).toEqual([{ kind: 'confirmed', tx: drop, what: 'came-back' }]);
    expect(correctionsOf(all, { protocols: { out: 'Aave', gone: 'Aave' } })).toEqual([{ kind: 'protocol', tx: out, name: 'Aave' }]);
    // an answer about an airdrop counts only for one
    expect(correctionsOf(all, { airdropAnswers: { drop: 'raffle', junk: 'raffle' } })).toEqual([{ kind: 'airdrop-answer', tx: drop, answer: 'raffle' }]);
    expect(correctionsOf(all, { airdropAnswers: { drop: 'raffle' }, labels: { drop: 'gift-in' } }).map((c) => c.kind)).toEqual(['label']);
  });

  it('name both ends of a link, each transaction once', () => {
    const pair = [{ outgoingId: 'out', incomingId: 'drop' }];
    expect(listed({ manualTradeLinks: pair })).toEqual(['trade-link out drop']);
    expect(listed({ rejectedTransferLinks: [{ withdrawalId: 'out', depositId: 'in' }] })).toEqual(['transfer-rejected out in']);
    const by = correctionsByTransaction(correctionsOf(all, { manualTradeLinks: pair, protocols: { out: 'Aave' }, priceSources: { BTC: 'kraken' } }));
    expect([...by].map(([id, list]) => [id, list.map((c) => c.kind)])).toEqual([['out', ['trade-link', 'protocol']], ['drop', ['trade-link']]]);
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

  it('of one left out with the reason, if there is one', () => {
    const left = (o: UserOverrides) => correctionsOf(all, o).flatMap((c) => (c.kind === 'ignored' ? [[c.tx.id, c.reason?.reason]] : []));
    expect(left({ ignoredTransactionIds: ['in', 'out'], reasons: { 'in|left-out': { reason: 'recorded twice' } } })).toEqual([['in', 'recorded twice'], ['out', undefined]]);
  });

  it('are those the calculation applies: a type that does not fit, a gift or an airdrop of another type are not', () => {
    const parts = [{ amount: '1', acquiredDate: '2020-01-01', costEur: '7000' }];
    expect(listed({ giftOrigins: { gift: parts, in: parts }, airdropAnswers: { drop: 'nothing', in: 'service' } })).toEqual(['gift-origin gift', 'airdrop-answer drop']);
    expect(listed({ giftOrigins: { gift: [{ ...parts[0]!, amount: '2' }] } })).toEqual([]);
    expect(listed({ giftOrigins: { gift: parts }, labels: { gift: 'deposit' } })).toEqual(['label gift']);
    // euros have no date and no cost of their own; dollars have
    const given = (asset: string) => correctionsOf([{ ...into, label: 'gift-in', incoming: { asset, amount: '1' } }], { giftOrigins: { in: parts } }).map((c) => c.kind);
    expect([given('EUR'), given('USD')]).toEqual([[], ['gift-origin']]);
    const o: UserOverrides = { labels: { buy: 'staking', in: 'staking' } };
    const refused = calculate({ transactions: all, prices: prices([]), overrides: o }).issues.filter((i) => i.code === 'label-correction-ignored').flatMap((i) => i.txIds);
    expect(refused).toEqual(['buy']);
    expect(listed(o)).toEqual(['label in']);
  });
});
