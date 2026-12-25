import { describe, expect, it } from 'vitest';
import { frontOfficeDesk, play, savvy } from '../game/autoplay';
import { LINES } from '../game/playoffStory';
import { lastShot, nextGame, playGame } from '../game/playoffs';
import type { GameState } from '../game/types';
import { AT_REST, LANDINGS, dropAt } from './drop';
import { BALL_R, GLASS_Z, NET_LENGTH, RIM_R, ballAt, fly, type Flight, type V3 } from './flight';
import { KNOTS, netAt, swing } from './net';
import { rowsOf, shelfHeight } from './rows';
import { CLIP, PICTURES, clock, hornFor, picture, pictureFor, type PictureId, type Wire } from './wire';

const IDS = Object.keys(PICTURES) as PictureId[];
const flights = Object.fromEntries(IDS.map((id) => [id, fly(picture(id).fly)])) as Record<PictureId, Flight>;
const p: V3 = [0, 0, 0];

/** Every time the middle of the ball falls through the height of the rim, looked up in the path itself: how far from its centre. */
function falls(f: Flight): number[] {
  const out: number[] = [];
  let was = Infinity;
  for (let t = 0; t < f.time; t += 1 / 1000) {
    ballAt(f, t, p);
    if (was > 0 && p[1] <= 0) out.push(Math.hypot(p[0], p[2]));
    was = p[1];
  }
  return out;
}

describe('the flight of the last shot', () => {
  it.each(IDS)('%s goes in only if it was made', (id) => {
    const inside = falls(flights[id]).filter((off) => off < RIM_R);
    if (PICTURES[id].made) {
      expect(inside).toHaveLength(1);
      expect(inside[0]).toBeLessThan(RIM_R - BALL_R);
      expect(flights[id].through).not.toBeNull();
    } else {
      expect(inside).toHaveLength(0);
      expect(flights[id].through).toBeNull();
    }
  });

  it.each(IDS)('%s is over, and out of the picture, before the result card comes', (id) => {
    const pic = picture(id);
    const time = clock(pic);
    // Low enough, or far enough out, to have left the picture.
    const last = ballAt(flights[id], time(CLIP - 0.1), p);
    expect(last[1] < -NET_LENGTH - 0.4 || Math.hypot(last[0], last[2]) > 1.6).toBe(true);
    // It is on its way at the start and reaches the rim in the first second.
    expect(time(0)).toBeLessThan(pic.fly.air);
    expect(time(0)).toBeGreaterThanOrEqual(0);
    expect(time(1)).toBeGreaterThan(pic.fly.air);
  });

  it.each(IDS)('%s runs forwards, and slower around the rim', (id) => {
    const pic = picture(id);
    const time = clock(pic);
    let slowest = 1;
    for (let t = 0; t < CLIP; t += 0.02) {
      const rate = (time(t + 0.02) - time(t)) / 0.02;
      expect(rate).toBeGreaterThan(0);
      expect(rate).toBeLessThan(1.02);
      slowest = Math.min(slowest, rate);
    }
    expect(slowest).toBeLessThan(0.6);
  });

  it('never sinks into the rim or the glass', () => {
    for (const id of IDS) {
      const f = flights[id];
      for (let t = 0; t < f.time; t += 1 / 500) {
        ballAt(f, t, p);
        const ring = Math.hypot(Math.hypot(p[0], p[2]) - RIM_R, p[1]);
        expect(ring).toBeGreaterThan(BALL_R - 0.004);
        if (p[1] > 0.1) expect(p[2]).toBeGreaterThan(GLASS_Z + BALL_R - 0.006);
      }
    }
  });

  it('gives the same flight every time', () => {
    expect(fly(picture('rattlesOut').fly).pos).toEqual(flights.rattlesOut.pos);
  });
});

describe('the net', () => {
  it('swings when the ball goes through, keeps its shape, and stays still for a loose ball', () => {
    const knots = new Float32Array(KNOTS * 3);
    const moved = (id: PictureId) => {
      const net = swing(flights[id]);
      const rest = new Float32Array(KNOTS * 3);
      netAt(net, 0, rest);
      let most = 0;
      for (let t = 0; t < flights[id].time; t += 1 / 60) {
        netAt(net, t, knots);
        for (let i = 0; i < knots.length; i++) {
          expect(Number.isFinite(knots[i])).toBe(true);
          most = Math.max(most, Math.abs(knots[i] - rest[i]));
        }
      }
      return most;
    };
    for (const id of IDS.filter((x) => PICTURES[x].made)) {
      const most = moved(id);
      expect(most).toBeGreaterThan(0.03);
      expect(most).toBeLessThan(0.3);
    }
    expect(moved('loose')).toBeLessThan(0.02);
  });
});

const WIRES: Wire[] = (['down', 'up'] as const).flatMap((kind) => (kind === 'down' ? ['drive', 'kick', 'pull'] : ['foul', 'switch', 'trap']).flatMap((choice) => [true, false].map((worked) => ({ kind, choice, worked }))));

describe('the picture agrees with the result', () => {
  it('has one for every choice and both endings', () => {
    for (const w of WIRES) {
      const pic = PICTURES[pictureFor(w)!];
      expect(pic.ours).toBe(w.kind === 'down');
      // Your own shot works when it goes in; theirs when it does not.
      expect(pic.made).toBe(w.kind === 'down' ? w.worked : !w.worked);
    }
    expect(new Set(WIRES.map((w) => pictureFor(w))).size).toBe(WIRES.length);
    expect(pictureFor({ kind: 'down', choice: 'something new', worked: true })).toBeNull();
  });

  it('and with every story line that can stand under it', () => {
    let checked = 0;
    for (const w of WIRES)
      for (const l of LINES) {
        // Which lines belong to this ending: asked of the lines themselves.
        const seen = { wire: w, tired: true, bubble: false, closeout: false, out: false, facing: false, shooter: 'Allen', o: 'they', O: 'They', star: '', margin: 1, calls: {}, ready: {} } as unknown as Parameters<typeof l.when>[0];
        if (!/^[wl]-(drive|kick|pull|foul|switch|trap)/.test(l.id) || !l.when(seen)) continue;
        checked++;
        const id = pictureFor(w, l.id)!;
        const pic = picture(id);
        const text = l.text(seen);
        const { from } = pic.fly;
        expect([l.id, pic.made]).toEqual([l.id, w.kind === 'down' ? w.worked : !w.worked]);
        const says = (words: RegExp, holds: boolean) => words.test(text) && expect([l.id, text, holds]).toEqual([l.id, text, true]);
        const first = flights[id].touches[0];
        says(/back rim/, first?.what === 'rim' && first.at[2] < 0);
        says(/was short/, first?.what === 'rim' && first.at[2] > 0);
        says(/rattled out/, flights[id].touches.filter((x) => x.what === 'rim').length >= 3);
        says(/rolled off/, flights[id].touches.filter((x) => x.what === 'rim').length >= 3);
        says(/in the corner/, Math.abs(from[0]) > 6 && Math.abs(from[2]) < 1);
        says(/the rim|one drive/, Math.hypot(from[0], from[2]) < 1.2);
        says(/fifteen feet/, Math.abs(Math.hypot(from[0], from[2]) / 0.3048 - 15) < 0.5);
        says(/line|free throws/, from[0] === 0 && Math.abs(from[2] - 4.19) < 0.01);
        says(/ball loose|ran out of time/, !pic.shot && !flights[id].touches.length);
        says(/at the horn|as time ran out|as the clock ran out/, hornFor(id, w.worked ? 1 : -1));
      }
    expect(checked).toBeGreaterThanOrEqual(22);
  });

  it('and with the score, on real last possessions', () => {
    const games: GameState[] = [];
    play(7, 'history', savvy, {
      desk: frontOfficeDesk,
      onStep: (s) => {
        if (s.phase === 'playoffs' && s.post!.stage === 'game') games.push(s);
      },
    });
    const seen = new Set<PictureId>();
    let shots = 0;
    // Only late games of a series come down to it, so whole runs are played out, on many seeds.
    const ends: GameState[] = [];
    for (let k = 0; k < 40; k++) {
      const start = games[k % games.length];
      let s: GameState = { ...structuredClone(start), seed: (start.seed + 7919 * k) | 0 };
      for (let guard = 0; guard < 200 && s.post!.stage !== 'over'; guard++) {
        const { stage, shot } = s.post!;
        if (stage === 'shot') ends.push(s);
        s = stage === 'game' ? playGame(s) : stage === 'shot' ? lastShot(s, shot!.options[k % 3].id) : nextGame(s);
      }
    }
    for (const s of ends) {
      shots++;
      const shot = s.post!.shot!;
      for (const o of shot.options) {
        const post = lastShot(s, o.id).post!;
        const g = post.last!;
        const id = pictureFor(g.wire!, post.told[post.told.length - 1])!;
        const pic = PICTURES[id];
        seen.add(id);
        expect(g.won).toBe(pic.ours === pic.made);
        // The shot that is shown is on the scoreboard. (A foul sends them to the line twice; one of them is shown.)
        const added = pic.ours ? g.us - shot.us : g.them - shot.them;
        if (pic.made) expect(added).toBe(o.id === 'foul' ? 2 : pic.points);
        else if (pic.ours) expect(added).toBe(0);
        else expect(added).toBe(0);
      }
    }
    expect(shots).toBeGreaterThan(20);
    expect(seen.size).toBeGreaterThanOrEqual(12);
  });
});

describe('the ball on the title screen', () => {
  it('falls from out of sight, bounces lower every time, and comes to rest in the middle', () => {
    expect(dropAt(0).y).toBeGreaterThan(3);
    const tops = LANDINGS.map((at, i) => {
      expect(dropAt(at).y).toBeLessThan(0.02);
      const next = LANDINGS[i + 1] ?? at + 0.5;
      return Math.max(...Array.from({ length: 40 }, (_, k) => dropAt(at + ((next - at) * k) / 40).y));
    });
    expect(LANDINGS.length).toBeGreaterThanOrEqual(2);
    tops.slice(1).forEach((top, i) => expect(top).toBeLessThan(tops[i]));
    const end = dropAt(AT_REST);
    expect(end.x).toBeCloseTo(0, 5);
    expect(end.y).toBe(0);
    expect(AT_REST).toBeLessThan(4);
  });

  it('never jumps', () => {
    let was = dropAt(0);
    for (let t = 0.005; t < AT_REST + 0.5; t += 0.005) {
      const now = dropAt(t);
      expect(Math.abs(now.x - was.x)).toBeLessThan(0.02);
      expect(Math.abs(now.y - was.y)).toBeLessThan(0.17);
      expect(now.y).toBeGreaterThanOrEqual(0);
      was = now;
    }
  });
});

describe('the trophy shelf', () => {
  it('finds room for any number of titles', () => {
    for (let n = 0; n <= 24; n++) {
      const rows = rowsOf(n);
      expect(rows.reduce((a, b) => a + b, 0)).toBe(Math.max(1, n));
      expect(Math.max(...rows)).toBeLessThanOrEqual(6);
      expect(shelfHeight(n)).toBeGreaterThanOrEqual(170);
    }
  });
});
