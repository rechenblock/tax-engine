# The table of transactions

One row per event, one column per field, nothing guessed. The command line, the playground and the cases read this format,
and `@rechenblock/tax-engine/csv` reads and writes it in code. The file of an exchange has to be brought into this form first;
[Rechenblock](https://rechenblock.de) reads those directly.

```csv
time,wallet,type,in_amount,in_asset,out_amount,out_asset,fee_amount,fee_asset,note
2024-01-10 12:00,Exchange,buy,1,ETH,2200,EUR,2,EUR,
2024-03-01 08:00,Exchange,staking,0.01,ETH,,,,,
2024-04-02 09:15,Exchange,withdrawal,,,0.5,ETH,0.001,ETH,to my own wallet
2024-04-02 09:27,Wallet,deposit,0.5,ETH,,,,,
2024-06-03 18:40,Exchange,sell,1600,EUR,0.5,ETH,1.60,EUR,
```

## Columns

The first seven must be there, in any order; the others may be left out. So that nothing is overlooked silently, these are errors: an
unknown column, a column that is there twice, a cell beyond the last column, a quote that is never closed or has text after it.

| Column | Holds |
| --- | --- |
| `time` | `2024-01-10 12:00` as a clock in Germany showed it (`:30` for seconds, `:30.250` for milliseconds if known); `2024-01-10T11:00:00Z` or with an offset for an exact moment; `2024-01-10` alone counts as noon. Order and summer time: [times](#times) |
| `wallet` | The wallet or the account, by any name; the queue of purchases is kept per name |
| `type` | What happened: [the types](#types) |
| `in_amount`, `in_asset` | What arrived in this wallet |
| `out_amount`, `out_asset` | What left it |
| `fee_amount`, `fee_asset` | The fee, on top of what left or beside what arrived: balance = in − out − fee |
| `value_eur` | The euro value of the event, if it is known better than by a price: the total, not per coin. [What it is the value of](#values) |
| `tx_hash` | The hash of the blockchain transaction. A withdrawal and a deposit with the same hash are one transfer. |
| `protocol` | For coins locked in a protocol: its name, so that what comes back is found |
| `note` | Anything; shown nowhere in the calculation |
| `id` | A name of its own for the row, for corrections and cases to refer to. Without one: `row-1`, `row-2` … |

- **Numbers** have a decimal point and no thousands separators: `1234.56`. They are never negative; the column says the
  direction. A 0 counts as an empty cell; only the euros of a trade may be 0 (coins sold for nothing: `sell`, 0 EUR for 1 BTC).
- **Coins** by their usual ticker, currencies by their code (`EUR`, `USD`, `CNY`, `UAH`). A code that is a coin's ticker as well is the coin (`MNT`, `GEL`, `BOB`). Two coins of the same ticker need two names.
- **Separator:** comma, semicolon or tab, recognised by the header. Cells with one in them stand in double quotes. UTF-8.

### Values

- **What came, or what left where nothing came:** all of it, without the fee, which has its own price. Of 12 ETH that came back from a protocol, 2 of them
  as its yield, the value is that of the 12; the yield has its share.
- **The fee**, where nothing else on the row is worth anything for the tax: coins that are moved, given away, put into a protocol, taken out as they went in.
  The value of the coins moved does not belong there. Two fees of one coin share it; one in another coin has its own price.

### Times

- **Order:** purchases are used up in the order of their times, so keep what the source has, milliseconds too. Coins that came
  at one moment are used up in the order of the table; a row that needs coins another row of that moment brings waits for it. What is finer than a
  millisecond is cut off.
- **End of summer time:** the hour from 2 to 3 comes twice. Without an offset it is the first of the two; for the second write
  `2024-10-27T02:30:00+01:00`.
- **Beginning of summer time:** the hour from 2 to 3 is left out. A time in it is an error: it probably is UTC, so write it with a `Z`.

## Types

The type decides which rule applies, so it matters more than anything else in the row. "In" and "out" say which side it needs.

| Type | Side | Means |
| --- | --- | --- |
| `trade` (also `buy`, `sell`, `swap`) | in and out | Exchanged one asset for another in the same wallet. |
| `token-migration` | in and out | Old token version swapped 1:1 for a new version of the same project. |
| `margin-trade` | in and out | Bought or sold coins on the spot market with borrowed money or borrowed coins (leverage). |
| `liquidation` | in and out, or out | Forced sale: the platform sold coins of yours (collateral of a loan or a margin account) to pay the debt back. The debt paid with them is a loan repaid. |
| `receipt-token` | in and out | Deposited coins and got a receipt or wrapped token for them (aETH, cUSDC, WETH, collateral) — or gave it back for the coins. |
| `liquidity-pool` | in and out | Put coins into a liquidity pool for LP tokens, or gave LP tokens back for coins. |
| `deposit` | in | Assets arrived from outside this wallet (often from one of your other wallets). |
| `non-taxable-in` | in | Non-taxable deposit, typically fiat from your bank account. |
| `airdrop` | in | Received tokens for free, without doing anything for it. |
| `hard-fork` | in | Received new coins because a blockchain split (e.g. BCH from BTC). |
| `staking` | in | Reward for staking (proof of stake). |
| `interest` | in | Interest for lending out assets. |
| `mining` | in | Reward for mining. |
| `masternode` | in | Reward for running a masternode / validator. |
| `bounty` | in | Received tokens in exchange for a (minor) service, e.g. marketing tasks. |
| `cashback` | in | Cashback / rewards for purchases. |
| `income-other` | in | Other income received in crypto. |
| `salary` | in | Wages paid in crypto by an employer (taxed as wages on the payslip). |
| `business-income` | in | Paid in crypto for an invoice of your business or freelance work (taxed as business income). |
| `gift-in` | in | Received assets as a gift. |
| `loan-received` | in | Borrowed assets: they have to be paid back in kind. |
| `defi-withdrawal` | in | Coins came back from a protocol (staking, lending, pool) that gave no token for them. |
| `withdrawal` | out | Assets left this wallet (often to one of your other wallets). |
| `non-taxable-out` | out | Non-taxable withdrawal, typically fiat to your bank account. |
| `payment` | out | Paid for goods or services with crypto. |
| `fee` | out | Standalone network or platform fee. |
| `gift-out` | out | Gave assets away as a gift. |
| `redeemed` | out | Gave a utility token back for the product or service it was issued for (spent as money: a payment). |
| `lost` | out | Assets lost (forgotten keys, theft, scam, …). |
| `loan-repaid` | out | Paid back borrowed assets (with interest, if more than was borrowed). |
| `defi-deposit` | out | Coins locked in a protocol (staking, lending, pool) that gives no token for them. They stay yours. |
| `margin-fee` | out | Interest or fee for borrowed money or coins of a margin position. A second amount goes into the fee columns: both count. |
| `derivative-profit` | in | Realised profit of a derivative or margin position (futures, perpetual, option, CFD) or funding received, paid out in an asset. |
| `derivative-loss` | out | Realised loss of a derivative or margin position or funding paid, settled from your collateral. |
| `derivative-fee` | out | Trading fee for opening or closing a derivative position. |
| `prediction-profit` | in | Realised profit of a prediction-market position (shares on the outcome of an event), paid out in an asset. |
| `prediction-loss` | out | Realised loss of a prediction-market position: the stake lost, settled in an asset. |
| `unsupported` | any | Not calculated; listed as an open point. |

`tax-engine types` prints this list.

**A transfer between your own wallets** is two rows, a `withdrawal` and a `deposit`. They are linked when the hash is the same,
or when the deposit follows within two hours and at least 90 % of the coins arrived, or within two days, at least 99 % arrived
and no other movement fits. A withdrawal without a counterpart is taken
as moved to a wallet of yours that is not in the table; a deposit without one counts as bought at its market value that day.
Both are listed as open points.

**Euros** need rows of their own only if you want their balance to be right: `non-taxable-in` for money paid in,
`non-taxable-out` for money paid out. Without them a negative balance is mentioned, and nothing else changes.

## Prices

```csv
asset,at,eur
ETH,2024-03-01,3100.50
ETH,2024-04-02T07:15:00Z,3050
```

`at` is a German calendar day, or a moment with its zone (`Z` or `+01:00`), which wins over the day. `eur` is the price of one coin in euros. An empty price is
allowed and counts as missing: `tax-engine prices my.csv` writes such a list with exactly the prices a table needs, one per coin
and day. Trades with euros on one side need none, their value is in the row. A day no calendar has and two different prices for one time
are errors.

Prices as JSON: `{ "ETH": { "2024-03-01": "3100.50" } }`.

## Settings, corrections, other figures

What is no transaction goes into a JSON file for `--input`:

```json
{
  "settings": { "lostCoins": "loss" },
  "overrides": { "giftOrigins": { "row-7": [{ "amount": "1", "acquiredDate": "2022-05-10", "costEur": "2000" }] } },
  "taxInputs": { "years": { "2024": { "servicesCostsEur": "80", "otherPrivateSalesEur": "250" } } }
}
```

`settings`: [settings.md](settings.md). `overrides` (corrections and answers) and `taxInputs`: `UserOverrides` and `TaxInputs` in
[`src/types.ts`](../src/types.ts), each field with its meaning. A name that is not known, a value a setting cannot have, a day no calendar has or
an amount that is no number is an error with its place in the file.
