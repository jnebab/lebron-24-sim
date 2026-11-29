# 24 Seasons

A text-based basketball management sim: an alternate history of LeBron James' 24-season career (2003–04 to 2026–27). You run the front office of whichever team he plays for, for all 24 years.

This is an unofficial fan project. It is not affiliated with the NBA, its teams or any player, and every message and quote in the game is fiction.

## How it plays

- **Four acts** give the career its shape: The Prodigy (years 1–5), The Crown (6–11), The Empire (12–18) and The Long Sunset (19–24). Each act has its own pool of dilemmas and its own expectations.
- **The inbox** is the interface. Each summer and each midseason, memos arrive from ownership, the coaching staff, his agent and others. Every reply trades off five meters: his trust, the supporting cast, picks and cap, owner patience, and the mileage on his body.
- **Co-stars** are real players. The supporting cast is his role players plus up to three named stars, each worth more as he rises into his prime and less as he fades, until he retires or moves on. A co-star counts at his value times his **fit** beside LeBron (about 0.80 to 1.15): shooting around him helps, two ball-dominant creators overlap, and a roster with no rim protection values a big more. Low-durability and older co-stars sometimes miss part of a season, which the recap reports. Every landing spot arrives with the stars that team really had on opening night (Miami in 2010 comes with two).
- **The Trade Desk** (in **Roster & trades**, and a button in the inbox) opens every summer and at the deadline. It holds a team-needs report (spacing, creation, defence, rim protection, depth), projected wins and title odds for you and the top rivals, a market of every star with his availability (untouchable, listening, on the block) and asking price, and a scouting card per player: bio, contract, the game's own advanced metrics, a four-year projection and his fit. Offers mix picks & cap, role-player depth and your own co-stars, for one or more players from a team; the other side's answer is shown before you send it, with its reasons and what would close the gap. You can also shop a co-star to several teams, buy or sell role players, and extend a co-star in the final year of his deal (or re-sign him in July, at a higher price, or lose him). Every deal shows a before/after first: cast, fit, wins, title odds, a three-year outlook and how LeBron and the owner take it. Two deals per window, three co-stars at most, and a player you trade for cannot be moved again in the same window. The roster memo, his request for a named star and the deadline memo all point at the desk and use its prices. All metrics are the game's model for this timeline, not real statistics.
- **Rivals react to your timeline.** A team's strength comes from the stars on it in your version of history: a star on his team is not on theirs, a team he leaves gets weaker, and a superteam that only formed because he joined it never forms without him. Its stars stay where they were and make that team stronger instead. Every season records who won the title.
- **Hinge seasons** are where the timeline can leave the real one: the 2003 lottery, free agency in 2010, 2014 and 2018, the 2011 lockout, the 2020 bubble, his son's draft, and the 24th season.
- **You follow him.** If he changes teams, his new team hires you. With low trust he chooses the destination without you.
- **The ledger** compares your version of the career with the real one after every season.
- **Awards** follow from the season you built: All-Star selections and the game itself (East against West, then captains' teams from 2017–18), All-NBA and All-Defensive teams, Rookie of the Year, scoring titles, MVP and Finals MVP. MVP and All-NBA need enough games (65 from 2023–24). The **Awards** tab is the trophy case, set against the real career's honours.

## Run it

```sh
npm install
npm run dev      # play locally
npm test         # engine tests
npm run build    # type-check and build to dist/
BALANCE=1 npm test   # print outcome distributions over simulated careers
```

## Deploy

Pushes to `main` build and deploy the site to GitHub Pages via `.github/workflows/deploy.yml`. Other branches and pull requests run tests and a build via `ci.yml`. One-time setup: Settings -> Pages -> Source: GitHub Actions.

Live: https://jnebab.github.io/lebron-24-sim/

## Layout

- `src/game/data.ts`: teams, acts, landing spots, rating curves, and the real career's season lines
- `src/game/stars.ts`: the real stars, their prime years, values and real teams season by season
- `src/game/league.ts`: the derived cast (value times fit), co-star arrivals, contracts and departures, and rival strength
- `src/game/profiles.ts`: scouting grades per star (shooting, creation, defence, rim protection, rebounding, durability, ball dominance)
- `src/game/players.ts`: the player model on plain descriptions: age, the contract model, advanced metrics, projections, injury risk and fit
- `src/game/scouting.ts`: scouting cards, the team-needs report, and projections (expected wins, Monte Carlo title odds, three-year outlook) for any roster, real or hypothetical
- `src/game/trades.ts`: the trade desk: market status and prices, offers and answers, sales, extensions, role-player deals, reactions and before/after previews
- `src/game/prices.ts`: role-player prices shared by the desk and the memos
- `src/game/autoplay.ts`: simulated front offices for tests and the balance report
- `src/game/events.ts`: the standing memos, hinges and the pool registry
- `src/game/memo.ts`: the plain-memo helper
- `src/game/content/`: the memo pools: offseason memos one file per act, plus the midseason pool
- `src/game/engine.ts`: game state transitions, the season simulator, and the ledger maths
- `src/game/awards.ts`: season honours (All-Star Game, All-NBA, All-Defensive, Rookie of the Year, scoring title)
- `src/ui/`: React screens (inbox, roster and the trade desk, ledger, timeline, awards, recap, finale)

The game saves to `localStorage` after every action.
