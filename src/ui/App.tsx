import { useEffect, useState } from 'react';
import { SEASONS, actAt, seasonLabel, teamName } from '../game/data';
import { SAVE_VERSION, advance, choose, newGame } from '../game/engine';
import type { GameState } from '../game/types';
import { Awards } from './Awards';
import { Finale } from './Finale';
import { Inbox } from './Inbox';
import { Ledger, Timeline } from './Ledger';
import { Meters } from './Meters';
import { Recap } from './Recap';
import { Roster } from './Roster';
import { Title } from './Title';

const SAVE_KEY = 'twentyfour-seasons.save';
type Tab = 'desk' | 'roster' | 'ledger' | 'timeline' | 'awards';

function load(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const s = raw ? (JSON.parse(raw) as GameState) : null;
    return s && s.version === SAVE_VERSION ? s : null;
  } catch {
    return null;
  }
}

export function App() {
  const [game, setGame] = useState<GameState | null>(load);
  const [tab, setTab] = useState<Tab>('desk');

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
    window.scrollTo({ top: 0 });
  };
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
    ['roster', 'Roster', 'Roster'],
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
        {tab === 'roster' && <Roster game={game} />}
        {tab === 'ledger' && <Ledger game={game} />}
        {tab === 'timeline' && <Timeline game={game} />}
        {tab === 'awards' && <Awards game={game} />}
        {tab === 'desk' &&
          (game.phase === 'recap' ? (
            <Recap game={game} onNext={step} />
          ) : game.phase === 'finale' ? (
            <Finale game={game} onRestart={restart} />
          ) : (
            <Inbox game={game} onChoose={(item, choice) => setGame(choose(game, item, choice))} onNext={step} />
          ))}
      </main>

      <footer className="fine">An unofficial fan-made alternate history. Not affiliated with the NBA, its teams or any player. Every message and quote is fiction.</footer>
    </div>
  );
}
