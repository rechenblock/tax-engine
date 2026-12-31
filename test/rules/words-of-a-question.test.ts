import { describe, expect, it } from 'vitest';
import { calculate, createPriceBook, renderMessage, type Issue, type UserOverrides } from '../../src/index.js';
import type { Transaction, TxLabel } from '../../src/model/index.js';

/** What a question says fits what happened: a fee is no sale, a loss is no negative tax, money without a rate is not worth 0 €. */

const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const side = (s: string) => ({ amount: s.split(' ')[0]!, asset: s.split(' ')[1]! });
let line = 0;
const tx = (day: string, label: TxLabel, sides: { in?: string; out?: string; fee?: string }, wallet = 'Kraken'): Transaction => ({
  id: `t${++line}`, timestamp: at(day), wallet, label,
  ...(sides.in ? { incoming: side(sides.in) } : {}), ...(sides.out ? { outgoing: side(sides.out) } : {}), ...(sides.fee ? { fee: side(sides.fee) } : {}),
  source: { importer: 'test', fileName: 'f.csv', line, rawLabel: label },
});
const price = (asset: string, day: string, eur: string) => ({ asset, timestamp: at(day), eur, source: { provider: 'test', pair: `${asset}/EUR`, method: 'fixed' as const, at: day } });
const calc = (transactions: Transaction[], prices: ReturnType<typeof price>[] = [], overrides: UserOverrides = {}) => calculate({ transactions, prices: createPriceBook(prices), overrides });
const issue = (r: ReturnType<typeof calc>, code: Issue['code']) => r.issues.find((i) => i.code === code)!;
const keys = (i: Issue) => i.impact.explanation.map((s) => s.message.key);
const said = (steps: Issue['explanation']) => steps.map((s) => renderMessage(s.message)).join(' ');

describe('the words of a question', () => {
  it('coins missing for a fee: nothing was sold', () => {
    const fee = issue(calc([tx('2025-02-01', 'fee', { fee: '0.0002 ETH' })], [price('ETH', '2025-02-01', '2500')]), 'missing-history');
    expect(said(fee.explanation)).toContain('paid a fee of 0.0002 ETH that it did not hold');
    const sold = issue(calc([tx('2025-02-01', 'trade', { out: '1 ETH', in: '2500 EUR' })]), 'missing-history');
    expect(said(sold.explanation)).toContain('sold 1 ETH more than it ever received');
  });

  it('a type that does not fit says which side is missing', () => {
    const sent = tx('2025-02-01', 'withdrawal', { out: '0.1 BTC' });
    const refused = issue(calc([tx('2025-01-01', 'trade', { out: '9000 EUR', in: '0.1 BTC' }), sent], [price('BTC', '2025-02-01', '90000')], { labels: { [sent.id]: 'staking' } }), 'label-correction-ignored');
    expect(refused.explanation[0]!.message.params).toMatchObject({ needs: 'in', has: 'out' });
    expect(said(refused.explanation)).toContain('that type is for coins that arrive, and here coins only left');
    // a type nobody knows, from a damaged file: said, and nothing breaks
    const unknown = issue(calc([sent], [price('BTC', '2025-02-01', '90000')], { labels: { [sent.id]: 'nonsense' as never } }), 'label-correction-ignored');
    expect(said(unknown.explanation)).toContain('“nonsense” (2025-02-01) was not applied: there is no such type');
  });

  it('money without a rate is not valued at 0 €: the coins bought with it count at their own price', () => {
    const roubles = issue(calc([tx('2023-02-28', 'deposit', { in: '100000 RUB' }), tx('2023-03-01', 'trade', { out: '100000 RUB', in: '0.05 BTC' })], [price('BTC', '2023-03-01', '22000')]), 'missing-price');
    expect(roubles.asset).toBe('RUB');
    expect(said(roubles.explanation)).not.toContain('0 €');
    expect(keys(roubles)).toEqual(['impact.unknownRate']);
    const coin = issue(calc([tx('2023-03-01', 'staking', { in: '5 FOO' })]), 'missing-price');
    expect(keys(coin)).toEqual(['impact.unknownValue']);
  });

  it('a delisted coin without a price: what linking the payment would change is known', () => {
    const out: Transaction = { ...tx('2025-06-02', 'payment', { out: '100 XYZ' }), delisting: 'taken' };
    const paid: Transaction = { ...tx('2025-06-10', 'non-taxable-in', { in: '80 USDC' }), delisting: 'paid' };
    const rows = [tx('2025-01-10', 'trade', { out: '50 EUR', in: '100 XYZ' }), out, paid];
    const prices = [price('USDC', '2025-06-02', '0.9'), price('USDC', '2025-06-10', '0.9')];
    const open = calc(rows, prices);
    const asked = open.issues.find((i) => i.code === 'possible-delisting-trade');
    expect(asked).toBeDefined();
    expect(keys(asked!)[0]).toBe('impact.delistingUnpriced');
    const linked = calc(rows, prices, { manualTradeLinks: [{ outgoingId: out.id, incomingId: paid.id }] });
    const net = (r: typeof open) => Number(r.years.find((y) => y.year === 2025)!.privateSales.totalNetEur);
    expect(asked!.impact.effects.map((e) => Number(e.deltaEur))).toEqual([net(linked) - net(open)]);
  });

  it('a loss that changes is named a loss, without a sign', () => {
    const rows = [tx('2025-01-10', 'trade', { out: '3000 EUR', in: '1 ETH' }), tx('2025-03-01', 'trade', { out: '1 ETH', in: '2000 EUR' }), tx('2025-02-01', 'trade', { out: '4000 EUR', in: '2 ETH' }), tx('2025-04-01', 'withdrawal', { out: '1 ETH' })];
    const left = issue(calc(rows, [price('ETH', '2025-04-01', '1500')]), 'unmatched-withdrawal');
    expect(said(left.impact.explanation)).toMatch(/loss to offset €1,000\.00 → €1,500\.00 \(exemption limit €1,000\.00, before losses of other years are deducted\)/);
  });

  it('a possible sale at cost brings neither gain nor loss', () => {
    const left = issue(calc([tx('2025-01-10', 'trade', { out: '2000 EUR', in: '1 ETH' }), tx('2025-04-01', 'withdrawal', { out: '1 ETH' })], [price('ETH', '2025-04-01', '2000')]), 'unmatched-withdrawal');
    expect(said(left.impact.explanation)).toContain('neither a gain nor a loss');
  });
});
