# 24 Seasons

A text-based basketball management sim: an alternate history of LeBron James' 24-season career (2003–04 to 2026–27). You run the front office of whichever team he plays for, for all 24 years.

This is an unofficial fan project. It is not affiliated with the NBA, its teams or any player, and every message and quote in the game is fiction.

## How it plays

- **Four acts** give the career its shape: The Prodigy (years 1–5), The Crown (6–11), The Empire (12–18) and The Long Sunset (19–24). Each act has its own pool of dilemmas and its own expectations.
- **The inbox** is the interface. Each summer and each midseason, memos arrive from ownership, the coaching staff, his agent and others. Every reply trades off five meters: his trust, the supporting cast, picks and cap, owner patience, and the mileage on his body.
- **Hinge seasons** are where the timeline can leave the real one: the 2003 lottery, free agency in 2010, 2014 and 2018, the 2011 lockout, the 2020 bubble, his son's draft, and the 24th season.
- **You follow him.** If he changes teams, his new team hires you. With low trust he chooses the destination without you.
- **The ledger** compares your version of the career with the real one after every season.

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
- `src/game/events.ts`: every inbox message and hinge
- `src/game/engine.ts`: game state transitions, the season simulator, and the ledger maths
- `src/ui/`: React screens

The game saves to `localStorage` after every action.
