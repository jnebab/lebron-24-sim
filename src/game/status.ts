/**
 * The state of the career in words: LeBron, the owner, his body and the chips.
 * The cut-offs are the engine's own: 65 and 35 trust decide what he does when his
 * contract is up, 20 patience is the hot seat, and past 50 wear he plays worse.
 */
import { HOT_SEAT } from './engine';
import type { GameState } from './types';

/** Trust at which he stays through his free agency, and below which he leaves without asking. */
export const STAYS = 65;
export const LEAVES = 35;

export type Tone = 'good' | 'fine' | 'warn' | 'bad';

export interface Word {
  word: string;
  tone: Tone;
  /** For the header, where the full word does not fit */
  short?: string;
}

const pick = (v: number, bands: [number, string, Tone, string?][]): Word => {
  const b = bands.find(([lo]) => v >= lo) ?? bands[bands.length - 1];
  return { word: b[1], tone: b[2], ...(b[3] ? { short: b[3] } : {}) };
};

export const lebronWord = (trust: number): Word =>
  pick(trust, [
    [80, 'Thrilled', 'good'],
    [STAYS, 'Happy', 'good'],
    [50, 'Fine', 'fine'],
    [LEAVES, 'Unhappy', 'warn'],
    [-Infinity, 'Leaving', 'bad'],
  ]);

export const ownerWord = (patience: number): Word =>
  pick(patience, [
    [70, 'Secure', 'good'],
    [45, 'Safe', 'fine'],
    [HOT_SEAT + 1, 'Watching', 'warn'],
    [-Infinity, 'Hot seat', 'bad'],
  ]);

/** His body as every screen shows it: 100 is fresh, 0 is finished. The save keeps the wear, which counts the other way. */
export const bodyLeft = (wear: number): number => Math.max(0, Math.min(100, 100 - Math.round(wear)));

export const bodyWord = (wear: number): Word =>
  pick(100 - wear, [
    [76, 'Fresh', 'good'],
    [50, 'Good', 'fine'],
    [31, 'Worn', 'warn'],
    [-Infinity, 'Running on empty', 'bad', 'Empty'],
  ]);

export interface Status {
  lebron: Word;
  owner: Word;
  body: Word;
  chips: number;
}

/** The header's status line. */
export function status(s: GameState): Status {
  return { lebron: lebronWord(Math.round(s.trust)), owner: ownerWord(Math.round(s.patience)), body: bodyWord(Math.round(s.wear)), chips: Math.round(s.assets) };
}
