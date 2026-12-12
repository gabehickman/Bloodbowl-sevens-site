/**
 * League emails: account settings, forgotten PINs, result / fixture / deadline emails and the
 * weekly backup email. The test server "sends" into a list instead of a real mail server.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailerFromEnv, validEmail } from '../src/server/mail.ts';
import { Coach, HYBRID, TestServer, lineman, refused, report, teamBody, times } from './helpers.ts';

const SITE = 'https://league.example';

describe('email settings and forgotten PINs', () => {
  const srv = new TestServer({ mail: true, siteUrl: SITE });
  const ana = new Coach(srv, 'Ana', '1234');
  const bob = new Coach(srv, 'Bob', '5678');
  beforeAll(async () => { await srv.start(); await ana.register(); await bob.register(); });
  afterAll(() => srv.dispose());

  it('lets a coach add an address and choose which emails they get', async () => {
    const start = await bob.ok('GET', '/account');
    expect(start).toMatchObject({ email: '', mailEnabled: true, prefs: { results: true, fixtures: true, reminders: true } });
    refused(await bob.put('/account', { email: 'not an email' }), 400, "doesn't look like");
    const saved = await bob.ok('PUT', '/account', { email: 'bob@example.com', prefs: { reminders: false, nonsense: true } });
    expect(saved.email).toBe('bob@example.com');
    expect(saved.prefs.reminders).toBe(false);
    expect(saved.prefs).not.toHaveProperty('nonsense');
    // Leaving prefs out keeps them
    expect((await bob.ok('PUT', '/account', { email: 'bob@example.com' })).prefs.reminders).toBe(false);
    expect((await srv.db.prepare('SELECT email FROM coaches WHERE name = ?').get('Bob') as { email: string }).email).toBe('bob@example.com');
  });

  it('sends a test email, or says why it cannot', async () => {
    refused(await ana.post('/account/test-email'), 400, 'Add your email address');
    await bob.ok('POST', '/account/test-email');
    const mail = await srv.mailTo('bob@example.com');
    expect(mail.at(-1)!.subject).toMatch(/Test email/);
    expect(mail.at(-1)!.text).toMatch(/^Hi Bob,/);
  });

  it('emails a one-hour link to choose a new PIN', async () => {
    const before = srv.sent.length;
    // A coach without an address and an unknown name get the same answer and no email
    const a = await new Coach(srv, 'x', '0').post('/auth/forgot', { name: 'Ana' });
    const n = await new Coach(srv, 'x', '0').post('/auth/forgot', { name: 'Nobody' });
    expect(a.data.message).toBe(n.data.message);
    expect(srv.sent.length).toBe(before);

    const guest = new Coach(srv, 'guest', '0');
    await guest.ok('POST', '/auth/forgot', { name: 'Bob' });
    const mail = (await srv.mailTo('bob@example.com')).at(-1)!;
    expect(mail.subject).toBe('Reset your PIN');
    const token = mail.text.match(/reset-pin\?token=([0-9a-f]+)/)![1];
    expect(mail.text).toContain(`${SITE}/reset-pin?token=`);

    // Asking again right away does not send another one
    await guest.ok('POST', '/auth/forgot', { name: 'Bob' });
    expect(await srv.mailTo('bob@example.com')).toHaveLength(2);

    refused(await guest.post('/auth/reset', { token: 'nope', pin: '9999' }), 400, 'expired');
    refused(await guest.post('/auth/reset', { token, pin: '12' }), 400, '4–8 digits');
    const done = await guest.ok('POST', '/auth/reset', { token, pin: '9999' });
    expect(done.coach.name).toBe('Bob');
    expect((await guest.ok('GET', '/auth/me')).coach.name).toBe('Bob'); // logged straight in
    refused(await guest.post('/auth/reset', { token, pin: '1111' }), 400, 'already used');
    // Bob's old session is gone and the new PIN works
    refused(await bob.get('/teams'), 401);
    bob.pin = '9999';
    await bob.ok('POST', '/auth/login', { name: 'Bob', pin: '9999' });
  });

  it('an expired link no longer works', async () => {
    const hash = crypto.createHash('sha256').update('oldtoken').digest('hex');
    srv.db.prepare(`INSERT INTO pin_resets (token_hash, coach_id, expires_at) VALUES (?, 2, datetime('now', '-1 minute'))`).run(hash);
    refused(await new Coach(srv, 'guest', '0').post('/auth/reset', { token: 'oldtoken', pin: '1111' }), 400, 'expired');
  });

  it('shows the commissioner whether email works', async () => {
    refused(await bob.get('/admin/email'), 403);
    const s = await ana.ok('GET', '/admin/email');
    expect(s).toMatchObject({ enabled: true, describe: 'test mailbox' });
    expect(s.sent).toBeGreaterThan(0);
    srv.failMail = true;
    await bob.ok('POST', '/account/test-email'); // the request still succeeds…
    await new Promise((r) => setTimeout(r, 5));
    srv.failMail = false;
    expect((await ana.ok('GET', '/admin/email')).lastError.message).toBe('Mail server unavailable'); // …and the failure shows here
  });
});

describe('without email set up', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234');
  beforeAll(async () => { await srv.start(); await ana.register(); });
  afterAll(() => srv.dispose());

  it('says so instead of pretending', async () => {
    expect((await ana.ok('GET', '/auth/status')).email).toBe(false);
    refused(await new Coach(srv, 'x', '0').post('/auth/forgot', { name: 'Ana' }), 400, 'Ask the commissioner');
    await ana.ok('PUT', '/account', { email: 'ana@example.com' });
    expect((await ana.ok('GET', '/account')).mailEnabled).toBe(false);
    refused(await ana.post('/account/test-email'), 400, 'not set up');
    expect(await ana.ok('GET', '/admin/email')).toMatchObject({ enabled: false });
    expect(srv.jobs.weeklyBackup()).toBe(0);
  });

  it('reads SMTP settings from the environment', () => {
    expect(mailerFromEnv({})).toBeNull();
    expect(mailerFromEnv({ SMTP_URL: 'smtps://league%40gmail.com:pw@smtp.gmail.com:465' })!.describe).toBe('smtp.gmail.com as league@gmail.com');
    expect(mailerFromEnv({ SMTP_HOST: 'mail.example.com', SMTP_USER: 'u@example.com', MAIL_FROM: 'League <l@example.com>' })!.describe)
      .toBe('mail.example.com as League <l@example.com>');
    expect(validEmail('a@b.co')).toBe(true);
    for (const bad of ['', 'a@b', 'a b@c.d', 'a@b.c, d@e.f', 'x'.repeat(130) + '@b.co']) expect(validEmail(bad)).toBe(false);
  });
});

describe('emails through a season', () => {
  const srv = new TestServer({ mail: true, siteUrl: SITE });
  const ana = new Coach(srv, 'Ana', '1234'); // commissioner
  const bob = new Coach(srv, 'Bob', '5678');
  const cat = new Coach(srv, 'Cat', '2468');
  const team: Record<string, number> = {};
  let league = 0;
  const inbox = (who: string) => srv.mailTo(`${who.toLowerCase()}@example.com`);

  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob, cat]) {
      await c.register();
      await c.ok('PUT', '/account', { email: `${c.name.toLowerCase()}@example.com` });
      team[c.name] = (await c.ok('POST', '/teams', teamBody(`${c.name} Orcs`, 'orc', HYBRID, times(7, lineman('orc'))))).id;
    }
    await cat.ok('PUT', '/account', { email: 'cat@example.com', prefs: { results: false } });
  });
  afterAll(() => srv.dispose());

  it('play-by dates are kept per round and checked', async () => {
    league = (await ana.ok('POST', '/competitions', {
      name: 'Winter League', format: 'league', rulesetId: HYBRID,
      settings: { deadlines: { 1: '2027-01-10', 2: '2027-01-24', 3: 'someday', 0: '2027-01-01', 4: '2027-02-30' } },
    })).id;
    expect((await ana.ok('GET', `/competitions/${league}`)).settings.deadlines).toEqual({ 1: '2027-01-10', 2: '2027-01-24' });
  });

  it('tells every coach their fixtures when the league starts', async () => {
    for (const c of [ana, bob, cat]) await c.ok('POST', `/competitions/${league}/join`, { teamId: team[c.name] });
    await ana.ok('POST', `/competitions/${league}/start`);
    for (const who of ['Ana', 'Bob', 'Cat']) {
      const m = (await inbox(who)).find((x) => /fixtures are out/.test(x.subject))!;
      expect(m, who).toBeTruthy();
      expect(m.text).toMatch(/Round \d: .* \(play by Sunday, January (10|24)\)/);
      expect(m.text).toContain(`${SITE}/competitions/${league}`);
    }
  });

  it('asks the opponent to confirm, then tells them what it meant', async () => {
    const matches = (await ana.ok('GET', `/competitions/${league}`)).matches as any[];
    const between = (x: string, y: string) => matches.find((g) => [g.home.id, g.away.id].sort().join() === [team[x], team[y]].sort().join());
    const m = between('Ana', 'Bob');
    const bobSide = m.home.id === team.Bob ? 'home' : 'away';
    const scorer = (await bob.team(team.Bob)).team.players[0].id;
    const r = report({ [bobSide]: { players: { [scorer]: { td: 2, mvp: true } } } });
    expect((await bob.ok('POST', `/matches/${m.id}/report`, { report: r })).status).toBe('submitted');
    const ask = (await inbox('Ana')).at(-1)!;
    expect(ask.subject).toMatch(/^Confirm the result: (Bob Orcs 2–0 Ana Orcs|Ana Orcs 0–2 Bob Orcs)$/);
    expect(ask.text).toContain('Bob entered the result');
    expect(ask.text).toContain(`${SITE}/matches/${m.id}`);
    expect((await inbox('Bob')).some((x) => /Confirm the result/.test(x.subject))).toBe(false); // not to the one who entered it
    const otherCoach = ana;

    // Cat turned result emails off, so her game sends her nothing
    const g = between('Bob', 'Cat');
    const catBefore = (await inbox('Cat')).length;
    await bob.ok('POST', `/matches/${g.id}/report`, { report: report({}) });
    expect(await inbox('Cat')).toHaveLength(catBefore);
    await cat.ok('POST', `/matches/${g.id}/reject`);

    // Rejected: back to Bob
    await otherCoach.ok('POST', `/matches/${m.id}/reject`);
    expect((await inbox('Bob')).at(-1)!.subject).toMatch(/^Result rejected/);

    // Entered again and confirmed: Bob hears the result and that a level-up is waiting
    await bob.ok('POST', `/matches/${m.id}/report`, { report: r });
    await otherCoach.ok('POST', `/matches/${m.id}/confirm`);
    const done = (await inbox('Bob')).at(-1)!;
    expect(done.subject).toMatch(/^Result confirmed/);
    expect(done.text).toMatch(/level-up waiting/);
    expect(done.text).toContain(`${SITE}/teams/${team.Bob}`);

    // Reverted by the commissioner: both coaches hear about it (except Ana, who did it)
    await ana.ok('POST', `/matches/${m.id}/revert`);
    expect((await inbox('Bob')).at(-1)!.subject).toMatch(/^Result reverted/);
    await ana.ok('POST', `/matches/${m.id}/confirm`);
  });

  it('reminds coaches two days before a round is due, once', async () => {
    await ana.ok('PUT', `/competitions/${league}`, { settings: { deadlines: { 1: '2027-01-10', 2: '2027-01-10', 3: '2027-01-10' } } });
    const early = srv.jobs.reminders(new Date('2027-01-05T12:00:00Z'));
    expect(early).toBe(0);
    const sent = srv.jobs.reminders(new Date('2027-01-08T12:00:00Z'));
    expect(sent).toBeGreaterThan(0);
    const all = [...await inbox('Ana'), ...await inbox('Bob'), ...await inbox('Cat')].filter((x) => /^Reminder: play/.test(x.subject));
    expect(all.length).toBe(sent);
    expect(all[0].subject).toMatch(/by Sunday, January 10$/);
    expect(srv.jobs.reminders(new Date('2027-01-09T12:00:00Z'))).toBe(0); // not twice
    // Changing the date means a fresh reminder for the new date
    const s = (await ana.ok('GET', `/competitions/${league}`)).settings;
    await ana.ok('PUT', `/competitions/${league}`, { settings: { deadlines: { ...s.deadlines, 1: '2027-01-12', 2: '2027-01-12', 3: '2027-01-12' } } });
    expect(srv.jobs.reminders(new Date('2027-01-10T12:00:00Z'))).toBeGreaterThan(0);
  });

  it('a friendly arranged by one coach tells the other', async () => {
    await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Cat });
    expect((await inbox('Cat')).at(-1)!.subject).toBe('New match: Bob Orcs vs Cat Orcs');
  });

  it('announces the champion when the league ends', async () => {
    await ana.ok('POST', `/competitions/${league}/finish`);
    for (const who of ['Ana', 'Bob', 'Cat']) expect((await inbox(who)).at(-1)!.subject).toBe('Winter League is over: Bob Orcs are the champions');
  });

  it('a knockout draws each round by email and names the winner', async () => {
    const cup = (await ana.ok('POST', '/competitions', { name: 'Cup', format: 'knockout', rulesetId: HYBRID, settings: { requireConfirmation: false } })).id;
    for (const c of [ana, bob]) await c.ok('POST', `/competitions/${cup}/join`, { teamId: team[c.name] });
    await ana.ok('POST', `/competitions/${cup}/start`, { shuffle: false });
    expect((await inbox('Bob')).at(-1)!.subject).toBe('Cup: the fixtures are out');
    const [m] = (await ana.ok('GET', `/competitions/${cup}`)).matches;
    const anaPlayer = (await ana.team(team.Ana)).team.players[0].id;
    await ana.ok('POST', `/matches/${m.id}/report`, { report: report({ home: { players: { [anaPlayer]: { td: 1 } } } }) });
    // the final's result finishes the cup straight away
    const mail = await inbox('Bob');
    expect(mail.at(-2)!.subject).toMatch(/^Result confirmed: Ana Orcs 1–0 Bob Orcs/);
    expect(mail.at(-1)!.subject).toBe('Cup is over: Ana Orcs are the champions');
  });

  it('emails the commissioner a copy of the league once a week', async () => {
    const t0 = new Date('2027-01-01T09:00:00Z');
    expect(srv.jobs.weeklyBackup(t0)).toBe(1); // Ana is the only commissioner
    const mail = (await inbox('Ana')).at(-1)!;
    expect(mail.subject).toBe('Weekly backup of the league');
    expect(mail.attachments![0].filename).toMatch(/^league-.*-auto\.db$/);
    expect(srv.jobs.weeklyBackup(new Date(t0.getTime() + 3 * 86_400_000))).toBe(0);
    expect(srv.jobs.weeklyBackup(new Date(t0.getTime() + 7 * 86_400_000))).toBe(1);
    // Turning the backup email off stops it; coaches never get it
    await ana.ok('PUT', '/account', { email: 'ana@example.com', prefs: { backups: false } });
    expect(srv.jobs.weeklyBackup(new Date(t0.getTime() + 14 * 86_400_000))).toBe(0);
    srv.jobs.run(new Date(t0.getTime() + 21 * 86_400_000)); // the hourly runner never throws
  });
});
