# The German rules

What the engine applies, on what legal basis, and where it lives in the code. For private individuals who hold crypto as
private assets (Privatvermögen), tax years 2017 onward. State of law: 23 December 2026.

The main source of the administration is the **letter of the Federal Ministry of Finance (BMF) of 6 March 2025, "Einzelfragen
zur ertragsteuerrechtlichen Behandlung bestimmter Kryptowerte"**, which replaces the letter of 10 May 2022. "Rz." below is a
margin number of that letter; "BMF-KAP" is the letter "Einzelfragen zur Abgeltungsteuer" of 14 May 2025 (BStBl I 2025
S. 1330).

Every rule has an id. The same id stands in
[`src/jurisdictions/de/rules.ts`](../src/jurisdictions/de/rules.ts) (title, plain-language summary and links, in four
languages) and in every step of an explanation that applies it. `npx @rechenblock/tax-engine rules DE.LOST` prints one;
[cases/README.md](../cases/README.md) lists the worked examples of each. A change of a rule changes the code, the tests, a
case and this page together, and needs a legal basis: [CONTRIBUTING.md](../CONTRIBUTING.md#changing-what-is-calculated).

> This page describes what the software does. It is not tax advice.

---

## Rule reference

| Id | Rule | Basis | Implementation |
|---|---|---|---|
| `DE.23.DISPOSAL` | Selling crypto for fiat, swapping, paying with it = private sale | § 23 Abs. 1 S. 1 Nr. 2 EStG; Rz. 53–54 | `trade` with crypto out, `payment` |
| `DE.23.SWAP` | Swap = sale of coin given + purchase of coin received. Proceeds = market value of coin received (fallback: coin given); cost of new coin = market value of coin given (fallback: coin received). New holding period. The same coin on both sides is no swap (Rz. 54: transfer to third parties, exchange "in andere Kryptowerte"): lots stay, less coming back = fee, more = deposit of unknown origin, asked about (`same-coin-trade`). | Rz. 54, 55, 58, 59 | `mechanics/trades.ts`: `worthOf`, `sameCoin` |
| `DE.23.FIFO_PER_WALLET` ⚠ | First in, first out, separately per wallet/exchange account and asset — for the holding period and (as the BMF's simplification) for the cost; the average method is not offered (see "Average cost" below). Per wallet is the BMF's view; FG Niedersachsen 25.09.2026 (10 K 165/23) agreed for bitcoin sold on a platform while older ones lay on a hardware wallet; **revision pending, BFH IX R 17/26** (one queue over all wallets?). Coins that came at one moment (a file that gives only the day, two records of one second) leave in the order of the rows in the data: neither the law nor the letter says more, and the source lists them as they happened. The other view is the setting `universal`; whoever files per wallet can object naming the case (rest of the procedure under § 363 Abs. 2 S. 2 AO) | § 23 Abs. 1 S. 1 Nr. 2 S. 3 EStG; Rz. 61–62; FG Niedersachsen 10 K 165/23 | `LotBook` keyed by (wallet, asset); setting `costBasisScope` |
| `DE.23.HOLDING_PERIOD` | Taxable if held ≤ 1 year; acquisition day not counted; period ends on the same calendar date one year later (end of month if that date does not exist). No 10-year extension for staking/lending: Rz. 63 says so for currency and payment tokens; for utility tokens the letter is silent, one year is an assumption there. | § 23 Abs. 1 S. 1 Nr. 2 EStG; § 108 AO, §§ 187 Abs. 1, 188 Abs. 2/3 BGB; Rz. 55, 63 | `holding-period.ts`: bought 2024-03-15 → taxable through 2025-03-15, tax-free from 2025-03-16; bought 2024-02-29 → tax-free from 2025-03-01. Dates are **calendar days in Europe/Berlin**. |
| `DE.23.GAIN` | Gain = sale price − acquisition cost − selling costs | § 23 Abs. 3 S. 1 EStG; Rz. 57–60 | per matched lot |
| `DE.23.YEAR` | A sale counts in the year its proceeds are received, the gain or loss as a whole: cost and fees go with the proceeds, and that year's limit applies. The holding period ends on the day of the sale. It matters where coins and payment are two rows linked as one trade, with New Year between them; see "A sale paid for in a later year" | § 11 Abs. 1 S. 1, § 23 Abs. 3 S. 1 EStG; BFH 17.07.1991, X R 6/91; BFH 11.11.2009, IX R 57/08; BFH 06.12.2016, IX R 18/16 | `year-of-receipt.ts`; `Disposal.receivedOn`, `taxYear` |
| `DE.23.FEES` | Purchase fees, also the network fee for receiving a reward or an airdrop → acquisition cost; selling fees → Werbungskosten, split pro rata between taxable and tax-free lots | Rz. 57, 59, 103 | see "Fees" below |
| `DE.23.SWAP_FEES` ⚠ | Fee of a coin-to-coin swap = selling cost of the coin given (default) or acquisition cost of the coin received (setting) | Rz. 59 sentence 2 (default), sentence 1 (setting), 57, 103 | `fees.ts`; setting `swapFees`; see "Fees" below |
| `DE.NETWORK_FEE` ⚠ | Paying a fee with coins = disposal of those coins at market value (default) or neutral outflow (setting) | Rz. 54, 60 analogous; not addressed explicitly | setting `cryptoFeeTreatment` |
| `DE.23.FREIGRENZE` | Net private-sale gain of the year **< 1,000 €** (from 2024; **< 600 €** up to 2023) → fully tax-free; otherwise fully taxable. Per person; includes non-crypto § 23 items. | § 23 Abs. 3 S. 5 EStG; Rz. 53 | `thresholds.ts`, `freigrenze.ts`, `report.ts`; tested on crypto + other private sales entered by the user (`TaxInputs.years[y].otherPrivateSalesEur`). Planner (`planning.ts`): headroom = limit − net so far, further gains must stay *strictly below* it (`gainRoom`: one cent less; `saleAmounts`: how many coins that are); above the limit the net result must drop by *more* than the excess; loss carry-forwards create no headroom (tested after the limit) |
| `DE.23.LOSSES` | § 23 losses only offset § 23 gains; first within the same year (crypto, gold, real estate, other assets together) | § 23 Abs. 3 S. 7 EStG | `report.ts` (crypto net + other) |
| `DE.23.LOSS_CARRYOVER` | Unused loss → carried back to the **immediately preceding** year only (§ 23 Abs. 3 S. 8 — not the two years of § 10d Abs. 1 S. 2) and offset against that year's *taxable* gain; rest carried forward without time limit. **Freigrenze before losses** (BFH 11.01.2005, IX R 27/04): a gain below the limit is tax-free and uses up no losses; a gain at/above the limit stays taxable after the offset even if the rest is below the limit. Carry-back can be waived: losses from 2022 on only completely ("insgesamt", § 10d Abs. 1 S. 6), up to 2021 "ganz oder teilweise" with the amount named (Abs. 1 S. 5, 6 a. F.; § 52 Abs. 18b) — said as advice, calculated only as all or nothing. The tax office's figures (Verlustfeststellungsbescheide, § 10d Abs. 4, one for the end of every year) each replace the computed one. What is left at the end of a year is its loss less what was deducted under Abs. 1, plus what was left before (Abs. 4 S. 2): so a loss the notice of this or a later year still names did not go back, and only the rest of it may. What used up losses between the two years counts first, the gains of a spouse assessed together as well as the own ones (`DE.JOINT.SALES`). Of several losses the last one before the notice is taken to be the one it still names. A notice that names more than there ever was leaves all of them, and the difference is said. § 10d caps above 1 M € not applied (named in the year: `notCalculated`, `loss-cap`). | § 23 Abs. 3 S. 8 EStG; § 10d Abs. 1 S. 6 (up to 2021: S. 5, 6 a. F.), Abs. 2, Abs. 4 EStG; BFH IX R 27/04 | `losses.ts` (`whatStays`); inputs `waiveLossCarryBack`, `lossCarryForward` (by year); years without data = no private sales |
| `DE.23.LOSS_REALISATION` ⚠ | Selling coins held ≤ 1 year at a loss realises a loss that offsets the year's § 23 gains and can bring the year below the Freigrenze (then the whole gain is tax-free). No wash-sale rule: buying back at once does not cancel the loss; BFH saw no abuse in selling shares at a loss and buying back the same day at a different price — no ruling for crypto (hence disputed). Bought-back coins start a new holding period. | § 23 Abs. 3 S. 7 EStG; § 42 AO; BFH 25.08.2009, IX R 60/07 | Planner (`planning/harvest.ts`, `planning.ts`): per FIFO queue the sale up to the largest loss that counts; smallest sale to get below the limit (loss *strictly more* than the excess) |
| `DE.22.3.INCOME` | Staking, lending, mining and masternodes without a business (`DE.MINING`), bounties = other income at market value on receipt, also when paid out in money; a commission the platform keeps back from it does not count | § 22 Nr. 3, § 2 Abs. 2 S. 1 Nr. 2 EStG; Rz. 45, 47, 48, 48a, 65 | `income()`; `prepare/withheld-fees.ts` |
| `DE.MINING` | Mining, a validator of one's own and a masternode are a service to the network, no private asset management; repeated and fit for a profit = a business (§ 15), whatever the amount. Without it: other income (§ 22 Nr. 3). Counted as private, said on every reward and every sale of its coins, asked per year (`business-question`) | Rz. 34–39, 45, 48, 50; § 15 Abs. 2 EStG | `flagBusiness()`, `mechanics.businessOf` |
| `DE.22.3.ACCRUAL` | When a staking reward is received: when it can be disposed of; during the year the claim (credit to the wallet) may be used, a reward not claimed by the end of the year counts on 31 December at the latest (Rz. 48a; Rz. 13: claimed, or credited without action). Rewards credited without action (platforms, Cardano, Tezos) are received when credited — as the data shows them. A reward the data shows only when taken out (`Transaction.accruedSince`: Sui — the start of the stake's activation epoch; NEAR — the deposits to a validator's pool; Tron — the votes since the claim before) is split at each 31 December (at midnight, Berlin; the part counts at the last moment of the day) between its start and the claim: each part a share of the time and, where the data shows the stake at each time (`accruedOn`: NEAR, Tron), of stake × time (assumption: it grew in that proportion), received and valued at its cut-off, its own lot; a year in which nothing was staked gets no part; a value entered by the user is what the whole reward was worth, not when it was received: the parts share it by their market values, or by the number of coins where one of them has none. No setting: the year-end cut is not a choice, and the strict alternative (each epoch's reward when it accrues) needs data per epoch. What a stake still at work has earned is not in the data | Rz. 13, 48a | `jurisdictions/de/accrual.ts`, `mechanics/income.ts` `accrued` |
| `DE.22.3.LENDING` ⚠ | Interest for lending coins = other income like staking (default, BMF). FG Köln 10.09.2025 (3 K 194/23) agreed for bitcoin lending (no claim to money, so not § 20 Abs. 1 Nr. 7 at 25 %); **revision pending, BFH VIII R 22/25** (so the court's own [text of the judgment](https://nrwe.justiz.nrw.de/fgs/koeln/j2025/3_K_194_23_Urteil_20250910.html); its press release and many articles say VIII R 23/25, which is another case, about working-time accounts, decided on 20.10.2026). No setting: filing as § 20 would depart from the administration; the way is an objection naming the case (rest of the procedure under § 363 Abs. 2 S. 2 AO). | § 22 Nr. 3 EStG; Rz. 65; FG Köln 3 K 194/23 | income of category `interest` (`mechanics.incomeOf`) |
| `DE.22.3.FREIGRENZE` | Other income of the year **< 256 €** → fully tax-free. Tested on what is left after costs, together with other income of this kind; both are entered per year (`TaxInputs.years[y].servicesCostsEur`, `otherServicesIncomeEur`). Costs above the income: nothing taxable, no offset against other income; the carry-over within § 22 Nr. 3 is not calculated, but the year before and the later years it would reduce name it with its amount (`notCalculated`, `services-loss`) | § 22 Nr. 3 S. 2–4, § 2 Abs. 2 S. 1 Nr. 2, § 9 EStG; Rz. 45, 47 | `report.ts` |
| `DE.22.3.ACQUISITION` | Coins received as income count as acquired on receipt at that value; new holding period | Rz. 54, 65, 75 | lot with origin `income` |
| `DE.TRANSFER` | Moving coins between own wallets is not a sale; date and cost move with the coins (FIFO of the source wallet decides which lots move). Also between blockchains: a bridge moves the same coin (ETH on Ethereum, Arbitrum, Base, OP Mainnet is one asset), paired by time and amount even with two hashes; only the fee is a disposal. Up to 48 h later in another wallet counts so by itself if ≥ 99 % arrived and nothing else fits. Coins that left a wallet and came back to it: neither sold nor bought (no third party); about the same amount within a week counts so by itself, asked with `came-back` | Rz. 32, 54 | `prepare/transfers.ts` (`acrossChains`), `LotBook.rebook` |
| `DE.VALUATION` | Euro leg of the trade if present; else foreign fiat × ECB reference rate; else exchange market price. One documented source/method for buys and sells. A swap whose sides are worth very different amounts: the coin with the more reliable price gives the value of both until the user answers (see "A swap whose two sides are worth very different amounts") | Rz. 43, 58, 59, 90, 91 | `valuation/`; the prices come from the application |
| `DE.FOREIGN_CURRENCY` | Foreign-currency balances (USD, …) are § 23 assets, tracked with FIFO (FX gains/losses within 1 year). Only balances without interest and payment accounts; an interest-bearing account is § 20 Abs. 2 S. 1 Nr. 7, Abs. 4 S. 1 (not calculated) | H 23 EStH „Fremdwährungsbeträge"; BMF-KAP Rz. 131; § 23 Abs. 1 S. 1 Nr. 2 S. 3 EStG | `isFiat`: the ISO codes of 74 currencies, without those that are a coin's ticker as well (`model/assets.ts`); came money when nobody knew its rate, it is given away without a gain (`disposal.noRate`, an assumption); setting `trackForeignFiat` (default on); form lines of their own ("Andere Wirtschaftsgüter", Anleitung zur Anlage SO 2024, Zeilen 48–55), `privateSales.foreignMoney` |
| `DE.AIRDROP` ⚠ | Airdrop without service in return: no income, cost 0 €, holding period from receipt; later sale within 1 year taxable (setting). With a service (posts, tasks, uploads, personal data beyond the address: Rz. 70, 71) it is § 22 Nr. 3 income at its value on arrival, which is also its cost (Rz. 73, 75). A draw deciding who receives it breaks the link (Rz. 72): no income. Without a service a gift may be considered (Rz. 74: gift tax; for § 23 the predecessor's acquisition counts, Rz. 75 — the basis of the setting). The other position on the sale: § 23 needs an Anschaffung, Rz. 75 S. 1 names one only for a service, and FG Nürnberg 22.01.2025, 3 K 760/22, Rn. 245 on coins "mittels voraussetzungslosem Airdrop": "Insoweit lag keine ‚Anschaffung‘ vor" (said in passing; appeal allowed): neither gain nor loss. Under it the coins can be sold tax-free from the day they came, and what is sold within a year stays out of line 49 of the 2026 form, which asks for what was held for more than a year. Default stays taxable, the cautious side. The issue `airdrop-question` asks once per airdrop with a market value; the answer (`UserOverrides.airdropAnswers`: nothing / service / raffle) is a fact in the explanation; "service" calculates it as a bounty | Rz. 70–75; FG Nürnberg 3 K 760/22 | setting `airdropSaleTaxable`; `prepare/input.ts` `withAirdropAnswer`, `mechanics/acquisitions.ts` `free` |
| `DE.HARD_FORK` | Forked coins: no income; they take over the acquisition dates of the parent coins the same wallet held **at the fork** (the last block both chains share), however late they were credited, and a share of their cost: divided in the ratio of the two market prices at the fork (Rz. 67; a day's price is enough, Rz. 43, 91). No price for the new coin → it had no value then, all cost stays with the parent (Rz. 67) + issue `missing-price`, a value can be entered. The parent's sales after the fork are calculated with the lower cost. Cost is divided only for coins the data shows as received. Credited in several rows: each its share. No parent coins in the wallet at the fork, or a fork without a known moment → 0 €, bought on receipt + issue | Rz. 67–68 | `mechanics/forks.ts`; forks and their moments: `chainSplitOf` in `model/assets.ts` (BCH, BTG, BSV, XEC, ETHW) |
| `DE.GIFT` | Gift out: not a sale. Gift in: recipient takes over giver's date and cost (`UserOverrides.giftOrigins`: one or more parts with amount, date, cost; used only if they add up to the gift and none is after it arrived — lots then carry the giver's dates, so FIFO sells them before the recipient's own later purchases). Not entered → 0 € and receipt date + issue; foreign money: its value on that day + the same issue (a cost of 0 € would make a gain of all of it). Euros given are never asked about. `correctionsOf` lists it in the year of the gift and in every year its coins are sold | § 23 Abs. 1 S. 3 EStG; Rz. 75 | `mechanics/acquisitions.ts` `gift` |
| `DE.UTILITY_TOKEN` | A utility token given back for the product or service it was issued for: no disposal, no gain or loss; its lots leave with their cost. The holder gets no more than the token already stood for. Sold, swapped or spent as a means of exchange (hybrid tokens, Rz. 4) it is a disposal like any other. Nothing in a file or on a blockchain shows what a token was issued for, so no importer or rule of thumb may set this type: the person does, and the explanation names it as an assumption. | § 23 Abs. 1 S. 1 Nr. 2 EStG; Rz. 3, 4, 79, 80; BFH 06.02.2018 IX R 33/17 (a security redeemed for gold) | label `redeemed` → neutral outflow; [case](../cases/utility-token-redeemed/explained.md) |
| `DE.LOST` ⚠ | Lost or stolen coins (lost key, hack, scam, a platform's insolvency): no disposal, no deductible loss (prevailing view; the BMF's answer to a press request, 2022; no ruling) — or, the other view, a disposal for 0 € (setting). A loss realised by a sale to someone else counts, also for a small price | § 23 Abs. 1 S. 1 Nr. 2, Abs. 3 EStG; BFH 12.06.2018 VIII R 32/16 (shares, any price) | neutral outflow; setting `lostCoins`; disposal kind `lost`; issue `lost-coins` |
| `DE.23.LIQUIDATION` ⚠ | Collateral of a loan or a margin account sold by the platform to pay the debt: a sale for what the coins brought (default) or, the other view, coins lost against the owner's will, neither gain nor loss (setting). The debt paid back with it is the repayment of a loan | § 23 Abs. 1 S. 1 Nr. 2 EStG; BFH 12.11.2024, IX R 6/24 (forced auction of land: a sale); BFH 23.07.2019, IX R 28/18 (expropriation: none); pending: BFH VIII R 25/24 (forced auction, another senate; appeal from FG Niedersachsen 10 K 239/20) | label `liquidation`; setting `forcedLiquidation`; see "Forced liquidations" |
| `DE.PAY` | Coins received as pay for work: acquired at market value on receipt (cost; a new holding period). The pay is declared elsewhere — wages (§ 19, market value when received, § 8 Abs. 2) in Anlage N, business income (§ 15 / § 18) in the business's accounts — and is in no total here. Business pay: the coins assumed withdrawn into private assets on receipt (a withdrawal counts as an acquisition, § 23 Abs. 1 S. 2) | §§ 19, 8 Abs. 2, 15, 18, 23 Abs. 1 S. 2 EStG | labels `salary`, `business-income`; neutral event `pay-received`; lot origin `pay`; year `payReceived` |
| `DE.TOKEN_MIGRATION` ⚠ | 1:1 migration to a new token version: tax-neutral, lots keep date and cost | — | `migration()` |
| `DE.NON_TAXABLE_IN` ⚠ | Cashback (a rebate on a purchase, no pay for a service) and coins the user marked as not taxable: no income, acquired at market value on arrival, new holding period. The letter is silent on cashback; cost 0 € is the other view | § 22 Nr. 3, § 23 Abs. 1 S. 1 Nr. 2 EStG | `acquireAtMarket()`, labels `cashback`, `non-taxable-in` |
| `DE.UNKNOWN_DEPOSIT` | Deposit that cannot be linked to an own wallet: treated as acquired at market value on arrival + issue | Rz. 89, 90 | `acquireAtMarket()` |
| `DE.MISSING_HISTORY` | Selling more than held: missing units assumed acquired on the sale day for 0 € (crypto; conservative) or with no gain (fiat) + error issue. Coins of the asset arriving in that wallet within two hours are named (two records' clocks may differ); when they cover the shortfall, the issue offers a time correction (`UserOverrides.timestamps`: the transaction calculated a second after they arrived, the recorded time named in its explanation, Rz. 90). Within one moment (a file may give only the minute) the data name no order: the recorded time counts (Rz. 55), and the result has to come as close to what happened as it can (Rz. 92). An event that lacks coins which another one of the same moment brings into the wallet is calculated after it; a shortfall is assumed only for coins that no record of that moment brings. What is missing only by rounding, at most 0.00000001 of a coin or less than a cent's worth, points to no purchase that was left out (Rz. 90: whether a report is plausible depends on signs that something is missing): it belongs to the last coins sold, at no cost, and is said in the explanation without a question. Where the wallet holds nothing at all, the assumption of 0 € stays, as a note. [A hundred-millionth more](../cases/sold-a-hundred-millionth-more/explained.md), [bought and moved in one minute](../cases/bought-and-moved-in-the-same-minute/explained.md), [sold and bought in one minute](../cases/sold-and-bought-in-the-same-minute/explained.md) | Rz. 55, 89, 90, 92 | `dispose()`; `prepare/moments.ts` |
| `DE.20.DERIVATIVES` ⚠ | Futures, perpetuals, options, CFDs (cash- or coin-settled) are Termingeschäfte: realised results are capital income, no holding period, no Freigrenze. Perps and funding are not addressed officially; funding received = profit, paid = loss of the position (the default; perps work like swaps) | § 20 Abs. 2 S. 1 Nr. 3 a/b EStG; BMF-KAP Rz. 9, 36, 46, 47 | `derivative()`; `jurisdictions/de/capital.ts` |
| `DE.20.MONEY_INTEREST` | Interest on euros or foreign money (not coins) is ordinary capital income, like a bank's. Not counted: issue `money-interest` names the amount, the user enters it as other capital income if no German tax was withheld | § 20 Abs. 1 Nr. 7 EStG | `treatment.ts`: label `interest` with a fiat amount |
| `DE.20.SECURITY_TOKEN` ⚠ | A token that stands for a share or an ETF is taxed as what its terms make it, not as a crypto asset: a tracker certificate (xStocks) a sonstige Kapitalforderung, a contract on the price (Robinhood's stock tokens) a Termingeschäft, a share in token form a share. Every gain or loss on selling or swapping it is capital income, no holding period; the coin given for it is a § 23 disposal. No ruling or BMF statement yet; tokens known by name are treated this way and asked about; the user's answer per coin wins | § 20 Abs. 2 S. 1 Nr. 1, 3, 7, Abs. 4 EStG; MiCA Art. 2 Abs. 4 a | `securities.ts`, `knownTokenisedSecurity` (`model/securities.ts`); setting `securityTokens` |
| `DE.20.COSTS` | Fees directly connected with a position reduce its result, when paid; no other Werbungskosten | § 20 Abs. 4 S. 5, Abs. 9 EStG; BMF-KAP Rz. 21, 47 | record `feesEur` |
| `DE.20.SETTLEMENT` ⚠ | Coins a result is settled in: payout = acquisition at market value (new lot, origin `derivative`); loss/fee paid from coin collateral = § 23 disposal of the collateral at market value (default, two-level model) or neutral outflow (setting) | § 20 Abs. 3, 4 S. 1 EStG; § 23 Abs. 1 S. 1 Nr. 2 EStG; BMF Rz. 54, 55, 60 | setting `derivativeLossSettlement`; disposal kind `settlement` |
| `DE.20.FLAT_TAX` | 25 % Abgeltungsteuer + 5.5 % Soli (no Soli-Freigrenze for § 32d Abs. 3 tax), of the Soli fractions of a cent are left out (§ 4 S. 3 SolzG); church tax not estimated; foreign platforms withhold nothing → declare in Anlage KAP; Günstigerprüfung on request | § 32d Abs. 1, 3, 6 EStG; § 3 Abs. 3 S. 2, § 4 S. 3, 4 SolZG | `estimatedTaxEur` |
| `DE.20.ALLOWANCE` | Sparer-Pauschbetrag 1,000 € (from 2023; 801 € before), shared by all capital income, only on what is positive after *all* loss offsets; what banks used of it for income not declared (Freistellungsauftrag) is gone | § 20 Abs. 9, § 44a Abs. 1, 2 EStG; BMF-KAP Rz. 119b | `thresholds.ts`, inputs `otherCapitalIncomeEur`, `allowanceUsedElsewhereEur` |
| `DE.20.LOSSES` | Losses: same year first (share losses only against share gains), then loss carry-forwards, rest carried forward without limit; no carry-back, no offset against other income. The Termingeschäft cap (§ 20 Abs. 6 S. 5 a. F., 20,000 €/year) and the Uneinbringlichkeit cap (S. 6 a. F.) are "auf alle offenen Fälle nicht mehr anzuwenden". The share loss pot (S. 4) is unconstitutional but applies until a new law, at the latest until 31.12.2027 (BVerfG 17.11.2026, 2 BvL 3/21; footnote to § 20 on gesetze-im-internet.de): figures unchanged | § 20 Abs. 6 EStG; BVerfG 2 BvL 3/21; § 52 Abs. 28 S. 25, 26 EStG (JStG 2024); BMF-KAP Rz. 118 | `capital.ts`, `capital-offset.ts` |
| `DE.23.MARGIN` ⚠ | Margin trades with real coins are trades like any other (§ 23, one year, FIFO per wallet); interest and fees of the position are selling costs of its sales. A position settled only in its result is capital income (`DE.20.DERIVATIVES`) | § 23 Abs. 1 S. 1 Nr. 2, 3, Abs. 3 EStG; Rz. 54, 57; FG RP 1 V 1167/24; the administration reportedly tends to § 20 | `mechanics/margin.ts`; labels `margin-trade`, `margin-fee` |
| `DE.23.SHORT_SALE` ⚠ | Borrowed coins sold = sold before bought: always § 23, no holding period. Cost = price of the coins that replace them; the result belongs to the year of the **sale**; open until then (0 € + issue `open-short-sale`) | § 23 Abs. 1 S. 1 Nr. 3 EStG | `lots/loan-book.ts`; `LotMatch.short` = `open` / `covered` |
| `DE.LOAN` ⚠ | Borrowing coins is no income and no purchase, paying back in kind is no sale (default) or purchase/sale at market value (setting) | BFH VIII R 58/07 (foreign-currency loan); § 607 BGB | `mechanics/loans.ts`; setting `cryptoLoans`, issue `loan-view` |
| `DE.RECEIPT_TOKEN` ⚠ | Token for coins deposited, lent or given as collateral (aETH, cUSDC, WETH): date and cost continue in the token and return with the coins (default) or a swap (setting). Liquid-staking tokens (stETH) are trades | § 39 Abs. 2 Nr. 1 AO; Rz. 54 | `mechanics/receipts.ts`; setting `receiptTokens` |
| `DE.LIQUIDITY_POOL` ⚠ | Into a pool and out again: neutral; on the way out the missing coins count as sold for the additional ones (default), or both steps are swaps (setting). A token of the pool stands for every coin that went in: a part of the tokens (moved, sold, given back) is the same part of each | provisional view of the administration 2026 (IWW); Rz. 54, 55 | `mechanics/receipts.ts`, `pool-exchange.ts`; setting `liquidityPools`, issue `pool-view` |
| `DE.PROTOCOL` ⚠ | The letter is silent on coins locked without a token. Coins locked without a token stay yours: no sale, the one-year period goes on; kept in `<wallet> · DeFi` so that FIFO does not sell them meanwhile, one place per protocol the data or the user name (`<wallet> · DeFi: <protocol>`), so that a yield counts when its protocol pays it. Without a name all count as one protocol: a return that is one of several open deposits and a little more is asked about (`protocol-mix`); what stays behind after most of a deposit came back too (`protocol-rest`: still there, or lost) | § 39 Abs. 2 Nr. 1 AO; Rz. 26, 63 | `mechanics/protocols.ts` |
| `DE.22.3.PROTOCOL` ⚠ | The letter is silent on protocols and pools; by analogy with staking and lending. What a protocol or pool gives back beyond what went in = other income at market value. More on top than had ever been there: still counted so, but asked (`protocol-surplus`); coins from a protocol that holds none of them (never put in, or all back already): a question, no income (`unmatched-deposit`) | § 22 Nr. 3 EStG; Rz. 48, 65 (Rz. 64 is about business assets) | income category `defi` |
| `DE.23.NFT` ⚠ | NFTs like other crypto assets (§ 23, one year), each with its own cost and date; value = what was given or received for it (several for one price: equal parts; paid in several coins: all of them; NFT for NFT: entered); minted for the gas alone: like an airdrop, the gas its cost | § 23 Abs. 1 S. 1 Nr. 2 EStG; the BMF letter leaves NFTs out (Rz. 5) | `isNft()`: every NFT is an asset of its own |
| `DE.PREDICTION` ⚠ | Results of prediction-market positions: by default a private sale of the position (bought within the year, assumed), its result the gain or loss; or a forward transaction (capital income); or a bet (no income) — settings | § 23 Abs. 1 S. 1 Nr. 2, § 20 Abs. 2 S. 1 Nr. 3 EStG; § 762 BGB; BFH 16.09.2015 X R 43/12 | types `prediction-profit`/`-loss`; setting `predictionMarkets`; disposal kind `position`; issue `prediction-market` |
| `DE.23.TOKEN_SALE` | Coins bought and delivered later (token sale, launchpad, vesting): the payment is a swap of the coins paid (money: no sale); each delivery costs its share of the price (with the payment's fee); holding period from each arrival, from the contract day only with documents | § 23 Abs. 1 S. 1 Nr. 2 EStG; BMF Rz. 54, 55 (Rz. 76 is about the issuer) | `mechanics/token-sales.ts`, `UserOverrides.tokenSales` |
| `DE.JOINT.SALES` | Spouses (and registered partners) assessed together: the income of each is determined on their own, then added. § 23: a Freigrenze each, tested on their own net result, the unused part of one is no use to the other; then losses reduce a taxable gain in this order — the spouse's loss of the same year, own carry-forward, the spouse's carry-forward, own loss carried back from the next year, the spouse's (only between two years assessed together). A gain that stays tax-free uses up no loss. A loss stays with the one who made it, its rest is recorded for each separately, and a notice names what the gains of both left of it; from years assessed singly it comes along (§ 62d Abs. 2 EStDV). Into the last year assessed singly goes back only what the first joint year itself did not offset (§ 10d Abs. 1 S. 1), for the one who made it (§ 62d Abs. 1 EStDV): the report of one person knows it from `EngineInput.spouse`. **Assumption:** when both had losses and a part is left, how the rest divides between them follows this order; no source found settles it (§ 62d Abs. 2 S. 2 EStDV divides the rest of a loss carried back in proportion to the losses, for § 10d). The tax of the joint years is the same either way, the notices of the tax office decide, and the explanation says so. § 22 Nr. 3: 256 € each. One Anlage SO for both: person A and B have a column each for § 22 Nr. 3 income, "Ja", Zurechnung and the waivers; proceeds, cost, fees and gain are one field for both (= the sum of the entries of each); from 2026 every line has a column for each | §§ 26, 26b EStG; BMF 05.10.2000 (BStBl I S. 1383), Rz. 41, 42; BFH 06.07.1989 (BStBl II S. 787); R 22.8 EStR; § 62d EStDV; Anlage SO 2025 | `joint.ts` (`assessJointly`), `losses.ts` (`lossesOverYears`); input `spouse` |
| `DE.JOINT.CAPITAL` | Spouses assessed together, § 20: after own losses (year, then carry-forward) one allowance of 2,000 € (1,602 € until 2022), half each, the unused half passes to the other, and what the banks of one used beyond that one's half (a joint exemption order also covers accounts of one of them, BMF-KAP Rn. 231) comes off the other's; then a loss of the year of the one reduces the other's income (from 2022, before: BFH VIII R 22/18); the rest is carried forward by the one who made it. Assumption: a loss carried forward reduces only the own income — the law names the offset between spouses only "vor der Verlustfeststellung". An Anlage KAP for each who has capital income; where only one files it, its line for the allowance already used takes the amounts of both (below) | § 20 Abs. 6 S. 3, Abs. 9 S. 2, 3 EStG (JStG 2022); BMF-KAP Rz. 118, 119b, 274, 275; BFH 23.11.2021, VIII R 22/18 | `joint.ts`, `capital-offset.ts` (`capitalOverYears`) |
| `DE.REFORM_2027` ⚠ | **Draft, not law** (setting `cryptoReform2027`, default `off`): crypto lots acquired from 01.01.2027 (Berlin date; not foreign fiat) are new holdings — every gain is capital income, no holding period, no § 23 Freigrenze, `taxFreeFrom: null`; staking/lending/mining/masternode rewards received from 2027 are capital income (§ 20 Abs. 1 Nr. 12 EStG-E); bounties from 2027 are received at 0 € (§ 20 Abs. 4b EStG-E) | Referentenentwurf 30.09.2026: § 20 Abs. 1 Nr. 12, Abs. 2 S. 1 Nr. 9, Abs. 4b, § 52 Abs. 28 EStG-E | `jurisdictions/de/reform.ts`; `assessHolding` → `regime: 'capital'` |
| `DE.AO.153` | Correcting a filed return: an error found before the assessment period ends (usually 4 years from the end of the filing year) that can lower the tax must be reported and corrected without delay (omission can be § 370 AO); in the taxpayer's favour: objection within one month of the notice, later only under §§ 172 ff. AO | § 153 Abs. 1 AO; §§ 169 Abs. 2, 170 Abs. 2 AO; § 355 Abs. 1 AO | Not applied by the calculation; an application that keeps the figures of a filed return can cite it when they differ |
| `DE.RESIDENCE` ⚠ | Moving to Germany (setting `residentSince`, empty = resident throughout): German income tax covers a person from the day they have a home or habitual abode here (§ 1 Abs. 1). Disposals and income before that day are no German income: the records carry `outsideLiability`, they are in no total and no Anlage SO line; the year notes them (`TaxYearReport.beforeResidence`). Coins bought abroad keep their purchase date and cost: the holding period runs from the purchase and § 23 knows no value on arrival (an entry value exists only in § 17 Abs. 2 S. 3 for shares; for § 23 assets there is no rule — prevailing view). In the year of the move, foreign income of the months before is subject to the Progressionsvorbehalt (§ 32b Abs. 1 S. 1 Nr. 2, temporary unlimited liability); whether foreign private sales count there is not settled, so the engine gives the figures as German law would count them (sales within the holding period, other income, capital income) and leaves the decision to the user — **disputed**. Moving away (§ 6 AStG, exit tax) concerns shares only, not coins. Not modelled: double tax treaties, a second home abroad, years of partial residence other than the move | § 1 Abs. 1, § 23, § 32b Abs. 1 S. 1 Nr. 2, Abs. 2 S. 1 Nr. 2 EStG | `jurisdictions/de/residence.ts`, `assessHolding`, `outsideLiability` |
| `DE.AWV` | **Not tax:** reporting to the Deutsche Bundesbank (§ 67 AWV) of payments and of crypto transfers that change the owner, to or from someone abroad, worth **more than 50,000 €** (up to the reporting month December 2024: 12,500 €); on a platform the counterparty counts, if unknown the platform's seat; moves between one's own accounts and wallets are not reported (§ 67 Abs. 2 AWV). The engine names a trade on a platform abroad above the threshold of its date (value = the money side, else what was received) as an `info` issue `reportable-trade` without effect on the tax. Platforms abroad: a list by importer or wallet name; platforms with a German company and person-to-person markets are not named. Deposits of money to one's own account abroad are not named (no change of owner). | § 67 AWV; Bundesbank, Erläuterungen zum außenwirtschaftlichen Meldewesen (30.06.2026) | `jurisdictions/de/awv.ts`, `Jurisdiction.reportableTrade` |

⚠ = legally disputed; default chosen as described, flagged `disputed` in the rule catalog.

**Average cost (Rz. 61–62, read in the letter of 06.03.2025).** Where units cannot be identified one by one, the BMF takes
the first bought as sold first *for the holding period*, and for the *cost* names the average method (BFH 24.11.1993,
X R 49/90), allowing FIFO "aus Vereinfachungsgründen". Per wallet and coin name, the method chosen is kept until every
unit of that name in the wallet has been sold; then it may change (Rz. 62). Why the engine
stays with FIFO for both:

- it is the administration's accepted simplification, and the § 23 holding period is FIFO under either method;
- with one order for both, every euro of cost belongs to a lot with a date, so a sale can be explained lot by lot (what
  this project is for); average cost would mix the cost of tax-free and taxable units in one figure;
- the documents the BMF asks for name the method per wallet: here it is one, always.
What it would change: average cost moves gains between years (a high early purchase lowers later gains under FIFO only
when it is sold, under average cost at once); the total over the life of a holding is the same. Not disputed as such —
both are allowed — but a choice that cannot be switched back and forth, so it is no setting
([decision 5](decisions/0005-fifo-for-cost-and-holding-period.md)).

---

## Label → treatment

Source: `jurisdictions/de/treatment.ts`.

| Label | Treatment |
|---|---|
| `trade` | Disposal of the outgoing asset (if crypto/tracked fiat) + acquisition of the incoming asset |
| `transfer` (single row) | ignored (no change) |
| `token-migration` | tax-neutral migration of lots |
| `deposit` (unmatched) | acquisition at market value (`DE.UNKNOWN_DEPOSIT`) + issue |
| `withdrawal` (unmatched) | neutral outflow (assumed still yours) + issue |
| `non-taxable-in` | acquisition at market value (fiat EUR: ignored) |
| `non-taxable-out` | neutral outflow |
| `cashback` | acquisition at market value, not income (treated as purchase rebate) |
| `salary`, `business-income` | acquisition at market value (lot origin `pay`); the pay is declared elsewhere and listed per year (`DE.PAY`); in euros: ignored |
| `airdrop` | free acquisition, cost 0 € |
| `gift-in` / `gift-out` | free acquisition (0 €) / neutral outflow |
| `hard-fork` | the dates of the parent lots held at the fork, and a share of their cost by market value |
| `staking`, `interest`, `mining`, `masternode`, `bounty`, `income-other` | § 22 Nr. 3 income + acquisition at that value; in euros or foreign money: income only |
| `interest` in euros or foreign money | not counted, issue `money-interest` (`DE.20.MONEY_INTEREST`) until the user says that it is looked after elsewhere (`confirmed`) |
| `payment` | disposal (proceeds = market value of the coins given) |
| `fee` (standalone) | fee payment (`DE.NETWORK_FEE`) |
| `redeemed` | neutral outflow (`DE.UTILITY_TOKEN`) |
| `lost` | neutral outflow (default) or a disposal for 0 € (setting `lostCoins: 'loss'`) |
| `liquidation` | disposal of the coins taken for what they brought + acquisition of that (default), or a neutral outflow (setting `forcedLiquidation: 'neutral'`); without the amount: at market value + issue `forced-liquidation` |
| `derivative-profit` | capital income (+ market value) + acquisition of the coins paid out at that value (`DE.20.SETTLEMENT`) |
| `derivative-loss` | capital income (− market value) + collateral leaves: § 23 disposal (default) or neutral outflow |
| `derivative-fee` | capital income (− fee) + collateral leaves like a loss; a fee on a profit/loss row is part of that record |
| `margin-trade` | like `trade`; more sold than held = borrowed coins (short sale) instead of missing history |
| `margin-fee` | selling cost of the margin sales it belongs to, with the fee beside it on the row; without any, a cost of the wallet's derivative results (§ 20) |
| `loan-received` / `loan-repaid` | neutral, remembered as debt per (wallet, asset); setting `cryptoLoans: 'market-value'` = acquisition / disposal at market value |
| `receipt-token`, `liquidity-pool` | lots continue in the token and back; setting `'swap'` = `trade` |
| `defi-deposit` / `defi-withdrawal` | move to / from `<wallet> · DeFi` (per protocol, `Transaction.protocol`); a surplus is § 22 Nr. 3 income |
| `unsupported` (derivative rows without a realised result, rows a platform marks as stocks or tokenised assets, …) | excluded + error issue |

EUR movements are never taxable and are only used for balances. Matched withdrawal/deposit pairs
become one transfer event before classification. Pairs are matched automatically — first those whose
records name the same blockchain transaction (hash; up to 7 days apart in either direction, because exchanges book
withdrawals before or after the block), then by time (same coin, other wallet, deposit ≤ 2 h after the withdrawal — to the
minute if its file has no seconds —, 90–100 % received; two different hashes never pair), then up to 48 h later (below) — or linked by the user; the user can
also reject an automatic pair. One blockchain transaction that paid several own wallets at once (one withdrawal, several
deposits naming its hash; or several own withdrawals paying one deposit) is linked as a whole when the parts together fit
like a single deposit would: each deposit receives its part of the lots with their dates, none counts as a purchase. Links and
rejected pairs are corrections in the sense of BMF Rz. 90 and listed by `correctionsOf`. An automatic link with a second, equally fitting unmatched deposit is flagged for review
(`ambiguous-transfer`), because the unmatched one counts as a purchase at market value.

Foreign money is linked by the user only. Between two platforms it goes through a bank, so neither a hash nor the minute says that it is the
same, and dollars come from a bank without having left another wallet. Where it left one wallet and 90–100 % of it arrived in another within
7 days, the engine asks (`possible-money-transfer`): linked, it keeps the day and the cost of its acquisition (`DE.FOREIGN_CURRENCY`); until then
what arrived counts as acquired that day at that day's rate.

Coins are also bought with money that was in no account of the data: cash, a bank account abroad, a payment from person to person. In euros that
changes nothing. Foreign money is an asset of its own, so what it had cost would count, and the engine asks where it came from (`missing-history`,
`negative-fiat-balance`). The person can say that it was theirs (`UserOverrides.confirmed`, `own-money`): nothing is missing then. Whether it was
acquired within a year before, and for how much, the data still do not say; no currency gain is counted for it, as an assumption the
explanation names. Who changed euros into that money shortly before enters the exchange instead, and the gain is calculated. Coins have no such answer: without
their purchase they stay acquired for 0 €.

**A sale paid for in a later year** (`DE.23.YEAR`). Two rows linked as one trade (`manualTradeLinks`: a delisting paid for months after the coins were
taken) are a sale on the day the coins left: that day ends the holding period (Rz. 55) and values what was received (Rz. 58). The year is another
question. "Ein Spekulationsgewinn ist nach § 11 Abs. 1 EStG im Jahr des Zuflusses des Veräußerungserlöses zu versteuern", and the costs go with it
([BFH X R 6/91](https://lexetius.com/1991,428), Rn. 22; [IX R 57/08](https://lexetius.com/2009,4250), Rn. 14); a loss likewise
([IX R 18/16](https://www.iww.de/esa/quellenmaterial/id/192761), Rn. 18, 19). So the sale counts in the year of the row that brought the payment.

- **Received** is what one can dispose of: the credit in the account or the arrival in the wallet, which is the time of that row. What a platform owes
  is not received yet. The ten days around New Year (§ 11 Abs. 1 S. 2) are for payments that recur, not for a sale.
- **Paid before the coins left:** the sale counts in the year they left. We found no ruling that taxes a gain before there is a sale.
- **Capital income** (a share in token form) follows the same § 11.
- **Sold before the move to Germany, paid after it:** left outside, in the year of the sale (`DE.RESIDENCE`). Not decided anywhere we know of.

**Open: the day that values what came later.** The calculation takes the day of the sale for everything that is not euros. For coins the letter says
"im Tauschzeitpunkt" (Rz. 58) and does not think of two days. For foreign money the BFH converts when it is received
([IX R 73/98](https://lexetius.com/2000,1722), Rn. 16), for capital income the law names the day of the sale (§ 20 Abs. 4 S. 1). It moves the
gain by what the rate moved between the two days.

**Open: the year of a token sale paid in coins** (`tokenSales`). The coins paid count as sold in the year of the payment, at their own market value,
also where the tokens come in a later year. Whether the claim to the tokens is received with the payment, or only the tokens are, is not decided;
delivered in parts, the gain would be spread over the years (BFH IX R 18/16).

Coins that leave a wallet for a place outside the data and come back are still the person's: a disposal and an acquisition need a
transfer to and from a third party (Rz. 54), and the coins belong to whoever can dispose of them (Rz. 32).

**What leaves a wallet while other coins are on their way to it** is taken from the coins that are there: what is sold first is the oldest of a wallet
(`DE.23.FIFO_PER_WALLET`), and coins that arrive at 13:30 are not in it at 12:45, however old they are. By the records of an automatic pair (the same hash,
or within two hours) the coins on their way count as arrived only for what the wallet lacks otherwise. The two records may come from two clocks, and that is
likelier than a purchase nobody knows of; the calculation says so as an assumption. Coins that were away for longer (below) are in no wallet meanwhile.

- **In another wallet 2 to 48 hours later, 99–100 % of it:** linked by itself (an exchange that checks a withdrawal first, a slow
  blockchain), and the transfer says so as an assumption. Not if a movement left over fits one of the two as well, in another wallet or
  back in the same one within a week: then it is only proposed. A rejected pair undoes it.
- **Back in the same wallet within 7 days, 90–100 % of it:** linked by itself, unless a movement of another own wallet in that time fits as
  well. Nothing but time and amount says so, hence an assumption with the question `came-back`; `confirmed` answers it, a rejected
  pair undoes it.
- **Everything else is only proposed** (`Issue.links` of `unmatched-withdrawal` and `unmatched-deposit`): several movements that
  together are the amount of one, coins back within a year in any wallet, a part or more back in the same wallet. Until the user
  links them the withdrawal is still owned and the arrival bought at the market that day, as before.
- **A wallet of the user's own that is not in the data** (`UserOverrides.confirmed`, `unmatched-withdrawal`): the figures stay, the
  withdrawal is asked about no more, and its record names it as the user's statement.
- **Money out here and coins in there that are no trade** (`confirmed` for both, `possible-cross-wallet-trade`; a coin taken on delisting
  and a payment for something else: `possible-delisting-trade`): the question is gone, each of the two is asked about by itself.
- **On their way the coins are in no wallet:** the queue of the wallet goes on without them (Rz. 62), and what is sold there meanwhile
  are other coins. They come back with their dates and costs and take their old place in the queue.
- **Less came back than a fee explains, linked by hand:** the rest is still outside, asked with `unmatched-withdrawal`; it is no fee and no
  sale. From 90 % on the difference is the network fee, as with every transfer.
- **More came back:** what is on top is no part of the transfer. It counts as acquired at the market on arrival (`DE.UNKNOWN_DEPOSIT`), asked
  with `unmatched-deposit`. If it is a reward, the user enters it as one.

## Derivatives (§ 20 EStG, Anlage KAP)

Exports never contain a position as a whole, only what it did to the balance: a realised profit
or loss when (part of) a position is closed, funding received or paid, trading fees. Each such row
is one transaction with a derivative label (`derivative-profit`, `derivative-loss`,
`derivative-fee`; a fee charged with a result rides in the `fee` field). The engine records a
`CapitalIncomeRecord` (result, fees, net, explanation) per transaction and moves the settlement
coins:

| Event | Capital income | Settlement coins |
|---|---|---|
| Profit 200 USDT (fee 2 USDT) at 0.95 € | +190 €, fees 1.90 € | lot of 198 USDT, cost 188.10 €, acquired that day |
| Loss 50 USDT (fee 1 USDT) at 0.92 € | −46 €, fees 0.92 € | 51 USDT leave: § 23 disposal with proceeds 46.92 € (default) or neutral |
| Loss 0.05 BTC at 60,000 € (inverse contract) | −3,000 € | 0.05 BTC leave: § 23 disposal, e.g. bought at 20,000 € → +2,000 € taxable if within a year |
| Loss 300 EUR (CFD broker) | −300 € | EUR just leaves |

**Settlement decision (two-level model).** The collateral given up counts as a disposal and a payout as an acquisition at
market value — the reading common in practice. This fits BMF Rz. 54/60 (paying with coins = disposal
at market value) and keeps lots and balances consistent. No authority states the opposite, but the tax administration has
not ruled (IWW AStW 07/2025: "aktuell noch nicht geklärt") → disputed, setting `derivativeLossSettlement` (`disposal`
default, `neutral`). A profit payout is always an acquisition at market value — any other cost would tax the same euro
twice.

**Funding.** Not regulated. Options: (a) part of the § 20 result (received = Vorteil, paid = Aufwendung § 20 Abs. 4 S. 5;
analogy BMF-KAP Rz. 46/47 for swap payments), (b) received = § 22 Nr. 3, paid not deductible, (c) left open. Other programs
take each of these. Default (a); no setting because exports rarely separate funding from the result.

**Perpetuals on a chain of their own (Hyperliquid).** The same as an exchange's futures: a perpetual is a derivative
(§ 20 Abs. 2 Nr. 3), the result of each position closed (the fills of one order, summed) is a profit or loss in the
collateral (USDC), its fee the cost; funding as in (a) above, summed per market and day (Rz. 91 of the BMF letter
accepts a day's price for crypto; the USDC/EUR rate of the day is all a funding row needs). Spot trades on Hyperliquid
are trades like any other (§ 23). A vault: the USDC deposited stays the user's in the protocol (like a lending pool);
more coming back is the protocol's yield (`DE.22.3.PROTOCOL`); less stays in the protocol place, no loss is deducted
(the engine cannot tell a partial withdrawal from a final one — a hand correction can). HYPE staked with a validator
stays the user's; rewards are staking income per day (Rz. 48). Tokens given at a token's genesis are an airdrop.
Tokens Unit bridges (UBTC, UETH, USOL, …) are booked as the coin they stand for: a
deposit of BTC from one's own wallet is then a transfer of one's own coins, like ETH bridged to a layer 2 network.

**Year figure** (`jurisdictions/de/capital.ts`, `TaxYearReport.capitalIncome`, order per BMF-KAP
Rz. 118, 119b): crypto net (profits − losses − fees) + other capital income entered by the user
(`TaxYearInput.otherCapitalIncomeEur`) → − loss carry-forward of earlier years → − Sparer-Pauschbetrag
(only on what is still positive, less what banks used of it for income that is not entered here:
`TaxYearInput.allowanceUsedElsewhereEur`, the amount in the bank's Jahressteuerbescheinigung) → taxable → × 26.375 % (estimate, no church tax, no
Günstigerprüfung). A negative total is carried forward. Years 2021–2023 with derivative losses get
a note that the 20,000 € cap was repealed for open cases (final assessments may differ).

**Anlage KAP lines** (`forms.ts › anlageKapLayout`; section "Kapitalerträge, die nicht dem
inländischen Steuerabzug unterlegen haben"; gains/losses per record after its fees):

| Item | 2024 (2024AnlKAP051, 09/2024) | 2025 (2025AnlKAP051, 10/2025) | 2026 (2026AnlKAP051) |
|---|---|---|---|
| Günstigerprüfung | Z. 4 (Kz 201) | Z. 4 (Kz 201) | Z. 4 (Kz 201) |
| Sparer-Pauschbetrag used for income not declared ("ggf. 0") | Z. 17 (Kz 218) | Z. 17 (Kz 218) | Z. 14 (Kz 218) |
| Ausländische Kapitalerträge | Z. 19 (Kz 234): **gains only** (losses "ausschließlich in Zeile 24", Anleitung 2024) | Z. 19 (Kz 234): **net result** | Z. 16 (Kz 234): **net result** |
| Gains from Termingeschäfte contained in 18/19 | Z. 21 (Kz 631) | "frei" | — |
| Losses contained in the domestic and foreign income (not share losses) | — | Z. 22 (Kz 235) | Z. 18 (Kz 235) |
| Verluste aus Termingeschäften | Z. 24 (Kz 635) | "frei" | — |

**The line of the allowance in a joint return** (help of Mein ELSTER to the Anlage KAP, read on 31.12.2026 for
[2025](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_est_ufa_10_2025) and
[2026](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_est_ufa_10_2026)): "Bei zusammen veranlagten Personen müssen Sie in den
Fällen, in denen die andere Person keine Anlage KAP abgegeben hat, den von Beiden in Anspruch genommenen Sparer-Pauschbetrag in Zeile 17
[2026: 14] eintragen". With `EngineInput.spouse` the line follows it (`kap-allowance.ts`): the amounts of both, if the spouse's figures hold
no capital income of that year, at most 2,000 €; else each their own, which with a joint exemption order can be more than a half. That the
spouse files no Anlage KAP for another reason is an assumption and said. Without a spouse the text names the rule. "Wenn Sie die
Günstigerprüfung (Zeile 4) beantragen, dürfen Sie keine Eintragung in Zeile 17 [14] vornehmen", and all capital income has to be declared: said
with the hint to that application.

2026: the help of Mein ELSTER confirms lines 4, 14, 15 and 16 and speaks of 17, 18 and 19 together; that 18 is the line of
the contained losses rests on the print of the form. Its sentence that sends Termingeschäfte to lines 21 and 24 is left over
from 2024: 21 is interest on late payment now. Years after 2026 use the 2026 layout marked *provisional*; years before 2024 get no line mapping
(the Termingeschäft lines changed with the 2021 cap; not verified).

**Not derivatives:** spot margin with real coins is § 23 (officially open, see the next section);
leveraged tokens are crypto assets themselves (§ 23 by default; unclear).

## Shares and ETFs in token form (§ 20 EStG)

A token can stand for a share or an ETF. What it is follows from its issuer's terms, not from the blockchain, and the tax
follows what it is (`DE.20.SECURITY_TOKEN`, disputed: no ruling, no BMF statement on such tokens yet):

| Kind (example, terms read 23.12.2026) | What the holder has | § 20 EStG |
|---|---|---|
| Tracker certificate (xStocks of Backed Assets (JE) Ltd.: Swiss law, base prospectus approved by the FMA Liechtenstein, no shareholder rights, dividends reinvested by a multiplier) | a claim on the issuer that follows the price | Abs. 2 S. 1 Nr. 7 (sonstige Kapitalforderung) |
| Contract on the price (Robinhood's EU stock tokens: "derivative contracts" under MiFID II with Robinhood Europe UAB; cannot leave Robinhood) | a derivative | Abs. 2 S. 1 Nr. 3 (Termingeschäft) |
| A share in token form (a registered share, eWpG Kryptoaktie) | the share | Abs. 2 S. 1 Nr. 1 — losses only against share gains (Abs. 6 S. 4): **not modelled**, a loss on a token the user calls a security and whose kind is not known is named in its year (`notCalculated`, `share-losses`) |

MiCA (Art. 2 Abs. 4 a) leaves out crypto-assets that are financial instruments, so these tokens are not the crypto assets
of the BMF letter. Consequences, all the same for the first two kinds: every gain or loss on selling or swapping such a
token is capital income (proceeds − cost − selling costs, § 20 Abs. 4), whatever the holding period — a token is never
tax-free and never in the § 23 Freigrenze; flat tax, saver's allowance and loss offsetting as in the derivatives section
(the general loss pot). The coin paid for the token (USDC, say) is disposed of as usual (§ 23), the coin received for it
is acquired at market value.

**Which tokens.** The engine asks `isSecurityToken(asset, settings)`: the user's answer per coin
(`EngineSettings.securityTokens`) wins over the list of tokens known by name
(`knownTokenisedSecurity`: the xStocks Kraken offers and the most traded ones, symbols upper-case — "TSLAX"; left
out where a coin shares the symbol, "MAX", "HDX", "WMTX", "GMEX", or the ticker is shorter than three letters). A known one
without an answer raises the info issue `security-token` once, with the effect an answer "crypto asset" would have (its
gains leave capital income; those on units held one year or less become private sales). Tokens of other issuers (Ondo's
"…ON", Dinari, Robinhood: the plain stock ticker, shared with coins) are not guessed: the user counts them as securities in
the settings.

**Result.** Sales count in `capitalIncome.securitySales` (ids `securityDisposalIds`); Anlage KAP from 2025: the foreign
income (line 19, 2026: 16) is the net result together with derivative results, line 22 (2026: 18) the losses in it (not share losses). 2024: line 19 takes the net of
these sales beside the derivative gains; the line for the losses contained in it is not verified for 2024 (a warning
says so).

**Not covered:** dividends reinvested by a multiplier (on a blockchain the number of tokens stays the same, so nothing to
book), withholding tax on
dividends, cash paid out for dividends (Robinhood: capital income outside the crypto data), share losses of a share in
token form.

## Lost coins, insolvency, worthless tokens

`DE.LOST` (disputed). What a German private investor can deduct depends on a disposal: § 23 taxes the gain of an
acquisition and a sale within a year, and a loss exists only where there is such a sale.

| Case | Prevailing view (default) | Other view (setting `lostCoins: 'loss'`) |
|---|---|---|
| Lost key, hack, theft, a scam, coins sent to a burn address | no sale: the coins leave, no loss (`neutral` event `lost`) | a disposal for 0 €: what the coins of the holding period cost is a loss |
| Coins held more than a year | no loss | no loss either (it would have been tax-free) |
| A platform in insolvency, nothing paid back | as above | as above |

Sources: the literature reads § 23 as needing a sale; the tax administration answered a press request about the FTX
collapse that coins which can no longer be sold leave no loss to offset (test.de, 14.11.2022); no court has ruled. A part
of the literature (NWB, 12.12.2022) thinks a loss arguable by analogy to the loss of capital assets (§ 20 Abs. 6 S. 6). The
engine takes the prevailing view; the other one is a setting.

**What is asked.** A lost outflow raises the info issue `lost-coins` when some of the coins were in their holding
period (taxable if sold) and cost something: the facts (how many, what they cost), the assumption (no loss), what the
other view would deduct in that year (a possibility). Answers: they are lost (`UserOverrides.confirmed`, `lost-coins`:
the question is settled, no loss), the other view (the setting, for all lost coins), another type (they were sold or swapped). Coins all held longer raise nothing: no view deducts their loss.

**Realising a loss.** A sale to someone else realises the loss, also for a small price: for shares the BFH accepted a sale
at any price (12.06.2018, VIII R 32/16; no abuse in selling worthless shares, 29.09.2020, VIII R 9/17); for crypto assets
there is no ruling, and the transfer has to be real (moving coins to one's own other wallet is none). A token without any
market can only be given away or burnt, and neither is a sale.

**A platform in insolvency** (how to book it):

- Coins still claimed: nothing to book — they stay in the platform's wallet; a stated balance may say so.
- The same coins handed back (to another wallet): a transfer of one's own coins, the holding period goes on (no sale).
- A payout in money: two readings, neither confirmed. (a) The payout repays a claim: book the coins as `lost` on the day
  the proceedings opened and the payout as a non-taxable deposit (USD and other currencies are then acquired at the
  payout). (b) The coins became a money claim when the proceedings opened: book a trade of the coins for the claim's value
  (in the currency the claims are fixed in) on that day, then the payout and the unpaid rest of the claim as above. Both
  readings give the same result for coins held more than a year on that day.
- What stays unpaid at the end: `lost`.
- Records the tax office may ask for: the platform's statements, the claim filed in the proceedings and its entry in the
  creditors' table, the payouts received (BMF Rz. 89: missing records count against the taxpayer).

**Not covered:** a security in token form whose issuer fails (§ 20: the loss of a capital claim counts, BFH 24.10.2017,
VIII R 13/15) — a lost security token follows the setting like any coin; burn addresses are not recognised by
themselves (a transfer to one reads as an unmatched withdrawal: set the type "Lost / stolen").

## Pay for work in crypto

`DE.PAY`. Coins received for work are acquired with that work: the day they arrive, at their market value, which is
their cost, and a new holding period starts. The pay itself is income of another kind, declared outside this report:

| Who paid, for what | Type | The income | The coins |
|---|---|---|---|
| An employer, wages | `salary` | wages (§ 19 EStG) at the market value when received (§ 8 Abs. 2); a German employer withholds wage tax and reports them on the payslip; Anlage N | private; bought at that value on receipt |
| A client, for an invoice of a business or freelance work | `business-income` | business income (§ 15 / § 18) at the value when received; the business's accounts (EÜR, Anlage S or G) | business assets; the engine assumes them withdrawn into private assets on receipt (a withdrawal counts as an acquisition at its value, § 23 Abs. 1 S. 2 EStG) |
| Someone, for a used private item | `non-taxable-in` | the item's sale is a private sale only if it was held one year or less and is no everyday object (enter it among other private sales) | bought at their value |
| A platform or project, for small occasional tasks | `bounty` | other income (§ 22 Nr. 3), calculated here | bought at that value |

The result lists the year's pay received (`TaxYearReport.payReceived`: wages, business income, each receipt with its value and price), so the
cost of the coins can be traced to the figure declared elsewhere; it is in no total. Pay received before moving to Germany
is not listed (the coins keep their cost).

**Not covered:** coins kept in the business — their sale is business income without a holding period, calculated with
the business; such a wallet does not belong in the profile (the business pay's explanation says so). A withdrawal later
than on receipt (its value then is the cost; the business books the difference). Whether wages in coins are a benefit in
kind with the monthly 50 € limit (§ 8 Abs. 2 S. 11) matters for the payslip only, not for the coins. VAT is not covered.

## Mining and nodes of one's own: private or a business

The BMF letter sees block creation (mining, forging as one's own validator; masternodes alike, Rz. 50) as a service, never
as private asset management (Rz. 39). It is a business when it is meant to be repeated and fit to make a profit in the long
run (Rz. 35–38, § 15 Abs. 2 EStG); § 22 Nr. 3 is left for what is not repeated (Rz. 45). Passive staking (a pool, a
platform, somebody else's validator) stays § 22 Nr. 3 (Rz. 48).

The data show rewards, not the circumstances. `mining` and `masternode` stay other income by default,
but never without a word: a warning on every reward and on every sale of its coins (also a tax-free one: a business's coins
never become tax-free), and one question per year, `business-question`, with two ready answers:

- **No business** (`UserOverrides.confirmed`): the figures stay, the explanation names it as the taxpayer's statement.
- **A business:** the type of all rewards of the year becomes `business-income` (`DE.PAY`): declared with the business.

The rating names what would leave this calculation (the rewards, the result of the sales so far), no tax amount: that
depends on the costs of the business. The year is `unrated` in the result range, also a year in which such coins were sold.

**Not covered:** a validator's rewards the file calls staking (the user sets the type), costs of mining against other
income by themselves, coins kept in the business.

## Token sales and vesting

`DE.23.TOKEN_SALE`. A token sale (ICO, IDO), a launchpad or a vesting plan is one purchase paid at once and delivered
later, often in parts (a cliff, then monthly claims). The exports show a withdrawal to a contract or a platform's
commitment, and later arrivals that look like airdrops or deposits: received for free (0 €) the whole sale price of the
tokens would be taxed. The user links them (`UserOverrides.tokenSales`): the
payment, the deliveries of the same coin, the coins bought in all when more are still to come, and whether documents show
the day the purchase was agreed.

- The payment: paying with coins is a swap at their market value (BMF Rz. 54), a disposal with its own gain; money is no
  sale. Its fee is part of the price (Anschaffungsnebenkosten).
- Each delivery: bought for price × its coins ÷ the coins bought; a claim's network fee adds to its cost. Coins not
  delivered yet are not held: they are not in the holdings and cannot be sold.
- The holding period: BMF Rz. 55 takes the times a platform records, or the wallet's for a direct purchase — the arrival
  of each delivery. The day of the contract (the obligation, the payment) counts only when documents prove it (Rz. 55
  sentence 4): the user says so, and the explanation asks to keep them. Lots enter the FIFO queue by that date.

**Not covered:** a sale paid in several payments (link the largest; the others stay withdrawals), tokens refunded in part
(record the refund as a sale of the claim by hand), and the issuer's side (Rz. 76).

## Prediction markets

`DE.PREDICTION` (disputed). A prediction market sells shares on the outcome of an event: a share pays one unit (usually a
dollar stablecoin) if the event happens and nothing if not, and it can be sold before. Neither the BMF letter of
06.03.2025 nor any court names them. Three readings, a setting (`predictionMarkets`):

- **Private sale (default).** The shares are tokens like other crypto assets; selling them, or redeeming them once the
  event is decided, is a disposal (§ 23). The same as the engine does for any token it can see.
- **Forward transaction.** A share is a contract whose payout depends on an event, like a binary option: § 20 Abs. 2
  Satz 1 Nr. 3, capital income (the derivative path).
- **Bet.** Spiel und Wette (§ 762 BGB): no income of any kind for a private person (gambling counts only as a business,
  BFH 16.09.2015 X R 43/12); a loss is not deducted.

Exports often show only the result of a position (types "Prediction market profit" / "… loss"). As a private sale such a row is the closing of a position known only by its result: a
disposal of one "Position" with proceeds = what was paid out (or 0 €) and cost = 0 € (or the stake lost), assumed bought
within the year before (an `assumption` step, origin `position`), so its result is taxable. The coins move as well: a
payout is bought at market value (lot origin `prediction`, the source of funds names it), a fee in the same coin taken
off; the stake lost is given for the position — a swap of those coins at market value. As a forward transaction the rows
go the derivative way (capital income, the coins as with a derivative). As a bet only the coins move.

Every year with such rows raises one question (`prediction-market`, info): the year's result, the view in force, what the
next view would change. Positions for which the user keeps the view in force (`confirmed`) are left out of it.

**Not covered:** outcome shares as tokens of their own (ERC-1155 on a blockchain) — only the settled results of positions.

## Lightning and Monero

Neither network changes the rules: bitcoin on Lightning is bitcoin (§ 23, FIFO per wallet), Monero a coin like others.
What differs is what the files can tell.

- **Lightning wallets**: a payment sent is a withdrawal, a payment received a deposit — the file does
  not say to or from whom. An unmatched withdrawal is assumed to go to an own wallet; an issue asks, and a payment for goods
  or services is then a disposal of the bitcoin (BMF Rz. 54). Fees (routing, mining, liquidity bought, fee credit kept
  by the wallet) are fees. A dollar account of such a wallet holds a foreign currency; changing bitcoin into it is a sale.
- **A node of one's own**: the node — on-chain wallet and channels — is one wallet; opening,
  closing and sweeping move nothing out of it, only their fees count. Fees earned forwarding other people's payments
  (routing) or leasing liquidity are pay for a service: other income (§ 22 Nr. 3 EStG, `income-other`, at market value
  on arrival, which is also the coins' cost). No BMF statement names them; a node run like a business would be § 15
  instead (not covered, like commercial mining). A penalty loss is coins lost.
- **Monero**: amounts and addresses are hidden on the chain, so the wallet's own export is the record (no reading by
  address). An out row counts what went to others, without change and fee; a send to one's own account is the fee alone.
  Mined coins are mining income (§ 22 Nr. 3) when the file marks them.

## Margin, loans, DeFi, NFTs

Code: `src/mechanics/` (generic) asked by `treatment.ts` (which label means what
under which setting). None of these cases has a ruling of the Federal Fiscal Court for crypto; every
default is explained and, where a second view is common, can be changed in the settings.

**Margin with real coins.** The purchase with borrowed money is a purchase, its sale a sale. Interest and
fees (`margin-fee`) are spread over the margin sales of the position as Werbungskosten. Selling more than
the wallet holds is not "missing history" but a short sale: the loan book remembers the open amount, the
next margin purchase of that coin covers it and gives the sale its cost — in the year of the sale, also
when the purchase came later. Own coins that are lying in the wallet are sold first (FIFO).
*Not a setting yet:* § 20 for all margin trades (reported tendency of the administration).

**Loans.** Debt per (wallet, asset). Borrowed coins enter as lots of origin `loan`; they carry the value
on receipt only as information. Sold, they are a short sale whose cost is the price of the coins bought to
pay back. Paid back with the very coins that were borrowed, nothing happens — the own coins keep their
dates. Coins paid beyond the debt are interest: a disposal at market value. A wallet that owes the coin pays its own
debt: interest there pays back no loan of another platform (only more than was ever borrowed there does). A loan in
euros is never a tax event. A repayment without a known loan → issue `unknown-loan`.
The other view (`cryptoLoans: 'market-value'`): borrowing is a purchase and paying back a sale, each at market value.

**Forced liquidations** (`DE.23.LIQUIDATION`, disputed). The platform sells pledged coins, or keeps them, because their
value no longer covers the debt. Whether that is a sale by the owner is not decided for crypto assets; two rulings about
land point in opposite directions:

| View | Reasoning | Result |
|---|---|---|
| a sale (default) | a forced auction is a private sale: the owner could have prevented it by paying the creditor, and why they did not does not matter (BFH 12.11.2024, IX R 6/24; likewise FG Düsseldorf 28.04.2021, 2 K 2220/20 E). Collateral can be added and a debt be paid until the liquidation, too | gain or loss as for any sale; tax-free after a year |
| no sale (`forcedLiquidation: 'neutral'`) | an expropriation is no sale: ownership is lost without the owner's will (BFH 23.07.2019, IX R 28/18) | the coins leave with their cost, neither gain nor loss |

How it is calculated:

- **Price.** What the platform counted for the coins: the debt they paid off (the incoming side), not the hourly market
  price. It holds for both sides, so that a price below the market is one loss and not a second one on the money received.
  A purchase forced on a short position costs what was paid for it.
- **Which coins.** Those pledged (`defi-deposit`) first, with their own dates; then the wallet's, FIFO. In a wallet with
  margin trades the wallet's own come first (its collateral is not booked apart), and waiting interest belongs to the sale.
- **Fee.** A selling cost, also when kept back from the collateral.
- **The debt.** Paying it is a `loan-repaid` of its own, as the statements show it.
- **Amount unknown.** Market value as a documented assumption; an issue asks for the amount (a `warning`).
- **What is asked.** `forced-liquidation` when the result is taxable: what the other view would leave out. Whoever keeps the sale says so
  (`confirmed`); an unknown amount stays a question.

**Receipt tokens and pools.** The lots move into the token (amounts scaled) and back. More of the same coin
back = income (`DE.22.3.PROTOCOL`). A pool that returns another mix: the shortfall of one coin is sold for
the surplus of the other at market value; only a rest that replaces nothing is income. Rows belong
to one step when they carry the same time; at different times nothing connects them, and what is missing stays in the
protocol. A token no exchange trades is valued as the coins it gives back
(`valuation/token-prices.ts`, rate from the deposits and withdrawals in the data).
The tokens of one deposit came at one moment, so "first in, first out" cannot tell them apart, and none of them stands for one of
the coins alone. If putting the pair in and taking it out again is neutral, half of the tokens for half of the pair is, too: whatever
leaves takes the same part of each purchase in the deposit, the oldest deposit first (`LotBook.consume`). The share stays one in
another token (a vault, a farm): on the way out both are opened. Given for the token of a second pool it is a coin of that
pool, and comes back as such.
A token need not come from a deposit. Bought or earned, it stands for as many coins as the tokens it goes back with, or, going
back alone, as those that stay: interest in tokens is income once, on the day it came. Without any deposit in the data its date and
cost continue in the coins, whatever the rate. Which of the two is the token: what a pool takes or gives for two coins at once; else
the one that carries the name of the other (WETH, aUSDC, wstETH); else the one without a price.

**Tokens whose balance grows by itself** (rebasing: stETH, eETH, Aave's aTokens, Compound v3, reflection tokens). The
growth is income when it arrives — staking rewards (`DE.22.3.INCOME`, Rz. 48: rewards for passive staking are § 22 Nr. 3 at
market value when received; Rz. 48a allows the day of booking, at the latest the year end), interest of a lending receipt
alike, a growth for no known reason other income; its coins get that value as cost and their own date. The BMF letter
does not mention rebasing. Another view: no income, like the
price of a non-rebasing token that grows instead (wstETH, rETH) — the growth would then be tax-free after a year, its
cost a share of the original lots. Not offered as a setting yet: the rows can be retyped. A blockchain shows
the growth only as a balance: whoever makes the transactions books it, monthly at the month-end price for example, a
simplification of a growth that comes every day. Receipt tokens grown so keep their lots: the growth comes back with them, and nothing is income twice.

**What is asked about loans and pools.** Both are disputed (`DE.LOAN`, `DE.LIQUIDITY_POOL`), and the other view does not change one
sale but the coins that are left for all later ones: an own coin of last year that pays back a loan is a taxable sale there, and the
borrowed one stays with a new date. So the same data is calculated a second time with the other setting (`checks/other-views.ts`), and
the years are compared. Where what is taxable in a year differs by 100 € or more (`NOTICEABLE`, generic, not law), one question names
the view that counts and what the other would change (`loan-view`, `pool-view`); less is no question. The figures stay those of the
setting. Whoever chose the other view is not asked, nor is anybody where the other view needs a price that nobody has: its figures
would be wrong. Whoever keeps the view that counts says so for these transactions (`confirmed`) and is asked again when a new one comes.

**NFTs.** Asset code with a number ("PUNK #42"); no price request, no logo request. How what
moved in one blockchain transaction becomes rows:

| What moved in one transaction | Rows |
|---|---|
| one coin for one NFT, or one NFT for one coin | a trade (purchase / sale) |
| one coin for several NFTs (a batch mint, a sweep) or several NFTs for one coin (a bundle sold) | a trade per NFT, the coin in equal parts (the chain gives one price for all; another split can be entered as each row's value) |
| several coins for one NFT (ETH and WETH), or one NFT for several coins | a trade per coin, the NFT in equal parts: its lots add up to what all the coins were worth, and it sells as one |
| one NFT for another | a trade without a known value: the value has to be entered (issue `missing-price`) |
| NFTs only arriving, in an own transaction | minted for the gas alone: `airdrop` (no price paid, `DE.AIRDROP`), the gas split over the NFTs and added to their cost (`DE.NETWORK_FEE`) |
| NFTs only arriving, sent by someone else / only leaving | `deposit` / `withdrawal`: linked to another own wallet like coins, else asked about (sold? a gift?) |
| NFTs and coins on both sides, several NFTs for several coins, a pool position (Uniswap v3) moved alone | not calculated (`unsupported`) |

Not covered: an NFT
given as collateral for a loan (NFT out, WETH in) reads as a sale — ignore the row and enter a protocol deposit of the NFT
and the loan received by hand; creating NFTs for sale and their royalties (a business, § 15 / § 18).

## Fees

| Situation | Treatment |
|---|---|
| Fee of a purchase (for EUR or foreign money) | added to acquisition cost |
| Fee of a sale (for EUR or foreign money) | Werbungskosten of the disposal |
| Fee of a swap of two coins | Werbungskosten of the coin given (default) or acquisition cost of the coin received (setting `swapFees`) |
| … paid in EUR | its amount |
| … paid in the coin given (e.g. BTC fee on BTC→ETH) | the fee units are disposed together with the trade, at the same price |
| … paid in the coin received (e.g. BTC fee on XRP→BTC, USD fee on BTC→USD) | fewer units received; they cost their share of what was given, or all of it where the fee is acquisition cost. As a selling cost the fee counts with the other share: what the units kept back cost (bought and paid away at once) |
| … in the coin received and larger than what arrives (also for a derivative's or a prediction's payout) | the arrival is used up, the rest is a fee disposal of coins held before; bought with money and all of it gone: no lot, the money spent is named |
| … paid in a third coin | separate fee disposal (`DE.NETWORK_FEE`) |
| Two fees (a trade linked by hand from two rows) | each as above, from the wallet of its row |
| Network fee for receiving a reward, airdrop, gift, forked coins, cashback | the fee coins are sold (`DE.NETWORK_FEE`); their value is added to the cost of what arrived (Rz. 59 sentence 1, Anschaffungsnebenkosten), the income stays the market value |
| Commission a platform keeps back from a reward it credits, in the same coin | no fee: income, cost and holdings count what arrived (see below) |
| Network fee on an own-wallet transfer | fee disposal (default) or neutral outflow; not deductible. The fee is what did not arrive. More than 1 % of the coins and more than 10 € is far above a usual fee: a payment, a third wallet, a theft, or two rows that are no transfer. A sale needs a transfer to somebody else in return for something (Rz. 54), which nothing shows: these coins leave with their date and cost, not sold, and are asked about (`transfer-loss`; Rz. 90). Answers: it was the fee (sold as such), the coins are somewhere else or lost (`transfer-rest`), no transfer |
| Fee in coins for exchanging foreign money, `trackForeignFiat` off | the exchange stays out, the fee coins are sold (`DE.NETWORK_FEE`) |
| Fee in euros for moving coins (a transfer, a protocol, a gift) | no sale, no cost: said in the explanation, never deducted |
| Fee on a fiat deposit | reduces the fiat balance; not tax-relevant |

What the trade is decides who bears its fee, never the coin the fee is paid in (`jurisdictions/de/fees.ts`).

**The fee of a swap: cost of the sale or of the new coin?** (`DE.23.SWAP_FEES`) A swap is both, a sale and a purchase. The
letter names the transaction fee itself only once where it says how a gain is computed: "Die im Zusammenhang mit der
Veräußerung aufgewendeten Transaktionsgebühren sind als Werbungskosten zu berücksichtigen" (Rz. 59 sentence 2, in the
paragraphs on swaps). Sentence 1 leaves room for the other side: cost of the new coin = market price of what was given
"zuzüglich eventuell gezahlter Anschaffungsnebenkosten", and Rz. 103 gives "Transaktionsgebühren" as the example for both
kinds of cost. It says nothing about one fee that belongs to both sides, about splitting it or about fees paid in crypto.

- Default `swapFees: 'selling-cost'`: closest to the wording. If that sale is tax-free, so is the fee's deduction (Rz. 57).
- Setting `'acquisition-cost'`: the other view, arguable with sentence 1, but it passes over sentence 2. Meant above all for
  users whose earlier years were calculated that way: the fees then already sit in the cost of coins they still hold, and a
  change of method would lose some of them or count them twice. One setting applies to all years.
- NFTs follow the same rule: the gas of buying one with ETH is a cost of selling the ETH (the letter leaves NFTs out, Rz. 5).
  With ETH held for more than a year that gas is lost.

**A commission kept back from a reward** (staking on an exchange: 0.01 ETH credited, 0.002 ETH of it kept by the platform).
What was kept back never reached the user: income, purchase cost and holdings count what arrived (0.008 ETH), no coins are
sold for it. Seen as a fee instead it would be Werbungskosten, and the limit of 256 € compares the *Einkünfte*, the
surplus of receipts over Werbungskosten (§ 22 Nr. 3 S. 2, § 2 Abs. 2 S. 1 Nr. 2 EStG): the same figure. Twelve such rewards
at 2,500 € are 240 € and stay below the limit; 300 € before the commission would not. Only the source knows that the
platform kept it (`Transaction.feeWithheld`, set by whoever reads an exchange's own rows); any other fee on a receipt is
a network fee paid from the user's coins, and the explanation says what to do if it was a commission. Under the 2027
draft (§ 20) Werbungskosten would not be deductible; that what never arrived is no income holds there as well (assumption).

One convention for all transactions: incoming amounts are gross, the fee is deducted separately,
so `balance change = incoming − outgoing − fee`.

## Valuation

What the BMF letter of 06.03.2025 says about sources: a trading platform or a web-based list may give the market price
(Rz. 43; its examples: Börse Stuttgart Digital Exchange, Kraken, Coinbase, Bitpanda; coinmarketcap.com, coingecko.com).
Daily prices (average, a fixed time of day, the close) of one source are accepted "bis auf Weiteres" if documented and
uniform; using different sources or times for cost and proceeds breaks uniformity, corrections of single values do not
(Rz. 91). Changes by hand are fine when marked and reasoned (Rz. 90); every value names its source (Rz. 103); an airdrop
without any market price may count as 0 € (Rz. 69, 73). Valuations under the 2022 letter are not objected to through
2024 (Rz. 106).

The engine looks nothing up: `collectPriceRequests()` lists the coins and moments a calculation needs, the application
answers, and every answer carries its source. What the engine decides is the order in which a value is found:

1. The euro side of the same trade (exact).
2. A foreign-money side × the price of that currency on the day (the ECB's reference rate, if the application follows the
   convention of the tax offices). Of money the ECB publishes no rate of (the rouble since March 2022, the hryvnia, the dirham …:
   `hasReferenceRate`) and the price book does not know either, the next step counts, and the explanation says so.
3. The market price of the coin received, else of the coin given.
4. A token no market quotes: what it can be given back for, known from the deposits and withdrawals in the data
   (`valuation/token-prices.ts`).
5. A value or a price the user states, with a reason (below).
6. Nothing → 0 € and an error issue, never silently.

[Rechenblock](https://rechenblock.de) fills the price book with the ECB's rates, hourly closes of exchanges and, where they
have none, published daily prices, and names pair, method and moment of each.

Every price carries `{ provider, pair, method, at, note }` and appears in the explanation.
A price can also carry a **cross-check** (`check`): the hourly close of the same
coin on the first other exchange that traded in that hour, with the deviation in percent — it does not
change the price (one consistent method, Rz. 91), it reveals an odd candle of a thin market.

**Uncertain price.** More than 5 % apart (and at least 1 € of value; `PRICE_CHECK_TOLERANCE`,
`PRICE_CHECK_MIN_EUR` in `valuation/valuate.ts` — generic, not law) → issue `uncertain-price` with both
prices and the impact of the other one (proceeds, income, or the purchase price of coins sold later).
The user keeps the first price or takes the second (`UserOverrides.priceChoices`, per transaction and
coin), and the choice is named as a correction (Rz. 90). Normal spreads between exchanges stay well below 5 %.

**An old price.** An exchange repeats its last price for every hour without a trade; the price source says since when nobody has traded
(`PriceSource.quietSince`). Where a second exchange traded, the two are compared as above, and the question names the old price as the reason.
Where none did, and nobody had traded for 24 hours or longer (`PRICE_QUIET_MS`, from 1 € of value on — generic, not law) → issue `old-price`. No other
source is taken by itself: sources that change from hour to hour are not the one documented method Rz. 91 asks for. The user keeps the price
(`priceChoices`, "primary"), states another with its reason (`manualPrices`) or names a source for the coin (`priceSources`).

**A price set by hand.** Where no source has a price, or the user has a better one (the exchange's own statement, a
contract note), `UserOverrides.manualPrices` sets one for a coin and an hour, with a reason and optionally the evidence. It counts for every transaction of that coin in that hour, in place of the source; the
valuation step says it was set by the user and why.
Rz. 90 allows changes by hand when they are marked and reasoned; Rz. 91 still asks for one consistent method, so this
is for gaps and documented exceptions, not for picking the convenient price.

**A value entered for a transaction** (`transactionValuesEur`) is that of all that came, or of what left where nothing came. What came back from a protocol
or for a token is worth something for the tax only as far as it is more than went in, so the yield has its share of the value. The fee is no part of it: it is
a sale of its own coins at their own price. Only where nothing but the fee is worth anything (coins moved, given away, put into a protocol) is the value the fee's.

**A price entered by hand far from the market.** A trade entered by hand whose two sides are worth very different amounts
at the market — one at least 3 times the other, the larger at least 10 € (`UNUSUAL_PRICE_RATIO`, `UNUSUAL_PRICE_MIN_EUR` in `checks/rows.ts` — generic, not law) → issue
`unusual-trade-price`; a misplaced decimal point or a coin on the wrong side looks like this. The calculation keeps
the numbers entered; at stake is the gap between the two sides (`may-change`). The user corrects the entry, or
confirms the price: the value of the trade is then the euros paid or received (else what arrived, at the market) as a
`transactionValuesEur` correction (Rz. 90).

**Coins bought or sold for money far from the market.** The money paid is the price, so no market price is needed and none is asked for. Whoever knows
one gives it (`marketPrices`; which trades: `moneyTrades`), and a trade beyond the same bounds raises the same issue. The figures stay as they are in the
data: 1 BTC for 400 € and sold for 40,000 € is a gain of 39,600 € until the user corrects the trade or confirms its numbers (`confirmed`,
`unusual-trade-price`).

**A swap of one stablecoin for another.** Two coins that stand for the same dollar have two market prices a little apart, and both
count: what was given is sold for the market price of what came (Rz. 58 sentence 2), and what came costs the market price of what
was given (Rz. 59). So such a swap gives a small gain or loss, and the difference of the two prices stays in the sum of this sale and
the next. One price for both sides would be simpler, but the letter accepts the price of the coin given only where that of the coin
received cannot be determined (Rz. 58 sentence 3), and here it can. Whoever knows what a swap was worth can state it
(`transactionValuesEur`, Rz. 90).

**A swap whose two sides are worth very different amounts.** The same bounds for a swap of coins from a file or a wallet →
the same issue with other words: the amounts are what happened, so one of the two *prices* is hardly that of these coins — that of
another coin with the same ticker (anybody can name a token), or of a market with next to no trading. It matters because
what was given counts as sold for the market value of what came (Rz. 58) and what came costs that of what was given (Rz. 59): a wrong price
on one side makes a gain or a loss nobody had. A price of another coin is no market price of this one, so none was determined, and
Rz. 58 sentence 3 accepts that of the coin given instead; Rz. 91 allows to correct single values that are wrong because the
source uses the name for something else. Until the user answers, the more reliable coin therefore gives the value of both sides: a
stablecoin with large markets, then BTC, then ETH (`valuation/reliable.ts`, `Issue.sides.counted`). For what came the same value is
the cost (Rz. 59), also where it is the coin given whose price is doubtful. Where neither coin is more reliable, or the user set the
price of one by hand, both prices stay. Either way the assumption is named. The user states what
the swap was worth (`transactionValuesEur`, Rz. 90), or confirms that both prices are right (`confirmed`,
`unusual-trade-price`), and then both count: a coin with a wild price within the hour, a large order in a small market. A swap with a side in
money is not among them: the money is its price (above). Where two exchanges disagree about one of the coins (`uncertain-price`), that is
asked first.

## Anlage SO lines (verified against the official PDFs)

| Item | 2023, 2024 | 2025 |
|---|---|---|
| § 22 Nr. 3 "Ja" (Kz 162/163) | Z. 10 | Z. 14 |
| Einnahmen im Zusammenhang mit Kryptowerten | Z. 11 | Z. 15 |
| Weitere Leistungen: Einnahmen (only what the user entered) | Z. 12, 13 | Z. 16, 17 |
| Summe der Einnahmen (Kz 164/165) | Z. 14 | Z. 18 |
| Werbungskosten zu den Einnahmen (2025: Kz 176/177) | Z. 15 | Z. 19 |
| Einkünfte aus Leistungen | Z. 16 | Z. 20 |
| § 23 Kryptowerte "Ja" (Kz 108/109) | Z. 41 | Z. 45 |
| Bezeichnung / Zeitpunkte | Z. 42 / 43 | Z. 46 / 47 |
| Veräußerungspreis | Z. 44 | Z. 48 |
| Anschaffungskosten | Z. 45 | Z. 49 |
| Werbungskosten | Z. 46 | Z. 50 |
| Gewinn / Verlust | Z. 47 | Z. 51 |
| Andere Wirtschaftsgüter (foreign money, other sales entered): Art / Zeitpunkte | Z. 48 / 49 | Z. 52 / 53 |
| … Veräußerungspreis / Anschaffungskosten / Werbungskosten | Z. 50 / 51 / 52 | Z. 54 / 55 / 56 |
| … Gewinn / Verlust | Z. 53 | Z. 57 |
| Zurechnung (Kz 114/115) = crypto + andere Wirtschaftsgüter | Z. 54 | Z. 58 |
| Weitere Veräußerungen laut gesonderter Aufstellung (Kz 116/117) | Z. 55 | Z. 59 |
| Verzicht auf Verlustrücktrag § 23 (Kz 806/807) | Z. 62 | Z. 66 |

Only the taxable parts (lots held ≤ 1 year) enter these lines. The 2023 form (2023AnlSO131–133) has the
same lines as 2024 (its waiver line names 2022); years until 2022 had no crypto section (sales under "andere Wirtschaftsgüter", income under "Leistungen") and get
no line mapping: the report says where the figures go, without line numbers.

**Crypto and foreign money apart.** Sales of foreign money go into "Andere Wirtschaftsgüter" (the Anleitung 2024 names
"Fremdwährungen" as its example), the attribution line adds both. Crypto sold before it was bought (short sales) stays in
the crypto lines: the Anleitung sends sales before the purchase to the other section, but only of assets that are no
virtual currency. The tax is the same either way: one exemption limit, one sum.

**Other private sales the user entered** (`TaxYearInput.otherPrivateSalesEur`: gold, jewellery) are "Andere Wirtschaftsgüter", too: their
result stands in the result line of that section (2023, 2024: 53; 2025: 57; 2026: 56), together with that of foreign money, and in the
attribution (54; 58), which the form of 2025 calls "Zurechnung der Beträge aus den Zeilen 51 und 57". A year with nothing else has these
lines alone. Only the result is known, so the lines before it (kind, dates, price, cost, expenses) are left to the user's papers, and a
step says so. Land has a section of its own ("Grundstücke und grundstücksgleiche Rechte") with its own attribution; that the amount is no
land is an assumption the line states. The amount is rounded like a loss or gain by itself, in the user's favour.

Line 43 (2025: 47) holds one acquisition and one sale date (date fields, TT.MM.JJJJ). With several disposals the
Anleitung asks for a separate list; the engine names the earliest acquisition and the last sale of the taxable
parts there (the itemised list gives every date), not a word such as "diverse", which a date field does not take.

### Anlage SO 2026

The form (2026AnlSO131–133) has another crypto section: an entry per coin and platform instead of one block for the year, no
line for the result, a line for tax-free sales, and a column for each spouse in every line. The "Ja" lines, the result of the
services, the dates of the crypto sales and the attribution ("Zurechnung") are gone. Years after 2026 use this layout marked
*provisional*.

| Item | 2026 | Kz (person A / B) |
|---|---|---|
| Leistungen im Zusammenhang mit Kryptowerten: Summe der Einnahmen | Z. 14 | 170/171 |
| … Summe der Werbungskosten | Z. 15 | 172/173 |
| Weitere Leistungen: Einnahmen (only what the user entered) | Z. 16, 17 | |
| … Summe / Werbungskosten | Z. 18 / 19 | 164/165, 176/177 |
| Bezeichnung des Kryptowerts / Name der Handelsplattform | Z. 44 / 45 | |
| Summe der Veräußerungspreise | Z. 46 | 190/191 |
| Summe der Anschaffungskosten | Z. 47 | 192/193 |
| Summe der Werbungskosten | Z. 48 | 194/195 |
| Veräußerungspreise außerhalb der Veräußerungsfrist ("ggf. 0", only with entries in 44 to 48) | Z. 49 | 196/197 |
| Andere Wirtschaftsgüter (foreign money, other sales entered): Art / Anschaffung / Veräußerung | Z. 50 / 51 / 52 | |
| … Veräußerungspreis / Anschaffungskosten / Werbungskosten | Z. 53 / 54 / 55 | |
| … Gewinn / Verlust | Z. 56 | 114/115 |
| Weitere Veräußerungen laut gesonderter Aufstellung | Z. 57 | 116/117 |
| Verzicht auf Verlustrücktrag § 23 | Z. 58 | 806/807 |

- **An entry** is a coin and a wallet with at least one taxable part. Lines 46 to 48 hold the taxable parts, line 49 the sale
  prices of what the same coin on the same platform brought after more than a year, or 0. Each amount is rounded by itself.
- **Why line 49:** the help of Mein ELSTER for 2026 gives the reason: to compare the entries with what the platforms report under the KStTG, and
  to avoid questions.
- **Coins sold only after more than a year** get no entry: line 49 is asked for "nur bei Eintragungen in den Zeilen 44 bis 48".
  A step says how much that was; the sales are in the itemised list.
- **Open:** neither the form nor the Anleitung says what the platform is when coins are sold from a wallet of one's own. The
  engine names the wallet and says that the form has no rule for it.
- **Costs of services** are one amount per year in the input (`servicesCostsEur`). With crypto income it stands in line 15,
  and a step says that the part of other services belongs in line 19; with other services alone it stands in line 19.
- What was said beside the attribution line (exemption limit, losses, waiver) stands with the last line of the section.
- **Joint return:** a coin both sold on a platform of the same name is one entry with two columns (`PersonYear.sales.perCoin`).

## Pending legal changes

- **Reform draft (Referentenentwurf) of 30.09.2026** — "Gesetz zur Reform der Besteuerung bestimmter
  Kryptowerte im Privatvermögen". **Status 20.12.2026: not enacted, no cabinet decision.** The cabinet
  dates of 14.10.2026 and 16.12.2026 passed without one, no new date is known (press reports, no official
  source); the federal government gave no timetable (hib 994/2026, BT-Drs. 21/9451). The bill needs Bundesrat consent, so entry into force on
  01.01.2027 (Art. 2) is unrealistic; whether the 31.12.2026 cut-off survives is open.
  Content (verified in the draft PDF):
  - § 20 Abs. 2 S. 1 Nr. 9 EStG-E: gains from selling **Tauschkryptowerte** (MiCAR Art. 3(1) Nr. 5,
    excluding e-money tokens) are capital income, "fristenunabhängig"; § 52 Abs. 28 EStG-E: for
    Tauschkryptowerte "die nach dem 31. Dezember 2026 angeschafft wurden oder zugegangen sind".
    Old holdings keep §§ 22, 23 incl. the one-year rule.
  - § 20 Abs. 1 Nr. 12 EStG-E: income from lending and staking ("Überlassung … und Teilnahme an
    Vorgängen zur Transaktionsverarbeitung") received after 31.12.2026 — also when the staked coins
    are old holdings.
  - § 20 Abs. 4b EStG-E: received for free or for services not covered by Nr. 12 (airdrops,
    bounties) → acquisition cost 0 €, taxed on sale. An ordinance may set valuation and the order of
    disposal; **no ordering rule** for old vs. new holdings in the draft.
  - Loss restrictions §§ 20 Abs. 6, 22 Nr. 3 S. 4, 23 Abs. 3 S. 7 remain; no separate crypto loss pot
    (general § 20 pot); old § 23 losses and new § 20 results do not offset each other.
  - Withholding (§ 43 Abs. 1 S. 1 Nr. 8b, 13; § 44 Abs. 1 S. 4 Nr. 1a EStG-E) by German crypto
    service providers only **from 01.01.2028**; unknown acquisition data → assumed new holding,
    withholding on 50 % of the proceeds. Sparer-Pauschbetrag applies; 25 % + Soli, Günstigerprüfung.

  **Implementation** (`jurisdictions/de/reform.ts`, setting `cryptoReform2027: 'off' | 'draft'`,
  default `off`; flipping `DEFAULT_SETTINGS` is the one-line change once enacted): with `draft`,
  `assessHolding` gives crypto lots acquired on/after the Berlin date 2027-01-01 `regime: 'capital'`
  (no holding-period test, `taxable: false` for § 23, `taxFreeFrom: null`); their gains go into
  `TaxYearReport.capitalIncome.cryptoSales` (the same bucket: loss offset, allowance, flat tax,
  the lines of foreign income of Anlage KAP marked provisional + "draft only"). Staking/interest/mining/masternode
  income from 2027 → `IncomeRecord.regime = 'capital'` (out of § 22 Nr. 3, into `cryptoIncomeEur`);
  bounties from 2027 → free acquisition at 0 € (`neutral.freeReceipt`). FIFO per wallet stays: in a
  chronological queue old lots always leave first. Foreign currency stays § 23. Lots that inherit
  dates (transfers, hard forks, token migrations) keep their old/new status. Planner:
  `taxFreeSchedule` counts new holdings in `capitalAmount` (no unlock date), `simulateSale` reports
  `capitalGainEur` and the year's capital income/tax before and after.
  Not modelled: e-money tokens (e.g. USDC, EURC) would stay under § 23; withholding from 2028;
  the 50 % rule for unknown acquisition data.
- **DAC8 / KStTG:** exchanges report 2026 data to the BZSt by 31.07.2027. That changes no figure.
- **Jahressteuergesetz 2026** of 21.12.2026 (BGBl. 2026 I Nr. 408, in force since 23.12.2026, parts earlier or later) and the act on cash registers and
  tax evasion of the same day (Nr. 412): **no rule and no figure here changes.** Read on 28.12.2026 against every section the rules cite:
  - § 20 EStG: only Abs. 4a Satz 1 (shares exchanged in a merger or the like), which the engine does not calculate. Abs. 1, 2, 4, 6, 9 stay.
  - § 22 EStG: a new Nr. 6 (payments for giving up a usufruct). Nr. 3 with its limit of 256 € stays.
  - § 23 EStG: only Abs. 1 Satz 1 Nr. 1 (a home sold because of a divorce). Nr. 2 and 3 and Abs. 3 stay.
  - § 17 EStG: Abs. 2 Satz 7 is new (conditional parts of a price); Satz 3, cited here, stays. § 52 EStG: Abs. 18b and Abs. 28 stay.
  - AO: none of the sections cited here. New is § 367 Abs. 2c: objections about a question the BFH has decided can be rejected by a general
    ruling. It matters to whoever keeps a notice open because of a pending case (`DE.22.3.LENDING`, `DE.23.LIQUIDATION`).
  - KStTG: § 2 (which providers report) and § 21; the first year stays 2026.
  - The reform of crypto taxation is **not** part of either act.

## Sources

- BMF 06.03.2025: <https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2025-03-06-einzelfragen-kryptowerte-bmf-schreiben.pdf>
- § 23 EStG: <https://www.gesetze-im-internet.de/estg/__23.html> · § 22 EStG: <https://www.gesetze-im-internet.de/estg/__22.html>
- BFH 14.02.2023, IX R 3/22 (crypto = "anderes Wirtschaftsgut"); BFH 11.01.2005, IX R 27/04, BStBl II 2005, 433 (Freigrenze before loss carry-back)
- FIFO over several wallets: BFH IX R 17/26, pending since 18.12.2026 (<https://www.bundesfinanzhof.de/de/anhaengige-verfahren/recherche-aktuelle-verfahren/detail/STAH260900017/>); FG Niedersachsen 25.09.2026, 10 K 165/23, read in the court's notice of 18.11.2026, not in full (<https://www.datev.de/web/de/berufsgruppenuebergreifend/nachrichten/ndsr/steuern/Private-Veraeusserungsgeschaefte-Verkauf-Currency-Token-Bitcoin-Wallets>)
- § 10d EStG: <https://www.gesetze-im-internet.de/estg/__10d.html>
- Anlage SO 2023 (2023AnlSO131–133), 2024 (2024AnlSO131–133, September 2024) and 2025 (2025AnlSO131–133), the official forms of the tax administration; read line by line, the waiver lines last on 2026-12-05
- Anlage SO 2026 (2026AnlSO131–133) and Anlage KAP 2026 (2026AnlKAP051/052): read 2026-12-27 in a print marked "nicht-amtliche Vorlage", because the official PDFs were not out yet; checked against the Anleitung zur Anlage SO 2026 and the help of Mein ELSTER for 2026 (<https://www.elster.de/eportal/helpGlobal?themaGlobal=help_est_ufa_10_2026>). To be compared with the official PDFs once they are at <https://www.formulare-bfinv.de>
- Reform draft 30.09.2026: <https://www.bundesfinanzministerium.de/Content/DE/Gesetzestexte/Gesetze_Gesetzesvorhaben/Abteilungen/Abteilung_IV/21_Legislaturperiode/2026-09-30-Reform-Besteuerung-Kryptowerte-PV/1-Referentenentwurf.pdf>
- Reform status (20.12.2026): hib 994/2026 <https://www.bundestag.de/presse/hib/kurzmeldungen-1243058> ; analyses: <https://kpmg.com/de/de/themen/2026/10/kryptobestrefg.html>, <https://der-betrieb.de/meldungen/referentenentwurf-steuerreform-fuer-tauschkryptowerte/>
- Airdrops without a service: FG Nürnberg 22.01.2025, 3 K 760/22: <https://www.gesetze-bayern.de/Content/Document/Y-300-Z-BECKRS-B-2025-N-7241>
- KStTG: <https://www.gesetze-im-internet.de/ksttg/BJNR1600B0025.html>
- Jahressteuergesetz 2026: <https://www.recht.bund.de/eli/bund/BGBl_1/2026/408>; BGBl. 2026 I Nr. 412: <https://www.recht.bund.de/eli/bund/BGBl_1/2026/412>
- § 20 EStG: <https://www.gesetze-im-internet.de/estg/__20.html> · § 32d: <https://www.gesetze-im-internet.de/estg/__32d.html> · § 52 (Abs. 28 S. 25/26): <https://www.gesetze-im-internet.de/estg/__52.html> · SolZG §§ 3, 4: <https://www.gesetze-im-internet.de/solzg_1995/__4.html>
- Jahressteuergesetz 2024 (BGBl. 2024 I Nr. 387, Art. 3 Nr. 7 c, Nr. 25 e): <https://www.buzer.de/gesetz/16763/index.htm>
- BMF "Einzelfragen zur Abgeltungsteuer" 14.05.2025 (Rz. 9, 21, 36, 46, 47, 118, 119b, 131, 274, 275): <https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Abgeltungsteuer/2025-05-14-einzelfragen-zur-abgeltungsteuer.pdf>
- Not to be cited: FG Baden-Württemberg 29.04.2024, 10 K 1091/23 (CFDs, a bitcoin swap). It is void ("gegenstandslos", BFH 28.03.2025, VIII R 11/24: <https://rewis.io/urteile/urteil/xoy-28-03-2025-viii-r-1124/>); the rule rests on the BMF letter
- Anlage KAP 2024 (2024AnlKAP051) and 2025 (2025AnlKAP051), Anleitung KAP 2024 — the official forms and instructions, read 2026-12-06. The Anleitung 2025 was not found.
- Forced liquidation: BFH 12.11.2024, IX R 6/24 (<https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202520025/>) and BFH 23.07.2019, IX R 28/18 (both read in full 2026-12-23, both about land); pending: BFH VIII R 25/24 (<https://dejure.org/dienste/vernetzung/rechtsprechung?Text=VIII%20R%2025/24>); FG Düsseldorf 28.04.2021, 2 K 2220/20 E (read in full): <https://nrwe.justiz.nrw.de/fgs/duesseldorf/j2021/2_K_2220_20_E_Urteil_20210428.html>
- Margin, liquidity pools (views of the administration 2026): <https://www.iww.de/astw/einkommensteuer/einkommensteuer-ertragsteuerliche-behandlung-bestimmter-kryptowerte-f173010>, <https://www.iww.de/astw/einkommensteuer/einkommensteuer-steuerliche-behandlung-des-liquidity-mining-f175097>; loans: BFH VIII R 58/07 <https://lexetius.com/2010>,6946
- Open questions in the tax administration (margin trading): <https://www.iww.de/astw/sonstige-steuern/noch-offene-fragen-steuerliche-behandlung-von-kryptowerten-f167671>
