import { Decimal } from '../model/index.js';
import type { Explanation, ExplanationStep } from '../explain/explanation.js';
import type { Formatter } from '../explain/messages.js';
import type { Language } from '../explain/languages.js';
import { formatterOf, renderMessage } from '../explain/render.js';
import type { EngineResult, TaxYearReport } from '../types.js';
import { WORDS } from './words.js';

export interface DescribeOptions {
  language?: Language;
  /** Only this year; else every year of the result. */
  year?: number;
  /** Euros, amounts and dates. English: "€1,234.50", ISO dates; the other languages as German forms write them. */
  formatter?: Formatter;
  /** Every sale and every income with its steps. Off: only the totals of each year. */
  details?: boolean;
  /** Steps that tell what the reader can do about a point ("import that wallet"). A document leaves them out. */
  advice?: boolean;
}

const isZero = (x: string) => new Decimal(x).isZero();

/**
 * A result as Markdown, for a person or a language model to read: every figure of a year with the steps, the rules and
 * the prices behind it, in the order somebody would check it.
 */
export function describeResult(result: EngineResult, options: DescribeOptions = {}): string {
  const { language = 'en', details = true, advice = false } = options;
  const f = options.formatter ?? formatterOf(language);
  const words = WORDS[language];
  const lines: string[] = [];
  const add = (...text: string[]) => lines.push(...text);
  const shown = (e: Explanation): ExplanationStep[] => e.filter((s) => advice || s.kind !== 'advice');
  const text = (s: ExplanationStep) => `${renderMessage(s.message, f, language)}${s.rule ? ` \`${s.rule}\`` : ''}`;
  // a total and its threshold share a step: said once
  const steps = (e: Explanation) => add(...new Set(shown(e).map((s) => `- ${s.kind === 'warning' ? '⚠ ' : ''}${text(s)}`)));

  const section = (title: string, e: Explanation) => {
    add('', `### ${title}`, '');
    steps(e);
  };

  const describeYear = (y: TaxYearReport) => {
    const { privateSales, otherIncome, capitalIncome } = y;
    const ofYear = <T extends { taxYear: number }>(records: readonly T[]) => records.filter((r) => r.taxYear === y.year);
    const [sales, incomes, results] = [ofYear(result.disposals), ofYear(result.incomes), ofYear(result.capitalIncome)];
    const hasCapital = capitalIncome.recordIds.length + capitalIncome.disposalIds.length + capitalIncome.securityDisposalIds.length + capitalIncome.incomeIds.length > 0 || !isZero(capitalIncome.totalNetEur);
    add('', `## ${words.year(y.year)}`);
    if (sales.length > 0 || !isZero(privateSales.totalNetEur) || !isZero(privateSales.losses.broughtForwardEur)) {
      section(words.privateSales, [...privateSales.explanation, ...privateSales.freigrenze.explanation, ...privateSales.losses.explanation]);
    }
    if (incomes.length > 0 || !isZero(otherIncome.netEur)) section(words.otherIncome, [...otherIncome.explanation, ...otherIncome.freigrenze.explanation]);
    if (hasCapital) section(words.capitalIncome, capitalIncome.explanation);
    if (y.payReceived) section(words.pay, y.payReceived.explanation);
    if (y.beforeResidence) section(words.beforeResidence, y.beforeResidence.explanation);

    const forms = [...y.formLines, ...capitalIncome.formLines].filter((l) => l.about !== undefined || !isZero(l.valueEur));
    if (forms.length > 0) {
      add('', `### ${words.formLines}`, '');
      add(...forms.map((l) => `- ${l.form}, ${l.line}: ${l.label} – ${f.eur(l.entryEur)}`));
      // a form that is not out yet, amounts it has no line for
      steps(forms.flatMap((l) => l.explanation.filter((s) => s.kind === 'warning')));
    }
    if (!details) return;

    if (sales.length > 0) add('', `### ${words.sales}`);
    for (const d of sales) {
      add('', `#### ${f.date(d.date)} · ${f.amount(d)} · ${d.wallet} · ${words.gain} ${f.eur(d.gainEur)} (\`${d.txId}\`)`, '');
      steps(d.explanation);
      if (d.matches.length === 0) continue;
      add(`- ${words.lots}:`);
      add(...d.matches.map((m) => `  - ${words.lot(f.amount(m), f.date(m.acquiredDate))}: ${f.eur(m.proceedsEur)} − ${f.eur(m.costEur)} − ${f.eur(m.feesEur)} = ${f.eur(m.gainEur)}. ${text(m.holding)}`));
    }
    if (incomes.length > 0) add('', `### ${words.income}`);
    for (const i of incomes) {
      add('', `#### ${f.date(i.date)} · ${f.amount(i)} · ${i.wallet} · ${f.eur(i.valueEur)} (\`${i.txId}\`)`, '');
      steps(i.explanation);
    }
    if (results.length > 0) add('', `### ${words.events}`);
    for (const c of results) {
      add('', `#### ${f.date(c.date)} · ${f.amount(c)} · ${c.wallet} · ${f.eur(c.netEur)} (\`${c.txId}\`)`, '');
      steps(c.explanation);
    }
  };

  const years = result.years.filter((y) => options.year === undefined || y.year === options.year);
  years.forEach(describeYear);

  const issues = result.issues.filter((i) => options.year === undefined || restsOn(result, options.year).has(i.id));
  if (issues.length > 0) {
    add('', `## ${words.issues}`);
    for (const i of issues) {
      add('', `**${i.code}** (${i.severity}${i.txIds.length > 0 ? `, ${i.txIds.map((t) => `\`${t}\``).join(', ')}` : ''})`, '');
      steps(i.explanation);
    }
  }
  add('', `_${words.footer}_`);
  return `${lines.join('\n').trim()}\n`;
}

/** The open points of a year: its own, and earlier ones its figures rest on (a purchase without a price, sold now). */
function restsOn({ years, ranges }: EngineResult, year: number): Set<string> {
  const range = ranges.find((r) => r.year === year);
  return new Set([...(years.find((y) => y.year === year)?.issueIds ?? []), ...(range?.unrated ?? []), ...(range?.pots.flatMap((p) => p.questions.map((q) => q.issueId)) ?? [])]);
}
