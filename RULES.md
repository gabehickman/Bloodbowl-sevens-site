# Rules data: sources and how they were checked

The site implements **Blood Bowl Sevens for BB2025**, published in *Spike! Journal 22*, on top of the BB2025 league rules, with the GW and NAF FAQs listed below.

**Last checked: 10 Dec 2026.** Every number the site uses was compared with the official text:

- the BB2025 rulebook league, drafting and game pages, Spike! Journal 22 and 23, every team page and the skills page, all read on Blood Bowl Base (a transcription of the rulebook);
- the GW Designer's Commentary dated November 2026 (published 9 Dec 2026), downloaded from warhammer-community.com. It is the newest errata and already includes the 9 Dec update;
- the GW May 2026 FAQ and the NAF Sevens FAQ (26 Sep 2026).

All 30 team rosters were compared field by field: cost, MA/ST/AG/PA/AV, skills, Primary/Secondary access, keywords, limits, re-roll cost and tiers. The corrections are in the git history ("Match the official rules").

Every number lives in `src/shared/ruleset.ts` (per-ruleset settings, editable on the Rulesets page), `src/shared/config.ts` or `src/shared/data/*.json`.

## Sources

- [Spike! Journal 22: Blood Bowl Sevens](https://bloodbowlbase.ru/bb2025/spike_journal/issue_22/)
- [BB2025 league play (rulebook pp. 94-106)](https://bloodbowlbase.ru/bb2025/core_rules/league_play/), [drafting a team (pp. 84-91)](https://bloodbowlbase.ru/bb2025/core_rules/drafting_a_blood_bowl_team/), [inducements](https://bloodbowlbase.ru/bb2025/core_rules/inducements/), [skills and traits](https://bloodbowlbase.ru/bb2025/core_rules/skills_and_traits/), [team pages](https://bloodbowlbase.ru/bb2025/teams/)
- [GW Designer's Commentary, November 2026 (PDF)](https://assets.warhammer-community.com/eng_09-12_blood_bowl_faq_errata_designers_commentary_nov26-98nwzpmdtj-rdvqbkuvbg.pdf)
- [GW: Blood Bowl December update, 9 Dec 2026](https://www.warhammer-community.com/en-gb/articles/0yv5odwz/blood-bowl-december-update-gives-deathrollers-and-dashing-knights-new-life/)
- [GW: Designer's Notes on Blood Bowl Sevens](https://www.warhammer-community.com/en-gb/articles/f0owm2ar/designers-notes-on-blood-bowl-sevens/)
- [GW: Sevens Team Tiers, 19 Aug 2026 (PDF)](https://assets.warhammer-community.com/19-08_blood_bowl_sevens_team_tiers-kzhghr77dz-d7tlkgeuuc.pdf)
- [GW: FAQ & errata, May 2026 (PDF)](https://assets.warhammer-community.com/eng_20-05_blood_bowl_faq_errata-gytvlserev-ngihd3chox.pdf)
- [NAF: BB2025 Sevens recommendations, 26 Sep 2026 (PDF)](https://www.thenaf.net/wp-content/uploads/2026/09/NAF-FAQ-for-BB2025-Sevens_v20260926_A4.pdf)

Spike! Journal 22 says a Sevens league "will function in mostly the same way as a standard Blood Bowl league", and lists only the differences. So core league rules it does not change (Expensive Mistakes, concessions, the agent's fee at re-draft) apply in Sevens too.

## Official Sevens

| Rule | Value | Source |
| --- | --- | --- |
| Draft budget | 600,000 gp | Spike! 22 |
| Roster size | 7–11 | Spike! 22 |
| Players without the Lineman keyword | max 4; normal positional limits | Spike! 22 |
| Veteran | one Lineman; plays with −1 MA; once-per-game re-roll | Spike! 22 |
| Team re-rolls | 100,000 flat, at the draft and later | Spike! 22 |
| Re-roll cap | 6 (see below) | league choice |
| Apothecary / Assistant Coaches / Cheerleaders | 80k (max 1) / 20k (max 3) / 20k (max 3) | Spike! 22 |
| Dedicated Fans | start 1; may buy +1 at the draft for 20k; range 1–5 | Spike! 22 |
| Star Players, Mercenaries, Wizards | not allowed | Spike! 22 |
| Fan Factor | D3 + Dedicated Fans | rulebook |
| Winnings | (Fan Attendance ÷ 2 + TDs + 1 if you did not stall) × 10k | rulebook |
| Dedicated Fans after a game | win: D6 ≥ DF gives +1; loss: D6 < DF gives −1 | rulebook |
| Injuries | Badly Hurt / Seriously Hurt (miss next game) / Dead; no Casualty Roll | Spike! 22 |
| Advancement | one skill per team per game; Primary (3 named skills, D3) or random Secondary (choose category, roll 2, keep 1); no Leader or Pro; any player not removed as a Casualty is eligible | Spike! 22 |
| Value increases | +10k first Primary, +20k later; +20k first Secondary, +30k later | Spike! 22 |
| Pro-team offers | D6 ≤ skills gained; pay current value to keep (+15k) | Spike! 22 |
| Firing players or staff | never | Spike! 22 |
| Expensive Mistakes | applies, on the treasury after winnings | rulebook |
| Concession | 2-0; no winnings, SPP or MVP for the conceding team; it loses D3 fans; players with 3+ advancements quit on 1-3; the opponent may name 2 MVPs. "Without penalty" (can't field 3): just the 2-0 loss | rulebook |
| Re-draft budget | 600k + treasury + 10k per win, max 750k | Spike! 22 |
| Keeping a player at re-draft | current value + 20k agent's fee per season played | rulebook |
| Emergency Call-ups | before a re-draft, D6 for each player who gained a skill: on a 1 they leave | Spike! 22 |

**Re-roll cap.** Sevens does not state one. The core game allows 8; the Sevens re-roll tracker only goes to 6, so the site uses 6. Change it on the Rulesets page if your league prefers 8.

**Not stated anywhere, so these are league choices:** the maximum number of skills per Sevens player (default 6), whether Dedicated Fans reset at a re-draft (they carry over here), and whether Elite skills cost +10k more in Sevens (they don't here: Spike! 22 gives its own value table).

## Classic BB2025 (11s)

| Rule | Value |
| --- | --- |
| Budget / roster | 1,000k, 11–16 players, no non-Lineman cap, no Veteran |
| Team re-rolls | roster price at the draft, double afterwards (value stays the base price), max 8 |
| Apothecary / Assistant Coaches / Cheerleaders | 50k / 10k (max 6) / 10k (max 6) |
| Dedicated Fans | start 1; buy up to 3 at creation for 5k each; max 7 |
| SPP | TD 3, CAS 2, INT 2, CMP 1, TTM 1, MVP 4; Brawlin' Brutes teams TD 2, CAS 3 |
| Advancement | random Primary (roll twice, keep one), chosen Primary, chosen Secondary, or characteristic (D8); costs 3/6/10/14 … 15/30/34/38 |
| Injuries | D16 Casualty Table; Lasting Injuries Head Injury, Smashed Knee, Broken Arm, Dislocated Hip, Broken Shoulder |
| Firing | allowed, but never below 11 players available for the next game; re-rolls only dropped at a re-draft |
| Re-draft | 1,000k + treasury + 20k per game, 20k per win, 10k per draw, max 1,300k; agent's fee 20k per season; Niggling Injuries heal on 4+ (+1 Apothecary) |

The **Sevens + BB2025 progression** preset uses Official Sevens team building with core SPP advancement and the core Casualty table. It also allows releasing players and staff, which official Sevens does not: that part is a house rule.

## Known gaps in the data

- **Slann** has no BB2025 page, so it could not be checked. It is a NAF roster, kept for completeness.
- **Night Goblin** is a new official team that is not on any GW tier list yet.
- Position keywords that don't affect any rule (for example a Werewolf's "Blitzer") were also corrected, and display names follow the official team pages.

## Handled at the table

The site does not track these; use the commissioner's adjustments on a team page when the roster needs to change:

- Gaining Hatred after a serious injury (Getting Even) and removing it at re-draft.
- Temporarily Retiring a player (core rules only; never in Sevens).
- Team Captain (Human and Orc teams), Masters of Undeath, and Glittering Prizes at the end of a season.
- Hiring a Journeyman permanently after a game: hire a Lineman from the team page.
