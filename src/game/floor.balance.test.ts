/**
 * Balance report for the head coach and the rotation: `FLOOR_BALANCE=1 npx vitest run src/game/floor.balance.test.ts`
 * (FLOOR_N careers per variant, default 150; FLOOR_ONLY=name,name to pick variants).
 */
import { describe, it } from 'vitest';
import { STAFF, first, firstDesk, firstOffice, frontOfficeDesk, play, savvy, savvyDesk, savvyOffice, scatter, scatterOffice, randomDesk, sensible, sensibleDesk, sensibleOffice, sensibleRotation, withOffice, type DeskPolicy, type Policy } from './autoplay';
import { SYSTEM_ORDER, neutralCoach } from './coach';
import { yourTotals } from './engine';
import { floorCast } from './rotation';
import { AUTO_ROTATION } from './rotation';
import type { Coach, GameState, Rotation } from './types';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/** Before every window: a forced coach and rotation (the staff policies are off). */
function forced(desk: DeskPolicy, coach: (s: GameState) => Coach, rot: (s: GameState) => Rotation): DeskPolicy {
  return (s) => {
    const t = structuredClone(s);
    if (t.phase === 'offseason') t.coach = coach(t);
    t.rotation = rot(t);
    const out = desk(t);
    const u = out === t ? t : structuredClone(out);
    if (u.phase === 'offseason') u.coach = coach(u);
    u.rotation = rot(u);
    return u;
  };
}

const rated = (s: GameState, r: number, pick: 'best' | 'worst'): Coach => {
  let best: Coach | null = null;
  let bestCast = pick === 'best' ? -1 : 999;
  for (const sys of SYSTEM_ORDER) {
    const c: Coach = { ...neutralCoach(s.teamId, s.idx), system: sys, ratings: { offence: r, defence: r, development: r, stars: r, playoffs: r } };
    const cast = floorCast(s, s.costars.map((x) => x.id), s.depth, c, AUTO_ROTATION);
    if (pick === 'best' ? cast > bestCast : cast < bestCast) {
      best = c;
      bestCast = cast;
    }
  }
  return best!;
};

const badRotation = (s: GameState): Rotation => ({ auto: false, roles: {}, closing: s.idx % 2 ? 'offence' : 'defence', usage: 'lebron', bench: '' });

describe.runIf(env.FLOOR_BALANCE)('floor balance', () => {
  it('prints title distributions per variant', { timeout: 3_600_000 }, () => {
    const N = Number(env.FLOOR_N ?? 150);
    const only = env.FLOOR_ONLY?.split(',');
    const neutral = (s: GameState) => neutralCoach(s.teamId, s.idx);
    const auto = () => ({ ...AUTO_ROTATION, roles: {} });
    const variants: [string, Policy, DeskPolicy, boolean][] = [
      ['first', first, withOffice(firstDesk, firstOffice), true],
      ['scatter', scatter, withOffice(randomDesk, scatterOffice), true],
      ['sensible', sensible, withOffice(sensibleDesk, sensibleOffice), true],
      ['trade-savvy', savvy, withOffice(savvyDesk, savvyOffice), true],
      ['front-office', savvy, frontOfficeDesk, true],
      ['sensible:neutral', sensible, forced(withOffice(sensibleDesk, sensibleOffice), neutral, auto), false],
      ['front-office:neutral', savvy, forced(frontOfficeDesk, neutral, auto), false],
      ['front-office:nostaff', savvy, frontOfficeDesk, false],
      ['front-office:coachonly', savvy, forced(frontOfficeDesk, (s) => s.coach, auto), true],
      ['front-office:rotonly', savvy, forced(frontOfficeDesk, neutral, sensibleRotation), false],
      ['front-office:sysonly', savvy, forced(frontOfficeDesk, (s) => ({ ...s.coach, ratings: { offence: 5, defence: 5, development: 5, stars: 5, playoffs: 5 } }), auto), false],
      ['front-office:ratingsonly', savvy, forced(frontOfficeDesk, (s) => ({ ...s.coach, system: 'balanced' }), auto), false],
      ['sensible:good', sensible, forced(withOffice(sensibleDesk, sensibleOffice), (s) => rated(s, 7, 'best'), sensibleRotation), false],
      ['sensible:bad', sensible, forced(withOffice(sensibleDesk, sensibleOffice), (s) => rated(s, 3, 'worst'), badRotation), false],
    ];
    for (const [name, policy, desk, staff] of variants) {
      if (only && !only.includes(name)) continue;
      STAFF.enabled = staff;
      const runs = Array.from({ length: N }, (_, i) => play(i + 1 + Number(env.FLOOR_OFFSET ?? 0), 'history', policy, { desk }));
      STAFF.enabled = true;
      const t = runs.map(yourTotals);
      const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
      const coaches = mean(runs.map((r) => r.history.reduce((a, h) => a + h.moves.filter((m) => m.startsWith('Coaching change')).length, 0)));
      console.log(name, {
        rings: mean(t.map((x) => x.rings)).toFixed(2),
        eightPlus: `${((t.filter((x) => x.rings >= 8).length / N) * 100).toFixed(0)}%`,
        finals: mean(t.map((x) => x.finals)).toFixed(1),
        mvps: mean(t.map((x) => x.mvps)).toFixed(1),
        allNba: mean(t.map((x) => x.allNba)).toFixed(1),
        points: mean(t.map((x) => x.points)).toFixed(0),
        games: mean(t.map((x) => x.games)).toFixed(0),
        wear: mean(runs.map((r) => r.wear)).toFixed(0),
        coachChanges: coaches.toFixed(1),
      });
    }
  });
});
