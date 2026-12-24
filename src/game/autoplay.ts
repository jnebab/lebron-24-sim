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
import { availableAt, bestAvailable, draftPlayer, draftStatus, pickValue, prospectView, reportCost, scout, sellPick, tradeUp, tradeUpEval, valueScore } from './draft';
import { OFFER_TIERS, SIGN_COST, capSheet, decideOwn, faStatus, freeAgents, ownFreeAgents, rolePlayers, signRolePlayer, signingChance, submitBid, type FreeAgent, type Offer, type Pitch } from './freeagency';
import { hash } from './players';
import type { Calls, Choice, Coach, GameState, Rotation } from './types';
import { candidates, changeCost, coachEffects, hireCoach, staffStatus } from './coach';
import { floorCast, moodOf, profileScores } from './rotation';
import { describeStar } from './players';
import { mandatePick, workOffers } from './autoOffice';
import { NEUTRAL, bestShot, callOptions, lastShot, legsAfter, losses, nextGame, playGame, winChance, wins } from './playoffs';

export type Policy = (s: GameState, itemId: string, choices: Choice[]) => number;
export type DeskPolicy = (s: GameState) => GameState;
/** One step of the playoffs by hand (a game, a last shot, moving on). Without one the playoffs are skipped to the end. */
export type PlayoffPolicy = (s: GameState) => GameState;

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
  opts: { desk?: DeskPolicy; playoffs?: PlayoffPolicy; trace?: Trace; onSeason?: (s: GameState) => void; onStep?: (s: GameState) => void } = {},
): GameState {
  const { desk, playoffs, trace, onSeason, onStep } = opts;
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
    if (s.phase === 'playoffs' && playoffs && s.post!.stage !== 'over') {
      const next = playoffs(s);
      if (next === s) throw new Error(`the playoffs stopped at ${s.post!.stage}`);
      s = next;
      onStep?.(s);
      continue;
    }
    const playing = s.phase === 'midseason' || s.phase === 'playoffs';
    s = advance(s);
    if (playing && s.phase === 'recap') onSeason?.(s);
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
  if (id === 'mandate') return mandatePick(s, choices);
  const find = (pred: (c: Choice) => boolean) => choices.findIndex(pred);
  const act = actAt(s.idx).n;
  const by = (want: string) => find((c) => c.id === want);
  if (id === 'roster' || id === 'a2_star') {
    const wantsStar = s.costars.length < 3 && (act > 1 || s.cast < 50);
    if (id === 'a2_star' && by('pursue') >= 0 && wantsStar && affordable(s, 0).some((l) => l.id === wantedStar(s))) return by('pursue');
    if (id === 'roster' && by('desk') >= 0 && wantsStar && affordable(s, 0).some((l) => l.adjusted >= 10)) return by('desk');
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
  s = sensibleStaff(s);
  if (!windowStatus(s).open) return s;
  s = workOffers(s, 'sensible');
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
export const randomDesk: DeskPolicy = (s) => unskilledDesk(workOffers(randomStaff(s), 'scatter'), (st, n) => Math.abs(st.seed) % n);
export const firstDesk: DeskPolicy = (s) => unskilledDesk(workOffers(s, 'first'), () => 0);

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
  s = sensibleStaff(s, true);
  if (!windowStatus(s).open) return s;
  s = workOffers(s, 'savvy');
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
      if (gain < 4) continue;
      if (!best || gain - cost * 0.2 > best.gain - best.cost * 0.2) best = { t, gain, cost };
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

// ---------------------------------------------------------------------------
// The draft room and the free-agency board
// ---------------------------------------------------------------------------

/** What a front office does in the draft room and on the free-agency board each summer. */
export type OfficePolicy = (s: GameState) => GameState;

/** A desk policy that also works the summer's draft room and free-agency board (before any trades). */
export function withOffice(desk: DeskPolicy | undefined, office: OfficePolicy): DeskPolicy {
  return (s) => {
    if (s.phase === 'offseason') s = office(s);
    return desk ? desk(s) : s;
  };
}

const ok = <T extends { ok: boolean; state: GameState }>(s: GameState, r: T) => (r.ok ? r.state : s);

/** Keep own free agents worth `min` next season (co-stars) or `minProspect` now (drafted players). */
function decideOwnAll(s: GameState, min: number, minProspect: number, reserve = 0): GameState {
  for (const o of ownFreeAgents(s)) {
    const keep = o.kind === 'costar' ? o.nextValue >= min : o.value >= minProspect;
    s = ok(s, decideOwn(s, o.id, keep && o.cost <= s.assets - reserve));
  }
  return s;
}

/** Bid on a free agent at his ask (or the best tier you can offer), the years he wants. */
function bid(s: GameState, fa: FreeAgent, minChance: number, best = false): GameState {
  const sheet = capSheet(s);
  const tiers = OFFER_TIERS.filter((t) => sheet.can[t].ok);
  const young = fa.age <= 26;
  const options: Offer[] = [];
  for (const tier of best ? tiers : tiers.filter((t) => t === fa.ask).concat(tiers.filter((t) => t !== fa.ask)).slice(0, 1)) {
    for (const pitch of (best ? ['costar', 'starter', 'sixth'] : [young ? 'costar' : 'starter']) as Pitch[]) options.push({ id: fa.id, tier, years: Math.min(fa.years, fa.maxYears), pitch });
  }
  let pick: { o: Offer; c: number } | null = null;
  for (const o of options) {
    const c = signingChance(s, o);
    if (c.problems.length) continue;
    const score = c.chance - c.cost * 0.01;
    if (!pick || score > pick.c) pick = { o, c: score };
  }
  if (!pick || pick.c + 0 < minChance) return s;
  return ok(s, submitBid(s, pick.o));
}

/** Unskilled: re-sign everyone it can, draft the top of the board as listed, and bid on the first free agent listed. */
export const firstOffice: OfficePolicy = (s) => {
  s = decideOwnAll(s, 0, 0);
  if (draftStatus(s).open && s.draft?.slot) {
    const top = availableAt(s, s.draft.slot)[0];
    if (top) s = ok(s, draftPlayer(s, top.id));
  }
  const fa = freeAgents(s).find((x) => !x.bid);
  if (fa && faStatus(s).open && s.costars.length < 3) s = bid(s, fa, 0);
  return s;
};

/** Random-ish: keeps or lets go on a whim, drafts anyone available, bids on anyone. */
export const scatterOffice: OfficePolicy = (s) => {
  const r = (k: string) => hash('scatter-office', s.career, s.idx, k);
  for (const o of ownFreeAgents(s)) s = ok(s, decideOwn(s, o.id, r(o.id) < 0.7 && o.cost <= s.assets));
  if (draftStatus(s).open && s.draft?.slot) {
    const pool = availableAt(s, s.draft.slot);
    if (pool.length) s = ok(s, draftPlayer(s, pool[Math.floor(r('pick') * Math.min(8, pool.length))].id));
  }
  const pool = freeAgents(s).filter((x) => !x.bid);
  if (pool.length && faStatus(s).open && s.costars.length < 3 && r('bid') < 0.6) s = bid(s, pool[Math.floor(r('who') * pool.length)], 0);
  return s;
};

/** Scout the best few prospects the free reports cover (and `paid` more), by projected value. */
function scoutTop(s: GameState, n: number, paid = 0): GameState {
  if (!draftStatus(s).open || !s.draft?.slot) return s;
  const pool = availableAt(s, s.draft.slot)
    .map((e) => ({ e, v: valueScore(s, e) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, n);
  for (const { e } of pool) {
    if (reportCost(s) > 0 && paid-- <= 0) break;
    s = ok(s, scout(s, e.id));
  }
  return s;
}

/** Sensible: re-sign good co-stars, draft the best available by likely value, bid on the best fit it can afford. */
export const sensibleOffice: OfficePolicy = (s) => {
  s = decideOwnAll(s, 7, 4, 4);
  s = scoutTop(s, 3);
  if (draftStatus(s).open && s.draft?.slot) {
    const best = bestAvailable(s);
    if (best) s = ok(s, draftPlayer(s, best.id));
  }
  if (faStatus(s).open && s.costars.length < 3) {
    const sheet = capSheet(s);
    const mine = s.costars.map((c) => c.id);
    const fa = freeAgents(s)
      .filter((x) => !x.bid && sheet.can[x.ask].ok && SIGN_COST[x.ask] <= s.assets - 5)
      .sort((a, b) => b.value * rosterFitsFor(b.id, [...mine, b.id], s.idx).mult - a.value * rosterFitsFor(a.id, [...mine, a.id], s.idx).mult)[0];
    if (fa) s = bid(s, fa, 0.3);
  }
  return s;
};

/** Trade-savvy: sensible, plus a second bid and a mid-level role player when the bench is thin. */
export const savvyOffice: OfficePolicy = (s) => {
  s = sensibleOffice(s);
  if (faStatus(s).open && s.costars.length < 3 && faStatus(s).bidsLeft >= 2) {
    const fa = freeAgents(s).filter((x) => !x.bid && x.value >= 10)[0];
    if (fa) s = bid(s, fa, 0.35, true);
  }
  if (faStatus(s).open && s.depth < 42 && s.assets >= 22) {
    const rp = rolePlayers(s).filter((p) => p.kind === 'mle' && !p.signed).sort((a, b) => b.value / b.ask - a.value / a.ask)[0];
    if (rp) s = ok(s, signRolePlayer(s, rp.id));
  }
  return s;
};

/**
 * The whole front office, used well: scouts deeper, trades the pick for veterans in a
 * title window when the best prospect would not help for years, trades up for a
 * prospect the scouts love, re-signs by value, chases free agents with the offer most
 * likely to land, and fills the bench with exceptions.
 */
export const frontOffice: OfficePolicy = (s) => {
  const act = actAt(s.idx).n;
  s = decideOwnAll(s, 7, 4, 3);
  if (draftStatus(s).open && s.draft?.slot) {
    s = scoutTop(s, 4, s.assets >= 30 ? 1 : 0);
    const winNow = act === 2 || act === 3;
    const first = bestAvailable(s);
    const view = first ? prospectView(s, first) : null;
    // In a title window, a pick that would not help for years becomes a veteran now.
    if (view && winNow && view.years[0].likely < 3 && view.peak.likely < 12 && s.depth < 55 && pickValue(s.draft!.slot!) >= 3) s = ok(s, sellPick(s, 'depth'));
    else if (first && s.draft?.slot && s.draft.slot > 2) {
      // Trade up for a clearly better prospect (ready to help, in a title window), when it is cheap.
      const myScore = valueScore(s, first);
      for (const target of [s.draft.slot - 6, s.draft.slot - 3].filter((t) => t >= 1)) {
        const there = availableAt(s, target)
          .map((e) => ({ e, v: valueScore(s, e) }))
          .sort((a, b) => b.v - a.v)[0];
        if (!there || there.v < myScore * 1.5 || there.v - myScore < 6) continue;
        if (winNow && prospectView(s, there.e).years[0].likely < 4) continue;
        let paid = -1;
        for (let a = 0; a <= Math.floor(s.assets * 0.3); a++) {
          if (tradeUpEval(s, target, a, false).accepted) {
            paid = a;
            break;
          }
        }
        if (paid >= 0) {
          s = ok(s, tradeUp(s, target, paid, false));
          break;
        }
      }
    }
    const best = draftStatus(s).open && s.draft?.slot ? bestAvailable(s) : undefined;
    if (best) s = ok(s, draftPlayer(s, best.id));
  }
  if (faStatus(s).open) {
    const mine = s.costars.map((c) => c.id);
    const pool = freeAgents(s)
      .filter((x) => !x.bid && x.value >= 8)
      .sort((a, b) => b.value * rosterFitsFor(b.id, [...mine, b.id], s.idx).mult - a.value * rosterFitsFor(a.id, [...mine, a.id], s.idx).mult);
    for (const fa of pool.slice(0, 3)) {
      if (s.costars.length >= 3 || !faStatus(s).open || faStatus(s).bidsLeft <= 0) break;
      s = bid(s, fa, 0.25, true);
    }
    if (s.depth < 38 && s.assets >= 18) {
      const rp = rolePlayers(s).filter((p) => p.kind === 'mle' && !p.signed).sort((a, b) => b.value / b.ask - a.value / a.ask)[0];
      if (rp) s = ok(s, signRolePlayer(s, rp.id));
    }
  }
  return s;
};

/** Trade-savvy desk plus the whole front office. */
export const frontOfficeDesk: DeskPolicy = withOffice(savvyDesk, frontOffice);

// ---------------------------------------------------------------------------
// The head coach and the rotation
// ---------------------------------------------------------------------------

/** Switch for the balance report: with staff work off, every policy keeps the coach and the auto rotation it is given. */
export const STAFF = { enabled: true };

/** A coach's worth to this roster, in wins (82-game scale): his system's floor cast, his ratings, his playoff edge. */
export function coachWorth(s: GameState, c: Coach): number {
  const cast = floorCast(s, s.costars.map((x) => x.id), s.depth, c, s.rotation);
  const fx = coachEffects(c);
  return cast * 0.42 + fx.wins + fx.playoff * 1.5;
}

/**
 * A sensible rotation: start from auto; a second ball-dominant creator becomes the
 * sixth man when it helps and he will not be unhappy; the best creator runs the
 * second unit; the closing group leans to what the roster does best.
 */
export function sensibleRotation(s: GameState): Rotation {
  const ids = s.costars.map((c) => c.id);
  const rot: Rotation = { auto: false, roles: Object.fromEntries(ids.map((id) => [id, 'starter' as const])), closing: 'balanced', usage: 'shared', bench: '' };
  const dom = ids.filter((id) => describeStar(id).profile.ballNeed >= 7).sort((a, b) => starValue(STAR_BY_ID[a], s.idx) - starValue(STAR_BY_ID[b], s.idx));
  if (dom.length >= 2) {
    const alt: Rotation = { ...rot, roles: { ...rot.roles, [dom[0]]: 'sixth' } };
    if (floorCast(s, ids, s.depth, s.coach, alt) > floorCast(s, ids, s.depth, s.coach, rot) && moodOf(s, dom[0], alt).mood === 'content') rot.roles = alt.roles;
  }
  const creator = ids.filter((id) => describeStar(id).profile.creation >= 7).sort((a, b) => describeStar(b).profile.creation - describeStar(a).profile.creation)[0];
  if (creator) rot.bench = creator;
  const { off, def } = profileScores(s, ids, rot);
  if (Math.abs(off - def) * 0.25 - 0.25 > 0.05) rot.closing = off > def ? 'offence' : 'defence';
  return rot;
}

/**
 * Sensible staff work: in the summer, replace the coach when a candidate is clearly
 * worth more to this roster than he costs (an obvious system mismatch, or a much
 * better coach the budget allows); every window, a sensible rotation. `savvy` reads
 * the market a little more keenly.
 */
export function sensibleStaff(s: GameState, savvy = false): GameState {
  if (!STAFF.enabled) return s;
  if (s.phase !== 'offseason' && s.phase !== 'midseason') return s;
  if (s.phase === 'offseason' && staffStatus(s).open) {
    const now = coachWorth(s, s.coach);
    const reserve = savvy ? 4 : 6;
    let best: { id: string; gain: number } | null = null;
    for (const c of candidates(s)) {
      const cost = changeCost(s, c);
      if (cost.assets > s.assets - reserve) continue;
      const gain = coachWorth(s, c) - now - cost.assets * 0.22 + cost.patience * (s.patience < 35 ? 0.25 : 0.08) + cost.trust * 0.25;
      if (gain > (savvy ? 1 : 1.2) && (!best || gain > best.gain)) best = { id: c.id, gain };
    }
    if (best) {
      const r = hireCoach(s, best.id);
      if (r.ok) s = r.state;
    }
  }
  const rot = sensibleRotation(s);
  if (JSON.stringify(rot) === JSON.stringify(s.rotation)) return s;
  s = structuredClone(s);
  s.rotation = rot;
  return s;
}

/** Random-ish staff work, for the scatter policy: now and then a new coach from the pool, now and then a random usage split. */
export function randomStaff(s: GameState): GameState {
  if (!STAFF.enabled) return s;
  if (s.phase !== 'offseason') return s;
  const r = (k: string) => hash('scatter-staff', s.career, s.idx, k);
  if (staffStatus(s).open && r('hire') < 0.25) {
    const pool = candidates(s).filter((c) => changeCost(s, c).assets <= s.assets);
    if (pool.length) {
      const res = hireCoach(s, pool[Math.floor(r('who') * pool.length)].id);
      if (res.ok) s = res.state;
    }
  }
  if (r('rot') < 0.3) {
    s = structuredClone(s);
    const usages: Rotation['usage'][] = ['lebron', 'shared', 'costar'];
    s.rotation = { auto: false, roles: {}, closing: 'balanced', usage: usages[Math.floor(r('usage') * 3)], bench: '' };
  }
  return s;
}

// ---------------------------------------------------------------------------
// Coaching the playoffs
// ---------------------------------------------------------------------------

const stepWith = (calls: (s: GameState) => Calls, shot: (s: GameState) => string): PlayoffPolicy => (s) => {
  const stage = s.post!.stage;
  if (stage === 'shot') return lastShot(s, shot(s));
  if (stage === 'result' || stage === 'between') return nextGame(s);
  return playGame(s, calls(s));
};

/** Every set of calls open tonight. */
function everyCall(s: GameState): Calls[] {
  const [m, d, o] = callOptions(s).map((g) => g.options.map((x) => x.id));
  return m.flatMap((minutes) => d.flatMap((defence) => o.map((offence) => ({ minutes, defence, offence }) as Calls)));
}

const best = (s: GameState, worth: (c: Calls) => number): Calls => everyCall(s).reduce((a, c) => (worth(c) > worth(a) + 1e-9 ? c : a), { ...NEUTRAL });

/**
 * A sensible coach: reads the odds on screen, tonight's and the next game's. He keeps a good
 * call for the next night when he already has one tonight, and spends LeBron's legs when the
 * season is on the line.
 */
export const sensibleCoach: PlayoffPolicy = stepWith(
  (s) => {
    const sr = s.post!.series;
    const w = wins(sr);
    const l = losses(sr);
    // What a point of his legs is worth later, in points of win chance: nothing when there is no tomorrow, less when there may be none.
    const legs = l === 3 && w === 3 ? (sr.round === 3 ? 0 : 0.05) : l === 3 ? 0.13 : w === 3 ? 0.2 : 0.26;
    // What it is worth to still have a call for the next two games.
    const keep = l === 3 ? 0.3 : 1.2;
    return best(s, (c) => {
      const spent = (c.defence !== 'team' && !sr.seen[c.defence] ? 1 : 0) + (c.offence !== 'normal' && !sr.seen[c.offence] ? 1 : 0);
      return winChance(s, c) * 100 + legsAfter(s, c) * legs - spent * keep - (c.minutes === 'all' ? 1 : 0);
    });
  },
  (s) => bestShot(s.post!.shot!),
);

/** The best shown chance tonight, every night, whatever it costs tomorrow ("tap the green numbers"). */
export const greedyCoach: PlayoffPolicy = stepWith(
  (s) => best(s, (c) => winChance(s, c)),
  (s) => bestShot(s.post!.shot!),
);

/** Neutral calls every night, and the best option at the end: plays out like the simulator. */
export const neutralCoaching: PlayoffPolicy = stepWith(
  () => ({ ...NEUTRAL }),
  (s) => bestShot(s.post!.shot!),
);

/** A bad coach: everything he has, every night, the same calls every time, and the ball in his hands at the end. */
export const badCoach: PlayoffPolicy = stepWith(
  () => ({ minutes: 'all', defence: 'star', offence: 'lebron' }),
  (s) => (s.post!.shot!.kind === 'down' ? 'pull' : 'foul'),
);
