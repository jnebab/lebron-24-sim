import { TEAMS, teamLabel } from '../game/data';
import { MAX_COSTARS, conferenceRivals } from '../game/league';
import { STAR_BY_ID, starTrend, starValue } from '../game/stars';
import type { GameState } from '../game/types';

export function Roster({ game }: { game: GameState }) {
  const idx = game.idx;
  const conf = TEAMS[game.teamId].conf;
  const stars = game.costars.map((c) => ({ c, st: STAR_BY_ID[c.id] })).sort((a, b) => starValue(b.st, idx) - starValue(a.st, idx));
  const rivals = conferenceRivals(game, conf).slice(0, 4);
  const other = conferenceRivals(game, conf === 'E' ? 'W' : 'E').slice(0, 3);

  return (
    <section>
      <div className="card">
        <h2>The roster</h2>
        <p className="note">
          Supporting cast {game.cast}: role players plus what each co-star is worth this season. Stars rise into their prime, hold it, then fade; contracts and age wear the
          role players down every summer.
        </p>
        <h3>
          Co-stars <span className="count">{stars.length} of {MAX_COSTARS}</span>
        </h3>
        {stars.length === 0 ? (
          <p>No named stars beside him. Trades for one come through the summer roster memo.</p>
        ) : (
          <ul className="roster">
            {stars.map(({ c, st }) => {
              const trend = starTrend(st, idx);
              return (
                <li key={c.id}>
                  <span className="who">
                    <b>{st.name}</b>
                    <small>
                      {st.pos} · with him since {2003 + c.since}
                    </small>
                  </span>
                  <span className="val">
                    <b>+{starValue(st, idx)}</b>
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
