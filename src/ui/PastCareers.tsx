import { useState } from 'react';
import { SEASONS } from '../game/data';
import { bestFirst, realCareer, records, type CareerSummary } from '../game/shelf';
import { Sheet } from './kit';
import { forgetCareer, useShelf } from './useSave';
import './save.css';

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const SHOWN = 5;

interface Marks {
  rings: number;
  points: number;
  mvps: number;
}

/** "5 titles · 41,020 points · 3 MVPs", the best of each column marked. */
function Numbers({ c, best }: { c: Marks; best: Marks }) {
  const cell = (value: number, top: number, text: string) => (value > 0 && value === top ? <b className="pc-best">★ {text}</b> : <span>{text}</span>);
  return (
    <span className="pc-nums">
      {cell(c.rings, best.rings, count(c.rings, 'title'))}
      {' · '}
      {cell(c.points, best.points, count(c.points, 'point'))}
      {' · '}
      {cell(c.mvps, best.mvps, count(c.mvps, 'MVP'))}
    </span>
  );
}

interface Props {
  heading?: string;
  /** The career on screen, marked in the list */
  current?: string;
  /** Show nothing at all until there is a past career */
  hideWhenEmpty?: boolean;
}

export function PastCareers({ heading = 'Past careers', current, hideWhenEmpty = false }: Props) {
  const shelf = useShelf();
  const [open, setOpen] = useState<CareerSummary | null>(null);
  const [sure, setSure] = useState(false);
  const [all, setAll] = useState(false);
  const list = bestFirst(shelf.careers);
  if (list.length === 0) {
    if (hideWhenEmpty) return null;
    return (
      <div className="card past">
        <h3>{heading}</h3>
        <p className="note">Nothing here yet. A career is kept when you finish it, or give it up after 3 seasons or more.</p>
      </div>
    );
  }
  const yours = records(list);
  const real = realCareer();
  const best = { rings: Math.max(yours.rings, real.rings), points: Math.max(yours.points, real.points), mvps: Math.max(yours.mvps, real.mvps) };
  const shown = all ? list : list.filter((c, i) => i < SHOWN || c.id === current);
  const close = () => {
    setOpen(null);
    setSure(false);
  };

  return (
    <div className="card past">
      <h3>{heading}</h3>
      <p className="pc-records">
        Your best: {count(yours.rings, 'title')}, {count(yours.points, 'point')}, {count(yours.mvps, 'MVP')}.
      </p>
      <ol className="pc-list">
        {shown.map((c) => (
          <li key={c.id}>
            <button className={`pc-row${c.id === current ? ' current' : ''}`} onClick={() => setOpen(c)}>
              <span className="pc-title">{c.title}</span>
              {c.id === current && <span className="pc-tag">This career</span>}
              <Numbers c={c} best={best} />
              <span className="pc-path">{c.teams.join(', ')}</span>
            </button>
          </li>
        ))}
      </ol>
      {list.length > shown.length && (
        <button className="primary alt wide" onClick={() => setAll(true)}>
          Show all {list.length}
        </button>
      )}
      <div className="pc-real">
        <span className="pc-title">The real career</span>
        <Numbers c={real} best={best} />
        <span className="pc-path">
          {real.teams.join(', ')} · {real.seasons} seasons
        </span>
      </div>

      <Sheet open={!!open} title={open?.title ?? ''} onClose={close}>
        {open && (
          <>
            <p>
              {count(open.rings, 'title')}, {count(open.finals, 'Finals', 'Finals')}, {count(open.mvps, 'MVP')}, {count(open.points, 'point')}. Legacy score {open.legacy}.
            </p>
            <p className="note">
              {open.teams.join(', ')}. {open.finished ? `All ${SEASONS} seasons played` : `${count(open.seasons, 'season')} played, not finished`}. Kept{' '}
              {new Date(open.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}.
            </p>
            {open.bestSeason && (
              <p>
                <b>Best season.</b> {open.bestSeason}.
              </p>
            )}
            {open.turningPoints.length > 0 && (
              <div>
                <h4>Turning points</h4>
                <ul className="moves">
                  {open.turningPoints.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="sheet-actions">
              <button className="primary wide" data-autofocus onClick={close}>
                Close
              </button>
              <button
                className="primary alt wide danger"
                onClick={() => {
                  if (!sure) return setSure(true);
                  forgetCareer(open.id);
                  close();
                }}
              >
                {sure ? 'Tap again to remove it for good' : 'Remove from the shelf'}
              </button>
            </div>
          </>
        )}
      </Sheet>
    </div>
  );
}
