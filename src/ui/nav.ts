import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Pushed views (a player's card over the market, an offer over his card) as real history entries, so the iOS
 * edge swipe, the browser's back button and the in-app back link all return to the list, at the scroll position
 * it was left at. Each screen keeps its root view in its history entry (depth 0) and pushes one entry per level.
 *
 * Screens nest: a detailed screen can itself be a pushed view (the Trade Desk over a player's card in Get players).
 * Then its own pushes sit on top of that entry, and its root's back link leaves through `exit`.
 */
interface Entry {
  __nav: 1;
  scope: string;
  depth: number;
  view: unknown;
}

const isEntry = (s: unknown): s is Entry => !!s && typeof s === 'object' && (s as Entry).__nav === 1;
export const navDepth = () => (isEntry(history.state) ? history.state.depth : 0);

/** Scroll positions and the row that opened the next level, per `scope:view`. */
const scrolls = new Map<string, number>();
const openers = new Map<string, string>();
const listeners = new Set<(s: Entry | null) => void>();
/** Callbacks for history moves we started ourselves (their popstate is not a user's "back"). */
const landing: (() => void)[] = [];
/** Pushes asked for while one of our own moves is still in flight. */
const queued: (() => void)[] = [];

if (typeof window !== 'undefined') {
  try {
    history.scrollRestoration = 'manual';
  } catch {
    // Not supported: the browser restores scroll itself, which is close enough.
  }
  window.addEventListener('popstate', (e) => {
    if (landing.length) {
      landing.shift()!();
      if (!landing.length) queued.splice(0).forEach((f) => f());
      return;
    }
    const s = isEntry(e.state) ? e.state : null;
    listeners.forEach((f) => f(s));
  });
}

const settled = (f: () => void) => (landing.length ? queued.push(f) : f());

/** Drop every pushed level without telling the screens (a tab switch, a reload that landed on a card). */
export function unwindNav(after?: () => void) {
  const d = navDepth();
  if (d > 0) {
    landing.push(after ?? (() => {}));
    history.go(-d);
  } else after?.();
}

/** Back to the root of the current screen, as if the user had pressed back until there. Returns false at the root. */
export function popToRoot(): boolean {
  const d = navDepth();
  if (d <= 0) return false;
  history.go(-d);
  return true;
}

interface Pending {
  y: number;
  focus: 'back' | string | null;
}

export interface NavView<V> {
  view: V;
  /** A deeper level: a card, an offer, a confirmation. `opener` is the data-nav id of the row tapped, for focus on return. */
  push: (v: V, opener?: string) => void;
  /** Same level (a segment, an edit to the offer on screen). */
  replace: (v: V) => void;
  /** One level up: the history's back, or, at the root, out through `exit` (else the root view). */
  back: () => void;
  /** Leave every level this screen pushed and show `v` (after a completed deal). */
  reset: (v: V, top?: boolean) => void;
  /** Show the root without touching the history (the caller unwinds it, as a tab switch does). */
  clear: () => void;
}

export function useNavView<V>(scope: string, home: V, keyOf: (v: V) => string, initial?: V, exit?: () => void): NavView<V> {
  const [view, setView] = useState<V>(initial ?? home);
  const cur = useRef(view);
  cur.current = view;
  /** What the root shows (a segment can replace it), the depth of the entry on show (0 at the root) and the depth this screen sits on. */
  const root = useRef(home);
  const at = useRef(0);
  const base = useRef(0);
  const pending = useRef<Pending | null>(null);
  const k = (v: V) => `${scope}:${keyOf(v)}`;
  const own = (): Entry | null => (isEntry(history.state) && history.state.scope === scope ? history.state : null);
  const enter = (v: V) => {
    if (at.current === 0) base.current = navDepth();
    at.current = navDepth() + 1;
    history.pushState({ __nav: 1, scope, depth: at.current, view: v } satisfies Entry, '');
  };

  // A screen that opens on a card (the star he asked for) gets an entry, so back lands on the screen's root.
  useEffect(() => {
    if (initial === undefined || keyOf(initial) === keyOf(home)) return;
    const s = own();
    if (s && s.depth > 0) return; // StrictMode's second run
    settled(() => enter(initial));
  }, []);

  useEffect(() => {
    const on = (s: Entry | null) => {
      const depth = s?.depth ?? 0;
      const mine = s !== null && s.scope === scope;
      // A level above this screen closed: nothing changed here.
      if (!mine && depth > at.current) return;
      const next = mine ? (s.view as V) : root.current;
      at.current = mine ? depth : 0;
      if (k(next) === k(cur.current)) {
        if (next !== cur.current) setView(next);
        return;
      }
      pending.current = { y: scrolls.get(k(next)) ?? 0, focus: openers.get(k(next)) ?? null };
      setView(next);
    };
    listeners.add(on);
    return () => {
      listeners.delete(on);
    };
  }, [scope]);

  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    window.scrollTo(0, p.y);
    if (!p.focus) return;
    const el =
      p.focus === 'back'
        ? document.querySelector<HTMLElement>('main .back')
        : document.querySelector<HTMLElement>(`[data-nav="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(p.focus) : p.focus}"]`);
    el?.focus({ preventScroll: true });
  });

  const push = (v: V, opener?: string) => {
    const from = k(cur.current);
    scrolls.set(from, window.scrollY);
    if (opener) openers.set(from, opener);
    else openers.delete(from);
    settled(() => enter(v));
    pending.current = { y: 0, focus: 'back' };
    setView(v);
  };

  const replace = (v: V) => {
    settled(() => {
      // At the root of a nested screen the entry belongs to the screen underneath: only remember the view.
      if (at.current === 0) root.current = v;
      if (at.current > 0 || navDepth() === 0) history.replaceState({ __nav: 1, scope, depth: navDepth(), view: v } satisfies Entry, '');
    });
    if (keyOf(v) !== keyOf(cur.current)) {
      scrolls.set(k(cur.current), window.scrollY);
      pending.current = { y: scrolls.get(k(v)) ?? 0, focus: null };
    }
    setView(v);
  };

  const back = () => {
    const s = own();
    if (s && s.depth > 0) history.back();
    else if (exit) exit();
    else reset(home);
  };

  const reset = (v: V, top = false) => {
    const up = at.current > 0 ? navDepth() - base.current : 0;
    root.current = v;
    at.current = 0;
    const land = () => {
      if (navDepth() === 0) history.replaceState({ __nav: 1, scope, depth: 0, view: v } satisfies Entry, '');
    };
    if (up > 0) {
      landing.push(land);
      history.go(-up);
    } else land();
    pending.current = { y: top ? 0 : scrolls.get(k(v)) ?? 0, focus: null };
    setView(v);
  };

  const clear = () => {
    root.current = home;
    at.current = 0;
    pending.current = null;
    setView(home);
  };

  return { view, push, replace, back, reset, clear };
}
