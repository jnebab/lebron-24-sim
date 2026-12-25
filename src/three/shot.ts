/** The last shot: rim, glass and net from low and close, and a ball that does what has already been decided. */
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CustomBlending,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OneFactor,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  SrcAlphaFactor,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  ZeroFactor,
} from 'three';
import { BALL_R, GLASS, GLASS_Z, RIM_R, TUBE, ballAt, fly, type V3 } from './flight';
import { ballMesh } from './leather';
import { arena, lamps } from './light';
import { CORD, CORDS, HOOKS, KNOTS, netAt, rimBend, swing } from './net';
import type { Make, Piece } from './stage';
import { CLIP, clock, picture, type PictureId } from './wire';

export interface ShotProps {
  picture: PictureId;
  /** The clock runs out on this one: the lights on the backboard come on */
  horn: boolean;
}

const W = GLASS.right - GLASS.left;
const H = GLASS.top - GLASS.bottom;
const MID = (GLASS.top + GLASS.bottom) / 2;

/** A picture on the board, `k` pixels to the metre. */
function drawn(k: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * k);
  canvas.height = Math.round(H * k);
  draw(canvas.getContext('2d')!, canvas.width, canvas.height);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** The painted lines, white on nothing. On a light page they get a thin cool outline, or they would be lost. */
const lines = (dark: boolean) =>
  drawn(560, (g, w, h) => {
    const k = 560;
    const edge = 0.04 * k;
    for (const [wide, ink] of [[0.06, 'rgb(150,172,181)'], [0.05, '#fff']] as const) {
      if (dark && ink !== '#fff') continue;
      g.lineWidth = wide * k;
      g.strokeStyle = ink;
      g.strokeRect(edge, edge, w - edge * 2, h - edge * 2);
      // The square a layup is aimed at: 61 by 46 cm, its lower edge at the height of the rim.
      g.strokeRect((W / 2 - 0.28) * k, (GLASS.top - 0.432) * k, 0.56 * k, 0.407 * k);
    }
  });

/**
 * Clear glass in front of a light page: the page comes through, a little cooler, and more so towards the edges, where one
 * looks through more of it. Light cannot be added to a page that is nearly white, so the reflection is where the tint gives way.
 */
const pale = () =>
  drawn(140, (g, w, h) => {
    const across = g.createLinearGradient(0, h, w, 0);
    for (const [at, a] of [[0, 0.4], [0.3, 0.27], [0.36, 0.13], [0.47, 0.1], [0.5, 0.24], [0.54, 0.24], [0.56, 0.14], [0.6, 0.15], [0.64, 0.27], [1, 0.38]]) across.addColorStop(at, `rgba(104,146,162,${a})`);
    g.fillStyle = across;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(70,122,134,0.06)';
    for (let i = 0; i < 10; i++) {
      g.lineWidth = 2 + i * 3;
      g.strokeRect(0, 0, w, h);
    }
  });

export interface ShotPiece extends Piece {
  /** Chooses what the ball will do. Everything else is ready before he has decided. */
  set(props: ShotProps): void;
}

export const shotPiece: (...how: Parameters<Make<ShotProps | null>>) => ShotPiece = (renderer, dark, props) => {
  const scene = new Scene();
  scene.environment = arena(renderer, dark ? 1 : 1.5);
  scene.environmentIntensity = dark ? 0.7 : 0.8;
  scene.add(lamps(dark ? 3 : 3.2, dark ? 3.4 : 2.2));

  // The board: a tinted pane, its reflections laid on top, the lines, a steel frame and the padding below.
  const board = new Group();
  const pane = new PlaneGeometry(W, H);
  const tint = new Mesh(pane, new MeshBasicMaterial({ ...(dark ? { color: 0x9db4c4, opacity: 0.09 } : { map: pale() }), transparent: true, depthWrite: false, toneMapped: false }));
  const shine = new Mesh(pane, new MeshStandardMaterial({ color: 0x000000, roughness: 0.16, metalness: 0, transparent: true, opacity: dark ? 1 : 0.45, depthWrite: false }));
  // Reflections add light but no substance: the page still shows through the glass.
  Object.assign(shine.material, { blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
  const coat = { map: lines(dark), transparent: true, depthWrite: false };
  const paint = new Mesh(pane, dark ? new MeshStandardMaterial({ ...coat, roughness: 0.6 }) : new MeshBasicMaterial({ ...coat, toneMapped: false }));
  tint.position.z = -0.004;
  paint.position.z = 0.001;
  shine.position.z = 0.002;
  [tint, paint, shine].forEach((m, i) => (m.renderOrder = -10 + i));
  const steel = new MeshStandardMaterial({ color: dark ? 0x3b3f45 : 0x8b979d, metalness: 0.9, roughness: 0.4 });
  const pad = new MeshStandardMaterial({ color: 0x571722, roughness: 0.62 });
  const lamp = new MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false, transparent: true, opacity: 0 });
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number, m: MeshStandardMaterial | MeshBasicMaterial) => {
    const b = new Mesh(new BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    board.add(b);
    return b;
  };
  bar(W + 0.03, 0.028, 0.045, 0, H / 2 + 0.012, -0.02, steel);
  bar(0.028, H, 0.045, -W / 2 - 0.012, 0, -0.02, steel);
  bar(0.028, H, 0.045, W / 2 + 0.012, 0, -0.02, steel);
  bar(W + 0.05, 0.05, 0.075, 0, -H / 2 - 0.012, -0.012, pad);
  for (const x of [-1, 1]) bar(0.05, 0.36, 0.075, x * (W / 2 + 0.014), -H / 2 + 0.16, -0.012, pad);
  bar(W, 0.012, 0.012, 0, -H / 2 + 0.028, 0.012, lamp);
  bar(W, 0.012, 0.012, 0, H / 2 - 0.012, 0.012, lamp);
  for (const x of [-1, 1]) bar(0.012, H - 0.03, 0.012, x * (W / 2 - 0.01), 0.008, 0.012, lamp);
  board.add(tint, shine, paint);
  board.position.set(0, MID, GLASS_Z);
  scene.add(board);

  // The rim bends on its hinge at the glass.
  const hinge = new Group();
  hinge.position.z = GLASS_Z;
  const orange = new MeshStandardMaterial({ color: new Color(0.72, 0.09, 0.018), roughness: 0.34, metalness: 0.25 });
  const ring = new Mesh(new TorusGeometry(RIM_R, TUBE, 14, 72), orange);
  ring.rotation.x = Math.PI / 2;
  ring.position.z = -GLASS_Z;
  const reach = -GLASS_Z - RIM_R;
  const plate = new Mesh(new BoxGeometry(0.17, 0.115, 0.014), orange);
  plate.position.set(0, -0.045, 0.008);
  const neck = new Mesh(new BoxGeometry(0.105, 0.016, reach + 0.01), orange);
  neck.position.set(0, -0.002, reach / 2);
  hinge.add(ring, plate, neck);
  for (const x of [-1, 1]) {
    const arm = new Mesh(new CylinderGeometry(0.0065, 0.0065, 0.2, 8), orange);
    arm.position.set(x * 0.062, -0.04, reach / 2 + 0.028);
    arm.rotation.x = 1.12;
    hinge.add(arm);
  }
  scene.add(hinge);

  const cotton = new MeshStandardMaterial({ color: dark ? new Color(0.86, 0.84, 0.8) : new Color(0.62, 0.57, 0.49), roughness: 0.92 });
  const cords = new InstancedMesh(new CylinderGeometry(CORD, CORD, 1, 6, 1, true), cotton, CORDS.length);
  const knots = new InstancedMesh(new SphereGeometry(CORD * 1.55, 7, 5), cotton, KNOTS);
  cords.frustumCulled = knots.frustumCulled = false;
  scene.add(cords, knots);

  const ball = ballMesh(BALL_R, 48);
  scene.add(ball);

  const camera = new PerspectiveCamera(32, 1, 0.1, 20);
  const hang = new Float32Array(KNOTS * 3);
  const [m, q, up, a, b, d, s] = [new Matrix4(), new Quaternion(), new Vector3(0, 1, 0), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const at: V3 = [0, 0, 0];

  let pic = picture('pullUp');
  let horn = false;
  let flight = fly(pic.fly);
  let cloth = swing(flight);
  let time = clock(pic);
  let far = 1;

  const drawNet = (t: number) => {
    netAt(cloth, t, hang);
    CORDS.forEach(([i, j], n) => {
      a.fromArray(hang, i * 3);
      b.fromArray(hang, j * 3);
      d.subVectors(b, a);
      const long = d.length();
      cords.setMatrixAt(n, m.compose(a.add(b).multiplyScalar(0.5), q.setFromUnitVectors(up, d.divideScalar(long || 1)), s.set(1, long, 1)));
    });
    for (let n = 0; n < KNOTS; n++) knots.setMatrixAt(n, m.makeTranslation(hang[n * 3], hang[n * 3 + 1] + (n < HOOKS ? TUBE * 0.4 : 0), hang[n * 3 + 2]));
    cords.instanceMatrix.needsUpdate = knots.instanceMatrix.needsUpdate = true;
  };

  const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

  const piece: ShotPiece = {
    scene,
    camera,
    calm: Infinity,
    still: 1.1,
    strict: true,
    idle: () => 0,
    set(p) {
      pic = picture(p.picture);
      horn = p.horn;
      flight = fly(pic.fly);
      cloth = swing(flight);
      time = clock(pic);
    },
    fit(w, h) {
      camera.aspect = w / h;
      // Narrow or wide, the rim takes about the same share of the height.
      far = Math.max(1, 1.18 / camera.aspect);
      camera.updateProjectionMatrix();
    },
    frame(t) {
      const f = time(t);
      // The big window is moved out of the glass when the camera stands on the other side.
      scene.environmentRotation.y = pic.side > 0 ? 1.1 : 0;
      ballAt(flight, f, at);
      ball.position.set(...at);
      const k = Math.min(flight.rot.length / 4 - 2, Math.floor(f / flight.dt));
      ball.quaternion.fromArray(flight.rot, k * 4).slerp(q.fromArray(flight.rot, (k + 1) * 4), Math.min(1, f / flight.dt - k));
      ball.visible = f < flight.time;
      hinge.rotation.x = rimBend(flight, f);
      drawNet(f);
      const lit = horn ? ease((f - pic.fly.air + 0.06) / 0.05) : 0;
      lamp.opacity = lit;
      lamp.visible = lit > 0;

      // The camera follows the ball in, then leans towards the rim and stays with it.
      const go = ease(t / CLIP);
      const away = (2.0 - 0.22 * go) * far;
      const round = pic.side * (0.56 - 0.12 * go);
      camera.position.set(Math.sin(round) * away, -0.52 - 0.08 * go, Math.cos(round) * away);
      const watch = 0.17 * (1 - ease((f - pic.fly.air + pic.lead) / (pic.lead + 0.05)));
      s.set(at[0] * 0.5, Math.max(pic.aim, at[1]), Math.max(-0.2, at[2] * 0.3));
      camera.lookAt(a.set(0, 0.06 - 0.14 * go + pic.aim, -0.06).lerp(s, watch));
    },
  };
  if (props) piece.set(props);
  return piece;
};
