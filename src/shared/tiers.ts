/**
 * The league's tier lists: one for Sevens, one for eleven-a-side. They start as the official GW
 * lists and the commissioner can move team types between tiers, rename tiers, add or remove them,
 * and give home-brew team types a tier. Competitions can then take only some tiers, and cap
 * Team Value per tier.
 */
import { ROSTERS, allRosters, getRoster } from './rules.ts';
import type { RulesetData } from './ruleset.ts';
import type { CompetitionSettings } from './competition.ts';

export type TierFormat = 'sevens' | 'elevens';
export const TIER_FORMATS: TierFormat[] = ['sevens', 'elevens'];
export const TIER_FORMAT_LABEL: Record<TierFormat, string> = { sevens: 'Sevens', elevens: 'Elevens' };
export const MAX_TIERS = 8;

export interface TierList {
  /** Tier names, in order: tier 1 is names[0]. */
  names: string[];
  /** Changes from the official list: team type id → tier number, or null for no tier. */
  of: Record<string, number | null>;
}
export type TierLists = Record<TierFormat, TierList>;

const defaultNames = () => ['Tier 1', 'Tier 2', 'Tier 3', 'Tier 4'];
export const DEFAULT_TIER_LISTS = (): TierLists => ({ sevens: { names: defaultNames(), of: {} }, elevens: { names: defaultNames(), of: {} } });

/** The tier list a ruleset uses: Sevens for seven players on the pitch, otherwise Elevens. */
export const tierFormat = (rules: Pick<RulesetData, 'playersOnPitch'>): TierFormat => (rules.playersOnPitch <= 7 ? 'sevens' : 'elevens');

/** The tier GW gives a team type (none for home-brew and for teams not on a list yet). */
export function officialTier(format: TierFormat, rosterId: string): number | null {
  const r = ROSTERS.find((x) => x.id === rosterId);
  return (format === 'sevens' ? r?.sevensTier : r?.tier) ?? null;
}

function cleanList(raw: unknown): TierList {
  const v = (raw && typeof raw === 'object' ? raw : {}) as { names?: unknown; of?: unknown };
  const names = Array.isArray(v.names)
    ? v.names.slice(0, MAX_TIERS).map((n, i) => (typeof n === 'string' && n.trim() ? n.trim().slice(0, 30) : `Tier ${i + 1}`))
    : [];
  const list: TierList = { names: names.length ? names : defaultNames(), of: {} };
  if (v.of && typeof v.of === 'object') {
    for (const [id, t] of Object.entries(v.of as Record<string, unknown>).slice(0, 300)) {
      if (!/^[a-z0-9-]{1,60}$/.test(id)) continue;
      if (t === null) list.of[id] = null;
      else if (typeof t === 'number' && Number.isInteger(t) && t >= 1 && t <= list.names.length) list.of[id] = t;
    }
  }
  return list;
}

export function cleanTierLists(raw: unknown): TierLists {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { sevens: cleanList(v.sevens), elevens: cleanList(v.elevens) };
}

// The lists in force, set by the server at start-up and after a change, and by the client after login.
let current: TierLists = DEFAULT_TIER_LISTS();
export function setTierLists(lists: TierLists) { current = cleanTierLists(lists); }
export const tierLists = (): TierLists => current;

/** A team type's tier on the league's list (null = no tier). */
export function tierOf(format: TierFormat, rosterId: string, lists: TierLists = current): number | null {
  const list = lists[format];
  const t = rosterId in list.of ? list.of[rosterId] : officialTier(format, rosterId);
  return t != null && t <= list.names.length ? t : null;
}

export const tierName = (format: TierFormat, tier: number | null, lists: TierLists = current) =>
  tier == null ? 'No tier' : lists[format].names[tier - 1] ?? `Tier ${tier}`;

/** Every team type on a list, grouped by tier: index 0 holds the team types with no tier. */
export function tierGroups(format: TierFormat, lists: TierLists = current) {
  const groups: { tier: number | null; name: string; rosterIds: string[] }[] = [
    ...lists[format].names.map((name, i) => ({ tier: i + 1 as number | null, name, rosterIds: [] as string[] })),
    { tier: null, name: 'No tier', rosterIds: [] },
  ];
  for (const r of allRosters()) {
    const t = tierOf(format, r.id, lists);
    groups[t == null ? groups.length - 1 : t - 1].rosterIds.push(r.id);
  }
  return groups;
}

/** The parts of competition settings that decide which teams may enter. */
export type EntryLimits = Pick<CompetitionSettings, 'allowedRosters' | 'maxTeamValue' | 'minTeamValue' | 'allowedTiers' | 'tierMaxTeamValue'>;

const k = (n: number) => `${(n / 1000).toLocaleString('en')}k`;

/** The Team Value cap a team type faces: its tier's own cap, or the competition's (0 = none). */
export function capFor(limits: EntryLimits, tier: number | null): number {
  return (tier != null && limits.tierMaxTeamValue[tier]) || limits.maxTeamValue;
}

/** Before a game (when the competition checks it): the team's Team Value against its cap, nothing else. */
export function kickoffTvRefusal(limits: EntryLimits, rules: Pick<RulesetData, 'playersOnPitch'>, rosterId: string, tv: number, lists: TierLists = current): string | null {
  const cap = capFor(limits, tierOf(tierFormat(rules), rosterId, lists));
  return cap && tv > cap ? `Team Value ${k(tv)} is over this competition's cap of ${k(cap)}` : null;
}

/** Whether a tier may enter (tier 0 in the allowed list stands for "no tier"). */
export const tierAllowed = (limits: Pick<EntryLimits, 'allowedTiers'>, tier: number | null) =>
  !limits.allowedTiers.length || limits.allowedTiers.includes(tier ?? 0);

/** Short description of the tiers a competition takes, e.g. "Tier 2, Tier 3". */
export function allowedTiersText(format: TierFormat, allowed: number[], lists: TierLists = current) {
  return [...allowed].sort((a, b) => (a || 99) - (b || 99)).map((t) => tierName(format, t || null, lists)).join(', ');
}

/** Why a team may not enter a competition, or null if it may. */
export function entryRefusal(limits: EntryLimits, rules: Pick<RulesetData, 'playersOnPitch'>, rosterId: string, tv: number, lists: TierLists = current): string | null {
  if (limits.allowedRosters.length && !limits.allowedRosters.includes(rosterId)) return 'That team type is not allowed in this competition.';
  const format = tierFormat(rules);
  const tier = tierOf(format, rosterId, lists);
  if (!tierAllowed(limits, tier)) {
    const name = getRoster(rosterId)?.name ?? 'That team type';
    return `${name} is ${tier == null ? 'not on' : `${tierName(format, tier, lists)} on`} the league's ${TIER_FORMAT_LABEL[format]} tier list; this competition takes ${allowedTiersText(format, limits.allowedTiers, lists)} only.`;
  }
  if (limits.minTeamValue && tv < limits.minTeamValue) return `Team Value ${k(tv)} is below this competition's minimum of ${k(limits.minTeamValue)}.`;
  const cap = capFor(limits, tier);
  if (cap && tv > cap) {
    return tier != null && limits.tierMaxTeamValue[tier]
      ? `Team Value ${k(tv)} exceeds the ${k(cap)} cap for ${tierName(format, tier, lists)} teams.`
      : `Team Value ${k(tv)} exceeds the cap of ${k(cap)}.`;
  }
  return null;
}
