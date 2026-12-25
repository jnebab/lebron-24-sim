/** How his trophies are laid out: no three.js in here, because the page needs the height before the scene exists. */

/** How many stand on each shelf, top one first. */
export function rowsOf(n: number): number[] {
  if (n <= 5) return [Math.max(1, n)];
  const rows = n <= 10 ? 2 : Math.ceil(n / 6);
  // The longer rows go below.
  return Array.from({ length: rows }, (_, i) => Math.floor((n + i) / rows));
}

/** CSS pixels for the whole scene. */
export const shelfHeight = (n: number) => (n <= 3 ? 210 : n <= 5 ? 176 : rowsOf(n).length * 142);
