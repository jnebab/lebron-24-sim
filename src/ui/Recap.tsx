import { allStarLine, honourList } from '../game/awards';
import { coachLine } from '../game/coach';
import { FIRST_YEAR, GHOST, SEASONS, TEAMS, seasonLabel, teamLabel } from '../game/data';
import { ghostTotals, yourTotals } from '../game/engine';
import { TARGET_LABEL, budgetLabel, ownerProfile, resultFor, resultLine } from '../game/owner';
import { careerId } from '../game/shelf';
import { bodyWord, lebronWord, ownerWord, type Word } from '../game/status';
import type { Delta, GameState } from '../game/types';
import { CompareTable } from './Ledger';
import { METER_TERM, firstOf } from './Meters';
import { Fold, StickyAction } from './kit';
import { SeriesList } from './Playoffs';
import { PlanVsActual, Reports, ReportsHowTo } from './SeasonReports';
import { Term } from './Term';
import { usePaperToss } from './usePaperToss';

/** The season review. `seen`: he has just watched these playoffs end, so the page starts with what he does not know yet. */
export function Recap({ game, seen = false, onNext }: { game: GameState; seen?: boolean; onNext: () => void }) {
  const r = game.history[game.history.length - 1];
  const real = GHOST[r.idx];
  const honours = honourList(r.awards).filter((x) => !x.startsWith('All-Star'));
  const last = r.idx === SEASONS - 1;
  const verdict = resultFor(game, r.idx);
  const paper = usePaperToss(`${careerId(game)}:${r.idx}`);

  return (
    <section>
      <article {...paper}>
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
        {!seen && (
          <>
            {r.series ? (
              <SeriesList series={r.series} idx={r.idx} />
            ) : (
              <ul className="rounds">
                {r.playoffLog.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
            {r.playoff === 5 ? <p className="champ">NBA champions.</p> : <p className="title-won">{teamLabel(r.champion, r.idx)} won the title.</p>}
          </>
        )}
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
        <h3>What changed for you</h3>
        <Changed game={game} deltas={r.deltas} />
        {verdict && (
          <p>
            <b className={!verdict.effective ? '' : verdict.met ? 'up' : 'down'}>{verdict.effective ? `${resultLine(verdict)}.` : 'The owner set no goal this season.'}</b>
          </p>
        )}
      </div>

      <Fold id="recap.real" level={3} className="card" openWide={false} title="Against the real LeBron" summary={real ? `He went ${real.w}–${real.l} with ${real.team}` : 'His real season is still being played'}>
        {real ? (
          <p>
            {real.team}, {real.w}–{real.l}. {real.ppg.toFixed(1)} points in {real.g} games. {real.note}.
          </p>
        ) : (
          <p>The real twenty-fourth season is still being played, so there is nothing to compare this one against yet.</p>
        )}
        <CompareTable you={yourTotals(game)} real={ghostTotals(r.idx + 1)} caption={last ? 'Your 24 seasons against the real career (23 seasons completed)' : `Career through ${r.idx + 1} ${r.idx ? 'seasons' : 'season'}`} />
      </Fold>

      {r.moves.length + (r.injuries?.length ?? 0) > 0 && (
        <Fold id="recap.moves" level={3} className="card" openWide={false} title={r.injuries?.length ? 'Roster moves and injuries' : 'Roster moves'} summary={`${r.moves.length + (r.injuries?.length ?? 0)} this season`}>
          <ul className="moves">
            {[...r.moves, ...(r.injuries ?? [])].map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Fold>
      )}

      {verdict && (
        <Fold id="recap.verdict" level={3} className="card verdict" openWide={false} title="What the owner made of it" summary={`Patience ${verdict.patience >= 0 ? '+' : '−'}${Math.abs(verdict.patience)}`}>
          <p className="note">
            He asked for: {TARGET_LABEL[verdict.effective].toLowerCase()}
            {verdict.effective !== verdict.target ? ' (one round more, because your team became so strong)' : ''}, on a budget {budgetLabel(verdict.budget).toLowerCase()}
            {verdict.kind === 'stretch' ? ', a bigger promise you made' : verdict.kind === 'retool' ? ', a rebuilding year' : verdict.kind === 'plan' ? ', year one of a two-year plan' : ''}. {ownerProfile(verdict.teamId).label} owner: {verdict.patience >= 0 ? '+' : '−'}
            {Math.abs(verdict.patience)} patience on the result{verdict.overrun ? `, after −${verdict.overrun} for going over the budget during the year` : ''}.
          </p>
        </Fold>
      )}

      {(r.reports?.length ?? 0) > 0 && (
        <Fold id="season.reports" level={3} className="card season-card" openWide={false} title="How the season went" summary={reportsSummary(r)}>
          {r.coach && <p className="note">Head coach: {coachLine(r.coach)}</p>}
          <PlanVsActual h={r} />
          {seen && r.series && <SeriesList series={r.series} idx={r.idx} />}
          <Reports reports={r.reports!} idx={r.idx} />
          <ReportsHowTo />
        </Fold>
      )}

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

/** The header's words before and after the season: "LeBron: Happy → Thrilled". */
function Changed({ game, deltas }: { game: GameState; deltas: Delta[] }) {
  const by = Object.fromEntries(deltas.map((d) => [d.key, d.amount])) as Partial<Record<Delta['key'], number>>;
  const seen = firstOf(new Set(), deltas);
  const rows: { key: Delta['key']; label: string; word?: (v: number) => Word; now: number }[] = [
    { key: 'trust', label: 'LeBron', word: lebronWord, now: game.trust },
    { key: 'patience', label: 'Owner', word: ownerWord, now: game.patience },
    { key: 'wear', label: 'Body', word: bodyWord, now: game.wear },
    { key: 'assets', label: 'Chips', now: game.assets },
  ];
  return (
    <ul className="changed">
      {rows.map(({ key, label, word, now }) => {
        const d = by[key] ?? 0;
        const n = key === 'wear' ? -d : d;
        const say = (v: number) => (word ? word(Math.round(v)).word : `${Math.round(v)}`);
        const [was, is] = [say(now - d), say(now)];
        return (
          <li key={key}>
            {seen.has(key) ? <Term id={METER_TERM[key]}>{label}</Term> : <span>{label}</span>}
            <b>
              {was !== is && <span className="was">{was} → </span>}
              {is}
            </b>
            <span className={`by ${n > 0 ? 'up' : n < 0 ? 'down' : ''}`}>{n ? `${n > 0 ? '+' : '−'}${Math.abs(n)}` : 'Same'}</span>
          </li>
        );
      })}
    </ul>
  );
}
