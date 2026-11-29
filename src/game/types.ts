export type Phase = 'title' | 'offseason' | 'midseason' | 'recap' | 'finale';
export type Conf = 'E' | 'W';
export type Workload = 'heavy' | 'standard' | 'managed';

/** 0 missed playoffs, 1 lost R1, 2 lost R2, 3 lost conf finals, 4 lost Finals, 5 champion */
export type PlayoffLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface Mods {
  ppg: number;
  wins: number;
  rest: number;
}

export interface Delta {
  key: 'trust' | 'cast' | 'assets' | 'patience' | 'wear';
  amount: number;
}

export interface InboxItem {
  id: string;
  resolved?: { choiceId: string; label: string; outcome: string; deltas: Delta[] };
}

export interface SeasonRecord {
  idx: number;
  teamId: string;
  wins: number;
  losses: number;
  games: number;
  ppg: number;
  points: number;
  playoff: PlayoffLevel;
  playoffLog: string[];
  /** Every honour of the season, MVP and Finals MVP included */
  awards: Awards;
  headline: string;
  deltas: Delta[];
  /** Team id of this season's champion (his own team when he won it) */
  champion: string;
  /** Co-star arrivals and departures during the year */
  moves: string[];
  /** Teams he beat in the playoffs (they listen to offers the next summer) */
  beat?: string[];
  /** Co-stars who missed time this season, in the narrator's words */
  injuries?: string[];
}

/** 0 none, 1 first team, 2 second team, 3 third team */
export type AllNba = 0 | 1 | 2 | 3;
/** 0 none, 1 first team, 2 second team */
export type AllDefense = 0 | 1 | 2;

/** His All-Star Game. Every one of the 24 seasons had a game. */
export interface AllStarGame {
  /** 'conf' is East against West (through 2016-17); 'draft' is two captains picking teams (from 2017-18). */
  format: 'conf' | 'draft';
  selected: boolean;
  starter: boolean;
  /** Draft era only: he was a captain, so his side is Team LeBron */
  captain: boolean;
  /** Selected but sat out injured when false */
  played: boolean;
  /** His side ('East', 'Team LeBron', ...). When he was not selected: his conference, or '' in the draft era. */
  side: string;
  /** The other side */
  opponent: string;
  /** Whether his side won (false when he had no side) */
  won: boolean;
  /** Final score, winner first */
  score: [number, number];
  /** His points (0 when he did not play) */
  points: number;
  /** All-Star Game MVP */
  mvp: boolean;
}

export interface Awards {
  mvp: boolean;
  fmvp: boolean;
  /** Rookie of the Year (season 0 only) */
  roy: boolean;
  scoringTitle: boolean;
  allNba: AllNba;
  allDefense: AllDefense;
  allStar: AllStarGame;
}

/** A named star on his team. */
export interface CoStar {
  id: string;
  /** Season index he joined */
  since: number;
}

export interface Fork {
  idx: number;
  text: string;
}

export interface GameState {
  version: number;
  seed: number;
  phase: Phase;
  /** Season index, 0 = 2003-04 ... 23 = 2026-27 */
  idx: number;
  teamId: string;
  originTeamId: string;
  /** Relationship between you and LeBron, 0-100 */
  trust: number;
  /** Quality of the supporting cast, 0-100. Derived: depth plus each co-star's current value. */
  cast: number;
  /** Role players, 0-100. Event `cast` effects land here. */
  depth: number;
  /** Named co-stars on his team (at most 3) */
  costars: CoStar[];
  /** Where this timeline has moved stars away from their real teams (star id -> team id) */
  starTeams: Record<string, string>;
  /** Season index in which this timeline moved each star in `starTeams` */
  movedAt: Record<string, number>;
  /** Roster news since the last season ended, shown in the next recap */
  news: string[];
  /** Draft picks and cap flexibility, 0-100 */
  assets: number;
  /** Ownership's patience with you, 0-100 */
  patience: number;
  /** Accumulated mileage on his body, 0-100 */
  wear: number;
  workload: Workload;
  mods: Mods;
  inbox: InboxItem[];
  /** Pool events already seen */
  used: string[];
  flags: string[];
  history: SeasonRecord[];
  forks: Fork[];
  stints: { teamId: string; fromIdx: number }[];
  /** Contracts this timeline wrote (re-signings, free-agent moves), by star id; everyone else follows the contract model */
  contracts: Record<string, Deal>;
  /** The current trade window: which window it is, deals completed, and who arrived in it */
  trades: TradeWindow;
  /** A star he asked for this season (a2_star): getting him pleases him, not trying costs trust */
  want?: string;
}

export interface Deal {
  start: number;
  end: number;
  tier: 'max' | 'near-max' | 'mid';
  rookie?: boolean;
}

export interface TradeWindow {
  /** e.g. "5:summer" or "5:deadline" */
  key: string;
  done: number;
  /** Players acquired in this window (they cannot be traded again until the next one) */
  acquired: string[];
}

export interface Effects {
  trust?: number;
  cast?: number;
  assets?: number;
  patience?: number;
  wear?: number;
  ppg?: number;
  wins?: number;
  rest?: number;
  flag?: string;
  /** Recorded on the career timeline as a point where history bent */
  fork?: string;
}

export type Rng = () => number;

export interface Choice {
  id: string;
  label: string;
  /** Short note about the trade-off, shown under the label */
  hint?: string;
  needAssets?: number;
  effects?: Effects;
  outcome?: string;
  /** Custom logic; may mutate the draft state. A returned string replaces `outcome`. */
  run?: (s: GameState, rng: Rng) => string | void;
}

export interface EventDef {
  id: string;
  from: string;
  subject: (s: GameState) => string;
  body: (s: GameState) => string;
  choices: (s: GameState) => Choice[];
  /** Later messages stay locked until this one is answered */
  blocking?: boolean;
  /** Midseason pool only: restrict to these acts (omit for all) */
  acts?: number[];
  /** Pool messages only: send this one only when it applies (e.g. there is a co-star to ask) */
  when?: (s: GameState) => boolean;
  /** Marks a hinge season message */
  hinge?: boolean;
}
