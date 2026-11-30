import { useMemo, useState, type ReactNode } from 'react';
import { picksAndCap } from '../game/prices';
import { TEAMS, seasonLabel, teamLabel } from '../game/data';
import { MAX_COSTARS } from '../game/league';
import { TIER_LABEL } from '../game/players';
import { currentRoster, projectSeason, scoutingCard, teamNeeds, type ScoutingCard } from '../game/scouting';
import { STAR_BY_ID, starValue } from '../game/stars';
import {
  MAX_ROUNDS,
  MAX_TRADES,
  MODE_LABEL,
  currentTalks,
  declineOffer,
  deskOffers,
  offerState,
  offerTrade,
  proposeTrade,
  rivalBid,
  talksWith,
  tradeLine,
  walkAway,
  STATUS_LABEL,
  applyTrade,
  depthBuyCost,
  depthDeal,
  depthSellValue,
  evaluate,
  expiringCostars,
  extend,
  extensionCost,
  market,
  previewTrade,
  saleOffers,
  windowStatus,
  type Listing,
  type Status,
  type Trade,
} from '../game/trades';
import type { GameState, TradeOffer } from '../game/types';
import { BackButton, Flash, Fold, StickyAction } from './kit';
import { useNavView } from './nav';
import { Hint } from './Hint';
import { Term, openGlossary } from './Term';

type View = { kind: 'home' } | { kind: 'market' } | { kind: 'card'; id: string; from: 'home' | 'market' } | { kind: 'offer'; trade: Trade } | { kind: 'sell'; id: string } | { kind: 'confirm'; trade: Trade };
type Push = (v: View, opener?: string) => void;
const HOME: View = { kind: 'home' };
/** Views that share a scroll position: a card per player, an offer per team; segments by name. */
const viewKey = (v: View) => (v.kind === 'card' ? `card:${v.id}` : v.kind === 'offer' ? `offer:${v.trade.teamId}` : v.kind);

interface Props {
  game: GameState;
  onChange: (next: GameState) => void;
  /** Open this player's card first (e.g. the star he asked for) */
  focus?: string | null;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const signed = (n: number, digits = 0) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`;
const name = (id: string) => STAR_BY_ID[id].name;

export function TradeDesk({ game, onChange, focus }: Props) {
  const nav = useNavView<View>('desk', HOME, viewKey, focus ? { kind: 'card', id: focus, from: 'home' } : undefined);
  const view = nav.view;
  const [flash, setFlash] = useState<string | null>(null);
  const done = (next: GameState, message: string) => {
    onChange(next);
    setFlash(message);
    if (view.kind !== 'home') nav.reset(HOME, true);
  };
  const win = windowStatus(game);

  return (
    <section className="desk">
      <div className="card desk-head">
        <div className="desk-title">
          <h2>Trade desk</h2>
          <span className={`chip ${win.open ? 'ok' : 'off'}`}>{win.open ? <>{win.name === 'summer' ? 'Summer' : 'Deadline'} <Term id="window">window</Term>: {win.left} of {MAX_TRADES} deals left</> : 'Closed'}</span>
        </div>
        <Hint id="desk">Where you buy and sell stars. Start with the Overview, then browse the Market and open a player's card.</Hint>
        {!win.open && <p className="note">{win.reason}</p>}
        <nav className="seg" aria-label="Trade desk">
          <button className={view.kind === 'home' ? 'on' : ''} aria-current={view.kind === 'home' ? 'page' : undefined} onClick={() => nav.reset(HOME)}>
            Overview
          </button>
          <button
            className={view.kind === 'market' || (view.kind === 'card' && view.from === 'market') ? 'on' : ''}
            aria-current={view.kind === 'market' ? 'page' : undefined}
            onClick={() => nav.reset({ kind: 'market' })}
          >
            Market
          </button>
          <button className={view.kind === 'sell' ? 'on' : ''} aria-current={view.kind === 'sell' ? 'page' : undefined} disabled={!game.costars.length} onClick={() => nav.reset({ kind: 'sell', id: game.costars[0]?.id })}>
            Sell
          </button>
        </nav>
        <Flash msg={flash} />
      </div>

      {view.kind === 'home' && <DeskOffers game={game} push={nav.push} onChange={(s, m) => (s === game ? setFlash(m) : done(s, m))} />}
      {view.kind === 'home' && <Overview game={game} push={nav.push} onChange={(s, m) => (s === game ? setFlash(m) : done(s, m))} />}
      {view.kind === 'home' && <TalksLog game={game} />}
      {view.kind === 'market' && <Market game={game} open={(id) => nav.push({ kind: 'card', id, from: 'market' }, `m:${id}`)} />}
      {view.kind === 'card' && (
        <Card
          game={game}
          id={view.id}
          back={nav.back}
          offer={(teamId) => {
            const price = market(game).find((l) => l.id === view.id)?.price ?? 0;
            nav.push({ kind: 'offer', trade: { teamId, get: [view.id], give: [], assets: Math.min(price, game.assets), depth: 0 } });
          }}
          sell={() => nav.reset({ kind: 'sell', id: view.id })}
        />
      )}
      {view.kind === 'offer' && (
        <Offer
          game={game}
          trade={view.trade}
          setTrade={(t) => nav.replace({ kind: 'offer', trade: t })}
          review={(t) => nav.push({ kind: 'confirm', trade: t })}
          back={nav.back}
          cancel={() => nav.reset({ kind: 'market' })}
          talk={(next, message) => {
            onChange(next);
            setFlash(message);
          }}
        />
      )}
      {view.kind === 'sell' && <Sell game={game} id={view.id} pick={(id) => nav.replace({ kind: 'sell', id })} review={(t) => nav.push({ kind: 'confirm', trade: t })} />}
      {view.kind === 'confirm' && (
        <Confirm
          game={game}
          trade={view.trade}
          back={nav.back}
          confirm={() => {
            const r = applyTrade(game, view.trade);
            if (r.ok) done(r.state, r.message);
            else setFlash(r.message);
          }}
        />
      )}
      <HowToRead />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Overview: needs, projection, rivals, your roster and role players
// ---------------------------------------------------------------------------

function Overview({ game, push, onChange }: { game: GameState; push: Push; onChange: (s: GameState, message: string) => void }) {
  const proj = useMemo(() => projectSeason(game, currentRoster(game), 300), [game]);
  const needs = teamNeeds(game);
  const win = windowStatus(game);
  const deadline = win.name === 'deadline';
  const expiring = expiringCostars(game);
  const [step, setStep] = useState(4);
  const buy = depthBuyCost(step, deadline);
  const sell = depthSellValue(Math.min(step, game.depth), deadline);
  const want = game.want && !game.costars.some((c) => c.id === game.want) ? game.want : null;

  return (
    <>
      {want && (
        <button className="card want" data-nav={`w:${want}`} onClick={() => push({ kind: 'card', id: want, from: 'home' }, `w:${want}`)}>
          <span className="kicker">He asked for</span>
          <b>{name(want)}</b>
          <small>Land him before the season ends and he will remember it. Tap for his card.</small>
        </button>
      )}

      <div className="card">
        <h3>The coming season</h3>
        <p className="note model"><Term id="model">Model estimates</Term> for this timeline, not real statistics.</p>
        <dl className="kpis">
          <div>
            <dt>
              <Term id="projected">Projected wins</Term>
            </dt>
            <dd>{proj.wins}</dd>
          </div>
          <div>
            <dt>
              <Term id="odds">Playoffs</Term>
            </dt>
            <dd>{pct(proj.playoffOdds)}</dd>
          </div>
          <div>
            <dt>Finals</dt>
            <dd>{pct(proj.finalsOdds)}</dd>
          </div>
          <div>
            <dt>Title</dt>
            <dd>{pct(proj.titleOdds)}</dd>
          </div>
        </dl>
        <Fold id="desk.needs" title={<Term id="needs">What the roster lacks</Term>} summary={needsSummary(needs)}>
        <ul className="needs">
          {needs.map((n) => (
            <li key={n.key} className={n.lacking ? 'lack' : ''}>
              <span className="lbl">{n.label}</span>
              <Bar value={n.score} max={10} bad={n.lacking} />
              <span className="num">{n.score.toFixed(1)}</span>
              <small>{n.note}</small>
            </li>
          ))}
        </ul>
        </Fold>
        <Fold id="desk.rivals" title="Top rivals" summary={proj.rivals[0] ? `${teamLabel(proj.rivals[0].teamId, game.idx)} ${proj.rivals[0].wins} W, ${pct(proj.rivals[0].titleOdds)} title` : ''}>
        <ul className="rivals-proj">
          {proj.rivals.map((r) => (
            <li key={r.teamId}>
              <span>
                <b>{teamLabel(r.teamId, game.idx)}</b> <small>{r.conf === 'E' ? 'East' : 'West'}</small>
                <small className="stars">{r.stars.map(name).join(', ') || 'No stars; depth and coaching'}</small>
              </span>
              <span className="num">
                {r.wins} W<small>{pct(r.titleOdds)} title</small>
              </span>
            </li>
          ))}
        </ul>
        </Fold>
      </div>

      <div className="card">
        <h3>
          Your roster <span className="count">{game.costars.length} of {MAX_COSTARS} <Term id="costar">co-stars</Term></span>
        </h3>
        <ul className="mlist">
          {game.costars.map((c) => {
            const card = scoutingCard(game, c.id);
            const isExp = expiring.includes(c.id);
            const cost = extensionCost(game, c.id);
            return (
              <li key={c.id}>
                <button className="row" data-nav={`r:${c.id}`} onClick={() => push({ kind: 'card', id: c.id, from: 'home' }, `r:${c.id}`)}>
                  <span className="who">
                    <b>{card.p.name}</b>
                    <small>
                      {card.p.pos} · {card.age} · {card.yearsLeft} {card.yearsLeft === 1 ? 'year' : 'years'} left · {TIER_LABEL[card.deal.tier]}
                      {acquiredNote(game, c.id)}
                    </small>
                  </span>
                  <span className="val">
                    <b>+{card.adjusted.toFixed(1)}</b>
                    <small>
                      {card.metrics.value} × fit {card.fit.mult.toFixed(2)}
                    </small>
                  </span>
                </button>
                {isExp && (
                  <div className="row-actions">
                    <small><Term id="extension">Final year</Term>: he can leave next summer. Extend now for {picksAndCap(cost)}, or re-sign him in July at full price (if you have the room).</small>
                    <button
                      className="small"
                      disabled={cost > game.assets}
                      onClick={() => {
                        const r = extend(game, c.id);
                        onChange(r.state, r.message);
                      }}
                    >
                      Extend ({cost})
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="depth">
          <div className="depth-head">
            <span>
              <b>Role players</b> <small>Depth {game.depth}</small>
            </span>
            <label className="stepper">
              <span className="sr">Points of depth</span>
              <button className="small" aria-label="Fewer" onClick={() => setStep(Math.max(2, step - 2))}>
                −
              </button>
              <span className="num">{step}</span>
              <button className="small" aria-label="More" onClick={() => setStep(Math.min(20, step + 2))}>
                +
              </button>
            </label>
          </div>
          <div className="depth-actions">
            <button className="small" disabled={!win.open || buy > game.assets} onClick={() => { const r = depthDeal(game, step); onChange(r.state, r.message); }}>
              Buy {step} for {buy} picks
            </button>
            <button className="small" disabled={!win.open || game.depth === 0} onClick={() => { const r = depthDeal(game, -step); onChange(r.state, r.message); }}>
              Sell {Math.min(step, game.depth)} for {sell} picks
            </button>
          </div>
          <small className="note">Role-player deals count as one of the window's deals. {deadline ? 'Deadline prices are higher.' : 'Summer prices.'}</small>
        </div>
      </div>
    </>
  );
}

function needsSummary(needs: ReturnType<typeof teamNeeds>): string {
  const lack = needs.filter((n) => n.lacking);
  return lack.length ? `Lacking: ${lack.map((n) => n.label.toLowerCase()).join(', ')}` : 'Nothing badly lacking';
}

function acquiredNote(game: GameState, id: string): string {
  return windowStatus(game).acquired.includes(id) ? ' · new: no re-trade this window' : '';
}

// ---------------------------------------------------------------------------
// Market list
// ---------------------------------------------------------------------------

type Sort = 'impact' | 'fit' | 'price' | 'age';

function Market({ game, open }: { game: GameState; open: (id: string) => void }) {
  const all = useMemo(() => market(game), [game]);
  const [pos, setPos] = useState('all');
  const [status, setStatus] = useState<'all' | 'available' | Status>('available');
  const [sort, setSort] = useState<Sort>('impact');
  const list = all
    .filter((l) => pos === 'all' || l.pos === pos)
    .filter((l) => (status === 'all' ? true : status === 'available' ? l.status !== 'untouchable' : l.status === status))
    .sort((a, b) => (sort === 'impact' ? b.adjusted - a.adjusted : sort === 'fit' ? b.fit - a.fit || b.adjusted - a.adjusted : sort === 'price' ? a.price - b.price : a.age - b.age));

  return (
    <div className="card">
      <div className="filters">
        <label>
          <span>Position</span>
          <select value={pos} onChange={(e) => setPos(e.target.value)}>
            <option value="all">All</option>
            {['PG', 'SG', 'SF', 'PF', 'C'].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="available">Available</option>
            <option value="block">On the block</option>
            <option value="listening">Listening</option>
            <option value="untouchable">Untouchable</option>
            <option value="all">Everyone</option>
          </select>
        </label>
        <label>
          <span>Sort by</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="impact">Impact</option>
            <option value="fit">Fit</option>
            <option value="price">Price</option>
            <option value="age">Age</option>
          </select>
        </label>
      </div>
      <p className="note">
        {list.length} {list.length === 1 ? 'player' : 'players'}. Value is what he adds to your cast after fit; price is in picks & cap. You have {picksAndCap(game.assets)} and {game.depth} depth.
      </p>
      <ul className="mlist">
        {list.map((l) => (
          <li key={l.id}>
            <MarketRow l={l} idx={game.idx} onClick={() => open(l.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function MarketRow({ l, idx, onClick }: { l: Listing; idx: number; onClick: () => void }) {
  return (
    <button className="row" data-nav={`m:${l.id}`} onClick={onClick}>
      <span className="who">
        <b>{name(l.id)}</b>
        <small>
          {l.pos} · {l.age} · {teamLabel(l.teamId, idx)} · {l.yearsLeft === 1 ? 'expiring' : `${l.yearsLeft} yrs`}
        </small>
        <StatusChip status={l.status} />
      </span>
      <span className="val">
        <b>+{l.adjusted.toFixed(1)}</b>
        <small>fit {l.fit.toFixed(2)}</small>
        <small className="price">{l.status === 'untouchable' ? '—' : `${l.price} picks`}</small>
      </span>
    </button>
  );
}

function StatusChip({ status, term }: { status: Status; /** Explain on tap (only where the chip is not inside a button) */ term?: boolean }) {
  return <em className={`chip st-${status}`}>{term ? <Term id="status" at={status}>{STATUS_LABEL[status]}</Term> : STATUS_LABEL[status]}</em>;
}

// ---------------------------------------------------------------------------
// Scouting card
// ---------------------------------------------------------------------------

function Card({ game, id, back, offer, sell }: { game: GameState; id: string; back: () => void; offer: (teamId: string) => void; sell: () => void }) {
  const c: ScoutingCard = useMemo(() => scoutingCard(game, id), [game, id]);
  const listing = market(game).find((l) => l.id === id);
  const rb = listing?.status === 'block' ? rivalBid(game, id) : null;
  const win = windowStatus(game);
  const m = c.metrics;
  const maxProj = Math.max(1, ...c.projection.map((y) => y.high));
  return (
    <article className="card scard">
      <BackButton onClick={back} />
      <header>
        <p className="kicker">{c.p.profile.archetype}</p>
        <h3>{c.p.name}</h3>
        <p className="note">
          {c.p.pos} · age {c.age} · {c.teamId && TEAMS[c.teamId] ? c.sinceBefore2003 ? `${teamLabel(c.teamId, game.idx)} since before 2003` : `${teamLabel(c.teamId, game.idx)}, ${c.seasonsWithTeam} ${c.seasonsWithTeam === 1 ? 'season' : 'seasons'}` : 'Out of the league'} · {c.trend}
        </p>
        {listing && (
          <p className="status-line">
            <StatusChip status={listing.status} term /> <span>{listing.reason}</span>
          </p>
        )}
        {rb && (
          <p className="rival">
            <Term id="rivalbid">Another team</Term> has offered about {rb.lo === rb.hi ? rb.bid : `${rb.lo}–${rb.hi}`} picks & cap{rb.lo !== rb.hi ? ' (the range narrows the more you talk to his team)' : ''}.
            {rb.risk > 0 ? ` If you open talks for him and do not close this summer, there is a ${pct(rb.risk)} chance he is gone by the deadline.` : ''}
          </p>
        )}
      </header>

      <Fold id="scout.contract" className="sec" title="Contract" summary={`${c.yearsLeft} ${c.yearsLeft === 1 ? 'year' : 'years'} left · ${c.tierLabel}${listing && listing.status !== 'untouchable' ? ` · asks ${listing.price} picks` : ''}`}>
        <dl className="facts">
          <div>
            <dt>Years left</dt>
            <dd>{c.yearsLeft}</dd>
          </div>
          <div>
            <dt>
              <Term id="contract">Salary tier</Term>
            </dt>
            <dd>{c.tierLabel}</dd>
          </div>
          <div>
            <dt>Signed through</dt>
            <dd>{seasonLabel(game.idx + c.yearsLeft - 1)}</dd>
          </div>
          {listing && listing.status !== 'untouchable' && (
            <div>
              <dt>
                <Term id="price">Asking price</Term>
              </dt>
              <dd>{listing.price} picks</dd>
            </div>
          )}
        </dl>
        {c.expiring && c.deal.rookie && <p className="note">Last year of his rookie deal: restricted free agency follows, so his team can match any offer and prices him as a long-term piece. On your roster, he re-signs or extends like anyone else.</p>}
        {c.expiring && !c.deal.rookie && <p className="note">Final year of his deal: cheaper to get, but he can leave next summer unless you extend him (cheaper now) or re-sign him in July.</p>}
      </Fold>

      <Fold id="scout.metrics" className="sec" title="Advanced metrics" summary={metricsSummary(m)}>
        <p className="note model">Model estimates for this timeline, not real statistics.</p>
        <dl className="metrics">
          <Metric label={<Term id="impact">Impact per 100</Term>} value={signed(m.impact.total, 1)} sub={`Off ${signed(m.impact.off, 1)} · Def ${signed(m.impact.def, 1)}`} />
          <Metric label={<Term id="winsadded">Wins added</Term>} value={m.winsAdded.toFixed(1)} sub="Before fit, per 82 games" />
          <Metric label={<Term id="usage">Usage</Term>} value={`${m.usage.toFixed(1)}%`} sub="Possessions he finishes" />
          <Metric label={<Term id="efficiency">Efficiency</Term>} value={`${m.efficiency.toFixed(1)}%`} sub="True-shooting style" />
          <Metric label="Expected games" value={`${m.games}`} sub={`of ${m.length}`} />
          <Metric label={<Term id="injury" at={m.riskGrade}>Injury risk</Term>} value={m.riskGrade} sub={`${pct(m.risk)} chance of a long absence`} />
        </dl>
        <ul className="grades">
          {(Object.entries(c.grades) as [string, number][]).map(([k, v]) => (
            <li key={k}>
              <span className="lbl">{k[0].toUpperCase() + k.slice(1)}</span>
              <Bar value={v} max={10} />
              <span className="num">{v.toFixed(1)}</span>
            </li>
          ))}
        </ul>
      </Fold>

      <Fold id="scout.projection" className="sec" title={<Term id="projection">Projection</Term>} summary={projSummary(c.projection)}>
        <ul className="proj">
          {c.projection.map((y) => (
            <li key={y.idx}>
              <span className="lbl">
                {seasonLabel(y.idx)} <small>age {y.age}</small>
              </span>
              <span className="range" aria-hidden="true">
                <i style={{ left: `${(y.low / maxProj) * 100}%`, width: `${((y.high - y.low) / maxProj) * 100}%` }} />
                <b style={{ left: `${(y.mid / maxProj) * 100}%` }} />
              </span>
              <span className="num">
                {y.mid.toFixed(1)}
                <small>
                  {y.low.toFixed(0)}–{y.high.toFixed(0)}
                </small>
              </span>
            </li>
          ))}
        </ul>
      </Fold>

      <Fold id="scout.fit" className="sec" title={
          <>
            <Term id="fit" value={c.fit.mult}>Fit</Term> beside LeBron{c.onYourTeam ? '' : ' and your co-stars'}
          </>
        }
        summary={`Fit ×${c.fit.mult.toFixed(2)} · +${c.adjusted.toFixed(1)} to the cast`}>
        <ul className="fit">
          {c.fit.parts.map((p) => (
            <li key={p.key}>
              <span className="lbl">{p.label}</span>
              <span className={`num ${p.delta > 0 ? 'up' : p.delta < 0 ? 'down' : ''}`}>{signed(p.delta * 100)}%</span>
              <small>{p.note}</small>
            </li>
          ))}
        </ul>
        <p className="fit-total">
          Value {m.value} × fit {c.fit.mult.toFixed(2)} = <b>+{c.adjusted.toFixed(1)}</b> to the cast
          {!c.onYourTeam && game.costars.length >= MAX_COSTARS ? ' (your roster is full: one co-star would have to go back)' : ''}
        </p>
      </Fold>

      <StickyAction className="actions">
        {c.onYourTeam ? (
          <button className="primary wide" disabled={!win.open} onClick={sell}>
            Shop him to other teams
          </button>
        ) : listing && listing.status !== 'untouchable' ? (
          <button className="primary wide" disabled={!win.open} onClick={() => offer(listing.teamId)}>
            Make an offer
          </button>
        ) : (
          <p className="note">{listing ? 'His team will not discuss him.' : 'Not available.'}</p>
        )}
        {!win.open && <p className="note">{win.reason}</p>}
      </StickyAction>
    </article>
  );
}

export function metricsSummary(m: ScoutingCard['metrics']): string {
  return `Impact ${signed(m.impact.total, 1)} · ${m.winsAdded.toFixed(1)} wins added · risk ${m.riskGrade}`;
}

export function projSummary(p: { idx: number; mid: number }[]): string {
  if (!p.length) return '';
  const a = p[0];
  const b = p[p.length - 1];
  return p.length > 1 ? `${a.mid.toFixed(1)} now → ${b.mid.toFixed(1)} in ${seasonLabel(b.idx)}` : `${a.mid.toFixed(1)} this season`;
}

export function Metric({ label, value, sub }: { label: ReactNode; value: string; sub: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        <small>{sub}</small>
      </dd>
    </div>
  );
}

export function Bar({ value, max, bad }: { value: number; max: number; bad?: boolean }) {
  return (
    <span className={`ibar${bad ? ' bad' : ''}`} aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Offer builder
// ---------------------------------------------------------------------------

function Offer({ game, trade, setTrade, review, back, cancel, talk }: { game: GameState; trade: Trade; setTrade: (t: Trade) => void; review: (t: Trade) => void; back: () => void; cancel: () => void; talk: (next: GameState, message: string) => void }) {
  const ev = evaluate(game, trade);
  const tt = talksWith(game, trade.teamId);
  const receiving = trade.give.length > 0 || trade.assets < 0 || trade.depth < 0;
  const all = useMemo(() => market(game), [game]);
  const mates = all.filter((l) => l.teamId === trade.teamId && l.status !== 'untouchable');
  const acquired = windowStatus(game).acquired;
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const fill = Math.min(1.5, ev.interest) / 1.5;
  // The one-tap fix adds the top of the range they let on (always a yes); talking narrows the range.
  const range = ev.closeRange;
  const addAssets = range?.kind === 'assets' ? range.hi : 0;
  const addDepth = range?.kind === 'depth' ? range.hi : 0;
  const canAdd = !ev.accepted && ev.valid && ((addAssets > 0 && trade.assets + addAssets <= game.assets) || (addDepth > 0 && trade.depth + addDepth <= game.depth));

  return (
    <div className="card offer">
      <BackButton onClick={back} />
      <h3>Offer to {teamLabel(trade.teamId, game.idx)}</h3>
      <fieldset>
        <legend>You get</legend>
        {mates.map((l) => (
          <label key={l.id} className="check">
            <input type="checkbox" checked={trade.get.includes(l.id)} onChange={() => setTrade({ ...trade, get: toggle(trade.get, l.id) })} />
            <span>
              {name(l.id)} <small>+{l.adjusted.toFixed(1)} · asks {l.price}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>You send</legend>
        <label className="slider">
          <span>
            Picks & cap <b className="num">{Math.max(0, trade.assets)}</b>
            <small>of {game.assets}</small>
          </span>
          <input type="range" min={0} max={game.assets} value={Math.max(0, trade.assets)} onChange={(e) => setTrade({ ...trade, assets: Number(e.target.value) })} />
        </label>
        <label className="slider">
          <span>
            Depth <b className="num">{Math.max(0, trade.depth)}</b>
            <small>of {game.depth}</small>
          </span>
          <input type="range" min={0} max={game.depth} value={Math.max(0, trade.depth)} onChange={(e) => setTrade({ ...trade, depth: Number(e.target.value) })} />
        </label>
        {game.costars.map((c) => {
          const frozen = acquired.includes(c.id);
          return (
            <label key={c.id} className="check">
              <input type="checkbox" disabled={frozen} checked={trade.give.includes(c.id)} onChange={() => setTrade({ ...trade, give: toggle(trade.give, c.id) })} />
              <span>
                {name(c.id)} <small>{frozen ? 'arrived this window' : `+${starValue(STAR_BY_ID[c.id], game.idx)} to your cast`}</small>
              </span>
            </label>
          );
        })}
      </fieldset>

      {(trade.takeBack?.length ?? 0) > 0 && (
        <fieldset>
          <legend>Contracts you take back</legend>
          {trade.takeBack!.map((id) => (
            <label key={id} className="check">
              <input type="checkbox" checked onChange={() => setTrade({ ...trade, takeBack: trade.takeBack!.filter((x) => x !== id) })} />
              <span>
                {name(id)} <small>their salary dump: joins your roster and your payroll</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {receiving && (
        <fieldset>
          <legend>They send back</legend>
          <label className="slider">
            <span>
              Picks & cap <b className="num">{Math.max(0, -trade.assets)}</b>
              <small>from them</small>
            </span>
            <input type="range" min={0} max={40} value={Math.max(0, -trade.assets)} onChange={(e) => setTrade({ ...trade, assets: -Number(e.target.value) })} />
          </label>
          <label className="slider">
            <span>
              Depth <b className="num">{Math.max(0, -trade.depth)}</b>
              <small>role players from them</small>
            </span>
            <input type="range" min={0} max={20} value={Math.max(0, -trade.depth)} onChange={(e) => setTrade({ ...trade, depth: -Number(e.target.value) })} />
          </label>
        </fieldset>
      )}

      <TalksMeter game={game} teamId={trade.teamId} />

      <div className="interest">
        <div className="interest-head">
          <span>
            <Term id="interest" value={Math.round(ev.interest * 100)}>Their interest</Term>
          </span>
          <b className={ev.accepted ? 'yes' : 'no'}>{ev.accepted ? 'They would accept' : 'They would say no'}</b>
        </div>
        <span className="imeter" aria-hidden="true">
          <i className={ev.accepted ? 'yes' : ''} style={{ width: `${fill * 100}%` }} />
          <b style={{ left: `${(1 / 1.5) * 100}%` }} />
        </span>
        <p className="note">
          {range && range.lo !== range.hi
            ? `Your package is worth ${ev.offered} to them; they want about ${Math.round(ev.offered + (range.lo - 1) * (range.kind === 'assets' ? ev.perAsset : ev.perDepth))}–${Math.round(ev.offered + range.hi * (range.kind === 'assets' ? ev.perAsset : ev.perDepth))} (talk to them to learn the exact price).`
            : `Your package is worth ${ev.offered} to them; they want ${ev.ask}.`}
        </p>
        <ul className="reasons">
          {ev.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        {!ev.accepted && ev.close && <p className="close">{ev.close}</p>}
        {ev.problems.map((p) => (
          <p key={p} className="problem">
            {p}
          </p>
        ))}
      </div>

      {tt.counter && (
        <CounterPanel
          game={game}
          counter={tt.counter}
          accept={() => review(offerTrade(tt.counter!))}
          modify={() => setTrade(offerTrade(tt.counter!))}
          walk={() => talk(walkAway(game, trade.teamId), `You walked away from ${teamLabel(trade.teamId, game.idx)}'s counter.`)}
        />
      )}

      {/* One primary sticks above the tab bar: the one-tap fix while they would say no, else the review. */}
      <StickyAction className="actions">
        {canAdd ? (
          <button className="primary wide" onClick={() => setTrade(addAssets ? { ...trade, assets: trade.assets + addAssets } : { ...trade, depth: trade.depth + addDepth })}>
            {addAssets ? `Add ${picksAndCap(addAssets)}` : `Add ${addDepth} depth`}
            <small>{range && range.lo !== range.hi ? 'The top of their range: sure to be enough. Talking to them finds the real price.' : 'Enough for a yes; then review the deal.'}</small>
          </button>
        ) : (
          <ReviewButton ev={ev} onClick={() => review(trade)} />
        )}
      </StickyAction>
      <div className="actions">
        {canAdd && <ReviewButton ev={ev} onClick={() => review(trade)} />}
        {ev.valid && !ev.accepted && (
          <button
            className="primary alt wide"
            disabled={tt.rounds >= MAX_ROUNDS}
            onClick={() => {
              const r = proposeTrade(game, trade);
              talk(r.state, r.message);
            }}
          >
            Send it anyway
            <small>
              {tt.rounds >= MAX_ROUNDS
                ? `They have heard ${MAX_ROUNDS} proposals this window and are done countering`
                : ev.interest >= 0.75
                  ? 'Close enough for a counter-offer; their talks meter drops a little'
                  : 'A lowball: expect a no, and their talks meter drops a lot'}
            </small>
          </button>
        )}
        <button className="link" onClick={cancel}>
          Back to the market
        </button>
      </div>
    </div>
  );
}

function ReviewButton({ ev, onClick }: { ev: ReturnType<typeof evaluate>; onClick: () => void }) {
  return (
    <button className="primary wide" disabled={!ev.valid || !ev.accepted} onClick={onClick}>
      Review the deal
      {(!ev.valid || !ev.accepted) && <small>{!ev.valid ? ev.problems[0] : 'They would say no as it stands'}</small>}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Selling a co-star
// ---------------------------------------------------------------------------

function Sell({ game, id, pick, review }: { game: GameState; id: string; pick: (id: string) => void; review: (t: Trade) => void }) {
  const offers = useMemo(() => (id ? saleOffers(game, id) : []), [game, id]);
  const win = windowStatus(game);
  const frozen = win.acquired.includes(id);
  return (
    <div className="card">
      <h3>Shop a co-star</h3>
      <div className="seg small" role="tablist">
        {game.costars.map((c) => (
          <button key={c.id} className={c.id === id ? 'on' : ''} onClick={() => pick(c.id)}>
            {name(c.id)}
          </button>
        ))}
      </div>
      {frozen ? (
        <p className="note">He arrived in this window and cannot be traded again until the next one.</p>
      ) : offers.length === 0 ? (
        <p className="note">Nobody is bidding right now.</p>
      ) : (
        <ul className="offers">
          {offers.map((o) => {
            const t = o.trade;
            const back = [...t.get.map((x) => `${name(x)} (+${starValue(STAR_BY_ID[x], game.idx)})`), t.assets < 0 ? `${picksAndCap(-t.assets)}` : '', t.depth < 0 ? `${-t.depth} depth` : ''].filter(Boolean).join(' and ');
            return (
              <li key={t.teamId}>
                <span className="who">
                  <b>{teamLabel(t.teamId, game.idx)}</b>
                  <small>{MODE_LABEL[o.mode]}</small>
                  <small>{o.pitch}</small>
                </span>
                <span className="get">
                  <span>You get {back || 'cap space'}</span>
                  <button className="small" disabled={!win.open} onClick={() => review(t)}>
                    Review
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="note">Teams pay less than full value for a player they have to fit into their own plans; a co-star you sell joins their roster and plays against you.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Before and after
// ---------------------------------------------------------------------------

function Confirm({ game, trade, back, confirm }: { game: GameState; trade: Trade; back: () => void; confirm: () => void }) {
  const p = useMemo(() => previewTrade(game, trade, 300), [game, trade]);
  const ev = evaluate(game, trade);
  const { before: b, after: a, reaction: r } = p;
  const ids = [...new Set([...b.roster.costars, ...a.roster.costars])];
  const capped = [b.season.wins82, a.season.wins82, ...b.outlook.map((y) => y.wins82), ...a.outlook.map((y) => y.wins82)].some((w) => w >= WINS_CAP);
  const row = (label: ReactNode, x: string, y: string, better?: boolean | null) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{x}</td>
      <td className={better === true ? 'ahead' : better === false ? 'behind' : ''}>{y}</td>
    </tr>
  );
  return (
    <div className="card confirm">
      <BackButton onClick={back} />
      <h3>
        <Term id="beforeafter">Before and after</Term>
      </h3>
      <p className="note">{describeTrade(game, trade)}</p>
      <p className="note model">Model estimates for this timeline, not real statistics.</p>
      <table className="ba">
        <thead>
          <tr>
            <th />
            <th scope="col">Now</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {row(<Term id="cast" value={b.cast}>Supporting cast</Term>, `${b.cast}`, `${a.cast}`, a.cast === b.cast ? null : a.cast > b.cast)}
          {row(<Term id="projected">Projected wins</Term>, winsLabel(b.season.wins, b.season.wins82), winsLabel(a.season.wins, a.season.wins82), a.season.wins === b.season.wins ? null : a.season.wins > b.season.wins)}
          {row(<Term id="odds">Playoff odds</Term>, pct(b.season.playoffOdds), pct(a.season.playoffOdds), sign(a.season.playoffOdds - b.season.playoffOdds))}
          {row('Title odds', pct(b.season.titleOdds), pct(a.season.titleOdds), sign(a.season.titleOdds - b.season.titleOdds))}
          {row(<Term id="assets" value={game.assets}>Picks & cap</Term>, `${game.assets}`, `${Math.max(0, Math.min(100, game.assets - trade.assets))}`)}
          {row('Depth', `${game.depth}`, `${a.roster.depth}`)}
        </tbody>
      </table>
      <h4>
        <Term id="fit">Fit</Term>
      </h4>
      <table className="ba">
        <tbody>
          {ids.map((id) => row(name(id), b.fits[id] !== undefined ? `×${b.fits[id].toFixed(2)}` : '—', a.fits[id] !== undefined ? `×${a.fits[id].toFixed(2)}` : '—'))}
        </tbody>
      </table>
      <h4>
        <Term id="projection">Three-year outlook</Term>
      </h4>
      <table className="ba">
        <thead>
          <tr>
            <th />
            <th scope="col">Now</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {b.outlook.map((y, i) => {
            const z = a.outlook[i];
            return row(seasonLabel(y.idx), `${y.cast} cast · ${winsLabel(Math.round(y.wins82), y.wins82)} W`, `${z.cast} cast · ${winsLabel(Math.round(z.wins82), z.wins82)} W`, z.cast === y.cast ? null : z.cast > y.cast);
          })}
        </tbody>
      </table>
      {capped && <p className="note">“+” marks a projection at the model’s ceiling of {WINS_CAP} wins (82-game scale): the team could be better still, so read the cast and title odds for the difference.</p>}
      <h4>Reactions</h4>
      <div className="reacts">
        <div>
          <p>
            <b>LeBron</b> <span className={r.trust > 0 ? 'up' : r.trust < 0 ? 'down' : ''}>{signed(r.trust)} trust</span>
          </p>
          <ul>{r.trustWhy.length ? r.trustWhy.map((x) => <li key={x}>{x}</li>) : <li>He has no strong feelings about it.</li>}</ul>
        </div>
        <div>
          <p>
            <b>The owner</b> <span className={r.patience > 0 ? 'up' : r.patience < 0 ? 'down' : ''}>{signed(r.patience)} patience</span>
          </p>
          <ul>{r.patienceWhy.length ? r.patienceWhy.map((x) => <li key={x}>{x}</li>) : <li>The payroll barely moves.</li>}</ul>
        </div>
      </div>
      {r.budget && r.budget.budget > 0 && (
        <p className={`budget-line${r.budget.patience < 0 ? ' over' : ''}`}>
          <b>
            <Term id="budget">The mandate's budget:</Term>
          </b> payroll {r.budget.before} → {r.budget.after} units against a ceiling of {r.budget.budget}. {r.budget.line ?? 'Within the budget: no cost.'}
        </p>
      )}
      <StickyAction className="actions">
        <button className="primary wide" disabled={!ev.valid || !ev.accepted} onClick={confirm}>
          Confirm the trade
          {(!ev.valid || !ev.accepted) && <small>{!ev.valid ? ev.problems[0] : 'They would no longer say yes'}</small>}
        </button>
      </StickyAction>
    </div>
  );
}

/** Expected wins are clamped at 70 (82-game scale), like the season simulator's own wins. */
const WINS_CAP = 70;
const winsLabel = (wins: number, wins82: number) => (wins82 >= WINS_CAP ? `${wins}+` : `${wins}`);

const sign = (d: number) => (Math.abs(d) < 0.005 ? null : d > 0);

function describeTrade(game: GameState, t: Trade): string {
  const out = [...t.give.map(name), t.assets > 0 ? `${picksAndCap(t.assets)}` : '', t.depth > 0 ? `${t.depth} depth` : ''].filter(Boolean);
  const inn = [...t.get.map(name), t.assets < 0 ? `${picksAndCap(-t.assets)}` : '', t.depth < 0 ? `${-t.depth} depth` : '', ...(t.takeBack ?? []).map((id) => `${name(id)}'s contract`)].filter(Boolean);
  return `You send ${out.join(', ') || 'nothing'} to ${teamLabel(t.teamId, game.idx)} and get ${inn.join(', ') || 'cap space'}.`;
}

// ---------------------------------------------------------------------------
// Glossary
// ---------------------------------------------------------------------------

function HowToRead() {
  return (
    <Fold id="glossary" openWide={false} className="card howto" title="How to read this">
      <p className="note">Every number here is the game's own model for this timeline, not a real statistic.</p>
      <dl>
        <dt>Value</dt>
        <dd>What a player adds to the supporting cast this season. Stars rise into their prime, hold it, then fade.</dd>
        <dt>Fit</dt>
        <dd>A multiplier (0.80 to 1.15) on his value beside LeBron and your other co-stars: shooting helps, two ball-dominant creators overlap, a roster with no rim protection values a big more.</dd>
        <dt>Impact per 100</dt>
        <dd>Points per 100 possessions his team gains with him on the floor, split into offence and defence.</dd>
        <dt>Wins added</dt>
        <dd>Extra wins over a full season compared with a replacement player, before fit.</dd>
        <dt>Usage</dt>
        <dd>Share of possessions he ends with a shot, free throws or a turnover.</dd>
        <dt>Efficiency</dt>
        <dd>Points per shot, on a true-shooting scale: 55% is good, 60% is elite.</dd>
        <dt>Expected games / injury risk</dt>
        <dd>Games he should play once the chance of a long absence is priced in. Risk grows with low durability and age; A is safest, F riskiest.</dd>
        <dt>Projection</dt>
        <dd>Expected value for this season and the next three; the bar is the likely range, which widens with age and injury risk.</dd>
        <dt>Status</dt>
        <dd>Untouchable: not for sale. Listening: available at a fair price. On the block: his team wants to move him and asks less.</dd>
        <dt>Price and interest</dt>
        <dd>Price is what his team asks in picks & cap. Interest compares what your package is worth to them with what they want: 100% or more is a yes, and adding to an offer never turns a yes into a no.</dd>
        <dt>Contracts</dt>
        <dd>Deals run 2 to 5 years. In a player's final year he is cheaper to get, but he can leave next summer: extend him early, or re-sign him in July at a higher price if you have the picks & cap.</dd>
        <dt>Limits</dt>
        <dd>Two completed deals per window (summer, deadline), at most three co-stars, and a player you trade for cannot be traded again in the same window.</dd>
        <dt>Counter-offers</dt>
        <dd>
          Before you talk, a team only lets on roughly what a deal takes ("about 3–7 more"): the range always holds the real price, and the one-tap button adds its top, which is sure to be enough. Send an offer they would refuse and, if it is worth at least 75% of their ask, they counter with an exact price at or below that top, or with the shape they want: a young co-star (rebuilding teams), role players (contenders), taking back an overpaid contract (teams in the middle), else picks. Each round of talks, and a warm talks meter, narrows the range; a cold team keeps it wide. A counter is always a yes if you accept it unchanged in that round. Accept it, load it into the builder to change it, or walk away.
        </dd>
        <dt>Talks meter</dt>
        <dd>
          Their patience with you this window, from 100: −25 for each counter, −40 for a lowball (under 75% of their ask), −15 for walking away from a counter. At {20} or below, after two lowballs or after two walk-outs they go <b>cold</b>: everything costs 15% more with them until the window closes. Three proposals per team per window.
        </dd>
        <dt>Rival bids</dt>
        <dd>A player on the block has another bidder. The card shows that bid as a range, which narrows the more you talk to his team. If you open talks for him and do not close in the summer, he may be gone by the deadline, at the risk shown (decided from the save, not at random on the day).</dd>
        <dt>Offers on your desk</dt>
        <dd>Up to three teams a window bring you proposals built from what they need and what you have spare. They are priced so they would say yes by their own model (never a free lunch, now and then a low opening bid). Review, counter or decline; the usual limits apply.</dd>
        <dt>The mandate's budget</dt>
        <dd>A deal that takes payroll past the owner's budget for the season costs patience at once (shown in the before/after). The Owner screen in the front office has the terms.</dd>
      </dl>
          <p className="note">
        <button type="button" className="link" onClick={() => openGlossary()}>
          Full glossary: every term in this game
        </button>
      </p>
</Fold>
  );
}

// ---------------------------------------------------------------------------
// Negotiation: the talks meter, counters, offers on your desk and the log
// ---------------------------------------------------------------------------

function TalksMeter({ game, teamId }: { game: GameState; teamId: string }) {
  const tt = talksWith(game, teamId);
  return (
    <div className="talks">
      <div className="interest-head">
        <span>
          <Term id="talks">Talks</Term> with {teamLabel(teamId, game.idx)}
        </span>
        <b className={tt.cold ? 'no' : ''}>{tt.cold ? 'Cold' : `${tt.mood} of 100`}</b>
      </div>
      <span className="imeter talkbar" aria-hidden="true">
        <i className={tt.cold ? '' : tt.mood > 50 ? 'yes' : 'mid'} style={{ width: `${tt.mood}%` }} />
      </span>
      <small className="note">
        Proposal {tt.rounds} of {MAX_ROUNDS} this window
        {tt.lowballs ? ` · ${tt.lowballs} ${tt.lowballs === 1 ? 'lowball' : 'lowballs'}` : ''}
        {tt.walks ? ` · walked away ${tt.walks === 1 ? 'once' : 'twice'}` : ''}
        {tt.cold ? ': they went cold, so their asks are 15% higher until the window closes.' : '.'}
      </small>
    </div>
  );
}

function CounterPanel({ game, counter, accept, modify, walk }: { game: GameState; counter: TradeOffer; accept: () => void; modify: () => void; walk: () => void }) {
  const t = offerTrade(counter);
  const ev = evaluate(game, t);
  const live = ev.valid && ev.accepted;
  return (
    <div className="counter">
      <p className="kicker">Their counter</p>
      <p>{counter.pitch}</p>
      <p className="note">{describeTrade(game, t)}</p>
      {!live && <p className="problem">{ev.problems[0] ?? 'Things have changed: this counter no longer stands.'}</p>}
      <div className="counter-actions">
        <button className="small" disabled={!live} onClick={accept}>
          Accept (review)
        </button>
        <button className="small" onClick={modify}>
          Modify
        </button>
        <button className="small" onClick={walk}>
          Walk away
        </button>
      </div>
    </div>
  );
}

const OFFER_STATE: Record<string, string> = { open: 'Open', waiting: 'Waiting', withdrawn: 'Withdrawn', accepted: 'Accepted', declined: 'Declined' };

function DeskOffers({ game, push, onChange }: { game: GameState; push: Push; onChange: (s: GameState, message: string) => void }) {
  const offers = deskOffers(game);
  if (!offers.length) return null;
  return (
    <div className="card">
      <h3>
        Offers on your desk <span className="count">{offers.length}</span>
      </h3>
      <p className="note">Other teams' proposals this window, built from what they need and what you have spare. Each is priced so they would say yes by their own model. Model estimates, not real statistics.</p>
      <ul className="offers">
        {offers.map((o) => {
          const st = offerState(game, o);
          const t = offerTrade(o);
          return (
            <li key={o.id}>
              <span className="who">
                <b>{teamLabel(o.teamId, game.idx)}</b>
                <small>{o.pitch}</small>
                <small>{describeTrade(game, t)}</small>
              </span>
              {st.state === 'open' ? (
                <span className="get">
                  <button className="small" data-nav={`o:${o.id}`} onClick={() => push({ kind: 'confirm', trade: t }, `o:${o.id}`)}>
                    Review
                  </button>
                  <button className="small" onClick={() => push({ kind: 'offer', trade: t }, `o:${o.id}`)}>
                    Counter
                  </button>
                  <button className="small" onClick={() => onChange(declineOffer(game, o.id), `You declined ${teamLabel(o.teamId, game.idx)}'s offer.`)}>
                    Decline
                  </button>
                </span>
              ) : (
                <span className="get">
                  <em className={`chip ${st.state === 'accepted' ? 'ok' : 'off'}`}>{OFFER_STATE[st.state]}</em>
                  {st.reason && <small>{st.reason}</small>}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TalksLog({ game }: { game: GameState }) {
  const tk = currentTalks(game);
  if (!tk || (!tk.log.length && !Object.keys(tk.teams).length)) return null;
  const cold = Object.entries(tk.teams).filter(([, t]) => t.cold).map(([id]) => teamLabel(id, game.idx));
  return (
    <Fold id="desk.log" className="card" level={3} title="Negotiation log" summary={`${tk.log.length} ${tk.log.length === 1 ? 'entry' : 'entries'}${cold.length ? ` · cold: ${cold.join(', ')}` : ''}`}>
      {cold.length > 0 && <p className="note">Cold for the rest of the window: {cold.join(', ')}.</p>}
      <ol className="talklog">
        {tk.log.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ol>
      <p className="note">The window's talks go into the season's moves when it closes. Last counter: {Object.values(tk.teams).some((t) => t.counter) ? Object.entries(tk.teams).filter(([, t]) => t.counter).map(([id, t]) => `${teamLabel(id, game.idx)} (${tradeLine(game, offerTrade(t.counter!))})`).join('; ') : 'none standing'}.</p>
    </Fold>
  );
}
