/**
 * The trophy: 24 fins, one for each season, twist up from a dark plinth and hold an open ball made of its seams.
 * About one unit high, standing on y = 0. The shapes are shared by the champions scene and the shelf.
 */
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, LatheGeometry, MeshStandardMaterial, TubeGeometry, Vector2, Vector3 } from 'three';
import { SEAM_A, SEAM_B } from './leather';

export const FINS = 24;
export const BALL_Y = 0.862;
export const BALL_SIZE = 0.148;
export const PLINTH_R = 0.232;
const FOOT = 0.196;
const TWIST = 2.15;

// A touch of its own light: polished gold reflects a dark room as brown, and the gold fins have to stand out from the bronze ones.
export const gold = () => new MeshStandardMaterial({ color: new Color(1, 0.66, 0.27), metalness: 1, roughness: 0.19, vertexColors: true, emissive: new Color(0.6, 0.31, 0.075), emissiveIntensity: 0.11 });
export const bronze = () => new MeshStandardMaterial({ color: new Color(0.23, 0.118, 0.062), metalness: 1, roughness: 0.36, vertexColors: true });
export const stone = () => new MeshStandardMaterial({ color: new Color(0.014, 0.011, 0.01), metalness: 0, roughness: 0.16 });

/** The line a fin follows, as distance from the middle and height, with its width there. */
const LINE = new CatmullRomCurve3(
  [
    [0.172, FOOT - 0.012],
    [0.138, 0.262],
    [0.088, 0.38],
    [0.066, 0.5],
    [0.078, 0.612],
    [0.112, 0.708],
    [0.143, 0.782],
    [0.158, 0.842],
  ].map(([r, y]) => new Vector3(r, y, 0)),
);
const width = (u: number) => (u < 0.5 ? 0.078 - 0.076 * u : 0.04 - 0.05 * (u - 0.5)) * Math.min(1, Math.sqrt((1 - u) * 14 + 0.015));
const thick = (u: number) => (0.0125 - 0.004 * u) * Math.min(1, Math.sqrt((1 - u) * 10 + 0.02));

/** One fin, at angle 0; the others are the same one turned. `along` and `round` set how fine it is. */
export function finGeometry(along: number, round: number): BufferGeometry {
  const at = (u: number) => {
    const p = LINE.getPoint(u);
    const a = TWIST * (u * u * (3 - 2 * u) * 0.35 + u * 0.65);
    return { r: p.x, y: p.y, a };
  };
  const on = (u: number) => {
    const { r, y, a } = at(u);
    return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  };
  const pos: number[] = [];
  const tint: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= along; i++) {
    const u = i / along;
    const c = on(u);
    const t = on(Math.min(1, u + 0.004)).sub(on(Math.max(0, u - 0.004))).normalize();
    const { a } = at(u);
    // Across the fin points outwards, square to the way it runs.
    const w = new Vector3(Math.cos(a), 0, Math.sin(a));
    w.addScaledVector(t, -w.dot(t)).normalize();
    const b = new Vector3().crossVectors(t, w);
    for (let j = 0; j < round; j++) {
      const v = (j / round) * Math.PI * 2;
      const cw = Math.cos(v);
      const sw = Math.sin(v);
      const p = c
        .clone()
        .addScaledVector(w, (cw * width(u)) / 2)
        .addScaledVector(b, (Math.sign(sw) * Math.pow(Math.abs(sw), 0.8) * thick(u)) / 2);
      pos.push(p.x, p.y, p.z);
      // Light does not reach the inside of the trophy or the foot of the fins; reflections alone would not show that.
      const deep = 0.16 + 0.84 * Math.pow((cw + 1) / 2, 0.6);
      const foot = Math.min(1, 0.35 + u * 6);
      const s = Math.min(1, deep + Math.max(0, u - 0.75) * 3) * foot;
      tint.push(s, s, s);
      if (i < along) {
        const n = (j + 1) % round;
        const [p0, p1, p2, p3] = [i * round + j, i * round + n, (i + 1) * round + j, (i + 1) * round + n];
        index.push(p0, p2, p1, p1, p2, p3);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(tint), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Joins geometries that have a position, a normal, an index and maybe a colour (white if not). */
export function join(all: BufferGeometry[]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (const g of all) {
    const base = pos.length / 3;
    const p = g.attributes.position;
    const c = g.attributes.color;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i));
      if (c) col.push(c.getX(i), c.getY(i), c.getZ(i));
      else col.push(1, 1, 1);
    }
    for (let i = 0; i < g.index!.count; i++) index.push(base + g.index!.getX(i));
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  out.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  out.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  out.setIndex(index);
  return out;
}

/** The open ball: the seams of the title screen's ball, as rounded wire. */
export function seamBall(around: number, tube: number): BufferGeometry {
  const ring = (f: (a: number) => [number, number, number]) => {
    const pts = Array.from({ length: 48 }, (_, i) => new Vector3(...f((i / 48) * Math.PI * 2)).multiplyScalar(BALL_SIZE));
    return new TubeGeometry(new CatmullRomCurve3(pts, true), around, 0.0088, tube, true);
  };
  const curve = (side: number) =>
    ring((a) => {
      // On the ball x² + y² + z² = 1 and x² = A² + B y², walked round by angle in the (y, z) plane.
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const r2 = (1 - SEAM_A * SEAM_A) / (1 + SEAM_B * c * c);
      const r = Math.sqrt(r2);
      return [side * Math.sqrt(SEAM_A * SEAM_A + SEAM_B * r2 * c * c), r * c, r * s];
    });
  const g = join([ring((a) => [0, Math.cos(a), Math.sin(a)]), ring((a) => [Math.cos(a), 0, Math.sin(a)]), curve(1), curve(-1)]);
  g.rotateX(0.42);
  g.rotateZ(-0.36);
  g.translate(0, BALL_Y, 0);
  return g;
}

export function plinthGeometry(around: number): BufferGeometry {
  return new LatheGeometry(
    [
      [0.262, 0],
      [0.266, 0.004],
      [0.266, 0.032],
      [0.262, 0.037],
      [0.24, 0.042],
      [PLINTH_R, 0.05],
      [PLINTH_R, 0.05],
      [PLINTH_R, 0.168],
      [PLINTH_R, 0.168],
      [PLINTH_R - 0.004, 0.175],
      [0.212, 0.182],
      [0.212, 0.182],
      [0.001, 0.186],
    ].map(([r, y]) => new Vector2(r, y)),
    around,
  );
}

/** Two thin gold lines: where the fins stand, and around the foot of the plinth. */
export function ringGeometry(around: number): BufferGeometry {
  const ring = (r: number, y: number, w: number, h: number) =>
    new LatheGeometry(
      [
        [r - w, y],
        [r, y],
        [r + w * 0.4, y + h * 0.5],
        [r, y + h],
        [r - w, y + h],
      ].map(([a, b]) => new Vector2(a, b)),
      around,
    );
  return join([ring(0.205, 0.181, 0.03, 0.012), ring(0.2505, 0.036, 0.02, 0.009)]);
}
