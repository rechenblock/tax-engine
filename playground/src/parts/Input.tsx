import { inputProblems, readPrices, writePriceRequests } from '@rechenblock/tax-engine/csv';
import { berlinTimestamp } from '@rechenblock/tax-engine/model';
import { useId, useRef, useState, type ReactNode } from 'react';
import { usePage } from '../context';
import { download } from '../lib/browser';
import { withPrice, withPrices, type ChangeInput, type Outcome, type PlaygroundInput } from '../lib/calculate';
import { CASES, type SampleCase } from '../lib/cases';
import { chosen, LAW_SETTING_NAMES, LAW_SETTINGS, withSetting } from '../lib/settings';
import { RuleButton } from './Steps';

/** Everything that goes into the calculation. */

interface Props {
  input: PlaygroundInput;
  outcome: Outcome;
  onChange: ChangeInput;
}

const FORMAT = 'https://github.com/rechenblock/tax-engine/blob/main/docs/csv-format.md';

export function TransactionsCard({ input, outcome, onChange, sample, onSample, onTable }: Props & { sample: SampleCase | undefined; onSample: (sample: SampleCase) => void; onTable: (csv: string) => void }) {
  const { words, language } = usePage();
  const [table, select] = [useId(), useId()];
  const { problems } = outcome;
  /** Pasted over all there was: somebody's own table, as from a file, not a change of the case. */
  const replacing = useRef(false);
  const unknownHeader = problems.some((p) => p.line === 1) && input.csv.trim() !== '';
  return (
    <section className="card">
      <h2>{words.transactions}</h2>
      <label htmlFor={select}>{words.chooseCase}</label>
      <select id={select} value={sample?.slug ?? ''} onChange={(e) => onSample(CASES.find((c) => c.slug === e.target.value)!)}>
        {!sample && <option value="">{words.ownTable}</option>}
        {sample?.fromTree && <option value={sample.slug}>{sample.taxCase.title}</option>}
        {CASES.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.taxCase.title}
          </option>
        ))}
      </select>
      {sample && <p className="about">{sample.taxCase.about}</p>}
      {sample?.fromTree && (
        <p>
          <a href={`${import.meta.env.BASE_URL}${language === 'de' ? 'de/' : ''}decision-tree/#${sample.slug}`}>{words.backToTree}</a>
        </p>
      )}
      <div className="row">
        <FileButton onText={onTable}>{words.load}</FileButton>
        <a href={FORMAT}>{words.format}</a>
      </div>
      <label htmlFor={table}>{words.table}</label>
      <textarea
        id={table}
        className="table"
        spellCheck={false}
        wrap="off"
        rows={Math.min(16, input.csv.split('\n').length + 1)}
        value={input.csv}
        onPaste={({ currentTarget: { selectionStart, selectionEnd, value } }) => {
          replacing.current = selectionStart === 0 && selectionEnd === value.length;
        }}
        onChange={({ target: { value }, nativeEvent }) => {
          if (replacing.current && (nativeEvent as InputEvent).inputType === 'insertFromPaste') onTable(value);
          else onChange(() => ({ csv: value }));
          replacing.current = false;
        }}
      />
      {problems.length > 0 && (
        <div className="box box-bad" role="status">
          <p>{words.problems(problems.length)}</p>
          <ul>
            {problems.slice(0, 8).map((p, i) => (
              <li key={i}>
                {words.line(p.line)}: {p.message}
              </li>
            ))}
          </ul>
          {unknownHeader && (
            <p>
              {words.foreignFile} <a href="https://rechenblock.de">rechenblock.de</a>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

const MOST_PRICES = 40;

export function PricesCard({ input, outcome, onChange }: Props) {
  const { words, format } = usePage();
  const [problem, setProblem] = useState('');
  const { needed } = outcome;
  const missing = needed.filter((p) => p.eur === undefined);
  // the missing ones first, as long as a person would type them
  const shown = [...missing, ...needed.filter((p) => p.eur !== undefined)].slice(0, MOST_PRICES);

  const load = (text: string) => {
    const { prices, problems } = readPrices(text);
    setProblem(problems.map((p) => `${words.line(p.line)}: ${p.message}`).join(' · '));
    onChange((now) => ({ prices: withPrices(now.prices, prices) }));
  };

  return (
    <section className="card">
      <h2>{words.prices}</h2>
      <p className="muted">{needed.length === 0 ? words.noPrices : words.pricesNeeded(missing.length, needed.length)}</p>
      <div className="prices">
        {shown.map((p) => (
          <label key={`${p.asset} ${p.day}`} className={p.eur === undefined ? 'price price-missing' : 'price'}>
            <span>
              1 {p.asset} · {format.date(p.day)}
            </span>
            <input inputMode="decimal" aria-label={words.priceOf(p.asset, format.date(p.day))} placeholder="€" value={p.exact ? p.eur : (input.prices[p.asset]?.[p.day] ?? '')} readOnly={p.exact} onChange={({ target: { value } }) => onChange((now) => ({ prices: withPrice(now.prices, p.asset, p.day, value) }))} />
          </label>
        ))}
      </div>
      {needed.length > 0 && (
        <div className="row">
          <FileButton onText={load}>{words.loadPrices}</FileButton>
          <button type="button" onClick={() => download('prices.csv', writePriceRequests(needed.map((p) => ({ asset: p.asset, timestamp: berlinTimestamp(p.day) }))))}>
            {words.savePrices}
          </button>
        </div>
      )}
      {problem && <p className="box box-bad">{problem}</p>}
      {missing.length > 0 && <p className="muted">{words.pricesApp}</p>}
    </section>
  );
}

export function LawCard({ input, onChange }: Omit<Props, 'outcome'>) {
  const { words, language } = usePage();
  const changed = Object.keys(input.settings).length;
  return (
    <details className="card" open={changed > 0}>
      <summary>
        <h2>{words.law}</h2>
      </summary>
      <p className="muted">{words.lawHint}</p>
      {LAW_SETTING_NAMES.map((name) => {
        const setting = LAW_SETTINGS[name];
        const word = (pair: readonly [string, string]) => pair[language === 'de' ? 1 : 0];
        return (
          <div key={name} className="setting">
            <label>
              <span>{language === 'de' ? setting.de : setting.en}</span>
              <select value={chosen(input.settings, name)} onChange={({ target: { value } }) => onChange((now) => ({ settings: withSetting(now.settings, name, value) }))}>
                {Object.entries(setting.values).map(([value, pair]) => (
                  <option key={value} value={value}>
                    {word(pair)}
                  </option>
                ))}
              </select>
            </label>
            <RuleButton id={setting.rule} />
          </div>
        );
      })}
      <div className="setting">
        <label>
          <span>{words.resident}</span>
          <input
            type="date"
            value={input.settings.residentSince ?? ''}
            onChange={({ target: { value } }) =>
              onChange(({ settings: { residentSince: _, ...others } }) => ({ settings: value ? { ...others, residentSince: value } : others }))
            }
          />
        </label>
        <RuleButton id="DE.RESIDENCE" />
      </div>
    </details>
  );
}

const asJson = ({ overrides, taxInputs }: PlaygroundInput) => JSON.stringify({ overrides, taxInputs }, null, 2);

export function MoreCard({ input, onChange }: Omit<Props, 'outcome'>) {
  const { words } = usePage();
  /** What is typed and cannot be used yet, with what is wrong with it. */
  const [draft, setDraft] = useState<{ text: string; problems: string[] }>();
  const hint = useId();
  const change = (text: string) => {
    let read: unknown;
    try {
      read = JSON.parse(text);
    } catch {
      // half-typed: it stays as it is, and the last valid one counts
      return setDraft({ text, problems: [] });
    }
    const problems = inputProblems(read);
    if (problems.length > 0) return setDraft({ text, problems });
    const { overrides = {}, taxInputs = {} } = read as Partial<PlaygroundInput>;
    onChange(() => ({ overrides, taxInputs }));
    setDraft(undefined);
  };
  const used = Object.keys(input.overrides).length + Object.keys(input.taxInputs).length > 0;
  return (
    <details className="card" open={used}>
      <summary>
        <h2>{words.more}</h2>
      </summary>
      <p id={hint} className="muted">
        {words.moreHint} <a href={`${FORMAT}#settings-corrections-other-figures`}>{words.format}</a>
      </p>
      <textarea className="table" spellCheck={false} rows={8} aria-label={words.more} aria-describedby={hint} value={draft?.text ?? asJson(input)} onChange={(e) => change(e.target.value)} />
      {draft && (
        <div className="box box-bad" role="status">
          <p>{draft.problems.length === 0 ? words.badJson : words.badFigures}</p>
          {draft.problems.length > 0 && (
            <ul>
              {draft.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}

function FileButton({ children, onText }: { children: ReactNode; onText: (text: string) => void }) {
  return (
    <label className="button">
      {children}
      <input
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onText(await file.text());
        }}
      />
    </label>
  );
}
