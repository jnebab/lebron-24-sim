import { useMemo, useState } from 'react';
import { chipCount } from '../game/prices';
import { teamLabel } from '../game/data';
import { MAX_COSTARS, contractYearsLeft, onRoster } from '../game/league';
import { GOAL_CHANCE, changeBetween, changeLine, outcome, points, winsBetween, winsWord, type Goal } from '../game/plan';
import { applyReady, bringsLine, rankedNow, readyDeals, targets, type ReadyDeal, type Row, type Target } from '../game/quickdeals';
import { STAR_BY_ID } from '../game/stars';
import { windowStatus } from '../game/trades';
import type { GameState } from '../game/types';
import { useListNow } from './ahead';
import { BackButton, Flash, StickyAction } from './kit';
import { useNavView } from './nav';
import { Bits, ChipsTerm, bits, type Bit } from './simple';

type View = { kind: 'home' } | { kind: 'card'; id: string } | { kind: 'deal'; id: string; deal: string };
const HOME: View = { kind: 'home' };
const keyOf = (v: View) => (v.kind === 'home' ? 'home' : v.kind === 'card' ? `card:${v.id}` : `deal:${v.id}`);

interface Props {
  game: GameState;
  goal: Goal;
  onChange: (next: GameState) => void;
  /** Open on this player (the star LeBron asked for) */
  focus?: string | null;
  /** The detailed desk on this player: the offer builder, or his full report */
  openDesk: (what: 'offer' | 'card', t: Target) => void;
}

const PAGE = 20;
const POSITION: Record<string, string> = { PG: 'Point guard', SG: 'Shooting guard', SF: 'Small forward', PF: 'Power forward', C: 'Center' };

/** Everyone you could add, in one list, with ready-made deals for each. */
export function GetPlayers({ game, goal, onChange, focus, openDesk }: Props) {
  const nav = useNavView<View>('get', HOME, keyOf, focus ? { kind: 'card', id: focus } : undefined);
  const [flash, setFlash] = useState<string | null>(null);
  const v = nav.view;
  const t = v.kind === 'home' ? undefined : targets(game).find((x) => x.id === v.id);

  if (v.kind !== 'home' && !t) {
    const name = STAR_BY_ID[v.id]?.name ?? 'He';
    return (
      <section className="get">
        <div className="card">
          <BackButton onClick={nav.back}>All players</BackButton>
          <p>{onRoster(game, v.id) ? `${name} is on your team now.` : `${name} is not available any more.`}</p>
        </div>
      </section>
    );
  }
  if (t && v.kind === 'card') return <Card game={game} goal={goal} t={t} back={nav.back} open={(d) => nav.push({ kind: 'deal', id: t.id, deal: d.id }, `d:${d.id}`)} openDesk={openDesk} />;
  if (t && v.kind === 'deal') {
    return (
      <Confirm
        game={game}
        goal={goal}
        t={t}
        id={v.deal}
        back={nav.back}
        yes={(d) => {
          const r = applyReady(game, d);
          const line = r.ok ? changeLine(changeBetween(game, r.state), goal) : '';
          setFlash([r.message, line ? `${line}.` : ''].filter(Boolean).join(' '));
          if (r.ok) onChange(r.state);
          nav.reset(HOME, true);
        }}
      />
    );
  }
  return <List game={game} goal={goal} flash={flash} open={(x) => nav.push({ kind: 'card', id: x.id }, `p:${x.id}`)} />;
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

/** The list's settings last while you look around, not between visits to the game. */
let way: 'all' | 'trade' | 'sign' = 'all';
let afford = true;

/**
 * What a player does, in one figure: the change in the number the Season tab is watching, with
 * the first deal on his card, or in wins when that number does not move. Out of reach: a rough
 * count in wins. Rounded the way his card rounds it, so the list and the card always agree.
 */
function doesIt({ t, deal, chance }: Row, now: number): Bit {
  if (chance) return { text: `${chance > 0 ? '+' : '−'}${Math.abs(chance)}%`, good: chance > 0 };
  const n = deal ? winsBetween(deal.before.wins, deal.after.wins) : winsBetween(now, now + t.wins);
  return { text: winsWord(n).replace('Same', 'No change'), good: Math.abs(n) > 0.15 ? n > 0 : null };
}

function List({ game, goal, flash, open }: { game: GameState; goal: Goal; flash: string | null; open: (t: Target) => void }) {
  const [, redraw] = useState(0);
  const [max, setMax] = useState(PAGE);
  const set = (f: () => void) => {
    f();
    setMax(PAGE);
    redraw((n) => n + 1);
  };
  const live = game.phase === 'offseason' || game.phase === 'midseason';
  const win = windowStatus(game);
  const summer = game.phase === 'offseason';
  const all = rankedNow(game, goal);
  useListNow(game, goal, () => redraw((n) => n + 1));
  const rows = (all ?? []).filter(({ t }) => (way === 'all' || t.way === way) && (!afford || t.can));
  const full = game.costars.length >= MAX_COSTARS;
  const now = live ? outcome(game).wins : 0;

  return (
    <section className="get">
      <div className="card">
        <div className="desk-title">
          <h2>Get players</h2>
          <span className="have">
            <b>{Math.round(game.assets)}</b> <ChipsTerm />
          </span>
        </div>
        <Flash msg={flash} />
        {!live ? (
          <p className="note">You can add players in the summer and at the trade deadline.</p>
        ) : (
          <>
            {win.open ? (
              <p className="note">
                {win.left === 1 ? 'One trade' : `${win.left} trades`} left this {summer ? 'summer' : 'deadline'}.{full ? ' You have three co-stars, so a new one replaces one of them.' : ''}
              </p>
            ) : (
              <p className="note">{summer && game.inbox.some((i) => !i.resolved) && win.left > 0 ? 'Answer the message on the Season tab first.' : 'You have made all your trades for now.'}</p>
            )}
            {summer && (
              <div className="seg" role="group" aria-label="Show">
                {(['all', 'trade', 'sign'] as const).map((w) => (
                  <button key={w} className={way === w ? 'on' : ''} aria-pressed={way === w} onClick={() => set(() => (way = w))}>
                    {w === 'all' ? 'All' : w === 'trade' ? 'Trade' : 'Sign'}
                  </button>
                ))}
              </div>
            )}
            <button className="switch" role="switch" aria-checked={afford} onClick={() => set(() => (afford = !afford))}>
              <span>Only players I can get</span>
              <i aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {live && (
        <div className="card">
          {!all && (
            <p className="note soon" role="status">
              Asking around the league…
            </p>
          )}
          {all && rows.length === 0 && <p className="note">Nobody right now. {afford ? 'Turn off “Only players I can get” to see who is out of reach and why.' : ''}</p>}
          {rows.length > 0 && <p className="note">On the right: what he does to your {goal ? lower(GOAL_CHANCE[goal]) : 'wins'}.</p>}
          <ul className="plist">
            {rows.slice(0, max).map((r) => ({ t: r.t, does: doesIt(r, now) })).map(({ t, does }) => (
              <li key={t.id}>
                <button className={t.can ? '' : 'cant'} data-nav={`p:${t.id}`} onClick={() => open(t)}>
                  <span className="p-who">
                    <b>{t.name}</b>
                    <small>
                      {t.kind === 'bench' ? `Bench ${(POSITION[t.pos] ?? t.pos).toLowerCase()}` : (POSITION[t.pos] ?? t.pos)}, {t.age}
                      {t.teamId ? `, ${teamLabel(t.teamId, game.idx)}` : ''}
                    </small>
                    <small className="p-cost">{t.can ? `${t.way === 'trade' ? 'Trade' : 'Sign'}: ${t.cost}` : t.why}</small>
                  </span>
                  <span className={`p-wins ${does.good === null ? '' : does.good ? 'up' : 'down'}`}>{does.text}</span>
                </button>
              </li>
            ))}
          </ul>
          {rows.length > max && (
            <button className="primary alt wide" onClick={() => setMax(max + PAGE)}>
              Show more ({rows.length - max})
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// One player: what he brings, the team with him, and the ready-made deals
// ---------------------------------------------------------------------------

const lower = (t: string) => t[0].toLowerCase() + t.slice(1);

const pct = (x: number) => `${points(x)}%`;

function contractLine(game: GameState, t: Target): string {
  if (t.kind === 'bench') return 'A bench player.';
  if (t.way === 'sign') return 'His contract is over: he can sign with anyone.';
  const n = contractYearsLeft(game, t.id, game.idx);
  return n <= 1 ? 'Last year of his contract.' : `${n} years left on his contract.`;
}

function NowThen({ d, goal }: { d: ReadyDeal; goal: Goal }) {
  const cls = (a: number, b: number) => (b > a ? 'up' : b < a ? 'down' : '');
  const g = goal || 1;
  return (
    <table className="nowthen">
      <thead>
        <tr>
          <th />
          <th scope="col">Now</th>
          <th scope="col">With him</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Wins</th>
          <td>{Math.round(d.before.wins)}</td>
          <td className={cls(Math.round(d.before.wins), Math.round(d.after.wins))}>{Math.round(d.after.wins)}</td>
        </tr>
        <tr>
          <th scope="row">{GOAL_CHANCE[g]}</th>
          <td>{pct(d.before.reach[g])}</td>
          <td className={cls(points(d.before.reach[g]), points(d.after.reach[g]))}>{pct(d.after.reach[g])}</td>
        </tr>
        {goal !== 5 && goal !== 0 && (
          <tr>
            <th scope="row">{GOAL_CHANCE[5]}</th>
            <td>{pct(d.before.title)}</td>
            <td className={cls(points(d.before.title), points(d.after.title))}>{pct(d.after.title)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

const dealBits = (d: ReadyDeal, goal: Goal, chips = true) =>
  bits({ reach: d.after.reach.map((x, k) => points(x) - points(d.before.reach[k])), wins: winsBetween(d.before.wins, d.after.wins), chips: chips ? -d.chips : 0, trust: d.trust, owner: d.owner }, goal);

function Card({ game, goal, t, back, open, openDesk }: { game: GameState; goal: Goal; t: Target; back: () => void; open: (d: ReadyDeal) => void; openDesk: Props['openDesk'] }) {
  const deals = useMemo(() => readyDeals(game, t.id), [game, t.id]);
  const ok = deals.filter((d) => d.ok);
  const best = ok[0] ?? deals[0];
  const star = t.kind === 'star';
  return (
    <section className="get">
      <div className="card">
        <BackButton onClick={back}>All players</BackButton>
        <div>
          <h2 className="p-name">{t.name}</h2>
          <p className="note">
            {POSITION[t.pos] ?? t.pos}, {t.age} years old{t.teamId ? `, ${teamLabel(t.teamId, game.idx)}` : ''}. {contractLine(game, t)}
          </p>
        </div>
        {star && <p>{bringsLine(t.id, game.idx)}</p>}
        {best && <NowThen d={best} goal={goal} />}
      </div>

      <div className="card">
        <h3>{ok.length ? (t.way === 'sign' ? 'Offers you can make' : ok.length > 1 ? 'Deals they accept' : 'The deal they accept') : 'You cannot get him yet'}</h3>
        {!ok.length && <p>{deals[0]?.missing ?? t.why}</p>}
        <ul className="dlist">
          {deals.map((d) => (
            <li key={d.id}>
              <button disabled={!d.ok} data-nav={`d:${d.id}`} onClick={() => open(d)}>
                <b>{d.label}</b>
                {t.way === 'sign' && star && (
                  <span className="d-chance">
                    {pct(d.chance)} chance he says yes, {chipCount(d.chips)} if he does
                  </span>
                )}
                <Bits list={dealBits(d, goal, false)} none="The team stays about the same" />
                <small>
                  {!d.ok && 'The closest deal. '}
                  {d.chipsLeft < 0 ? `You have ${chipCount(Math.round(game.assets))}.` : `${chipCount(d.chipsLeft)} left after it.`}
                </small>
              </button>
            </li>
          ))}
        </ul>
        {star && (
          <div className="row-btns two">
            <button className="primary alt" onClick={() => openDesk('offer', t)} data-nav={`o:${t.id}`}>
              Build my own offer
            </button>
            <button className="primary alt" onClick={() => openDesk('card', t)} data-nav={`r:${t.id}`}>
              Full scouting report
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function Confirm({ game, goal, t, id, back, yes }: { game: GameState; goal: Goal; t: Target; id: string; back: () => void; yes: (d: ReadyDeal) => void }) {
  const d = useMemo(() => readyDeals(game, t.id).find((x) => x.id === id), [game, t.id, id]);
  if (!d) {
    return (
      <section className="get">
        <div className="card">
          <BackButton onClick={back}>{t.name}</BackButton>
          <p>That deal is gone.</p>
        </div>
      </section>
    );
  }
  const sign = t.way === 'sign';
  const risky = sign && t.kind === 'star';
  return (
    <section className="get">
      <div className="card">
        <BackButton onClick={back}>{t.name}</BackButton>
        <h2 className="p-name">{sign ? `Sign ${t.name}?` : `Trade for ${t.name}?`}</h2>
        <p>
          You give: <b>{d.trade && (d.trade.give.length || d.trade.bench?.length) ? [d.out, d.chips > 0 ? chipCount(d.chips) : ''].filter(Boolean).join(' and ') : chipCount(d.chips)}</b>.
          {d.chips < 0 && ` You also get ${chipCount(-d.chips)}.`}
        </p>
        {risky && (
          <p>
            He says yes <b>{Math.round(d.chance * 100)} times in 100</b>. If he says no, he signs somewhere else and you keep your chips.
          </p>
        )}
        <NowThen d={d} goal={goal} />
        <Bits list={dealBits(d, goal)} />
        <p className="note">{chipCount(d.chipsLeft)} left after it.</p>
        <StickyAction>
          <button className="primary wide" disabled={!d.ok} onClick={() => yes(d)}>
            {risky ? 'Make the offer' : sign ? 'Sign him' : 'Make the trade'}
            {!d.ok && <small>{d.missing}</small>}
          </button>
        </StickyAction>
      </div>
    </section>
  );
}
