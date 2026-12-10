/** Competition formats, scheduling and standings. Independent of the Blood Bowl rules data. */

export type CompetitionFormat = 'league' | 'knockout' | 'open';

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
  /** Whether the opponent must confirm a submitted result before it is applied. */
  requireConfirmation: boolean;
  description: string;
  /** Play-by dates: round number → 'YYYY-MM-DD' (league and knockout rounds). */
  deadlines: Record<number, string>;
}

export const DEFAULT_SETTINGS: CompetitionSettings = {
  points: { win: 3, draw: 1, loss: 0 },
  rounds: 1,
  maxTeams: 0,
  maxTeamsPerCoach: 1,
  allowedRosters: [],
  maxTeamValue: 0,
  requireConfirmation: true,
  description: '',
  deadlines: {},
};

/** Teams-per-coach limit, honouring settings saved before the limit was a number. */
export function teamsPerCoachLimit(s: Partial<CompetitionSettings>): number {
  if (typeof s.maxTeamsPerCoach === 'number' && Number.isFinite(s.maxTeamsPerCoach)) return Math.max(0, Math.floor(s.maxTeamsPerCoach));
  return s.oneTeamPerCoach === false ? 0 : 1;
}

const wholeNumber = (v: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? Math.min(v, max) : fallback;

/**
 * Settings as stored, with every field checked: anything missing or nonsensical falls back to the
 * default, and settings saved before the teams-per-coach limit was a number are converted.
 */
export function cleanSettings(raw: unknown): CompetitionSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof CompetitionSettings, unknown>>;
  const d = DEFAULT_SETTINGS;
  const pts = (v.points && typeof v.points === 'object' ? v.points : {}) as Record<string, unknown>;
  const perCoach = typeof v.maxTeamsPerCoach === 'number' ? wholeNumber(v.maxTeamsPerCoach, d.maxTeamsPerCoach, 99)
    : v.oneTeamPerCoach === false ? 0 : d.maxTeamsPerCoach;
  return {
    points: { win: wholeNumber(pts.win, d.points.win, 99), draw: wholeNumber(pts.draw, d.points.draw, 99), loss: wholeNumber(pts.loss, d.points.loss, 99) },
    rounds: v.rounds === 2 ? 2 : 1,
    maxTeams: wholeNumber(v.maxTeams, d.maxTeams, 999),
    maxTeamsPerCoach: perCoach,
    allowedRosters: Array.isArray(v.allowedRosters) ? v.allowedRosters.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
    maxTeamValue: wholeNumber(v.maxTeamValue, d.maxTeamValue),
    requireConfirmation: typeof v.requireConfirmation === 'boolean' ? v.requireConfirmation : d.requireConfirmation,
    description: typeof v.description === 'string' ? v.description.slice(0, 2000) : d.description,
    deadlines: cleanDeadlines(v.deadlines),
  };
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

/** Circle-method round robin. Returns fixtures for every round (byes dropped). */
export function roundRobin(teamIds: number[], rounds: 1 | 2 = 1): Fixture[] {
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
  if (rounds === 2) {
    const second = out.map((f) => ({ round: f.round + (n - 1), home: f.away, away: f.home }));
    out.push(...second);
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
}

export function outcomeFor(r: ResultRow, teamId: number): 'W' | 'D' | 'L' {
  if (r.concededBy != null) return r.concededBy === teamId ? 'L' : 'W';
  const mine = teamId === r.home ? r.homeScore : r.awayScore;
  const theirs = teamId === r.home ? r.awayScore : r.homeScore;
  return mine > theirs ? 'W' : mine < theirs ? 'L' : 'D';
}

export function standings(teamIds: number[], results: ResultRow[], points = DEFAULT_SETTINGS.points): Standing[] {
  const table = new Map<number, Standing>();
  for (const id of teamIds) {
    table.set(id, { teamId: id, played: 0, won: 0, drawn: 0, lost: 0, tdFor: 0, tdAgainst: 0, casFor: 0, casAgainst: 0, points: 0 });
  }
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
      if (o === 'W') { s.won++; s.points += points.win; }
      else if (o === 'D') { s.drawn++; s.points += points.draw; }
      else { s.lost++; s.points += points.loss; }
    }
  }
  return [...table.values()].sort(
    (a, b) =>
      b.points - a.points ||
      (b.tdFor - b.tdAgainst) - (a.tdFor - a.tdAgainst) ||
      (b.casFor - b.casAgainst) - (a.casFor - a.casAgainst) ||
      b.tdFor - a.tdFor ||
      a.teamId - b.teamId,
  );
}
