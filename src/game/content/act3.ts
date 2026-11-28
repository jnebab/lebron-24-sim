import { memo } from '../memo';
import type { EventDef } from '../types';

/** Act 3, The Empire: offseason memos. His off-court power and his say over the roster. */
export const ACT3_OFFSEASON: EventDef[] = [
  memo('a3_recruit', 'Assistant GM', 'He is calling free agents himself', 'Two agents have told me, with barely concealed glee, that he has been phoning their clients to talk about "the project." The league has rules about that. We have no rule at all about him.', [
    { label: 'Look the other way', hint: 'Help arrives; ownership sweats', fx: { cast: 5, trust: 3, patience: -5 }, out: 'Two veterans sign for less than they were offered elsewhere. The league office sends a letter of inquiry that you file under "later."' },
    { label: 'Ask him to stop', hint: 'Clean hands, cold shoulder', fx: { trust: -6, patience: 3 }, out: 'He says he was "only catching up with friends." He catches up with fewer of them.' },
  ]),
  memo('a3_docuseries', 'His camp', 'A docuseries wants a season of access', 'His production company has sold a streaming series about the season. They want cameras in the practice facility, the bus and the locker room. He is excited. Your coach is not.', [
    { label: 'Approve full access', hint: 'He loves it; the room hates it', fx: { trust: 6, patience: -5 }, out: 'A camera operator becomes a regular in the training room. Two players start giving interviews to the ceiling.' },
    { label: 'Limit it to non-game days', hint: 'A compromise', fx: { trust: 2, patience: 1 }, out: 'Cameras are barred from the bench and the film room. The finished series is lovely and slightly dull.' },
    { label: 'Decline the cameras', hint: 'Focus; he feels blocked', fx: { trust: -5, patience: 3, wins: 1 }, out: 'The series is shot in a hotel lobby and a car park. He tells nobody what he thinks of that.' },
  ]),
  memo('a3_devhire', 'His camp', 'A name for player development', 'He has a candidate for the open player-development role: a former college coach and a close friend. The candidate is perfectly qualified. He is also never going to tell him he is wrong.', [
    { label: 'Hire his candidate', hint: 'He is comfortable; you are exposed', fx: { trust: 7, patience: -3 }, out: 'The new hire attends practice in the same colour of tracksuit as his boss. The pairing works, mostly.' },
    { label: 'Run an independent search', hint: 'Better process; he is cooler', fx: { trust: -4, cast: 2 }, out: 'Your search lands on a younger coach with good ideas. He tests them on the second-string and wins a few bets.' },
  ]),
  memo('a3_meeting', 'Head Coach', 'A players-only meeting', 'He called a players-only meeting before the first practice and asked for a rotation change. The starter being replaced found out from a teammate. I am not sure whether to be grateful or insulted.', [
    { label: 'Back the coach', hint: 'Authority holds; he is annoyed', fx: { trust: -5, cast: 2, patience: 2 }, out: 'The rotation stays. At the next practice the players’ meeting runs for eleven minutes without you.' },
    { label: 'Let him set the rotation', hint: 'His team, his decisions', fx: { trust: 6, wins: 1, cast: -2 }, out: 'The starter moves to the bench and takes it well. The coach takes it as a note.' },
  ]),
  memo('a3_summit', 'His agent', 'A dinner with other stars', 'He is hosting a dinner for several stars at the end of the summer. Nobody is calling it a summit, which is how you know it is one. The question is whether we know the guest list.', [
    { label: 'Ask to sit in on it', hint: 'Intelligence; he bristles', fx: { cast: 4, trust: -4 }, out: 'You are given the second-best table. You hear a good deal and say almost nothing.' },
    { label: 'Let it happen', hint: 'Trust him; ownership frets', fx: { trust: 3, patience: -4 }, out: 'The dinner ends at midnight. By morning there are four different versions of what was said.' },
  ]),
  memo('a3_fine', 'League Office', 'A fine over a post', 'The league is fining him for a social-media post about officiating. The amount is small. The principle is large. He has asked if the club will pay it and say so.', [
    { label: 'Pay it and defend him', hint: 'He is backed; ownership winces', fx: { trust: 5, patience: -3 }, out: 'The club releases a statement in his support. The league files it under "noted."' },
    { label: 'Ask him to pay and apologise', hint: 'Order; he cools', fx: { trust: -5, patience: 3 }, out: 'He pays the fine and posts a one-line apology. It is not a warm one.' },
  ]),
];
