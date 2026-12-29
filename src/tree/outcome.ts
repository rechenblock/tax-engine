import { figuresOf, type ExpectedFigures } from '../cases/index.js';
import { readTransactions } from '../csv/index.js';
import { calculate } from '../engine.js';
import type { Explanation } from '../explain/explanation.js';
import { Decimal, type AssetAmount, type DecimalString, type LocalDate, type Transaction } from '../model/index.js';
import type { EngineResult, IssueCode, NeutralEvent, TaxYearReport } from '../types.js';
import { createPriceTable } from '../valuation/price-table.js';
import type { Decision } from './decisions.js';
import type { Pot } from './types.js';

/** What the engine decides about the rows an answer is about. In words: `verdictText`. */
export type Verdict =
  /** Sold: counts for private sales or capital income, does not count after the holding period, or was before the move to Germany. */
  | { kind: 'sale'; as: 'sales' | 'capital' | 'not-taxed' | 'before-residence'; what: AssetAmount; gainEur: DecimalString }
  | { kind: 'income'; as: 'income' | 'capital'; valueEur: DecimalString }
  /** The settled result of a derivative. */
  | { kind: 'result'; netEur: DecimalString }
  | { kind: 'neutral'; event: NeutralEvent['kind'] }
  | { kind: 'purchase'; costEur: DecimalString }
  /** The engine asks (`question`) or points something out (`hint`). */
  | { kind: 'question' | 'hint' };

/** A part of the working: about one event, one sum of a year, or one open point. */
export interface Working {
  about: { kind: 'sale' | 'income' | 'result' | 'neutral'; date: LocalDate; what: AssetAmount } | { kind: 'year'; year: number; pot: Pot } | { kind: 'question' | 'hint' };
  steps: Explanation;
}

export interface CalculatedOutcome {
  transactions: Transaction[];
  /** The rows the answer is about. */
  about: Set<string>;
  verdicts: Verdict[];
  /** What is taxed in the end, by year; a sum with nothing in it is not named. */
  taxable: Record<number, Partial<Record<Pot, DecimalString>>>;
  working: Working[];
  /** Every rule named in the working, in the order of its first use. */
  rules: string[];
  result: EngineResult;
}

/** The columns of an example's rows. */
export const EXAMPLE_COLUMNS = ['time', 'wallet', 'type', 'in_amount', 'in_asset', 'out_amount', 'out_asset', 'fee_amount', 'fee_asset', 'id'] as const;

/** The table of an example, as `readTransactions`, the command line and the playground read it. */
export const tableOf = ({ rows }: Pick<Decision, 'rows'>): string => `${[EXAMPLE_COLUMNS.join(','), ...rows].join('\n')}\n`;

const FIGURES = { sales: 'privateSalesTaxableEur', income: 'otherIncomeTaxableEur', capital: 'capitalIncomeTaxableEur' } as const satisfies Record<Pot, string>;

/** The amounts worked out by hand, as the figures of a case state them. */
export const expectedOf = ({ taxable }: Pick<Decision, 'taxable'>): ExpectedFigures => ({
  years: Object.fromEntries(Object.entries(taxable).map(([year, pots]) => [year, Object.fromEntries(Object.entries(pots).map(([pot, eur]) => [FIGURES[pot as Pot], eur]))])),
});

/** The examples do not say where their euros came from: what the engine notes about that has nothing to do with the answer. */
const WITHOUT_EUROS = 'negative-fiat-balance' satisfies IssueCode;

/**
 * Calculates the history of a decision and picks out what the engine says about the rows it is about. `priceSource` is the word for
 * where the invented prices come from, in the language of the reader.
 */
export function outcomeOf(decision: Decision, priceSource = 'example'): CalculatedOutcome {
  const { settings, overrides, taxInputs, prices = {} } = decision;
  const { transactions, valuesEur, problems } = readTransactions(tableOf(decision));
  if (problems.length > 0) throw new Error(`${decision.id}: ${problems.map((p) => `line ${p.line}: ${p.message}`).join('; ')}`);
  const result = calculate({
    transactions,
    prices: createPriceTable(prices, { provider: priceSource }),
    settings,
    overrides: { ...overrides, transactionValuesEur: { ...valuesEur, ...overrides?.transactionValuesEur } },
    taxInputs,
  });
  const { years: figures } = figuresOf(result);
  const about = new Set(decision.about ?? transactions.slice(-1).map((t) => t.id));

  const events = eventsOf(result).filter((e) => e.txIds.some((id) => about.has(id)));
  const issues = result.issues.filter((i) => i.code !== WITHOUT_EUROS && i.txIds.some((id) => about.has(id)));
  const verdicts = events.flatMap((e) => e.verdicts);
  // that something was bought is only worth saying where nothing else happened
  if (verdicts.length === 0) verdicts.push(...result.openLots.filter((l) => about.has(l.originTxId)).map((l): Verdict => ({ kind: 'purchase', costEur: l.remainingCostEur })));
  verdicts.push(...issues.map((i): Verdict => ({ kind: i.severity === 'info' ? 'hint' : 'question' })));

  const years = result.years.map((y) => ({ year: y.year, pots: potsOf(y, result) })).filter((y) => y.pots.length > 0);
  const working: Working[] = [
    ...events.map((e) => e.working),
    ...issues.map((i): Working => ({ about: { kind: i.severity === 'info' ? 'hint' : 'question' }, steps: i.explanation })),
    ...years.flatMap(({ year, pots }) => pots.map(({ pot, steps }): Working => ({ about: { kind: 'year', year, pot }, steps }))),
  ];
  return {
    transactions,
    about,
    verdicts: unique(verdicts),
    taxable: Object.fromEntries(years.map(({ year, pots }) => [year, Object.fromEntries(pots.map(({ pot }) => [pot, figures[year]![FIGURES[pot]]]))])),
    working: working.map(({ about, steps }) => ({ about, steps: unique(steps) })),
    rules: [...new Set(working.flatMap(({ steps }) => steps.flatMap((s) => s.rule ?? [])))],
    result,
  };
}

interface Event {
  txIds: string[];
  verdicts: Verdict[];
  working: Working;
}

/** Everything the engine recorded, in the order it happened. */
function eventsOf({ disposals, incomes, capitalIncome, neutralEvents }: EngineResult): Event[] {
  const event = (kind: 'sale' | 'income' | 'result' | 'neutral', r: AssetAmount & { timestamp: number; date: LocalDate }, txIds: string[], verdicts: Verdict[], steps: Explanation) => ({
    at: r.timestamp,
    txIds,
    verdicts,
    working: { about: { kind, date: r.date, what: { asset: r.asset, amount: r.amount } }, steps },
  });
  return [
    ...neutralEvents.map((e) => event('neutral', e, e.txIds, [{ kind: 'neutral', event: e.kind }], e.explanation)),
    ...disposals.map((d) => event('sale', d, [d.txId], salesOf(d), [...d.explanation, ...d.matches.map((m) => m.holding)])),
    ...incomes.map((i) => event('income', i, [i.txId], [{ kind: 'income', as: i.regime ?? 'income', valueEur: i.valueEur }], i.explanation)),
    ...capitalIncome.map((c) => event('result', c, [c.txId], [{ kind: 'result', netEur: c.netEur }], c.explanation)),
  ].sort((a, b) => a.at - b.at);
}

/** A total and its limit share a step, two rows can have the same outcome: said once. */
function unique<T>(list: readonly T[]): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const key = JSON.stringify(item);
    return !seen.has(key) && seen.add(key);
  });
}

/** A sale over several purchases can count in part. */
function salesOf({ asset, amount, matches, outsideLiability, gainEur, taxableGainEur, taxFreeGainEur, capitalGainEur }: EngineResult['disposals'][number]): Verdict[] {
  if (outsideLiability) return [{ kind: 'sale', as: 'before-residence', what: { asset, amount }, gainEur }];
  const part = (as: 'sales' | 'capital' | 'not-taxed', eur: DecimalString | undefined): Verdict[] => {
    const lots = matches.filter((m) => (m.regime === 'capital' ? 'capital' : m.taxable ? 'sales' : 'not-taxed') === as);
    if (lots.length === 0) return [];
    return [{ kind: 'sale', as, what: { asset, amount: lots.reduce((sum, m) => sum.plus(m.amount), new Decimal(0)).toFixed() }, gainEur: eur ?? '0' }];
  };
  return [...part('sales', taxableGainEur), ...part('capital', capitalGainEur), ...part('not-taxed', taxFreeGainEur)];
}

/** The sums of a year something went into. */
function potsOf({ year, privateSales, otherIncome, capitalIncome: capital }: TaxYearReport, { disposals }: EngineResult): { pot: Pot; steps: Explanation }[] {
  const privately = disposals.some((d) => d.taxYear === year && !d.outsideLiability && d.matches.some((m) => m.regime !== 'capital'));
  const pots: { pot: Pot; steps: Explanation; used: boolean }[] = [
    { pot: 'sales', used: privately, steps: [...privateSales.explanation, ...privateSales.freigrenze.explanation, ...privateSales.losses.explanation] },
    { pot: 'income', used: otherIncome.incomeIds.length > 0, steps: [...otherIncome.explanation, ...otherIncome.freigrenze.explanation] },
    { pot: 'capital', used: capital.recordIds.length + capital.disposalIds.length + capital.securityDisposalIds.length + capital.incomeIds.length > 0, steps: capital.explanation },
  ];
  return pots.filter((p) => p.used);
}
