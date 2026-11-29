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
import { MAX_COSTARS, addCostar, contractOf, contractYearsLeft, names, onRoster, placeStar, rivalField, syncCast, whereIs, youthAt, type Rival } from './league';
import { ageOf, describeStar, hash, newDeal, resignCost, valueAt, type Tier } from './players';
import { currentRoster, outlook, projectSeason, rosterFitsFor, scoutingCard, type OutlookYear, type Roster, type SeasonProjection } from './scouting';
import { STARS, STAR_BY_ID, starValue } from './stars';
import { depthBuyCost, depthSellValue, picksAndCap } from './prices';
import type { GameState } from './types';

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
    const fit = rosterFitsFor(st.id, mine, s.idx);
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
  if (t.assets > s.assets) p.push(`You have ${picksAndCap(s.assets)}, not ${t.assets}.`);
  if (t.depth > s.depth) p.push(`You have ${s.depth} depth, not ${t.depth}.`);
  if (s.costars.length - t.give.length + t.get.length > MAX_COSTARS) p.push(`The roster holds ${MAX_COSTARS} co-stars: send one back or pick fewer.`);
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
  let offered = Math.max(0, t.assets) * pref.assets + Math.max(0, t.depth) * pref.depth;
  for (const id of t.give) {
    const x = valueTo(s, id, t.teamId, ctx, needsRelief);
    offered += x.value * PLAYER_BACK;
    reasons.push(...x.notes);
  }
  if (t.give.length === 0 && t.assets === 0 && t.depth > 0 && mode !== 'contending') reasons.push('Role players alone do little for them.');
  statuses.forEach((x, i) => reasons.push(`${STAR_BY_ID[t.get[i]].name}: ${x.reason}`));
  const ask = t.get.reduce((a, id) => a + askingPrice(s, id, ctx), 0) + Math.max(0, -t.assets) + Math.max(0, -t.depth) / DEPTH_BACK;
  offered = Math.round(offered);
  const interest = ask > 0 ? offered / ask : offered > 0 ? 2 : 0;
  const accepted = interest >= 1;
  let close: string | undefined;
  if (!accepted) {
    const gap = ask - offered;
    const freeAssets = s.assets - Math.max(0, t.assets);
    const freeDepth = s.depth - Math.max(0, t.depth);
    const needAssets = Math.ceil(gap / pref.assets);
    const needDepth = Math.ceil(gap / pref.depth);
    if (needAssets <= freeAssets) close = `Add ${picksAndCap(needAssets)} to get it done.`;
    else if (needDepth <= freeDepth) close = `Add ${needDepth} depth (role players) to get it done.`;
    else if (freeAssets + freeDepth > 0 && freeAssets * pref.assets + freeDepth * pref.depth >= gap) close = `Add your remaining picks & cap and some depth to get it done.`;
    else close = s.costars.length > t.give.length ? 'Only a co-star going the other way could close this gap.' : 'You do not have enough to close this gap.';
  }
  return { valid: problems.length === 0, problems, ask: Math.round(ask), offered, interest, accepted, reasons, close, perAsset: pref.assets, perDepth: pref.depth };
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

export interface Reaction {
  trust: number;
  trustWhy: string[];
  patience: number;
  patienceWhy: string[];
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
  if (castAfter !== undefined && act >= 2 && castAfter < s.cast - 4) {
    trust -= 3;
    trustWhy.push('He sees the team getting worse in the middle of his prime.');
  }
  trust = Math.max(-10, Math.min(10, trust));
  const before = payroll(s, s.costars.map((c) => c.id));
  const afterIds = [...s.costars.map((c) => c.id).filter((id) => !t.give.includes(id)), ...t.get];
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
  return { trust, trustWhy, patience, patienceWhy };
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
    costars: [...s.costars.map((c) => c.id).filter((id) => !t.give.includes(id)), ...t.get],
    depth: Math.max(0, Math.min(100, s.depth - t.depth)),
    moves,
  };
}

function describe(s: GameState, t: Trade): string {
  const team = teamLabel(t.teamId, s.idx);
  const parts: string[] = [];
  if (t.give.length) parts.push(names(t.give.map((id) => STAR_BY_ID[id].name)));
  if (t.assets > 0) parts.push(`${picksAndCap(t.assets)}`);
  if (t.depth > 0) parts.push(`${t.depth} depth`);
  const back: string[] = [];
  if (t.get.length) back.push(names(t.get.map((id) => STAR_BY_ID[id].name)));
  if (t.assets < 0) back.push(`${picksAndCap(-t.assets)}`);
  if (t.depth < 0) back.push(`${-t.depth} depth in role players`);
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
  for (const id of t.give) {
    s.costars = s.costars.filter((c) => c.id !== id);
    placeStar(s, id, t.teamId);
  }
  for (const id of t.get) {
    addCostar(s, STAR_BY_ID[id], '');
    s.news.pop();
    if (s.want === id) s.flags.push(`asked:${id}`);
  }
  s.trust = clamp(s.trust + r.trust);
  s.patience = clamp(s.patience + r.patience);
  const line = describe(prev, t);
  s.news.push(line);
  recordDeal(s, t.get);
  syncCast(s);
  return { state: s, ok: true, message: line };
}

export function projectCast(s: GameState, r: Roster): number {
  const fits = rosterFitsAll(r.costars, s.idx);
  return Math.round(Math.max(0, Math.min(100, r.depth + (r.youth ?? youthAt(s, s.idx)) + r.costars.reduce((a, id) => a + valueAt(STAR_BY_ID[id], s.idx) * fits[id], 0))));
}

function rosterFitsAll(ids: string[], idx: number): Record<string, number> {
  return Object.fromEntries(ids.map((id) => [id, rosterFitsFor(id, ids, idx).mult]));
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

/** Buy (points > 0) or sell (points < 0) role players. Counts as one of the window's deals. */
export function depthDeal(prev: GameState, points: number): DealResult {
  const win = windowStatus(prev);
  if (!win.open) return { state: prev, ok: false, message: win.reason ?? 'The desk is closed.' };
  const deadline = win.name === 'deadline';
  const s = structuredClone(prev);
  if (points > 0) {
    const cost = depthBuyCost(points, deadline);
    if (cost > s.assets) return { state: prev, ok: false, message: `That costs ${picksAndCap(cost)}; you have ${s.assets}.` };
    s.assets = clamp(s.assets - cost);
    s.depth = clamp(s.depth + points);
    s.news.push(`Added ${points} depth in role players for ${picksAndCap(cost)}.`);
  } else if (points < 0) {
    const n = Math.min(-points, s.depth);
    const gain = depthSellValue(n, deadline);
    s.depth = clamp(s.depth - n);
    s.assets = clamp(s.assets + gain);
    if (actAt(s.idx).n >= 2) s.trust = clamp(s.trust - 2);
    s.news.push(`Moved ${n} depth in role players for ${picksAndCap(gain)}.`);
  } else return { state: prev, ok: false, message: 'Nothing to do.' };
  recordDeal(s, []);
  syncCast(s);
  return { state: s, ok: true, message: s.news[s.news.length - 1] };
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
  return { roster: r, cast: projectCast(s, r), fits: rosterFitsAll(r.costars, s.idx), season: projectSeason(s, r, trials), outlook: outlook(s, r, 3) };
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
