# 1. The engine only calculates

## Situation

A tax figure must come out the same today, in ten years, in a browser and on a server, or it cannot be checked. Prices are the
largest temptation to do otherwise: looking one up inside the calculation would be convenient.

## Decision

`calculate()` is a pure function. It has no network, no clock, no randomness and no storage. Prices come in through a `PriceBook`;
`collectPriceRequests()` runs the calculation without prices and returns the coins and moments it would have asked for.

## Consequences

- The same input gives the same bytes. Tests need no network, and a result can be kept as proof.
- The application decides where prices come from and what it tells whom. Each answer carries its source, and the explanation shows it.
- "Today" is a parameter wherever a plan needs it.
- ESLint and `test/purity.test.ts` hold it in place.
