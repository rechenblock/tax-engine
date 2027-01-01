# The parts in detail

What the parts do beyond their first sentence, and why they are as they are. [architecture.md](architecture.md) is the map.

## Before the run: `prepare/`

**`input.ts`** makes `PreparedInput`: the transactions as the calculation sees them, without what the person left out or called spam,
with corrected fees, types and times, without commissions a validator kept back from rewards (`withheld-fees.ts`) and without
amounts none can have (`amounts.ts`). It remembers what it changed and puts it before every result made of such a transaction
(`explain`). What can be applied at all is decided in `corrections.ts` (`usableOverrides`, `isPossible…`).

**`transfers.ts`** finds transfers between a person's own wallets:

- The same blockchain transaction hash first, whatever the clocks say; then time window and received ratio, nearest first, never two
  different hashes. Links by hand win, rejected pairs are skipped. Last, coins
  that left a wallet and came back to it within `CANDIDATE_WINDOW_MS` (`cameBack`), if no other wallet fits. Deposits are kept by coin and time, so the work grows with
  the number of transfers; with its square only among those of one coin and one amount within `transferMatchWindowMs` of each other, where each fits each.
- What arrived may be less than what left (a network fee, down to `transferMinReceivedRatio`), or more by less than
  `ROUNDING_EXCESS` (0.00000001: exchanges show eight decimals, a blockchain up to eighteen). The engine moves what left and lets the
  excess join the last lot that arrived (`LotBook.grow`, no cost), so that lots and balances agree at both ends.
- One transaction with one end on one side and several on the other (a withdrawal paying two own wallets) is linked as a whole when
  the several together fit the one (`splitByHash`): a pair per end; the largest also carries the network fee. Links by hand that share
  one end are such a set too (`linkedByHand`), whatever their amounts: the last in time carries what is missing or on top.
- A pair whose coins are away for a while (`isAway`: linked by hand, or back in the same wallet) is two events, a departure and an arrival;
  between them the coins are in no wallet.
- Every other pair is one event, at the time of the withdrawal, and its lots know when they arrive (`LotHistory.since`). Until then they are last in the
  queue of the receiving wallet (`LotBook.consume`): what leaves it meanwhile are its own coins. Only for what it lacks do they count as arrived
  (`transfer.stillUnderway`), because two records' clocks differ more often than a purchase is missing.
- Coins that arrive in a wallet shortly after it sold them are named in the issue (`issue.arrivedLater`), because two records' clocks
  may differ. What was recorded at different times is never put into another order by itself.
- `findAmbiguousTransfers`: when another deposit of almost the same amount in a third wallet fits an automatic link just as well, the
  engine asks instead of guessing.
- Pairs are listed by the time of the withdrawal, ties by id: the order of the input decides nothing.

**`transfer-candidates.ts`** says what may belong together although nothing links it: `suggestTransferLinks` puts the movements without
a counterpart into sets that fit (`Issue.links`), each movement in one, the closest kind of fit first (`TransferFit`); `findTransferCandidates`
lists the counterparts of one movement for linking by hand; `suggestMoneyTransfers` pairs foreign money that left one wallet and arrived in
another. None of them changes the calculation.

**`events.ts`** builds the ordered events (a transaction, a transfer, a trade linked from two rows) and suggests what may belong
together: money leaving one wallet while coins arrive in another, and the two halves of a delisting (`Transaction.delisting`).

**`moments.ts`** hands the events to the engine. Data name a moment but no order within it. At equal times what brings coins goes
first, then transfers, trades and what only takes coins; an event that lacks coins another one of that moment brings waits for it
(bought and withdrawn in one minute, two swaps listed the wrong way round). Nothing moves while the coins suffice, nor when no record
of that moment brings them. Its explanation says so (`order.sameMoment`), and the balances of such a moment are listed in the
same order.

**`ledger.ts`** keeps running balances per wallet and coin; **`balance-checks.ts`** compares them with balances somebody stated
(`UserOverrides.statedBalances`) or a file states (`EngineInput.fileBalances`). The tolerance is half a unit of the last digit
given; a stated 0 means that nothing is left, to the satoshi. A difference becomes a `balance-mismatch` with the moment it begins (`since`).

## Queues: `lots/`

**`lot-book.ts`**: first in, first out per (wallet, coin), or per coin with a pooled cost basis. Consume, move, add; no tax
knowledge. It records the life of every lot (`EngineResult.lotHistory`: arrival, the pieces that left, `movedFrom` and `movedTo` of a
transfer), so an application can show the way of a coin. The tokens of a liquidity pool leave by deposit: a part of them takes the
same part of each purchase in it (`consumeShares`).

**`loan-book.ts`**: what is owed per (wallet, coin): borrowed coins, short sales waiting for the purchase that covers them.

**`positions.ts`**: `lotPositionsAt(lotHistory, timestamps)` gives amounts and cost at any past moment, replayed from the lot history
with the lot book's own split of costs. It ends exactly at the open lots.

## What happens to coins: `mechanics/`

Every type of transaction has one of these, chosen in `engine.ts` (`single`) by what the jurisdiction says it is (`treatment.ts`):

| File | Handles |
| --- | --- |
| `trades.ts` | One thing given for another, from one row or two linked ones, in this order: what both sides are worth (`worthOf`), the fees and who bears them (`feesOf`), the sale (`give`), the purchase (`receive`). A forced liquidation is a trade with `forced`: the platform's price for both sides, pledged coins first |
| `transfers.ts` | Coins between own wallets, with what does not arrive (a fee, or coins still somewhere) and what arrives on top |
| `income.ts` | Rewards and other income, also split at the turn of a year (`accrued.ts`); interest on money |
| `acquisitions.ts` | Coins that arrive without a trade and are no income: airdrops, gifts, pay, hard forks, deposits of unknown origin |
| `departures.ts` | Coins that leave with nothing in return on the row: payments, collateral taken, lost coins, gifts, withdrawals to an unknown place |
| `migrations.ts` | A token replaced by its successor |
| `margin.ts`, `loans.ts` | Margin trades, short sales, loans and their repayment |
| `receipts.ts`, `pool-exchange.ts` | Receipt and wrapped tokens, liquidity pools |
| `protocols.ts` | Coins locked in a protocol. The place is a wallet of its own, `"<wallet> · DeFi: <protocol>"`; a return is looked for under its own name, then without one, then in the other places of that wallet. |
| `token-sales.ts` | Coins paid for now and delivered later: the payment is a swap, each delivery its share of the price |
| `forks.ts` | Hard forks: the cost of the holdings is divided at the moment of the fork (`LotBook.moveCost`); the credited rows take their part later |
| `settled-result.ts` | Positions known only by their result: futures, prediction markets, bets |

They share these:

| File | Does |
| --- | --- |
| `run.ts` | What a part may use of the running calculation, in roles (`Law`, `Questions`, `Values`, `Coins`, `Results`). Each part names those it needs: a check can ask, but records no result |
| `disposals.ts`, `disposal-result.ts` | Every sale: the lots that leave, what each part cost, its gain, whether it is taxable |
| `outflows.ts`, `shortfall.ts` | Which lots leave a wallet, its protocols included; what is said and asked when they are too few |
| `fees.ts` | A fee paid beside something else: its coins are sold or leave neutrally; the fee of coins received is part of their cost |
| `values.ts`, `swap-prices.ts` | What an amount is worth, the word of the user first; a missing or doubtful price is asked about |

## Values: `valuation/`

Euro values with their source, in this order: a value by hand, the euro side of the trade, the price book. `token-prices.ts` values
tokens no exchange trades as the coins they give back, at rates taken from the deposits and withdrawals in the data
(`EngineResult.tokenRates`). `price-requests.ts` says which prices a calculation needs, by a dry run.

## Shares in token form: `securities.ts`

`isSecurityToken(asset, settings)` is the person's answer per coin (`EngineSettings.securityTokens`), or else the list of tokens known by
name (`knownTokenisedSecurity`). It is a fact about the coin and no law; the jurisdiction says what it means. A known one without an
answer raises the issue `security-token` once.

## Questions: `checks/`

None of them changes a figure.

- `rows.ts`: transactions that cannot be right as they stand: an amount none can have, a type that does not fit, a price by hand far
  from the market
- `market.ts`: trades for money far from the market, where the caller gives market prices (`EngineInput.marketPrices`)
- `links.ts`: two that may belong together
- `balances.ts`: a stated balance that differs, money below zero
- `questions.ts`: results that rest on a view, or on a fact only the person knows: lost coins, liquidations, prediction markets, a
  possible business, security tokens; and trades to be reported beside the tax
- `accepted.ts`: questions the user leaves as the calculation answers them (`UserOverrides.accepted`). No figure changes; the question stays
  in the result (`Issue.accepted`), with the user's statement in its explanation, and is no part of the year's range any more. It is told
  by its transactions, its coin and the amount: with more coins missing it is asked again
- `other-views.ts`: disputed treatments whose other view moves every later sale (loans, pools). The jurisdiction names them
  (`otherViews`), `calculate` runs a second time with the other setting, and what differs is the effect of the question. Calculations
  made only to be compared use `calculateOnce`, which leaves these questions out

Each is a function of the running calculation; `execute` in `engine.ts` calls them. What comes up while a transaction is
calculated (a missing price, a shortfall, a swap whose sides are far apart) is raised by its mechanic.

## What a question could change: `impact/`

**`issue-impact.ts`** rates every issue by what it can do to the tax: the euro amount behind it, one effect per year and pot, and a level.
`changes-tax`: an assumption moves a taxable amount. `may-change`: the real facts would. `unknown`: no price, or not calculated.
`none`: nothing moves, whatever the answer. Because that is a promise, a change that is too small alone but moves a taxable amount at an
end of its year's range, with the other open questions answered otherwise too, is `may-change` (`IssueEffect.together`). A question whose
other answer is a setting (`foreign-currency`) is rated by a second calculation, and its change counts once for all questions of the kind
(`shared`). Whether an amount moves what is taxable is asked from the jurisdiction (`taxEffect`), which knows the limits. A rating only
names the parts of the result its answer changes (`PartChange`); the effects are their sums and are never written down a second time.

**`replay.ts`** answers what the coins asked about do to other sales. The oldest coins of a wallet are sold first, so another purchase
date gives them another place in the queue. `Replay` runs the lots of one coin through its wallets a second time with the other answer
and names the sales that change. It knows order, sales and moves, no law: which units count is asked from the jurisdiction. It is used
where the coins asked about show no effect themselves. `test/properties/replay.test.ts` compares it with the whole calculation.

**`result-range.ts`** brings the open issues of a year together: the lowest and the highest result other answers could give, and what
each question adds to either end. It is made of the same parts. Each end takes the answers that move the result that way, the
weightiest first, and a part two questions share counts once, so both ends are results that answers really give. Issues without an
amount are listed beside it (`unrated`).

## Where the money came from: `funds/`

No tax law. `traceFunds(input, target)` follows one outflow back to where its money entered the data.

- `pieces.ts` sees the holdings as pieces. Coins are the engine's own lots, so the trace uses the same queues as the tax; euros and
  other money get a queue per account, built from the ledger; shortfalls become missing pieces. Coins received free of charge are
  valued on the day they came in: their tax cost of 0 € means nothing to a bank.
- `trace.ts` walks segments of pieces. A moved lot leads to its parent; a piece a trade brought in leads to the same share of everything
  the trade gave, fees included; everything else is an origin: bank deposit, reward, airdrop, gift, from outside, derivative, missing.
- A margin position: what the sale of borrowed coins brought is a loan until they are bought back. The purchase is paid from that money, and
  what is left of it is the profit of the position (origin `margin`), no loan any more.

## Planning: `planning/`

What if, without any effect on the calculation:

- `simulateSale` adds a sale for euros, calculates again and returns the difference: the lots used, the taxable and the tax-free part, the
  year against its limit, what of it is taxed after losses of other years and what is left of those, other years changed by losses. It rejects
  selling more than is held, or before the day of the last transaction. A fee (`feeEur`) lowers the gain. `simulateSales` does it for several
  sales, each after those before it, with their years without any of them and with all.
- `saleAmounts` answers "how much of it?" for a sale whose amount is open: up to the first unit whose gain counts, and up to where the
  year's gain would reach its limit (`gainRoom`). It walks the open lots in the order `simulateSale` takes them (`queues.ts`), so nothing is
  calculated again. Sales planned besides it are taken as made; `priceMargin` keeps the year below the limit at a higher price, too.
- Borrowed coins stand in the queues of the planner as they do in the lot book: a sale takes them in their turn. Their result is open until they are
  given back (`HarvestLot.status` "borrowed"), so `saleAmounts` ends before them, and a loss behind them is reached only by selling them, which is said.
- `taxFreeSchedule`: when the coins still held become tax-free. `thresholdHeadroom`: how much gain a year can still take.
- `planLossHarvest` walks each queue, oldest first, and finds the cheapest sales whose loss reaches the jurisdiction's `lossTarget`.
  A loss behind an older purchase with a larger gain cannot be realised alone; it is named in `behindGains`. The smallest sale misses its
  target once the price has risen a little: with `priceMargin` it still suffices then (`targetMargin`; without it where the losses are not enough).

## Why another calculation says something else: `compare/`

A table says 2,900 €, the engine 2,300 €: which of the two does what? The format of such a table and its author's method are
unknown, so nothing of it is read. One enters figures (`OwnFigures`: the year, a coin, a month, a sale), and the engine looks for the
difference in the method.

- **Ways** (`ways.ts`): what people do differently, each as a change of the engine's *input* (other types, a setting, `EngineInput.lotOrder`,
  transactions left out) or of how the result is read (tax-free gains counted, rewards added). So "what would it give then?" is
  answered by the same engine, and every step from one figure to the other is exact. `lotOrder` (`lifo`, `average`) exists only for
  this: it is no setting, and no result of it may be shown as somebody's tax.
- **Search** (`search.ts`): every way alone, then the best together, at most three. A set is rated by how near it comes to all figures
  (halvings of the distance, so that one mistyped figure does not decide) plus a price per reason. Two calculations with other price
  sources never meet to the cent: a figure counts as met within 1 % of what rests on market prices in it.
- **What it may say.** One figure is met by several ways easily. On random histories with a known difference the reason found first was
  the right one in 86 % (one figure, same prices), 95 % (figures per coin) and 96 % (per sale); with prices up to 0.5 % off in 52, 69
  and 72 %. In most other cases nothing was found, a wrong reason in 6 % or less (two differences at once and one figure: up to 20 %).
  Hence `alternatives` stand beside the best, a rest stays visible, and one figure alone must be explained to 90 %.
- What the law says about a way is `Jurisdiction.explainWay` (`de/other-ways.ts`). Average cost is not called wrong there
  ([rules-de.md](rules-de.md)).

`coinsLeftAt` compares the coins left at the end of a year and names a transaction, a wallet or the fees of exactly the difference.

## Corrections: `corrections.ts`

`correctionsOf(transactions, overrides)` lists each stored correction as a fact: its kind, the transactions it is about, what was said and
why. A document or a screen only puts it into words. The list holds the corrections that count: about transactions that are there; none
that says what the file says anyway, that the engine does not apply, or that was made for a transaction another one replaces. `FACTS` is
typed over `keyof Required<UserOverrides>`, so a new kind does not compile until it says something about it.

- *Types* are applied first (transfer matching depends on them), and only when they fit the sides of the transaction (`compatibleLabels`).
- *A fee* is applied before transfers are matched and prices are asked, so the disposal of the fee, the balance and the amounts of the
  transfer follow.
- *A replacement* leaves the original out (`leftOutIds`: ignored and replaced; ask that, never `ignoredTransactionIds` alone).
- *A trade link* joins an outgoing and an incoming transaction into one trade, dated when the coins given left: from then on the coins
  received were owed. Both sides are valued on that day.
- *Impossible values* (no number, below zero, a year beyond 2999) are not applied.
