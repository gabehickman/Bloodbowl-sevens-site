# Blood Bowl Sevens League

A small web app for running in-person Blood Bowl leagues with friends: Sevens, classic 11-a-side, or your own mix of the two.
Games are played on the table (or on the site's virtual pitch when you can't meet); everything else happens here:

- **Rulesets**: the commissioner builds rule combinations from presets: **Official Sevens**, **Sevens + BB2025 progression** (Sevens team building with core SPP level-ups and injuries), and **Classic BB2025 (11s)**. Every value is editable (a **Rules check** flags combinations that cannot work, and refuses to save the ones no team could be built under): budget, roster size, non-Lineman cap, Big Guy limits, Veteran, re-roll pricing, staff costs and caps, fans, re-draft budget, SPP awards, max advancements, banned skills, injury table, firing, Expensive Mistakes, winnings and allowed teams. Each team is built under one ruleset for life, and each competition accepts only teams of its ruleset, so one site can host several leagues with different formats.

- **Names and shirt numbers are yours to change**: every player has a fixed internal id that results, SPP, injuries, the pitch and history all link to, so a coach can rename or renumber a player at any time, even while a report is waiting (the player's *Edit* window). A shirt number is one or two digits (0 to 99, and 00 is a number of its own, different from 0); it can't be blank, and no two active players of a team wear the same one. Names can repeat. Pick the numbers at the draft, or leave the suggested ones.
- **Roster builder** in three steps (ruleset, team type, draft) with live validation against the chosen ruleset, random race-flavoured player and team names, and team colours for the crest.
- **Roster manager** in the style of the BB2 video game: team crest and colours, glowing **Level up** buttons, SPP progress bars, player cards with advancement history and career stats, a team Stats tab with leaders, hire players (with random names), buy re-rolls and staff, release players (if the ruleset allows it), re-draft between seasons and retire teams. **Print team sheet** prints a one-page landscape roster (stats, skills, injuries, SPP, value, blank boxes for touchdowns, casualties and notes, and the team's re-rolls, staff, fans and treasury) to take to the table.
- **Match reports**: either coach enters the result. The opponent confirms it, then the whole post-game sequence runs automatically: winnings, Dedicated Fans, SPP or Sevens advancement, injuries, missed games, Expensive Mistakes and records.
- **Level-ups**: the official Sevens rule (one skill per team per game, Primary D3 route or random Secondary route), the core BB2025 SPP rules (a random skill is rolled in the Primary category the coach picks, as the FAQ says), or none, set per ruleset.
- **Crest builder**: design your team's own crest. Pick a shield shape (6), a pattern (17, from plain halves to checks and a pinwheel), field, pattern and emblem colours, a race emblem or a heraldic one (star, crown, skull, crossed axes, lightning), its size and height, and a brass, iron, silver or copper rim. A live preview shows it at every size the site uses and warns you when the emblem would be hard to see. *Surprise me* rolls a random crest. Open it by clicking the crest on your team page, or from **Name & colours**. The commissioner can edit any team's crest.
- **Team images**: upload a picture or logo for each team (PNG, JPEG or WebP). It is cropped to a square and shows instead of the crest everywhere (remove it to go back to the crest).
- **Virtual pitch** for playing online: a checkerboard pitch where each team is a set of circles in its colours. See [Playing online](#playing-online).
- **Competitions** built from **stages**, so one competition can run a whole season: single or double round robin, divisions or pods, Swiss, open play, a challenge ladder, then single or double elimination, a Page playoff or a stepladder. Nineteen ready-made formats (BB2025 league + play-offs, Groups + knockout, Swiss + cut, Chaos Cup, College World Series and more) fill in the stages, which can then be changed freely. Ties can be one game, best of 3/5/7, or two or three legs on aggregate. Each competition has its own points (3/1/0, 2/1/0, 5/3/1 or custom), optional bonus points, a tie-breaker order, a walkover score, points adjustments, a limit on teams per coach, held rounds, a concession limit, standings, brackets, fixtures, leaderboards and an **Activity** log. See [Designing a competition](#designing-a-competition).
- **Activity log**: each competition's **Activity** tab lists every change to the rosters of its teams since they joined, newest first, with who made it: results, injuries, level-ups, hiring and releasing, re-rolls and staff, renames and commissioner adjustments. Every coach can read it, and filter it by team or kind of change. It stops when the competition finishes.
- **Viewing other teams**: any coach can open any team (from **Teams**, standings, fixtures or the activity log) and read its roster, player cards, matches, stats, history and notes. Only the team's coach and the commissioner can change it; everyone else sees a read-only page with no edit buttons, and the server refuses changes from them.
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

Other scripts: `npm test` (all Vitest suites), `npm run test:acceptance` (the season-long acceptance test only) and `npm run typecheck`.

### A demo league to try things in

```bash
npm run demo                          # on your machine
docker compose exec dev npm run demo  # inside the running Docker dev container
```

Builds a separate demo league and opens it on http://localhost:3001, next to your real one. It lives in `data/demo.db`; your league (`data/league.db`) is never touched. Eight coaches (Morgan, Alex, Jordan, Riley, Casey, Taylor, Sam, Jamie), all with PIN `1234`. Morgan is the commissioner. It contains:

- **Winter League**: six teams in round 4 of 5, with standings, leaderboards, injuries, skills already taken and level-ups still waiting. One result is waiting for Morgan to confirm, and one round-4 game is still to play.
- **Official Sevens Cup**: semi-finals played, final to play. Every team has a Sevens advancement to spend.
- **Classic Ladder** (11-a-side, open): two games played and one arranged.
- **Spring League**: sign-ups open with three teams, ready for the commissioner to start.
- **A friendly paused on the virtual pitch**: Morgan's lizardmen lead Alex's high elves 1–0, and it's Alex's turn.

Everything is created through the same rules as real play. Whatever you change stays until you run `npm run demo -- --reset`, which builds it again from scratch. Stop it with Ctrl+C.

### Testing everything

```bash
npm run test:full                   # on your machine
docker compose exec dev npm run test:full   # inside the running Docker dev container
```

This runs four steps and prints a summary:

1. **Type check** of the whole code base.
2. **Rules, API and acceptance tests.** The acceptance test (`test/acceptance.test.ts`) plays a full season through the real server and database: accounts and PIN lockout, commissioner powers, rulesets, team building, hiring and staff, team images, competitions with every setting, match reports with confirmation, rejection and revert, injuries and deaths, winnings and fans, SPP level-ups, the Sevens Primary and Secondary routes and pro-team offers, re-drafts, knockouts, open play, friendlies, the virtual pitch, and the history (including a server restart on the same database). At every step it also tries to break the rules (over budget, too many Big Guys, a fifth non-Lineman, levelling up without SPP, reporting someone else's game, moving the opponent's pieces, ending a turn that isn't yours, and so on) and checks that the site refuses with the right message.
   Alongside it: `test/engine-details.test.ts` (stat caps, every commissioner adjustment, injuries, re-draft edge cases, post-game maths), `test/edge-cases.test.ts` (commissioner tools, malformed or oversized requests, competition editing and voiding, simultaneous moves on the pitch, upgrading an old database) and `test/names.test.ts`.
   **Coverage floor:** this step also measures how much of the rules engine and server code the tests run, and fails if that drops below the floor in `vitest.config.ts` (about 98% of statements and 94% of branches are reached today). A new feature without tests makes the run fail. Run just this part with `npm run test:coverage`.
3. **Production build** of the site.
4. **Browser click-through**: opens every screen at desktop and phone sizes and presses every button: a whole league and two coaches playing on the virtual pitch, every pitch control (dugouts, ball, dice, re-rolls, undo, turn and half controls), the commissioner page (PIN resets, roles, team transfers, backup), the ruleset editor, editing, withdrawing from, finishing and deleting competitions, rejecting and reverting results, level-ups by choice and by characteristic roll, releasing and returning players, the Sevens Secondary route, re-drafting and retiring. It also checks that refusals (a wrong PIN, for example) appear on screen and that someone whose session ends is sent back to the login screen. It flags any text or panel that spills off the screen. Screenshots go to `e2e-shots/`. This step needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`); without it, it is skipped. Add `-- --no-browser` to skip it on purpose.
5. **Virtual pitch UI/UX** (`scripts/pitch-ux.cjs`): two coaches and a spectator use every feature of the pitch, with the mouse, the keyboard shortcuts and touch, on a laptop (1366×768), a big screen (1920×1080), a tablet, a phone (Pixel 7) and a small phone (360 px wide): line-up, hover cards, selecting and moving (clicks, arrow keys, numpad diagonals, two quick presses, a taken square), statuses, moved markers, the ball (give, drop, bounce, scatter, deviate, throw-in, off the pitch), touchdowns and SPP, every dice button and key, re-rolls, the right-click and long-press menus, dugout boxes, the range ruler, tackle zones, the turn clock, chat (typing never triggers a shortcut), end turn and undo seen by the other coach, pushing an opponent, weather, kick-off, tests with target numbers, armour rolls, the Apothecary and blocks, reserve circles, formation reset, turn and half controls, the practice pitch and the eleven-a-side pitch. On every screen it checks that nothing spills sideways, the pitch fits the window, buttons are big enough to hit (24 px with a mouse, 32 px by touch), text is big enough and has enough contrast against its background, and keyboard focus is visible. Screenshots go to `pitch-shots/`. Run it on its own against a running server with `BASE=http://localhost:3000 node scripts/pitch-ux.cjs` (use an empty database: it registers its own coaches).

**Whole-site UI/UX review** (`scripts/site-ux.cjs`, not part of `test:full`): logs in, follows every link from the home page and checks each kind of screen on a laptop, a big screen and a phone with the same checks as the pitch suite, plus line length and how much text is in capitals. Run it against a league with some data in it, such as the demo: `docker compose exec dev npm run demo -- --reset`, then `BASE=http://localhost:3001 COACH=Morgan PIN=1234 node scripts/site-ux.cjs`. Screenshots go to `site-shots/`.

The latest full review (code, test run and what is still missing) is in [docs/review-2026-12.md](docs/review-2026-12.md).

It never touches your league database: each browser step runs its own server on port 3999 (`TEST_PORT` to change) with a temporary database.

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `data/league.db` | SQLite file. Put it on a persistent volume. |
| `INVITE_CODE` | unset | If set, registering a new coach requires this code. Recommended for anything reachable from the internet. |
| `NODE_ENV` | | `production` makes the session cookie `Secure` (HTTPS only). |
| `INSECURE_COOKIES` | | Set to `1` to run in production mode over plain HTTP (e.g. on a LAN). |
| `BACKUP_DIR` | `backups/` next to the database | Where the daily automatic backups go (the last 14 are kept). |
| `SMTP_URL` | unset | Email server, e.g. `smtps://you%40gmail.com:APP-PASSWORD@smtp.gmail.com:465`. Without it the site sends no email. (Or use `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`.) |
| `MAIL_FROM` | the SMTP user | Sender shown on emails, e.g. `Sevens League <you@gmail.com>`. |
| `DISCORD_WEBHOOK_URL` | unset | Optional: fixes the league's Discord channel on the server. Normally the commissioner pastes the webhook on the Commissioner page instead. |
| `SITE_URL` | unset | The site's address, used for links in emails, e.g. `https://my-league.fly.dev`. Needed for "Forgot your PIN?" emails: the reset link is only ever built from this address. |
| `TRUST_PROXY` | unset | Set to `1` when the site runs behind a hosting proxy (Fly.io, Render), so wrong-PIN limits count each visitor's own address. `fly.toml` sets it. Leave it unset when visitors reach the server directly. |

**Discord (optional, instead of or as well as email):** in Discord, open the league channel's settings → **Integrations** → **Webhooks** → **New Webhook**, then **Copy Webhook URL**. Paste it under **Discord channel** on the Commissioner page and press **Send a test message**. Tick which events are posted: results (the opponent is pinged to confirm), fixtures (new rounds, friendlies, champions) and play-by reminders. Each coach can add their Discord user ID on their **Account** page to be @mentioned. The page explains how to find it (Developer Mode → right-click your name → Copy User ID). Nothing else is needed: no bot and no server settings. `SITE_URL` makes the posts link back to the site.

**Email with Gmail:** turn on 2-step verification for the Google account, create an *app password* (Google Account → Security → App passwords), and use it in `SMTP_URL` (write the `@` in the address as `%40`). On Fly.io: `fly secrets set SMTP_URL='smtps://…' MAIL_FROM='Sevens League <you@gmail.com>' SITE_URL='https://your-app.fly.dev'`. Each coach adds their own address and picks what to be emailed about on the **Account** page; the commissioner page has a "send a test email" button.

### Deploying

Any host that runs a Node container with a persistent disk will work (Fly.io, Railway, Render, a Raspberry Pi…).
A `Dockerfile` is included:

```bash
docker build -t bb7 .
docker run -p 3000:3000 -v bb7data:/app/data -e INVITE_CODE=letmein bb7
```

On Railway or Render, mount a volume at `/app/data` and set `INVITE_CODE`.
The site backs up the database every day by itself (keeping two weeks). The commissioner can also make a backup, download one, or restore one from the **Commissioner** page at any time; restoring first saves a copy of the current state.

### Deploying to Fly.io

`fly.toml` is ready: one small machine in Ashburn, Virginia (`iad`, closest to the US East Coast), the league database on a 1 GB volume, HTTPS, and a health check. Fly stops the machine when nobody is using the site and starts it again on the next visit, which takes a few seconds, so you only pay for the time it runs. Expect a few dollars a month at most.

**First time (about 30 minutes):**

1. Install the Fly command-line tool. On Windows, in PowerShell: `iwr https://fly.io/install.ps1 -useb | iex` (macOS/Linux: `curl -L https://fly.io/install.sh | sh`). Then open a new terminal.
2. `fly auth signup`, or `fly auth login` if you already have an account. Fly asks for a card.
3. Pick a name for the app. It becomes `https://<name>.fly.dev` and must be unique on Fly. Put it on the `app = "…"` line of `fly.toml`, then create it:
   ```bash
   fly apps create <name>
   ```
4. Create the disk for the database (Fly warns that a single volume has no copy on another machine; answer yes):
   ```bash
   fly volumes create league_data --region iad --size 1
   ```
5. Set an invite code, so only people you give it to can register:
   ```bash
   fly secrets set INVITE_CODE=pick-something
   ```
6. Deploy. Fly builds the Dockerfile on its own servers, so this works from Windows without anything else:
   ```bash
   fly deploy --ha=false
   ```
   `--ha=false` keeps it to **one machine**. That matters: the league is one database file, and a second machine would have its own separate copy.
7. Open `https://<name>.fly.dev` and **register yourself first**: the first coach to register becomes the commissioner.

**Your own domain (optional):** `fly certs add league.yourdomain.com`, then add the DNS record it prints at your domain registrar. HTTPS for it is set up automatically.

**Day to day:**

| Task | Command |
| --- | --- |
| Update after `git pull` | `fly deploy` |
| Is it running? | `fly status` |
| Server log | `fly logs` |
| Copy the database to your PC | `fly ssh sftp get /app/data/league.db league-copy.db` |
| List Fly's automatic daily snapshots of the volume | `fly volumes list`, then `fly volumes snapshots list <volume id>` |

Deploying restarts the machine, so the site is down for a few seconds: deploy when nobody is mid-game. Games on the virtual pitch are saved after every move, so nothing is lost if it happens anyway.

For a site that never pauses, set `auto_stop_machines = "off"` and `min_machines_running = 1` in `fly.toml` and deploy again; it then runs (and is billed) around the clock.

## How a league runs

1. The first person to register is the commissioner. The three preset rulesets exist from the start. On the **Rulesets** page the commissioner can edit them or create new ones, from a preset or as a copy of another ruleset. A ruleset in use can be archived but not deleted.
2. Everyone registers with a PIN and drafts a team with **Draft a team**, choosing the ruleset first.
3. The commissioner creates a **competition**, picks its ruleset and designs its format (see [Designing a competition](#designing-a-competition)). Coaches join with a team built under that ruleset (up to the competition's teams-per-coach limit), then the commissioner starts it, which generates fixtures. Friendlies are only possible between teams of the same ruleset.
4. Before kick-off, the **Game night** panel on the fixture rolls the fans and the weather, works out petty cash and inducements (including journeymen; the Sevens list from Spike! Journal 22, or the BB2025 rulebook's list for eleven-a-side, with Star Players and Mercenaries entered as a gold amount), and rolls Prayers to Nuffle (D8 for Sevens, D16 otherwise) and kick-off events; both coaches see the same dice on their phones. The commissioner can set a **play-by date** for each round.
5. After a tabletop game, either coach opens the fixture and enters the report (what game night and the virtual pitch recorded is filled in already). The report covers fan rolls, TDs, casualties, completions, interceptions, throw team-mate awards, the MVP (pick at random, or nominate six and roll a D6 as BB2025 does), injuries, stalling, concessions, Journeymen to hire permanently (they keep the SPP they earned) and Expensive Mistakes rolls. Dice can be rolled in-app or typed in from the table.
   - On the core injury table, a Seriously Hurt, Serious Injury or Lasting Injury rolls **Getting Even**: on a 4+ the coach names a Hatred keyword on the team page (*Choose Hatred*).
   - A player with a Lasting Injury can be **Temporarily Retired** from the player's *Edit* window: out for the rest of the season and out of CTV, healing in the off-season rolls on a 4+ (+1 with an Apothecary). Gained Hatred can fade in the off-season too.
   - Friendlies run the full post-game sequence unless the ruleset turns off *Friendlies count*, in which case they follow BB2025 and leave both teams unchanged. The *Classic BB2025* ruleset starts with it off. Friendly results never count towards the re-draft bonus.
6. The **opponent confirms** the report, which applies it to both teams. If a coach owns both teams, the report applies at once. The commissioner can revert a confirmed report as long as neither team has changed since.
   - **Lending a team.** Before the result is entered, a coach can lend one of their teams to another coach for that one match: open the fixture, pick the coach under **Who plays which team** and press **Lend**. It is meant for when one coach's two teams meet, but works for any fixture or friendly. The borrower plays that side on the virtual pitch, fills in its game-night rolls, enters or confirms the report and sees the game on their dashboard; the team, its players and everything it earns stay with the owner. The owner (or the commissioner) can take the team back or lend it to someone else, and the borrower can hand it back. A team can't be lent to the coach playing the other side. With one side lent, the owner's report waits for the borrower to confirm it, like any other game. Both teams' histories record each loan.
7. Coaches spend their advancements on the team page with **Level up**. The skill lists are grouped by category. Hover over a skill, or move to it with the arrow keys, and its rule text appears beside the list, so you can read what it does before taking it. Type to filter the list, and press Enter to take the highlighted skill. The chosen skill's text stays under the list. Rolled skills (random Primary skills, the Sevens Secondary route) show the text of both options.
8. The **History** page keeps the champions, all-time team and coach records, career leaders, record games and the fallen.

The commissioner can also reset PINs, promote other commissioners, transfer teams and use **Adjust** on any team. Adjust fixes treasury, fans, re-rolls, SPP and injuries, and grants Sevens advancements; every change is logged in the team's history and the competition's activity log, under the commissioner's name.

## Designing a competition

On **Competitions**, **New competition** opens the designer. Pick a ready-made format, then change any stage:

| Stage | How it plays |
| --- | --- |
| Round robin | Everyone in a group plays everyone, once or more (legs). Several groups make divisions or pods, filled in snake order (balanced) or in blocks. |
| Swiss | A set number of rounds. Each round pairs teams on equal points that have not met, keeping a coach's teams apart where possible. A bye is worth a win, a draw or nothing. |
| Open play | No fixtures: coaches arrange games with anyone in the stage, with optional caps on games per pair and per team, and a minimum number of games to be ranked. |
| Challenge ladder | Teams challenge up to N places above themselves. A winning challenger leapfrogs (takes the place, everyone in between drops one) or swaps places. |
| Single elimination | A seeded bracket (byes to the top seeds), re-seeded every round, a random draw every round (Chaos Cup), or in order. Optional third-place game. |
| Double elimination | Out after two lost ties, with an optional grand-final reset. |
| Page playoff | Four teams; the top two get a second chance. |
| Stepladder | The lowest qualifiers play first; the top seed waits in the final. |

- **Moving between stages.** Each stage after the first takes the top N of every group of the stage before, plus the best teams in the next place if you want ("best third-placed teams"). Seeding comes from the table, at random, in sign-up order or by Team Value. After groups, group winners meet runners-up from another group, and teams from one group can only meet again in the final.
- **Who moves it on.**
  - Knockout stages draw their next round, start the next stage and crown the champion by themselves.
  - Stages played to a table (round robin, Swiss, open play, ladder) wait for the commissioner to press **Start {next stage}** or **Finish**, so points can be adjusted first.
- **Checks.** "Check it with N teams" shows straight away whether the design fits a number of teams (enough teams per group, odd best-of series, Swiss rounds without rematches, a Page playoff of exactly four…). **Start** is refused, with the reason, if the teams entered do not fit.
- **Knockout games cannot end level.** The report asks which team won in extra time or the shoot-out. In a two-legged tie, the same applies when the aggregate is level after the last leg. In a best-of series, a drawn game is replayed.
- **Unplayed games.** The commissioner can give a **walkover** (scored by the competition's walkover score) or, in a table stage, record a **loss for both**, as the BB2025 league rules do for fixtures not played in time.
- **Withdrawing a team.** It forfeits its remaining games (or they are voided in open play), drops to the bottom of the table and is left out of later stages.
- **Undoing results.** The commissioner can revert a result as long as no later game drawn from it has been played.
- **Seeding by hand.** A stage seeded "set by the commissioner" shows the teams going through with up and down buttons; the order chosen is used when the stage starts.
- **Play-off games.** Elimination stages after a table stage are marked as play-offs. The competition can make winnings in them double or triple.
- **Open play and ladder limits.** Besides caps per pair and per team: a limit on games in a row against the same opponent (the 2009 open-league rule), and a largest Team Value gap. The challenged coach can **decline** a game, which the competition counts as a walkover loss or simply cancels.
- **Squads.** Group teams into squads in the competition's settings. The squad table adds up their results, and Swiss pairing and knockout draws keep squad-mates apart.
- **Next season.** A finished competition offers **Next season**: the same format with the same teams. If the first stage had divisions, choose how many teams go up and down; the new season starts with the divisions already set.
- **Tie-breakers.** Besides head-to-head, touchdown and casualty difference and the rest, the tie-breaker order can use **Buchholz** (the opponents' points added up), **Buchholz cut 1** (the same without the weakest opponent) and **Sonneborn-Berger** (the points of the teams you beat, plus half of those you drew with), as Swiss tournaments do.
- **Holding rounds.** Tick *Hold each round until the commissioner opens it* and coaches can only play, use game night, or enter results for rounds already opened. Each round in the fixture list shows *Held* and an **Open this round** button for the commissioner. Starting the competition opens round 1; turning it on part-way opens the first round not yet played. The commissioner can still enter any result.
- **Concessions.** The standings show how often each team has conceded (a concession marked as without penalty in the report does not count). Set *Suspend a team after this many concessions* and a team that reaches it can't play its next games until the commissioner presses **Lift suspension** on the competition page; that is logged in the activity log.
- **Team Value before every game.** Team Value caps are checked when a team joins. Tick *Check the Team Value cap before every game* and a team that has grown past its cap since can't start a game (game night, the virtual pitch or the report) until it is back under; the fixture says why.
- **Tournament series.** Under **Competitions**, a series adds up finishing points (10, 8, 6… by default) from several competitions, by coach or by team, optionally counting only the best N events.

## Home-brew and mixed team types

On **Teams**, **Design a team type** opens the designer. Start from scratch, from a whole official team, or take positions one at a time from several official teams to make a mixed team (names for players come from each position's own team). Set the re-roll cost, apothecary, special rules, and for each position its limit, cost, characteristics, skills, skill categories and whether it is a Lineman or a Big Guy. Problems are listed as you go.

The design goes to the commissioner, who approves it or sends it back with a note; the coach can then change it and send it again. The commissioner's own designs are approved at once. Once approved, any coach can draft a team from it wherever a ruleset allows it, and the ruleset's limits (non-Lineman cap, Big Guys, budget) still apply. A team type that teams use can no longer be changed or deleted.

The full audit, with what the BB2025 rulebook, the NAF and the Blood Bowl video games do and what is still missing, is in [docs/competition-audit.md](docs/competition-audit.md).

A database from an earlier version is migrated automatically: the three presets are created, and existing teams and competitions are given the preset that matches the old league settings.

## Tier lists and entry limits

**Rulesets → Tier lists** shows the league's two tier lists: Sevens (used by rulesets with 7 players on the pitch) and Elevens (everything else). They start as the official GW lists. The commissioner can move any team type, home-brew ones included, to another tier, rename tiers ("Elite"), add up to 8 tiers or remove the last one, and go back to the official list. Saving warns about any unfinished competition that no team could enter any more.

In the competition designer, **Tiers and Team Value by tier** sets which tiers may enter (including team types with no tier) and an optional Team Value cap per tier, so weaker tiers can be allowed a bigger team. With the overall Max and Min TV, a team is checked when it joins, and the join panel tells a coach why a team of theirs cannot enter.

## Playing online

When you can't meet, open any fixture or friendly and press **Play online**. Both coaches open the same page; each sees the other's changes within a couple of seconds.

**Both coaches start the match.** When two different coaches play the sides, the pitch opens with a *Waiting for both coaches* panel. Each coach presses **Start the match** (and can take it back with *Not ready yet*); the match starts when both have. Until then only the set-up works: lining up, moving and swapping players, adding or removing circles, and the chat. The dice, weather, kick-off, turns and everything else unlock once it starts, so nobody can play a game the other coach has not joined. Testing doesn't wait: a **practice pitch**, and a match where one coach plays both teams (their own two teams, or with a lent team), start at the first action as before. The commissioner also gets **Start without waiting** for a match between two other coaches. A pitch saved before this check counts as started if anything had happened on it.

**Seeing what is going on.** A game being played on the pitch shows a red **Live online** badge on its fixture everywhere (dashboard, team pages, competition pages), and *Waiting to kick off* while only one coach has pressed Start. The dashboard lists every live game under *On the virtual pitch now*, so anyone can watch, and the welcome banner links to your own game. While any match is open on the pitch (live, or with a coach waiting at *Start the match*), a red bar under the site's menu shows it on every page but the pitch itself: your own game first (*Your match is live*, *Your opponent is waiting for you to start*), with a link straight to the pitch, or the others to watch. A result waiting for confirmation says by whom on its fixture (*awaiting confirmation by Morgan*). The dashboard banner also lists results you entered that are waiting for your opponent. Both teams' pages show a *Roster locked* notice with a link to the match: until the report is confirmed or rejected, level-ups, hiring and buying wait. The same notice appears in the *Level up* window. If you try anyway, the message names the game and the coach who has to confirm it.

**The pitch follows the match's ruleset**: a competition match uses the competition's ruleset, a friendly the home team's, and a practice pitch the ruleset you pick. The header names it, and *What the pitch counts* says which rules that means. A Sevens ruleset (7 players a side) gives the 20 x 11 pitch (End Zone, three 6-square zones, End Zone: the Lines of Scrimmage are 6 squares in from each End Zone, with the 6 squares of No Man's Land between them, shaded on the pitch, where nobody may set up), 6 turns a half, the Sevens kick-off table and set-up check, kick-offs that deviate the lower of 2D6 squares, throw-ins of D6+2 squares and the Sevens *Argue the Call* table (Spike! Journal 22); an 11-a-side ruleset gives the 26 x 15 pitch, 8 turns, and the core tables. The injury tables follow the ruleset's injury setting. If the ruleset changes after the pitch was made (say the match joins a competition), an untouched pitch starts again at the right size; one already in use shows a warning with a *Switch the pitch* button, and the rolls follow the ruleset meanwhile. The site does not stop you breaking the rules of play: it is a shared table with the tools you would have on one. But it knows the numbers: it works out target numbers, block dice, fouls and the injury tables for you, counting the skills it can, so neither coach has to look them up.

- **Set-up**: both teams arrive lined up, so you can kick off straight away. Every player who can play gets a circle: the most valuable ones (the same number as play on the pitch: 7 for Sevens, 11 for classic) start in a legal kick-off formation, with three on the Line of Scrimmage, the strongest at the front and the fastest out wide; everyone else waits in Reserves. Players due to miss the game are left out (a practice pitch includes them). Move them around as usual before kick-off, or open **Swap players** under **Your team** to change who is in which circle. Both coaches can hover a circle to see the player's name, position, skills and injuries, with the stats in a small MA / ST / AG / PA / AV table (improved stats in green, injured ones in red).
- **After a touchdown**: once confirmed, the score goes up, the scoring team's turn ends and the board resets for a new drive: the ball comes off, everyone on the pitch goes back to the kick-off formation standing (anyone beyond the players allowed on the pitch goes to Reserves; KO'd and Casualties stay where they are), and a *New drive: set up* banner names the kicking team. Adjust the set-up as usual (each move asks to confirm), roll **KO recovery** for the KO box, then **Roll the kick-off**, which ends the set-up.
- **Level-ups on the circles**: a player who has levelled up shows the number of level-ups in a small badge under their circle, and wears a grander ring the more they have: bronze for one, a double silver ring for two, gold for three, gold with a beaded band for four, and a spiked gold crown for five or more. The dugout circles get the same colours.
- **Moving**: click one of your circles, then an empty square. The move waits for you: a dashed circle shows where the player would go, and a bar at the bottom says *Move #7 Griselda to square 9-6?* Press **Confirm move** (or Enter, or click the same square again; clicking another square picks that one instead), or **Cancel** (Esc). With the arrow keys, each press moves the dashed circle one square and Enter confirms. Once a move is made the bar offers **Undo** for a few seconds (Ctrl+Z works too), as long as nothing else has happened on the board since. On your own turn you can also push, knock down and injure your opponent's players. Click the ball, then a square or a player, to place or hand it off. Selected circles can be set Standing, Prone or Stunned, moved to the Reserves, KO'd or Casualties box, or removed.
- **Right-click a player** (or hold your finger on them, on a phone) for a menu: Star Player Points, *Mark as moved*, status, dugout boxes, the ball, and *Measure a pass from here*.
- **Star Player Points**: credit a touchdown, casualty, kill, completion, interception or landed team-mate throw to the player who earned it. A touchdown asks first (*Touchdown for #5 Gutrot?*), since it ends the drive. **The other coach confirms every entry**: it shows above the pitch with **Confirm** and **Didn't happen** for them, and as *awaiting confirmation* for you (with **Withdraw**). Until it is confirmed it counts for nothing, not even the score, and a waiting touchdown stops play: only confirming, turning it down, withdrawing, chat and undo work until it is settled. Whoever entered an entry can never confirm it, so the commissioner, who can act for either team, still needs someone else. A practice pitch, or a match where one coach plays both teams, counts entries at once. Entries are listed beside the pitch, can be removed again, and **fill in the match report**: score and SPP are already entered when you open the fixture. The other coach still confirms the report, and the confirm screen lists anything in the report that differs from the pitch.
- **Moved this turn**: a moved player is drawn in a lighter shade and locked in place until the turn changes (unlock it by hand for a chain push).
- **Turn clock**: shown under the score, it restarts whenever the turn changes. Choose the time per turn (default 4 minutes, or no limit to just count up). It is a reminder only unless you tick *Running out ends the turn*.
- **Tackle zones**: a toggle shades every square in a standing player's tackle zone in its team's colour, with a count where zones overlap.
- **Range ruler**: press *Range ruler* (or *Measure a pass from here*), click the thrower, then the target. Both coaches see the line, its band (Quick, Short, Long, Long Bomb, with the modifier), the squares it crosses and the opposing players who could interfere. It is cleared when the turn changes.
- **Scatter and throw-in templates**: with the ball loose on the pitch, *Bounce* (D8, one square), *Scatter ×3* (an inaccurate pass) and *Deviate* (D8 direction and D6 squares, for kick-offs) roll and move the ball for you. If it leaves the pitch it stops on the last square and *Throw-in* appears: D6 direction (1–2 and 5–6 diagonal, 3–4 straight in) and 2D6 squares.
- **Turns**: the header shows the half, turn and active team. Only the active coach can press **End turn**; stunned players of that team then turn prone. Turn and half controls let you correct the counter. The score and re-rolls have their own +/− buttons.
- **Dice**: D6, 2 × D6, 2D6, D3, D8, D16, scatter and 1–3 block dice, rolled on the server and shown to both coaches with the roller's name.
- **Rolls that know the rules** (the *Rolls* part of the player panel, the player menu, or *Rolls & more* on a phone). Each button shows its target number before you roll, and the log says how it was worked out. **What the pitch counts** (under the log) lists every skill it applies; anything else is left to you.
  - *Dodge*: move the player one square first, then roll. It counts the opponents marking the square moved into (Stunty ignores them, Titchy opponents don't count), Prehensile Tail on the square left (only one counts), Two Heads, Titchy and *Use Break Tackle*. Tackle on the square left takes away the Dodge re-roll, and a pass that a Diving Tackle would turn into a fail is pointed out, as are Shadowing and Arm Bar.
  - *Jump* (or *Leap* for players with Leap): move the player two squares and the button appears. It uses the more heavily marked of the two squares, with Prehensile Tail; Very Long Legs is +1 and Leap takes one off the negatives (to −1 at best). A natural 1 means the player falls over in the square they started in.
  - *Rush, Pick up, Catch, Secure the ball*, and *Stand up* for players with MA below 3: Rush 2+ (Blizzard −1), marking and Pouring Rain on pick-ups and catches, Big Hand (no negative modifiers on a pick-up), Extra Arms, Nerves of Steel and Disturbing Presence. *Catching* says where the ball came from: a bounce or throw-in is −1, and Diving Catch is +1 in a pass's target square. A Prone, Stunned or Distracted player fails a catch without rolling. *Secure the ball* appears when the ball is loose in the player's square with no opponent within two squares. *Other modifiers* adds −3 to +3 for anything the pitch does not know.
  - *Interception*: while a pass is measured, the other team's players get an *Interception* button: −3 against an Accurate pass or −2 against an Inaccurate one (choose which), −1 per marker, Pouring Rain, Disturbing Presence, Extra Arms, Very Long Legs (+2) and Stunty (−1).
  - *Pass*: measure the pass with the range ruler from the thrower, then the button appears. Quick, Short, Long and Long Bomb modifiers, markers, Very Sunny, Disturbing Presence, Accurate and Cannoneer are counted, and the result is named as in BB2025: Accurate, Inaccurate (scatters three times), or Fumbled on a natural 1 or a result below 1 (Safe Pass keeps the ball). Long passes are refused in a Blizzard.
  - *Re-rolls*: after a failed test, or any block, a box in the dice tray offers the re-rolls that player can use: a *Team re-roll* (on your own turn; Loner is rolled first and a fail loses it), the player's skill (Dodge and Sure Feet once per turn, Sure Hands, Catch, Pass), *Pro* (3+, once per activation; no other re-roll after it), the Sevens *Veteran* (once a game, on a failed pick-up, catch, pass or block) and *Brawler* (one Both Down on a block, not a Blitz). A roll is only ever re-rolled once.
  - *Activation rolls*: players with Bone Head, Really Stupid, Unchannelled Fury, Animal Savagery or Take Root get a button with the target. Tick *Block or Blitz declared* for the +2 of Unchannelled Fury and Animal Savagery; Really Stupid gets +2 by itself when a clear-headed team-mate is next to them. A fail makes the player Distracted, Rooted, ends the activation, or (Animal Savagery) knocks down the team-mate you chose, with the player's own Mighty Blow and Claws.
  - *Distracted and Rooted*: Distracted players (failed Bone Head or Really Stupid, Hypnotic Gaze) have no tackle zone: they don't mark, assist or show in the tackle-zone shading, and a *D* badge shows on the circle. It ends when the player is next activated (moved, marked as moved, or rolled for) or at the next kick-off; a tick box in the player panel sets or clears it by hand. Rooted players (*R*) can't be moved until they go down, the drive ends or the tick is cleared.
  - *Special actions*: next to a Standing opponent on your turn, players with Stab, Chainsaw, Projectile Vomit, Breathe Fire or Hypnotic Gaze get a button that rolls the whole thing: Stab and Projectile Vomit make unmodified Armour rolls; Chainsaw kicks back on a 1 and adds +3 otherwise (and +3 against the chainsaw player whenever they go down, and +3 on a foul with *Use the chainsaw*); Breathe Fire knocks its player down on a 1, places the target Prone on 4+ and knocks them down on a natural 6 (−1 against ST 5+); Hypnotic Gaze makes the target Distracted on 3+.
  - *Block* (or *Blitz*, with the tick box): with two players next to each other it counts Strength and assists (team-mates marking the other player who are free of other markers, or have Guard, which Defensive opponents switch off), Horns on a Blitz, and *Blocker ST* / *Target ST* for anything else (e.g. −2 for Multiple Block). Dauntless and Foul Appearance are rolled with the block, and Juggernaut (on a Blitz) and Brawler are pointed out. It rolls 1, 2 or 3 dice and says which coach chooses.
  - *Pushes*: after a block is rolled, the result buttons (*Player Down*, *Both Down*, *Push*, *Stumble*, *POW*) appear in the dice tray for the coach who chooses. A push marks the squares the target may be pushed into; click one. The pitch follows the BB2025 push rules: an empty square must be used if there is one, otherwise the crowd if a square is off the pitch, otherwise a chain push (the blocker's coach picks every push). A player pushed into the crowd is injured as BB2025 says (Stunned goes to Reserves), a ball carrier's ball is thrown in, and pushing one of your own players into the crowd is a turnover. Then *Follow up* or *Stay*; a player who lands on the ball makes it bounce. Stand Firm, Sidestep, Grab, Fend, Frenzy, Juggernaut, Wrestle, Block and Dodge are applied, and a POW knocks the player down after the follow-up. Moving a piece by hand ends the push.
  - *Foul*: next to a Prone or Stunned opponent, the button shows the armour modifier from assists. Dirty Player adds +1 to armour or injury, a double on either roll gets the fouler sent off (Sneaky Git escapes an armour double that holds), and the log says so. The sent-off player then gets an *Argue the Call* button, rolled on the ruleset's table.
  - *Armour roll*: 2D6 against the player's AV, then the injury roll and, for a casualty, the D16 casualty roll and lasting injury D6 (BB2025 tables; the Sevens table on Sevens rulesets). After a block, the blocker's Mighty Blow (the +1 goes on whichever roll it helps) and Claws are ticked for the player they blocked; change the ticks or add an *Armour modifier* if needed. Stunty, Thick Skull and Iron Hard Skin (no armour modifiers, Mighty Blow can still go on injury) are counted, Niggling Injuries and Decay add to the casualty roll, and Regeneration is rolled before the casualty roll (4+: no casualty roll, back to Reserves). The player goes Stunned, to the KO'd box or to the Casualties box by themselves.
- **Report a rules problem**: if the pitch gets a rule wrong, press *Report a rules problem* under the log, pick the roll and say what should have happened. A copy of the pitch is saved with it, and the commissioner sees the reports on the Commissioner page, ready to copy and pass on so the rule gets fixed. Meanwhile nothing is blocked: add a modifier, roll the plain dice, move the pieces by hand, and correct the match report.
- **Apothecary**: the header shows each team's Apothecaries (+/− for a Wandering Apothecary). Select a player in the KO'd or Casualties box and press *Use the Apothecary*: a Knocked-out player comes back Stunned where they fell; for a casualty a second result is rolled and you choose which one to keep (Badly Hurt goes back to Reserves).
- **Weather, kick-off and KO recovery** buttons sit under the dice. *Kick-off* first checks both set-ups (players in their own half, at least 3 on the Line of Scrimmage, wide-zone limits) and warns in the log, then rolls the event on the Sevens or eleven-a-side table, and rolls new weather on *Changing Weather*. *KO recovery* rolls for everyone in a KO'd box (4+, with up to +3 for your team's Blitzer's Best Kegs and Josef Bugman).
- **Half-time**: starting the second half gives both teams their re-rolls back. The header shows *Turn X of 6* (8 with an eleven-a-side ruleset), and the log says when the last turn of a half has been played.
- **The match report**: casualties rolled on the pitch (after any Apothecary) are filled in with the score and SPP, and the confirm screen lists any injury in the report that differs from the pitch.
- **Log and chat**: every move, roll and change is logged, and there is a message box to talk to your opponent. **Undo** reverses your own last change.
- If you coach both teams (or are the commissioner), chips let you choose which side you act as, or follow the active turn.
- **Practice pitch** (button on the home page): pick any two teams and any ruleset (or the home team's), and play both sides yourself, to learn the tools or try a play. Nothing on a practice pitch reaches a report or a team.
- The pitch is read-only once the match result is confirmed. Enter the result as usual from the match page.

### Keyboard shortcuts

Press **?** on the pitch to see them. They work whenever you are not typing in a box; player keys act on the selected player.

| Keys | What they do |
|---|---|
| N / Shift+N | Select your next / previous player on the pitch |
| Arrow keys, Numpad 1–9 | Move the selected player one square (the numpad does diagonals). A taken square or the edge of the pitch gets a message saying what to do instead |
| U / P / S | Stand up / knock down (Prone) / Stunned |
| K / C | Send to the KO'd box / the Casualties box |
| M | Mark as moved this turn (again to unlock) |
| G | Give the ball to the selected player |
| T | Touchdown for the selected player (SPP and the score) |
| 1 / 2 / 3 | Roll 1, 2 or 3 block dice |
| D / Shift+D | Roll a D6 / 2D6 |
| B | Bounce the loose ball |
| A | Armour roll against the selected player (then injury and casualty) |
| O | Dodge roll for the selected player |
| R | Use one of your team re-rolls |
| E | End your turn |
| Ctrl+Z (Cmd+Z) | Undo your last change |
| Enter / Esc | Confirm / cancel the move or touchdown waiting in the bar |
| Z | Show or hide tackle zones |
| L | Range ruler, from the selected player |
| Esc | Deselect, cancel the ruler, close menus |

The keys are also shown on the buttons they stand for. On a big screen the dice and side panels stay in view while you scroll.

### On a phone

The pitch turns on its side to use the full width. Tap a player to select them: a bar at the bottom shows their stats and buttons for Stand up, Prone, Stunned, KO'd, Casualty and the ball, and *Rolls & more* opens the rolls with their target numbers. Tap an empty square to move them (the confirm bar appears at the top of the screen; tap the square again or *Confirm move*), and hold a player for the full menu. A dock along the bottom opens the dice (the last roll is shown on the dock), your team or the selected player, Star Player Points and the log, and has **End turn** when it is your turn.

Colours: each team plays in its primary colour. If the two primaries are too close, the away team switches to its secondary colour.

## Project layout

```
src/shared/     rules engine shared by server and client
  data/         rosters.json, skills.json (rules data)
  engine.ts     team building, validation, TV, all roster actions and level-ups
  postgame.ts   match report validation and the post-game sequence
  competition.ts competition settings, schedules and standings
  stages.ts     stage types, ready-made formats and the checks on a stage list
  progress.ts   plays a stage: pairings, brackets, series, ladders, qualifiers
  rulesetCheck.ts the rules check: ruleset combinations that cannot work
  board.ts      the virtual pitch: state, actions, dice and colours
  ruleset.ts    ruleset model, the three presets and validation
  names.ts      random player and team names per race
  config.ts     shared tables (advancement costs, characteristic table, Expensive Mistakes)
  reference.ts  rules text, FAQ and sources shown on the Rules page
src/server/     Express API, SQLite, PIN auth
src/client/     React UI
  art/          original SVG art: team crests, icons, stadium hero, textures (open /art for the gallery)
test/           Vitest suites (engine, virtual pitch, API, season-long acceptance test, edge cases; helpers.ts runs a throwaway server)
scripts/        test-all.mjs (npm run test:full), e2e.cjs (browser click-through), pitch-ux.cjs (virtual pitch UI/UX), site-ux.cjs (whole-site UI/UX review), ux-review.cjs (their shared checks), demo.ts (npm run demo)
```

The server always re-validates using the shared engine, so the client cannot submit an illegal roster or report.
