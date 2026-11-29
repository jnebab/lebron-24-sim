/**
 * Simulated front offices for the owner's mandate and the offers on the desk, used
 * by the policies in autoplay.ts (one call each) for tests and the balance report.
 */
import { actAt } from './data';
import { cachedProjection } from './freeagency';
import { starsContribution } from './league';
import { baseTarget, effectiveTarget, levelOdds, ownerAnswer, defaultMandate, type Ask } from './owner';
import { hash } from './players';
import { acceptOffer, deskOffers, offerState, offerTrade, reaction, rosterAfter, windowStatus } from './trades';
import type { Choice, GameState, Target } from './types';

export type OfficeStyle = 'first' | 'scatter' | 'sensible' | 'savvy';

/**
 * The mandate card, answered sensibly: promise one level more (for tax room) when the
 * model gives at least a 60% chance of reaching it and the owner will pay; ask for a
 * retool or a two-year plan when even his default target looks out of reach and the
 * owner would agree; otherwise accept his terms.
 */
export function mandatePick(s: GameState, choices: Choice[]): number {
  const at = (id: string) => choices.findIndex((c) => c.id === id);
  const m = defaultMandate(s);
  const proj = cachedProjection(s, s.costars.map((c) => c.id), s.depth);
  const eff = effectiveTarget(m, s.cast);
  const now = levelOdds(proj, eff);
  const up = levelOdds(proj, Math.min(5, eff + 1) as Target);
  const answer = (ask: Ask) => ownerAnswer(s, ask).answer;
  const act = actAt(s.idx).n;
  if (at('stretch') >= 0 && eff < 5 && up >= 0.6 && answer({ kind: 'stretch', levels: 1, want: 'budget', amount: 1.5 }) !== 'no') return at('stretch');
  if (at('plan') >= 0 && now < 0.3 && baseTarget(s.idx).target > 0 && answer({ kind: 'plan' }) === 'yes') return at('plan');
  if (at('retool') >= 0 && now < 0.2 && (act === 1 || act === 4) && answer({ kind: 'retool', levels: 1 }) === 'yes') return at('retool');
  return Math.max(0, at('accept'));
}

/** Cast for a roster in a given season, the way the desk counts it (value times fit, plus depth). */
function castAt(ids: string[], depth: number, idx: number): number {
  return depth + starsContribution(ids, idx);
}

/**
 * Offers other teams bring to the desk. `first` takes any that sells it a star for
 * picks (as its desk buys stars at the asking price), `scatter` takes some on a whim, `sensible` only clear upgrades for this
 * season, `savvy` weighs this season, next season and the picks both ways.
 */
export function workOffers(s: GameState, style: OfficeStyle): GameState {
  for (const o of deskOffers(s)) {
    if (!windowStatus(s).open) break;
    if (offerState(s, o).state !== 'open') continue;
    const t = offerTrade(o);
    const after = rosterAfter(s, t);
    const ids = s.costars.map((c) => c.id);
    const gain = castAt(after.costars, after.depth, s.idx) - castAt(ids, s.depth, s.idx);
    const next = castAt(after.costars, after.depth, s.idx + 1) - castAt(ids, s.depth, s.idx + 1);
    const r = reaction(s, t);
    let take = false;
    if (style === 'first') take = t.get.length > 0 && t.give.length === 0;
    else if (style === 'scatter') take = hash('scatter-offer', s.career, o.id) < 0.08;
    else if (style === 'sensible') take = gain >= 3 && next >= 0 && r.patience >= -4 && s.assets - Math.max(0, t.assets) >= 5;
    else take = gain + 0.5 * next + Math.max(0, -t.assets) * 0.3 - Math.max(0, t.assets) * 0.25 >= 3 && r.patience >= -5;
    if (!take) continue;
    const res = acceptOffer(s, o.id);
    if (res.ok) s = res.state;
  }
  return s;
}
