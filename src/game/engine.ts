import {
  DYNASTIES,
  GHOST,
  LOTTERY,
  OVR_CURVE,
  PPG_CURVE,
  SEASONS,
  TEAMS,
  actAt,
  ageAt,
  contenders,
  ownLabels,
  seasonLength,
} from './data';
import { EVENTS, MIDSEASON_HINGE, OFFSEASON_HINGE, actPoolIds, midPoolIds } from './events';
import type { Conf, Delta, Effects, GameState, PlayoffLevel, Rng, SeasonRecord } from './types';

export const SAVE_VERSION = 1;

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const METERS = ['trust', 'cast', 'assets', 'patience', 'wear'] as const;

/** Deterministic generator whose position lives in the save, so reloads do not reroll. */
export function rngFor(s: GameState): Rng {
  return () => {
    s.seed = (s.seed + 0x6d2b79f5) | 0;
    let t = s.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function snapshot(s: GameState): Record<(typeof METERS)[number], number> {
  return { trust: s.trust, cast: s.cast, assets: s.assets, patience: s.patience, wear: s.wear };
}

function diff(before: ReturnType<typeof snapshot>, s: GameState): Delta[] {
  return METERS.map((key) => ({ key, amount: Math.round(s[key] - before[key]) })).filter((d) => d.amount !== 0);
}

function applyEffects(s: GameState, fx: Effects): void {
  for (const key of METERS) {
    const v = fx[key];
    if (v) s[key] = clamp(s[key] + v);
  }
  s.mods.ppg += fx.ppg ?? 0;
  s.mods.wins += fx.wins ?? 0;
  s.mods.rest += fx.rest ?? 0;
  if (fx.flag && !s.flags.includes(fx.flag)) s.flags.push(fx.flag);
  if (fx.fork) s.forks.push({ idx: s.idx, text: fx.fork });
}

// ---------------------------------------------------------------------------
// Setup and inbox
// ---------------------------------------------------------------------------

export function newGame(mode: 'history' | 'lottery', seed: number): GameState {
  const s: GameState = {
    version: SAVE_VERSION,
    seed: seed | 0,
    phase: 'offseason',
    idx: 0,
    teamId: 'CLE',
    originTeamId: 'CLE',
    trust: 55,
    cast: 34,
    assets: 40,
    patience: 80,
    wear: 0,
    workload: 'standard',
    mods: { ppg: 0, wins: 0, rest: 0 },
    inbox: [],
    used: [],
    flags: [],
    history: [],
    forks: [],
    stints: [],
  };
  let pick = LOTTERY[0];
  if (mode === 'lottery') {
    s.flags.push('lottery_spin');
    const rng = rngFor(s);
    const total = LOTTERY.reduce((a, t) => a + t.weight, 0);
    let roll = rng() * total;
    for (const t of LOTTERY) {
      roll -= t.weight;
      if (roll <= 0) {
        pick = t;
        break;
      }
    }
  }
  s.teamId = s.originTeamId = pick.teamId;
  s.cast = pick.cast;
  s.assets = pick.assets;
  s.patience = pick.patience;
  s.stints.push({ teamId: pick.teamId, fromIdx: 0 });
  if (pick.teamId !== 'CLE') {
    s.forks.push({ idx: 0, text: `2003: the lottery sent him to ${TEAMS[pick.teamId].city} instead of Cleveland.` });
  }
  buildOffseason(s);
  return s;
}

function pickFromPool(s: GameState, ids: string[], rng: Rng): string {
  let fresh = ids.filter((id) => !s.used.includes(id));
  if (fresh.length === 0) {
    s.used = s.used.filter((id) => !ids.includes(id));
    fresh = ids;
  }
  const id = fresh[Math.floor(rng() * fresh.length)];
  s.used.push(id);
  return id;
}

function buildOffseason(s: GameState): void {
  const rng = rngFor(s);
  const ids: string[] = [];
  const hinge = OFFSEASON_HINGE[s.idx];
  if (s.idx === 0) ids.push('welcome');
  else if (s.patience <= 0 && !hinge?.startsWith('fa')) ids.push('hotseat');
  if (hinge) ids.push(hinge);
  else if (s.idx > 0) ids.push(pickFromPool(s, actPoolIds(actAt(s.idx).n), rng));
  ids.push('roster', 'workload');
  s.phase = 'offseason';
  s.inbox = ids.map((id) => ({ id }));
}

function buildMidseason(s: GameState): void {
  const rng = rngFor(s);
  const id = MIDSEASON_HINGE[s.idx] ?? pickFromPool(s, midPoolIds(actAt(s.idx).n), rng);
  s.phase = 'midseason';
  s.inbox = [{ id }];
}

/** A message is locked while an earlier blocking message is unanswered. */
export function isLocked(s: GameState, itemId: string): boolean {
  for (const item of s.inbox) {
    if (item.id === itemId) return false;
    if (!item.resolved && EVENTS[item.id].blocking) return true;
  }
  return false;
}

export function inboxDone(s: GameState): boolean {
  return s.inbox.every((i) => i.resolved);
}

export function choose(prev: GameState, itemId: string, choiceId: string): GameState {
  const s = structuredClone(prev);
  const item = s.inbox.find((i) => i.id === itemId);
  if (!item || item.resolved || isLocked(s, itemId)) return prev;
  const choice = EVENTS[itemId].choices(s).find((c) => c.id === choiceId);
  if (!choice || (choice.needAssets ?? 0) > s.assets) return prev;
  const before = snapshot(s);
  if (choice.effects) applyEffects(s, choice.effects);
  const custom = choice.run?.(s, rngFor(s));
  item.resolved = { choiceId, label: choice.label, outcome: custom || choice.outcome || '', deltas: diff(before, s) };
  return s;
}

/** Offseason -> midseason -> recap -> next offseason (or the finale). */
export function advance(prev: GameState): GameState {
  if (prev.phase !== 'recap' && !inboxDone(prev)) return prev;
  const s = structuredClone(prev);
  if (s.phase === 'offseason') buildMidseason(s);
  else if (s.phase === 'midseason') simulateSeason(s);
  else if (s.phase === 'recap') {
    if (s.idx >= SEASONS - 1) {
      s.phase = 'finale';
      s.inbox = [];
    } else {
      s.idx += 1;
      s.mods = { ppg: 0, wins: 0, rest: 0 };
      buildOffseason(s);
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
// Season simulation
// ---------------------------------------------------------------------------

export function overall(s: GameState): number {
  return OVR_CURVE[s.idx] - Math.max(0, s.wear - 50) * 0.15;
}

function teamRating(s: GameState, ovr: number): number {
  // Depth past a contender-level cast has diminishing returns.
  const depth = Math.min(s.cast, 70) + Math.max(0, s.cast - 70) * 0.5;
  return 14 + (ovr - 80) * 1.4 + depth * 0.42 + (s.trust - 50) * 0.06;
}

const ROUND_NAMES = ['first round', 'second round', 'conference finals', 'Finals'];
const ROUND_BASE = [48, 56, 61, 64];

function opponent(s: GameState, round: number, conf: Conf, rng: Rng, seen: string[]): { city: string; strength: number } {
  const own = ownLabels(s.teamId);
  const side: Conf = round === 3 ? (conf === 'E' ? 'W' : 'E') : conf;
  if (round >= 2) {
    const d = DYNASTIES.find((x) => s.idx >= x.from && s.idx <= x.to && x.conf === side && !own.includes(x.city) && !seen.includes(x.city));
    if (d) return { city: d.city, strength: d.strength + (rng() * 4 - 2) };
  }
  const pool = contenders(s.idx, side, s.teamId).filter((c) => !seen.includes(c));
  return { city: pool[Math.floor(rng() * pool.length)], strength: ROUND_BASE[round] + (rng() * 9 - 4) };
}

function simulateSeason(s: GameState): void {
  const rng = rngFor(s);
  const before = snapshot(s);
  const len = seasonLength(s.idx);
  const age = ageAt(s.idx);
  const act = actAt(s.idx).n;
  const ovr = overall(s);

  // Availability
  const planned = s.workload === 'heavy' ? 0 : s.workload === 'standard' ? 3 : 10;
  const risk = (2 + s.wear * 0.13 + Math.max(0, age - 34) * 1.1) * (s.workload === 'managed' ? 0.7 : s.workload === 'heavy' ? 1.2 : 1);
  const injured = risk * (0.2 + rng() * 1.7) * (rng() < 0.08 ? 2.5 : 1);
  const missed = Math.round((planned + injured + s.mods.rest) * (len / 82));
  const games = clamp(len - missed, 20, len);

  // Regular season
  const minutes = s.workload === 'heavy' ? 2 : s.workload === 'managed' ? -2.5 : 0;
  const rating = teamRating(s, ovr);
  const absence = (len - games) * ((ovr - 74) / 60) * (82 / len);
  const wins82 = clamp(rating + minutes + s.mods.wins - absence + (rng() * 8 - 4), 12, 70);
  const wins = Math.round((wins82 / 82) * len);

  const ppg = Math.max(8, Math.round((PPG_CURVE[s.idx] + (58 - s.cast) * 0.06 + (s.workload === 'heavy' ? 1.5 : s.workload === 'managed' ? -1.5 : 0) + s.mods.ppg - Math.max(0, s.wear - 55) * 0.05 + (rng() * 2.4 - 1.2)) * 10) / 10);
  const points = Math.round(ppg * games);

  // Playoffs
  const conf = TEAMS[s.teamId].conf;
  const cutoff = conf === 'W' && s.idx < 18 ? 45 : 41;
  const log: string[] = [];
  let level: PlayoffLevel = 0;
  if (wins82 >= cutoff) {
    const power = rating + s.mods.wins * 0.5 + (ovr - 85) * 0.25;
    const seen: string[] = [];
    level = 5;
    for (let r = 0; r < 4; r++) {
      const opp = opponent(s, r, conf, rng, seen);
      seen.push(opp.city);
      const gap = power - opp.strength;
      const won = rng() < 1 / (1 + Math.exp(-gap / 5));
      const close = Math.abs(gap) < 7;
      const n = close ? (rng() < 0.5 ? 6 : 7) : rng() < 0.4 ? 4 : 5;
      if (won) {
        log.push(`${cap(ROUND_NAMES[r])}: beat ${opp.city} in ${n}.`);
      } else {
        log.push(`${cap(ROUND_NAMES[r])}: lost to ${opp.city} in ${n}.`);
        level = (r + 1) as PlayoffLevel;
        break;
      }
    }
  } else {
    log.push('Missed the playoffs.');
  }

  // Awards
  // Voters tire of handing the same player the trophy.
  const fatigue = 0.85 ** s.history.filter((h) => h.mvp).length;
  const mvpChance = games / len < 0.78 ? 0 : clamp((ovr - 94.5) * 0.1 + (wins82 - 56) * 0.03, 0, 0.7) * fatigue;
  const mvp = rng() < mvpChance;
  const fmvp = level === 5 && rng() < 0.93;

  // Consequences
  const expect = act === 1 ? (s.idx < 2 ? 0 : 1) : act === 4 ? 1 : 3;
  const gap = level - expect;
  s.patience = clamp(s.patience + gap * 6 + (level === 5 ? 20 : 0) - (act === 1 ? 0 : 2));
  s.trust = clamp(s.trust + clamp(gap * 3, -9, 6) + (level === 5 ? 8 : 0));
  const load = s.workload === 'heavy' ? 5.5 : s.workload === 'standard' ? 3.5 : 1.5;
  s.wear = clamp(s.wear + load * (games / len) + level * 0.3 - 2);
  // Contracts expire and role players age; good rosters are expensive to keep together.
  s.cast = clamp(s.cast - (3 + s.cast * 0.07));
  s.assets = clamp(s.assets + 5);
  for (const k of METERS) s[k] = Math.round(s[k]);

  const record: SeasonRecord = {
    idx: s.idx,
    teamId: s.teamId,
    wins,
    losses: len - wins,
    games,
    ppg,
    points,
    playoff: level,
    playoffLog: log,
    mvp,
    fmvp,
    headline: headline(s, level, wins, len, mvp, rng),
    deltas: diff(before, s),
  };
  s.history.push(record);
  s.phase = 'recap';
  s.inbox = [];
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

function headline(s: GameState, level: PlayoffLevel, wins: number, len: number, mvp: boolean, rng: Rng): string {
  const c = TEAMS[s.teamId].city.toUpperCase();
  const rings = s.history.filter((h) => h.playoff === 5).length;
  const pick = (a: string[]) => a[Math.floor(rng() * a.length)];
  if (level === 5) {
    if (rings === 0) return pick([`AT LAST: ${c} CROWNS ITS KING`, `THE WAIT IS OVER IN ${c}`]);
    return pick([`${c} DOES IT AGAIN`, `RING NO. ${rings + 1}: THE DYNASTY GROWS`, `CHAMPIONS, AGAIN`]);
  }
  if (level === 4) return pick([`SO CLOSE: ${c} FALLS IN THE FINALS`, `ONE STEP SHORT`, `HEARTBREAK IN JUNE`]);
  if (level === 3) return pick([`${c} RUN ENDS ONE ROUND EARLY`, `CONFERENCE FINALS EXIT STINGS`]);
  if (level === 2) return pick([`SECOND-ROUND EXIT RAISES QUESTIONS`, `${c} SENT HOME EARLY`]);
  if (level === 1) return pick([`ONE AND DONE FOR ${c}`, `FIRST-ROUND FLAMEOUT`]);
  if (s.idx === 0) return `ROOKIE DAZZLES, ${c} MISSES OUT`;
  if (wins / len < 0.35) return pick([`A LOST SEASON IN ${c}`, `${c} HITS BOTTOM`]);
  return mvp ? `MVP WATCHES THE PLAYOFFS FROM HOME` : pick([`NO PLAYOFFS FOR ${c}`, `${c} LEFT OUT IN APRIL`]);
}

// ---------------------------------------------------------------------------
// The ledger: you against the real career
// ---------------------------------------------------------------------------

export interface Totals {
  seasons: number;
  games: number;
  points: number;
  rings: number;
  finals: number;
  playoffs: number;
  mvps: number;
  fmvps: number;
  wins: number;
  legacy: number;
}

function legacyScore(t: Omit<Totals, 'legacy'>): number {
  return Math.round(t.points / 1000 + t.rings * 12 + t.mvps * 6 + t.fmvps * 4 + (t.finals - t.rings) * 3 + t.playoffs * 0.5);
}

function total(rows: { g: number; pts: number; playoff: PlayoffLevel; mvp?: boolean; fmvp?: boolean; w: number }[]): Totals {
  const t = {
    seasons: rows.length,
    games: rows.reduce((a, r) => a + r.g, 0),
    points: rows.reduce((a, r) => a + r.pts, 0),
    rings: rows.filter((r) => r.playoff === 5).length,
    finals: rows.filter((r) => r.playoff >= 4).length,
    playoffs: rows.filter((r) => r.playoff >= 1).length,
    mvps: rows.filter((r) => r.mvp).length,
    fmvps: rows.filter((r) => r.fmvp).length,
    wins: rows.reduce((a, r) => a + r.w, 0),
  };
  return { ...t, legacy: legacyScore(t) };
}

export function yourTotals(s: GameState): Totals {
  return total(s.history.map((h) => ({ g: h.games, pts: h.points, playoff: h.playoff, mvp: h.mvp, fmvp: h.fmvp, w: h.wins })));
}

/** The real career through the same number of seasons (the 24th has no line yet). */
export function ghostTotals(seasons: number): Totals {
  const rows = GHOST.slice(0, seasons).filter((g) => g !== null);
  return total(rows);
}

export function verdict(s: GameState): { title: string; line: string } {
  const t = yourTotals(s);
  const g = ghostTotals(SEASONS);
  const teams = new Set(s.stints.map((x) => x.teamId)).size;
  if (t.rings >= 7) return { title: 'The Undisputed', line: 'There is no debate left to have. You built the greatest career the sport has seen.' };
  if (teams === 1 && t.rings >= 1) return { title: 'One City, One King', line: `Twenty-four seasons, one jersey. ${TEAMS[s.teamId].city} will be naming things after him for a century.` };
  if (t.rings > g.rings) return { title: 'The Better Timeline', line: 'More banners than the real one. Somewhere, a different version of you is jealous.' };
  if (t.rings === 0) return { title: 'The Uncrowned', line: 'All that talent and no parade. The documentaries about this career will be sad ones.' };
  if (teams >= 4) return { title: 'The Journeyman King', line: 'He won wherever the two of you unpacked, and you unpacked a lot.' };
  if (t.points > g.points) return { title: 'The Iron Man', line: 'You kept him on the floor longer than anyone thought a body could last.' };
  if (t.legacy >= g.legacy - 10) return { title: 'The Parallel', line: 'A different road to nearly the same mountain top.' };
  return { title: 'What Might Have Been', line: 'A great career that the real one still looks down on.' };
}
