import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { assessJointly, personFigures, type JointYear, type PersonFigures } from '../../src/jurisdictions/de/index.js';
import { describeResult } from '../../src/index.js';
import type { FormLine, TaxYearInput } from '../../src/types.js';
import { funded, prices, textOf, tx } from '../helpers.js';

/**
 * Anlage SO 2026: an entry per coin and platform (lines 44 to 48), beside it what was sold after the holding period (line
 * 49, "Nur bei Eintragungen in den Zeilen 44 bis 48"), a column for each spouse, and no line for the gain. All figures are
 * worked out by hand.
 */

// Kraken, ETH: 1 of 2 held since 2024 (tax-free, 3,000.60), 1 bought in 2026 for 2,000.40 and sold for 2,800.90
const ethAtKraken = [
  tx('2024-01-10', 'Kraken', 'trade', { out: '1000 EUR', in: '1 ETH' }),
  tx('2026-02-01', 'Kraken', 'trade', { out: '2000.40 EUR', in: '1 ETH' }),
  tx('2026-03-01', 'Kraken', 'trade', { out: '1 ETH', in: '3000.60 EUR' }),
  tx('2026-05-01', 'Kraken', 'trade', { out: '1 ETH', in: '2800.90 EUR', fee: '5.10 EUR' }),
];
// the same coin on another platform, at a loss of 500
const ethAtBitvavo = [tx('2026-02-01', 'Bitvavo', 'trade', { out: '2000 EUR', in: '1 ETH' }), tx('2026-06-01', 'Bitvavo', 'trade', { out: '1 ETH', in: '1500 EUR' })];
// sold only after more than a year: no entry of its own
const oldBtc = [tx('2024-01-10', 'Kraken', 'trade', { out: '4000 EUR', in: '0.1 BTC' }), tx('2026-04-01', 'Kraken', 'trade', { out: '0.1 BTC', in: '9000 EUR' })];
const usd = [tx('2026-01-10', 'Kraken', 'trade', { out: '10000 EUR', in: '10000 USD' }), tx('2026-06-01', 'Kraken', 'trade', { out: '10000 USD', in: '11500 EUR' })];

const run = (transactions: Transaction[], input: TaxYearInput = {}, more: Parameters<typeof prices>[0] = []) =>
  calculate({ transactions: [...funded('Kraken', 'Bitvavo'), ...transactions], prices: prices(more), taxInputs: { years: { 2026: input } } });
const year = (transactions: Transaction[], input: TaxYearInput = {}, more: Parameters<typeof prices>[0] = []) => run(transactions, input, more).years.find((y) => y.year === 2026)!;
const entries = (lines: FormLine[]) => lines.map((l) => [l.about ? `${l.about.asset} ${l.about.wallet}` : '', l.line, l.entryEur]);

describe('Anlage SO 2026: private sales', () => {
  it('has an entry per coin and platform, amounts in whole euros, a 0 where nothing was sold after a year', () => {
    expect(entries(year([...ethAtKraken, ...ethAtBitvavo]).formLines)).toEqual([
      ['ETH Bitvavo', 'Zeile 46', '1500'],
      ['ETH Bitvavo', 'Zeile 47', '2000'],
      ['ETH Bitvavo', 'Zeile 48', '0'],
      ['ETH Bitvavo', 'Zeile 49', '0'],
      ['ETH Kraken', 'Zeile 46', '2800'],
      ['ETH Kraken', 'Zeile 47', '2001'],
      ['ETH Kraken', 'Zeile 48', '6'],
      ['ETH Kraken', 'Zeile 49', '3000'],
    ]);
  });

  it('a coin sold only after more than a year has no entry; the last line says how much that was', () => {
    const { formLines } = year([...ethAtKraken, ...oldBtc]);
    expect(formLines.map((l) => l.about?.asset)).toEqual(['ETH', 'ETH', 'ETH', 'ETH']);
    expect(textOf(formLines.at(-1)!.explanation)).toContain('Not in the form: €9,000.00');
    expect(year(oldBtc).formLines).toEqual([]);
  });

  it('says where coin and platform go, and what the result is, for which there is no line', () => {
    const { formLines, privateSales } = year([...ethAtKraken, ...ethAtBitvavo]);
    expect(textOf(formLines[0]!.explanation)).toContain('the name of the coin in line 44, the platform in line 45');
    // 2,800.90 − 2,000.40 − 5.10 = 795.40; 1,500 − 2,000 = −500
    expect(privateSales.netEur).toBe('295.4');
    const last = textOf(formLines.at(-1)!.explanation);
    expect(last).toContain('By this calculation it is €295.40');
    expect(last).toContain('exemption limit');
    expect(formLines.slice(0, -1).map((l) => textOf(l.explanation)).join()).not.toContain('exemption limit');
  });

  it('foreign money has lines 53 to 56 with a line for each date; what closes the section stands there', () => {
    const { formLines } = year([...ethAtBitvavo, ...usd]);
    expect(entries(formLines).slice(4)).toEqual([['', 'Zeile 53', '11500'], ['', 'Zeile 54', '10000'], ['', 'Zeile 55', '0'], ['', 'Zeile 56', '1500']]);
    const gain = textOf(formLines.at(-1)!.explanation);
    expect(gain).toContain('in line 51 the acquisition (2026-01-10), in line 52 the sale (2026-06-01)');
    expect(gain).toContain('exemption limit');
    expect(textOf(formLines[3]!.explanation)).not.toContain('exemption limit');
  });

  it('the waiver of the carry-back is line 58', () => {
    expect(textOf(year(ethAtBitvavo, { waiveLossCarryBack: true }).formLines.at(-1)!.explanation)).toContain('line 58');
  });

  it('a text of the result keeps the zeros: the form wants them entered', () => {
    const text = describeResult(run(ethAtBitvavo));
    expect(text).toContain('Zeile 48: ETH, Bitvavo: Summe der Werbungskosten');
    expect(text).toContain('Zeile 49: ETH, Bitvavo: Veräußerungspreise außerhalb der Veräußerungsfrist');
  });
});

describe('Anlage SO 2026: services', () => {
  const reward = [tx('2026-03-01', 'Kraken', 'staking', { in: '1 ETH' })];
  const price = [{ asset: 'ETH', date: '2026-03-01', eur: '400' }];
  const lines = (transactions: Transaction[], input: TaxYearInput) => Object.fromEntries(year(transactions, input, price).formLines.map((l) => [l.line, l.entryEur]));

  it('rewards and their costs, no line for "Ja" and none for the result', () => {
    expect(lines(reward, {})).toEqual({ 'Zeile 14': '400' });
    expect(lines(reward, { servicesCostsEur: '80.20' })).toEqual({ 'Zeile 14': '400', 'Zeile 15': '81' });
    expect(textOf(year(reward, {}, price).formLines[0]!.explanation)).toContain('go into line 15');
  });

  it('other services have a sum and costs of their own', () => {
    expect(lines([], { otherServicesIncomeEur: '300', servicesCostsEur: '20' })).toEqual({ 'Zeile 16': '300', 'Zeile 18': '300', 'Zeile 19': '20' });
  });

  it('one amount of costs for both kinds stands with crypto, and the line says so', () => {
    expect(lines(reward, { otherServicesIncomeEur: '300', servicesCostsEur: '20' })).toEqual({ 'Zeile 14': '400', 'Zeile 15': '20', 'Zeile 16': '300', 'Zeile 18': '300' });
    const costs = year(reward, { otherServicesIncomeEur: '300', servicesCostsEur: '20' }, price).formLines[1]!;
    expect(textOf(costs.explanation)).toContain('goes into line 19 instead of line 15');
  });
});

describe('Anlage SO 2026 of two spouses', () => {
  const together = (a: PersonFigures, b: PersonFigures) => assessJointly({ name: 'Alex', figures: a }, { name: 'Kim', figures: b }).find((y) => y.year === 2026)!;
  const table = ({ formLines }: JointYear) => formLines.map((l) => [l.about ? `${l.about.asset} ${l.about.wallet}` : '', l.line, l.entry]);

  it('every line has a column for each; a coin both sold on the same platform is one entry', () => {
    const y = together(personFigures(run([...ethAtKraken, ...ethAtBitvavo])), personFigures(run([...ethAtBitvavo, ...usd])));
    expect(table(y)).toEqual([
      ['ETH Bitvavo', 'Zeile 46', { a: '1500', b: '1500' }],
      ['ETH Bitvavo', 'Zeile 47', { a: '2000', b: '2000' }],
      ['ETH Bitvavo', 'Zeile 48', { a: '0', b: '0' }],
      ['ETH Bitvavo', 'Zeile 49', { a: '0', b: '0' }],
      ['ETH Kraken', 'Zeile 46', { a: '2800' }],
      ['ETH Kraken', 'Zeile 47', { a: '2001' }],
      ['ETH Kraken', 'Zeile 48', { a: '6' }],
      ['ETH Kraken', 'Zeile 49', { a: '3000' }],
      ['', 'Zeile 53', { b: '11500' }],
      ['', 'Zeile 54', { b: '10000' }],
      ['', 'Zeile 55', { b: '0' }],
      ['', 'Zeile 56', { b: '1500' }],
    ]);
  });

  it('figures taken over before they had the amounts per coin stand as one sum, with a warning', () => {
    const old = personFigures(run([...ethAtKraken, ...ethAtBitvavo]));
    const years = old.years.map(({ sales: { perCoin: _, ...sales }, ...y }) => ({ ...y, sales }));
    const y = together({ ...old, years }, personFigures(run(ethAtBitvavo)));
    expect(table(y).slice(4)).toEqual([['', 'Zeile 46', { a: '4300' }], ['', 'Zeile 47', { a: '4001' }], ['', 'Zeile 48', { a: '6' }]]);
    expect(y.formLines[4]!.explanation[0]).toMatchObject({ kind: 'warning', message: { key: 'joint.noAmountsPerCoin', params: { name: 'Alex' } } });
  });

  it('only the years whose form asks for it carry the amounts per coin', () => {
    const { years } = personFigures(run([tx('2025-02-01', 'Kraken', 'trade', { out: '2000 EUR', in: '1 ETH' }), tx('2025-05-01', 'Kraken', 'trade', { out: '1 ETH', in: '2800 EUR' }), ...ethAtBitvavo]));
    expect(years.map((y) => [y.year, y.sales.perCoin !== undefined])).toEqual(expect.arrayContaining([[2025, false], [2026, true]]));
  });
});
