import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { Order, Reel } from '../three';
import { fxOn, useFx } from './fx';
import './scene.css';

/**
 * Where the 3D scenes meet the page. The page never waits for them: a scene has its space from the start, shows its
 * flat version, and changes over when the 3D one has drawn its first picture. Whatever goes wrong, the flat one stays.
 */

type Kit = typeof import('../three');
let kit: Kit | null = null;
let coming: Promise<Kit> | null = null;

// Safari has no requestIdleCallback.
const idle = () => new Promise<void>((go) => (window.requestIdleCallback ? window.requestIdleCallback(() => go(), { timeout: 2000 }) : setTimeout(go, 300)));

/** The 3D code, fetched once the page has nothing better to do. A failed download is tried again by the next scene. */
function load(): Promise<Kit> {
  coming ??= idle()
    .then(() => import('../three'))
    .then(
      (k) => (kit = k),
      (e) => {
        coming = null;
        throw e;
      },
    );
  return coming;
}

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (tell) => {
      const m = window.matchMedia?.(query);
      m?.addEventListener?.('change', tell);
      return () => m?.removeEventListener?.('change', tell);
    },
    () => !!window.matchMedia?.(query).matches,
    () => false,
  );
}
const useDark = () => useMedia('(prefers-color-scheme: dark)');
const useStill = () => useMedia('(prefers-reduced-motion: reduce)');

/** Has the 3D code ready before anything asks for it. */
export function useScenesSoon() {
  const [on] = useFx();
  useEffect(() => {
    if (on) load().catch(() => {});
  }, [on]);
}

/** Runs `then` as soon as the page is visible, at once if it is. Returns how to call it off. */
function whenVisible(then: () => void): () => void {
  const look = () => {
    if (document.hidden) return;
    stop();
    then();
  };
  const stop = () => document.removeEventListener('visibilitychange', look);
  document.addEventListener('visibilitychange', look);
  look();
  return stop;
}

/** A scene that was built again counts as sound once it has stood this long */
const SOUND_MS = 5000;

/** One scene, with its flat version as children. With the switch off, only the flat version is there. */
export function Scene({ order, className, style, children }: { order: Order; className: string; style?: CSSProperties; children?: ReactNode }) {
  const [on] = useFx();
  const dark = useDark();
  const still = useStill();
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const what = JSON.stringify(order);

  useEffect(() => {
    if (!on || !host.current) return;
    const el = host.current;
    let off = false;
    let stage: ReturnType<Kit['scene']> | undefined;
    // Being built a second time, or only just
    let again = false;
    let sound = 0;
    let waiting: (() => void) | undefined;
    // A phone may take the context away while he looks at another app: then the scene is built once more when he is back.
    // If that one does not last either, the flat version stays, or the two could go on for ever.
    const fail = (lost: boolean) => {
      if (off) return;
      setShown(false);
      clearTimeout(sound);
      if (!lost || again) return;
      again = true;
      waiting = whenVisible(() => near.observe(el));
    };
    const show = () => {
      setShown(true);
      if (again) sound = window.setTimeout(() => (again = false), SOUND_MS);
    };
    const start = async () => {
      let mine: typeof stage;
      try {
        const k = kit ?? (await load());
        if (off) return;
        mine = stage = k.scene(JSON.parse(what), dark);
        await mine.ready();
        if (!off) mine.attach(el, { onShow: show, onFail: fail }, still, still || again);
      } catch {
        mine?.dispose();
        fail(!!mine?.lost);
      }
    };
    // Built when it is about to come into view, not while the page around it is still arriving.
    const near = new IntersectionObserver(
      (seen) => {
        if (!seen.some((s) => s.isIntersecting)) return;
        near.disconnect();
        void start();
      },
      { rootMargin: '200px' },
    );
    near.observe(el);
    return () => {
      off = true;
      waiting?.();
      clearTimeout(sound);
      near.disconnect();
      stage?.dispose();
      setShown(false);
    };
  }, [on, dark, still, what]);

  if (!on) return <>{children}</>;
  return (
    <div className={`scene ${className}${shown ? ' shown' : ''}`} style={style} aria-hidden="true">
      <div className="scene-flat">{children}</div>
      <div className="scene-stage" ref={host} />
    </div>
  );
}

/** The last shot is built while he chooses (`wanted`), so it can fly the moment he taps. Null, or not ready: the flat ball flies. */
export function useReel(wanted: boolean) {
  const [on] = useFx();
  const dark = useDark();
  const still = useStill();
  const reel = useRef<Reel | null>(null);
  useEffect(() => {
    if (!wanted || !on || still) return;
    let off = false;
    (kit ? Promise.resolve(kit) : load())
      .then((k) => {
        if (!off && fxOn()) reel.current = k.reel(dark);
      })
      .catch(() => {});
    return () => {
      off = true;
      reel.current?.dispose();
      reel.current = null;
    };
  }, [wanted, on, dark, still]);
  return reel;
}
