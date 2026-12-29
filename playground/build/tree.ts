import { createFormatter, DE_RULES, deRuleText, ENGINE_VERSION, renderMessage, TX_LABEL_NAMES_DE, TX_LABEL_NAMES_EN, type RuleDefinition } from '@rechenblock/tax-engine';
import { berlinDateOf, type AssetAmount } from '@rechenblock/tax-engine/model';
import { DECISION_TREE, decisionsOf, isDisputed, outcomeOf, POT_NAMES, TREE_QUESTION, verdictText, workingTitle, type Answer, type Decision, type Pot, type Question, type TreeLanguage, type Verdict } from '@rechenblock/tax-engine/tree';
import { escapeHtml } from './markdown';

/**
 * The page of the decision tree. Everything on it but the questions is calculated while it is built: outcomes, amounts, the working
 * and the rules. It needs no program in the browser.
 */

const WORDS = {
  en: {
    title: 'What is taxed when: the decision tree',
    description: 'From what happened to your coins to what German tax law makes of it: sales, swaps, transfers, staking, airdrops, gifts, DeFi, futures. Each answer with an example, its working and its sources.',
    intro: (n: number) => `From what happened to your coins to what is decided about them. Each of the ${n} outcomes is calculated by the engine (${ENGINE_VERSION}) from a small invented example: open one to see its transactions, the working and the rules.`,
    onlyDisputed: 'Only what is disputed',
    answer: 'Your answer',
    decided: 'What is decided',
    taxed: 'Taxed',
    taxedHint: '“Taxed” is what is left of the year after limits, allowance and losses.',
    disputed: 'disputed',
    standard: 'default',
    setting: 'setting',
    columns: ['Day', 'Where', 'What', 'Given', 'Received', 'Fee'],
    kinds: { fact: 'Fact', rule: 'Rule', calculation: 'Working', assumption: 'Assumption', warning: 'Warning', advice: 'What you can do' },
    rules: 'What it rests on',
    cases: 'Larger examples',
    example: 'example',
    open: 'Change this example in the playground',
    missing: 'Rules without a place here',
    missingWhy: 'They are about two people, a return that has been filed, or a sale that has not happened.',
  },
  de: {
    title: 'Was wird wann besteuert? Der Entscheidungsbaum',
    description: 'Von dem, was mit Ihren Coins passiert ist, zu dem, was das deutsche Steuerrecht daraus macht: Verkauf, Tausch, Übertragung, Staking, Airdrop, Geschenk, DeFi, Futures. Jede Antwort mit Beispiel, Rechenweg und Fundstellen.',
    intro: (n: number) => `Von dem, was mit Ihren Coins passiert ist, zu dem, was darüber entschieden wird. Jedes der ${n} Ergebnisse berechnet die Engine (${ENGINE_VERSION}) aus einem kleinen erfundenen Beispiel: Öffnen Sie eines, und Sie sehen die Transaktionen, den Rechenweg und die Regeln.`,
    onlyDisputed: 'Nur Umstrittenes',
    answer: 'Ihre Antwort',
    decided: 'Was entschieden wird',
    taxed: 'Besteuert',
    taxedHint: '„Besteuert“ ist, was vom Jahr nach Freigrenzen, Freibetrag und Verlusten übrig bleibt.',
    disputed: 'umstritten',
    standard: 'Standard',
    setting: 'Einstellung',
    columns: ['Tag', 'Wo', 'Was', 'Abgegeben', 'Erhalten', 'Gebühr'],
    kinds: { fact: 'Tatsache', rule: 'Regel', calculation: 'Rechnung', assumption: 'Annahme', warning: 'Warnung', advice: 'Was Sie tun können' },
    rules: 'Worauf es beruht',
    cases: 'Größere Beispiele (englisch)',
    example: 'Beispiel',
    open: 'Dieses Beispiel im Playground ändern',
    missing: 'Regeln ohne Platz im Baum',
    missingWhy: 'Sie betreffen zwei Personen, eine schon abgegebene Erklärung oder einen Verkauf, den es noch nicht gibt.',
  },
} satisfies Record<TreeLanguage, unknown>;

/** Paths from the page of a language to the other pages, and the titles of the cases. */
export interface TreeLinks {
  rules: string;
  cases: string;
  playground: string;
  titleOf: (slug: string) => string;
}

/** The colour of a verdict: counts, does not count, or is open. */
const TONES: Record<Verdict['kind'], string> = { sale: 'counts', income: 'counts', result: 'counts', neutral: 'neutral', purchase: 'neutral', question: 'open', hint: 'open' };
const toneOf = (v: Verdict): string => (v.kind === 'sale' && (v.as === 'not-taxed' || v.as === 'before-residence') ? 'free' : TONES[v.kind]);

export function treePage(language: TreeLanguage, links: TreeLinks): { title: string; description: string; body: string } {
  const words = WORDS[language];
  const f = createFormatter(language === 'de' ? 'de-DE' : 'en-GB');
  const names = language === 'de' ? TX_LABEL_NAMES_DE : TX_LABEL_NAMES_EN;
  const decisions = new Map(decisionsOf(DECISION_TREE).map((d) => [d.id, d]));

  const taxed = ({ taxable, transactions, about }: ReturnType<typeof outcomeOf>): string => {
    const all = Object.entries(taxable).flatMap(([year, pots]) => Object.entries(pots).map(([pot, eur]) => ({ year, pot: pot as Pot, eur })));
    if (all.length === 0) return '–';
    // the year is said where it is not the one in which it all happened
    const happened = new Set(transactions.filter((t) => about.has(t.id)).map((t) => berlinDateOf(t.timestamp).slice(0, 4)));
    const years = new Set([...happened, ...all.map((t) => t.year)]).size > 1;
    const label = (t: { year: string; pot: Pot }) => [...(years ? [t.year] : []), ...(new Set(all.map((a) => a.pot)).size > 1 ? [POT_NAMES[t.pot]] : [])].join(' ');
    return all.map((t) => `<span${t.eur === '0' ? ' class="nothing"' : ''}>${label(t) ? `<small>${label(t)}</small> ` : ''}${f.eur(t.eur)}</span>`).join('');
  };

  const table = ({ transactions, about }: ReturnType<typeof outcomeOf>): string => {
    const side = (a?: AssetAmount) => (a ? f.amount(a) : '');
    const rows = transactions.map((t) => ({ about: about.has(t.id), cells: [f.date(berlinDateOf(t.timestamp)), t.wallet, names[t.label], side(t.outgoing), side(t.incoming), side(t.fee)] }));
    const used = words.columns.map((_, i) => rows.some((r) => r.cells[i] !== ''));
    const cells = (list: readonly string[], tag: string) => list.filter((_, i) => used[i]).map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('');
    return `<div class="scroll" tabindex="0" role="group" aria-label="${words.columns[2]}"><table><thead><tr>${cells(words.columns, 'th')}</tr></thead><tbody>${rows.map((r) => `<tr${r.about ? '' : ' class="before"'}>${cells(r.cells, 'td')}</tr>`).join('')}</tbody></table></div>`;
  };

  const details = (d: Decision, outcome: ReturnType<typeof outcomeOf>): string => {
    const rule = (id: string) => `<a class="rule" href="${links.rules}${id}.html">${id}</a>`;
    const working = outcome.working.map((w) => {
      const steps = w.steps.map((s) => `<li class="step-${s.kind}"><span>${words.kinds[s.kind]}</span><span>${escapeHtml(renderMessage(s.message, f, language))}${s.rule ? ` ${rule(s.rule)}` : ''}</span></li>`);
      return `<h4>${escapeHtml(workingTitle(w, language, f))}</h4>\n<ul class="working">${steps.join('\n')}</ul>`;
    });
    const law = d.rules.map((id) => {
      const { title, refs } = deRuleText(id, language)!;
      return `<li><a href="${links.rules}${id}.html">${escapeHtml(title)}</a><br><span class="muted">${refs.map((r) => (r.url ? `<a href="${escapeHtml(r.url)}">${escapeHtml(r.label)}</a>` : escapeHtml(r.label))).join(' · ')}</span></li>`;
    });
    const larger = (d.cases ?? []).map((slug) => `<li><a href="${links.cases}${slug}.html">${escapeHtml(links.titleOf(slug))}</a></li>`);
    return `<div class="inside" id="${d.id}">
${d.note ? `<p class="note">${escapeHtml(d.note[language])}</p>` : ''}
${table(outcome)}
<p><a href="${links.playground}?example=${d.id}&amp;lang=${language}">${words.open}</a></p>
${working.join('\n')}
<h4>${words.rules}</h4>
<ul>${law.join('\n')}</ul>
${larger.length > 0 ? `<h4>${words.cases}</h4>\n<ul>${larger.join('\n')}</ul>` : ''}
</div>`;
  };

  /** One outcome: a line that opens. `reading`: among several, is it the default? */
  const end = (id: string, text: string, reading?: 'standard' | 'setting'): string => {
    const d = decisions.get(id)!;
    const outcome = outcomeOf(d, words.example);
    const disputed = isDisputed(d);
    const verdicts = outcome.verdicts.map((v) => `<span class="verdict ${toneOf(v)}">${escapeHtml(verdictText(v, language, f))}</span>`).join(' ');
    const label = `${reading ? `<span class="tag${reading === 'standard' ? ' tag-standard' : ''}">${words[reading]}</span> ` : ''}${escapeHtml(text)}${disputed && !reading ? ` <span class="badge">${words.disputed}</span>` : ''}`;
    return `<li class="end${disputed ? ' is-disputed' : ''}"><details><summary><span class="if">${label}</span><span class="verdicts">${verdicts}</span><span class="taxed">${taxed(outcome)}</span></summary>
${details(d, outcome)}
</details></li>`;
  };
  const answer = (a: Answer): string => {
    if ('questions' in a) return `<li class="fork"><p class="if">${escapeHtml(a.if[language])}</p>${a.questions.map((q) => question(q)).join('')}</li>`;
    if ('views' in a) return `<li class="fork"><p class="if">${escapeHtml(a.if[language])} <span class="badge">${words.disputed}</span></p><ul class="tree">${a.views.map((v, i) => end(v.id, v.if[language], i === 0 ? 'standard' : 'setting')).join('')}</ul></li>`;
    return end(a.id, a.if[language]);
  };
  const question = ({ ask, answers }: Question, top = false): string => `<div class="question">${top ? `<h3>${escapeHtml(ask[language])}</h3>` : `<p class="ask">${escapeHtml(ask[language])}</p>`}<ul class="tree">${answers.map(answer).join('')}</ul></div>`;

  const named = new Set([...decisions.values()].flatMap((d) => d.rules));
  const missing = Object.values(DE_RULES as Record<string, RuleDefinition>).filter((r) => !named.has(r.id)).map((r) => `<li><a href="${links.rules}${r.id}.html">${escapeHtml(deRuleText(r.id, language)!.title)}</a></li>`);
  return {
    title: words.title,
    description: words.description,
    body: `<h1>${words.title}</h1>
<p>${words.intro(decisions.size)}</p>
<p class="muted">${words.taxedHint}</p>
<p><label><input type="checkbox" id="only-disputed"> ${words.onlyDisputed}</label></p>
<h2>${escapeHtml(TREE_QUESTION[language])}</h2>
<ul class="contents">${DECISION_TREE.map((b) => `<li><a href="#${b.id}">${escapeHtml(b.title[language])}</a></li>`).join('')}</ul>
${DECISION_TREE.map(
  (b) => `<section class="branch" id="${b.id}">
<h2>${escapeHtml(b.title[language])}</h2>
<p class="heads" aria-hidden="true"><span>${words.answer}</span><span>${words.decided}</span><span>${words.taxed}</span></p>
${b.questions.map((q) => question(q, true)).join('\n')}
</section>`,
).join('\n')}
<h2>${words.missing}</h2>
<p>${words.missingWhy}</p>
<ul>${missing.join('\n')}</ul>`,
  };
}

/** The outcomes a rule decides, for the page of the rule. */
export const decidedBy = (rule: string, language: TreeLanguage): { id: string; text: string }[] =>
  decisionsOf(DECISION_TREE)
    // of several readings the first: the others stand beside it
    .filter((d, i, all) => d.rules.includes(rule) && all.findIndex((other) => other.path.at(-1)!.answer === d.path.at(-1)!.answer) === i)
    .map((d) => ({ id: d.id, text: [d.branch.title, ...d.path.map((p) => p.answer)].map((t) => t[language]).join(' → ') }));
