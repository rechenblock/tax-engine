# Examples

Each file runs on its own and is run by the tests.

| File | Shows |
| --- | --- |
| [minimal.ts](minimal.ts) | A table in, a sale with its explanation out |
| [prices.ts](prices.ts) | Asking for the prices a calculation needs and answering from a source of your own |

```sh
npm install && npm run build
npx tsx examples/minimal.ts
```

A whole application, with a file to load, questions to answer and settings to change: [playground/](../playground/README.md).
How the pieces fit together: [docs/integration.md](../docs/integration.md).
