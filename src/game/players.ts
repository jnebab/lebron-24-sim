/**
 * The player model: who a player is (a plain description), what his contract looks
 * like, the game's own advanced metrics for him, his projection, and how well he
 * fits beside LeBron.
 *
 * Everything here is a pure function of a `PlayerDesc` and a season index. Nothing
 * needs a GameState or a star from STARS, so generated prospects and role players
 * can be scored the same way (describe them, then call the same functions).
 *
 * Every number is a model estimate for this timeline, not a real statistic.
 */
import { FIRST_YEAR, seasonLength } from './data';
import { PROFILES, type StarProfile } from './profiles';
import { STAR_BY_ID, starValue, type Pos, type ValueCurve } from './stars';
import type { Deal } from './types';

export type { StarProfile };

/** Small stable hash in [0, 1), so model noise never consumes the game's rng. */
export function hash(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

const clampTo = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------
// Descriptions
// ---------------------------------------------------------------------------

/** Everything the model needs to know about a player. */
export interface PlayerDesc extends ValueCurve {
  id: string;
  name: string;
  pos: Pos;
  /** Birth year; when unknown, age is estimated from his first season (a 20-year-old rookie). */
  born?: number;
  profile: StarProfile;
}

/** Rough grades by position, for anyone without a scouting profile. */
const POS_PROFILE: Record<Pos, StarProfile> = {
  PG: { shooting: 7, creation: 8, defence: 5, rim: 2, rebounding: 4, durability: 7, ballNeed: 8, archetype: 'Lead guard' },
  SG: { shooting: 7, creation: 6, defence: 5, rim: 2, rebounding: 4, durability: 7, ballNeed: 7, archetype: 'Scoring guard' },
  SF: { shooting: 6, creation: 6, defence: 6, rim: 3, rebounding: 5, durability: 7, ballNeed: 6, archetype: 'Wing' },
  PF: { shooting: 5, creation: 4, defence: 6, rim: 6, rebounding: 7, durability: 7, ballNeed: 5, archetype: 'Forward' },
  C: { shooting: 3, creation: 3, defence: 6, rim: 8, rebounding: 8, durability: 6, ballNeed: 4, archetype: 'Big' },
};

export function profileFor(id: string, pos: Pos): StarProfile {
  return PROFILES[id] ?? POS_PROFILE[pos];
}

/** A star from STARS as a plain description. */
export function describeStar(id: string): PlayerDesc {
  const st = STAR_BY_ID[id];
  return { id: st.id, name: st.name, pos: st.pos, born: st.born, from: st.from, to: st.to, peak: st.peak, first: st.first, last: st.last, profile: profileFor(st.id, st.pos) };
}

export const LEBRON_BORN = 1984;

/** LeBron's own grades: the hub everything is fitted around. His jumper came later. */
export function lebronProfile(idx: number): StarProfile {
  return { shooting: idx < 6 ? 5 : 7, creation: 10, defence: idx < 16 ? 8 : 6, rim: 5, rebounding: 8, durability: 9, ballNeed: 10, archetype: 'Point forward' };
}

export function ageOf(p: Pick<PlayerDesc, 'born' | 'first'>, idx: number): number {
  return p.born !== undefined ? FIRST_YEAR + idx - p.born : 20 + idx - p.first;
}

export function valueAt(p: ValueCurve, idx: number): number {
  return starValue(p, idx);
}

/** A peak grade scaled to where he is on his curve this season (rookies and veterans grade lower). */
export function gradeNow(p: PlayerDesc, key: keyof Omit<StarProfile, 'archetype'>, idx: number): number {
  const g = p.profile[key];
  if (key === 'ballNeed') return g;
  const share = p.peak > 0 ? valueAt(p, idx) / p.peak : 0;
  return r1(clampTo(g * (0.6 + 0.4 * share), 1, 10));
}

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------

export type Tier = Deal['tier'];
export type { Deal };

export function salaryTier(value: number): Tier {
  return value >= 17 ? 'max' : value >= 11 ? 'near-max' : 'mid';
}

export const TIER_LABEL: Record<Tier, string> = { max: 'Max', 'near-max': 'Near-max', mid: 'Mid-level', min: 'Minimum' };

/** Length of a veteran deal signed in `start`: 2 to 5 years, older players get shorter ones. */
export function dealLength(p: Pick<PlayerDesc, 'id' | 'born' | 'first'>, start: number): number {
  const base = 2 + Math.floor(hash('deal', p.id, start) * 4);
  const age = ageOf(p, start);
  return age >= 33 ? Math.min(base, 2) : age >= 30 ? Math.min(base, 3) : base;
}

function signed(p: PlayerDesc, start: number, rookie: boolean): Deal {
  const len = rookie ? 4 : dealLength(p, start);
  return { start, end: start + len - 1, tier: rookie ? 'mid' : salaryTier(valueAt(p, start)), rookie: rookie || undefined };
}

/**
 * His contract in season `idx`: rolling deals from his first season (a four-year
 * rookie deal, then 2-5 year deals), or from the end of `after`, a deal this
 * timeline wrote for him (a re-signing or a free-agent move), when there is one.
 */
export function dealAt(p: PlayerDesc, idx: number, after?: Deal): Deal {
  if (after && idx >= after.start && idx <= after.end) return after;
  let deal = after && idx > after.end ? signed(p, after.end + 1, false) : signed(p, p.first, p.first > 0 || ageOf(p, p.first) <= 21);
  while (deal.end < idx) deal = signed(p, deal.end + 1, false);
  // A deal this timeline wrote later cuts the model deal short (an extension starts the season after).
  if (after && idx < after.start && deal.end >= after.start) deal = { ...deal, end: after.start - 1 };
  return deal;
}

/** Seasons left on the deal, this one included (1 = his final year). */
export function yearsLeft(deal: Deal, idx: number): number {
  return deal.end - idx + 1;
}

/** In the final year of his deal: he can leave in the summer after this season. */
export function isExpiring(deal: Deal, idx: number): boolean {
  return deal.end === idx;
}

/** A fresh deal signed in season `start` (a re-signing or a move in free agency). */
export function newDeal(p: PlayerDesc, start: number, years?: number): Deal {
  const len = years ?? dealLength(p, start);
  return { start, end: start + len - 1, tier: salaryTier(valueAt(p, start)) };
}

/** What it costs, in picks & cap, to re-sign him for the seasons from `idx`. */
export function resignCost(p: PlayerDesc, idx: number, early: boolean): number {
  const v = valueAt(p, idx);
  const base = { max: 5, 'near-max': 3, mid: 2, min: 1 }[salaryTier(v)];
  return Math.round(early ? base * 0.75 : base);
}

// ---------------------------------------------------------------------------
// Advanced metrics (the game's model, not real statistics)
// ---------------------------------------------------------------------------

/** Chance of a significant injury this season: worse with low durability and with age. */
export function injuryRisk(p: PlayerDesc, idx: number): number {
  const age = ageOf(p, idx);
  return clampTo(0.02 + Math.max(0, 7 - p.profile.durability) * 0.06 + Math.max(0, age - 31) * 0.03, 0.02, 0.6);
}

/** Share of the season an injury costs, on average when one happens. */
const INJURY_SHARE = 0.35;

export function riskGrade(risk: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  return risk < 0.12 ? 'A' : risk < 0.2 ? 'B' : risk < 0.3 ? 'C' : risk < 0.42 ? 'D' : 'F';
}

export interface Metrics {
  value: number;
  /** Per-100 possessions on-court impact, plus/minus style */
  impact: { total: number; off: number; def: number };
  /** Wins he adds over a replacement-level rotation player, on an 82-game scale, before fit */
  winsAdded: number;
  /** Share of team possessions he uses while on the floor (%) */
  usage: number;
  /** True-shooting style efficiency (%) */
  efficiency: number;
  /** Expected games, of the season's length */
  games: number;
  length: number;
  risk: number;
  riskGrade: ReturnType<typeof riskGrade>;
}

export function metrics(p: PlayerDesc, idx: number): Metrics {
  const v = valueAt(p, idx);
  const g = p.profile;
  const share = p.peak > 0 ? v / p.peak : 0;
  const total = v * 0.36 - 0.8;
  const off = g.shooting + g.creation * 1.2 + g.ballNeed * 0.4;
  const def = g.defence + g.rim * 0.7 + g.rebounding * 0.3;
  const offShare = off / (off + def);
  const usage = clampTo((14 + g.creation * 0.9 + g.ballNeed * 0.9) * (0.75 + 0.25 * share), 12, 38);
  const efficiency = clampTo(51 + g.shooting * 0.8 + g.rim * 0.25 - Math.max(0, usage - 28) * 0.2 - (1 - share) * 3, 45, 66);
  const risk = injuryRisk(p, idx);
  const length = seasonLength(Math.min(idx, 23));
  return {
    value: v,
    impact: { total: r1(total), off: r1(total * offShare), def: r1(total - r1(total * offShare)) },
    winsAdded: r1(v * 0.42),
    usage: r1(usage),
    efficiency: r1(efficiency),
    games: v > 0 ? Math.round(length * (1 - risk * INJURY_SHARE)) : 0,
    length,
    risk,
    riskGrade: riskGrade(risk),
  };
}

/** Expected share of his value he is on the floor for. */
export function availability(p: PlayerDesc, idx: number): number {
  return 1 - injuryRisk(p, idx) * INJURY_SHARE;
}

export interface ProjectionYear {
  idx: number;
  age: number;
  /** Expected cast value, availability included */
  mid: number;
  low: number;
  high: number;
}

/** Expected value this season and the next `years - 1`, with a range that widens with age and injury risk. */
export function projection(p: PlayerDesc, idx: number, years = 4): ProjectionYear[] {
  return Array.from({ length: years }, (_, k) => {
    const at = idx + k;
    const age = ageOf(p, at);
    const risk = injuryRisk(p, at);
    const mid = valueAt(p, at) * (1 - risk * INJURY_SHARE);
    const spread = (1 + k * 1.3) * (0.7 + risk * 2) + Math.max(0, age - 30) * 0.35;
    return { idx: at, age, mid: r1(mid), low: r1(Math.max(0, mid - spread)), high: r1(mid + spread * 0.8) };
  });
}

/**
 * Does he miss time this season? Deterministic from the seed: low durability and
 * age make it likelier. Returns the share of the season he misses (0 when healthy).
 */
export function seasonInjury(p: PlayerDesc, idx: number, seed: number): number {
  if (hash('inj', seed, idx, p.id) >= injuryRisk(p, idx)) return 0;
  return r1(0.15 + hash('injlen', seed, idx, p.id) * 0.4);
}

// ---------------------------------------------------------------------------
// Fit beside LeBron
// ---------------------------------------------------------------------------

export type FitKey = 'spacing' | 'creation' | 'defence' | 'rim' | 'overlap';

export interface FitPart {
  /** 'role' marks a part added by the rotation or the coach's system (see FitMod) */
  key: FitKey | 'role';
  label: string;
  /** Change to the multiplier */
  delta: number;
  note: string;
}

export interface Fit {
  /** Multiplier on his value in the cast, 0.8 to 1.15 */
  mult: number;
  parts: FitPart[];
}

export const FIT_MIN = 0.8;
export const FIT_MAX = 1.15;

/**
 * How much of his value reaches the floor beside LeBron and `others` (the other
 * co-stars on the roster, without him). Shooting around LeBron helps; two
 * ball-dominant creators overlap; a roster with no rim protection values a big more.
 */
export function fitFor(p: PlayerDesc, others: PlayerDesc[], idx: number, mod: FitMod = NEUTRAL_FIT): Fit {
  const g = p.profile;
  const lbj = lebronProfile(idx);
  const mates = others.filter((o) => o.id !== p.id).map((o) => o.profile);
  const parts: FitPart[] = [];
  const weight = (key: FitKey) => (mod.weights[key] ?? 1) * (key === 'overlap' ? (mod.overlap?.[p.id] ?? 1) : 1);
  const add = (key: FitKey, label: string, delta: number, note: string) => parts.push({ key, label, delta: Math.round(delta * weight(key) * 1000) / 1000, note });

  const spacing = (g.shooting - 5.5) * 0.025;
  add('spacing', 'Spacing', spacing, g.shooting >= 7 ? 'Shooting opens the floor for his drives' : g.shooting <= 4 ? 'Defenders can sag off him into the lane' : 'An average shooter beside him');

  const otherCreators = mates.filter((m) => m.creation >= 7).length;
  let creation = (g.creation - 5) * 0.006;
  if (g.creation >= 7 && otherCreators === 0) creation += 0.025;
  add('creation', 'Secondary creation', creation, g.creation >= 7 ? (otherCreators === 0 ? 'Takes playmaking load off him' : 'Another creator, but the roster already has one') : 'Needs others to set him up');

  const defence = (g.defence - 5) * 0.015;
  add('defence', 'Defence', defence, g.defence >= 7 ? 'Can take the toughest assignment' : g.defence <= 4 ? 'A target on defence' : 'Holds his own');

  const rimNow = Math.max(lbj.rim, ...mates.map((m) => m.rim));
  let rim = 0;
  let rimNote = 'Not his job';
  if (g.rim >= 7) {
    if (rimNow < 7) {
      rim = 0.04 + (g.rim - 7) * 0.02;
      rimNote = 'The roster has no rim protection; he is it';
    } else {
      rim = -0.03;
      rimNote = 'Two bigs crowd the paint';
    }
  } else if (g.rim >= 5) rimNote = 'Some help at the rim';
  add('rim', 'Rim protection', rim, rimNote);

  const dominant = mates.filter((m) => m.ballNeed >= 7).length;
  const overlap = -Math.max(0, g.ballNeed - 5) * 0.015 - (g.ballNeed >= 7 ? dominant * 0.04 : 0);
  add('overlap', 'Ball-dominance overlap', overlap, g.ballNeed >= 7 ? (dominant ? 'Two ball-dominant creators beside LeBron: someone stands in the corner' : 'Needs the ball, and so does LeBron') : g.ballNeed <= 4 ? 'Happy without the ball' : 'Shares the ball well enough');

  for (const x of mod.extra?.[p.id] ?? []) parts.push(x);

  const sum = parts.reduce((a, x) => a + x.delta, 0);
  return { mult: Math.round(clampTo(1 + sum, FIT_MIN, FIT_MAX) * 100) / 100, parts };
}

/** Fit of every member of a group of co-stars, each against the rest. */
export function groupFit(group: PlayerDesc[], idx: number, mod: FitMod = NEUTRAL_FIT): Record<string, Fit> {
  return Object.fromEntries(group.map((p) => [p.id, fitFor(p, group, idx, mod)]));
}

/**
 * A re-weighting of the fit calculation: the head coach's system, and the roles in
 * the rotation. Each part of the fit is multiplied by its weight (1 = as before);
 * `overlap` softens or sharpens one player's ball-dominance term (a star the system
 * runs isolations for, a creator moved to the bench); `extra` adds bounded parts of
 * its own (a role he is miscast in). The default changes nothing.
 */
export interface FitMod {
  weights: Record<FitKey, number>;
  overlap?: Record<string, number>;
  extra?: Record<string, FitPart[]>;
  /** Share of a starter's minutes each co-star plays (1 = starter; a sixth man or reserve plays less) */
  minutes?: Record<string, number>;
  /** Multiplier on what role players add */
  depth?: number;
  /** Multiplier on what each prospect in development adds, by prospect id */
  youth?: Record<string, number>;
}

export const NEUTRAL_FIT: FitMod = { weights: { spacing: 1, creation: 1, defence: 1, rim: 1, overlap: 1 } };
