import { describe, expect, it } from 'vitest';
import { HOT_SEAT, newGame } from './engine';
import { EVENTS } from './events';
import { bodyWord, lebronWord, ownerWord, status } from './status';

describe('status words', () => {
  it('turn on the thresholds the engine uses', () => {
    expect(lebronWord(80).word).toBe('Thrilled');
    expect(lebronWord(65).word).toBe('Happy');
    expect(lebronWord(64).word).toBe('Fine');
    expect(lebronWord(35).word).toBe('Unhappy');
    expect(lebronWord(34).word).toBe('Leaving');
    expect(ownerWord(HOT_SEAT).word).toBe('Hot seat');
    expect(ownerWord(HOT_SEAT + 1).word).toBe('Watching');
    expect(bodyWord(50).word).toBe('Good');
    expect(bodyWord(51).word).toBe('Worn');
    expect(bodyWord(70).word).toBe('Running on empty');
    expect(bodyWord(0).word).toBe('Fresh');
  });

  it('give every value a word', () => {
    for (let v = 0; v <= 100; v++) for (const f of [lebronWord, ownerWord, bodyWord]) expect(f(v).word).toBeTruthy();
    expect(status(newGame('history', 1))).toMatchObject({ lebron: { word: 'Fine' }, owner: { word: 'Secure' }, body: { word: 'Fresh' }, chips: 40 });
  });

  it('match what he does at his free agency', () => {
    const s = { ...newGame('history', 3), idx: 7, inbox: [{ id: 'fa2010' }] };
    const menu = (trust: number) => EVENTS.fa2010.choices({ ...s, trust }).map((c) => c.id).join();
    expect(menu(65)).toBe(menu(80));
    expect(menu(64)).toBe(menu(35));
    expect(menu(65)).not.toBe(menu(64));
    expect(menu(35)).not.toBe(menu(34));
  });
});
