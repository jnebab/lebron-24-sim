/**
 * The playoffs, played game by game.
 *
 * The season simulator decides a series with one coin, weighted by the strength gap
 * (engine.ts `runBracket`). Here the same series is played: its odds are turned into
 * the chance of a single game, so that a best-of-seven with neutral calls is won
 * exactly as often as the simulator's coin says. Your calls (his minutes, the
 * defence, the offence) then move one game at a time.
 *
 * Nothing in this module touches the save's rng. Every draw comes from a stream
 * seeded by the career, the season, the seed the playoffs opened on, the round and
 * the game, so a reload lands on the same dice whatever you call.
 */
import { TEAMS, ageAt, teamLabel } from './data';
import { overall } from './engine';
import { conferenceRivals, rivalField, rosterFits } from './league';
import { describeStar, hash, lebronProfile } from './players';
import { tellGame, type StoryCtx } from './playoffStory';
import { STAR_BY_ID, starValue } from './stars';
import type { Calls, Conf, DefenceCall, GameState, OffenceCall, PlayoffLevel, PostGameFull, PostRun, PostSeries, PostShot, PostTie, Rng, SeasonEnd, SeriesResult, ShotOption } from './types';

export const ROUND_NAMES = ['first round', 'second round', 'conference finals', 'Finals'];
/** Spread of the series win curve: a 5-win edge in strength wins about 73% of series. */
export const SERIES_SCALE = 5;

/** What a postseason leaves behind, played or simulated. */
export interface PostResult {
  level: PlayoffLevel;
  champion: string;
  log: string[];
  beat: string[];
  series: SeriesResult[];
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export const NEUTRAL: Calls = { minutes: 'normal', defence: 'team', offence: 'normal' };

/** 1v8, 4v5, 3v6, 2v7 for an eight-team field; two teams play each other. */
export function bracketOrder<T>(field: T[]): T[] {
  return field.length === 8 ? [field[0], field[7], field[3], field[4], field[2], field[5], field[1], field[6]] : field;
}

/** A stream of its own for one purpose. Never the save's rng. */
function stream(s: GameState, ...parts: (string | number)[]): Rng {
  let a = Math.floor(hash('post', s.career, s.idx, s.seed, ...parts, 'x') * 4294967296) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Roughly normal noise with this standard deviation. */
const bell = (r: Rng, sd: number) => (r() + r() + r() + r() - 2) * sd * 1.73;

// ---------------------------------------------------------------------------
// The arithmetic of a best-of-seven
// ---------------------------------------------------------------------------

/** Home court in one game, as a logit: about 5 points of win chance either way. */
export const HOME_EDGE = 0.22;
/** The 2020 playoffs were played on one campus: nobody was at home. */
export const BUBBLE = 16;
const homeEdge = (idx: number) => (idx === BUBBLE ? 0 : HOME_EDGE);

/** 2-2-1-1-1: is game `n` (1-7) at home for the team with home court? */
const atHome = (n: number) => n === 1 || n === 2 || n === 5 || n === 7;

/** Chance to win a best-of-seven from `w`-`l`, with this neutral-site logit for every game. */
export function seriesProb(x: number, home: boolean, edge = HOME_EDGE, w = 0, l = 0): number {
  if (w === 4) return 1;
  if (l === 4) return 0;
  const p = sigmoid(x + (atHome(w + l + 1) === home ? edge : -edge));
  return p * seriesProb(x, home, edge, w + 1, l) + (1 - p) * seriesProb(x, home, edge, w, l + 1);
}

/** The neutral-site logit of one game that makes a best-of-seven come out at `p`. */
export function solveLogit(p: number, home: boolean, edge = HOME_EDGE): number {
  const want = clamp(p, 1e-6, 1 - 1e-6);
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (seriesProb(mid, home, edge) < want) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------------------
// Opening the playoffs and the bracket
// ---------------------------------------------------------------------------

/** Sets up the bracket and the first series (mutates the draft state). Draws nothing from the save's rng. */
export function openPlayoffs(s: GameState, end: SeasonEnd, power: number): void {
  const conf = TEAMS[s.teamId].conf;
  const field: PostRun['field'] = {};
  const seeds = {} as PostRun['seeds'];
  for (const side of ['E', 'W'] as Conf[]) {
    // The same field and seeding as the simulator: the top eight by strength, his team in for the last of them.
    const rivals = conferenceRivals(s, side).map((r) => ({ id: r.teamId, strength: r.strength }));
    const teams = side === conf ? [...rivals.slice(0, 7), { id: s.teamId, strength: power }].sort((a, b) => b.strength - a.strength) : rivals.slice(0, 8);
    seeds[side] = teams.map((t) => t.id);
    for (const t of teams) field[t.id] = t.strength;
  }
  const post: PostRun = {
    idx: s.idx,
    end,
    field,
    seeds,
    rounds: [],
    stage: 'game',
    series: { round: 0, opp: '', home: true, logit: 0, games: [], seen: {} },
    calls: { ...NEUTRAL },
    legs: 100,
    heavy: 0,
    shot: null,
    last: null,
    batch: 0,
    done: [],
    champion: '',
    tot: { g: 0, pts: 0, reb: 0, ast: 0 },
    told: [],
  };
  s.post = post;
  openRound(s, 0);
}

/** A series between two other teams: the simulator's coin and its length, from its own stream. */
function otherSeries(s: GameState, round: number, a: string, b: string): PostTie {
  const post = s.post!;
  const r = stream(s, 'tie', round, a, b);
  const gap = post.field[a] + (r() * 4 - 2) - (post.field[b] + (r() * 4 - 2));
  const aWins = r() < sigmoid(gap / SERIES_SCALE);
  const lost = Math.abs(gap) < 7 ? (r() < 0.5 ? 2 : 3) : r() < 0.4 ? 0 : 1;
  return { a, b, aw: aWins ? 4 : lost, bw: aWins ? lost : 4 };
}

const winnerOf = (t: PostTie) => (t.aw === 4 ? t.a : t.b);

/** Pairs up the next round, settles the other series, and opens his (when he is still in). */
function openRound(s: GameState, round: number): void {
  const post = s.post!;
  const pairs: [string, string][] = [];
  if (round === 0) for (const side of ['E', 'W'] as Conf[]) pairUp(bracketOrder(post.seeds[side]), pairs);
  else pairUp(post.rounds[round - 1].map(winnerOf), pairs);
  post.rounds[round] = pairs.map(([a, b]) => (a === s.teamId || b === s.teamId ? { a, b, aw: 0, bw: 0 } : otherSeries(s, round, a, b)));
  const mine = pairs.find((p) => p.includes(s.teamId));
  if (!mine) return;
  const opp = mine[0] === s.teamId ? mine[1] : mine[0];
  // The rival's own noise for this series (injuries, matchups), drawn once, as the simulator does.
  const noise = stream(s, 'gap', round, opp)() * 4 - 2;
  const gap = post.field[s.teamId] - (post.field[opp] + noise);
  const home = post.field[s.teamId] >= post.field[opp];
  post.series = { round, opp, home, logit: solveLogit(sigmoid(gap / SERIES_SCALE), home, homeEdge(s.idx)), games: [], seen: {} };
  post.calls = { ...NEUTRAL };
}

function pairUp(teams: string[], into: [string, string][]): void {
  for (let i = 0; i < teams.length; i += 2) into.push([teams[i], teams[i + 1]]);
}

/** Has nothing been played yet? (Then "skip to the end" is the old simulator, dice and all.) */
export function untouched(post: PostRun): boolean {
  return post.tot.g === 0 && post.done.length === 0 && !post.shot;
}

export const wins = (sr: PostSeries) => sr.games.filter((g) => g.won).length;
export const losses = (sr: PostSeries) => sr.games.filter((g) => !g.won).length;
/** Is the coming game (or game `n`) of this series at home? */
export const homeGame = (sr: PostSeries, n = sr.games.length + 1) => atHome(n) === sr.home;

// ---------------------------------------------------------------------------
// The two teams
// ---------------------------------------------------------------------------

export interface FloorStar {
  id: string;
  name: string;
  /** Last name, for tight lines */
  short: string;
  value: number;
  shooting: number;
  creation: number;
  defence: number;
  rim: number;
  pos: string;
}

const SHORT: Record<string, string> = { yao: 'Yao', giannis: 'Giannis', sga: 'Gilgeous-Alexander', wemby: 'Wembanyama', carter: 'Carter' };

function floorStar(id: string, idx: number): FloorStar {
  const st = STAR_BY_ID[id];
  const g = describeStar(id).profile;
  return { id, name: st.name, short: SHORT[id] ?? st.name.split(' ').slice(1).join(' '), value: starValue(st, idx), shooting: g.shooting, creation: g.creation, defence: g.defence, rim: g.rim, pos: st.pos };
}

/** Rosters are fixed once the playoffs start, so each series reads its opponent once. */
const scouted = new WeakMap<PostSeries, FloorStar[]>();

/** The opponent's real stars this season, best first (at most three; nobody worth less than 5). */
export function oppStars(s: GameState): FloorStar[] {
  const sr = s.post!.series;
  let list = scouted.get(sr);
  if (!list) {
    const team = rivalField(s).find((r) => r.teamId === sr.opp);
    list = (team?.stars ?? []).map((id) => floorStar(id, s.idx)).filter((x) => x.value >= 5).slice(0, 3);
    scouted.set(sr, list);
  }
  return list;
}

/** His co-stars, best on the floor first. */
export function mates(s: GameState): FloorStar[] {
  const fits = rosterFits(s.costars.map((c) => c.id), s.idx);
  return s.costars.map((c) => floorStar(c.id, s.idx)).sort((a, b) => b.value * fits[b.id].mult - a.value * fits[a.id].mult);
}

/** Outside shooting of everyone who is not a star, 1-10: a team trait for the season, and it rises with the era. */
function roleShooting(teamId: string, idx: number): number {
  return 4.2 + idx * 0.09 + hash('shoot', idx, teamId, 'team') * 2.4;
}

/** A team's shooting, 1-10: its stars by weight, and the role players. */
function teamShooting(stars: Pick<FloorStar, 'value' | 'shooting'>[], teamId: string, idx: number): number {
  let w = 16;
  let sum = roleShooting(teamId, idx) * 16;
  for (const st of stars) {
    sum += st.shooting * st.value;
    w += st.value;
  }
  return sum / w;
}

/** What he still is, 0-1: his rating against the season curve's top and bottom. */
const prime = (s: GameState) => clamp((overall(s) - 80) / 18, 0, 1);

/** How well he guards, 0-1: best from about 24 to 32, much less past 37. */
function guardGrade(age: number): number {
  if (age < 24) return 0.62 + (age - 19) * 0.07;
  if (age <= 32) return 1;
  return Math.max(0.25, 1 - (age - 32) * 0.085);
}

// ---------------------------------------------------------------------------
// Legs
// ---------------------------------------------------------------------------

/** Below this his legs are called tired. A normal night never takes anything out of them. */
export const LEGS_OK = 85;

/** How fast he tires: faster past 33 and with a lot of wear on his body. */
export function drainRate(s: GameState): number {
  return clamp(1 + Math.max(0, ageAt(s.idx) - 33) * 0.05 + Math.max(0, s.wear - 45) * 0.006, 1, 1.5);
}

/** What a night takes out of his legs, out of 100. */
const MINUTES_COST = { save: -30, normal: 0, all: 32 } as const;
const STAR_COST = 12;
const LEBRON_COST = 12;
const SHARE_REST = 8;

function legsCost(s: GameState, c: Calls): number {
  const work = Math.max(0, MINUTES_COST[c.minutes]) + (c.defence === 'star' ? STAR_COST : 0) + (c.offence === 'lebron' ? LEBRON_COST : 0);
  return work * drainRate(s) + Math.min(0, MINUTES_COST[c.minutes]) - (c.offence === 'share' ? SHARE_REST : 0);
}

/** Share of what he has lost that comes back before the next game. */
const NIGHT = 0.45;

/** His legs after tonight on these calls, with the days off before the next game. */
export function legsAfter(s: GameState, c: Calls = s.post!.calls): number {
  const l = clamp(s.post!.legs - legsCost(s, c), 0, 100);
  return Math.round((l + (100 - l) * NIGHT) * 10) / 10;
}

/** Extra days off after a series: more the sooner it ended. */
function restAfter(legs: number, games: number): number {
  return Math.round((legs + (100 - legs) * (0.5 + 0.12 * (7 - games))) * 10) / 10;
}

export function legsWord(legs: number): 'fresh' | 'good' | 'tired' | 'very tired' | 'worn out' {
  return legs >= 95 ? 'fresh' : legs >= LEGS_OK ? 'good' : legs >= 68 ? 'tired' : legs >= 54 ? 'very tired' : 'worn out';
}

/** What legs short of fresh take off a night's logit. In a straight line, so the price of a call is the same whenever you pay it. */
const tiredness = (legs: number) => (100 - legs) * 0.005;

/** What these legs are worth in a game between equals, against fresh ones. */
const onLegs = (legs: number) => sigmoid(-tiredness(legs));

/** All-out nights it takes to add a point of wear at the end of the season, and the most they can add. */
export const HEAVY_NIGHTS = 12;
export const MAX_EXTRA_WEAR = 2;

/** Wear the playoffs add at the end of the season, from the all-out nights so far. */
export function extraWear(post: Pick<PostRun, 'heavy'>): number {
  return Math.min(MAX_EXTRA_WEAR, Math.floor(post.heavy / HEAVY_NIGHTS));
}

// ---------------------------------------------------------------------------
// Your calls and tonight's win chance
// ---------------------------------------------------------------------------

/** Games a call has to be left alone before it works again. */
export const ADJUST = 2;

/** Good calls add up with diminishing returns: two in one night are worth less than one a night. */
const together = (e: number) => (e <= 0.12 ? e : 0.12 + (e - 0.12) * 0.6);

/** What a good defence or offence call is worth: small edges count, and no single call wins a series. */
const soft = (raw: number) => (raw <= 0 ? raw : 0.15 * (1 - Math.exp(-raw / 0.082)));

/** Effect of a defence or offence call on tonight's logit before the opponent adjusts. */
function rawDefence(s: GameState, c: DefenceCall): number {
  const post = s.post!;
  const stars = oppStars(s);
  if (c === 'star') {
    const st = stars[0];
    if (!st) return 0;
    // He is at his best against wings and guards; a true centre is a bad match for him.
    const match = st.rim >= 9 && st.pos === 'C' ? 0.35 : st.pos === 'C' || st.rim >= 9 ? 0.6 : st.pos === 'PG' ? 0.85 : 1;
    return 0.36 * (st.value / 24) * match * guardGrade(ageAt(s.idx)) - 0.14;
  }
  if (c === 'paint') {
    // Stars who live at the rim against how well the whole team shoots.
    const inside = stars.length ? stars.reduce((a, x) => a + (Math.max(x.rim, x.creation) - x.shooting * 0.75) * x.value, 0) / stars.reduce((a, x) => a + x.value, 0) : 1.5;
    const weight = clamp(stars.reduce((a, x) => a + x.value, 0) / 30, 0.3, 1);
    return clamp(inside * weight * 0.04 - (teamShooting(stars, post.series.opp, s.idx) - 4.6) * 0.065, -0.24, 0.15);
  }
  return 0;
}

function rawOffence(s: GameState, c: OffenceCall): number {
  if (c === 'lebron') {
    const crowd = mates(s).filter((m) => describeStar(m.id).profile.ballNeed >= 8 && m.value >= 8).length;
    return 0.21 * prime(s) - 0.09 - 0.05 * crowd;
  }
  if (c === 'share') {
    const m = mates(s)[0];
    if (!m) return 0;
    return clamp(((m.value * (m.creation + m.shooting)) / 20 - 15.5) * 0.013, -0.12, 0.1);
  }
  return 0;
}

/** Firing from three: a wilder game. It drags the odds toward even, and good shooters keep more of it. */
function threesEffect(s: GameState, x: number): number {
  const shoot = teamShooting([...mates(s), { value: 20, shooting: lebronProfile(s.idx).shooting }], s.teamId, s.idx);
  return -Math.sign(x) * Math.min(Math.abs(x) * 0.27, 0.16) + clamp((shoot - 7) * 0.035, -0.1, 0.05);
}

/** Tonight's logit on these calls. */
function gameLogit(s: GameState, c: Calls): number {
  const post = s.post!;
  const sr = post.series;
  const edge0 = homeEdge(s.idx);
  const base = sr.logit + (homeGame(sr) ? edge0 : -edge0) - tiredness(post.legs);
  // A call they are ready for helps them, not you, until it has been left alone.
  const worth = (raw: number, id: DefenceCall | OffenceCall) => (raw > 0 && sr.seen[id] ? -0.35 * soft(raw) : soft(raw));
  const matters = 0.45 + 0.55 * prime(s);
  let edge = c.minutes === 'all' ? 0.18 * matters : c.minutes === 'save' ? -0.16 * matters : 0;
  edge += worth(rawDefence(s, c.defence), c.defence);
  edge += c.offence === 'threes' ? worth(threesEffect(s, base + edge), 'threes') : worth(rawOffence(s, c.offence), c.offence);
  return base + (edge > 0 ? together(edge) : edge);
}

/** Chance to win the coming game on these calls (the ones set, by default). */
export function winChance(s: GameState, calls: Calls = s.post!.calls): number {
  return sigmoid(gameLogit(s, legal(s, calls)));
}

/** Calls that cannot be made (nobody to share the ball with, no star of theirs to guard) fall back to neutral. */
export function legal(s: GameState, c: Calls): Calls {
  const offence = c.offence === 'share' && !s.costars.length ? NEUTRAL.offence : c.offence;
  const defence = c.defence === 'star' && !oppStars(s).length ? NEUTRAL.defence : c.defence;
  return offence === c.offence && defence === c.defence ? c : { ...c, offence, defence };
}

export interface CallOption {
  id: Calls[keyof Calls];
  label: string;
  /** The same in a word or two, for a narrow button */
  short: string;
  /** One plain line: what it does */
  why: string;
  /** Win chance tonight with this option and your other two calls, 0 to 1 */
  chance: number;
  /** Change against the neutral option, in percentage points as shown on screen */
  delta: number;
  /** His legs after tonight */
  legs: number;
  /** What those legs change in the next game against the neutral option's, in points of win chance between equals. 0 when it does not show, or when there cannot be a next game */
  next: number;
  /** Games until it works again: 0 when the opponent is not ready for it, or when it would not help you anyway */
  back: number;
}

export interface CallGroup {
  key: keyof Calls;
  label: string;
  options: CallOption[];
}

const pct = (p: number) => Math.round(p * 100);

/**
 * What a night on these calls changes in the next game, in points of win chance: a game
 * between equals on the legs they leave, against the legs `other` leaves. The last game of
 * the Finals has no next game; after any other Game 7 he gets his days off first.
 */
export function nextGameEffect(s: GameState, calls: Calls, other: Calls): number {
  const sr = s.post!.series;
  const seventh = sr.games.length >= 6;
  if (seventh && sr.round === 3) return 0;
  const then = (c: Calls) => onLegs(seventh ? restAfter(legsAfter(s, c), 7) : legsAfter(s, c));
  return Math.round((then(calls) - then(other)) * 100) || 0;
}

/** What tired legs take off tonight, in points of win chance as shown on screen. */
export function legsTonight(s: GameState): number {
  return pct(winChance(s)) - pct(winChance({ ...s, post: { ...s.post!, legs: 100 } }));
}

/** Games until a call works again (0: it works tonight). */
const gamesLeft = (sr: PostSeries, id: string) => Math.max(0, Math.ceil(sr.seen[id as DefenceCall] ?? 0));

/** "They have adjusted to this. It will work again in two games." */
function adjustedWords(sr: PostSeries, back: number): string {
  if (sr.games.length + 1 + back > 7) return 'They have adjusted to this. It will not work again this series.';
  return `They have adjusted to this. It will work again ${back === 1 ? 'next game' : `in ${COUNT[back] ?? back} games`}.`;
}
const COUNT = ['no', 'one', 'two', 'three'];

/** The three groups of calls with what each option would do to tonight's win chance, given the other two as they are set. */
export function callOptions(s: GameState, calls: Calls = s.post!.calls): CallGroup[] {
  const now = legal(s, calls);
  const sr = s.post!.series;
  const stars = oppStars(s);
  const star = stars[0];
  const mate = mates(s)[0];
  // Would the call help if they were not ready for it? Only then is "it will work again" worth saying.
  const helps = (id: DefenceCall | OffenceCall) =>
    (id === 'star' || id === 'paint' ? rawDefence(s, id) : id === 'threes' ? threesEffect(s, gameLogit(s, { ...now, offence: 'normal' })) : rawOffence(s, id as OffenceCall)) > 0;
  const group = <K extends keyof Calls>(key: K, label: string, neutral: Calls[K], list: [Calls[K], string, string, string][]): CallGroup => {
    const plain = { ...now, [key]: neutral };
    const base = pct(winChance(s, plain));
    return {
      key,
      label,
      options: list.map(([id, text, short, why]) => {
        const c = { ...now, [key]: id };
        const chance = winChance(s, c);
        const back = id !== neutral && helps(id as DefenceCall | OffenceCall) ? gamesLeft(sr, id) : 0;
        return { id, label: text, short, why: back ? adjustedWords(sr, back) : why, chance, delta: pct(chance) - base, legs: legsAfter(s, c), next: nextGameEffect(s, c, plain), back };
      }),
    };
  };
  const paint = rawDefence(s, 'paint');
  const shooter = [...stars].sort((a, b) => b.shooting - a.shooting)[0];
  const big = [...stars].filter((x) => Math.max(x.rim, x.creation) > x.shooting).sort((a, b) => Math.max(b.rim, b.creation) - b.shooting - (Math.max(a.rim, a.creation) - a.shooting))[0];
  const onStar = rawDefence(s, 'star');
  const shareWorth = rawOffence(s, 'share');
  const under = winChance(s, { ...now, offence: 'normal' }) < 0.5;
  const threes = threesEffect(s, 0);
  const nights = s.post!.heavy;
  const allOut =
    extraWear(s.post!) >= MAX_EXTRA_WEAR
      ? `About 45 minutes. These nights have taken ${MAX_EXTRA_WEAR} off his body, the most they can.`
      : `About 45 minutes. ${HEAVY_NIGHTS} such nights take 1 off his body${nights ? ` (${nights} so far)` : ''}.`;
  return [
    group('minutes', "LeBron's minutes", 'normal', [
      ['save', 'Save his legs', 'Save him', s.post!.legs >= 95 ? 'About 34 minutes. His legs are fresh, so it saves nothing.' : 'About 34 minutes. It brings his legs back.'],
      ['normal', 'Normal', 'Normal', 'About 39 minutes. He can do this every night.'],
      ['all', 'All he has', 'All he has', allOut],
    ]),
    group('defence', 'Defence', 'team', [
      ['team', 'Team defence', 'Team', 'Everyone guards their own man. Nothing to adjust to.'],
      ...(star
        ? ([
            [
              'star',
              `LeBron on ${star.short}`,
              star.short.length <= 11 ? `On ${star.short}` : 'On their star',
              onStar < 0.02 ? `${star.short} is a poor match for him${ageAt(s.idx) > 36 ? ' at this age' : ''}. Costs his legs.` : `He takes ${star.short} himself. Costs his legs.`,
            ],
          ] as [DefenceCall, string, string, string][])
        : []),
      ['paint', 'Pack the paint', 'Pack paint', paint > 0.02 && big ? `${big.short} scores inside. Close the lane.` : paint > 0.02 ? 'They cannot shoot. Close the lane.' : shooter && shooter.shooting >= 8 ? `Risky: it leaves ${shooter.short} open outside.` : 'Risky: it leaves their shooters open.'],
    ]),
    group('offence', 'Offence', 'normal', [
      ['normal', 'Normal', 'Normal', 'The ball moves. Nothing to adjust to.'],
      ['lebron', 'All LeBron', 'All LeBron', 'Every play runs through him. Costs his legs.'],
      ...(mate ? ([['share', `Share with ${mate.short}`, 'Share', shareWorth > 0 ? `${mate.short} can carry a night. Saves his legs a little.` : `${mate.short} is not that player now, but it rests his legs.`]] as [OffenceCall, string, string, string][]) : []),
      ['threes', 'Fire from three', 'Threes', under ? `A wilder game helps the underdog, ${threes >= 0 ? 'and you have the shooters' : 'but you lack shooters'}.` : threes >= 0 ? 'You have the shooters, but a wild game helps the underdog.' : 'A wilder game helps the underdog. That is them tonight.'],
    ]),
  ];
}

/** Change the calls for the coming game. */
export function setCalls(prev: GameState, calls: Calls): GameState {
  if (prev.phase !== 'playoffs' || !prev.post) return prev;
  const s = structuredClone(prev);
  s.post!.calls = legal(s, { ...calls });
  return s;
}

// ---------------------------------------------------------------------------
// The last shot
// ---------------------------------------------------------------------------

/** Share of late games between even teams that come down to the last possession. */
const WIRE = 0.27;

/** Can this game come down to a decision? Games 5 to 7 of a series, and every Finals game. */
const lateGame = (sr: PostSeries) => sr.round === 3 || sr.games.length >= 4;

/** Chance that a late game comes down to it: less often when one side is much better. */
const wireShare = (sr: PostSeries, p: number) => (lateGame(sr) ? WIRE * Math.min(1, p / 0.3, (1 - p) / 0.3) : 0);

const pick = <T,>(r: Rng, list: T[]) => list[Math.floor(r() * list.length)];

/** The decision, with what each option is worth from the profiles, his legs and what the floor looks like. */
function buildShot(s: GameState, kind: PostShot['kind'], r: Rng): Pick<PostShot, 'kind' | 'secs' | 'look' | 'options'> {
  const post = s.post!;
  const stars = oppStars(s);
  const secs = 5 + Math.floor(r() * 10);
  const tired = clamp((LEGS_OK - post.legs) / LEGS_OK, 0, 1);
  const opt = (id: string, label: string, why: string, chance: number): ShotOption => ({ id, label, why, chance: Math.round(clamp(chance, 0.2, 0.78) * 100) / 100 });
  const nudge = 0.045;
  if (kind === 'down') {
    const wall = stars.find((x) => x.rim >= 9 && x.value >= 9);
    const best = mates(s).filter((m) => m.value >= 6).sort((a, b) => b.shooting - a.shooting)[0];
    const kick = best && best.shooting >= 6 ? best : null;
    const looks: [string, number, number, number][] = [
      [wall ? `${wall.short} is waiting at the rim.` : 'They have two men in the lane.', -1, 0.5, 0.5],
      [`They have left ${kick ? kick.short : 'a shooter'} half a step.`, 0, 1.3, -0.3],
      ['His man is giving him room to shoot.', -0.4, 0, 1.2],
      ['The lane is open for a moment.', 1.2, -0.3, 0],
      ['They are up on everyone. No easy look anywhere.', 0, 0, 0],
    ];
    const [look, a, b, c] = pick(r, looks);
    const drive = 0.37 + 0.12 * prime(s) - tired * 0.12 - (wall ? 0.03 : 0) + a * nudge;
    const three = 0.24 + (kick ? kick.shooting : 6.2) * 0.0165 + b * nudge;
    const pull = 0.315 + lebronProfile(s.idx).shooting * 0.012 - tired * 0.06 + c * nudge;
    return {
      kind,
      secs,
      look,
      options: [
        opt('drive', 'LeBron drives', wall ? 'Strongest option on fresh legs. A big man is in the way.' : tired > 0.15 ? 'His best move, but it takes legs he has used.' : 'His best move, all the way to the rim.', drive),
        opt('kick', kick ? `Kick to ${kick.short} for three` : 'Kick to a shooter for three', kick && kick.shooting >= 9 ? 'One of the best shooters alive.' : kick ? 'A good shooter, and a long shot.' : 'A role player with an open look.', three),
        opt('pull', 'LeBron pulls up', 'A jumper over his man from fifteen feet.', pull),
      ],
    };
  }
  const shoot = teamShooting(stars, post.series.opp, s.idx);
  const guard = guardGrade(ageAt(s.idx));
  const star = stars[0];
  const looks: [string, number, number, number][] = [
    [star ? `The ball is going to ${star.short}.` : 'Their point guard has the ball.', 0, 0.6, 0.8],
    ['They have five shooters on the floor.', 0.6, 0.4, -1.2],
    ['They are clearing out one side.', 0, 1.1, 0.3],
    ['A poor free-throw shooter has the ball.', 1.6, 0, 0],
    ['They have no timeout left.', -0.3, 0.3, 1.2],
  ];
  const [look, a, b, c] = pick(r, looks);
  const foul = 0.53 + a * nudge;
  const swit = 0.51 + guard * 0.09 - tired * 0.07 - (star ? (star.value / 24) * 0.04 : 0) + b * nudge;
  const trap = 0.6 - (shoot - 5) * 0.022 - tired * 0.03 + c * nudge;
  return {
    kind,
    secs,
    look,
    options: [
      opt('foul', 'Foul now', 'Two free throws for them, then the last shot is yours.', foul),
      opt('switch', 'Switch everything', guard > 0.75 ? 'LeBron ends up on the ball. He likes that.' : 'LeBron ends up on the ball, at his age.', swit),
      opt('trap', 'Trap the ball', shoot > 6.4 ? 'Forces a pass, and they can shoot.' : 'Forces a pass to someone who would rather not shoot.', trap),
    ],
  };
}

const bestChance = (o: ShotOption[]) => Math.max(...o.map((x) => x.chance));

/** The option with the best shown chance. */
export function bestShot(shot: PostShot): string {
  return shot.options.reduce((a, x) => (x.chance > a.chance ? x : a)).id;
}

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

/** Points a team scores in a playoff game, season by season: slow in 2004, fast now. */
const PACE = [88, 95, 97, 95, 94, 96, 97, 94, 92, 93, 98, 99, 99, 105, 104, 107, 110, 109, 107, 110, 106, 109, 111, 111];

/** Score after three quarters of the way there, a quarter at a time: the final score reached with some swings. */
function quarters(r: Rng, us: number, them: number): [number, number][] {
  const total = us + them;
  const margin = us - them;
  return [1, 2, 3].map((q) => {
    const share = q / 4;
    const t = Math.round(total * share + bell(r, 4));
    const m = Math.round(margin * share + bell(r, 13 * Math.sqrt(share * (1 - share))));
    const a = Math.round((t + m) / 2);
    return [a, t - a] as [number, number];
  }).map((x, i, all) => (i && (x[0] <= all[i - 1][0] + 8 || x[1] <= all[i - 1][1] + 8) ? [Math.max(x[0], all[i - 1][0] + 12), Math.max(x[1], all[i - 1][1] + 12)] : x) as [number, number]);
}

/** Over 45 minutes he paces himself: what a minute gives in points, rebounds and assists, against a normal night. */
const PACED = 0.94;
/** His points when every play runs through him (more shots, and harder ones) and when he shares the ball. */
const USE = { normal: 1, lebron: 1.08, share: 0.87, threes: 1 } as const;

interface Night {
  us: number;
  them: number;
  q: [number, number][];
  wire?: PostGameFull['wire'];
}

/** Closes the book on one game: the line, the story, the legs, the adjustments, the series. */
function finishGame(s: GameState, calls: Calls, p: number, won: boolean, night: Night): void {
  const post = s.post!;
  const sr = post.series;
  const n = sr.games.length + 1;
  const home = homeGame(sr);
  const r = stream(s, 'line', sr.round, n);
  const { us, them, q } = night;
  const margin = Math.abs(us - them);
  const tired = clamp((LEGS_OK - post.legs) / LEGS_OK, 0, 1);
  const rest = margin >= 22 ? 5 : margin >= 16 ? 2 : 0;
  const min = Math.round(clamp({ save: 34, normal: 39, all: 45 }[calls.minutes] + (r() * 3 - 1.5) - rest, 26, 48));
  const rate = post.end.ppg / Math.max(30, post.end.actualMinutes);
  const work = calls.minutes === 'all' ? min * PACED : min;
  const pts = Math.max(5, Math.round(rate * work * USE[calls.offence] * (1 - tired * 0.2) + (won ? 1 : -1) + bell(r, 6)));
  const lp = lebronProfile(s.idx);
  const reb = Math.max(1, Math.round(((lp.rebounding - (s.idx < 3 ? 2 : 0.3)) * work) / 39 + (calls.defence === 'paint' ? 1 : 0) + bell(r, 2.4)));
  const ast = Math.max(0, Math.round(((s.idx < 3 ? 6 : 7.6) * work) / 39 + (calls.offence === 'share' ? 1.5 : calls.offence === 'lebron' ? 0.5 : 0) + bell(r, 2.4)));
  const mate = mates(s)[0];
  const star = oppStars(s)[0];
  const matePts = mate && mate.value >= 6 ? Math.max(3, Math.round(7 + mate.value * 0.72 + (calls.offence === 'share' ? 6 : 0) + (won ? 2 : -2) + bell(r, 6))) : 0;
  const starPts = star ? Math.max(4, Math.round(9 + star.value * 0.75 - (calls.defence === 'star' ? Math.max(0, rawDefence(s, 'star')) * 45 : 0) + (won ? -2 : 2) + bell(r, 6))) : 0;

  const w0 = wins(sr);
  const l0 = losses(sr);
  const down31 = sr.games.length >= 4 && sr.games.slice(0, 4).filter((g) => !g.won).length === 3;
  const ctx: StoryCtx = {
    me: teamLabel(s.teamId, s.idx),
    opp: teamLabel(sr.opp, s.idx),
    round: sr.round,
    n,
    home,
    bubble: s.idx === BUBBLE,
    won,
    us,
    them,
    q,
    w: w0 + (won ? 1 : 0),
    l: l0 + (won ? 0 : 1),
    down31,
    min,
    pts,
    reb,
    ast,
    mate: matePts ? mate.short : '',
    matePts,
    star: star?.short ?? '',
    starPts,
    calls,
    p,
    legs: post.legs,
    ready: { defence: gamesLeft(sr, calls.defence) > 0, offence: gamesLeft(sr, calls.offence) > 0 },
    wire: night.wire,
    kick: mates(s).filter((m) => m.value >= 6).sort((a, b) => b.shooting - a.shooting).find((m) => m.shooting >= 6)?.short ?? '',
  };
  const tale = tellGame(ctx, stream(s, 'story', sr.round, n), post.told);
  post.told.push(tale.id);

  post.last = { n, home, won, us, them, q, pts, min, reb, ast, story: tale.text, ...(night.wire ? { wire: night.wire } : {}) };
  sr.games.push({ home, won, us, them, pts });
  post.tot = { g: post.tot.g + 1, pts: post.tot.pts + pts, reb: post.tot.reb + reb, ast: post.tot.ast + ast };
  post.legs = legsAfter(s, calls);
  if (calls.minutes === 'all') post.heavy += 1;
  // They watch the film: whatever you called tonight they are ready for until you have left it alone.
  for (const id of ['star', 'paint', 'lebron', 'share', 'threes'] as const) {
    const used = calls.defence === id || calls.offence === id;
    const left = used ? ADJUST : gamesLeft(sr, id) - 1;
    if (left > 0) sr.seen[id] = left;
    else delete sr.seen[id];
  }
  post.shot = null;
  post.stage = 'result';
  if (wins(sr) === 4 || losses(sr) === 4) closeSeries(s);
}

/** His series is over: fill in the bracket, rest his legs, and settle the league if he is out. */
function closeSeries(s: GameState): void {
  const post = s.post!;
  const sr = post.series;
  const w = wins(sr);
  const l = losses(sr);
  post.done.push({ opp: sr.opp, w, l, round: sr.round });
  const tie = post.rounds[sr.round].find((t) => t.a === s.teamId || t.b === s.teamId)!;
  tie.aw = tie.a === s.teamId ? w : l;
  tie.bw = tie.a === s.teamId ? l : w;
  if (w === 4 && sr.round < 3) return;
  for (let round = sr.round + 1; round <= 3; round++) openRound(s, round);
  post.champion = winnerOf(post.rounds[3][0]);
}

/** Is his run over (out, or champions)? */
export const runOver = (post: PostRun) => post.champion !== '';

/** One game on the calls that are set (mutates the draft state). Stops before the result when it comes down to the last shot. */
function game(s: GameState): void {
  const post = s.post!;
  const sr = post.series;
  const n = sr.games.length + 1;
  const calls = post.calls;
  const p = winChance(s, calls);
  const r = stream(s, 'game', sr.round, n);
  const [close, side, roll, size, swing] = [r(), r(), r(), r(), r()];

  // A game that comes down to it is worth what your best option is worth; the rest of the games are weighted so the night as a whole is still `p`.
  const share = wireShare(sr, p);
  let rest = p;
  if (share > 0) {
    const up = clamp(p, 0.2, 0.8);
    const shots = { up: buildShot(s, 'up', stream(s, 'shot', sr.round, n)), down: buildShot(s, 'down', stream(s, 'shot', sr.round, n)) };
    const worth = up * bestChance(shots.up.options) + (1 - up) * bestChance(shots.down.options);
    rest = clamp((p - share * worth) / (1 - share), 0.01, 0.99);
    if (close < share) {
      const kind = side < up ? 'up' : 'down';
      const low = PACE[s.idx] - 3 + Math.round(bell(r, 5));
      const [us, them] = kind === 'up' ? [low + 1, low] : [low, low + 1];
      post.shot = { ...shots[kind], us, them, q: quarters(r, us, them) };
      post.stage = 'shot';
      return;
    }
  }
  const won = roll < rest;
  // Late games that did not come down to it are still close; most nights are not.
  const margin = Math.min(38, 3 + Math.floor(-Math.log(1 - size * 0.985) * (calls.offence === 'threes' ? 10.5 : 8.5)));
  const mid = PACE[s.idx] + (calls.offence === 'threes' ? 4 : 0) + (swing - 0.5) * 22;
  const hi = Math.round(mid + margin / 2);
  const [us, them] = won ? [hi, hi - margin] : [hi - margin, hi];
  finishGame(s, calls, p, won, { us, them, q: quarters(r, us, them) });
}

/** The last possession, on the option you chose (mutates the draft state). */
function shoot(s: GameState, id: string): void {
  const post = s.post!;
  const shot = post.shot!;
  const sr = post.series;
  const o = shot.options.find((x) => x.id === id)!;
  const r = stream(s, 'ball', sr.round, sr.games.length + 1);
  const worked = r() < o.chance;
  let { us, them } = shot;
  if (shot.kind === 'down') {
    if (worked) us += id === 'kick' ? 3 : 2;
    else if (r() < 0.4) them += 2;
  } else if (worked) {
    if (id !== 'foul' && r() < 0.5) us += 2;
  } else them += id === 'trap' ? 3 : 2;
  finishGame(s, post.calls, winChance(s), worked, { us, them, q: shot.q, wire: { kind: shot.kind, choice: id, worked } });
}

/** From a result or the card between rounds to the next thing (mutates the draft state). Returns false when there is nothing to prepare. */
function proceed(s: GameState): boolean {
  const post = s.post!;
  if (post.stage === 'result') {
    if (runOver(post)) post.stage = 'over';
    else if (wins(post.series) === 4) post.stage = 'between';
    else {
      // Every night starts from normal calls: what you did last time they are ready for, and an all-out night is never repeated by accident.
      post.stage = 'game';
      post.calls = { ...NEUTRAL };
    }
    return true;
  }
  if (post.stage === 'between') {
    post.legs = restAfter(post.legs, post.series.games.length);
    openRound(s, post.series.round + 1);
    post.stage = 'game';
    post.last = null;
    return true;
  }
  return false;
}

/** Straight to the next game to prepare, through any card on the way. False when the run is over or a last shot is waiting. */
function toNextGame(s: GameState): boolean {
  while (s.post!.stage !== 'game') if (!proceed(s)) return false;
  return true;
}

const live = (s: GameState) => s.phase === 'playoffs' && !!s.post;

/** Move on from a result (or the card between rounds). */
export function nextGame(prev: GameState): GameState {
  if (!live(prev)) return prev;
  const s = structuredClone(prev);
  return proceed(s) ? s : prev;
}

/** Play the coming game on these calls (the ones set, by default). */
export function playGame(prev: GameState, calls?: Calls): GameState {
  if (!live(prev)) return prev;
  const s = structuredClone(prev);
  if (!toNextGame(s)) return prev;
  s.post!.calls = legal(s, { ...(calls ?? s.post!.calls) });
  s.post!.batch = 1;
  game(s);
  return s;
}

/** Decide the last possession. */
export function lastShot(prev: GameState, optionId: string): GameState {
  if (!live(prev) || prev.post!.stage !== 'shot' || !prev.post!.shot!.options.some((o) => o.id === optionId)) return prev;
  const s = structuredClone(prev);
  shoot(s, optionId);
  return s;
}

/** The rest of the series on the calls as they are set, each one whenever it works. Stops at a last-shot decision. */
export function playSeries(prev: GameState): GameState {
  if (!live(prev)) return prev;
  const s = structuredClone(prev);
  if (!toNextGame(s)) return prev;
  const post = s.post!;
  const from = post.series.games.length;
  const plan = legal(s, post.calls);
  do {
    post.stage = 'game';
    // Your calls for the series: on nights they are ready for one, the neutral call takes its place.
    post.calls = { minutes: plan.minutes, defence: gamesLeft(post.series, plan.defence) ? NEUTRAL.defence : plan.defence, offence: gamesLeft(post.series, plan.offence) ? NEUTRAL.offence : plan.offence };
    game(s);
  } while (post.stage === ('result' as PostRun['stage']) && wins(post.series) < 4 && losses(post.series) < 4);
  post.batch = post.series.games.length - from;
  return s;
}

/** Whatever is left of the run, on neutral calls and the best option at the last shot (mutates the draft state). */
export function finishRun(s: GameState): void {
  const post = s.post!;
  for (let guard = 0; guard < 40; guard++) {
    if (post.stage === 'shot') shoot(s, bestShot(post.shot!));
    if (runOver(post)) break;
    toNextGame(s);
    post.calls = { ...NEUTRAL };
    game(s);
  }
  post.stage = 'over';
}

/** The finished run in the season simulator's terms, with the same lines in the log. */
export function postResult(s: GameState, post: PostRun): PostResult {
  const won = post.done.filter((d) => d.w === 4);
  return {
    level: Math.min(5, won.length === 4 ? 5 : won.length + 1) as PlayoffLevel,
    champion: post.champion,
    log: post.done.map((d) => `${cap(ROUND_NAMES[d.round])}: ${d.w === 4 ? 'beat' : 'lost to'} ${teamLabel(d.opp, s.idx)} in ${d.w + d.l}.`),
    beat: won.map((d) => d.opp),
    series: post.done.map((d) => ({ ...d })),
  };
}

// ---------------------------------------------------------------------------
// Reading the bracket
// ---------------------------------------------------------------------------

/** Who comes next once his series is won: the winner of the series beside his in the bracket. */
export function nextOpponent(s: GameState): string | null {
  const post = s.post!;
  const sr = post.series;
  if (sr.round === 3 || wins(sr) < 4) return null;
  const ties = post.rounds[sr.round];
  const beside = ties[ties.findIndex((t) => t.a === s.teamId || t.b === s.teamId) ^ 1];
  return beside ? winnerOf(beside) : null;
}

/** Where his series stands, in words. */
export function seriesWords(sr: PostSeries): string {
  const [w, l] = [wins(sr), losses(sr)];
  if (w === 4) return `You win the series ${w}-${l}.`;
  if (l === 4) return `You lose the series ${w}-${l}.`;
  if (w === 3 && l === 3) return sr.round === 3 ? 'Level at 3-3. One game for the title.' : 'Level at 3-3. One game decides it.';
  if (l === 3) return `You trail ${w}-${l}. Lose and the season is over.`;
  if (w === 3) return sr.round === 3 ? `You lead ${w}-${l}. One more win and you are champions.` : `You lead ${w}-${l}. One more win ends it.`;
  if (w + l === 0) return 'First to four wins.';
  return w === l ? `Level at ${w}-${l}.` : w > l ? `You lead ${w}-${l}.` : `You trail ${w}-${l}.`;
}

export interface TieView {
  a: string;
  b: string;
  aw: number;
  bw: number;
  you: boolean;
  over: boolean;
}

/**
 * The bracket as it stands tonight, round by round: finished rounds in full, and in
 * the current one the other series as far along as yours.
 */
export function bracketView(s: GameState): { round: number; ties: TieView[] }[] {
  const post = s.post!;
  const sr = post.series;
  const played = sr.games.length;
  const closed = runOver(post) || post.stage === 'between' || wins(sr) === 4;
  return post.rounds.map((ties, round) => ({
    round,
    ties: ties.map((t) => {
      if (t.a === s.teamId || t.b === s.teamId) {
        const [w, l] = round === sr.round ? [wins(sr), losses(sr)] : t.a === s.teamId ? [t.aw, t.bw] : [t.bw, t.aw];
        return { a: t.a, b: t.b, aw: t.a === s.teamId ? w : l, bw: t.a === s.teamId ? l : w, you: true, over: w === 4 || l === 4 };
      }
      const total = t.aw + t.bw;
      if (round < sr.round || closed || played >= total) return { ...t, you: false, over: true };
      // The loser's wins fall on nights fixed by the matchup; the winner always takes the last one.
      const nights = Array.from({ length: total - 1 }, (_, k) => ({ k, v: hash('night', s.career, s.idx, t.a, t.b, k, 'tie') })).sort((x, y) => x.v - y.v);
      const lost = new Set(nights.slice(0, Math.min(t.aw, t.bw)).map((x) => x.k));
      const aWins = t.aw === 4;
      let aw = 0;
      for (let k = 0; k < played; k++) if (lost.has(k) !== aWins) aw++;
      return { a: t.a, b: t.b, aw, bw: played - aw, you: false, over: false };
    }),
  }));
}
