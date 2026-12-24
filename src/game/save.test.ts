import { describe, expect, it } from 'vitest';
import { frontOfficeDesk, play, savvy, sensible, sensibleDesk, sensibleOffice, withOffice } from './autoplay';
import { SAVE_VERSION, advance, newGame } from './engine';
import { MIGRATIONS, OLDEST_SAVE, describeSave, readSave } from './save';
import type { GameState } from './types';

const fresh = () => newGame('history', 11);
const read = (s: unknown) => readSave(JSON.stringify(s));
type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const broken = (change: (s: Loose) => void) => {
  const s = JSON.parse(JSON.stringify(fresh())) as Loose;
  change(s);
  return read(s);
};

describe('readSave', () => {
  it('reads a clean save unchanged', () => {
    const s = fresh();
    const r = read(s);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.repaired).toEqual([]);
    expect(r.state).toEqual(JSON.parse(JSON.stringify(s)));
  });

  it('accepts every state of whole careers (no false alarms)', { timeout: 120_000 }, () => {
    let states = 0;
    const onStep = (s: GameState) => {
      const r = read(s);
      expect(r, `${s.idx} ${s.phase} ${r.kind === 'damaged' ? r.reason : ''}`).toMatchObject({ kind: 'ok', repaired: [] });
      states++;
    };
    play(1, 'history', savvy, { desk: frontOfficeDesk, onStep });
    play(3, 'lottery', sensible, { desk: withOffice(sensibleDesk, sensibleOffice), onStep });
    expect(states).toBeGreaterThan(100);
  });

  it('tells a newer save from an old one', () => {
    expect(read({ ...fresh(), version: SAVE_VERSION + 1 })).toEqual({ kind: 'newer', version: SAVE_VERSION + 1 });
    expect(read({ ...fresh(), version: OLDEST_SAVE - 1 })).toEqual({ kind: 'old', version: OLDEST_SAVE - 1 });
  });

  it('calls bad text and the wrong shape damaged', () => {
    const raw = JSON.stringify(fresh());
    for (const text of [raw.slice(0, raw.length / 2), '', 'null', '[]', '"hello"', '{}', '{"version":"6"}', `{"version":${SAVE_VERSION}}`]) {
      expect(readSave(text).kind, text.slice(0, 40)).toBe('damaged');
    }
  });

  it.each<[string, (s: Loose) => void]>([
    ['an unknown message', (s) => (s.inbox[0].id = 'memo_from_the_future')],
    ['an unknown co-star', (s) => (s.costars = [{ id: 'nobody', since: 0 }])],
    ['a star id that is an object key', (s) => (s.costars = [{ id: 'constructor', since: 0 }])],
    ['an unknown team', (s) => (s.teamId = 'XYZ')],
    ['an unknown team for a star', (s) => (s.starTeams = { wade: 'XYZ' })],
    ['an unknown team in the stints', (s) => (s.stints = [{ teamId: 'XYZ', fromIdx: 0 }])],
    ['a season out of range', (s) => (s.idx = 24)],
    ['a meter that is not a number', (s) => (s.trust = 'high')],
    ['no phase', (s) => delete s.phase],
    ['no inbox', (s) => delete s.inbox],
    ['an unknown coaching system', (s) => (s.coach.system = 'triangle')],
  ])('calls %s damaged', (_, change) => {
    expect(broken(change).kind).toBe('damaged');
  });

  it('drops an unknown role player or news line and keeps the rest', () => {
    const r = broken((s) => {
      s.bench[0] = { id: 'x' };
      s.news = ['fine', { not: 'text' }];
    });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.repaired).toEqual(['a news line', 'a role player']);
    expect(r.state.news).toContain('fine');
    // The bench still adds up to depth.
    expect(r.state.bench.reduce((a, p) => a + p.value, 0)).toBe(Math.round(r.state.depth));
  });

  it('keeps fields it does not know, and a phase it does not know', () => {
    const r = broken((s) => {
      s.phase = 'playoffs';
      s.inbox = [];
      s.post = { round: 2 };
      s.history = [];
    });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.state.phase).toBe('playoffs');
    expect((r.state as unknown as Loose).post).toEqual({ round: 2 });
  });

  it('says old lines the way the screens do now: chips for picks and cap room, his body the way up is good', () => {
    const r = read({ ...fresh(), moves: ['Traded 25 picks & cap to New Jersey for Jason Kidd.', 'Sold the pick for 1 picks & cap.', 'On this plan he finishes the regular season at about 34 wear (from 30).', 'His minutes are the risk: 38 a night at 61 wear. Two fewer minutes costs about 1.2 wins and saves wear for the playoffs.'] });
    expect(r).toMatchObject({ kind: 'ok', repaired: [], state: { moves: ['Traded 25 chips to New Jersey for Jason Kidd.', 'Sold the pick for 1 chip.', 'On this plan his body finishes the regular season at about 66 (from 70).', 'His minutes are the risk: 38 a night with his body at 39. Two fewer minutes costs about 1.2 wins and saves his body for the playoffs.'] } });
  });

  it('fills in what an early version-6 save lacks', () => {
    const r = broken((s) => {
      for (const k of ['coach', 'staff', 'rotation', 'minutes', 'run', 'reports', 'owner', 'talks', 'bench']) delete s[k];
    });
    expect(r.kind).toBe('ok');
  });

  it('reads a later career and describes it', () => {
    let s = fresh();
    s = { ...s, inbox: [] };
    s = advance(advance(s));
    const r = read(s);
    expect(r.kind).toBe('ok');
    expect(describeSave(s)).toMatch(/^Cleveland Cavaliers, year 1 of 24, [01] titles?$/);
  });

  it('has a migration for every version since the oldest it can continue', () => {
    // Raising SAVE_VERSION without adding MIGRATIONS[previous] fails here.
    for (let v = OLDEST_SAVE; v < SAVE_VERSION; v++) expect(MIGRATIONS[v], `MIGRATIONS[${v}]`).toBeTypeOf('function');
    expect(OLDEST_SAVE).toBeLessThanOrEqual(SAVE_VERSION);
  });
});
