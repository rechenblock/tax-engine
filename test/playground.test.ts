import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomFactor } from '../playground/src/lib/factor.js';

describe('the factor that hides the amounts of a case', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is 0.21 to 2.99, each as often as the others, and never 1', () => {
    let next = 0;
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint16Array) => a.fill(next++) });
    const drawn = Array.from({ length: 65_536 - (65_536 % 278) }, () => randomFactor());
    const times = new Map<string, number>();
    for (const factor of drawn) times.set(factor, (times.get(factor) ?? 0) + 1);
    const hundredths = [...times.keys()].map((factor) => Math.round(Number(factor) * 100)).sort((a, b) => a - b);
    expect([hundredths[0], hundredths.at(-1), hundredths.length, hundredths.includes(100)]).toEqual([21, 299, 278, false]);
    expect(new Set(times.values()).size).toBe(1);
    // of the numbers above the last whole multiple none is taken
    next = 65_536 - 1;
    expect(randomFactor()).toBe('0.21');
  });
});
