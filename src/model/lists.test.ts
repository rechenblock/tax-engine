import { groupBy, maxOf, minOf, pushTo } from './index.js';
import { describe, expect, it } from 'vitest';

describe('lists', () => {
  it('finds min and max of more values than fit into a call', () => {
    const many = Array.from({ length: 300_000 }, (_, i) => i - 1000);
    expect(minOf(many)).toBe(-1000);
    expect(maxOf(many)).toBe(298_999);
    expect(minOf([], 0)).toBe(0);
    expect(maxOf([])).toBe(-Infinity);
  });

  it('collects lists per key in place', () => {
    const m = new Map<string, number[]>();
    pushTo(m, 'a', 1);
    pushTo(m, 'a', 2);
    pushTo(m, 'b', 3);
    expect([...m]).toEqual([
      ['a', [1, 2]],
      ['b', [3]],
    ]);
  });

  it('groups by a key, in their order', () => {
    expect([...groupBy([3, 1, 4, 1, 5], (n) => (n % 2 ? 'odd' : 'even'))]).toEqual([['odd', [3, 1, 1, 5]], ['even', [4]]]);
  });
});
