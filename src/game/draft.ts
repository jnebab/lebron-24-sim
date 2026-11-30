/**
 * The draft room: this summer's class (real future stars at about their real slot,
 * plus generated, unnamed prospects), your pick, scouting reports, pick trades and
 * the pick itself, and the prospects you drafted as they develop.
 *
 * How uncertainty works. Every prospect's true outcome (his peak value and grades)
 * is fixed when the class is generated, from the career seed and the draft year.
 * The card never shows it. It shows what the scouting department believes: a skill
 * range around a noisy reading of each grade, and a floor / likely / ceiling for his
 * value, from a reading that blends the consensus for his slot with the truth.
 * Scouting reports make the reading lean more on the truth and shrink its noise, so
 * the ranges narrow; the truth itself never changes. The true value is always inside
 * the floor-to-ceiling range at every level of scouting.
 *
 * Pure and deterministic: nothing here touches the save's rng. Transitions return a
 * new state (structuredClone); the helpers that take a draft state say so.
 */
import { benchAdd, benchLabel, incomingPlayers, joinNames, makePlayer } from './bench';
import { picksAndCap } from './prices';
import { FIRST_YEAR, SEASONS, TEAMS, actAt, teamLabel } from './data';
import { EVENTS } from './events';
import { ARRIVAL_MIN, MAX_COSTARS, addCostar, onRoster, placeStar, prospectDesc, rivalField, syncCast, walkTo } from './league';
import { ageOf, describeStar, fitFor, gradeNow, hash, metrics, newDeal, resignCost, type Fit, type Metrics, type PlayerDesc } from './players';
import type { StarProfile } from './profiles';
import { STARS, STAR_BY_ID, realTeam, starValue, type Pos } from './stars';
import { PREFS, marketContext, teamMode } from './trades';
import type { BenchPlayer, DraftRoom, GameState, Prospect } from './types';

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Picks in the first round. */
export const BOARD_SIZE = 30;
/** Prospects on the board: the first round's worth plus the best of the rest, so a late pick still has choices. */
export const CLASS_SIZE = 40;
/** Scouting reports the staff can write each summer before they cost picks & cap. */
export const FREE_REPORTS = 3;
/** Picks & cap per extra report (travel, workouts, private medicals). */
export const REPORT_COST = 2;
/** Reports per prospect: the second one reveals his ceiling band. */
export const MAX_REPORTS = 2;
/** Pick trades (up, down, sell) per summer. */
export const MAX_PICK_MOVES = 2;
/** A generated player who signs a second deal becomes a role player: this share of his value joins the depth. */
export const GRADUATE_SHARE = 0.7;

// ---------------------------------------------------------------------------
// Consensus and pick value
// ---------------------------------------------------------------------------

/** What the league expects a prospect taken at `rank` to peak at (cast value). */
export function expectedPeak(rank: number): number {
  return 3.5 + 11 * Math.exp(-(rank - 1) / 5.5);
}

/** What a pick is worth on the trade market, in picks & cap points. Same scale as the Trade Desk's prices. */
export function pickValue(slot: number): number {
  return Math.round((1.5 + 12.5 * Math.exp(-(slot - 1) / 6.5)) * 10) / 10;
}

// ---------------------------------------------------------------------------
// The class
// ---------------------------------------------------------------------------

export interface BoardEntry {
  id: string;
  /** A real star (STARS id), when he is one */
  star?: string;
  /** Consensus rank: where the league expects him to go */
  rank: number;
  /** The truth: his real curve and grades. Never shown directly. */
  desc: PlayerDesc;
  age: number;
  school: string;
  /** "A 19-year-old wing from the Big 12" (a real star: his name) */
  title: string;
  /** "Wing · 19 · Big 12" */
  short: string;
}

interface Archetype {
  label: string;
  pos: Pos;
  g: Omit<StarProfile, 'archetype' | 'durability'>;
}

const ARCHETYPES: Archetype[] = [
  { label: '3-and-D wing', pos: 'SF', g: { shooting: 7, creation: 4, defence: 7, rim: 2, rebounding: 4, ballNeed: 3 } },
  { label: 'Two-way wing', pos: 'SF', g: { shooting: 6, creation: 6, defence: 7, rim: 3, rebounding: 5, ballNeed: 5 } },
  { label: 'Shot-creating guard', pos: 'SG', g: { shooting: 7, creation: 8, defence: 4, rim: 1, rebounding: 3, ballNeed: 8 } },
  { label: 'Floor general', pos: 'PG', g: { shooting: 6, creation: 8, defence: 5, rim: 1, rebounding: 3, ballNeed: 7 } },
  { label: 'Stretch big', pos: 'PF', g: { shooting: 7, creation: 4, defence: 5, rim: 5, rebounding: 7, ballNeed: 3 } },
  { label: 'Rim-running big', pos: 'C', g: { shooting: 2, creation: 3, defence: 6, rim: 8, rebounding: 8, ballNeed: 3 } },
  { label: 'Athletic forward', pos: 'PF', g: { shooting: 4, creation: 5, defence: 6, rim: 5, rebounding: 7, ballNeed: 4 } },
  { label: 'Sharpshooter', pos: 'SG', g: { shooting: 9, creation: 4, defence: 4, rim: 1, rebounding: 3, ballNeed: 3 } },
  { label: 'Defensive stopper', pos: 'SF', g: { shooting: 4, creation: 3, defence: 8, rim: 4, rebounding: 5, ballNeed: 3 } },
  { label: 'Point forward', pos: 'SF', g: { shooting: 5, creation: 7, defence: 6, rim: 3, rebounding: 6, ballNeed: 6 } },
  { label: 'Post scorer', pos: 'C', g: { shooting: 3, creation: 6, defence: 5, rim: 6, rebounding: 8, ballNeed: 6 } },
];

const POS_WORD: Record<Pos, string> = { PG: 'point guard', SG: 'guard', SF: 'wing', PF: 'forward', C: 'centre' };

/** Where prospects come from, by era (no named schools: conferences, regions and leagues). */
function schools(idx: number): string[] {
  const list = ['the ACC', 'the Big East', 'the SEC', 'the Big Ten', 'the Big 12', 'a mid-major', 'Spain', 'France', 'Serbia'];
  if (idx <= 20) list.push('the Pac-12');
  if (idx <= 2) list.push('high school', 'high school');
  if (idx >= 15) list.push('Australia');
  if (idx >= 18 && idx <= 20) list.push('the G League');
  return list;
}

const cache = new Map<string, BoardEntry[]>();

/**
 * The draft class of the summer before season `idx`: 40 prospects in consensus
 * order. Real stars from STARS who were drafted that year sit at their real slot;
 * everyone else is generated from the career seed (so a class is the same every
 * time for the same career, and different between careers).
 */
export function draftClass(career: number, idx: number): BoardEntry[] {
  const key = `${career}:${idx}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const real = STARS.filter((st) => st.drafted?.idx === idx);
  const taken = new Set(real.map((st) => st.drafted!.slot));
  const out: BoardEntry[] = real.map((st) => {
    const desc = describeStar(st.id);
    const age = ageOf(desc, idx);
    return { id: st.id, star: st.id, rank: st.drafted!.slot, desc, age, school: '', title: st.name, short: `${st.pos} · ${age}` };
  });
  const places = schools(idx);
  for (let rank = 1; rank <= CLASS_SIZE; rank++) {
    if (taken.has(rank)) continue;
    const h = (k: string) => hash('dc', career, idx, rank, k);
    const arch = ARCHETYPES[Math.floor(h('arch') * ARCHETYPES.length)];
    const school = places[Math.floor(h('school') * places.length)];
    const hs = school === 'high school';
    const intl = ['Spain', 'France', 'Serbia', 'Australia'].includes(school);
    const age = hs ? 18 : intl ? 19 + Math.floor(h('age') * 3) : 19 + Math.floor(h('age') * (rank <= 10 ? 2 : 4));
    // True outcome: the consensus for his slot times a factor. Most land near it; some bust, some are steals.
    const u = h('fate');
    const f = u < 0.22 ? 0.25 + h('f') * 0.45 : u < 0.88 ? 0.7 + h('f') * 0.7 : 1.4 + h('f') * 1.0;
    const peak = Math.round(Math.min(20, expectedPeak(rank) * f));
    const ytp = Math.max(1, Math.min(4, 23 - age + Math.round(h('ytp') - 0.3)));
    const from = idx + ytp;
    const to = from + 2 + Math.floor(h('prime') * 4);
    const grade = (base: number, k: string) => Math.max(1, Math.min(10, base + Math.round((h(k) - 0.5) * 3)));
    const profile: StarProfile = {
      shooting: grade(arch.g.shooting, 'sh'),
      creation: grade(arch.g.creation, 'cr'),
      defence: grade(arch.g.defence, 'de'),
      rim: grade(arch.g.rim, 'ri'),
      rebounding: grade(arch.g.rebounding, 're'),
      durability: 3 + Math.floor(h('dur') * 7),
      ballNeed: grade(arch.g.ballNeed, 'bn'),
      archetype: arch.label,
    };
    const word = POS_WORD[arch.pos];
    const from2 = school === 'high school' ? 'a high school' : school;
    const title = school === 'high school' ? `An ${age}-year-old ${word} straight out of high school` : `A ${age}-year-old ${word} from ${from2}`;
    const place = school.replace(/^the /, '');
    out.push({
      id: `d${idx}-${rank}`,
      rank,
      age,
      school,
      title,
      short: `${word[0].toUpperCase()}${word.slice(1)} · ${age} · ${place[0].toUpperCase()}${place.slice(1)}`,
      desc: { id: `d${idx}-${rank}`, name: title, pos: arch.pos, born: FIRST_YEAR + idx - age, from, to, peak, first: idx, last: Math.min(SEASONS + 6, to + 3 + Math.floor(h('last') * 4)), profile },
    });
  }
  out.sort((a, b) => a.rank - b.rank);
  cache.set(key, out);
  return out;
}

export function hasDraft(idx: number): boolean {
  return idx >= 1 && idx < SEASONS;
}

/** The board for the current summer's draft room. */
export function board(s: GameState): BoardEntry[] {
  return hasDraft(s.idx) ? draftClass(s.career, s.idx) : [];
}

export function entryById(s: GameState, id: string): BoardEntry | undefined {
  return board(s).find((e) => e.id === id);
}

// ---------------------------------------------------------------------------
// Your pick and the order
// ---------------------------------------------------------------------------

const LOTTERY_JUMP = [0.4, 0.37, 0.34, 0.3, 0.26, 0.22, 0.18, 0.14, 0.11, 0.08, 0.06, 0.04, 0.03, 0.02];

/**
 * Where your own pick lands, from last season's record: a lottery for teams that
 * missed the playoffs (worse records get better odds of jumping into the top four),
 * and later picks the further you went. Deterministic from the career seed.
 */
export function ownSlot(s: GameState): { slot: number; note: string } {
  const last = s.history[s.history.length - 1];
  const h = (k: string) => hash('lottery', s.career, s.idx, k);
  if (!last || last.teamId !== s.teamId) {
    const slot = 8 + Math.floor(h('new') * 14);
    return { slot, note: `You inherit the ${TEAMS[s.teamId].name}' own pick, No. ${slot}.` };
  }
  const pct = last.wins / Math.max(1, last.wins + last.losses);
  if (last.playoff === 0) {
    const pre = Math.round(clamp(1 + ((pct - 0.25) / 0.25) * 13, 1, 14));
    const r = h('jump');
    if (r < LOTTERY_JUMP[pre - 1]) {
      const slot = 1 + Math.floor(h('slot') * Math.min(4, pre));
      if (slot < pre) return { slot, note: `Lottery luck: a ${last.wins}-win team had the No. ${pre} odds and jumped to No. ${slot}.` };
    }
    if (pre <= 10 && r > 0.75) {
      const slot = Math.min(14, pre + 1 + Math.floor(h('slide') * 2));
      return { slot, note: `Lottery night went badly: other teams jumped ahead, and the pick slid from No. ${pre} to No. ${slot}.` };
    }
    return { slot: pre, note: `A ${last.wins}-win season: the lottery held, and the pick is No. ${pre}.` };
  }
  const base = [0, 15, 21, 25, 28, 30][last.playoff];
  const span = [1, 6, 4, 3, 2, 1][last.playoff];
  const slot = base + Math.round(clamp(((pct - 0.5) / 0.25) * (span - 1), 0, span - 1));
  return { slot, note: last.playoff === 5 ? 'Champions pick last: No. 30.' : `A playoff team picks in the back half: No. ${slot}.` };
}

/** Who holds each pick (index 0 = No. 1): weakest teams first, your pick where your record put it, plus any trades. */
export function draftOwners(s: GameState): string[] {
  const room = s.draft;
  const mine = room?.ownSlot ?? ownSlot(s).slot;
  const others = rivalField(s, Math.max(0, s.idx - 1))
    .sort((a, b) => a.strength - b.strength || a.teamId.localeCompare(b.teamId))
    .map((r) => r.teamId);
  const out: string[] = [];
  let k = 0;
  for (let slot = 1; slot <= BOARD_SIZE; slot++) out.push(slot === mine ? s.teamId : others[k++]);
  for (const [slot, team] of Object.entries(room?.held ?? {})) out[Number(slot) - 1] = team;
  return out;
}

export interface DraftPick {
  slot: number;
  teamId: string;
  id: string;
  you: boolean;
}

/**
 * The draft as it will go. Other teams take a real star at his real slot (or as soon
 * as he is still there), otherwise the best prospect by consensus, give or take a
 * couple of places. Your pick is the one you made, or (for the projection) the best
 * prospect left by consensus.
 */
export function draftOrder(s: GameState): DraftPick[] {
  const entries = board(s);
  const owners = draftOwners(s);
  const left = new Set(entries.map((e) => e.id));
  const out: DraftPick[] = [];
  for (let slot = 1; slot <= BOARD_SIZE; slot++) {
    const teamId = owners[slot - 1];
    const you = teamId === s.teamId;
    const pool = entries.filter((e) => left.has(e.id));
    if (!pool.length) break;
    let pick: BoardEntry | undefined;
    if (you && s.draft?.took && left.has(s.draft.took)) pick = pool.find((e) => e.id === s.draft!.took);
    if (!pick) pick = pool.filter((e) => e.star && e.rank <= slot).sort((a, b) => a.rank - b.rank)[0];
    if (!pick) {
      let best = Infinity;
      for (const e of pool) {
        if (e.rank > slot + 6) continue;
        const score = e.rank + (hash('dpick', s.career, s.idx, slot, e.id) - 0.5) * 4;
        if (score < best) {
          best = score;
          pick = e;
        }
      }
      pick ??= pool[0];
    }
    left.delete(pick.id);
    out.push({ slot, teamId, id: pick.id, you });
  }
  return out;
}

/** Prospects still on the board when pick `slot` comes up. */
export function availableAt(s: GameState, slot: number): BoardEntry[] {
  const gone = new Set(draftOrder(s).filter((p) => p.slot < slot && !p.you).map((p) => p.id));
  return board(s).filter((e) => !gone.has(e.id) && e.id !== s.draft?.took);
}

/** Projected pick for every prospect (where he goes if nobody trades). */
export function projectedSlots(s: GameState): Record<string, number> {
  return Object.fromEntries(draftOrder(s).map((p) => [p.id, p.slot]));
}

// ---------------------------------------------------------------------------
// The room: open, status, close
// ---------------------------------------------------------------------------

/** Why the front office's summer rooms are closed, if they are (season under way, or a blocking memo). */
export function officeClosed(s: GameState): string | undefined {
  if (s.phase !== 'offseason') return 'The draft and free agency happen in the summer.';
  const blocking = s.inbox.find((i) => !i.resolved && EVENTS[i.id]?.blocking);
  if (blocking) return `Answer "${EVENTS[blocking.id].subject(s)}" in the inbox first.`;
  return undefined;
}

export interface DraftStatus {
  open: boolean;
  reason?: string;
  room: DraftRoom | null;
}

export function draftStatus(s: GameState): DraftStatus {
  const room = s.draft && s.draft.idx === s.idx && s.draft.teamId === s.teamId ? s.draft : null;
  if (s.idx === 0) return { open: false, reason: 'In 2003 your pick was LeBron James. The draft room opens next summer.', room };
  if (!room) return { open: false, reason: s.phase === 'offseason' ? 'There is no draft this summer.' : 'The draft is held in the summer.', room };
  const closed = officeClosed(s);
  if (closed) return { open: false, reason: closed, room };
  if (room.done) return { open: false, reason: room.took ? `You took ${nameOf(s, room.took)}. The draft is over.` : 'The draft is over.', room };
  return { open: true, room };
}

function nameOf(s: GameState, id: string): string {
  const e = entryById(s, id);
  return e ? (e.star ? e.title : `the ${lowerFirst(e.desc.profile.archetype)} (${e.short})`) : id;
}

/** Build this summer's draft room (mutates the draft state). Called at the start of every offseason and when he changes teams. */
export function openDraft(s: GameState): void {
  if (!hasDraft(s.idx)) {
    s.draft = null;
    return;
  }
  const own = ownSlot(s);
  const owed = s.picksOwed?.[String(s.idx)];
  s.draft = { idx: s.idx, teamId: s.teamId, slot: owed ? null : own.slot, ownSlot: own.slot, lottery: own.note, scouted: {}, reports: 0, moves: 0, took: null, done: false, held: owed ? { [own.slot]: owed } : {} };
  if (owed) {
    s.draft.lottery += ` It belongs to ${teamLabel(owed, s.idx)}, from the trade that moved it.`;
    finishDraft(s);
  }
}

/**
 * Hold the rest of the draft (mutates the draft state): every real star you did not
 * take follows history, except that a star whose real team is yours goes to the
 * team that took him in this timeline (he cannot be on your roster without being drafted).
 */
export function finishDraft(s: GameState): void {
  const room = s.draft;
  if (!room) return;
  room.done = true;
  const order = draftOrder(s);
  for (const e of board(s)) {
    if (!e.star || e.id === room.took || onRoster(s, e.star) || s.starTeams[e.star]) continue;
    const st = STAR_BY_ID[e.star];
    if (realTeam(st, st.first, s.teamId, true) !== s.teamId) continue;
    const at = order.find((p) => p.id === e.id && !p.you);
    const team = at?.teamId ?? walkTo(s, e.star);
    placeStar(s, e.star, team);
  }
}

/** The season starts: the scouting director makes any pick you left unmade (mutates the draft state). */
export function closeDraft(s: GameState): void {
  const room = s.draft;
  if (!room || room.idx !== s.idx || room.done) return;
  if (room.slot) {
    const best = bestAvailable(s);
    if (best) {
      takeInPlace(s, best, true);
      return;
    }
  }
  finishDraft(s);
}

// ---------------------------------------------------------------------------
// What the scouts believe
// ---------------------------------------------------------------------------

/** How much the reading leans on the truth, and how noisy it is, by number of reports. */
const LEAN = [0.4, 0.7, 0.92];
const NOISE = [0.45, 0.25, 0.1];
const GRADE_ERR = [2, 1.1, 0.4];
/** Prior over truth / consensus: most near 1, some busts, some steals, a few superstars. */
const F_MIN = 0.25;
const F_MAX = 5;
function prior(f: number): number {
  if (f < F_MIN || f > F_MAX) return 0;
  if (f < 0.7) return 0.22 / 0.45;
  if (f < 1.4) return 0.62 / 0.7;
  if (f < 2.4) return 0.12 / 1.0;
  return 0.04 / 2.6;
}

export type GradeKey = 'shooting' | 'creation' | 'defence' | 'rim' | 'rebounding';
export const GRADE_KEYS: GradeKey[] = ['shooting', 'creation', 'defence', 'rim', 'rebounding'];

export interface GradeRange {
  key: GradeKey;
  lo: number;
  hi: number;
  mid: number;
}

export interface ValueBand {
  idx: number;
  age: number;
  floor: number;
  likely: number;
  ceiling: number;
}

export interface ProspectView {
  entry: BoardEntry;
  level: number;
  grades: GradeRange[];
  /** The scouts' estimate as a description (likely peak, mid grades), for fit and metrics */
  est: PlayerDesc;
  peak: { floor: number; likely: number; ceiling: number };
  /** Floor / likely / ceiling for the next four seasons */
  years: ValueBand[];
  /** Chance he ends well short of his slot (peak under two-thirds of the consensus) */
  bust: number;
  /** Chance he ends well above it (half again the consensus or more) */
  steal: number;
  readiness: { label: string; share: number };
  /** null until a report covers his medical file */
  medical: string | null;
  /** null until the second report */
  ceilingBand: string | null;
  fit: Fit;
  metrics: Metrics;
  /** Value he adds over a four-year rookie deal (likely), and the deal */
  rookie: { through: number; value4: number };
  /** Where he is expected to go, and what that pick is worth */
  projected: number;
  pickPrice: number;
}

function reports(s: GameState, id: string): number {
  return s.draft && s.draft.idx === s.idx ? s.draft.scouted[id] ?? 0 : 0;
}

/** The noisy reading behind a card: deterministic per career and prospect. */
function reading(career: number, e: BoardEntry, level: number) {
  const E = Math.max(expectedPeak(e.rank), e.desc.peak / F_MAX);
  const f = Math.max(F_MIN, Math.min(F_MAX, e.desc.peak / E));
  const z = hash('zv', career, e.id) * 2 - 1;
  const w = LEAN[level];
  const err = NOISE[level];
  const L = E * f ** w * (1 + z * err);
  return { E, w, err, L };
}

function band(E: number, w: number, err: number, L: number) {
  const fLo = Math.max(F_MIN, (L / (E * (1 + err))) ** (1 / w));
  const fHi = Math.min(F_MAX, (L / (E * (1 - err))) ** (1 / w));
  // Posterior over f on a grid: prior times the density of this reading.
  const steps = 160;
  let total = 0;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const f = fLo + ((fHi - fLo) * i) / steps;
    const p = prior(f) / (E * f ** w);
    pts.push([f, p]);
    total += p;
  }
  let acc = 0;
  let median = Math.sqrt(fLo * fHi);
  for (const [f, p] of pts) {
    acc += p;
    if (acc >= total / 2) {
      median = f;
      break;
    }
  }
  const mass = (pred: (f: number) => boolean) => (total > 0 ? pts.filter(([f]) => pred(f)).reduce((a, [, p]) => a + p, 0) / total : 0);
  return { fLo, fHi, median, bust: mass((f) => f < 0.67), steal: mass((f) => f >= 1.5) };
}

const MEDICAL = ['a stress fracture in his foot', 'two knee surgeries in college', 'a recurring back problem', 'a history of ankle sprains'];

function ceilingLabel(peak: number): string {
  return peak >= 16 ? 'All-Star ceiling (16+)' : peak >= 10 ? 'Starter ceiling (10 to 15)' : peak >= 5 ? 'Rotation ceiling (5 to 9)' : 'Fringe ceiling (under 5)';
}

/** The scouting card for a prospect, at the number of reports you have on him (or `level`). */
export function prospectView(s: GameState, e: BoardEntry, level = reports(s, e.id), projected?: number): ProspectView {
  const { E, w, err, L } = reading(s.career, e, level);
  const b = band(E, w, err, L);
  const peakFloor = E * b.fLo;
  const peakCeil = E * b.fHi;
  const peakLikely = E * b.median;
  const curve = (peak: number) => ({ ...e.desc, peak });
  const grades: GradeRange[] = GRADE_KEYS.map((key) => {
    const t = e.desc.profile[key];
    const mid = clamp(t + (hash('zg', s.career, e.id, key) * 2 - 1) * GRADE_ERR[level], 1, 10);
    return { key, lo: Math.max(1, Math.floor(mid - GRADE_ERR[level])), hi: Math.min(10, Math.ceil(mid + GRADE_ERR[level])), mid: r1(mid) };
  });
  const known = level >= 1;
  const profile: StarProfile = { ...e.desc.profile, durability: known ? e.desc.profile.durability : 6 };
  for (const g of grades) profile[g.key] = Math.round(g.mid);
  const est: PlayerDesc = { ...e.desc, peak: Math.round(peakLikely), profile };
  const years: ValueBand[] = [0, 1, 2, 3].map((k) => {
    const at = s.idx + k;
    return { idx: at, age: ageOf(e.desc, at), floor: r1(starValue(curve(peakFloor), at)), likely: r1(starValue(curve(peakLikely), at)), ceiling: r1(starValue(curve(peakCeil), at)) };
  });
  const now = years[0].likely;
  const share = peakLikely > 0 ? now / peakLikely : 0;
  const readiness = { share, label: share >= 0.7 ? 'Ready to help now' : share >= 0.35 ? 'Helps in a year or two' : 'A project: about three years away' };
  const dur = e.desc.profile.durability;
  const medical = known ? (dur <= 4 ? `Medical flag: ${MEDICAL[Math.floor(hash('med', s.career, e.id) * MEDICAL.length)]}.` : 'Clean medical: no red flags.') : null;
  const others = s.costars.map((c) => describeStar(c.id));
  const proj = projected ?? projectedSlots(s)[e.id] ?? e.rank;
  return {
    entry: e,
    level,
    grades,
    est,
    peak: { floor: r1(peakFloor), likely: r1(peakLikely), ceiling: r1(peakCeil) },
    years,
    bust: Math.min(0.95, b.bust + (known && dur <= 4 ? 0.08 : 0)),
    steal: b.steal,
    readiness,
    medical,
    ceilingBand: level >= 2 ? ceilingLabel(e.desc.peak) : null,
    fit: fitFor(est, others, s.idx),
    metrics: metrics(est, Math.max(s.idx, e.desc.from)),
    rookie: { through: s.idx + 3, value4: r1(years.reduce((a, y) => a + y.likely, 0)) },
    projected: proj,
    pickPrice: pickValue(proj),
  };
}

/** The scouts' value of a prospect for a team like yours: likely value over his rookie deal, a little more for upside. */
export function valueScore(s: GameState, e: BoardEntry): number {
  const v = prospectView(s, e, reports(s, e.id), e.rank);
  return v.rookie.value4 + v.peak.likely * 0.5;
}

/** The best prospect left at your pick by the scouts' value (what the scouting director would take). */
export function bestAvailable(s: GameState, score: (e: BoardEntry) => number = (e) => valueScore(s, e)): BoardEntry | undefined {
  const slot = s.draft?.slot;
  if (!slot) return undefined;
  let best: BoardEntry | undefined;
  let top = -Infinity;
  for (const e of availableAt(s, slot)) {
    const v = score(e);
    if (v > top) {
      top = v;
      best = e;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

export interface DraftResult {
  state: GameState;
  ok: boolean;
  message: string;
}

const fail = (s: GameState, message: string): DraftResult => ({ state: s, ok: false, message });

export function reportCost(s: GameState): number {
  const used = s.draft && s.draft.idx === s.idx ? s.draft.reports : 0;
  return used < FREE_REPORTS ? 0 : REPORT_COST;
}

/** Commission a scouting report on a prospect: narrows his ranges, reveals his medical (first) and ceiling band (second). */
export function scout(prev: GameState, id: string): DraftResult {
  const st = draftStatus(prev);
  if (!st.open || !st.room) return fail(prev, st.reason ?? 'The draft room is closed.');
  const e = entryById(prev, id);
  if (!e) return fail(prev, 'Not in this draft.');
  const have = st.room.scouted[id] ?? 0;
  if (have >= MAX_REPORTS) return fail(prev, 'Your scouts have already seen everything there is to see.');
  const cost = reportCost(prev);
  if (cost > prev.assets) return fail(prev, `An extra report costs ${picksAndCap(cost)}; you have ${prev.assets}.`);
  const s = structuredClone(prev);
  s.assets = clamp(s.assets - cost);
  s.draft!.scouted[id] = have + 1;
  s.draft!.reports += 1;
  return { state: s, ok: true, message: `${have === 0 ? 'Report' : 'Second report'} on ${nameOf(s, id)} filed${cost ? ` for ${picksAndCap(cost)}` : ''}.` };
}

export interface PickEval {
  teamId: string;
  valid: boolean;
  problems: string[];
  ask: number;
  offered: number;
  accepted: boolean;
  reasons: string[];
  close?: string;
}

function futureFirstValue(s: GameState): { value: number; slot: number } {
  const slot = Math.max(6, Math.min(24, s.draft?.ownSlot ?? 15));
  return { value: r1(pickValue(slot) + 1), slot };
}

export function canTradeFuture(s: GameState): boolean {
  return s.idx + 1 < SEASONS && !s.picksOwed?.[String(s.idx + 1)];
}

/** Moving up to pick `target`: what the team holding it wants, and whether your package gets there. */
export function tradeUpEval(s: GameState, target: number, assets: number, future: boolean): PickEval {
  const st = draftStatus(s);
  const room = st.room;
  const problems: string[] = [];
  const slot = room?.slot ?? null;
  if (!st.open) problems.push(st.reason ?? 'The draft room is closed.');
  else if (!slot) problems.push('You do not have a pick in this draft.');
  else if (target >= slot) problems.push('Pick an earlier slot than yours.');
  if (room && room.moves >= MAX_PICK_MOVES) problems.push(`You have made ${MAX_PICK_MOVES} pick trades this summer.`);
  if (assets > s.assets) problems.push(`You have ${picksAndCap(s.assets)}, not ${assets}.`);
  if (future && !canTradeFuture(s)) problems.push('Next year\'s first is not yours to trade.');
  const owners = draftOwners(s);
  const teamId = owners[Math.max(0, target - 1)] ?? s.teamId;
  const ctx = marketContext(s);
  const mode = teamMode(s, teamId, ctx);
  const pref = PREFS[mode];
  const ask = slot ? Math.round((pickValue(target) - pickValue(slot)) * 1.2 + 1) : 0;
  const fut = futureFirstValue(s);
  const offered = Math.round(assets * pref.assets + (future ? fut.value * pref.assets : 0));
  const reasons: string[] = [];
  reasons.push(mode === 'rebuilding' ? `${teamLabel(teamId, s.idx)} are rebuilding: picks and cap room count for a little more.` : mode === 'contending' ? `${teamLabel(teamId, s.idx)} are contending: they would rather have help now, so picks count for a little less.` : `${teamLabel(teamId, s.idx)} price picks at face value.`);
  if (slot) reasons.push(`No. ${target} is worth about ${pickValue(target)} on the market and No. ${slot} about ${pickValue(slot)}: they want the difference and a premium for giving up the better pick.`);
  if (future) reasons.push(`Your next first is worth about ${fut.value} to a neutral team (projected around No. ${fut.slot}).`);
  const accepted = problems.length === 0 && offered >= ask;
  let close: string | undefined;
  if (!accepted && problems.length === 0) {
    const gap = ask - offered;
    const need = Math.ceil(gap / pref.assets);
    if (assets + need <= s.assets) close = `Add ${picksAndCap(need)} to get it done.`;
    else if (!future && canTradeFuture(s) && Math.ceil(Math.max(0, gap - fut.value * pref.assets) / pref.assets) + assets <= s.assets) close = `Add next year's first${gap - fut.value * pref.assets > 0 ? ` and ${picksAndCap(Math.ceil((gap - fut.value * pref.assets) / pref.assets))}` : ''} to get it done.`;
    else close = 'You do not have enough to move that far up.';
  }
  return { teamId, valid: problems.length === 0, problems, ask, offered, accepted, reasons, close };
}

function swapPick(s: GameState, from: number, to: number, partner: string): void {
  const room = s.draft!;
  room.held[String(to)] = s.teamId;
  room.held[String(from)] = partner;
  room.slot = to;
  room.moves += 1;
}

export function tradeUp(prev: GameState, target: number, assets: number, future: boolean): DraftResult {
  const ev = tradeUpEval(prev, target, assets, future);
  if (!ev.valid) return fail(prev, ev.problems[0]);
  if (!ev.accepted) return fail(prev, `${teamLabel(ev.teamId, prev.idx)} say no. ${ev.close ?? ''}`.trim());
  const s = structuredClone(prev);
  const from = s.draft!.slot!;
  swapPick(s, from, target, ev.teamId);
  s.assets = clamp(s.assets - assets);
  if (future) s.picksOwed[String(s.idx + 1)] = ev.teamId;
  const paid = [assets ? `${picksAndCap(assets)}` : '', future ? 'next year\'s first' : ''].filter(Boolean).join(' and ');
  const line = `Traded up from No. ${from} to No. ${target} with ${teamLabel(ev.teamId, s.idx)}, sending ${paid || 'nothing'}.`;
  s.news.push(line);
  return { state: s, ok: true, message: line };
}

export interface DownOffer {
  to: number;
  teamId: string;
  assets: number;
}

/** Teams behind you who would move up into your slot, and what they pay. */
export function tradeDownOffers(s: GameState): DownOffer[] {
  const room = draftStatus(s).room;
  const slot = room?.slot;
  if (!slot || room.done) return [];
  const owners = draftOwners(s);
  return [3, 6, 10]
    .map((d) => slot + d)
    .filter((to) => to <= BOARD_SIZE && owners[to - 1] !== s.teamId)
    .map((to) => ({ to, teamId: owners[to - 1], assets: Math.floor((pickValue(slot) - pickValue(to)) * 0.85) }))
    .filter((o) => o.assets >= 1);
}

export function tradeDown(prev: GameState, to: number): DraftResult {
  const st = draftStatus(prev);
  if (!st.open || !st.room?.slot) return fail(prev, st.reason ?? 'You do not have a pick to move.');
  if (st.room.moves >= MAX_PICK_MOVES) return fail(prev, `You have made ${MAX_PICK_MOVES} pick trades this summer.`);
  const offer = tradeDownOffers(prev).find((o) => o.to === to);
  if (!offer) return fail(prev, 'Nobody is offering that.');
  const s = structuredClone(prev);
  const from = s.draft!.slot!;
  swapPick(s, from, to, offer.teamId);
  s.assets = clamp(s.assets + offer.assets);
  const line = `Traded down from No. ${from} to No. ${to} with ${teamLabel(offer.teamId, s.idx)} for ${picksAndCap(offer.assets)}.`;
  s.news.push(line);
  return { state: s, ok: true, message: line };
}

export interface PickSale {
  kind: 'assets' | 'depth';
  teamId: string;
  amount: number;
  pitch: string;
}

/** Selling the pick outright (picks & cap back) or for a rotation veteran now (depth). */
export function pickSales(s: GameState): PickSale[] {
  const room = draftStatus(s).room;
  const slot = room?.slot;
  if (!slot || room.done) return [];
  const ctx = marketContext(s);
  const others = Object.keys(TEAMS).filter((t) => t !== s.teamId);
  const pickTeam = (mode: string, k: string) => {
    const list = others.filter((t) => teamMode(s, t, ctx) === mode);
    const pool = list.length ? list : others;
    return pool[Math.floor(hash('sale', s.career, s.idx, k) * pool.length)];
  };
  const pv = pickValue(slot);
  const buyer = pickTeam('rebuilding', 'assets');
  const vets = pickTeam('contending', 'depth');
  return [
    { kind: 'assets', teamId: buyer, amount: Math.max(1, Math.floor(pv * 0.8)), pitch: `${teamLabel(buyer, s.idx)} are rebuilding and want another first: they pay in future picks and cap room.` },
    { kind: 'depth', teamId: vets, amount: Math.max(1, Math.round(pv * 0.5)), pitch: `${teamLabel(vets, s.idx)} are contending and will send rotation veterans for a cheap rookie.` },
  ];
}

export function sellPick(prev: GameState, kind: 'assets' | 'depth'): DraftResult {
  const st = draftStatus(prev);
  if (!st.open || !st.room?.slot) return fail(prev, st.reason ?? 'You do not have a pick to sell.');
  if (st.room.moves >= MAX_PICK_MOVES) return fail(prev, `You have made ${MAX_PICK_MOVES} pick trades this summer.`);
  const sale = pickSales(prev).find((x) => x.kind === kind)!;
  const s = structuredClone(prev);
  const slot = s.draft!.slot!;
  s.draft!.held[String(slot)] = sale.teamId;
  s.draft!.slot = null;
  s.draft!.moves += 1;
  const r = draftReaction(prev, kind === 'assets' ? 'sell' : 'depth');
  s.trust = clamp(s.trust + r.trust);
  s.patience = clamp(s.patience + r.patience);
  let line: string;
  if (kind === 'assets') {
    s.assets = clamp(s.assets + sale.amount);
    line = `Sold the No. ${slot} pick to ${teamLabel(sale.teamId, s.idx)} for ${picksAndCap(sale.amount)}.`;
  } else {
    const was = s.depth;
    s.depth = clamp(s.depth + sale.amount);
    const got = incomingPlayers([s.career, s.idx, 'pick', slot], Math.round(s.depth) - Math.round(was), s.idx, sale.teamId, [29, 34]);
    benchAdd(s, got, { key: `pick:${slot}`, cause: 'draft', how: 'traded', from: sale.teamId });
    line = `Traded the No. ${slot} pick to ${teamLabel(sale.teamId, s.idx)} for ${sale.amount} depth in rotation veterans${got.length ? `: ${joinNames(got.map((p) => benchLabel(p, s.idx, 'a')))}` : ''}.`;
  }
  s.news.push(line);
  finishDraft(s);
  syncCast(s);
  return { state: s, ok: true, message: line };
}

export interface DraftReaction {
  trust: number;
  trustWhy: string[];
  patience: number;
  patienceWhy: string[];
}

/** How LeBron and the owner take a draft-night decision (narrated, not quoted). */
export function draftReaction(s: GameState, what: BoardEntry | 'sell' | 'depth'): DraftReaction {
  const act = actAt(s.idx).n;
  const r: DraftReaction = { trust: 0, trustWhy: [], patience: 0, patienceWhy: [] };
  if (what === 'depth') {
    if (act === 2 || act === 3) {
      r.trust = 2;
      r.trustWhy.push('In a title window he would rather have a veteran who helps now than a rookie who might in three years.');
    }
    return r;
  }
  if (what === 'sell') {
    r.patience = 1;
    r.patienceWhy.push('No rookie salary on the books, and more flexibility: the owner likes it.');
    return r;
  }
  const v = prospectView(s, what);
  const now = v.years[0].likely;
  if (act === 2 || act === 3) {
    if (now < 4) {
      r.trust = -2;
      r.trustWhy.push(`In a title window he wanted help now; ${what.star ? what.title : 'a ' + what.age + '-year-old'} will take years to matter.`);
    } else if (now >= 7) {
      r.trust = 1;
      r.trustWhy.push('A rookie who can play right away: he likes that.');
    }
  } else if (act === 4 && now < 4) {
    r.trust = -1;
    r.trustWhy.push('He does not have years to wait for a prospect.');
  } else if (act === 1 && now >= 7) {
    r.trust = 1;
    r.trustWhy.push('Another young player who can run with him.');
  }
  r.patience = 2;
  r.patienceWhy.push('Four cheap years on the rookie scale: the owner loves a rookie contract.');
  return r;
}

/** Draft a prospect with your pick. */
export function draftPlayer(prev: GameState, id: string): DraftResult {
  const st = draftStatus(prev);
  if (!st.open || !st.room) return fail(prev, st.reason ?? 'The draft room is closed.');
  if (!st.room.slot) return fail(prev, 'You do not have a pick in this draft.');
  const e = availableAt(prev, st.room.slot).find((x) => x.id === id);
  if (!e) return fail(prev, 'He will be gone before your pick.');
  const s = structuredClone(prev);
  const line = takeInPlace(s, e, false);
  return { state: s, ok: true, message: line };
}

/** Make the pick (mutates the draft state). */
function takeInPlace(s: GameState, e: BoardEntry, auto: boolean): string {
  const room = s.draft!;
  const slot = room.slot!;
  const r = draftReaction(s, e);
  s.trust = clamp(s.trust + r.trust);
  s.patience = clamp(s.patience + r.patience);
  const deal = { start: s.idx, end: s.idx + 3, tier: 'mid' as const, rookie: true };
  const who = e.star ? e.title : `${e.title.replace(/^A /, 'a ').replace(/^An /, 'an ')} (${lowerFirst(e.desc.profile.archetype)})`;
  let line = `${auto ? 'The scouting director' : 'You'} drafted ${who} with the No. ${slot} pick.`;
  room.took = e.id;
  if (e.star && s.costars.length < MAX_COSTARS && starValue(STAR_BY_ID[e.star], s.idx) >= ARRIVAL_MIN) {
    s.contracts[e.star] = deal;
    addCostar(s, STAR_BY_ID[e.star], '');
    s.news.pop();
    line += ' He joins the rotation as a co-star from day one.';
  } else {
    const d = e.desc;
    s.prospects.push({ id: e.id, star: e.star, name: e.star ? e.title : `${d.profile.archetype} from ${e.school === 'high school' ? 'high school' : e.school}`, pos: d.pos, born: d.born ?? FIRST_YEAR + s.idx - e.age, from: d.from, to: d.to, peak: d.peak, first: d.first, last: d.last, profile: { ...d.profile }, drafted: s.idx, slot, deal });
    if (e.star) {
      s.contracts[e.star] = deal;
      placeStar(s, e.star, s.teamId);
    }
  }
  s.news.push(line);
  finishDraft(s);
  syncCast(s);
  return line;
}

const lowerFirst = (t: string) => t[0].toLowerCase() + t.slice(1);
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

/** How a drafted player is named mid-sentence: a real star by name, anyone else as "the defensive stopper from the Pac-12". */
export function mention(p: Prospect): string {
  return p.star ? p.name : `the ${lowerFirst(p.name)}`;
}

// ---------------------------------------------------------------------------
// Development
// ---------------------------------------------------------------------------

/** A prospect's description and his current value. */
export function prospectNow(p: Prospect, idx: number): { desc: PlayerDesc; value: number; yearsLeft: number } {
  const desc = prospectDesc(p);
  return { desc, value: starValue(desc, idx), yearsLeft: Math.max(0, p.deal.end - idx + 1) };
}

/** What it costs to re-sign a drafted player whose deal ran out. */
export function prospectResignCost(s: GameState, p: Prospect): number {
  return Math.max(1, resignCost(prospectDesc(p), s.idx, false) - 1);
}

/**
 * The summer's development step (mutates the draft state): retirements, drafted
 * stars who have grown into co-stars (when a slot is free), and rookie deals that
 * ran out (they wait on the free-agency board, or follow the default when it is closed).
 */
export function developProspects(s: GameState): void {
  const keep: Prospect[] = [];
  for (const p of s.prospects ?? []) {
    const { value } = prospectNow(p, s.idx);
    if (p.last !== undefined && s.idx > p.last) {
      s.news.push(`${cap(mention(p))} retired.`);
      if (p.star) placeStar(s, p.star, 'gone');
      continue;
    }
    keep.push(p);
    if (p.deal.end === s.idx - 1) {
      if (s.fa && s.fa.idx === s.idx && s.fa.teamId === s.teamId) s.fa.pending.push(p.id);
      continue;
    }
    if (p.star && value >= ARRIVAL_MIN && s.costars.length < MAX_COSTARS && p.deal.end >= s.idx) {
      keep.pop();
      delete s.starTeams[p.star];
      addCostar(s, STAR_BY_ID[p.star], `${p.name}, drafted in ${FIRST_YEAR + p.drafted}, has grown into a co-star.`);
      s.contracts[p.star] = p.deal;
    }
  }
  s.prospects = keep;
  syncCast(s);
}

/** A drafted player on his second deal, as a bench player: his own archetype, age, position and grades now. */
function graduate(s: GameState, p: Prospect, value: number): BenchPlayer {
  const d = prospectDesc(p);
  const g = (k: 'shooting' | 'creation' | 'defence' | 'rim' | 'rebounding' | 'durability' | 'ballNeed') => Math.max(1, Math.min(10, Math.round(gradeNow(d, k, s.idx))));
  const grades = { shooting: g('shooting'), creation: g('creation'), defence: g('defence'), rim: g('rim'), rebounding: g('rebounding'), durability: g('durability'), ballNeed: g('ballNeed') };
  return makePlayer({ key: [s.career, s.idx, 'grad', p.id], idx: s.idx, value, how: 'drafted', label: p.profile.archetype, age: ageOf(d, s.idx), pos: p.pos, grades, until: p.deal.end, tier: p.deal.tier === 'min' ? 'min' : 'mid', id: p.id });
}

/** Re-sign a drafted player whose deal ran out, or let him go (mutates the draft state). Returns true when he stays. */
export function resolveProspect(s: GameState, id: string, keep: boolean): boolean {
  const p = s.prospects.find((x) => x.id === id);
  if (s.fa) s.fa.pending = s.fa.pending.filter((x) => x !== id);
  if (!p) return false;
  const cost = prospectResignCost(s, p);
  if (keep && s.assets >= cost) {
    s.assets = clamp(s.assets - cost);
    const d = newDeal(prospectDesc(p), s.idx);
    p.deal = { start: s.idx, end: d.end, tier: d.tier };
    if (p.star) {
      s.contracts[p.star] = p.deal;
      s.news.push(`Re-signed ${mention(p)}, drafted in ${FIRST_YEAR + p.drafted}, for ${picksAndCap(cost)}.`);
    } else {
      // A generated player on his second deal is a full rotation player now: he joins the role players.
      const add = Math.round(prospectNow(p, s.idx).value * GRADUATE_SHARE);
      const was = s.depth;
      s.depth = clamp(s.depth + add);
      s.prospects = s.prospects.filter((x) => x.id !== id);
      // He joins the bench as himself: his archetype, age and grades.
      const v = Math.round(s.depth) - Math.round(was);
      if (v > 0) benchAdd(s, [graduate(s, p, v)], { key: `grad:${p.id}`, cause: 'draft', how: 'drafted' });
      s.news.push(`Re-signed ${mention(p)}, drafted in ${FIRST_YEAR + p.drafted}, for ${picksAndCap(cost)}: he joins the rotation for good (+${add} depth).`);
    }
    syncCast(s);
    return true;
  }
  s.prospects = s.prospects.filter((x) => x.id !== id);
  if (p.star) {
    const to = walkTo(s, p.star);
    placeStar(s, p.star, to);
    s.news.push(`${cap(mention(p))} left in restricted free agency and signed with ${teamLabel(to, s.idx)}.`);
  } else s.news.push(`${cap(mention(p))} left when his rookie deal ran out.`);
  syncCast(s);
  return false;
}
