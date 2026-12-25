import { useEffect } from 'react';
import type { Goal } from '../game/plan';
import { rankedNow, ranking } from '../game/quickdeals';
import type { GameState } from '../game/types';

/** Does work in slices of a few milliseconds, so taps and scrolling never wait for it. Returns how to stop it. */
function inSlices(steps: Iterator<unknown>, ms: number, wait: number, done?: () => void): () => void {
  const slice = () => {
    const end = performance.now() + ms;
    while (performance.now() < end) if (steps.next().done) return done?.();
    timer = window.setTimeout(slice, 0);
  };
  let timer = window.setTimeout(slice, wait);
  return () => window.clearTimeout(timer);
}

/** While he looks at his plan, work out the list of players he could get: it is there when he opens it. */
export function useListAhead(game: GameState, goal: Goal) {
  useEffect(() => (rankedNow(game, goal) ? undefined : inSlices(ranking(game, goal), 6, 400)), [game, goal]);
}

/** Work it out now, for a list that is on the screen, and say when it is there: whole and in its final order. */
export function useListNow(game: GameState, goal: Goal, done: () => void) {
  useEffect(() => (rankedNow(game, goal) ? undefined : inSlices(ranking(game, goal), 24, 0, done)), [game, goal]);
}
