import express, { type Request, type Response, type NextFunction } from 'express';
import type { DB } from './db.ts';
import {
  clearFailures, createSession, hashPin, loginLocked, recordFailure, requireAdmin, requireCoach,
  sessionMiddleware, setSessionCookie, validPin, verifyPin, COOKIE,
} from './auth.ts';
import type { Player, Team, TeamRoster } from '../shared/types.ts';
import {
  RuleError, buildNewTeam, applyTeamAction, teamValue, pendingAdvancements, positionFor, compositionErrors, type TeamAction, type NewTeamRequest,
  pitchProfile, playerValue, shirtNumber,
} from '../shared/engine.ts';
import { DEFAULT_TIER_LISTS, cleanTierLists, entryRefusal, kickoffTvRefusal, setTierLists, tierLists } from '../shared/tiers.ts';
import { changeProblems, checkRuleset, competitionEntryProblems } from '../shared/rulesetCheck.ts';
import { applyMatch, finalScore, sppFor, teamAwards, validateReport, type MatchReport } from '../shared/postgame.ts';
import { DEFAULT_RULESET, PRESETS, PRESET_IDS, sanitizeRuleset, type PresetId, type Ruleset, type RulesetData } from '../shared/ruleset.ts';
import {
  DEFAULT_SETTINGS, teamsPerCoachLimit, cleanSettings, standings, type CompetitionFormat, type CompetitionSettings, type ResultRow,
  squadStandings, cleanSeries, seriesStandings, roundOpen,
} from '../shared/competition.ts';
import {
  cleanStages, formatOf, isElimination, isFreePlay, legacyStages, stageName, usesGroups, validateStages, type StageConfig,
} from '../shared/stages.ts';
import {
  emptyMemo, finalOrder, knockoutRule, ladderOrder, promoteRelegate, makeGroups, qualifiers, seedTeams, stageProgress,
  type StageMatch, type StageMemo, type StageProgress,
  spreadBracket,
} from '../shared/progress.ts';
import { getRoster, setCustomRosters } from '../shared/rules.ts';
import { CUSTOM_PREFIX, cleanCustomRoster, customRosterErrors } from '../shared/customRoster.ts';
import { GameNightError, applyGameNight, budgets, parseGameNight, type GameNightAction } from '../shared/gamenight.ts';
import { profileKey, type PitchProfile } from '../shared/pitchRules.ts';
import { BoardError, applyBoardAction, expireTurn, lineupOrder, newBoard, normalizeBoard, pitchFor, pitchTally, type BoardAction, type BoardState, type Side } from '../shared/board.ts';
import { DEFAULT_DISCORD_EVENTS, DEFAULT_LEAGUE_SETTINGS, DISCORD_KINDS, EMAIL_KINDS, type DiscordKind, type EmailKind, type LeagueSettings } from '../shared/config.ts';
import { BackupError, createBackup, isBackupName, listBackups, restoreBackup } from './backup.ts';
import { validEmail, type Mailer } from './mail.ts';
import { createNotifier, prefsOf } from './notify.ts';
import { maskWebhook, validDiscordId, validWebhook, type DiscordTransport } from './discord.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface AppOptions {
  /** Where backups are kept. Without it, the backup tools say backups are not set up. */
  backupDir?: string;
  /** Sends the league emails. Without it, nothing is emailed. */
  mailer?: Mailer | null;
  /** The site's public address for links in emails (otherwise the address visitors use). */
  siteUrl?: string;
  /** Posts to Discord. Without it, nothing is posted. */
  discordTransport?: DiscordTransport | null;
  /** A webhook fixed by the server (DISCORD_WEBHOOK_URL); it overrides the one saved on the Commissioner page. */
  discordWebhook?: string;
}

interface TeamRow { id: number; coach_id: number; name: string; roster_id: string; status: string; data: string; ruleset_id: number | null; image_v: number; created_at: string; updated_at: string; coach_name?: string }
interface RulesetRow { id: number; name: string; data: string; archived: number; created_by: number | null; created_at: string }
interface MatchRow {
  id: number; competition_id: number | null; round: number | null; home_team_id: number; away_team_id: number; status: string;
  report: string | null; outcome: string | null; gamenight?: string | null; submitted_by: number | null; confirmed_by: number | null; played_at: string | null; created_at: string;
  stage: number | null; grp: number; tie: string | null; game: number; decided_at: string | null;
  /** Teams lent to another coach for this match: side -> coach id. */
  loans?: string | null;
}
interface CompRow { id: number; name: string; format: CompetitionFormat; status: string; settings: string; state: string | null; ruleset_id: number | null; created_by: number; created_at: string }
/** Where a competition is: the stage being played, each started stage's teams and draws, and teams that withdrew. */
interface CompState { stage: number; stages: { firstRound: number; groups: number[][]; memo: StageMemo }[]; withdrawn: number[]; presetOrder?: number[]; presetGroups?: number[][] }

const HEX = /^#[0-9a-fA-F]{6}$/;
const cleanColors = (c: unknown): Team['colors'] => {
  const v = c as { primary?: unknown; secondary?: unknown } | undefined;
  return v && typeof v.primary === 'string' && HEX.test(v.primary) && typeof v.secondary === 'string' && HEX.test(v.secondary)
    ? { primary: v.primary, secondary: v.secondary } : undefined;
};

/** Settings as stored, filled with defaults and with the teams-per-coach limit as a number. */
const compSettings = (raw: string | Partial<CompetitionSettings> | undefined): CompetitionSettings =>
  cleanSettings(typeof raw === 'string' ? JSON.parse(raw) : raw);

const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = fn(req, res);
    if (r instanceof Promise) r.catch(next);
  } catch (e) {
    next(e);
  }
};

export function createApp(db: DB, opts: AppOptions = {}) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  // a request with no JSON body still gets an empty one, so handlers can read fields safely
  app.use((req, _res, next) => { if (req.body == null || typeof req.body !== 'object') req.body = {}; next(); });
  app.use(sessionMiddleware(db));
  const api = express.Router();

  // ---------- helpers ----------
  const getSettings = (): LeagueSettings => {
    const row = db.prepare(`SELECT value FROM settings WHERE key = 'league'`).get() as { value: string } | undefined;
    return { ...DEFAULT_LEAGUE_SETTINGS, ...(row ? JSON.parse(row.value) : {}) };
  };
  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  // ---------- home-brew and mixed rosters ----------
  interface CustomRosterRow { id: number; coach_id: number; status: 'pending' | 'approved' | 'rejected'; data: string; review_note: string; created_at: string; updated_at: string }
  const customRosterOf = (row: CustomRosterRow): TeamRoster => {
    const coach = db.prepare('SELECT name FROM coaches WHERE id = ?').get(row.coach_id) as { name: string } | undefined;
    return { ...cleanCustomRoster(JSON.parse(row.data), `${CUSTOM_PREFIX}${row.id}`), custom: { ownerId: row.coach_id, ownerName: coach?.name ?? '?', status: row.status, reviewNote: row.review_note } };
  };
  /** Makes the approved rosters buildable everywhere the rules engine looks a roster up. */
  const loadCustomRosters = () => {
    const rows = db.prepare(`SELECT * FROM custom_rosters WHERE status = 'approved'`).all() as unknown as CustomRosterRow[];
    setCustomRosters(rows.map(customRosterOf));
  };
  loadCustomRosters();
  // ---------- the league's tier lists ----------
  const loadTiers = () => {
    const row = db.prepare(`SELECT value FROM settings WHERE key = 'tiers'`).get() as { value: string } | undefined;
    setTierLists(row ? cleanTierLists(JSON.parse(row.value)) : DEFAULT_TIER_LISTS());
  };
  loadTiers();
  const rulesetFromRow = (r: RulesetRow): Ruleset & { archived: boolean } =>
    ({ ...sanitizeRuleset(JSON.parse(r.data)).data, id: r.id, archived: r.archived === 1 });
  const getRuleset = (id: number | null | undefined): (Ruleset & { archived: boolean }) | null => {
    if (id == null) return null;
    const r = db.prepare('SELECT * FROM rulesets WHERE id = ?').get(id) as RulesetRow | undefined;
    return r ? rulesetFromRow(r) : null;
  };
  const rulesFor = (row: { ruleset_id: number | null }): Ruleset => getRuleset(row.ruleset_id) ?? DEFAULT_RULESET;
  const getTeamRow = (id: number) =>
    db.prepare('SELECT t.*, c.name AS coach_name FROM teams t JOIN coaches c ON c.id = t.coach_id WHERE t.id = ?').get(id) as TeamRow | undefined;
  const parseTeam = (row: TeamRow): Team => {
    const t = JSON.parse(row.data) as Team;
    // older saves stored shirt numbers as integers; they are text now (so 0 and 00 can both be used)
    for (const p of t.players ?? []) p.number = shirtNumber(p.number);
    return { ...t, rulesetId: row.ruleset_id ?? undefined };
  };
  const saveTeam = (id: number, team: Team, status?: string) => {
    db.prepare(`UPDATE teams SET data = ?, name = ?, status = COALESCE(?, status), updated_at = datetime('now') WHERE id = ?`)
      .run(JSON.stringify(team), team.name, status ?? null, id);
  };
  const log = (teamId: number, coachId: number | null, kind: string, text: string) =>
    db.prepare('INSERT INTO team_log (team_id, coach_id, kind, text) VALUES (?, ?, ?, ?)').run(teamId, coachId, kind, text);
  /** A team's colours and designed crest, for match and fixture lists. */
  const livery = (row: TeamRow) => { const t = parseTeam(row); return { colors: t.colors ?? null, crest: t.crest ?? null }; };
  const teamImageUrl = (row: Pick<TeamRow, 'id' | 'image_v'>) => (row.image_v ? `/api/teams/${row.id}/image?v=${row.image_v}` : null);
  const teamSummary = (row: TeamRow) => {
    const t = parseTeam(row);
    const rules = rulesFor(row);
    const v = teamValue(t, rules);
    return {
      id: row.id, name: row.name, rosterId: row.roster_id, rosterName: getRoster(row.roster_id)?.name ?? row.roster_id,
      coachId: row.coach_id, coachName: row.coach_name, status: row.status, tv: v.tv, ctv: v.ctv,
      record: t.record, treasury: t.treasury, players: t.players.filter((p) => p.status === 'active').length,
      rulesetId: row.ruleset_id, rulesetName: rules.name, pending: row.status === 'active' ? pendingAdvancements(t, rules) : 0,
      colors: t.colors ?? null, crest: t.crest ?? null, image: teamImageUrl(row),
    };
  };
  const canEditTeam = (req: Request, row: TeamRow) => req.coach!.is_admin === 1 || row.coach_id === req.coach!.id;
  const getMatch = (id: number) => db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as MatchRow | undefined;
  /** Teams lent for a match: the coach who plays that side instead of its owner. */
  const loansOf = (m: Pick<MatchRow, 'loans'>): Partial<Record<Side, number>> => {
    try { const l = m.loans ? JSON.parse(m.loans) : {}; return { ...(Number.isInteger(l.home) ? { home: l.home } : {}), ...(Number.isInteger(l.away) ? { away: l.away } : {}) }; } catch { return {}; }
  };
  /** The coach who plays a side of a match: the borrower if the team is lent, otherwise its owner. */
  const playerOfSide = (m: MatchRow, side: Side) => loansOf(m)[side] ?? getTeamRow(side === 'home' ? m.home_team_id : m.away_team_id)!.coach_id;
  /** May the caller play (enter results, use game night and the pitch) for this side of the match? A lent team is played by the borrower. */
  const canPlay = (req: Request, m: MatchRow, side: Side) => req.coach!.is_admin === 1 || playerOfSide(m, side) === req.coach!.id;
  const coachName = (id: number) => (db.prepare('SELECT name FROM coaches WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? 'a coach';
  /** The coach a submitted report waits for: whoever plays the side that did not enter it. */
  const confirmerOf = (m: MatchRow) => (playerOfSide(m, 'home') === m.submitted_by ? playerOfSide(m, 'away') : playerOfSide(m, 'home'));

  /**
   * How a fixture stands on the virtual pitch: 'live' once the match has started there, 'waiting' while one coach has
   * pressed Start the match, null if nobody has (or the result is in).
   */
  const onlineState = (m: MatchRow): 'live' | 'waiting' | null => {
    if (m.status !== 'scheduled') return null;
    const b = db.prepare(`SELECT json_extract(state, '$.started') AS started, json_extract(state, '$.seq') AS seq,
      json_extract(state, '$.ready.home') AS home, json_extract(state, '$.ready.away') AS away FROM boards WHERE match_id = ?`).get(m.id) as
      { started: number | null; seq: number; home: number | null; away: number | null } | undefined;
    if (!b) return null;
    if (b.started === 1 || (b.started == null && b.seq > 0)) return 'live';
    return b.home === 1 || b.away === 1 ? 'waiting' : null;
  };
  /** Scheduled matches open on the virtual pitch: started, or with a coach who has pressed Start the match. Most recently used first. */
  const openMatches = () => db.prepare(`SELECT m.* FROM matches m JOIN boards b ON b.match_id = m.id WHERE m.status = 'scheduled'
      AND (json_extract(b.state, '$.started') = 1 OR (json_extract(b.state, '$.started') IS NULL AND json_extract(b.state, '$.seq') > 0)
        OR json_extract(b.state, '$.ready.home') = 1 OR json_extract(b.state, '$.ready.away') = 1)
      ORDER BY b.updated_at DESC LIMIT 20`).all() as unknown as MatchRow[];
  const matchSummary = (m: MatchRow) => {
    const home = getTeamRow(m.home_team_id);
    const away = getTeamRow(m.away_team_id);
    const outcome = m.outcome ? JSON.parse(m.outcome) : null;
    const comp = m.competition_id ? (db.prepare('SELECT id, name, settings FROM competitions WHERE id = ?').get(m.competition_id) as { id: number; name: string; settings: string }) : null;
    const playBy = comp && m.round ? compSettings(comp.settings).deadlines[m.round] ?? null : null;
    return {
      id: m.id, competitionId: m.competition_id, competitionName: comp?.name ?? null, round: m.round, status: m.status, playBy,
      home: home ? { id: home.id, name: home.name, coachId: home.coach_id, coachName: home.coach_name, rosterId: home.roster_id, ...livery(home), image: teamImageUrl(home) } : null,
      away: away ? { id: away.id, name: away.name, coachId: away.coach_id, coachName: away.coach_name, rosterId: away.roster_id, ...livery(away), image: teamImageUrl(away) } : null,
      score: outcome ? outcome.score : null, cas: outcome ? outcome.cas : null, winnerId: outcome ? outcome.winner : null, playedAt: m.played_at, submittedBy: m.submitted_by,
      stage: m.stage ?? null, grp: m.grp ?? 0, tie: m.tie ?? null, game: m.game ?? 1,
      walkover: !!outcome?.walkover, bothLose: !!outcome?.bothLose,
      online: onlineState(m),
      waitingFor: m.status === 'submitted' ? { coachId: confirmerOf(m), coachName: coachName(confirmerOf(m)) } : null,
      loans: Object.fromEntries(Object.entries(loansOf(m)).map(([s, id]) => [s, { coachId: id, coachName: coachName(id!) }])) as Partial<Record<Side, { coachId: number; coachName: string }>>,
    };
  };
  const compResults = (compId: number): ResultRow[] =>
    (db.prepare(`SELECT * FROM matches WHERE competition_id = ? AND status IN ('confirmed','forfeit')`).all(compId) as unknown as MatchRow[]).map((m) => {
      const o = JSON.parse(m.outcome!);
      return {
        home: m.home_team_id, away: m.away_team_id, homeScore: o.score[0], awayScore: o.score[1], homeCas: o.cas[0], awayCas: o.cas[1],
        concededBy: o.concededBy ?? null, walkover: !!o.walkover, bothLose: !!o.bothLose,
      };
    });

  /** The lowest round with games still to play, if any. */
  const firstUnplayedRound = (compId: number): number | null =>
    (db.prepare(`SELECT MIN(round) AS r FROM matches WHERE competition_id = ? AND status IN ('scheduled','submitted') AND round IS NOT NULL`).get(compId) as { r: number | null }).r;
  /** A competition that holds rounds opens its first round when it starts. */
  const openFirstRound = (compId: number) => {
    const c = getComp(compId)!;
    const s = compSettings(c.settings);
    if (!s.holdRounds || s.openRound >= 1) return;
    s.openRound = firstUnplayedRound(compId) ?? 1;
    db.prepare('UPDATE competitions SET settings = ? WHERE id = ?').run(JSON.stringify(s), compId);
  };

  /** Games each team conceded in a competition (concessions "without penalty" are not counted). */
  const concessionsIn = (compId: number): Record<number, number> => {
    const out: Record<number, number> = {};
    const rows = db.prepare(`SELECT outcome, report FROM matches WHERE competition_id = ? AND status = 'confirmed'`).all(compId) as { outcome: string; report: string | null }[];
    for (const r of rows) {
      const o = JSON.parse(r.outcome) as { concededBy?: number | null };
      const rep = r.report ? JSON.parse(r.report) as MatchReport : null;
      if (o.concededBy != null && !rep?.concededWithoutPenalty) out[o.concededBy] = (out[o.concededBy] ?? 0) + 1;
    }
    return out;
  };
  /** Teams suspended for conceding too often: the count since the commissioner last lifted it reached the limit. */
  const suspendedIn = (compId: number, s: CompetitionSettings): number[] => {
    if (!s.concessionLimit) return [];
    return Object.entries(concessionsIn(compId)).filter(([t, n]) => n - (s.concessionsForgiven[Number(t)] ?? 0) >= s.concessionLimit).map(([t]) => Number(t));
  };
  /**
   * Why this competition game can't be played yet, or null: its round is held, a team is suspended for
   * conceding, or a team is over the Team Value cap checked before each game. The commissioner is never stopped.
   */
  const playBlock = (m: MatchRow): string | null => {
    if (!m.competition_id || m.status !== 'scheduled') return null;
    const c = getComp(m.competition_id);
    if (!c) return null;
    const s = compSettings(c.settings);
    if (!roundOpen(s, m.round)) return `Round ${m.round} is not open yet: the commissioner opens each round in turn.`;
    const sides = [getTeamRow(m.home_team_id)!, getTeamRow(m.away_team_id)!];
    const out = suspendedIn(c.id, s);
    const susp = sides.find((t) => out.includes(t.id));
    if (susp) return `${susp.name} is suspended from ${c.name} after conceding ${s.concessionLimit} game${s.concessionLimit > 1 ? 's' : ''}; the commissioner can lift it.`;
    if (s.tvCheckAtKickoff) {
      for (const t of sides) {
        const why = kickoffTvRefusal(s, rulesFor(t), t.roster_id, teamValue(parseTeam(t), rulesFor(t)).tv);
        if (why) return `${t.name}: ${why}, checked before each game. Release players (or ask the commissioner) to get under it.`;
      }
    }
    return null;
  };
  /** Refuses the request (true) when the game can't be played yet and the coach is not the commissioner. */
  const blocked = (req: Request, res: Response, m: MatchRow): boolean => {
    if (req.coach!.is_admin === 1) return false;
    const why = playBlock(m);
    if (why) res.status(400).json({ error: why });
    return !!why;
  };

  // ---------- competition stages ----------
  const compState = (c: CompRow): CompState => {
    return { stage: -1, stages: [], withdrawn: [], ...JSON.parse(c.state ?? '{}') as Partial<CompState> };
  };
  const saveState = (id: number, st: CompState) => db.prepare('UPDATE competitions SET state = ? WHERE id = ?').run(JSON.stringify(st), id);
  const compTeamIds = (compId: number) =>
    (db.prepare('SELECT team_id FROM competition_teams WHERE competition_id = ? ORDER BY joined_at, team_id').all(compId) as { team_id: number }[]).map((r) => r.team_id);
  const toStageMatch = (m: MatchRow, firstRound: number): StageMatch => {
    const o = m.outcome ? JSON.parse(m.outcome) : null;
    return {
      id: m.id, round: m.round == null ? null : m.round - firstRound + 1, grp: m.grp, tie: m.tie ?? '', game: m.game,
      home: m.home_team_id, away: m.away_team_id, status: m.status as StageMatch['status'], decidedAt: m.decided_at ?? m.played_at,
      result: o ? {
        homeScore: o.score[0], awayScore: o.score[1], homeCas: o.cas[0], awayCas: o.cas[1], winner: o.winner ?? null,
        concededBy: o.concededBy ?? null, decider: o.decider ?? null, walkover: !!o.walkover, bothLose: !!o.bothLose,
      } : null,
    };
  };
  const stageRows = (compId: number, i: number) =>
    db.prepare('SELECT * FROM matches WHERE competition_id = ? AND stage = ? ORDER BY id').all(compId, i) as unknown as MatchRow[];
  /** Where stage i of a competition stands (it must have started). */
  /** Who a team should be kept apart from: its squad-mates in a squad event, otherwise its coach's other teams. */
  const sideOf = (settings: CompetitionSettings, teamId: number): number | undefined => {
    const q = settings.squads.findIndex((x) => x.teamIds.includes(teamId));
    return q >= 0 ? -(q + 1) : getTeamRow(teamId)?.coach_id;
  };
  const progressOf = (c: CompRow, settings: CompetitionSettings, st: CompState, i: number): StageProgress => {
    const s = st.stages[i];
    const cfg = settings.stages[i];
    const adjust: Record<number, number> = {};
    for (const a of settings.adjustments) if (a.stage === i) adjust[a.teamId] = (adjust[a.teamId] ?? 0) + a.points;
    const coachOf: Record<number, number> = {};
    for (const id of s.groups.flat()) { const k = sideOf(settings, id); if (k != null) coachOf[id] = k; }
    return stageProgress({
      cfg, groups: s.groups, memo: s.memo, withdrawn: st.withdrawn, coachOf,
      matches: stageRows(c.id, i).map((m) => toStageMatch(m, s.firstRound)),
      scoring: { points: settings.points, bonus: settings.bonus, tiebreakers: settings.tiebreakers, bonusInPoints: settings.bonusInPoints, adjust },
    });
  };
  /**
   * Puts stage i's teams in place: everyone who signed up for the first stage, the qualifiers of
   * the stage before for the others, seeded and split into groups. Returns an error, or null.
   */
  /** The teams a stage starts with, in qualifying order, and where each came from (group, place). */
  const entrantsOf = (c: CompRow, settings: CompetitionSettings, st: CompState, i: number) => {
    const cfg = settings.stages[i];
    const out = new Set(st.withdrawn);
    const from = new Map<number, { grp: number; place: number }>();
    if (i === 0) return { ids: compTeamIds(c.id).filter((t) => !out.has(t)), from };
    const prev = progressOf(c, settings, st, i - 1).groups;
    const ids = qualifiers(prev, cfg.qualifyPerGroup, cfg.qualifyExtra, st.withdrawn);
    if (prev.length > 1) prev.forEach((g, grp) => g.ranking.filter((t) => !out.has(t)).forEach((t, place) => from.set(t, { grp, place })));
    return { ids, from };
  };
  const startStage = (c: CompRow, i: number, st: CompState, signupOrder = false, order?: unknown): string | null => {
    const settings = compSettings(c.settings);
    const cfg = settings.stages[i];
    const { ids, from } = entrantsOf(c, settings, st, i);
    const label = stageName(cfg, i);
    if (ids.length < 2 && !isFreePlay(cfg.type)) return i === 0 ? 'Need at least 2 teams.' : `${label} needs at least 2 teams.`;
    if (cfg.type === 'page' && ids.length !== 4) return `${label}: a Page playoff needs exactly 4 teams (there are ${ids.length}).`;
    if (cfg.type === 'stepladder' && ids.length < 3) return `${label}: a stepladder needs at least 3 teams.`;
    const mode = signupOrder || (i === 0 && cfg.seeding === 'rank') ? 'signup' : cfg.seeding;
    const tv: Record<number, number> = {};
    if (mode === 'tv') for (const id of ids) { const row = getTeamRow(id); if (row) tv[id] = teamValue(parseTeam(row), rulesFor(row)).tv; }
    let seeded = seedTeams(ids, mode, { tv });
    let fromPreset = false;
    if (mode === 'manual') {
      const list = Array.isArray(order) ? order.map(Number) : [];
      // a new season from an old one comes with its divisions in order; teams new to it go last
      if (!list.length && i === 0 && st.presetOrder?.length) { list.push(...st.presetOrder.filter((t) => ids.includes(t)), ...ids.filter((t) => !st.presetOrder!.includes(t))); fromPreset = true; }
      if (!list.length) return `${label}: the commissioner sets the seeding; put the ${ids.length} teams in order first.`;
      if (list.length !== ids.length || new Set(list).size !== ids.length || list.some((t) => !ids.includes(t))) return `${label}: the order must list each of the ${ids.length} teams going through exactly once.`;
      seeded = list;
    }
    const oneBracket = (cfg.type === 'single_elim' && (cfg.draw === 'bracket' || cfg.draw === 'redraw')) || (cfg.type === 'double_elim' && cfg.groups === 1);
    if (oneBracket && (from.size || (mode === 'random' && cfg.avoidSameCoach))) {
      const coach = new Map(ids.map((t) => [t, sideOf(settings, t)]));
      seeded = spreadBracket(seeded,
        // seeded after groups, a team swaps only with teams that finished in the same place; a random draw is one tier
        (t: number) => (mode === 'random' ? 0 : from.get(t)?.place ?? -1),
        (a: number, b: number) => (from.size && from.get(a)?.grp === from.get(b)?.grp ? 2 : 0) + (cfg.avoidSameCoach && coach.get(a) === coach.get(b) ? 1 : 0));
    }
    // a new season after promotion and relegation keeps the divisions exactly as they were worked out
    // (their sizes can differ after a withdrawal); teams new to it join the bottom division
    const preset = fromPreset && st.presetGroups?.length === cfg.groups ? st.presetGroups.map((g) => g.filter((t) => ids.includes(t))) : null;
    if (preset) preset[preset.length - 1].push(...ids.filter((t) => !preset.flat().includes(t)));
    const groups = preset ?? (usesGroups(cfg.type) && cfg.groups > 1 ? makeGroups(seeded, cfg.groups, cfg.groupFill) : [seeded]);
    if (groups.some((g) => g.length < 2) && !isFreePlay(cfg.type)) return `${label}: ${ids.length} teams cannot fill ${cfg.groups} groups with at least 2 each.`;
    const last = (db.prepare('SELECT MAX(round) AS r FROM matches WHERE competition_id = ?').get(c.id) as { r: number | null }).r ?? 0;
    st.stages[i] = { firstRound: last + 1, groups, memo: emptyMemo() };
    st.stage = i;
    saveState(c.id, st);
    return null;
  };
  const finishComp = (compId: number) => {
    db.prepare(`UPDATE competitions SET status = 'finished', finished_at = datetime('now') WHERE id = ?`).run(compId);
    db.prepare(`UPDATE matches SET status = 'void' WHERE competition_id = ? AND status = 'scheduled'`).run(compId);
  };
  /**
   * Moves a competition on after a result: creates the games its current stage needs next, then,
   * once an elimination stage is decided, starts the next stage or finishes the competition. A
   * stage played to a table waits for the commissioner (there may be points to adjust first).
   */
  const advance = (compId: number) => {
    const made: { ids: number[]; heading: string }[] = [];
    let finished = false;
    tx(() => {
      for (let guard = 0; guard < 2 * 6 + 2; guard++) {
        const c = getComp(compId);
        if (!c || c.status !== 'active') return;
        const settings = compSettings(c.settings);
        const st = compState(c);
        const i = st.stage;
        if (i < 0 || !st.stages[i]) return;
        const cfg = settings.stages[i];
        const p = progressOf(c, settings, st, i);
        st.stages[i].memo = p.memo;
        saveState(c.id, st);
        if (p.create.length) {
          const first = !(db.prepare('SELECT 1 AS x FROM matches WHERE competition_id = ? AND stage = ? LIMIT 1').get(c.id, i));
          const ins = db.prepare('INSERT INTO matches (competition_id, round, home_team_id, away_team_id, stage, grp, tie, game) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
          const ids = p.create.map((f) => Number(ins.run(c.id, f.round == null ? null : st.stages[i].firstRound + f.round - 1, f.home, f.away, i, f.grp, f.tie, f.game).lastInsertRowid));
          const rounds = [...new Set(p.create.map((f) => f.round))];
          const heading = first ? (i === 0 ? 'The fixtures are out' : `${stageName(cfg, i)}: the fixtures are out`)
            : rounds.length === 1 && rounds[0] != null ? `Round ${st.stages[i].firstRound + rounds[0] - 1} is drawn` : 'New fixtures';
          made.push({ ids, heading });
          return;
        }
        if (!p.complete || !isElimination(cfg.type)) return;
        if (i === settings.stages.length - 1) { finishComp(c.id); finished = true; return; }
        if (startStage(c, i + 1, st)) return; // the commissioner sees why on the competition page
      }
    });
    for (const m of made) quietly(() => notify.fixtures(compId, m.ids, m.heading));
    if (finished) quietly(() => notify.competitionFinished(compId, championOf(compId)));
  };
  /** The knockout rule for a match (null outside elimination stages). */
  const ruleOf = (m: MatchRow) => {
    if (!m.competition_id || m.stage == null) return null;
    const c = getComp(m.competition_id)!;
    const s = compState(c).stages[m.stage];
    const cfg = compSettings(c.settings).stages[m.stage];
    const ms = stageRows(c.id, m.stage).map((r) => toStageMatch(r, s.firstRound));
    const me = ms.find((x) => x.id === m.id)!;
    return knockoutRule(cfg, s.memo, me, ms.filter((x) => x.grp === me.grp && x.tie === me.tie));
  };

  /**
   * Who won a competition (team id): the winner of its last stage once that is decided, or for a
   * last stage played to a table, whoever tops it.
   */
  const championIdOf = (compId: number): number | null => {
    const c = getComp(compId)!;
    const settings = compSettings(c.settings);
    const st = compState(c);
    const last = settings.stages.length - 1;
    if (st.stage !== last || !st.stages[last]) return null;
    const p = progressOf(c, settings, st, last);
    if (p.groups.length !== 1) return null;
    const g = p.groups[0];
    if (isElimination(settings.stages[last].type)) return p.complete ? g.champion : null;
    const played = stageRows(c.id, last).some((m) => m.status === 'confirmed' || m.status === 'forfeit');
    return played ? g.ranking[0] ?? null : null;
  };
  const championOf = (compId: number): string | null => { const id = championIdOf(compId); return id ? getTeamRow(id)?.name ?? null : null; };

  /** Player leaderboards for a competition, from confirmed match reports. */
  const leaders = (compId: number, rules: Ruleset) => {
    type Row = { teamId: number; teamName: string; playerId: string; name: string; number: string; td: number; cas: number; cmp: number; int: number; mvp: number; kills: number; spp: number };
    const acc = new Map<string, Row>();
    const ms = db.prepare(`SELECT * FROM matches WHERE competition_id = ? AND status = 'confirmed'`).all(compId) as unknown as MatchRow[];
    for (const m of ms) {
      const report = JSON.parse(m.report!) as MatchReport;
      for (const [teamId, side] of [[m.home_team_id, report.home], [m.away_team_id, report.away]] as const) {
        const row = getTeamRow(teamId);
        if (!row) continue;
        const team = parseTeam(row);
        for (const [pid, line] of Object.entries(side.players ?? {})) {
          const p = team.players.find((x) => x.id === pid);
          if (!p || line.played === false) continue;
          const key = `${teamId}:${pid}`;
          const r = acc.get(key) ?? { teamId, teamName: row.name, playerId: pid, name: p.name, number: p.number, td: 0, cas: 0, cmp: 0, int: 0, mvp: 0, kills: 0, spp: 0 };
          r.td += line.td ?? 0; r.cas += line.cas ?? 0; r.cmp += line.cmp ?? 0; r.int += line.int ?? 0; r.kills += line.kills ?? 0; r.mvp += line.mvp ? 1 : 0;
          const conceded = report.conceded === (teamId === m.home_team_id ? 'home' : 'away') && !report.concededWithoutPenalty;
          if (!conceded) r.spp += sppFor(line, teamAwards(row.roster_id, rules.sppAwards));
          acc.set(key, r);
        }
      }
    }
    const all = [...acc.values()];
    const top = (k: keyof Row) => all.filter((r) => (r[k] as number) > 0).sort((a, b) => (b[k] as number) - (a[k] as number)).slice(0, 5);
    return { td: top('td'), cas: top('cas'), cmp: top('cmp'), int: top('int'), mvp: top('mvp'), spp: rules.progression === 'spp' ? top('spp') : [] };
  };

  // ---------- email ----------
  let seenOrigin: string | null = null;
  app.use((req, _res, next) => {
    // Only a signed-in coach's address is trusted for links: anyone can send any Host header.
    if (!opts.siteUrl && req.coach && req.headers.host) seenOrigin = `${String(req.headers['x-forwarded-proto'] ?? req.protocol).split(',')[0]}://${req.headers.host}`;
    next();
  });
  // ---------- Discord: the league channel's webhook, saved by the commissioner (or fixed by the server) ----------
  type DiscordSaved = { url: string | null; events: Record<DiscordKind, boolean> };
  const discordSaved = (): DiscordSaved => {
    const row = db.prepare(`SELECT value FROM settings WHERE key = 'discord'`).get() as { value: string } | undefined;
    const v = row ? JSON.parse(row.value) as Partial<DiscordSaved> : {};
    return { url: v.url ?? null, events: { ...DEFAULT_DISCORD_EVENTS, ...v.events } };
  };
  const discordUrl = () => (opts.discordWebhook && validWebhook(opts.discordWebhook) ? opts.discordWebhook.trim() : discordSaved().url);
  const discordConfig = () => {
    const url = discordUrl();
    return url && opts.discordTransport ? { url, events: discordSaved().events, username: getSettings().leagueName } : null;
  };

  const notify = createNotifier({
    discord: discordConfig,
    discordTransport: opts.discordTransport ?? undefined,
    db,
    mailer: opts.mailer ?? null,
    siteUrl: () => opts.siteUrl ?? seenOrigin,
    pending: (teamId) => { const row = getTeamRow(teamId); return row ? pendingAdvancements(parseTeam(row), rulesFor(row)) : 0; },
    roundDeadline: (compId, round) => { const c = getComp(compId); return c && round ? compSettings(c.settings).deadlines[round] ?? null : null; },
  });
  /** Runs anything that must not break the request it follows (emails). */
  const quietly = (fn: () => void) => { try { fn(); } catch (e) { console.error('Notification failed:', e); } };

  const setSetting = (key: string, value: string) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);

  // ---------- auth ----------
  api.get('/auth/status', wrap((_req, res) => {
    const coaches = (db.prepare('SELECT name FROM coaches ORDER BY name').all() as { name: string }[]).map((r) => r.name);
    res.json({ coaches, needsInvite: !!process.env.INVITE_CODE, firstRun: coaches.length === 0, leagueName: getSettings().leagueName, email: !!opts.mailer });
  }));

  // Forgotten PIN: a one-hour link by email (only for coaches who added an email address).
  const lastResetMail = new Map<number, number>();
  api.post('/auth/forgot', wrap((req, res) => {
    // The reset link must use the configured address: a link built from the request's Host header could point anywhere.
    if (!opts.mailer || !opts.siteUrl) return res.status(400).json({ error: "Email isn't set up on this site. Ask the commissioner to reset your PIN." });
    const row = db.prepare('SELECT id, email FROM coaches WHERE name = ?').get(String(req.body.name ?? '').trim()) as { id: number; email: string | null } | undefined;
    const answer = { ok: true, message: 'If that coach has an email address on the site, a link to choose a new PIN is on its way. No email? Ask the commissioner.' };
    if (!row?.email) return res.json(answer);
    if (Date.now() - (lastResetMail.get(row.id) ?? 0) < 2 * 60_000) return res.json(answer);
    lastResetMail.set(row.id, Date.now());
    const token = crypto.randomBytes(24).toString('hex');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    db.prepare(`DELETE FROM pin_resets WHERE coach_id = ? OR expires_at < datetime('now')`).run(row.id);
    db.prepare(`INSERT INTO pin_resets (token_hash, coach_id, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))`).run(hash, row.id);
    quietly(() => notify.pinReset(row.id, token));
    res.json(answer);
  }));
  api.post('/auth/reset', wrap((req, res) => {
    const hash = crypto.createHash('sha256').update(String(req.body.token ?? '')).digest('hex');
    const r = db.prepare(`SELECT coach_id FROM pin_resets WHERE token_hash = ? AND expires_at > datetime('now')`).get(hash) as { coach_id: number } | undefined;
    if (!r) return res.status(400).json({ error: 'That link has expired or was already used. Ask for a new one.' });
    if (!validPin(req.body.pin)) return res.status(400).json({ error: 'PIN must be 4–8 digits.' });
    const coach = db.prepare('SELECT id, name, is_admin FROM coaches WHERE id = ?').get(r.coach_id) as { id: number; name: string; is_admin: number };
    tx(() => {
      db.prepare('UPDATE coaches SET pin_hash = ? WHERE id = ?').run(hashPin(req.body.pin), coach.id);
      db.prepare('DELETE FROM pin_resets WHERE coach_id = ?').run(coach.id);
      db.prepare('DELETE FROM sessions WHERE coach_id = ?').run(coach.id);
    });
    clearFailures(coach.name);
    setSessionCookie(res, createSession(db, coach.id));
    res.json({ coach });
  }));

  api.get('/auth/me', (req, res) => { res.json({ coach: req.coach ?? null }); });

  api.post('/auth/register', wrap((req, res) => {
    const name = String(req.body.name ?? '').trim();
    const { pin, invite } = req.body;
    if (!name || name.length > 32) return res.status(400).json({ error: 'Choose a coach name (max 32 characters).' });
    if (!validPin(pin)) return res.status(400).json({ error: 'PIN must be 4–8 digits.' });
    if (process.env.INVITE_CODE && invite !== process.env.INVITE_CODE) return res.status(403).json({ error: 'Wrong invite code.' });
    if (db.prepare('SELECT 1 FROM coaches WHERE name = ?').get(name)) return res.status(409).json({ error: 'That coach name is taken.' });
    const count = (db.prepare('SELECT COUNT(*) AS n FROM coaches').get() as { n: number }).n;
    const r = db.prepare('INSERT INTO coaches (name, pin_hash, is_admin) VALUES (?, ?, ?)').run(name, hashPin(pin), count === 0 ? 1 : 0);
    const id = Number(r.lastInsertRowid);
    setSessionCookie(res, createSession(db, id));
    res.json({ coach: { id, name, is_admin: count === 0 ? 1 : 0 } });
  }));

  api.post('/auth/login', wrap((req, res) => {
    const name = String(req.body.name ?? '').trim().slice(0, 64);
    const pin = String(req.body.pin ?? '').slice(0, 64);
    const ip = req.ip ?? '';
    const wait = loginLocked(name, ip);
    if (wait) return res.status(429).json({ error: `Too many wrong PINs. Try again in ${Math.ceil(wait / 60)} min.` });
    const row = db.prepare('SELECT id, name, pin_hash, is_admin FROM coaches WHERE name = ?').get(name) as
      | { id: number; name: string; pin_hash: string; is_admin: number } | undefined;
    if (!row || !verifyPin(pin, row.pin_hash)) {
      recordFailure(name, ip, !!row);
      return res.status(401).json({ error: 'Wrong name or PIN.' });
    }
    clearFailures(name, ip);
    setSessionCookie(res, createSession(db, row.id));
    res.json({ coach: { id: row.id, name: row.name, is_admin: row.is_admin } });
  }));

  api.post('/auth/logout', (req, res) => {
    if (req.sessionToken) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
    res.clearCookie(COOKIE);
    res.json({ ok: true });
  });

  api.post('/auth/pin', requireCoach, wrap((req, res) => {
    const { oldPin, newPin } = req.body;
    const row = db.prepare('SELECT pin_hash FROM coaches WHERE id = ?').get(req.coach!.id) as { pin_hash: string };
    const ip = req.ip ?? '';
    const wait = loginLocked(req.coach!.name, ip);
    if (wait) return res.status(429).json({ error: `Too many wrong PINs. Try again in ${Math.ceil(wait / 60)} min.` });
    if (!verifyPin(String(oldPin ?? '').slice(0, 64), row.pin_hash)) {
      recordFailure(req.coach!.name, ip);
      return res.status(401).json({ error: 'Current PIN is wrong.' });
    }
    if (!validPin(newPin)) return res.status(400).json({ error: 'PIN must be 4–8 digits.' });
    tx(() => {
      db.prepare('UPDATE coaches SET pin_hash = ? WHERE id = ?').run(hashPin(newPin), req.coach!.id);
      // a new PIN signs out every other device (someone else may know the old one)
      db.prepare('DELETE FROM sessions WHERE coach_id = ? AND token != ?').run(req.coach!.id, req.sessionToken ?? '');
    });
    res.json({ ok: true });
  }));

  // league name etc. are public (shown on the login screen)
  api.get('/settings', (_req, res) => { res.json(getSettings()); });

  // everything below needs a logged-in coach
  api.use(requireCoach);

  // ---------- my account: email address and which emails I want ----------
  const accountOf = (id: number) => {
    const row = db.prepare('SELECT email, email_prefs, is_admin, discord_id FROM coaches WHERE id = ?').get(id) as { email: string | null; email_prefs: string | null; is_admin: number; discord_id: string | null };
    return { email: row.email ?? '', prefs: prefsOf(row), mailEnabled: !!opts.mailer, discordId: row.discord_id ?? '', discordEnabled: !!discordConfig() };
  };
  api.get('/account', wrap((req, res) => { res.json(accountOf(req.coach!.id)); }));
  api.put('/account', wrap((req, res) => {
    // each field is optional: what is left out stays as it is
    const email = req.body.email === undefined
      ? ((db.prepare('SELECT email FROM coaches WHERE id = ?').get(req.coach!.id) as { email: string | null }).email ?? '')
      : String(req.body.email ?? '').trim();
    if (email && !validEmail(email)) return res.status(400).json({ error: "That doesn't look like an email address." });
    const prefs = prefsOf(db.prepare('SELECT email_prefs FROM coaches WHERE id = ?').get(req.coach!.id) as { email_prefs: string | null });
    for (const k of Object.keys(EMAIL_KINDS) as EmailKind[]) if (typeof req.body.prefs?.[k] === 'boolean') prefs[k] = req.body.prefs[k];
    if (req.body.discordId !== undefined) {
      const discordId = String(req.body.discordId ?? '').trim();
      if (discordId && !validDiscordId(discordId)) return res.status(400).json({ error: 'A Discord user ID is a long number (17 to 20 digits), not your user name. See the help below the box.' });
      db.prepare('UPDATE coaches SET discord_id = ? WHERE id = ?').run(discordId || null, req.coach!.id);
    }
    db.prepare('UPDATE coaches SET email = ?, email_prefs = ? WHERE id = ?').run(email || null, JSON.stringify(prefs), req.coach!.id);
    res.json(accountOf(req.coach!.id));
  }));
  api.post('/account/test-email', wrap((req, res) => {
    const problem = notify.test(req.coach!.id);
    if (problem) return res.status(400).json({ error: problem });
    res.json({ ok: true });
  }));

  // ---------- league settings ----------
  api.put('/settings', requireAdmin, wrap((req, res) => {
    const cur = getSettings();
    const b = req.body ?? {};
    const next: LeagueSettings = {
      leagueName: typeof b.leagueName === 'string' && b.leagueName.trim() ? b.leagueName.trim().slice(0, 60) : cur.leagueName,
    };
    db.prepare(`INSERT INTO settings (key, value) VALUES ('league', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify(next));
    res.json(next);
  }));

  // ---------- tier lists ----------
  api.get('/tiers', (_req, res) => { res.json(tierLists()); });
  api.put('/tiers', requireAdmin, wrap((req, res) => {
    const lists = cleanTierLists(req.body?.lists);
    db.prepare(`INSERT INTO settings (key, value) VALUES ('tiers', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify(lists));
    setTierLists(lists);
    // competitions still taking entries that no team could now enter
    const open = db.prepare(`SELECT * FROM competitions WHERE status != 'finished'`).all() as unknown as CompRow[];
    const warnings = open.flatMap((c) => competitionEntryProblems(rulesFor(c), compSettings(c.settings)).map((p) => `${c.name}: ${p}`));
    res.json({ lists, warnings });
  }));

  // ---------- rulesets ----------
  const rulesetUsage = (id: number) => ({
    teams: (db.prepare(`SELECT COUNT(*) AS n FROM teams WHERE ruleset_id = ? AND status != 'retired'`).get(id) as { n: number }).n,
    competitions: (db.prepare('SELECT COUNT(*) AS n FROM competitions WHERE ruleset_id = ?').get(id) as { n: number }).n,
  });
  api.get('/presets', (_req, res) => { res.json(PRESET_IDS.map((id) => ({ id, ...PRESETS[id] }))); });
  api.get('/rulesets', wrap((_req, res) => {
    const rows = db.prepare('SELECT * FROM rulesets ORDER BY archived, id').all() as unknown as RulesetRow[];
    res.json(rows.map((r) => ({ ...rulesetFromRow(r), usage: rulesetUsage(r.id) })));
  }));
  api.get('/rulesets/:id', wrap((req, res) => {
    const r = getRuleset(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'Ruleset not found.' });
    res.json({ ...r, usage: rulesetUsage(r.id), check: checkRuleset(r) });
  }));
  /**
   * Everything wrong with a ruleset as it would be saved: impossible combinations (errors) and
   * likely mistakes (warnings), including for a ruleset in use, what the change does to its teams.
   */
  const rulesetReview = (data: RulesetData, sanitizeErrors: string[], cur?: Ruleset) => {
    const check = checkRuleset(data);
    const errors = [...sanitizeErrors, ...check.errors];
    const warnings = [...check.warnings];
    if (cur) {
      const rows = db.prepare(`SELECT * FROM teams WHERE ruleset_id = ? AND status != 'retired'`).all(cur.id) as unknown as TeamRow[];
      errors.push(...changeProblems(cur, data, rows.length).errors);
      const broken = rows.filter((row) => compositionErrors(parseTeam(row), { ...data, id: cur.id }).some((e) => !e.startsWith('Treasury')));
      if (broken.length) warnings.push(`${broken.length === 1 ? 'This team no longer meets' : `${broken.length} teams no longer meet`} these rules and must fix their roster before hiring again: ${broken.slice(0, 8).map((r) => r.name).join(', ')}${broken.length > 8 ? '…' : ''}.`);
    }
    return { errors, warnings };
  };
  api.post('/rulesets/check', requireAdmin, wrap((req, res) => {
    const b = (req.body ?? {}) as Partial<RulesetData> & { id?: number };
    const cur = b.id ? getRuleset(Number(b.id)) : null;
    const base = cur ?? PRESETS[PRESET_IDS.includes(b.base as PresetId) ? (b.base as PresetId) : 'sevens-spp'];
    const { data, errors } = sanitizeRuleset({ ...base, ...b }, base);
    res.json(rulesetReview(data, errors, cur ?? undefined));
  }));
  api.post('/rulesets', requireAdmin, wrap((req, res) => {
    const b = (req.body ?? {}) as Partial<RulesetData> & { preset?: PresetId; copyFrom?: number };
    const copy = b.copyFrom ? getRuleset(Number(b.copyFrom)) : null;
    const base: RulesetData = copy ?? PRESETS[PRESET_IDS.includes(b.preset as PresetId) ? (b.preset as PresetId) : 'sevens-spp'];
    const sane = sanitizeRuleset({ ...base, ...b, base: base.base }, base);
    const { errors, warnings } = rulesetReview(sane.data, sane.errors);
    if (errors.length) throw new RuleError('This ruleset has problems.', errors);
    const data = sane.data;
    const r = db.prepare('INSERT INTO rulesets (name, data, created_by) VALUES (?, ?, ?)').run(data.name, JSON.stringify(data), req.coach!.id);
    res.json({ id: Number(r.lastInsertRowid), warnings });
  }));
  api.put('/rulesets/:id', requireAdmin, wrap((req, res) => {
    const cur = getRuleset(Number(req.params.id));
    if (!cur) return res.status(404).json({ error: 'Ruleset not found.' });
    const sane = sanitizeRuleset({ ...cur, ...(req.body ?? {}) }, cur);
    const { errors, warnings } = rulesetReview(sane.data, sane.errors, cur);
    if (errors.length) throw new RuleError('This ruleset has problems.', errors);
    const data = sane.data;
    const archived = typeof req.body?.archived === 'boolean' ? (req.body.archived ? 1 : 0) : cur.archived ? 1 : 0;
    db.prepare('UPDATE rulesets SET name = ?, data = ?, archived = ? WHERE id = ?').run(data.name, JSON.stringify(data), archived, cur.id);
    res.json({ ok: true, warnings });
  }));
  api.delete('/rulesets/:id', requireAdmin, wrap((req, res) => {
    const id = Number(req.params.id);
    const any = (db.prepare('SELECT (SELECT COUNT(*) FROM teams WHERE ruleset_id = ?) + (SELECT COUNT(*) FROM competitions WHERE ruleset_id = ?) AS n').get(id, id) as { n: number }).n;
    if (any > 0) return res.status(400).json({ error: 'Teams or competitions use this ruleset. Archive it instead.' });
    db.prepare('DELETE FROM rulesets WHERE id = ?').run(id);
    res.json({ ok: true });
  }));

  // ---------- dashboard ----------
  api.get('/dashboard', wrap((req, res) => {
    const myTeams = (db.prepare(`SELECT t.*, c.name AS coach_name FROM teams t JOIN coaches c ON c.id = t.coach_id
      WHERE t.coach_id = ? AND t.status != 'retired' ORDER BY t.updated_at DESC`).all(req.coach!.id) as unknown as TeamRow[]).map(teamSummary);
    const ids = myTeams.map((t) => t.id);
    const mine = ids.length
      ? (db.prepare(`SELECT * FROM matches WHERE status IN ('scheduled','submitted') AND (home_team_id IN (${ids.join(',')}) OR away_team_id IN (${ids.join(',')})) ORDER BY round, id`).all() as unknown as MatchRow[]).map(matchSummary)
      : [];
    // games this coach plays with a team lent to them
    const lent = (db.prepare(`SELECT * FROM matches WHERE status IN ('scheduled','submitted') AND (json_extract(loans, '$.home') = ? OR json_extract(loans, '$.away') = ?) ORDER BY round, id`)
      .all(req.coach!.id, req.coach!.id) as unknown as MatchRow[]).filter((m) => !mine.some((x) => x.id === m.id)).map(matchSummary);
    mine.push(...lent);
    const recent = (db.prepare(`SELECT * FROM matches WHERE status = 'confirmed' ORDER BY played_at DESC, id DESC LIMIT 10`).all() as unknown as MatchRow[]).map(matchSummary);
    const competitions = (db.prepare(`SELECT c.id, c.name, c.format, c.status, c.ruleset_id AS rulesetId, r.name AS rulesetName,
      (SELECT COUNT(*) FROM competition_teams ct WHERE ct.competition_id = c.id) AS teams
      FROM competitions c LEFT JOIN rulesets r ON r.id = c.ruleset_id WHERE c.status != 'finished' ORDER BY c.id DESC`).all());
    // games under way on the virtual pitch, anywhere in the league (anyone can watch), and ones waiting to kick off
    const live = openMatches().map(matchSummary);
    res.json({ myTeams, myMatches: mine, recent, competitions, live });
  }));

  // The open online matches, for the bar along the top of every page: live, or with one coach waiting at Start the match.
  api.get('/live', wrap((req, res) => {
    const me = req.coach!.id;
    res.json(openMatches().map((m) => {
      const r = db.prepare(`SELECT json_extract(state, '$.ready.home') AS home, json_extract(state, '$.ready.away') AS away FROM boards WHERE match_id = ?`).get(m.id) as { home: number | null; away: number | null };
      const mySide = (['home', 'away'] as const).find((x) => playerOfSide(m, x) === me) ?? null;
      return { ...matchSummary(m), mySide, ready: { home: r.home === 1, away: r.away === 1 } };
    }));
  }));

  // ---------- league history ----------
  api.get('/history', wrap((_req, res) => {
    const rows = db.prepare(`SELECT t.*, c.name AS coach_name FROM teams t JOIN coaches c ON c.id = t.coach_id`).all() as unknown as TeamRow[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const teams = new Map(rows.map((r) => [r.id, parseTeam(r)]));
    const info = (id: number) => {
      const r = byId.get(id)!;
      return { id: r.id, name: r.name, coachId: r.coach_id, coachName: r.coach_name, rosterId: r.roster_id, colors: teams.get(id)!.colors ?? null, crest: teams.get(id)!.crest ?? null, image: teamImageUrl(r) };
    };

    // Champions of finished competitions, newest first
    const comps = db.prepare(`SELECT * FROM competitions WHERE status = 'finished' ORDER BY id DESC`).all() as unknown as CompRow[];
    const titles = new Map<number, number>();
    const champions = comps.map((c) => {
      const winner = championIdOf(c.id);
      if (winner) titles.set(winner, (titles.get(winner) ?? 0) + 1);
      const last = db.prepare(`SELECT MAX(played_at) AS d FROM matches WHERE competition_id = ? AND status = 'confirmed'`).get(c.id) as { d: string | null };
      return { id: c.id, name: c.name, format: c.format, rulesetName: rulesFor(c).name, champion: winner ? info(winner) : null, finishedOn: last.d };
    });

    // All-time team and coach records, from every confirmed match (friendlies too)
    type Rec = { played: number; won: number; drawn: number; lost: number; tdFor: number; tdAgainst: number; casFor: number; casAgainst: number; titles: number };
    const blank = (): Rec => ({ played: 0, won: 0, drawn: 0, lost: 0, tdFor: 0, tdAgainst: 0, casFor: 0, casAgainst: 0, titles: 0 });
    const teamRec = new Map<number, Rec>();
    const games: { id: number; home: ReturnType<typeof info>; away: ReturnType<typeof info>; score: [number, number]; cas: [number, number]; playedAt: string | null }[] = [];
    const fallen: { teamId: number; teamName: string; playerId: string; name: string; number: string; position: string; career: Player['career']; matchId: number | null; opponent: string | null; diedOn: string | null }[] = [];
    const ms = db.prepare(`SELECT * FROM matches WHERE status = 'confirmed' ORDER BY played_at, id`).all() as unknown as MatchRow[];
    const deaths = new Map<string, { matchId: number; opponent: string | null; diedOn: string | null }>();
    for (const m of ms) {
      const o = JSON.parse(m.outcome!) as { score: [number, number]; cas: [number, number]; winner: number | null };
      const sides = [[m.home_team_id, 0], [m.away_team_id, 1]] as const;
      for (const [id, i] of sides) {
        const r = teamRec.get(id) ?? blank();
        r.played++;
        r.tdFor += o.score[i]; r.tdAgainst += o.score[1 - i];
        r.casFor += o.cas[i]; r.casAgainst += o.cas[1 - i];
        if (o.score[0] === o.score[1] && !o.winner) r.drawn++;
        else if (o.winner === id || (!o.winner && o.score[i] > o.score[1 - i])) r.won++;
        else r.lost++;
        teamRec.set(id, r);
      }
      games.push({ id: m.id, home: info(m.home_team_id), away: info(m.away_team_id), score: o.score, cas: o.cas, playedAt: m.played_at });
      const report = JSON.parse(m.report!) as MatchReport;
      for (const [s, id, opp] of [['home', m.home_team_id, m.away_team_id], ['away', m.away_team_id, m.home_team_id]] as const) {
        for (const [pid, line] of Object.entries(report[s].players)) {
          if (line.injury === 'dead') deaths.set(`${id}:${pid}`, { matchId: m.id, opponent: byId.get(opp)!.name, diedOn: m.played_at });
        }
      }
    }
    for (const [id, n] of titles) { const r = teamRec.get(id) ?? blank(); r.titles = n; teamRec.set(id, r); }

    const coachRec = new Map<number, Rec & { coachId: number; coachName: string; teams: number }>();
    for (const [id, r] of teamRec) {
      const row = byId.get(id)!;
      const c = coachRec.get(row.coach_id) ?? { ...blank(), coachId: row.coach_id, coachName: row.coach_name!, teams: 0 };
      for (const k of Object.keys(blank()) as (keyof Rec)[]) c[k] += r[k];
      c.teams++;
      coachRec.set(row.coach_id, c);
    }
    const rate = (r: Rec) => (r.played ? (r.won + r.drawn / 2) / r.played : 0);
    const order = (a: Rec, b: Rec) => b.titles - a.titles || b.won - a.won || rate(b) - rate(a) || b.tdFor - a.tdFor;

    // Players: career leaders (the living, the retired and the dead) and the fallen
    type P = { teamId: number; teamName: string; playerId: string; name: string; number: string; status: string; td: number; cas: number; kills: number; cmp: number; int: number; mvp: number; games: number; spp: number };
    const players: P[] = [];
    for (const [id, t] of teams) {
      const row = byId.get(id)!;
      for (const p of t.players) {
        players.push({ teamId: id, teamName: row.name, playerId: p.id, name: p.name, number: p.number, status: p.status, ...p.career, spp: p.sppEarned });
        if (p.status === 'dead') {
          const d = deaths.get(`${id}:${p.id}`);
          fallen.push({
            teamId: id, teamName: row.name, playerId: p.id, name: p.name, number: p.number,
            position: positionFor(t, p).name,
            career: p.career, matchId: d?.matchId ?? null, opponent: d?.opponent ?? null, diedOn: d?.diedOn ?? null,
          });
        }
      }
    }
    fallen.sort((a, b) => (b.diedOn ?? '').localeCompare(a.diedOn ?? ''));
    const top = (k: keyof P) => players.filter((p) => (p[k] as number) > 0).sort((a, b) => (b[k] as number) - (a[k] as number) || b.games - a.games).slice(0, 5);
    const topGames = (score: (g: typeof games[number]) => number) => games.filter((g) => score(g) > 0).sort((a, b) => score(b) - score(a) || b.id - a.id).slice(0, 3);

    res.json({
      champions,
      teams: [...teamRec].map(([id, r]) => ({ ...info(id)!, ...r, status: byId.get(id)!.status })).sort(order),
      coaches: [...coachRec.values()].sort(order),
      players: { td: top('td'), cas: top('cas'), kills: top('kills'), spp: top('spp'), mvp: top('mvp'), cmp: top('cmp'), games: top('games') },
      games: {
        biggestWin: topGames((g) => Math.abs(g.score[0] - g.score[1])),
        mostTouchdowns: topGames((g) => g.score[0] + g.score[1]),
        mostCasualties: topGames((g) => g.cas[0] + g.cas[1]),
      },
      fallen,
      totals: { matches: ms.length, touchdowns: games.reduce((t, g) => t + g.score[0] + g.score[1], 0), casualties: games.reduce((t, g) => t + g.cas[0] + g.cas[1], 0), deaths: fallen.length },
    });
  }));

  // ---------- teams ----------
  const customRosterRow = (id: unknown) => db.prepare('SELECT * FROM custom_rosters WHERE id = ?').get(Number(id)) as CustomRosterRow | undefined;
  const rosterInUse = (id: number) => !!db.prepare('SELECT 1 AS x FROM teams WHERE roster_id = ? LIMIT 1').get(`${CUSTOM_PREFIX}${id}`);
  /** Approved rosters for everyone; a coach also sees their own drafts; the commissioner sees all of them. */
  api.get('/custom-rosters', wrap((req, res) => {
    const rows = db.prepare('SELECT * FROM custom_rosters ORDER BY id').all() as unknown as CustomRosterRow[];
    const mine = (r: CustomRosterRow) => r.status === 'approved' || r.coach_id === req.coach!.id || req.coach!.is_admin === 1;
    res.json(rows.filter(mine).map((r) => ({ ...customRosterOf(r), inUse: rosterInUse(r.id) })));
  }));
  const customBody = (req: { body: Record<string, unknown> }, id: string) => {
    const roster = cleanCustomRoster(req.body.roster, id);
    return { roster, errors: customRosterErrors(roster) };
  };
  api.post('/custom-rosters', wrap((req, res) => {
    const { roster, errors } = customBody(req, `${CUSTOM_PREFIX}0`);
    if (errors.length) return res.status(400).json({ error: errors[0], details: errors });
    // the commissioner's own designs need no one's approval
    const status = req.coach!.is_admin ? 'approved' : 'pending';
    const r = db.prepare('INSERT INTO custom_rosters (coach_id, status, data) VALUES (?, ?, ?)').run(req.coach!.id, status, JSON.stringify(roster));
    loadCustomRosters();
    const id = Number(r.lastInsertRowid);
    res.json({ id: `${CUSTOM_PREFIX}${id}`, status });
  }));
  api.put('/custom-rosters/:id', wrap((req, res) => {
    const row = customRosterRow(req.params.id);
    if (!row) return res.status(404).json({ error: 'Team type not found.' });
    if (row.coach_id !== req.coach!.id && !req.coach!.is_admin) return res.status(403).json({ error: 'Only its designer or the commissioner can change this team type.' });
    if (rosterInUse(row.id)) return res.status(400).json({ error: 'Teams have been built from this team type, so it can no longer change. Copy it into a new design instead.' });
    const { roster, errors } = customBody(req, `${CUSTOM_PREFIX}${row.id}`);
    if (errors.length) return res.status(400).json({ error: errors[0], details: errors });
    const status = req.coach!.is_admin ? 'approved' : 'pending';
    db.prepare(`UPDATE custom_rosters SET data = ?, status = ?, review_note = '', updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(roster), status, row.id);
    loadCustomRosters();
    res.json({ ok: true, status });
  }));
  api.post('/custom-rosters/:id/review', requireAdmin, wrap((req, res) => {
    const row = customRosterRow(req.params.id);
    if (!row) return res.status(404).json({ error: 'Team type not found.' });
    const approve = req.body.approve === true;
    if (!approve && rosterInUse(row.id)) return res.status(400).json({ error: 'Teams have been built from this team type; it stays approved.' });
    const note = String(req.body.note ?? '').trim().slice(0, 500);
    db.prepare(`UPDATE custom_rosters SET status = ?, review_note = ?, updated_at = datetime('now') WHERE id = ?`).run(approve ? 'approved' : 'rejected', note, row.id);
    loadCustomRosters();
    res.json({ ok: true });
  }));
  api.delete('/custom-rosters/:id', wrap((req, res) => {
    const row = customRosterRow(req.params.id);
    if (!row) return res.status(404).json({ error: 'Team type not found.' });
    if (row.coach_id !== req.coach!.id && !req.coach!.is_admin) return res.status(403).json({ error: 'Only its designer or the commissioner can delete this team type.' });
    if (rosterInUse(row.id)) return res.status(400).json({ error: 'Teams have been built from this team type, so it cannot be deleted.' });
    db.prepare('DELETE FROM custom_rosters WHERE id = ?').run(row.id);
    loadCustomRosters();
    res.json({ ok: true });
  }));

  api.get('/teams', wrap((_req, res) => {
    const rows = db.prepare(`SELECT t.*, c.name AS coach_name FROM teams t JOIN coaches c ON c.id = t.coach_id ORDER BY t.status = 'retired', t.name`).all() as unknown as TeamRow[];
    res.json(rows.map(teamSummary));
  }));

  api.post('/teams', wrap((req, res) => {
    const body = req.body as NewTeamRequest & { rulesetId?: number; colors?: unknown };
    const rules = getRuleset(Number(body.rulesetId));
    if (!rules) return res.status(400).json({ error: 'Choose a ruleset for the team.' });
    if (rules.archived) return res.status(400).json({ error: `"${rules.name}" is archived; choose another ruleset.` });
    const team = buildNewTeam(body, rules); // throws RuleError with details
    team.colors = cleanColors(body.colors);
    const r = db.prepare('INSERT INTO teams (coach_id, name, roster_id, status, data, ruleset_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.coach!.id, team.name, team.rosterId, 'active', JSON.stringify(team), rules.id);
    const id = Number(r.lastInsertRowid);
    log(id, req.coach!.id, 'create', `Team founded under "${rules.name}" with ${team.players.length} players. TV ${teamValue(team, rules).tv / 1000}k, treasury ${team.treasury / 1000}k.`);
    res.json({ id });
  }));

  api.get('/teams/:id', wrap((req, res) => {
    const row = getTeamRow(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Team not found.' });
    const team = parseTeam(row);
    const logRows = db.prepare('SELECT kind, text, at FROM team_log WHERE team_id = ? ORDER BY id DESC LIMIT 200').all(row.id);
    const matches = (db.prepare('SELECT * FROM matches WHERE home_team_id = ? OR away_team_id = ? ORDER BY id DESC').all(row.id, row.id) as unknown as MatchRow[]).map(matchSummary);
    const comps = db.prepare(`SELECT c.id, c.name, c.status FROM competition_teams ct JOIN competitions c ON c.id = ct.competition_id WHERE ct.team_id = ?`).all(row.id);
    const rules = rulesFor(row);
    res.json({ summary: teamSummary(row), team, rules, value: teamValue(team, rules), log: logRows, matches, competitions: comps, canEdit: canEditTeam(req, row) });
  }));

  api.post('/teams/:id/action', wrap((req, res) => {
    const row = getTeamRow(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Team not found.' });
    if (!canEditTeam(req, row)) return res.status(403).json({ error: 'Not your team.' });
    if (row.status === 'retired') return res.status(400).json({ error: 'This team is retired.' });
    const action = req.body as TeamAction;
    if (action.type === 'adjust' && !req.coach!.is_admin) return res.status(403).json({ error: 'Commissioner only.' });
    if (action.type === 'retire_team') {
      tx(() => {
        db.prepare(`UPDATE teams SET status = 'retired', updated_at = datetime('now') WHERE id = ?`).run(row.id);
        db.prepare(`DELETE FROM competition_teams WHERE team_id = ? AND competition_id IN (SELECT id FROM competitions WHERE status = 'signup')`).run(row.id);
        log(row.id, req.coach!.id, 'retire', 'Team retired.');
      });
      return res.json({ ok: true });
    }
    const pending = db.prepare(`SELECT * FROM matches WHERE status = 'submitted' AND (home_team_id = ? OR away_team_id = ?) ORDER BY id LIMIT 1`).get(row.id, row.id) as MatchRow | undefined;
    if (pending && !['rename_player', 'edit_player', 'notes', 'set_colors', 'set_crest', 'rename_team'].includes(action.type)) {
      const other = getTeamRow(pending.home_team_id === row.id ? pending.away_team_id : pending.home_team_id)!;
      const who = confirmerOf(pending);
      return res.status(409).json({
        error: `The report of ${row.name}'s game against ${other.name} is awaiting confirmation by ${who === req.coach!.id ? 'you' : coachName(who)}. The roster is locked until it is confirmed or rejected.`,
        matchId: pending.id,
      });
    }
    const rules = rulesFor(row);
    const { team, message } = applyTeamAction(parseTeam(row), action, rules);
    delete team.rulesetId; // stored in its own column
    tx(() => {
      saveTeam(row.id, team);
      if (message) log(row.id, req.coach!.id, action.type, message);
    });
    res.json({ team: { ...team, rulesetId: row.ruleset_id }, value: teamValue(team, rules), message });
  }));

  // ---------- team images ----------
  const IMAGE_MAX = 400 * 1024;
  api.get('/teams/:id/image', wrap((req, res) => {
    const img = db.prepare('SELECT mime, data FROM team_images WHERE team_id = ?').get(Number(req.params.id)) as { mime: string; data: Uint8Array } | undefined;
    if (!img) return res.status(404).json({ error: 'No image.' });
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(Buffer.from(img.data));
  }));

  api.put('/teams/:id/image', wrap((req, res) => {
    const row = getTeamRow(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Team not found.' });
    if (!canEditTeam(req, row)) return res.status(403).json({ error: 'Not your team.' });
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.dataUrl ?? ''));
    if (!m) return res.status(400).json({ error: 'Upload a PNG, JPEG or WebP image.' });
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length === 0 || buf.length > IMAGE_MAX) return res.status(400).json({ error: `Images must be under ${IMAGE_MAX / 1024} KB.` });
    tx(() => {
      db.prepare(`INSERT INTO team_images (team_id, mime, data) VALUES (?, ?, ?)
        ON CONFLICT(team_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = datetime('now')`).run(row.id, m[1], buf);
      db.prepare('UPDATE teams SET image_v = image_v + 1 WHERE id = ?').run(row.id);
      log(row.id, req.coach!.id, 'image', 'Team image updated.');
    });
    res.json({ image: teamImageUrl(getTeamRow(row.id)!) });
  }));

  api.delete('/teams/:id/image', wrap((req, res) => {
    const row = getTeamRow(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Team not found.' });
    if (!canEditTeam(req, row)) return res.status(403).json({ error: 'Not your team.' });
    tx(() => {
      db.prepare('DELETE FROM team_images WHERE team_id = ?').run(row.id);
      db.prepare('UPDATE teams SET image_v = 0 WHERE id = ?').run(row.id);
    });
    res.json({ image: null });
  }));

  // ---------- competitions ----------
  api.get('/competitions', wrap((_req, res) => {
    const rows = db.prepare('SELECT * FROM competitions ORDER BY status = \'finished\', id DESC').all() as unknown as CompRow[];
    res.json(rows.map((c) => ({
      id: c.id, name: c.name, format: c.format, status: c.status, settings: compSettings(c.settings),
      rulesetId: c.ruleset_id, rulesetName: getRuleset(c.ruleset_id)?.name ?? null,
      teams: (db.prepare('SELECT COUNT(*) AS n FROM competition_teams WHERE competition_id = ?').get(c.id) as { n: number }).n,
    })));
  }));

  api.post('/competitions', requireAdmin, wrap((req, res) => {
    const name = String(req.body.name ?? '').trim();
    if (!name) return res.status(400).json({ error: 'Name required.' });
    const raw = { ...(req.body.settings ?? {}) };
    if (req.body.stages) raw.stages = req.body.stages;
    if (!cleanStages(raw.stages)) {
      const format = req.body.format as string;
      if (!['league', 'knockout', 'open'].includes(format)) return res.status(400).json({ error: 'Unknown format.' });
      raw.stages = legacyStages(format, raw.rounds === 2 ? 2 : 1);
    }
    const rules = getRuleset(Number(req.body.rulesetId));
    if (!rules) return res.status(400).json({ error: 'Choose the ruleset for this competition.' });
    if (rules.archived) return res.status(400).json({ error: `"${rules.name}" is archived.` });
    const settings = compSettings(raw);
    const problems = [...validateStages(settings.stages), ...competitionEntryProblems(rules, settings)];
    if (problems.length) return res.status(400).json({ error: problems[0], details: problems });
    const r = db.prepare('INSERT INTO competitions (name, format, settings, created_by, ruleset_id, state) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, formatOf(settings.stages), JSON.stringify(settings), req.coach!.id, rules.id, JSON.stringify({ stage: -1, stages: [], withdrawn: [] }));
    res.json({ id: Number(r.lastInsertRowid) });
  }));

  const getComp = (id: number) => db.prepare('SELECT * FROM competitions WHERE id = ?').get(id) as CompRow | undefined;

  api.get('/competitions/:id', wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const settings = compSettings(c.settings);
    const st = compState(c);
    const teamRows = db.prepare(`SELECT t.*, cc.name AS coach_name FROM competition_teams ct JOIN teams t ON t.id = ct.team_id JOIN coaches cc ON cc.id = t.coach_id WHERE ct.competition_id = ? ORDER BY ct.joined_at`).all(c.id) as unknown as TeamRow[];
    const teams = teamRows.map(teamSummary);
    const matches = (db.prepare('SELECT * FROM matches WHERE competition_id = ? ORDER BY round, id').all(c.id) as unknown as MatchRow[]).map(matchSummary);
    const table = standings(teams.map((t) => t.id), compResults(c.id), settings.points, { bonus: settings.bonus, tiebreakers: settings.tiebreakers, bonusInPoints: settings.bonusInPoints, withdrawn: st.withdrawn });
    const rules = rulesFor(c);
    const stages = st.stages.map((s, i) => {
      const cfg = settings.stages[i];
      const p = progressOf(c, settings, st, i);
      return {
        index: i, name: stageName(cfg, i), type: cfg.type, firstRound: s.firstRound, complete: p.complete, current: i === st.stage,
        groups: p.groups, draws: s.memo.draws, byes: s.memo.byes, ties: s.memo.ties,
        ladder: cfg.type === 'ladder' ? p.groups[0].ranking : null,
      };
    });
    const cur = stages[st.stage];
    const nextIndex = st.stage + 1;
    const nextStage = c.status === 'active' && nextIndex < settings.stages.length && cur
      ? {
        index: nextIndex, name: stageName(settings.stages[nextIndex], nextIndex), ready: cur.complete || isFreePlay(settings.stages[st.stage].type),
        // a stage seeded by hand: the teams going through so far, for the commissioner to put in order
        entrants: settings.stages[nextIndex].seeding === 'manual' ? entrantsOf(c, settings, st, nextIndex).ids : null,
      }
      : null;
    res.json({
      id: c.id, name: c.name, format: c.format, status: c.status, settings, rulesetId: c.ruleset_id, rules, teams, matches, standings: table, squads: squadStandings(settings.squads, table), leaders: leaders(c.id, rules),
      stage: st.stage, stages, withdrawn: st.withdrawn, nextStage, champion: championIdOf(c.id), presetOrder: st.presetOrder ?? null,
      concessions: concessionsIn(c.id), suspended: suspendedIn(c.id, settings),
      validation: c.status === 'signup' ? validateStages(settings.stages, teams.length) : [],
    });
  }));

  /**
   * Everything that happened on the rosters of a competition's teams while they were in it: hires,
   * level-ups, injuries and results, re-drafts, commissioner adjustments. Visible to every coach.
   */
  api.get('/competitions/:id/activity', wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const limit = Math.max(1, Math.min(500, Math.trunc(Number(req.query.limit)) || 200));
    const before = Math.trunc(Number(req.query.before)) || null;
    const rows = db.prepare(`
      SELECT l.id, l.team_id AS teamId, t.name AS teamName, t.roster_id AS rosterId, l.kind, l.text, l.at, co.name AS by
      FROM team_log l
      JOIN competition_teams ct ON ct.team_id = l.team_id AND ct.competition_id = ?
      JOIN teams t ON t.id = l.team_id
      LEFT JOIN coaches co ON co.id = l.coach_id
      JOIN competitions c ON c.id = ct.competition_id
      WHERE l.at >= ct.joined_at AND (c.finished_at IS NULL OR l.at <= c.finished_at) AND (? IS NULL OR l.id < ?)
      ORDER BY l.id DESC LIMIT ?`).all(c.id, before, before, limit + 1) as { id: number }[];
    res.json({ entries: rows.slice(0, limit), more: rows.length > limit });
  }));

  api.put('/competitions/:id', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const old = compSettings(c.settings);
    const body = { ...(req.body.settings ?? {}) };
    if (req.body.stages) body.stages = req.body.stages;
    // the old form changed a league's legs through "rounds"
    if (body.rounds && !body.stages && old.stages.length === 1 && old.stages[0].type === 'round_robin' && c.status === 'signup') {
      body.stages = [{ ...old.stages[0], legs: body.rounds === 2 ? 2 : 1 }];
    }
    const settings = compSettings({ ...old, ...body });
    // holding rounds from now on: the rounds already being played stay open
    if (settings.holdRounds && !old.holdRounds && settings.openRound < 1) settings.openRound = firstUnplayedRound(c.id) ?? 1;
    const entered = new Set(compTeamIds(c.id));
    settings.squads = settings.squads.map((q) => ({ ...q, teamIds: q.teamIds.filter((t) => entered.has(t)) })).filter((q) => q.teamIds.length);
    if (JSON.stringify(settings.stages) !== JSON.stringify(old.stages)) {
      if (c.status !== 'signup') return res.status(400).json({ error: 'The competition has started; its stages can no longer change.' });
      const problems = validateStages(settings.stages);
      if (problems.length) return res.status(400).json({ error: problems[0], details: problems });
    }
    const name = String(req.body.name ?? c.name).trim() || c.name;
    let rulesetId = c.ruleset_id;
    if (req.body.rulesetId != null && Number(req.body.rulesetId) !== c.ruleset_id) {
      const joined = (db.prepare('SELECT COUNT(*) AS n FROM competition_teams WHERE competition_id = ?').get(c.id) as { n: number }).n;
      if (joined > 0) return res.status(400).json({ error: 'Teams have already joined; the ruleset can no longer change.' });
      const rules = getRuleset(Number(req.body.rulesetId));
      if (!rules) return res.status(400).json({ error: 'Ruleset not found.' });
      rulesetId = rules.id;
    }
    const entry = competitionEntryProblems(rulesFor({ ruleset_id: rulesetId }), settings);
    const limitsOf = (x: CompetitionSettings) => JSON.stringify([x.allowedRosters, x.maxTeamValue, x.minTeamValue, x.allowedTiers, x.tierMaxTeamValue]);
    if (entry.length && (limitsOf(settings) !== limitsOf(old) || rulesetId !== c.ruleset_id)) {
      return res.status(400).json({ error: entry[0], details: entry });
    }
    db.prepare('UPDATE competitions SET name = ?, settings = ?, ruleset_id = ?, format = ? WHERE id = ?').run(name, JSON.stringify(settings), rulesetId, formatOf(settings.stages), c.id);
    if (c.status === 'active') advance(c.id); // points adjustments can complete nothing, but keep the draw current
    res.json({ ok: true });
  }));

  api.delete('/competitions/:id', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const played = db.prepare(`SELECT COUNT(*) AS n FROM matches WHERE competition_id = ? AND status IN ('confirmed','forfeit')`).get(c.id) as { n: number };
    if (played.n > 0) return res.status(400).json({ error: 'Matches have been played; finish the competition instead.' });
    db.prepare('DELETE FROM competitions WHERE id = ?').run(c.id);
    res.json({ ok: true });
  }));

  api.post('/competitions/:id/join', wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const settings = compSettings(c.settings);
    const row = getTeamRow(Number(req.body.teamId));
    if (!row) return res.status(404).json({ error: 'Team not found.' });
    if (!canEditTeam(req, row)) return res.status(403).json({ error: 'Not your team.' });
    if (row.status !== 'active') return res.status(400).json({ error: 'Only active teams can join.' });
    const st = compState(c);
    const freeEntry = settings.stages.length === 1 && isFreePlay(settings.stages[0].type);
    if (c.status === 'finished' && freeEntry) return res.status(400).json({ error: 'Competition is finished.' });
    const lateEntry = c.status === 'active' && st.stage === 0 && isFreePlay(settings.stages[0].type);
    if (c.status !== 'signup' && !lateEntry) return res.status(400).json({ error: 'Sign-ups are closed.' });
    const current = db.prepare('SELECT t.coach_id, t.id FROM competition_teams ct JOIN teams t ON t.id = ct.team_id WHERE ct.competition_id = ?').all(c.id) as { coach_id: number; id: number }[];
    if (current.some((t) => t.id === row.id)) return res.status(400).json({ error: 'Already joined.' });
    if (c.ruleset_id !== row.ruleset_id) {
      return res.status(400).json({ error: `This competition uses the "${rulesFor(c).name}" ruleset; ${row.name} was built under "${rulesFor(row).name}".` });
    }
    if (settings.maxTeams && current.length >= settings.maxTeams) return res.status(400).json({ error: 'Competition is full.' });
    const perCoach = teamsPerCoachLimit(settings);
    if (perCoach > 0 && current.filter((t) => t.coach_id === row.coach_id).length >= perCoach) {
      return res.status(400).json({ error: perCoach === 1 ? 'You already have a team in this competition.' : `Each coach may enter at most ${perCoach} teams in this competition.` });
    }
    const refusal = entryRefusal(settings, rulesFor(row), row.roster_id, teamValue(parseTeam(row), rulesFor(row)).tv);
    if (refusal) return res.status(400).json({ error: refusal });
    db.prepare('INSERT INTO competition_teams (competition_id, team_id) VALUES (?, ?)').run(c.id, row.id);
    if (lateEntry) { st.stages[0].groups[0].push(row.id); saveState(c.id, st); } // a ladder's newcomers start at the bottom
    log(row.id, req.coach!.id, 'join', `Joined competition "${c.name}".`);
    res.json({ ok: true });
  }));

  api.post('/competitions/:id/leave', wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    const row = getTeamRow(Number(req.body.teamId));
    if (!c || !row) return res.status(404).json({ error: 'Not found.' });
    if (!canEditTeam(req, row)) return res.status(403).json({ error: 'Not your team.' });
    if (c.status !== 'signup' && !req.coach!.is_admin) return res.status(400).json({ error: 'The competition has started; ask the commissioner.' });
    if (c.status === 'active') {
      const err = withdraw(c, row.id, req.coach!.id);
      if (err) return res.status(400).json({ error: err });
      return res.json({ ok: true, withdrawn: true });
    }
    db.prepare('DELETE FROM competition_teams WHERE competition_id = ? AND team_id = ?').run(c.id, row.id);
    db.prepare(`DELETE FROM matches WHERE competition_id = ? AND status = 'scheduled' AND (home_team_id = ? OR away_team_id = ?)`).run(c.id, row.id, row.id);
    res.json({ ok: true });
  }));

  /** Result of a game that was not played: a walkover for `winner`, or a loss for both (winner null). */
  const forfeitOutcome = (m: MatchRow, winner: number | null, score: number) => ({
    score: winner == null ? [0, 0] : winner === m.home_team_id ? [score, 0] : [0, score], cas: [0, 0], winner,
    concededBy: winner == null ? null : winner === m.home_team_id ? m.away_team_id : m.home_team_id,
    walkover: true, bothLose: winner == null, summary: { home: [], away: [] },
  });
  const giveWalkover = (m: MatchRow, winner: number | null, coachId: number) => {
    const c = getComp(m.competition_id!)!;
    const o = forfeitOutcome(m, winner, compSettings(c.settings).walkoverScore);
    db.prepare(`UPDATE matches SET status = 'forfeit', outcome = ?, confirmed_by = ?, played_at = datetime('now'), decided_at = datetime('now') WHERE id = ?`).run(JSON.stringify(o), coachId, m.id);
    const home = getTeamRow(m.home_team_id)!, away = getTeamRow(m.away_team_id)!;
    const text = winner == null ? `Match #${m.id} (${home.name} v ${away.name}) was not played: a loss for both teams.`
      : `Match #${m.id}: walkover to ${winner === home.id ? home.name : away.name} (${o.score[0]} – ${o.score[1]}).`;
    log(home.id, coachId, 'match', text);
    log(away.id, coachId, 'match', text);
  };

  /** Takes a team out of a running competition: its remaining games are walkovers, and it goes no further. */
  const withdraw = (c: CompRow, teamId: number, coachId: number): string | null => {
    const st = compState(c);
    if (!compTeamIds(c.id).includes(teamId)) return 'That team is not in this competition.';
    if (st.withdrawn.includes(teamId)) return 'That team has already withdrawn.';
    tx(() => {
      st.withdrawn.push(teamId);
      saveState(c.id, st);
      const rows = db.prepare(`SELECT * FROM matches WHERE competition_id = ? AND status = 'scheduled' AND (home_team_id = ? OR away_team_id = ?)`).all(c.id, teamId, teamId) as unknown as MatchRow[];
      for (const m of rows) {
        const free = isFreePlay(compSettings(c.settings).stages[m.stage!].type);
        if (free) db.prepare(`UPDATE matches SET status = 'void' WHERE id = ?`).run(m.id);
        else giveWalkover(m, m.home_team_id === teamId ? m.away_team_id : m.home_team_id, coachId);
      }
      log(teamId, coachId, 'leave', `Withdrew from competition "${c.name}".`);
    });
    advance(c.id);
    return null;
  };

  api.post('/competitions/:id/withdraw', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    if (c.status !== 'active') return res.status(400).json({ error: 'Only a running competition has teams to withdraw.' });
    const err = withdraw(c, Number(req.body.teamId), req.coach!.id);
    if (err) return res.status(400).json({ error: err });
    res.json({ ok: true });
  }));

  api.post('/competitions/:id/start', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    if (c.status !== 'signup') return res.status(400).json({ error: 'Already started.' });
    const settings = compSettings(c.settings);
    const n = compTeamIds(c.id).length;
    if (n < 2 && !isFreePlay(settings.stages[0].type)) return res.status(400).json({ error: 'Need at least 2 teams.' });
    const problems = validateStages(settings.stages, n);
    if (problems.length) return res.status(400).json({ error: problems[0], details: problems });
    const st: CompState = { ...compState(c), stage: -1, stages: [], withdrawn: [] };
    const err = startStage(c, 0, st, req.body.shuffle === false, req.body.order);
    if (err) return res.status(400).json({ error: err });
    db.prepare(`UPDATE competitions SET status = 'active' WHERE id = ?`).run(c.id);
    openFirstRound(c.id);
    advance(c.id);
    res.json({ ok: true });
  }));

  /** Starts the next stage with the qualifiers of this one (stages played to a table wait for this). */
  api.post('/competitions/:id/next-stage', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    if (c.status !== 'active') return res.status(400).json({ error: 'The competition is not running.' });
    const settings = compSettings(c.settings);
    const st = compState(c);
    const i = st.stage;
    if (i + 1 >= settings.stages.length) return res.status(400).json({ error: 'This is the last stage; finish the competition instead.' });
    const cfg = settings.stages[i];
    const rows = stageRows(c.id, i);
    if (rows.some((m) => m.status === 'submitted')) return res.status(400).json({ error: 'Results are waiting to be confirmed in this stage.' });
    if (!isFreePlay(cfg.type) && !progressOf(c, settings, st, i).complete) return res.status(400).json({ error: 'Finish every game of this stage first (or give walkovers).' });
    try {
      tx(() => {
        db.prepare(`UPDATE matches SET status = 'void' WHERE competition_id = ? AND stage = ? AND status = 'scheduled'`).run(c.id, i);
        const e = startStage(c, i + 1, st, false, req.body.order);
        if (e) throw new RuleError(e);
      });
    } catch (e) {
      if (e instanceof RuleError) return res.status(400).json({ error: e.message });
      throw e;
    }
    advance(c.id);
    res.json({ ok: true });
  }));

  /**
   * The next season of a finished competition: the same ruleset and format, with every team still
   * active entered again. With divisions and `move`, the bottom teams of each division go down and
   * the top teams of the next go up; the divisions are then kept in that order when it starts.
   */
  api.post('/competitions/:id/next-season', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    if (c.status !== 'finished') return res.status(400).json({ error: 'Finish this competition before starting its next season.' });
    const name = String(req.body.name ?? '').trim().slice(0, 100);
    if (!name) return res.status(400).json({ error: 'Name required.' });
    const rules = getRuleset(c.ruleset_id);
    if (rules?.archived) return res.status(400).json({ error: `"${rules.name}" is archived; create the new season under another ruleset instead.` });
    const settings = compSettings(c.settings);
    const st = compState(c);
    const move = Math.max(0, Math.floor(Number(req.body.move) || 0));
    const first = settings.stages[0];
    const active = new Set(compTeamIds(c.id).filter((t) => getTeamRow(t)?.status === 'active'));
    let order: number[] | undefined;
    let divisions: number[][] | undefined;
    if (move) {
      if (first.type !== 'round_robin' || first.groups < 2 || !st.stages[0]) return res.status(400).json({ error: 'Promotion and relegation need a first stage of divisions (a round robin with 2 or more groups) that was played.' });
      const rankings = progressOf(c, settings, st, 0).groups.map((g) => g.ranking.filter((t) => active.has(t)));
      const smallest = Math.min(...rankings.map((r) => r.length));
      if (move * 2 > smallest) return res.status(400).json({ error: `Moving ${move} up and ${move} down needs divisions of at least ${move * 2} teams; the smallest has ${smallest}.` });
      divisions = promoteRelegate(rankings, move);
      order = divisions.flat();
    }
    const next = {
      ...settings, adjustments: [], deadlines: {},
      stages: settings.stages.map((s, i) => (i === 0 && move ? { ...s, seeding: 'manual' as const, groupFill: 'blocks' as const } : s)),
    };
    const id = tx(() => {
      const r = db.prepare('INSERT INTO competitions (name, format, settings, created_by, ruleset_id, state) VALUES (?, ?, ?, ?, ?, ?)')
        .run(name, c.format, JSON.stringify(next), req.coach!.id, c.ruleset_id, JSON.stringify({ stage: -1, stages: [], withdrawn: [], ...(order ? { presetOrder: order, presetGroups: divisions } : {}) }));
      const newId = Number(r.lastInsertRowid);
      const ins = db.prepare('INSERT INTO competition_teams (competition_id, team_id) VALUES (?, ?)');
      for (const t of order ?? [...active]) ins.run(newId, t);
      return newId;
    });
    res.json({ id });
  }));

  // ---------------------------------------------------------------- tournament series
  /** Every team's final place in a competition, best first (nothing until it has started). */
  const finalPlaces = (c: CompRow): { teamId: number; coachId: number }[] => {
    const settings = compSettings(c.settings);
    const st = compState(c);
    if (st.stage < 0) return [];
    const stages = st.stages.slice(0, st.stage + 1).map((_, i) => progressOf(c, settings, st, i).groups.map((g) => g.ranking));
    return finalOrder(stages, st.withdrawn).map((teamId) => ({ teamId, coachId: getTeamRow(teamId)?.coach_id ?? 0 }));
  };
  interface SeriesDbRow { id: number; name: string; settings: string; created_at: string }
  const seriesView = (row: SeriesDbRow) => {
    const settings = cleanSeries(JSON.parse(row.settings));
    const comps = settings.competitionIds.map((id) => getComp(id)).filter((c): c is CompRow => !!c);
    const events = comps.map((c) => ({ competitionId: c.id, finished: c.status === 'finished', order: finalPlaces(c) }));
    const coachName = (id: number) => (db.prepare('SELECT name FROM coaches WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? '?';
    const table = seriesStandings(settings, events).map((r) => ({
      ...r, coachName: coachName(r.coachId), teamName: r.teamId ? getTeamRow(r.teamId)?.name ?? '?' : null,
    }));
    return {
      id: row.id, name: row.name, settings, table,
      competitions: comps.map((c) => ({ id: c.id, name: c.name, status: c.status })),
    };
  };
  api.get('/series', wrap((_req, res) => {
    const rows = db.prepare('SELECT * FROM series ORDER BY id DESC').all() as unknown as SeriesDbRow[];
    res.json(rows.map((r) => { const v = cleanSeries(JSON.parse(r.settings)); return { id: r.id, name: r.name, events: v.competitionIds.length }; }));
  }));
  api.get('/series/:id', wrap((req, res) => {
    const row = db.prepare('SELECT * FROM series WHERE id = ?').get(Number(req.params.id)) as SeriesDbRow | undefined;
    if (!row) return res.status(404).json({ error: 'Series not found.' });
    res.json(seriesView(row));
  }));
  const seriesBody = (req: { body: Record<string, unknown> }, old?: SeriesDbRow) => {
    const name = String(req.body.name ?? old?.name ?? '').trim().slice(0, 100);
    const settings = cleanSeries({ ...(old ? JSON.parse(old.settings) : {}), ...((req.body.settings as object) ?? {}) });
    const missing = settings.competitionIds.filter((id) => !getComp(id));
    return { name, settings, error: !name ? 'Name required.' : missing.length ? `Competition ${missing.join(', ')} not found.` : null };
  };
  api.post('/series', requireAdmin, wrap((req, res) => {
    const b = seriesBody(req);
    if (b.error) return res.status(400).json({ error: b.error });
    const r = db.prepare('INSERT INTO series (name, settings) VALUES (?, ?)').run(b.name, JSON.stringify(b.settings));
    res.json({ id: Number(r.lastInsertRowid) });
  }));
  api.put('/series/:id', requireAdmin, wrap((req, res) => {
    const row = db.prepare('SELECT * FROM series WHERE id = ?').get(Number(req.params.id)) as SeriesDbRow | undefined;
    if (!row) return res.status(404).json({ error: 'Series not found.' });
    const b = seriesBody(req, row);
    if (b.error) return res.status(400).json({ error: b.error });
    db.prepare('UPDATE series SET name = ?, settings = ? WHERE id = ?').run(b.name, JSON.stringify(b.settings), row.id);
    res.json({ ok: true });
  }));
  api.delete('/series/:id', requireAdmin, wrap((req, res) => {
    db.prepare('DELETE FROM series WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  }));

  /** Kept for the old knockout page: rounds are now drawn as soon as the last result is in. */
  api.post('/competitions/:id/next-round', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    const st = c ? compState(c) : null;
    const cfg = c && st ? compSettings(c.settings).stages[st.stage] : null;
    if (!c || !cfg || !isElimination(cfg.type)) return res.status(400).json({ error: 'Knockout competitions only.' });
    if (stageRows(c.id, st!.stage).some((m) => m.status === 'scheduled' || m.status === 'submitted')) return res.status(400).json({ error: 'Finish all matches of this round first.' });
    advance(c.id);
    res.json({ ok: true, champion: championIdOf(c.id) });
  }));

  /** Rounds held by the commissioner: open the next one (or any round given), so its games can be played. */
  api.post('/competitions/:id/open-round', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const s = compSettings(c.settings);
    if (!s.holdRounds) return res.status(400).json({ error: 'This competition does not hold rounds: every round is open.' });
    const round = req.body.round == null ? s.openRound + 1 : Math.trunc(Number(req.body.round));
    if (!Number.isInteger(round) || round < 0 || round > 999) return res.status(400).json({ error: 'Pick a round.' });
    s.openRound = round;
    db.prepare('UPDATE competitions SET settings = ? WHERE id = ?').run(JSON.stringify(s), c.id);
    res.json({ ok: true, openRound: round });
  }));

  /** Lifts a team's suspension for conceding: the concessions so far no longer count towards the limit. */
  api.post('/competitions/:id/lift-suspension', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const teamId = Number(req.body.teamId);
    if (!compTeamIds(c.id).includes(teamId)) return res.status(400).json({ error: 'That team is not in this competition.' });
    const s = compSettings(c.settings);
    s.concessionsForgiven[teamId] = concessionsIn(c.id)[teamId] ?? 0;
    db.prepare('UPDATE competitions SET settings = ? WHERE id = ?').run(JSON.stringify(s), c.id);
    log(teamId, req.coach!.id, 'adjust', `Suspension for conceding in "${c.name}" lifted by the commissioner.`);
    res.json({ ok: true });
  }));

  api.post('/competitions/:id/finish', requireAdmin, wrap((req, res) => {
    const c = getComp(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Competition not found.' });
    const wasFinished = c.status === 'finished';
    if (!wasFinished) finishComp(c.id);
    else db.prepare(`UPDATE matches SET status = 'void' WHERE competition_id = ? AND status = 'scheduled'`).run(c.id);
    if (!wasFinished) quietly(() => notify.competitionFinished(c.id, championOf(c.id)));
    res.json({ ok: true });
  }));

  // ---------- matches ----------
  api.post('/matches', wrap((req, res) => {
    // Friendly or open-competition match
    const home = getTeamRow(Number(req.body.homeTeamId));
    const away = getTeamRow(Number(req.body.awayTeamId));
    if (!home || !away) return res.status(404).json({ error: 'Team not found.' });
    if (home.id === away.id) return res.status(400).json({ error: 'A team cannot play itself.' });
    if (!canEditTeam(req, home) && !canEditTeam(req, away)) return res.status(403).json({ error: 'One of the teams must be yours.' });
    if (home.status !== 'active' || away.status !== 'active') return res.status(400).json({ error: 'Both teams must be active.' });
    if (home.ruleset_id !== away.ruleset_id) return res.status(400).json({ error: `Both teams must use the same ruleset (${home.name}: "${rulesFor(home).name}", ${away.name}: "${rulesFor(away).name}").` });
    let compId: number | null = null;
    let stageIndex: number | null = null;
    let tie: string | null = null;
    if (req.body.competitionId) {
      const c = getComp(Number(req.body.competitionId));
      if (!c) return res.status(404).json({ error: 'Competition not found.' });
      const settings = compSettings(c.settings);
      const st = compState(c);
      const i = Math.max(0, st.stage);
      const cfg = settings.stages[i];
      if (!isFreePlay(cfg.type) || c.status === 'finished') return res.status(400).json({ error: 'Matches can only be added to open competitions that are running.' });
      const members = new Set(c.status === 'signup' ? compTeamIds(c.id) : st.stages[i].groups.flat());
      for (const t of st.withdrawn) members.delete(t);
      if (!members.has(home.id) || !members.has(away.id)) return res.status(400).json({ error: 'Both teams must be in the competition.' });
      if (c.status === 'signup') {
        // a stage of open play or a ladder starts with any number of teams, unless the commissioner must seed it first
        const err = tx(() => {
          const e = startStage(c, 0, st);
          if (!e) db.prepare(`UPDATE competitions SET status = 'active' WHERE id = ?`).run(c.id);
          return e;
        });
        if (err) return res.status(400).json({ error: `The commissioner must start this competition first (${err})` });
      }
      const rows = stageRows(c.id, i).filter((m) => m.status !== 'void');
      const involves = (m: MatchRow, t: number) => m.home_team_id === t || m.away_team_id === t;
      if (cfg.maxGamesPerPair && rows.filter((m) => involves(m, home.id) && involves(m, away.id)).length >= cfg.maxGamesPerPair) {
        return res.status(400).json({ error: `These teams have already played each other ${cfg.maxGamesPerPair === 1 ? 'once' : `${cfg.maxGamesPerPair} times`}, the most this competition allows.` });
      }
      for (const t of [home, away]) {
        if (cfg.maxGamesPerTeam && rows.filter((m) => involves(m, t.id)).length >= cfg.maxGamesPerTeam) return res.status(400).json({ error: `${t.name} has played its ${cfg.maxGamesPerTeam} games.` });
      }
      if (cfg.maxInARow) {
        for (const t of [home, away]) {
          const last = rows.filter((m) => involves(m, t.id)).sort((a, b) => b.id - a.id).slice(0, cfg.maxInARow);
          if (last.length === cfg.maxInARow && last.every((m) => involves(m, home.id) && involves(m, away.id))) {
            return res.status(400).json({ error: `${t.name} has played its last ${cfg.maxInARow === 1 ? 'game' : `${cfg.maxInARow} games`} against this opponent; play someone else first.` });
          }
        }
      }
      if (cfg.maxTvGap) {
        const gap = Math.abs(teamValue(parseTeam(home), rulesFor(home)).tv - teamValue(parseTeam(away), rulesFor(away)).tv);
        if (gap > cfg.maxTvGap * 1000) return res.status(400).json({ error: `These teams are ${Math.round(gap / 1000)}k Team Value apart; this competition allows at most ${cfg.maxTvGap}k.` });
      }
      if (cfg.type === 'ladder') {
        const fresh = getComp(c.id)!;
        const fst = compState(fresh);
        const order = ladderOrder({ cfg, groups: fst.stages[i].groups, withdrawn: fst.withdrawn, matches: stageRows(c.id, i).map((m) => toStageMatch(m, fst.stages[i].firstRound)) });
        const gap = Math.abs(order.indexOf(home.id) - order.indexOf(away.id));
        if (gap > cfg.challengeRange) return res.status(400).json({ error: `On the ladder a team may challenge at most ${cfg.challengeRange} ${cfg.challengeRange === 1 ? 'place' : 'places'} above itself.` });
        for (const t of [home, away]) {
          if (rows.some((m) => involves(m, t.id) && (m.status === 'scheduled' || m.status === 'submitted'))) return res.status(400).json({ error: `${t.name} already has a challenge to play.` });
        }
      }
      compId = c.id;
      stageIndex = i;
      tie = cfg.type;
    }
    const r = db.prepare('INSERT INTO matches (competition_id, home_team_id, away_team_id, stage, tie) VALUES (?, ?, ?, ?, ?)').run(compId, home.id, away.id, stageIndex, tie);
    const id = Number(r.lastInsertRowid);
    quietly(() => notify.matchArranged(id, req.coach!.id));
    res.json({ id });
  }));

  api.get('/matches/:id', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    const home = getTeamRow(m.home_team_id)!;
    const away = getTeamRow(m.away_team_id)!;
    const outcome = m.outcome ? JSON.parse(m.outcome) : null;
    const comp = m.competition_id ? getComp(m.competition_id) : null;
    const gameNight = parseGameNight(m.gamenight);
    const ctx = { home: parseTeam(home), away: parseTeam(away), rules: matchRules(m) };
    res.json({
      ...matchSummary(m),
      report: m.report ? JSON.parse(m.report) : null,
      gameNight, gameBudgets: budgets(gameNight, ctx),
      mySides: { home: canPlay(req, m, 'home'), away: canPlay(req, m, 'away') },
      // who may lend a side for this match (its owner or the commissioner), and to whom
      canLoan: m.status === 'scheduled' ? { home: canEditTeam(req, home), away: canEditTeam(req, away) } : { home: false, away: false },
      loanCandidates: m.status === 'scheduled' && (canEditTeam(req, home) || canEditTeam(req, away))
        ? db.prepare('SELECT id, name FROM coaches ORDER BY name COLLATE NOCASE').all() : [],
      outcome: outcome ? { ...outcome, before: undefined, after: undefined } : null,
      homeTeam: parseTeam(home), awayTeam: parseTeam(away), rules: matchRules(m),
      homeValue: teamValue(parseTeam(home), rulesFor(home)), awayValue: teamValue(parseTeam(away), rulesFor(away)),
      requireConfirmation: comp ? (JSON.parse(comp.settings) as CompetitionSettings).requireConfirmation : true,
      competitionFormat: comp?.format ?? null,
      knockout: ruleOf(m),
      playoff: comp && m.stage != null && compSettings(comp.settings).stages[m.stage]?.playoff ? { winnings: compSettings(comp.settings).playoffWinnings } : null,
      canWalkover: !!m.competition_id && req.coach!.is_admin === 1 && (m.status === 'scheduled' || m.status === 'submitted'),
      canDecline: m.status === 'scheduled' && !!comp && m.stage != null && isFreePlay(compSettings(comp.settings).stages[m.stage]?.type ?? 'round_robin') && canPlay(req, m, 'away')
        ? { isLoss: compSettings(comp.settings).stages[m.stage].declineIsLoss } : null,
      canSubmit: canPlay(req, m, 'home') || canPlay(req, m, 'away'),
      playBlock: playBlock(m),
      canConfirm: m.status === 'submitted' && (req.coach!.is_admin === 1 || ((canPlay(req, m, 'home') || canPlay(req, m, 'away')) && m.submitted_by !== req.coach!.id)),
      canRevert: (m.status === 'confirmed' || m.status === 'forfeit') && req.coach!.is_admin === 1,
      pitch: pitchRecord(m.id),
    });
  }));

  /** What the virtual pitch recorded for a match (score and Star Player Point actions), if it was used. */
  const pitchRecord = (matchId: number) => {
    const row = db.prepare('SELECT state FROM boards WHERE match_id = ?').get(matchId) as { state: string } | undefined;
    if (!row) return null;
    const tally = pitchTally(normalizeBoard(JSON.parse(row.state)));
    return tally.events || tally.score[0] || tally.score[1] ? tally : null;
  };
    /** A competition match follows the competition's ruleset; a friendly follows the home team's. */
  function matchRules(m: MatchRow): Ruleset {
    if (m.competition_id) { const c = getComp(m.competition_id); if (c?.ruleset_id) return rulesFor(c); }
    return rulesFor(getTeamRow(m.home_team_id)!);
  }
  /** Where a match's ruleset comes from, in words, for the pitch. */
  function matchRulesFrom(m: MatchRow): string {
    if (m.competition_id) { const c = getComp(m.competition_id); if (c?.ruleset_id) return `the ruleset of ${c.name}`; }
    return "the home team's ruleset (a friendly)";
  }
  const applyConfirmed = (m: MatchRow, report: MatchReport, coachId: number) => {
    const homeRow = getTeamRow(m.home_team_id)!;
    const awayRow = getTeamRow(m.away_team_id)!;
    const before = { home: homeRow.data, away: awayRow.data };
    const comp = m.competition_id ? getComp(m.competition_id) : null;
    const compCfg = comp ? compSettings(comp.settings) : null;
    const playoff = !!compCfg && m.stage != null && !!compCfg.stages[m.stage]?.playoff;
    const result = applyMatch(parseTeam(homeRow), parseTeam(awayRow), report, matchRules(m), m.id, Math.random, playoff ? compCfg!.playoffWinnings : 1, { friendly: !m.competition_id });
    delete result.home.rulesetId;
    delete result.away.rulesetId;
    const after = { home: JSON.stringify(result.home), away: JSON.stringify(result.away) };
    const named = report.knockoutWinner === 'home' ? homeRow.id : report.knockoutWinner === 'away' ? awayRow.id : null;
    // a level knockout game is won by the team named after extra time or a shoot-out; so is a tie level on aggregate
    const rule = ruleOf(m);
    const level = result.score[0] === result.score[1];
    const aggLevel = !!rule?.aggregateBefore && rule.aggregateBefore[0] + result.score[0] === rule.aggregateBefore[1] + result.score[1];
    const decider = (rule?.winnerOnDraw && level) || aggLevel ? named : null;
    const winner = result.winner === 'home' ? homeRow.id : result.winner === 'away' ? awayRow.id : rule?.winnerOnDraw || (!m.competition_id || m.stage == null) ? named : null;
    const outcome = {
      score: result.score, cas: result.cas, winner, decider, concededBy: report.conceded === 'home' ? homeRow.id : report.conceded === 'away' ? awayRow.id : null,
      summary: { home: result.homeLog, away: result.awayLog }, before, after,
    };
    db.prepare(`UPDATE teams SET data = ?, updated_at = datetime('now') WHERE id = ?`).run(after.home, homeRow.id);
    db.prepare(`UPDATE teams SET data = ?, updated_at = datetime('now') WHERE id = ?`).run(after.away, awayRow.id);
    db.prepare(`UPDATE matches SET status = 'confirmed', outcome = ?, confirmed_by = ?, played_at = COALESCE(played_at, datetime('now')), decided_at = datetime('now') WHERE id = ?`).run(JSON.stringify(outcome), coachId, m.id);
    const line = `${homeRow.name} ${result.score[0]} – ${result.score[1]} ${awayRow.name}`;
    log(homeRow.id, coachId, 'match', `Match #${m.id}: ${line}. ${result.homeLog.join(' ')}`);
    log(awayRow.id, coachId, 'match', `Match #${m.id}: ${line}. ${result.awayLog.join(' ')}`);
  };

  // Pre-game sequence: weather, kick-offs, fans and inducements. The server rolls the dice.
  api.post('/matches/:id/gamenight', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    if (m.status !== 'scheduled') return res.status(400).json({ error: 'The pre-game tools are only used before the result is entered.' });
    const home = getTeamRow(m.home_team_id)!;
    const away = getTeamRow(m.away_team_id)!;
    const may = { home: canPlay(req, m, 'home'), away: canPlay(req, m, 'away') };
    if (!may.home && !may.away) return res.status(403).json({ error: 'Only the two coaches (or the commissioner) can use the pre-game tools.' });
    if (blocked(req, res, m)) return;
    const ctx = { home: parseTeam(home), away: parseTeam(away), rules: matchRules(m) };
    try {
      const next = applyGameNight(parseGameNight(m.gamenight), req.body as GameNightAction, ctx, { may: (s) => may[s], admin: req.coach!.is_admin === 1 });
      db.prepare('UPDATE matches SET gamenight = ? WHERE id = ?').run(JSON.stringify(next), m.id);
      res.json({ gameNight: next, gameBudgets: budgets(next, ctx) });
    } catch (e) {
      if (e instanceof GameNightError) return res.status(400).json({ error: e.message });
      throw e;
    }
  }));

  api.post('/matches/:id/report', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    if (m.status !== 'scheduled' && !(m.status === 'submitted' && m.submitted_by === req.coach!.id)) {
      return res.status(400).json({ error: m.status === 'submitted' ? 'A report is already awaiting confirmation.' : `Match is ${m.status}.` });
    }
    const homeRow = getTeamRow(m.home_team_id)!;
    const awayRow = getTeamRow(m.away_team_id)!;
    if (!canPlay(req, m, 'home') && !canPlay(req, m, 'away')) return res.status(403).json({ error: 'Only the two coaches (or the commissioner) can enter results.' });
    if (blocked(req, res, m)) return;
    const report = req.body.report as MatchReport;
    const errors = validateReport(parseTeam(homeRow), parseTeam(awayRow), report, matchRules(m));
    if (errors.length) return res.status(400).json({ error: 'The match report has problems.', details: errors });
    const rule = ruleOf(m);
    if (rule) {
      const sc = finalScore(report);
      const named = report.knockoutWinner === 'home' || report.knockoutWinner === 'away';
      if (rule.winnerOnDraw && sc[0] === sc[1] && !named) return res.status(400).json({ error: 'A knockout game cannot end level: name the team that won it (extra time or a shoot-out).' });
      if (rule.aggregateBefore && rule.aggregateBefore[0] + sc[0] === rule.aggregateBefore[1] + sc[1] && !named) {
        return res.status(400).json({ error: `The tie is level on aggregate (${rule.aggregateBefore[0] + sc[0]} – ${rule.aggregateBefore[1] + sc[1]}): name the team that won it (extra time or a shoot-out).` });
      }
    }
    const comp = m.competition_id ? getComp(m.competition_id) : null;
    const needConfirm = comp ? (JSON.parse(comp.settings) as CompetitionSettings).requireConfirmation : true;
    // one coach playing both sides (no team lent): nobody else could confirm it
    // (judged on ownership, so lending and taking teams back can never make a result apply unconfirmed)
    const bothMine = !Object.keys(loansOf(m)).length && homeRow.coach_id === req.coach!.id && awayRow.coach_id === req.coach!.id;
    tx(() => {
      db.prepare(`UPDATE matches SET report = ?, status = 'submitted', submitted_by = ?, played_at = datetime('now') WHERE id = ?`).run(JSON.stringify(report), req.coach!.id, m.id);
      if (!needConfirm || bothMine || req.body.applyNow === true && req.coach!.is_admin) {
        applyConfirmed({ ...m, status: 'submitted' }, report, req.coach!.id);
      }
    });
    const status = getMatch(m.id)!.status;
    quietly(() => {
      if (status === 'confirmed') notify.resultConfirmed(m.id, req.coach!.id);
      else notify.resultSubmitted(m.id, req.coach!.id, finalScore(report));
    });
    if (status === 'confirmed' && m.competition_id) advance(m.competition_id);
    res.json({ ok: true, status });
  }));

  api.post('/matches/:id/confirm', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m || m.status !== 'submitted') return res.status(400).json({ error: 'Nothing to confirm.' });
    const homeRow = getTeamRow(m.home_team_id)!;
    const awayRow = getTeamRow(m.away_team_id)!;
    const involved = canPlay(req, m, 'home') || canPlay(req, m, 'away');
    if (!req.coach!.is_admin && (!involved || m.submitted_by === req.coach!.id)) return res.status(403).json({ error: 'The opposing coach (or the commissioner) must confirm.' });
    const report = JSON.parse(m.report!) as MatchReport;
    const errors = validateReport(parseTeam(homeRow), parseTeam(awayRow), report, matchRules(m));
    if (errors.length) return res.status(400).json({ error: 'The report no longer matches the rosters.', details: errors });
    tx(() => applyConfirmed(m, report, req.coach!.id));
    quietly(() => notify.resultConfirmed(m.id, req.coach!.id));
    if (m.competition_id) advance(m.competition_id);
    res.json({ ok: true });
  }));

  // Lend a team to another coach for this match only, e.g. when one coach's two teams meet in a competition.
  // The borrower then plays that side: game night, the pitch, entering and confirming the result.
  api.post('/matches/:id/loan', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    const side = req.body.side as Side;
    if (side !== 'home' && side !== 'away') return res.status(400).json({ error: 'Pick a side.' });
    if (m.status !== 'scheduled') return res.status(400).json({ error: 'A team can only be lent before the result is entered.' });
    const team = getTeamRow(side === 'home' ? m.home_team_id : m.away_team_id)!;
    const loans = loansOf(m);
    const current = loans[side];
    const raw = req.body.coachId;
    const to = raw == null || raw === '' ? null : Number(raw);
    // the owner (or the commissioner) lends and takes back; a borrower may hand the team back
    const handBack = to === null && current === req.coach!.id;
    if (!canEditTeam(req, team) && !handBack) return res.status(403).json({ error: `Only the coach of ${team.name} can lend it.` });
    if (to !== null) {
      const coach = db.prepare('SELECT id, name FROM coaches WHERE id = ?').get(to) as { id: number; name: string } | undefined;
      if (!coach) return res.status(404).json({ error: 'Coach not found.' });
      if (coach.id === team.coach_id) return res.status(400).json({ error: `${coach.name} already coaches ${team.name}: take the loan back instead.` });
      const other: Side = side === 'home' ? 'away' : 'home';
      if (playerOfSide(m, other) === coach.id) return res.status(400).json({ error: `${coach.name} plays the other side of this match.` });
      loans[side] = coach.id;
    } else {
      if (current == null) return res.status(400).json({ error: `${team.name} is not lent for this match.` });
      delete loans[side];
      // taking a team back must not leave one coach playing both sides of a game that was lent to separate them
      const other: Side = side === 'home' ? 'away' : 'home';
      const otherTeam = getTeamRow(other === 'home' ? m.home_team_id : m.away_team_id)!;
      if ((loans[other] ?? otherTeam.coach_id) === team.coach_id && loans[other] != null) {
        return res.status(400).json({ error: `${coachName(team.coach_id)} is playing the other side of this match: hand ${otherTeam.name} back first.` });
      }
    }
    const text = to !== null
      ? `Match #${m.id}: ${team.name} is lent to ${coachName(to)} for this match.`
      : `Match #${m.id}: ${team.name} is back with ${coachName(team.coach_id)} for this match${handBack ? ` (handed back by ${req.coach!.name})` : ''}.`;
    tx(() => {
      db.prepare('UPDATE matches SET loans = ? WHERE id = ?').run(Object.keys(loans).length ? JSON.stringify(loans) : null, m.id);
      log(m.home_team_id, req.coach!.id, 'loan', text);
      log(m.away_team_id, req.coach!.id, 'loan', text);
    });
    res.json({ ok: true, loans: matchSummary(getMatch(m.id)!).loans });
  }));

  api.post('/matches/:id/reject', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m || m.status !== 'submitted') return res.status(400).json({ error: 'Nothing to reject.' });
    const homeRow = getTeamRow(m.home_team_id)!;
    const awayRow = getTeamRow(m.away_team_id)!;
    if (!canPlay(req, m, 'home') && !canPlay(req, m, 'away')) return res.status(403).json({ error: 'Not your match.' });
    db.prepare(`UPDATE matches SET status = 'scheduled', submitted_by = NULL WHERE id = ?`).run(m.id);
    quietly(() => notify.resultRejected(m.id, req.coach!.id, m.submitted_by));
    res.json({ ok: true });
  }));

  /**
   * Before a competition result is undone: refuses if a later stage has started or later games of
   * a drawn stage have results, and otherwise removes the games that were drawn from it.
   */
  const unwindFor = (m: MatchRow): string | null => {
    if (!m.competition_id || m.stage == null) return null;
    const c = getComp(m.competition_id)!;
    const settings = compSettings(c.settings);
    const st = compState(c);
    if (st.stage > m.stage) return 'A later stage has already started from these results.';
    const cfg = settings.stages[m.stage];
    const s = st.stages[m.stage];
    if (!cfg || !s || cfg.type === 'round_robin' || isFreePlay(cfg.type)) return null;
    const after = stageRows(c.id, m.stage).filter((x) => x.id !== m.id && x.status !== 'void' && x.grp === m.grp
      && ((x.round ?? 0) > (m.round ?? 0) || (x.tie === m.tie && x.game > m.game)));
    if (after.some((x) => x.status !== 'scheduled')) return 'Later games were drawn from this result and have been played; undo those first.';
    const local = (m.round ?? s.firstRound) - s.firstRound + 1;
    for (const x of after) db.prepare('DELETE FROM matches WHERE id = ?').run(x.id);
    const memo = s.memo;
    let redrawn = false;
    for (const k of Object.keys(memo.draws)) {
      const [g, r] = k.split(':');
      if (Number(g) === m.grp && /^\d+$/.test(r) && Number(r) > local) { delete memo.draws[k]; redrawn = true; }
    }
    if (redrawn) delete memo.draws[`${m.grp}:3rd`];
    const gf = memo.draws[`${m.grp}:gf`];
    if (gf) memo.draws[`${m.grp}:gf`] = gf.filter((r) => r != null && r <= local);
    memo.byes = memo.byes.filter((b) => b.round <= local);
    const left = new Set(stageRows(c.id, m.stage).map((x) => `${x.grp}:${x.tie}`));
    for (const k of Object.keys(memo.ties)) if (!left.has(k)) delete memo.ties[k];
    saveState(c.id, st);
    return null;
  };

  api.post('/matches/:id/revert', requireAdmin, wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (m?.status === 'forfeit') {
      const err = tx(() => { const e = unwindFor(m); if (!e) db.prepare(`UPDATE matches SET status = 'scheduled', outcome = NULL, confirmed_by = NULL, played_at = NULL, decided_at = NULL WHERE id = ?`).run(m.id); return e; });
      if (err) return res.status(409).json({ error: err });
      for (const t of [m.home_team_id, m.away_team_id]) log(t, req.coach!.id, 'revert', `Walkover in match #${m.id} undone by the commissioner.`);
      return res.json({ ok: true });
    }
    if (!m || m.status !== 'confirmed') return res.status(400).json({ error: 'Only confirmed matches can be reverted.' });
    const o = JSON.parse(m.outcome!);
    const homeRow = getTeamRow(m.home_team_id)!;
    const awayRow = getTeamRow(m.away_team_id)!;
    if (homeRow.data !== o.after.home || awayRow.data !== o.after.away) {
      return res.status(409).json({ error: 'One of the teams has changed since this result was applied (advancements, hires or later matches). Undo those first, or adjust the team manually.' });
    }
    const err = tx(() => {
      const e = unwindFor(m);
      if (e) return e;
      db.prepare('UPDATE teams SET data = ? WHERE id = ?').run(o.before.home, homeRow.id);
      db.prepare('UPDATE teams SET data = ? WHERE id = ?').run(o.before.away, awayRow.id);
      db.prepare(`UPDATE matches SET status = 'submitted', outcome = NULL, confirmed_by = NULL, decided_at = NULL WHERE id = ?`).run(m.id);
      log(homeRow.id, req.coach!.id, 'revert', `Result of match #${m.id} reverted by the commissioner.`);
      log(awayRow.id, req.coach!.id, 'revert', `Result of match #${m.id} reverted by the commissioner.`);
      return null;
    });
    if (err) return res.status(409).json({ error: err });
    quietly(() => notify.resultReverted(m.id, req.coach!.id));
    res.json({ ok: true });
  }));

  /** A game that will not be played: a walkover for one team, or (with no winner) a loss for both. */
  api.post('/matches/:id/walkover', requireAdmin, wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    if (!m.competition_id || m.stage == null) return res.status(400).json({ error: 'Walkovers are for competition games; just remove a friendly.' });
    if (m.status !== 'scheduled' && m.status !== 'submitted') return res.status(400).json({ error: `Match is ${m.status}.` });
    const winner = req.body.winner == null ? null : Number(req.body.winner);
    if (winner != null && winner !== m.home_team_id && winner !== m.away_team_id) return res.status(400).json({ error: 'The winner must be one of the two teams.' });
    const c = getComp(m.competition_id)!;
    const cfg = compSettings(c.settings).stages[m.stage];
    if (winner == null && cfg && isElimination(cfg.type)) return res.status(400).json({ error: 'A knockout game needs a winner: give the walkover to one team, or withdraw a team.' });
    tx(() => giveWalkover(m, winner, req.coach!.id));
    advance(c.id);
    res.json({ ok: true });
  }));

  /** The challenged team (the away side of an arranged game) turns the game down. */
  api.post('/matches/:id/decline', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    const c = m.competition_id ? getComp(m.competition_id) : null;
    const cfg = c && m.stage != null ? compSettings(c.settings).stages[m.stage] : null;
    if (!c || !cfg || !isFreePlay(cfg.type)) return res.status(400).json({ error: 'Only an arranged game in open play or on a ladder can be declined.' });
    if (m.status !== 'scheduled') return res.status(400).json({ error: `Match is ${m.status}.` });
    const away = getTeamRow(m.away_team_id)!;
    if (!canPlay(req, m, 'away')) return res.status(403).json({ error: `Only the coach of ${away.name}, the team challenged, can decline.` });
    tx(() => {
      if (cfg.declineIsLoss) giveWalkover(m, m.home_team_id, req.coach!.id);
      else {
        db.prepare(`UPDATE matches SET status = 'void' WHERE id = ?`).run(m.id);
        const text = `Match #${m.id}: ${away.name} declined the game against ${getTeamRow(m.home_team_id)!.name}.`;
        log(m.home_team_id, req.coach!.id, 'match', text);
        log(away.id, req.coach!.id, 'match', text);
      }
    });
    advance(c.id);
    res.json({ ok: true, walkover: cfg.declineIsLoss });
  }));

  api.delete('/matches/:id', wrap((req, res) => {
    const m = getMatch(Number(req.params.id));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    if (m.status === 'confirmed' || m.status === 'forfeit') return res.status(400).json({ error: 'Revert the result first.' });
    const homeRow = getTeamRow(m.home_team_id)!;
    const awayRow = getTeamRow(m.away_team_id)!;
    const mine = canEditTeam(req, homeRow) || canEditTeam(req, awayRow);
    if (!req.coach!.is_admin && !(mine && !m.competition_id)) return res.status(403).json({ error: 'Only the commissioner can remove competition fixtures.' });
    if (m.competition_id && m.stage != null) {
      const c = getComp(m.competition_id)!;
      const cfg = compSettings(c.settings).stages[m.stage];
      if (cfg && (isElimination(cfg.type) || cfg.type === 'swiss') && m.status !== 'void') {
        return res.status(400).json({ error: 'The draw depends on every game of this stage: give a walkover instead.' });
      }
    }
    if (m.competition_id && m.round != null) db.prepare(`UPDATE matches SET status = 'void' WHERE id = ?`).run(m.id);
    else db.prepare('DELETE FROM matches WHERE id = ?').run(m.id);
    if (m.competition_id) advance(m.competition_id);
    res.json({ ok: true });
  }));

  // ---------- admin ----------
  api.get('/admin/coaches', requireAdmin, wrap((_req, res) => {
    res.json(db.prepare(`SELECT c.id, c.name, c.is_admin, c.created_at, c.email IS NOT NULL AS has_email, (SELECT COUNT(*) FROM teams t WHERE t.coach_id = c.id) AS teams FROM coaches c ORDER BY c.name`).all());
  }));
  const getCoach = (id: number) => db.prepare('SELECT id, name, is_admin FROM coaches WHERE id = ?').get(id) as { id: number; name: string; is_admin: number } | undefined;
  api.post('/admin/coaches/:id/pin', requireAdmin, wrap((req, res) => {
    const coach = getCoach(Number(req.params.id));
    if (!coach) return res.status(404).json({ error: 'Coach not found.' });
    if (!validPin(req.body.pin)) return res.status(400).json({ error: 'PIN must be 4–8 digits.' });
    db.prepare('UPDATE coaches SET pin_hash = ? WHERE id = ?').run(hashPin(req.body.pin), coach.id);
    db.prepare('DELETE FROM sessions WHERE coach_id = ?').run(coach.id);
    res.json({ ok: true });
  }));
  api.post('/admin/coaches/:id/admin', requireAdmin, wrap((req, res) => {
    const coach = getCoach(Number(req.params.id));
    if (!coach) return res.status(404).json({ error: 'Coach not found.' });
    if (coach.id === req.coach!.id && !req.body.isAdmin) return res.status(400).json({ error: 'You cannot remove your own commissioner rights.' });
    db.prepare('UPDATE coaches SET is_admin = ? WHERE id = ?').run(req.body.isAdmin ? 1 : 0, coach.id);
    res.json({ ok: true });
  }));
  api.post('/admin/teams/:id/transfer', requireAdmin, wrap((req, res) => {
    const row = getTeamRow(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Team not found.' });
    const to = getCoach(Number(req.body.coachId));
    if (!to) return res.status(400).json({ error: 'Choose a coach to hand the team to.' });
    if (to.id === row.coach_id) return res.status(400).json({ error: `${row.name} already belongs to ${to.name}.` });
    tx(() => {
      db.prepare(`UPDATE teams SET coach_id = ?, updated_at = datetime('now') WHERE id = ?`).run(to.id, row.id);
      log(row.id, req.coach!.id, 'transfer', `Handed over from ${row.coach_name} to ${to.name} by the commissioner.`);
    });
    res.json({ ok: true });
  }));
  api.get('/admin/backup', requireAdmin, wrap((_req, res) => {
    const dump: Record<string, unknown[]> = {};
    for (const t of ['settings', 'rulesets', 'coaches', 'teams', 'team_log', 'competitions', 'competition_teams', 'matches']) {
      dump[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
    for (const c of dump.coaches as { pin_hash?: string }[]) delete c.pin_hash;
    res.setHeader('Content-Disposition', `attachment; filename="sevens-league-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(dump);
  }));

  // ---------- full backups (SQLite copies) and restore ----------
  const backupDir = () => {
    if (!opts.backupDir) throw new BackupError('Backups are not set up on this server.');
    return opts.backupDir;
  };
  const backupFile = (name: string) => {
    if (!isBackupName(name)) return null;
    const file = path.join(backupDir(), name);
    return fs.existsSync(file) ? file : null;
  };
  const afterRestore = (req: Request, res: Response, r: { coaches: number; teams: number; safety: { name: string } }) => {
    loadCustomRosters(); // the restored league has its own home-brew team types
    loadTiers();
    // everyone is logged out by a restore; keep the commissioner who did it logged in if they exist in the backup
    const me = db.prepare('SELECT id, is_admin FROM coaches WHERE name = ?').get(req.coach!.name) as { id: number; is_admin: number } | undefined;
    const stayed = !!me?.is_admin;
    if (stayed) setSessionCookie(res, createSession(db, me!.id));
    res.json({ ok: true, coaches: r.coaches, teams: r.teams, safety: r.safety.name, loggedOut: !stayed });
  };
  const backupErrors = (fn: (req: Request, res: Response) => unknown) => wrap((req, res) => {
    try { return fn(req, res); } catch (e) {
      if (e instanceof BackupError) return res.status(400).json({ error: e.message });
      throw e;
    }
  });
  api.get('/admin/email', requireAdmin, wrap((_req, res) => { res.json(notify.status()); }));

  const discordView = () => {
    const saved = discordSaved();
    const fixed = !!(opts.discordWebhook && validWebhook(opts.discordWebhook));
    const url = discordUrl();
    return {
      available: !!opts.discordTransport, fromServer: fixed, connected: !!url, webhook: url ? maskWebhook(url) : null,
      events: saved.events, ...notify.discordStatus(),
      coachesWithId: (db.prepare('SELECT COUNT(*) AS n FROM coaches WHERE discord_id IS NOT NULL').get() as { n: number }).n,
    };
  };
  api.get('/admin/discord', requireAdmin, wrap((_req, res) => { res.json(discordView()); }));
  api.put('/admin/discord', requireAdmin, wrap((req, res) => {
    const saved = discordSaved();
    const b = req.body ?? {};
    if (b.url !== undefined) {
      const url = String(b.url ?? '').trim();
      if (url && !validWebhook(url)) return res.status(400).json({ error: "That isn't a Discord webhook URL. In Discord: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL. It starts with https://discord.com/api/webhooks/." });
      saved.url = url || null;
    }
    for (const k of Object.keys(DISCORD_KINDS) as DiscordKind[]) if (typeof b.events?.[k] === 'boolean') saved.events[k] = b.events[k];
    setSetting('discord', JSON.stringify(saved));
    res.json(discordView());
  }));
  api.post('/admin/discord/test', requireAdmin, wrap((req, res) => {
    if (!opts.discordTransport) return res.status(400).json({ error: 'Discord posting is turned off on this server.' });
    const problem = notify.discordTest(req.coach!.id);
    if (problem) return res.status(400).json({ error: problem });
    res.json({ ok: true });
  }));

  api.get('/admin/backups', requireAdmin, backupErrors((_req, res) => {
    res.json({ enabled: !!opts.backupDir, backups: opts.backupDir ? listBackups(opts.backupDir) : [] });
  }));
  api.post('/admin/backups', requireAdmin, backupErrors((_req, res) => {
    res.json(createBackup(db, backupDir(), 'manual'));
  }));
  api.get('/admin/backups/:name', requireAdmin, backupErrors((req, res) => {
    const file = backupFile(String(req.params.name));
    if (!file) return res.status(404).json({ error: 'Backup not found.' });
    res.download(file, String(req.params.name));
  }));
  api.post('/admin/backups/:name/restore', requireAdmin, backupErrors((req, res) => {
    const file = backupFile(String(req.params.name));
    if (!file) return res.status(404).json({ error: 'Backup not found.' });
    afterRestore(req, res, restoreBackup(db, backupDir(), file));
  }));
  api.post('/admin/restore', requireAdmin, express.raw({ type: () => true, limit: '200mb' }), backupErrors((req, res) => {
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ error: 'Choose a backup file to restore.' });
    const dir = backupDir();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb7-upload-'));
    try {
      const file = path.join(tmp, 'upload.db');
      fs.writeFileSync(file, body);
      afterRestore(req, res, restoreBackup(db, dir, file));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }));

  // ---------- virtual pitch ----------
  // A board belongs to a match, or is a practice pitch where one coach plays both teams.
  interface BoardSource {
    homeId: number; awayId: number; sides: Side[]; readOnly: boolean; rules: Ruleset; rulesFrom: string;
    match: ReturnType<typeof matchSummary> | null; practice: { id: number; ownerId: number } | null;
    state: BoardState; version: number;
    /** Two different coaches play the sides, so both press Start the match before it begins. */
    needsReady: boolean;
    /** The sides this coach plays themselves (not as the commissioner): they can't confirm their own Star Player Points. */
    ownSides: Side[];
    save: (state: BoardState) => number;
  }
  type PracticeRow = { id: number; coach_id: number; home_team_id: number; away_team_id: number; ruleset_id: number | null; state: string; version: number; updated_at: string };
  const boardSides = (req: Request, m: MatchRow): Side[] => {
    const sides: Side[] = [];
    if (canPlay(req, m, 'home')) sides.push('home');
    if (canPlay(req, m, 'away')) sides.push('away');
    return sides;
  };
  const teamApothecaries = (homeId: number, awayId: number) => ({ home: parseTeam(getTeamRow(homeId)!).apothecary ? 1 : 0, away: parseTeam(getTeamRow(awayId)!).apothecary ? 1 : 0 });
  /** The automatic line-up for one team: players due to miss the game are left out, except on a practice pitch. */
  const autoLineup = (teamId: number, rules: Ruleset, practice: boolean) => {
    const team = parseTeam(getTeamRow(teamId)!);
    const players = team.players.filter((p) => p.status === 'active' && (practice || !p.missNextGame)).map((p) => {
      const prof = pitchProfile(team, p);
      return { id: p.id, number: p.number, value: playerValue(team, p), st: prof.st, ma: prof.ma };
    });
    return lineupOrder(players, rules.playersOnPitch);
  };
  const freshBoard = (rules: Ruleset, homeId: number, awayId: number, practice = false) =>
    newBoard(rules.playersOnPitch, { home: parseTeam(getTeamRow(homeId)!).rerolls, away: parseTeam(getTeamRow(awayId)!).rerolls }, teamApothecaries(homeId, awayId),
      { home: autoLineup(homeId, rules, practice), away: autoLineup(awayId, rules, practice) });
  /** Boards saved before Apothecaries were tracked start with the teams' own. */
  const loadBoard = (json: string, homeId: number, awayId: number) => {
    const raw = JSON.parse(json) as BoardState;
    const known = raw.apothecaries != null;
    const state = normalizeBoard(raw);
    if (!known) state.apothecaries = teamApothecaries(homeId, awayId);
    return state;
  };
  const matchBoard = (req: Request, m: MatchRow): BoardSource => {
    const row = db.prepare('SELECT state, version FROM boards WHERE match_id = ?').get(m.id) as { state: string; version: number } | undefined;
    const rules = matchRules(m);
    const readOnly = m.status === 'confirmed' || m.status === 'void';
    let state: BoardState, version = 1;
    if (row) {
      state = loadBoard(row.state, m.home_team_id, m.away_team_id); version = row.version;
      // nobody has touched the pitch yet, and the ruleset changed (e.g. the match joined a competition) or it was made
      // before line-ups were filled in automatically: start it again, at the right size and with the teams lined up
      if (state.seq === 0 && !readOnly && (state.length !== pitchFor(rules.playersOnPitch).length || state.pieces.every((p) => !p.playerId))) {
        state = freshBoard(rules, m.home_team_id, m.away_team_id);
        db.prepare(`UPDATE boards SET state = ?, version = version + 1 WHERE match_id = ?`).run(JSON.stringify(state), m.id);
        version = (db.prepare('SELECT version FROM boards WHERE match_id = ?').get(m.id) as { version: number }).version;
      }
    } else {
      state = freshBoard(rules, m.home_team_id, m.away_team_id);
      db.prepare('INSERT OR IGNORE INTO boards (match_id, state) VALUES (?, ?)').run(m.id, JSON.stringify(state));
    }
    return {
      homeId: m.home_team_id, awayId: m.away_team_id, sides: boardSides(req, m), readOnly,
      rules, rulesFrom: matchRulesFrom(m), match: matchSummary(m), practice: null, state, version,
      needsReady: playerOfSide(m, 'home') !== playerOfSide(m, 'away'),
      ownSides: (['home', 'away'] as const).filter((x) => playerOfSide(m, x) === req.coach!.id),
      save: (next) => {
        db.prepare(`UPDATE boards SET state = ?, version = version + 1, updated_at = datetime('now') WHERE match_id = ?`).run(JSON.stringify(next), m.id);
        return (db.prepare('SELECT version FROM boards WHERE match_id = ?').get(m.id) as { version: number }).version;
      },
    };
  };
  const practiceRules = (row: PracticeRow): Ruleset => (row.ruleset_id ? getRuleset(row.ruleset_id) : null) ?? rulesFor(getTeamRow(row.home_team_id)!);
  const practiceBoard = (req: Request, row: PracticeRow): BoardSource => ({
    homeId: row.home_team_id, awayId: row.away_team_id,
    sides: row.coach_id === req.coach!.id || req.coach!.is_admin === 1 ? ['home', 'away'] : [], readOnly: false,
    rules: practiceRules(row), rulesFrom: row.ruleset_id && getRuleset(row.ruleset_id) ? 'the ruleset picked for this practice pitch' : "the home team's ruleset",
    match: null, practice: { id: row.id, ownerId: row.coach_id }, needsReady: false, ownSides: row.coach_id === req.coach!.id ? ['home', 'away'] : [],
    state: loadBoard(row.state, row.home_team_id, row.away_team_id), version: row.version,
    save: (next) => {
      db.prepare(`UPDATE practice_boards SET state = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(next), row.id);
      return (db.prepare('SELECT version FROM practice_boards WHERE id = ?').get(row.id) as { version: number }).version;
    },
  });
  const boardPayload = (b: BoardSource) => {
    const { undo, ...rest } = b.state;
    return {
      version: b.version, now: new Date().toISOString(), state: { ...rest, undoSide: undo.length ? undo[undo.length - 1].side : null },
      match: b.match, practice: b.practice, needsReady: b.needsReady, ownSides: b.ownSides,
      homeTeam: parseTeam(getTeamRow(b.homeId)!), awayTeam: parseTeam(getTeamRow(b.awayId)!),
      sides: b.sides, readOnly: b.readOnly,
      rules: { name: b.rules.name, playersOnPitch: b.rules.playersOnPitch, sppAwards: b.rules.sppAwards, injuries: b.rules.injuries, from: b.rulesFrom },
      // the pitch was set up for a different number of players than the ruleset now says
      mismatch: b.state.length !== pitchFor(b.rules.playersOnPitch).length
        ? `This pitch is ${b.state.length} x ${b.state.width}, but ${b.rules.name} is played ${b.rules.playersOnPitch}-a-side. The rolls follow the ruleset; switch the pitch to match it when you are ready.`
        : null,
    };
  };
  /** A forced turn clock that ran out ends the turn the next time anyone looks at the pitch. */
  const withClock = (b: BoardSource) => {
    if (b.readOnly) return b;
    const next = expireTurn(b.state);
    if (!next) return b;
    return { ...b, state: next, version: b.save(next) };
  };
  const showBoard = (req: Request, res: Response, get: () => BoardSource) => {
    const b = tx(() => withClock(get()));
    if (req.query.v != null && Number(req.query.v) === b.version) return res.json({ version: b.version, unchanged: true });
    res.json(boardPayload(b));
  };
  const actOnBoard = (req: Request, res: Response, get: () => BoardSource) => {
    const first = get();
    if (first.readOnly) return res.status(400).json({ error: 'This match is finished; the pitch is read-only.' });
    if (!first.sides.length) return res.status(403).json({ error: first.practice ? 'Only the coach who set up this practice pitch can use it.' : 'Only the two coaches can use this pitch.' });
    const as = req.body.as as Side | undefined;
    if (as != null && !first.sides.includes(as)) return res.status(403).json({ error: `You don't coach the ${as} team.` });
    const side: Side = as ?? first.sides[0];
    const action = req.body.action as BoardAction;
    if (!action || typeof action.type !== 'string') return res.status(400).json({ error: 'Missing action.' });
    // players due to miss this game (Seriously Hurt etc.) cannot be put on the pitch, except for practice
    const roster = (id: number) => parseTeam(getTeamRow(id)!).players.filter((p) => p.status === 'active' && (first.practice || !p.missNextGame))
      .map((p) => ({ id: p.id, label: `#${p.number} ${p.name}` }));
    const profiles: Record<string, PitchProfile> = {};
    for (const id of [first.homeId, first.awayId]) {
      const team = parseTeam(getTeamRow(id)!);
      for (const p of team.players.filter((x) => x.status === 'active')) {
        profiles[profileKey({ side: id === first.homeId ? 'home' : 'away', playerId: p.id })] = pitchProfile(team, p);
      }
    }
    const result = tx(() => {
      const b = withClock(get());
      const next = applyBoardAction(b.state, action, {
        side, who: req.coach!.name, roster: { home: roster(b.homeId), away: roster(b.awayId) },
        profiles, injuries: b.rules.injuries === 'sevens' ? 'sevens' : 'core', playersOnPitch: b.rules.playersOnPitch,
        needsReady: b.needsReady, admin: req.coach!.is_admin === 1, ownSides: b.ownSides,
      });
      return { ...b, state: next, version: b.save(next) };
    });
    res.json(boardPayload(result));
  };

  api.get('/boards/:matchId', wrap((req, res) => {
    const m = getMatch(Number(req.params.matchId));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    showBoard(req, res, () => matchBoard(req, getMatch(m.id)!));
  }));
  api.post('/boards/:matchId/action', wrap((req, res) => {
    const m = getMatch(Number(req.params.matchId));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    if (blocked(req, res, m)) return;
    actOnBoard(req, res, () => matchBoard(req, getMatch(m.id)!));
  }));

  // practice pitches: any two teams, one coach plays both sides; nothing is recorded anywhere
  const getPractice = (id: number) => db.prepare('SELECT * FROM practice_boards WHERE id = ?').get(id) as PracticeRow | undefined;
  api.get('/practice', wrap((req, res) => {
    const rows = db.prepare('SELECT * FROM practice_boards WHERE coach_id = ? ORDER BY updated_at DESC, id DESC').all(req.coach!.id) as unknown as PracticeRow[];
    res.json(rows.map((r) => ({
      id: r.id, updatedAt: r.updated_at,
      home: { id: r.home_team_id, name: getTeamRow(r.home_team_id)!.name }, away: { id: r.away_team_id, name: getTeamRow(r.away_team_id)!.name },
      ruleset: practiceRules(r).name,
    })));
  }));
  api.post('/practice', wrap((req, res) => {
    const home = getTeamRow(Number(req.body.homeTeamId));
    const away = getTeamRow(Number(req.body.awayTeamId));
    if (!home || !away) return res.status(400).json({ error: 'Pick two teams.' });
    const rulesetId = req.body.rulesetId == null || req.body.rulesetId === '' ? null : Number(req.body.rulesetId);
    const picked = rulesetId != null ? getRuleset(rulesetId) : null;
    if (rulesetId != null && !picked) return res.status(400).json({ error: 'That ruleset does not exist.' });
    const state = freshBoard(picked ?? rulesFor(home), home.id, away.id, true);
    const r = db.prepare('INSERT INTO practice_boards (coach_id, home_team_id, away_team_id, ruleset_id, state) VALUES (?, ?, ?, ?, ?)')
      .run(req.coach!.id, home.id, away.id, picked ? rulesetId : null, JSON.stringify(state));
    res.json({ id: Number(r.lastInsertRowid) });
  }));
  api.get('/practice/:id', wrap((req, res) => {
    const row = getPractice(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Practice pitch not found.' });
    showBoard(req, res, () => practiceBoard(req, getPractice(row.id)!));
  }));
  api.post('/practice/:id/action', wrap((req, res) => {
    const row = getPractice(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Practice pitch not found.' });
    actOnBoard(req, res, () => practiceBoard(req, getPractice(row.id)!));
  }));
  api.delete('/practice/:id', wrap((req, res) => {
    const row = getPractice(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Practice pitch not found.' });
    if (row.coach_id !== req.coach!.id && req.coach!.is_admin !== 1) return res.status(403).json({ error: 'Only the coach who set up this practice pitch can delete it.' });
    db.prepare('DELETE FROM practice_boards WHERE id = ?').run(row.id);
    res.json({ ok: true });
  }));

  // ---------- rules problems reported from the pitch ----------
  const reportFrom = (req: Request, res: Response, b: BoardSource, ids: { match: number | null; practice: number | null }) => {
    const message = String(req.body.message ?? '').trim().slice(0, 1500);
    if (!message) return res.status(400).json({ error: 'Say what the pitch got wrong, and what the rule should be.' });
    const { undo: _u, log, ...state } = b.state;
    const n = Math.trunc(Number(req.body.logN));
    const line = Number.isFinite(n) ? log.find((l) => l.n === n) ?? null : null;
    const profiles: Record<string, PitchProfile> = {};
    const teams = { home: parseTeam(getTeamRow(b.homeId)!), away: parseTeam(getTeamRow(b.awayId)!) };
    for (const p of state.pieces) {
      const pl = p.playerId ? teams[p.side].players.find((x) => x.id === p.playerId) : undefined;
      if (pl) profiles[profileKey(p)] = { ...pitchProfile(teams[p.side], pl), name: `#${pl.number} ${pl.name}` } as PitchProfile & { name: string };
    }
    const snapshot = {
      line, recentLog: log.slice(-20), state, profiles,
      teams: { home: { name: teams.home.name, rosterId: teams.home.rosterId }, away: { name: teams.away.name, rosterId: teams.away.rosterId } },
      rules: { name: b.rules.name, playersOnPitch: b.rules.playersOnPitch, injuries: b.rules.injuries, from: b.rulesFrom },
    };
    const recent = (db.prepare(`SELECT COUNT(*) AS n FROM rules_reports WHERE coach_id = ? AND created_at > datetime('now', '-1 hour')`).get(req.coach!.id) as { n: number }).n;
    if (recent >= 10) return res.status(429).json({ error: 'That is 10 reports in the last hour. Tell the commissioner directly, or try again later.' });
    const r = db.prepare('INSERT INTO rules_reports (coach_id, coach_name, match_id, practice_id, message, snapshot) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.coach!.id, req.coach!.name, ids.match, ids.practice, message, JSON.stringify(snapshot));
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  };
  api.post('/boards/:matchId/report', wrap((req, res) => {
    const m = getMatch(Number(req.params.matchId));
    if (!m) return res.status(404).json({ error: 'Match not found.' });
    reportFrom(req, res, matchBoard(req, m), { match: m.id, practice: null });
  }));
  api.post('/practice/:id/report', wrap((req, res) => {
    const row = getPractice(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Practice pitch not found.' });
    reportFrom(req, res, practiceBoard(req, row), { match: null, practice: row.id });
  }));
  interface ReportRow { id: number; coach_id: number; coach_name: string; match_id: number | null; practice_id: number | null; message: string; snapshot: string; status: string; created_at: string }
  api.get('/rules-reports', requireAdmin, wrap((_req, res) => {
    const rows = db.prepare(`SELECT * FROM rules_reports ORDER BY status = 'open' DESC, id DESC LIMIT 200`).all() as unknown as ReportRow[];
    res.json(rows.map((r) => {
      const snap = JSON.parse(r.snapshot);
      return {
        id: r.id, coachName: r.coach_name, matchId: r.match_id, practiceId: r.practice_id, message: r.message, status: r.status, createdAt: r.created_at,
        teams: `${snap.teams?.home?.name ?? '?'} vs ${snap.teams?.away?.name ?? '?'}`, line: snap.line?.text ?? null, snapshot: snap,
      };
    }));
  }));
  api.put('/rules-reports/:id', requireAdmin, wrap((req, res) => {
    const status = req.body.status === 'fixed' ? 'fixed' : 'open';
    const r = db.prepare('UPDATE rules_reports SET status = ? WHERE id = ?').run(status, Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Report not found.' });
    res.json({ ok: true });
  }));
  api.delete('/rules-reports/:id', requireAdmin, wrap((req, res) => {
    db.prepare('DELETE FROM rules_reports WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  }));

  app.use('/api', api);
  app.use('/api', (_req: Request, res: Response) => { res.status(404).json({ error: 'Not found.' }); });

  // error handler
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof RuleError) return res.status(400).json({ error: err.message, details: err.details });
    if (err instanceof BoardError) return res.status(400).json({ error: err.message });
    const type = (err as { type?: string } | null)?.type;
    if (type === 'entity.parse.failed') return res.status(400).json({ error: 'The request could not be read.' });
    if (type === 'entity.too.large') return res.status(413).json({ error: 'That is too large to upload.' });
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  });

  // ---------- timed jobs (run hourly by the server; tests call them directly) ----------
  const getMark = (key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  const setMark = (key: string, value: string) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  const jobs = {
    /** Emails coaches whose game is due within two days and still unplayed (once per round). */
    reminders(now = new Date()) {
      const today = now.toISOString().slice(0, 10);
      const soon = new Date(now.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);
      let sent = 0;
      for (const c of db.prepare(`SELECT id, settings FROM competitions WHERE status = 'active'`).all() as { id: number; settings: string }[]) {
        for (const [round, due] of Object.entries(compSettings(c.settings).deadlines)) {
          if (due < today || due > soon) continue;
          const key = `reminded:${c.id}:${round}:${due}`;
          if (getMark(key)) continue;
          const ids = (db.prepare(`SELECT id FROM matches WHERE competition_id = ? AND round = ? AND status = 'scheduled'`).all(c.id, Number(round)) as { id: number }[]).map((r) => r.id);
          if (!ids.length) continue;
          setMark(key, now.toISOString());
          sent += notify.deadlineReminder(c.id, Number(round), due, ids);
        }
      }
      return sent;
    },
    /** Emails the commissioners a copy of the league once a week. */
    weeklyBackup(now = new Date()) {
      if (!opts.mailer || !opts.backupDir) return 0;
      const last = getMark('weekly_backup_mail');
      if (last && now.getTime() - Date.parse(last) < 7 * 86_400_000 - 3_600_000) return 0;
      if (!(db.prepare('SELECT COUNT(*) AS n FROM coaches').get() as { n: number }).n) return 0;
      const b = createBackup(db, opts.backupDir, 'auto', now);
      setMark('weekly_backup_mail', now.toISOString());
      return notify.weeklyBackup(path.join(opts.backupDir, b.name), b.name);
    },
    run(now = new Date()) {
      quietly(() => jobs.reminders(now));
      quietly(() => jobs.weeklyBackup(now));
    },
  };
  app.locals.notifier = notify;
  app.locals.jobs = jobs;

  return app;
}

export type Jobs = { reminders(now?: Date): number; weeklyBackup(now?: Date): number; run(now?: Date): void };
