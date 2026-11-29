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
  // Rivals only: he never lands here, but they stand in his way.
  BOS: { id: 'BOS', city: 'Boston', name: 'Celtics', conf: 'E' },
  DET: { id: 'DET', city: 'Detroit', name: 'Pistons', conf: 'E' },
  IND: { id: 'IND', city: 'Indiana', name: 'Pacers', conf: 'E' },
  ORL: { id: 'ORL', city: 'Orlando', name: 'Magic', conf: 'E' },
  ATL: { id: 'ATL', city: 'Atlanta', name: 'Hawks', conf: 'E' },
  WAS: { id: 'WAS', city: 'Washington', name: 'Wizards', conf: 'E' },
  MIL: { id: 'MIL', city: 'Milwaukee', name: 'Bucks', conf: 'E' },
  CHA: { id: 'CHA', city: 'Charlotte', name: 'Hornets', conf: 'E' },
  SAS: { id: 'SAS', city: 'San Antonio', name: 'Spurs', conf: 'W' },
  PHX: { id: 'PHX', city: 'Phoenix', name: 'Suns', conf: 'W' },
  OKC: { id: 'OKC', city: 'Oklahoma City', name: 'Thunder', conf: 'W' },
  UTA: { id: 'UTA', city: 'Utah', name: 'Jazz', conf: 'W' },
  POR: { id: 'POR', city: 'Portland', name: 'Trail Blazers', conf: 'W' },
  SAC: { id: 'SAC', city: 'Sacramento', name: 'Kings', conf: 'W' },
  MIN: { id: 'MIN', city: 'Minnesota', name: 'Timberwolves', conf: 'W' },
  NOP: { id: 'NOP', city: 'New Orleans', name: 'Pelicans', conf: 'W' },
};

export function teamName(id: string): string {
  const t = TEAMS[id];
  return `${t.city} ${t.name}`;
}

/** How a team is named in a given season, in opponent lists and title results. */
export function teamLabel(id: string, idx: number): string {
  if (id === 'LAL') return 'LA Lakers';
  if (id === 'LAC') return 'LA Clippers';
  if (id === 'NJN') return idx >= 9 ? 'Brooklyn' : 'New Jersey';
  if (id === 'OKC') return idx >= 5 ? 'Oklahoma City' : 'Seattle';
  return TEAMS[id].city;
}

/**
 * A place he can start or land. `depth` is the role-player cast waiting there;
 * the team's real co-stars of that season (see stars.ts) arrive on top of it.
 */
export interface Landing {
  teamId: string;
  depth: number;
  assets: number;
  pitch: string;
}

/**
 * The 2003 lottery. Weights are the real odds of the teams that could have
 * landed the first pick (Memphis only kept its pick if it came up first).
 */
export const LOTTERY: (Landing & { weight: number; patience: number })[] = [
  { teamId: 'CLE', weight: 22.5, depth: 26, assets: 40, patience: 80, pitch: 'The kid from Akron stays home. The roster is bare, but the city is his.' },
  { teamId: 'DEN', weight: 22.5, depth: 34, assets: 46, patience: 75, pitch: 'A 17-win team at altitude with cap room and nothing to lose.' },
  { teamId: 'TOR', weight: 15.7, depth: 28, assets: 34, patience: 65, pitch: 'A star wing is already here and may not want to share the country.' },
  { teamId: 'MIA', weight: 12.0, depth: 40, assets: 40, patience: 70, pitch: 'A demanding front office and a beach. No guard from Marquette in this timeline.' },
  { teamId: 'LAC', weight: 8.9, depth: 28, assets: 44, patience: 60, pitch: 'The other team in Los Angeles, with an owner who hates spending.' },
  { teamId: 'MEM', weight: 6.4, depth: 46, assets: 30, patience: 70, pitch: 'One ping-pong ball from history: a 50-win roster and a legendary executive upstairs.' },
];

export const FA_2010: Landing[] = [
  { teamId: 'MIA', depth: 24, assets: 8, pitch: 'Stars will take less money to make room. Thin bench, enormous ceiling.' },
  { teamId: 'CHI', depth: 48, assets: 25, pitch: 'A young MVP-calibre guard, a defensive coach, and the shadow of the last man who wore 23.' },
  { teamId: 'NYK', depth: 26, assets: 20, pitch: 'The biggest stage in the sport and a co-star with bad knees.' },
  { teamId: 'LAC', depth: 40, assets: 36, pitch: 'A rookie power forward who jumps over cars, and plenty of picks.' },
  { teamId: 'NJN', depth: 44, assets: 48, pitch: 'A new billionaire owner, a move to Brooklyn coming, and a blank roster sheet.' },
];

export const FA_2014: Landing[] = [
  { teamId: 'CHI', depth: 38, assets: 22, pitch: 'A ready-made defence that needs exactly one more star.' },
  { teamId: 'HOU', depth: 34, assets: 18, pitch: 'An elite scoring guard, a dominant centre, and an analytics shop that will try anything.' },
  { teamId: 'LAL', depth: 26, assets: 34, pitch: 'A fading legend, an empty cupboard, and the most famous jersey in the sport.' },
];

export const FA_2018: Landing[] = [
  { teamId: 'LAL', depth: 40, assets: 56, pitch: 'Young prospects, cap space, and a second career in Hollywood down the road.' },
  { teamId: 'PHI', depth: 36, assets: 24, pitch: 'Two young stars who have finished their process and need a closer.' },
  { teamId: 'HOU', depth: 34, assets: 6, pitch: 'A 65-win team that came one hamstring away from the Finals.' },
];

/** Going home after leaving: role players and trade chips, plus whoever is really there. */
export const HOMECOMING = { depth: 32, assets: 44, pitch: 'Home. Young talent, trade chips, and unfinished business with the city that drafted him.' };

export const EXILE: string[] = ['NYK', 'CHI', 'LAL', 'LAC', 'DAL', 'PHI', 'HOU', 'GSW'];
/** The role players waiting for him after a trade out of town. */
export const EXILE_DEPTH = 34;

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
  awards: GhostAwards;
}

/** The real career's other honours for a season. */
export interface GhostAwards {
  /** 'dnp': selected but did not play */
  allStar?: 'played' | 'dnp';
  /** Note on the All-Star selection, when there is something to say */
  allStarNote?: string;
  asgMvp?: boolean;
  allNba?: 1 | 2 | 3;
  allDefense?: 1 | 2;
  scoringTitle?: boolean;
  roy?: boolean;
}

/**
 * The real career, season by season (regular-season numbers).
 * Season 24 (2026-27) is still being played, so it has no line.
 */
export const GHOST: (GhostSeason | null)[] = [
  { team: 'Cleveland', w: 35, l: 47, g: 79, ppg: 20.9, pts: 1654, playoff: 0, note: 'Rookie of the Year; missed the playoffs', awards: { roy: true } },
  { team: 'Cleveland', w: 42, l: 40, g: 80, ppg: 27.2, pts: 2175, playoff: 0, note: 'Missed the playoffs', awards: { allStar: 'played', allNba: 2 } },
  { team: 'Cleveland', w: 50, l: 32, g: 79, ppg: 31.4, pts: 2478, playoff: 2, note: 'Lost in the second round to Detroit', awards: { allStar: 'played', asgMvp: true, allNba: 1 } },
  { team: 'Cleveland', w: 50, l: 32, g: 78, ppg: 27.3, pts: 2132, playoff: 4, note: 'Swept in the Finals by San Antonio', awards: { allStar: 'played', allNba: 2 } },
  { team: 'Cleveland', w: 45, l: 37, g: 75, ppg: 30.0, pts: 2250, playoff: 2, note: 'Lost in seven to Boston', awards: { allStar: 'played', asgMvp: true, allNba: 1, scoringTitle: true } },
  { team: 'Cleveland', w: 66, l: 16, g: 81, ppg: 28.4, pts: 2304, playoff: 3, note: 'MVP; lost the conference finals to Orlando', mvp: true, awards: { allStar: 'played', allNba: 1, allDefense: 1 } },
  { team: 'Cleveland', w: 61, l: 21, g: 76, ppg: 29.7, pts: 2258, playoff: 2, note: 'MVP; lost to Boston, then left', mvp: true, awards: { allStar: 'played', allNba: 1, allDefense: 1 } },
  { team: 'Miami', w: 58, l: 24, g: 79, ppg: 26.7, pts: 2111, playoff: 4, note: 'Lost the Finals to Dallas', awards: { allStar: 'played', allNba: 1, allDefense: 1 } },
  { team: 'Miami', w: 46, l: 20, g: 62, ppg: 27.1, pts: 1683, playoff: 5, note: 'MVP; first championship', mvp: true, fmvp: true, awards: { allStar: 'played', allNba: 1, allDefense: 1 } },
  { team: 'Miami', w: 66, l: 16, g: 76, ppg: 26.8, pts: 2036, playoff: 5, note: 'MVP; back-to-back champion', mvp: true, fmvp: true, awards: { allStar: 'played', allNba: 1, allDefense: 1 } },
  { team: 'Miami', w: 54, l: 28, g: 77, ppg: 27.1, pts: 2089, playoff: 4, note: 'Lost the Finals to San Antonio', awards: { allStar: 'played', allNba: 1, allDefense: 2 } },
  { team: 'Cleveland', w: 53, l: 29, g: 69, ppg: 25.3, pts: 1743, playoff: 4, note: 'Came home; lost the Finals to Golden State', awards: { allStar: 'played', allNba: 1 } },
  { team: 'Cleveland', w: 57, l: 25, g: 76, ppg: 25.3, pts: 1920, playoff: 5, note: 'Champion from 3–1 down against a 73-win team', fmvp: true, awards: { allStar: 'played', allNba: 1 } },
  { team: 'Cleveland', w: 51, l: 31, g: 74, ppg: 26.4, pts: 1954, playoff: 4, note: 'Lost the Finals to Golden State', awards: { allStar: 'played', allNba: 1 } },
  { team: 'Cleveland', w: 50, l: 32, g: 82, ppg: 27.5, pts: 2251, playoff: 4, note: 'Played all 82; swept in the Finals', awards: { allStar: 'played', asgMvp: true, allNba: 1 } },
  { team: 'LA Lakers', w: 37, l: 45, g: 55, ppg: 27.4, pts: 1505, playoff: 0, note: 'Groin injury; missed the playoffs', awards: { allStar: 'played', allNba: 3 } },
  { team: 'LA Lakers', w: 52, l: 19, g: 67, ppg: 25.3, pts: 1698, playoff: 5, note: 'Champion in the bubble', fmvp: true, awards: { allStar: 'played', allNba: 1 } },
  { team: 'LA Lakers', w: 42, l: 30, g: 45, ppg: 25.0, pts: 1126, playoff: 1, note: 'Ankle injury; lost in the first round', awards: { allStar: 'played', allNba: 2 } },
  { team: 'LA Lakers', w: 33, l: 49, g: 56, ppg: 30.3, pts: 1695, playoff: 0, note: '30 a night at 37; missed the playoffs', awards: { allStar: 'played', allNba: 3 } },
  { team: 'LA Lakers', w: 43, l: 39, g: 55, ppg: 28.9, pts: 1590, playoff: 3, note: 'Broke the scoring record; lost the conference finals', awards: { allStar: 'played', allNba: 3 } },
  { team: 'LA Lakers', w: 47, l: 35, g: 71, ppg: 25.7, pts: 1822, playoff: 1, note: 'Passed 40,000 points; lost in the first round', awards: { allStar: 'played', allNba: 3 } },
  { team: 'LA Lakers', w: 50, l: 32, g: 70, ppg: 24.4, pts: 1710, playoff: 1, note: 'Played alongside his son; lost in the first round', awards: { allStar: 'dnp', allStarNote: 'selected, then missed the game injured', allNba: 2 } },
  { team: 'LA Lakers', w: 53, l: 29, g: 60, ppg: 20.9, pts: 1254, playoff: 2, note: 'Lost in the second round to Oklahoma City', awards: { allStar: 'played', allStarNote: 'a reserve, in the USA-against-the-World format' } },
  null,
];

export const SCORING_RECORD = 38387;
