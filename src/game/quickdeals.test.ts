import { describe, expect, it } from 'vitest';
import { scatter } from './autoplay';
import { advance, choose, newGame } from './engine';
import { EVENTS } from './events';
import { MAX_COSTARS } from './league';
import { startSeason, storyItems } from './plan';
import { hash } from './players';
import { applyReady, bringsLine, readyDeals, targets, type ReadyDeal, type Target } from './quickdeals';
import { STARS } from './stars';
import { evaluate, windowStatus } from './trades';
import type { GameState } from './types';

const answer = (s: GameState): GameState => {
  for (const i of storyItems(s)) {
    if (i.resolved) continue;
    const choices = EVENTS[i.id].choices(s).filter((c) => (c.needAssets ?? 0) <= s.assets);
    s = choose(s, i.id, choices[scatter(s, i.id, choices)].id);
  }
  return s;
};

/** Careers that build the team with ready-made deals only. Every deal on offer in every window is checked. */
function careers(seeds: number[], see: (s: GameState, t: Target, d: ReadyDeal[]) => void): GameState[] {
  return seeds.map((seed) => {
    let s = newGame(seed % 2 ? 'history' : 'lottery', seed);
    for (let guard = 0; s.phase !== 'finale' && guard < 200; guard++) {
      if (s.phase !== 'offseason' && s.phase !== 'midseason') {
        s = advance(s);
        continue;
      }
      s = answer(s);
      for (let k = 0; k < 3; k++) {
        const list = targets(s);
        const can = list.filter((t) => t.can);
        // A spread of the list: the best ones, and a few from further down.
        const look = [...can.slice(0, 3), ...can.slice(3).filter((t) => hash('look', seed, s.idx, s.phase, k, t.id) < 0.15), ...list.filter((t) => !t.can).slice(0, 2)];
        let done = false;
        for (const t of look) {
          const deals = readyDeals(s, t.id);
          see(s, t, deals);
          if (!done && deals[0]?.ok && hash('take', seed, s.idx, s.phase, k, t.id) < 0.4) {
            const r = applyReady(s, deals[hash('which', seed, s.idx, t.id) < 0.5 ? 0 : deals.length - 1]);
            expect(r.ok, `${t.id} in season ${s.idx}: ${r.message}`).toBe(true);
            s = r.state;
            done = true;
          }
          if (done) break;
        }
      }
      s = startSeason(s);
    }
    return s;
  });
}

describe('ready-made deals over simulated careers', () => {
  it('are all accepted as they stand, within every limit, and never touch the dice', { timeout: 120_000 }, () => {
    let trades = 0;
    let signings = 0;
    let bench = 0;
    let three = 0;
    const done = careers([1, 2, 3, 4], (s, t, deals) => {
      expect(deals.length).toBeLessThanOrEqual(3);
      if (deals.length === 3) three++;
      // A free agent with next to no chance of saying yes can be tried, but is not listed as one you can get.
      expect(deals.some((d) => d.ok && d.chance >= 0.1), `${t.id} (${t.way}) in season ${s.idx}: listed as ${t.can ? 'possible' : t.why}`).toBe(t.can);
      if (!t.can) expect(t.why, `${t.id} has no reason`).toBeTruthy();
      for (const d of deals) {
        if (!d.ok) {
          expect(d.missing).toBeTruthy();
          continue;
        }
        expect(d.chipsLeft).toBeGreaterThanOrEqual(0);
        expect(d.label).not.toMatch(/depth|picks/);
        if (d.trade) {
          trades++;
          const e = evaluate(s, d.trade);
          expect(e.valid && e.accepted, `${t.id} in season ${s.idx}: ${d.label}: ${e.problems.join(' ')} ${e.close ?? ''}`).toBe(true);
          // The fewest chips: one less and they say no.
          if (d.trade.assets > 0) expect(evaluate(s, { ...d.trade, assets: d.trade.assets - 1 }).accepted, `${d.label} overpays`).toBe(false);
          expect(s.costars.length - d.trade.give.length + 1).toBeLessThanOrEqual(MAX_COSTARS);
          const sum = (s.bench ?? []).filter((p) => d.trade!.bench?.includes(p.id)).reduce((a, p) => a + p.value, 0);
          expect(sum).toBe(d.trade.depth);
        } else if (d.offer) {
          signings++;
          expect(d.chance).toBeGreaterThan(0);
        } else bench++;
        const r = applyReady(s, d);
        expect(r.ok, `${t.id}: ${r.message}`).toBe(true);
        expect(r.message).not.toMatch(/depth|picks/);
        expect(r.state.costars.length).toBeLessThanOrEqual(MAX_COSTARS);
        expect(r.state.assets).toBeGreaterThanOrEqual(0);
        if (d.way === 'trade') {
          // Trades use no luck at all: the save's dice stay where they were.
          expect(r.state.seed).toBe(s.seed);
          expect(Math.round(r.state.assets)).toBe(Math.min(100, d.chipsLeft));
          expect(Math.round(r.state.trust)).toBe(Math.round(Math.max(0, Math.min(100, s.trust + d.trust))));
        }
      }
    });
    for (const s of done) expect(s.phase).toBe('finale');
    expect(trades).toBeGreaterThan(200);
    expect(signings).toBeGreaterThan(10);
    expect(bench).toBeGreaterThan(20);
    expect(three).toBeGreaterThan(5);
  });

  it('list and price without changing the save', () => {
    const s = answer(newGame('lottery', 8));
    const before = JSON.stringify(s);
    for (const t of targets(s).slice(0, 12)) readyDeals(s, t.id);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('the list', () => {
  it('is sorted by wins, with one line per player', () => {
    let s = answer(newGame('history', 6));
    s = startSeason(s);
    s = answer(s);
    const list = targets(s);
    expect(new Set(list.map((t) => t.id)).size).toBe(list.length);
    for (let i = 1; i < list.length; i++) expect(list[i - 1].wins).toBeGreaterThanOrEqual(list[i].wins);
    // Nobody signs at the deadline.
    expect(list.every((t) => t.way === 'trade')).toBe(true);
  });

  it('says why nothing can be done while a message blocks the office, and after the last trade', () => {
    const s = newGame('history', 6);
    const why = targets(s).find((t) => t.kind === 'star' && !/will not trade/.test(t.why ?? ''))!.why;
    expect(why).toBe('Answer the message on the Season tab first.');
    let open = answer(s);
    for (let k = 0; k < 2; k++) {
      const t = targets(open).find((x) => x.can && x.way === 'trade')!;
      open = applyReady(open, readyDeals(open, t.id)[0]).state;
    }
    expect(windowStatus(open).left).toBe(0);
    expect(targets(open).filter((t) => t.way === 'trade').every((t) => !t.can)).toBe(true);
  });

  it('names who leaves when the team is full', () => {
    const s = answer(newGame('history', 6));
    const ids = targets(s).filter((t) => t.kind === 'star').slice(-3).map((t) => t.id);
    const full: GameState = { ...s, costars: ids.map((id) => ({ id, since: 0 })), assets: 100 };
    for (const id of ids) delete full.starTeams[id];
    for (const t of targets(full).filter((x) => x.kind === 'star' && x.can)) {
      expect(t.way).toBe('trade');
      expect(ids).toContain(t.replaces);
    }
  });

  it('describes every star in one plain line', () => {
    for (const st of STARS) expect(bringsLine(st.id, 8), st.name).toMatch(/^[A-Z].*\.$/);
  });
});
