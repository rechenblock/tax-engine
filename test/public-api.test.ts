import { describe, expect, it } from 'vitest';
import * as cases from '../src/cases/index.js';
import * as csv from '../src/csv/index.js';
import * as engine from '../src/index.js';
import * as model from '../src/model/index.js';
import * as tree from '../src/tree/index.js';

/**
 * What other programs may import. A name that disappears or changes is a breaking change: docs/releasing.md. New names:
 * `npx vitest run test/public-api.test.ts -u`.
 */
describe('the public names', () => {
  it.each(Object.entries({ '@rechenblock/tax-engine': engine, '@rechenblock/tax-engine/model': model, '@rechenblock/tax-engine/csv': csv, '@rechenblock/tax-engine/cases': cases, '@rechenblock/tax-engine/tree': tree }))('%s', (_, module) => {
    expect(Object.keys(module).sort()).toMatchSnapshot();
  });
});
