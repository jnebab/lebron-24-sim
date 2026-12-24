import { seasonLength } from '../game/data';
import { AWARD_ERA, AWARD_GAMES } from '../game/rotation';
import { STAR_BY_ID } from '../game/stars';
import type { Checkpoint, SeasonRecord } from '../game/types';
import { Fold } from './kit';
import { Term, openGlossary } from './Term';

const TITLES: Record<number, string> = { 0: 'The 20-game report', 1: 'The deadline report', 2: 'The 60-game report' };

/** One checkpoint report. */
export function Report({ r, n, idx }: { r: Checkpoint; n: number; idx: number }) {
  const len = seasonLength(idx);
  const short = r.lebron.games < r.lebron.planGames;
  return (
    <div className="report">
      <p className="report-head">
        <b>{TITLES[n] ?? `After ${r.at} games`}</b>
        <span className="num">
          {r.wins}–{r.losses} · {r.seed}
          {ord(r.seed)} seed
        </span>
      </p>
      <dl className="kpis">
        <div>
          <dt>
            <Term id="pace">Pace</Term>
          </dt>
          <dd>
            {Math.round(r.pace)}
            <small className="sub"> wins/82</small>
          </dd>
        </div>
        <div>
          <dt>His line</dt>
          <dd>
            {r.lebron.ppg.toFixed(1)}
            <small className="sub"> ppg</small>
          </dd>
        </div>
        <div>
          <dt>
            <Term id="ratings100">Offence</Term>
          </dt>
          <dd>{r.ortg.toFixed(1)}</dd>
        </div>
        <div>
          <dt>Defence</dt>
          <dd>{r.drtg.toFixed(1)}</dd>
        </div>
      </dl>
      <p className="note">
        {r.at} of {len} games. LeBron: {r.lebron.games} games ({r.lebron.planGames} planned{short ? ', behind plan' : ''}), {r.lebron.minutes.toFixed(1)} minutes a night against a plan of {r.lebron.planMinutes}. {r.lebron.why ?? ''} Team ratings are points per 100 possessions (model).
      </p>
      <h4>Lineups</h4>
      <ul className="reasons">
        {r.lineups.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      {r.costars.length > 0 && (
        <>
          <h4>Co-stars</h4>
          <ul className="cs-list">
            {r.costars.map((c) => (
              <li key={c.id}>
                <b>{STAR_BY_ID[c.id]?.name ?? c.id}</b>
                <small>
                  {c.form}. {c.health}.{' '}
                  <span className={`mood ${c.mood.replace(' ', '-')}`}>
                    {cap(c.mood)}
                    {c.was ? ` (was ${c.was})` : ''}
                  </span>
                </small>
              </li>
            ))}
          </ul>
        </>
      )}
      <h4>
        <Term id="wear">Body wear</Term>
      </h4>
      <p className="note">{r.wear}</p>
      <h4>What the data says</h4>
      <ol className="says">
        {r.suggestions.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ol>
    </div>
  );
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const ord = (n: number) => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

/** The reports so far, newest open, the rest folded. */
export function Reports({ reports, idx }: { reports: Checkpoint[]; idx: number }) {
  const last = reports.length - 1;
  return (
    <div className="reports">
      {reports.map((r, i) =>
        i === last ? (
          <Report key={r.at} r={r} n={i} idx={idx} />
        ) : (
          <details key={r.at} className="report-fold">
            <summary>
              {TITLES[i]}: {r.wins}–{r.losses}, {r.seed}
              {ord(r.seed)} seed
            </summary>
            <Report r={r} n={i} idx={idx} />
          </details>
        ),
      )}
    </div>
  );
}

/** Plan against actual, for the recap. */
export function PlanVsActual({ h }: { h: SeasonRecord }) {
  if (!h.plan) return null;
  const p = h.plan;
  return (
    <p className="note">
      <Term id="planactual">Plan against actual</Term>: {p.wins} wins expected at tip-off, {h.wins} won ({signed(h.wins - p.wins)}). He was planned for {p.games} games and {p.minutes} minutes; he played {h.games} games at {p.actualMinutes.toFixed(1)} minutes.
      {h.idx >= AWARD_ERA && h.games < AWARD_GAMES ? ` Under the ${AWARD_GAMES}-game floor: no MVP or All-NBA this year.` : ''}
    </p>
  );
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;

export function ReportsHowTo() {
  return (
    <Fold id="glossary" openWide={false} className="howto" title="How to read the reports">
      <dl>
        <dt>Checkpoints</dt>
        <dd>Reports at about 20 games, at the trade deadline (about 50) and at about 60, scaled for short seasons. The first two are on the Season tab at the deadline; the third comes with the season review.</dd>
        <dt>Record, pace and seed</dt>
        <dd>The record so far, the 82-game pace it is on, and where it would seed in the conference today. The deadline record is locked in: changes you make at the deadline shape the rest of the season.</dd>
        <dt>Offence and defence</dt>
        <dd>Points scored and allowed per 100 possessions (model): the team's net rating split by what the roster does best.</dd>
        <dt>Lineups</dt>
        <dd>Starters against the bench per 100 possessions, weighted by minutes they average out to the team's net rating.</dd>
        <dt>What the data says</dt>
        <dd>Two or three suggestions with the model's number behind each, most valuable first. Suggestions, not orders.</dd>
      </dl>
          <p className="note">
        <button type="button" className="link" onClick={() => openGlossary()}>
          Full glossary: every term in this game
        </button>
      </p>
</Fold>
  );
}
