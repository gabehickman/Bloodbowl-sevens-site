/**
 * Fixes from the December 2026 code review: PIN-reset links only from SITE_URL, loans that cannot
 * leave one coach on both sides, hand-entered winnings checked, restores and backups that cover
 * every table (without log-ins), open competitions that need seeding, malformed requests, and the
 * wrong-PIN limits.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stage } from '../src/shared/stages.ts';
import { Coach, HYBRID, lineman, refused, report, teamBody, TestServer, times } from './helpers.ts';

const srv = new TestServer({ mail: true }); // email on, but no SITE_URL
beforeAll(() => srv.start());
afterAll(() => srv.dispose());

const ana = new Coach(srv, 'Ana', '1111'); // commissioner
const bob = new Coach(srv, 'Bob', '2222');
const cat = new Coach(srv, 'Cat', '3333');
const dan = new Coach(srv, 'Dan', '4444');
const ids: Record<string, number> = {};
const orcs = (c: Coach, name: string) => c.ok('POST', '/teams', teamBody(name, 'orc', HYBRID, times(7, lineman('orc')))).then((r) => r.id as number);

describe('setup', () => {
  it('registers four coaches', async () => {
    for (const c of [ana, bob, cat, dan]) {
      await c.register();
      ids[c.name] = (await c.ok('GET', '/auth/me')).coach.id;
    }
  });
});

describe('PIN-reset email', () => {
  it('is refused without SITE_URL, whatever address the request came to', async () => {
    srv.db.prepare(`UPDATE coaches SET email = 'ana@example.com' WHERE name = 'Ana'`).run();
    const guest = new Coach(srv, 'guest', '');
    refused(await guest.post('/auth/forgot', { name: 'Ana' }), 400, "Email isn't set up");
    expect(await srv.mailTo('ana@example.com')).toEqual([]);
  });
});

describe('lending teams', () => {
  it('will not let a loan be taken back, or handed back, so that one coach plays both sides', async () => {
    const home = await orcs(bob, 'Bob Home');
    const away = await orcs(cat, 'Cat Away');
    const match = (await bob.ok('POST', '/matches', { homeTeamId: home, awayTeamId: away })).id;
    await bob.ok('POST', `/matches/${match}/loan`, { side: 'home', coachId: ids.Dan });
    // Dan plays home, so Cat may lend away to Bob
    await cat.ok('POST', `/matches/${match}/loan`, { side: 'away', coachId: ids.Bob });
    refused(await bob.post(`/matches/${match}/loan`, { side: 'home', coachId: null }), 400, 'hand Cat Away back first');
    refused(await dan.post(`/matches/${match}/loan`, { side: 'home', coachId: null }), 400, 'hand Cat Away back first');
    // Bob hands Cat's team back first; then he may take his own back
    await bob.ok('POST', `/matches/${match}/loan`, { side: 'away', coachId: null });
    await bob.ok('POST', `/matches/${match}/loan`, { side: 'home', coachId: null });
    // a report from Bob still waits for Cat
    const r = await bob.ok('POST', `/matches/${match}/report`, { report: report({}) });
    expect(r.status).toBe('submitted');
  });
});

describe('hand-entered winnings', () => {
  it('must be a whole amount from 0 to 500k', async () => {
    const a = await orcs(bob, 'Bob A');
    const b = await orcs(bob, 'Bob B');
    const match = (await bob.ok('POST', '/matches', { homeTeamId: a, awayTeamId: b })).id;
    for (const w of [5_000_000, -50_000, 'x', 1234.5]) {
      refused(await bob.post(`/matches/${match}/report`, { report: report({ home: { winningsOverride: w } }) }), 400, 'winnings must be a whole amount');
    }
    const ok = await bob.ok('POST', `/matches/${match}/report`, { report: report({ home: { winningsOverride: 70_000, mistakesRoll: 6, mistakesLoss: 0 } }) });
    expect(ok.status).toBe('confirmed');
  });
});

describe('open competitions seeded by the commissioner', () => {
  it('are not started by a coach arranging a game', async () => {
    const t1 = await orcs(ana, 'Ladder 1');
    const t2 = await orcs(ana, 'Ladder 2');
    const id = (await ana.ok('POST', '/competitions', { name: 'Seeded ladder', rulesetId: HYBRID, stages: [stage('ladder', { seeding: 'manual' })], settings: { maxTeamsPerCoach: 0 } })).id;
    for (const t of [t1, t2]) await ana.ok('POST', `/competitions/${id}/join`, { teamId: t });
    refused(await ana.post('/matches', { homeTeamId: t2, awayTeamId: t1, competitionId: id }), 400, 'commissioner must start');
    expect((await ana.ok('GET', `/competitions/${id}`)).status).toBe('signup');
    await ana.ok('POST', `/competitions/${id}/start`, { order: [t1, t2] });
    await ana.ok('POST', '/matches', { homeTeamId: t2, awayTeamId: t1, competitionId: id });
  });
});

describe('backups and restore', () => {
  it('leave log-ins out of the file, and restore every table', async () => {
    const before = await ana.ok('POST', '/admin/backups');
    const file = path.join(srv.backupDir, before.name ?? before.backup?.name ?? fs.readdirSync(srv.backupDir).sort().pop()!);
    const copy = new DatabaseSync(file);
    expect((copy.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n).toBe(0);
    expect((copy.prepare('SELECT COUNT(*) AS n FROM coaches').get() as { n: number }).n).toBe(4);
    copy.close();
    // made after the backup: a team with a practice pitch, and a series
    const late = await orcs(bob, 'Late Team');
    await bob.ok('POST', '/practice', { homeTeamId: late, awayTeamId: late });
    srv.db.prepare(`INSERT INTO series (name, settings) VALUES ('Late Series', '{}')`).run();
    await ana.ok('POST', `/admin/backups/${path.basename(file)}/restore`);
    expect((srv.db.prepare('SELECT COUNT(*) AS n FROM practice_boards').get() as { n: number }).n).toBe(0);
    expect((srv.db.prepare(`SELECT COUNT(*) AS n FROM series WHERE name = 'Late Series'`).get() as { n: number }).n).toBe(0);
    expect((srv.db.prepare(`SELECT COUNT(*) AS n FROM teams WHERE name = 'Late Team'`).get() as { n: number }).n).toBe(0);
  });
});

describe('malformed requests', () => {
  it('answer with a refusal, not a server error', async () => {
    const guest = new Coach(srv, 'guest', '');
    const res = await fetch(`${srv.base}/api/auth/login`, { method: 'POST' });
    expect(res.status).toBe(401);
    guest.cookie = 'other=%E0%A4%A';
    expect((await guest.get('/auth/me')).status).not.toBe(500);
  });
});

describe('PINs', () => {
  it('a new PIN signs out other devices, and wrong current PINs count towards the limit', async () => {
    const phone = new Coach(srv, 'Cat', '3333');
    await phone.ok('POST', '/auth/login', { name: 'Cat', pin: '3333' });
    await cat.ok('POST', '/auth/login', { name: 'Cat', pin: '3333' });
    await cat.ok('POST', '/auth/pin', { oldPin: '3333', newPin: '5555' });
    expect((await phone.get('/auth/me')).data?.coach ?? null).toBeNull();
    expect((await cat.ok('GET', '/auth/me')).coach.name).toBe('Cat');
    for (let i = 0; i < 5; i++) refused(await cat.post('/auth/pin', { oldPin: '0000', newPin: '6666' }), 401, 'Current PIN is wrong');
    refused(await cat.post('/auth/pin', { oldPin: '5555', newPin: '6666' }), 429, 'Too many wrong PINs');
  });

  it('wrong names count against the address only, up to 20 tries in 15 minutes', async () => {
    const guest = new Coach(srv, 'guest', '');
    // earlier tests in this file already spent a few of this address's tries
    let wrong = 0;
    for (let i = 0; i < 25; i++) {
      const r = await guest.post('/auth/login', { name: `nobody-${i}-${'x'.repeat(2000)}`, pin: '0000' });
      if (r.status === 429) break;
      refused(r, 401, 'Wrong name or PIN');
      wrong++;
    }
    expect(wrong).toBeGreaterThan(5);
    expect(wrong).toBeLessThan(20);
    // the address is now held back, even for a name it never tried
    refused(await guest.post('/auth/login', { name: 'Dan', pin: '4444' }), 429, 'Too many wrong PINs');
  });
});
