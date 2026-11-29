/**
 * Role-player prices, shared by the trade desk and the quick memo options
 * (the summer "sign veterans" reply and the deadline memo), so both cost the same.
 */

/** Picks & cap for `points` of role-player depth: dearer at the deadline. */
export function depthBuyCost(points: number, deadline: boolean): number {
  return Math.round(points * (deadline ? 2.5 : 1.7));
}

/** Picks & cap you get back for `points` of depth. */
export function depthSellValue(points: number, deadline: boolean): number {
  return Math.round(points * (deadline ? 1.6 : 1.2));
}
