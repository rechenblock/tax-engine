# Playground

<https://rechenblock.github.io/tax-engine/>: the engine in a browser. Pick a case or load a table, change a transaction, a price or a
view of the law, answer what the engine asks, read why each figure is what it is, and turn it into a test case for this repository.

It is also the example of how to build on the engine: a small application that uses the published package and nothing else of this
repository but the cases. Copy what you need (Apache-2.0).

## Where to look

| For | File |
| --- | --- |
| Everything done with the engine: read, ask for prices, calculate | [src/lib/calculate.ts](src/lib/calculate.ts) |
| Showing an explanation, step by step, with its rules | [src/parts/Steps.tsx](src/parts/Steps.tsx) |
| Answering an open question: a change of the input, then calculate again | `OpenPoints` in [src/parts/Result.tsx](src/parts/Result.tsx) |
| Offering disputed points as settings | [src/lib/settings.ts](src/lib/settings.ts) |
| Disguising data before anybody sees it | [src/lib/new-case.ts](src/lib/new-case.ts) |
| Pages for search engines and programs, made from rules and cases | [build/pages.ts](build/pages.ts) |

The steps are explained in [docs/integration.md](../docs/integration.md).

## Working on it

From the root of the repository:

```sh
npm run playground          # http://localhost:5180, follows changes of the engine's source
npm run playground:check    # build, types, and the tests in Chrome
```

- A package of its own with its own lockfile, so that the engine keeps one dependency.
- **Nothing leaves the page.** The built page carries a content security policy with `connect-src 'none'`, and every test fails when a
  request goes elsewhere. No analytics, no fonts from other servers, nothing stored.
- Words are in [src/text.ts](src/text.ts), English and German. The engine's explanations also come in Russian and Turkish.
- Every page is tested for accessibility in light and dark and at the width of a phone.

What it leaves out on purpose: files of exchanges, wallets, looking up prices, the report for the Finanzamt.
[Rechenblock](https://rechenblock.de) does these, on the same engine.
