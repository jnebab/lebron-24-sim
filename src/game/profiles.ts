/** Peak-level skill grades, 1 (liability) to 10 (best of his era). The game's own scouting grades, not real statistics. */
export interface StarProfile {
  /** Outside shooting and floor spacing */
  shooting: number;
  /** On-ball creation: scoring and playmaking for others */
  creation: number;
  /** Perimeter and team defence */
  defence: number;
  /** Rim protection and interior presence */
  rim: number;
  rebounding: number;
  /** How reliably he stays on the floor across a career (10 = iron man, 1 = chronically injured) */
  durability: number;
  /** How much he needs the ball to be effective (10 = ball-dominant, 1 = pure off-ball) */
  ballNeed: number;
  /** Two-to-four-word scouting label, e.g. "Stretch big", "Two-way wing", "Pick-and-roll maestro" */
  archetype: string;
}

const p = (
  shooting: number,
  creation: number,
  defence: number,
  rim: number,
  rebounding: number,
  durability: number,
  ballNeed: number,
  archetype: string,
): StarProfile => ({ shooting, creation, defence, rim, rebounding, durability, ballNeed, archetype });

// Argument order: shooting, creation, defence, rim, rebounding, durability, ballNeed, archetype
export const PROFILES: Record<string, StarProfile> = {
  wade: p(5, 9, 8, 4, 5, 5, 8, 'Slashing guard'),
  bosh: p(7, 5, 6, 6, 7, 7, 4, 'Mobile stretch big'),
  melo: p(8, 8, 4, 2, 5, 7, 9, 'Isolation scoring forward'),
  duncan: p(4, 5, 9, 10, 10, 10, 4, 'Fundamental post anchor'),
  parker: p(4, 9, 3, 1, 2, 7, 8, 'Penetrating point guard'),
  ginobili: p(7, 8, 7, 2, 4, 5, 6, 'Crafty playmaking guard'),
  shaq: p(1, 6, 6, 10, 9, 6, 8, 'Dominant post scorer'),
  kobe: p(7, 9, 8, 2, 4, 8, 9, 'Shot-making guard'),
  dirk: p(10, 7, 3, 5, 7, 9, 6, 'Stretch forward'),
  nash: p(10, 10, 2, 1, 2, 7, 8, 'Pick-and-roll maestro'),
  garnett: p(6, 6, 10, 8, 9, 9, 4, 'Defensive power forward'),
  pierce: p(7, 7, 5, 2, 5, 9, 7, 'Scoring wing'),
  rallen: p(10, 5, 5, 1, 3, 9, 2, 'Movement shooter'),
  iverson: p(4, 10, 5, 1, 2, 6, 10, 'Scoring point guard'),
  tmac: p(7, 9, 6, 3, 5, 4, 8, 'Scoring wing creator'),
  yao: p(4, 4, 6, 9, 8, 3, 5, 'Skilled post centre'),
  carter: p(7, 7, 4, 2, 3, 8, 6, 'Athletic scoring wing'),
  kidd: p(5, 9, 8, 2, 7, 9, 6, 'Floor general'),
  billups: p(8, 8, 7, 1, 3, 8, 7, 'Shot-making lead guard'),
  rasheed: p(7, 4, 7, 6, 6, 8, 3, 'Stretch big'),
  bwallace: p(1, 1, 9, 10, 10, 9, 1, 'Defensive anchor'),
  brand: p(3, 5, 6, 8, 8, 7, 6, 'Interior scoring forward'),
  stoudemire: p(3, 6, 3, 6, 6, 4, 5, 'Pick-and-roll finisher'),
  pau: p(5, 7, 6, 7, 8, 8, 4, 'Passing big man'),
  zydrunas: p(5, 2, 5, 7, 7, 3, 3, 'Jump-shooting centre'),
  howard: p(1, 2, 8, 10, 10, 6, 4, 'Rim-running centre'),
  cp3: p(8, 10, 8, 1, 3, 6, 9, 'Pick-and-roll controller'),
  durant: p(9, 8, 6, 6, 6, 6, 7, 'Versatile scoring forward'),
  westbrook: p(3, 9, 5, 2, 7, 8, 10, 'Explosive point guard'),
  rose: p(5, 9, 4, 1, 3, 2, 9, 'Attacking guard'),
  harden: p(9, 10, 4, 1, 4, 8, 10, 'Isolation creator'),
  griffin: p(5, 7, 4, 5, 7, 5, 6, 'Playmaking forward'),
  love: p(8, 5, 3, 4, 10, 5, 4, 'Stretch rebounder'),
  kyrie: p(9, 10, 3, 1, 2, 5, 9, 'Shot-creating guard'),
  curry: p(10, 9, 4, 1, 3, 6, 7, 'Sharpshooting guard'),
  klay: p(10, 4, 7, 1, 3, 7, 2, 'Catch-and-shoot wing'),
  draymond: p(4, 6, 10, 6, 7, 8, 3, 'Defensive playmaker'),
  kawhi: p(8, 8, 10, 4, 6, 5, 6, 'Two-way wing'),
  pg13: p(8, 7, 8, 2, 5, 5, 6, 'Two-way scorer'),
  aldridge: p(7, 5, 5, 6, 7, 7, 5, 'Mid-range big'),
  butler: p(5, 8, 8, 2, 5, 5, 6, 'Two-way slasher'),
  lillard: p(10, 9, 3, 1, 3, 8, 10, 'Deep-range guard'),
  davis: p(6, 6, 9, 10, 9, 2, 4, 'Versatile rim protector'),
  derozan: p(4, 8, 4, 1, 3, 9, 8, 'Mid-range scorer'),
  giannis: p(4, 8, 9, 8, 9, 8, 8, 'Slashing forward'),
  jokic: p(7, 10, 5, 5, 10, 9, 7, 'Playmaking centre'),
  embiid: p(8, 8, 8, 9, 9, 3, 8, 'Two-way scoring centre'),
  simmons: p(1, 8, 8, 2, 7, 5, 6, 'Point forward'),
  towns: p(9, 6, 3, 5, 9, 7, 5, 'Shooting centre'),
  booker: p(9, 8, 4, 1, 3, 7, 7, 'Scoring guard'),
  jbrown: p(7, 6, 8, 2, 5, 8, 5, 'Athletic two-way wing'),
  tatum: p(9, 8, 7, 3, 7, 9, 7, 'Versatile scoring wing'),
  mitchell: p(8, 9, 5, 1, 3, 7, 9, 'Explosive scoring guard'),
  luka: p(9, 10, 3, 2, 7, 6, 10, 'Ball-dominant playmaker'),
  sga: p(8, 10, 8, 2, 3, 8, 8, 'Two-way guard'),
  edwards: p(8, 8, 6, 2, 5, 8, 7, 'Athletic scoring guard'),
  brunson: p(8, 9, 3, 1, 2, 8, 9, 'Crafty scoring guard'),
  wemby: p(8, 5, 10, 10, 9, 5, 4, 'Skilled rim protector'),
};
