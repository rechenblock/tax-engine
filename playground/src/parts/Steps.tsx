import { deRuleText, renderMessage, type ExplanationStep } from '@rechenblock/tax-engine';
import { usePage } from '../context';

/** An explanation: each step with its kind, its sentence and the rule it applies. This is all it takes to show one. */
export function Steps({ steps }: { steps: readonly ExplanationStep[] }) {
  const { language, words, format } = usePage();
  return (
    <ol className="steps">
      {steps.map((step, i) => (
        <li key={i} className={`step step-${step.kind}`}>
          <span className="step-kind">{words.kinds[step.kind]}</span>
          <span>
            {renderMessage(step.message, format, language)} {step.rule && <RuleButton id={step.rule} />}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Names a rule and opens its text with the sources. */
export function RuleButton({ id }: { id: string }) {
  const { language, openRule } = usePage();
  const rule = deRuleText(id, language);
  return (
    <button type="button" className={`rule${rule?.disputed ? ' rule-disputed' : ''}`} title={rule?.title} onClick={() => openRule(id)}>
      § {id}
    </button>
  );
}
