/**
 * The front office's data room: scouting cards for any star in any season of this
 * timeline, the team-needs report, and projections (expected wins, title odds and
 * a three-year outlook) for the current roster or any hypothetical one.
 *
 * Pure functions of GameState. Title odds use a private, throwaway generator, so
 * looking at numbers never moves the save's rng.
 */
import { SEASONS, TEAMS, seasonLength } from './data';
import { expectedWins82, overall, playoffCutoff, playoffPower, teamRating } from './engine';
import { conferenceRivals, contractOf, contractYearsLeft, onRoster, rosterFits, whereIs, youthAt, type Rival } from './league';
import {
  TIER_LABEL,
  ageOf,
  availability,
  describeStar,
  fitFor,
  gradeNow,
  hash,
  injuryRisk,
  lebronProfile,
  metrics,
  projection,
  valueAt,
  type Deal,
  type Fit,
  type FitMod,
  type Metrics,
  type PlayerDesc,
  type ProjectionYear,
} from './players';
import { SERIES_SCALE } from './playoffs';
import { STAR_BY_ID, realTeam, starTrend } from './stars';
import { floorEffects, floorMod } from './rotation';
import type { Conf, GameState, PlayoffLevel, Rng } from './types';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------
// Rosters, real and hypothetical
// ---------------------------------------------------------------------------

/** A roster to evaluate: named co-stars, role-player depth, and where any departing stars went. */
export interface Roster {
  costars: string[];
  depth: number;
  /** His trust after the move (defaults to the current value) */
  trust?: number;
  /** Stars leaving his team: star id -> the team they join */
  moves?: Record<string, string>;
  /** What drafted players in development add (defaults to the ones on the roster, at the season asked about) */
  youth?: number;
}

export function currentRoster(s: GameState): Roster {
  return { costars: s.costars.map((c) => c.id), depth: s.depth };
}

/** His fit beside LeBron and the co-stars in `ids` (he is left out of the list if he is in it). */
export function rosterFitsFor(id: string, ids: string[], idx: number): Fit {
  return fitFor(describeStar(id), ids.filter((x) => x !== id).map(describeStar), idx);
}

/** A copy of the state with a different roster, for projections only (never saved). */
export function withRoster(s: GameState, r: Roster): GameState {
  const starTeams = { ...s.starTeams };
  for (const [id, team] of Object.entries(r.moves ?? {})) starTeams[id] = team;
  for (const id of r.costars) delete starTeams[id];
  const costars = r.costars.map((id) => s.costars.find((c) => c.id === id) ?? { id, since: s.idx });
  const h: GameState = { ...s, costars, depth: r.depth, starTeams, trust: r.trust ?? s.trust };
  const fits = rosterFits(r.costars, s.idx);
  h.cast = Math.round(clamp(r.depth + (r.youth ?? youthAt(s, s.idx)) + r.costars.reduce((a, id) => a + valueAt(STAR_BY_ID[id], s.idx) * fits[id].mult, 0), 0, 100));
  return h;
}

// ---------------------------------------------------------------------------
// Scouting cards
// ---------------------------------------------------------------------------

/** The state-free part of a card: works for any described player (stars, prospects, role players). */
export interface PlayerReport {
  p: PlayerDesc;
  idx: number;
  age: number;
  trend: ReturnType<typeof starTrend>;
  metrics: Metrics;
  projection: ProjectionYear[];
  /** Fit beside LeBron and `others` */
  fit: Fit;
  /** Value times fit: what he would add to the cast */
  adjusted: number;
  grades: Record<'shooting' | 'creation' | 'defence' | 'rim' | 'rebounding', number>;
}

export function playerReport(p: PlayerDesc, idx: number, others: PlayerDesc[], mod?: FitMod): PlayerReport {
  const fit = fitFor(p, others, idx, mod);
  const m = metrics(p, idx);
  return {
    p,
    idx,
    age: ageOf(p, idx),
    trend: starTrend(p, idx),
    metrics: m,
    projection: projection(p, idx, 4),
    fit,
    adjusted: r1(m.value * fit.mult),
    grades: {
      shooting: gradeNow(p, 'shooting', idx),
      creation: gradeNow(p, 'creation', idx),
      defence: gradeNow(p, 'defence', idx),
      rim: gradeNow(p, 'rim', idx),
      rebounding: gradeNow(p, 'rebounding', idx),
    },
  };
}

export interface ScoutingCard extends PlayerReport {
  teamId: string | null;
  onYourTeam: boolean;
  seasonsWithTeam: number;
  /** He was already with this team before 2003-04 (the stint data starts there), so the count is a minimum */
  sinceBefore2003: boolean;
  deal: Deal;
  yearsLeft: number;
  expiring: boolean;
  tierLabel: string;
}

function seasonsWithTeam(s: GameState, id: string, teamId: string | null, idx: number): { n: number; before: boolean } {
  if (!teamId) return { n: 0, before: false };
  const mine = s.costars.find((c) => c.id === id);
  if (mine) return { n: idx - mine.since + 1, before: false };
  if (s.starTeams[id]) return { n: idx - (s.movedAt?.[id] ?? idx) + 1, before: false };
  const st = STAR_BY_ID[id];
  let n = 0;
  let k = idx;
  for (; k >= st.first && realTeam(st, k, s.teamId) === teamId; k--) n++;
  // Reaching 2003-04 on his first recorded stint, as a veteran who did not arrive that season,
  // means he joined before the window starts.
  const before = k < 0 && st.first === 0 && !st.draft2003 && !st.teams[0].mid;
  return { n: Math.max(1, n), before };
}

/** A scouting card for a star in this timeline, fitted against his current roster. */
export function scoutingCard(s: GameState, id: string, idx = s.idx): ScoutingCard {
  const p = describeStar(id);
  const others = s.costars.filter((c) => c.id !== id).map((c) => describeStar(c.id));
  const teamId = whereIs(s, STAR_BY_ID[id], idx);
  const deal = contractOf(s, id, idx);
  const tenure = seasonsWithTeam(s, id, teamId, idx);
  return {
    // Fit on the floor: the coach's system and the rotation, as the Trade Desk's projections use them.
    ...playerReport(p, idx, others, idx === s.idx && s.coach ? floorMod(s, [...others.map((o) => o.id), id]) : undefined),
    teamId,
    onYourTeam: onRoster(s, id),
    seasonsWithTeam: tenure.n,
    sinceBefore2003: tenure.before,
    deal,
    yearsLeft: contractYearsLeft(s, id, idx),
    expiring: contractYearsLeft(s, id, idx) === 1,
    tierLabel: `${TIER_LABEL[deal.tier]}${deal.rookie ? ' (rookie scale)' : ''}`,
  };
}

// ---------------------------------------------------------------------------
// Team needs
// ---------------------------------------------------------------------------

export type NeedKey = 'spacing' | 'creation' | 'defence' | 'rim' | 'depth';

export interface Need {
  key: NeedKey;
  label: string;
  /** 0-10 */
  score: number;
  lacking: boolean;
  note: string;
}

/** What a roster has and lacks around LeBron. */
export function teamNeeds(s: GameState, r: Roster = currentRoster(s)): Need[] {
  const lbj = lebronProfile(s.idx);
  const stars = r.costars.map(describeStar);
  const weights = [20, ...stars.map((p) => valueAt(p, s.idx))];
  const total = weights.reduce((a, w) => a + w, 0);
  const avg = (key: 'shooting' | 'defence') => (lbj[key] * 20 + stars.reduce((a, p) => a + p.profile[key] * valueAt(p, s.idx), 0)) / total;
  const depthShift = (r.depth - 35) * 0.04;
  const spacing = clamp(avg('shooting') + depthShift, 0, 10);
  const creation = clamp(stars.length ? Math.max(...stars.map((p) => p.profile.creation)) : 3 + r.depth * 0.02, 0, 10);
  const defence = clamp(avg('defence') + depthShift * 0.75, 0, 10);
  const rim = Math.max(lbj.rim, ...stars.map((p) => p.profile.rim));
  const depth = clamp(r.depth / 7, 0, 10);
  const need = (key: NeedKey, label: string, score: number, bar: number, good: string, bad: string): Need => ({ key, label, score: r1(score), lacking: score < bar, note: score < bar ? bad : good });
  return [
    need('spacing', 'Spacing', spacing, 5.5, 'Enough shooting to keep the lane open for him', 'Not enough shooting: defences pack the paint against him'),
    need('creation', 'Secondary creation', creation, 6, 'Someone else can run the offence when he sits', 'Nobody else creates: every possession runs through him'),
    need('defence', 'Defence', defence, 5.5, 'The rotation can get stops', 'Opponents score too easily'),
    need('rim', 'Rim protection', rim, 7, 'A real shot-blocker anchors the paint', 'No rim protector: a big would be worth more here'),
    need('depth', 'Depth', depth, 5, 'A bench that holds leads', 'Thin bench: the starters carry too many minutes'),
  ];
}

// ---------------------------------------------------------------------------
// Projections
// ---------------------------------------------------------------------------

/** A private generator for projections (mulberry32). Never the save's rng. */
export function throwaway(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RivalOutlook {
  teamId: string;
  conf: Conf;
  wins: number;
  titleOdds: number;
  stars: string[];
}

export interface SeasonProjection {
  /** The cast meter for this roster */
  cast: number;
  /** Cast after expected time missed through injury */
  expectedCast: number;
  /** Expected wins, in this season's games */
  wins: number;
  wins82: number;
  playoffOdds: number;
  finalsOdds: number;
  titleOdds: number;
  /** Chance of getting at least this far: 1 the playoffs, 2 a round won, 3 the conference finals, 4 the Finals, 5 the title */
  reach: number[];
  /** The top three in each conference */
  rivals: RivalOutlook[];
}

/** Expected cast for a roster: depth plus each co-star's value, fit and availability. */
export function expectedCast(s: GameState, r: Roster, idx = s.idx, mod?: FitMod): number {
  // `mod`: the coach's system and the rotation (see rotation.ts floorMod); none = the plain cast.
  const fits = rosterFits(r.costars, idx, mod);
  return clamp(r.depth * (mod?.depth ?? 1) + (r.youth ?? youthAt(s, idx, mod)) + r.costars.reduce((a, id) => a + valueAt(STAR_BY_ID[id], idx) * fits[id].mult * (mod?.minutes?.[id] ?? 1) * availability(describeStar(id), idx), 0), 0, 100);
}

/** A stream of its own for one trial of a seeded projection, so two versions of a plan meet the same luck. */
const trialSeed = (seed: number, t: number) => (seed + Math.imul(t + 1, 0x9e3779b1)) | 0;

/**
 * The postseason as `playoffs` in engine.ts plays it, without the story of it: the same dice
 * in the same order and the same result, for projections that play it hundreds of times.
 */
export function quickPlayoffs(s: GameState, power: number | null, rng: Rng, rivalsBy: Record<Conf, Rival[]>): { level: PlayoffLevel; champion: string } {
  type Side = Pick<Rival, 'teamId' | 'strength'>;
  const conf = TEAMS[s.teamId].conf;
  const me: Side | null = power === null ? null : { teamId: s.teamId, strength: power };
  let won = 0;
  const series = (a: Side, b: Side): Side => {
    const gap = a.strength + (a === me ? 0 : rng() * 4 - 2) - (b.strength + (b === me ? 0 : rng() * 4 - 2));
    const winner = rng() < 1 / (1 + Math.exp(-gap / SERIES_SCALE)) ? a : b;
    // How many games it took.
    rng();
    if (winner === me) won++;
    return winner;
  };
  const confChamp = (side: Conf): Side => {
    let f: Side[] = rivalsBy[side];
    if (me && side === conf) {
      let at = 7;
      while (at > 0 && f[at - 1].strength < me.strength) at--;
      f = [...f.slice(0, at), me, ...f.slice(at, 7)];
    }
    // A round is over before the next one starts, so the dice fall in the same order.
    const [a, b, c, d] = [series(f[0], f[7]), series(f[3], f[4]), series(f[2], f[5]), series(f[1], f[6])];
    const top = series(a, b);
    return series(top, series(c, d));
  };
  const east = confChamp('E');
  const champ = series(east, confChamp('W'));
  return { level: (!me ? 0 : champ === me ? 5 : won + 1) as PlayoffLevel, champion: champ.teamId };
}

/**
 * The coming season for a roster: expected wins from the season simulator's own
 * formulas, and playoff, Finals and title odds from a Monte Carlo over the bracket.
 *
 * With a `seed`, every trial has its own stream and each co-star's injury luck is
 * his own, so two plans or rosters given the same seed meet the same luck and the
 * difference between them is the effect of the change, not noise. A seeded
 * projection at the deadline also counts the record already on the board.
 */
export function projectSeason(s: GameState, r: Roster = currentRoster(s), trials = 300, seed?: number): SeasonProjection {
  const h = withRoster(s, r);
  // On the floor: the coach's system, the rotation and his ratings (neutral = the plain cast).
  const mod = h.coach ? floorMod(h, r.costars) : undefined;
  const exp = expectedCast(h, r, h.idx, mod);
  const { wins82, rating } = expectedWins82(h, exp);
  const extra = h.coach ? floorEffects(h, r.costars).playoff : 0;
  const len = seasonLength(h.idx);
  const rivalsBy: Record<Conf, ReturnType<typeof conferenceRivals>> = { E: conferenceRivals(h, 'E'), W: conferenceRivals(h, 'W') };
  const fits = rosterFits(r.costars, h.idx, mod);
  const pieces = r.costars.map((id) => ({ risk: injuryRisk(describeStar(id), h.idx), v: valueAt(STAR_BY_ID[id], h.idx) * fits[id].mult * (mod?.minutes?.[id] ?? 1) }));
  const ovr = overall(h);
  const rng = throwaway(Math.floor(hash('odds', h.idx, h.teamId, r.costars.join(','), Math.round(r.depth), h.trust, h.wear) * 2 ** 31));
  const champs: Record<string, number> = {};
  let made = 0;
  let finals = 0;
  let titles = 0;
  const reach = [0, 0, 0, 0, 0, 0];
  const cutoff = playoffCutoff(h);
  const luck = seed === undefined ? [] : r.costars.map((id) => Math.floor(hash('luck', id) * 2 ** 31));
  // Seeded, at the deadline: the first stretch is on the board and only the rest can change.
  const run = seed !== undefined && h.phase === 'midseason' && h.run?.idx === h.idx ? h.run : null;
  const left = run ? (len - run.marks[1]) / len : 1;
  const banked = run ? (run.locked.wins * 82) / len + ((h.mods.wins - run.modsAtStart.wins) * run.marks[1]) / len : 0;
  for (let t = 0; t < trials; t++) {
    const roll = seed === undefined ? rng : throwaway(trialSeed(seed, t));
    let cast = r.depth * (mod?.depth ?? 1);
    pieces.forEach((x, i) => {
      const own = seed === undefined ? rng : throwaway(trialSeed(seed ^ luck[i], t));
      cast += x.v * (own() < x.risk ? 1 - (0.15 + own() * 0.4) : 1);
    });
    const rt = teamRating(h, ovr, clamp(cast, 0, 100));
    const w = banked + (wins82 + (rt - rating) + (roll() * 8 - 4)) * left;
    const res = quickPlayoffs(h, w >= cutoff ? playoffPower(h, rt, extra) : null, roll, rivalsBy);
    champs[res.champion] = (champs[res.champion] ?? 0) + 1;
    if (res.level >= 1) made++;
    if (res.level >= 4) finals++;
    if (res.level === 5) titles++;
    for (let k = 0; k <= res.level; k++) reach[k]++;
  }
  const rivals: RivalOutlook[] = (['E', 'W'] as Conf[]).flatMap((conf) =>
    rivalsBy[conf].slice(0, 3).map((x) => ({ teamId: x.teamId, conf, wins: Math.round((clamp(x.strength, 12, 70) / 82) * len), titleOdds: (champs[x.teamId] ?? 0) / trials, stars: x.stars.filter((id) => valueAt(STAR_BY_ID[id], h.idx) >= 6) })),
  );
  const total82 = run ? banked + wins82 * left : wins82;
  return {
    cast: h.cast,
    expectedCast: r1(exp),
    wins: Math.round((total82 / 82) * len),
    wins82: r1(total82),
    playoffOdds: made / trials,
    finalsOdds: finals / trials,
    titleOdds: titles / trials,
    reach: reach.map((n) => n / trials),
    rivals,
  };
}

export interface OutlookYear {
  idx: number;
  cast: number;
  wins82: number;
  /** Co-stars whose deals run out before that season (they may not be there) */
  expiring: string[];
}

/**
 * The next `years` seasons for a roster if nothing else changes: role players age
 * out, stars rise and fade along their curves, and LeBron gets older.
 */
export function outlook(s: GameState, r: Roster = currentRoster(s), years = 3): OutlookYear[] {
  const h = withRoster(s, r);
  const out: OutlookYear[] = [];
  let depth = r.depth;
  for (let k = 1; k <= years && s.idx + k < SEASONS; k++) {
    const at = s.idx + k;
    depth = Math.max(0, depth - (3 + depth * 0.08));
    const alive = r.costars.filter((id) => valueAt(STAR_BY_ID[id], at) > 0);
    const future: GameState = { ...h, idx: at, mods: { ppg: 0, wins: 0, rest: 0 } };
    const cast = expectedCast(h, { costars: alive, depth }, at, h.coach ? floorMod(future, alive) : undefined);
    out.push({ idx: at, cast: Math.round(cast), wins82: r1(expectedWins82(future, cast).wins82), expiring: alive.filter((id) => s.idx + contractYearsLeft(s, id, s.idx) - 1 < at) });
  }
  return out;
}
