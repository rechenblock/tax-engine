import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { assessJointly, personFigures } from '../../src/jurisdictions/de/index.js';
import type { TaxYearInput } from '../../src/types.js';
import { funded, prices, textOf, tx } from '../helpers.js';

/**
 * Gold, jewellery and other assets sold within a year belong into the same section of Anlage SO as foreign money, "Andere
 * Wirtschaftsgüter" (2025: lines 52 to 57), and their result into the attribution: line 58 of the form is "Zurechnung der
 * Beträge aus den Zeilen 51 und 57". The user enters the result only, so that is the line that can be filled in.
 */
const eth = (year: number, paid = '1300', got = '1750') => [tx(`${year}-02-01`, 'X', 'trade', { out: `${paid} EUR`, in: '1 ETH' }), tx(`${year}-05-01`, 'X', 'trade', { out: '1 ETH', in: `${got} EUR` })];
const usd = (year: number) => [tx(`${year}-01-10`, 'X', 'trade', { out: '10000 EUR', in: '10000 USD' }), tx(`${year}-06-01`, 'X', 'trade', { out: '10000 USD', in: '11500 EUR' })];
const run = (transactions: Transaction[], year: number, input: TaxYearInput) => calculate({ transactions: [...funded('X'), ...transactions], prices: prices([]), taxInputs: { years: { [year]: input } } });
const lines = (transactions: Transaction[], year: number, input: TaxYearInput) => run(transactions, year, input).years.find((y) => y.year === year)!.formLines;
const entries = (...of: Parameters<typeof lines>) => Object.fromEntries(lines(...of).map((l) => [l.line, l.entryEur]));

describe('other private sales the user entered, in Anlage SO', () => {
  it('stand in the result of the other assets, and the attribution adds them', () => {
    expect(entries(eth(2025), 2025, { otherPrivateSalesEur: '700' })).toEqual({ 'Zeile 48': '1750', 'Zeile 49': '1300', 'Zeile 50': '0', 'Zeile 51': '450', 'Zeile 57': '700', 'Zeile 58': '1150' });
    expect(entries(eth(2024), 2024, { otherPrivateSalesEur: '700' })).toMatchObject({ 'Zeile 47': '450', 'Zeile 53': '700', 'Zeile 54': '1150' });
  });

  it('a loss reduces the attribution, and is rounded in favour of the user', () => {
    expect(entries(eth(2025), 2025, { otherPrivateSalesEur: '-1250.40' })).toMatchObject({ 'Zeile 51': '450', 'Zeile 57': '-1251', 'Zeile 58': '-801' });
    expect(lines(eth(2025), 2025, { otherPrivateSalesEur: '-1250.40' }).at(-1)).toMatchObject({ valueEur: '-800.4' });
    expect(entries(eth(2025), 2025, { otherPrivateSalesEur: '333.99' })).toMatchObject({ 'Zeile 57': '333', 'Zeile 58': '783' });
  });

  it('a year with nothing else has these two lines', () => {
    expect(entries([], 2025, { otherPrivateSalesEur: '1500' })).toEqual({ 'Zeile 57': '1500', 'Zeile 58': '1500' });
    expect(entries([], 2026, { otherPrivateSalesEur: '1500' })).toEqual({ 'Zeile 56': '1500' });
    // until 2022 there are no lines for it
    expect(lines([], 2022, { otherPrivateSalesEur: '1500' })).toEqual([]);
  });

  it('with foreign money both are in one section', () => {
    expect(entries([...eth(2025), ...usd(2025)], 2025, { otherPrivateSalesEur: '700' })).toMatchObject({ 'Zeile 54': '11500', 'Zeile 55': '10000', 'Zeile 56': '0', 'Zeile 57': '2200', 'Zeile 58': '2650' });
    expect(entries([...eth(2026), ...usd(2026)], 2026, { otherPrivateSalesEur: '700' })).toMatchObject({ 'Zeile 53': '11500', 'Zeile 56': '2200' });
  });

  it('2026: their result has a line, that of the coins has none', () => {
    const form = lines(eth(2026), 2026, { otherPrivateSalesEur: '700' });
    expect(form.map((l) => [l.about?.asset ?? '', l.line, l.entryEur])).toEqual([['ETH', 'Zeile 46', '1750'], ['ETH', 'Zeile 47', '1300'], ['ETH', 'Zeile 48', '0'], ['ETH', 'Zeile 49', '0'], ['', 'Zeile 56', '700']]);
    // what closes the section stands with the last line
    expect(textOf(form.at(-1)!.explanation)).toContain('exemption limit');
    expect(textOf(form.at(-2)!.explanation)).not.toContain('exemption limit');
  });

  it('says that the rest comes from the user’s papers, and that land has a section of its own', () => {
    const [gain, allocation] = lines([], 2025, { otherPrivateSalesEur: '1500' });
    const said = textOf(gain!.explanation);
    expect(said).toContain('your own entry of other private sales, €1,500.00');
    expect(said).toContain('lines 52 to 56');
    expect(said).toContain('“Grundstücke und grundstücksgleiche Rechte”');
    expect(gain!.explanation.find((s) => s.kind === 'assumption')?.message.key).toBe('form.otherSalesLand');
    // the sentence names its line: notes on the form stand together, away from the lines they came from
    expect(gain!.explanation.find((s) => s.message.key === 'form.otherSales')?.message.params).toMatchObject({ line: gain!.line.replace('Zeile ', '') });
    expect(textOf(allocation!.explanation)).toContain('Same amount as line 57');
    expect(textOf(lines(eth(2025), 2025, { otherPrivateSalesEur: '700' }).at(-1)!.explanation)).toContain('Line 51 plus line 57');
  });

  it('nothing changes for whoever entered nothing', () => {
    expect(entries(eth(2025), 2025, {})).toEqual({ 'Zeile 48': '1750', 'Zeile 49': '1300', 'Zeile 50': '0', 'Zeile 51': '450', 'Zeile 58': '450' });
    expect(entries(eth(2025), 2025, { otherPrivateSalesEur: '0' })).toEqual(entries(eth(2025), 2025, {}));
  });
});

describe('other private sales in a joint return', () => {
  type Side = [Transaction[], TaxYearInput];
  const joint = (year: number, a: Side, b: Side) =>
    assessJointly({ name: 'Kim', figures: personFigures(run(a[0], year, a[1])) }, { name: 'Alex', figures: personFigures(run(b[0], year, b[1])) }).find((y) => y.year === year)!;
  const form = (...of: Parameters<typeof joint>) => Object.fromEntries(joint(...of).formLines.map((l) => [l.line, l.entry]));

  it('one field for the result of both, a column for each in the attribution', () => {
    expect(form(2025, [eth(2025), { otherPrivateSalesEur: '700' }], [eth(2025), {}])).toMatchObject({ 'Zeile 51': { both: '900' }, 'Zeile 57': { both: '700' }, 'Zeile 58': { a: '1150', b: '450' } });
    expect(form(2025, [eth(2025), {}], [[], { otherPrivateSalesEur: '-1200.10' }])).toMatchObject({ 'Zeile 57': { both: '-1201' }, 'Zeile 58': { a: '450', b: '-1201' } });
    expect(form(2025, [[], { otherPrivateSalesEur: '700' }], [[], { otherPrivateSalesEur: '500' }])).toEqual({ 'Zeile 57': { both: '1200' }, 'Zeile 58': { a: '700', b: '500' } });
    expect(form(2025, [usd(2025), { otherPrivateSalesEur: '700' }], [[], {}])).toMatchObject({ 'Zeile 54': { both: '11500' }, 'Zeile 57': { both: '2200' }, 'Zeile 58': { a: '2200' } });
  });

  it('2026: a column for each', () => {
    expect(form(2026, [eth(2026), { otherPrivateSalesEur: '700' }], [[], { otherPrivateSalesEur: '-90' }])).toMatchObject({ 'Zeile 46': { a: '1750' }, 'Zeile 56': { a: '700', b: '-90' } });
    expect(form(2026, [usd(2026), { otherPrivateSalesEur: '700' }], [[], { otherPrivateSalesEur: '-90' }])).toMatchObject({ 'Zeile 53': { a: '11500' }, 'Zeile 56': { a: '2200', b: '-90' } });
  });

  it('names whose entry it is, and the columns are those of each one’s own form', () => {
    const y = joint(2025, [eth(2025), { otherPrivateSalesEur: '700' }], [[], { otherPrivateSalesEur: '-90' }]);
    const said = textOf(y.formLines.find((l) => l.line === 'Zeile 57')!.explanation);
    expect(said).toContain('Kim’s own entry of other private sales, €700.00');
    expect(said).toContain('Alex’s own entry of other private sales, -€90.00');
  });
});
