import { ENGINE_VERSION, type PriceTable } from '@rechenblock/tax-engine';
import { figuresOf, type TaxCase } from '@rechenblock/tax-engine/cases';
import { disguise, writeTransactions } from '@rechenblock/tax-engine/csv';
import { calculateAll, type Outcome, type PlaygroundInput } from './calculate';

/** From what is on the screen to the two files of a test case that can be shown to others: docs/cases.md. */

const ISSUES = 'https://github.com/rechenblock/tax-engine/issues/new';
/** GitHub refuses longer addresses. */
const LONGEST_LINK = 7500;

export interface CaseText {
  csv: string;
  json: string;
}

const isEmpty = (x: object) => Object.keys(x).length === 0;

/** Rules the sales and incomes rest on, each once. */
function rulesOf({ result }: Outcome): string[] {
  const steps = [...result.disposals.flatMap((d) => [...d.explanation, ...d.matches.map((m) => m.holding)]), ...result.incomes.flatMap((i) => i.explanation)];
  return [...new Set(steps.flatMap((s) => (s.rule && s.rule !== 'DE.VALUATION' ? [s.rule] : [])))];
}

/** Names, notes, times and real amounts are gone; the figures in `expect` are those the engine gives now. */
export function disguisedCase(input: PlaygroundInput, outcome: Outcome, factor: string, about: string): CaseText {
  const covered = disguise({ ...input, transactions: outcome.transactions, valuesEur: outcome.valuesEur }, { factor });
  const csv = writeTransactions(covered.transactions, covered.valuesEur);
  const again = calculateAll({ ...covered, csv, settings: input.settings });
  const { years, sales, income, issues } = figuresOf(again.result);
  const prices: PriceTable = Object.fromEntries(Object.entries(covered.prices).filter(([, days]) => !isEmpty(days)));
  const taxCase: TaxCase = {
    $schema: '../case.schema.json',
    title: 'What this case shows, in a few words',
    about,
    rules: rulesOf(again),
    ...(isEmpty(prices) ? {} : { prices }),
    ...(isEmpty(input.settings) ? {} : { settings: input.settings }),
    ...(isEmpty(covered.overrides) ? {} : { overrides: covered.overrides }),
    ...(isEmpty(covered.taxInputs) ? {} : { taxInputs: covered.taxInputs }),
    expect: { years, sales, income, issues },
  };
  return { csv, json: `${JSON.stringify(taxCase, null, 2)}\n` };
}

/** A GitHub form with everything filled in; undefined when it is too much for a link and has to be pasted. */
export function issueLink(kind: 'wrong-figure' | 'case', { csv, json }: CaseText, about: string): string | undefined {
  const fields = { template: `${kind}.yml`, [kind === 'case' ? 'about' : 'wrong']: about, transactions: csv, case: json, ...(kind === 'case' ? {} : { version: ENGINE_VERSION }) };
  const link = `${ISSUES}?${new URLSearchParams(fields).toString()}`;
  return link.length > LONGEST_LINK ? undefined : link;
}

export const emptyForm = (kind: 'wrong-figure' | 'case') => `${ISSUES}?template=${kind}.yml`;

/** A number nobody would guess, so that amounts cannot be traced back: 0.21 … 2.99. */
export function randomFactor(): string {
  const steps = 279;
  // the 65,536 numbers are no multiple of 279: those above the last whole one are drawn again, or small factors would come more often
  for (;;) {
    const [n = 0] = crypto.getRandomValues(new Uint16Array(1));
    if (n < 65_536 - (65_536 % steps)) return ((21 + (n % steps)) / 100).toFixed(2);
  }
}
