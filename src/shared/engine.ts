/** Team building, validation, team value and between-game team management. */
import {
  ADVANCEMENT_COSTS, CHARACTERISTIC_TABLE, DEFAULT_LEAGUE_SETTINGS, MAX_ADVANCEMENTS, MAX_STAT_INCREASES, SEVENS_ADVANCEMENT,
  STAT_LIMITS, TEAM_BUILDING, VALUE_INCREASE, type LeagueSettings,
} from './config.ts';
import { baseSkillName, categoryName, getPosition, getRoster, SKILLS } from './rules.ts';
import { emptyCareer, STATS, type Advancement, type Player, type Position, type SkillDef, type StatKey, type Team, type TeamRoster } from './types.ts';

export class RuleError extends Error {
  constructor(message: string, public details: string[] = []) {
    super(message);
  }
}

// ---------------------------------------------------------------- helpers

/** Sevens counts players with the Lineman keyword as linemen (fallback: 0-12/0-16 positionals). */
export const isLinemanType = (p: Position) => (p.keywords?.length ? p.keywords.includes('Lineman') : p.max >= 12);

/** Effective positional limit in Sevens (roster quantity limits still apply, capped by roster size). */
export function sevensMax(p: Position): number {
  return Math.min(p.sevensMax ?? p.max, TEAM_BUILDING.maxPlayers);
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

export function playerProfile(team: Team, player: Player): PlayerProfile {
  const pos = positionFor(team, player);
  const delta: Record<StatKey, number> = { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 };
  for (const a of player.advancements) if (a.kind === 'stat') delta[a.stat]++;
  for (const i of player.injuries) if (i.kind === 'stat' && i.stat) delta[i.stat]--;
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

export function teamValue(team: Team): TeamValue {
  let players = 0;
  let unavailable = 0;
  for (const p of activePlayers(team)) {
    const v = playerValue(team, p);
    players += v;
    if (p.missNextGame) unavailable += v;
  }
  const rerolls = team.rerolls * TEAM_BUILDING.rerollCost;
  const staff =
    (team.apothecary ? TEAM_BUILDING.apothecaryCost : 0) +
    team.assistantCoaches * TEAM_BUILDING.assistantCoachCost +
    team.cheerleaders * TEAM_BUILDING.cheerleaderCost;
  const tv = players + rerolls + staff;
  return { tv, ctv: tv - unavailable, players, rerolls, staff };
}

// ---------------------------------------------------------------- validation

/** Composition rules that must hold at all times (hiring, creation). */
export function compositionErrors(team: Team): string[] {
  const roster = requireRoster(team.rosterId);
  const errors: string[] = [];
  const active = activePlayers(team);
  if (active.length > TEAM_BUILDING.maxPlayers) errors.push(`A Sevens roster may have at most ${TEAM_BUILDING.maxPlayers} players (has ${active.length}).`);
  let nonLine = 0;
  let bigGuys = 0;
  for (const pos of roster.positions) {
    const n = active.filter((p) => p.positionId === pos.id).length;
    const max = sevensMax(pos);
    if (n > max) errors.push(`At most ${max} × ${pos.name} allowed (has ${n}).`);
    if (!isLinemanType(pos)) nonLine += n;
    if (pos.bigGuy) bigGuys += n;
  }
  if (nonLine > TEAM_BUILDING.maxNonLinemen) errors.push(`At most ${TEAM_BUILDING.maxNonLinemen} players without the Lineman keyword (has ${nonLine}).`);
  if (roster.bigGuyLimit != null && bigGuys > roster.bigGuyLimit) errors.push(`${roster.name} may have at most ${roster.bigGuyLimit} Big Guy${roster.bigGuyLimit > 1 ? 's' : ''} in total (has ${bigGuys}).`);
  if (team.rerolls > TEAM_BUILDING.maxRerolls) errors.push(`At most ${TEAM_BUILDING.maxRerolls} team re-rolls.`);
  if (team.apothecary && !roster.apothecary) errors.push(`${roster.name} teams cannot have an Apothecary.`);
  if (team.assistantCoaches > TEAM_BUILDING.maxAssistantCoaches) errors.push(`At most ${TEAM_BUILDING.maxAssistantCoaches} Assistant Coaches.`);
  if (team.cheerleaders > TEAM_BUILDING.maxCheerleaders) errors.push(`At most ${TEAM_BUILDING.maxCheerleaders} Cheerleaders.`);
  if (team.dedicatedFans < 1 || team.dedicatedFans > TEAM_BUILDING.dedicatedFansMax) errors.push(`Dedicated Fans must stay between 1 and ${TEAM_BUILDING.dedicatedFansMax}.`);
  const numbers = active.map((p) => p.number);
  const dupes = numbers.filter((n, i) => numbers.indexOf(n) !== i);
  if (dupes.length) errors.push(`Duplicate shirt numbers: ${[...new Set(dupes)].join(', ')}.`);
  if (team.treasury < 0) errors.push('Treasury cannot go below 0 gp.');
  return errors;
}

export interface NewTeamRequest {
  name: string;
  rosterId: string;
  players: { positionId: string; name?: string; number?: number }[];
  /** Index into players of the team's Veteran. */
  veteranIndex: number | null;
  rerolls: number;
  apothecary: boolean;
  assistantCoaches: number;
  cheerleaders: number;
  dedicatedFans: number;
}

export interface CreationCost { players: number; rerolls: number; staff: number; fans: number; total: number; remaining: number }

export function creationCost(req: NewTeamRequest, budget = TEAM_BUILDING.budget): CreationCost {
  let players = 0;
  for (const p of req.players) players += getPosition(req.rosterId, p.positionId)?.cost ?? 0;
  const rerolls = (req.rerolls || 0) * TEAM_BUILDING.rerollCost;
  const staff =
    (req.apothecary ? TEAM_BUILDING.apothecaryCost : 0) +
    (req.assistantCoaches || 0) * TEAM_BUILDING.assistantCoachCost +
    (req.cheerleaders || 0) * TEAM_BUILDING.cheerleaderCost;
  const fans = Math.max(0, (req.dedicatedFans || TEAM_BUILDING.dedicatedFansStart) - TEAM_BUILDING.dedicatedFansStart) * TEAM_BUILDING.dedicatedFansCost;
  const total = players + rerolls + staff + fans;
  return { players, rerolls, staff, fans, total, remaining: budget - total };
}

function newPlayer(team: Team, positionId: string, name: string | undefined, number: number | undefined, cost: number): Player {
  team.seq += 1;
  const used = new Set(activePlayers(team).map((p) => p.number));
  let n = number && number > 0 && number < 100 && !used.has(number) ? number : 1;
  while (used.has(n)) n++;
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
  };
}

export function buildNewTeam(req: NewTeamRequest): Team {
  const roster = requireRoster(req.rosterId);
  const errors: string[] = [];
  const name = String(req.name ?? '').trim();
  if (!name) errors.push('Give your team a name.');
  if (name.length > 48) errors.push('Team name is too long (max 48).');
  const ints = { rerolls: req.rerolls, assistantCoaches: req.assistantCoaches, cheerleaders: req.cheerleaders, dedicatedFans: req.dedicatedFans };
  for (const [key, v] of Object.entries(ints)) if (!Number.isInteger(v) || v < 0) errors.push(`Invalid value for ${key}.`);
  if (req.dedicatedFans < TEAM_BUILDING.dedicatedFansStart || req.dedicatedFans > TEAM_BUILDING.dedicatedFansMaxAtCreation) {
    errors.push(TEAM_BUILDING.dedicatedFansMaxAtCreation === TEAM_BUILDING.dedicatedFansStart
      ? `Dedicated Fans start at ${TEAM_BUILDING.dedicatedFansStart}.`
      : `Dedicated Fans must be between ${TEAM_BUILDING.dedicatedFansStart} and ${TEAM_BUILDING.dedicatedFansMaxAtCreation} at creation.`);
  }
  if (!Array.isArray(req.players)) throw new RuleError('Invalid roster.', ['No players given.']);
  for (const p of req.players) if (!getPosition(roster.id, p.positionId)) errors.push(`Unknown position ${p.positionId}.`);
  if (req.players.length < TEAM_BUILDING.minPlayers) errors.push(`You need at least ${TEAM_BUILDING.minPlayers} players (have ${req.players.length}).`);
  if (TEAM_BUILDING.veteranRequired && req.players.length) {
    const v = req.veteranIndex != null ? req.players[req.veteranIndex] : undefined;
    const vp = v && getPosition(roster.id, v.positionId);
    if (!vp) errors.push('Name one of your players as the team Veteran.');
    else if (!isLinemanType(vp)) errors.push('The Veteran must be a player with the Lineman keyword.');
  }
  const cost = creationCost(req);
  if (cost.total > TEAM_BUILDING.budget) errors.push(`Over budget: ${k(cost.total)} of ${k(TEAM_BUILDING.budget)} spent.`);
  if (errors.length) throw new RuleError('This roster is not legal.', errors);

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
  };
  req.players.forEach((p, i) => {
    const pos = getPosition(roster.id, p.positionId)!;
    const np = newPlayer(team, pos.id, p.name, p.number, pos.cost);
    team.players.push(np);
    if (i === req.veteranIndex) team.veteranId = np.id;
  });
  const comp = compositionErrors(team);
  if (comp.length) throw new RuleError('This roster is not legal.', comp);
  return team;
}

// ---------------------------------------------------------------- advancement helpers

export type SkillSource = 'primary' | 'secondary';
export type CostKey = 'randomPrimary' | 'chosenPrimary' | 'chosenSecondary' | 'characteristic';

export function advancementCost(player: Player, kind: CostKey): number | null {
  const n = player.advancements.length;
  if (n >= MAX_ADVANCEMENTS) return null;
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

/** Re-draft budget for a new season (Sevens: 600k + treasury, capped at 750k). */
export function redraftBudget(team: Team) {
  return Math.min(TEAM_BUILDING.redraftBase + team.treasury, TEAM_BUILDING.redraftCap);
}

// ---------------------------------------------------------------- team actions

type Staff = 'apothecary' | 'assistantCoaches' | 'cheerleaders';

export type TeamAction =
  | { type: 'hire'; positionId: string; name?: string; number?: number }
  | { type: 'fire'; playerId: string }
  | { type: 'buy_reroll' }
  | { type: 'buy_staff'; staff: Staff }
  | { type: 'drop_staff'; staff: Staff | 'rerolls' }
  | { type: 'set_veteran'; playerId: string }
  // SPP mode
  | { type: 'advance_skill'; playerId: string; source: SkillSource; method: 'random' | 'chosen'; skill?: string; viaCharacteristic?: boolean }
  | { type: 'roll_characteristic'; playerId: string }
  | { type: 'take_characteristic'; playerId: string; stat: StatKey }
  // Sevens mode
  | { type: 'sevens_primary'; playerId: string; skills: string[] }
  | { type: 'sevens_secondary_player' }
  | { type: 'sevens_secondary_roll'; category: string }
  | { type: 'sevens_secondary_pick'; skill: string }
  | { type: 'pro_offer'; playerId: string; keep: boolean }
  // misc
  | { type: 'edit_player'; playerId: string; name?: string; number?: number }
  | { type: 'rename_player'; playerId: string; name?: string; number?: number }
  | { type: 'rename_team'; name: string }
  | { type: 'notes'; notes: string }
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

const SPP_ONLY = new Set(['advance_skill', 'roll_characteristic', 'take_characteristic']);

export function applyTeamAction(
  input: Team,
  action: TeamAction,
  settings: LeagueSettings = DEFAULT_LEAGUE_SETTINGS,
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
    const errs = compositionErrors(team);
    if (errs.length) throw new RuleError(errs[0], errs);
  };
  const spend = (amount: number, what: string) => {
    if (team.treasury < amount) throw new RuleError(`Not enough gold for ${what}: need ${k(amount)}, have ${k(team.treasury)}.`);
    team.treasury -= amount;
  };
  if (SPP_ONLY.has(action.type) && settings.advancementMode !== 'spp') throw new RuleError('This league uses Sevens advancement, not SPP.');
  if (action.type.startsWith('sevens_') && settings.advancementMode !== 'sevens') throw new RuleError('This league uses SPP advancement.');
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
    if (settings.proTeamOffers) {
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
      spend(pos.cost, pos.name);
      const p = newPlayer(team, pos.id, action.name, action.number, pos.cost);
      team.players.push(p);
      check();
      return { team, message: `Hired #${p.number} ${p.name} (${pos.name}) for ${k(pos.cost)}.` };
    }
    case 'fire': {
      if (!settings.allowFiring) throw new RuleError('Players cannot be released in this league (Sevens rule). Ask the commissioner.');
      const p = findPlayer(action.playerId);
      if (p.status !== 'active') throw new RuleError('Player is not on the active roster.');
      p.status = 'retired';
      return { team, message: `Released #${p.number} ${p.name}.` };
    }
    case 'set_veteran': {
      const p = findPlayer(action.playerId);
      const cur = team.veteranId ? team.players.find((x) => x.id === team.veteranId) : undefined;
      if (cur && cur.status === 'active') throw new RuleError(`${cur.name} is already the Veteran. The Veteran can only be replaced once they leave the team.`);
      if (p.status !== 'active') throw new RuleError('Choose an active player.');
      if (!isLinemanType(positionFor(team, p))) throw new RuleError('The Veteran must have the Lineman keyword.');
      team.veteranId = p.id;
      return { team, message: `#${p.number} ${p.name} is the new team Veteran.` };
    }
    case 'buy_reroll': {
      spend(TEAM_BUILDING.rerollCost, 'a team re-roll');
      team.rerolls += 1;
      check();
      return { team, message: `Bought a team re-roll for ${k(TEAM_BUILDING.rerollCost)}.` };
    }
    case 'buy_staff': {
      if (action.staff === 'apothecary') {
        if (team.apothecary) throw new RuleError('Already have an Apothecary.');
        if (!roster.apothecary) throw new RuleError(`${roster.name} teams cannot hire an Apothecary.`);
        spend(TEAM_BUILDING.apothecaryCost, 'an Apothecary');
        team.apothecary = true;
      } else {
        const cost = action.staff === 'assistantCoaches' ? TEAM_BUILDING.assistantCoachCost : TEAM_BUILDING.cheerleaderCost;
        spend(cost, action.staff === 'assistantCoaches' ? 'an Assistant Coach' : 'a Cheerleader');
        team[action.staff] += 1;
      }
      check();
      return { team, message: `Hired ${action.staff === 'apothecary' ? 'an Apothecary' : action.staff === 'assistantCoaches' ? 'an Assistant Coach' : 'a Cheerleader'}.` };
    }
    case 'drop_staff': {
      if (!settings.allowFiring) throw new RuleError('Staff cannot be fired in this league (Sevens rule).');
      if (action.staff === 'apothecary') {
        if (!team.apothecary) throw new RuleError('No Apothecary to release.');
        team.apothecary = false;
      } else {
        if (team[action.staff] <= 0) throw new RuleError('Nothing to remove.');
        team[action.staff] -= 1;
      }
      return { team, message: `Removed ${action.staff === 'rerolls' ? 'a team re-roll' : action.staff} (no refund).` };
    }

    // ------------------------------------------------ SPP mode
    case 'advance_skill': {
      const p = findPlayer(action.playerId);
      if (p.status !== 'active') throw new RuleError('Only active players can advance.');
      if (p.pendingCharacteristic && !action.viaCharacteristic) throw new RuleError('Finish the characteristic improvement first.');
      if (action.viaCharacteristic && !p.pendingCharacteristic) throw new RuleError('No characteristic improvement pending.');
      if (action.viaCharacteristic && action.method !== 'chosen') throw new RuleError('Only a chosen skill can replace a characteristic.');
      if (action.source === 'secondary' && action.method === 'random') throw new RuleError('Secondary skills must be chosen.');
      const costKey: CostKey = action.source === 'primary' ? (action.method === 'random' ? 'randomPrimary' : 'chosenPrimary') : 'chosenSecondary';
      const spp = action.viaCharacteristic ? p.pendingCharacteristic!.spp : advancementCost(p, costKey);
      if (spp == null) throw new RuleError('This player has reached the maximum number of advancements.');
      if (!action.viaCharacteristic && sppAvailable(p) < spp) throw new RuleError(`Needs ${spp} SPP (has ${sppAvailable(p)}).`);
      const pool = eligibleSkills(team, p, action.source);
      if (!pool.length) throw new RuleError('No skills left to take from those categories.');
      const skillDef = action.method === 'random' ? pool[Math.floor(rng() * pool.length)] : pool.find((s) => s.name === action.skill);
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
    case 'roll_characteristic': {
      const p = findPlayer(action.playerId);
      if (p.status !== 'active') throw new RuleError('Only active players can advance.');
      if (p.pendingCharacteristic) throw new RuleError('Already rolled — choose the result.');
      const spp = advancementCost(p, 'characteristic');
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
      if (p.status !== 'active' || !t.eligible.includes(p.id)) throw new RuleError('That player is not eligible (must have played and not ended the game as a Casualty).');
      const names = action.skills ?? [];
      if (names.length !== 3) throw new RuleError('Name three skills: yours, your opponent\'s, and your second.');
      const pool = eligibleSkills(team, p, 'primary', { banned: SEVENS_ADVANCEMENT.banned });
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
        return p && p.status === 'active' && eligibleSkills(team, p, 'secondary', { banned: SEVENS_ADVANCEMENT.banned }).length > 0;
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
      const pool = eligibleSkills(team, p, 'secondary', { banned: SEVENS_ADVANCEMENT.banned, category: action.category });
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
      if (action.name !== undefined) p.name = String(action.name).trim().slice(0, 40) || p.name;
      if (action.number !== undefined) {
        const n = Math.trunc(Number(action.number));
        if (!(n >= 1 && n <= 99)) throw new RuleError('Shirt numbers run from 1 to 99.');
        if (activePlayers(team).some((x) => x.id !== p.id && x.number === n)) throw new RuleError(`Number ${n} is already taken.`);
        p.number = n;
      }
      return { team, message: '' };
    }
    case 'rename_team': {
      const name = String(action.name ?? '').trim();
      if (!name || name.length > 48) throw new RuleError('Team names must be 1–48 characters.');
      const old = team.name;
      team.name = name;
      return { team, message: `Renamed from "${old}" to "${name}".` };
    }
    case 'notes': {
      team.notes = String(action.notes ?? '').slice(0, 4000);
      return { team, message: '' };
    }
    case 'redraft': {
      const budget = redraftBudget(team);
      const keep = new Set(action.keep ?? []);
      const kept = activePlayers(team).filter((p) => keep.has(p.id));
      for (const [key, v] of Object.entries({ rerolls: action.rerolls, assistantCoaches: action.assistantCoaches, cheerleaders: action.cheerleaders })) {
        if (!Number.isInteger(v) || v < 0) throw new RuleError(`Invalid value for ${key}.`);
      }
      const playersCost = kept.reduce((s, p) => s + playerValue(team, p), 0);
      const staffCost =
        action.rerolls * TEAM_BUILDING.rerollCost +
        (action.apothecary ? TEAM_BUILDING.apothecaryCost : 0) +
        action.assistantCoaches * TEAM_BUILDING.assistantCoachCost +
        action.cheerleaders * TEAM_BUILDING.cheerleaderCost;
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
      check();
      return { team, message: `Re-drafted for season ${team.season}: kept ${kept.length} players, spent ${k(total)} of ${k(budget)}; treasury ${k(team.treasury)}.` };
    }
    case 'adjust': {
      const parts: string[] = [];
      if (action.treasury != null) { team.treasury += action.treasury; parts.push(`treasury ${action.treasury >= 0 ? '+' : ''}${k(action.treasury)}`); }
      if (action.dedicatedFans != null) {
        team.dedicatedFans = Math.min(TEAM_BUILDING.dedicatedFansMax, Math.max(1, team.dedicatedFans + action.dedicatedFans));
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
