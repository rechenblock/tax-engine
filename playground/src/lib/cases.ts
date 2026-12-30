import type { Language } from '@rechenblock/tax-engine';
import type { TaxCase } from '@rechenblock/tax-engine/cases';
import { DECISION_TREE, decisionsOf, expectedOf, tableOf } from '@rechenblock/tax-engine/tree';
import type { PlaygroundInput } from './calculate';

/** The cases of the repository, to choose from, and the examples of the decision tree, which link here. */

const files = {
  ...import.meta.glob<string>('../../../cases/*/case.json', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('../../../cases/*/transactions.csv', { query: '?raw', import: 'default', eager: true }),
};

export interface SampleCase {
  slug: string;
  taxCase: TaxCase;
  csv: string;
  /** An outcome of the decision tree, not a case. */
  fromTree?: true;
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

/** An outcome of the decision tree as a case, in words of this language. */
export function exampleOf(id: string | undefined, language: Language): SampleCase | undefined {
  const decision = decisionsOf(DECISION_TREE).find((d) => d.id === id);
  if (!decision) return undefined;
  const { branch, path, view, note, rules, prices = {}, settings = {}, overrides = {}, taxInputs = {} } = decision;
  const word = language === 'de' ? 'de' : 'en';
  const title = [path.at(-1)!.answer, ...(view ? [view.if] : [])].map((t) => t[word]).join(' → ');
  const about = [branch.title[word], ...path.map((p) => `${p.ask[word]} ${p.answer[word]}`), ...(view ? [view.if[word]] : [])].join(' → ');
  return { slug: decision.id, csv: tableOf(decision), fromTree: true, taxCase: { title, about: [about, note?.[word]].filter(Boolean).join('. '), rules, prices, settings, overrides, taxInputs, expect: expectedOf(decision) } };
}

/**
 * The settings a person chose, without those that came with the case they started from: the move to Germany of an invented
 * person says nothing about somebody else's table.
 */
function ownSettings(settings: PlaygroundInput['settings'], sample: SampleCase | undefined): PlaygroundInput['settings'] {
  const ofCase = sample?.taxCase.settings ?? {};
  const same = (name: string, value: unknown) => JSON.stringify(ofCase[name as keyof typeof ofCase]) === JSON.stringify(value);
  return Object.fromEntries(Object.entries(settings).filter(([name, value]) => !same(name, value)));
}

/** Somebody's own table in the place of a case: nothing of the case stays with it. */
export const ownTable = (csv: string, settings: PlaygroundInput['settings'], sample: SampleCase | undefined): PlaygroundInput => ({ csv, prices: {}, settings: ownSettings(settings, sample), overrides: {}, taxInputs: {} });

export const inputOf = ({ taxCase, csv }: SampleCase): PlaygroundInput => ({
  csv,
  prices: taxCase.prices ?? {},
  settings: taxCase.settings ?? {},
  overrides: taxCase.overrides ?? {},
  taxInputs: taxCase.taxInputs ?? {},
});
