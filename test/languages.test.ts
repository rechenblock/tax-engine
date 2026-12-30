import { describe, expect, it } from 'vitest';
import { listCases, readCase } from '../scripts/case-files.js';
import { runCase } from '../src/cases/index.js';
import { createFormatter, DE_RULES, deRuleText, describeResult, LANGUAGES, renderMessage, type Message } from '../src/index.js';

/** Everything the engine says about the cases, in every language: complete sentences, no holes. */

const results = listCases().map(readCase).flatMap(({ slug, taxCase, csv }) => runCase(taxCase, csv).runs.map((r) => ({ slug, result: r.result })));

/** Every message anywhere in a result, in explanations and impacts alike. */
function messagesIn(x: unknown, found: Message[] = []): Message[] {
  if (Array.isArray(x)) for (const y of x) messagesIn(y, found);
  else if (x !== null && typeof x === 'object') {
    if ('key' in x && 'params' in x) found.push(x as Message);
    else for (const y of Object.values(x)) messagesIn(y, found);
  }
  return found;
}
const messages = [...new Map(results.flatMap(({ result }) => messagesIn(result)).map((m) => [JSON.stringify(m), m])).values()];
const HOLE = /undefined|NaN|\[object|null|Invalid Date|\S\s{2,}\S|\(\)/;

describe.each(LANGUAGES)('in %s', (language) => {
  const f = createFormatter(language === 'en' ? 'en-GB' : 'de-DE');

  it('every message of the cases is a sentence without holes', () => {
    expect(messages.length).toBeGreaterThan(500);
    const texts = messages.map((m) => ({ key: m.key, text: renderMessage(m, f, language) }));
    expect(texts.filter(({ text }) => HOLE.test(text) || text.trim() !== text || text === '')).toEqual([]);
  });

  it('one of a thing is not many of them', () => {
    const texts = messages.map((m) => renderMessage(m, f, language));
    expect(texts.filter((text) => /(?<![\d.,])1 (days|Tage|purchases|Käufe|sales|Verkäufe|transactions|Transaktionen)\b/.test(text))).toEqual([]);
  });

  it('every rule has a title, a summary and a legal reference', () => {
    for (const id of Object.keys(DE_RULES)) {
      const rule = deRuleText(id, language)!;
      expect([id, rule.title.length > 2, rule.summary.length > 40, rule.refs.length > 0]).toEqual([id, true, true, true]);
    }
  });

  it('every case can be described', () => {
    for (const { slug, result } of results) {
      const text = describeResult(result, { language, advice: true });
      expect([slug, text.split('\n').filter((line) => HOLE.test(line))]).toEqual([slug, []]);
    }
  });
});
