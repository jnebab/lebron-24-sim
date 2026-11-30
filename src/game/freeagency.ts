/**
 * The free-agency board: stars whose deals ran out last season (you can bid before
 * they follow the league's own logic), a class of unnamed role players, your own
 * free agents (re-sign or let go), and the cap sheet that says what you can offer.
 *
 * The cap sheet is a readable model on top of the meters, not a real salary cap:
 * every contract counts as payroll units (max 3, near-max 2, mid-level 1, minimum
 * and rookie scale 0.5, LeBron 3, role players one unit per 15 depth). Under the
 * cap line you have room for a contract that fits; over it, the mid-level exception
 * (once a summer) and minimum deals; over the tax line, minimums only, and every
 * signing costs owner patience. Signing costs picks & cap (the "cap" half of the
 * meter), never dollars.
 *
 * Signing chance is a score for your offer against the rival suitors' pitches
 * (a softmax): money against his ask, your title odds with him, his age and what
 * he wants, market and recent titles, and LeBron's trust. Previews never touch the
 * save's rng; a submitted bid is resolved with it.
 */
import { FIRST_YEAR, TEAMS, actAt, teamLabel, type Landing } from './data';
import { officeClosed, prospectNow, prospectResignCost, resolveProspect } from './draft';
import { rngFor } from './engine';
import { MAX_COSTARS, addCostar, arrivalsFor, contractOf, contractYearsLeft, onRoster, prospectActive, resolveOwnFreeAgent, syncCast, walkTo, whereIs } from './league';
import { ageOf, dealLength, describeStar, hash, newDeal, resignCost, salaryTier, type Deal, type PlayerDesc, type StarProfile } from './players';
import { depthBuyCost, picksAndCap } from './prices';
import { benchAdd, depthSummary, makePlayer } from './bench';
import { currentRoster, projectSeason, type SeasonProjection } from './scouting';
import { STARS, STAR_BY_ID, starTrend, starValue, type Pos } from './stars';
import { MARKET_MIN, PAYROLL, extend, expiringCostars, extensionCost, marketContext, teamMode } from './trades';
import { budgetOverrun, chargeOverrun, type Overrun } from './owner';
import type { FaBid, FaRoom, GameState } from './types';
import { AUTO_ROTATION, roleResignFactor } from './rotation';
import { incumbentCoach } from './coach';

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Bids on other teams' free agents per summer (win or lose). */
export const MAX_BIDS = 3;
/** Minimum-salary role players per summer. */
export const MAX_MINIMUMS = 3;
export const CAP_LINE = 9;
export const TAX_LINE = 12;
export const LEBRON_UNITS = 3;
export const DEPTH_PER_UNIT = 15;
export const ROOKIE_UNITS = 0.5;

export type OfferTier = FaBid['tier'];
export type Pitch = FaBid['pitch'];
export const OFFER_TIERS: OfferTier[] = ['max', 'near-max', 'mid', 'min'];
export const PITCH_LABEL: Record<Pitch, string> = { costar: 'Co-star: the second option beside LeBron', starter: 'Starter: a defined role and minutes', sixth: 'Sixth man: a ring, off the bench' };
/** Picks & cap a signing costs, by tier (plus one per guaranteed year past three). */
export const SIGN_COST: Record<OfferTier, number> = { max: 14, 'near-max': 10, mid: 5, min: 1 };
const RANK: Record<OfferTier, number> = { min: 0, mid: 1, 'near-max': 2, max: 3 };
const BIG_MARKETS = ['LAL', 'NYK', 'MIA', 'LAC', 'GSW', 'CHI'];

export function openFa(s: GameState): void {
  s.fa = { idx: s.idx, teamId: s.teamId, bids: [], pending: [], signed: [], mle: false };
}

function room(s: GameState): FaRoom | null {
  return s.fa && s.fa.idx === s.idx && s.fa.teamId === s.teamId ? s.fa : null;
}

export interface FaStatus {
  open: boolean;
  reason?: string;
  bidsLeft: number;
}

export function faStatus(s: GameState): FaStatus {
  const r = room(s);
  const bidsLeft = Math.max(0, MAX_BIDS - (r?.bids.length ?? 0));
  if (!r) return { open: false, reason: s.phase === 'offseason' ? 'The free-agency board is not open.' : 'Free agency opens in July, after the season.', bidsLeft };
  const closed = officeClosed(s);
  if (closed) return { open: false, reason: closed, bidsLeft };
  return { open: true, bidsLeft };
}

// ---------------------------------------------------------------------------
// The cap sheet
// ---------------------------------------------------------------------------

export interface CapRow {
  label: string;
  detail: string;
  units: number;
}

export interface CapSheet {
  rows: CapRow[];
  payroll: number;
  cap: number;
  tax: number;
  /** Cap space, in units */
  room: number;
  status: 'room' | 'exceptions' | 'tax';
  statusLabel: string;
  /** Which offer tiers you can make right now, and how */
  can: Record<OfferTier, { ok: boolean; how: string }>;
}

function dealUnits(d: Deal): number {
  return d.rookie ? ROOKIE_UNITS : PAYROLL[d.tier];
}

export function capSheet(s: GameState, extraUnits = 0, extraLabel = 'This signing'): CapSheet {
  const rows: CapRow[] = [{ label: 'LeBron James', detail: 'Max', units: LEBRON_UNITS }];
  for (const c of s.costars) {
    const d = contractOf(s, c.id, s.idx);
    rows.push({ label: STAR_BY_ID[c.id].name, detail: `${d.rookie ? 'Rookie scale' : d.tier === 'near-max' ? 'Near-max' : d.tier === 'max' ? 'Max' : d.tier === 'min' ? 'Minimum' : 'Mid-level'}, through ${FIRST_YEAR + contractYearsLeft(s, c.id, s.idx) + s.idx}`, units: dealUnits(d) });
  }
  for (const p of s.prospects ?? []) {
    if (!prospectActive(p, s.idx) && p.deal.end < s.idx) continue;
    rows.push({ label: p.name, detail: p.deal.rookie ? 'Rookie scale' : 'Second contract', units: dealUnits(p.deal) });
  }
  const bench = depthSummary(s.depth, { players: s.bench?.length });
  rows.push({ label: 'Role players', detail: `${bench.players} on the bench · ${bench.word.toLowerCase()}, about ${bench.wins} wins · depth ${bench.depth}`, units: r1(s.depth / DEPTH_PER_UNIT) });
  if (extraUnits) rows.push({ label: extraLabel, detail: '', units: extraUnits });
  const payroll = r1(rows.reduce((a, r) => a + r.units, 0));
  const space = r1(Math.max(0, CAP_LINE - payroll));
  const status = payroll < CAP_LINE ? 'room' : payroll < TAX_LINE ? 'exceptions' : 'tax';
  const r = room(s);
  const mleLeft = !r?.mle;
  const can = {} as CapSheet['can'];
  for (const t of OFFER_TIERS) {
    const u = PAYROLL[t];
    if (t === 'min') can[t] = { ok: true, how: 'Minimum deals are always allowed' };
    else if (space >= u) can[t] = { ok: true, how: `Fits in your ${space} units of cap room` };
    else if (t === 'mid' && mleLeft && payroll < TAX_LINE) can[t] = { ok: true, how: 'The mid-level exception' };
    else if (t === 'mid' && payroll >= TAX_LINE) can[t] = { ok: false, how: 'Over the tax: minimum deals only' };
    else if (t === 'mid') can[t] = { ok: false, how: 'Mid-level exception already used this summer' };
    else can[t] = { ok: false, how: `Needs ${u} units of cap room; you have ${space}` };
  }
  const statusLabel = status === 'room' ? `Under the cap: ${space} units of room` : status === 'exceptions' ? `Over the cap: the mid-level exception${mleLeft ? '' : ' (used)'} and minimums` : 'Over the tax: minimums only, and the owner pays twice';
  return { rows, payroll, cap: CAP_LINE, tax: TAX_LINE, room: space, status, statusLabel, can };
}

// ---------------------------------------------------------------------------
// The pool
// ---------------------------------------------------------------------------

export interface FreeAgent {
  id: string;
  value: number;
  age: number;
  /** The tier he asks for */
  ask: OfferTier;
  /** The deal length he wants */
  years: number;
  /** Most years he will sign for */
  maxYears: number;
  /** His team last season */
  from: string;
  /** Where the league's own logic sends him if you do not sign him */
  dest: string;
  /** Bid already made on him this summer */
  bid?: FaBid;
}

/** Stars whose deals ran out last season and who are free to sign anywhere (restricted rookies excluded: their teams match). */
export function freeAgents(s: GameState): FreeAgent[] {
  const r = room(s);
  if (!r || s.idx === 0) return [];
  const out: FreeAgent[] = [];
  for (const st of STARS) {
    if (onRoster(s, st.id)) continue;
    const from = whereIs(s, st, s.idx - 1);
    const dest = whereIs(s, st, s.idx);
    if (!from || !dest || !TEAMS[from] || !TEAMS[dest] || dest === s.teamId || from === s.teamId) continue;
    if (contractYearsLeft(s, st.id, s.idx - 1) !== 1 || contractOf(s, st.id, s.idx - 1).rookie) continue;
    const value = starValue(st, s.idx);
    if (value < MARKET_MIN) continue;
    const desc = describeStar(st.id);
    const age = ageOf(desc, s.idx);
    out.push({ id: st.id, value, age, ask: salaryTier(value), years: dealLength(desc, s.idx), maxYears: age >= 33 ? 2 : age >= 30 ? 3 : 5, from, dest, bid: r.bids.find((b) => b.id === st.id) });
  }
  return out.sort((a, b) => b.value - a.value);
}

export interface Suitor {
  teamId: string;
  /** Pitch strength, 0-100 */
  strength: number;
  score: number;
  pitch: string;
}

/** The teams bidding against you: where the league's logic sends him, and one to three others. Deterministic. */
export function suitors(s: GameState, fa: FreeAgent): Suitor[] {
  const ctx = marketContext(s);
  const mk = (teamId: string, score: number, pitch: string): Suitor => ({ teamId, score: r1(score), strength: Math.round(Math.max(0, Math.min(100, score * 50))), pitch });
  const destMode = teamMode(s, fa.dest, ctx);
  const own = fa.dest === fa.from;
  const list = [
    mk(fa.dest, 1.3 + (destMode === 'contending' ? 0.4 : destMode === 'middle' ? 0.15 : 0) + (own ? 0.2 : 0), own ? `His own team can pay him the most, and ${destMode === 'contending' ? 'they are contending' : 'he knows the city'}.` : `The front-runner: ${destMode === 'contending' ? 'a contender with a role waiting' : 'cap room and a starring role'}.`),
  ];
  const others = Object.keys(TEAMS)
    .filter((t) => t !== s.teamId && t !== fa.dest)
    .map((t) => ({ t, k: hash('suit', s.career, s.idx, fa.id, t) - (teamMode(s, t, ctx) === 'contending' ? 0.25 : 0) }))
    .sort((a, b) => a.k - b.k);
  const n = 1 + Math.floor(hash('suitn', s.career, s.idx, fa.id) * 3);
  for (const { t } of others.slice(0, n)) {
    const mode = teamMode(s, t, ctx);
    const score = 0.1 + hash('suits', s.career, s.idx, fa.id, t) * 0.7 + (mode === 'contending' ? 0.35 : 0);
    list.push(mk(t, score, mode === 'contending' ? 'A contender selling a ring.' : mode === 'rebuilding' ? 'Cap space and the keys to the franchise.' : 'A fair offer and a starting job.'));
  }
  return list;
}

// ---------------------------------------------------------------------------
// Offers and signing chance
// ---------------------------------------------------------------------------

export interface Offer {
  id: string;
  tier: OfferTier;
  years: number;
  pitch: Pitch;
}

export interface ChancePart {
  label: string;
  delta: number;
  note: string;
}

export interface Chance {
  chance: number;
  parts: ChancePart[];
  rivals: Suitor[];
  problems: string[];
  cost: number;
  patience: number;
  patienceWhy: string[];
  trust: number;
  trustWhy: string[];
  titleNow: number;
  titleWith: number;
  winsNow: number;
  winsWith: number;
  /** The signing against the owner's mandate budget (its patience is included above) */
  budget?: Overrun;
}

const projCache = new Map<string, SeasonProjection>();
const TRIALS = 120;

/** projectSeason with a small cache: the same roster in the same state is asked about many times on the board. */
export function cachedProjection(s: GameState, costars: string[], depth: number): SeasonProjection {
  const key = [s.career, s.idx, s.teamId, s.trust, s.wear, s.workload, JSON.stringify(s.mods), s.coach?.id, JSON.stringify(s.rotation), JSON.stringify(s.minutes), JSON.stringify(s.starTeams), costars.join(','), depth, (s.prospects ?? []).map((p) => p.id + p.deal.end).join(',')].join('|');
  let hit = projCache.get(key);
  if (!hit) {
    if (projCache.size > 400) projCache.clear();
    hit = projectSeason(s, { costars, depth }, TRIALS);
    projCache.set(key, hit);
  }
  return hit;
}

/** Signing chance for an offer, with every reason that moves it. Never touches the save's rng. */
export function signingChance(s: GameState, offer: Offer): Chance {
  const fa = freeAgents(s).find((x) => x.id === offer.id);
  const problems: string[] = [];
  const st = STAR_BY_ID[offer.id];
  const status = faStatus(s);
  if (!status.open) problems.push(status.reason ?? 'The board is closed.');
  if (!fa) problems.push(`${st?.name ?? offer.id} is not a free agent this summer.`);
  if (!fa || !st) return { chance: 0, parts: [], rivals: [], problems, cost: 0, patience: 0, patienceWhy: [], trust: 0, trustWhy: [], titleNow: 0, titleWith: 0, winsNow: 0, winsWith: 0 };
  if (fa.bid) problems.push(`You already made ${st.name} an offer this summer.`);
  else if (status.bidsLeft <= 0) problems.push(`You have made ${MAX_BIDS} offers this summer.`);
  if (s.costars.length >= MAX_COSTARS) problems.push(`The roster holds ${MAX_COSTARS} co-stars: trade one first.`);
  const sheet = capSheet(s);
  if (!sheet.can[offer.tier].ok) problems.push(sheet.can[offer.tier].how + '.');
  if (offer.tier === 'min' && fa.age < 33) problems.push('Only a veteran chasing a ring would take the minimum.');
  if (offer.years < 1 || offer.years > fa.maxYears) problems.push(`He will sign for 1 to ${fa.maxYears} years.`);
  const cost = SIGN_COST[offer.tier] + Math.max(0, offer.years - 3);
  if (cost > s.assets) problems.push(`This deal costs ${picksAndCap(cost)}; you have ${s.assets}.`);

  const now = cachedProjection(s, s.costars.map((c) => c.id), s.depth);
  const withHim = s.costars.length < MAX_COSTARS ? cachedProjection(s, [...s.costars.map((c) => c.id), offer.id], s.depth) : now;

  const parts: ChancePart[] = [];
  const add = (label: string, delta: number, note: string) => parts.push({ label, delta: r1(delta), note });
  const age = fa.age;
  // A ring-chaser is a veteran past his prime: a star still at his best wants to be paid like one.
  const vet = age >= 31 && (starTrend(st, s.idx) === 'Fading' || fa.value < 12);
  const young = age <= 26;
  const d = RANK[offer.tier] - RANK[fa.ask];
  const moneyW = vet ? 0.6 : young ? 1.3 : 1;
  add('Money', moneyW * (d >= 0 ? 0.9 + 0.15 * d : 0.9 + 1.4 * d), d === 0 ? `Meets his ask (${fa.ask === 'near-max' ? 'near-max' : fa.ask === 'mid' ? 'mid-level' : fa.ask}).` : d < 0 ? `Below his ask of ${fa.ask === 'near-max' ? 'near-max' : fa.ask === 'mid' ? 'mid-level' : fa.ask}${vet ? ', but at his age the money matters less' : young ? ': young stars want to be paid' : ''}.` : 'More than he asked for.');
  const yearsDelta = offer.years === fa.years ? 0.1 : age >= 30 && offer.years > fa.years ? 0.15 : -0.2 * Math.abs(offer.years - fa.years);
  add('Years', yearsDelta, offer.years === fa.years ? `The ${fa.years}-year deal he wants.` : age >= 30 && offer.years > fa.years ? 'Extra guaranteed years: security at his age.' : `He wants ${fa.years} ${fa.years === 1 ? 'year' : 'years'}.`);
  const tw = vet ? 2 : young ? 0.7 : 1;
  add('Your title odds', Math.min(0.8, (withHim.titleOdds - 0.15) * 2.5 * tw), `${Math.round(withHim.titleOdds * 100)}% with him${vet ? ': a veteran chasing a ring weighs this twice' : young ? ': at his age, money and a role come first' : ''}.`);
  const role = { costar: young ? 0.4 : vet ? 0 : 0.25, starter: young ? 0 : 0.1, sixth: young ? -0.8 : vet ? (withHim.titleOdds >= 0.25 ? 0.25 : -0.2) : -0.4 }[offer.pitch];
  add('Role', role, offer.pitch === 'sixth' ? (young ? 'A young star will not come off the bench.' : vet ? (withHim.titleOdds >= 0.25 ? 'A ring off the bench appeals at his age.' : 'Off the bench, for a team that is not a favourite.') : 'He expects to start.') : offer.pitch === 'costar' ? (young ? 'He wants a real role: second option beside LeBron.' : 'A big role is welcome.') : 'A clear role and minutes.');
  const recent = s.history.slice(-3).filter((h) => h.teamId === s.teamId && h.playoff === 5).length;
  const last = s.history[s.history.length - 1];
  let market = (BIG_MARKETS.includes(s.teamId) ? 0.25 : 0) + Math.min(0.2, recent * 0.1) + (last && last.teamId === s.teamId && last.playoff === 0 ? -0.2 : 0);
  market = r1(market);
  add('Market and history', market, [BIG_MARKETS.includes(s.teamId) ? 'A big market' : 'A smaller market', recent ? `${recent} recent ${recent === 1 ? 'title' : 'titles'}` : '', last?.playoff === 0 && last.teamId === s.teamId ? 'missed the playoffs last spring' : ''].filter(Boolean).join('; ') + '.');
  add('LeBron', ((s.trust - 50) / 50) * 0.7, s.trust >= 60 ? 'A happy LeBron recruits: he calls him himself.' : s.trust < 40 ? 'Word is out that LeBron is unhappy with the front office.' : 'LeBron makes a call, without much enthusiasm.');
  const score = parts.reduce((a, p) => a + p.delta, 0);
  const rivals = suitors(s, fa);
  const denom = Math.exp(score) + rivals.reduce((a, r) => a + Math.exp(r.score), 0);
  const chance = Math.max(0.02, Math.min(0.95, Math.exp(score) / denom));

  // What the signing does to the owner and to LeBron.
  const after = capSheet(s, PAYROLL[offer.tier], st.name);
  let patience = 0;
  const patienceWhy: string[] = [];
  if (after.payroll > TAX_LINE) {
    patience -= 2 * Math.ceil(after.payroll - TAX_LINE);
    patienceWhy.push(`Payroll ${after.payroll} units, over the tax line of ${TAX_LINE}: the owner pays for every unit twice.`);
  } else if (after.payroll > CAP_LINE) patienceWhy.push(`Payroll ${after.payroll} units: over the cap, under the tax. The owner signs off.`);
  else patienceWhy.push(`Payroll ${after.payroll} units, under the cap: the owner barely notices.`);
  if (age >= 32 && offer.years >= 3 && RANK[offer.tier] >= 2) {
    patience -= 2;
    patienceWhy.push('A big contract into his mid-thirties: the owner worries about the last years.');
  }
  const budget = budgetOverrun(s, sheet.payroll, after.payroll);
  if (budget.patience) patience += budget.patience;
  if (budget.line) patienceWhy.push(budget.line);
  let trust = 0;
  const trustWhy: string[] = [];
  if (s.want === offer.id) {
    trust += 8;
    trustWhy.push(`He asked for ${st.name} by name.`);
  } else if (actAt(s.idx).n >= 2 && fa.value >= 12) {
    trust += 3;
    trustWhy.push(`A real star beside him in his title window.`);
  } else if (fa.value >= 10) {
    trust += 1;
    trustWhy.push('More help is always welcome.');
  }
  return { chance, parts, rivals, problems, cost, patience, patienceWhy, trust, trustWhy, titleNow: now.titleOdds, titleWith: withHim.titleOdds, winsNow: now.wins, winsWith: withHim.wins, budget };
}

export interface FaResult {
  state: GameState;
  ok: boolean;
  /** For bids: whether he signed */
  signed?: boolean;
  message: string;
}

const fail = (s: GameState, message: string): FaResult => ({ state: s, ok: false, message });

/** Make the offer. This is a real decision: the save's rng decides it, once. */
export function submitBid(prev: GameState, offer: Offer): FaResult {
  const c = signingChance(prev, offer);
  if (c.problems.length) return fail(prev, c.problems[0]);
  const fa = freeAgents(prev).find((x) => x.id === offer.id)!;
  const s = structuredClone(prev);
  const roll = rngFor(s)();
  const signed = roll < c.chance;
  const st = STAR_BY_ID[offer.id];
  s.fa!.bids.push({ ...offer, chance: r1(c.chance * 100) / 100, signed, went: signed ? undefined : fa.dest });
  let line: string;
  if (signed) {
    s.assets = clamp(s.assets - c.cost);
    s.patience = clamp(s.patience + c.patience);
    if (c.budget?.patience && s.owner) s.owner.overrun += -c.budget.patience;
    s.trust = clamp(s.trust + c.trust);
    if (s.want === offer.id) s.flags.push(`asked:${offer.id}`);
    s.contracts[offer.id] = { start: s.idx, end: s.idx + offer.years - 1, tier: offer.tier };
    addCostar(s, st, '');
    s.news.pop();
    line = `Signed ${st.name} in free agency: ${offer.tier === 'near-max' ? 'near-max' : offer.tier === 'mid' ? 'mid-level' : offer.tier === 'min' ? 'minimum' : 'max'}, ${offer.years} ${offer.years === 1 ? 'year' : 'years'}, for ${picksAndCap(c.cost)}.`;
  } else {
    line = `${st.name} turned down your offer (${Math.round(c.chance * 100)}% chance) and signed with ${teamLabel(fa.dest, s.idx)}.`;
  }
  s.news.push(line);
  syncCast(s);
  return { state: s, ok: true, signed, message: line };
}

// ---------------------------------------------------------------------------
// Role players
// ---------------------------------------------------------------------------

export interface RolePlayer {
  id: string;
  desc: PlayerDesc;
  archetype: string;
  age: number;
  /** Depth he adds */
  value: number;
  kind: 'mle' | 'min';
  ask: number;
  signed: boolean;
}

const ROLE_TYPES: [string, Pos, Partial<StarProfile>][] = [
  ['Spot-up shooter', 'SG', { shooting: 8, creation: 3, defence: 4, ballNeed: 2 }],
  ['Backup point guard', 'PG', { shooting: 6, creation: 6, defence: 4, ballNeed: 6 }],
  ['Defensive wing', 'SF', { shooting: 5, creation: 3, defence: 7, ballNeed: 2 }],
  ['Backup centre', 'C', { shooting: 2, creation: 2, defence: 6, rim: 7, rebounding: 8, ballNeed: 2 }],
  ['Energy forward', 'PF', { shooting: 4, creation: 3, defence: 6, rim: 5, rebounding: 7, ballNeed: 2 }],
  ['Veteran combo guard', 'SG', { shooting: 7, creation: 5, defence: 4, ballNeed: 5 }],
];

/** This summer's unnamed role players: two mid-level types and four minimum types. */
export function rolePlayers(s: GameState): RolePlayer[] {
  const r = room(s);
  return Array.from({ length: 6 }, (_, k) => {
    const h = (x: string) => hash('role', s.career, s.idx, k, x);
    const [archetype, pos, g] = ROLE_TYPES[Math.floor(h('t') * ROLE_TYPES.length)];
    const kind: RolePlayer['kind'] = k < 2 ? 'mle' : 'min';
    const value = kind === 'mle' ? 4 + Math.floor(h('v') * 4) : 2 + Math.floor(h('v') * 2);
    const age = 24 + Math.floor(h('a') * 12);
    const id = `r${s.idx}-${k}`;
    const profile: StarProfile = { shooting: 5, creation: 4, defence: 5, rim: 3, rebounding: 5, durability: 5 + Math.floor(h('d') * 4), ballNeed: 3, archetype, ...g };
    const desc: PlayerDesc = { id, name: `${archetype}, ${age}`, pos, born: FIRST_YEAR + s.idx - age, from: s.idx - 2, to: s.idx + 1, peak: value, first: s.idx - 4, last: s.idx + 4, profile };
    return { id, desc, archetype, age, value, kind, ask: Math.max(1, depthBuyCost(value, false) - (age >= 32 ? 1 : 0)), signed: !!r?.signed.includes(id) };
  });
}

export function roleProblems(s: GameState, p: RolePlayer): string[] {
  const out: string[] = [];
  const st = faStatus(s);
  if (!st.open) out.push(st.reason ?? 'The board is closed.');
  if (p.signed) out.push('Already signed.');
  const r = room(s);
  const sheet = capSheet(s);
  if (p.kind === 'mle') {
    if (r?.mle) out.push('The mid-level exception is used for this summer.');
    else if (sheet.payroll >= TAX_LINE) out.push('Over the tax: minimum deals only.');
  } else if ((r?.signed.filter((id) => rolePlayers(s).find((x) => x.id === id)?.kind === 'min').length ?? 0) >= MAX_MINIMUMS) out.push(`${MAX_MINIMUMS} minimum deals is the limit for a summer.`);
  if (p.ask > s.assets) out.push(`He costs ${picksAndCap(p.ask)}; you have ${s.assets}.`);
  return out;
}

/** A role player against the owner's mandate budget (his depth counts one unit per 15). */
export function roleOverrun(s: GameState, p: RolePlayer): Overrun {
  return budgetOverrun(s, capSheet(s).payroll, capSheet(s, r1(p.value / DEPTH_PER_UNIT)).payroll);
}

export function signRolePlayer(prev: GameState, id: string): FaResult {
  const p = rolePlayers(prev).find((x) => x.id === id);
  if (!p) return fail(prev, 'Not on the board.');
  const problems = roleProblems(prev, p);
  if (problems.length) return fail(prev, problems[0]);
  const s = structuredClone(prev);
  const over = capSheet(s).payroll >= TAX_LINE;
  chargeOverrun(s, roleOverrun(prev, p));
  s.assets = clamp(s.assets - p.ask);
  const was = s.depth;
  s.depth = clamp(s.depth + p.value);
  // He joins the bench as the board showed him: archetype, age, position and grades.
  const g = p.desc.profile;
  const v = Math.round(s.depth) - Math.round(was);
  if (v > 0)
    benchAdd(s, [makePlayer({ key: [s.career, s.idx, 'fa', id], idx: s.idx, value: v, how: p.kind === 'mle' ? 'signed' : 'minimum', label: p.archetype, age: p.age, pos: p.desc.pos, grades: { shooting: g.shooting, creation: g.creation, defence: g.defence, rim: g.rim, rebounding: g.rebounding, durability: g.durability, ballNeed: g.ballNeed }, tier: p.kind === 'mle' ? 'mid' : 'min', id })], { key: `fa:${id}`, cause: 'signing' });
  if (over) s.patience = clamp(s.patience - 1);
  s.fa!.signed.push(id);
  if (p.kind === 'mle') s.fa!.mle = true;
  const line = `Signed ${/^[aeiou]/i.test(p.archetype) ? 'an' : 'a'} ${p.archetype.toLowerCase()} (${p.age}) ${p.kind === 'mle' ? 'with the mid-level exception' : 'to a minimum deal'}: +${p.value} depth for ${picksAndCap(p.ask)}.`;
  s.news.push(line);
  syncCast(s);
  return { state: s, ok: true, message: line };
}

// ---------------------------------------------------------------------------
// Your own free agents
// ---------------------------------------------------------------------------

export interface OwnFreeAgent {
  id: string;
  kind: 'costar' | 'prospect';
  name: string;
  value: number;
  nextValue: number;
  age: number;
  cost: number;
  deal: Deal;
  /** Where he signs if you let him go */
  walksTo: string | null;
}

export function ownFreeAgents(s: GameState): OwnFreeAgent[] {
  const r = room(s);
  if (!r) return [];
  const out: OwnFreeAgent[] = [];
  for (const id of r.pending) {
    if (onRoster(s, id)) {
      const p = describeStar(id);
      out.push({ id, kind: 'costar', name: p.name, value: starValue(p, s.idx), nextValue: starValue(p, s.idx + 1), age: ageOf(p, s.idx), cost: Math.round(resignCost(p, s.idx, false) * roleResignFactor(s, id)), deal: newDeal(p, s.idx), walksTo: walkTo(s, id) });
      continue;
    }
    const pr = s.prospects.find((x) => x.id === id);
    if (!pr) continue;
    const now = prospectNow(pr, s.idx);
    out.push({ id, kind: 'prospect', name: pr.name, value: now.value, nextValue: prospectNow(pr, s.idx + 1).value, age: ageOf(now.desc, s.idx), cost: prospectResignCost(s, pr), deal: newDeal(now.desc, s.idx), walksTo: pr.star ? walkTo(s, pr.star) : null });
  }
  return out;
}

/** Re-sign (keep = true) or let go one of your own free agents. */
export function decideOwn(prev: GameState, id: string, keep: boolean): FaResult {
  const st = faStatus(prev);
  if (!st.open) return fail(prev, st.reason ?? 'The board is closed.');
  const own = ownFreeAgents(prev).find((x) => x.id === id);
  if (!own) return fail(prev, 'He is not waiting on a decision.');
  if (keep && own.cost > prev.assets) return fail(prev, `Re-signing him costs ${picksAndCap(own.cost)}; you have ${prev.assets}.`);
  const s = structuredClone(prev);
  if (own.kind === 'costar') resolveOwnFreeAgent(s, id, keep);
  else resolveProspect(s, id, keep);
  syncCast(s);
  return { state: s, ok: true, message: s.news[s.news.length - 1] };
}

/** Co-stars in the final year of their deals (the Trade Desk's extension, shown here too). */
export function extendable(s: GameState): { id: string; cost: number }[] {
  return expiringCostars(s).map((id) => ({ id, cost: extensionCost(s, id) }));
}

export { extend };

/** The season starts: anything left undecided follows the July default (mutates the draft state). */
export function closeFreeAgency(s: GameState): void {
  const r = room(s);
  if (!r) return;
  for (const id of [...r.pending]) {
    if (onRoster(s, id)) resolveOwnFreeAgent(s, id, true);
    else {
      const p = s.prospects.find((x) => x.id === id);
      resolveProspect(s, id, !!p && prospectNow(p, s.idx).value >= 4);
    }
  }
  r.pending = [];
  syncCast(s);
}

// ---------------------------------------------------------------------------
// His own free agency: a scouting view of each destination
// ---------------------------------------------------------------------------

export interface LandingView {
  teamId: string;
  arrivals: string[];
  depth: number;
  assets: number;
  cast: number;
  season: SeasonProjection;
}

/** What he would walk into at a destination: its stars, depth and picks, and the coming season there. Read-only. */
export function landingView(s: GameState, d: Landing, trials = 200): LandingView {
  // Its own head coach and an auto rotation are waiting there.
  const h: GameState = { ...s, teamId: d.teamId, costars: [], prospects: [], starTeams: { ...s.starTeams }, coach: incumbentCoach(s.career, d.teamId, s.idx), rotation: { ...AUTO_ROTATION, roles: {} } };
  for (const c of s.costars) h.starTeams[c.id] = s.teamId;
  const arrivals = arrivalsFor(h, d.teamId).map((x) => x.id);
  const season = projectSeason(h, { costars: arrivals, depth: d.depth }, trials);
  return { teamId: d.teamId, arrivals, depth: d.depth, assets: d.assets, cast: season.cast, season };
}

/** The same view of staying put. */
export function stayView(s: GameState, trials = 200): LandingView {
  const season = projectSeason(s, currentRoster(s), trials);
  return { teamId: s.teamId, arrivals: s.costars.map((c) => c.id), depth: s.depth, assets: s.assets, cast: s.cast, season };
}

