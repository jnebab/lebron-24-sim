import { memo } from '../memo';
import type { EventDef } from '../types';

/** Act 4, The Long Sunset: offseason memos. Ageing, records, legacy, succession. */
export const ACT4_OFFSEASON: EventDef[] = [
  memo('a4_succession', 'Scouting Director', 'A prospect to inherit the place', 'The draft has a guard who could be the face of the franchise for ten years. He is available if we move up. He is also a year or two from being useful to a team trying to win now.', [
    { label: 'Trade up for the prospect', hint: 'The future; costs a lot', needAssets: 15, fx: { assets: -15, cast: 5, patience: 4 }, out: 'Two firsts buy the second pick. The rookie arrives wearing a suit that is a little too big.' },
    { label: 'Swap the pick for a veteran he likes', hint: 'Now, not later', needAssets: 4, fx: { cast: 4, trust: 5, assets: -4 }, out: 'A trusted veteran arrives for a pick nobody can pronounce. He sends a one-word text: "Thanks."' },
    { label: 'Keep the pick and draft late', hint: 'Cheap, quiet', fx: { assets: 5, trust: -2 }, out: 'You take the best player on the board at pick 27. He is called a project. He will be.' },
  ]),
  memo('a4_tour', 'His camp', 'A summer exhibition tour overseas', 'His sponsors have built a three-city exhibition tour for August, with a stadium crowd at every stop. He wants to go. The tour is lucrative, and it is also eleven flights in sixteen days for the oldest legs on our roster.', [
    { label: 'Approve the full tour', hint: 'Goodwill and revenue; wear', fx: { trust: 4, patience: 5, wear: 3 }, out: 'He plays in three cities before breakfast, by his own body clock. The sponsors send a very large fruit basket.' },
    { label: 'Cut it to one stop', hint: 'A compromise', fx: { trust: 1, patience: 2, wear: 1 }, out: 'One city, one crowd, one flight home. His agent describes the arrangement as "pragmatic."' },
    { label: 'Decline the tour', hint: 'Rest; sponsors and owner grumble', fx: { trust: -3, wear: -1 }, out: 'He spends August at home. The owner asks, twice, what the sponsors have been told.' },
  ]),
  memo('a4_mileage', 'Team Physician', 'The mileage report', 'I have added up his minutes, playoff games and practices. The total is more than most players log in twenty years. I can build him a recovery programme, but not a free one, or I can give him ten games off.', [
    { label: 'Build the recovery programme', hint: 'Costs money; he cheers', needAssets: 8, fx: { wear: -5, assets: -8, trust: 3 }, out: 'A cryotherapy suite and a sleep lab appear in the basement. He starts spending nights there.' },
    { label: 'Give him ten games off', hint: 'Wear drops; wins do too', fx: { rest: 8, wear: -5, wins: -2 }, out: 'He sits in the same suit for ten games and spends the time analysing film on a tablet.' },
    { label: 'Trust his own routine', hint: 'He is happy; risk grows', fx: { trust: 4, wear: 2 }, out: 'He nods and shows you a notebook with his schedule. It is better organised than yours.' },
  ]),
  memo('a4_small', 'Analytics', 'Him at centre', 'Our five-man units with him as the biggest player on the floor outscore opponents by a ridiculous margin. The cost is that he spends the night banging with players a decade younger.', [
    { label: 'Go small as a full-time look', hint: 'More points and wins; more wear', fx: { wins: 2, wear: 4, ppg: 1 }, out: 'The offence becomes quick and elegant. At 11 p.m. he is observed icing three separate body parts.' },
    { label: 'Use it only in crunch time', hint: 'A cautious dose', fx: { wins: 1, wear: 1 }, out: 'The lineup is used for eight minutes a game. Opponents do not have an answer for any of the eight.' },
    { label: 'Stay traditional', hint: 'Easier on him, less of a spark', fx: { trust: 2, wins: -1 }, out: 'The traditional lineup is solid and unremarkable. The analytics department prints the numbers anyway.' },
  ]),
  memo('a4_deal', 'His agent', 'The next contract, and the last one', 'He is open to a short deal. He knows the cap sheet as well as you do. The question is how much he wants to be paid, and how much he is willing to leave on the table to help you.', [
    { label: 'Pay him the full number', hint: 'He feels respected; the roster pays', fx: { trust: 6, cast: -5 }, out: 'He signs the maximum. The cap sheet looks like a hostage note.' },
    { label: 'Ask him to take a discount', hint: 'Roster improves; he feels measured', fx: { trust: -4, cast: 6 }, out: 'He agrees to leave a few million on the table and spends the winter mentioning it.' },
    { label: 'Offer a discount and a player option', hint: 'A middle road', fx: { trust: 1, cast: 3, patience: -2 }, out: 'A tidy compromise. His agent calls it "creative." The owner calls it "expensive."' },
  ]),
  memo('a4_title', 'His camp', 'A role after the playing', 'He would like a formal title in the front office when he is done: something with the word "president" in it. He is not asking for it yet. He wants to know that it is available.', [
    { label: 'Promise him the title', hint: 'He is grateful; ownership is not', fx: { trust: 6, patience: -5 }, out: 'A handshake and a napkin. You make a note to explain the napkin to ownership.' },
    { label: 'Defer the conversation', hint: 'Keeps the org chart', fx: { trust: -3, patience: 2 }, out: 'You say it is too early to discuss. He says that is what everyone said about 2003.' },
  ]),
];
