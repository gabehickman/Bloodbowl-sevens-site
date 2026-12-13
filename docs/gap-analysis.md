# Gap analysis: online play and tabletop results

The question: does the site have everything a league needs, both as an **online simulator** (two coaches playing on the virtual pitch) and as a way to **enter results from tabletop games**?

## How this was checked

Videos could not be watched from this environment, so the check used written sources instead:

- The BB2025 rulebook text as published on bloodbowlbase.ru: *The Game of Blood Bowl*, *League Play*, *Inducements*, *Exhibition Play*, the cheat sheet and the latest FAQ, plus the BB2020 pages for comparison.
- Spike! Journal 22 (Blood Bowl Sevens) and the Warhammer Community Sevens designers' notes, already used for the Sevens rules on the site.
- The NAF tournament regulations.
- Descriptions of Blood Bowl 2 league and team management: league setup, the pre-game and post-game screens, hiring, and injuries.

Each step of a game was compared against the site, from pre-game to the end of the post-game sequence.

## Already right before this pass

- Pre-game:
  - Fan Factor
  - weather
  - Journeymen, with Loner (5+) in Sevens and 4+ otherwise
  - petty cash, following BB2025 (the higher-CTV team spends first; the lower team may add at most 50k from its Treasury)
  - the Sevens inducement list
  - Prayers and Desperate Measures for Sevens
  - kick-off events for both pitch sizes
- Post-game:
  - winnings, including the stalling bonus and the concession rules
  - Dedicated Fans
  - SPP awards and Brawlin' Brutes
  - the core and Sevens injury tables
  - Lasting Injuries that can't lower a stat any further
  - Expensive Mistakes
  - concession quits
  - Sevens advancements and pro-team offers
- Off-season:
  - re-draft budget and agent's fee
  - Niggling Injury recovery
  - Sevens Emergency Call-ups
- The virtual pitch already had dice, scatter and throw-in templates, the range ruler, tackle zones, SPP awards, the turn clock and undo.

## Fixed in this pass

### Online simulator (virtual pitch)

| Gap | Now |
|---|---|
| Coaches had to work out every target number themselves | Dodge, Rush, Pick up, Catch, Secure the ball, Stand up (MA below 3) and Pass buttons show the target before rolling. They count markers, weather, Nerves of Steel and Accurate, and point out skill re-rolls. Pass results are named Accurate, Inaccurate, Wildly Inaccurate or Fumbled |
| Armour and injury were plain 2D6 rolls | One *Armour roll* runs armour, injury and casualty (BB2025 D16 with lasting-injury D6, or the Sevens table). It handles Mighty Blow, Claws, Stunty, Thick Skull, Iron Hard Skin and Niggling Injuries, and moves the player to the right status or box |
| No block helper | *Block with …* counts Strength, assists (and Guard), rolls 1–3 dice and says who chooses |
| No Apothecary | Each team has an Apothecary count, with +/− for a Wandering Apothecary. A KO'd player comes back Stunned where they fell; for a CAS the owner rolls a second result and picks one |
| No kick-off or weather on the pitch | Weather and Kick-off buttons. Kick-off first checks set-ups (own half, 3 on the Line of Scrimmage, wide-zone limits) and re-rolls the weather on Changing Weather |
| No KO recovery | Rolls for every KO'd player, with up to +3 for Kegs and Bugman |
| Re-rolls did not come back at half-time; turns had no limit shown | The second half restores both teams' re-rolls. The header reads *Turn X of 6* (or *of 8*) and the log flags the last turn |
| Casualties on the pitch did not reach the report | They fill in the report's injuries, and the confirm screen flags any difference |
| Bug: profiles mixed up between teams | Player ids repeat between teams; profiles are now keyed by side |
| Block dice ignored Dauntless, Horns and other Strength changes | *Blitz* tick box (Horns +1), *Blocker ST* / *Target ST* modifiers (e.g. Multiple Block −2), Dauntless and Foul Appearance rolled with the block, Defensive switching off Guard |
| No foul helper; no armour modifier | *Foul* counts offensive and defensive assists and Dirty Player, and calls a send-off on doubles (Sneaky Git). The Armour roll takes a modifier |
| Mighty Blow and Claws had to be ticked by hand | They are ticked for the player just blocked, from the blocker's skills |
| Dodges did not know where the player came from | The pitch remembers the square left (one step), so Tackle, Prehensile Tail, Diving Tackle, Shadowing and Arm Bar count. Stunty, Titchy, Two Heads and Break Tackle too, and a hint says to move first |
| No jump | *Jump* appears after moving two squares, with Prehensile Tail and Very Long Legs |
| Other skills that change rolls | Big Hand, Extra Arms, Disturbing Presence, Cannoneer, Safe Pass, Decay and Regeneration are counted |
| Bug: Iron Hard Skin also stopped Mighty Blow on the injury roll | It now only stops armour modifiers |
| No way to flag a wrong rule | *Report a rules problem* saves the note, the roll and a copy of the pitch for the commissioner, who can copy it on to get the rule fixed. *What the pitch counts* lists every skill applied |
| The pitch guessed Sevens from its size | It follows the match's ruleset (the competition's, the home team's for a friendly, or the one picked for a practice pitch): turns, kick-off table, set-up check, injury tables. A pitch that no longer fits the ruleset is rebuilt if untouched, or flagged with a *Switch the pitch* button |
| Sevens play rules missing | Kick-offs deviate the lower of 2D6, throw-ins go D6+2, and the Sevens Argue the Call table (Spike! Journal 22) |
| Rules worded from BB2020 | Corrected to BB2025: Very Long Legs (+1 jump and leap, +2 interception), Leap, Regeneration before the casualty roll, one Prehensile Tail, Big Hand ignores all negatives, passes have no Wildly Inaccurate (Fumbled below 1, per the FAQ), Secure the Ball needs a loose ball with no opponent within 2, a natural 1 on a jump falls over |
| Activation rolls, special actions, re-rolls, interceptions and lost tackle zones left to the coaches | All rolled on the pitch: Bone Head, Really Stupid, Unchannelled Fury, Animal Savagery, Take Root; Stab, Chainsaw, Projectile Vomit, Breathe Fire, Hypnotic Gaze; team re-rolls with Loner, skill re-rolls, Pro, Brawler and the Sevens Veteran; interceptions; catches from a bounce or throw-in and Diving Catch; Distracted and Rooted players |

### Tabletop results

| Gap | Now |
|---|---|
| Eleven-a-side games had no inducement list (only a gold amount) | The BB2025 list, with the FAQ's 25k Prayers on a D16 table. It covers Mascot, Weather Mage, Kegs, Bribes (0-6 at 50k with Bribery and Corruption), Extra Team Training, Wandering Apothecaries, Mortuary Assistant, Plague Doctor, Riotous Rookies, Master Chef, Dodgy League Rep, Josef Bugman and Sports-Wizard. Star Players and Mercenaries are entered as a gold amount |
| Journeymen could not be hired after the game | The report hires them for their fee from the Treasury, keeping the SPP they earned. This happens before Expensive Mistakes, as in BB2025 |
| MVP was picked at random among all players | It can also be done the BB2025 way: nominate six players and roll a D6 |
| Throw Team-mate SPP was unclear | The TTM column explains that the thrower of a Superb Throw and the player who lands safely each earn 1 SPP |
| No Getting Even | After SH, SI or LI on the core table, a 4+ gives Hatred. The coach names the keyword on the team page; the banned keywords are refused |
| No Temporary Retirement | Available for players with a Lasting Injury. They are out for the season and out of CTV, roll to heal in the off-season, and gained Hatred can fade there too |
| Friendlies always ran the full post-game | A ruleset option makes friendlies follow BB2025: no SPP, winnings or lasting injuries, and the teams stay unchanged |

## Left as it is, on purpose

- **Full rules enforcement on the pitch.** The pitch works out numbers but never stops a move. With friends at a shared table, a coach can correct a mistake, play a house rule or use a skill the site doesn't know (the *Other modifiers* box covers those). A full engine that tracks every skill would be a separate project.
- **Blood Bowl 2 features that are not in the BB2025 rules.** Stadium upgrades, player ageing, spiralling expenses and a transfer market come from the older LRB6 rules that BB2 uses, so the tabletop league would not use them.
- **Named Star Players and Mercenaries as roster entries.** These are entered as a gold amount. The pitch can still give them a circle, and their SPP and injuries don't carry over, which matches the rules.
- **Skills the pitch still leaves to the coaches**: Throw Team-mate and Kick Team-mate, rolling Frenzy's second block, Multiple Block (a −2 modifier box covers it) and Bribes. Pushes, chain pushes, the crowd and follow-ups are applied from the block result (December 2026), with Block, Wrestle, Dodge, Stand Firm, Sidestep, Grab, Fend, Frenzy and Juggernaut. *What the pitch counts* on the pitch lists what is applied.
- **Prayers to Nuffle effects** (SPP doubling, extra AV and so on). They are rolled and shown, but the coaches apply them.
