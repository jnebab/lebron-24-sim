import { describe, expect, it } from 'vitest';
import { badCoach, frontOfficeDesk, greedyCoach, neutralCoaching, play, savvy, scatter, sensibleCoach } from './autoplay';
import { advance, repairSave } from './engine';
import {
  ADJUST,
  HEAVY_NIGHTS,
  HOME_EDGE,
  LEGS_OK,
  MAX_EXTRA_WEAR,
  NEUTRAL,
  bestShot,
  bracketOrder,
  bracketView,
  callOptions,
  extraWear,
  homeGame,
  lastShot,
  legsAfter,
  legsTonight,
  legsWord,
  losses,
  nextGame,
  nextGameEffect,
  nextOpponent,
  oppStars,
  playGame,
  playSeries,
  postResult,
  runOver,
  seriesProb,
  seriesWords,
  setCalls,
  solveLogit,
  untouched,
  winChance,
  wins,
} from './playoffs';
import type { Calls, GameState, PostRun } from './types';

const DESK = { desk: frontOfficeDesk };

/** Every playoffs opened and every midseason left by one career, in order. */
function season(seed: number, policy = savvy) {
  const opened: GameState[] = [];
  const mid: GameState[] = [];
  const recaps: GameState[] = [];
  let prev: GameState | null = null;
  play(seed, 'history', policy, {
    ...DESK,
    onStep: (s) => {
      if (s.phase === 'midseason' && s.inbox.every((i) => i.resolved)) prev = s;
      if (s.phase === 'playoffs' && s.post!.stage === 'game' && untouched(s.post!)) {
        opened.push(s);
        mid.push(prev!);
      }
      if (s.phase === 'recap') recaps.push(s);
    },
  });
  return { opened, mid, recaps };
}

const { opened, mid, recaps } = season(7);
const all = [...opened, ...season(8).opened, ...season(9).opened];
const text = (s: GameState) => JSON.stringify(s);
const alt = (s: GameState, k: number): GameState => ({ ...structuredClone(s), seed: (s.seed + 7919 * k) | 0 });
/** Plays the run out on fixed calls and the best option at the last shot, one step at a time. */
function runOut(s: GameState, calls: Calls = NEUTRAL, each?: (before: GameState, after: GameState) => void): GameState {
  for (let guard = 0; guard < 200 && s.post!.stage !== 'over'; guard++) {
    const st = s.post!.stage;
    const next = st === 'game' ? playGame(s, calls) : st === 'shot' ? lastShot(s, bestShot(s.post!.shot!)) : nextGame(s);
    each?.(s, next);
    s = next;
  }
  return s;
}

/** The first state on the way through these careers that fits. */
function find(fits: (s: GameState) => boolean, calls: Calls = NEUTRAL): GameState {
  for (let k = 0; k < 40; k++) {
    for (const s of all) {
      let hit: GameState | null = null;
      runOut(k ? alt(s, k) : s, calls, (_, after) => {
        if (!hit && fits(after)) hit = after;
      });
      if (hit) return hit;
    }
  }
  throw new Error('no such state');
}

describe('the arithmetic of a series', () => {
  it('turns a series chance into a game chance that gives it back, to eight digits', () => {
    for (const p of [0.02, 0.1, 0.27, 0.5, 0.63, 0.9, 0.985]) {
      for (const home of [true, false]) {
        for (const edge of [0, HOME_EDGE]) expect(seriesProb(solveLogit(p, home, edge), home, edge)).toBeCloseTo(p, 8);
      }
    }
  });

  it('gives an even team with home court a little more than half, and its opponent the rest', () => {
    const p = seriesProb(0, true);
    expect(p).toBeGreaterThan(0.51);
    expect(p).toBeLessThan(0.55);
    expect(seriesProb(0, false)).toBeCloseTo(1 - p, 10);
    expect(seriesProb(0, true, HOME_EDGE, 3, 0)).toBeGreaterThan(0.9);
  });

  it('plays 2-2-1-1-1', () => {
    const s = opened[0];
    const games = (n: number) => ({ ...s.post!.series, home: true, games: Array.from({ length: n }, () => ({ home: true, won: true, us: 1, them: 0, pts: 1 })) });
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => homeGame(games(n)))).toEqual([true, true, false, false, true, false, true]);
  });
});

describe('opening the playoffs', () => {
  it('opens a bracket of sixteen with the same seeds as the simulator, and draws nothing from the save', () => {
    for (let i = 0; i < opened.length; i++) {
      const s = opened[i];
      expect(s.phase).toBe('playoffs');
      expect(s.inbox).toEqual([]);
      const { post } = s;
      expect(new Set([...post!.seeds.E, ...post!.seeds.W]).size).toBe(16);
      expect(post!.rounds[0]).toHaveLength(8);
      expect(post!.rounds[0].filter((t) => t.a === s.teamId || t.b === s.teamId)).toHaveLength(1);
      expect(Object.values(post!.field).every(Number.isFinite)).toBe(true);
      const seeds = post!.seeds[post!.seeds.E.includes(s.teamId) ? 'E' : 'W'];
      const at = bracketOrder(seeds).indexOf(s.teamId) ^ 1;
      expect(post!.series.opp).toBe(bracketOrder(seeds)[at]);
      expect(post!.legs).toBe(100);
    }
  });

  it('goes straight to the review when the playoffs are missed', () => {
    let missed = 0;
    for (let seed = 1; seed < 9 && !missed; seed++) {
      play(seed, 'lottery', scatter, {
        onStep: (s) => {
          if (s.phase !== 'recap') return;
          const r = s.history[s.history.length - 1];
          if (r.playoff > 0) return;
          missed++;
          expect(r.series).toBeUndefined();
          expect(s.post).toBeNull();
        },
      });
    }
    expect(missed).toBeGreaterThan(0);
  });
});

describe('skipping', () => {
  it('without a game played, is the old simulator: same dice, same season, and series that match the log', () => {
    expect(recaps.length).toBe(24);
    for (const s of opened) {
      const a = advance(s);
      const b = advance(structuredClone(s));
      expect(text(a)).toBe(text(b));
      expect(a.phase).toBe('recap');
      expect(a.post).toBeNull();
      const r = a.history[a.history.length - 1];
      expect(r.series!.length).toBe(r.playoffLog.length);
      r.series!.forEach((x, i) => expect(r.playoffLog[i].endsWith(` in ${x.w + x.l}.`)).toBe(true));
      // Changing a call before the first game is not a game played.
      expect(text(advance(setCalls(s, { minutes: 'all', defence: 'star', offence: 'threes' })))).toBe(text(a));
    }
  });

  it('part of the way through keeps what was played', () => {
    for (const s of opened.slice(0, 8)) {
      const one = runOut(s, NEUTRAL, undefined);
      expect(runOver(one.post!)).toBe(true);
      const g1 = playGame(s, NEUTRAL);
      const end = advance(g1);
      expect(end.phase).toBe('recap');
      const r = end.history[end.history.length - 1];
      expect(r.series![0].opp).toBe(s.post!.series.opp);
      if (g1.post!.stage === 'result' && g1.post!.last!.won) expect(r.series![0].w).toBeGreaterThanOrEqual(1);
      // Neutral calls and the best last shot are what the skip plays, so the two roads meet.
      expect(r.series).toEqual(one.post!.done);
    }
  });

  it('writes the log in the same words as the simulator', () => {
    const line = /^(First round|Second round|Conference finals|Finals): (beat|lost to) .+ in [4-7]\.$/;
    for (const s of opened.slice(0, 6)) {
      const done = runOut(s);
      const res = postResult(done, done.post!);
      expect(res.log.every((x) => line.test(x))).toBe(true);
      const r = advance(done).history.at(-1)!;
      expect(r.playoffLog).toEqual(res.log);
      expect(r.champion).toBe(done.post!.champion);
      expect(r.playoff === 5).toBe(done.post!.champion === s.teamId);
    }
  });
});

describe('fair odds', () => {
  it('wins a series on neutral calls as often as the simulator says', { timeout: 60_000 }, () => {
    let n = 0;
    let won = 0;
    let want = 0;
    let vary = 0;
    for (const base of all) {
      for (let k = 1; k <= 30; k++) {
        // Another set of dice for the same matchup.
        let s = alt(base, k);
        const { series } = s.post!;
        const p = seriesProb(series.logit, series.home, s.idx === 16 ? 0 : HOME_EDGE);
        while (s.post!.done.length === 0) s = s.post!.stage === 'shot' ? lastShot(s, bestShot(s.post!.shot!)) : s.post!.stage === 'result' ? nextGame(s) : playGame(s, NEUTRAL);
        n++;
        won += s.post!.done[0].w === 4 ? 1 : 0;
        want += p;
        vary += p * (1 - p);
      }
    }
    expect(n).toBeGreaterThan(2000);
    expect(Math.abs(won - want) / Math.sqrt(vary)).toBeLessThan(3);
  });

  it('wins single games as often as the screen says, with calls and last shots', { timeout: 60_000 }, () => {
    let n = 0;
    let z = 0;
    let vary = 0;
    for (const base of all) {
      for (let k = 1; k <= 6; k++) {
        runOut(alt(base, 100 + k), { minutes: 'normal', defence: 'star', offence: 'threes' }, (before, after) => {
          if (before.post!.stage !== 'game' && before.post!.stage !== 'shot') return;
          if (after.post!.stage !== 'result') return;
          const p = winChance({ ...before, post: { ...before.post!, calls: after.post!.calls } });
          n++;
          z += (after.post!.last!.won ? 1 : 0) - p;
          vary += p * (1 - p);
        });
      }
    }
    expect(n).toBeGreaterThan(3000);
    expect(Math.abs(z) / Math.sqrt(vary)).toBeLessThan(3);
  });
});

describe('no second chances', () => {
  it('gives the same playoffs from the same state, through a reload at any step', () => {
    const reload = (s: GameState) => repairSave(JSON.parse(text(s)) as GameState);
    for (const s of opened.slice(0, 5)) {
      let a = s;
      let b = reload(s);
      for (let guard = 0; guard < 200 && a.post!.stage !== 'over'; guard++) {
        const step = (x: GameState) => sensibleCoach(x);
        a = step(a);
        b = reload(step(reload(b)));
        expect(text(b)).toBe(text(a));
      }
      expect(text(advance(b))).toBe(text(advance(a)));
    }
  });

  it('never moves the dice of the save, whatever is played or looked at', () => {
    for (const s of opened.slice(0, 5)) {
      const was = text(s);
      callOptions(s);
      winChance(s);
      bracketView(s);
      setCalls(s, { ...NEUTRAL, minutes: 'all' });
      runOut(s, NEUTRAL, (_, after) => expect(after.seed).toBe(s.seed));
      playSeries(s);
      expect(text(s)).toBe(was);
    }
  });

  it('does not let a different call change the luck, only the odds', () => {
    // The die for a game is fixed before the calls: a night won at 40% is still won at 45%.
    let compared = 0;
    for (const s of all) {
      const a = playGame(s, NEUTRAL);
      const b = playGame(s, { ...NEUTRAL, minutes: 'all' });
      if (a.post!.last?.won) {
        compared++;
        expect(b.post!.last!.won).toBe(true);
      }
    }
    expect(compared).toBeGreaterThan(10);
  });

  it('holds a last shot through a reload, and refuses anything but its options', () => {
    const s = find((x) => x.post!.stage === 'shot');
    const back = JSON.parse(text(s)) as GameState;
    expect(playGame(back)).toBe(back);
    expect(playSeries(back)).toBe(back);
    expect(nextGame(back)).toBe(back);
    expect(lastShot(back, 'pray')).toBe(back);
    const id = s.post!.shot!.options[0].id;
    expect(text(lastShot(back, id))).toBe(text(lastShot(s, id)));
  });
});

describe('the calls', () => {
  const minutes = ['save', 'normal', 'all'] as const;
  const defences = ['team', 'star', 'paint'] as const;
  const offences = ['normal', 'lebron', 'share', 'threes'] as const;

  it('move one game by at most nine points up, and show the change they make', { timeout: 60_000 }, () => {
    let best = 0;
    let worst = 0;
    const look = (s: GameState) => {
      const base = winChance(s, NEUTRAL);
      for (const m of minutes) for (const d of defences) for (const o of offences) {
        const c = winChance(s, { minutes: m, defence: d, offence: o }) - base;
        best = Math.max(best, c);
        worst = Math.min(worst, c);
      }
    };
    for (const s of all) runOut(s, NEUTRAL, (b) => b.post!.stage === 'game' && look(b));
    expect(best).toBeGreaterThan(0.06);
    expect(best).toBeLessThanOrEqual(0.09);
    expect(worst).toBeGreaterThan(-0.17);
    for (const s of all) {
      for (const g of callOptions(s)) {
        expect(g.options.length).toBeLessThanOrEqual(4);
        for (const o of g.options) {
          expect(o.chance).toBeCloseTo(winChance(s, { ...s.post!.calls, [g.key]: o.id }), 10);
          expect(Number.isInteger(o.delta)).toBe(true);
          expect(o.why.length, o.why).toBeLessThan(72);
          expect(`${o.label}${o.short}${o.why}`).not.toMatch(/—/);
        }
      }
    }
  });

  /** Tonight's options for the defence and the offence, by id. */
  const tactics = (s: GameState) => Object.fromEntries(callOptions(s, NEUTRAL).slice(1).flatMap((g) => g.options.map((o) => [o.id, { ...o, key: g.key }])));
  /** Plays one game to its result, and on to the next night. */
  const night = (s: GameState, calls: Calls) => {
    const g = playGame(s, calls);
    return nextGame(g.post!.stage === 'shot' ? lastShot(g, bestShot(g.post!.shot!)) : g);
  };

  it('stop working once used, and come back in full after two games left alone', () => {
    let tried = 0;
    for (const s of all) {
      // Not the threes: whether a wild game helps changes with the floor and the odds.
      const good = Object.values(tactics(s)).filter((o) => o.id !== 'threes').sort((a, b) => b.delta - a.delta)[0];
      if (good.delta < 2) continue;
      const use = { ...NEUTRAL, [good.key]: good.id } as Calls;
      const after = [night(s, use)];
      while (after.length < 3 && after.at(-1)!.post!.stage === 'game') after.push(night(after.at(-1)!, NEUTRAL));
      if (after.length < 3 || after[2].post!.stage !== 'game') continue;
      tried++;
      const seen = after.map((x) => tactics(x)[good.id]);
      expect(seen.map((o) => o.back)).toEqual([2, 1, 0]);
      expect(seen[0].why).toBe('They have adjusted to this. It will work again in two games.');
      expect(seen[1].why).toBe('They have adjusted to this. It will work again next game.');
      expect(seen[0].chance).toBeLessThan(winChance(after[0], NEUTRAL));
      expect(seen[1].chance).toBeLessThan(winChance(after[1], NEUTRAL));
      // In full: as if it had never been used.
      const never = structuredClone(after[2]);
      never.post!.series.seen = {};
      expect(after[2].post!.series.seen).toEqual({});
      expect(seen[2].chance).toBe(tactics(never)[good.id].chance);
      expect(seen[2].why).toBe(tactics(never)[good.id].why);
      // Used again while they are ready, the wait starts over.
      expect(tactics(night(after[0], use))[good.id].back).toBe(ADJUST);
    }
    expect(tried).toBeGreaterThan(4);
  });

  it('promise nothing about a call that would not help anyway', () => {
    let bad = 0;
    for (const s of all) {
      for (const o of Object.values(tactics(s))) {
        if (o.delta >= 0) continue;
        const used = structuredClone(s);
        used.post!.series.seen = { [o.id]: 2 };
        expect(tactics(used)[o.id]).toEqual(o);
        bad++;
      }
    }
    expect(bad).toBeGreaterThan(20);
  });

  it('say so when a call has no games left to come back in', () => {
    const s = structuredClone(opened[0]);
    const lost = { home: true, won: false, us: 90, them: 99, pts: 20 };
    const words = (played: number, back: number) => {
      s.post!.series.games = Array.from({ length: played }, (_, i) => ({ ...lost, won: i % 2 === 0 }));
      s.post!.series.seen = { star: back };
      return tactics(s).star.why;
    };
    expect(words(4, 2)).toBe('They have adjusted to this. It will work again in two games.');
    expect(words(5, 1)).toBe('They have adjusted to this. It will work again next game.');
    expect(words(5, 2)).toBe('They have adjusted to this. It will not work again this series.');
    expect(words(6, 1)).toBe('They have adjusted to this. It will not work again this series.');
  });

  it('leave something to decide all series long, for someone who changes them', { timeout: 60_000 }, () => {
    const rounds = [0, 1, 2, 3].map(() => ({ games: 0, good: 0 }));
    for (const base of all) {
      for (let k = 1; k <= 3; k++) {
        for (let s = alt(base, 700 + k), guard = 0; s.post!.stage !== 'over' && guard < 200; s = sensibleCoach(s), guard++) {
          if (s.post!.stage !== 'game') continue;
          const r = rounds[s.post!.series.round];
          r.games++;
          if (callOptions(s).some((g) => g.key !== 'minutes' && g.options.some((o) => o.delta >= 2))) r.good++;
        }
      }
    }
    const later = rounds.slice(1).reduce((a, r) => ({ games: a.games + r.games, good: a.good + r.good }));
    expect(rounds[0].good / rounds[0].games).toBeGreaterThan(0.25);
    expect(later.good / later.games).toBeGreaterThan(0.6);
  });

  it('start from neutral every night, and rotate by themselves when a series is played out', () => {
    let rotated = 0;
    for (const s of all) {
      const set = setCalls(s, { minutes: 'all', defence: 'star', offence: 'threes' });
      const next = night(set, set.post!.calls);
      if (next.post!.stage === 'game') expect(next.post!.calls).toEqual(NEUTRAL);
      const out = playSeries(set);
      const { series } = out.post!;
      if (out.post!.stage !== 'result' || series.games.length < 5) continue;
      rotated++;
      // Played in games 1, 4 and 7, and left alone in between. Never against a team without a star.
      expect(series.seen.star ?? 0).toBe(oppStars(s).length ? [0, 2, 1][series.games.length % 3] : 0);
      expect(out.post!.heavy).toBe(series.games.length);
    }
    expect(rotated).toBeGreaterThan(5);
  });

  it('start each series fresh for the opponent', () => {
    const s = find((x) => x.post!.stage === 'between', { ...NEUTRAL, defence: 'star' });
    expect(Object.keys(s.post!.series.seen).length).toBeGreaterThan(0);
    const next = nextGame(s);
    expect(next.post!.series.seen).toEqual({});
    expect(next.post!.series.round).toBe(s.post!.series.round + 1);
    expect(next.post!.series.opp).toBe(nextOpponent(s));
    expect(next.post!.legs).toBeGreaterThanOrEqual(s.post!.legs);
  });

  it('drops a share call when there is nobody to share with', () => {
    const s = { ...structuredClone(opened[0]), costars: [] };
    expect(callOptions(s)[2].options.map((o) => o.id)).not.toContain('share');
    expect(setCalls(s, { ...NEUTRAL, offence: 'share' }).post!.calls.offence).toBe('normal');
  });

  it('put him on their star only when they have one, whatever an older save says', () => {
    const nights: GameState[] = [];
    for (const s of all) runOut(s, NEUTRAL, (b) => b.post!.stage === 'game' && nights.push(b));
    const ids = (s: GameState) => callOptions(s)[1].options.map((o) => o.id);
    const [none, some] = [nights.filter((s) => !oppStars(s).length), nights.filter((s) => oppStars(s).length)];
    expect(none.length).toBeGreaterThan(5);
    expect(none.every((s) => ids(s).join() === 'team,paint')).toBe(true);
    expect(some.every((s) => ids(s).join() === 'team,star,paint')).toBe(true);
    const onStar = (s: GameState): GameState => ({ ...structuredClone(s), post: { ...structuredClone(s.post!), calls: { ...NEUTRAL, defence: 'star' } } });
    expect(setCalls(some[0], { ...NEUTRAL, defence: 'star' }).post!.calls.defence).toBe('star');
    expect(repairSave(onStar(some[0])).post!.calls.defence).toBe('star');
    for (const s of none.slice(0, 6)) {
      expect(setCalls(s, { ...NEUTRAL, defence: 'star' }).post!.calls).toEqual(NEUTRAL);
      // A save that still holds the call: gone on a reload, and played as team defence without one.
      expect(repairSave(onStar(s)).post!.calls).toEqual(NEUTRAL);
      expect(winChance(onStar(s))).toBe(winChance(s, NEUTRAL));
      expect(text(playGame(onStar(s)))).toBe(text(playGame(s, NEUTRAL)));
      expect(text(playSeries(onStar(s)))).toBe(text(playSeries(setCalls(s, NEUTRAL))));
    }
  });
});

describe('his legs', () => {
  const ALL: Calls = { ...NEUTRAL, minutes: 'all' };

  it('hold up on normal nights at any age', () => {
    for (const s of all) runOut(s, NEUTRAL, (b) => expect(b.post!.legs).toBeGreaterThanOrEqual(LEGS_OK));
  });

  it('do not hold up when he plays 45 minutes every night, and that costs games', () => {
    let low = 0;
    for (const s of all) {
      runOut(s, ALL, (b) => {
        if (b.post!.stage !== 'game' || b.post!.series.games.length < 3) return;
        const fresh = { ...b, post: { ...b.post!, legs: 100 } };
        expect(b.post!.legs).toBeLessThan(LEGS_OK);
        expect(winChance(b, NEUTRAL)).toBeLessThan(winChance(fresh, NEUTRAL));
        expect(legsTonight(b)).toBeLessThan(0);
        expect(legsTonight(fresh)).toBe(0);
        low++;
      });
    }
    expect(low).toBeGreaterThan(20);
  });

  it('come back when he is saved, and drain faster when he is old or worn', () => {
    const s = structuredClone(opened[2]);
    s.post!.legs = 60;
    expect(legsAfter(s, { ...NEUTRAL, minutes: 'save' })).toBeGreaterThan(legsAfter(s, NEUTRAL) + 5);
    expect(legsAfter(s, NEUTRAL)).toBeGreaterThan(legsAfter(s, ALL) + 5);
    expect(legsAfter({ ...s, wear: 90 }, ALL)).toBeLessThan(legsAfter({ ...s, wear: 10 }, ALL));
    expect([100, 90, 75, 60, 50].map(legsWord)).toEqual(['fresh', 'good', 'tired', 'very tired', 'worn out']);
  });

  it('have their price shown on every option that spends or saves them, in the next game', () => {
    for (const s of all) {
      const [min, def, off] = callOptions(s, NEUTRAL);
      const by = (g: typeof min, id: string) => g.options.find((o) => o.id === id)!;
      for (const g of [min, def, off]) expect(g.options[0].next).toBe(0);
      // An all-out night always costs the next one, from the very first.
      expect(by(min, 'all').next).toBeLessThanOrEqual(-1);
      expect(by(min, 'all').next).toBeGreaterThanOrEqual(-7);
      // Fresh legs cannot be saved up; tired ones can.
      expect(by(min, 'save').next).toBe(0);
      const tired = { ...s, post: { ...s.post!, legs: 60 } };
      expect(by(callOptions(tired, NEUTRAL)[0], 'save').next).toBeGreaterThanOrEqual(1);
      // The number is a game between equals on those legs, whatever the other calls are.
      const calls: Calls = { ...NEUTRAL, defence: 'star' };
      const even = (legs: number) => 1 / (1 + Math.exp((100 - legs) * 0.005));
      const want = (even(legsAfter(tired, { ...calls, minutes: 'all' })) - even(legsAfter(tired, calls))) * 100;
      expect(Math.abs(by(callOptions(tired, calls)[0], 'all').next - want)).toBeLessThanOrEqual(0.5);
    }
  });

  it('have no next game to pay in after the last game of the Finals', () => {
    const s = structuredClone(opened[0]);
    s.post!.legs = 60;
    s.post!.series.games = Array.from({ length: 6 }, (_, i) => ({ home: true, won: i < 3, us: 1, them: 0, pts: 1 }));
    const all = { ...NEUTRAL, minutes: 'all' } as Calls;
    // Game 7 before the Finals: a win brings days off, so the price is smaller than on another night.
    const seventh = nextGameEffect(s, all, NEUTRAL);
    expect(seventh).toBeLessThan(0);
    s.post!.series.round = 3;
    expect(nextGameEffect(s, all, NEUTRAL)).toBe(0);
    expect(callOptions(s).every((g) => g.options.every((o) => o.next === 0))).toBe(true);
    s.post!.series.games.pop();
    expect(nextGameEffect(s, all, NEUTRAL)).toBeLessThan(seventh);
  });

  it('wear his body down for all-out nights, by two points at most, and only then', () => {
    expect([0, 11, 12, 23, 24, 28].map((heavy) => extraWear({ heavy }))).toEqual([0, 0, 1, 1, 2, 2]);
    expect([HEAVY_NIGHTS, MAX_EXTRA_WEAR]).toEqual([12, 2]);
    const s = all.find((x) => x.idx < 20)!;
    const done = runOut(s);
    const calm = advance(done);
    const spent = advance({ ...done, post: { ...done.post!, heavy: 24 } });
    const cost = (x: GameState) => x.history.at(-1)!.deltas.find((d) => d.key === 'wear')?.amount ?? 0;
    expect(cost(spent) - cost(calm)).toBe(2);
  });
});

describe('the last shot', () => {
  it('comes in about a quarter of late games, never earlier, and is worth what the game was worth', { timeout: 60_000 }, () => {
    let late = 0;
    let shots = 0;
    let gap = 0;
    for (const base of all) {
      for (let k = 0; k < 6; k++) {
        runOut(alt(base, 300 + k), NEUTRAL, (b, a) => {
          if (b.post!.stage !== 'game') return;
          const sr = b.post!.series;
          const isLate = sr.round === 3 || sr.games.length >= 4;
          if (isLate) late++;
          if (a.post!.stage !== 'shot') return;
          expect(isLate).toBe(true);
          shots++;
          const { options, us, them, kind, secs } = a.post!.shot!;
          expect(options).toHaveLength(3);
          expect(us - them).toBe(kind === 'up' ? 1 : -1);
          expect(secs).toBeGreaterThan(0);
          for (const o of options) {
            expect(o.chance).toBeGreaterThanOrEqual(0.2);
            expect(o.chance).toBeLessThanOrEqual(0.78);
          }
          gap += Math.max(...options.map((o) => o.chance)) - winChance(b, NEUTRAL);
        });
      }
    }
    expect(shots).toBeGreaterThan(100);
    expect(shots / late).toBeGreaterThan(0.18);
    expect(shots / late).toBeLessThan(0.28);
    expect(Math.abs(gap / shots)).toBeLessThan(0.08);
  });

  it('ends the game on the choice made', () => {
    const s = find((x) => x.post!.stage === 'shot');
    for (const o of s.post!.shot!.options) {
      const r = lastShot(s, o.id).post!;
      expect(r.stage).toBe('result');
      expect(r.last!.wire).toMatchObject({ choice: o.id, worked: r.last!.won });
      expect(r.last!.won).toBe(r.last!.us > r.last!.them);
    }
  });

  it('stops a series that is being played out', () => {
    let stopped = 0;
    for (const base of all) {
      for (let k = 0; k < 4 && stopped < 5; k++) {
        const s = playSeries(alt(base, 500 + k));
        if (s.post!.stage === 'shot') stopped++;
        else expect(wins(s.post!.series) === 4 || losses(s.post!.series) === 4).toBe(true);
      }
    }
    expect(stopped).toBeGreaterThan(0);
  });
});

describe('what a game leaves behind', () => {
  it('is a real score, a believable line and one short sentence', () => {
    const stories = new Set<string>();
    let [twice, games] = [0, 0];
    for (const s of all) {
      const told: string[] = [];
      runOut(s, NEUTRAL, (_, a) => {
        if (a.post!.stage !== 'result' || a.post!.last!.story === told.at(-1)) return;
        const g = a.post!.last!;
        told.push(g.story);
        stories.add(g.story.replace(/\d+/g, '#'));
        expect(g.won).toBe(g.us > g.them);
        expect(Math.min(g.us, g.them)).toBeGreaterThan(55);
        expect(Math.max(g.us, g.them)).toBeLessThan(165);
        expect(g.q).toHaveLength(3);
        // The score only ever goes up.
        const run = [[0, 0], ...g.q, [g.us, g.them]];
        for (let i = 1; i < run.length; i++) for (const j of [0, 1]) expect(run[i][j]).toBeGreaterThanOrEqual(run[i - 1][j]);
        expect(g.min).toBeGreaterThanOrEqual(26);
        expect(g.min).toBeLessThanOrEqual(48);
        expect(g.pts).toBeLessThan(75);
        expect(g.story.length).toBeLessThan(130);
        expect(g.story).toMatch(/[.!]$/);
        expect(g.story).not.toMatch(/—|undefined|NaN/);
      });
      twice += told.length - new Set(told).size;
      games += told.length;
    }
    expect(stories.size).toBeGreaterThan(40);
    expect(twice / games).toBeLessThan(0.01);
  });

  it('keeps a save small', () => {
    let most = 0;
    for (const s of all) runOut(s, NEUTRAL, (_, a) => (most = Math.max(most, text(a.post as unknown as GameState).length)));
    expect(most).toBeLessThan(6000);
  });
});

describe('his line on hard nights', () => {
  it('is a star at full stretch over a long run, not a new record every spring', { timeout: 120_000 }, () => {
    const runs = new Map<string, PostRun['tot']>();
    const nights: number[] = [];
    for (let seed = 1; seed <= 12; seed++)
      play(seed, 'history', savvy, {
        ...DESK,
        playoffs: (s) => {
          const x = greedyCoach(s);
          if (x.post!.stage === 'result' && s.post!.stage !== 'result') nights.push(x.post!.last!.pts);
          runs.set(`${seed}:${x.idx}`, x.post!.tot);
          return x;
        },
      });
    const long = [...runs.values()].filter((t) => t.g >= 10);
    const per = (key: 'pts' | 'reb' | 'ast') => long.map((t) => t[key] / t.g).sort((a, b) => a - b);
    const mean = (list: number[]) => list.reduce((a, x) => a + x, 0) / list.length;
    const pts = per('pts');
    expect(long.length).toBeGreaterThan(150);
    // The best real run was 35.3 a game over 14 games.
    expect(pts[Math.floor(pts.length * 0.9)]).toBeGreaterThan(33);
    expect(pts[Math.floor(pts.length * 0.9)]).toBeLessThan(35.6);
    expect(pts.filter((x) => x > 38).length / pts.length).toBeLessThan(0.02);
    expect(mean(per('reb'))).toBeLessThan(9);
    expect(mean(per('ast'))).toBeLessThan(9);
    // A big single night still happens now and then.
    const big = nights.filter((x) => x >= 45).length / nights.length;
    expect(big).toBeGreaterThan(0.008);
    expect(big).toBeLessThan(0.04);
  });

  it('asks more of him in minutes than it gives back in points', () => {
    const line = (calls: Calls) => {
      const got = { g: 0, pts: 0, min: 0 };
      for (const s of all) for (let k = 0; k < 6; k++) {
        const g = playGame(alt(s, k), calls).post!;
        if (g.stage !== 'result') continue;
        got.g++;
        got.pts += g.last!.pts;
        got.min += g.last!.min;
      }
      return { pts: got.pts / got.g, min: got.min / got.g };
    };
    const [plain, all45, ball] = [line(NEUTRAL), line({ ...NEUTRAL, minutes: 'all' }), line({ ...NEUTRAL, offence: 'lebron' })];
    expect(all45.pts).toBeGreaterThan(plain.pts * 1.04);
    expect(all45.pts / plain.pts).toBeLessThan(all45.min / plain.min);
    expect(ball.pts).toBeGreaterThan(plain.pts * 1.04);
    expect(ball.pts).toBeLessThan(plain.pts * 1.12);
  });
});

describe('the bracket', () => {
  it('keeps pace with his series and hides nothing once it is over', () => {
    for (const s of opened.slice(0, 6)) {
      runOut(s, NEUTRAL, (_, a) => {
        const view = bracketView(a);
        const now = view[a.post!.series.round];
        for (const t of now.ties) {
          expect(t.aw).toBeLessThanOrEqual(4);
          expect(t.bw).toBeLessThanOrEqual(4);
          if (!t.you && !t.over) expect(t.aw + t.bw).toBe(a.post!.series.games.length);
          expect(t.over).toBe(t.aw === 4 || t.bw === 4);
        }
        if (a.post!.stage === 'over') {
          expect(view).toHaveLength(4);
          expect(view.map((r) => r.ties.length)).toEqual([8, 4, 2, 1]);
          expect(view.every((r) => r.ties.every((t) => t.over))).toBe(true);
          const f = view[3].ties[0];
          expect(f.aw === 4 ? f.a : f.b).toBe(a.post!.champion);
        }
      });
    }
  });

  it('says where the series stands', () => {
    const sr = (w: number, l: number, round = 1) => ({ ...opened[0].post!.series, round, games: [...Array(w).fill({ won: true }), ...Array(l).fill({ won: false })] });
    expect(seriesWords(sr(0, 0))).toBe('First to four wins.');
    expect(seriesWords(sr(2, 3))).toBe('You trail 2-3. Lose and the season is over.');
    expect(seriesWords(sr(3, 2, 3))).toBe('You lead 3-2. One more win and you are champions.');
    expect(seriesWords(sr(3, 3))).toBe('Level at 3-3. One game decides it.');
    expect(seriesWords(sr(4, 1))).toBe('You win the series 4-1.');
  });
});

describe('older saves', () => {
  it('open without a playoffs field, and play on as before', () => {
    const s = structuredClone(mid[0]) as Partial<GameState>;
    delete s.post;
    const back = repairSave(JSON.parse(JSON.stringify(s)) as GameState);
    expect(back.post).toBeNull();
    const next = advance(back);
    expect(next.phase).toBe('playoffs');
    expect(next).toEqual(advance(mid[0]));
  });
});

describe('coaching policies', () => {
  it('finish whole careers, and leave the season review in order', { timeout: 60_000 }, () => {
    for (const playoffs of [sensibleCoach, neutralCoaching, greedyCoach, badCoach]) {
      const s = play(4, 'history', savvy, { ...DESK, playoffs });
      expect(s.phase).toBe('finale');
      expect(s.history).toHaveLength(24);
      expect(s.post).toBeNull();
      for (const r of s.history) if (r.playoff > 0) expect(r.series!.filter((x) => x.w === 4)).toHaveLength(r.playoff === 5 ? 4 : r.playoff - 1);
    }
  });
});
