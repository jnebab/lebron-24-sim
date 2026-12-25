/**
 * Reading a save. Pure: a string in, a tagged result out. Nothing here touches storage, so nothing here
 * can lose a career; the caller decides what to do with a save it could not read (never: delete it).
 */
import { SYSTEMS } from './coach';
import { SEASONS, TEAMS, teamName } from './data';
import { SAVE_VERSION, expectedWins82, repairSave, yourTotals } from './engine';
import { EVENTS } from './events';
import { GONE } from './league';
import { STAR_BY_ID } from './stars';
import { bodyLeft } from './status';
import type { GameState } from './types';

export type ReadResult =
  /** `repaired`: what was dropped to make it readable (empty for a clean save) */
  | { kind: 'ok'; state: GameState; repaired: string[] }
  /** Written by a newer version of the game than this page */
  | { kind: 'newer'; version: number }
  /** From a version that cannot be continued */
  | { kind: 'old'; version: number }
  | { kind: 'damaged'; reason: string };

type Obj = Record<string, unknown>;
/** Turns a save of the keyed version into one of the next version. */
export type Migration = (s: Obj) => Obj;

/** The oldest version a career can be continued from. */
export const OLDEST_SAVE = 6;

/**
 * One step per version, keyed by the version it starts from. Raising SAVE_VERSION to 7 needs
 * MIGRATIONS[6] here (save.test.ts fails without it).
 */
export const MIGRATIONS: Partial<Record<number, Migration>> = {};

const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const own = (o: object, k: unknown): boolean => isStr(k) && Object.prototype.hasOwnProperty.call(o, k);
const isTeam = (x: unknown) => own(TEAMS, x);
const isStar = (x: unknown) => own(STAR_BY_ID, x);
const isEvent = (x: unknown) => own(EVENTS, x);
const isSeason = (x: unknown) => isNum(x) && Number.isInteger(x) && x >= 0 && x < SEASONS;
const all = (x: unknown, f: (v: unknown) => boolean): boolean => Array.isArray(x) && x.every(f);

class Damage extends Error {}
function need(ok: boolean, what: string): void {
  if (!ok) throw new Damage(what);
}

const isBox = (g: unknown) => isObj(g) && isNum(g.us) && isNum(g.them) && isNum(g.pts) && typeof g.won === 'boolean' && typeof g.home === 'boolean';
const isTie = (t: unknown) => isObj(t) && isTeam(t.a) && isTeam(t.b) && isNum(t.aw) && isNum(t.bw);
const isQuarters = (q: unknown) => all(q, (x) => all(x, isNum) && (x as unknown[]).length === 2) && (q as unknown[]).length === 3;

/** The playoffs in progress (playoffs.ts): everything the bracket, the next game and the season's end read. */
function checkPost(p: unknown, teamId: string): void {
  const bad = 'the playoffs in progress are damaged';
  need(isObj(p) && isObj(p.end) && isObj(p.field) && isObj(p.seeds) && isObj(p.series) && isObj(p.calls) && isObj(p.tot), bad);
  const post = p as Obj & Record<'end' | 'field' | 'seeds' | 'series' | 'calls' | 'tot', Obj>;
  const { end, field, seeds, series, calls, tot } = post;
  need(['wins', 'games', 'ppg', 'points', 'wins82', 'actualMinutes', 'load', 'wearMult'].every((k) => isNum(end[k])) && isObj(end.sixty) && isObj(end.before) && all(end.injuries, isStr), bad);
  need(['trust', 'cast', 'assets', 'patience', 'wear'].every((k) => isNum((end.before as Obj)[k])), bad);
  const seeded = (x: unknown) => all(x, (t) => isTeam(t) && isNum(field[t as string])) && (x as unknown[]).length === 8;
  need(seeded(seeds.E) && seeded(seeds.W) && isNum(field[teamId]), bad);
  need(isNum(series.round) && series.round >= 0 && series.round <= 3 && isTeam(series.opp) && isNum(field[series.opp as string]) && isNum(series.logit) && typeof series.home === 'boolean' && isObj(series.seen) && Object.values(series.seen).every(isNum) && all(series.games, isBox), bad);
  need(all(post.rounds, (r) => all(r, isTie)) && (post.rounds as unknown[]).length > (series.round as number), bad);
  need(isStr(calls.minutes) && ['save', 'normal', 'all'].includes(calls.minutes) && isStr(calls.defence) && ['team', 'star', 'paint'].includes(calls.defence) && isStr(calls.offence) && ['normal', 'lebron', 'share', 'threes'].includes(calls.offence), bad);
  need(isNum(post.legs) && isNum(post.heavy) && isNum(post.batch) && isStr(post.champion) && (post.champion === '' || isTeam(post.champion)), bad);
  need(all(post.done, (d) => isObj(d) && isTeam(d.opp) && isNum(d.w) && isNum(d.l) && isNum(d.round)) && all(post.told, isStr) && ['g', 'pts', 'reb', 'ast'].every((k) => isNum(tot[k])), bad);
  const { stage, last, shot } = post;
  need(isStr(stage) && ['game', 'shot', 'result', 'between', 'over'].includes(stage), bad);
  need(last === null || (isBox(last) && isStr((last as Obj).story) && isQuarters((last as Obj).q)), bad);
  if (stage === 'result') need(isObj(last), bad);
  if (stage === 'over') need(post.champion !== '', bad);
  if (stage === 'shot') need(isObj(shot) && isNum(shot.us) && isNum(shot.them) && isNum(shot.secs) && isStr(shot.look) && isQuarters(shot.q) && all(shot.options, (o) => isObj(o) && isStr(o.id) && isStr(o.label) && isStr(o.why) && isNum(o.chance)) && (shot.options as unknown[]).length > 0, bad);
}

/** Everything the screens and the engine index by. Anything else (including fields we do not know) passes through. */
function check(s: Obj): void {
  need(isStr(s.phase) && s.phase !== '', 'no phase');
  need(isNum(s.seed) && isNum(s.career), 'no seed');
  need(isSeason(s.idx), 'the season is out of range');
  need(isTeam(s.teamId) && isTeam(s.originTeamId), 'unknown team');
  for (const k of ['trust', 'cast', 'depth', 'assets', 'patience', 'wear']) need(isNum(s[k]), `the ${k} meter is missing`);
  need(isObj(s.mods) && isNum(s.mods.ppg) && isNum(s.mods.wins) && isNum(s.mods.rest), 'modifiers are missing');
  need(all(s.costars, (c) => isObj(c) && isStar(c.id)), 'unknown co-star');
  need(all(s.inbox, (i) => isObj(i) && isEvent(i.id) && (i.resolved === undefined || (isObj(i.resolved) && Array.isArray(i.resolved.deltas)))), 'unknown message');
  need(all(s.used, isStr) && all(s.flags, isStr), 'lists are damaged');
  need(all(s.forks, (f) => isObj(f) && isSeason(f.idx) && isStr(f.text)), 'the timeline is damaged');
  need(all(s.stints, (x) => isObj(x) && isTeam(x.teamId) && isSeason(x.fromIdx)), 'unknown team in the career');
  need(
    all(s.history, (h) => isObj(h) && isSeason(h.idx) && isTeam(h.teamId) && isTeam(h.champion) && isNum(h.wins) && isNum(h.games) && isNum(h.points) && isNum(h.playoff) && Array.isArray(h.playoffLog) && isObj(h.awards) && isObj(h.awards.allStar)),
    'a past season is damaged',
  );
  need(isObj(s.starTeams) && Object.values(s.starTeams).every((t) => t === GONE || isTeam(t)), 'unknown team for a star');
  need(isObj(s.contracts) && isObj(s.trades) && isObj(s.picksOwed), 'contracts are damaged');
  need(Object.values(s.picksOwed as Obj).every(isTeam), 'unknown team holds a pick');
  need(all(s.prospects, (p) => isObj(p) && isStr(p.id) && (p.star === undefined || isStar(p.star)) && isObj(p.profile) && isObj(p.deal)), 'unknown drafted player');
  need(s.want === undefined || isStar(s.want), 'unknown star');
  if (s.coach !== undefined) need(isObj(s.coach) && isTeam(s.coach.teamId) && own(SYSTEMS, s.coach.system) && isObj(s.coach.ratings), 'the head coach is damaged');
  if (s.draft) need(isObj(s.draft) && isObj(s.draft.held) && Object.values(s.draft.held).every(isTeam), 'the draft room is damaged');
  if (s.fa) need(isObj(s.fa) && all(s.fa.bids, isObj) && all(s.fa.pending, isStr) && all(s.fa.signed, isStr), 'the free-agency board is damaged');
  if (s.phase === 'playoffs') checkPost(s.post, s.teamId as string);
  if (s.talks) {
    need(isObj(s.talks) && isObj(s.talks.teams) && Object.keys(s.talks.teams).every(isTeam) && all(s.talks.offers, (o) => isObj(o) && isTeam(o.teamId) && all(o.get, isStr) && all(o.give, isStr)), 'trade talks are damaged');
  }
}

/** Drops what can be dropped without guessing: a broken role player, a broken news line. */
function tidy(s: Obj): string[] {
  const repaired: string[] = [];
  const keep = (key: string, f: (v: unknown) => boolean, what: string) => {
    const list = s[key];
    if (!Array.isArray(list)) return;
    const kept = list.filter(f);
    if (kept.length === list.length) return;
    s[key] = kept;
    repaired.push(what);
  };
  keep('news', isStr, 'a news line');
  keep('benchLog', (l) => isObj(l) && isStr(l.text), 'a bench note');
  keep(
    'bench',
    (p) => isObj(p) && isStr(p.id) && isStr(p.archetype) && isStr(p.pos) && isNum(p.born) && isNum(p.value) && isObj(p.grades) && (p.tier === 'mid' || p.tier === 'min' || p.tier === 'rookie') && (p.from === undefined || isTeam(p.from)),
    'a role player',
  );
  return repaired;
}

/** The derived numbers the screens ask for first. A save they cannot be worked out from is not one we can open. */
function tryOut(state: GameState): void {
  const s = structuredClone(state);
  for (const item of s.inbox) {
    if (item.resolved) continue;
    const e = EVENTS[item.id];
    e.subject(s);
    e.body(s);
    e.choices(s);
  }
  expectedWins82(s);
  yourTotals(s);
}

/**
 * Lines written before the screens changed their words (moves, offers on the desk, the season's
 * reports) keep the words of their day: say it the way the screens do now. Picks and cap room
 * are chips, and his body counts down from 100 instead of his wear counting up.
 */
const inTodaysWords = (raw: string): string =>
  raw
    .replace(/\b1 picks (?:&|and) cap\b/g, '1 chip')
    .replace(/\bpicks (?:&|and) cap\b/g, 'chips')
    .replace(/\bhe finishes the regular season at about (-?[\d.]+) wear \(from ([\d.]+)\)/g, (_, to: string, from: string) => `his body finishes the regular season at about ${bodyLeft(Number(to))} (from ${bodyLeft(Number(from))})`)
    .replace(/\ba night at ([\d.]+) wear\./g, (_, n: string) => `a night with his body at ${bodyLeft(Number(n))}.`)
    .replace(/\bsaves wear for the playoffs\b/g, 'saves his body for the playoffs');

export function readSave(raw: string): ReadResult {
  let data: unknown;
  try {
    data = JSON.parse(inTodaysWords(raw));
  } catch {
    return { kind: 'damaged', reason: 'the text is cut off or scrambled' };
  }
  if (!isObj(data) || !isNum(data.version)) return { kind: 'damaged', reason: 'this is not a 24 Seasons save' };
  const version = data.version;
  if (version > SAVE_VERSION) return { kind: 'newer', version };
  if (version < OLDEST_SAVE) return { kind: 'old', version };
  try {
    let s: Obj = data;
    for (let v = version; v < SAVE_VERSION; v++) {
      const step = MIGRATIONS[v];
      if (!step) return { kind: 'old', version };
      s = { ...step(s), version: v + 1 };
    }
    const repaired = tidy(s);
    check(s);
    const state = repairSave(s as unknown as GameState);
    tryOut(state);
    return { kind: 'ok', state, repaired };
  } catch (e) {
    return { kind: 'damaged', reason: e instanceof Damage ? e.message : 'part of it is missing' };
  }
}

/** "Miami Heat, year 10 of 24, 2 titles" */
export function describeSave(s: GameState): string {
  const titles = s.history.filter((h) => h.playoff === 5).length;
  return `${teamName(s.teamId)}, year ${s.idx + 1} of ${SEASONS}, ${titles} ${titles === 1 ? 'title' : 'titles'}`;
}
