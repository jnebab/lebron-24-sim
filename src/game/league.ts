/**
 * Named co-stars and the rivals around him. Everything here is a pure function of
 * GameState (helpers that change state take a draft and mutate it in place, the
 * same way event `run` handlers do).
 */
import { picksAndCap } from './prices';
import { benchForTeam, reconcileBench } from './bench';
import { TEAMS, teamLabel, type Landing } from './data';
import { dealAt, describeStar, fitFor, hash, newDeal, resignCost, type Deal, type Fit, type FitMod, type PlayerDesc } from './players';
import { incumbentCoach } from './coach';
import { roleResignFactor } from './rotation';
import { STARS, STAR_BY_ID, realTeam, starValue, supportBonus, type Star } from './stars';
import type { Conf, GameState, Prospect } from './types';

export { hash };

export const MAX_COSTARS = 3;
/** Cast value a star needs to arrive with a team as one of its named co-stars. */
export const ARRIVAL_MIN = 6;
/** Below this a co-star is a role player at best: he retires or moves on. */
export const LEAVE_BELOW = 5;

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Marks a star who has left the league's star tier in this timeline. */
export const GONE = 'gone';

export const onRoster = (s: GameState, id: string) => s.costars.some((c) => c.id === id);

/** Send a star to a team in this timeline (or out of the league, with GONE). */
export function placeStar(s: GameState, id: string, teamId: string): void {
  s.starTeams[id] = teamId;
  s.movedAt ??= {};
  s.movedAt[id] = s.idx;
}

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

/** Fit of each named co-star beside LeBron and the others (by star id). */
export function rosterFits(ids: string[], idx: number, mod?: FitMod): Record<string, Fit> {
  const group = ids.map(describeStar);
  return Object.fromEntries(group.map((p) => [p.id, fitFor(p, group, idx, mod)]));
}

/** What a group of co-stars adds to the cast: each one's value times his fit. */
export function starsContribution(ids: string[], idx: number, mod?: FitMod): number {
  const fits = rosterFits(ids, idx, mod);
  return ids.reduce((a, id) => a + starValue(STAR_BY_ID[id], idx) * fits[id].mult * (mod?.minutes?.[id] ?? 1), 0);
}

/** Share of a developing player's value that reaches the floor: rookies play bench minutes behind the rotation. */
export const YOUTH_SHARE = 0.2;

/** A drafted player in development as a plain description (a real star keeps his real curve). */
export function prospectDesc(p: Prospect): PlayerDesc {
  return p.star ? describeStar(p.star) : { id: p.id, name: p.name, pos: p.pos, born: p.born, from: p.from, to: p.to, peak: p.peak, first: p.first, last: p.last, profile: p.profile };
}

/** Is he under contract (and in the league) in season `idx`? */
export function prospectActive(p: Prospect, idx: number): boolean {
  return idx >= p.first && idx >= p.deal.start && idx <= p.deal.end && (p.last === undefined || idx <= p.last);
}

/** What one developing player adds to the cast in a season. */
export function prospectValue(p: Prospect, idx: number): number {
  return prospectActive(p, idx) ? starValue(prospectDesc(p), idx) * YOUTH_SHARE : 0;
}

/** What the players you drafted add to the cast in season `idx` (they develop along their own curves). */
export function youthAt(s: Pick<GameState, 'prospects'>, idx: number, mod?: FitMod): number {
  return (s.prospects ?? []).reduce((a, p) => a + prospectValue(p, idx) * (mod?.youth?.[p.id] ?? 1), 0);
}

/** The cast meter: role players, the prospects you drafted, and what each named co-star adds this season (his value times his fit). */
export function deriveCast(s: GameState): number {
  return clamp(s.depth + youthAt(s, s.idx) + starsContribution(s.costars.map((c) => c.id), s.idx));
}

/** His contract in a season: the one this timeline wrote for him, else the contract model. */
export function contractOf(s: Pick<GameState, 'contracts'>, id: string, idx: number): Deal {
  return dealAt(describeStar(id), idx, s.contracts?.[id]);
}

/** Seasons he is signed for from `idx` on (1 = his final year), counting an extension already agreed. */
export function contractYearsLeft(s: Pick<GameState, 'contracts'>, id: string, idx: number): number {
  const deal = contractOf(s, id, idx);
  const next = s.contracts?.[id];
  if (next && next.start === deal.end + 1) return next.end - idx + 1;
  return deal.end - idx + 1;
}

/** Stars (anywhere in the league) whose deals end with season `idx`: free agents in the summer after it. */
export function expiringAfter(s: GameState, idx: number): PlayerDesc[] {
  return STARS.filter((st) => whereIs(s, st, idx) !== null && contractYearsLeft(s, st.id, idx) === 1).map((st) => describeStar(st.id));
}

export function syncCast(s: GameState): void {
  s.cast = deriveCast(s);
  // The bench always adds up to depth. Every path that changes depth squares the bench up itself, with
  // the cause; this is the safety net (and a no-op when they did).
  reconcileBench(s, { key: 'sync', cause: 'sync' });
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
  delete s.movedAt?.[star.id];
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
  for (const c of s.costars) placeStar(s, c.id, from);
  if (s.costars.length) s.news.push(`${names(s.costars.map((c) => STAR_BY_ID[c.id].name))} stayed behind in ${TEAMS[from].city}.`);
  s.costars = [];
  // Drafted players belong to the franchise and stay behind too (a drafted star joins its roster).
  if (s.prospects?.length) {
    for (const p of s.prospects) if (p.star) placeStar(s, p.star, from);
    s.news.push(`The players you drafted in ${TEAMS[from].city} stayed with the franchise.`);
    s.prospects = [];
  }
  s.teamId = to.teamId;
  s.depth = to.depth;
  benchForTeam(s, to.teamId, to.depth);
  s.assets = to.assets;
  // The new team has its own head coach.
  s.coach = incumbentCoach(s.career, to.teamId, s.idx);
  const arriving = arrivalsFor(s, to.teamId);
  for (const st of arriving) s.costars.push({ id: st.id, since: s.idx });
  if (arriving.length) s.news.push(`Joined ${names(arriving.map((x) => x.name))} in ${TEAMS[to.teamId].city}.`);
  syncCast(s);
  return arriving.map((x) => x.name);
}

/** Projected cast for a landing spot, for hints and for his own choice of team. */
export function landingCast(s: GameState, to: Landing): number {
  return clamp(to.depth + starsContribution(arrivalsFor(s, to.teamId).map((st) => st.id), s.idx));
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
      placeStar(s, c.id, GONE);
    } else if (!freeAgency(s, st)) keep.push(c);
  }
  s.costars = keep;
  for (const st of STARS) {
    if (s.costars.length >= MAX_COSTARS) break;
    if (onRoster(s, st.id) || s.starTeams[st.id]) continue;
    // This summer's rookies arrive through the draft room, not by default.
    if (st.drafted?.idx === s.idx) continue;
    const now = realTeam(st, s.idx, s.teamId, true);
    const before = realTeam(st, s.idx - 1, s.teamId, true);
    if (now === s.teamId && before !== s.teamId && starValue(st, s.idx) >= ARRIVAL_MIN) {
      s.costars.push({ id: st.id, since: s.idx });
      s.news.push(before ? `${st.name} arrived from ${teamLabel(before, s.idx)}.` : `${st.name} joined as a rookie.`);
    }
  }
  syncCast(s);
}

/**
 * A co-star whose deal ran out last season and was not extended early becomes a
 * free agent. When this summer's free-agency board is open he waits on it (you
 * re-sign him or let him go there; if you do neither, `resolveOwnFreeAgent` applies
 * the July default when the season starts). Returns true when he leaves now.
 */
function freeAgency(s: GameState, st: Star): boolean {
  if (contractYearsLeft(s, st.id, s.idx - 1) !== 1) return false;
  const p = describeStar(st.id);
  s.contracts ??= {};
  // His cap hold: the deal he would sign now (the board shows it; re-signing confirms it).
  s.contracts[st.id] = newDeal(p, s.idx);
  if (s.fa && s.fa.idx === s.idx && s.fa.teamId === s.teamId) {
    if (!s.fa.pending.includes(st.id)) s.fa.pending.push(st.id);
    return false;
  }
  return !resolveOwnFreeAgent(s, st.id, s.assets >= resignCost(p, s.idx, false));
}

/** Where a star who leaves you in free agency signs (deterministic, never your team). */
export function walkTo(s: GameState, id: string): string {
  const pool = Object.keys(TEAMS).filter((t) => t !== s.teamId);
  return pool[Math.floor(hash('fa', s.idx, id) * pool.length)];
}

/**
 * Re-sign one of your own co-stars whose deal ran out (at the July price), or let
 * him walk to another team. Returns true when he stays.
 */
export function resolveOwnFreeAgent(s: GameState, id: string, keep: boolean): boolean {
  const st = STAR_BY_ID[id];
  const p = describeStar(id);
  // A co-star unhappy with his role last season asks for more to stay.
  const cost = Math.round(resignCost(p, s.idx, false) * roleResignFactor(s, id));
  if (s.fa) s.fa.pending = s.fa.pending.filter((x) => x !== id);
  if (keep && s.assets >= cost) {
    s.assets = clamp(s.assets - cost);
    s.contracts ??= {};
    s.contracts[id] = newDeal(p, s.idx);
    s.news.push(`${st.name}'s contract ran out; he re-signed in July for ${picksAndCap(cost)}.`);
    return true;
  }
  const to = walkTo(s, id);
  s.costars = s.costars.filter((c) => c.id !== id);
  placeStar(s, id, to);
  s.news.push(keep ? `${st.name}'s contract ran out and there was no cap room to keep him: he signed with ${teamLabel(to, s.idx)}.` : `You let ${st.name} walk in free agency: he signed with ${teamLabel(to, s.idx)}.`);
  syncCast(s);
  return false;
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
