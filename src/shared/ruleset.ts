/**
 * Rulesets: named combinations of team-building, progression, injury and post-game rules.
 * The commissioner creates them (from a preset), teams are built under one, and competitions
 * only accept teams with the same ruleset. Every number here is editable in the app.
 */

export type Progression = 'spp' | 'sevens' | 'none';
export type InjuryModel = 'sevens' | 'core';
export type RerollPricing = 'flat' | 'roster';
export type PresetId = 'sevens-official' | 'sevens-spp' | 'classic-bb2025';

export interface SppAwards { td: number; cas: number; cmp: number; int: number; ttm: number; mvp: number }

export interface RulesetData {
  name: string;
  description: string;
  /** Preset this ruleset started from (informational). */
  base: PresetId;
  /** Players on the pitch: 7 (Sevens) or 11. Used for journeymen hints. */
  playersOnPitch: number;

  // ---- team building
  budget: number;
  minPlayers: number;
  maxPlayers: number;
  /** At most this many players without the Lineman keyword (null = no limit). */
  maxNonLinemen: number | null;
  /** Apply roster-wide Big Guy limits (e.g. Chaos Chosen 0-1 Big Guy). */
  bigGuyLimits: boolean;
  /** One Lineman must be named team Veteran (Sevens). */
  veteranRequired: boolean;
  /** Team types allowed (empty = all). */
  allowedRosters: string[];
  rerollPricing: RerollPricing;
  /** Price of a re-roll when pricing is flat. */
  rerollFlatCost: number;
  /** Re-rolls bought after the draft cost double (core rules). */
  rerollDoubleAfterDraft: boolean;
  maxRerolls: number;
  apothecaryCost: number;
  assistantCoachCost: number;
  maxAssistantCoaches: number;
  cheerleaderCost: number;
  maxCheerleaders: number;
  dedicatedFansStart: number;
  dedicatedFansMaxAtCreation: number;
  dedicatedFansCost: number;
  dedicatedFansMax: number;
  /** Re-draft budget between seasons = base + treasury + season bonuses, capped (null = no cap). */
  redraftBase: number;
  redraftCap: number | null;
  /** Re-draft bonus for each game played / won / drawn last season (core: 20k / 20k / 10k; Sevens: 0 / 10k / 0). */
  redraftPerGame: number;
  redraftPerWin: number;
  redraftPerDraw: number;
  /** Agent's fee to re-hire a player at re-draft, per season they have already played for the team. */
  agentFee: number;

  // ---- progression
  progression: Progression;
  sppAwards: SppAwards;
  maxAdvancements: number;
  /** Skills that can never be gained (Sevens: Leader and Pro). */
  bannedSkills: string[];
  /** Sevens progression: pro-team offers after advancement. */
  proTeamOffers: boolean;

  // ---- games and post-game
  injuries: InjuryModel;
  allowFiring: boolean;
  expensiveMistakes: boolean;
  dedicatedFansChange: boolean;
  /** Winnings are multiplied by this (10k in the core rules). */
  winningsPerUnit: number;
  /** Friendlies run the full post-game sequence. Off: as BB2025 League Play, friendlies leave the teams unchanged. */
  friendliesCount: boolean;
}

export interface Ruleset extends RulesetData { id: number }

const SEVENS_BUILDING = {
  playersOnPitch: 7,
  budget: 600_000,
  minPlayers: 7,
  maxPlayers: 11,
  maxNonLinemen: 4,
  bigGuyLimits: true,
  veteranRequired: true,
  allowedRosters: [] as string[],
  rerollPricing: 'flat' as RerollPricing,
  rerollFlatCost: 100_000,
  rerollDoubleAfterDraft: false,
  maxRerolls: 6,
  apothecaryCost: 80_000,
  assistantCoachCost: 20_000,
  maxAssistantCoaches: 3,
  cheerleaderCost: 20_000,
  maxCheerleaders: 3,
  dedicatedFansStart: 1,
  // Spike! 22: "may improve the Dedicated Fans Characteristic by 1, at a cost of 20,000"
  dedicatedFansMaxAtCreation: 2,
  dedicatedFansCost: 20_000,
  dedicatedFansMax: 5,
  // Spike! 22: 600k + Treasury + 10k per fixture won last season, never more than 750k
  redraftBase: 600_000,
  redraftCap: 750_000 as number | null,
  redraftPerGame: 0,
  redraftPerWin: 10_000,
  redraftPerDraw: 0,
  agentFee: 20_000,
};

const CORE_SPP: SppAwards = { td: 3, cas: 2, cmp: 1, int: 2, ttm: 1, mvp: 4 };

export const PRESETS: Record<PresetId, RulesetData> = {
  'sevens-official': {
    name: 'Official Sevens',
    description: 'Blood Bowl Sevens league rules from Spike! Journal 22: 600k draft, no SPP — one skill per team after each game, simplified injuries.',
    base: 'sevens-official',
    ...SEVENS_BUILDING,
    progression: 'sevens',
    sppAwards: { ...CORE_SPP },
    maxAdvancements: 6,
    bannedSkills: ['Leader', 'Pro'],
    proTeamOffers: true,
    injuries: 'sevens',
    allowFiring: false,
    // Spike! 22 keeps the core league rules except where it says otherwise, and it does not change this one.
    expensiveMistakes: true,
    dedicatedFansChange: true,
    winningsPerUnit: 10_000,
    friendliesCount: true,
  },
  'sevens-spp': {
    name: 'Sevens + BB2025 progression',
    description: 'Sevens team building with the core BB2025 Star Player Points, advancement table and casualty table layered on top. A house variant: unlike official Sevens, players and staff can be released.',
    base: 'sevens-spp',
    ...SEVENS_BUILDING,
    progression: 'spp',
    sppAwards: { ...CORE_SPP },
    maxAdvancements: 6,
    bannedSkills: [],
    proTeamOffers: false,
    injuries: 'core',
    allowFiring: true,
    expensiveMistakes: true,
    dedicatedFansChange: true,
    winningsPerUnit: 10_000,
    friendliesCount: true,
  },
  'classic-bb2025': {
    name: 'Classic BB2025 (11s)',
    description: 'Eleven-a-side league play: 1,000k draft, 11–16 players, roster-priced re-rolls that double after the draft, SPP advancement.',
    base: 'classic-bb2025',
    playersOnPitch: 11,
    budget: 1_000_000,
    minPlayers: 11,
    maxPlayers: 16,
    maxNonLinemen: null,
    bigGuyLimits: true,
    veteranRequired: false,
    allowedRosters: [],
    rerollPricing: 'roster',
    rerollFlatCost: 100_000,
    rerollDoubleAfterDraft: true,
    maxRerolls: 8,
    apothecaryCost: 50_000,
    assistantCoachCost: 10_000,
    maxAssistantCoaches: 6,
    cheerleaderCost: 10_000,
    maxCheerleaders: 6,
    dedicatedFansStart: 1,
    dedicatedFansMaxAtCreation: 3,
    dedicatedFansCost: 5_000,
    dedicatedFansMax: 7,
    redraftBase: 1_000_000,
    redraftCap: 1_300_000,
    redraftPerGame: 20_000,
    redraftPerWin: 20_000,
    redraftPerDraw: 10_000,
    agentFee: 20_000,
    progression: 'spp',
    sppAwards: { ...CORE_SPP },
    maxAdvancements: 6,
    bannedSkills: [],
    proTeamOffers: false,
    injuries: 'core',
    allowFiring: true,
    expensiveMistakes: true,
    dedicatedFansChange: true,
    winningsPerUnit: 10_000,
    friendliesCount: false, // BB2025: a friendly gives no SPP, League Points or winnings
  },
};

export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];

/** Ruleset used when no id is known (tests, legacy data). */
export const DEFAULT_RULESET: Ruleset = { id: 0, ...PRESETS['sevens-spp'] };

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/**
 * Coerce untrusted input into a valid ruleset, filling gaps from the base preset.
 * Returns the cleaned data plus a list of problems that make it unusable.
 */
export function sanitizeRuleset(input: Partial<RulesetData> | undefined, fallback?: RulesetData): { data: RulesetData; errors: string[] } {
  const src = (input ?? {}) as Record<string, unknown>;
  const base = fallback ?? PRESETS[pick(src.base, PRESET_IDS, 'sevens-spp')];
  const M = 10_000_000;
  const errors: string[] = [];
  const name = String(src.name ?? base.name).trim().slice(0, 60);
  if (!name) errors.push('Give the ruleset a name.');
  const awards = (src.sppAwards ?? {}) as Record<string, unknown>;
  const data: RulesetData = {
    name,
    description: String(src.description ?? base.description).slice(0, 1000),
    base: pick(src.base, PRESET_IDS, base.base),
    playersOnPitch: int(src.playersOnPitch, 3, 11, base.playersOnPitch),
    budget: int(src.budget, 0, M, base.budget),
    minPlayers: int(src.minPlayers, 1, 30, base.minPlayers),
    maxPlayers: int(src.maxPlayers, 1, 30, base.maxPlayers),
    maxNonLinemen: src.maxNonLinemen === null || src.maxNonLinemen === '' ? null : int(src.maxNonLinemen ?? base.maxNonLinemen, 0, 30, base.maxNonLinemen ?? 0),
    bigGuyLimits: bool(src.bigGuyLimits, base.bigGuyLimits),
    veteranRequired: bool(src.veteranRequired, base.veteranRequired),
    allowedRosters: Array.isArray(src.allowedRosters) ? src.allowedRosters.map(String).slice(0, 64) : base.allowedRosters,
    rerollPricing: pick(src.rerollPricing, ['flat', 'roster'] as const, base.rerollPricing),
    rerollFlatCost: int(src.rerollFlatCost, 0, M, base.rerollFlatCost),
    rerollDoubleAfterDraft: bool(src.rerollDoubleAfterDraft, base.rerollDoubleAfterDraft),
    maxRerolls: int(src.maxRerolls, 0, 20, base.maxRerolls),
    apothecaryCost: int(src.apothecaryCost, 0, M, base.apothecaryCost),
    assistantCoachCost: int(src.assistantCoachCost, 0, M, base.assistantCoachCost),
    maxAssistantCoaches: int(src.maxAssistantCoaches, 0, 20, base.maxAssistantCoaches),
    cheerleaderCost: int(src.cheerleaderCost, 0, M, base.cheerleaderCost),
    maxCheerleaders: int(src.maxCheerleaders, 0, 20, base.maxCheerleaders),
    dedicatedFansStart: int(src.dedicatedFansStart, 0, 20, base.dedicatedFansStart),
    dedicatedFansMaxAtCreation: int(src.dedicatedFansMaxAtCreation, 0, 20, base.dedicatedFansMaxAtCreation),
    dedicatedFansCost: int(src.dedicatedFansCost, 0, M, base.dedicatedFansCost),
    dedicatedFansMax: int(src.dedicatedFansMax, 0, 20, base.dedicatedFansMax),
    redraftBase: int(src.redraftBase, 0, M, base.redraftBase),
    redraftCap: src.redraftCap === null || src.redraftCap === '' ? null : int(src.redraftCap ?? base.redraftCap, 0, M, base.redraftCap ?? 0),
    redraftPerGame: int(src.redraftPerGame, 0, M, base.redraftPerGame),
    redraftPerWin: int(src.redraftPerWin, 0, M, base.redraftPerWin),
    redraftPerDraw: int(src.redraftPerDraw, 0, M, base.redraftPerDraw),
    agentFee: int(src.agentFee, 0, M, base.agentFee),
    progression: pick(src.progression, ['spp', 'sevens', 'none'] as const, base.progression),
    sppAwards: {
      td: int(awards.td, 0, 20, base.sppAwards.td),
      cas: int(awards.cas, 0, 20, base.sppAwards.cas),
      cmp: int(awards.cmp, 0, 20, base.sppAwards.cmp),
      int: int(awards.int, 0, 20, base.sppAwards.int),
      ttm: int(awards.ttm, 0, 20, base.sppAwards.ttm),
      mvp: int(awards.mvp, 0, 20, base.sppAwards.mvp),
    },
    maxAdvancements: int(src.maxAdvancements, 0, 6, base.maxAdvancements),
    bannedSkills: Array.isArray(src.bannedSkills) ? src.bannedSkills.map(String).slice(0, 100) : base.bannedSkills,
    proTeamOffers: bool(src.proTeamOffers, base.proTeamOffers),
    injuries: pick(src.injuries, ['sevens', 'core'] as const, base.injuries),
    allowFiring: bool(src.allowFiring, base.allowFiring),
    expensiveMistakes: bool(src.expensiveMistakes, base.expensiveMistakes),
    dedicatedFansChange: bool(src.dedicatedFansChange, base.dedicatedFansChange),
    winningsPerUnit: int(src.winningsPerUnit, 0, 1_000_000, base.winningsPerUnit),
    friendliesCount: bool(src.friendliesCount, base.friendliesCount ?? true),
  };
  if (data.minPlayers > data.maxPlayers) errors.push('Minimum players cannot be above the maximum.');
  if (data.dedicatedFansStart < 1) errors.push('Dedicated Fans must start at 1 or more.');
  if (data.dedicatedFansMaxAtCreation < data.dedicatedFansStart) errors.push('Dedicated Fans at creation cannot be below the starting value.');
  if (data.dedicatedFansMax < data.dedicatedFansMaxAtCreation) errors.push('Dedicated Fans maximum cannot be below the creation maximum.');
  return { data, errors };
}

/** One-line summary used on cards and badges. */
export function rulesetSummary(r: RulesetData): string[] {
  const k = (n: number) => `${n / 1000}k`;
  return [
    `${k(r.budget)} draft`,
    `${r.minPlayers}–${r.maxPlayers} players`,
    r.maxNonLinemen != null ? `≤${r.maxNonLinemen} non-Linemen` : 'no positional cap',
    r.progression === 'spp' ? 'SPP advancement' : r.progression === 'sevens' ? 'Sevens advancement' : 'no advancement',
    r.injuries === 'sevens' ? 'Sevens injuries' : 'core casualty table',
  ];
}
