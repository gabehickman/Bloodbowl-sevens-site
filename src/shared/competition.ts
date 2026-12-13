/** Competition settings, scheduling and standings. Independent of the Blood Bowl rules data. */
import { cleanStages, legacyStages, type StageConfig } from './stages.ts';

/** The short format name stored with a competition: the legacy three, a single stage type, or 'staged'. */
export type CompetitionFormat = string;

/** What breaks a tie on points, in the order the commissioner chooses. */
export type Tiebreaker = 'h2h' | 'td_diff' | 'cas_diff' | 'td_for' | 'cas_for' | 'td_against' | 'wins' | 'sos' | 'buchholz_cut' | 'sb' | 'bonus';
export const TIEBREAKERS: Tiebreaker[] = ['h2h', 'td_diff', 'cas_diff', 'td_for', 'cas_for', 'td_against', 'wins', 'sos', 'buchholz_cut', 'sb', 'bonus'];
export const TIEBREAKER_LABEL: Record<Tiebreaker, string> = {
  h2h: 'Head to head (points in games between the tied teams)',
  td_diff: 'Touchdown difference',
  cas_diff: 'Casualty difference',
  td_for: 'Touchdowns scored',
  cas_for: 'Casualties caused',
  td_against: 'Fewest touchdowns conceded',
  wins: 'Most wins',
  sos: 'Buchholz / strength of schedule (opponents\' points added up)',
  buchholz_cut: 'Buchholz cut 1 (opponents\' points, leaving out the weakest opponent)',
  sb: 'Sonneborn-Berger (points of the opponents you beat, plus half for draws)',
  bonus: 'Bonus points',
};

/** Common points schemes: the rulebook's, the NAF's default, and the old Living Rulebook alternative. */
export const POINTS_PRESETS: { name: string; points: { win: number; draw: number; loss: number } }[] = [
  { name: '3 / 1 / 0 (Blood Bowl rulebook)', points: { win: 3, draw: 1, loss: 0 } },
  { name: '2 / 1 / 0 (NAF tournaments)', points: { win: 2, draw: 1, loss: 0 } },
  { name: '5 / 3 / 1 (Living Rulebook alternative)', points: { win: 5, draw: 3, loss: 1 } },
];
export const DEFAULT_TIEBREAKERS: Tiebreaker[] = ['td_diff', 'cas_diff', 'td_for'];

/** Bonus league points (0 = off), as used by many leagues and tournaments. */
export interface Bonus {
  /** +td points for scoring at least tdAt touchdowns in a game. */
  tdAt: number;
  td: number;
  /** +cas points for causing at least casAt casualties. */
  casAt: number;
  cas: number;
  /** For conceding no touchdowns (BB2025 optional bonus). */
  cleanSheet: number;
  /** For losing by exactly one touchdown. */
  narrowLoss: number;
  /** Taken off a team that concedes. */
  concede: number;
}

export interface CompetitionSettings {
  /** Points for a win / draw / loss (league + open formats). */
  points: { win: number; draw: number; loss: number };
  /** League: play everyone once or twice. */
  rounds: 1 | 2;
  /** Max number of teams allowed to join (0 = unlimited). */
  maxTeams: number;
  /** How many teams one coach may enter (0 = no limit). */
  maxTeamsPerCoach: number;
  /** Legacy (before maxTeamsPerCoach): true meant one team per coach. */
  oneTeamPerCoach?: boolean;
  /** Restrict joining to these roster ids (empty = all). */
  allowedRosters: string[];
  /** Max Team Value allowed to join/play (0 = unlimited). */
  maxTeamValue: number;
  /** Min Team Value needed to join (0 = none). */
  minTeamValue: number;
  /** Tiers of the league's tier list that may enter (0 = team types with no tier; empty = all). */
  allowedTiers: number[];
  /** Team Value cap per tier (tier number → cap); a tier without one uses maxTeamValue. */
  tierMaxTeamValue: Record<number, number>;
  /** Whether the opponent must confirm a submitted result before it is applied. */
  requireConfirmation: boolean;
  description: string;
  /** Play-by dates: round number → 'YYYY-MM-DD' (league and knockout rounds). */
  deadlines: Record<number, string>;
  bonus: Bonus;
  /** Touchdowns credited to the winner of a walkover (forfeit), against 0. */
  walkoverScore: number;
  /** BB2025 lets bonus points either count in the table or only break ties. */
  bonusInPoints: boolean;
  tiebreakers: Tiebreaker[];
  /** Commissioner's points deductions or awards, e.g. -3 for ducking games (BB2020). */
  adjustments: PointsAdjustment[];
  /** The format: the stages played in order. */
  stages: StageConfig[];
  /** Winnings in play-off games are multiplied by this (the 2009 rulebook doubles them). */
  playoffWinnings: number;
  /** Squad event: teams entered as squads; the squad table adds up its teams' results. */
  squads: Squad[];
  /** Rounds are held until the commissioner opens them, so teams cannot play ahead (BB2, BB3). */
  holdRounds: boolean;
  /** With holdRounds: the last round open for play (rounds are numbered through the whole competition). */
  openRound: number;
  /** A team that concedes this many games is suspended from the competition until the commissioner lifts it (0 = off; BB2 Champion Ladder). */
  concessionLimit: number;
  /** Concessions already dealt with by the commissioner, by team: a suspension counts only those after. */
  concessionsForgiven: Record<number, number>;
  /** The Team Value cap is checked again before each game, not only on entry (BB3). */
  tvCheckAtKickoff: boolean;
}

export interface Squad { name: string; teamIds: number[] }

export interface PointsAdjustment { teamId: number; points: number; reason: string; stage: number }

export const DEFAULT_SETTINGS: CompetitionSettings = {
  points: { win: 3, draw: 1, loss: 0 },
  rounds: 1,
  maxTeams: 0,
  maxTeamsPerCoach: 1,
  allowedRosters: [],
  maxTeamValue: 0,
  minTeamValue: 0,
  allowedTiers: [],
  tierMaxTeamValue: {},
  requireConfirmation: true,
  description: '',
  deadlines: {},
  bonus: { tdAt: 0, td: 0, casAt: 0, cas: 0, cleanSheet: 0, narrowLoss: 0, concede: 0 },
  walkoverScore: 2,
  bonusInPoints: true,
  tiebreakers: DEFAULT_TIEBREAKERS,
  adjustments: [],
  stages: legacyStages('league'),
  playoffWinnings: 1,
  squads: [],
  holdRounds: false,
  openRound: 0,
  concessionLimit: 0,
  concessionsForgiven: {},
  tvCheckAtKickoff: false,
};

/** A map of small whole numbers keyed by a whole number (team → count). */
function cleanCounts(raw: unknown, max: number): Record<number, number> {
  const out: Record<number, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 500)) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 0 && typeof v === 'number' && Number.isInteger(v) && v >= 0) out[n] = Math.min(v, max);
  }
  return out;
}

/** Is this round open for play? Always, unless the competition holds rounds; games with no round (open play, ladders) always are. */
export function roundOpen(s: Pick<CompetitionSettings, 'holdRounds' | 'openRound'>, round: number | null | undefined): boolean {
  return !s.holdRounds || !round || round <= s.openRound;
}

/** Teams-per-coach limit, honouring settings saved before the limit was a number. */
export function teamsPerCoachLimit(s: Partial<CompetitionSettings>): number {
  if (typeof s.maxTeamsPerCoach === 'number' && Number.isFinite(s.maxTeamsPerCoach)) return Math.max(0, Math.floor(s.maxTeamsPerCoach));
  return s.oneTeamPerCoach === false ? 0 : 1;
}

/** Per-tier Team Value caps: only tiers 1–8 with a cap above 0. */
function cleanTierCaps(raw: unknown): Record<number, number> {
  const out: Record<number, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [t, cap] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(t);
    if (Number.isInteger(n) && n >= 1 && n <= 8 && typeof cap === 'number' && Number.isInteger(cap) && cap > 0) out[n] = cap;
  }
  return out;
}

const wholeNumber = (v: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? Math.min(v, max) : fallback;

/**
 * Settings as stored, with every field checked: anything missing or nonsensical falls back to the
 * default, and settings saved before the teams-per-coach limit was a number are converted.
 */
export function cleanSettings(raw: unknown, format = 'league'): CompetitionSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof CompetitionSettings, unknown>>;
  const d = DEFAULT_SETTINGS;
  const pts = (v.points && typeof v.points === 'object' ? v.points : {}) as Record<string, unknown>;
  const bonus = (v.bonus && typeof v.bonus === 'object' ? v.bonus : {}) as Record<string, unknown>;
  const rounds: 1 | 2 = v.rounds === 2 ? 2 : 1;
  const tiebreakers = Array.isArray(v.tiebreakers)
    ? [...new Set(v.tiebreakers.filter((t): t is Tiebreaker => TIEBREAKERS.includes(t as Tiebreaker)))]
    : DEFAULT_TIEBREAKERS;
  const perCoach = typeof v.maxTeamsPerCoach === 'number' ? wholeNumber(v.maxTeamsPerCoach, d.maxTeamsPerCoach, 99)
    : v.oneTeamPerCoach === false ? 0 : d.maxTeamsPerCoach;
  return {
    points: { win: wholeNumber(pts.win, d.points.win, 99), draw: wholeNumber(pts.draw, d.points.draw, 99), loss: wholeNumber(pts.loss, d.points.loss, 99) },
    rounds,
    maxTeams: wholeNumber(v.maxTeams, d.maxTeams, 999),
    maxTeamsPerCoach: perCoach,
    allowedRosters: Array.isArray(v.allowedRosters) ? v.allowedRosters.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
    maxTeamValue: wholeNumber(v.maxTeamValue, d.maxTeamValue),
    minTeamValue: wholeNumber(v.minTeamValue, d.minTeamValue),
    allowedTiers: Array.isArray(v.allowedTiers)
      ? [...new Set(v.allowedTiers.filter((t): t is number => Number.isInteger(t) && (t as number) >= 0 && (t as number) <= 8))].sort((a, b) => a - b)
      : [],
    tierMaxTeamValue: cleanTierCaps(v.tierMaxTeamValue),
    requireConfirmation: typeof v.requireConfirmation === 'boolean' ? v.requireConfirmation : d.requireConfirmation,
    description: typeof v.description === 'string' ? v.description.slice(0, 2000) : d.description,
    deadlines: cleanDeadlines(v.deadlines),
    bonus: {
      tdAt: wholeNumber(bonus.tdAt, 0, 20), td: wholeNumber(bonus.td, 0, 20), casAt: wholeNumber(bonus.casAt, 0, 20), cas: wholeNumber(bonus.cas, 0, 20),
      cleanSheet: wholeNumber(bonus.cleanSheet, 0, 20), narrowLoss: wholeNumber(bonus.narrowLoss, 0, 20), concede: wholeNumber(bonus.concede, 0, 20),
    },
    walkoverScore: wholeNumber(v.walkoverScore, d.walkoverScore, 10),
    bonusInPoints: typeof v.bonusInPoints === 'boolean' ? v.bonusInPoints : true,
    tiebreakers,
    adjustments: Array.isArray(v.adjustments) ? v.adjustments.flatMap((a): PointsAdjustment[] => {
      const x = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
      const points = typeof x.points === 'number' && Number.isInteger(x.points) ? Math.max(-99, Math.min(99, x.points)) : 0;
      if (typeof x.teamId !== 'number' || !points) return [];
      return [{ teamId: x.teamId, points, reason: typeof x.reason === 'string' ? x.reason.slice(0, 200) : '', stage: wholeNumber(x.stage, 0, 10) }];
    }).slice(0, 200) : [],
    stages: cleanStages(v.stages) ?? legacyStages(format, rounds),
    playoffWinnings: Math.max(1, wholeNumber(v.playoffWinnings, 1, 3)),
    squads: cleanSquads(v.squads),
    holdRounds: typeof v.holdRounds === 'boolean' ? v.holdRounds : false,
    openRound: wholeNumber(v.openRound, 0, 999),
    concessionLimit: wholeNumber(v.concessionLimit, 0, 20),
    concessionsForgiven: cleanCounts(v.concessionsForgiven, 999),
    tvCheckAtKickoff: typeof v.tvCheckAtKickoff === 'boolean' ? v.tvCheckAtKickoff : false,
  };
}

/** Squads as stored: named, at least one team each, no team in two squads. */
function cleanSquads(raw: unknown): Squad[] {
  if (!Array.isArray(raw)) return [];
  const used = new Set<number>();
  return raw.slice(0, 64).flatMap((q): Squad[] => {
    const x = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>;
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 60) : '';
    const teamIds = (Array.isArray(x.teamIds) ? x.teamIds : []).filter((t): t is number => typeof t === 'number' && Number.isInteger(t) && !used.has(t)).slice(0, 16);
    teamIds.forEach((t) => used.add(t));
    return name && teamIds.length ? [{ name, teamIds }] : [];
  });
}

/** A real calendar date written YYYY-MM-DD. */
export function isDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function cleanDeadlines(raw: unknown): Record<number, string> {
  const out: Record<number, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const round = Number(k);
    if (Number.isInteger(round) && round >= 1 && round <= 200 && isDate(v)) out[round] = v;
  }
  return out;
}

/** Whether a round's play-by date has passed (the day after it, local to the given "today"). */
export function isOverdue(deadline: string | null | undefined, today: string): boolean {
  return !!deadline && today > deadline;
}

export interface Fixture { round: number; home: number; away: number }

/** Circle-method round robin, played `legs` times (home and away swap each leg). Byes are dropped. */
export function roundRobin(teamIds: number[], legs = 1): Fixture[] {
  const ids: (number | null)[] = [...teamIds];
  if (ids.length < 2) return [];
  if (ids.length % 2 === 1) ids.push(null);
  const n = ids.length;
  const out: Fixture[] = [];
  let arr = [...ids];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a === null || b === null) continue;
      // alternate home/away for fairness
      const flip = (r + i) % 2 === 1;
      out.push({ round: r + 1, home: flip ? b : a, away: flip ? a : b });
    }
    // rotate all but the first
    arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
  }
  const first = [...out];
  for (let leg = 1; leg < legs; leg++) {
    out.push(...first.map((f) => ({ round: f.round + leg * (n - 1), home: leg % 2 ? f.away : f.home, away: leg % 2 ? f.home : f.away })));
  }
  return out;
}

/** First round of a single-elimination bracket. Byes go to the first seeds. */
export function knockoutFirstRound(teamIds: number[]): { fixtures: Fixture[]; byes: number[] } {
  let size = 1;
  while (size < teamIds.length) size *= 2;
  const byeCount = size - teamIds.length;
  const byes = teamIds.slice(0, byeCount);
  const playing = teamIds.slice(byeCount);
  const fixtures: Fixture[] = [];
  for (let i = 0; i < playing.length / 2; i++) {
    fixtures.push({ round: 1, home: playing[i], away: playing[playing.length - 1 - i] });
  }
  return { fixtures, byes };
}

export interface ResultRow {
  home: number;
  away: number;
  homeScore: number;
  awayScore: number;
  homeCas: number;
  awayCas: number;
  /** Team that conceded, if any (counts as a loss for them and win for the opponent). */
  concededBy?: number | null;
  /** A walkover: counts for the table, but no game was played. */
  walkover?: boolean;
  /** An unplayed game scored as a loss for both teams (the rulebook's default). */
  bothLose?: boolean;
}

export interface Standing {
  teamId: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  tdFor: number;
  tdAgainst: number;
  casFor: number;
  casAgainst: number;
  points: number;
  /** Bonus points included in `points`. */
  bonus: number;
  /** Byes (Swiss), counted in `points` but not as games played. */
  byes: number;
  /** Strength of schedule: the points of every opponent faced. */
  sos: number;
}

export function outcomeFor(r: ResultRow, teamId: number): 'W' | 'D' | 'L' {
  if (r.bothLose) return 'L';
  if (r.concededBy != null) return r.concededBy === teamId ? 'L' : 'W';
  const mine = teamId === r.home ? r.homeScore : r.awayScore;
  const theirs = teamId === r.home ? r.awayScore : r.homeScore;
  return mine > theirs ? 'W' : mine < theirs ? 'L' : 'D';
}

export interface StandingsOptions {
  bonus?: Bonus;
  tiebreakers?: Tiebreaker[];
  /** Byes and what each is worth (Swiss). */
  byes?: { team: number; points: number }[];
  /** Final order when everything else is level (seed order); team id otherwise. */
  seedOrder?: number[];
  /** Teams that withdrew: always listed last. */
  withdrawn?: number[];
  /** Teams that have played fewer than this many games are ranked below those that have. */
  minGames?: number;
  /** Bonus points count in the table (true, the default) or only as a tie-breaker. */
  bonusInPoints?: boolean;
  /** Commissioner's points changes, by team. */
  adjust?: Record<number, number>;
}

const pointsFor = (r: ResultRow, id: number, pts: CompetitionSettings['points'], bonus?: Bonus) => {
  const o = outcomeFor(r, id);
  let p = o === 'W' ? pts.win : o === 'D' ? pts.draw : pts.loss;
  let extra = 0;
  if (bonus && !r.walkover) {
    const home = id === r.home;
    const td = home ? r.homeScore : r.awayScore;
    const against = home ? r.awayScore : r.homeScore;
    const cas = home ? r.homeCas : r.awayCas;
    if (bonus.tdAt && bonus.td && td >= bonus.tdAt) extra += bonus.td;
    if (bonus.casAt && bonus.cas && cas >= bonus.casAt) extra += bonus.cas;
    if (bonus.cleanSheet && against === 0 && r.concededBy !== id) extra += bonus.cleanSheet;
    if (bonus.narrowLoss && o === 'L' && r.concededBy == null && against - td === 1) extra += bonus.narrowLoss;
    if (bonus.concede && r.concededBy === id) extra -= bonus.concede;
  }
  if (bonus?.concede && r.walkover && r.concededBy === id) extra -= bonus.concede;
  p += extra;
  return { points: p, bonus: extra };
};

/**
 * League table. Points first, then the chosen tie-breakers in order (head to head is worked out
 * among just the teams still level at that point), then seed order.
 */
export function standings(teamIds: number[], results: ResultRow[], points = DEFAULT_SETTINGS.points, opts: StandingsOptions = {}): Standing[] {
  const table = new Map<number, Standing>();
  for (const id of teamIds) {
    table.set(id, { teamId: id, played: 0, won: 0, drawn: 0, lost: 0, tdFor: 0, tdAgainst: 0, casFor: 0, casAgainst: 0, points: 0, bonus: 0, byes: 0, sos: 0 });
  }
  const mine = results.filter((r) => table.has(r.home) && table.has(r.away));
  for (const r of results) {
    for (const id of [r.home, r.away]) {
      const s = table.get(id);
      if (!s) continue;
      const home = id === r.home;
      s.played++;
      s.tdFor += home ? r.homeScore : r.awayScore;
      s.tdAgainst += home ? r.awayScore : r.homeScore;
      s.casFor += home ? r.homeCas : r.awayCas;
      s.casAgainst += home ? r.awayCas : r.homeCas;
      const o = outcomeFor(r, id);
      if (o === 'W') s.won++;
      else if (o === 'D') s.drawn++;
      else s.lost++;
      const p = pointsFor(r, id, points, opts.bonus);
      s.points += opts.bonusInPoints === false ? p.points - p.bonus : p.points;
      s.bonus += p.bonus;
    }
  }
  for (const b of opts.byes ?? []) {
    const s = table.get(b.team);
    if (s) { s.byes++; s.points += b.points; }
  }
  for (const [id, n] of Object.entries(opts.adjust ?? {})) {
    const s = table.get(Number(id));
    if (s) s.points += n;
  }
  // Buchholz (sos), Buchholz cut 1 and Sonneborn-Berger all use the opponents' final points
  const faced = new Map<number, { points: number; outcome: 'W' | 'D' | 'L' }[]>();
  for (const r of results) {
    const h = table.get(r.home);
    const a = table.get(r.away);
    if (!h || !a) continue;
    h.sos += a.points; a.sos += h.points;
    faced.set(h.teamId, [...(faced.get(h.teamId) ?? []), { points: a.points, outcome: outcomeFor(r, h.teamId) }]);
    faced.set(a.teamId, [...(faced.get(a.teamId) ?? []), { points: h.points, outcome: outcomeFor(r, a.teamId) }]);
  }
  const buchholzCut = (id: number) => {
    const list = (faced.get(id) ?? []).map((f) => f.points);
    return list.length > 1 ? list.reduce((x, y) => x + y, 0) - Math.min(...list) : list.reduce((x, y) => x + y, 0);
  };
  const sonnebornBerger = (id: number) => (faced.get(id) ?? []).reduce((t, f) => t + (f.outcome === 'W' ? f.points : f.outcome === 'D' ? f.points / 2 : 0), 0);
  const seed = new Map((opts.seedOrder ?? []).map((id, i) => [id, i]));
  const withdrawn = new Set(opts.withdrawn ?? []);
  const metric = (s: Standing, t: Tiebreaker | 'points'): number => {
    switch (t) {
      case 'points': return s.points;
      case 'td_diff': return s.tdFor - s.tdAgainst;
      case 'cas_diff': return s.casFor - s.casAgainst;
      case 'td_for': return s.tdFor;
      case 'cas_for': return s.casFor;
      case 'td_against': return -s.tdAgainst;
      case 'wins': return s.won;
      case 'sos': return s.sos;
      case 'buchholz_cut': return buchholzCut(s.teamId);
      case 'sb': return sonnebornBerger(s.teamId);
      case 'bonus': return s.bonus;
      default: return 0;
    }
  };
  const h2h = (id: number, group: Set<number>) => {
    let p = 0;
    for (const r of mine) if (group.has(r.home) && group.has(r.away) && (r.home === id || r.away === id)) p += pointsFor(r, id, points).points;
    return p;
  };
  const order = (rows: Standing[], criteria: (Tiebreaker | 'points')[]): Standing[] => {
    if (rows.length < 2) return rows;
    if (!criteria.length) return [...rows].sort((a, b) => (seed.get(a.teamId) ?? Infinity) - (seed.get(b.teamId) ?? Infinity) || a.teamId - b.teamId);
    const [c, ...rest] = criteria;
    const group = new Set(rows.map((r) => r.teamId));
    const value = new Map(rows.map((r) => [r.teamId, c === 'h2h' ? h2h(r.teamId, group) : metric(r, c)]));
    const buckets = new Map<number, Standing[]>();
    for (const r of rows) {
      const v = value.get(r.teamId)!;
      buckets.set(v, [...(buckets.get(v) ?? []), r]);
    }
    return [...buckets.entries()].sort((a, b) => b[0] - a[0]).flatMap(([, list]) => order(list, rest));
  };
  const all = [...table.values()];
  const tiers = [
    all.filter((s) => !withdrawn.has(s.teamId) && (!opts.minGames || s.played >= opts.minGames)),
    all.filter((s) => !withdrawn.has(s.teamId) && opts.minGames && s.played < opts.minGames),
    all.filter((s) => withdrawn.has(s.teamId)),
  ];
  const criteria: (Tiebreaker | 'points')[] = ['points', ...(opts.tiebreakers ?? DEFAULT_TIEBREAKERS)];
  return tiers.flatMap((t) => order(t, criteria));
}

export interface SquadStanding { name: string; teamIds: number[]; played: number; won: number; drawn: number; lost: number; tdFor: number; tdAgainst: number; casFor: number; casAgainst: number; points: number }

/** The squad table: each squad's teams' results added up (NAF squad events), best first. */
export function squadStandings(squads: Squad[], table: Standing[]): SquadStanding[] {
  const row = new Map(table.map((r) => [r.teamId, r]));
  const keys = ['played', 'won', 'drawn', 'lost', 'tdFor', 'tdAgainst', 'casFor', 'casAgainst', 'points'] as const;
  return squads.map((q) => {
    const out: SquadStanding = { name: q.name, teamIds: q.teamIds, played: 0, won: 0, drawn: 0, lost: 0, tdFor: 0, tdAgainst: 0, casFor: 0, casAgainst: 0, points: 0 };
    for (const t of q.teamIds) { const r = row.get(t); if (r) for (const k of keys) out[k] += r[k]; }
    return out;
  }).sort((a, b) => b.points - a.points || (b.tdFor - b.tdAgainst) - (a.tdFor - a.tdAgainst) || (b.casFor - b.casAgainst) - (a.casFor - a.casAgainst) || a.name.localeCompare(b.name));
}


/** A tournament series: points for finishing places in several competitions, added up. */
export interface SeriesSettings {
  competitionIds: number[];
  /** Points for 1st, 2nd, 3rd… (places beyond the list score `participation` only). */
  points: number[];
  /** Points for taking part, added to every finisher's place points. */
  participation: number;
  /** Count only each entrant's best N events (0 = all). */
  best: number;
  /** Rank coaches (a coach's best team in each event) or teams. */
  by: 'coach' | 'team';
  description: string;
}

export const DEFAULT_SERIES: SeriesSettings = { competitionIds: [], points: [10, 8, 6, 5, 4, 3, 2, 1], participation: 0, best: 0, by: 'coach', description: '' };

export function cleanSeries(raw: unknown): SeriesSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SERIES;
  const ids = Array.isArray(v.competitionIds) ? [...new Set(v.competitionIds.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0))].slice(0, 50) : [];
  const points = Array.isArray(v.points) ? v.points.map((x) => wholeNumber(x, 0, 999)).slice(0, 64) : d.points;
  return {
    competitionIds: ids,
    points: points.length ? points : d.points,
    participation: wholeNumber(v.participation, d.participation, 99),
    best: wholeNumber(v.best, d.best, 50),
    by: v.by === 'team' ? 'team' : 'coach',
    description: typeof v.description === 'string' ? v.description.slice(0, 2000) : '',
  };
}

export interface SeriesEvent { competitionId: number; finished: boolean; order: { teamId: number; coachId: number }[] }
export interface SeriesRow { key: string; teamId: number | null; coachId: number; total: number; events: number; results: { competitionId: number; place: number; points: number; counted: boolean }[] }

/** The series table: each entrant's points from every event (or its best N), highest first. */
export function seriesStandings(s: SeriesSettings, events: SeriesEvent[]): SeriesRow[] {
  const rows = new Map<string, SeriesRow>();
  for (const e of events) {
    const done = new Set<string>();
    e.order.forEach((x, i) => {
      const key = s.by === 'team' ? `t${x.teamId}` : `c${x.coachId}`;
      if (done.has(key)) return; // a coach scores with their best team only
      done.add(key);
      const row = rows.get(key) ?? { key, teamId: s.by === 'team' ? x.teamId : null, coachId: x.coachId, total: 0, events: 0, results: [] };
      row.results.push({ competitionId: e.competitionId, place: i + 1, points: (s.points[i] ?? 0) + s.participation, counted: true });
      rows.set(key, row);
    });
  }
  for (const r of rows.values()) {
    const keep = new Set([...r.results].sort((a, b) => b.points - a.points).slice(0, s.best || r.results.length));
    for (const x of r.results) x.counted = keep.has(x);
    r.total = r.results.filter((x) => x.counted).reduce((n, x) => n + x.points, 0);
    r.events = r.results.length;
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || b.events - a.events || a.key.localeCompare(b.key));
}
