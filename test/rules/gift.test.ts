import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, prices, tx } from '../helpers.js';
import type { UserOverrides } from '../../src/types.js';

/** A gift takes over the giver's purchases (§ 23 Abs. 1 S. 3 EStG): as the user entered them, else 0 € on arrival. */
const gift = tx('2024-06-01', 'Ledger', 'gift-in', { in: '0.3 BTC' });
const book = prices([
  { asset: 'BTC', date: '2024-06-01', eur: '60000' },
  { asset: 'BTC', date: '2024-09-01', eur: '50000' },
  { asset: 'BTC', date: '2024-05-01', eur: '55000' },
]);
const run = (overrides: UserOverrides = {}, more = [] as ReturnType<typeof tx>[]) =>
  calculate({ transactions: [gift, ...more, tx('2024-09-01', 'Ledger', 'trade', { out: '0.2 BTC', in: '10000 EUR' })], prices: book, overrides });

describe('gifts received', () => {
  it('without the giver’s purchase: 0 € on the day of arrival, a notice asks for it', () => {
    const r = run();
    expect(r.issues.map((i) => i.code)).toEqual(['gift-received']);
    const [m] = r.disposals[0]!.matches;
    expect(m).toMatchObject({ acquiredDate: '2024-06-01', costEur: '0', taxable: true });
  });

  it('with the giver’s purchase: its date and cost, so a sale three months after the gift can be tax-free', () => {
    const r = run({ giftOrigins: { [gift.id]: [{ amount: '0.3', acquiredDate: '2022-03-15', costEur: '9000' }] } });
    expect(r.issues).toHaveLength(0);
    const [m] = r.disposals[0]!.matches;
    expect(m).toMatchObject({ acquiredDate: '2022-03-15', costEur: '6000', gainEur: '4000', taxable: false });
    const event = r.neutralEvents.find((n) => n.kind === 'gift-in')!;
    expect(event.explanation.map((s) => s.message.key)).toEqual(['neutral.giftInFromGiver', 'neutral.giftPart']);
  });

  it('parts bought at different times: the oldest is sold first, also before coins the recipient bought earlier', () => {
    const own = tx('2024-05-01', 'Ledger', 'trade', { out: '5500 EUR', in: '0.1 BTC' });
    const r = run(
      {
        giftOrigins: {
          [gift.id]: [
            { amount: '0.1', acquiredDate: '2024-01-10', costEur: '4000' },
            { amount: '0.2', acquiredDate: '2021-01-10', costEur: '6000' },
          ],
        },
      },
      [own],
    );
    expect(r.disposals[0]!.matches.map((m) => [m.acquiredDate, m.amount, m.taxable])).toEqual([['2021-01-10', '0.2', false]]);
  });

  it('parts that do not add up to the gift are not used, and the notice says so', () => {
    const r = run({ giftOrigins: { [gift.id]: [{ amount: '0.2', acquiredDate: '2022-03-15', costEur: '9000' }] } });
    const issue = r.issues.find((i) => i.code === 'gift-received')!;
    expect(issue.explanation.map((s) => s.message.key)).toContain('issue.giftOriginNotApplied');
    expect(r.disposals[0]!.matches[0]).toMatchObject({ acquiredDate: '2024-06-01', costEur: '0' });
  });

  it.each(['Infinity', 'NaN', '-1', 'abc', ''])('a cost of "%s" is none: 0 € and the question stay', (costEur) => {
    const r = run({ giftOrigins: { [gift.id]: [{ amount: '0.3', acquiredDate: '2024-03-15', costEur }] } });
    expect(r.issues.map((i) => i.code)).toEqual(['gift-received']);
    expect(r.disposals[0]!.gainEur).toBe('10000');
  });

  it('a part dated after the gift arrived is not used either', () => {
    const r = run({ giftOrigins: { [gift.id]: [{ amount: '0.3', acquiredDate: '2024-06-02', costEur: '9000' }] } });
    expect(r.issues.map((i) => i.code)).toEqual(['gift-received']);
  });
});

describe('more given away than is there', () => {
  it('is said, though no figure hangs on it', () => {
    const r = calculate({
      transactions: [...funded('A'), tx('2024-01-01', 'A', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2024-02-01', 'A', 'gift-out', { out: '3 ETH' })],
      prices: prices([]),
    });
    expect(r.issues.filter((i) => i.code === 'missing-history')).toMatchObject([{ severity: 'warning', wallet: 'A', asset: 'ETH', amount: '2' }]);
    expect(r.disposals).toEqual([]);
  });
});

describe('foreign money received as a gift', () => {
  // 20,000 USD worth 18,000 € that day, changed two months later into 20,000 €; the giver had paid 16,000 €
  const dollars = tx('2024-12-01', 'Bank', 'gift-in', { in: '20000 USD' });
  const change = (date = '2025-02-01') => tx(date, 'Bank', 'trade', { out: '20000 USD', in: '20000 EUR' });
  const rate = prices([{ asset: 'USD', date: '2024-12-01', eur: '0.9' }]);
  const giver = (acquiredDate: string) => ({ giftOrigins: { [dollars.id]: [{ amount: '20000', acquiredDate, costEur: '16000' }] } });
  const calc = (overrides: UserOverrides = {}, more = [change()], gift = dollars) => calculate({ transactions: [gift, ...more], prices: rate, overrides });

  it('goes on with the purchase of the giver: tax-free once it is more than a year ago', () => {
    const r = calc(giver('2022-01-01'));
    expect(r.issues).toEqual([]);
    expect(r.disposals[0]!.matches).toMatchObject([{ acquiredDate: '2022-01-01', costEur: '16000', gainEur: '4000', taxable: false, origin: 'gift' }]);
    expect(r.neutralEvents.map((e) => [e.kind, ...e.explanation.map((s) => s.message.key)])).toEqual([['gift-in', 'neutral.giftInFromGiver', 'neutral.giftPart']]);
  });

  it('and with what the giver paid within the year', () => {
    expect(calc(giver('2024-06-01')).disposals[0]!.taxableGainEur).toBe('4000');
  });

  it('without it the money cost what it was worth on arrival, never nothing, and the purchase is asked for', () => {
    const r = calc();
    expect(r.disposals[0]!.matches).toMatchObject([{ acquiredDate: '2024-12-01', costEur: '18000', gainEur: '2000', taxable: true }]);
    expect(r.issues.map((i) => [i.code, i.asset, i.impact.level, i.impact.amountEur])).toEqual([['gift-received', 'USD', 'changes-tax', '2000']]);
    expect(r.issues[0]!.explanation.map((s) => s.message.key)).toContain('issue.assumedGiftOfMoney');
  });

  it('no tax hangs on the question while the money is there or was kept for a year', () => {
    expect([calc({}, []), calc({}, [change('2026-01-10')])].map((r) => r.issues.map((i) => i.impact.level))).toEqual([['none'], ['none']]);
  });

  it('given away is a gift, too: no gain, with the purchase that whoever receives it takes over', () => {
    const r = calculate({ transactions: [tx('2022-01-10', 'Bank', 'trade', { out: '16000 EUR', in: '20000 USD' }), tx('2024-12-01', 'Bank', 'gift-out', { out: '20000 USD' })], prices: prices([]) });
    expect(r.disposals).toEqual([]);
    const [given] = r.neutralEvents;
    expect(given).toMatchObject({ kind: 'gift-out', asset: 'USD', lots: [{ acquiredDate: '2022-01-10', amount: '20000', costEur: '16000' }] });
    expect(given!.explanation[0]).toMatchObject({ message: { key: 'neutral.giftOut' }, rule: 'DE.GIFT' });
  });

  it('a fee on the row leaves the balance and changes no cost', () => {
    const withFee = { ...dollars, fee: { asset: 'USD', amount: '20' } };
    const r = calculate({ transactions: [withFee], prices: rate, overrides: giver('2022-01-01') });
    expect(r.openLots).toMatchObject([{ remainingAmount: '19980', remainingCostEur: '15984' }]);
  });

  it('means nothing where foreign money is not followed, and euros are never asked about', () => {
    const off = calculate({ transactions: [dollars, change()], prices: rate, overrides: giver('2022-01-01'), settings: { trackForeignFiat: false } });
    expect([off.disposals, off.issues.filter((i) => i.code === 'gift-received')]).toEqual([[], []]);
    expect(calculate({ transactions: [tx('2024-12-01', 'Bank', 'gift-in', { in: '500 EUR' })], prices: rate }).issues).toEqual([]);
  });
});
