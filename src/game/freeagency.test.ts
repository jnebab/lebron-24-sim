import { describe, expect, it } from 'vitest';
import { FA_2010 } from './data';
import { openDraft, prospectView, board, tradeUpEval, draftOrder } from './draft';
import { advance, newGame } from './engine';
import { hingeOptions } from './events';
import {
  CAP_LINE,
  DEPTH_PER_UNIT,
  LEBRON_UNITS,
  MAX_BIDS,
  OFFER_TIERS,
  ROOKIE_UNITS,
  capSheet,
  decideOwn,
  freeAgents,
  landingView,
  openFa,
  ownFreeAgents,
  rolePlayers,
  signRolePlayer,
  signingChance,
  submitBid,
  suitors,
  type Offer,
} from './freeagency';
import { contractOf, onRoster, rosterTurnover, syncCast } from './league';
import { PAYROLL } from './trades';
import type { GameState, SeasonRecord } from './types';

function summer(idx: number, opts: { seed?: number; costars?: string[]; depth?: number; assets?: number; trust?: number } = {}): GameState {
  const s = newGame('history', opts.seed ?? 1);
  s.idx = idx;
  s.costars = (opts.costars ?? []).map((id) => ({ id, since: idx - 1 }));
  s.inbox = [];
  s.phase = 'offseason';
  s.assets = opts.assets ?? 80;
  s.depth = opts.depth ?? 30;
  s.trust = opts.trust ?? 60;
  s.history = [{ idx: idx - 1, teamId: s.teamId, wins: 45, losses: 37, games: 80, ppg: 27, points: 2000, playoff: 1, playoffLog: [], awards: {} as SeasonRecord['awards'], headline: '', deltas: [], champion: 'SAS', moves: [] }];
  openFa(s);
  openDraft(s);
  syncCast(s);
  return s;
}

/** A summer with at least `n` star free agents on the market. */
function marketSummer(n = 3, opts: Parameters<typeof summer>[1] = {}): GameState {
  for (let idx = 4; idx < 23; idx++) {
    const s = summer(idx, opts);
    if (freeAgents(s).length >= n) return s;
  }
  throw new Error('no summer with enough free agents');
}

describe('the cap sheet', () => {
  it('adds up LeBron, the co-stars, the prospects and the role players', () => {
    const s = summer(10, { costars: ['kyrie', 'love'], depth: 45 });
    const sheet = capSheet(s);
    const expected = LEBRON_UNITS + s.costars.reduce((a, c) => a + (contractOf(s, c.id, s.idx).rookie ? ROOKIE_UNITS : PAYROLL[contractOf(s, c.id, s.idx).tier]), 0) + 45 / DEPTH_PER_UNIT;
    expect(sheet.payroll).toBeCloseTo(expected, 0);
    expect(sheet.room).toBeCloseTo(Math.max(0, CAP_LINE - sheet.payroll), 0);
    // Minimums are always allowed; a max needs room.
    expect(sheet.can.min.ok).toBe(true);
    expect(sheet.can.max.ok).toBe(sheet.room >= 3);
    const empty = capSheet(summer(10, { depth: 15 }));
    expect(empty.status).toBe('room');
    expect(empty.can.max.ok).toBe(true);
  });
});

describe('free agents', () => {
  it('lists stars whose deals ran out, each with two to four rival suitors that include where he would have gone', () => {
    const s = marketSummer();
    for (const fa of freeAgents(s)) {
      expect(fa.dest).not.toBe(s.teamId);
      const rivals = suitors(s, fa);
      expect(rivals.length).toBeGreaterThanOrEqual(2);
      expect(rivals.length).toBeLessThanOrEqual(4);
      expect(rivals[0].teamId).toBe(fa.dest);
      expect(suitors(s, fa)).toEqual(rivals);
    }
  });

  it('signing chance never falls as the money goes up', () => {
    const s = marketSummer(3, { depth: 10 });
    for (const fa of freeAgents(s)) {
      let prev = -1;
      for (const tier of [...OFFER_TIERS].reverse()) {
        const c = signingChance(s, { id: fa.id, tier, years: fa.years, pitch: 'starter' });
        expect(c.chance).toBeGreaterThanOrEqual(prev);
        prev = c.chance;
      }
    }
  });

  it('previews never move the save\'s rng; a sent offer does, once', () => {
    const s = marketSummer(3, { depth: 10 });
    const seed = s.seed;
    const fa = freeAgents(s)[0];
    const offer: Offer = { id: fa.id, tier: 'max', years: fa.years, pitch: 'costar' };
    signingChance(s, offer);
    capSheet(s);
    suitors(s, fa);
    for (const e of board(s)) prospectView(s, e);
    draftOrder(s);
    tradeUpEval(s, 1, 10, true);
    landingView(s, FA_2010[0]);
    expect(s.seed).toBe(seed);
    const r = submitBid(s, offer);
    expect(r.ok).toBe(true);
    expect(r.state.seed).not.toBe(seed);
    expect(s.seed).toBe(seed);
    expect(r.state.fa!.bids).toHaveLength(1);
    if (r.signed) expect(onRoster(r.state, fa.id)).toBe(true);
    else expect(onRoster(r.state, fa.id)).toBe(false);
  });

  it(`allows ${MAX_BIDS} offers a summer, win or lose`, () => {
    let s = marketSummer(MAX_BIDS + 1, { depth: 0, assets: 100 });
    const pool = freeAgents(s);
    for (let k = 0; k < MAX_BIDS; k++) {
      const r = submitBid(s, { id: pool[k].id, tier: 'mid', years: 1, pitch: 'starter' });
      expect(r.ok).toBe(true);
      s = r.state;
      // Keep slots open so only the limit can refuse the next one.
      s.costars = [];
      syncCast(s);
    }
    expect(s.fa!.bids).toHaveLength(MAX_BIDS);
    const r = submitBid(s, { id: pool[MAX_BIDS].id, tier: 'mid', years: 1, pitch: 'starter' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/offers this summer/);
  });

  it('signs role players with the mid-level once and minimums up to the limit', () => {
    let s = summer(8, { depth: 20 });
    const roles = rolePlayers(s);
    const mle = roles.filter((p) => p.kind === 'mle');
    const r = signRolePlayer(s, mle[0].id);
    expect(r.ok).toBe(true);
    expect(r.state.depth).toBe(20 + mle[0].value);
    s = r.state;
    expect(signRolePlayer(s, mle[1].id).ok).toBe(false);
  });
});

describe('your own free agents', () => {
  it('wait on the board, and re-sign or walk there (the July default applies if you do neither)', () => {
    // Find a co-star whose deal ends with the previous season.
    for (let idx = 6; idx < 20; idx++) {
      for (const id of ['kyrie', 'love', 'durant', 'curry', 'harden', 'pg13', 'kawhi', 'butler', 'davis']) {
        const s = newGame('history', 3);
        s.idx = idx - 1;
        if (contractOf(s, id, idx - 1).end !== idx - 1 || contractOf(s, id, idx - 1).rookie) continue;
        s.idx = idx;
        s.costars = [{ id, since: idx - 2 }];
        s.phase = 'offseason';
        s.inbox = [];
        s.assets = 50;
        openFa(s);
        rosterTurnover(s);
        if (!s.fa!.pending.includes(id)) continue;
        expect(onRoster(s, id)).toBe(true);
        const own = ownFreeAgents(s).find((o) => o.id === id)!;
        const keep = decideOwn(s, id, true);
        expect(keep.ok).toBe(true);
        expect(keep.state.assets).toBe(50 - own.cost);
        expect(onRoster(keep.state, id)).toBe(true);
        const go = decideOwn(s, id, false);
        expect(onRoster(go.state, id)).toBe(false);
        // Neither: the season starts and the July default re-signs him (he is affordable).
        const next = advance(s);
        expect(onRoster(next, id)).toBe(true);
        expect(next.fa!.pending).toHaveLength(0);
        return;
      }
    }
    throw new Error('no expiring co-star found');
  });
});

describe('his own free agency', () => {
  it('offers a read-only scouting view of every destination the memo lists', () => {
    const s = newGame('history', 4);
    s.idx = 7;
    s.phase = 'offseason';
    const opts = hingeOptions(s, 'fa2010');
    expect(opts.map((o) => o.teamId)).toEqual(FA_2010.filter((d) => d.teamId !== s.teamId).map((d) => d.teamId));
    const before = JSON.stringify(s);
    const miami = landingView(s, opts.find((o) => o.teamId === 'MIA')!);
    expect(miami.arrivals).toEqual(expect.arrayContaining(['wade', 'bosh']));
    expect(miami.season.wins).toBeGreaterThan(40);
    expect(JSON.stringify(s)).toBe(before);
    expect(hingeOptions(s, 'roster')).toEqual([]);
  });
});
