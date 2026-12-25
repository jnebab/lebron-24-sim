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
import { outcome, points, type Goal, type Outcome } from './plan';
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
  /** The first ready-made deal for him (see `readyDeals`), in words, and its chips. When you cannot get him: the closest one. */
  cost: string;
  chips: number;
  can: boolean;
  /** What a bench player adds to the bench */
  value?: number;
  /** Why not, in a few plain words */
  why?: string;
}

/** Work on a state is kept while the screen shows it: a state never changes once it is on screen. */
function kept<T>(make: (s: GameState) => T): (s: GameState) => T {
  const seen = new WeakMap<GameState, { v: T }>();
  return (s) => {
    let hit = seen.get(s);
    if (!hit) seen.set(s, (hit = { v: make(s) }));
    return hit.v;
  };
}

const contextOf = kept(marketContext);

/** Expected wins of a roster this season (quick: no playoffs), and its strength without the ceiling on wins. */
function winsOf(s: GameState, costars: string[], depth: number, trust = s.trust): { wins: number; strength: number } {
  const r: Roster = { costars, depth };
  const h: GameState = { ...s, trust, costars: costars.map((id) => s.costars.find((c) => c.id === id) ?? { id, since: s.idx }), depth };
  const x = expectedWins82(h, expectedCast(h, r, h.idx, h.coach ? floorMod(h, costars) : undefined));
  // At the deadline only the games left can change.
  const run = s.phase === 'midseason' && s.run?.idx === s.idx ? s.run : null;
  const len = seasonLength(s.idx);
  return { wins: (x.wins82 / 82) * (run ? len - run.marks[1] : len), strength: x.rating };
}

type Gains = (costars: string[], depth: number, trust?: number) => { wins: number; rank: number };

/** What another roster gains on this one. */
const gains = kept((s): Gains => {
  const now = winsOf(s, s.costars.map((c) => c.id), s.depth);
  return (costars, depth, trust) => {
    const x = winsOf(s, costars, depth, trust);
    return { wins: r1(x.wins - now.wins), rank: r1(x.strength - now.strength) };
  };
});

/** The co-star the team would miss least among those he can still trade. */
const weakest = kept((s): string | null => {
  const locked = windowStatus(s).acquired;
  const ids = s.costars.map((c) => c.id);
  return ids.filter((id) => !locked.includes(id)).map((id) => ({ id, w: winsOf(s, ids.filter((x) => x !== id), s.depth).strength })).sort((a, b) => b.w - a.w)[0]?.id ?? null;
});

/** Work done in steps, so a screen can spread it out: `finish` does it all at once. */
export type Steps<T> = Generator<void, T>;

function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

const lists = new WeakMap<GameState, Target[]>();

function* listing(s: GameState): Steps<Target[]> {
  let list = lists.get(s);
  if (!list) lists.set(s, (list = yield* build(s)));
  return list;
}

/** Everyone he could add now, most wins first. A player he cannot get says why. */
export const targets = (s: GameState): Target[] => finish(listing(s));

function* build(s: GameState): Steps<Target[]> {
  if (s.phase !== 'offseason' && s.phase !== 'midseason') return [];
  const mine = s.costars.map((c) => c.id);
  const full = mine.length >= MAX_COSTARS;
  const out = full ? weakest(s) : null;
  const wins = gains(s);
  const list: Target[] = [];
  // Signings are a summer matter: at the deadline everyone is under contract.
  const free = new Map((s.phase === 'offseason' ? freeAgents(s) : []).map((f) => [f.id, f]));
  const signing = faStatus(s);
  for (const l of market(s)) {
    yield;
    const base = { id: l.id, name: STAR_BY_ID[l.id].name, pos: l.pos, age: l.age, teamId: l.teamId, kind: 'star' as const, ...wins([...mine.filter((x) => x !== out), l.id], s.depth), replaces: out ?? undefined };
    const f = free.get(l.id);
    // Out of contract: he signs, unless he has already said no or you cannot offer him anything.
    const sign = f && !f.bid ? signTarget(s, f, signing.open ? undefined : closedWhy(s), full) : null;
    if (sign?.can) {
      list.push({ ...base, way: 'sign', ...sign });
      continue;
    }
    const trade = tradeTarget(s, l);
    if (sign && !trade.can) list.push({ ...base, way: 'sign', ...sign });
    else list.push({ ...base, way: 'trade', ...trade });
  }
  const win = windowStatus(s);
  for (const { player: p, price } of roleMarket(s)) {
    list.push({ id: p.id, name: benchName(p, s.idx), pos: p.pos, age: ageOfBench(p, s.idx), teamId: p.from, way: 'trade', kind: 'bench', ...wins(mine, Math.min(100, s.depth + p.value)), cost: chips(price), chips: price, value: p.value, can: win.open && price <= s.assets, why: !win.open ? closedWhy(s) : price > s.assets ? short(s, price) : undefined });
  }
  if (s.phase === 'offseason') {
    for (const p of rolePlayers(s)) {
      if (p.signed) continue;
      const no = roleProblems(s, p)[0];
      list.push({ id: p.id, name: p.archetype, pos: p.desc.pos, age: p.age, way: 'sign', kind: 'bench', ...wins(mine, Math.min(100, s.depth + p.value)), cost: chips(p.ask), chips: p.ask, value: p.value, can: !no, why: !no ? undefined : !signing.open ? closedWhy(s) : p.ask > s.assets ? short(s, p.ask) : p.kind === 'mle' ? 'You have used your one bigger bench signing.' : 'You have signed enough small deals this summer.' });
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

function tradeTarget(s: GameState, l: Listing): Pick<Target, 'cost' | 'chips' | 'can' | 'why'> & Partial<Target> {
  const no = (why: string) => ({ cost: '', chips: 0, can: false, why });
  if (l.status === 'untouchable') return no(`${teamLabel(l.teamId, s.idx)} will not trade him.`);
  if (!windowStatus(s).open) return no(closedWhy(s));
  const { ready, close } = packages(s, l.id);
  const best = ready[0];
  // The price shown is the first deal on his card: what you see is what you get.
  if (best) return { cost: packageLabel(best.t), chips: best.t.assets, can: true, wins: best.wins, rank: best.rank, replaces: best.t.give[0] };
  if (!close) return no('Players you just got cannot be traded again until the next window.');
  return { cost: packageLabel(close), chips: close.assets, can: false, why: short(s, close.assets) };
}

/** Wins a chip, and a sure title, are worth when two packages are compared. A chip: about what it buys on the bench. */
const CHIP = 0.12;
const TITLE = 25;

/** Below this chance to say yes, a free agent is not somebody he can get. He can still try from the player's card. */
const LONG_SHOT = 0.1;

function signTarget(s: GameState, f: FreeAgent, closed: string | undefined, full: boolean): Pick<Target, 'cost' | 'chips' | 'can' | 'why' | 'replaces'> {
  const no = (why: string) => ({ cost: '', chips: 0, can: false, why });
  if (closed) return no(closed);
  if (full) return no('Your team is full. Trade a co-star first.');
  const { ready, all } = bids(s, f);
  const first = ready[0]?.c;
  if (first) {
    if (first.chance < LONG_SHOT) return { ...no(`Almost no chance he says yes (${pct(first.chance)}).`), chips: first.cost, replaces: undefined };
    return { cost: `${chips(first.cost)}, ${pct(first.chance)} chance`, chips: first.cost, can: true, replaces: undefined };
  }
  if (faStatus(s).bidsLeft <= 0) return no('You have made your three offers this summer.');
  return no(signWhy(s, all));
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

function packageLabel(t: Trade): string {
  const n = t.bench?.length ?? 0;
  const parts = [...t.give.map(last), n ? (t.give.length ? NUMBER[n].toLowerCase() : NUMBER[n]) : '', t.assets > 0 ? chips(t.assets) : ''].filter(Boolean);
  return `${parts.join(' + ') || 'Nothing'}${t.assets < 0 ? `, and you get ${chips(-t.assets)}` : ''}`;
}

/** A package they accept, with what it does by the quick arithmetic (no playoffs). */
interface Pack {
  t: Trade;
  wins: number;
  rank: number;
  score: number;
}

/** Points of title chance (0 to 1) a point of team strength is worth right now: a lot for a contender, nothing for a team far away. */
const titleSlope = kept((s) => {
  const ids = s.costars.map((c) => c.id);
  const step = s.depth <= 90 ? 10 : -10;
  const rank = winsOf(s, ids, s.depth + step).strength - winsOf(s, ids, s.depth).strength;
  return rank ? Math.max(0, (outcome(s, { costars: ids, depth: s.depth + step }).title - outcome(s).title) / rank) : 0;
});

const packed = kept((_s) => new Map<string, { ready: Pack[]; close: Trade | null }>());

/**
 * The packages for a player that can be done now, best first: the best of chips only, of
 * one co-star and of bench players. The list shows the first one and his card shows them all,
 * so both read from here. `close` is the nearest thing when nothing works.
 */
function packages(s: GameState, id: string): { ready: Pack[]; close: Trade | null } {
  const known = packed(s);
  const hit = known.get(id);
  if (hit) return hit;
  const teamId = whereIs(s, STAR_BY_ID[id]);
  const ctx = contextOf(s);
  const all = teamId ? shapes(s, id, teamId, ctx, s.costars.length >= MAX_COSTARS ? weakest(s) : null) : [];
  const gain = gains(s);
  const slope = titleSlope(s);
  const can: Pack[] = [];
  for (const t of all) {
    if (t.assets > s.assets) continue;
    const e = evaluate(s, t, ctx);
    if (!e.valid || !e.accepted) continue;
    const after = rosterAfter(s, t);
    const trust = clamp(s.trust + reaction(s, t, projectCast(s, after)).trust);
    const g = gain(after.costars, after.depth, trust);
    can.push({ t, ...g, score: g.wins + g.rank * slope * TITLE - t.assets * CHIP + (trust - s.trust) * 0.1 });
  }
  const kindOf = (x: Pack) => (x.t.bench?.length ? 'bench' : x.t.give.length ? 'costar' : 'chips');
  const by = (a: Pack, b: Pack) => b.score - a.score;
  let ready = (['chips', 'costar', 'bench'] as const).map((k) => can.filter((x) => kindOf(x) === k).sort(by)[0]).filter(Boolean);
  // When one way makes the team better, a way that makes it worse is only noise.
  if (ready.some((x) => x.wins >= 0)) ready = ready.filter((x) => x.wins >= 0);
  // The closest thing: the package that asks for the fewest chips he does not have.
  const out = { ready: ready.sort(by), close: ready.length ? null : [...all].sort((a, b) => a.assets - b.assets)[0] ?? null };
  known.set(id, out);
  return out;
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

function tradeDeal(s: GameState, id: string, t: Trade): ReadyDeal {
  const after = rosterAfter(s, t);
  const r = reaction(s, t, projectCast(s, after));
  after.trust = clamp(s.trust + r.trust);
  const e = evaluate(s, t, contextOf(s));
  const ok = e.valid && e.accepted;
  const bench = (s.bench ?? []).filter((p) => t.bench?.includes(p.id));
  return {
    id: `t:${id}:${t.give.join(',')}:${t.bench?.join(',') ?? ''}:${t.assets}`,
    way: 'trade',
    target: id,
    label: packageLabel(t),
    out: [...t.give.map((g) => STAR_BY_ID[g].name), ...bench.map((p) => `your ${benchLabel(p, s.idx, '')}`)].join(', '),
    chips: t.assets,
    chipsLeft: Math.round(s.assets - t.assets),
    chance: 1,
    before: side(outcome(s)),
    after: side(outcome(s, after)),
    trust: r.trust,
    owner: r.patience,
    ok,
    missing: ok ? undefined : whyNot(s, t, e.problems),
    trade: t,
  };
}

function tradeDeals(s: GameState, id: string): ReadyDeal[] {
  const { ready, close } = packages(s, id);
  if (!ready.length) return close ? [tradeDeal(s, id, close)] : [];
  // Drop any that only gives up more than another for no better a team.
  return prune(ready.map((x) => tradeDeal(s, id, x.t)), (a, b) => a.after.wins >= b.after.wins && a.after.title >= b.after.title && a.chipsLeft >= b.chipsLeft && a.trust >= b.trust && a.owner >= b.owner);
}

/** Drop every deal another one beats on all counts. The first one is the pick of them, and stays. */
function prune<T>(list: T[], beats: (a: T, b: T) => boolean): T[] {
  return list.filter((b, i) => i === 0 || !list.some((a, j) => i !== j && beats(a, b) && (!beats(b, a) || j < i)));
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

type Bid = { o: Offer; c: Chance };

const bidding = kept((_s) => new Map<string, { ready: Bid[]; all: Bid[] }>());

/** The offers worth making to a free agent: the best chance, a middle way and the cheapest. The list shows the first. */
function bids(s: GameState, f: FreeAgent): { ready: Bid[]; all: Bid[] } {
  const known = bidding(s);
  const hit = known.get(f.id);
  if (hit) return hit;
  const all = offersFor(s, f);
  const ok = all.filter((x) => !x.c.problems.length);
  let ready: Bid[] = [];
  if (ok.length) {
    const byChance = [...ok].sort((a, b) => b.c.chance - a.c.chance || a.c.cost - b.c.cost);
    const top = byChance[0];
    // The cheapest offer that is not a waste of one of his three bids.
    const fair = ok.filter((x) => x.c.chance >= Math.min(0.12, top.c.chance));
    const cheap = [...fair].sort((a, b) => a.c.cost - b.c.cost || b.c.chance - a.c.chance)[0];
    const mid = byChance.filter((x) => x.c.cost < top.c.cost && x.c.cost > cheap.c.cost && x.c.chance > cheap.c.chance + 0.03 && x.c.chance < top.c.chance - 0.03)[0];
    ready = prune([...new Set([top, mid, cheap].filter(Boolean))], (a, b) => a.c.chance >= b.c.chance && a.c.cost <= b.c.cost && a.c.patience >= b.c.patience);
  }
  const out = { ready, all };
  known.set(f.id, out);
  return out;
}

function signDeal(s: GameState, f: FreeAgent, { o, c }: Bid): ReadyDeal {
  const before = side(outcome(s));
  const full = s.costars.length >= MAX_COSTARS;
  const ok = !c.problems.length;
  return {
    id: `s:${f.id}:${o.tier}:${o.years}`,
    way: 'sign',
    target: f.id,
    label: `${TIER_NAME[o.tier][0].toUpperCase()}${TIER_NAME[o.tier].slice(1)}, ${o.years} ${o.years === 1 ? 'year' : 'years'}`,
    out: '',
    chips: c.cost,
    chipsLeft: Math.round(s.assets - c.cost),
    chance: c.chance,
    before,
    after: full ? before : side(outcome(s, { costars: [...s.costars.map((x) => x.id), f.id], depth: s.depth, trust: clamp(s.trust + c.trust) })),
    trust: c.trust,
    owner: c.patience,
    ok,
    missing: ok ? undefined : !faStatus(s).open ? closedWhy(s) : f.bid ? 'He has already turned you down this summer.' : full ? 'Your team is full. Trade a co-star first.' : faStatus(s).bidsLeft <= 0 ? 'You have made your three offers this summer.' : signWhy(s, bids(s, f).all),
    offer: o,
  };
}

function signDeals(s: GameState, id: string): ReadyDeal[] {
  const f = freeAgents(s).find((x) => x.id === id);
  if (!f) return [];
  const { ready, all } = bids(s, f);
  return ready.length ? ready.map((x) => signDeal(s, f, x)) : [signDeal(s, f, [...all].sort((a, b) => a.c.cost - b.c.cost || b.c.chance - a.c.chance)[0])];
}

// ---------------------------------------------------------------------------
// Bench players
// ---------------------------------------------------------------------------

function benchDeals(s: GameState, id: string): ReadyDeal[] {
  const t = targets(s).find((x) => x.id === id);
  if (!t) return [];
  const h = t.can ? (t.way === 'trade' ? buyRolePlayer(s, id) : signRolePlayer(s, id)).state : s;
  return [{ ...benchDeal(s, t), trust: Math.round(h.trust - s.trust), owner: Math.round(h.patience - s.patience) }];
}

/** A bench player at his price. His reactions are left out: they need the deal done on a copy, and the list does not show them. */
function benchDeal(s: GameState, t: Target): ReadyDeal {
  const before = side(outcome(s));
  const after = t.can ? side(outcome(s, { costars: s.costars.map((c) => c.id), depth: Math.min(100, s.depth + t.value!) })) : before;
  return { id: `b:${t.id}`, way: t.way, target: t.id, label: t.cost, out: '', chips: t.chips, chipsLeft: Math.round(s.assets - t.chips), chance: 1, before, after, trust: 0, owner: 0, ok: t.can, missing: t.why, bench: t.id };
}

// ---------------------------------------------------------------------------
// The list, by the number the Season tab is watching
// ---------------------------------------------------------------------------

export interface Row {
  t: Target;
  /** The first deal on his card (none when he cannot be got now) */
  deal: ReadyDeal | null;
  /** Change to the chance being watched, in whole points (0 when wins are watched, or he cannot be got) */
  chance: number;
}

/** What a deal does to the chance of getting at least this far, in whole points: the same figure on the list, the card and the confirm. */
export const chanceGain = (d: ReadyDeal, goal: Goal): number => (goal ? points(d.after.reach[goal]) - points(d.before.reach[goal]) : 0);

/** The first deal for a player he can get, without working out the others. */
function firstDeal(s: GameState, t: Target): ReadyDeal {
  if (t.kind === 'bench') return benchDeal(s, t);
  if (t.way === 'trade') return tradeDeal(s, t.id, packages(s, t.id).ready[0].t);
  const f = freeAgents(s).find((x) => x.id === t.id)!;
  return signDeal(s, f, bids(s, f).ready[0]);
}

const ranks = kept((_s) => new Map<Goal, Row[]>());

/** The list as it is shown, if it has been worked out. */
export const rankedNow = (s: GameState, goal: Goal): Row[] | undefined => ranks(s).get(goal);

/**
 * The list as it is shown: everyone he can get, by what the first deal for them does to the
 * number being watched and then by wins; after them the players out of reach, by wins.
 */
export const ranked = (s: GameState, goal: Goal): Row[] => finish(ranking(s, goal));

/** The same in steps of a few milliseconds: at the end `rankedNow` has it. */
export function* ranking(s: GameState, goal: Goal): Steps<Row[]> {
  const known = rankedNow(s, goal);
  if (known) return known;
  const list = yield* listing(s);
  const can: (Row & { wins: number })[] = [];
  for (const t of list) {
    if (!t.can) continue;
    yield;
    const deal = firstDeal(s, t);
    can.push({ t, deal, chance: chanceGain(deal, goal), wins: deal.after.wins - deal.before.wins });
  }
  can.sort((a, b) => b.chance - a.chance || b.wins - a.wins || b.t.rank - a.t.rank || a.t.chips - b.t.chips || a.t.name.localeCompare(b.t.name));
  const rows: Row[] = [...can.map(({ t, deal, chance }) => ({ t, deal, chance })), ...list.filter((t) => !t.can).map((t) => ({ t, deal: null, chance: 0 }))];
  ranks(s).set(goal, rows);
  return rows;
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
