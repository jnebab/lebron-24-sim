/**
 * The rotation and LeBron's minutes plan: who starts, who comes off the bench, who
 * closes, how much of the offence runs through LeBron, and how hard he plays. Plus
 * "the floor": the supporting cast as this coach and this rotation actually use it.
 *
 * The auto rotation (every co-star starts, a shared offence, balanced closing,
 * prospects behind the rotation) and a balanced, average coach change nothing: the
 * floor cast is then exactly the cast meter. Every effect is small and bounded.
 *
 * Pure functions of GameState. Every number is the game's own model estimate.
 */
import { SYSTEMS, coachEffects, systemMod } from './coach';
import { PPG_CURVE, seasonLength } from './data';
import { availabilityPlan, expectedWins82 } from './engine';
import { YOUTH_SHARE, contractOf, prospectActive, prospectDesc, rosterFits, starsContribution, youthAt } from './league';
import { NEUTRAL_FIT, ageOf, describeStar, lebronProfile, type Fit, type FitMod, type FitPart } from './players';
import { STAR_BY_ID, starValue } from './stars';
import type { Closing, Coach, GameState, MinutesPlan, Role, Rotation, Usage, Workload } from './types';

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

export const AUTO_ROTATION: Rotation = { auto: true, roles: {}, closing: 'balanced', usage: 'shared', bench: '' };

export const ROLE_LABEL: Record<Role, string> = { starter: 'Starter', sixth: 'Sixth man', reserve: 'Reserve' };
export const USAGE_LABEL: Record<Usage, string> = { lebron: 'LeBron-heavy', shared: 'Shared', costar: 'Co-star-led' };
export const CLOSING_LABEL: Record<Closing, string> = { offence: 'Offence', balanced: 'Balanced', defence: 'Defence' };

/** Share of a starter's minutes a co-star plays in each role. */
export const ROLE_MINUTES: Record<Role, number> = { starter: 1, sixth: 0.92, reserve: 0.6 };
/** A role's multiplier on his ball-dominance overlap: a sixth man runs the second unit, a reserve barely shares the floor with LeBron. */
export const ROLE_OVERLAP: Record<Role, number> = { starter: 1, sixth: 0.25, reserve: 0 };
/** Share of a prospect's value that reaches the floor in each role (reserve is today's default). */
export const PROSPECT_SHARE: Record<Role, number> = { starter: 0.42, sixth: 0.3, reserve: 0.2 /* = league YOUTH_SHARE (a literal: league imports this module) */ };
/** Rookie mistakes: regular-season wins (82-game scale) per prospect in each role. */
export const PROSPECT_COST: Record<Role, number> = { starter: -0.8, sixth: -0.2, reserve: 0 };
/** Extra peak value a generated prospect gains over a summer from playing in each role. */
export const PROSPECT_GROWTH: Record<Role, number> = { starter: 0.6, sixth: 0.3, reserve: 0 };

/** A prospect good enough to be given a role (others stay behind the rotation). */
export const READY_VALUE = 3;

export function readyProspects(s: GameState): string[] {
  return (s.prospects ?? []).filter((p) => prospectActive(p, s.idx) && starValue(prospectDesc(p), s.idx) >= READY_VALUE).map((p) => p.id);
}

const isCostar = (s: GameState, id: string) => s.costars.some((c) => c.id === id);
const isProspect = (s: GameState, id: string) => (s.prospects ?? []).some((p) => p.id === id);

/** His role in a rotation (auto, or anyone not set: co-stars start, prospects sit behind the rotation). A star who is not a prospect counts as a co-star (a trade target is previewed as one). */
export function roleOf(s: GameState, id: string, rot: Rotation = s.rotation ?? AUTO_ROTATION): Role {
  const auto: Role = isCostar(s, id) || !isProspect(s, id) ? 'starter' : 'reserve';
  if (rot.auto) return auto;
  if (isProspect(s, id) && !readyProspects(s).includes(id)) return 'reserve';
  return rot.roles[id] ?? auto;
}

// ---------------------------------------------------------------------------
// Role satisfaction
// ---------------------------------------------------------------------------

export type Mood = 'content' | 'wants more' | 'unhappy';

/** The role a co-star expects, from his value, age and contract. */
export function expectedRole(s: GameState, id: string): Role {
  const v = starValue(STAR_BY_ID[id], s.idx);
  const age = ageOf(describeStar(id), s.idx);
  const tier = contractOf(s, id, s.idx).tier;
  if ((v >= 9 || tier === 'max' || tier === 'near-max') && age < 33) return 'starter';
  if (v >= 5) return 'sixth';
  return 'reserve';
}

const RANK: Record<Role, number> = { starter: 2, sixth: 1, reserve: 0 };

export interface MoodView {
  mood: Mood;
  score: number;
  why: string[];
}

/** How a co-star feels about his role: content, wants more, or unhappy. */
export function moodOf(s: GameState, id: string, rot: Rotation = s.rotation ?? AUTO_ROTATION): MoodView {
  const why: string[] = [];
  let score = 0;
  const role = roleOf(s, id, rot);
  const want = expectedRole(s, id);
  const gap = RANK[want] - RANK[role];
  if (gap > 0) {
    score -= gap;
    why.push(`Expects to be a ${ROLE_LABEL[want].toLowerCase()}; he is a ${ROLE_LABEL[role].toLowerCase()}`);
  }
  const g = describeStar(id).profile;
  if (!rot.auto && rot.usage === 'lebron' && g.ballNeed >= 8 && role !== 'reserve') {
    score -= 1;
    why.push('A ball-dominant player standing in the corner');
  }
  if (!rot.auto && rot.usage === 'costar' && g.ballNeed >= 7 && role !== 'reserve') {
    score += 1;
    why.push('Gets the ball more');
  }
  if (!rot.auto && rot.bench === id && role !== 'reserve') {
    score += 1;
    why.push('Runs the second unit');
  }
  score = Math.max(-2, Math.min(1, score));
  return { mood: score >= 0 ? 'content' : score === -1 ? 'wants more' : 'unhappy', score, why };
}

/** Fit lost on the floor to a co-star's mood. */
export const MOOD_FIT: Record<Mood, number> = { content: 0, 'wants more': -0.03, unhappy: -0.08 };
/** Multiplier on what he asks to re-sign. */
export const MOOD_RESIGN: Record<Mood, number> = { content: 1, 'wants more': 1.2, unhappy: 1.5 };

/**
 * Re-sign pricing hook (used by the free-agency board and the July default): a
 * co-star unhappy with his role last season asks for more to stay.
 */
export function roleResignFactor(s: GameState, id: string): number {
  if (!s.rotation || !isCostar(s, id)) return 1;
  return MOOD_RESIGN[moodOf(s, id).mood];
}

// ---------------------------------------------------------------------------
// The floor: the fit modifier and the cast as the coach and rotation use them
// ---------------------------------------------------------------------------

const USAGE_OVERLAP: Record<Usage, number> = { lebron: 1.35, shared: 1, costar: 0.6 };

/** The co-star the system builds around (highest value). */
function bestOf(ids: string[], idx: number): string | undefined {
  return [...ids].sort((a, b) => starValue(STAR_BY_ID[b], idx) - starValue(STAR_BY_ID[a], idx))[0];
}

/**
 * The fit modifier on the floor: the coach's system re-weights the fit, roles set
 * minutes and ball-dominance overlap, usage sharpens or softens overlap, and mood
 * costs a little. With a balanced coach and the auto rotation it is neutral.
 */
export function floorMod(s: GameState, ids: string[] = s.costars.map((c) => c.id), coach: Coach = s.coach, rot: Rotation = s.rotation ?? AUTO_ROTATION): FitMod {
  const young = ids.filter((id) => ageOf(describeStar(id), s.idx) <= 24);
  const base = coach ? systemMod(coach.system, bestOf(ids, s.idx), young) : { weights: { ...NEUTRAL_FIT.weights } };
  const sys = coach ? coachEffects(coach) : null;
  const mod: FitMod = { weights: { ...base.weights }, overlap: { ...(base.overlap ?? {}) }, extra: { ...(base.extra ?? {}) }, minutes: {}, depth: coach ? systemDepth(coach) : 1, youth: {} };
  mod.weights.overlap *= rot.auto ? 1 : USAGE_OVERLAP[rot.usage];
  for (const id of ids) {
    const role = roleOf(s, id, rot);
    if (role !== 'starter') {
      mod.minutes![id] = ROLE_MINUTES[role];
      mod.overlap![id] = (mod.overlap![id] ?? 1) * ROLE_OVERLAP[role];
    }
    const parts: FitPart[] = [...(mod.extra![id] ?? [])];
    if (!rot.auto && rot.usage === 'lebron' && describeStar(id).profile.ballNeed >= 8 && role !== 'reserve') parts.push({ key: 'role', label: 'Spot-up duty', delta: -0.02, note: 'A ball-dominant player used as a spot-up shooter' });
    const m = moodOf(s, id, rot).mood;
    if (MOOD_FIT[m]) parts.push({ key: 'role', label: 'Role satisfaction', delta: MOOD_FIT[m], note: m === 'unhappy' ? 'Unhappy with his role' : 'Wants a bigger role' });
    if (parts.length) mod.extra![id] = parts;
  }
  for (const p of s.prospects ?? []) {
    const share = PROSPECT_SHARE[roleOf(s, p.id, rot)] / YOUTH_SHARE;
    const k = share * (sys?.youth ?? 1);
    if (k !== 1) mod.youth![p.id] = k;
  }
  // A stacked roster adapts to any scheme, and a champion's schemes have been scouted: the
  // re-weighting moves toward neutral (both its gains and its costs).
  const k = stackedFactor(s) * (defendingChampion(s) ? 0.5 : 1);
  return k < 1 ? toward(mod, k) : mod;
}

/** 1 up to a cast of 60, falling to none at 90: how much coaching and rotation edges still matter. */
export function stackedFactor(s: Pick<GameState, 'cast'>): number {
  return Math.max(0, Math.min(1, 1 - (s.cast - 60) / 30));
}

/** He won the title last season with this team: rivals have a summer of film on your schemes. */
export function defendingChampion(s: GameState): boolean {
  const last = s.history?.[s.history.length - 1];
  return !!last && last.playoff === 5 && last.teamId === s.teamId && last.idx === s.idx - 1;
}

/** Every re-weighting moves back toward neutral, keeping a share `k` of it. */
function toward(mod: FitMod, k: number): FitMod {
  const h = (x: number) => 1 + (x - 1) * k;
  const map = (r?: Record<string, number>) => (r ? Object.fromEntries(Object.entries(r).map(([key, v]) => [key, h(v)])) : r);
  return {
    weights: Object.fromEntries(Object.entries(mod.weights).map(([key, v]) => [key, h(v)])) as FitMod['weights'],
    overlap: map(mod.overlap),
    extra: mod.extra ? Object.fromEntries(Object.entries(mod.extra).map(([key, parts]) => [key, parts.map((p) => ({ ...p, delta: Math.round(p.delta * k * 1000) / 1000 }))])) : mod.extra,
    minutes: map(mod.minutes),
    depth: mod.depth === undefined ? undefined : h(mod.depth),
    youth: map(mod.youth),
  };
}

function systemDepth(c: Coach): number {
  return SYSTEMS[c.system].depth;
}

/** Fits on the floor (coach system, roles, usage and mood included). */
export function floorFits(s: GameState, ids: string[] = s.costars.map((c) => c.id), coach: Coach = s.coach, rot: Rotation = s.rotation ?? AUTO_ROTATION): Record<string, Fit> {
  return rosterFits(ids, s.idx, floorMod(s, ids, coach, rot));
}

/** The supporting cast as this coach and rotation use it. Equals the cast meter with a balanced coach and the auto rotation. */
export function floorCast(s: GameState, ids: string[] = s.costars.map((c) => c.id), depth = s.depth, coach: Coach = s.coach, rot: Rotation = s.rotation ?? AUTO_ROTATION): number {
  const mod = floorMod(s, ids, coach, rot);
  return clamp(Math.round(depth * (mod.depth ?? 1) + youthAt(s, s.idx, mod) + starsContribution(ids, s.idx, mod)));
}

/** What a co-star adds on the floor: value × fit × minutes share. */
export function floorValue(s: GameState, id: string, fits: Record<string, Fit>, mod: FitMod): number {
  return starValue(STAR_BY_ID[id], s.idx) * fits[id].mult * (mod.minutes?.[id] ?? 1);
}

export interface FloorEffects {
  /** Regular-season wins, 82-game scale */
  wins: number;
  /** Playoff series strength */
  playoff: number;
  /** His points per game */
  ppg: number;
  /** Change to his wear load (on the 1.5-5.5 scale of a full season) */
  load: number;
  /** Multipliers on wear gained and on his injury risk */
  wearMult: number;
  riskMult: number;
  /** One line per effect, with its number */
  lines: string[];
}

/** Offence and defence profile of the lineup that closes (LeBron weighted like a 20-value star). */
export function profileScores(s: GameState, ids: string[], rot: Rotation = s.rotation ?? AUTO_ROTATION): { off: number; def: number } {
  const lbj = lebronProfile(s.idx);
  let w = 20;
  let off = ((lbj.shooting + lbj.creation) / 2) * 20;
  let def = ((lbj.defence + lbj.rim) / 2) * 20;
  for (const id of ids) {
    if (roleOf(s, id, rot) === 'reserve') continue;
    const v = starValue(STAR_BY_ID[id], s.idx);
    const g = describeStar(id).profile;
    off += ((g.shooting + g.creation) / 2) * v;
    def += ((g.defence + g.rim) / 2) * v;
    w += v;
  }
  return { off: off / w, def: def / w };
}

/** Closing emphasis: playoff strength from tilting the closing lineup towards what it does best. */
export function closingEffect(s: GameState, ids: string[], closing: Closing, rot: Rotation = s.rotation ?? AUTO_ROTATION): { power: number; ortg: number; drtg: number } {
  if (closing === 'balanced') return { power: 0, ortg: 0, drtg: 0 };
  const { off, def } = profileScores(s, ids, rot);
  const tilt = closing === 'offence' ? off - def : def - off;
  const power = r1(Math.max(-0.6, Math.min(0.6, tilt * 0.25 - 0.25)));
  // Points per 100 in playoff closes: the side you lean on gains, the other gives some back.
  const gain = r1(2 + Math.max(0, tilt) * 1.2);
  const give = r1(Math.max(0, gain - power * 2.5));
  return closing === 'offence' ? { power, ortg: gain, drtg: give } : { power, ortg: -give, drtg: -gain };
}

/** Everything the coach, the rotation and the minutes plan do besides the cast. Zeros (and 1s) when neutral. */
export function floorEffects(s: GameState, ids: string[] = s.costars.map((c) => c.id), coach: Coach = s.coach, rot: Rotation = s.rotation ?? AUTO_ROTATION): FloorEffects {
  const lines: string[] = [];
  const ce = coach ? coachEffects(coach) : { wins: 0, playoff: 0, wear: 1, risk: 1 };
  let wins = ce.wins;
  let playoff = ce.playoff;
  let ppg = 0;
  let load = 0;
  let wearMult = ce.wear;
  if (ce.wins) lines.push(`Coach: ${sign(ce.wins)} wins (ratings and system)`);
  if (ce.playoff) lines.push(`Coach: ${sign(ce.playoff)} playoff series strength`);
  if (!rot.auto) {
    const active = ids.filter((id) => roleOf(s, id, rot) !== 'reserve');
    if (rot.usage === 'lebron') {
      wins += 0.6;
      ppg += 2;
      load += 0.6;
      lines.push('LeBron-heavy usage: +0.6 wins, +2.0 points a game for him, more wear (+0.6 load)');
    } else if (rot.usage === 'costar') {
      const best = Math.max(0, ...active.map((id) => describeStar(id).profile.creation));
      const w = r1(-0.8 + 0.1 * Math.max(0, best - 5));
      wins += w;
      ppg -= 2.5;
      load -= 0.8;
      lines.push(`Co-star-led usage: ${sign(w)} wins, −2.5 points a game for him, less wear`);
    }
    if (rot.bench && active.includes(rot.bench)) {
      const c = describeStar(rot.bench).profile.creation;
      const w = r1(Math.max(0, Math.min(0.6, (c - 6) * 0.15)));
      if (w) lines.push(`${STAR_BY_ID[rot.bench].name} runs the second unit: +${w.toFixed(1)} wins`);
      wins += w;
    }
    for (const p of s.prospects ?? []) {
      const c = PROSPECT_COST[roleOf(s, p.id, rot)];
      if (c) {
        wins += c;
        lines.push(`${p.name} in the rotation: ${sign(c)} wins (rookie mistakes)`);
      }
    }
    const cl = closingEffect(s, ids, rot.closing, rot);
    if (cl.power) lines.push(`${CLOSING_LABEL[rot.closing]}-first closing: ${sign(cl.power)} playoff series strength`);
    playoff += cl.power;
  }
  const plan = minutesPlan(s);
  if (plan.target >= 38 && coach && coach.ratings.stars <= 4) {
    wearMult *= 1.1;
    lines.push('Heavy minutes under a coach weak at managing stars: 10% more wear');
  }
  // The champion's tax: rivals spend a summer on film of the title team, so the season after a
  // title the coach's and the rotation's edges count half (their costs still count in full).
  // A stacked roster plays itself: coaching and rotation edges matter less the better the cast
  // (full value up to a cast of 60, none at 90 and above). Costs still count in full.
  const stacked = stackedFactor(s);
  if (stacked < 1 && (wins > 0 || playoff > 0)) {
    if (wins > 0) wins *= stacked;
    if (playoff > 0) playoff *= stacked;
    lines.push(`A stacked roster (cast ${s.cast}): these edges count ${Math.round(stacked * 100)}%`);
  }
  if (defendingChampion(s) && (wins > 0 || playoff > 0)) {
    if (wins > 0) wins /= 2;
    if (playoff > 0) playoff /= 2;
    lines.push('Defending champions: rivals have a summer of film on your schemes, so these edges count half this season');
  }
  return { wins: r1(wins), playoff: r1(playoff), ppg, load, wearMult, riskMult: ce.risk, lines };
}

const sign = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;

// ---------------------------------------------------------------------------
// The minutes plan
// ---------------------------------------------------------------------------

export const TARGETS: MinutesPlan['target'][] = [32, 34, 36, 38, 40];

/** The trainer memo's three answers, as minutes plans. */
export const PRESETS: Record<Workload, MinutesPlan> = {
  heavy: { target: 40, b2b: 'play', post: 'play', last: 'play' },
  standard: { target: 36, b2b: 'play', post: 'play', last: 'rest' },
  managed: { target: 32, b2b: 'rest', post: 'play', last: 'rest' },
};

/** Games he sits by design, on an 82-game schedule, for resting each stretch. */
export const REST_GAMES = { b2b: 7, post: 4, last: 3 };

export function minutesPlan(s: Pick<GameState, 'minutes' | 'workload'>): MinutesPlan {
  return s.minutes ?? PRESETS[s.workload];
}

export function presetOf(plan: MinutesPlan): Workload | null {
  for (const w of ['heavy', 'standard', 'managed'] as Workload[]) {
    const p = PRESETS[w];
    if (p.target === plan.target && p.b2b === plan.b2b && p.post === plan.post && p.last === plan.last) return w;
  }
  return null;
}

/** The workload the rest of the game (awards voters) reads from a plan. */
export function effectiveWorkload(s: Pick<GameState, 'minutes' | 'workload'>): Workload {
  const plan = minutesPlan(s);
  return presetOf(plan) ?? (plan.target >= 39 ? 'heavy' : plan.target <= 33 ? 'managed' : 'standard');
}

const BY_TARGET: Record<MinutesPlan['target'], { wins: number; ppg: number; load: number; risk: number }> = {
  32: { wins: -2.5, ppg: -1.5, load: 1.5, risk: 0.75 },
  34: { wins: -1.25, ppg: -0.75, load: 2.5, risk: 0.87 },
  36: { wins: 0, ppg: 0, load: 3.5, risk: 1 },
  38: { wins: 1, ppg: 0.75, load: 4.5, risk: 1.1 },
  40: { wins: 2, ppg: 1.5, load: 5.5, risk: 1.2 },
};

const LEGACY: Record<Workload, { wins: number; ppg: number; load: number; risk: number; planned: number }> = {
  heavy: { wins: 2, ppg: 1.5, load: 5.5, risk: 1.2, planned: 0 },
  standard: { wins: 0, ppg: 0, load: 3.5, risk: 1, planned: 3 },
  managed: { wins: -2.5, ppg: -1.5, load: 1.5, risk: 0.7, planned: 10 },
};

/** What a plan does: planned games off (82-game scale), wins and points from minutes, wear load and injury-risk multiplier. The memo's presets keep their old numbers exactly. */
export function planTerms(plan: MinutesPlan): { wins: number; ppg: number; load: number; risk: number; planned: number } {
  const preset = presetOf(plan);
  if (preset) return LEGACY[preset];
  const t = BY_TARGET[plan.target];
  const planned = (plan.b2b === 'rest' ? REST_GAMES.b2b : 0) + (plan.post === 'rest' ? REST_GAMES.post : 0) + (plan.last === 'rest' ? REST_GAMES.last : 0);
  const risk = t.risk * (plan.b2b === 'rest' ? 0.93 : 1) * (plan.post === 'rest' ? 0.92 : 1);
  const load = t.load - (plan.post === 'rest' ? 0.6 : 0);
  return { wins: t.wins, ppg: t.ppg, load, risk, planned };
}

/** The games floor for MVP and All-NBA from 2023-24. */
export const AWARD_GAMES = 65;
export const AWARD_ERA = 20;

/** The summer step for prospects (mutates the draft state): minutes in the rotation and a development coach grow a generated prospect. */
export function developmentStep(s: GameState): void {
  if (!s.prospects?.length) return;
  const g = s.coach ? coachEffects(s.coach).growth : 0;
  for (const p of s.prospects) {
    if (p.star || !prospectActive(p, s.idx - 1)) continue;
    const add = Math.min(1.2, g + PROSPECT_GROWTH[roleOf(s, p.id)]);
    if (add > 0) p.peak = Math.round((p.peak + add) * 10) / 10;
  }
}

/** Wear he is expected to add this season on a plan, before the playoffs. */
export function expectedWearGain(load: number, games: number, len: number, mult: number): number {
  return r1(load * (games / len) * mult - 2);
}

// ---------------------------------------------------------------------------
// Changing the rotation and the plan
// ---------------------------------------------------------------------------

/** The rotation and the minutes plan can change in the summer and at the deadline (the rest of the season follows). */
export function rotationOpen(s: GameState): boolean {
  return s.phase === 'offseason' || s.phase === 'midseason';
}

export function setRotation(prev: GameState, rot: Rotation): GameState {
  if (!rotationOpen(prev)) return prev;
  const s = structuredClone(prev);
  s.rotation = rot.auto ? { ...AUTO_ROTATION, roles: {} } : { ...rot, roles: { ...rot.roles } };
  return s;
}

/** A custom minutes plan, or null to go back to the trainer memo's preset. */
export function setMinutes(prev: GameState, plan: MinutesPlan | null): GameState {
  if (!rotationOpen(prev)) return prev;
  const s = structuredClone(prev);
  s.minutes = plan && presetOf(plan) === s.workload ? null : plan;
  return s;
}

export interface PlanProjection {
  games: number;
  len: number;
  wins: number;
  wins82: number;
  ppg: number;
  wearGain: number;
  /** He would fall short of the 65-game floor for MVP and All-NBA */
  under65: boolean;
  risk: number;
}

/**
 * What a minutes plan projects to (expected games, wins, points and wear), with
 * the season simulator's own formulas and its dice at their averages.
 */
export function projectPlan(s: GameState, plan: MinutesPlan): PlanProjection {
  const h: GameState = { ...s, minutes: plan };
  const len = seasonLength(s.idx);
  const exp = expectedWins82(h);
  const terms = planTerms(plan);
  const fx = floorEffects(h);
  const ppg = r1(PPG_CURVE[s.idx] + (58 - floorCast(h)) * 0.06 + terms.ppg + fx.ppg + s.mods.ppg - Math.max(0, s.wear - 55) * 0.05);
  // At the deadline the first stretch is already played: the plan only changes the rest.
  const run = s.phase === 'midseason' && s.run?.idx === s.idx ? s.run : null;
  const left = run ? (len - run.marks[1]) / len : 1;
  const games = run ? Math.min(len, run.locked.games + Math.round(exp.games * left)) : exp.games;
  const wins = run ? run.locked.wins + Math.round((exp.wins82 / 82) * len * left) : Math.round((exp.wins82 / 82) * len);
  return {
    games,
    len,
    wins,
    wins82: r1(exp.wins82),
    ppg,
    wearGain: expectedWearGain(terms.load + fx.load, games, len, fx.wearMult),
    under65: s.idx >= AWARD_ERA && games < AWARD_GAMES,
    risk: availabilityPlan(h).risk,
  };
}

/** Fits on the floor for any group of co-stars (a trade's before or after), with the current coach and rotation. */
export function floorRosterFits(s: GameState, ids: string[]): Record<string, Fit> {
  return rosterFits(ids, s.idx, floorMod(s, ids));
}

/** The floor cast for any roster (a trade's before or after): what the Trade Desk shows beside its wins and title odds. */
export function floorRosterCast(s: GameState, r: { costars: string[]; depth: number; youth?: number }): number {
  const mod = floorMod(s, r.costars);
  const fits = rosterFits(r.costars, s.idx, mod);
  return r.depth * (mod.depth ?? 1) + (r.youth ?? youthAt(s, s.idx, mod)) + r.costars.reduce((a, id) => a + starValue(STAR_BY_ID[id], s.idx) * fits[id].mult * (mod.minutes?.[id] ?? 1), 0);
}
