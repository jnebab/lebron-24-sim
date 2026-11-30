import { useMemo, useState } from 'react';
import { FIRST_YEAR, seasonLabel, teamLabel } from '../game/data';
import {
  MAX_ASKS,
  PER_LEVEL,
  RAISE_CAST,
  TARGET_LABEL,
  TARGET_SHORT,
  acceptMandate,
  baseTarget,
  budgetLabel,
  budgetShort,
  currentMandate,
  defaultMandate,
  mandateSummary,
  mandateView,
  ownerAnswer,
  ownerProfile,
  profileStakes,
  proposeMandate,
  resultLine,
  willingness,
  type Ask,
} from '../game/owner';
import type { GameState, Target } from '../game/types';
import { Flash, Fold, StickyAction } from './kit';
import { Hint } from './Hint';
import { Term, openGlossary } from './Term';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const signed = (n: number, digits = 0) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`;

/** The compact line under the meters: target, budget and whether the roster is on track. */
export function MandateLine({ game, onOpen }: { game: GameState; onOpen?: () => void }) {
  const v = useMemo(() => mandateView(game), [game]);
  if (!v) return null;
  const m = v.mandate;
  const text = (
    <>
      <b>Mandate:</b> {TARGET_SHORT[v.effective]} · budget {budgetShort(m.budget)}
      {m.horizon === 'two-year' ? ' · plan' : ''} ·{' '}
      <span className={`track ${v.track === 'On track' ? 'up' : v.track === 'Off track' ? 'down' : 'risk'}`}>
        {v.track.toLowerCase()} ({pct(v.odds)})
      </span>
      {!m.agreed && <em className="chip off">Not agreed</em>}
    </>
  );
  return onOpen ? (
    <button className="mandate-line" onClick={onOpen} aria-label="Open the owner's mandate">
      {text}
    </button>
  ) : (
    <p className="mandate-line">{text}</p>
  );
}

type Lever = 'stretch' | 'retool' | 'plan';

/** The owner's mandate: his terms, his profile, the levers with their prices, and past verdicts. */
export function Owner({ game, onChange }: { game: GameState; onChange: (next: GameState) => void }) {
  const [flash, setFlash] = useState<string | null>(null);
  const v = useMemo(() => mandateView(game), [game]);
  const prof = ownerProfile(game.teamId);
  const stakes = profileStakes(prof);
  const m = currentMandate(game) ?? (game.phase === 'offseason' || game.phase === 'midseason' ? defaultMandate(game) : null);
  const summer = game.phase === 'offseason';
  const canAsk = !!m && summer && !m.agreed && m.rounds < MAX_ASKS;
  const history = [...(game.owner?.history ?? [])].reverse();

  return (
    <section className="owner">
      <div className="card">
        <div className="desk-title">
          <h2>The owner's mandate</h2>
          {m && <span className={`chip ${m.agreed ? 'ok' : 'off'}`}>{m.agreed ? 'Agreed' : `On the table · ${MAX_ASKS - m.rounds} of ${MAX_ASKS} proposals left`}</span>}
        </div>
        <Hint id="owner">The owner sets this season's bar. Read the terms below, then accept them or negotiate.</Hint>
        <p className="note">
          {teamLabel(game.teamId, game.idx)}, {summer ? `summer of ${FIRST_YEAR + game.idx}` : seasonLabel(game.idx)}. The owner is a fictional role: <Term id="profile" at={prof.key}>{prof.label.toLowerCase()}</Term>.
        </p>
        <Flash msg={flash} />
        {m && v ? (
          <>
            <dl className="kpis">
              <div>
                <dt>
                  <Term id="target" at={String(v.effective)}>Target</Term>
                </dt>
                <dd className="kpi-text">{TARGET_SHORT[v.effective]}</dd>
              </div>
              <div>
                <dt>
                  <Term id="budget">Budget</Term>
                </dt>
                <dd className="kpi-text">{budgetShort(m.budget)}</dd>
              </div>
              <div>
                <dt>
                  <Term id="payroll">Payroll now</Term>
                </dt>
                <dd className={v.payroll > m.budget ? 'down' : ''}>{v.payroll}</dd>
              </div>
              <div>
                <dt>
                  <Term id="mandate">Odds of meeting it</Term>
                </dt>
                <dd>{pct(v.odds)}</dd>
              </div>
            </dl>
            <p className="note">{mandateSummary(m)}.</p>
            {m.raise && <p className="note">The cast clause: with a supporting cast of {RAISE_CAST} or more at the end of the season (an expensive roster), he expects one round more. Your cast is {game.cast} now, so the target reads {TARGET_SHORT[v.effective]}.</p>}
            <p className="note model">
              {v.track}: the model's estimate from the coming season's projection (playoffs, Finals and title are simulated, the rounds between are interpolated). Not a real statistic.
            </p>
            {summer && !m.agreed && (
              <div className="actions">
                <button
                  className="primary wide"
                  onClick={() => {
                    const next = acceptMandate(game);
                    onChange(next);
                    setFlash(`Agreed: ${mandateSummary(m)}.`);
                  }}
                >
                  {m.kind === 'default' ? 'Accept his terms' : 'Agree the terms on the table'}
                  <small>Answers the inbox card too</small>
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="note">The owner sets the next mandate in the summer.</p>
        )}
      </div>

      {canAsk && <Negotiate game={game} onChange={onChange} setFlash={setFlash} />}

      {m && m.log.length > 0 && (
        <Fold id="owner.talks" className="card" level={3} open title="This summer's talks" summary={`${m.log.length} ${m.log.length === 1 ? 'entry' : 'entries'}`}>
          <ul className="reasons">
            {m.log.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </Fold>
      )}

      <Fold id="owner.profile" className="card" level={3} title="The owner" summary={`${prof.label} · ceiling ${budgetShort(prof.budget)}`}>
        <p>
          <b>{prof.label}.</b> {prof.blurb}
        </p>
        <table className="ba">
          <tbody>
            <tr>
              <th scope="row">Budget ceiling</th>
              <td>{budgetLabel(prof.budget)}</td>
            </tr>
            <tr>
              <th scope="row">Tax tolerance</th>
              <td>{prof.budget >= 12 ? `${signed(prof.budget - 12, 1)} units past the tax line` : `${(12 - prof.budget).toFixed(1)} units short of it`}</td>
            </tr>
            <tr>
              <th scope="row">Over the budget</th>
              <td>−{prof.overrun} patience a unit</td>
            </tr>
            <tr>
              <th scope="row">A missed level</th>
              <td>about −{stakes.miss} patience</td>
            </tr>
            <tr>
              <th scope="row">A level beaten</th>
              <td>about +{stakes.met} patience</td>
            </tr>
            <tr>
              <th scope="row">Patience drifts to</th>
              <td>{prof.neutral} each year</td>
            </tr>
            <tr>
              <th scope="row">
                <Term id="credit">Your word</Term>
              </th>
              <td className={(game.owner?.credit ?? 0) > 0 ? 'ahead' : (game.owner?.credit ?? 0) < 0 ? 'behind' : ''}>{signed(game.owner?.credit ?? 0)}</td>
            </tr>
          </tbody>
        </table>
        {(game.owner?.bonus ?? 0) > 0 && <p className="note">You met a stretch target last season: this year's budget is {game.owner.bonus} unit looser.</p>}
      </Fold>

      {history.length > 0 && (
        <Fold id="owner.verdicts" className="card" level={3} title={<Term id="verdict">Verdicts</Term>} summary={`${history.filter((h) => h.met).length} met, ${history.filter((h) => !h.met).length} missed`}>
          <ul className="verdicts">
            {history.map((h) => (
              <li key={h.idx}>
                <span>
                  <b>{seasonLabel(h.idx)}</b> <small>{teamLabel(h.teamId, h.idx)} · {h.kind === 'default' ? 'default terms' : h.kind === 'stretch' ? 'stretch promise' : h.kind === 'retool' ? 'retool year' : 'two-year plan'}</small>
                </span>
                <span className={h.met ? 'up' : 'down'}>{resultLine(h)}</span>
                <small>
                  {signed(h.patience)} patience at season's end{h.overrun ? `; −${h.overrun} for going over the budget during the year` : ''}
                </small>
              </li>
            ))}
          </ul>
        </Fold>
      )}

      <HowToRead />
    </section>
  );
}

function Negotiate({ game, onChange, setFlash }: { game: GameState; onChange: (s: GameState) => void; setFlash: (m: string) => void }) {
  const [lever, setLever] = useState<Lever>('stretch');
  const [levels, setLevels] = useState<1 | 2>(1);
  const [want, setWant] = useState<'budget' | 'assets'>('budget');
  const [amount, setAmount] = useState(1.5);
  const base = baseTarget(game.idx);
  const def = defaultMandate(game);
  const ask: Ask = lever === 'stretch' ? { kind: 'stretch', levels, want, amount } : lever === 'retool' ? { kind: 'retool', levels } : { kind: 'plan' };
  const a = ownerAnswer(game, ask);
  const w = willingness(game);
  const maxLevels = (lever === 'stretch' ? 5 - def.target : def.target) >= 2 ? 2 : 1;
  const left = MAX_ASKS - (currentMandate(game)?.rounds ?? 0);

  return (
    <>
    <div className="card offer">
      <h3>Negotiate</h3>
      <p className="note">
        Every lever has a price. His answer is shown before you ask; asking uses one of your {left} remaining {left === 1 ? 'proposal' : 'proposals'}, and a no costs 1 patience.
      </p>
      <nav className="seg" aria-label="Lever">
        <button className={lever === 'stretch' ? 'on' : ''} onClick={() => { setLever('stretch'); setLevels(1); }}>
          Promise more
        </button>
        <button className={lever === 'retool' ? 'on' : ''} onClick={() => { setLever('retool'); setLevels(1); }}>
          Retool
        </button>
        <button className={lever === 'plan' ? 'on' : ''} onClick={() => { setLever('plan'); setLevels(1); }}>
          2-year plan
        </button>
      </nav>
      {lever !== 'plan' && (
        <fieldset>
          <legend>{lever === 'stretch' ? <Term id="stretch">Promise</Term> : <Term id="retool">Lower the target to</Term>}</legend>
          {([1, 2] as const).filter((n) => n <= maxLevels).map((n) => {
            const t = (lever === 'stretch' ? Math.min(5, def.target + n) : Math.max(0, def.target - n)) as Target;
            return (
              <label key={n} className="check">
                <input type="radio" name="levels" checked={levels === n} onChange={() => setLevels(n)} />
                <span>
                  {TARGET_LABEL[t]} <small>{n === 1 ? 'one level' : 'two levels'} {lever === 'stretch' ? 'above' : 'below'} his default ({TARGET_SHORT[def.target]})</small>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {lever === 'stretch' && (
        <fieldset>
          <legend>In exchange for</legend>
          <label className="check">
            <input
              type="radio"
              name="want"
              checked={want === 'budget'}
              onChange={() => {
                setWant('budget');
                setAmount(1.5);
              }}
            />
            <span>
              More budget <small>Tax room: a higher payroll ceiling this season</small>
            </span>
          </label>
          <label className="check">
            <input
              type="radio"
              name="want"
              checked={want === 'assets'}
              onChange={() => {
                setWant('assets');
                setAmount(8);
              }}
            />
            <span>
              Picks & cap now <small>A one-time injection, paid when you agree</small>
            </span>
          </label>
          <label className="slider">
            <span>
              Ask for <b className="num">{want === 'budget' ? amount.toFixed(1) : amount}</b>
              <small>{want === 'budget' ? `units (budget ${def.budget} → ${(def.budget + amount).toFixed(1)})` : 'picks & cap'}</small>
            </span>
            <input type="range" min={want === 'budget' ? 0.5 : 2} max={want === 'budget' ? 4 : 24} step={want === 'budget' ? 0.5 : 1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          </label>
        </fieldset>
      )}
      {lever === 'plan' && <p className="note"><Term id="plan">Two-year plan</Term>: this season's miss is forgiven (or half of it); next season's target goes up one level, to {TARGET_SHORT[Math.min(5, baseTarget(game.idx + 1).target + 1) as Target]}.</p>}

      <div className="interest">
        <div className="interest-head">
          <span>The owner's answer</span>
          <b className={a.answer === 'yes' ? 'yes' : a.answer === 'no' ? 'no' : 'counter'}>{a.problems.length ? '—' : a.answer === 'yes' ? 'He would agree' : a.answer === 'counter' ? 'He would counter' : 'He would say no'}</b>
        </div>
        <ul className="fit">
          {w.parts.map((p) => (
            <li key={p.label}>
              <span className="lbl">{p.label}</span>
              <span className={`num ${p.delta > 0 ? 'up' : p.delta < 0 ? 'down' : ''}`}>{signed(p.delta, 1)}</span>
              <small>{p.note}</small>
            </li>
          ))}
        </ul>
        <p className="note">
          Willingness for this lever: {signed(a.score, 1)} (his mood {signed(w.score, 1)}, plus how this lever sits with a {ownerProfile(game.teamId).label.toLowerCase()} owner{lever === 'retool' ? ' and the stage of his career' : ''}).
        </p>
        <ul className="reasons">
          {a.why.slice(w.parts.filter((p) => p.delta !== 0).length).map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="close">{a.take}</p>
        {a.terms && (
          <p className="note">
            {a.answer === 'yes' ? 'You would agree' : 'His counter'}: {mandateSummary(a.terms)}.
          </p>
        )}
        {a.trust !== 0 && (
          <p className="note">
            LeBron: <span className="down">{signed(a.trust)} trust</span>. {a.trustWhy}
          </p>
        )}
        {a.problems.map((p) => (
          <p key={p} className="problem">
            {p}
          </p>
        ))}
        <p className="note model">
          Base target this act: {TARGET_SHORT[base.target]}. A missed level costs about {PER_LEVEL} patience before his weighting.
        </p>
      </div>
    </div>
    <StickyAction className="actions">
      <button
        className="primary wide"
        disabled={a.problems.length > 0}
        onClick={() => {
          const r = proposeMandate(game, ask);
          onChange(r.state);
          setFlash(r.message);
        }}
      >
        Put it to the owner
        <small>{a.problems.length ? a.problems[0] : a.answer === 'yes' ? 'He agrees and the terms bind for the season' : a.answer === 'counter' ? 'His counter becomes the terms on the table' : 'He says no: −1 patience, his terms stand'}</small>
      </button>
    </StickyAction>
    </>
  );
}

function HowToRead() {
  return (
    <Fold id="glossary" openWide={false} className="card howto" title="How to read this">
      <p className="note">Every number here is the game's own model, not a real statistic. Owners are fictional roles.</p>
      <dl>
        <dt>Target</dt>
        <dd>The result he expects: missing the playoffs is fine, make the playoffs, win a round, the conference finals, the Finals or the title. Reaching it or better meets the mandate.</dd>
        <dt>Default terms</dt>
        <dd>
          The bar the season always applied: in Act 1 it climbs from no target to a playoff round, in Acts 2 and 3 it is the conference finals, in Act 4 the playoffs. From Act 2, a supporting cast of {RAISE_CAST} or more at season's end (an expensive roster) raises it one round.
        </dd>
        <dt>Budget</dt>
        <dd>A payroll ceiling in the free-agency cap sheet's units (cap line 9, tax line 12). A trade or signing that takes payroll past it costs patience at once, per unit past the higher of the ceiling and where payroll already stood.</dd>
        <dt>Promise more</dt>
        <dd>One or two levels above his default, for more budget or picks & cap now. The more open he is, the more he pays per level; a bigger promise never gets less from him. Miss it and the verdict counts every level, plus a broken promise.</dd>
        <dt>Retool year</dt>
        <dd>A lower target for a lower budget. LeBron takes it badly in his prime (Acts 2 and 3), less so late in his career, and not at all as a teenager.</dd>
        <dt>Two-year plan</dt>
        <dd>This season's miss is forgiven (or half of it on a counter); next season's target is one level higher. Not two years in a row.</dd>
        <dt>Willingness</dt>
        <dd>His mood (patience, your word, last season against his target) plus how the lever sits with his profile and his market. Yes, counter or no follows from it, never from a dice roll. Three proposals a summer; a no costs 1 patience.</dd>
        <dt>The verdict</dt>
        <dd>At season's end patience drifts a quarter of the way to his neutral, then moves about 7 per level above or below the target, times his profile's weight; a title adds 8, a met stretch promise 4 more and a looser budget next year. Gains are damped above 60. At 20 or below the next summer opens with your job on the line.</dd>
        <dt>Your word</dt>
        <dd>Kept stretch promises and big beats raise it; misses lower it (a broken stretch promise twice). It carries into the next negotiation. A new team means a new owner, who starts from zero.</dd>
        <dt>Profiles</dt>
        <dd>Fixed by market: big markets have an impatient big spender or a meddler; smaller ones a patient owner or a frugal one. Each has its own ceiling, overrun price, weights and neutral.</dd>
      </dl>
          <p className="note">
        <button type="button" className="link" onClick={() => openGlossary()}>
          Full glossary: every term in this game
        </button>
      </p>
</Fold>
  );
}
