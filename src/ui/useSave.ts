import { useCallback, useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { addToShelf, careerId, removeFromShelf, shelvable, summarize, type Shelf } from '../game/shelf';
import { KEYS, load, loadShelf, pushBackup, saveShelf, stash, writeLive, type Loaded, type Store } from '../game/vault';
import { readSave } from '../game/save';
import type { GameState } from '../game/types';

/** localStorage, or a stand-in that refuses writes when the browser will not give us one. */
export function store(): Store {
  try {
    return window.localStorage;
  } catch {
    return {
      getItem: () => null,
      setItem: () => {
        throw new Error('no storage');
      },
      removeItem: () => {},
    };
  }
}

// ---------------------------------------------------------------------------
// Small shared state: what the parts outside App (the backup sheet, the warning) need to see
// ---------------------------------------------------------------------------

const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
const emit = () => listeners.forEach((f) => f());

/** The career in memory, so it can be backed up even when the device refuses to store it. */
let current: string | null = null;
export function currentRaw(): string | null {
  if (current) return current;
  try {
    return store().getItem(KEYS.live);
  } catch {
    return null;
  }
}

/** "Progress is not being saved": raised once, gone for good when dismissed. */
let warning: 'none' | 'show' | 'seen' = 'none';
function warn() {
  if (warning !== 'none') return;
  warning = 'show';
  emit();
}
/** The stored career, kept up to date for whatever is showing it. */
export function useCurrentRaw(): string | null {
  return useSyncExternalStore(subscribe, currentRaw);
}

export function useSaveWarning(): [boolean, () => void] {
  const show = useSyncExternalStore(subscribe, () => warning === 'show');
  return [
    show,
    () => {
      warning = 'seen';
      emit();
    },
  ];
}

// ---------------------------------------------------------------------------
// The shelf
// ---------------------------------------------------------------------------

let shelfCache: Shelf | null = null;
const readShelf = () => (shelfCache ??= loadShelf(store()));
function writeShelf(next: Shelf) {
  if (!saveShelf(store(), next)) warn();
  shelfCache = next;
  emit();
}

export function useShelf(): Shelf {
  return useSyncExternalStore(subscribe, readShelf);
}

export function forgetCareer(id: string) {
  writeShelf(removeFromShelf(readShelf(), id));
}

export function shelve(game: GameState) {
  if (shelvable(game)) writeShelf(addToShelf(readShelf(), summarize(game, new Date())));
}

/** At the finale: once, and not again for a career the user took off the shelf. */
function shelveFinished(game: GameState) {
  const shelf = readShelf();
  const id = careerId(game);
  const entry = summarize(game, new Date());
  const there = shelf.careers.find((c) => c.id === id);
  if (shelf.removed.includes(id) || (there?.finished && there.points === entry.points && there.legacy === entry.legacy)) return;
  writeShelf(addToShelf(shelf, entry));
}

// ---------------------------------------------------------------------------
// Restoring
// ---------------------------------------------------------------------------

/**
 * Replaces the current career with another and reloads, so every screen starts clean. The replaced one goes to
 * the backups and (from three seasons) the shelf. False: the device would not take it, and nothing was lost.
 */
export function restoreCareer(next: GameState): boolean {
  const s = store();
  const raw = currentRaw();
  if (raw !== null) {
    const r = readSave(raw);
    if (r.kind === 'ok') {
      if (careerId(r.state) !== careerId(next)) shelve(r.state);
      pushBackup(s, raw);
    } else if (!stash(s, raw)) return false;
  }
  try {
    s.setItem(KEYS.live, JSON.stringify(next));
  } catch {
    return false;
  }
  current = null;
  window.location.reload();
  return true;
}

// ---------------------------------------------------------------------------
// The hook App uses
// ---------------------------------------------------------------------------

let askedToPersist = false;

export interface Save {
  game: GameState | null;
  setGame: Dispatch<SetStateAction<GameState | null>>;
  /** Give up this career (it goes on the shelf when it is long enough) and return to the title screen */
  restart: () => void;
  /** Why the stored career was not opened, for the title screen */
  problem: Loaded['problem'];
  /** The stored text behind `problem` */
  problemRaw: string | null;
}

export function useSave(): Save {
  const [loaded] = useState(() => load(store()));
  const [game, setGame] = useState(loaded.state);
  const [problem, setProblem] = useState(loaded.problem);

  useEffect(() => {
    if (askedToPersist) return;
    askedToPersist = true;
    navigator.storage?.persist?.().catch(() => {});
  }, []);

  useEffect(() => {
    // No career means nothing to write. The save is only ever removed by restart().
    if (!game) return;
    current = JSON.stringify(game);
    emit();
    setProblem(null);
    if (loaded.blocked || !writeLive(store(), game)) warn();
    if (game.phase === 'finale') shelveFinished(game);
  }, [game, loaded]);

  const restart = useCallback(() => {
    if (game && game.phase !== 'finale') shelve(game);
    current = null;
    if (!loaded.blocked) {
      try {
        store().removeItem(KEYS.live);
      } catch {
        // Storage unavailable: there was nothing to remove.
      }
    }
    setGame(null);
  }, [game, loaded]);

  return { game, setGame, restart, problem, problemRaw: loaded.raw };
}
