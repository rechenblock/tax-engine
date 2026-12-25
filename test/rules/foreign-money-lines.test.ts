import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { assessJointly, personFigures } from '../../src/jurisdictions/de/index.js';
import { funded, prices, textOf, tx } from '../helpers.js';

/**
 * Anlage SO keeps crypto assets and "Andere Wirtschaftsgüter" apart. Anleitung 2024, lines 41 to 55: "In den Zeilen 48 bis
 * 55 machen Sie Angaben zu Veräußerungen von anderen Wirtschaftsgütern … (z. B. Fremdwährungen usw.)."
 */
const usd = (year = 2024) => [tx(`${year}-01-10`, 'X', 'trade', { out: '10000 EUR', in: '10000 USD' }), tx(`${year}-06-01`, 'X', 'trade', { out: '10000 USD', in: '11500 EUR' })];
const eth = (year = 2024) => [tx(`${year}-02-01`, 'X', 'trade', { out: '2000 EUR', in: '1 ETH' }), tx(`${year}-05-01`, 'X', 'trade', { out: '1 ETH', in: '2800 EUR' })];
const run = (transactions: Transaction[]) => calculate({ transactions: [...funded('X'), ...transactions], prices: prices([]) });
const lines = (transactions: Transaction[], year = 2024) => Object.fromEntries(run(transactions).years.find((y) => y.year === year)!.formLines.map((l) => [l.line, l.entryEur]));

describe('foreign money in Anlage SO', () => {
  it('has lines of its own; the attribution adds both', () => {
    expect(lines([...usd(), ...eth()])).toEqual({
      'Zeile 44': '2800', 'Zeile 45': '2000', 'Zeile 46': '0', 'Zeile 47': '800',
      'Zeile 50': '11500', 'Zeile 51': '10000', 'Zeile 52': '0', 'Zeile 53': '1500',
      'Zeile 54': '2300',
    });
  });

  it('2025: lines 54 to 57', () => {
    expect(lines([...usd(2025), ...eth(2025)], 2025)).toMatchObject({ 'Zeile 51': '800', 'Zeile 57': '1500', 'Zeile 58': '2300' });
  });

  it('alone it leaves the crypto lines out, crypto alone the other ones', () => {
    expect(lines(usd())).toEqual({ 'Zeile 50': '11500', 'Zeile 51': '10000', 'Zeile 52': '0', 'Zeile 53': '1500', 'Zeile 54': '1500' });
    expect(Object.keys(lines(eth()))).toEqual(['Zeile 44', 'Zeile 45', 'Zeile 46', 'Zeile 47', 'Zeile 54']);
  });

  it('the exemption limit and the tax stay on the sum of both', () => {
    const { privateSales: s } = run([...usd(), ...eth()]).years[0]!;
    expect(s).toMatchObject({ netEur: '2300', foreignMoney: { count: 1, proceedsEur: '11500', costEur: '10000', feesEur: '0', netEur: '1500' }, freigrenze: { taxableEur: '2300' } });
    expect(run(eth()).years[0]!.privateSales).not.toHaveProperty('foreignMoney');
  });

  it('says what to write as the kind of asset, with the dates of these sales only', () => {
    const gain = run([...usd(), ...eth()]).years[0]!.formLines.find((l) => l.line === 'Zeile 53')!;
    expect(textOf(gain.explanation)).toContain('In line 48 write e.g. “Fremdwährung USD laut Anlage”. Line 49 takes one date each: 2024-01-10 and 2024-06-01.');
  });

  it('a crypto short sale stays in the crypto lines', () => {
    const short = [tx('2024-02-01', 'X', 'margin-trade', { out: '1 ETH', in: '2800 EUR' }), tx('2024-05-01', 'X', 'margin-trade', { out: '2000 EUR', in: '1 ETH' })];
    expect(lines(short)).toMatchObject({ 'Zeile 47': '800', 'Zeile 54': '800' });
  });
});

describe('foreign money in a joint return', () => {
  const both = (a: Transaction[], b: Transaction[]) =>
    Object.fromEntries(assessJointly({ name: 'A', figures: personFigures(run(a)) }, { name: 'B', figures: personFigures(run(b)) })[0]!.formLines.map((l) => [l.line, l.entry]));

  it('one has crypto, the other money: each block has its own lines, the attribution a column for each', () => {
    expect(both(eth(), usd())).toEqual({
      'Zeile 44': { both: '2800' }, 'Zeile 45': { both: '2000' }, 'Zeile 46': { both: '0' }, 'Zeile 47': { both: '800' },
      'Zeile 50': { both: '11500' }, 'Zeile 51': { both: '10000' }, 'Zeile 52': { both: '0' }, 'Zeile 53': { both: '1500' },
      'Zeile 54': { a: '800', b: '1500' },
    });
  });

  it('both in one person', () => {
    expect(both([...eth(), ...usd()], eth())).toMatchObject({ 'Zeile 47': { both: '1600' }, 'Zeile 53': { both: '1500' }, 'Zeile 54': { a: '2300', b: '800' } });
  });
});
