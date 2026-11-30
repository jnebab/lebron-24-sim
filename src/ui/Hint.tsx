import { useState, type ReactNode } from 'react';

/**
 * The first-visit hint: one dismissible line under a screen's heading saying what the screen is for and the
 * one thing to do first. Remembered on this device under the same `twentyfour-seasons.ui` key as the folds.
 */
const UI_KEY = 'twentyfour-seasons.ui';

function seen(id: string): boolean {
  try {
    const raw = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { hints?: Record<string, boolean> };
    return !!raw?.hints?.[id];
  } catch {
    return false;
  }
}

function remember(id: string) {
  try {
    let raw: Record<string, unknown> = {};
    try {
      raw = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') ?? {};
    } catch {
      raw = {};
    }
    const hints = { ...((raw.hints as Record<string, boolean> | undefined) ?? {}), [id]: true };
    localStorage.setItem(UI_KEY, JSON.stringify({ ...raw, hints }));
  } catch {
    // Storage unavailable: the hint comes back next visit, which is harmless.
  }
}

export function Hint({ id, children }: { id: string; children: ReactNode }) {
  const [gone, setGone] = useState(() => seen(id));
  if (gone) return null;
  return (
    <p className="hint-line" role="note">
      <span>{children}</span>
      <button
        type="button"
        onClick={() => {
          remember(id);
          setGone(true);
        }}
      >
        Got it
      </button>
    </p>
  );
}
