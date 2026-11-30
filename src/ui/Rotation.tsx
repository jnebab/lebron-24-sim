import { useMemo } from 'react';
import {
  AUTO_ROTATION,
  AWARD_GAMES,
  CLOSING_LABEL,
  PRESETS,
  REST_GAMES,
  ROLE_LABEL,
  ROLE_MINUTES,
  TARGETS,
  USAGE_LABEL,
  closingEffect,
  floorCast,
  floorEffects,
  floorFits,
  floorMod,
  floorValue,
  minutesPlan,
  moodOf,
  presetOf,
  projectPlan,
  readyProspects,
  roleOf,
  rotationOpen,
  setMinutes,
  setRotation,
} from '../game/rotation';
import { currentRoster, projectSeason } from '../game/scouting';
import { describeStar } from '../game/players';
import { STAR_BY_ID } from '../game/stars';
import type { Closing, GameState, MinutesPlan, Role, Rotation as RotationT, StretchRest, Usage } from '../game/types';
import { pct, signed } from './ScoutBody';
import { Fold } from './kit';
import { Term, openGlossary } from './Term';

interface Props {
  game: GameState;
  onChange: (next: GameState) => void;
}

const ROLES: Role[] = ['starter', 'sixth', 'reserve'];
const USAGES: Usage[] = ['lebron', 'shared', 'costar'];
const CLOSINGS: Closing[] = ['offence', 'balanced', 'defence'];

/** The rotation screen: roles, usage, who runs the bench, closing emphasis, and LeBron's minutes plan. */
export function Rotation({ game, onChange }: Props) {
  const rot = game.rotation ?? AUTO_ROTATION;
  const editable = rotationOpen(game);
  const ids = game.costars.map((c) => c.id);
  const ready = readyProspects(game);
  const mod = floorMod(game);
  const fits = floorFits(game);
  const fx = floorEffects(game);
  const cast = floorCast(game);
  const custom = (patch: Partial<RotationT>): RotationT => {
    const roles = rot.auto ? Object.fromEntries([...ids, ...ready].map((id) => [id, roleOf(game, id)])) : { ...rot.roles };
    return { ...rot, auto: false, roles, ...patch };
  };
  const apply = (r: RotationT) => onChange(setRotation(game, r));
  const mid = game.phase === 'midseason';

  return (
    <>
      <div className="card rotation">
        <div className="desk-title">
          <h3>Rotation</h3>
          <span className={`chip ${rot.auto ? 'off' : 'ok'}`}>{rot.auto ? 'Auto' : 'Custom'}</span>
        </div>
        <p className="note">
          {editable ? (mid ? 'Changes now shape the games after the deadline.' : 'Set it for the season; you can change it again at the deadline.') : 'The rotation is set in the summer and at the deadline.'} On the floor the <Term id="floorcast">cast</Term> is <b>{cast}</b>
          {cast !== game.cast ? ` (${signed(cast - game.cast)} on the meter's ${game.cast}, from the coach's system and these roles)` : ' (the same as the cast meter)'}.
        </p>
        <nav className="seg small" aria-label="Rotation mode">
          <button className={rot.auto ? 'on' : ''} disabled={!editable} aria-pressed={rot.auto} onClick={() => apply({ ...AUTO_ROTATION, roles: {} })}>
            Auto
          </button>
          <button className={!rot.auto ? 'on' : ''} disabled={!editable} aria-pressed={!rot.auto} onClick={() => apply(custom({}))}>
            Custom
          </button>
        </nav>
        {ids.length + ready.length === 0 && <p className="note">No co-stars or ready prospects to place: LeBron and the role players carry it.</p>}
        <ul className="rot-list">
          {ids.map((id) => {
            const role = roleOf(game, id);
            const m = moodOf(game, id);
            const first = id === ids[0];
            return (
              <li key={id}>
                <div className="rot-head">
                  <span className="who">
                    <b>{STAR_BY_ID[id].name}</b>
                    <small>
                      {describeStar(id).profile.archetype} · {first ? <Term id="overlap">ball</Term> : 'ball'} {describeStar(id).profile.ballNeed}/10
                    </small>
                  </span>
                  <span className="val">
                    <b className="num">+{floorValue(game, id, fits, mod).toFixed(1)}</b>
                    <small>
                      fit {fits[id].mult.toFixed(2)} · {Math.round(ROLE_MINUTES[role] * 100)}% {first ? <Term id="role" at={role}>min</Term> : 'min'}
                    </small>
                    <small className={`mood ${m.mood.replace(' ', '-')}`}>{first ? <Term id="satisfaction" at={m.mood}>{cap(m.mood)}</Term> : cap(m.mood)}</small>
                  </span>
                </div>
                <RoleSeg value={role} disabled={!editable} onPick={(r) => apply(custom({ roles: { ...custom({}).roles, [id]: r } }))} label={`${STAR_BY_ID[id].name}'s role`} />
                {m.why.length > 0 && <small className="why">{m.why.join('; ')}.</small>}
              </li>
            );
          })}
          {ready.map((pid) => {
            const p = game.prospects.find((x) => x.id === pid)!;
            const role = roleOf(game, pid);
            return (
              <li key={pid}>
                <div className="rot-head">
                  <span className="who">
                    <b>{p.name}</b>
                    <small>Prospect · {p.profile.archetype}</small>
                  </span>
                  <span className="val">
                    <small>{role === 'reserve' ? 'Behind the rotation' : role === 'sixth' ? 'Bench minutes: grows, −0.2 wins' : 'Starts: grows fastest, −0.8 wins'}</small>
                  </span>
                </div>
                <RoleSeg value={role} disabled={!editable} onPick={(r) => apply(custom({ roles: { ...custom({}).roles, [pid]: r } }))} label={`${p.name}'s role`} />
              </li>
            );
          })}
        </ul>

        <h4>
          <Term id="usagesplit" at={rot.auto ? 'shared' : rot.usage}>Usage split</Term>
        </h4>
        <nav className="seg small" aria-label="Usage split">
          {USAGES.map((u) => (
            <button key={u} className={!rot.auto && rot.usage === u ? 'on' : rot.auto && u === 'shared' ? 'on' : ''} disabled={!editable} onClick={() => apply(custom({ usage: u }))}>
              {USAGE_LABEL[u]}
            </button>
          ))}
        </nav>
        <p className="note">
          {(rot.auto ? 'shared' : rot.usage) === 'lebron'
            ? 'More of the offence through him: +2.0 points a game and +0.6 wins, more wear; ball-dominant co-stars overlap 35% more and stand in the corner.'
            : (rot.auto ? 'shared' : rot.usage) === 'costar'
              ? 'The co-stars run more of it: −2.5 points a game for him and less wear; their overlap with him falls 40%; wins depend on how well they create.'
              : 'The usual split. No change to his line or the overlap.'}
        </p>

        <h4>
          <Term id="benchcreator">Who runs the offence when LeBron sits</Term>
        </h4>
        <label className="pick">
          <span className="sr">Bench creator</span>
          <select value={rot.auto ? '' : rot.bench} disabled={!editable} onChange={(e) => apply(custom({ bench: e.target.value }))}>
            <option value="">By committee</option>
            {ids.map((id) => (
              <option key={id} value={id}>
                {STAR_BY_ID[id].name} (creation {describeStar(id).profile.creation})
              </option>
            ))}
          </select>
        </label>

        <h4>
          <Term id="closing" at={rot.auto ? 'balanced' : rot.closing}>Closing lineup</Term>
        </h4>
        <nav className="seg small" aria-label="Closing emphasis">
          {CLOSINGS.map((c) => (
            <button key={c} className={(rot.auto ? 'balanced' : rot.closing) === c ? 'on' : ''} disabled={!editable} onClick={() => apply(custom({ closing: c }))}>
              {CLOSING_LABEL[c]}
            </button>
          ))}
        </nav>
        <ClosingNote game={game} />

        <Fold id="rotation.effects" title="What it does (model)" summary={fx.lines.length ? `${fx.lines.length} ${fx.lines.length === 1 ? 'effect' : 'effects'} on the season` : 'Neutral baseline'}>
          {fx.lines.length ? (
            <ul className="reasons">
              {fx.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : (
            <p className="note">Nothing beyond the cast: an average coach and the auto rotation are the neutral baseline.</p>
          )}
        </Fold>
      </div>
      <MinutesCard game={game} onChange={onChange} editable={editable} />
    </>
  );
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

function RoleSeg({ value, onPick, disabled, label }: { value: Role; onPick: (r: Role) => void; disabled: boolean; label: string }) {
  return (
    <nav className="seg small" aria-label={label}>
      {ROLES.map((r) => (
        <button key={r} className={value === r ? 'on' : ''} disabled={disabled} onClick={() => onPick(r)}>
          {ROLE_LABEL[r]}
        </button>
      ))}
    </nav>
  );
}

function ClosingNote({ game }: { game: GameState }) {
  const ids = game.costars.map((c) => c.id);
  const off = closingEffect(game, ids, 'offence');
  const def = closingEffect(game, ids, 'defence');
  return (
    <p className="note">
      Offence-first closes: {signed(off.ortg, 1)} offence, {signed(-off.drtg, 1)} defence per 100, {signed(off.power, 1)} series strength. Defence-first: {signed(-def.drtg, 1)} defence, {signed(def.ortg, 1)} offence per 100, {signed(def.power, 1)} series strength. Playoffs only.
    </p>
  );
}

const STRETCHES: { key: 'b2b' | 'post' | 'last'; label: string; games: number }[] = [
  { key: 'b2b', label: 'Back-to-backs', games: REST_GAMES.b2b },
  { key: 'post', label: 'After the All-Star break', games: REST_GAMES.post },
  { key: 'last', label: 'The last two weeks', games: REST_GAMES.last },
];

/** LeBron's minutes plan: a nightly target, rest by stretch, and the projection before you commit. */
function MinutesCard({ game, onChange, editable }: { game: GameState; onChange: (s: GameState) => void; editable: boolean }) {
  const plan = minutesPlan(game);
  const preset = presetOf(plan);
  const proj = useMemo(() => projectPlan(game, plan), [game, plan]);
  const base = useMemo(() => projectPlan(game, PRESETS[game.workload]), [game]);
  const odds = useMemo(() => projectSeason(game, currentRoster(game), 300), [game]);
  const set = (p: MinutesPlan) => onChange(setMinutes(game, p));
  const trainerOpen = game.phase === 'offseason' && game.inbox.some((i) => i.id === 'workload' && !i.resolved);

  return (
    <div className="card rotation">
      <div className="desk-title">
        <h3>
          <Term id="minutes">Minutes plan</Term>
        </h3>
        <span className={`chip ${game.minutes ? 'ok' : 'off'}`}>{game.minutes ? 'Custom' : `Trainer: ${game.workload}`}</span>
      </div>
      <p className="note">
        {trainerOpen ? 'The trainer’s memo is still open: answering it sets one of three presets (heavy 40, standard 36, managed 32). ' : ''}
        A finer plan than the memo: his nightly target and whether he plays or rests each stretch.
      </p>
      <h4>Minutes a night</h4>
      <nav className="seg small targets" aria-label="Minutes target">
        {TARGETS.map((t) => (
          <button key={t} className={plan.target === t ? 'on' : ''} disabled={!editable} onClick={() => set({ ...plan, target: t })}>
            {t}
          </button>
        ))}
      </nav>
      <ul className="stretches">
        {STRETCHES.map((x) => (
          <li key={x.key}>
            <span className="lbl">
              {x.label}
              <small>Resting sits about {x.games} games</small>
            </span>
            <nav className="seg small" aria-label={x.label}>
              {(['play', 'rest'] as StretchRest[]).map((v) => (
                <button key={v} className={plan[x.key] === v ? 'on' : ''} disabled={!editable} onClick={() => set({ ...plan, [x.key]: v })}>
                  {v === 'play' ? 'Play' : 'Rest'}
                </button>
              ))}
            </nav>
          </li>
        ))}
      </ul>
      {proj.under65 && (
        <p className="problem" role="alert">
          On this plan he plays about {proj.games} games: under the <Term id="floor65">{AWARD_GAMES}-game floor</Term> for MVP and All-NBA.
        </p>
      )}
      <dl className="kpis">
        <div>
          <dt>Games</dt>
          <dd>
            {proj.games}
            <small className="sub"> of {proj.len}</small>
          </dd>
        </div>
        <div>
          <dt>Team wins</dt>
          <dd>{proj.wins}</dd>
        </div>
        <div>
          <dt>
            <Term id="wear">Mileage</Term>
          </dt>
          <dd>{signed(proj.wearGain, 1)}</dd>
        </div>
        <div>
          <dt>His points</dt>
          <dd>{proj.ppg.toFixed(1)}</dd>
        </div>
      </dl>
      <p className="note model">
        Against the trainer’s {game.workload} preset: {signed(proj.games - base.games)} games, {signed(proj.wins - base.wins)} wins, {signed(proj.wearGain - base.wearGain, 1)} wear. Seeding: {pct(odds.playoffOdds)} playoff odds and {pct(odds.titleOdds)} title odds on the current plan. Expected values (model); his own injuries can cost more.
      </p>
      {game.minutes && (
        <button className="link" disabled={!editable} onClick={() => onChange(setMinutes(game, null))}>
          Back to the trainer’s {game.workload} preset{preset ? '' : ''}
        </button>
      )}
    </div>
  );
}

/** Glossary for the rotation and the minutes plan. */
export function RotationHowTo() {
  return (
    <Fold id="glossary" openWide={false} className="card howto" title="How to read the rotation">
      <p className="note">Every number is the game's own model for this timeline, not a real statistic.</p>
      <dl>
        <dt>Auto and Custom</dt>
        <dd>Auto starts every co-star, shares the offence, closes balanced and keeps prospects behind the rotation: the neutral baseline. Any change makes the rotation Custom.</dd>
        <dt>Roles</dt>
        <dd>A starter plays full minutes. A sixth man plays 92% of them but runs the second unit, so 75% of his ball-dominance overlap with LeBron goes away. A reserve plays 60%. A prospect in the rotation adds more of his value and grows faster (sixth man +0.3, starter +0.6 peak a summer), but rookie mistakes cost wins.</dd>
        <dt>Role satisfaction</dt>
        <dd>Each co-star expects a role from his value, age and contract. Content, wants more (−0.03 fit, asks 20% more to re-sign) or unhappy (−0.08 fit, asks 50% more). Running the second unit or more touches make a ball-dominant player happier; standing in the corner does not.</dd>
        <dt>Usage split</dt>
        <dd>How much of the offence runs through LeBron. LeBron-heavy: +2.0 points a game, +0.6 wins, more wear, more overlap. Co-star-led: −2.5 points, less wear, less overlap, and wins depend on how well the co-stars create.</dd>
        <dt>Bench creator</dt>
        <dd>A co-star with creation 7 or more who staggers to run the offence when LeBron sits: up to +0.6 wins.</dd>
        <dt>Closing lineup</dt>
        <dd>Leaning the closing group to offence or defence trades one for the other in playoff closes; up to ±0.6 playoff series strength, and it only pays when the roster is built that way.</dd>
        <dt>Stacked rosters</dt>
        <dd>Every edge here fades as the supporting cast climbs past 60 (none at 90), and counts half the season after a title.</dd>
        <dt>Minutes plan</dt>
        <dd>His nightly target (32 to 40) and rest by stretch. More minutes win more games now and add wear and injury risk. The trainer memo's answers are presets: heavy (40, plays everything), standard (36, rests the last two weeks), managed (32, rests back-to-backs and the last two weeks). From 2023–24 MVP and All-NBA need 65 games.</dd>
      </dl>
          <p className="note">
        <button type="button" className="link" onClick={() => openGlossary()}>
          Full glossary: every term in this game
        </button>
      </p>
</Fold>
  );
}
