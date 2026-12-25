/**
 * Balance report for the playoffs played by hand: `POST_BALANCE=1 npx vitest run src/game/playoffs.balance.test.ts`
 * (POST_N careers per variant, default 100; POST_OFFSET to start from another seed; POST_ONLY=name,name to pick variants).
 */
import { describe, it } from 'vitest';
import { badCoach, frontOfficeDesk, greedyCoach, neutralCoaching, play, savvy, sensible, sensibleCoach, sensibleDesk, sensibleOffice, withOffice, type DeskPolicy, type PlayoffPolicy, type Policy } from './autoplay';
import { yourTotals } from './engine';
import { NEUTRAL, callOptions, winChance } from './playoffs';
import type { GameState } from './types';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

interface Tally {
  games: number;
  won: number;
  expected: number;
  edge: number;
  late: number;
  wire: number;
  wireWon: number;
  legs: number;
  /** Per round: games, and games with a defence or offence option shown at +2% or better */
  rounds: [number, number][];
}

/** Wraps a policy to measure what it does, game by game. */
function watched(policy: PlayoffPolicy, t: Tally): PlayoffPolicy {
  return (s: GameState) => {
    const before = s.post!;
    const next = policy(s);
    if (before.stage === 'game') {
      // The chance on the calls he made, against neutral calls on the same legs.
      const p = winChance({ ...s, post: { ...before, calls: next.post!.calls } });
      t.games++;
      t.expected += p;
      t.edge += p - winChance(s, NEUTRAL);
      t.legs += before.legs;
      const round = t.rounds[before.series.round];
      round[0]++;
      if (callOptions(s).some((g) => g.key !== 'minutes' && g.options.some((o) => o.delta >= 2))) round[1]++;
      if (before.series.round === 3 || before.series.games.length >= 4) t.late++;
      if (next.post!.stage === 'shot') t.wire++;
    }
    if (next.post!.stage === 'result' && before.stage !== 'result' && next.post!.last!.won) {
      t.won++;
      if (next.post!.last!.wire) t.wireWon++;
    }
    return next;
  };
}

describe.runIf(env.POST_BALANCE)('playoff balance', () => {
  it('prints what coaching the playoffs is worth', { timeout: 3_600_000 }, () => {
    const N = Number(env.POST_N ?? 100);
    const from = Number(env.POST_OFFSET ?? 0);
    const only = env.POST_ONLY?.split(',');
    const variants: [string, Policy, DeskPolicy, PlayoffPolicy | undefined][] = [
      ['front-office:skip', savvy, frontOfficeDesk, undefined],
      ['front-office:neutral', savvy, frontOfficeDesk, neutralCoaching],
      ['front-office:sensible', savvy, frontOfficeDesk, sensibleCoach],
      ['front-office:greedy', savvy, frontOfficeDesk, greedyCoach],
      ['front-office:bad', savvy, frontOfficeDesk, badCoach],
      ['sensible:skip', sensible, withOffice(sensibleDesk, sensibleOffice), undefined],
      ['sensible:neutral', sensible, withOffice(sensibleDesk, sensibleOffice), neutralCoaching],
      ['sensible:sensible', sensible, withOffice(sensibleDesk, sensibleOffice), sensibleCoach],
      ['sensible:greedy', sensible, withOffice(sensibleDesk, sensibleOffice), greedyCoach],
      ['sensible:bad', sensible, withOffice(sensibleDesk, sensibleOffice), badCoach],
    ];
    for (const [name, policy, desk, playoffs] of variants) {
      if (only && !only.includes(name)) continue;
      const t: Tally = { games: 0, won: 0, expected: 0, edge: 0, late: 0, wire: 0, wireWon: 0, legs: 0, rounds: [0, 1, 2, 3].map(() => [0, 0]) };
      const runs = Array.from({ length: N }, (_, i) => play(from + i + 1, 'history', policy, { desk, playoffs: playoffs && watched(playoffs, t) }));
      const totals = runs.map(yourTotals);
      const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
      const k = Math.max(1, t.games);
      console.log(
        'POST',
        JSON.stringify({
          name,
          n: N,
          rings: +mean(totals.map((x) => x.rings)).toFixed(3),
          eight: totals.filter((x) => x.rings >= 8).length,
          max: Math.max(...totals.map((x) => x.rings)),
          finals: +mean(totals.map((x) => x.finals)).toFixed(2),
          playoffs: +mean(totals.map((x) => x.playoffs)).toFixed(1),
          wear: +mean(runs.map((r) => r.wear)).toFixed(1),
          ...(playoffs ? { games: +(t.games / N).toFixed(0), won: +(t.won / k).toFixed(3), expected: +(t.expected / k).toFixed(3), edge: +(t.edge / k).toFixed(4), wireShare: +(t.wire / Math.max(1, t.late)).toFixed(3), wireWon: +(t.wireWon / Math.max(1, t.wire)).toFixed(3), legs: +(t.legs / k).toFixed(0), rounds: t.rounds } : {}),
        }),
      );
    }
  });
});
