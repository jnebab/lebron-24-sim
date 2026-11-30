import { picksAndCap } from '../game/prices';
import { useEffect, useRef, useState } from 'react';
import { FIRST_YEAR, actAt, seasonLabel } from '../game/data';
import { inboxDone, isLocked } from '../game/engine';
import { EVENTS } from '../game/events';
import { MAX_TRADES, deskOffers, offerState, windowStatus } from '../game/trades';
import { draftStatus } from '../game/draft';
import { MAX_BIDS, faStatus, freeAgents, ownFreeAgents } from '../game/freeagency';
import { HingeScout } from './HingeScout';
import type { GameState } from '../game/types';
import { Deltas, firstOf } from './Meters';
import { FloorCards } from './FloorCards';
import { StickyAction } from './kit';
import { Hint } from './Hint';
import { Term } from './Term';

interface Props {
  game: GameState;
  onChoose: (itemId: string, choiceId: string) => void;
  onNext: () => void;
  /** Open the trade desk (offered in the summer and at the deadline) */
  onOpenDesk?: () => void;
  /** Open the draft room, the free-agency board or the owner's mandate (summer), the head coach or the rotation */
  onOpenOffice?: (view: 'draft' | 'fa' | 'owner' | 'coach' | 'roster') => void;
}

export function Inbox({ game, onChoose, onNext, onOpenDesk, onOpenOffice }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const firstOpen = game.inbox.find((i) => !i.resolved && !isLocked(game, i.id))?.id ?? null;
  const pickedItem = game.inbox.find((i) => i.id === picked);
  const openId = pickedItem && !isLocked(game, pickedItem.id) ? picked : firstOpen;

  const act = actAt(game.idx);
  const summer = game.phase === 'offseason';
  const done = inboxDone(game);
  const left = game.inbox.filter((i) => !i.resolved).length;
  // The first chip of each meter on this screen explains itself on tap; the rest stay plain.
  const seenChips = new Set<string>();

  // When the open message changes after a reply or a tap, bring its top into view (under the sticky header).
  const items = useRef(new Map<string, HTMLLIElement>());
  const shown = useRef(openId);
  useEffect(() => {
    if (shown.current === openId) return;
    shown.current = openId;
    const el = openId ? items.current.get(openId) : null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const top = document.querySelector('header.top')?.getBoundingClientRect().bottom ?? 0;
    if (r.top < Math.max(0, top) || r.top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'start' });
  }, [openId]);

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
      <Hint id="inbox">Your messages for this window. Answer each one: every reply moves the five meters at the top. Tap a dotted word to see what it means.</Hint>

      <ul className="inbox">
        {game.inbox.map((item) => {
          const ev = EVENTS[item.id];
          const locked = isLocked(game, item.id);
          const open = item.id === openId;
          return (
            <li
              key={item.id}
              ref={(el) => {
                if (el) items.current.set(item.id, el);
                else items.current.delete(item.id);
              }}
              className={`msg${open ? ' open' : ''}${item.resolved ? ' done' : ''}${locked ? ' locked' : ''}`}>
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
                  {ev.hinge && (
                    <p className="note">
                      <Term id="hinge">Hinge season</Term>: this answer can bend the career away from the real one.
                    </p>
                  )}
                  <HingeScout game={game} itemId={item.id} />
                  {item.id === 'mandate' && onOpenOffice && (
                    <button className="link negotiate" onClick={() => onOpenOffice('owner')}>
                      Negotiate on the Owner screen: every lever, its price and his answer
                    </button>
                  )}
                  <div className="choices">
                    {ev.choices(game).map((c) => {
                      const short = (c.needAssets ?? 0) > game.assets;
                      return (
                        <button key={c.id} className="choice" disabled={short} onClick={() => onChoose(item.id, c.id)}>
                          {c.label}
                          <small>{short ? `Needs ${picksAndCap(c.needAssets ?? 0)} (you have ${game.assets})` : c.hint}</small>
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
                  <Deltas deltas={item.resolved.deltas} terms={firstOf(seenChips, item.resolved.deltas)} />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {onOpenDesk && <OffersCard game={game} open={onOpenDesk} />}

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

      {summer && onOpenOffice && <OfficeCards game={game} open={onOpenOffice} />}
      {onOpenOffice && <FloorCards game={game} open={onOpenOffice} />}

      <StickyAction
        onPill={() => {
          const id = game.inbox.find((i) => !i.resolved && !isLocked(game, i.id))?.id;
          if (!id) return;
          setPicked(id);
          const el = items.current.get(id);
          el?.scrollIntoView({ block: 'start' });
          el?.querySelector<HTMLElement>('.msg-head')?.focus({ preventScroll: true });
        }}
      >
        <button className="primary wide" disabled={!done} onClick={onNext}>
          {summer ? 'Start the season' : 'Play out the season'}
          {!done && <small>{left} {left === 1 ? 'message' : 'messages'} still to answer</small>}
        </button>
      </StickyAction>
    </section>
  );
}

/** "Offers on your desk": other teams' proposals this window, answered on the Trade Desk. */
function OffersCard({ game, open }: { game: GameState; open: () => void }) {
  const offers = deskOffers(game);
  const live = offers.filter((o) => ['open', 'waiting'].includes(offerState(game, o).state));
  if (!offers.length) return null;
  return (
    <button className="card desk-link offers-card" onClick={open}>
      <span className="kicker">Offers on your desk</span>
      <b>
        {live.length ? `${live.length} ${live.length === 1 ? 'team has' : 'teams have'} made you an offer` : 'No offers waiting'}
      </b>
      <small>{live.length ? live.map((o) => o.pitch).join(' ') : 'You have answered every offer this window.'} Accept, counter or decline on the Trade Desk.</small>
    </button>
  );
}

/** The summer's optional rooms: the draft and free agency. Neither blocks the season. */
function OfficeCards({ game, open }: { game: GameState; open: (view: 'draft' | 'fa') => void }) {
  const d = draftStatus(game);
  const f = faStatus(game);
  const room = d.room;
  const own = ownFreeAgents(game).length;
  const pool = freeAgents(game).length;
  return (
    <>
      {room && (
        <button className="card desk-link" onClick={() => open('draft')}>
          <span className="kicker">The {FIRST_YEAR + game.idx} draft</span>
          <b>Open the draft room</b>
          <small>
            {room.done
              ? 'The draft is over: see how the first round went.'
              : d.open
                ? `${room.slot ? `Your pick: No. ${room.slot}.` : 'You have no pick this year.'} Prospect cards, scouting reports, and offers to move up or down. Optional: the scouting director picks for you if you do not.`
                : d.reason}
          </small>
        </button>
      )}
      <button className="card desk-link" onClick={() => open('fa')}>
        <span className="kicker">Free agency</span>
        <b>Open the free-agency board</b>
        <small>
          {f.open
            ? `${pool} ${pool === 1 ? 'star' : 'stars'} on the market${own ? `, ${own} of your own to re-sign` : ''}. Cap sheet, signing chances and ${f.bidsLeft} of ${MAX_BIDS} offers left. Optional.`
            : f.reason}
        </small>
      </button>
    </>
  );
}
