import { memo } from '../memo';
import type { EventDef } from '../types';

/** Act 2, The Crown: offseason memos. Title-or-bust, and a contract clock. */
export const ACT2_OFFSEASON: EventDef[] = [
  memo('a2_clock', 'His agent', 'The contract clock', 'He has two years left. We can talk about an extension now, or we can all pretend the calendar is not there. Other teams are already pretending very loudly.', [
    { label: 'Extend him now', hint: 'Security; costs flexibility', needAssets: 8, fx: { trust: 7, assets: -8, patience: 3 }, out: 'He signs a new deal in your office and takes the pen. Ownership sends a bottle of something old.' },
    { label: 'Wait until next summer', hint: 'Keeps cap room; he feels it', fx: { trust: -4, assets: 6 }, out: 'The talks are "constructive," according to both sides. Everyone watches the calendar anyway.' },
  ]),
  memo('a2_bench', 'Head Coach', 'The bench cannot score', 'In the playoffs the second unit has scored 11 points a night, and four of them were free throws. I need two scorers who can play without him on the floor. Or I can play him more.', [
    { label: 'Trade a pick for a scoring guard', hint: 'Real help; thinner cupboard', needAssets: 12, fx: { cast: 6, assets: -12 }, out: 'A guard arrives with a quick release and a long contract. The bench scores 21 a night by Christmas.' },
    { label: 'Promote the young wings', hint: 'Cheap; slow', fx: { cast: 2, wins: -1, assets: 2 }, out: 'The young wings get their minutes and, with them, the experience of being booed on the road.' },
    { label: 'Give him more minutes', hint: 'Wins now, wear later', fx: { wear: 4, wins: 2, trust: -2 }, out: 'He plays 42 a night without being asked. The trainer starts a second file.' },
  ]),
  memo('a2_trainers', 'Head Athletic Trainer', 'His private training staff', 'He wants his own trainers, chef and masseur inside our building from June to October. They are excellent. They also answer to nobody on our payroll.', [
    { label: 'Open the facility to them', hint: 'He recovers well; ownership frowns', fx: { trust: 5, wear: -3, patience: -2 }, out: 'A chef takes over the players’ lounge. The nutrition numbers improve. The grocery bill does too.' },
    { label: 'Insist on one shared programme', hint: 'Control; he feels policed', fx: { trust: -4, patience: 2 }, out: 'The two staffs share a whiteboard. For three weeks they do not share a single word.' },
  ]),
  memo('a2_rival', 'Analytics', 'The rival’s new roster', 'A conference rival has assembled three stars. Our model gives them a better chance in a series than us by about a third. We can chase them, or we can trust our age curve and wait for theirs.', [
    { label: 'Match them with a big trade', hint: 'A better team; the picks are gone', needAssets: 15, fx: { cast: 7, assets: -15 }, out: 'You send three picks for a starting forward. A columnist calls it "the arms race." He means it as praise.' },
    { label: 'Wait for their chemistry to crack', hint: 'Saves assets; he frets', fx: { assets: 5, wins: -1, trust: -3 }, out: 'You say patience is a strategy. He asks whether the strategy has a date.' },
    { label: 'Ask him to carry more of the load', hint: 'Wins now, wear later', fx: { wear: 4, wins: 2, trust: 2 }, out: 'He plays more minutes and takes more shots. The numbers say he can. Nobody has asked the knees.' },
  ]),
  memo('a2_letter', 'Ownership', 'A title is the only measure', 'I have written down my expectations for the season in a letter to the board. It is short. It has one sentence. I would like you to read it and tell me whether you can agree with it.', [
    { label: 'Promise a title', hint: 'Owner relaxes; he reads the headlines', fx: { patience: 7, trust: -2 }, out: 'You sign the letter. The owner frames a copy. You have never been so aware of a calendar.' },
    { label: 'Refuse to promise', hint: 'Honest, and costly', fx: { patience: -6, trust: 3 }, out: 'You say nobody promises a title. The owner says nobody gets a second sentence like that.' },
    { label: 'Trade the promise for budget', hint: 'Owner pays, owner remembers', fx: { patience: -4, cast: 5, assets: 4 }, out: 'You will sign if the cheque book opens. It opens a little. The owner starts a ledger.' },
  ]),
  memo('a2_exception', 'Scouting Director', 'The mid-level exception', 'We still have our mid-level exception. The best free agent in range is a veteran wing who defends three positions and shoots like a man who learned the game yesterday. Or we can keep the exception for a midseason injury.', [
    { label: 'Spend it now', hint: 'A real rotation piece', needAssets: 8, fx: { cast: 5, assets: -8 }, out: 'He signs within a day. His first three-pointer in the preseason makes the coach clap.' },
    { label: 'Save the exception', hint: 'Flexibility; he wants help', fx: { assets: 6, trust: -2 }, out: 'The exception sits unused in July and August. Your phone does not.' },
  ]),
];
