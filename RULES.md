# Rules data: sources and confidence

The site implements **Blood Bowl Sevens for BB2025**, published in *Spike! Journal 22*, plus the GW and NAF FAQs listed below.
Rules data was last reviewed on **10 Dec 2026**. The newest official update found was the GW Blood Bowl update and Designer's Commentary of **9 Dec 2026**.

> **Caveat.** While this was built, the official sites could not be fetched directly: the build environment's network blocks bloodbowlbase.ru, warhammer-community.com and thenaf.net.
> Rules, rosters and FAQ entries were assembled from search-engine summaries of those pages and cross-checked against several fan sites.
> High-confidence items match across several sources. Low-confidence items below should be checked against your printed copy.
> Every number lives in `src/shared/config.ts` or `src/shared/data/*.json`, so corrections are one-line edits.

## Sources

- [Spike! Journal 22: Blood Bowl Sevens (transcription)](https://bloodbowlbase.ru/bb2025/spike_journal/issue_22/)
- [GW: Designer's Notes on Blood Bowl Sevens](https://www.warhammer-community.com/en-gb/articles/f0owm2ar/designers-notes-on-blood-bowl-sevens/)
- [GW: Blood Bowl December update, 9 Dec 2026](https://www.warhammer-community.com/en-gb/articles/0yv5odwz/blood-bowl-december-update-gives-deathrollers-and-dashing-knights-new-life/)
- [GW: Sevens Team Tiers, 19 Aug 2026 (PDF)](https://assets.warhammer-community.com/19-08_blood_bowl_sevens_team_tiers-kzhghr77dz-d7tlkgeuuc.pdf)
- [GW: FAQ & errata, May 2026 (PDF)](https://assets.warhammer-community.com/eng_20-05_blood_bowl_faq_errata-gytvlserev-ngihd3chox.pdf)
- [NAF: BB2025 Sevens recommendations, 26 Sep 2026 (PDF)](https://www.thenaf.net/wp-content/uploads/2026/09/NAF-FAQ-for-BB2025-Sevens_v20260926_A4.pdf)
- [Blood Bowl Base: BB2025 index](https://bloodbowlbase.ru/bb2025/)

## What the site enforces

The tables below are the **Official Sevens** preset. Every value can be changed per ruleset on the Rulesets page; the defaults live in `src/shared/ruleset.ts`.

| Rule | Value | Confidence |
| --- | --- | --- |
| Draft budget | 600,000 gp | high |
| Roster size | 7–11 | high |
| Players without the Lineman keyword | max 4; normal positional limits | high |
| Veteran | one, must be a Lineman | medium |
| Team re-rolls | 100,000 flat, at the draft and later | high |
| Re-roll cap | 6 | **low** |
| Apothecary / Assistant Coaches / Cheerleaders | 80k (max 1) / 20k (max 3) / 20k (max 3) | high |
| Dedicated Fans | start 1, range 1–5 | medium |
| Star Players | not allowed | high |
| Re-draft budget | 600k + treasury, max 750k | high |
| Winnings | (Fan Attendance ÷ 2 + TDs + 1 if you did not stall) × 10k; on a concession the winner gets (FA + TDs) × 10k and the conceding team gets nothing | medium |
| Dedicated Fans after a game | win: D6 ≥ DF gives +1; loss: D6 < DF gives −1 | high |
| Sevens injuries | Badly Hurt / Seriously Hurt (miss next game) / Dead | medium |
| Sevens advancement | one skill per team per game; Primary (3 named skills, D3) or random Secondary (choose category, roll 2, keep 1); no Leader or Pro | high |
| Sevens value increases | +10k first Primary, +20k later; +20k first Secondary, +30k later | **low** |
| Pro-team offers (optional) | D6 ≤ skills gained; pay current value to keep (+15k) | **low** |
| Advancements per player | ruleset setting (default 6, as in the core rules), applied to both SPP and Sevens advancement; the Sevens Primary route needs three different skills | league choice |
| SPP mode (optional) | core BB2025: TD 3, CAS 2, INT 2, CMP 1, TTM 1, MVP 4; costs 3/6/10/14 … 15/30/34/38 | high |
| Characteristic table (SPP mode) | D8 | medium (rows 2–7 not double-checked) |
| Firing players or staff | ruleset setting; a fan summary says Sevens forbids it | **low** |
| Expensive Mistakes | core table; ruleset setting | **low** for Sevens |

## Classic BB2025 (11s) preset

This preset is a starting point for an ordinary 11-a-side league. Its numbers come from tournament packs that restate the core rules, not from the rulebook itself, so **check them against your copy**:

| Rule | Value |
| --- | --- |
| Budget / roster | 1,000k, 11–16 players, no non-Lineman cap, no Veteran |
| Team re-rolls | roster price at the draft, double afterwards, max 8 |
| Apothecary / Assistant Coaches / Cheerleaders | 50k / 10k (max 6) / 10k (max 12) |
| Dedicated Fans | start 1; buy up to 6 at creation for 10k each; max 7 |
| Re-draft | 1,000k + treasury, no cap |
| Advancement and injuries | core SPP and the core Casualty table |

Sources: [NAF Blood Bowl Draft 2024 rules](https://www.thenaf.net/), [Brew City Brawl 2025 rules](https://brewcitybrawl.neocities.org/rules) and the GW tournament packs on warhammer-community.com.

The **Sevens + BB2025 progression** preset uses Official Sevens team building with core SPP advancement, the core Casualty table, firing allowed and Expensive Mistakes on.

## Known uncertainties in the roster data

- **Bretonnian Grail Knight and Knight Catcher**: the 9 Dec 2026 update gives a "slight cost increase" but no exact figure was found. The stat and skill changes are applied; costs remain 95k / 85k.
- **Dwarf Deathroller**: 120,000, calculated as the old 170k minus 50k.
- **Keywords**: these are mostly inferred. Only the *Lineman* keyword matters for the 4 non-Lineman cap. Check Halfling Hopefuls (Old World Alliance), Skaven Clanrats and Underworld Snotlings.
- **Disputed skill access**: Woodland Fox, Rat Ogre, Ulfwerener, Rotter Lineman, Dwarf Blitzer and Dwarf Lineman.
- **Single-source re-roll costs**: Old World Alliance, Underworld, Shambling Undead and Vampire. Sevens uses a flat 100k anyway, so these only matter outside Sevens.
- **Necromantic Werewolf**: 120k and PA 3+.
- **Snotling special players**: partly from BB2020 data.
- **Unsteady** trait text is paraphrased.
- **Slann** is a NAF roster, not an official GW one. It is included for completeness.

The full list is in `src/shared/data/rosters.json` under `uncertain`.

## Not tracked by the site

Inducements, Prayers to Nuffle, kick-off events and in-game rules are handled at the table. The Rules page summarises them for reference.
