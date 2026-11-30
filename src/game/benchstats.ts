/**
 * The bench as the scouting cards see it: a role player described for the player
 * model (players.ts), his model stat line, his fit beside LeBron and the co-stars,
 * and which of the team's needs he covers. Read-only and presentation only: none of
 * this feeds back into the cast (a role player counts at face value).
 *
 * Every number is the game's model estimate for this timeline, not a real statistic.
 */
import { benchAge, depthSummary, sortBench, trendOf, type DepthSummary } from './bench';
import { describeStar, fitFor, metrics, type Fit, type Metrics, type PlayerDesc } from './players';
import { ROLE_MINUTES, minutesPlan, readyProspects, roleOf } from './rotation';
import type { NeedKey } from './scouting';
import type { BenchPlayer, GameState } from './types';

const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** A role player as a plain description: a flat value curve at his value this season. */
export function benchDesc(p: BenchPlayer, idx: number): PlayerDesc {
  return {
    id: p.id,
    name: p.archetype,
    pos: p.pos,
    born: p.born,
    from: idx,
    to: idx,
    peak: p.value,
    first: Math.min(idx, p.since),
    profile: { ...p.grades, archetype: p.archetype },
  };
}

/** Starter minutes a co-star plays a night in the model. */
const STAR_MINUTES = 34;
const TEAM_MINUTES = 240;
const MAX_BENCH_MINUTES = 32;

/**
 * Minutes a night for each bench player: what LeBron, the co-stars (by role) and any
 * ready prospects leave of 240, shared by value.
 */
export function benchMinutes(s: GameState): Record<string, number> {
  const bench = s.bench ?? [];
  const lebron = minutesPlan(s).target;
  const stars = s.costars.reduce((a, c) => a + STAR_MINUTES * ROLE_MINUTES[roleOf(s, c.id)], 0);
  const kids = readyProspects(s).reduce((a, id) => a + STAR_MINUTES * ROLE_MINUTES[roleOf(s, id)] * 0.6, 0);
  let left = Math.max(0, TEAM_MINUTES - lebron - stars - kids);
  const out: Record<string, number> = {};
  let open = [...bench];
  // Share by weight, capping anyone at a starter's load, and hand the excess to the rest.
  for (let guard = 0; open.length && left > 0.5 && guard < 10; guard++) {
    const w = open.reduce((a, p) => a + p.value + 2, 0);
    const next: BenchPlayer[] = [];
    let used = 0;
    for (const p of open) {
      const want = (left * (p.value + 2)) / w;
      const have = out[p.id] ?? 0;
      const give = Math.min(want, MAX_BENCH_MINUTES - have);
      out[p.id] = have + give;
      used += give;
      if (out[p.id] < MAX_BENCH_MINUTES - 0.01) next.push(p);
    }
    left -= used;
    open = next;
  }
  for (const p of bench) out[p.id] = Math.round(out[p.id] ?? 0);
  return out;
}

export interface BenchLine {
  minutes: number;
  points: number;
  rebounds: number;
  assists: number;
  /** Three-point percentage for a shooter (shooting 6 or better), else null */
  three: number | null;
  /** A word for his defence */
  defence: string;
  metrics: Metrics;
}

export function defenceWord(p: BenchPlayer): string {
  const d = p.grades.defence + p.grades.rim * 0.4;
  return d >= 10 ? 'Anchor' : d >= 8 ? 'Plus defender' : d >= 6 ? 'Holds his own' : 'A target';
}

/** His model line for this season: minutes from the rotation, the box score from his grades and value. */
export function benchLine(s: GameState, p: BenchPlayer, minutes = benchMinutes(s)[p.id] ?? 0): BenchLine {
  const g = p.grades;
  const per36 = (x: number) => r1((x * minutes) / 36);
  return {
    minutes,
    points: per36(4 + g.creation * 0.8 + g.shooting * 0.4 + p.value * 0.4),
    rebounds: per36(1.5 + g.rebounding * 0.85 + g.rim * 0.15),
    assists: per36(0.5 + g.creation * 0.7 + g.ballNeed * 0.15),
    three: g.shooting >= 6 ? r1(clamp(29 + g.shooting * 1.1 + p.value * 0.25, 30, 44)) : null,
    defence: defenceWord(p),
    metrics: metrics(benchDesc(p, s.idx), s.idx),
  };
}

/** His fit beside LeBron and the co-stars, for display: the bench counts at face value in the cast. */
export function benchFit(s: GameState, p: BenchPlayer): Fit {
  return fitFor(benchDesc(p, s.idx), s.costars.map((c) => describeStar(c.id)), s.idx);
}

/** Which of the needs report's columns he covers (a grade of 7 or better; 6 for creation). */
export function benchCovers(p: BenchPlayer): NeedKey[] {
  const out: NeedKey[] = [];
  if (p.grades.shooting >= 7) out.push('spacing');
  if (p.grades.creation >= 6) out.push('creation');
  if (p.grades.defence >= 7) out.push('defence');
  if (p.grades.rim >= 7) out.push('rim');
  return out;
}

export const NEED_WORD: Record<NeedKey, string> = { spacing: 'spacing', creation: 'creation', defence: 'defence', rim: 'rim protection', depth: 'depth' };

/** The bench's headline: the shared depth summary with the bench's own count and the cast's diminishing returns. */
export function benchSummary(s: GameState): DepthSummary {
  return depthSummary(s.depth, { players: (s.bench ?? []).length, cast: s.cast });
}

/** Bench players by the need they cover ("spacing: the spot-up shooter, the stretch big"). */
export function coverage(s: GameState): { key: NeedKey; players: BenchPlayer[] }[] {
  const b = sortBench(s.bench ?? [], s.idx);
  return (['spacing', 'creation', 'defence', 'rim'] as NeedKey[]).map((key) => ({ key, players: b.filter((p) => benchCovers(p).includes(key)) }));
}

/** His best grade, for one-line summaries ("shooting 8"). */
export function keySkill(p: BenchPlayer): string {
  const keys = ['shooting', 'creation', 'defence', 'rim', 'rebounding'] as const;
  const k = [...keys].sort((a, b) => p.grades[b] - p.grades[a])[0];
  return `${k === 'rim' ? 'rim protection' : k} ${p.grades[k]}`;
}

export { benchAge, trendOf };
