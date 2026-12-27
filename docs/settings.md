# Settings

A setting exists where the law is disputed or silent and people file both ways. The default is the view of the tax
administration, or, where it has said nothing, the reading that fits its other statements best. A result made with another
setting says so in its explanations. The reasoning behind each: [rules-de.md](rules-de.md).

```ts
calculate({ transactions, prices, settings: { lostCoins: 'loss' } });
```

| Setting | Default | Other values | What it decides | Rule |
| --- | --- | --- | --- | --- |
| `jurisdiction` | `DE` | – | Whose law. Only Germany today. | |
| `costBasisScope` | `per-wallet` | `universal` | One queue per wallet and coin, or one per coin across all wallets | `DE.23.FIFO_PER_WALLET` |
| `cryptoFeeTreatment` | `disposal` | `neutral` | Whether paying a fee in coins is a sale of those coins | `DE.NETWORK_FEE` |
| `swapFees` | `selling-cost` | `acquisition-cost` | Which side of a swap bears the fee | `DE.23.SWAP_FEES` |
| `trackForeignFiat` | `true` | `false` | Whether dollars and other currencies are assets with gains of their own | `DE.FOREIGN_CURRENCY` |
| `airdropSaleTaxable` | `true` | `false` | Whether selling airdropped coins within a year counts | `DE.AIRDROP` |
| `derivativeLossSettlement` | `disposal` | `neutral` | Whether coins given up for a derivative loss are sold | `DE.20.SETTLEMENT` |
| `cryptoLoans` | `loan` | `market-value` | Whether borrowing and paying back is a loan, or a purchase and a sale | `DE.LOAN` |
| `receiptTokens` | `neutral` | `swap` | Whether getting a receipt or wrapped token is a swap | `DE.RECEIPT_TOKEN` |
| `liquidityPools` | `neutral` | `swap` | The same for the shares of a liquidity pool | `DE.LIQUIDITY_POOL` |
| `lostCoins` | `neutral` | `loss` | Whether lost or stolen coins are a loss | `DE.LOST` |
| `forcedLiquidation` | `disposal` | `neutral` | Whether collateral sold by the platform is a sale of yours | `DE.23.LIQUIDATION` |
| `predictionMarkets` | `private-sale` | `derivative`, `bet` | What the result of a position on an event is | `DE.PREDICTION` |
| `cryptoReform2027` | `off` | `draft` | The planned law for coins bought from 2027. Not enacted. | `DE.REFORM_2027` |

Two settings are no views of the law but how transfers are recognised:

| Setting | Default | What it decides |
| --- | --- | --- |
| `transferMatchWindowMs` | `7200000` | How long after a withdrawal a deposit may arrive to be linked by itself (two hours). Up to 48 hours it is as well if at least 99 % arrived and nothing else fits |
| `transferMinReceivedRatio` | `0.9` | How much of what was sent must arrive; the rest is taken for the network fee |

And two state a fact about the person or a coin and have no default:

| Setting | What it says |
| --- | --- |
| `residentSince` | The day the person moved to Germany (`2024-07-01`); without it, resident throughout. `DE.RESIDENCE` |
| `securityTokens` | Per coin: is it a share or ETF in token form (`{ "TSLAX": true }`)? Without an answer a list of known ones decides. `DE.20.SECURITY_TOKEN` |

A new setting needs what a changed rule needs: a published view, a case that shows both ways, and its line here
([CONTRIBUTING.md](../CONTRIBUTING.md#changing-what-is-calculated)).
