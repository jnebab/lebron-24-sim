import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { reducedMotion, usePhone } from './phone';

/**
 * The phone kit: a primary action that sticks above the tab bar, remembered disclosure sections, notices that
 * become a toast when they land off-screen, a bottom sheet for confirmations, a back link and a "top" button.
 */

/** The screen's primary action. On phones it sticks to the bottom (above the tab bar) while its container is on
 *  screen and settles in its own place at the end, so it never hides content and is never doubled. */
export function StickyAction({ children, className = '', onPill }: { children: ReactNode; className?: string; onPill?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<string | null>(null);
  // While its primary button is disabled, the phone layout shows a slim status pill with the reason instead
  // (the button stays in the DOM, visually hidden, so its state and name are unchanged for assistive tech).
  useLayoutEffect(() => {
    const b = ref.current?.querySelector<HTMLButtonElement>(':scope > button.primary');
    const t = b && b.disabled ? (b.querySelector('small')?.textContent || ref.current?.querySelector(':scope > p')?.textContent || b.textContent || '').trim() : null;
    if (t !== pill) setPill(t);
  });
  const tap = () => {
    if (onPill) return onPill();
    // Default: bring the reason into view (a problem line in the same card), else the top of the card.
    const box = ref.current?.closest('.card, section');
    const target = box?.querySelector<HTMLElement>('.problem') ?? (box as HTMLElement | null);
    target?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  return (
    <div ref={ref} className={`sticky-action ${className}${pill ? ' is-off' : ''}`}>
      {children}
      {pill && (
        <button className="pill" onClick={tap}>
          <span>{pill}</span>
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Disclosure sections, open or closed per section type, remembered on this device
// ---------------------------------------------------------------------------

const UI_KEY = 'twentyfour-seasons.ui';
let folds: Record<string, boolean> | null = null;

function readFolds(): Record<string, boolean> {
  if (folds) return folds;
  try {
    const raw = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { folds?: Record<string, boolean> };
    folds = raw && typeof raw.folds === 'object' && raw.folds ? raw.folds : {};
  } catch {
    folds = {};
  }
  return folds;
}

function writeFold(id: string, open: boolean) {
  const f = readFolds();
  f[id] = open;
  try {
    let raw: Record<string, unknown> = {};
    try {
      raw = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') ?? {};
    } catch {
      raw = {};
    }
    localStorage.setItem(UI_KEY, JSON.stringify({ ...raw, folds: f }));
  } catch {
    // Storage unavailable: the choice lasts for this session.
  }
}

interface FoldProps {
  /** Section type, e.g. "scout.metrics": the open/closed choice is shared by every section of that type */
  id: string;
  title: ReactNode;
  /** One line shown while closed */
  summary?: ReactNode;
  /** Open by default on phones */
  open?: boolean;
  /** Open by default in the desktop layout (everything was on show there before the folds) */
  openWide?: boolean;
  className?: string;
  level?: 3 | 4;
  children: ReactNode;
}

export function Fold({ id, title, summary, open = false, openWide = true, className = '', level = 4, children }: FoldProps) {
  const phone = usePhone();
  const [isOpen, setOpen] = useState(() => readFolds()[id] ?? (phone ? open : openWide));
  const H = level === 3 ? 'h3' : 'h4';
  return (
    <details
      className={`fold ${className}`}
      open={isOpen}
      onToggle={(e) => {
        const o = (e.currentTarget as HTMLDetailsElement).open;
        if (o !== isOpen) {
          setOpen(o);
          writeFold(id, o);
        }
      }}
    >
      <summary>
        <H className="fold-title">{title}</H>
        {summary != null && summary !== '' && <span className="fold-sum">{summary}</span>}
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Notices: in place, and as a toast above the tab bar when the line is off-screen
// ---------------------------------------------------------------------------

export function Flash({ msg }: { msg: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [toast, setToast] = useState(false);
  useEffect(() => {
    if (!msg) return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const top = document.querySelector('header.top')?.getBoundingClientRect().bottom ?? 0;
    const offscreen = r.bottom < Math.max(0, top) + 8 || r.top > window.innerHeight - 120;
    setToast(offscreen);
    if (!offscreen) return;
    const t = window.setTimeout(() => setToast(false), 5000);
    return () => window.clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <>
      <p ref={ref} className="flash">
        {msg}
      </p>
      {createPortal(
        <div className={`toast${toast ? ' show' : ''}`} role="status" aria-live="polite" onClick={() => setToast(false)}>
          {msg}
        </div>,
        document.body,
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Bottom sheet: a focus-trapped confirmation, dismissible, above the home indicator
// ---------------------------------------------------------------------------

export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const first = box.current?.querySelector<HTMLElement>('[data-autofocus], button, [href], input, select');
    first?.focus({ preventScroll: true });
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
      (opener.current as HTMLElement | null)?.focus?.({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
    if (e.key !== 'Tab' || !box.current) return;
    const f = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')];
    if (!f.length) return;
    const i = f.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && i <= 0) {
      e.preventDefault();
      f[f.length - 1].focus();
    } else if (!e.shiftKey && i === f.length - 1) {
      e.preventDefault();
      f[0].focus();
    }
  };
  return createPortal(
    <div className="sheet-wrap" onKeyDown={onKey}>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} ref={box}>
        <span className="sheet-grab" aria-hidden="true" />
        <h2 id={id} className="sheet-title">
          {title}
        </h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

export function BackButton({ onClick, children = 'Back' }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button className="link back" onClick={onClick}>
      ← {children}
    </button>
  );
}

/** "Top" after about two screens of scroll. */
export function TopButton() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setShow(window.scrollY > window.innerHeight * 2));
    };
    window.addEventListener('scroll', on, { passive: true });
    on();
    return () => {
      window.removeEventListener('scroll', on);
      cancelAnimationFrame(raf);
    };
  }, []);
  if (!show) return null;
  return (
    <button
      className="to-top"
      aria-label="Back to the top"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
        document.querySelector<HTMLElement>('main h2, main h3')?.focus?.({ preventScroll: true });
      }}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

const ICON: Record<string, ReactNode> = {
  inbox: (
    <>
      <path d="M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5" />
      <path d="M5.5 5h13l2 8.5V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-5.5z" />
    </>
  ),
  paper: (
    <>
      <path d="M4 5h13v14H6a2 2 0 0 1-2-2z" />
      <path d="M17 9h3v8a2 2 0 0 1-2 2h-1" />
      <path d="M7 9h7M7 12.5h7M7 16h4" />
    </>
  ),
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" />,
  office: (
    <>
      <rect x="3.5" y="7" width="17" height="12.5" rx="1.5" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17" />
    </>
  ),
  ledger: (
    <>
      <path d="M5 4.5h11.5a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2z" />
      <path d="M5 17a2 2 0 0 1 2-2h11.5M9 8.5h6M9 11.5h4" />
    </>
  ),
  timeline: (
    <>
      <path d="M12 3v18" />
      <circle cx="12" cy="7" r="2.2" />
      <circle cx="12" cy="17" r="2.2" />
      <path d="M14.5 7H20M4 17h5.5" />
    </>
  ),
  awards: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
      <path d="M8 6H4.5a3 3 0 0 0 3.5 4M16 6h3.5a3 3 0 0 1-3.5 4M12 13v4M8.5 20h7M10 17h4v3h-4z" />
    </>
  ),
};

export function Icon({ name }: { name: keyof typeof ICON }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {ICON[name]}
    </svg>
  );
}
