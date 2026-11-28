import { describe, expect, it } from 'vitest';
import { GHOST, SEASONS } from './data';
import { EVENTS } from './events';
import { advance, choose, ghostTotals, isLocked, newGame, yourTotals } from './engine';
import type { GameState } from './types';

type Policy = (s: GameState, itemId: string, n: number) => number;

function play(seed: number, mode: 'history' | 'lottery', policy: Policy): GameState {
  let s = newGame(mode, seed);
  let guard = 0;
  while (s.phase !== 'finale') {
    if (guard++ > 2000) throw new Error('game did not finish');
    const open = s.inbox.find((i) => !i.resolved && !isLocked(s, i.id));
    if (open) {
      const choices = EVENTS[open.id].choices(s).filter((c) => (c.needAssets ?? 0) <= s.assets);
      const next = choose(s, open.id, choices[policy(s, open.id, choices.length)].id);
      expect(next).not.toBe(s);
      s = next;
    } else {
      s = advance(s);
    }
  }
  return s;
}

const first: Policy = () => 0;
const scatter: Policy = (s, _id, n) => Math.abs(s.seed) % n;

describe('ghost data', () => {
  it('matches the real career totals', () => {
    expect(ghostTotals(22).points).toBe(42184);
    expect(ghostTotals(SEASONS).rings).toBe(4);
    expect(ghostTotals(SEASONS).mvps).toBe(4);
    expect(GHOST).toHaveLength(SEASONS);
  });
});

describe('a full career', () => {
  it('plays all 24 seasons with sane numbers', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = play(seed, seed % 2 ? 'history' : 'lottery', seed % 3 ? scatter : first);
      expect(s.history).toHaveLength(SEASONS);
      for (const h of s.history) {
        expect(h.wins + h.losses).toBeGreaterThanOrEqual(66);
        expect(h.games).toBeGreaterThanOrEqual(20);
        expect(Number.isFinite(h.points)).toBe(true);
      }
      for (const k of ['trust', 'cast', 'assets', 'patience', 'wear'] as const) {
        expect(s[k]).toBeGreaterThanOrEqual(0);
        expect(s[k]).toBeLessThanOrEqual(100);
      }
      expect(yourTotals(s).points).toBeGreaterThan(20000);
    }
  });

  it('is deterministic for a given seed', () => {
    expect(play(7, 'lottery', scatter).history).toEqual(play(7, 'lottery', scatter).history);
  });

  it('starts in Cleveland in history mode', () => {
    expect(newGame('history', 3).teamId).toBe('CLE');
  });
});

// Balance report: `BALANCE=1 npm test`
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
describe.runIf(env.BALANCE)('balance', () => {
  it('prints distributions', () => {
    for (const [name, policy] of [['first', first], ['scatter', scatter]] as const) {
      const runs = Array.from({ length: 150 }, (_, i) => play(i + 1, 'history', policy));
      const t = runs.map(yourTotals);
      const avg = (f: (x: (typeof t)[number]) => number) => (t.reduce((a, x) => a + f(x), 0) / t.length).toFixed(1);
      const teams = runs.reduce((a, r) => a + new Set(r.stints.map((x) => x.teamId)).size, 0) / runs.length;
      const ringDist = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => t.filter((x) => (n === 8 ? x.rings >= 8 : x.rings === n)).length);
      console.log(name, { rings: avg((x) => x.rings), finals: avg((x) => x.finals), playoffs: avg((x) => x.playoffs), mvps: avg((x) => x.mvps), points: avg((x) => x.points), games: avg((x) => x.games), legacy: avg((x) => x.legacy), teams: teams.toFixed(2), wear: (runs.reduce((a, r) => a + r.wear, 0) / runs.length).toFixed(0), ringDist });
    }
    console.log('ghost', ghostTotals(SEASONS));
  });
});
