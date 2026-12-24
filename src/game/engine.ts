import { seasonAwards } from './awards';
import { GHOST, LOTTERY, OVR_CURVE, SEASONS, TEAMS, actAt, ageAt, seasonLength, teamLabel } from './data';
import { EVENTS, MIDSEASON_HINGE, OFFSEASON_HINGE, actPoolIds, midPoolIds } from './events';
import { arrivalsFor, conferenceRivals, names, onRoster, placeStar, rosterFits, rosterTurnover, syncCast, type Rival } from './league';
import { describeStar, seasonInjury } from './players';
import { closeDraft, developProspects, openDraft } from './draft';
import { closeFreeAgency, openFa } from './freeagency';
import { STARS } from './stars';
import { hotSeat, incumbentCoach, openStaff, seasonRapport } from './coach';
import { AUTO_ROTATION, developmentStep, effectiveWorkload, floorCast, floorEffects, minutesPlan, planTerms } from './rotation';
import { finalWhistle, tipOff } from './season';
import { ROUND_NAMES, SERIES_SCALE, bracketOrder, extraWear, finishRun, openPlayoffs, postResult, untouched, type PostResult } from './playoffs';
import { STAR_BY_ID, starValue } from './stars';
import { closeOffice, emptyTalks, syncOffice } from './trades';
import { newOwner, ownerVerdict } from './owner';
import { benchSeasonEnd, freshBench, reconcileBench, repairBench } from './bench';
import type { Conf, Delta, Effects, GameState, PlayoffLevel, Rng, SeasonEnd, SeasonRecord, SeriesResult } from './types';

export const SAVE_VERSION = 6;

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const METERS = ['trust', 'cast', 'assets', 'patience', 'wear'] as const;

/** Owner patience at or below this at the start of a summer puts your job on the line. */
export const HOT_SEAT = 20;

/** Deterministic generator whose position lives in the save, so reloads do not reroll. */
export function rngFor(s: GameState): Rng {
  return () => {
    s.seed = (s.seed + 0x6d2b79f5) | 0;
    let t = s.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function snapshot(s: GameState): Record<(typeof METERS)[number], number> {
  return { trust: s.trust, cast: s.cast, assets: s.assets, patience: s.patience, wear: s.wear };
}

function diff(before: ReturnType<typeof snapshot>, s: GameState): Delta[] {
  return METERS.map((key) => ({ key, amount: Math.round(s[key] - before[key]) })).filter((d) => d.amount !== 0);
}

/**
 * Goodwill has diminishing returns: above 60, each favour moves him (or the owner)
 * less, down to 40% of face value at 90. Losses always land in full.
 */
function goodwill(current: number, amount: number): number {
  if (amount <= 0 || current <= 60) return amount;
  return amount * Math.max(0.4, 1 - (current - 60) / 50);
}

function applyEffects(s: GameState, fx: Effects, key = 'memo'): void {
  if (fx.trust) s.trust = clamp(Math.round(s.trust + goodwill(s.trust, fx.trust)));
  if (fx.patience) s.patience = clamp(Math.round(s.patience + goodwill(s.patience, fx.patience)));
  // The cast meter is derived; memo effects on it change the role players.
  if (fx.cast) {
    s.depth = clamp(s.depth + fx.cast);
    // A memo only says "+3 cast": the bench shows it as a newcomer, an upgrade or a departure.
    reconcileBench(s, { key, cause: 'memo', log: true });
  }
  if (fx.assets) s.assets = clamp(s.assets + fx.assets);
  if (fx.wear) s.wear = clamp(s.wear + fx.wear);
  s.mods.ppg += fx.ppg ?? 0;
  s.mods.wins += fx.wins ?? 0;
  s.mods.rest += fx.rest ?? 0;
  if (fx.flag && !s.flags.includes(fx.flag)) s.flags.push(fx.flag);
  if (fx.fork) s.forks.push({ idx: s.idx, text: fx.fork });
  syncCast(s);
}

// ---------------------------------------------------------------------------
// Setup and inbox
// ---------------------------------------------------------------------------

/**
 * Fills in anything a version-6 save from before the coach and rotation (or before
 * the owner's mandate) lacks, with the defaults a new career would have. Mutates and returns it.
 */
export function repairSave(s: GameState): GameState {
  s.coach ??= incumbentCoach(s.career, s.teamId, s.idx);
  s.staff ??= { changed: '', news: [] };
  s.rotation ??= { ...AUTO_ROTATION, roles: {} };
  if (s.minutes === undefined) s.minutes = null;
  if (s.run === undefined) s.run = null;
  s.reports ??= [];
  s.owner ??= newOwner();
  s.talks ??= emptyTalks();
  s.post ??= null;
  // A playoff save that lost its bracket goes back to the end of the regular season.
  if (s.phase === 'playoffs' && !s.post) s.phase = 'midseason';
  repairBench(s);
  return s;
}

export function newGame(mode: 'history' | 'lottery', seed: number): GameState {
  const s: GameState = {
    version: SAVE_VERSION,
    seed: seed | 0,
    career: seed | 0,
    phase: 'offseason',
    idx: 0,
    teamId: 'CLE',
    originTeamId: 'CLE',
    trust: 55,
    cast: 0,
    depth: 0,
    bench: [],
    benchLog: [],
    costars: [],
    starTeams: {},
    movedAt: {},
    news: [],
    assets: 40,
    patience: 80,
    wear: 0,
    workload: 'standard',
    mods: { ppg: 0, wins: 0, rest: 0 },
    inbox: [],
    used: [],
    flags: [],
    history: [],
    forks: [],
    stints: [],
    contracts: {},
    trades: { key: '', done: 0, acquired: [] },
    picksOwed: {},
    prospects: [],
    draft: null,
    fa: null,
    coach: incumbentCoach(seed | 0, 'CLE', 0),
    staff: { changed: '', news: [] },
    rotation: { ...AUTO_ROTATION, roles: {} },
    minutes: null,
    run: null,
    post: null,
    reports: [],
    owner: newOwner(),
    talks: emptyTalks(),
  };
  let pick = LOTTERY[0];
  if (mode === 'lottery') {
    s.flags.push('lottery_spin');
    const rng = rngFor(s);
    const total = LOTTERY.reduce((a, t) => a + t.weight, 0);
    let roll = rng() * total;
    for (const t of LOTTERY) {
      roll -= t.weight;
      if (roll <= 0) {
        pick = t;
        break;
      }
    }
  }
  s.teamId = s.originTeamId = pick.teamId;
  s.depth = pick.depth;
  s.bench = freshBench([s.career, 0, 'team', pick.teamId], pick.depth, 0, 'original', pick.teamId);
  s.assets = pick.assets;
  s.patience = pick.patience;
  s.stints.push({ teamId: pick.teamId, fromIdx: 0 });
  s.coach = incumbentCoach(s.career, pick.teamId, 0);
  if (pick.teamId !== 'CLE') {
    // The team that won the lottery takes him; the player it really drafted in 2003 goes to Cleveland.
    const swapped = STARS.filter((st) => st.draft2003 === pick.teamId);
    for (const st of swapped) placeStar(s, st.id, 'CLE');
    const extra = swapped.length ? ` ${names(swapped.map((x) => x.name))} went to Cleveland instead.` : '';
    s.forks.push({ idx: 0, text: `2003: the lottery sent him to ${TEAMS[pick.teamId].city} instead of Cleveland.${extra}` });
  }
  s.costars = arrivalsFor(s, s.teamId).map((st) => ({ id: st.id, since: 0 }));
  syncCast(s);
  buildOffseason(s);
  return s;
}

function pickFromPool(s: GameState, all: string[], rng: Rng): string {
  const ids = all.filter((id) => EVENTS[id].when?.(s) ?? true);
  let fresh = ids.filter((id) => !s.used.includes(id));
  if (fresh.length === 0) {
    s.used = s.used.filter((id) => !ids.includes(id));
    fresh = ids;
  }
  const id = fresh[Math.floor(rng() * fresh.length)];
  s.used.push(id);
  return id;
}

function buildOffseason(s: GameState): void {
  const rng = rngFor(s);
  // July: the free-agency board opens first, so co-stars whose deals ran out wait on it.
  openFa(s);
  if (s.idx > 0) {
    rosterTurnover(s);
    developmentStep(s);
    developProspects(s);
  }
  openStaff(s);
  s.run = null;
  s.reports = [];
  openDraft(s);
  const ids: string[] = [];
  const hinge = OFFSEASON_HINGE[s.idx];
  if (s.idx === 0) ids.push('welcome');
  else if (s.patience <= HOT_SEAT && !hinge?.startsWith('fa')) ids.push('hotseat');
  if (hinge) ids.push(hinge);
  else if (s.idx > 0) ids.push(pickFromPool(s, actPoolIds(actAt(s.idx).n), rng));
  ids.push('mandate', 'roster', 'workload');
  s.phase = 'offseason';
  s.inbox = ids.map((id) => ({ id }));
  syncOffice(s);
}

function buildMidseason(s: GameState): void {
  const rng = rngFor(s);
  const id = MIDSEASON_HINGE[s.idx] ?? pickFromPool(s, midPoolIds(actAt(s.idx).n), rng);
  s.phase = 'midseason';
  s.inbox = [{ id }];
  syncOffice(s);
}

/** A message is locked while an earlier blocking message is unanswered. */
export function isLocked(s: GameState, itemId: string): boolean {
  for (const item of s.inbox) {
    if (item.id === itemId) return false;
    if (!item.resolved && EVENTS[item.id].blocking) return true;
  }
  return false;
}

export function inboxDone(s: GameState): boolean {
  return s.inbox.every((i) => i.resolved);
}

export function choose(prev: GameState, itemId: string, choiceId: string): GameState {
  const s = structuredClone(prev);
  const item = s.inbox.find((i) => i.id === itemId);
  if (!item || item.resolved || isLocked(s, itemId)) return prev;
  const choice = EVENTS[itemId].choices(s).find((c) => c.id === choiceId);
  if (!choice || (choice.needAssets ?? 0) > s.assets) return prev;
  const before = snapshot(s);
  if (choice.effects) applyEffects(s, choice.effects, `${itemId}:${choiceId}`);
  const custom = choice.run?.(s, rngFor(s));
  // The trainer memo picks one of the minutes plan's presets.
  if (itemId === 'workload') s.minutes = null;
  syncCast(s);
  item.resolved = { choiceId, label: choice.label, outcome: custom || choice.outcome || '', deltas: diff(before, s) };
  syncOffice(s);
  return s;
}

/**
 * Offseason -> midseason -> playoffs (when he makes them) -> recap -> next offseason (or the finale).
 * From the playoffs it means "skip to the end": see `closePlayoffs`.
 */
export function advance(prev: GameState): GameState {
  if (prev.phase !== 'recap' && !inboxDone(prev)) return prev;
  const s = structuredClone(prev);
  if (s.phase === 'offseason') {
    // Anything left in the draft room or on the free-agency board follows its default.
    closeDraft(s);
    closeFreeAgency(s);
    closeOffice(s);
    syncCast(s);
    // Tip-off first (at deadline prices), so the deadline memo can read the record so far.
    s.phase = 'midseason';
    startSeason(s);
    buildMidseason(s);
  }
  else if (s.phase === 'midseason') {
    closeOffice(s);
    simulateSeason(s);
  }
  else if (s.phase === 'playoffs') closePlayoffs(s);
  else if (s.phase === 'recap') {
    if (s.idx >= SEASONS - 1) {
      s.phase = 'finale';
      s.inbox = [];
    } else {
      s.idx += 1;
      s.mods = { ppg: 0, wins: 0, rest: 0 };
      buildOffseason(s);
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
// Season simulation
// ---------------------------------------------------------------------------

export function overall(s: GameState): number {
  return OVR_CURVE[s.idx] - Math.max(0, s.wear - 50) * 0.15;
}

/** Team strength on an 82-game wins scale, from his rating, the cast and his trust. */
export function teamRating(s: Pick<GameState, 'cast' | 'trust'>, ovr: number, cast = s.cast): number {
  // Depth past a contender-level cast has diminishing returns.
  const depth = Math.min(cast, 70) + Math.max(0, cast - 70) * 0.5;
  return 14 + (ovr - 80) * 1.4 + depth * 0.42 + (s.trust - 50) * 0.1;
}

/** Games he plans to sit, and his injury risk, for a season (used by the sim and by projections). */
export function availabilityPlan(s: GameState): { planned: number; risk: number } {
  const age = ageAt(s.idx);
  // The minutes plan (the trainer memo's preset unless you set your own) and the coach's star management.
  const terms = planTerms(minutesPlan(s));
  const coachRisk = s.coach ? floorEffects(s).riskMult : 1;
  const risk = (2 + s.wear * 0.13 + Math.max(0, age - 34) * 1.1) * terms.risk * coachRisk;
  return { planned: terms.planned, risk };
}

/** Wins needed (82-game scale) to make the playoffs in his conference. */
export function playoffCutoff(s: GameState): number {
  return TEAMS[s.teamId].conf === 'W' && s.idx < 18 ? 45 : 41;
}

/** Playoff strength for a regular-season rating. */
export function playoffPower(s: GameState, rating: number, floor = s.coach ? floorEffects(s).playoff : 0): number {
  // `floor`: the coach's playoff adjustments and the closing lineup (0 when neutral).
  return rating + s.mods.wins * 0.5 + (overall(s) - 85) * 0.25 + floor;
}

/**
 * Expected regular-season wins on an 82-game scale for a season not yet played:
 * the season simulator's formula with its dice replaced by their averages.
 * `cast` defaults to the cast meter (pass a hypothetical one to compare rosters).
 */
export function expectedWins82(s: GameState, cast = s.coach ? floorCast(s) : s.cast): { wins82: number; rating: number; games: number } {
  const len = seasonLength(s.idx);
  const ovr = overall(s);
  const { planned, risk } = availabilityPlan(s);
  // Mean of risk * (0.2 + U * 1.7) * (8% chance of 2.5x).
  const missed = Math.round((planned + risk * 1.05 * 1.12 + s.mods.rest) * (len / 82));
  const games = clamp(len - missed, 20, len);
  const minutes = planTerms(minutesPlan(s)).wins;
  const floor = s.coach ? floorEffects(s).wins : 0;
  const rating = teamRating(s, ovr, cast);
  const absence = (len - games) * ((ovr - 74) / 60) * (82 / len);
  return { wins82: clamp(rating + minutes + floor + s.mods.wins - absence, 12, 70), rating, games };
}

interface Entry {
  teamId: string;
  strength: number;
  you: boolean;
}

/**
 * One conference's eight-team bracket (1v8, 4v5, 3v6, 2v7), or the Finals when
 * given two teams. Every series is a coin weighted by the strength gap, with a
 * little per-series noise for the rivals (injuries, matchups).
 */
function runBracket(s: GameState, field: Entry[], firstRound: number, rng: Rng, log: string[], beat: string[], series: SeriesResult[]): Entry {
  let alive = bracketOrder(field);
  let round = firstRound;
  while (alive.length > 1) {
    const next: Entry[] = [];
    for (let i = 0; i < alive.length; i += 2) {
      const [a, b] = [alive[i], alive[i + 1]];
      const noise = () => rng() * 4 - 2;
      const gap = a.strength + (a.you ? 0 : noise()) - (b.strength + (b.you ? 0 : noise()));
      const aWins = rng() < 1 / (1 + Math.exp(-gap / SERIES_SCALE));
      const close = Math.abs(gap) < 7;
      const games = close ? (rng() < 0.5 ? 6 : 7) : rng() < 0.4 ? 4 : 5;
      const winner = aWins ? a : b;
      if (a.you || b.you) {
        const opp = a.you ? b : a;
        const name = cap(ROUND_NAMES[round]);
        log.push(winner.you ? `${name}: beat ${teamLabel(opp.teamId, s.idx)} in ${games}.` : `${name}: lost to ${teamLabel(opp.teamId, s.idx)} in ${games}.`);
        if (winner.you) beat.push(opp.teamId);
        series.push({ opp: opp.teamId, w: winner.you ? 4 : games - 4, l: winner.you ? games - 4 : 4, round });
      }
      next.push(winner);
    }
    alive = next;
    round += 1;
  }
  return alive[0];
}

/** The whole postseason: both conferences and the Finals. */
export function playoffs(s: GameState, power: number | null, rng: Rng, rivalsBy?: Record<Conf, Rival[]>): PostResult {
  const conf = TEAMS[s.teamId].conf;
  const log: string[] = [];
  const beat: string[] = [];
  const series: SeriesResult[] = [];
  const confChamp = (side: Conf): Entry => {
    const rivals: Entry[] = (rivalsBy?.[side] ?? conferenceRivals(s, side)).map((r) => ({ teamId: r.teamId, strength: r.strength, you: false }));
    let field = rivals.slice(0, 8);
    if (side === conf && power !== null) {
      field = [...rivals.slice(0, 7), { teamId: s.teamId, strength: power, you: true }].sort((a, b) => b.strength - a.strength);
    }
    return runBracket(s, field, 0, rng, log, beat, series);
  };
  const east = confChamp('E');
  const west = confChamp('W');
  const champ = runBracket(s, [east, west], 3, rng, log, beat, series);
  let level: PlayoffLevel = 0;
  if (power !== null) {
    const won = log.filter((l) => l.includes(': beat ')).length;
    level = (champ.you ? 5 : won + 1) as PlayoffLevel;
  } else {
    log.push('Missed the playoffs.');
  }
  return { level, champion: champ.teamId, log, beat, series };
}

/**
 * Co-stars who miss time this season (deterministic from the seed): the share of
 * each one's contribution lost, and a line for the recap.
 */
export function costarInjuries(s: GameState, seed: number): { loss: number; lines: string[] } {
  const ids = s.costars.map((c) => c.id);
  const fits = rosterFits(ids, s.idx);
  const len = seasonLength(s.idx);
  let loss = 0;
  const lines: string[] = [];
  for (const id of ids) {
    const frac = seasonInjury(describeStar(id), s.idx, seed);
    if (!frac) continue;
    loss += starValue(STAR_BY_ID[id], s.idx) * fits[id].mult * frac;
    lines.push(`${STAR_BY_ID[id].name} missed about ${Math.round(frac * len)} games through injury.`);
  }
  return { loss, lines };
}

/**
 * Tip-off (mutates the draft state): the season's dice are drawn and it is played
 * to the trade deadline, which writes the 20-game and deadline reports. An owner
 * who wanted a new coach after a bad year, and did not get one, loses a little patience.
 */
function startSeason(s: GameState): void {
  if (s.coach && s.coach.teamId !== s.teamId) s.coach = incumbentCoach(s.career, s.teamId, s.idx);
  const hot = s.coach ? hotSeat(s) : { hot: false, why: '' };
  if (hot.hot && s.coach.since < s.idx) {
    s.patience = clamp(s.patience - 3);
    s.news.push('The owner wanted a new head coach after last season; keeping him cost you some patience.');
  }
  const len = seasonLength(s.idx);
  const exp = expectedWins82(s);
  tipOff(s, rngFor(s), { wins: Math.round((exp.wins82 / 82) * len), games: exp.games });
}

/**
 * The rest of the regular season (mutates the draft state). When he makes the playoffs the
 * season stops there, with everything its end needs in `post`; the save's rng is not touched.
 */
function simulateSeason(s: GameState): void {
  if (!s.run || s.run.idx !== s.idx) startSeason(s);
  const before = snapshot(s);
  // The regular season: the stretch to the deadline was played at tip-off; the rest follows the team as it is now.
  const { line, ...fin } = finalWhistle(s);
  const end: SeasonEnd = { ...fin, load: line.load, wearMult: line.wearMult, injuries: line.injuryLines, before };
  if (fin.wins82 >= playoffCutoff(s)) {
    openPlayoffs(s, end, playoffPower(s, line.rating));
    s.phase = 'playoffs';
    s.inbox = [];
  } else finishSeason(s, end, playoffs(s, null, rngFor(s)));
}

/**
 * The end of the playoffs. If no game has been played, the whole postseason is simulated with the
 * save's rng, exactly as a season that never stopped for them; otherwise whatever is left of the
 * run is played out with neutral calls.
 */
function closePlayoffs(s: GameState): void {
  const post = s.post!;
  // The season's last accounts read the deadline window, as they always have.
  s.phase = 'midseason';
  if (untouched(post)) {
    const power = post.field[s.teamId];
    finishSeason(s, post.end, playoffs(s, power, rngFor(s)));
    return;
  }
  finishRun(s);
  finishSeason(s, post.end, postResult(s, post), extraWear(post));
}

/** Everything after the last game, for a season played or skipped: awards, consequences, the record. */
function finishSeason(s: GameState, end: SeasonEnd, { level, champion, log, beat, series }: PostResult, strain = 0): void {
  const rng = rngFor(s);
  const { before, wins, games, ppg, points, wins82 } = end;
  const len = seasonLength(s.idx);
  const age = ageAt(s.idx);
  const act = actAt(s.idx).n;
  const ovr = overall(s);
  const conf = TEAMS[s.teamId].conf;

  // Awards
  // Voters tire of handing the same player the trophy.
  const fatigue = 0.85 ** s.history.filter((h) => h.awards.mvp).length;
  const mvpChance = games / len < 0.78 ? 0 : clamp((ovr - 94.5) * 0.1 + (wins82 - 56) * 0.03, 0, 0.7) * fatigue;
  const mvp = rng() < mvpChance;
  const fmvp = level === 5 && rng() < 0.93;

  // Consequences
  consequences(s, level, act);
  if (s.want) {
    // He named a star this season (a2_star); not getting him is remembered.
    if (!onRoster(s, s.want)) {
      s.trust = clamp(s.trust - 6);
      s.news.push(`He asked for ${STAR_BY_ID[s.want].name} and the season ended without him.`);
    }
    delete s.want;
  }
  const plan = minutesPlan(s);
  // Wear: the minutes plan's load, usage, and the coach's star management (the old numbers when neutral), plus heavy playoff minutes you asked for.
  s.wear = clamp(s.wear + end.load * end.wearMult * (games / len) + level * 0.3 - 2 + strain);
  if (s.coach) seasonRapport(s, level, plan.target >= 38);
  // Contracts expire and role players age; deep benches are expensive to keep together.
  // Champions get poached and paid: each title costs extra role players, which keeps
  // a sensible front office from stacking eight or more rings in a row.
  const depthBefore = s.depth;
  s.depth = clamp(s.depth - (3 + s.depth * 0.08) - (level === 5 ? 6 : 0));
  // The cupboard refills a little each year. Your own first-round pick is now a separate, real asset in the draft room, so the abstract refill is smaller than before.
  s.assets = clamp(s.assets + 4);
  s.depth = Math.round(s.depth);
  // The same drop, in bench terms: expiring and old role players leave, the rest age.
  benchSeasonEnd(s, depthBefore, level);
  syncCast(s);
  for (const k of METERS) s[k] = Math.round(s[k]);

  const news = headline(s, level, wins, len, mvp, rng);
  // Honours come last and from their own stream, so no existing outcome moves.
  const awards = seasonAwards({
    seed: s.seed,
    idx: s.idx,
    age,
    conf,
    games,
    ppg,
    wins82,
    ovr,
    wear: before.wear,
    workload: effectiveWorkload(s),
    mvp,
    fmvp,
  });

  const run = s.run!;
  const record: SeasonRecord = {
    idx: s.idx,
    teamId: s.teamId,
    wins,
    losses: len - wins,
    games,
    ppg,
    points,
    playoff: level,
    playoffLog: log,
    awards,
    headline: news,
    deltas: diff(before, s),
    champion,
    moves: s.news,
    beat,
    injuries: end.injuries,
    reports: [...s.reports.slice(0, 2), end.sixty],
    plan: { ...run.plan, actualMinutes: end.actualMinutes },
    coach: s.coach?.archetype,
  };
  if (series.length) record.series = series;
  s.news = [];
  if (s.staff) s.staff = { ...s.staff, news: [] };
  s.history.push(record);
  s.phase = 'recap';
  s.inbox = [];
  s.run = null;
  s.post = null;
  s.reports = [];
}

/**
 * What the season does to his trust and the owner's patience.
 *
 * Both meters drift back toward neutral every year, so goodwill has to be re-earned,
 * and the bar rises: ownership expects more as he enters his prime and as the
 * payroll (the cast) gets more expensive.
 */
function consequences(s: GameState, level: PlayoffLevel, act: number): void {
  const pricey = s.cast >= 65 ? 1 : 0;
  const expect = act === 1 ? Math.min(2, Math.floor(s.idx / 2)) : act === 4 ? 1 + pricey : 3 + pricey;
  const gap = level - expect;
  // The owner judges the season against this summer's mandate (owner.ts): the default mandate is the
  // expectation above; patience drifts to his neutral and moves with the result, weighted by his profile.
  ownerVerdict(s, level);
  // His trust fades more slowly than an owner's patience, but it fades.
  // A title helps, but the season's whole swing is capped and, like any goodwill, damped near the top.
  s.trust = clamp(s.trust + (58 - s.trust) * 0.25 + goodwill(s.trust, clamp(gap * 3 + (level === 5 ? 5 : 0), -9, 7)));
}
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

function headline(s: GameState, level: PlayoffLevel, wins: number, len: number, mvp: boolean, rng: Rng): string {
  const c = TEAMS[s.teamId].city.toUpperCase();
  const rings = s.history.filter((h) => h.playoff === 5).length;
  const pick = (a: string[]) => a[Math.floor(rng() * a.length)];
  if (level === 5) {
    if (rings === 0) return pick([`AT LAST: ${c} CROWNS ITS KING`, `THE WAIT IS OVER IN ${c}`]);
    return pick([`${c} DOES IT AGAIN`, `RING NO. ${rings + 1}: THE DYNASTY GROWS`, `CHAMPIONS, AGAIN`]);
  }
  if (level === 4) return pick([`SO CLOSE: ${c} FALLS IN THE FINALS`, `ONE STEP SHORT`, `HEARTBREAK IN JUNE`]);
  if (level === 3) return pick([`${c} RUN ENDS ONE ROUND EARLY`, `CONFERENCE FINALS EXIT STINGS`]);
  if (level === 2) return pick([`SECOND-ROUND EXIT RAISES QUESTIONS`, `${c} SENT HOME EARLY`]);
  if (level === 1) return pick([`ONE AND DONE FOR ${c}`, `FIRST-ROUND FLAMEOUT`]);
  if (s.idx === 0) return `ROOKIE DAZZLES, ${c} MISSES OUT`;
  if (wins / len < 0.35) return pick([`A LOST SEASON IN ${c}`, `${c} HITS BOTTOM`]);
  return mvp ? `MVP WATCHES THE PLAYOFFS FROM HOME` : pick([`NO PLAYOFFS FOR ${c}`, `${c} LEFT OUT IN APRIL`]);
}

// ---------------------------------------------------------------------------
// The ledger: you against the real career
// ---------------------------------------------------------------------------

export interface Totals {
  seasons: number;
  games: number;
  points: number;
  rings: number;
  finals: number;
  playoffs: number;
  mvps: number;
  fmvps: number;
  wins: number;
  allStars: number;
  asgMvps: number;
  /** All-NBA selections, and by team */
  allNba: number;
  allNba1: number;
  allNba2: number;
  allNba3: number;
  allDefense: number;
  allDefense1: number;
  allDefense2: number;
  scoringTitles: number;
  roy: number;
  legacy: number;
}

/**
 * Titles and MVPs carry a legacy; the other honours add a little on top
 * (All-NBA first > second > third, then the scoring title and Rookie of the Year,
 * the All-Star Game MVP, and a fraction for each All-Star and All-Defensive nod).
 */
function legacyScore(t: Omit<Totals, 'legacy'>): number {
  const honours = t.allNba1 * 1 + t.allNba2 * 0.6 + t.allNba3 * 0.3 + t.allStars * 0.3 + t.allDefense * 0.3 + t.asgMvps * 0.5 + t.scoringTitles + t.roy;
  return Math.round(t.points / 1000 + t.rings * 12 + t.mvps * 6 + t.fmvps * 4 + (t.finals - t.rings) * 3 + t.playoffs * 0.5 + honours);
}

/** One season, as the ledger counts it (yours or the real one). */
interface Row {
  g: number;
  pts: number;
  playoff: PlayoffLevel;
  w: number;
  mvp?: boolean;
  fmvp?: boolean;
  allStar?: boolean;
  asgMvp?: boolean;
  allNba?: number;
  allDefense?: number;
  scoringTitle?: boolean;
  roy?: boolean;
}

function total(rows: Row[]): Totals {
  const count = (f: (r: Row) => boolean | undefined) => rows.filter(f).length;
  const t = {
    seasons: rows.length,
    games: rows.reduce((a, r) => a + r.g, 0),
    points: rows.reduce((a, r) => a + r.pts, 0),
    rings: rows.filter((r) => r.playoff === 5).length,
    finals: rows.filter((r) => r.playoff >= 4).length,
    playoffs: rows.filter((r) => r.playoff >= 1).length,
    mvps: rows.filter((r) => r.mvp).length,
    fmvps: rows.filter((r) => r.fmvp).length,
    wins: rows.reduce((a, r) => a + r.w, 0),
    allStars: count((r) => r.allStar),
    asgMvps: count((r) => r.asgMvp),
    allNba: count((r) => !!r.allNba),
    allNba1: count((r) => r.allNba === 1),
    allNba2: count((r) => r.allNba === 2),
    allNba3: count((r) => r.allNba === 3),
    allDefense: count((r) => !!r.allDefense),
    allDefense1: count((r) => r.allDefense === 1),
    allDefense2: count((r) => r.allDefense === 2),
    scoringTitles: count((r) => r.scoringTitle),
    roy: count((r) => r.roy),
  };
  return { ...t, legacy: legacyScore(t) };
}

export function yourTotals(s: GameState): Totals {
  return total(
    s.history.map((h) => {
      const a = h.awards;
      return {
        g: h.games,
        pts: h.points,
        playoff: h.playoff,
        w: h.wins,
        mvp: a.mvp,
        fmvp: a.fmvp,
        allStar: a.allStar.selected,
        asgMvp: a.allStar.mvp,
        allNba: a.allNba,
        allDefense: a.allDefense,
        scoringTitle: a.scoringTitle,
        roy: a.roy,
      };
    }),
  );
}

/** The real career through the same number of seasons (the 24th has no line yet). */
export function ghostTotals(seasons: number): Totals {
  const rows = GHOST.slice(0, seasons)
    .filter((g) => g !== null)
    .map((g) => ({ ...g, allStar: !!g.awards.allStar, asgMvp: g.awards.asgMvp, allNba: g.awards.allNba, allDefense: g.awards.allDefense, scoringTitle: g.awards.scoringTitle, roy: g.awards.roy }));
  return total(rows);
}

export function verdict(s: GameState): { title: string; line: string } {
  const t = yourTotals(s);
  const g = ghostTotals(SEASONS);
  const teams = new Set(s.stints.map((x) => x.teamId)).size;
  if (t.rings >= 7) return { title: 'The Undisputed', line: 'There is no debate left to have. You built the greatest career the sport has seen.' };
  if (teams === 1 && t.rings >= 1) return { title: 'One City, One King', line: `Twenty-four seasons, one jersey. ${TEAMS[s.teamId].city} will be naming things after him for a century.` };
  if (t.rings > g.rings) return { title: 'The Better Timeline', line: 'More banners than the real one. Somewhere, a different version of you is jealous.' };
  if (t.rings === 0) return { title: 'The Uncrowned', line: 'All that talent and no parade. The documentaries about this career will be sad ones.' };
  if (teams >= 4) return { title: 'The Journeyman King', line: 'He won wherever the two of you unpacked, and you unpacked a lot.' };
  if (t.points > g.points) return { title: 'The Iron Man', line: 'You kept him on the floor longer than anyone thought a body could last.' };
  if (t.legacy >= g.legacy - 10) return { title: 'The Parallel', line: 'A different road to nearly the same mountain top.' };
  return { title: 'What Might Have Been', line: 'A great career that the real one still looks down on.' };
}
