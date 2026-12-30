/** Team building, validation, team value and between-game team management. */
import {
  ADVANCEMENT_COSTS, CHARACTERISTIC_TABLE, MAX_ADVANCEMENTS, MAX_STAT_INCREASES, SEVENS_ADVANCEMENT,
  STAT_LIMITS, VALUE_INCREASE,
} from './config.ts';
import { DEFAULT_RULESET, type Ruleset } from './ruleset.ts';
import { cleanCrest } from './crest.ts';
import type { PitchProfile } from './pitchRules.ts';
import { baseSkillName, categoryName, getPosition, getRoster, SKILLS } from './rules.ts';
import { emptyCareer, STATS, type Advancement, type Player, type Position, type SkillDef, type StatKey, type Team, type TeamRoster } from './types.ts';
import { SHIRT_NUMBER, compareNumbers, shirtNumber } from './numbers.ts';
export { SHIRT_NUMBER, compareNumbers, shirtNumber };

export class RuleError extends Error {
  constructor(message: string, public details: string[] = []) {
    super(message);
  }
}

// ---------------------------------------------------------------- helpers

/** Sevens counts players with the Lineman keyword as linemen (fallback: 0-12/0-16 positionals). */
export const isLinemanType = (p: Position) => (p.keywords?.length ? p.keywords.includes('Lineman') : p.max >= 12);

/** Effective positional limit: the roster's quantity limit, capped by the ruleset's roster size. */
export function positionMax(p: Position, rules: Ruleset = DEFAULT_RULESET): number {
  const limit = rules.maxPlayers <= 11 ? (p.sevensMax ?? p.max) : p.max;
  return Math.min(limit, rules.maxPlayers);
}
/** @deprecated use positionMax */
export const sevensMax = (p: Position) => positionMax(p);

/** Value of one team re-roll for Team Value (the base price, never doubled). */
export function rerollValue(team: Team, rules: Ruleset = DEFAULT_RULESET): number {
  if (rules.rerollPricing === 'flat') return rules.rerollFlatCost;
  return getRoster(team.rosterId)?.rerollCost ?? rules.rerollFlatCost;
}
/** Price of a re-roll at the draft. */
export function rerollDraftCost(rosterId: string, rules: Ruleset = DEFAULT_RULESET): number {
  if (rules.rerollPricing === 'flat') return rules.rerollFlatCost;
  return getRoster(rosterId)?.rerollCost ?? rules.rerollFlatCost;
}
/** Price of a re-roll bought between games. */
export function rerollPurchaseCost(team: Team, rules: Ruleset = DEFAULT_RULESET): number {
  return rerollValue(team, rules) * (rules.rerollDoubleAfterDraft ? 2 : 1);
}

export const activePlayers = (t: Team) => t.players.filter((p) => p.status === 'active');
export const sppAvailable = (p: Player) => p.sppEarned - p.sppSpent;
const k = (n: number) => `${n / 1000}k`;

function requireRoster(id: string): TeamRoster {
  const r = getRoster(id);
  if (!r) throw new RuleError(`Unknown team type "${id}".`);
  return r;
}

export function positionFor(team: Team, player: Player): Position {
  const pos = getPosition(team.rosterId, player.positionId);
  if (!pos) throw new RuleError(`Unknown position "${player.positionId}".`);
  return pos;
}

// ---------------------------------------------------------------- player profile

export interface PlayerProfile {
  ma: number; st: number; ag: number; pa: number | null; av: number;
  /** +n / -n relative to the positional (positive = better). */
  delta: Record<StatKey, number>;
  skills: { name: string; source: 'base' | 'gained' }[];
  injuries: string[];
  value: number;
  sppAvailable: number;
  advancementsTaken: number;
  level: string;
}

export function statIncreases(p: Player, stat: StatKey) {
  return p.advancements.filter((a) => a.kind === 'stat' && a.stat === stat).length;
}

/** What the virtual pitch needs to know about a player to work out target numbers and injuries. */
export function pitchProfile(team: Team, player: Player): PitchProfile {
  const pr = playerProfile(team, player);
  return {
    ma: pr.ma, st: pr.st, ag: pr.ag, pa: pr.pa, av: pr.av, skills: pr.skills.map((x) => x.name), niggles: player.injuries.filter((i) => i.kind === 'niggling').length,
    ...(team.veteranId === player.id ? { veteran: true } : {}),
  };
}

export function playerProfile(team: Team, player: Player): PlayerProfile {
  const pos = positionFor(team, player);
  const delta: Record<StatKey, number> = { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 };
  for (const a of player.advancements) if (a.kind === 'stat') delta[a.stat]++;
  for (const i of player.injuries) if (i.kind === 'stat' && i.stat) delta[i.stat]--;
  // Sevens: "Your Veteran immediately reduces their MA by 1" (Spike! 22)
  if (team.veteranId === player.id) delta.MA--;
  const n = player.advancements.length;
  return {
    ma: Math.max(1, pos.ma + delta.MA),
    st: Math.max(1, pos.st + delta.ST),
    ag: Math.min(6, Math.max(STAT_LIMITS.AG.best, pos.ag - delta.AG)),
    pa: pos.pa == null ? null : Math.min(6, Math.max(STAT_LIMITS.PA.best, pos.pa - delta.PA)),
    av: Math.min(STAT_LIMITS.AV.max, Math.max(3, pos.av + delta.AV)),
    delta,
    skills: [
      ...pos.skills.map((s) => ({ name: s, source: 'base' as const })),
      ...player.advancements.filter((a) => a.kind === 'skill').map((a) => ({ name: (a as { skill: string }).skill, source: 'gained' as const })),
      ...(player.hatred ?? []).map((k) => ({ name: `Hatred (${k})`, source: 'gained' as const })),
    ],
    injuries: player.injuries.map((i) => i.label),
    value: playerValue(team, player),
    sppAvailable: sppAvailable(player),
    advancementsTaken: n,
    level: n ? ADVANCEMENT_COSTS[Math.min(n, MAX_ADVANCEMENTS) - 1].title : 'Rookie',
  };
}

export function playerValue(team: Team, player: Player): number {
  const pos = positionFor(team, player);
  return pos.cost + player.advancements.reduce((s, a) => s + a.value, 0) + (player.valueBonus ?? 0);
}

// ---------------------------------------------------------------- team value

export interface TeamValue { tv: number; ctv: number; players: number; rerolls: number; staff: number }

export function teamValue(team: Team, rules: Ruleset = DEFAULT_RULESET): TeamValue {
  let players = 0;
  let unavailable = 0;
  // Low Cost Linemen: a Lineman's hiring fee counts as 0 in Current Team Value (it still counts in TV).
  const lowCost = !!getRoster(team.rosterId)?.specialRules?.includes('Low Cost Linemen');
  for (const p of activePlayers(team)) {
    const v = playerValue(team, p);
    players += v;
    if (p.missNextGame) unavailable += v;
    else if (lowCost && isLinemanType(positionFor(team, p))) unavailable += positionFor(team, p).cost;
  }
  const rerolls = team.rerolls * rerollValue(team, rules);
  const staff =
    (team.apothecary ? rules.apothecaryCost : 0) +
    team.assistantCoaches * rules.assistantCoachCost +
    team.cheerleaders * rules.cheerleaderCost;
  const tv = players + rerolls + staff;
  return { tv, ctv: tv - unavailable, players, rerolls, staff };
}

// ---------------------------------------------------------------- validation

/** Composition rules that must hold at all times (hiring, creation). */
export function compositionErrors(team: Team, rules: Ruleset = DEFAULT_RULESET): string[] {
  const roster = requireRoster(team.rosterId);
  const errors: string[] = [];
  const active = activePlayers(team);
  if (active.length > rules.maxPlayers) errors.push(`A roster may have at most ${rules.maxPlayers} players (has ${active.length}).`);
  let nonLine = 0;
  let bigGuys = 0;
  for (const pos of roster.positions) {
    const n = active.filter((p) => p.positionId === pos.id).length;
    const max = positionMax(pos, rules);
    if (n > max) errors.push(`At most ${max} × ${pos.name} allowed (has ${n}).`);
    if (!isLinemanType(pos)) nonLine += n;
    if (pos.bigGuy) bigGuys += n;
  }
  if (rules.maxNonLinemen != null && nonLine > rules.maxNonLinemen) errors.push(`At most ${rules.maxNonLinemen} players without the Lineman keyword (has ${nonLine}).`);
  if (rules.bigGuyLimits && roster.bigGuyLimit != null && bigGuys > roster.bigGuyLimit) errors.push(`${roster.name} may have at most ${roster.bigGuyLimit} Big Guy${roster.bigGuyLimit > 1 ? 's' : ''} in total (has ${bigGuys}).`);
  if (team.rerolls > rules.maxRerolls) errors.push(`At most ${rules.maxRerolls} team re-rolls.`);
  if (team.apothecary && !roster.apothecary) errors.push(`${roster.name} teams cannot have an Apothecary.`);
  if (team.assistantCoaches > rules.maxAssistantCoaches) errors.push(`At most ${rules.maxAssistantCoaches} Assistant Coaches.`);
  if (team.cheerleaders > rules.maxCheerleaders) errors.push(`At most ${rules.maxCheerleaders} Cheerleaders.`);
  if (team.dedicatedFans < 1 || team.dedicatedFans > rules.dedicatedFansMax) errors.push(`Dedicated Fans must stay between 1 and ${rules.dedicatedFansMax}.`);
  const numbers = active.map((p) => shirtNumber(p.number));
  const dupes = numbers.filter((n, i) => numbers.indexOf(n) !== i);
  if (dupes.length) errors.push(`Duplicate shirt numbers: ${[...new Set(dupes)].join(', ')}.`);
  if (team.treasury < 0) errors.push('Treasury cannot go below 0 gp.');
  return errors;
}

export interface NewTeamRequest {
  name: string;
  rosterId: string;
  players: { positionId: string; name?: string; number?: string | number }[];
  /** Index into players of the team's Veteran. */
  veteranIndex: number | null;
  rerolls: number;
  apothecary: boolean;
  assistantCoaches: number;
  cheerleaders: number;
  dedicatedFans: number;
}

export interface CreationCost { players: number; rerolls: number; staff: number; fans: number; total: number; remaining: number }

export function creationCost(req: NewTeamRequest, rules: Ruleset = DEFAULT_RULESET): CreationCost {
  let players = 0;
  for (const p of req.players) players += getPosition(req.rosterId, p.positionId)?.cost ?? 0;
  const rerolls = (req.rerolls || 0) * rerollDraftCost(req.rosterId, rules);
  const staff =
    (req.apothecary ? rules.apothecaryCost : 0) +
    (req.assistantCoaches || 0) * rules.assistantCoachCost +
    (req.cheerleaders || 0) * rules.cheerleaderCost;
  const fans = Math.max(0, (req.dedicatedFans || rules.dedicatedFansStart) - rules.dedicatedFansStart) * rules.dedicatedFansCost;
  const total = players + rerolls + staff + fans;
  return { players, rerolls, staff, fans, total, remaining: rules.budget - total };
}

/** Why a shirt number cannot be used for this player, or null when it can. */
export function shirtNumberProblem(team: Team, number: unknown, playerId?: string): string | null {
  const n = shirtNumber(number);
  if (!n) return 'Give the player a shirt number.';
  if (!SHIRT_NUMBER.test(n)) return `Shirt numbers are one or two digits (0–99, or 00); "${n.slice(0, 6)}" isn't one.`;
  if (activePlayers(team).some((x) => x.id !== playerId && shirtNumber(x.number) === n)) return `Number ${n} is already taken on this team.`;
  return null;
}

export function newPlayer(team: Team, positionId: string, name: string | undefined, number: string | number | undefined, cost: number): Player {
  team.seq += 1;
  const used = new Set(activePlayers(team).map((p) => shirtNumber(p.number)));
  let n = shirtNumber(number);
  if (!SHIRT_NUMBER.test(n) || used.has(n)) {
    let i = 1;
    while (used.has(String(i)) && i < 99) i++;
    n = String(i);
  }
  return {
    id: `p${team.seq}`,
    number: n,
    name: (name ?? '').trim().slice(0, 40) || `Player ${n}`,
    positionId,
    sppEarned: 0,
    sppSpent: 0,
    advancements: [],
    injuries: [],
    missNextGame: false,
    status: 'active',
    career: emptyCareer(),
    hiredCost: cost,
    joinedSeason: team.season ?? 1,
  };
}

export function buildNewTeam(req: NewTeamRequest, rules: Ruleset = DEFAULT_RULESET): Team {
  const roster = requireRoster(req.rosterId);
  const errors: string[] = [];
  const name = String(req.name ?? '').trim();
  if (!name) errors.push('Give your team a name.');
  if (name.length > 48) errors.push('Team name is too long (max 48).');
  const ints = { rerolls: req.rerolls, assistantCoaches: req.assistantCoaches, cheerleaders: req.cheerleaders, dedicatedFans: req.dedicatedFans };
  for (const [key, v] of Object.entries(ints)) if (!Number.isInteger(v) || v < 0) errors.push(`Invalid value for ${key}.`);
  if (rules.allowedRosters.length && !rules.allowedRosters.includes(roster.id)) errors.push(`${roster.name} teams are not allowed under "${rules.name}".`);
  if (req.dedicatedFans < rules.dedicatedFansStart || req.dedicatedFans > rules.dedicatedFansMaxAtCreation) {
    errors.push(rules.dedicatedFansMaxAtCreation === rules.dedicatedFansStart
      ? `Dedicated Fans start at ${rules.dedicatedFansStart}.`
      : `Dedicated Fans must be between ${rules.dedicatedFansStart} and ${rules.dedicatedFansMaxAtCreation} at creation.`);
  }
  if (!Array.isArray(req.players)) throw new RuleError('Invalid roster.', ['No players given.']);
  for (const p of req.players) if (!getPosition(roster.id, p.positionId)) errors.push(`Unknown position ${p.positionId}.`);
  // shirt numbers chosen at the draft: one or two digits each, no two the same (names may repeat)
  const chosen = req.players.map((p) => (p.number === undefined || p.number === null ? '' : shirtNumber(p.number)));
  chosen.forEach((n, i) => { if (n && !SHIRT_NUMBER.test(n)) errors.push(`Player ${i + 1}: shirt numbers are one or two digits (0–99, or 00).`); });
  const taken = chosen.filter((n, i) => n && chosen.indexOf(n) !== i);
  if (taken.length) errors.push(`Two players can't share a number: ${[...new Set(taken)].join(', ')}.`);
  if (req.players.length < rules.minPlayers) errors.push(`You need at least ${rules.minPlayers} players (have ${req.players.length}).`);
  if (rules.veteranRequired && req.players.length) {
    const v = req.veteranIndex != null ? req.players[req.veteranIndex] : undefined;
    const vp = v && getPosition(roster.id, v.positionId);
    if (!vp) errors.push('Name one of your players as the team Veteran.');
    else if (!isLinemanType(vp)) errors.push('The Veteran must be a player with the Lineman keyword.');
  }
  const cost = creationCost(req, rules);
  if (cost.total > rules.budget) errors.push(`Over budget: ${k(cost.total)} of ${k(rules.budget)} spent.`);
  const unknownPositions = req.players.some((p) => !getPosition(roster.id, p.positionId));
  if (errors.length && unknownPositions) throw new RuleError('This roster is not legal.', errors);

  const team: Team = {
    name,
    rosterId: roster.id,
    treasury: cost.remaining,
    rerolls: req.rerolls,
    apothecary: !!req.apothecary,
    assistantCoaches: req.assistantCoaches,
    cheerleaders: req.cheerleaders,
    dedicatedFans: req.dedicatedFans,
    players: [],
    record: { w: 0, d: 0, l: 0 },
    seq: 0,
    season: 1,
    rulesetId: rules.id,
  };
  // numbers chosen at the draft come first; a player without one gets the lowest number nobody chose
  const wanted = new Set(req.players.map((p) => shirtNumber(p.number)).filter((n) => SHIRT_NUMBER.test(n)));
  const numbers = req.players.map((p) => {
    const n = shirtNumber(p.number);
    if (SHIRT_NUMBER.test(n)) return n;
    let i = 1;
    while (wanted.has(String(i)) && i < 99) i++;
    wanted.add(String(i));
    return String(i);
  });
  req.players.forEach((p, i) => {
    const pos = getPosition(roster.id, p.positionId)!;
    const np = newPlayer(team, pos.id, p.name, numbers[i], pos.cost);
    team.players.push(np);
    if (rules.veteranRequired && i === req.veteranIndex) team.veteranId = np.id;
  });
  // every problem at once, so the coach can fix the roster in one go
  const all = [...errors, ...compositionErrors(team, rules).filter((e) => !e.startsWith('Treasury'))];
  if (all.length) throw new RuleError('This roster is not legal.', all);
  return team;
}

// ---------------------------------------------------------------- advancement helpers

export type SkillSource = 'primary' | 'secondary';
export type CostKey = 'randomPrimary' | 'chosenPrimary' | 'chosenSecondary' | 'characteristic';

export function advancementCost(player: Player, kind: CostKey, rules: Ruleset = DEFAULT_RULESET): number | null {
  const n = player.advancements.length;
  if (n >= Math.min(MAX_ADVANCEMENTS, rules.maxAdvancements)) return null;
  return ADVANCEMENT_COSTS[n][kind];
}

export function skillValue(skill: string, source: SkillSource) {
  const base = source === 'primary' ? VALUE_INCREASE.primary : VALUE_INCREASE.secondary;
  return base + (VALUE_INCREASE.eliteSkills.includes(baseSkillName(skill)) ? VALUE_INCREASE.eliteSurcharge : 0);
}

export function sevensSkillValue(player: Player, source: SkillSource) {
  const first = !player.advancements.some((a) => a.kind === 'skill');
  return SEVENS_ADVANCEMENT.value[source][first ? 0 : 1];
}

export function hasSkill(team: Team, player: Player, skill: string) {
  const pos = positionFor(team, player);
  const want = baseSkillName(skill).toLowerCase();
  return [...pos.skills, ...player.advancements.filter((a) => a.kind === 'skill').map((a) => (a as { skill: string }).skill)]
    .some((s) => baseSkillName(s).toLowerCase() === want);
}

/** Skills that may be taken by the player from the given source (primary/secondary categories). */
export function eligibleSkills(team: Team, player: Player, source: SkillSource, opts: { banned?: string[]; category?: string } = {}): SkillDef[] {
  const pos = positionFor(team, player);
  const cats = source === 'primary' ? pos.primary : pos.secondary;
  return SKILLS.filter(
    (s) => cats.includes(s.category) && (!opts.category || s.category === opts.category) && !hasSkill(team, player, s.name) && !(opts.banned ?? []).includes(s.name),
  );
}

export function statCanImprove(team: Team, player: Player, stat: StatKey): boolean {
  const pos = positionFor(team, player);
  if (statIncreases(player, stat) >= MAX_STAT_INCREASES) return false;
  const prof = playerProfile(team, player);
  switch (stat) {
    case 'MA': return prof.ma < STAT_LIMITS.MA.max;
    case 'ST': return prof.st < STAT_LIMITS.ST.max;
    case 'AG': return prof.ag > STAT_LIMITS.AG.best;
    case 'PA': return pos.pa != null && (prof.pa ?? 7) > STAT_LIMITS.PA.best;
    case 'AV': return prof.av < STAT_LIMITS.AV.max;
  }
}

export interface RedraftBudget { base: number; treasury: number; bonus: number; uncapped: number; cap: number | null; total: number }

/**
 * Re-draft budget for a new season: base + treasury + bonuses for last season's games, capped.
 * Sevens: 600k + treasury + 10k per win, at most 750k. Core: 1,000k + treasury + 20k per game,
 * 20k per win and 10k per draw, at most 1,300k (recommended).
 */
export function redraftBreakdown(team: Team, rules: Ruleset = DEFAULT_RULESET): RedraftBudget {
  // only League Fixtures earn the bonus: friendlies are taken out
  const f = team.friendlyRecord ?? { w: 0, d: 0, l: 0 };
  const [w, d, l] = [team.record.w - f.w, team.record.d - f.d, team.record.l - f.l];
  const bonus = (w + d + l) * (rules.redraftPerGame ?? 0) + w * (rules.redraftPerWin ?? 0) + d * (rules.redraftPerDraw ?? 0);
  const uncapped = rules.redraftBase + team.treasury + bonus;
  const total = rules.redraftCap == null ? uncapped : Math.min(uncapped, rules.redraftCap);
  return { base: rules.redraftBase, treasury: team.treasury, bonus, uncapped, cap: rules.redraftCap, total };
}
export const redraftBudget = (team: Team, rules: Ruleset = DEFAULT_RULESET) => redraftBreakdown(team, rules).total;

/** Seasons a player has already played for this team (the agent's fee is charged per season). */
export const seasonsPlayed = (team: Team, p: Player) => Math.max(1, (team.season ?? 1) - (p.joinedSeason ?? 1) + 1);
/** Price to keep a player at re-draft: Current Value plus the agent's fee for each season played. */
export const rehireCost = (team: Team, p: Player, rules: Ruleset = DEFAULT_RULESET) =>
  playerValue(team, p) + (rules.agentFee ?? 0) * seasonsPlayed(team, p);
/** Sevens Emergency Call-ups: players who gained skills may be called up to a full-size team at re-draft. */
export const callUpCandidates = (team: Team, rules: Ruleset = DEFAULT_RULESET) =>
  rules.progression === 'sevens' ? activePlayers(team).filter((p) => p.advancements.some((a) => a.kind === 'skill')) : [];
const nigglingPlayers = (team: Team, rules: Ruleset) =>
  rules.injuries === 'core' ? activePlayers(team).filter((p) => p.injuries.some((i) => i.kind === 'niggling')) : [];
/** Off-season (BB2025): Temporarily Retiring players roll to heal, and gained Hatred may fade. */
const recoveringPlayers = (team: Team) => activePlayers(team).filter((p) => p.tempRetired || p.hatred?.length);
/** Keywords a Hatred (X) can never name (BB2025 Getting Even). */
export const HATRED_BANNED = ['Big Guy', 'Blitzer', 'Blocker', 'Catcher', 'Lineman', 'Runner', 'Special', 'Thrower'];
/** Rolls that must be made (and saved) before a re-draft: Emergency Call-ups (Sevens), Niggling recovery (core). */
export const offseasonRollsDue = (team: Team, rules: Ruleset = DEFAULT_RULESET) =>
  team.offseasonRolled !== (team.season ?? 1) && (callUpCandidates(team, rules).length > 0 || nigglingPlayers(team, rules).length > 0 || recoveringPlayers(team).length > 0);

// ---------------------------------------------------------------- team actions

type Staff = 'apothecary' | 'assistantCoaches' | 'cheerleaders';

export type TeamAction =
  | { type: 'hire'; positionId: string; name?: string; number?: string | number }
  | { type: 'fire'; playerId: string }
  | { type: 'buy_reroll' }
  | { type: 'buy_staff'; staff: Staff }
  | { type: 'drop_staff'; staff: Staff }
  | { type: 'set_veteran'; playerId: string }
  // SPP mode
  | { type: 'advance_skill'; playerId: string; source: SkillSource; method: 'random' | 'chosen'; skill?: string; viaCharacteristic?: boolean; category?: string }
  | { type: 'pick_random_skill'; playerId: string; skill: string }
  | { type: 'roll_characteristic'; playerId: string }
  | { type: 'take_characteristic'; playerId: string; stat: StatKey }
  // Sevens mode
  | { type: 'sevens_primary'; playerId: string; skills: string[] }
  | { type: 'sevens_secondary_player' }
  | { type: 'sevens_secondary_roll'; category: string }
  | { type: 'sevens_secondary_pick'; skill: string }
  | { type: 'sevens_forfeit' }
  | { type: 'pro_offer'; playerId: string; keep: boolean }
  // misc
  | { type: 'edit_player'; playerId: string; name?: string; number?: string | number }
  | { type: 'rename_player'; playerId: string; name?: string; number?: string | number }
  | { type: 'rename_team'; name: string }
  | { type: 'set_colors'; primary: string; secondary: string }
  | { type: 'set_crest'; crest: unknown }
  | { type: 'notes'; notes: string }
  | { type: 'offseason_rolls' }
  | { type: 'temp_retire'; playerId: string }
  | { type: 'set_hatred'; playerId: string; keyword: string }
  | { type: 'redraft'; keep: string[]; rerolls: number; apothecary: boolean; assistantCoaches: number; cheerleaders: number }
  | { type: 'retire_team' }
  | {
      type: 'adjust';
      treasury?: number;
      dedicatedFans?: number;
      rerolls?: number;
      playerId?: string;
      spp?: number;
      clearMng?: boolean;
      removeLastAdvancement?: boolean;
      removeInjury?: number;
      revive?: boolean;
      grantSevensToken?: boolean;
      reason?: string;
    };

export interface ActionResult { team: Team; message: string }

const SPP_ONLY = new Set(['advance_skill', 'pick_random_skill', 'roll_characteristic', 'take_characteristic']);

export function applyTeamAction(
  input: Team,
  action: TeamAction,
  rules: Ruleset = DEFAULT_RULESET,
  rng: () => number = Math.random,
): ActionResult {
  const team: Team = structuredClone(input);
  const roster = requireRoster(team.rosterId);
  const die = (n: number) => 1 + Math.floor(rng() * n);
  const findPlayer = (id: string) => {
    const p = team.players.find((x) => x.id === id);
    if (!p) throw new RuleError('Player not found.');
    return p;
  };
  const check = () => {
    const errs = compositionErrors(team, rules);
    if (errs.length) throw new RuleError(errs[0], errs);
  };
  const spend = (amount: number, what: string) => {
    if (team.treasury < amount) throw new RuleError(`Not enough gold for ${what}: need ${k(amount)}, have ${k(team.treasury)}.`);
    team.treasury -= amount;
  };
  if (SPP_ONLY.has(action.type) && rules.progression !== 'spp') throw new RuleError(`"${rules.name}" does not use SPP advancement.`);
  if ((action.type.startsWith('sevens_') || action.type === 'pro_offer') && rules.progression !== 'sevens') throw new RuleError(`"${rules.name}" does not use Sevens advancement.`);
  const banned = rules.bannedSkills;
  const atMaxAdvancements = (p: Player) => p.advancements.length >= Math.min(MAX_ADVANCEMENTS, rules.maxAdvancements);
  const token = () => {
    const t = team.sevensTokens?.[0];
    if (!t) throw new RuleError('No Sevens advancement is waiting for this team.');
    return t;
  };
  const gainSevensSkill = (p: Player, skill: SkillDef, source: SkillSource, method: 'random' | 'chosen') => {
    const value = sevensSkillValue(p, source);
    p.advancements.push({ kind: 'skill', skill: skill.name, category: skill.category, source, method, spp: 0, value });
    team.sevensTokens!.shift();
    const msgs = [`#${p.number} ${p.name} learned ${skill.name} (${source}, +${k(value)} value).`];
    if (rules.proTeamOffers) {
      for (const q of activePlayers(team)) {
        const added = q.advancements.filter((a) => a.kind === 'skill').length;
        if (!added || team.proOffers?.some((o) => o.playerId === q.id)) continue;
        const roll = die(6);
        if (roll <= added) {
          const cost = playerValue(team, q);
          team.proOffers = [...(team.proOffers ?? []), { playerId: q.id, cost }];
          msgs.push(`A pro team made an offer for #${q.number} ${q.name} (rolled ${roll}): pay ${k(cost)} to keep them.`);
        }
      }
    }
    return msgs.join(' ');
  };

  switch (action.type) {
    case 'hire': {
      const pos = getPosition(team.rosterId, action.positionId);
      if (!pos) throw new RuleError('Unknown position.');
      if (action.number != null && shirtNumber(action.number) !== '') {
        const problem = shirtNumberProblem(team, action.number);
        if (problem) throw new RuleError(problem);
      }
      spend(pos.cost, pos.name);
      const p = newPlayer(team, pos.id, action.name, action.number, pos.cost);
      team.players.push(p);
      check();
      return { team, message: `Hired #${p.number} ${p.name} (${pos.name}) for ${k(pos.cost)}.` };
    }
    case 'fire': {
      if (!rules.allowFiring) throw new RuleError(`Players cannot be released under "${rules.name}". Ask the commissioner.`);
      const p = findPlayer(action.playerId);
      if (p.status !== 'active') throw new RuleError('Player is not on the active roster.');
      // Core rules: a player may not be fired if it would leave fewer than a full team available for the next game.
      const available = activePlayers(team).filter((x) => !x.missNextGame).length;
      if (!p.missNextGame && available - 1 < rules.playersOnPitch) {
        throw new RuleError(`Releasing ${p.name} would leave fewer than ${rules.playersOnPitch} players for the next game.`);
      }
      p.status = 'retired';
      return { team, message: `Released #${p.number} ${p.name}.` };
    }
    case 'set_veteran': {
      if (!rules.veteranRequired) throw new RuleError(`"${rules.name}" does not use a team Veteran.`);
      const p = findPlayer(action.playerId);
      const cur = team.veteranId ? team.players.find((x) => x.id === team.veteranId) : undefined;
      if (cur && cur.status === 'active') throw new RuleError(`${cur.name} is already the Veteran. The Veteran can only be replaced once they leave the team.`);
      if (p.status !== 'active') throw new RuleError('Choose an active player.');
      if (!isLinemanType(positionFor(team, p))) throw new RuleError('The Veteran must have the Lineman keyword.');
      team.veteranId = p.id;
      return { team, message: `#${p.number} ${p.name} is the new team Veteran.` };
    }
    case 'buy_reroll': {
      const price = rerollPurchaseCost(team, rules);
      spend(price, 'a team re-roll');
      team.rerolls += 1;
      check();
      return { team, message: `Bought a team re-roll for ${k(price)}.` };
    }
    case 'buy_staff': {
      if (action.staff === 'apothecary') {
        if (team.apothecary) throw new RuleError('Already have an Apothecary.');
        if (!roster.apothecary) throw new RuleError(`${roster.name} teams cannot hire an Apothecary.`);
        spend(rules.apothecaryCost, 'an Apothecary');
        team.apothecary = true;
      } else {
        const cost = action.staff === 'assistantCoaches' ? rules.assistantCoachCost : rules.cheerleaderCost;
        spend(cost, action.staff === 'assistantCoaches' ? 'an Assistant Coach' : 'a Cheerleader');
        team[action.staff] += 1;
      }
      check();
      return { team, message: `Hired ${action.staff === 'apothecary' ? 'an Apothecary' : action.staff === 'assistantCoaches' ? 'an Assistant Coach' : 'a Cheerleader'}.` };
    }
    case 'drop_staff': {
      if (!rules.allowFiring) throw new RuleError(`Staff cannot be released under "${rules.name}".`);
      // Team re-rolls can never be removed between games, only left out at a re-draft.
      if (!['apothecary', 'assistantCoaches', 'cheerleaders'].includes(action.staff)) throw new RuleError('Team re-rolls cannot be removed (only at a re-draft).');
      if (action.staff === 'apothecary') {
        if (!team.apothecary) throw new RuleError('No Apothecary to release.');
        team.apothecary = false;
      } else {
        if (team[action.staff] <= 0) throw new RuleError('Nothing to remove.');
        team[action.staff] -= 1;
      }
      return { team, message: `Removed ${action.staff === 'apothecary' ? 'the Apothecary' : action.staff === 'assistantCoaches' ? 'an Assistant Coach' : 'a Cheerleader'} (no refund).` };
    }

    // ------------------------------------------------ SPP mode
    case 'advance_skill': {
      const p = findPlayer(action.playerId);
      if (p.status !== 'active') throw new RuleError('Only active players can advance.');
      if (p.pendingCharacteristic && !action.viaCharacteristic) throw new RuleError('Finish the characteristic improvement first.');
      if (p.pendingRandomSkill) throw new RuleError('Pick one of the two rolled skills first.');
      if (action.viaCharacteristic && !p.pendingCharacteristic) throw new RuleError('No characteristic improvement pending.');
      if (action.viaCharacteristic && action.method !== 'chosen') throw new RuleError('Only a chosen skill can replace a characteristic.');
      if (action.source === 'secondary' && action.method === 'random') throw new RuleError('Secondary skills must be chosen.');
      const costKey: CostKey = action.source === 'primary' ? (action.method === 'random' ? 'randomPrimary' : 'chosenPrimary') : 'chosenSecondary';
      const spp = action.viaCharacteristic ? p.pendingCharacteristic!.spp : advancementCost(p, costKey, rules);
      if (spp == null) throw new RuleError('This player has reached the maximum number of advancements.');
      if (!action.viaCharacteristic && sppAvailable(p) < spp) throw new RuleError(`Needs ${spp} SPP (has ${sppAvailable(p)}).`);
      // A random skill comes from one Primary category the coach chooses (FAQ: "Choose a Skill Category. Roll a D6…")
      let category: string | undefined;
      if (action.method === 'random') {
        const cats = positionFor(team, p).primary;
        category = action.category ?? (cats.length === 1 ? cats[0] : undefined);
        if (!category) throw new RuleError(`Choose the Primary category to roll in (${cats.map(categoryName).join(' or ')}).`);
        if (!cats.includes(category)) throw new RuleError(`${categoryName(category)} is not a Primary category for this player.`);
      }
      const pool = eligibleSkills(team, p, action.source, { banned: rules.bannedSkills, category });
      if (!pool.length) throw new RuleError(category ? `No ${categoryName(category)} skills left for this player.` : 'No skills left to take from those categories.');
      if (action.method === 'random') {
        // Roll twice and choose one of the two (the same skill twice means that skill).
        const a = pool[Math.floor(rng() * pool.length)];
        const b = pool[Math.floor(rng() * pool.length)];
        p.sppSpent += spp;
        if (a === b) {
          p.advancements.push({ kind: 'skill', skill: a.name, category: a.category, source: 'primary', method: 'random', spp, value: skillValue(a.name, 'primary') });
          return { team, message: `#${p.number} ${p.name} rolled ${a.name} twice and gained it (random ${categoryName(category!)}, ${spp} SPP).` };
        }
        p.pendingRandomSkill = { options: [a.name, b.name], spp };
        return { team, message: `#${p.number} ${p.name} rolled ${a.name} and ${b.name} (random ${categoryName(category!)}, ${spp} SPP spent): choose one.` };
      }
      const skillDef = pool.find((s) => s.name === action.skill);
      if (!skillDef) throw new RuleError(`${action.skill ?? 'That skill'} is not available to this player as a ${action.source} skill.`);
      const adv: Advancement = {
        kind: 'skill', skill: skillDef.name, category: skillDef.category, source: action.source, method: action.method,
        spp, value: skillValue(skillDef.name, action.source),
      };
      p.advancements.push(adv);
      if (!action.viaCharacteristic) p.sppSpent += spp;
      delete p.pendingCharacteristic;
      return { team, message: `#${p.number} ${p.name} gained ${skillDef.name} (${action.method} ${action.source}, ${spp} SPP, +${k(adv.value)} value).` };
    }
    case 'pick_random_skill': {
      const p = findPlayer(action.playerId);
      const pending = p.pendingRandomSkill;
      if (!pending) throw new RuleError('No random skill roll is waiting for this player.');
      if (!pending.options.includes(action.skill)) throw new RuleError('Pick one of the two rolled skills.');
      const def = SKILLS.find((s) => s.name === action.skill)!;
      const value = skillValue(def.name, 'primary');
      p.advancements.push({ kind: 'skill', skill: def.name, category: def.category, source: 'primary', method: 'random', spp: pending.spp, value });
      delete p.pendingRandomSkill;
      return { team, message: `#${p.number} ${p.name} gained ${def.name} (random primary, ${pending.spp} SPP, +${k(value)} value).` };
    }
    case 'roll_characteristic': {
      const p = findPlayer(action.playerId);
      if (p.status !== 'active') throw new RuleError('Only active players can advance.');
      if (p.pendingCharacteristic) throw new RuleError('Already rolled — choose the result.');
      if (p.pendingRandomSkill) throw new RuleError('Pick one of the two rolled skills first.');
      const spp = advancementCost(p, 'characteristic', rules);
      if (spp == null) throw new RuleError('This player has reached the maximum number of advancements.');
      if (sppAvailable(p) < spp) throw new RuleError(`Needs ${spp} SPP (has ${sppAvailable(p)}).`);
      const roll = die(8);
      const options = CHARACTERISTIC_TABLE[roll].filter((s) => statCanImprove(team, p, s));
      p.sppSpent += spp;
      p.pendingCharacteristic = { roll, options, spp };
      return { team, message: `#${p.number} ${p.name} rolled ${roll} on the characteristic table (${spp} SPP spent).` };
    }
    case 'take_characteristic': {
      const p = findPlayer(action.playerId);
      const pending = p.pendingCharacteristic;
      if (!pending) throw new RuleError('No characteristic roll pending.');
      if (!pending.options.includes(action.stat)) throw new RuleError(`${action.stat} is not an option for a roll of ${pending.roll}.`);
      if (!statCanImprove(team, p, action.stat)) throw new RuleError(`${action.stat} cannot be improved further.`);
      const value = VALUE_INCREASE.stat[action.stat];
      p.advancements.push({ kind: 'stat', stat: action.stat, spp: pending.spp, value, roll: pending.roll });
      delete p.pendingCharacteristic;
      return { team, message: `#${p.number} ${p.name} improved ${action.stat} (+${k(value)} value).` };
    }

    // ------------------------------------------------ Sevens mode
    case 'sevens_primary': {
      const t = token();
      if (t.secondaryPlayerId) throw new RuleError('You already started the Secondary route for this advancement.');
      const p = findPlayer(action.playerId);
      if (p.status !== 'active' || !t.eligible.includes(p.id)) throw new RuleError('That player is not eligible (they were removed as a Casualty in that game).');
      if (atMaxAdvancements(p)) throw new RuleError(`#${p.number} ${p.name} has reached the maximum of ${rules.maxAdvancements} advancements.`);
      const names = action.skills ?? [];
      if (names.length !== 3) throw new RuleError('Name three skills: yours, your opponent\'s, and your second.');
      if (new Set(names).size !== 3) throw new RuleError('Name three different skills.');
      const pool = eligibleSkills(team, p, 'primary', { banned: banned });
      const defs = names.map((n) => pool.find((s) => s.name === n));
      const bad = names.filter((_, i) => !defs[i]);
      if (bad.length) throw new RuleError(`Not available as a Primary skill for this player: ${bad.join(', ')}.`);
      if (new Set(defs.map((d) => d!.category)).size > 1) throw new RuleError('All three skills must come from the same Primary category.');
      const roll = die(3);
      const msg = gainSevensSkill(p, defs[roll - 1]!, 'primary', 'chosen');
      return { team, message: `Primary route: D3 rolled ${roll} from [${names.join(', ')}]. ${msg}` };
    }
    case 'sevens_secondary_player': {
      const t = token();
      if (t.secondaryPlayerId) throw new RuleError('A player has already been selected.');
      const candidates = t.eligible.filter((id) => {
        const p = team.players.find((x) => x.id === id);
        return p && p.status === 'active' && !atMaxAdvancements(p) && eligibleSkills(team, p, 'secondary', { banned: banned }).length > 0;
      });
      if (!candidates.length) throw new RuleError('No eligible player can take a Secondary skill. Use the Primary route.');
      t.secondaryPlayerId = candidates[Math.floor(rng() * candidates.length)];
      const p = findPlayer(t.secondaryPlayerId);
      return { team, message: `Secondary route: #${p.number} ${p.name} was randomly selected.` };
    }
    case 'sevens_secondary_roll': {
      const t = token();
      if (!t.secondaryPlayerId) throw new RuleError('Select the random player first.');
      if (t.secondaryOptions) throw new RuleError('Already rolled — pick one of the two skills.');
      const p = findPlayer(t.secondaryPlayerId);
      const pool = eligibleSkills(team, p, 'secondary', { banned: banned, category: action.category });
      if (!pool.length) throw new RuleError(`No ${categoryName(action.category)} skills available as Secondary for this player.`);
      const first = pool[Math.floor(rng() * pool.length)];
      const rest = pool.filter((s) => s !== first);
      const second = rest.length ? rest[Math.floor(rng() * rest.length)] : first;
      t.secondaryCategory = action.category;
      t.secondaryOptions = [...new Set([first.name, second.name])];
      return { team, message: `Rolled ${t.secondaryOptions.join(' and ')} (${categoryName(action.category)}).` };
    }
    case 'sevens_secondary_pick': {
      const t = token();
      if (!t.secondaryPlayerId || !t.secondaryOptions) throw new RuleError('Roll for the skills first.');
      if (!t.secondaryOptions.includes(action.skill)) throw new RuleError('Pick one of the two rolled skills.');
      const p = findPlayer(t.secondaryPlayerId);
      const def = SKILLS.find((s) => s.name === action.skill)!;
      return { team, message: `Secondary route: ${gainSevensSkill(p, def, 'secondary', 'random')}` };
    }
    case 'sevens_forfeit': {
      // Allowed only when no eligible player can take a skill by either route: the advancement is lost.
      const t = token();
      const usable = t.eligible.some((id) => {
        const p = team.players.find((x) => x.id === id);
        return p && p.status === 'active' && !atMaxAdvancements(p)
          && (eligibleSkills(team, p, 'primary', { banned }).length > 0 || eligibleSkills(team, p, 'secondary', { banned }).length > 0);
      });
      if (usable) throw new RuleError('A player can still take this skill, so it cannot be given up.');
      team.sevensTokens = team.sevensTokens!.slice(1);
      return { team, message: 'No eligible player could take a skill: the advancement was lost.' };
    }
    case 'pro_offer': {
      const offer = team.proOffers?.find((o) => o.playerId === action.playerId);
      if (!offer) throw new RuleError('No offer pending for that player.');
      const p = findPlayer(action.playerId);
      team.proOffers = team.proOffers!.filter((o) => o !== offer);
      if (action.keep) {
        spend(offer.cost, `keeping ${p.name}`);
        p.valueBonus = (p.valueBonus ?? 0) + SEVENS_ADVANCEMENT.proOfferValueIncrease;
        return { team, message: `Paid ${k(offer.cost)} to keep #${p.number} ${p.name} (+${k(SEVENS_ADVANCEMENT.proOfferValueIncrease)} value).` };
      }
      p.status = 'retired';
      return { team, message: `#${p.number} ${p.name} signed for a pro team and left.` };
    }

    // ------------------------------------------------ misc
    case 'edit_player':
    case 'rename_player': {
      const p = findPlayer(action.playerId);
      const before = `#${p.number} ${p.name}`;
      if (action.name !== undefined) p.name = String(action.name).trim().slice(0, 40) || p.name;
      if (action.number !== undefined) {
        const problem = shirtNumberProblem(team, action.number, p.id);
        if (problem) throw new RuleError(problem);
        p.number = shirtNumber(action.number);
      }
      const after = `#${p.number} ${p.name}`;
      return { team, message: after === before ? '' : `${before} is now ${after}.` };
    }
    case 'rename_team': {
      const name = String(action.name ?? '').trim();
      if (!name || name.length > 48) throw new RuleError('Team names must be 1–48 characters.');
      const old = team.name;
      team.name = name;
      return { team, message: `Renamed from "${old}" to "${name}".` };
    }
    case 'set_colors': {
      const hex = /^#[0-9a-fA-F]{6}$/;
      if (!hex.test(String(action.primary)) || !hex.test(String(action.secondary))) throw new RuleError('Colours must be #rrggbb values.');
      team.colors = { primary: action.primary, secondary: action.secondary };
      return { team, message: '' };
    }
    case 'set_crest': {
      if (action.crest === null) {
        delete team.crest;
        return { team, message: 'Crest reset to the standard one.' };
      }
      const crest = cleanCrest(action.crest);
      if (typeof crest === 'string') throw new RuleError(crest);
      team.crest = crest;
      return { team, message: 'Crest saved.' };
    }
    case 'notes': {
      team.notes = String(action.notes ?? '').slice(0, 4000);
      return { team, message: '' };
    }
    case 'offseason_rolls': {
      if (!offseasonRollsDue(team, rules)) throw new RuleError('There is nothing to roll for before this re-draft.');
      const notes: string[] = [];
      // Sevens Emergency Call-ups: each player who gained a skill leaves for a full-size team on a 1.
      for (const p of callUpCandidates(team, rules)) {
        const roll = die(6);
        if (roll === 1) { p.status = 'retired'; notes.push(`#${p.number} ${p.name} was called up to a full-size team (rolled 1).`); }
        else notes.push(`#${p.number} ${p.name} stays (rolled ${roll}).`);
      }
      // Core Rest & Relaxation: each Niggling Injury heals on 4+ (+1 with an Apothecary).
      for (const p of nigglingPlayers(team, rules)) {
        p.injuries = p.injuries.filter((inj) => {
          if (inj.kind !== 'niggling') return true;
          const roll = die(6) + (team.apothecary ? 1 : 0);
          notes.push(`#${p.number} ${p.name}: Niggling Injury ${roll >= 4 ? 'healed' : 'remains'} (rolled ${roll}).`);
          return roll < 4;
        });
      }
      // Temporarily Retiring players: each characteristic reduction heals on 4+ (+1 with an Apothecary); they are back next season.
      for (const p of activePlayers(team).filter((x) => x.tempRetired)) {
        p.injuries = p.injuries.filter((inj) => {
          if (inj.kind !== 'stat') return true;
          const roll = die(6) + (team.apothecary ? 1 : 0);
          notes.push(`#${p.number} ${p.name}: ${inj.label} ${roll >= 4 ? 'healed' : 'remains'} (rolled ${roll}).`);
          return roll < 4;
        });
        p.tempRetired = false;
        p.missNextGame = false;
        notes.push(`#${p.number} ${p.name} is back from Temporary Retirement.`);
      }
      // Hatred gained through Getting Even fades on 4+.
      for (const p of activePlayers(team).filter((x) => x.hatred?.length)) {
        p.hatred = p.hatred!.filter((h) => {
          const roll = die(6);
          notes.push(`#${p.number} ${p.name}: Hatred (${h}) ${roll >= 4 ? 'fades' : 'stays'} (rolled ${roll}).`);
          return roll < 4;
        });
      }
      team.offseasonRolled = team.season ?? 1;
      return { team, message: `Off-season rolls: ${notes.join(' ')}` };
    }
    case 'temp_retire': {
      if (rules.injuries !== 'core') throw new RuleError('Temporary Retirement is for leagues using the core injury table.');
      const p = findPlayer(action.playerId);
      if (p.status !== 'active' || p.tempRetired) throw new RuleError('That player cannot be Temporarily Retired.');
      if (!p.injuries.some((i) => i.kind === 'stat')) throw new RuleError('Only a player with a Lasting Injury can be Temporarily Retired.');
      p.tempRetired = true;
      p.missNextGame = true;
      return { team, message: `#${p.number} ${p.name} is Temporarily Retiring: out for the rest of the season, not counted in CTV, rolls to heal in the off-season.` };
    }
    case 'set_hatred': {
      const p = findPlayer(action.playerId);
      if (!p.pendingHatred) throw new RuleError('This player has no Hatred to choose.');
      const kw = String(action.keyword ?? '').trim().replace(/\s+/g, ' ');
      if (kw.length < 2 || kw.length > 30) throw new RuleError('Name the keyword (2–30 letters).');
      if (HATRED_BANNED.some((b) => b.toLowerCase() === kw.toLowerCase())) throw new RuleError(`Hatred cannot name ${HATRED_BANNED.join(', ')}.`);
      p.hatred = [...(p.hatred ?? []), kw];
      p.pendingHatred = false;
      return { team, message: `#${p.number} ${p.name} gains Hatred (${kw}).` };
    }
    case 'redraft': {
      const budget = redraftBudget(team, rules);
      const keep = new Set(action.keep ?? []);
      for (const [key, v] of Object.entries({ rerolls: action.rerolls, assistantCoaches: action.assistantCoaches, cheerleaders: action.cheerleaders })) {
        if (!Number.isInteger(v) || v < 0) throw new RuleError(`Invalid value for ${key}.`);
      }
      if (offseasonRollsDue(team, rules)) throw new RuleError('Make the off-season rolls first (Emergency Call-ups / injury recovery).');
      const kept = activePlayers(team).filter((p) => keep.has(p.id));
      const playersCost = kept.reduce((s, p) => s + rehireCost(team, p, rules), 0);
      const staffCost =
        action.rerolls * rerollDraftCost(team.rosterId, rules) +
        (action.apothecary ? rules.apothecaryCost : 0) +
        action.assistantCoaches * rules.assistantCoachCost +
        action.cheerleaders * rules.cheerleaderCost;
      const total = playersCost + staffCost;
      if (total > budget) throw new RuleError(`Re-draft costs ${k(total)} but the budget is only ${k(budget)}.`);
      for (const p of activePlayers(team)) {
        if (!keep.has(p.id)) p.status = 'retired';
        p.missNextGame = false;
        delete p.pendingCharacteristic;
      }
      team.rerolls = action.rerolls;
      team.apothecary = !!action.apothecary;
      team.assistantCoaches = action.assistantCoaches;
      team.cheerleaders = action.cheerleaders;
      team.treasury = budget - total;
      team.sevensTokens = [];
      team.proOffers = [];
      team.season = (team.season ?? 1) + 1;
      team.record = { w: 0, d: 0, l: 0 };
      delete team.friendlyRecord;
      check();
      return { team, message: `Re-drafted for season ${team.season}: kept ${kept.length} players, spent ${k(total)} of ${k(budget)}; treasury ${k(team.treasury)}.` };
    }
    case 'adjust': {
      const parts: string[] = [];
      if (action.treasury != null) { team.treasury += action.treasury; parts.push(`treasury ${action.treasury >= 0 ? '+' : ''}${k(action.treasury)}`); }
      if (action.dedicatedFans != null) {
        team.dedicatedFans = Math.min(rules.dedicatedFansMax, Math.max(1, team.dedicatedFans + action.dedicatedFans));
        parts.push(`dedicated fans ${action.dedicatedFans >= 0 ? '+' : ''}${action.dedicatedFans}`);
      }
      if (action.rerolls != null) { team.rerolls = Math.max(0, team.rerolls + action.rerolls); parts.push(`re-rolls ${action.rerolls >= 0 ? '+' : ''}${action.rerolls}`); }
      if (action.grantSevensToken) {
        team.sevensTokens = [...(team.sevensTokens ?? []), { matchId: 0, eligible: activePlayers(team).map((p) => p.id) }];
        parts.push('granted a Sevens advancement');
      }
      if (action.playerId) {
        const p = findPlayer(action.playerId);
        if (action.spp) { p.sppEarned = Math.max(0, p.sppEarned + action.spp); parts.push(`#${p.number} SPP ${action.spp >= 0 ? '+' : ''}${action.spp}`); }
        if (action.clearMng) { p.missNextGame = false; parts.push(`#${p.number} cleared Miss Next Game`); }
        if (action.removeLastAdvancement) {
          const a = p.advancements.pop();
          if (a) { p.sppSpent -= a.spp; parts.push(`#${p.number} removed advancement ${a.kind === 'skill' ? a.skill : `+${a.stat}`}`); }
          delete p.pendingCharacteristic;
        }
        if (action.removeInjury != null && p.injuries[action.removeInjury]) {
          parts.push(`#${p.number} healed ${p.injuries[action.removeInjury].label}`);
          p.injuries.splice(action.removeInjury, 1);
        }
        if (action.revive && p.status !== 'active') { p.status = 'active'; parts.push(`#${p.number} returned to the roster`); }
      }
      if (!parts.length) throw new RuleError('Nothing to adjust.');
      return { team, message: `Commissioner adjustment: ${parts.join(', ')}${action.reason ? ` — ${action.reason}` : ''}.` };
    }
    case 'retire_team':
      return { team, message: 'Team retired.' };
  }
  throw new RuleError('Unknown action.');
}

export { STATS };

/** Can this player buy at least one advancement right now (SPP), or is a choice waiting? */
export function canLevelUp(player: Player, rules: Ruleset = DEFAULT_RULESET): boolean {
  if (player.status !== 'active' || rules.progression !== 'spp') return false;
  if (player.pendingCharacteristic || player.pendingRandomSkill) return true;
  const cost = advancementCost(player, 'randomPrimary', rules);
  return cost != null && sppAvailable(player) >= cost;
}

/** Level-ups waiting on the team: players who can advance plus unspent Sevens advancements and pro offers. */
export function pendingAdvancements(team: Team, rules: Ruleset = DEFAULT_RULESET): number {
  if (rules.progression === 'spp') return activePlayers(team).filter((p) => canLevelUp(p, rules)).length;
  if (rules.progression === 'sevens') return (team.sevensTokens?.length ?? 0) + (team.proOffers?.length ?? 0);
  return 0;
}

/** SPP needed for the player's next (cheapest) advancement, or null at the cap. */
export function nextAdvancementAt(player: Player, rules: Ruleset = DEFAULT_RULESET): number | null {
  return advancementCost(player, 'randomPrimary', rules);
}
