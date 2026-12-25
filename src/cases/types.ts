import type { AssetSymbol, DecimalString, LocalDate, WalletId } from '../model/index.js';
import type { PriceTable } from '../valuation/price-table.js';
import type { EngineSettings, IncomeCategory, IssueCode, TaxInputs, UserOverrides } from '../types.js';

/**
 * A case: transactions, prices and the figures they must give, as two files a person can write without knowing the code
 * (docs/cases.md): `transactions.csv` and `case.json`, which holds a {@link TaxCase}.
 */
export interface TaxCase {
  /** Path of the JSON schema, for editors. */
  $schema?: string;
  title: string;
  /** What happens and why the figures are what they are, in plain words. */
  about: string;
  /** Ids of the rules the case shows (docs/rules-de.md). */
  rules: string[];
  /** Law, letters and rulings the expected figures rest on, where the rules' own references do not say it all. */
  basis?: string[];
  /** Euro prices for what the table does not value itself. */
  prices?: PriceTable;
  settings?: Partial<EngineSettings>;
  overrides?: UserOverrides;
  taxInputs?: TaxInputs;
  expect: ExpectedFigures;
  /** The same transactions seen another way: the other position of a disputed point, another answer of the taxpayer. */
  views?: CaseView[];
}

/** What a view states replaces the same part of the case; settings are added to those of the case. */
export interface CaseView extends Pick<TaxCase, 'settings' | 'overrides' | 'taxInputs'> {
  title: string;
  expect: ExpectedFigures;
}

/** The figures of a result a case can state. Money is rounded to the cent. */
export interface CaseFigures {
  years: Record<string, YearFigures>;
  /** Everything sold, swapped or spent, by transaction id; several sales of one transaction in the order of the engine. */
  sales: Record<string, SaleFigures | SaleFigures[]>;
  /** Income of § 22 Nr. 3 EStG, by transaction id. */
  income: Record<string, IncomeFigures | IncomeFigures[]>;
  /** What is left in each wallet at the end; a coin with nothing left is not named. */
  balances: Record<WalletId, Record<AssetSymbol, DecimalString>>;
  /** Codes of what the engine asks or warns about, each once, in alphabetical order. */
  issues: IssueCode[];
}

export interface YearFigures {
  /** § 23 EStG: gains less losses of what counts, before the exemption limit. */
  privateSalesEur: DecimalString;
  /** … what is taxable after the exemption limit and losses of other years. */
  privateSalesTaxableEur: DecimalString;
  /** Gains outside the holding period. */
  taxFreeGainEur: DecimalString;
  /** § 22 Nr. 3 EStG: income less costs, before the exemption limit. */
  otherIncomeEur: DecimalString;
  otherIncomeTaxableEur: DecimalString;
  /** § 20 EStG: net result of the year. */
  capitalIncomeEur: DecimalString;
  /** … after losses of earlier years and the saver's allowance. */
  capitalIncomeTaxableEur: DecimalString;
  /** Loss from private sales left at the end of the year. */
  lossCarriedForwardEur: DecimalString;
}

export interface SaleFigures {
  asset: AssetSymbol;
  amount: DecimalString;
  proceedsEur: DecimalString;
  costEur: DecimalString;
  feesEur: DecimalString;
  gainEur: DecimalString;
  /** The part of the gain that counts for § 23 EStG. */
  taxableGainEur: DecimalString;
  /** What was sold: amount and day of purchase of each lot, first in first out. */
  lots: { amount: DecimalString; acquired: LocalDate }[];
}

export interface IncomeFigures {
  asset: AssetSymbol;
  amount: DecimalString;
  valueEur: DecimalString;
  category: IncomeCategory;
}

type Deep<T> = T extends readonly unknown[] | string ? T : { [K in keyof T]?: Deep<T[K]> };

/** What a case states: any part of the figures. What it does not name is not checked. */
export type ExpectedFigures = Deep<CaseFigures>;
