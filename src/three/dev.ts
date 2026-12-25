/** Development only (scenes.html): shows any scene at a chosen moment and size, for photographs. */
import { Stage, type Piece } from './stage';
import { ballPiece } from './ball';
import { championsPiece } from './champions';
import { shelfPiece } from './shelf';
import { shotPiece } from './shot';
import type { PictureId } from './wire';
import { seasonLabel } from '../game/data';
import type { WebGLRenderer } from 'three';

const q = new URLSearchParams(location.search);
const name = q.get('scene') ?? 'ball';
const dark = q.get('theme') === 'dark';
const num = (k: string, or: number) => Number(q.get(k) ?? or);

const make: Record<string, (r: WebGLRenderer) => Piece> = {
  ball: (r) => ballPiece(r, dark, undefined),
  champions: (r) => championsPiece(r, dark, { season: num('season', 8), label: q.get('label') ?? '2011–12' }),
  shot: (r) => shotPiece(r, dark, { picture: (q.get('picture') ?? 'pullUp') as PictureId, horn: q.has('horn') }),
  // Any titles by season number: titles=8,9,12
  shelf: (r) => shelfPiece(r, dark, { titles: (q.get('titles') ?? '').split(',').filter(Boolean).map((x) => ({ season: +x, label: seasonLabel(+x) })) }),
};

const host = document.getElementById('host')!;
document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
document.body.style.background = q.get('bg') === 'card' ? (dark ? '#1f1d17' : '#fffdf8') : dark ? '#15140f' : '#f4f1ea';
host.style.width = `${num('w', 402)}px`;
host.style.height = `${num('h', 240)}px`;

const stage = new Stage(make[name]);
stage.attach(host, {}, q.has('t'));
if (q.has('t')) stage.jump(num('t', 0));
const { render } = stage.renderer.info;
Object.assign(window, { stage, shown: { calls: render.calls, triangles: render.triangles } });
