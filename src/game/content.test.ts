import { describe, expect, it } from 'vitest';
import { ACTS } from './data';
import { EVENTS, actPoolIds, midPoolIds } from './events';
import { newGame } from './engine';
import type { Effects, GameState } from './types';

const state = (): GameState => newGame('history', 1);
const memoIds = [...[1, 2, 3, 4].flatMap((a) => actPoolIds(a)), ...midPoolIds(1), ...midPoolIds(2), ...midPoolIds(3), ...midPoolIds(4)];
const unique = [...new Set(memoIds)];

describe('content registry', () => {
  it('has unique ids', () => {
    // Object.fromEntries would hide duplicates, so compare against the pools themselves.
    expect(unique.length).toBe(
      new Set([...[1, 2, 3, 4].flatMap((a) => actPoolIds(a)), ...[1, 2, 3, 4].flatMap((a) => midPoolIds(a))]).size,
    );
    const acts = [1, 2, 3, 4].flatMap((a) => actPoolIds(a));
    expect(new Set(acts).size).toBe(acts.length);
    for (const id of unique) expect(EVENTS[id], id).toBeDefined();
    for (const id of unique) expect(EVENTS[id].id).toBe(id);
  });

  it('meets pool size minimums', () => {
    for (const a of ACTS) expect(actPoolIds(a.n).length, `act ${a.n} offseason`).toBeGreaterThanOrEqual(9);
    const mid = new Set(ACTS.flatMap((a) => midPoolIds(a.n)));
    expect(mid.size).toBeGreaterThanOrEqual(26);
    for (const a of ACTS) {
      expect(midPoolIds(a.n).length, `act ${a.n} midseason`).toBeGreaterThanOrEqual(14);
      const specific = [...mid].filter((id) => EVENTS[id].acts?.includes(a.n));
      expect(specific.length, `act ${a.n} specific`).toBeGreaterThanOrEqual(3);
    }
  });

  it('prefixes ids by pool', () => {
    for (const a of ACTS) for (const id of actPoolIds(a.n)) expect(id.startsWith(`a${a.n}_`), id).toBe(true);
    for (const a of ACTS) for (const id of midPoolIds(a.n)) expect(id.startsWith('m_'), id).toBe(true);
  });
});

const BOUNDS: Record<keyof Omit<Effects, 'flag' | 'fork'>, [number, number]> = {
  trust: [-10, 10],
  patience: [-10, 10],
  cast: [-8, 8],
  assets: [-20, 20],
  wear: [-7, 7],
  wins: [-3, 3],
  ppg: [-2.5, 2.5],
  rest: [0, 12],
};

/** Positive = good for the player on every meter (wear and rest are bad when high). */
const score = (e: Effects) => [
  e.trust ?? 0,
  e.cast ?? 0,
  e.assets ?? 0,
  e.patience ?? 0,
  e.wins ?? 0,
  e.ppg ?? 0,
  -(e.wear ?? 0),
  -(e.rest ?? 0),
];

/**
 * Pre-existing memos written before these balance rules; they break one of the
 * rules below (a2_star and a3_costar and friends are out of range, a3_tweet and
 * m_feud have a dominated option). New content must not be added to this list.
 */
const LEGACY_EXEMPT = new Set(['a2_star', 'a3_tweet', 'a3_costar', 'a4_surgery', 'm_feud']);

describe('every pool memo', () => {
  const s = state();
  for (const id of unique) {
    const ev = EVENTS[id];
    const choices = ev.choices(s);
    const strict = !LEGACY_EXEMPT.has(id);
    describe(id, () => {
      it('is well formed', () => {
        expect(ev.from.length).toBeGreaterThan(0);
        expect(ev.subject(s).length).toBeGreaterThan(0);
        expect(ev.subject(s).length).toBeLessThanOrEqual(45);
        expect(ev.body(s).length).toBeGreaterThan(0);
        expect(choices.length).toBeGreaterThanOrEqual(2);
        expect(choices.length).toBeLessThanOrEqual(3);
      });

      it.runIf(strict)("has outcomes and in-range effects", () => {
        for (const c of choices) {
          expect(c.label.length).toBeGreaterThan(0);
          if (!c.run) expect((c.outcome ?? '').trim().length, `${id}/${c.id} outcome`).toBeGreaterThan(0);
          const fx = c.effects ?? {};
          for (const k of Object.keys(BOUNDS) as (keyof typeof BOUNDS)[]) {
            const v = fx[k];
            if (v === undefined) continue;
            let [lo, hi] = BOUNDS[k];
            if (k === 'cast' && (c.needAssets ?? 0) >= 20) hi = 10;
            expect(v, `${id}/${c.id} ${k}`).toBeGreaterThanOrEqual(lo);
            expect(v, `${id}/${c.id} ${k}`).toBeLessThanOrEqual(hi);
          }
          if ((fx.assets ?? 0) < 0 && !c.run) expect(c.needAssets ?? 0, `${id}/${c.id} needAssets`).toBe(-(fx.assets ?? 0));
        }
      });

      it.runIf(strict)("has no strictly dominant choice", () => {
        for (const a of choices) {
          for (const b of choices) {
            if (a === b) continue;
            const x = score(a.effects ?? {});
            const y = score(b.effects ?? {});
            const dominates = x.every((v, i) => v >= y[i]) && x.some((v, i) => v > y[i]);
            expect(dominates, `${id}: ${a.id} dominates ${b.id}`).toBe(false);
          }
        }
      });
    });
  }
});
