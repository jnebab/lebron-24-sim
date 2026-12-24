import { describe, expect, it } from 'vitest';
import { play, sensible } from './autoplay';
import { newGame } from './engine';
import { SHELF_CAP, addToShelf, careerId, emptyShelf, parseShelf, records, removeFromShelf, shelvable, summarize, type CareerSummary, type Shelf } from './shelf';
import { KEYS, backups, goBackTo, lastBackup, load, loadShelf, saveShelf, stashed, writeLive, type Store } from './vault';

const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n));
const entry = (n: number, over: Partial<CareerSummary> = {}): CareerSummary => ({
  id: `c${n}`,
  date: day(n).toISOString(),
  title: 't',
  legacy: n,
  rings: 0,
  finals: 0,
  mvps: 0,
  points: n,
  teams: ['Cleveland'],
  seasons: 24,
  finished: true,
  turningPoints: [],
  bestSeason: '',
  ...over,
});

/** A Storage with a size limit, counting keys and values. */
function memory(limit = Infinity): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => {
      const next = new Map(data).set(k, v);
      if ([...next].reduce((a, [key, val]) => a + key.length + val.length, 0) > limit) throw new Error('QuotaExceededError');
      data.set(k, v);
    },
  };
}

describe('the shelf', () => {
  it('summarises a finished career', () => {
    const s = play(2, 'history', sensible);
    const c = summarize(s, day(0));
    expect(c).toMatchObject({ id: '2-history', finished: true, seasons: 24, rings: s.history.filter((h) => h.playoff === 5).length });
    expect(c.title).not.toMatch(/Ended/);
    expect(c.teams[0]).toBe('Cleveland');
    expect(c.turningPoints.length).toBeLessThanOrEqual(5);
    expect(c.bestSeason).toMatch(/\d{4}–\d{2}/);
  });

  it('marks an abandoned one and knows what is worth keeping', () => {
    const s = newGame('lottery', 4);
    expect(shelvable(s)).toBe(false);
    expect(shelvable({ ...s, history: Array(3).fill(null) as never })).toBe(true);
    expect(summarize({ ...s, idx: 6 }, day(0))).toMatchObject({ finished: false, title: 'Ended in year 7' });
    expect(careerId(s)).toBe('4-lottery');
  });

  it('does not duplicate a career, or let an abandoned replay replace a finished one', () => {
    let shelf = addToShelf(emptyShelf(), entry(1));
    shelf = addToShelf(shelf, entry(1, { rings: 3 }));
    expect(shelf.careers).toHaveLength(1);
    expect(shelf.careers[0].rings).toBe(3);
    shelf = addToShelf(shelf, entry(1, { finished: false, rings: 0 }));
    expect(shelf.careers[0].rings).toBe(3);
  });

  it('keeps 40 and never drops the best', () => {
    let shelf: Shelf = addToShelf(emptyShelf(), entry(0, { legacy: 999 }));
    for (let n = 1; n <= 60; n++) shelf = addToShelf(shelf, entry(n));
    expect(shelf.careers).toHaveLength(SHELF_CAP);
    const ids = shelf.careers.map((c) => c.id);
    expect(ids).toContain('c0');
    expect(ids).toContain('c60');
    expect(ids).not.toContain('c1');
  });

  it('remembers a removal and reads the records', () => {
    const shelf = addToShelf(addToShelf(emptyShelf(), entry(1, { rings: 7, mvps: 2 })), entry(2, { points: 500, mvps: 6 }));
    expect(records(shelf.careers)).toEqual({ rings: 7, points: 500, mvps: 6 });
    expect(removeFromShelf(shelf, 'c1')).toMatchObject({ careers: [{ id: 'c2' }], removed: ['c1'] });
  });

  it('keeps corrupt data aside instead of losing it', () => {
    expect(parseShelf('{oops').corrupt).toBe(true);
    const store = memory();
    store.setItem(KEYS.careers, JSON.stringify({ careers: [entry(1), { id: 5 }] }));
    const shelf = loadShelf(store);
    expect(shelf.careers.map((c) => c.id)).toEqual(['c1']);
    saveShelf(store, addToShelf(shelf, entry(2)));
    expect(store.getItem(KEYS.badCareers)).toContain('"id":5');
    store.setItem(KEYS.careers, '{cut');
    saveShelf(store, emptyShelf());
    expect(store.getItem(`${KEYS.badCareers}.2`)).toBe('{cut');
  });
});

describe('what is kept on the device', () => {
  const career = newGame('history', 9);
  const size = JSON.stringify(career).length;

  it('never removes or overwrites a save it cannot read', () => {
    for (const bad of ['{"version":6', '{"version":99}', '{"version":1}']) {
      const store = memory();
      store.setItem(KEYS.live, bad);
      expect(load(store)).toMatchObject({ state: null, blocked: false });
      expect(store.getItem(KEYS.live)).toBe(bad);
      writeLive(store, career);
      expect(stashed(store)).toEqual([bad]);
    }
    const store = memory();
    for (const bad of ['one', 'two', 'two']) {
      store.setItem(KEYS.live, bad);
      load(store);
    }
    expect(stashed(store)).toEqual(['one', 'two']);
  });

  it('blocks writing when there is no room for a copy', () => {
    const store = memory(150);
    store.setItem(KEYS.live, 'x'.repeat(90));
    expect(load(store).blocked).toBe(true);
  });

  it('backs up the start of each summer, and the one before', () => {
    const store = memory();
    const at = (idx: number, trust: number) => ({ ...career, idx, trust });
    writeLive(store, at(0, 50));
    writeLive(store, at(0, 60));
    expect(backups(store).map((b) => b.state.trust)).toEqual([50]);
    writeLive(store, at(1, 70));
    writeLive(store, { ...at(1, 71), phase: 'midseason' });
    expect(backups(store).map((b) => b.state.trust)).toEqual([70, 50]);
    expect(lastBackup(store)?.state.trust).toBe(70);
  });

  it('going back leaves nothing newer to bounce forward to', () => {
    const store = memory();
    for (const idx of [0, 1]) writeLive(store, { ...career, idx });
    // Summer 1 is broken: the newest backup is the live save itself, so the one offered is summer 0.
    const back = lastBackup(store)!;
    expect(back.state.idx).toBe(0);
    goBackTo(store, back);
    writeLive(store, back.state);
    expect(backups(store).map((b) => b.state.idx)).toEqual([0]);
    expect(lastBackup(store)).toBeNull();
  });

  it('drops the oldest backup first when the device is full, never the live save', () => {
    const store = memory(Math.round(size * 2.6));
    for (const idx of [0, 1, 2]) expect(writeLive(store, { ...career, idx })).toBe(true);
    expect(store.getItem(KEYS.prev2)).toBeNull();
    expect(JSON.parse(store.getItem(KEYS.live)!).idx).toBe(2);
    const tiny = memory(10);
    expect(writeLive(tiny, career)).toBe(false);
  });
});
