# Cases

A case is a short invented history with the figures it must give. (`ruling-…` and `letter-…` take their figures from a court ruling or an official letter, named in `basis`.) It is the unit in which this project discusses what is right:
a wrong result is reported as a case, a legal question is settled with one, and all of them are run with every change. You can
write one without knowing the code.

```text
cases/sold-on-leap-day/
  transactions.csv   what happened            you write it (docs/csv-format.md)
  case.json          prices, expected figures  you write it
  explained.md       what the engine says      npm run cases writes it
```

## Writing one

**In the browser:** build the history in the [playground](https://rechenblock.github.io/tax-engine/), press "Make a test case",
and it opens an issue with both files filled in. Somebody will turn it into a folder.

**In the repository:**

```sh
npm install
npm run cases -- new sold-on-leap-day     # a folder with an example to change
npm run cases -- figures sold-on-leap-day # what the engine says, to compare with your own figures
npm run cases                             # writes explained.md and the index
npm test
```

`case.json`:

```json
{
  "$schema": "../case.schema.json",
  "title": "Sold on the last day of the holding period",
  "about": "Bought on 15 March 2023. The year ends with 15 March 2024, so that sale is taxable, and one day later it is not.",
  "rules": ["DE.23.HOLDING_PERIOD"],
  "prices": { "ETH": { "2024-03-15": "3400" } },
  "expect": {
    "years": { "2024": { "privateSalesEur": "1200", "taxFreeGainEur": "1250" } },
    "sales": { "last-day": { "gainEur": "1200", "taxableGainEur": "1200" } },
    "issues": []
  }
}
```

| Field | Holds |
| --- | --- |
| `title` | What the case shows, in one line |
| `about` | What happens and why the figures are what they are, with the arithmetic. A reader should be able to follow it with pencil and paper. |
| `rules` | The ids of the rules it shows ([rules-de.md](rules-de.md)); each must turn up in the explanation |
| `basis` | Law, letters and rulings beyond those of the rules, where the figures rest on them |
| `prices` | Coin → day or moment → euros |
| `settings`, `overrides`, `taxInputs` | As in [csv-format.md](csv-format.md#settings-corrections-other-figures) |
| `expect` | The figures. What is not stated is not checked, so state what the case is about: `years`, `sales` and `income` by row id, `balances` by wallet, `issues` by code (`[]`: nothing is open) |
| `views` | The same history with another setting or answer and its own `expect`: for a disputed point, both positions |

Last, the case gets its place in the [decision tree](decision-tree.md): its name under `cases` of the answer it is about, in
`src/jurisdictions/de/tree/`. If no answer fits, one is missing ([testing.md](testing.md#the-decision-tree)).

An editor that knows JSON schemas completes all of this from [`case.schema.json`](../cases/case.schema.json).

## What makes a good one

- **Worked out by hand first.** The expected figures come from the law and a calculator, not from the engine. A case copied from
  the engine's output proves only that it does what it does. If yours disagrees, that is the most useful case of all: send it.
- **Small.** Three to ten rows, round amounts, one question. Two questions are two cases.
- **Invented.** Dates, amounts, prices and names of wallets are made up. Prices need not be real; `57000` is easier to follow
  than `56872.13`.

## From your own data

What goes wrong usually goes wrong in real histories, and those do not belong on the internet: a date and an amount are enough to
find a transaction on a public blockchain, and with it the wallet. So:

1. Cut the table down to the rows that matter. Is the figure still wrong? Then the others were not needed.
2. Disguise it: `npx @rechenblock/tax-engine disguise my.csv --factor 0.37`, or the button in the playground. Wallets,
   protocols, ids and hashes become letters and numbers, notes go, times become the order within the day, and all amounts are
   multiplied by a number you keep to yourself.
3. Change the days, and round the amounts. A disguise is not anonymity: coins, types and days are still there, because the
   calculation rests on them.
4. Read it once more as a stranger would. When in doubt, invent a history of the same shape instead.

An issue that shows real data is edited, and its history deleted, as soon as we see it; what was public for a minute may still
have been copied.
