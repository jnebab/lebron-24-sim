import { useMemo, useState } from 'react';
import { depthWord } from '../game/bench';
import { TEAMS, teamLabel, teamName } from '../game/data';
import { hingeOptions } from '../game/events';
import { landingView, stayView, type LandingView } from '../game/freeagency';
import { ownerLine } from '../game/owner';
import { rosterFits } from '../game/league';
import { SYSTEMS, incumbentCoach } from '../game/coach';
import { describeStar } from '../game/players';
import { playerReport } from '../game/scouting';
import { STAR_BY_ID, starValue } from '../game/stars';
import type { GameState } from '../game/types';
import { FitBlock, GradeBars, MetricsBlock, ProjectionBars, pct, projectionRows } from './ScoutBody';

/**
 * His own free agency (2010, 2014, 2018): a read-only scouting view of each
 * destination in the memo. It changes nothing: the memo's options and effects stay
 * exactly as they are.
 */
export function HingeScout({ game, itemId }: { game: GameState; itemId: string }) {
  const options = hingeOptions(game, itemId);
  const [open, setOpen] = useState(false);
  if (!options.length) return null;
  return (
    <details className="hscout" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Scouting view of each destination</summary>
      {open && <Views game={game} itemId={itemId} />}
    </details>
  );
}

function Views({ game, itemId }: { game: GameState; itemId: string }) {
  const views = useMemo(() => [stayView(game), ...hingeOptions(game, itemId).map((d) => landingView(game, d))], [game, itemId]);
  const [card, setCard] = useState<string | null>(null);
  return (
    <div className="hviews">
      <p className="note model">What he would walk into at each team this season: its stars (with the same scouting cards as the Trade Desk), role players, picks & cap, and the coming season there. Model estimates, not real statistics. Read-only: it does not change the choices below.</p>
      {views.map((v, i) => (
        <Destination key={v.teamId} v={v} game={game} stay={i === 0} card={card} setCard={setCard} />
      ))}
    </div>
  );
}

function Destination({ v, game, stay, card, setCard }: { v: LandingView; game: GameState; stay: boolean; card: string | null; setCard: (id: string | null) => void }) {
  const fits = rosterFits(v.arrivals, game.idx);
  return (
    <div className="hdest">
      <p className="hdest-head">
        <b>{stay ? `Stay: ${teamName(v.teamId)}` : teamName(v.teamId)}</b>
        <span className="num">
          {v.season.wins} W · {pct(v.season.titleOdds)} title
        </span>
      </p>
      <dl className="kpis">
        <div>
          <dt>Cast</dt>
          <dd>{v.cast}</dd>
        </div>
        <div>
          <dt>Playoffs</dt>
          <dd>{pct(v.season.playoffOdds)}</dd>
        </div>
        <div>
          <dt>Depth</dt>
          <dd>
            {v.depth}
            <small className="sub">{depthWord(v.depth).toLowerCase()} bench</small>
          </dd>
        </div>
        <div>
          <dt>Picks & cap</dt>
          <dd>{v.assets}</dd>
        </div>
      </dl>
      <CoachLine game={game} teamId={v.teamId} stay={stay} />
      <p className="note owner-note">{ownerLine(v.teamId)}</p>
      {v.arrivals.length === 0 ? (
        <p className="note">No stars on the roster: role players and cap room.</p>
      ) : (
        <ul className="mlist">
          {v.arrivals.map((id) => {
            const key = `${v.teamId}:${id}`;
            return (
              <li key={id}>
                <button className="row" aria-expanded={card === key} onClick={() => setCard(card === key ? null : key)}>
                  <span className="who">
                    <b>{STAR_BY_ID[id].name}</b>
                    <small>
                      {STAR_BY_ID[id].pos} · {describeStar(id).profile.archetype}
                    </small>
                  </span>
                  <span className="val">
                    <b>+{(starValue(STAR_BY_ID[id], game.idx) * fits[id].mult).toFixed(1)}</b>
                    <small>fit {fits[id].mult.toFixed(2)}</small>
                  </span>
                </button>
                {card === key && <MiniCard game={game} id={id} others={v.arrivals} />}
              </li>
            );
          })}
        </ul>
      )}
      {!stay && (
        <p className="note">
          Strongest rivals in that conference: {v.season.rivals.filter((r) => r.conf === TEAMS[v.teamId].conf).slice(0, 2).map((r) => `${teamLabel(r.teamId, game.idx)} (${r.wins} W)`).join(', ')}.
        </p>
      )}
    </div>
  );
}

function MiniCard({ game, id, others }: { game: GameState; id: string; others: string[] }) {
  const r = playerReport(describeStar(id), game.idx, others.filter((x) => x !== id).map(describeStar));
  return (
    <div className="minicard">
      <MetricsBlock m={r.metrics} />
      <GradeBars grades={r.grades} />
      <ProjectionBars rows={projectionRows(r.projection)} />
      <FitBlock fit={r.fit} value={r.metrics.value} title="Fit beside LeBron there" />
    </div>
  );
}

/** The head coach waiting at a destination (your own when staying). */
function CoachLine({ game, teamId, stay }: { game: GameState; teamId: string; stay: boolean }) {
  const c = stay ? game.coach : incumbentCoach(game.career, teamId, game.idx);
  const r = c.ratings;
  return (
    <p className="note coachline">
      <b>Head coach:</b> {c.archetype.toLowerCase().replace(/^./, (x) => x.toUpperCase())}, {SYSTEMS[c.system].label.toLowerCase()} (offence {r.offence}, defence {r.defence}, stars {r.stars}, playoffs {r.playoffs}){stay ? `; relationship with LeBron ${c.rapport}` : '; you can replace him in the summer'}.
    </p>
  );
}
