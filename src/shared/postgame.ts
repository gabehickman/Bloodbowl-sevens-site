/** Match report validation and the post-game sequence. */
import { LASTING_INJURIES, POSTGAME, expensiveMistake } from './config.ts';
import { DEFAULT_RULESET, type Ruleset, type SppAwards } from './ruleset.ts';
import { activePlayers, newPlayer, playerProfile, positionFor, RuleError } from './engine.ts';
import { journeymanPosition } from './gamenight.ts';
import { getRoster } from './rules.ts';
import type { Player, StatKey, Team } from './types.ts';

export type InjuryCode = 'none' | 'bh' | 'sh' | 'si' | 'li-AV' | 'li-MA' | 'li-PA' | 'li-AG' | 'li-ST' | 'dead';

export interface InjuryOption { code: InjuryCode; label: string; help: string }

const SEVENS_INJURIES: InjuryOption[] = [
  { code: 'none', label: '—', help: 'Not injured' },
  { code: 'bh', label: 'Badly Hurt', help: 'No lasting effect' },
  { code: 'sh', label: 'Seriously Hurt', help: 'Misses next game' },
  { code: 'dead', label: 'Dead', help: 'Removed from the roster' },
];
const CORE_INJURIES: InjuryOption[] = [
  ...SEVENS_INJURIES.slice(0, 3),
  { code: 'si', label: 'Serious Injury', help: 'Niggling Injury + misses next game' },
  ...LASTING_INJURIES.map((l) => ({ code: `li-${l.code}` as InjuryCode, label: `Lasting: ${l.label}`, help: 'Characteristic reduction + misses next game' })),
  SEVENS_INJURIES[3],
];

/** Sevens uses a simplified injury table (no Casualty roll, no Niggling/Lasting injuries); SPP leagues use the core table. */
export const injuryOptions = (rules: Pick<Ruleset, 'injuries'>) => (rules.injuries === 'sevens' ? SEVENS_INJURIES : CORE_INJURIES);
/** Every injury code with its label (for showing old reports). */
export const ALL_INJURIES = CORE_INJURIES;

export interface PlayerLine {
  /** Took part in the match. Defaults to true for players who were available. */
  played?: boolean;
  td?: number;
  cas?: number;
  kills?: number;
  cmp?: number;
  int?: number;
  ttm?: number;
  mvp?: boolean;
  injury?: InjuryCode;
}

export interface SideReport {
  players: Record<string, PlayerLine>;
  /** Fan Factor rolled before the game (D3 + Dedicated Fans), used for fan attendance. */
  fanFactor?: number;
  /** True if any player of this team was found Stalling (loses the +1 winnings bonus). */
  stalled?: boolean;
  /** D6 rolled for the Dedicated Fans update (a conceding team rolls a D3 and loses that many). */
  fansRoll?: number | null;
  /** If set, overrides the computed winnings. */
  winningsOverride?: number | null;
  /** Expensive Mistakes outcome. */
  mistakesRoll?: number | null;
  mistakesLoss?: number;
  mistakesLabel?: string;
  /** Casualties not credited to a player (crowd, secret weapons...): shown in the report, but league
   * tables count only casualties that earned SPP, as the league rules say. */
  otherCas?: number;
  /** A conceding team's quit rolls (D6 per player with 3+ advancements; 1-3 quits). Rolled for you if missing. */
  quitRolls?: Record<string, number>;
  /** Journeymen used this game (not tracked on the roster). */
  journeymen?: number;
  /** Journeymen who played and are hired permanently after the game, with the SPP each earned in it. */
  hireJourneymen?: { spp: number }[];
  /** Gold taken from the Treasury for inducements before the game (petty cash is not included). */
  inducementSpend?: number;
}

export interface MatchReport {
  home: SideReport;
  away: SideReport;
  /** Total fan attendance = both teams' Fan Factor. */
  fanAttendance: number;
  conceded?: 'home' | 'away' | null;
  /** The concession was "without penalty" (the team could not field 3 players): 2-0 loss, nothing else. */
  concededWithoutPenalty?: boolean;
  /** For knockout draws: who advanced (e.g. after a penalty shoot-out). */
  knockoutWinner?: 'home' | 'away' | null;
  notes?: string;
}

const nn = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function sideScore(side: SideReport) {
  return Object.values(side.players).reduce((s, l) => s + nn(l.td), 0);
}
/** Casualties for the league table: only those that earned Star Player Points. */
export function sideCas(side: SideReport) {
  return Object.values(side.players).reduce((s, l) => s + nn(l.cas), 0);
}

/** SPP awards for a team: Brawlin' Brutes teams get +1 SPP per casualty and -1 per touchdown. */
export function teamAwards(rosterId: string, awards: SppAwards): SppAwards {
  if (!getRoster(rosterId)?.specialRules?.includes("Brawlin' Brutes")) return awards;
  return { ...awards, td: Math.max(0, awards.td - 1), cas: awards.cas + 1 };
}

/**
 * The final score: a team whose opponent concedes wins 2-0, or X-0 if it had already scored more than
 * two (BB2025: "they will count as winning X-0"). The conceding team's touchdowns do not count.
 */
export function finalScore(report: MatchReport): [number, number] {
  const tds: [number, number] = [sideScore(report.home), sideScore(report.away)];
  if (!report.conceded) return tds;
  const winner = report.conceded === 'home' ? 1 : 0;
  const x = Math.max(2, tds[winner]);
  return winner === 0 ? [x, 0] : [0, x];
}

/** Penalties for conceding apply unless the concession was "without penalty". */
const penalised = (report: MatchReport, side: 'home' | 'away') => report.conceded === side && !report.concededWithoutPenalty;
/** MVPs each side may name: 1 normally; after a concession the conceding team names none and its opponent two. */
export function mvpAllowance(report: MatchReport, side: 'home' | 'away'): number {
  if (!report.conceded || report.concededWithoutPenalty) return POSTGAME.mvpPerTeam;
  return report.conceded === side ? 0 : POSTGAME.mvpAfterConcession;
}

export function sppFor(line: PlayerLine, awards: SppAwards = DEFAULT_RULESET.sppAwards) {
  return (
    nn(line.td) * awards.td +
    nn(line.cas) * awards.cas +
    nn(line.cmp) * awards.cmp +
    nn(line.int) * awards.int +
    nn(line.ttm) * awards.ttm +
    (line.mvp ? awards.mvp : 0)
  );
}
/** True if the line records anything at all (used to spot stats for players who did not play). */
const hasStats = (line: PlayerLine) => !!(nn(line.td) || nn(line.cas) || nn(line.kills) || nn(line.cmp) || nn(line.int) || nn(line.ttm) || line.mvp);

/**
 * Winnings = (Fan Attendance / 2 + own TDs + 1 if you did not stall) x 10k.
 * A team that concedes gets nothing; its opponent gets (full Fan Attendance + own TDs) x 10k.
 */
export function computeWinnings(report: MatchReport, side: 'home' | 'away', rules: Pick<Ruleset, 'winningsPerUnit'> = DEFAULT_RULESET): number {
  const mine = report[side];
  if (mine.winningsOverride != null) return mine.winningsOverride;
  const tds = sideScore(mine);
  if (report.conceded && !report.concededWithoutPenalty) {
    if (report.conceded === side) return 0;
    return (nn(report.fanAttendance) + tds) * rules.winningsPerUnit;
  }
  // whole gold pieces, whatever the unit (half the attendance can be a half)
  return Math.floor((nn(report.fanAttendance) / 2 + tds + (mine.stalled ? 0 : 1)) * rules.winningsPerUnit);
}

function validateSide(team: Team, side: SideReport, label: string, rules: Ruleset, mvpMax: number, concededWithPenalty: boolean): string[] {
  const errors: string[] = [];
  if (!side || typeof side.players !== 'object') return [`${label}: missing player lines.`];
  const allowed = new Set(injuryOptions(rules).map((o) => o.code));
  let mvps = 0;
  for (const [id, line] of Object.entries(side.players)) {
    const p = team.players.find((x) => x.id === id);
    if (!p) { errors.push(`${label}: unknown player ${id}.`); continue; }
    const playing = line.played ?? (p.status === 'active' && !p.missNextGame);
    if (p.status !== 'active' && playing) errors.push(`${label}: ${p.name} is not on the active roster.`);
    for (const key of ['td', 'cas', 'kills', 'cmp', 'int', 'ttm'] as const) {
      const v = line[key];
      if (v != null && (!Number.isInteger(v) || v < 0 || v > 20)) errors.push(`${label}: invalid ${key} for ${p.name}.`);
    }
    if (nn(line.kills) > nn(line.cas)) errors.push(`${label}: ${p.name} has more kills than casualties.`);
    if (line.mvp) mvps++;
    if (!playing && (hasStats(line) || (line.injury && line.injury !== 'none'))) {
      errors.push(`${label}: ${p.name} did not play but has stats or an injury recorded.`);
    }
    if (line.injury && !allowed.has(line.injury)) errors.push(`${label}: injury "${line.injury}" is not used under "${rules.name}".`);
    if (p.missNextGame && line.played) errors.push(`${label}: ${p.name} was due to miss this game.`);
  }
  if (mvps > mvpMax) errors.push(mvpMax === 0 ? `${label}: a team that concedes names no MVP.` : `${label}: only ${mvpMax} MVP${mvpMax > 1 ? 's' : ''} allowed.`);
  const fansMax = concededWithPenalty ? 3 : 6;
  for (const [k, v, max] of [['Dedicated Fans roll', side.fansRoll, fansMax], ['Expensive Mistakes roll', side.mistakesRoll, 6]] as const) {
    if (v != null && !(Number.isInteger(v) && v >= 1 && v <= max)) errors.push(`${label}: ${k} must be 1–${max}${max === 3 ? ' (a D3 after conceding)' : ''}.`);
  }
  for (const [id, v] of Object.entries(side.quitRolls ?? {})) {
    if (!team.players.some((p) => p.id === id) || !(Number.isInteger(v) && v >= 1 && v <= 6)) errors.push(`${label}: invalid quit roll.`);
  }
  if (side.mistakesLoss != null && (!Number.isFinite(side.mistakesLoss) || side.mistakesLoss < 0)) errors.push(`${label}: invalid Expensive Mistakes amount.`);
  if (side.otherCas != null && (!Number.isInteger(side.otherCas) || side.otherCas < 0)) errors.push(`${label}: invalid other casualties.`);
  if (side.winningsOverride != null && (!Number.isInteger(side.winningsOverride) || side.winningsOverride < 0 || side.winningsOverride > MAX_WINNINGS_OVERRIDE)) {
    errors.push(`${label}: winnings must be a whole amount from 0 to ${MAX_WINNINGS_OVERRIDE / 1000}k.`);
  }
  if (side.hireJourneymen != null) {
    const h = side.hireJourneymen;
    if (!Array.isArray(h) || h.some((j) => !j || !Number.isInteger(j.spp) || j.spp < 0 || j.spp > 60)) errors.push(`${label}: invalid Journeymen to hire.`);
    else if (h.length > nn(side.journeymen)) errors.push(`${label}: only Journeymen who played can be hired (${nn(side.journeymen)} played).`);
  }
  if (side.inducementSpend != null) {
    const v = side.inducementSpend;
    if (!Number.isInteger(v) || v < 0) errors.push(`${label}: invalid Treasury spent on inducements.`);
    else if (v > team.treasury) errors.push(`${label}: cannot spend ${v / 1000}k on inducements with ${team.treasury / 1000}k in the Treasury.`);
  }
  return errors;
}

/** The most a report may set a team's winnings to by hand (far above any game's real winnings). */
export const MAX_WINNINGS_OVERRIDE = 500_000;

export function validateReport(home: Team, away: Team, report: MatchReport, rules: Ruleset = DEFAULT_RULESET): string[] {
  if (!report || typeof report !== 'object') return ['Missing report.'];
  if (!report.home || !report.away) return ['Missing a team in the report.'];
  const errors = [
    ...validateSide(home, report.home, home.name, rules, mvpAllowance(report, 'home'), penalised(report, 'home')),
    ...validateSide(away, report.away, away.name, rules, mvpAllowance(report, 'away'), penalised(report, 'away')),
  ];
  if (!Number.isInteger(report.fanAttendance) || report.fanAttendance < 0 || report.fanAttendance > 40) errors.push('Fan attendance must be a whole number (0–40).');
  if (report.conceded && !['home', 'away'].includes(report.conceded)) errors.push('Invalid concession.');
  return errors;
}

export interface MatchApplication {
  home: Team;
  away: Team;
  score: [number, number];
  cas: [number, number];
  winner: 'home' | 'away' | null;
  homeLog: string[];
  awayLog: string[];
}

const k = (n: number) => `${n / 1000}k`;

/** Roll on the Expensive Mistakes table for a Treasury: the result, and how much gold it costs. */
export function rollExpensiveMistakes(treasury: number, rng: () => number = Math.random, d6?: number): { roll: number; result: string; loss: number; label: string } {
  const die = (n: number) => 1 + Math.floor(rng() * n);
  const roll = d6 ?? die(6);
  const result = expensiveMistake(treasury, roll);
  let loss = 0;
  let label: string = result;
  if (result === 'Minor Incident') { const d3 = die(3); loss = d3 * 10_000; label = `Minor Incident (D3=${d3})`; }
  // "lose half the gold in your Treasury, rounding down to the nearest 5,000": what is left is rounded down
  if (result === 'Major Incident') loss = treasury - Math.floor(treasury / 2 / 5_000) * 5_000;
  if (result === 'Catastrophe') { const a = die(6), b = die(6); loss = Math.max(0, treasury - (a + b) * 10_000); label = `Catastrophe (2D6=${a + b})`; }
  return { roll, result, loss, label: `${label}, rolled ${roll}` };
}

/** Could this D6 on the Expensive Mistakes table cost this much at this Treasury? */
export function mistakeLossFits(treasury: number, roll: number, loss: number): boolean {
  if (!Number.isInteger(roll) || roll < 1 || roll > 6) return false;
  const result = expensiveMistake(treasury, roll);
  if (result === 'Minor Incident') return [10_000, 20_000, 30_000].includes(loss);
  if (result === 'Major Incident') return loss === treasury - Math.floor(treasury / 2 / 5_000) * 5_000;
  if (result === 'Catastrophe') return Array.from({ length: 11 }, (_, i) => Math.max(0, treasury - (i + 2) * 10_000)).includes(loss);
  return loss === 0;
}

function applySide(
  team: Team, side: SideReport, result: 'W' | 'D' | 'L', winnings: number, rules: Ruleset, matchId: number,
  conceded: boolean, rng: () => number, friendly = false,
): string[] {
  const log: string[] = [];
  const sevens = rules.progression === 'sevens';
  const awards = teamAwards(team.rosterId, rules.sppAwards);
  // Players who were due to miss this game have now served it.
  const served = activePlayers(team).filter((p) => p.missNextGame && !p.tempRetired);
  for (const p of served) p.missNextGame = false;
  const eligible: string[] = [];

  for (const p of activePlayers(team)) {
    if (served.includes(p)) continue;
    const line = side.players[p.id] ?? {};
    // a Temporarily Retired player only plays if the report says so (as the report check assumes)
    if (line.played === false || (p.tempRetired && line.played !== true)) continue;
    p.career.games++;
    p.career.td += nn(line.td);
    p.career.cas += nn(line.cas);
    p.career.kills += nn(line.kills);
    p.career.cmp += nn(line.cmp);
    p.career.int += nn(line.int);
    p.career.ttm += nn(line.ttm);
    if (line.mvp) { p.career.mvp++; log.push(`MVP: #${p.number} ${p.name}.`); }
    // A team that concedes loses the SPP its players earned in the game.
    if (rules.progression === 'spp' && !conceded) {
      const spp = sppFor(line, awards);
      if (spp) p.sppEarned += spp;
    }
    applyInjury(team, p, line.injury ?? 'none', log);
    // Getting Even (BB2025 League Play): after a Seriously Hurt, Serious Injury or Lasting Injury, 4+ gains Hatred
    const inj = line.injury ?? 'none';
    if (rules.injuries === 'core' && p.status === 'active' && (inj === 'sh' || inj === 'si' || inj.startsWith('li-'))) {
      const roll = 1 + Math.floor(rng() * 6);
      if (roll >= 4) { p.pendingHatred = true; log.push(`Getting Even: #${p.number} ${p.name} rolled ${roll} and gains Hatred: choose a keyword of the player who caused the Casualty on the team page.`); }
      else log.push(`Getting Even: #${p.number} ${p.name} rolled ${roll}, no Hatred.`);
    }
  }
  if (conceded && rules.progression === 'spp') log.push('SPP earned in this game are lost (conceded).');
  // Sevens: any player not removed as a Casualty in this game may gain the skill, including those who sat it out.
  for (const p of activePlayers(team)) if (!(side.players[p.id]?.injury && side.players[p.id].injury !== 'none')) eligible.push(p.id);
  const key = result === 'W' ? 'w' : result === 'D' ? 'd' : 'l';
  team.record[key]++;
  if (friendly) { team.friendlyRecord ??= { w: 0, d: 0, l: 0 }; team.friendlyRecord[key]++; }

  // Inducements were paid for before the game.
  if (side.inducementSpend) {
    const spend = Math.min(team.treasury, side.inducementSpend);
    team.treasury -= spend;
    log.push(`Spent ${k(spend)} from the Treasury on inducements.`);
  }

  // 1. Winnings
  team.treasury += winnings;
  log.push(`Winnings ${k(winnings)}.`);

  // 2. Dedicated fans (1..max). A conceding team loses D3.
  const before = team.dedicatedFans;
  if (rules.dedicatedFansChange && conceded) {
    team.dedicatedFans = Math.max(1, team.dedicatedFans - (side.fansRoll ?? 1 + Math.floor(rng() * 3)));
  } else if (rules.dedicatedFansChange && result !== 'D') {
    // Nobody entered the roll: the site rolls it, so the step is never skipped.
    const roll = side.fansRoll ?? 1 + Math.floor(rng() * 6);
    if (side.fansRoll == null) log.push(`Dedicated Fans roll: ${roll} (rolled by the site).`);
    if (result === 'W' && roll >= team.dedicatedFans) team.dedicatedFans = Math.min(rules.dedicatedFansMax, team.dedicatedFans + 1);
    if (result === 'L' && roll < team.dedicatedFans) team.dedicatedFans = Math.max(1, team.dedicatedFans - 1);
  }
  if (team.dedicatedFans !== before) log.push(`Dedicated Fans ${before} → ${team.dedicatedFans}.`);

  // 3. Advancement
  if (sevens) {
    team.sevensTokens = [...(team.sevensTokens ?? []), { matchId, eligible }];
    log.push('Earned a Sevens advancement (one player gains a skill).');
  }

  // A conceding team's experienced players may quit (D6 for each with 3+ advancements: 1-3 quits).
  if (conceded) {
    for (const p of activePlayers(team).filter((x) => x.advancements.length >= POSTGAME.concessionQuitAdvancements)) {
      const roll = side.quitRolls?.[p.id] ?? 1 + Math.floor(rng() * 6);
      if (roll <= POSTGAME.concessionQuitOn) { p.status = 'retired'; log.push(`#${p.number} ${p.name} quit the team in disgust (rolled ${roll}).`); }
      else log.push(`#${p.number} ${p.name} stays despite the concession (rolled ${roll}).`);
    }
  }

  // 4. Hiring: Journeymen who played may join for their hiring fee, keeping the SPP they earned.
  const jpos = side.hireJourneymen?.length ? journeymanPosition(team.rosterId) : null;
  for (const j of jpos ? side.hireJourneymen! : []) {
    const sameType = activePlayers(team).filter((p) => p.positionId === jpos!.id).length;
    const why = activePlayers(team).length >= rules.maxPlayers ? `the roster is full (${rules.maxPlayers})`
      : sameType >= jpos!.max ? `the team already has ${jpos!.max} ${jpos!.name}s`
      : team.treasury < jpos!.cost ? `the Treasury has only ${k(team.treasury)} (${k(jpos!.cost)} needed)` : null;
    if (why) { log.push(`Could not hire a Journeyman: ${why}.`); continue; }
    team.treasury -= jpos!.cost;
    const p = newPlayer(team, jpos!.id, undefined, undefined, jpos!.cost);
    p.career.games = 1;
    if (rules.progression === 'spp' && !conceded) p.sppEarned = j.spp;
    team.players.push(p);
    log.push(`Hired a Journeyman as #${p.number} ${p.name} (${jpos!.name}) for ${k(jpos!.cost)}${p.sppEarned ? `, keeping ${p.sppEarned} SPP` : ''}.`);
  }

  // 5. Expensive Mistakes: judged on the treasury at this step (after winnings).
  if (rules.expensiveMistakes && team.treasury >= POSTGAME.expensiveMistakesThreshold) {
    // Not rolled on the report: the site rolls it, so the step is never skipped.
    // A loss rolled at the table is kept only if that roll could give it at this Treasury; otherwise the
    // site rolls the rest of the result itself (the D3 or 2D6) from the reported D6.
    const m = side.mistakesRoll != null && side.mistakesLoss != null && mistakeLossFits(team.treasury, side.mistakesRoll, side.mistakesLoss)
      ? { loss: side.mistakesLoss, label: side.mistakesLabel ?? `rolled ${side.mistakesRoll}` }
      : rollExpensiveMistakes(team.treasury, rng, side.mistakesRoll ?? undefined);
    const loss = Math.min(team.treasury, m.loss);
    team.treasury -= loss;
    const byUs = side.mistakesRoll == null ? ', rolled by the site' : '';
    log.push(loss ? `Expensive Mistakes (${m.label}${byUs}): lost ${k(loss)}.` : `Expensive Mistakes (${m.label}${byUs}): nothing lost.`);
  }
  if (served.length) log.push(`${served.length} player(s) back from injury.`);
  if (side.journeymen) log.push(`Fielded ${side.journeymen} Journeymen.`);
  if (side.otherCas) log.push(`${side.otherCas} other casualt${side.otherCas > 1 ? 'ies' : 'y'} (crowd, secret weapons…).`);
  return log;
}

/** A Lasting Injury that cannot lower the characteristic any further counts as Seriously Hurt instead. */
function canReduce(team: Team, p: Player, stat: StatKey) {
  const prof = playerProfile(team, p);
  switch (stat) {
    case 'MA': return prof.ma > 1;
    case 'ST': return prof.st > 1;
    case 'AV': return prof.av > 3;
    case 'AG': return prof.ag < 6;
    case 'PA': return positionFor(team, p).pa != null && (prof.pa ?? 6) < 6;
  }
}

function applyInjury(team: Team, p: Player, code: InjuryCode, log: string[]) {
  const who = `#${p.number} ${p.name}`;
  switch (code) {
    case 'none':
    case 'bh':
      return;
    case 'sh':
      p.missNextGame = true;
      log.push(`${who} Seriously Hurt (misses next game).`);
      return;
    case 'si':
      p.missNextGame = true;
      p.injuries.push({ kind: 'niggling', label: 'Niggling Injury' });
      log.push(`${who} Serious Injury (Niggling Injury, misses next game).`);
      return;
    case 'dead':
      p.status = 'dead';
      log.push(`${who} was killed. RIP.`);
      return;
    default: {
      const stat = code.slice(3) as StatKey;
      const li = LASTING_INJURIES.find((l) => l.stat === stat)!;
      p.missNextGame = true;
      if (!canReduce(team, p, stat)) {
        log.push(`${who} Lasting Injury (${li.label}) cannot lower ${stat} any further: Seriously Hurt instead, misses next game.`);
        return;
      }
      p.injuries.push({ kind: 'stat', stat, label: li.label });
      log.push(`${who} Lasting Injury: ${li.label}, misses next game.`);
    }
  }
}

export function applyMatch(
  homeIn: Team, awayIn: Team, report: MatchReport, rules: Ruleset = DEFAULT_RULESET, matchId = 0, rng: () => number = Math.random,
  /** Multiplies computed winnings, e.g. 2 for play-off games (winnings typed in by hand are kept as they are). */
  winningsFactor = 1,
  opts: { friendly?: boolean } = {},
): MatchApplication {
  const errors = validateReport(homeIn, awayIn, report, rules);
  if (errors.length) throw new RuleError('Invalid match report.', errors);
  const home = structuredClone(homeIn);
  const away = structuredClone(awayIn);
  const score = finalScore(report);
  const cas: [number, number] = [sideCas(report.home), sideCas(report.away)];
  let winner: 'home' | 'away' | null = score[0] > score[1] ? 'home' : score[1] > score[0] ? 'away' : null;
  if (report.conceded) winner = report.conceded === 'home' ? 'away' : 'home';
  // BB2025 League Play: a friendly awards no SPP or winnings, every Casualty counts as Badly Hurt and
  // players due to miss a game still miss the next one, so the teams are left exactly as they were.
  if (opts.friendly && rules.friendliesCount === false) {
    const note = 'Friendly: no SPP, winnings or lasting injuries; the team is unchanged.';
    return { home, away, score, cas, winner, homeLog: [note], awayLog: [note] };
  }
  const res = (s: 'home' | 'away') => (winner === null ? 'D' : winner === s ? 'W' : 'L') as 'W' | 'D' | 'L';
  const won = (s: 'home' | 'away') => computeWinnings(report, s, rules) * (report[s].winningsOverride != null ? 1 : winningsFactor);
  const homeLog = applySide(home, report.home, res('home'), won('home'), rules, matchId, penalised(report, 'home'), rng, !!opts.friendly);
  const awayLog = applySide(away, report.away, res('away'), won('away'), rules, matchId, penalised(report, 'away'), rng, !!opts.friendly);
  if (winningsFactor !== 1) for (const l of [homeLog, awayLog]) l.unshift(`Play-off game: winnings x${winningsFactor}.`);
  if (report.conceded) (report.conceded === 'home' ? homeLog : awayLog).unshift(report.concededWithoutPenalty ? 'Conceded without penalty (could not field 3 players).' : 'Conceded the match.');
  return { home, away, score, cas, winner, homeLog, awayLog };
}
