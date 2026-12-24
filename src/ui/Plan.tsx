import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { chipCount } from '../game/prices';
import { coachLine, hotSeat, staffStatus } from '../game/coach';
import { FIRST_YEAR, actAt, seasonLabel, teamLabel } from '../game/data';
import { bestAvailable, draftPlayer, draftReaction, draftStatus, type DraftReaction } from '../game/draft';
import { isLocked } from '../game/engine';
import { EVENTS } from '../game/events';
import { decideOwn, faStatus, ownFreeAgents } from '../game/freeagency';
import {
  blockedBy,
  carryOver,
  changeBetween,
  changeLine,
  chipsWord,
  goalLabel,
  leverEffects,
  minutesNote,
  offenceLead,
  planReady,
  pull,
  storyItems,
  winsWord,
  type Effect,
  type Goal,
  type Lever,
} from '../game/plan';
import { starWins } from '../game/quickdeals';
import { benchSummary } from '../game/benchstats';
import { contractYearsLeft } from '../game/league';
import { ageOf, describeStar } from '../game/players';
import { STAR_BY_ID } from '../game/stars';
import { minutesPlan } from '../game/rotation';
import { acceptOffer, declineOffer, deskOffers, offerState } from '../game/trades';
import type { GameState, TradeOffer } from '../game/types';
import { useListAhead } from './ahead';
import { HingeScout } from './HingeScout';
import { Flash, Fold, StickyAction } from './kit';
import { Deltas, firstOf } from './Meters';
import { Reports } from './SeasonReports';
import { Ask, BigChance, ChipsTerm, bits, type Bit } from './simple';

export interface PlanProps {
  game: GameState;
  /** The number to watch this window (the title, or the furthest round in reach) */
  goal: Goal;
  onChange: (next: GameState) => void;
  /** Answer a story message */
  onChoose: (itemId: string, choiceId: string) => void;
  onNext: () => void;
  openCoach: () => void;
  /** Get players, or straight to one player */
  openPlayers: (id?: string) => void;
  openTeam: () => void;
  openDraft: () => void;
  /** An offer from another team, in full */
  openOffer: () => void;
}

/** The Season tab in the summer and at the deadline: one number, the message that needs an answer, and the plan as direct controls. */
export function Plan(props: PlanProps) {
  const { game: saved, goal, onChange, onNext } = props;
  const game = useMemo(() => carryOver(saved), [saved]);
  const summer = game.phase === 'offseason';
  const act = actAt(game.idx);
  const ready = planReady(game);
  const [said, setSaid] = useState<string | null>(null);
  const story = useRef<HTMLDivElement>(null);
  const last = game.reports?.[game.reports.length - 1];

  const [still, setStill] = useState(0);
  useListAhead(saved, goal);

  /** Every action goes through here: apply it, move the number, say what changed. */
  const play: Act = (next, what = '', how) => {
    if (next === saved) return;
    const line = how ? '' : changeLine(changeBetween(game, next), goal);
    onChange(next);
    if (how === 'words') setStill((n) => n + 1);
    setSaid([what, line ? `${line}.` : ''].filter(Boolean).join(' ') || null);
  };

  return (
    <section className="plan">
      <div className="plan-head">
        <h2 className="phase">{summer ? `Summer of ${FIRST_YEAR + game.idx}` : `${seasonLabel(game.idx)} deadline${last ? `: ${last.wins} wins, ${last.losses} losses` : ''}`}</h2>
        {summer && game.idx === act.from && (
          <p className="note">
            <b className="act-name">{act.name}.</b> {act.brief}
          </p>
        )}
      </div>

      <BigChance game={game} goal={goal} still={still}>
        <Flash msg={said} />
      </BigChance>

      <div ref={story}>
        <Story {...props} game={game} />
      </div>

      <Controls {...props} game={game} act={play} summer={summer} />
      <Team {...props} game={game} act={play} summer={summer} />

      {!summer && game.reports.length > 0 && (
        <Fold id="season.sofar" level={3} className="card" openWide={false} title="The season so far" summary={last ? `${last.wins} wins, ${last.losses} losses` : ''}>
          <Reports reports={game.reports} idx={game.idx} />
        </Fold>
      )}

      <StickyAction onPill={() => story.current?.scrollIntoView({ block: 'start' })}>
        <button className="primary wide" disabled={!ready} onClick={onNext}>
          {summer ? 'Start the season' : 'Play the rest of the season'}
          {!ready && <small>Answer the message first</small>}
        </button>
      </StickyAction>
    </section>
  );
}

// ---------------------------------------------------------------------------
// The story message: the only thing that needs an answer
// ---------------------------------------------------------------------------

function Story({ game, onChoose }: Pick<PlanProps, 'game' | 'onChoose'>) {
  const items = storyItems(game);
  const open = items.find((i) => !i.resolved && !isLocked(game, i.id));
  const left = items.filter((i) => !i.resolved).length;
  const seen = new Set<string>();
  return (
    <ul className="inbox">
      {items
        .filter((i) => i.resolved)
        .map((i) => (
          <li key={i.id} className="msg done">
            <div className="msg-body">
              <p className="reply">
                {EVENTS[i.id].subject(game)}. You: {i.resolved!.label}
              </p>
              <p className="text">{i.resolved!.outcome}</p>
              <Deltas deltas={i.resolved!.deltas} terms={firstOf(seen, i.resolved!.deltas)} />
            </div>
          </li>
        ))}
      {open && (
        <li className="msg open" key={open.id}>
          <div className="msg-top">
            <span className="from">
              {EVENTS[open.id].from}
              {EVENTS[open.id].hinge && <em className="hinge">Turning point</em>}
              {left > 1 && <span className="msg-left">1 of {left}</span>}
            </span>
            <h3 className="subject">{EVENTS[open.id].subject(game)}</h3>
          </div>
          <div className="msg-body">
            <p className="text">{EVENTS[open.id].body(game)}</p>
            <HingeScout game={game} itemId={open.id} />
            <div className="choices">
              {EVENTS[open.id].choices(game).map((c) => {
                const need = c.needAssets ?? 0;
                return (
                  <button key={c.id} className="choice" disabled={need > game.assets} onClick={() => onChoose(open.id, c.id)}>
                    {c.label}
                    <small>{need > game.assets ? `Needs ${chipCount(need)}. You have ${Math.round(game.assets)}.` : [c.hint, c.effects?.assets ? chipsWord(c.effects.assets) : ''].filter(Boolean).join('. ')}</small>
                  </button>
                );
              })}
            </div>
          </div>
        </li>
      )}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Your plan: the controls
// ---------------------------------------------------------------------------

/** `quiet`: the controls show it all already. `words`: something that was coming anyway, so no plus or minus beside the number either. */
type Act = (next: GameState, what?: string, how?: 'quiet' | 'words') => void;

/** What an option does, in one or two short lines. A control shows one measure for all of its options. */
function effectLines(list: Effect[], e: Effect, goal: Goal): Bit[] {
  if (e.on) return [{ text: 'Now', good: null }];
  const byChance = list.some((x) => x.dReach[goal] !== 0);
  const d = byChance ? e.dReach[goal] : e.dWins;
  const text = byChance ? (d ? `${d > 0 ? '+' : '−'}${Math.abs(d)}%` : 'Same') : winsWord(d);
  const out: Bit[] = [{ text, good: text === 'Same' ? null : d > 0 }];
  const body = Math.round(-e.dBody);
  if (body) out.push({ text: `Body ${body > 0 ? '+' : '−'}${Math.abs(body)}`, good: body > 0 });
  if (e.chips) out.push({ text: chipsWord(e.chips), good: e.chips > 0 });
  if (e.trust) out.push({ text: `LeBron ${e.trust > 0 ? '+' : '−'}${Math.abs(e.trust)}`, good: e.trust > 0 });
  if (e.owner) out.push({ text: `Owner ${e.owner > 0 ? '+' : '−'}${Math.abs(e.owner)}`, good: e.owner > 0 });
  return out;
}

const effectBits = (e: Effect, goal: Goal) => bits({ reach: e.dReach, wins: e.dWins, chips: e.chips, trust: e.trust, owner: e.owner }, goal);

function Options({ label, list, goal, pick, columns, plainGoal = false }: { label: string; list: Effect[]; goal: Goal; pick: (e: Effect) => void; columns?: number; /** Leave out a "Same" nobody needs */ plainGoal?: boolean }) {
  return (
    <div className="opts" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${columns ?? list.length}, minmax(0, 1fr))` }}>
      {list.map((e) => (
        <button key={e.id} className={`opt${e.on ? ' on' : ''}`} aria-pressed={e.on} disabled={!!e.blocked && !e.on} onClick={() => !e.on && pick(e)}>
          <b>{e.label}</b>
          {(e.blocked && !e.on ? [{ text: e.blocked, good: null }] : effectLines(list, e, goal).filter((b, _i, all) => !(plainGoal && b.text === 'Same' && all.length > 1))).map((b) => (
            <small key={b.text} className={b.good === null ? '' : b.good ? 'up' : 'down'}>
              {b.text}
            </small>
          ))}
        </button>
      ))}
    </div>
  );
}

function Control({ title, note, children }: { title: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="ctl">
      <h4>{title}</h4>
      {children}
      {note && <p className="note">{note}</p>}
    </div>
  );
}

function Controls({ game, goal, act, summer, openCoach }: PlanProps & { act: Act; summer: boolean }) {
  const [asking, setAsking] = useState<{ lever: 'goal' | 'approach'; id: string } | null>(null);
  const minutes = leverEffects(game, 'minutes');
  const offence = leverEffects(game, 'offence');
  const waiting = blockedBy(game);
  const note = minutesNote(game);
  // Set in the detailed rotation view: the plan honours it, says so, and can turn it off.
  const resting = minutesPlan(game).b2b === 'rest';
  const lead = offenceLead(game);
  const set = (lever: Lever) => (e: Effect) => act(pull(game, lever, e.id), '', 'quiet');
  const coach = game.coach;
  const hot = summer && hotSeat(game).hot;

  return (
    <div className="card">
      <h3>Your plan</h3>
      <Control
        title="LeBron’s minutes a night"
        note={`${note.games} of ${note.len} games. ${note.body[0].toUpperCase()}${note.body.slice(1)}.${note.under65 ? ' Too few games to win awards.' : ''}`}
      >
        <Options label="LeBron’s minutes a night" list={minutes} goal={goal} pick={set('minutes')} />
        {resting && (
          <p className="note resting">
            He sits out back-to-backs.{' '}
            <button className="link" onClick={() => act(pull(game, 'rest', 'off'), '', 'quiet')}>
              Play him
            </button>
          </p>
        )}
      </Control>

      <Control title="Who runs the offence" note={offence.find((e) => e.on)?.note}>
        <Options label="Who runs the offence" list={offence} goal={goal} pick={set('offence')} />
        {!lead && <p className="note">Add a co-star to give LeBron a rest from running it.</p>}
      </Control>

      {summer && <Bargains game={game} goal={goal} act={act} waiting={!!waiting} asking={asking} setAsking={setAsking} />}

      <div className="line-row">
        <span>
          <b>Coach</b>
          <small>
            {coachLine(coach.archetype)}{hot ? ' The owner wants him replaced.' : ''}
          </small>
        </span>
        <button className="small" onClick={openCoach}>
          {staffStatus(game).open ? 'Change' : 'See him'}
        </button>
      </div>
    </div>
  );
}

/** The two one-time choices of the summer. Each shows what it does and takes one confirm. */
function Bargains({ game, goal, act, waiting, asking, setAsking }: { game: GameState; goal: Goal; act: Act; waiting: boolean; asking: { lever: 'goal' | 'approach'; id: string } | null; setAsking: (a: { lever: 'goal' | 'approach'; id: string } | null) => void }) {
  if (waiting)
    return (
      <Control title="The owner’s goal and your summer approach">
        <p className="note">Answer the message above first.</p>
      </Control>
    );
  const agreed = leverEffects(game, 'goal');
  const his = agreed.find((e) => e.id === 'his')!;
  const goals = agreed.filter((e) => e.id === 'his' || e.label !== his.label);
  const approach = leverEffects(game, 'approach');
  const pending = asking && (asking.lever === 'goal' ? goals : approach).find((e) => e.id === asking.id && !e.on);
  const confirm = (lever: 'goal' | 'approach', verb: string) =>
    asking?.lever === lever &&
    pending && (
      <Ask
        key={pending.id}
        title={pending.label}
        note={pending.note}
        effects={effectBits(pending, goal)}
        yes={verb}
        onNo={() => setAsking(null)}
        onYes={() => {
          setAsking(null);
          act(pull(game, lever, pending.id), lever === 'goal' ? `Agreed with the owner: ${pending.label.toLowerCase()}.` : `${pending.label}: done.`);
        }}
      />
    );
  return (
    <>
      <Control title="The owner’s goal for this season">
        {goals.length > 1 ? <Options label="The owner’s goal for this season" list={goals} goal={goal} pick={(e) => setAsking({ lever: 'goal', id: e.id })} plainGoal /> : <p>{goalLabel(game)}.</p>}
        {confirm('goal', 'Agree this goal')}
      </Control>
      <Control title="Summer approach (once a summer)">
        <Options label="Summer approach" list={approach} goal={goal} pick={(e) => setAsking({ lever: 'approach', id: e.id })} columns={2} plainGoal />
        {confirm('approach', 'Do it')}
      </Control>
    </>
  );
}

// ---------------------------------------------------------------------------
// Your team, with the decisions that are waiting
// ---------------------------------------------------------------------------

const years = (n: number) => (n <= 1 ? 'last year of his contract' : `${n} years left`);
const plus = (n: number) => winsWord(n).replace('Same', 'No wins');

function Team({ game, goal, act, summer, openPlayers, openTeam, openDraft, openOffer }: PlanProps & { act: Act; summer: boolean }) {
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => setAsking(null), [game]);
  const adds = starWins(game);
  const own = faStatus(game).open ? ownFreeAgents(game) : [];
  const waiting = blockedBy(game);
  const pending = game.fa && game.fa.idx === game.idx && summer ? game.fa.pending : [];
  const stars = [...game.costars].sort((a, b) => adds[b.id] - adds[a.id]);
  const bench = benchSummary(game);
  const d = draftStatus(game);
  const pick = summer && d.open && d.room?.slot && !d.room.done ? bestAvailable(game) : undefined;
  const offers = deskOffers(game).filter((o) => offerState(game, o).state === 'open');
  const want = game.want && !game.costars.some((c) => c.id === game.want) ? game.want : null;
  const effects = (next: GameState) => bits(changeBetween(game, next), goal);

  /** Keep him or let him go: shown with what each does, one confirm. */
  const decide = (f: (typeof own)[number]) => {
    const keep = decideOwn(game, f.id, true);
    const go = decideOwn(game, f.id, false);
    const who = f.kind === 'prospect' ? 'your young player' : f.name;
    return (
      <>
        <div className="row-btns">
          <button className="small" disabled={!keep.ok} onClick={() => setAsking(`keep:${f.id}`)}>
            Keep: {chipCount(f.cost)}
          </button>
          <button className="small" onClick={() => setAsking(`go:${f.id}`)}>
            Let him go
          </button>
        </div>
        {!keep.ok && <p className="note">You cannot afford him. You are {chipCount(f.cost - Math.round(game.assets))} short.</p>}
        {asking === `keep:${f.id}` && <Ask title={`Keep ${who}`} effects={effects(keep.state)} yes={`Keep him: ${chipCount(f.cost)}`} onNo={() => setAsking(null)} onYes={() => act(keep.state, `${cap(who)} stays.`)} />}
        {asking === `go:${f.id}` && (
          <Ask title={`Let ${who} go`} note={f.walksTo ? `He signs with ${teamLabel(f.walksTo, game.idx)}.` : undefined} effects={effects(go.state)} yes="Let him go" no="Not now" onNo={() => setAsking(null)} onYes={() => act(go.state, `${cap(who)} leaves.`)} />
        )}
      </>
    );
  };

  return (
    <div className="card">
      <h3>Your team</h3>
      <ul className="team">
        {stars.map((c) => {
          const f = own.find((x) => x.id === c.id);
          const up = pending.includes(c.id);
          return (
            <li key={c.id}>
              <div className="team-row">
                <span>
                  <b>{STAR_BY_ID[c.id].name}</b>
                  <small>
                    {ageOf(describeStar(c.id), game.idx)} years old, {up ? 'contract is up' : years(contractYearsLeft(game, c.id, game.idx))}
                  </small>
                </span>
                <span className="team-wins">{plus(adds[c.id])}</span>
              </div>
              {f && decide(f)}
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
                {bench.word}, {bench.players} {bench.players === 1 ? 'player' : 'players'}
              </small>
            </span>
            <span className="team-wins">{plus(bench.wins)}</span>
          </div>
        </li>
        {own
          .filter((f) => f.kind === 'prospect')
          .map((f) => (
            <li key={f.id}>
              <div className="team-row">
                <span>
                  <b>{f.name}</b>
                  <small>{f.age} years old, drafted by you, contract is up</small>
                </span>
              </div>
              {decide(f)}
            </li>
          ))}
        {pick && (
          <li>
            <div className="team-row">
              <span>
                <b>Your draft pick: No. {d.room!.slot}</b>
                <small>
                  Your scouts want {pick.star ? pick.title : lower(pick.title)}.
                </small>
              </span>
            </div>
            <div className="row-btns">
              <button className="small" onClick={() => setAsking('pick')}>
                Take him
              </button>
              <button className="small" onClick={openDraft}>
                See the board
              </button>
            </div>
            {asking === 'pick' && <Ask title={`Draft ${pick.star ? pick.title : lower(pick.title)}`} note="This is the pick your scouts will make anyway when the season starts. Young players need a few years." yes="Take him" onNo={() => setAsking(null)} onYes={() => act(draftPlayer(game, pick.id).state, `You drafted ${pick.star ? pick.title : lower(pick.title)}.${tookIt(draftReaction(game, pick))}`, 'words')} />}
          </li>
        )}
        {offers.map((o) => (
          <OfferRow key={o.id} game={game} o={o} asking={asking === o.id} ask={(on) => setAsking(on ? o.id : null)} effects={effects} act={act} openOffer={openOffer} />
        ))}
        {want && (
          <li>
            <div className="team-row">
              <span>
                <b>LeBron asked for {STAR_BY_ID[want].name}</b>
                <small>Get him this season and LeBron will remember it.</small>
              </span>
            </div>
            <div className="row-btns">
              <button className="small" onClick={() => openPlayers(want)}>
                See what he costs
              </button>
            </div>
          </li>
        )}
      </ul>
      {own.length > 0 && <p className="note">If you do not decide, a co-star stays as long as you can pay for him.</p>}
      {summer && waiting && <p className="note">Contracts, trades and the draft open once you answer the message.</p>}
      <div className="row-btns two">
        <button className="primary alt" onClick={() => openPlayers()}>
          Get players
        </button>
        <button className="primary alt" onClick={openTeam}>
          See the team
        </button>
      </div>
      <p className="note">
        You have {Math.round(game.assets)} <ChipsTerm />.
      </p>
    </div>
  );
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
/** How LeBron and the owner took the pick, in words. */
function tookIt(r: DraftReaction): string {
  const lebron = r.trust > 0 ? ' LeBron likes the pick.' : r.trust < 0 ? ' LeBron would rather have had help right now.' : '';
  const owner = r.patience > 0 ? ' The owner likes that rookies are cheap.' : '';
  return lebron + owner;
}

/** "A 19-year-old wing" in the middle of a sentence. */
const lower = (t: string) => t.replace(/^(An?|The) /, (x) => x.toLowerCase());

/** What an offer moves, in words: "They want Mo Williams. You get 12 chips." */
export function offerWords(game: GameState, o: TradeOffer): string {
  const name = (id: string) => STAR_BY_ID[id].name;
  const list = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
  const bench = 'bench players';
  const out = [...o.give.map(name), o.assets > 0 ? chipCount(o.assets) : '', o.depth > 0 ? `some of your ${bench}` : ''].filter(Boolean);
  const inn = [...o.get.map(name), o.assets < 0 ? chipCount(-o.assets) : '', o.depth < 0 ? bench : '', ...(o.takeBack ?? []).map(name)].filter(Boolean);
  return `${teamLabel(o.teamId, game.idx)} want ${list(out) || 'nothing'}. You get ${list(inn) || 'room under the salary cap'}.`;
}

function OfferRow({ game, o, asking, ask, effects, act, openOffer }: { game: GameState; o: TradeOffer; asking: boolean; ask: (on: boolean) => void; effects: (s: GameState) => Bit[]; act: Act; openOffer: () => void }) {
  const words = offerWords(game, o);
  return (
    <li>
      <div className="team-row">
        <span>
          <b>Trade offer</b>
          <small>{words}</small>
        </span>
      </div>
      <div className="row-btns">
        <button className="small" onClick={() => ask(true)}>
          Accept
        </button>
        <button className="small" onClick={() => act(declineOffer(game, o.id), 'You said no.')}>
          Decline
        </button>
        <button className="small" onClick={openOffer}>
          See it
        </button>
      </div>
      {asking && (
        <Ask
          title="Accept this trade?"
          note={words}
          effects={effects(acceptOffer(game, o.id).state)}
          yes="Make the trade"
          onNo={() => ask(false)}
          onYes={() => {
            const r = acceptOffer(game, o.id);
            if (r.ok) act(r.state, 'Trade done.');
          }}
        />
      )}
    </li>
  );
}
