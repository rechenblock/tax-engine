import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { correctionsOf, createFormatter, LANGUAGES, renderExplanation } from '../../src/index.js';
import type { Transaction } from '../../src/model/index.js';
import type { EngineInput } from '../../src/types.js';
import { funded, prices, ts, tx } from '../helpers.js';

const buy = [...funded('A'), tx('2024-01-02', 'A', 'trade', { out: '40000 EUR', in: '1 BTC' })];
const out = tx('2024-06-01', 'A', 'withdrawal', { out: '1 BTC' });
const book = prices([{ asset: 'BTC', date: '2024-06-01', eur: '60000' }, { asset: 'ETH', date: '2024-06-01', eur: '3000' }]);

describe('links made by hand', () => {
  it('between two different coins are no transfer: both ends are asked about, and no fee is made up', () => {
    const inn = tx('2024-06-01', 'B', 'deposit', { in: '0.5 ETH' });
    const r = calculate({ transactions: [...buy, out, inn], prices: book, overrides: { manualTransferLinks: [{ withdrawalId: out.id, depositId: inn.id }] } });
    expect([r.transfers, r.disposals]).toEqual([[], []]);
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['unmatched-withdrawal', 'unmatched-deposit']));
  });

  const inn = tx('2024-06-01', 'B', 'deposit', { in: '1 BTC' });

  it('give way to a type set later for one of the ends: a payment is a sale', () => {
    const links = { manualTransferLinks: [{ withdrawalId: out.id, depositId: inn.id }] };
    expect(calculate({ transactions: [...buy, out, inn], prices: book, overrides: links }).transfers).toHaveLength(1);
    const r = calculate({ transactions: [...buy, out, inn], prices: book, overrides: { ...links, labels: { [out.id]: 'payment' } } });
    expect(r.transfers).toEqual([]);
    expect(r.disposals.map((x) => [x.kind, Number(x.gainEur)])).toEqual([['payment', 20000]]);
  });

  it('the same for two rows linked as one trade', () => {
    const paid = tx('2024-06-01', 'A', 'withdrawal', { out: '1000 EUR' });
    const links = { manualTradeLinks: [{ outgoingId: paid.id, incomingId: inn.id }] };
    expect(calculate({ transactions: [...buy, paid, inn], prices: book, overrides: links }).openLots.find((l) => l.wallet === 'B')!.remainingCostEur).toBe('1000');
    const r = calculate({ transactions: [...buy, paid, inn], prices: book, overrides: { ...links, labels: { [inn.id]: 'gift-in' } } });
    expect(r.issues.map((i) => i.code)).toContain('gift-received');
  });

  it('two rows that are each a whole trade are not one: neither the coins bought nor the sale disappear', () => {
    // A: 1 BTC sold for 60,000 €, bought for 40,000 €. B: 10 ETH bought for 20,000 €
    const sale = tx('2024-06-01', 'A', 'trade', { out: '1 BTC', in: '60000 EUR' });
    const purchase = tx('2024-06-01', 'B', 'trade', { out: '20000 EUR', in: '10 ETH' });
    const transactions = [...buy, ...funded('B'), sale, purchase];
    const plain = calculate({ transactions, prices: book });
    expect(plain.disposals.map((x) => [x.proceedsEur, x.gainEur])).toEqual([['60000', '20000']]);
    expect(plain.openLots.filter((l) => l.asset === 'ETH').map((l) => [l.remainingAmount, l.remainingCostEur])).toEqual([['10', '20000']]);
    const paid = tx('2024-06-01', 'A', 'withdrawal', { out: '1000 EUR' });
    const arrived = tx('2024-06-01', 'B', 'deposit', { in: '0.3 ETH' });
    for (const [outgoingId, incomingId] of [[sale.id, purchase.id], [sale.id, arrived.id], [paid.id, purchase.id], [sale.id, sale.id]] as [string, string][]) {
      const rows = [...transactions, paid, arrived];
      const overrides = { manualTradeLinks: [{ outgoingId, incomingId }] };
      const [linked, alone] = [calculate({ transactions: rows, prices: book, overrides }), calculate({ transactions: rows, prices: book })];
      expect([linked.disposals, linked.openLots, linked.ledger, linked.issues]).toEqual([alone.disposals, alone.openLots, alone.ledger, alone.issues]);
      expect(correctionsOf(rows, overrides)).toEqual([]);
    }
  });

  it('as a transfer: a row that is a whole trade is no end of one, and no payment for coins delivered later', () => {
    // A sells 1 BTC for 60,000 € and buys 1 BTC elsewhere; linked as "the same coins", the sale would be gone
    const sale = tx('2024-06-01', 'A', 'trade', { out: '1 BTC', in: '60000 EUR' });
    const rebuy = tx('2024-06-01', 'B', 'trade', { out: '60000 EUR', in: '1 BTC' });
    const tokens = tx('2024-06-01', 'B', 'deposit', { in: '100 TKN' });
    const rows = [...buy, tx('2024-01-02', 'A', 'trade', { out: '40000 EUR', in: '1 BTC' }), ...funded('B'), sale, rebuy, out, inn, tokens];
    const alone = calculate({ transactions: rows, prices: book });
    expect(alone.disposals.map((x) => [x.txId, x.gainEur])).toContainEqual([sale.id, '20000']);
    for (const [withdrawalId, depositId] of [[sale.id, rebuy.id], [sale.id, inn.id], [out.id, rebuy.id]] as [string, string][]) {
      const overrides = { manualTransferLinks: [{ withdrawalId, depositId }] };
      expect(calculate({ transactions: rows, prices: book, overrides }), `${withdrawalId} ${depositId}`).toEqual({ ...alone, years: expect.anything() });
      expect(correctionsOf(rows, overrides)).toEqual([]);
    }
    const overrides = { tokenSales: [{ paymentId: sale.id, deliveryIds: [tokens.id] }] };
    expect(calculate({ transactions: rows, prices: book, overrides }).disposals).toEqual(alone.disposals);
    expect(correctionsOf(rows, overrides)).toEqual([]);
  });

  it('dollars moved between two accounts are linked by hand like coins', () => {
    const left = tx('2024-06-01', 'A', 'withdrawal', { out: '100 USD' });
    const arrived = tx('2024-06-02', 'B', 'deposit', { in: '100 USD' });
    const overrides = { manualTransferLinks: [{ withdrawalId: left.id, depositId: arrived.id }] };
    expect(calculate({ transactions: [left, arrived], prices: book, overrides }).transfers).toHaveLength(1);
  });

  it('dollars that left one wallet and arrived in another are asked about, and what a link would change is what it changes', () => {
    const bank = tx('2023-01-10', 'A', 'non-taxable-in', { in: '50000 USD' });
    const left = tx('2024-03-04', 'A', 'withdrawal', { out: '50000 USD' });
    const arrived = tx('2024-03-06', 'B', 'deposit', { in: '49990 USD' }); // the bank took 10
    const back = tx('2024-09-02', 'B', 'trade', { out: '49990 USD', in: '47500 EUR' });
    const usd = prices([{ asset: 'USD', date: '2023-01-10', eur: '0.93' }, { asset: 'USD', date: '2024-03-06', eur: '0.92' }]);
    const run = (rows: Transaction[], more: Partial<EngineInput> = {}) => calculate({ transactions: rows, prices: usd, ...more });
    const asked = (rows: Transaction[], more: Partial<EngineInput> = {}) => run(rows, more).issues.filter((i) => i.code === 'possible-money-transfer');
    const rows = [bank, left, arrived, back];
    const [issue, ...others] = asked(rows);
    expect(others).toEqual([]);
    const links = [{ withdrawalId: left.id, depositId: arrived.id }];
    expect(issue).toMatchObject({ txIds: [left.id, arrived.id], links, impact: { level: 'may-change' } });
    const taxable = (r: ReturnType<typeof run>) => r.years.find((y) => y.year === 2024)!.privateSales.losses.taxableEur;
    const effect = issue!.impact.effects.find((e) => e.pot === 'private-sales')!;
    expect(effect.taxableBeforeEur).toBe(taxable(run(rows)));
    expect(effect.taxableAfterEur).toBe(taxable(run(rows, { overrides: { manualTransferLinks: links } })));
    for (const lang of LANGUAGES) expect(renderExplanation([...issue!.explanation, ...issue!.impact.explanation], createFormatter(), lang).join(' ')).not.toContain('undefined');

    expect(asked(rows, { overrides: { manualTransferLinks: links } })).toEqual([]);
    expect(asked(rows, { overrides: { rejectedTransferLinks: links } })).toEqual([]);
    expect(asked(rows, { settings: { trackForeignFiat: false } })).toEqual([]);
    // more than a week later, far less, back in the same wallet, or euros: nothing to ask
    expect(asked([bank, left, { ...arrived, timestamp: ts('2024-03-12') }])).toEqual([]);
    expect(asked([bank, left, { ...arrived, incoming: { asset: 'USD', amount: '40000' } }])).toEqual([]);
    expect(asked([bank, left, { ...arrived, wallet: 'A' }])).toEqual([]);
    expect(asked([bank, left, arrived].map((t) => ({ ...t, ...(t.incoming ? { incoming: { ...t.incoming, asset: 'EUR' } } : { outgoing: { ...t.outgoing!, asset: 'EUR' } }) })))).toEqual([]);
  });
});
