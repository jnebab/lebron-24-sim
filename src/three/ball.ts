/** The title screen: a ball drops in, bounces twice, rolls to the middle and turns slowly. */
import { Group, PerspectiveCamera, Quaternion, Euler, Scene, Vector3 } from 'three';
import { AT_REST, dropAt } from './drop';
import { ballMesh } from './leather';
import { arena, lamps, spot } from './light';
import type { Make } from './stage';

const TILT = new Quaternion().setFromEuler(new Euler(0.42, 0.5, -0.3));

export const ballPiece: Make<undefined> = (renderer, dark) => {
  const scene = new Scene();
  scene.environment = arena(renderer, dark ? 1 : 1.4);
  scene.environmentIntensity = dark ? 0.5 : 0.62;
  scene.add(lamps(dark ? 3 : 3.6, dark ? 3.2 : 2));

  const ball = ballMesh(1);
  // The turning, the rolling and the way it lies are three separate turns, so none disturbs the others.
  const body = new Group();
  body.add(ball);
  scene.add(body);

  const pool = spot(dark ? 0xffdca8 : 0xffffff, 2);
  pool.material.opacity = dark ? 0.075 : 0;
  pool.scale.set(4.6, 1.9, 1);
  const wide = spot(dark ? 0x000000 : 0x3a2413, 1.6);
  const tight = spot(dark ? 0x000000 : 0x1e1109, 1.3);
  pool.position.y = 0.001;
  wide.position.y = 0.002;
  tight.position.y = 0.003;
  pool.renderOrder = -3;
  wide.renderOrder = -2;
  tight.renderOrder = -1;
  scene.add(pool, wide, tight);

  const camera = new PerspectiveCamera(20, 1, 1, 60);
  const up = new Vector3(0, 1, 0);
  const side = new Vector3(0, 0, 1);
  const q = new Quaternion();

  return {
    scene,
    camera,
    calm: AT_REST + 1.5,
    still: AT_REST,
    grip: 1 / 75,
    idle: (t) => 0.42 * Math.min(1, Math.max(0, (t - AT_REST) / 1.2)),
    fit(w, h) {
      camera.aspect = w / h;
      // The ball is about 150 px across, whatever the width; the empty height above it is for the bounce.
      const tall = (h / 140) * 2;
      const away = tall / 2 / Math.tan((camera.fov * Math.PI) / 360);
      camera.position.set(0, 1 + away * 0.2, away * 0.98);
      camera.lookAt(0, tall / 2 - 0.68, 0);
      camera.updateProjectionMatrix();
    },
    frame(t, turn) {
      const d = dropAt(t);
      body.position.set(d.x, d.y + 1 - d.squash, 0);
      body.scale.set(1 + d.squash * 0.5, 1 - d.squash, 1 + d.squash * 0.5);
      ball.quaternion
        .copy(q.setFromAxisAngle(up, turn))
        .multiply(q.setFromAxisAngle(side, d.roll))
        .multiply(TILT);
      // Higher up the shadow is wider and fainter, and gone before it could grow over the edge of the canvas.
      const near = Math.max(0, 1 - d.y / 3.6) / (1 + d.y * 0.6);
      wide.position.x = d.x + 0.16 * (1 + d.y * 0.5);
      tight.position.x = d.x + 0.05 * (1 + d.y * 2);
      tight.position.z = 0.06;
      wide.scale.set(1.75 + d.y * 0.4, 1.25 + d.y * 0.3, 1);
      wide.material.opacity = (dark ? 0.6 : 0.34) * near;
      tight.scale.set(0.66 + d.y * 0.6, 0.5 + d.y * 0.5, 1);
      tight.material.opacity = (dark ? 0.9 : 0.72) * near * near;
    },
  };
};
