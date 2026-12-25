import { describe, expect, it } from 'vitest';
import { FA_2010, GHOST, SEASONS } from './data';
import { ALL_EVENTS, EVENTS, moveTeam } from './events';
import { advance, choose, ghostTotals, newGame, yourTotals } from './engine';
import { allStarFormat, allStarLine, awardFloor, honourList } from './awards';
import { arrivalsFor, deriveCast, rivalField, rosterFits, whereIs } from './league';
import { STARS, STAR_BY_ID, starValue } from './stars';
import { first, firstDesk, firstOffice, frontOfficeDesk, newTrace, play, randomDesk, savvy, savvyDesk, savvyOffice, scatter, scatterOffice, sensible, sensibleDesk, sensibleOffice, withOffice, type DeskPolicy, type Policy, type Trace } from './autoplay';
import type { GameState } from './types';

const SENS = { desk: sensibleDesk };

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
      const s = play(seed, seed % 2 ? 'history' : 'lottery', seed % 3 ? scatter : sensible, seed % 3 ? {} : SENS);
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
    const a = play(11, 'history', sensible, SENS);
    const b = play(11, 'history', sensible, SENS);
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
    const fit = (ids: string[]) => rosterFits(ids, 0);
    expect(s.cast).toBe(Math.round(s.depth + starValue(STAR_BY_ID.zydrunas, 0) * fit(['zydrunas']).zydrunas.mult));
    const t = structuredClone(s);
    t.depth = 10;
    t.costars.push({ id: 'duncan', since: 0 });
    const f = fit(['zydrunas', 'duncan']);
    expect(deriveCast(t)).toBe(Math.round(10 + starValue(STAR_BY_ID.zydrunas, 0) * f.zydrunas.mult + starValue(STAR_BY_ID.duncan, 0) * f.duncan.mult));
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
      play(seed, 'history', scatter, { onStep: (s) => {
        if (s.inbox.some((i) => i.id === 'a3_costar' && !i.resolved)) expect(s.costars.length).toBeGreaterThan(0);
      } });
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
      play(seed, seed % 2 ? 'history' : 'lottery', seed % 3 ? scatter : savvy, { desk: seed % 3 ? undefined : savvyDesk, onStep: (s) => {
        const prev = s;
        const mine = new Set(prev.costars.map((c) => c.id));
        for (const r of rivalField(prev)) {
          expect(r.teamId).not.toBe(prev.teamId);
          for (const id of r.stars) expect(mine.has(id)).toBe(false);
        }
        expect(prev.costars.length).toBeLessThanOrEqual(3);
      } });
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
    for (const [p, desk] of [[scatter, undefined], [sensible, sensibleDesk], [savvy, savvyDesk]] as [Policy, DeskPolicy | undefined][]) {
      const a = play(7, 'lottery', p, { desk });
      const b = play(7, 'lottery', p, { desk });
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
    const policies: [string, Policy, DeskPolicy | undefined][] = [
      ['first', first, withOffice(firstDesk, firstOffice)],
      ['scatter', scatter, withOffice(randomDesk, scatterOffice)],
      ['sensible', sensible, withOffice(sensibleDesk, sensibleOffice)],
      ['trade-savvy', savvy, withOffice(savvyDesk, savvyOffice)],
      ['front-office', savvy, frontOfficeDesk],
    ];
    for (const [name, policy, desk] of policies) {
      const traces: Trace[] = [];
      const runs = Array.from({ length: N }, (_, i) => {
        const tr = newTrace();
        traces.push(tr);
        return play(i + 1, 'history', policy, { desk, trace: tr });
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
        trades: mean(traces.map((x) => x.trades)).toFixed(1),
        drafted: mean(runs.map((r) => r.history.reduce((a, h) => a + h.moves.filter((m) => /^(You|The scouting director) drafted/.test(m)).length, 0))).toFixed(1),
        draftedStars: mean(runs.map((r) => r.history.reduce((a, h) => a + h.moves.filter((m) => /^(You|The scouting director) drafted/.test(m) && !m.includes('-year-old')).length, 0))).toFixed(2),
        signed: mean(runs.map((r) => r.history.reduce((a, h) => a + h.moves.filter((m) => m.startsWith('Signed ') && m.includes('in free agency')).length, 0))).toFixed(2),
        bidsLost: mean(runs.map((r) => r.history.reduce((a, h) => a + h.moves.filter((m) => m.includes('turned down your offer')).length, 0))).toFixed(2),
        endAssets: mean(runs.map((r) => r.assets)).toFixed(0),
        endDepth: mean(runs.map((r) => r.depth)).toFixed(0),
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
      if (s.phase === 'playoffs') s = advance(s);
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
