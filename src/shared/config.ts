/**
 * Rule constants for Blood Bowl Sevens (BB2025 / Season 3) league play.
 * Sources and confidence levels are listed in RULES.md. If your printed copy of
 * Spike! Journal 22 or a later FAQ says otherwise, change the number here.
 */
import type { StatKey } from './types.ts';

/** Sevens Team Draft List (Spike! Journal 22). */
export const TEAM_BUILDING = {
  budget: 600_000,
  minPlayers: 7,
  maxPlayers: 11,
  /** At most this many players WITHOUT the Lineman keyword. */
  maxNonLinemen: 4,
  /** Sevens: every team pays a flat price per team re-roll, at draft and later (no doubling). */
  rerollCost: 100_000,
  maxRerolls: 6,
  apothecaryCost: 80_000,
  assistantCoachCost: 20_000,
  maxAssistantCoaches: 3,
  cheerleaderCost: 20_000,
  maxCheerleaders: 3,
  dedicatedFansStart: 1,
  /** Sources conflict on buying extra fans at the draft; by default the draft starts at 1. */
  dedicatedFansMaxAtCreation: 1,
  dedicatedFansCost: 20_000,
  dedicatedFansMax: 5,
  /** One player must be named the team's Veteran (must have the Lineman keyword). */
  veteranRequired: true,
  /** Re-draft between seasons: 600k + treasury, capped. */
  redraftBase: 600_000,
  redraftCap: 750_000,
};

/** League-wide options the commissioner can change on the Commissioner page. */
export interface LeagueSettings {
  /**
   * 'sevens': official Sevens league advancement (no SPP; one skill per team per game).
   * 'spp': core BB2025 Star Player Points and advancement table (optional rule).
   */
  advancementMode: AdvancementMode;
  /** Sevens (per Spike! 22 summaries): players and staff cannot be fired. */
  allowFiring: boolean;
  /** Core post-game Expensive Mistakes step (unconfirmed for Sevens). */
  expensiveMistakes: boolean;
  /** Sevens "pro team offers" after advancement (unverified, see RULES.md). */
  proTeamOffers: boolean;
  leagueName: string;
}
export type AdvancementMode = 'spp' | 'sevens';

export const DEFAULT_LEAGUE_SETTINGS: LeagueSettings = {
  advancementMode: 'spp',
  allowFiring: true,
  expensiveMistakes: true,
  proTeamOffers: false,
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
  { code: 'AG', label: 'Neck Injury (-1 AG)', stat: 'AG' },
  { code: 'ST', label: 'Dislocated Shoulder (-1 ST)', stat: 'ST' },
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
  /** Winnings = (fan attendance / 2 + own TDs + 1 if you did not stall) x 10k. */
  winningsPerUnit: 10_000,
  /** Treasury (before this game's winnings) from which Expensive Mistakes is rolled. */
  expensiveMistakesThreshold: 100_000,
  mvpPerTeam: 1,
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
