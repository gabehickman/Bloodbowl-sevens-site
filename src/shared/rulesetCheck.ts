/**
 * Does a ruleset hold together? sanitizeRuleset() keeps each number in range; this looks at the
 * numbers together. Errors are combinations that cannot work: no team can be built, a full team
 * can never take the pitch, unknown team types. Warnings are allowed but probably a mistake:
 * settings that do nothing under the chosen progression, team types left unbuildable, a re-draft
 * cap below the starting budget.
 */
import { TIER_FORMAT_LABEL, allowedTiersText, capFor, tierAllowed, tierFormat, tierLists, tierOf, type EntryLimits, type TierLists } from './tiers.ts';
import { isLinemanType, positionMax } from './engine.ts';
import { allRosters, getRoster, skillInfo } from './rules.ts';
import type { Ruleset, RulesetData } from './ruleset.ts';
import type { TeamRoster } from './types.ts';

export interface RulesetCheck { errors: string[]; warnings: string[] }

const k = (n: number) => `${Math.round(n / 1000)}k`;

/**
 * The cheapest roster of `team` that meets the ruleset's player minimum, positional limits,
 * non-Lineman cap, Big Guy limit and Veteran rule (no re-rolls or staff). Null with the reason
 * if the team type cannot be built at all.
 */
export function cheapestTeam(team: TeamRoster, rules: Pick<RulesetData, 'minPlayers' | 'maxPlayers' | 'maxNonLinemen' | 'bigGuyLimits' | 'veteranRequired'>): { cost: number } | { reason: string } {
  const r = rules as Ruleset;
  const need = rules.minPlayers;
  const lines = team.positions.filter((p) => isLinemanType(p));
  if (rules.veteranRequired && !lines.length) return { reason: 'it has no Lineman to name as the Veteran' };
  let nonLineLeft = rules.maxNonLinemen ?? Infinity;
  let bigLeft = rules.bigGuyLimits && team.bigGuyLimit != null ? team.bigGuyLimit : Infinity;
  // Greedy by price is optimal here: the limits nest (Big Guys within non-Linemen within everyone).
  const picks: { cost: number; line: boolean }[] = [];
  for (const p of [...team.positions].sort((a, b) => a.cost - b.cost)) {
    let n = Math.min(positionMax(p, r), need - picks.length);
    const line = isLinemanType(p);
    if (!line) n = Math.min(n, nonLineLeft);
    if (p.bigGuy) n = Math.min(n, bigLeft);
    for (let i = 0; i < n; i++) picks.push({ cost: p.cost, line });
    if (!line) nonLineLeft -= n;
    if (p.bigGuy) bigLeft -= n;
  }
  if (picks.length < need) {
    const most = picks.length;
    return { reason: `it can field at most ${most} players under these limits, and ${need} are needed` };
  }
  let cost = picks.reduce((s, p) => s + p.cost, 0);
  if (rules.veteranRequired && need > 0 && !picks.some((p) => p.line)) {
    // swap the dearest pick for the cheapest Lineman
    const dearest = Math.max(...picks.map((p) => p.cost));
    cost += Math.min(...lines.map((p) => p.cost)) - dearest;
  }
  return { cost };
}

/** Team types a ruleset allows (all of them when its list is empty). */
export const rostersAllowed = (rules: Pick<RulesetData, 'allowedRosters'>) =>
  rules.allowedRosters.length ? allRosters().filter((t) => rules.allowedRosters.includes(t.id)) : allRosters();

export function checkRuleset(rules: RulesetData): RulesetCheck {
  const errors: string[] = [];
  const warnings: string[] = [];

  // ---- the pitch and the roster size
  if (rules.playersOnPitch > rules.maxPlayers) errors.push(`A team may have at most ${rules.maxPlayers} players, so it could never put ${rules.playersOnPitch} on the pitch.`);
  if (rules.minPlayers < rules.playersOnPitch) warnings.push(`Teams may start with ${rules.minPlayers} players but ${rules.playersOnPitch} take the pitch: short teams will need Journeymen every game.`);

  // ---- team types
  const unknown = rules.allowedRosters.filter((id) => !getRoster(id));
  if (unknown.length) errors.push(`Unknown team type${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}.`);
  const allowed = rostersAllowed(rules).filter((t) => getRoster(t.id));
  const cannot: string[] = [];
  let buildable = 0;
  let cheapest = Infinity;
  for (const t of allowed) {
    const c = cheapestTeam(t, rules);
    if ('reason' in c) cannot.push(`${t.name} (${c.reason})`);
    else if (c.cost > rules.budget) cannot.push(`${t.name} (its cheapest legal roster costs ${k(c.cost)}, over the ${k(rules.budget)} budget)`);
    else { buildable++; cheapest = Math.min(cheapest, c.cost); }
  }
  if (allowed.length && !buildable) errors.push(`No team can be built under these rules: ${cannot.join('; ')}.`);
  else if (cannot.length) warnings.push(`${cannot.length === 1 ? 'This team type' : 'These team types'} cannot be built under these rules: ${cannot.join('; ')}.`);
  if (buildable && rules.veteranRequired && rules.minPlayers === 0) warnings.push('A Veteran is required, but teams need no players.');

  // ---- progression
  if (rules.progression !== 'none' && rules.maxAdvancements === 0) warnings.push('Players can never advance: the most advancements per player is 0. Choose "no advancement" if that is the intent.');
  if (rules.progression === 'spp' && !Object.values(rules.sppAwards).some((v) => v > 0)) warnings.push('Star Player Point advancement is chosen, but no action earns any SPP.');
  if (rules.progression !== 'sevens' && rules.proTeamOffers) warnings.push('Pro-team offers are part of Sevens advancement and do nothing under this progression.');
  const badSkills = rules.bannedSkills.filter((s) => !skillInfo(s));
  if (badSkills.length) warnings.push(`Banned skill${badSkills.length > 1 ? 's' : ''} not found in the skill list: ${badSkills.join(', ')}.`);

  // ---- money between seasons
  if (rules.redraftCap != null && rules.redraftCap < rules.redraftBase) warnings.push(`The re-draft cap (${k(rules.redraftCap)}) is below the re-draft base (${k(rules.redraftBase)}), so every team re-drafts with ${k(rules.redraftCap)}.`);
  if (rules.redraftCap != null && rules.redraftCap < rules.budget) warnings.push(`Re-drafting teams get at most ${k(rules.redraftCap)}, less than the ${k(rules.budget)} a new team starts with.`);
  if (rules.rerollPricing === 'flat' && rules.rerollFlatCost === 0 && rules.maxRerolls > 0) warnings.push('Re-rolls are free: every team will take the maximum.');
  if (cheapest < Infinity && rules.budget - cheapest < Math.min(...allowed.map((t) => t.rerollCost)) && rules.maxRerolls > 0 && rules.rerollPricing === 'roster') {
    warnings.push('The budget leaves no room for a re-roll on even the cheapest roster.');
  }
  return { errors, warnings };
}

/**
 * Changes to a ruleset that teams already use. Switching progression or injury model would
 * leave their advancements and injuries meaningless, so those are refused; changes that make
 * some current rosters illegal are warnings (those teams must fix themselves before hiring).
 */
export function changeProblems(before: RulesetData, after: RulesetData, teamsUsing: number): RulesetCheck {
  const errors: string[] = [];
  if (!teamsUsing) return { errors, warnings: [] };
  const n = `${teamsUsing} team${teamsUsing > 1 ? 's' : ''}`;
  if (before.progression !== after.progression) errors.push(`${n} already use this ruleset, so its progression cannot change (their advancements would no longer make sense). Copy the ruleset instead.`);
  if (before.injuries !== after.injuries) errors.push(`${n} already use this ruleset, so its injury model cannot change (their injuries come from the other table). Copy the ruleset instead.`);
  if (before.veteranRequired && !after.veteranRequired) { /* harmless: the Veteran simply stops mattering */ }
  return { errors, warnings: [] };
}

/** Competition entry limits that leave no team able to enter. */
export function competitionEntryProblems(rules: RulesetData, limits: Partial<EntryLimits> & Pick<EntryLimits, 'allowedRosters' | 'maxTeamValue'>, lists: TierLists = tierLists()): string[] {
  const l: EntryLimits = { minTeamValue: 0, allowedTiers: [], tierMaxTeamValue: {}, ...limits };
  const out: string[] = [];
  const ruleset = rostersAllowed(rules);
  const picked = l.allowedRosters.length ? ruleset.filter((t) => l.allowedRosters.includes(t.id)) : ruleset;
  if (l.allowedRosters.length && !picked.length) return [`None of the team types this competition allows are allowed by the "${rules.name}" ruleset.`];
  const format = tierFormat(rules);
  const pool = picked.filter((t) => tierAllowed(l, tierOf(format, t.id, lists)));
  if (!pool.length && l.allowedTiers.length) return [`No team type it allows is in ${allowedTiersText(format, l.allowedTiers, lists)} of the league's ${TIER_FORMAT_LABEL[format]} tier list.`];
  const capped = Object.values(l.tierMaxTeamValue).filter((c) => c > 0);
  for (const cap of [l.maxTeamValue, ...capped]) {
    if (cap && l.minTeamValue > cap) return [`The minimum Team Value (${k(l.minTeamValue)}) is above a Team Value cap (${k(cap)}).`];
  }
  if (l.maxTeamValue || capped.length) {
    const fits = pool.map((t) => ({ t, c: cheapestTeam(t, rules), cap: capFor(l, tierOf(format, t.id, lists)) }))
      .filter((x) => 'cost' in x.c);
    if (!fits.some((x) => !x.cap || ('cost' in x.c && x.c.cost <= x.cap))) {
      const low = fits.length ? Math.min(...fits.map((x) => ('cost' in x.c ? x.c.cost : Infinity))) : Infinity;
      out.push(capped.length
        ? 'Every team type it allows costs more than its Team Value cap, so no team could enter.'
        : `The Team Value cap (${k(l.maxTeamValue)}) is below the cheapest legal team${low < Infinity ? ` (${k(low)})` : ''}, so no team could enter.`);
    }
  }
  return out;
}
