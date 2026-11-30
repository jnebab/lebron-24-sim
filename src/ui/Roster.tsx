import { TEAMS, teamLabel } from '../game/data';
import { MAX_COSTARS, YOUTH_SHARE, conferenceRivals, contractOf, contractYearsLeft, rosterFits, youthAt } from '../game/league';
import { TIER_LABEL } from '../game/players';
import { ProspectList } from './DraftRoom';
import { STAR_BY_ID, starTrend, starValue } from '../game/stars';
import type { GameState } from '../game/types';
import { Rotation, RotationHowTo } from './Rotation';
import { Fold } from './kit';
import { BenchCard, BenchSection } from './Bench';
import { useNavView } from './nav';

type View = { kind: 'home' } | { kind: 'bench'; id: string };
const HOME: View = { kind: 'home' };
import { Hint } from './Hint';
import { Term } from './Term';

export function Roster({ game, onChange, onOpenDesk }: { game: GameState; onChange: (next: GameState) => void; onOpenDesk?: () => void }) {
  const nav = useNavView<View>('roster', HOME, (v) => (v.kind === 'bench' ? `bench:${v.id}` : v.kind));
  if (nav.view.kind === 'bench') return <BenchCard game={game} id={nav.view.id} side="view" back={nav.back} openDesk={onOpenDesk} />;
  return <RosterHome game={game} onChange={onChange} onOpenDesk={onOpenDesk} openBench={(id) => nav.push({ kind: 'bench', id }, `b:${id}`)} />;
}

function RosterHome({ game, onChange, onOpenDesk, openBench }: { game: GameState; onChange: (next: GameState) => void; onOpenDesk?: () => void; openBench: (id: string) => void }) {
  const idx = game.idx;
  const fits = rosterFits(game.costars.map((c) => c.id), idx);
  const conf = TEAMS[game.teamId].conf;
  const stars = game.costars.map((c) => ({ c, st: STAR_BY_ID[c.id] })).sort((a, b) => starValue(b.st, idx) - starValue(a.st, idx));
  const rivals = conferenceRivals(game, conf).slice(0, 4);
  const other = conferenceRivals(game, conf === 'E' ? 'W' : 'E').slice(0, 3);

  return (
    <section>
      <div className="card">
        <h2>The roster</h2>
        <Hint id="roster">Your co-stars, their roles and minutes. Check the rotation below first, then open the Trade Desk if the cast looks thin.</Hint>
        <p className="note">
          <Term id="cast" value={game.cast}>
            Supporting cast
          </Term>{' '}
          {game.cast}: role players, the prospects you drafted, and what each co-star adds this season, his value times how well he fits beside LeBron. Stars rise into their prime,
          hold it, then fade; contracts and age wear the role players down every summer.
        </p>
        <h3>
          <Term id="costar">Co-stars</Term> <span className="count">{stars.length} of {MAX_COSTARS}</span>
        </h3>
        {stars.length === 0 ? (
          <p>No named stars beside him. The Trade Desk is open every summer and at the deadline.</p>
        ) : (
          <ul className="roster">
            {stars.map(({ c, st }, row) => {
              const trend = starTrend(st, idx);
              return (
                <li key={c.id}>
                  <span className="who">
                    <b>{st.name}</b>
                    <small>
                      {st.pos} · with him since {2003 + c.since} · {TIER_LABEL[contractOf(game, c.id, idx).tier]}
                      {contractOf(game, c.id, idx).rookie ? ' (rookie scale)' : ''}, {contractYearsLeft(game, c.id, idx) === 1 ? 'final year of his deal' : `${contractYearsLeft(game, c.id, idx)} years left`}
                    </small>
                  </span>
                  <span className="val">
                    <b>+{(starValue(st, idx) * fits[c.id].mult).toFixed(1)}</b>
                    <small>
                      {row === 0 ? <Term id="value">{starValue(st, idx)}</Term> : starValue(st, idx)} × {row === 0 ? <Term id="fit" value={fits[c.id].mult}>fit</Term> : 'fit'} {fits[c.id].mult.toFixed(2)}
                    </small>
                    <small className={`trend ${trend.toLowerCase()}`}>{trend}</small>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <BenchSection game={game} open={openBench} />
        <Fold
          id="roster.prospects"
          className="sec"
          level={3}
          title="Prospects in development"
          summary={game.prospects?.length ? `${game.prospects.length} ${game.prospects.length === 1 ? 'player' : 'players'} · +${youthAt(game, idx).toFixed(1)} to the cast` : 'Nobody yet'}
        >
          {game.prospects?.length ? (
            <>
              <ProspectList game={game} />
              <p className="note">Players you drafted add {Math.round(YOUTH_SHARE * 100)}% of their value while on their deals (rookies play behind the rotation), on top of the bench. A drafted star joins the co-stars once he is good enough and a slot is free; anyone else who signs his second deal graduates to the bench as a role player. Prospects cannot be included in trade offers.</p>
            </>
          ) : (
            <p className="note">Nobody yet. The draft room opens every summer from 2004.</p>
          )}
        </Fold>
      </div>

      <Rotation game={game} onChange={onChange} />
      <RotationHowTo />

      {onOpenDesk && (
        <button className="primary wide" onClick={onOpenDesk}>
          Open the Trade Desk
          <small>Scouting cards, the market, offers and what the roster lacks</small>
        </button>
      )}

      <Fold id="roster.league" className="card" level={3} title="Around the league" summary={rivals.length ? `Top in the ${conf === 'E' ? 'East' : 'West'}: ${teamLabel(rivals[0].teamId, idx)}` : ''}>
        <p className="note">The strongest rivals this season, built from where each star plays in your timeline.</p>
        <RivalList title={conf === 'E' ? 'East' : 'West'} rivals={rivals} idx={idx} />
        <RivalList title={conf === 'E' ? 'West' : 'East'} rivals={other} idx={idx} />
      </Fold>
    </section>
  );
}

function RivalList({ title, rivals, idx }: { title: string; rivals: ReturnType<typeof conferenceRivals>; idx: number }) {
  return (
    <div className="rivals">
      <p className="kicker">{title}</p>
      <ol>
        {rivals.map((r) => (
          <li key={r.teamId}>
            <b>{teamLabel(r.teamId, idx)}</b>
            <small>{r.stars.filter((id) => starValue(STAR_BY_ID[id], idx) >= 6).map((id) => STAR_BY_ID[id].name).join(', ') || 'No stars; depth and coaching'}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}
