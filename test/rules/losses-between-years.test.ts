import { describe, expect, it } from 'vitest';
import { assessJointly, calculate, createFormatter, LANGUAGES, personFigures, renderExplanation, type EngineInput, type SpouseInput } from '../../src/index.js';
import { funded, prices, tx } from '../helpers.js';

/*
 * A loss counts once (§ 23 Abs. 3 S. 8, § 10d EStG): either in the year before, or in later ones, or against the spouse's gain
 * of the same year. The figures are worked out in the comments.
 */

/** Of every year named one coin bought and sold again within it, with this gain or loss. */
const history = (results: Record<number, number>) => [
  ...funded('X'),
  ...Object.entries(results).flatMap(([year, result]) => [
    tx(`${year}-02-01`, 'X', 'trade', { out: '5000 EUR', in: '1 ETH' }),
    tx(`${year}-06-01`, 'X', 'trade', { out: '1 ETH', in: `${5000 + result} EUR` }),
  ]),
];
const run = (results: Record<number, number>, more: Partial<EngineInput> = {}) => calculate({ transactions: history(results), prices: prices([]), ...more });
const lossesOf = (...args: Parameters<typeof run>) => Object.fromEntries(run(...args).years.map((y) => [y.year, y.privateSales.losses]));
const taxable = (...args: Parameters<typeof run>) => Object.fromEntries(Object.entries(lossesOf(...args)).map(([year, l]) => [year, Number(l.taxableEur)]));
const notices = (lossCarryForward: Record<number, string>, waived?: number) => ({ taxInputs: { lossCarryForward, ...(waived ? { years: { [waived]: { waiveLossCarryBack: true } } } : {}) } });
const keys = (l: { explanation: { message: { key: string } }[] }) => l.explanation.map((s) => s.message.key);

/** § 10d Abs. 4 S. 2 EStG: what is left is the loss less what was deducted under Abs. 1, the carry-back. */
describe('a loss the notice of the tax office still names did not go back', () => {
  const years = { 2024: 2000, 2025: -300, 2026: 2000 };

  it('300 € of loss, 300 € left at the end of its year: nothing went back, and only 2026 has it', () => {
    // 2024: 2,000 − 0; 2026: 2,000 − 300
    const l = lossesOf(years, notices({ 2025: '300' }));
    expect(taxable(years, notices({ 2025: '300' }))).toEqual({ 2024: 2000, 2025: 0, 2026: 1700 });
    expect(l[2025]).toMatchObject({ carriedBackOutEur: '0', remainingEur: '300' });
    expect(keys(l[2025]!)).toContain('losses.namedByNotice');
    expect(keys(l[2025]!)).not.toContain('losses.noCarryBack');
  });

  it('as with a waiver of the carry-back, whose sentence is then the only one', () => {
    expect(taxable(years, notices({ 2025: '300' }, 2025))).toEqual(taxable(years, notices({ 2025: '300' })));
    expect(keys(lossesOf(years, notices({ 2025: '300' }, 2025))[2025]!)).not.toContain('losses.namedByNotice');
  });

  it('nothing left: all of it went back, as without a notice', () => {
    expect(taxable(years, notices({ 2025: '0' }))).toEqual({ 2024: 1700, 2025: 0, 2026: 2000 });
    expect(taxable(years)).toEqual({ 2024: 1700, 2025: 0, 2026: 2000 });
  });

  it('a part left: the other part went back', () => {
    // 300 − 100 = 200 back: 2,000 − 200; 2026: 2,000 − 100
    expect(taxable(years, notices({ 2025: '100' }))).toEqual({ 2024: 1800, 2025: 0, 2026: 1900 });
  });

  it('what is left of earlier years is named first', () => {
    // 2022: +2,000, 2023: −2,400 (2,000 back, 400 left), 2024: +600 below the limit, 2025: −300: left 700
    const l = lossesOf({ 2022: 2000, 2023: -2400, 2024: 600, 2025: -300 }, notices({ 2025: '700' }));
    expect(l[2022]).toMatchObject({ taxableEur: '0', carriedBackInEur: '2000' });
    expect(l[2025]).toMatchObject({ remainingEur: '700' });
    expect(keys(l[2025]!)).not.toContain('losses.namedByNotice');
  });

  it('also where the notice is that of a later year', () => {
    // the 300 of 2025 are still named at the end of 2026, whose gain of 900 stays below the limit
    expect(taxable({ 2024: 2000, 2025: -300, 2026: 900, 2027: 2000 }, notices({ 2026: '300' }))).toEqual({ 2024: 2000, 2025: 0, 2026: 0, 2027: 1700 });
    // 500 left at the end of 2026 are the loss of 2026 itself, not that of 2025
    expect(taxable({ 2024: 2000, 2025: -300, 2026: -500, 2027: 2000 }, notices({ 2026: '500' }))).toEqual({ 2024: 1700, 2025: 0, 2026: 0, 2027: 1500 });
  });

  it('and gives the same with the notices in between that follow from it', () => {
    const results = { 2024: 2000, 2025: -300, 2026: 900, 2027: 2000 };
    expect(taxable(results, notices({ 2025: '300', 2026: '300' }))).toEqual(taxable(results, notices({ 2026: '300' })));
  });
});

/** § 10d Abs. 4 S. 1 EStG: at the end of every year there is a notice of its own. */
describe('a notice for every year', () => {
  it('the later one does not replace the earlier one', () => {
    const results = { 2023: -1500, 2024: 2000, 2025: -300 };
    // 2,000 − 1,200 of the notice of 2023; the 300 of 2025 are still named at its end, so they did not go back
    expect(taxable(results, notices({ 2023: '1200', 2025: '300' }))[2024]).toBe(800);
    // nothing left at the end of 2025: 2,000 − 1,200 − 300
    expect(taxable(results, notices({ 2023: '1200', 2025: '0' }))[2024]).toBe(500);
    expect(taxable(results, notices({ 2023: '1200' }))[2024]).toBe(500);
  });

  it('each counts from the year after it on', () => {
    const l = lossesOf({ 2023: -1500, 2024: 1100, 2025: 1600 }, notices({ 2023: '1200', 2024: '100' }));
    // 1,200 − 1,100 = 100 left; 1,600 − 100
    expect(l[2024]).toMatchObject({ broughtForwardEur: '1200', usedEur: '1100', remainingEur: '100', taxableEur: '0' });
    expect(l[2025]).toMatchObject({ broughtForwardEur: '100', taxableEur: '1500' });
    expect([l[2024]!, l[2025]!].every((x) => keys(x).includes('losses.official'))).toBe(true);
  });
});

/** § 10d Abs. 1 S. 1 EStG: only what the year itself did not offset goes back; the spouses' year comes first (BMF 05.10.2000, Rz. 42). */
describe('the last year before a joint return', () => {
  const selin = { 2024: 1500, 2025: -700 };
  const emre = (gain: number, from?: number): { spouse: SpouseInput } => ({
    spouse: { myName: 'Selin', name: 'Emre', ...(from ? { from } : {}), figures: personFigures(run({ 2025: gain })) },
  });

  it("does not get back a loss the spouse's gain of the first joint year used up", () => {
    // together 2025: 1,650 − 700 = 950. Nothing is left of the 700, so 2024 stays at 1,500
    const l = lossesOf(selin, emre(1650, 2025));
    expect(l[2024]).toMatchObject({ taxableEur: '1500', carriedBackInEur: '0' });
    expect(l[2025]).toMatchObject({ carriedBackOutEur: '0', usedBySpouseEur: '700', remainingEur: '0' });
    expect(keys(l[2025]!)).toEqual(['joint.spouseLoss', 'losses.estimate']);
  });

  it("gets what the spouse's gain left of it", () => {
    // the gain of 1,200 uses 1,200 of the 2,000; 800 go back to 2024: 1,500 − 800
    const l = lossesOf({ 2024: 1500, 2025: -2000 }, emre(1200, 2025));
    expect(l[2024]).toMatchObject({ taxableEur: '700', carriedBackInEur: '800' });
    expect(l[2025]).toMatchObject({ usedBySpouseEur: '1200', carriedBackOutEur: '800', remainingEur: '0' });
  });

  it('gets all of it where the spouse has no taxable gain, or files alone', () => {
    expect(taxable(selin, emre(900, 2025))[2024]).toBe(800);
    expect(taxable(selin, emre(1650, 2026))[2024]).toBe(800);
    expect(taxable(selin)[2024]).toBe(800);
  });

  it('the one with the gain sees the loss of the other in the own report, too', () => {
    const { years } = run({ 2025: 1650 }, { spouse: { myName: 'Emre', name: 'Selin', from: 2025, figures: personFigures(run(selin)) } });
    expect(years[0]!.privateSales.losses).toMatchObject({ taxableEur: '950', spouseLossesEur: '700', usedEur: '0', carriedBackInEur: '0' });
  });

  it('a loss of a joint year that goes back to the gain of the spouse says so', () => {
    const l = lossesOf({ 2024: 0, 2025: -700 }, { spouse: { myName: 'Selin', name: 'Emre', figures: personFigures(run({ 2024: 1500 })) } });
    expect(l[2025]).toMatchObject({ usedBySpouseEur: '700', carriedBackOutEur: '0', remainingEur: '0' });
    expect(keys(l[2025]!)).toContain('losses.backToSpouse');
  });

  it('the figures for the joint return are those of the own calculation, with or without the spouse', () => {
    const [alone, with_] = [personFigures(run(selin)), personFigures(run(selin, emre(1650, 2025)))];
    expect(with_).toEqual(alone);
    expect(assessJointly({ name: 'Selin', figures: with_ }, { name: 'Emre', figures: personFigures(run({ 2025: 1650 })) }, { from: 2025 })[0]!.sales.taxableEur).toBe('950');
  });

  it('a figure of the spouse that is none is refused, also one in the shape of earlier versions', () => {
    const wrong = { ...emre(1650, 2025).spouse, figures: { years: [], lossCarryForward: { year: 2024, amountEur: '5' } as never } };
    expect(() => run(selin, { spouse: wrong })).toThrow('spouse.figures.lossCarryForward.year is no year');
  });
});

/**
 * What a notice names is left after the spouse's gains took their part, too: in a joint year they use up losses like the own gains do
 * (§ 26b EStG; BMF 05.10.2000, Rz. 42), and what they used cannot have gone back as well.
 */
describe('a notice after years assessed together', () => {
  const withSpouse = (own: Record<number, number>, notice: Record<number, string>, spouse: Record<number, number>, theirNotice: Record<number, string> = {}, from = 2025) =>
    lossesOf(own, { ...notices(notice), spouse: { myName: 'Selin', name: 'Emre', from, figures: personFigures(run(spouse, notices(theirNotice))) } });

  it("a loss the spouse's gain used up before the notice did not go back", () => {
    // 5,000 of loss: 2,000 for the gain of the spouse in 2025, 3,000 left at its end. Nothing went back into 2023
    const l = withSpouse({ 2023: 5000, 2024: -5000, 2026: 3000 }, { 2025: '3000' }, { 2025: 2000 });
    expect(l[2023]).toMatchObject({ taxableEur: '5000', carriedBackInEur: '0' });
    expect(l[2024]).toMatchObject({ carriedBackOutEur: '0', remainingEur: '5000' });
    expect(l[2025]?.remainingEur ?? l[2026]!.broughtForwardEur).toBe('3000');
    expect(l[2026]).toMatchObject({ usedEur: '3000', taxableEur: '0' });
    expect(keys(l[2024]!)).toContain('losses.namedByNotice');
    expect(keys(l[2026]!)).not.toContain('losses.noticeDiffers');
  });

  it("only what the spouse's own losses leave of that gain", () => {
    // Emre: 2024 −500, 2025 +2,000, of which 1,500 are left for the losses of Selin: 3,000 + 1,500 = 4,500 stayed, 500 went back
    const l = withSpouse({ 2023: 5000, 2024: -5000, 2026: 3000 }, { 2025: '3000' }, { 2024: -500, 2025: 2000 });
    expect(l[2023]).toMatchObject({ taxableEur: '4500', carriedBackInEur: '500' });
    expect(l[2024]).toMatchObject({ carriedBackOutEur: '500', remainingEur: '4500' });
  });

  it("an own gain that the spouse's loss of that year took used up no own loss", () => {
    // 2025: Selin +2,000, Emre −2,000. The 3,000 left at its end are all that stayed of the 5,000: 2,000 went back
    const l = withSpouse({ 2023: 5000, 2024: -5000, 2025: 2000 }, { 2025: '3000' }, { 2025: -2000 });
    expect(l[2023]).toMatchObject({ taxableEur: '3000', carriedBackInEur: '2000' });
    expect(l[2025]).toMatchObject({ spouseLossesEur: '2000', usedEur: '0', remainingEur: '3000' });
    expect(keys(l[2025]!)).not.toContain('losses.noticeDiffers');
  });

  it('a loss that would have gone back to the gain of the spouse is named, too', () => {
    // together from 2024: the 700 of 2025 are still left at its end, so the 1,500 of Emre in 2024 stay
    const l = withSpouse({ 2024: 0, 2025: -700 }, { 2025: '700' }, { 2024: 1500 }, {}, 2024);
    expect(l[2025]).toMatchObject({ remainingEur: '700', carriedBackOutEur: '0' });
    expect(l[2025]!.usedBySpouseEur).toBeUndefined();
    expect(keys(l[2025]!)).toContain('losses.namedByNotice');
    expect(keys(l[2025]!)).not.toContain('losses.noCarryBack');
  });

  it('is the same in the joint return', () => {
    const [selin, emre] = [run({ 2023: 5000, 2024: -5000, 2026: 3000 }, notices({ 2025: '3000' })), run({ 2025: 2000 })].map((r) => personFigures(r));
    const years = assessJointly({ name: 'Selin', figures: selin! }, { name: 'Emre', figures: emre! }, { from: 2025 });
    expect(years.map((y) => [y.year, y.sales.taxableEur])).toEqual([[2025, '0'], [2026, '0']]);
    expect(assessJointly({ name: 'Emre', figures: emre! }, { name: 'Selin', figures: selin! }, { from: 2025 }).map((y) => y.sales.taxableEur)).toEqual(['0', '0']);
  });
});

it('every sentence in every language', () => {
  const results = [
    run({ 2024: 2000, 2025: -300 }, notices({ 2025: '300' })),
    run({ 2024: 1500, 2025: -2000 }, { spouse: { myName: 'A', name: 'B', from: 2025, figures: personFigures(run({ 2025: 1200 })) } }),
    run({ 2024: 0, 2025: -700 }, { spouse: { myName: 'A', name: 'B', figures: personFigures(run({ 2024: 1500 })) } }),
    run({ 2025: 1650 }, { spouse: { myName: 'A', name: 'B', figures: personFigures(run({ 2025: -700 })) } }),
  ];
  const seen = new Set<string>();
  for (const { years } of results) {
    for (const { privateSales: { losses } } of years) {
      keys(losses).forEach((k) => seen.add(k));
      for (const lang of LANGUAGES) expect(renderExplanation(losses.explanation, createFormatter(), lang).every((s) => s.length > 5 && !s.includes('undefined'))).toBe(true);
    }
  }
  expect([...seen]).toEqual(expect.arrayContaining(['losses.namedByNotice', 'losses.backToSpouse', 'joint.spouseLoss', 'losses.taxable']));
});
