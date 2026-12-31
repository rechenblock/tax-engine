import { describe, expect, it } from 'vitest';
import { assessJointly, calculate, createFormatter, LANGUAGES, personFigures, renderExplanation, type SpouseInput, type TaxYearInput } from '../../src/index.js';
import { prices, tx } from '../helpers.js';

/**
 * From what each spouse enters to the joint return. § 20 Abs. 9 Satz 2, 3 EStG: one allowance for both, half each, what one
 * does not need goes to the other. A joint exemption order also covers accounts in the name of one of them (BMF
 * 14.05.2025, Rn. 231), so the banks of one can have used more than that one's half.
 */
const taxable = (year: number, a: TaxYearInput, b: TaxYearInput) => {
  const person = (name: string, entered: TaxYearInput) => ({ name, figures: personFigures(calculate({ transactions: [], prices: prices([]), taxInputs: { years: { [year]: entered } } })) });
  return [
    [person('A', a), person('B', b)],
    [person('B', b), person('A', a)],
  ].map(([first, second]) => assessJointly(first!, second!).find((y) => y.year === year)!.capital.taxableEur);
};

describe('the allowance banks used, from the figures each spouse enters', () => {
  it('counts for the couple when it is the only thing one of them entered', () => {
    // 2,000 − 900 = 1,100 left: 3,000 − 1,100
    expect(taxable(2025, { allowanceUsedElsewhereEur: '900' }, { otherCapitalIncomeEur: '3000' })).toEqual(['1900', '1900']);
    // the same, whatever else that one has: here income from services
    expect(taxable(2025, { allowanceUsedElsewhereEur: '900', otherServicesIncomeEur: '1' }, { otherCapitalIncomeEur: '3000' })).toEqual(['1900', '1900']);
  });

  it('beyond the half of one it comes off the half of the other', () => {
    // 2,000 − 1,500 = 500 left: 3,000 − 500
    expect(taxable(2025, { allowanceUsedElsewhereEur: '1500' }, { otherCapitalIncomeEur: '3000' })).toEqual(['2500', '2500']);
    expect(taxable(2025, { allowanceUsedElsewhereEur: '2000' }, { otherCapitalIncomeEur: '3000' })).toEqual(['3000', '3000']);
    // 1,602 € until 2022: 1,602 − 900 = 702 left; from 2023 2,000 − 900 = 1,100
    expect(taxable(2022, { allowanceUsedElsewhereEur: '900' }, { otherCapitalIncomeEur: '3000' })).toEqual(['2298', '2298']);
    expect(taxable(2023, { allowanceUsedElsewhereEur: '900' }, { otherCapitalIncomeEur: '3000' })).toEqual(['1900', '1900']);
  });

  it('of one person alone it is still no more than all of the allowance', () => {
    const { capitalIncome } = calculate({ transactions: [], prices: prices([]), taxInputs: { years: { 2025: { otherCapitalIncomeEur: '3000', allowanceUsedElsewhereEur: '1500' } } } }).years[0]!;
    expect(capitalIncome).toMatchObject({ allowanceUsedElsewhereEur: '1000', allowanceUsedEur: '0', taxableEur: '3000' });
  });
});

/**
 * Anlage KAP, "In Anspruch genommener Sparer-Pauschbetrag, der auf die … nicht erklärten Kapitalerträge entfällt". Help of Mein ELSTER
 * for 2025 (2026: line 14): "Bei zusammen veranlagten Personen müssen Sie in den Fällen, in denen die andere Person keine Anlage KAP
 * abgegeben hat, den von Beiden in Anspruch genommenen Sparer-Pauschbetrag in Zeile 17 eintragen".
 */
describe('the line of the Anlage KAP for the allowance banks used, in a joint return', () => {
  const person = (year: number, entered: TaxYearInput, profit = 0) => ({
    transactions: profit > 0 ? [tx(`${year}-03-01`, 'Futures', 'derivative-profit', { in: `${profit} EUR` })] : [],
    prices: prices([]),
    taxInputs: { years: { [year]: entered } },
  });
  const spouse = (year: number, entered: TaxYearInput, { profit = 0, from }: { profit?: number; from?: number } = {}): SpouseInput => ({
    myName: 'Alex',
    name: 'Kim',
    ...(from ? { from } : {}),
    figures: personFigures(calculate(person(year, entered, profit))),
  });
  const line = (year: number, entered: TaxYearInput, kim?: SpouseInput) => {
    const { capitalIncome } = calculate({ ...person(year, entered, 3000), ...(kim ? { spouse: kim } : {}) }).years.find((y) => y.year === year)!;
    const [first] = capitalIncome.formLines;
    return { no: first!.line, entry: first!.entryEur, keys: first!.explanation.map((s) => `${s.kind} ${s.message.key}`), first: first!, capitalIncome };
  };
  const used = (allowanceUsedElsewhereEur: string, more: TaxYearInput = {}): TaxYearInput => ({ allowanceUsedElsewhereEur, ...more });

  it('takes the amounts of both where the spouse has no capital income to declare', () => {
    // 800 + 700
    const alone = line(2025, used('800'), spouse(2025, used('700')));
    expect([alone.no, alone.entry]).toEqual(['Zeile 17', '1500']);
    expect(alone.keys).toEqual(['fact kap.allowanceLine', 'fact kap.allowanceEntered', 'assumption kap.allowanceBoth']);
    expect(line(2026, used('800'), spouse(2026, used('700')))).toMatchObject({ no: 'Zeile 14', entry: '1500' });
    // the own half is still what the estimate of one person takes
    expect(alone.capitalIncome).toMatchObject({ allowanceUsedElsewhereEur: '800', allowanceUsedEur: '200', taxableEur: '2800' });
  });

  it('and only the own amount where the spouse has an Anlage KAP, too', () => {
    const each = line(2025, used('800'), spouse(2025, used('700'), { profit: 500 }));
    expect([each.entry, each.keys]).toEqual(['800', ['fact kap.allowanceLine', 'fact kap.allowanceEntered', 'fact kap.allowanceEach']]);
    expect(line(2025, used('800'), spouse(2025, used('700', { otherCapitalIncomeEur: '40' }))).entry).toBe('800');
  });

  it('with a joint exemption order one can have used more than a half; both together never more than all of it', () => {
    expect(line(2025, used('1500'), spouse(2025, {})).entry).toBe('1500');
    expect(line(2025, used('1500'), spouse(2025, used('700'))).entry).toBe('2000');
    expect(line(2025, used('1500'), spouse(2025, {}, { profit: 500 })).entry).toBe('1500');
  });

  it('nothing entered for oneself, something for the spouse: it is in the line, and the missing figure stays an assumption', () => {
    const { entry, keys } = line(2025, {}, spouse(2025, used('700')));
    expect([entry, keys]).toEqual(['700', ['fact kap.allowanceLine', 'assumption kap.allowanceAssumed', 'assumption kap.allowanceBoth']]);
  });

  it('a year before the joint ones, or no spouse known: the own amount, at most that of one person, and the text says what a joint return needs', () => {
    expect(line(2025, used('800'), spouse(2025, used('700'), { from: 2026 })).entry).toBe('800');
    const single = line(2025, used('1500'));
    expect([single.entry, single.keys]).toEqual(['1000', ['fact kap.allowanceLine', 'fact kap.allowanceEntered', 'warning kap.allowanceOverOne']]);
    const text = (l: typeof single) => renderExplanation(l.first.explanation, createFormatter(), 'en').join(' ');
    expect(text(line(2025, used('800')))).toContain('In a joint return where only one of you files an Anlage KAP, it takes the amounts of both.');
    expect(text(line(2025, used('800'), spouse(2025, used('700'))))).not.toContain('where only one of you');
  });

  it('the joint return names the line and the amount where only one has capital income', () => {
    const joint = (kim: TaxYearInput, profit = 0) => {
      const [a, b] = [calculate(person(2025, used('800'), 3000)), calculate(person(2025, kim, profit))].map((r) => personFigures(r));
      return assessJointly({ name: 'Alex', figures: a! }, { name: 'Kim', figures: b! })[0]!.capital;
    };
    const one = joint(used('700'));
    // 3,000 − (2,000 − 1,500) = 2,500
    expect(one.taxableEur).toBe('2500');
    expect(one.explanation.find((s) => s.message.key === 'joint.kapAllowance')?.message.params).toEqual({ name: 'Alex', spouse: 'Kim', line: '17', amount: '1500' });
    expect(joint(used('700'), 500).explanation.some((s) => s.message.key === 'joint.kapAllowance')).toBe(false);
  });

  it('every sentence in every language', () => {
    const steps = [line(2025, used('800'), spouse(2025, used('700'))), line(2025, {}, spouse(2025, used('700'), { profit: 5 })), line(2025, used('1500')), line(2025, {})].flatMap((l) => l.first.explanation);
    for (const lang of LANGUAGES) expect(renderExplanation(steps, createFormatter(), lang).every((s) => s.length > 5 && !s.includes('undefined'))).toBe(true);
  });
});
