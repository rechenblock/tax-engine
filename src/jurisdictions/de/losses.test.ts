import { describe, expect, it } from 'vitest';
import { calculate } from '../../engine.js';
import { funded, prices, textOf, tx } from '../../../test/helpers.js';

/** § 10d Abs. 1 EStG: waiving the carry-back "ganz oder teilweise" up to the losses of 2021 (S. 5, 6 a. F.), "insgesamt" since 2022 (S. 6, § 52 Abs. 18b). */
describe('waiving the carry-back of a loss', () => {
  const lossIn = (year: number) => {
    const trade = (date: string, out: string, inn: string) => tx(date, 'X', 'trade', { out, in: inn });
    const r = calculate({
      transactions: [
        ...funded('X'),
        ...[trade(`${year - 1}-02-01`, '1000 EUR', '1 ETH'), trade(`${year - 1}-06-01`, '1 ETH', '3000 EUR')],
        ...[trade(`${year}-02-01`, '1500 EUR', '1 ETH'), trade(`${year}-06-01`, '1 ETH', '1000 EUR')],
      ],
      prices: prices([]),
    });
    const report = r.years.find((y) => y.year === year)!.privateSales;
    return { back: Number(report.losses.carriedBackOutEur), text: textOf(report.explanation) };
  };

  it('of 2021: possible in part, and the explanation says that it calculates only all or nothing', () => {
    const { back, text } = lossIn(2021);
    expect(back).toBe(500);
    expect(text).toContain('could also be limited to an amount named in the application');
  });

  it('of 2022: only completely', () => {
    const { back, text } = lossIn(2022);
    expect(back).toBe(500);
    expect(text).not.toContain('limited to an amount');
  });
});

/** § 23 Abs. 3 S. 7 EStG: a loss is first offset against the other private sales of the same year. */
describe('the loss to declare and carry is that of all private sales of the year', () => {
  const lossOnCoins = [...funded('X'), tx('2024-01-10', 'X', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2024-02-01', 'X', 'trade', { out: '1 ETH', in: '500 EUR' })];
  const sales = (otherPrivateSalesEur?: string) =>
    calculate({ transactions: lossOnCoins, prices: prices([]), taxInputs: otherPrivateSalesEur ? { years: { 2024: { otherPrivateSalesEur } } } : {} }).years[0]!.privateSales;

  it('none where other gains absorb it: −500 € + 3,000 €', () => {
    const s = sales('3000');
    expect(s.losses).toMatchObject({ taxableEur: '2500', remainingEur: '0' });
    expect(textOf(s.explanation)).not.toContain('carried forward');
  });

  it('the whole of it where there is nothing else', () => {
    expect(textOf(sales().explanation)).toContain('Declare the loss of €500.00');
  });

  it('with other losses together: −500 € − 200 €', () => {
    expect(textOf(sales('-200').explanation)).toContain('Declare the loss of €700.00');
  });
});
