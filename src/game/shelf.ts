/**
 * The shelf of past careers: a compact summary of each, kept after the save itself is gone. Pure.
 */
import { SEASONS, TEAMS, seasonLabel } from './data';
import { ghostTotals, verdict, yourTotals } from './engine';
import type { GameState, SeasonRecord } from './types';

export const SHELF_CAP = 40;
/** A career abandoned before this many seasons is not worth keeping */
export const SHELF_MIN_SEASONS = 3;

export interface CareerSummary {
  /** Career seed and start mode: finishing the same career twice does not duplicate it */
  id: string;
  /** ISO date it was put on the shelf */
  date: string;
  title: string;
  legacy: number;
  rings: number;
  finals: number;
  mvps: number;
  points: number;
  teams: string[];
  seasons: number;
  finished: boolean;
  turningPoints: string[];
  bestSeason: string;
}

export interface Shelf {
  careers: CareerSummary[];
  /** Ids the user removed: the finale does not put them back */
  removed: string[];
}

export const emptyShelf = (): Shelf => ({ careers: [], removed: [] });

export function careerId(s: Pick<GameState, 'career' | 'flags'>): string {
  return `${s.career}-${s.flags.includes('lottery_spin') ? 'lottery' : 'history'}`;
}

export function shelvable(s: GameState): boolean {
  return s.phase === 'finale' || s.history.length >= SHELF_MIN_SEASONS;
}

export function teamShort(id: string): string {
  if (id === 'LAL') return 'LA Lakers';
  if (id === 'LAC') return 'LA Clippers';
  return TEAMS[id]?.city ?? id;
}

const RESULT = ['missed the playoffs', 'out in round one', 'out in round two', 'conference finals', 'lost the Finals', 'champions'];

function bestSeason(history: SeasonRecord[]): string {
  const score = (h: SeasonRecord) => h.playoff * 1000 + (h.awards.mvp ? 200 : 0) + h.wins + h.ppg / 100;
  const best = [...history].sort((a, b) => score(b) - score(a))[0];
  if (!best) return '';
  return `${seasonLabel(best.idx)} ${teamShort(best.teamId)}: ${best.wins}–${best.losses}, ${RESULT[best.playoff]}${best.awards.mvp ? ', MVP' : ''}`;
}

export function summarize(s: GameState, date: Date): CareerSummary {
  const t = yourTotals(s);
  const finished = s.phase === 'finale';
  const teams = s.stints.map((x) => teamShort(x.teamId)).filter((c, i, list) => c !== list[i - 1]);
  const forks = s.forks.map((f) => `${seasonLabel(f.idx)}: ${f.text.replace(/^\d{4}: (.)/, (_, c: string) => c.toUpperCase())}`);
  return {
    id: careerId(s),
    date: date.toISOString(),
    title: finished ? verdict(s).title : `Ended in year ${Math.min(SEASONS, s.idx + 1)}`,
    legacy: t.legacy,
    rings: t.rings,
    finals: t.finals,
    mvps: t.mvps,
    points: t.points,
    teams,
    seasons: s.history.length,
    finished,
    turningPoints: forks.length > 5 ? [...forks.slice(0, 2), ...forks.slice(-3)] : forks,
    bestSeason: bestSeason(s.history),
  };
}

export function bestFirst(list: CareerSummary[]): CareerSummary[] {
  return [...list].sort((a, b) => b.legacy - a.legacy || b.rings - a.rings || b.points - a.points || b.date.localeCompare(a.date));
}

/** Adds or replaces a career. Over the cap the oldest goes, but never the best one or the one just added. */
export function addToShelf(shelf: Shelf, entry: CareerSummary, cap = SHELF_CAP): Shelf {
  const old = shelf.careers.find((c) => c.id === entry.id);
  // A finished career is not overwritten by an abandoned replay of it (from a restored backup).
  if (old?.finished && !entry.finished) return shelf;
  let careers = [entry, ...shelf.careers.filter((c) => c.id !== entry.id)];
  while (careers.length > cap) {
    const best = bestFirst(careers)[0];
    const drop = careers.filter((c) => c !== best && c !== entry).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!drop) break;
    careers = careers.filter((c) => c !== drop);
  }
  return { careers, removed: shelf.removed.filter((id) => id !== entry.id) };
}

export function removeFromShelf(shelf: Shelf, id: string): Shelf {
  return { careers: shelf.careers.filter((c) => c.id !== id), removed: [...shelf.removed.filter((x) => x !== id), id].slice(-SHELF_CAP) };
}

const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === 'string');

function isSummary(x: unknown): x is CareerSummary {
  if (!x || typeof x !== 'object') return false;
  const c = x as Record<string, unknown>;
  return (
    ['id', 'date', 'title', 'bestSeason'].every((k) => typeof c[k] === 'string') &&
    ['legacy', 'rings', 'finals', 'mvps', 'points', 'seasons'].every((k) => Number.isFinite(c[k])) &&
    typeof c.finished === 'boolean' &&
    strings(c.teams) &&
    strings(c.turningPoints)
  );
}

/** `corrupt`: something in the stored text could not be read, so the caller should keep the text aside. */
export function parseShelf(raw: string | null): { shelf: Shelf; corrupt: boolean } {
  if (raw === null) return { shelf: emptyShelf(), corrupt: false };
  try {
    const d = JSON.parse(raw) as { careers?: unknown; removed?: unknown };
    if (!d || !Array.isArray(d.careers)) return { shelf: emptyShelf(), corrupt: true };
    const careers = d.careers.filter(isSummary);
    return { shelf: { careers, removed: strings(d.removed) ? d.removed : [] }, corrupt: careers.length !== d.careers.length };
  } catch {
    return { shelf: emptyShelf(), corrupt: true };
  }
}

/** The best of yours in each column. */
export function records(list: CareerSummary[]): { rings: number; points: number; mvps: number } {
  return {
    rings: Math.max(0, ...list.map((c) => c.rings)),
    points: Math.max(0, ...list.map((c) => c.points)),
    mvps: Math.max(0, ...list.map((c) => c.mvps)),
  };
}

/** The real career, the fixed reference row. */
export function realCareer(): { rings: number; points: number; mvps: number; teams: string[]; seasons: number } {
  const t = ghostTotals(SEASONS);
  return { rings: t.rings, points: t.points, mvps: t.mvps, teams: ['CLE', 'MIA', 'CLE', 'LAL'].map(teamShort), seasons: t.seasons };
}
