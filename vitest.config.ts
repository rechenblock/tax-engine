import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = fileURLToPath(new URL('src', import.meta.url));

export default defineConfig({
  // examples/ import the package by its name
  resolve: { alias: [{ find: /^@rechenblock\/tax-engine$/, replacement: `${src}/index.ts` }, { find: /^@rechenblock\/tax-engine\/(\w+)$/, replacement: `${src}/$1/index.ts` }] },
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // hundreds of random histories in one test: more than the usual five seconds on a slow computer that also counts coverage
    testTimeout: 120_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/cli/main.ts'],
      reporter: ['text-summary', 'html', 'json-summary'],
      reportsDirectory: 'coverage',
      // the wording (explain/) is held by the compiler and test/languages.test.ts; everything that calculates by this
      thresholds: {
        'src/!(explain)/**': { lines: 95, functions: 90, branches: 88 },
        'src/*.ts': { lines: 95, functions: 90, branches: 92 },
      },
    },
  },
});
