/**
 * Smallest / largest of many numbers. `Math.min(...xs)` passes every value as an
 * argument and overflows the call stack beyond roughly 100,000 values — a large
 * history has more ledger entries than that.
 */
export function minOf(xs: Iterable<number>, empty = Infinity): number {
  let m = Infinity;
  for (const x of xs) if (x < m) m = x;
  return m === Infinity ? empty : m;
}

export function maxOf(xs: Iterable<number>, empty = -Infinity): number {
  let m = -Infinity;
  for (const x of xs) if (x > m) m = x;
  return m === -Infinity ? empty : m;
}

/** Adds `value` to the list under `key` (in place — rebuilding the list each time is quadratic). */
export function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** The items by what `keyOf` says, in their order; once instead of a `filter` per key, which is quadratic. */
export function groupBy<K, V>(items: Iterable<V>, keyOf: (item: V) => K): Map<K, V[]> {
  const groups = new Map<K, V[]>();
  for (const item of items) pushTo(groups, keyOf(item), item);
  return groups;
}
