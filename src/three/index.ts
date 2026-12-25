/** The one door into the 3D code. Everything behind it, three.js included, is a chunk of its own that the page fetches when it is idle. */
import type { PostGameFull } from '../game/types';
import { ballPiece } from './ball';
import { championsPiece } from './champions';
import { shelfPiece } from './shelf';
import { shotPiece, type ShotPiece } from './shot';
import { Stage, type Hooks } from './stage';
import { CLIP, hornFor, pictureFor } from './wire';

export type Order =
  | { name: 'ball' }
  /** `season` counts from 0; `label` is engraved */
  | { name: 'champions'; season: number; label: string }
  | { name: 'shelf'; titles: { season: number; label: string }[] };

/** Builds a scene on a canvas that is not on the page yet. Throws when there is no WebGL. */
export function scene(order: Order, dark: boolean): Stage {
  return new Stage((r) => {
    if (order.name === 'champions') return championsPiece(r, dark, order);
    if (order.name === 'shelf') return shelfPiece(r, dark, order);
    return ballPiece(r, dark, undefined);
  });
}

/** How the game ended: the saved result, and the id of the story line that goes with it */
export interface Last {
  game: PostGameFull;
  line: string;
}

/** The last shot, built while he is still choosing. */
export interface Reel {
  /** Milliseconds, from the first frame to the result card */
  ms: number;
  /** Is it ready, and is there a picture for this ending? */
  can(last: Last): boolean;
  play(host: HTMLElement, last: Last, hooks: Hooks): void;
  dispose(): void;
}

export function reel(dark: boolean): Reel {
  let piece!: ShotPiece;
  let ready = false;
  const stage = new Stage((r) => (piece = shotPiece(r, dark, null)));
  // Drawn once out of sight, so that nothing is left to upload when he taps.
  stage.ready().then(
    () => {
      if (stage.gone) return;
      stage.draw(0);
      ready = true;
    },
    () => stage.fail(),
  );
  const pick = ({ game, line }: Last) => (game.wire ? pictureFor(game.wire, line) : null);
  return {
    ms: CLIP * 1000,
    can: (last) => ready && !stage.gone && !!pick(last),
    play(host, last, hooks) {
      if (stage.host === host) return;
      try {
        const id = pick(last)!;
        piece.set({ picture: id, horn: hornFor(id, last.game.us - last.game.them) });
        stage.attach(host, hooks, false);
      } catch {
        stage.fail();
        hooks.onFail?.(stage.lost);
      }
    },
    // Not a plain dispose: if it was on the screen, the page has to know.
    dispose: () => stage.fail(),
  };
}
