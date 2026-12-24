import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { encodeSave, MAX_SAVE_BYTES, readBackup } from '../game/backup';
import { seasonLabel } from '../game/data';
import { describeSave, readSave } from '../game/save';
import { careerId, shelvable, teamShort } from '../game/shelf';
import { lastBackup, stashed, type Loaded } from '../game/vault';
import type { GameState } from '../game/types';
import { Sheet } from './kit';
import { restoreCareer, store, useCurrentRaw, useSaveWarning } from './useSave';
import './save.css';

/** Copies text; when the browser refuses, shows it selected so it can be copied by hand. */
export function CopyButton({ text, children, className = 'primary alt wide' }: { text: string | null; children: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'manual'>('idle');
  // The click must reach the clipboard at once (Safari), so the text is prepared before it.
  const copy = () => {
    if (text === null) return;
    const manual = () => setState('manual');
    try {
      navigator.clipboard.writeText(text).then(() => setState('done'), manual);
    } catch {
      manual();
    }
  };
  return (
    <>
      <button className={className} onClick={copy} disabled={text === null}>
        {state === 'done' ? 'Copied' : children}
      </button>
      {state === 'manual' && (
        <label className="sv-field">
          Could not copy by itself. Select it all and copy.
          <textarea readOnly rows={4} value={text ?? ''} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

export function useBackupCode(raw: string | null): string | null {
  const [code, setCode] = useState<{ raw: string; code: string } | null>(null);
  useEffect(() => {
    if (raw === null) return;
    let live = true;
    encodeSave(raw).then((c) => live && setCode({ raw, code: c }));
    return () => {
      live = false;
    };
  }, [raw]);
  return code && code.raw === raw ? code.code : null;
}

async function saveFile(code: string, name: string) {
  const file = new File([code], name, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const NO_ROOM = 'This device has no room to make the change. Nothing was replaced.';

/** Restore from a code or a file, with a preview before anything is replaced. */
function Restore({ game }: { game: GameState | null }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<GameState | null>(null);
  const [why, setWhy] = useState<string | null>(null);

  const check = async (input: string) => {
    setFound(null);
    setWhy(null);
    const r = await readBackup(input);
    if (r.kind === 'ok') setFound(r.state);
    else if (r.kind === 'unreadable') setWhy(r.why);
    else if (r.kind === 'newer') setWhy('That career was saved by a newer version of the game. Reload the page, then try again.');
    else if (r.kind === 'old') setWhy('That career is from an earlier version of the game and cannot be continued.');
    else setWhy(`That save cannot be opened: ${r.reason}.`);
  };
  const file = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX_SAVE_BYTES) {
      setFound(null);
      return setWhy('That file is far too big to be a 24 Seasons save.');
    }
    check(await f.text());
  };

  return (
    <div className="sv-restore">
      <h4>Restore from a code or file</h4>
      <label className="sv-field">
        Paste a backup code
        <textarea
          rows={3}
          value={text}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            setFound(null);
            setWhy(null);
          }}
        />
      </label>
      <div className="sv-row">
        <button className="primary alt" onClick={() => check(text)} disabled={!text.trim()}>
          Check the code
        </button>
        <label className="primary alt sv-file">
          Choose a file
          <input type="file" accept=".txt,.json,text/plain,application/json" onChange={file} />
        </label>
      </div>
      {why && (
        <p className="problem" role="alert">
          {why}
        </p>
      )}
      {found && (
        <div className="sv-preview" role="status">
          <p>
            <b>{describeSave(found)}.</b>{' '}
            {game
              ? `This replaces your current career (${teamShort(game.teamId)}, year ${game.idx + 1}).${shelvable(game) && careerId(game) !== careerId(found) ? ' That one is kept under past careers.' : ''}`
              : 'This opens that career.'}
          </p>
          <button className="primary wide" onClick={() => restoreCareer(found) || setWhy(NO_ROOM)}>
            {game ? 'Replace my career' : 'Open it'}
          </button>
          <button className="primary alt wide" onClick={() => setFound(null)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** A save that was set aside because it could not be opened (or was given up after a crash). */
function SetAside({ raw }: { raw: string }) {
  const r = useMemo(() => readSave(raw), [raw]);
  const [why, setWhy] = useState<string | null>(null);
  return (
    <div className="sv-aside">
      <p>{r.kind === 'ok' ? `A career set aside: ${describeSave(r.state)}.` : 'A career that could not be opened is kept on this device.'}</p>
      <div className="sv-row">
        <CopyButton text={raw} className="primary alt">
          Copy it
        </CopyButton>
        {r.kind === 'ok' && (
          <button className="primary alt" onClick={() => restoreCareer(r.state) || setWhy(NO_ROOM)}>
            Open it
          </button>
        )}
      </div>
      {why && <p className="problem">{why}</p>}
    </div>
  );
}

/** Backing up and restoring. Needs no props: it reads the career from the device. */
export function SaveCare({ heading = true }: { heading?: boolean }) {
  const raw = useCurrentRaw();
  const game = useMemo(() => {
    if (raw === null) return null;
    const r = readSave(raw);
    return r.kind === 'ok' ? r.state : null;
  }, [raw]);
  const code = useBackupCode(game ? raw : null);
  const [aside] = useState(() => stashed(store()).slice(-3));
  const others = aside.filter((a) => a !== raw);

  return (
    <div className="savecare">
      {heading && <h3>Your save</h3>}
      {!standalone() && (
        <p className="note">Safari can clear a website’s data after about a week without a visit. Add the game to your Home Screen, or keep a backup code, to protect your career.</p>
      )}
      {game && (
        <>
          <CopyButton text={code} className="primary wide">
            Copy backup code
          </CopyButton>
          <button className="primary alt wide" disabled={code === null} onClick={() => code && saveFile(code, `24-seasons-${teamShort(game.teamId).toLowerCase().replace(/\W+/g, '-')}-year-${game.idx + 1}.txt`)}>
            Save as file
          </button>
        </>
      )}
      <Restore game={game} />
      {others.map((a, i) => (
        <SetAside key={i} raw={a} />
      ))}
    </div>
  );
}

/** A small link that opens SaveCare in a sheet. */
export function BackupLink({ children = 'Back up', className = 'link' }: { children?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      <Sheet open={open} title="Your save" onClose={() => setOpen(false)}>
        <SaveCare heading={false} />
        <div className="sheet-actions">
          <button className="primary alt wide" data-autofocus onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      </Sheet>
    </>
  );
}

/** On the title screen: what happened to a career that was not opened, in plain words. */
export function SaveNotice({ problem, raw }: { problem: NonNullable<Loaded['problem']>; raw: string }) {
  const [backup] = useState(() => lastBackup(store()));
  const [why, setWhy] = useState<string | null>(null);
  return (
    <div className="card sv-notice" role="alert">
      <h2>{problem.kind === 'newer' ? 'This page is out of date' : 'Your career could not be opened'}</h2>
      <p>
        {problem.kind === 'newer'
          ? 'Your career was saved by a newer version of the game. Reload to get that version.'
          : problem.kind === 'old'
            ? 'It was saved by an earlier version of the game and cannot be continued.'
            : `The save is damaged: ${problem.reason}.`}{' '}
        Nothing was deleted: the save is still on this device.
      </p>
      {problem.kind === 'newer' && (
        <button className="primary wide" onClick={() => window.location.reload()}>
          Reload
        </button>
      )}
      <CopyButton text={raw}>Copy it</CopyButton>
      {backup && (
        <button className="primary alt wide" onClick={() => restoreCareer(backup.state) || setWhy(NO_ROOM)}>
          Go back to your last backup
          <small>
            {teamShort(backup.state.teamId)}, {seasonLabel(backup.state.idx)}
          </small>
        </button>
      )}
      {why && <p className="problem">{why}</p>}
    </div>
  );
}

/** Told once when the device will not store progress. */
export function SaveWarning() {
  const [show, dismiss] = useSaveWarning();
  if (!show) return null;
  return (
    <div className="sv-warning" role="alert">
      <p>Your progress is not being saved on this device. It will be lost when you close the page.</p>
      <BackupLink className="primary alt">Back up</BackupLink>
      <button className="primary alt" onClick={dismiss}>
        OK
      </button>
    </div>
  );
}
