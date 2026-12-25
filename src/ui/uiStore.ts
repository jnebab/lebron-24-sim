/** The display choices kept on this device (folds, hints, the 3D switch), all under one key. */
const UI_KEY = 'twentyfour-seasons.ui';

/** What is stored. Empty when storage is missing or holds anything but an object. */
export function readUi(): Record<string, unknown> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Read, merge, write, so one kind of choice never wipes another. Never throws. */
export function writeUi(patch: Record<string, unknown>) {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({ ...readUi(), ...patch }));
  } catch {
    // Storage unavailable: the choice lasts for this session.
  }
}
