import { TX_LABEL_NAMES_DE, TX_LABEL_NAMES_EN, type Disposal, type EngineResult, type Explanation, type Issue, type TaxYearReport } from '@rechenblock/tax-engine';
import { compatibleLabels, Decimal, isFiat, type AssetAmount, type Transaction, type TxLabel } from '@rechenblock/tax-engine/model';
import { useState, type ReactNode } from 'react';
import { usePage } from '../context';
import type { Outcome, PlaygroundInput } from '../lib/calculate';
import { Steps } from './Steps';

/** What the engine says: the year, what is open, every sale and every reward with its working, the lines of the return. */

const isZero = (x: string) => new Decimal(x).isZero();

export function YearFigures({ year }: { year: TaxYearReport }) {
  const { words, format } = usePage();
  const { privateSales, otherIncome, capitalIncome } = year;
  return (
    <div className="figures">
      <Figure title={words.privateSales} eur={privateSales.totalNetEur} taxable={privateSales.losses.taxableEur} why={[...privateSales.explanation, ...privateSales.freigrenze.explanation, ...privateSales.losses.explanation]} />
      <Figure title={words.otherIncome} eur={otherIncome.netEur} taxable={otherIncome.freigrenze.taxableEur} why={[...otherIncome.explanation, ...otherIncome.freigrenze.explanation]} />
      {(capitalIncome.formLines.length > 0 || !isZero(capitalIncome.totalNetEur)) && <Figure title={words.capital} eur={capitalIncome.totalNetEur} taxable={capitalIncome.taxableEur} why={capitalIncome.explanation} />}
      <div className="figure">
        <h3>{words.taxFree}</h3>
        <p className="figure-eur">{format.eur(privateSales.taxFreeGainEur)}</p>
      </div>
    </div>
  );
}

function Figure({ title, eur, taxable, why }: { title: string; eur: string; taxable: string; why: Explanation }) {
  const { words, format } = usePage();
  // a total and its limit can share a step
  const steps = why.filter((s, i) => why.findIndex((o) => JSON.stringify(o) === JSON.stringify(s)) === i);
  return (
    <div className="figure">
      <h3>{title}</h3>
      <p className="figure-eur">{format.eur(eur)}</p>
      <p className={isZero(taxable) ? 'muted' : 'figure-taxable'}>{words.taxable(format.eur(taxable))}</p>
      {!isZero(eur) && (
        <details>
          <summary>{words.why}</summary>
          <Steps steps={steps} />
        </details>
      )}
    </div>
  );
}

/** Answering a question is a change of the input: the type of a deposit nobody sent, for example. */
export function OpenPoints({ outcome, input, onChange }: { outcome: Outcome; input: PlaygroundInput; onChange: (input: PlaygroundInput) => void }) {
  const { words } = usePage();
  const { issues } = outcome.result;
  if (issues.length === 0) return null;
  const byId = new Map(outcome.transactions.map((t) => [t.id, t]));
  return (
    <section className="box box-assume">
      <h2>{words.open}</h2>
      <p>{words.openHint}</p>
      <Several items={issues} render={(issue: Issue) => {
        const tx = issue.code.startsWith('unmatched-') ? byId.get(issue.txIds[0]!) : undefined;
        return (
          <details key={issue.id} className="entry">
            <summary>
              <span className="entry-name">{issue.txIds.slice(0, 3).join(', ') || issue.wallet || issue.code}</span>
              <span className="entry-what">
                <code>{issue.code}</code>
              </span>
              <span className={`tag tag-${issue.impact.level}`}>{words.impact[issue.impact.level]}</span>
            </summary>
            <Steps steps={issue.explanation} />
            {tx && <TypeAnswer tx={tx} chosen={input.overrides.labels?.[tx.id]} onAnswer={(label) => onChange({ ...input, overrides: { ...input.overrides, labels: withAnswer(input.overrides.labels, tx.id, label) } })} />}
          </details>
        );
      }} />
    </section>
  );
}

function withAnswer(labels: Record<string, TxLabel> = {}, id: string, label: TxLabel | undefined): Record<string, TxLabel> {
  const { [id]: _, ...others } = labels;
  return label ? { ...others, [id]: label } : others;
}

function TypeAnswer({ tx, chosen, onAnswer }: { tx: Transaction; chosen: TxLabel | undefined; onAnswer: (label: TxLabel | undefined) => void }) {
  const { words, language } = usePage();
  const names = language === 'de' ? TX_LABEL_NAMES_DE : TX_LABEL_NAMES_EN;
  return (
    <label className="answer">
      {words.whatWasIt}{' '}
      <select value={chosen ?? ''} onChange={(e) => onAnswer((e.target.value || undefined) as TxLabel | undefined)}>
        <option value="">{words.asRecorded}</option>
        {compatibleLabels(tx).map((label) => (
          <option key={label} value={label}>
            {names[label]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Records({ result, year }: { result: EngineResult; year: number }) {
  const { words, format } = usePage();
  const ofYear = <T extends { taxYear: number }>(list: readonly T[]) => list.filter((x) => x.taxYear === year);
  const amount = (asset: string, value: string): string => format.amount({ asset, amount: value } satisfies AssetAmount);
  return (
    <>
      <Section title={words.sales} items={ofYear(result.disposals)}>
        {(d) => (
          <Entry key={d.id} name={format.date(d.date)} what={`${amount(d.asset, d.amount)}${d.counterAsset && d.counterAmount ? ` → ${amount(d.counterAsset, d.counterAmount)}` : ''} · ${d.wallet}`} eur={d.gainEur} tags={taxTags(d)}>
            <Steps steps={d.explanation} />
            <Lots sale={d} />
          </Entry>
        )}
      </Section>
      <Section title={words.incomes} items={ofYear(result.incomes)}>
        {(i) => (
          <Entry key={i.id} name={format.date(i.date)} what={`${amount(i.asset, i.amount)} · ${i.wallet}`} eur={i.valueEur}>
            <Steps steps={i.explanation} />
          </Entry>
        )}
      </Section>
      <Section title={words.results} items={ofYear(result.capitalIncome)}>
        {(c) => (
          <Entry key={c.id} name={format.date(c.date)} what={`${amount(c.asset, c.amount)} · ${c.wallet}`} eur={c.netEur}>
            <Steps steps={c.explanation} />
          </Entry>
        )}
      </Section>
    </>
  );
}

/** Fees of a transfer sell a few coins for a few cents: neither tag says anything about 0 €. */
const taxTags = (d: Disposal): ('taxable' | 'taxFree')[] => [...(isZero(d.taxableGainEur) ? [] : ['taxable' as const]), ...(isZero(d.taxFreeGainEur) ? [] : ['taxFree' as const])];

function Entry({ name, what, eur, tags = [], children }: { name: string; what: string; eur: string; tags?: ('taxable' | 'taxFree')[]; children: ReactNode }) {
  const { words, format } = usePage();
  return (
    <details className="entry">
      <summary>
        <span className="entry-name">{name}</span>
        <span className="entry-what">
          {what} {tags.map((t) => (
            <span key={t} className={`tag tag-${t}`}>
              {t === 'taxable' ? words.taxableTag : words.taxFreeTag}
            </span>
          ))}
        </span>
        <span className="entry-eur">{format.eur(eur)}</span>
      </summary>
      {children}
    </details>
  );
}

/** Which purchases the coins came from: the reason for the cost, and for whether the gain is taxed. */
function Lots({ sale }: { sale: Disposal }) {
  const { words, format } = usePage();
  if (isFiat(sale.asset) || sale.matches.length === 0) return null;
  return (
    <>
      <h3>{words.lots}</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>{words.bought}</th>
              <th className="num">{words.amount}</th>
              <th className="num">{words.proceeds}</th>
              <th className="num">{words.cost}</th>
              <th className="num">{words.fees}</th>
              <th className="num">{words.gain}</th>
            </tr>
          </thead>
          <tbody>
            {sale.matches.map((m, i) => (
              <tr key={i}>
                <td>{format.date(m.acquiredDate)}</td>
                <td className="num">{format.amount({ asset: m.asset, amount: m.amount })}</td>
                <td className="num">{format.eur(m.proceedsEur)}</td>
                <td className="num">{format.eur(m.costEur)}</td>
                <td className="num">{format.eur(m.feesEur)}</td>
                <td className="num">{format.eur(m.gainEur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Steps steps={sale.matches.map((m) => m.holding)} />
    </>
  );
}

export function FormLines({ year }: { year: TaxYearReport }) {
  const { words, format } = usePage();
  // gains and losses of the same size: a result of 0 €, but both have a line
  const lines = [...year.formLines, ...year.capitalIncome.formLines].filter((l) => l.about !== undefined || !isZero(l.valueEur));
  if (lines.length === 0) return null;
  // a form that is not out yet, amounts it has no line for: said once, not at each line
  const warnings = new Map(lines.flatMap((l) => l.explanation.filter((s) => s.kind === 'warning')).map((s) => [JSON.stringify(s), s]));
  return (
    <section className="card">
      <h2>{words.forms}</h2>
      <div className="scroll">
        <table>
          <tbody>
            {lines.map((l) => (
              <tr key={`${l.form} ${l.line} ${l.label}`}>
                <td>
                  {l.form}, {l.line}
                </td>
                <td lang="de">{l.label}</td>
                <td className="num">{format.eur(l.entryEur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {warnings.size > 0 && <Steps steps={[...warnings.values()]} />}
      <p className="muted">
        {words.formsApp} <a href="https://rechenblock.de">rechenblock.de</a>
      </p>
    </section>
  );
}

function Section<T>({ title, items, children }: { title: string; items: readonly T[]; children: (item: T) => ReactNode }) {
  if (items.length === 0) return null;
  return (
    <section className="card">
      <h2>{title}</h2>
      <Several items={items} render={children} />
    </section>
  );
}

const FIRST = 50;

/** The first of many, all of them on request: a list of thousands is slow to draw and nobody reads it. */
function Several<T>({ items, render }: { items: readonly T[]; render: (item: T) => ReactNode }) {
  const { words } = usePage();
  const [all, setAll] = useState(false);
  return (
    <>
      {(all ? items : items.slice(0, FIRST)).map(render)}
      {!all && items.length > FIRST && (
        <button type="button" onClick={() => setAll(true)}>
          {words.showAll(items.length)}
        </button>
      )}
    </>
  );
}
