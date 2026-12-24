import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GOAL_CHANCE, chipsWord, outcome, points, winsWord, type Change, type Goal } from '../game/plan';
import { teamLabel } from '../game/data';
import type { GameState } from '../game/types';
import { reducedMotion } from './phone';
import { Term } from './Term';

/** The pieces the simple screens share: the big number, effects in a few words, and the one-tap confirm. */

// ---------------------------------------------------------------------------
// Effects, in a few words
// ---------------------------------------------------------------------------

export interface Bit {
  text: string;
  good: boolean | null;
}

const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`;

/** "+3%", "+2 wins", "−12 chips", "LeBron −4": only what actually changes. */
export function bits(c: Partial<Change>, goal: Goal): Bit[] {
  const out: Bit[] = [];
  const add = (n: number | undefined, text: string) => {
    if (n) out.push({ text, good: n > 0 });
  };
  const p = goal ? c.reach?.[goal] : 0;
  add(p, `${signed(p ?? 0)}%`);
  if (Math.abs(c.wins ?? 0) >= 0.15) add(c.wins, winsWord(c.wins ?? 0));
  add(c.chips, chipsWord(c.chips ?? 0));
  add(c.trust, `LeBron ${signed(c.trust ?? 0)}`);
  add(c.owner, `Owner ${signed(c.owner ?? 0)}`);
  return out;
}

export function Bits({ list, none = 'Changes nothing else' }: { list: Bit[]; none?: string }) {
  if (!list.length) return <span className="bits none">{none}</span>;
  return (
    <span className="bits">
      {list.map((b) => (
        <span key={b.text} className={b.good === null ? '' : b.good ? 'up' : 'down'}>
          {b.text}
        </span>
      ))}
    </span>
  );
}

/** The word for draft picks and cap room, explained on tap: the first time a screen uses it. */
export const ChipsTerm = ({ children = 'chips' }: { children?: ReactNode }) => <Term id="assets">{children}</Term>;

// ---------------------------------------------------------------------------
// Numbers that move
// ---------------------------------------------------------------------------

/** Counts to a new value in under half a second (at once with reduced motion). */
export function useCount(to: number): number {
  const [shown, setShown] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    const a = from.current;
    if (a === to) return;
    if (reducedMotion()) {
      from.current = to;
      setShown(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 420);
      const v = Math.round(a + (to - a) * (1 - (1 - k) ** 2));
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return shown;
}

/** The change since the last value, shown beside it for a few seconds. */
export function useBump(value: number, key: string): number {
  const last = useRef({ value, key });
  const [bump, setBump] = useState(0);
  useEffect(() => {
    const was = last.current;
    last.current = { value, key };
    if (was.key !== key) {
      setBump(0);
      return;
    }
    if (was.value === value) return;
    setBump(value - was.value);
    const t = window.setTimeout(() => setBump(0), 6000);
    return () => window.clearTimeout(t);
  }, [value, key]);
  return bump;
}

/** The one number worth watching, with what it means underneath. */
export function BigChance({ game, goal, still = 0, children }: { game: GameState; goal: Goal; /** Counts the moves that should not flash a plus or minus */ still?: number; children?: ReactNode }) {
  const o = outcome(game);
  const wins = Math.round(o.wins);
  const value = goal ? points(o.reach[goal]) : wins;
  const shown = useCount(value);
  const bump = useBump(value, `${game.idx}:${game.phase}:${goal}:${still}`);
  const label = GOAL_CHANCE[goal];
  return (
    <div className="big">
      <p className="big-num" aria-label={`${label}: ${value}${goal ? '%' : ''}`}>
        {shown}
        {goal > 0 && <i>%</i>}
        {bump !== 0 && (
          <span className={`big-bump ${bump > 0 ? 'up' : 'down'}`} aria-hidden="true">
            {signed(bump)}
          </span>
        )}
      </p>
      <div>
        <p className="big-label">{label}</p>
        <p className="note">
          {goal ? `About ${wins} wins.` : 'Too few for the playoffs yet.'}
          {o.favourite && ` Title favourite: ${teamLabel(o.favourite.teamId, game.idx)}, ${points(o.favourite.title)}%.`}
        </p>
      </div>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One confirm tap for anything he cannot take back
// ---------------------------------------------------------------------------

export function Ask({ title, note, effects, yes, no = 'Not now', onYes, onNo }: { title: string; note?: ReactNode; /** Left out when there is nothing to weigh up */ effects?: Bit[]; yes: string; no?: string; onYes: () => void; onNo: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const limit = document.querySelector('.sticky-action')?.getBoundingClientRect().top ?? window.innerHeight;
    if (el.getBoundingClientRect().bottom > limit - 8) el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, []);
  return (
    <div className="ask" role="group" aria-label={title} ref={box}>
      <p>
        <b>{title}</b>
      </p>
      {note && <p className="note">{note}</p>}
      {effects && <Bits list={effects} />}
      <div className="ask-actions">
        <button className="primary" onClick={onYes}>
          {yes}
        </button>
        <button className="primary alt" onClick={onNo}>
          {no}
        </button>
      </div>
    </div>
  );
}
