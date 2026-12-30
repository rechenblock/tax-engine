import { LANGUAGES, type Language } from '@rechenblock/tax-engine';
import { differences, figuresOf } from '@rechenblock/tax-engine/cases';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { PageContext, pageFor, usePage } from './context';
import { download, readAddress, writeAddress } from './lib/browser';
import { tryAll, type ChangeInput, type Outcome, type PlaygroundInput } from './lib/calculate';
import { asJson, asMarkdown } from './lib/take';
import { CASES, exampleOf, FIRST_CASE, inputOf, ownTable, type SampleCase } from './lib/cases';
import { LawCard, MoreCard, PricesCard, TransactionsCard } from './parts/Input';
import { MakeCase } from './parts/MakeCase';
import { FormLines, OpenPoints, Records, YearFigures } from './parts/Result';
import { RuleDialog } from './parts/RuleDialog';
import { Footer, Header, Promo } from './parts/Frame';

const start = readAddress();
const firstLanguage = (): Language => LANGUAGES.find((l) => l === start.lang) ?? (navigator.language.startsWith('de') ? 'de' : 'en');
const firstSample = (): SampleCase => CASES.find((c) => c.slug === start.case) ?? exampleOf(start.example, firstLanguage()) ?? CASES.find((c) => c.slug === FIRST_CASE)!;

export function App() {
  const [language, setLanguage] = useState(firstLanguage);
  /** What is calculated, and the case that was chosen, until another table takes its place. */
  const [{ input, sample }, setWork] = useState<{ input: PlaygroundInput; sample: SampleCase | undefined }>(() => {
    const first = firstSample();
    return { input: inputOf(first), sample: first };
  });
  const [year, setYear] = useState(Number(start.year) || undefined);
  const [rule, setRule] = useState<string>();
  const page = useMemo(() => pageFor(language, setRule), [language]);

  // typing stays quick while a large table is calculated
  const calculated = useDeferredValue(input);
  const { outcome, refused } = useMemo(() => tryAll(calculated), [calculated]);

  useEffect(() => writeAddress({ [sample?.fromTree ? 'example' : 'case']: sample?.slug, lang: language, year: year?.toString() }), [sample, language, year]);
  useEffect(() => {
    document.documentElement.lang = language === 'de' ? 'de' : 'en';
    document.title = `${page.words.title} · Rechenblock Tax Engine`;
  }, [language, page]);

  const change: ChangeInput = (next) => setWork((now) => ({ ...now, input: { ...now.input, ...next(now.input) } }));
  const loadTable = (csv: string) => setWork((now) => ({ input: ownTable(csv, now.input.settings, now.sample), sample: undefined }));
  const chooseLanguage = (next: Language) => {
    setLanguage(next);
    // the examples of the tree have words of their own in each language
    setWork((now) => (now.sample?.fromTree ? { ...now, sample: exampleOf(now.sample.slug, next) } : now));
  };
  const choose = (next: SampleCase) => {
    setWork({ input: inputOf(next), sample: next });
    setYear(undefined);
  };

  return (
    <PageContext value={page}>
      <Header onLanguage={chooseLanguage} />
      <main>
        <Promo />
        <div className="columns">
          <div className="column">
            <TransactionsCard input={input} outcome={outcome} onChange={change} sample={sample} onSample={choose} onTable={loadTable} />
            <PricesCard input={input} outcome={outcome} onChange={change} />
            <LawCard input={input} onChange={change} />
            <MoreCard key={sample?.slug} input={input} onChange={change} />
          </div>
          {refused === undefined ? (
            <ResultColumn input={calculated} outcome={outcome} onChange={change} sample={sample} year={year} onYear={setYear} />
          ) : (
            <div className="column">
              <p className="box box-bad" role="status">
                {page.words.refused} {refused}
              </p>
            </div>
          )}
        </div>
      </main>
      <Footer />
      {rule && <RuleDialog key={rule} id={rule} onClose={() => setRule(undefined)} />}
    </PageContext>
  );
}

interface ResultProps {
  input: PlaygroundInput;
  outcome: Outcome;
  onChange: ChangeInput;
  sample: SampleCase | undefined;
  year: number | undefined;
  onYear: (year: number) => void;
}

function ResultColumn({ input, outcome, onChange, sample, year, onYear }: ResultProps) {
  const { words, language, format } = usePage();
  const [making, setMaking] = useState(false);
  const [copied, setCopied] = useState(false);
  const { result } = outcome;
  // the year asked for, else the last one with a sale or a reward
  const busy = (y: number) => result.disposals.some((d) => d.taxYear === y) || result.incomes.some((i) => i.taxYear === y) || result.capitalIncome.some((c) => c.taxYear === y);
  const shown = result.years.find((y) => y.year === year) ?? result.years.findLast((y) => busy(y.year)) ?? result.years.at(-1);
  const wrong = sample ? differences(sample.taxCase.expect, figuresOf(result)) : [];
  if (!shown)
    return (
      <div className="column" aria-live="polite">
        <p className="card">{words.nothing}</p>
        <OpenPoints outcome={outcome} input={input} onChange={onChange} />
      </div>
    );
  return (
    <div className="column" aria-live="polite">
      <section className="card">
        <div className="row row-apart">
          <h2>{words.result}</h2>
          <label className="inline">
            {words.year}{' '}
            <select value={shown.year} onChange={(e) => onYear(Number(e.target.value))}>
              {result.years.map((y) => (
                <option key={y.year}>{y.year}</option>
              ))}
            </select>
          </label>
        </div>
        <YearFigures year={shown} />
        {sample && <p className={wrong.length === 0 ? 'note note-good' : 'note'}>{wrong.length === 0 ? words.agrees : words.differs}</p>}
      </section>
      <OpenPoints outcome={outcome} input={input} onChange={onChange} />
      <Records result={result} year={shown.year} />
      <FormLines year={shown} />
      <section className="card">
        <h2>{words.take}</h2>
        <div className="row">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(asMarkdown(outcome, words, { language, formatter: format }));
              setCopied(true);
            }}
          >
            {copied ? words.copied : words.markdown}
          </button>
          <button type="button" onClick={() => download('result.json', asJson(outcome))}>
            {words.json}
          </button>
          <button type="button" className="button-main" onClick={() => setMaking(true)}>
            {words.makeCase}
          </button>
        </div>
      </section>
      {making && <MakeCase input={input} outcome={outcome} onClose={() => setMaking(false)} />}
    </div>
  );
}
