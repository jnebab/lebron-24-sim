import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SEASONS, seasonLabel, teamName } from '../game/data';
import { advance, choose, newGame } from '../game/engine';
import { headline, outcome, points, startSeason, storyItems, type Goal } from '../game/plan';
import { readyDeals, type Target } from '../game/quickdeals';
import { market } from '../game/trades';
import { shelvable } from '../game/shelf';
import type { GameState } from '../game/types';
import { CAREER_VIEWS, Career, type CareerView } from './Career';
import { Coach } from './Coach';
import { CoachPick } from './CoachPick';
import { DraftRoom } from './DraftRoom';
import { Finale } from './Finale';
import { FreeAgency, type FaView } from './FreeAgency';
import { GetPlayers } from './GetPlayers';
import { Glossary } from './Glossary';
import { Header } from './Header';
import { Fold, Icon, Sheet, TopButton, type Exit } from './kit';
import { MyTeam } from './MyTeam';
import { popToRoot, unwindNav, useNavView } from './nav';
import { Owner } from './Owner';
import { reducedMotion } from './phone';
import { Plan } from './Plan';
import { Playoffs } from './Playoffs';
import { Recap } from './Recap';
import { useScenesSoon } from './Scene';
import { setGlossaryOpener } from './Term';
import { Title } from './Title';
import { TradeDesk, type DeskView } from './TradeDesk';
import { useSave } from './useSave';

type Tab = 'season' | 'players' | 'career';
type PlayersView = 'team' | 'get' | 'coach';
const PLAYERS_VIEWS: [PlayersView, string][] = [
  ['team', 'My team'],
  ['get', 'Get players'],
  ['coach', 'Coach'],
];

/** A detailed screen, opened over a simple one. Back returns to where it was opened. */
type Detail =
  | { screen: '' }
  | { screen: 'desk'; start?: DeskView }
  | { screen: 'fa'; start?: FaView }
  | { screen: 'draft' }
  | { screen: 'owner' }
  | { screen: 'coach'; start?: string };
const CLOSED: Detail = { screen: '' };
const DETAILS: [Exclude<Detail['screen'], ''>, string, string][] = [
  ['desk', 'Full trade desk', 'Every price, every team, your own offers'],
  ['draft', 'Draft room', 'The board, scouting reports, trading your pick'],
  ['fa', 'Free-agency board', 'The salary cap and every offer you can make'],
  ['owner', 'The owner', 'Negotiate your goal and your budget'],
];

const isLive = (s: GameState) => s.phase === 'offseason' || s.phase === 'midseason';

/** The number to watch stays the same through a window, unless a move puts it in the bag or puts something bigger within reach. */
function useGoal(game: GameState | null): Goal | null {
  const kept = useRef<{ key: string; goal: Goal }>({ key: '', goal: 5 });
  if (!game || !isLive(game)) return null;
  const key = `${game.career}:${game.idx}:${game.phase}:${game.teamId}`;
  const now = kept.current;
  if (now.key !== key) kept.current = { key, goal: headline(game) };
  else if (now.goal !== 5 && points(outcome(game).title) >= 5) now.goal = 5;
  else if (now.goal === 0 && points(outcome(game).reach[1]) >= 5) now.goal = headline(game);
  else if (now.goal > 0 && now.goal < 5 && points(outcome(game).reach[now.goal]) >= 97) now.goal = headline(game);
  return kept.current.goal;
}

export function App() {
  const { game, setGame, restart: endCareer, problem, problemRaw } = useSave();
  const [tab, setTab] = useState<Tab>('season');
  const [playersView, setPlayersView] = useState<PlayersView>('team');
  const [careerView, setCareerView] = useState<CareerView>('compare');
  const [focus, setFocus] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [more, setMore] = useState(false);
  /** The season whose playoffs he watched to the end */
  const [watched, setWatched] = useState('');
  const goal = useGoal(game);
  useScenesSoon();
  const memo = useRef(new Map<string, number>());
  const restore = useRef<number | null>(null);
  const screen = tab === 'players' ? `players:${playersView}` : tab === 'career' ? `career:${careerView}` : tab;

  // Two layers can sit over a tab, each a pushed view: a detailed screen, and the glossary over anything.
  const dt = useNavView<Detail>('detail', CLOSED, (v) => v.screen);
  const gl = useNavView<string>('glossary', '', (v) => v);
  const detail = dt.view;
  const glossOpen = gl.view !== '';
  useEffect(() => {
    setGlossaryOpener((id) => {
      setMore(false);
      if (gl.view) gl.replace(id || '*');
      else gl.push(id || '*');
    });
    return () => setGlossaryOpener(null);
  });

  // A reload that landed on a pushed card: start from the screen's root.
  useEffect(() => unwindNav(), []);

  // Each screen comes back where it was left.
  useLayoutEffect(() => {
    if (restore.current === null) return;
    window.scrollTo(0, restore.current);
    restore.current = null;
  }, [screen, game?.idx, game?.phase]);

  if (!game) return <Title onStart={(mode) => setGame(newGame(mode, Date.now() % 2147483647))} problem={problem} problemRaw={problemRaw} />;

  const closeLayers = () => {
    setMore(false);
    dt.clear();
    gl.clear();
    unwindNav();
  };

  /** Switch screens. `top`: a genuinely new screen, not a return to one. */
  const show = (t: Tab, v: { players?: PlayersView; career?: CareerView; focus?: string | null } = {}, top = false) => {
    const next = t === 'players' ? `players:${v.players ?? playersView}` : t === 'career' ? `career:${v.career ?? careerView}` : t;
    const covered = glossOpen || detail.screen !== '';
    if (next === screen && !top && !covered) {
      // Tapping the tab you are on: back to its root, then to the top (as iOS does).
      setMore(false);
      if (!popToRoot()) window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
      return;
    }
    if (!covered) memo.current.set(screen, window.scrollY);
    closeLayers();
    restore.current = top ? 0 : memo.current.get(next) ?? 0;
    if (next === screen) window.scrollTo(0, restore.current);
    setTab(t);
    setFocus(v.focus ?? null);
    if (v.players) setPlayersView(v.players);
    if (v.career) setCareerView(v.career);
  };

  const step = (next: GameState) => {
    setGame(next);
    setFocus(null);
    memo.current.clear();
    closeLayers();
    window.scrollTo({ top: 0 });
  };
  const openDetail = (d: Detail, opener?: string) => {
    setMore(false);
    dt.push(d, opener);
  };
  const openPlayers = (id?: string) => show('players', { players: 'get', focus: id ?? null }, true);

  /** The detailed desk for one player: the offer builder starts from the best ready-made deal. */
  const openDesk = (what: 'offer' | 'card', t: Target) => {
    const opener = `${what === 'offer' ? 'o' : 'r'}:${t.id}`;
    const deal = what === 'offer' ? readyDeals(game, t.id)[0] : undefined;
    if (t.way === 'sign') openDetail({ screen: 'fa', start: deal?.offer ? { kind: 'offer', offer: deal.offer } : { kind: 'card', id: t.id } }, opener);
    else if (what === 'card' || !t.teamId) openDetail({ screen: 'desk', start: { kind: 'card', id: t.id, from: 'home' } }, opener);
    else {
      const price = market(game).find((l) => l.id === t.id)?.price ?? 0;
      openDetail({ screen: 'desk', start: { kind: 'offer', trade: deal?.trade ?? { teamId: t.teamId, get: [t.id], give: [], assets: Math.min(price, game.assets), depth: 0 } } }, opener);
    }
  };

  const restart = () => {
    setAsking(false);
    closeLayers();
    memo.current.clear();
    endCareer();
    setTab('season');
  };
  const askRestart = () => (game.phase === 'finale' ? restart() : setAsking(true));

  const live = isLive(game);
  const toAnswer = storyItems(game).filter((i) => !i.resolved).length;
  const tabs: [Tab, string, Parameters<typeof Icon>[0]['name']][] = [
    ['season', game.phase === 'finale' ? 'Career story' : 'Season', game.phase === 'recap' ? 'paper' : 'star'],
    ['players', 'Players', 'office'],
    ['career', 'Career', 'awards'],
  ];
  /** Detailed screens start fresh every window and with every team. */
  const window_ = `${game.idx}:${game.phase}:${game.teamId}`;
  const exit: Exit = { leave: dt.back, to: tab === 'season' ? 'Season' : tab === 'players' ? 'Players' : 'Career' };

  return (
    <div className="app">
      <Header game={game} goal={goal} open={more} setOpen={setMore} onOwner={() => openDetail({ screen: 'owner' })} onRestart={askRestart} />

      <nav className="tabs" aria-label="Views">
        {tabs.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => show(id)}>
            <Icon name={icon} />
            <span className="tab-label">{label}</span>
            {id === 'season' && toAnswer > 0 && (
              <span className="badge" aria-label={`, ${toAnswer} to answer`}>
                {toAnswer}
              </span>
            )}
          </button>
        ))}
      </nav>

      <main className={glossOpen || detail.screen ? 'covered' : undefined}>
        {glossOpen && <Glossary focus={gl.view} onBack={gl.back} />}
        {detail.screen !== '' && (
          <div className={`layer${glossOpen ? ' under' : ''}`} key={`${detail.screen}:${window_}`}>
            {detail.screen === 'desk' && <TradeDesk game={game} onChange={setGame} start={detail.start} exit={exit} />}
            {detail.screen === 'fa' && <FreeAgency game={game} onChange={setGame} start={detail.start} exit={exit} />}
            {detail.screen === 'draft' && <DraftRoom game={game} onChange={setGame} exit={exit} />}
            {detail.screen === 'owner' && <Owner game={game} onChange={setGame} exit={exit} />}
            {detail.screen === 'coach' && <Coach game={game} onChange={setGame} start={detail.start} exit={exit} />}
          </div>
        )}

        {tab === 'season' && (
          <Season
            game={game}
            plan={
              <Plan
                key={window_}
                game={game}
                goal={goal ?? 5}
                onChange={setGame}
                onChoose={(item, choice) => {
                  const next = choose(game, item, choice);
                  setGame(next);
                  // "Go and get him": straight to the deals for the star he named.
                  if (next !== game && choice === 'pursue' && next.want) openPlayers(next.want);
                }}
                onNext={() => step(startSeason(game))}
                openCoach={() => show('players', { players: 'coach' }, true)}
                openPlayers={openPlayers}
                openTeam={() => show('players', { players: 'team' }, true)}
                openDraft={() => openDetail({ screen: 'draft' })}
                openOffer={() => openDetail({ screen: 'desk' })}
              />
            }
            playoffs={
              <Playoffs
                game={game}
                onChange={setGame}
                onDone={() => {
                  // He saw how it ended, or he skipped to the review to find out.
                  if (game.post?.stage === 'over') setWatched(`${game.career}:${game.idx}`);
                  step(advance(game));
                }}
              />
            }
            recap={<Recap game={game} seen={watched === `${game.career}:${game.idx}`} onNext={() => step(advance(game))} />}
            finale={<Finale game={game} onRestart={askRestart} />}
          />
        )}

        {tab === 'players' && (
          <section>
            <Segments label="Players" list={PLAYERS_VIEWS} on={playersView} pick={(v) => show('players', { players: v })} />
            {playersView === 'team' && <MyTeam key={window_} game={game} goal={goal ?? 5} onChange={setGame} openPlayers={() => openPlayers()} openDesk={() => openDetail({ screen: 'desk' })} />}
            {playersView === 'get' && <GetPlayers key={`${window_}:${focus ?? ''}`} game={game} goal={goal ?? 5} onChange={setGame} focus={focus} openDesk={openDesk} />}
            {playersView === 'coach' && <CoachPick key={window_} game={game} goal={goal ?? 5} onChange={setGame} openReport={(id) => openDetail({ screen: 'coach', start: id }, id ? `full:${id}` : 'full')} />}
            {live && (
              <Fold id="details" className="card details" level={3} openWide={false} title="Detailed screens" summary="For when you want every number">
                <ul className="links">
                  {DETAILS.map(([id, label, note]) => (
                    <li key={id}>
                      <button data-nav={`dt:${id}`} onClick={() => openDetail({ screen: id }, `dt:${id}`)}>
                        <b>{label}</b>
                        <small>{note}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </section>
        )}

        {tab === 'career' && (
          <section>
            <Segments label="Career" list={CAREER_VIEWS} on={careerView} pick={(v) => show('career', { career: v })} />
            <Career game={game} view={careerView} />
          </section>
        )}
      </main>

      <footer className="fine">An unofficial fan-made alternate history. Not affiliated with the NBA, its teams or any player. Every message and quote is fiction.</footer>

      <TopButton />
      <Sheet open={asking} title="Abandon this career?" onClose={() => setAsking(false)}>
        <p className="note">
          {teamName(game.teamId)}, {seasonLabel(game.idx)}, year {game.idx + 1} of {SEASONS}. Starting over ends this career; you cannot pick it up again.{' '}
          {shelvable(game) ? 'It will be kept under Career, Past careers.' : 'It is too short to be kept under Past careers.'}
        </p>
        <div className="sheet-actions">
          <button className="primary wide" data-autofocus onClick={() => setAsking(false)}>
            Keep playing
          </button>
          <button className="primary alt wide danger" onClick={restart}>
            Abandon it and start over
          </button>
        </div>
      </Sheet>
    </div>
  );
}

/** The Season tab: the current step of the year. */
function Season({ game, plan, playoffs, recap, finale }: { game: GameState; plan: ReactNode; playoffs: ReactNode; recap: ReactNode; finale: ReactNode }) {
  switch (game.phase) {
    case 'playoffs':
      return <>{playoffs}</>;
    case 'recap':
      return <>{recap}</>;
    case 'finale':
      return <>{finale}</>;
    default:
      return <>{plan}</>;
  }
}

function Segments<T extends string>({ label, list, on, pick }: { label: string; list: [T, string][]; on: T; pick: (v: T) => void }) {
  return (
    <nav className="seg main" aria-label={label}>
      {list.map(([id, text]) => (
        <button key={id} className={on === id ? 'on' : ''} aria-current={on === id ? 'page' : undefined} onClick={() => pick(id)}>
          {text}
        </button>
      ))}
    </nav>
  );
}
