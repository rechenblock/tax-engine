import { Decimal, ZERO, isFiat, sum } from '../../model/index.js';
import type { Explanation, ExplanationStep } from '../../explain/explanation.js';
import type { Disposal, FormLine, LossCarryover, ThresholdResult } from '../../types.js';
import { anlageSoLayout, wholeEuros, type AnlageSoLayout, type AnlageSoPerCoin, type AnlageSoSummary } from './forms.js';
import { saleDates, salesPerCoin, salesTotals, taxableSales, type CoinSales } from './sales.js';
import { step } from './step.js';

/**
 * The lines of Anlage SO for one person: services (§ 22 Nr. 3 EStG) and private sales (§ 23 EStG).
 *
 * Until 2025 the form has one block for all crypto sales of the year. From 2026 it has an entry per coin and platform, no
 * line for their gain, and a line for what was sold after the holding period.
 */

export interface AnlageSoInput {
  year: number;
  /** All sales of the year, the tax-free ones too. */
  disposals: Disposal[];
  /** Entered by the user: gains and losses of other private sales. */
  otherSales: Decimal;
  salesThreshold: ThresholdResult;
  losses: LossCarryover;
  waivedCarryBack: boolean;
  /** Number of rewards and the like in the data. */
  incomes: number;
  services: { crypto: Decimal; other: Decimal; costs: Decimal; net: Decimal };
  incomeThreshold: ThresholdResult;
}

type AddLine = (no: string, label: string, value: Decimal, entry: Decimal, explanation: Explanation) => void;

export function anlageSoLines(input: AnlageSoInput): FormLine[] {
  const layout = anlageSoLayout(input.year);
  if (!layout) return [];
  const lines: FormLine[] = [];
  const adder =
    (about?: FormLine['about']): AddLine =>
    (no, label, value, entry, explanation) =>
      lines.push({
        form: 'Anlage SO',
        line: `Zeile ${no}`,
        label,
        ...(about ? { about } : {}),
        valueEur: value.toDecimalPlaces(2).toString(),
        entryEur: entry.toString(),
        explanation: [...explanation, ...provisionalForm(layout)],
      });
  if (layout.crypto === 'summary') {
    servicesTogether(input, layout, adder());
    salesInOneBlock(input, layout, adder());
  } else {
    servicesApart(input, layout, adder());
    salesByCoin(input, layout, adder);
  }
  return lines;
}

export const provisionalForm = ({ provisional, year, basedOn }: AnlageSoLayout): Explanation => (provisional ? [step('warning', 'form.provisional', { year, basedOn })] : []);

/* § 22 Nr. 3 ---------------------------------------------------------------- */

const entered = ({ services: s }: AnlageSoInput) => !s.other.isZero() || !s.costs.isZero();
const byHand = step('fact', 'form.servicesEntered', {});

const incomeSteps = ({ services, incomes }: AnlageSoInput): ExplanationStep =>
  step('calculation', 'form.incomeTotal', { total: services.crypto.toString(), count: incomes }, 'DE.22.3.INCOME');

/** Until 2025: crypto and other services share their sum, their costs and their result. */
function servicesTogether(input: AnlageSoInput, layout: AnlageSoSummary, add: AddLine): void {
  const { crypto, other, costs, net } = input.services;
  if (input.incomes > 0) {
    add(layout.servicesCryptoIncome, 'Einnahmen im Zusammenhang mit Kryptowerten (§ 22 Nr. 3 EStG)', crypto, wholeEuros(crypto, 'income'), [
      incomeSteps(input),
      step('fact', 'form.servicesYes', { line: layout.servicesYes }),
      ...(entered(input) ? [] : [step('fact', 'form.servicesCosts', { costs: layout.servicesCosts, result: layout.servicesResult })]),
      step('fact', 'form.wholeEuros', {}),
    ]);
  }
  if (!entered(input)) return;
  const entry = { other: wholeEuros(other, 'income'), costs: wholeEuros(costs, 'cost') };
  const receipts = wholeEuros(crypto, 'income').plus(entry.other);
  if (!other.isZero()) add(layout.servicesOther, 'Einnahmen aus weiteren Leistungen', other, entry.other, [byHand]);
  add(layout.servicesTotal, 'Summe der Einnahmen', crypto.plus(other), receipts, [step('fact', 'form.servicesSum', {})]);
  if (!costs.isZero()) add(layout.servicesCosts, 'Werbungskosten zu den Einnahmen', costs, entry.costs, [byHand]);
  add(layout.servicesResult, 'Einkünfte aus Leistungen', net, receipts.minus(entry.costs), [
    step('fact', 'form.servicesResult', { total: layout.servicesTotal, costs: layout.servicesCosts }),
    ...input.incomeThreshold.explanation,
  ]);
}

/** From 2026: crypto and other services each have their sum and their costs, no line has the result. */
function servicesApart(input: AnlageSoInput, layout: AnlageSoPerCoin, add: AddLine): void {
  const { crypto, other, costs } = input.services;
  // One figure for the costs of all services is entered. It belongs to the other services only where there is nothing else.
  const cryptoCosts = !costs.isZero() && (input.incomes > 0 || other.isZero());
  const lines: { no: string; label: string; value: Decimal; side: 'income' | 'cost'; steps: Explanation }[] = [];
  if (input.incomes > 0) {
    const costsHint = cryptoCosts ? [] : [step('fact', 'form.servicesCryptoCosts', { line: layout.servicesCryptoCosts })];
    lines.push({ no: layout.servicesCryptoIncome, label: SERVICES.cryptoIncome, value: crypto, side: 'income', steps: [incomeSteps(input), ...costsHint, step('fact', 'form.wholeEuros', {})] });
  }
  if (cryptoCosts) lines.push({ no: layout.servicesCryptoCosts, label: SERVICES.cryptoCosts, value: costs, side: 'cost', steps: [byHand, ...sharedCosts(layout, !other.isZero())] });
  if (!other.isZero()) {
    lines.push({ no: layout.servicesOther, label: SERVICES.other, value: other, side: 'income', steps: [byHand] });
    lines.push({ no: layout.servicesTotal, label: SERVICES.total, value: other, side: 'income', steps: [step('fact', 'form.servicesSum', {})] });
  }
  if (!cryptoCosts && !costs.isZero()) lines.push({ no: layout.servicesCosts, label: SERVICES.costs, value: costs, side: 'cost', steps: [byHand] });
  // no line has the result, so what the limit does with it stands with the last one
  if (entered(input)) lines.at(-1)?.steps.push(...input.incomeThreshold.explanation);
  for (const { no, label, value, side, steps } of lines) add(no, label, value, wholeEuros(value, side), steps);
}

export const SERVICES = {
  cryptoIncome: 'Leistungen im Zusammenhang mit Kryptowerten: Summe der Einnahmen',
  cryptoCosts: 'Leistungen im Zusammenhang mit Kryptowerten: Summe der Werbungskosten',
  other: 'Einnahmen aus weiteren Leistungen',
  total: 'Summe der Einnahmen aus weiteren Leistungen',
  costs: 'Werbungskosten zu den weiteren Leistungen',
};

export const sharedCosts = (layout: AnlageSoPerCoin, withOther: boolean): Explanation =>
  withOther ? [step('assumption', 'form.servicesCostsShared', { line: layout.servicesCryptoCosts, otherLine: layout.servicesCosts })] : [];

/* § 23 ---------------------------------------------------------------------- */

type Block = Record<'proceeds' | 'cost' | 'fees' | 'gain', string>;

/**
 * The lines of one block of sales (crypto, "Andere Wirtschaftsgüter") with its gain; returns the gain as entered. `more`: a
 * result of the same section without its sales.
 */
function block(sales: Disposal[], no: Block, prefix: string, add: AddLine, gainSteps: Explanation, more: Decimal = ZERO): Decimal {
  const p = salesTotals(sales);
  const gain = p.gains.minus(p.losses);
  const entry = { proceeds: wholeEuros(p.proceeds, 'income'), cost: wholeEuros(p.cost, 'cost'), fees: wholeEuros(p.fees, 'cost') };
  const entryGain = entry.proceeds.minus(entry.cost).minus(entry.fees).plus(wholeEuros(more, 'income'));
  const count = sales.length;
  add(no.proceeds, `${prefix}Veräußerungspreis`, p.proceeds, entry.proceeds, [total('form.proceeds', p.proceeds, count), step('fact', 'form.wholeEuros', {})]);
  add(no.cost, `${prefix}Anschaffungskosten`, p.cost, entry.cost, [total('form.cost', p.cost, count), ...openShorts(sales)]);
  add(no.fees, `${prefix}Werbungskosten`, p.fees, entry.fees, [total('form.fees', p.fees, count)]);
  add(no.gain, `${prefix}Gewinn / Verlust`, gain.plus(more), entryGain, [step('calculation', 'form.gain', { value: gain.toString() }, 'DE.23.GAIN'), ...gainSteps]);
  return entryGain;
}

const total = (key: 'form.proceeds' | 'form.cost' | 'form.fees', value: Decimal | string, count: number): ExplanationStep =>
  step('calculation', key, { value: value.toString(), count }, 'DE.23.GAIN');

function openShorts(sales: Disposal[]): Explanation {
  const { open } = salesTotals(sales);
  return open.count > 0 ? [step('warning', 'form.openShort', { count: open.count, proceeds: open.proceeds.toString() }, 'DE.23.SHORT_SALE')] : [];
}

const kindsOfMoney = (money: Disposal[]) => [...new Set(money.map((d) => d.asset))].sort().join(', ');
const separateList = step('fact', 'form.separateList', {});
const otherAssets = (layout: AnlageSoLayout): Block => ({ proceeds: layout.otherAssetsProceeds, cost: layout.otherAssetsCost, fees: layout.otherAssetsFees, gain: layout.otherAssetsGain });

/**
 * "Andere Wirtschaftsgüter": foreign money from the data, and the result of other sales the user entered (gold, jewellery).
 * Of these only the result is known, so the gain is the one line they stand in. Returns it as entered.
 */
function otherAssetsBlock(money: Disposal[], own: Decimal, layout: AnlageSoLayout, add: AddLine, moneySteps: Explanation, closing: Explanation): Decimal {
  const steps = [...moneySteps, ...(own.isZero() ? [] : otherSalesSteps(layout, [{ value: own }], money.length > 0)), ...closing];
  if (money.length > 0) return block(money, otherAssets(layout), OTHER_ASSETS, add, steps, own);
  const entry = wholeEuros(own, 'income');
  add(layout.otherAssetsGain, `${OTHER_ASSETS}Gewinn / Verlust`, own, entry, steps);
  return entry;
}

/** Whose entries of other private sales the line holds (`name` in a joint return), and what the user has to add from their papers. */
export const otherSalesSteps = (layout: AnlageSoLayout, own: { name?: string; person?: 'a' | 'b'; value: Decimal }[], withMoney: boolean): Explanation => [
  ...own.map(({ value, ...who }) => step('fact', 'form.otherSales', { line: layout.otherAssetsGain, ...who, value: value.toString() }, 'DE.23.FREIGRENZE')),
  step('fact', 'form.otherSalesLines', { from: layout.otherAssetsDescription, to: layout.otherAssetsFees, withMoney }),
  step('assumption', 'form.otherSalesLand', {}),
];

/** Until 2025: all crypto sales in one block, other assets in another, and a line that attributes the sum of both gains. */
function salesInOneBlock(input: AnlageSoInput, layout: AnlageSoSummary, add: AddLine): void {
  const taxable = taxableSales(input.disposals);
  if (taxable.length === 0 && input.otherSales.isZero()) return;
  const money = taxable.filter((d) => isFiat(d.asset));
  const hasOther = money.length > 0 || !input.otherSales.isZero();
  const crypto = taxable.filter((d) => !isFiat(d.asset));
  const gains: Decimal[] = [];
  if (crypto.length > 0) {
    const howTo = step('fact', 'form.salesYes', { line: layout.salesYes, description: layout.salesDescription, dates: layout.salesDates, ...saleDates(crypto) });
    gains.push(block(crypto, { proceeds: layout.salesProceeds, cost: layout.salesCost, fees: layout.salesFees, gain: layout.salesGain }, '', add, [howTo, separateList]));
  }
  if (hasOther) {
    const howTo = () => step('fact', 'form.foreignMoney', { description: layout.otherAssetsDescription, dates: layout.otherAssetsDates, assets: kindsOfMoney(money), ...saleDates(money) }, 'DE.FOREIGN_CURRENCY');
    gains.push(otherAssetsBlock(money, input.otherSales, layout, add, money.length > 0 ? [howTo(), separateList] : [], []));
  }
  const totals = salesTotals(taxable);
  add(layout.salesAllocation, 'Zurechnung (Steuerpflichtige Person)', totals.gains.minus(totals.losses).plus(input.otherSales), sum(gains), [
    crypto.length > 0 && hasOther
      ? step('fact', 'form.allocationBoth', { gainLine: layout.salesGain, otherLine: layout.otherAssetsGain })
      : step('fact', 'form.allocation', { gainLine: crypto.length > 0 ? layout.salesGain : layout.otherAssetsGain }),
    ...input.salesThreshold.explanation,
    ...carryBackSteps(input, layout),
  ]);
}

export const OTHER_ASSETS = 'Andere Wirtschaftsgüter: ';

/** The amounts of an entry of the crypto section from 2026 on, in the order of the form. */
export const COIN_FIELDS = [
  { line: 'salesProceeds', label: 'Summe der Veräußerungspreise', amount: 'proceedsEur', side: 'income' },
  { line: 'salesCost', label: 'Summe der Anschaffungskosten', amount: 'costEur', side: 'cost' },
  { line: 'salesFees', label: 'Summe der Werbungskosten', amount: 'feesEur', side: 'cost' },
  { line: 'salesAfterHoldingPeriod', label: 'Veräußerungspreise außerhalb der Veräußerungsfrist', amount: 'taxFreeProceedsEur', side: 'income' },
] as const satisfies { line: keyof AnlageSoPerCoin; label: string; amount: keyof CoinSales; side: 'income' | 'cost' }[];

export const coinLabel = ({ asset, wallet }: { asset: string; wallet: string }, label: string) => `${asset}, ${wallet}: ${label}`;

/** How an entry per coin and platform is filled in, whoever it is of. */
export const perCoinSteps = (layout: AnlageSoPerCoin): Explanation => [
  step('fact', 'form.perCoin', { coin: layout.salesCoin, platform: layout.salesPlatform }),
  step('fact', 'form.wholeEuros', {}),
];

/** From 2026: an entry per coin and platform. What closes the section (limit, losses) stands with its last line. */
function salesByCoin(input: AnlageSoInput, layout: AnlageSoPerCoin, adder: (about?: FormLine['about']) => AddLine): void {
  const taxable = taxableSales(input.disposals);
  if (taxable.length === 0 && input.otherSales.isZero()) return;
  const money = taxable.filter((d) => isFiat(d.asset));
  const hasOther = money.length > 0 || !input.otherSales.isZero();
  const { entries, otherTaxFreeProceedsEur } = salesPerCoin(input.disposals);
  const closing: Explanation = [
    ...input.salesThreshold.explanation,
    ...(taxable.length > 0 ? [separateList] : []),
    ...carryBackSteps(input, layout),
  ];
  entries.forEach((e, i) => {
    const { asset, wallet } = e;
    const sales = taxable.filter((d) => d.asset === asset && d.wallet === wallet);
    const { proceeds: neverBought } = salesTotals(input.disposals.filter((d) => d.asset === asset && d.wallet === wallet)).withinYear;
    const steps: Record<(typeof COIN_FIELDS)[number]['line'], Explanation> = {
      salesProceeds: [total('form.proceeds', e.proceedsEur, e.count), ...perCoinSteps(layout)],
      salesCost: [total('form.cost', e.costEur, e.count), ...openShorts(sales)],
      salesFees: [total('form.fees', e.feesEur, e.count)],
      salesAfterHoldingPeriod: [
        step('fact', 'form.afterHoldingPeriod', { value: e.taxFreeProceedsEur }, 'DE.23.HOLDING_PERIOD'),
        ...(neverBought.isZero() ? [] : [step('fact', 'form.neverBought', { value: neverBought.toString() }, 'DE.AIRDROP')]),
        ...onlyTaxFree(layout, otherTaxFreeProceedsEur),
        ...(i === entries.length - 1 ? [noGainLine(taxable), ...(hasOther ? [] : closing)] : []),
      ],
    };
    for (const f of COIN_FIELDS) {
      const value = new Decimal(e[f.amount]);
      adder({ asset, wallet })(layout[f.line], coinLabel(e, f.label), value, wholeEuros(value, f.side), steps[f.line]);
    }
  });
  if (!hasOther) return;
  otherAssetsBlock(money, input.otherSales, layout, adder(), money.length > 0 ? [moneyDates(money, layout)] : [], closing);
}

function moneyDates(money: Disposal[], layout: AnlageSoPerCoin): ExplanationStep {
  const { firstAcquired, lastSold, count } = saleDates(money);
  return step(
    'fact',
    'form.foreignMoneyDates',
    { description: layout.otherAssetsDescription, acquired: layout.otherAssetsAcquired, sold: layout.otherAssetsSold, assets: kindsOfMoney(money), firstAcquired, lastSold, count },
    'DE.FOREIGN_CURRENCY',
  );
}

/** The form has no field for the result of the crypto sales: say what the tax office will arrive at. */
function noGainLine(taxable: Disposal[]): ExplanationStep {
  const { gains, losses } = salesTotals(taxable.filter((d) => !isFiat(d.asset)));
  return step('calculation', 'form.noGainLine', { value: gains.minus(losses).toString() }, 'DE.23.GAIN');
}

export const onlyTaxFree = (layout: AnlageSoPerCoin, value: string): Explanation =>
  new Decimal(value).isZero() ? [] : [step('fact', 'form.onlyTaxFree', { value, line: layout.salesAfterHoldingPeriod, from: layout.salesCoin, to: layout.salesFees })];

/** Hint for the carry-back waiver field (only when it matters: a loss that is or could have been carried back). */
function carryBackSteps({ year, waivedCarryBack, losses }: AnlageSoInput, { lossCarryBackWaiver: line }: AnlageSoLayout): Explanation {
  const toYear = year - 1;
  if (waivedCarryBack) return [step('fact', 'form.lossCarryBackWaived', { line, toYear }, 'DE.23.LOSS_CARRYOVER')];
  if (new Decimal(losses.carriedBackOutEur).greaterThan(0)) return [step('fact', 'form.lossCarryBackOption', { line, toYear }, 'DE.23.LOSS_CARRYOVER')];
  return [];
}
