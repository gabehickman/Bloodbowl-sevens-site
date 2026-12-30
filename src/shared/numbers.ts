/**
 * Shirt numbers. A player's number is text of one or two digits, so 0 and 00 are both valid and different;
 * it is only a label: everything links to the player by their internal id, so names and numbers can change freely.
 */

/** Shirt numbers are one or two digits; "0" and "00" both count, and differ from each other. */
export const SHIRT_NUMBER = /^\d{1,2}$/;
/** A shirt number as typed or as saved by older versions (which stored plain integers). */
export const shirtNumber = (n: unknown): string => (typeof n === 'number' && Number.isFinite(n) ? String(Math.trunc(n)) : String(n ?? '').trim());
/** Orders shirt numbers by value, then 0 before 00 (and 7 before 07). */
export function compareNumbers(a: string | number, b: string | number): number {
  const x = shirtNumber(a), y = shirtNumber(b);
  return (Number(x) || 0) - (Number(y) || 0) || x.length - y.length || x.localeCompare(y);
}
