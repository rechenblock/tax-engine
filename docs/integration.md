# Using the engine in an application

```sh
npm install --save-exact @rechenblock/tax-engine
```

ES modules only, Node 22 or later, any current browser, Deno, Bun, workers. One dependency (`decimal.js`). Types included, and the
TypeScript source with them.

| Import | For |
| --- | --- |
| `@rechenblock/tax-engine` | `calculate` and everything around it |
| `@rechenblock/tax-engine/model` | `Transaction`, the types, `Decimal`, German calendar days |
| `@rechenblock/tax-engine/csv` | the [table](csv-format.md): reading, writing, disguising |
| `@rechenblock/tax-engine/cases` | running [cases](cases.md), for tests of your own |
| `@rechenblock/tax-engine/tree` | the [decision tree](decision-tree.md) as data, English and German, and `outcomeOf` to calculate an outcome; not part of the main entry, so that only a page that shows it loads it |

The shortest program is [examples/minimal.ts](../examples/minimal.ts). A complete small application is the
[playground](../playground/README.md); every step below can be found in it.

## 1. Transactions

Make `Transaction` objects from whatever you have:

```ts
import type { Transaction } from '@rechenblock/tax-engine/model';

const buy: Transaction = {
  id: 'kraken-7781',              // unique, and the same whenever the same row is read again: corrections refer to it
  timestamp: Date.UTC(2024, 0, 10, 11),
  wallet: 'Exchange',             // the queue of purchases is kept per wallet
  label: 'trade',                 // decides which rule applies: TX_LABELS lists all
  incoming: { asset: 'ETH', amount: '1' },
  outgoing: { asset: 'EUR', amount: '2200' },
  fee: { asset: 'EUR', amount: '2' },
  source: { importer: 'my-program', fileName: 'trades.csv', line: 12, rawLabel: 'Buy' },
};
```

Amounts are strings and never negative. Balance change = incoming − outgoing − fee. A label asks for certain sides
(`compatibleLabels(tx)` lists those that fit); a transaction without them is left out and listed (`unsupported-transaction`). The label deserves the most care: a deposit that
was a reward is another tax.

## 2. Prices

The engine tells what it needs and never fetches anything ([examples/prices.ts](../examples/prices.ts)):

```ts
const requests = collectPriceRequests(input)              // [{ asset: 'ETH', timestamp: 1709290800000 }, …]
  .filter((r) => isPriceable(r.asset));
const prices = createPriceBook(await lookUpAll(requests)); // yours
const result = calculate({ ...input, prices });
```

- `isPriceable` (from `@rechenblock/tax-engine/model`) says no to what no source knows and nobody should be asked about: a token that carries a
  sentence or an address as its name. What it leaves out stays without a price and is listed (`missing-price`).
- A price is euros for one coin, with its source (`provider`, `pair`, `method`, `at`). The explanation prints it, so fill it honestly.
- Use one source and one time of day throughout; the ministry's letter (Rz. 91) asks for it.
- Prices by day are enough: `createPriceTable({ ETH: { '2024-03-01': '3100' } })`. A moment needs its zone (`2024-03-01T12:00:00Z`); a time that is none is thrown.
- A second source's price in `check` lets the engine ask when the two are far apart.
- Instead of the dry run you can give a `PriceBook` that remembers what it could not answer, fetch that, and calculate again.

## 3. The result

```ts
for (const year of result.years) {
  year.year;                                      // 2024
  year.privateSales.totalNetEur;                  // § 23, before the exemption limit
  year.privateSales.losses.taxableEur;            // … taxable after limit and losses
  year.otherIncome.freigrenze.taxableEur;         // § 22 Nr. 3
  year.capitalIncome.taxableEur;                  // § 20
  year.formLines;                                 // Anlage SO: form, line, label, value
}
result.disposals;   // every sale: proceeds, cost, fees, gain, and its lots
result.incomes;     // every reward
result.issues;      // what is open
result.ranges;      // how far a year could move because of it
```

Everything has an `explanation`. To show it:

```ts
renderMessage(step.message, undefined, 'de');     // one step as a sentence
deRuleText(step.rule, 'de');                      // the rule it cites: title, summary, sources, disputed or not
describeResult(result, { language: 'de' });       // everything as Markdown
```

Results are plain JSON: they can go through a worker, a database or a language model.

## 4. Questions

**Show the issues.** A result with open issues rests on assumptions, and your users cannot know which unless you tell them.

```ts
for (const issue of result.issues) {
  issue.code;                                     // 'missing-history', 'unmatched-deposit', 'airdrop-question' …
  issue.impact.level;                             // 'changes-tax' | 'may-change' | 'unknown' | 'none'
  issue.txIds;
  issue.explanation;                              // what is assumed, and as 'advice' what can be done
  issue.links;                                    // coins that may have come back: ready for `manualTransferLinks`
}
```

An answer goes into `overrides` and the calculation runs again:

```ts
const overrides: UserOverrides = {
  labels: { 'tx-9': 'staking' },                  // that deposit was a reward
  manualTransferLinks: [{ withdrawalId: 'tx-4', depositId: 'tx-5' }],
  transactionValuesEur: { 'tx-11': '1250' },
  airdropAnswers: { 'tx-12': 'nothing' },
};
```

`correctionsOf(transactions, overrides)` lists what was changed by hand; a report for a tax office should name it (Rz. 90).

## 5. Beyond the year

| Function | Answers |
| --- | --- |
| `simulateSale`, `simulateSales` | What would selling this today mean for the year? And several sales together? |
| `saleAmounts` | How much of it can be sold without tax: before the first coin whose gain counts, and below the exemption limit? |
| `taxFreeSchedule` | From when is which purchase tax-free? |
| `planLossHarvest` | Which losses could still be realised? |
| `lotPositionsAt` | What was held on a day, at which cost? |
| `traceFunds` | Which money did this holding come from? |
| `compareOwnFigures` | Why does another calculation say something else? |
| `assessJointly` | Two spouses in one return. Give each one's calculation the other as `spouse` (`personFigures` of the other's result): otherwise a loss the one's gain used up is carried back a second time |

## Good to know

- **Speed.** Fifty thousand transactions take about a second on a computer, longer on a phone; with loans in coins or
  liquidity pools two or three times that, because the other view of them is calculated too. From a few thousand on, use a worker.
- **Do not recalculate a figure.** If you need a sum the result does not have, use `Decimal` on its strings, and tell us: perhaps it
  belongs into the result.
- **Versions.** Pin one exactly. A minor version can change figures; the changelog says so under "Figures"
  ([releasing.md](releasing.md)). Keep the version (`ENGINE_VERSION`) next to every result you store.
- **Say what it is.** The engine is no tax advice, and an application built on it is not either. In Germany advising individuals on
  their taxes is reserved to certain professions (StBerG); calculating and explaining is not advice, recommending what somebody
  should do may be.
- **The licence** asks you to keep the licence text and the [NOTICE](../NOTICE). A visible "calculated with the Rechenblock Tax
  Engine" is not required and always welcome.
