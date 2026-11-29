import { describe, expect, it } from 'vitest';
import { first, firstDesk, firstOffice, frontOfficeDesk, play, randomDesk, savvy, savvyDesk, savvyOffice, scatter, scatterOffice, sensible, sensibleDesk, sensibleOffice, withOffice, type DeskPolicy, type Policy } from './autoplay';
import { actAt } from './data';
import { SAVE_VERSION, advance, choose, newGame } from './engine';
import { rivalField, syncCast, whereIs } from './league';
import {
  MAX_ASKS,
  PROFILES,
  RAISE_CAST,
  acceptMandate,
  baseTarget,
  budgetOverrun,
  currentMandate,
  defaultMandate,
  effectiveTarget,
  mandateView,
  ownerAnswer,
  ownerProfile,
  ownerVerdict,
  proposeMandate,
  type Ask,
} from './owner';
import { hash } from './players';
import { STARS, STAR_BY_ID } from './stars';
import {
  COLD_MULT,
  FAIR_MAX,
  INSULT_MAX,
  MAX_INCOMING,
  MAX_ROUNDS,
  PAYROLL,
  applyTrade,
  buildIncoming,
  counterOffer,
  evaluate,
  market,
  offerTrade,
  previewTrade,
  proposeTrade,
  rivalBid,
  talksWith,
  tradeValue,
  walkAway,
  windowStatus,
  type Trade,
} from './trades';
import type { GameState, PlayoffLevel, Target } from './types';

/** A summer state with the given co-stars and nothing in the inbox but the mandate. */
function summer(idx: number, costars: string[], seed = 1, teamId = 'CLE'): GameState {
  const s = newGame('history', seed);
  s.idx = idx;
  s.teamId = teamId;
  s.costars = costars.map((id) => ({ id, since: idx - 1 }));
  s.inbox = [{ id: 'mandate' }];
  s.phase = 'offseason';
  s.assets = 60;
  s.depth = 40;
  s.owner.mandate = null;
  s.talks.key = '';
  syncCast(s);
  // The office opens the way buildOffseason opens it.
  const next = choose(s, 'nothing', 'nothing');
  expect(next).toBe(s);
  s.owner.mandate = defaultMandate(s);
  return s;
}

/** The old hidden expectation, for comparison. */
function oldExpect(idx: number, cast: number): number {
  const act = actAt(idx).n;
  const pricey = cast >= 65 ? 1 : 0;
  return act === 1 ? Math.min(2, Math.floor(idx / 2)) : act === 4 ? 1 + pricey : 3 + pricey;
}

describe('the owner mandate', () => {
  it('defaults to the old expectation, season by season', () => {
    for (let idx = 0; idx < 24; idx++) {
      for (const cast of [40, 64, 65, 80]) {
        const s = summer(idx, []);
        const m = defaultMandate(s);
        expect(m.kind).toBe('default');
        expect(effectiveTarget(m, cast)).toBe(Math.min(5, oldExpect(idx, cast)));
        expect(m.raise).toBe(actAt(idx).n !== 1);
        expect(baseTarget(idx).target).toBe(oldExpect(idx, 0));
      }
    }
  });

  it('moves patience close to the old formula under the default mandate', () => {
    for (const team of ['CLE', 'MIA', 'LAL', 'NYK', 'DEN']) {
      const prof = ownerProfile(team);
      for (const idx of [2, 7, 13, 20]) {
        for (const level of [0, 1, 2, 3, 4, 5] as PlayoffLevel[]) {
          for (const patience of [25, 50, 80]) {
            const s = summer(idx, [], 1, team);
            s.patience = patience;
            s.cast = 60;
            const gap = level - oldExpect(idx, s.cast);
            const swing = gap * 7 + (level === 5 ? 8 : 0);
            const damp = swing > 0 && patience > 60 ? Math.max(0.4, 1 - (patience - 60) / 50) : 1;
            const old = Math.max(0, Math.min(100, patience + (52 - patience) * 0.25 + swing * damp));
            ownerVerdict(s, level);
            // The profile weights each level by 0.9 to 1.25 and drifts to its own neutral: within a few points of the old swing.
            expect(Math.abs(s.patience - old)).toBeLessThanOrEqual(Math.abs(gap) * 7 * Math.abs(Math.max(prof.miss, prof.met) - 1) + Math.abs(prof.neutral - 52) * 0.25 + 0.5);
          }
        }
      }
    }
  });

  it('answers the same ask the same way every time, and never offers less budget for a bigger promise', () => {
    for (let k = 0; k < 60; k++) {
      const team = ['CLE', 'MIA', 'LAL', 'NYK', 'DEN', 'TOR'][k % 6];
      const s = summer(5 + (k % 12), [], k, team);
      s.patience = Math.round(hash('p', k) * 90) + 5;
      s.owner.credit = Math.round(hash('c', k) * 6) - 3;
      const offered = (levels: 1 | 2, want: 'budget' | 'assets') => {
        const a = ownerAnswer(s, { kind: 'stretch', levels, want, amount: 99 });
        if (a.problems.length) return null;
        expect(a.answer).not.toBe('yes');
        return a.terms ? (want === 'budget' ? a.terms.budget : a.terms.injection) : want === 'budget' ? defaultMandate(s).budget : 0;
      };
      for (const want of ['budget', 'assets'] as const) {
        const one = offered(1, want);
        const two = offered(2, want);
        if (one !== null && two !== null) expect(two).toBeGreaterThanOrEqual(one);
      }
      const asks: Ask[] = [{ kind: 'retool', levels: 1 }, { kind: 'plan' }, { kind: 'stretch', levels: 1, want: 'budget', amount: 1 }];
      for (const ask of asks) expect(ownerAnswer(s, ask)).toEqual(ownerAnswer(structuredClone(s), ask));
    }
  });

  it('is more generous with more patience', () => {
    const lo = summer(12, [], 3, 'NYK');
    const hi = structuredClone(lo);
    lo.patience = 25;
    hi.patience = 85;
    const ask: Ask = { kind: 'stretch', levels: 1, want: 'budget', amount: 99 };
    const budget = (s: GameState) => ownerAnswer(s, ask).terms?.budget ?? defaultMandate(s).budget;
    expect(budget(hi)).toBeGreaterThanOrEqual(budget(lo));
    expect(ownerAnswer(hi, { kind: 'plan' }).score).toBeGreaterThan(ownerAnswer(lo, { kind: 'plan' }).score);
  });

  it('negotiates in rounds: yes agrees, a counter stands, a no costs patience, a few proposals a summer', () => {
    let s = summer(9, [], 2, 'CLE');
    s.patience = 30;
    const no = ownerAnswer(s, { kind: 'retool', levels: 2 });
    expect(no.answer).toBe('no');
    const r1 = proposeMandate(s, { kind: 'retool', levels: 2 });
    expect(r1.state.patience).toBe(29);
    expect(currentMandate(r1.state)!.rounds).toBe(1);
    s = r1.state;
    s.patience = 70;
    const counter = ownerAnswer(s, { kind: 'stretch', levels: 1, want: 'budget', amount: 4 });
    expect(counter.answer).toBe('counter');
    const r2 = proposeMandate(s, { kind: 'stretch', levels: 1, want: 'budget', amount: 4 });
    const m = currentMandate(r2.state)!;
    expect(m.agreed).toBe(false);
    expect(m.target).toBe(defaultMandate(s).target + 1);
    expect(m.budget).toBe(counter.terms!.budget);
    let st = r2.state;
    for (let k = 2; k < MAX_ASKS; k++) {
      st.patience = 10;
      st = proposeMandate(st, { kind: 'retool', levels: 2 }).state;
    }
    // His counter still stands after a later no.
    expect(currentMandate(st)!.budget).toBe(counter.terms!.budget);
    expect(ownerAnswer(st, { kind: 'plan' }).problems[0]).toContain(`${MAX_ASKS} proposals`);
    const done = acceptMandate(st);
    expect(currentMandate(done)!.agreed).toBe(true);
    expect(done.inbox.find((i) => i.id === 'mandate')!.resolved).toBeTruthy();
    // A yes agrees at once and answers the card.
    const t = summer(9, [], 2, 'CLE');
    t.patience = 70;
    const yes = proposeMandate(t, { kind: 'stretch', levels: 1, want: 'budget', amount: 0.5 });
    expect(yes.answer.answer).toBe('yes');
    expect(currentMandate(yes.state)!.agreed).toBe(true);
    expect(yes.state.inbox.find((i) => i.id === 'mandate')!.resolved).toBeTruthy();
  });

  it('pays an injection and charges LeBron for a prime-years retool when agreed', () => {
    const s = summer(4, [], 2, 'CLE');
    s.patience = 90;
    const r = proposeMandate(s, { kind: 'stretch', levels: 1, want: 'assets', amount: 4 });
    expect(r.answer.answer).toBe('yes');
    expect(r.state.assets).toBe(s.assets + 4);
    const p = summer(13, [], 2, 'CLE');
    p.patience = 90;
    p.trust = 60;
    const rt = proposeMandate(p, { kind: 'retool', levels: 1 });
    expect(rt.answer.answer).toBe('yes');
    expect(rt.state.trust).toBe(55);
  });

  it('judges the season against the promise: met beats missed, a broken stretch promise costs credit, a plan forgives', () => {
    const at = (level: PlayoffLevel, mutate?: (s: GameState) => void) => {
      const s = summer(12, [], 4, 'CLE');
      s.patience = 50;
      s.cast = 50;
      mutate?.(s);
      const r = ownerVerdict(s, level);
      return { s, r };
    };
    const met = at(3);
    const miss1 = at(2);
    const miss2 = at(1);
    expect(met.r.met).toBe(true);
    expect(miss1.r.met).toBe(false);
    expect(met.s.patience).toBeGreaterThan(miss1.s.patience);
    expect(miss1.s.patience).toBeGreaterThan(miss2.s.patience);
    // A stretch promise: met earns credit and next year's budget; broken costs twice the credit.
    const stretch = (s: GameState) => {
      s.owner.mandate = { ...defaultMandate(s), target: 4, kind: 'stretch', agreed: true };
    };
    const kept = at(4, stretch);
    expect(kept.s.owner.credit).toBe(1);
    expect(kept.s.owner.bonus).toBe(1);
    const broken = at(2, stretch);
    expect(broken.s.owner.credit).toBe(-2);
    expect(broken.s.patience).toBeLessThan(miss1.s.patience);
    // Over-promising hurts: the same season under a stretch promise ends lower.
    expect(at(3, stretch).s.patience).toBeLessThan(met.s.patience);
    // A two-year plan forgives this season's miss.
    const plan = at(1, (s) => {
      s.owner.mandate = { ...defaultMandate(s), horizon: 'two-year', forgive: 1, kind: 'plan', agreed: true };
    });
    expect(plan.s.patience).toBeGreaterThan(miss2.s.patience);
    // A frugal owner and a big spender weigh a miss differently.
    expect(PROFILES.spender.miss).toBeGreaterThan(PROFILES.patient.miss);
  });

  it('prices going over the budget', () => {
    const s = summer(12, [], 1, 'CLE');
    const prof = ownerProfile('CLE');
    const b = currentMandate(s)!.budget;
    expect(budgetOverrun(s, b - 2, b - 0.5).patience).toBe(0);
    const o = budgetOverrun(s, b - 1, b + 1.5);
    expect(o.over).toBe(1.5);
    expect(o.patience).toBe(-Math.ceil(1.5 * prof.overrun));
    expect(o.line).toContain('Over the mandate\'s budget by 1.5 units');
    // Already over: only the new units count.
    expect(budgetOverrun(s, b + 1, b + 2).over).toBe(1);
    expect(budgetOverrun(s, b + 2, b + 1).patience).toBe(0);
    // No mandate for another season or team: no charge.
    const other = structuredClone(s);
    other.idx = 13;
    expect(budgetOverrun(other, 0, 30).patience).toBe(0);
  });

  it('charges the overrun when a trade adds payroll past the budget', () => {
    const s = summer(12, ['kyrie', 'love'], 1, 'CLE');
    s.owner.mandate = { ...currentMandate(s)!, budget: 9, agreed: true };
    const target = market(s).filter((l) => l.status !== 'untouchable' && l.price <= 50 && PAYROLL[l.tier] >= 2)[0];
    const t: Trade = { teamId: target.teamId, get: [target.id], give: [], assets: 55, depth: 0 };
    expect(evaluate(s, t).accepted).toBe(true);
    const p = previewTrade(s, t, 40);
    expect(p.reaction.budget!.patience).toBeLessThan(0);
    const r = applyTrade(s, t);
    expect(r.ok).toBe(true);
    expect(r.state.owner.overrun).toBe(-p.reaction.budget!.patience);
  });

  it('follows him to a new team: a new owner and new terms', () => {
    const s = summer(7, [], 1, 'CLE');
    s.owner.credit = 2;
    s.teamId = 'MIA';
    const next = choose({ ...s, inbox: [{ id: 'mandate' }, { id: 'workload' }] }, 'workload', 'standard');
    expect(currentMandate(next)!.teamId).toBe('MIA');
    expect(next.owner.credit).toBe(0);
    expect(mandateView(next)!.profile.key).toBe(ownerProfile('MIA').key);
  });

  it('never advances the save rng when you look', () => {
    const s = summer(12, ['kyrie', 'love'], 7);
    const seed = s.seed;
    mandateView(s);
    ownerAnswer(s, { kind: 'plan' });
    ownerAnswer(s, { kind: 'stretch', levels: 2, want: 'assets', amount: 10 });
    const l = market(s).find((x) => x.status !== 'untouchable')!;
    const t: Trade = { teamId: l.teamId, get: [l.id], give: [], assets: Math.floor(l.price * 0.85), depth: 0 };
    counterOffer(s, t);
    buildIncoming(s);
    for (const x of market(s)) rivalBid(s, x.id);
    previewTrade(s, t, 40);
    expect(s.seed).toBe(seed);
    const r = proposeTrade(s, t);
    expect(r.state.seed).toBe(seed);
  });
});

describe('trade talks', () => {
  /** Offers near their ask, across many states. */
  function nearMisses(): { s: GameState; t: Trade }[] {
    const out: { s: GameState; t: Trade }[] = [];
    for (const [idx, ids] of [[8, ['wade']], [12, ['kyrie', 'love']], [16, ['davis']], [5, []], [19, ['davis', 'westbrook']]] as [number, string[]][]) {
      for (const seed of [1, 2]) {
        const s = summer(idx, ids, seed);
        s.inbox = [];
        for (const l of market(s).filter((x) => x.status !== 'untouchable').slice(0, 12)) {
          for (const share of [0.8, 0.9, 0.97]) out.push({ s, t: { teamId: l.teamId, get: [l.id], give: [], assets: Math.floor(l.price * share), depth: 0 } });
          if (ids.length && s.costars.length < 3) out.push({ s, t: { teamId: l.teamId, get: [l.id], give: [ids[0]], assets: 0, depth: 0 } });
        }
      }
    }
    return out;
  }

  it('counters close offers with a deal they accept exactly as stated', () => {
    let counters = 0;
    for (const { s, t } of nearMisses()) {
      const ev = evaluate(s, t);
      if (!ev.valid || ev.accepted) continue;
      const r = proposeTrade(s, t);
      if (ev.interest < 0.75) {
        expect(r.answer).toBe('no');
        continue;
      }
      if (r.answer !== 'counter') continue;
      counters++;
      const c = offerTrade(r.counter!);
      const e = evaluate(r.state, c);
      expect(e.valid).toBe(true);
      expect(e.accepted).toBe(true);
      expect(talksWith(r.state, t.teamId).counter).toEqual(r.counter);
      expect(applyTrade(r.state, c).ok).toBe(true);
      // A picks counter states an exact price at or below the top of the range shown now.
      const shown = evaluate(r.state, t).closeRange;
      if (shown?.kind === 'assets' && c.get.join() === t.get.join() && c.give.join() === t.give.join() && !c.takeBack && c.depth === t.depth) {
        expect(c.assets - t.assets).toBe(shown.need);
        expect(c.assets - t.assets).toBeLessThanOrEqual(shown.hi);
      }
    }
    expect(counters).toBeGreaterThan(10);
  });

  it('lets on a price range that holds the real price, is enough at its top, and narrows with talks', () => {
    let narrowed = 0;
    for (const { s, t } of nearMisses()) {
      const ev = evaluate(s, t);
      if (!ev.valid || ev.accepted || ev.closeRange?.kind !== 'assets') continue;
      const r = ev.closeRange;
      expect(r.lo).toBeLessThanOrEqual(r.need);
      expect(r.hi).toBeGreaterThanOrEqual(r.need);
      expect(evaluate(s, { ...t, assets: t.assets + r.need }).accepted).toBe(true);
      if (r.need > 1) expect(evaluate(s, { ...t, assets: t.assets + r.need - 1 }).accepted).toBe(false);
      expect(evaluate(s, { ...t, assets: t.assets + r.hi }).accepted).toBe(true);
      expect(evaluate(structuredClone(s), t).closeRange).toEqual(r);
      if (ev.interest < 0.75) continue;
      const after = proposeTrade(s, t).state;
      const r2 = evaluate(after, t).closeRange;
      if (r2?.kind === 'assets' && !talksWith(after, t.teamId).cold) {
        expect(r2.hi - r2.lo).toBeLessThanOrEqual(r.hi - r.lo);
        if (r2.hi - r2.lo < r.hi - r.lo) narrowed++;
      }
    }
    expect(narrowed).toBeGreaterThan(5);
  });

  it('keeps evaluate monotonic with talks and cold teams', () => {
    for (const { s, t } of nearMisses().slice(0, 40)) {
      const cold = structuredClone(s);
      cold.talks.teams[t.teamId] = { ...talksWith(s, t.teamId), cold: true };
      const a = evaluate(cold, t);
      const b = evaluate(cold, { ...t, assets: Math.min(s.assets, t.assets + 5) });
      expect(b.offered).toBeGreaterThanOrEqual(a.offered);
      if (a.accepted) expect(b.accepted).toBe(true);
      if (evaluate(s, t).valid) expect(a.ask).toBeGreaterThanOrEqual(evaluate(s, t).ask);
    }
  });

  it('goes cold after two lowballs or two walk-outs, asks more for the rest of the window, and forgets next window', () => {
    const s = summer(12, ['kyrie', 'love'], 1);
    s.inbox = [];
    const l = market(s).find((x) => x.status !== 'untouchable' && x.price >= 12)!;
    const low: Trade = { teamId: l.teamId, get: [l.id], give: [], assets: Math.floor(l.price * 0.3), depth: 0 };
    const askBefore = evaluate(s, low).ask;
    const a = proposeTrade(s, low);
    expect(a.answer).toBe('no');
    expect(talksWith(a.state, l.teamId).cold).toBe(false);
    const b = proposeTrade(a.state, low);
    expect(talksWith(b.state, l.teamId).cold).toBe(true);
    expect(evaluate(b.state, low).ask).toBe(Math.round(askBefore * COLD_MULT));
    expect(b.state.talks.log.some((x) => x.includes('went cold'))).toBe(true);
    // Three proposals a window, then no more counters.
    const c = proposeTrade(b.state, low);
    expect(proposeTrade(c.state, low).answer).toBe('closed');
    expect(talksWith(c.state, l.teamId).rounds).toBe(MAX_ROUNDS);
    // Walking away twice from counters also makes a team cold.
    const near: Trade = { ...low, assets: Math.floor(l.price * 0.9) };
    const n1 = proposeTrade(s, near);
    if (n1.answer === 'counter') {
      const w1 = walkAway(n1.state, l.teamId);
      expect(talksWith(w1, l.teamId).walks).toBe(1);
      const n2 = proposeTrade(w1, near);
      if (n2.answer === 'counter') expect(talksWith(walkAway(n2.state, l.teamId), l.teamId).cold).toBe(true);
    }
    // The next window starts warm.
    let next = structuredClone(b.state);
    next.inbox = [];
    next = advance(next);
    expect(next.phase).toBe('midseason');
    expect(talksWith(next, l.teamId).cold).toBe(false);
    expect(next.history.length).toBe(0);
  });

  it('builds a deterministic, fair-ish desk of offers that respects the limits', () => {
    let seen = 0;
    let insults = 0;
    for (let seed = 1; seed <= 10; seed++) {
      play(seed, 'history', savvy, {
        desk: frontOfficeDesk,
        onStep: (s) => {
          if (s.phase !== 'offseason' && s.phase !== 'midseason') return;
          const offers = buildIncoming(s);
          expect(buildIncoming(structuredClone(s))).toEqual(offers);
          expect(offers.length).toBeLessThanOrEqual(MAX_INCOMING);
          expect(new Set(offers.map((o) => o.teamId)).size).toBe(offers.length);
          const acquired = windowStatus(s).acquired;
          for (const o of offers) {
            seen++;
            const t = offerTrade(o);
            const e = evaluate(s, t);
            expect(e.accepted).toBe(true);
            expect(e.interest).toBeLessThanOrEqual(INSULT_MAX);
            if (e.interest > FAIR_MAX) insults++;
            expect(o.teamId).not.toBe(s.teamId);
            for (const id of t.give) expect(acquired).not.toContain(id);
            expect(s.costars.length - t.give.length + t.get.length).toBeLessThanOrEqual(3);
            // Never a free lunch, by the neutral valuation (a player on the block lists 10% under it).
            const got = t.get.reduce((a, id) => a + tradeValue(s, id), 0) + Math.max(0, -t.assets) + Math.max(0, -t.depth);
            const sent = t.give.reduce((a, id) => a + tradeValue(s, id), 0) + Math.max(0, t.assets) + Math.max(0, t.depth);
            expect(got).toBeLessThanOrEqual(sent * 1.12 + 1);
          }
        },
      });
    }
    expect(seen).toBeGreaterThan(50);
    expect(insults / seen).toBeLessThan(0.2);
  });

  it('can lose a player on the block to the rival bidder by the deadline, and never puts a star on two teams', () => {
    let lost = 0;
    for (let seed = 1; seed <= 30 && lost === 0; seed++) {
      for (const idx of [9, 13, 17]) {
        const s = summer(idx, [], seed);
        s.inbox = [];
        const block = market(s).filter((l) => l.status === 'block');
        let st = s;
        for (const l of block) {
          const r = proposeTrade(st, { teamId: l.teamId, get: [l.id], give: [], assets: 1, depth: 0 });
          if (r.answer !== 'invalid' && r.answer !== 'closed') st = r.state;
        }
        const risky = block.map((l) => ({ l, rb: rivalBid(st, l.id) })).filter((x) => x.rb);
        const next = advance(st);
        for (const { l, rb } of risky) {
          const gone = whereIs(next, STAR_BY_ID[l.id]) === rb!.teamId;
          expect(gone).toBe(hash('rivallost', s.career, idx, l.id) < rb!.risk);
          if (gone) lost++;
        }
        const seen = new Set(next.costars.map((c) => c.id));
        for (const r of rivalField(next)) for (const id of r.stars) {
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
      }
    }
    expect(lost).toBeGreaterThan(0);
    expect(STARS.length).toBeGreaterThan(0);
  });
});

describe('careers with the front-office politics', () => {
  const policies: [string, Policy, DeskPolicy][] = [
    ['first', first, withOffice(firstDesk, firstOffice)],
    ['scatter', scatter, withOffice(randomDesk, scatterOffice)],
    ['sensible', sensible, withOffice(sensibleDesk, sensibleOffice)],
    ['savvy', savvy, withOffice(savvyDesk, savvyOffice)],
    ['front office', savvy, frontOfficeDesk],
  ];
  it('finishes a career under every policy, with a verdict every season', () => {
    for (const [, policy, desk] of policies) {
      for (const seed of [11, 12]) {
        const s = play(seed, seed % 2 ? 'history' : 'lottery', policy, { desk });
        expect(s.phase).toBe('finale');
        expect(s.history).toHaveLength(24);
        expect(s.owner.history).toHaveLength(24);
        for (const h of s.owner.history) expect(h.met).toBe(h.level >= h.effective);
      }
    }
  });

  it('stays JSON-serialisable and deterministic, and logs the talks in the season moves', () => {
    const a = play(8, 'history', savvy, { desk: frontOfficeDesk });
    const b = play(8, 'history', savvy, { desk: frontOfficeDesk });
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(a).toEqual(b);
    expect(SAVE_VERSION).toBe(6);
    expect(a.version).toBe(6);
    expect(a.history.some((h) => h.moves.some((m) => m.includes('talks:')))).toBe(true);
  });

  it('answers the mandate card from the inbox', () => {
    const s = newGame('history', 3);
    let st = choose(s, 'welcome', 'ok');
    const card = st.inbox.find((i) => i.id === 'mandate')!;
    expect(card.resolved).toBeUndefined();
    st = choose(st, 'mandate', 'accept');
    expect(currentMandate(st)!.agreed).toBe(true);
    expect(st.inbox.find((i) => i.id === 'mandate')!.resolved!.outcome).toContain('Agreed');
    expect(RAISE_CAST).toBe(65);
    expect(effectiveTarget(currentMandate(st)!, 0) as Target).toBe(0);
  });
});
