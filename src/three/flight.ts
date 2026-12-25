/**
 * The last shot as physics, without three.js: a ball, a rim, a backboard and the pull of the net.
 * Metres and seconds. The middle of the rim is the origin, y is up, the glass is behind it (minus z) and
 * the shooter in front. The same shot always flies the same way, so it can be tested and photographed.
 */

export type V3 = [number, number, number];

export const G = 9.81;
export const BALL_R = 0.12;
/** To the middle of the steel, which is `TUBE` thick */
export const RIM_R = 0.2366;
export const TUBE = 0.009;
/** The front of the glass, and its edges */
export const GLASS_Z = -0.38;
export const GLASS = { left: -0.915, right: 0.915, bottom: -0.15, top: 0.92 };
export const NET_LENGTH = 0.42;

/** Bounce and grip of the ball on steel and on glass */
const STEEL = { bounce: 0.56, grip: 0.45 };
const PANE = { bounce: 0.68, grip: 0.35 };
const STEP = 1 / 1000;
/** A step is stored this often: smooth in slow motion, and small */
const KEEP = 4;

export interface Throw {
  from: V3;
  /** Where the middle of the ball would cross the height of the rim, or touch the glass, with nothing in the way */
  at: V3;
  /** Seconds in the air to that point: longer is higher */
  air: number;
  /** Backspin, in radians a second */
  spin: number;
  /** Fly on for this long after that point */
  after: number;
}

export interface Touch {
  t: number;
  what: 'rim' | 'glass';
  /** How hard, in metres a second */
  hit: number;
  at: V3;
}

export interface Flight {
  /** Seconds between stored steps */
  dt: number;
  time: number;
  /** x, y, z for every step */
  pos: Float32Array;
  /** The way the ball is turned, as a quaternion, for every step */
  rot: Float32Array;
  touches: Touch[];
  /** When the middle of the ball fell through the rim, and how far from the centre of it */
  through: { t: number; off: number } | null;
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The speed that carries a ball from one point to another in this time under gravity. */
export function launch(from: V3, to: V3, air: number): V3 {
  return [(to[0] - from[0]) / air, (to[1] - from[1]) / air + (G * air) / 2, (to[2] - from[2]) / air];
}

/** How wide the net hangs at this height (0 at the rim, 1 at its end). */
export const netRadius = (k: number) => RIM_R - 0.004 - 0.105 * (1 - (1 - k) * (1 - k));

export function fly(shot: Throw): Flight {
  const p: V3 = [...shot.from];
  const v = launch(shot.from, shot.at, shot.air);
  const flat = Math.sqrt(v[0] * v[0] + v[2] * v[2]) || 1;
  // Backspin: the top of the ball comes back towards the shooter.
  const w: V3 = [(-v[2] / flat) * shot.spin, 0, (v[0] / flat) * shot.spin];
  const q: [number, number, number, number] = [0, 0, 0, 1];
  const time = shot.air + shot.after;
  const steps = Math.round(time / STEP);
  const n = Math.floor(steps / KEEP) + 1;
  const pos = new Float32Array(n * 3);
  const rot = new Float32Array(n * 4);
  const touches: Touch[] = [];
  let through: Flight['through'] = null;

  /** A bounce: `out` points from the surface to the ball. Friction turns speed into spin and back, as on a hollow ball. */
  const bounce = (out: V3, deep: number, by: { bounce: number; grip: number }, what: Touch['what'], t: number) => {
    for (let i = 0; i < 3; i++) p[i] += out[i] * deep;
    const into = dot(v, out);
    if (into >= 0) return;
    const push = -(1 + (into < -0.25 ? by.bounce : 0)) * into;
    const last = touches[touches.length - 1];
    if (into < -0.25 && !(last && last.what === what && t - last.t < 0.03)) touches.push({ t, what, hit: -into, at: [p[0] - out[0] * BALL_R, p[1] - out[1] * BALL_R, p[2] - out[2] * BALL_R] });
    const arm: V3 = [-out[0] * BALL_R, -out[1] * BALL_R, -out[2] * BALL_R];
    const turn = cross(w, arm);
    const slip: V3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) slip[i] = v[i] + turn[i] - into * out[i];
    const speed = Math.sqrt(dot(slip, slip));
    for (let i = 0; i < 3; i++) v[i] += out[i] * push;
    if (speed < 1e-6) return;
    // 0.4 of the slip is what it takes to stop it: a hollow ball shares it between speed (2) and spin (3).
    const rub = Math.min(by.grip * push, 0.4 * speed) / speed;
    const kick: V3 = [-slip[0] * rub, -slip[1] * rub, -slip[2] * rub];
    const twist = cross(arm, kick);
    for (let i = 0; i < 3; i++) {
      v[i] += kick[i];
      w[i] += (1.5 * twist[i]) / (BALL_R * BALL_R);
    }
  };

  for (let s = 0; s <= steps; s++) {
    if (s % KEEP === 0) {
      const k = s / KEEP;
      if (k < n) {
        pos.set(p, k * 3);
        rot.set(q, k * 4);
      }
    }
    const t = s * STEP;
    const was = p[1];
    const [x0, z0] = [p[0], p[2]];
    // The exact parabola for this step, so a free flight lands where it was aimed.
    p[0] += v[0] * STEP;
    p[1] += v[1] * STEP - (G * STEP * STEP) / 2;
    p[2] += v[2] * STEP;
    v[1] -= G * STEP;

    if (was > 0 && p[1] <= 0) {
      const k = was / (was - p[1]);
      const off = Math.hypot(x0 + (p[0] - x0) * k, z0 + (p[2] - z0) * k);
      if (off < RIM_R - TUBE) through = { t: t + STEP * k, off };
    } else if (through && was <= 0 && p[1] > 0) through = null;

    // The glass, as a flat pane with a front and edges.
    const gx = Math.min(GLASS.right, Math.max(GLASS.left, p[0]));
    const gy = Math.min(GLASS.top, Math.max(GLASS.bottom, p[1]));
    const gd: V3 = [p[0] - gx, p[1] - gy, p[2] - GLASS_Z];
    const g = Math.sqrt(dot(gd, gd));
    if (g < BALL_R && g > 1e-6) bounce([gd[0] / g, gd[1] / g, gd[2] / g], BALL_R - g, PANE, 'glass', t);

    // The rim: the nearest point on its circle.
    const flatR = Math.sqrt(p[0] * p[0] + p[2] * p[2]);
    if (flatR > 1e-6) {
      const rd: V3 = [p[0] - (p[0] / flatR) * RIM_R, p[1], p[2] - (p[2] / flatR) * RIM_R];
      const r = Math.sqrt(dot(rd, rd));
      if (r < BALL_R + TUBE && r > 1e-6) bounce([rd[0] / r, rd[1] / r, rd[2] / r], BALL_R + TUBE - r, STEEL, 'rim', t);
    }

    // The net slows the ball down and gathers it to the middle.
    if (through && p[1] < 0 && p[1] > -NET_LENGTH - BALL_R * 0.4) {
      const k = Math.min(1, -p[1] / NET_LENGTH);
      const grip = Math.min(1, -p[1] / 0.1);
      v[1] -= v[1] * 8.5 * grip * STEP;
      const room = Math.max(0.004, netRadius(k) - BALL_R);
      const pull = 13 * grip + (flatR > room ? 90 * grip : 0);
      const inward = flatR > room ? (flatR - room) * 2400 * grip * STEP : 0;
      v[0] -= (flatR > 1e-6 ? p[0] / flatR : 0) * inward + v[0] * pull * STEP;
      v[2] -= (flatR > 1e-6 ? p[2] / flatR : 0) * inward + v[2] * pull * STEP;
    }

    // Turn by the spin of this step.
    const [qx, qy, qz, qw] = q;
    const h = STEP / 2;
    q[0] += h * (w[0] * qw + w[1] * qz - w[2] * qy);
    q[1] += h * (w[1] * qw + w[2] * qx - w[0] * qz);
    q[2] += h * (w[2] * qw + w[0] * qy - w[1] * qx);
    q[3] += h * (-w[0] * qx - w[1] * qy - w[2] * qz);
    const len = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    for (let i = 0; i < 4; i++) q[i] /= len;
  }
  return { dt: STEP * KEEP, time, pos, rot, touches, through };
}

/** Where the ball is at a time in the flight. */
export function ballAt(f: Flight, t: number, out: V3 = [0, 0, 0]): V3 {
  const last = f.pos.length / 3 - 1;
  const x = Math.min(last, Math.max(0, t / f.dt));
  const i = Math.min(last - 1, Math.floor(x));
  const k = x - i;
  for (let a = 0; a < 3; a++) out[a] = f.pos[i * 3 + a] + (f.pos[i * 3 + 3 + a] - f.pos[i * 3 + a]) * k;
  return out;
}
