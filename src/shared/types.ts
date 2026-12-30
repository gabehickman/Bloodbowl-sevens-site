import type { CrestDesign } from './crest.ts';

export type SkillCat = string; // 'G' | 'A' | 'S' | 'P' | 'M' | 'D' ... (see rules data)
export type StatKey = 'MA' | 'ST' | 'AG' | 'PA' | 'AV';
export const STATS: StatKey[] = ['MA', 'ST', 'AG', 'PA', 'AV'];

export interface Position {
  id: string;
  name: string;
  max: number;
  cost: number;
  ma: number;
  st: number;
  ag: number;
  pa: number | null;
  av: number;
  skills: string[];
  primary: SkillCat[];
  secondary: SkillCat[];
  keywords?: string[];
  bigGuy?: boolean;
  /** Sevens-specific max if it differs from the standard roster. */
  sevensMax?: number;
  /** Home-brew and mixed rosters: the official team a position was copied from (for names and reference). */
  origin?: string;
  note?: string;
}

export interface TeamRoster {
  id: string;
  name: string;
  tier?: number | null;
  sevensTier?: number | null;
  leagues: string[];
  specialRules: string[];
  rerollCost: number;
  apothecary: boolean;
  positions: Position[];
  /** Shared limit on Big Guys across all Big Guy positionals (e.g. Chaos Chosen 0-1). */
  bigGuyLimit?: number;
  notes?: string;
  /** Set on home-brew and mixed rosters. */
  custom?: { ownerId: number; ownerName: string; status: 'pending' | 'approved' | 'rejected'; reviewNote: string };
}

export interface SkillDef {
  name: string;
  category: SkillCat;
  elite?: boolean;
  summary: string;
  notes?: string;
}

export type Advancement =
  | { kind: 'skill'; skill: string; category: SkillCat; source: 'primary' | 'secondary'; method: 'random' | 'chosen'; spp: number; value: number }
  | { kind: 'stat'; stat: StatKey; spp: number; value: number; roll?: number };

export interface LastingInjury {
  /** 'stat' reduces a characteristic; 'niggling' is a niggling injury; 'other' is free text. */
  kind: 'stat' | 'niggling' | 'other';
  stat?: StatKey;
  label: string;
  matchId?: number;
}

export interface CareerStats {
  games: number;
  td: number;
  cas: number;
  cmp: number;
  int: number;
  def: number;
  ttm: number;
  mvp: number;
  kills: number;
}

export type PlayerStatus = 'active' | 'dead' | 'retired';

export interface Player {
  /** Internal id: everything (match reports, the pitch, history) links to the player by this, never by name or number. */
  id: string;
  /** Shirt number: one or two digits, so "0" and "00" are different numbers. Unique within the team's active players. */
  number: string;
  name: string;
  positionId: string;
  sppEarned: number;
  sppSpent: number;
  advancements: Advancement[];
  injuries: LastingInjury[];
  missNextGame: boolean;
  status: PlayerStatus;
  career: CareerStats;
  journeyman?: boolean;
  /** Temporarily Retiring (BB2025): sits out the rest of the season after a Lasting Injury. */
  tempRetired?: boolean;
  /** Hatred (X) keywords gained through Getting Even. */
  hatred?: string[];
  /** Getting Even rolled a 4+: the coach picks a keyword of the player who caused the Casualty. */
  pendingHatred?: boolean;
  /** Cost paid when hired (base cost of the positional). */
  hiredCost: number;
  /** Extra value (e.g. kept after a pro-team offer in Sevens advancement). */
  valueBonus?: number;
  /** Characteristic roll waiting for a choice (SPP mode). */
  pendingCharacteristic?: { roll: number; options: StatKey[]; spp: number };
  /** Random Primary skill (SPP mode): two skills were rolled, the coach keeps one. */
  pendingRandomSkill?: { options: string[]; spp: number };
  /** Season the player joined the team (for the agent's fee at re-draft). */
  joinedSeason?: number;
}

/** Sevens advancement earned after a game (one skill per team per game). */
export interface SevensToken {
  matchId: number;
  /** Players eligible: played the game and did not end it as a Casualty. */
  eligible: string[];
  /** Secondary route: the randomly selected player, then the two rolled options. */
  secondaryPlayerId?: string;
  secondaryCategory?: string;
  secondaryOptions?: string[];
}

export interface ProOffer { playerId: string; cost: number }

export interface Team {
  name: string;
  rosterId: string;
  treasury: number;
  rerolls: number;
  apothecary: boolean;
  assistantCoaches: number;
  cheerleaders: number;
  dedicatedFans: number;
  players: Player[];
  record: { w: number; d: number; l: number };
  /** The part of `record` from friendlies this season: no re-draft bonus for those (only League Fixtures count). */
  friendlyRecord?: { w: number; d: number; l: number };
  /** Bumped every time a player is hired, used to build unique ids. */
  seq: number;
  notes?: string;
  /** Player id of the team's Veteran (Sevens). */
  veteranId?: string;
  /** Unspent Sevens advancements. */
  sevensTokens?: SevensToken[];
  /** Pro-team offers waiting for a keep/release decision. */
  proOffers?: ProOffer[];
  /** Number of re-drafts (seasons) completed. */
  season?: number;
  /** Ruleset the team was built under (fixed for the team's life). */
  rulesetId?: number;
  /** Team colours for the crest and roster sheet. */
  colors?: { primary: string; secondary: string };
  /** A crest the coach designed (an uploaded team picture still takes its place). */
  crest?: CrestDesign;
  /** Season whose off-season rolls (Emergency Call-ups, injury recovery) have been made. */
  offseasonRolled?: number;
}

export const emptyCareer = (): CareerStats => ({ games: 0, td: 0, cas: 0, cmp: 0, int: 0, def: 0, ttm: 0, mvp: 0, kills: 0 });
