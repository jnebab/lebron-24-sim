import { useMemo, useState } from 'react';
import { depthPhrase } from './Bench';
import { WINS_PER_POINT } from '../game/bench';
import { chipCount } from '../game/prices';
import { FIRST_YEAR, SEASONS, seasonLabel, teamLabel } from '../game/data';
import {
  FREE_REPORTS,
  MAX_PICK_MOVES,
  MAX_REPORTS,
  REPORT_COST,
  availableAt,
  board,
  canTradeFuture,
  draftOrder,
  draftPlayer,
  draftReaction,
  draftStatus,
  entryById,
  pickSales,
  pickValue,
  projectedSlots,
  prospectNow,
  prospectView,
  reportCost,
  scout,
  sellPick,
  tradeDown,
  tradeDownOffers,
  tradeUp,
  tradeUpEval,
  type BoardEntry,
  type DraftReaction,
  type ProspectView,
} from '../game/draft';
import { MAX_COSTARS, YOUTH_SHARE, prospectValue } from '../game/league';
import { STAR_BY_ID } from '../game/stars';
import type { GameState } from '../game/types';
import { FitBlock, MetricsBlock, ProjectionBars, pct, signed } from './ScoutBody';
import { BackButton, ExitLink, Flash, Fold, StickyAction, type Exit } from './kit';
import { useNavView } from './nav';
import { metricsSummary } from './TradeDesk';
import { Hint } from './Hint';
import { Term, openGlossary } from './Term';

type View = { kind: 'home' } | { kind: 'card'; id: string } | { kind: 'up' };
const HOME: View = { kind: 'home' };
const viewKey = (v: View) => (v.kind === 'card' ? `card:${v.id}` : v.kind);

interface Props {
  game: GameState;
  onChange: (next: GameState) => void;
  exit?: Exit;
}

const ordinal = (n: number) => `No. ${n}`;

export function DraftRoom({ game, onChange, exit }: Props) {
  const nav = useNavView<View>('draft', HOME, viewKey, undefined, exit?.leave);
  const view = nav.view;
  const [flash, setFlash] = useState<string | null>(null);
  const apply = (r: { state: GameState; ok: boolean; message: string }, home = false) => {
    if (r.ok) onChange(r.state);
    setFlash(r.message);
    if (home && r.ok) nav.reset(HOME, true);
  };
  const st = draftStatus(game);
  const room = st.room;
  const year = FIRST_YEAR + game.idx;

  return (
    <section className="desk">
      <div className="card desk-head">
        {view.kind === 'home' && <ExitLink exit={exit} />}
        <div className="desk-title">
          <h2>Draft room</h2>
          <span className={`chip ${st.open ? 'ok' : 'off'}`}>{room?.slot && !room.done ? `Your pick: ${ordinal(room.slot)}` : room?.done ? 'Draft held' : room ? 'No pick' : 'Closed'}</span>
        </div>
        <Hint id="draft">Your first-round pick. Open a prospect to see the scouts' read, then draft him, trade up or down, or let the scouting director choose.</Hint>
        {room ? (
          <p className="note">
            The {year} draft. {room.lottery}
            {game.idx === SEASONS - 1 ? ' This is his last season: anyone you draft gets one year beside him.' : ''}
          </p>
        ) : null}
        {!st.open && <p className="note">{st.reason}</p>}
        {st.open && room && (
          <p className="note">
            <Term id="report">Scouting</Term>: {Math.max(0, FREE_REPORTS - room.reports)} of {FREE_REPORTS} free reports left this summer
            {room.reports >= FREE_REPORTS ? `; more cost ${chipCount(REPORT_COST)} each` : `, then ${chipCount(REPORT_COST)} each`}. Pick trades: {MAX_PICK_MOVES - room.moves} of {MAX_PICK_MOVES} left.
          </p>
        )}
        <Flash msg={flash} />
      </div>

      {view.kind === 'home' && room && <Home game={game} open={(id) => nav.push({ kind: 'card', id }, `p:${id}`)} up={() => nav.push({ kind: 'up' }, 'up')} apply={apply} />}
      {view.kind === 'card' && <ProspectCard game={game} id={view.id} back={nav.back} apply={apply} />}
      {view.kind === 'up' && <TradeUp game={game} back={nav.back} apply={(r) => apply(r, true)} />}
      {view.kind === 'home' && <Prospects game={game} />}
      <HowToRead />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Home: the board and the decisions
// ---------------------------------------------------------------------------

type Sort = 'rank' | 'likely' | 'ceiling' | 'ready' | 'fit';

function Home({ game, open, up, apply }: { game: GameState; open: (id: string) => void; up: () => void; apply: (r: { state: GameState; ok: boolean; message: string }) => void }) {
  const st = draftStatus(game);
  const room = st.room!;
  const proj = useMemo(() => projectedSlots(game), [game]);
  const all = useMemo(() => board(game).map((e) => prospectView(game, e, undefined, proj[e.id])), [game, proj]);
  const avail = useMemo(() => new Set(room.slot ? availableAt(game, room.slot).map((e) => e.id) : []), [game, room.slot]);
  const [show, setShow] = useState<'available' | 'all'>(room.slot && !room.done ? 'available' : 'all');
  const [sort, setSort] = useState<Sort>('rank');
  const [all12, setAll] = useState(false);
  const list = all
    .filter((v) => show === 'all' || avail.has(v.entry.id))
    .sort((a, b) =>
      sort === 'rank' ? a.entry.rank - b.entry.rank : sort === 'likely' ? b.peak.likely - a.peak.likely : sort === 'ceiling' ? b.peak.ceiling - a.peak.ceiling : sort === 'ready' ? b.years[0].likely - a.years[0].likely : b.fit.mult - a.fit.mult,
    );
  const order = room.done ? draftOrder(game) : [];

  return (
    <>
      {room.done ? (
        <Fold id="draft.order" className="card" level={3} open title="How the first round went" summary={`${order.length} picks`}>
          <p className="note">Real stars went where history sent them unless you took them; the rest of the class is the game's own.</p>
          <ol className="draft-order">
            {order.map((p) => {
              const e = entryById(game, p.id)!;
              return (
                <li key={p.slot} className={p.you ? 'you' : ''}>
                  <span className="num">{p.slot}</span>
                  <span>
                    <b>{p.you ? 'You' : teamLabel(p.teamId, game.idx)}</b> <small>{e.star ? e.title : `${e.desc.profile.archetype} · ${e.short}`}</small>
                  </span>
                </li>
              );
            })}
          </ol>
        </Fold>
      ) : (
        <Decisions game={game} up={up} apply={apply} />
      )}

      <div className="card">
        <h3>The board</h3>
        <div className="filters two">
          <label>
            <span>Show</span>
            <select value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
              {room.slot && !room.done && <option value="available">Available at {ordinal(room.slot)}</option>}
              <option value="all">Whole class</option>
            </select>
          </label>
          <label>
            <span>Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="rank">Consensus</option>
              <option value="likely">Likely peak</option>
              <option value="ceiling">Ceiling</option>
              <option value="ready">Ready now</option>
              <option value="fit">Fit</option>
            </select>
          </label>
        </div>
        <p className="note">
          {list.length} {list.length === 1 ? 'prospect' : 'prospects'}. Dots are scouting reports. Model estimates, not real statistics.
        </p>
        <p className="colhead">
          <span>Prospect</span>
          <span>Likely peak · range</span>
        </p>
        <ul className="mlist">
          {(all12 ? list : list.slice(0, BOARD_PREVIEW)).map((v) => (
            <li key={v.entry.id}>
              <BoardRow v={v} game={game} available={avail.has(v.entry.id)} onClick={() => open(v.entry.id)} />
            </li>
          ))}
        </ul>
        {list.length > BOARD_PREVIEW && (
          <button className="primary alt wide" onClick={() => setAll(!all12)}>
            {all12 ? `Show the first ${BOARD_PREVIEW}` : `Show all ${list.length}`}
          </button>
        )}
      </div>
    </>
  );
}

/** Rows shown before "Show all". */
const BOARD_PREVIEW = 12;

function BoardRow({ v, game, available, onClick }: { v: ProspectView; game: GameState; available: boolean; onClick: () => void }) {
  const e = v.entry;
  const room = draftStatus(game).room;
  const gone = room?.slot && !room.done && !available;
  return (
    <button className="row" data-nav={`p:${e.id}`} onClick={onClick}>
      <span className="who">
        <b>{e.star ? e.title : e.desc.profile.archetype}</b>
        <small>
          {e.star ? `${e.desc.pos} · ${e.age} · ${e.desc.profile.archetype}` : e.short}
        </small>
        <small>
          Proj. {ordinal(v.projected)} · {v.readiness.label.split(':')[0]}
          {gone ? ' · gone before your pick' : ''}
        </small>
      </span>
      <span className="val">
        <b>{v.peak.likely.toFixed(0)}</b>
        <small>
          {v.peak.floor.toFixed(0)}–{v.peak.ceiling.toFixed(0)}
        </small>
        <small className="dots" aria-label={`${v.level} of ${MAX_REPORTS} reports`}>
          {Array.from({ length: MAX_REPORTS }, (_, k) => (k < v.level ? '●' : '○')).join('')}
        </small>
      </span>
    </button>
  );
}

function ReactionLine({ r }: { r: DraftReaction }) {
  if (!r.trust && !r.patience) return null;
  return (
    <small>
      {r.trust ? `LeBron ${signed(r.trust)}: ${r.trustWhy.join(' ')} ` : ''}
      {r.patience ? `Owner ${signed(r.patience)}: ${r.patienceWhy.join(' ')}` : ''}
    </small>
  );
}

function Decisions({ game, up, apply }: { game: GameState; up: () => void; apply: (r: { state: GameState; ok: boolean; message: string }) => void }) {
  const st = draftStatus(game);
  const room = st.room!;
  if (!room.slot) return null;
  const downs = tradeDownOffers(game);
  const sales = pickSales(game);
  const movesLeft = room.moves < MAX_PICK_MOVES;
  return (
    <div className="card">
      <h3>
        <Term id="pick">Your pick</Term>: {ordinal(room.slot)}
      </h3>
      <p className="note">
        On the trade market the <Term id="pickvalue">pick is worth</Term> about <b>{pickValue(room.slot)}</b> chips. Draft from the board below, or move it.
      </p>
      <ul className="offers">
        <li>
          <span className="who">
            <b>Trade up</b>
            <small>Pay chips, or next year's first, to pick earlier. The team ahead says yes or no, and what it would take.</small>
          </span>
          <span className="get">
            <span />
            <button className="small" data-nav="up" disabled={!st.open || !movesLeft || room.slot <= 1} onClick={up}>
              Build an offer
            </button>
          </span>
        </li>
        {downs.map((o) => (
          <li key={o.to}>
            <span className="who">
              <b>
                Trade down to {ordinal(o.to)}
              </b>
              <small>{teamLabel(o.teamId, game.idx)} move up into your slot and pay the difference.</small>
            </span>
            <span className="get">
              <span>+{chipCount(o.assets)}</span>
              <button className="small" disabled={!st.open || !movesLeft} onClick={() => apply(tradeDown(game, o.to))}>
                Trade down
              </button>
            </span>
          </li>
        ))}
        {sales.map((x) => (
          <li key={x.kind}>
            <span className="who">
              <b>{x.kind === 'assets' ? 'Sell the pick' : 'Trade the pick for veterans'}</b>
              {x.kind === 'depth' && <small>Rotation veterans who join your bench: {depthPhrase(game.depth, game.cast)} now.</small>}
              <small>{x.pitch}</small>
              <ReactionLine r={draftReaction(game, x.kind === 'assets' ? 'sell' : 'depth')} />
            </span>
            <span className="get">
              <span>
                {x.kind === 'assets' ? `+${chipCount(x.amount)}` : `+${x.amount} depth now (≈${(x.amount * WINS_PER_POINT).toFixed(1)} wins)`}
              </span>
              <button className="small" disabled={!st.open || !movesLeft} onClick={() => apply(sellPick(game, x.kind))}>
                {x.kind === 'assets' ? 'Sell' : 'Trade'}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {!movesLeft && <p className="note">You have made {MAX_PICK_MOVES} pick trades this summer: draft with the pick you hold.</p>}
      <p className="note">Nothing here is required: if you start the season without picking, the scouting director takes the best player left.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The prospect card
// ---------------------------------------------------------------------------

function ProspectCard({ game, id, back, apply }: { game: GameState; id: string; back: () => void; apply: (r: { state: GameState; ok: boolean; message: string }) => void }) {
  const e = entryById(game, id) as BoardEntry;
  const v = useMemo(() => prospectView(game, e), [game, e]);
  const st = draftStatus(game);
  const room = st.room;
  const available = !!room?.slot && availableAt(game, room.slot).some((x) => x.id === id);
  const cost = reportCost(game);
  const r = draftReaction(game, e);
  const mySlot = room?.slot ?? null;
  const toReach = mySlot && v.projected < mySlot ? Math.round((pickValue(v.projected) - pickValue(mySlot)) * 1.2 + 1) : 0;
  const isStar = !!e.star;
  const costarNow = isStar && game.costars.length < MAX_COSTARS && v.years[0].likely >= 6;

  return (
    <article className="card scard">
      <BackButton onClick={back}>Back to the board</BackButton>
      <header>
        <p className="kicker">{e.desc.profile.archetype}</p>
        <h3>{isStar ? e.title : e.title}</h3>
        <p className="note">
          {e.desc.pos} · age {e.age}
          {e.school ? ` · ${e.school.replace(/^the /, '')}` : ''} · consensus {ordinal(e.rank)} · projected {ordinal(v.projected)}
        </p>
        <p className="status-line">
          <em className={`chip ${v.level ? 'ok' : 'off'}`}>
            {v.level}/{MAX_REPORTS} reports
          </em>
          <span>{v.level === 0 ? 'Consensus and a first look: wide ranges.' : v.level === 1 ? 'One report: medical reviewed, ranges narrower.' : 'Two reports: as sure as the scouts get.'}</span>
        </p>
      </header>

      <Fold id="prospect.value" className="sec" open title="Value projection" summary={`Peak ${v.peak.likely.toFixed(1)} · ${v.peak.floor.toFixed(0)}–${v.peak.ceiling.toFixed(0)} · bust ${pct(v.bust)}`}>
        <p className="note model">What he adds to the cast, floor to ceiling. Model estimates, not real statistics.</p>
        <dl className="facts">
          <div>
            <dt>
              <Term id="range">Peak (likely)</Term>
            </dt>
            <dd>
              {v.peak.likely.toFixed(1)} <small className="sub">{v.peak.floor.toFixed(0)}–{v.peak.ceiling.toFixed(0)}</small>
            </dd>
          </div>
          <div>
            <dt>
              <Term id="bust">Bust risk</Term>
            </dt>
            <dd>{pct(v.bust)}</dd>
          </div>
          <div>
            <dt>
              <Term id="steal">Steal chance</Term>
            </dt>
            <dd>{pct(v.steal)}</dd>
          </div>
          <div>
            <dt>
              <Term id="readiness" at={v.readiness.share >= 0.7 ? 'now' : v.readiness.share >= 0.35 ? 'year' : 'project'}>Readiness</Term>
            </dt>
            <dd>{v.readiness.label}</dd>
          </div>
        </dl>
        <ProjectionBars rows={v.years.map((y) => ({ idx: y.idx, age: y.age, low: y.floor, mid: y.likely, high: y.ceiling }))} />
        <p className="note">
          {v.ceilingBand ? <b>{v.ceilingBand}. </b> : 'A second report reveals his true ceiling band. '}
          {v.medical ?? 'Medical file not yet reviewed: a first report covers it.'}
        </p>
      </Fold>

      <Fold id="prospect.skills" className="sec" title={<Term id="range">Skills (scouting ranges)</Term>} summary={skillsSummary(v.grades)}>
        <ul className="grades">
          {v.grades.map((g) => (
            <li key={g.key}>
              <span className="lbl">{g.key[0].toUpperCase() + g.key.slice(1)}</span>
              <span className="range" aria-hidden="true">
                <i style={{ left: `${((g.lo - 1) / 9) * 100}%`, width: `${((g.hi - g.lo) / 9) * 100}%` }} />
                <b style={{ left: `${((g.mid - 1) / 9) * 100}%` }} />
              </span>
              <span className="num">
                {g.lo}–{g.hi}
              </span>
            </li>
          ))}
        </ul>
      </Fold>

      <Fold id="scout.metrics" className="sec" title={`Metrics at his likely peak (${seasonLabel(Math.max(game.idx, e.desc.from))})`} summary={metricsSummary(v.metrics)}>
        <MetricsBlock m={v.metrics} games={v.level > 0} />
      </Fold>

      <Fold id="scout.fit" className="sec" title="Fit beside LeBron at his peak" summary={`Fit ×${v.fit.mult.toFixed(2)} · +${(v.peak.likely * v.fit.mult).toFixed(1)} to the cast`}>
        <FitBlock fit={v.fit} value={v.peak.likely} />
        {isStar && <p className="note">{costarNow ? 'Value enough to join as a co-star from day one, and a co-star slot is free.' : game.costars.length >= MAX_COSTARS ? 'All three co-star slots are taken: he would develop on the bench and add to the cast as a prospect until one opens.' : 'He would develop as a prospect and join the co-stars once his value is high enough.'}</p>}
      </Fold>

      <Fold id="scout.contract" className="sec" title="Contract and the market" summary={`Rookie deal through ${seasonLabel(v.rookie.through)} · goes at ${ordinal(v.projected)}`}>
        <dl className="facts">
          <div>
            <dt>
              <Term id="rookie">Rookie deal</Term>
            </dt>
            <dd>4 years, through {seasonLabel(v.rookie.through)}</dd>
          </div>
          <div>
            <dt>Value over the deal</dt>
            <dd>{v.rookie.value4.toFixed(1)}</dd>
          </div>
          <div>
            <dt>
              <Term id="consensus">Pick he goes at</Term>
            </dt>
            <dd>
              {ordinal(v.projected)} <small className="sub">worth {pickValue(v.projected)}</small>
            </dd>
          </div>
          <div>
            <dt>Your pick</dt>
            <dd>{mySlot ? `${ordinal(mySlot)} · ${pickValue(mySlot)}` : 'None'}</dd>
          </div>
        </dl>
        <p className="note">
          Rookie scale: four cheap years (half a payroll unit), then restricted free agency, where you can match any offer.{' '}
          {mySlot && v.projected < mySlot ? `He is projected to go before you: moving up to ${ordinal(v.projected)} would take about ${chipCount(toReach)}.` : mySlot && available ? 'He should be there at your pick.' : ''}
        </p>
      </Fold>

      <div className="actions">
        <button className="primary alt wide" disabled={!st.open || v.level >= MAX_REPORTS || cost > game.assets} onClick={() => apply(scout(game, id))}>
          {v.level >= MAX_REPORTS ? 'Fully scouted' : `Commission a ${v.level ? 'second ' : ''}report`}
          <small>{v.level >= MAX_REPORTS ? 'Nothing more to learn before the draft' : cost ? chipCount(cost) : 'Free (staff time)'}</small>
        </button>
      </div>
      <StickyAction className="actions">
        <button className="primary wide" disabled={!st.open || !available} onClick={() => apply(draftPlayer(game, id))}>
          Draft him{mySlot ? ` at ${ordinal(mySlot)}` : ''}
          <small>{!st.open ? st.reason : !mySlot ? 'You do not hold a pick' : !available ? 'He will be gone before your pick' : [r.trust ? `LeBron ${signed(r.trust)}` : '', r.patience ? `owner ${signed(r.patience)}` : ''].filter(Boolean).join(', ') || 'No reaction either way'}</small>
        </button>
      </StickyAction>
      <div className="actions">
        {available && (r.trustWhy.length > 0 || r.patienceWhy.length > 0) && (
          <ul className="reasons">
            {[...r.trustWhy, ...r.patienceWhy].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Trading up
// ---------------------------------------------------------------------------

function TradeUp({ game, back, apply }: { game: GameState; back: () => void; apply: (r: { state: GameState; ok: boolean; message: string }) => void }) {
  const room = draftStatus(game).room!;
  const slot = room.slot ?? 1;
  const [target, setTarget] = useState(Math.max(1, slot - 3));
  const [assets, setAssets] = useState(0);
  const [future, setFuture] = useState(false);
  const ev = tradeUpEval(game, target, assets, future);
  const there = useMemo(() => {
    const at = availableAt(game, target);
    return at
      .map((e) => prospectView(game, e))
      .sort((a, b) => b.peak.likely - a.peak.likely)
      .slice(0, 3);
  }, [game, target]);
  const fill = Math.min(1.5, ev.ask ? ev.offered / ev.ask : 0) / 1.5;
  const fix = useMemo(() => {
    if (ev.accepted || !ev.valid) return null;
    for (let a = assets + 1; a <= game.assets; a++) if (tradeUpEval(game, target, a, future).accepted) return a;
    return null;
  }, [game, target, assets, future, ev.accepted, ev.valid]);

  return (
    <div className="card offer">
      <BackButton onClick={back} />
      <h3>Trade up from {ordinal(slot)}</h3>
      <fieldset>
        <legend>Target</legend>
        <label className="slider">
          <span>
            Move up to <b className="num">{ordinal(target)}</b>
            <small>held by {teamLabel(ev.teamId, game.idx)}</small>
          </span>
          <input type="range" min={1} max={Math.max(1, slot - 1)} value={target} onChange={(e) => setTarget(Number(e.target.value))} />
        </label>
        <p className="note">Best available there, by likely peak: {there.map((v) => (v.entry.star ? v.entry.title : v.entry.desc.profile.archetype) + ` (${v.peak.likely.toFixed(0)})`).join(', ') || 'nobody'}.</p>
      </fieldset>
      <fieldset>
        <legend>You send</legend>
        <label className="slider">
          <span>
            Chips <b className="num">{assets}</b>
            <small>of {game.assets}</small>
          </span>
          <input type="range" min={0} max={game.assets} value={assets} onChange={(e) => setAssets(Number(e.target.value))} />
        </label>
        <label className="check">
          <input type="checkbox" checked={future} disabled={!canTradeFuture(game)} onChange={() => setFuture(!future)} />
          <span>
            Next year's first-round pick <small>{canTradeFuture(game) ? 'You will not pick next summer' : 'Not yours to trade'}</small>
          </span>
        </label>
      </fieldset>
      <div className="interest">
        <div className="interest-head">
          <span>Their answer</span>
          <b className={ev.accepted ? 'yes' : 'no'}>{ev.accepted ? 'Yes' : 'No'}</b>
        </div>
        <span className="imeter" aria-hidden="true">
          <i className={ev.accepted ? 'yes' : ''} style={{ width: `${fill * 100}%` }} />
          <b style={{ left: `${(1 / 1.5) * 100}%` }} />
        </span>
        <p className="note">
          Your package is worth {ev.offered} to them; they want {ev.ask}.
        </p>
        <ul className="reasons">
          {ev.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        {ev.close && <p className="close">{ev.close}</p>}
        {ev.problems.map((p) => (
          <p key={p} className="problem">
            {p}
          </p>
        ))}
      </div>
      {fix !== null && (
        <div className="actions">
          <button className="primary alt wide" onClick={() => setAssets(fix)}>
            Add {chipCount(fix - assets)}
          </button>
        </div>
      )}
      <StickyAction className="actions">
        <button className="primary wide" disabled={!ev.valid || !ev.accepted} onClick={() => apply(tradeUp(game, target, assets, future))}>
          Trade up to {ordinal(target)}
          {(!ev.valid || !ev.accepted) && <small>{!ev.valid ? ev.problems[0] : 'They would say no as it stands'}</small>}
        </button>
      </StickyAction>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Prospects in development
// ---------------------------------------------------------------------------

export function Prospects({ game }: { game: GameState }) {
  if (!game.prospects?.length) return null;
  return (
    <Fold id="roster.prospects" className="card" level={3} title="Prospects in development" summary={`${game.prospects.length} ${game.prospects.length === 1 ? 'player' : 'players'}`}>
      <p className="note">Players you drafted. Each adds {Math.round(YOUTH_SHARE * 100)}% of his value to the cast while on his deal (rookies play behind the rotation); a drafted star joins the co-stars once he is good enough and a slot is free. They cannot be included in trades.</p>
      <ProspectList game={game} />
    </Fold>
  );
}

function skillsSummary(grades: ProspectView['grades']): string {
  const top = [...grades].sort((a, b) => b.mid - a.mid).slice(0, 2);
  return top.map((g) => `${g.key[0].toUpperCase() + g.key.slice(1)} ${g.lo}–${g.hi}`).join(' · ');
}

export function ProspectList({ game }: { game: GameState }) {
  return (
    <ul className="roster">
      {game.prospects.map((p) => {
        const now = prospectNow(p, game.idx);
        return (
          <li key={p.id}>
            <span className="who">
              <b>{p.star ? STAR_BY_ID[p.star].name : p.name}</b>
              <small>
                {p.star ? `${p.profile.archetype} · ` : ''}
                age {FIRST_YEAR + game.idx - (p.born ?? FIRST_YEAR)} · drafted {FIRST_YEAR + p.drafted}, {ordinal(p.slot)} ·{' '}
                {now.yearsLeft <= 0 ? 'deal ran out' : `${p.deal.rookie ? 'rookie deal' : 'deal'}: ${now.yearsLeft} ${now.yearsLeft === 1 ? 'year' : 'years'} left`}
              </small>
            </span>
            <span className="val">
              <b>+{prospectValue(p, game.idx).toFixed(1)}</b>
              <small>value {now.value}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Glossary
// ---------------------------------------------------------------------------

function HowToRead() {
  return (
    <Fold id="glossary" openWide={false} className="card howto" title="How to read this">
      <p className="note">Every number here is the game's own model for this timeline, not a real statistic. Apart from real stars drafted in their real year, prospects are fictional.</p>
      <dl>
        <dt>Your pick</dt>
        <dd>Teams that missed the playoffs go into a lottery (worse records have better odds of jumping into the top four); playoff teams pick later the further they went, and the champion picks last.</dd>
        <dt>Consensus and projected pick</dt>
        <dd>Consensus is where the league ranks him. The projected pick is where he should go if nobody trades: real stars go at their real slot, everyone else about where the consensus has them.</dd>
        <dt>Floor, likely, ceiling</dt>
        <dd>The scouts' range for what he will add to the cast: his true value is always inside it. The number on the board is his likely peak, with the floor-to-ceiling range under it.</dd>
        <dt>Scouting reports</dt>
        <dd>Each report leans the scouts' reading more on the truth and shrinks its noise, so ranges narrow. The first covers his medical file; the second reveals his ceiling band. Reports never change who he really is: busts and steals are decided before the draft.</dd>
        <dt>Bust risk and steal chance</dt>
        <dd>The chance his peak ends under two-thirds of what his slot usually brings, or at least half again more.</dd>
        <dt>Readiness</dt>
        <dd>How much of his likely peak he brings as a rookie: ready now, in a year or two, or a project.</dd>
        <dt>Pick value</dt>
        <dd>What the pick is worth on the trade market in chips, on the same scale as the Trade Desk. Trading up costs the difference plus a premium; trading down or selling returns a bit less than face value.</dd>
        <dt>Prospects in development</dt>
        <dd>A drafted player adds {Math.round(YOUTH_SHARE * 100)}% of his value to the cast while on his rookie deal. After four years he is a restricted free agent: re-sign him on the free-agency board (a generated player then joins the role players for good) or let him go.</dd>
        <dt>Reactions</dt>
        <dd>In a title window LeBron prefers help now to a teenager; the owner likes cheap rookie contracts.</dd>
      </dl>
          <p className="note">
        <button type="button" className="link" onClick={() => openGlossary()}>
          Full glossary: every term in this game
        </button>
      </p>
</Fold>
  );
}
