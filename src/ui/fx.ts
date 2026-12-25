import { useSyncExternalStore } from 'react';
import { readUi, writeUi } from './uiStore';

/** The "3D scenes" switch: on unless he turned it off. */

// Held in memory as well, so that the choice still holds for the session when storage cannot keep it.
let choice: boolean | null = null;
const listeners = new Set<() => void>();

export function fxOn(): boolean {
  return (choice ??= readUi().scenes !== false);
}

function set(on: boolean) {
  choice = on;
  writeUi({ scenes: on });
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useFx(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, fxOn, fxOn), set];
}
