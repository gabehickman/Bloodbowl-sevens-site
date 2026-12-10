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
| SPP mode (optional) | core BB2025: TD 3, CAS 2, INT 2, CMP 1, TTM 1, MVP 4; costs 3/6/10/14 … 15/30/34/38 | high |
| Characteristic table (SPP mode) | D8 | medium (rows 2–7 not double-checked) |
| Firing players or staff | league setting; a fan summary says Sevens forbids it | **low** |
| Expensive Mistakes | core table; league setting | **low** for Sevens |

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
