import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { PRESETS, PRESET_IDS, type PresetId, type RulesetData } from '../shared/ruleset.ts';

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
  addColumn(db, 'coaches', 'email', 'TEXT');
  addColumn(db, 'coaches', 'email_prefs', 'TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS pin_resets (
      token_hash TEXT PRIMARY KEY,
      coach_id INTEGER NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  seedRulesets(db);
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
