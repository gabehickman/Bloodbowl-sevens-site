/**
 * Paraphrased rules reference shown on the Rules page. This is a summary for our league, not a
 * substitute for Spike! Journal 22 / the BB2025 rulebook. Confidence: 'high' = seen in an official
 * source summary; 'medium' = consistent secondary sources; 'low' = single / fan source.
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
      { title: 'Non-Linemen', text: 'At most 4 players without the Lineman keyword. Each positional keeps its normal roster limit (0-1, 0-2, …) — the old 2020 Sevens halving is gone.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Veteran', text: 'When drafting, name one Lineman as your team Veteran. The Veteran has a once-per-game re-roll (NAF: it re-rolls the whole dice pool, e.g. all block dice). The Team Captain may also be the Veteran.', confidence: 'medium', source: 'Spike! Journal 22 summaries; NAF Sevens FAQ' },
      { title: 'Team re-rolls', text: '100,000 gp each for every team — at the draft and when bought later in a league (no doubling). This site caps them at 6.', confidence: 'high', source: 'GW Designer\'s Notes on Sevens; cap: fan source (low)' },
      { title: 'Sideline staff', text: 'Apothecary 80,000 (max 1, only if the roster allows one). Assistant Coaches and Cheerleaders 20,000 each, max 3 of each.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Dedicated Fans', text: 'Start at 1 and can never go above 5 or below 1. Sources disagree on whether extra fans can be bought at the draft; this site starts everyone at 1.', confidence: 'medium', source: 'Spike! Journal 22' },
      { title: 'Star Players & inducements', text: 'No Star Players, Mercenaries or Wizards. Sevens has its own shorter inducement list (including a Sevens Prayers to Nuffle table and the new Desperate Measures). Inducements are handled at the table — this site does not track them.', confidence: 'medium' },
      { title: 'Insignificant', text: 'NAF recommendation: ignore the Insignificant trait when drafting a Sevens team.', confidence: 'medium', source: 'NAF Sevens FAQ (26 Sep 2026)' },
    ],
  },
  {
    id: 'game',
    title: 'Playing a Sevens game',
    items: [
      { title: 'Pitch', text: '20 × 11 squares, wide zones 2 squares wide, two Lines of Scrimmage with No Man\'s Land between them.', confidence: 'medium' },
      { title: 'Turns', text: '6 turns per half; up to 7 players on the pitch.', confidence: 'medium' },
      { title: 'Set-up', text: 'At least 3 players on the Line of Scrimmage, at most 1 in each Wide Zone, none in No Man\'s Land.', confidence: 'medium' },
      { title: 'Kick-off', text: 'Target a square between the receiving End Zone and the receiving Line of Scrimmage (not No Man\'s Land). The Sevens kick-off table has tweaked entries.', confidence: 'medium', source: 'NAF Sevens FAQ' },
      { title: 'Journeymen', text: 'If fewer than 7 players are available, fill up to 7 with Lineman Journeymen who have Loner (5+). NAF: the same in Matched Play.', confidence: 'high', source: 'Spike! Journal 22; NAF Sevens FAQ' },
      { title: 'Injuries', text: 'Sevens uses a simplified injury table with no Casualty roll: Badly Hurt, Seriously Hurt (misses next game) or Dead. There are no Niggling or Lasting Injuries. Leagues that opt into SPP use the core Casualty table instead.', confidence: 'medium' },
      { title: 'Stalling & Team Captain', text: 'Both apply as in the BB2025 core rules.', confidence: 'medium', source: 'NAF Sevens FAQ' },
      { title: 'Swarming', text: 'NAF ruling: Swarming may take a team above 7 players on the pitch.', confidence: 'medium', source: 'NAF Sevens FAQ' },
    ],
  },
  {
    id: 'league',
    title: 'League play & post-game sequence',
    items: [
      { title: 'Sequence', text: '1) Record the outcome and collect winnings. 2) Update Dedicated Fans. 3) Player advancement. 4) Hiring (and, if allowed, firing). 5) Expensive Mistakes. 6) Prepare for the next fixture.', confidence: 'high', source: 'BB2025 core rules' },
      { title: 'Winnings', text: '(Fan Attendance ÷ 2 + your touchdowns + 1 if none of your players Stalled) × 10,000 gp. Fan Attendance is both teams\' Fan Factor (D6 + Dedicated Fans) added together. If your opponent concedes you take (the whole Fan Attendance + your TDs) × 10,000; the conceding team gets nothing.', confidence: 'medium' },
      { title: 'Dedicated Fans', text: 'After a win roll a D6: if it is equal to or higher than your Dedicated Fans, add 1. After a loss: if it is lower, lose 1. Draws change nothing. Range 1–5.', confidence: 'high' },
      { title: 'Advancement (official Sevens)', text: 'No SPP. After each game ONE player on each team gains ONE skill. Primary route: pick a player who did not end the game as a Casualty; you name a Primary skill, your opponent names one, you name a third (same category), then roll a D3 to see which is learned. Secondary route: a random eligible player gains a Secondary skill — you choose the category, roll twice on the random skill table and keep one. Leader and Pro can never be gained.', confidence: 'high', source: 'Spike! Journal 22' },
      { title: 'Advancement value (Sevens)', text: 'This site adds +10k for a player\'s first Primary skill (+20k after) and +20k for a first Secondary (+30k after).', confidence: 'low', source: 'fan summary of Spike! Journal 22' },
      { title: 'Pro-team offers (optional)', text: 'After advancement, every player who has gained skills rolls a D6; if the result is equal to or lower than the number of skills they gained, a pro team makes an offer. Pay their current value from the Treasury to keep them (+15k value) or they leave. Off by default here — the commissioner can switch it on.', confidence: 'low', source: 'fan summary of Spike! Journal 22' },
      { title: 'Advancement (optional SPP mode)', text: 'Commissioners may instead use the core BB2025 SPP rules: TD 3, Casualty 2, Interception 2, Completion 1, Throw Team-mate 1, MVP 4 (one per team). SPP are spent on random/chosen Primary, chosen Secondary or characteristic improvements (see the Advancement tab).', confidence: 'high', source: 'BB2025 core rules' },
      { title: 'Firing', text: 'A fan summary of Spike! Journal 22 says players and staff can\'t be fired in Sevens. This is a league setting here (allowed by default).', confidence: 'low' },
      { title: 'Expensive Mistakes', text: 'If the Treasury (before this game\'s winnings) is 100,000 or more, roll a D6 against your treasury band: Crisis Averted, Minor Incident (lose D3×10k), Major Incident (lose half, rounded down to 5k) or Catastrophe (keep only 2D6×10k). Not confirmed for Sevens — it\'s a league setting.', confidence: 'low' },
      { title: 'Re-drafting', text: 'Between seasons the re-draft budget is 600,000 + Treasury, never more than 750,000.', confidence: 'high', source: 'Spike! Journal 22' },
    ],
  },
];

export interface FaqItem { q: string; a: string; source: string; date: string }

/** Newest first. Paraphrased. */
export const FAQ: FaqItem[] = [
  { q: 'Dwarf Deathroller cost?', a: 'Reduced by 50,000 (now 120,000).', source: 'GW Blood Bowl update / Designer\'s Commentary', date: '2026-12-09' },
  { q: 'Bretonnian knights?', a: 'Grail Knight goes to ST 4 and Knight Catcher gains Hit and Run; both cost slightly more (fan sources quote 100k / 90k — this site still shows the old costs until confirmed).', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Orc Big Un Blocker skill access?', a: 'General moves from Primary to Secondary.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Steady Footing?', a: 'Only works during the player\'s own activation.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Bullseye / Strong Arm?', a: 'Bullseye lets the player re-roll one scatter die for Throw Team-mate; only Throw/Kick Team-mate players may take Bullseye or Strong Arm.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Superb Throw?', a: 'Scatters 2 squares instead of 3.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'When is a pass a fumble?', a: 'On a natural 1 or a modified result below 1; a modified 1 from a higher roll is inaccurate, not a fumble.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Grab vs Sidestep?', a: 'Grab stops Sidestep during a Blitz.', source: 'GW Blood Bowl update', date: '2026-12-09' },
  { q: 'Prayers to Nuffle price?', a: '25,000 in the core game. Whether the same price applies in Sevens is unconfirmed.', source: 'GW Blood Bowl update', date: '2026-12-09' },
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
  { label: 'Blood Bowl Base — BB2025 rules index', url: 'https://bloodbowlbase.ru/bb2025/' },
];
