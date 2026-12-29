import { afterEach, describe, expect, it, vi } from 'vitest';
import { listCases, readCase } from '../scripts/case-files.js';
import { runCase } from '../src/cases/index.js';

/** ESLint keeps clocks, chance and the network out of the source; this proves it while the engine runs. */
describe('the engine is pure', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks no clock, no chance, no network and no language, and gives the same result every time', () => {
    const cases = listCases().map(readCase);
    const calculate = () => cases.map(({ taxCase, csv }) => JSON.stringify(runCase(taxCase, csv).runs.map((r) => r.result)));
    const before = calculate();
    const asked: string[] = [];
    const spy = (name: string) => () => {
      asked.push(name);
      throw new Error(`the engine asked for ${name}`);
    };
    vi.spyOn(Date, 'now').mockImplementation(spy('the time'));
    vi.spyOn(Math, 'random').mockImplementation(spy('a random number'));
    vi.spyOn(globalThis, 'fetch').mockImplementation(spy('the network'));
    vi.spyOn(String.prototype, 'localeCompare').mockImplementation(spy('the language of the computer'));
    const after = calculate();
    expect(asked).toEqual([]);
    expect(after).toEqual(before);
  });
});
