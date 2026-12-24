import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SEASONS, actAt, seasonLabel, teamName } from '../game/data';
import { advance, choose, newGame } from '../game/engine';
import { hotSeat, staffStatus } from '../game/coach';
import { draftStatus } from '../game/draft';
import { faStatus, ownFreeAgents } from '../game/freeagency';
import { currentMandate, defaultMandate } from '../game/owner';
import { deskOffers, offerState, windowStatus } from '../game/trades';
import type { GameState } from '../game/types';
import { shelvable } from '../game/shelf';
import { Awards } from './Awards';
import { Finale } from './Finale';
import { Inbox } from './Inbox';
import { Icon, Sheet, TopButton } from './kit';
import { Ledger, Timeline } from './Ledger';
import { Meters, MetersCompact } from './Meters';
import { popToRoot, unwindNav, useNavView } from './nav';
import { reducedMotion } from './phone';
import { Playoffs } from './Playoffs';
import { Recap } from './Recap';
import { Roster } from './Roster';
import { Title } from './Title';
import { TradeDesk } from './TradeDesk';
import { DraftRoom } from './DraftRoom';
import { FreeAgency } from './FreeAgency';
import { Coach } from './Coach';
import { MandateLine, Owner } from './Owner';
import { Glossary } from './Glossary';
import { openGlossary, setGlossaryOpener } from './Term';
import { BackupLink } from './SaveCare';
import { useSave } from './useSave';

type Tab = 'desk' | 'roster' | 'ledger' | 'timeline' | 'awards';
export type OfficeView = 'roster' | 'desk' | 'draft' | 'fa' | 'owner' | 'coach';
const OFFICE_VIEWS: [OfficeView, string, string][] = [
  ['roster', 'Roster', 'Roster'],
  ['desk', 'Trade desk', 'Trades'],
  ['draft', 'Draft room', 'Draft'],
  ['fa', 'Free agency', 'Signings'],
  ['owner', 'Owner', 'Owner'],
  ['coach', 'Head coach', 'Coach'],
];

/** Something to act on in each office view (a dot on its chip; the reason goes to screen readers). */
function officeDots(game: GameState): Partial<Record<OfficeView, string>> {
  const out: Partial<Record<OfficeView, string>> = {};
  const live = game.phase === 'offseason' || game.phase === 'midseason';
  if (!live) return out;
  if (windowStatus(game).open && deskOffers(game).some((o) => offerState(game, o).state === 'open')) out.desk = 'Offers waiting on your desk';
  const d = draftStatus(game);
  if (d.open && d.room?.slot && !d.room.done) out.draft = 'Your pick is still to make';
  if (faStatus(game).open && ownFreeAgents(game).length > 0) out.fa = 'Free agents of yours to decide on';
  if (game.phase === 'offseason') {
    const m = currentMandate(game) ?? defaultMandate(game);
    if (m && !m.agreed) out.owner = 'The mandate is not agreed';
  }
  if (hotSeat(game).hot && staffStatus(game).open) out.coach = 'Your coach is on the hot seat';
  return out;
}

export function App() {
  const { game, setGame, restart: endCareer, problem, problemRaw } = useSave();
  const [tab, setTab] = useState<Tab>('desk');
  const [rosterView, setRosterView] = useState<OfficeView>('roster');
  const [deskFocus, setDeskFocus] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [more, setMore] = useState(false);
  const memo = useRef(new Map<string, number>());
  const restore = useRef<number | null>(null);
  const officeNav = useRef<HTMLElement>(null);
  const screen = tab === 'roster' ? `office:${rosterView}` : tab;
  // The glossary is a pushed view over whatever screen you were on: back and the edge swipe return to it.
  const gl = useNavView<string>('glossary', '', (v) => v);
  const glossOpen = gl.view !== '';
  useEffect(() => {
    setGlossaryOpener((id) => {
      setMore(false);
      if (gl.view) gl.replace(id || '*');
      else gl.push(id || '*');
    });
    return () => setGlossaryOpener(null);
  });

  // A reload that landed on a pushed card: start from the screen's root.
  useEffect(() => unwindNav(), []);

  // Each tab and office view comes back where it was left.
  useLayoutEffect(() => {
    if (restore.current === null) return;
    window.scrollTo(0, restore.current);
    restore.current = null;
  }, [screen, game?.idx, game?.phase]);

  // The active office chip stays in view in the scrolling row.
  useEffect(() => {
    const nav = officeNav.current;
    const b = nav?.querySelector<HTMLElement>('button.on');
    if (!nav || !b || nav.scrollWidth <= nav.clientWidth) return;
    if (b.offsetLeft < nav.scrollLeft + 8) nav.scrollLeft = b.offsetLeft - 16;
    else if (b.offsetLeft + b.offsetWidth > nav.scrollLeft + nav.clientWidth - 8) nav.scrollLeft = b.offsetLeft + b.offsetWidth - nav.clientWidth + 16;
  }, [screen]);

  if (!game) return <Title onStart={(mode) => setGame(newGame(mode, Date.now() % 2147483647))} problem={problem} problemRaw={problemRaw} />;

  /** Switch screens. `top`: a genuinely new screen (opened from a card in the inbox), not a return to one. */
  const show = (t: Tab, v: OfficeView = rosterView, top = false) => {
    const next = t === 'roster' ? `office:${v}` : t;
    setMore(false);
    if (next === screen && !top) {
      // Tapping the tab you are on: back to its root, then to the top (as iOS does).
      if (!popToRoot()) window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
      return;
    }
    if (!glossOpen) memo.current.set(screen, window.scrollY);
    if (glossOpen) gl.reset('', true);
    else unwindNav();
    restore.current = top ? 0 : memo.current.get(next) ?? 0;
    setTab(t);
    if (t === 'roster') setRosterView(v);
  };

  const step = () => {
    setGame(advance(game));
    setDeskFocus(null);
    memo.current.clear();
    unwindNav();
    window.scrollTo({ top: 0 });
  };
  const openDesk = (focus: string | null = null) => {
    setDeskFocus(focus);
    show('roster', 'desk', true);
  };
  const openOffice = (view: OfficeView) => show('roster', view, true);
  const deskAvailable = game.phase === 'offseason' || game.phase === 'midseason';
  const restart = () => {
    setAsking(false);
    if (glossOpen) gl.reset('', true);
    else unwindNav();
    memo.current.clear();
    endCareer();
    setTab('desk');
  };
  const askRestart = () => (game.phase === 'finale' ? restart() : setAsking(true));

  const act = actAt(game.idx);
  const live = game.phase === 'offseason' || game.phase === 'midseason';
  const toAnswer = live ? game.inbox.filter((i) => !i.resolved).length : 0;
  const dots = officeDots(game);
  // [id, label, short label for narrow screens, icon]
  const desk = game.phase === 'playoffs' ? ['Playoffs', 'Playoffs', 'star'] : game.phase === 'recap' ? ['Front page', 'Paper', 'paper'] : game.phase === 'finale' ? ['Retrospective', 'Career', 'star'] : ['Inbox', 'Inbox', 'inbox'];
  const tabs: [Tab, string, string, Parameters<typeof Icon>[0]['name']][] = [
    ['desk', desk[0], desk[1], desk[2]],
    ['roster', 'Front office', 'Office', 'office'],
    ['ledger', 'Ledger', 'Ledger', 'ledger'],
    ['timeline', 'Timeline', 'Timeline', 'timeline'],
    ['awards', 'Awards', 'Awards', 'awards'],
  ];

  return (
    <div className="app">
      <header className={`top${more ? ' open' : ''}`}>
        {/* Phones: one compact line under the Dynamic Island; tap for the full header. */}
        <button className="top-bar" aria-expanded={more} aria-controls="top-more" onClick={() => setMore(!more)}>
          <span className="tb-where">
            <b>{teamName(game.teamId)}</b> · {seasonLabel(game.idx)} · Year {game.idx + 1}/{SEASONS}
          </span>
          {game.phase !== 'finale' && <MetersCompact game={game} />}
          <span className="tb-more" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="m6 9.5 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="sr">{more ? 'Hide' : 'Show'} the meters in full, the mandate and the menu</span>
        </button>
        <div className="top-more" id="top-more">
          <div className="top-row">
            <span className="wordmark">24 Seasons</span>
            <span className="top-links">
              <BackupLink />
              <button className="link restart" onClick={askRestart}>
                New career
              </button>
            </span>
          </div>
          <div className="where">
            <strong>{teamName(game.teamId)}</strong>
            <span>
              Year {game.idx + 1} of {SEASONS} · {seasonLabel(game.idx)}
            </span>
            <span className="act">
              Act {act.n}: {act.name}
            </span>
          </div>
          {game.phase !== 'finale' && <Meters game={game} />}
          {live && <MandateLine game={game} onOpen={() => openOffice('owner')} />}
          <button className="link glossary-link" onClick={() => openGlossary()}>
            How this game works
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Views">
        {tabs.map(([id, label, short, icon]) => (
          <button key={id} className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => show(id)}>
            <Icon name={icon} />
            <span className="tab-label">
              {label === short ? (
                label
              ) : (
                <>
                  <span className="long">{label}</span>
                  <span className="short">{short}</span>
                </>
              )}
            </span>
            {id === 'desk' && toAnswer > 0 && (
              <span className="badge" aria-label={`, ${toAnswer} to answer`}>
                {toAnswer}
              </span>
            )}
          </button>
        ))}
      </nav>

      <main className={glossOpen ? 'gl-open' : undefined}>
        {glossOpen && <Glossary focus={gl.view} onBack={gl.back} />}
        {tab === 'roster' && (
          <section>
            <nav className="seg office" aria-label="Front office" ref={officeNav}>
              {OFFICE_VIEWS.map(([id, long, short]) => (
                <button
                  key={id}
                  className={rosterView === id ? 'on' : ''}
                  aria-current={rosterView === id ? 'page' : undefined}
                  aria-describedby={dots[id] ? `dot-${id}` : undefined}
                  onClick={() => show('roster', id)}
                >
                  <span className="long">{long}</span>
                  <span className="short">{short}</span>
                  {dots[id] && (
                    <span className="dot" id={`dot-${id}`} aria-hidden="true">
                      <span className="sr">{dots[id]}</span>
                    </span>
                  )}
                </button>
              ))}
            </nav>
            {rosterView === 'roster' && <Roster game={game} onChange={setGame} onOpenDesk={deskAvailable ? () => openDesk() : undefined} />}
            {rosterView === 'desk' && <TradeDesk key={`${game.idx}:${game.phase}:${deskFocus ?? ''}`} game={game} onChange={setGame} focus={deskFocus} />}
            {rosterView === 'draft' && <DraftRoom key={`${game.idx}:${game.phase}:${game.teamId}`} game={game} onChange={setGame} />}
            {rosterView === 'fa' && <FreeAgency key={`${game.idx}:${game.phase}:${game.teamId}`} game={game} onChange={setGame} />}
            {rosterView === 'coach' && <Coach key={`${game.idx}:${game.phase}:${game.teamId}`} game={game} onChange={setGame} />}
            {rosterView === 'owner' && <Owner key={`${game.idx}:${game.phase}:${game.teamId}`} game={game} onChange={setGame} />}
          </section>
        )}
        {tab === 'ledger' && <Ledger game={game} />}
        {tab === 'timeline' && <Timeline game={game} />}
        {tab === 'awards' && <Awards game={game} />}
        {tab === 'desk' &&
          (game.phase === 'playoffs' ? (
            <Playoffs game={game} onChange={setGame} onDone={step} />
          ) : game.phase === 'recap' ? (
            <Recap game={game} onNext={step} />
          ) : game.phase === 'finale' ? (
            <Finale game={game} onRestart={askRestart} />
          ) : (
            <Inbox
              game={game}
              onChoose={(item, choice) => {
                const next = choose(game, item, choice);
                setGame(next);
                // "Go after a star" and "Go and get him" open the desk (his card first, when he named one).
                if (next !== game && (choice === 'desk' || choice === 'pursue')) openDesk(choice === 'pursue' ? next.want ?? null : null);
              }}
              onOpenDesk={deskAvailable ? () => openDesk(game.want ?? null) : undefined}
              onOpenOffice={openOffice}
              onNext={step}
            />
          ))}
      </main>

      <footer className="fine">An unofficial fan-made alternate history. Not affiliated with the NBA, its teams or any player. Every message and quote is fiction.</footer>

      <TopButton />
      <Sheet open={asking} title="Abandon this career?" onClose={() => setAsking(false)}>
        <p className="note">
          {teamName(game.teamId)}, year {game.idx + 1} of {SEASONS}. Starting over ends this career; you cannot pick it up again.{' '}
          {shelvable(game) ? 'It will be kept under past careers, on the title screen.' : 'It is too short to be kept under past careers.'}
        </p>
        <div className="sheet-actions">
          <button className="primary wide" data-autofocus onClick={() => setAsking(false)}>
            Keep playing
          </button>
          <button className="primary alt wide danger" onClick={restart}>
            Abandon it and start over
          </button>
        </div>
      </Sheet>
    </div>
  );
}

