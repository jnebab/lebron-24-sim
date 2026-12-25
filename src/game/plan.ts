/**
 * The season's plan as direct controls: LeBron's minutes, who the offence runs
 * through, the goal agreed with the owner and one summer approach. Every option
 * carries what it does to the title chance, the wins and his body before it is
 * picked.
 *
 * The three standing memos (the owner's terms, the roster approach and the
 * trainer's minutes) stay in the inbox data; this module answers them, so
 * simulated careers play exactly as before.
 *
 * Pure functions of GameState. Nothing here touches the save's rng until the
 * season starts.
 */
import { actAt, seasonLength } from './data';
import { chipCount } from './prices';
import { advance, choose } from './engine';
import { EVENTS } from './events';
import { TARGET_LABEL, acceptMandate, currentMandate, defaultMandate, effectiveTarget, ownerAnswer, proposeMandate, type Ask } from './owner';
import { describeStar, hash } from './players';
import { AUTO_ROTATION, TARGETS, effectiveWorkload, minutesPlan, projectPlan, readyProspects, roleOf, rotationOpen, setMinutes, setRotation } from './rotation';
import { currentRoster, projectSeason, type Roster } from './scouting';
import { STAR_BY_ID } from './stars';
import type { GameState, InboxItem, MinutesPlan, Rotation, Usage } from './types';

// ---------------------------------------------------------------------------
// The story message and the standing memos
// ---------------------------------------------------------------------------

/** Memos that repeat every summer. The plan's controls answer them; they are never shown as messages. */
export const STANDING = ['mandate', 'roster', 'workload'];

/** This window's story messages: the only ones that need an answer. */
export function storyItems(s: GameState): InboxItem[] {
  return s.phase === 'offseason' || s.phase === 'midseason' ? s.inbox.filter((i) => !STANDING.includes(i.id)) : [];
}

/** Every story message is answered: the season can start (or go on). */
export function planReady(s: GameState): boolean {
  return (s.phase === 'offseason' || s.phase === 'midseason') && storyItems(s).every((i) => i.resolved);
}

const isOpen = (s: GameState, id: string) => s.inbox.some((i) => i.id === id && !i.resolved);

/** A message that has to be answered before contracts, trades and the owner's goal open (his own free agency, a hot seat). */
export function blockedBy(s: GameState): string | null {
  return s.inbox.find((i) => !i.resolved && EVENTS[i.id]?.blocking)?.id ?? null;
}

/** Last year's settings, where they still make sense: an offence run through a co-star needs a co-star. */
export function carryOver(s: GameState): GameState {
  return rotationOpen(s) && s.rotation?.usage === 'costar' && !offenceLead(s) ? setOffence(s, 'shared') : s;
}

/**
 * Start the season (or, at the deadline, play the rest of it). Whatever he left
 * open follows its default: the owner's terms stand, he keeps the minutes he set
 * (32 a night costs LeBron's trust, exactly like the trainer's own light plan),
 * and "I’ll do it myself" costs and gives nothing.
 */
export function startSeason(prev: GameState): GameState {
  if (!planReady(prev)) return prev;
  let s = carryOver(prev);
  if (isOpen(s, 'mandate')) s = choose(s, 'mandate', 'accept');
  if (isOpen(s, 'roster')) {
    s = structuredClone(s);
    s.inbox.find((i) => i.id === 'roster')!.resolved = { choiceId: 'self', label: 'I’ll do it myself', outcome: '', deltas: [] };
  }
  if (isOpen(s, 'workload')) {
    const plan = minutesPlan(s);
    s = setMinutes(choose(s, 'workload', effectiveWorkload(s)), plan);
  }
  return advance(s);
}

// ---------------------------------------------------------------------------
// The title chance
// ---------------------------------------------------------------------------

export interface Outcome {
  /** Chance of the title, 0 to 1 */
  title: number;
  /** Chance of getting at least this far (see SeasonProjection.reach): 1 the playoffs ... 5 the title */
  reach: number[];
  /** Expected wins this season */
  wins: number;
  len: number;
  /** The likeliest champion among the other teams */
  favourite: { teamId: string; title: number } | null;
}

const TRIALS = 300;

/** The luck every plan of this season is measured against. */
export function planSeed(s: Pick<GameState, 'career' | 'idx' | 'teamId'>): number {
  return Math.floor(hash('plan', s.career, s.idx, s.teamId) * 2 ** 31);
}

const cache = new Map<string, Outcome>();

/** Where the season stands with a roster (his own by default), measured against the same luck every time. */
export function outcome(s: GameState, r: Roster = currentRoster(s)): Outcome {
  const key = [s.career, s.idx, s.phase, s.teamId, r.trust ?? s.trust, s.wear, s.workload, JSON.stringify([s.mods, s.coach, s.rotation, s.minutes, s.starTeams, r.moves, s.contracts]), r.costars.join(','), r.depth, r.youth, (s.prospects ?? []).map((p) => p.id + p.deal.end).join(',')].join('|');
  let hit = cache.get(key);
  if (!hit) {
    if (cache.size > 600) cache.clear();
    const p = projectSeason(s, r, TRIALS, planSeed(s));
    const top = [...p.rivals].sort((a, b) => b.titleOdds - a.titleOdds)[0];
    const len = seasonLength(s.idx);
    hit = { title: p.titleOdds, reach: p.reach, wins: Math.round((p.wins82 / 82) * len * 10) / 10, len, favourite: top ? { teamId: top.teamId, title: top.titleOdds } : null };
    cache.set(key, hit);
  }
  return hit;
}

export const titleChance = (s: GameState): number => outcome(s).title;

/** A chance in whole points, as every screen shows it. */
export const points = (x: number): number => Math.round(x * 100);

/** What the big number shows: 0 the expected wins, 1 to 5 the chance of getting at least that far. */
export type Goal = 0 | 1 | 2 | 3 | 4 | 5;

export const GOAL_CHANCE: Record<Goal, string> = {
  0: 'Expected wins',
  1: 'Chance to make the playoffs',
  2: 'Chance to win a playoff round',
  3: 'Chance to reach the conference finals',
  4: 'Chance to reach the Finals',
  5: 'Title chance',
};

/**
 * The number worth watching this season: the title, unless it is out of reach.
 * Then it is the furthest round the team has a fair shot at (or, for a team far
 * from the playoffs, its wins), so a young team's choices still move the big number.
 */
export function headline(s: GameState): Goal {
  const o = outcome(carryOver(s));
  if (points(o.title) >= 2) return 5;
  if (points(o.reach[1]) < 2) return 0;
  let k: Goal = ([4, 3, 2] as Goal[]).find((x) => o.reach[x] >= 0.12) ?? 1;
  // A round he is all but sure of tells you nothing: look at the next one.
  while (k < 5 && points(o.reach[k]) >= 97 && points(o.reach[k + 1]) >= 2) k = (k + 1) as Goal;
  return k;
}

// ---------------------------------------------------------------------------
// The controls
// ---------------------------------------------------------------------------

export type Lever = 'minutes' | 'rest' | 'offence' | 'goal' | 'approach';

/** One option of a control, with what it does compared with the plan as it stands. */
export interface Effect {
  id: string;
  label: string;
  /** The setting now */
  on: boolean;
  /** Change to the chance of getting at least this far (5: the title), in whole points */
  dReach: number[];
  wins: number;
  dWins: number;
  /** Games he plays */
  games: number;
  /** Change to the wear this season puts on his body (positive is worse) */
  dBody: number;
  chips: number;
  /** LeBron's trust and the owner's patience */
  trust: number;
  owner: number;
  /** One plain line on what it means */
  note: string;
  /** Why it cannot be picked now */
  blocked?: string;
}

const lastName = (id: string) => STAR_BY_ID[id].name.split(' ').slice(1).join(' ') || STAR_BY_ID[id].name;

/** The co-star the offence would run through: the best creator who plays, if he has one. */
export function offenceLead(s: GameState): string | null {
  const ids = s.costars.map((c) => c.id).filter((id) => roleOf(s, id) !== 'reserve');
  return ids.sort((a, b) => describeStar(b).profile.creation - describeStar(a).profile.creation)[0] ?? null;
}

export function offenceNow(s: GameState): Usage {
  const rot = s.rotation ?? AUTO_ROTATION;
  return rot.auto ? 'shared' : rot.usage;
}

function setOffence(s: GameState, usage: Usage): GameState {
  const rot = s.rotation ?? AUTO_ROTATION;
  const ids = [...s.costars.map((c) => c.id), ...readyProspects(s)];
  const roles = rot.auto ? Object.fromEntries(ids.map((id) => [id, roleOf(s, id)])) : { ...rot.roles };
  const next: Rotation = { ...rot, auto: false, roles, usage };
  // Back to a plain, shared rotation: that is the automatic one.
  const plain = usage === 'shared' && rot.closing === 'balanced' && !rot.bench && ids.every((id) => roleOf(s, id, next) === roleOf(s, id, AUTO_ROTATION));
  return setRotation(s, plain ? AUTO_ROTATION : next);
}

const bodyOf = (s: GameState) => projectPlan(s, minutesPlan(s));

const EASIER: Ask = { kind: 'retool', levels: 1 };

/** The most chips the owner pays today for a promise one step higher (0 when he will not). */
export function chipsForMore(s: GameState): number {
  const a = ownerAnswer(s, { kind: 'stretch', levels: 1, want: 'assets', amount: 99 });
  return a.problems.length ? 0 : a.terms?.injection ?? 0;
}

const harder = (s: GameState): Ask => ({ kind: 'stretch', levels: 1, want: 'assets', amount: chipsForMore(s) });

/** What the owner expects this season, in words (one step more when the team is very strong). */
export function goalLabel(s: GameState): string {
  return TARGET_LABEL[effectiveTarget(currentMandate(s) ?? defaultMandate(s), s.cast)];
}

/** Use a control. Goals and approaches are one-time: they are agreed or done at once. */
export function pull(s: GameState, lever: Lever, id: string): GameState {
  if (lever === 'minutes') return setMinutes(s, { ...minutesPlan(s), target: Number(id) as MinutesPlan['target'] });
  if (lever === 'rest') return setMinutes(s, { ...minutesPlan(s), b2b: id === 'on' ? 'rest' : 'play' });
  if (lever === 'offence') return setOffence(s, id as Usage);
  if (blockedBy(s)) return s;
  if (lever === 'goal') return id === 'his' ? acceptMandate(s) : acceptMandate(proposeMandate(s, id === 'easier' ? EASIER : harder(s)).state);
  return id === 'self' ? s : choose(s, 'roster', id);
}

/** Asking for something he refuses costs patience, so a goal he would refuse is never offered. */
function goalBlocked(s: GameState, ask: Ask): string | undefined {
  const a = ownerAnswer(s, ask);
  if (a.problems.length) return a.problems[0];
  if (a.answer === 'no' || (ask.kind === 'stretch' && !ask.amount)) return ask.kind === 'retool' ? 'The owner will not lower the bar this summer.' : 'The owner will not pay for a bigger promise this summer.';
  return undefined;
}

function options(s: GameState, lever: Lever): { id: string; label: string; on: boolean; note?: string; blocked?: string }[] {
  const plan = minutesPlan(s);
  if (lever === 'minutes') return TARGETS.map((t) => ({ id: String(t), label: String(t), on: plan.target === t }));
  if (lever === 'rest')
    return [
      { id: 'on', label: 'Rest him on back-to-backs', on: plan.b2b === 'rest' },
      { id: 'off', label: 'Play him every night', on: plan.b2b !== 'rest' },
    ];
  if (lever === 'offence') {
    const now = offenceNow(s);
    const lead = offenceLead(s);
    const out = [
      { id: 'lebron', label: 'LeBron', on: now === 'lebron', note: 'He has the ball on every big possession. He scores more and wears down faster.' },
      { id: 'shared', label: 'Shared', on: now === 'shared' || (now === 'costar' && !lead), note: 'LeBron and his co-stars take turns.' },
    ];
    if (lead) out.push({ id: 'costar', label: lastName(lead), on: now === 'costar', note: `${lastName(lead)} runs the offence. LeBron scores less and saves his legs.` });
    return out;
  }
  if (lever === 'goal') {
    const m = currentMandate(s) ?? defaultMandate(s);
    const base = defaultMandate(s);
    // The goal as it will be judged: one step more when the team is very strong.
    const label = (ask: Ask | null) => TARGET_LABEL[effectiveTarget((ask && ownerAnswer(s, ask).terms) || base, s.cast)];
    const at = !m.agreed || m.kind === 'default' || m.kind === 'plan' ? 'his' : m.target < base.target ? 'easier' : m.target > base.target ? 'harder' : 'his';
    const more = chipsForMore(s);
    return [
      { id: 'easier', label: label(EASIER), on: at === 'easier', note: 'An easier goal, and less money for players.', blocked: goalBlocked(s, EASIER) },
      { id: 'his', label: label(null), on: at === 'his', note: 'What he expects anyway.' },
      { id: 'harder', label: label(harder(s)), on: at === 'harder', note: `He gives you ${chipCount(more)} now. Miss it and he will be angrier.`, blocked: goalBlocked(s, harder(s)) },
    ];
  }
  const item = s.inbox.find((i) => i.id === 'roster');
  const picked = item?.resolved?.choiceId;
  const list = EVENTS.roster.choices(s);
  const row = (id: string, label: string, note: string) => {
    const c = list.find((x) => x.id === id);
    const need = c?.needAssets ?? 0;
    return { id, label, on: picked === id, note, blocked: picked ? (picked === id ? undefined : 'You already chose for this summer.') : need > s.assets ? `Needs ${chipCount(need)}. You have ${Math.round(s.assets)}.` : undefined };
  };
  return [
    row('vets', 'Sign veterans', 'Three steady role players join the bench.'),
    row('draft', 'Build through youth', actAt(s.idx).n === 1 ? 'Young players get the minutes. Slow and cheap.' : 'Young players get the minutes. LeBron would rather win now.'),
    row('hold', 'Save chips', 'Sign nobody and save up for a bigger move. LeBron does not love it.'),
    { id: 'self', label: 'I’ll do it myself', on: !picked || picked === 'self' || picked === 'desk', note: 'No help and no cost. You make every move.', blocked: picked && picked !== 'self' && picked !== 'desk' ? 'You already chose for this summer.' : undefined },
  ];
}

/** Every option of a control with its effect against the plan as it stands. Same luck for all of them, so the differences are effects. */
export function leverEffects(prev: GameState, lever: Lever): Effect[] {
  const s = carryOver(prev);
  const now = outcome(s);
  const body = bodyOf(s);
  return options(s, lever).map((o) => {
    const h = o.on || o.blocked ? s : pull(s, lever, o.id);
    const x = h === s ? now : outcome(h);
    const b = h === s ? body : bodyOf(h);
    return {
      id: o.id,
      label: o.label,
      on: o.on,
      dReach: x.reach.map((v, k) => points(v) - points(now.reach[k])),
      wins: x.wins,
      dWins: winsBetween(now.wins, x.wins),
      games: b.games,
      dBody: Math.round((b.wearGain - body.wearGain) * 10) / 10,
      chips: Math.round(h.assets - s.assets),
      trust: Math.round(h.trust - s.trust) - (lever === 'minutes' ? lightCost(h) - lightCost(s) : 0),
      owner: Math.round(h.patience - s.patience),
      note: o.note ?? '',
      blocked: o.blocked,
    };
  });
}

/** What a light plan will cost with LeBron when the season starts (the trainer memo's price: he wants to play). */
export function lightCost(s: GameState): number {
  return isOpen(s, 'workload') && effectiveWorkload(s) === 'managed' && actAt(s.idx).n !== 4 ? 2 : 0;
}

/** What his season's plan does to him, for the line under the minutes. */
export function minutesNote(s: GameState): { games: number; len: number; body: string; under65: boolean } {
  const p = bodyOf(carryOver(s));
  return { games: p.games, len: p.len, under65: p.under65, body: p.wearGain >= 3 ? 'wears him down a lot' : p.wearGain >= 1 ? 'wears him down a little' : p.wearGain > -0.5 ? 'keeps his body about where it is' : 'lets his body recover' };
}

// ---------------------------------------------------------------------------
// What changed
// ---------------------------------------------------------------------------

export interface Change {
  reach: number[];
  wins: number;
  chips: number;
  trust: number;
  owner: number;
}

/** The gap between two win totals as they are shown (whole wins), or the half win the rounding hides. */
export function winsBetween(a: number, b: number): number {
  const d = Math.round((b - a) * 10) / 10;
  return Math.round(b) - Math.round(a) || Math.max(-0.5, Math.min(0.5, d));
}

export function changeBetween(a: GameState, b: GameState): Change {
  const x = outcome(carryOver(a));
  const y = outcome(carryOver(b));
  return { reach: y.reach.map((v, k) => points(v) - points(x.reach[k])), wins: winsBetween(x.wins, y.wins), chips: Math.round(b.assets - a.assets), trust: Math.round(b.trust - a.trust), owner: Math.round(b.patience - a.patience) };
}

const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`;

/** "+2 wins", "−½ win", or "same": a change in expected wins in plain words. */
export function winsWord(d: number): string {
  const a = Math.abs(d);
  if (a < 0.15) return 'Same';
  const n = a < 0.75 ? '½' : String(Math.round(a));
  return `${d > 0 ? '+' : '−'}${n} ${n === '½' || n === '1' ? 'win' : 'wins'}`;
}

export const chipsWord = (n: number): string => `${signed(n)} ${Math.abs(n) === 1 ? 'chip' : 'chips'}`;

/** "+4%, +3 wins, −12 chips, LeBron −4": what an action did, for the line under the big number. */
export function changeLine(c: Change, goal: Goal = 5): string {
  return [
    goal && c.reach[goal] ? `${signed(c.reach[goal])}%` : '',
    Math.abs(c.wins) >= 0.15 ? winsWord(c.wins) : '',
    c.chips ? chipsWord(c.chips) : '',
    c.trust ? `LeBron ${signed(c.trust)}` : '',
    c.owner ? `owner ${signed(c.owner)}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}
