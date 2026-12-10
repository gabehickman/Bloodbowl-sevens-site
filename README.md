# Blood Bowl Sevens League

A small web app for running an in-person Blood Bowl Sevens (BB2025) league with friends.
Games are played on the table; everything else happens here:

- **Roster builder** with live validation: 600k budget, 7–11 players, at most 4 non-Linemen, positional limits, the required Lineman Veteran, staff, re-rolls and fans.
- **Roster manager**: hire players, buy re-rolls and staff, rename players, write notes, release players (if the league allows it), re-draft between seasons and retire teams.
- **Match reports**: either coach enters the result. The opponent confirms it, then the whole post-game sequence runs automatically: winnings, Dedicated Fans, SPP or Sevens advancement, injuries, missed games, Expensive Mistakes and records.
- **Level-ups**: the official Sevens rule (one skill per team per game, Primary D3 route or random Secondary route) or the core BB2025 SPP rules. The commissioner chooses which.
- **Competitions**: round-robin leagues (single or double), knockouts or open play, with standings, fixtures and points settings.
- **Rules reference**: Sevens rules, all 31 rosters, skills and traits, advancement and injury tables, and the latest FAQs, each with its source and a confidence level. See [RULES.md](RULES.md).
- **PIN login**: coaches pick their name and enter a 4–8 digit PIN. The first coach to register becomes the **commissioner** (admin).

## Running it with Docker (easiest for development)

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/), then from the repo folder:

```bash
docker compose up
```

Open **http://localhost:5173**. The first start takes a minute while it installs packages.

- Edits to files in `src/` show up straight away: the page hot-reloads and the API restarts.
- The database is the file `data/league.db` in the repo folder. It survives restarts. Delete the `data` folder to start over with an empty league.
- Stop with `Ctrl+C`, or `docker compose down`.
- To try the production build instead, run `docker compose --profile prod up --build` and open http://localhost:3000.

## Running it without Docker

Requires **Node 22.13+**. It uses the built-in `node:sqlite`, so there is no database server to install.

```bash
npm install
npm run dev        # API on :3000 and Vite on :5173 (open http://localhost:5173)
```

Production:

```bash
npm run build      # builds the client into dist/client
npm start          # serves the API and the built client on $PORT (default 3000)
```

Other scripts: `npm test` (Vitest: rules engine plus a full API league flow) and `npm run typecheck`.

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `data/league.db` | SQLite file. Put it on a persistent volume. |
| `INVITE_CODE` | unset | If set, registering a new coach requires this code. Recommended for anything reachable from the internet. |
| `NODE_ENV` | | `production` makes the session cookie `Secure` (HTTPS only). |
| `INSECURE_COOKIES` | | Set to `1` to run in production mode over plain HTTP (e.g. on a LAN). |

### Deploying

Any host that runs a Node container with a persistent disk will work (Fly.io, Railway, Render, a Raspberry Pi…).
A `Dockerfile` is included:

```bash
docker build -t bb7 .
docker run -p 3000:3000 -v bb7data:/app/data -e INVITE_CODE=letmein bb7
```

On Fly.io or Railway, mount a volume at `/app/data` and set `INVITE_CODE`.
The commissioner can download a full JSON backup from the **Commissioner** page at any time.

## How a league runs

1. The first person to register is the commissioner. They open **Commissioner → League settings** and choose:
   - **Advancement**: `SPP (core BB2025)`, the default, or `Official Sevens`, with no SPP and one skill per team per game.
   - Whether players and staff can be **fired**.
   - Whether **Expensive Mistakes** apply.
   - Whether **pro-team offers** are used (Sevens advancement only).
2. Everyone registers with a PIN and builds a team with **New team**.
3. The commissioner creates a **competition**. Coaches join with a team, then the commissioner starts it, which generates fixtures.
4. After a tabletop game, either coach opens the fixture and enters the report. The report covers fan rolls, TDs, casualties, completions, interceptions, MVP, injuries, stalling, concessions and Expensive Mistakes rolls. Dice can be rolled in-app or typed in from the table.
5. The **opponent confirms** the report, which applies it to both teams. If a coach owns both teams, the report applies at once. The commissioner can revert a confirmed report as long as neither team has changed since.
6. Coaches spend their advancements on the team page with **Level up**.

The commissioner can also reset PINs, promote other commissioners, transfer teams and use **Adjust** on any team. Adjust fixes treasury, fans, re-rolls, SPP and injuries, and grants Sevens advancements; every change is logged.

## Project layout

```
src/shared/     rules engine shared by server and client
  data/         rosters.json, skills.json (rules data)
  engine.ts     team building, validation, TV, all roster actions and level-ups
  postgame.ts   match report validation and the post-game sequence
  competition.ts schedules and standings
  config.ts     costs and tables; change these if your printed rules differ
  reference.ts  rules text, FAQ and sources shown on the Rules page
src/server/     Express API, SQLite, PIN auth
src/client/     React UI
test/           Vitest suites
```

The server always re-validates using the shared engine, so the client cannot submit an illegal roster or report.
