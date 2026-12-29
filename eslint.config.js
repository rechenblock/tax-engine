import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import ts from 'typescript-eslint';

/** What the engine must not know: a result depends on what it is given and on nothing else (docs/architecture.md). */
const IMPURE = [
  { selector: "MemberExpression[object.name='Date'][property.name='now']", message: 'The engine has no clock: take the time as an argument.' },
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'The engine has no clock: take the time as an argument.' },
  { selector: "MemberExpression[object.name='Math'][property.name='random']", message: 'The engine is deterministic.' },
  { selector: "MemberExpression[property.name='localeCompare']", message: 'The order would follow the language of the computer: byText (model/order.ts).' },
];
const OUTSIDE = ['fetch', 'process', 'console', 'localStorage', 'indexedDB', 'window', 'document', 'crypto', 'setTimeout', 'setInterval', 'performance'];

export default defineConfig(
  globalIgnores(['dist', 'coverage', 'playground/dist']),
  js.configs.recommended,
  ts.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      // the types say what is meant; an index the code has just checked is no danger
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },
  { files: ['**/*.{js,mjs}'], languageOptions: { globals: { process: 'readonly', URL: 'readonly', console: 'readonly' } } },
  {
    // the engine is pure: no clock, no chance, no network, no storage, no platform
    files: ['src/**/*.ts'],
    ignores: ['src/cli/**', 'src/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...IMPURE],
      'no-restricted-globals': ['error', ...OUTSIDE.map((name) => ({ name, message: 'The engine only calculates; the application does the rest.' }))],
      'no-restricted-imports': ['error', { patterns: [{ regex: '^(?!\\.|decimal\\.js$)', message: 'decimal.js is the only dependency.' }] }],
    },
  },
  {
    // law lives in jurisdictions/de; generic code asks the Jurisdiction interface
    files: ['src/{checks,compare,funds,impact,lots,mechanics,model,planning,prepare,valuation}/**/*.ts', 'src/engine.ts', 'src/corrections.ts', 'src/securities.ts', 'src/price-requests.ts'],
    ignores: ['src/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: 'jurisdictions/de(/|$)', message: 'German law is asked through the Jurisdiction interface (jurisdictions/types.ts).' },
            { regex: '^(?!\\.|decimal\\.js$)', message: 'decimal.js is the only dependency.' },
          ],
        },
      ],
    },
  },
  {
    // a rule cited there is one of the catalogue: jurisdictions/de/step.ts checks it, the general step takes any text
    files: ['src/jurisdictions/de/**/*.ts'],
    ignores: ['src/**/*.test.ts', 'src/jurisdictions/de/step.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: 'explain/explanation', importNames: ['step'], message: 'Use ./step.js: it knows the rules of the catalogue.' },
            { regex: '^(?!\\.|decimal\\.js$)', message: 'decimal.js is the only dependency.' },
          ],
        },
      ],
    },
  },
);
