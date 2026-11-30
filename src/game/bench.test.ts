import { describe, expect, it } from 'vitest';
import { first, firstDesk, firstOffice, frontOfficeDesk, play, randomDesk, savvy, savvyDesk, savvyOffice, scatter, scatterOffice, sensible, sensibleDesk, sensibleOffice, withOffice, type DeskPolicy, type Policy } from './autoplay';
import { DEPTH_SCALE, TYPICAL_DEPTH, WINS_PER_POINT, benchMarket, benchSeasonEnd, depthSummary, depthWins, depthWord, freshBench, pickForAmount, reconcileBench, slotsFor, sumBench } from './bench';
import { benchCovers, benchFit, benchLine, benchMinutes } from './benchstats';
import { advance, choose, newGame, repairSave, teamRating } from './engine';
import { EVENTS } from './events';
import { openDraft, resolveProspect } from './draft';
import { openFa, rolePlayers, signRolePlayer } from './freeagency';
import { syncCast } from './league';
import { depthBuyCost, depthSellValue } from './prices';
import { currentRoster, projectSeason } from './scouting';
import { applyTrade, benchSalePrice, benchSent, buyRolePlayer, depthDeal, evaluate, market, previewTrade, roleMarket, saleOffers, sellBenchPlayer, windowKey, type Trade } from './trades';
import type { GameState, Prospect } from './types';

const invariant = (s: GameState, where: string) => {
  expect(Array.isArray(s.bench), where).toBe(true);
  expect(sumBench(s.bench), where).toBe(Math.round(s.depth));
  for (const p of s.bench) {
    expect(p.value, where).toBeGreaterThanOrEqual(1);
    expect(Number.isInteger(p.value), where).toBe(true);
  }
  expect(new Set(s.bench.map((p) => p.id)).size, where).toBe(s.bench.length);
};

function deskState(idx: number, costars: string[] = [], seed = 1): GameState {
  const s = newGame('history', seed);
  s.idx = idx;
  s.costars = costars.map((id) => ({ id, since: idx - 1 }));
  s.inbox = [];
  s.phase = 'offseason';
  s.assets = 60;
  s.depth = 40;
  syncCast(s);
  return s;
}

describe('the bench adds up to depth', () => {
  it('after every transition in full careers, for every policy', { timeout: 300_000 }, () => {
    const policies: [string, Policy, DeskPolicy | undefined][] = [
      ['first', first, withOffice(firstDesk, firstOffice)],
      ['scatter', scatter, withOffice(randomDesk, scatterOffice)],
      ['sensible', sensible, withOffice(sensibleDesk, sensibleOffice)],
      ['trade-savvy', savvy, withOffice(savvyDesk, savvyOffice)],
      ['front-office', savvy, frontOfficeDesk],
    ];
    let checks = 0;
    for (const [name, policy, desk] of policies)
      for (const seed of [11, 12, 13]) {
        const checked: Policy = (s, id, choices) => {
          invariant(s, `${name}:${seed}:${s.idx}:${id}`);
          checks++;
          return policy(s, id, choices);
        };
        const checkedDesk: DeskPolicy | undefined = desk
          ? (s) => {
              invariant(s, `${name}:${seed}:${s.idx}:desk-before`);
              const next = desk(s);
              invariant(next, `${name}:${seed}:${s.idx}:desk-after`);
              checks += 2;
              return next;
            }
          : undefined;
        const end = play(seed, seed === 12 ? 'lottery' : 'history', checked, {
          desk: checkedDesk,
          onSeason: (s) => {
            invariant(s, `${name}:${seed}:${s.idx}:season`);
            checks++;
          },
        });
        invariant(end, `${name}:${seed}:end`);
        expect(JSON.parse(JSON.stringify(end.bench))).toEqual(end.bench);
      }
    expect(checks).toBeGreaterThan(1000);
  });

  it('is deterministic: the same career gives the same bench', () => {
    const a = play(21, 'history', sensible, { desk: sensibleDesk });
    const b = play(21, 'history', sensible, { desk: sensibleDesk });
    expect(a.bench).toEqual(b.bench);
    expect(a.history.map((h) => h.moves)).toEqual(b.history.map((h) => h.moves));
  });

  it('starts with the landing spot\'s role players, who came with the team', () => {
    const s = newGame('history', 5);
    invariant(s, 'new');
    expect(s.bench.length).toBe(slotsFor(s.depth));
    expect(s.bench.every((p) => p.how === 'original')).toBe(true);
  });
});

describe('reconcile', () => {
  it('turns a memo gain into a newcomer or an upgrade, without changing depth or the rng', () => {
    const s = deskState(6);
    const seed = s.seed;
    s.depth += 5;
    const lines = reconcileBench(s, { key: 'test', cause: 'memo', log: true });
    invariant(s, 'gain');
    expect(s.depth).toBe(45);
    expect(s.seed).toBe(seed);
    expect(lines.length).toBeGreaterThan(0);
    expect(s.benchLog!.length).toBe(1);
  });

  it('turns a memo loss into a departure or a decline', () => {
    const s = deskState(6);
    const ids = s.bench.map((p) => p.id);
    s.depth -= 6;
    reconcileBench(s, { key: 'test', cause: 'memo' });
    invariant(s, 'loss');
    expect(s.bench.length <= ids.length).toBe(true);
    s.depth -= 1;
    reconcileBench(s, { key: 'test2', cause: 'memo' });
    invariant(s, 'small loss');
  });

  it('never mutates a bench another state shares', () => {
    const s = deskState(6);
    const copy = { ...s, depth: s.depth + 8 };
    const before = JSON.stringify(s.bench);
    syncCast(copy);
    expect(JSON.stringify(s.bench)).toBe(before);
    invariant(copy, 'copy');
  });

  it('lands every pool memo\'s cast effect on the bench', () => {
    for (const ev of Object.values(EVENTS)) {
      const s = deskState(8, [], 3);
      s.inbox = [{ id: ev.id }];
      for (const c of ev.choices(s)) {
        if (!c.effects?.cast || (c.needAssets ?? 0) > s.assets) continue;
        const next = choose(s, ev.id, c.id);
        if (next === s) continue;
        invariant(next, `${ev.id}/${c.id}`);
      }
    }
  });
});

describe('the season end', () => {
  it('ages the bench: expiring and old players leave, one summary line explains the drop', () => {
    const s = deskState(9);
    s.bench = s.bench.map((p, i) => (i === 0 ? { ...p, until: 9, born: 2003 + 9 - 35 } : p));
    const before = s.depth;
    s.depth = Math.round(s.depth - (3 + s.depth * 0.08));
    benchSeasonEnd(s, before, 2);
    invariant(s, 'decay');
    const line = s.news[s.news.length - 1];
    expect(line).toMatch(/Bench 40 → 34\.$/);
    expect(line).toMatch(/retired/);
  });

  it('says role players got paid elsewhere after a title', () => {
    const s = deskState(9);
    s.bench = s.bench.map((p) => ({ ...p, until: 9, born: 2003 + 9 - 28 }));
    const before = s.depth;
    s.depth = Math.round(s.depth - (3 + s.depth * 0.08) - 6);
    benchSeasonEnd(s, before, 5);
    invariant(s, 'title');
    expect(s.news[s.news.length - 1]).toMatch(/got paid elsewhere after the title/);
  });
});

describe('signings, prospects and trades carry who the player is', () => {
  it('a free-agency role player joins the bench as the board showed him', () => {
    const s = deskState(8);
    openFa(s);
    const p = rolePlayers(s).find((x) => x.kind === 'min')!;
    const r = signRolePlayer(s, p.id);
    expect(r.ok).toBe(true);
    invariant(r.state, 'signed');
    const b = r.state.bench.find((x) => x.id === p.id)!;
    expect(b.archetype).toBe(p.archetype);
    expect(2003 + 8 - b.born).toBe(p.age);
    expect(b.value).toBe(p.value);
    expect(b.how).toBe('minimum');
    expect(b.grades.shooting).toBe(p.desc.profile.shooting);
  });

  it('a re-signed generated prospect graduates to the bench with his archetype', () => {
    const s = deskState(10);
    openFa(s);
    openDraft(s);
    const p: Prospect = {
      id: 'g-test',
      name: 'Stretch big from Spain',
      pos: 'PF',
      born: 1993,
      from: 9,
      to: 13,
      peak: 8,
      first: 6,
      profile: { shooting: 7, creation: 3, defence: 5, rim: 5, rebounding: 6, durability: 7, ballNeed: 3, archetype: 'Stretch big' },
      drafted: 5,
      slot: 20,
      deal: { start: 6, end: 9, tier: 'mid', rookie: true },
    };
    s.prospects = [p];
    s.fa!.pending = ['g-test'];
    syncCast(s);
    const before = s.depth;
    expect(resolveProspect(s, 'g-test', true)).toBe(true);
    invariant(s, 'graduate');
    const b = s.bench.find((x) => x.id === 'g-test')!;
    expect(b.archetype).toBe('Stretch big');
    expect(b.how).toBe('drafted');
    expect(b.value).toBe(s.depth - before);
  });

  it('a star deal sends the bench players you picked, and is priced on their depth alone', () => {
    const s = deskState(8, ['kyrie']);
    const l = market(s).find((x) => x.status !== 'untouchable')!;
    const two = [...s.bench].sort((a, b) => a.value - b.value).slice(0, 2);
    const amount = two[0].value + two[1].value;
    const picked: Trade = { teamId: l.teamId, get: [l.id], give: [], assets: l.price, depth: amount, bench: two.map((p) => p.id) };
    const plain: Trade = { ...picked, bench: undefined };
    expect(evaluate(s, picked)).toEqual(evaluate(s, plain));
    expect(benchSent(s, picked).map((p) => p.id).sort()).toEqual(two.map((p) => p.id).sort());
    const r = applyTrade(s, picked);
    expect(r.ok).toBe(true);
    invariant(r.state, 'star deal');
    for (const p of two) expect(r.state.bench.some((x) => x.id === p.id)).toBe(false);
    expect(r.state.depth).toBe(s.depth - amount);
    expect(r.message).toContain('depth');
  });

  it('picks players for an amount exactly when it can', () => {
    const s = deskState(8);
    for (let n = 1; n <= s.depth; n++) {
      const got = pickForAmount(s.bench, n, s.idx);
      expect(Math.abs(sumBench(got) - n)).toBeLessThanOrEqual(2);
    }
  });

  it('role players coming back for a co-star join the bench from that team', () => {
    let found = false;
    for (const idx of [6, 8, 10, 12, 14]) {
      for (const id of ['kyrie', 'love', 'wade', 'bosh', 'davis']) {
        const s = deskState(idx, [id]);
        const o = saleOffers(s, id).find((x) => x.trade.depth < 0);
        if (!o) continue;
        const r = applyTrade(s, o.trade);
        expect(r.ok).toBe(true);
        invariant(r.state, 'sale');
        const fresh = r.state.bench.filter((p) => !s.bench.some((x) => x.id === p.id));
        expect(fresh.length).toBeGreaterThan(0);
        expect(fresh.every((p) => p.how === 'traded' && p.from === o.trade.teamId)).toBe(true);
        expect(r.message).toMatch(/year-old/);
        found = true;
        break;
      }
      if (found) break;
    }
    expect(found).toBe(true);
  });

  it('buying depth without a named player brings a newcomer from another team', () => {
    const s = deskState(8);
    const r = depthDeal(s, 6);
    expect(r.ok).toBe(true);
    invariant(r.state, 'bought');
    expect(r.state.bench.some((p) => !s.bench.some((x) => x.id === p.id) && p.how === 'traded')).toBe(true);
  });
});

describe('the role-player market', () => {
  it('lists 3 to 5 players fixed for the window, priced on the depth curve', () => {
    const s = deskState(8);
    const m = roleMarket(s);
    expect(m.length).toBeGreaterThanOrEqual(3);
    expect(m.length).toBeLessThanOrEqual(5);
    expect(roleMarket(s)).toEqual(m);
    for (const l of m) expect(l.price).toBe(depthBuyCost(l.player.value, false));
    const dl = { ...s, phase: 'midseason' as const };
    for (const l of roleMarket(dl)) expect(l.price).toBe(depthBuyCost(l.player.value, true));
    expect(benchMarket(s, windowKey(s))).toEqual(benchMarket(s, windowKey(s)));
  });

  it('offers a spread of values across windows, from several teams', () => {
    const vals = new Set<number>();
    const teams = new Set<string>();
    for (let idx = 2; idx < 14; idx++) for (const l of roleMarket(deskState(idx))) {
      vals.add(l.player.value);
      teams.add(l.player.from!);
    }
    expect(vals.size).toBeGreaterThanOrEqual(5);
    expect(teams.size).toBeGreaterThanOrEqual(8);
  });

  it('buying one costs what buying his depth costs, and he joins the bench as listed', () => {
    const s = deskState(8);
    const l = roleMarket(s)[0];
    const a = buyRolePlayer(s, l.player.id);
    const b = depthDeal(s, l.player.value);
    expect(a.ok).toBe(true);
    expect(a.state.assets).toBe(b.state.assets);
    expect(a.state.depth).toBe(b.state.depth);
    expect(a.state.trades).toEqual(b.state.trades);
    expect(a.state.patience).toBe(b.state.patience);
    invariant(a.state, 'buy');
    const got = a.state.bench.find((x) => x.id === l.player.id)!;
    expect(got.archetype).toBe(l.player.archetype);
    expect(roleMarket(a.state).some((x) => x.player.id === l.player.id)).toBe(false);
    expect(a.state.trades.done).toBe(1);
  });

  it('trading one of yours brings back what selling his depth would', () => {
    const s = deskState(8);
    const p = s.bench[0];
    const a = sellBenchPlayer(s, p.id);
    const b = depthDeal(s, -p.value);
    expect(a.ok).toBe(true);
    expect(a.state.assets).toBe(b.state.assets);
    expect(a.state.assets - s.assets).toBe(depthSellValue(p.value, false));
    expect(benchSalePrice(s, p)).toBe(depthSellValue(p.value, false));
    expect(a.state.bench.some((x) => x.id === p.id)).toBe(false);
    invariant(a.state, 'sell');
  });

  it('previews never advance the save\'s rng', () => {
    const s = deskState(8, ['kyrie']);
    const seed = s.seed;
    const l = roleMarket(s)[0];
    projectSeason(s, { ...currentRoster(s), depth: s.depth + l.player.value }, 100);
    const ml = market(s).find((x) => x.status !== 'untouchable')!;
    previewTrade(s, { teamId: ml.teamId, get: [ml.id], give: [], assets: 10, depth: s.bench[0].value, bench: [s.bench[0].id] }, 50);
    benchLine(s, s.bench[0]);
    benchFit(s, s.bench[0]);
    expect(s.seed).toBe(seed);
  });
});

describe('plain-language depth', () => {
  it('uses teamRating\'s own coefficient for wins', () => {
    const s = { cast: 40, trust: 50 };
    expect(teamRating(s, 90, 41) - teamRating(s, 90, 40)).toBeCloseTo(WINS_PER_POINT, 9);
    expect(depthWins(10)).toBeCloseTo(4.2, 9);
    // Past a cast of 70 each point is worth half.
    expect(depthWins(10, 80)).toBeCloseTo(teamRating(s, 90, 80) - teamRating(s, 90, 70), 9);
  });

  it('has a fixed scale of words', () => {
    expect([0, 11, 12, 19, 20, 29, 30, 37, 38, 80].map(depthWord)).toEqual(['Bare', 'Bare', 'Thin', 'Thin', 'Solid', 'Solid', 'Deep', 'Deep', 'Elite', 'Elite']);
    expect(DEPTH_SCALE.map((x) => x.min)).toEqual([38, 30, 20, 12, 0]);
    expect(depthWord(TYPICAL_DEPTH)).toBe('Solid');
    expect(depthSummary(31).line).toBe('Deep bench · 8 role players · worth about 13 wins a season');
  });

  it('gives every bench player a sensible model line', () => {
    const s = deskState(8, ['kyrie', 'love']);
    const mins = benchMinutes(s);
    const total = Object.values(mins).reduce((a, x) => a + x, 0);
    expect(total).toBeLessThanOrEqual(240);
    for (const p of s.bench) {
      const l = benchLine(s, p);
      expect(l.minutes).toBeGreaterThan(0);
      expect(l.minutes).toBeLessThanOrEqual(32);
      expect(l.points).toBeGreaterThanOrEqual(0);
      expect(l.points).toBeLessThan(20);
      expect(l.metrics.winsAdded).toBeCloseTo(p.value * WINS_PER_POINT, 1);
      if (l.three !== null) expect(l.three).toBeGreaterThanOrEqual(30);
      expect(Array.isArray(benchCovers(p))).toBe(true);
    }
  });
});

describe('old saves', () => {
  it('a version-6 save without a bench gets one that adds up to its depth, and keeps playing', () => {
    // A mid-career save from before the bench.
    let g = newGame('history', 31);
    for (let k = 0; k < 9; k++) {
      while (g.inbox.some((i) => !i.resolved)) {
        const it = g.inbox.find((i) => !i.resolved)!;
        g = choose(g, it.id, EVENTS[it.id].choices(g).filter((c) => (c.needAssets ?? 0) <= g.assets)[0].id);
      }
      g = advance(g);
    }
    const old = JSON.parse(JSON.stringify(g)) as Partial<GameState>;
    delete old.bench;
    delete old.benchLog;
    let s = repairSave(old as GameState);
    invariant(s, 'repaired');
    expect(s.bench.length).toBe(slotsFor(s.depth));
    for (let k = 0; k < 4 && s.phase !== 'finale'; k++) {
      while (s.inbox.some((i) => !i.resolved)) {
        const it = s.inbox.find((i) => !i.resolved)!;
        s = choose(s, it.id, EVENTS[it.id].choices(s).filter((c) => (c.needAssets ?? 0) <= s.assets)[0].id);
      }
      s = advance(s);
      invariant(s, `after ${k}`);
    }
  });

  it('a fresh bench at any depth adds up', () => {
    for (const d of [0, 1, 3, 7, 12, 24, 31, 48, 75, 100]) {
      const b = freshBench(['t', d], d, 5);
      expect(sumBench(b)).toBe(d);
      expect(b.length).toBe(slotsFor(d));
    }
  });
});
