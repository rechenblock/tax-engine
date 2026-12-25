import { readTransactions, type CsvProblem } from '../csv/index.js';
import { calculate } from '../engine.js';
import { collectPriceRequests } from '../price-requests.js';
import type { EngineInput, EngineResult, PriceRequest } from '../types.js';
import { createPriceTable } from '../valuation/price-table.js';
import { differences, figuresOf, type FigureDifference } from './figures.js';
import type { CaseFigures, TaxCase } from './types.js';

export interface CaseRun {
  /** The case itself, or the title of one of its views. */
  title: string;
  input: EngineInput;
  result: EngineResult;
  figures: CaseFigures;
  differences: FigureDifference[];
  /** Prices the calculation asked for and the case does not give. */
  missingPrices: PriceRequest[];
}

export interface CaseOutcome {
  /** Rows of the table that could not be read; a case has none. */
  problems: CsvProblem[];
  /** First the case with its own settings, then each view. */
  runs: CaseRun[];
}

/** Calculates a case and each of its views and compares the figures with those it states. */
export function runCase(taxCase: TaxCase, csv: string): CaseOutcome {
  const { transactions, valuesEur, problems } = readTransactions(csv);
  const prices = createPriceTable(taxCase.prices ?? {}, { provider: 'case' });
  const runs = [taxCase, ...(taxCase.views ?? [])].map((view) => {
    const overrides = view.overrides ?? taxCase.overrides;
    const taxInputs = view.taxInputs ?? taxCase.taxInputs;
    const input: EngineInput = {
      transactions,
      prices,
      settings: { ...taxCase.settings, ...view.settings },
      overrides: { ...overrides, transactionValuesEur: { ...valuesEur, ...overrides?.transactionValuesEur } },
      ...(taxInputs ? { taxInputs } : {}),
    };
    const result = calculate(input);
    const figures = figuresOf(result);
    const missingPrices = collectPriceRequests(input).filter((r) => !prices.get(r.asset, r.timestamp));
    return { title: view.title, input, result, figures, differences: differences(view.expect, figures), missingPrices };
  });
  return { problems, runs };
}
