# Changelog

What changed for people who use the engine. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), with one more
section: **Figures** says which results change, for whom and by which rule. What a version number promises:
[docs/releasing.md](docs/releasing.md).

## Unreleased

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
