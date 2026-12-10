/** Match report validation and the post-game sequence. */
import { LASTING_INJURIES, POSTGAME } from './config.ts';
import { DEFAULT_RULESET, type Ruleset, type SppAwards } from './ruleset.ts';
import { activePlayers, RuleError } from './engine.ts';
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
  /** Fan Factor rolled at kick-off (D6 + Dedicated Fans), used for fan attendance. */
  fanFactor?: number;
  /** True if any player of this team was found Stalling (loses the +1 winnings bonus). */
  stalled?: boolean;
  /** D6 rolled for the Dedicated Fans update. */
  fansRoll?: number | null;
  /** If set, overrides the computed winnings. */
  winningsOverride?: number | null;
  /** Expensive Mistakes outcome. */
  mistakesRoll?: number | null;
  mistakesLoss?: number;
  mistakesLabel?: string;
  /** Casualties not credited to a player (crowd, secret weapons...) — counts for CAS difference only. */
  otherCas?: number;
  /** Journeymen used this game (not tracked on the roster). */
  journeymen?: number;
}

export interface MatchReport {
  home: SideReport;
  away: SideReport;
  /** Total fan attendance = both teams' Fan Factor. */
  fanAttendance: number;
  conceded?: 'home' | 'away' | null;
  /** For knockout draws: who advanced (e.g. after a penalty shoot-out). */
  knockoutWinner?: 'home' | 'away' | null;
  notes?: string;
}

const nn = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function sideScore(side: SideReport) {
  return Object.values(side.players).reduce((s, l) => s + nn(l.td), 0);
}
export function sideCas(side: SideReport) {
  return Object.values(side.players).reduce((s, l) => s + nn(l.cas), 0) + nn(side.otherCas);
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
  if (report.conceded === side) return 0;
  const tds = sideScore(mine);
  if (report.conceded) return (nn(report.fanAttendance) + tds) * rules.winningsPerUnit;
  return (nn(report.fanAttendance) / 2 + tds + (mine.stalled ? 0 : 1)) * rules.winningsPerUnit;
}

function validateSide(team: Team, side: SideReport, label: string, rules: Ruleset): string[] {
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
  if (mvps > POSTGAME.mvpPerTeam) errors.push(`${label}: only ${POSTGAME.mvpPerTeam} MVP allowed.`);
  for (const [k, v] of [['Dedicated Fans roll', side.fansRoll], ['Expensive Mistakes roll', side.mistakesRoll]] as const) {
    if (v != null && !(Number.isInteger(v) && v >= 1 && v <= 6)) errors.push(`${label}: ${k} must be 1–6.`);
  }
  if (side.mistakesLoss != null && (!Number.isFinite(side.mistakesLoss) || side.mistakesLoss < 0)) errors.push(`${label}: invalid Expensive Mistakes amount.`);
  if (side.otherCas != null && (!Number.isInteger(side.otherCas) || side.otherCas < 0)) errors.push(`${label}: invalid other casualties.`);
  return errors;
}

export function validateReport(home: Team, away: Team, report: MatchReport, rules: Ruleset = DEFAULT_RULESET): string[] {
  if (!report || typeof report !== 'object') return ['Missing report.'];
  const errors = [...validateSide(home, report.home, home.name, rules), ...validateSide(away, report.away, away.name, rules)];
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

function applySide(
  team: Team, side: SideReport, result: 'W' | 'D' | 'L', winnings: number, rules: Ruleset, matchId: number,
): string[] {
  const log: string[] = [];
  const sevens = rules.progression === 'sevens';
  const treasuryBefore = team.treasury;
  // Players who were due to miss this game have now served it.
  const served = activePlayers(team).filter((p) => p.missNextGame);
  for (const p of served) p.missNextGame = false;
  const eligible: string[] = [];

  for (const p of activePlayers(team)) {
    if (served.includes(p)) continue;
    const line = side.players[p.id] ?? {};
    if (line.played === false) continue;
    p.career.games++;
    p.career.td += nn(line.td);
    p.career.cas += nn(line.cas);
    p.career.kills += nn(line.kills);
    p.career.cmp += nn(line.cmp);
    p.career.int += nn(line.int);
    p.career.ttm += nn(line.ttm);
    if (line.mvp) { p.career.mvp++; log.push(`MVP: #${p.number} ${p.name}.`); }
    if (rules.progression === 'spp') {
      const spp = sppFor(line, rules.sppAwards);
      if (spp) p.sppEarned += spp;
    }
    const injury = line.injury ?? 'none';
    applyInjury(p, injury, log);
    if (injury === 'none') eligible.push(p.id);
  }
  if (result === 'W') team.record.w++;
  else if (result === 'D') team.record.d++;
  else team.record.l++;

  // 1. Winnings
  team.treasury += winnings;
  log.push(`Winnings ${k(winnings)}.`);

  // 2. Dedicated fans (1..max)
  const before = team.dedicatedFans;
  if (rules.dedicatedFansChange && side.fansRoll != null) {
    if (result === 'W' && side.fansRoll >= team.dedicatedFans) team.dedicatedFans = Math.min(rules.dedicatedFansMax, team.dedicatedFans + 1);
    if (result === 'L' && side.fansRoll < team.dedicatedFans) team.dedicatedFans = Math.max(1, team.dedicatedFans - 1);
  }
  if (team.dedicatedFans !== before) log.push(`Dedicated Fans ${before} → ${team.dedicatedFans}.`);

  // 3. Advancement
  if (sevens) {
    team.sevensTokens = [...(team.sevensTokens ?? []), { matchId, eligible }];
    log.push('Earned a Sevens advancement (one player gains a skill).');
  }

  // 5. Expensive mistakes (judged on the treasury before this game's winnings)
  if (rules.expensiveMistakes && side.mistakesLoss) {
    const loss = Math.min(treasuryBefore, team.treasury, side.mistakesLoss);
    team.treasury -= loss;
    log.push(`Expensive Mistakes${side.mistakesLabel ? ` (${side.mistakesLabel})` : ''}: lost ${k(loss)}.`);
  }
  if (served.length) log.push(`${served.length} player(s) back from injury.`);
  if (side.journeymen) log.push(`Fielded ${side.journeymen} Journeymen.`);
  return log;
}

function applyInjury(p: Player, code: InjuryCode, log: string[]) {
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
      p.injuries.push({ kind: 'stat', stat, label: li.label });
      log.push(`${who} Lasting Injury: ${li.label}, misses next game.`);
    }
  }
}

export function applyMatch(
  homeIn: Team, awayIn: Team, report: MatchReport, rules: Ruleset = DEFAULT_RULESET, matchId = 0,
): MatchApplication {
  const errors = validateReport(homeIn, awayIn, report, rules);
  if (errors.length) throw new RuleError('Invalid match report.', errors);
  const home = structuredClone(homeIn);
  const away = structuredClone(awayIn);
  const score: [number, number] = [sideScore(report.home), sideScore(report.away)];
  const cas: [number, number] = [sideCas(report.home), sideCas(report.away)];
  let winner: 'home' | 'away' | null = score[0] > score[1] ? 'home' : score[1] > score[0] ? 'away' : null;
  if (report.conceded) winner = report.conceded === 'home' ? 'away' : 'home';
  const res = (s: 'home' | 'away') => (winner === null ? 'D' : winner === s ? 'W' : 'L') as 'W' | 'D' | 'L';
  const homeLog = applySide(home, report.home, res('home'), computeWinnings(report, 'home', rules), rules, matchId);
  const awayLog = applySide(away, report.away, res('away'), computeWinnings(report, 'away', rules), rules, matchId);
  if (report.conceded) (report.conceded === 'home' ? homeLog : awayLog).unshift('Conceded the match.');
  return { home, away, score, cas, winner, homeLog, awayLog };
}
