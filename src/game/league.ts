/**
 * Named co-stars and the rivals around him. Everything here is a pure function of
 * GameState (helpers that change state take a draft and mutate it in place, the
 * same way event `run` handlers do).
 */
import { TEAMS, teamLabel, type Landing } from './data';
import { STARS, STAR_BY_ID, realTeam, starValue, supportBonus, type Star } from './stars';
import type { Conf, GameState } from './types';

export const MAX_COSTARS = 3;
/** Cast value a star needs to arrive with a team as one of its named co-stars. */
export const ARRIVAL_MIN = 6;
/** Below this a co-star is a role player at best: he retires or moves on. */
export const LEAVE_BELOW = 5;
/** Smallest value worth offering in a trade ("a proven star"). */
const OFFER_MIN = 10;

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Small stable hash, so choices and rival noise do not consume the game's rng. */
export function hash(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/** Marks a star who has left the league's star tier in this timeline. */
export const GONE = 'gone';

export const onRoster = (s: GameState, id: string) => s.costars.some((c) => c.id === id);

/** Where a star plays in this timeline in a given season (null if out of the league). */
export function whereIs(s: GameState, star: Star, idx = s.idx, lebronTeam = s.teamId): string | null {
  if (idx < star.first || (star.last !== undefined && idx > star.last)) return null;
  if (onRoster(s, star.id)) return s.teamId;
  const moved = s.starTeams[star.id];
  if (moved) return moved === GONE ? null : moved;
  return realTeam(star, idx, lebronTeam);
}

export function costarValue(s: GameState, id: string, idx = s.idx): number {
  return starValue(STAR_BY_ID[id], idx);
}

/** The cast meter: role players plus what each named co-star is worth this season. */
export function deriveCast(s: GameState): number {
  return clamp(s.depth + s.costars.reduce((a, c) => a + costarValue(s, c.id), 0));
}

export function syncCast(s: GameState): void {
  s.cast = deriveCast(s);
}

/** Stars who would be on `teamId` this season if he played there. */
export function arrivalsFor(s: GameState, teamId: string, idx = s.idx): Star[] {
  return STARS.filter((st) => !onRoster(s, st.id))
    .filter((st) => (s.starTeams[st.id] ?? realTeam(st, idx, teamId, true)) === teamId)
    .filter((st) => starValue(st, idx) >= ARRIVAL_MIN)
    .sort((a, b) => starValue(b, idx) - starValue(a, idx))
    .slice(0, MAX_COSTARS);
}

/** "Wade and Bosh" */
export function names(list: string[]): string {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

export function addCostar(s: GameState, star: Star, why: string): void {
  if (onRoster(s, star.id) || s.costars.length >= MAX_COSTARS) return;
  delete s.starTeams[star.id];
  s.costars.push({ id: star.id, since: s.idx });
  s.news.push(why);
  syncCast(s);
}

/**
 * Move him (and you) to a new franchise. The co-stars stay behind with the team he
 * left; whoever the new team really had that season is waiting for him.
 */
export function relocate(s: GameState, to: Landing): string[] {
  const from = s.teamId;
  for (const c of s.costars) s.starTeams[c.id] = from;
  if (s.costars.length) s.news.push(`${names(s.costars.map((c) => STAR_BY_ID[c.id].name))} stayed behind in ${TEAMS[from].city}.`);
  s.costars = [];
  s.teamId = to.teamId;
  s.depth = to.depth;
  s.assets = to.assets;
  const arriving = arrivalsFor(s, to.teamId);
  for (const st of arriving) s.costars.push({ id: st.id, since: s.idx });
  if (arriving.length) s.news.push(`Joined ${names(arriving.map((x) => x.name))} in ${TEAMS[to.teamId].city}.`);
  syncCast(s);
  return arriving.map((x) => x.name);
}

/** Projected cast for a landing spot, for hints and for his own choice of team. */
export function landingCast(s: GameState, to: Landing): number {
  return clamp(to.depth + arrivalsFor(s, to.teamId).reduce((a, st) => a + starValue(st, s.idx), 0));
}

/**
 * The summer's roster churn: co-stars age out, and stars who really joined his
 * team this season (traded or drafted there in real life) arrive.
 */
export function rosterTurnover(s: GameState): void {
  const keep = [];
  for (const c of s.costars) {
    const st = STAR_BY_ID[c.id];
    const v = starValue(st, s.idx);
    if (st.last !== undefined && s.idx > st.last) s.news.push(`${st.name} retired.`);
    else if (v < LEAVE_BELOW) {
      s.news.push(`${st.name}, past his best, moved on.`);
      s.starTeams[c.id] = GONE;
    } else keep.push(c);
  }
  s.costars = keep;
  for (const st of STARS) {
    if (s.costars.length >= MAX_COSTARS) break;
    if (onRoster(s, st.id) || s.starTeams[st.id]) continue;
    const now = realTeam(st, s.idx, s.teamId, true);
    const before = realTeam(st, s.idx - 1, s.teamId, true);
    if (now === s.teamId && before !== s.teamId && starValue(st, s.idx) >= ARRIVAL_MIN) {
      s.costars.push({ id: st.id, since: s.idx });
      s.news.push(before ? `${st.name} arrived from ${teamLabel(before, s.idx)}.` : `${st.name} joined as a rookie.`);
    }
  }
  syncCast(s);
}

/** What a trade for him costs in picks and cap: steeper for better players. */
export function starCost(value: number): number {
  return Math.round(value * 1.7 + 5);
}

/**
 * Two or three proven stars who are not on his team, chosen per summer. The pick is
 * a stable function of state so the same offers show until the memo is answered.
 */
export function starOffers(s: GameState, salt: string, n = 3): Star[] {
  if (s.costars.length >= MAX_COSTARS) return [];
  // In his first five seasons (act 1) no established star waives a no-trade clause to
  // join a teenager's team: only second-tier and rising stars are on the market.
  const ceiling = s.idx <= 4 ? 15 : 100;
  const pool = STARS.filter((st) => !onRoster(s, st.id) && starValue(st, s.idx) >= OFFER_MIN && starValue(st, s.idx) <= ceiling)
    .filter((st) => {
      const t = whereIs(s, st);
      return t !== null && t !== s.teamId;
    })
    .map((st) => ({ st, r: hash(s.idx, s.teamId, s.history.length, salt, st.id) }))
    .sort((a, b) => a.r - b.r)
    .slice(0, n)
    .map((x) => x.st);
  return pool.sort((a, b) => starValue(b, s.idx) - starValue(a, s.idx));
}

export function offerLabel(s: GameState, st: Star): string {
  const t = whereIs(s, st);
  return `${st.name} (${st.pos}, ${t && TEAMS[t] ? teamLabel(t, s.idx) : 'free agent'})`;
}

// ---------------------------------------------------------------------------
// Rivals
// ---------------------------------------------------------------------------

export interface Rival {
  teamId: string;
  strength: number;
  stars: string[];
}

/** A starless team is a fringe playoff side; stars carry everyone else. */
const RIVAL_BASE = 35;
/** Season-to-season luck for every team: health, coaching, depth we do not model. */
const RIVAL_SPREAD = 8;
/** Converts cast value into wins: the best player counts fully, the third much less. */
const STAR_WEIGHTS = [1.15, 0.6, 0.3];
const RIVAL_K = 0.9;

/** Every other team's strength this season, on the same scale as his team's wins. */
export function rivalField(s: GameState, idx = s.idx): Rival[] {
  const byTeam: Record<string, Star[]> = {};
  for (const st of STARS) {
    if (onRoster(s, st.id)) continue;
    const t = whereIs(s, st, idx);
    if (!t || t === s.teamId || !TEAMS[t]) continue;
    (byTeam[t] ??= []).push(st);
  }
  return Object.keys(TEAMS)
    .filter((id) => id !== s.teamId)
    .map((id) => {
      const stars = (byTeam[id] ?? []).sort((a, b) => starValue(b, idx) - starValue(a, idx));
      const power = stars.slice(0, 3).reduce((a, st, i) => a + starValue(st, idx) * STAR_WEIGHTS[i], 0);
      const luck = (hash('rival', id, idx) - 0.5) * RIVAL_SPREAD;
      return { teamId: id, strength: RIVAL_BASE + luck + power * RIVAL_K + supportBonus(id, idx), stars: stars.map((x) => x.id) };
    });
}

export function conferenceRivals(s: GameState, conf: Conf, idx = s.idx): Rival[] {
  return rivalField(s, idx)
    .filter((r) => TEAMS[r.teamId].conf === conf)
    .sort((a, b) => b.strength - a.strength);
}
