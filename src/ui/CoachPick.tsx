import { useMemo, useState } from 'react';
import { chipCount } from '../game/prices';
import { candidates, changeCost, coachLine, coachWords, hireCoach, hotSeat, lebronOpinion, staffStatus, staffWindow, yearsLeft } from '../game/coach';
import { changeBetween, changeLine, winsWord, type Goal } from '../game/plan';
import type { Coach, GameState } from '../game/types';
import { BackButton, Flash, StickyAction } from './kit';
import { useNavView } from './nav';
import { Bits, ChipsTerm, bits } from './simple';

type View = { kind: 'home' } | { kind: 'cand'; id: string };
const HOME: View = { kind: 'home' };

interface Props {
  game: GameState;
  goal: Goal;
  onChange: (next: GameState) => void;
  /** The full report on the coach you have, or on a candidate */
  openReport: (id?: string) => void;
}

/** The head coach in plain words: who you have, who you could have, and what each one changes. */
export function CoachPick({ game, goal, onChange, openReport }: Props) {
  const nav = useNavView<View>('pick', HOME, (v) => (v.kind === 'cand' ? `cand:${v.id}` : v.kind));
  const [flash, setFlash] = useState<string | null>(null);
  const st = staffStatus(game);
  const window_ = staffWindow(game);
  const list = useMemo(
    () =>
      (window_ ? candidates(game) : [])
        .map((c) => {
          // What hiring him does: affordable or not, the effect is the same.
          const r = st.open ? hireCoach({ ...game, assets: 100 }, c.id) : null;
          return { c, cost: changeCost(game, c).assets, change: r?.ok ? { ...changeBetween({ ...game, assets: 100 }, r.state) } : null, op: lebronOpinion(game, c) };
        })
        .sort((a, b) => (b.change?.reach[goal] ?? 0) - (a.change?.reach[goal] ?? 0) || (b.change?.wins ?? 0) - (a.change?.wins ?? 0)),
    [game, goal, window_, st.open],
  );
  const v = nav.view;
  const x = v.kind === 'cand' ? list.find((p) => p.c.id === v.id) : undefined;
  const c = game.coach;
  const hot = hotSeat(game);
  const left = yearsLeft(game, c);

  if (x) {
    const short = x.cost - Math.round(game.assets);
    return (
      <div className="card">
        <BackButton onClick={nav.back}>All coaches</BackButton>
        <h2 className="p-name">{coachWords(x.c.archetype).who}</h2>
        <p className="note">{about(x.c)}</p>
        <p>{style(x.c)}</p>
        {x.change && <Bits list={bits(x.change, goal)} none="The team stays about the same" />}
        <p>
          LeBron: <b>{x.op.label}</b>. {x.op.reasons[0]}.
        </p>
        <button className="link" data-nav={`full:${x.c.id}`} onClick={() => openReport(x.c.id)}>
          Full report on him
        </button>
        <StickyAction>
          <button
            className="primary wide"
            disabled={!st.open || short > 0}
            onClick={() => {
              const r = hireCoach(game, x.c.id);
              if (r.ok) {
                const line = changeLine(changeBetween(game, r.state), goal);
                setFlash(`Hired. ${coachLine(x.c.archetype)} ${line ? `${line}.` : ''}`.trim());
                onChange(r.state);
              } else setFlash(r.message);
              nav.reset(HOME, true);
            }}
          >
            Hire him: {chipCount(x.cost)}
            {(!st.open || short > 0) && <small>{st.open ? `You are ${chipCount(short)} short` : st.reason}</small>}
          </button>
        </StickyAction>
      </div>
    );
  }

  return (
    <>
      <div className="card">
        <p className="kicker">Your coach</p>
        <h2>{coachWords(c.archetype).who}</h2>
        <Flash msg={flash} />
        <p className="note">
          {about(c)} {left > 0 ? `${left} ${left === 1 ? 'year' : 'years'} left on his contract.` : 'His contract ends this season.'}
        </p>
        <p>{style(c)}</p>
        <p>
          LeBron and him: <b>{c.rapport >= 65 ? 'close' : c.rapport >= 40 ? 'fine' : 'cold'}</b>.
        </p>
        {hot.hot && (
          <p className="flash warn" role="status">
            {hot.why}
            {game.phase === 'offseason' ? ' Keeping him costs you with the owner.' : ''}
          </p>
        )}
        <button className="link" data-nav="full" onClick={() => openReport()}>
          Full report on him
        </button>
      </div>

      <div className="card">
        <h3>Coaches you could hire</h3>
        {!window_ ? (
          <p className="note">You can change coach in the summer and at the trade deadline.</p>
        ) : (
          <>
            <p className="note">
              {st.open ? (
                <>
                  One change {game.phase === 'offseason' ? 'a summer' : 'at the deadline'}. The price is in <ChipsTerm /> and includes paying off the old coach.
                </>
              ) : (
                st.reason
              )}
            </p>
            <ul className="plist">
              {list.map((p) => (
                <li key={p.c.id}>
                  <button className={p.cost > game.assets ? 'cant' : ''} data-nav={`c:${p.c.id}`} onClick={() => nav.push({ kind: 'cand', id: p.c.id }, `c:${p.c.id}`)}>
                    <span className="p-who">
                      <b>{coachWords(p.c.archetype).who}</b>
                      <small>{style(p.c)}</small>
                      <small className="p-cost">
                        {chipCount(p.cost)}. LeBron: {p.op.label.toLowerCase()}.
                      </small>
                    </span>
                    {p.change && <span className={`p-wins ${p.change.wins > 0.15 ? 'up' : p.change.wins < -0.15 ? 'down' : ''}`}>{p.change.reach[goal] ? `${p.change.reach[goal] > 0 ? '+' : '−'}${Math.abs(p.change.reach[goal])}%` : winsWord(p.change.wins).replace('Same', 'No change')}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}

/** How he plays, for someone who does not follow basketball closely: "Plays fast, lots of threes. Best with good shooters." */
function style(c: Coach): string {
  const w = coachWords(c.archetype);
  return [w.style && `${w.style}.`, w.needs].filter(Boolean).join(' ');
}

const about = (c: Coach) => `A ${c.age}-year-old ${c.background.replace(/^an? /, '')}.`;
