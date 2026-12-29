/**
 * One order of ids and names on every computer. `localeCompare` follows the language of the machine ("ä" before or after
 * "z"), and where it decides between two pairs that fit equally well, it would decide a figure.
 */
export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
