import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GOAL_CHANCE, chipsWord, outcome, points, winsWord, type Change, type Goal } from '../game/plan';
import { teamLabel } from '../game/data';
import type { GameState } from '../game/types';
import { reducedMotion } from './phone';
import { Term } from './Term';

/** The pieces the simple screens share: the big number, the controls, effects in a few words, and the one-tap confirm. */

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

/** The one number worth watching on a screen: it counts to a new value and shows the change beside it for a few seconds. */
export function Big({ value, percent = true, label, of, note, children }: { value: number; percent?: boolean; label: string; /** What the number is about: when this changes, it is a new number and not a move */ of: string; note?: ReactNode; children?: ReactNode }) {
  const shown = useCount(value);
  const bump = useBump(value, of);
  return (
    <div className="big">
      <p className="big-num" aria-label={`${label}: ${value}${percent ? '%' : ''}`}>
        {shown}
        {percent && <i>%</i>}
        {bump !== 0 && (
          <span className={`big-bump ${bump > 0 ? 'up' : 'down'}`} aria-hidden="true">
            {signed(bump)}
          </span>
        )}
      </p>
      <div>
        <p className="big-label">{label}</p>
        {note}
      </div>
      {children}
    </div>
  );
}

/** The chance this window is played for: the title, or the furthest round in reach. */
export function BigChance({ game, goal, still = 0, children }: { game: GameState; goal: Goal; /** Counts the moves that should not flash a plus or minus */ still?: number; children?: ReactNode }) {
  const o = outcome(game);
  const wins = Math.round(o.wins);
  return (
    <Big
      value={goal ? points(o.reach[goal]) : wins}
      percent={goal > 0}
      label={GOAL_CHANCE[goal]}
      of={`${game.idx}:${game.phase}:${goal}:${still}`}
      note={
        <p className="note">
          {goal ? `About ${wins} wins.` : 'Too few for the playoffs yet.'}
          {o.favourite && ` Title favourite: ${teamLabel(o.favourite.teamId, game.idx)}, ${points(o.favourite.title)}%.`}
        </p>
      }
    >
      {children}
    </Big>
  );
}

// ---------------------------------------------------------------------------
// Controls: every option shows what it does before you pick it
// ---------------------------------------------------------------------------

export interface Option {
  id: string;
  label: string;
  /** The setting now */
  on: boolean;
  blocked?: string;
  /** What picking it does, in one or two short lines */
  lines: Bit[];
  /** The whole option in words, when the lines are cut short */
  spoken?: string;
  /** A dot before what it does; the end of the control's title says what it means */
  dot?: boolean;
}

export function Options({ label, list, pick, columns }: { label: string; list: Option[]; pick: (id: string) => void; columns?: number }) {
  return (
    <div className="opts" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${columns ?? list.length}, minmax(0, 1fr))` }}>
      {list.map((o) => (
        <button key={o.id} className={`opt${o.on ? ' on' : ''}`} aria-pressed={o.on} aria-label={o.spoken} disabled={!!o.blocked && !o.on} onClick={() => !o.on && pick(o.id)}>
          <b>{o.label}</b>
          {(o.blocked && !o.on ? [{ text: o.blocked, good: null }] : o.lines).map((b, i) => (
            <small key={b.text} className={b.good === null ? '' : b.good ? 'up' : 'down'}>
              {o.dot && i === 0 && <i className="opt-dot" aria-hidden="true" />}
              {b.text}
            </small>
          ))}
        </button>
      ))}
    </div>
  );
}

export function Control({ title, aside, note, children }: { title: ReactNode; /** A few words at the end of the title's line */ aside?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="ctl">
      <h4>
        {title}
        {aside && <small>{aside}</small>}
      </h4>
      {children}
      {note && <p className="note">{note}</p>}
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
