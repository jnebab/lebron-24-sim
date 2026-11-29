/**
 * The owner: a yearly mandate (a target, a payroll budget and a horizon) that you
 * accept or negotiate, his profile, and his verdict at the end of the season.
 *
 * The default mandate is the expectation the season used to apply silently: in
 * Act 1 the bar climbs from "missing the playoffs is fine" to "win a round", in
 * Acts 2 and 3 it is the conference finals and in Act 4 the playoffs, one round
 * more in Acts 2 to 4 when the supporting cast ends the season at 65 or better (an
 * expensive roster). Negotiating moves that bar against budget, picks, patience
 * and LeBron's trust, at prices shown before you ask.
 *
 * Everything here is deterministic from state: the owner's answer never rolls a
 * die, and the on-track estimate uses the projection's private generator, so
 * looking never moves the save's rng. Owners are fictional roles, not real people.
 */
import { FIRST_YEAR, SEASONS, actAt, teamName } from './data';
import { cachedProjection, capSheet } from './freeagency';
import { hash } from './players';
import type { Choice, EventDef, GameState, Mandate, MandateResult, OwnerState, PlayoffLevel, Target } from './types';

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;
const half = (n: number) => Math.round(n * 2) / 2;

/** Cap-sheet lines (the same numbers as the free-agency board). */
const CAP = 9;
const TAX = 12;
/** Proposals you can put to the owner each summer. */
export const MAX_ASKS = 3;
/** A cast this good at season's end raises the default mandate by one round (Acts 2-4). */
export const RAISE_CAST = 65;
/** Patience per level of result against the target (before the profile's weight). */
export const PER_LEVEL = 7;

export const TARGET_LABEL: Record<Target, string> = {
  0: 'Missing the playoffs is fine',
  1: 'Make the playoffs',
  2: 'Win a playoff round',
  3: 'Reach the conference finals',
  4: 'Reach the Finals',
  5: 'Win the title',
};
export const TARGET_SHORT: Record<Target, string> = { 0: 'no target', 1: 'playoffs', 2: 'win a round', 3: 'conference finals', 4: 'Finals', 5: 'title' };

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export type ProfileKey = 'patient' | 'spender' | 'frugal' | 'meddling';

export interface OwnerProfile {
  key: ProfileKey;
  label: string;
  blurb: string;
  /** Default payroll ceiling, in units */
  budget: number;
  /** Patience per unit of payroll added past the ceiling */
  overrun: number;
  /** Weight on each level missed, and on each level exceeded */
  miss: number;
  met: number;
  /** Where his patience drifts each year */
  neutral: number;
  /** How the levers sit with him (added to his willingness) */
  stretchBudget: number;
  stretchAssets: number;
  retool: number;
  plan: number;
}

export const PROFILES: Record<ProfileKey, OwnerProfile> = {
  patient: {
    key: 'patient',
    label: 'Patient, small market',
    blurb: 'Builds slowly and forgives a bad year, but will not pay far into the tax.',
    budget: 12,
    overrun: 2,
    miss: 0.9,
    met: 0.9,
    neutral: 53,
    stretchBudget: 0,
    stretchAssets: 0,
    retool: 1.5,
    plan: 1.5,
  },
  spender: {
    key: 'spender',
    label: 'Impatient big spender',
    blurb: 'Pays deep into the tax for a contender and punishes failure hard.',
    budget: 14,
    overrun: 1.5,
    miss: 1.25,
    met: 1.1,
    neutral: 50,
    stretchBudget: 1,
    stretchAssets: 0.5,
    retool: -1.5,
    plan: -1,
  },
  frugal: {
    key: 'frugal',
    label: 'Frugal',
    blurb: 'Counts every dollar: payroll past his ceiling costs you dearly, and he would rather pay in picks than in salary.',
    budget: 10.5,
    overrun: 3,
    miss: 1,
    met: 1,
    neutral: 52,
    stretchBudget: -1,
    stretchAssets: 0.5,
    retool: 1,
    plan: 0.5,
  },
  meddling: {
    key: 'meddling',
    label: 'Meddling',
    blurb: 'Wants a big promise every summer and a say in every deal; slow to grant time.',
    budget: 13,
    overrun: 2.5,
    miss: 1.1,
    met: 1,
    neutral: 51,
    stretchBudget: 0.5,
    stretchAssets: 0,
    retool: -1,
    plan: -1.5,
  },
};

const BIG_MARKETS = ['LAL', 'NYK', 'MIA', 'LAC', 'GSW', 'CHI'];
export const bigMarket = (teamId: string) => BIG_MARKETS.includes(teamId);

/** Each franchise's owner, fixed by its market: big markets spend or meddle, small ones are patient or frugal. */
export function ownerProfile(teamId: string): OwnerProfile {
  const x = hash('owner-profile', teamId);
  if (bigMarket(teamId)) return PROFILES[x < 0.5 ? 'spender' : 'meddling'];
  return PROFILES[x < 0.55 ? 'patient' : 'frugal'];
}

/** What a missed level costs and an exceeded one earns, in patience (before goodwill damping). */
export function profileStakes(p: OwnerProfile): { miss: number; met: number } {
  return { miss: Math.round(PER_LEVEL * p.miss), met: Math.round(PER_LEVEL * p.met) };
}

/** One line for scouting views: who owns a destination and what it means. */
export function ownerLine(teamId: string): string {
  const p = ownerProfile(teamId);
  const k = profileStakes(p);
  return `Owner: ${p.label.toLowerCase()}. Budget ${budgetLabel(p.budget).toLowerCase()}; a missed level costs about ${k.miss} patience.`;
}

export function budgetLabel(b: number): string {
  if (b <= CAP) return `Below the cap (${b})`;
  if (b < TAX) return `Under the tax: ${b} units`;
  if (b === TAX) return `Up to the tax line (${TAX})`;
  return `Into the tax by ${r1(b - TAX)}`;
}

export function budgetShort(b: number): string {
  if (b <= CAP) return 'below cap';
  if (b < TAX) return `${b} units`;
  if (b === TAX) return 'tax line';
  return `tax +${r1(b - TAX)}`;
}

// ---------------------------------------------------------------------------
// The mandate
// ---------------------------------------------------------------------------

export function newOwner(): OwnerState {
  return { mandate: null, credit: 0, bonus: 0, plan: null, overrun: 0, history: [] };
}

/** The bar the season used to apply silently: by act, with the cast clause from Act 2 on. */
export function baseTarget(idx: number): { target: Target; raise: boolean } {
  const act = actAt(idx).n;
  const target = act === 1 ? Math.min(2, Math.floor(idx / 2)) : act === 4 ? 1 : 3;
  return { target: target as Target, raise: act !== 1 };
}

/** This summer's default terms for the team he plays for. */
export function defaultMandate(s: GameState): Mandate {
  const base = baseTarget(s.idx);
  const o = s.owner;
  const plan = o?.plan && o.plan.idx === s.idx && o.plan.teamId === s.teamId ? o.plan.bump : 0;
  const prof = ownerProfile(s.teamId);
  return {
    idx: s.idx,
    teamId: s.teamId,
    target: Math.min(5, base.target + plan) as Target,
    raise: base.raise,
    budget: prof.budget + (o?.bonus ?? 0),
    horizon: 'season',
    forgive: 0,
    kind: 'default',
    injection: 0,
    agreed: false,
    rounds: 0,
    log: plan ? [`Year two of the plan: the target is one level higher.`] : [],
  };
}

/** The mandate that binds this season, if any (none outside his current team and season). */
export function currentMandate(s: GameState): Mandate | null {
  const m = s.owner?.mandate;
  return m && m.idx === s.idx && m.teamId === s.teamId ? m : null;
}

/** Keep the owner in step with the season and the team (mutates a draft state). */
export function syncOwner(s: GameState): void {
  s.owner ??= newOwner();
  const o = s.owner;
  const m = o.mandate;
  if (m && m.idx === s.idx && m.teamId === s.teamId) return;
  if (s.phase !== 'offseason' && s.phase !== 'midseason') return;
  if (m && m.teamId !== s.teamId) {
    // A new franchise: a new owner, who has never heard your promises.
    o.credit = 0;
    o.bonus = 0;
    o.plan = null;
  }
  o.mandate = defaultMandate(s);
  o.overrun = 0;
  if (s.phase === 'midseason') o.mandate.agreed = true;
  const item = s.inbox.find((i) => i.id === 'mandate');
  if (item?.resolved) delete item.resolved;
}

/** Target after the cast clause, for a given cast. */
export function effectiveTarget(m: Mandate, cast: number): Target {
  return Math.min(5, m.target + (m.raise && cast >= RAISE_CAST ? 1 : 0)) as Target;
}

export function mandateSummary(m: Mandate): string {
  const parts = [TARGET_LABEL[m.target]];
  if (m.raise && m.target < 5) parts[0] += ` (${TARGET_SHORT[(m.target + 1) as Target]} if the cast ends at ${RAISE_CAST}+)`;
  parts.push(`budget ${budgetLabel(m.budget).toLowerCase()}`);
  if (m.horizon === 'two-year') parts.push(m.forgive >= 1 ? 'two-year plan: a miss this season is forgiven' : 'two-year plan: half of a miss is forgiven');
  if (m.injection) parts.push(`${m.injection} picks & cap from the owner`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Negotiation
// ---------------------------------------------------------------------------

export type Ask =
  | { kind: 'stretch'; levels: 1 | 2; want: 'budget' | 'assets'; amount: number }
  | { kind: 'retool'; levels: 1 | 2 }
  | { kind: 'plan' };

export interface WillPart {
  label: string;
  delta: number;
  note: string;
}

/** How open the owner is to any change this summer, with each reason. */
export function willingness(s: GameState): { score: number; parts: WillPart[] } {
  const parts: WillPart[] = [];
  const add = (label: string, delta: number, note: string) => parts.push({ label, delta: r1(delta), note });
  add('Patience', (s.patience - 50) / 12, `${s.patience} patience: ${s.patience >= 60 ? 'he is in a giving mood' : s.patience <= 35 ? 'he is close to the end of his rope' : 'he is neither warm nor cold'}.`);
  const credit = s.owner?.credit ?? 0;
  add('Your word', credit * 0.75, credit > 0 ? 'You delivered on what you promised.' : credit < 0 ? 'You broke a promise to him, and he remembers.' : 'No track record with him yet.');
  const last = [...(s.owner?.history ?? [])].reverse().find((h) => h.teamId === s.teamId && h.idx === s.idx - 1);
  const recent = last ? clamp(last.gap, -2, 2) * 0.5 : 0;
  add('Last season', recent, !last ? 'No season with him to judge yet.' : last.gap > 0 ? `Beat his target by ${last.gap} ${last.gap === 1 ? 'level' : 'levels'}.` : last.gap < 0 ? `Missed his target by ${-last.gap} ${last.gap === -1 ? 'level' : 'levels'}.` : 'Hit his target exactly.');
  return { score: r1(parts.reduce((a, p) => a + p.delta, 0)), parts };
}

export interface OwnerAnswer {
  answer: 'yes' | 'counter' | 'no';
  /** Terms on a yes (what you asked) or a counter (what he offers) */
  terms: Mandate | null;
  /** Problems that stop the ask (no answer at all) */
  problems: string[];
  why: string[];
  /** What it would take, or what he offers instead */
  take: string;
  score: number;
  /** LeBron's reaction if these terms are agreed */
  trust: number;
  trustWhy: string;
}

/** LeBron's view of a lower target: a prime-years retool costs his trust. */
export function retoolTrust(idx: number, levels: number): { trust: number; why: string } {
  const act = actAt(idx).n;
  if (act === 1) return { trust: 0, why: 'He is young: a development year does not bother him.' };
  if (act === 4) return idx >= 21 ? { trust: -4 * levels, why: 'He has few seasons left and does not want to spend one waiting.' } : { trust: -3 * levels, why: 'He understands, but the clock is loud now.' };
  return { trust: -5 * levels, why: 'A retool in the middle of his prime: he takes it as a lost year.' };
}

function base(s: GameState): Mandate {
  return defaultMandate(s);
}

function standing(s: GameState): Mandate {
  return currentMandate(s) ?? defaultMandate(s);
}

/** The owner's answer to an ask, before you make it. Pure. */
export function ownerAnswer(s: GameState, ask: Ask): OwnerAnswer {
  const m = standing(s);
  const b = base(s);
  const prof = ownerProfile(s.teamId);
  const w = willingness(s);
  const problems: string[] = [];
  if (s.phase !== 'offseason') problems.push('The mandate is set in the summer.');
  if (m.agreed) problems.push('You have agreed this season\'s terms.');
  else if (m.rounds >= MAX_ASKS) problems.push(`You have made ${MAX_ASKS} proposals this summer: accept his terms.`);
  const why = w.parts.filter((p) => p.delta !== 0).map((p) => p.note);
  const big = bigMarket(s.teamId);
  const out = (answer: OwnerAnswer['answer'], terms: Mandate | null, take: string, score: number, trust = 0, trustWhy = ''): OwnerAnswer => ({ answer, terms, problems, why, take, score: r1(score), trust, trustWhy });

  if (ask.kind === 'stretch') {
    if (b.target + ask.levels > 5) problems.push('He cannot expect more than a title.');
    const lever = ask.want === 'budget' ? prof.stretchBudget : prof.stretchAssets;
    const score = w.score + lever + (big ? 0.5 : 0);
    if (lever) why.push(lever > 0 ? `A ${prof.label.toLowerCase()} owner likes ${ask.want === 'budget' ? 'spending for a promise' : 'buying a promise with picks'}.` : `A ${prof.label.toLowerCase()} owner hates adding salary.`);
    if (big) why.push('A big market wants a big promise.');
    const step = ask.want === 'budget' ? clamp(half(0.5 + 0.5 * score), 0, 2) : clamp(Math.round(4 + 3 * score), 0, 12);
    const offered = step * ask.levels;
    const terms = (amount: number): Mandate => ({
      ...b,
      target: Math.min(5, b.target + ask.levels) as Target,
      budget: ask.want === 'budget' ? r1(b.budget + amount) : b.budget,
      injection: ask.want === 'assets' ? Math.round(amount) : 0,
      kind: 'stretch',
      rounds: m.rounds,
      log: m.log,
    });
    const unit = (n: number) => (ask.want === 'budget' ? `${r1(n)} ${n === 1 ? 'unit' : 'units'} of budget` : `${Math.round(n)} picks & cap`);
    if (ask.amount <= offered) return out('yes', terms(ask.amount), `He would go as far as ${unit(offered)} for that promise.`, score);
    if (offered > 0) return out('counter', terms(offered), `He offers ${unit(offered)} for that promise, not ${unit(ask.amount)}.`, score);
    return out('no', null, 'He will not pay anything for a bigger promise right now: raise his patience or deliver on your word first.', score);
  }

  if (ask.kind === 'retool') {
    if (b.target === 0) problems.push('There is no target to lower.');
    const act = actAt(s.idx).n;
    const actMod = act === 1 ? 1 : act === 4 ? 0.5 : -1;
    const score = w.score + prof.retool + actMod + (big ? -0.5 : 0) - (ask.levels - 1) * 1.5;
    why.push(prof.retool > 0 ? `A ${prof.label.toLowerCase()} owner can live with a quiet year.` : `A ${prof.label.toLowerCase()} owner hates a wasted season.`);
    why.push(act === 1 ? 'He is still a teenager: a development year is easy to sell.' : act === 4 ? 'Late in his career, a retool is easier to explain.' : 'In his prime, a retool is hard to sell to the city.');
    const tr = retoolTrust(s.idx, ask.levels);
    const terms = (levels: number, cut: number): Mandate => ({
      ...b,
      target: Math.max(0, b.target - levels) as Target,
      raise: false,
      budget: r1(Math.max(CAP - 1, b.budget - cut * levels)),
      kind: 'retool',
      rounds: m.rounds,
      log: m.log,
    });
    if (score >= 0) return out('yes', terms(ask.levels, 1.5), `He would take a lower target for a lower budget (−${1.5 * ask.levels} units).`, score, tr.trust, tr.why);
    if (score >= -1.5) {
      if (ask.levels === 2) {
        const t1 = retoolTrust(s.idx, 1);
        return out('counter', terms(1, 1.5), 'He offers one level lower, not two.', score, t1.trust, t1.why);
      }
      return out('counter', terms(1, 3), 'He agrees to one level lower only if the budget drops twice as far (−3 units).', score, tr.trust, tr.why);
    }
    return out('no', null, `He needs more patience (about ${Math.ceil((-score) * 12)} points) or a kept promise before he accepts a lower target.`, score);
  }

  // A two-year plan
  if (b.target === 0) problems.push('There is no target to be patient about.');
  if (s.idx >= SEASONS - 1) problems.push('There is no second year left to plan for.');
  const planYear = s.owner?.plan && s.owner.plan.idx === s.idx;
  if (planYear) problems.push('This is already year two of a plan.');
  const lastPlan = (s.owner?.history ?? []).some((h) => h.idx === s.idx - 1 && h.kind === 'plan');
  const score = w.score + prof.plan - (lastPlan ? 3 : 0);
  why.push(prof.plan > 0 ? `A ${prof.label.toLowerCase()} owner respects a plan.` : `A ${prof.label.toLowerCase()} owner wants results this year.`);
  const terms = (forgive: number): Mandate => ({ ...b, horizon: 'two-year', forgive, kind: 'plan', rounds: m.rounds, log: m.log });
  const next = `next season's target goes up one level (${TARGET_SHORT[Math.min(5, baseTarget(s.idx + 1).target + 1) as Target]})`;
  if (score >= 0.5) return out('yes', terms(1), `He would forgive a miss this season; ${next}.`, score);
  if (score >= -1) return out('counter', terms(0.5), `He would forgive half of a miss this season; ${next}.`, score);
  return out('no', null, `He wants results this year. More patience (about ${Math.ceil((0.5 - score) * 12)} points) would change his mind.`, score);
}

function describeAsk(ask: Ask): string {
  if (ask.kind === 'stretch') return `promised ${ask.levels === 1 ? 'one level' : 'two levels'} more for ${ask.want === 'budget' ? `${r1(ask.amount)} units of budget` : `${Math.round(ask.amount)} picks & cap`}`;
  if (ask.kind === 'retool') return `asked for a retool year (${ask.levels === 1 ? 'one level' : 'two levels'} lower)`;
  return 'asked for a two-year plan';
}

/** Make the ask (mutates a draft). Yes agrees the terms; a counter becomes the standing offer; a no costs a point of patience. */
export function proposeInPlace(s: GameState, ask: Ask, resolve = true): OwnerAnswer {
  syncOwner(s);
  const a = ownerAnswer(s, ask);
  if (a.problems.length) return a;
  const m = s.owner.mandate!;
  const rounds = m.rounds + 1;
  const log = [...m.log];
  if (a.answer === 'yes' && a.terms) {
    log.push(`You ${describeAsk(ask)}. He said yes.`);
    s.owner.mandate = { ...a.terms, rounds, log };
    agreeInPlace(s, resolve);
  } else if (a.answer === 'counter' && a.terms) {
    log.push(`You ${describeAsk(ask)}. He countered: ${a.take}`);
    s.owner.mandate = { ...a.terms, rounds, log, agreed: false };
  } else {
    log.push(`You ${describeAsk(ask)}. He said no (−1 patience).`);
    s.patience = clamp(s.patience - 1);
    s.owner.mandate = { ...m, rounds, log };
  }
  return a;
}

export interface OwnerResult {
  state: GameState;
  answer: OwnerAnswer;
  message: string;
}

export function proposeMandate(prev: GameState, ask: Ask): OwnerResult {
  const s = structuredClone(prev);
  const a = proposeInPlace(s, ask);
  if (a.problems.length) return { state: prev, answer: a, message: a.problems[0] };
  const message = a.answer === 'yes' ? `The owner agreed: ${mandateSummary(s.owner.mandate!)}.` : a.answer === 'counter' ? `The owner countered: ${a.take}` : 'The owner said no. His terms stand.';
  return { state: s, answer: a, message };
}

/** Agree the standing terms (mutates a draft): picks the owner put in arrive, LeBron reacts to a retool, a plan books next season's bump. */
export function agreeInPlace(s: GameState, resolve = true): void {
  syncOwner(s);
  const m = s.owner.mandate!;
  if (m.agreed) return;
  const before = { trust: s.trust, assets: s.assets, patience: s.patience };
  m.agreed = true;
  if (m.injection) s.assets = clamp(s.assets + m.injection);
  if (m.kind === 'retool') {
    const levels = baseTarget(s.idx).target + (s.owner.plan?.idx === s.idx ? s.owner.plan.bump : 0) - m.target;
    s.trust = clamp(Math.round(s.trust + retoolTrust(s.idx, Math.max(1, levels)).trust));
  }
  if (m.kind === 'plan') s.owner.plan = { idx: s.idx + 1, teamId: s.teamId, bump: 1 };
  m.log.push(`Agreed: ${mandateSummary(m)}.`);
  if (resolve) {
    const item = s.inbox.find((i) => i.id === 'mandate');
    if (item && !item.resolved) {
      const deltas = (['trust', 'assets', 'patience'] as const).map((key) => ({ key, amount: Math.round(s[key] - before[key]) })).filter((d) => d.amount !== 0);
      item.resolved = { choiceId: 'accept', label: m.kind === 'default' ? 'Accept the owner\'s terms' : 'Agree the negotiated terms', outcome: mandateSummary(m), deltas };
    }
  }
}

export function acceptMandate(prev: GameState): GameState {
  const m = currentMandate(prev);
  if (!m || m.agreed || prev.phase !== 'offseason') return prev;
  const s = structuredClone(prev);
  agreeInPlace(s);
  return s;
}

// ---------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------

/** Payroll units for a roster (the free-agency cap sheet's own count). */
export function payrollOf(s: GameState, costars: string[] = s.costars.map((c) => c.id), depth = s.depth, extra = 0): number {
  return capSheet({ ...s, costars: costars.map((id) => ({ id, since: s.idx })), depth }, extra).payroll;
}

export interface Overrun {
  budget: number;
  before: number;
  after: number;
  /** Units past the higher of the budget and where payroll already stood */
  over: number;
  patience: number;
  line?: string;
}

/** What a move that takes payroll from `before` to `after` costs against the mandate's budget. Pure. */
export function budgetOverrun(s: GameState, before: number, after: number): Overrun {
  const m = currentMandate(s);
  if (!m) return { budget: 0, before, after, over: 0, patience: 0 };
  const line = Math.max(m.budget, before);
  const over = r1(Math.max(0, after - line));
  const patience = over > 0 ? -Math.ceil(over * ownerProfile(s.teamId).overrun) : 0;
  let text: string | undefined;
  if (over > 0) text = before <= m.budget ? `Over the mandate's budget by ${r1(after - m.budget)} units: −${-patience} patience.` : `Already over the mandate's budget; this adds ${over} units: −${-patience} patience.`;
  else if (after > m.budget) text = `Still over the mandate's budget (${m.budget}), but no further: no extra cost.`;
  return { budget: m.budget, before: r1(before), after: r1(after), over, patience, line: text };
}

/** Charge an overrun (mutates a draft). */
export function chargeOverrun(s: GameState, o: Overrun): void {
  if (!o.patience) return;
  s.patience = clamp(s.patience + o.patience);
  s.owner.overrun += -o.patience;
}

// ---------------------------------------------------------------------------
// During the season
// ---------------------------------------------------------------------------

/** Odds of reaching each level from a projection (playoffs, Finals and title are simulated; the rounds between are interpolated). */
export function levelOdds(p: { playoffOdds: number; finalsOdds: number; titleOdds: number }, t: Target): number {
  if (t === 0) return 1;
  if (t === 1) return p.playoffOdds;
  if (t === 4) return p.finalsOdds;
  if (t === 5) return p.titleOdds;
  const a = p.playoffOdds + 0.005;
  const z = p.finalsOdds + 0.005;
  return clamp(a * (z / a) ** ((t - 1) / 3) - 0.005, 0, 1);
}

export interface MandateView {
  mandate: Mandate;
  profile: OwnerProfile;
  effective: Target;
  odds: number;
  track: 'On track' | 'At risk' | 'Off track';
  payroll: number;
}

/** The mandate against the roster as it stands: the target after the clause, and the model's odds of meeting it. Never touches the save's rng. */
export function mandateView(s: GameState): MandateView | null {
  if (s.phase !== 'offseason' && s.phase !== 'midseason') return null;
  const m = currentMandate(s) ?? defaultMandate(s);
  const effective = effectiveTarget(m, s.cast);
  const proj = cachedProjection(s, s.costars.map((c) => c.id), s.depth);
  const odds = levelOdds(proj, effective);
  const track = odds >= 0.5 ? 'On track' : odds >= 0.25 ? 'At risk' : 'Off track';
  return { mandate: m, profile: ownerProfile(s.teamId), effective, odds, track, payroll: payrollOf(s) };
}

// ---------------------------------------------------------------------------
// The verdict
// ---------------------------------------------------------------------------

function goodwill(current: number, amount: number): number {
  if (amount <= 0 || current <= 60) return amount;
  return amount * Math.max(0.4, 1 - (current - 60) / 50);
}

/**
 * The season against the mandate (mutates a draft; called where the season used
 * to apply its hidden expectation). Patience drifts to the owner's neutral, then
 * moves by the result against the target, weighted by his profile; a two-year
 * plan forgives this season's miss; a met stretch target earns credit and budget.
 */
export function ownerVerdict(s: GameState, level: PlayoffLevel): MandateResult {
  syncOwner(s);
  const m = currentMandate(s) ?? defaultMandate(s);
  const o = s.owner;
  const prof = ownerProfile(s.teamId);
  const effective = effectiveTarget(m, s.cast);
  const gap = level - effective;
  const counted = gap < 0 && m.horizon === 'two-year' ? gap * (1 - m.forgive) : gap;
  const stretchMet = m.kind === 'stretch' && gap >= 0;
  const swing = (counted >= 0 ? counted * PER_LEVEL * prof.met : counted * PER_LEVEL * prof.miss) + (level === 5 ? 8 : 0) + (stretchMet ? 4 : 0);
  const before = s.patience;
  s.patience = clamp(s.patience + (prof.neutral - s.patience) * 0.25 + goodwill(s.patience, swing));
  // His trust in your word: a kept stretch promise or a big beat earns it, a miss costs it (a broken stretch promise twice).
  let dc = 0;
  if (stretchMet || gap >= 2) dc = 1;
  if (counted < 0) dc = m.kind === 'stretch' ? -2 : -1;
  o.credit = clamp(Math.trunc(o.credit / 2) + dc, -3, 3);
  o.bonus = stretchMet ? 1 : 0;
  if (o.plan && o.plan.idx <= s.idx) o.plan = null;
  const result: MandateResult = { idx: s.idx, teamId: s.teamId, target: m.target, effective, level, gap, met: gap >= 0, kind: m.kind, budget: m.budget, patience: Math.round(s.patience - before) || 0, overrun: o.overrun };
  o.history = [...o.history.filter((h) => h.idx !== s.idx), result];
  return result;
}

export function resultFor(s: GameState, idx: number): MandateResult | undefined {
  return s.owner?.history.find((h) => h.idx === idx);
}

/** "Mandate: conference finals, met" */
export function resultLine(r: MandateResult): string {
  const what = TARGET_SHORT[r.effective];
  if (r.met) return r.gap > 0 ? `Mandate (${what}) beaten by ${r.gap} ${r.gap === 1 ? 'level' : 'levels'}` : `Mandate (${what}) met`;
  return `Mandate (${what}) missed by ${-r.gap} ${r.gap === -1 ? 'level' : 'levels'}${r.kind === 'plan' ? ', forgiven under the plan' : ''}`;
}

// ---------------------------------------------------------------------------
// The inbox card
// ---------------------------------------------------------------------------

const QUICK: [string, string, Ask][] = [
  ['stretch', 'Promise one level more, for 1.5 units of tax room', { kind: 'stretch', levels: 1, want: 'budget', amount: 1.5 }],
  ['retool', 'Ask for a retool year: one level lower', { kind: 'retool', levels: 1 }],
  ['plan', 'Ask for a two-year plan', { kind: 'plan' }],
];

function quickHint(a: OwnerAnswer): string {
  const lb = a.trust ? ` LeBron: ${a.trust} trust.` : '';
  if (a.answer === 'yes') return `He would agree.${lb}`;
  if (a.answer === 'counter') return `He would counter, and you take it: ${a.take}${lb}`;
  return 'He would say no: his terms stand, and asking costs 1 patience.';
}

/** "The owner's mandate": every summer. Answering it agrees terms; the Owner screen negotiates in detail. */
export const mandateEvent: EventDef = {
  id: 'mandate',
  from: 'Ownership',
  subject: () => "The owner's mandate",
  body: (s) => {
    const m = standing(s);
    const p = ownerProfile(s.teamId);
    const k = profileStakes(p);
    return `My expectations for the season: ${mandateSummary(m)}.\n\nHow I work: ${p.label.toLowerCase()}. ${p.blurb} Miss the target and it costs you about ${k.miss} patience a level; beat it and you earn about ${k.met}. Spending past the budget costs ${p.overrun} patience a unit.${m.rounds ? `\n\nSo far: ${m.log.join(' ')}` : ''}\n\nThe Owner screen in the front office shows every lever and my answer before you ask.`;
  },
  choices: (s) => {
    const m = standing(s);
    const out: Choice[] = [
      {
        id: 'accept',
        label: m.kind === 'default' ? 'Accept his terms' : 'Agree the terms on the table',
        hint: mandateSummary(m),
        run: (st) => {
          agreeInPlace(st, false);
          return `Agreed: ${mandateSummary(st.owner.mandate!)}.`;
        },
      },
    ];
    if (m.rounds >= MAX_ASKS || m.agreed || s.phase !== 'offseason') return out;
    for (const [id, label, ask] of QUICK) {
      const a = ownerAnswer(s, ask);
      if (a.problems.length) continue;
      out.push({
        id,
        label,
        hint: quickHint(a),
        run: (st) => {
          const ans = proposeInPlace(st, ask, false);
          if (!st.owner.mandate?.agreed) agreeInPlace(st, false);
          const said = ans.answer === 'yes' ? 'He agreed.' : ans.answer === 'counter' ? `He countered, and you took it: ${ans.take}` : 'He said no; his terms stand.';
          return `${said} Agreed: ${mandateSummary(st.owner.mandate!)}.`;
        },
      });
    }
    return out;
  },
};

/** The summer header line for the mandate screen. */
export function mandateTitle(s: GameState): string {
  return `${teamName(s.teamId)}, summer of ${FIRST_YEAR + s.idx}`;
}
