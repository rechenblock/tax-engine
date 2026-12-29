/**
 * The cases in cases/, and the decision tree:
 *
 *   npm run cases                      write what is generated from them (explained.md, README.md, docs/decision-tree.md)
 *   npm run cases -- check             is it up to date, do all figures agree? (CI)
 *   npm run cases -- new <name>        a folder with an example to change
 *   npm run cases -- figures <name>    all figures the engine gives, to compare with your own
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { runCase, type TaxCase } from '../src/cases/index.js';
import { CASES, generated, listCases, onDisk, readCase, writeGenerated } from './case-files.js';

const [command = 'write', name] = process.argv.slice(2);

const EXAMPLE_CSV = `time,wallet,type,in_amount,in_asset,out_amount,out_asset,fee_amount,fee_asset,id
2024-01-09 09:00,Exchange,non-taxable-in,3000,EUR,,,,,bank
2024-01-10 12:00,Exchange,buy,1,ETH,2200,EUR,2,EUR,buy
2024-06-03 12:00,Exchange,sell,3400,EUR,1,ETH,3,EUR,sell
`;
const EXAMPLE: TaxCase = {
  $schema: '../case.schema.json',
  title: 'What the case shows, in one line',
  about: 'What happens and why the figures are what they are: 3,400 − 3 − 2,202 = 1,195 €, held less than a year and above the limit of 1,000 €.',
  rules: ['DE.23.GAIN', 'DE.23.FEES'],
  expect: { years: { '2024': { privateSalesEur: '1195', privateSalesTaxableEur: '1195' } }, sales: { sell: { gainEur: '1195' } }, balances: { Exchange: { EUR: '4195' } }, issues: [] },
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function slugOf(raw: string | undefined): string {
  if (!raw || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(raw)) fail('Name the case in lower case with hyphens: npm run cases -- new sold-on-leap-day');
  return raw;
}

if (command === 'new') {
  const slug = slugOf(name);
  if (existsSync(CASES + slug)) fail(`cases/${slug} exists already.`);
  mkdirSync(CASES + slug);
  writeFileSync(`${CASES}${slug}/transactions.csv`, EXAMPLE_CSV);
  writeFileSync(`${CASES}${slug}/case.json`, `${JSON.stringify(EXAMPLE, null, 2)}\n`);
  console.log(`cases/${slug}: change transactions.csv and case.json, then "npm run cases" and "npm test". docs/cases.md explains every field.`);
} else if (command === 'figures') {
  const { taxCase, csv } = readCase(slugOf(name));
  const { problems, runs } = runCase(taxCase, csv);
  for (const p of problems) console.error(`line ${p.line}: ${p.message}`);
  for (const r of runs) console.log(`${r.title}\n${JSON.stringify(r.figures, null, 2)}`);
} else if (command === 'check' || command === 'write') {
  const cases = listCases().map(readCase);
  const wrong = cases.flatMap(({ slug, taxCase, csv }) => {
    const { problems, runs } = runCase(taxCase, csv);
    return [
      ...problems.map((p) => `cases/${slug}/transactions.csv:${p.line}: ${p.message}`),
      ...runs.flatMap((r) => r.differences.map((d) => `cases/${slug} (${r.title}): ${d.at} is ${JSON.stringify(d.actual)}, the case expects ${JSON.stringify(d.expected)}`)),
    ];
  });
  const stale = [...generated(cases)].filter(([path, content]) => onDisk(path) !== content);
  if (command === 'write') for (const [path, content] of stale) writeGenerated(path, content);
  else wrong.push(...stale.map(([path]) => `${path} is not up to date: run "npm run cases" and look at what changed`));
  console.log(`${cases.length} cases${command === 'write' ? `, ${stale.length} files written` : ''}`);
  if (wrong.length > 0) fail(wrong.join('\n'));
} else fail(`Unknown command "${command}": check, new <name>, figures <name>, or nothing to write the generated files.`);
