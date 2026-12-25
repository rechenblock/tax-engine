import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';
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

  it('a part dated after the gift arrived is not used either', () => {
    const r = run({ giftOrigins: { [gift.id]: [{ amount: '0.3', acquiredDate: '2024-06-02', costEur: '9000' }] } });
    expect(r.issues.map((i) => i.code)).toEqual(['gift-received']);
  });
});
