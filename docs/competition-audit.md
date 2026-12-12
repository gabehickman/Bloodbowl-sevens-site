# Competition and rules audit

What was checked: every way the site can organise games and every combination of rules it accepts. Each was compared with the Blood Bowl rulebooks (BB2025, BB2020, the 2009 Living Rulebook), the NAF tournament regulations, and the league tools in the Blood Bowl 2 and Blood Bowl 3 video games. The goal is two things:

- any real competition format can be built; and
- no ruleset or competition design that cannot actually be played can be saved.

## Summary

- **Formats.** Competitions are now built from up to six **stages**: round robin (with groups), Swiss, open play, challenge ladder, single elimination, double elimination, Page playoff and stepladder. They chain together, so these all fit in one competition:
  - a BB2025 season (regular season, then play-offs with a third-place game);
  - pods into a double-elimination bracket;
  - College World Series brackets into a best-of-three final.

  Nineteen ready-made formats fill in the stages, and every setting can then be changed.
- **Combination checks.**
  - Competition designs are checked against the number of teams before **Start**. The designer can also check them against any number of teams while you build.
  - Rulesets get a **Rules check**. It refuses rulesets under which no team can be built, and warns about settings that are legal but odd.
  - Changes to a ruleset that would corrupt teams already built under it are refused.
- **Bugs found and fixed:**
  1. A single-elimination bracket created the third-place game only after the final was decided. It is now drawn at the same time as the final.
  2. Ready-made formats seeded their play-offs at random instead of from the table.
  3. After a group stage with four groups, two teams from the same group could meet again in the semi-finals. The BB2020 rules and FIFA-style draws forbid this. Group-mates now go into opposite halves of the bracket, so they can only meet again in the final.
  4. Random redraws (Chaos Cup) ignored the "keep a coach's teams apart" setting. Only Swiss pairing used it.
  5. A ruleset could put up to 16 players on the pitch. The cap is now 11.
  6. A drawn knockout game could be entered with no winner, leaving the bracket stuck. It is now refused at report time with a request to name the team that won in extra time or the shoot-out.
- **Built since the first audit** (details in [Gaps](#gaps-built-since-the-first-audit)):
  - play-off stages, with winnings ×2 or ×3;
  - seeding set by hand;
  - next season, with promotion and relegation between divisions;
  - squads;
  - tournament series with cumulative standings;
  - picking allowed rosters by league;
  - open-play limits: the 2009 "not more than N games in a row" rule and a Team Value gap;
  - declining a challenge, as a loss or without penalty;
  - home-brew and mixed team types, approved by the commissioner.

**Settings shared by all formats:**

- Points: 3/1/0, 2/1/0, 5/3/1 or custom.
- Bonus points for touchdowns, casualties, a clean sheet or a narrow loss, with a penalty for conceding. Bonus points can count toward the total or only break ties.
- A tie-breaker order: head to head, touchdown or casualty difference, scored, conceded, wins, strength of schedule, bonus points.
- A walkover score, and a loss for both.
- Points adjustments per stage, for example the BB2020 3-point penalty for ducking.
- A teams-per-coach limit, late entry into open play, a team-value cap, allowed rosters, and play-by dates per round.

**What the video games could not do, and the site can:**

- Chain stages: a season into play-offs, or groups into brackets.
- Change settings until the competition starts.
- Give the commissioner tools: walkovers, loss for both, withdrawals, points adjustments, entering or reverting any result, and Adjust on any team.
- Let a team play ahead in open play and ladders.
- Allow several teams per coach.

## Combination audit

### Competition designs

Checked by `validateStages` (`src/shared/stages.ts`) in the designer, on save, and again with the real number of teams at **Start** and at **Start next stage**.

**Refused, with the reason:**

- More than 6 stages.
- A stage that would have fewer than 2 teams. Open play and ladders may start empty.
- A stage taking the top N of each group when a group of the previous stage has fewer than N teams.
- Extra qualifiers:
  - after a single-group stage;
  - as many as there are groups or more;
  - when no "next place" is left to take them from.
- Groups that cannot each have 2 teams.
- A best-of series with an even number of games.
- More Swiss rounds than the number of teams minus one, which would force rematches.
- A Page playoff without exactly 4 teams.
- A stepladder with fewer than 3 teams.
- Changing the stages once the competition has started.

**Prevented while it is played:**

- **Knockout results.**
  - A level knockout game must name the team that won in extra time or the shoot-out.
  - A two-legged tie that is level on aggregate after the last leg must name its winner.
  - A drawn game in a best-of series is replayed, with a cap on endless replays.
- **No loss for both in a knockout.** It would leave no one to go through, so it is refused and a walkover is required instead.
- **No deleting games that a draw depends on.** A knockout or Swiss game cannot be deleted.
- **Undoing results.** A result cannot be undone once a later game drawn from it has been played, or once a later stage has started from it.
- **Starting the next stage.** It is refused while results are waiting for confirmation, or while a knockout stage is undecided.
- **Withdrawals.** A team that withdraws forfeits its remaining games, or they are voided in open play. It is ranked last and left out of qualification. If too few teams remain for the next stage, the commissioner is told why it cannot start.

**Tested.** `test/progress.test.ts` plays every stage type with 2 to 20 teams, with random results, draws, withdrawals at every point, and every draw mode and series type. In every case it checks that the stage always finishes, crowns exactly one winner and ranks every team. `test/stages-api.test.ts` plays the formats end to end through the server.

### Rulesets

Checked by `checkRuleset` (`src/shared/rulesetCheck.ts`), live in the editor and again on save.

**Refused:**

- More players on the pitch than a roster may hold.
- Unknown team types.
- A ruleset under which **no allowed team can be built**.

  For each roster, the check finds the cheapest legal team. It respects:
  - position minimums and maximums;
  - the non-Lineman cap;
  - Big Guy limits;
  - the required Veteran;
  - the minimum roster size.

  It compares that cost with the budget. A team type that cannot even reach the minimum number of players under the limits is reported with the reason, for example "it can field at most 6 players under these limits, and 7 are needed".
- A competition whose allowed rosters, team-value cap and ruleset together leave no team able to enter.
- **Changes to a ruleset that teams already use**, where the change would rewrite those teams' history:
  - switching the progression system (Sevens, SPP or none);
  - switching the injury table.

  Teams built under the old rules would otherwise become invalid. Copy the ruleset instead.

**Warned, but allowed:**

- Fewer players required than go on the pitch. Legal: teams take Journeymen.
- Some allowed rosters cannot be built.
- Max advancements set to 0.
- SPP progression with no SPP awards.
- Pro-team offers without Sevens progression.
- Unknown banned skills.
- A re-draft cap below the starting budget.
- Free re-rolls.
- No budget left over for even one re-roll.
- A ruleset whose limits existing teams now break. The teams are listed.

All three preset rulesets pass with no errors and no warnings.

## Gaps built since the first audit

Each gap the first audit found is now on the site:

1. **Play-off stages** (LRB6 doubled prizes; the BB2020 sponsorship +2). Elimination stages after a table stage are marked "play-off games". Winnings in them can be ×1, ×2 or ×3, and the match page says so.
2. **Seeding set by hand.** BB2025 says the commissioner "sets the match-ups". A stage seeded "set by the commissioner" asks for the order of the teams going through before it starts.
3. **Next season, with promotion and relegation.** A finished competition offers **Next season**. It copies the format and the teams. If the first stage had divisions, the bottom N of each division go down and the top N come up.
4. **Tournament series** (the NZ Sevens series). A series adds up finishing points from several competitions, by coach or by team, counting the best N events if wanted.
5. **Squads** (NAF 5.9). Teams can be grouped into squads. The squad table adds up members' results, and pairings keep squad-mates apart.
6. **Entry by league.** The allowed-rosters picker has one-click buttons for each league (Spike! Journal 21 themed leagues).
7. **"Not the same opponent more than two games in a row"** (LRB6 open leagues). Open play and ladders take a limit on games in a row against the same opponent, and a largest Team Value gap (the BB2 ladder kept games within 500).
8. **League challenges.** The challenged coach can decline a free-play game. The competition says whether that counts as a walkover loss (LRB6) or simply cancels the game.
9. **Real-life concessions.** The concession checkbox now reads "Without penalty (could not field 3 players, or real-life commitments)".
10. **Home-brew and mixed team types.** A coach designs a team type from scratch, or by taking positions from several official teams. The commissioner approves it or sends it back with a note. Once approved, anyone can draft it where a ruleset allows it, and the usual Sevens limits still apply. A team type that teams use can no longer change or be deleted.

## Ideas for later

From the video games and tournament tools, not built:

- Buchholz and Sonneborn-Berger tie-breakers (FUMBBL, NAF).
- Holding a round until the commissioner advances it, so teams cannot play ahead (BB2, BB3).
- Concession tracking, with a suspension after too many (BB2 Champion Ladder).
- A team-value cap checked when a game starts, not only on entry (BB3 Season 4).
- Replacing a withdrawn team with a stand-in (BB3 AI replacements).

## How this was checked

- `npm run test:full`: type check, over 900 unit, API and acceptance tests with a coverage floor, a production build, then the browser click-through.
- The click-through builds a competition in the designer from a template, changes stages, checks a design that does not fit, gives a walkover and plays brackets on desktop and phone sizes. It also designs a mixed team type, has the commissioner send it back and then approve it, and drafts a team from it. It also checks that no text spills off the screen.
- `npm run demo -- --reset` builds a demo league whose Winter League is a BB2025 season with top-four play-offs to follow.
