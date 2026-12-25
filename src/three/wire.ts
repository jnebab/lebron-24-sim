/**
 * Which picture goes with a last possession that has already been decided and saved.
 * One place says what the ball does, and a test holds it against the result card and every story line.
 */
import type { PostGameFull } from '../game/types';
import type { Throw } from './flight';

export type Wire = NonNullable<PostGameFull['wire']>;

export interface Picture {
  id: PictureId;
  /** Nobody gets a shot off when the trap works */
  shot: boolean;
  made: boolean;
  /** Whose shot it is */
  ours: boolean;
  /** How many points go in */
  points: number;
  fly: Throw;
  /** Seconds of flight to show before the ball reaches the rim */
  lead: number;
  /** Slow motion, from and to, in seconds around that moment, and how slow */
  slow: number[];
  /** Metres the camera looks above or below the usual */
  aim: number;
  /** The camera stands on this side: -1 left, 1 right */
  side: number;
}

const swish = { lead: 0.36, slow: [-0.07, 0.27, 0.25], aim: 0 };

export const PICTURES = {
  /** He drives: off the glass and in, or round the rim and off */
  layup: { shot: true, made: true, ours: true, points: 2, fly: { from: [0.75, -0.45, 0.55], at: [0.162, 0.391, -0.26], air: 0.5, spin: 0.879, after: 1.9 }, lead: 0.46, slow: [-0.03, 0.44, 0.42], aim: 0, side: -1 },
  rollsOff: { shot: true, made: false, ours: true, points: 0, fly: { from: [0.75, -0.45, 0.55], at: [0.001, 0.205, -0.26], air: 0.509, spin: -0.185, after: 1.9 }, lead: 0.42, slow: [0, 0.5, 0.45], aim: 0, side: -1 },
  /** The kick to the corner */
  corner: { shot: true, made: true, ours: true, points: 3, fly: { from: [-6.7, -0.5, 0.05], at: [0, 0, 0], air: 1.42, spin: 15, after: 1.9 }, ...swish, side: 1 },
  rattlesOut: { shot: true, made: false, ours: true, points: 0, fly: { from: [-6.7, -0.5, 0.05], at: [0.157, 0, 0.059], air: 1.422, spin: 18.616, after: 1.9 }, lead: 0.4, slow: [-0.07, 0.36, 0.36], aim: 0, side: 1 },
  /** The jumper from fifteen feet */
  pullUp: { shot: true, made: true, ours: true, points: 2, fly: { from: [1.8, -0.35, 4.2], at: [0, 0, 0], air: 1.2, spin: 15, after: 1.9 }, ...swish, side: -1 },
  short: { shot: true, made: false, ours: true, points: 0, fly: { from: [1.8, -0.35, 4.2], at: [-0.02, 0, 0.102], air: 1.197, spin: 13.552, after: 1.9 }, lead: 0.38, slow: [-0.07, 0.3, 0.3], aim: 0, side: -1 },
  backRim: { shot: true, made: false, ours: true, points: 0, fly: { from: [1.8, -0.35, 4.2], at: [-0.015, 0, -0.172], air: 1.089, spin: 11.973, after: 1.9 }, lead: 0.4, slow: [-0.07, 0.32, 0.36], aim: 0, side: -1 },
  /** Their free throws, after you foul on purpose */
  lineGood: { shot: true, made: true, ours: false, points: 1, fly: { from: [0, -0.55, 4.19], at: [0, 0, 0], air: 1.14, spin: 14, after: 1.9 }, ...swish, side: 1 },
  lineMiss: { shot: true, made: false, ours: false, points: 0, fly: { from: [0, -0.55, 4.19], at: [-0.053, 0, -0.166], air: 1.109, spin: 16.007, after: 1.9 }, lead: 0.4, slow: [-0.07, 0.2, 0.42], aim: 0, side: 1 },
  /** You switched: a bad shot that misses, or a basket over the smaller man */
  badShot: { shot: true, made: false, ours: false, points: 0, fly: { from: [-3.4, -0.2, 3.6], at: [0.156, 0, -0.138], air: 0.887, spin: 5.053, after: 1.9 }, lead: 0.4, slow: [-0.07, 0.24, 0.3], aim: 0, side: 1 },
  overTheTop: { shot: true, made: true, ours: false, points: 2, fly: { from: [-2.0, -0.1, 1.7], at: [0, 0, 0], air: 0.96, spin: 12, after: 1.9 }, ...swish, side: 1 },
  /** You trapped: no shot at all, or a three from the man you left */
  loose: { shot: false, made: false, ours: false, points: 0, fly: { from: [-2.5, -1.35, 1.25], at: [0.1, -0.44, 0.62], air: 0.52, spin: -11, after: 1.9 }, lead: 0.2, slow: [-0.2, 0.4, 0.26], aim: -0.2, side: 1 },
  openThree: { shot: true, made: true, ours: false, points: 3, fly: { from: [-4.8, -0.5, 5.4], at: [0, 0, 0], air: 1.46, spin: 15, after: 1.9 }, ...swish, side: 1 },
} satisfies Record<string, { fly: Throw } & Record<Exclude<keyof Picture, 'id' | 'fly'>, unknown>>;

export type PictureId = keyof typeof PICTURES;

const BY_CHOICE: Record<string, [worked: PictureId, failed: PictureId]> = {
  'down:drive': ['layup', 'rollsOff'],
  'down:kick': ['corner', 'rattlesOut'],
  'down:pull': ['pullUp', 'short'],
  'up:foul': ['lineMiss', 'lineGood'],
  'up:switch': ['badShot', 'overTheTop'],
  'up:trap': ['loose', 'openThree'],
};

/** `line` is the id of the story line on the result card: one of them says the jumper hit the back rim, the rest say or allow short. */
export function pictureFor(wire: Wire, line = ''): PictureId | null {
  if (line === 'l-pull-2') return 'backRim';
  return BY_CHOICE[`${wire.kind}:${wire.choice}`]?.[wire.worked ? 0 : 1] ?? null;
}

/**
 * The red lights around the glass come on at zero: with a last shot of yours that goes in, the three "at the horn",
 * and a trap that let them get nothing off (by one: no points were added at the other end).
 */
export function hornFor(id: PictureId, margin: number): boolean {
  const { made, ours } = PICTURES[id];
  return (made && ours) || id === 'openThree' || (id === 'loose' && Math.abs(margin) === 1);
}

export const picture = (id: PictureId): Picture => ({ id, ...PICTURES[id] });

/** Seconds on the screen, from the first frame to the result card */
export const CLIP = 2.4;

/** Turns seconds on the screen into seconds of flight: full speed, slow around the rim, full speed again. */
export function clock(p: Pick<Picture, 'fly' | 'lead' | 'slow'>): (t: number) => number {
  const [a, b, slow] = p.slow;
  const N = 240;
  const at = new Float32Array(N + 1);
  const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  let f = p.fly.air - p.lead;
  for (let i = 0; i <= N; i++) {
    at[i] = f;
    const s = f - p.fly.air;
    const deep = ease((s - a + 0.12) / 0.12) * (1 - ease((s - b) / 0.16));
    f += (CLIP / N) * (1 - (1 - slow) * deep);
  }
  return (t) => {
    const x = (Math.min(CLIP, Math.max(0, t)) / CLIP) * N;
    const i = Math.min(N - 1, Math.floor(x));
    return at[i] + (at[i + 1] - at[i]) * (x - i);
  };
}
