import { benchAdd, benchLabel, incomingPlayers, joinNames } from './bench';
import { EXILE, EXILE_DEPTH, FA_2010, FA_2014, FA_2018, HOMECOMING, TEAMS, actAt, teamLabel, teamName, type Landing } from './data';
import { ACT1_OFFSEASON } from './content/act1';
import { ACT2_OFFSEASON } from './content/act2';
import { ACT3_OFFSEASON } from './content/act3';
import { ACT4_OFFSEASON } from './content/act4';
import { MID_ACT1, MID_ACT2, MID_ACT3, MID_ACT4, MID_GENERIC } from './content/midseason';
import { arrivalsFor, hash, landingCast, names, placeStar, relocate, syncCast } from './league';
import { depthBuyCost, depthSellValue, picksAndCap } from './prices';
import { openDraft } from './draft';
import { openFa } from './freeagency';
import { market, reaction, saleOffers, type SaleOffer } from './trades';
import { mandateEvent } from './owner';
import { interimChange, interimCost } from './coach';
import { minutesPlan } from './rotation';
import { seasonForm } from './season';
import { T, city, memo } from './memo';
import { STAR_BY_ID, starValue, type Star } from './stars';
import type { Choice, EventDef, GameState, Rng } from './types';

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Move him (and you) to a new franchise, with whatever stars that team really had. */
export function moveTeam(s: GameState, to: Landing, trust: number, why: string): void {
  relocate(s, to);
  s.patience = 75;
  s.trust = clamp(trust);
  s.stints.push({ teamId: to.teamId, fromIdx: s.idx });
  s.forks.push({ idx: s.idx, text: why });
  // A new franchise: its own picks (none owed from your old team's trades), its own draft room and free-agency board.
  s.picksOwed = {};
  if (s.phase === 'offseason') {
    openFa(s);
    openDraft(s);
  }
}

// ---------------------------------------------------------------------------
// Standing memos: every offseason
// ---------------------------------------------------------------------------

/** The star the market would sell this summer that fits best, for memo copy. */
function bestTarget(s: GameState): string | undefined {
  const top = market(s).filter((l) => l.status !== 'untouchable')[0];
  return top ? `${STAR_BY_ID[top.id].name} (${teamLabel(top.teamId, s.idx)})` : undefined;
}

const roster: EventDef = {
  id: 'roster',
  from: 'Assistant GM',
  subject: () => 'Roster plan for the summer',
  body: (s) => {
    const cast =
      s.cast >= 70 ? 'a championship-level supporting cast' : s.cast >= 55 ? 'a solid playoff rotation' : s.cast >= 40 ? 'a few useful pieces and a lot of filler' : 'almost nothing around him';
    const assets = s.assets >= 55 ? 'a full cupboard of picks and cap room' : s.assets >= 30 ? 'some picks and a little flexibility' : 'very little left to trade';
    const best = bestTarget(s);
    const phones = s.costars.length >= 3
      ? ' We carry three stars already, so any star deal has to send one back.'
      : best
        ? ` The phones are ringing: the best fit on the market is ${best}. The Trade Desk has the numbers on everyone.`
        : '';
    return `Where we stand: ${cast}, and ${assets}. Contracts expire and legs get older, so the group gets worse every summer we do nothing.${phones} Tell me which way to go.`;
  },
  choices: (s) => {
    const act = actAt(s.idx).n;
    const vets = depthBuyCost(6, false);
    // Buying a star outright takes at least the cheapest asking price on the market; a full roster trades in swaps.
    const full = s.costars.length >= 3;
    const prices = market(s).filter((l) => l.status !== 'untouchable' && l.value >= 10).map((l) => l.price);
    const entry = full || !prices.length ? 0 : Math.min(...prices);
    return [
      {
        id: 'desk',
        label: 'Go after a star: work the phones',
        needAssets: entry || undefined,
        hint: full ? 'Opens the Trade Desk; the roster is full, so think swaps' : `Opens the Trade Desk; the cheapest star costs about ${picksAndCap(entry)}`,
        outcome: 'The board in your office fills with names, prices and phone numbers. The Trade Desk is open: nothing happens until you make an offer.',
      },
      {
        id: 'vets',
        label: 'Sign veterans who fit around him',
        hint: 'Modest upgrade, modest cost',
        needAssets: vets,
        effects: { cast: 6, assets: -vets },
        outcome: 'Two shooters and a backup big sign on. Nobody throws a parade, but the rotation makes sense.',
      },
      {
        id: 'draft',
        label: 'Build through the draft',
        hint: act === 1 ? 'Slow, cheap, keeps options open' : 'Slow and cheap; he would rather win now',
        effects: { cast: 3, assets: 8, trust: act === 1 ? 0 : -4 },
        outcome: 'You keep the picks and use them. The kids can play, eventually.',
      },
      {
        id: 'hold',
        label: 'Stand pat and bank flexibility',
        hint: 'Roster ages; cupboard refills',
        effects: { assets: 14, trust: act === 1 ? -1 : -3 },
        outcome: 'A quiet summer. The cap sheet looks beautiful. The depth chart does not.',
      },
    ];
  },
};

const workload: EventDef = {
  id: 'workload',
  from: 'Head Athletic Trainer',
  subject: () => 'His minutes this season',
  body: (s) => {
    const state =
      s.wear >= 70 ? 'His body is carrying a frightening amount of mileage.' : s.wear >= 45 ? 'The mileage is starting to show up in the scans.' : s.wear >= 20 ? 'He recovers faster than anyone I have worked with, but nobody is immune.' : 'He is as fresh as he will ever be.';
    return `${state} I need a number from you before camp. More minutes win more games and score more points this year. They also get paid back later, with interest.`;
  },
  choices: () => [
    {
      id: 'heavy',
      label: 'Heavy: 40 minutes, every night',
      hint: 'More wins and points now, more wear',
      run: (s) => {
        s.workload = 'heavy';
      },
      outcome: 'He nods. He was going to ask for that anyway.',
    },
    {
      id: 'standard',
      label: 'Standard: 36 minutes, a few nights off',
      hint: 'Balanced',
      run: (s) => {
        s.workload = 'standard';
      },
      outcome: 'A normal star workload. The trainer files the plan without comment.',
    },
    {
      id: 'managed',
      label: 'Managed: 32 minutes, rest on back-to-backs',
      hint: 'Fewer games and wins, protects his body',
      run: (s) => {
        s.workload = 'managed';
        s.trust = clamp(s.trust - (actAt(s.idx).n === 4 ? 0 : 2));
      },
      outcome: 'The trainer looks relieved. The ticket office does not.',
    },
  ],
};

/** The star he asks for in act 2: one of the best the market will actually sell, chosen per summer. */
export function wantedStar(s: GameState): string | undefined {
  const pool = market(s)
    .filter((l) => l.status !== 'untouchable' && l.value >= 10)
    .sort((a, b) => b.value - a.value)
    .slice(0, 4);
  if (!pool.length) return undefined;
  return pool.map((l) => ({ id: l.id, r: hash(s.idx, s.teamId, s.history.length, 'a2_star', l.id) })).sort((a, b) => a.r - b.r)[0].id;
}

function whereLabel(s: GameState, id: string): string {
  const l = market(s).find((x) => x.id === id);
  return l ? teamLabel(l.teamId, s.idx) : 'unattached';
}

/** Act 2: he names the co-star he wants; you go after him on the desk, buy role players, or say no. */
const a2Star: EventDef = {
  id: 'a2_star',
  from: 'His camp',
  subject: () => 'He wants a second star',
  body: (s) => {
    const want = s.want ?? wantedStar(s);
    if (!want) return 'He wants another star. Nobody worth having is for sale this summer. He would still like to hear that you are trying.';
    const st = STAR_BY_ID[want];
    const full = s.costars.length >= 3 ? ' We already carry three stars, so one of them would have to go the other way.' : '';
    return `He has a name in mind: ${st.name} (${st.pos}, ${whereLabel(s, want)}). Getting him will take most of your picks or a player back; his card is on the Trade Desk. Coming back empty-handed means a conversation neither of you will enjoy.${full}`;
  },
  choices: (s) => {
    const want = s.want ?? wantedStar(s);
    const vets = depthBuyCost(6, false);
    const counter: Choice = { id: 'counter', label: 'Counter with role players', hint: 'Cheaper, less than he asked for', needAssets: vets, effects: { cast: 5, assets: -vets, trust: -3 }, outcome: 'You bring in two rotation players. He is professional about it, which is not the same as pleased.' };
    const plan: Choice = { id: 'plan', label: 'Ask him to trust the plan', hint: 'Keeps assets; costs goodwill', effects: { trust: -8, assets: 5 }, outcome: '"The plan," he repeats, slowly, as if testing how the words taste.' };
    if (!want) return [counter, plan];
    const name = STAR_BY_ID[want].name;
    // Buying him outright takes his asking price; with a full roster the deal has to be a swap.
    const price = s.costars.length >= 3 ? 0 : market(s).find((l) => l.id === want)?.price ?? 0;
    const pursue: Choice = {
      id: 'pursue',
      needAssets: price || undefined,
      label: `Go and get ${name}`,
      hint: 'Opens his card on the Trade Desk; land him and he is delighted, miss and he is not',
      run: (d: GameState) => {
        d.want = want;
        return `You tell him you are on it. ${name}'s card is pinned to the top of the Trade Desk. Land him before the season ends and he will remember it; come back empty-handed and he will remember that too.`;
      },
    };
    return [pursue, counter, plan];
  },
};

/** The co-star most likely to want his own team: the youngest. */
function restless(s: GameState): Star | undefined {
  return s.costars
    .map((c) => STAR_BY_ID[c.id])
    .sort((a, b) => b.first - a.first || a.id.localeCompare(b.id))[0];
}

/** The best of his sale offers of one kind (the same prices the Trade Desk shows). */
function bestSale(s: GameState, st: Star, kind: 'assets' | 'depth'): SaleOffer | undefined {
  const worth = (o: SaleOffer) => (kind === 'assets' ? -o.trade.assets : -o.trade.depth);
  return saleOffers(s, st.id, 29)
    .filter((o) => o.kind === kind && worth(o) > 0)
    .sort((a, b) => worth(b) - worth(a))[0];
}

/** Trade a co-star away for a sale offer: he joins that team, where he counts as a rival. */
function tradeAway(s: GameState, st: Star, offer: SaleOffer | undefined, fallback: { assets: number; depth: number }): string {
  const conf = TEAMS[s.teamId].conf;
  const pool = Object.values(TEAMS).filter((t) => t.conf !== conf).map((t) => t.id);
  const to = offer?.trade.teamId ?? pool[Math.floor(hash(s.idx, st.id) * pool.length)];
  const assets = offer ? -offer.trade.assets : fallback.assets;
  const depth = offer ? -offer.trade.depth : fallback.depth;
  const r = reaction(s, { teamId: to, get: [], give: [st.id], assets: -assets, depth: -depth });
  s.costars = s.costars.filter((c) => c.id !== st.id);
  placeStar(s, st.id, to);
  s.assets = clamp(s.assets + assets);
  const was = s.depth;
  s.depth = clamp(s.depth + depth);
  s.trust = clamp(s.trust + r.trust);
  // Role players coming back join the bench, from the team that took him.
  const got = incomingPlayers([s.career, s.idx, 'sale', st.id], Math.round(s.depth) - Math.round(was), s.idx, to);
  benchAdd(s, got, { key: `sale:${st.id}`, cause: 'trade', how: 'traded', from: to });
  s.news.push(`${st.name} was traded to ${teamLabel(to, s.idx)}${got.length ? ` for ${joinNames(got.map((p) => benchLabel(p, s.idx, 'a')))}` : ''}.`);
  syncCast(s);
  return to;
}

/** Act 3: the youngest co-star asks out. Only sent when there is a co-star to ask. */
const a3Costar: EventDef = {
  id: 'a3_costar',
  from: 'Assistant GM',
  when: (s) => s.costars.length > 0,
  subject: () => 'Our second star wants out',
  body: (s) => {
    const st = restless(s);
    return st
      ? `${st.name} is tired of being the sidekick and has asked for a trade. He has not gone public. We have a few days to choose how this goes.`
      : 'Nobody on the roster is asking out this summer.';
  },
  choices: (s) => {
    const st = restless(s);
    const v = st ? starValue(st, s.idx) : 0;
    const picks = st ? bestSale(s, st, 'assets') : undefined;
    const vets = st ? bestSale(s, st, 'depth') : undefined;
    const pickGain = picks ? -picks.trade.assets : 15;
    const vetGain = vets ? -vets.trade.depth : Math.round(v * 0.6);
    return [
      {
        id: 'picks',
        label: st ? `Trade ${st.name} for picks` : 'Trade him for picks',
        hint: `Lose ${v} of cast; ${picks ? teamLabel(picks.trade.teamId, s.idx) + ' pay' : 'about'} ${picksAndCap(pickGain)}`,
        run: (d: GameState) => {
          if (!st) return;
          const to = tradeAway(d, st, picks, { assets: pickGain, depth: 0 });
          return `${st.name} goes to ${teamLabel(to, d.idx)} for a stack of picks. You will see him again in the playoffs.`;
        },
      },
      {
        id: 'vets',
        label: st ? `Trade ${st.name} for veterans` : 'Trade him for veterans',
        hint: `Stay competitive, a little older: about ${vetGain} depth back`,
        run: (d: GameState) => {
          if (!st) return;
          const to = tradeAway(d, st, vets, { assets: 0, depth: vetGain });
          return `${st.name} goes to ${teamLabel(to, d.idx)}. Rotation players come back. The team is older and, for now, nearly as good.`;
        },
      },
      {
        id: 'talk',
        label: 'Have LeBron talk him round',
        hint: 'He stays, for now',
        effects: { trust: 3, wins: -1 },
        outcome: 'They meet for three hours. The request is withdrawn, and everyone agrees not to mention it again.',
      },
    ];
  },
};

// ---------------------------------------------------------------------------
// Offseason pools, one per act
// ---------------------------------------------------------------------------

const ACT_POOLS: Record<number, EventDef[]> = {
  1: [
    memo('a1_coach', 'Ownership', 'The coaching search', 'We need a head coach who can grow with him. I have two finalists and the option of keeping the man we have. Your call, but I will remember whose call it was.', [
      { label: 'Hire the veteran disciplinarian', hint: 'Better habits, colder relationship', fx: { cast: 4, trust: -4 }, out: 'Practices get longer and louder. The defence improves. He calls the coach "sir" without warmth.' },
      { label: 'Hire the players’ coach he likes', hint: 'He is happy; structure is loose', fx: { trust: 6, cast: 1 }, out: 'He texts you a single thumbs-up. Film sessions start on time, more or less.' },
      { label: 'Keep the incumbent', hint: 'Saves money, tests the owner', fx: { patience: -6, assets: 4 }, out: 'Continuity, you tell the press. Ownership reads the same quote with a raised eyebrow.' },
    ]),
    memo('a1_circle', 'His camp', 'Jobs for his friends', 'He would like three childhood friends on the payroll: one in the equipment room, one in player development, one "in the front office." He has not made it a demand. Yet.', [
      { label: 'Hire all three', hint: 'He feels at home; ownership grumbles', fx: { trust: 8, patience: -6 }, out: 'The friends arrive in matching team polos. He has never looked more comfortable in the building.' },
      { label: 'Offer one junior role', hint: 'A compromise', fx: { trust: 3 }, out: 'One friend starts in the video room. It turns out he is good at it.' },
      { label: 'Decline politely', hint: 'Keeps the org chart clean', fx: { trust: -8, patience: 3 }, out: 'He says he understands. He stops dropping by your office after practice.' },
    ]),
    memo('a1_extension', 'His agent', 'Rookie extension', 'He will sign. The question is for how long. The team wants five years. He wants three and a player option, so that he can look around while he is still in his prime.', [
      { label: 'Push for five years', hint: 'Security for the team', fx: { trust: -6, patience: 10 }, out: 'He signs the long deal after a tense week. Ownership sends champagne. His agent sends nothing.' },
      { label: 'Give him three and the option', hint: 'He holds the leverage', fx: { trust: 8, patience: -6 }, out: 'He signs in ten minutes. Ownership now knows exactly what year to be nervous about.' },
    ]),
    memo('a1_usa', 'Team USA liaison', 'A summer with the national team', 'The national team wants him for a full summer of camps and games. He wants to go. Your medical staff would rather he spent July on a beach.', [
      { label: 'Encourage him to go', hint: 'He grows; adds mileage', fx: { trust: 4, wear: 3, wins: 1 }, out: 'He comes back with a medal and three new moves stolen from older stars.' },
      { label: 'Ask him to rest', hint: 'Fresh legs; he sulks', fx: { trust: -4, wear: -3 }, out: 'He stays home and watches every game on television with his arms folded.' },
    ]),
    ...ACT1_OFFSEASON,
  ],
  2: [
    a2Star,
    memo('a2_coach', 'Head Coach', 'He has stopped listening to me', 'I draw up a play and he runs something else. It usually works, which makes it worse. I need to know if you are backing me or him.', [
      { label: 'Back the coach', hint: 'Structure holds; he notices', fx: { trust: -7, cast: 3 }, out: 'You sit both of them down. The plays get run. The silence in the film room could be bottled.' },
      { label: 'Replace the coach', hint: 'He wins; ownership pays two salaries', fx: { trust: 7, patience: -8 }, out: 'The coach is gone by Friday. Everyone in the league now knows who runs your bench.' },
      { label: 'Mediate and split the difference', hint: 'Nobody is happy, nobody leaves', fx: { trust: 1 }, out: 'A truce: the coach calls the first three quarters, he calls the fourth.' },
    ]),
    memo('a2_tax', 'Ownership', 'The luxury tax bill', 'I have seen the projected tax number and I would like you to explain to me why I should pay it. Use small words.', [
      { label: 'Fight for the full budget', hint: 'Keeps the roster; spends your credit', fx: { patience: -10, cast: 4 }, out: 'You win the argument. The owner signs the cheque and mentions, lightly, that he keeps receipts.' },
      { label: 'Shed salary', hint: 'Owner is happy; roster and star are not', fx: { cast: -6, patience: 10, trust: -6 }, out: 'A useful veteran is traded for cap relief. He finds out from a reporter.' },
      { label: 'Attach a pick to dump a bad contract', hint: 'Roster intact, future thinner', needAssets: 10, fx: { assets: -10, patience: 4 }, out: 'A creative three-team deal makes the number smaller. It also makes your draft smaller.' },
    ]),
    memo('a2_rings', 'PR Director', '"Still no ring" is trending', 'Every talk show in the country is running the same segment about him and championships. He reads all of it. How do you want to handle the press this year?', [
      { label: 'Take the heat yourself', hint: 'You become the story', fx: { trust: 6, patience: -4 }, out: 'You tell the cameras the roster is your responsibility. The segments change subject. Some of them now feature you.' },
      { label: 'Challenge him publicly', hint: 'Risky motivation', fx: { trust: -8, wins: 3 }, out: 'You say greatness is measured in June. He plays the first month of the season like a man settling a score.' },
      { label: 'Say nothing', hint: 'Let it burn out', fx: {}, out: 'The cycle moves on after a week. It will be back in May.' },
    ]),
    ...ACT2_OFFSEASON,
  ],
  3: [
    memo('a3_tweet', 'PR Director', 'He posted about the roster', 'At 11:40 last night he posted that the team needs "another playmaker." It has four million views. Reporters are in the lobby.', [
      { label: 'Go and get him a playmaker', hint: 'He gets his way, in public', needAssets: 20, fx: { assets: -20, cast: 9, trust: 6 }, out: 'A point guard arrives within the week. The league takes note of how transactions get made here.' },
      { label: 'Handle it privately', hint: 'You hold the line quietly', fx: { trust: -3, patience: 5 }, out: 'A long dinner. He deletes nothing, but he does not post again.' },
      { label: 'Let a rival narrative leak', hint: 'You win the news cycle and lose him', fx: { trust: -12, patience: 4 }, out: 'A story appears about stars who want to be general managers. He knows exactly where it came from.' },
    ]),
    memo('a3_agency', 'His agent', 'Another client of ours', 'We represent a guard who would look good in your backcourt. He is asking for more than the market says he is worth. I am sure you appreciate how these relationships work.', [
      { label: 'Pay the premium', hint: 'Keeps the peace, strains the cap', needAssets: 12, fx: { trust: 8, assets: -12, cast: 3 }, out: 'The guard signs. He is fine. The contract is not.' },
      { label: 'Offer market value only', hint: 'Sound business, cold shoulder', fx: { trust: -7 }, out: 'The guard signs elsewhere. Your next three calls to the agency go to voicemail.' },
    ]),
    memo('a3_assistant', 'His camp', 'A suggestion about the bench', 'He thinks the lead assistant should be the head coach. He has thought so for a while. He would like you to think so too.', [
      { label: 'Promote the assistant', hint: 'His coach, his team', fx: { trust: 8, patience: -5 }, out: 'The new coach’s first timeout looks a lot like a conversation between old friends.' },
      { label: 'Keep the current coach', hint: 'Experience over preference', fx: { trust: -6, cast: 2 }, out: 'The coach stays and knows why you had to say so out loud.' },
    ]),
    a3Costar,
    memo('a3_studio', 'His camp', 'A film shoot in July', 'His production company has a feature shooting for six weeks this summer. He will train on set. He would like the team’s blessing rather than the team’s opinion.', [
      { label: 'Give the blessing', hint: 'He appreciates it', fx: { trust: 5, wear: -1 }, out: 'A court is built on the studio lot. He shows up to camp in shape and in a good mood.' },
      { label: 'Object on the record', hint: 'Basketball first', fx: { trust: -6, wins: 1 }, out: 'He shoots the film anyway, then spends October proving a point to you.' },
    ]),
    ...ACT3_OFFSEASON,
  ],
  4: [
    memo('a4_surgery', 'Team Physician', 'Cleaning up the foot', 'There is an offseason procedure that would take real mileage off his foot. He would miss the first few weeks. Without it he plays through pain all year, and it only gets worse.', [
      { label: 'Schedule the procedure', hint: 'Misses about 12 games; sheds wear', fx: { wear: -14, rest: 12 }, out: 'It goes well. He watches the opening weeks in a walking boot and a very good suit.' },
      { label: 'Play through it', hint: 'Available now, pays later', fx: { wear: 6, trust: 2 }, out: 'He tapes it tighter and says he has played through worse. He has.' },
    ]),
    memo('a4_role', 'Head Coach', 'Who runs the offence now', 'We have younger legs who can carry the scoring. I would like to move him off the ball and save him for fourth quarters. He will not like hearing it from me.', [
      { label: 'Redesign around the younger players', hint: 'Better team, bruised pride', fx: { cast: 5, trust: -6, ppg: -2.5, wear: -3 }, out: 'He listens, says "all right," and spends the year as the most overqualified second option in history.' },
      { label: 'Keep him as the hub', hint: 'He stays the centre of everything', fx: { trust: 4, wear: 4 }, out: 'Everything still runs through him. Most nights that is still the right answer.' },
    ]),
    memo('a4_rebuild', 'Ownership', 'Thinking about what comes after', 'I have to consider the franchise after him. I would like to start collecting young players and picks now. Tell me why I should not.', [
      { label: 'Refuse: contend while he is here', hint: 'Spends credit and picks', needAssets: 10, fx: { patience: -10, assets: -10, cast: 6, trust: 4 }, out: 'You talk the owner into one more push. He agrees, in the tone of a man starting a stopwatch.' },
      { label: 'Do both, carefully', hint: 'A half-step', fx: { cast: 1, assets: 4 }, out: 'One pick kept, one veteran signed. Nobody is thrilled. Nobody is angry.' },
      { label: 'Start the youth movement', hint: 'Future first; he is insulted', fx: { assets: 16, cast: -5, trust: -8, patience: 8 }, out: 'The roster gets younger around him. He starts referring to teammates as "the kids."' },
    ]),
    memo('a4_record', 'Analytics', 'The record chase', 'He is climbing the all-time lists and every arena wants to see the milestone nights. We can feed the chase with a few more touches a game, or we can play it straight.', [
      { label: 'Feed the chase', hint: 'More points, slightly worse offence', fx: { ppg: 2, wins: -2, trust: 5 }, out: 'The plays called for him go up. So do the ticket prices on the road.' },
      { label: 'Play it straight', hint: 'Team first', fx: { wins: 1, trust: -2 }, out: 'He says the numbers will come on their own. He checks them anyway.' },
    ]),
    ...ACT4_OFFSEASON,
  ],
};

// ---------------------------------------------------------------------------
// In-season pool
// ---------------------------------------------------------------------------

/**
 * A losing streak and an owner who wants a new coach. It only arrives when the
 * record supports it, and it acts on the real coach: changing him is the
 * deadline coaching change (real buyout, an interim from the candidate pool);
 * backing him strengthens his relationship with LeBron.
 */
const skid: EventDef = {
  id: 'm_skid',
  from: 'Ownership',
  when: (s) => {
    const f = seasonForm(s);
    return !f || f.recent < 0.55 || f.pct < 0.5;
  },
  subject: () => 'Six losses in a row',
  body: (s) => {
    const f = seasonForm(s);
    const rec = s.reports?.[1];
    return `${rec && f ? `We are ${rec.wins}–${rec.losses} and ${Math.round(f.recent * 100)}% since the 20-game mark. ` : ''}I am watching the same games you are. Give me a reason not to make a change on the bench.`;
  },
  choices: (s) => {
    const cost = interimCost(s);
    return [
      {
        id: 'a',
        label: 'Change the coach',
        hint: cost ? `Fires him and names an interim from the deadline pool: ${picksAndCap(cost.assets)}, ${cost.patience} owner patience${cost.trust ? `, ${cost.trust > 0 ? '+' : ''}${cost.trust} trust` : ''}` : 'Not possible now: the change is used or the buyout is out of reach',
        needAssets: cost?.assets || undefined,
        effects: cost ? { wins: 1 } : {},
        run: (st: GameState) => interimChange(st) ? 'The interim coach simplifies everything. The room responds to a new voice.' : 'There is no money for a buyout and no one to hire. You keep him by default, and the owner knows it.',
      },
      {
        id: 'b',
        label: 'Back the coach',
        hint: 'Ride it out; his bond with LeBron grows',
        effects: { patience: 2, trust: -1 },
        run: (st: GameState) => {
          st.coach = { ...st.coach, rapport: Math.min(100, st.coach.rapport + 8) };
          return 'You give a vote of confidence and mean it. The streak ends at seven, and the coach does not forget who stood by him.';
        },
      },
    ];
  },
};

/** He played heavy minutes: only on a plan of 36 a night or more. */
function heavyOnly(ev: EventDef): EventDef {
  return { ...ev, when: (s) => minutesPlan(s).target >= 36 };
}

const MID_POOL: EventDef[] = [
  memo('m_deadline', 'Assistant GM', 'Trade deadline, 48 hours out', 'Phones are busy. We can buy a rotation piece, sell one for picks, or sit on our hands. For anything bigger, the Trade Desk is open until the deadline.', [
    { label: 'Buy', hint: 'Help now, at deadline prices', needAssets: depthBuyCost(6, true), fx: { assets: -depthBuyCost(6, true), cast: 6, trust: 2 }, out: 'A veteran wing joins in time for the road trip and hits four threes in his first game.' },
    { label: 'Stand pat', fx: {}, out: 'The deadline passes. Your phone finally stops buzzing.' },
    { label: 'Sell', hint: 'Picks for later; he is not amused', fx: { cast: -5, assets: depthSellValue(5, true), trust: -6 }, out: 'A starter is traded for a first-rounder. He hears about it during shootaround.' },
  ]),
  memo('m_ankle', 'Head Athletic Trainer', 'He rolled his ankle last night', 'It is a moderate sprain. He says he can play Friday. I would hold him out two weeks. You are the tiebreaker.', [
    { label: 'Sit him for two weeks', hint: 'Lose games, protect the body', fx: { rest: 7, wear: -3 }, out: 'The team goes 3–4 without him. He returns moving like himself.' },
    { label: 'Clear him for Friday', hint: 'Wins now, wear later', fx: { wear: 7, wins: 1 }, out: 'He plays 41 minutes on a taped ankle and scores 35. The trainer does not speak to you for a day.' },
    { label: 'Let him decide', hint: 'He will play', fx: { trust: 4, wear: 5 }, out: 'He plays, of course. He appreciates being asked.' },
  ]),
  memo('m_feud', 'Head Coach', 'Two of our veterans are not speaking', 'It started over a missed rotation and now involves their wives. It is getting into the games.', [
    { label: 'Trade one of them', hint: 'Clean break', fx: { cast: -2, assets: 4, wins: 1 }, out: 'One of them is a Sacramento King by Thursday. The room breathes out.' },
    { label: 'Ask LeBron to sort it out', hint: 'His locker room', fx: { trust: 3, wins: 2 }, out: 'He books a restaurant, pays for dinner, and does not let anyone leave until it is settled.' },
    { label: 'Leave it to the players', hint: 'It may fester', fx: { wins: -3 }, out: 'It festers. A pass that should have been thrown in a close game is not thrown.' },
  ]),
  memo('m_postgame', 'PR Director', 'His postgame comments', 'After the loss he said the roster is "top-heavy" and that he "is not the general manager." The clip is everywhere.', [
    { label: 'Agree with him in public', hint: 'He feels backed; ownership feels blamed', fx: { trust: 5, patience: -6 }, out: 'You tell reporters he is right and that help is coming. Ownership asks who authorised "help."' },
    { label: 'Have a private word', hint: 'Hold your ground', fx: { trust: -5, patience: 4 }, out: 'You remind him that everyone in the building wants the same thing. He says, "Do they?"' },
  ]),
  memo('m_buyout', 'Assistant GM', 'A veteran is about to be bought out', 'A former All-Star is getting cut loose by a lottery team. He would sign with us for the minimum if we open a roster spot.', [
    { label: 'Sign him', hint: 'Depth for the playoffs', fx: { cast: 3 }, out: 'He is slower than you remembered and smarter than you expected. He helps.' },
    { label: 'Keep the young player instead', hint: 'A development bet', fx: { assets: 3 }, out: 'The veteran signs with a rival. The young player you kept gets another year to grow.' },
  ]),
  skid,
  memo('m_allstar', 'League Office', 'All-Star weekend requests', 'The league would like him for the game, a skills event, two sponsor appearances and a late-night show. He has said yes to all of it.', [
    { label: 'Let him do everything', hint: 'He loves it; no rest', fx: { trust: 3, wear: 2 }, out: 'He is on television for seventy-two straight hours and flies back delighted.' },
    { label: 'Ask him to cut it down', hint: 'A real break', fx: { trust: -2, wear: -3 }, out: 'He plays the game and skips the rest. He sleeps for most of Monday.' },
  ]),
  heavyOnly(memo('m_minutes', 'Head Athletic Trainer', 'He played 44 minutes again', 'That is five times this month. The coach says he needs him out there. I say January is a strange time to spend what we will need in May.', [
    { label: 'Order a minutes cap', hint: 'Lose a few games, save his legs', fx: { wear: -5, wins: -2 }, out: 'The coach complies, visibly. Two winnable games get away in the fourth quarter.' },
    { label: 'Let it ride', hint: 'Win now', fx: { wear: 5, wins: 2 }, out: 'He keeps playing 40-plus and the team keeps winning. The trainer keeps a file.' },
  ])),
  memo('m_rookie', 'Head Coach', 'The rookie wants real minutes', 'He has earned them in practice. Playing him means benching a veteran LeBron trusts, and living with rookie mistakes.', [
    { label: 'Play the rookie', hint: 'Growth for later', fx: { cast: 3, wins: -1, assets: 2 }, out: 'The kid loses you a game in February and wins you two in March.' },
    { label: 'Stay with the veteran', hint: 'Stability', fx: { trust: 2 }, out: 'The veteran keeps his spot. The rookie keeps his warm-ups on.' },
  ]),
  memo('m_national', 'League Office', 'A reminder about resting stars', 'We note that he is listed as questionable for Thursday’s national broadcast, the second night of a back-to-back. The league takes a dim view of healthy stars in street clothes.', [
    { label: 'Rest him anyway', hint: 'Body over broadcast', fx: { wear: -3, patience: -3, rest: 1 }, out: 'He sits. The league fines the team. The owner forwards you the invoice.' },
    { label: 'Play him', hint: 'Keep everyone happy but his knees', fx: { wear: 3, trust: 1 }, out: 'He plays, scores 30 and ices both knees on the flight home.' },
  ]),
  ...MID_GENERIC,
  ...MID_ACT1,
  ...MID_ACT2,
  ...MID_ACT3,
  ...MID_ACT4,
];

// ---------------------------------------------------------------------------
// Hinge seasons
// ---------------------------------------------------------------------------

const welcome: EventDef = {
  id: 'welcome',
  from: 'Ownership',
  hinge: true,
  blocking: true,
  subject: (s) => (s.teamId === 'CLE' ? 'We got him' : `The balls bounced our way: he is coming to ${city(s)}`),
  body: (s) =>
    `${s.flags.includes('lottery_spin') && s.teamId !== 'CLE' ? 'In another world Cleveland wins this lottery. In this one, the ' + T(s) + ' did.' : 'Cleveland won the lottery, and the most anticipated prospect in a generation is staying forty miles from home.'} You are running basketball operations. He is nineteen. You have him under contract for the start of what could be a very long career, and your only job is to not waste it.${
      s.costars.length ? ` He will not be starting alone: ${names(s.costars.map((c) => STAR_BY_ID[c.id].name))} ${s.costars.length > 1 ? 'are' : 'is'} already on the roster.` : ''
    }`,
  choices: () => [
    { id: 'ok', label: 'Get to work', outcome: 'The draft-night cap is still on your desk. The phone is already ringing.' },
  ],
};

/** The destinations his agent lists in a free-agency summer (the memo's options, in order). */
function landingOptions(s: GameState, year: number, pool: Landing[]): Landing[] {
  const list = pool.filter((d) => d.teamId !== s.teamId);
  // From 2014 on, going home is on the table for a player who left.
  if (year >= 2014 && s.teamId !== s.originTeamId) {
    list.unshift({ teamId: s.originTeamId, ...HOMECOMING });
  }
  return list;
}

const HINGES: Record<string, [number, Landing[]]> = { fa2010: [2010, FA_2010], fa2014: [2014, FA_2014], fa2018: [2018, FA_2018] };

/** For his own free-agency memos: the destinations on offer (for the read-only scouting view). Empty for any other memo. */
export function hingeOptions(s: GameState, itemId: string): Landing[] {
  const h = HINGES[itemId];
  return h ? landingOptions(s, h[0], h[1]) : [];
}

function freeAgency(id: string, year: number, pool: Landing[]): EventDef {
  const options = (s: GameState) => landingOptions(s, year, pool);
  const tier = (s: GameState) => (s.trust >= 65 ? 'loyal' : s.trust >= 35 ? 'open' : 'gone');
  const best = (s: GameState) => options(s).reduce((a, b) => (landingCast(s, b) > landingCast(s, a) ? b : a));
  const withStars = (s: GameState, d: Landing) => {
    const list = arrivalsFor(s, d.teamId).map((x) => x.name);
    return list.length ? `with ${names(list)}` : 'no stars yet';
  };

  return {
    id,
    from: 'His agent',
    hinge: true,
    blocking: true,
    subject: () => `Free agency, summer of ${year}`,
    body: (s) => {
      const menu = options(s)
        .map((d) => `• ${teamName(d.teamId)} (${withStars(s, d)}): ${d.pitch}`)
        .join('\n');
      const mood =
        tier(s) === 'loyal'
          ? `He trusts you. If you tell him the ${T(s)} are the place to win, he will sign again. If you tell him it is time to go, he will ask where, and he will expect you to come.`
          : tier(s) === 'open'
            ? `He has not decided. He is willing to hear your case for staying with the ${T(s)}, but he is taking meetings, and he has told every team that you come with him.`
            : `I will be direct: he does not believe this front office can build a winner, and he has already chosen. His new team wants the one executive who knows how to build around him, so you are part of the deal.`;
      return `His contract is up and the whole league has cleared cap space.\n\n${mood}\n\nWho is calling:\n${menu}`;
    },
    choices: (s) => {
      const t = tier(s);
      const moves: Choice[] = options(s).map((d) => ({
        id: `go_${d.teamId}`,
        label: `Take him to the ${teamName(d.teamId)}`,
        hint: `${d.teamId === s.originTeamId ? 'The homecoming, ' : ''}${withStars(s, d)}; cast ${landingCast(s, d)}, assets ${d.assets}`,
        run: (st: GameState) => {
          const from = T(st);
          const home = d.teamId === st.originTeamId;
          moveTeam(st, d, Math.max(st.trust, 55) + 8, home ? `${year}: he went home to ${TEAMS[d.teamId].city}.` : `${year}: left the ${from} for the ${teamName(d.teamId)}.`);
          return home
            ? `He announces it in a first-person essay. ${TEAMS[d.teamId].city} forgives everything by lunchtime.`
            : `He announces it on live television. ${from} fans burn jerseys; ${TEAMS[d.teamId].city} sells out the season in an afternoon. Your new office has a better view.`;
        },
      }));

      if (t === 'gone') {
        const d = best(s);
        return [
          {
            id: 'follow',
            label: `Pack your office for ${TEAMS[d.teamId].city}`,
            hint: 'His decision, not yours',
            run: (st: GameState) => {
              const from = T(st);
              moveTeam(st, d, 45, `${year}: walked away from the ${from} and chose the ${teamName(d.teamId)} on his own.`);
              return `He never asked what you thought. You find out which city you live in from the broadcast, like everyone else.`;
            },
          },
        ];
      }

      const pitch = (kind: 'roster' | 'legacy'): Choice => ({
        id: `pitch_${kind}`,
        label: kind === 'roster' ? 'Pitch him on staying: the roster' : 'Pitch him on staying: loyalty and legacy',
        hint: kind === 'roster' ? (s.cast >= 65 ? 'This roster makes a strong case' : 'This roster makes a weak case') : s.trust >= 50 ? 'He is listening' : 'He is sceptical',
        run: (st: GameState, rng: Rng) => {
          const p = kind === 'roster' ? (st.cast >= 65 ? 0.78 : st.cast >= 55 ? 0.45 : 0.2) : (st.trust - 15) / 60;
          if (rng() < p) {
            st.trust = clamp(st.trust + 6);
            st.patience = clamp(st.patience + 15);
            st.forks.push({ idx: st.idx, text: `${year}: he listened to your pitch and re-signed with the ${T(st)}.` });
            return `Three days of silence, then a one-line text: "Let’s finish it." He re-signs. ${city(st)} exhales.`;
          }
          const d = best(st);
          const from = T(st);
          moveTeam(st, d, 45, `${year}: your pitch failed and he left the ${from} for the ${teamName(d.teamId)}.`);
          return `He hears you out, thanks you, and signs with the ${teamName(d.teamId)}. Their owner hires you the same week, on his recommendation, which he does not let you forget.`;
        },
      });

      if (t === 'loyal') {
        return [
          {
            id: 'stay',
            label: `Re-sign with the ${T(s)}`,
            hint: 'He stays because you asked',
            run: (st: GameState) => {
              st.trust = clamp(st.trust + 5);
              st.patience = clamp(st.patience + 15);
              st.forks.push({ idx: st.idx, text: `${year}: he re-signed with the ${T(st)} without taking a meeting.` });
              return `No television special. A press release, a handshake, and a parade of relieved season-ticket holders.`;
            },
          },
          ...moves,
        ];
      }
      return [pitch('roster'), pitch('legacy'), ...moves];
    },
  };
}

const lockout: EventDef = memo(
  'lockout',
  'League Office',
  'Lockout: the season will be 66 games',
  'The owners and players have settled, late. The season starts on Christmas and is compressed into four months, with back-to-back-to-backs. Until camp opens, teams may not contact players. Informally, people find ways.',
  [
    { label: 'Quietly arrange workouts for him and the roster', hint: 'Sharp start; bends the rules', fx: { trust: 4, wins: 3, wear: 2 }, out: 'A "charity scrimmage" series keeps the group together. They open the season in midseason form.' },
    { label: 'Follow the rules and let him rest', hint: 'Fresh legs for a brutal schedule', fx: { wear: -5, wins: -1 }, out: 'He spends the autumn with his family. He reports to camp rested and a step slow for two weeks.' },
  ],
);
lockout.hinge = true;

const bubble: EventDef = memo(
  'bubble',
  'League Office',
  'The season is suspended',
  'A pandemic has stopped the league in March. The plan is to finish the season in summer, in a sealed campus in Florida with no fans, no families for weeks, and daily testing. Some stars are wavering about going.',
  [
    { label: 'Go all in on the bubble', hint: 'A title is a title', fx: { wins: 3, wear: 3, trust: 3 }, out: 'He treats the campus like a monastery. Three months away from home, for one goal.' },
    { label: 'Tell him the choice is his, with no pressure', hint: 'He goes, on his terms', fx: { trust: 6, wins: -1 }, out: 'He goes anyway, but he remembers that you did not push.' },
  ],
);
bubble.hinge = true;

const son: EventDef = {
  id: 'son',
  from: 'His camp',
  hinge: true,
  subject: () => 'His son is in this draft',
  body: (s) =>
    `He has said for years that he wants to share an NBA floor with his son. The young man is a second-round talent at best. No father and son have ever played together in this league, and the ${T(s)} hold the picks to make it happen. The whole sport is watching what you do on draft night.`,
  choices: () => [
    {
      id: 'second',
      label: 'Take him in the second round',
      hint: 'A roster spot for history',
      effects: { trust: 14, cast: -1, assets: -4, flag: 'father_son', fork: '2024: drafted his son; father and son shared the floor.' },
      outcome: 'On opening night they check in together. The arena stands for a full minute. He will tell you later it was the best night of his career.',
    },
    {
      id: 'first',
      label: 'Trade up and make it a first-round moment',
      hint: 'Expensive, unforgettable',
      needAssets: 20,
      effects: { trust: 18, cast: -1, assets: -20, flag: 'father_son', fork: '2024: traded up to draft his son in the first round.' },
      outcome: 'The commissioner reads the name. He is in the green room in tears. Draft analysts are less moved.',
    },
    {
      id: 'pass',
      label: 'Pass, and draft for need',
      hint: 'Basketball decision; he will not forget it',
      effects: { trust: -14, cast: 2, fork: '2024: passed on drafting his son.' },
      outcome: 'Another team takes his son eleven picks later. He congratulates the young man on camera and does not look at you for a month.',
    },
  ],
};

const farewell: EventDef = {
  id: 'farewell',
  from: 'His camp',
  hinge: true,
  subject: () => 'Season twenty-four',
  body: () =>
    `He is forty-two. Nobody has ever played a twenty-fourth season. He has not said this is the last one, but he asked me to ask you how you would want it to go, which he has never done before.`,
  choices: () => [
    {
      id: 'tour',
      label: 'Announce a farewell tour',
      hint: 'Every arena says goodbye; the season becomes a ceremony',
      effects: { trust: 10, patience: 15, wins: -2, ppg: 1, flag: 'farewell', fork: '2026: announced a farewell tour.' },
      outcome: 'Thirty arenas, thirty tribute videos, thirty rocking chairs he will never sit in. He pretends to hate it.',
    },
    {
      id: 'quiet',
      label: 'Say nothing and chase one more ring',
      hint: 'No ceremony, full focus',
      effects: { wins: 3, trust: 3, fork: '2026: skipped the farewell tour for one last title run.' },
      outcome: 'No announcement. He tells the team in camp: "I did not come back to wave."',
    },
    {
      id: 'bench',
      label: 'Ask him to come off the bench',
      hint: 'Best for the team and his body; hardest to say',
      effects: { cast: 5, wear: -5, ppg: -5, trust: -8, fork: '2026: finished his career as a sixth man.' },
      outcome: 'A long pause. Then: "If it wins." He becomes the most decorated sixth man the sport has seen.',
    },
  ],
};

const hotseat: EventDef = {
  id: 'hotseat',
  from: 'Ownership',
  hinge: true,
  blocking: true,
  subject: () => 'We need to talk about your position',
  body: (s) =>
    `I have run out of patience with the results. ${s.trust >= 40 ? 'I intended to make a change this morning. Then he called me, and I am told he was very clear about who he wants running this team.' : 'I am making a change, and since he has made it plain he is not happy here either, I am taking the best offer for him too.'}`,
  choices: (s) =>
    s.trust >= 40
      ? [
          {
            id: 'saved',
            label: 'Thank him, and get back to work',
            hint: 'He spent his credit to save your job',
            run: (st: GameState) => {
              st.patience = 40;
              st.trust = clamp(st.trust - 12);
              st.forks.push({ idx: st.idx, text: `${2003 + st.idx}: ownership tried to fire you; he vetoed it.` });
              return 'You keep your office. He keeps the receipt.';
            },
          },
        ]
      : [
          {
            id: 'exile',
            label: 'Clear out your desk and follow him',
            hint: 'A new city for both of you',
            run: (st: GameState, rng: Rng) => {
              const pool = EXILE.filter((t) => t !== st.teamId);
              const to = pool[Math.floor(rng() * pool.length)];
              const from = T(st);
              moveTeam(st, { teamId: to, depth: EXILE_DEPTH, assets: 36, pitch: '' }, 45, `${2003 + st.idx}: the ${from} fired you and traded him to the ${teamName(to)}, who hired you.`);
              return `He is traded to the ${teamName(to)} for a mountain of picks. Their owner, who has just bet the franchise on him, asks who built his best teams. You start Monday.`;
            },
          },
        ],
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const ALL_EVENTS: EventDef[] = [
  roster,
  workload,
  welcome,
  hotseat,
  mandateEvent,
  lockout,
  bubble,
  son,
  farewell,
  freeAgency('fa2010', 2010, FA_2010),
  freeAgency('fa2014', 2014, FA_2014),
  freeAgency('fa2018', 2018, FA_2018),
  ...MID_POOL,
  ...Object.values(ACT_POOLS).flat(),
];

export const EVENTS: Record<string, EventDef> = Object.fromEntries(ALL_EVENTS.map((e) => [e.id, e]));

/** Offseason hinge by season index. */
export const OFFSEASON_HINGE: Record<number, string> = {
  7: 'fa2010',
  8: 'lockout',
  11: 'fa2014',
  15: 'fa2018',
  21: 'son',
  23: 'farewell',
};

export const MIDSEASON_HINGE: Record<number, string> = { 16: 'bubble' };

export const actPoolIds = (act: number) => ACT_POOLS[act].map((e) => e.id);
export const midPoolIds = (act: number) => MID_POOL.filter((e) => !e.acts || e.acts.includes(act)).map((e) => e.id);
