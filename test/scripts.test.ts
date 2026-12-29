import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { notesOf, released } from '../scripts/changelog.js';
import { judge, sourcesIn } from '../scripts/legal-basis.js';

const file = (filename: string, status = 'modified') => ({ filename, status });
const request = (body: string | null, ...files: { filename: string; status: string }[]) => judge({ body, labels: [], files });
const TEMPLATE = readFileSync(new URL('../.github/PULL_REQUEST_TEMPLATE.md', import.meta.url), 'utf8');
const LAW = 'It follows from https://www.gesetze-im-internet.de/estg/__23.html, "nicht mehr als ein Jahr".';

describe('the legal basis of a pull request', () => {
  it('is not asked for what decides no figure', () => {
    for (const f of ['README.md', 'src/explain/messages.ts', 'src/lots/positions.test.ts', 'src/cli/run.ts', 'src/jurisdictions/de/tree/sold.ts', 'cases/cashback/case.json', 'playground/src/App.tsx']) expect(request(null, file(f)).ok).toBe(true);
  });

  it('is asked for what decides which corrections of the user count', () => {
    expect(request(null, file('src/corrections.ts')).ok).toBe(false);
  });

  it('needs a source and a case when the calculation changes', () => {
    const core = file('src/jurisdictions/de/thresholds.ts');
    expect(request(null, core)).toMatchObject({ ok: false, message: expect.stringMatching(/thresholds\.ts.*Missing: a link to the statute.*; and a case/) as string });
    expect(request(LAW, core).message).toContain('Missing: a case');
    expect(request('Other programs do it like this: https://example.org/tax', core, file('cases/new/case.json', 'added')).message).toContain('Missing: a link');
    expect(request(LAW, core, file('cases/new/case.json', 'added')).ok).toBe(true);
    expect(request(LAW, core, file('cases/cashback/case.json')).ok).toBe(true);
    expect(request(LAW, core, file('cases/cashback/case.json', 'removed')).ok).toBe(false);
  });

  it('the untouched template satisfies nobody', () => {
    expect(request(TEMPLATE, file('src/engine.ts'), file('cases/new/case.json', 'added')).ok).toBe(false);
  });

  it('does not count what a comment hides, closed or not', () => {
    const files = [file('src/engine.ts'), file('cases/new/case.json', 'added')];
    expect(request(`<!-- ${LAW} --> as said`, ...files).message).toContain('Missing: a link');
    expect(request(`As said <!-- ${LAW}`, ...files).message).toContain('Missing: a link');
  });

  it('believes "no figure changes" as long as the cases are untouched', () => {
    const body = TEMPLATE.replace('- [ ] This changes no figure', '- [x] This changes no figure');
    expect(body).not.toBe(TEMPLATE);
    expect(request(body, file('src/engine.ts'), file('cases/new/case.json', 'added')).ok).toBe(true);
    expect(request(body, file('src/engine.ts'), file('cases/cashback/transactions.csv')).message).toContain('cases/cashback/transactions.csv');
  });

  it('takes the word of a maintainer', () => {
    expect(judge({ body: null, labels: ['basis-checked'], files: [file('src/engine.ts')] }).ok).toBe(true);
  });

  it('knows an official source by its host, not by its name in a link', () => {
    expect(sourcesIn('https://nrwe.justiz.nrw.de/fgs/x.html <https://dejure.org/a> https://evil.org/bundesfinanzhof.de https://notdejure.org https://%')).toEqual(['https://nrwe.justiz.nrw.de/fgs/x.html', 'https://dejure.org/a']);
  });
});

describe('the changelog of a release', () => {
  const LOG = '# Changelog\n\n## Unreleased\n\n### Figures\n\n- One [thing](docs/a.md).\n\n## 0.1.0 – 2026-01-01\n\nFirst.\n';

  it('gives what is unreleased its version and starts anew', () => {
    const next = released(LOG, '0.2.0', '2026-02-03');
    expect(next).toBe('# Changelog\n\n## Unreleased\n\n## 0.2.0 – 2026-02-03\n\n### Figures\n\n- One [thing](docs/a.md).\n\n## 0.1.0 – 2026-01-01\n\nFirst.\n');
    expect(() => released(next, '0.3.0', '2026-02-04')).toThrow('Nothing is written');
  });

  it('gives the text of one version, its links leading to that version', () => {
    expect(notesOf(released(LOG, '0.2.0', '2026-02-03'), '0.2.0')).toBe('### Figures\n\n- One [thing](https://github.com/rechenblock/tax-engine/blob/v0.2.0/docs/a.md).\n');
    expect(() => notesOf(LOG, '9.9.9')).toThrow('9.9.9');
  });
});
