import { SYSTEMS, candidates, hotSeat, staffStatus } from '../game/coach';
import { floorCast, minutesPlan, presetOf } from '../game/rotation';
import type { GameState } from '../game/types';
import { Reports, ReportsHowTo } from './SeasonReports';
import { Fold } from './kit';

/**
 * Inbox cards for the floor: the head coach and the rotation (summer and deadline),
 * and at the deadline the season so far (the 20-game and deadline reports). None of
 * them blocks the season.
 */
export function FloorCards({ game, open }: { game: GameState; open: (view: 'coach' | 'roster') => void }) {
  const summer = game.phase === 'offseason';
  const mid = game.phase === 'midseason';
  if (!summer && !mid) return null;
  const c = game.coach;
  const hot = hotSeat(game);
  const st = staffStatus(game);
  const plan = minutesPlan(game);
  const preset = presetOf(plan);
  return (
    <>
      {mid && game.reports.length > 0 && (
        <div className="card season-card">
          <Fold id="season.sofar" open title={<span className="kicker">The season so far</span>} summary={`${game.reports.length} ${game.reports.length === 1 ? 'report' : 'reports'} · ${game.reports[game.reports.length - 1].wins}–${game.reports[game.reports.length - 1].losses}`}>
            <Reports reports={game.reports} idx={game.idx} />
          </Fold>
          <div className="depth-actions">
            <button className="small" onClick={() => open('roster')}>
              Adjust the rotation
            </button>
            <button className="small" onClick={() => open('coach')}>
              Head coach
            </button>
          </div>
          <ReportsHowTo />
        </div>
      )}
      <button className="card desk-link" onClick={() => open('coach')}>
        <span className="kicker">Head coach{hot.hot && summer ? ': hot seat' : ''}</span>
        <b>{c.archetype}</b>
        <small>
          {SYSTEMS[c.system].label}, relationship with LeBron {c.rapport}. {hot.hot && summer ? `${hot.why} ` : ''}
          {st.open ? (summer ? `Keep him, or hire from ${candidates(game).length} candidates. Optional.` : 'One change allowed at the deadline, at a premium. Optional.') : st.reason}
        </small>
      </button>
      <button className="card desk-link" onClick={() => open('roster')}>
        <span className="kicker">Rotation and minutes</span>
        <b>{game.rotation.auto ? 'Auto rotation' : 'Custom rotation'} · {plan.target} minutes</b>
        <small>
          Cast on the floor {floorCast(game)}. Minutes plan: {preset && !game.minutes ? `the trainer’s ${preset} preset` : 'custom'}. {mid ? 'Changes now shape the rest of the season.' : 'Optional: the auto rotation is a sensible default.'}
        </small>
      </button>
    </>
  );
}
