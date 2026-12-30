import { parseArgs } from 'node:util';
import { runCase, type TaxCase } from '../cases/index.js';
import { disguise, readPrices, readTransactions, writePriceRequests, writeTransactions, type CsvProblem } from '../csv/index.js';
import { calculate } from '../engine.js';
import { LANGUAGES, type Language } from '../explain/languages.js';
import { deRuleText, DE_RULES } from '../jurisdictions/de/index.js';
import { parseDecimal, TX_LABELS } from '../model/index.js';
import { collectPriceRequests } from '../price-requests.js';
import { describeResult } from '../text/describe.js';
import type { EngineInput } from '../types.js';
import { inputProblems, type InputFile } from '../csv/input-file.js';
import { priceProblem } from '../csv/prices.js';
import { ENGINE_VERSION } from '../version.js';
import { contradictions, createPriceTable, type PriceTable } from '../valuation/price-table.js';

/**
 * The command line: reads files, calculates, prints. It is also the shortest example of how an application uses the
 * engine; docs/integration.md walks through it.
 */

export const HELP = `tax-engine: German crypto tax, calculated and explained

  tax-engine <transactions.csv> [options]   calculate and explain every figure
  tax-engine prices <transactions.csv>      the price list the calculation needs, to fill in (asset,at,eur)
  tax-engine case <folder>                  run a test case (case.json, transactions.csv) and compare its figures
  tax-engine disguise <transactions.csv>    the same table without names, notes, hashes, times and real amounts
  tax-engine rules [<id>]                   the rules with their legal basis
  tax-engine types                          the types a transaction can have

Options
  --prices <file>     euro prices: CSV (asset,at,eur) or JSON ({ "BTC": { "2024-03-01": "57000" } })
  --input <file>      settings, corrections and other figures as JSON: { "settings": {}, "overrides": {}, "taxInputs": {} }
  --year <year>       only this year
  --lang <language>   ${LANGUAGES.join(', ')} (default: en)
  --short             only the totals of each year
  --json              the whole result as JSON, not with --year or --short
  --factor <number>   disguise: multiply every amount by this number, which you keep to yourself
  -h, --help          -v, --version

A file named - is read from the standard input. The table: https://github.com/rechenblock/tax-engine/blob/main/docs/csv-format.md
The same in a browser, without installing anything: https://rechenblock.github.io/tax-engine/
No files of your exchange in this form? https://rechenblock.de reads the exports of exchanges and wallets, looks up the
prices and uses this engine, in your browser.
`;

export interface Files {
  read(path: string): string;
}

export interface CommandResult {
  /** 0: done; 1: the figures of a case differ, or rows could not be read; 2: the command makes no sense. */
  code: 0 | 1 | 2;
  out: string;
  err: string;
}

/** Something wrong with the command or a file, said to the person without a stack trace. */
class UsageError extends Error {}

const OPTIONS = {
  prices: { type: 'string' },
  input: { type: 'string' },
  year: { type: 'string' },
  lang: { type: 'string', default: 'en' },
  short: { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  factor: { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
} as const;

const listProblems = (file: string, problems: readonly CsvProblem[]) => problems.map((p) => `${file}:${p.line}: ${p.message}`).join('\n');

function readFile(files: Files, path: string): string {
  try {
    return files.read(path);
  } catch (e) {
    throw new UsageError(`cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function readJson<T>(files: Files, path: string): T {
  const text = readFile(files, path);
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new UsageError(`${path} is no JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function refuse(path: string, problems: readonly string[]): void {
  if (problems.length > 0) throw new UsageError(problems.map((p) => `${path}: ${p}`).join('\n'));
}

function tableProblems(table: unknown): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObject(table)) return ['{ "BTC": { "2024-03-01": "57000" } } is expected'];
  return Object.entries(table).flatMap(([asset, list]) => {
    if (!isObject(list)) return [`${asset}: { "2024-03-01": "57000" } is expected`];
    const wrong = Object.entries(list).flatMap(([at, eur]) => {
      const problem = priceProblem(at, String(eur));
      return problem === undefined ? [] : [`${asset}.${at}: ${problem}`];
    });
    return wrong.length > 0 ? wrong : contradictions(asset, list as Record<string, string>);
  });
}

function inputFrom(files: Files, path: string | undefined): InputFile {
  if (path === undefined) return {};
  const given = readJson<InputFile>(files, path);
  refuse(path, inputProblems(given));
  return given;
}

function pricesFrom(files: Files, path: string | undefined): PriceTable {
  if (!path) return {};
  if (path.endsWith('.json')) {
    const table = readJson<PriceTable>(files, path);
    refuse(path, tableProblems(table));
    return table;
  }
  const { prices, problems } = readPrices(readFile(files, path));
  if (problems.length > 0) throw new UsageError(listProblems(path, problems));
  return prices;
}

function parse(args: string[]) {
  try {
    return parseArgs({ args, options: OPTIONS, allowPositionals: true });
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
}

function languageOf(raw: string): Language {
  const language = LANGUAGES.find((l) => l === raw);
  if (!language) throw new UsageError(`--lang ${raw}: one of ${LANGUAGES.join(', ')}`);
  return language;
}

export function run(args: string[], files: Files): CommandResult {
  const done = (out: string, err = '', code: CommandResult['code'] = 0): CommandResult => ({ code, out, err });
  try {
    const { values, positionals } = parse(args);
    const language = languageOf(values.lang);
    const [first, second] = positionals;
    const partly = values.json && (values.year !== undefined ? '--year' : values.short ? '--short' : undefined);
    if (partly) throw new UsageError(`--json is the whole result: without ${partly}`);
    if (values.version) return done(`${ENGINE_VERSION}\n`);
    if (values.help || first === undefined) return done(HELP);
    if (first === 'types') return done(types());
    if (first === 'rules') return done(rules(second, language));
    if (first === 'case') return checkCase(files, second);

    const file = first === 'prices' || first === 'disguise' ? second : first;
    if (file === undefined) throw new UsageError('no file given');
    const { transactions, valuesEur, problems } = readTransactions(readFile(files, file), file);
    if (problems.length > 0) return done('', listProblems(file, problems), 1);
    if (first === 'disguise') {
      const factor = parseDecimal(values.factor ?? '');
      if (!factor?.gt(0)) throw new UsageError('disguise needs --factor, a number above zero, for example 0.37');
      const hidden = disguise({ transactions, valuesEur }, { factor: factor.toString() });
      return done(writeTransactions(hidden.transactions, hidden.valuesEur));
    }
    const given = inputFrom(files, values.input);
    const input: Omit<EngineInput, 'prices'> = {
      ...given,
      transactions,
      overrides: { ...given.overrides, transactionValuesEur: { ...valuesEur, ...given.overrides?.transactionValuesEur } },
    };
    if (first === 'prices') return done(writePriceRequests(collectPriceRequests(input)));

    const result = calculate({ ...input, prices: createPriceTable(pricesFrom(files, values.prices), { provider: values.prices ?? 'price list' }) });
    const unpriced = result.issues.filter((i) => i.code === 'missing-price').length;
    const hint = unpriced > 0 ? `${unpriced} transaction${unpriced === 1 ? '' : 's'} without a price, counted as 0 €: "tax-engine prices ${file}" writes the list to fill in` : '';
    if (values.json) return done(`${JSON.stringify(result, null, 2)}\n`, hint);
    const year = values.year === undefined ? undefined : Number(values.year);
    if (year !== undefined && !result.years.some((y) => y.year === year)) throw new UsageError(`--year ${values.year}: the file has ${result.years.map((y) => y.year).join(', ') || 'no year'}`);
    return done(describeResult(result, { language, details: !values.short, ...(year === undefined ? {} : { year }) }), hint);
  } catch (e) {
    if (e instanceof UsageError) return done('', `tax-engine: ${e.message}`, 2);
    throw e;
  }
}

const types = (): string => Object.entries(TX_LABELS).map(([label, { direction, description }]) => `${label.padEnd(18)} ${direction.padEnd(5)} ${description}\n`).join('');

function rules(id: string | undefined, language: Language): string {
  const ids = id === undefined ? Object.keys(DE_RULES) : [id];
  return ids
    .map((ruleId) => {
      const rule = deRuleText(ruleId, language);
      if (!rule) throw new UsageError(`no rule ${ruleId}; "tax-engine rules" lists them`);
      const head = `${rule.id}  ${rule.title}${rule.disputed ? '  [disputed]' : ''}\n`;
      return id === undefined ? head : `${head}\n${rule.summary}\n\n${rule.refs.map((r) => `- ${r.label}${r.url ? `: ${r.url}` : ''}`).join('\n')}\n`;
    })
    .join('');
}

function checkCase(files: Files, folder: string | undefined): CommandResult {
  if (folder === undefined) throw new UsageError('no folder given');
  const dir = folder.replace(/\/+$/, '');
  const taxCase = readJson<TaxCase>(files, `${dir}/case.json`);
  const { problems, runs } = runCase(taxCase, readFile(files, `${dir}/transactions.csv`));
  if (problems.length > 0) return { code: 1, out: '', err: listProblems(`${dir}/transactions.csv`, problems) };
  const lines = runs.map((r) => `${r.differences.length === 0 ? 'agrees ' : 'differs'} ${r.title}\n${r.differences.map((d) => `        ${d.at}: expected ${JSON.stringify(d.expected)}, got ${JSON.stringify(d.actual)}\n`).join('')}`);
  return { code: runs.every((r) => r.differences.length === 0) ? 0 : 1, out: lines.join(''), err: '' };
}
