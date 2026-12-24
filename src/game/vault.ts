/**
 * What is kept on the device and how: the live save, two summer backups, anything that could not be read,
 * and the shelf. Works on any Storage-like object. The rule: nothing unreadable is removed or overwritten.
 */
import { careerId, emptyShelf, parseShelf, type Shelf } from './shelf';
import { readSave, type ReadResult } from './save';
import type { GameState } from './types';

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const KEYS = {
  live: 'twentyfour-seasons.save',
  /** The start of this summer, and the one before */
  prev: 'twentyfour-seasons.save.prev',
  prev2: 'twentyfour-seasons.save.prev2',
  /** Raw text of saves that could not be read (also .2, .3 ...) */
  unread: 'twentyfour-seasons.save.unread',
  careers: 'twentyfour-seasons.careers',
  badCareers: 'twentyfour-seasons.careers.unread',
} as const;

const SLOTS = 20;
const slot = (base: string, i: number) => (i ? `${base}.${i + 1}` : base);

function get(store: Store, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

/** Writes, making room by dropping the named backups (oldest first) if the device is full. */
function put(store: Store, key: string, value: string, spare: string[] = []): boolean {
  for (let i = 0; i <= spare.length; i++) {
    try {
      store.setItem(key, value);
      return true;
    } catch {
      if (i === spare.length) break;
      try {
        store.removeItem(spare[i]);
      } catch {
        break;
      }
    }
  }
  return false;
}

/** Keeps a raw text aside in a free slot. True when a copy is safely stored. */
export function stash(store: Store, raw: string, base: string = KEYS.unread): boolean {
  for (let i = 0; i < SLOTS; i++) {
    const there = get(store, slot(base, i));
    if (there === raw) return true;
    if (there === null) return put(store, slot(base, i), raw, [KEYS.prev2]);
  }
  return false;
}

/** Saves set aside, oldest first. */
export function stashed(store: Store): string[] {
  const out: string[] = [];
  for (let i = 0; i < SLOTS; i++) {
    const raw = get(store, slot(KEYS.unread, i));
    if (raw !== null) out.push(raw);
  }
  return out;
}

export interface Loaded {
  state: GameState | null;
  /** Why the live save was not opened */
  problem: Exclude<ReadResult, { kind: 'ok' }> | null;
  raw: string | null;
  /** The unreadable save could not be copied aside, so the live key must not be written */
  blocked: boolean;
}

export function load(store: Store): Loaded {
  const raw = get(store, KEYS.live);
  if (raw === null) return { state: null, problem: null, raw, blocked: false };
  const r = readSave(raw);
  if (r.kind === 'ok') return { state: r.state, problem: null, raw, blocked: false };
  return { state: null, problem: r, raw, blocked: !stash(store, raw) };
}

export interface Backup {
  raw: string;
  state: GameState;
}

/** Readable backups, newest first. */
export function backups(store: Store): Backup[] {
  return [KEYS.prev, KEYS.prev2].flatMap((key) => {
    const raw = get(store, key);
    if (raw === null) return [];
    const r = readSave(raw);
    return r.kind === 'ok' ? [{ raw, state: r.state }] : [];
  });
}

/** The newest backup that is not the save we already have. */
export function lastBackup(store: Store): Backup | null {
  const live = get(store, KEYS.live);
  return backups(store).find((b) => b.raw !== live) ?? null;
}

/**
 * Makes a backup the live save. Backups newer than it are dropped: they led to whatever is being escaped, and
 * the caller has already set the replaced save aside. Throws when the device will not take it.
 */
export function goBackTo(store: Store, backup: Backup): void {
  const older = get(store, KEYS.prev) !== backup.raw;
  store.setItem(KEYS.live, backup.raw);
  if (older && put(store, KEYS.prev, backup.raw, [KEYS.prev2])) store.removeItem(KEYS.prev2);
}

function summerOf(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    const s = JSON.parse(raw) as GameState;
    return `${careerId(s)}:${s.idx}`;
  } catch {
    return null;
  }
}

/** Puts a save at the front of the two backups. */
export function pushBackup(store: Store, raw: string): void {
  const prev = get(store, KEYS.prev);
  if (prev === raw) return;
  if (prev !== null) put(store, KEYS.prev2, prev);
  put(store, KEYS.prev, raw, [KEYS.prev2]);
}

/** Saves the career, backing it up the first time each summer is seen. False: progress is not being saved. */
export function writeLive(store: Store, state: GameState): boolean {
  const raw = JSON.stringify(state);
  if (state.phase === 'offseason' && summerOf(get(store, KEYS.prev)) !== `${careerId(state)}:${state.idx}`) pushBackup(store, raw);
  return put(store, KEYS.live, raw, [KEYS.prev2, KEYS.prev]);
}

export function loadShelf(store: Store): Shelf {
  const raw = get(store, KEYS.careers);
  const { shelf, corrupt } = parseShelf(raw);
  if (!corrupt) return shelf;
  // Keep the damaged text before anything writes over it; if that fails, showing nothing beats destroying it.
  return raw !== null && stash(store, raw, KEYS.badCareers) ? shelf : emptyShelf();
}

export function saveShelf(store: Store, shelf: Shelf): boolean {
  const raw = get(store, KEYS.careers);
  if (parseShelf(raw).corrupt && !(raw !== null && stash(store, raw, KEYS.badCareers))) return false;
  return put(store, KEYS.careers, JSON.stringify(shelf), [KEYS.prev2]);
}
