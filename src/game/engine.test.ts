import { describe, expect, it } from 'vitest';
import { FA_2010, FA_2014, FA_2018, GHOST, HOMECOMING, SEASONS, actAt } from './data';
import { ALL_EVENTS, EVENTS, moveTeam } from './events';
import { advance, choose, ghostTotals, isLocked, newGame, yourTotals } from './engine';
import { allStarFormat, allStarLine, awardFloor, honourList } from './awards';
import { arrivalsFor, deriveCast, landingCast, rivalField, whereIs } from './league';
import { STARS, STAR_BY_ID, starValue } from './stars';
import type { Choice, GameState } from './types';

type Policy = (s: GameState, itemId: string, choices: Choice[]) => number;

/** What happened along the way, for the balance report. */
interface Trace {
  hotseat: boolean;
  faTrust: number[];
  gone: boolean;
  pitches: number;
  pitchFails: number;
}

function play(seed: number, mode: 'history' | 'lottery', policy: Policy, trace?: Trace, onSeason?: (s: GameState) => void, onStep?: (s: GameState) => void): GameState {
  let s = newGame(mode, seed);
  let guard = 0;
  while (s.phase !== 'finale') {
    if (guard++ > 2000) throw new Error('game did not finish');
    const open = s.inbox.find((i) => !i.resolved && !isLocked(s, i.id));
    if (open) {
      const choices = EVENTS[open.id].choices(s).filter((c) => (c.needAssets ?? 0) <= s.assets);
      const pick = choices[policy(s, open.id, choices)];
      if (trace) {
        if (open.id === 'hotseat') trace.hotseat = true;
        if (open.id.startsWith('fa')) {
          trace.faTrust.push(s.trust);
          if (s.trust < 35) trace.gone = true;
          if (pick.id.startsWith('pitch_')) trace.pitches++;
        }
      }
      const next = choose(s, open.id, pick.id);
      expect(next).not.toBe(s);
      if (trace && pick.id.startsWith('pitch_') && next.teamId !== s.teamId) trace.pitchFails++;
      s = next;
    } else {
      const wasMid = s.phase === 'midseason';
      s = advance(s);
      if (wasMid) onSeason?.(s);
      onStep?.(s);
    }
  }
  return s;
}

const first: Policy = () => 0;
const scatter: Policy = (s, _id, choices) => Math.abs(s.seed) % choices.length;

/** Picks what a reasonable front office would: protect the relationship, build the cast, mind his body. */
const sensible: Policy = (s, id, choices) => {
  const find = (pred: (c: Choice) => boolean) => choices.findIndex(pred);
  const act = actAt(s.idx).n;
  const by = (want: string) => find((c) => c.id === want);
  if (id === 'roster' || id === 'a2_star') {
    const star = find((c) => c.id.startsWith('star_'));
    if (star >= 0 && (act > 1 || s.cast < 50)) return star;
    if (s.cast < 62 && by('vets') >= 0) return by('vets');
    if (by('counter') >= 0 && s.cast < 62) return by('counter');
    return Math.max(0, by(act === 1 ? 'draft' : 'hold'), by('plan'));
  }
  if (id === 'workload') return by(act === 4 || s.wear >= 55 ? 'managed' : 'standard');
  if (id.startsWith('fa')) {
    const stay = by('stay');
    const moves = choices.map((c, i) => [c, i] as const).filter(([c]) => c.id.startsWith('go_'));
    const bestMove = moves.sort((a, b) => cast(s, b[0].id) - cast(s, a[0].id))[0];
    const bestCast = bestMove ? cast(s, bestMove[0].id) : 0;
    if (stay >= 0) return s.cast + 8 >= bestCast || !bestMove ? stay : bestMove[1];
    if (by('pitch_roster') >= 0 && s.cast >= 65) return by('pitch_roster');
    if (bestMove && bestCast > s.cast + 5) return bestMove[1];
    return Math.max(0, by(s.trust >= 55 ? 'pitch_legacy' : 'pitch_roster'));
  }
  if (id === 'son') return Math.max(0, by('second'));
  if (id === 'farewell') return Math.max(0, by('quiet'));
  // Plain memos: weigh the listed trade-offs.
  let best = 0;
  let bestScore = -Infinity;
  choices.forEach((c, i) => {
    const fx = c.effects ?? {};
    const score =
      (fx.trust ?? 0) * (s.trust < 50 ? 1.6 : 0.9) +
      (fx.cast ?? 0) * 1.2 +
      (fx.patience ?? 0) * (s.patience < 40 ? 1.4 : 0.6) +
      (fx.assets ?? 0) * 0.25 -
      (fx.wear ?? 0) * 0.6 +
      (fx.wins ?? 0) * 2 +
      (fx.ppg ?? 0) * 0.3 -
      (fx.rest ?? 0) * 0.3;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
};

/** Projected cast behind a free-agency choice id like `go_MIA`. */
function cast(s: GameState, choiceId: string): number {
  const teamId = choiceId.slice(3);
  const pool = s.idx === 7 ? FA_2010 : s.idx === 11 ? FA_2014 : FA_2018;
  const known = teamId === s.originTeamId ? { teamId, ...HOMECOMING } : pool.find((l) => l.teamId === teamId);
  return landingCast(s, known ?? { teamId, depth: 34, assets: 30, pitch: '' });
}

describe('ghost data', () => {
  it('matches the real career totals', () => {
    expect(ghostTotals(22).points).toBe(42184);
    expect(ghostTotals(SEASONS).rings).toBe(4);
    expect(ghostTotals(SEASONS).mvps).toBe(4);
    expect(GHOST).toHaveLength(SEASONS);
  });
});

describe('real career awards', () => {
  it('matches the real honours', () => {
    // Through 2024-25 (22 seasons): 21 straight All-Star selections.
    expect(ghostTotals(22).allStars).toBe(21);
    const t = ghostTotals(SEASONS);
    // 2025-26: selected as a reserve and played.
    expect(t.allStars).toBe(22);
    expect(t.asgMvps).toBe(3);
    expect([t.allNba1, t.allNba2, t.allNba3]).toEqual([13, 4, 4]);
    expect(t.allNba).toBe(21);
    expect([t.allDefense1, t.allDefense2]).toEqual([5, 1]);
    expect(t.scoringTitles).toBe(1);
    expect(t.mvps).toBe(4);
    expect(t.fmvps).toBe(4);
    expect(t.roy).toBe(1);
    expect(GHOST[21]?.awards.allStar).toBe('dnp');
    expect(GHOST[0]?.awards.allStar).toBeUndefined();
    expect(GHOST[22]?.awards.allNba).toBeUndefined();
  });
});

describe('season awards', () => {
  it('are always present and consistent', () => {
    let selections = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = play(seed, seed % 2 ? 'history' : 'lottery', seed % 3 ? scatter : sensible);
      for (const h of s.history) {
        const a = h.awards;
        const g = a.allStar;
        expect(a).toBeTruthy();
        expect(g.format).toBe(h.idx >= 14 && h.idx <= 19 ? 'draft' : 'conf');
        if (g.selected && (a.mvp || a.allNba === 1)) expect(g.starter).toBe(true);
        if (h.idx !== 0) expect(a.roy).toBe(false);
        if (a.fmvp) expect(h.playoff).toBe(5);
        if (a.mvp || a.allNba || a.scoringTitle) expect(h.games).toBeGreaterThanOrEqual(awardFloor(h.idx));
        if (h.idx >= 20 && (a.mvp || a.allNba)) expect(h.games).toBeGreaterThanOrEqual(65);
        if (a.mvp) expect(a.allNba).toBe(1);
        if (!g.selected) expect(g.starter || g.played || g.mvp || g.captain).toBe(false);
        if (!g.played) expect(g.points).toBe(0);
        if (g.played) expect(g.points).toBeGreaterThan(0);
        if (g.mvp) expect(g.played && g.won).toBe(true);
        if (g.captain) expect(g.starter && g.format === 'draft').toBe(true);
        expect(g.score[0]).toBeGreaterThan(g.score[1]);
        expect(allStarLine(g).length).toBeGreaterThan(10);
        expect(honourList(a).includes('All-Star') || honourList(a).includes('All-Star Game MVP')).toBe(g.selected);
        if (g.selected) selections++;
      }
    }
    expect(selections).toBeGreaterThan(60 * 15);
  });

  it('uses the captains\' draft only from 2017-18 to 2022-23', () => {
    expect([13, 14, 19, 20, 23].map(allStarFormat)).toEqual(['conf', 'draft', 'draft', 'conf', 'conf']);
  });

  it('respects the games floor', () => {
    expect(awardFloor(8)).toBeLessThan(awardFloor(0));
    expect(awardFloor(20)).toBe(65);
  });

  it('is deterministic for a seed and leaves the season itself alone', () => {
    const a = play(11, 'history', sensible);
    const b = play(11, 'history', sensible);
    expect(a.history.map((h) => h.awards)).toEqual(b.history.map((h) => h.awards));
  });
});

describe('stars data', () => {
  it('has well-formed windows and stints', () => {
    expect(STARS.length).toBeGreaterThanOrEqual(40);
    for (const st of STARS) {
      expect(st.from).toBeLessThanOrEqual(st.to);
      expect(st.teams[0].from).toBe(st.first);
      for (let i = 1; i < st.teams.length; i++) expect(st.teams[i].from).toBeGreaterThan(st.teams[i - 1].from);
      expect(starValue(st, st.from)).toBe(st.peak);
    }
  });
});

describe('co-stars', () => {
  it('derives the cast from depth plus co-star values', () => {
    const s = newGame('history', 1);
    expect(s.costars.map((c) => c.id)).toEqual(['zydrunas']);
    expect(s.cast).toBe(s.depth + starValue(STAR_BY_ID.zydrunas, 0));
    const t = structuredClone(s);
    t.depth = 10;
    t.costars.push({ id: 'duncan', since: 0 });
    expect(deriveCast(t)).toBe(10 + starValue(STAR_BY_ID.zydrunas, 0) + starValue(STAR_BY_ID.duncan, 0));
  });

  it('applies memo cast effects to depth', () => {
    let s = newGame('history', 2);
    s = choose(s, 'welcome', 'ok');
    const before = s.depth;
    s = choose(s, 'roster', 'vets');
    expect(s.depth).toBe(before + 6);
    expect(s.cast).toBe(deriveCast(s));
  });

  it('arrives in Miami in 2010 with Wade and Bosh', () => {
    const s = newGame('history', 3);
    s.idx = 7;
    moveTeam(s, FA_2010[0], 70, 'test');
    expect(s.costars.map((c) => c.id).sort()).toEqual(['bosh', 'wade']);
    expect(s.news.join(' ')).toContain('Wade');
  });

  it('lands every pool memo cast effect on depth', () => {
    let checked = 0;
    for (const ev of ALL_EVENTS) {
      for (const c of ev.choices(newGame('history', 4))) {
        const fx = c.effects?.cast;
        if (!fx || c.run) continue;
        const s = newGame('history', 4);
        s.depth = 50;
        s.assets = 100;
        s.inbox = [{ id: ev.id }];
        const next = choose(s, ev.id, c.id);
        expect(next.depth - s.depth, `${ev.id}/${c.id}`).toBe(fx);
        expect(next.cast).toBe(deriveCast(next));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('trades the youngest co-star away when he asks out, or keeps him', () => {
    const base = newGame('history', 5);
    base.idx = 12;
    base.costars = [
      { id: 'kyrie', since: 8 },
      { id: 'love', since: 11 },
    ];
    base.inbox = [{ id: 'a3_costar' }];
    expect(EVENTS.a3_costar.when?.(base)).toBe(true);
    expect(EVENTS.a3_costar.body(base)).toContain('Kyrie Irving');
    for (const id of ['picks', 'vets']) {
      const s = choose(base, 'a3_costar', id);
      expect(s.costars.map((c) => c.id)).toEqual(['love']);
      const to = s.starTeams.kyrie;
      expect(to).toBeTruthy();
      expect(to).not.toBe(s.teamId);
      expect(rivalField(s).find((r) => r.teamId === to)?.stars).toContain('kyrie');
    }
    const kept = choose(base, 'a3_costar', 'talk');
    expect(kept.costars).toHaveLength(2);
    expect(EVENTS.a3_costar.when?.({ ...base, costars: [] })).toBe(false);
  });

  it('never sends the co-star memo when there is no co-star', () => {
    for (let seed = 1; seed <= 40; seed++) {
      play(seed, 'history', scatter, undefined, undefined, (s) => {
        if (s.inbox.some((i) => i.id === 'a3_costar' && !i.resolved)) expect(s.costars.length).toBeGreaterThan(0);
      });
    }
  });

  it('lands with the opening-night roster of that season', () => {
    const at = (idx: number, teamId: string) => {
      const s = newGame('history', 3);
      s.idx = idx;
      return arrivalsFor(s, teamId).map((x) => x.id).sort();
    };
    // Summer 2010: Anthony only reached New York in February 2011.
    expect(at(7, 'NYK')).toEqual(['stoudemire']);
    expect(at(7, 'MIA')).toEqual(['bosh', 'wade']);
    expect(at(7, 'CHI')).toEqual(['rose']);
    expect(at(7, 'LAC')).toEqual(['griffin']);
    expect(at(7, 'NJN')).toEqual([]);
    expect(at(11, 'CLE')).toEqual(['kyrie', 'love']);
    expect(at(11, 'HOU')).toEqual(['harden', 'howard']);
    expect(at(11, 'CHI')).toEqual(['butler', 'rose']);
    expect(at(11, 'LAL')).toEqual(['kobe']);
    // Summer 2018: Butler joined Philadelphia in November.
    expect(at(15, 'PHI')).toEqual(['embiid', 'simmons']);
    expect(at(15, 'HOU')).toEqual(['cp3', 'harden']);
    expect(at(15, 'LAL')).toEqual([]);
    // The rival view keeps the finished-season rule.
    const s = newGame('history', 3);
    s.idx = 7;
    expect(whereIs(s, STAR_BY_ID.melo)).toBe('NYK');
  });

  it('gives lottery teams their real 2003 roster, minus the pick they lose', () => {
    const lottery = { CLE: ['zydrunas'], DEN: [], TOR: ['carter'], MIA: [], LAC: ['brand'], MEM: ['pau'] } as Record<string, string[]>;
    const seen = new Set<string>();
    for (let seed = 1; seed < 400 && seen.size < 6; seed++) {
      const s = newGame('lottery', seed);
      seen.add(s.teamId);
      expect(s.costars.map((c) => c.id).sort()).toEqual(lottery[s.teamId]);
    }
    expect(seen.size).toBe(6);
  });

  it('keeps Bosh in Toronto when he does not go to Miami', () => {
    const s = newGame('history', 3);
    s.idx = 8;
    expect(whereIs(s, STAR_BY_ID.bosh)).toBe('TOR');
  });

  it('never puts a star on his team and a rival at once', () => {
    for (let seed = 1; seed <= 25; seed++) {
      play(seed, seed % 2 ? 'history' : 'lottery', seed % 3 ? scatter : sensible, undefined, (s) => {
        const prev = s;
        const mine = new Set(prev.costars.map((c) => c.id));
        for (const r of rivalField(prev)) {
          expect(r.teamId).not.toBe(prev.teamId);
          for (const id of r.stars) expect(mine.has(id)).toBe(false);
        }
        expect(prev.costars.length).toBeLessThanOrEqual(3);
      });
    }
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
        expect(h.champion).toBeTruthy();
        expect(h.playoff === 5).toBe(h.champion === h.teamId);
      }
      for (const k of ['trust', 'cast', 'assets', 'patience', 'wear', 'depth'] as const) {
        expect(s[k]).toBeGreaterThanOrEqual(0);
        expect(s[k]).toBeLessThanOrEqual(100);
      }
      expect(yourTotals(s).points).toBeGreaterThan(20000);
      expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    }
  });

  it('is deterministic for a given seed', () => {
    for (const p of [scatter, sensible]) {
      const a = play(7, 'lottery', p);
      const b = play(7, 'lottery', p);
      expect(a.history).toEqual(b.history);
      expect(a.costars).toEqual(b.costars);
      expect(a.seed).toBe(b.seed);
    }
  });

  it('starts in Cleveland in history mode', () => {
    expect(newGame('history', 3).teamId).toBe('CLE');
  });
});

// Balance report: `BALANCE=1 npm test`
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
describe.runIf(env.BALANCE)('balance', () => {
  it('prints distributions', { timeout: 600_000 }, () => {
    const N = 300;
    const pct = (n: number) => `${((n / N) * 100).toFixed(0)}%`;
    const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    for (const [name, policy] of [['first', first], ['scatter', scatter], ['sensible', sensible]] as const) {
      const traces: Trace[] = [];
      const runs = Array.from({ length: N }, (_, i) => {
        const tr: Trace = { hotseat: false, faTrust: [], gone: false, pitches: 0, pitchFails: 0 };
        traces.push(tr);
        return play(i + 1, 'history', policy, tr);
      });
      const t = runs.map(yourTotals);
      const ringDist = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => t.filter((x) => (n === 8 ? x.rings >= 8 : x.rings === n)).length);
      const miami = runs.filter((r) => r.history[7].teamId === 'MIA').map((r) => r.history[7].wins);
      const champs: Record<string, number> = {};
      for (const r of runs) for (const h of r.history) if (h.champion !== h.teamId) champs[h.champion] = (champs[h.champion] ?? 0) + 1;
      console.log(name, {
        rings: mean(t.map((x) => x.rings)).toFixed(2),
        maxRings: Math.max(...t.map((x) => x.rings)),
        eightPlus: pct(t.filter((x) => x.rings >= 8).length),
        ringDist,
        finals: mean(t.map((x) => x.finals)).toFixed(1),
        playoffs: mean(t.map((x) => x.playoffs)).toFixed(1),
        mvps: mean(t.map((x) => x.mvps)).toFixed(1),
        points: mean(t.map((x) => x.points)).toFixed(0),
        games: mean(t.map((x) => x.games)).toFixed(0),
        teams: mean(runs.map((r) => new Set(r.stints.map((x) => x.teamId)).size)).toFixed(2),
        endTrustMedian: median(runs.map((r) => r.trust)),
        endPatienceMedian: median(runs.map((r) => r.patience)),
        trustOver90AtFA: pct(traces.filter((x) => x.faTrust.some((v) => v > 90)).length),
        hotSeat: pct(traces.filter((x) => x.hotseat).length),
        goneTier: pct(traces.filter((x) => x.gone).length),
        pitches: `${traces.reduce((a, x) => a + x.pitchFails, 0)} failed of ${traces.reduce((a, x) => a + x.pitches, 0)}`,
        rookieWins: mean(runs.map((r) => r.history[0].wins)).toFixed(1),
        miami2010Wins: miami.length ? `${mean(miami).toFixed(1)} (n=${miami.length})` : 'n/a',
        wear: mean(runs.map((r) => r.wear)).toFixed(0),
        allStars: mean(t.map((x) => x.allStars)).toFixed(1),
        asgMvps: mean(t.map((x) => x.asgMvps)).toFixed(1),
        allNba: `${mean(t.map((x) => x.allNba)).toFixed(1)} (1st ${mean(t.map((x) => x.allNba1)).toFixed(1)}, 2nd ${mean(t.map((x) => x.allNba2)).toFixed(1)}, 3rd ${mean(t.map((x) => x.allNba3)).toFixed(1)})`,
        allDefense: mean(t.map((x) => x.allDefense)).toFixed(1),
        scoringTitles: mean(t.map((x) => x.scoringTitles)).toFixed(1),
        roy: pct(t.filter((x) => x.roy).length),
        otherChamps: Object.entries(champs).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(', '),
      });
    }
    // Real-history sanity checks, on a neutral relationship and standard workload.
    const forced = (seed: number, setup: (s: GameState) => void) => {
      let s = newGame('history', seed);
      setup(s);
      s.inbox = [];
      s.phase = 'midseason';
      s = advance(s);
      return s.history[s.history.length - 1].wins;
    };
    const rookie = Array.from({ length: N }, (_, i) => forced(i + 1, () => {}));
    const miami = Array.from({ length: N }, (_, i) =>
      forced(i + 1, (s) => {
        s.idx = 7;
        s.wear = 30;
        moveTeam(s, FA_2010[0], 65, 'test');
      }),
    );
    console.log('history', { rookieClevelandWins: mean(rookie).toFixed(1), miami2010ArrivalWins: mean(miami).toFixed(1), miamiRange: `${Math.min(...miami)}-${Math.max(...miami)}` });
    console.log('ghost', ghostTotals(SEASONS));
  });
});
