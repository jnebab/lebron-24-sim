/**
 * PLACEHOLDER — replaced at merge.
 *
 * The real scouting grades arrive from another branch with exactly this shape.
 * These rough values are derived from position only (plus a small stable nudge
 * per player) so the trade desk can be developed and tested. Nothing in the
 * game or its tests may depend on a specific value here.
 */
import { STARS, type Pos } from './stars';

/** Integer grades 1-10 at his peak; `archetype` is a short label. */
export interface StarProfile {
  shooting: number;
  creation: number;
  defence: number;
  rim: number;
  rebounding: number;
  durability: number;
  ballNeed: number;
  archetype: string;
}

const BY_POS: Record<Pos, StarProfile> = {
  PG: { shooting: 7, creation: 8, defence: 5, rim: 2, rebounding: 4, durability: 7, ballNeed: 8, archetype: 'Lead guard' },
  SG: { shooting: 7, creation: 6, defence: 5, rim: 2, rebounding: 4, durability: 7, ballNeed: 7, archetype: 'Scoring guard' },
  SF: { shooting: 6, creation: 6, defence: 6, rim: 3, rebounding: 5, durability: 7, ballNeed: 6, archetype: 'Two-way wing' },
  PF: { shooting: 5, creation: 4, defence: 6, rim: 6, rebounding: 7, durability: 7, ballNeed: 5, archetype: 'Forward' },
  C: { shooting: 3, creation: 3, defence: 6, rim: 8, rebounding: 8, durability: 6, ballNeed: 4, archetype: 'Rim protector' },
};

function nudge(id: string, key: string): number {
  let h = 2166136261;
  for (const ch of `${id}|${key}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 3) - 1;
}

const g = (n: number) => Math.max(1, Math.min(10, n));

export const PROFILES: Record<string, StarProfile> = Object.fromEntries(
  STARS.map((st) => {
    const b = BY_POS[st.pos];
    return [
      st.id,
      {
        shooting: g(b.shooting + nudge(st.id, 'sh')),
        creation: g(b.creation + nudge(st.id, 'cr')),
        defence: g(b.defence + nudge(st.id, 'de')),
        rim: g(b.rim + nudge(st.id, 'ri')),
        rebounding: g(b.rebounding + nudge(st.id, 're')),
        durability: g(b.durability + nudge(st.id, 'du')),
        ballNeed: g(b.ballNeed + nudge(st.id, 'bn')),
        archetype: b.archetype,
      },
    ];
  }),
);
