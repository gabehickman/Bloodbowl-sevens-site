/**
 * Rule constants for Blood Bowl Sevens (BB2025 / Season 3) league play.
 * Sources and confidence levels are listed in RULES.md. If your printed copy of
 * Spike! Journal 22 or a later FAQ says otherwise, change the number here.
 */
import type { StatKey } from './types.ts';

/** Site-wide settings. Game rules live in rulesets (see ruleset.ts). */
export interface LeagueSettings {
  leagueName: string;
}

export const DEFAULT_LEAGUE_SETTINGS: LeagueSettings = {
  leagueName: 'Sevens League',
};

// ------------------------------------------------------------------ SPP mode (core BB2025)

export const SPP_AWARDS = { td: 3, cas: 2, cmp: 1, int: 2, ttm: 1, mvp: 4 };

/** SPP costs indexed by advancements already taken (0..5). */
export const ADVANCEMENT_COSTS: { title: string; randomPrimary: number; chosenPrimary: number; chosenSecondary: number; characteristic: number }[] = [
  { title: 'Experienced', randomPrimary: 3, chosenPrimary: 6, chosenSecondary: 10, characteristic: 14 },
  { title: 'Veteran', randomPrimary: 4, chosenPrimary: 8, chosenSecondary: 12, characteristic: 16 },
  { title: 'Emerging Star', randomPrimary: 6, chosenPrimary: 12, chosenSecondary: 16, characteristic: 20 },
  { title: 'Star', randomPrimary: 8, chosenPrimary: 16, chosenSecondary: 20, characteristic: 24 },
  { title: 'Superstar', randomPrimary: 10, chosenPrimary: 20, chosenSecondary: 24, characteristic: 28 },
  { title: 'Legend', randomPrimary: 15, chosenPrimary: 30, chosenSecondary: 34, characteristic: 38 },
];
export const MAX_ADVANCEMENTS = ADVANCEMENT_COSTS.length;

export const VALUE_INCREASE = {
  primary: 20_000,
  secondary: 40_000,
  eliteSurcharge: 10_000,
  eliteSkills: ['Block', 'Dodge', 'Guard', 'Mighty Blow'],
  stat: { MA: 20_000, ST: 60_000, AG: 30_000, PA: 20_000, AV: 10_000 } as Record<StatKey, number>,
};

/** D8 characteristic improvement table: which stats may be chosen for each roll. */
export const CHARACTERISTIC_TABLE: Record<number, StatKey[]> = {
  1: ['AV'],
  2: ['AV', 'PA'],
  3: ['AV', 'MA', 'PA'],
  4: ['AV', 'MA', 'PA'],
  5: ['MA', 'PA'],
  6: ['AG', 'MA'],
  7: ['ST', 'AG'],
  8: ['MA', 'ST', 'AG', 'PA', 'AV'],
};

/** Characteristic hard limits (AG/PA/AV are target numbers: AG 1 means 1+). */
export const STAT_LIMITS = { MA: { max: 9 }, ST: { max: 8 }, AG: { best: 1 }, PA: { best: 1 }, AV: { max: 11 } };
export const MAX_STAT_INCREASES = 2;

export const LASTING_INJURIES: { code: string; label: string; stat: StatKey }[] = [
  { code: 'AV', label: 'Head Injury (-1 AV)', stat: 'AV' },
  { code: 'MA', label: 'Smashed Knee (-1 MA)', stat: 'MA' },
  { code: 'PA', label: 'Broken Arm (-1 PA)', stat: 'PA' },
  { code: 'AG', label: 'Dislocated Hip (-1 AG)', stat: 'AG' },
  { code: 'ST', label: 'Broken Shoulder (-1 ST)', stat: 'ST' },
];

// ------------------------------------------------------------------ Sevens advancement mode

export const SEVENS_ADVANCEMENT = {
  /** Skills that can never be gained through Sevens advancement. */
  banned: ['Leader', 'Pro'],
  /** Value increase: first skill a player gains / later skills (unverified figures). */
  value: { primary: [10_000, 20_000], secondary: [20_000, 30_000] },
  /** Pro team offer: keeping the player costs its current value and adds this much value. */
  proOfferValueIncrease: 15_000,
};

// ------------------------------------------------------------------ post-game

export const POSTGAME = {
  /** Treasury at the Expensive Mistakes step (after winnings and any hiring) from which a roll is needed. */
  expensiveMistakesThreshold: 100_000,
  mvpPerTeam: 1,
  /** A team whose opponent conceded may name this many MVPs (the conceding team names none). */
  mvpAfterConcession: 2,
  /** A conceding team's players with this many advancements or more roll to quit (D6, 1-3 quits). */
  concessionQuitAdvancements: 3,
  concessionQuitOn: 3,
};

export type MistakeResult = 'Crisis Averted' | 'Minor Incident' | 'Major Incident' | 'Catastrophe';
const CA: MistakeResult = 'Crisis Averted', MI: MistakeResult = 'Minor Incident', MJ: MistakeResult = 'Major Incident', CT: MistakeResult = 'Catastrophe';
/** Expensive Mistakes: rows by treasury band (100k steps from 100k), columns D6 1..6. */
export const EXPENSIVE_MISTAKES: { from: number; results: MistakeResult[] }[] = [
  { from: 100_000, results: [MI, CA, CA, CA, CA, CA] },
  { from: 200_000, results: [MI, MI, CA, CA, CA, CA] },
  { from: 300_000, results: [MJ, MI, MI, CA, CA, CA] },
  { from: 400_000, results: [MJ, MJ, MI, MI, CA, CA] },
  { from: 500_000, results: [CT, MJ, MJ, MI, MI, CA] },
  { from: 600_000, results: [CT, CT, MJ, MJ, MI, MI] },
];

export function expensiveMistake(treasury: number, d6: number): MistakeResult {
  const row = [...EXPENSIVE_MISTAKES].reverse().find((r) => treasury >= r.from);
  if (!row) return CA;
  return row.results[d6 - 1];
}

/** The kinds of email a coach can switch on or off on their Account page. */
export const EMAIL_KINDS = {
  results: { label: 'Match results', help: 'A result is waiting for you to confirm, or a result of yours was confirmed, rejected or reverted.', adminOnly: false },
  fixtures: { label: 'Fixtures', help: 'A competition you are in starts or moves to the next round, someone arranges a match with you, or a competition finishes.', adminOnly: false },
  reminders: { label: 'Play-by reminders', help: 'A reminder two days before a round must be played, if you still have a game in it.', adminOnly: false },
  backups: { label: 'Weekly backup', help: 'A copy of the whole league once a week, as an attachment (commissioners only).', adminOnly: true },
} as const;
export type EmailKind = keyof typeof EMAIL_KINDS;
/** What the league's Discord channel can be told about (the commissioner picks). */
export const DISCORD_KINDS = {
  results: { label: 'Match results', help: 'A result is entered (the opponent is pinged to confirm it), confirmed, rejected or reverted.' },
  fixtures: { label: 'Fixtures', help: 'A competition starts or draws its next round, a friendly is arranged, or a competition finishes.' },
  reminders: { label: 'Play-by reminders', help: 'Two days before a round must be played, the games still unplayed (their coaches are pinged).' },
} as const;
export type DiscordKind = keyof typeof DISCORD_KINDS;
export const DEFAULT_DISCORD_EVENTS: Record<DiscordKind, boolean> = { results: true, fixtures: true, reminders: true };
export const DEFAULT_EMAIL_PREFS: Record<EmailKind, boolean> = { results: true, fixtures: true, reminders: true, backups: true };
