# Tests

A wrong figure in a tax return costs somebody money or trouble, so several independent things have to agree.

| What | Where | Holds |
| --- | --- | --- |
| Cases | [`cases/`](../cases/README.md), run by `test/cases.test.ts` | Whole histories with figures worked out by hand; every rule has one, or a reason why it cannot |
| Tests of rules and parts | `test/rules/`, `src/**/*.test.ts` | One rule or one function each, limits and odd input included |
| A second calculation | `test/properties/reference.test.ts` | The same tax calculated again by code that shares nothing with the engine, on random histories: every sale, every year and every coin left agree to the cent. Ordinary trades, and what is harder: loans, margin, derivatives, forced liquidations, tokens for coins, pools, protocols, under every view of the settings. A mistake would have to be made twice. |
| A second calculation of the years | `test/properties/years.test.ts` | Limits, losses carried back and forward, the allowance, one person and two assessed together: again from the text of the law alone, for random results around the limits |
| Properties | `test/properties/invariants.test.ts` | What must be true of any history: a year is the sum of its sales, the coins left are the balance, the order of the input does not matter, a transfer to oneself changes nothing, twice the amounts give twice the gains |
| The decision tree | `test/tree.test.ts` | [What the engine decides in which case](decision-tree.md), complete and calculated: [below](#the-decision-tree) |
| Purity | ESLint, `test/purity.test.ts` | No clock, no chance, no network; the same bytes every time |
| Languages | `test/languages.test.ts` | Every sentence the cases produce, in every language, without holes |
| Public names | `test/public-api.test.ts` | What other programs import does not disappear unnoticed |
| Documents | `test/docs.test.ts` | Settings, types, rules and columns in the documents are those of the code; the examples run; links lead somewhere |

The random histories are made from fixed seeds: a failure repeats, and its message names the seed. After a change of `src/mechanics/`
let the second calculation run on more of them once (`SEEDS` in `reference.test.ts`): some mix-ups take a thousand histories to happen.
When the two disagree, either may be wrong; the rules decide, not the engine.

```sh
npm test                               # everything, a few seconds
npx vitest run test/rules/gift.test.ts # one file
npm run test:watch
npm run test:coverage                  # with the lower limits CI holds
npm run check                          # what CI runs, without the playground
```

Once a week [`weekly.yml`](../.github/workflows/weekly.yml) runs them on macOS and on the newest Node, too, and asks every page of law the rules
point to whether it is still there (`npm run links`).

## What a change does

`explained.md` in every case is generated and checked in. After a change of the engine run `npm run cases`: each figure and each
sentence that is different now shows up in the diff of the pull request. A diff you cannot explain is a bug.

Rechenblock, the app, runs each version against its own larger sample histories, and against real ones that stay private, before
taking it.

## The decision tree

[decision-tree.md](decision-tree.md) and the [page](https://rechenblock.github.io/tax-engine/decision-tree/) lead from a question about
somebody's coins to what the engine decides. The questions and answers are written by hand, in `src/jurisdictions/de/tree/`; each
answer has a small history. What is decided, the working and the sources are calculated every time and stand nowhere. So the tree cannot
say anything else than the engine, but it could leave something out, or ask a question that no longer fits. Against that:

- **Nothing is missing.** The test fails when a rule, a type of transaction, a value of a setting or a case has no place in the tree. A new
  case goes to the answer it belongs to (`cases`), and shares a rule with it. If none fits, an answer is missing.
- **An answer rests on its rules.** The rules it names have to turn up in what the engine says about its history.
- **Another reading decides something else.** Where a setting decides, the default stands first, and every reading has another outcome.
- **A change is seen.** What is taxed in the end is worked out by hand for each outcome, and `npm run cases` writes every outcome into
  decision-tree.md: a line in its diff is a reason to read the question and the note above it again.

What no test sees: a new exception inside a rule that comes without a case, and a sentence that is badly put. The first is why a change of a
rule needs a case; the second needs a reader.

## Rules for tests

- The expected figure is worked out from the law, not copied from the output. A comment says how where it is not obvious.
- All data are invented ([cases.md](cases.md#from-your-own-data)).
- A bug gets its test first.
- Tests go only when what they test goes, and the pull request says why.
