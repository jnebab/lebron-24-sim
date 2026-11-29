import { TEAMS, teamLabel } from '../game/data';
import { MAX_COSTARS, conferenceRivals, contractYearsLeft, rosterFits } from '../game/league';
import { STAR_BY_ID, starTrend, starValue } from '../game/stars';
import type { GameState } from '../game/types';

export function Roster({ game, onOpenDesk }: { game: GameState; onOpenDesk?: () => void }) {
  const idx = game.idx;
  const fits = rosterFits(game.costars.map((c) => c.id), idx);
  const conf = TEAMS[game.teamId].conf;
  const stars = game.costars.map((c) => ({ c, st: STAR_BY_ID[c.id] })).sort((a, b) => starValue(b.st, idx) - starValue(a.st, idx));
  const rivals = conferenceRivals(game, conf).slice(0, 4);
  const other = conferenceRivals(game, conf === 'E' ? 'W' : 'E').slice(0, 3);

  return (
    <section>
      <div className="card">
        <h2>The roster</h2>
        <p className="note">
          Supporting cast {game.cast}: role players plus what each co-star adds this season, his value times how well he fits beside LeBron. Stars rise into their prime,
          hold it, then fade; contracts and age wear the role players down every summer.
        </p>
        <h3>
          Co-stars <span className="count">{stars.length} of {MAX_COSTARS}</span>
        </h3>
        {stars.length === 0 ? (
          <p>No named stars beside him. The Trade Desk is open every summer and at the deadline.</p>
        ) : (
          <ul className="roster">
            {stars.map(({ c, st }) => {
              const trend = starTrend(st, idx);
              return (
                <li key={c.id}>
                  <span className="who">
                    <b>{st.name}</b>
                    <small>
                      {st.pos} · with him since {2003 + c.since} · {contractYearsLeft(game, c.id, idx) === 1 ? 'final year of his deal' : `${contractYearsLeft(game, c.id, idx)} years left`}
                    </small>
                  </span>
                  <span className="val">
                    <b>+{(starValue(st, idx) * fits[c.id].mult).toFixed(1)}</b>
                    <small>
                      {starValue(st, idx)} × fit {fits[c.id].mult.toFixed(2)}
                    </small>
                    <small className={`trend ${trend.toLowerCase()}`}>{trend}</small>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <ul className="roster">
          <li>
            <span className="who">
              <b>Role players</b>
              <small>Depth: veterans, picks and the bench</small>
            </span>
            <span className="val">
              <b>+{game.depth}</b>
            </span>
          </li>
        </ul>
      </div>

      {onOpenDesk && (
        <button className="primary wide" onClick={onOpenDesk}>
          Open the Trade Desk
          <small>Scouting cards, the market, offers and what the roster lacks</small>
        </button>
      )}

      <div className="card">
        <h3>Around the league</h3>
        <p className="note">The strongest rivals this season, built from where each star plays in your timeline.</p>
        <RivalList title={conf === 'E' ? 'East' : 'West'} rivals={rivals} idx={idx} />
        <RivalList title={conf === 'E' ? 'West' : 'East'} rivals={other} idx={idx} />
      </div>
    </section>
  );
}

function RivalList({ title, rivals, idx }: { title: string; rivals: ReturnType<typeof conferenceRivals>; idx: number }) {
  return (
    <div className="rivals">
      <p className="kicker">{title}</p>
      <ol>
        {rivals.map((r) => (
          <li key={r.teamId}>
            <b>{teamLabel(r.teamId, idx)}</b>
            <small>{r.stars.filter((id) => starValue(STAR_BY_ID[id], idx) >= 6).map((id) => STAR_BY_ID[id].name).join(', ') || 'No stars; depth and coaching'}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}
