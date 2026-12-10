import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { autoBackupIfDue, createBackup, listBackups, KEEP } from '../src/server/backup.ts';
import { openDb } from '../src/server/db.ts';
import { Coach, HYBRID, TestServer, lineman, refused, teamBody, times } from './helpers.ts';

describe('automatic backups', () => {
  const srv = new TestServer();
  const dir = () => path.join(srv.dir, 'auto-backups');
  beforeAll(() => srv.start());
  afterAll(() => srv.dispose());

  it('waits for the first coach, then makes one a day', async () => {
    const t0 = new Date('2026-12-01T03:00:00Z');
    expect(autoBackupIfDue(srv.db, dir(), t0)).toBeNull(); // empty league: nothing worth keeping
    await new Coach(srv, 'Ana', '1234').register();
    expect(autoBackupIfDue(srv.db, dir(), t0)?.kind).toBe('auto');
    expect(autoBackupIfDue(srv.db, dir(), new Date(t0.getTime() + 10 * 3600_000))).toBeNull();
    expect(autoBackupIfDue(srv.db, dir(), new Date(t0.getTime() + 21 * 3600_000))).not.toBeNull();
    expect(listBackups(dir())).toHaveLength(2);
  });

  it(`keeps the newest ${KEEP.auto} automatic backups and deletes older ones`, () => {
    for (let i = 0; i < KEEP.auto + 3; i++) createBackup(srv.db, dir(), 'auto', new Date(Date.UTC(2026, 10, 1 + i, 3)));
    const auto = listBackups(dir()).filter((b) => b.kind === 'auto');
    expect(auto).toHaveLength(KEEP.auto);
    expect(auto[0].at > auto[auto.length - 1].at).toBe(true); // newest first
  });

  it('makes a separate file when two backups land in the same second', () => {
    const now = new Date('2026-12-05T10:00:00.123Z');
    const a = createBackup(srv.db, dir(), 'manual', now);
    const b = createBackup(srv.db, dir(), 'manual', now);
    expect(a.name).not.toBe(b.name);
  });

  it('copies are complete databases', () => {
    const b = listBackups(dir())[0];
    const copy = new DatabaseSync(path.join(dir(), b.name), { readOnly: true });
    expect((copy.prepare('SELECT name FROM coaches').all() as { name: string }[]).map((r) => r.name)).toEqual(['Ana']);
    copy.close();
  });
});

describe('backup and restore through the commissioner tools', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234');
  const bob = new Coach(srv, 'Bob', '5678');
  let teamId = 0;
  const upload = (c: Coach, body: Buffer | string) =>
    fetch(`${srv.base}/api/admin/restore`, { method: 'POST', headers: { Cookie: c.cookie, 'Content-Type': 'application/octet-stream' }, body: typeof body === 'string' ? body : new Uint8Array(body) })
      .then(async (r) => {
        const set = r.headers.get('set-cookie');
        if (set) c.cookie = set.split(';')[0];
        return { status: r.status, data: await r.json() };
      });

  beforeAll(async () => {
    await srv.start();
    await ana.register();
    await bob.register();
    await ana.ok('PUT', '/settings', { leagueName: 'Before' });
    teamId = (await bob.ok('POST', '/teams', teamBody('Bob Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
  });
  afterAll(() => srv.dispose());

  it('is for the commissioner only', async () => {
    refused(await bob.get('/admin/backups'), 403);
    refused(await bob.post('/admin/backups'), 403);
    refused(await bob.post('/admin/restore'), 403);
  });

  it('makes, lists and downloads a backup', async () => {
    const made = await ana.ok('POST', '/admin/backups');
    expect(made.kind).toBe('manual');
    const list = await ana.ok('GET', '/admin/backups');
    expect(list.enabled).toBe(true);
    expect(list.backups.map((b: any) => b.name)).toContain(made.name);
    const dl = await ana.get(`/admin/backups/${made.name}`);
    expect(dl.status).toBe(200);
    expect(dl.raw!.subarray(0, 15).toString()).toBe('SQLite format 3');
    refused(await ana.get('/admin/backups/../league.db'), 404);
    refused(await ana.get('/admin/backups/league-2020-01-01T00-00-00Z-manual.db'), 404);
  });

  it('restores a kept backup: later changes are undone, a safety copy is taken, everyone else logs in again', async () => {
    const backup = (await ana.ok('GET', '/admin/backups')).backups[0].name;
    // changes after the backup
    await ana.ok('PUT', '/settings', { leagueName: 'After' });
    await bob.ok('POST', `/teams/${teamId}/action`, { type: 'hire', positionId: lineman('orc') });
    const later = (await bob.ok('POST', '/teams', teamBody('Late Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    const match = (await bob.ok('POST', '/matches', { homeTeamId: teamId, awayTeamId: later })).id;
    await bob.ok('POST', `/boards/${match}/action`, { action: { type: 'auto_assign' } });

    const r = await ana.ok('POST', `/admin/backups/${backup}/restore`);
    expect(r).toMatchObject({ ok: true, coaches: 2, teams: 1, loggedOut: false });
    expect((await ana.ok('GET', '/settings')).leagueName).toBe('Before');
    expect((await ana.team(teamId)).team.players).toHaveLength(7);
    refused(await ana.get(`/teams/${later}`), 404);
    refused(await ana.get(`/matches/${match}`), 404);
    expect((await ana.ok('GET', '/admin/backups')).backups.some((b: any) => b.name === r.safety && b.kind === 'before-restore')).toBe(true);
    refused(await bob.get('/teams'), 401); // Bob's session is gone
    await bob.ok('POST', '/auth/login', { name: 'Bob', pin: '5678' });
    // new records continue from the restored numbering
    const again = (await bob.ok('POST', '/teams', teamBody('New Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    expect(again).toBe(teamId + 1);
  });

  it('can undo a restore with the safety copy', async () => {
    await ana.ok('PUT', '/settings', { leagueName: 'Undo me' });
    const r = await ana.ok('POST', `/admin/backups/${(await ana.ok('GET', '/admin/backups')).backups.find((b: any) => b.kind === 'manual').name}/restore`);
    await ana.ok('POST', `/admin/backups/${r.safety}/restore`);
    expect((await ana.ok('GET', '/settings')).leagueName).toBe('Undo me');
  });

  it('restores an uploaded backup file, including one from an older version of the site', async () => {
    const name = (await ana.ok('POST', '/admin/backups')).name;
    const file = path.join(srv.backupDir, name);
    // make it look like a backup from before team images existed
    const old = path.join(srv.dir, 'old.db');
    fs.copyFileSync(file, old);
    const o = new DatabaseSync(old);
    o.exec('ALTER TABLE teams DROP COLUMN image_v; DROP TABLE boards; DROP TABLE team_images;');
    o.close();
    await ana.ok('PUT', '/settings', { leagueName: 'Changed' });
    const r = await upload(ana, fs.readFileSync(old));
    expect(r.status).toBe(200);
    expect(r.data.ok).toBe(true);
    expect((await ana.ok('GET', '/settings')).leagueName).toBe('Undo me');
    expect((await ana.ok('GET', '/teams')).length).toBeGreaterThan(0);
  });

  it('refuses files that are not league backups, and changes nothing', async () => {
    await ana.ok('PUT', '/settings', { leagueName: 'Keep me' });
    expect((await upload(ana, Buffer.alloc(0))).data.error).toMatch(/Choose a backup file/);
    expect((await upload(ana, 'hello, this is not a database')).data.error).toMatch(/not a league backup/);
    const other = path.join(srv.dir, 'other.db');
    const d = new DatabaseSync(other); d.exec('CREATE TABLE t (x)'); d.close();
    expect((await upload(ana, fs.readFileSync(other))).data.error).toMatch(/not a backup of this league site/);
    const empty = path.join(srv.dir, 'empty.db');
    openDb(empty).close();
    expect((await upload(ana, fs.readFileSync(empty))).data.error).toMatch(/no coaches/);
    expect((await ana.ok('GET', '/settings')).leagueName).toBe('Keep me');
  });

  it('logs out a commissioner who is not in the restored league', async () => {
    const name = (await ana.ok('POST', '/admin/backups')).name;
    const cat = new Coach(srv, 'Cat', '1111');
    await cat.register();
    await ana.ok('POST', `/admin/coaches/${(await ana.ok('GET', '/admin/coaches')).find((c: any) => c.name === 'Cat').id}/admin`, { isAdmin: true });
    const r = await cat.ok('POST', `/admin/backups/${name}/restore`);
    expect(r.loggedOut).toBe(true);
    refused(await cat.get('/teams'), 401);
  });
});
