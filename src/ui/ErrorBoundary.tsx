import { Component, useState, type ReactNode } from 'react';
import { describeSave, readSave } from '../game/save';
import { teamShort } from '../game/shelf';
import { KEYS, goBackTo, lastBackup, stash, type Backup } from '../game/vault';
import { CopyButton, useBackupCode } from './SaveCare';
import { currentRaw, store } from './useSave';
import './save.css';

/** Anything read here may be the very thing that broke the screen, so every read is allowed to fail. */
function attempt<T>(f: () => T, otherwise: T): T {
  try {
    return f();
  } catch {
    return otherwise;
  }
}

/** The text on the device, not the one in memory: the one in memory may never have rendered. */
const storedRaw = () => attempt(() => store().getItem(KEYS.live), null) ?? attempt(currentRaw, null);

function Recovery() {
  const [raw] = useState(storedRaw);
  const [backup] = useState<Backup | null>(() => attempt(() => lastBackup(store()), null));
  const [now] = useState(() =>
    attempt(() => {
      const r = raw === null ? null : readSave(raw);
      return r?.kind === 'ok' ? r.state : null;
    }, null),
  );
  const code = useBackupCode(raw);
  const [why, setWhy] = useState<string | null>(null);

  /** Keeps the save aside first, then does `then` and reloads. */
  const after = (then: () => void) => {
    try {
      if (raw !== null && !stash(store(), raw)) throw new Error('full');
      then();
      window.location.reload();
    } catch {
      setWhy('This device has no room to keep a copy, so nothing was changed. Copy the backup code first.');
    }
  };

  const sameSummer = backup && now && backup.state.idx === now.idx;

  return (
    <div className="recovery">
      <h1>Something went wrong</h1>
      <p>The screen could not be shown. Your career is still saved on this device.</p>
      <button className="primary wide" onClick={() => window.location.reload()}>
        Try again
      </button>
      {backup && (
        <button className="primary alt wide" onClick={() => after(() => goBackTo(store(), backup))}>
          {sameSummer ? 'Go back to the start of this summer' : 'Go back to an earlier summer'}
          <small>{attempt(() => describeSave(backup.state), teamShort(backup.state.teamId))}</small>
        </button>
      )}
      {raw !== null && <CopyButton text={code}>Copy backup code</CopyButton>}
      <button className="primary alt wide danger" onClick={() => after(() => store().removeItem(KEYS.live))}>
        Start over
        <small>A copy of this career is kept</small>
      </button>
      {why && <p className="problem">{why}</p>}
    </div>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Recovery /> : this.props.children;
  }
}
