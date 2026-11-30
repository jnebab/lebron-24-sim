/**
 * The trade desk: the market (who is available and at what price), offers and the
 * other team's answer, selling a co-star, re-signing, role-player deals, and the
 * before/after preview of any deal.
 *
 * Everything is deterministic from state: a team's answer depends only on the
 * offer and the league as it stands, never on a dice roll at the moment of sending.
 * Previews work on copies and use a throwaway generator, so they never move the
 * save's rng. `applyTrade` returns a new state (the input is not modified).
 */
import { TEAMS, actAt, teamLabel } from './data';
import { EVENTS } from './events';
import { MAX_COSTARS, addCostar, contractOf, contractYearsLeft, names, onRoster, placeStar, rivalField, syncCast, whereIs, type Rival } from './league';
import { ageOf, describeStar, hash, newDeal, resignCost, salaryTier, type Tier } from './players';
import { currentRoster, outlook, projectSeason, scoutingCard, type OutlookYear, type Roster, type SeasonProjection } from './scouting';
import { floorRosterCast, floorRosterFits } from './rotation';
import { STARS, STAR_BY_ID, starValue } from './stars';
import { depthBuyCost, depthSellValue, picksAndCap } from './prices';
import { agreeInPlace, budgetOverrun, chargeOverrun, currentMandate, payrollOf, syncOwner, type Overrun } from './owner';
import { benchAdd, benchLabel, benchMarket, benchRemove, incomingPlayers, joinNames, pickForAmount, sumBench } from './bench';
import type { BenchPlayer, GameState, TalksState, TeamTalks, TradeOffer } from './types';

export { depthBuyCost, depthSellValue };

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Completed deals allowed per window (summer, deadline). */
export const MAX_TRADES = 2;
/** Smallest value of a star the market lists. */
export const MARKET_MIN = 6;

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

export type WindowName = 'summer' | 'deadline';

export function windowName(s: GameState): WindowName {
  return s.phase === 'midseason' ? 'deadline' : 'summer';
}

export function windowKey(s: GameState): string {
  return `${s.idx}:${windowName(s)}`;
}

export interface WindowStatus {
  name: WindowName;
  open: boolean;
  /** Why the desk is closed, when it is */
  reason?: string;
  done: number;
  left: number;
  /** Arrived in this window: cannot be traded again until the next one */
  acquired: string[];
}

export function windowStatus(s: GameState): WindowStatus {
  const name = windowName(s);
  const current = s.trades?.key === windowKey(s);
  const done = current ? s.trades.done : 0;
  const acquired = current ? s.trades.acquired : [];
  let reason: string | undefined;
  if (s.phase !== 'offseason' && s.phase !== 'midseason') reason = 'The trade desk opens in the summer and at the deadline.';
  else {
    const blocking = s.inbox.find((i) => !i.resolved && EVENTS[i.id]?.blocking);
    if (blocking) reason = `Answer "${EVENTS[blocking.id].subject(s)}" in the inbox first.`;
    else if (done >= MAX_TRADES) reason = `You have made ${MAX_TRADES} deals this ${name === 'summer' ? 'summer' : 'deadline'}. The next window opens ${name === 'summer' ? 'at the deadline' : 'next summer'}.`;
  }
  return { name, open: !reason, reason, done, left: Math.max(0, MAX_TRADES - done), acquired };
}

// ---------------------------------------------------------------------------
// Teams and the market
// ---------------------------------------------------------------------------

export type Mode = 'contending' | 'middle' | 'rebuilding';
export type Status = 'untouchable' | 'listening' | 'block';

export const STATUS_LABEL: Record<Status, string> = { untouchable: 'Untouchable', listening: 'Listening', block: 'On the block' };
export const MODE_LABEL: Record<Mode, string> = { contending: 'Contending', middle: 'In the middle', rebuilding: 'Going nowhere' };

/** The league this season, computed once per question. */
export interface Ctx {
  field: Rival[];
  rank: Record<string, number>;
  strength: Record<string, number>;
  beat: string[];
}

export function marketContext(s: GameState): Ctx {
  const field = rivalField(s);
  const rank: Record<string, number> = {};
  const strength: Record<string, number> = {};
  for (const conf of ['E', 'W']) {
    field
      .filter((r) => TEAMS[r.teamId].conf === conf)
      .sort((a, b) => b.strength - a.strength)
      .forEach((r, i) => {
        rank[r.teamId] = i + 1;
        strength[r.teamId] = r.strength;
      });
  }
  const last = s.history[s.history.length - 1];
  // Teams he knocked out last spring retool over the summer.
  const beat = s.phase === 'offseason' && last ? last.beat ?? [] : [];
  return { field, rank, strength, beat };
}

export function teamMode(s: GameState, teamId: string, ctx: Ctx = marketContext(s)): Mode {
  const rank = ctx.rank[teamId] ?? 15;
  if (rank <= 3) return 'contending';
  if (rank >= 8 || (ctx.strength[teamId] ?? 0) < 42) return 'rebuilding';
  return 'middle';
}

/** A star's trade value to a neutral team, in picks & cap points: now, next season, and his contract. */
export function tradeValue(s: GameState, id: string): number {
  const st = STAR_BY_ID[id];
  const v = starValue(st, s.idx);
  const next = starValue(st, s.idx + 1);
  const left = contractYearsLeft(s, id, s.idx);
  // A rookie deal ends in restricted free agency: his team can match, so he is not a flight risk.
  const walk = left === 1 && !contractOf(s, id, s.idx).rookie;
  const contract = walk ? 0.85 : left >= 3 && v >= 12 ? 1.05 : 1;
  return Math.round((v * 1.0 + next * 0.45 + 3.5) * contract);
}

export interface StatusInfo {
  status: Status;
  reason: string;
}

/** Whether his team will move him, and why. */
export function marketStatus(s: GameState, id: string, ctx: Ctx = marketContext(s)): StatusInfo {
  const st = STAR_BY_ID[id];
  const team = whereIs(s, st);
  if (!team || !TEAMS[team]) return { status: 'untouchable', reason: 'Not under contract with a team.' };
  const v = starValue(st, s.idx);
  const age = ageOf(st, s.idx);
  const expiring = contractYearsLeft(s, id, s.idx) === 1 && !contractOf(s, id, s.idx).rookie;
  const mode = teamMode(s, team, ctx);
  const teamStars = STARS.filter((x) => !onRoster(s, x.id) && whereIs(s, x) === team).sort((a, b) => starValue(b, s.idx) - starValue(a, s.idx));
  const cornerstone = teamStars[0]?.id === id;
  if (s.idx <= 4 && v > 15) return { status: 'untouchable', reason: 'An established star will not waive his no-trade clause to join a teenager on a rookie deal.' };
  if (cornerstone && age <= 27 && v >= 10) {
    if (!expiring) return { status: 'untouchable', reason: 'Franchise cornerstone in his prime: they are building around him.' };
    return { status: 'listening', reason: 'Final year of his deal, but he is their cornerstone: they expect to re-sign him and will only listen at full price.' };
  }
  if (ctx.beat.includes(team) && (age >= 25 || expiring)) return { status: 'block', reason: `${teamLabel(team, s.idx)} just lost to you and are retooling.` };
  if (windowName(s) === 'deadline' && mode === 'contending' && teamStars.slice(0, 2).some((x) => x.id === id)) return { status: 'untouchable', reason: 'Contenders do not sell their best players at the deadline.' };
  if (mode === 'rebuilding' && (age >= 29 || expiring)) return { status: 'block', reason: `${teamLabel(team, s.idx)} are going nowhere and he is ${expiring ? 'in the last year of his deal' : `${age}`}.` };
  if (expiring && mode !== 'contending') return { status: 'block', reason: 'Final year of his deal: they would rather get something than lose him for nothing.' };
  if (age >= 32 && mode !== 'contending') return { status: 'block', reason: `At ${age} they are ready to move on.` };
  if (mode === 'contending') return { status: 'listening', reason: `${teamLabel(team, s.idx)} are contending: it would take real help now.` };
  return { status: 'listening', reason: 'They will listen, at a fair price.' };
}

const STATUS_MULT: Record<Status, number> = { untouchable: 1, listening: 1, block: 0.9 };

/** What his team asks for him, in picks & cap points (from value, age, contract and status). */
export function askingPrice(s: GameState, id: string, ctx: Ctx = marketContext(s)): number {
  const { status } = marketStatus(s, id, ctx);
  const deadline = windowName(s) === 'deadline' ? 1.05 : 1;
  return Math.round(tradeValue(s, id) * STATUS_MULT[status] * deadline);
}

export interface Listing {
  id: string;
  teamId: string;
  status: Status;
  reason: string;
  price: number;
  value: number;
  /** Fit multiplier beside LeBron and the current co-stars */
  fit: number;
  /** Value times fit */
  adjusted: number;
  age: number;
  pos: string;
  yearsLeft: number;
  tier: Tier;
  mode: Mode;
}

/** Every star not on his team, with his availability, price and fit this window. */
export function market(s: GameState): Listing[] {
  const ctx = marketContext(s);
  const mine = s.costars.map((c) => c.id);
  const out: Listing[] = [];
  for (const st of STARS) {
    if (onRoster(s, st.id)) continue;
    const team = whereIs(s, st);
    const v = starValue(st, s.idx);
    if (!team || !TEAMS[team] || team === s.teamId || v < MARKET_MIN) continue;
    const info = marketStatus(s, st.id, ctx);
    // Fit on the floor: the coach's system and the rotation (neutral = the plain fit).
    const fit = floorRosterFits(s, [...mine, st.id])[st.id];
    const deal = contractOf(s, st.id, s.idx);
    out.push({
      id: st.id,
      teamId: team,
      status: info.status,
      reason: info.reason,
      price: askingPrice(s, st.id, ctx),
      value: v,
      fit: fit.mult,
      adjusted: Math.round(v * fit.mult * 10) / 10,
      age: ageOf(st, s.idx),
      pos: st.pos,
      yearsLeft: contractYearsLeft(s, st.id, s.idx),
      tier: deal.tier,
      mode: teamMode(s, team, ctx),
    });
  }
  return out.sort((a, b) => b.adjusted - a.adjusted);
}

// ---------------------------------------------------------------------------
// Offers
// ---------------------------------------------------------------------------

/**
 * A deal with one other team. Positive `assets`/`depth` are what you send; negative
 * means you receive them (only their offers for your players do that).
 */
export interface Trade {
  teamId: string;
  /** Their stars you receive */
  get: string[];
  /** Your co-stars you send */
  give: string[];
  assets: number;
  depth: number;
  /** Their overpaid contracts you absorb (salary dumps): they count against what they ask */
  takeBack?: string[];
  /**
   * Your bench players you send (ids), when you picked them: their values add up to `depth`, which is
   * all the other team's answer reads. Without it, the players whose values come closest to `depth` go.
   */
  bench?: string[];
}

/** The bench players a deal sends (none when it sends no depth). */
export function benchSent(s: GameState, t: Pick<Trade, 'depth' | 'bench'>): BenchPlayer[] {
  if (t.depth <= 0) return [];
  const b = s.bench ?? [];
  if (t.bench?.length) {
    const picked = b.filter((p) => t.bench!.includes(p.id));
    if (picked.length === t.bench.length && sumBench(picked) === t.depth) return picked;
  }
  return pickForAmount(b, t.depth, s.idx);
}

/** Role players coming back are worth this much depth per point of value they replace. */
export const DEPTH_BACK = 0.6;
/** A player sent in a deal counts for this share of his value to them (they take on the risk). */
export const PLAYER_BACK = 0.7;
/** A team buying one of your stars pays this share of what he is worth to them. */
export const SALE_SHARE = 0.65;

export const PREFS: Record<Mode, { assets: number; depth: number }> = {
  contending: { assets: 0.9, depth: 1.1 },
  middle: { assets: 1, depth: 0.9 },
  rebuilding: { assets: 1.1, depth: 0.7 },
};

/** What one of your co-stars is worth to a given team, and why it is more or less than neutral. */
export function valueTo(s: GameState, id: string, teamId: string, ctx: Ctx = marketContext(s), needsRelief = false): { value: number; notes: string[] } {
  const st = STAR_BY_ID[id];
  const age = ageOf(st, s.idx);
  const v = starValue(st, s.idx);
  const mode = teamMode(s, teamId, ctx);
  let mult = 1;
  const notes: string[] = [];
  if (mode === 'rebuilding') {
    if (age <= 25) {
      mult *= 1.15;
      notes.push(`They are rebuilding and ${st.name} is ${age}: a young player is what they want back.`);
    } else if (age >= 30) {
      mult *= 0.6;
      notes.push(`They want a young player back, not a ${age}-year-old.`);
    } else mult *= 0.9;
  } else if (mode === 'contending') {
    if (v >= 12) mult *= 1.1;
    if (age >= 33) mult *= 0.85;
  }
  const deal = contractOf(s, id, s.idx);
  if (needsRelief && deal.tier === 'max' && contractYearsLeft(s, id, s.idx) >= 2) {
    mult *= 0.8;
    notes.push(`They need cap relief: ${st.name}'s max deal counts against the offer.`);
  }
  return { value: Math.round(tradeValue(s, id) * mult), notes };
}

export interface Evaluation {
  valid: boolean;
  problems: string[];
  /** What they want, in picks & cap points */
  ask: number;
  /** What your package is worth to them */
  offered: number;
  /** offered / ask: 1 or more is a yes */
  interest: number;
  accepted: boolean;
  reasons: string[];
  /** What would close the gap, when there is one */
  close?: string;
  /**
   * What closing the gap takes, as they let on: picks & cap (or depth) between `lo`
   * and `hi`. The range always contains the exact minimum; it is wide before any
   * talks and narrows with each round and a warm talks meter. Adding `hi` is always
   * a yes. `need` is the exact minimum (for simulations; the screen shows the range).
   */
  closeRange?: { kind: 'assets' | 'depth'; lo: number; hi: number; need: number };
  /** What one point of picks & cap, and of depth, is worth to them */
  perAsset: number;
  perDepth: number;
}

/** Check a deal against the rules (window, roster limit, what you own). */
export function tradeProblems(s: GameState, t: Trade, ctx: Ctx = marketContext(s)): string[] {
  const p: string[] = [];
  const win = windowStatus(s);
  if (!win.open) p.push(win.reason ?? 'The desk is closed.');
  if (t.get.length === 0 && t.give.length === 0 && t.teamId) p.push('Pick a player to get or to send.');
  for (const id of t.get) {
    if (whereIs(s, STAR_BY_ID[id]) !== t.teamId || onRoster(s, id)) p.push(`${STAR_BY_ID[id].name} does not play for ${teamLabel(t.teamId, s.idx)}.`);
    else if (marketStatus(s, id, ctx).status === 'untouchable') p.push(`${STAR_BY_ID[id].name} is untouchable.`);
  }
  for (const id of t.give) {
    if (!onRoster(s, id)) p.push(`${STAR_BY_ID[id].name} is not on your roster.`);
    else if (win.acquired.includes(id)) p.push(`${STAR_BY_ID[id].name} arrived in this window and cannot be traded again until the next one.`);
  }
  const takeBack = t.takeBack ?? [];
  if (takeBack.length && t.get.length === 0) p.push('A contract comes back only as part of a deal for one of their players.');
  for (const id of takeBack) {
    if (t.get.includes(id) || dumpCredit(s, id, t.teamId, ctx) <= 0) p.push(`${STAR_BY_ID[id].name} is not a contract ${teamLabel(t.teamId, s.idx)} want to move.`);
  }
  if (t.assets > s.assets) p.push(`You have ${picksAndCap(s.assets)}, not ${t.assets}.`);
  if (t.depth > s.depth) p.push(`You have ${s.depth} depth, not ${t.depth}.`);
  if (s.costars.length - t.give.length + t.get.length + takeBack.length > MAX_COSTARS) p.push(`The roster holds ${MAX_COSTARS} co-stars: send one back or pick fewer.`);
  if (t.teamId === s.teamId) p.push('That is your own team.');
  return p;
}

/**
 * The other team's answer. Monotonic by construction: every piece you add raises
 * `offered` and nothing you add raises `ask`, so adding value never turns a yes into a no.
 */
export function evaluate(s: GameState, t: Trade, ctx: Ctx = marketContext(s)): Evaluation {
  const problems = tradeProblems(s, t, ctx);
  const mode = teamMode(s, t.teamId, ctx);
  const pref = PREFS[mode];
  const statuses = t.get.map((id) => marketStatus(s, id, ctx));
  const needsRelief = statuses.some((x) => x.status === 'block') || mode === 'rebuilding';
  const reasons: string[] = [];
  if (mode === 'rebuilding') reasons.push(`${teamLabel(t.teamId, s.idx)} are going nowhere: picks and young players count for more, veterans and role players for less.`);
  else if (mode === 'contending') reasons.push(`${teamLabel(t.teamId, s.idx)} are trying to win now: players who help this season count for more, picks for less.`);
  else reasons.push(`${teamLabel(t.teamId, s.idx)} are in the middle: they price everything at about face value.`);
  const base = (a: number, d: number) => Math.max(0, a) * pref.assets + Math.max(0, d) * pref.depth;
  let offered = base(t.assets, t.depth);
  let players = 0;
  for (const id of t.give) {
    const x = valueTo(s, id, t.teamId, ctx, needsRelief);
    offered += x.value * PLAYER_BACK;
    players += x.value * PLAYER_BACK;
    reasons.push(...x.notes);
  }
  if (t.give.length === 0 && t.assets === 0 && t.depth > 0 && mode !== 'contending') reasons.push('Role players alone do little for them.');
  statuses.forEach((x, i) => reasons.push(`${STAR_BY_ID[t.get[i]].name}: ${x.reason}`));
  const askGet = t.get.reduce((a, id) => a + askingPrice(s, id, ctx), 0);
  // Salary dumps: taking an overpaid contract off their hands is worth a little to them (at most a quarter of the price).
  let relief = 0;
  for (const id of t.takeBack ?? []) {
    const c = dumpCredit(s, id, t.teamId, ctx);
    relief += c;
    if (c > 0) reasons.push(`Taking ${STAR_BY_ID[id].name}'s contract (${contractOf(s, id, s.idx).tier}, ${contractYearsLeft(s, id, s.idx)} years) off their books is worth ${c} to them.`);
  }
  relief = Math.min(relief, askGet * 0.25);
  const cold = isCold(s, t.teamId);
  if (cold) reasons.push(`They went cold on you: everything costs ${Math.round((COLD_MULT - 1) * 100)}% more for the rest of the window.`);
  const askFor = (a: number, d: number) => (askGet - relief + Math.max(0, -a) + Math.max(0, -d) / DEPTH_BACK) * (cold ? COLD_MULT : 1);
  const ask = askFor(t.assets, t.depth);
  offered = Math.round(offered);
  const interest = ask > 0 ? offered / ask : offered > 0 ? 2 : 0;
  const accepted = interest >= 1;
  let close: string | undefined;
  let closeRange: Evaluation['closeRange'];
  if (!accepted) {
    const gap = ask - offered;
    const freeAssets = s.assets - Math.max(0, t.assets);
    const freeDepth = s.depth - Math.max(0, t.depth);
    // The exact minimum, on the same arithmetic as the answer above.
    const yes = (a: number, d: number) => {
      const k = askFor(a, d);
      const o = Math.round(base(a, d) + players);
      return k > 0 ? o / k >= 1 : o > 0;
    };
    const minimum = (step: (n: number) => boolean, from: number) => {
      let n = Math.max(1, from);
      while (n > 1 && step(n - 1)) n--;
      for (let guard = 0; guard < 400 && !step(n); guard++) n++;
      return n;
    };
    const needAssets = minimum((n) => yes(t.assets + n, t.depth), Math.ceil(gap / pref.assets));
    const needDepth = minimum((n) => yes(t.assets, t.depth + n), Math.ceil(gap / pref.depth));
    const fuzz = (kind: 'assets' | 'depth', need: number) => {
      const r = priceRange(s, t, need);
      closeRange = { kind, need, ...r };
      return r.lo === r.hi ? `${r.hi}` : `about ${r.lo}–${r.hi}`;
    };
    if (needAssets <= freeAssets) close = `Add ${fuzz('assets', needAssets)} picks & cap to get it done.`;
    else if (needDepth <= freeDepth) close = `Add ${fuzz('depth', needDepth)} depth (role players) to get it done.`;
    else if (freeAssets + freeDepth > 0 && freeAssets * pref.assets + freeDepth * pref.depth >= gap) close = `Add your remaining picks & cap and some depth to get it done.`;
    else close = s.costars.length > t.give.length ? 'Only a co-star going the other way could close this gap.' : 'You do not have enough to close this gap.';
  }
  return { valid: problems.length === 0, problems, ask: Math.round(ask), offered, interest, accepted, reasons, close, closeRange, perAsset: pref.assets, perDepth: pref.depth };
}

/**
 * How precisely a team lets on what a deal takes: a range around the exact minimum
 * `need`, deterministic for the save and the round of talks. Before any talks it is
 * wide; each round, and a warm talks meter, narrows it; a cold team keeps it wide.
 * The range always contains `need`, and its top is always enough.
 */
export function priceRange(s: GameState, t: Trade, need: number): { lo: number; hi: number } {
  const tt = talksWith(s, t.teamId);
  const frac = ((tt.cold ? 0.7 : 0.45) / (1 + tt.rounds)) * (1.3 - (0.3 * tt.mood) / 100);
  const spread = Math.max(tt.cold ? 3 : tt.rounds ? 1 : 2, Math.ceil(need * frac));
  const u = hash('price', s.career, windowKey(s), t.teamId, [...t.get].sort().join(','), tt.rounds);
  const lo = Math.max(1, need - Math.round(u * spread));
  return { lo, hi: Math.max(need, lo + spread) };
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

export interface Reaction {
  trust: number;
  trustWhy: string[];
  patience: number;
  patienceWhy: string[];
  /** The deal against the owner's mandate budget (its patience is included above) */
  budget?: Overrun;
}

export const PAYROLL: Record<Tier, number> = { max: 3, 'near-max': 2, mid: 1, min: 0.5 };

function payroll(s: GameState, ids: string[]): number {
  return ids.reduce((a, id) => a + PAYROLL[contractOf(s, id, s.idx).tier], 0);
}

/** How LeBron and the owner take a deal (narrated, not quoted). */
export function reaction(s: GameState, t: Trade, castAfter?: number): Reaction {
  const act = actAt(s.idx).n;
  let trust = 0;
  const trustWhy: string[] = [];
  for (const id of t.get) {
    const st = STAR_BY_ID[id];
    const v = starValue(st, s.idx);
    const age = ageOf(st, s.idx);
    if (s.want === id) {
      trust += 8;
      trustWhy.push(`He asked for ${st.name} by name.`);
    } else if (act >= 2 && age >= 27 && v >= 12) {
      trust += 3;
      trustWhy.push(`He likes proven veterans in a title window: ${st.name} is ${age}.`);
    } else if (act >= 3 && age <= 24) {
      trust -= 1;
      trustWhy.push(`He wanted help now; ${st.name} is a project.`);
    } else if (v >= 12) {
      trust += 2;
      trustWhy.push(`A real star beside him in ${st.name}.`);
    }
  }
  for (const id of t.give) {
    const st = STAR_BY_ID[id];
    const c = s.costars.find((x) => x.id === id);
    const years = c ? s.idx - c.since : 0;
    if (s.flags.includes(`asked:${id}`)) {
      trust -= 6;
      trustWhy.push(`He asked for ${st.name}, and now you are trading him.`);
    } else if (years >= 3) {
      trust -= 4;
      trustWhy.push(`${st.name} has been beside him for ${years} seasons: he is losing a friend.`);
    } else {
      trust -= 2;
      trustWhy.push(`He liked playing with ${st.name}.`);
    }
  }
  if (castAfter !== undefined && act >= 2 && castAfter < projectCast(s, currentRoster(s)) - 4) {
    trust -= 3;
    trustWhy.push('He sees the team getting worse in the middle of his prime.');
  }
  trust = Math.max(-10, Math.min(10, trust));
  const before = payroll(s, s.costars.map((c) => c.id));
  const afterIds = [...s.costars.map((c) => c.id).filter((id) => !t.give.includes(id)), ...t.get, ...(t.takeBack ?? [])];
  const after = payroll(s, afterIds);
  let patience = 0;
  const patienceWhy: string[] = [];
  const delta = after - before;
  const pricey = (castAfter ?? s.cast) >= 65;
  if (delta > 0 && pricey) {
    patience = -delta;
    patienceWhy.push('The payroll goes up and into the luxury tax: the owner pays for every dollar twice.');
  } else if (delta > 0) {
    patienceWhy.push('The payroll goes up, but stays under the tax line: the owner signs off.');
  } else if (delta < 0) {
    patience = Math.ceil(-delta / 2);
    patienceWhy.push('Payroll relief: the owner likes the new number.');
  }
  // The owner's mandate: payroll past its budget costs patience at the moment you add it.
  const budget = budgetOverrun(s, payrollOf(s), payrollOf(s, afterIds, Math.max(0, Math.min(100, s.depth - t.depth))));
  if (budget.patience) patience += budget.patience;
  if (budget.line) patienceWhy.push(budget.line);
  return { trust, trustWhy, patience, patienceWhy, budget };
}

// ---------------------------------------------------------------------------
// Doing the deal
// ---------------------------------------------------------------------------

function recordDeal(s: GameState, acquired: string[]): void {
  const key = windowKey(s);
  if (s.trades?.key !== key) s.trades = { key, done: 0, acquired: [] };
  s.trades.done += 1;
  s.trades.acquired.push(...acquired);
}

/** The roster after a deal (for previews). */
export function rosterAfter(s: GameState, t: Trade): Roster {
  const moves: Record<string, string> = {};
  for (const id of t.give) moves[id] = t.teamId;
  return {
    costars: [...s.costars.map((c) => c.id).filter((id) => !t.give.includes(id)), ...t.get, ...(t.takeBack ?? [])],
    depth: Math.max(0, Math.min(100, s.depth - t.depth)),
    moves,
  };
}

function describe(s: GameState, t: Trade, sent: BenchPlayer[] = [], got: BenchPlayer[] = []): string {
  const team = teamLabel(t.teamId, s.idx);
  const parts: string[] = [];
  if (t.give.length) parts.push(names(t.give.map((id) => STAR_BY_ID[id].name)));
  if (t.assets > 0) parts.push(`${picksAndCap(t.assets)}`);
  if (t.depth > 0) parts.push(sent.length ? `${joinNames(sent.map((p) => benchLabel(p, s.idx)))} (${t.depth} depth)` : `${t.depth} depth`);
  const back: string[] = [];
  if (t.get.length) back.push(names(t.get.map((id) => STAR_BY_ID[id].name)));
  if (t.assets < 0) back.push(`${picksAndCap(-t.assets)}`);
  if (t.depth < 0) back.push(got.length ? `${joinNames(got.map((p) => benchLabel(p, s.idx, 'a')))} (${-t.depth} depth)` : `${-t.depth} depth in role players`);
  if (t.takeBack?.length) back.push(`${names(t.takeBack.map((id) => STAR_BY_ID[id].name))}'s contract`);
  return `Traded ${names(parts) || 'nothing'} to ${team} for ${names(back) || 'nothing'}.`;
}

export interface DealResult {
  state: GameState;
  ok: boolean;
  message: string;
}

/** Do the deal, if it is valid and they say yes. Returns a new state. */
export function applyTrade(prev: GameState, t: Trade): DealResult {
  const ctx = marketContext(prev);
  const ev = evaluate(prev, t, ctx);
  if (!ev.valid) return { state: prev, ok: false, message: ev.problems[0] };
  if (!ev.accepted) return { state: prev, ok: false, message: `${teamLabel(t.teamId, prev.idx)} say no. ${ev.close ?? ''}`.trim() };
  const s = structuredClone(prev);
  const after = rosterAfter(prev, t);
  const castAfter = projectCast(prev, after);
  const r = reaction(prev, t, castAfter);
  s.assets = clamp(s.assets - t.assets);
  s.depth = clamp(s.depth - t.depth);
  // The same deal in bench terms: the players you picked go; role players coming back join.
  const sent = benchSent(prev, t);
  const benchKey = `trade:${windowKey(prev)}:${t.teamId}:${prev.trades?.key === windowKey(prev) ? prev.trades.done : 0}`;
  let got: BenchPlayer[] = [];
  if (sent.length) benchRemove(s, sent.map((p) => p.id), { key: benchKey, cause: 'trade' });
  else if (t.depth < 0) {
    got = incomingPlayers([s.career, benchKey], Math.round(s.depth) - Math.round(prev.depth), s.idx, t.teamId);
    benchAdd(s, got, { key: benchKey, cause: 'trade', how: 'traded', from: t.teamId });
  }
  for (const id of t.give) {
    s.costars = s.costars.filter((c) => c.id !== id);
    placeStar(s, id, t.teamId);
  }
  for (const id of [...t.get, ...(t.takeBack ?? [])]) {
    addCostar(s, STAR_BY_ID[id], '');
    s.news.pop();
    if (s.want === id) s.flags.push(`asked:${id}`);
  }
  s.trust = clamp(s.trust + r.trust);
  s.patience = clamp(s.patience + r.patience);
  if (r.budget?.patience && s.owner) s.owner.overrun += -r.budget.patience;
  const line = describe(prev, t, sent, got);
  s.news.push(line);
  recordDeal(s, [...t.get, ...(t.takeBack ?? [])]);
  noteDeal(s, t);
  syncCast(s);
  return { state: s, ok: true, message: line };
}

/** The supporting cast for a roster as the coach and rotation use it (the floor; the plain cast when neutral). */
export function projectCast(s: GameState, r: Roster): number {
  return Math.round(Math.max(0, Math.min(100, floorRosterCast(s, r))));
}

function rosterFitsAll(s: GameState, ids: string[]): Record<string, number> {
  return Object.fromEntries(Object.entries(floorRosterFits(s, ids)).map(([id, f]) => [id, f.mult]));
}

// ---------------------------------------------------------------------------
// Selling a co-star
// ---------------------------------------------------------------------------

export interface SaleOffer {
  trade: Trade;
  kind: 'assets' | 'depth' | 'player';
  mode: Mode;
  /** One line on why this team wants him */
  pitch: string;
}

/** Competing offers for one of your co-stars from up to `n` teams. */
export function saleOffers(s: GameState, id: string, n = 4): SaleOffer[] {
  if (!onRoster(s, id)) return [];
  const ctx = marketContext(s);
  const st = STAR_BY_ID[id];
  const neutral = tradeValue(s, id);
  const teams = Object.keys(TEAMS)
    .filter((t) => t !== s.teamId)
    .map((t) => ({ t, v: Math.min(valueTo(s, id, t, ctx, teamMode(s, t, ctx) === 'rebuilding').value, neutral * 1.1), r: hash('sale', s.idx, id, t) }))
    .sort((a, b) => b.v - a.v || a.r - b.r);
  // Prefer a spread of team types, best bids first.
  const picked: typeof teams = [];
  for (const x of teams) {
    if (picked.length >= n) break;
    const mode = teamMode(s, x.t, ctx);
    if (picked.filter((p) => teamMode(s, p.t, ctx) === mode).length >= 2) continue;
    picked.push(x);
  }
  const offers: SaleOffer[] = picked.map(({ t, v }): SaleOffer => {
    const mode = teamMode(s, t, ctx);
    const pay = v * SALE_SHARE;
    const label = teamLabel(t, s.idx);
    if (mode === 'contending' || mode === 'middle') {
      // A player back, if they have one they will move that fits the price.
      const back = STARS.filter((x) => !onRoster(s, x.id) && whereIs(s, x) === t && starValue(x, s.idx) >= MARKET_MIN && marketStatus(s, x.id, ctx).status !== 'untouchable')
        .map((x) => ({ x, price: askingPrice(s, x.id, ctx) }))
        .filter((o) => o.price <= pay && o.price >= pay * 0.45)
        .sort((a, b) => starValue(b.x, s.idx) - starValue(a.x, s.idx))[0];
      if (back) {
        const rest = Math.floor(pay - back.price);
        return { trade: { teamId: t, get: [back.x.id], give: [id], assets: rest >= 3 ? -rest : 0, depth: 0 }, kind: 'player', mode, pitch: `${label} want ${st.name} for a playoff run and will send ${back.x.name} back.` };
      }
      if (mode === 'contending') {
        return { trade: { teamId: t, get: [], give: [id], assets: 0, depth: -Math.floor(pay * DEPTH_BACK) }, kind: 'depth', mode, pitch: `${label} are contending and will send rotation players for him.` };
      }
    }
    return { trade: { teamId: t, get: [], give: [id], assets: -Math.floor(pay), depth: 0 }, kind: 'assets', mode, pitch: mode === 'rebuilding' ? `${label} are rebuilding and will pay in picks.` : `${label} will pay in picks and cap room.` };
  });
  // Every offer they make is one they would accept: trim anything coming back until it is.
  return offers.filter((o) => {
    const t = o.trade;
    for (let guard = 0; guard < 60 && !evaluate(s, t, ctx).accepted; guard++) {
      if (t.assets < 0) t.assets += 1;
      else if (t.depth < 0) t.depth += 1;
      else return false;
    }
    return evaluate(s, t, ctx).accepted;
  });
}

// ---------------------------------------------------------------------------
// Re-signing and role players
// ---------------------------------------------------------------------------

/** Co-stars in the final year of their deals: extend now or face free agency next summer. */
export function expiringCostars(s: GameState): string[] {
  return s.costars.map((c) => c.id).filter((id) => contractYearsLeft(s, id, s.idx) === 1);
}

export function extensionCost(s: GameState, id: string): number {
  return resignCost(describeStar(id), s.idx + 1, true);
}

/** Extend a co-star in his final year (cheaper than re-signing him in July). Not a trade. */
export function extend(prev: GameState, id: string): DealResult {
  if (!expiringCostars(prev).includes(id)) return { state: prev, ok: false, message: 'He is not in the final year of his deal.' };
  if (prev.phase !== 'offseason' && prev.phase !== 'midseason') return { state: prev, ok: false, message: 'Extensions are signed in the summer or before the deadline.' };
  const cost = extensionCost(prev, id);
  if (cost > prev.assets) return { state: prev, ok: false, message: `An extension costs ${picksAndCap(cost)}; you have ${prev.assets}.` };
  const s = structuredClone(prev);
  const p = describeStar(id);
  s.assets = clamp(s.assets - cost);
  s.contracts ??= {};
  s.contracts[id] = newDeal(p, s.idx + 1);
  const line = `Extended ${p.name} through ${2004 + s.contracts[id].end}.`;
  s.news.push(line);
  return { state: s, ok: true, message: line };
}

/**
 * Buy (points > 0) or sell (points < 0) role players. Counts as one of the window's deals.
 * `who` names them: the market player you buy, or the bench players you trade away (their
 * values are the points); without it the deal is priced on the points alone and the bench
 * finds the players (a newcomer from another team, or the players closest to the amount).
 */
export function depthDeal(prev: GameState, points: number, who: { buy?: BenchPlayer; sell?: string[] } = {}): DealResult {
  const win = windowStatus(prev);
  if (!win.open) return { state: prev, ok: false, message: win.reason ?? 'The desk is closed.' };
  const deadline = win.name === 'deadline';
  const s = structuredClone(prev);
  const key = `depth:${windowKey(prev)}:${prev.trades?.key === windowKey(prev) ? prev.trades.done : 0}`;
  if (points > 0) {
    const cost = depthBuyCost(points, deadline);
    if (cost > s.assets) return { state: prev, ok: false, message: `That costs ${picksAndCap(cost)}; you have ${s.assets}.` };
    chargeOverrun(s, depthOverrun(prev, points));
    s.assets = clamp(s.assets - cost);
    s.depth = clamp(s.depth + points);
    const got = who.buy ? [{ ...who.buy, since: s.idx }] : incomingPlayers([s.career, key], Math.round(s.depth) - Math.round(prev.depth), s.idx, undefined);
    benchAdd(s, got, { key, cause: 'trade', how: 'traded' });
    const from = got[0]?.from && TEAMS[got[0].from] ? ` from ${teamLabel(got[0].from, s.idx)}` : '';
    s.news.push(got.length ? `Traded for ${joinNames(got.map((p) => benchLabel(p, s.idx, 'a')))}${from} (+${points} depth) for ${picksAndCap(cost)}.` : `Added ${points} depth in role players for ${picksAndCap(cost)}.`);
  } else if (points < 0) {
    const n = Math.min(-points, s.depth);
    const gain = depthSellValue(n, deadline);
    const sent = benchSent(prev, { depth: n, bench: who.sell });
    s.depth = clamp(s.depth - n);
    s.assets = clamp(s.assets + gain);
    if (actAt(s.idx).n >= 2) s.trust = clamp(s.trust - 2);
    benchRemove(s, sent.map((p) => p.id), { key, cause: 'trade' });
    s.news.push(sent.length ? `Traded ${joinNames(sent.map((p) => benchLabel(p, s.idx)))} (${n} depth) for ${picksAndCap(gain)}.` : `Moved ${n} depth in role players for ${picksAndCap(gain)}.`);
  } else return { state: prev, ok: false, message: 'Nothing to do.' };
  recordDeal(s, []);
  syncCast(s);
  return { state: s, ok: true, message: s.news[s.news.length - 1] };
}

/** A role player on the market this window, at the desk's price for his value. */
export interface RoleListing {
  player: BenchPlayer;
  price: number;
}

/** Three to five role players other teams will move this window (fixed for the window), priced on the same curve as any depth. */
export function roleMarket(s: GameState): RoleListing[] {
  const deadline = windowName(s) === 'deadline';
  const mine = new Set((s.bench ?? []).map((p) => p.id));
  return benchMarket(s, windowKey(s))
    .filter((p) => !mine.has(p.id))
    .map((player) => ({ player, price: depthBuyCost(player.value, deadline) }));
}

/** Get one of the market's role players: a depth deal for his value, carrying who he is. */
export function buyRolePlayer(prev: GameState, id: string): DealResult {
  const l = roleMarket(prev).find((x) => x.player.id === id);
  if (!l) return { state: prev, ok: false, message: 'He is no longer on the market.' };
  return depthDeal(prev, l.player.value, { buy: l.player });
}

/** What trading one of your bench players brings back this window. */
export function benchSalePrice(s: GameState, p: BenchPlayer): number {
  return depthSellValue(p.value, windowName(s) === 'deadline');
}

/** Trade one of your bench players for picks & cap: a depth deal for his value. */
export function sellBenchPlayer(prev: GameState, id: string): DealResult {
  const p = (prev.bench ?? []).find((x) => x.id === id);
  if (!p) return { state: prev, ok: false, message: 'He is not on your bench.' };
  return depthDeal(prev, -p.value, { sell: [id] });
}

// ---------------------------------------------------------------------------
// Before and after
// ---------------------------------------------------------------------------

export interface Side {
  roster: Roster;
  cast: number;
  fits: Record<string, number>;
  season: SeasonProjection;
  outlook: OutlookYear[];
}

export interface Preview {
  before: Side;
  after: Side;
  reaction: Reaction;
}

function side(s: GameState, r: Roster, trials: number): Side {
  return { roster: r, cast: projectCast(s, r), fits: rosterFitsAll(s, r.costars), season: projectSeason(s, r, trials), outlook: outlook(s, r, 3) };
}

/** Before/after for a deal: cast, fit, wins, title odds, three-year outlook and both reactions. Never touches the save's rng. */
export function previewTrade(s: GameState, t: Trade, trials = 300): Preview {
  const before = side(s, currentRoster(s), trials);
  const ar = rosterAfter(s, t);
  const r = reaction(s, t, projectCast(s, ar));
  ar.trust = clamp(s.trust + r.trust);
  const after = side(s, ar, trials);
  return { before, after, reaction: r };
}

/** A card for every listing, convenient for the UI. */
export { scoutingCard };

// ---------------------------------------------------------------------------
// The owner's budget on small deals
// ---------------------------------------------------------------------------

/** Buying role players against the mandate's budget (one unit of payroll per 15 depth). */
export function depthOverrun(s: GameState, points: number): Overrun {
  return budgetOverrun(s, payrollOf(s), payrollOf(s, undefined, Math.min(100, s.depth + Math.max(0, points))));
}

// ---------------------------------------------------------------------------
// Salary dumps
// ---------------------------------------------------------------------------

/**
 * What taking one of their contracts off their hands is worth to them: an overpaid
 * player (his salary tier above what his value earns, two or more years left) on a
 * team that is not contending. Zero when he is not a contract they want to move.
 */
export function dumpCredit(s: GameState, id: string, teamId: string, ctx: Ctx = marketContext(s)): number {
  const st = STAR_BY_ID[id];
  if (!st || onRoster(s, id) || whereIs(s, st) !== teamId || teamMode(s, teamId, ctx) === 'contending') return 0;
  const v = starValue(st, s.idx);
  if (v < 3 || v >= 10) return 0;
  const deal = contractOf(s, id, s.idx);
  if (deal.rookie || contractYearsLeft(s, id, s.idx) < 2) return 0;
  const over = PAYROLL[deal.tier] - PAYROLL[salaryTier(v)];
  return over >= 1 ? Math.min(4, 2 * over) : 0;
}

/** Their contracts they would like to move, most relief first. */
export function dumpCandidates(s: GameState, teamId: string, ctx: Ctx = marketContext(s)): string[] {
  return STARS.filter((st) => dumpCredit(s, st.id, teamId, ctx) > 0)
    .sort((a, b) => dumpCredit(s, b.id, teamId, ctx) - dumpCredit(s, a.id, teamId, ctx) || a.id.localeCompare(b.id))
    .map((st) => st.id);
}

// ---------------------------------------------------------------------------
// Talks: counter-offers, the talks meter, cold teams
// ---------------------------------------------------------------------------

/** Proposals a team will hear from you per window before it stops countering. */
export const MAX_ROUNDS = 3;
/** An offer worth at least this share of their ask gets a counter; below it is a lowball. */
export const COUNTER_BAND = 0.75;
/** A cold team asks this much more for the rest of the window. */
export const COLD_MULT = 1.15;
export const MOOD = { counter: 25, lowball: 40, walk: 15, cold: 20 };

export function emptyTalks(): TalksState {
  return { key: '', teamId: '', teams: {}, offers: [], log: [] };
}

const freshTeam = (): TeamTalks => ({ rounds: 0, mood: 100, lowballs: 0, walks: 0, countered: 0, deals: 0, cold: false, counter: null, targets: [] });

/** This window's talks, if they are current. */
export function currentTalks(s: GameState): TalksState | null {
  return s.talks && s.talks.key === windowKey(s) && s.talks.teamId === s.teamId && (s.phase === 'offseason' || s.phase === 'midseason') ? s.talks : null;
}

export function talksWith(s: GameState, teamId: string): TeamTalks {
  return currentTalks(s)?.teams[teamId] ?? freshTeam();
}

export function isCold(s: GameState, teamId: string): boolean {
  return talksWith(s, teamId).cold;
}

/** The draft state's talks with a team, created if needed (mutates). */
function teamTalks(s: GameState, teamId: string): TeamTalks {
  syncTalks(s);
  return (s.talks.teams[teamId] ??= freshTeam());
}

function coolDown(s: GameState, teamId: string, tt: TeamTalks): void {
  if (tt.cold) return;
  if (tt.mood <= MOOD.cold || tt.lowballs >= 2 || tt.walks >= 2) {
    tt.cold = true;
    tt.counter = null;
    s.talks.log.push(`${teamLabel(teamId, s.idx)} went cold on you: their asks are ${Math.round((COLD_MULT - 1) * 100)}% higher for the rest of the window.`);
  }
}

function toOffer(s: GameState, t: Trade, pitch: string, tag: string): TradeOffer {
  return { id: `${windowKey(s)}:${t.teamId}:${tag}`, teamId: t.teamId, get: [...t.get], give: [...t.give], assets: t.assets, depth: t.depth, takeBack: t.takeBack?.length ? [...t.takeBack] : undefined, pitch, status: 'open' };
}

export function offerTrade(o: TradeOffer): Trade {
  return { teamId: o.teamId, get: [...o.get], give: [...o.give], assets: o.assets, depth: o.depth, takeBack: o.takeBack ? [...o.takeBack] : undefined };
}

export function sameTrade(a: Trade, b: Trade): boolean {
  const k = (x: string[] = []) => [...x].sort().join(',');
  return a.teamId === b.teamId && k(a.get) === k(b.get) && k(a.give) === k(b.give) && a.assets === b.assets && a.depth === b.depth && k(a.takeBack) === k(b.takeBack);
}

/** One line for a package: "Kyrie Irving and 6 picks & cap for Kevin Love". */
export function tradeLine(_s: GameState, t: Trade): string {
  const out = [...t.give.map((id) => STAR_BY_ID[id].name), t.assets > 0 ? picksAndCap(t.assets) : '', t.depth > 0 ? `${t.depth} depth` : ''].filter(Boolean);
  const inn = [...t.get.map((id) => STAR_BY_ID[id].name), t.assets < 0 ? picksAndCap(-t.assets) : '', t.depth < 0 ? `${-t.depth} depth` : '', ...(t.takeBack ?? []).map((id) => `${STAR_BY_ID[id].name}'s contract`)].filter(Boolean);
  return `${names(out) || 'nothing'} for ${names(inn) || 'cap space'}`;
}

const TIER_WORD: Record<Tier, string> = { max: 'max', 'near-max': 'near-max', mid: 'mid-level', min: 'minimum' };

/**
 * Their counter to an offer that is close (worth at least COUNTER_BAND of their ask),
 * built from what they want: a rebuilding team asks for young players and picks, a
 * contender for help now (role players), a team that needs relief asks you to take a
 * contract back. Every counter is one they accept exactly as stated. Pure.
 */
export function counterOffer(s: GameState, t: Trade, ctx: Ctx = marketContext(s)): TradeOffer | null {
  const ev = evaluate(s, t, ctx);
  if (!ev.valid || ev.accepted) return null;
  const mode = teamMode(s, t.teamId, ctx);
  const label = `${teamLabel(t.teamId, s.idx)}'s front office`;
  const ok = (x: Trade) => {
    const e = evaluate(s, x, ctx);
    return e.valid && e.accepted;
  };
  const gap = ev.ask - ev.offered;
  const acquired = windowStatus(s).acquired;
  const tries: Record<string, () => TradeOffer | null> = {
    assets: () => {
      const need = ev.closeRange?.kind === 'assets' ? ev.closeRange.need : Math.max(1, Math.ceil(gap / ev.perAsset) - 1);
      for (let bump = 0; bump < 4; bump++) {
        const x = { ...t, assets: t.assets + need + bump };
        if (x.assets > s.assets) return null;
        if (ok(x)) return toOffer(s, x, `${label}: add ${picksAndCap(x.assets - t.assets)} and it is done.`, 'c-assets');
      }
      return null;
    },
    depth: () => {
      const need = Math.max(1, Math.ceil(gap / ev.perDepth) - 1);
      for (let bump = 0; bump < 4; bump++) {
        const x = { ...t, depth: t.depth + need + bump };
        if (x.depth > s.depth) return null;
        if (ok(x)) return toOffer(s, x, `${label}: ${mode === 'contending' ? 'they are trying to win now, so ' : ''}add ${x.depth - t.depth} depth in role players.`, 'c-depth');
      }
      return null;
    },
    swap: () => {
      const spare = s.costars.map((c) => c.id).filter((id) => !t.give.includes(id) && !acquired.includes(id));
      const worth = (id: string) => valueTo(s, id, t.teamId, ctx).value;
      const byValue = (ids: string[]) => [...ids].sort((a, b) => worth(b) - worth(a));
      if (t.give.length) {
        // "We want X instead of Y": a co-star they value more than the one you offered.
        const y = byValue(t.give)[t.give.length - 1];
        for (const x of byValue(spare)) {
          if (worth(x) <= worth(y)) break;
          const offer = { ...t, give: [...t.give.filter((g) => g !== y), x] };
          if (ok(offer)) return toOffer(s, offer, `${label}: they want ${STAR_BY_ID[x].name} instead of ${STAR_BY_ID[y].name}.`, 'c-swap');
        }
        return null;
      }
      // "We would rather have X than your picks": a young co-star, and as few picks as they still need.
      if (mode !== 'rebuilding') return null;
      for (const x of byValue(spare.filter((id) => ageOf(STAR_BY_ID[id], s.idx) <= 25))) {
        const base = { ...t, give: [x] };
        if (!ok(base)) continue;
        let assets = t.assets;
        while (assets > 0 && ok({ ...base, assets: assets - 1 })) assets--;
        return toOffer(s, { ...base, assets }, `${label}: they would rather have ${STAR_BY_ID[x].name} than your picks.`, 'c-young');
      }
      return null;
    },
    takeBack: () => {
      if (s.costars.length - t.give.length + t.get.length + (t.takeBack?.length ?? 0) >= MAX_COSTARS) return null;
      for (const z of dumpCandidates(s, t.teamId, ctx)) {
        if (t.get.includes(z) || t.takeBack?.includes(z)) continue;
        const x = { ...t, takeBack: [...(t.takeBack ?? []), z] };
        if (ok(x)) {
          const d = contractOf(s, z, s.idx);
          return toOffer(s, x, `${label}: they would do it if you take back ${STAR_BY_ID[z].name}'s contract (${TIER_WORD[d.tier]}, ${contractYearsLeft(s, z, s.idx)} years).`, 'c-takeback');
        }
      }
      return null;
    },
  };
  // Each team leads with the shape it wants: young players (rebuilding), help now (contending), relief (in the middle), then picks.
  const order = mode === 'rebuilding' ? ['swap', 'assets', 'takeBack', 'depth'] : mode === 'contending' ? ['depth', 'swap', 'assets'] : ['takeBack', 'assets', 'depth', 'swap'];
  for (const k of order) {
    const c = tries[k]();
    if (c) return c;
  }
  return null;
}

export interface ProposeResult {
  state: GameState;
  answer: 'yes' | 'counter' | 'no' | 'closed' | 'invalid';
  counter: TradeOffer | null;
  message: string;
}

/**
 * Send an offer they would not take as it stands. Close offers get a counter (their
 * talks meter drops a little); lowballs get a no (it drops a lot). Three proposals
 * per team per window; two lowballs, two walk-outs or an empty meter make them cold.
 * No dice: the answer depends only on the offer and the league.
 */
export function proposeTrade(prev: GameState, t: Trade): ProposeResult {
  const ctx = marketContext(prev);
  const ev = evaluate(prev, t, ctx);
  const team = teamLabel(t.teamId, prev.idx);
  if (!ev.valid) return { state: prev, answer: 'invalid', counter: null, message: ev.problems[0] };
  if (ev.accepted) return { state: prev, answer: 'yes', counter: null, message: `${team} would take it as it stands: review the deal.` };
  if (talksWith(prev, t.teamId).rounds >= MAX_ROUNDS) return { state: prev, answer: 'closed', counter: null, message: `${team} have heard ${MAX_ROUNDS} proposals from you this window and are done countering. An offer at their price still works.` };
  const s = structuredClone(prev);
  const tt = teamTalks(s, t.teamId);
  tt.rounds += 1;
  for (const id of t.get) if (!tt.targets.includes(id)) tt.targets.push(id);
  const close = ev.interest >= COUNTER_BAND;
  tt.mood = Math.max(0, tt.mood - (close ? MOOD.counter : MOOD.lowball));
  if (!close) tt.lowballs += 1;
  coolDown(s, t.teamId, tt);
  const counter = close ? counterOffer(s, t, marketContext(s)) : null;
  if (counter) {
    tt.counter = counter;
    tt.countered += 1;
    s.talks.log.push(`You offered ${team} ${tradeLine(prev, t)}. They countered: ${tradeLine(prev, offerTrade(counter))}.`);
    return { state: s, answer: 'counter', counter, message: counter.pitch };
  }
  tt.counter = null;
  s.talks.log.push(`You offered ${team} ${tradeLine(prev, t)}. They said no${close ? '' : ': a lowball'}.`);
  return { state: s, answer: 'no', counter: null, message: `${team} say no: your package is worth ${ev.offered} to them and they want ${ev.ask}.${close ? '' : ' That reads as a lowball.'} ${ev.close ?? ''}`.trim() };
}

/** Walk away from their counter: their talks meter drops; walking out twice makes them cold. */
export function walkAway(prev: GameState, teamId: string): GameState {
  if (!talksWith(prev, teamId).counter) return prev;
  const s = structuredClone(prev);
  const tt = teamTalks(s, teamId);
  tt.counter = null;
  tt.walks += 1;
  tt.mood = Math.max(0, tt.mood - MOOD.walk);
  s.talks.log.push(`You walked away from ${teamLabel(teamId, s.idx)}'s counter.`);
  coolDown(s, teamId, tt);
  return s;
}

/** A completed deal, in the window's log (mutates). */
function noteDeal(s: GameState, t: Trade): void {
  syncTalks(s);
  const tt = teamTalks(s, t.teamId);
  const took = !!tt.counter && sameTrade(offerTrade(tt.counter), t);
  tt.deals += 1;
  tt.counter = null;
  const offer = s.talks.offers.find((o) => o.status === 'open' && sameTrade(offerTrade(o), t));
  if (offer) offer.status = 'accepted';
  s.talks.log.push(`${took ? 'Took their counter: ' : offer ? 'Accepted their offer: ' : 'Agreed: '}${tradeLine(s, t)} with ${teamLabel(t.teamId, s.idx)}.`);
}

// ---------------------------------------------------------------------------
// Rival bidders and the deadline
// ---------------------------------------------------------------------------

export interface RivalBid {
  /** The other bidder */
  teamId: string;
  /** Their offer, in picks & cap */
  bid: number;
  /** The range you are told (it narrows the more you talk to his team) */
  lo: number;
  hi: number;
  /** Chance he is gone by the deadline if you are in talks for him and do not close this summer */
  risk: number;
}

/** For a player on the block: another team's bid, as a range, and the risk of waiting. Deterministic from the save. */
export function rivalBid(s: GameState, id: string, ctx: Ctx = marketContext(s)): RivalBid | null {
  const st = STAR_BY_ID[id];
  const home = whereIs(s, st);
  if (!home || !TEAMS[home] || home === s.teamId || onRoster(s, id) || marketStatus(s, id, ctx).status !== 'block') return null;
  const ask = askingPrice(s, id, ctx);
  const x = hash('rivalbid', s.career, s.idx, id);
  const bid = Math.max(1, Math.round(ask * (0.75 + 0.23 * x)));
  const width = 0.3 / (1 + talksWith(s, home).rounds);
  const teamId = Object.keys(TEAMS)
    .filter((t) => t !== home && t !== s.teamId && teamMode(s, t, ctx) !== 'rebuilding')
    .sort((a, b) => hash('rivalteam', s.career, s.idx, id, a) - hash('rivalteam', s.career, s.idx, id, b))[0];
  if (!teamId) return null;
  const risk = windowName(s) === 'summer' ? Math.round(Math.max(0.1, Math.min(0.5, 0.1 + 1.7 * (bid / ask - 0.75))) * 100) / 100 : 0;
  return { teamId, bid, lo: Math.max(1, Math.round(bid * (1 - width))), hi: Math.round(bid * (1 + width)), risk };
}

// ---------------------------------------------------------------------------
// Offers on your desk
// ---------------------------------------------------------------------------

/** Most offers other teams bring you in a window. */
export const MAX_INCOMING = 3;
/** Their offers are fair by their own model: interest between 1 and this (insults, rarely, up to INSULT_MAX). */
export const FAIR_MAX = 1.3;
export const INSULT_MAX = 1.7;

/**
 * This window's offers from other teams: 0 to 3, for your co-stars (a player back or
 * picks), your role players (contenders, for picks) or your picks (a rebuilding team
 * selling a veteran). Built from their needs and your surplus, priced so they would
 * accept it (never a free lunch) and only rarely an insult. Deterministic from the save.
 */
export function buildIncoming(s: GameState): TradeOffer[] {
  if (s.phase !== 'offseason' && s.phase !== 'midseason') return [];
  const key = windowKey(s);
  const h = (...k: (string | number)[]) => hash('incoming', s.career, key, s.teamId, ...k);
  const n = Math.floor(h('n') * (MAX_INCOMING + 1));
  if (n === 0) return [];
  const ctx = marketContext(s);
  const deadline = windowName(s) === 'deadline';
  const teams = Object.keys(TEAMS).filter((t) => t !== s.teamId);
  const cands: { o: TradeOffer; k: number; kind: string }[] = [];
  const check = (t: Trade, insult: boolean) => {
    const e = evaluate(s, t, ctx);
    return e.valid && e.accepted && e.interest <= (insult ? INSULT_MAX : FAIR_MAX);
  };
  // 1. Bids for your co-stars: a player back (contenders and middle teams) or picks.
  for (const c of s.costars) {
    const id = c.id;
    const bidders = teams
      .map((t) => ({ t, v: valueTo(s, id, t, ctx, teamMode(s, t, ctx) === 'rebuilding').value }))
      .sort((a, b) => b.v - a.v || h('bidder', id, a.t) - h('bidder', id, b.t))
      .slice(0, 2);
    for (const { t, v } of bidders) {
      const mode = teamMode(s, t, ctx);
      const insult = h('insult', id, t) < 0.12;
      const f = insult ? 0.62 : 0.8 + 0.15 * h('f', id, t);
      const cap = v * PLAYER_BACK;
      const label = teamLabel(t, s.idx);
      const who = STAR_BY_ID[id].name;
      let made: Trade | null = null;
      let pitch = '';
      if (mode !== 'rebuilding') {
        const back = STARS.filter((x) => !onRoster(s, x.id) && whereIs(s, x) === t && starValue(x, s.idx) >= MARKET_MIN && marketStatus(s, x.id, ctx).status !== 'untouchable')
          .map((x) => ({ x, price: askingPrice(s, x.id, ctx) }))
          .filter((o) => o.price <= cap * f && o.price >= cap * 0.4)
          .sort((a, b) => b.price - a.price)[0];
        if (back) {
          const rest = Math.floor(cap * f - back.price);
          made = { teamId: t, get: [back.x.id], give: [id], assets: rest >= 3 ? -rest : 0, depth: 0 };
          pitch = `${label} want ${who} and offer ${back.x.name}${rest >= 3 ? ` and ${picksAndCap(rest)}` : ''}.`;
        }
      }
      if (!made) {
        const pay = Math.floor(cap * f);
        if (pay < 4) continue;
        made = { teamId: t, get: [], give: [id], assets: -pay, depth: 0 };
        pitch = mode === 'rebuilding' ? `${label} are rebuilding and offer ${picksAndCap(pay)} for ${who}.` : `${label} offer ${picksAndCap(pay)} for ${who}.`;
      }
      // Trim what comes back until they would say yes (it always starts close).
      for (let g = 0; g < 40 && !check(made, insult) && made.assets < 0; g++) made.assets += 1;
      if (check(made, insult)) cands.push({ o: toOffer(s, made, pitch + (insult ? ' A low opening bid.' : ''), `in-${id}`), k: h('order', 'star', id, t), kind: 'star' });
    }
  }
  // 2. A contender wants your role players for picks (more often at the deadline).
  if (s.depth >= 30 && (deadline || h('depthroll') < 0.5)) {
    const t = teams.filter((x) => teamMode(s, x, ctx) === 'contending').sort((a, b) => h('depthteam', a) - h('depthteam', b))[0];
    if (t) {
      const pts = 6 + Math.floor(h('depthpts') * 5);
      const pay = Math.floor(pts * PREFS.contending.depth * (0.8 + 0.15 * h('depthf')));
      const made: Trade = { teamId: t, get: [], give: [], assets: -pay, depth: pts };
      if (pay >= 3 && check(made, false)) cands.push({ o: toOffer(s, made, `${teamLabel(t, s.idx)} are contending and want ${pts} depth in role players for ${picksAndCap(pay)}.`, 'in-depth'), k: h('order', 'depth'), kind: 'depth' });
    }
  }
  // 3. A team going nowhere sells you a veteran for picks.
  if (s.costars.length < MAX_COSTARS) {
    const sale = market(s)
      .filter((l) => l.status === 'block' && l.mode === 'rebuilding' && l.value >= 8 && l.age >= 28)
      .sort((a, b) => h('sale', a.id) - h('sale', b.id))[0];
    if (sale) {
      const price = Math.ceil(sale.price * (1 + 0.08 * h('saleprice')));
      const made: Trade = { teamId: sale.teamId, get: [sale.id], give: [], assets: price, depth: 0 };
      if (price <= s.assets && check(made, false)) cands.push({ o: toOffer(s, made, `${teamLabel(sale.teamId, s.idx)} are going nowhere and will send you ${STAR_BY_ID[sale.id].name} for ${picksAndCap(price)}.`, `in-sale-${sale.id}`), k: h('order', 'sale', sale.id), kind: 'sale' });
    }
  }
  // Up to n offers, one per team, spreading the kinds.
  const out: TradeOffer[] = [];
  const kinds: Record<string, number> = {};
  for (const c of cands.sort((a, b) => a.k - b.k)) {
    if (out.length >= n) break;
    if (out.some((o) => o.teamId === c.o.teamId) || (kinds[c.kind] ?? 0) >= 2) continue;
    kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    out.push(c.o);
  }
  return out;
}

export type OfferState = 'open' | 'waiting' | 'withdrawn' | 'accepted' | 'declined';

/** Where an offer on your desk stands right now. */
export function offerState(s: GameState, o: TradeOffer): { state: OfferState; reason?: string } {
  if (o.status === 'accepted' || o.status === 'declined') return { state: o.status };
  const win = windowStatus(s);
  if (!win.open) return { state: 'waiting', reason: win.reason };
  const e = evaluate(s, offerTrade(o));
  if (!e.valid) return { state: 'withdrawn', reason: e.problems[0] };
  if (!e.accepted) return { state: 'withdrawn', reason: 'Things have changed: they no longer want this deal.' };
  return { state: 'open' };
}

/** Offers on your desk this window. */
export function deskOffers(s: GameState): TradeOffer[] {
  return currentTalks(s)?.offers ?? [];
}

export function declineOffer(prev: GameState, id: string): GameState {
  const o = deskOffers(prev).find((x) => x.id === id);
  if (!o || o.status !== 'open') return prev;
  const s = structuredClone(prev);
  const x = s.talks.offers.find((y) => y.id === id)!;
  x.status = 'declined';
  s.talks.log.push(`Declined ${teamLabel(x.teamId, s.idx)}'s offer (${tradeLine(s, offerTrade(x))}).`);
  return s;
}

/** Accept an offer on your desk: the same deal as any other, with the same checks. */
export function acceptOffer(prev: GameState, id: string): DealResult {
  const o = deskOffers(prev).find((x) => x.id === id);
  if (!o || o.status !== 'open') return { state: prev, ok: false, message: 'That offer is no longer on the table.' };
  return applyTrade(prev, offerTrade(o));
}

// ---------------------------------------------------------------------------
// Opening and closing a window
// ---------------------------------------------------------------------------

/** A new window (or a new team): fresh talks and this window's offers (mutates a draft). */
export function syncTalks(s: GameState): void {
  if (s.phase !== 'offseason' && s.phase !== 'midseason') return;
  if (s.talks && s.talks.key === windowKey(s) && s.talks.teamId === s.teamId) return;
  s.talks = { key: windowKey(s), teamId: s.teamId, teams: {}, offers: [], log: [] };
  s.talks.offers = buildIncoming(s);
}

/** Keep the owner's mandate and the trade talks in step with the season and team (mutates). */
export function syncOffice(s: GameState): void {
  syncOwner(s);
  syncTalks(s);
}

/**
 * The window closes (mutates): players you were in talks for may be gone to a rival
 * bidder by the deadline (summer only, from the save seed, at the risk shown), and
 * the window's talks go into the season's moves. In the summer, terms not yet agreed
 * with the owner stand as offered.
 */
export function closeOffice(s: GameState): void {
  const tk = currentTalks(s);
  const summer = windowName(s) === 'summer';
  if (tk) {
    if (summer) {
      const ctx = marketContext(s);
      for (const [teamId, tt] of Object.entries(tk.teams)) {
        for (const id of tt.targets) {
          const rb = rivalBid(s, id, ctx);
          if (!rb || whereIs(s, STAR_BY_ID[id]) !== teamId) continue;
          if (hash('rivallost', s.career, s.idx, id) < rb.risk) {
            placeStar(s, id, rb.teamId);
            const line = `${STAR_BY_ID[id].name} went to ${teamLabel(rb.teamId, s.idx)} for about ${picksAndCap(rb.bid)} before you closed (${Math.round(rb.risk * 100)}% risk).`;
            tk.log.push(line);
            s.news.push(line);
          }
        }
      }
    }
    const teams = Object.entries(tk.teams);
    const talked = teams.filter(([, t]) => t.rounds > 0).length;
    const proposals = teams.reduce((a, [, t]) => a + t.rounds, 0);
    const counters = teams.reduce((a, [, t]) => a + t.countered, 0);
    const walked = teams.filter(([, t]) => t.walks > 0).map(([id]) => teamLabel(id, s.idx));
    const cold = teams.filter(([, t]) => t.cold).map(([id]) => teamLabel(id, s.idx));
    const took = tk.log.filter((l) => l.startsWith('Took their counter')).length;
    const accepted = tk.offers.filter((o) => o.status === 'accepted').length;
    const declined = tk.offers.filter((o) => o.status === 'declined').length;
    const parts: string[] = [];
    if (proposals) parts.push(`${proposals} ${proposals === 1 ? 'proposal' : 'proposals'} to ${talked} ${talked === 1 ? 'team' : 'teams'}, ${counters} ${counters === 1 ? 'counter' : 'counters'}${took ? ` (${took} taken)` : ''}`);
    if (walked.length) parts.push(`walked away from ${names(walked)}`);
    if (cold.length) parts.push(`${names(cold)} went cold`);
    if (tk.offers.length) parts.push(`${tk.offers.length} ${tk.offers.length === 1 ? 'offer' : 'offers'} on your desk (${accepted} accepted, ${declined} declined)`);
    if (parts.length) s.news.push(`${summer ? 'Summer' : 'Deadline'} talks: ${parts.join('; ')}.`);
  }
  if (summer && s.phase === 'offseason') {
    syncOwner(s);
    const m = currentMandate(s);
    if (m && !m.agreed) agreeInPlace(s);
  }
}
