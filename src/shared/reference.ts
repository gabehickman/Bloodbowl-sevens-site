/**
 * Paraphrased rules reference shown on the Rules page. This is a summary for our league, not a
 * substitute for Spike! Journal 22 / the BB2025 rulebook. Confidence: 'high' = read in the official
 * text (checked against the sources on 10 Dec 2026); 'medium' = NAF rulings or other recommendations.
 */
export type Confidence = 'high' | 'medium' | 'low';
export interface RuleItem { title: string; text: string; confidence?: Confidence; source?: string }
export interface RuleSection { id: string; title: string; items: RuleItem[] }

export const RULES_UPDATED = '2026-12-10';

export const SEVENS_RULES: RuleSection[] = [
  {
    id: 'draft',
    title: 'Drafting a Sevens team',
    items: [
      { title: 'Budget', text: '600,000 gp on a Team Draft List. In a league, unspent gold goes to the Treasury.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Roster size', text: 'At least 7 players when drafted; never more than 11.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Non-Linemen', text: 'At most 4 players without the Lineman keyword. Each positional keeps its normal roster limit (0-1, 0-2, …).', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Veteran', text: 'When drafting, name one Lineman as your team Veteran. The Veteran plays with 1 less MA and has a once-per-game re-roll (NAF: it re-rolls the whole dice pool, e.g. all block dice). The Team Captain may also be the Veteran.', confidence: 'high', source: 'Spike! Journal 22; NAF Sevens FAQ' },
      { title: 'Team re-rolls', text: '100,000 gp each for every team, at the draft and when bought later in a league (no doubling). Sevens gives no explicit maximum (the core game allows 8); the Sevens re-roll tracker only goes to 6, so this site caps them at 6. The commissioner can change it.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Sideline staff', text: 'Apothecary 80,000 (max 1, only if the roster allows one). Assistant Coaches and Cheerleaders 20,000 each, max 3 of each.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Dedicated Fans', text: 'Start at 1; at the draft you may improve them by 1 for 20,000. They can never go above 5 or below 1.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Star Players & inducements', text: 'No Star Players, Mercenaries or Wizards. Sevens has its own shorter inducement list, including a D8 Sevens Prayers to Nuffle table (0-2 at 5,000 each) and Desperate Measures. The game-night tools on each match page work out petty cash and roll the tables.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Insignificant', text: 'NAF recommendation: ignore the Insignificant trait when drafting a Sevens team.', confidence: 'medium', source: 'NAF Sevens FAQ (26 Sep 2026)' },
    ],
  },
  {
    id: 'game',
    title: 'Playing a Sevens game',
    items: [
      { title: 'Pitch', text: '20 squares long and 11 wide. Lengthwise: a 1-square End Zone, three 6-square zones and the other End Zone. Each team\'s Line of Scrimmage is 6 squares in from its End Zone, and No Man\'s Land is the 6 squares between the two lines. Centre field 7 squares wide with a 2-square Wide Zone on each side.', confidence: 'high', source: 'Spike! Journal 22; NAF Blood Bowl Sevens rules (2016, 2019)' },
      { title: 'Turns', text: '6 turns per half; up to 7 players on the pitch.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Set-up', text: 'At least 3 players in the centre field next to your Line of Scrimmage, at most 1 in each Wide Zone, none in No Man\'s Land.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Fan Factor', text: 'Before the game each team rolls a D3 and adds its Dedicated Fans. Both added together are the Fan Attendance, used for winnings.', confidence: 'high', source: 'BB2025 rulebook' },
      { title: 'Kick-off', text: 'Target a square between the receiving End Zone and the receiving Line of Scrimmage (not No Man\'s Land). The ball deviates the lower of 2D6 squares. The Sevens kick-off table has its own entries.', confidence: 'high', source: 'Spike! Journal 22; NAF Sevens FAQ' },
      { title: 'Journeymen', text: 'If fewer than 7 players are available, fill up to 7 with Lineman Journeymen who have Loner (5+). After the game they can be hired permanently.', confidence: 'high', source: 'Spike! Journal 22; BB2025 rulebook' },
      { title: 'Injuries', text: 'Sevens uses its own injury table with no Casualty Roll: Badly Hurt, Seriously Hurt (misses next game) or Dead. There are no Niggling or Lasting Injuries. Leagues that opt into SPP use the core Casualty table instead.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Stalling & Team Captain', text: 'Both apply as in the BB2025 core rules.', confidence: 'medium', source: 'NAF Sevens FAQ' },
      { title: 'Swarming', text: 'NAF ruling: Swarming may take a team above 7 players on the pitch.', confidence: 'medium', source: 'NAF Sevens FAQ' },
    ],
  },
  {
    id: 'league',
    title: 'League play & post-game sequence',
    items: [
      { title: 'Core rules apply', text: 'A Sevens league works like a standard BB2025 league except where Spike! Journal 22 says otherwise, so core rules such as Expensive Mistakes, concessions and the agent\'s fee at re-draft apply.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Sequence', text: '1) Record the outcome and collect winnings. 2) Update Dedicated Fans. 3) Player advancement (Sevens: then pro-team offers). 4) Hiring. 5) Expensive Mistakes. 6) Prepare for the next fixture.', confidence: 'high', source: 'BB2025 rulebook; Spike! Journal 22' },
      { title: 'Winnings', text: '(Fan Attendance ÷ 2 + your touchdowns + 1 if none of your players Stalled) × 10,000 gp.', confidence: 'high', source: 'BB2025 rulebook' },
      { title: 'Dedicated Fans', text: 'After a win roll a D6: if it is equal to or higher than your Dedicated Fans, add 1. After a loss: if it is lower, lose 1. Draws change nothing. Range 1–5.', confidence: 'high', source: 'BB2025 rulebook; Spike! Journal 22' },
      { title: 'Conceding', text: 'The opponent wins 2-0 (or by more if it had already scored more) and takes the whole Fan Attendance plus its touchdowns × 10,000; the conceding team earns nothing, loses the SPP it earned, names no MVP (its opponent may name two), loses D3 Dedicated Fans, and each of its players with 3+ advancements rolls a D6 and quits on 1-3. A team that cannot field 3 players may concede "without penalty": a 2-0 loss and nothing else.', confidence: 'high', source: 'BB2025 rulebook' },
      { title: 'Advancement (official Sevens)', text: 'No SPP. After each game ONE player on each team gains ONE skill. Primary route: pick any player who was not removed as a Casualty in that game (players who sat it out count); you name a Primary skill, your opponent names one, you name a third (same category), then roll a D3. Secondary route: a random eligible player gains a Secondary skill: you choose the category, roll twice and keep one. Leader and Pro can never be gained.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Advancement value (Sevens)', text: '+10k for a player\'s first Primary skill (+20k after) and +20k for a first Secondary (+30k after).', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Pro-team offers', text: 'After advancement, every player who has gained skills rolls a D6; if the result is equal to or lower than the number of skills they gained, a pro team makes an offer. Pay their current value from the Treasury to keep them (+15k value) or they leave. Part of the official rules (on in the Official Sevens ruleset).', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Advancement (SPP rulesets)', text: 'The core BB2025 SPP rules: TD 3, Casualty 2, Interception 2, Completion 1, Throw Team-mate 1, MVP 4 (one per team). Brawlin\' Brutes teams (Black Orc, Dwarf, Khorne, Nurgle, Ogre, Orc) earn 2 for a TD and 3 for a Casualty. A random Primary skill is rolled twice and you keep one. See the Advancement tab.', confidence: 'high', source: 'BB2025 rulebook' },
      { title: 'Firing', text: 'Official Sevens: players and staff can never be fired. Core rules: you may not fire a player if it would leave fewer than a full team for the next game, and team re-rolls can only be dropped at a re-draft.', confidence: 'high', source: 'Spike! Journal 22; BB2025 rulebook' },
      { title: 'Expensive Mistakes', text: 'If the Treasury at this step (after winnings) is 100,000 or more, roll a D6 against your treasury band: Crisis Averted, Minor Incident (lose D3×10k), Major Incident (lose half; what is left is rounded down to 5k) or Catastrophe (keep only 2D6×10k).', confidence: 'high', source: 'BB2025 rulebook' },
      { title: 'Re-drafting', text: 'Sevens: 600,000 + Treasury + 10,000 per game won last season, never more than 750,000. Core: 1,000,000 + Treasury + 20,000 per game, 20,000 per win and 10,000 per draw, recommended cap 1,300,000. Keeping a player costs their current value plus a 20,000 agent\'s fee for each season they have played. Sevens Emergency Call-ups: before re-drafting, each player who gained a skill rolls a D6 and leaves on a 1. Core: each Niggling Injury heals on 4+ (+1 with an Apothecary).', confidence: 'high', source: 'Spike! Journal 22; BB2025 rulebook' },
      { title: 'Not tracked by the site', text: 'Gaining Hatred after a serious injury (Getting Even), Temporarily Retiring (core), Team Captain, Masters of Undeath and Glittering Prizes: handle these at the table, and use the commissioner\'s adjustments where the roster needs changing.', confidence: 'high' },
    ],
  },
];

export interface FaqItem { q: string; a: string; source: string; date: string }

/** Newest first. Paraphrased. */
export const FAQ: FaqItem[] = [
  { q: 'Dwarf Deathroller cost?', a: 'Reduced by 50,000 (now 120,000).', source: 'GW Blood Bowl update / Designer\'s Commentary', date: '2026-12-09' },
  { q: 'Bretonnian knights?', a: 'Grail Knight goes to ST 4 and 100,000; Knight Catcher gains Hit and Run and costs 90,000.', source: 'GW Designer\'s Commentary (November 2026)', date: '2026-12-09' },
  { q: 'Orc Big Un Blocker skill access?', a: 'General moves from Primary to Secondary.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Steady Footing?', a: 'Only works during the player\'s own activation.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Bullseye / Strong Arm?', a: 'Bullseye lets the player re-roll one scatter die for Throw Team-mate; only Throw/Kick Team-mate players may take Bullseye or Strong Arm.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Superb Throw?', a: 'Scatters 2 squares instead of 3.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'When is a pass a fumble?', a: 'On a natural 1 or a modified result below 1; a modified 1 from a higher roll is inaccurate, not a fumble.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Grab vs Sidestep?', a: 'Grab stops Sidestep during a Blitz.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Prayers to Nuffle price?', a: '0-3 at 25,000 in the core game. Sevens has its own list: 0-2 at 5,000 each, rolled on the D8 Sevens table.', source: 'GW Designer\'s Commentary (November 2026); Spike! Journal 22', date: '2026-12-09' },
  { q: 'Renegade Ogre and Ogres in other teams?', a: 'The Chaos Renegade Ogre gains Mighty Blow; Ogres in Human, Imperial Nobility and Old World Alliance teams lose Mutation as a Secondary.', source: 'GW Designer\'s Commentary (November 2026)', date: '2026-12-09' },
  { q: 'Insignificant when drafting Sevens?', a: 'Ignore the Insignificant trait when drafting a Sevens Team Draft List.', source: 'NAF BB2025 Sevens FAQ', date: '2026-09-26' },
  { q: 'Team Captain in Sevens?', a: 'Applies as in the core rules; the Captain may also be the Veteran.', source: 'NAF BB2025 Sevens FAQ', date: '2026-09-26' },
  { q: 'Veteran re-roll?', a: 'Re-rolls the entire dice pool (e.g. all block dice), and can be triggered by choosing a block result that would knock the Veteran down.', source: 'NAF BB2025 Sevens FAQ', date: '2026-09-26' },
  { q: 'Journeymen in Matched Play?', a: 'They have Loner (5+), as in League Play.', source: 'NAF BB2025 Sevens FAQ', date: '2026-09-26' },
  { q: 'Kick-off target?', a: 'Between the receiving team\'s End Zone and its Line of Scrimmage — not in No Man\'s Land.', source: 'NAF BB2025 Sevens FAQ', date: '2026-09-26' },
  { q: 'Swarming?', a: 'May take a team above 7 players on the pitch.', source: 'NAF BB2025 Sevens FAQ', date: '2026-09-26' },
  { q: 'Apothecary in Sevens?', a: 'Once per game: a KO\'d player becomes Stunned and stays on the pitch, or against a casualty roll a D6 — on 4+ the player is patched up.', source: 'NAF BB2025 Sevens FAQ', date: '2026-09-26' },
  { q: 'Roster corrections (May 2026)', a: 'Renegade Ogre Loner (3+); Dwarf Runner gains Agility as Secondary; Goblin Lineman PA 4+; Old World Alliance Treeman gains Loner (4+); Halfling Hopefuls 0-3; Steady Footing only triggers when Knocked Down or Falling Over after a push.', source: 'GW FAQ & errata', date: '2026-05-20' },
];

export const SOURCES: { label: string; url: string }[] = [
  { label: 'Spike! Journal 22 — Blood Bowl Sevens (BB2025) transcription', url: 'https://bloodbowlbase.ru/bb2025/spike_journal/issue_22/' },
  { label: 'GW — Designer\'s Notes on Blood Bowl Sevens', url: 'https://www.warhammer-community.com/en-gb/articles/f0owm2ar/designers-notes-on-blood-bowl-sevens/' },
  { label: 'GW — Sevens Team Tiers (19 Aug 2026)', url: 'https://assets.warhammer-community.com/19-08_blood_bowl_sevens_team_tiers-kzhghr77dz-d7tlkgeuuc.pdf' },
  { label: 'GW — Blood Bowl December update (9 Dec 2026)', url: 'https://www.warhammer-community.com/en-gb/articles/0yv5odwz/blood-bowl-december-update-gives-deathrollers-and-dashing-knights-new-life/' },
  { label: 'GW — FAQ & errata (May 2026)', url: 'https://assets.warhammer-community.com/eng_20-05_blood_bowl_faq_errata-gytvlserev-ngihd3chox.pdf' },
  { label: 'NAF — BB2025 Sevens recommendations (26 Sep 2026)', url: 'https://www.thenaf.net/wp-content/uploads/2026/09/NAF-FAQ-for-BB2025-Sevens_v20260926_A4.pdf' },
  { label: 'GW — Designer\'s Commentary, November 2026 (published 9 Dec 2026)', url: 'https://assets.warhammer-community.com/eng_09-12_blood_bowl_faq_errata_designers_commentary_nov26-98nwzpmdtj-rdvqbkuvbg.pdf' },
  { label: 'Blood Bowl Base — BB2025 league rules (rulebook pp. 94-106)', url: 'https://bloodbowlbase.ru/bb2025/core_rules/league_play/' },
  { label: 'Blood Bowl Base — BB2025 rules index and team pages', url: 'https://bloodbowlbase.ru/bb2025/' },
];
