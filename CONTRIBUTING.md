# Contributing

Thank you for looking closer. This project gets better mainly through people who check it, so most of what helps needs no code.

## Without code

- **A figure is wrong:** [report it](https://github.com/rechenblock/tax-engine/issues/new?template=wrong-figure.yml), best with a case
  made in the [playground](https://rechenblock.github.io/tax-engine/).
- **A situation is missing:** [send a case](https://github.com/rechenblock/tax-engine/issues/new?template=case.yml), or a pull request with
  its folder: [docs/cases.md](docs/cases.md).
- **A rule is read wrongly, or a ruling is new:** [tell us](https://github.com/rechenblock/tax-engine/issues/new?template=rule.yml), with the source.
- **A text is unclear or a translation wrong** (German, English, Russian, Turkish): change it in `src/explain/messages*.ts` or
  `src/jurisdictions/de/rules*.ts`, or open an issue.

Looking for something to begin with? [These](https://github.com/rechenblock/tax-engine/labels/good%20first%20issue) are small and described in full,
[these](https://github.com/rechenblock/tax-engine/labels/help%20wanted) need knowledge we lack.

**Never your own data.** Invent the history, or disguise it ([how](docs/cases.md#from-your-own-data)). A date and an amount are enough
to find a wallet on a public blockchain.

German and English are both fine.

## Setting up

Node 22.12 or later (`.nvmrc` has the version we use).

```sh
git clone https://github.com/rechenblock/tax-engine.git && cd tax-engine
npm install
npm test
npm run playground     # http://localhost:5180, changes with the source
npm run check          # everything CI runs
```

[docs/architecture.md](docs/architecture.md) shows where things are, [docs/decisions/](docs/decisions/README.md) why they are so.

## Changing what is calculated

People file tax returns with these figures. A change of a rule, a default, a treatment or a valuation needs:

1. **A source.** A link in the pull request to the statute, a letter of the ministry (BMF) or another official statement, or a ruling,
   and the sentence in it that matters. "Other programs do it this way" is none; articles and commentaries help beside a source,
   not instead of one.
2. **A case** with figures worked out by hand from that source: new, or an existing one whose figures change
   ([docs/cases.md](docs/cases.md)).
3. **The rule** with it: `rules.ts` and its translations, [docs/rules-de.md](docs/rules-de.md), and the explanation the engine gives.

If the point is disputed, the view of the tax administration stays the default and the other one becomes a setting
([decision 6](docs/decisions/0006-disputed-points-are-settings.md)). The maintainer has the last word, and says why.

A check in CI looks for a link to an official source and for a changed case. If your change to the core moves code and no figure, tick
the box that says so in the pull request; the existing cases then have to pass untouched.

Not sure whether it holds? Open an issue first. That costs less than a pull request in the wrong direction.

## Everything else

Speed, tests, tools, documents, the playground: a small pull request with a sentence on why. For something larger, an issue first.

- One matter per pull request. Commit messages say what changes and why, in English.
- `npm run check` passes. After a change of the engine run `npm run cases`, too: it rewrites the explanations of all cases, and their diff
  is the best description of what your change does.
- New behaviour has a test. Tests go only when what they test goes.
- A change users notice has a line in [CHANGELOG.md](CHANGELOG.md) under "Unreleased"; if a figure moves, under "Figures".
- Comments explain why, not what. Names come from the domain: lot, disposal, holding period.

You will usually hear from us within a week.

## Written with an AI agent

Welcome, under the same conditions, and with one more: a person has read it, understands it and answers questions about it. Say in the
pull request that an agent took part. Agents find what they need in [AGENTS.md](AGENTS.md).

Sources are where agents fail most often: open every link and make sure that the ruling exists and says what the pull request claims.

## Your work and other people's

- What you contribute is licensed under [Apache-2.0](LICENSE), like the rest (section 5 of the licence). There is no agreement to sign;
  you keep your copyright.
- Only your own work: no code, texts, test rows or screenshots of other tax programs, nothing copied from commentaries. Statutes,
  official letters and rulings may be quoted.
- No comparisons with other products and no judgements about them, in code, texts or issues.

Be kind: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
