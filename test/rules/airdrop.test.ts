import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';
import type { UserOverrides } from '../../src/types.js';

/** An airdrop is asked about once (BMF Rz. 70–74): what the user did for it decides whether it is income. */
const drop = tx('2024-03-01', 'MetaMask', 'airdrop', { in: '100 ARB' });
const book = prices([{ asset: 'ARB', date: '2024-03-01', eur: '1.5' }]);
const run = (overrides: UserOverrides = {}) => calculate({ transactions: [drop], prices: book, overrides });
const keys = (steps: { message: { key: string } }[]) => steps.map((s) => s.message.key);

describe('airdrops', () => {
  it('not answered: not income, and a question that names the income at stake', () => {
    const r = run();
    expect(r.incomes).toHaveLength(0);
    const issue = r.issues.find((i) => i.code === 'airdrop-question')!;
    expect(issue.severity).toBe('info');
    expect(keys(issue.explanation)).toEqual(['issue.airdropQuestion', 'issue.assumedNoService', 'advice.airdropQuestion']);
    expect(issue.impact).toMatchObject({ amountEur: '150', effects: [{ year: 2024, pot: 'other-income', deltaEur: '150', basis: 'possibility' }] });
  });

  it('"nothing" and "a draw decided": still not income, the answer is a fact of the explanation, no question', () => {
    for (const [answer, key] of [['nothing', 'neutral.airdropAnswerNothing'], ['raffle', 'neutral.airdropAnswerRaffle']] as const) {
      const r = run({ airdropAnswers: { [drop.id]: answer } });
      expect(r.issues).toHaveLength(0);
      expect(r.incomes).toHaveLength(0);
      const event = r.neutralEvents.find((n) => n.kind === 'airdrop')!;
      expect(keys(event.explanation)).toEqual([key, 'neutral.airdrop']);
    }
  });

  it('"something": income at its value on arrival, which is also its cost', () => {
    const r = run({ airdropAnswers: { [drop.id]: 'service' } });
    expect(r.issues).toHaveLength(0);
    expect(r.incomes).toHaveLength(1);
    expect(r.incomes[0]).toMatchObject({ valueEur: '150' });
    expect(keys(r.incomes[0]!.explanation)[0]).toBe('correction.airdropService');
  });

  it('asks nothing about an airdrop without a market value', () => {
    const r = calculate({ transactions: [drop], prices: prices([]) });
    expect(r.issues.map((i) => i.code)).not.toContain('airdrop-question');
  });
});
