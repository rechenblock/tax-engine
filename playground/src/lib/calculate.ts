import {
  calculate,
  collectPriceRequests,
  createPriceTable,
  type EngineInput,
  type EngineResult,
  type EngineSettings,
  type PriceTable,
  type TaxInputs,
  type UserOverrides,
} from '@rechenblock/tax-engine';
import { readTransactions, type CsvProblem } from '@rechenblock/tax-engine/csv';
import { berlinDateOf, type Transaction } from '@rechenblock/tax-engine/model';

/**
 * Everything this application does with the engine: read the table, ask which prices are needed, calculate. Copy from here;
 * the rest of the folder only shows it. docs/integration.md explains each step.
 */

/** What a person can put in. */
export interface PlaygroundInput {
  /** The table of transactions: docs/csv-format.md. */
  csv: string;
  prices: PriceTable;
  settings: Partial<EngineSettings>;
  /** Corrections and answers. */
  overrides: UserOverrides;
  taxInputs: TaxInputs;
}

/** What becomes of the input: a function of what is there now, for a file is read, and a result drawn, while somebody goes on typing. */
export type ChangeInput = (change: (now: PlaygroundInput) => Partial<PlaygroundInput>) => void;

export interface NeededPrice {
  asset: string;
  /** German calendar day. */
  day: string;
  /** Undefined: not known yet, the calculation counts 0 € and says so. */
  eur?: string;
  /** Given for the moment, not for the day. */
  exact?: true;
}

export interface Outcome {
  /** Rows that could not be read. They are missing in the calculation. */
  problems: CsvProblem[];
  transactions: Transaction[];
  valuesEur: Record<string, string>;
  needed: NeededPrice[];
  result: EngineResult;
}

/** Of several moments of one day the one that asks most: a price that is missing before one for the day, that before one for a moment. */
const open = (p: NeededPrice): number => (p.eur === undefined ? 2 : p.exact ? 0 : 1);

export function calculateAll(input: PlaygroundInput): Outcome {
  // 1. transactions
  const { transactions, valuesEur, problems } = readTransactions(input.csv);

  // 2. which prices does the calculation need? The engine looks nothing up, it asks.
  const question: Omit<EngineInput, 'prices'> = {
    transactions,
    settings: input.settings,
    overrides: { ...input.overrides, transactionValuesEur: { ...valuesEur, ...input.overrides.transactionValuesEur } },
    taxInputs: input.taxInputs,
  };
  const prices = createPriceTable(input.prices, { provider: 'entered by hand' });
  const needed = new Map<string, NeededPrice>();
  for (const { asset, timestamp } of collectPriceRequests(question)) {
    const day = berlinDateOf(timestamp);
    const price = prices.get(asset, timestamp);
    const key = `${asset} ${day}`;
    const next: NeededPrice = { asset, day, ...(price ? { eur: price.eur } : {}), ...(price && price.source.at !== day ? { exact: true } : {}) };
    const known = needed.get(key);
    if (!known || open(next) > open(known)) needed.set(key, next);
  }

  // 3. the result, with every explanation in it
  const result = calculate({ ...question, prices });
  return { problems, transactions, valuesEur, needed: [...needed.values()].sort((a, b) => a.asset.localeCompare(b.asset) || a.day.localeCompare(b.day)), result };
}

/**
 * The same for whatever somebody typed: what the engine refuses (a day no calendar has) comes back as its words, with only the
 * table read, for the page to go on.
 */
export function tryAll(input: PlaygroundInput): { outcome: Outcome; refused?: string } {
  try {
    return { outcome: calculateAll(input) };
  } catch (e) {
    return { outcome: calculateAll({ csv: input.csv, prices: {}, settings: {}, overrides: {}, taxInputs: {} }), refused: e instanceof Error ? e.message : String(e) };
  }
}

/** A price list loaded over what is there: each price takes the place of the one of the same day or moment, however that is written. */
export function withPrices(prices: PriceTable, loaded: PriceTable): PriceTable {
  const time = (at: string) => (at.length > 10 ? Date.parse(at) : at);
  const merged = Object.entries(loaded).map(([asset, list]) => {
    const times = new Set(Object.keys(list).map(time));
    return [asset, { ...Object.fromEntries(Object.entries(prices[asset] ?? {}).filter(([at]) => !times.has(time(at)))), ...list }] as const;
  });
  return { ...prices, ...Object.fromEntries(merged) };
}

/** The price table with one day's price changed; an empty one is taken out. */
export function withPrice(prices: PriceTable, asset: string, day: string, eur: string): PriceTable {
  const { [day]: _, ...others } = prices[asset] ?? {};
  return { ...prices, [asset]: eur.trim() === '' ? others : { ...others, [day]: eur.trim() } };
}
