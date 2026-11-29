import { useEffect, useState } from 'react';
import { SEASONS, actAt, seasonLabel, teamName } from '../game/data';
import { SAVE_VERSION, advance, choose, newGame, repairSave } from '../game/engine';
import type { GameState } from '../game/types';
import { Awards } from './Awards';
import { Finale } from './Finale';
import { Inbox } from './Inbox';
import { Ledger, Timeline } from './Ledger';
import { Meters } from './Meters';
import { Recap } from './Recap';
import { Roster } from './Roster';
import { Title } from './Title';
import { TradeDesk } from './TradeDesk';
import { DraftRoom } from './DraftRoom';
import { FreeAgency } from './FreeAgency';
import { Coach } from './Coach';
import { MandateLine, Owner } from './Owner';

const SAVE_KEY = 'twentyfour-seasons.save';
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

function load(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const s = raw ? (JSON.parse(raw) as GameState) : null;
    return s && s.version === SAVE_VERSION ? repairSave(s) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [game, setGame] = useState<GameState | null>(load);
  const [tab, setTab] = useState<Tab>('desk');
  const [rosterView, setRosterView] = useState<OfficeView>('roster');
  const [deskFocus, setDeskFocus] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (game) localStorage.setItem(SAVE_KEY, JSON.stringify(game));
      else localStorage.removeItem(SAVE_KEY);
    } catch {
      // Storage can be unavailable (private mode); the game still works for the session.
    }
  }, [game]);

  if (!game) return <Title onStart={(mode) => setGame(newGame(mode, Date.now() % 2147483647))} />;

  const step = () => {
    setGame(advance(game));
    setDeskFocus(null);
    window.scrollTo({ top: 0 });
  };
  const openDesk = (focus: string | null = null) => {
    setDeskFocus(focus);
    setRosterView('desk');
    setTab('roster');
    window.scrollTo({ top: 0 });
  };
  const openOffice = (view: OfficeView) => {
    setRosterView(view);
    setTab('roster');
    window.scrollTo({ top: 0 });
  };
  const deskAvailable = game.phase === 'offseason' || game.phase === 'midseason';
  const restart = () => {
    if (game.phase === 'finale' || window.confirm('Abandon this career and start over?')) {
      setGame(null);
      setTab('desk');
    }
  };

  const act = actAt(game.idx);
  // [id, label, short label for narrow screens]
  const desk = game.phase === 'recap' ? ['Front page', 'Paper'] : game.phase === 'finale' ? ['Retrospective', 'Career'] : ['Inbox', 'Inbox'];
  const tabs: [Tab, string, string][] = [
    ['desk', desk[0], desk[1]],
    ['roster', 'Front office', 'Office'],
    ['ledger', 'Ledger', 'Ledger'],
    ['timeline', 'Timeline', 'Timeline'],
    ['awards', 'Awards', 'Awards'],
  ];

  return (
    <div className="app">
      <header className="top">
        <div className="top-row">
          <span className="wordmark">24 Seasons</span>
          <button className="link" onClick={restart}>
            New career
          </button>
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
        {(game.phase === 'offseason' || game.phase === 'midseason') && <MandateLine game={game} onOpen={() => openOffice('owner')} />}
        <nav className="tabs" aria-label="Views">
          {tabs.map(([id, label, short]) => (
            <button key={id} className={tab === id ? 'on' : ''} aria-current={tab === id} onClick={() => setTab(id)}>
              {label === short ? (
                label
              ) : (
                <>
                  <span className="long">{label}</span>
                  <span className="short">{short}</span>
                </>
              )}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {tab === 'roster' && (
          <section>
            <nav className="seg office" aria-label="Front office">
              {OFFICE_VIEWS.map(([id, long, short]) => (
                <button key={id} className={rosterView === id ? 'on' : ''} aria-current={rosterView === id} onClick={() => setRosterView(id)}>
                  <span className="long">{long}</span>
                  <span className="short">{short}</span>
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
          (game.phase === 'recap' ? (
            <Recap game={game} onNext={step} />
          ) : game.phase === 'finale' ? (
            <Finale game={game} onRestart={restart} />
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
    </div>
  );
}
