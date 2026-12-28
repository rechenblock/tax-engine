import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { assessJointly, personFigures, taxFreeSchedule } from '../../src/index.js';
import { funded, prices, textOf, tx } from '../helpers.js';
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

describe('an airdrop sold within a year, not taxable by the setting', () => {
  // 1 ABC given for nothing, 1 bought for 100 €; both sold for 4,400 €, 2,200 € each. Held for months, not for a year
  const rows = [
    ...funded('W'),
    tx('2026-01-03', 'W', 'airdrop', { in: '1 ABC' }),
    tx('2026-01-10', 'W', 'trade', { out: '100 EUR', in: '1 ABC' }),
    tx('2026-04-04', 'W', 'trade', { out: '2 ABC', in: '4400 EUR' }),
  ];
  const run = (transactions = rows, airdropSaleTaxable = false) => calculate({ transactions, prices: prices([{ asset: 'ABC', date: '2026-01-03', eur: '90' }]), settings: { airdropSaleTaxable } });

  it('is not in line 49, which asks for what was held for more than a year; the explanations say why', () => {
    const y = run().years.find((x) => x.year === 2026)!;
    expect(y.formLines.map((l) => [l.line, l.entryEur])).toEqual([['Zeile 46', '2200'], ['Zeile 47', '100'], ['Zeile 48', '0'], ['Zeile 49', '0']]);
    expect(textOf(y.formLines.at(-1)!.explanation)).toContain('Not in this line: €2,200.00');
    // not taxed all the same, in the sums of what is not
    expect(y.privateSales).toMatchObject({ netEur: '2100', taxFreeGainEur: '2200', taxFreeProceedsEur: '2200' });
    const said = textOf(y.privateSales.explanation);
    expect(said).toContain('€0.00 gain on units held longer than one year');
    expect(said).toContain('€2,200.00 gain on coins from airdrops sold within a year');
  });

  it('held for more than a year it is there, like any other coin', () => {
    // 1 ABC of an airdrop of 2024 for 2,200 €, 1 bought in 2026
    const old = [...funded('W'), tx('2024-12-01', 'W', 'airdrop', { in: '1 ABC' }), rows[2]!, rows[3]!];
    const y = calculate({ transactions: old, prices: prices([{ asset: 'ABC', date: '2024-12-01', eur: '90' }]), settings: { airdropSaleTaxable: false } }).years.find((x) => x.year === 2026)!;
    expect(y.formLines.at(-1)).toMatchObject({ line: 'Zeile 49', entryEur: '2200' });
    expect(textOf(y.privateSales.explanation)).not.toContain('airdrops');
  });

  it('in a joint return neither', () => {
    const [y] = assessJointly({ name: 'A', figures: personFigures(run()) }, { name: 'B', figures: { years: [] } });
    expect(y!.formLines.filter((l) => l.line === 'Zeile 49').map((l) => l.entry)).toEqual([{ a: '0' }]);
  });

  it('is tax-free from the day it came; by default a year later', () => {
    const kept = rows.slice(0, 2);
    const lot = (airdropSaleTaxable: boolean) => run(kept, airdropSaleTaxable).openLots.find((l) => l.asset === 'ABC')!;
    expect(lot(false).taxFreeFrom).toBe('2026-01-03');
    expect(lot(true).taxFreeFrom).toBe('2027-01-04');
    expect(taxFreeSchedule(run(kept).openLots, '2026-02-01')[0]).toMatchObject({ taxFreeAmount: '1', unlocks: [], fullyTaxFreeFrom: null });
    // the match of a sale says the same
    expect(run().disposals[0]!.matches.map((m) => [m.origin, m.taxFreeFrom, m.taxable])).toEqual([['airdrop', '2026-01-03', false], ['purchase', '2027-01-11', true]]);
  });
});
