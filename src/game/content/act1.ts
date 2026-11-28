import { memo } from '../memo';
import type { EventDef } from '../types';

/** Act 1, The Prodigy: offseason memos. A teenager, a thin roster, an impatient owner. */
export const ACT1_OFFSEASON: EventDef[] = [
  memo('a1_vets', 'Head Coach', 'The veterans want their shots', 'Three of our older players have noticed that the offence now runs through one young player. None of them has complained to him. All of them have complained to me, at length, in the video room.', [
    { label: 'Protect his touches', hint: 'He grows; the room grumbles', fx: { trust: 5, cast: -3, wins: -1 }, out: 'The plays stay the same. Two veterans start eating lunch at a separate table.' },
    { label: 'Spread the shots around', hint: 'Peace in the room, less of him', fx: { cast: 3, trust: -5, ppg: -1 }, out: 'He averages two fewer shots a night and says nothing. His body language says a great deal.' },
  ]),
  memo('a1_endorse', 'His agent', 'Sponsor days during the season', 'His shoe and soft-drink partners each want a week of appearances, shoots and arena visits. The contracts are large and he is still very young. He wants to do all of it. Your staff would like a say in the dates.', [
    { label: 'Allow the full schedule', hint: 'He is delighted; he is tired', fx: { trust: 5, wear: 3 }, out: 'He films a commercial at dawn and plays that night. He calls the director "boss."' },
    { label: 'Trim it to the off days', hint: 'Protects his legs, annoys his agent', fx: { trust: -4, wear: -2, patience: 2 }, out: 'The sponsors move two shoots to Mondays. His agent sends a polite email with the word "disappointed" in it.' },
  ]),
  memo('a1_draftnight', 'Scouting Director', 'Draft night, one pick, three options', 'We hold a pick in the lottery. A polished college senior will help next winter. A teenage forward from overseas might be very good in four years, if he ever stops growing sideways. Or we can move down and collect picks.', [
    { label: 'Take the polished senior', hint: 'Helps now, modest ceiling', needAssets: 3, fx: { cast: 5, assets: -3 }, out: 'He is ready from day one. He is also, scouts agree, exactly what he looks like.' },
    { label: 'Draft the raw overseas teenager', hint: 'Future bet; LeBron likes the kid', fx: { trust: 4, cast: -2, assets: 4 }, out: 'The kid is introduced to him in the tunnel. LeBron offers to train with him every morning, and means it.' },
    { label: 'Trade down for future picks', hint: 'Cupboard fills; owner sours', fx: { assets: 10, cast: -3, patience: -3 }, out: 'You swap picks with a team in a hurry and receive two seconds and a promise.' },
  ]),
  memo('a1_mentor', 'Assistant GM', 'A mentor, or a roster spot', 'A thirty-six-year-old forward will sign for the minimum. He has played in four Finals and knows how to talk to a young star. The alternative is to keep the last roster spot open for a developmental guard.', [
    { label: 'Sign the veteran', hint: 'He learns the game; costs a pick', needAssets: 6, fx: { trust: 5, cast: 2, assets: -6 }, out: 'The veteran takes the locker next to his. By October they are arguing about film like old colleagues.' },
    { label: 'Keep the spot for the guard', hint: 'Cheaper, less guidance', fx: { cast: 1, assets: 4 }, out: 'The guard plays eleven minutes all year. His salary is the most sensible line on the sheet.' },
  ]),
  memo('a1_cover', 'PR Director', 'A national magazine cover', 'A national magazine wants him on its cover with a headline that calls him the future of the sport. He has been told not to read the piece. He will read the piece.', [
    { label: 'Accept the cover', hint: 'Sells tickets; piles on pressure', fx: { trust: 4, patience: 3, wins: -1 }, out: 'The issue sells out in Akron by noon. Visiting arenas start the game with the cover on the big screen.' },
    { label: 'Ask for a quieter profile', hint: 'Less noise, less goodwill', fx: { trust: -2, wins: 1 }, out: 'The magazine runs a smaller story on page 40 instead. The locker room is relieved.' },
  ]),
  memo('a1_profile', 'Beat Writer', 'A long piece on how decisions get made', 'A newspaper writer wants to follow you around the facility for a week and write about how a young superstar and an old front office make decisions together. The owner will read every word.', [
    { label: 'Open the doors', hint: 'Owner likes the publicity', fx: { patience: 5, trust: -3 }, out: 'The writer watches you take four phone calls and a nap. The piece is kind and slightly too revealing.' },
    { label: 'Keep it at arm’s length', hint: 'Protects his privacy', fx: { trust: 3, patience: -4 }, out: 'The writer gets one afternoon and a cold sandwich. The piece is polite and thin. Ownership notices both.' },
  ]),
];
