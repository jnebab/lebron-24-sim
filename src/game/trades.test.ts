import { describe, expect, it } from 'vitest';
import { play, savvy, savvyDesk, sensible, sensibleDesk } from './autoplay';
import { advance, newGame } from './engine';
import { deriveCast, expiringAfter, rivalField, rosterFits, syncCast } from './league';
import { FIT_MAX, FIT_MIN, dealAt, describeStar, fitFor, hash, isExpiring, metrics, projection, yearsLeft, type PlayerDesc, type StarProfile } from './players';
import { playerReport, projectSeason, scoutingCard, teamNeeds } from './scouting';
import { STARS, STAR_BY_ID, starValue } from './stars';
import { MAX_TRADES, applyTrade, depthDeal, evaluate, extend, expiringCostars, market, previewTrade, saleOffers, windowStatus, type Trade } from './trades';
import type { GameState } from './types';

/** A state sitting at a summer trade window with the given co-stars and nothing left in the inbox. */
function deskState(idx: number, costars: string[], seed = 1): GameState {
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

const fixture = (id: string, profile: Partial<StarProfile>, pos: PlayerDesc['pos'] = 'SF'): PlayerDesc => ({
  id,
  name: id,
  pos,
  born: 1990,
  from: 10,
  to: 15,
  peak: 16,
  first: 7,
  profile: { shooting: 5, creation: 5, defence: 5, rim: 4, rebounding: 5, durability: 7, ballNeed: 5, archetype: 'test', ...profile },
});

describe('scouting', () => {
  it('builds a deterministic card for every star in every season he plays', () => {
    const s = deskState(12, ['kyrie', 'love']);
    for (const st of STARS) {
      for (const idx of [st.first, st.from, Math.min(23, st.to + 2)]) {
        if (st.last !== undefined && idx > st.last) continue;
        const a = scoutingCard(s, st.id, idx);
        const b = scoutingCard(structuredClone(s), st.id, idx);
        expect(a).toEqual(b);
        expect(a.deal.start).toBeLessThanOrEqual(idx);
        expect(a.deal.end).toBeGreaterThanOrEqual(idx);
        expect(a.metrics.games).toBeLessThanOrEqual(a.metrics.length);
        expect(a.projection).toHaveLength(4);
        for (const y of a.projection) expect(y.low).toBeLessThanOrEqual(y.mid);
      }
    }
  });

  it('counts tenure from before 2003 only as "since before 2003"', () => {
    const s = deskState(9, []);
    expect(scoutingCard(s, 'kobe').sinceBefore2003).toBe(true);
    const wade = scoutingCard(s, 'wade');
    expect(wade.sinceBefore2003).toBe(false);
    expect(wade.seasonsWithTeam).toBe(10);
  });

  it('scores any described player, not only stars in STARS', () => {
    const prospect = fixture('prospect', { shooting: 8 });
    const r = playerReport(prospect, 9, []);
    expect(r.metrics.value).toBe(starValue(prospect, 9));
    expect(r.fit.mult).toBeGreaterThan(1);
    expect(r.age).toBe(2003 + 9 - 1990);
  });

  it('widens the projection with age and injury risk', () => {
    const young = fixture('young', { durability: 9 });
    const old = { ...fixture('old', { durability: 4 }), born: 1978 };
    const spread = (p: PlayerDesc) => projection(p, 12, 4).map((y) => y.high - y.low);
    expect(spread(old)[3]).toBeGreaterThan(spread(young)[3]);
    expect(spread(young)[3]).toBeGreaterThan(spread(young)[0]);
    expect(metrics(old, 12).risk).toBeGreaterThan(metrics(young, 12).risk);
  });

  it('runs rolling contracts with a final year', () => {
    for (const st of STARS) {
      const p = describeStar(st.id);
      for (let idx = st.first; idx <= Math.min(23, st.last ?? 23); idx++) {
        const d = dealAt(p, idx);
        expect(yearsLeft(d, idx)).toBeGreaterThanOrEqual(1);
        expect(d.end - d.start + 1).toBeLessThanOrEqual(5);
        expect(d.end - d.start + 1).toBeGreaterThanOrEqual(2);
        if (isExpiring(d, idx)) expect(dealAt(p, idx + 1).start).toBe(idx + 1);
      }
    }
    const s = deskState(12, []);
    for (const p of expiringAfter(s, 12)) expect(dealAt(p, 12, s.contracts[p.id]).end).toBe(12);
  });

  it('reports needs and projections for a hypothetical roster without touching the save', () => {
    const s = deskState(12, ['kyrie']);
    const before = structuredClone(s);
    const now = projectSeason(s, undefined, 120);
    const more = projectSeason(s, { costars: ['kyrie', 'love', 'curry'], depth: s.depth, moves: {} }, 120);
    expect(more.wins82).toBeGreaterThan(now.wins82);
    expect(more.titleOdds).toBeGreaterThanOrEqual(now.titleOdds);
    expect(now.rivals.filter((r) => r.conf === 'E')).toHaveLength(3);
    expect(teamNeeds(s).map((n) => n.key)).toEqual(['spacing', 'creation', 'defence', 'rim', 'depth']);
    expect(s).toEqual(before);
  });
});

describe('fit', () => {
  it('stays inside its bounds for every star beside any roster', () => {
    const ids = STARS.map((st) => st.id);
    for (const id of ids) {
      for (let k = 0; k < 6; k++) {
        const others = [0, 1].map((j) => ids[Math.floor(hash(id, k, j) * ids.length)]).filter((x) => x !== id);
        const f = fitFor(describeStar(id), others.map(describeStar), 12);
        expect(f.mult).toBeGreaterThanOrEqual(FIT_MIN);
        expect(f.mult).toBeLessThanOrEqual(FIT_MAX);
        expect(f.parts.map((x) => x.key)).toEqual(['spacing', 'creation', 'defence', 'rim', 'overlap']);
      }
    }
  });

  it('rewards shooting, punishes two ball-dominant creators, and values a big more without rim protection', () => {
    const shooter = fixture('shooter', { shooting: 9, ballNeed: 4 });
    const brick = fixture('brick', { shooting: 2, ballNeed: 4 });
    expect(fitFor(shooter, [], 12).mult).toBeGreaterThan(fitFor(brick, [], 12).mult);
    const guard = fixture('guard', { creation: 8, ballNeed: 9 }, 'PG');
    const guard2 = fixture('guard2', { creation: 8, ballNeed: 8 }, 'PG');
    expect(fitFor(guard, [guard2], 12).mult).toBeLessThan(fitFor(guard, [], 12).mult);
    const big = fixture('big', { rim: 9 }, 'C');
    const big2 = fixture('big2', { rim: 8 }, 'C');
    expect(fitFor(big, [], 12).mult).toBeGreaterThan(fitFor(big, [big2], 12).mult);
  });

  it('changes the cast: each co-star counts at value times fit', () => {
    const idx = 12;
    const candidates = STARS.filter((st) => starValue(st, idx) >= 10).map((st) => st.id);
    let changed = false;
    for (let i = 0; i < candidates.length - 1; i++) {
      const ids = [candidates[i], candidates[i + 1]];
      const s = deskState(idx, ids);
      const fits = rosterFits(ids, idx);
      const expected = s.depth + ids.reduce((a, id) => a + starValue(STAR_BY_ID[id], idx) * fits[id].mult, 0);
      expect(deriveCast(s)).toBe(Math.round(expected));
      const raw = s.depth + ids.reduce((a, id) => a + starValue(STAR_BY_ID[id], idx), 0);
      if (deriveCast(s) !== raw) changed = true;
    }
    expect(changed).toBe(true);
  });
});

describe('the market', () => {
  it('lists every star off his team once, with a status and a price', () => {
    const s = deskState(14, ['kyrie', 'love']);
    const list = market(s);
    expect(new Set(list.map((l) => l.id)).size).toBe(list.length);
    for (const l of list) {
      expect(['untouchable', 'listening', 'block']).toContain(l.status);
      expect(l.price).toBeGreaterThan(0);
      expect(l.teamId).not.toBe(s.teamId);
      expect(l.reason.length).toBeGreaterThan(5);
    }
    expect(list.some((l) => l.status === 'untouchable')).toBe(true);
    expect(list.some((l) => l.status !== 'untouchable')).toBe(true);
  });

  it('answers the same offer the same way every time, and adding value never turns a yes into a no', () => {
    let checked = 0;
    for (const idx of [6, 10, 14, 18, 21]) {
      const mine = STARS.filter((st) => starValue(st, idx) >= 8).slice(0, 2).map((st) => st.id);
      const s = deskState(idx, mine.slice(0, 1));
      for (const l of market(s).filter((x) => x.status !== 'untouchable').slice(0, 8)) {
        for (const assets of [0, 10, 25, 40]) {
          for (const depth of [0, 10]) {
            const base: Trade = { teamId: l.teamId, get: [l.id], give: [], assets, depth };
            const a = evaluate(s, base);
            expect(evaluate(structuredClone(s), base)).toEqual(a);
            const richer: Trade[] = [
              { ...base, assets: assets + 5 },
              { ...base, depth: depth + 5 },
              { ...base, give: [s.costars[0].id] },
            ];
            for (const r of richer) {
              const b = evaluate(s, r);
              expect(b.offered).toBeGreaterThanOrEqual(a.offered);
              expect(b.interest).toBeGreaterThanOrEqual(a.interest);
              if (a.accepted) expect(b.accepted).toBe(true);
              checked++;
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
  });
});

describe('deals', () => {
  it('sends a traded-away co-star to his new team, which gets stronger', () => {
    const s = deskState(12, ['kyrie', 'love']);
    const offers = saleOffers(s, 'kyrie');
    expect(offers.length).toBeGreaterThanOrEqual(3);
    for (const o of offers) {
      const before = rivalField(s).find((r) => r.teamId === o.trade.teamId)!;
      const res = applyTrade(s, o.trade);
      expect(res.ok, `${res.message} ${JSON.stringify(o.trade)}`).toBe(true);
      const after = rivalField(res.state).find((r) => r.teamId === o.trade.teamId)!;
      expect(after.stars).toContain('kyrie');
      expect(after.strength).toBeGreaterThan(before.strength - (o.kind === 'player' ? 30 : 0));
      if (o.kind !== 'player') expect(after.strength).toBeGreaterThan(before.strength);
      expect(res.state.costars.map((c) => c.id)).not.toContain('kyrie');
      // The save's generator never moves for a deal.
      expect(res.state.seed).toBe(s.seed);
    }
  });

  it('allows two deals per window and reopens at the next one', () => {
    let s = deskState(12, ['kyrie']);
    for (let i = 0; i < MAX_TRADES; i++) {
      const r = depthDeal(s, 2);
      expect(r.ok).toBe(true);
      s = r.state;
    }
    expect(windowStatus(s).open).toBe(false);
    expect(depthDeal(s, 2).ok).toBe(false);
    const listing = market(s).find((l) => l.status !== 'untouchable')!;
    expect(applyTrade(s, { teamId: listing.teamId, get: [listing.id], give: [], assets: 60, depth: 0 }).ok).toBe(false);
    s = advance(s); // to the deadline
    expect(s.phase).toBe('midseason');
    s.inbox = s.inbox.map((i) => ({ ...i, resolved: { choiceId: 'x', label: '', outcome: '', deltas: [] } }));
    expect(windowStatus(s).open).toBe(true);
    expect(depthDeal(s, 2).ok).toBe(true);
  });

  it('keeps the roster at three co-stars and freezes new arrivals for the window', () => {
    const idx = 14;
    const three = STARS.filter((st) => starValue(st, idx) >= 8).slice(0, 3).map((st) => st.id);
    const s = deskState(idx, three);
    s.assets = 100;
    const target = market(s).find((l) => l.status !== 'untouchable')!;
    const buy = applyTrade(s, { teamId: target.teamId, get: [target.id], give: [], assets: 100, depth: 0 });
    expect(buy.ok).toBe(false);
    expect(buy.message).toMatch(/three|3/);
    const swap = applyTrade(s, { teamId: target.teamId, get: [target.id], give: [three[0]], assets: 60, depth: 0 });
    expect(swap.ok).toBe(true);
    expect(swap.state.costars).toHaveLength(3);
    // He cannot be flipped again in the same window.
    const flip = saleOffers(swap.state, target.id)[0];
    const res = applyTrade(swap.state, flip.trade);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/arrived in this window/);
  });

  it('previews a deal without changing the save', () => {
    const s = deskState(12, ['kyrie', 'love']);
    const copy = structuredClone(s);
    const t = saleOffers(s, 'love')[0].trade;
    const p = previewTrade(s, t, 80);
    expect(s).toEqual(copy);
    expect(p.before.roster.costars).toContain('love');
    expect(p.after.roster.costars).not.toContain('love');
    expect(p.after.outlook.length).toBe(3);
    expect(p.reaction.trust).toBeLessThan(0);
  });

  it('extends a co-star in his final year, once', () => {
    for (const st of STARS.filter((x) => x.first >= 5)) {
      const p = describeStar(st.id);
      for (let idx = st.from; idx <= st.to; idx++) {
        if (!isExpiring(dealAt(p, idx), idx)) continue;
        const s = deskState(idx, [st.id]);
        expect(expiringCostars(s)).toEqual([st.id]);
        const r = extend(s, st.id);
        expect(r.ok).toBe(true);
        expect(expiringCostars(r.state)).toEqual([]);
        expect(r.state.assets).toBeLessThan(s.assets);
        return;
      }
    }
    throw new Error('no expiring co-star found');
  });
});

describe('careers with the trade desk', () => {
  it('never puts a star on two teams', () => {
    for (let seed = 1; seed <= 12; seed++) {
      play(seed, seed % 2 ? 'history' : 'lottery', seed % 3 ? savvy : sensible, {
        desk: seed % 3 ? savvyDesk : sensibleDesk,
        onStep: (s) => {
          const seen = new Set(s.costars.map((c) => c.id));
          expect(seen.size).toBe(s.costars.length);
          for (const r of rivalField(s)) {
            for (const id of r.stars) {
              expect(seen.has(id)).toBe(false);
              seen.add(id);
            }
          }
          expect(s.costars.length).toBeLessThanOrEqual(3);
          expect(s.cast).toBe(deriveCast(s));
        },
      });
    }
  });

  it('stays JSON-serialisable and deterministic', () => {
    const a = play(5, 'history', savvy, { desk: savvyDesk });
    const b = play(5, 'history', savvy, { desk: savvyDesk });
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(a).toEqual(b);
    expect(a.history.some((h) => h.moves.some((m) => m.startsWith('Traded')))).toBe(true);
  });
});
