import { describe, expect, it } from 'vitest';
import { listCases, readCase, RULES_WITHOUT_CASE } from '../scripts/case-files.js';
import { inputProblems, SETTINGS } from '../src/cli/input-file.js';
import { readTransactions } from '../src/csv/index.js';
import { DEFAULT_SETTINGS, type EngineSettings } from '../src/index.js';
import { DE_RULES } from '../src/jurisdictions/de/index.js';
import { TX_LABELS, type TxLabel } from '../src/model/index.js';
import { DECISION_TREE, decisionsOf, isDisputed, outcomeOf, tableOf, TREE_LANGUAGES, TREE_QUESTION, verdictText, workingTitle, type Decision, type Text } from '../src/tree/index.js';

/**
 * The decision tree says what the engine decides, and leaves nothing out: docs/testing.md, "The decision tree". What a test cannot
 * see is whether a question is well put. So whatever changes here is a reason to read the sentences around it again.
 */

const decisions = decisionsOf(DECISION_TREE);
const calculated = new Map(decisions.map((d) => [d.id, outcomeOf(d)]));
const outcome = (d: Decision) => calculated.get(d.id)!;
/** The readings of one answer together; an answer with one outcome alone. */
const answers = decisions.reduce<Decision[][]>((lists, d) => {
  const last = lists.at(-1);
  if (d.view && last?.[0]!.view && last[0]!.path.at(-1)!.answer === d.path.at(-1)!.answer) last.push(d);
  else lists.push([d]);
  return lists;
}, []);

describe.each(decisions)('$id', (d) => {
  it('is taxed as worked out by hand', () => {
    expect(outcome(d).taxable).toEqual(d.taxable);
  });

  it('is written as the engine reads it', () => {
    expect(readTransactions(tableOf(d)).problems).toEqual([]);
    expect(inputProblems({ settings: d.settings ?? {}, overrides: d.overrides ?? {}, taxInputs: d.taxInputs ?? {} })).toEqual([]);
    const { about, transactions, verdicts, result } = outcome(d);
    expect([...about].filter((id) => !transactions.some((t) => t.id === id))).toEqual([]);
    expect(verdicts).not.toEqual([]);
    // a price forgotten in the example would count as 0 €
    expect(result.issues.some((i) => i.code === 'missing-price')).toBe(d.id === 'no-price-known');
  });
});

describe('an answer', () => {
  it('names the rules that decide it: each stands in what the engine says', () => {
    const silent = answers.flatMap((readings) => readings[0]!.rules.filter((rule) => !readings.some((d) => outcome(d).rules.includes(rule))).map((rule) => `${readings[0]!.id}: ${rule}`));
    expect(silent).toEqual([]);
  });

  it('with several readings has the default first, and each reading decides something else', () => {
    const isDefault = ({ view }: Decision) => Object.entries(view!.settings).every(([name, value]) => value === DEFAULT_SETTINGS[name as keyof typeof DEFAULT_SETTINGS]);
    for (const readings of answers.filter((list) => list.length > 1)) {
      expect(readings.map(isDefault)).toEqual(readings.map((_, i) => i === 0));
      const said = readings.map((d) => JSON.stringify([outcome(d).verdicts, outcome(d).taxable]));
      expect([readings[0]!.id, new Set(said).size]).toEqual([readings[0]!.id, readings.length]);
    }
  });

  it('has an id of its own that can stand in a link', () => {
    const ids = decisions.map((d) => d.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual([]);
  });
});

describe('nothing is left out', () => {
  it('every rule decides something, or there is a reason why no example can show it', () => {
    const shown = new Set(decisions.flatMap((d) => d.rules));
    expect(Object.keys(DE_RULES).filter((id) => !shown.has(id)).sort()).toEqual(Object.keys(RULES_WITHOUT_CASE).sort());
    expect([...shown].filter((id) => !(id in DE_RULES))).toEqual([]);
  });

  it('every type of transaction happens', () => {
    const without: Partial<Record<TxLabel, string>> = {
      'non-taxable-in': 'euros from a bank account: nothing is decided about them',
      'non-taxable-out': 'euros to a bank account, likewise',
      transfer: 'what the engine makes of a withdrawal and a deposit',
      unsupported: 'left out of the calculation and named as such',
    };
    const shown = new Set(decisions.flatMap((d) => outcome(d).transactions.map((t) => t.label)));
    expect(Object.keys(TX_LABELS).filter((label) => !shown.has(label as TxLabel)).sort()).toEqual(Object.keys(without).sort());
  });

  it('every value of every setting is a reading of an answer', () => {
    // whose law it is, and how transfers are recognised: no reading of the law
    const others = ['jurisdiction', 'transferMatchWindowMs', 'transferMinReceivedRatio'];
    const used = (name: keyof EngineSettings) => new Set(decisions.flatMap((d) => (d.settings?.[name] === undefined ? [] : [d.settings[name]])));
    const missing = (Object.keys(SETTINGS) as (keyof EngineSettings)[])
      .filter((name) => !others.includes(name))
      .flatMap((name) => {
        const allowed = SETTINGS[name];
        const values = typeof allowed !== 'function' ? allowed : name in DEFAULT_SETTINGS ? [true, false] : undefined;
        // a fact about the person or a coin has no list of values: it is used at all
        if (!values) return used(name).size > 0 ? [] : [name];
        return values.filter((value) => !used(name).has(value as never)).map((value) => `${name}: ${String(value)}`);
      });
    expect(missing).toEqual([]);
  });

  it('every case belongs to an answer it shares a rule with', () => {
    const cases = new Map(listCases().map((slug) => [slug, readCase(slug).taxCase.rules]));
    expect([...cases.keys()].filter((slug) => !decisions.some((d) => d.cases?.includes(slug)))).toEqual([]);
    const strangers = decisions.flatMap((d) => (d.cases ?? []).filter((slug) => !cases.get(slug)?.some((rule) => d.rules.includes(rule))).map((slug) => `${d.id}: ${slug}`));
    expect(strangers).toEqual([]);
  });
});

describe('the words', () => {
  const texts: Text[] = [TREE_QUESTION, ...DECISION_TREE.map((b) => b.title), ...decisions.flatMap((d) => [...d.path.flatMap((p) => [p.ask, p.answer]), ...(d.note ? [d.note] : []), ...(d.view ? [d.view.if] : [])])];

  it('are there in every language of the tree', () => {
    expect(texts.filter((t) => TREE_LANGUAGES.some((l) => t[l].trim() === ''))).toEqual([]);
  });

  it('of a result are there in every language, too', () => {
    for (const language of TREE_LANGUAGES) {
      const said = decisions.flatMap((d) => [...outcome(d).verdicts.map((v) => verdictText(v, language)), ...outcome(d).working.map((w) => workingTitle(w, language))]);
      expect(said.filter((s) => /undefined|NaN/.test(s) || s.trim() === '')).toEqual([]);
    }
    const sale = decisions.find((d) => d.id === 'sold-for-euros')!;
    expect(outcome(sale).verdicts.map((v) => verdictText(v, 'de'))).toEqual(['§ 23 · 1 ETH: +1.500,00\u00a0€']);
    expect(outcome(sale).working.map((w) => workingTitle(w, 'en'))).toEqual(['Sale, 1 ETH, 2025-06-10', '§ 23 in 2025']);
  });

  it('say "disputed" where a rule is marked so or a setting decides', () => {
    const disputed = (id: string) => isDisputed(decisions.find((d) => d.id === id)!);
    expect([disputed('sold-for-euros'), disputed('reward-for-lending'), disputed('dollars-count')]).toEqual([false, true, true]);
  });
});
