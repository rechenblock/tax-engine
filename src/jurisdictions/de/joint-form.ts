import { Decimal, sum, type AssetSymbol, type LocalDate, type WalletId } from '../../model/index.js';
import type { Explanation } from '../../explain/explanation.js';
import { COIN_FIELDS, coinLabel, onlyTaxFree, OTHER_ASSETS, otherSalesSteps, perCoinSteps, provisionalForm, SERVICES, sharedCosts } from './anlage-so.js';
import { anlageSoLayout, wholeEuros, type AnlageSoLayout, type AnlageSoPerCoin, type AnlageSoSummary } from './forms.js';
import type { JointPerson, PersonYear } from './joint.js';
import { step } from './step.js';

/* The one Anlage SO of two spouses assessed together: person A has its first column, person B the second. */

const SALES = 'DE.JOINT.SALES';

export interface JointFormLine {
  form: 'Anlage SO';
  line: string;
  label: string;
  /** Whole euros for the column of each; `both`: a line with one field for the two. */
  entry: { a?: string; b?: string } | { both: string };
  /** The entry the line belongs to where the form wants one per coin and platform (from 2026). */
  about?: { asset: AssetSymbol; wallet: WalletId };
  explanation: Explanation;
}

type Both<T> = readonly [T, T];
type AddLine = (no: string, label: string, entry: JointFormLine['entry'], explanation: Explanation, about?: JointFormLine['about']) => void;

/** The lines of the one Anlage SO of both. Every amount is rounded per person, as in their own report. */
export function jointFormLines(year: number, persons: Both<JointPerson>, years: Both<PersonYear>): JointFormLine[] {
  const layout = anlageSoLayout(year);
  if (!layout) return [];
  const lines: JointFormLine[] = [];
  const add: AddLine = (no, label, entry, explanation, about) =>
    lines.push({ form: 'Anlage SO', line: `Zeile ${no}`, label, entry, ...(about ? { about } : {}), explanation: [...explanation, ...provisionalForm(layout)] });
  if (layout.crypto === 'summary') oneBlock(layout, persons, years, add);
  else byCoin(layout, persons, years, add);
  return lines;
}

/* Until 2025 ---------------------------------------------------------------- */

/**
 * The sales of both share the lines of proceeds, cost and fees; the line that attributes the result ("Zurechnung") has a
 * column for each. The columns add up to the line they come from.
 */
function oneBlock(layout: AnlageSoSummary, persons: Both<JointPerson>, years: Both<PersonYear>, add: AddLine): void {
  const names = { nameA: persons[0].name, nameB: persons[1].name };
  const income = incomeOf(years);

  if (income.some((i) => i.any)) {
    add(layout.servicesCryptoIncome, 'Einnahmen im Zusammenhang mit Kryptowerten (§ 22 Nr. 3 EStG)', columns(income, (i) => i.any, (i) => i.crypto), [
      step('rule', 'joint.oneForm', names, SALES),
      step('fact', 'form.servicesYes', { line: layout.servicesYes }),
      step('fact', 'form.wholeEuros', {}),
    ]);
  }
  if (income.some((i) => i.entered)) {
    const used = (i: Income) => i.any || i.entered;
    if (income.some((i) => !i.other.isZero())) add(layout.servicesOther, 'Einnahmen aus weiteren Leistungen', columns(income, (i) => !i.other.isZero(), (i) => i.other), [byHand]);
    add(layout.servicesTotal, 'Summe der Einnahmen', columns(income, used, (i) => i.crypto.plus(i.other)), [step('fact', 'form.servicesSum', {})]);
    if (income.some((i) => !i.costs.isZero())) add(layout.servicesCosts, 'Werbungskosten zu den Einnahmen', columns(income, (i) => !i.costs.isZero(), (i) => i.costs), [byHand]);
    add(layout.servicesResult, 'Einkünfte aus Leistungen', columns(income, used, (i) => i.crypto.plus(i.other).minus(i.costs)), [step('fact', 'form.servicesResult', { total: layout.servicesTotal, costs: layout.servicesCosts })]);
  }

  const own = ownOtherSales(persons, years);
  if (years.every((y) => y.sales.count === 0) && own.length === 0) return;
  /** The lines of one block for both ("Kryptowerte", "Andere Wirtschaftsgüter"). */
  const block = (each: Both<Entries>, no: Record<Field, string>, prefix: string, howTo: Explanation): void => {
    const both = (field: Field, label: string, more: Explanation = []) => {
      const total = sum(each.map((e) => e[field]));
      const added = step('calculation', 'joint.formSum', { ...names, a: each[0][field].toString(), b: each[1][field].toString(), total: total.toString() }, SALES);
      add(no[field], `${prefix}${label}`, { both: total.toString() }, [added, ...more]);
    };
    if (each.some((e) => e.sold)) {
      both('proceeds', 'Veräußerungspreis');
      both('cost', 'Anschaffungskosten');
      both('fees', 'Werbungskosten');
    }
    both('gain', 'Gewinn / Verlust', howTo);
  };
  const crypto = eachOf(years, (y) => entriesOf(cryptoPart(y)));
  const other = eachOf(years, otherAssetsOf);
  const hasCrypto = crypto.some((e) => e.sold);
  const hasMoney = other.some((e) => e.sold);
  const hasOtherAssets = hasMoney || own.length > 0;
  if (hasCrypto) {
    const { first, last } = range(years.flatMap((y) => y.sales.dates ?? []));
    block(
      crypto,
      { proceeds: layout.salesProceeds, cost: layout.salesCost, fees: layout.salesFees, gain: layout.salesGain },
      '',
      [step('fact', 'joint.salesYes', { line: layout.salesYes, names: persons.filter((_, i) => crypto[i]!.sold).map((p) => p.name).join(', '), description: layout.salesDescription, ...(first && last ? { dates: { line: layout.salesDates, first, last } } : {}) })],
    );
  }
  if (hasOtherAssets) {
    const { first, last } = range(years.flatMap((y) => y.sales.money?.dates ?? []));
    block(
      other,
      { proceeds: layout.otherAssetsProceeds, cost: layout.otherAssetsCost, fees: layout.otherAssetsFees, gain: layout.otherAssetsGain },
      OTHER_ASSETS,
      [
        ...(first && last ? [step('fact', 'form.foreignMoney', { description: layout.otherAssetsDescription, dates: layout.otherAssetsDates, assets: '', firstAcquired: first, lastSold: last, count: other[0].count + other[1].count }, 'DE.FOREIGN_CURRENCY')] : []),
        ...(own.length > 0 ? otherSalesSteps(layout, own, hasMoney) : []),
      ],
    );
  }
  const results = eachOf([0, 1], (i) => ({ any: crypto[i]!.sold || other[i]!.any, gain: crypto[i]!.gain.plus(other[i]!.gain) }));
  add(layout.salesAllocation, 'Zurechnung', columns(results, (r) => r.any, (r) => r.gain), [
    step('rule', 'joint.oneForm', names, SALES),
    hasCrypto && hasOtherAssets
      ? step('fact', 'joint.attributionBoth', { line: layout.salesAllocation, gainLine: layout.salesGain, otherLine: layout.otherAssetsGain })
      : step('fact', 'joint.attribution', { line: layout.salesAllocation, gainLine: hasCrypto ? layout.salesGain : layout.otherAssetsGain }),
    ...waivers(layout, persons, years),
    ...separateList(years),
  ]);
}

/* From 2026 ----------------------------------------------------------------- */

/** Every line has a column for each. A coin both sold on a platform of the same name is one entry with two columns. */
function byCoin(layout: AnlageSoPerCoin, persons: Both<JointPerson>, years: Both<PersonYear>, add: AddLine): void {
  const names = { nameA: persons[0].name, nameB: persons[1].name };
  const oneForm = step('rule', 'joint.oneForm', names, SALES);
  const income = incomeOf(years);
  // as in the form of one person: the costs entered belong to the other services only where there is nothing else
  const cryptoCosts = (i: Income) => !i.costs.isZero() && (i.any || i.other.isZero());
  const otherCosts = (i: Income) => !i.costs.isZero() && !cryptoCosts(i);
  const hasOther = (i: Income) => !i.other.isZero();
  if (income.some((i) => i.any)) add(layout.servicesCryptoIncome, SERVICES.cryptoIncome, columns(income, (i) => i.any, (i) => i.crypto), [oneForm, step('fact', 'form.wholeEuros', {})]);
  if (income.some(cryptoCosts)) add(layout.servicesCryptoCosts, SERVICES.cryptoCosts, columns(income, cryptoCosts, (i) => i.costs), [byHand, ...sharedCosts(layout, income.some((i) => cryptoCosts(i) && hasOther(i)))]);
  if (income.some(hasOther)) {
    add(layout.servicesOther, SERVICES.other, columns(income, hasOther, (i) => i.other), [byHand]);
    add(layout.servicesTotal, SERVICES.total, columns(income, hasOther, (i) => i.other), [step('fact', 'form.servicesSum', {})]);
  }
  if (income.some(otherCosts)) add(layout.servicesCosts, SERVICES.costs, columns(income, otherCosts, (i) => i.costs), [byHand]);

  const closing: Explanation = [
    ...waivers(layout, persons, years),
    ...separateList(years),
  ];
  const own = ownOtherSales(persons, years);
  const other = eachOf(years, otherAssetsOf);
  const hasMoney = other.some((e) => e.sold);
  const hasOtherAssets = hasMoney || own.length > 0;

  const sales = eachOf(years, (y) => y.sales.perCoin?.entries ?? []);
  const coins = new Map(sales.flat().map(({ asset, wallet }) => [JSON.stringify([asset, wallet]), { asset, wallet }]));
  const taxFree = sum(years.map((y) => new Decimal(y.sales.perCoin?.otherTaxFreeProceedsEur ?? '0'))).toString();
  const keys = [...coins.keys()].sort();
  for (const key of keys) {
    const about = coins.get(key)!;
    const each = eachOf(sales, (s) => s.find((e) => e.asset === about.asset && e.wallet === about.wallet));
    for (const f of COIN_FIELDS) {
      const isFirst = f.line === 'salesProceeds';
      const isLast = f.line === 'salesAfterHoldingPeriod';
      add(
        layout[f.line],
        coinLabel(about, f.label),
        columns(each, (e) => e !== undefined, (e) => wholeEuros(e![f.amount], f.side)),
        [
          ...(isFirst ? [oneForm, ...perCoinSteps(layout)] : []),
          ...(isLast ? [step('fact', 'form.afterHoldingPeriod', { value: sum(each.map((e) => new Decimal(e?.taxFreeProceedsEur ?? '0'))).toString() }, 'DE.23.HOLDING_PERIOD'), ...onlyTaxFree(layout, taxFree)] : []),
          ...(isLast && key === keys.at(-1) && !hasOtherAssets ? closing : []),
        ],
        about,
      );
    }
  }

  // figures of a spouse taken over from an earlier version: their sums only
  const sums = eachOf(years, (y) => (y.sales.perCoin ? entriesOf(undefined) : entriesOf(cryptoPart(y))));
  const without = persons.filter((_, i) => sums[i]!.sold).map(({ name }) => step('warning', 'joint.noAmountsPerCoin', { name }));
  if (without.length > 0) {
    const one = (no: string, label: string, field: Field, steps: Explanation) => add(no, `Kryptowerte: ${label}`, columns(sums, (e) => e.sold, (e) => e[field]), steps);
    one(layout.salesProceeds, COIN_FIELDS[0].label, 'proceeds', [...without, oneForm]);
    one(layout.salesCost, COIN_FIELDS[1].label, 'cost', without);
    one(layout.salesFees, COIN_FIELDS[2].label, 'fees', [...without, ...(hasOtherAssets ? [] : closing)]);
  }

  if (!hasOtherAssets) return;
  const { first, last } = range(years.flatMap((y) => y.sales.money?.dates ?? []));
  const howTo: Explanation =
    first && last
      ? [
          step(
            'fact',
            'form.foreignMoneyDates',
            { description: layout.otherAssetsDescription, acquired: layout.otherAssetsAcquired, sold: layout.otherAssetsSold, assets: '', firstAcquired: first, lastSold: last, count: other[0].count + other[1].count },
            'DE.FOREIGN_CURRENCY',
          ),
        ]
      : [];
  const line = (no: string, label: string, field: Field, steps: Explanation, applies = (e: OtherAssets) => e.sold) => add(no, `${OTHER_ASSETS}${label}`, columns(other, applies, (e) => e[field]), steps);
  if (hasMoney) {
    line(layout.otherAssetsProceeds, 'Veräußerungspreis', 'proceeds', [oneForm]);
    line(layout.otherAssetsCost, 'Anschaffungskosten', 'cost', [oneForm]);
    line(layout.otherAssetsFees, 'Werbungskosten', 'fees', [oneForm]);
  }
  line(layout.otherAssetsGain, 'Gewinn / Verlust', 'gain', [...(hasMoney ? [] : [oneForm]), ...howTo, ...(own.length > 0 ? otherSalesSteps(layout, own, hasMoney) : []), ...closing], (e) => e.any);
}

/* Shared -------------------------------------------------------------------- */

const byHand = step('fact', 'form.servicesEntered', {});
const eachOf = <T, R>([a, b]: readonly T[], value: (x: T) => R): Both<R> => [value(a!), value(b!)];

/** The column of each to whom the line applies. */
const columns = <T>([a, b]: Both<T>, applies: (x: T) => boolean, value: (x: T) => Decimal): { a?: string; b?: string } => ({
  ...(applies(a) ? { a: value(a).toString() } : {}),
  ...(applies(b) ? { b: value(b).toString() } : {}),
});

interface Income {
  /** Rewards and the like in the data. */
  any: boolean;
  /** Something entered by hand. */
  entered: boolean;
  crypto: Decimal;
  other: Decimal;
  costs: Decimal;
}

const incomeOf = (years: Both<PersonYear>): Both<Income> =>
  eachOf(years, ({ income: i }) => {
    const [crypto, other, costs] = [wholeEuros(i.totalEur, 'income'), wholeEuros(i.otherEur, 'income'), wholeEuros(i.costsEur, 'cost')];
    return { any: i.count > 0, entered: !new Decimal(i.otherEur).isZero() || !new Decimal(i.costsEur).isZero(), crypto, other, costs };
  });

const range = (dates: { firstAcquired: LocalDate; lastSold: LocalDate }[]) => ({ first: dates.map((d) => d.firstAcquired).sort()[0], last: dates.map((d) => d.lastSold).sort().pop() });

/** What each entered as the result of other private sales (gold, jewellery), where there is any. */
const ownOtherSales = (persons: Both<JointPerson>, years: Both<PersonYear>) =>
  persons.map(({ name }, i) => ({ name, person: i === 0 ? ('a' as const) : ('b' as const), value: new Decimal(years[i]!.sales.otherNetEur) })).filter((o) => !o.value.isZero());

/** The sales in the data have a list; for those only entered the user has their own papers. */
const separateList = (years: Both<PersonYear>): Explanation => (years.some((y) => y.sales.count > 0) ? [step('fact', 'form.separateList', {})] : []);

const waivers = (layout: AnlageSoLayout, persons: Both<JointPerson>, years: Both<PersonYear>): Explanation =>
  persons.flatMap(({ name }, i) => (years[i]!.sales.waiveLossCarryBack ? [step('fact', 'joint.waived', { name, person: i === 0 ? 'a' : 'b', line: layout.lossCarryBackWaiver, toYear: layout.year - 1 })] : []));

/** What is left of a person's sales without the foreign money. */
function cryptoPart({ sales: s }: PersonYear): SalesFigures {
  const m = s.money;
  if (!m) return s;
  const less = (a: string, b: string) => new Decimal(a).minus(b).toString();
  return { count: s.count - m.count, proceedsEur: less(s.proceedsEur, m.proceedsEur), costEur: less(s.costEur, m.costEur), feesEur: less(s.feesEur, m.feesEur) };
}

function entriesOf(s: SalesFigures | undefined): Entries {
  const [proceeds, cost, fees] = [wholeEuros(s?.proceedsEur ?? '0', 'income'), wholeEuros(s?.costEur ?? '0', 'cost'), wholeEuros(s?.feesEur ?? '0', 'cost')];
  return { count: s?.count ?? 0, sold: (s?.count ?? 0) > 0, proceeds, cost, fees, gain: proceeds.minus(cost).minus(fees) };
}

/** "Andere Wirtschaftsgüter" of a person: foreign money, and in the gain also the result of other sales they entered. */
function otherAssetsOf({ sales }: PersonYear): OtherAssets {
  const money = entriesOf(sales.money);
  const own = wholeEuros(sales.otherNetEur, 'income');
  return { ...money, any: money.sold || !new Decimal(sales.otherNetEur).isZero(), gain: money.gain.plus(own) };
}

type OtherAssets = Entries & { any: boolean };

type SalesFigures = Pick<PersonYear['sales'], 'count' | 'proceedsEur' | 'costEur' | 'feesEur'>;

type Field = 'proceeds' | 'cost' | 'fees' | 'gain';

type Entries = Record<Field, Decimal> & { count: number; sold: boolean };
