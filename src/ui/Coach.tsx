import { useMemo, useState } from 'react';
import { chipCount } from '../game/prices';
import { FIRST_YEAR, seasonLabel } from '../game/data';
import {
  BUYOUT_COST,
  HIRE_COST,
  RATING_LABEL,
  SYSTEMS,
  TIER_LABEL,
  candidates,
  changeCost,
  coachEffects,
  hireCoach,
  hotSeat,
  lebronOpinion,
  staffStatus,
  staffWindow,
  yearsLeft,
} from '../game/coach';
import { floorCast, floorFits } from '../game/rotation';
import { currentRoster, projectSeason } from '../game/scouting';
import { STAR_BY_ID } from '../game/stars';
import type { Coach as CoachT, CoachRatings, GameState } from '../game/types';
import { Bar } from './TradeDesk';
import { pct, signed } from './ScoutBody';
import { BackButton, ExitLink, Flash, Fold, Sheet, StickyAction, type Exit } from './kit';
import { useNavView } from './nav';
import { Term, openGlossary } from './Term';

interface Props {
  game: GameState;
  onChange: (next: GameState) => void;
  /** Open on this candidate's card */
  start?: string;
  exit?: Exit;
}

type View = { kind: 'home' } | { kind: 'cand'; id: string };
const HOME: View = { kind: 'home' };

/** The head coach: the incumbent, his system against this roster, and this window's candidates (each a pushed card). */
export function Coach({ game, onChange, start, exit }: Props) {
  const nav = useNavView<View>('coach', start ? { kind: 'cand', id: start } : HOME, (v) => (v.kind === 'cand' ? `cand:${v.id}` : v.kind), undefined, exit?.leave);
  const [asking, setAsking] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const st = staffStatus(game);
  const win = staffWindow(game);
  const pool = useMemo(() => (win ? candidates(game) : []), [game, win]);
  const hot = hotSeat(game);
  const c = game.coach;
  const view = nav.view;
  const x = view.kind === 'cand' ? pool.find((p) => p.id === view.id) : undefined;
  const cost = x ? changeCost(game, x) : null;

  const hire = () => {
    if (!x) return;
    const r = hireCoach(game, x.id);
    setFlash(r.message);
    setAsking(false);
    if (r.ok) onChange(r.state);
    nav.reset(HOME, true);
  };

  return (
    <section className="desk">
      <div className="card desk-head">
        {view.kind === 'home' && <ExitLink exit={exit} />}
        <div className="desk-title">
          <h2>Head coach</h2>
          <span className={`chip ${st.open ? 'ok' : 'off'}`}>{st.open ? (win === 'summer' ? 'Summer: open' : 'Deadline: one change, at a premium') : 'Closed'}</span>
        </div>
        {!st.open && <p className="note">{st.reason}</p>}
        {hot.hot && (
          <p className="flash warn" role="status">
            Hot seat: {hot.why} {game.phase === 'offseason' ? 'Keeping him costs 3 owner patience when the season starts; replacing him this summer earns 4 back.' : ''}
          </p>
        )}
        <Flash msg={flash} />
      </div>

      {x && cost ? (
        <article className="card cand">
          <BackButton onClick={nav.back} />
          <CoachCard game={game} c={x} />
          <StickyAction className="actions">
            <button className="primary wide" disabled={!st.open || cost.assets > game.assets} onClick={() => setAsking(true)}>
              Hire him
              <small>{cost.assets > game.assets ? `Needs ${chipCount(cost.assets)} (you have ${game.assets})` : st.open ? `Costs ${chipCount(cost.assets)}, ${signed(cost.patience)} owner patience, ${signed(cost.trust)} trust` : st.reason}</small>
            </button>
          </StickyAction>
          <Sheet open={asking} title="Fire and hire?" onClose={() => setAsking(false)}>
            <p className="note">
              Replace the {c.archetype.toLowerCase()} with this {x.archetype.toLowerCase()}? {chipCount(cost.assets)}, {signed(cost.patience)} owner patience, {signed(cost.trust)} trust.
            </p>
            <div className="sheet-actions">
              <button className="primary wide" disabled={!st.open || cost.assets > game.assets} onClick={hire}>
                Confirm: fire and hire
              </button>
              <button className="primary alt wide" data-autofocus onClick={() => setAsking(false)}>
                Keep the current coach
              </button>
            </div>
          </Sheet>
        </article>
      ) : (
        <>
          <CoachCard game={game} c={c} current />

          <div className="card">
            <h3>
              Candidates <span className="count">{win ? (win === 'summer' ? `${pool.length} available this summer` : `${pool.length} available at the deadline`) : 'between windows'}</span>
            </h3>
            {!win ? (
              <p className="note">Candidates are available in the summer and, once a season, at the trade deadline.</p>
            ) : (
              <ul className="mlist">
                {pool.map((p) => {
                  const pc = changeCost(game, p);
                  const op = lebronOpinion(game, p);
                  return (
                    <li key={p.id}>
                      <button className="row" data-nav={`c:${p.id}`} onClick={() => nav.push({ kind: 'cand', id: p.id }, `c:${p.id}`)}>
                        <span className="who">
                          <b>{p.archetype}</b>
                          <small>
                            {SYSTEMS[p.system].label} · age {p.age} · {TIER_LABEL[p.tier]}
                          </small>
                        </span>
                        <span className="val">
                          <b className="num">{avg(p.ratings).toFixed(1)}</b>
                          <small>
                            {chipCount(pc.assets)} · LeBron {op.score > 0 ? '+' : op.score < 0 ? '−' : ''}
                            {Math.abs(op.score)}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
      <HowToRead />
    </section>
  );
}

const avg = (r: CoachRatings) => (r.offence + r.defence + r.development + r.stars + r.playoffs) / 5;

/** A coach card: who he is, his system and ratings, what he does to this roster, and what LeBron and the owner think. */
function CoachCard({ game, c, current = false }: { game: GameState; c: CoachT; current?: boolean }) {
  const sys = SYSTEMS[c.system];
  const fx = coachEffects(c);
  const ids = game.costars.map((x) => x.id);
  const withHim: GameState = useMemo(() => ({ ...game, coach: { ...c, rapport: current ? c.rapport : 50 } }), [game, c, current]);
  const neutral: GameState = useMemo(() => ({ ...game, coach: { ...c, system: 'balanced', ratings: { offence: 5, defence: 5, development: 5, stars: 5, playoffs: 5 } } }), [game, c]);
  const before = useMemo(() => projectSeason(game, currentRoster(game), 300), [game]);
  const after = useMemo(() => (current ? before : projectSeason(withHim, currentRoster(withHim), 300)), [current, before, withHim]);
  const castNow = floorCast(game);
  const castWith = floorCast(withHim);
  const castNeutral = floorCast(neutral);
  const fitsWith = floorFits(withHim);
  const fitsNeutral = floorFits(neutral);
  const op = lebronOpinion(game, c);
  const cost = current ? null : changeCost(game, c);
  const left = yearsLeft(game, c);

  return (
    <div className={current ? 'card scard' : 'scard'}>
      <header>
        {current && <p className="kicker">Your head coach</p>}
        <h3>{c.archetype}</h3>
        <p className="note">
          A {c.age}-year-old {c.background.replace(/^an? /, '')}. {c.experience ? `${c.experience} ${c.experience === 1 ? 'season' : 'seasons'} as a head coach before this job.` : 'His first NBA head job.'}
        </p>
      </header>
      <dl className="facts">
        <div>
          <dt>
            <Term id="system" at={c.system}>System</Term>
          </dt>
          <dd>{sys.label}</dd>
        </div>
        <div>
          <dt>
            <Term id="coach">Cost tier</Term>
          </dt>
          <dd>
            {TIER_LABEL[c.tier]}
            <span className="sub">{current ? `buyout ${BUYOUT_COST[c.tier]} a season` : `hire ${chipCount(HIRE_COST[c.tier])}`}</span>
          </dd>
        </div>
        <div>
          <dt>Contract</dt>
          <dd>
            {current ? (left > 0 ? `${left} ${left === 1 ? 'season' : 'seasons'} left` : 'Expiring') : `${c.until - game.idx + 1} seasons`}
            <span className="sub">through {seasonLabel(c.until)}</span>
          </dd>
        </div>
        <div>
          <dt>{current ? <Term id="rapport" value={c.rapport}>With LeBron</Term> : 'LeBron'}</dt>
          <dd>
            {current ? `${c.rapport} / 100` : op.label}
            <span className="sub">{current ? `since ${FIRST_YEAR + c.since}` : `${op.score > 0 ? '+' : ''}${op.score} on a −3 to +3 scale`}</span>
          </dd>
        </div>
      </dl>
      <section>
        <h4>{sys.label}</h4>
        <p className="note">{sys.blurb}</p>
        <ul className="reasons">
          {sys.effects.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      </section>
      <Fold id="coach.ratings" className="sec" title={<Term id="coachratings">Ratings</Term>} summary={`Average ${avg(c.ratings).toFixed(1)} · offence ${c.ratings.offence}, defence ${c.ratings.defence}, stars ${c.ratings.stars}`}>
        <ul className="grades">
          {(Object.keys(RATING_LABEL) as (keyof CoachRatings)[]).map((k) => (
            <li key={k}>
              <span className="lbl">{RATING_LABEL[k]}</span>
              <Bar value={c.ratings[k]} max={10} bad={c.ratings[k] <= 3} />
              <span className="num">{c.ratings[k]}</span>
            </li>
          ))}
        </ul>
        <p className="note model">
          Model effects: {signed(fx.wins, 1)} regular-season wins, {signed(fx.playoff, 1)} playoff series strength, {signed((fx.wear - 1) * 100)}% wear, prospects ×{fx.youth.toFixed(2)}.
        </p>
      </Fold>
      <Fold
        id={current ? 'coach.mine' : 'coach.roster'}
        className="sec"
        open={!current}
        title={current ? 'His system and this roster' : 'This roster in his system'}
        summary={current ? `Cast on the floor ${castNow} (neutral ${castNeutral}) · ${before.wins} projected wins` : `Cast ${castNow} → ${castWith} · wins ${before.wins} → ${after.wins}`}
      >
        <table className="ba">
          <thead>
            <tr>
              <th />
              <th scope="col">{current ? 'Neutral' : 'Now'}</th>
              <th scope="col">{current ? 'His' : 'With him'}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <Term id="floorcast">Cast on the floor</Term>
              </th>
              <td>{current ? castNeutral : castNow}</td>
              <td className={cls((current ? castNow : castWith) - (current ? castNeutral : castNow))}>{current ? castNow : castWith}</td>
            </tr>
            {ids.map((id) => (
              <tr key={id}>
                <th scope="row">{STAR_BY_ID[id].name} fit</th>
                <td>×{(current ? fitsNeutral[id] : floorFits(game)[id]).mult.toFixed(2)}</td>
                <td>×{(current ? floorFits(game)[id] : fitsWith[id]).mult.toFixed(2)}</td>
              </tr>
            ))}
            {!current && (
              <>
                <tr>
                  <th scope="row">
                    <Term id="projected">Projected wins</Term>
                  </th>
                  <td>{before.wins}</td>
                  <td className={cls(after.wins - before.wins)}>{after.wins}</td>
                </tr>
                <tr>
                  <th scope="row">
                    <Term id="odds">Title odds</Term>
                  </th>
                  <td>{pct(before.titleOdds)}</td>
                  <td className={cls(after.titleOdds - before.titleOdds)}>{pct(after.titleOdds)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
        {current && (
          <p className="note">
            Projected: {before.wins} wins, {pct(before.playoffOdds)} playoffs, {pct(before.titleOdds)} title (model, current roster and rotation).
          </p>
        )}
      </Fold>
      <Fold id="coach.reactions" className="sec" title="Reactions" summary={`LeBron: ${op.label.toLowerCase()} · owner: ${cost ? `${signed(cost.patience)} patience` : hotSeatLine(game).toLowerCase()}`}>
        <div className="reacts">
          <div>
            <p>
              <b>LeBron</b> <span className={op.score > 0 ? 'up' : op.score < 0 ? 'down' : ''}>{op.label}</span>
            </p>
            <ul>
              {op.reasons.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div>
            <p>
              <b>The owner</b> {cost ? <span className={cost.patience > 0 ? 'up' : cost.patience < 0 ? 'down' : ''}>{signed(cost.patience)} patience</span> : <span>{hotSeatLine(game)}</span>}
            </p>
            {cost ? (
              <ul>
                {cost.lines.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : (
              <ul>
                <li>{left > 0 ? `Firing him owes ${Math.round(left * BUYOUT_COST[c.tier] * (game.phase === 'midseason' ? 1.5 : 1))} chips and ${Math.round(left * 2)} patience.` : 'His deal has run out: letting him go costs nothing.'}</li>
              </ul>
            )}
          </div>
        </div>
      </Fold>
    </div>
  );
}

const cls = (d: number) => (Math.abs(d) < 0.005 ? '' : d > 0 ? 'up' : 'down');

function hotSeatLine(game: GameState): string {
  const h = hotSeat(game);
  return h.hot ? 'Wants a change' : 'Content with him';
}

function HowToRead() {
  return (
    <Fold id="glossary" openWide={false} className="card howto" title="How to read this">
      <p className="note">Every coach here is fictional and every number is the game's own model for this timeline, not a real statistic.</p>
      <dl>
        <dt>System</dt>
        <dd>How he wants to play. It re-weights the fit beside LeBron: pace and space counts shooting 1.4× (and punishes non-shooters as hard), defence first counts defence 1.4× and rim protection 1.3×, star isolation softens the best co-star's ball-dominance overlap but plays the bench less, motion makes ball-stoppers hurt more, player development grows prospects at a cost in wins now. Balanced changes nothing.</dd>
        <dt>Ratings</dt>
        <dd>1 to 10, 5 is average. Offence and defence add up to about ±1.5 regular-season wins; playoff adjustments up to ±1 playoff series strength; star management cuts or adds up to 25% of the wear LeBron takes on; development grows prospects.</dd>
        <dt>Cast on the floor</dt>
        <dd>The supporting cast as this coach and your rotation use it: each co-star's value times his fit (with the system's weights) times his minutes, plus role players and prospects.</dd>
        <dt>Projected wins and title odds</dt>
        <dd>The Trade Desk's projection for the coming season with him in charge: the season simulator's formulas, and a Monte Carlo over the playoff bracket.</dd>
        <dt>LeBron</dt>
        <dd>What he thinks of a candidate's system at this point of his career, his record with stars and in the playoffs. With your coach, a relationship (0 to 100) that grows with every season and with winning, and suffers when he is ridden too hard by a coach weak at star management. Firing a coach he likes costs trust; hiring a system he loves earns a little.</dd>
        <dt>Cost</dt>
        <dd>Hiring costs chips by tier (budget 0, standard 2, premium 5). Firing a coach with years left costs a buyout per season left (1, 2 or 3 by tier) and owner patience. At the deadline everything costs 50% more and unsettles the room. One change per summer, one per deadline.</dd>
        <dt>Stacked rosters and champions</dt>
        <dd>Coaching and rotation edges count fully up to a supporting cast of 60 and fade to nothing at 90: stars adapt to any scheme. The season after a title, rivals have a summer of film, so schemes count half. A title also costs an above-average coach: he gets a raise (4 to 6 chips), rivals hire his best assistants (each above-average rating loses a point) and poach role players his staff developed.</dd>
        <dt>Hot seat</dt>
        <dd>After a bad season the owner wants a new coach: keeping him costs 3 patience when the season starts, replacing him in the summer earns 4 back.</dd>
      </dl>
          <p className="note">
        <button type="button" className="link" onClick={() => openGlossary()}>
          Full glossary: every term in this game
        </button>
      </p>
</Fold>
  );
}
