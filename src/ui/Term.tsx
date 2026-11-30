import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BY_ID, bandFor, bandText, type Entry } from './glossary';
import { Sheet } from './kit';
import { usePhone } from './phone';

/**
 * <Term id="trust">His trust</Term>: a label that explains itself in one tap.
 *
 * On phones the explanation is the bottom sheet from kit.tsx; on desktop it is a popover under the label.
 * Both show the same body: a plain definition, where the current value sits on the scale, why it matters,
 * what moves it, a worked example and related terms (tappable). Never put a Term inside a <button> or a
 * link (interactive content must not nest): put it beside the control, or in the card heading.
 */

// ---------------------------------------------------------------------------
// The glossary screen's opener (App registers it; any Term can open the full glossary)
// ---------------------------------------------------------------------------

let glossaryOpener: ((id?: string) => void) | null = null;
export function setGlossaryOpener(f: ((id?: string) => void) | null) {
  glossaryOpener = f;
}
export function openGlossary(id?: string) {
  glossaryOpener?.(id);
}

// ---------------------------------------------------------------------------
// The body, shared by the sheet, the popover and the glossary screen
// ---------------------------------------------------------------------------

export function TermBody({ entry, value, at, onGo, onFull }: { entry: Entry; value?: number; at?: string; onGo: (id: string) => void; onFull?: () => void }) {
  const e = entry;
  const here = e.scale?.kind === 'range' && value !== undefined ? bandFor(e, value) : null;
  return (
    <div className="term-body">
      <p className="term-def">{e.def}</p>
      {e.scale && (
        <section className="term-scale" aria-label={e.scale.title ?? 'Scale'}>
          <h4>{e.scale.title ?? (e.scale.kind === 'range' ? 'The scale' : 'The options')}</h4>
          <ul>
            {e.scale.kind === 'range'
              ? e.scale.bands.map((b, i) => {
                  const on = here === b;
                  return (
                    <li key={b.lo} className={on ? 'here' : ''} aria-current={on ? 'true' : undefined}>
                      <span className="rng">{bandText(e, i)}</span>
                      <b>{b.word}</b>
                      {on && value !== undefined && <em className="you">yours: {Number.isInteger(value) ? value : value.toFixed(2)}</em>}
                      <small>{b.note}</small>
                    </li>
                  );
                })
              : e.scale.items.map((it) => {
                  const on = at !== undefined && at === it.key;
                  return (
                    <li key={it.key} className={on ? 'lst here' : 'lst'} aria-current={on ? 'true' : undefined}>
                      <b>{it.label}</b>
                      {on && <em className="you">yours</em>}
                      <small>{it.note}</small>
                    </li>
                  );
                })}
          </ul>
          {e.scale.basis && (
            <details className="term-basis">
              <summary>How these lines were chosen</summary>
              <p>{e.scale.basis}</p>
            </details>
          )}
        </section>
      )}
      <section>
        <h4>Why it matters</h4>
        <p>{e.why}</p>
      </section>
      <section>
        <h4>What moves it</h4>
        <ul className="term-moves">
          {e.moves.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </section>
      <section className="term-example">
        <h4>For example</h4>
        <p>{e.example}</p>
      </section>
      {e.related.length > 0 && (
        <section>
          <h4>Related</h4>
          <ul className="term-related">
            {e.related
              .filter((r) => BY_ID[r])
              .map((r) => (
                <li key={r}>
                  <button type="button" className="chipbtn" onClick={() => onGo(r)}>
                    {BY_ID[r].label}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      )}
      {onFull && (
        <button type="button" className="link term-full" onClick={onFull}>
          See it in the full glossary
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The panel: a sheet on phones, a popover on desktop. Related links swap its content.
// ---------------------------------------------------------------------------

function Panel({ id, value, at, anchor, onClose }: { id: string; value?: number; at?: string; anchor: HTMLElement | null; onClose: () => void }) {
  const phone = usePhone();
  const [stack, setStack] = useState<string[]>([id]);
  const cur = stack[stack.length - 1];
  const entry = BY_ID[cur];
  const first = cur === id;
  // Following a related link swaps the content under the finger: keep focus inside (on Close) so Escape still works.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) {
      moved.current = true;
      return;
    }
    document.querySelector<HTMLElement>('.sheet .term-x, .term-pop .term-x')?.focus({ preventScroll: true });
  }, [cur]);
  const go = (to: string) => setStack((s) => [...s, to]);
  const full = () => {
    onClose();
    openGlossary(cur);
  };
  if (!entry) return null;
  const body = <TermBody entry={entry} value={first ? value : undefined} at={first ? at : undefined} onGo={go} onFull={full} />;
  const back = stack.length > 1 && (
    <button type="button" className="link term-back" onClick={() => setStack((s) => s.slice(0, -1))}>
      ← {BY_ID[stack[stack.length - 2]].label}
    </button>
  );
  if (phone) {
    return (
      <Sheet open title={entry.label} onClose={onClose}>
        <button type="button" className="term-x" data-autofocus aria-label="Close" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
        {back}
        {entry.sub && <p className="term-sub">{entry.sub}</p>}
        {body}
      </Sheet>
    );
  }
  return (
    <Pop anchor={anchor} title={entry.label} onClose={onClose}>
      {back}
      {entry.sub && <p className="term-sub">{entry.sub}</p>}
      {body}
    </Pop>
  );
}

function Pop({ anchor, title, onClose, children }: { anchor: HTMLElement | null; title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      let top = r.bottom + 6;
      if (top + h > window.innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
      else top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
      setPos({ top: top + window.scrollY, left: left + window.scrollX });
    };
    place();
    el.querySelector<HTMLElement>('button, [href]')?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key === 'Tab' && box.current) {
        const f = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], summary')];
        if (!f.length) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) {
          e.preventDefault();
          f[f.length - 1].focus();
        } else if (!e.shiftKey && i === f.length - 1) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    const down = (e: Event) => {
      const t = e.target as Node;
      if (box.current && !box.current.contains(t) && !anchor?.contains(t)) close.current();
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('mousedown', down);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('mousedown', down);
      anchor?.focus?.({ preventScroll: true });
    };
  }, [anchor]);

  return createPortal(
    <div ref={box} className="term-pop" role="dialog" aria-label={title} style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}>
      <h3 className="term-pop-title">{title}</h3>
      <button type="button" className="term-x" aria-label="Close" onClick={onClose}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>
      {children}
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// The label
// ---------------------------------------------------------------------------

interface TermProps {
  id: string;
  /** The current value (a meter, a fit, a percentage): the scale shows where it sits */
  value?: number;
  /** For list scales (a status, a role): the key of the option that applies now */
  at?: string;
  /** What to show; defaults to the glossary label */
  children?: ReactNode;
  /** A full-width row (a meter in the header) rather than a word inside a line */
  row?: boolean;
  className?: string;
}

export function Term({ id, value, at, children, row, className = '' }: TermProps) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const entry = BY_ID[id];
  if (!entry) return <>{children}</>;
  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    // Never trigger the row, summary or card it sits in.
    e.stopPropagation();
    e.preventDefault();
    setAnchor(e.currentTarget);
    setOpen((o) => !o);
  };
  return (
    <>
      <button type="button" className={`term${row ? ' term-row' : ''} ${className}`} aria-haspopup="dialog" aria-expanded={open} onClick={toggle} onKeyDown={(e) => e.stopPropagation()}>
        {children ?? entry.label}
        {row && (
          <i className="term-i" aria-hidden="true">
            i
          </i>
        )}
      </button>
      {open && (
        // React events from a portal bubble to React ancestors: stop them here so a row or card around the label never reacts.
        <span className="term-portal" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Panel id={id} value={value} at={at} anchor={anchor} onClose={() => setOpen(false)} />
        </span>
      )}
    </>
  );
}
