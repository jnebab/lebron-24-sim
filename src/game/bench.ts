/**
 * The bench: the unnamed role players behind `depth`.
 *
 * `depth` stays the engine's single source of truth. The bench only explains it:
 * after every change, the players' values add up to `Math.round(depth)` exactly.
 * Where the cause is known (a free-agency signing, a re-signed draft pick, a trade
 * that sends particular players) its identity is carried into the bench; where it
 * is not (a memo's "+3 cast"), a plausible player or upgrade is derived from a hash
 * of the career, the season and the cause. Nothing here reads or advances the save's
 * rng, and nothing in the engine reads the bench back, so no outcome changes.
 *
 * Role players are never named and never modelled on a real player.
 */
import { FIRST_YEAR, TEAMS, teamLabel } from './data';
import { hash } from './players';
import type { Pos } from './stars';
import type { BenchPlayer, GameState, Grades } from './types';

/** A role player's value never goes above this (beyond it he would be a co-star). */
export const VALUE_CAP = 12;
/** Wins per point of cast on the 82-game scale: teamRating's coefficient (engine.ts), up to a cast of 70. */
export const WINS_PER_POINT = 0.42;
/** Past this cast, each point is worth half as much (teamRating's diminishing returns). */
export const CAST_KNEE = 70;
/**
 * A typical bench in this game: the median depth over simulated careers (5 policies x 30 seeds,
 * every window), 24, with half of all benches between 17 and 30.
 */
export const TYPICAL_DEPTH = 24;

// ---------------------------------------------------------------------------
// Plain-language depth
// ---------------------------------------------------------------------------

/**
 * The rating word for a bench, on a fixed scale picked from that same distribution:
 * bare is the bottom tenth (under 12), thin the next fifth (12-19), solid the middle (20-29),
 * deep the top quarter (30-37) and elite the top twentieth (38+).
 */
export const DEPTH_SCALE: { min: number; word: string }[] = [
  { min: 38, word: 'Elite' },
  { min: 30, word: 'Deep' },
  { min: 20, word: 'Solid' },
  { min: 12, word: 'Thin' },
  { min: 0, word: 'Bare' },
];

export function depthWord(depth: number): string {
  return DEPTH_SCALE.find((x) => depth >= x.min)!.word;
}

/** Wins on the 82-game scale for a cast (teamRating's cast term). */
function castWins(cast: number): number {
  return Math.min(cast, CAST_KNEE) * WINS_PER_POINT + Math.max(0, cast - CAST_KNEE) * WINS_PER_POINT * 0.5;
}

/**
 * What the role players are worth in wins a season (82-game scale) over a bench of
 * minimum-salary fill-ins. With `cast`, the diminishing returns past a cast of 70 apply.
 */
export function depthWins(depth: number, cast?: number): number {
  if (cast === undefined) return depth * WINS_PER_POINT;
  return castWins(cast) - castWins(Math.max(0, cast - depth));
}

/** Rotation spots a bench of this depth fills (about 7-9 for a typical bench). */
export function slotsFor(depth: number): number {
  const d = Math.round(depth);
  if (d <= 0) return 0;
  return Math.min(d, Math.max(1, Math.min(10, Math.round(3 + d / 6))));
}

export interface DepthSummary {
  depth: number;
  word: string;
  players: number;
  wins: number;
  /** "Deep bench · 8 role players · worth about 13 wins a season" */
  line: string;
}

/** One summary used everywhere the game shows "Depth N". `players` defaults to the bench's own count (or the slots a depth fills). */
export function depthSummary(depth: number, opts: { players?: number; cast?: number } = {}): DepthSummary {
  const d = Math.round(depth);
  const word = depthWord(d);
  const players = opts.players ?? slotsFor(d);
  const wins = Math.round(depthWins(d, opts.cast));
  const line = `${word} bench · ${players} role ${players === 1 ? 'player' : 'players'} · worth about ${wins} ${wins === 1 ? 'win' : 'wins'} a season`;
  return { depth: d, word, players, wins, line };
}

// ---------------------------------------------------------------------------
// Archetypes and players
// ---------------------------------------------------------------------------

interface Arch {
  label: string;
  pos: Pos[];
  /** shooting, creation, defence, rim, rebounding, ballNeed */
  g: [number, number, number, number, number, number];
  minAge?: number;
}

export const ARCHETYPES: Arch[] = [
  { label: 'Spot-up shooter', pos: ['SG', 'SF'], g: [8, 3, 4, 2, 3, 2] },
  { label: '3-and-D wing', pos: ['SF', 'SG'], g: [7, 3, 7, 3, 4, 2] },
  { label: 'Backup point guard', pos: ['PG'], g: [6, 7, 4, 1, 3, 6] },
  { label: 'Energy big', pos: ['PF', 'C'], g: [3, 2, 6, 6, 8, 2] },
  { label: 'Rim protector', pos: ['C'], g: [2, 2, 6, 8, 8, 2] },
  { label: 'Stretch big', pos: ['PF', 'C'], g: [7, 3, 4, 5, 6, 3] },
  { label: 'Defensive stopper', pos: ['SG', 'SF'], g: [4, 3, 8, 3, 4, 2] },
  { label: 'Veteran leader', pos: ['SF', 'PF', 'PG'], g: [6, 5, 5, 3, 4, 3], minAge: 31 },
  { label: 'Scoring sixth man', pos: ['SG', 'PG'], g: [7, 7, 3, 1, 3, 7] },
  { label: 'Backup centre', pos: ['C'], g: [2, 2, 5, 7, 8, 2] },
  { label: 'Slashing wing', pos: ['SF', 'SG'], g: [4, 6, 5, 2, 4, 5] },
];

const clampG = (n: number) => Math.max(1, Math.min(10, Math.round(n)));

export interface NewPlayer {
  /** Hash key: anything that makes this player unique and reproducible */
  key: (string | number)[];
  idx: number;
  value: number;
  how: BenchPlayer['how'];
  /** An archetype from ARCHETYPES, or any label when `grades` are given */
  label?: string;
  age?: number;
  ageRange?: [number, number];
  pos?: Pos;
  grades?: Grades;
  from?: string;
  until?: number;
  tier?: BenchPlayer['tier'];
  id?: string;
  /** Archetypes to prefer (e.g. a contender sends veterans) */
  prefer?: string[];
}

/** A new role player, fully determined by `o.key` (and the other fields given). */
export function makePlayer(o: NewPlayer): BenchPlayer {
  const h = (x: string) => hash('bench', ...o.key, x);
  const pool = o.prefer?.length ? ARCHETYPES.filter((a) => o.prefer!.includes(a.label)) : ARCHETYPES;
  const arch = ARCHETYPES.find((a) => a.label === o.label) ?? (o.label && o.grades ? undefined : pool[Math.floor(h('arch') * pool.length)]);
  const label = o.label ?? arch!.label;
  const [lo, hi] = o.ageRange ?? (o.how === 'minimum' ? [24, 35] : o.how === 'traded' ? [25, 33] : [22, 33]);
  let age = o.age ?? lo + Math.floor(h('age') * (hi - lo + 1));
  if (o.age === undefined && arch?.minAge && age < arch.minAge) age = arch.minAge + Math.floor(h('vet') * 4);
  const value = Math.max(1, Math.min(VALUE_CAP, Math.round(o.value)));
  const lift = (value - 4) * 0.3;
  const noise = (k: string) => (h(k) - 0.5) * 2;
  const grades: Grades = o.grades
    ? { ...o.grades }
    : {
        shooting: clampG(arch!.g[0] + lift + noise('sh')),
        creation: clampG(arch!.g[1] + lift + noise('cr')),
        defence: clampG(arch!.g[2] + lift + noise('de')),
        rim: clampG(arch!.g[3] + lift * 0.5 + noise('ri')),
        rebounding: clampG(arch!.g[4] + lift * 0.5 + noise('re')),
        durability: clampG(5 + h('du') * 5 - Math.max(0, age - 32)),
        ballNeed: clampG(arch!.g[5] + noise('bn')),
      };
  const pos = o.pos ?? (arch ? arch.pos[Math.floor(h('pos') * arch.pos.length)] : 'SF');
  const tier = o.tier ?? (o.how === 'minimum' || value < 4 ? 'min' : 'mid');
  const years = tier === 'min' ? 1 + Math.floor(h('yrs') * 2) : 2 + Math.floor(h('yrs') * 3);
  const until = o.until ?? o.idx + (age >= 33 ? 1 : years) - 1;
  const id = o.id ?? `rp-${Math.floor(h('id') * 36 ** 6).toString(36)}`;
  return { id, archetype: label, pos, born: FIRST_YEAR + o.idx - age, value, grades, how: o.how, from: o.from, since: o.idx, until, tier };
}

export function benchAge(p: Pick<BenchPlayer, 'born'>, idx: number): number {
  return FIRST_YEAR + idx - p.born;
}

export function trendOf(p: Pick<BenchPlayer, 'born'>, idx: number): 'Rising' | 'Prime' | 'Fading' {
  const a = benchAge(p, idx);
  return a <= 25 ? 'Rising' : a >= 31 ? 'Fading' : 'Prime';
}

const lowerArch = (a: string) => (/^[0-9]/.test(a) ? a : a[0].toLowerCase() + a.slice(1));

/** "a 29-year-old 3-and-D wing" / "the 29-year-old 3-and-D wing" */
export function benchLabel(p: Pick<BenchPlayer, 'born' | 'archetype'>, idx: number, article: 'a' | 'the' | '' = 'the'): string {
  const age = benchAge(p, idx);
  const art = article === 'a' ? (/^(8|11|18)/.test(String(age)) ? 'an' : 'a') : article;
  return `${art ? `${art} ` : ''}${age}-year-old ${lowerArch(p.archetype)}`;
}

/** "The 3-and-D wing" without the age (for short lists). */
export function benchShort(p: Pick<BenchPlayer, 'archetype'>): string {
  return `the ${lowerArch(p.archetype)}`;
}

export const HOW_LABEL: Record<BenchPlayer['how'], string> = {
  drafted: 'Drafted by you',
  signed: 'Signed in free agency',
  traded: 'Traded for',
  original: 'Came with the team',
  minimum: 'Minimum signing',
};

export const TIER_WORD: Record<BenchPlayer['tier'], string> = { mid: 'Mid-level', min: 'Minimum', rookie: 'Rookie scale' };

export function sumBench(b: BenchPlayer[] | undefined): number {
  return (b ?? []).reduce((a, p) => a + p.value, 0);
}

/** Highest value first, then the older player. */
export function sortBench(b: BenchPlayer[], idx: number): BenchPlayer[] {
  return [...b].sort((x, y) => y.value - x.value || benchAge(y, idx) - benchAge(x, idx) || x.id.localeCompare(y.id));
}

function uniqueId(b: BenchPlayer[], p: BenchPlayer): BenchPlayer {
  let id = p.id;
  for (let k = 2; b.some((x) => x.id === id); k++) id = `${p.id}-${k}`;
  return id === p.id ? p : { ...p, id };
}

/** Split `total` depth points into `n` values (each at least 1, at most the cap), larger first, deterministically. */
function splitValues(total: number, n: number, key: (string | number)[]): number[] {
  if (n <= 0 || total <= 0) return [];
  const w = Array.from({ length: n }, (_, k) => n - k + 1 + hash('split', k, ...key) * 1.5);
  const sw = w.reduce((a, x) => a + x, 0);
  const base = w.map((x) => Math.min(VALUE_CAP, Math.max(1, Math.floor((total * x) / sw))));
  let left = total - base.reduce((a, x) => a + x, 0);
  // Largest remainder first, then trim overshoot from the biggest.
  const order = w.map((x, i) => ({ i, r: (total * x) / sw - Math.floor((total * x) / sw) })).sort((a, b) => b.r - a.r);
  for (let k = 0; left > 0; k++) {
    const i = order[k % n].i;
    if (base[i] < VALUE_CAP) {
      base[i]++;
      left--;
    } else if (base.every((x) => x >= VALUE_CAP)) break;
  }
  for (let k = 0; left < 0 && k < 1000; k++) {
    const i = base.indexOf(Math.max(...base));
    if (base[i] <= 1) break;
    base[i]--;
    left++;
  }
  return base.sort((a, b) => b - a);
}

/** A whole bench for a team he arrives at (or the 2003 roster): `depth` points over the slots it fills. */
export function freshBench(key: (string | number)[], depth: number, idx: number, how: BenchPlayer['how'] = 'original', from?: string): BenchPlayer[] {
  const d = Math.max(0, Math.round(depth));
  const n = slotsFor(d);
  const values = splitValues(d, n, key);
  const archs = [...ARCHETYPES].sort((a, b) => hash('fresh', ...key, a.label) - hash('fresh', ...key, b.label));
  const out: BenchPlayer[] = [];
  values.forEach((v, k) => {
    const p = makePlayer({ key: [...key, 'fresh', k], idx, value: v, how, label: archs[k % archs.length].label, from });
    out.push(uniqueId(out, p));
  });
  return out;
}

/** Pick bench players whose values add up to `amount` (exactly when possible, else the closest). Oldest first on ties. */
export function pickForAmount(b: BenchPlayer[], amount: number, idx: number): BenchPlayer[] {
  if (amount <= 0 || !b.length) return [];
  const order = [...b].sort((x, y) => benchAge(y, idx) - benchAge(x, idx) || x.value - y.value || x.id.localeCompare(y.id));
  const max = sumBench(order);
  const reach: (number[] | null)[] = Array(max + 1).fill(null);
  reach[0] = [];
  order.forEach((p, i) => {
    for (let s = max - p.value; s >= 0; s--) if (reach[s] && !reach[s + p.value]) reach[s + p.value] = [...reach[s]!, i];
  });
  let best = -1;
  for (let d = 0; d <= max; d++) {
    for (const s of [amount - d, amount + d]) if (s > 0 && s <= max && reach[s]) {
      best = s;
      break;
    }
    if (best >= 0) break;
  }
  return best < 0 ? [] : reach[best]!.map((i) => order[i]);
}

// ---------------------------------------------------------------------------
// Keeping the bench in step with depth
// ---------------------------------------------------------------------------

export type Cause = 'memo' | 'trade' | 'signing' | 'draft' | 'decay' | 'coach' | 'sync';

export interface ReconcileOpts {
  /** Hash key for any player it has to derive (the event id, the deal, ...) */
  key: string;
  cause?: Cause;
  /** How a derived newcomer arrived */
  how?: BenchPlayer['how'];
  /** Team a derived newcomer came from */
  from?: string;
  /** Log the change in `benchLog` (memo effects, which have no news line of their own) */
  log?: boolean;
}

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const plural = (n: number, one: string, many: string) => `${NUM[n] ?? n} ${n === 1 ? one : many}`;

export function logBench(s: GameState, text: string): void {
  s.benchLog = [...(s.benchLog ?? []), { idx: s.idx, text }].slice(-10);
}

/**
 * Make the bench add up to `depth` again, explaining the difference in bench terms:
 * a gain adds a fitting player (or improves the ones there, or upgrades the weakest when
 * the rotation is full); a loss removes or declines the right ones. Deterministic, never
 * touches the rng and never changes `depth`. Returns the lines describing what changed
 * (empty when nothing had to). Always replaces `s.bench` with a new array, never mutating
 * the old one, so states that share it (copies for previews) are safe.
 */
export function reconcileBench(s: GameState, o: ReconcileOpts): string[] {
  const target = Math.max(0, Math.round(s.depth));
  if (!Array.isArray(s.bench)) {
    // A state from before the bench: role players who came with the team.
    s.bench = freshBench([s.career, s.idx, 'repair', s.teamId], target, s.idx, 'original', s.teamId);
    return [];
  }
  const old = s.bench;
  let d = target - sumBench(old);
  if (d === 0) return [];
  const idx = s.idx;
  let b = old.map((p) => ({ ...p }));
  const lines: string[] = [];
  const improved = new Map<string, number>();
  const declined = new Map<string, number>();
  const key = (...k: (string | number)[]) => [s.career, idx, s.phase, o.key, ...k];
  let n = 0;
  while (d > 0) {
    n++;
    const room = b.length < Math.max(1, slotsFor(target));
    const under = b.filter((p) => p.value < VALUE_CAP);
    if (b.length === 0 || (room && d >= 2) || under.length === 0) {
      const v = Math.min(d, VALUE_CAP);
      const how = o.how ?? (v >= 4 ? 'signed' : 'minimum');
      const p = uniqueId(b, makePlayer({ key: key('add', n, b.length), idx, value: v, how, from: o.from }));
      b.push(p);
      d -= v;
      lines.push(`${cap(benchLabel(p, idx, 'a'))} joined the bench (+${v})`);
      continue;
    }
    const weakest = [...b].sort((x, y) => x.value - y.value || benchAge(y, idx) - benchAge(x, idx))[0];
    if (!room && d >= 3 && weakest.value + d <= VALUE_CAP) {
      const p = uniqueId(b, makePlayer({ key: key('up', n, weakest.id), idx, value: weakest.value + d, how: o.how ?? 'signed', from: o.from }));
      b = [...b.filter((x) => x.id !== weakest.id), p];
      lines.push(`${cap(benchLabel(p, idx, 'a'))} replaced ${benchLabel(weakest, idx)} (+${d})`);
      d = 0;
      continue;
    }
    // Improve: the youngest player with room to grow takes a step forward.
    const p = [...under].sort((x, y) => benchAge(x, idx) - benchAge(y, idx) || x.value - y.value || x.id.localeCompare(y.id))[0];
    p.value += 1;
    d -= 1;
    improved.set(p.id, (improved.get(p.id) ?? 0) + 1);
  }
  let loss = -d;
  for (let guard = 0; loss > 0 && b.length && guard < 500; guard++) {
    const byAge = [...b].sort((x, y) => benchAge(y, idx) - benchAge(x, idx) || x.value - y.value || x.id.localeCompare(y.id));
    const fits = byAge.filter((p) => p.value <= loss).sort((x, y) => y.value - x.value);
    if (loss >= 3 && fits.length) {
      const p = fits[0];
      b = b.filter((x) => x.id !== p.id);
      loss -= p.value;
      lines.push(`${cap(benchLabel(p, idx))} left the rotation (−${p.value})`);
      continue;
    }
    const big = byAge.find((p) => p.value > loss);
    if (big) {
      big.value -= loss;
      declined.set(big.id, (declined.get(big.id) ?? 0) + loss);
      loss = 0;
    } else {
      const p = fits[0];
      b = b.filter((x) => x.id !== p.id);
      loss -= p.value;
      lines.push(`${cap(benchLabel(p, idx))} left the rotation (−${p.value})`);
    }
  }
  for (const [id, k] of improved) {
    const p = b.find((x) => x.id === id);
    if (p) lines.push(`${cap(benchLabel(p, idx))} took a step forward (+${k})`);
  }
  for (const [id, k] of declined) {
    const p = b.find((x) => x.id === id);
    if (p) lines.push(`${cap(benchLabel(p, idx))} lost a step (−${k})`);
  }
  s.bench = b;
  if (o.log && lines.length) logBench(s, `${lines.join('; ')}.`);
  return lines;
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Add players to the bench (a signing, a trade), then square up with depth. */
export function benchAdd(s: GameState, players: BenchPlayer[], o: ReconcileOpts): void {
  const b = [...(s.bench ?? [])];
  for (const p of players) b.push(uniqueId(b, p));
  s.bench = b;
  reconcileBench(s, o);
}

/** Take players off the bench (a trade, a sale), then square up with depth. */
export function benchRemove(s: GameState, ids: string[], o: ReconcileOpts): void {
  s.bench = (s.bench ?? []).filter((p) => !ids.includes(p.id));
  reconcileBench(s, o);
}

/** Players coming back in a deal: `total` depth points in one to three players from `from`. */
export function incomingPlayers(key: (string | number)[], total: number, idx: number, from: string | undefined, ageRange: [number, number] = [25, 33]): BenchPlayer[] {
  const t = Math.max(0, Math.round(total));
  if (!t) return [];
  const n = Math.min(3, Math.max(1, Math.ceil(t / 7)));
  const out: BenchPlayer[] = [];
  splitValues(t, n, [...key, 'in']).forEach((v, k) => out.push(uniqueId(out, makePlayer({ key: [...key, 'in', k], idx, value: v, how: 'traded', from, ageRange }))));
  return out;
}

/**
 * Lose `amount` depth, naming who went (coach poaching, a sale of points): removal first,
 * the rest as a decline. Returns "the 3-and-D wing and the backup centre".
 */
export function benchLose(s: GameState, amount: number, key: string): string {
  // Only as many players as the amount covers; the rest is reconciled as a decline.
  let left = amount;
  const out: BenchPlayer[] = [];
  for (const p of pickForAmount(s.bench ?? [], amount, s.idx))
    if (p.value <= left) {
      out.push(p);
      left -= p.value;
    }
  s.bench = (s.bench ?? []).filter((p) => !out.some((x) => x.id === p.id));
  reconcileBench(s, { key, cause: 'coach' });
  return joinNames(out.map((p) => benchLabel(p, s.idx)));
}

export function joinNames(list: string[]): string {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

// ---------------------------------------------------------------------------
// The season's end: ageing and departures
// ---------------------------------------------------------------------------

/**
 * The yearly decay in bench terms (mutates the draft state; call after `depth` has
 * decayed): expiring and old players leave (a title means they got paid elsewhere),
 * the rest re-sign; young players gain a point with age while veterans lose one;
 * whatever is left of the drop is age taking its toll. Pushes one summary line.
 */
export function benchSeasonEnd(s: GameState, before: number, level: number): void {
  const idx = s.idx;
  const after = Math.max(0, Math.round(s.depth));
  let L = Math.round(before) - after;
  let b = (s.bench ?? []).map((p) => ({ ...p }));
  const departed: string[] = [];
  const nextAge = (p: BenchPlayer) => benchAge(p, idx) + 1;
  const leaving = b
    .filter((p) => p.until <= idx || nextAge(p) >= 36)
    .sort((x, y) => nextAge(y) - nextAge(x) || x.value - y.value || x.id.localeCompare(y.id));
  const arrived: string[] = [];
  for (const p of leaving) {
    const why = nextAge(p) >= 36 ? 'retired' : level === 5 ? 'got paid elsewhere after the title' : p.value <= 2 ? 'was not re-signed' : 'signed elsewhere';
    if (L > 0 && p.value <= L) {
      b = b.filter((x) => x.id !== p.id);
      L -= p.value;
      departed.push(`${benchLabel(p, idx)} ${why}`);
    } else if (L > 0 && p.value - L <= 3) {
      // He goes, and a cheaper player on a minimum deal takes his spot: the bench loses the difference.
      const r = uniqueId(b, { ...makePlayer({ key: [s.career, idx, 'replace', p.id], idx, value: p.value - L, how: 'minimum', ageRange: [23, 33] }), since: idx + 1, until: idx + 1 + Math.floor(hash('mins', s.career, idx, p.id) * 2) });
      b = [...b.filter((x) => x.id !== p.id), r];
      L = 0;
      departed.push(`${benchLabel(p, idx)} ${why}`);
      arrived.push(benchLabel(r, idx + 1, 'a'));
    } else {
      // He re-signs: a short deal for a veteran, longer for anyone younger.
      const q = b.find((x) => x.id === p.id)!;
      q.until = idx + 1 + (nextAge(p) >= 32 ? 0 : Math.floor(hash('resign', s.career, idx, p.id) * 3));
      if (q.tier === 'rookie') q.tier = q.value >= 4 ? 'mid' : 'min';
    }
  }
  // Age: up to two young players gain a point while a veteran loses one (the total is unchanged).
  for (let k = 0; k < 2; k++) {
    const young = b.filter((p) => nextAge(p) <= 25 && p.value < VALUE_CAP).sort((x, y) => nextAge(x) - nextAge(y) || x.id.localeCompare(y.id))[k];
    const old = b.filter((p) => nextAge(p) >= 31 && p.value > 1).sort((x, y) => nextAge(y) - nextAge(x) || x.id.localeCompare(y.id))[0];
    if (!young || !old || young.id === old.id) break;
    young.value += 1;
    old.value -= 1;
  }
  // The rest of the drop: veterans slow down first, then everyone else.
  for (let guard = 0; L > 0 && guard < 500; guard++) {
    const can = b.filter((p) => p.value > 1).sort((x, y) => nextAge(y) - nextAge(x) || y.value - x.value || x.id.localeCompare(y.id));
    if (can.length) {
      can[0].value -= 1;
      L -= 1;
    } else if (b.length) {
      const p = [...b].sort((x, y) => nextAge(y) - nextAge(x))[0];
      b = b.filter((x) => x.id !== p.id);
      L -= p.value;
      departed.push(`${benchLabel(p, idx)} was released`);
    } else break;
  }
  s.bench = b;
  reconcileBench(s, { key: 'season-end', cause: 'decay' });
  if (Math.round(before) === after && !departed.length) return;
  const head = departed.length ? `${plural(departed.length, 'role player', 'role players')} moved on: ${departed.join(', ')}.` : 'No role player left, but age took its toll on the bench.';
  const fill = arrived.length ? ` In ${departed.length === 1 ? 'his' : 'their'} place: ${joinNames(arrived)} on ${arrived.length === 1 ? 'a minimum deal' : 'minimum deals'}.` : '';
  s.news.push(`${head}${fill} Bench ${Math.round(before)} → ${after}.`);
}

/** When he moves: the old bench stays behind and the new team's role players are waiting. */
export function benchForTeam(s: GameState, teamId: string, depth: number): void {
  const had = (s.bench ?? []).length;
  s.bench = freshBench([s.career, s.idx, 'team', teamId], depth, s.idx, 'original', teamId);
  if (had) logBench(s, `The old bench stayed behind; ${s.bench.length} role players came with the ${TEAMS[teamId] ? teamLabel(teamId, s.idx) : teamId}.`);
}

/** A version-6 save from before the bench: one that adds up to its current depth. */
export function repairBench(s: GameState): void {
  if (!Array.isArray(s.bench)) s.bench = freshBench([s.career, s.idx, 'repair', s.teamId], s.depth, s.idx, 'original', s.teamId);
  s.benchLog ??= [];
  reconcileBench(s, { key: 'repair', cause: 'sync' });
}

// ---------------------------------------------------------------------------
// The market: role players other teams will move this window
// ---------------------------------------------------------------------------

/**
 * Three to five role players on the market in a trade window, fixed for the window
 * (deterministic from the career and the window key). Values 2 to 8 depth points.
 */
export function benchMarket(s: GameState, windowKey: string): BenchPlayer[] {
  const h = (...k: (string | number)[]) => hash('market', s.career, windowKey, ...k);
  const n = 3 + Math.floor(h('n') * 3);
  const teams = Object.keys(TEAMS).filter((t) => t !== s.teamId).sort();
  const archs = [...ARCHETYPES].sort((a, b) => h('a', a.label) - h('a', b.label));
  const out: BenchPlayer[] = [];
  for (let k = 0; k < n; k++) {
    const value = 2 + Math.floor(h(k, 'value') * 7);
    const from = teams[Math.floor(h(k, 'team') * teams.length)];
    out.push(makePlayer({ key: ['market', s.career, windowKey, k], idx: s.idx, value, how: 'traded', from, label: archs[k].label, id: `mk-${windowKey.replace(':', '-')}-${k}` }));
  }
  return out.sort((a, b) => b.value - a.value);
}
