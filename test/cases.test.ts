import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';
import { CASES, generated, listCases, onDisk, readCase, RULES_WITHOUT_CASE } from '../scripts/case-files.js';
import { runCase } from '../src/cases/index.js';
import { inputProblems } from '../src/cli/input-file.js';
import { readTransactions, writeTransactions } from '../src/csv/index.js';
import { DE_RULES } from '../src/jurisdictions/de/index.js';

/** Every folder in cases/ is a test: docs/cases.md. */

const valid = new Ajv({ allowUnionTypes: true }).compile(JSON.parse(readFileSync(`${CASES}case.schema.json`, 'utf8')) as object);
const cases = listCases().map(readCase);

describe.each(cases)('case $slug', ({ slug, taxCase, csv }) => {
  const { problems, runs } = runCase(taxCase, csv);

  it('is written as docs/cases.md says', () => {
    valid(taxCase);
    expect(valid.errors ?? []).toEqual([]);
    expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(problems).toEqual([]);
    // a setting with a typing mistake would change nothing, and the case would show the default
    for (const { settings = {}, overrides = {}, taxInputs = {} } of [taxCase, ...(taxCase.views ?? [])]) expect(inputProblems({ settings, overrides, taxInputs })).toEqual([]);
    expect(taxCase.rules.filter((id) => !(id in DE_RULES))).toEqual([]);
  });

  it.each(runs)('gives the expected figures: $title', (run) => {
    expect(run.differences).toEqual([]);
  });

  it('shows the rules it names: each stands in an explanation', () => {
    const said = JSON.stringify(runs.map((r) => r.result));
    expect(taxCase.rules.filter((id) => !said.includes(`"${id}"`))).toEqual([]);
  });

  it('is the same after writing and reading its table', () => {
    const { transactions, valuesEur } = readTransactions(csv);
    const again = readTransactions(writeTransactions(transactions, valuesEur));
    const plain = (list: typeof transactions) => list.map(({ source: _, ...t }) => t);
    expect(plain(again.transactions)).toEqual(plain(transactions));
    expect(again.valuesEur).toEqual(valuesEur);
  });
});

describe('all cases', () => {
  it('what is generated from them is up to date (npm run cases)', () => {
    expect([...generated(cases)].filter(([path, content]) => onDisk(path) !== content).map(([path]) => path)).toEqual([]);
  });

  it('every rule has a case, or a reason why none can show it', () => {
    const shown = new Set(cases.flatMap((c) => c.taxCase.rules));
    expect(Object.keys(DE_RULES).filter((id) => !shown.has(id)).sort()).toEqual(Object.keys(RULES_WITHOUT_CASE).sort());
  });
});
