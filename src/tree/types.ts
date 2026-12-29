import type { TaxCase } from '../cases/index.js';
import type { DecimalString } from '../model/index.js';
import type { EngineSettings } from '../types.js';

/**
 * The decision tree as data: what somebody would be asked about their coins, and for every answer a small invented history.
 * No result stands here but the taxable amounts, worked out by hand; everything else is what the engine says about the history
 * (`outcomeOf`). How it is kept complete: docs/testing.md.
 */

/** The languages the questions are written in. The explanations of the engine have more. */
export const TREE_LANGUAGES = ['en', 'de'] as const;
export type TreeLanguage = (typeof TREE_LANGUAGES)[number];
export type Text = Record<TreeLanguage, string>;

/** One of the things that happen to coins, with what has to be known about it. */
export interface Branch {
  id: string;
  title: Text;
  questions: Question[];
}

export interface Question {
  ask: Text;
  answers: Answer[];
}

/** An answer leads to further questions, to one outcome, or to several where the law can be read in more than one way. */
export type Answer = { if: Text } & ({ questions: Question[] } | (Example & Outcome) | (Example & { views: View[] }));

/** An invented history and what it shows. */
export interface Example extends Pick<TaxCase, 'prices' | 'settings' | 'overrides' | 'taxInputs'> {
  /** Rows of the table (docs/csv-format.md) in the order of `EXAMPLE_COLUMNS`. */
  rows: string[];
  /** Ids of the rows the answer is about, the others are what was before. Without it: the last row. */
  about?: string[];
  /** The rules that decide it (docs/rules-de.md). Each must turn up in what the engine says. */
  rules: string[];
  /** Larger histories about the same point: folders in cases/. */
  cases?: string[];
  /** What to look at, where the outcome alone does not say it. */
  note?: Text;
}

export interface Outcome {
  /** Never changed: links lead to it. */
  id: string;
  /** What is taxed in the end, after limits, allowance and losses, by year. Worked out by hand. */
  taxable: Record<number, Partial<Record<Pot, DecimalString>>>;
}

/** Another way to read the law, chosen by a setting (docs/settings.md). The first of a list is the engine's default. */
export interface View extends Outcome {
  if: Text;
  settings: Partial<EngineSettings>;
}

/** The three separate sums of a year: private sales (§ 23 EStG), other income (§ 22 Nr. 3), capital income (§ 20). */
export type Pot = 'sales' | 'income' | 'capital';
