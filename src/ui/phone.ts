import { useEffect, useState } from 'react';

/**
 * "Phone layout": narrow screens, touch screens held upright, and touch screens in landscape with little height.
 * The layout switches on a class on <html> (set before the first render, kept in sync) so the CSS and the
 * components agree on one definition instead of repeating the query.
 */
export const PHONE_QUERY = '(max-width: 600px), (pointer: coarse) and (orientation: portrait) and (max-width: 1100px), (pointer: coarse) and (max-height: 520px)';

const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null;

function sync() {
  document.documentElement.classList.toggle('phone', !!mq?.matches);
}
if (mq) {
  sync();
  mq.addEventListener?.('change', sync);
}

export const isPhone = () => !!mq?.matches;

export function usePhone(): boolean {
  const [phone, setPhone] = useState(isPhone);
  useEffect(() => {
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return phone;
}

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
