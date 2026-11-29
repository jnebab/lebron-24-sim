/**
 * Simulated front offices, for tests and the balance report: a memo policy (which
 * reply to pick) and, optionally, a desk policy (what to do on the Trade Desk
 * before each season and each deadline).
 */
import { FA_2010, FA_2014, FA_2018, HOMECOMING, actAt } from './data';
import { advance, choose, isLocked, newGame } from './engine';
import { EVENTS, wantedStar } from './events';
import { landingCast } from './league';
import { STAR_BY_ID, starTrend, starValue } from './stars';
import { ageOf } from './players';
import { applyTrade, depthDeal, evaluate, marketContext, type Ctx, expiringCostars, extend, extensionCost, market, rosterAfter, saleOffers, windowStatus, type Listing, type Trade } from './trades';
import { rosterFitsFor } from './scouting';
import type { Choice, GameState } from './types';

export type Policy = (s: GameState, itemId: string, choices: Choice[]) => number;
export type DeskPolicy = (s: GameState) => GameState;

/** What happened along the way, for the balance report. */
export interface Trace {
  hotseat: boolean;
  faTrust: number[];
  gone: boolean;
  pitches: number;
  pitchFails: number;
  trades: number;
}

export const newTrace = (): Trace => ({ hotseat: false, faTrust: [], gone: false, pitches: 0, pitchFails: 0, trades: 0 });

export function play(
  seed: number,
  mode: 'history' | 'lottery',
  policy: Policy,
  opts: { desk?: DeskPolicy; trace?: Trace; onSeason?: (s: GameState) => void; onStep?: (s: GameState) => void } = {},
): GameState {
  const { desk, trace, onSeason, onStep } = opts;
  let s = newGame(mode, seed);
  let guard = 0;
  let deskDone = '';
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
      if (next === s) throw new Error(`choice ${open.id}/${pick.id} was refused`);
      if (trace && pick.id.startsWith('pitch_') && next.teamId !== s.teamId) trace.pitchFails++;
      s = next;
      continue;
    }
    const key = `${s.idx}:${s.phase}`;
    if (desk && deskDone !== key && (s.phase === 'offseason' || s.phase === 'midseason')) {
      deskDone = key;
      const win = key.replace('offseason', 'summer').replace('midseason', 'deadline');
      const done = (x: GameState) => (x.trades?.key === win ? x.trades.done : 0);
      const before = done(s);
      s = desk(s);
      if (trace) trace.trades += done(s) - before;
      onStep?.(s);
      continue;
    }
    const wasMid = s.phase === 'midseason';
    s = advance(s);
    if (wasMid) onSeason?.(s);
    onStep?.(s);
  }
  return s;
}

export const first: Policy = () => 0;
export const scatter: Policy = (s, _id, choices) => Math.abs(s.seed) % choices.length;

/** Projected cast behind a free-agency choice id like `go_MIA`. */
function faCast(s: GameState, choiceId: string): number {
  const teamId = choiceId.slice(3);
  const pool = s.idx === 7 ? FA_2010 : s.idx === 11 ? FA_2014 : FA_2018;
  const known = teamId === s.originTeamId ? { teamId, ...HOMECOMING } : pool.find((l) => l.teamId === teamId);
  return landingCast(s, known ?? { teamId, depth: 34, assets: 30, pitch: '' });
}

/** The best star the desk can buy outright with picks & cap (sensible: value and fit, no swaps). */
function affordable(s: GameState, reserve: number): Listing[] {
  return market(s).filter((l) => l.status !== 'untouchable' && l.price <= s.assets - reserve);
}

/** Picks what a reasonable front office would: protect the relationship, build the cast, mind his body. */
export const sensible: Policy = (s, id, choices) => {
  const find = (pred: (c: Choice) => boolean) => choices.findIndex(pred);
  const act = actAt(s.idx).n;
  const by = (want: string) => find((c) => c.id === want);
  if (id === 'roster' || id === 'a2_star') {
    const wantsStar = s.costars.length < 3 && (act > 1 || s.cast < 50);
    if (id === 'a2_star' && by('pursue') >= 0 && wantsStar && affordable(s, 0).some((l) => l.id === wantedStar(s))) return by('pursue');
    if (id === 'roster' && wantsStar && affordable(s, 0).some((l) => l.adjusted >= 10)) return by('desk');
    if (s.cast < 62 && by('vets') >= 0) return by('vets');
    if (by('counter') >= 0 && s.cast < 62) return by('counter');
    return Math.max(0, by(act === 1 ? 'draft' : 'hold'), by('plan'));
  }
  if (id === 'workload') return by(act === 4 || s.wear >= 55 ? 'managed' : 'standard');
  if (id.startsWith('fa')) {
    const stay = by('stay');
    const moves = choices.map((c, i) => [c, i] as const).filter(([c]) => c.id.startsWith('go_'));
    const bestMove = moves.sort((a, b) => faCast(s, b[0].id) - faCast(s, a[0].id))[0];
    const bestCast = bestMove ? faCast(s, bestMove[0].id) : 0;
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

function tryTrade(s: GameState, t: Trade): GameState {
  const res = applyTrade(s, t);
  return res.ok ? res.state : s;
}

function extendWorthKeeping(s: GameState, minValue: number, reserve: number): GameState {
  for (const id of expiringCostars(s)) {
    if (starValue(STAR_BY_ID[id], s.idx + 1) >= minValue && extensionCost(s, id) <= s.assets - reserve) {
      const r = extend(s, id);
      if (r.ok) s = r.state;
    }
  }
  return s;
}

/**
 * Sensible desk use: extend co-stars worth keeping, and in the summer buy the best
 * good-fit star it can afford outright when there is room and a reason to.
 */
export const sensibleDesk: DeskPolicy = (s) => {
  if (!windowStatus(s).open) return s;
  s = extendWorthKeeping(s, 8, 5);
  if (s.costars.length >= 3) return s;
  const act = actAt(s.idx).n;
  if (!(act > 1 || s.cast < 50)) return s;
  const options = affordable(s, 0).filter((l) => l.adjusted >= 10);
  const want = options.find((l) => l.id === s.want);
  const outlook = (l: Listing) => l.adjusted + starValue(STAR_BY_ID[l.id], s.idx + 1) * l.fit * 0.5;
  const pick = want ?? options.sort((a, b) => outlook(b) - outlook(a))[0];
  if (!pick) return s;
  return tryTrade(s, { teamId: pick.teamId, get: [pick.id], give: [], assets: pick.price, depth: 0 });
};

/**
 * Unskilled desk use, for the random-ish policies: when the roster memo was answered
 * "go after a star" (and now and then at the deadline), buy one affordable star at the
 * asking price without weighing fit or age. `firstDesk` takes the top of the market
 * list as it is sorted on screen; `randomDesk` takes any of them.
 */
export const randomDesk: DeskPolicy = (s) => unskilledDesk(s, (st, n) => Math.abs(st.seed) % n);
export const firstDesk: DeskPolicy = (s) => unskilledDesk(s, () => 0);

function unskilledDesk(s: GameState, pickIndex: (s: GameState, n: number) => number): GameState {
  if (!windowStatus(s).open || s.costars.length >= 3) return s;
  const options = affordable(s, 0).filter((l) => l.value >= 10);
  const want = options.find((l) => l.id === s.want);
  // Summer: only when the roster memo said "go after a star". Deadline: now and then, on a whim.
  const keen = s.phase === 'offseason' ? s.inbox.find((i) => i.id === 'roster')?.resolved?.choiceId === 'desk' : Math.abs(s.seed) % 3 === 0;
  if (!want && !keen) return s;
  if (!options.length) return s;
  const pick = want ?? options[pickIndex(s, options.length)];
  return tryTrade(s, { teamId: pick.teamId, get: [pick.id], give: [], assets: pick.price, depth: 0 });
}

/** Trade-savvy memo replies: sensible, but it always goes to the desk and chases his named star when it can. */
export const savvy: Policy = (s, id, choices) => {
  const by = (want: string) => choices.findIndex((c) => c.id === want);
  if (id === 'roster' && by('desk') >= 0 && (s.costars.length < 3 || s.assets >= 25)) return by('desk');
  if (id === 'a2_star' && by('pursue') >= 0) return by('pursue');
  return sensible(s, id, choices);
};

/** The cheapest package of picks & cap (then depth, keeping `depthFloor`) that gets a deal accepted. */
function cheapest(s: GameState, base: Trade, depthFloor: number, ctx: Ctx, reserve = 0): Trade | null {
  const budget = Math.max(0, s.assets - reserve);
  const ev = evaluate(s, base, ctx);
  if (!ev.valid) return null;
  if (ev.accepted) return base;
  const gap = ev.ask - ev.offered;
  let assets = Math.ceil(gap / ev.perAsset);
  let depth = 0;
  if (assets > budget) {
    assets = budget;
    depth = Math.ceil((gap - assets * ev.perAsset) / ev.perDepth);
    if (depth > s.depth - depthFloor) return null;
  }
  for (let bump = 0; bump < 3; bump++) {
    const t = { ...base, assets: Math.min(budget, assets + bump), depth };
    if (evaluate(s, t, ctx).accepted) return t;
  }
  return null;
}

/** Cast a roster would have, as the desk computes it (value times fit). */
function rosterCast(s: GameState, ids: string[], depth: number, idx = s.idx): number {
  return depth + ids.reduce((a, id) => a + starValue(STAR_BY_ID[id], idx) * rosterFitsFor(id, ids, idx).mult, 0);
}

/**
 * Trade-savvy desk use: optimise fit and price. Extends keepers early (cheaper than
 * July), sells fading veterans before they lose their value, buys the best cast gain
 * per point spent (including swaps when the roster is full), and shops at the deadline.
 */
export const savvyDesk: DeskPolicy = (s) => {
  if (!windowStatus(s).open) return s;
  s = extendWorthKeeping(s, 7, 0);
  const summer = s.phase === 'offseason';
  const act = actAt(s.idx).n;
  // Sell a fading veteran for the best return while someone still pays for him.
  if (summer) {
    for (const c of [...s.costars]) {
      const st = STAR_BY_ID[c.id];
      const v = starValue(st, s.idx);
      const fading = starTrend(st, s.idx) === 'Fading' && ageOf(st, s.idx) >= 31 && starValue(st, s.idx + 1) < v;
      if (!fading || v > 10) continue;
      const offers = saleOffers(s, c.id);
      const score = (t: Trade) => {
        const after = rosterAfter(s, t);
        return rosterCast(s, after.costars, after.depth) - s.cast + Math.max(0, -t.assets) * 0.35;
      };
      const best = offers.sort((a, b) => score(b.trade) - score(a.trade))[0];
      if (best && score(best.trade) > -2) s = tryTrade(s, best.trade);
      if (!windowStatus(s).open) return s;
    }
  }
  if (!(act > 1 || s.cast < 55)) return s;
  // Buy: best cast gain per point of price, with or without a co-star going back.
  const now = rosterCast(s, s.costars.map((c) => c.id), s.depth);
  const next = rosterCast(s, s.costars.map((c) => c.id), s.depth, s.idx + 1);
  const mine = s.costars.map((c) => c.id);
  const acquired = windowStatus(s).acquired;
  let best: { t: Trade; gain: number; cost: number } | null = null;
  const ctx = marketContext(s);
  for (const l of market(s).filter((x) => x.status !== 'untouchable' && x.adjusted >= 8).slice(0, 12)) {
    const gives: string[][] = s.costars.length < 3 ? [[]] : [];
    for (const id of mine) if (!acquired.includes(id)) gives.push([id]);
    for (const give of gives) {
      if (give.length === 0 && s.costars.length >= 3) continue;
      const t = cheapest(s, { teamId: l.teamId, get: [l.id], give, assets: 0, depth: 0 }, 32, ctx, 6);
      if (!t) continue;
      const after = rosterAfter(s, t);
      const gain = rosterCast(s, after.costars, after.depth) - now + (rosterCast(s, after.costars, after.depth, s.idx + 1) - next) * 0.5;
      const cost = t.assets + t.depth * 1.5;
      if (gain < 5) continue;
      if (!best || gain - cost * 0.3 > best.gain - best.cost * 0.3) best = { t, gain, cost };
    }
  }
  if (best) s = tryTrade(s, best.t);
  // Spare picks become role players.
  if (windowStatus(s).open && s.assets >= 55 && s.depth < 45) {
    const r = depthDeal(s, 6);
    if (r.ok) s = r.state;
  }
  return s;
};
