import { Decimal, ZERO, min } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import type { Explanation } from '../../explain/explanation.js';
import { isSecurityToken } from '../../securities.js';
import type { CapitalIncomeRecord, CapitalIncomeYear, CapitalTotals, Disposal, EngineSettings, FormLine, IncomeRecord, LotMatch, TaxInputs } from '../../types.js';
import { capitalOverYears, type CapitalState } from './capital-offset.js';
import { anlageKapLayout, wholeEuros, type AnlageKapLayout } from './forms.js';
import { flatTax, hadDerivativeLossCap, saverAllowance } from './thresholds.js';
import { step } from './step.js';

/**
 * Capital income (§ 20 EStG) across years — the results of derivative positions
 * (Termingeschäfte), sales of shares and ETFs in token form, with the 2027 reform
 * draft switched on also gains on new holdings and staking/lending rewards from
 * 2027, plus other capital income the user entered.
 *
 * Two passes, because a loss goes on into later years:
 *   1. per year: everything is netted, profits − losses − fees of the crypto
 *      records plus other capital income entered (draftYear): one general loss
 *      pot; the separate pot for share losses, § 20 Abs. 6 S. 4, is the user's
 *      business when entering the other figure (a loss entered says so). Actual expenses are not
 *      deductible (Abs. 9 S. 1).
 *   2. across years: losses brought forward, then the saver's allowance
 *      (capital-offset.ts). What is left is taxed at 25 % plus solidarity
 *      surcharge (§ 32d Abs. 1, 3 EStG; § 3 Abs. 3 S. 2, § 4 S. 4 SolZG) —
 *      shown as an estimate; explanations and form lines (finishYear).
 *
 * Years without data count as years without capital income.
 */

const DERIVATIVES = 'DE.20.DERIVATIVES';
const LOSSES = 'DE.20.LOSSES';
const ALLOWANCE = 'DE.20.ALLOWANCE';
const FLAT_TAX = 'DE.20.FLAT_TAX';
const REFORM = 'DE.REFORM_2027';
const SECURITY = 'DE.20.SECURITY_TOKEN';

/** Everything the engine recorded that can be capital income. */
export interface CapitalSources {
  records: CapitalIncomeRecord[];
  disposals: Disposal[];
  incomes: IncomeRecord[];
}

const capitalMatches = (d: Disposal): LotMatch[] => d.matches.filter((m) => m.regime === 'capital');

function totalsOf(...sums: [gains: Decimal, losses: Decimal, fees: Decimal]): CapitalTotals {
  const [gains, losses, fees] = sums.map(euroTotal) as [Decimal, Decimal, Decimal];
  return { gainsEur: gains.toString(), lossesEur: losses.toString(), feesEur: fees.toString(), netEur: gains.minus(losses).minus(fees).toString() };
}

/** Gains / losses (before selling costs, unlike the private sales in sales.ts) and selling costs of the capital parts of disposals. */
function capitalSaleTotals(disposals: Disposal[]): CapitalTotals {
  let gains = ZERO;
  let losses = ZERO;
  let fees = ZERO;
  for (const m of disposals.flatMap(capitalMatches)) {
    const result = new Decimal(m.proceedsEur).minus(m.costEur);
    if (result.greaterThan(0)) gains = gains.plus(result);
    else losses = losses.plus(result.negated());
    fees = fees.plus(m.feesEur);
  }
  return totalsOf(gains, losses, fees);
}

/** Gross totals of the records: positive results, negative results, fees. */
export function capitalTotals(records: CapitalIncomeRecord[]): CapitalTotals {
  let gains = ZERO;
  let losses = ZERO;
  let fees = ZERO;
  for (const r of records) {
    const result = new Decimal(r.resultEur);
    if (result.greaterThan(0)) gains = gains.plus(result);
    else losses = losses.plus(result.negated());
    fees = fees.plus(r.feesEur);
  }
  return totalsOf(gains, losses, fees);
}

/** Years that need a capital-income figure: with capital income in the data or other capital income entered. */
export function capitalYears(sources: CapitalSources, inputs: TaxInputs): number[] {
  const entered = Object.entries(inputs.years ?? {})
    .filter(([, i]) => i.otherCapitalIncomeEur !== undefined && !new Decimal(i.otherCapitalIncomeEur).isZero())
    .map(([y]) => Number(y));
  return [
    ...new Set([
      ...sources.records.map((r) => r.taxYear),
      ...sources.disposals.filter((d) => capitalMatches(d).length > 0).map((d) => d.taxYear),
      ...sources.incomes.filter((i) => i.regime === 'capital').map((i) => i.taxYear),
      ...entered,
    ]),
  ].sort((a, b) => a - b);
}

/** The capital-income figure of every year in `years`; the loss carry-forward runs through them in order. */
export function buildCapitalYears(
  years: number[],
  sources: CapitalSources,
  inputs: TaxInputs,
  settings: Pick<EngineSettings, 'securityTokens'>,
): Map<number, CapitalIncomeYear> {
  const drafts = years.map((year) =>
    draftYear(
      year,
      {
        records: sources.records.filter((r) => r.taxYear === year),
        disposals: sources.disposals.filter((d) => d.taxYear === year && capitalMatches(d).length > 0),
        incomes: sources.incomes.filter((i) => i.taxYear === year && i.regime === 'capital'),
      },
      inputs,
      settings,
    ),
  );
  const [states] = capitalOverYears([new Map(drafts.map((d) => [d.year, { year: d.year, total: d.total, allowanceElsewhere: d.elsewhere }]))], () => false);
  return new Map(drafts.map((d) => [d.year, finishYear(d, states!.get(d.year)!, inputs)]));
}

/** Pass 1: everything about a year that does not depend on other years. */
interface YearDraft {
  year: number;
  sources: CapitalSources;
  securities: Disposal[];
  newHoldings: Disposal[];
  derivatives: CapitalTotals;
  securitySales: CapitalTotals;
  cryptoSales: CapitalTotals;
  cryptoIncome: Decimal;
  /** Capital income in the data. */
  net: Decimal;
  /** Entered by the user. */
  other: Decimal;
  total: Decimal;
  /** The part of the allowance banks used, at most all of it. */
  elsewhere: Decimal;
}

function draftYear(year: number, sources: CapitalSources, inputs: TaxInputs, settings: Pick<EngineSettings, 'securityTokens'>): YearDraft {
  // the jurisdiction made every sale of a security token capital income, whenever bought; the other capital sales are
  // new holdings of the reform draft
  const securities = sources.disposals.filter((d) => isSecurityToken(d.asset, settings));
  const newHoldings = sources.disposals.filter((d) => !isSecurityToken(d.asset, settings));
  const derivatives = capitalTotals(sources.records);
  const securitySales = capitalSaleTotals(securities);
  const cryptoSales = capitalSaleTotals(newHoldings);
  const cryptoIncome = euroTotal(sources.incomes.reduce((a, i) => a.plus(i.valueEur), ZERO));
  const net = euroTotal(new Decimal(derivatives.netEur).plus(securitySales.netEur).plus(cryptoSales.netEur).plus(cryptoIncome));
  const other = new Decimal(inputs.years?.[year]?.otherCapitalIncomeEur ?? 0);
  const elsewhere = min(saverAllowance(year), new Decimal(inputs.years?.[year]?.allowanceUsedElsewhereEur ?? 0));
  return { year, sources, securities, newHoldings, derivatives, securitySales, cryptoSales, cryptoIncome, net, other, total: euroTotal(net.plus(other)), elsewhere };
}

function finishYear(draft: YearDraft, state: CapitalState, inputs: TaxInputs): CapitalIncomeYear {
  const { year, securities, newHoldings, derivatives, securitySales, cryptoSales, cryptoIncome, net, other, total, elsewhere } = draft;
  const { records, disposals, incomes } = draft.sources;
  const { broughtForward, used, allowance: allowanceUsed, taxable, remaining } = state;
  const hasCrypto = records.length + disposals.length + incomes.length > 0;
  const limit = saverAllowance(year);
  const tax = flatTax(taxable);
  const active = hasCrypto || !other.isZero() || broughtForward.greaterThan(0);

  const explanation: Explanation = [];
  if (records.length > 0) {
    explanation.push(
      step('calculation', 'capital.derivatives', {
        year,
        count: records.length,
        gains: derivatives.gainsEur,
        losses: derivatives.lossesEur,
        fees: derivatives.feesEur,
        net: derivatives.netEur,
      }, DERIVATIVES),
    );
  }
  if (securities.length > 0) {
    explanation.push(
      step('calculation', 'capital.securitySales', {
        count: securities.length,
        gains: securitySales.gainsEur,
        losses: securitySales.lossesEur,
        fees: securitySales.feesEur,
        net: securitySales.netEur,
      }, SECURITY),
    );
  }
  if (newHoldings.length > 0) {
    explanation.push(
      step('calculation', 'capital.cryptoSales', {
        count: newHoldings.length,
        gains: cryptoSales.gainsEur,
        losses: cryptoSales.lossesEur,
        fees: cryptoSales.feesEur,
        net: cryptoSales.netEur,
      }, REFORM),
    );
  }
  if (incomes.length > 0) explanation.push(step('calculation', 'capital.cryptoIncome', { count: incomes.length, total: cryptoIncome.toString() }, REFORM));
  if (hasCrypto) explanation.push(step('assumption', 'capital.noWithholding', {}, FLAT_TAX), ...lossCapNote(year, records));
  if (!other.isZero()) {
    explanation.push(
      step('fact', 'capital.other', { other: other.toString() }),
      ...(other.lessThan(0) ? [step('assumption', 'capital.otherLoss', {}, LOSSES)] : []),
      step('calculation', 'capital.total', { crypto: net.toString(), other: other.toString(), total: total.toString() }, LOSSES),
    );
  } else if (hasCrypto) {
    explanation.push(step('assumption', 'capital.noOther', {}, ALLOWANCE));
  }
  if (total.lessThan(0)) explanation.push(step('rule', 'capital.loss', { loss: total.negated().toString() }, LOSSES));
  if (broughtForward.greaterThan(0)) {
    explanation.push(
      used.greaterThan(0)
        ? step('rule', 'capital.forwardUsed', { available: broughtForward.toString(), used: used.toString() }, LOSSES)
        : step('rule', 'capital.forwardKept', { available: broughtForward.toString() }, LOSSES),
    );
  }
  if (active && elsewhere.greaterThan(0)) {
    explanation.push(step('fact', 'capital.allowanceElsewhere', { limit: limit.toString(), elsewhere: elsewhere.toString(), left: limit.minus(elsewhere).toString() }, ALLOWANCE));
  }
  if (allowanceUsed.greaterThan(0)) {
    explanation.push(step('rule', 'capital.allowance', { limit: limit.toString(), used: allowanceUsed.toString(), rest: taxable.toString() }, ALLOWANCE));
  }
  if (active) explanation.push(step('calculation', 'capital.taxable', { taxable: taxable.toString() }, ALLOWANCE));
  if (taxable.greaterThan(0)) explanation.push(step('calculation', 'capital.tax', { taxable: taxable.toString(), tax: tax.toString() }, FLAT_TAX));
  if (remaining.greaterThan(0)) explanation.push(step('calculation', 'capital.remaining', { year, remaining: remaining.toString() }, LOSSES));
  if (broughtForward.greaterThan(0) || remaining.greaterThan(0)) explanation.push(step('assumption', 'capital.estimate', {}, LOSSES));

  return {
    recordIds: records.map((r) => r.id),
    disposalIds: newHoldings.map((d) => d.id),
    securityDisposalIds: securities.map((d) => d.id),
    incomeIds: incomes.map((i) => i.id),
    derivatives,
    securitySales,
    cryptoSales,
    cryptoIncomeEur: cryptoIncome.toString(),
    netEur: net.toString(),
    otherNetEur: other.toString(),
    totalNetEur: total.toString(),
    lossBroughtForwardEur: broughtForward.toString(),
    lossUsedEur: used.toString(),
    lossRemainingEur: remaining.toString(),
    allowanceEur: limit.toString(),
    allowanceUsedEur: allowanceUsed.toString(),
    allowanceUsedElsewhereEur: elsewhere.toString(),
    taxableEur: taxable.toString(),
    estimatedTaxEur: tax.toString(),
    formLines: hasCrypto ? kapLines(year, { records, disposals: newHoldings, incomes }, securities, inputs.years?.[year]?.allowanceUsedElsewhereEur === undefined ? undefined : elsewhere) : [],
    explanation,
  };
}

/** The cap on losses from derivatives, known to people from their earlier returns: it no longer applies. */
function lossCapNote(year: number, records: CapitalIncomeRecord[]): Explanation {
  if (!hadDerivativeLossCap(year) || !records.some((r) => new Decimal(r.netEur).lessThan(0))) return [];
  return [step('fact', 'capital.lossCapRepealed', { year }, LOSSES)];
}

/**
 * Anlage KAP lines for capital income of a foreign platform (no German tax
 * withheld). Gains and losses per item after its fees: a fee belongs to the
 * position (or sale) it was charged for (§ 20 Abs. 4 S. 1, 5 EStG).
 * `sources.disposals`: new holdings (reform draft); `securities`: sales of security tokens; `elsewhere`: the allowance
 * banks used for income not declared, undefined if the user has not said.
 */
function kapLines(year: number, sources: CapitalSources, securities: Disposal[], elsewhere: Decimal | undefined): FormLine[] {
  const layout = anlageKapLayout(year);
  if (!layout) return [];
  const derivativeOnly = layout.derivativeLosses.mode === 'separate';
  const securityItems = securities.flatMap(capitalMatches).map((m) => new Decimal(m.gainEur));
  // Reform items (new holdings, Nr. 12 income) only exist from 2027, i.e. with the netted layout.
  const items = [
    ...sources.records.map((r) => new Decimal(r.netEur)),
    ...(derivativeOnly ? [] : securityItems),
    ...(derivativeOnly ? [] : sources.disposals.flatMap(capitalMatches).map((m) => new Decimal(m.gainEur))),
    ...(derivativeOnly ? [] : sources.incomes.map((i) => new Decimal(i.valueEur))),
  ];
  const reformItems = !derivativeOnly && sources.disposals.length + sources.incomes.length > 0;
  let gains = ZERO;
  let losses = ZERO;
  for (const net of items) {
    if (net.greaterThan(0)) gains = gains.plus(net);
    else losses = losses.plus(net.negated());
  }
  [gains, losses] = [euroTotal(gains), euroTotal(losses)];
  const net = gains.minus(losses);
  const line = (field: { line: string; kz: string }, label: string, value: Decimal, side: 'income' | 'cost', explanation: Explanation): FormLine => ({
    form: 'Anlage KAP',
    line: `Zeile ${field.line}`,
    label: `${label} (Kz ${field.kz})`,
    valueEur: value.toDecimalPlaces(2).toString(),
    entryEur: wholeEuros(value, side).toString(),
    explanation: layout.provisional ? [...explanation, step('warning', 'form.provisionalKap', { year, basedOn: layout.basedOn })] : explanation,
  });
  // the form asks for it in any case: „ggf. „0““
  const allowance = line(layout.allowanceUsedElsewhere, 'In Anspruch genommener Sparer-Pauschbetrag für nicht erklärte Kapitalerträge', elsewhere ?? ZERO, 'income', [
    step('fact', 'kap.allowanceLine', {}, ALLOWANCE),
    elsewhere ? step('fact', 'kap.allowanceEntered', { elsewhere: elsewhere.toString() }, ALLOWANCE) : step('assumption', 'kap.allowanceAssumed', {}, ALLOWANCE),
  ]);
  const hints = [...formHints(layout), ...(reformItems ? [step('warning', 'kap.reformDraft', {}, REFORM)] : [])];
  const d = layout.derivativeLosses;
  if (d.mode === 'separate') {
    // Derivative losses have a line of their own; gains and losses of other items are netted in the foreign income, and
    // the line for the losses contained in it is not verified for these years.
    const securityNet = euroTotal(securityItems.reduce((a, v) => a.plus(v), ZERO));
    const securityLosses = euroTotal(securityItems.filter((v) => v.lessThan(0)).reduce((a, v) => a.minus(v), ZERO));
    const lines: FormLine[] = [
      allowance,
      line(layout.foreignIncome, 'Ausländische Kapitalerträge', gains.plus(securityNet), 'income', [
        step('calculation', 'kap.foreignGains', { gains: gains.toString(), lossLine: d.losses.line }, DERIVATIVES),
        ...(securityItems.length > 0 ? [step('calculation', 'kap.securityNet', { net: securityNet.toString() }, SECURITY)] : []),
        ...(securityLosses.greaterThan(0) ? [step('warning', 'kap.securityLossesUnverified', { losses: securityLosses.toString(), year }, SECURITY)] : []),
        ...hints,
        step('fact', 'form.wholeEuros', {}),
      ]),
    ];
    if (gains.greaterThan(0)) lines.push(line(d.gains, 'Darin enthaltene Gewinne aus Termingeschäften', gains, 'income', [step('fact', 'kap.derivativeGains', { line: layout.foreignIncome.line }, DERIVATIVES)]));
    if (losses.greaterThan(0)) lines.push(line(d.losses, 'Verluste aus Termingeschäften', losses, 'cost', [step('calculation', 'kap.derivativeLosses', { losses: losses.toString(), line: layout.foreignIncome.line }, DERIVATIVES)]));
    return lines;
  }
  const lines: FormLine[] = [
    allowance,
    line(layout.foreignIncome, 'Ausländische Kapitalerträge', net, 'income', [
      step('calculation', 'kap.foreignNet', { gains: gains.toString(), losses: losses.toString(), net: net.toString() }, DERIVATIVES),
      ...hints,
      step('fact', 'form.wholeEuros', {}),
    ]),
  ];
  if (losses.greaterThan(0)) lines.push(line(d.contained, 'Darin enthaltene Verluste (ohne Aktienveräußerungsverluste)', losses, 'cost', [step('calculation', 'kap.containedLosses', { losses: losses.toString(), line: layout.foreignIncome.line }, DERIVATIVES)]));
  return lines;
}

function formHints(layout: AnlageKapLayout): Explanation {
  return [
    step('fact', 'kap.foreignIncomeWhy', {}, FLAT_TAX),
    step('fact', 'kap.favourableTest', { line: layout.favourableTest.line }, FLAT_TAX),
  ];
}
