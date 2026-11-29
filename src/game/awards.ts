/**
 * Season honours: the All-Star Game, All-NBA and All-Defensive teams, Rookie of the
 * Year and the scoring title. MVP and Finals MVP are decided inside the season
 * simulation (their odds feed the existing balance) and passed in here.
 *
 * Award randomness never touches the game's rng: it comes from a private stream
 * seeded from the save's rng position, so every existing outcome for a seed is
 * unchanged and the honours are still deterministic.
 */
import { GHOST, seasonLength } from './data';
import type { AllDefense, AllNba, AllStarGame, Awards, Conf, Rng, Workload } from './types';

/** The captains' draft ran from 2017-18 through 2022-23; East against West before and after. */
export const DRAFT_ERA = { from: 14, to: 19 };

export function allStarFormat(idx: number): 'conf' | 'draft' {
  return idx >= DRAFT_ERA.from && idx <= DRAFT_ERA.to ? 'draft' : 'conf';
}
/** The first season of the 65-game rule for MVP and All-NBA (2023-24). */
export const GAMES_RULE_ERA = 20;

/** Games he needs for MVP, All-NBA and the scoring title: 65 from 2023-24, before that 50 of 82, scaled for short seasons. */
export function awardFloor(idx: number): number {
  if (idx >= GAMES_RULE_ERA) return 65;
  return Math.round((50 * seasonLength(idx)) / 82);
}

/**
 * Roughly the best scoring average by anyone else, season by season: what he has to
 * beat for the scoring title. (2007-08 is the runner-up's average, because he won it.)
 */
const SCORING_BAR = [28.0, 30.7, 35.4, 31.6, 28.3, 30.2, 30.1, 27.7, 28.0, 28.7, 32.0, 27.4, 30.1, 31.6, 30.4, 36.1, 34.3, 32.0, 30.6, 33.1, 34.7, 32.7, 33.5, 33.0];

/** A small private generator (mulberry32). */
function stream(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export interface AwardInput {
  /** The save's rng position after the season was simulated */
  seed: number;
  idx: number;
  age: number;
  conf: Conf;
  games: number;
  ppg: number;
  /** Team wins on an 82-game scale */
  wins82: number;
  /** His overall rating this season */
  ovr: number;
  wear: number;
  workload: Workload;
  mvp: boolean;
  fmvp: boolean;
}

export function seasonAwards(x: AwardInput): Awards {
  const rng = stream(x.seed ^ 0x51ed27 ^ Math.imul(x.idx + 1, 0x9e3779b1));
  const len = seasonLength(x.idx);
  const share = x.games / len;
  const floor = awardFloor(x.idx);
  const eligible = x.games >= floor;
  const mvp = x.mvp && eligible;

  // Rookie of the Year: a runaway unless he barely played.
  const roy = x.idx === 0 && rng() < (eligible ? clamp(0.86 + (x.ppg - 20) * 0.04 + (x.wins82 - 33) * 0.004, 0.5, 0.98) : 0.15);

  // All-NBA: his level, his scoring and his team's record, against a field that keeps changing.
  const value = x.ovr - 80 + (x.ppg - 26) * 0.25 + (x.wins82 - 45) * 0.14 + (rng() * 3 - 1.5);
  let allNba: AllNba = 0;
  if (mvp) allNba = 1;
  else if (eligible) allNba = value >= 16.5 ? 1 : value >= 12 ? 2 : value >= 9 ? 3 : 0;

  // All-Defensive: an athlete's honour. Peaks in his mid-twenties; heavy minutes and mileage cost it.
  const legs = (x.ovr - 93) * 0.06 - Math.abs(x.age - 26) * 0.07 - (x.workload === 'heavy' ? 0.08 : 0) - Math.max(0, x.wear - 55) * 0.01;
  const defRoll = rng();
  const defChance = x.games >= floor ? clamp(0.42 + legs, 0, 0.8) : 0;
  const allDefense: AllDefense = defRoll < defChance ? (defRoll < defChance * 0.55 ? 1 : 2) : 0;

  // Scoring title: beat the season's best other scorer, over enough games.
  const scoringTitle = eligible && x.ppg > SCORING_BAR[x.idx] + (rng() * 2 - 1);

  // Starter calibre: an MVP, an All-NBA First or Second Team level season (games aside).
  const starterCalibre = mvp || allNba === 1 || allNba === 2 || value >= 12;
  const starterOdds = starterCalibre ? 1 : value >= 9 ? 0.35 : 0.1;
  const allStar = allStarGame(x, rng, share, starterOdds);
  return { mvp, fmvp: x.fmvp, roy, scoringTitle, allNba, allDefense, allStar };
}

function allStarGame(x: AwardInput, rng: Rng, share: number, starterOdds: number): AllStarGame {
  const format = allStarFormat(x.idx);
  // Fans vote for the most famous player in the sport; coaches pick reserves on merit.
  const fame = Math.min(0.35, x.idx * 0.05);
  const pick = clamp(0.35 + (x.ovr - 86) * 0.12 + fame, 0, 0.99) * (share < 0.5 ? 0.4 : 1);
  const selected = rng() < pick;
  // He starts in any season he plays at an All-NBA First or Second Team level; reserve
  // years are the rookie-ish ones, the down years and the decline.
  const starter = selected && rng() < starterOdds;
  // Selected, then hurt over the break: likelier the more games he missed.
  const played = selected && rng() >= clamp((1 - share) * 0.45, 0, 0.5);
  const captain = format === 'draft' && starter && rng() < 0.8;

  const base = x.idx < 10 ? 136 : x.idx < DRAFT_ERA.from ? 150 : 166;
  const high = Math.round(base + rng() * 24 - 8);
  const low = high - 1 - Math.floor(rng() * 18);
  const won = rng() < 0.5;

  let side = '';
  let opponent = '';
  if (format === 'conf') {
    side = x.conf === 'E' ? 'East' : 'West';
    opponent = x.conf === 'E' ? 'West' : 'East';
  } else if (selected) {
    side = captain ? 'Team LeBron' : 'his team';
    opponent = "the other captain's team";
  }

  let points = 0;
  let mvp = false;
  if (played) {
    points = Math.max(2, Math.round((starter ? 10 : 6) + (x.ovr - 84) * 0.8 + rng() * 14 - 4));
    mvp = won && rng() < clamp((points - 13) / 30 + (captain ? 0.05 : 0), 0, 0.6);
  }
  return { format, selected, starter, captain, played, side, opponent, won: won && side !== '', score: [high, low], points, mvp };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const TEAM_WORD: Record<1 | 2 | 3, string> = { 1: 'First', 2: 'Second', 3: 'Third' };

/** The honours he won, in order of weight: ["Most Valuable Player", "All-NBA First Team", ...]. */
export function honourList(a: Awards): string[] {
  const out: string[] = [];
  if (a.mvp) out.push('Most Valuable Player');
  if (a.fmvp) out.push('Finals MVP');
  if (a.roy) out.push('Rookie of the Year');
  if (a.scoringTitle) out.push('Scoring title');
  if (a.allNba) out.push(`All-NBA ${TEAM_WORD[a.allNba]} Team`);
  if (a.allDefense) out.push(`All-Defensive ${TEAM_WORD[a.allDefense]} Team`);
  if (a.allStar.selected) out.push(a.allStar.mvp ? 'All-Star Game MVP' : 'All-Star');
  return out;
}

/** One sentence on his All-Star Game. */
export function allStarLine(g: AllStarGame): string {
  const [w, l] = g.score;
  if (!g.selected) {
    if (g.format === 'conf') return `Not an All-Star. The ${g.won ? g.side : g.opponent} won ${w}–${l}.`;
    return `Not an All-Star. The game finished ${w}–${l}.`;
  }
  const role = g.starter ? 'Starter' : 'Reserve';
  const who = g.format === 'conf' ? `${role} for the ${g.side}` : g.captain ? 'Captain of Team LeBron' : `${role}, drafted by a captain`;
  const mine = g.format === 'conf' ? `The ${g.side}` : g.captain ? 'Team LeBron' : 'His team';
  const result = g.won ? `${mine} won ${w}–${l}` : `${mine} lost ${l}–${w}`;
  if (!g.played) return `${who}; did not play (injured). ${result}.`;
  return `${who}. ${result}. ${g.points} points.${g.mvp ? ' All-Star Game MVP.' : ''}`;
}

/** The real career's honours for one season, as a list. */
export function ghostHonours(idx: number): string[] {
  const g = GHOST[idx];
  if (!g) return [];
  const a = g.awards;
  const out: string[] = [];
  if (g.mvp) out.push('Most Valuable Player');
  if (g.fmvp) out.push('Finals MVP');
  if (a.roy) out.push('Rookie of the Year');
  if (a.scoringTitle) out.push('Scoring title');
  if (a.allNba) out.push(`All-NBA ${TEAM_WORD[a.allNba]} Team`);
  if (a.allDefense) out.push(`All-Defensive ${TEAM_WORD[a.allDefense]} Team`);
  if (a.allStar) out.push(a.asgMvp ? 'All-Star Game MVP' : a.allStar === 'dnp' ? 'All-Star (did not play)' : 'All-Star');
  return out;
}
