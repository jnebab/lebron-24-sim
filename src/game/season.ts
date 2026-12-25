/**
 * The season in three checkpoints.
 *
 * A season is simulated in two stretches. When it tips off, its dice are drawn from
 * the save's rng (the same four the season simulator always drew: two for his
 * injury, one for the season's luck, one for his scoring) and the first stretch,
 * through the trade deadline (about 50 games), is played under the roster, coach,
 * rotation and minutes plan of that moment: the 20-game and deadline reports come
 * from it. At the end the rest of the season is played with the same dice under
 * whatever changed at the deadline. Nothing changed: the season's totals are exactly
 * what the old one-shot simulator produced. Changed: the first stretch keeps its
 * record and the rest follows the new team.
 *
 * Within a stretch, the record at game g follows the season's win rate plus a
 * bounded, seeded "form" wiggle that is zero at the start and the end, so the
 * checkpoints always add up to the final record.
 */
import { SYSTEMS, coachEffects } from './coach';
import { TEAMS, seasonLength } from './data';
import { availabilityPlan, overall, teamRating } from './engine';
import { conferenceRivals, rosterFits } from './league';
import { describeStar, hash, seasonInjury } from './players';
import { AWARD_ERA, AWARD_GAMES, REST_GAMES, closingEffect, floorCast, floorEffects, floorMod, minutesPlan, moodOf, planTerms, profileScores, roleOf } from './rotation';
import { teamNeeds } from './scouting';
import { PPG_CURVE } from './data';
import { STAR_BY_ID, starValue } from './stars';
import { bodyLeft } from './status';
import { market } from './trades';
import type { Checkpoint, GameState, SeasonRun } from './types';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Checkpoint game numbers on an 82-game schedule. */
export const MARKS = [20, 50, 60] as const;

export function marksFor(idx: number): [number, number, number] {
  const len = seasonLength(idx);
  return MARKS.map((m) => Math.round((m * len) / 82)) as [number, number, number];
}

// ---------------------------------------------------------------------------
// One season under one state: the old simulator's formulas, with its dice given
// ---------------------------------------------------------------------------

export interface Line {
  len: number;
  games: number;
  /** Raw missed games by cause (season-length scaled, before the 20-game floor) */
  injured: number;
  planned: { b2b: number; post: number; last: number };
  rest: number;
  rating: number;
  wins82: number;
  ppg: number;
  floorCast: number;
  seasonCast: number;
  injuryLines: string[];
  /** Co-star injuries: id -> share of the season missed */
  hurt: Record<string, number>;
  minutes: number;
  load: number;
  wearMult: number;
}

/** Co-stars who miss time (deterministic from the seed), priced at what each adds on the floor. */
export function floorInjuries(s: GameState, seed: number): { loss: number; lines: string[]; hurt: Record<string, number> } {
  const ids = s.costars.map((c) => c.id);
  const mod = floorMod(s, ids);
  const fits = rosterFits(ids, s.idx, mod);
  const len = seasonLength(s.idx);
  let loss = 0;
  const lines: string[] = [];
  const hurt: Record<string, number> = {};
  for (const id of ids) {
    const frac = seasonInjury(describeStar(id), s.idx, seed);
    if (!frac) continue;
    hurt[id] = frac;
    loss += starValue(STAR_BY_ID[id], s.idx) * fits[id].mult * (mod.minutes?.[id] ?? 1) * frac;
    lines.push(`${STAR_BY_ID[id].name} missed about ${Math.round(frac * len)} games through injury.`);
  }
  return { loss, lines, hurt };
}

/** The whole season under the current state with the given dice (the season simulator's formula, unchanged with a neutral coach and the auto rotation). */
export function seasonLine(s: GameState, dice: SeasonRun['dice'], injSeed: number): Line {
  const fl = floorCast(s);
  const fx = floorEffects(s);
  const injuries = floorInjuries(s, injSeed);
  const seasonCast = Math.max(0, fl - injuries.loss);
  const len = seasonLength(s.idx);
  const ovr = overall(s);
  const plan = minutesPlan(s);
  const terms = planTerms(plan);
  const { planned, risk } = availabilityPlan(s);
  const injured = risk * (0.2 + dice[0] * 1.7) * (dice[1] < 0.08 ? 2.5 : 1);
  const missed = Math.round((planned + injured + s.mods.rest) * (len / 82));
  const games = clamp(len - missed, 20, len);
  const rating = teamRating(s, ovr, seasonCast);
  const absence = (len - games) * ((ovr - 74) / 60) * (82 / len);
  const wins82 = clamp(rating + terms.wins + s.mods.wins + fx.wins - absence + (dice[2] * 8 - 4), 12, 70);
  const ppg = Math.max(8, Math.round((PPG_CURVE[s.idx] + (58 - seasonCast) * 0.06 + terms.ppg + fx.ppg + s.mods.ppg - Math.max(0, s.wear - 55) * 0.05 + (dice[3] * 2.4 - 1.2)) * 10) / 10);
  const restParts = presetSplit(plan, planned);
  return {
    len,
    games,
    injured: injured * (len / 82),
    planned: { b2b: restParts.b2b * (len / 82), post: restParts.post * (len / 82), last: restParts.last * (len / 82) },
    rest: s.mods.rest * (len / 82),
    rating,
    wins82,
    ppg,
    floorCast: fl,
    seasonCast,
    injuryLines: injuries.lines,
    hurt: injuries.hurt,
    minutes: plan.target,
    load: terms.load + fx.load,
    wearMult: fx.wearMult,
  };
}

/** Planned games off, split by stretch (82-game scale). */
function presetSplit(plan: ReturnType<typeof minutesPlan>, planned: number): { b2b: number; post: number; last: number } {
  const out = { b2b: plan.b2b === 'rest' ? REST_GAMES.b2b : 0, post: plan.post === 'rest' ? REST_GAMES.post : 0, last: plan.last === 'rest' ? REST_GAMES.last : 0 };
  const sum = out.b2b + out.post + out.last;
  if (sum && Math.abs(sum - planned) > 1e-9) {
    const k = planned / sum;
    out.b2b *= k;
    out.post *= k;
    out.last *= k;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The record and his games, game by game
// ---------------------------------------------------------------------------

/** Seeded form wiggle: zero at the start and at the end of the season, up to about ±2.5 wins in the middle. */
function wiggle(seed: number, idx: number, g: number, len: number): number {
  if (g <= 0 || g >= len) return 0;
  return (hash('form', seed, idx, g) - 0.5) * 5 * Math.sin((Math.PI * g) / len);
}

/** Wins after g games of a season played at this line's rate. W(len) is exactly the old season total. */
export function winsBy(line: Line, g: number, seed: number, idx: number): number {
  if (g >= line.len) return Math.round((line.wins82 / 82) * line.len);
  return clamp(Math.round((line.wins82 / 82) * g + wiggle(seed, idx, g, line.len)), 0, g);
}

/** When his injury starts (game number), deterministic from the seed. */
function injuryStart(line: Line, seed: number, idx: number): number {
  return hash('lbj-inj', seed, idx) * Math.max(0, line.len - line.injured);
}

/**
 * Games he has missed after g team games. Back-to-back rest is spread through the
 * season, post-All-Star rest falls after the break, last-fortnight rest in the last
 * seven games, his injury in one block; memo rest days decided at the deadline
 * (`lateRest`) fall after it. Sums to the line's total exactly at g = len.
 */
export function missedBy(line: Line, g: number, seed: number, idx: number, lateRest = 0, deadline = 0): number {
  const len = line.len;
  const total = len - line.games;
  if (g >= len) return total;
  if (total <= 0) return 0;
  const asb = Math.round((56 * len) / 82);
  const lastStart = len - Math.round((7 * len) / 82);
  const start = injuryStart(line, seed, idx);
  const early = line.rest - lateRest;
  const rawTotal = line.planned.b2b + line.planned.post + line.planned.last + line.injured + line.rest;
  const k = rawTotal > 0 ? total / rawTotal : 0;
  const raw = (x: number) =>
    k * (line.planned.b2b * (x / len) + line.planned.post * share(x, asb, lastStart) + line.planned.last * share(x, lastStart, len) + clamp(x - start, 0, line.injured) + early * (x / len) + lateRest * share(x, deadline, len));
  // Game by game: he misses at most one game a night, and never fewer than the rest of the season can make up.
  let m = 0;
  for (let x = 1; x <= g; x++) m = clamp(Math.round(raw(x)), Math.max(m, total - (len - x)), Math.min(m + 1, total));
  return m;
}

const share = (g: number, from: number, to: number) => clamp((g - from) / Math.max(1, to - from), 0, 1);

const AILMENTS = ['a sprained ankle', 'a sore knee', 'a groin strain', 'back spasms', 'a bruised hip', 'a sore Achilles'];

/**
 * Why he has missed the games he has after g team games: the injury block and
 * planned rest so far (the same allocation as `missedBy`), as numbers and a line.
 */
export function missedWhy(line: Line, g: number, seed: number, idx: number): { injury: number; rest: number; planned: number; text: string } {
  const len = line.len;
  const total = len - line.games;
  const rawTotal = line.planned.b2b + line.planned.post + line.planned.last + line.injured + line.rest;
  const k = rawTotal > 0 ? total / rawTotal : 0;
  const asb = Math.round((56 * len) / 82);
  const lastStart = len - Math.round((7 * len) / 82);
  const start = injuryStart(line, seed, idx);
  const restRaw = line.planned.b2b * (g / len) + line.planned.post * share(g, asb, lastStart) + line.planned.last * share(g, lastStart, len) + line.rest * (g / len);
  const injury = Math.round(k * clamp(g - start, 0, line.injured));
  const missed = missedBy(line, g, seed, idx);
  const rest = Math.max(0, missed - injury);
  const planned = Math.round(restRaw);
  const ail = AILMENTS[Math.floor(hash('ailment', seed, idx) * AILMENTS.length)];
  const from = Math.floor(start) + 1;
  const parts: string[] = [];
  if (injury > 0) parts.push(`missed ${injury} with ${ail} (from game ${from}${g < start + line.injured ? ', still out' : ''})`);
  if (rest > 0) parts.push(`rested ${rest}`);
  return { injury, rest, planned, text: parts.length ? `He ${parts.join(' and ')}.` : 'He has not missed a game.' };
}

/** His points after g team games: the season's average plus a seeded form wiggle that vanishes at the end. */
function pointsBy(line: Line, g: number, played: number, seed: number, idx: number): number {
  const eps = g >= line.len ? 0 : (hash('ppg-form', seed, idx, g) - 0.5) * 3 * Math.sin((Math.PI * g) / line.len);
  return (line.ppg + eps) * played;
}

// ---------------------------------------------------------------------------
// Tip-off and the final whistle
// ---------------------------------------------------------------------------

export interface Stretch {
  wins: number;
  games: number;
  points: number;
}

/** Draws the season's dice and plays it to the deadline (mutates the draft state). The 20-game and deadline reports come from here. */
export function tipOff(s: GameState, rng: () => number, plan: { wins: number; games: number }): void {
  const dice: SeasonRun['dice'] = [rng(), rng(), rng(), rng()];
  const injSeed = s.seed;
  const marks = marksFor(s.idx);
  const line = seasonLine(s, dice, injSeed);
  const at = (g: number): Stretch => {
    const played = g - missedBy(line, g, injSeed, s.idx);
    return { wins: winsBy(line, g, injSeed, s.idx), games: played, points: pointsBy(line, g, played, injSeed, s.idx) };
  };
  const m1 = at(marks[1]);
  s.run = {
    idx: s.idx,
    dice,
    injSeed,
    marks,
    locked: { wins: m1.wins, games: m1.games, points: m1.points },
    modsAtStart: { wins: s.mods.wins, rest: s.mods.rest, ppg: s.mods.ppg },
    plan: { wins: plan.wins, games: plan.games, minutes: minutesPlan(s).target },
  };
  const shop = shoppingList(s);
  s.reports = [report(s, line, marks[0], at(marks[0]), null, shop), report(s, line, marks[1], m1, null, shop)];
}

export interface Final {
  line: Line;
  wins: number;
  games: number;
  ppg: number;
  points: number;
  /** Team wins on an 82-game scale for the playoff cut and the awards */
  wins82: number;
  sixty: Checkpoint;
  actualMinutes: number;
}

/** Plays the rest of the season after the deadline under the current state and adds it to the stretch already played. */
export function finalWhistle(s: GameState): Final {
  const run = s.run!;
  const line = seasonLine(s, run.dice, run.injSeed);
  const [, m1, m2] = run.marks;
  const len = line.len;
  const lateRest = (s.mods.rest - run.modsAtStart.rest) * (len / 82);
  const lateWins = s.mods.wins - run.modsAtStart.wins;
  const missB = (g: number) => missedBy(line, g, run.injSeed, s.idx, Math.max(0, lateRest), m1);
  const playedB = (g: number) => g - missB(g);
  // A memo's "+2 wins" at the deadline is still two wins over the season: the part the first stretch would have had lands on the rest.
  const carry = Math.round((lateWins * m1) / 82);
  const restWins = clamp(winsBy(line, len, run.injSeed, s.idx) - winsBy(line, m1, run.injSeed, s.idx) + carry, 0, len - m1);
  const wins = run.locked.wins + restWins;
  const restGames = clamp(playedB(len) - playedB(m1), 0, len - m1);
  const games = clamp(run.locked.games + restGames, Math.min(20, len), len);
  const restPoints = pointsBy(line, len, line.games, run.injSeed, s.idx) - pointsBy(line, m1, playedB(m1), run.injSeed, s.idx);
  const ppg = games > 0 ? Math.max(8, Math.round(((run.locked.points + Math.max(0, restPoints)) / games) * 10) / 10) : line.ppg;
  const wins82 = line.wins82 + ((run.locked.wins + carry - winsBy(line, m1, run.injSeed, s.idx)) * 82) / len;
  const sixtyStretch: Stretch = {
    wins: run.locked.wins + clamp(winsBy(line, m2, run.injSeed, s.idx) - winsBy(line, m1, run.injSeed, s.idx) + Math.round((carry * (m2 - m1)) / (len - m1)), 0, m2 - m1),
    games: run.locked.games + clamp(playedB(m2) - playedB(m1), 0, m2 - m1),
    points: run.locked.points + Math.max(0, pointsBy(line, m2, playedB(m2), run.injSeed, s.idx) - pointsBy(line, m1, playedB(m1), run.injSeed, s.idx)),
  };
  const sixty = report(s, line, m2, sixtyStretch, s.reports[s.reports.length - 1] ?? null, shoppingList(s));
  const actualMinutes = r1((run.plan.minutes * m1 + minutesPlan(s).target * (len - m1)) / len + minutesDrift(s, len));
  return { line, wins, games, ppg, points: Math.round(ppg * games), wins82, sixty, actualMinutes };
}

/** Minutes he actually plays against the target: a coach weak with stars rides him in close games, blowouts sit him. */
function minutesDrift(s: GameState, g: number): number {
  const c = s.coach;
  return r1((c ? Math.max(0, 5 - c.ratings.stars) * 0.4 : 0) + (hash('min', s.career, s.idx, g) - 0.5) * 1.2);
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

interface Shop {
  shooters: number;
  defenders: number;
  bigs: number;
  price: number;
}

/** What the deadline market holds that this team could afford. */
function shoppingList(s: GameState): Shop {
  try {
    const list = market(s).filter((l) => l.status !== 'untouchable' && l.price <= s.assets);
    const prof = (id: string) => describeStar(id).profile;
    const shooters = list.filter((l) => prof(l.id).shooting >= 8);
    return {
      shooters: shooters.length,
      defenders: list.filter((l) => prof(l.id).defence >= 8).length,
      bigs: list.filter((l) => prof(l.id).rim >= 8).length,
      price: shooters.length ? Math.min(...shooters.map((l) => l.price)) : 0,
    };
  } catch {
    return { shooters: 0, defenders: 0, bigs: 0, price: 0 };
  }
}

/** League average offensive rating by season (model): it rose through the era. */
export function leagueRating(idx: number): number {
  return r1(101.5 + Math.min(idx, 20) * 0.62);
}

/** Team offence and defence per 100 for a win pace (model): net rating split by what the roster does best. */
export function ratings(s: GameState, pace82: number): { ortg: number; drtg: number; net: number } {
  const net = (pace82 - 41) / 2.7;
  const { off, def } = profileScores(s, s.costars.map((c) => c.id));
  const offShare = clamp(0.5 + (off - def) * 0.08, 0.2, 0.8);
  const base = leagueRating(s.idx);
  return { ortg: r1(base + net * offShare), drtg: r1(base - net * (1 - offShare)), net: r1(net) };
}

function seedFor(s: GameState, pace82: number): number {
  const conf = TEAMS[s.teamId].conf;
  const rivals = conferenceRivals(s, conf);
  return 1 + rivals.filter((r) => r.strength + (hash('seed', s.career, s.idx, r.teamId) - 0.5) * 4 > pace82).length;
}

const signed = (n: number, d = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}`;

/** One report: record and pace, seed, his line against the plan, ratings, lineups, co-stars, wear and what the data says. */
export function report(s: GameState, line: Line, at: number, so: Stretch, prev: Checkpoint | null, shop: Shop): Checkpoint {
  const len = line.len;
  const pace = r1((so.wins / Math.max(1, at)) * 82);
  const { ortg, drtg, net } = ratings(s, pace);
  const plan = minutesPlan(s);
  const ids = s.costars.map((c) => c.id);
  const mod = floorMod(s, ids);
  const fits = rosterFits(ids, s.idx, mod);
  const fx = floorEffects(s);
  const why = missedWhy(line, at, s.run?.injSeed ?? s.seed, s.idx);
  // Planned games so far: rest by stretch as the plan places it (the last fortnight's rest comes at the end).
  const planGames = at - why.planned;

  // Lineups: starters against the bench, per 100 (the minutes-weighted average is the team's net rating).
  const starters = ids.filter((id) => roleOf(s, id) === 'starter');
  const sixth = ids.find((id) => roleOf(s, id) === 'sixth');
  const starPower = starters.reduce((a, id) => a + starValue(STAR_BY_ID[id], s.idx) * fits[id].mult, 0) / 6 + (overall(s) - 90) / 3;
  const benchCreator = !s.rotation.auto && s.rotation.bench && ids.includes(s.rotation.bench) ? describeStar(s.rotation.bench).profile.creation - 6 : 0;
  const benchPower = (s.depth * (mod.depth ?? 1) - 38) / 4 + (sixth ? starValue(STAR_BY_ID[sixth], s.idx) * 0.25 : 0) + Math.max(0, benchCreator) * 0.8 - (sixth || benchCreator > 0 ? 0 : 1.5);
  const gap = starPower - benchPower;
  const startersNet = r1(net + gap * 0.3);
  const benchNet = r1(net - gap * 0.7);
  const lineups = [`The starters are ${signed(startersNet)} per 100, the bench ${signed(benchNet)} (model).`];
  if (sixth) lineups.push(`${STAR_BY_ID[sixth].name} as sixth man: the second unit is ${benchNet > net - 3 ? 'holding its own' : 'still leaking points'} with him.`);
  else if (benchCreator > 0) lineups.push(`${STAR_BY_ID[s.rotation.bench].name} staggers to run the second unit: the bench has someone to create.`);
  else if (benchNet < -2) lineups.push('Nobody creates for the second unit: the bench minutes are where leads disappear.');
  const needs = teamNeeds(s);
  const spacing = needs.find((n) => n.key === 'spacing')!;
  const noShooter = spacing.lacking ? r1((5.5 - spacing.score) * 3 + 2) : 0;
  if (noShooter) lineups.push(`Lineups without a shooter score ${noShooter.toFixed(1)} fewer per 100.`);
  if (!s.rotation.auto && s.rotation.closing !== 'balanced') lineups.push(`Closing group leans to ${s.rotation.closing}: ${signed(fx.playoff - coachEffects(s.coach).playoff)} series strength in the playoffs.`);

  // Co-stars: form, health, mood.
  const costars = ids.map((id) => {
    const f = (hash('cform', s.run?.injSeed ?? s.seed, s.idx, id, at) - 0.5) * 6;
    const form = f > 1.5 ? `Hot: ${signed(f)} per 100 over his norm` : f < -1.5 ? `Cold: ${signed(f)} per 100 under his norm` : 'Playing to his level';
    const frac = line.hurt[id] ?? 0;
    let health = 'Healthy';
    if (frac) {
      const out = Math.round(frac * len);
      const from = Math.round(hash('cinj', s.run?.injSeed ?? s.seed, s.idx, id) * Math.max(0, len - out));
      if (at < from) health = 'Healthy so far';
      else if (at < from + out) health = `Injured: out since game ${from + 1}, back around game ${Math.min(len, from + out + 1)}`;
      else health = `Back after missing ${out} games`;
    }
    const m = moodOf(s, id);
    const was = prev?.costars.find((c) => c.id === id)?.mood;
    return was && was !== m.mood ? { id, form, health, mood: m.mood, was } : { id, form, health, mood: m.mood };
  });

  // Wear trajectory.
  const wearEnd = r1(s.wear + line.load * (line.games / len) * line.wearMult - 2);
  const overused = plan.target >= 38 && wearEnd >= 55;
  const wear = overused ? `Overused: on ${plan.target} minutes a night his body finishes the regular season at about ${bodyLeft(wearEnd)} (from ${bodyLeft(s.wear)}). The bill comes in May.` : `On this plan his body finishes the regular season at about ${bodyLeft(wearEnd)} (from ${bodyLeft(s.wear)}).`;

  return {
    at,
    wins: so.wins,
    losses: at - so.wins,
    pace,
    seed: seedFor(s, pace),
    lebron: { games: so.games, ppg: so.games ? r1(so.points / so.games) : 0, minutes: r1(plan.target + minutesDrift(s, at)), planMinutes: plan.target, planGames, why: why.text },
    ortg,
    drtg,
    lineups,
    costars,
    wear,
    suggestions: suggestions(s, line, at, shop, noShooter),
  };
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Two or three concrete, model-backed suggestions, most valuable first. */
export function suggestions(s: GameState, line: Line, at: number, shop: Shop, noShooter: number): string[] {
  const out: { v: number; text: string }[] = [];
  const ids = s.costars.map((c) => c.id);
  const now = floorCast(s);
  const rot = s.rotation;
  const late = at >= marksFor(s.idx)[2];
  const where = late ? 'the summer market' : 'the deadline market';
  if (noShooter) {
    out.push({ v: noShooter, text: shop.shooters ? `Spacing is the problem: lineups without a shooter score ${noShooter.toFixed(1)} fewer per 100. ${cap(where)} has ${shop.shooters} ${shop.shooters === 1 ? 'shooter' : 'shooters'} you can afford, from ${shop.price} chips.` : `Spacing is the problem: lineups without a shooter score ${noShooter.toFixed(1)} fewer per 100, and nobody on ${where} who shoots is affordable right now.` });
  }
  // Two ball-dominant starters: try the lesser as sixth man.
  const dom = ids.filter((id) => describeStar(id).profile.ballNeed >= 7 && roleOf(s, id) === 'starter').sort((a, b) => starValue(STAR_BY_ID[a], s.idx) - starValue(STAR_BY_ID[b], s.idx));
  if (dom.length >= 2) {
    const alt = { ...rot, auto: false, roles: { ...autoRoles(s), ...rot.roles, [dom[0]]: 'sixth' as const } };
    const gain = floorCast(s, ids, s.depth, s.coach, alt) - now;
    const m = moodOf(s, dom[0], alt).mood;
    if (gain >= 1) out.push({ v: gain * 1.2, text: `${STAR_BY_ID[dom[0]].name} and ${STAR_BY_ID[dom[1]].name} both need the ball: moving ${STAR_BY_ID[dom[0]].name} to sixth man is worth about +${gain} cast on the floor (model)${m === 'content' ? '' : `, though he would be ${m === 'unhappy' ? 'unhappy' : 'asking for more'}`}.` });
  }
  // Nobody runs the second unit.
  const creator = ids.filter((id) => describeStar(id).profile.creation >= 8).sort((a, b) => describeStar(b).profile.creation - describeStar(a).profile.creation)[0];
  if (creator && (rot.auto || !rot.bench)) {
    const w = r1(Math.min(0.6, (describeStar(creator).profile.creation - 6) * 0.15));
    out.push({ v: w * 2.2, text: `Nobody runs the offence when LeBron sits: staggering ${STAR_BY_ID[creator].name} to lead the second unit is worth about +${w.toFixed(1)} wins over 82 (model).` });
  }
  // The coach's system against this roster.
  const sys = SYSTEMS[s.coach.system];
  let best = { label: '', gain: 0 };
  for (const k of Object.keys(SYSTEMS) as (keyof typeof SYSTEMS)[]) {
    if (k === s.coach.system) continue;
    const g = floorCast(s, ids, s.depth, { ...s.coach, system: k }) - now + (SYSTEMS[k].wins - sys.wins) / 0.42;
    if (g > best.gain) best = { label: SYSTEMS[k].label.toLowerCase(), gain: g };
  }
  if (best.gain >= 2.5) out.push({ v: best.gain, text: `The ${sys.label.toLowerCase()} system costs this roster about ${Math.round(best.gain)} cast against a ${best.label} system (model). A coaching change is possible ${late ? 'in the summer' : 'once, at a higher price, at the deadline'}.` });
  // Minutes and the games floor.
  if (s.idx >= AWARD_ERA && line.games < AWARD_GAMES) out.push({ v: 6, text: `On this plan he plays about ${line.games} games: under the ${AWARD_GAMES}-game floor for MVP and All-NBA. Play the last two weeks or the back-to-backs to clear it.` });
  const plan = minutesPlan(s);
  if (plan.target >= 38 && s.wear >= 50) out.push({ v: 3 + (s.wear - 50) / 5, text: `His minutes are the risk: ${plan.target} a night with his body at ${bodyLeft(s.wear)}. Two fewer minutes costs about ${plan.target === 40 ? '1' : '1.2'} wins and saves his body for the playoffs.` });
  // Closing lineup.
  if (rot.auto || rot.closing === 'balanced') {
    const { off, def } = profileScores(s, ids);
    const tilt = Math.abs(off - def) * 0.25 - 0.25;
    if (tilt >= 0.2) out.push({ v: tilt * 4, text: `This roster is built to ${off > def ? 'score' : 'defend'}: closing with a ${off > def ? 'offence' : 'defence'}-first group is worth about +${r1(Math.min(0.6, tilt)).toFixed(1)} series strength in the playoffs (model).` });
  }
  // Choices in the rotation that cost more than they give.
  if (!rot.auto && rot.closing !== 'balanced') {
    const p = closingEffect(s, ids, rot.closing);
    const other = closingEffect(s, ids, rot.closing === 'offence' ? 'defence' : 'offence');
    if (p.power < 0) out.push({ v: -p.power * 4, text: `The ${rot.closing}-first closing group costs ${Math.abs(p.power).toFixed(1)} series strength: this roster is not built that way. ${other.power > 0 ? `Closing ${rot.closing === 'offence' ? 'defence' : 'offence'}-first would add +${other.power.toFixed(1)}` : 'A balanced close costs nothing'} (model).` });
  }
  if (!rot.auto && rot.usage === 'costar') {
    const w = floorEffects(s, ids, s.coach, { ...rot, usage: 'shared', bench: rot.bench }).wins - floorEffects(s).wins;
    if (w > 0.3) out.push({ v: w * 2, text: `Co-star-led usage is costing about ${w.toFixed(1)} wins over 82: his co-stars do not create enough to carry the offence (model).` });
  }
  if (!out.length) out.push({ v: 0, text: 'Nothing in the numbers needs fixing: the rotation is doing what the model expects.' });
  return out.sort((a, b) => b.v - a.v).slice(0, 3).map((x) => x.text);
}

function autoRoles(s: GameState): Record<string, 'starter' | 'sixth' | 'reserve'> {
  return Object.fromEntries(s.costars.map((c) => [c.id, roleOf(s, c.id)]));
}

/**
 * The season so far, for midseason memos that need to agree with it: winning
 * percentage to the deadline, form since the 20-game report, and the seed.
 * Null before the season has tipped off (then every memo may arrive).
 */
export function seasonForm(s: GameState): { pct: number; recent: number; seed: number; pace: number } | null {
  const [a, b] = s.reports ?? [];
  if (!a || !b || s.run?.idx !== s.idx) return null;
  return { pct: b.wins / b.at, recent: (b.wins - a.wins) / Math.max(1, b.at - a.at), seed: b.seed, pace: b.pace };
}
