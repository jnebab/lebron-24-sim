import { ACTS, GHOST, SCORING_RECORD, TEAMS, seasonLabel, teamLabel } from '../game/data';
import { ghostTotals, yourTotals, type Totals } from '../game/engine';
import { resultFor, resultLine } from '../game/owner';
import type { GameState, PlayoffLevel } from '../game/types';
import type { ReactNode } from 'react';
import { Term } from './Term';

const RESULT: Record<PlayoffLevel, string> = { 0: 'Missed', 1: 'Rd 1', 2: 'Rd 2', 3: 'Conf. finals', 4: 'Finals', 5: 'Champion' };

export function CompareTable({ you, real, caption }: { you: Totals; real: Totals; caption: string }) {
  const rows: [ReactNode, number, number][] = [
    ['Championships', you.rings, real.rings],
    ['Finals reached', you.finals, real.finals],
    ['MVP awards', you.mvps, real.mvps],
    ['All-Star selections', you.allStars, real.allStars],
    ['All-NBA teams', you.allNba, real.allNba],
    ['Points', you.points, real.points],
    ['Games', you.games, real.games],
    [<Term key="legacy" id="legacy">Legacy score</Term>, you.legacy, real.legacy],
  ];
  return (
    <table className="compare">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col"></th>
          <th scope="col">Yours</th>
          <th scope="col">
            <Term id="ghost">Real</Term>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, a, b], i) => (
          <tr key={i}>
            <th scope="row">{label}</th>
            <td className={a > b ? 'ahead' : a < b ? 'behind' : ''}>{a.toLocaleString()}</td>
            <td>{b.toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Ledger({ game }: { game: GameState }) {
  const n = game.history.length;
  if (n === 0) {
    return (
      <section className="card">
        <h2>Against the real LeBron</h2>
        <p>Nothing to compare yet. After each season, your version of his career is set against the real one here.</p>
      </section>
    );
  }
  const you = yourTotals(game);
  const toRecord = SCORING_RECORD - you.points;
  return (
    <section>
      <div className="card">
        <h2>Against the real LeBron</h2>
        <CompareTable you={you} real={ghostTotals(n)} caption={`Your career and the real one, through ${n} ${n === 1 ? 'season' : 'seasons'}`} />
        <p className="note">
          {toRecord > 0
            ? `${toRecord.toLocaleString()} points short of the old all-time scoring record of ${SCORING_RECORD.toLocaleString()}.`
            : `Past the old all-time scoring record of ${SCORING_RECORD.toLocaleString()} by ${(-toRecord).toLocaleString()} points.`}
        </p>
      </div>
      <div className="card seasons-cards">
        <h3>Season by season</h3>
        <ol className="season-cards">
          {game.history.map((h) => {
            const g = GHOST[h.idx];
            const v = resultFor(game, h.idx);
            return (
              <li key={h.idx}>
                <p className="sc-head">
                  <b>{seasonLabel(h.idx)}</b>
                  <span className={h.playoff === 5 ? 'champ' : ''}>
                    {RESULT[h.playoff]}
                    {h.awards.mvp ? ' · MVP' : ''}
                  </span>
                </p>
                <dl>
                  <div>
                    <dt>Yours</dt>
                    <dd>
                      {TEAMS[h.teamId].city} <span className="num">{h.wins}–{h.losses}</span>
                      <small className="num">{h.ppg.toFixed(1)} ppg</small>
                      {v && <small className={v.met ? 'up' : 'down'}>{v.met ? '✓ mandate met' : '✗ mandate missed'}</small>}
                    </dd>
                  </div>
                  <div>
                    <dt>Real</dt>
                    <dd>
                      {g ? (
                        <>
                          {g.team} <span className="num">{g.w}–{g.l}</span>
                          <small className="num">{g.ppg.toFixed(1)} ppg</small>
                          <small className={g.playoff === 5 ? 'champ' : ''}>
                            {RESULT[g.playoff]}
                            {g.mvp ? ' · MVP' : ''}
                          </small>
                        </>
                      ) : (
                        'In progress'
                      )}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ol>
      </div>
      <div className="card scroll seasons-table">
        <h3>Season by season</h3>
        <table className="seasons">
          <thead>
            <tr>
              <th scope="col">Season</th>
              <th scope="col">Yours</th>
              <th scope="col">Real</th>
            </tr>
          </thead>
          <tbody>
            {game.history.map((h) => {
              const g = GHOST[h.idx];
              return (
                <tr key={h.idx}>
                  <th scope="row">{seasonLabel(h.idx)}</th>
                  <td>
                    {TEAMS[h.teamId].city} {h.wins}–{h.losses}, {h.ppg.toFixed(1)} ppg
                    <small className={h.playoff === 5 ? 'champ' : ''}>
                      {RESULT[h.playoff]}
                      {h.awards.mvp ? ' · MVP' : ''}
                      {resultFor(game, h.idx) ? (resultFor(game, h.idx)!.met ? ' · owner’s goal met' : ' · owner’s goal missed') : ''}
                    </small>
                  </td>
                  <td>
                    {g ? (
                      <>
                        {g.team} {g.w}–{g.l}, {g.ppg.toFixed(1)} ppg
                        <small className={g.playoff === 5 ? 'champ' : ''}>
                          {RESULT[g.playoff]}
                          {g.mvp ? ' · MVP' : ''}
                        </small>
                      </>
                    ) : (
                      'In progress'
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Timeline({ game }: { game: GameState }) {
  return (
    <section className="card">
      <h2>Timeline</h2>
      {game.forks.length === 0 && game.history.length === 0 && <p>The career has not started. Points where your timeline leaves the real one are recorded here.</p>}
      {ACTS.filter((a) => a.from <= game.idx).map((a, i) => (
        <div key={a.n} className="tl-act">
          <h3>
            {i === 0 ? (
              <Term id="acts" at={String(a.n)}>
                Act {a.n}
              </Term>
            ) : (
              `Act ${a.n}`
            )}
            : {a.name}
          </h3>
          <ol className="tl">
            {Array.from({ length: a.to - a.from + 1 }, (_, i) => a.from + i)
              .filter((i) => i <= game.idx)
              .map((i) => {
                const h = game.history.find((x) => x.idx === i);
                const forks = game.forks.filter((f) => f.idx === i);
                if (!h && forks.length === 0) return null;
                return (
                  <li key={i}>
                    <b>{seasonLabel(i)}</b>
                    {forks.map((f) => (
                      <p key={f.text} className="fork">
                        {f.text.replace(/^\d{4}: (.)/, (_, c: string) => c.toUpperCase())}
                      </p>
                    ))}
                    {h && (
                      <p className={h.playoff === 5 ? 'champ' : ''}>
                        {TEAMS[h.teamId].city}, {h.wins}–{h.losses}. {h.playoffLog[h.playoffLog.length - 1]}
                        {h.playoff === 5 ? ' Champions.' : ` ${teamLabel(h.champion, h.idx)} won the title.`}
                      </p>
                    )}
                    {h && !!resultFor(game, i)?.effective && <p className="tl-mandate">{resultLine(resultFor(game, i)!)}.</p>}
                  </li>
                );
              })}
          </ol>
        </div>
      ))}
    </section>
  );
}
