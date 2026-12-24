/**
 * One list of everyone he could add now, and ready-made deals for each: traded
 * for or signed, stars and bench players alike.
 *
 * It decides nothing new. Prices, answers and signing chances come from the trade
 * desk and the free-agency board; this module only looks for packages they accept
 * and works out what each one does. Nothing here touches the save's rng until a
 * deal is applied.
 */
import { benchLabel, sortBench } from './bench';
import { seasonLength, teamLabel } from './data';
import { expectedWins82 } from './engine';
import { OFFER_TIERS, faStatus, freeAgents, rolePlayers, roleProblems, signRolePlayer, signingChance, submitBid, type Chance, type FreeAgent, type Offer, type Pitch } from './freeagency';
import { MAX_COSTARS, onRoster, whereIs } from './league';
import { outcome, type Outcome } from './plan';
import { ageOf, describeStar } from './players';
import { expectedCast, type Roster } from './scouting';
import { floorMod } from './rotation';
import { STAR_BY_ID } from './stars';
import { COLD_MULT, PLAYER_BACK, PREFS, applyTrade, askingPrice, buyRolePlayer, evaluate, isCold, market, marketContext, marketStatus, projectCast, reaction, roleMarket, rosterAfter, teamMode, valueTo, windowStatus, type Ctx, type Listing, type Trade } from './trades';
import type { BenchPlayer, GameState } from './types';

const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const chips = (n: number) => `${n} ${n === 1 ? 'chip' : 'chips'}`;
const last = (id: string) => STAR_BY_ID[id].name.split(' ').slice(1).join(' ') || STAR_BY_ID[id].name;

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export type Way = 'trade' | 'sign';

export interface Target {
  id: string;
  name: string;
  pos: string;
  age: number;
  /** His team now (none for an unsigned bench player) */
  teamId?: string;
  way: Way;
  kind: 'star' | 'bench';
  /** Wins the team gains this season by getting him that way (or, when you cannot, by adding him to it) */
  wins: number;
  /** The same without the ceiling on a season's wins: sorts the list for a team already near it */
  rank: number;
  /** The co-star he would replace when the team is full */
  replaces?: string;
  /** The cheapest way to get him, in words, and its chips */
  cost: string;
  chips: number;
  can: boolean;
  /** Why not, in a few plain words */
  why?: string;
}

/** Expected wins of a roster this season (quick: no playoffs), and its strength without the ceiling on wins. */
function winsOf(s: GameState, costars: string[], depth: number): { wins: number; strength: number } {
  const r: Roster = { costars, depth };
  const h: GameState = { ...s, costars: costars.map((id) => s.costars.find((c) => c.id === id) ?? { id, since: s.idx }), depth };
  const x = expectedWins82(h, expectedCast(h, r, h.idx, h.coach ? floorMod(h, costars) : undefined));
  // At the deadline only the games left can change.
  const run = s.phase === 'midseason' && s.run?.idx === s.idx ? s.run : null;
  const len = seasonLength(s.idx);
  return { wins: (x.wins82 / 82) * (run ? len - run.marks[1] : len), strength: x.rating };
}

type Gains = (costars: string[], depth: number) => { wins: number; rank: number };

/** What another roster gains on this one. */
function gains(s: GameState): Gains {
  const now = winsOf(s, s.costars.map((c) => c.id), s.depth);
  return (costars, depth) => {
    const x = winsOf(s, costars, depth);
    return { wins: r1(x.wins - now.wins), rank: r1(x.strength - now.strength) };
  };
}

/** The co-star the team would miss least among those he can still trade. */
function weakest(s: GameState): string | null {
  const locked = windowStatus(s).acquired;
  const ids = s.costars.map((c) => c.id);
  return ids.filter((id) => !locked.includes(id)).map((id) => ({ id, w: winsOf(s, ids.filter((x) => x !== id), s.depth).strength })).sort((a, b) => b.w - a.w)[0]?.id ?? null;
}

const lists = new WeakMap<GameState, Target[]>();

/** Everyone he could add now, best first. A player he cannot get says why. */
export function targets(s: GameState): Target[] {
  let out = lists.get(s);
  if (!out) {
    out = build(s);
    lists.set(s, out);
  }
  return out;
}

function build(s: GameState): Target[] {
  if (s.phase !== 'offseason' && s.phase !== 'midseason') return [];
  const ctx = marketContext(s);
  const mine = s.costars.map((c) => c.id);
  const full = mine.length >= MAX_COSTARS;
  const out = full ? weakest(s) : null;
  const wins = gains(s);
  const list: Target[] = [];
  // Signings are a summer matter: at the deadline everyone is under contract.
  const free = new Map((s.phase === 'offseason' ? freeAgents(s) : []).map((f) => [f.id, f]));
  const signing = faStatus(s);
  for (const l of market(s)) {
    const base = { id: l.id, name: STAR_BY_ID[l.id].name, pos: l.pos, age: l.age, teamId: l.teamId, kind: 'star' as const, ...wins([...mine.filter((x) => x !== out), l.id], s.depth), replaces: out ?? undefined };
    const f = free.get(l.id);
    // Out of contract: he signs, unless he has already said no or you cannot offer him anything.
    const sign = f && !f.bid ? signTarget(s, f, signing.open ? undefined : closedWhy(s), full) : null;
    if (sign?.can) {
      list.push({ ...base, way: 'sign', ...sign });
      continue;
    }
    const trade = tradeTarget(s, l, ctx, out, wins);
    if (sign && !trade.can) list.push({ ...base, way: 'sign', ...sign });
    else list.push({ ...base, way: 'trade', ...trade });
  }
  const win = windowStatus(s);
  for (const { player: p, price } of roleMarket(s)) {
    list.push({ id: p.id, name: benchName(p, s.idx), pos: p.pos, age: ageOfBench(p, s.idx), teamId: p.from, way: 'trade', kind: 'bench', ...wins(mine, Math.min(100, s.depth + p.value)), cost: chips(price), chips: price, can: win.open && price <= s.assets, why: !win.open ? closedWhy(s) : price > s.assets ? short(s, price) : undefined });
  }
  if (s.phase === 'offseason') {
    for (const p of rolePlayers(s)) {
      if (p.signed) continue;
      const no = roleProblems(s, p)[0];
      list.push({ id: p.id, name: p.archetype, pos: p.desc.pos, age: p.age, way: 'sign', kind: 'bench', ...wins(mine, Math.min(100, s.depth + p.value)), cost: chips(p.ask), chips: p.ask, can: !no, why: !no ? undefined : !signing.open ? closedWhy(s) : p.ask > s.assets ? short(s, p.ask) : p.kind === 'mle' ? 'You have used your one bigger bench signing.' : 'You have signed enough small deals this summer.' });
    }
  }
  return list.sort((a, b) => b.wins - a.wins || b.rank - a.rank || a.chips - b.chips || a.name.localeCompare(b.name));
}

const benchName = (p: BenchPlayer, idx: number) => {
  const t = benchLabel(p, idx, '').replace(/^\d+-year-old /, '');
  return t[0].toUpperCase() + t.slice(1);
};
const ageOfBench = (p: BenchPlayer, idx: number) => Number(benchLabel(p, idx, '').split('-')[0]);

const short = (s: GameState, need: number) => `You are ${chips(need - Math.round(s.assets))} short.`;

/** Why nothing can be done right now, in plain words. */
function closedWhy(s: GameState): string {
  const w = windowStatus(s);
  if (s.inbox.some((i) => !i.resolved) && !w.open && w.left > 0) return 'Answer the message on the Season tab first.';
  if (w.left === 0) return `You have made both of your trades this ${w.name === 'summer' ? 'summer' : 'deadline'}.`;
  return 'Not open right now.';
}

function tradeTarget(s: GameState, l: Listing, ctx: Ctx, out: string | null, gain: Gains): Pick<Target, 'cost' | 'chips' | 'can' | 'why'> & Partial<Target> {
  const no = (why: string) => ({ cost: '', chips: 0, can: false, why });
  if (l.status === 'untouchable') return no(`${teamLabel(l.teamId, s.idx)} will not trade him.`);
  if (!windowStatus(s).open) return no(closedWhy(s));
  const plans = shapes(s, l.id, l.teamId, ctx, out);
  const mine = s.costars.map((c) => c.id);
  const fits = plans.filter((t) => t.assets <= s.assets).map((t) => ({ t, g: gain([...mine.filter((x) => !t.give.includes(x)), l.id], s.depth - t.depth) }));
  if (fits.length) {
    // The price shown is the package that leaves the best team: what you see is what you get.
    const best = fits.sort((a, b) => b.g.rank - b.t.assets * CHIP - (a.g.rank - a.t.assets * CHIP))[0];
    return { cost: packageLabel(s, best.t), chips: best.t.assets, can: true, ...best.g, replaces: best.t.give[0] };
  }
  const close = plans.sort((a, b) => a.assets - b.assets)[0];
  if (!close) return no('Players you just got cannot be traded again until the next window.');
  return { cost: packageLabel(s, close), chips: close.assets, can: false, why: short(s, close.assets) };
}

/** Wins a chip is worth when two packages are compared: about what a chip buys on the bench. */
const CHIP = 0.12;

/** Below this chance to say yes, a free agent is not somebody he can get. He can still try from the player's card. */
const LONG_SHOT = 0.1;

function signTarget(s: GameState, f: FreeAgent, closed: string | undefined, full: boolean): Pick<Target, 'cost' | 'chips' | 'can' | 'why' | 'replaces'> {
  const no = (why: string) => ({ cost: '', chips: 0, can: false, why });
  if (closed) return no(closed);
  if (full) return no('Your team is full. Trade a co-star first.');
  const offers = offersFor(s, f);
  const ok = offers.filter((o) => !o.c.problems.length);
  if (ok.length) {
    const cheap = [...ok].sort((a, b) => a.c.cost - b.c.cost || b.c.chance - a.c.chance)[0];
    const best = Math.max(...ok.map((o) => o.c.chance));
    if (best < LONG_SHOT) return { ...no(`Almost no chance he says yes (${pct(best)}).`), chips: cheap.c.cost, replaces: undefined };
    const one = ok.every((o) => o.c.cost === cheap.c.cost);
    return { cost: `${one ? '' : 'from '}${chips(cheap.c.cost)}, ${ok.length > 1 ? 'up to ' : ''}${pct(best)} chance`, chips: cheap.c.cost, can: true, replaces: undefined };
  }
  if (faStatus(s).bidsLeft <= 0) return no('You have made your three offers this summer.');
  return no(signWhy(s, offers));
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function signWhy(s: GameState, offers: { c: Chance }[]): string {
  const cost = Math.min(...offers.map((o) => o.c.cost));
  if (cost > s.assets) return short(s, cost);
  return 'Your payroll has no room for the contract he wants.';
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

/**
 * The fewest chips (negative: chips back) that turn each package into a yes, on the
 * trade desk's own arithmetic. `readyDeals` checks every one with the desk itself.
 */
function pricer(s: GameState, id: string, teamId: string, ctx: Ctx): (t: Trade) => Trade {
  const mode = teamMode(s, teamId, ctx);
  const pref = PREFS[mode];
  const relief = marketStatus(s, id, ctx).status === 'block' || mode === 'rebuilding';
  const ask = askingPrice(s, id, ctx);
  const mult = isCold(s, teamId) ? COLD_MULT : 1;
  return (t) => {
    const fixed = t.depth * pref.depth + t.give.reduce((a, g) => a + valueTo(s, g, teamId, ctx, relief).value * PLAYER_BACK, 0);
    const yes = (n: number) => Math.round(fixed + Math.max(0, n) * pref.assets) >= (ask + Math.max(0, -n)) * mult;
    let n = 0;
    if (yes(0)) while (t.give.length && n > -60 && yes(n - 1)) n--;
    else while (n < 200 && !yes(n)) n++;
    // One or two chips back is small change nobody argues about.
    return { ...t, assets: n < 0 && n > -3 ? 0 : n };
  };
}

/** Bench groups worth offering: the best one, two and three (a good player opens more doors than three small ones). */
function benchGroups(s: GameState): BenchPlayer[][] {
  const b = sortBench((s.bench ?? []).filter((p) => p.value > 0), s.idx);
  return [b.slice(0, 1), b.slice(0, 2), b.slice(0, 3)].filter((g, k) => g.length === k + 1 && g.reduce((a, p) => a + p.value, 0) <= s.depth);
}

/** Every package shape for a player at its fewest chips: chips only, one co-star, bench players. */
function shapes(s: GameState, id: string, teamId: string, ctx: Ctx, out: string | null): Trade[] {
  const locked = windowStatus(s).acquired;
  const full = s.costars.length >= MAX_COSTARS;
  const base: Trade = { teamId, get: [id], give: [], assets: 0, depth: 0 };
  const price = pricer(s, id, teamId, ctx);
  const list: Trade[] = [];
  if (!full) list.push(price(base));
  for (const c of s.costars) if (!locked.includes(c.id)) list.push(price({ ...base, give: [c.id] }));
  const give = full ? (out && !locked.includes(out) ? [out] : null) : [];
  if (give) for (const g of benchGroups(s)) list.push(price({ ...base, give, depth: g.reduce((a, p) => a + p.value, 0), bench: g.map((p) => p.id) }));
  return list;
}

const NUMBER = ['', 'A bench player', 'Two bench players', 'Three bench players'];

function packageLabel(_s: GameState, t: Trade): string {
  const n = t.bench?.length ?? 0;
  const parts = [...t.give.map(last), n ? (t.give.length ? NUMBER[n].toLowerCase() : NUMBER[n]) : '', t.assets > 0 ? chips(t.assets) : ''].filter(Boolean);
  return `${parts.join(' + ') || 'Nothing'}${t.assets < 0 ? `, and you get ${chips(-t.assets)}` : ''}`;
}

// ---------------------------------------------------------------------------
// Ready-made deals
// ---------------------------------------------------------------------------

export interface Side {
  title: number;
  reach: number[];
  wins: number;
}

export interface ReadyDeal {
  id: string;
  way: Way;
  target: string;
  /** "38 chips", "Bosh + 6 chips", "3 years, 14 chips" */
  label: string;
  /** Who leaves, in words (empty when only chips go) */
  out: string;
  /** What he costs in chips (negative: you get chips) */
  chips: number;
  chipsLeft: number;
  /** 1 for a trade they accept as it stands; the signing chance for a free agent */
  chance: number;
  before: Side;
  after: Side;
  trust: number;
  owner: number;
  /** It can be done now. When not, `missing` says what it lacks. */
  ok: boolean;
  missing?: string;
  trade?: Trade;
  offer?: Offer;
  /** A bench player, bought or signed */
  bench?: string;
}

const side = (o: Outcome): Side => ({ title: o.title, reach: o.reach, wins: o.wins });

/** Up to three ways to get a player, each one accepted as it stands (or with its signing chance). If nothing works, the closest thing and what it lacks. */
export function readyDeals(s: GameState, id: string): ReadyDeal[] {
  if (!STAR_BY_ID[id]) return benchDeals(s, id);
  const t = targets(s).find((x) => x.id === id);
  if (!t || onRoster(s, id)) return [];
  if (t.way === 'sign') return signDeals(s, id);
  // A player his team will not move has no closest thing.
  return marketStatus(s, id).status === 'untouchable' ? [] : tradeDeals(s, id);
}

function tradeDeals(s: GameState, id: string): ReadyDeal[] {
  const ctx = marketContext(s);
  const teamId = whereIs(s, STAR_BY_ID[id]);
  if (!teamId) return [];
  const before = side(outcome(s));
  const deal = (t: Trade): ReadyDeal => {
    const after = rosterAfter(s, t);
    const r = reaction(s, t, projectCast(s, after));
    after.trust = clamp(s.trust + r.trust);
    const e = evaluate(s, t, ctx);
    const ok = e.valid && e.accepted;
    const bench = (s.bench ?? []).filter((p) => t.bench?.includes(p.id));
    return {
      id: `t:${id}:${t.give.join(',')}:${t.bench?.join(',') ?? ''}:${t.assets}`,
      way: 'trade',
      target: id,
      label: packageLabel(s, t),
      out: [...t.give.map((g) => STAR_BY_ID[g].name), ...bench.map((p) => `your ${benchLabel(p, s.idx, '')}`)].join(', '),
      chips: t.assets,
      chipsLeft: Math.round(s.assets - t.assets),
      chance: 1,
      before,
      after: side(outcome(s, after)),
      trust: r.trust,
      owner: r.patience,
      ok,
      missing: ok ? undefined : whyNot(s, t, e.problems),
      trade: t,
    };
  };
  const all = shapes(s, id, teamId, ctx, s.costars.length >= MAX_COSTARS ? weakest(s) : null);
  const can = all.filter((t) => {
    const e = evaluate(s, t, ctx);
    return e.valid && e.accepted;
  });
  if (!can.length) {
    // The closest thing: the package that asks for the fewest chips he does not have.
    const close = [...all].sort((a, b) => a.assets - b.assets)[0];
    return close ? [deal(close)] : [];
  }
  const deals = can.map(deal);
  const kindOf = (d: ReadyDeal) => (d.trade!.bench?.length ? 'bench' : d.trade!.give.length ? 'costar' : 'chips');
  // The best of each kind, then drop any that only gives up more than another for no better a team.
  const score = (d: ReadyDeal) => d.after.wins + d.after.title * 25 + d.chipsLeft * CHIP + d.trust * 0.1;
  let best = (['chips', 'costar', 'bench'] as const).map((k) => deals.filter((d) => kindOf(d) === k).sort((a, b) => score(b) - score(a))[0]).filter(Boolean);
  // When one way makes the team better, a way that makes it worse is only noise.
  const helps = (d: ReadyDeal) => d.after.wins >= d.before.wins;
  if (best.some(helps)) best = best.filter(helps);
  return prune(best, (a, b) => a.after.wins >= b.after.wins && a.after.title >= b.after.title && a.chipsLeft >= b.chipsLeft && a.trust >= b.trust && a.owner >= b.owner).sort((a, b) => score(b) - score(a));
}

/** Drop every deal another one beats on all counts. */
function prune(list: ReadyDeal[], beats: (a: ReadyDeal, b: ReadyDeal) => boolean): ReadyDeal[] {
  return list.filter((b, i) => !list.some((a, j) => i !== j && beats(a, b) && (!beats(b, a) || j < i)));
}

function whyNot(s: GameState, t: Trade, problems: string[]): string {
  if (!windowStatus(s).open) return closedWhy(s);
  if (t.assets > s.assets) return `You are ${chips(t.assets - Math.round(s.assets))} short of this deal.`;
  return problems[0] ?? 'They say no.';
}

// ---------------------------------------------------------------------------
// Signing
// ---------------------------------------------------------------------------

const TIER_NAME: Record<Offer['tier'], string> = { max: 'the biggest contract', 'near-max': 'a big contract', mid: 'a mid-size contract', min: 'a small contract' };

/** Every offer for a free agent at its best pitch. */
function offersFor(s: GameState, f: FreeAgent): { o: Offer; c: Chance }[] {
  const out: { o: Offer; c: Chance }[] = [];
  const pitches: Pitch[] = f.age <= 26 ? ['costar'] : f.age >= 31 ? ['starter', 'sixth'] : ['costar', 'starter'];
  for (const tier of OFFER_TIERS) {
    if (tier === 'min' && f.age < 33) continue;
    for (let years = 1; years <= f.maxYears; years++) {
      const best = pitches.map((pitch) => ({ o: { id: f.id, tier, years, pitch }, c: signingChance(s, { id: f.id, tier, years, pitch }) })).sort((a, b) => b.c.chance - a.c.chance)[0];
      out.push(best);
    }
  }
  return out;
}

function signDeals(s: GameState, id: string): ReadyDeal[] {
  const f = freeAgents(s).find((x) => x.id === id);
  if (!f) return [];
  const before = side(outcome(s));
  const full = s.costars.length >= MAX_COSTARS;
  const offers = offersFor(s, f);
  const deal = ({ o, c }: { o: Offer; c: Chance }): ReadyDeal => {
    const with_: Roster = { costars: [...s.costars.map((x) => x.id), id].slice(-MAX_COSTARS), depth: s.depth, trust: clamp(s.trust + c.trust) };
    const ok = !c.problems.length;
    return {
      id: `s:${id}:${o.tier}:${o.years}`,
      way: 'sign',
      target: id,
      label: `${TIER_NAME[o.tier][0].toUpperCase()}${TIER_NAME[o.tier].slice(1)}, ${o.years} ${o.years === 1 ? 'year' : 'years'}`,
      out: '',
      chips: c.cost,
      chipsLeft: Math.round(s.assets - c.cost),
      chance: c.chance,
      before,
      after: full ? before : side(outcome(s, with_)),
      trust: c.trust,
      owner: c.patience,
      ok,
      missing: ok ? undefined : !faStatus(s).open ? closedWhy(s) : f.bid ? 'He has already turned you down this summer.' : full ? 'Your team is full. Trade a co-star first.' : faStatus(s).bidsLeft <= 0 ? 'You have made your three offers this summer.' : signWhy(s, offers),
      offer: o,
    };
  };
  const ok = offers.filter((x) => !x.c.problems.length);
  if (!ok.length) return [deal([...offers].sort((a, b) => a.c.cost - b.c.cost || b.c.chance - a.c.chance)[0])];
  const byChance = [...ok].sort((a, b) => b.c.chance - a.c.chance || a.c.cost - b.c.cost);
  const top = byChance[0];
  // The cheapest offer that is not a waste of one of his three bids.
  const fair = ok.filter((x) => x.c.chance >= Math.min(0.12, top.c.chance));
  const cheap = [...fair].sort((a, b) => a.c.cost - b.c.cost || b.c.chance - a.c.chance)[0];
  const mid = byChance.filter((x) => x.c.cost < top.c.cost && x.c.cost > cheap.c.cost && x.c.chance > cheap.c.chance + 0.03 && x.c.chance < top.c.chance - 0.03)[0];
  const seen = new Set<string>();
  const list = [top, mid, cheap].filter((x): x is { o: Offer; c: Chance } => !!x).map(deal).filter((d) => !seen.has(d.id) && !!seen.add(d.id));
  return prune(list, (a, b) => a.chance >= b.chance && a.chips <= b.chips && a.owner >= b.owner);
}

// ---------------------------------------------------------------------------
// Bench players
// ---------------------------------------------------------------------------

function benchDeals(s: GameState, id: string): ReadyDeal[] {
  const t = targets(s).find((x) => x.id === id);
  if (!t) return [];
  const h = t.can ? (t.way === 'trade' ? buyRolePlayer(s, id) : signRolePlayer(s, id)).state : s;
  return [{ id: `b:${id}`, way: t.way, target: id, label: t.cost, out: '', chips: t.chips, chipsLeft: Math.round(s.assets - t.chips), chance: 1, before: side(outcome(s)), after: side(outcome(h)), trust: Math.round(h.trust - s.trust), owner: Math.round(h.patience - s.patience), ok: t.can, missing: t.why, bench: id }];
}

// ---------------------------------------------------------------------------
// Doing it
// ---------------------------------------------------------------------------

export interface ReadyResult {
  state: GameState;
  ok: boolean;
  /** He is on the team now (a free agent can still say no) */
  joined: boolean;
  message: string;
}

/** Do a ready-made deal through the trade desk or the free-agency board, with all of their checks. */
export function applyReady(prev: GameState, d: ReadyDeal): ReadyResult {
  const t = targets(prev).find((x) => x.id === d.target);
  const name = STAR_BY_ID[d.target]?.name ?? t?.name ?? 'He';
  if (d.bench) {
    const r = d.way === 'trade' ? buyRolePlayer(prev, d.bench) : signRolePlayer(prev, d.bench);
    return { state: r.state, ok: r.ok, joined: r.ok, message: r.ok ? `${name} joins your bench.` : d.missing ?? r.message };
  }
  if (d.trade) {
    const r = applyTrade(prev, d.trade);
    return { state: r.state, ok: r.ok, joined: r.ok, message: r.ok ? `${name} joins. ${d.out ? `${d.out[0].toUpperCase()}${d.out.slice(1)} ${d.trade.give.length + (d.trade.bench?.length ?? 0) > 1 ? 'go' : 'goes'} to ${teamLabel(d.trade.teamId, prev.idx)}.` : ''}`.trim() : r.message };
  }
  if (d.offer) {
    const r = submitBid(prev, d.offer);
    const f = freeAgents(prev).find((x) => x.id === d.target);
    return { state: r.state, ok: r.ok, joined: !!r.signed, message: !r.ok ? r.message : r.signed ? `${name} said yes. He signs for ${d.offer.years} ${d.offer.years === 1 ? 'year' : 'years'}.` : `${name} said no and signed with ${f ? teamLabel(f.dest, prev.idx) : 'another team'}. It cost you no chips.` };
  }
  return { state: prev, ok: false, joined: false, message: 'Nothing to do.' };
}

/** What a player brings, in one plain line. */
export function bringsLine(id: string, idx: number): string {
  const p = describeStar(id);
  const g = p.profile;
  const good: string[] = [];
  if (g.shooting >= 8) good.push('great shooting');
  if (g.creation >= 8) good.push('playmaking');
  if (g.defence >= 8) good.push('tough defence');
  if (g.rim >= 8) good.push('shot blocking');
  if (g.rebounding >= 8) good.push('rebounding');
  const bad: string[] = [];
  if (g.shooting <= 3) bad.push('cannot shoot from distance');
  if (g.defence <= 3) bad.push('is weak on defence');
  if (g.durability <= 4) bad.push('gets hurt a lot');
  if (g.ballNeed >= 9) bad.push('needs the ball a lot');
  const say = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
  const line = good.length ? `Brings ${say(good.slice(0, 3))}.` : ageOf(p, idx) <= 23 ? 'Young, with room to grow.' : 'Does a bit of everything.';
  return bad.length ? `${line} But he ${say(bad.slice(0, 2))}.` : line;
}

/** Wins each co-star is worth to the team as it stands: what it would lose without him this season. */
export function starWins(s: GameState): Record<string, number> {
  const ids = s.costars.map((c) => c.id);
  const now = winsOf(s, ids, s.depth).wins;
  return Object.fromEntries(ids.map((id) => [id, r1(now - winsOf(s, ids.filter((x) => x !== id), s.depth).wins)]));
}
