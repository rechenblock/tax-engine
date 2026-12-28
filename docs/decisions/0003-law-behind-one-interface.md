# 3. Law stands behind one interface

## Situation

In a crypto tax program, what happened (coins left a queue) and what it means (taxable, from which day not) grow together quickly.
Then a changed law is a search through everything, and nobody can check the law in one place.

## Decision

Everything that is German law is in `src/jurisdictions/de/`. The mechanics ask through `Jurisdiction` and know no country.
Limits and form lines are tables per year with their sources (`thresholds.ts`, `forms.ts`), not conditions in the code.

## Consequences

- Somebody who knows the law and little TypeScript has one folder to read.
- A new year is usually two rows in two tables.
- Another country is possible without touching the mechanics. Until somebody writes one, the interface is shaped by one country
  only and will change when the second comes.
- ESLint refuses the import that would break it.
