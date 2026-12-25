# 8. Transactions are never changed

## Situation

People have to correct what a file says: a wrong type, a missing value, two clocks that differ. The ministry's letter (Rz. 90) accepts
changes by hand when they are marked and reasoned.

## Decision

Transactions are what the source said. Corrections and answers are a second input, `UserOverrides`, keyed by transaction. The engine
applies them, names them in the explanation of everything they touch, and lists them with `correctionsOf()`.

## Consequences

- A document can print what was imported, what was changed, and why.
- Undoing a correction is deleting an entry.
- The same file imported again does not lose the corrections, as long as the application keeps its ids stable.
- Impossible corrections are refused with an issue instead of being applied.
