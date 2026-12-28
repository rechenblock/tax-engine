/**
 * Are the pages still there that the rules and documents point to? `npm run links`, once a week in weekly.yml.
 *
 * A page that is gone (404, 410) fails. One that does not answer a program (403, a time-out) is only listed: many sites
 * let people in and nobody else, so a person has to look.
 */
import { globSync, readFileSync } from 'node:fs';
import { DE_RULES } from '../src/jurisdictions/de/rules.js';
import type { RuleDefinition } from '../src/jurisdictions/types.js';

const places = new Map<string, string>();
const note = (url: string, place: string) => {
  const page = url.split('#')[0]!;
  if (!page.includes('github.com/rechenblock/') && !page.includes('localhost') && !places.has(page)) places.set(page, place);
};

for (const rule of Object.values<RuleDefinition>(DE_RULES)) for (const ref of rule.refs) if (ref.url) note(ref.url, rule.id);
for (const file of globSync(['*.md', 'llms.txt', 'docs/**/*.md', 'cases/*/README.md'])) {
  for (const [url] of readFileSync(file, 'utf8').matchAll(/https?:\/\/[^\s)<>"'`…]+/g)) note(url.replace(/[.,;:]+$/, ''), file);
}

async function answer(url: string): Promise<number | string> {
  try {
    const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'Mozilla/5.0 (link check)' } });
    await response.body?.cancel();
    return response.status;
  } catch (e) {
    return e instanceof Error ? e.name : 'no answer';
  }
}

const gone: string[] = [];
const unclear: string[] = [];
// one after the other: a few dozen pages of public offices, no hurry
for (const [url, place] of places) {
  const status = await answer(url);
  if (status === 404 || status === 410) gone.push(`${status}  ${url}  (${place})`);
  else if (typeof status === 'string' || status >= 400) unclear.push(`${status}  ${url}  (${place})`);
}

console.log(`${places.size} pages asked.`);
if (unclear.length > 0) console.log(`\nDid not answer a program, look yourself:\n${unclear.join('\n')}`);
if (gone.length > 0) {
  console.error(`\nGone:\n${gone.join('\n')}`);
  process.exitCode = 1;
}
