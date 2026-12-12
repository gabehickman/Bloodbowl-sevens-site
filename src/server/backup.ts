/**
 * Backups of the whole league: complete SQLite copies kept next to the database, made automatically
 * once a day and on demand, and restored in one transaction (after a safety copy of the current state).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, type DB } from './db.ts';

export type BackupKind = 'auto' | 'manual' | 'before-restore';
export interface BackupInfo { name: string; kind: BackupKind; size: number; at: string }

/** How many copies of each kind are kept; older ones are deleted. */
export const KEEP: Record<BackupKind, number> = { auto: 14, manual: 10, 'before-restore': 5 };
/** An automatic backup is made when the newest one is older than this. */
const AUTO_EVERY_MS = 20 * 3600_000;

// league-2026-12-10T21-05-33Z-auto.db
const NAME = /^league-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}(?:-\d{3})?Z)-(auto|manual|before-restore)\.db$/;
/** Tables copied by a restore, parents first. Sessions and PIN-reset links are not restored: everyone logs in again. */
const TABLES = ['settings', 'rulesets', 'coaches', 'custom_rosters', 'teams', 'team_log', 'team_images', 'competitions', 'competition_teams', 'series', 'matches', 'boards', 'practice_boards', 'rules_reports'];
/** Tables emptied by a restore and left out of every backup file: they hold log-in secrets. */
const SECRET_TABLES = ['sessions', 'pin_resets'];

export class BackupError extends Error {}

export function isBackupName(name: string) {
  return NAME.test(name);
}

export function listBackups(dir: string): BackupInfo[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .map((name) => {
      const m = NAME.exec(name);
      if (!m) return null;
      const iso = m[1].replace(/T(\d{2})-(\d{2})-(\d{2})(?:-(\d{3}))?Z/, (_s, h, mi, s, ms) => `T${h}:${mi}:${s}.${ms ?? '000'}Z`);
      return { name, kind: m[2] as BackupKind, size: fs.statSync(path.join(dir, name)).size, at: new Date(iso).toISOString() };
    })
    .filter((b): b is BackupInfo => !!b)
    .sort((a, b) => b.at.localeCompare(a.at) || b.name.localeCompare(a.name));
}

/** A complete, consistent copy of the database (safe while the site is in use). */
export function createBackup(db: DB, dir: string, kind: BackupKind, now = new Date()): BackupInfo {
  fs.mkdirSync(dir, { recursive: true });
  let stamp = now.toISOString().replace(/:/g, '-').replace(/\.\d{3}Z$/, 'Z');
  let name = `league-${stamp}-${kind}.db`;
  if (fs.existsSync(path.join(dir, name))) {
    stamp = now.toISOString().replace(/:/g, '-').replace('.', '-');
    name = `league-${stamp}-${kind}.db`;
  }
  const file = path.join(dir, name);
  fs.rmSync(file, { force: true });
  db.prepare('VACUUM INTO ?').run(file);
  // a backup file is downloaded and emailed: it must not carry anyone's live log-in
  const copy = new DatabaseSync(file);
  try {
    for (const t of SECRET_TABLES) copy.exec(`DELETE FROM ${t}`);
    copy.exec('VACUUM');
  } finally { copy.close(); }
  prune(dir);
  return listBackups(dir).find((b) => b.name === name)!;
}

function prune(dir: string) {
  const all = listBackups(dir);
  for (const kind of Object.keys(KEEP) as BackupKind[]) {
    for (const b of all.filter((x) => x.kind === kind).slice(KEEP[kind])) fs.rmSync(path.join(dir, b.name), { force: true });
  }
}

/** Makes the daily automatic backup if it is due. Returns the new backup, or null. */
export function autoBackupIfDue(db: DB, dir: string, now = new Date()): BackupInfo | null {
  const hasData = (db.prepare('SELECT COUNT(*) AS n FROM coaches').get() as { n: number }).n > 0;
  if (!hasData) return null;
  const last = listBackups(dir).find((b) => b.kind === 'auto');
  if (last && now.getTime() - new Date(last.at).getTime() < AUTO_EVERY_MS) return null;
  return createBackup(db, dir, 'auto', now);
}

/** Checks for a due backup at start-up and then every hour. */
export function startBackupSchedule(db: DB, dir: string, log: (s: string) => void = console.log) {
  const run = () => {
    try {
      const b = autoBackupIfDue(db, dir);
      if (b) log(`Backup saved: ${b.name}`);
    } catch (e) { log(`Backup failed: ${(e as Error).message}`); }
  };
  run();
  const t = setInterval(run, 3600_000);
  t.unref();
  return () => clearInterval(t);
}

/**
 * Replaces everything in the league with the contents of a backup file (from this site, any version:
 * older backups are upgraded first). The current state is saved as a 'before-restore' backup first.
 */
export function restoreBackup(db: DB, dir: string, source: string): { coaches: number; teams: number; safety: BackupInfo } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb7-restore-'));
  const tmp = path.join(tmpDir, 'restore.db');
  try {
    fs.copyFileSync(source, tmp);
    checkIsLeague(tmp);
    // bring an older backup up to the current schema
    openDb(tmp).close();
    const counts = new DatabaseSync(tmp);
    const coaches = (counts.prepare('SELECT COUNT(*) AS n FROM coaches').get() as { n: number }).n;
    const teams = (counts.prepare('SELECT COUNT(*) AS n FROM teams').get() as { n: number }).n;
    counts.close();
    if (coaches === 0) throw new BackupError('That backup has no coaches in it, so it would leave the league empty.');

    const safety = createBackup(db, dir, 'before-restore');
    db.exec('PRAGMA foreign_keys = OFF');
    db.prepare('ATTACH DATABASE ? AS bk').run(tmp);
    try {
      db.exec('BEGIN');
      try {
        for (const t of SECRET_TABLES) db.exec(`DELETE FROM main.${t}`);
        for (const t of [...TABLES].reverse()) db.exec(`DELETE FROM main.${t}`);
        for (const t of TABLES) {
          const mine = (db.prepare(`PRAGMA main.table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
          const theirs = new Set((db.prepare(`PRAGMA bk.table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
          const cols = mine.filter((c) => theirs.has(c)).map((c) => `"${c}"`).join(', ');
          db.exec(`INSERT INTO main.${t} (${cols}) SELECT ${cols} FROM bk.${t}`);
        }
        db.exec('DELETE FROM main.sqlite_sequence');
        db.exec('INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM bk.sqlite_sequence');
        const broken = db.prepare('PRAGMA main.foreign_key_check').all();
        if (broken.length) throw new BackupError(`That backup is damaged (${broken.length} broken links between records).`);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    } finally {
      db.exec('DETACH DATABASE bk');
      db.exec('PRAGMA foreign_keys = ON');
    }
    return { coaches, teams, safety };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function checkIsLeague(file: string) {
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
  if (head.toString('latin1') !== 'SQLite format 3\0') throw new BackupError('That file is not a league backup (.db file from the Commissioner page).');
  let probe: DatabaseSync | null = null;
  try {
    probe = new DatabaseSync(file, { readOnly: true });
    const tables = new Set((probe.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((r) => r.name));
    for (const t of ['coaches', 'teams', 'matches', 'competitions']) {
      if (!tables.has(t)) throw new BackupError('That file is a database, but not a backup of this league site.');
    }
  } catch (e) {
    if (e instanceof BackupError) throw e;
    throw new BackupError('That file could not be read as a league backup.');
  } finally {
    probe?.close();
  }
}
