import { describe, expect, it } from 'vitest';
import { PROFILES } from './profiles';
import type { StarProfile } from './profiles';
import { STARS } from './stars';

const GRADES: (keyof StarProfile)[] = ['shooting', 'creation', 'defence', 'rim', 'rebounding', 'durability', 'ballNeed'];

describe('star profiles', () => {
  it('covers every star and nobody else', () => {
    expect(Object.keys(PROFILES).sort()).toEqual(STARS.map((s) => s.id).sort());
  });

  it('uses integer grades from 1 to 10', () => {
    for (const [id, p] of Object.entries(PROFILES)) {
      for (const g of GRADES) {
        const v = p[g] as number;
        expect(Number.isInteger(v) && v >= 1 && v <= 10, `${id}.${g}=${v}`).toBe(true);
      }
    }
  });

  it('has short archetype labels', () => {
    for (const [id, p] of Object.entries(PROFILES)) {
      const words = p.archetype.trim().split(/\s+/).length;
      expect(words >= 2 && words <= 4, `${id}: ${p.archetype}`).toBe(true);
      expect(p.archetype.length, id).toBeLessThan(28);
    }
  });

  it('uses the scale: at least 5 distinct values per grade', () => {
    for (const g of GRADES) {
      const seen = new Set(Object.values(PROFILES).map((p) => p[g]));
      expect(seen.size, g).toBeGreaterThanOrEqual(5);
    }
  });
});
