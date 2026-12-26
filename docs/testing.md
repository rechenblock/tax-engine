# Tests

A wrong figure in a tax return costs somebody money or trouble, so several independent things have to agree.

| What | Where | Holds |
| --- | --- | --- |
| Cases | [`cases/`](../cases/README.md), run by `test/cases.test.ts` | Whole histories with figures worked out by hand; every rule has one, or a reason why it cannot |
| Tests of rules and parts | `test/rules/`, `src/**/*.test.ts` | One rule or one function each, limits and odd input included |
| A second calculation | `test/properties/reference.test.ts` | The same tax calculated again by code that shares nothing with the engine, on random histories: every sale, every year and every coin left agree to the cent. Ordinary trades, and what is harder: loans, margin, derivatives, forced liquidations, tokens for coins, pools, protocols, under every view of the settings. A mistake would have to be made twice. |
| A second calculation of the years | `test/properties/years.test.ts` | Limits, losses carried back and forward, the allowance, one person and two assessed together: again from the text of the law alone, for random results around the limits |
| Properties | `test/properties/invariants.test.ts` | What must be true of any history: a year is the sum of its sales, the coins left are the balance, the order of the input does not matter, a transfer to oneself changes nothing, twice the amounts give twice the gains |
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

## Rules for tests

- The expected figure is worked out from the law, not copied from the output. A comment says how where it is not obvious.
- All data are invented ([cases.md](cases.md#from-your-own-data)).
- A bug gets its test first.
- Tests go only when what they test goes, and the pull request says why.
