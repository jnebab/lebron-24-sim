import { describe, expect, it } from 'vitest';
import { firstOffice, frontOfficeDesk, play, savvy, savvyDesk, savvyOffice, scatter, randomDesk, scatterOffice, sensible, sensibleDesk, sensibleOffice, first, firstDesk, withOffice, type DeskPolicy, type Policy } from './autoplay';
import { SEASONS } from './data';
import {
  CLASS_SIZE,
  FREE_REPORTS,
  MAX_PICK_MOVES,
  REPORT_COST,
  availableAt,
  board,
  draftClass,
  draftOrder,
  draftPlayer,
  draftStatus,
  openDraft,
  ownSlot,
  pickSales,
  pickValue,
  prospectView,
  scout,
  sellPick,
  tradeDown,
  tradeDownOffers,
  tradeUp,
  tradeUpEval,
} from './draft';
import { SAVE_VERSION, advance, newGame } from './engine';
import { openFa } from './freeagency';
import { deriveCast, onRoster, rivalField, syncCast, whereIs, youthAt } from './league';
import { STARS, STAR_BY_ID, realTeam } from './stars';
import type { GameState, SeasonRecord } from './types';

/** A state at the start of a summer with an open draft room and nothing in the inbox. */
function summer(idx: number, opts: { seed?: number; teamId?: string; wins?: number; playoff?: SeasonRecord['playoff']; costars?: string[] } = {}): GameState {
  const s = newGame('history', opts.seed ?? 1);
  s.idx = idx;
  s.teamId = opts.teamId ?? 'CLE';
  s.costars = (opts.costars ?? []).map((id) => ({ id, since: idx - 1 }));
  s.inbox = [];
  s.phase = 'offseason';
  s.assets = 60;
  s.depth = 40;
  const wins = opts.wins ?? 30;
  s.history = [{ idx: idx - 1, teamId: s.teamId, wins, losses: 82 - wins, games: 80, ppg: 27, points: 2000, playoff: opts.playoff ?? 0, playoffLog: [], awards: {} as SeasonRecord['awards'], headline: '', deltas: [], champion: 'SAS', moves: [] }];
  openFa(s);
  openDraft(s);
  syncCast(s);
  return s;
}

describe('the draft class', () => {
  it('is the same every time for a career, and different between careers', () => {
    for (const idx of [1, 8, 15, 22]) {
      const a = JSON.stringify(draftClass(1234, idx));
      const b = JSON.stringify(draftClass(1234, idx));
      expect(a).toBe(b);
      expect(JSON.stringify(draftClass(99, idx))).not.toBe(a);
      const cls = draftClass(1234, idx);
      expect(cls).toHaveLength(CLASS_SIZE);
      expect(new Set(cls.map((e) => e.rank)).size).toBe(CLASS_SIZE);
      expect(new Set(cls.map((e) => e.id)).size).toBe(CLASS_SIZE);
    }
  });

  it('puts every real star in his real draft year at his real slot, and in no other class', () => {
    const seen: Record<string, number> = {};
    for (let idx = 1; idx < SEASONS; idx++) {
      for (const e of draftClass(7, idx)) {
        if (!e.star) {
          // Unnamed: described, never named after a real person.
          expect(e.title).toMatch(/year-old/);
          continue;
        }
        const st = STAR_BY_ID[e.star];
        expect(st.drafted?.idx).toBe(idx);
        expect(e.rank).toBe(st.drafted?.slot);
        seen[e.star] = (seen[e.star] ?? 0) + 1;
      }
    }
    for (const st of STARS.filter((x) => x.drafted)) expect(seen[st.id]).toBe(1);
    expect(Object.keys(seen).length).toBe(STARS.filter((x) => x.drafted).length);
  });

  it('has busts and steals in it', () => {
    let busts = 0;
    let steals = 0;
    for (let idx = 1; idx < SEASONS; idx++) {
      for (const e of draftClass(3, idx).filter((x) => !x.star)) {
        const expected = 3.5 + 11 * Math.exp(-(e.rank - 1) / 5.5);
        if (e.desc.peak < expected * 0.6) busts++;
        if (e.desc.peak > expected * 1.45) steals++;
      }
    }
    expect(busts).toBeGreaterThan(30);
    expect(steals).toBeGreaterThan(20);
  });
});

describe('scouting', () => {
  it('narrows the ranges, keeps the truth inside them, and never changes the truth', () => {
    for (const idx of [2, 9, 14, 20]) {
      const s = summer(idx, { seed: 11 });
      for (const e of board(s)) {
        const truth = JSON.stringify(e.desc);
        const views = [0, 1, 2].map((lv) => prospectView(s, e, lv));
        for (let lv = 0; lv < 3; lv++) {
          const v = views[lv];
          expect(v.peak.floor).toBeLessThanOrEqual(e.desc.peak + 0.051);
          expect(v.peak.ceiling).toBeGreaterThanOrEqual(e.desc.peak - 0.051);
          for (const g of v.grades) {
            expect(g.lo).toBeLessThanOrEqual(e.desc.profile[g.key]);
            expect(g.hi).toBeGreaterThanOrEqual(e.desc.profile[g.key]);
          }
          if (lv > 0) {
            const prev = views[lv - 1];
            expect(v.peak.ceiling - v.peak.floor).toBeLessThanOrEqual(prev.peak.ceiling - prev.peak.floor + 0.11);
            v.grades.forEach((g, k) => expect(g.hi - g.lo).toBeLessThanOrEqual(prev.grades[k].hi - prev.grades[k].lo));
          }
        }
        expect(views[0].medical).toBeNull();
        expect(views[1].medical).not.toBeNull();
        expect(views[1].ceilingBand).toBeNull();
        expect(views[2].ceilingBand).not.toBeNull();
        expect(JSON.stringify(e.desc)).toBe(truth);
      }
    }
  });

  it('gives a few free reports, then charges, and stops at two per prospect', () => {
    let s = summer(6);
    const ids = board(s).map((e) => e.id);
    for (let k = 0; k < FREE_REPORTS; k++) s = scout(s, ids[k]).state;
    expect(s.assets).toBe(60);
    s = scout(s, ids[0]).state;
    expect(s.assets).toBe(60 - REPORT_COST);
    expect(s.draft!.scouted[ids[0]]).toBe(2);
    expect(scout(s, ids[0]).ok).toBe(false);
  });
});

describe('your pick', () => {
  it('follows the record: lottery for non-playoff teams, last for the champion', () => {
    expect(ownSlot(summer(5, { wins: 60, playoff: 5 })).slot).toBe(30);
    for (let seed = 1; seed <= 30; seed++) {
      const slot = ownSlot(summer(5, { wins: 20, playoff: 0, seed })).slot;
      expect(slot).toBeGreaterThanOrEqual(1);
      expect(slot).toBeLessThanOrEqual(14);
      const playoff = ownSlot(summer(5, { wins: 50, playoff: 2, seed })).slot;
      expect(playoff).toBeGreaterThanOrEqual(21);
      expect(playoff).toBeLessThanOrEqual(24);
    }
    // The lottery is deterministic from the save.
    expect(ownSlot(summer(5, { wins: 25, seed: 4 }))).toEqual(ownSlot(summer(5, { wins: 25, seed: 4 })));
  });

  it('has no draft room in 2003 (the pick was LeBron)', () => {
    const s = newGame('history', 1);
    expect(s.draft).toBeNull();
    expect(draftStatus(s).open).toBe(false);
  });

  it('prices pick trades with the market scale and gives a yes or no with what it would take', () => {
    const s = summer(9, { wins: 45, playoff: 1 });
    const slot = s.draft!.slot!;
    expect(pickValue(1)).toBeGreaterThan(pickValue(slot));
    const no = tradeUpEval(s, slot - 5, 0, false);
    expect(no.accepted).toBe(false);
    expect(no.close).toMatch(/Add \d+ picks & cap|next year's first/);
    let yes = no;
    let a = 0;
    while (!yes.accepted && a < 60) yes = tradeUpEval(s, slot - 5, ++a, false);
    expect(yes.accepted).toBe(true);
    // Adding more never turns a yes into a no.
    expect(tradeUpEval(s, slot - 5, a + 5, false).accepted).toBe(true);
    const up = tradeUp(s, slot - 5, a, false);
    expect(up.ok).toBe(true);
    expect(up.state.draft!.slot).toBe(slot - 5);
    expect(up.state.assets).toBe(60 - a);
    // Trading next year's first means no pick next summer.
    const fut = tradeUpEval(s, slot - 2, 0, true);
    if (fut.accepted) {
      const r = tradeUp(s, slot - 2, 0, true);
      expect(Object.keys(r.state.picksOwed)).toContain(String(s.idx + 1));
    }
  });

  it('trades down, sells, and limits pick trades per summer', () => {
    let s = summer(12, { wins: 25 });
    const offers = tradeDownOffers(s);
    expect(offers.length).toBeGreaterThan(0);
    const r = tradeDown(s, offers[0].to);
    expect(r.ok).toBe(true);
    expect(r.state.assets).toBe(60 + offers[0].assets);
    s = r.state;
    for (let k = 1; k < MAX_PICK_MOVES; k++) s = tradeDown(s, tradeDownOffers(s)[0].to).state;
    expect(tradeDown(s, tradeDownOffers(s)[0]?.to ?? 30).ok).toBe(false);
    const fresh = summer(12, { wins: 25 });
    const sale = pickSales(fresh).find((x) => x.kind === 'depth')!;
    const sold = sellPick(fresh, 'depth');
    expect(sold.ok).toBe(true);
    expect(sold.state.depth).toBe(40 + sale.amount);
    expect(sold.state.draft!.done).toBe(true);
    expect(sold.state.draft!.slot).toBeNull();
  });
});

describe('drafting', () => {
  it('a drafted real star is yours and nobody else\'s; a passed one follows history', () => {
    // 2009 draft (idx 6): Curry went 7th to Golden State in history.
    const s = summer(6, { wins: 20, seed: 2 });
    s.draft!.slot = 7;
    s.draft!.held = { 7: s.teamId };
    const avail = availableAt(s, 7).map((e) => e.id);
    expect(avail).toContain('curry');
    expect(avail).not.toContain('griffin'); // went first
    const r = draftPlayer(s, 'curry');
    expect(r.ok).toBe(true);
    const t = r.state;
    expect(onRoster(t, 'curry') || t.prospects.some((p) => p.star === 'curry')).toBe(true);
    for (const rv of rivalField(t)) expect(rv.stars).not.toContain('curry');
    expect(t.cast).toBe(deriveCast(t));
    // Passing on him: he goes to Golden State as he really did.
    const p = summer(6, { wins: 20, seed: 2 });
    p.draft!.slot = 8;
    const other = availableAt(p, 8).find((e) => !e.star)!;
    const q = draftPlayer(p, other.id).state;
    expect(whereIs(q, STAR_BY_ID.curry, 6)).toBe(realTeam(STAR_BY_ID.curry, 6, q.teamId));
    expect(q.prospects.some((x) => x.id === other.id)).toBe(true);
    expect(youthAt(q, 6)).toBeGreaterThanOrEqual(0);
  });

  it('a star whose real team is yours goes elsewhere if you do not draft him', () => {
    // Kyrie went first to Cleveland in 2011 (idx 8).
    const s = summer(8, { wins: 55, playoff: 2, teamId: 'CLE' });
    const pick = availableAt(s, s.draft!.slot!).find((e) => !e.star)!;
    const t = draftPlayer(s, pick.id).state;
    const team = whereIs(t, STAR_BY_ID.kyrie, 8);
    expect(team).not.toBe('CLE');
    expect(team).toBeTruthy();
    const order = draftOrder(t);
    expect(order.find((x) => x.id === 'kyrie')?.slot).toBe(1);
  });

  it('the scouting director picks if you start the season without picking', () => {
    const s = summer(10, { wins: 30 });
    const next = advance(s);
    expect(next.draft!.done).toBe(true);
    expect(next.draft!.took).toBeTruthy();
    expect(next.news.some((m) => m.startsWith('The scouting director drafted'))).toBe(true);
  });
});

describe('careers with the draft and free agency', () => {
  const policies: [string, Policy, DeskPolicy][] = [
    ['first', first, withOffice(firstDesk, firstOffice)],
    ['scatter', scatter, withOffice(randomDesk, scatterOffice)],
    ['sensible', sensible, withOffice(sensibleDesk, sensibleOffice)],
    ['savvy', savvy, withOffice(savvyDesk, savvyOffice)],
    ['front-office', savvy, frontOfficeDesk],
  ];

  it('never puts a star on two teams, with every policy', () => {
    for (const [, policy, desk] of policies) {
      for (let seed = 1; seed <= 4; seed++) {
        play(seed, seed % 2 ? 'history' : 'lottery', policy, {
          desk,
          onStep: (s) => {
            const seen = new Set(s.costars.map((c) => c.id));
            expect(seen.size).toBe(s.costars.length);
            for (const p of s.prospects) if (p.star) {
              expect(seen.has(p.star)).toBe(false);
              seen.add(p.star);
            }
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
    }
  });

  it('stays JSON-serialisable and deterministic, and records picks and signings in the season moves', () => {
    expect(SAVE_VERSION).toBe(6);
    const a = play(5, 'history', savvy, { desk: frontOfficeDesk });
    const b = play(5, 'history', savvy, { desk: frontOfficeDesk });
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(a).toEqual(b);
    expect(a.history.some((h) => h.moves.some((m) => /drafted|Traded the No\.|Sold the No\./.test(m)))).toBe(true);
    let signed = 0;
    for (let seed = 1; seed <= 12; seed++) signed += play(seed, 'history', savvy, { desk: frontOfficeDesk }).history.flatMap((h) => h.moves).filter((m) => / in free agency/.test(m)).length;
    expect(signed).toBeGreaterThan(0);
  });
});
