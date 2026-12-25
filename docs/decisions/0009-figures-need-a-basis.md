# 9. A changed figure needs a legal basis and a case

## Situation

People file tax returns with these figures. A pull request, written by a person or by an AI agent, can be well made, plausible and
wrong, and arguments of the kind "other programs do it this way" are easy to find for anything.

## Decision

A change of what is calculated is accepted with

1. a source: a statute, a letter of the ministry or another official statement, a ruling; for a disputed point, a published opinion
   as well;
2. a case with figures worked out by hand from that source;
3. the rule, its translations and [rules-de.md](../rules-de.md) changed with it.

A check in CI looks for the first two before a person looks at anything. What only moves code states that no figure changes, and
the cases prove it.

## Consequences

- The discussion is about the source and the example, not about who is right.
- Some good intentions fail at the first hurdle. The [issue form](https://github.com/rechenblock/tax-engine/issues/new?template=rule.yml)
  is the place to ask for help with the source.
- Everything else (speed, wording, tools, documents, more cases) goes through an ordinary review.
