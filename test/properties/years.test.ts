import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { assessJointly, personFigures } from '../../src/jurisdictions/de/joint.js';
import { Decimal, type Transaction } from '../../src/model/index.js';
import type { EngineResult, SpouseInput, TaxInputs, TaxYearInput } from '../../src/types.js';
import { prices, tx } from '../helpers.js';
import { random } from './random-history.js';
import { taxedYears, type PersonResults, type YearResults } from './reference-years.js';

/*
 * What is taxable of each year, against a second calculation (reference-years.ts): random results around the limits,
 * years without any, figures entered by the user, losses that go back and forward, a notice of the tax office, one
 * person or two assessed together from some year on. The transactions are as plain as they can be: what matters here
 * is what comes after the sales.
 */

const FIRST = 2019;
const LAST = 2026;
const SEEDS = Array.from({ length: 300 }, (_, i) => 77 + i * 6151);

interface Person {
  transactions: Transaction[];
  inputs: TaxInputs;
  /** What the years come to, for the second calculation. */
  results: PersonResults;
}

function person(seed: number): Person {
  const rnd = random(seed);
  const bankRnd = random(seed + 1_000_003);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const cents = (max: number) => new Decimal(rnd() * max).toDecimalPlaces(2);
  /** Amounts at a limit, one cent beside it, or anywhere. */
  const around = (limits: number[], max: number) => (rnd() < 0.5 ? new Decimal(pick(limits)).plus(pick(['-0.01', '0', '0.01'])) : cents(max));
  const signed = (limits: number[], max: number) => {
    const op = rnd();
    return op < 0.15 ? new Decimal(0) : op < 0.5 ? around(limits, max).negated() : around(limits, max);
  };
  /** `x` as two parts, the second entered by the user. */
  const split = (x: Decimal): [Decimal, Decimal | undefined] => {
    if (rnd() < 0.6) return [x, undefined];
    const own = signed([1000], 3000);
    return [own, x.minus(own)];
  };

  const transactions: Transaction[] = [];
  const years: Record<number, TaxYearInput> = {};
  const results: YearResults[] = [];
  for (let year = FIRST; year <= LAST; year++) {
    const usedByBanks = bankRnd() < 0.4 ? new Decimal(bankRnd() * 2000).toDecimalPlaces(2) : new Decimal(0);
    const input: TaxYearInput = usedByBanks.isZero() ? {} : { allowanceUsedElsewhereEur: usedByBanks.toFixed() };
    // a year with nothing in it, but perhaps a bank that used the allowance
    if (rnd() < 0.2) {
      if (usedByBanks.isZero()) continue;
      years[year] = input;
      results.push({ year, sales: new Decimal(0), waived: false, income: new Decimal(0), capital: new Decimal(0), usedByBanks });
      continue;
    }
    const [sales, otherSales] = split(signed([600, 1000, 2000], 6000));
    const [income, otherIncome] = split(around([256], 700));
    const [capital, otherCapital] = split(signed([801, 1000, 1602, 2000], 5000));
    if (!sales.isZero()) {
      const cost = sales.isNegative() ? sales.negated().plus(500) : new Decimal(500);
      transactions.push(tx(`${year}-03-01`, 'Exchange', 'trade', { out: `${cost.toFixed()} EUR`, in: '1 ETH' }));
      transactions.push(tx(`${year}-05-01`, 'Exchange', 'trade', { out: '1 ETH', in: `${cost.plus(sales).toFixed()} EUR` }));
    }
    if (otherSales) input.otherPrivateSalesEur = otherSales.toFixed();
    // a reward cannot be negative: what is missing are costs
    const reward = Decimal.max(0, income);
    if (reward.greaterThan(0)) transactions.push(tx(`${year}-06-01`, 'Wallet', 'staking', { in: `${reward.toFixed()} SOL` }));
    const rest = income.plus(otherIncome ?? 0).minus(reward);
    const costs = rnd() < 0.3 ? cents(200) : new Decimal(0);
    if (rest.plus(costs).greaterThan(0)) input.otherServicesIncomeEur = rest.plus(costs).toFixed();
    const allCosts = rest.plus(costs).isNegative() ? rest.negated() : costs;
    if (allCosts.greaterThan(0)) input.servicesCostsEur = allCosts.toFixed();
    if (!capital.isZero()) {
      const amount = `${capital.abs().toFixed()} EUR`;
      transactions.push(capital.isNegative() ? tx(`${year}-07-01`, 'Broker', 'derivative-loss', { out: amount }) : tx(`${year}-07-01`, 'Broker', 'derivative-profit', { in: amount }));
    }
    if (otherCapital) input.otherCapitalIncomeEur = otherCapital.toFixed();
    if (rnd() < 0.2) input.waiveLossCarryBack = true;
    years[year] = input;
    results.push({
      year,
      sales: sales.plus(otherSales ?? 0),
      waived: input.waiveLossCarryBack === true,
      income: income.plus(otherIncome ?? 0),
      capital: capital.plus(otherCapital ?? 0),
      usedByBanks,
    });
  }
  // none, one, or one for several years, as whoever makes a loss every year gets them
  const amounts = new Map(rnd() < 0.5 ? Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => [FIRST - 1 + Math.floor(rnd() * 7), cents(4000)] as const) : []);
  const notices = [...amounts].map(([year, amount]) => ({ year, amount }));
  return {
    transactions,
    inputs: { years, ...(notices.length > 0 ? { lossCarryForward: Object.fromEntries(notices.map((n) => [n.year, n.amount.toFixed()])) } : {}) },
    results: { years: results, notices },
  };
}

const euro = prices(Array.from({ length: LAST - FIRST + 1 }, (_, i) => ({ asset: 'SOL', date: `${FIRST + i}-06-01`, eur: '1' })));
const calculated = (p: Person, spouse?: SpouseInput): EngineResult => calculate({ transactions: p.transactions, prices: euro, taxInputs: p.inputs, ...(spouse ? { spouse } : {}) });
/** A year in which nothing happened is in no result. */
const isEmpty = (y: YearResults) => y.sales.isZero() && y.income.isZero() && y.capital.isZero();
const show = (figures: Record<string, Decimal | string>) => Object.entries(figures).map(([k, v]) => `${k} ${new Decimal(v).toFixed()}`).join(', ');

describe('what is taxable of every year, calculated twice', () => {
  it('the random years hold what they are made for', () => {
    const results = SEEDS.map((seed) => calculated(person(seed)));
    const count = (f: (y: EngineResult['years'][number]) => boolean) => results.flatMap((r) => r.years).filter(f).length;
    expect(count((y) => y.privateSales.totalNetEur === '1000' || y.privateSales.totalNetEur === '600')).toBeGreaterThan(20);
    expect(count((y) => y.privateSales.freigrenze.belowLimit && y.privateSales.losses.broughtForwardEur !== '0')).toBeGreaterThan(50);
    expect(count((y) => y.privateSales.losses.carriedBackInEur !== '0')).toBeGreaterThan(50);
    expect(count((y) => y.privateSales.losses.usedEur !== '0')).toBeGreaterThan(50);
    expect(count((y) => y.otherIncome.netEur === '256')).toBeGreaterThan(20);
    expect(count((y) => y.capitalIncome.lossUsedEur !== '0')).toBeGreaterThan(50);
    expect(count((y) => y.capitalIncome.allowanceUsedElsewhereEur !== '0' && y.capitalIncome.taxableEur !== '0')).toBeGreaterThan(50);
    const banks = SEEDS.flatMap((seed) => person(seed).results.years).filter((y) => !y.usedByBanks.isZero());
    expect(banks.filter((y) => isEmpty(y)).length).toBeGreaterThan(20);
    expect(banks.filter((y) => y.usedByBanks.greaterThan(1000)).length).toBeGreaterThan(50);
  });

  it('for one person', () => {
    const differences: string[] = [];
    for (const seed of SEEDS) {
      const p = person(seed);
      const result = calculated(p);
      const [reference] = taxedYears([p.results]);
      for (const r of reference!) {
        const y = result.years.find((x) => x.year === r.year);
        if (!y) {
          if (!isEmpty(p.results.years.find((x) => x.year === r.year)!)) differences.push(`seed ${seed} ${r.year}: no such year`);
          continue;
        }
        const engine = show({
          sales: y.privateSales.losses.taxableEur,
          salesLossLeft: y.privateSales.losses.remainingEur,
          income: y.otherIncome.freigrenze.taxableEur,
          capital: y.capitalIncome.taxableEur,
          capitalLossLeft: y.capitalIncome.lossRemainingEur,
          allowance: y.capitalIncome.allowanceUsedEur,
        });
        const { year: _, ...figures } = r;
        if (engine !== show(figures)) differences.push(`seed ${seed} ${r.year}\n  engine    ${engine}\n  reference ${show(figures)}`);
      }
    }
    expect(differences.slice(0, 5).join('\n')).toBe('');
  });

  it('the result lines of the form hold every private sale of the year, those only entered too, alone and together', () => {
    const differences: string[] = [];
    const near = (entry: Decimal, exact: Decimal) => entry.lessThanOrEqualTo(exact) && exact.minus(entry).lessThan(6);
    const seen = { onlyEntered: 0, joint: 0 };
    for (const seed of SEEDS) {
      const [a, b] = [calculated(person(seed)), calculated(person(seed + 1))];
      const together = assessJointly({ name: 'Alex', figures: personFigures(a) }, { name: 'Kim', figures: personFigures(b) });
      const totalOf = (r: EngineResult, year: number) => r.years.find((y) => y.year === year)?.privateSales;
      // the sum of both blocks: until 2025 a line of its own, in 2026 the tax office adds the result of the coins
      for (let year = 2023; year <= 2025; year++) {
        const line = year === 2025 ? 'Zeile 58' : 'Zeile 54';
        for (const r of [a, b]) {
          const sales = totalOf(r, year);
          const own = r.years.find((y) => y.year === year)?.formLines.find((l) => l.line === line);
          const any = sales !== undefined && (sales.disposalIds.length > 0 || sales.otherNetEur !== '0');
          if ((own !== undefined) !== any) differences.push(`seed ${seed}, ${year}: line ${own ? 'without' : 'missing for'} sales`);
          if (own && (own.valueEur !== sales!.totalNetEur || !near(new Decimal(own.entryEur), new Decimal(sales!.totalNetEur)))) differences.push(`seed ${seed}, ${year}: ${own.entryEur} for ${sales!.totalNetEur}`);
          if (own && sales!.disposalIds.length === 0) seen.onlyEntered++;
        }
        const form = together.find((y) => y.year === year)?.formLines ?? [];
        const entry = form.find((l) => l.line === line)?.entry;
        const single = [a, b].map((r) => r.years.find((y) => y.year === year)?.formLines.find((l) => l.line === line)?.entryEur);
        const columns = entry && !('both' in entry) ? [entry.a, entry.b] : [undefined, undefined];
        if (JSON.stringify(columns) !== JSON.stringify(single)) differences.push(`seed ${seed}, ${year}: joint ${columns.join(' | ')}, own ${single.join(' | ')}`);
        // the two columns are the sum of the lines they come from
        const results = form.filter((l) => l.label.endsWith('Gewinn / Verlust')).map((l) => ('both' in l.entry ? l.entry.both : '0'));
        const sumOf = (xs: (string | undefined)[]) => xs.reduce((t, x) => t.plus(x ?? 0), new Decimal(0));
        if (!sumOf(results).equals(sumOf(columns))) differences.push(`seed ${seed}, ${year}: ${results.join(' + ')} is not ${columns.join(' + ')}`);
        if (columns.every(Boolean)) seen.joint++;
      }
    }
    expect(differences.slice(0, 5).join('\n')).toBe('');
    expect(Math.min(seen.onlyEntered, seen.joint), JSON.stringify(seen)).toBeGreaterThan(20);
  });

  it('for one whose spouse joins later: single years and joint ones, in the own report as in the joint return', () => {
    const differences: string[] = [];
    const seen = { lastSingleYear: 0, bySpouse: 0, ofSpouse: 0 };
    for (const [seed, other] of SEEDS.flatMap((x) => [[x, x + 1], [x + 1, x]] as const)) {
      const [a, b] = [person(seed), person(other)];
      const from = seed % 3 === 0 ? FIRST : FIRST + (seed % (LAST - FIRST));
      const figures = personFigures(calculated(b));
      const { years } = calculated(a, { myName: 'Alex', name: 'Kim', from, figures });
      const alone = new Map(calculated(a).years.map((y) => [y.year, y.privateSales.losses.taxableEur]));
      const [reference] = taxedYears([a.results, b.results], from);
      const joint = assessJointly({ name: 'Alex', figures: personFigures(calculated(a)) }, { name: 'Kim', figures }, { from });
      for (const { year, privateSales: { losses: l, freigrenze, totalNetEur } } of years) {
        const r = reference!.find((x) => x.year === year);
        const engine = show({ taxable: l.taxableEur, left: l.remainingEur });
        if (r && engine !== show({ taxable: r.sales, left: r.salesLossLeft })) differences.push(`seed ${seed} from ${from}, ${year}: ${engine}, reference ${show({ taxable: r.sales, left: r.salesLossLeft })}`);
        const j = joint.find((x) => x.year === year)?.sales.a;
        if (j && engine !== show({ taxable: j.taxableEur, left: j.remainingEur })) differences.push(`seed ${seed} from ${from}, ${year}: ${engine}, joint return ${j.taxableEur}, ${j.remainingEur}`);
        // the parts add up
        const [gain, loss] = [Decimal.max(0, freigrenze.taxableEur), Decimal.max(0, new Decimal(totalNetEur).negated())];
        const [ofSpouse, bySpouse] = [l.spouseLossesEur ?? '0', l.usedBySpouseEur ?? '0'];
        if (!gain.minus(l.usedEur).minus(l.carriedBackInEur).minus(ofSpouse).equals(l.taxableEur)) differences.push(`seed ${seed}, ${year}: the gain does not add up`);
        if (!loss.plus(l.broughtForwardEur).minus(l.usedEur).minus(l.carriedBackOutEur).minus(bySpouse).equals(l.remainingEur)) differences.push(`seed ${seed}, ${year}: the losses do not add up`);
        if (year === from - 1 && alone.get(year) !== l.taxableEur) seen.lastSingleYear++;
        if (bySpouse !== '0') seen.bySpouse++;
        if (ofSpouse !== '0') seen.ofSpouse++;
      }
    }
    expect(differences.slice(0, 5).join('\n')).toBe('');
    expect(Math.min(seen.lastSingleYear, seen.bySpouse, seen.ofSpouse), JSON.stringify(seen)).toBeGreaterThan(5);
  });

  it('a notice says as much as the waiver behind it: both give the same years, for both spouses', () => {
    const differences: string[] = [];
    let compared = 0;
    for (const seed of SEEDS) {
      const [a, b] = [person(seed), person(seed + 1)].map((p) => {
        const { lossCarryForward: _, ...inputs } = p.inputs;
        return { ...p, inputs: { ...inputs, years: Object.fromEntries(Object.entries(inputs.years ?? {}).map(([y, { waiveLossCarryBack: _, ...rest }]) => [y, rest])) } };
      }) as [Person, Person];
      const from = FIRST + (seed % (LAST - FIRST));
      const spouse = { myName: 'Alex', name: 'Kim', from, figures: personFigures(calculated(b)) };
      const years = (inputs: TaxInputs) => {
        const own = calculated({ ...a, inputs }, spouse).years;
        const joint = assessJointly({ name: 'Alex', figures: personFigures(calculated({ ...a, inputs })) }, { name: 'Kim', figures: spouse.figures }, { from });
        return { own, taxable: [...own.map((y) => `${y.year} ${y.privateSales.losses.taxableEur}`), ...joint.map((y) => `${y.year} ${y.sales.b.taxableEur}`)] };
      };
      const loss = (year: number) => Boolean(a.results.years.find((y) => y.year === year)?.sales.isNegative());
      for (let year = FIRST; year <= LAST; year++) {
        if (!loss(year)) continue;
        const waived = years({ ...a.inputs, years: { ...a.inputs.years, [year]: { ...a.inputs.years?.[year], waiveLossCarryBack: true } } });
        // up to the next loss of one's own; where nothing is left the notice cannot say it
        for (let end = year; end <= LAST && (end === year || !loss(end)); end++) {
          const left = waived.own.find((y) => y.year === end)?.privateSales.losses.remainingEur;
          if (left === undefined || left === '0') continue;
          compared++;
          const told = years({ ...a.inputs, lossCarryForward: { [end]: left } });
          if (JSON.stringify(told.taxable) !== JSON.stringify(waived.taxable)) differences.push(`seed ${seed} from ${from}, loss of ${year}, notice of ${end}\n  notice ${told.taxable.join(', ')}\n  waiver ${waived.taxable.join(', ')}`);
        }
      }
    }
    expect(compared).toBeGreaterThan(500);
    expect(differences.slice(0, 5).join('\n')).toBe('');
  });

  it('for two assessed together, from the first year on or from a later one', () => {
    const differences: string[] = [];
    for (const seed of SEEDS) {
      const [a, b] = [person(seed), person(seed + 1)];
      const from = seed % 3 === 0 ? FIRST : FIRST + (seed % (LAST - FIRST));
      const years = assessJointly({ name: 'Alex', figures: personFigures(calculated(a)) }, { name: 'Kim', figures: personFigures(calculated(b)) }, { from });
      const both = taxedYears([a.results, b.results], from);
      for (const y of years) {
        (['a', 'b'] as const).forEach((who, i) => {
          const r = both[i]!.find((x) => x.year === y.year);
          if (!r) return;
          const engine = show({
            sales: y.sales[who].taxableEur,
            salesLossLeft: y.sales[who].remainingEur,
            income: y.income[who].taxableEur,
            capital: y.capital[who].taxableEur,
            capitalLossLeft: y.capital[who].remainingEur,
            allowance: y.capital[who].allowanceEur,
          });
          const { year: _, ...figures } = r;
          if (engine !== show(figures)) differences.push(`seed ${seed} from ${from}, ${y.year} ${who}\n  engine    ${engine}\n  reference ${show(figures)}`);
        });
      }
    }
    expect(differences.slice(0, 5).join('\n')).toBe('');
  });
});
