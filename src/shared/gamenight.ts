/**
 * Game-night tools: the pre-game sequence (fans, weather, inducements), the kick-off table,
 * Prayers to Nuffle and Desperate Measures, and the petty cash rules.
 *
 * Sources: Spike! Journal 22 (Sevens) for the Sevens kick-off table, Prayers, Desperate Measures and
 * inducement list; the BB2025 rulebook for weather, the core kick-off table, the core Prayers to Nuffle,
 * the core inducement list (with the FAQ's 25,000 for Prayers) and petty cash.
 * Effects are paraphrased; the books have the full wording.
 */
import { activePlayers, isLinemanType, teamValue } from './engine.ts';
import { getRoster } from './rules.ts';
import type { Ruleset } from './ruleset.ts';
import type { Team } from './types.ts';

export type Side = 'home' | 'away';
export interface TableRow { roll: number | [number, number]; name: string; effect: string }

const inRow = (row: TableRow, n: number) => (Array.isArray(row.roll) ? n >= row.roll[0] && n <= row.roll[1] : n === row.roll);
export const lookup = (table: TableRow[], n: number): TableRow => table.find((r) => inRow(r, n)) ?? table[0];

export const WEATHER: TableRow[] = [
  { roll: 2, name: 'Sweltering Heat', effect: 'At the end of each drive, roll a D3: each coach picks that many of their players who were on the pitch at random. They sit out the next drive in the Reserves box.' },
  { roll: 3, name: 'Very Sunny', effect: '−1 to every Passing Ability Test.' },
  { roll: [4, 10], name: 'Perfect Conditions', effect: 'No effect.' },
  { roll: 11, name: 'Pouring Rain', effect: '−1 to pick up the ball, Catch and Intercept.' },
  { roll: 12, name: 'Blizzard', effect: 'An extra −1 to Rush, and only Quick or Short passes may be thrown.' },
];

export const KICKOFF_SEVENS: TableRow[] = [
  { roll: 2, name: 'Get the Ref', effect: 'Each team gets a free Bribe for this game (lost if not used).' },
  { roll: 3, name: 'Time-out', effect: "If the kicking team's turn marker is on turn 5 or 6, both markers move back one space; otherwise both move forward one." },
  { roll: 4, name: 'Alert Defence', effect: 'The kicking coach picks up to D3+1 Open players; each may move one square in any direction, even into No Man\'s Land.' },
  { roll: 5, name: 'High Kick', effect: "If the ball will land between the receiving End Zone and their Line of Scrimmage (not No Man's Land), one Open receiving player may be placed under it." },
  { roll: 6, name: 'Cheering Fans', effect: 'Each coach rolls D6 + Cheerleaders. The higher (both on a tie) gets +1 Offensive Assist on the first Block of their next turn.' },
  { roll: 7, name: 'Brilliant Coaching', effect: 'Each coach rolls D6 + Assistant Coaches. The higher (both on a tie) gets a free team re-roll for this drive.' },
  { roll: 8, name: 'Changing Weather', effect: 'Re-roll the weather (done for you below). If the new result is Perfect Conditions, the ball scatters 3 times before landing.' },
  { roll: 9, name: 'Quick Snap', effect: "The receiving coach picks up to D3+1 Open players; each may move one square in any direction, even into No Man's Land." },
  { roll: 10, name: 'Charge!', effect: 'The kicking coach picks up to D3+1 Open players and activates them one at a time for a free Move. One may Blitz, one may Throw Team-mate and one may Kick Team-mate instead. It ends if a selected player Falls Over or is Knocked Down.' },
  { roll: 11, name: 'Dodgy Snack', effect: 'Each coach rolls a D6; the lower (both on a tie) picks one of their players on the pitch at random and rolls a D6: 2+ means −1 MA and −1 AV for this drive, a 1 means they go to the Reserves box for this drive.' },
  { roll: 12, name: 'Pitch Invasion', effect: 'Each coach rolls D6 + Fan Factor. The lower (both on a tie) picks one of their players on the pitch at random; that player is Placed Prone and Stunned.' },
];

export const KICKOFF_CORE: TableRow[] = [
  { roll: 2, name: 'Get the Ref', effect: 'Each team gets a free Bribe for this game (lost if not used).' },
  { roll: 3, name: 'Time-out', effect: "If the kicking team's turn marker is on turn 6, 7 or 8, both markers move back one space; otherwise both move forward one." },
  { roll: 4, name: 'Solid Defence', effect: 'The kicking coach removes up to D3+3 Open players and sets them up again.' },
  { roll: 5, name: 'High Kick', effect: 'One Open receiving player may be placed under the ball.' },
  { roll: 6, name: 'Cheering Fans', effect: 'Each coach rolls D6 + Cheerleaders. The higher (both on a tie) gets +1 Offensive Assist on the first Block of their next turn.' },
  { roll: 7, name: 'Brilliant Coaching', effect: 'Each coach rolls D6 + Assistant Coaches. The higher (both on a tie) gets a free team re-roll for this drive.' },
  { roll: 8, name: 'Changing Weather', effect: 'Re-roll the weather (done for you below). If the new result is Perfect Conditions, the ball scatters 3 times before landing.' },
  { roll: 9, name: 'Quick Snap', effect: "The receiving coach picks up to D3+3 Open players; each may move one square in any direction, even into the opponent's half." },
  { roll: 10, name: 'Charge!', effect: 'The kicking coach picks up to D3+3 Open players and activates them one at a time for a free Move. One may Blitz, one may Throw Team-mate and one may Kick Team-mate instead.' },
  { roll: 11, name: 'Dodgy Snack', effect: 'Each coach rolls a D6; the lower (both on a tie) picks one of their players on the pitch at random and rolls a D6: 2+ means −1 MA and −1 AV for this drive, a 1 means they go to the Reserves box for this drive.' },
  { roll: 12, name: 'Pitch Invasion', effect: 'Each coach rolls D6 + Fan Factor. The lower (both on a tie) picks D3 of their players on the pitch at random; they are Placed Prone and Stunned.' },
];

export const PRAYERS_SEVENS: TableRow[] = [
  { roll: 1, name: 'Treacherous Trapdoor', effect: 'Whenever any player enters a trapdoor square (one in a Wide Zone of each half), roll a D6: on a 1 they fall through and are injured as if pushed into the crowd; the ball bounces from the trapdoor.' },
  { roll: 2, name: 'Stiletto', effect: 'One of your players, picked at random, gains Stab for this game.' },
  { roll: 3, name: 'Iron Man', effect: 'One player of your choice gets +1 AV (max 11+) for this game.' },
  { roll: 4, name: 'Knuckle Dusters', effect: 'One player of your choice gains Mighty Blow for this game.' },
  { roll: 5, name: 'Blessing of Nuffle', effect: 'One of your players, picked at random, gains Pro for this game.' },
  { roll: 6, name: 'Moles Under the Pitch', effect: 'Opposing players get −1 when they Rush.' },
  { roll: 7, name: 'Under Scrutiny', effect: 'An opposing player who breaks armour with a Foul is Sent-off automatically, double or not.' },
  { roll: 8, name: 'Intensive Training', effect: 'One of your players, picked at random, gains a Primary skill of your choice for this game.' },
];

export const PRAYERS_CORE: TableRow[] = [
  { roll: 1, name: 'Treacherous Trapdoor', effect: 'Whenever any player enters a trapdoor square, roll a D6: on a 1 they fall through and are injured as if pushed into the crowd; the ball bounces from the trapdoor.' },
  { roll: 2, name: 'Friends with the Ref', effect: 'When you Argue the Call, a 5 or 6 counts as "Well, when you put it like that...".' },
  { roll: 3, name: 'Stiletto', effect: 'One of your players, picked at random, gains Stab for this game.' },
  { roll: 4, name: 'Iron Man', effect: 'One player of your choice gets +1 AV (max 11+) for this game.' },
  { roll: 5, name: 'Knuckle Dusters', effect: 'One player of your choice gains Mighty Blow for this game.' },
  { roll: 6, name: 'Bad Habits', effect: 'D3 opposing players, picked at random, gain Loner (2+) for this game.' },
  { roll: 7, name: 'Greasy Cleats', effect: 'One opposing player, picked at random, gets −1 MA (min 1) for this game.' },
  { roll: 8, name: 'Blessing of Nuffle', effect: 'One of your players, picked at random, gains Pro for this game.' },
  { roll: 9, name: 'Moles Under the Pitch', effect: 'Opposing players get −1 when they Rush.' },
  { roll: 10, name: 'Perfect Passing', effect: 'Your players earn 2 SPP for a Completion instead of 1.' },
  { roll: 11, name: 'Dazzling Catching', effect: 'Your players earn 1 SPP for catching the ball from a Pass Action.' },
  { roll: 12, name: 'Fan Interaction', effect: 'If an opposing player is injured (Casualty) after being pushed into the crowd, the player who pushed them earns 2 SPP.' },
  { roll: 13, name: 'Fouling Frenzy', effect: 'Your players earn 2 SPP for a Casualty caused by a Foul.' },
  { roll: 14, name: 'Throw a Rock', effect: 'Once per game, at the start of one of your turns: pick an opposing player on the pitch at random and roll a D6; on 4+ they are Knocked Down.' },
  { roll: 15, name: 'Under Scrutiny', effect: 'An opposing player who breaks armour with a Foul is Sent-off automatically, double or not.' },
  { roll: 16, name: 'Intensive Training', effect: 'One of your players, picked at random, gains a Primary skill of your choice for this game.' },
];

export const DESPERATE_MEASURES: TableRow[] = [
  { roll: 1, name: 'You Dope!', effect: 'After set-up, before the kick: one player gets +1 ST or +1 AG for the game. At the end of each drive they played, roll a D6: on 1-2 they are KO\'d and cannot try to recover that time.' },
  { roll: 2, name: 'Razzle-dazzle', effect: 'When a player is activated: they declare two different Actions; at most one may include a Move.' },
  { roll: 3, name: 'Hangover', effect: 'Before set-up at the start of the game: one opposing player of your choice misses the first drive.' },
  { roll: 4, name: 'Grudge Match', effect: 'When a player is activated: they may Foul even if your team already fouled this turn, and cannot be Sent-off for it.' },
  { roll: 5, name: 'Set Piece', effect: "On a Pass Action: ignore the thrower's PA and the catcher's AG; the pass is accurate on 2+ and the catch succeeds on 2+." },
  { roll: 6, name: 'Sports Espionage', effect: 'When your team suffers a Turnover: gain two team re-rolls once it is resolved (they cannot re-roll the dice that caused it).' },
  { roll: 7, name: 'Discarded Banana Skin', effect: 'When an opposing player enters the Tackle Zone of one of your players: they are Placed Prone and their activation ends (no Turnover unless they held the ball).' },
  { roll: 8, name: 'Magic Scroll', effect: 'Before set-up: a free Sports Wizard for this game (one Fireball or Zap!).' },
];

export const ARGUE_THE_CALL_SEVENS: TableRow[] = [
  { roll: [1, 4], name: '"I Don\'t Care!"', effect: 'The player is still Sent-off.' },
  { roll: [5, 6], name: '"Well, When You Put It Like That..."', effect: 'The player goes back to their square and is not Sent-off. The Turnover still happens.' },
];

// ---------------------------------------------------------------- inducements

export interface Inducement {
  id: string;
  name: string;
  max: number;
  effect: string;
  cost: (rosterId: string) => number;
  /** Why a team cannot buy it, or null if it can. */
  blocked: (rosterId: string) => string | null;
  note?: (rosterId: string) => string | null;
}

const specialRules = (rosterId: string) => getRoster(rosterId)?.specialRules ?? [];
const has = (rosterId: string, prefix: string) => specialRules(rosterId).some((r) => r.startsWith(prefix));
const flat = (n: number) => () => n;
const anyone = () => null;

/** The Sevens inducement list (Spike! Journal 22). */
export const SEVENS_INDUCEMENTS: Inducement[] = [
  { id: 'cheerleaders', name: 'Temp Agency Cheerleaders', max: 2, cost: flat(15_000), blocked: anyone, effect: '+1 Cheerleader for this game.' },
  { id: 'coaches', name: 'Part-time Assistant Coaches', max: 2, cost: flat(15_000), blocked: anyone, effect: '+1 Assistant Coach for this game.' },
  { id: 'kegs', name: "Blitzer's Best Kegs", max: 2, cost: flat(50_000), blocked: anyone, effect: '+1 to rolls to recover KO\'d players.' },
  { id: 'prayers', name: 'Prayers to Nuffle', max: 2, cost: flat(5_000), blocked: anyone, effect: 'Roll on the Sevens Prayers table (D8) once for each.' },
  { id: 'training', name: 'Extra Team Training', max: 6, cost: flat(125_000), blocked: anyone, effect: '+1 team re-roll for this game.' },
  {
    id: 'bribes', name: 'Bribes', max: 2, blocked: anyone,
    cost: (r) => (has(r, 'Bribery and Corruption') ? 50_000 : 100_000),
    effect: 'When a player is Sent-off: roll a D6; on 2+ they stay and there is no Turnover. On a 1 the bribe is wasted.',
    note: (r) => (has(r, 'Bribery and Corruption') ? 'Bribery and Corruption: 50,000 each' : null),
  },
  {
    id: 'apothecary', name: 'Wandering Apothecary', max: 1, cost: flat(100_000),
    blocked: (r) => (getRoster(r)?.apothecary ? null : 'Only teams that may hire an Apothecary.'),
    effect: 'An extra Apothecary for this game.',
  },
  {
    id: 'mortuary', name: 'Mortuary Assistant', max: 1, cost: flat(100_000),
    blocked: (r) => (has(r, 'Masters of Undeath') ? null : 'Only Masters of Undeath teams.'),
    effect: 'Helps your Regeneration rolls this game (see the Inducements chapter of the rulebook).',
  },
  {
    id: 'plague', name: 'Plague Doctor', max: 1, cost: flat(100_000),
    blocked: (r) => (has(r, 'Favoured of Nurgle') || has(r, 'Favoured of... (choose') ? null : 'Only teams Favoured of Nurgle.'),
    effect: 'Helps your Regeneration rolls this game (see the Inducements chapter of the rulebook).',
    note: (r) => (has(r, 'Favoured of... (choose') ? 'Only if your team chose Nurgle as its favour' : null),
  },
  {
    id: 'chef', name: 'Halfling Master Chef', max: 1, blocked: anyone,
    cost: (r) => (r === 'halfling' ? 100_000 : 300_000),
    effect: 'At the start of each half roll 3D6: for each 4+ you gain a team re-roll and the opponent loses one.',
    note: (r) => (r === 'halfling' ? 'Halfling team: 100,000' : null),
  },
  { id: 'measures', name: 'Desperate Measures', max: 5, cost: flat(50_000), blocked: anyone, effect: 'Roll on the Desperate Measures table (D8) once for each. Each can be used once in the game.' },
];

/** The BB2025 rulebook's common inducements for eleven-a-side play. Star Players and Mercenaries go in "other". */
export const CORE_INDUCEMENTS: Inducement[] = [
  { id: 'prayers', name: 'Prayers to Nuffle', max: 3, cost: flat(25_000), blocked: anyone, effect: 'Roll on the Prayers to Nuffle table (D16) once for each, re-rolling repeats.' },
  { id: 'coaches', name: 'Part-time Assistant Coaches', max: 5, cost: flat(20_000), blocked: anyone, effect: '+1 Assistant Coach for this game.' },
  { id: 'cheerleaders', name: 'Temp Agency Cheerleaders', max: 5, cost: flat(5_000), blocked: anyone, effect: '+1 Cheerleader for this game.' },
  { id: 'mascot', name: 'Team Mascot', max: 1, cost: flat(25_000), blocked: anyone, effect: 'An extra team re-roll each half, but roll a D6 to use it: on 1-3 it is lost for the half. May re-roll a natural 1 for Cheering Fans.' },
  { id: 'weather-mage', name: 'Weather Mage', max: 1, cost: flat(25_000), blocked: anyone, effect: 'Once per game, at the start of one of your turns: roll on the Weather table with up to ±2.' },
  { id: 'kegs', name: "Blitzer's Best Kegs", max: 2, cost: flat(50_000), blocked: anyone, effect: '+1 to rolls to recover KO\'d players.' },
  {
    id: 'bribes', name: 'Bribes', blocked: anyone, max: 3,
    cost: (r) => (has(r, 'Bribery and Corruption') ? 50_000 : 100_000),
    effect: 'When a player is Sent-off: roll a D6; on 2+ they stay and there is no Turnover. On a 1 the bribe is wasted.',
    note: (r) => (has(r, 'Bribery and Corruption') ? 'Bribery and Corruption: 0-6 at 50,000' : null),
  },
  { id: 'training', name: 'Extra Team Training', max: 8, cost: flat(100_000), blocked: anyone, effect: '+1 team re-roll for this game.' },
  {
    id: 'mortuary', name: 'Mortuary Assistant', max: 1, cost: flat(100_000),
    blocked: (r) => (has(r, 'Masters of Undeath') ? null : 'Only Masters of Undeath teams.'),
    effect: 'Once per game, re-roll a failed Regeneration roll.',
  },
  {
    id: 'plague', name: 'Plague Doctor', max: 1, cost: flat(100_000),
    blocked: (r) => (has(r, 'Favoured of Nurgle') || has(r, 'Favoured of... (choose') ? null : 'Only teams Favoured of Nurgle.'),
    effect: 'Once per game, re-roll a failed Regeneration roll, or use as an Apothecary.',
    note: (r) => (has(r, 'Favoured of... (choose') ? 'Only if your team chose Nurgle as its favour' : null),
  },
  {
    id: 'rookies', name: 'Riotous Rookies', max: 1, cost: flat(150_000),
    blocked: (r) => (has(r, 'Low Cost Linemen') ? null : 'Only teams with Low Cost Linemen.'),
    effect: '2D3+1 extra Journeymen for this game (they may take the team above 16).',
  },
  {
    id: 'apothecary', name: 'Wandering Apothecary', max: 2, cost: flat(100_000),
    blocked: (r) => (getRoster(r)?.apothecary ? null : 'Only teams that may hire an Apothecary.'),
    effect: 'An extra Apothecary for this game.',
  },
  {
    id: 'chef', name: 'Halfling Master Chef', max: 1, blocked: anyone,
    cost: (r) => (r === 'halfling' ? 100_000 : 300_000),
    effect: 'At the start of each half roll 3D6: for each 4+ you gain a team re-roll and the opponent loses one.',
    note: (r) => (r === 'halfling' ? 'Halfling team: 100,000' : null),
  },
  {
    id: 'referee', name: 'Biased Referee: Dodgy League Rep', max: 1, blocked: anyone,
    cost: (r) => (has(r, 'Bribery and Corruption') ? 80_000 : 120_000),
    effect: 'After an opposing Foul, roll a D6: on 5+ the fouler is Sent-off. +1 when you Argue the Call (a natural 1 still fails).',
    note: (r) => (has(r, 'Bribery and Corruption') ? 'Bribery and Corruption: 80,000' : null),
  },
  { id: 'bugman', name: 'Infamous Coaching Staff: Josef Bugman', max: 1, cost: flat(100_000), blocked: anyone, effect: '+1 to recover KO\'d players; once per game, before the kick-off, set up D3 of your players again.' },
  { id: 'wizard', name: 'Wizard: Sports-Wizard', max: 1, cost: flat(150_000), blocked: anyone, effect: 'Once per game, at the end of a turn: Fireball (a square and its neighbours, 4+ to hit) or Zap! (turn a player into a Frog).' },
];

/** Most of one inducement a team may buy (Bribery and Corruption doubles the Bribes on the core list). */
export const inducementMax = (ind: Inducement, rosterId: string, rules: Ruleset) =>
  ind.id === 'bribes' && !isSevens(rules) && has(rosterId, 'Bribery and Corruption') ? 6 : ind.max;

export const isSevens = (rules: Ruleset) => rules.playersOnPitch === 7;
export const inducementList = (rules: Ruleset) => (isSevens(rules) ? SEVENS_INDUCEMENTS : CORE_INDUCEMENTS);
/** The Prayers to Nuffle table for this ruleset. */
export const prayersTable = (rules: Ruleset) => (isSevens(rules) ? PRAYERS_SEVENS : PRAYERS_CORE);

// ---------------------------------------------------------------- team value for the game

/** The Lineman position Journeymen come from (the 0-16 or 0-12 one). */
export function journeymanPosition(rosterId: string) {
  const roster = getRoster(rosterId);
  if (!roster) return null;
  // every roster has a Lineman-type position (checked by the tests)
  return roster.positions.filter(isLinemanType).sort((a, b) => b.max - a.max || a.cost - b.cost)[0];
}

/** Journeymen needed to have the players-on-pitch number available (Sevens: 7). */
export function journeymenNeeded(team: Team, rules: Ruleset): number {
  const available = activePlayers(team).filter((p) => !p.missNextGame).length;
  return Math.max(0, rules.playersOnPitch - available);
}

/** CTV for this game: missing players left out, Journeymen counted in (Low Cost Linemen count 0). */
export function gameCtv(team: Team, rules: Ruleset): { ctv: number; journeymen: number; journeymanCost: number } {
  const base = teamValue(team, rules).ctv;
  const journeymen = journeymenNeeded(team, rules);
  const pos = journeymanPosition(team.rosterId);
  const lowCost = specialRules(team.rosterId).includes('Low Cost Linemen');
  const journeymanCost = pos && !lowCost ? pos.cost : 0;
  return { ctv: base + journeymen * journeymanCost, journeymen, journeymanCost };
}

// ---------------------------------------------------------------- the game-night record

export interface GameNightSide {
  /** D3 rolled for the Fan Factor; the Fan Factor is this + Dedicated Fans. */
  fansRoll?: number;
  fanFactor?: number;
  /** Inducements bought: id -> count. */
  buys: Record<string, number>;
  /** Gold spent on inducements not on the list (Star Players, Mercenaries, house extras). */
  other?: number;
  /** Purchases locked in: Prayers and Desperate Measures are rolled. */
  ready?: boolean;
  prayers?: number[];
  measures?: number[];
}

export interface WeatherRoll { dice: [number, number]; total: number }
export interface KickoffRoll { dice: [number, number]; total: number; weather?: WeatherRoll }

export interface GameNight {
  weather?: WeatherRoll;
  kickoffs: KickoffRoll[];
  home: GameNightSide;
  away: GameNightSide;
}

export const emptyGameNight = (): GameNight => ({ kickoffs: [], home: { buys: {} }, away: { buys: {} } });
const other = (s: Side): Side => (s === 'home' ? 'away' : 'home');

export interface Ctx { home: Team; away: Team; rules: Ruleset }

/** What a side's inducements cost. */
export function purchaseCost(side: GameNightSide, rosterId: string, ruleset: Ruleset): number {
  let total = side.other ?? 0;
  for (const ind of inducementList(ruleset)) total += (side.buys[ind.id] ?? 0) * ind.cost(rosterId);
  return total;
}

export interface Budget {
  ctv: number;
  journeymen: number;
  /** Which team has the higher CTV (null when equal). */
  higher: Side | null;
  /** Petty cash: only the lower-CTV team gets any. */
  pettyCash: number;
  /** The most this team may add from its Treasury. */
  treasuryMax: number;
  /** What the chosen inducements cost, and how it is paid. */
  cost: number;
  fromPetty: number;
  fromTreasury: number;
  /** The most it could spend in total right now. */
  available: number;
}

/**
 * The petty cash rules (BB2025 League Play): the higher-CTV team may spend any amount of its Treasury first.
 * The lower team then gets petty cash equal to the CTV gap plus what the other team spent from its Treasury,
 * and may add at most 50,000 of its own. With equal CTVs neither team may spend its Treasury.
 */
export function budgets(gn: GameNight, ctx: Ctx): Record<Side, Budget> {
  const ctv = { home: gameCtv(ctx.home, ctx.rules), away: gameCtv(ctx.away, ctx.rules) };
  const higher: Side | null = ctv.home.ctv > ctv.away.ctv ? 'home' : ctv.away.ctv > ctv.home.ctv ? 'away' : null;
  const cost = { home: purchaseCost(gn.home, ctx.home.rosterId, ctx.rules), away: purchaseCost(gn.away, ctx.away.rosterId, ctx.rules) };
  const out = {} as Record<Side, Budget>;
  // the higher team pays everything from its treasury
  const order: Side[] = higher ? [higher, other(higher)] : ['home', 'away'];
  let higherSpent = 0;
  for (const s of order) {
    const team = ctx[s];
    const isLower = higher !== null && s !== higher;
    const pettyCash = isLower ? ctv[higher!].ctv - ctv[s].ctv + higherSpent : 0;
    const treasuryMax = higher === null ? 0 : s === higher ? team.treasury : Math.min(50_000, team.treasury);
    const fromPetty = Math.min(cost[s], pettyCash);
    const fromTreasury = cost[s] - fromPetty;
    if (s === higher) higherSpent = fromTreasury;
    out[s] = { ctv: ctv[s].ctv, journeymen: ctv[s].journeymen, higher, pettyCash, treasuryMax, cost: cost[s], fromPetty, fromTreasury, available: pettyCash + treasuryMax };
  }
  return out;
}

export function budgetErrors(gn: GameNight, ctx: Ctx): string[] {
  const errors: string[] = [];
  const b = budgets(gn, ctx);
  for (const s of ['home', 'away'] as const) {
    const team = ctx[s];
    const side = gn[s];
    for (const ind of inducementList(ctx.rules)) {
      const n = side.buys[ind.id] ?? 0;
      if (!n) continue;
      if (!Number.isInteger(n) || n < 0) errors.push(`${team.name}: invalid number of ${ind.name}.`);
      const max = inducementMax(ind, team.rosterId, ctx.rules);
      if (n > max) errors.push(`${team.name}: at most ${max} × ${ind.name}.`);
      const why = ind.blocked(team.rosterId);
      if (why) errors.push(`${team.name}: ${ind.name}: ${why}`);
    }
    for (const id of Object.keys(side.buys)) if (!inducementList(ctx.rules).some((i) => i.id === id)) errors.push(`${team.name}: unknown inducement "${id}".`);
    if (side.other != null && (side.other < 0 || side.other % 5_000 !== 0)) errors.push(`${team.name}: other inducements must be a whole number of 5,000s.`);
    if (b[s].fromTreasury > b[s].treasuryMax) {
      errors.push(b[s].higher === null && b[s].cost > 0
        ? `${team.name}: the teams' CTVs are equal, so neither may spend Treasury on inducements.`
        : `${team.name}: the inducements cost ${b[s].cost / 1000}k but only ${(b[s].pettyCash + b[s].treasuryMax) / 1000}k is available (${b[s].pettyCash / 1000}k petty cash + up to ${b[s].treasuryMax / 1000}k from the Treasury).`);
    }
  }
  return errors;
}

/** Roll `count` dice of `sides`, re-rolling duplicates (Prayers and Desperate Measures). */
export function rollUnique(count: number, sides: number, rng: () => number = Math.random): number[] {
  const out: number[] = [];
  const n = Math.min(count, sides);
  while (out.length < n) {
    const r = 1 + Math.floor(rng() * sides);
    if (!out.includes(r)) out.push(r);
  }
  return out;
}

const d = (sides: number, rng: () => number) => 1 + Math.floor(rng() * sides);
const roll2d6 = (rng: () => number): WeatherRoll => { const dice: [number, number] = [d(6, rng), d(6, rng)]; return { dice, total: dice[0] + dice[1] }; };

export type GameNightAction =
  | { type: 'weather' }
  | { type: 'kickoff' }
  | { type: 'fans'; side: Side }
  | { type: 'buy'; side: Side; buys: Record<string, number>; other?: number }
  | { type: 'ready'; side: Side }
  | { type: 'reset' };

export class GameNightError extends Error {}

/**
 * Apply one action. `may(side)` says whether the caller may act for that side; `admin` may reset.
 * Dice are rolled here (on the server), so nobody can roll again for a better result.
 */
export function applyGameNight(
  gn: GameNight, action: GameNightAction, ctx: Ctx,
  opts: { may: (s: Side) => boolean; admin: boolean; rng?: () => number },
): GameNight {
  const rng = opts.rng ?? Math.random;
  const next: GameNight = JSON.parse(JSON.stringify(gn));
  const sideOf = (a: { side?: unknown }): Side => {
    if (a.side !== 'home' && a.side !== 'away') throw new GameNightError('Pick a side.');
    if (!opts.may(a.side)) throw new GameNightError('That is the other coach\'s team.');
    return a.side;
  };
  switch (action?.type) {
    case 'weather':
      if (next.weather) throw new GameNightError('The weather has already been rolled. A "Changing Weather" kick-off re-rolls it.');
      next.weather = roll2d6(rng);
      return next;
    case 'kickoff': {
      if (!next.weather) throw new GameNightError('Roll the weather first.');
      const k: KickoffRoll = roll2d6(rng);
      if (k.total === 8) { k.weather = roll2d6(rng); next.weather = k.weather; }
      next.kickoffs.push(k);
      return next;
    }
    case 'fans': {
      const s = sideOf(action);
      if (next[s].fansRoll) throw new GameNightError('Fans already rolled.');
      next[s].fansRoll = d(3, rng);
      next[s].fanFactor = next[s].fansRoll + ctx[s].dedicatedFans;
      return next;
    }
    case 'buy': {
      const s = sideOf(action);
      if (next[s].ready) throw new GameNightError('Inducements are locked in.');
      const b = budgets(next, ctx);
      if (b[s].higher === s && next[other(s)].ready) throw new GameNightError('The other team has already locked in its inducements, which depend on what you spend.');
      const buys: Record<string, number> = {};
      for (const [k, v] of Object.entries(action.buys ?? {})) if (Number(v)) buys[k] = Math.trunc(Number(v));
      next[s].buys = buys;
      next[s].other = action.other ? Math.trunc(Number(action.other)) : undefined;
      const errors = budgetErrors(next, ctx).filter((e) => e.startsWith(`${ctx[s].name}:`));
      if (errors.length) throw new GameNightError(errors.join(' '));
      return next;
    }
    case 'ready': {
      const s = sideOf(action);
      if (next[s].ready) throw new GameNightError('Already locked in.');
      const b = budgets(next, ctx);
      if (b[s].higher && b[s].higher !== s && !next[b[s].higher].ready) {
        throw new GameNightError('The team with the higher CTV buys its inducements first; wait for them to lock in.');
      }
      const errors = budgetErrors(next, ctx).filter((e) => e.startsWith(`${ctx[s].name}:`));
      if (errors.length) throw new GameNightError(errors.join(' '));
      next[s].ready = true;
      next[s].prayers = rollUnique(next[s].buys.prayers ?? 0, prayersTable(ctx.rules).length, rng);
      next[s].measures = rollUnique(next[s].buys.measures ?? 0, 8, rng);
      return next;
    }
    case 'reset':
      if (!opts.admin) throw new GameNightError('Only the commissioner can start the pre-game again.');
      return emptyGameNight();
    default:
      throw new GameNightError('Unknown action.');
  }
}

/** Parse a stored record, tolerating anything missing. */
export function parseGameNight(raw: string | null | undefined): GameNight {
  if (!raw) return emptyGameNight();
  try {
    const g = JSON.parse(raw) as Partial<GameNight>;
    return {
      weather: g.weather, kickoffs: Array.isArray(g.kickoffs) ? g.kickoffs : [],
      home: { buys: {}, ...(g.home ?? {}) }, away: { buys: {}, ...(g.away ?? {}) },
    };
  } catch { return emptyGameNight(); }
}
