import { useId, useMemo, useState } from 'react';
import { usePage } from '../context';
import { download } from '../lib/browser';
import type { Outcome, PlaygroundInput } from '../lib/calculate';
import { disguisedCase, emptyForm, issueLink, randomFactor, type CaseText } from '../lib/new-case';
import { Dialog } from './Dialog';

/** What is on the screen as a case for the repository, disguised and shown before it goes anywhere. */
export function MakeCase({ input, outcome, version, onClose }: { input: PlaygroundInput; outcome: Outcome; version: string; onClose: () => void }) {
  const { words } = usePage();
  const [kind, setKind] = useState<'wrong-figure' | 'case'>('wrong-figure');
  const [about, setAbout] = useState('');
  const [factor, setFactor] = useState(randomFactor);
  const [edited, setEdited] = useState<Partial<CaseText>>({});
  const [aboutId, factorId, factorHint] = [useId(), useId(), useId()];

  const made = useMemo(() => {
    try {
      return disguisedCase(input, outcome, factor, about);
    } catch {
      return undefined; // a factor that is none (yet)
    }
  }, [input, outcome, factor, about]);
  const text = made && { ...made, ...edited };
  const link = text && issueLink(kind, text, about, version);

  return (
    <Dialog title={words.caseTitle} onClose={onClose}>
      <p>{words.caseIntro}</p>
      <fieldset>
        {(['wrong-figure', 'case'] as const).map((k) => (
          <label key={k} className="choice">
            <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {k === 'case' ? words.kindNew : words.kindWrong}
          </label>
        ))}
      </fieldset>
      <label htmlFor={aboutId}>{words.about}</label>
      <textarea id={aboutId} rows={3} value={about} onChange={(e) => setAbout(e.target.value)} />
      <label htmlFor={factorId}>{words.factor}</label>
      <input id={factorId} className="short" inputMode="decimal" value={factor} aria-describedby={factorHint} onChange={(e) => { setFactor(e.target.value); setEdited({}); }} />
      <p id={factorHint} className="muted">
        {words.factorHint}
      </p>
      {text && (
        <>
          <textarea className="table" aria-label="transactions.csv" spellCheck={false} wrap="off" rows={7} value={text.csv} onChange={(e) => setEdited({ ...edited, csv: e.target.value })} />
          <textarea className="table" aria-label="case.json" spellCheck={false} wrap="off" rows={7} value={text.json} onChange={(e) => setEdited({ ...edited, json: e.target.value })} />
          <div className="row">
            <a className="button button-main" href={link ?? emptyForm(kind)} target="_blank" rel="noreferrer">
              {words.openIssue}
            </a>
            <button type="button" onClick={() => { download('transactions.csv', text.csv); download('case.json', text.json); }}>
              {words.save}
            </button>
          </div>
          {!link && <p className="muted">{words.tooLong}</p>}
        </>
      )}
    </Dialog>
  );
}
