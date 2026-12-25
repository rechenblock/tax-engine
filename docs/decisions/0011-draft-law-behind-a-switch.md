# 11. Draft law is calculated behind a switch

## Situation

A ministry's draft of 30 September 2026 would end the one-year period for coins bought from 2027. It is not enacted, its dates have
slipped, and people ask what it would mean for them.

## Decision

The draft is implemented as `cryptoReform2027: 'draft'` and is off by default. Everything calculated with it says that it is a draft.
Parts we left out are listed in [rules-de.md](../rules-de.md#pending-legal-changes).

## Consequences

- People can look at the consequences without having them in a return.
- If it is enacted, the default changes in one line, after the text has been compared with the draft.
- If it is dropped, the module goes.
