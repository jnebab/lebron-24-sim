/**
 * Full careers recorded before the bench (named role players) existed: the bench
 * explains `depth`, it never changes it, so every career must still come out the
 * same, to the win. `RECORD=1 npx vitest run src/game/careers.snapshot.test.ts`
 * rewrites the snapshot (only do that for a deliberate balance change).
 */
import { describe, expect, it } from 'vitest';
import { first, firstDesk, firstOffice, frontOfficeDesk, play, randomDesk, savvy, savvyDesk, savvyOffice, scatter, scatterOffice, sensible, sensibleDesk, sensibleOffice, withOffice, type DeskPolicy, type Policy } from './autoplay';
import type { GameState } from './types';
import snapshot from './careers.snapshot.json';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

const POLICIES: [string, Policy, DeskPolicy | undefined][] = [
  ['first', first, withOffice(firstDesk, firstOffice)],
  ['scatter', scatter, withOffice(randomDesk, scatterOffice)],
  ['sensible', sensible, withOffice(sensibleDesk, sensibleOffice)],
  ['trade-savvy', savvy, withOffice(savvyDesk, savvyOffice)],
  ['front-office', savvy, frontOfficeDesk],
];
const RUNS: [number, 'history' | 'lottery'][] = [[1, 'history'], [2, 'history'], [3, 'lottery'], [4, 'history'], [5, 'lottery']];

/** Everything that decides a career's outcome, season by season (not the narrated news). */
function fingerprint(s: GameState): unknown {
  return {
    seasons: s.history.map((h) => [h.teamId, h.wins, h.games, h.points, h.playoff, h.champion, h.deltas.map((d) => `${d.key}${d.amount}`).join(' '), h.awards.mvp, h.awards.allNba]),
    end: { seed: s.seed, depth: s.depth, cast: s.cast, assets: s.assets, trust: s.trust, patience: s.patience, wear: s.wear, costars: s.costars.map((c) => c.id), stints: s.stints.map((x) => x.teamId) },
  };
}

describe('careers are unchanged by the bench', () => {
  it('matches the recorded outcomes for every policy', { timeout: 600_000 }, async () => {
    const out: Record<string, unknown> = {};
    for (const [name, policy, desk] of POLICIES) for (const [seed, mode] of RUNS) out[`${name}:${seed}:${mode}`] = fingerprint(play(seed, mode, policy, { desk }));
    if (env.RECORD) {
      const mod = 'node:fs';
      const fs = (await import(/* @vite-ignore */ mod)) as { writeFileSync: (u: URL, d: string) => void };
      fs.writeFileSync(new URL('./careers.snapshot.json', import.meta.url), JSON.stringify(out));
      return;
    }
    expect(JSON.parse(JSON.stringify(out))).toEqual(snapshot);
  });
});
