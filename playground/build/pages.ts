/**
 * After the build: a page for every rule and the decision tree (English and German) and for every case, for people who arrive from a
 * search and for programs that run no JavaScript; rules.json, llms.txt, sitemap.xml; the imprint.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DE_RULES, deRuleText, describeResult, type RuleDefinition } from '@rechenblock/tax-engine';
import { runCase, type TaxCase } from '@rechenblock/tax-engine/cases';
import { escapeHtml, toHtml } from './markdown';
import { decidedBy, treePage } from './tree';

const SITE = 'https://rechenblock.github.io/tax-engine/';
const REPOSITORY = 'https://github.com/rechenblock/tax-engine';
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const DIST = at('../dist/');
const CASES = at('../../cases/');

type PageLanguage = 'en' | 'de';

const WORDS = {
  en: {
    tree: 'Decision tree',
    rules: 'Rules',
    cases: 'Worked cases',
    playground: 'Playground',
    source: 'Source',
    rulesTitle: 'German crypto tax: the rules, with their legal basis',
    rulesIntro: 'What the Rechenblock Tax Engine applies for private investors in Germany. Each rule names the statute, the letter of the ministry or the ruling it rests on, and shows worked examples.',
    sources: 'Sources',
    inTree: 'Where it decides',
    examples: 'Worked examples',
    disputed: 'Disputed: there is another view, and no final word yet. The engine takes the view of the tax administration, or the one closest to it, and says so in every result.',
    app: 'Your own transactions? <a href="https://rechenblock.de">Rechenblock</a> reads the files of exchanges and the addresses of wallets, finds the prices, applies these rules and explains every figure. Free, without an account, in your browser.',
    noAdvice: 'General information about how the engine calculates, not tax advice.',
    imprint: 'Imprint and privacy',
    other: 'Deutsch',
  },
  de: {
    tree: 'Entscheidungsbaum',
    rules: 'Regeln',
    cases: 'Beispielfälle (englisch)',
    playground: 'Ausprobieren',
    source: 'Quelltext',
    rulesTitle: 'Krypto-Steuern in Deutschland: die Regeln und ihre Fundstellen',
    rulesIntro: 'Was die Rechenblock Tax Engine für Privatanleger in Deutschland anwendet. Jede Regel nennt das Gesetz, das BMF-Schreiben oder das Urteil, auf dem sie beruht, und zeigt durchgerechnete Beispiele.',
    sources: 'Fundstellen',
    inTree: 'Wo sie entscheidet',
    examples: 'Durchgerechnete Beispiele (englisch)',
    disputed: 'Umstritten: Es gibt eine andere Ansicht und noch kein letztes Wort. Die Engine folgt der Finanzverwaltung oder der Ansicht, die ihr am nächsten kommt, und sagt das in jedem Ergebnis.',
    app: 'Eigene Transaktionen? <a href="https://rechenblock.de">Rechenblock</a> liest die Dateien der Börsen und die Adressen der Wallets, findet die Kurse, wendet diese Regeln an und erklärt jede Zahl. Kostenlos, ohne Konto, in Ihrem Browser.',
    noAdvice: 'Allgemeine Informationen darüber, wie die Engine rechnet, keine Steuerberatung.',
    imprint: 'Impressum und Datenschutz',
    other: 'English',
  },
} satisfies Record<PageLanguage, Record<string, string>>;

interface Page {
  /** Below the root of the site; "…/" stands for its index.html. */
  path: string;
  language: PageLanguage;
  title: string;
  description: string;
  body: string;
  /** The same page in the other language. */
  twin?: string;
  /** Not for search engines. */
  hidden?: true;
  /** Needs more room than a text. */
  wide?: true;
}

const written: Page[] = [];

function write(page: Page): void {
  const { path, language, title, description, body, twin, hidden, wide } = page;
  const words = WORDS[language];
  const up = '../'.repeat(path.split('/').length - 1) || './';
  const home = language === 'de' ? `${up}?lang=de` : up;
  const html = `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Rechenblock Tax Engine</title>
<meta name="description" content="${escapeHtml(description.slice(0, 300))}">
${hidden ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${SITE}${path}">`}
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description.slice(0, 200))}">
<meta property="og:image" content="${SITE}share.png">
${twin ? `<link rel="alternate" hreflang="${language === 'de' ? 'en' : 'de'}" href="${SITE}${twin}">\n` : ''}<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}pages.css">
</head>
<body${wide ? ' class="wide"' : ''}>
<header>
<a href="${home}">Rechenblock Tax Engine</a>
<a href="${home}">${words.playground}</a>
<a href="${up}${language === 'de' ? 'de/' : ''}decision-tree/">${words.tree}</a>
<a href="${up}${language === 'de' ? 'de/' : ''}rules/">${words.rules}</a>
<a href="${up}cases/">${words.cases}</a>
<a href="${REPOSITORY}">${words.source}</a>
${twin ? `<a href="${up}${twin}" hreflang="${language === 'de' ? 'en' : 'de'}">${words.other}</a>` : ''}
</header>
<main>
${body}
<aside class="app"><p>${words.app}</p></aside>
</main>
<footer class="muted">
<span>${words.noAdvice}</span>
<a href="${up}imprint.html">${words.imprint}</a>
</footer>
</body>
</html>
`;
  const file = `${DIST}${path.endsWith('/') ? `${path}index.html` : path}`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  written.push(page);
}

/* Cases ------------------------------------------------------------------------------------------- */

const cases = readdirSync(CASES, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map(({ name: slug }) => ({ slug, taxCase: JSON.parse(readFileSync(`${CASES}${slug}/case.json`, 'utf8')) as TaxCase, csv: readFileSync(`${CASES}${slug}/transactions.csv`, 'utf8') }));

for (const { slug, taxCase, csv } of cases) {
  const [own, ...views] = runCase(taxCase, csv).runs;
  write({
    path: `cases/${slug}.html`,
    language: 'en',
    title: taxCase.title,
    description: taxCase.about,
    body: `<h1>${escapeHtml(taxCase.title)}</h1>
<p>${escapeHtml(taxCase.about)}</p>
<p>${taxCase.rules.map((id) => `<a class="rule" href="../rules/${id}.html">${id}</a>`).join(' ')}</p>
<p><a href="../?case=${slug}">Open it in the playground</a> and change something, or see <a href="${REPOSITORY}/tree/main/cases/${slug}">its files</a>.</p>
<h2>Transactions</h2>
<pre>${escapeHtml(csv.trim())}</pre>
${toHtml(describeResult(own!.result))}
${views.map((v) => `<h2>Seen another way: ${escapeHtml(v.title)}</h2>\n${toHtml(describeResult(v.result, { details: false }).replace(/^#/gm, '##'))}`).join('\n')}`,
  });
}
write({
  path: 'cases/',
  language: 'en',
  title: 'Worked cases of German crypto tax',
  description: 'Invented histories with their figures, each explained step by step: holding period, first in first out per wallet, limits, staking, loans, pools, futures and more.',
  body: `<h1>Worked cases</h1>
<p>${cases.length} invented histories, calculated and explained step by step. They are also the tests of the engine: <a href="${REPOSITORY}/blob/main/docs/cases.md">add one</a>.</p>
<ul>
${cases.map((c) => `<li><a href="${c.slug}.html">${escapeHtml(c.taxCase.title)}</a></li>`).join('\n')}
</ul>`,
});

/* The decision tree ------------------------------------------------------------------------------- */

const titleOf = (slug: string) => cases.find((c) => c.slug === slug)!.taxCase.title;
write({ path: 'decision-tree/', twin: 'de/decision-tree/', language: 'en', wide: true, ...treePage('en', { rules: '../rules/', cases: '../cases/', playground: '../', titleOf }) });
write({ path: 'de/decision-tree/', twin: 'decision-tree/', language: 'de', wide: true, ...treePage('de', { rules: '../rules/', cases: '../../cases/', playground: '../../', titleOf }) });

/* Rules -------------------------------------------------------------------------------------------- */

const ids = Object.keys(DE_RULES);
const folder = (language: PageLanguage) => (language === 'de' ? 'de/rules/' : 'rules/');
const twinOf = (language: PageLanguage) => folder(language === 'de' ? 'en' : 'de');

for (const language of ['en', 'de'] as const) {
  const words = WORDS[language];
  const rules = ids.map((id) => deRuleText(id, language)!);
  const toCases = language === 'de' ? '../../cases/' : '../cases/';
  for (const rule of rules) {
    const examples = cases.filter((c) => c.taxCase.rules.includes(rule.id));
    const ends = decidedBy(rule.id, language);
    write({
      path: `${folder(language)}${rule.id}.html`,
      twin: `${twinOf(language)}${rule.id}.html`,
      language,
      title: rule.title,
      description: rule.summary,
      body: `<h1>${escapeHtml(rule.title)}</h1>
<p class="muted"><code>${rule.id}</code></p>
<p>${escapeHtml(rule.summary)}</p>
${rule.disputed ? `<p class="disputed">${words.disputed}</p>` : ''}
<h2>${words.sources}</h2>
<ul>
${rule.refs.map((r) => `<li>${r.url ? `<a href="${escapeHtml(r.url)}">${escapeHtml(r.label)}</a>` : escapeHtml(r.label)}</li>`).join('\n')}
</ul>
${ends.length ? `<h2>${words.inTree}</h2>\n<ul>\n${ends.map((e) => `<li><a href="../decision-tree/#${e.id}">${escapeHtml(e.text)}</a></li>`).join('\n')}\n</ul>` : ''}
${examples.length ? `<h2>${words.examples}</h2>\n<ul>\n${examples.map((c) => `<li><a href="${toCases}${c.slug}.html">${escapeHtml(c.taxCase.title)}</a></li>`).join('\n')}\n</ul>` : ''}`,
    });
  }
  write({
    path: folder(language),
    twin: twinOf(language),
    language,
    title: words.rulesTitle,
    description: words.rulesIntro,
    body: `<h1>${words.rulesTitle}</h1>
<p>${words.rulesIntro}</p>
<table>
${rules.map((r: RuleDefinition) => `<tr><td><a href="${r.id}.html">${escapeHtml(r.title)}</a></td><td><code>${r.id}</code></td></tr>`).join('\n')}
</table>`,
  });
}

/* Imprint and privacy --------------------------------------------------------------------------------- */

/** Who answers for the site: `{ "name", "street", "city", "email" }`, given to the build and not kept in the repository. */
const imprint = process.env.IMPRINT_JSON ? (JSON.parse(process.env.IMPRINT_JSON) as Record<'name' | 'street' | 'city' | 'email', string>) : undefined;
write({
  path: 'imprint.html',
  language: 'de',
  title: 'Impressum und Datenschutz',
  description: 'Wer für diese Seite verantwortlich ist und was mit Ihren Daten geschieht: nichts.',
  hidden: true,
  body: `<h1>Impressum</h1>
${imprint ? `<p>${[imprint.name, imprint.street, imprint.city].map(escapeHtml).join('<br>')}</p>\n<p>E-Mail: <a href="mailto:${escapeHtml(imprint.email)}">${escapeHtml(imprint.email)}</a></p>` : '<p>Diese Seite gehört zu Rechenblock: <a href="https://rechenblock.de/impressum">rechenblock.de/impressum</a>. E-Mail: <a href="mailto:kontakt@rechenblock.de">kontakt@rechenblock.de</a></p>'}
<h2>Datenschutz</h2>
<p>Was Sie auf dieser Seite eingeben oder laden, bleibt in Ihrem Browser. Die Seite speichert nichts, setzt keine Cookies, misst nichts und darf keine Verbindung zu anderen Servern aufbauen; das erzwingt die Content-Security-Policy, die Sie im Quelltext der Seite sehen. Erst wenn Sie selbst „Issue auf GitHub öffnen“ wählen, geht der Text, den Sie vorher gesehen haben, an GitHub.</p>
<p>Ausgeliefert wird die Seite von GitHub Pages (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA). GitHub sieht dabei Ihre IP-Adresse und speichert sie aus Sicherheitsgründen: <a href="https://docs.github.com/de/pages/getting-started-with-github-pages/what-is-github-pages#data-collection">Angaben von GitHub</a>. Wie lange, legt GitHub fest: nach dem Zweck und nach gesetzlichen Pflichten, eine feste Frist nennt es nicht (<a href="https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement">Datenschutzerklärung von GitHub</a>). Wir selbst speichern Ihre IP-Adresse nicht. Grundlage ist unser Interesse, die Seite sicher bereitzustellen (Art. 6 Abs. 1 Buchst. f DSGVO). Sie können Auskunft, Berichtigung, Löschung und Einschränkung verlangen, der Verarbeitung widersprechen und sich bei einer Aufsichtsbehörde beschweren.</p>
<h2 lang="en">In English</h2>
<p lang="en">What you enter or load stays in your browser. The page stores nothing, sets no cookies, measures nothing and may not connect to other servers. Only if you choose “Open an issue on GitHub” does the text you have seen go to GitHub. GitHub Pages delivers the page, sees your IP address and stores it for security; GitHub decides for how long and names no fixed period. We do not store it.</p>`,
});

/* For programs ------------------------------------------------------------------------------------------- */

writeFileSync(
  `${DIST}rules.json`,
  `${JSON.stringify(
    ids.map((id) => {
      const { title, summary, refs, disputed } = deRuleText(id, 'en')!;
      const german = deRuleText(id, 'de')!;
      return { id, title, summary, titleDe: german.title, summaryDe: german.summary, disputed: disputed ?? false, sources: refs, page: `${SITE}rules/${id}.html`, cases: cases.filter((c) => c.taxCase.rules.includes(id)).map((c) => `${SITE}cases/${c.slug}.html`) };
    }),
    null,
    1,
  )}\n`,
);
writeFileSync(`${DIST}pages.css`, readFileSync(at('../src/tokens.css'), 'utf8') + readFileSync(at('pages.css'), 'utf8'));
copyFileSync(at('../../llms.txt'), `${DIST}llms.txt`);
const addresses = ['', ...written.filter((p) => !p.hidden).map((p) => p.path)];
writeFileSync(`${DIST}sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${addresses.map((a) => `<url><loc>${SITE}${a}</loc></url>`).join('\n')}\n</urlset>\n`);

/* Every link between the pages leads somewhere. */
const broken = written.flatMap((page) => {
  const file = `${DIST}${page.path.endsWith('/') ? `${page.path}index.html` : page.path}`;
  return [...readFileSync(file, 'utf8').matchAll(/(?:href)="(?!https?:|mailto:)([^"?#]*)/g)]
    .map((m) => `${dirname(file)}/${m[1]!}`)
    .filter((target) => !existsSync(target.endsWith('/') ? `${target}index.html` : target))
    .map((target) => `${page.path} → ${target.slice(DIST.length)}`);
});
if (broken.length > 0) throw new Error(`Links that lead nowhere:\n${broken.join('\n')}`);
console.log(`${written.length} pages, ${addresses.length} addresses in sitemap.xml`);
