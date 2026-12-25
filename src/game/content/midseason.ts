import { memo } from '../memo';
import { seasonForm } from '../season';
import type { EventDef, GameState } from '../types';

/** A memo that only arrives when the season so far supports what it says (always, before tip-off). */
function gated(ev: EventDef, ok: (f: NonNullable<ReturnType<typeof seasonForm>>, s: GameState) => boolean): EventDef {
  return { ...ev, when: (s) => { const f = seasonForm(s); return !f || ok(f, s); } };
}

/** Generic midseason memos: eligible in every act. */
export const MID_GENERIC: EventDef[] = [
  memo('m_roadtrip', 'Head Coach', 'Seven games in eleven nights', 'The schedule has put us on the road for a week and a half, with a flight at 1 a.m. in the middle of it. The staff would like to know how hard to push the starters.', [
    { label: 'Give him two games off', hint: 'Fresher; lose winnable games', fx: { rest: 2, wear: -3, wins: -1 }, out: 'He sits in Denver and Salt Lake. The team loses one, wins one, and loses a lot of sleep.' },
    { label: 'Cut practices, keep him in', hint: 'A small saving', fx: { wear: -1, trust: 1 }, out: 'The two practices become film sessions. He is asleep for the second one with his eyes open.' },
    { label: 'Play him every night', hint: 'Wins now, wear later', fx: { wear: 3, wins: 1 }, out: 'He plays all seven and scores 30 in six. The team bus smells of ice.' },
  ]),
  memo('m_leak', 'Beat Writer', 'A report on our books', 'A reporter has the next three years of our cap sheet, including a figure we told no one. I know where he got it. I suspect you do too.', [
    { label: 'Hunt for the leak', hint: 'Owner approves; staff resents it', fx: { patience: 4, trust: -3 }, out: 'You interview eleven people. The leak turns out to be a printer. It is fired in spirit.' },
    { label: 'Confirm it and frame it', hint: 'He appreciates the honesty', fx: { trust: 3, patience: -4 }, out: 'You hold a press conference and say the number is right and the plan is sound. The owner rereads the word "plan."' },
    { label: 'Ignore it', hint: 'Do not feed the story', fx: { trust: 1, patience: -1 }, out: 'The story lives for two days and a half. By Thursday it has been replaced by a mascot controversy.' },
  ]),
  gated(memo('m_tickets', 'Ownership', 'Seats are not selling', 'Mid-week games are showing empty rows. The business side suggests a promotion night with him in attendance, or a price cut, or nothing. I would like your opinion first.', [
    { label: 'Add a promotional appearance', hint: 'Owner happy; he works more', fx: { patience: 5, wear: 2, trust: -2 }, out: 'He meets a thousand children and signs one thousand and one shoes. The seats fill.' },
    { label: 'Discount the cheap seats', hint: 'Fills the building; costs revenue', needAssets: 4, fx: { patience: 2, assets: -4 }, out: 'The upper deck sells out. The accountant takes a long look at the average ticket price.' },
    { label: 'Hold the line on prices', hint: 'Revenue holds; the owner stews', fx: { patience: -4, assets: 3 }, out: 'The empty rows remain. The owner mentions them in every memo for a month.' },
  ]), (f) => f.pace < 50),
  memo('m_officials', 'League Office', 'Our complaint about the officiating', 'Our staff have submitted a list of eleven calls from last week that they believe were wrong. The league has acknowledged receiving it. The question is whether to take it public.', [
    { label: 'File a formal complaint', hint: 'He feels backed; ownership winces', fx: { trust: 4, patience: -3 }, out: 'The league replies with a short letter agreeing about four of the calls. The owner is not consoled.' },
    { label: 'Handle it privately', hint: 'Quiet, a little cold', fx: { patience: 3, trust: -2 }, out: 'A phone call is made. A supervisor says he will "take it under advisement." Nothing changes.' },
  ]),
];

/** Midseason messages tied to a single act (see `acts`). */
export const MID_ACT1: EventDef[] = [
  memo('m_a1_wall', 'Head Coach', 'His legs have hit the wall', 'It is January and the schedule has caught up with him. His legs have started to look it. He says he is fine. His shot says otherwise.', [
    { label: 'Rest him for two games', hint: 'Fresh legs; he is not pleased', fx: { rest: 2, wear: -2, trust: -1 }, out: 'He sits and watches in the tunnel with his arms crossed. He returns scoring 32.' },
    { label: 'Keep playing him', hint: 'Wins now; the legs pay', fx: { wear: 2, wins: 1 }, out: 'He plays through it. The shooting numbers improve slowly and then all at once.' },
  ], [1]),
  gated(memo('m_a1_push', 'Ownership', 'A playoff push to sell tickets', 'A playoff run would remake our finances for a year. We are two games out. I have heard that a veteran is available, but at a price. I am not asking you to spend it. I am asking whether you will.', [
    { label: 'Pay for the push', hint: 'Owner happy; the cupboard thins', needAssets: 10, fx: { patience: 6, assets: -10, cast: 4 }, out: 'A veteran arrives by plane in time for the road trip. He leads the second unit in assists in his first game.' },
    { label: 'Stay patient', hint: 'Preserve picks; owner sighs', fx: { patience: -4, assets: 4 }, out: 'You say the team is not ready. The owner writes the word "ready" on a pad and underlines it.' },
  ], [1]), (f) => f.seed >= 7 && f.seed <= 11),
  memo('m_a1_tv', 'League Office', 'More national broadcasts', 'The league would like to add three games to our national television schedule because of him. Every one of them falls on the second night of a back-to-back. The ratings will be wonderful.', [
    { label: 'Accept the games', hint: 'Revenue; wears him down', fx: { patience: 5, wear: 3 }, out: 'Three more games on national television. He scores 38 in the first one and is hobbling by the third.' },
    { label: 'Decline politely', hint: 'Rest; the owner is cool', fx: { patience: -3, wear: -1 }, out: 'The league moves the games to another team. The owner receives a stern fax about "exposure."' },
  ], [1]),
  memo('m_a1_charter', 'His camp', 'Friends on the charter', 'He would like four of his friends on the team plane for the road swing through the West. They are quiet and well-behaved, and they are not on the payroll. The insurance office has a form.', [
    { label: 'Say yes', hint: 'He is comfortable; the owner is not', fx: { trust: 5, patience: -4 }, out: 'The friends travel in the back and eat every meal in the hotel buffet. The insurance form is filed under "later."' },
    { label: 'Say no, politely', hint: 'Order; cooler relationship', fx: { trust: -4, patience: 3 }, out: 'The friends fly commercial. They arrive earlier than the team.' },
  ], [1]),
];

export const MID_ACT2: EventDef[] = [
  gated(memo('m_a2_seed', 'Head Coach', 'Chasing the top seed', 'We are one game behind the best record in the conference. A top seed means home court in every series. It also means playing the starters in games the owner will not remember.', [
    { label: 'Push the starters', hint: 'Wins now; wear later', fx: { wins: 2, wear: 4 }, out: 'He plays 39 minutes in a Tuesday game against the worst team in the league. The top seed is secured.' },
    { label: 'Rest the starters', hint: 'Healthy; lose the seed', fx: { wins: -2, wear: -2, rest: 3 }, out: 'The starters sit out the last three games. The seed slips by one, and the scouts note who is healthy.' },
  ], [2]), (f) => f.seed >= 2 && f.seed <= 4),
  memo('m_a2_rumours', 'Beat Writer', 'Rumours about his summer', 'A columnist has written that he will test free agency when his deal ends. No source is named. The piece is eleven hundred words and not one is a denial. Every opposing arena is now chanting at him.', [
    { label: 'Deny it publicly', hint: 'Owner relaxes; he rolls his eyes', fx: { trust: -3, patience: 3 }, out: 'You say he is committed. He is not asked, and he does not appreciate being quoted by proxy.' },
    { label: 'Say nothing', hint: 'Respect his space', fx: { trust: 2, patience: -3 }, out: 'The story simmers for a week. The owner calls you at midnight, twice.' },
  ], [2]),
  memo('m_a2_ball', 'Head Coach', 'One ball, two scorers', 'He and the team’s second-leading scorer are both averaging more shots than the offence can bear. They are polite about it. Their assists have dropped. I have two plans, and neither is quite fair.', [
    { label: 'Run more through him', hint: 'More of him; the other scorer sulks', fx: { ppg: 1.5, wins: -1, trust: 3 }, out: 'He takes eight more shots a week. The other scorer spends the next practice shooting alone.' },
    { label: 'Split the offence evenly', hint: 'Balanced; he is annoyed', fx: { wins: 1, trust: -3 }, out: 'The offence is fairer and a little blander. The assist numbers recover. His smile does not.' },
  ], [2]),
  memo('m_a2_rental', 'Assistant GM', 'A contender wants a rental, and we have one', 'A rival would like our backup guard for the stretch run. They are offering a good pick. We could also go the other way and buy a starter from a team on the edge of the playoff race.', [
    { label: 'Buy the starter', hint: 'A real upgrade; thin cupboard', needAssets: 15, fx: { cast: 7, assets: -15 }, out: 'The starter arrives for three picks and a promising backup. He guards the other team’s best player in his first game.' },
    { label: 'Decline both offers', hint: 'Keep the group together', fx: { assets: 3, trust: -2 }, out: 'You say you like what you have. You mean it, and you also hope it is true.' },
  ], [2]),
];

export const MID_ACT3: EventDef[] = [
  memo('m_a3_photo', 'PR Director', 'A cryptic photograph', 'He has posted a photograph of an empty court at night with no caption. It has been shared two million times. Analysts are reading it as a trade request, a retirement hint and an advert.', [
    { label: 'Ask him what it means', hint: 'Clarity; he feels watched', fx: { trust: -3, patience: 3 }, out: 'He says it was a nice photograph. The comments are not reassured.' },
    { label: 'Say it is just a photograph', hint: 'Protect him; ownership frets', fx: { trust: 3, patience: -3 }, out: 'The club tweets one word: "Nice." Ownership requests a briefing on tone.' },
  ], [3]),
  memo('m_a3_list', 'His camp', 'A list for the deadline', 'He has sent a list of three players he would like on the roster before the deadline. It is not a demand. It is typed, formatted and signed. The names run from expensive to impossible.', [
    { label: 'Chase the top name', hint: 'He is thrilled; the cupboard is bare', needAssets: 14, fx: { cast: 7, assets: -14, trust: 5 }, out: 'You send a package of firsts. By the deadline he is practising with the top name on his list.' },
    { label: 'Try the cheaper name', hint: 'A smaller step', needAssets: 5, fx: { cast: 3, assets: -5, trust: 2 }, out: 'The third name on the list arrives for a second-rounder and a handshake. He is gracious about it.' },
    { label: 'Explain why none will work', hint: 'Honest; frosty', fx: { trust: -5, assets: 2 }, out: 'You send a three-page note with salary-cap figures. He replies with a thumbs-up and no further comment.' },
  ], [3]),
  memo('m_a3_sensor', 'Analytics', 'The sleep monitor', 'We could track his sleep and recovery with a wearable ring. The data would help us manage his minutes. He has refused to put it on, on the grounds that it is "a leash with an app."', [
    { label: 'Insist on the monitor', hint: 'Better data; he bristles', fx: { trust: -4, wear: -2 }, out: 'He wears it for a week and then sends it back in a gift box. The data is, however, excellent.' },
    { label: 'Drop it', hint: 'He is happy; we are blind', fx: { trust: 2, wear: 1 }, out: 'The wearables are boxed up. He does his own tracking, in a notebook, with a pen.' },
  ], [3]),
  memo('m_a3_roleplayer', 'Assistant GM', 'A rival wants our role player', 'A rotation wing is about to hit free agency, and three other teams have noticed. We can extend him now at a fair price or let the market decide in the summer.', [
    { label: 'Extend him now', hint: 'Locks in the rotation; costs money', needAssets: 6, fx: { cast: 3, assets: -6, trust: 2 }, out: 'He signs for slightly more than he is worth. He buys everyone in the locker room lunch.' },
    { label: 'Let the market decide', hint: 'Keeps money; risks losing him', fx: { assets: 3 }, out: 'He enters the summer with a long list of suitors. You are number four.' },
  ], [3]),
];

export const MID_ACT4: EventDef[] = [
  memo('m_a4_night', 'Ownership', 'A milestone night at home', 'He is two games away from a major milestone. One of them is on the road on a back-to-back. The other is at home, on a night the trainer has marked as a rest night. You can see where this is going.', [
    { label: 'Move the rest day', hint: 'A big night; extra wear', fx: { wear: 3, patience: 5 }, out: 'He plays the home game. The arena stands for four minutes. The trainer sits for none of them.' },
    { label: 'Stick to the plan', hint: 'Healthy; fans grumble', fx: { wear: -2, patience: -3 }, out: 'He gets the night off as planned. The milestone happens on a Thursday in a visiting arena. It is no less loud.' },
  ], [4]),
  memo('m_a4_both', 'Head Athletic Trainer', 'Both ends of the back-to-back', 'He wants to play both nights of the back-to-back. I do not think it is wise. He thinks it is the only way to feel like himself. The decision is a little bit about the knees and a little bit about pride.', [
    { label: 'Let him play both', hint: 'He is happy; the body pays', fx: { wear: 5, wins: 1, trust: 3 }, out: 'He plays both nights and scores 53 in total. He ices the knees for two hours on the plane.' },
    { label: 'Sit him on night two', hint: 'Safer; he grumbles', fx: { wear: -3, wins: -1, trust: -3, rest: 1 }, out: 'He sits and watches from the bench in a suit. The team loses by two.' },
  ], [4]),
  memo('m_a4_kid', 'Head Coach', 'The kid wants the last shot', 'The young guard has been the best player on the floor in three of the last four fourth quarters. He would like the ball in the last possession. LeBron would like it too. They have not said so out loud.', [
    { label: 'Give the kid the late shots', hint: 'The future; his pride', fx: { cast: 3, trust: -4, wins: -1 }, out: 'The kid takes the last shot and misses. LeBron is the first to pat him on the back, with an expression you cannot quite read.' },
    { label: 'Keep it with him', hint: 'Experience; the kid sulks', fx: { trust: 3, wins: 1 }, out: 'He takes the last shot and hits it. The kid claps harder than anyone.' },
  ], [4]),
  memo('m_a4_asked', 'Beat Writer', 'Everyone is asking if this is it', 'Every reporter in every arena is asking whether this is his last season. He is tired of being asked. I think the club should either answer on his behalf or shield him from the question.', [
    { label: 'Ask him to address it', hint: 'Owner relaxes; he is uneasy', fx: { trust: -3, patience: 3 }, out: 'He gives a seven-minute answer that says very little. Every outlet leads with a different sentence.' },
    { label: 'Shield him from the question', hint: 'He is grateful; ownership frets', fx: { trust: 4, patience: -3 }, out: 'The club bans the question from postgame press conferences. It appears in the hallway instead.' },
  ], [4]),
];
