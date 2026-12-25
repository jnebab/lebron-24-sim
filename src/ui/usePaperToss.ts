import { useEffect, useState, type AnimationEvent } from 'react';
import { useFx } from './fx';
import { reducedMotion } from './phone';

/** Papers already on the desk. In memory only, so a reload may throw one again. */
const landed = new Set<string>();

/**
 * The newspaper's arrival, once for each `key`. The class comes off as soon as it has landed: a CSS animation
 * starts again when a hidden element is shown (a detailed screen covers the review), and the text should be
 * left with no transform at all.
 */
export function usePaperToss(key: string) {
  const [fx] = useFx();
  const [tossing, setTossing] = useState(() => fx && !landed.has(key) && !reducedMotion());
  useEffect(() => {
    landed.add(key);
  }, [key]);
  // In case the end is never reported, as when the paper is covered in mid-air.
  useEffect(() => {
    if (!tossing) return;
    const t = window.setTimeout(() => setTossing(false), 1500);
    return () => window.clearTimeout(t);
  }, [tossing]);
  return {
    className: tossing && fx ? 'paper toss' : 'paper',
    onAnimationEnd: (e: AnimationEvent) => {
      if (e.target === e.currentTarget && !e.pseudoElement) setTossing(false);
    },
  };
}
