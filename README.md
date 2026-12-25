# Rechenblock Tax Engine

[![CI](https://github.com/rechenblock/tax-engine/actions/workflows/ci.yml/badge.svg)](https://github.com/rechenblock/tax-engine/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/rechenblock/tax-engine?label=version)](https://github.com/rechenblock/tax-engine/releases)
[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)

German crypto tax, calculated and explained: what was sold, which purchase it came from, why it is taxable or not, and
which law says so. It takes a list of transactions with prices and gives the figures of each tax year for private investors
(§ 23, § 22 Nr. 3 and § 20 EStG, Anlage SO and KAP), every one of them with its working.

This is the calculation inside **[Rechenblock](https://rechenblock.de)**, the free crypto tax report that runs in your
browser. The app installs this package like anybody else and has no second calculation of its own. So whoever
wants to know how Rechenblock arrives at a figure can read it here, run it, and prove it wrong.

**[Try it in the browser](https://rechenblock.github.io/tax-engine/)** · [Deutsch](README.de.md) ·
[The rules](docs/rules-de.md) · [What is covered](docs/scope.md) · [Worked examples](cases/README.md)

## What an answer looks like

An old bitcoin on one exchange, a young one on another; the young one is sold ([the case](cases/one-queue-per-wallet/explained.md)):

> - Sold 1 BTC on 2024-06-10 in “Exchange B” for 64,000.00 EUR.
> - Selling or paying with crypto is a private sale (§ 23 EStG). `DE.23.DISPOSAL`
> - The units sold are taken from the oldest purchase still held in “Exchange B” (first in, first out). `DE.23.FIFO_PER_WALLET`
> - Gain = €64,000.00 sale price − €41,000.00 purchase cost − €0.00 fees = €23,000.00. `DE.23.GAIN`
> - Bought 2024-01-10, sold 2024-06-10 (152 days): within the one-year holding period, which ended 2025-01-10 → taxable.
>   `DE.23.HOLDING_PERIOD`

Every step has a kind (fact, rule, calculation, assumption, warning), and every rule an id that leads to its legal basis.
English, German, Russian and Turkish are built in.

## Try it

In the [playground](https://rechenblock.github.io/tax-engine/): pick a case or load a table. Nothing you load leaves the page.

On the command line, with Node 22 or later and a [table of transactions](docs/csv-format.md):

```sh
npx @rechenblock/tax-engine prices my.csv > prices.csv   # the prices it needs: fill in the last column
npx @rechenblock/tax-engine my.csv --prices prices.csv --year 2024
npx @rechenblock/tax-engine rules DE.LOST                # one rule with its sources
```

In code:

```sh
npm install @rechenblock/tax-engine
```

The package is about to appear on npm. Until then the same file comes from the release: put its address
`https://github.com/rechenblock/tax-engine/releases/download/v0.1.0/rechenblock-tax-engine-0.1.0.tgz` in place of the name
(`npx --package=<address> tax-engine …` on the command line).

<!-- examples/minimal.ts -->
```ts
import { calculate, createPriceTable, renderMessage } from '@rechenblock/tax-engine';
import { readTransactions } from '@rechenblock/tax-engine/csv';

const { transactions } = readTransactions(`time,wallet,type,in_amount,in_asset,out_amount,out_asset,id
2023-03-15,Exchange,buy,1,ETH,1500,EUR,first
2024-02-01,Exchange,buy,1,ETH,2100,EUR,second
2024-04-20,Exchange,sell,4500,EUR,1.5,ETH,sale`);

const result = calculate({ transactions, prices: createPriceTable({}) });

const [sale] = result.disposals;
console.log(sale?.taxFreeGainEur, sale?.taxableGainEur); // 1500 450
for (const step of sale?.explanation ?? []) console.log(`[${step.kind}] ${renderMessage(step.message)}`);
```

[docs/integration.md](docs/integration.md) goes on from here: prices, corrections, questions to the user, a year's form
lines. The [playground](playground/) is a complete small application to copy from.

## What it covers

| | |
| --- | --- |
| Private sales, § 23 EStG | sales, swaps, payments; first in, first out per wallet; holding period to the day; exemption limit; losses carried back and forward |
| Other income, § 22 Nr. 3 EStG | staking, lending, mining, bounties; its own exemption limit; costs |
| Capital income, § 20 EStG | futures, perpetuals, shares in token form, interest on money; allowance and losses |
| Harder cases | transfers between own wallets, margin and short sales, loans, liquidity pools, receipt tokens, NFTs, airdrops, hard forks, gifts, liquidations, token sales |
| Tax return | figures per line of Anlage SO and Anlage KAP |
| Around the calculation | open questions with what they could change, planning a sale, source of funds, comparing with other figures |

Limits are listed as openly: [docs/scope.md](docs/scope.md). Where the law is disputed the rule says so, the view of the tax
administration is the default, and the other view is a [setting](docs/settings.md).

What the engine leaves to the application: reading the files of exchanges, looking up prices, storing anything, making
documents. It has no network access, no clock and no randomness, so the same input always gives the same result.

## Check it, question it, add to it

- **A figure looks wrong?** Show it in the playground and press "Make a test case", or open an
  [issue](https://github.com/rechenblock/tax-engine/issues/new/choose). Invented or disguised data, please, never your own.
- **You have a situation nobody has tested?** Two small files make a [case](docs/cases.md): the transactions, and the figures
  they must give. No TypeScript needed.
- **You read the law differently?** The [form for that](https://github.com/rechenblock/tax-engine/issues/new?template=rule.yml)
  asks for the source: a statute, a letter of the ministry, a ruling.
- **You want to change code?** [CONTRIBUTING.md](CONTRIBUTING.md). People and AI agents are equally welcome; agents start at
  [AGENTS.md](AGENTS.md). A change of what is calculated needs a legal basis and a case, whoever sends it.

How we know it is right: the cases, a [second calculation](docs/testing.md) written separately and compared on random
histories, and properties that must hold for any history. How we decided what is right: [docs/decisions/](docs/decisions/README.md).

## Rechenblock, the app

This package calculates. [Rechenblock](https://rechenblock.de) does the rest for you: it reads the exports of exchanges and
the addresses of wallets, finds the prices and names their source, asks about what is unclear and says what each answer
would change, and writes the report for the Finanzamt. It is free, needs no account, and your transactions stay in your
browser. It is in a closed test at the moment (December 2026).

If you use the engine in something of your own, we would like to hear about it in the
[discussions](https://github.com/rechenblock/tax-engine/discussions).

## Not tax advice

The engine applies published rules to the data it is given. Whether the data are complete and a rule fits your situation, it
cannot know. It is no tax advice and gives no guarantee; you are responsible for your return.

## Licence

[Apache-2.0](LICENSE), © 2026 Igor Isaev and the Rechenblock contributors. Free for any use, commercial too. The name and
the logo of Rechenblock are not part of the licence ([NOTICE](NOTICE)).
