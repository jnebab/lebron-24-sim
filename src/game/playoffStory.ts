/**
 * One plain sentence about each playoff game. Every template says when it is true
 * (the score, the state of the series, the calls you made, his line), and the most
 * telling ones that fit are preferred. Fictional narration only: no quotes.
 */
import type { Calls, PostGameFull, Rng } from './types';

/** What a sentence can draw on. `w` and `l` count the game being told. */
export interface StoryCtx {
  me: string;
  opp: string;
  round: number;
  n: number;
  home: boolean;
  /** Everyone is on one campus: no home crowd, no home floor */
  bubble: boolean;
  won: boolean;
  us: number;
  them: number;
  q: [number, number][];
  w: number;
  l: number;
  /** He was down 3-1 earlier in this series */
  down31: boolean;
  min: number;
  pts: number;
  reb: number;
  ast: number;
  /** Best co-star's last name ('' when he has none to speak of) and his points */
  mate: string;
  matePts: number;
  star: string;
  starPts: number;
  calls: Calls;
  /** Win chance before the game, 0 to 1 */
  p: number;
  /** His legs before the game */
  legs: number;
  /** The opponent had already adjusted to this defence or offence */
  ready: { defence: boolean; offence: boolean };
  wire?: PostGameFull['wire'];
  /** Who takes the last three when you kick it out ('' for a role player) */
  kick: string;
}

interface View extends StoryCtx {
  /** The opponent mid-sentence and at the start of one */
  o: string;
  O: string;
  /** Verb for them: "Boston is", "the Lakers are" */
  is: (one: string, many: string) => string;
  margin: number;
  /** Lead after the first quarter, at half-time and after three quarters (negative: behind) */
  first: number;
  half: number;
  third: number;
  closeout: boolean;
  out: boolean;
  /** The season was on the line */
  facing: boolean;
  tired: boolean;
  roundName: string;
  shooter: string;
}

interface Line {
  id: string;
  /** How telling it is: 5 for a moment like a Game 7, 1 for a night like any other */
  tier: 1 | 2 | 3 | 4 | 5;
  when: (c: View) => boolean;
  text: (c: View) => string;
}

const line = (id: string, tier: Line['tier'], when: Line['when'], text: Line['text']): Line => ({ id, tier, when, text });
/** A line about somebody's own floor or crowd: never told in the bubble. */
const floor = (id: string, tier: Line['tier'], when: Line['when'], text: Line['text']): Line => line(id, tier, (c) => !c.bubble && when(c), text);

const wire = (c: View, kind: 'down' | 'up', choice: string, worked: boolean) => !!c.wire && c.wire.kind === kind && c.wire.choice === choice && c.wire.worked === worked;
const quiet = (c: View) => !c.wire;

export const LINES: Line[] = [
  // --- The last possession -----------------------------------------------------------------
  line('w-drive-1', 5, (c) => wire(c, 'down', 'drive', true), () => 'He took it all the way to the rim and scored as the clock ran out.'),
  line('w-drive-2', 5, (c) => wire(c, 'down', 'drive', true), (c) => `One man, one drive, one basket. ${c.O} had the lead until the last second.`),
  line('w-drive-3', 5, (c) => wire(c, 'down', 'drive', true) && c.tired, () => 'On tired legs he still beat his man to the rim, and it fell at the horn.'),
  line('w-kick-1', 5, (c) => wire(c, 'down', 'kick', true), (c) => `Two men went with him, he found ${c.shooter} in the corner, and the three was good at the horn.`),
  line('w-kick-2', 5, (c) => wire(c, 'down', 'kick', true), (c) => `He gave up the last shot and ${c.shooter} buried it.`),
  line('w-pull-1', 5, (c) => wire(c, 'down', 'pull', true), () => 'He rose up from fifteen feet with a hand in his face and won it.'),
  line('w-pull-2', 5, (c) => wire(c, 'down', 'pull', true), () => 'Two dribbles, one step back, and the jumper dropped as time ran out.'),
  line('l-drive-1', 5, (c) => wire(c, 'down', 'drive', false), () => 'He got to the rim and it rolled off. That was the game.'),
  line('l-drive-2', 5, (c) => wire(c, 'down', 'drive', false), (c) => `They met him at the rim. ${c.O} won by ${c.margin}.`),
  line('l-kick-1', 5, (c) => wire(c, 'down', 'kick', false), (c) => `He found ${c.shooter} open in the corner. The three rattled out.`),
  line('l-kick-2', 5, (c) => wire(c, 'down', 'kick', false), (c) => `The pass was right and the look was clean. ${c.shooter[0].toUpperCase() + c.shooter.slice(1)} missed it.`),
  floor('l-pull-1', 5, (c) => wire(c, 'down', 'pull', false), () => 'The last jumper was short, and the building knew before it landed.'),
  line('l-pull-2', 5, (c) => wire(c, 'down', 'pull', false), (c) => `He settled for the jumper and it hit the back rim. ${c.O} got away with one.`),
  line('w-foul', 5, (c) => wire(c, 'up', 'foul', true), (c) => `You fouled on purpose, ${c.o} missed at the line, and you held on by ${c.margin}.`),
  line('w-foul-2', 5, (c) => wire(c, 'up', 'foul', true), () => 'The foul was a gamble. The free throws stayed out and the lead stayed yours.'),
  line('w-switch', 5, (c) => wire(c, 'up', 'switch', true), (c) => `You switched everything, he ended up on the ball, and ${c.o} never got a clean look.`),
  line('w-switch-2', 5, (c) => wire(c, 'up', 'switch', true), () => 'Every screen met a switch. The last shot was a bad one, and it missed.'),
  line('w-trap', 5, (c) => wire(c, 'up', 'trap', true), (c) => `The trap knocked the ball loose with two seconds left. You won by ${c.margin}.`),
  line('w-trap-2', 5, (c) => wire(c, 'up', 'trap', true), (c) => `The trap forced a pass nobody wanted. ${c.O} ran out of time.`),
  line('l-foul', 5, (c) => wire(c, 'up', 'foul', false), (c) => `You fouled on purpose and ${c.o} made both. Your last heave was not close.`),
  line('l-switch', 5, (c) => wire(c, 'up', 'switch', false), (c) => (c.star ? `The switch left a smaller man on ${c.star}, who scored over him to win it.` : `The switch left a small man on a big one, and ${c.o} scored over him to win it.`)),
  line('l-trap', 5, (c) => wire(c, 'up', 'trap', false), (c) => `The trap left a shooter alone, and ${c.o} stole it at the horn.`),

  // --- Winning it all, or the last game of the season ----------------------------------------
  line('title-1', 5, (c) => c.closeout && c.round === 3, (c) => `Champions. He had ${c.pts} points, ${c.reb} rebounds and ${c.ast} assists on the night it was won.`),
  floor('title-2', 5, (c) => c.closeout && c.round === 3 && !c.home, (c) => `You won the title on ${c.o}'s floor, and the building went quiet.`),
  floor('title-3', 5, (c) => c.closeout && c.round === 3 && c.home, () => 'You won the title at home, and nobody in the building sat down for the last five minutes.'),
  line('title-7', 5, (c) => c.closeout && c.round === 3 && c.n === 7, (c) => `Game 7 of the Finals, and he played ${c.min} minutes of it. Champions.`),
  line('title-31', 5, (c) => c.closeout && c.round === 3 && c.down31, (c) => `Down 3-1 in the Finals, and you won the title anyway. ${c.O} will hear about it for years.`),
  line('fin-out', 5, (c) => c.out && c.round === 3, (c) => `The season ends one series short. ${c.O} won the title.`),
  line('fin-out-2', 5, (c) => c.out && c.round === 3 && c.pts >= 28, (c) => `He scored ${c.pts} in the last game of the Finals and watched ${c.o} celebrate.`),

  // --- Game 7 ---------------------------------------------------------------------------------
  line('g7-w-1', 5, (c) => c.n === 7 && c.won, (c) => `Game 7. He played ${c.min} minutes, scored ${c.pts}, and sent ${c.o} home.`),
  floor('g7-w-road', 5, (c) => c.n === 7 && c.won && !c.home, (c) => `A Game 7 on the road, and you walked out with it, ${c.us}-${c.them}.`),
  line('g7-w-mate', 5, (c) => c.n === 7 && c.won && c.matePts >= 24, (c) => `Game 7 belonged to ${c.mate}: ${c.matePts} points when it mattered most.`),
  line('g7-w-31', 5, (c) => c.n === 7 && c.won && c.down31, (c) => `Three straight wins from 3-1 down. ${c.O} had this series won and let it go.`),
  line('g7-l-1', 5, (c) => c.n === 7 && !c.won, (c) => `Seven games, and it ended one short. He had ${c.pts} in the last one.`),
  line('g7-l-legs', 5, (c) => c.n === 7 && !c.won && c.tired, (c) => `By Game 7 there was nothing left in his legs, and ${c.o} pulled away.`),
  floor('g7-l-home', 5, (c) => c.n === 7 && !c.won && c.home, (c) => `You had Game 7 at home and ${c.o} took it anyway.`),
  line('g7-l-31', 5, (c) => c.n === 7 && !c.won && c.down31, () => 'You came all the way back from 3-1 down and lost the last one.'),

  // --- Facing elimination -----------------------------------------------------------------------
  line('e-31', 5, (c) => c.facing && c.won && c.l === 3 && c.w === 2 && c.calls.minutes === 'all', (c) => `Down 3-1, he played ${c.min} minutes and forced a sixth game.`),
  line('e-31-b', 4, (c) => c.facing && c.won && c.l === 3 && c.w === 2, (c) => `Down 3-1, you are still here. ${c.O} ${c.is('has', 'have')} to pack for another game.`),
  line('e-32', 5, (c) => c.facing && c.won && c.w === 3 && c.n === 6, (c) => `With the season on the line he scored ${c.pts}, and there will be a Game 7.`),
  floor('e-32-b', 4, (c) => c.facing && c.won && c.w === 3 && c.n === 6 && !c.home, (c) => `You went to ${c.o}'s floor to stay alive, and did.`),
  line('e-30', 4, (c) => c.facing && c.won && c.w === 1, () => 'Nobody comes back from 3-0, but you are playing at least one more.'),
  line('swept', 5, (c) => c.out && c.w === 0, (c) => `Swept. ${c.O} ${c.is('was', 'were')} better every single night.`),
  line('swept-2', 5, (c) => c.out && c.w === 0 && c.pts >= 28, (c) => `He scored ${c.pts} in the last one and it changed nothing. Swept.`),
  line('out-1', 4, (c) => c.out && c.w > 0, (c) => `The season ends in Game ${c.n}. He left the floor with ${c.pts} points and nothing to show for them.`),
  line('out-legs', 5, (c) => c.out && c.tired, (c) => `He had nothing left after ${c.min} minutes, and the season is over.`),
  floor('out-home', 4, (c) => c.out && c.home, () => 'The season ended on your own floor, and most of the crowd stayed to clap him off.'),
  line('out-star', 4, (c) => c.out && !!c.star && c.starPts >= 30, (c) => `${c.star} scored ${c.starPts} to end your season.`),

  // --- Closing a series out ---------------------------------------------------------------------
  line('sweep', 5, (c) => c.closeout && c.l === 0 && c.round < 3, () => 'Four games, four wins. He gets extra days off before the next round.'),
  line('sweep-2', 4, (c) => c.closeout && c.l === 0 && c.round < 3, (c) => `You swept ${c.o}. They never found an answer.`),
  line('close-1', 4, (c) => c.closeout && c.n < 7, (c) => `He closed ${c.o} out in ${c.n} games with ${c.pts} points.`),
  floor('close-road', 4, (c) => c.closeout && !c.home && c.n < 7, (c) => `You finished the series on ${c.o}'s floor.`),
  line('close-31', 5, (c) => c.closeout && c.n === 5, () => 'Done in five. You did not need the sixth game or want it.'),

  // --- Blowouts and comebacks ---------------------------------------------------------------------
  line('bw-1', 3, (c) => quiet(c) && c.won && c.margin >= 20 && c.half >= 12 && c.min <= 37, () => 'It was over by half-time, and he watched most of the fourth quarter from the bench.'),
  line('bw-2', 3, (c) => quiet(c) && c.won && c.margin >= 20, (c) => `You won by ${c.margin}. ${c.O} looked ready to go home.`),
  floor('bw-3', 3, (c) => quiet(c) && c.won && c.margin >= 25 && !c.home, (c) => `You ran ${c.o} off their own floor by ${c.margin}.`),
  line('bl-1', 3, (c) => quiet(c) && !c.won && c.margin >= 20, (c) => `A ${c.margin}-point beating. The film session will be short and unpleasant.`),
  floor('bl-2', 3, (c) => quiet(c) && !c.won && c.margin >= 20 && c.home, (c) => `${c.O} beat you by ${c.margin} in your own building, and it emptied early.`),
  line('bl-3', 3, (c) => quiet(c) && !c.won && c.margin >= 20 && c.half <= -12, (c) => `You were down ${-c.half} at half-time and never got back into it.`),
  line('cb-1', 4, (c) => quiet(c) && c.won && c.half <= -8, (c) => `Down ${-c.half} at half-time, he brought you all the way back.`),
  line('cb-2', 4, (c) => quiet(c) && c.won && c.third <= -6, (c) => `Down ${-c.third} going into the fourth quarter, he took over and won it.`),
  line('co-1', 4, (c) => quiet(c) && !c.won && c.half >= 8, (c) => `You led by ${c.half} at half-time and let it get away.`),
  line('co-2', 4, (c) => quiet(c) && !c.won && c.third >= 6, (c) => `A ${c.third}-point lead going into the fourth quarter was not enough.`),

  // --- The defence you called -----------------------------------------------------------------------
  line('d-star-w', 3, (c) => c.calls.defence === 'star' && c.won && !!c.star && c.starPts <= 20, (c) => `He took ${c.star} all night and held ${c.star} to ${c.starPts} points.`),
  line('d-star-w2', 3, (c) => c.calls.defence === 'star' && c.won && !!c.star, (c) => `He guarded ${c.star} himself, and ${c.star} had to work for all ${c.starPts} points.`),
  line('d-star-l', 3, (c) => c.calls.defence === 'star' && !c.won && !!c.star && c.starPts >= 26, (c) => `He chased ${c.star} all night, and ${c.star} still scored ${c.starPts}.`),
  line('d-star-l2', 3, (c) => c.calls.defence === 'star' && !c.won && !!c.star && c.starPts < 26, (c) => `He held ${c.star} to ${c.starPts}, and the rest of them beat you.`),
  line('d-paint-w', 3, (c) => c.calls.defence === 'paint' && c.won, (c) => `You packed the paint and ${c.o} could not find a way in.`),
  line('d-paint-w2', 3, (c) => c.calls.defence === 'paint' && c.won && c.them < 95, (c) => `Five men in the lane, ${c.them} points allowed. It was ugly and it worked.`),
  line('d-paint-l', 3, (c) => c.calls.defence === 'paint' && !c.won, (c) => `You packed the paint, and ${c.o} made you pay from outside.`),
  line('d-ready-l', 4, (c) => c.ready.defence && !c.won, (c) => `${c.O} had seen that defence before and knew exactly where to go.`),
  line('d-ready-w', 4, (c) => c.ready.defence && c.won && c.margin <= 10, (c) => `${c.O} ${c.is('was', 'were')} ready for your defence this time. You won anyway, by ${c.margin}.`),

  // --- The offence you called -------------------------------------------------------------------------
  line('o-lbj-w', 3, (c) => c.calls.offence === 'lebron' && c.won && c.pts >= 25, (c) => `Everything ran through him, and he gave you ${c.pts} points and ${c.ast} assists.`),
  line('o-lbj-l', 3, (c) => c.calls.offence === 'lebron' && !c.won, (c) => `Everything ran through him, and ${c.pts} points were not enough.`),
  line('o-lbj-ready', 4, (c) => c.calls.offence === 'lebron' && c.ready.offence && !c.won, () => 'They had adjusted: two men met him every time he touched the ball.'),
  line('o-share-w', 3, (c) => c.calls.offence === 'share' && c.won && !!c.mate && c.matePts >= 24, (c) => `You gave ${c.mate} the ball, and ${c.mate} gave you ${c.matePts} points.`),
  line('o-share-w2', 3, (c) => c.calls.offence === 'share' && c.won && !!c.mate, (c) => `${c.mate} ran the offence for long stretches and he got to rest his legs.`),
  line('o-share-l', 3, (c) => c.calls.offence === 'share' && !c.won && !!c.mate && c.matePts < 22, (c) => `${c.mate} got the shots and finished with ${c.matePts}. It was not enough.`),
  line('o-share-l2', 3, (c) => c.calls.offence === 'share' && !c.won && !!c.mate && c.matePts >= 22, (c) => `${c.mate} had ${c.matePts}, and nobody else made anything.`),
  line('o-share-ready', 4, (c) => c.calls.offence === 'share' && c.ready.offence && !c.won && !!c.mate, (c) => `They sent a second man at ${c.mate} this time, and the offence stalled.`),
  line('o-three-w', 3, (c) => c.calls.offence === 'threes' && c.won, () => 'The threes fell all night. That is most of the story.'),
  line('o-three-w2', 4, (c) => c.calls.offence === 'threes' && c.won && c.p < 0.42, () => 'Nobody gave you a chance in this one, so you shot your way in.'),
  line('o-three-l', 3, (c) => c.calls.offence === 'threes' && !c.won, () => 'You lived by the three tonight, and it did not love you back.'),
  line('o-three-l2', 3, (c) => c.calls.offence === 'threes' && !c.won && c.margin >= 14, (c) => `The threes would not fall, every miss was a fast break, and you lost by ${c.margin}.`),
  line('o-three-ready', 4, (c) => c.calls.offence === 'threes' && c.ready.offence && !c.won, (c) => `${c.O} ran you off the three-point line this time.`),

  // --- His minutes and his legs --------------------------------------------------------------------------
  line('m-all-w', 3, (c) => c.calls.minutes === 'all' && c.won && c.margin <= 9 && c.min >= 43, (c) => `He played ${c.min} minutes because you needed all of them.`),
  line('m-all-l', 3, (c) => c.calls.minutes === 'all' && !c.won && c.min >= 43, (c) => `${c.min} minutes from him, and still not enough. He will feel that one in the next game.`),
  line('m-save-w', 3, (c) => c.calls.minutes === 'save' && c.won, (c) => `You got the win and he got his rest: only ${c.min} minutes.`),
  line('m-save-l', 3, (c) => c.calls.minutes === 'save' && !c.won, () => 'You bought his legs some rest and paid for it with a loss.'),
  line('t-l', 4, (c) => c.tired && !c.won, () => 'His legs were gone by the fourth quarter, and every jumper came up short.'),
  line('t-l2', 4, (c) => c.tired && !c.won, () => 'He was a step slow all night. The heavy minutes are catching up with him.'),
  line('t-w', 4, (c) => c.tired && c.won, () => 'He won this one on tired legs. He cannot do many more of those.'),

  // --- Where the series stands ----------------------------------------------------------------------------
  floor('s-10-road', 3, (c) => c.n === 1 && c.won && !c.home, () => 'You took the first game on the road, and home court with it.'),
  line('s-10', 2, (c) => c.n === 1 && c.won, (c) => `A good start: you lead ${c.o} 1-0.`),
  floor('s-01-home', 3, (c) => c.n === 1 && !c.won && c.home, (c) => `${c.O} took home court away from you on the first night.`),
  line('s-01', 2, (c) => c.n === 1 && !c.won, () => 'The first one got away. There is time.'),
  line('s-20', 3, (c) => c.n === 2 && c.w === 2, (c) => `Two games, two wins. ${c.O} ${c.is('is', 'are')} in trouble already.`),
  line('s-02', 3, (c) => c.n === 2 && c.l === 2, () => 'Down 2-0. The next one decides whether this is a series.'),
  line('s-30', 3, (c) => c.n === 3 && c.w === 3, () => 'Up 3-0. Nobody loses from here.'),
  floor('s-03', 4, (c) => c.n === 3 && c.l === 3, () => 'Down 3-0. All that is left is pride and one very long flight.'),
  line('s-22', 3, (c) => c.n === 4 && c.w === 2, () => 'Level at 2-2. It is a three-game series now.'),
  line('s-31', 3, (c) => c.n === 4 && c.w === 3, () => 'Up 3-1. One more and he gets some days off.'),
  line('s-13', 3, (c) => c.n === 4 && c.l === 3, () => 'Down 3-1. The next loss ends the season.'),
  line('s-32', 3, (c) => c.n === 5 && c.won && c.w === 3 && c.l === 2, () => 'The fifth game is the one that swings a series, and you have it.'),
  line('s-23', 3, (c) => c.n === 5 && !c.won && c.w === 2, () => 'You lost the swing game. One more like it and you are done.'),
  line('s-33', 4, (c) => c.n === 6 && !c.won && c.w === 3, (c) => `You had a chance to finish it. Now ${c.o} ${c.is('gets', 'get')} a Game 7.`),

  // --- Big nights and bad ones ------------------------------------------------------------------------------
  line('p-td', 3, (c) => c.pts >= 10 && c.reb >= 10 && c.ast >= 10, (c) => `A triple-double in the ${c.roundName}: ${c.pts} points, ${c.reb} rebounds, ${c.ast} assists.`),
  line('p-40-w', 4, (c) => c.pts >= 40 && c.won, (c) => `${c.pts} points. ${c.O} tried four different men on him.`),
  line('p-40-l', 4, (c) => c.pts >= 40 && !c.won && c.matePts < 22, (c) => `He scored ${c.pts} and lost. Nobody else showed up.`),
  line('p-low-w', 3, (c) => c.pts <= 18 && c.won, (c) => `Only ${c.pts} points from him, and the others carried the night.`),
  line('p-low-l', 3, (c) => c.pts <= 18 && !c.won, (c) => `${c.pts} points. He could not find his shot, and nobody covered for him.`),
  line('p-mate-w', 3, (c) => !!c.mate && c.matePts >= 30 && c.won, (c) => `${c.mate} scored ${c.matePts}. Nights like that are why you wanted a second star.`),
  line('p-mate-l', 3, (c) => !!c.mate && c.matePts >= 30 && !c.won, (c) => `${c.mate} scored ${c.matePts} and it was wasted.`),
  line('p-mate-low', 2, (c) => !!c.mate && c.matePts <= 11 && !c.won, (c) => `${c.mate} had ${c.matePts} points. He needed more help than that.`),
  line('p-star-l', 3, (c) => !!c.star && c.starPts >= 33 && !c.won, (c) => `${c.star} scored ${c.starPts}, and nobody you sent could slow it down.`),
  line('p-star-w', 3, (c) => !!c.star && c.starPts >= 33 && c.won, (c) => `${c.star} scored ${c.starPts} for ${c.o}. You had more.`),
  line('p-upset', 3, (c) => c.won && c.p < 0.33, (c) => `Not many people had you winning this one. ${c.us}-${c.them}.`),
  line('p-slip', 3, (c) => !c.won && c.p > 0.68, (c) => `This was one you were supposed to win. ${c.O} did not agree.`),

  // --- A night like any other -----------------------------------------------------------------------------------
  line('n-w1', 1, (c) => c.won, (c) => `He had ${c.pts} points, ${c.reb} rebounds and ${c.ast} assists, and you did the rest.`),
  line('n-w2', 1, (c) => c.won && c.margin <= 8 && Math.abs(c.third) <= 6, (c) => `Tight all the way, and yours by ${c.margin}.`),
  floor('n-w3', 1, (c) => c.won && c.home, () => 'The home crowd got what it came for.'),
  floor('n-w4', 1, (c) => c.won && !c.home, (c) => `A win on ${c.o}'s floor. Those are worth more at this time of year.`),
  line('n-w5', 2, (c) => c.won && c.margin >= 9 && c.third <= c.margin - 6, (c) => `You pulled away in the fourth quarter and won by ${c.margin}.`),
  line('n-w6', 2, (c) => c.won && c.first > 0 && c.half > 0 && c.third > 0, (c) => `In front after every quarter. You won by ${c.margin}.`),
  line('n-w7', 2, (c) => c.won && Math.abs(c.third) <= 3, (c) => `Nothing in it after three quarters. You had the better finish, ${c.us}-${c.them}.`),
  line('n-w8', 2, (c) => c.won && c.ast >= 11, (c) => `${c.ast} assists from him. The ball kept finding the open man.`),
  line('n-w9', 2, (c) => c.won && c.reb >= 12, (c) => `He had ${c.reb} rebounds to go with his ${c.pts} points.`),
  line('n-l1', 1, (c) => !c.won, (c) => `He had ${c.pts} points, ${c.reb} rebounds and ${c.ast} assists. ${c.O} had the last word.`),
  line('n-l2', 1, (c) => !c.won && c.margin <= 8 && Math.abs(c.third) <= 6, (c) => `Close all night, and lost by ${c.margin}.`),
  floor('n-l3', 1, (c) => !c.won && !c.home, (c) => `${c.O} held serve at home.`),
  floor('n-l4', 1, (c) => !c.won && c.home, () => 'You lost one at home, and those are hard to get back.'),
  line('n-l5', 2, (c) => !c.won && c.margin >= 9 && c.third >= 6 - c.margin, (c) => `${c.O} pulled away in the fourth quarter and won by ${c.margin}.`),
  line('n-l6', 2, (c) => !c.won && c.first < 0 && c.half < 0 && c.third < 0, (c) => `Behind after every quarter. You lost by ${c.margin}.`),
  line('n-l7', 2, (c) => !c.won && Math.abs(c.third) <= 3, (c) => `Nothing in it after three quarters. ${c.O} had the better finish, ${c.them}-${c.us}.`),
  line('n-l8', 2, (c) => !c.won && c.pts >= 30, (c) => `He scored ${c.pts}. It took more than that tonight.`),
];

const ROUND = ['first round', 'second round', 'conference finals', 'Finals'];

function view(c: StoryCtx): View {
  // "the Lakers" mid-sentence, "The Lakers" to open one; cities stand as they are.
  const o = c.opp.startsWith('LA ') ? `the ${c.opp.slice(3)}` : c.opp;
  const lead = (k: number) => c.q[k][0] - c.q[k][1];
  return {
    ...c,
    o,
    O: o[0].toUpperCase() + o.slice(1),
    is: (one, many) => (o === c.opp ? one : many),
    margin: Math.abs(c.us - c.them),
    first: lead(0),
    half: lead(1),
    third: lead(2),
    closeout: c.won && c.w === 4,
    out: !c.won && c.l === 4,
    facing: (c.won ? c.l : c.l - 1) === 3,
    tired: c.legs < 60,
    roundName: ROUND[c.round],
    shooter: c.kick || 'an open shooter',
  };
}

/** Every line that is true of this game. */
export function fitting(ctx: StoryCtx): Line[] {
  const v = view(ctx);
  return LINES.filter((l) => l.when(v));
}

/** One sentence for this game: the more telling, the likelier, and nothing twice in a run while something else fits. */
export function tellGame(ctx: StoryCtx, rng: Rng, told: string[]): { id: string; text: string } {
  const v = view(ctx);
  const fits = fitting(ctx);
  const fresh = fits.filter((l) => !told.includes(l.id));
  let pool = fresh.length ? fresh : fits;
  const top = Math.max(...pool.map((l) => l.tier));
  // A decisive night is told as one; an ordinary night can lean on any of its details.
  pool = pool.filter((l) => l.tier >= (top === 5 ? 5 : top - 1));
  const weight = (l: Line) => (l.tier === top ? 2 : 1);
  let roll = rng() * pool.reduce((a, l) => a + weight(l), 0);
  const pick = pool.find((l) => (roll -= weight(l)) <= 0) ?? pool[pool.length - 1];
  return { id: pick.id, text: pick.text(v) };
}
