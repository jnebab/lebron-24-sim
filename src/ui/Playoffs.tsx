import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { TEAMS, seasonLabel, seasonLength, teamLabel } from '../game/data';
import { points } from '../game/plan';
import { LEGS_OK, ROUND_NAMES, bracketView, callOptions, extraWear, homeGame, lastShot, legsAfter, legsTonight, legsWord, losses, nextGame, nextGameEffect, nextOpponent, oppStars, playGame, playSeries, seriesWords, setCalls, winChance, wins, BUBBLE, type CallGroup, type CallOption, type TieView } from '../game/playoffs';
import type { Calls, GameState, PostSeries, SeriesResult } from '../game/types';
import type { Reel } from '../three';
import { Fold, Sheet, StickyAction } from './kit';
import { reducedMotion } from './phone';
import { useReel } from './Scene';
import { Big, Control, Options, type Bit, type Option } from './simple';
import { Term } from './Term';
import { BigTrophy } from './Trophy';
import './playoffs.css';

/**
 * The playoffs, one game at a time: set three calls, play the game, live with it.
 * Everything that matters is in `game.post`, saved before anything is animated, so a
 * reload lands on the same screen with the same result.
 */
export function Playoffs({ game, onChange, onDone }: { game: GameState; onChange: (next: GameState) => void; onDone: () => void }) {
  const post = game.post!;
  const [show, setShow] = useState<Showing | null>(null);
  const [asking, setAsking] = useState(false);
  const top = useRef<HTMLElement>(null);
  const place = `${post.series.round}:${post.series.games.length}:${post.stage}:${show ? 'live' : ''}`;
  const seen = useRef(place);

  // Each new moment starts at the top of the screen, with the reader's focus on it.
  useLayoutEffect(() => {
    if (seen.current === place) return;
    seen.current = place;
    window.scrollTo({ top: 0 });
    top.current?.querySelector<HTMLElement>('[data-moment]')?.focus({ preventScroll: true });
  }, [place]);

  const go = (next: GameState, how: Showing['kind'] | null) => {
    if (next === game) return;
    onChange(next);
    const p = next.post!;
    if (!how || reducedMotion()) return;
    if (p.stage === 'shot') setShow({ kind: 'game', q: p.shot!.q, us: p.shot!.us, them: p.shot!.them, late: true });
    // Games played out in one go are not shown one by one, but a last shot he called himself always is.
    else if (p.last && (how === 'ball' || p.batch < 2)) setShow({ kind: how, q: p.last.q, us: p.last.us, them: p.last.them, late: false });
  };

  const view = show ? 'live' : post.stage;
  const reel = useReel(view === 'shot' || show?.kind === 'ball');
  return (
    <section className="po" ref={top}>
      {view === 'live' && <Live game={game} show={show!} reel={reel} onEnd={() => setShow(null)} />}
      {view === 'game' && <Prepare game={game} onChange={onChange} onPlay={() => go(playGame(game), 'game')} />}
      {view === 'shot' && <LastShot game={game} onPick={(id) => go(lastShot(game, id), 'ball')} />}
      {view === 'result' && <Result game={game} onNext={() => go(nextGame(game), null)} />}
      {view === 'between' && <Between game={game} onNext={() => go(nextGame(game), null)} />}
      {view === 'over' && <Ending game={game} onDone={onDone} />}

      {(view === 'game' || (view === 'result' && post.series.games.length > 0 && wins(post.series) < 4 && losses(post.series) < 4)) && (
        <div className="po-skip">
          <button className="link" onClick={() => go(playSeries(game), 'game')}>
            Play out this series
          </button>
          <button className="link" onClick={() => setAsking(true)}>
            Skip to the end of the playoffs
          </button>
          {playedOut(game) && <p className="note">{playedOut(game)}</p>}
        </div>
      )}
      {view !== 'live' && view !== 'shot' && <Around game={game} />}

      <Sheet open={asking} title="Skip the rest of the playoffs?" onClose={() => setAsking(false)}>
        <p className="note">The games that are left are played without your calls, on normal minutes and team defence. You go straight to the season review.</p>
        <div className="sheet-actions">
          <button className="primary wide" data-autofocus onClick={() => setAsking(false)}>
            Keep playing
          </button>
          <button
            className="primary alt wide"
            onClick={() => {
              setAsking(false);
              onDone();
            }}
          >
            Skip to the end
          </button>
        </div>
      </Sheet>
    </section>
  );
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const pct = (p: number) => `${Math.round(p * 100)}%`;
const signed = (n: number) => (n > 0 ? `+${n}%` : n < 0 ? `−${-n}%` : '0%');

/** What "Play out this series" does with the calls, when it is not plain. */
function playedOut(game: GameState): string {
  const { stage, calls } = game.post!;
  if (stage === 'result') return 'Played out from here, the games are on normal calls.';
  return calls.defence !== 'team' || calls.offence !== 'normal' ? 'Played out, every game uses these calls. One they are ready for sits out until it works again.' : '';
}

function where(game: GameState): string {
  return game.idx === BUBBLE ? 'neutral court' : homeGame(game.post!.series) ? 'at home' : 'on the road';
}

/** The series as seven dots: W, L, tonight, still to come. */
function Dots({ sr, next = true }: { sr: PostSeries; next?: boolean }) {
  return (
    <span className="po-dots" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => {
        const g = sr.games[i];
        return (
          <i key={i} className={g ? (g.won ? 'w' : 'l') : next && i === sr.games.length ? 'now' : ''}>
            {g ? (g.won ? 'W' : 'L') : ''}
          </i>
        );
      })}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Before the game
// ---------------------------------------------------------------------------

/** "You finished 47-35, seed 7 in the East." */
function finished(game: GameState): string {
  const { end, seeds } = game.post!;
  const conf = TEAMS[game.teamId].conf;
  return `You finished ${end.wins}-${seasonLength(game.idx) - end.wins}, seed ${seeds[conf].indexOf(game.teamId) + 1} in the ${conf === 'E' ? 'East' : 'West'}.`;
}

function Prepare({ game, onChange, onPlay }: { game: GameState; onChange: (next: GameState) => void; onPlay: () => void }) {
  const post = game.post!;
  const sr = post.series;
  const n = sr.games.length + 1;
  const stars = oppStars(game);
  return (
    <>
      <div className="po-head">
        {sr.round === 0 && n === 1 && <p className="po-finish">{finished(game)}</p>}
        <p className="kicker">
          {cap(ROUND_NAMES[sr.round])} · Game {n}, {where(game)}
        </p>
        <h2 tabIndex={-1} data-moment>
          {teamLabel(sr.opp, game.idx)}
        </h2>
        <p className="po-stars">{stars.length ? stars.map((x) => x.name).join(', ') : 'No stars. They win as a team.'}</p>
        <div className="po-series">
          <Dots sr={sr} />
          <span>{seriesWords(sr)}</span>
        </div>
      </div>

      <Big value={points(winChance(game))} label="Win chance tonight" of={`${game.idx}:${sr.round}:${n}`} note={<Legs now={post.legs} after={legsAfter(game)} tonight={legsTonight(game)} />} />

      <div className="card po-calls">
        {callOptions(game).map((g) => {
          const list = g.options.map((o) => option(game, g, o));
          const last = g.key === 'minutes' && losses(sr) === 3 && list.some((o) => o.lines.length > 1);
          return (
            <Control
              key={g.key}
              title={g.label}
              aside={
                last ? (
                  'there may be no next game'
                ) : list.some((o) => o.dot) ? (
                  <>
                    <i className="opt-dot" aria-hidden="true" />
                    they have adjusted
                  </>
                ) : undefined
              }
              note={(g.options.find((o) => o.id === post.calls[g.key]) ?? g.options[0]).why}
            >
              <Options label={g.label} list={list} pick={(id) => onChange(setCalls(game, { ...post.calls, [g.key]: id } as Calls))} />
            </Control>
          );
        })}
      </div>

      <StickyAction>
        <button className="primary wide" onClick={onPlay}>
          Play Game {n}
        </button>
      </StickyAction>
    </>
  );
}

/** One call as a button. It says what picking it does to the number above and to the next game, from the calls as they are set now: the same way of counting as on the season plan. */
function option(game: GameState, g: CallGroup, o: CallOption): Option {
  const { calls } = game.post!;
  const on = o.id === calls[g.key];
  const tonight = points(o.chance) - points(winChance(game));
  const next = nextGameEffect(game, { ...calls, [g.key]: o.id } as Calls, calls);
  const lines: Bit[] = on ? [{ text: 'Now', good: null }] : [{ text: tonight ? signed(tonight) : 'Same', good: tonight ? tonight > 0 : null }];
  if (next && !on) lines.push({ text: `${signed(next)} next${g.options.length > 3 ? '' : ' game'}`, good: next > 0 });
  const spoken = `${o.label}${on ? '' : `, ${signed(tonight)} tonight${next ? `, ${signed(next)} in the next game` : ''}`}${o.back ? '. They have adjusted to this' : ''}`;
  return { id: o.id, label: o.short, on, lines, spoken, dot: o.back > 0 };
}

/** His legs now, what they cost tonight, and where tonight's calls leave them. */
function Legs({ now, after, tonight = 0 }: { now: number; after?: number; tonight?: number }) {
  const word = legsWord(now);
  const then = after === undefined ? word : legsWord(after);
  return (
    <div className="po-legs">
      <p>
        <Term id="legs" value={Math.round(now)}>
          Legs
        </Term>{' '}
        <b className={now < LEGS_OK ? 'down' : ''}>{word}</b>
        {tonight !== 0 && <small> {signed(tonight)} tonight</small>}
      </p>
      <span className="po-bar" aria-hidden="true">
        <i style={{ width: `${now}%` }} className={now < LEGS_OK ? 'low' : ''} />
        {after !== undefined && <em style={{ left: `${after}%` }} />}
      </span>
      {after !== undefined && <small>{then === word ? `Still ${then} after tonight` : `${cap(then)} after tonight`}</small>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The game itself: a score that runs, and the last possession
// ---------------------------------------------------------------------------

interface Showing {
  kind: 'game' | 'ball';
  q: [number, number][];
  us: number;
  them: number;
  /** Stops in the last seconds, with the game not decided */
  late: boolean;
}

const RUN_MS = 1600;
const BALL_MS = 1100;

function Live({ game, show, reel, onEnd }: { game: GameState; show: Showing; reel: RefObject<Reel | null>; onEnd: () => void }) {
  const [t, setT] = useState(0);
  const post = game.post!;
  const last = post.last && { game: post.last, line: post.told[post.told.length - 1] };
  // Decided once, as he taps: the 3D shot if it stands ready, otherwise the flat ball. If the 3D one breaks, the flat one takes over.
  const [deep, setDeep] = useState(() => show.kind === 'ball' && !!last && !!reel.current?.can(last));
  const stage = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (deep) reel.current!.play(stage.current!, last!, { onFail: () => setDeep(false) });
    // Once: how it ended was settled and saved before the ball goes up.
  }, [deep, reel]);
  const end = useRef(onEnd);
  end.current = onEnd;
  const ms = show.kind === 'ball' ? (deep && reel.current?.ms) || BALL_MS : RUN_MS;
  useEffect(() => {
    let raf = 0;
    let from = 0;
    const tick = (now: number) => {
      from ||= now;
      const x = Math.min(1, (now - from) / ms);
      setT(x);
      if (x < 1) raf = requestAnimationFrame(tick);
    };
    if (show.kind === 'game') raf = requestAnimationFrame(tick);
    // A timer too: a page in the background gets no frames.
    const done = window.setTimeout(() => end.current(), ms + 150);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(done);
    };
  }, [ms, show.kind]);

  const marks: [number, number][] = [[0, 0], ...show.q, [show.us, show.them]];
  const at = Math.min(3.999, t * 4);
  const q = Math.floor(at);
  const mix = (i: 0 | 1) => Math.round(marks[q][i] + (marks[q + 1][i] - marks[q][i]) * (t >= 1 ? 1 : at - q));
  const opp = teamLabel(post.series.opp, game.idx);
  return (
    <button className={`card po-live${deep ? ' deep' : ''}`} onClick={onEnd} data-moment>
      {show.kind === 'ball' ? (
        <>
          {deep && <span className="scene-stage po-deep" ref={stage} aria-hidden="true" />}
          <span className="kicker">Last possession</span>
          {!deep && (
            <span className="po-ball" aria-hidden="true">
              <i />
            </span>
          )}
          <span className="po-up">{last?.game.wire?.kind === 'up' ? 'One stop to go...' : 'It is up...'}</span>
        </>
      ) : (
        <>
          <span className="kicker">{q === 3 ? (show.late ? 'Last minute' : 'Fourth quarter') : ['First quarter', 'Second quarter', 'Third quarter'][q]}</span>
          <span className="po-score">
            <span>
              <small>{teamLabel(game.teamId, game.idx)}</small>
              <b>{mix(0)}</b>
            </span>
            <span>
              <small>{opp}</small>
              <b>{mix(1)}</b>
            </span>
          </span>
          <span className="po-quarters" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <i key={i}>
                <em style={{ width: `${Math.max(0, Math.min(1, t * 4 - i)) * 100}%` }} />
              </i>
            ))}
          </span>
        </>
      )}
      <span className="note">Tap to skip</span>
    </button>
  );
}

function LastShot({ game, onPick }: { game: GameState; onPick: (id: string) => void }) {
  const post = game.post!;
  const shot = post.shot!;
  const sr = post.series;
  const down = shot.kind === 'down';
  return (
    <div className="card po-shot">
      <p className="kicker">
        {cap(ROUND_NAMES[sr.round])} · Game {sr.games.length + 1}
      </p>
      <h2 tabIndex={-1} data-moment>
        {shot.secs} seconds left. {down ? 'You are down 1 and have the ball.' : 'You are up 1 and they have the ball.'}
      </h2>
      <p className="po-score still">
        <span>
          <small>{teamLabel(game.teamId, game.idx)}</small>
          <b>{shot.us}</b>
        </span>
        <span>
          <small>{teamLabel(sr.opp, game.idx)}</small>
          <b>{shot.them}</b>
        </span>
      </p>
      <p className="po-look">{shot.look}</p>
      <div className="po-options">
        {shot.options.map((o) => (
          <button key={o.id} onClick={() => onPick(o.id)}>
            <span>
              <b>{o.label}</b>
              <small>{o.why}</small>
            </span>
            <em>{pct(o.chance)}</em>
          </button>
        ))}
      </div>
      <p className="note">The number is your chance to win the game with that choice.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// After the game
// ---------------------------------------------------------------------------

function Result({ game, onNext }: { game: GameState; onNext: () => void }) {
  const post = game.post!;
  const sr = post.series;
  const g = post.last!;
  const w = wins(sr);
  const l = losses(sr);
  const over = w === 4 || l === 4;
  const batch = post.batch > 1 ? sr.games.slice(-post.batch) : [];
  const from = sr.games.length - batch.length;
  return (
    <>
      <div className={`card po-result ${g.won ? 'won' : 'lost'}`}>
        <p className="kicker">
          {cap(ROUND_NAMES[sr.round])} · Game {g.n}
        </p>
        <h2 tabIndex={-1} data-moment>
          {g.won ? 'You win' : 'You lose'} {g.us}-{g.them}
        </h2>
        <p className="po-story">{g.story}</p>
        <dl className="po-line">
          {(
            [
              ['Points', g.pts],
              ['Rebounds', g.reb],
              ['Assists', g.ast],
              ['Minutes', g.min],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="po-series">
          <Dots sr={sr} next={false} />
          <span>{seriesWords(sr)}</span>
        </div>
      </div>
      {batch.length > 0 && (
        <div className="card">
          <h3>Games {from + 1} to {sr.games.length}</h3>
          <ul className="po-batch">
            {batch.map((x, i) => (
              <li key={i}>
                <span>Game {from + i + 1}</span>
                <b className={x.won ? 'up' : 'down'}>
                  {x.won ? 'Won' : 'Lost'} {x.us}-{x.them}
                </b>
                <span>LeBron {x.pts}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!over && (
        <Legs now={post.legs} />
      )}
      <StickyAction>
        <button className="primary wide" onClick={onNext}>
          {!over ? `On to Game ${sr.games.length + 1}` : w === 4 ? (sr.round === 3 ? 'Lift the trophy' : 'See who is next') : 'That is the season'}
        </button>
      </StickyAction>
    </>
  );
}

function RunLine({ game }: { game: GameState }) {
  const { tot } = game.post!;
  if (!tot.g) return null;
  const per = (n: number) => (n / tot.g).toFixed(1);
  return (
    <p className="note">
      LeBron in {tot.g} playoff {tot.g === 1 ? 'game' : 'games'}: {per(tot.pts)} points, {per(tot.reb)} rebounds, {per(tot.ast)} assists.
    </p>
  );
}

function Between({ game, onNext }: { game: GameState; onNext: () => void }) {
  const post = game.post!;
  const sr = post.series;
  const next = nextOpponent(game)!;
  const swept = losses(sr) === 0;
  return (
    <>
      <div className="card po-between">
        <p className="kicker">{cap(ROUND_NAMES[sr.round])}, done</p>
        <h2 tabIndex={-1} data-moment>
          You beat {teamLabel(sr.opp, game.idx)} {wins(sr)}-{losses(sr)}
        </h2>
        <Dots sr={sr} next={false} />
        <p>{swept ? 'A sweep. That buys his legs the most rest there is.' : sr.games.length === 5 ? 'Over in five. A few days off for his legs.' : sr.games.length === 7 ? 'All seven games. Not much rest before the next one.' : 'Six games, then a short break.'}</p>
      </div>
      <div className="card po-next">
        <p className="kicker">Next: {ROUND_NAMES[sr.round + 1]}</p>
        <h3>{teamLabel(next, game.idx)}</h3>
        <NextStars game={game} />
        <RunLine game={game} />
      </div>
      <StickyAction>
        <button className="primary wide" onClick={onNext}>
          On to the {ROUND_NAMES[sr.round + 1]}
        </button>
      </StickyAction>
    </>
  );
}

/** The next opponent's stars: what the next series will show once it opens. */
function NextStars({ game }: { game: GameState }) {
  const ahead = nextGame(game);
  const stars = oppStars(ahead);
  const home = homeGame(ahead.post!.series);
  return (
    <p>
      {stars.length ? stars.map((x) => x.name).join(', ') : 'No stars. They win as a team.'}
      {game.idx !== BUBBLE && (home ? '. You have home court.' : '. They have home court.')}
    </p>
  );
}

function Ending({ game, onDone }: { game: GameState; onDone: () => void }) {
  const post = game.post!;
  const sr = post.series;
  const won = post.champion === game.teamId;
  const wear = extraWear(post);
  const titles = game.history.filter((h) => h.playoff === 5).length + (won ? 1 : 0);
  const opp = teamLabel(sr.opp, game.idx);
  return (
    <>
      <div className={`card po-end ${won ? 'won' : 'lost'}`}>
        <p className="kicker">{seasonLabel(game.idx)}</p>
        {won && <BigTrophy idx={game.idx} />}
        <h2 tabIndex={-1} data-moment>
          {won ? 'Champions' : sr.round === 3 ? 'One step short' : 'The season is over'}
        </h2>
        <p className="po-story">
          {won
            ? titles === 1
              ? `${opp} beaten ${wins(sr)}-${losses(sr)}. His first title.`
              : `${opp} beaten ${wins(sr)}-${losses(sr)}. That is title number ${titles}.`
            : `${opp} won the ${['first-round series', 'second-round series', 'conference finals', 'Finals'][sr.round]} ${losses(sr)}-${wins(sr)}.`}
        </p>
        <SeriesList series={post.done} idx={game.idx} />
        <RunLine game={game} />
        {!won && sr.round < 3 && <p className="note">{teamLabel(post.champion, game.idx)} won the title.</p>}
        {wear > 0 && (
          <p className="note">
            {post.heavy} all-out nights took {wear} off his body.
          </p>
        )}
      </div>
      <StickyAction>
        <button className="primary wide" onClick={onDone}>
          See the season review
        </button>
      </StickyAction>
    </>
  );
}

/** His series, one line each: the round, the opponent, the result. */
export function SeriesList({ series, idx }: { series: SeriesResult[]; idx: number }) {
  return (
    <ul className="po-run">
      {series.map((d) => (
        <li key={d.round}>
          <span>{cap(ROUND_NAMES[d.round])}</span>
          <span>{teamLabel(d.opp, idx)}</span>
          <b className={d.w === 4 ? 'won' : 'lost'}>
            {d.w === 4 ? 'Won' : 'Lost'} {d.w}-{d.l}
          </b>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// The rest of the bracket
// ---------------------------------------------------------------------------

function tieWords(t: TieView, idx: number): string {
  const [a, b] = [teamLabel(t.a, idx), teamLabel(t.b, idx)];
  if (t.over) return t.aw > t.bw ? `${a} beat ${b} ${t.aw}-${t.bw}` : `${b} beat ${a} ${t.bw}-${t.aw}`;
  if (t.aw + t.bw === 0) return `${a} against ${b}`;
  return t.aw === t.bw ? `${a} and ${b} level at ${t.aw}-${t.bw}` : t.aw > t.bw ? `${a} up ${t.aw}-${t.bw} on ${b}` : `${b} up ${t.bw}-${t.aw} on ${a}`;
}

function Around({ game }: { game: GameState }) {
  const rounds = [...bracketView(game)].reverse();
  const left = rounds[0].ties.filter((t) => !t.over).length;
  return (
    <Fold id="playoffs.around" title="Around the playoffs" openWide={false} className="card po-around" summary={left ? `${left} series still going in the ${ROUND_NAMES[rounds[0].round]}` : undefined}>
      {rounds.map((r) => (
        <div key={r.round}>
          <h5>{cap(ROUND_NAMES[r.round])}</h5>
          <ul>
            {r.ties.map((t) => (
              <li key={t.a} className={t.you ? 'you' : ''}>
                {tieWords(t, game.idx)}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Fold>
  );
}
