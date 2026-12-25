import { describe, expect, it } from 'vitest';
import { first, firstDesk, firstOffice, frontOfficeDesk, play, randomDesk, savvy, scatter, scatterOffice, sensible, sensibleDesk, sensibleOffice, sensibleRotation, withOffice, type DeskPolicy, type Policy } from './autoplay';
import { BUYOUT_COST, HIRE_COST, SYSTEMS, SYSTEM_ORDER, candidates, changeCost, coachEffects, coachLine, coachWords, hireCoach, incumbentCoach, neutralCoach, staffStatus, systemMod } from './coach';
import { FA_2010, PPG_CURVE, ageAt, seasonLength } from './data';
import { SAVE_VERSION, advance, availabilityPlan, choose, newGame, overall, teamRating } from './engine';
import { EVENTS, midPoolIds, moveTeam } from './events';
import { ownFreeAgents, openFa } from './freeagency';
import { deriveCast, rivalField, syncCast } from './league';
import { FIT_MAX, FIT_MIN, NEUTRAL_FIT, describeStar, fitFor, groupFit, type PlayerDesc, type StarProfile } from './players';
import {
  AUTO_ROTATION,
  AWARD_GAMES,
  PRESETS,
  floorCast,
  floorEffects,
  floorFits,
  floorMod,
  moodOf,
  planTerms,
  projectPlan,
  roleResignFactor,
  setMinutes,
  setRotation,
} from './rotation';
import { currentRoster, expectedCast, projectSeason, throwaway } from './scouting';
import { floorInjuries, marksFor, missedBy, seasonLine, winsBy } from './season';
import { STARS, STAR_BY_ID, starValue } from './stars';
import type { GameState, Rotation, Workload } from './types';

/** A summer state with the given co-stars, a neutral coach and the auto rotation, nothing left in the inbox. */
function summer(idx: number, costars: string[], seed = 1): GameState {
  const s = newGame('history', seed);
  s.idx = idx;
  s.costars = costars.map((id) => ({ id, since: idx - 1 }));
  s.inbox = [];
  s.phase = 'offseason';
  s.assets = 60;
  s.depth = 40;
  s.coach = neutralCoach(s.teamId, idx);
  syncCast(s);
  return s;
}

const fixture = (id: string, profile: Partial<StarProfile>): PlayerDesc => ({
  id,
  name: id,
  pos: 'SF',
  born: 1990,
  from: 10,
  to: 15,
  peak: 16,
  first: 7,
  profile: { shooting: 5, creation: 5, defence: 5, rim: 4, rebounding: 5, durability: 7, ballNeed: 5, archetype: 'test', ...profile },
});

const ROSTERS: [number, string[]][] = [
  [3, ['zydrunas']],
  [7, ['wade', 'bosh']],
  [9, ['wade', 'bosh', 'rallen']],
  [11, ['kyrie', 'love']],
  [12, ['kyrie', 'love', 'cp3']],
  [16, ['davis', 'westbrook']],
  [20, ['davis']],
];

describe('neutral modifiers', () => {
  it('reproduce the old fit and cast exactly', () => {
    for (const [idx, ids] of ROSTERS) {
      const s = summer(idx, ids);
      const group = ids.map(describeStar);
      for (const p of group) expect(fitFor(p, group, idx, NEUTRAL_FIT)).toEqual(fitFor(p, group, idx));
      expect(groupFit(group, idx, floorMod(s))).toEqual(groupFit(group, idx));
      expect(floorCast(s)).toBe(deriveCast(s));
      expect(floorMod(s, ids, neutralCoach(s.teamId, idx), AUTO_ROTATION).weights).toEqual(NEUTRAL_FIT.weights);
      expect(expectedCast(s, currentRoster(s), idx, floorMod(s))).toBeCloseTo(expectedCast(s, currentRoster(s)), 10);
      const fx = floorEffects(s);
      expect([fx.wins, fx.playoff, fx.ppg, fx.load, fx.wearMult, fx.riskMult]).toEqual([0, 0, 0, 0, 1, 1]);
    }
  });

  it('play a season with the old simulator formula, given the same dice', () => {
    const legacy = (s: GameState, dice: number[], seed: number) => {
      const inj = floorInjuries(s, seed);
      const seasonCast = Math.max(0, s.cast - inj.loss);
      const len = seasonLength(s.idx);
      const ovr = overall(s);
      const age = ageAt(s.idx);
      const planned = s.workload === 'heavy' ? 0 : s.workload === 'standard' ? 3 : 10;
      const risk = (2 + s.wear * 0.13 + Math.max(0, age - 34) * 1.1) * (s.workload === 'managed' ? 0.7 : s.workload === 'heavy' ? 1.2 : 1);
      const injured = risk * (0.2 + dice[0] * 1.7) * (dice[1] < 0.08 ? 2.5 : 1);
      const missed = Math.round((planned + injured + s.mods.rest) * (len / 82));
      const games = Math.max(20, Math.min(len, len - missed));
      const minutes = s.workload === 'heavy' ? 2 : s.workload === 'managed' ? -2.5 : 0;
      const rating = teamRating(s, ovr, seasonCast);
      const absence = (len - games) * ((ovr - 74) / 60) * (82 / len);
      const wins82 = Math.max(12, Math.min(70, rating + minutes + s.mods.wins - absence + (dice[2] * 8 - 4)));
      const ppg = Math.max(8, Math.round((PPG_CURVE[s.idx] + (58 - seasonCast) * 0.06 + (s.workload === 'heavy' ? 1.5 : s.workload === 'managed' ? -1.5 : 0) + s.mods.ppg - Math.max(0, s.wear - 55) * 0.05 + (dice[3] * 2.4 - 1.2)) * 10) / 10);
      return { games, wins: Math.round((wins82 / 82) * len), ppg, rating };
    };
    const rng = throwaway(99);
    for (const [idx, ids] of ROSTERS) {
      for (const w of ['heavy', 'standard', 'managed'] as Workload[]) {
        const s = summer(idx, ids, idx);
        s.workload = w;
        s.wear = 30 + idx * 2;
        s.mods = { ppg: 1, wins: -1, rest: 1 };
        for (let k = 0; k < 20; k++) {
          const dice: [number, number, number, number] = [rng(), rng(), rng(), rng()];
          const line = seasonLine(s, dice, 1234 + k);
          const old = legacy(s, dice, 1234 + k);
          expect(line.games).toBe(old.games);
          expect(winsBy(line, line.len, 1, idx)).toBe(old.wins);
          expect(line.ppg).toBe(old.ppg);
          expect(line.rating).toBeCloseTo(old.rating, 10);
        }
      }
    }
  });

  it('keep the trainer memo presets on their old numbers', () => {
    expect(planTerms(PRESETS.heavy)).toEqual({ wins: 2, ppg: 1.5, load: 5.5, risk: 1.2, planned: 0 });
    expect(planTerms(PRESETS.standard)).toEqual({ wins: 0, ppg: 0, load: 3.5, risk: 1, planned: 3 });
    expect(planTerms(PRESETS.managed)).toEqual({ wins: -2.5, ppg: -1.5, load: 1.5, risk: 0.7, planned: 10 });
  });
});

describe('coach systems', () => {
  it('re-weight the fit within bounds, monotonic in the grade they value', () => {
    const lbjMates = [fixture('a', { ballNeed: 8, creation: 8 })];
    for (const sys of SYSTEM_ORDER) {
      const mod = systemMod(sys, 'x');
      let prevShoot = -Infinity;
      let prevDef = -Infinity;
      for (let g = 1; g <= 10; g++) {
        const shoot = fitFor(fixture('x', { shooting: g }), lbjMates, 12, mod).mult;
        const def = fitFor(fixture('x', { defence: g }), lbjMates, 12, mod).mult;
        expect(shoot).toBeGreaterThanOrEqual(prevShoot);
        expect(def).toBeGreaterThanOrEqual(prevDef);
        prevShoot = shoot;
        prevDef = def;
        for (const m of [shoot, def]) {
          expect(m).toBeGreaterThanOrEqual(FIT_MIN);
          expect(m).toBeLessThanOrEqual(FIT_MAX);
        }
      }
    }
    // Pace and space values shooting more, and punishes non-shooters, than neutral.
    const pace = systemMod('pace');
    expect(fitFor(fixture('x', { shooting: 10 }), [], 12, pace).mult).toBeGreaterThan(fitFor(fixture('x', { shooting: 10 }), [], 12).mult);
    expect(fitFor(fixture('x', { shooting: 1 }), [], 12, pace).mult).toBeLessThan(fitFor(fixture('x', { shooting: 1 }), [], 12).mult);
    const defence = systemMod('defence');
    expect(fitFor(fixture('x', { defence: 10, rim: 9 }), [], 12, defence).mult).toBeGreaterThan(fitFor(fixture('x', { defence: 10, rim: 9 }), [], 12).mult);
  });

  it('change any real roster by a bounded amount', () => {
    for (const [idx, ids] of ROSTERS) {
      const s = summer(idx, ids);
      const base = floorFits(s);
      for (const sys of SYSTEM_ORDER) {
        const c = { ...neutralCoach(s.teamId, idx), system: sys };
        const fits = floorFits(s, ids, c);
        for (const id of ids) expect(Math.abs(fits[id].mult - base[id].mult)).toBeLessThanOrEqual(0.15);
        expect(Math.abs(floorCast(s, ids, s.depth, c) - floorCast(s))).toBeLessThanOrEqual(6);
      }
    }
  });

  it('star isolation softens the best co-star overlap; development-first costs wins now', () => {
    const s = summer(12, ['kyrie', 'love', 'cp3']);
    // A roster short of stacked (edges fade as the cast climbs past 60).
    s.depth = 5;
    syncCast(s);
    expect(s.cast).toBeLessThanOrEqual(60);
    const iso = floorFits(s, undefined, { ...s.coach, system: 'iso' });
    const neutral = floorFits(s);
    const best = ['kyrie', 'love', 'cp3'].sort((a, b) => starValue(STAR_BY_ID[b], 12) - starValue(STAR_BY_ID[a], 12))[0];
    expect(iso[best].mult).toBeGreaterThan(neutral[best].mult);
    expect(coachEffects({ ...s.coach, system: 'develop' }).wins).toBeLessThan(0);
    expect(coachEffects({ ...s.coach, system: 'develop' }).youth).toBeGreaterThan(1);
  });

  it('rating effects are bounded and zero at 5', () => {
    for (const r of [1, 5, 10]) {
      const fx = coachEffects({ system: 'balanced', ratings: { offence: r, defence: r, development: r, stars: r, playoffs: r } });
      expect(Math.abs(fx.wins)).toBeLessThanOrEqual(2.2);
      expect(Math.abs(fx.playoff)).toBeLessThanOrEqual(1.5);
      expect(fx.wear).toBeGreaterThanOrEqual(0.75);
      expect(fx.wear).toBeLessThanOrEqual(1.25);
      if (r === 5) expect([fx.wins, fx.playoff, fx.wear, fx.risk, fx.youth, fx.growth]).toEqual([0, 0, 1, 1, 1, 0]);
    }
  });
});

describe('coaches', () => {
  it('are deterministic, fictional, and every team has an incumbent', () => {
    const s = summer(9, ['wade']);
    expect(candidates(s)).toEqual(candidates(structuredClone(s)));
    const pool = candidates(s);
    expect(pool.length).toBeGreaterThanOrEqual(4);
    expect(pool.length).toBeLessThanOrEqual(6);
    expect(new Set(pool.map((c) => c.system)).size).toBe(pool.length);
    expect(new Set(pool.map((c) => c.id)).size).toBe(pool.length);
    const mid = { ...s, phase: 'midseason' as const };
    expect(candidates(mid).length).toBe(4);
    expect(incumbentCoach(5, 'MIA', 7)).toEqual(incumbentCoach(5, 'MIA', 7));
    expect(incumbentCoach(5, 'MIA', 7)).not.toEqual(incumbentCoach(6, 'MIA', 7));
    // Every one has plain words for the simple screens, and nobody on a list reads the same as another.
    expect(coachLine('Pace-and-space first-timer')).toBe('First-time coach. Plays fast, lots of threes.');
    expect(coachLine('Star-isolation veteran head coach')).toBe('Veteran coach. Gives the ball to his stars.');
    for (let seed = 1; seed < 60; seed++) {
      const pool = [incumbentCoach(seed, 'CLE', seed % 24), neutralCoach('CLE', 1), ...candidates({ ...s, career: seed })];
      for (const c of pool) {
        const w = coachWords(c.archetype);
        expect(w.style && w.needs, c.archetype).toBeTruthy();
        expect(`${w.who} ${w.style} ${w.needs}`).not.toMatch(/pace|space|isolation|motion|first-timer|analytics|system|archetype/i);
      }
      const lines = pool.slice(2).map((c) => coachLine(c.archetype));
      expect(new Set(lines).size).toBe(lines.length);
    }
    // No real coach names or stand-ins: archetype and background only.
    const real = /popovich|spoelstra|kerr|riley|jackson|rivers|lue|vogel|blatt|ham\b|redick|d'antoni|carlisle|budenholzer|malone|nurse|mazzulla|thibodeau|stevens|brown|silas|walton/i;
    for (let seed = 1; seed < 40; seed++) {
      for (const c of [incumbentCoach(seed, 'CLE', seed % 24), ...candidates({ ...s, career: seed })]) {
        expect(`${c.archetype} ${c.background}`).not.toMatch(real);
        expect(c.archetype).not.toMatch(/[A-Z][a-z]+ [A-Z][a-z]+$/);
        for (const v of Object.values(c.ratings)) {
          expect(v).toBeGreaterThanOrEqual(1);
          expect(v).toBeLessThanOrEqual(10);
        }
      }
    }
  });

  it('cost a buyout, patience and trust to replace, once a window', () => {
    const s = summer(10, ['wade', 'bosh']);
    s.coach = { ...incumbentCoach(1, s.teamId, 9), until: 11, tier: 'premium', rapport: 80 };
    const target = candidates(s)[0];
    const cost = changeCost(s, target);
    expect(cost.buyout).toBe(2 * BUYOUT_COST.premium);
    expect(cost.hire).toBe(HIRE_COST[target.tier]);
    expect(cost.trust).toBeLessThan(0);
    const r = hireCoach(s, target.id);
    expect(r.ok).toBe(true);
    expect(r.state.assets).toBe(s.assets - cost.assets);
    expect(r.state.patience).toBe(Math.max(0, Math.min(100, s.patience + cost.patience)));
    expect(r.state.trust).toBe(Math.max(0, Math.min(100, s.trust + cost.trust)));
    expect(r.state.coach.since).toBe(10);
    expect(r.state.news.join(' ')).toContain('Coaching change');
    expect(staffStatus(r.state).open).toBe(false);
    expect(hireCoach(r.state, candidates(r.state)[1].id).ok).toBe(false);
    // An expired deal costs no buyout; the deadline costs half as much again.
    const free = { ...s, coach: { ...s.coach, until: 9 } };
    expect(changeCost(free, target).buyout).toBe(0);
    const mid = { ...s, phase: 'midseason' as const };
    const midTarget = candidates(mid)[0];
    expect(changeCost(mid, midTarget).hire).toBe(Math.round(HIRE_COST[midTarget.tier] * 1.5));
    expect(changeCost(mid, midTarget).buyout).toBe(Math.round(1.5 * BUYOUT_COST.premium * 1.5));
    // Not enough chips: refused, state untouched.
    const poor = { ...s, assets: 0 };
    expect(hireCoach(poor, target.id).ok).toBe(cost.assets === 0);
  });

  it('follow him: a new team has its own incumbent coach', () => {
    const s = newGame('history', 3);
    s.idx = 7;
    moveTeam(s, FA_2010[0], 70, 'test');
    expect(s.coach.teamId).toBe(FA_2010[0].teamId);
    expect(s.coach).toEqual(incumbentCoach(s.career, FA_2010[0].teamId, 7));
  });
});

describe('rotation', () => {
  const rotations = (ids: string[]): Rotation[] => {
    const out: Rotation[] = [];
    for (const usage of ['lebron', 'shared', 'costar'] as const)
      for (const closing of ['offence', 'balanced', 'defence'] as const)
        for (const role of ['starter', 'sixth', 'reserve'] as const) out.push({ auto: false, roles: Object.fromEntries(ids.map((id, i) => [id, i === ids.length - 1 ? role : 'starter'])), usage, closing, bench: ids[0] ?? '' });
    return out;
  };

  it('has bounded effects', () => {
    for (const [idx, ids] of ROSTERS) {
      const s = summer(idx, ids);
      for (const rot of rotations(ids)) {
        const fx = floorEffects(s, ids, s.coach, rot);
        expect(Math.abs(fx.wins)).toBeLessThanOrEqual(3);
        expect(Math.abs(fx.playoff)).toBeLessThanOrEqual(1.5);
        expect(fx.ppg).toBeGreaterThanOrEqual(-2.5);
        expect(fx.ppg).toBeLessThanOrEqual(2);
        expect(Math.abs(fx.load)).toBeLessThanOrEqual(0.8);
        expect(Math.abs(floorCast(s, ids, s.depth, s.coach, rot) - s.cast)).toBeLessThanOrEqual(12);
      }
    }
  });

  it('a sixth-man role removes most of a second creator overlap; a reserve star is unhappy and costs more to keep', () => {
    const s = summer(12, ['kyrie', 'love', 'cp3']);
    s.depth = 5;
    syncCast(s);
    const base: Rotation = { auto: false, roles: { kyrie: 'starter', love: 'starter', cp3: 'starter' }, usage: 'shared', closing: 'balanced', bench: '' };
    const sixth: Rotation = { ...base, roles: { ...base.roles, cp3: 'sixth' } };
    const overlap = (r: Rotation) => floorFits(s, undefined, s.coach, r).cp3.parts.find((p) => p.key === 'overlap')!.delta;
    expect(Math.abs(overlap(sixth))).toBeLessThan(Math.abs(overlap(base)) * 0.3);
    const buried: Rotation = { ...base, roles: { ...base.roles, kyrie: 'reserve' } };
    const t = { ...s, rotation: buried };
    expect(moodOf(t, 'kyrie').mood).toBe('unhappy');
    expect(roleResignFactor(t, 'kyrie')).toBe(1.5);
    expect(roleResignFactor({ ...s, rotation: { ...AUTO_ROTATION } }, 'kyrie')).toBe(1);
    // The free-agency board prices it in.
    const fa = summer(15, ['kyrie']);
    fa.contracts = {};
    openFa(fa);
    fa.fa!.pending = ['kyrie'];
    const calm = ownFreeAgents(fa)[0].cost;
    const upset = ownFreeAgents({ ...fa, rotation: { ...buried, roles: { kyrie: 'reserve' } } })[0].cost;
    expect(upset).toBeGreaterThan(calm);
  });

  it('LeBron-heavy usage adds to his scoring and wear; co-star-led takes away', () => {
    const s = summer(9, ['wade', 'bosh']);
    const heavy = floorEffects(s, undefined, s.coach, { ...AUTO_ROTATION, auto: false, usage: 'lebron' });
    const led = floorEffects(s, undefined, s.coach, { ...AUTO_ROTATION, auto: false, usage: 'costar' });
    expect(heavy.ppg).toBeGreaterThan(0);
    expect(heavy.load).toBeGreaterThan(0);
    expect(led.ppg).toBeLessThan(0);
    expect(led.load).toBeLessThan(0);
  });

  it('changes only in the summer and at the deadline', () => {
    const s = summer(9, ['wade']);
    const rot = sensibleRotation(s);
    expect(setRotation(s, rot).rotation).toEqual(rot);
    const recap = { ...s, phase: 'recap' as const };
    expect(setRotation(recap, rot)).toBe(recap);
    expect(setMinutes(s, PRESETS.standard).minutes).toBe(null);
    expect(setMinutes(s, { target: 38, b2b: 'play', post: 'rest', last: 'play' }).minutes?.target).toBe(38);
  });
});

describe('minutes plan', () => {
  it('projects games and wins that match the simulator on average', () => {
    for (const [idx, ids] of [[9, ['wade', 'bosh']], [21, ['davis']]] as [number, string[]][]) {
      const s = summer(idx, ids);
      s.wear = 45;
      for (const plan of [PRESETS.heavy, PRESETS.managed, { target: 38 as const, b2b: 'rest' as const, post: 'rest' as const, last: 'play' as const }]) {
        const h = { ...s, minutes: plan };
        const proj = projectPlan(h, plan);
        const rng = throwaway(idx * 7);
        let games = 0;
        let wins = 0;
        const N = 1500;
        for (let k = 0; k < N; k++) {
          const line = seasonLine(h, [rng(), rng(), rng(), rng()], 77);
          games += line.games;
          wins += winsBy(line, line.len, 77, idx);
        }
        expect(Math.abs(games / N - proj.games)).toBeLessThan(2);
        // Projections use expected co-star availability rather than this seed's injuries.
        expect(Math.abs(wins / N - proj.wins)).toBeLessThan(2.5);
      }
    }
  });

  it('warns when a late-career plan falls under the 65-game floor', () => {
    const s = summer(21, ['davis']);
    s.wear = 70;
    const rest = projectPlan(s, { target: 32, b2b: 'rest', post: 'rest', last: 'rest' });
    expect(rest.games).toBeLessThan(AWARD_GAMES);
    expect(rest.under65).toBe(true);
    const early = summer(10, ['wade']);
    expect(projectPlan(early, { target: 32, b2b: 'rest', post: 'rest', last: 'rest' }).under65).toBe(false);
  });

  it('the trainer memo picks a preset and drops a custom plan', () => {
    let s = newGame('history', 4);
    s = choose(s, 'welcome', 'ok');
    s.minutes = { target: 38, b2b: 'play', post: 'rest', last: 'play' };
    s = choose(s, 'workload', 'heavy');
    expect(s.minutes).toBe(null);
    expect(s.workload).toBe('heavy');
  });
});

/** Play a career to its first midseason in a given season, answering every memo with the first choice. */
function toMidseason(seed: number, idx: number): GameState {
  let s = newGame('history', seed);
  for (let guard = 0; guard < 500; guard++) {
    const open = s.inbox.find((i) => !i.resolved);
    if (open) {
      const c = EVENTS[open.id].choices(s).find((x) => (x.needAssets ?? 0) <= s.assets)!;
      s = choose(s, open.id, c.id);
      continue;
    }
    if (s.phase === 'midseason' && s.idx === idx) return s;
    s = advance(s);
  }
  throw new Error('did not reach midseason');
}

describe('three checkpoints', () => {
  it('add up to the final record, and the deadline record is locked in', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = play(seed, 'history', seed % 2 ? sensible : scatter, { desk: seed % 2 ? withOffice(sensibleDesk, sensibleOffice) : undefined });
      for (const h of s.history) {
        const [a, b, c] = h.reports!;
        const marks = marksFor(h.idx);
        expect([a.at, b.at, c.at]).toEqual(marks);
        expect(a.wins).toBeLessThanOrEqual(b.wins);
        expect(b.wins).toBeLessThanOrEqual(c.wins);
        expect(c.wins).toBeLessThanOrEqual(h.wins);
        expect(b.wins - a.wins).toBeLessThanOrEqual(b.at - a.at);
        expect(c.wins - b.wins).toBeLessThanOrEqual(c.at - b.at);
        expect(h.wins - c.wins).toBeLessThanOrEqual(seasonLength(h.idx) - c.at);
        for (const r of [a, b, c]) {
          expect(r.wins + r.losses).toBe(r.at);
          expect(r.lebron.games).toBeLessThanOrEqual(r.at);
          expect(r.suggestions.length).toBeGreaterThanOrEqual(1);
          expect(r.suggestions.length).toBeLessThanOrEqual(3);
        }
        expect(a.lebron.games).toBeLessThanOrEqual(b.lebron.games);
        expect(c.lebron.games).toBeLessThanOrEqual(h.games);
        expect(h.plan).toBeTruthy();
      }
    }
  });

  it('a change at the deadline keeps the first stretch and moves only the rest', () => {
    const s = toMidseason(5, 9);
    expect(s.reports).toHaveLength(2);
    const locked = s.run!.locked;
    expect(s.reports[1].wins).toBe(locked.wins);
    // To the season review, past the playoffs when they were made.
    const finish = (x: GameState) => (x.phase === 'playoffs' ? advance(x) : x);
    const same = finish(advance(s));
    const changed = finish(advance({ ...setRotation(s, { auto: false, roles: {}, usage: 'costar', closing: 'defence', bench: '' }), coach: { ...s.coach, ratings: { offence: 10, defence: 10, development: 5, stars: 5, playoffs: 5 } } }));
    const h1 = same.history[same.history.length - 1];
    const h2 = changed.history[changed.history.length - 1];
    expect(h1.reports![1]).toEqual(s.reports[1]);
    expect(h2.reports![1]).toEqual(s.reports[1]);
    expect(h2.reports![0]).toEqual(s.reports[0]);
    // The rest of the season follows the better team.
    expect(h2.wins).toBeGreaterThanOrEqual(h1.wins);
    expect(h2.wins - h2.reports![1].wins).toBeLessThanOrEqual(seasonLength(9) - marksFor(9)[1]);
  });

  it('his games by checkpoint add up to his season', () => {
    const s = summer(14, ['kyrie', 'love']);
    const rng = throwaway(3);
    for (let k = 0; k < 200; k++) {
      const line = seasonLine({ ...s, workload: (['heavy', 'standard', 'managed'] as Workload[])[k % 3] }, [rng(), rng(), rng(), rng()], k);
      let prev = 0;
      for (let g = 0; g <= line.len; g += 7) {
        const m = missedBy(line, g, k, 14);
        expect(m).toBeGreaterThanOrEqual(prev);
        expect(m).toBeLessThanOrEqual(g);
        prev = m;
      }
      expect(missedBy(line, line.len, k, 14)).toBe(line.len - line.games);
    }
  });
});

describe('previews', () => {
  it('never advance the save rng or change the state', () => {
    const s = toMidseason(8, 12);
    const before = structuredClone(s);
    for (const c of candidates(s)) {
      changeCost(s, c);
      projectSeason({ ...s, coach: c }, currentRoster(s), 100);
      floorCast(s, undefined, undefined, c);
    }
    projectPlan(s, PRESETS.heavy);
    projectPlan(s, { target: 34, b2b: 'rest', post: 'rest', last: 'rest' });
    floorEffects(s);
    availabilityPlan(s);
    expect(s).toEqual(before);
  });
});

describe('careers with the coach and the rotation', () => {
  it('finish with every policy, never put a star on two teams, and stay JSON-serialisable', () => {
    const policies: [Policy, DeskPolicy | undefined][] = [
      [first, withOffice(firstDesk, firstOffice)],
      [scatter, withOffice(randomDesk, scatterOffice)],
      [sensible, withOffice(sensibleDesk, sensibleOffice)],
      [savvy, frontOfficeDesk],
    ];
    let changes = 0;
    let custom = 0;
    for (const [i, [policy, desk]] of policies.entries()) {
      for (let seed = 1; seed <= 6; seed++) {
        const s = play(seed * 10 + i, seed % 2 ? 'history' : 'lottery', policy, {
          desk,
          onStep: (x) => {
            const mine = new Set(x.costars.map((c) => c.id));
            for (const r of rivalField(x)) for (const id of r.stars) expect(mine.has(id)).toBe(false);
            expect(x.coach.teamId).toBe(x.teamId);
            if (x.phase === 'midseason') expect(JSON.parse(JSON.stringify(x))).toEqual(x);
            if (!x.rotation.auto) custom++;
          },
        });
        expect(s.phase).toBe('finale');
        expect(s.history).toHaveLength(24);
        expect(JSON.parse(JSON.stringify(s))).toEqual(s);
        changes += s.history.reduce((a, h) => a + h.moves.filter((m) => m.startsWith('Coaching change')).length, 0);
      }
    }
    expect(changes).toBeGreaterThan(0);
    expect(custom).toBeGreaterThan(0);
  });

  it('is deterministic and uses SAVE_VERSION 6', () => {
    expect(SAVE_VERSION).toBe(6);
    const a = play(4, 'history', savvy, { desk: frontOfficeDesk });
    const b = play(4, 'history', savvy, { desk: frontOfficeDesk });
    expect(a).toEqual(b);
    expect(newGame('history', 1).version).toBe(6);
    expect(STARS.length).toBeGreaterThan(0);
    expect(SYSTEMS.balanced.weights).toEqual(NEUTRAL_FIT.weights);
  });
});

describe('midseason memos and the record', () => {
  /** A midseason state whose reports say the team is `wins` of 50 at the deadline, with the given recent form. */
  const atDeadline = (act: number, wins50: number, wins20: number, seed: number): GameState => {
    const idx = [2, 7, 13, 20][act - 1];
    const s = toMidseason(3, idx);
    s.reports = s.reports.map((r, i) => ({ ...r, wins: i === 0 ? wins20 : wins50, losses: (i === 0 ? 20 : 50) - (i === 0 ? wins20 : wins50), seed }));
    return s;
  };

  it('never run the pool dry, whatever the record', () => {
    for (const act of [1, 2, 3, 4])
      for (const [w50, w20, seed] of [[40, 16, 1], [25, 10, 8], [12, 6, 14], [37, 15, 2]] as [number, number, number][]) {
        const s = atDeadline(act, w50, w20, seed);
        const pool = midPoolIds(act).filter((id) => EVENTS[id].when?.(s) ?? true);
        expect(pool.length, `act ${act} at ${w50}-${50 - w50}`).toBeGreaterThanOrEqual(10);
      }
  });

  it('send the losing-streak memo only when the record supports it', () => {
    const good = atDeadline(2, 37, 15, 2);
    expect(EVENTS.m_skid.when!(good)).toBe(false);
    expect(EVENTS.m_a2_seed.when!(good)).toBe(true);
    const bad = atDeadline(2, 22, 11, 9);
    expect(EVENTS.m_skid.when!(bad)).toBe(true);
    expect(EVENTS.m_a2_seed.when!(bad)).toBe(false);
  });

  it('change the coach for real, or back him', () => {
    const s = atDeadline(3, 22, 11, 9);
    s.assets = 60;
    s.inbox = [{ id: 'm_skid' }];
    const changed = choose(s, 'm_skid', 'a');
    expect(changed.coach.id).not.toBe(s.coach.id);
    expect(changed.assets).toBeLessThan(s.assets);
    expect(changed.news.join(' ')).toContain('Coaching change at the deadline');
    const backed = choose(s, 'm_skid', 'b');
    expect(backed.coach.id).toBe(s.coach.id);
    expect(backed.coach.rapport).toBe(Math.min(100, s.coach.rapport + 8));
  });

  it('explain the games he has missed', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = toMidseason(seed, 8 + seed);
      for (const r of s.reports) expect(r.lebron.why).toBeTruthy();
    }
  });
});

describe('stacked rosters and champions', () => {
  it('fade coaching and rotation edges as the cast climbs, and scout a champion', () => {
    const s = summer(12, ['kyrie', 'love', 'cp3']);
    const rot: Rotation = { auto: false, roles: { kyrie: 'starter', love: 'starter', cp3: 'sixth' }, usage: 'shared', closing: 'balanced', bench: 'kyrie' };
    const lean = { ...s, depth: 5 };
    syncCast(lean);
    const full = { ...lean, rotation: rot };
    const stacked = { ...s, depth: 60, rotation: rot };
    syncCast(stacked);
    expect(floorEffects(stacked).wins).toBeLessThan(floorEffects(full).wins);
    const champ = { ...full, history: [{ ...structuredClone(play(1, 'history', first).history[11]), idx: 11, playoff: 5 as const, teamId: full.teamId }] };
    expect(floorEffects(champ).wins).toBeLessThanOrEqual(floorEffects(full).wins / 2 + 0.05);
  });
});
