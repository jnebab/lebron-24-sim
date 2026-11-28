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
  mvp: boolean;
  fmvp: boolean;
  headline: string;
  deltas: Delta[];
  /** Team id of this season's champion (his own team when he won it) */
  champion: string;
  /** Co-star arrivals and departures during the year */
  moves: string[];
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
