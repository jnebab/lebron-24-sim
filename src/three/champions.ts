/** Champions: the trophy turns, light sweeps over it, paper falls for a moment. */
import { CanvasTexture, Color, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, SRGBColorSpace, Vector3 } from 'three';
import { arena, lamps, spot } from './light';
import type { Make } from './stage';
import { FINS, PLINTH_R, bronze, finGeometry, gold, plinthGeometry, ringGeometry, seamBall, stone } from './trophy';

export interface ChampionsProps {
  /** Which season was won, 0 to 23 */
  season: number;
  /** What is engraved: "2012–13" */
  label: string;
}

const PAPERS = 96;
export const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";

/** Small, repeatable chance for the paper: nothing here may touch the game's dice. */
const chance = (n: number) => {
  const x = Math.sin(n * 127.1 + 3.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Letters cut into the plinth and filled with gold. */
export function engraving(text: string): Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 192);
  g.fillStyle = '#fff';
  g.font = `600 150px ${SERIF}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.letterSpacing = '10px';
  g.fillText(text, 512, 100);
  const map = new CanvasTexture(canvas);
  map.anisotropy = 4;
  const arc = 1.9;
  const height = (PLINTH_R * arc * 192) / 1024;
  const m = new Mesh(
    new CylinderGeometry(PLINTH_R + 0.0006, PLINTH_R + 0.0006, height, 40, 1, true, -arc / 2, arc),
    new MeshStandardMaterial({ color: new Color(1, 0.72, 0.34), metalness: 0.85, roughness: 0.42, emissive: new Color(0.16, 0.092, 0.028), alphaMap: map, transparent: true, bumpMap: map, bumpScale: -1.2 }),
  );
  m.position.y = 0.108;
  return m;
}

export const championsPiece: Make<ChampionsProps> = (renderer, dark, { season, label }) => {
  const scene = new Scene();
  scene.environment = arena(renderer, dark ? 1 : 0.8, true);
  scene.environmentIntensity = dark ? 1.25 : 1.3;
  scene.add(lamps(dark ? 2.2 : 2.4, dark ? 3 : 2.2));

  const body = new Group();
  const fin = finGeometry(44, 10);
  const won = Math.min(FINS, season + 1);
  const m = new Matrix4();
  const place = (mesh: InstancedMesh, from: number) => {
    for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, m.makeRotationY((-(i + from) / FINS) * Math.PI * 2));
    mesh.frustumCulled = false;
    body.add(mesh);
  };
  // He sees the gold first, whether it is one fin or all of them; the bronze comes round later. The middle of the gold
  // starts a little to the left and passes the front in the second second. (1.07: how far a fin has twisted halfway up.)
  const front = 1.07 + (((won - 1) / 2) * Math.PI * 2) / FINS - Math.PI / 2 - 0.8;
  place(new InstancedMesh(fin, gold(), won), 0);
  if (won < FINS) place(new InstancedMesh(fin, bronze(), FINS - won), won);
  body.add(new Mesh(seamBall(96, 9), gold()));
  scene.add(body, new Mesh(plinthGeometry(72), stone()), new Mesh(ringGeometry(72), gold()), engraving(label));

  const pool = spot(0xffdca8, 2);
  pool.material.opacity = dark ? 0.08 : 0;
  pool.scale.set(1.05, 0.4, 1);
  const wide = spot(dark ? 0 : 0x3a2413, 1.6);
  wide.scale.set(0.56, 0.42, 1);
  wide.position.set(0.05, 0.001, 0);
  wide.material.opacity = dark ? 0.7 : 0.36;
  const tight = spot(dark ? 0 : 0x1e1109, 0.8);
  tight.scale.set(0.315, 0.3, 1);
  tight.position.y = 0.002;
  tight.material.opacity = 0.8;
  pool.renderOrder = -3;
  wide.renderOrder = -2;
  tight.renderOrder = -1;
  scene.add(pool, wide, tight);

  const paper = new InstancedMesh(new PlaneGeometry(0.034, 0.02), new MeshStandardMaterial({ side: DoubleSide, roughness: 0.42, metalness: 0.25 }), PAPERS);
  paper.frustumCulled = false;
  const inks = (dark ? ['#e0ab46', '#f0cf86', '#b5323f', '#efe6d2', '#8c6a35'] : ['#c08a22', '#e2b553', '#7a1f2b', '#a83a45', '#6d5a3a']).map((c) => new Color().setStyle(c, SRGBColorSpace));
  for (let i = 0; i < PAPERS; i++) paper.setColorAt(i, inks[Math.floor(chance(i + 900) * inks.length)]);
  scene.add(paper);

  const camera = new PerspectiveCamera(21, 1, 0.5, 20);
  const [q, p, one, e] = [new Quaternion(), new Vector3(), new Vector3(1, 1, 1), new Euler()];
  const size = new Vector3();

  return {
    scene,
    camera,
    calm: 4.2,
    still: 4.4,
    grip: 1 / 70,
    // It comes in turning and settles down, slowly enough for the gold to stay in front for a while.
    idle: (t) => 0.3 + 0.8 * Math.exp(-t * 1.5),
    fit(w, h) {
      camera.aspect = w / h;
      const tall = Math.max(1.2, 0.9 / camera.aspect);
      const away = tall / 2 / Math.tan((camera.fov * Math.PI) / 360);
      camera.position.set(0, 0.52 + away * 0.17, away);
      camera.lookAt(0, 0.497, 0);
      camera.updateProjectionMatrix();
    },
    frame(t, turn) {
      body.rotation.y = turn + front;
      // The room turns with the trophy, a little faster: that is the sweep of light, and it stays on the gold as it goes round.
      const s = Math.min(1, t / 3.4);
      scene.environmentRotation.set(0, 1.9 + 2.3 * s * s * (3 - 2 * s) + t * 0.03, 0);
      for (let i = 0; i < PAPERS; i++) {
        const [a, b, c, d] = [chance(i), chance(i + 100), chance(i + 200), chance(i + 300)];
        const fall = 0.62 + 0.3 * c;
        const top = 1.35 + 0.95 * d;
        const down = top / fall;
        const now = Math.min(t, down);
        // Anywhere but through the trophy.
        const angle = a * Math.PI * 2;
        const far = 0.34 + 0.62 * Math.sqrt(b);
        const sway = 0.05 * Math.sin(now * (2.2 + 2 * a) + b * 9) * Math.min(1, (down - now) * 2);
        p.set(Math.cos(angle) * far * 1.25 + sway, Math.max(0.003 + 0.0002 * i * 0.2, top - fall * now), Math.sin(angle) * far * 0.8 + sway * 0.6);
        // It flattens out as it lands.
        const lie = Math.min(1, (down - now) * 5);
        const flip = (3 + 5 * c) * now + a * 6;
        e.set((-Math.PI / 2) * (1 - lie) + flip * lie, b * 6.28 * (1 - lie) * 0, d * 6.28 + now * 1.5 * lie);
        paper.setMatrixAt(i, m.compose(p, q.setFromEuler(e), size.copy(one)));
      }
      paper.instanceMatrix.needsUpdate = true;
    },
  };
};
