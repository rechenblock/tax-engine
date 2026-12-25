# 4. Amounts are decimal strings, rounded only at the end

## Situation

`0.1 + 0.2` is not `0.3` in floating point, tokens have up to eighteen decimals, and some are held by the billion.

## Decision

Inside, amounts and euros are `Decimal` with 40 digits. In the input and the result they are strings (`"0.00000001"`). Nothing is
rounded before it is shown or written into a form line.

## Consequences

- Balances agree to the last digit with what an exchange shows. A difference is a missing transaction, not noise.
- Results survive JSON, a worker and a database unchanged.
- Whoever uses a result must not turn it into `number` to go on calculating. `Decimal` is exported for that.
- A sum of rounded lines can differ by a cent from the rounded sum. The form lines are made to agree with each other.
