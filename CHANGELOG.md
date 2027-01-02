# Changelog

What changed for people who use the engine. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), with one more
section: **Figures** says which results change, for whom and by which rule. What a version number promises:
[docs/releasing.md](docs/releasing.md).

## Unreleased

## 0.26.0 – 2027-01-02

### Added

- **Foreign money of the person's own** (`UserOverrides.confirmed`, `own-money`): coins bought with cash or from a bank account abroad that is not in the data. The person says that the money was theirs, and the
  questions about missing money (`missing-history`, `negative-fiat-balance`) are gone for that payment. What the money had cost stays unknown, and the explanation names it: assumed without a currency gain,
  as before. The part that came from outside has an origin of its own (`LotOrigin`, `own-money`), and a trace of the source of funds begins there instead of ending at something missing. There is no such
  answer for coins.

### Fixed

- **Coins sold that were in no purchase at all**: the explanation no longer says that they were taken from “the 0 oldest purchases”.

### Figures

- No figure changes, with the statement or without it.

## 0.25.0 – 2027-01-01

### Added

- **The answer behind an entry or a link** (`SourceRef.answer`, and `answer` of a link in `manualTransferLinks` and `manualTradeLinks`; type `AnswerRef`): an application that asks its user can mark
  what it added because of an answer, say so, and take all of it back. The calculation does not read it.

### Fixed

- **A balance typed in as 0** (`statedBalances`) means that nothing is left. It counted as right with up to half a coin in the wallet, because the tolerance was half a unit of the last digit; it is as
  exact as an account stated as closed now.

### Figures

- No figure of a year changes. A check of a balance stated as 0 can differ now, and raises `balance-mismatch` where coins are still there by the calculation.

## 0.24.0 – 2026-12-31

### Fixed

- **A question "without effect" on the tax** (`Issue.impact`, level `none`) looks at the other sales as well. The oldest coins of a wallet are sold first, so another purchase date changes what
  later sales took. That was missed for a gift that is still there, for coins that left and came back, for coins that were missing in a wallet and for a loan paid back; they are `may-change` now where
  such a sale changes a taxable amount, and the explanation says by how much. No figure of a year changes, only the ratings and the ranges of a year.
- **Coins that came back, if they were others**: each end is then a question of its own, so what arrived may be an income and what left a sale. The rating counts both.
- **Sold with an unknown purchase, below the exemption limit**: `unknown` instead of `none`. Bought for more than they brought, the coins give a loss, and a loss counts without a limit
  (§ 23 Abs. 3 S. 7, 8 EStG).
- **Foreign money below zero** is `unknown` where the missing money was spent or exchanged later: what it had cost is not known. For euros the explanation says that a missing payment changes no
  tax and a missing sale of coins would.
- **Several questions taken together** (`combineImpacts`): one whose amount nobody knows, and two whose amounts cancel each other out, no longer vanish among the others.
- **A withdrawal whose sale at the market price would change nothing** says that this rests on that price.
- **A purchase entered by hand** no longer takes money out of an imported account: it says what the coins had cost, not that this account paid. What a sale entered by hand brought still counts. The question about money below zero
  (`negative-fiat-balance`) is raised only by what the files themselves spent. Its text no longer says that the matter changes no tax: a missing sale of coins can.
- **A coin taken on delisting that has no market price**: the rating of `possible-delisting-trade` says what linking the payment would change (`may-change`) instead of `unknown`.
- **What a question says fits what happened**: coins missing for a fee are not called sold (`issue.missingHistory` with `fee`), a type that does not fit names the side it needs
  (`issue.labelCorrectionIgnored` with `needs` and `has`), money without a rate is not said to count as 0 € (`impact.unknownRate`), an airdrop is income only if something was done for it, coins paid
  as a fee count as sold, interest on money that no German tax was withheld from belongs in Anlage KAP (§ 32d Abs. 3 EStG), and a loss that changes is named a loss, without a sign. Many
  sentences in all four languages are shorter and agree with the amount in them.

## 0.23.0 – 2026-12-31

### Fixed

- **A value entered for a transaction counts once** (`transactionValuesEur`, `value_eur`): for coins that came back from a protocol with a yield it was taken as
  that of the yield alone, and once more as that of the network fee. What it stands for is written down now ([csv-format.md](docs/csv-format.md#values)).
  The explanation names the value entered and the share that counts, and the rating of a question (`Issue.impact`, `EngineResult.ranges`) reads it the same way.
- **What is sold while other coins are on their way to the wallet** are the coins that are there. A transfer found by its hash or within two hours counted as arrived when it
  was sent. Now its coins are last in the queue until they arrive; where the wallet has no others, they are used as before, and the explanation says it.
- **A notice of a year after a joint one**: a loss that a spouse's gain had used up before the notice was carried back as well, so it counted twice. And an own gain that the spouse's
  loss of the same year took was taken to have used up an own loss. What did not go back is now found by calculating the years with it, for both spouses.
- **Anlage KAP, the line for the allowance banks already used, in a joint return**: where the spouse has no capital income to declare it takes the amounts of both, as the form's help
  asks, and says so. With a joint exemption order the banks of one can have used more than 1,000 €: the line was cut there. The joint return names line and amount as well, and the hint to the
  Günstigerprüfung says that the line then stays empty. New: `SpouseFigures.years[].capital`, which `personFigures` has filled all along.
- **Yuan, roubles, hryvnia, dirhams and 46 other currencies are money** and no longer coins: interest on them is asked about as interest on euros is and no income of § 22 Nr. 3, their
  gain stands in the lines of foreign money, and money from the bank is no deposit of unknown origin. Codes that are the ticker of a coin with a market as well stay coins (MNT, BOB, GEL …).
- **Money without a published rate**: a trade with it counts at the market price of the coin instead of 0 €, two currencies at the one that has a rate. Money that came when nobody knew its rate
  is given away without a currency gain, an assumption; until now all of it was a gain. New: `hasReferenceRate` (model).
- **Foreign money received as a gift** (`gift-in`) goes on with the giver's purchase entered for it (`UserOverrides.giftOrigins`), as coins do; it was read and left unused. Where none is entered, the
  money counts as bought for its value that day, as before, and is asked about now (`gift-received`). In the trail of funds it is a gift and no bank deposit.
  Money given away (`gift-out`) is named a gift as well, with the purchases it came from; its figures stay.
- **The planner and borrowed coins** (`planLossHarvest`, `saleAmounts`): they were left out of the queue, though a sale takes them in their turn. A loss was suggested that the sale did not make, and
  an amount called tax-free that took borrowed coins first. Now the suggested sale goes through them, and says that their result is open until they are given back; the amounts without tax end
  before them. New: `HarvestLot.status` "borrowed", `HarvestCandidate.borrowedAmount`; `SaleAmounts.availableAmount` counts them as `simulateSale` does. Reports are not affected.
- **A margin charge (`margin-fee`) with a fee beside it on the row**: only the charge was a cost of the position, and coins paid as the fee stayed in the wallet. Both count now, as they did where
  positions are settled in cash.
- **A reward claimed later than earned** (`accruedSince`) is divided at midnight of 1 January. The last millisecond of the old year counted for the new one, so of two equal halves the
  first was a hundred-millionth smaller, and an income of exactly 256 € could fall below the limit of § 22 Nr. 3 S. 2 EStG.

### Figures

- **Staking rewards that grew over a turn of the year** (Sui, NEAR, Tron): the parts of the years change by about a hundred-millionth of a coin; the whole stays the same.
- **Margin positions with a charge and a fee on one row**: 50 € and 30 € are costs of 80 €; coins paid as the fee are sold and a cost of the position. § 23 Abs. 3 S. 1 EStG. Readings of
  exchanges' files put one amount on a row; it takes a row entered by hand or an own CSV file.
- **Foreign money received as a gift with the giver's purchase entered**: 20,000 dollars bought by the giver in January 2022 for 16,000 € and changed into 20,000 € in February 2025 are tax-free, and no
  gain of 2,000 € since the gift. § 23 Abs. 1 S. 3 EStG. Without the giver's purchase no figure changes.
- **Sales, income and form lines with one of the 50 new currencies**, as above. A bitcoin bought with roubles in 2024 and no value entered: no gain of the roubles over their whole amount.
  § 23 Abs. 1 S. 1 Nr. 2, § 20 Abs. 1 Nr. 7 EStG; H 23 EStH.
- **The form line of the allowance (Kz 218) for a couple where only one files an Anlage KAP**: 800 € and 700 € are 1,500 € and no longer 800 €. The estimated tax, alone and joint, is the same.
- **Losses of spouses where a later notice of the tax office is entered**: less goes back into the year before the loss, if the spouse's gain used some of it up to the notice, and more if the
  spouse's loss took an own gain. Loss of 5,000 € in 2024, 3,000 € left at the end of 2025, the spouse's gain of 2025 is 2,000 €: nothing went back into 2023.
  § 10d Abs. 4 S. 2 EStG. Nothing changes for one person alone, or without a notice.
- **Sales between a withdrawal and its deposit**, in the receiving wallet, if it had coins of its own: bought at another time and price than those on their way, the sale has another gain,
  and may be taxable where it was not, or the other way round. An old bitcoin sent at 12:00 and there at 13:30, a young one sold there at 12:45: the young one is sold.
  § 23 EStG; BMF Rz. 61, 62. Nothing changes where nothing leaves the wallet in between.
- **Income and fees where a value was entered** for coins back from a protocol, a token or a pool given back, a loan received or repaid with interest, coins that count
  as lost, two fees on one row: the income has its share of the value, and the fee counts at its own price. 11 ETH back of 10, entered with 22,000 €: income of
  2,000 € and not 22,000 €, and no gain from a fee "sold" for 22,000 €. § 22 Nr. 3, § 23 EStG; BMF Rz. 43, 90. Without entered values nothing changes.

## 0.22.0 – 2026-12-31

### Added

- **An old price is asked about** (new issue `old-price`, `Issue.oldPrice`): an exchange repeats its last price while nobody trades. A price source that knows since when
  says it (`PriceSource.quietSince`). After a day without a trade, and without a second exchange's price to compare, the user is asked: keep it, or state
  a better one. No figure changes until then. Where a second exchange traded, `uncertain-price` names the old price as the reason.
- **Several sales at once** (`simulateSales`): each is calculated after those before it, so two that are fine alone and cross an exemption limit together
  show it. A sale can have a fee (`SaleSimulationInput.feeEur`).
- **How much can be sold without tax** (`saleAmounts`): up to the first coin whose gain counts, and up to where the year would reach its exemption limit, in the
  order a sale takes the coins; other planned sales are taken as made. Where no wallet is chosen and another one than the largest has more to sell tax-free, it is
  named (`taxFreeIn`).
- **Room for the price** (`priceMargin` of `saleAmounts` and `planLossHarvest`, `LossHarvestPlan.targetMargin`): the smallest sale at a loss that brings a year below the
  limit missed it as soon as the coins were a little dearer. With a margin it still suffices then.
- **The tax office's notice stands in its own year, too** (`LossCarryover.noticeEur`): where it names another loss than the calculation, the year says so. Until now
  only the year after did.
- **A reason for leaving a transaction out** (`UserOverrides.reasons`, `reasonKey(id, 'left-out')`): `correctionsOf` hands it on.

### Changed

- **Three types have names that say more** (`TX_LABEL_NAMES_*`): "From the bank or private / no income", "Staked, lent or locked (no token in return)", "Back from
  staking, lending or a contract". Coins lent to a friend, or received for a bicycle, had the right type under a name nobody looked for. The ids are the same.

### Fixed

- The line of the form that attributes the result spoke of "person A" to both spouses of a joint return. It says "to you".

## 0.21.0 – 2026-12-30

### Fixed

- **A withdrawal to an unknown place is rated with its fee** (`Issue.impact`, `EngineResult.ranges`): had it been a sale, the fee would lower its result. Coins worth as much
  as they had cost, with a fee of 2 €, were said to have no effect on the tax, and answering "I paid with them" lowered the taxable result by 2 €.
- **Units a wallet did not hold count in that rating, too**: had such a withdrawal been a sale, they would count as bought for 0 €. Of 0.5 BTC withdrawn from a wallet with
  0.1 BTC held for two years it said that every unit was held longer than a year.
- **Foreign money whose purchase is missing** (`missing-history`) has an unknown effect, no longer none: the rate it was bought at decides about a gain or a loss.

## 0.20.0 – 2026-12-30

### Added

- **A question can be left as calculated** (`UserOverrides.accepted`; `acceptedQuestion` makes the entry of an issue, `acceptedKey` tells two apart): nobody knows
  better, or it does not matter. No figure changes. The question stays in the result (`Issue.accepted`), its explanation says that the user left it so, and it
  is no part of `ranges` any more. When it is about something else, such as more coins missing, it is open again.
- **"Two different transactions" is an answer** to `possible-cross-wallet-trade` and `possible-delisting-trade` (`UserOverrides.confirmed`, for both of the two).
  Until now such a question went only by linking them as a trade.

### Fixed

- **The profit of a margin position is no loan** (`traceFunds`, new origin `margin`): once the borrowed coins are bought back, the loan is paid from what their sale
  brought, and the rest is the profit. Of 1,000 € paid in and 400 € gained this way, the trace called the 400 € and more of the money borrowed.

## 0.19.0 – 2026-12-30

### Added

- **How far the source of funds is known** (`FundsTrace.known`, `FundsOriginTotal.known`): `origin` (a bank deposit, a reward, a loan), `arrival` (coins from an
  address that is not in the data, a gift: the data end where they arrived) or `nothing` (missing history). A trace counted as told in full although 1 BTC
  had come from an unknown address.
- **"To a wallet of my own" is an answer** to `unmatched-withdrawal` (`UserOverrides.confirmed`): no figure changes, the withdrawal is asked about no more and
  its record says who said so. Until now such a question went only with the other wallet's data.

### Fixed

- **`none` means that no answer changes the tax** (`IssueImpact.level`). Four questions said so and were wrong:
  - several small ones of a year, each below an exemption limit alone: three withdrawals of 400 € gain each are 1,200 € taxable together. They are `may-change`
    now where they matter at an end of the year's range (`IssueEffect.together`);
  - a currency exchange while foreign money is not counted: what counting it would change is calculated and stands with the question, once for all of them
    (`IssueEffect.shared`); `collectPriceRequests` asks for the prices this needs;
  - a deposit that is probably a purchase paid elsewhere: as a reward it would be income;
  - coins that left without having arrived (`missing-history`) and were not sold, or below the limit: likewise.
- **Origins without a price have an unknown value** (`traceFunds`): `FundsOriginTotal.unpriced` marks them, the shares and `changeEur` are `null`. Rewards nobody had a
  price for counted as 0 €, and the 5,000 € they were sold for as gained on the way. Gifts and airdrops without a price likewise.

## 0.18.0 – 2026-12-30

### Added

- **Coins bought or sold for money are held against the market** where the caller gives the market prices (`EngineInput.marketPrices`; the trades to look up:
  `moneyTrades`): 1 BTC for 400 € from a file, at a market price of 40,000 €, is asked about as `unusual-trade-price`. No figure changes, and without
  these prices nothing does.
- **The planner knows the losses of other years**: `ThresholdHeadroom.taxableEur`, `lossesUsedEur` and `lossesLeftEur` say what of a gain that reached the
  exemption limit is taxed once they are set off, and what is left of the loss carry-forward, for the year as it stands and for `simulateSale` before and after
  the sale (`SimulatedYear` is the same type now). A gain of 2,000 € with 5,000 € carried forward: 0 € taxed, 3,000 € left. The steps say so too; they called the
  whole gain taxable and stopped there. The year's own calculation was right and stays.
- `simulateSale` on the day of the last transaction: the sale comes right after it, whatever time was asked for. A sale at noon was refused with "choose a day on or
  after" that very day when the last transaction was in the evening.
- `LossHarvestPlan.taxableAfterEur`: what is still taxed after all suggested sales. `behindGains`: coins with a loss that no sale realises alone, because older
  purchases with a larger gain are sold first; the explanation said that no coin was worth less than it cost.
- `againstLimit(amount, limit)`: what of an amount counts under an exemption limit (`privateSalesLimit`, `otherIncomeLimit`): nothing below it, all of it from
  the limit on. The same comparison the calculation makes, for amounts that are not in the data, such as those of a return made without the engine.

### Fixed

- Coins held for one day are held for "1 day" and "1 Tag" in the explanations, no longer for "1 days" and "1 Tage".

## 0.17.0 – 2026-12-30

### Figures

- **Other private sales the user entered stand in Anlage SO** (`TaxYearInput.otherPrivateSalesEur`): in the result of "Andere Wirtschaftsgüter" (2023, 2024: line 53;
  2025: line 57; 2026: line 56) and in the attribution (line 54; 58), which is the sum of both sections by the form's own words. +450 € of crypto and
  +700 € of gold in 2025: line 58 was 450 and is 1,150, the amount the calculation taxes. A year with nothing but such sales had no lines and has these.
  The same in a joint return, a column for each. The taxable amounts do not change. The entry is taken as no land, which has a section of its own; a step says so.
- **A simulated sale takes coins out of staking, lending or another protocol first** (`simulateSale`): it sold them as coins nobody had bought, with a cost of 0 € and
  as held for no time. 4 ETH of 2025 for 6,000 €, 3 of them staked, sold in December 2026 for 8,000 €: tax-free 2,000 €, no longer 6,000 € taxable. The calculation of real
  transactions was right and stays.
- **A suggested loss is one the sale makes** (`planLossHarvest`): coins in a protocol are sold by their wallet together with what is free there, the oldest first. They
  were a queue of their own, so a suggested loss could be a gain.

### Added

- `JointSales.carriedBackInEur` and `carriedBackOutEur`: the loss that went between this year and the one before or after, own and of the spouse; until now only
  the steps said it.
- `SaleSimulation.broughtBack`: the coins that have to come back from a protocol before the sale, by the place they are in. The wallets in `legs` are those that sell.

## 0.16.0 – 2026-12-30

### Figures

- **A loss the tax office's notice still names is no longer carried back as well** (`DE.23.LOSS_CARRYOVER`, `taxInputs.lossCarryForward`). What is left at the
  end of a year is its loss less what went back (§ 10d Abs. 4 S. 2 EStG), so the two exclude each other. +2,000 € in 2024, −300 € in 2025, +2,000 € in 2026
  and a notice that names 300 € at the end of 2025: 2024 is 2,000 € and no longer 1,700 €; 2026 stays 1,700 €. The same for the notice of a later year.
- **A loss the spouse's gain used up is no longer carried back as well** (`DE.JOINT.SALES`), once the calculation knows the spouse (`EngineInput.spouse`, new).
  +1,500 € in 2024, −700 € in 2025, assessed together from 2025 on with a spouse who has +1,650 €: 2024 stays at 1,500 € and is no longer 800 € (§ 10d Abs. 1 S. 1
  EStG: only what the year itself did not offset). In the joint years, `privateSales.losses` of the one are then those of the joint return. Without a spouse
  nothing changes, and `assessJointly` gives the figures it gave.

### Changed

- **`taxInputs.lossCarryForward` holds the notice of every year**, by year: `{ 2023: '1200', 2025: '300' }` instead of `{ year: 2023, amountEur: '1200' }`. There is
  one notice for the end of each year, and entering the next one took the earlier one away, whose year then changed. The earlier shape is refused with
  a message. The same field of `PersonFigures`.

### Added

- `EngineInput.spouse` (`SpouseInput`): the other person of a joint return, with what `personFigures` gives for them. `LossCarryover.spouseLossesEur` and
  `usedBySpouseEur` say what the losses of the one took off the gain of the other.

## 0.15.0 – 2026-12-30

### Figures

- **The estimated tax on capital income** (`estimatedTaxEur`, `DE.20.FLAT_TAX`, also of spouses together) is one cent lower in some years: of the solidarity
  surcharge fractions of a cent are left out (§ 4 S. 3 SolzG). 500 € taxable are 125 € and 6.87 € of 6.875 €, together 131.87 €, not 131.88 €. No line of
  the return changes.

### Fixed

- **A transaction replaced with an entry that does not count either** (`UserOverrides.replacements`, issue `replacement-missing`) is asked about also where
  the entry is there but left out (`ignoredTransactionIds`), where it is the transaction itself, and where two entries replace each other. Neither
  counted, and nothing said so: a sale could be missing without a word. An entry replaced with a better one is no gap, as before.
- **The giver's cost of a gift** (`UserOverrides.giftOrigins`) has to be an amount. `Infinity` passed, and the gain of the year became `-Infinity`, also in
  the lines of the return; now such a gift counts with 0 €, and the question for the giver's purchase stays.
- **The lines of the return as text** (`formLinesToEnter`: `describeResult`, the command line, the playground) include a line whose amount is 0 € and whose
  entry is not: a fee of 0.001 € is entered as 1 €, and a gain of 0 € can be 100 € − 101 € = −1 € in whole euros. Without that line the entries did not
  add up. The lines themselves (`TaxYearReport.formLines`) are the same.
- **The figure of the tax office's notice** (`taxInputs.lossCarryForward`) is named in the first year with data after it. Where the year after the notice had no
  sales, the losses were calculated with it, but no explanation said where the amount comes from. No figure changes.

### Changed

- **A price table refuses a time without a zone** (`createPriceTable`): `2024-03-01T12:00:00` is another moment on every computer, so the same table gave a price on
  one and none on the other. It has to be a day (`2024-03-01`) or a moment with `Z` or an offset (`+01:00`). What is neither, such as `1.3.2024`, was never
  found and is refused, too. A price list as CSV or JSON takes an offset now as well.
- **Corrections in a JSON file** (`--input`) are checked value by value, as [csv-format.md](docs/csv-format.md) says: an amount that is none (`"4.500,00"`), an unknown
  type, a day no calendar has or a missing field is an error with its place. Such a correction was not applied, and a value that is none
  even took the place of the one in the table. In a program, `calculate` leaves out what cannot be used, as before.
- **A loss entered as other capital income** (`otherCapitalIncomeEur`) says what it is taken for: one that counts against all capital income. A loss on shares counts
  only against gains on shares (§ 20 Abs. 6 S. 4 EStG), which nothing said at that place. No figure changes.

### Added

- **The decision tree**: from what happened to somebody's coins to what the engine decides, 78 outcomes, each calculated from a small invented history, with
  its working and its sources. As a [page](https://rechenblock.github.io/tax-engine/decision-tree/) in English and German, whose examples open in the
  playground, as [a document](docs/decision-tree.md), and as data for programs: `@rechenblock/tax-engine/tree`.
- `inputProblems` (`@rechenblock/tax-engine/csv`): what is wrong with such a file, each with its place.

## 0.14.0 – 2026-12-29

### Figures

- **A sale paid for in a later year** (`DE.23.YEAR`) counts in the year of the payment, no longer in the year the coins left: the gain or loss with
  its cost and fees, against the exemption limit of that year (§ 11 Abs. 1 S. 1 EStG; BFH X R 6/91, IX R 57/08, IX R 18/16). It concerns two rows linked
  as one trade (`manualTradeLinks`) with New Year between them, for example a coin taken on delisting in December and paid for in February. The
  gain itself is the same, and the holding period still ends on the day the coins left. Paid before the coins left, nothing changes.

### Changed

- **What linking the two halves of a delisting would change** (`Issue.impact` of `possible-delisting-trade`) names both years where the payment came in a
  later one: the gain leaves the year of the sale and comes in the year of the payment.
- **A question about such a sale** belongs to the year the sale counts in (`TaxYearReport.issueIds`, `YearRange.unrated`).

### Added

- `Disposal.receivedOn`: the day the proceeds were received, where that puts the sale into a later year than its `date`; `taxYear` is the year of that day.
- `issueYears`: the year a question belongs to, for programs that list questions by year.

## 0.13.0 – 2026-12-29

### Figures

- **Transfers that fit equally well** (`matchTransfers`): where two withdrawals and two deposits of one moment and one amount can be paired in two
  ways, the ids decide, now in one order on every computer. The order followed the language of the system ("ä" before "z" in German, after it in
  Swedish), so the same data could move other coins, and with them another cost, on another computer. Every list the engine sorts by a name or an id
  has this order: capital letters before small ones.
- **The fee of a purchase paid once and delivered later** (`DE.23.TOKEN_SALE`, `tokenSales`) is part of the price of every delivery, also of one recorded
  at the moment of the payment or before it. There it was missing: 1,000 € and a fee of 50 € for coins that came at the same moment cost 1,000 €,
  not 1,050 €.
- **A transfer linked by hand** (`manualTransferLinks`) joins a row that only gives and one that only receives. With a row that is a whole trade the
  link is not applied and not listed as a correction, like a trade linked by hand since 0.12.0: a sale linked with a purchase elsewhere was no sale
  any more, its proceeds gone. The same for the payment of `tokenSales`: a trade that brought coins of its own is no payment for others.

### Fixed

- **What linking the two halves of a delisting would change** (`Issue.impact` of `possible-delisting-trade`) is what it changes: the payment is valued on
  the day the coins were taken, as the linked trade values it, not on the day it came. Where the two values happened to be equal, the question said that
  linking changes nothing. No figure of a year changes.
- **Two prices for one moment** in a price table (`createPriceTable`, a price list as JSON), written in two ways (`…T12:00Z`, `…T12:00:00.000Z`), are refused;
  the last one counted. A price list as CSV refuses them since 0.12.0.
- **Figures of the year** (`taxInputs`): costs, the allowance used elsewhere and the loss of the tax office's notice below 0 € are refused, and so is a year
  that is none (`" 2025"`, `"25"`). A loss of −600 € entered with its sign raised the taxable income, and what stood under such a year was not counted.
- **A disguised case** (`disguise`) hides the figures of the year (`taxInputs`) that a JSON file gives as numbers (`1500`), too. Only those written as text
  (`"1500"`) were multiplied by the factor; the others stood in the case as they are, which the playground puts into the link to GitHub.
- **The result as text** (`describeResult`, `explained.md` of a case, the command line, the playground) names every line of Anlage KAP, also the allowance
  banks used with 0 €, which the form asks for, and says what was assumed for a line: that no bank used any of the allowance, or that the costs of
  all services stand in one line. These notes were in the result but not in the text.
- **The hint on reporting a trade to the Bundesbank** (`reportable-trade`) goes by the value the user gave the trade (`transactionValuesEur`) and by the
  exchange they chose for a price (`priceChoices`), as the calculation does. It took the market price of the price book.
- **A corrected time** (`UserOverrides.timestamps`) counts everywhere, not only in the calculation: in a trace of money (`traceFunds`: day, market value
  and what lies before a planned payout; `FundsInput.overrides` takes `timestamps`), for the last transaction a simulated sale has to come after
  (`simulateSale`), and for the transactions of a year in a comparison (`compareOwnFigures`, `coinsLeftAt`). There the recorded time was taken.
- **Transactions called `constructor` or `__proto__`**: without any correction such a row was reported as having one that does not fit
  (`label-correction-ignored`), and the euro value of a row called `__proto__` in a table was lost.
- **A trace of a deposit that several withdrawals make up** (`traceFunds`, linked by hand) follows all of them. Only the first was followed: of 3 ETH
  out of 1 and 2, the trace showed 1. The outflow is the last of them, its wallet and its day.
- **Totals of a year** (`totalNetEur`, `otherIncome.netEur`) end at the fifteenth decimal place, as those of a joint return do: 999.9999999999999999 €
  entered by hand was below the limit of 1,000 € alone and at it for two.

### Changed

- `AssetTaxFreeSchedule.fullyTaxFreeFrom` and `SaleSimulation.fullyTaxFreeFrom` are described as what they are: the day for the units that become
  tax-free at all, those in `capitalAmount` aside (the draft of the 2027 reform). The dates are the same as before.

### Added

- `formLinesToEnter` and `formNotes`: the lines of a year somebody has to fill in, and what to know about them.
- **Joint return** (`JointYear.notCalculated`): what the calculation of one spouse leaves out (`TaxYearReport.notCalculated`), and losses above
  1 million €, are named in the joint year, too, with whose it is, and in the explanation of the amount. The joint figures looked final where those of
  the person said that they are not. `PersonFigures` carry it (`PersonYear.notCalculated`); figures stored earlier have none.
- **The question `replacement-missing`**: a transaction was replaced with an entry of the user's (`UserOverrides.replacements`), and that entry is not in the
  data. Neither of the two counts, as before; nothing said so.
- **The question `possible-money-transfer`** (`DE.FOREIGN_CURRENCY`): foreign money left one wallet, and 90–100 % of it arrived in another within 7 days.
  What arrived counts as acquired that day at that day's rate, as before, and nothing said that a link (`manualTransferLinks`) keeps its day and its cost.
  `Issue.links` holds the pair, `Issue.impact` what the link would change; a rejected link (`rejectedTransferLinks`) answers it, too.

## 0.12.1 – 2026-12-29

No figure changes.

### Changed

- **Names of the types** (`TX_LABEL_NAMES_EN`, `_DE`, `_RU`, `_TR`; the ids stay) say what happened, in words that need no explanation, and
  promise nothing about the tax that is not so. "Fiat deposit / non-taxable" is "Money from the bank / no income", "Fiat withdrawal / non-taxable"
  is "Money to the bank / no sale"; "Deposit (from elsewhere)" and "Withdrawal (to elsewhere)" name another wallet; "Receipt / wrapped token,
  collateral" is "Token in place of coins (WETH, aETH)"; "Into staking / DeFi (no token)" and "Back from staking / DeFi" speak of staking or a
  contract; "Lending interest" is "Interest received"; "Business income (invoice)" is "Business income", which a miner's is, too; "Not supported" is
  "Something else (not calculated)"; in Russian "Utility token redeemed" has a new name, too. A program that reads types by their names, not
  their ids, has to know the new ones. The names of the kinds of income stay.

## 0.12.0 – 2026-12-29

### Figures

- **Joint return, what banks used of the saver's allowance** (`DE.JOINT.CAPITAL`, § 20 Abs. 9 Satz 2, 3 EStG): `personFigures` passed on at most one
  person's half, and nothing at all for a year in which a spouse had entered nothing else. The joint return then deducted too much. Banks used
  1,500 € for one, the other has 3,000 €: 2,500 € are taxable, not 2,000 €. For spouses only; the figures of one person stay.
- **Two rows linked by hand as one trade** (`manualTradeLinks`): a row that is a whole trade already is not joined with another. The link of a
  sale and a purchase took the proceeds of the one and the price of the other out of the calculation: the sale became a swap, a gain of 20,000 €
  a loss. The link is not applied and not listed as a correction; rows that only give and only receive are joined as before.
- **A fee in foreign money on a movement of euros** (`trackForeignFiat`, on by default): a withdrawal of 10 € with a fee of 10 USD took the
  dollars from the balance but not from the purchases, so dollars that were gone could be sold once more, at a cost of their own.
- **Anlage SO 2026, line 49** (only with `airdropSaleTaxable: false`): sale prices of airdropped coins sold within a year no longer stand there; the
  form asks for what was held for more than a year. The tax does not change. `Lot.taxFreeFrom` of such coins, and with it `taxFreeSchedule`, is the
  day they came: their sale is not taxable by this setting, so there is no year to wait for.
- **Coins that came at one moment** (`DE.23.FIFO_PER_WALLET`; a file that gives only the day) are used up in the order of the rows. A reward went before
  a purchase of the same moment, wherever it stood. 1 BTC bought for 100 €, then 1 BTC of staking worth 1,100 €, 1 BTC sold for 2,100 € the next
  day: a gain of 2,000 €, not 1,000 €. The other bitcoin keeps the cost of the other row, so over all sales the sum is the same.
- **A value entered for a reward that grew over the turn of a year** (`DE.22.3.ACCRUAL`, Rz. 48a; `transactionValuesEur` of a transaction with
  `accruedSince`) no longer moves all of it into the year of the claim: what was earned by 31 December counts as received then, and the parts
  share the value entered. 1 ETH earned from the end of 30 December to the end of 1 January, entered with 1,100 €: 500 € for the old year and
  600 € for the new one (prices 1,000 € and 1,200 €), not 1,100 € for the new one.
- **A side of 0 in foreign money with a fee in that money** (coins sold for 0 USD, fee 0.01 USD; a position closed at 0): the result was "NaN", and with
  it that of the whole year. The fee counts at the market's rate and is paid from the money held before.
- **Fees and sides that were lost without a word:** the second fee of a row of the type "fee" that has one beside it; the fee of a receipt token or
  a share of a pool given for the same coin; coins of a "token migration" with euros on the other side (now a purchase or a sale, like a receipt
  token bought with euros). They left or entered the balance, not the purchases. A receipt token or a migration with the same coin in two different
  amounts is asked about (`same-coin-trade`).
- **Draft of the 2027 reform** (only with `cryptoReform2027: 'draft'`): a reward earned over the turn of the year 2026/27 is split at 31 December, and
  the part that counts as received in 2026 stays income from services (§ 22 Nr. 3 EStG). All of it was capital income before.

### Fixed

- **A damaged table no longer loses rows silently** (`readTransactions`, `readPrices`, the command line, the playground): a quote that is never
  closed or has text after it, a column that is there twice, a cell beyond the last column are problems with their line. So are a price for a
  day no calendar has and two different prices for one time.
- **What is no price, no day or no amount is not calculated with.** A price below zero or one that is no number counts as missing and is listed
  (`missing-price`). `calculate` throws an error that names the place when `residentSince` is no day of the calendar or a figure in `taxInputs` is
  no number: `2025-1-1` was compared as text and put a whole year before the move to Germany. A purchase of the giver on a day no calendar
  has is not applied.
- **The command line reads `--input` and prices in JSON strictly**: a name it does not know (`setings`), a value a setting cannot have and
  a price that is none are errors with their place in the file. A setting with a typing mistake was ignored before.
- **A transaction whose type does not fit its sides** ("loan received" with only something given) is left out and named (`unsupported-transaction`)
  instead of stopping the whole calculation. One with a side too many (a reward that also gives coins) was calculated without that side and
  said nothing; it is asked about now, too. The table and the user's own types were checked before.
- `--json` with `--year` or `--short` is refused: the options were ignored, and the file held every year.
- **`describeResult` for one year** names the open points of earlier years its figures rest on, too: coins received in 2024 without a price and sold
  in 2025 were a gain of the whole sale price, and the text about 2025 said nothing of it. Pay in coins and what was before the move to
  Germany have a section of their own; a year with nothing else was a heading only.
- **The table keeps a trade at 0 €** (coins sold for nothing): `writeTransactions` wrote a row that `readTransactions` refused.
- **Form lines as text and in the playground** come with their warnings, said once: a form that is not out yet, a short sale still open. The
  playground shows the lines of Anlage KAP also when gains and losses come to 0 €.
- Playground: the built page carries the licences of what it is built with; the factor that hides the amounts of a case is never 1.

### Changed

- For whoever writes a jurisdiction of their own: `Jurisdiction` has two more members, `feeIsSale` (are coins paid as a fee sold?) and
  `exchangeValues` (whose market value counts for which side of a swap?). Both decisions stood in the general part before.
- For whoever reads the code: `engine.ts` keeps the order of the calculation, and every kind of transaction has a file in `mechanics/`; the
  values of the law that change with time are in one table, `jurisdictions/de/thresholds.ts`; a rule id the catalogue does not have
  no longer compiles.
- Faster where very many rows carry one moment, and for a coin sold many thousand times on one platform in a year (Anlage SO from 2026): both took
  four times as long for twice the rows.

## 0.11.1 – 2026-12-28

No figure changes.

### Changed

- `DE.23.FIFO_PER_WALLET` is marked as disputed and names the case that will decide it: **BFH IX R 17/26**, whether the one-year period is
  counted per wallet or over all wallets. The court below, FG Niedersachsen 25.09.2026, 10 K 165/23, confirmed the view of the BMF, per wallet.
  The default stays `per-wallet`; the other view is the setting `costBasisScope: 'universal'`, as before.

### Fixed

- `DE.22.3.LENDING` names the right case: the appeal against FG Köln 3 K 194/23 (interest for lent bitcoin) is **BFH VIII R 22/25**. The number
  used until now, VIII R 23/25, comes from the court's press release and belongs to another case, about working-time accounts, decided on
  20.10.2026. This matters for objections: a procedure rests by law only because of a case that is pending (§ 363 Abs. 2 Satz 2 AO).

## 0.11.0 – 2026-12-28

No figure changes.

### Added

- `ConfirmedAssumption`: an answer for questions that had none but a setting or another type, "it is right as it is". The question is settled
  for these transactions, a new one is asked about again, and the explanation names it as the user's statement.
  - The view that counts stays: `forced-liquidation` (an unknown amount is still asked for), `loan-view`, `pool-view`, `prediction-market`.
  - `hard-fork-simplified`: the coins stay acquired for 0 €.
  - Not part of the calculation and looked after elsewhere: `money-interest`, `foreign-currency`, `reportable-trade`.

## 0.10.0 – 2026-12-28

### Figures

- **Totals are exact.** A part of an amount that has no end as a decimal number (a sixth of 200 €, a sale price divided over six purchases)
  left a trace in the 37th place of the year's totals. It is far below a cent, but it decided two things:
  - A year whose gain is exactly at an exemption limit (1,000 €, 600 € until 2023, 256 €) could count as below it and be tax-free. § 23 Abs. 3
    Satz 5 and § 22 Nr. 3 Satz 2 EStG free only what is *below* the limit. Case
    [sold-in-six-parts-at-the-limit](cases/sold-in-six-parts-at-the-limit/explained.md).
  - A line of Anlage SO or KAP whose amount is a whole number of euros could be one euro off, and with it the gain: 1,999 instead of 2,000 €
    of sale prices, 201 instead of 200 € of costs. This met anybody who sold in one go what was bought in several purchases, or a purchase
    in several parts. Two cases here had it: `pool-returns-another-mix` and `pool-returns-more-of-both`.

  Parts of an amount now add up to the amount, and every limit, line and text uses the same total.
- The table of transactions (`/csv`, command line, playground): a time **without** an offset lost its milliseconds, so two purchases within one
  second were used up in the order of the rows instead of that of their times. With `Z` or an offset they were kept. Now they always are.

### Added

- `TaxYearReport.notCalculated`: rules that change the taxable amount of a year and are left out, named in the year they matter for, with a
  code. So far the first was said only in the year of the loss, the last only in the rule:
  - `services-loss`: costs above the income from services in another year (§ 22 Nr. 3 Satz 4 EStG), with the amount they could take off here;
  - `loss-cap`: losses of more than 1 million € (§ 10d Abs. 1, 2 EStG);
  - `share-losses`: a loss on a token the user calls a security and that may be a share itself (§ 20 Abs. 6 Satz 4 EStG).
- `berlinMoments(date, time)`: the moments a German clock showed a time: two in the hour that comes twice, none in the one left out.
- `berlinTimestamp` reads milliseconds.

### Changed

- The table of transactions: a time without an offset in the hour that is left out when summer time begins is an error of its row. It was
  read as an hour later.

## 0.9.0 – 2026-12-27

### Figures

- Capital income: a new input for the part of the saver's allowance (Sparer-Pauschbetrag) that banks already used for income outside the
  tax return. Whoever enters it gets only the rest deducted, so the taxable amount and the estimated flat tax rise. Without it nothing
  changes, but the engine now says that it assumes 0. § 20 Abs. 9, § 44a EStG; case
  [allowance-used-by-a-bank](cases/allowance-used-by-a-bank/explained.md).

### Added

- `TaxYearInput.allowanceUsedElsewhereEur`, `CapitalIncomeYear.allowanceUsedElsewhereEur`, `PersonYear.capital.allowanceUsedElsewhereEur`
  (joint return: what is left of both halves).
- Anlage KAP: the line "In Anspruch genommener Sparer-Pauschbetrag" (17, from 2026 on 14; Kz 218) is one of `formLines`, the first. The
  form asks for it also when it is 0.
- `ConfirmedAssumption` `lost-coins`: "they are lost" settles the question and changes no figure.

### Changed

- Comparing with another calculation: that all wallets are one queue there is no longer followed by the advice to choose the same here.
- Rules: what stands in brackets behind a ruling or a letter is German in every language, as the references themselves.

## 0.8.0 – 2026-12-27

### Figures

No amount of tax changes, the lines of 2026 do:

- Anlage SO 2026 has its own lines instead of those of 2025: an entry per coin and platform (lines 46 to 48), beside it the sale prices
  after the holding period (line 49), crypto income and its costs in lines 14 and 15, other services in 16, 18 and 19, foreign money in
  53 to 56. The form has no line for the result of the crypto sales and none that attributes it. Of two spouses each has a column in
  every line. `docs/rules-de.md`, "Anlage SO 2026".
- Anlage KAP 2026: lines 14, 16 and 18 instead of 17, 19 and 22.
- Years after 2026 take the lines of 2026, marked as provisional.

### Added

- `FormLine.about` and `JointFormLine.about`: coin and wallet of the entry a line belongs to. **Several lines of a year can have the same
  number now**, and a 0 in such an entry is to be entered.
- `AnlageSoLayout` is a union: `crypto: 'summary'` until 2025, `crypto: 'per-coin'` from 2026. Fields one form lacks
  (`salesGain`, `salesAllocation`, `servicesResult` …) can be read only after asking for the kind. New: `basedOn`.
- `PersonYear.sales.perCoin`: what a joint return needs from 2026 on. Figures of a spouse stored by an earlier version have no such amounts:
  their crypto sales stand as one sum, and a warning asks to take them over again.

## 0.7.0 – 2026-12-27

### Figures

- A transfer in which much less arrived than had left (`transfer-loss`: more than 1 % of the coins and more than 10 €): the coins that did
  not arrive are not sold until the user says that they were the fee. So far they counted as the fee, that is as sold at the market, and
  made a gain or loss before anybody had answered. The answer that it was the fee brings the earlier figures (`DE.TRANSFER`,
  `DE.NETWORK_FEE`, BMF 06.03.2025, Rz. 54, 90).
- A deposit in another own wallet more than two hours and up to 48 hours after the withdrawal, with at least 99 % of the coins, is the same
  coins if no other movement fits: they keep their purchase dates and costs. So far it counted as a purchase at the market of that day,
  which made sales after the holding period taxable, or deducted losses nobody had. The transfer names the hours as an assumption; a
  rejected pair brings the earlier figures (`DE.TRANSFER`, Rz. 32, 54).

### Added

- `TransferMatch.late`: linked by itself although more than `transferMatchWindowMs` apart. `LATE_MATCH_WINDOW_MS`, `SAME_AMOUNT`.
- `confirmed` takes `transfer-rest`: what did not arrive is somewhere else or lost, no fee.
- The questions `loan-view` and `pool-view`: loans in coins and liquidity pools are disputed, and where the other view (the settings
  `cryptoLoans` and `liquidityPools`) changes what is taxable in a year by 100 € or more, one question says by how much. No figure
  changes. A second calculation finds it out, so a history with loans or pools takes longer, and `collectPriceRequests` also lists the
  prices the other view needs (`DE.LOAN`, `DE.LIQUIDITY_POOL`).

### Fixed

- Of a withdrawal of which only a part arrived, the question about the rest names the value of the rest, not of the whole.

## 0.6.0 – 2026-12-27

### Figures

- Records with the same time (many files give only the minute) are calculated in an order in which the coins are there. Coins bought and
  moved to another wallet in the same minute, or a sale the file lists before the purchase of that minute, counted as sold without a
  purchase, at a cost of 0 €: a gain nobody had. Now the one that lacks coins comes after the one that brings them. Whoever has no
  `missing-history` at such a moment sees no change (`DE.MISSING_HISTORY`, BMF 06.03.2025, Rz. 55, 92).
- A swap of coins from a file or a wallet whose two sides are worth very different amounts at the market (`unusual-trade-price`): until it
  is answered, the coin with the more reliable price, a stablecoin, BTC or ETH, gives the value of both sides. So far both prices
  counted, and the price of another coin with the same ticker made a gain or a loss nobody had. Where neither coin is more reliable, both
  prices stay. The answer that both prices are right brings the earlier figures (`DE.VALUATION`, BMF 06.03.2025, Rz. 58 sentence 3,
  Rz. 91).
- Coins that left a wallet and came back to it within a week, about the same amount: they keep their purchase dates and costs, and the new
  question `came-back` asks whether they are the same. So far the arrival counted as a purchase at the market of that day, which made
  sales after the holding period taxable. Whoever has no such pair sees no change (`DE.TRANSFER`, BMF 06.03.2025, Rz. 32, 54).
- Withdrawal and deposit linked by hand whose records lie apart in time: the coins leave with the one and arrive with the other. So far they
  arrived at the moment they left, and coins sold in between could be coins that were still on their way (`DE.TRANSFER`, Rz. 62).
- A link by hand where less than `transferMinReceivedRatio` arrived: the rest is still outside and asked about (`unmatched-withdrawal`).
  So far all of it counted as a network fee, that is as sold (`DE.TRANSFER`, Rz. 54).
- A link by hand where more arrived than left: what is on top counts as acquired at the market on arrival (`unmatched-deposit`). So far
  it was coins without a purchase, at a cost of 0 € (`DE.UNKNOWN_DEPOSIT`, Rz. 89, 90).
- A sale of a hundred-millionth of a coin more than the wallet held, or of coins worth less than a cent: a difference of rounding, no
  `missing-history`. It belongs to the last coins sold, at no cost, so a sale after the holding period stays tax-free as a whole; until
  now less than a cent of it was taxable and an error asked for a purchase. The gain is the same (`DE.MISSING_HISTORY`, Rz. 90, 92).

### Added

- `Issue.sides.counted`: the side of such a swap whose value the calculation takes for both.
- `Issue.links`: withdrawals and deposits without a counterpart that fit together (back months later, in another wallet, in several parts,
  a part or more), ready for `UserOverrides.manualTransferLinks`; `Issue.impact` says what linking them changes.
- `manualTransferLinks` may name one withdrawal with several deposits, or several withdrawals with one deposit.
- `findTransferCandidates` also offers what came back to the same wallet, what came within a year, and parts; `TransferCandidate.fit` says
  how a candidate fits, `besides` that the movement has room for one more part. `LATE_WINDOW_MS`.
- `TransferMatch.cameBack`, `TransferMatch.restOutside`; the answer `came-back` in `UserOverrides.confirmed`.

### Fixed

- A deposit of money recorded in the same moment as the purchase it paid for, but listed after it, no longer raises
  `negative-fiat-balance`.

## 0.5.0 – 2026-12-27

### Figures

- Part of a pool's tokens moved to another own wallet, put into a farm, taken back in parts or sold: the tokens now take the same part of each
  coin that went into the pool. So far they took the coin booked first, and at the way out the pool seemed to have exchanged one coin
  for the other: a gain or loss that never was. Selling part of the tokens counts the cost and the holding period of every coin in
  proportion, too. Whoever leaves with all tokens at once sees no change (`DE.LIQUIDITY_POOL`).
- A pool's token kept in a vault that gives a token of its own is still a share of the pool when it comes back: what the pool earned or
  exchanged meanwhile was missing from the result (`DE.LIQUIDITY_POOL`, `DE.RECEIPT_TOKEN`).
- A pool's token put into a second pool is a coin of that pool, not a way out of the first (`DE.LIQUIDITY_POOL`).
- The year of a move to Germany (`residentSince`): sales of tokenised shares before that day stand under capital income in
  `TaxYearReport.beforeResidence`, not under private sales, and sales the settings leave untaxed in neither (`DE.RESIDENCE`).
- The range a year can move in (`EngineResult.ranges`, `Issue.impact`) no longer counts sales and income from before that day,
  nor a short sale of that time still open: its result belongs to the year of the sale (`DE.RESIDENCE`, `DE.23.SHORT_SALE`).

### Added

- A sentence at the sale of a pool's tokens that says which purchases they take (`disposal.poolShare`).
- `Lot.pooledAt` and `HarvestLot.pooledAt`: which lots of a pool's token leave together. The planner for losses sells them so.

### Fixed

- Coins put into a pool, a farm or a vault and taken out in parts again and again doubled the lots each time, until the calculation stood still.

## 0.4.0 – 2026-12-26

No figure changes.

### Added

- A question at swaps of coins from files and wallets whose two sides are worth very different amounts at the market (at least 3 times,
  the larger side at least 10 €), so far asked only for trades entered by hand: one of the two prices is probably that of another coin
  with the same ticker. The issue is the same, `unusual-trade-price`, with a message of its own (`issue.unusualSwapPrices`) and the assumption the
  calculation rests on (`DE.VALUATION`, BMF 06.03.2025, Rz. 58, 59). A program that takes this issue for a mistake in
  typing should look at the message.
- `Issue.sides` of that issue: what the coins given and the coins received were worth.
- The answer that both sides are right, `confirmed` with `unusual-trade-price`: the question goes, the figures stay. A program that lists
  every `ConfirmedAssumption` adds it there.

## 0.3.0 – 2026-12-26

### Figures

- A short sale closed before the move to Germany (`residentSince`) no longer counts as taxable in its own figures (`taxableGainEur`) and
  explanation. It was in no total of a year before either (`DE.RESIDENCE`).

### Added

- A type `redeemed`: a utility token given back for the product or service it was issued for. No sale, so neither a gain nor a loss;
  spending a token as money stays a `payment` (`DE.UTILITY_TOKEN`, BMF 06.03.2025, Rz. 79, 80). A program that lists every type
  (`TxLabel`) or every kind of `NeutralEvent` adds it there.
- Spouses assessed together who both had losses, of which a part is left: the explanation says that the tax office's notices decide
  how the rest is divided between the two (`DE.JOINT.SALES`).

## 0.2.0 – 2026-12-26

### Figures

- Interest paid in tokens for coins (aETH and the like) that is given back alone, after the deposit it was earned on had left, was income a
  second time when it became coins again. It is income once, on the day it came; that day and its value then continue in the coins
  (`DE.RECEIPT_TOKEN`).
- A token that was bought, not received for a deposit (wstETH from an exchange), then unwrapped and wrapped again at another rate: part of its
  cost was taken for coins lost on the way, or part of the tokens for income. Its cost and date stay whole now. The same for a
  pool left without its entry in the data and joined again (`DE.RECEIPT_TOKEN`, `DE.LIQUIDITY_POOL`).
- Tokens without a market price are valued by the coins they gave back also where no deposit is in the data; so far they had no value.

## 0.1.1 – 2026-12-25

- On npm: `npm install @rechenblock/tax-engine`. From this version on the workflow of this repository publishes, with a signed
  statement of where the package comes from; the release on GitHub carries the same file and the statement.
- No figure changes.

## 0.1.0 – 2026-12-25

The first public version: the calculation of [Rechenblock](https://rechenblock.de), taken out of the app into a package of its own.

- Private sales, other income and capital income for the tax years from 2017, with the lines of Anlage SO and Anlage KAP. What is
  covered: [docs/scope.md](docs/scope.md).
- Explanations of every figure in English, German, Russian and Turkish; rules with their legal basis.
- A plain table for transactions and prices (`@rechenblock/tax-engine/csv`), a command line (`tax-engine`), results as Markdown
  (`describeResult`).
- Cases: histories with figures worked out by hand, and a runner for them (`@rechenblock/tax-engine/cases`).
- A [playground](https://rechenblock.github.io/tax-engine/).
