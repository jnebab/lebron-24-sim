import { useMemo, useState } from 'react';
import { HOW_LABEL, TIER_WORD, TYPICAL_DEPTH, WINS_PER_POINT, benchAge, benchLabel, depthSummary, depthWord, sortBench, trendOf } from '../game/bench';
import { NEED_WORD, benchCovers, benchFit, benchLine, benchSummary, coverage, keySkill } from '../game/benchstats';
import { TEAMS, actAt, seasonLabel, teamLabel } from '../game/data';
import { picksAndCap } from '../game/prices';
import { currentRoster, projectSeason } from '../game/scouting';
import { MAX_TRADES, benchSalePrice, buyRolePlayer, depthOverrun, projectCast, roleMarket, sellBenchPlayer, windowStatus, type DealResult } from '../game/trades';
import type { BenchPlayer, GameState } from '../game/types';
import { BackButton, Fold, Sheet, StickyAction } from './kit';

/**
 * The bench: the role players behind "Depth", as people with skills, a model line
 * and a contract. Shared by the roster, the Trade Desk and free agency.
 */

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const wins1 = (v: number) => (v * WINS_PER_POINT).toFixed(1);

// ---------------------------------------------------------------------------
// Plain-language depth
// ---------------------------------------------------------------------------

/** "Depth 31 · DEEP · 8 role players · worth about 13 wins a season" — everywhere the game shows depth. */
export function DepthLine({ depth, players, cast, typical = false, className = '' }: { depth: number; players?: number; cast?: number; typical?: boolean; className?: string }) {
  const d = depthSummary(depth, { players, cast });
  return (
    <span className={`depth-line ${className}`}>
      <b>Depth {d.depth}</b> <em className={`chip dw dw-${d.word.toLowerCase()}`}>{d.word}</em>{' '}
      <small>
        {d.players} role {d.players === 1 ? 'player' : 'players'} · worth about {d.wins} {d.wins === 1 ? 'win' : 'wins'} a season{typical ? ` · a typical bench is about ${TYPICAL_DEPTH}` : ''}
      </small>
    </span>
  );
}

/** The same in a sentence, for notes: "depth 31 (a deep bench, about 13 wins)". */
export function depthPhrase(depth: number, cast?: number): string {
  const d = depthSummary(depth, { cast });
  return `depth ${d.depth} (a ${d.word.toLowerCase()} bench, about ${d.wins} ${d.wins === 1 ? 'win' : 'wins'})`;
}

/** How the scale reads, for "how to read this" sections. */
export function DepthScaleNote() {
  return (
    <p className="note">
      Depth is the bench's total: each role player's value in depth points, added straight to the supporting cast. One point is worth about {WINS_PER_POINT} wins a season (half that once the whole cast is past 70). Bare under 12 · thin 12–19 · solid 20–29 · deep 30–37 · elite 38+; a typical bench in this game is about {TYPICAL_DEPTH}. Model estimates, not real statistics.
    </p>
  );
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function yearsLeft(p: BenchPlayer, idx: number): string {
  const y = p.until - idx + 1;
  return y <= 1 ? 'final year' : `${y} years left`;
}

function BenchRow({ game, p, onOpen, nav, price }: { game: GameState; p: BenchPlayer; onOpen: () => void; nav: string; price?: string }) {
  const idx = game.idx;
  return (
    <button className="row" data-nav={nav} onClick={onOpen}>
      <span className="who">
        <b>{p.archetype}</b>
        <small>
          {p.pos} · {benchAge(p, idx)} · {keySkill(p)} · {TIER_WORD[p.tier].toLowerCase()}, {yearsLeft(p, idx)}
          {p.how === 'traded' && p.from && TEAMS[p.from] && p.since >= idx ? ` · from ${teamLabel(p.from, idx)}` : ''}
        </small>
      </span>
      <span className="val">
        <b>+{p.value}</b>
        <small>≈{wins1(p.value)} wins</small>
        {price && <small className="price">{price}</small>}
      </span>
    </button>
  );
}

/** The bench as a list, best first (the roster's view). */
export function BenchList({ game, open }: { game: GameState; open: (id: string) => void }) {
  const list = sortBench(game.bench ?? [], game.idx);
  if (!list.length) return <p className="note">Nobody beyond minimum-salary fill-ins: the bench adds nothing.</p>;
  return (
    <ul className="mlist bench">
      {list.map((p) => (
        <li key={p.id}>
          <BenchRow game={game} p={p} nav={`b:${p.id}`} onOpen={() => open(p.id)} />
        </li>
      ))}
    </ul>
  );
}

/** Who covers what on the bench, for the needs the Trade Desk reports. */
export function Coverage({ game }: { game: GameState }) {
  const cov = coverage(game);
  return (
    <ul className="coverage">
      {cov.map((c) => (
        <li key={c.key}>
          <b>{cap(NEED_WORD[c.key])}</b> <small>{c.players.length ? c.players.map((p) => p.archetype.toLowerCase()).join(', ') : 'nobody on the bench'}</small>
        </li>
      ))}
    </ul>
  );
}

/** The roster's bench section. */
export function BenchSection({ game, open }: { game: GameState; open: (id: string) => void }) {
  const sum = benchSummary(game);
  const recent = (game.benchLog ?? []).filter((x) => x.idx === game.idx).slice(-3);
  return (
    <div className="bench-sec">
      <h3>
        Bench <span className="count">{sum.players} role {sum.players === 1 ? 'player' : 'players'}</span>
      </h3>
      <p className="depth-sum">
        <DepthLine depth={game.depth} players={sum.players} cast={game.cast} typical />
      </p>
      <BenchList game={game} open={open} />
      <Fold id="roster.coverage" className="sec" title="What the bench covers" summary={coverage(game).filter((c) => c.players.length).map((c) => NEED_WORD[c.key]).join(', ') || 'Nothing in particular'}>
        <Coverage game={game} />
        <p className="note">A grade of 7 or better (6 for creation). The needs report on the Trade Desk is about the co-stars and LeBron; the bench adds its depth at face value.</p>
      </Fold>
      {recent.length > 0 && (
        <ul className="bench-log">
          {recent.map((x, i) => (
            <li key={i}>
              <small>{x.text}</small>
            </li>
          ))}
        </ul>
      )}
      <p className="note">Each role player's value is his share of the depth: values add up to it exactly. Tap a player for his skills, model line and contract. Contracts and age move the bench every summer.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Deals: get a market player, or trade one of yours
// ---------------------------------------------------------------------------

export type Side = 'mine' | 'market';

interface Deal {
  side: Side;
  p: BenchPlayer;
  price: number;
  run: () => DealResult;
}

function dealFor(game: GameState, id: string, side: Side): Deal | null {
  if (side === 'mine') {
    const p = (game.bench ?? []).find((x) => x.id === id);
    return p ? { side, p, price: benchSalePrice(game, p), run: () => sellBenchPlayer(game, id) } : null;
  }
  const l = roleMarket(game).find((x) => x.player.id === id);
  return l ? { side, p: l.player, price: l.price, run: () => buyRolePlayer(game, id) } : null;
}

function dealProblem(game: GameState, d: Deal): string | null {
  const win = windowStatus(game);
  if (!win.open) return win.reason ?? 'The desk is closed.';
  if (d.side === 'market' && d.price > game.assets) return `He costs ${picksAndCap(d.price)}; you have ${game.assets}.`;
  return null;
}

function actionLabel(d: Deal): string {
  return d.side === 'market' ? `Get him for ${picksAndCap(d.price)}` : `Trade him for ${picksAndCap(d.price)}`;
}

/** Before and after a role-player deal: depth, cast, wins and title odds. Projections only (never the save's rng). */
function DealPreview({ game, d, trials = 300 }: { game: GameState; d: Deal; trials?: number }) {
  const now = currentRoster(game);
  const delta = d.side === 'market' ? d.p.value : -d.p.value;
  const next = { ...now, depth: Math.max(0, Math.min(100, game.depth + delta)) };
  const [b, a] = useMemo(() => [projectSeason(game, now, trials), projectSeason(game, next, trials)], [game, d.p.id, d.side]);
  const cb = projectCast(game, now);
  const ca = projectCast(game, next);
  const win = windowStatus(game);
  const over = d.side === 'market' ? depthOverrun(game, d.p.value) : null;
  const assetsAfter = Math.max(0, Math.min(100, game.assets + (d.side === 'market' ? -d.price : d.price)));
  const row = (label: string, x: string, y: string, better: boolean | null) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{x}</td>
      <td className={better === true ? 'ahead' : better === false ? 'behind' : ''}>{y}</td>
    </tr>
  );
  const cmp = (x: number, y: number) => (Math.abs(x - y) < 0.005 ? null : y > x);
  return (
    <>
      <table className="ba">
        <thead>
          <tr>
            <th />
            <th scope="col">Now</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {row('Depth', `${game.depth} ${depthWord(game.depth).toLowerCase()}`, `${next.depth} ${depthWord(next.depth).toLowerCase()}`, cmp(game.depth, next.depth))}
          {row('Supporting cast', `${cb}`, `${ca}`, cmp(cb, ca))}
          {row('Projected wins', `${b.wins}`, `${a.wins}`, cmp(b.wins, a.wins))}
          {row('Title odds', pct(b.titleOdds), pct(a.titleOdds), cmp(b.titleOdds, a.titleOdds))}
          {row('Picks & cap', `${game.assets}`, `${assetsAfter}`, null)}
        </tbody>
      </table>
      <p className="note model">Model estimates for this timeline, not real statistics.</p>
      <p className="note">
        A role-player deal is one of this window's {MAX_TRADES} deals: {win.open ? `${Math.max(0, win.left - 1)} left after this one.` : 'the window is closed.'}
        {d.side === 'mine' && actAt(game.idx).n >= 2 ? ' LeBron notices the bench getting thinner: −2 trust.' : ''}
      </p>
      {over?.line && <p className={`budget-line${over.patience < 0 ? ' over' : ''}`}>{over.line}</p>}
    </>
  );
}

/** The confirmation for a role-player deal, as a bottom sheet. */
function DealSheet({ game, d, open, onClose, onDone }: { game: GameState; d: Deal; open: boolean; onClose: () => void; onDone: (r: DealResult) => void }) {
  const problem = dealProblem(game, d);
  const who = benchLabel(d.p, game.idx, d.side === 'market' ? 'a' : 'the');
  const from = d.side === 'market' && d.p.from && TEAMS[d.p.from] ? ` from ${teamLabel(d.p.from, game.idx)}` : '';
  return (
    <Sheet open={open} title={d.side === 'market' ? 'Get him?' : 'Trade him?'} onClose={onClose}>
      <p className="note">
        {d.side === 'market' ? `Get ${who}${from} (+${d.p.value} depth) for ${picksAndCap(d.price)}?` : `Trade ${who} (${d.p.value} depth) for ${picksAndCap(d.price)}?`}
      </p>
      {open && <DealPreview game={game} d={d} trials={200} />}
      <div className="sheet-actions">
        <button
          className="primary wide"
          disabled={!!problem}
          onClick={() => {
            onClose();
            onDone(d.run());
          }}
        >
          {d.side === 'market' ? 'Confirm: get him' : 'Confirm: trade him'}
          {problem && <small>{problem}</small>}
        </button>
        <button className="primary alt wide" data-autofocus onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}

/** A small action button that opens the deal's sheet. */
function DealButton({ game, d, onDone }: { game: GameState; d: Deal; onDone: (r: DealResult) => void }) {
  const [asking, setAsking] = useState(false);
  const problem = dealProblem(game, d);
  return (
    <>
      <button className="small" disabled={!!problem} onClick={() => setAsking(true)} aria-label={`${actionLabel(d)}: ${benchLabel(d.p, game.idx)}`}>
        {d.side === 'market' ? `Get him · ${d.price}` : `Trade him · ${d.price}`}
      </button>
      <DealSheet game={game} d={d} open={asking} onClose={() => setAsking(false)} onDone={onDone} />
    </>
  );
}

/** The Trade Desk's role-player block: your bench and this window's market, each player a tappable row with his deal. */
export function RolePlayersDesk({ game, open, onDone }: { game: GameState; open: (id: string, side: Side) => void; onDone: (r: DealResult) => void }) {
  const win = windowStatus(game);
  const deadline = win.name === 'deadline';
  const mine = sortBench(game.bench ?? [], game.idx);
  const mkt = roleMarket(game);
  return (
    <div className="depth role-desk">
      <h3>
        Role players <span className="count">{mine.length} on your bench</span>
      </h3>
      <p className="depth-sum">
        <DepthLine depth={game.depth} players={mine.length} cast={game.cast} />
      </p>
      <p className="note">
        Getting or trading a role player is a deal like any other: it uses one of this window's {MAX_TRADES} deals ({win.open ? `${win.left} left` : 'the window is closed'}). Prices are per depth point, {deadline ? 'dearer at the deadline' : 'at summer prices'}.
      </p>
      <h4>Your bench</h4>
      {mine.length === 0 ? (
        <p className="note">Nobody to trade: the bench is minimum-salary fill-ins.</p>
      ) : (
        <ul className="mlist bench">
          {mine.map((p) => {
            const d: Deal = { side: 'mine', p, price: benchSalePrice(game, p), run: () => sellBenchPlayer(game, p.id) };
            return (
              <li key={p.id}>
                <BenchRow game={game} p={p} nav={`bm:${p.id}`} onOpen={() => open(p.id, 'mine')} />
                <div className="row-actions">
                  <small>Trade him for {picksAndCap(d.price)}</small>
                  <DealButton game={game} d={d} onDone={onDone} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <h4>On the market this window</h4>
      {mkt.length === 0 ? (
        <p className="note">Nobody left on the market this window.</p>
      ) : (
        <ul className="mlist bench">
          {mkt.map((l) => {
            const d: Deal = { side: 'market', p: l.player, price: l.price, run: () => buyRolePlayer(game, l.player.id) };
            return (
              <li key={l.player.id}>
                <BenchRow game={game} p={l.player} nav={`bk:${l.player.id}`} onOpen={() => open(l.player.id, 'market')} />
                <div className="row-actions">
                  <small>Get him for {picksAndCap(l.price)}</small>
                  <DealButton game={game} d={d} onDone={onDone} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="ibar" aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} />
    </span>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        {sub && <small>{sub}</small>}
      </dd>
    </div>
  );
}

const GRADE_LABEL: Record<string, string> = { shooting: 'Shooting', creation: 'Creation', defence: 'Defence', rim: 'Rim protection', rebounding: 'Rebounding', durability: 'Durability' };

/**
 * A role player's scouting card: who he is, his grades, his model line, his contract, what he
 * covers, and (for a deal) the before and after. `side` 'view' is read-only (the roster).
 */
export function BenchCard({ game, id, side, back, onDone, openDesk }: { game: GameState; id: string; side: Side | 'view'; back: () => void; onDone?: (r: DealResult) => void; openDesk?: () => void }) {
  const d = side === 'view' ? null : dealFor(game, id, side);
  const p = d?.p ?? (game.bench ?? []).find((x) => x.id === id);
  const [asking, setAsking] = useState(false);
  if (!p) {
    return (
      <article className="card scard">
        <BackButton onClick={back} />
        <p className="note">He is no longer here.</p>
      </article>
    );
  }
  const idx = game.idx;
  const line = benchLine(game, p);
  const fit = benchFit(game, p);
  const covers = benchCovers(p);
  const m = line.metrics;
  const problem = d ? dealProblem(game, d) : null;
  const from = p.from && TEAMS[p.from] ? teamLabel(p.from, idx) : null;
  const arrived = side === 'market' ? `On the market${from ? ` from ${from}` : ''}` : `${HOW_LABEL[p.how]}${p.how === 'traded' && from ? ` from ${from}` : ''}${p.how === 'original' && from ? ` (${from})` : ''}, ${seasonLabel(p.since)}`;
  const parts = fit.parts.filter((x) => x.key !== 'rim' || x.delta !== 0);
  return (
    <article className="card scard bench-card">
      <BackButton onClick={back} />
      <header>
        <p className="kicker">{side === 'market' ? 'Role player · on the market' : 'Role player · your bench'}</p>
        <h3>{cap(benchLabel(p, idx, ''))}</h3>
        <p className="note">
          {p.pos} · {trendOf(p, idx)} · {arrived}
        </p>
        <p className="bench-value">
          <b>+{p.value} depth</b> <small>about {wins1(p.value)} wins a season, at face value in any lineup</small>
        </p>
      </header>

      <Fold id="bench.skills" className="sec" open title="Skills" summary={`${keySkill(p)} · durability ${p.grades.durability}`}>
        <ul className="grades">
          {(Object.keys(GRADE_LABEL) as (keyof typeof GRADE_LABEL)[]).map((k) => (
            <li key={k}>
              <span className="lbl">{GRADE_LABEL[k]}</span>
              <Bar value={p.grades[k as keyof BenchPlayer['grades']]} max={10} />
              <span className="num">{p.grades[k as keyof BenchPlayer['grades']]}</span>
            </li>
          ))}
        </ul>
        <p className="note">The game's scouting grades, 1 to 10 (5 is an average rotation player).</p>
      </Fold>

      <Fold id="bench.line" className="sec" open title="Model line" summary={`${line.minutes} min · ${line.points} pts · ${line.rebounds} reb · ${line.assists} ast`}>
        <p className="note model">Model estimates for this timeline, not real statistics.</p>
        <dl className="metrics">
          <Stat label="Minutes" value={`${line.minutes}`} sub="a night, what the stars leave" />
          <Stat label="Points" value={line.points.toFixed(1)} sub="per game" />
          <Stat label="Rebounds" value={line.rebounds.toFixed(1)} sub="per game" />
          <Stat label="Assists" value={line.assists.toFixed(1)} sub="per game" />
          {line.three !== null && <Stat label="Three-point" value={`${line.three.toFixed(1)}%`} sub="on catch-and-shoot looks" />}
          <Stat label="Defence" value={line.defence} sub={`defence ${p.grades.defence}, rim ${p.grades.rim}`} />
          <Stat label="Impact per 100" value={`${m.impact.total > 0 ? '+' : ''}${m.impact.total.toFixed(1)}`} sub="points with him on the floor" />
          <Stat label="Wins added" value={m.winsAdded.toFixed(1)} sub="per 82 games" />
          <Stat label="Expected games" value={`${m.games}`} sub={`of ${m.length} · risk ${m.riskGrade}`} />
        </dl>
      </Fold>

      <Fold id="bench.contract" className="sec" title="Contract" summary={`${TIER_WORD[p.tier]} · ${yearsLeft(p, idx)}`}>
        <dl className="facts">
          <Stat label="Deal" value={TIER_WORD[p.tier]} />
          <Stat label="Signed through" value={seasonLabel(p.until)} />
          <Stat label="Age" value={`${benchAge(p, idx)}`} sub={trendOf(p, idx)} />
          <Stat label="Arrived" value={side === 'market' ? 'Not yet' : HOW_LABEL[p.how]} />
        </dl>
        <p className="note">In his final year he may leave in the summer: older players and smaller deals go first when the bench ages.</p>
      </Fold>

      <Fold id="bench.fit" className="sec" title="Beside LeBron" summary={covers.length ? `Covers ${covers.map((k) => NEED_WORD[k]).join(', ')}` : 'A body in the rotation'}>
        <ul className="fit">
          {parts.map((x) => (
            <li key={x.key}>
              <span className="lbl">{x.label}</span>
              <small>{x.note}</small>
            </li>
          ))}
        </ul>
        <p className="note">
          {covers.length ? `He covers ${covers.map((k) => NEED_WORD[k]).join(', ')}. ` : ''}Fit changes what a co-star is worth; role players count at face value, so his +{p.value} is the same in any lineup.
        </p>
      </Fold>

      {d && (
        <Fold id="bench.deal" className="sec" open title="The deal" summary={actionLabel(d)}>
          <DealPreview game={game} d={d} />
        </Fold>
      )}

      {d && onDone ? (
        <>
          <StickyAction className="actions">
            <button className="primary wide" disabled={!!problem} onClick={() => setAsking(true)}>
              {actionLabel(d)}
              {problem && <small>{problem}</small>}
            </button>
          </StickyAction>
          <DealSheet game={game} d={d} open={asking} onClose={() => setAsking(false)} onDone={onDone} />
        </>
      ) : (
        openDesk && (
          <div className="actions">
            <button className="primary alt wide" onClick={openDesk}>
              Trade him on the Trade Desk
              <small>Role-player deals happen in the summer and at the deadline</small>
            </button>
          </div>
        )
      )}
    </article>
  );
}

/** The bench players you can include in a star trade: a pick-list whose values make the depth you send. */
export function BenchPicker({ game, selected, onChange, asked }: { game: GameState; selected: string[]; onChange: (ids: string[], depth: number) => void; asked?: number }) {
  const list = sortBench(game.bench ?? [], game.idx);
  const sum = list.filter((p) => selected.includes(p.id)).reduce((a, p) => a + p.value, 0);
  if (!list.length) return <p className="note">No role players to include.</p>;
  return (
    <div className="bench-pick">
      <p className="bench-pick-head">
        Role players <b className="num">{sum}</b> <small>depth of {game.depth}</small>
      </p>
      {asked !== undefined && asked !== sum && <p className="note">They asked for {asked} depth in role players; these come closest.</p>}
      {list.map((p) => (
        <label key={p.id} className="check">
          <input
            type="checkbox"
            checked={selected.includes(p.id)}
            onChange={() => {
              const next = selected.includes(p.id) ? selected.filter((x) => x !== p.id) : [...selected, p.id];
              onChange(next, list.filter((x) => next.includes(x.id)).reduce((a, x) => a + x.value, 0));
            }}
          />
          <span>
            {p.archetype}, {benchAge(p, game.idx)} <small>+{p.value} depth · {keySkill(p)}</small>
          </span>
        </label>
      ))}
    </div>
  );
}
