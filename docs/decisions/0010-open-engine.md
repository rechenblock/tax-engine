# 10. The engine is open, the app around it is not

## Situation

[Rechenblock](https://rechenblock.de) says that every figure can be checked. As long as the calculation was closed, that was true down
to the explanation and no further.

## Decision

The calculation is public under Apache-2.0, with its rules, cases, tests and the reasons behind them. Reading files of exchanges,
prices, blockchain wallets, documents and the app itself stay closed: they decide no tax, and part of what they rest on is not ours
to publish.

The app takes the engine as a published package, in a version everybody can get. It has no copy of its own and no changes beside it.

## Consequences

- What people check here is what calculated their report. The app names the version it uses.
- A change the app needs is made here first, in public.
- Others may build on it, also commercially. The name and logo are not part of the licence.
- The engine has to be usable without the app: hence the table, the command line and the playground.
