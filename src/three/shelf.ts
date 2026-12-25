/** The trophy shelf: one trophy for every title, its season on the edge of the shelf, seen by a camera that drifts. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  type Object3D,
} from 'three';
import { SERIF } from './champions';
import { ballMesh } from './leather';
import { arena, lamps, spot } from './light';
import { rowsOf } from './rows';
import type { Make } from './stage';
import { FINS, bronze, finGeometry, gold, plinthGeometry, ringGeometry, seamBall, stone } from './trophy';

export interface ShelfProps {
  /** Oldest first: the season (0 to 23) and what is written under it */
  titles: { season: number; label: string }[];
}

const DEEP = 0.34;
const THICK = 0.15;
/** From the top of one shelf to the top of the next */
const STEP = 1.42;
const LONG = 14;

function wood(dark: boolean): MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = dark ? '#3f2a1c' : '#553a27';
  g.fillRect(0, 0, 1024, 256);
  // Long, nearly straight grain; the numbers only have to look unplanned.
  for (let i = 0; i < 420; i++) {
    const a = Math.sin(i * 12.9898) * 43758.5453;
    const r = a - Math.floor(a);
    const b = Math.sin(i * 78.233) * 12543.123;
    const s = b - Math.floor(b);
    g.strokeStyle = r > 0.45 ? `rgba(24,11,4,${0.05 + 0.16 * s})` : `rgba(214,150,92,${0.03 + 0.08 * s})`;
    g.lineWidth = 0.4 + 1.8 * r * s;
    const y = r * 256;
    const x = s * 1024;
    const w = 220 + 700 * r;
    g.beginPath();
    g.moveTo(x - w / 2, y);
    g.bezierCurveTo(x - w / 5, y + 5 * (s - 0.5), x + w / 5, y - 5 * (r - 0.5), x + w / 2, y + 3 * (s - 0.5));
    g.stroke();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;
  return new MeshStandardMaterial({ map, roughness: 0.46, metalness: 0 });
}

/** A plank along x with rounded front edges, its top at y = 0. */
function plank(): BufferGeometry {
  const e = 0.022;
  const edge: [number, number, number, number][] = [];
  const add = (z: number, y: number, nz: number, ny: number) => edge.push([z, y, nz, ny]);
  add(-DEEP, 0, 0, 1);
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * (Math.PI / 2);
    add(DEEP - e + Math.sin(a) * e, -e + Math.cos(a) * e, Math.sin(a), Math.cos(a));
  }
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * (Math.PI / 2);
    add(DEEP - e + Math.cos(a) * e, -THICK + e - Math.sin(a) * e, Math.cos(a), -Math.sin(a));
  }
  add(-DEEP, -THICK, 0, -1);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  let run = 0;
  edge.forEach(([z, y, nz, ny], i) => {
    if (i) run += Math.hypot(z - edge[i - 1][0], y - edge[i - 1][1]);
    for (const x of [-LONG / 2, LONG / 2]) {
      pos.push(x, y, z);
      nor.push(0, ny, nz);
      uv.push(x / 2.6, run / 0.9);
    }
    if (i) index.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

/** Every season in one texture and one mesh, let into the front of the shelves. */
function labels(at: { x: number; y: number; label: string }[], size: number): Mesh {
  const [cw, ch, cols] = [320, 80, 4];
  const rows = Math.ceil(at.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cw * cols;
  canvas.height = ch * rows;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#fff';
  g.font = `600 60px ${SERIF}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.letterSpacing = '3px';
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  const [w, h] = [(size * cw) / ch / 2, size / 2];
  at.forEach(({ x, y, label }, i) => {
    const [c, r] = [i % cols, Math.floor(i / cols)];
    g.fillText(label, (c + 0.5) * cw, (r + 0.53) * ch);
    const mid = y - THICK / 2;
    pos.push(x - w, mid - h, DEEP + 0.001, x + w, mid - h, DEEP + 0.001, x + w, mid + h, DEEP + 0.001, x - w, mid + h, DEEP + 0.001);
    const [u0, u1, v0, v1] = [c / cols, (c + 1) / cols, 1 - (r + 1) / rows, 1 - r / rows];
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let k = 0; k < 4; k++) nor.push(0, 0, 1);
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  const map = new CanvasTexture(canvas);
  map.anisotropy = 8;
  return new Mesh(geo, new MeshStandardMaterial({ color: new Color(1, 0.68, 0.3), metalness: 0.7, roughness: 0.5, emissive: new Color(0.36, 0.2, 0.055), alphaMap: map, transparent: true }));
}

export const shelfPiece: Make<ShelfProps> = (renderer, dark, { titles }) => {
  const scene = new Scene();
  scene.environment = arena(renderer, dark ? 1 : 0.85, true);
  scene.environmentIntensity = (dark ? 1.15 : 1.25) * (titles.length ? 1 : 0.55);
  scene.add(lamps(dark ? 2 : 2.3, dark ? 2.6 : 2));

  const n = titles.length;
  const rows = rowsOf(n);
  const widest = Math.max(...rows);
  const gap = rows.length > 1 || n > 3 ? 0.66 : 0.9;
  const spots: { x: number; y: number }[] = [];
  const mat = wood(dark);
  const board = plank();
  const top = (rows.length - 1) * STEP;
  rows.forEach((count, r) => {
    const y = top - r * STEP;
    const m = new Mesh(board, mat);
    m.position.y = y;
    // The shadow the shelf throws on the wall behind it, which is the page.
    const under = spot(dark ? 0 : 0x3a2413, 1.4);
    under.rotation.x = 0;
    under.scale.set(LONG * 0.8, 0.2, 1);
    under.position.set(0, y - THICK - 0.02, -DEEP - 0.02);
    under.material.opacity = dark ? 0.55 : 0.3;
    under.renderOrder = -1;
    scene.add(m, under);
    for (let i = 0; i < count; i++) spots.push({ x: (i - (count - 1) / 2) * gap, y });
  });

  const shadow = (x: number, y: number, r: number) => {
    const s = spot(0x0a0502, 1);
    s.scale.set(r * 1.25, r * 1.1, 1);
    s.position.set(x + 0.03, y + 0.002, 0);
    s.material.opacity = 0.75;
    scene.add(s);
  };

  let spin: (turn: number) => void;
  if (!n) {
    // Nothing won yet: his ball, on a small stand of the same stone and gold.
    const ball = ballMesh(0.34, 56);
    ball.position.y = 0.085 + 0.33;
    ball.rotation.order = 'YXZ';
    const stand: Object3D = new Group();
    const foot = new Mesh(plinthGeometry(64), stone());
    const ring = new Mesh(ringGeometry(64), gold());
    stand.add(foot, ring);
    stand.scale.set(0.86, 0.5, 0.86);
    scene.add(ball, stand);
    shadow(0, 0, 0.28);
    spin = (turn) => ball.rotation.set(0.42, turn + 0.5, -0.3);
  } else {
    // Many trophies are small on the screen: coarser shapes, so the whole shelf costs about as much as one large trophy.
    const fine = n <= 2 ? [36, 8, 80, 8, 56] : n <= 5 ? [20, 6, 48, 6, 40] : n <= 10 ? [12, 6, 36, 5, 28] : [7, 4, 20, 3, 16];
    const fin = finGeometry(fine[0], fine[1]);
    const wonOf = titles.map((t) => Math.min(FINS, t.season + 1));
    const golden = wonOf.reduce((a, x) => a + x, 0);
    const lit = new InstancedMesh(fin, gold(), golden);
    const plain = new InstancedMesh(fin, bronze(), Math.max(1, n * FINS - golden));
    plain.count = n * FINS - golden;
    const balls = new InstancedMesh(seamBall(fine[2], fine[3]), gold(), n);
    const feet = new InstancedMesh(plinthGeometry(fine[4]), stone(), n);
    const rings = new InstancedMesh(ringGeometry(fine[4]), gold(), n);
    const all = [lit, plain, balls, feet, rings];
    all.forEach((x) => (x.frustumCulled = false));
    scene.add(...all);
    const m = new Matrix4();
    spots.forEach(({ x, y }, i) => {
      m.makeTranslation(x, y, 0);
      feet.setMatrixAt(i, m);
      rings.setMatrixAt(i, m);
      shadow(x, y, 0.29);
    });
    scene.add(labels(spots.map((s, i) => ({ ...s, label: titles[i].label })), n > 10 ? 0.15 : n > 3 ? 0.14 : 0.115));
    spin = (turn) => {
      let [a, b] = [0, 0];
      spots.forEach(({ x, y }, i) => {
        const won = wonOf[i];
        // Every one shows its gold side, and no two stand exactly alike.
        const face = turn + 1.07 + (((won - 1) / 2) * Math.PI * 2) / FINS - Math.PI / 2 + 0.45 * Math.sin(i * 2.4 + 0.6);
        balls.setMatrixAt(i, m.makeRotationY(face).setPosition(x, y, 0));
        for (let f = 0; f < FINS; f++) {
          m.makeRotationY(face - (f / FINS) * Math.PI * 2).setPosition(x, y, 0);
          if (f < won) lit.setMatrixAt(a++, m);
          else plain.setMatrixAt(b++, m);
        }
      });
      for (const x of [lit, plain, balls]) x.instanceMatrix.needsUpdate = true;
    };
  }

  const camera = new PerspectiveCamera(17, 1, 0.5, 60);
  const high = n ? 1.03 : 0.78;
  const mid = (top + high - THICK - 0.06) / 2;
  let away = 6;
  let shown = NaN;
  return {
    scene,
    camera,
    calm: 0,
    still: 0,
    grip: 1 / 60,
    idle: () => (n ? 0 : 0.3),
    fit(w, h) {
      camera.aspect = w / h;
      const tall = top + high + THICK + 0.16;
      const wide = (widest - 1) * gap + 0.74;
      away = Math.max(tall, wide / camera.aspect) / 2 / Math.tan((camera.fov * Math.PI) / 360);
      camera.updateProjectionMatrix();
    },
    frame(t, turn) {
      const a = 0.075 * Math.sin(t * 0.32);
      camera.position.set(Math.sin(a) * away, mid + away * (rows.length > 1 ? 0.05 : 0.105) + 0.05 * Math.sin(t * 0.21), Math.cos(a) * away);
      camera.lookAt(0, mid, 0);
      scene.environmentRotation.y = 0.5 * Math.sin(t * 0.17);
      if (turn !== shown) spin((shown = turn));
    },
  };
};
