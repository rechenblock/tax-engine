# What is covered

For **private individuals resident in Germany** who hold crypto as private assets, tax years 2017 onward. The state of law is
named at the top of [rules-de.md](rules-de.md).

## Calculated

| Area | What happens | Rules, cases |
| --- | --- | --- |
| Buying, selling, swapping, paying | Private sales; first in, first out per wallet; the holding period to the day; fees on the side they belong to | `DE.23.DISPOSAL`, `DE.23.FIFO_PER_WALLET`, `DE.23.HOLDING_PERIOD`, [one queue per wallet](../cases/one-queue-per-wallet/explained.md) |
| Limits and losses of a year | Exemption limits of every year, losses carried back and forward, a waiver, figures from the tax office's notices, other private sales | `DE.23.FREIGRENZE`, `DE.23.LOSS_CARRYOVER`, [a loss carried back](../cases/loss-carried-back-and-forward/explained.md) |
| Rewards | Staking, lending, mining, masternodes, bounties as income at the value on arrival; costs; the coins count as bought that day | `DE.22.3.INCOME`, [rewards of every kind](../cases/rewards-of-every-kind/explained.md) |
| Own wallets | Transfers found by hash, time and amount; purchase date and cost move along; a network fee is a sale of its own | `DE.TRANSFER`, [a transfer](../cases/transfer-keeps-purchase-dates/explained.md) |
| Airdrops, hard forks, gifts, migrations, utility tokens redeemed, lost coins, cashback, pay | Each by its own rule | `DE.AIRDROP`, `DE.HARD_FORK`, `DE.GIFT`, `DE.UTILITY_TOKEN`, `DE.LOST` … |
| Margin and short sales | With real coins: private sales, bought back later or still open | `DE.23.MARGIN`, `DE.23.SHORT_SALE` |
| Loans, collateral, forced liquidations | Borrowing is no purchase, paying back no sale | `DE.LOAN`, `DE.23.LIQUIDATION` |
| Protocols | Liquidity pools, receipt and wrapped tokens, coins locked and returned with a yield | `DE.LIQUIDITY_POOL`, `DE.RECEIPT_TOKEN`, `DE.PROTOCOL` |
| NFTs, token sales with later delivery, prediction markets | Each with its assumptions named | `DE.23.NFT`, `DE.23.TOKEN_SALE`, `DE.PREDICTION` |
| Derivatives | Futures, perpetuals, options, CFDs by their settled results: capital income | `DE.20.DERIVATIVES` |
| Shares and ETFs in token form | Capital income by a token's own purchase and sale | `DE.20.SECURITY_TOKEN` |
| Foreign money | Dollars and other currencies as assets with lots of their own | `DE.FOREIGN_CURRENCY` |
| Moving to Germany | What happened before that day is in no total; purchases keep date and cost | `DE.RESIDENCE` |
| Spouses assessed together | Limits, losses and allowances of two results put together | `DE.JOINT.SALES`, `DE.JOINT.CAPITAL` |
| Lines of the return | Anlage SO and Anlage KAP; lines of a year whose form is not out yet are marked provisional | [`forms.ts`](../src/jurisdictions/de/forms.ts) |
| The 2027 draft | Behind a setting, off by default, because it is no law | `DE.REFORM_2027` |

Every rule with a worked example: [cases/README.md](../cases/README.md#by-rule).

## Around the calculation

- **Questions** (`issues`): what is missing, unusual or a matter of view, rated by what an answer could change in the tax.
- **Range** (`ranges`): the lowest and the highest result other answers could give.
- **Planning**: what a sale today would mean, from when each purchase is tax-free, losses that could be realised.
- **Source of funds** (`traceFunds`): which money and which earlier coins a holding goes back to.
- **Comparison** (`compareOwnFigures`): why another calculation arrives at other figures.

## Not calculated

- **Business assets.** Mining, trading or staking as a business: the engine asks, and calculates it as private.
- **Church tax, the more favourable test (Günstigerprüfung), your tax rate.** The figures are what goes into the forms, not the
  tax bill. The flat tax on capital income is given as an estimate.
- **Average cost.** Allowed by the ministry's letter, deliberately no setting: [decision 5](decisions/0005-fifo-for-cost-and-holding-period.md).
- **Interest on money**, in euros or another currency: the engine asks, and counts what is entered as other capital income. Gains on
  foreign money in an account that bears interest are capital income, too, and not calculated.
- **Derivatives without a settled result** in the data. Shares in token form that are registered shares themselves, whose
  losses count only against share gains.
- **NFT trades with coins on both sides**, several NFTs for several coins, dividends reinvested by a multiplier.
- **Outcome shares of prediction markets as tokens**: only the results of positions.
- **Losses of § 22 Nr. 3 carried to other years**, and the caps of § 10d EStG above one million euros.
- **Of the 2027 draft:** e-money tokens staying under § 23, withholding from 2028, the 50 % rule for unknown purchases.
- **Other countries.** The seam for them exists ([architecture.md](architecture.md#law-and-mechanics)), an implementation does not.

A transaction the engine cannot place is left out, listed and named as such. It is never guessed.

## Left to the application

Reading files of exchanges and wallets, finding prices, storing, forms and documents.
[Rechenblock](https://rechenblock.de) does all of that; the engine only asks for transactions and prices.
