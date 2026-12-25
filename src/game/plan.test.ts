import { describe, expect, it } from 'vitest';
import { firstDesk, scatter } from './autoplay';
import { actAt } from './data';
import { advance, choose, newGame, playoffs } from './engine';
import { EVENTS } from './events';
import { currentMandate } from './owner';
import { STANDING, blockedBy, carryOver, changeBetween, changeLine, chipsForMore, headline, leverEffects, lightCost, minutesNote, offenceNow, outcome, planReady, points, pull, startSeason, storyItems, titleChance, winsWord, type Lever } from './plan';
import { TARGETS, minutesPlan, setMinutes } from './rotation';
import { conferenceRivals } from './league';
import { currentRoster, projectSeason, quickPlayoffs, throwaway } from './scouting';
import type { GameState } from './types';

const answer = (s: GameState): GameState => {
  for (const i of storyItems(s)) {
    if (i.resolved) continue;
    const choices = EVENTS[i.id].choices(s).filter((c) => (c.needAssets ?? 0) <= s.assets);
    s = choose(s, i.id, choices[scatter(s, i.id, choices)].id);
  }
  return s;
};

/** Careers on the simple screens only: answer the story message, start the season. `see` looks at every plan. */
function careers(seeds: number[], see: (s: GameState) => GameState | void, desk = firstDesk): GameState[] {
  return seeds.map((seed) => {
    let s = newGame(seed % 2 ? 'history' : 'lottery', seed);
    for (let guard = 0; s.phase !== 'finale' && guard < 200; guard++) {
      if (s.phase === 'offseason' || s.phase === 'midseason') {
        s = desk(answer(s));
        s = see(s) ?? s;
        const next = startSeason(s);
        expect(next, `season ${s.idx} ${s.phase} did not start`).not.toBe(s);
        s = next;
      } else s = advance(s);
    }
    return s;
  });
}

/** One summer per act with co-stars and a story memo answered. */
const samples: GameState[] = [];
const collect = () => {
  if (!samples.length) careers([1, 2, 3], (s) => void (s.idx % 3 === 1 && samples.push(s)));
  return samples;
};

describe('the plan', () => {
  it('starts and finishes whole careers with only the story messages answered', { timeout: 60_000 }, () => {
    for (const s of careers([11, 12], () => undefined)) {
      expect(s.phase).toBe('finale');
      expect(s.history).toHaveLength(24);
    }
  });

  it('never lists a standing memo as a story message, and blocks only on story messages', () => {
    const s = newGame('history', 5);
    expect(s.inbox.map((i) => i.id)).toEqual(['welcome', ...STANDING]);
    expect(storyItems(s).map((i) => i.id)).toEqual(['welcome']);
    expect(planReady(s)).toBe(false);
    expect(startSeason(s)).toBe(s);
    expect(blockedBy(s)).toBe('welcome');
    const ready = answer(s);
    expect(planReady(ready)).toBe(true);
    expect(blockedBy(ready)).toBeNull();
    expect(startSeason(ready).phase).toBe('midseason');
  });

  it("does it himself for nothing, even when he cannot afford a star", () => {
    const s = { ...answer(newGame('history', 5)), assets: 0 };
    const next = startSeason(s);
    expect(next.phase).toBe('midseason');
    // Untouched: no chips, no trust, no bench players for the approach.
    expect([next.assets, next.trust, next.depth]).toEqual([s.assets, s.trust, s.depth]);
    expect(currentMandate(next)?.agreed).toBe(true);
  });

  it('keeps the minutes he set, and charges a light plan what the trainer memo charges', () => {
    const s = answer(newGame('history', 5));
    for (const target of TARGETS) {
      for (const b2b of ['play', 'rest'] as const) {
        const set = setMinutes(s, { ...minutesPlan(s), target, b2b });
        const next = startSeason(set);
        expect(minutesPlan(next)).toEqual(minutesPlan(set));
        const cost = target <= 33 ? 2 : 0;
        expect(next.trust).toBe(set.trust - cost);
        expect(lightCost(set)).toBe(cost);
        expect(leverEffects(s, 'minutes').find((o) => o.id === String(target))!.trust).toBe(target <= 33 ? -2 : 0);
      }
    }
    // The memo's own light answer costs the same.
    expect(choose(s, 'workload', 'managed').trust).toBe(s.trust - 2);
  });

  it('respects a memo answered before the update', () => {
    let s = answer(newGame('history', 5));
    s = choose(s, 'workload', 'heavy');
    s = choose(s, 'roster', 'hold');
    const next = startSeason(s);
    expect(next.workload).toBe('heavy');
    expect(next.assets).toBe(s.assets);
    expect(next.trust).toBe(s.trust);
  });

  it('carries the settings over to the next season, and drops a co-star offence without a co-star', () => {
    let s = answer(newGame('history', 5));
    s = pull(pull(pull(s, 'minutes', '38'), 'rest', 'on'), 'offence', 'lebron');
    const idx = s.idx;
    while (s.idx === idx) s = s.phase === 'recap' ? advance(s) : s.phase === 'offseason' || s.phase === 'midseason' ? startSeason(answer(s)) : advance(s);
    expect(minutesPlan(s)).toMatchObject({ target: 38, b2b: 'rest' });
    expect(offenceNow(s)).toBe('lebron');
    const alone = { ...pull(s, 'offence', 'costar'), costars: [] };
    expect(offenceNow(carryOver(alone))).toBe('shared');
    expect(offenceNow(startSeason(answer(alone)))).toBe('shared');
    // Back to shared is the plain automatic rotation again.
    expect(pull(pull(s, 'offence', 'costar'), 'offence', 'shared').rotation.auto).toBe(true);
  });
});

describe('the effect of every option', () => {
  it('orders the minutes: more never shows fewer wins, a worse chance, or an easier load', { timeout: 60_000 }, () => {
    for (const s of collect()) {
      const o = leverEffects(s, 'minutes');
      expect(o).toHaveLength(5);
      for (let i = 1; i < o.length; i++) {
        expect(o[i].wins, `season ${s.idx}: ${o[i].id} minutes`).toBeGreaterThanOrEqual(o[i - 1].wins);
        expect(o[i].dBody).toBeGreaterThan(o[i - 1].dBody);
        for (let k = 1; k <= 5; k++) expect(o[i].dReach[k], `season ${s.idx}: ${o[i].id} minutes, level ${k}`).toBeGreaterThanOrEqual(o[i - 1].dReach[k]);
      }
    }
  });

  it('shows the option in use as no change, once per control, and tells the truth about the others', { timeout: 60_000 }, () => {
    for (const s of collect()) {
      // The goal and the approach belong to the summer.
      const levers: Lever[] = s.phase === 'offseason' ? ['minutes', 'rest', 'offence', 'goal', 'approach'] : ['minutes', 'rest', 'offence'];
      for (const lever of levers) {
        const list = leverEffects(s, lever);
        const on = list.filter((o) => o.on);
        expect(on, `${lever} in season ${s.idx}`).toHaveLength(1);
        expect(on[0].dReach.every((d) => d === 0) && !on[0].dWins && !on[0].chips).toBe(true);
        for (const o of list) {
          if (o.on || o.blocked) continue;
          const next = pull(s, lever, o.id);
          expect(next, `${lever}/${o.id}`).not.toBe(s);
          expect(Math.round(next.assets - s.assets)).toBe(o.chips);
          const c = changeBetween(s, next);
          expect(c.reach[5]).toBe(o.dReach[5]);
          expect(c.wins).toBe(o.dWins);
        }
      }
    }
  });

  it('never touches the save, nor its dice', () => {
    for (const s of collect().slice(0, 4)) {
      const before = JSON.stringify(s);
      titleChance(s);
      headline(s);
      minutesNote(s);
      for (const lever of ['minutes', 'rest', 'offence', 'goal', 'approach'] as Lever[]) leverEffects(s, lever);
      expect(JSON.stringify(s)).toBe(before);
    }
  });

  it('agrees the goal he shows: chips for a bigger promise, never an ask the owner refuses', () => {
    let easier = 0;
    let harder = 0;
    for (const s of collect()) {
      const [down, , up] = leverEffects(s, 'goal');
      if (!up.blocked) {
        harder++;
        const next = pull(s, 'goal', 'harder');
        expect(next.assets - s.assets).toBe(Math.min(chipsForMore(s), 100 - s.assets));
        expect(currentMandate(next)!.agreed).toBe(true);
        expect(next.patience).toBe(s.patience);
      }
      if (!down.blocked) {
        easier++;
        const next = pull(s, 'goal', 'easier');
        expect(currentMandate(next)!.target).toBeLessThan(currentMandate(s)!.target);
        expect(next.patience).toBe(s.patience);
        if (actAt(s.idx).n === 1) expect(next.trust).toBe(s.trust);
      }
    }
    expect(harder).toBeGreaterThan(3);
    expect(easier).toBeGreaterThan(1);
  });
});

describe('the title chance', () => {
  it('meets the same luck every time, and agrees with the detailed projection', { timeout: 60_000 }, () => {
    for (const s of collect()) {
      const o = outcome(s);
      expect(outcome(structuredClone(s))).toBe(o);
      const long = projectSeason(s, currentRoster(s), 2000);
      expect(Math.abs(o.title - long.titleOdds), `season ${s.idx}`).toBeLessThan(0.1);
      expect(o.reach[1]).toBeGreaterThanOrEqual(o.reach[4]);
      expect(o.reach[5]).toBe(o.title);
    }
  });

  it('counts the record on the board at the deadline', () => {
    const s = startSeason(answer(newGame('history', 5)));
    const great = { ...s, run: { ...s.run!, locked: { ...s.run!.locked, wins: s.run!.locked.wins + 12 } } };
    const a = projectSeason(s, currentRoster(s), 100, 1);
    const b = projectSeason(great, currentRoster(s), 100, 1);
    expect(b.wins - a.wins).toBe(12);
    expect(b.playoffOdds).toBeGreaterThanOrEqual(a.playoffOdds);
  });

  it('plays the same playoffs in a projection as in a season: same dice, same result', () => {
    for (const s of collect()) {
      const by = { E: conferenceRivals(s, 'E'), W: conferenceRivals(s, 'W') };
      for (let k = 0; k < 40; k++) {
        const power = k % 8 === 0 ? null : 30 + k;
        const [a, b] = [throwaway(k), throwaway(k)];
        const real = playoffs(s, power, a, by);
        expect(quickPlayoffs(s, power, b, by)).toEqual({ level: real.level, champion: real.champion });
        expect(b()).toBe(a());
      }
    }
  });

  it('leaves the unseeded projection alone', () => {
    const s = newGame('history', 9);
    expect(projectSeason(s)).toEqual(projectSeason(s, currentRoster(s), 300, undefined));
  });

  it('puts the furthest round with a fair chance in the headline', () => {
    for (const s of collect()) {
      const k = headline(s);
      if (points(titleChance(s)) >= 2) expect(k).toBe(5);
      else expect(outcome(s).title).toBeLessThan(0.02);
    }
  });

  it('says what changed in a few words', () => {
    expect(winsWord(0.1)).toBe('Same');
    expect(winsWord(0.5)).toBe('+½ win');
    expect(winsWord(1.2)).toBe('+1 win');
    expect(winsWord(-2.4)).toBe('−2 wins');
    expect(changeLine({ reach: [0, 0, 0, 0, 0, 4], wins: 2.6, chips: -12, trust: -4, owner: 0 })).toBe('+4%, +3 wins, −12 chips, LeBron −4');
    expect(changeLine({ reach: [0, 0, 0, 0, 0, 0], wins: 0, chips: 0, trust: 0, owner: 0 })).toBe('');
  });
});
