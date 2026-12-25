import { useState, type ReactNode } from 'react';
import { readUi, writeUi } from './uiStore';

/**
 * The first-visit hint: one dismissible line under a screen's heading saying what the screen is for and the
 * one thing to do first. Remembered on this device with the other display choices.
 */
function hints(): Record<string, boolean> {
  return (readUi().hints as Record<string, boolean> | undefined) ?? {};
}

export function Hint({ id, children }: { id: string; children: ReactNode }) {
  const [gone, setGone] = useState(() => !!hints()[id]);
  if (gone) return null;
  return (
    <p className="hint-line" role="note">
      <span>{children}</span>
      <button
        type="button"
        onClick={() => {
          writeUi({ hints: { ...hints(), [id]: true } });
          setGone(true);
        }}
      >
        Got it
      </button>
    </p>
  );
}
