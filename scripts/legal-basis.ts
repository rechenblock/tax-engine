/**
 * Does a pull request that changes the calculation name its basis? (CONTRIBUTING.md, "Changing what is calculated")
 *
 *   node scripts/legal-basis.ts <event.json> <files.json>
 *
 * It looks for what can be looked for: a link to an official source and a case with expected figures, or the statement that no
 * figure changes, which the untouched cases then prove. Whether the source says what the request claims is for a person to read.
 */
import { readFileSync } from 'node:fs';

/** Files that decide figures. Not: explanations, questions, documents, tests, the decision tree, everything around the engine. */
const CORE = /^src\/(?:corrections|engine|types|securities|price-requests)\.ts$|^src\/(?:jurisdictions|lots|mechanics|model|prepare|valuation)\//;
const TEST = /\.test\.ts$|^src\/jurisdictions\/[^/]+\/tree\//;
const CASE = /^cases\/[^/]+\/case\.json$/;
/** The transactions of a case decide its figures as much as what it expects. */
const CASE_INPUT = /^cases\/[^/]+\/(?:case\.json|transactions\.csv)$/;

/** Where statutes, official letters and rulings are published. A missing one: add it here in a request of its own. */
export const SOURCES = [
  'gesetze-im-internet.de',
  'bundesfinanzministerium.de',
  'bundesfinanzhof.de',
  'bundesverfassungsgericht.de',
  'bundesgerichtshof.de',
  'bzst.de',
  'bundesbank.de',
  'bundestag.de',
  'bundesrat.de',
  'bgbl.de',
  'recht.bund.de',
  'rechtsprechung-im-internet.de',
  'justiz.nrw.de',
  'gesetze-bayern.de',
  'landesrecht-bw.de',
  'rechtsprechung.niedersachsen.de',
  'gesetze.berlin.de',
  'dejure.org',
  'openjur.de',
  'rewis.io',
  'eur-lex.europa.eu',
  'curia.europa.eu',
];

export const LABEL = 'basis-checked';

/** Links to one of {@link SOURCES}, or a subdomain of it. */
export function sourcesIn(text: string): string[] {
  return [...text.matchAll(/https?:\/\/[^\s)>\]"']+/g)]
    .map((m) => m[0])
    .filter((link) => {
      const host = URL.canParse(link) ? new URL(link).hostname : '';
      return SOURCES.some((s) => host === s || host.endsWith(`.${s}`));
    });
}

/** What the template asks for in comments does not count as written; a comment nobody closed hides everything after it, as on GitHub. */
const written = (body: string | null) => (body ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g, '');

const noFigure = (body: string) => /^\s*[-*] \[[xX]\] This changes no figure/m.test(body);

export interface Request {
  body: string | null;
  labels: string[];
  /** As GitHub lists them. */
  files: { filename: string; status: string }[];
}

export function judge({ body, labels, files }: Request): { ok: boolean; message: string } {
  const core = files.map((f) => f.filename).filter((f) => CORE.test(f) && !TEST.test(f));
  if (core.length === 0) return { ok: true, message: 'Nothing here decides a figure.' };
  if (labels.includes(LABEL)) return { ok: true, message: `A maintainer has looked at the basis (label "${LABEL}").` };

  const text = written(body);
  const changes = `It changes ${core.slice(0, 5).join(', ')}${core.length > 5 ? ` and ${core.length - 5} more` : ''}.`;
  if (noFigure(text)) {
    const touched = files.filter((f) => CASE_INPUT.test(f.filename) && f.status !== 'added').map((f) => f.filename);
    return touched.length === 0
      ? { ok: true, message: `${changes} It says that no figure changes, and the existing cases are untouched.` }
      : { ok: false, message: `${changes} It says that no figure changes, but existing cases are changed: ${touched.join(', ')}. Leave them as they are, or name a source.` };
  }
  const missing = [
    ...(sourcesIn(text).length > 0 ? [] : [`a link to the statute, the official letter or the ruling it rests on (${SOURCES.slice(0, 3).join(', ')} …)`]),
    ...(files.some((f) => CASE.test(f.filename) && f.status !== 'removed') ? [] : ['a case with the figures that follow from it (cases/<name>/case.json, docs/cases.md)']),
  ];
  return missing.length === 0
    ? { ok: true, message: `${changes} It names a source and brings a case. Now somebody has to read both.` }
    : { ok: false, message: `${changes} Missing: ${missing.join('; and ')}. If only code moves and no result, tick "This changes no figure" in the description. CONTRIBUTING.md explains why.` };
}

if (process.argv[1]?.endsWith('legal-basis.ts')) {
  const read = <T>(path = ''): T => JSON.parse(readFileSync(path, 'utf8')) as T;
  const event = read<{ pull_request: { body: string | null; labels: { name: string }[] } }>(process.argv[2]);
  const pages = read<Request['files'][]>(process.argv[3]);
  const { ok, message } = judge({ body: event.pull_request.body, labels: event.pull_request.labels.map((l) => l.name), files: pages.flat() });
  console.log(ok ? message : `::error title=Legal basis::${message}`);
  process.exit(ok ? 0 : 1);
}
