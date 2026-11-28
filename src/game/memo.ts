import { TEAMS, teamName } from './data';
import type { Effects, EventDef, GameState } from './types';

export const T = (s: GameState) => teamName(s.teamId);
export const city = (s: GameState) => TEAMS[s.teamId].city;

export interface SimpleChoice {
  label: string;
  hint?: string;
  needAssets?: number;
  fx: Effects;
  out: string;
}

/** A plain memo: fixed text, fixed trade-offs. `{team}` and `{city}` are filled in. */
export function memo(id: string, from: string, subject: string, body: string, choices: SimpleChoice[], acts?: number[]): EventDef {
  const fill = (text: string, s: GameState) => text.replace(/\{team\}/g, T(s)).replace(/\{city\}/g, city(s));
  return {
    id,
    from,
    acts,
    subject: (s) => fill(subject, s),
    body: (s) => fill(body, s),
    choices: (s) =>
      choices.map((c, i) => ({
        id: String.fromCharCode(97 + i),
        label: c.label,
        hint: c.hint,
        needAssets: c.needAssets,
        effects: c.fx,
        outcome: fill(c.out, s),
      })),
  };
}
