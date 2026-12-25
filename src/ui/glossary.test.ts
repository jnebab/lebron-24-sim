import { describe, expect, it } from 'vitest';
import { legsWord } from '../game/playoffs';
import { bodyLeft, bodyWord, lebronWord, ownerWord } from '../game/status';
import { BY_ID, ENTRIES, GROUPS, bandFor, ratingWord } from './glossary';

const words = (s: string) => s.trim().split(/\s+/).length;

describe('glossary', () => {
  it('has unique ids, a known group, and every required field', () => {
    const seen = new Set<string>();
    for (const e of ENTRIES) {
      expect(seen.has(e.id), `duplicate id ${e.id}`).toBe(false);
      seen.add(e.id);
      expect(
        GROUPS.some((g) => g.id === e.group),
        `${e.id}: unknown group ${e.group}`,
      ).toBe(true);
      for (const k of ['label', 'def', 'why', 'example'] as const) expect(e[k].trim().length, `${e.id}.${k}`).toBeGreaterThan(0);
      expect(e.moves.length, `${e.id}.moves`).toBeGreaterThanOrEqual(1);
      expect(e.moves.length, `${e.id}.moves`).toBeLessThanOrEqual(4);
      expect(Array.isArray(e.related), `${e.id}.related`).toBe(true);
    }
    expect(ENTRIES.length).toBeGreaterThanOrEqual(45);
  });

  it('keeps definitions to 20 words', () => {
    const long = ENTRIES.filter((e) => words(e.def) > 20).map((e) => `${e.id} (${words(e.def)} words): ${e.def}`);
    expect(long).toEqual([]);
  });

  it('resolves every related id and never relates a term to itself', () => {
    const bad: string[] = [];
    for (const e of ENTRIES)
      for (const r of e.related) if (!BY_ID[r] || r === e.id) bad.push(`${e.id} -> ${r}`);
    expect(bad).toEqual([]);
  });

  it('has sorted, usable scales', () => {
    for (const e of ENTRIES) {
      if (e.scale?.kind === 'range') {
        const los = e.scale.bands.map((b) => b.lo);
        expect([...los].sort((a, b) => a - b), `${e.id} bands out of order`).toEqual(los);
        for (const b of e.scale.bands) expect(b.word.length).toBeGreaterThan(0);
      }
      if (e.scale?.kind === 'list') expect(e.scale.items.length).toBeGreaterThan(1);
    }
  });

  it('gives each of the five meters a word for every value 0 to 100', () => {
    for (const id of ['trust', 'cast', 'assets', 'patience', 'wear']) for (let v = 0; v <= 100; v++) expect(ratingWord(id, v), `${id} ${v}`).toBeTruthy();
    expect(ratingWord('trust', 64)).toBe('fine');
    expect(ratingWord('trust', 65)).toBe('happy');
    expect(ratingWord('patience', 20)).toBe('hot seat');
    expect(ratingWord('patience', 21)).toBe('watching');
    // His body is shown the way up is good: 100 is fresh.
    expect(ratingWord('wear', bodyLeft(69))).toBe('worn');
    expect(ratingWord('wear', 100)).toBe('fresh');
    // The header and the glossary use one set of words.
    for (let v = 0; v <= 100; v++) {
      expect(ratingWord('trust', v)).toBe(lebronWord(v).word.toLowerCase());
      expect(ratingWord('patience', v)).toBe(ownerWord(v).word.toLowerCase());
      expect(ratingWord('wear', bodyLeft(v))).toBe(bodyWord(v).word.toLowerCase());
      expect(ratingWord('legs', v)).toBe(legsWord(v));
    }
    expect(ratingWord('cast', 65)).toBe('contender-level');
    expect(bandFor(BY_ID.fit, 1.04)?.word).toBe('fine');
  });

  it('knows every Term id used in src/ui', () => {
    const sources = (import.meta as unknown as { glob: (p: string, o: object) => Record<string, string> }).glob('./*.tsx', { query: '?raw', import: 'default', eager: true });
    const used = new Set<string>();
    for (const src of Object.values(sources)) {
      for (const m of src.matchAll(/<Term\s+id="([a-z0-9]+)"/g)) used.add(m[1]);
      for (const m of src.matchAll(/\bterm: '([a-z0-9]+)'/g)) used.add(m[1]);
      const meters = src.match(/METER_TERM: Record<[^=]*= \{([^}]*)\}/);
      if (meters) for (const m of meters[1].matchAll(/: '([a-z0-9]+)'/g)) used.add(m[1]);
    }
    expect(Object.keys(sources).length).toBeGreaterThan(10);
    expect(used.size).toBeGreaterThan(20);
    for (const id of used) expect(BY_ID[id], `<Term id="${id}"> is not in the glossary`).toBeDefined();
  });
});
