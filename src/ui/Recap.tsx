import { allStarLine, honourList } from '../game/awards';
import { FIRST_YEAR, GHOST, SEASONS, TEAMS, seasonLabel, teamLabel } from '../game/data';
import { ghostTotals, yourTotals } from '../game/engine';
import { TARGET_LABEL, budgetLabel, ownerProfile, resultFor, resultLine } from '../game/owner';
import type { GameState } from '../game/types';
import { CompareTable } from './Ledger';
import { Deltas, firstOf } from './Meters';
import { Fold, StickyAction } from './kit';
import { SeriesList } from './Playoffs';
import { PlanVsActual, Reports, ReportsHowTo } from './SeasonReports';
import { Term } from './Term';

export function Recap({ game, onNext }: { game: GameState; onNext: () => void }) {
  const r = game.history[game.history.length - 1];
  const real = GHOST[r.idx];
  const honours = honourList(r.awards).filter((x) => !x.startsWith('All-Star'));
  const last = r.idx === SEASONS - 1;
  const verdict = resultFor(game, r.idx);

  return (
    <section>
      <article className="paper">
        <p className="masthead">
          The {TEAMS[r.teamId].city} Record <span>{seasonLabel(r.idx)} season in review</span>
        </p>
        <h2 className="headline">{r.headline}</h2>
        <div className="statline">
          <div>
            <b>
              {r.wins}–{r.losses}
            </b>
            <span>Record</span>
          </div>
          <div>
            <b>{r.ppg.toFixed(1)}</b>
            <span>Points per game</span>
          </div>
          <div>
            <b>{r.games}</b>
            <span>Games played</span>
          </div>
          <div>
            <b>{r.points.toLocaleString()}</b>
            <span>Points</span>
          </div>
        </div>
        {r.series ? (
          <SeriesList series={r.series} idx={r.idx} />
        ) : (
          <ul className="rounds">
            {r.playoffLog.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {r.playoff === 5 && <p className="champ">NBA champions.</p>}
        {r.playoff !== 5 && <p className="title-won">{teamLabel(r.champion, r.idx)} won the title.</p>}
        <div className="honours">
          <h3>Honours</h3>
          {honours.length > 0 ? (
            <ul>
              {honours.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : (
            <p className="none">No major honours this season.</p>
          )}
          <p className="asg">
            <span>All-Star Game</span> {allStarLine(r.awards.allStar)}
          </p>
        </div>
      </article>

      <div className="card">
        <h3>In the real timeline</h3>
        {real ? (
          <p>
            {real.team}, {real.w}–{real.l}. {real.ppg.toFixed(1)} points in {real.g} games. {real.note}.
          </p>
        ) : (
          <p>The real twenty-fourth season is still being played, so there is nothing to compare this one against yet.</p>
        )}
        <CompareTable you={yourTotals(game)} real={ghostTotals(r.idx + 1)} caption={last ? 'Your 24 seasons against the real career (23 seasons completed)' : `Career through ${r.idx + 1} ${r.idx ? 'seasons' : 'season'}`} />
      </div>

      {r.moves.length > 0 && (
        <div className="card">
          <h3>Roster moves</h3>
          <ul className="moves">
            {r.moves.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      {verdict && (
        <div className="card verdict">
          <h3>
            <Term id="verdict">The owner's verdict</Term>
          </h3>
          <p className={verdict.met ? 'up' : 'down'}>
            <b>{resultLine(verdict)}.</b>
          </p>
          <p className="note">
            He asked for: {TARGET_LABEL[verdict.effective].toLowerCase()}
            {verdict.effective !== verdict.target ? ' (one round more: the cast ended the season at 65 or better)' : ''}, on a budget {budgetLabel(verdict.budget).toLowerCase()}
            {verdict.kind === 'stretch' ? ', a stretch promise you made' : verdict.kind === 'retool' ? ', a retool year' : verdict.kind === 'plan' ? ', year one of a two-year plan' : ''}. {ownerProfile(verdict.teamId).label} owner: {verdict.patience >= 0 ? '+' : '−'}
            {Math.abs(verdict.patience)} patience on the result{verdict.overrun ? `, after −${verdict.overrun} for going over the budget during the year` : ''}.
          </p>
        </div>
      )}

      {(r.reports?.length ?? 0) > 0 && (
        <div className="card season-card">
          <h3>The season</h3>
          {r.coach && <p className="note">Head coach: {r.coach.toLowerCase().replace(/^./, (x) => x.toUpperCase())}.</p>}
          <PlanVsActual h={r} />
          <Fold id="season.reports" title={<Term id="checkpoint">The checkpoint reports</Term>} summary={reportsSummary(r)}>
            <Reports reports={r.reports!} idx={r.idx} />
          </Fold>
          <ReportsHowTo />
        </div>
      )}

      {(r.injuries?.length ?? 0) > 0 && (
        <div className="card">
          <h3>
            <Term id="health">Health</Term>
          </h3>
          <ul className="moves">
            {r.injuries!.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <p className="note">Time a co-star misses comes off what he adds to the cast that season. Low durability and age make it likelier.</p>
        </div>
      )}

      <div className="card">
        <h3>What the season cost and earned you</h3>
        <Deltas deltas={r.deltas} terms={firstOf(new Set(), r.deltas)} />
      </div>

      <StickyAction>
        <button className="primary wide" onClick={onNext}>
          {last ? 'See the career retrospective' : `On to the summer of ${FIRST_YEAR + r.idx + 1}`}
        </button>
      </StickyAction>
    </section>
  );
}

function reportsSummary(r: { reports?: { wins: number; losses: number; seed: number }[] }): string {
  const n = r.reports?.length ?? 0;
  const last = r.reports?.[n - 1];
  return last ? `${n} ${n === 1 ? 'report' : 'reports'} · last: ${last.wins}–${last.losses}, seed ${last.seed}` : '';
}
