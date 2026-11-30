import { useEffect, useMemo, useState } from 'react';
import { ENTRIES, GROUPS, inGroup, type Entry, type GroupId } from './glossary';
import { BackButton } from './kit';
import { TermBody } from './Term';

/** Plain words first: what you do each year, and what wins titles or loses your job. */
function InSixtySeconds() {
  return (
    <div className="card gl-intro">
      <h3>The game in 60 seconds</h3>
      <dl>
        <div>
          <dt>Each summer</dt>
          <dd>
            Read your messages in the Inbox. Every reply moves the five meters at the top: trust, cast, picks and cap, owner patience and mileage. Then, if you want, use the Front office: draft a player, sign free agents, trade for a star, set the rotation. Agree the owner’s terms for the season, then tap Start the season.
          </dd>
        </div>
        <div>
          <dt>At the trade deadline</dt>
          <dd>One more short inbox, about 50 games in. The Trade Desk, the coach and the rotation open again, and the record so far is locked in. Tap Play out the season.</dd>
        </div>
        <div>
          <dt>What wins titles</dt>
          <dd>A strong cast that fits around LeBron (65 or more is contender level), a LeBron who trusts you, a body that is not worn down, and some luck. Even a 30% favourite misses seven years in ten.</dd>
        </div>
        <div>
          <dt>What gets you fired</dt>
          <dd>Owner patience at 20 or below. It falls when seasons miss the owner’s target and when you spend past his budget. Then LeBron saves your job at a cost, or you follow him to a new team.</dd>
        </div>
      </dl>
      <p className="note model">Every number about a player is this game’s own estimate for an alternate timeline, not a real statistic. Every message and quote is fiction.</p>
    </div>
  );
}

function matches(e: Entry, q: string): boolean {
  const hay = [e.label, e.sub ?? '', e.def, e.id, ...(e.also ?? [])].join(' ').toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/** The searchable glossary. `focus`: a term to open (and scroll to) on arrival. */
export function Glossary({ focus, onBack }: { focus: string; onBack: () => void }) {
  const start = focus && focus !== '*' ? focus : null;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(start ? [start] : []));
  const [groups, setGroups] = useState<Set<GroupId>>(() => new Set(start ? [ENTRIES.find((e) => e.id === start)?.group ?? 'meters'] : ['meters']));
  const [scrollTo, setScrollTo] = useState<string | null>(start);
  const query = q.trim().toLowerCase();

  useEffect(() => {
    document.querySelector<HTMLElement>('.glossary .back')?.focus({ preventScroll: true });
  }, []);

  // Open a term (from a link inside another one) and bring it into view.
  const reveal = (id: string) => {
    const e = ENTRIES.find((x) => x.id === id);
    if (!e) return;
    setQ('');
    setOpen((s) => new Set(s).add(id));
    setGroups((s) => new Set(s).add(e.group));
    setScrollTo(id);
  };

  useEffect(() => {
    if (!scrollTo) return;
    const el = document.getElementById(`g-${scrollTo}`);
    if (el) el.scrollIntoView({ block: 'start' });
    setScrollTo(null);
  }, [scrollTo, open, groups]);

  const shown = useMemo(() => GROUPS.map((g) => ({ g, list: inGroup(g.id).filter((e) => !query || matches(e, query)) })), [query]);
  const total = shown.reduce((a, x) => a + x.list.length, 0);

  return (
    <section className="glossary" aria-label="Glossary">
      <BackButton onClick={onBack}>Back</BackButton>
      <h2>How this game works</h2>
      <InSixtySeconds />
      <label className="gl-search">
        <span className="sr">Search the glossary</span>
        <input type="search" placeholder="Search: trust, cap line, bust risk…" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" autoComplete="off" />
        <small aria-live="polite">{query ? `${total} ${total === 1 ? 'match' : 'matches'}` : `${ENTRIES.length} terms in ${GROUPS.length} groups`}</small>
      </label>
      {total === 0 && <p className="gl-empty">Nothing matches “{q}”. Try a shorter word.</p>}
      {shown
        .filter((x) => x.list.length > 0)
        .map(({ g, list }) => (
          <details
            key={g.id}
            className="gl-group"
            open={!!query || groups.has(g.id)}
            onToggle={(e) => {
              if (query) return;
              const o = (e.currentTarget as HTMLDetailsElement).open;
              setGroups((s) => {
                const n = new Set(s);
                if (o) n.add(g.id);
                else n.delete(g.id);
                return n;
              });
            }}
          >
            <summary>
              <h3>{g.title}</h3>
              <small>
                {list.length} · {g.blurb}
              </small>
            </summary>
            {list.map((e) => (
              <details
                key={e.id}
                id={`g-${e.id}`}
                className="gl-entry"
                open={open.has(e.id)}
                onToggle={(ev) => {
                  const o = (ev.currentTarget as HTMLDetailsElement).open;
                  setOpen((s) => {
                    if (s.has(e.id) === o) return s;
                    const n = new Set(s);
                    if (o) n.add(e.id);
                    else n.delete(e.id);
                    return n;
                  });
                }}
              >
                <summary>
                  <b>
                    {e.label}
                    {e.sub && <small>{e.sub}</small>}
                  </b>
                  <span>{e.def}</span>
                </summary>
                {open.has(e.id) && <TermBody entry={e} onGo={reveal} />}
              </details>
            ))}
          </details>
        ))}
    </section>
  );
}
