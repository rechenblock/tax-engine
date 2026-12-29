/**
 * What a record says about an id or a name, not what every object has by itself: ids and names come from files, and one of
 * them may be "constructor" or "__proto__". To build a record, collect a Map and use `Object.fromEntries`: an assignment
 * to `record['__proto__']` is lost.
 */
export const entryOf = <V>(record: Readonly<Record<string, V>> | undefined, key: string): V | undefined => (record && Object.hasOwn(record, key) ? record[key] : undefined);
