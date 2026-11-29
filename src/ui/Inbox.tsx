import { useState } from 'react';
import { FIRST_YEAR, actAt, seasonLabel } from '../game/data';
import { inboxDone, isLocked } from '../game/engine';
import { EVENTS } from '../game/events';
import { MAX_TRADES, windowStatus } from '../game/trades';
import type { GameState } from '../game/types';
import { Deltas } from './Meters';

interface Props {
  game: GameState;
  onChoose: (itemId: string, choiceId: string) => void;
  onNext: () => void;
  /** Open the trade desk (offered in the summer and at the deadline) */
  onOpenDesk?: () => void;
}

export function Inbox({ game, onChoose, onNext, onOpenDesk }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const firstOpen = game.inbox.find((i) => !i.resolved && !isLocked(game, i.id))?.id ?? null;
  const pickedItem = game.inbox.find((i) => i.id === picked);
  const openId = pickedItem && !isLocked(game, pickedItem.id) ? picked : firstOpen;

  const act = actAt(game.idx);
  const summer = game.phase === 'offseason';
  const done = inboxDone(game);
  const left = game.inbox.filter((i) => !i.resolved).length;

  return (
    <section>
      {summer && game.idx === act.from && (
        <div className="actcard">
          <p className="kicker">Act {act.n}</p>
          <h2>{act.name}</h2>
          <p>{act.brief}</p>
        </div>
      )}
      <h2 className="phase">{summer ? `Summer of ${FIRST_YEAR + game.idx}` : `Midseason, ${seasonLabel(game.idx)}`}</h2>

      <ul className="inbox">
        {game.inbox.map((item) => {
          const ev = EVENTS[item.id];
          const locked = isLocked(game, item.id);
          const open = item.id === openId;
          return (
            <li key={item.id} className={`msg${open ? ' open' : ''}${item.resolved ? ' done' : ''}${locked ? ' locked' : ''}`}>
              <button className="msg-head" disabled={locked} aria-expanded={open} onClick={() => setPicked(item.id)}>
                <span className="from">
                  {ev.from}
                  {ev.hinge && <em className="hinge">Hinge</em>}
                </span>
                <span className="subject">{ev.subject(game)}</span>
                <span className="status">{item.resolved ? 'Answered' : locked ? 'Answer the message above first' : 'Needs your reply'}</span>
              </button>

              {open && !item.resolved && (
                <div className="msg-body">
                  <p className="text">{ev.body(game)}</p>
                  <div className="choices">
                    {ev.choices(game).map((c) => {
                      const short = (c.needAssets ?? 0) > game.assets;
                      return (
                        <button key={c.id} className="choice" disabled={short} onClick={() => onChoose(item.id, c.id)}>
                          {c.label}
                          <small>{short ? `Needs ${c.needAssets} picks & cap (you have ${game.assets})` : c.hint}</small>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {item.resolved && (
                <div className="msg-body">
                  <p className="reply">You: {item.resolved.label}</p>
                  <p className="text">{item.resolved.outcome}</p>
                  <Deltas deltas={item.resolved.deltas} />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {onOpenDesk && (
        <button className="card desk-link" onClick={onOpenDesk}>
          <span className="kicker">{summer ? 'Summer trade window' : 'Trade deadline'}</span>
          <b>Open the Trade Desk</b>
          <small>
            {windowStatus(game).open
              ? `Market, scouting cards and offers. ${windowStatus(game).left} of ${MAX_TRADES} deals left in this window. Optional: the season does not wait on it.`
              : windowStatus(game).reason}
          </small>
        </button>
      )}

      <button className="primary wide" disabled={!done} onClick={onNext}>
        {summer ? 'Start the season' : 'Play out the season'}
        {!done && <small>{left} {left === 1 ? 'message' : 'messages'} still to answer</small>}
      </button>
    </section>
  );
}
