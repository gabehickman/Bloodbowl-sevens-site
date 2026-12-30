/**
 * Everything the season test (acceptance.test.ts) does not reach: commissioner tools, invite codes,
 * bad requests, editing and leaving competitions, double round robins, voided fixtures, stale reports,
 * more of the virtual pitch, and upgrading a database from before rulesets existed.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { hashPin } from '../src/server/auth.ts';
import { buildNewTeam } from '../src/shared/engine.ts';
import { PRESETS } from '../src/shared/ruleset.ts';
import { CLASSIC, Coach, HYBRID, lineman, OFFICIAL, PNG_1PX, refused, report, teamBody, TestServer, startMatch, times } from './helpers.ts';
import type { Team } from '../src/shared/types.ts';

vi.setConfig({ testTimeout: 60_000 });

const srv = new TestServer();
beforeAll(() => srv.start());
afterAll(() => srv.dispose());

const ana = new Coach(srv, 'Ana', '1234');
const bob = new Coach(srv, 'Bob', '2222');
const cat = new Coach(srv, 'Cat', '3333');
const dan = new Coach(srv, 'Dan', '4444');
const ids = { ana: 0, bob: 0, cat: 0, dan: 0, anaCoach: 0, bobCoach: 0 };
const orcs = (name: string) => teamBody(name, 'orc', HYBRID, times(7, lineman('orc')));

describe('setup', () => {
  it('registers four coaches with a team each', async () => {
    for (const c of [ana, bob, cat, dan]) await c.register();
    ids.ana = (await ana.ok('POST', '/teams', orcs('Ana Orcs'))).id;
    ids.bob = (await bob.ok('POST', '/teams', orcs('Bob Orcs'))).id;
    ids.cat = (await cat.ok('POST', '/teams', orcs('Cat Orcs'))).id;
    ids.dan = (await dan.ok('POST', '/teams', orcs('Dan Orcs'))).id;
    const coaches = await ana.ok('GET', '/admin/coaches');
    ids.anaCoach = coaches.find((c: any) => c.name === 'Ana').id;
    ids.bobCoach = coaches.find((c: any) => c.name === 'Bob').id;
  });
});

describe('commissioner tools', () => {
  it('hands a team to another coach, with checks and a log entry', async () => {
    refused(await bob.post(`/admin/teams/${ids.ana}/transfer`, { coachId: ids.bobCoach }), 403);
    refused(await ana.post('/admin/teams/9999/transfer', { coachId: ids.bobCoach }), 404, 'Team not found');
    refused(await ana.post(`/admin/teams/${ids.ana}/transfer`, { coachId: 9999 }), 400, 'Choose a coach');
    refused(await ana.post(`/admin/teams/${ids.ana}/transfer`, {}), 400, 'Choose a coach');
    refused(await ana.post(`/admin/teams/${ids.ana}/transfer`, { coachId: ids.anaCoach }), 400, 'already belongs to Ana');
    await ana.ok('POST', `/admin/teams/${ids.ana}/transfer`, { coachId: ids.bobCoach });
    const t = await bob.team(ids.ana);
    expect(t.summary.coachName).toBe('Bob');
    expect(t.canEdit).toBe(true);
    expect(t.log[0]).toMatchObject({ kind: 'transfer', text: 'Handed over from Ana to Bob by the commissioner.' });
    await bob.ok('POST', `/teams/${ids.ana}/action`, { type: 'notes', notes: 'mine now' });
    refused(await cat.act(ids.ana, { type: 'notes', notes: 'x' }), 403);
    expect((await bob.ok('GET', '/dashboard')).myTeams.map((x: any) => x.id)).toContain(ids.ana);
    await ana.ok('POST', `/admin/teams/${ids.ana}/transfer`, { coachId: ids.anaCoach });
  });

  it('refuses PIN resets and promotions for coaches who do not exist', async () => {
    refused(await ana.post('/admin/coaches/9999/pin', { pin: '1111' }), 404, 'Coach not found');
    refused(await ana.post('/admin/coaches/9999/admin', { isAdmin: true }), 404, 'Coach not found');
  });

  it('cleans up the league name', async () => {
    expect((await ana.ok('PUT', '/settings', { leagueName: `  ${'L'.repeat(80)}  ` })).leagueName).toBe('L'.repeat(60));
    expect((await ana.ok('PUT', '/settings', { leagueName: '   ' })).leagueName).toBe('L'.repeat(60)); // blank keeps the old name
    expect((await ana.ok('PUT', '/settings', { leagueName: 'Edge League' })).leagueName).toBe('Edge League');
  });
});

describe('invite code', () => {
  it('requires the invite code to register when one is set', async () => {
    process.env.INVITE_CODE = 'letmein';
    try {
      const x = new Coach(srv, 'Zed', '9999');
      expect((await x.get('/auth/status')).data.needsInvite).toBe(true);
      refused(await x.post('/auth/register', { name: 'Zed', pin: '9999' }), 403, 'Wrong invite code');
      refused(await x.post('/auth/register', { name: 'Zed', pin: '9999', invite: 'nope' }), 403, 'Wrong invite code');
      await x.ok('POST', '/auth/register', { name: 'Zed', pin: '9999', invite: 'letmein' });
      await new Coach(srv, 'Zed', '9999').ok('POST', '/auth/login', { name: 'Zed', pin: '9999' }); // logging in needs no code
    } finally {
      delete process.env.INVITE_CODE;
    }
    expect((await ana.get('/auth/status')).data.needsInvite).toBe(false);
  });
});

describe('bad requests', () => {
  it('answers garbled or oversized requests with a clear refusal, not a crash', async () => {
    refused(await ana.call('POST', '/teams', undefined, '{not json'), 400, 'could not be read');
    refused(await ana.call('PUT', `/teams/${ids.ana}/image`, undefined, JSON.stringify({ dataUrl: 'x'.repeat(1_100_000) })), 413, 'too large');
    refused(await ana.get('/no-such-thing'), 404, 'Not found');
  });

  it('says "not found" for anything that does not exist', async () => {
    const missing: [string, string, unknown?][] = [
      ['GET', '/competitions/999'], ['PUT', '/competitions/999', { name: 'x' }], ['DELETE', '/competitions/999'],
      ['POST', '/competitions/999/join', { teamId: ids.ana }], ['POST', '/competitions/999/leave', { teamId: ids.ana }],
      ['POST', '/competitions/999/start'], ['POST', '/competitions/999/finish'],
      ['PUT', '/rulesets/999', { name: 'x' }], ['GET', '/matches/999'], ['DELETE', '/matches/999'],
      ['PUT', '/teams/999/image', { dataUrl: `data:image/png;base64,${PNG_1PX}` }], ['DELETE', '/teams/999/image'],
      ['POST', '/teams/999/action', { type: 'notes', notes: '' }], ['GET', '/boards/999'], ['POST', '/boards/999/action', { action: { type: 'undo' } }],
    ];
    for (const [method, url, body] of missing) expect((await ana.call(method, url, body)).status, `${method} ${url}`).toBe(404);
    refused(await ana.post('/competitions/1/join', { teamId: 999 }), 404);
    refused(await ana.post('/competitions/999/next-round'), 400, 'Knockout competitions only');
    refused(await ana.post('/matches/999/confirm'), 400, 'Nothing to confirm');
    refused(await ana.post('/matches/999/reject'), 400, 'Nothing to reject');
    refused(await ana.post('/matches/999/revert'), 400, 'Only confirmed matches');
  });

  it('ignores invalid team colours instead of storing them', async () => {
    const t = await ana.ok('POST', '/teams', { ...orcs('Colourless'), colors: { primary: 'javascript:1', secondary: '#000000' } });
    expect((await ana.team(t.id)).team.colors).toBeUndefined();
    await ana.ok('POST', `/teams/${t.id}/action`, { type: 'retire_team' });
  });
});

describe('competitions: editing, leaving, fixtures', () => {
  let comp = 0;
  it('lets only the commissioner edit a competition, and cleans the new settings', async () => {
    comp = (await ana.ok('POST', '/competitions', { name: 'Winter League', format: 'league', rulesetId: OFFICIAL })).id;
    refused(await bob.put(`/competitions/${comp}`, { name: 'Bob League' }), 403);
    refused(await ana.put(`/competitions/${comp}`, { rulesetId: 999 }), 400, 'Ruleset not found');
    await ana.ok('PUT', `/competitions/${comp}`, { name: '  Winter Cup  ', rulesetId: HYBRID, settings: { rounds: 2, points: { win: 2, draw: 1, loss: 0 }, maxTeamsPerCoach: 'many' } });
    const c = await ana.ok('GET', `/competitions/${comp}`);
    expect(c).toMatchObject({ name: 'Winter Cup', rulesetId: HYBRID, settings: { rounds: 2, points: { win: 2, draw: 1, loss: 0 }, maxTeamsPerCoach: 1 } });
    await ana.ok('PUT', `/competitions/${comp}`, { name: '' }); // a blank name keeps the old one
    expect((await ana.ok('GET', `/competitions/${comp}`)).name).toBe('Winter Cup');
  });

  it('lets coaches leave during sign-up, but only with their own team', async () => {
    for (const [c, t] of [[ana, ids.ana], [bob, ids.bob], [cat, ids.cat], [dan, ids.dan]] as const) await c.ok('POST', `/competitions/${comp}/join`, { teamId: t });
    refused(await cat.post(`/competitions/${comp}/leave`, { teamId: ids.dan }), 403);
    await dan.ok('POST', `/competitions/${comp}/leave`, { teamId: ids.dan });
    expect((await ana.ok('GET', `/competitions/${comp}`)).teams.map((t: any) => t.id)).not.toContain(ids.dan);
    expect((await dan.team(ids.dan)).log.map((l) => l.kind)).toContain('join');
  });

  it('plays everyone twice, home and away, in a double round robin', async () => {
    await ana.ok('POST', `/competitions/${comp}/start`);
    const c = await ana.ok('GET', `/competitions/${comp}`);
    expect(c.matches).toHaveLength(6);
    const directed = new Set(c.matches.map((m: any) => `${m.home.id}>${m.away.id}`));
    expect(directed.size).toBe(6); // each pairing once each way round
    expect(Math.max(...c.matches.map((m: any) => m.round))).toBeGreaterThan(1);
  });

  it('uses the competition\'s own points and applies results at once when no confirmation is required', async () => {
    const c = await ana.ok('GET', `/competitions/${comp}`);
    const m = c.matches.find((x: any) => x.status === 'scheduled' && [x.home.id, x.away.id].includes(ids.bob) && [x.home.id, x.away.id].includes(ids.cat));
    const home = (await bob.ok('GET', `/matches/${m.id}`)).homeTeam as Team;
    await bob.ok('POST', `/matches/${m.id}/report`, { report: report({ home: { players: { [home.players[0].id]: { td: 1 } } } }) });
    await cat.ok('POST', `/matches/${m.id}/confirm`);
    const table = (await ana.ok('GET', `/competitions/${comp}`)).standings;
    expect(table.find((s: any) => s.teamId === m.home.id).points).toBe(2); // win = 2 here
    await ana.ok('PUT', `/competitions/${comp}`, { settings: { requireConfirmation: false } });
    const next = (await ana.ok('GET', `/competitions/${comp}`)).matches.find((x: any) => x.status === 'scheduled');
    const who = [ana, bob, cat].find((c2) => c2.name === next.home.coachName)!;
    expect((await who.ok('POST', `/matches/${next.id}/report`, { report: report({}) })).status).toBe('confirmed');
  });

  it('lets the commissioner remove a team mid-competition, dropping its unplayed fixtures', async () => {
    refused(await cat.post(`/competitions/${comp}/leave`, { teamId: ids.cat }), 400, 'ask the commissioner');
    await ana.ok('POST', `/competitions/${comp}/leave`, { teamId: ids.cat });
    const c = await ana.ok('GET', `/competitions/${comp}`);
    expect(c.matches.filter((m: any) => m.status === 'scheduled' && [m.home.id, m.away.id].includes(ids.cat))).toHaveLength(0);
    expect(c.matches.some((m: any) => m.status === 'confirmed' && [m.home.id, m.away.id].includes(ids.cat))).toBe(true); // played games stay
  });

  it('voids a fixture the commissioner removes, and voids the rest when the competition finishes', async () => {
    const left = (await ana.ok('GET', `/competitions/${comp}`)).matches.filter((m: any) => m.status === 'scheduled');
    expect(left.length).toBeGreaterThanOrEqual(1); // how many depends on the random fixture order
    await ana.ok('DELETE', `/matches/${left[0].id}`);
    expect((await ana.ok('GET', `/matches/${left[0].id}`)).status).toBe('void');
    refused(await ana.post(`/matches/${left[0].id}/report`, { report: report({}) }), 400, 'void');
    await ana.ok('POST', `/competitions/${comp}/finish`);
    const after = await ana.ok('GET', `/competitions/${comp}`);
    expect(after.matches.filter((m: any) => m.status === 'scheduled')).toHaveLength(0);
    refused(await ana.post(`/competitions/${comp}/join`, { teamId: ids.dan }), 400, 'Sign-ups are closed');
  });

  it('runs a four-team knockout without byes', async () => {
    const ko = (await ana.ok('POST', '/competitions', { name: 'Four Cup', format: 'knockout', rulesetId: HYBRID })).id;
    for (const [c, t] of [[ana, ids.ana], [bob, ids.bob], [cat, ids.cat], [dan, ids.dan]] as const) await c.ok('POST', `/competitions/${ko}/join`, { teamId: t });
    await ana.ok('POST', `/competitions/${ko}/start`);
    let c = await ana.ok('GET', `/competitions/${ko}`);
    expect(c.matches).toHaveLength(2);
    for (const m of c.matches) await ana.ok('POST', `/matches/${m.id}/report`, { report: report({}, { knockoutWinner: 'away' }), applyNow: true });
    c = await ana.ok('GET', `/competitions/${ko}`);
    const final = c.matches.find((m: any) => m.round === 2);
    expect([final.home.id, final.away.id].sort()).toEqual(c.matches.filter((m: any) => m.round === 1).map((m: any) => m.away.id).sort());
  });
});

describe('a report that no longer fits the roster', () => {
  it('refuses to confirm a report naming a player who died in a game confirmed since', async () => {
    const vsBob = (await ana.ok('POST', '/matches', { homeTeamId: ids.ana, awayTeamId: ids.bob })).id;
    const vsCat = (await ana.ok('POST', '/matches', { homeTeamId: ids.ana, awayTeamId: ids.cat })).id;
    const p = (await ana.team(ids.ana)).team.players.find((x) => x.status === 'active' && !x.missNextGame)!;
    await ana.ok('POST', `/matches/${vsBob}/report`, { report: report({ home: { players: { [p.id]: { injury: 'dead' } } } }) });
    await ana.ok('POST', `/matches/${vsCat}/report`, { report: report({ home: { players: { [p.id]: { td: 1 } } } }) });
    await bob.ok('POST', `/matches/${vsBob}/confirm`);
    refused(await cat.post(`/matches/${vsCat}/confirm`), 400, 'no longer matches the rosters');
    await cat.ok('POST', `/matches/${vsCat}/reject`); // back to the coaches to fix
    expect((await ana.ok('GET', `/matches/${vsCat}`)).status).toBe('scheduled');
  });
});

describe('more of the virtual pitch', () => {
  let match = 0;
  const act = (c: Coach, action: Record<string, unknown>) => c.post(`/boards/${match}/action`, { action });
  const ok = async (c: Coach, action: Record<string, unknown>) => {
    const r = await act(c, action);
    if (r.status !== 200) throw new Error(`${c.name} ${action.type} → ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  };

  it('handles both coaches acting at the same moment without losing anything', async () => {
    match = (await bob.ok('POST', '/matches', { homeTeamId: ids.bob, awayTeamId: ids.dan })).id;
    await startMatch(bob, dan, match);
    const v0 = (await bob.ok('GET', `/boards/${match}`)).version;
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => act(i % 2 ? dan : bob, { type: 'roll', kind: 'd6' })));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const s = await bob.ok('GET', `/boards/${match}`);
    expect(s.version).toBe(v0 + 20);
    const rolls = s.state.log.filter((l: any) => l.dice);
    expect(rolls).toHaveLength(20);
    expect(new Set(s.state.log.map((l: any) => l.n)).size).toBe(s.state.log.length);
    expect(rolls.filter((l: any) => l.who === 'Dan')).toHaveLength(10);
  });

  it('resets a formation, putting everyone back on their feet and dropping the ball', async () => {
    let s = await bob.ok('GET', `/boards/${match}`);
    const mine = s.state.pieces.filter((p: any) => p.side === 'home' && p.dugout === null);
    await ok(bob, { type: 'move', pieceId: mine[0].id, x: 17, y: 5 });
    await ok(bob, { type: 'status', pieceId: mine[1].id, status: 'prone' });
    await ok(bob, { type: 'ball', x: 0, y: 0 });
    await ok(bob, { type: 'carry', pieceId: mine[2].id });
    s = await ok(bob, { type: 'reset_positions' });
    const after = s.state.pieces.filter((p: any) => p.side === 'home' && p.dugout === null);
    expect(after).toHaveLength(mine.length);
    for (const p of after) {
      expect(p.status).toBe('standing');
      expect(p.x).toBeLessThan(10);
    }
    expect(new Set(after.map((p: any) => `${p.x},${p.y}`)).size).toBe(after.length);
    expect(s.state.carrier).toBeNull();
  });

  it('lets a player catch an opponent\'s ball, but only on the pitch', async () => {
    let s = await bob.ok('GET', `/boards/${match}`);
    const theirs = s.state.pieces.find((p: any) => p.side === 'away');
    s = await ok(bob, { type: 'carry', pieceId: theirs.id }); // e.g. a hand-off gone wrong or an interception
    expect(s.state.carrier).toBe(theirs.id);
    const mine = s.state.pieces.find((p: any) => p.side === 'home');
    await ok(bob, { type: 'dugout', pieceId: mine.id, box: 'reserves' });
    refused(await act(bob, { type: 'carry', pieceId: mine.id }), 400, 'on the pitch');
  });

  it('limits dice to three at a time and counts overtime', async () => {
    let s = await ok(bob, { type: 'roll', kind: 'd6', count: 10 });
    expect(s.state.log.at(-1).dice.results).toHaveLength(3);
    s = await ok(bob, { type: 'roll', kind: 'block', count: 0 });
    expect(s.state.log.at(-1).dice.results).toHaveLength(1);
    await ok(bob, { type: 'next_half' });
    s = await ok(bob, { type: 'next_half' });
    expect(s.state.half).toBe(3);
    expect(s.state.log.at(-1).text).toContain('overtime');
  });

  it('keeps 15 steps of undo and the last 250 log lines', async () => {
    for (let i = 0; i < 20; i++) await ok(dan, { type: 'reroll', side: 'away', delta: 1 });
    for (let i = 0; i < 15; i++) await ok(dan, { type: 'undo' });
    refused(await act(dan, { type: 'undo' }), 400, 'Nothing to undo');
    const s = await bob.ok('GET', `/boards/${match}`);
    expect(s.state.rerolls.away).toBe(1 + 5); // 20 added, 15 undone
    for (let i = 0; i < 260; i++) await ok(bob, { type: 'note', text: `line ${i}` });
    const full = await bob.ok('GET', `/boards/${match}`);
    expect(full.state.log).toHaveLength(250);
    expect(full.state.log.at(-1).text).toBe(': line 259');
  });

  it('sets up a full-size pitch for eleven-a-side', async () => {
    const a = (await ana.ok('POST', '/teams', teamBody('Ana Elevens', 'orc', CLASSIC, times(11, lineman('orc'))))).id;
    const b = (await bob.ok('POST', '/teams', teamBody('Bob Elevens', 'orc', CLASSIC, times(11, lineman('orc'))))).id;
    const m = (await ana.ok('POST', '/matches', { homeTeamId: a, awayTeamId: b })).id;
    const s = await ana.ok('GET', `/boards/${m}`);
    expect(s.state).toMatchObject({ length: 26, width: 15 });
    expect(s.state.pieces.filter((p: any) => p.side === 'home')).toHaveLength(11);
    expect(s.rules.playersOnPitch).toBe(11);
  });

  it('shows a voided fixture\'s pitch read-only', async () => {
    const comp = (await ana.ok('POST', '/competitions', { name: 'Void Cup', format: 'league', rulesetId: HYBRID })).id;
    await ana.ok('POST', `/competitions/${comp}/join`, { teamId: ids.ana });
    await bob.ok('POST', `/competitions/${comp}/join`, { teamId: ids.bob });
    await ana.ok('POST', `/competitions/${comp}/start`);
    const m = (await ana.ok('GET', `/competitions/${comp}`)).matches[0];
    await ana.ok('DELETE', `/matches/${m.id}`);
    expect((await bob.ok('GET', `/boards/${m.id}`)).readOnly).toBe(true);
    refused(await bob.post(`/boards/${m.id}/action`, { action: { type: 'roll', kind: 'd6' } }), 400, 'read-only');
  });
});

describe('the dashboard', () => {
  it('lists my teams, my unplayed games and running competitions', async () => {
    const d = await dan.ok('GET', '/dashboard');
    expect(d.myTeams.map((t: any) => t.name)).toEqual(['Dan Orcs']);
    expect(d.myMatches.some((m: any) => m.status === 'scheduled')).toBe(true);
    expect(d.competitions.every((c: any) => c.status !== 'finished')).toBe(true);
    expect(d.recent.length).toBeGreaterThan(0);
  });
});

describe('upgrading a database from before rulesets', () => {
  it('moves old teams, competitions and league options onto the matching ruleset', async () => {
    const old = new TestServer();
    // the schema and data as an early version of the site left them
    const db = new DatabaseSync(old.file);
    db.exec(`
      CREATE TABLE coaches (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pin_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE teams (id INTEGER PRIMARY KEY AUTOINCREMENT, coach_id INTEGER NOT NULL REFERENCES coaches(id), name TEXT NOT NULL, roster_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE competitions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, format TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'signup', settings TEXT NOT NULL, created_by INTEGER REFERENCES coaches(id), created_at TEXT NOT NULL DEFAULT (datetime('now')));
    `);
    db.prepare('INSERT INTO coaches (name, pin_hash, is_admin) VALUES (?, ?, 1)').run('Old Gabe', hashPin('1234'));
    db.prepare(`INSERT INTO settings (key, value) VALUES ('league', ?)`).run(JSON.stringify({ leagueName: 'Old League', advancementMode: 'sevens', allowFiring: true, expensiveMistakes: true }));
    const team = buildNewTeam({ name: 'Old Orcs', rosterId: 'orc', players: Array.from({ length: 7 }, () => ({ positionId: lineman('orc') })), veteranIndex: 0, rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1 }, { ...PRESETS['sevens-official'], id: 0 });
    delete team.rulesetId;
    db.prepare(`INSERT INTO teams (coach_id, name, roster_id, status, data) VALUES (1, 'Old Orcs', 'orc', 'active', ?)`).run(JSON.stringify(team));
    db.prepare(`INSERT INTO competitions (name, format, settings, created_by) VALUES ('Old League', 'league', ?, 1)`).run(JSON.stringify({ points: { win: 3, draw: 1, loss: 0 }, rounds: 1, maxTeams: 0, oneTeamPerCoach: false, allowedRosters: [], maxTeamValue: 0, requireConfirmation: true }));
    db.close();

    await old.start();
    try {
      const gabe = new Coach(old, 'Old Gabe', '1234');
      await gabe.ok('POST', '/auth/login', { name: 'Old Gabe', pin: '1234' });
      expect((await gabe.ok('GET', '/settings')).leagueName).toBe('Old League');
      const rulesets = await gabe.ok('GET', '/rulesets');
      expect(rulesets.map((r: any) => r.name)).toEqual(['Official Sevens', 'Sevens + BB2025 progression', 'Classic BB2025 (11s)']);
      const official = rulesets[0];
      expect(official).toMatchObject({ allowFiring: true, expensiveMistakes: true }); // old league options carried over
      expect(rulesets[1].allowFiring).toBe(true); // the other presets keep their defaults
      const t = await gabe.team(1);
      expect(t.summary).toMatchObject({ rulesetId: official.id, rulesetName: 'Official Sevens' });
      expect(t.summary.image).toBeNull();
      const comp = await gabe.ok('GET', '/competitions/1');
      expect(comp).toMatchObject({ rulesetId: official.id, settings: { maxTeamsPerCoach: 0 } }); // "one team per coach: no" → no limit
      // the upgraded team works normally: firing was allowed in the old league
      await gabe.ok('POST', '/teams/1/action', { type: 'hire', positionId: t.team.players[6].positionId });
      await gabe.ok('POST', '/teams/1/action', { type: 'fire', playerId: t.team.players[6].id });
      // and opening it again changes nothing
      await old.stop();
      await old.start();
      expect((await gabe.ok('GET', '/rulesets')).length).toBe(3);
    } finally {
      await old.dispose();
    }
  });
});

describe('a few more refusals', () => {
  it('refuses joins and games in places they cannot happen', async () => {
    const open = (await ana.ok('POST', '/competitions', { name: 'Closed Open', format: 'open', rulesetId: HYBRID })).id;
    await ana.ok('POST', `/competitions/${open}/finish`);
    refused(await dan.post(`/competitions/${open}/join`, { teamId: ids.dan }), 400, 'finished');
    refused(await ana.post('/matches', { homeTeamId: ids.ana, awayTeamId: ids.bob, competitionId: 999 }), 404, 'Competition not found');
    refused(await ana.post('/matches', { homeTeamId: ids.ana, awayTeamId: ids.bob, competitionId: open }), 400, 'open competitions that are running');
    const one = (await ana.ok('POST', '/competitions', { name: 'Lonely Cup', format: 'knockout', rulesetId: HYBRID })).id;
    await ana.ok('POST', `/competitions/${one}/join`, { teamId: ids.ana });
    refused(await ana.post(`/competitions/${one}/start`), 400, 'at least 2');
  });

  it('refuses pitch actions on pieces that do not exist', async () => {
    const m = (await bob.ok('POST', '/matches', { homeTeamId: ids.bob, awayTeamId: ids.cat })).id;
    refused(await bob.post(`/boards/${m}/action`, { action: { type: 'move', pieceId: 'zz', x: 1, y: 1 } }), 400, 'not on the board');
    // extra circles get fresh ids even after others were removed
    const add = async () => (await bob.ok('POST', `/boards/${m}/action`, { action: { type: 'add_piece' } })).state.pieces.filter((p: any) => p.side === 'home');
    const first = (await add()).at(-1);
    await bob.ok('POST', `/boards/${m}/action`, { action: { type: 'remove_piece', pieceId: first.id } });
    await add();
    const both = await add();
    expect(new Set(both.map((p: any) => p.id)).size).toBe(both.length);
  });

  it('leaves players who sat a game out of the leaderboards', async () => {
    const lb = (await ana.ok('POST', '/competitions', { name: 'Board Cup', format: 'open', rulesetId: HYBRID })).id;
    await ana.ok('POST', `/competitions/${lb}/join`, { teamId: ids.ana });
    await bob.ok('POST', `/competitions/${lb}/join`, { teamId: ids.bob });
    const m = (await ana.ok('POST', '/matches', { homeTeamId: ids.ana, awayTeamId: ids.bob, competitionId: lb })).id;
    const home = (await ana.ok('GET', `/matches/${m}`)).homeTeam as Team;
    const [p0, p1] = home.players.filter((p) => p.status === 'active' && !p.missNextGame);
    await ana.ok('POST', `/matches/${m}/report`, { report: report({ home: { players: { [p0.id]: { td: 2 }, [p1.id]: { played: false } } } }), applyNow: true });
    const c = await ana.ok('GET', `/competitions/${lb}`);
    expect(c.leaders.td).toEqual([expect.objectContaining({ playerId: p0.id, td: 2 })]);
    expect(c.leaders.td.some((r: any) => r.playerId === p1.id)).toBe(false);
  });
});
