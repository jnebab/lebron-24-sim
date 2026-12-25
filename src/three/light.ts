/** A quiet arena to stand things in: what metal and glass reflect, the two lamps, and the shadow on the page. */
import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  Color,
  DirectionalLight,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  type Material,
  type Texture,
  type WebGLRenderer,
} from 'three';

const glow = (r: number, g: number, b: number) => new MeshBasicMaterial({ color: new Color(r, g, b), side: BackSide });

/** Frees everything below an object: geometry, materials and their textures. */
export function free(root: Object3D) {
  root.traverse((o) => {
    const m = o as Mesh;
    m.geometry?.dispose();
    for (const mat of [m.material ?? []].flat() as Material[]) {
      for (const v of Object.values(mat)) if ((v as Texture | null)?.isTexture) (v as Texture).dispose();
      mat.dispose();
    }
    if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).dispose();
  });
}

/**
 * The surroundings, drawn once into a small reflection map. Metal is only as good as what it reflects, so there is
 * a lot of dark in here, one big warm window, one narrow cool one, and a row of ceiling lamps for the glints.
 */
export function arena(renderer: WebGLRenderer, dim = 1, metal = false): Texture {
  const s = new Scene();
  const walls = new Mesh(new SphereGeometry(20, 32, 16), new MeshBasicMaterial({ side: BackSide, vertexColors: true }));
  // Dark above, a faint warm band where the stands are, a wooden floor below.
  const pos = walls.geometry.attributes.position;
  const tint = new Float32Array(pos.count * 3);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 20;
    if (y > 0) c.setRGB(0.016, 0.015, 0.018).lerp(new Color(0.11, 0.085, 0.07), Math.exp(-y * 7));
    else c.setRGB(0.15, 0.09, 0.05).lerp(new Color(0.035, 0.022, 0.014), Math.min(1, -y * 1.6));
    tint.set([c.r * dim, c.g * dim, c.b * dim], i * 3);
  }
  walls.geometry.setAttribute('color', new BufferAttribute(tint, 3));
  s.add(walls);

  const box = new BoxGeometry();
  const panel = (at: [number, number, number], size: [number, number], light: [number, number, number]) => {
    const m = new Mesh(box, glow(...light));
    m.position.set(...at);
    m.scale.set(size[0], size[1], 0.1);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel([-9, 8, 7], [8, 6], [9, 7.4, 5.4]);
  panel([-13, 1.5, -1], [1.1, 11], [5, 4.2, 3.2]);
  panel([12, 3, -6], [1.5, 13], [7, 9, 12]);
  panel([6, 2, 13], [0.8, 7], [3, 2.9, 2.7]);
  panel([1, -9, 9], [10, 3], [0.5, 0.32, 0.2]);
  if (metal) {
    // Tall soft windows on the viewer's side, dark in between: they draw the long lines on polished fins.
    panel([-8, 1, 11], [3.2, 13], [4.6, 3.7, 2.6]);
    panel([-1.5, 5, 14], [1.1, 9], [3.4, 2.9, 2.2]);
    panel([10, 0, 9], [2.4, 12], [3.6, 2.8, 1.9]);
    panel([13, -1, 2], [1, 10], [2.4, 2.6, 3]);
    panel([2, -7, 12], [12, 3.4], [2.6, 1.6, 0.85]);
  }

  const lamps = new InstancedMesh(box, glow(26, 23, 19), 15);
  const o = new Object3D();
  for (let i = 0; i < 15; i++) {
    o.position.set(((i % 5) - 2) * 4.2, 13, (Math.floor(i / 5) - 1) * 4.5);
    o.scale.set(1.5, 0.1, 0.5);
    o.updateMatrix();
    lamps.setMatrixAt(i, o.matrix);
  }
  s.add(lamps);

  const pm = new PMREMGenerator(renderer);
  const map = pm.fromScene(s, 0.012, 0.1, 60).texture;
  pm.dispose();
  free(s);
  return map;
}

/** One warm lamp from the upper left, one cool one from behind on the right. */
export function lamps(warm: number, cool: number): Object3D {
  const all = new Object3D();
  const key = new DirectionalLight(0xffe2b8, warm);
  key.position.set(-3, 4.5, 4);
  const rim = new DirectionalLight(0xbcd4ff, cool);
  rim.position.set(4, 2.5, -4);
  all.add(key, rim);
  return all;
}

/** A soft round spot that fades out, for shadows and pools of light. */
export function spot(color: number, power = 2): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const a = r >= 1 ? 0 : Math.pow(Math.cos((r * Math.PI) / 2), power);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
    }
  g.putImageData(img, 0, 0);
  const mat = new MeshBasicMaterial({ map: new CanvasTexture(canvas), color, transparent: true, depthWrite: false, toneMapped: false });
  // Grain of half a shade: without it a faint spot on a plain page shows as rings.
  mat.onBeforeCompile = (x) => {
    x.fragmentShader = x.fragmentShader.replace('#include <premultiplied_alpha_fragment>', 'gl_FragColor.a = max(0.0, gl_FragColor.a + (rand(gl_FragCoord.xy) - 0.5) * 1.4 / 255.0 * step(0.001, gl_FragColor.a));\n#include <premultiplied_alpha_fragment>');
  };
  const m = new Mesh(new PlaneGeometry(2, 2), mat);
  m.rotation.x = -Math.PI / 2;
  return m;
}
