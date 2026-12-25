import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCase } from '../scripts/case-files.js';
import { runCase, type TaxCase } from '../src/cases/index.js';
import { CSV_COLUMNS, PRICE_COLUMNS, readTransactions } from '../src/csv/index.js';
import { DE_RULES, DEFAULT_SETTINGS, describeResult, ENGINE_VERSION, type EngineSettings, type RuleDefinition } from '../src/index.js';
import { TX_LABELS } from '../src/model/index.js';

/** The documents say what the code does. */

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const documents = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.md', 'llms.txt'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean).filter((f) => existsSync(join(ROOT, f)));

/** Rows of all tables of a document, cells trimmed. */
const rows = (text: string) => text.split('\n').filter((l) => l.startsWith('| ')).map((l) => l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim()));
const code = (cell: string | undefined) => /^`([^`]+)`/.exec(cell ?? '')?.[1];

describe('documents and code', () => {
  it('docs/settings.md has every setting with its default and its other values', () => {
    const inDoc = new Map(rows(read('docs/settings.md')).flatMap((r) => (code(r[0]) ? [[code(r[0])!, r] as const] : [])));
    const facts: (keyof EngineSettings)[] = ['residentSince', 'securityTokens'];
    expect([...inDoc.keys()].sort()).toEqual([...Object.keys(DEFAULT_SETTINGS), ...facts].sort());
    for (const [name, value] of Object.entries(DEFAULT_SETTINGS)) expect([name, code(inDoc.get(name)![1])]).toEqual([name, String(value)]);
  });

  it('docs/csv-format.md has every column and every type', () => {
    const names = rows(read('docs/csv-format.md')).flatMap((r) => [...(r[0] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]!));
    expect(names.sort()).toEqual([...CSV_COLUMNS, 'buy', 'sell', 'swap', ...Object.keys(TX_LABELS).filter((l) => l !== 'transfer')].sort());
    expect(read('docs/csv-format.md')).toContain(PRICE_COLUMNS.join(','));
  });

  it('docs/rules-de.md explains every rule and marks the disputed ones', () => {
    const inDoc = new Map(rows(read('docs/rules-de.md')).flatMap((r) => (code(r[0])?.startsWith('DE.') ? [[code(r[0])!, r[0]!] as const] : [])));
    expect([...inDoc.keys()].sort()).toEqual(Object.keys(DE_RULES).sort());
    expect([...inDoc].filter(([, cell]) => cell.includes('⚠')).map(([id]) => id).sort()).toEqual(Object.values<RuleDefinition>(DE_RULES).filter((r) => r.disputed).map((r) => r.id).sort());
  });

  it('rules named anywhere exist', () => {
    const wrong = documents.flatMap((f) => [...read(f).matchAll(/`(DE\.[A-Z0-9_.]+)`/g)].map((m) => m[1]!).filter((id) => !(id in DE_RULES)).map((id) => `${f}: ${id}`));
    expect(wrong).toEqual([]);
  });

  it('links between files lead somewhere', () => {
    const anchors = (text: string) => new Set([...text.matchAll(/^#+ (.+)$/gm)].map((m) => m[1]!.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-')));
    const broken = documents.flatMap((file) =>
      [...read(file).matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)].flatMap(([, link]) => {
        const [path, anchor] = link!.split('#') as [string, string?];
        const target = path === '' ? file : join(dirname(file), path);
        if (!existsSync(join(ROOT, target))) return [`${file}: ${link}`];
        return anchor && !anchors(read(target)).has(anchor) ? [`${file}: ${link} (no such heading)`] : [];
      }),
    );
    expect(broken).toEqual([]);
  });

  it('links into this repository on GitHub lead somewhere, too', () => {
    const ours = /https:\/\/(?:github\.com\/rechenblock\/tax-engine\/(?:blob|tree)|raw\.githubusercontent\.com\/rechenblock\/tax-engine)\/main\/([^)\s#>'"]+)/g;
    const sources = [...documents, 'src/cli/run.ts'];
    expect(sources.flatMap((f) => [...read(f).matchAll(ours)].map((m) => m[1]!).filter((path) => !existsSync(join(ROOT, path))))).toEqual([]);
    const forms = sources.flatMap((f) => [...read(f).matchAll(/issues\/new\?template=([\w-]+\.yml)/g)].map((m) => m[1]!));
    expect(forms.filter((form) => !existsSync(join(ROOT, '.github/ISSUE_TEMPLATE', form)))).toEqual([]);
  });
});

describe('what the documents show', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([['README.md', 'en'], ['README.de.md', 'de']] as const)('%s quotes what the engine says about the case', (file, language) => {
    const { taxCase, csv } = readCase('one-queue-per-wallet');
    const said = describeResult(runCase(taxCase, csv).runs[0]!.result, { language }).replace(/\s+/g, ' ');
    const quote = read(file).split('\n').filter((l) => l.startsWith('> ')).map((l) => l.slice(2)).join('\n').replace(/\n {2}/g, ' ').split('\n').map((l) => l.replace(/^- /, ''));
    expect(quote.length).toBeGreaterThan(3);
    // a step may be shortened to its first sentence
    for (const line of quote) for (const part of line.split(/ (?=`DE\.)/)) expect(said).toContain(part);
  });

  it('README.md shows examples/minimal.ts, and the examples print what they say', async () => {
    expect(read('README.md')).toContain(`<!-- examples/minimal.ts -->\n\`\`\`ts\n${read('examples/minimal.ts')}\`\`\``);
    const printed: unknown[][] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void printed.push(args));
    await import('../examples/minimal.js');
    await import('../examples/prices.js');
    expect(printed[0]).toEqual(['1500', '450']);
    expect(printed.at(-1)).toEqual(['300', 0]);
  });

  it('the tables and the JSON of the documents can be read', () => {
    const blocks = (file: string, language: string) => [...read(file).matchAll(new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\`\`\``, 'g'))].map((m) => m[1]!);
    const [table] = blocks('docs/csv-format.md', 'csv');
    expect(readTransactions(table!).problems).toEqual([]);
    expect(readTransactions(table!).transactions).toHaveLength(5);
    expect(Object.keys(JSON.parse(blocks('docs/csv-format.md', 'json')[0]!) as object)).toEqual(['settings', 'overrides', 'taxInputs']);
    expect((JSON.parse(blocks('docs/cases.md', 'json')[0]!) as TaxCase).rules.every((id) => id in DE_RULES)).toBe(true);
  });

  it('CHANGELOG.md, CITATION.cff, src/version.ts and package.json name the same version', () => {
    const { version } = JSON.parse(read('package.json')) as { version: string };
    expect(/^## (\d+\.\d+\.\d+)/m.exec(read('CHANGELOG.md'))?.[1]).toBe(version);
    expect(/^version: (.+)$/m.exec(read('CITATION.cff'))?.[1]).toBe(version);
    expect(ENGINE_VERSION).toBe(version);
  });
});
