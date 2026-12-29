# Architecture

One function does the work: `calculate(input)` takes transactions, prices, settings and corrections and returns everything a tax
return needs, with the working. No network, no clock, no randomness, no storage, no knowledge of file formats: what is not in
the input does not exist.

```text
transactions ──► prepare ──► events in order ──► mechanics ──► lots, sales, income ──► year reports
corrections  ──┘  (corrections applied,   (transfer, trade,   ▲ euro values               ▲ limits, losses,
                   transfers matched)      loan, pool …)      │ from the price book       │ form lines
                                                              │                           │
                                       what does this mean? ──┴── the jurisdiction ───────┘
```

Every arrow adds steps to an explanation. At the end `checks/` and `impact/` say what is open and what it could change.

## Where things are

| Path in `src/` | Does |
| --- | --- |
| `model/` | The language of the project: `Transaction`, the types it can have (`TX_LABELS`), amounts as strings, `Decimal`, German calendar days |
| `types.ts` | What goes in and comes out, each field with its meaning |
| `engine.ts` | The run: the order of everything. Takes one event after the other, asks the jurisdiction what it is, lets a mechanic do it, puts the result together |
| `prepare/` | Before the run: corrections (`input.ts`), own transfers (`transfers.ts`), the order of events (`events.ts`, within one moment `moments.ts`), balances (`ledger.ts`, `balance-checks.ts`) |
| `lots/` | Queues of purchases per wallet and coin (`lot-book.ts`), what is owed (`loan-book.ts`), positions at any past moment (`positions.ts`) |
| `mechanics/` | What happens to coins, not what it means for the tax: trades, transfers, income, arrivals, departures, fees; margin, loans, receipt tokens, pools, protocols, hard forks, token sales, settled results |
| `valuation/` | Euro values with their source; tokens valued by what they give back; prices by hand |
| `jurisdictions/types.ts` | The seam to the law |
| `jurisdictions/de/` | All German law, and nothing else |
| `checks/` | Questions about the data. They change no figure. |
| `impact/` | What each question could change, and the range of results it leaves |
| `corrections.ts` | What the person changed, as facts for a document to name |
| `explain/` | Steps, the sentences for them in four languages, rendering |
| `planning/` | What if: a sale today, tax-free dates, losses to realise |
| `funds/` | Where the money in a holding came from |
| `compare/` | Why another calculation gives other figures |
| `text/` | A whole result as Markdown |
| `tree/` | The decision tree: its shape, and the outcome of an answer calculated from its example ([testing.md](testing.md#the-decision-tree)) |
| `csv/`, `cases/`, `cli/` | Around the engine: the table, the test cases, the command line. Only `cli/` may touch Node. |

What the parts do beyond that, and why: [modules.md](modules.md).

## Law and mechanics

`engine.ts` and the mechanics know how coins move between queues. They do not know Germany. Whenever a decision is law, they ask
the `Jurisdiction`:

- `treatment(tx, settings)`: what a transaction of this type is: a trade, income, a gift, not calculated …
- `assessHolding(lot, day, settings)`: is this part of a sale taxable, and since when would it not be?
- `tradeFee(…)`: which side of a swap bears the fee? `feeIsSale(…)`: are the coins it was paid in sold?
- `exchangeValues(…)`: whose market value counts for which side of a swap?
- `buildYearReports(…)`: limits, losses across years, form lines
- `taxEffect(…)`: does this difference change what is taxable at all?
- `mechanics`, `rules`: which rule a step cites, and what each rule says

ESLint refuses an import of `jurisdictions/de` in generic code. Another country is a second folder beside `de/` with the same
interface; lots, valuation, transfers and explanations stay as they are.

Inside `jurisdictions/de/`:

| File | Holds |
| --- | --- |
| `rules.ts` (and `.de`, `.ru`, `.tr`) | The catalogue of rules with their sources, and its translations |
| `thresholds.ts` | Every value and date of the law that changes with time |
| `treatment.ts`, `holding-period.ts`, `assess.ts`, `fees.ts`, `accrual.ts` | What a transaction is, what a sale of a lot is, who bears a fee, when a reward counts as received |
| `freigrenze.ts` | The one comparison of an amount with an exemption limit |
| `losses.ts`, `capital-offset.ts` | Losses of private sales and capital income across the years, for one person and for two assessed together |
| `report.ts`, `sales.ts`, `capital.ts`, `not-calculated.ts`, `residence.ts` | The report of a year |
| `joint.ts`, `joint-form.ts` | The joint return of spouses |
| `forms.ts`, `anlage-so.ts` | Form lines per year as a table, and what goes into them |
| `planning.ts`, `impact.ts`, `other-views.ts`, `other-ways.ts` | The law behind the planner, the rating of questions and the comparisons |
| `tree/` | The questions and examples of the decision tree. They decide nothing |
| `reform.ts`, `awv.ts` | The reform draft of 2027; the Bundesbank's reporting duty |

## Explanations

An explanation is part of the result, not a text made afterwards:

```ts
interface ExplanationStep {
  kind: 'fact' | 'rule' | 'calculation' | 'assumption' | 'warning' | 'advice';
  rule?: string;   // 'DE.23.HOLDING_PERIOD'
  message: { key: MessageKey; params: … };
}
```

A step holds raw values: decimal strings, ISO dates, coins. The sentence is made when it is shown, from the catalogue of a
language (`explain/messages.ts` in English, `.de`, `.ru`, `.tr`). The compiler refuses a missing sentence or a wrong parameter.

- Steps are for people. Nothing is calculated from them: what another part of the engine needs is a field of its own.
- `assumption` is what the engine chose because the data did not say it. It always comes with an issue.
- `advice` is what the person can do. A document for a tax office leaves these steps out.
- A step that applies a rule names it. The text of the rule, and whether it is disputed, comes from the catalogue. The compiler refuses
  a rule the catalogue does not have: in `jurisdictions/de/` steps are made with `step.ts`, everywhere else they cite `mechanics`.

## Numbers and days

- Amounts and euros are `Decimal` with 40 digits inside and strings outside. Nothing is rounded before it is shown or written
  into a form line. ([decision 4](decisions/0004-decimal-strings.md))
- A tax day is a calendar day in Berlin, whatever the zone of the source. Bought on day D: taxable through the same date a year
  later, tax-free from the next (§§ 187, 188 BGB).
- Ids inside a result are counted per run, so two runs give identical results, byte for byte.

## Corrections

Transactions are never changed. What a person corrects or answers goes into `UserOverrides`: a euro value, a type, a time, a
fee, a link between two transactions, the origin of a gift. The engine applies it, says so in the explanation of everything it
touches, and `correctionsOf()` lists it. A correction that cannot be right (a type that does not fit the amounts, a value below
zero) is not applied, and an issue says that.

## When data are missing

The calculation always runs. A gap gets the documented, cautious assumption, a step of the kind `assumption`, and an issue:
sold more than was bought → bought that day for 0 €; no price → 0 €; a deposit nobody sent → bought at market value. An issue
carries its `impact`: which amounts in which year an answer could move, and whether that would change the tax.

## Adding things

- **A type of transaction:** `TX_LABELS` in `model/transaction.ts` → `treatment.ts` of the country → a mechanic if none fits →
  the sentences → a case → an answer in `jurisdictions/de/tree/` → [csv-format.md](csv-format.md).
- **A rule:** `rules.ts` with its sources and the three translations → where it applies → [rules-de.md](rules-de.md) → a case → an answer in
  `jurisdictions/de/tree/`.
- **A new tax year:** compare `thresholds.ts` with the law and raise `VALUES_CHECKED_UNTIL`, then `forms.ts`, both tables with their
  sources; tests of the lines. A form without the first step fails a test.
- **A correction:** a field of `UserOverrides` → `prepare/input.ts` → `corrections.ts`, where the compiler asks for it.
- **A sentence:** all four catalogues. If you do not speak one of the languages, write it as well as you can and say so in the
  pull request.
