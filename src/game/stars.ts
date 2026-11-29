/**
 * Real stars who could plausibly have been his co-star (or stood in his way)
 * between 2003-04 and 2026-27.
 *
 * Season indices: 0 = 2003-04 ... 23 = 2026-27.
 *
 * - `from`/`to`: the seasons in which he was star-level (All-Star / All-NBA calibre).
 * - `peak`: what he adds to a supporting cast at his best, on the 0-100 cast scale.
 * - `teams`: where he really played, as [first season index, team id] stints, each
 *   lasting until the next one starts. A season split by a mid-season trade counts
 *   for the team he finished it with (that is where he plays in the playoffs);
 *   `mid` marks those stints, so the roster at the START of a season can still be
 *   read (`realTeam(..., atStart)`), which is what landing spots and arrivals use. A stint marked `lbj` only happened because
 *   LeBron was on that team (Bosh in Miami, Love in Cleveland, Davis with the
 *   Lakers); without him there, the player stays at `alt` instead.
 * - `first`/`last`: first and last real NBA seasons, where they fall inside the window.
 * - `draft2003`: the 2003 lottery team that really drafted him. If that team wins
 *   the lottery in this timeline, it takes LeBron and Cleveland gets this player.
 *
 * Only well-documented careers are listed; uncertain recent moves are left out
 * rather than guessed (stints simply run on from the last one we are sure of).
 */

export interface Stint {
  from: number;
  team: string;
  /** This stint only happened because LeBron was on the team */
  lbj?: boolean;
  /** Where he plays instead when LeBron is not on `team` */
  alt?: string;
  /** He joined during this season (a mid-season trade or signing): he opened it elsewhere */
  mid?: boolean;
  /** For a first stint marked `mid`: the team he opened that season with */
  opened?: string;
}

/** The shape of a value curve: enough to say what a player adds to a cast in any season. */
export interface ValueCurve {
  from: number;
  to: number;
  peak: number;
  first: number;
  last?: number;
}

export type Pos = 'PG' | 'SG' | 'SF' | 'PF' | 'C';

export interface Star extends ValueCurve {
  id: string;
  name: string;
  pos: Pos;
  /** Birth year (his age in season idx is 2003 + idx - born) */
  born?: number;
  teams: Stint[];
  draft2003?: string;
  /**
   * His real draft, for stars who entered through the 2004-2023 drafts in the first
   * round: the draft's season index (the summer before season `idx`) and the pick
   * number. Second-round picks and draft-and-stash cases we are not sure of are left out.
   */
  drafted?: { idx: number; slot: number };
}

const st = (from: number, team: string, extra: Partial<Stint> = {}): Stint => ({ from, team, ...extra });

export const STARS: Star[] = [
  // --- The 2003 draft class -------------------------------------------------
  { id: 'wade', name: 'Dwyane Wade', born: 1982, pos: 'SG', from: 1, to: 9, peak: 24, first: 0, last: 15, draft2003: 'MIA', teams: [st(0, 'MIA'), st(13, 'CHI'), st(14, 'MIA', { mid: true })] },
  { id: 'bosh', name: 'Chris Bosh', born: 1984, pos: 'PF', from: 2, to: 10, peak: 16, first: 0, last: 12, draft2003: 'TOR', teams: [st(0, 'TOR'), st(7, 'MIA', { lbj: true, alt: 'TOR' })] },
  { id: 'melo', name: 'Carmelo Anthony', born: 1984, pos: 'SF', from: 2, to: 10, peak: 20, first: 0, last: 18, draft2003: 'DEN', teams: [st(0, 'DEN'), st(7, 'NYK', { mid: true }), st(14, 'OKC'), st(15, 'HOU'), st(16, 'POR', { mid: true }), st(18, 'LAL')] },

  // --- Established stars in 2003 --------------------------------------------
  { id: 'duncan', name: 'Tim Duncan', born: 1976, pos: 'PF', from: 0, to: 9, peak: 23, first: 0, last: 12, teams: [st(0, 'SAS')] },
  { id: 'parker', name: 'Tony Parker', born: 1982, pos: 'PG', from: 3, to: 10, peak: 13, first: 0, last: 15, teams: [st(0, 'SAS'), st(15, 'CHA')] },
  { id: 'ginobili', name: 'Manu Ginóbili', born: 1977, pos: 'SG', from: 1, to: 8, peak: 12, first: 0, last: 14, teams: [st(0, 'SAS')] },
  { id: 'shaq', name: "Shaquille O'Neal", born: 1972, pos: 'C', from: 0, to: 2, peak: 21, first: 0, last: 7, teams: [st(0, 'LAL'), st(1, 'MIA'), st(4, 'PHX', { mid: true }), st(6, 'CLE', { lbj: true, alt: 'PHX' }), st(7, 'BOS')] },
  { id: 'kobe', name: 'Kobe Bryant', born: 1978, pos: 'SG', from: 0, to: 9, peak: 24, first: 0, last: 12, teams: [st(0, 'LAL')] },
  { id: 'dirk', name: 'Dirk Nowitzki', born: 1978, pos: 'PF', from: 0, to: 8, peak: 22, first: 0, last: 15, teams: [st(0, 'DAL')] },
  { id: 'nash', name: 'Steve Nash', born: 1974, pos: 'PG', from: 1, to: 6, peak: 18, first: 0, last: 10, teams: [st(0, 'DAL'), st(1, 'PHX'), st(9, 'LAL')] },
  { id: 'garnett', name: 'Kevin Garnett', born: 1976, pos: 'PF', from: 0, to: 6, peak: 21, first: 0, last: 12, teams: [st(0, 'MIN'), st(4, 'BOS'), st(10, 'NJN'), st(11, 'MIN', { mid: true })] },
  { id: 'pierce', name: 'Paul Pierce', born: 1977, pos: 'SF', from: 0, to: 7, peak: 16, first: 0, last: 13, teams: [st(0, 'BOS'), st(10, 'NJN'), st(11, 'WAS'), st(12, 'LAC')] },
  { id: 'rallen', name: 'Ray Allen', born: 1975, pos: 'SG', from: 0, to: 6, peak: 13, first: 0, last: 10, teams: [st(0, 'OKC'), st(4, 'BOS'), st(9, 'MIA', { lbj: true, alt: 'BOS' })] },
  { id: 'iverson', name: 'Allen Iverson', born: 1975, pos: 'PG', from: 0, to: 3, peak: 18, first: 0, last: 6, teams: [st(0, 'PHI'), st(3, 'DEN', { mid: true }), st(5, 'DET', { mid: true }), st(6, 'PHI', { mid: true })] },
  { id: 'tmac', name: 'Tracy McGrady', born: 1979, pos: 'SG', from: 0, to: 4, peak: 19, first: 0, last: 8, teams: [st(0, 'ORL'), st(1, 'HOU'), st(6, 'NYK', { mid: true }), st(7, 'DET'), st(8, 'ATL')] },
  { id: 'yao', name: 'Yao Ming', born: 1980, pos: 'C', from: 1, to: 5, peak: 14, first: 0, last: 7, teams: [st(0, 'HOU')] },
  { id: 'carter', name: 'Vince Carter', born: 1977, pos: 'SG', from: 0, to: 5, peak: 15, first: 0, last: 16, teams: [st(0, 'TOR'), st(1, 'NJN', { mid: true }), st(6, 'ORL'), st(7, 'PHX', { mid: true }), st(8, 'DAL'), st(11, 'MEM'), st(14, 'SAC'), st(15, 'ATL')] },
  { id: 'kidd', name: 'Jason Kidd', born: 1973, pos: 'PG', from: 0, to: 4, peak: 14, first: 0, last: 9, teams: [st(0, 'NJN'), st(4, 'DAL', { mid: true }), st(9, 'NYK')] },
  { id: 'billups', name: 'Chauncey Billups', born: 1976, pos: 'PG', from: 1, to: 6, peak: 12, first: 0, last: 10, teams: [st(0, 'DET'), st(5, 'DEN', { mid: true }), st(7, 'NYK', { mid: true }), st(8, 'LAC'), st(10, 'DET')] },
  { id: 'rasheed', name: 'Rasheed Wallace', born: 1974, pos: 'PF', from: 0, to: 4, peak: 11, first: 0, last: 6, teams: [st(0, 'DET', { mid: true, opened: 'POR' }), st(6, 'BOS')] },
  { id: 'bwallace', name: 'Ben Wallace', born: 1974, pos: 'C', from: 0, to: 3, peak: 11, first: 0, last: 8, teams: [st(0, 'DET'), st(3, 'CHI'), st(4, 'CLE', { mid: true }), st(6, 'DET')] },
  { id: 'brand', name: 'Elton Brand', born: 1979, pos: 'PF', from: 0, to: 3, peak: 13, first: 0, last: 12, teams: [st(0, 'LAC'), st(5, 'PHI'), st(9, 'DAL'), st(10, 'ATL'), st(12, 'PHI')] },
  { id: 'stoudemire', name: "Amar'e Stoudemire", born: 1982, pos: 'PF', from: 1, to: 7, peak: 16, first: 0, last: 12, teams: [st(0, 'PHX'), st(7, 'NYK'), st(11, 'DAL', { mid: true }), st(12, 'MIA')] },
  { id: 'pau', name: 'Pau Gasol', born: 1980, pos: 'PF', from: 2, to: 8, peak: 15, first: 0, last: 15, teams: [st(0, 'MEM'), st(4, 'LAL', { mid: true }), st(11, 'CHI'), st(13, 'SAS')] },
  { id: 'zydrunas', name: 'Zydrunas Ilgauskas', born: 1975, pos: 'C', from: 0, to: 2, peak: 8, first: 0, last: 7, teams: [st(0, 'CLE'), st(7, 'MIA')] },

  // --- Arrived 2004-2012 ------------------------------------------------------
  { id: 'howard', name: 'Dwight Howard', born: 1985, pos: 'C', from: 4, to: 10, peak: 18, first: 1, last: 18, teams: [st(1, 'ORL'), st(9, 'LAL'), st(10, 'HOU'), st(13, 'ATL'), st(14, 'CHA'), st(15, 'WAS'), st(16, 'LAL'), st(17, 'PHI'), st(18, 'LAL')], drafted: { idx: 1, slot: 1 } },
  { id: 'cp3', name: 'Chris Paul', born: 1985, pos: 'PG', from: 4, to: 15, peak: 18, first: 2, last: 22, teams: [st(2, 'NOP'), st(8, 'LAC'), st(14, 'HOU'), st(16, 'OKC'), st(17, 'PHX'), st(20, 'GSW'), st(21, 'SAS'), st(22, 'LAC')], drafted: { idx: 2, slot: 4 } },
  { id: 'durant', name: 'Kevin Durant', born: 1988, pos: 'SF', from: 7, to: 17, peak: 23, first: 4, teams: [st(4, 'OKC'), st(13, 'GSW'), st(16, 'NJN'), st(19, 'PHX', { mid: true }), st(22, 'HOU')], drafted: { idx: 4, slot: 2 } },
  { id: 'westbrook', name: 'Russell Westbrook', born: 1988, pos: 'PG', from: 8, to: 16, peak: 18, first: 5, teams: [st(5, 'OKC'), st(16, 'HOU'), st(17, 'WAS'), st(18, 'LAL', { lbj: true, alt: 'WAS' }), st(19, 'LAC', { mid: true }), st(21, 'DEN')], drafted: { idx: 5, slot: 4 } },
  { id: 'rose', name: 'Derrick Rose', born: 1988, pos: 'PG', from: 6, to: 8, peak: 18, first: 5, last: 20, teams: [st(5, 'CHI'), st(13, 'NYK'), st(14, 'MIN', { mid: true }), st(16, 'DET'), st(17, 'NYK', { mid: true }), st(20, 'MEM')], drafted: { idx: 5, slot: 1 } },
  { id: 'harden', name: 'James Harden', born: 1989, pos: 'SG', from: 9, to: 17, peak: 21, first: 6, teams: [st(6, 'OKC'), st(9, 'HOU'), st(17, 'NJN', { mid: true }), st(18, 'PHI', { mid: true }), st(20, 'LAC', { mid: true })], drafted: { idx: 6, slot: 3 } },
  { id: 'griffin', name: 'Blake Griffin', born: 1989, pos: 'PF', from: 7, to: 12, peak: 15, first: 7, last: 19, teams: [st(7, 'LAC'), st(14, 'DET', { mid: true }), st(17, 'NJN', { mid: true }), st(19, 'BOS')], drafted: { idx: 6, slot: 1 } },
  { id: 'love', name: 'Kevin Love', born: 1988, pos: 'PF', from: 7, to: 11, peak: 14, first: 5, teams: [st(5, 'MIN'), st(11, 'CLE', { lbj: true, alt: 'MIN' }), st(15, 'CLE'), st(19, 'MIA', { mid: true })], drafted: { idx: 5, slot: 5 } },
  { id: 'kyrie', name: 'Kyrie Irving', born: 1992, pos: 'PG', from: 10, to: 20, peak: 17, first: 8, teams: [st(8, 'CLE'), st(14, 'BOS'), st(16, 'NJN'), st(19, 'DAL', { mid: true })], drafted: { idx: 8, slot: 1 } },
  { id: 'curry', name: 'Stephen Curry', born: 1988, pos: 'PG', from: 9, to: 20, peak: 24, first: 6, teams: [st(6, 'GSW')], drafted: { idx: 6, slot: 7 } },
  { id: 'klay', name: 'Klay Thompson', born: 1990, pos: 'SG', from: 11, to: 15, peak: 11, first: 8, teams: [st(8, 'GSW'), st(21, 'DAL')], drafted: { idx: 8, slot: 11 } },
  { id: 'draymond', name: 'Draymond Green', born: 1990, pos: 'PF', from: 12, to: 16, peak: 11, first: 9, teams: [st(9, 'GSW')] },
  { id: 'kawhi', name: 'Kawhi Leonard', born: 1991, pos: 'SF', from: 11, to: 18, peak: 22, first: 8, teams: [st(8, 'SAS'), st(15, 'TOR'), st(16, 'LAC')], drafted: { idx: 8, slot: 15 } },
  { id: 'pg13', name: 'Paul George', born: 1990, pos: 'SF', from: 10, to: 19, peak: 17, first: 7, teams: [st(7, 'IND'), st(14, 'OKC'), st(16, 'LAC'), st(21, 'PHI')], drafted: { idx: 7, slot: 10 } },
  { id: 'aldridge', name: 'LaMarcus Aldridge', born: 1985, pos: 'PF', from: 7, to: 15, peak: 13, first: 3, last: 18, teams: [st(3, 'POR'), st(12, 'SAS'), st(17, 'NJN', { mid: true })], drafted: { idx: 3, slot: 2 } },
  { id: 'butler', name: 'Jimmy Butler', born: 1989, pos: 'SF', from: 12, to: 20, peak: 17, first: 8, teams: [st(8, 'CHI'), st(14, 'MIN'), st(15, 'PHI', { mid: true }), st(16, 'MIA'), st(21, 'GSW', { mid: true })], drafted: { idx: 8, slot: 30 } },
  { id: 'lillard', name: 'Damian Lillard', born: 1990, pos: 'PG', from: 11, to: 20, peak: 17, first: 9, teams: [st(9, 'POR'), st(20, 'MIL'), st(22, 'POR')], drafted: { idx: 9, slot: 6 } },
  { id: 'davis', name: 'Anthony Davis', born: 1993, pos: 'PF', from: 11, to: 20, peak: 22, first: 9, teams: [st(9, 'NOP'), st(16, 'LAL', { lbj: true, alt: 'NOP' }), st(21, 'DAL', { mid: true })], drafted: { idx: 9, slot: 1 } },
  { id: 'derozan', name: 'DeMar DeRozan', born: 1989, pos: 'SG', from: 13, to: 19, peak: 13, first: 6, teams: [st(6, 'TOR'), st(15, 'SAS'), st(18, 'CHI'), st(21, 'SAC')], drafted: { idx: 6, slot: 9 } },

  // --- Arrived 2013 and later -------------------------------------------------
  { id: 'giannis', name: 'Giannis Antetokounmpo', born: 1994, pos: 'PF', from: 14, to: 23, peak: 24, first: 10, teams: [st(10, 'MIL')], drafted: { idx: 10, slot: 15 } },
  { id: 'jokic', name: 'Nikola Jokić', born: 1995, pos: 'C', from: 16, to: 23, peak: 25, first: 12, teams: [st(12, 'DEN')] },
  { id: 'embiid', name: 'Joel Embiid', born: 1994, pos: 'C', from: 14, to: 21, peak: 21, first: 13, teams: [st(13, 'PHI')], drafted: { idx: 11, slot: 3 } },
  { id: 'simmons', name: 'Ben Simmons', born: 1996, pos: 'PG', from: 14, to: 17, peak: 12, first: 14, teams: [st(14, 'PHI'), st(18, 'NJN', { mid: true })], drafted: { idx: 13, slot: 1 } },
  { id: 'towns', name: 'Karl-Anthony Towns', born: 1995, pos: 'C', from: 15, to: 22, peak: 14, first: 12, teams: [st(12, 'MIN'), st(21, 'NYK')], drafted: { idx: 12, slot: 1 } },
  { id: 'booker', name: 'Devin Booker', born: 1996, pos: 'SG', from: 17, to: 23, peak: 15, first: 12, teams: [st(12, 'PHX')], drafted: { idx: 12, slot: 13 } },
  { id: 'jbrown', name: 'Jaylen Brown', born: 1996, pos: 'SG', from: 17, to: 23, peak: 14, first: 13, teams: [st(13, 'BOS')], drafted: { idx: 13, slot: 3 } },
  { id: 'tatum', name: 'Jayson Tatum', born: 1998, pos: 'SF', from: 17, to: 22, peak: 20, first: 14, teams: [st(14, 'BOS')], drafted: { idx: 14, slot: 3 } },
  { id: 'mitchell', name: 'Donovan Mitchell', born: 1996, pos: 'SG', from: 17, to: 23, peak: 15, first: 14, teams: [st(14, 'UTA'), st(19, 'CLE')], drafted: { idx: 14, slot: 13 } },
  { id: 'luka', name: 'Luka Dončić', born: 1999, pos: 'PG', from: 17, to: 23, peak: 24, first: 15, teams: [st(15, 'DAL'), st(21, 'LAL', { mid: true })], drafted: { idx: 15, slot: 3 } },
  { id: 'sga', name: 'Shai Gilgeous-Alexander', born: 1998, pos: 'PG', from: 19, to: 23, peak: 24, first: 15, teams: [st(15, 'LAC'), st(16, 'OKC')], drafted: { idx: 15, slot: 11 } },
  { id: 'edwards', name: 'Anthony Edwards', born: 2001, pos: 'SG', from: 20, to: 23, peak: 17, first: 17, teams: [st(17, 'MIN')], drafted: { idx: 17, slot: 1 } },
  { id: 'brunson', name: 'Jalen Brunson', born: 1996, pos: 'PG', from: 20, to: 23, peak: 14, first: 15, teams: [st(15, 'DAL'), st(19, 'NYK')] },
  { id: 'wemby', name: 'Victor Wembanyama', born: 2004, pos: 'C', from: 22, to: 23, peak: 20, first: 20, teams: [st(20, 'SAS')], drafted: { idx: 20, slot: 1 } },
];

/**
 * Deep rosters whose strength came from players below the star tier (rivals only).
 * [team, first season, last season, bonus in wins].
 */
export const SUPPORT: [string, number, number, number][] = [
  ['DET', 0, 4, 6], // Hamilton and Prince around the starless 2004 champions
  ['IND', 0, 2, 6], // Jermaine O'Neal and Ron Artest: 61 wins in 2003-04
  ['PHX', 1, 5, 3], // Shawn Marion and the seven-seconds offence
  ['BOS', 4, 8, 3], // Rajon Rondo alongside the Big Three
  ['CHI', 7, 8, 4], // Joakim Noah and Luol Deng: 62 wins in 2010-11
  ['MEM', 8, 12, 8], // Marc Gasol, Zach Randolph and Mike Conley
  ['IND', 9, 12, 6], // Roy Hibbert and David West
  ['ATL', 11, 11, 8], // the 60-win 2014-15 Hawks
  ['TOR', 12, 15, 6], // Kyle Lowry, then Pascal Siakam
  ['MIL', 15, 21, 6], // Khris Middleton, Brook Lopez, then Jrue Holiday
  ['MIA', 16, 20, 4], // Bam Adebayo
  ['DEN', 17, 21, 6], // Jamal Murray and Michael Porter Jr.
  ['PHX', 17, 19, 4], // Deandre Ayton and Mikal Bridges
  ['BOS', 19, 22, 6], // Jrue Holiday, Derrick White, Kristaps Porzingis
  ['OKC', 20, 23, 8], // Jalen Williams, Chet Holmgren and a deep bench
  ['CLE', 19, 23, 6], // Darius Garland, Evan Mobley, Jarrett Allen
  ['NYK', 20, 23, 4], // Mikal Bridges, Josh Hart, OG Anunoby
  ['MIN', 20, 22, 4], // Rudy Gobert and Julius Randle
];

export function supportBonus(teamId: string, idx: number): number {
  return SUPPORT.filter(([t, a, b]) => t === teamId && idx >= a && idx <= b).reduce((sum, x) => sum + x[3], 0);
}

export const STAR_BY_ID: Record<string, Star> = Object.fromEntries(STARS.map((s) => [s.id, s]));

/** Points of cast value gained per season while a young star grows into his window. */
const RISE = 4;
/** Points lost per season once his star-level years are over. */
const DECLINE = 3.5;

/** What he adds to a cast in a given season (0 if not in the league). */
export function starValue(star: ValueCurve, idx: number): number {
  if (idx < star.first || (star.last !== undefined && idx > star.last)) return 0;
  const v = idx < star.from ? star.peak - RISE * (star.from - idx) : idx > star.to ? star.peak - DECLINE * (idx - star.to) : star.peak;
  return Math.max(0, Math.round(v));
}

export function starTrend(star: ValueCurve, idx: number): 'Rising' | 'Prime' | 'Fading' {
  return idx < star.from ? 'Rising' : idx > star.to ? 'Fading' : 'Prime';
}

/** His real team in a season, before this timeline's own changes. */
export function realTeam(star: Star, idx: number, lebronTeam: string, atStart = false): string | null {
  if (idx < star.first || (star.last !== undefined && idx > star.last)) return null;
  let at = -1;
  star.teams.forEach((t, i) => {
    if (t.from <= idx) at = i;
  });
  if (at < 0) return null;
  let stint = star.teams[at];
  // Opening-night roster: a stint that began mid-season does not count yet.
  if (atStart && stint.mid && stint.from === idx) {
    if (at === 0) return stint.opened ?? null;
    stint = star.teams[at - 1];
  }
  if (stint.lbj && stint.team !== lebronTeam) return stint.alt ?? null;
  return stint.team;
}
