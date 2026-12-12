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
- **Still missing** (details in [Gaps](#gaps-not-built-yet)):
  - a play-off flag that doubles winnings;
  - a manual bracket or seed order;
  - promotion and relegation between seasons;
  - squad events;
  - a tournament series with cumulative standings;
  - entry by a roster's league keyword;
  - the 2009 rule "not the same opponent more than two games in a row" in open play.

## What the sources say

Marked **[verified]** where the source was read in full, **[snippet]** where only a search summary was available. The video-game pages and FUMBBL could not be fetched from this environment, so treat that part as weaker evidence.

### BB2025 league play [verified]

Source: bloodbowlbase.ru, core rules, league play.

- **Season.** A season is a regular season plus play-offs.
- **Divisions.** Drawn "from a helmet", as equal as possible, at least 4 teams each.
- **Fixtures.** Each team plays every other team in its division **once**. BB2020 had each pair play twice.
- **Unplayed fixtures.** A fixture not played by the deadline counts as a **loss for both coaches**, with no MVP and no winnings.
- **Points.** **3 / 1 / 0.**
  - Optional +1 bonuses: 3+ touchdowns, a clean sheet, 3+ SPP-earning casualties.
  - Bonuses can be added to the total or used **only as tie-breakers**.
- **Tie-breakers.** Announced before the season. The traditional order is touchdown difference, touchdowns scored, casualties caused.
- **Play-offs.**
  - The number of qualifiers is divisible by 4, taken equally from each division.
  - Teams from the same division should not be drawn together.
  - Single elimination. A draw goes to extra time and then a shoot-out.
  - The losing semi-finalists play for third place.
  - Prizes are 100k, 60k and 30k.
- **Conceding.** The opponent wins 2–0 (or X–0), plus the usual penalties. "Conceding without penalty" applies when a team cannot field three players on the line.

### BB2020 differences [verified]

- **Fixtures.** Each pair plays twice.
- **Ducking.** A coach who avoids games is docked 3 points.
- **Ranking.** Fixed: points, then touchdowns, then casualties.
- **Play-off bracket by number of divisions:**
  - 2 divisions: the top 2 of each.
  - 3 divisions: the winners plus the best runner-up.
  - 4 divisions: the winners, or the top 2 of each into quarter-finals.
  - Division-mates do not meet in the quarter-finals or semi-finals.
- **Sponsorship.** Its roll gets +2 "in the play-off season", so a match needs to know whether it is a play-off.

### Living Rulebook 6 / CRP (2009) [verified]

- **Open league.** Teams play whenever they like. The only restriction is "not against the same opponent more than **two matches in a row**".
- **Choosing semi-finalists.** By team value, win ratio, an open-entry play-off period, or a scheduled league scored 3/1/0 or **5/3/1**.
- **Semi-final draw.** Random.
- **Play-off prizes.** Fans and winnings are **doubled** for semi-finals and finals.
- **League challenges.** Accept, refuse (a 2–0 loss) or substitute.
- **The Majors.** Chaos Cup, Blood Bowl, Spike! Trophy and Dungeonbowl. The Majors are open to all teams: a loose qualifying period, then random-draw semi-finals and a final. Nothing in the rules gives the Chaos Cup a special bracket. The site's "Chaos Cup" template (a random draw every round) is a reasonable reading of the lore, not a rule.

### BB2025 Sevens (Spike! Journal 22) [verified]

- **Leagues.** Run "in mostly the same way as a standard Blood Bowl league".
- **Re-draft.** +10k per fixture won, capped at 750k.
- **Real events.** One day, 4 Swiss rounds, resurrection, rounds of about 70–75 minutes.
- **Tournament series.** A series of events with cumulative standings, as run in New Zealand.

### NAF tournament regulations 2026 [verified]

- **Points.** 2 / 1 / 0 by default.
- **Pairing.** Swiss by default:
  - no rematches;
  - an odd field gives a bye worth a win;
  - no team gets more than one bye.
- **Tie-breakers.** Announced in advance, e.g. opponents' score (strength of schedule), touchdown or casualty difference.
- **Unplayed games.** An unplayed game without good reason is a concession by both players. A withdrawn player is not paired again.
- **Squad events.** Individual results add up to a squad total.

### Blood Bowl 2 (2015) [snippet]

- **Structure.** A league holds competitions.
- **Formats.** Knockout, round robin and ladder, with Swiss reportedly added in the Legendary Edition.
- **Ties.** Every round except in a round robin can be a single game, two legs, best of 3 or best of 5.
- **Ladder.** Matchmaking stays within 500 TV.
- **Admin.** Some settings are locked once created, and petty cash cannot be switched off.
- **Common complaints:**
  - a round robin cannot be played ahead;
  - a season cannot chain into play-offs.

### Blood Bowl 3 (2023) [snippet]

- **Formats.** Round robin, Swiss, ladder and knockout. A round robin has no play-offs; leagues worked around this with a separate knockout competition.
- **Launch complaints.** The administrators of 39 leagues wrote that the tools were not adequate for private leagues.
- **Admin tools that came later:** SPP and gold awards, AI replacements, resurrection mode, and a match-validation toggle.
- **Promised but late:** manual seeding, and validating or cancelling matches by hand.

## Format coverage

How to build each format on the site. "Template" means a ready-made format in the designer.

| Format | Where it comes from | How to build it |
| --- | --- | --- |
| Single round robin | BB2025 | Template **League** |
| Double round robin (home and away) | BB2020, BB2 | Template **Double round robin**, or round robin with 2 legs |
| Divisions / pods | BB2025, BB2020 | Round robin with 2+ groups (snake or block fill) |
| League + play-offs, third place | BB2025 | Template **League + play-offs** |
| Divisions + play-offs, no division-mates early | BB2025, BB2020 | Template **Divisions + play-offs**. Group-mates are kept in opposite halves. |
| Division winners + best runner-up | BB2020 (3 divisions) | Round robin with 3 groups, then single elimination taking 1 per group + 1 extra |
| Pods into a single-elimination bracket | World Cup | Template **Groups + knockout** |
| Pods into a double-elimination bracket | Esports | Round robin with groups, then a double-elimination stage |
| Groups, then two-legged ties on aggregate | Champions League | Template **Groups + two-legged knockout** |
| Swiss (no rematches, one bye each) | NAF | Template **Swiss** |
| Swiss + top cut | Tournaments | Template **Swiss + top-4 cut** |
| Seeded knockout | Majors | Template **Knockout cup** |
| Random draw every round | Chaos Cup (lore) | Template **Chaos Cup** |
| Re-seeded knockout | NFL | Single elimination, draw "re-seed every round" |
| Double elimination with grand-final reset | Esports | Template **Double elimination** |
| College World Series | NCAA | Template **College World Series**: two 4-team double-elimination brackets, then a best-of-3 final |
| Regionals → super regionals → CWS | NCAA | Template **Regionals to World Series** |
| Page playoff | AFL, curling | Template **League + Page playoff** |
| Stepladder | Bowling | Template **League + stepladder** |
| Best-of series play-offs | NBA, NHL | Template **Play-off series** (best of 3, final best of 5) |
| Challenge ladder | Club ladders, BB2 | Template **Challenge ladder** (range and leapfrog or swap) |
| Ladder + play-offs | Club ladders | Template **Ladder + play-offs** |
| Open league | LRB6, BB2 | Template **Open league**, with optional caps per pair and per team and a minimum number of games |
| Open-entry qualifying, then random semi-finals | LRB6 Majors | Open play, then single elimination of 4 with seeding "random" |
| Three groups → best third-placed teams | Euros | Round robin with groups, then single elimination taking 2 per group + extras |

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

## Gaps (not built yet)

These are in the rulebooks or the video games but not on the site. Each comes with a suggested way to add it.

1. **Play-off flag with doubled winnings** (LRB6; the BB2020 sponsorship +2).

   Mark elimination stages after a table stage as "play-offs". Then, as an option, double winnings and fans in semi-finals and finals, and show the flag on game night.
2. **Manual bracket.** BB2025 says the commissioner "sets the match-ups". BB3 promised this and delivered it late.

   Add a "Seeding: set by hand" option. The commissioner orders the qualifiers before the stage starts.
3. **Promotion and relegation between seasons.**

   A "new season from this one" action that copies the format and moves the bottom N of each division down.
4. **Tournament series** (the NZ Sevens series).

   A series page that adds up finishing points from several finished competitions.
5. **Squad events** (NAF 5.9).

   A squad is a set of coaches. The squad table adds up members' results, and pairings keep squad-mates apart.
6. **Entry by league keyword.** Themed leagues in Spike! Journal 21, for example "Elven Kingdoms League" teams only.

   Today the commissioner ticks the rosters by hand. A one-click "by league" filter would help.
7. **"Not the same opponent more than two games in a row"** (LRB6 open leagues).

   Open play currently offers a cap per pair, but not this rule.
8. **League challenges** (LRB6: accept, refuse or substitute).

   Ladders let a team challenge, but there is no automatic 2–0 for a refused challenge. The commissioner can give a walkover by hand.
9. **TV-gap matchmaking** (the BB2 ladder kept games within 500 TV).

   Could become an open-play or ladder limit.
10. **Real-life concessions as a match outcome.** BB2025 gives the winner two MVPs and D6×10k.

    Today this is entered as a conceded match report. It works, but the commissioner has to know to do it.

## How this was checked

- `npm run test:full`: type check, about 900 unit, API and acceptance tests with a coverage floor, a production build, then the browser click-through.
- The click-through builds a competition in the designer from a template, changes stages, checks a design that does not fit, gives a walkover and plays brackets on desktop and phone sizes. It also checks that no text spills off the screen.
- `npm run demo -- --reset` builds a demo league whose Winter League is a BB2025 season with top-four play-offs to follow.
