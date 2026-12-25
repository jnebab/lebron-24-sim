export type Phase = 'title' | 'offseason' | 'midseason' | 'playoffs' | 'recap' | 'finale';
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
  /** His playoff series, in order: opponent, games won and lost, and the round (0 first round ... 3 Finals) */
  series?: SeriesResult[];
  /** Co-stars who missed time this season, in the narrator's words */
  injuries?: string[];
  /** The three checkpoint reports (about 20, 50 and 60 games) */
  reports?: Checkpoint[];
  /** Plan against actual: expected wins and games at tip-off, minutes target and minutes played */
  plan?: { wins: number; games: number; minutes: number; actualMinutes: number };
  /** The head coach that season (archetype) */
  coach?: string;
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
  /** The seed the career started from. Never changes: draft classes and free-agent classes are generated from it. */
  career: number;
  phase: Phase;
  /** Season index, 0 = 2003-04 ... 23 = 2026-27 */
  idx: number;
  teamId: string;
  originTeamId: string;
  /** Relationship between you and LeBron, 0-100 */
  trust: number;
  /** Quality of the supporting cast, 0-100. Derived: depth plus each co-star's current value. */
  cast: number;
  /** Role players, 0-100. Event `cast` effects land here. The engine's single source of truth for the bench's worth. */
  depth: number;
  /**
   * The unnamed role players behind `depth` (bench.ts). Presentation only: their values always add up to
   * `depth` (rounded), and nothing in the engine reads them back, so they never change an outcome.
   */
  bench: BenchPlayer[];
  /** Recent bench changes that had no news line of their own (memo effects), newest last */
  benchLog?: { idx: number; text: string }[];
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
  /** Your first-round picks that you have traded away: draft season index -> the team that owns it */
  picksOwed: Record<string, string>;
  /** Players you drafted who are still developing (they add to the cast through `youth`) */
  prospects: Prospect[];
  /** This summer's draft room (null outside the offseason or before the first draft) */
  draft: DraftRoom | null;
  /** This summer's free-agency board */
  fa: FaRoom | null;
  /** The head coach (every team he plays for has one) */
  coach: Coach;
  staff: Staff;
  rotation: Rotation;
  /** LeBron's minutes plan; null follows the trainer memo's preset (`workload`) */
  minutes: MinutesPlan | null;
  /** The season being played (set when it tips off, cleared at the recap) */
  run: SeasonRun | null;
  /** The playoffs being played, from the end of the regular season to the recap (playoffs.ts) */
  post: PostRun | null;
  /** This season's checkpoint reports so far */
  reports: Checkpoint[];
  /** The owner: this season's mandate, his trust in your word, and past verdicts */
  owner: OwnerState;
  /** Trade talks in the current window: counters, moods, cold teams and offers on your desk */
  talks: TalksState;
}

/**
 * A drafted player in development, as a plain description
 * (generated players are not in STARS); a real star also carries his id and keeps his real curve.
 */
export interface Prospect {
  id: string;
  /** A real star from STARS, when he is one */
  star?: string;
  name: string;
  pos: 'PG' | 'SG' | 'SF' | 'PF' | 'C';
  born: number;
  from: number;
  to: number;
  peak: number;
  first: number;
  last?: number;
  profile: {
    shooting: number;
    creation: number;
    defence: number;
    rim: number;
    rebounding: number;
    durability: number;
    ballNeed: number;
    archetype: string;
  };
  /** Draft season index and pick number */
  drafted: number;
  slot: number;
  /** His current deal: the rookie scale first, then whatever he re-signed for */
  deal: Deal;
}

/** Skill grades 1-10, the StarProfile keys without the archetype. */
export interface Grades {
  shooting: number;
  creation: number;
  defence: number;
  rim: number;
  rebounding: number;
  durability: number;
  ballNeed: number;
}

/**
 * A role player on the bench: unnamed (an archetype, an age, a position) and
 * never modelled on a real player. `value` is his share of `depth`, in depth points.
 */
export interface BenchPlayer {
  id: string;
  /** e.g. "3-and-D wing" */
  archetype: string;
  pos: 'PG' | 'SG' | 'SF' | 'PF' | 'C';
  born: number;
  /** Depth points he accounts for (an integer, at least 1) */
  value: number;
  grades: Grades;
  /** How he arrived */
  how: 'drafted' | 'signed' | 'traded' | 'original' | 'minimum';
  /** The team he came from (a trade), when known */
  from?: string;
  /** Season index he joined */
  since: number;
  /** Last season index of his contract */
  until: number;
  tier: 'mid' | 'min' | 'rookie';
}

export interface DraftRoom {
  idx: number;
  /** The team this room belongs to (rebuilt if he moves) */
  teamId: string;
  /** Your pick number, or null when you have no pick (traded, sold, or used) */
  slot: number | null;
  /** Where your own pick landed before any trade (for the record) */
  ownSlot: number | null;
  /** Lottery note for the draft room */
  lottery: string;
  /** Scouting reports per prospect id (0 to 2) */
  scouted: Record<string, number>;
  /** Reports used this summer (the first few are free) */
  reports: number;
  /** Pick trades made this summer (up, down, sold) */
  moves: number;
  /** The prospect you took, if any */
  took: string | null;
  /** The draft has been held (you picked, passed, or the scouting director picked for you) */
  done: boolean;
  /** Picks that changed hands in this draft: pick number -> the team holding it now */
  held: Record<string, string>;
}

export interface FaBid {
  id: string;
  tier: 'max' | 'near-max' | 'mid' | 'min';
  years: number;
  pitch: 'costar' | 'starter' | 'sixth';
  chance: number;
  signed: boolean;
  /** Where he went when he said no */
  went?: string;
}

export interface FaRoom {
  idx: number;
  teamId: string;
  /** Bids on other teams' free agents this summer, in order */
  bids: FaBid[];
  /** Your own players whose deals ran out: re-sign or let go (co-star ids and prospect ids) */
  pending: string[];
  /** Role players signed this summer (generated ids) */
  signed: string[];
  /** The mid-level exception has been used */
  mle: boolean;
}

export interface Deal {
  start: number;
  end: number;
  tier: 'max' | 'near-max' | 'mid' | 'min';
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

// ---------------------------------------------------------------------------
// On the floor: the head coach, the rotation, the minutes plan and the season's checkpoints
// ---------------------------------------------------------------------------

/** How a coach wants to play. 'balanced' is the neutral system: it changes no fit weights. */
export type CoachSystem = 'pace' | 'defence' | 'iso' | 'motion' | 'develop' | 'balanced';

export type CoachTier = 'budget' | 'standard' | 'premium';

/** A head coach. Always fictional and unnamed: described by archetype and background only. */
export interface Coach {
  id: string;
  /** Short label, e.g. "Defence-first veteran" */
  archetype: string;
  /** One line of background, e.g. "won a title as an assistant" */
  background: string;
  age: number;
  /** Seasons as an NBA head coach before this job */
  experience: number;
  system: CoachSystem;
  /** 1-10 each; 5 is league average */
  ratings: CoachRatings;
  tier: CoachTier;
  /** Last season index of his contract */
  until: number;
  /** Season index he took this job (the first season of this timeline for an incumbent) */
  since: number;
  teamId: string;
  /** LeBron's relationship with him, 0-100 (50 neutral) */
  rapport: number;
}

export interface CoachRatings {
  offence: number;
  defence: number;
  development: number;
  stars: number;
  playoffs: number;
}

export interface Staff {
  /** Window key ("5:summer", "5:deadline") of the last coaching change */
  changed: string;
  /** Coaching changes since the last season ended, for the recap */
  news: string[];
}

export type Role = 'starter' | 'sixth' | 'reserve';
export type Closing = 'offence' | 'balanced' | 'defence';
export type Usage = 'lebron' | 'shared' | 'costar';
export type StretchRest = 'play' | 'rest';

export interface Rotation {
  /** Auto: every co-star starts, the offence is shared, balanced closing, no named bench creator, prospects behind the rotation */
  auto: boolean;
  /** Roles by co-star id or prospect id (anyone missing gets his auto role) */
  roles: Record<string, Role>;
  closing: Closing;
  usage: Usage;
  /** Co-star id who runs the offence when LeBron sits ('' = by committee) */
  bench: string;
}

/** LeBron's minutes plan: a nightly target and a rest policy for three stretches of the season. */
export interface MinutesPlan {
  target: 32 | 34 | 36 | 38 | 40;
  /** Back-to-backs */
  b2b: StretchRest;
  /** The run after the All-Star break */
  post: StretchRest;
  /** The last two weeks */
  last: StretchRest;
}

/** A season report at a checkpoint (about 20, 50 and 60 games in). Model estimates. */
export interface Checkpoint {
  /** Team games played at the checkpoint */
  at: number;
  wins: number;
  losses: number;
  /** Wins on an 82-game pace */
  pace: number;
  /** Conference seed if the season ended today */
  seed: number;
  /** `why`: the games he has missed so far, by cause */
  lebron: { games: number; ppg: number; minutes: number; planMinutes: number; planGames: number; why?: string };
  ortg: number;
  drtg: number;
  lineups: string[];
  /** Mood is 'content', 'wants more' or 'unhappy'; `was` is the previous report's when it changed */
  costars: { id: string; form: string; health: string; mood: string; was?: string }[];
  wear: string;
  suggestions: string[];
}

/** The season in progress: its dice, drawn when it starts, and the stretch already played. */
export interface SeasonRun {
  idx: number;
  /** Uniform dice: his injury (two), the season's luck, his scoring luck */
  dice: [number, number, number, number];
  /** Seed for co-star injuries this season */
  injSeed: number;
  /** Game numbers of the three checkpoints (scaled for short seasons) */
  marks: [number, number, number];
  /** Locked in by the deadline (games 1 to marks[1]) */
  locked: { wins: number; games: number; points: number };
  /** Mods at the start: a midseason memo's change lands on the games after the deadline */
  modsAtStart: { wins: number; rest: number; ppg: number };
  /** The plan at the start of the season: expected wins and games, minutes target */
  plan: { wins: number; games: number; minutes: number };
}

// ---------------------------------------------------------------------------
// The playoffs, played game by game (playoffs.ts)
// ---------------------------------------------------------------------------

/** One finished series of his: `round` 0 is the first round, 3 the Finals. */
export interface SeriesResult {
  opp: string;
  w: number;
  l: number;
  round: number;
}

export type MinutesCall = 'save' | 'normal' | 'all';
export type DefenceCall = 'team' | 'star' | 'paint';
export type OffenceCall = 'normal' | 'lebron' | 'share' | 'threes';

/** The three calls you make before a playoff game. */
export interface Calls {
  minutes: MinutesCall;
  defence: DefenceCall;
  offence: OffenceCall;
}

/** The finished regular season: everything the end of the season still needs once the playoffs are over. */
export interface SeasonEnd {
  wins: number;
  games: number;
  ppg: number;
  points: number;
  wins82: number;
  sixty: Checkpoint;
  actualMinutes: number;
  /** His wear load for the season and the coach's multiplier on it */
  load: number;
  wearMult: number;
  injuries: string[];
  /** The five meters before the season's consequences */
  before: Record<Delta['key'], number>;
}

/** A finished playoff game, as the series keeps it. */
export interface PostGame {
  home: boolean;
  won: boolean;
  us: number;
  them: number;
  pts: number;
}

/** The last game played, in full. */
export interface PostGameFull extends PostGame {
  n: number;
  /** Score after each of the first three quarters, yours first */
  q: [number, number][];
  min: number;
  reb: number;
  ast: number;
  story: string;
  /** It came down to a last-shot decision */
  wire?: { kind: 'down' | 'up'; choice: string; worked: boolean };
}

export interface ShotOption {
  id: string;
  label: string;
  why: string;
  /** Chance it works, 0 to 1 */
  chance: number;
}

/** A game stopped before its last possession, waiting for your decision. */
export interface PostShot {
  /** 'down': you have the ball, one point behind. 'up': they have it, you lead by one. */
  kind: 'down' | 'up';
  secs: number;
  us: number;
  them: number;
  q: [number, number][];
  /** What the floor looks like */
  look: string;
  options: ShotOption[];
}

/** One series in the bracket. For his own, the score is filled in when it ends. */
export interface PostTie {
  a: string;
  b: string;
  aw: number;
  bw: number;
}

export interface PostSeries {
  round: number;
  opp: string;
  /** He has home court (games 1, 2, 5 and 7) */
  home: boolean;
  /** Neutral win chance of one game at a neutral site, as a logit: a best-of-seven on it has the series odds of the season simulator */
  logit: number;
  games: PostGame[];
  /** Calls the opponent has adjusted to, with the games each has to be left alone before it works again */
  seen: Partial<Record<DefenceCall | OffenceCall, number>>;
}

export interface PostRun {
  idx: number;
  end: SeasonEnd;
  /** Playoff strength of every team in the field, his included */
  field: Record<string, number>;
  /** Team ids by seed */
  seeds: Record<Conf, string[]>;
  /** The bracket so far: ties per round, East first */
  rounds: PostTie[][];
  /** What the screen is on: a game to prepare, a last shot to call, a result, the card between rounds, or the end */
  stage: 'game' | 'shot' | 'result' | 'between' | 'over';
  series: PostSeries;
  calls: Calls;
  /** His legs, 0-100 (100 is fresh) */
  legs: number;
  /** Nights he gave you everything: they become extra wear at the end of the season (playoffs.ts extraWear) */
  heavy: number;
  shot: PostShot | null;
  last: PostGameFull | null;
  /** Games in the last action (more than one after "play out this series") */
  batch: number;
  done: SeriesResult[];
  /** Set when the run is over */
  champion: string;
  /** His totals over the run */
  tot: { g: number; pts: number; reb: number; ast: number };
  /** Story lines already used in this run */
  told: string[];
}

// ---------------------------------------------------------------------------
// Front-office politics: the owner's mandate and trade talks (save version 6)
// ---------------------------------------------------------------------------

/** A season goal: 0 missing the playoffs is fine, 1 make them, 2 win a round, 3 conference finals, 4 Finals, 5 title. */
export type Target = 0 | 1 | 2 | 3 | 4 | 5;

/** The owner's terms for one season. */
export interface Mandate {
  idx: number;
  teamId: string;
  /** The result he expects */
  target: Target;
  /** The default mandate's clause: one round more if the cast ends the season at 65 or better */
  raise: boolean;
  /** Payroll ceiling in cap-sheet units (cap line 9, tax line 12) */
  budget: number;
  /** 'two-year': this season's miss is (partly) forgiven and next season's target is one level higher */
  horizon: 'season' | 'two-year';
  /** Share of a miss forgiven this season under a two-year plan (1 = all of it) */
  forgive: number;
  /** How the terms came about */
  kind: 'default' | 'stretch' | 'retool' | 'plan';
  /** Picks & cap the owner puts in for a promise (paid when agreed) */
  injection: number;
  /** Agreed: the terms bind for the season */
  agreed: boolean;
  /** Proposals made this summer */
  rounds: number;
  /** This summer's negotiation, in order */
  log: string[];
}

/** How a season went against the mandate. */
export interface MandateResult {
  idx: number;
  teamId: string;
  target: Target;
  /** Target after the cast clause */
  effective: Target;
  level: number;
  /** level - effective */
  gap: number;
  met: boolean;
  kind: Mandate['kind'];
  budget: number;
  /** Patience the result moved */
  patience: number;
  /** Over-budget patience charged during the season */
  overrun: number;
}

export interface OwnerState {
  mandate: Mandate | null;
  /** The owner's trust in your word, -3..3: kept promises raise it, broken ones lower it */
  credit: number;
  /** Extra budget earned by a met stretch target (applies to the next mandate) */
  bonus: number;
  /** A two-year plan's second year: that season's target is raised by `bump` */
  plan: { idx: number; teamId: string; bump: number } | null;
  /** Patience charged for going over the budget this season */
  overrun: number;
  history: MandateResult[];
}

/** Talks with one team in the current window. */
export interface TeamTalks {
  /** Proposals sent that they did not take as they were */
  rounds: number;
  /** Their patience with you, 0-100 (the "talks" meter) */
  mood: number;
  lowballs: number;
  walks: number;
  /** Counters they made, and deals agreed with them, this window */
  countered: number;
  deals: number;
  cold: boolean;
  /** Their counter-offer, while it stands */
  counter: TradeOffer | null;
  /** Players of theirs you asked about (rival bidders hear about it) */
  targets: string[];
}

/** A deal on the table: theirs (incoming) or their counter to yours. */
export interface TradeOffer {
  id: string;
  teamId: string;
  get: string[];
  give: string[];
  assets: number;
  depth: number;
  takeBack?: string[];
  /** One line on what they want (narrated) */
  pitch: string;
  status: 'open' | 'accepted' | 'declined' | 'withdrawn';
}

export interface TalksState {
  /** The window these talks belong to (a trade window key), and the team you run */
  key: string;
  teamId: string;
  teams: Record<string, TeamTalks>;
  /** Offers other teams brought to you this window */
  offers: TradeOffer[];
  log: string[];
}
