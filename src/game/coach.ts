/**
 * The head coach: who he is (always fictional and unnamed, described by archetype
 * and background), how he wants to play (his system re-weights the fit calculation),
 * his ratings (small, bounded effects on wins, playoff series, wear and development),
 * his contract, and what LeBron and the owner think of him.
 *
 * Pure functions of GameState and the career seed. Changing the coach takes the
 * state and returns a new one; looking at a candidate's card never moves the
 * save's rng (projections use scouting's private generator).
 *
 * Every rating and effect is the game's own model, not a real statistic.
 */
import { benchLose } from './bench';
import { chipCount } from './prices';
import { actAt, seasonLength } from './data';
import { hash, NEUTRAL_FIT, type FitMod } from './players';
import type { Coach, CoachRatings, CoachSystem, CoachTier, GameState } from './types';

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------
// Systems
// ---------------------------------------------------------------------------

export interface SystemDef {
  label: string;
  /** Adjective for archetype labels */
  adj: string;
  blurb: string;
  /** Multipliers on each part of the fit beside LeBron */
  weights: FitMod['weights'];
  /** Multiplier on what role players add (the bench's share of minutes) */
  depth: number;
  /** Multiplier on what prospects in development add */
  youth: number;
  /** Regular-season wins on an 82-game scale, before ratings */
  wins: number;
  /** The best co-star's ball-dominance overlap is multiplied by this (star isolation) */
  isoStar: number;
  /** Extra fit for co-stars aged 24 or under (development-first) */
  young: number;
  /** Extra peak value per summer for a generated prospect */
  growth: number;
  /** What it means for the numbers, for the card */
  effects: string[];
}

export const SYSTEMS: Record<CoachSystem, SystemDef> = {
  balanced: {
    label: 'Balanced',
    adj: 'Adaptable',
    blurb: 'No fixed system: he adapts to the roster he is given.',
    weights: { ...NEUTRAL_FIT.weights },
    depth: 1,
    youth: 1,
    wins: 0,
    isoStar: 1,
    young: 0,
    growth: 0,
    effects: ['Changes no fit weights: the neutral baseline.'],
  },
  pace: {
    label: 'Pace and space',
    adj: 'Pace-and-space',
    blurb: 'Five-out spacing, early threes, LeBron downhill in transition.',
    weights: { spacing: 1.4, creation: 1.1, defence: 0.85, rim: 0.8, overlap: 1.1 },
    depth: 1,
    youth: 1,
    wins: 0,
    isoStar: 1,
    young: 0,
    growth: 0,
    effects: ['Shooting counts 1.4× in the fit, so non-shooters are punished as hard', 'Rim protection 0.8×, defence 0.85×', 'Two creators overlap a little more (1.1×)'],
  },
  defence: {
    label: 'Defence first',
    adj: 'Defence-first',
    blurb: 'Switch everything, protect the paint, grind the game down.',
    weights: { spacing: 0.75, creation: 0.9, defence: 1.4, rim: 1.3, overlap: 0.9 },
    depth: 1.02,
    youth: 1,
    wins: 0,
    isoStar: 1,
    young: 0,
    growth: 0,
    effects: ['Defence counts 1.4× and rim protection 1.3× in the fit', 'Spacing only 0.75×', 'Role players add 2% more (they defend)'],
  },
  iso: {
    label: 'Star isolation',
    adj: 'Star-isolation',
    blurb: 'Clear a side for the stars and get out of the way.',
    weights: { spacing: 1, creation: 0.7, defence: 1, rim: 1, overlap: 1 },
    depth: 0.95,
    youth: 1,
    wins: 0,
    isoStar: 0.45,
    young: 0,
    growth: 0,
    effects: ['The best co-star keeps only 45% of his ball-dominance overlap', 'Secondary creation 0.7×', 'Role players add 5% less (the bench sits)'],
  },
  motion: {
    label: 'Motion offence',
    adj: 'Motion-offence',
    blurb: 'Ball and player movement; everyone touches it, nobody holds it.',
    weights: { spacing: 1.15, creation: 1.15, defence: 1, rim: 1, overlap: 1.3 },
    depth: 1.03,
    youth: 1,
    wins: 0,
    isoStar: 1,
    young: 0,
    growth: 0,
    effects: ['Ball-dominance overlap counts 1.3×: ball-stoppers hurt more', 'Spacing and creation 1.15×', 'Role players add 3% more'],
  },
  develop: {
    label: 'Player development',
    adj: 'Development-first',
    blurb: 'Minutes for the young players, patience with their mistakes.',
    weights: { ...NEUTRAL_FIT.weights },
    depth: 1,
    youth: 1.5,
    wins: -1.2,
    isoStar: 1,
    young: 0.03,
    growth: 0.3,
    effects: ['Prospects add 1.5× what they would', 'Co-stars aged 24 or under +0.03 fit', 'Generated prospects grow faster (+0.3 peak a summer)', 'Costs about 1.2 wins now (82-game scale)'],
  },
};

export const SYSTEM_ORDER: CoachSystem[] = ['pace', 'defence', 'iso', 'motion', 'develop', 'balanced'];

// ---------------------------------------------------------------------------
// Ratings and their effects
// ---------------------------------------------------------------------------

export const RATING_LABEL: Record<keyof CoachRatings, string> = {
  offence: 'Offence',
  defence: 'Defence',
  development: 'Player development',
  stars: 'Star management',
  playoffs: 'Playoff adjustments',
};

export const NEUTRAL_RATINGS: CoachRatings = { offence: 5, defence: 5, development: 5, stars: 5, playoffs: 5 };

/** What a coach's ratings and system do, all bounded. 5s and a balanced system are all zeros. */
export interface CoachEffects {
  /** Regular-season wins, 82-game scale */
  wins: number;
  /** Playoff series strength */
  playoff: number;
  /** Multiplier on wear gained in a season */
  wear: number;
  /** Multiplier on his injury risk */
  risk: number;
  /** Multiplier on what prospects add */
  youth: number;
  /** Extra peak per summer for generated prospects */
  growth: number;
}

export function coachEffects(c: Pick<Coach, 'ratings' | 'system'>): CoachEffects {
  const r = c.ratings;
  const sys = SYSTEMS[c.system];
  return {
    wins: r1((r.offence - 5) * 0.15 + (r.defence - 5) * 0.15 + sys.wins),
    playoff: r1((r.playoffs - 5) * 0.2),
    wear: 1 - (r.stars - 5) * 0.05,
    risk: 1 - (r.stars - 5) * 0.03,
    youth: sys.youth * (1 + (r.development - 5) * 0.05),
    growth: sys.growth + Math.max(0, r.development - 5) * 0.05,
  };
}

// ---------------------------------------------------------------------------
// Generation: deterministic from the career seed, the team and the season
// ---------------------------------------------------------------------------

interface Background {
  noun: string;
  line: string;
  age: [number, number];
  exp: [number, number];
  bias: Partial<CoachRatings>;
}

const BACKGROUNDS: Background[] = [
  // Each line follows "A 41-year-old …" on the coach card.
  { noun: 'first-timer', line: 'former point guard on his first head job', age: [36, 42], exp: [0, 0], bias: { offence: 1, stars: 1 } },
  { noun: 'veteran assistant', line: 'long-time assistant who has won a title on the bench', age: [46, 58], exp: [0, 0], bias: { playoffs: 1, defence: 1 } },
  { noun: 'veteran head coach', line: 'veteran on his fourth head job, with a long playoff record', age: [55, 66], exp: [9, 16], bias: { playoffs: 1, development: -1 } },
  { noun: 'college coach', line: 'coach making the jump from a college programme', age: [44, 55], exp: [0, 0], bias: { development: 2, stars: -1 } },
  { noun: 'analytics hire', line: 'hire from the analytics department; he never played professionally', age: [34, 42], exp: [0, 0], bias: { offence: 1, stars: -1 } },
  { noun: 'development coach', line: 'coach who ran a player-development programme for a decade', age: [38, 48], exp: [0, 2], bias: { development: 2 } },
  { noun: 'ex-defender', line: 'former defensive-specialist forward', age: [40, 50], exp: [0, 4], bias: { defence: 2, offence: -1 } },
  { noun: 'import', line: 'coach who won trophies overseas', age: [45, 58], exp: [0, 0], bias: { offence: 1 } },
  { noun: "players' coach", line: 'former guard, close to the players and good with stars', age: [40, 52], exp: [2, 8], bias: { stars: 2, defence: -1 } },
];

/** Systems a background leans towards (it is likelier, not certain). */
const LEAN: Record<string, CoachSystem> = { 'first-timer': 'pace', 'veteran assistant': 'defence', 'veteran head coach': 'balanced', 'college coach': 'develop', 'analytics hire': 'pace', 'development coach': 'develop', 'ex-defender': 'defence', import: 'motion', "players' coach": 'iso' };

// ---------------------------------------------------------------------------
// The coach in plain words
// ---------------------------------------------------------------------------

/** Who he is, by the background in his archetype */
const WHO: Record<string, string> = {
  'first-timer': 'First-time coach',
  'veteran assistant': 'Long-time assistant',
  'veteran head coach': 'Veteran coach',
  'college coach': 'College coach',
  'analytics hire': 'Numbers expert',
  'development coach': 'Teacher of young players',
  'ex-defender': 'Former defender',
  import: 'Coach from overseas',
  "players' coach": 'Popular coach',
};

/** How his teams play, and what that asks of the players */
const STYLE: Record<CoachSystem, [string, string]> = {
  balanced: ['Adapts to his players', 'He works with any team.'],
  pace: ['Plays fast, lots of threes', 'Best with good shooters.'],
  defence: ['Defence comes first', 'Best with defenders and shot blockers.'],
  iso: ['Gives the ball to his stars', 'He uses the bench less.'],
  motion: ['Everyone passes and moves', 'Bad for players who need the ball.'],
  develop: ['Gives young players minutes', 'They improve faster, and the team wins a little less now.'],
};

export interface CoachWords {
  /** "First-time coach" */
  who: string;
  /** "Plays fast, lots of threes" */
  style: string;
  /** What the style asks of the players, in one sentence */
  needs: string;
}

/** What the simple screens call a coach, from the archetype a save keeps ("Pace-and-space first-timer"). */
export function coachWords(archetype: string): CoachWords {
  const text = archetype.toLowerCase();
  const sys = SYSTEM_ORDER.find((k) => text.startsWith(`${SYSTEMS[k].adj.toLowerCase()} `));
  const who = sys && WHO[text.slice(SYSTEMS[sys].adj.length + 1)];
  if (!sys || !who) return { who: archetype, style: '', needs: '' };
  return { who, style: STYLE[sys][0], needs: STYLE[sys][1] };
}

/** "First-time coach. Plays fast, lots of threes." */
export function coachLine(archetype: string): string {
  const w = coachWords(archetype);
  return [w.who, w.style].filter(Boolean).map((x) => `${x}.`).join(' ');
}

/** The same in the middle of a sentence: "first-time coach (plays fast, lots of threes)". */
function coachPhrase(c: Coach): string {
  const w = coachWords(c.archetype);
  return lowerFirst(w.who) + (w.style ? ` (${lowerFirst(w.style)})` : '');
}

const lowerFirst = (t: string) => t[0].toLowerCase() + t.slice(1);

const KEYS: (keyof CoachRatings)[] = ['offence', 'defence', 'development', 'stars', 'playoffs'];

export const TIER_LABEL: Record<CoachTier, string> = { budget: 'Budget', standard: 'Standard', premium: 'Premium' };
/** Chips to hire, by tier */
export const HIRE_COST: Record<CoachTier, number> = { budget: 0, standard: 2, premium: 5 };
/** Chips owed per remaining season when you fire him, by tier */
export const BUYOUT_COST: Record<CoachTier, number> = { budget: 1, standard: 2, premium: 3 };

function tierFor(r: CoachRatings): CoachTier {
  const avg = KEYS.reduce((a, k) => a + r[k], 0) / KEYS.length;
  return avg >= 6.2 ? 'premium' : avg >= 4.8 ? 'standard' : 'budget';
}

function generate(key: string, teamId: string, since: number, system: CoachSystem | null, shift: number, contract: number): Coach {
  const h = (k: string) => hash('coach', key, k);
  const bg = BACKGROUNDS[Math.floor(h('bg') * BACKGROUNDS.length)];
  const sys: CoachSystem = system ?? (h('lean') < 0.35 ? LEAN[bg.noun] : SYSTEM_ORDER[Math.floor(h('sys') * SYSTEM_ORDER.length)]);
  const ratings = Object.fromEntries(KEYS.map((k) => [k, clamp(Math.round(5 + (h(k) - 0.5) * 3 + (bg.bias[k] ?? 0) * 0.8 + shift), 1, 10)])) as unknown as CoachRatings;
  // A development-first coach is, at least, decent at development.
  if (sys === 'develop') ratings.development = Math.max(ratings.development, 6);
  if (sys === 'defence') ratings.defence = Math.max(ratings.defence, 6);
  if (sys === 'pace') ratings.offence = Math.max(ratings.offence, 6);
  const age = bg.age[0] + Math.floor(h('age') * (bg.age[1] - bg.age[0] + 1));
  const experience = bg.exp[0] + Math.floor(h('exp') * (bg.exp[1] - bg.exp[0] + 1));
  return {
    id: key,
    archetype: `${SYSTEMS[sys].adj} ${bg.noun}`,
    background: bg.line,
    age,
    experience,
    system: sys,
    ratings,
    tier: tierFor(ratings),
    until: since + contract,
    since,
    teamId,
    rapport: 50,
  };
}

/** The coach a team has when he arrives (deterministic from the career seed, the team and the season). */
export function incumbentCoach(career: number, teamId: string, idx: number): Coach {
  const key = `inc:${career}:${teamId}:${idx}`;
  const q = hash('coach', key, 'q');
  // Centred on an average coach: an incumbent is not a free upgrade on today's game.
  const shift = q < 0.25 ? -0.8 : q < 0.75 ? 0 : 0.8;
  const c = generate(key, teamId, idx, null, shift, Math.floor(hash('coach', key, 'len') * 3));
  return c;
}

/** The neutral coach: a balanced system and league-average ratings (for tests and the balance baseline). */
export function neutralCoach(teamId: string, idx: number): Coach {
  return { id: `neutral:${teamId}:${idx}`, archetype: 'Adaptable veteran head coach', background: 'coach, average in every way', age: 52, experience: 6, system: 'balanced', ratings: { ...NEUTRAL_RATINGS }, tier: 'standard', until: idx + 2, since: idx, teamId, rapport: 50 };
}

export type StaffWindow = 'summer' | 'deadline';

export function staffWindow(s: GameState): StaffWindow | null {
  return s.phase === 'offseason' ? 'summer' : s.phase === 'midseason' ? 'deadline' : null;
}

export function staffKey(s: GameState): string {
  return `${s.idx}:${staffWindow(s) ?? s.phase}`;
}

/** This window's candidates: five in the summer (one per system but one), four at the deadline. Deterministic. */
export function candidates(s: GameState): Coach[] {
  const win = staffWindow(s) ?? 'summer';
  const n = win === 'summer' ? 5 : 4;
  const order = [...SYSTEM_ORDER].map((sys) => ({ sys, r: hash('cands', s.career, s.teamId, s.idx, win, sys) })).sort((a, b) => a.r - b.r);
  const out: Coach[] = [];
  for (let k = 0; k < n; k++) {
    const key = `cand:${s.career}:${s.teamId}:${s.idx}:${win}:${k}`;
    // The pool spreads from a bargain to a premium name.
    // The summer pool spreads from a bargain to a premium name; the deadline pool is interim material.
    const shift = (win === 'summer' ? [-0.6, 0, 0.6, 1.2, 1.8] : [-0.8, -0.4, 0, 0.4])[k] + (hash('coach', key, 'q') - 0.5) * 0.6;
    const len = win === 'summer' ? 2 + Math.floor(hash('coach', key, 'len') * 3) : 1 + Math.floor(hash('coach', key, 'len') * 3);
    let c = generate(key, s.teamId, s.idx, order[k].sys, shift, len - 1);
    // Never two coaches with the same label on one screen.
    for (let n = 1; n < 6 && [s.coach?.archetype, ...out.map((x) => x.archetype)].includes(c.archetype); n++) c = { ...generate(`${key}:${n}`, s.teamId, s.idx, order[k].sys, shift, len - 1), id: c.id };
    out.push(c);
  }
  // Once hired, he is your coach, not a candidate.
  return out.filter((c) => c.id !== s.coach?.id);
}

// ---------------------------------------------------------------------------
// The fit modifier a coach's system applies
// ---------------------------------------------------------------------------

export function systemMod(sys: CoachSystem, bestCostar?: string, young: string[] = []): FitMod {
  const d = SYSTEMS[sys];
  const mod: FitMod = { weights: { ...d.weights } };
  if (bestCostar && d.isoStar !== 1) mod.overlap = { [bestCostar]: d.isoStar };
  if (d.young && young.length) mod.extra = Object.fromEntries(young.map((id) => [id, [{ key: 'role' as const, label: 'Development minutes', delta: d.young, note: 'The system gives him touches to grow' }]]));
  return mod;
}

// ---------------------------------------------------------------------------
// Contract, opinions and the hot seat
// ---------------------------------------------------------------------------

/** Seasons left on his deal from now (the coming season counts in the summer; half of this one at the deadline). */
export function yearsLeft(s: GameState, c: Coach = s.coach): number {
  const left = c.until - s.idx + (s.phase === 'midseason' ? 0.5 : 1);
  return Math.max(0, left);
}

export interface Opinion {
  /** -3 (against) to +3 (loves it) */
  score: number;
  label: string;
  reasons: string[];
}

const OPINION_LABEL = ['Against it', 'Sceptical', 'Unsure', 'No strong view', 'Open to it', 'Likes it', 'Loves it'];

/** How much LeBron likes a system in a season of his career. */
function systemPref(sys: CoachSystem, idx: number): [number, string] {
  const act = actAt(idx).n;
  switch (sys) {
    case 'iso':
      return act <= 2 ? [2, 'He is the best player alive: give him the ball and space'] : act === 3 ? [1, 'He still likes the ball in his hands'] : [-1, 'Running everything himself is hard work at his age'];
    case 'pace':
      return idx >= 6 ? [2, 'Shooters around his drives suit him, and his jumper is there now'] : [1, 'He likes to run, though his jumper is still coming'];
    case 'motion':
      return act >= 3 ? [1, 'Moving the ball saves his legs'] : [0, 'He likes the ball more than the system would give him'];
    case 'defence':
      return act === 2 ? [1, 'He wants to win now, and defence wins in the playoffs'] : [0, 'Fine with him, if the offence still runs through him'];
    case 'develop':
      return act === 1 ? [1, 'He is young too: he likes growing with the roster'] : act === 4 ? [-1, 'He does not have years to wait for young players'] : [-2, 'He is in his prime and wants to win now, not develop'];
    default:
      return [0, 'No system to love or hate'];
  }
}

export function lebronOpinion(s: GameState, c: Coach): Opinion {
  const act = actAt(s.idx).n;
  const reasons: string[] = [];
  const [pref, why] = systemPref(c.system, s.idx);
  reasons.push(why);
  let score = pref;
  if (act >= 3 && c.ratings.stars !== 5) {
    const x = (c.ratings.stars - 5) / 2;
    score += x;
    reasons.push(c.ratings.stars >= 7 ? 'Known for managing stars’ minutes and egos' : c.ratings.stars <= 3 ? 'Has a reputation for riding his stars too hard' : 'An ordinary record with stars');
  }
  if (act >= 2 && Math.abs(c.ratings.playoffs - 5) >= 2) {
    score += (c.ratings.playoffs - 5) / 3;
    reasons.push(c.ratings.playoffs >= 7 ? 'Adjusts well in a series' : 'Gets out-coached in the playoffs');
  }
  if (c.id === s.coach.id && Math.abs(s.coach.rapport - 50) >= 8) {
    score += (s.coach.rapport - 50) / 15;
    reasons.push(s.coach.rapport >= 60 ? `They have built something over ${Math.max(1, s.idx - c.since)} ${s.idx - c.since === 1 ? 'season' : 'seasons'}` : 'The relationship has cooled');
  }
  score = Math.max(-3, Math.min(3, Math.round(score)));
  return { score, label: OPINION_LABEL[score + 3], reasons };
}

/** Last season was bad enough that the owner wants a new coach. */
export function hotSeat(s: GameState): { hot: boolean; why: string } {
  const last = s.history[s.history.length - 1];
  if (!last || last.teamId !== s.teamId || s.coach.since > last.idx || s.idx < 2) return { hot: false, why: '' };
  const pct = last.wins / seasonLength(last.idx);
  const act = actAt(s.idx).n;
  if (last.playoff === 0) return { hot: true, why: `${last.wins}–${last.losses} and no playoffs: the owner wants a new voice.` };
  if (act >= 2 && act <= 3 && last.playoff <= 1 && pct < 0.6) return { hot: true, why: 'A first-round exit in his prime: the owner is asking about the coach.' };
  return { hot: false, why: '' };
}

export interface ChangeCost {
  /** Buyout of the current coach plus the new one's price, in chips */
  assets: number;
  patience: number;
  trust: number;
  buyout: number;
  hire: number;
  lines: string[];
}

/** What replacing the current coach with `c` would cost now. */
export function changeCost(s: GameState, c: Coach): ChangeCost {
  const mid = s.phase === 'midseason';
  const left = yearsLeft(s);
  const buyout = Math.round(left * BUYOUT_COST[s.coach.tier] * (mid ? 1.5 : 1));
  const hire = Math.round(HIRE_COST[c.tier] * (mid ? 1.5 : 1));
  const lines: string[] = [];
  let patience = 0;
  if (left > 0) {
    patience -= Math.round(left * 2);
    lines.push(`${left} ${left === 1 ? 'season' : 'seasons'} left on his deal: a ${buyout}-chip buyout and ${Math.round(left * 2)} owner patience.`);
  } else lines.push('His contract has run out: no buyout.');
  if (c.tier === 'premium') {
    patience -= 3;
    lines.push('A premium salary: the owner grumbles (−3 patience).');
  } else if (c.tier === 'standard') {
    patience -= 1;
    lines.push('A standard salary (−1 patience).');
  } else lines.push('A budget hire: the owner likes the price.');
  if (mid) {
    patience -= 3;
    lines.push('A midseason change costs 50% more and unsettles the room (−3 patience).');
  }
  const hot = hotSeat(s);
  if (hot.hot && !mid) {
    patience += 4;
    lines.push('The owner wanted a change after last season (+4 patience).');
  }
  let trust = 0;
  const r = s.coach.rapport;
  if (r >= 60) {
    trust -= Math.min(9, Math.round((r - 55) / 5));
    lines.push(`LeBron likes the current coach (relationship ${r}): firing him costs ${Math.min(9, Math.round((r - 55) / 5))} trust.`);
  } else if (r < 40) {
    trust += 1;
    lines.push('LeBron and the current coach never clicked: he is relieved (+1 trust).');
  }
  const op = lebronOpinion(s, c).score;
  if (op >= 2) {
    trust += 2;
    lines.push('LeBron likes the new system (+2 trust).');
  } else if (op <= -2) {
    trust -= 2;
    lines.push('LeBron does not like the new system (−2 trust).');
  }
  return { assets: buyout + hire, patience, trust, buyout, hire, lines };
}

export interface StaffStatus {
  open: boolean;
  reason?: string;
}

export function staffStatus(s: GameState): StaffStatus {
  const win = staffWindow(s);
  if (!win) return { open: false, reason: 'Coaching changes happen in the summer or, once a season, at the deadline.' };
  if (s.staff.changed === staffKey(s)) return { open: false, reason: win === 'summer' ? 'You have already changed coaches this summer.' : 'You have already changed coaches at this deadline.' };
  return { open: true };
}

export interface StaffResult {
  state: GameState;
  ok: boolean;
  message: string;
}

/** Fire the current coach and hire candidate `id`. */
export function hireCoach(prev: GameState, id: string): StaffResult {
  const st = staffStatus(prev);
  if (!st.open) return { state: prev, ok: false, message: st.reason ?? 'Closed.' };
  const c = candidates(prev).find((x) => x.id === id);
  if (!c) return { state: prev, ok: false, message: 'That candidate is not available.' };
  const cost = changeCost(prev, c);
  if (cost.assets > prev.assets) return { state: prev, ok: false, message: `The change costs ${chipCount(cost.assets)}; you have ${prev.assets}.` };
  const s = structuredClone(prev);
  const old = s.coach;
  s.assets = clamp(s.assets - cost.assets);
  s.patience = clamp(s.patience + cost.patience);
  s.trust = clamp(s.trust + cost.trust);
  const op = lebronOpinion(prev, c).score;
  s.coach = { ...c, since: s.idx, rapport: clamp(45 + op * 4) };
  s.staff = { changed: staffKey(s), news: [...(s.staff?.news ?? [])] };
  const when = s.phase === 'midseason' ? 'at the deadline' : 'in the summer';
  const line = `Coaching change ${when}: the ${lowerFirst(coachWords(old.archetype).who)} leaves${cost.buyout ? ` (paying him off cost ${chipCount(cost.buyout)})` : ''}. The new coach is a ${coachPhrase(c)}.`;
  s.staff.news.push(line);
  s.news.push(line);
  return { state: s, ok: true, message: line };
}

/**
 * The summer's staff step (mutates the draft state): a coach whose deal ran out
 * re-signs for two more seasons by default (you can still replace him, with no buyout).
 */
export function openStaff(s: GameState): void {
  if (!s.coach || s.coach.teamId !== s.teamId) s.coach = incumbentCoach(s.career, s.teamId, s.idx);
  if (s.coach.until < s.idx) {
    s.coach = { ...s.coach, until: s.idx + 1 };
    s.news.push(`The head coach’s contract ran out; he re-signed for two seasons by default.`);
  }
  s.staff ??= { changed: '', news: [] };
}

/** After a season: his relationship with the coach grows with tenure and winning, and suffers when he is ridden too hard. */
export function seasonRapport(s: GameState, level: number, heavy: boolean): void {
  let d = 3 + (level - 2) * 3;
  if (heavy && s.coach.ratings.stars <= 4) d -= 4;
  s.coach = { ...s.coach, rapport: clamp(Math.round(s.coach.rapport + d)) };
  // Champions get raided: rivals hire his best assistants, and his strongest suit slips a point.
  if (level === 5) {
    // A title-winning coach who is better than average gets paid: the raise comes out of chips.
    const best = Math.max(s.coach.ratings.offence, s.coach.ratings.defence, s.coach.ratings.playoffs);
    if (best >= 6) {
      const raise = best >= 8 ? 6 : 4;
      s.assets = clamp(s.assets - raise);
      // Rivals also poach the role players his staff developed: two points of depth per rating point above average.
      const poached = (best - 5) * 2;
      s.depth = clamp(s.depth - poached);
      const who = benchLose(s, poached, 'poached');
      s.news.push(`The title-winning head coach got a raise (${chipCount(raise)}), and rivals poached role players his staff had developed${who ? ` (${who})` : ''}: −${poached} depth.`);
    }
    // Every above-average side of his staff loses its best assistant.
    const r = { ...s.coach.ratings };
    const hit = (['offence', 'defence', 'playoffs'] as const).filter((k) => r[k] > 5);
    for (const k of hit) r[k] -= 1;
    if (hit.length) {
      s.coach = { ...s.coach, ratings: r };
      s.news.push(`After the title, rivals hired away the head coach’s best assistants: ${hit.map((k) => `${RATING_LABEL[k].toLowerCase()} ${r[k]}`).join(', ')}.`);
    }
  }
}

/**
 * A midseason change from a memo (mutates the draft state): fire the coach with the
 * real buyout and costs and install the best interim the deadline pool can afford.
 * Returns the line for the memo, or null when no change is possible (the window is
 * used, or there is no money for the buyout).
 */
function interimPick(s: GameState): { c: Coach; cost: ChangeCost } | null {
  if (!staffStatus(s).open) return null;
  const pool = candidates(s)
    .map((c) => ({ c, cost: changeCost(s, c) }))
    .filter((x) => x.cost.assets <= s.assets)
    // An interim: the cheapest name who can take over tomorrow (ties to the better coach).
    .sort((x, y) => x.cost.assets - y.cost.assets || avgRating(y.c) - avgRating(x.c));
  return pool[0] ?? null;
}

export function interimChange(s: GameState): string | null {
  const pick = interimPick(s);
  if (!pick) return null;
  const old = s.coach;
  s.assets = clamp(s.assets - pick.cost.assets);
  s.patience = clamp(s.patience + pick.cost.patience);
  s.trust = clamp(s.trust + pick.cost.trust);
  s.coach = { ...pick.c, since: s.idx, rapport: clamp(45 + lebronOpinion(s, pick.c).score * 4) };
  s.staff = { changed: staffKey(s), news: [...(s.staff?.news ?? [])] };
  const line = `Coaching change at the deadline: the ${lowerFirst(coachWords(old.archetype).who)} leaves${pick.cost.buyout ? ` (paying him off cost ${chipCount(pick.cost.buyout)})` : ''}. Until the summer the coach is a ${coachPhrase(pick.c)}.`;
  s.staff.news.push(line);
  s.news.push(line);
  return line;
}

const avgRating = (c: Coach) => (c.ratings.offence + c.ratings.defence + c.ratings.development + c.ratings.stars + c.ratings.playoffs) / 5;

/** What the interim change would cost now (for a memo's hint), or null when none is possible. */
export function interimCost(s: GameState): ChangeCost | null {
  return interimPick(s)?.cost ?? null;
}
