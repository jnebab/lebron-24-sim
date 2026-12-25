/**
 * The cord net, without three.js: knots joined by cords, hung on twelve hooks, pushed out of the way by the ball.
 * It is worked out once for the whole flight and stored, so any moment can be drawn (or drawn slowly).
 */
import { BALL_R, GLASS_Z, NET_LENGTH, RIM_R, TUBE, ballAt, netRadius, type Flight, type V3 } from './flight';

export const HOOKS = 12;
export const ROWS = 8;
export const KNOTS = HOOKS * ROWS;
/** Half the thickness of a cord */
export const CORD = 0.0034;

const STEP = 1 / 240;
const KEEP = 2;
const PASSES = 9;
const HOME = 0.0014;

/** Pairs of knots joined by a cord: every knot to the two below it. */
export const CORDS: [number, number][] = [];
for (let j = 0; j < ROWS - 1; j++)
  for (let i = 0; i < HOOKS; i++) {
    const a = j * HOOKS + i;
    const side = j % 2 ? (i + 1) % HOOKS : (i + HOOKS - 1) % HOOKS;
    CORDS.push([a, (j + 1) * HOOKS + i], [a, (j + 1) * HOOKS + side]);
  }

export interface Swing {
  dt: number;
  /** x, y, z of every knot, step after step */
  pos: Float32Array;
  steps: number;
}

/** How far the rim is bent down on its hinge, in radians: a spring that a hit sets ringing. */
export function rimBend(f: Flight, t: number): number {
  let a = 0;
  for (const h of f.touches) {
    const s = t - h.t;
    if (h.what === 'rim' && s > 0 && s < 1.2) a += h.hit * 0.0052 * Math.exp(-6.5 * s) * Math.sin(52 * s);
  }
  return a;
}

function hang(): Float32Array {
  const p = new Float32Array(KNOTS * 3);
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < HOOKS; i++) {
      const a = ((i + (j % 2 ? 0.5 : 0)) / HOOKS) * Math.PI * 2;
      const k = j / (ROWS - 1);
      const r = netRadius(k);
      p.set([Math.cos(a) * r, -TUBE - k * NET_LENGTH, Math.sin(a) * r], (j * HOOKS + i) * 3);
    }
  return p;
}

const rest = hang();
const lengths = CORDS.map(([a, b]) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]));

/** The least two neighbours in a row may be apart */
const apart = Array.from({ length: ROWS }, (_, j) => 2 * netRadius(j / (ROWS - 1)) * Math.sin(Math.PI / HOOKS) * 0.72);

/** Offsets of the knots left and right in the same row */
const sides = (n: number): [number, number] => {
  const row = n - (n % HOOKS);
  return [(row + ((n + HOOKS - 1) % HOOKS)) * 3, (row + ((n + 1) % HOOKS)) * 3];
};
const FOLD = ((2 * NET_LENGTH) / (ROWS - 1)) * 0.8;
const speed = new Float32Array(KNOTS * 3);

export function swing(f: Flight): Swing {
  const p = rest.slice();
  const old = rest.slice();
  const settle = Math.round(0.8 / STEP);
  const total = Math.round(f.time / STEP);
  const steps = Math.floor(total / KEEP) + 1;
  const pos = new Float32Array(steps * KNOTS * 3);
  const ball: V3 = [0, 0, 0];
  const was: V3 = [0, 0, 0];
  // Cords run straight between knots, so the knots stay a little further out for the cords to clear the leather.
  const reach = BALL_R + CORD + 0.0065;

  for (let s = -settle; s <= total; s++) {
    const t = Math.max(0, s * STEP);
    if (s >= 0 && s % KEEP === 0) pos.set(p, (s / KEEP) * KNOTS * 3);
    was[0] = ball[0];
    was[1] = ball[1];
    was[2] = ball[2];
    ballAt(f, t, ball);
    const keep = s < 0 ? 0.97 : 0.9935;
    for (let i = 0; i < KNOTS * 3; i++) speed[i] = p[i] - old[i];
    for (let n = HOOKS; n < KNOTS; n++) {
      const i = n * 3;
      const [l, r] = sides(n);
      for (let a = 0; a < 3; a++) {
        // Neighbours share some of their speed: a cord net moves in waves, not one knot at a time.
        const v = (speed[i + a] * 0.76 + (speed[l + a] + speed[r + a]) * 0.12) * keep;
        old[i + a] = p[i + a];
        // A little memory of the way it hangs, so it comes back to that instead of a tangle.
        p[i + a] += v + (rest[i + a] - p[i + a]) * HOME;
      }
      p[i + 1] -= 9.81 * STEP * STEP;
    }
    // The hooks move with the rim.
    const bend = rimBend(f, t);
    for (let n = 0; n < HOOKS; n++) p[n * 3 + 1] = rest[n * 3 + 1] - bend * (rest[n * 3 + 2] - GLASS_Z);

    const near = s >= 0 && ball[1] < BALL_R + 0.05 && ball[1] > -NET_LENGTH - 0.3 && Math.hypot(ball[0], ball[2]) < RIM_R + BALL_R + 0.05;
    for (let pass = 0; pass < PASSES; pass++) {
      for (let c = 0; c < CORDS.length; c++) {
        const [na, nb] = CORDS[c];
        const a = na * 3;
        const b = nb * 3;
        const dx = p[b] - p[a];
        const dy = p[b + 1] - p[a + 1];
        const dz = p[b + 2] - p[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const off = (d - lengths[c]) / d;
        // A cord pulls hard and hardly pushes: it goes slack instead.
        const k = off > 0 ? 0.5 : 0.22;
        const hook = na < HOOKS;
        const ka = hook ? 0 : k * off;
        const kb = (hook ? 2 : 1) * k * off;
        p[a] += dx * ka;
        p[a + 1] += dy * ka;
        p[a + 2] += dz * ka;
        p[b] -= dx * kb;
        p[b + 1] -= dy * kb;
        p[b + 2] -= dz * kb;
      }
      // Two rows down is never much closer than it hangs: the net may swing up, but does not fold into itself.
      for (let n = 0; n < KNOTS - 2 * HOOKS; n++) {
        const i = n * 3;
        const o = (n + 2 * HOOKS) * 3;
        const dx = p[o] - p[i];
        const dy = p[o + 1] - p[i + 1];
        const dz = p[o + 2] - p[i + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        if (d >= FOLD) continue;
        const k = ((FOLD - d) / d) * 0.5;
        p[o] += dx * k;
        p[o + 1] += dy * k;
        p[o + 2] += dz * k;
      }
      // Neighbours never trade places: that is what would leave a tangle behind.
      for (let n = HOOKS; n < KNOTS; n++) {
        const i = n * 3;
        const o = sides(n)[1];
        const dx = p[o] - p[i];
        const dy = p[o + 1] - p[i + 1];
        const dz = p[o + 2] - p[i + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const least = apart[Math.floor(n / HOOKS)];
        if (d >= least) continue;
        const k = ((least - d) / d) * 0.25;
        p[i] -= dx * k;
        p[i + 1] -= dy * k;
        p[i + 2] -= dz * k;
        p[o] += dx * k;
        p[o + 1] += dy * k;
        p[o + 2] += dz * k;
      }
      if (!near) continue;
      for (let n = HOOKS; n < KNOTS; n++) {
        const i = n * 3;
        const dx = p[i] - ball[0];
        const dy = p[i + 1] - ball[1];
        const dz = p[i + 2] - ball[2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= reach || d < 1e-6) continue;
        // Out of the ball, leaning towards the side of the net this knot belongs to, so that none slips behind the ball.
        const lean = (0.4 * (reach - d)) / Math.hypot(rest[i], rest[i + 2]);
        const ox = dx + rest[i] * lean;
        const oz = dz + rest[i + 2] * lean;
        const push = reach / (Math.sqrt(ox * ox + dy * dy + oz * oz) || 1e-6);
        p[i] = ball[0] + ox * push;
        p[i + 1] = ball[1] + dy * push;
        p[i + 2] = ball[2] + oz * push;
        // Leather grips cord: the net is dragged along with the ball, and snaps back when it lets go.
        if (pass === PASSES - 1) for (let a = 0; a < 3; a++) old[i + a] = p[i + a] - (ball[a] - was[a]) * 0.7;
      }
    }
  }
  return { dt: STEP * KEEP, pos, steps };
}

/** Every knot at a time in the flight, written to `out`. */
export function netAt(s: Swing, t: number, out: Float32Array): void {
  const x = Math.min(s.steps - 1.001, Math.max(0, t / s.dt));
  const i = Math.floor(x);
  const k = x - i;
  const n = KNOTS * 3;
  for (let a = 0; a < n; a++) out[a] = s.pos[i * n + a] + (s.pos[(i + 1) * n + a] - s.pos[i * n + a]) * k;
}
