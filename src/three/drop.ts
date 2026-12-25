/**
 * The ball on the title screen, without three.js: it falls in, bounces twice, rolls to the middle and stays.
 * Lengths are in ball radii. It rolls exactly as far as it turns.
 */

/** Real gravity for a ball this size would be 82; a little less gives the eye time to follow it. */
const G = 62;
const HIGH = 7.4;
/** Speed kept at each landing. The third bounce is too small to see and only lets the ball settle. */
const KEPT = [0.41, 0.44, 0.3];
/** Sideways speed in the air, before and after each landing; the last is the roll */
const DRIFT = [1.7, 1.45, 1.3, 1.2];
const BRAKE = 0.95;

interface Hop {
  t: number;
  /** Speed upwards at the start, and how long it lasts */
  up: number;
  long: number;
  x: number;
  drift: number;
}

const hops: Hop[] = [];
{
  let t = Math.sqrt((2 * HIGH) / G);
  let v = G * t;
  hops.push({ t: 0, up: 0, long: t, x: 0, drift: DRIFT[0] });
  KEPT.forEach((k, i) => {
    v *= k;
    hops.push({ t, up: v, long: (2 * v) / G, x: 0, drift: DRIFT[i + 1] });
    t += (2 * v) / G;
  });
}
const last = hops[hops.length - 1];
export const LANDINGS = hops.slice(1).map((h) => h.t);
/** The roll that ends in the middle */
const ROLL_FROM = last.t + last.long;
const ROLL = DRIFT[3] / BRAKE;
/** Everything has come to rest */
export const AT_REST = ROLL_FROM + ROLL;
{
  let x = -(DRIFT[3] * ROLL) / 2;
  for (let i = hops.length - 1; i >= 0; i--) {
    x -= hops[i].drift * hops[i].long;
    hops[i].x = x;
  }
}

export interface Drop {
  /** Sideways from the middle, and the gap under the ball */
  x: number;
  y: number;
  /** How far the ball is turned, as it rolls along x */
  roll: number;
  /** How much flatter the ball is, 0 to about 0.03 */
  squash: number;
}

export function dropAt(t: number): Drop {
  let x = 0;
  let y = 0;
  const now = Math.max(0, t);
  const hop = hops.find((h) => now < h.t + h.long);
  if (hop) {
    const s = now - hop.t;
    x = hop.x + hop.drift * s;
    y = hop.t === 0 ? HIGH - (G * s * s) / 2 : hop.up * s - (G * s * s) / 2;
  } else if (now < AT_REST) {
    const left = AT_REST - now;
    x = (-BRAKE * left * left) / 2;
  }
  let squash = 0;
  LANDINGS.forEach((at, i) => {
    const k = 1 - Math.abs(now - at) / 0.035;
    if (k > 0) squash = Math.max(squash, [0.032, 0.014, 0.005][i] * k * (2 - k));
  });
  return { x, y: Math.max(0, y), roll: -x, squash };
}
