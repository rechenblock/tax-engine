# 2. The explanation is part of the result

## Situation

A program that prints "1,195 €" asks to be believed. An explanation written afterwards by the user interface can be wrong while the
figure is right, and the other way round.

## Decision

The code that makes a figure also records why: typed steps with raw values and, where law is applied, the id of the rule. The
sentence is made from a catalogue when it is shown. New behaviour without a new step is an incomplete change.

## Consequences

- Every figure opens down to purchases, price and rule, in any language, in an app, a document or a terminal.
- An assumption cannot hide: it is a step of its own kind.
- The compiler asks for every sentence in every language. That makes a new step more work, on purpose.
- Results are larger. For a hundred thousand transactions that is still fine in a browser.
