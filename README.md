# 24 Seasons

A text-based basketball management sim: an alternate history of LeBron James' 24-season career (2003–04 to 2026–27). You run the front office of whichever team he plays for, for all 24 years.

This is an unofficial fan project. It is not affiliated with the NBA, its teams or any player, and every message and quote in the game is fiction.

## How it plays

You run LeBron's team for 24 seasons. If he moves, his new team hires you. Every screen has one big number, your **title chance** (tonight's chance in the playoffs), and shows what each choice does to it before you choose.

**Season**

1. **Summer plan.** Answer the story message, if there is one. Then set his minutes, who runs the offence, the owner's goal, your approach to the summer and the coach. Everything starts from last year's settings, so you can also just start the season.
2. **Deadline plan.** The same screen in February, with the record so far. That record is locked in: changes only count for the games that are left.
3. **Playoffs.** One game at a time, with three calls before each one (more below).
4. **Season review.** The result, the honours, what changed for you, and how it compares with the real LeBron.

**The playoffs** are played one game at a time. Before each game you make three calls: LeBron's minutes, the defence and the offence. Each option shows what it does to tonight's win chance and, when it spends or saves his legs, to the next game's. The other team adjusts to every defence or offence you use: it stops working, and comes back in full after two games left alone, so changing calls is the way to coach. Every night starts from normal calls. About a quarter of the late games (Games 5 to 7 and the Finals) stop on the last possession and ask you what to do, with the chance of each option shown. On neutral calls every series is exactly as likely as it always was; good coaching is worth about half a title over a career, and taking the best number for tonight every night leaves you no better off than not coaching at all. You can also play out a series on the calls you have set (each one whenever it works), or skip to the end, which runs the old simulator with the same dice. Every result is saved before it is shown, so a reload changes nothing.

**Players**

- **My team**: what each co-star adds in wins, how he fits, his age and his contract.
- **Get players**: everyone you could add, in one list with the most wins first. Each player comes with up to three ready-made deals the other side accepts, or a signing with its chance.
- **Coach**: keep him, or see what another coach would change.
- **Detailed screens**: the trade desk, the draft room, the free-agency board and the owner, for anyone who wants to build every deal by hand.

**Career**: your numbers next to the real ones, the timeline, the awards, past careers and your backup.

Four things to look after, in words at the top of every screen: **LeBron** (if he is unhappy when his contract is up, in 2010, 2014 or 2018, he leaves without asking you), the **owner** (out of patience, he puts your job on the line), LeBron's **body** (it wears down faster with more minutes), and your **chips** (draft picks and salary-cap room, counted together: they pay for every move).

History reacts to you. A star on your team is not on his real one, so rivals get weaker or stronger. The big forks are the 2003 lottery, his free agency in 2010, 2014 and 2018, the 2011 lockout, the 2020 bubble, his son's draft and the 24th season.

Co-stars, teams and results of the real career are real; coaches, owners, role players and prospects are made up. Every rating, chance and projection is the game's own model, not a real statistic.

## Saves and past careers

The career is saved in the browser after every step, with a backup from the start of each of the last two summers. A save that cannot be read (damaged, from another version, or naming something the game does not know) is never deleted: it is set aside and the title screen says what happened. **Your save** (in the Career tab under Past careers, and on the title screen) copies the career as a code or a file and restores one, with a preview first; do that now and then, because Safari can clear a website's data after about a week without a visit. A finished career, or one given up after three seasons or more, is kept under **Past careers** and compared with the real one (40 at most). Raising `SAVE_VERSION` needs a step in `MIGRATIONS` (`src/game/save.ts`); a test fails without it.

## Run it

```sh
npm install
npm run dev      # play locally
npm test         # engine tests
npm run build    # type-check and build to dist/
BALANCE=1 npm test   # print outcome distributions over simulated careers
POST_BALANCE=1 npx vitest run src/game/playoffs.balance.test.ts   # what coaching the playoffs is worth
```

## 3D scenes

Four moments are drawn in 3D with three.js, only for the eye: the ball on the title screen, the last shot of a playoff game, the trophy when you win the title, and the shelf in the trophy case. The season review also lands like a thrown newspaper, in plain CSS. None of it touches the game: the result is decided and saved first, and the last shot plays the picture that belongs to it (`src/three/wire.ts`, held against every story line by `scenes.test.ts`).

- All 3D code sits in `src/three/` behind one dynamic import, fetched when the page is idle. `src/ui/Scene.tsx` puts a scene on the page: it reserves the space, shows the flat version until the 3D one has drawn its first picture, and keeps the flat one if anything goes wrong.
- One WebGL context at a time. Drawing stops off screen and on a hidden page, and people who ask for less motion get a still picture.
- A phone may take the context away while another app is open. The ball, the trophy and the shelf are then built once more when the page is visible, without their entrance; if that is lost within five seconds too, the flat version stays.
- "3D scenes" in the panel at the top of the screen turns it all off; the 3D code is then never fetched.
- Everything is procedural: no models, pictures or fonts to download.

`scenes.html` shows any scene at any moment while `npm run dev` runs, for looking closely and for photographs. It is not part of the build. For example `/scenes.html?scene=shot&picture=corner&t=0.7&theme=dark&w=370&h=330&bg=card`, `?scene=champions&season=8&label=2011–12&t=4`, `?scene=shelf&titles=8,9,12,16&w=370&h=176` or `?scene=ball`. Leave out `t` to see it move.

## Deploy

Pushes to `main` build and deploy the site to GitHub Pages via `.github/workflows/deploy.yml`. Other branches and pull requests run tests and a build via `ci.yml`. One-time setup: Settings -> Pages -> Source: GitHub Actions.

Live: https://jnebab.github.io/lebron-24-sim/

## Layout

- `src/game/save.ts`, `vault.ts`, `backup.ts`, `shelf.ts`: reading and checking a save, what is stored on the device, backup codes, and past careers (`src/ui/useSave.ts` connects them to the app)
- `src/game/data.ts`: teams, acts, landing spots, rating curves, and the real career's season lines
- `src/game/stars.ts`: the real stars, their prime years, values and real teams season by season
- `src/game/league.ts`: the derived cast (value times fit), co-star arrivals, contracts and departures, and rival strength
- `src/game/profiles.ts`: scouting grades per star (shooting, creation, defence, rim protection, rebounding, durability, ball dominance)
- `src/game/players.ts`: the player model on plain descriptions: age, the contract model, advanced metrics, projections, injury risk and fit
- `src/game/scouting.ts`: scouting cards, the team-needs report, and projections (expected wins, Monte Carlo title odds, three-year outlook) for any roster, real or hypothetical
- `src/game/plan.ts`: the season plan: the controls and what every option changes, last year's settings carried over, the headline number, and starting the season with only the story messages answered
- `src/game/quickdeals.ts`: everyone you could add now in one list, ordered by what the first deal for each does to the number you are watching, and the ready-made deals (the list reads the same deals as the player's card)
- `src/game/status.ts`: the words in the header, with the engine's own thresholds
- `src/game/trades.ts`: the trade desk: market status and prices, offers and answers, sales, extensions, role-player deals, reactions and before/after previews; trade talks (counter-offers, the talks meter, cold teams, salary dumps, rival bids) and the offers other teams bring each window
- `src/game/draft.ts`: the draft room: classes (real stars at their real slot plus generated prospects), the scouts' uncertain reading, your pick and the order, pick trades, drafting, and prospects in development
- `src/game/freeagency.ts`: the free-agency board: the cap sheet, the pool and rival suitors, signing chance and bids, role players, your own free agents, and the scouting view of his own free-agency destinations
- `src/game/coach.ts`: head coaches: systems and the fit modifier they apply, ratings and their effects, incumbents and candidates (deterministic, fictional), contracts, opinions, the hot seat, and hiring
- `src/game/rotation.ts`: roles, usage, the bench creator and closing lineup, role satisfaction, the minutes plan and its presets, and the floor (the cast as the coach and the rotation use it)
- `src/game/season.ts`: the season in two stretches with the same dice, and the 20-game, deadline and 60-game reports
- `src/game/playoffs.ts`: the playoffs game by game: the bracket, the arithmetic that turns a series chance into a game chance, the calls and their effects, his legs, the last shot, and handing the result back to the season (`playoffStory.ts`: the one-line stories)
- `src/game/owner.ts`: the owner: profiles, the yearly mandate and its default, negotiation (answers, counters, agreeing), the budget overrun, the on-track estimate and the season's verdict
- `src/game/prices.ts`: role-player prices shared by the desk and the memos
- `src/game/bench.ts`: the bench behind `depth`: role players, keeping their values equal to depth after every change (newcomers, upgrades, departures, ageing), the plain-language depth scale, and the role-player market; `benchstats.ts`: their model line, fit and the needs they cover (display only)
- `src/game/autoplay.ts`: simulated front offices for tests and the balance report (`autoOffice.ts`: their handling of the mandate and the offers on the desk)
- `src/game/events.ts`: the standing memos, hinges and the pool registry
- `src/game/memo.ts`: the plain-memo helper
- `src/game/content/`: the memo pools: offseason memos one file per act, plus the midseason pool
- `src/game/engine.ts`: game state transitions, the season simulator, and the ledger maths
- `src/game/awards.ts`: season honours (All-Star Game, All-NBA, All-Defensive, Rookie of the Year, scoring title)
- `src/ui/`: React screens. `App.tsx` holds the three tabs; `Plan.tsx`, `Playoffs.tsx`, `GetPlayers.tsx`, `MyTeam.tsx`, `CoachPick.tsx` and `Career.tsx` are the simple screens (`simple.tsx` has the big number and the option buttons they share, `simple.css` and `playoffs.css` the styles; `ahead.ts` works out the list of players in short slices, so it is there when you open it); `TradeDesk.tsx`, `DraftRoom.tsx`, `FreeAgency.tsx`, `Owner.tsx`, `Coach.tsx` and `Rotation.tsx` are the detailed ones

- `src/three/`: the 3D scenes. `flight.ts`, `net.ts`, `drop.ts`, `rows.ts` and `wire.ts` are plain arithmetic (how the ball flies, how the net swings, which picture goes with which ending); `ball.ts`, `shot.ts`, `champions.ts` and `shelf.ts` are the scenes; `stage.ts` runs one of them on a canvas and cleans up after it

The game saves to `localStorage` after every action.
