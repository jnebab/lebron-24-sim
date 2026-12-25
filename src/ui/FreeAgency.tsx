import { useMemo, useState } from 'react';
import { DepthLine } from './Bench';
import { WINS_PER_POINT } from '../game/bench';
import { chipCount } from '../game/prices';
import { FIRST_YEAR, seasonLabel, teamLabel } from '../game/data';
import {
  CAP_LINE,
  MAX_BIDS,
  OFFER_TIERS,
  PITCH_LABEL,
  SIGN_COST,
  TAX_LINE,
  cachedProjection,
  capSheet,
  decideOwn,
  extend,
  extendable,
  faStatus,
  freeAgents,
  ownFreeAgents,
  roleOverrun,
  roleProblems,
  rolePlayers,
  signRolePlayer,
  signingChance,
  submitBid,
  suitors,
  type FreeAgent,
  type Offer,
  type OfferTier,
  type Pitch,
} from '../game/freeagency';
import { MAX_COSTARS } from '../game/league';
import { TIER_LABEL, describeStar, projection } from '../game/players';
import { playerReport, scoutingCard } from '../game/scouting';
import { STAR_BY_ID } from '../game/stars';
import type { GameState } from '../game/types';
import { FitBlock, GradeBars, MetricsBlock, ProjectionBars, pct, projectionRows, signed } from './ScoutBody';
import { Bar } from './TradeDesk';
import { BackButton, ExitLink, Flash, Fold, StickyAction, type Exit } from './kit';
import { useNavView } from './nav';
import { metricsSummary, projSummary } from './TradeDesk';
import { Term, openGlossary } from './Term';

export type FaView = { kind: 'home' } | { kind: 'card'; id: string } | { kind: 'offer'; offer: Offer };
type View = FaView;
const HOME: View = { kind: 'home' };
const viewKey = (v: View) => (v.kind === 'card' ? `card:${v.id}` : v.kind === 'offer' ? `offer:${v.offer.id}` : v.kind);

interface Props {
  game: GameState;
  onChange: (next: GameState) => void;
  /** Open on this view: a player's card or an offer. Back from it leaves the board. */
  start?: FaView;
  exit?: Exit;
}

const name = (id: string) => STAR_BY_ID[id].name;
const tierWord = (t: OfferTier) => TIER_LABEL[t];

export function FreeAgency({ game, onChange, start = HOME, exit }: Props) {
  const nav = useNavView<View>('fa', start, viewKey, undefined, exit?.leave);
  const view = nav.view;
  const [flash, setFlash] = useState<string | null>(null);
  const apply = (r: { state: GameState; ok: boolean; message: string }, home = false) => {
    if (r.ok) onChange(r.state);
    setFlash(r.message);
    if (home && r.ok) nav.reset(HOME, true);
  };
  const st = faStatus(game);

  return (
    <section className="desk">
      <div className="card desk-head">
        {view.kind === 'home' && <ExitLink exit={exit} />}
        <div className="desk-title">
          <h2>Free agency</h2>
          <span className={`chip ${st.open ? 'ok' : 'off'}`}>{st.open ? <><Term id="bids">Offers</Term> left: {st.bidsLeft} of {MAX_BIDS}</> : 'Closed'}</span>
        </div>
        {!st.open && <p className="note">{st.reason}</p>}
        {st.open && <p className="note">Summer of {FIRST_YEAR + game.idx}. Each offer is resolved the moment you send it, win or lose, so the order matters. Anyone you do not sign follows the league's own logic.</p>}
        <Flash msg={flash} />
      </div>
      {view.kind === 'home' && <Home game={game} open={(id) => nav.push({ kind: 'card', id }, `f:${id}`)} apply={apply} />}
      {view.kind === 'card' && <AgentCard game={game} id={view.id} back={nav.back} offer={(o) => nav.push({ kind: 'offer', offer: o })} />}
      {view.kind === 'offer' && <OfferBuilder game={game} offer={view.offer} setOffer={(o) => nav.replace({ kind: 'offer', offer: o })} back={nav.back} apply={(r) => apply(r, true)} />}
      <HowToRead />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Home: cap sheet, your free agents, the pool, role players
// ---------------------------------------------------------------------------

function Home({ game, open, apply }: { game: GameState; open: (id: string) => void; apply: (r: { state: GameState; ok: boolean; message: string }) => void }) {
  const st = faStatus(game);
  const sheet = capSheet(game);
  const own = ownFreeAgents(game);
  const ext = extendable(game);
  const pool = freeAgents(game);
  const roles = rolePlayers(game);
  const mine = game.costars.map((c) => c.id);

  return (
    <>
      <Fold id="fa.cap" className="card" level={3} title={<Term id="capsheet">Your cap sheet</Term>} summary={`Payroll ${sheet.payroll} · ${sheet.statusLabel}`}>
        <p className="note model">The game's payroll model in units, not real salaries: max 3, near-max 2, mid-level 1, minimum and rookie scale ½, role players one per 15 depth.</p>
        <table className="ba cap">
          <tbody>
            {sheet.rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">
                  {r.label === 'Role players' ? (
                    <Term id="depth" value={game.depth}>
                      {r.label}
                    </Term>
                  ) : (
                    r.label
                  )}
                  {r.detail && <small>{r.detail}</small>}
                </th>
                <td>{r.units}</td>
              </tr>
            ))}
            <tr className="total">
              <th scope="row">
                <Term id="payroll">Payroll</Term>
              </th>
              <td>{sheet.payroll}</td>
            </tr>
          </tbody>
        </table>
        <div className="capbar" aria-hidden="true">
          <i style={{ width: `${Math.min(100, (sheet.payroll / (TAX_LINE + 3)) * 100)}%` }} className={sheet.status} />
          <b style={{ left: `${(CAP_LINE / (TAX_LINE + 3)) * 100}%` }} title="Cap" />
          <b style={{ left: `${(TAX_LINE / (TAX_LINE + 3)) * 100}%` }} title="Tax" />
        </div>
        <p className="note">
          Cap line {CAP_LINE}, tax line {TAX_LINE}. <b>{sheet.statusLabel}.</b>
        </p>
        <ul className="can">
          {OFFER_TIERS.map((t) => (
            <li key={t} className={sheet.can[t].ok ? 'ok' : 'no'}>
              <b>{t === 'mid' ? <Term id="mle">{tierWord(t)}</Term> : tierWord(t)}</b> <small>{sheet.can[t].ok ? '✓' : '✗'} {sheet.can[t].how} · costs {SIGN_COST[t]}+ chips</small>
            </li>
          ))}
        </ul>
      </Fold>

      {(own.length > 0 || ext.length > 0) && (
        <div className="card">
          <h3>
            <Term id="ownfa">Your free agents</Term>
          </h3>
          {own.length > 0 && <p className="note">Their deals ran out. Re-sign at the July price or let them go. If you start the season without deciding, co-stars re-sign when you can afford it and drafted players stay only if they have become useful.</p>}
          <ul className="offers">
            {own.map((o) => (
              <li key={o.id}>
                <span className="who">
                  <b>{o.name}</b>
                  <small>
                    {o.kind === 'costar' ? 'Co-star' : 'Drafted player, restricted'} · age {o.age} · value {o.value} now, {o.nextValue} next year
                  </small>
                  <small>
                    New deal: {TIER_LABEL[o.deal.tier]}, through {seasonLabel(o.deal.end)}. {o.walksTo ? `If he walks he signs with ${teamLabel(o.walksTo, game.idx)}.` : 'If he walks he leaves the league picture.'}
                  </small>
                </span>
                <span className="get">
                  <button className="small" disabled={!st.open} onClick={() => apply(decideOwn(game, o.id, false))}>
                    Let go
                  </button>
                  <button className="small" disabled={!st.open || o.cost > game.assets} onClick={() => apply(decideOwn(game, o.id, true))}>
                    Re-sign ({o.cost})
                  </button>
                </span>
              </li>
            ))}
            {ext.map((x) => (
              <li key={x.id}>
                <span className="who">
                  <b>{name(x.id)}</b>
                  <small>Final year of his deal: extend now (cheaper than July), or decide next summer.</small>
                </span>
                <span className="get">
                  <span />
                  <button
                    className="small"
                    disabled={x.cost > game.assets}
                    onClick={() => apply(extend(game, x.id))}
                  >
                    Extend ({x.cost})
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <h3>
          Free agents <span className="count">{pool.length} stars</span>
        </h3>
        {game.idx === 0 ? (
          <p className="note">Nobody of note is on the market in 2003: the stars all have deals. Role players below.</p>
        ) : pool.length === 0 ? (
          <p className="note">No stars hit the open market this summer. Restricted free agents (players coming off rookie deals) are not listed: their teams match any offer.</p>
        ) : (
          <p className="note">Stars whose deals ran out last season. Value is what he adds to your cast after fit. {game.costars.length >= MAX_COSTARS ? 'Your three co-star slots are full: trade one before you can sign a star.' : ''}</p>
        )}
        <ul className="mlist">
          {pool.map((f) => {
            const fit = playerReport(describeStar(f.id), game.idx, mine.map(describeStar)).fit.mult;
            return (
              <li key={f.id}>
                <button className="row" data-nav={`f:${f.id}`} onClick={() => open(f.id)}>
                  <span className="who">
                    <b>{name(f.id)}</b>
                    <small>
                      {STAR_BY_ID[f.id].pos} · {f.age} · from {teamLabel(f.from, game.idx)}
                    </small>
                    <small>
                      Asks {tierWord(f.ask).toLowerCase()}, {f.years} {f.years === 1 ? 'year' : 'years'}
                      {f.bid ? (f.bid.signed ? ' · signed with you' : ` · said no, joined ${teamLabel(f.bid.went ?? f.dest, game.idx)}`) : ''}
                    </small>
                  </span>
                  <span className="val">
                    <b>+{(f.value * fit).toFixed(1)}</b>
                    <small>fit {fit.toFixed(2)}</small>
                    <small className="price">{SIGN_COST[f.ask]}+ chips</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="card">
        <h3>Role players</h3>
        <p className="depth-sum">
          <DepthLine depth={game.depth} players={game.bench?.length} cast={game.cast} />
        </p>
        <p className="note">Unnamed veterans who join your bench right away, adding their value to your depth. Two can take the mid-level exception (once a summer, under the tax); the rest sign for the minimum (up to three). They do not use your offers.</p>
        <ul className="offers">
          {roles.map((p) => {
            const problems = roleProblems(game, p);
            const over = p.signed ? null : roleOverrun(game, p);
            return (
              <li key={p.id}>
                <span className="who">
                  <b>{p.archetype}</b>
                  <small>
                    {p.desc.pos} · age {p.age} · {p.kind === 'mle' ? 'mid-level exception' : 'minimum'} · shooting {p.desc.profile.shooting}, creation {p.desc.profile.creation}, defence {p.desc.profile.defence}, rim {p.desc.profile.rim}
                  </small>
                  {p.signed && <small>On your bench now: see him on the Roster.</small>}
                  {!p.signed && problems.length > 0 && st.open && <small>{problems[0]}</small>}
                  {over && over.patience < 0 && <small className="budget-line over">{over.line}</small>}
                </span>
                <span className="get">
                  <span>
                    +{p.value} depth <small>≈{(p.value * WINS_PER_POINT).toFixed(1)} wins</small>
                  </span>
                  <button className="small" disabled={p.signed || problems.length > 0} onClick={() => apply(signRolePlayer(game, p.id))}>
                    {p.signed ? 'Signed' : `Sign (${p.ask})${over && over.patience < 0 ? ` · −${-over.patience} patience` : ''}`}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// A free agent's card
// ---------------------------------------------------------------------------

function AgentCard({ game, id, back, offer }: { game: GameState; id: string; back: () => void; offer: (o: Offer) => void }) {
  const f = freeAgents(game).find((x) => x.id === id) as FreeAgent | undefined;
  const c = useMemo(() => scoutingCard(game, id), [game, id]);
  const st = faStatus(game);
  const mine = game.costars.map((x) => x.id);
  const now = useMemo(() => cachedProjection(game, mine, game.depth), [game]);
  const withHim = useMemo(() => (game.costars.length < MAX_COSTARS ? cachedProjection(game, [...mine, id], game.depth) : null), [game, id]);
  if (!f) {
    return (
      <div className="card">
        <BackButton onClick={back} />
        <p className="note">He is no longer on the market.</p>
      </div>
    );
  }
  const contract = projection(c.p, game.idx, f.years);
  const lastYear = contract[contract.length - 1];
  const rivals = suitors(game, f);
  const row = (label: string, x: string, y: string, better?: boolean | null) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{x}</td>
      <td className={better === true ? 'ahead' : better === false ? 'behind' : ''}>{y}</td>
    </tr>
  );
  return (
    <article className="card scard">
      <BackButton onClick={back}>Back to the board</BackButton>
      <header>
        <p className="kicker">{c.p.profile.archetype}</p>
        <h3>{c.p.name}</h3>
        <p className="note">
          {c.p.pos} · age {c.age} · free agent from {teamLabel(f.from, game.idx)} · {c.trend}
        </p>
      </header>

      <Fold id="fa.wants" className="sec" open title="What he wants" summary={`${tierWord(f.ask)}, ${f.years} ${f.years === 1 ? 'year' : 'years'} · else ${teamLabel(f.dest, game.idx)}`}>
        <dl className="facts">
          <div>
            <dt>
              <Term id="contract">Asking tier</Term>
            </dt>
            <dd>{tierWord(f.ask)}</dd>
          </div>
          <div>
            <dt>Years</dt>
            <dd>
              {f.years} <small className="sub">(1 to {f.maxYears})</small>
            </dd>
          </div>
          <div>
            <dt>Last year of that deal</dt>
            <dd>
              {seasonLabel(lastYear.idx)} <small className="sub">age {lastYear.age}, value {lastYear.mid.toFixed(1)}</small>
            </dd>
          </div>
          <div>
            <dt>Otherwise he signs with</dt>
            <dd>{teamLabel(f.dest, game.idx)}</dd>
          </div>
        </dl>
        <h4>Age curve over the deal</h4>
        <ProjectionBars rows={projectionRows(contract)} />
      </Fold>

      <Fold id="fa.with" className="sec" open title="With him" summary={withHim ? `Title odds ${pct(now.titleOdds)} → ${pct(withHim.titleOdds)}` : 'Your co-star slots are full'}>
        <p className="note model">Model estimates for this timeline, not real statistics.</p>
        <table className="ba">
          <thead>
            <tr>
              <th />
              <th scope="col">Now</th>
              <th scope="col">With him</th>
            </tr>
          </thead>
          <tbody>
            {withHim ? (
              <>
                {row('Supporting cast', `${now.cast}`, `${withHim.cast}`, withHim.cast > now.cast)}
                {row('Projected wins', `${now.wins}`, `${withHim.wins}`, withHim.wins === now.wins ? null : withHim.wins > now.wins)}
                {row('Playoff odds', pct(now.playoffOdds), pct(withHim.playoffOdds))}
                {row('Title odds', pct(now.titleOdds), pct(withHim.titleOdds), withHim.titleOdds === now.titleOdds ? null : withHim.titleOdds > now.titleOdds)}
              </>
            ) : (
              <tr>
                <td colSpan={3}>Your three co-star slots are full.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Fold>

      <Fold id="fa.bids" className="sec" title={<Term id="signing">Competing bids</Term>} summary={rivals[0] ? `Front-runner: ${teamLabel(rivals[0].teamId, game.idx)} (${rivals[0].strength})` : ''}>
        <ul className="suitors">
          {rivals.map((r) => (
            <li key={r.teamId}>
              <span className="lbl">
                <b>{teamLabel(r.teamId, game.idx)}</b>
                <small>{r.pitch}</small>
              </span>
              <Bar value={r.strength} max={100} />
              <span className="num">{r.strength}</span>
            </li>
          ))}
        </ul>
      </Fold>

      <Fold id="scout.metrics" className="sec" title="Advanced metrics" summary={metricsSummary(c.metrics)}>
        <MetricsBlock m={c.metrics} />
        <GradeBars grades={c.grades} />
      </Fold>

      <Fold id="scout.projection" className="sec" title="Projection" summary={projSummary(c.projection)}>
        <ProjectionBars rows={projectionRows(c.projection)} />
      </Fold>

      <Fold id="scout.fit" className="sec" title="Fit beside LeBron and your co-stars" summary={`Fit ×${c.fit.mult.toFixed(2)} · +${c.adjusted.toFixed(1)} to the cast`}>
        <FitBlock fit={c.fit} value={c.metrics.value} />
      </Fold>

      <StickyAction className="actions">
        <button className="primary wide" disabled={!st.open || !!f.bid || st.bidsLeft <= 0} onClick={() => offer({ id, tier: capSheet(game).can[f.ask].ok ? f.ask : 'mid', years: Math.min(f.years, f.maxYears), pitch: f.age <= 26 ? 'costar' : 'starter' })}>
          Make an offer
          {(!st.open || f.bid || st.bidsLeft <= 0) && <small>{!st.open ? st.reason : f.bid ? 'You already made him an offer this summer' : `You have made ${MAX_BIDS} offers this summer`}</small>}
        </button>
      </StickyAction>
    </article>
  );
}

// ---------------------------------------------------------------------------
// The offer
// ---------------------------------------------------------------------------

function OfferBuilder({ game, offer, setOffer, back, apply }: { game: GameState; offer: Offer; setOffer: (o: Offer) => void; back: () => void; apply: (r: { state: GameState; ok: boolean; message: string }) => void }) {
  const f = freeAgents(game).find((x) => x.id === offer.id);
  const c = useMemo(() => signingChance(game, offer), [game, offer]);
  const sheet = capSheet(game);
  if (!f) return null;
  return (
    <div className="card offer">
      <BackButton onClick={back}>Back to his card</BackButton>
      <h3>Offer to {name(offer.id)}</h3>
      <fieldset>
        <legend>
          <Term id="contract">Money</Term>
        </legend>
        {OFFER_TIERS.map((t) => (
          <label key={t} className="check">
            <input type="radio" name="tier" checked={offer.tier === t} onChange={() => setOffer({ ...offer, tier: t })} />
            <span>
              {tierWord(t)}
              {t === f.ask ? ' (his ask)' : ''} <small>{sheet.can[t].ok ? sheet.can[t].how : `Not available: ${sheet.can[t].how.toLowerCase()}`}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Years</legend>
        <label className="slider">
          <span>
            <b className="num">{offer.years}</b> {offer.years === 1 ? 'year' : 'years'}
            <small>
              through {seasonLabel(game.idx + offer.years - 1)} · he wants {f.years}
            </small>
          </span>
          <input type="range" min={1} max={f.maxYears} value={offer.years} onChange={(e) => setOffer({ ...offer, years: Number(e.target.value) })} />
        </label>
      </fieldset>
      <fieldset>
        <legend>
          <Term id="signing">The pitch</Term>
        </legend>
        {(Object.keys(PITCH_LABEL) as Pitch[]).map((p) => (
          <label key={p} className="check">
            <input type="radio" name="pitch" checked={offer.pitch === p} onChange={() => setOffer({ ...offer, pitch: p })} />
            <span>{PITCH_LABEL[p]}</span>
          </label>
        ))}
      </fieldset>

      <div className="interest">
        <div className="interest-head">
          <span>
            <Term id="signing" value={Math.round(c.chance * 100)}>Signing chance</Term>
          </span>
          <b className={c.chance >= 0.5 ? 'yes' : 'no'}>{pct(c.chance)}</b>
        </div>
        <span className="imeter" aria-hidden="true">
          <i className={c.chance >= 0.5 ? 'yes' : ''} style={{ width: `${c.chance * 100}%` }} />
        </span>
        <ul className="fit">
          {c.parts.map((p) => (
            <li key={p.label}>
              <span className="lbl">{p.label}</span>
              <span className={`num ${p.delta > 0 ? 'up' : p.delta < 0 ? 'down' : ''}`}>{signed(p.delta, 1)}</span>
              <small>{p.note}</small>
            </li>
          ))}
        </ul>
        <p className="note">Your pitch scores {c.parts.reduce((a, p) => a + p.delta, 0).toFixed(1)} against {c.rivals.map((r) => `${teamLabel(r.teamId, game.idx)} ${r.score.toFixed(1)}`).join(', ')}. The chance is your share of the room.</p>
        <table className="ba">
          <tbody>
            <tr>
              <th scope="row">Cost</th>
              <td>{chipCount(c.cost)}</td>
            </tr>
            <tr>
              <th scope="row">Title odds</th>
              <td>
                {pct(c.titleNow)} → {pct(c.titleWith)}
              </td>
            </tr>
            <tr>
              <th scope="row">LeBron</th>
              <td className={c.trust > 0 ? 'ahead' : ''}>{signed(c.trust)} trust</td>
            </tr>
            <tr>
              <th scope="row">The owner</th>
              <td className={c.patience < 0 ? 'behind' : ''}>{signed(c.patience)} patience</td>
            </tr>
          </tbody>
        </table>
        {c.budget && c.budget.budget > 0 && (
          <p className={`budget-line${c.budget.patience < 0 ? ' over' : ''}`}>
            <b>The owner’s budget:</b> payroll {c.budget.before} → {c.budget.after} units against a ceiling of {c.budget.budget}. {c.budget.line ?? 'Within the budget: no cost.'}
          </p>
        )}
        <ul className="reasons">
          {[...c.trustWhy, ...c.patienceWhy].map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        {c.problems.map((p) => (
          <p key={p} className="problem">
            {p}
          </p>
        ))}
      </div>
      <StickyAction className="actions">
        <button className="primary wide" disabled={c.problems.length > 0} onClick={() => apply(submitBid(game, offer))}>
          Send the offer ({pct(c.chance)})
          <small>{c.problems.length ? c.problems[0] : 'He answers at once. Win or lose, it uses one of your offers.'}</small>
        </button>
      </StickyAction>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Glossary
// ---------------------------------------------------------------------------

function HowToRead() {
  return (
    <Fold id="glossary" openWide={false} className="card howto" title="How to read this">
      <p className="note">Every number here is the game's own model for this timeline, not a real statistic, and contracts are the model's, not real deals.</p>
      <dl>
        <dt>Payroll units</dt>
        <dd>A readable cap model, not dollars: LeBron and any max deal count 3, near-max 2, mid-level 1, minimum and rookie scale ½, and role players one unit per 15 depth.</dd>
        <dt>Room, exceptions, tax</dt>
        <dd>Under the cap line ({CAP_LINE}) you can sign anyone whose contract fits in the room. Over it, you have the mid-level exception once a summer and minimum deals. Over the tax line ({TAX_LINE}), minimums only, and every signing costs owner patience.</dd>
        <dt>Cost</dt>
        <dd>A signing costs chips (the cap half of the meter): {SIGN_COST.max} for a max deal, {SIGN_COST['near-max']} near-max, {SIGN_COST.mid} mid-level, {SIGN_COST.min} minimum, plus one for each guaranteed year past three.</dd>
        <dt>Signing chance</dt>
        <dd>Your offer's score against the rival suitors' pitches: money against his ask, your title odds with him, his age and what he wants (veterans chase rings and take less, young stars want the max and a role), market and recent titles, and LeBron's trust (a happy LeBron recruits). Your chance is your share.</dd>
        <dt>Competing bids</dt>
        <dd>Where the league's own logic sends him is the front-runner; the others are teams with room or a contender's pitch. If he turns you down he signs with the front-runner.</dd>
        <dt>Offers</dt>
        <dd>{MAX_BIDS} offers a summer, each answered at once. A failed offer costs nothing but the offer itself, so the order you make them in matters.</dd>
        <dt>Your free agents</dt>
        <dd>A co-star whose deal ran out re-signs at the July price or walks; extending him a year early is cheaper (here or on the Trade Desk). Drafted players come off their rookie deals as restricted free agents.</dd>
        <dt>Age curve</dt>
        <dd>His projected value for each season of the deal he wants: the last year shows what you are paying for at the end.</dd>
      </dl>
          <p className="note">
        <button type="button" className="link" onClick={() => openGlossary()}>
          Full glossary: every term in this game
        </button>
      </p>
</Fold>
  );
}
