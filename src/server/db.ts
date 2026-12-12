import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { PRESETS, PRESET_IDS, type PresetId, type RulesetData } from '../shared/ruleset.ts';
import { legacyStages } from '../shared/stages.ts';

const DB_PATH = process.env.DB_PATH ?? path.resolve('data/league.db');

export type DB = DatabaseSync;

export function openDb(file: string = DB_PATH): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(db: DB) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coaches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      pin_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      coach_id INTEGER NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coach_id INTEGER NOT NULL REFERENCES coaches(id),
      name TEXT NOT NULL,
      roster_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      data TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS team_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      coach_id INTEGER,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS competitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      format TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'signup',
      settings TEXT NOT NULL,
      created_by INTEGER REFERENCES coaches(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS competition_teams (
      competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (competition_id, team_id)
    );
    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      competition_id INTEGER REFERENCES competitions(id) ON DELETE CASCADE,
      round INTEGER,
      home_team_id INTEGER NOT NULL REFERENCES teams(id),
      away_team_id INTEGER NOT NULL REFERENCES teams(id),
      status TEXT NOT NULL DEFAULT 'scheduled',
      report TEXT,
      outcome TEXT,
      submitted_by INTEGER,
      confirmed_by INTEGER,
      played_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS rulesets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      data TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES coaches(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS team_images (
      team_id INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS practice_boards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coach_id INTEGER NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
      home_team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      away_team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS boards (
      match_id INTEGER PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  addColumn(db, 'teams', 'ruleset_id', 'INTEGER REFERENCES rulesets(id)');
  addColumn(db, 'teams', 'image_v', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'competitions', 'ruleset_id', 'INTEGER REFERENCES rulesets(id)');
  addColumn(db, 'competitions', 'finished_at', 'TEXT');
  addColumn(db, 'coaches', 'email', 'TEXT');
  addColumn(db, 'coaches', 'email_prefs', 'TEXT');
  addColumn(db, 'coaches', 'discord_id', 'TEXT');
  addColumn(db, 'matches', 'gamenight', 'TEXT');
  addColumn(db, 'competitions', 'state', 'TEXT');
  addColumn(db, 'matches', 'stage', 'INTEGER');
  // a coach may lend one of their teams to another coach for a single match: { home?: coachId, away?: coachId }
  addColumn(db, 'matches', 'loans', 'TEXT');
  // rules problems coaches flag on the virtual pitch, with a copy of the board at that moment (no foreign keys: restores replace matches)
  db.exec(`CREATE TABLE IF NOT EXISTS rules_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    coach_id INTEGER NOT NULL,
    coach_name TEXT NOT NULL,
    match_id INTEGER,
    practice_id INTEGER,
    message TEXT NOT NULL,
    snapshot TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  addColumn(db, 'matches', 'grp', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'matches', 'tie', 'TEXT');
  addColumn(db, 'matches', 'game', 'INTEGER NOT NULL DEFAULT 1');
  addColumn(db, 'matches', 'decided_at', 'TEXT');
  addColumn(db, 'practice_boards', 'ruleset_id', 'INTEGER');
  db.exec(`
    CREATE TABLE IF NOT EXISTS pin_resets (
      token_hash TEXT PRIMARY KEY,
      coach_id INTEGER NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS custom_rosters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coach_id INTEGER NOT NULL REFERENCES coaches(id),
      status TEXT NOT NULL DEFAULT 'pending',
      data TEXT NOT NULL,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS series (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      settings TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  seedRulesets(db);
  applyRulesErrata(db);
  migrateStages(db);
}

/**
 * Competitions from before stages existed become one-stage competitions: a league is a round
 * robin, a knockout a single-elimination bracket paired in order (as it always was), open play
 * an open stage. Their fixtures, byes and results carry over unchanged.
 */
function migrateStages(db: DB) {
  const comps = db.prepare('SELECT id, format, status, settings FROM competitions WHERE state IS NULL').all() as { id: number; format: string; status: string; settings: string }[];
  for (const c of comps) {
    const settings = JSON.parse(c.settings || '{}') as Record<string, unknown>;
    if (!Array.isArray(settings.stages) || !settings.stages.length) settings.stages = legacyStages(c.format, settings.rounds === 2 ? 2 : 1);
    const teams = (db.prepare('SELECT team_id FROM competition_teams WHERE competition_id = ? ORDER BY joined_at, rowid').all(c.id) as { team_id: number }[]).map((r) => r.team_id);
    const matches = db.prepare('SELECT id, round, home_team_id AS home, away_team_id AS away, status, played_at FROM matches WHERE competition_id = ? ORDER BY round, id').all(c.id) as { id: number; round: number | null; home: number; away: number; status: string; played_at: string | null }[];
    const started = c.status !== 'signup' || matches.length > 0;
    const draws: Record<string, (number | null)[]> = {};
    const upd = db.prepare('UPDATE matches SET stage = 0, grp = 0, tie = ?, game = 1, decided_at = ? WHERE id = ?');
    const byRound = new Map<number, typeof matches>();
    for (const m of matches) byRound.set(m.round ?? 0, [...(byRound.get(m.round ?? 0) ?? []), m]);
    for (const m of matches) {
      let tie = c.format === 'open' ? 'open' : 'rr';
      if (c.format === 'knockout') {
        const list = (byRound.get(m.round ?? 0) ?? []).filter((x) => x.status !== 'void');
        tie = `r${m.round ?? 1}-${Math.max(0, list.indexOf(m))}`;
      }
      upd.run(tie, m.status === 'confirmed' ? m.played_at : null, m.id);
    }
    if (c.format === 'knockout' && started) {
      for (const [round, list] of byRound) {
        const live = list.filter((x) => x.status !== 'void');
        const slots: (number | null)[] = [];
        if (round === 1) {
          const playing = new Set(live.flatMap((m) => [m.home, m.away]));
          for (const t of teams.filter((t) => !playing.has(t))) slots.push(t, null);
        }
        for (const m of live) slots.push(m.home, m.away);
        // round-1 byes come first, so the matches' tie numbers shift by the number of byes
        if (round === 1) {
          const byes = slots.filter((x) => x === null).length;
          live.forEach((m, i) => db.prepare('UPDATE matches SET tie = ? WHERE id = ?').run(`r1-${i + byes}`, m.id));
        }
        draws[`0:${round}`] = slots;
      }
    }
    const state = started
      ? { stage: 0, stages: [{ firstRound: 1, groups: [teams], memo: { byes: [], draws, ties: {} } }], withdrawn: [] }
      : { stage: -1, stages: [], withdrawn: [] };
    db.prepare('UPDATE competitions SET settings = ?, state = ? WHERE id = ?').run(JSON.stringify(settings), JSON.stringify(state), c.id);
  }
}

/**
 * Corrections to the preset rulesets after checking them against the official rules (Dec 2026).
 * Rulesets made from a preset get the corrected value only where they still hold the old one,
 * so a commissioner's own choices are left alone. Runs once per database.
 */
const ERRATA: { preset: PresetId; key: keyof RulesetData; from: unknown; to: unknown }[] = [
  { preset: 'sevens-official', key: 'expensiveMistakes', from: false, to: true },
  { preset: 'sevens-official', key: 'dedicatedFansMaxAtCreation', from: 1, to: 2 },
  { preset: 'sevens-spp', key: 'dedicatedFansMaxAtCreation', from: 1, to: 2 },
  { preset: 'classic-bb2025', key: 'maxCheerleaders', from: 12, to: 6 },
  { preset: 'classic-bb2025', key: 'dedicatedFansMaxAtCreation', from: 6, to: 3 },
  { preset: 'classic-bb2025', key: 'dedicatedFansCost', from: 10_000, to: 5_000 },
  { preset: 'classic-bb2025', key: 'redraftCap', from: null, to: 1_300_000 },
];
function applyRulesErrata(db: DB) {
  const done = db.prepare(`SELECT value FROM settings WHERE key = 'rules_errata'`).get() as { value: string } | undefined;
  if (done && Number(done.value) >= 1) return;
  const rows = db.prepare('SELECT id, data FROM rulesets').all() as { id: number; data: string }[];
  const upd = db.prepare('UPDATE rulesets SET data = ? WHERE id = ?');
  for (const r of rows) {
    const data = JSON.parse(r.data) as Record<string, unknown>;
    let changed = false;
    for (const e of ERRATA) {
      if (data.base !== e.preset) continue;
      if ((data[e.key] ?? null) === e.from) { data[e.key] = e.to; changed = true; }
    }
    if (changed) upd.run(JSON.stringify(data), r.id);
  }
  db.prepare(`INSERT INTO settings (key, value) VALUES ('rules_errata', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run();
}

function addColumn(db: DB, table: string, column: string, type: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

/**
 * First run: create one ruleset per preset. Databases from before rulesets existed carry
 * their old league-wide options into the matching preset, and their teams and competitions
 * are assigned to it.
 */
function seedRulesets(db: DB) {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM rulesets').get() as { n: number }).n;
  if (count > 0) return;
  const legacyRow = db.prepare(`SELECT value FROM settings WHERE key = 'league'`).get() as { value: string } | undefined;
  const legacy = legacyRow ? (JSON.parse(legacyRow.value) as Record<string, unknown>) : {};
  const legacyPreset: PresetId = legacy.advancementMode === 'sevens' ? 'sevens-official' : 'sevens-spp';
  const ids: Partial<Record<PresetId, number>> = {};
  const ins = db.prepare('INSERT INTO rulesets (name, data) VALUES (?, ?)');
  for (const id of PRESET_IDS) {
    const data: RulesetData = structuredClone(PRESETS[id]);
    if (id === legacyPreset && legacyRow) {
      for (const key of ['allowFiring', 'expensiveMistakes', 'proTeamOffers'] as const) {
        if (typeof legacy[key] === 'boolean') data[key] = legacy[key] as boolean;
      }
    }
    ids[id] = Number(ins.run(data.name, JSON.stringify(data)).lastInsertRowid);
  }
  const fallback = ids[legacyPreset]!;
  db.prepare('UPDATE teams SET ruleset_id = ? WHERE ruleset_id IS NULL').run(fallback);
  db.prepare('UPDATE competitions SET ruleset_id = ? WHERE ruleset_id IS NULL').run(fallback);
}
