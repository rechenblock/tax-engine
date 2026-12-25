import type { TaxCase } from '@rechenblock/tax-engine/cases';
import type { PlaygroundInput } from './calculate';

/** The cases of the repository, to choose from. */

const files = {
  ...import.meta.glob<string>('../../../cases/*/case.json', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('../../../cases/*/transactions.csv', { query: '?raw', import: 'default', eager: true }),
};

export interface SampleCase {
  slug: string;
  taxCase: TaxCase;
  csv: string;
}

export const CASES: SampleCase[] = Object.keys(files)
  .filter((path) => path.endsWith('/case.json'))
  .map((path) => ({
    slug: path.split('/').at(-2)!,
    taxCase: JSON.parse(files[path]!) as TaxCase,
    csv: files[path.replace('case.json', 'transactions.csv')]!,
  }))
  .sort((a, b) => a.taxCase.title.localeCompare(b.taxCase.title));

export const FIRST_CASE = 'one-queue-per-wallet';

export const inputOf = ({ taxCase, csv }: SampleCase): PlaygroundInput => ({
  csv,
  prices: taxCase.prices ?? {},
  settings: taxCase.settings ?? {},
  overrides: taxCase.overrides ?? {},
  taxInputs: taxCase.taxInputs ?? {},
});
