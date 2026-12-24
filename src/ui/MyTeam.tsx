import { useEffect, useState } from 'react';
import { chipCount } from '../game/prices';
import { TYPICAL_DEPTH, WINS_PER_POINT, benchAge, sortBench, trendOf } from '../game/bench';
import { benchSummary } from '../game/benchstats';
import { FIRST_YEAR, TEAMS, teamLabel } from '../game/data';
import { extend, faStatus } from '../game/freeagency';
import { conferenceRivals, contractYearsLeft, MAX_COSTARS, prospectValue } from '../game/league';
import { changeBetween, changeLine, winsWord, type Goal } from '../game/plan';
import { ageOf, describeStar } from '../game/players';
import { starWins } from '../game/quickdeals';
import { floorFits } from '../game/rotation';
import { STAR_BY_ID, starTrend, starValue } from '../game/stars';
import { expiringCostars, extensionCost } from '../game/trades';
import type { GameState } from '../game/types';
import { BenchCard } from './Bench';
import { Flash, Fold } from './kit';
import { useNavView } from './nav';
import { Rotation, RotationHowTo } from './Rotation';
import { Ask, bits } from './simple';

type View = { kind: 'home' } | { kind: 'bench'; id: string };
const HOME: View = { kind: 'home' };

interface Props {
  game: GameState;
  goal: Goal;
  onChange: (next: GameState) => void;
  openPlayers: () => void;
  openDesk: () => void;
}

/** How a co-star plays with LeBron and the rest, in two words. */
export const fitWord = (mult: number): string => (mult >= 1.05 ? 'Great fit' : mult >= 0.95 ? 'Good fit' : 'Awkward fit');

const TREND: Record<string, string> = { Rising: 'getting better', Prime: 'at his best', Fading: 'fading' };
const wins = (n: number) => winsWord(n).replace('Same', 'No wins');
const live = (s: GameState) => s.phase === 'offseason' || s.phase === 'midseason';

export function MyTeam(props: Props) {
  const nav = useNavView<View>('team', HOME, (v) => (v.kind === 'bench' ? `bench:${v.id}` : v.kind));
  if (nav.view.kind === 'bench') return <BenchCard game={props.game} id={nav.view.id} side="view" back={nav.back} openDesk={live(props.game) ? props.openDesk : undefined} />;
  return <Home {...props} openBench={(id) => nav.push({ kind: 'bench', id }, `b:${id}`)} />;
}

function Home({ game, goal, onChange, openPlayers, openBench }: Props & { openBench: (id: string) => void }) {
  const [asking, setAsking] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => setAsking(null), [game]);
  const idx = game.idx;
  const adds = starWins(game);
  const fits = floorFits(game);
  const stars = [...game.costars].sort((a, b) => adds[b.id] - adds[a.id]);
  const ending = live(game) ? expiringCostars(game) : [];
  const bench = benchSummary(game);
  const players = sortBench(game.bench ?? [], idx);
  const conf = TEAMS[game.teamId].conf;
  const rivals = conferenceRivals(game, conf).slice(0, 4);
  const others = conferenceRivals(game, conf === 'E' ? 'W' : 'E').slice(0, 3);
  const summer = faStatus(game).open;

  return (
    <>
      <div className="card">
        <h2>My team</h2>
        <Flash msg={flash} />
        <ul className="team">
          {stars.map((c) => {
            const st = STAR_BY_ID[c.id];
            const n = contractYearsLeft(game, c.id, idx);
            const cost = extensionCost(game, c.id);
            const r = asking === c.id ? extend(game, c.id) : null;
            return (
              <li key={c.id}>
                <div className="team-row">
                  <span>
                    <b>{st.name}</b>
                    <small>
                      {fitWord(fits[c.id]?.mult ?? 1)}. {ageOf(describeStar(c.id), idx)} years old, {TREND[starTrend(st, idx)] ?? starTrend(st, idx).toLowerCase()}.
                    </small>
                    <small>{n < 1 ? 'His contract is up.' : n === 1 ? 'Last year of his contract.' : `${n} years left on his contract.`}</small>
                  </span>
                  <span className="team-wins">{wins(adds[c.id])}</span>
                </div>
                {ending.includes(c.id) && (
                  <div className="row-btns">
                    <button className="small" disabled={cost > game.assets} onClick={() => setAsking(c.id)}>
                      New contract now: {chipCount(cost)}
                    </button>
                    {cost > game.assets && <small>You are {chipCount(cost - Math.round(game.assets))} short.</small>}
                  </div>
                )}
                {r?.ok && (
                  <Ask
                    title={`Give ${st.name} a new contract?`}
                    note={`It costs less now than ${summer ? 'next summer' : 'in the summer'}, and he cannot walk away.`}
                    effects={bits(changeBetween(game, r.state), goal)}
                    yes={`Yes: ${chipCount(cost)}`}
                    onNo={() => setAsking(null)}
                    onYes={() => {
                      const line = changeLine(changeBetween(game, r.state), goal);
                      setFlash(`${st.name} signs a new contract. ${line ? `${line}.` : ''}`.trim());
                      onChange(r.state);
                    }}
                  />
                )}
              </li>
            );
          })}
          {stars.length === 0 && (
            <li>
              <p className="note">No co-stars yet. LeBron is on his own.</p>
            </li>
          )}
          <li>
            <div className="team-row">
              <span>
                <b>Bench</b>
                <small>
                  {bench.word}: {bench.players} {bench.players === 1 ? 'player' : 'players'}. A normal bench adds about {Math.round(TYPICAL_DEPTH * WINS_PER_POINT)} wins.
                </small>
              </span>
              <span className="team-wins">{wins(bench.wins)}</span>
            </div>
          </li>
        </ul>
        {live(game) && (
          <button className="primary alt wide" onClick={openPlayers}>
            Get players
            {stars.length < MAX_COSTARS && <small>{MAX_COSTARS - stars.length === 1 ? 'Room for one more co-star' : `Room for ${MAX_COSTARS - stars.length} more co-stars`}</small>}
          </button>
        )}
      </div>

      <Fold id="team.bench" className="card" level={3} openWide={false} title="Bench players" summary={players.length ? `${players.length} players` : 'Nobody'}>
        <ul className="team tap">
          {players.map((p) => (
            <li key={p.id}>
              <button className="team-row" data-nav={`b:${p.id}`} onClick={() => openBench(p.id)}>
                <span>
                  <b>{p.archetype}</b>
                  <small>
                    {benchAge(p, idx)} years old, {TREND[trendOf(p, idx)]}
                  </small>
                </span>
                <span className="team-wins">{wins(p.value * WINS_PER_POINT)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Fold>

      {!!game.prospects?.length && (
        <Fold id="team.young" className="card" level={3} openWide={false} title="Young players" summary={`${game.prospects.length} you drafted`}>
          <ul className="team">
            {game.prospects.map((p) => (
              <li key={p.id}>
                <div className="team-row">
                  <span>
                    <b>{p.star ? STAR_BY_ID[p.star].name : p.name}</b>
                    <small>
                      {FIRST_YEAR + idx - (p.born ?? FIRST_YEAR)} years old, drafted in {FIRST_YEAR + p.drafted}
                    </small>
                  </span>
                  <span className="team-wins">{wins(prospectValue(p, idx) * WINS_PER_POINT)}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="note">They get better every year. The best of them become co-stars.</p>
        </Fold>
      )}

      <Fold id="team.rotation" className="card" level={3} openWide={false} lazy title="Roles and rotation" summary="Who starts, who finishes games, playoff minutes">
        <Rotation game={game} onChange={onChange} />
        <RotationHowTo />
      </Fold>

      <Fold id="team.league" className="card" level={3} openWide={false} title="Around the league" summary={rivals[0] ? `Best in the ${conf === 'E' ? 'East' : 'West'}: ${teamLabel(rivals[0].teamId, idx)}` : ''}>
        <Rivals title={conf === 'E' ? 'East' : 'West'} list={rivals} idx={idx} />
        <Rivals title={conf === 'E' ? 'West' : 'East'} list={others} idx={idx} />
      </Fold>
    </>
  );
}

function Rivals({ title, list, idx }: { title: string; list: ReturnType<typeof conferenceRivals>; idx: number }) {
  return (
    <div className="rivals">
      <p className="kicker">{title}</p>
      <ol>
        {list.map((r) => (
          <li key={r.teamId}>
            <b>{teamLabel(r.teamId, idx)}</b>
            <small>{r.stars.filter((id) => starValue(STAR_BY_ID[id], idx) >= 6).map((id) => STAR_BY_ID[id].name).join(', ') || 'No stars'}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}
