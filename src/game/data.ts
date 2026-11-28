import type { Conf, PlayoffLevel } from './types';

export const SEASONS = 24;
export const FIRST_YEAR = 2003;

export function seasonLabel(idx: number): string {
  const y = FIRST_YEAR + idx;
  return `${y}–${String((y + 1) % 100).padStart(2, '0')}`;
}

export function ageAt(idx: number): number {
  return 19 + idx;
}

/** Lockout and pandemic seasons were shorter in every timeline. */
export function seasonLength(idx: number): number {
  if (idx === 8) return 66;
  if (idx === 16) return 71;
  if (idx === 17) return 72;
  return 82;
}

export interface Act {
  n: 1 | 2 | 3 | 4;
  name: string;
  from: number;
  to: number;
  brief: string;
}

export const ACTS: Act[] = [
  { n: 1, name: 'The Prodigy', from: 0, to: 4, brief: 'A teenager, a thin roster, and an owner who wants results yesterday.' },
  { n: 2, name: 'The Crown', from: 5, to: 10, brief: 'He is the best player alive. Anything short of a title is a failure, and his contract is running out.' },
  { n: 3, name: 'The Empire', from: 11, to: 17, brief: 'He has as much say over the roster as you do. Manage his influence as carefully as the team.' },
  { n: 4, name: 'The Long Sunset', from: 18, to: 23, brief: 'Mileage, records, and the question of how it ends.' },
];

export function actAt(idx: number): Act {
  return ACTS.find((a) => idx >= a.from && idx <= a.to) ?? ACTS[3];
}

export interface Team {
  id: string;
  city: string;
  name: string;
  conf: Conf;
}

export const TEAMS: Record<string, Team> = {
  CLE: { id: 'CLE', city: 'Cleveland', name: 'Cavaliers', conf: 'E' },
  DEN: { id: 'DEN', city: 'Denver', name: 'Nuggets', conf: 'W' },
  TOR: { id: 'TOR', city: 'Toronto', name: 'Raptors', conf: 'E' },
  MIA: { id: 'MIA', city: 'Miami', name: 'Heat', conf: 'E' },
  LAC: { id: 'LAC', city: 'Los Angeles', name: 'Clippers', conf: 'W' },
  MEM: { id: 'MEM', city: 'Memphis', name: 'Grizzlies', conf: 'W' },
  CHI: { id: 'CHI', city: 'Chicago', name: 'Bulls', conf: 'E' },
  NYK: { id: 'NYK', city: 'New York', name: 'Knicks', conf: 'E' },
  NJN: { id: 'NJN', city: 'New Jersey', name: 'Nets', conf: 'E' },
  LAL: { id: 'LAL', city: 'Los Angeles', name: 'Lakers', conf: 'W' },
  HOU: { id: 'HOU', city: 'Houston', name: 'Rockets', conf: 'W' },
  PHI: { id: 'PHI', city: 'Philadelphia', name: '76ers', conf: 'E' },
  DAL: { id: 'DAL', city: 'Dallas', name: 'Mavericks', conf: 'W' },
  GSW: { id: 'GSW', city: 'Golden State', name: 'Warriors', conf: 'W' },
};

export function teamName(id: string): string {
  const t = TEAMS[id];
  return `${t.city} ${t.name}`;
}

/** A place he can start or land, with the situation waiting for him there. */
export interface Landing {
  teamId: string;
  cast: number;
  assets: number;
  pitch: string;
}

/**
 * The 2003 lottery. Weights are the real odds of the teams that could have
 * landed the first pick (Memphis only kept its pick if it came up first).
 */
export const LOTTERY: (Landing & { weight: number; patience: number })[] = [
  { teamId: 'CLE', weight: 22.5, cast: 34, assets: 40, patience: 80, pitch: 'The kid from Akron stays home. The roster is bare, but the city is his.' },
  { teamId: 'DEN', weight: 22.5, cast: 38, assets: 46, patience: 75, pitch: 'A 17-win team at altitude with cap room and nothing to lose.' },
  { teamId: 'TOR', weight: 15.7, cast: 44, assets: 34, patience: 65, pitch: 'A star wing is already here and may not want to share the country.' },
  { teamId: 'MIA', weight: 12.0, cast: 44, assets: 40, patience: 70, pitch: 'A demanding front office and a beach. No guard from Marquette in this timeline.' },
  { teamId: 'LAC', weight: 8.9, cast: 40, assets: 44, patience: 60, pitch: 'The other team in Los Angeles, with an owner who hates spending.' },
  { teamId: 'MEM', weight: 6.4, cast: 55, assets: 30, patience: 70, pitch: 'One ping-pong ball from history: a 50-win roster and a legendary executive upstairs.' },
];

export const FA_2010: Landing[] = [
  { teamId: 'MIA', cast: 78, assets: 8, pitch: 'Two fellow stars will take less money to make room. Thin bench, enormous ceiling.' },
  { teamId: 'CHI', cast: 72, assets: 25, pitch: 'A young MVP-calibre guard, a defensive coach, and the shadow of the last man who wore 23.' },
  { teamId: 'NYK', cast: 58, assets: 20, pitch: 'The biggest stage in the sport and one co-star with bad knees.' },
  { teamId: 'LAC', cast: 60, assets: 36, pitch: 'A rookie power forward who jumps over cars, and plenty of picks.' },
  { teamId: 'NJN', cast: 46, assets: 48, pitch: 'A new billionaire owner, a move to Brooklyn coming, and a blank roster sheet.' },
];

export const FA_2014: Landing[] = [
  { teamId: 'CHI', cast: 66, assets: 22, pitch: 'A ready-made defence that needs exactly one more star.' },
  { teamId: 'HOU', cast: 70, assets: 18, pitch: 'A scoring champion at guard and an analytics shop that will try anything.' },
  { teamId: 'LAL', cast: 44, assets: 34, pitch: 'A fading legend, an empty cupboard, and the most famous jersey in the sport.' },
];

export const FA_2018: Landing[] = [
  { teamId: 'LAL', cast: 42, assets: 56, pitch: 'Young prospects, cap space, and a second career in Hollywood down the road.' },
  { teamId: 'PHI', cast: 70, assets: 24, pitch: 'Two young stars who have finished their process and need a closer.' },
  { teamId: 'HOU', cast: 74, assets: 6, pitch: 'A 65-win team that came one hamstring away from the Finals.' },
];

export const EXILE: string[] = ['NYK', 'CHI', 'LAL', 'LAC', 'DAL', 'PHI', 'HOU', 'GSW'];

/** Contenders by era, used to name playoff opponents. */
const CONTENDERS: { to: number; E: string[]; W: string[] }[] = [
  { to: 4, E: ['Detroit', 'Miami', 'New Jersey', 'Indiana', 'Washington', 'Chicago'], W: ['San Antonio', 'Dallas', 'Phoenix', 'Sacramento', 'Houston', 'Utah'] },
  { to: 10, E: ['Boston', 'Orlando', 'Chicago', 'Indiana', 'Atlanta', 'New York'], W: ['LA Lakers', 'San Antonio', 'Oklahoma City', 'Dallas', 'Memphis', 'Denver'] },
  { to: 15, E: ['Toronto', 'Boston', 'Atlanta', 'Washington', 'Indiana', 'Milwaukee'], W: ['Golden State', 'San Antonio', 'Houston', 'Oklahoma City', 'LA Clippers', 'Portland'] },
  { to: 23, E: ['Milwaukee', 'Boston', 'Philadelphia', 'Brooklyn', 'New York', 'Indiana'], W: ['Denver', 'Phoenix', 'LA Clippers', 'Dallas', 'Oklahoma City', 'Minnesota'] },
];

const OWN_LABEL: Record<string, string[]> = {
  LAL: ['LA Lakers'],
  LAC: ['LA Clippers'],
  NJN: ['New Jersey', 'Brooklyn'],
};

/** How a team is named in opponent lists. */
export function ownLabels(teamId: string): string[] {
  return OWN_LABEL[teamId] ?? [TEAMS[teamId].city];
}

export function contenders(idx: number, conf: Conf, teamId: string): string[] {
  const era = CONTENDERS.find((c) => idx <= c.to) ?? CONTENDERS[3];
  const own = ownLabels(teamId);
  return era[conf].filter((c) => !own.includes(c));
}

/** Dynasties that existed with or without him; they wait in the late rounds. */
export const DYNASTIES: { from: number; to: number; city: string; conf: Conf; strength: number }[] = [
  { from: 0, to: 4, city: 'Detroit', conf: 'E', strength: 63 },
  { from: 1, to: 4, city: 'San Antonio', conf: 'W', strength: 65 },
  { from: 4, to: 7, city: 'Boston', conf: 'E', strength: 65 },
  { from: 5, to: 7, city: 'LA Lakers', conf: 'W', strength: 65 },
  { from: 8, to: 10, city: 'San Antonio', conf: 'W', strength: 65 },
  { from: 11, to: 12, city: 'Golden State', conf: 'W', strength: 68 },
  { from: 13, to: 14, city: 'Golden State', conf: 'W', strength: 73 },
  { from: 15, to: 15, city: 'Golden State', conf: 'W', strength: 68 },
  { from: 19, to: 19, city: 'Denver', conf: 'W', strength: 65 },
  { from: 20, to: 20, city: 'Boston', conf: 'E', strength: 66 },
  { from: 21, to: 23, city: 'Oklahoma City', conf: 'W', strength: 67 },
];

/** Baseline overall rating by season, before wear. */
export const OVR_CURVE = [84, 90, 94, 95, 96, 98, 98, 97, 98, 99, 97, 96, 96, 96, 96, 94, 95, 92, 92, 91, 90, 88, 86, 83];

/** Baseline scoring average by season, before roster and workload. */
export const PPG_CURVE = [21, 27, 31, 27.5, 30, 28.5, 29.5, 27, 27, 27, 27, 25.5, 25.5, 26.5, 27.5, 27, 25.5, 25, 29, 28, 25.5, 24.5, 22, 20];

export interface GhostSeason {
  team: string;
  w: number;
  l: number;
  g: number;
  ppg: number;
  pts: number;
  playoff: PlayoffLevel;
  note: string;
  mvp?: boolean;
  fmvp?: boolean;
}

/**
 * The real career, season by season (regular-season numbers).
 * Season 24 (2026-27) is still being played, so it has no line.
 */
export const GHOST: (GhostSeason | null)[] = [
  { team: 'Cleveland', w: 35, l: 47, g: 79, ppg: 20.9, pts: 1654, playoff: 0, note: 'Rookie of the Year; missed the playoffs' },
  { team: 'Cleveland', w: 42, l: 40, g: 80, ppg: 27.2, pts: 2175, playoff: 0, note: 'Missed the playoffs' },
  { team: 'Cleveland', w: 50, l: 32, g: 79, ppg: 31.4, pts: 2478, playoff: 2, note: 'Lost in the second round to Detroit' },
  { team: 'Cleveland', w: 50, l: 32, g: 78, ppg: 27.3, pts: 2132, playoff: 4, note: 'Swept in the Finals by San Antonio' },
  { team: 'Cleveland', w: 45, l: 37, g: 75, ppg: 30.0, pts: 2250, playoff: 2, note: 'Lost in seven to Boston' },
  { team: 'Cleveland', w: 66, l: 16, g: 81, ppg: 28.4, pts: 2304, playoff: 3, note: 'MVP; lost the conference finals to Orlando', mvp: true },
  { team: 'Cleveland', w: 61, l: 21, g: 76, ppg: 29.7, pts: 2258, playoff: 2, note: 'MVP; lost to Boston, then left', mvp: true },
  { team: 'Miami', w: 58, l: 24, g: 79, ppg: 26.7, pts: 2111, playoff: 4, note: 'Lost the Finals to Dallas' },
  { team: 'Miami', w: 46, l: 20, g: 62, ppg: 27.1, pts: 1683, playoff: 5, note: 'MVP; first championship', mvp: true, fmvp: true },
  { team: 'Miami', w: 66, l: 16, g: 76, ppg: 26.8, pts: 2036, playoff: 5, note: 'MVP; back-to-back champion', mvp: true, fmvp: true },
  { team: 'Miami', w: 54, l: 28, g: 77, ppg: 27.1, pts: 2089, playoff: 4, note: 'Lost the Finals to San Antonio' },
  { team: 'Cleveland', w: 53, l: 29, g: 69, ppg: 25.3, pts: 1743, playoff: 4, note: 'Came home; lost the Finals to Golden State' },
  { team: 'Cleveland', w: 57, l: 25, g: 76, ppg: 25.3, pts: 1920, playoff: 5, note: 'Champion from 3–1 down against a 73-win team', fmvp: true },
  { team: 'Cleveland', w: 51, l: 31, g: 74, ppg: 26.4, pts: 1954, playoff: 4, note: 'Lost the Finals to Golden State' },
  { team: 'Cleveland', w: 50, l: 32, g: 82, ppg: 27.5, pts: 2251, playoff: 4, note: 'Played all 82; swept in the Finals' },
  { team: 'LA Lakers', w: 37, l: 45, g: 55, ppg: 27.4, pts: 1505, playoff: 0, note: 'Groin injury; missed the playoffs' },
  { team: 'LA Lakers', w: 52, l: 19, g: 67, ppg: 25.3, pts: 1698, playoff: 5, note: 'Champion in the bubble', fmvp: true },
  { team: 'LA Lakers', w: 42, l: 30, g: 45, ppg: 25.0, pts: 1126, playoff: 1, note: 'Ankle injury; lost in the first round' },
  { team: 'LA Lakers', w: 33, l: 49, g: 56, ppg: 30.3, pts: 1695, playoff: 0, note: '30 a night at 37; missed the playoffs' },
  { team: 'LA Lakers', w: 43, l: 39, g: 55, ppg: 28.9, pts: 1590, playoff: 3, note: 'Broke the scoring record; lost the conference finals' },
  { team: 'LA Lakers', w: 47, l: 35, g: 71, ppg: 25.7, pts: 1822, playoff: 1, note: 'Passed 40,000 points; lost in the first round' },
  { team: 'LA Lakers', w: 50, l: 32, g: 70, ppg: 24.4, pts: 1710, playoff: 1, note: 'Played alongside his son; lost in the first round' },
  { team: 'LA Lakers', w: 53, l: 29, g: 60, ppg: 20.9, pts: 1254, playoff: 2, note: 'Lost in the second round to Oklahoma City' },
  null,
];

export const SCORING_RECORD = 38387;
