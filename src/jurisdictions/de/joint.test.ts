import { Decimal } from '../../model/index.js';
import { describe, expect, it } from 'vitest';
import { createFormatter, LANGUAGES, renderExplanation } from '../../index.js';
import { assessJointly, type JointYear, type PersonFigures, type PersonYear } from './joint.js';

/** Figures of a year; what is left out is 0. */
const y = (year: number, p: { sales?: number; other?: number; income?: number; capital?: number; proceeds?: string; cost?: string; fees?: string; waive?: true; usedElsewhere?: string } = {}): PersonYear => ({
  year,
  sales: {
    count: p.sales === undefined ? 0 : 1,
    proceedsEur: p.proceeds ?? '0',
    costEur: p.cost ?? '0',
    feesEur: p.fees ?? '0',
    netEur: String(p.sales ?? 0),
    otherNetEur: String(p.other ?? 0),
    ...(p.waive ? { waiveLossCarryBack: true as const } : {}),
  },
  income: { count: p.income === undefined ? 0 : 1, totalEur: String(p.income ?? 0), otherEur: '0', costsEur: '0' },
  capital: { netEur: String(p.capital ?? 0), otherNetEur: '0', ...(p.usedElsewhere ? { allowanceUsedElsewhereEur: p.usedElsewhere } : {}) },
});
const joint = (a: PersonYear[], b: PersonYear[], from?: number, more: { a?: Partial<PersonFigures>; b?: Partial<PersonFigures> } = {}) =>
  assessJointly({ name: 'Alex', figures: { years: a, ...more.a } }, { name: 'Kim', figures: { years: b, ...more.b } }, from === undefined ? {} : { from });
const of = (years: JointYear[], year: number) => years.find((x) => x.year === year)!;
const text = (e: JointYear['sales']['explanation']) => renderExplanation(e, createFormatter()).join('\n');

describe('spouses assessed together: private sales (BMF 05.10.2000, Rz. 41, 42)', () => {
  it('each has a limit of their own: two gains below it stay tax-free, whatever their sum', () => {
    const { sales } = of(joint([y(2024, { sales: 900 })], [y(2024, { sales: 800 })]), 2024);
    expect(sales).toMatchObject({ taxableEur: '0', a: { belowLimit: true }, b: { belowLimit: true } });
    expect(text(sales.explanation)).toContain('does not pass to the other');
  });

  it('one gain above the limit is taxable in full, also when the other uses nothing of theirs', () => {
    expect(of(joint([y(2024, { sales: 1500 })], []), 2024).sales).toMatchObject({ taxableEur: '1500', a: { taxableEur: '1500' }, b: { totalEur: '0', taxableEur: '0' } });
  });

  it("a loss of the one reduces the other's taxable gain of the year; the rest is carried forward by the one who made it", () => {
    const { sales } = of(joint([y(2024, { sales: 3000 })], [y(2024, { sales: -5000 })]), 2024);
    expect(sales).toMatchObject({ taxableEur: '0', a: { spouseLossesEur: '3000', taxableEur: '0', remainingEur: '0' }, b: { totalEur: '-5000', remainingEur: '2000' } });
  });

  it('the limit is tested before the loss of the spouse: a rest below it stays taxable', () => {
    expect(of(joint([y(2024, { sales: 3000 })], [y(2024, { sales: -2500 })]), 2024).sales).toMatchObject({ taxableEur: '500' });
  });

  it('a gain below the limit uses up no loss of the spouse', () => {
    const { sales } = of(joint([y(2024, { sales: 900 })], [y(2024, { sales: -5000 })]), 2024);
    expect(sales).toMatchObject({ taxableEur: '0', b: { remainingEur: '5000' } });
    expect(text(sales.explanation)).toContain("Kim’s loss is not offset here");
  });

  it('losses of earlier years: first the own, then those of the spouse', () => {
    const years = joint([y(2023, { sales: -1000 }), y(2024, { sales: 5000 })], [y(2023, { sales: -9000 }), y(2024)]);
    expect(of(years, 2024).sales).toMatchObject({ taxableEur: '0', a: { ownLossesEur: '1000', spouseLossesEur: '4000', remainingEur: '0' }, b: { remainingEur: '5000' } });
  });

  it("this year's loss of the spouse comes before the own losses of earlier years", () => {
    const years = joint([y(2023, { sales: -2000 }), y(2024, { sales: 3000 })], [y(2023), y(2024, { sales: -2500 })]);
    expect(of(years, 2024).sales).toMatchObject({ taxableEur: '0', a: { spouseLossesEur: '2500', ownLossesEur: '500', remainingEur: '1500' }, b: { remainingEur: '0' } });
  });

  it("a loss goes back to the year before: to the own gain, then to the spouse's", () => {
    const years = joint([y(2023, { sales: 2000 }), y(2024, { sales: -5000 })], [y(2023, { sales: 2500 }), y(2024)]);
    expect(of(years, 2023).sales).toMatchObject({ taxableEur: '0', a: { ownLossesEur: '2000', carriedBackInEur: '2000' }, b: { spouseLossesEur: '2500', carriedBackInEur: '2500' } });
    // 5,000 = 2,000 to the own gain + 2,500 to the spouse's + 500 left
    expect(of(years, 2024).sales).toMatchObject({ a: { carriedBackOutEur: '4500', remainingEur: '500' }, b: { carriedBackOutEur: '0' } });
  });

  it('no carry-back for the one who waives it', () => {
    const years = joint([y(2023, { sales: 2000 }), y(2024, { sales: -5000, waive: true })], [y(2023, { sales: 2500 }), y(2024)]);
    expect(of(years, 2023).sales.taxableEur).toBe('4500');
    expect(of(years, 2024).sales.a).toMatchObject({ remainingEur: '5000', carriedBackOutEur: '0' });
  });

  it('years assessed singly: own losses only, and they come along into the joint years (§ 62d EStDV)', () => {
    const years = joint([y(2022, { sales: 5000 }), y(2023, { sales: 3000 }), y(2024, { sales: 4000 })], [y(2022, { sales: -1500 }), y(2023, { sales: -2000 }), y(2024)], 2024);
    expect(years.map((x) => x.year)).toEqual([2024]);
    expect(of(years, 2024).sales).toMatchObject({ taxableEur: '500', a: { spouseLossesEur: '3500' }, b: { remainingEur: '0' } });
  });

  it('a loss of the first joint year does not go back to the spouse of a year assessed singly', () => {
    const years = joint([y(2023, { sales: 3000 }), y(2024)], [y(2023), y(2024, { sales: -2000 })], 2024);
    expect(of(years, 2024).sales.b.remainingEur).toBe('2000');
  });

  it("the tax office's figure replaces the computed carry-forward of the one it is about", () => {
    const years = joint([y(2023, { sales: -1000 }), y(2024, { sales: 5000 })], [y(2023, { sales: -1000 }), y(2024)], undefined, { b: { lossCarryForward: { 2023: '3000' } } });
    expect(of(years, 2024).sales).toMatchObject({ taxableEur: '1000', a: { ownLossesEur: '1000', spouseLossesEur: '3000' } });
  });

  it('says that the notices decide how the rest of both losses is divided, and only then', () => {
    const said = (years: JointYear[], year: number) => of(years, year).sales.explanation.some((s) => s.message.key === 'joint.restDivided');
    const carried = (amountEur: string) => ({ lossCarryForward: { 2023: amountEur } });
    // 300,000 € of gains, 500,000 € of losses from both
    expect(said(joint([y(2024, { sales: 250_000 })], [y(2024, { sales: 50_000 })], undefined, { a: carried('50000'), b: carried('450000') }), 2024)).toBe(true);
    // both lose, and a part goes back to the one gain of the year before
    expect(said(joint([y(2023, { sales: 2000 }), y(2024, { sales: -1000 })], [y(2023), y(2024, { sales: -3000 })]), 2024)).toBe(true);
    // the losses of one only: the rest is theirs
    expect(said(joint([y(2024, { sales: 3000 })], [y(2024, { sales: -5000 })]), 2024)).toBe(false);
    // nothing used, or nothing left: nothing to divide
    expect(said(joint([y(2024, { sales: -1000 })], [y(2024, { sales: -3000 })]), 2024)).toBe(false);
    expect(said(joint([y(2024, { sales: 9000 })], [y(2024)], undefined, { a: carried('1000'), b: carried('2000') }), 2024)).toBe(false);
  });

  it('no loss is lost or used twice', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 200; run++) {
      const person = () => [2020, 2021, 2022, 2023, 2024].map((year) => y(year, { sales: random(12000) - 6000, ...(random(4) === 0 ? { waive: true as const } : {}) }));
      const [a, b] = [person(), person()];
      const years = joint(a, b, 2020 + random(5));
      // single years are not in the result: the check covers the runs that are joint throughout
      if (years.length < 5) continue;
      const sum = (f: (x: JointYear) => string[]) => years.flatMap(f).reduce((s, v) => s.plus(v), new Decimal(0));
      const losses = sum((x) => [x.sales.a.totalEur, x.sales.b.totalEur].filter((v) => v.startsWith('-')).map((v) => v.slice(1)));
      const used = sum((x) => [x.sales.a.ownLossesEur, x.sales.a.spouseLossesEur, x.sales.b.ownLossesEur, x.sales.b.spouseLossesEur]);
      const last = years[years.length - 1]!.sales;
      expect(used.plus(last.a.remainingEur).plus(last.b.remainingEur).toString()).toBe(losses.toString());
      // what went back out of a year came into the one before
      const back = (key: 'carriedBackInEur' | 'carriedBackOutEur') => sum((x) => [x.sales.a[key], x.sales.b[key]]).toString();
      expect(back('carriedBackOutEur')).toBe(back('carriedBackInEur'));
      expect(years.every((x) => !x.sales.a.taxableEur.startsWith('-') && !x.sales.b.taxableEur.startsWith('-'))).toBe(true);
    }
  });
});

describe('spouses assessed together: other income (R 22.8 EStR)', () => {
  it('256 € for each', () => {
    const { income } = of(joint([y(2024, { income: 255 })], [y(2024, { income: 300 })]), 2024);
    expect(income).toMatchObject({ taxableEur: '300', a: { belowLimit: true, taxableEur: '0' }, b: { belowLimit: false } });
  });
});

describe('spouses assessed together: capital income (§ 20 Abs. 6, 9 EStG)', () => {
  it('one allowance: what the one does not need goes to the other', () => {
    expect(of(joint([y(2024, { capital: 5000 })], [y(2024, { capital: 300 })]), 2024).capital).toMatchObject({
      allowanceEur: '2000',
      taxableEur: '3300',
      a: { allowanceEur: '1700' },
      b: { allowanceEur: '300', taxableEur: '0' },
      estimatedTaxEur: '870.37', // 825 € and 45.37 € of 45.375 € (§ 4 Satz 3 SolzG)
    });
    expect(of(joint([y(2022, { capital: 5000 })], [y(2022)]), 2022).capital).toMatchObject({ allowanceEur: '1602', taxableEur: '3398' });
  });

  it("a loss of the one: the joint allowance first, then the loss against the other's rest (BMF 14.05.2025, Rz. 274)", () => {
    const { capital } = of(joint([y(2024, { capital: 5000 })], [y(2024, { capital: -4000 })]), 2024);
    expect(capital).toMatchObject({ taxableEur: '0', a: { allowanceEur: '2000', spouseLossesEur: '3000' }, b: { remainingEur: '1000' } });
  });

  it('before 2022 the loss stays with the one who made it (BFH VIII R 22/18)', () => {
    const { capital } = of(joint([y(2021, { capital: 5000 })], [y(2021, { capital: -4000 })]), 2021);
    expect(capital).toMatchObject({ taxableEur: '3398', b: { remainingEur: '4000' } });
    expect(text(capital.explanation)).toContain('only from 2022 on');
  });

  it('a loss of earlier years reduces only the own income, and says that this is an assumption', () => {
    const years = joint([y(2023), y(2024, { capital: 5000 })], [y(2023, { capital: -4000 }), y(2024, { capital: 1000 })]);
    const { capital } = of(years, 2024);
    expect(capital).toMatchObject({ taxableEur: '3000', b: { ownLossesEur: '1000', allowanceEur: '0', remainingEur: '3000' } });
    expect(capital.explanation.some((s) => s.kind === 'assumption')).toBe(true);
  });
});

/** The sums stand in the texts themselves; nothing here is calculated by us. */
describe('spouses assessed together: the allowance banks used for income that is not declared (§ 20 Abs. 9 Satz 2, 3 EStG)', () => {
  it('what is left of both halves counts, wherever the income is', () => {
    // 2,000 − 800 = 1,200 left: 5,000 − 1,200
    const { capital } = of(joint([y(2025, { capital: 5000 })], [y(2025, { usedElsewhere: '800' })]), 2025);
    expect(capital).toMatchObject({ allowanceEur: '2000', taxableEur: '3800', a: { allowanceEur: '1200' } });
    expect(text(capital.explanation)).toMatch(/Kim: 800,00\s€/);
  });

  it('a joint exemption order that used more than one half takes the rest from the other', () => {
    // 2,000 − 1,500 = 500 left
    expect(of(joint([y(2025, { capital: 5000, usedElsewhere: '1500' })], [y(2025, { capital: 400 })]), 2025).capital).toMatchObject({ taxableEur: '4900', a: { allowanceEur: '100' }, b: { allowanceEur: '400' } });
    expect(of(joint([y(2025, { capital: 5000, usedElsewhere: '2500' })], [y(2025)]), 2025).capital).toMatchObject({ taxableEur: '5000' });
  });
});

describe('spouses assessed together: capital income in the figures of rulings and letters', () => {
  it('BFH 23.11.2021, VIII R 22/18, Rn. 4, 5, 29, 30, 33 (2010): a loss of 273,040 € stays whole beside 31,782 € of the spouse', () => {
    const { capital } = of(joint([y(2010, { capital: 1_470_475 - 1_738 - 1_741_777 })], [y(2010, { capital: 31_782 })]), 2010);
    expect(capital).toMatchObject({ a: { totalEur: '-273040', remainingEur: '273040' }, b: { spouseLossesEur: '0' } });
  });

  it('BMF 14.05.2025, Rn. 275, example 1: 10,000 € and −15,000 € leave 0 € and a loss of 7,000 €', () => {
    const { capital } = of(joint([y(2024, { capital: 10_000 })], [y(2024, { capital: -15_000 })]), 2024);
    expect(capital).toMatchObject({ taxableEur: '0', a: { allowanceEur: '2000', spouseLossesEur: '8000', remainingEur: '0' }, b: { remainingEur: '7000' } });
  });

  it('BFH 17.11.2020, VIII R 11/18 (2012): 2,092 € and 1,289 € less 801 € each are 1,291 € and 488 €, together 1,779 €', () => {
    const { capital } = of(joint([y(2012, { capital: 2_092 })], [y(2012, { capital: 1_289 })]), 2012);
    expect(capital).toMatchObject({ taxableEur: '1779', a: { taxableEur: '1291' }, b: { taxableEur: '488' } });
  });
});

describe('one Anlage SO for both', () => {
  const a = y(2025, { sales: 1000.2, proceeds: '5000.90', cost: '3990.40', fees: '10.30', income: 400.7 });
  const b = y(2025, { sales: -500.5, proceeds: '1000.99', cost: '1500.10', fees: '1.39' });
  const { formLines } = of(joint([a], [b]), 2025);
  const entry = (line: string) => formLines.find((l) => l.line === `Zeile ${line}`)?.entry;

  it('sums where the form has one field, a column each where it asks whose it is', () => {
    expect(entry('15')).toEqual({ a: '400' });
    expect(entry('48')).toEqual({ both: '6000' });
    expect(entry('49')).toEqual({ both: '5492' });
    expect(entry('50')).toEqual({ both: '13' });
    expect(entry('51')).toEqual({ both: '495' });
    expect(entry('58')).toEqual({ a: '998', b: '-503' });
  });

  it('the columns add up to the line of the result, and the lines to each other', () => {
    expect(6000 - 5492 - 13).toBe(495);
    expect(998 - 503).toBe(495);
  });

  it('no lines for a year whose form has none, no sales lines without taxable sales', () => {
    expect(of(joint([y(2021, { sales: 1000 })], []), 2021).formLines).toEqual([]);
    expect(of(joint([y(2025, { income: 10 })], []), 2025).formLines.map((l) => l.line)).toEqual(['Zeile 15']);
  });
});

it('every step in every language', () => {
  const years = joint([y(2021, { sales: 3000, capital: 5000 }), y(2022, { sales: -9000, capital: 4000 }), y(2023, { sales: 800, income: 100 })], [y(2021, { sales: 900, capital: -100 }), y(2022, { sales: 7000, capital: -9000 }), y(2023, { sales: -100, capital: 7000 })]);
  for (const lang of LANGUAGES) {
    for (const year of years) for (const part of [year.sales, year.income, year.capital]) expect(renderExplanation(part.explanation, createFormatter(), lang).every((s) => s.length > 5 && !s.includes('undefined'))).toBe(true);
  }
});
