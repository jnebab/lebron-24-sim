import type { ReactNode } from 'react';
import { SEASONS, actAt, seasonLabel, teamName } from '../game/data';
import { outcome, points, type Goal } from '../game/plan';
import { status, type Word } from '../game/status';
import type { GameState } from '../game/types';
import { useFx } from './fx';
import { Meters } from './Meters';
import { MandateLine } from './Owner';
import { useCount } from './simple';
import { openGlossary } from './Term';

/** What the header calls the number the Season tab is watching */
const GOAL_SHORT: Record<Goal, string> = { 0: 'Wins', 1: 'Playoffs', 2: 'Round 2', 3: 'Conf. finals', 4: 'Finals', 5: 'Title' };

interface Props {
  game: GameState;
  /** The chance to show; none between windows and in the playoffs */
  goal: Goal | null;
  open: boolean;
  setOpen: (open: boolean) => void;
  onOwner: () => void;
  onRestart: () => void;
}

/** The team, the year and the state of things in words. Tap for the exact numbers and the menu. */
export function Header({ game, goal, open, setOpen, onOwner, onRestart }: Props) {
  const live = game.phase === 'offseason' || game.phase === 'midseason';
  const over = game.phase === 'finale';
  const act = actAt(game.idx);
  const [fx, setFx] = useFx();
  return (
    <header className={`top${open ? ' open' : ''}`}>
      <button className="top-bar" aria-expanded={open} aria-controls="top-more" onClick={() => setOpen(!open)}>
        <span className="tb-where">
          <b>{teamName(game.teamId)}</b> · {seasonLabel(game.idx)} · Year {game.idx + 1} of {SEASONS}
        </span>
        {!over && <StatusLine game={game} goal={live ? goal : null} />}
        <span className="tb-more" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18">
            <path d="m6 9.5 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="sr">{open ? 'Hide' : 'Show'} the exact numbers and the menu</span>
      </button>
      {open && (
        <div className="top-more" id="top-more">
          {!over && <Meters game={game} />}
          {live && <MandateLine game={game} onOpen={onOwner} />}
          <p className="act">
            Act {act.n} of 4: {act.name}
          </p>
          <button className="switch" role="switch" aria-checked={fx} onClick={() => setFx(!fx)}>
            <span>3D scenes</span>
            <i aria-hidden="true" />
          </button>
          <div className="top-row">
            <button className="link" onClick={() => openGlossary()}>
              How this game works
            </button>
            <button className="link restart" onClick={onRestart}>
              New career
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

function StatusLine({ game, goal }: { game: GameState; goal: Goal | null }) {
  const s = status(game);
  return (
    <span className="words">
      {goal !== null && <Chance game={game} goal={goal} />}
      <Cell label="LeBron" w={s.lebron} />
      <Cell label="Owner" w={s.owner} />
      <Cell label="Body" w={s.body} />
      <Cell label="Chips">{s.chips}</Cell>
    </span>
  );
}

function Chance({ game, goal }: { game: GameState; goal: Goal }) {
  const o = outcome(game);
  const shown = useCount(goal ? points(o.reach[goal]) : Math.round(o.wins));
  return (
    <Cell label={GOAL_SHORT[goal]}>
      {shown}
      {goal ? '%' : ''}
    </Cell>
  );
}

function Cell({ label, w, children }: { label: string; w?: Word; children?: ReactNode }) {
  return (
    <span className={`word${w ? ` is-${w.tone}` : ''}`}>
      <span className="word-l">{label}</span> <b>{w ? w.short ?? w.word : children}</b>
    </span>
  );
}
