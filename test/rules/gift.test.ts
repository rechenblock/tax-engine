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
