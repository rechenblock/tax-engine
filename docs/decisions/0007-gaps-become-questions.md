# 7. A gap gets a cautious assumption and a question

## Situation

Histories are incomplete: an exchange has closed, a wallet was forgotten, a price does not exist. Stopping helps nobody; filling the
gap silently makes a wrong figure look like a right one.

## Decision

The calculation always runs to the end. A gap gets a documented assumption that rather costs tax than hides it: coins sold without a
purchase cost 0 € and were bought that day. The assumption is a step of the explanation, and an issue asks about it.

Each issue is rated by what an answer could change: a taxable amount, perhaps something, nothing. `ranges` gives the lowest and
highest result of a year that answers could lead to.

Where the records themselves say something else is far more likely, the likely thing is assumed and asked about in the same way: coins
back in their wallet within a week, one of two prices that contradict each other. The tax follows what happened, not the worst that
could have happened.

## Consequences

- There is a figure from the first file on, and a list of what stands between it and a reliable one, the weightiest first.
- An application must show the issues. A result without them is misleading, and [integration.md](../integration.md) says so.
- What cannot be placed (`unsupported`) is left out and listed, never guessed.
