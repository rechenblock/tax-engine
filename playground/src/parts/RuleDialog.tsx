import { deRuleText } from '@rechenblock/tax-engine';
import { usePage } from '../context';
import { CASES } from '../lib/cases';
import { Dialog } from './Dialog';

export function RuleDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { language, words } = usePage();
  const rule = deRuleText(id, language);
  if (!rule) return null;
  const examples = CASES.filter((c) => c.taxCase.rules.includes(id));
  return (
    <Dialog title={rule.title} onClose={onClose}>
      <p className="muted">
        <code>{rule.id}</code>
      </p>
      <p>{rule.summary}</p>
      {rule.disputed && <p className="box box-assume">{words.disputed}</p>}
      <h3>{words.sources}</h3>
      <ul>
        {rule.refs.map((r) => (
          <li key={r.label}>{r.url ? <a href={r.url}>{r.label}</a> : r.label}</li>
        ))}
      </ul>
      {examples.length > 0 && (
        <>
          <h3>{words.examples}</h3>
          <ul>
            {examples.map((c) => (
              <li key={c.slug}>
                <a href={`?case=${c.slug}&lang=${language}`}>{c.taxCase.title}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
