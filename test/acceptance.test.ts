/**
 * Full acceptance test: runs the real server (HTTP API + SQLite file) through a whole league season
 * and tries to break every rule along the way. Each refusal is checked for its status code and message.
 *
 *   npm run test:acceptance        (this file only)
 *   npm run test:full              (everything, including the browser run-through)
 *
 * Sections: accounts and permissions, rulesets, team building, roster management, team images,
 * competitions, match reports and the post-game sequence, SPP level-ups, Sevens advancement,
 * re-drafts, knockouts and open play, friendlies, the virtual pitch, history (including a server
 * restart on the same database) and retiring teams.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SKILLS } from '../src/shared/rules.ts';
import { ADVANCEMENT_COSTS } from '../src/shared/config.ts';
import { eligibleSkills, playerValue, redraftBudget } from '../src/shared/engine.ts';
import { BLOCK_FACES } from '../src/shared/board.ts';
import type { Player, Team } from '../src/shared/types.ts';
import type { Ruleset } from '../src/shared/ruleset.ts';
import { CLASSIC, Coach, HYBRID, lineman, OFFICIAL, PNG_1PX, position, refused, report, teamBody, TestServer, times } from './helpers.ts';

vi.setConfig({ testTimeout: 60_000 });

const srv = new TestServer();
beforeAll(() => srv.start());
afterAll(() => srv.dispose());
type Lines = Record<string, Record<string, unknown>>;

// ------------------------------------------------------------------ the cast

const ana = new Coach(srv, 'Ana', '1234'); // commissioner (registers first)
const bob = new Coach(srv, 'Bob', '9876');
const cat = new Coach(srv, 'Cat', '5555');
const dee = new Coach(srv, 'Dee', '4321'); // a coach with no part in most games
const eve = new Coach(srv, 'Eve', '7777');

const ids = {
  anaOrcs: 0, anaSpare: 0, anaSevens: 0, bobHumans: 0, bobSevens: 0, catDwarfs: 0, deeDwarfs: 0, bobCup: 0,
  spring: 0, customRuleset: 0,
};
let anaOrcsCost = 0;

// ================================================================== 1. accounts

describe('1. Accounts, PINs and permissions', () => {
  it('makes the first coach the commissioner and nobody else', async () => {
    expect((await ana.get('/auth/status')).data.firstRun).toBe(true);
    expect((await ana.ok('POST', '/auth/register', { name: ana.name, pin: ana.pin })).coach.is_admin).toBe(1);
    for (const c of [bob, cat, dee, eve]) expect((await c.ok('POST', '/auth/register', { name: c.name, pin: c.pin })).coach.is_admin).toBe(0);
    const status = (await new Coach(srv, 'x', '').get('/auth/status')).data;
    expect(status.firstRun).toBe(false);
    expect(status.coaches).toEqual(['Ana', 'Bob', 'Cat', 'Dee', 'Eve']);
  });

  it('refuses bad registrations', async () => {
    const x = new Coach(srv, 'x', '');
    refused(await x.post('/auth/register', { name: '', pin: '1234' }), 400, 'coach name');
    refused(await x.post('/auth/register', { name: 'x'.repeat(33), pin: '1234' }), 400, 'max 32');
    refused(await x.post('/auth/register', { name: 'Zed', pin: '12' }), 400, '4–8 digits');
    refused(await x.post('/auth/register', { name: 'Zed', pin: 'abcd' }), 400, '4–8 digits');
    refused(await x.post('/auth/register', { name: 'Zed', pin: '123456789' }), 400, '4–8 digits');
    refused(await x.post('/auth/register', { name: 'ana', pin: '1111' }), 409, 'taken');
  });

  it('keeps logged-out visitors out of everything but the login screen', async () => {
    const anon = new Coach(srv, 'anon', '');
    expect((await anon.get('/auth/status')).status).toBe(200);
    expect((await anon.get('/settings')).status).toBe(200);
    for (const url of ['/teams', '/dashboard', '/competitions', '/rulesets', '/matches/1', '/boards/1', '/admin/coaches']) {
      refused(await anon.get(url), 401);
    }
    refused(await anon.post('/teams', {}), 401);
  });

  it('checks PINs and locks a name after five wrong guesses', async () => {
    refused(await new Coach(srv, 'x', '').post('/auth/login', { name: 'Bob', pin: '0000' }), 401, 'Wrong name or PIN');
    refused(await new Coach(srv, 'x', '').post('/auth/login', { name: 'Nobody', pin: '1234' }), 401);
    const ok = new Coach(srv, 'Bob', bob.pin);
    expect((await ok.post('/auth/login', { name: 'bob', pin: bob.pin })).status).toBe(200); // names are not case-sensitive
    const guesser = new Coach(srv, 'x', '');
    for (let i = 0; i < 5; i++) await guesser.post('/auth/login', { name: 'Dee', pin: '0000' });
    refused(await guesser.post('/auth/login', { name: 'Dee', pin: dee.pin }), 429, 'Too many wrong PINs');
    // Dee's existing session is unaffected
    expect((await dee.get('/auth/me')).data.coach.name).toBe('Dee');
  });

  it('lets a coach change their own PIN only with the current one', async () => {
    refused(await bob.post('/auth/pin', { oldPin: '0000', newPin: '2468' }), 401, 'Current PIN is wrong');
    refused(await bob.post('/auth/pin', { oldPin: bob.pin, newPin: '24' }), 400, '4–8 digits');
    await bob.ok('POST', '/auth/pin', { oldPin: bob.pin, newPin: '2468' });
    refused(await new Coach(srv, 'x', '').post('/auth/login', { name: 'Bob', pin: bob.pin }), 401);
    bob.pin = '2468';
    await new Coach(srv, 'x', '').ok('POST', '/auth/login', { name: 'Bob', pin: bob.pin });
  });

  it('keeps commissioner tools for commissioners', async () => {
    refused(await bob.get('/admin/coaches'), 403);
    refused(await bob.get('/admin/backup'), 403);
    refused(await bob.post('/admin/coaches/5/pin', { pin: '1111' }), 403);
    refused(await bob.post('/admin/coaches/2/admin', { isAdmin: true }), 403);
    refused(await bob.post('/admin/teams/1/transfer', { coachId: 2 }), 403);
    refused(await bob.put('/settings', { leagueName: 'Bob Bowl' }), 403);

    expect((await ana.ok('PUT', '/settings', { leagueName: 'Acceptance League' })).leagueName).toBe('Acceptance League');
    expect((await bob.get('/settings')).data.leagueName).toBe('Acceptance League');
    const coaches = await ana.ok('GET', '/admin/coaches');
    expect(coaches.map((c: any) => c.name)).toEqual(['Ana', 'Bob', 'Cat', 'Dee', 'Eve']);
    expect(JSON.stringify(coaches)).not.toContain('pin_hash');
  });

  it('resets a PIN, ending that coach\'s sessions', async () => {
    const eveId = (await ana.ok('GET', '/admin/coaches')).find((c: any) => c.name === 'Eve').id;
    refused(await ana.post(`/admin/coaches/${eveId}/pin`, { pin: '1' }), 400, '4–8 digits');
    await ana.ok('POST', `/admin/coaches/${eveId}/pin`, { pin: '8888' });
    refused(await eve.get('/teams'), 401);
    eve.pin = '8888';
    await eve.ok('POST', '/auth/login', { name: 'Eve', pin: eve.pin });
    expect((await eve.get('/teams')).status).toBe(200);
  });

  it('promotes and demotes commissioners, but never yourself', async () => {
    const catId = (await ana.ok('GET', '/admin/coaches')).find((c: any) => c.name === 'Cat').id;
    const anaId = (await ana.ok('GET', '/auth/me')).coach.id;
    await ana.ok('POST', `/admin/coaches/${catId}/admin`, { isAdmin: true });
    expect((await cat.get('/admin/coaches')).status).toBe(200);
    await ana.ok('POST', `/admin/coaches/${catId}/admin`, { isAdmin: false });
    refused(await cat.get('/admin/coaches'), 403);
    refused(await ana.post(`/admin/coaches/${anaId}/admin`, { isAdmin: false }), 400, 'your own');
  });

  it('logs out', async () => {
    const tmp = new Coach(srv, 'Eve', eve.pin);
    await tmp.ok('POST', '/auth/login', { name: 'Eve', pin: eve.pin });
    await tmp.ok('POST', '/auth/logout');
    refused(await tmp.get('/teams'), 401);
  });
});

// ================================================================== 2. rulesets

describe('2. Rulesets', () => {
  it('starts with the three presets', async () => {
    const list = await bob.ok('GET', '/rulesets');
    expect(list.map((r: any) => r.name)).toEqual(['Official Sevens', 'Sevens + BB2025 progression', 'Classic BB2025 (11s)']);
    expect(list.map((r: any) => r.progression)).toEqual(['sevens', 'spp', 'spp']);
    expect((await bob.ok('GET', '/presets')).length).toBe(3);
  });

  it('only lets the commissioner create, edit or delete rulesets', async () => {
    refused(await bob.post('/rulesets', { preset: 'sevens-official', name: 'Bob Rules' }), 403);
    refused(await bob.put(`/rulesets/${OFFICIAL}`, { budget: 9_000_000 }), 403);
    refused(await bob.del(`/rulesets/${OFFICIAL}`), 403);
  });

  it('refuses rulesets that cannot work', async () => {
    refused(await ana.post('/rulesets', { preset: 'sevens-official', name: 'Broken', minPlayers: 12, maxPlayers: 11 }), 400, 'problems');
    refused(await ana.post('/rulesets', { preset: 'sevens-official', name: '   ' }), 400, 'name');
    refused(await ana.put(`/rulesets/${OFFICIAL}`, { minPlayers: 20 }), 400);
    refused(await ana.get('/rulesets/999'), 404);
  });

  it('builds a custom ruleset with a team-type restriction and enforces it', async () => {
    const made = await ana.ok('POST', '/rulesets', { preset: 'sevens-official', name: 'Orc & Human Cup', budget: 500_000, allowedRosters: ['orc', 'human'] });
    ids.customRuleset = made.id;
    const r = await ana.ok('GET', `/rulesets/${made.id}`);
    expect(r.budget).toBe(500_000);
    expect(r.allowedRosters).toEqual(['orc', 'human']);
    expect(r.progression).toBe('sevens');
    refused(await dee.post('/teams', teamBody('Nope Dwarfs', 'dwarf', made.id, times(7, lineman('dwarf')))), 400, 'not allowed');
    // 7 linemen (350k) + 1 re-roll (100k) fits 500k
    ids.bobCup = (await bob.ok('POST', '/teams', teamBody('Bob Cup Orcs', 'orc', made.id, times(7, lineman('orc'))))).id;
    // 7 linemen + 2 re-rolls = 550k does not
    refused(await bob.post('/teams', teamBody('Too Rich', 'orc', made.id, times(7, lineman('orc')), { rerolls: 2 })), 400, 'Over budget');
  });

  it('archives a ruleset: no new teams or competitions under it', async () => {
    await ana.ok('PUT', `/rulesets/${ids.customRuleset}`, { archived: true });
    refused(await bob.post('/teams', teamBody('Late Orcs', 'orc', ids.customRuleset, times(7, lineman('orc')))), 400, 'archived');
    refused(await ana.post('/competitions', { name: 'Archived Cup', format: 'league', rulesetId: ids.customRuleset }), 400, 'archived');
    await ana.ok('PUT', `/rulesets/${ids.customRuleset}`, { archived: false });
  });

  it('never deletes a ruleset that is in use', async () => {
    refused(await ana.del(`/rulesets/${ids.customRuleset}`), 400, 'Archive it instead');
    const spare = await ana.ok('POST', '/rulesets', { copyFrom: HYBRID, name: 'Unused copy' });
    expect((await ana.ok('GET', `/rulesets/${spare.id}`)).progression).toBe('spp');
    await ana.ok('DELETE', `/rulesets/${spare.id}`);
    refused(await ana.get(`/rulesets/${spare.id}`), 404);
  });
});

// ================================================================== 3. team building

describe('3. Team building follows the ruleset', () => {
  const human = (n: string) => position('human', n);
  const L = lineman('human');
  const cases: [string, Record<string, unknown>, string][] = [
    ['over budget', teamBody('Rich Orcs', 'orc', OFFICIAL, times(7, lineman('orc')), { rerolls: 3 }), 'Over budget'],
    ['too few players', teamBody('Six Orcs', 'orc', OFFICIAL, times(6, lineman('orc'))), 'at least 7'],
    ['too many players', teamBody('Twelve Goblins', 'orc', OFFICIAL, [...times(4, position('orc', 'goblin')), ...times(8, lineman('orc'))], { rerolls: 0 }), 'at most 11'],
    ['more than 4 non-Linemen', teamBody('Star Humans', 'human', OFFICIAL, [human('blitzer'), human('blitzer'), human('thrower'), human('thrower'), human('catcher'), L, L]), 'without the Lineman keyword'],
    ['positional limit', teamBody('Blitz Humans', 'human', OFFICIAL, [human('blitzer'), human('blitzer'), human('blitzer'), L, L, L, L]), 'At most 2'],
    ['Big Guy limit', teamBody('Two Big Guys', 'chaos-chosen', OFFICIAL, [position('chaos-chosen', 'troll'), position('chaos-chosen', 'ogre'), ...times(5, lineman('chaos-chosen'))], { rerolls: 0 }), 'Big Guy'],
    ['no Veteran', { ...teamBody('No Vet', 'orc', OFFICIAL, times(7, lineman('orc'))), veteranIndex: undefined }, 'Veteran'],
    ['Veteran without Lineman keyword', { ...teamBody('Bad Vet', 'human', OFFICIAL, [human('blitzer'), ...times(6, L)]), veteranIndex: 0 }, 'Lineman keyword'],
    ['Apothecary for a team that cannot have one', teamBody('Zombie Medics', 'necromantic-horror', OFFICIAL, times(7, lineman('necromantic-horror')), { apothecary: true }), 'cannot have an Apothecary'],
    ['too many Dedicated Fans at creation', teamBody('Fan Club', 'orc', OFFICIAL, times(7, lineman('orc')), { dedicatedFans: 3 }), 'Dedicated Fans'], // Sevens: one 20k improvement at most
    ['too many re-rolls', teamBody('Reroll Orcs', 'orc', OFFICIAL, times(7, lineman('orc')), { rerolls: 7 }), 're-rolls'],
    ['too many assistant coaches', teamBody('Coached', 'orc', OFFICIAL, times(7, lineman('orc')), { assistantCoaches: 4, rerolls: 0 }), 'Assistant Coaches'],
    ['negative staff', teamBody('Negative', 'orc', OFFICIAL, times(7, lineman('orc')), { cheerleaders: -1 }), 'Invalid value'],
    ['unknown team type', teamBody('Martians', 'martians', OFFICIAL, []), 'Unknown team type'],
    ['unknown position', teamBody('Odd Orcs', 'orc', OFFICIAL, [...times(6, lineman('orc')), 'orc--wizard']), 'Unknown position'],
    ['no team name', teamBody('  ', 'orc', OFFICIAL, times(7, lineman('orc'))), 'name'],
    ['team name too long', teamBody('x'.repeat(49), 'orc', OFFICIAL, times(7, lineman('orc'))), 'too long'],
    ['no ruleset', { ...teamBody('Lost', 'orc', OFFICIAL, times(7, lineman('orc'))), rulesetId: undefined }, 'Choose a ruleset'],
    ['11s team under 7s minimum', teamBody('Small Elevens', 'orc', CLASSIC, times(10, lineman('orc'))), 'at least 11'],
  ];
  for (const [label, body, fragment] of cases) {
    it(`refuses: ${label}`, async () => refused(await ana.post('/teams', body), 400, fragment));
  }

  it('builds legal teams and charges the right price', async () => {
    const orcs = teamBody('Ana Orcs', 'orc', HYBRID, [position('orc', 'blitzer'), position('orc', 'blitzer'), ...times(5, lineman('orc'))], { colors: { primary: '#2e7d32', secondary: '#111111' } });
    ids.anaOrcs = (await ana.ok('POST', '/teams', orcs)).id;
    anaOrcsCost = 2 * 85_000 + 5 * 50_000 + 100_000;
    const t = await ana.team(ids.anaOrcs);
    expect(t.team.treasury).toBe(600_000 - anaOrcsCost);
    expect(t.team.players).toHaveLength(7);
    expect(t.team.veteranId).toBe(t.team.players[2].id);
    expect(t.team.colors).toEqual({ primary: '#2e7d32', secondary: '#111111' });
    expect(t.summary.rulesetName).toBe('Sevens + BB2025 progression');
    expect(t.value.tv).toBe(anaOrcsCost);
    expect(t.log[0].text).toContain('Team founded');

    ids.anaSpare = (await ana.ok('POST', '/teams', teamBody('Ana Spare', 'human', HYBRID, times(7, lineman('human'))))).id;
    ids.bobHumans = (await bob.ok('POST', '/teams', teamBody('Bob Humans', 'human', HYBRID, [human('blitzer'), human('blitzer'), ...times(5, L)]))).id;
    ids.catDwarfs = (await cat.ok('POST', '/teams', teamBody('Cat Dwarfs', 'dwarf', HYBRID, times(7, lineman('dwarf'))))).id;
    ids.deeDwarfs = (await dee.ok('POST', '/teams', teamBody('Dee Dwarfs', 'dwarf', HYBRID, times(7, lineman('dwarf'))))).id;
    ids.anaSevens = (await ana.ok('POST', '/teams', teamBody('Ana Sevens', 'orc', OFFICIAL, times(7, lineman('orc'))))).id;
    ids.bobSevens = (await bob.ok('POST', '/teams', teamBody('Bob Sevens', 'human', OFFICIAL, [human('thrower'), ...times(6, L)]))).id;
    expect((await cat.team(ids.catDwarfs)).team.treasury).toBe(600_000 - 7 * 70_000 - 100_000);
    // 11s ruleset builds an eleven-man team with a bigger budget
    const elevens = await cat.ok('POST', '/teams', teamBody('Cat Elevens', 'orc', CLASSIC, times(11, lineman('orc')), { rerolls: 2 }));
    const e = await cat.team(elevens.id);
    expect(e.team.treasury).toBe(1_000_000 - 11 * 50_000 - 2 * 60_000);
    expect(e.team.veteranId).toBeUndefined();
  });

  it('shows everyone the teams, and only owners can edit', async () => {
    const list = await dee.ok('GET', '/teams');
    expect(list.map((t: any) => t.name)).toEqual(expect.arrayContaining(['Ana Orcs', 'Bob Humans', 'Cat Dwarfs']));
    expect((await bob.team(ids.anaOrcs)).canEdit).toBe(false);
    expect((await ana.team(ids.bobHumans)).canEdit).toBe(true); // commissioner
    refused(await bob.get('/teams/9999'), 404);
  });
});

// ================================================================== 4. roster management

describe('4. Roster management follows the rules', () => {
  it('only the owner (or the commissioner) may manage a team', async () => {
    refused(await bob.act(ids.anaOrcs, { type: 'hire', positionId: lineman('orc') }), 403, 'Not your team');
    refused(await bob.act(ids.bobHumans, { type: 'adjust', treasury: 1_000_000 }), 403, 'Commissioner only');
    refused(await ana.act(ids.anaOrcs, { type: 'explode' }), 400, 'Unknown action');
  });

  it('cannot spend gold the team does not have', async () => {
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: position('orc', 'troll') }), 400, 'Not enough gold');
    const t = await ana.team(ids.anaOrcs);
    expect(t.team.treasury).toBe(600_000 - anaOrcsCost); // nothing was taken
    expect(t.team.players).toHaveLength(7);
  });

  it('logs commissioner adjustments', async () => {
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'adjust', treasury: 1_000_000, reason: 'test funds' });
    const t = await ana.team(ids.anaOrcs);
    expect(t.team.treasury).toBe(1_600_000 - anaOrcsCost);
    expect(t.log[0].text).toMatch(/Commissioner adjustment: treasury \+1000k — test funds/);
    refused(await ana.act(ids.anaOrcs, { type: 'adjust' }), 400, 'Nothing to adjust');
  });

  it('enforces positional, non-Lineman and roster-size limits when hiring', async () => {
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: position('orc', 'blitzer') }), 400, 'At most 2');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'hire', positionId: position('orc', 'troll') });
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: position('orc', 'troll') }), 400, 'At most 1');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'hire', positionId: position('orc', 'big un') });
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: position('orc', 'big un') }), 400, 'without the Lineman keyword');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'hire', positionId: lineman('orc'), name: 'Grukk', number: 42 });
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: lineman('orc'), number: 42 }), 400, 'Number 42 is already taken');
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: lineman('orc'), number: 100 }), 400, 'one or two digits');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'hire', positionId: lineman('orc') });
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: lineman('orc') }), 400, 'at most 11');
    const t = await ana.team(ids.anaOrcs);
    expect(t.team.players).toHaveLength(11);
    expect(t.team.players.find((p) => p.number === '42')?.name).toBe('Grukk');
    expect(t.team.treasury).toBe(1_600_000 - anaOrcsCost - 115_000 - 95_000 - 2 * 50_000);
  });

  it('caps re-rolls and staff, and prices re-rolls by the ruleset', async () => {
    const before = (await ana.team(ids.anaOrcs)).team.treasury;
    for (let i = 0; i < 5; i++) await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'buy_reroll' });
    refused(await ana.act(ids.anaOrcs, { type: 'buy_reroll' }), 400, 'At most 6');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'buy_staff', staff: 'apothecary' });
    refused(await ana.act(ids.anaOrcs, { type: 'buy_staff', staff: 'apothecary' }), 400, 'Already have an Apothecary');
    for (let i = 0; i < 3; i++) await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'buy_staff', staff: 'assistantCoaches' });
    refused(await ana.act(ids.anaOrcs, { type: 'buy_staff', staff: 'assistantCoaches' }), 400, 'At most 3');
    for (let i = 0; i < 3; i++) await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'buy_staff', staff: 'cheerleaders' });
    refused(await ana.act(ids.anaOrcs, { type: 'buy_staff', staff: 'cheerleaders' }), 400, 'At most 3');
    const t = (await ana.team(ids.anaOrcs)).team;
    expect(t.rerolls).toBe(6);
    expect(t.apothecary).toBe(true);
    expect([t.assistantCoaches, t.cheerleaders]).toEqual([3, 3]);
    expect(t.treasury).toBe(before - 5 * 100_000 - 80_000 - 6 * 20_000);
    // classic 11s: roster price, doubled after the draft
    const elevens = (await cat.ok('GET', '/teams')).find((x: any) => x.name === 'Cat Elevens').id;
    const ct = (await cat.team(elevens)).team.treasury;
    await cat.ok('POST', `/teams/${elevens}/action`, { type: 'buy_reroll' });
    expect((await cat.team(elevens)).team.treasury).toBe(ct - 120_000);
  });

  it('releases players and staff only where the ruleset allows it', async () => {
    const t = (await ana.team(ids.anaOrcs)).team;
    const gone = t.players[6];
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'fire', playerId: gone.id });
    refused(await ana.act(ids.anaOrcs, { type: 'fire', playerId: gone.id }), 400, 'not on the active roster');
    expect((await ana.team(ids.anaOrcs)).team.players.find((p) => p.id === gone.id)?.status).toBe('retired');
    // Official Sevens: no firing, no dropping staff
    const s = (await ana.team(ids.anaSevens)).team;
    refused(await ana.act(ids.anaSevens, { type: 'fire', playerId: s.players[0].id }), 400, 'cannot be released');
    refused(await ana.act(ids.anaSevens, { type: 'drop_staff', staff: 'rerolls' }), 400, 'cannot be released');
  });

  it('protects the Veteran, shirt numbers, names and colours', async () => {
    const t = (await ana.team(ids.anaOrcs)).team;
    refused(await ana.act(ids.anaOrcs, { type: 'set_veteran', playerId: t.players[3].id }), 400, 'already the Veteran');
    // shirt numbers: one or two digits, never blank, never worn twice; 0 and 00 are both numbers, and different
    refused(await ana.act(ids.anaOrcs, { type: 'edit_player', playerId: t.players[0].id, number: '' }), 400, 'Give the player a shirt number');
    refused(await ana.act(ids.anaOrcs, { type: 'edit_player', playerId: t.players[0].id, number: 100 }), 400, 'one or two digits');
    refused(await ana.act(ids.anaOrcs, { type: 'edit_player', playerId: t.players[0].id, number: '7a' }), 400, 'one or two digits');
    refused(await ana.act(ids.anaOrcs, { type: 'edit_player', playerId: t.players[0].id, number: t.players[1].number }), 400, 'already taken');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'edit_player', playerId: t.players[0].id, number: '0' });
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'edit_player', playerId: t.players[1].id, number: '00' });
    refused(await ana.act(ids.anaOrcs, { type: 'edit_player', playerId: t.players[2].id, number: '00' }), 400, 'Number 00 is already taken');
    expect((await ana.team(ids.anaOrcs)).team.players.slice(0, 2).map((p) => p.number)).toEqual(['0', '00']);
    // names may repeat, and a name and number change keeps the player (everything links by the internal id)
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'edit_player', playerId: t.players[1].id, number: t.players[1].number, name: t.players[2].name });
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'edit_player', playerId: t.players[0].id, number: 99, name: 'Gorbag the Bold' });
    refused(await ana.act(ids.anaOrcs, { type: 'edit_player', playerId: 'nobody', name: 'x' }), 400, 'Player not found');
    refused(await ana.act(ids.anaOrcs, { type: 'rename_team', name: '' }), 400, '1–48');
    refused(await ana.act(ids.anaOrcs, { type: 'rename_team', name: 'x'.repeat(49) }), 400, '1–48');
    refused(await ana.act(ids.anaOrcs, { type: 'set_colors', primary: 'red', secondary: '#000000' }), 400, '#rrggbb');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'set_colors', primary: '#1b5e20', secondary: '#f5f5f5' });
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'notes', notes: 'Bring the troll snacks.' });
    const after = await ana.team(ids.anaOrcs);
    expect(after.team.players[0]).toMatchObject({ id: t.players[0].id, number: '99', name: 'Gorbag the Bold' });
    expect(after.team.players[1]).toMatchObject({ id: t.players[1].id, name: t.players[2].name });
    expect(after.team.colors).toEqual({ primary: '#1b5e20', secondary: '#f5f5f5' });
    expect(after.team.notes).toBe('Bring the troll snacks.');
  });

  it('designs a crest: saved on the team, shown in team lists, only by the coach, reset on request', async () => {
    const crest = { shape: 'kite', division: 'chequy', field: '#2A4F9C', pattern: '#f5f1e6', metal: 'silver', charge: 'crown', chargeColor: '#efe2c0', chargeSize: 300, chargeY: -40 };
    refused(await bob.act(ids.anaOrcs, { type: 'set_crest', crest }), 403);
    refused(await ana.act(ids.anaOrcs, { type: 'set_crest', crest: { ...crest, shape: 'triangle' } }), 400, 'shield shape');
    refused(await ana.act(ids.anaOrcs, { type: 'set_crest', crest: { ...crest, division: 'tartan' } }), 400, 'pattern');
    refused(await ana.act(ids.anaOrcs, { type: 'set_crest', crest: { ...crest, metal: 'gold' } }), 400, 'rim');
    refused(await ana.act(ids.anaOrcs, { type: 'set_crest', crest: { ...crest, field: 'blue' } }), 400, '#rrggbb');
    refused(await ana.act(ids.anaOrcs, { type: 'set_crest', crest: { ...crest, charge: '<script>' } }), 400, 'emblem');
    refused(await ana.act(ids.anaOrcs, { type: 'set_crest', crest: { ...crest, chargeSize: 'big' } }), 400, 'numbers');
    refused(await ana.act(ids.anaOrcs, { type: 'set_crest', crest: 'shiny' }), 400, 'crest design');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'set_crest', crest });
    const saved = { ...crest, field: '#2a4f9c', chargeSize: 140, chargeY: -20 };
    expect((await ana.team(ids.anaOrcs)).team.crest).toEqual(saved);
    expect((await ana.team(ids.anaOrcs)).summary.crest).toEqual(saved);
    const listed = ((await bob.ok('GET', '/teams')) as { id: number; crest: unknown }[]).find((t) => t.id === ids.anaOrcs);
    expect(listed?.crest).toEqual(saved);
    // changing the team colours keeps the crest
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'set_colors', primary: '#1b5e20', secondary: '#f5f5f5' });
    expect((await ana.team(ids.anaOrcs)).team.crest).toEqual(saved);
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'set_crest', crest: null });
    expect((await ana.team(ids.anaOrcs)).team.crest).toBeUndefined();
    expect((await ana.team(ids.anaOrcs)).summary.crest).toBeNull();
  });
});

// ================================================================== 5. team images

describe('5. Team images', () => {
  it('only the owner can upload, and only real images under 400 KB', async () => {
    refused(await bob.put(`/teams/${ids.anaOrcs}/image`, { dataUrl: `data:image/png;base64,${PNG_1PX}` }), 403);
    refused(await ana.put(`/teams/${ids.anaOrcs}/image`, { dataUrl: `data:image/gif;base64,${PNG_1PX}` }), 400, 'PNG, JPEG or WebP');
    refused(await ana.put(`/teams/${ids.anaOrcs}/image`, { dataUrl: 'javascript:alert(1)' }), 400, 'PNG, JPEG or WebP');
    const big = Buffer.alloc(401 * 1024, 1).toString('base64');
    refused(await ana.put(`/teams/${ids.anaOrcs}/image`, { dataUrl: `data:image/png;base64,${big}` }), 400, 'under 400 KB');
  });

  it('stores, serves, replaces and removes the image', async () => {
    const up = await ana.ok('PUT', `/teams/${ids.anaOrcs}/image`, { dataUrl: `data:image/png;base64,${PNG_1PX}` });
    expect(up.image).toMatch(new RegExp(`^/api/teams/${ids.anaOrcs}/image\\?v=1$`));
    const img = await bob.get(`/teams/${ids.anaOrcs}/image`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(img.headers.get('x-content-type-options')).toBe('nosniff');
    expect(img.raw!.equals(Buffer.from(PNG_1PX, 'base64'))).toBe(true);
    const again = await ana.ok('PUT', `/teams/${ids.anaOrcs}/image`, { dataUrl: `data:image/webp;base64,${PNG_1PX}` });
    expect(again.image).toContain('v=2'); // new URL so browsers fetch the new picture
    expect((await bob.team(ids.anaOrcs)).summary.image).toBe(again.image);
    refused(await bob.del(`/teams/${ids.anaOrcs}/image`), 403);
    await ana.ok('DELETE', `/teams/${ids.anaOrcs}/image`);
    expect((await bob.get(`/teams/${ids.anaOrcs}/image`)).status).toBe(404);
    expect((await bob.team(ids.anaOrcs)).summary.image).toBeNull();
    await ana.ok('PUT', `/teams/${ids.anaOrcs}/image`, { dataUrl: `data:image/png;base64,${PNG_1PX}` });
  });
});

// ================================================================== 6. competitions

describe('6. Competitions: setup and joining', () => {
  it('only the commissioner creates competitions, and they need a ruleset and format', async () => {
    refused(await bob.post('/competitions', { name: 'Bob Cup', format: 'league', rulesetId: HYBRID }), 403);
    refused(await ana.post('/competitions', { name: '', format: 'league', rulesetId: HYBRID }), 400, 'Name required');
    refused(await ana.post('/competitions', { name: 'X', format: 'battle-royale', rulesetId: HYBRID }), 400, 'Unknown format');
    refused(await ana.post('/competitions', { name: 'X', format: 'league' }), 400, 'ruleset');
  });

  it('cleans up nonsense settings instead of trusting them', async () => {
    const c = await ana.ok('POST', '/competitions', {
      name: 'Junk settings', format: 'league', rulesetId: HYBRID,
      settings: { maxTeamsPerCoach: -5, rounds: 7, maxTeams: -1, maxTeamValue: 'lots', points: { win: 'many', draw: -2, loss: 0 }, allowedRosters: 'orc', requireConfirmation: 'no' },
    });
    const s = (await ana.ok('GET', `/competitions/${c.id}`)).settings;
    expect(s.maxTeamsPerCoach).toBe(1);
    expect(s.rounds).toBe(1);
    expect(s.maxTeams).toBe(0);
    expect(s.maxTeamValue).toBe(0);
    expect(s.points).toEqual({ win: 3, draw: 1, loss: 0 }); // nonsense falls back to the defaults
    expect(s.allowedRosters).toEqual([]);
    expect(s.requireConfirmation).toBe(true);
    await ana.ok('DELETE', `/competitions/${c.id}`);
  });

  it('accepts only teams of its ruleset, one per coach by default', async () => {
    ids.spring = (await ana.ok('POST', '/competitions', { name: 'Spring League', format: 'league', rulesetId: HYBRID, settings: { rounds: 1 } })).id;
    expect((await ana.ok('GET', `/competitions/${ids.spring}`)).settings.maxTeamsPerCoach).toBe(1);
    await ana.ok('POST', `/competitions/${ids.spring}/join`, { teamId: ids.anaOrcs });
    refused(await ana.post(`/competitions/${ids.spring}/join`, { teamId: ids.anaOrcs }), 400, 'Already joined');
    refused(await ana.post(`/competitions/${ids.spring}/join`, { teamId: ids.anaSevens }), 400, 'uses the "Sevens + BB2025 progression" ruleset');
    refused(await ana.post(`/competitions/${ids.spring}/join`, { teamId: ids.anaSpare }), 400, 'already have a team');
    refused(await bob.post(`/competitions/${ids.spring}/join`, { teamId: ids.catDwarfs }), 403, 'Not your team');
    await bob.ok('POST', `/competitions/${ids.spring}/join`, { teamId: ids.bobHumans });
    await cat.ok('POST', `/competitions/${ids.spring}/join`, { teamId: ids.catDwarfs });
    refused(await ana.put(`/competitions/${ids.spring}`, { rulesetId: OFFICIAL }), 400, 'can no longer change');
    const c = await dee.ok('GET', `/competitions/${ids.spring}`);
    expect(c.teams.map((t: any) => t.name)).toEqual(['Ana Orcs', 'Bob Humans', 'Cat Dwarfs']);
  });

  it('applies team limits, allowed team types and Team Value caps', async () => {
    const tiny = (await ana.ok('POST', '/competitions', { name: 'Tiny Cup', format: 'league', rulesetId: HYBRID, settings: { maxTeams: 2, maxTeamsPerCoach: 0 } })).id;
    await ana.ok('POST', `/competitions/${tiny}/join`, { teamId: ids.anaOrcs });
    await ana.ok('POST', `/competitions/${tiny}/join`, { teamId: ids.anaSpare }); // 0 = no per-coach limit
    refused(await bob.post(`/competitions/${tiny}/join`, { teamId: ids.bobHumans }), 400, 'full');
    const two = (await ana.ok('POST', '/competitions', { name: 'Two Each', format: 'league', rulesetId: HYBRID, settings: { maxTeamsPerCoach: 2 } })).id;
    const third = (await ana.ok('POST', '/teams', teamBody('Ana Third', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    await ana.ok('POST', `/competitions/${two}/join`, { teamId: ids.anaOrcs });
    await ana.ok('POST', `/competitions/${two}/join`, { teamId: ids.anaSpare });
    refused(await ana.post(`/competitions/${two}/join`, { teamId: third }), 400, 'at most 2 teams');
    await ana.ok('POST', `/teams/${third}/action`, { type: 'retire_team' });
    const orcOnly = (await ana.ok('POST', '/competitions', { name: 'Orc Only', format: 'league', rulesetId: HYBRID, settings: { allowedRosters: ['orc'] } })).id;
    refused(await bob.post(`/competitions/${orcOnly}/join`, { teamId: ids.bobHumans }), 400, 'not allowed');
    const lowTv = (await ana.ok('POST', '/competitions', { name: 'Low TV', format: 'league', rulesetId: HYBRID, settings: { maxTeamValue: 500_000 } })).id;
    refused(await ana.post(`/competitions/${lowTv}/join`, { teamId: ids.anaOrcs }), 400, 'exceeds the cap');
    for (const c of [tiny, two, orcOnly, lowTv]) await ana.ok('DELETE', `/competitions/${c}`);
  });

  it('starts only with enough teams, and closes sign-ups once started', async () => {
    const empty = (await ana.ok('POST', '/competitions', { name: 'Empty', format: 'league', rulesetId: HYBRID })).id;
    refused(await ana.post(`/competitions/${empty}/start`), 400, 'at least 2');
    await ana.ok('DELETE', `/competitions/${empty}`);
    refused(await bob.post(`/competitions/${ids.spring}/start`), 403);
    await ana.ok('POST', `/competitions/${ids.spring}/start`);
    refused(await ana.post(`/competitions/${ids.spring}/start`), 400, 'Already started');
    const c = await ana.ok('GET', `/competitions/${ids.spring}`);
    expect(c.status).toBe('active');
    expect(c.matches).toHaveLength(3); // everyone plays everyone once
    const pairs = c.matches.map((m: any) => [m.home.id, m.away.id].sort().join('-')).sort();
    expect(new Set(pairs).size).toBe(3);
    refused(await dee.post(`/competitions/${ids.spring}/join`, { teamId: ids.deeDwarfs }), 400, 'Sign-ups are closed');
    refused(await cat.post(`/competitions/${ids.spring}/leave`, { teamId: ids.catDwarfs }), 400, 'ask the commissioner');
    refused(await bob.del(`/matches/${c.matches[0].id}`), 403, 'commissioner');
  });
});

// ================================================================== 7. match reports

/** A fixture of the Spring League between two teams, with the side each team plays. */
async function fixture(a: number, b: number) {
  const c = await ana.ok('GET', `/competitions/${ids.spring}`);
  const m = c.matches.find((x: any) => [x.home.id, x.away.id].sort().join() === [a, b].sort().join());
  return { id: m.id as number, side: (team: number) => (m.home.id === team ? 'home' : 'away') as 'home' | 'away' };
}

describe('7. Match reports and the post-game sequence', () => {
  let m1: Awaited<ReturnType<typeof fixture>>;
  let A: Player[];
  let B: Player[];
  let anaBefore: Team;
  let bobBefore: Team;
  const r1 = () => {
    const a = m1.side(ids.anaOrcs);
    const b = m1.side(ids.bobHumans);
    return report({
      [a]: {
        players: {
          [A[0].id]: { td: 2, cas: 1, mvp: true },
          [A[1].id]: { cmp: 1, int: 1 },
          [A[2].id]: { injury: 'sh' },
          [A[3].id]: { injury: 'si' },
          [A[4].id]: { injury: 'li-MA' },
        },
        stalled: true, fansRoll: 6, mistakesRoll: 6, mistakesLoss: 0,
      },
      [b]: {
        players: { [B[0].id]: { td: 1 }, [B[1].id]: { injury: 'dead' }, [B[2].id]: { mvp: true } },
        fansRoll: 1, mistakesRoll: 1, mistakesLoss: 30_000, mistakesLabel: 'Minor Incident',
      },
    });
  };

  it('finds the fixture', async () => {
    m1 = await fixture(ids.anaOrcs, ids.bobHumans);
    anaBefore = (await ana.team(ids.anaOrcs)).team;
    bobBefore = (await bob.team(ids.bobHumans)).team;
    A = anaBefore.players;
    B = bobBefore.players;
    const m = await dee.ok('GET', `/matches/${m1.id}`);
    expect(m.status).toBe('scheduled');
    expect(m.canSubmit).toBe(false);
  });

  it('only the two coaches (or the commissioner) can report', async () => {
    refused(await cat.post(`/matches/${m1.id}/report`, { report: r1() }), 403, 'Only the two coaches');
    refused(await bob.post('/matches/9999/report', { report: r1() }), 404);
  });

  it('refuses reports that break the rules', async () => {
    const a = m1.side(ids.anaOrcs);
    const fired = A[6];
    const bad: [string, unknown, string][] = [
      ['missing report', undefined, 'Missing report'],
      ['unknown player', report({ [a]: { players: { ghost: { td: 1 } } } }), 'unknown player'],
      ['negative TDs', report({ [a]: { players: { [A[0].id]: { td: -1 } } } }), 'invalid td'],
      ['silly TDs', report({ [a]: { players: { [A[0].id]: { td: 21 } } } }), 'invalid td'],
      ['fractional casualties', report({ [a]: { players: { [A[0].id]: { cas: 1.5 } } } }), 'invalid cas'],
      ['more kills than casualties', report({ [a]: { players: { [A[0].id]: { cas: 1, kills: 2 } } } }), 'more kills than casualties'],
      ['two MVPs', report({ [a]: { players: { [A[0].id]: { mvp: true }, [A[1].id]: { mvp: true } } } }), 'only 1 MVP'],
      ['stats for a player who did not play', report({ [a]: { players: { [A[0].id]: { played: false, td: 1 } } } }), 'did not play'],
      ['an injury for a player who did not play', report({ [a]: { players: { [A[0].id]: { played: false, injury: 'sh' } } } }), 'did not play'],
      ['a released player', report({ [a]: { players: { [fired.id]: { played: true } } } }), 'not on the active roster'],
      ['an unknown injury', report({ [a]: { players: { [A[0].id]: { injury: 'decapitated' } } } }), 'not used'],
      ['a fans roll of 7', report({ [a]: { players: {}, fansRoll: 7 } }), '1–6'],
      ['an Expensive Mistakes roll of 0', report({ [a]: { players: {}, mistakesRoll: 0 } }), '1–6'],
      ['negative Expensive Mistakes', report({ [a]: { players: {}, mistakesLoss: -10 } }), 'Expensive Mistakes amount'],
      ['negative other casualties', report({ [a]: { players: {}, otherCas: -1 } }), 'other casualties'],
      ['fan attendance of 41', report({}, { fanAttendance: 41 }), 'Fan attendance'],
      ['a bad concession', report({}, { conceded: 'referee' }), 'Invalid concession'],
    ];
    for (const [label, body, fragment] of bad) {
      const r = await bob.post(`/matches/${m1.id}/report`, { report: body });
      expect(r.status, label).toBe(400);
      refused(r, 400, fragment);
    }
    expect((await ana.ok('GET', `/matches/${m1.id}`)).status).toBe('scheduled');
  });

  it('waits for the opponent to confirm, and freezes both rosters meanwhile', async () => {
    expect((await bob.ok('POST', `/matches/${m1.id}/report`, { report: r1() })).status).toBe('submitted');
    refused(await bob.post(`/matches/${m1.id}/confirm`), 403, 'opposing coach');
    refused(await cat.post(`/matches/${m1.id}/confirm`), 403);
    refused(await ana.post(`/matches/${m1.id}/report`, { report: r1() }), 400, 'already awaiting');
    expect((await bob.ok('POST', `/matches/${m1.id}/report`, { report: r1() })).status).toBe('submitted'); // the submitter may correct it
    refused(await ana.act(ids.anaOrcs, { type: 'hire', positionId: lineman('orc') }), 409, 'awaiting confirmation');
    refused(await bob.act(ids.bobHumans, { type: 'buy_reroll' }), 409, 'awaiting confirmation');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'rename_player', playerId: A[1].id, name: 'Ugluk' }); // cosmetic edits are fine
    const pending = await ana.ok('GET', `/matches/${m1.id}`);
    expect(pending.canConfirm).toBe(true);
    expect((await bob.ok('GET', `/matches/${m1.id}`)).canConfirm).toBe(false);
    // nothing applied yet
    expect((await ana.team(ids.anaOrcs)).team.players[0].sppEarned).toBe(0);
  });

  it('lets the opponent reject, then resubmit and confirm', async () => {
    refused(await cat.post(`/matches/${m1.id}/reject`), 403);
    await ana.ok('POST', `/matches/${m1.id}/reject`);
    expect((await ana.ok('GET', `/matches/${m1.id}`)).status).toBe('scheduled');
    await bob.ok('POST', `/matches/${m1.id}/report`, { report: r1() });
    await ana.ok('POST', `/matches/${m1.id}/confirm`);
    refused(await ana.post(`/matches/${m1.id}/confirm`), 400, 'Nothing to confirm');
    refused(await bob.post(`/matches/${m1.id}/report`, { report: r1() }), 400, 'confirmed');
  });

  it('applies SPP, career stats, injuries, deaths, record, winnings, fans and Expensive Mistakes', async () => {
    const a = (await ana.team(ids.anaOrcs)).team;
    const b = (await bob.team(ids.bobHumans)).team;
    const p = (t: Team, id: string) => t.players.find((x) => x.id === id)!;
    // Orcs are Brawlin' Brutes: 2 SPP a touchdown, 3 a casualty. 2 TD (4) + 1 CAS (3) + MVP (4) = 11; 1 CMP (1) + 1 INT (2) = 3
    expect(p(a, A[0].id).sppEarned).toBe(11);
    expect(p(a, A[0].id).career).toMatchObject({ games: 1, td: 2, cas: 1, mvp: 1 });
    expect(p(a, A[1].id).sppEarned).toBe(3);
    expect(p(a, A[1].id).career).toMatchObject({ games: 1, cmp: 1, int: 1 });
    expect(p(a, A[5].id).career.games).toBe(1); // unlisted players played by default
    expect(p(a, A[6].id).career.games).toBe(0); // released players did not
    expect(p(a, A[2].id).missNextGame).toBe(true);
    expect(p(a, A[3].id)).toMatchObject({ missNextGame: true, injuries: [{ kind: 'niggling' }] });
    expect(p(a, A[4].id)).toMatchObject({ missNextGame: true, injuries: [{ kind: 'stat', stat: 'MA' }] });
    expect(p(b, B[1].id).status).toBe('dead');
    expect(p(b, B[0].id).sppEarned).toBe(3);
    expect(p(b, B[2].id).sppEarned).toBe(4);
    expect(a.record).toEqual({ w: 1, d: 0, l: 0 });
    expect(b.record).toEqual({ w: 0, d: 0, l: 1 });
    // winnings: fan attendance 8 → 4, + own TDs, + 1 unless stalling
    expect(a.treasury).toBe(anaBefore.treasury + (4 + 2 + 0) * 10_000);
    expect(b.treasury).toBe(bobBefore.treasury + (4 + 1 + 1) * 10_000 - 30_000);
    // fans: winner rolled 6 ≥ 1 → +1; loser rolled 1, not below 1 → unchanged
    expect(a.dedicatedFans).toBe(2);
    expect(b.dedicatedFans).toBe(1);
    // the injured player's value no longer counts toward current TV while they miss the game
    const val = (await ana.team(ids.anaOrcs)).value;
    expect(val.tv).toBeGreaterThan(val.ctv);
  });

  it('updates standings, leaderboards and the match record', async () => {
    const c = await dee.ok('GET', `/competitions/${ids.spring}`);
    expect(c.standings[0]).toMatchObject({ teamId: ids.anaOrcs, played: 1, won: 1, points: 3, tdFor: 2, tdAgainst: 1 });
    expect(c.standings.find((s: any) => s.teamId === ids.bobHumans)).toMatchObject({ lost: 1, points: 0 });
    expect(c.leaders.td[0]).toMatchObject({ teamId: ids.anaOrcs, td: 2 });
    expect(c.leaders.spp[0]).toMatchObject({ teamId: ids.anaOrcs, spp: 11 });
    const m = await dee.ok('GET', `/matches/${m1.id}`);
    expect(m.status).toBe('confirmed');
    expect(m.score).toEqual(m1.side(ids.anaOrcs) === 'home' ? [2, 1] : [1, 2]);
    expect(m.winnerId).toBe(ids.anaOrcs);
    expect(m.report[m1.side(ids.bobHumans)].mistakesLabel).toBe('Minor Incident');
    expect(m.outcome.summary[m1.side(ids.anaOrcs)].join(' ')).toContain('MVP');
    expect(m.outcome.before).toBeUndefined(); // raw snapshots stay on the server
  });

  it('lets only the commissioner revert a result, restoring both teams exactly', async () => {
    refused(await bob.post(`/matches/${m1.id}/revert`), 403);
    const appliedAna = (await ana.team(ids.anaOrcs)).team;
    await ana.ok('POST', `/matches/${m1.id}/revert`);
    const a = (await ana.team(ids.anaOrcs)).team;
    const b = (await bob.team(ids.bobHumans)).team;
    expect(a.players[0].sppEarned).toBe(0);
    expect(a.treasury).toBe(anaBefore.treasury);
    expect(a.record).toEqual({ w: 0, d: 0, l: 0 });
    expect(b.players[1].status).toBe('active');
    expect((await ana.ok('GET', `/matches/${m1.id}`)).status).toBe('submitted');
    expect((await ana.ok('GET', `/competitions/${ids.spring}`)).standings.every((s: any) => s.played === 0)).toBe(true);
    // confirm again: applied once, not twice
    await ana.ok('POST', `/matches/${m1.id}/confirm`);
    const again = (await ana.team(ids.anaOrcs)).team;
    expect(again.players[0].sppEarned).toBe(11);
    expect(again.treasury).toBe(appliedAna.treasury);
    expect((await ana.team(ids.anaOrcs)).log.filter((l) => l.kind === 'revert')).toHaveLength(1);
  });

  it('keeps injured players out of the next game, then brings them back', async () => {
    const averted = { mistakesRoll: 6, mistakesLoss: 0 }; // a 6 averts Expensive Mistakes below 600k
    const m2 = await fixture(ids.anaOrcs, ids.catDwarfs);
    const a = m2.side(ids.anaOrcs);
    const c = m2.side(ids.catDwarfs);
    refused(await cat.post(`/matches/${m2.id}/report`, { report: report({ [a]: { players: { [A[2].id]: { played: true } } } }) }), 400, 'due to miss');
    refused(await cat.post(`/matches/${m2.id}/report`, { report: report({ [a]: { players: { [A[3].id]: { td: 1 } } } }) }), 400, 'did not play');
    const catBefore = (await cat.team(ids.catDwarfs)).team;
    const anaT = (await ana.team(ids.anaOrcs)).team;
    // Cat concedes: no winnings for Cat; Ana gets the full attendance + own TDs
    await cat.ok('POST', `/matches/${m2.id}/report`, { report: report({ [a]: { players: { [A[0].id]: { td: 1 } }, ...averted }, [c]: { players: {}, ...averted } }, { fanAttendance: 6, conceded: c }) });
    await ana.ok('POST', `/matches/${m2.id}/confirm`);
    const after = (await ana.team(ids.anaOrcs)).team;
    for (const i of [2, 3, 4]) {
      expect(after.players[i].missNextGame).toBe(false);
      expect(after.players[i].career.games).toBe(1); // sat this one out
    }
    expect(after.players[0].sppEarned).toBe(13); // +1 TD (2 SPP for Brawlin' Brutes)
    expect(after.record.w).toBe(2);
    expect(after.treasury).toBe(anaT.treasury + (6 + 1) * 10_000);
    expect((await cat.team(ids.catDwarfs)).team.treasury).toBe(catBefore.treasury);
    const m = await ana.ok('GET', `/matches/${m2.id}`);
    expect(m.winnerId).toBe(ids.anaOrcs);
    expect(m.outcome.summary[c][0]).toBe('Conceded the match.');
    expect(m.outcome.summary[a].join(' ')).toContain('back from injury');
  });

  it('blocks reverting an old result once later games changed the teams', async () => {
    refused(await ana.post(`/matches/${m1.id}/revert`), 409, 'has changed since');
  });

  it('keeps dead players off the pitch and scores draws', async () => {
    const m3 = await fixture(ids.bobHumans, ids.catDwarfs);
    const b = m3.side(ids.bobHumans);
    const c = m3.side(ids.catDwarfs);
    const C = (await cat.team(ids.catDwarfs)).team.players;
    refused(await bob.post(`/matches/${m3.id}/report`, { report: report({ [b]: { players: { [B[1].id]: { played: true } } } }) }), 400, 'not on the active roster');
    await bob.ok('POST', `/matches/${m3.id}/report`, { report: report({ [b]: { players: { [B[0].id]: { td: 1 } } }, [c]: { players: { [C[0].id]: { td: 1 } } } }, { fanAttendance: 4 }) });
    await cat.ok('POST', `/matches/${m3.id}/confirm`);
    const comp = await ana.ok('GET', `/competitions/${ids.spring}`);
    const pts = Object.fromEntries(comp.standings.map((s: any) => [s.teamId, s.points]));
    expect(pts).toEqual({ [ids.anaOrcs]: 6, [ids.bobHumans]: 1, [ids.catDwarfs]: 1 });
    expect(comp.matches.every((m: any) => m.status === 'confirmed')).toBe(true);
    expect((await bob.team(ids.bobHumans)).team.record).toEqual({ w: 0, d: 1, l: 1 });
  });

  it('finishes the competition and refuses to delete played history', async () => {
    refused(await bob.post(`/competitions/${ids.spring}/finish`), 403);
    await ana.ok('POST', `/competitions/${ids.spring}/finish`);
    expect((await ana.ok('GET', `/competitions/${ids.spring}`)).status).toBe('finished');
    refused(await ana.del(`/competitions/${ids.spring}`), 400, 'finish the competition instead');
  });
});

// ================================================================== 8. SPP level-ups

describe('8. SPP level-ups (Sevens + BB2025 progression)', () => {
  const T = () => ana.team(ids.anaOrcs);
  it('shows waiting level-ups on the team', async () => {
    expect((await T()).summary.pending).toBeGreaterThan(0);
  });

  it('refuses level-ups that break the rules', async () => {
    const p = (await T()).team.players;
    refused(await bob.act(ids.anaOrcs, { type: 'advance_skill', playerId: p[0].id, source: 'primary', method: 'random' }), 403);
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p[5].id, source: 'primary', method: 'random' }), 400, `Needs ${ADVANCEMENT_COSTS[0].randomPrimary} SPP`);
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p[0].id, source: 'primary', method: 'chosen', skill: 'Block' }), 400, 'not available'); // already has it
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p[0].id, source: 'primary', method: 'chosen', skill: 'Dodge' }), 400, 'not available'); // Agility is secondary for orcs
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p[0].id, source: 'primary', method: 'chosen', skill: 'Made Up Skill' }), 400, 'not available');
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p[0].id, source: 'secondary', method: 'random' }), 400, 'must be chosen');
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p[6].id, source: 'primary', method: 'random' }), 400, 'Only active players'); // released
    refused(await ana.act(ids.anaOrcs, { type: 'take_characteristic', playerId: p[0].id, stat: 'ST' }), 400, 'No characteristic roll');
  });

  it('charges SPP by the number of advancements and raises Team Value', async () => {
    const before = await T();
    const p0 = before.team.players[0];
    const r = await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'advance_skill', playerId: p0.id, source: 'primary', method: 'chosen', skill: 'Wrestle' });
    const p = r.team.players[0] as Player;
    expect(p.advancements).toMatchObject([{ kind: 'skill', skill: 'Wrestle', spp: ADVANCEMENT_COSTS[0].chosenPrimary, value: 20_000 }]);
    expect(p.sppSpent).toBe(ADVANCEMENT_COSTS[0].chosenPrimary);
    expect(r.value.tv).toBe(before.value.tv + 20_000);
    // 13 earned − 6 spent = 7 left; the second chosen primary costs 8
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p0.id, source: 'primary', method: 'chosen', skill: 'Fend' }), 400, 'Needs 8 SPP (has 7)');
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'adjust', playerId: p0.id, spp: 1, reason: 'missed TTM landing' });
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p0.id, source: 'primary', method: 'chosen', skill: 'Wrestle' }), 400, 'not available'); // no duplicates
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'advance_skill', playerId: p0.id, source: 'primary', method: 'chosen', skill: 'Fend' });
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p0.id, source: 'primary', method: 'random' }), 400, `Needs ${ADVANCEMENT_COSTS[2].randomPrimary} SPP (has 0)`);
  });

  it('runs the characteristic roll and only allows the rolled options', async () => {
    const p1 = (await T()).team.players[1];
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'adjust', playerId: p1.id, spp: 100 });
    const rolled = (await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'roll_characteristic', playerId: p1.id })).team.players[1] as Player;
    const pending = rolled.pendingCharacteristic!;
    expect(pending.roll).toBeGreaterThanOrEqual(1);
    expect(pending.roll).toBeLessThanOrEqual(8);
    expect(rolled.sppSpent).toBe(ADVANCEMENT_COSTS[0].characteristic);
    refused(await ana.act(ids.anaOrcs, { type: 'roll_characteristic', playerId: p1.id }), 400, 'Already rolled');
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p1.id, source: 'primary', method: 'random', category: 'G' }), 400, 'Finish the characteristic');
    const notOffered = (['MA', 'ST', 'AG', 'PA', 'AV'] as const).find((s) => !pending.options.includes(s));
    if (notOffered) refused(await ana.act(ids.anaOrcs, { type: 'take_characteristic', playerId: p1.id, stat: notOffered }), 400, 'not an option');
    if (pending.options.length) {
      const stat = pending.options[0];
      const done = (await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'take_characteristic', playerId: p1.id, stat })).team.players[1] as Player;
      expect(done.advancements.at(-1)).toMatchObject({ kind: 'stat', stat });
      expect(done.pendingCharacteristic).toBeUndefined();
    } else {
      // nothing can improve: take a chosen skill instead
      await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'advance_skill', playerId: p1.id, source: 'primary', method: 'chosen', skill: 'Tackle', viaCharacteristic: true });
    }
  });

  it('stops at the maximum number of advancements', async () => {
    const p1 = (await T()).team.players[1];
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'adjust', playerId: p1.id, spp: 500 });
    for (let i = 1; i < 6; i++) {
      // A random Primary skill is rolled twice; the coach keeps one of the two
      const rolled = (await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'advance_skill', playerId: p1.id, source: 'primary', method: 'random', category: 'G' })).team.players[1] as Player;
      if (rolled.pendingRandomSkill) {
        const [a, b] = rolled.pendingRandomSkill.options;
        expect(a).not.toBe(b);
        refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p1.id, source: 'primary', method: 'random', category: 'G' }), 400, 'Pick one of the two');
        refused(await ana.act(ids.anaOrcs, { type: 'pick_random_skill', playerId: p1.id, skill: 'Made Up' }), 400, 'one of the two');
        await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'pick_random_skill', playerId: p1.id, skill: b });
      }
    }
    const full = (await T()).team.players[1];
    expect(full.advancements).toHaveLength(6);
    expect(new Set(full.advancements.filter((a) => a.kind === 'skill').map((a: any) => a.skill)).size).toBe(full.advancements.filter((a) => a.kind === 'skill').length);
    refused(await ana.act(ids.anaOrcs, { type: 'advance_skill', playerId: p1.id, source: 'primary', method: 'random', category: 'G' }), 400, 'maximum number of advancements');
    refused(await ana.act(ids.anaOrcs, { type: 'roll_characteristic', playerId: p1.id }), 400, 'maximum number of advancements');
    // the commissioner can undo the last one, refunding its SPP
    const spent = full.sppSpent;
    const last = full.advancements[5];
    await ana.ok('POST', `/teams/${ids.anaOrcs}/action`, { type: 'adjust', playerId: p1.id, removeLastAdvancement: true });
    const undone = (await T()).team.players[1];
    expect(undone.advancements).toHaveLength(5);
    expect(undone.sppSpent).toBe(spent - last.spp);
  });

  it('refuses SPP advancement in a Sevens-progression team', async () => {
    const p = (await ana.team(ids.anaSevens)).team.players[0];
    refused(await ana.act(ids.anaSevens, { type: 'advance_skill', playerId: p.id, source: 'primary', method: 'random' }), 400, 'does not use SPP');
    refused(await ana.act(ids.anaSevens, { type: 'roll_characteristic', playerId: p.id }), 400, 'does not use SPP');
    refused(await ana.act(ids.anaOrcs, { type: 'sevens_secondary_player' }), 400, 'does not use Sevens advancement');
  });
});

// ================================================================== 9. Sevens advancement

describe('9. Sevens advancement (Official Sevens)', () => {
  let friendly = 0;
  let A: Player[];
  let B: Player[];
  const officialRules = async () => (await ana.ok('GET', `/rulesets/${OFFICIAL}`)) as Ruleset;

  it('plays a friendly with the simplified Sevens injury table', async () => {
    friendly = (await ana.ok('POST', '/matches', { homeTeamId: ids.anaSevens, awayTeamId: ids.bobSevens })).id;
    A = (await ana.team(ids.anaSevens)).team.players;
    B = (await bob.team(ids.bobSevens)).team.players;
    refused(await ana.post(`/matches/${friendly}/report`, { report: report({ home: { players: { [A[0].id]: { injury: 'si' } } } }) }), 400, 'not used');
    refused(await ana.post(`/matches/${friendly}/report`, { report: report({ home: { players: { [A[0].id]: { injury: 'li-AV' } } } }) }), 400, 'not used');
    await ana.ok('POST', `/matches/${friendly}/report`, { report: report({ home: { players: { [A[0].id]: { td: 1, mvp: true }, [A[5].id]: { injury: 'sh' }, [A[6].id]: { played: false } } }, away: { players: {} } }) });
    await bob.ok('POST', `/matches/${friendly}/confirm`);
    const a = (await ana.team(ids.anaSevens)).team;
    expect(a.players.every((p) => p.sppEarned === 0)).toBe(true); // no SPP in Sevens
    expect(a.sevensTokens).toHaveLength(1);
    expect(a.sevensTokens![0].eligible).not.toContain(A[5].id); // injured
    expect(a.sevensTokens![0].eligible).toContain(A[6].id); // sat it out, but was not removed as a Casualty: still eligible
    expect((await bob.team(ids.bobSevens)).team.sevensTokens).toHaveLength(1); // losers advance too
  });

  it('refuses Primary-route picks that break the rules', async () => {
    const act = (body: Record<string, unknown>) => ana.act(ids.anaSevens, body);
    refused(await act({ type: 'sevens_primary', playerId: A[5].id, skills: ['Block', 'Wrestle', 'Fend'] }), 400, 'not eligible');
    refused(await act({ type: 'sevens_primary', playerId: A[0].id, skills: ['Block', 'Wrestle'] }), 400, 'three skills');
    refused(await act({ type: 'sevens_primary', playerId: A[0].id, skills: ['Block', 'Block', 'Block'] }), 400, 'three different');
    refused(await act({ type: 'sevens_primary', playerId: A[0].id, skills: ['Block', 'Wrestle', 'Dodge'] }), 400, 'Not available as a Primary skill');
    refused(await act({ type: 'sevens_primary', playerId: A[0].id, skills: ['Block', 'Wrestle', 'Mighty Blow'] }), 400, 'same Primary category');
    refused(await act({ type: 'sevens_primary', playerId: A[0].id, skills: ['Block', 'Wrestle', 'Pro'] }), 400, 'Pro'); // banned in Sevens
    refused(await bob.act(ids.bobSevens, { type: 'sevens_primary', playerId: B[0].id, skills: ['Leader', 'Pass Block', 'Kick'] }), 400, 'Leader'); // banned in Sevens
    expect((await ana.team(ids.anaSevens)).team.sevensTokens).toHaveLength(1); // still unspent
  });

  it('gains one of the three named skills on a D3', async () => {
    const r = await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'sevens_primary', playerId: A[0].id, skills: ['Block', 'Wrestle', 'Fend'] });
    const p = r.team.players[0] as Player;
    expect(p.advancements).toHaveLength(1);
    expect(['Block', 'Wrestle', 'Fend']).toContain((p.advancements[0] as any).skill);
    expect(r.message).toMatch(/D3 rolled [123]/);
    expect(r.team.sevensTokens).toHaveLength(0);
    refused(await ana.act(ids.anaSevens, { type: 'sevens_primary', playerId: A[1].id, skills: ['Block', 'Wrestle', 'Fend'] }), 400, 'No Sevens advancement');
  });

  it('runs the Secondary route step by step', async () => {
    const act = (body: Record<string, unknown>) => bob.act(ids.bobSevens, body);
    refused(await act({ type: 'sevens_secondary_roll', category: 'A' }), 400, 'Select the random player first');
    refused(await act({ type: 'sevens_secondary_pick', skill: 'Dodge' }), 400, 'Roll for the skills first');
    const chosen = (await bob.ok('POST', `/teams/${ids.bobSevens}/action`, { type: 'sevens_secondary_player' })).team.sevensTokens[0].secondaryPlayerId;
    expect(B.map((p) => p.id)).toContain(chosen);
    refused(await act({ type: 'sevens_secondary_player' }), 400, 'already been selected');
    refused(await act({ type: 'sevens_primary', playerId: B[1].id, skills: ['Block', 'Wrestle', 'Fend'] }), 400, 'already started the Secondary');
    refused(await act({ type: 'sevens_secondary_roll', category: 'M' }), 400, 'No Mutation skills'); // not a secondary category for humans
    const options = (await bob.ok('POST', `/teams/${ids.bobSevens}/action`, { type: 'sevens_secondary_roll', category: 'A' })).team.sevensTokens[0].secondaryOptions as string[];
    expect(options.length).toBeGreaterThanOrEqual(1);
    for (const o of options) expect(SKILLS.find((s) => s.name === o)?.category).toBe('A');
    refused(await act({ type: 'sevens_secondary_roll', category: 'A' }), 400, 'Already rolled');
    refused(await act({ type: 'sevens_secondary_pick', skill: 'Pro' }), 400, 'one of the two rolled skills');
    const r = await bob.ok('POST', `/teams/${ids.bobSevens}/action`, { type: 'sevens_secondary_pick', skill: options[0] });
    const p = (r.team.players as Player[]).find((x) => x.id === chosen)!;
    expect(p.advancements[0]).toMatchObject({ skill: options[0], source: 'secondary' });
    expect(r.team.sevensTokens).toHaveLength(0);
  });

  it('handles pro-team offers: keep (paying) or let the player go', async () => {
    // grant advancements until an offer appears (each skilled player risks an offer after every new skill)
    const rules = await officialRules();
    let t = (await ana.team(ids.anaSevens)).team;
    for (let i = 0; i < 6 && !t.proOffers?.length; i++) {
      await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'adjust', grantSevensToken: true });
      t = (await ana.team(ids.anaSevens)).team;
      const p = t.players.find((x) => x.status === 'active' && x.advancements.length < rules.maxAdvancements && eligibleSkills(t, x, 'primary', { banned: rules.bannedSkills, category: 'G' }).length >= 3)!;
      const three = eligibleSkills(t, p, 'primary', { banned: rules.bannedSkills, category: 'G' }).slice(0, 3).map((s) => s.name);
      t = (await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'sevens_primary', playerId: p.id, skills: three })).team;
    }
    if (!t.proOffers?.length) return; // the dice never offered: nothing more to check this run
    const offer = t.proOffers[0];
    refused(await ana.act(ids.anaSevens, { type: 'pro_offer', playerId: 'nobody', keep: true }), 400, 'No offer pending');
    const before = t.treasury;
    if (before >= offer.cost) {
      const kept = (await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'pro_offer', playerId: offer.playerId, keep: true })).team as Team;
      expect(kept.treasury).toBe(before - offer.cost);
      expect(kept.players.find((p) => p.id === offer.playerId)!.status).toBe('active');
    } else {
      refused(await ana.act(ids.anaSevens, { type: 'pro_offer', playerId: offer.playerId, keep: true }), 400, 'Not enough gold');
      const gone = (await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'pro_offer', playerId: offer.playerId, keep: false })).team as Team;
      expect(gone.players.find((p) => p.id === offer.playerId)!.status).toBe('retired');
    }
  });

  it('stops a player at the ruleset\'s maximum number of advancements', async () => {
    const rules = await officialRules();
    let t = (await ana.team(ids.anaSevens)).team;
    const target = t.players.find((p) => p.status === 'active' && !t.proOffers?.some((o) => o.playerId === p.id))!;
    while (t.players.find((p) => p.id === target.id)!.advancements.length < rules.maxAdvancements) {
      await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'adjust', grantSevensToken: true });
      t = (await ana.team(ids.anaSevens)).team;
      const p = t.players.find((x) => x.id === target.id)!;
      const three = eligibleSkills(t, p, 'primary', { banned: rules.bannedSkills, category: 'G' }).slice(0, 3).map((s) => s.name);
      t = (await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'sevens_primary', playerId: p.id, skills: three })).team;
    }
    await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'adjust', grantSevensToken: true });
    t = (await ana.team(ids.anaSevens)).team;
    const three = eligibleSkills(t, t.players.find((x) => x.id === target.id)!, 'primary', { banned: rules.bannedSkills, category: 'G' }).slice(0, 3).map((s) => s.name);
    refused(await ana.act(ids.anaSevens, { type: 'sevens_primary', playerId: target.id, skills: three }), 400, 'maximum');
  });
});

// ================================================================== 10. re-draft

describe('10. Re-drafting between seasons', () => {
  it('makes the off-season rolls first, and keeps them', async () => {
    const t = (await ana.team(ids.anaSevens)).team;
    const keep = t.players.filter((p) => p.status === 'active').map((p) => p.id);
    // Players who gained skills may be called up to a full-size team (Sevens Emergency Call-ups)
    refused(await ana.act(ids.anaSevens, { type: 'redraft', keep, rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0 }), 400, 'off-season rolls first');
    refused(await bob.act(ids.anaSevens, { type: 'offseason_rolls' }), 403);
    const r = await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'offseason_rolls' });
    const skilled = t.players.filter((p) => p.status === 'active' && p.advancements.length);
    for (const p of skilled) expect(r.message).toContain(p.name);
    expect(r.team.offseasonRolled).toBe(1);
    // no second chance at the dice
    refused(await ana.act(ids.anaSevens, { type: 'offseason_rolls' }), 400, 'nothing to roll');
  });

  it('refuses a re-draft over budget or with nonsense numbers', async () => {
    const t = (await ana.team(ids.anaSevens)).team;
    const keep = t.players.filter((p) => p.status === 'active').map((p) => p.id);
    refused(await ana.act(ids.anaSevens, { type: 'redraft', keep, rerolls: 6, apothecary: true, assistantCoaches: 3, cheerleaders: 3 }), 400, 'budget is only');
    refused(await ana.act(ids.anaSevens, { type: 'redraft', keep, rerolls: -1, apothecary: false, assistantCoaches: 0, cheerleaders: 0 }), 400, 'Invalid value');
  });

  it('starts a new season within the capped budget, charging the agent\'s fee', async () => {
    const { team: t, rules } = await ana.team(ids.anaSevens);
    const active = t.players.filter((p) => p.status === 'active');
    const keep = active.slice(0, 6);
    const budget = redraftBudget(t, rules);
    // Sevens: 600k + treasury + 10k per fixture won last season (friendlies do not count), at most 750k
    expect(budget).toBe(Math.min(750_000, 600_000 + t.treasury + 10_000 * (t.record.w - (t.friendlyRecord?.w ?? 0))));
    const cost = keep.reduce((s, p) => s + playerValue(t, p) + 20_000, 0) + 100_000;
    const r = (await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'redraft', keep: keep.map((p) => p.id), rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0 })).team as Team;
    expect(r.season).toBe(2);
    expect(r.record).toEqual({ w: 0, d: 0, l: 0 });
    expect(r.treasury).toBe(budget - cost);
    expect(r.sevensTokens).toEqual([]);
    expect(r.players.filter((p) => p.status === 'active')).toHaveLength(6);
    for (const p of active.slice(6)) expect(r.players.find((x) => x.id === p.id)!.status).toBe('retired');
    // skills are kept
    expect(r.players.find((p) => p.id === keep[0].id)!.advancements.length).toBe(keep[0].advancements.length);
    expect((await ana.team(ids.anaSevens)).log[0].text).toMatch(/Re-drafted for season 2/);
    // a player hired now joins in season 2: their first agent's fee comes after season 2
    // (earlier Expensive Mistakes rolls are random, so make sure there is gold to hire with)
    await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'adjust', treasury: 100_000, reason: 'test' });
    const hired = (await ana.ok('POST', `/teams/${ids.anaSevens}/action`, { type: 'hire', positionId: keep[0].positionId })).team as Team;
    expect(hired.players.at(-1)!.joinedSeason).toBe(2);
  });
});

// ================================================================== 11. knockout and open play

describe('11. Knockout and open competitions', () => {
  it('runs a knockout with a bye, needs a winner for draws, and crowns a champion', async () => {
    const cup = (await ana.ok('POST', '/competitions', { name: 'Summer Cup', format: 'knockout', rulesetId: HYBRID, settings: { maxTeamsPerCoach: 0 } })).id;
    for (const t of [ids.anaOrcs, ids.anaSpare]) await ana.ok('POST', `/competitions/${cup}/join`, { teamId: t });
    await bob.ok('POST', `/competitions/${cup}/join`, { teamId: ids.bobHumans });
    await ana.ok('POST', `/competitions/${cup}/start`, { shuffle: false });
    let c = await ana.ok('GET', `/competitions/${cup}`);
    expect(c.matches).toHaveLength(1); // 3 teams: one match and one bye
    const m = c.matches[0];
    refused(await ana.post(`/competitions/${cup}/next-round`), 400, 'Finish all matches');
    // a 0–0 draw needs the team that won the shoot-out
    refused(await ana.post(`/matches/${m.id}/report`, { report: report({}), applyNow: true }), 400, 'cannot end level');
    await ana.ok('POST', `/matches/${m.id}/report`, { report: report({}, { knockoutWinner: 'home' }), applyNow: true });
    expect((await ana.ok('GET', `/matches/${m.id}`)).winnerId).toBe(m.home.id);
    // the next round is drawn as soon as the last result is in
    c = await ana.ok('GET', `/competitions/${cup}`);
    const final = c.matches.find((x: any) => x.round === 2);
    expect([final.home.id, final.away.id]).toContain(m.home.id);
    const finalHome = (await ana.ok('GET', `/matches/${final.id}`)).homeTeam as Team;
    await ana.ok('POST', `/matches/${final.id}/report`, { report: report({ home: { players: { [finalHome.players.find((p) => p.status === 'active' && !p.missNextGame)!.id]: { td: 1 } } } }), applyNow: true });
    const done = await ana.ok('GET', `/competitions/${cup}`);
    expect(done.champion).toBe(final.home.id);
    expect(done.status).toBe('finished');
    expect((await ana.ok('POST', `/competitions/${cup}/next-round`)).champion).toBe(final.home.id);
  });

  it('lets open competitions add games between members at any time', async () => {
    const open = (await ana.ok('POST', '/competitions', { name: 'Open Play', format: 'open', rulesetId: HYBRID })).id;
    await ana.ok('POST', `/competitions/${open}/join`, { teamId: ids.anaOrcs });
    await bob.ok('POST', `/competitions/${open}/join`, { teamId: ids.bobHumans });
    refused(await ana.post('/matches', { homeTeamId: ids.anaOrcs, awayTeamId: ids.catDwarfs, competitionId: open }), 400, 'Both teams must be in');
    await ana.ok('POST', '/matches', { homeTeamId: ids.anaOrcs, awayTeamId: ids.bobHumans, competitionId: open });
    expect((await ana.ok('GET', `/competitions/${open}`)).status).toBe('active');
    await cat.ok('POST', `/competitions/${open}/join`, { teamId: ids.catDwarfs }); // still open for joining
    refused(await ana.post('/matches', { homeTeamId: ids.anaOrcs, awayTeamId: ids.bobHumans, competitionId: ids.spring }), 400, 'open competitions');
  });
});

// ================================================================== 12. friendlies

describe('12. Friendlies', () => {
  it('refuses friendlies that cannot happen', async () => {
    refused(await ana.post('/matches', { homeTeamId: ids.anaOrcs, awayTeamId: ids.anaOrcs }), 400, 'cannot play itself');
    refused(await dee.post('/matches', { homeTeamId: ids.anaOrcs, awayTeamId: ids.catDwarfs }), 403, 'must be yours');
    refused(await ana.post('/matches', { homeTeamId: ids.anaOrcs, awayTeamId: ids.bobSevens }), 400, 'same ruleset');
    refused(await ana.post('/matches', { homeTeamId: ids.anaOrcs, awayTeamId: 9999 }), 404);
  });

  it('lets a coach cancel their own unplayed friendly but not a played one', async () => {
    const f = (await dee.ok('POST', '/matches', { homeTeamId: ids.deeDwarfs, awayTeamId: ids.catDwarfs })).id;
    refused(await bob.del(`/matches/${f}`), 403);
    await dee.ok('DELETE', `/matches/${f}`);
    refused(await dee.get(`/matches/${f}`), 404);
    const played = (await ana.ok('GET', `/teams/${ids.anaSevens}`)).matches.find((m: any) => m.status === 'confirmed');
    refused(await ana.del(`/matches/${played.id}`), 400, 'Revert the result first');
  });

  it('applies results at once when one coach owns both teams', async () => {
    const f = (await ana.ok('POST', '/matches', { homeTeamId: ids.anaOrcs, awayTeamId: ids.anaSpare })).id;
    expect((await ana.ok('POST', `/matches/${f}/report`, { report: report({}) })).status).toBe('confirmed');
  });
});

// ================================================================== 13. virtual pitch

describe('13. The virtual pitch', () => {
  let match = 0;
  const bobSide = 'home' as 'home' | 'away'; // Bob creates the match as the home team
  const catSide = 'away' as 'home' | 'away';
  let injured = '';
  const act = (c: Coach, action: Record<string, unknown>, as?: string) => c.post(`/boards/${match}/action`, { action, as });
  const ok = async (c: Coach, action: Record<string, unknown>) => {
    const r = await act(c, action);
    if (r.status !== 200) throw new Error(`${c.name} ${action.type} → ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  };
  const mine = (s: any, side: string) => s.state.pieces.filter((p: any) => p.side === side);

  it('sets up a Sevens pitch for a new match', async () => {
    // first a quick friendly so Bob has a player due to miss the next game
    const warm = (await bob.ok('POST', '/matches', { homeTeamId: ids.bobHumans, awayTeamId: ids.catDwarfs })).id;
    const B = (await bob.team(ids.bobHumans)).team.players.filter((p) => p.status === 'active');
    injured = B[3].id;
    await bob.ok('POST', `/matches/${warm}/report`, { report: report({ home: { players: { [injured]: { injury: 'sh' } } } }) });
    await cat.ok('POST', `/matches/${warm}/confirm`);

    match = (await bob.ok('POST', '/matches', { homeTeamId: ids.bobHumans, awayTeamId: ids.catDwarfs })).id;
    const s = await bob.ok('GET', `/boards/${match}`);
    expect(s.state).toMatchObject({ length: 20, width: 11, half: 1, active: 'home', score: [0, 0] });
    expect(mine(s, 'home')).toHaveLength(7);
    expect(mine(s, 'away')).toHaveLength(7);
    expect(s.state.rerolls).toEqual({ home: 1, away: 1 });
    expect(s.sides).toEqual(['home']);
    expect(s.readOnly).toBe(false);
    expect(s.rules).toMatchObject({ name: 'Sevens + BB2025 progression', playersOnPitch: 7 });
    expect(s.rules.sppAwards.td).toBe(3);
    expect((await cat.ok('GET', `/boards/${match}`)).sides).toEqual(['away']);
    expect((await dee.ok('GET', `/boards/${match}`)).sides).toEqual([]); // spectators can watch
    // home pieces start in the home half, away pieces in the away half
    for (const p of mine(s, 'home')) expect(p.x).toBeLessThan(10);
    for (const p of mine(s, 'away')) expect(p.x).toBeGreaterThanOrEqual(10);
    const again = await bob.ok('GET', `/boards/${match}?v=${s.version}`);
    expect(again).toEqual({ version: s.version, unchanged: true });
    refused(await bob.get('/boards/9999'), 404);
  });

  it('starts the match only when both coaches press Start the match', async () => {
    let s = await bob.ok('GET', `/boards/${match}`);
    expect(s.needsReady).toBe(true);
    expect(s.state).toMatchObject({ started: false, ready: { home: false, away: false } });
    // before the start: set up and talk, but no dice, turns or ball
    refused(await act(bob, { type: 'roll', kind: 'd6' }), 400, 'both coaches press Start the match');
    await ok(bob, { type: 'note', text: 'Ready when you are.' });
    refused(await act(bob, { type: 'force_start' }), 400, 'Only the commissioner');
    s = await ok(bob, { type: 'ready', ready: true });
    expect(s.state.ready).toEqual({ home: true, away: false });
    expect(s.state.log.at(-1).text).toMatch(/Waiting for the away coach/);
    refused(await act(bob, { type: 'end_turn' }), 400, 'the away coach presses Start the match');
    // the fixture shows one coach is waiting
    expect((await bob.ok('GET', `/matches/${match}`)).online).toBe('waiting');
    // changing your mind, then both press it
    expect((await ok(bob, { type: 'ready', ready: false })).state.ready.home).toBe(false);
    await ok(bob, { type: 'ready', ready: true });
    s = await ok(cat, { type: 'ready', ready: true });
    expect(s.state.started).toBe(true);
    expect(s.state.log.at(-1).text).toMatch(/Both coaches are ready: the match starts/);
    refused(await act(cat, { type: 'ready', ready: true }), 400, 'already started');
    expect((await bob.ok('GET', '/dashboard')).myMatches.find((m: any) => m.id === match).online).toBe('live');
  });

  it('keeps spectators and the opponent\'s hands off your pieces', async () => {
    const s = await bob.ok('GET', `/boards/${match}`);
    const catPiece = mine(s, catSide)[0];
    const bobPiece = mine(s, bobSide)[0];
    refused(await act(dee, { type: 'roll', kind: 'd6' }), 403, 'Only the two coaches');
    // it is Bob's turn: Cat may not touch Bob's pieces, Bob may push Cat's but not reassign them
    refused(await act(cat, { type: 'move', pieceId: bobPiece.id, x: 5, y: 5 }), 400, 'on your own turn');
    refused(await act(cat, { type: 'status', pieceId: bobPiece.id, status: 'prone' }), 400, 'on your own turn');
    refused(await act(bob, { type: 'assign', pieceId: catPiece.id, playerId: null }), 400, 'your own');
    refused(await act(bob, { type: 'move', pieceId: bobPiece.id, x: 5, y: 5 }, 'away'), 403, "don't coach the away team"); // cannot pose as the other side
    refused(await act(bob, { type: 'explode' }), 400, 'Unknown action');
    refused(await bob.post(`/boards/${match}/action`, {}), 400, 'Missing action');
  });

  it('assigns only your own available players to circles', async () => {
    const s = await bob.ok('GET', `/boards/${match}`);
    const piece = mine(s, bobSide)[0];
    const dead = (await bob.team(ids.bobHumans)).team.players.find((p) => p.status === 'dead')!.id;
    refused(await act(bob, { type: 'assign', pieceId: piece.id, playerId: 'p999' }), 400, 'not on your active roster');
    refused(await act(bob, { type: 'assign', pieceId: piece.id, playerId: dead }), 400, 'not on your active roster');
    refused(await act(bob, { type: 'assign', pieceId: piece.id, playerId: injured }), 400, 'not on your active roster');
    const filled = await ok(bob, { type: 'auto_assign' });
    // Bob has 7 circles but only 5 players available (one dead, one injured): 5 get filled, 2 stay empty
    const assigned = mine(filled, bobSide).map((p: any) => p.playerId).filter(Boolean);
    expect(assigned).toHaveLength(5);
    expect(new Set(assigned).size).toBe(5);
    expect(assigned).not.toContain(injured);
    expect(assigned).not.toContain(dead);
    await ok(cat, { type: 'auto_assign' });
  });

  it('moves pieces only to free squares on the pitch, and the ball follows its carrier', async () => {
    let s = await bob.ok('GET', `/boards/${match}`);
    const [p1, p2] = mine(s, bobSide);
    const v = s.version;
    refused(await act(bob, { type: 'move', pieceId: p1.id, x: 20, y: 0 }), 400, 'off the pitch');
    refused(await act(bob, { type: 'move', pieceId: p1.id, x: -1, y: 0 }), 400, 'off the pitch');
    refused(await act(bob, { type: 'move', pieceId: p1.id, x: p2.x, y: p2.y }), 400, 'taken');
    s = await ok(bob, { type: 'move', pieceId: p1.id, x: 4, y: 5 });
    expect(s.version).toBe(v + 1);
    expect(s.state.pieces.find((p: any) => p.id === p1.id)).toMatchObject({ x: 4, y: 5 });
    refused(await act(bob, { type: 'ball', x: 99, y: 99 }), 400, 'off the pitch');
    await ok(bob, { type: 'ball', x: 4, y: 5 });
    s = await ok(bob, { type: 'carry', pieceId: p1.id });
    expect(s.state.carrier).toBe(p1.id);
    s = await ok(bob, { type: 'move', pieceId: p1.id, x: 5, y: 6 });
    expect(s.state.ball).toEqual({ x: 5, y: 6 });
    s = await ok(bob, { type: 'status', pieceId: p1.id, status: 'prone' }); // knocked down: the ball comes loose
    expect(s.state.carrier).toBeNull();
    expect(s.state.ball).toEqual({ x: 5, y: 6 });
    await ok(bob, { type: 'status', pieceId: p1.id, status: 'standing' });
    s = await ok(bob, { type: 'ball_off' });
    expect(s.state.ball).toBeNull();
  });

  it('uses the dugout boxes', async () => {
    let s = await bob.ok('GET', `/boards/${match}`);
    const p = mine(s, bobSide)[1];
    refused(await act(bob, { type: 'remove_piece', pieceId: p.id }), 400, 'Reserves before removing');
    s = await ok(bob, { type: 'dugout', pieceId: p.id, box: 'ko' });
    expect(s.state.pieces.find((x: any) => x.id === p.id)).toMatchObject({ dugout: 'ko', x: null, y: null });
    refused(await act(bob, { type: 'status', pieceId: p.id, status: 'prone' }), 400, 'on the pitch first');
    s = await ok(bob, { type: 'move', pieceId: p.id, x: 2, y: 2 });
    expect(s.state.pieces.find((x: any) => x.id === p.id)).toMatchObject({ dugout: null, x: 2, y: 2 });
    // Bob has only 5 players available (one dead, one injured): no more circles than that allows
    refused(await act(bob, { type: 'add_piece' }), 400, 'already has a circle');
    s = await ok(cat, { type: 'add_piece' });
    const extra = mine(s, catSide).at(-1);
    expect(extra.dugout).toBe('reserves');
    s = await ok(cat, { type: 'remove_piece', pieceId: extra.id });
    expect(mine(s, catSide)).toHaveLength(7);
  });

  it('tracks turns: only the active coach ends a turn, and stunned players recover', async () => {
    let s = await bob.ok('GET', `/boards/${match}`);
    const home = bobSide === 'home' ? bob : cat;
    const away = bobSide === 'home' ? cat : bob;
    refused(await act(away, { type: 'end_turn' }), 400, "isn't your turn");
    const homePiece = mine(s, 'home')[2];
    await ok(home, { type: 'status', pieceId: homePiece.id, status: 'stunned' });
    s = await ok(home, { type: 'end_turn' });
    expect(s.state.active).toBe('away');
    expect(s.state.turns).toEqual({ home: 1, away: 0 });
    // Stunned during home's own turn: down until the end of home's next turn
    expect(s.state.pieces.find((p: any) => p.id === homePiece.id).status).toBe('stunned');
    refused(await act(home, { type: 'end_turn' }), 400, "isn't your turn");
    s = await ok(away, { type: 'end_turn' });
    expect(s.state.turns).toEqual({ home: 1, away: 1 });
    s = await ok(home, { type: 'next_half' });
    expect(s.state).toMatchObject({ half: 2, turns: { home: 0, away: 0 } });
    s = await ok(home, { type: 'set_active', side: 'away' });
    expect(s.state.active).toBe('away');
  });

  it('keeps score and re-rolls one step at a time', async () => {
    refused(await act(bob, { type: 'score', side: bobSide, delta: 2 }), 400, 'one at a time');
    refused(await act(bob, { type: 'reroll', side: bobSide, delta: -3 }), 400, 'one at a time');
    let s = await ok(bob, { type: 'score', side: bobSide, delta: 1 });
    expect(s.state.score[bobSide === 'home' ? 0 : 1]).toBe(1);
    s = await ok(cat, { type: 'score', side: catSide, delta: -1 }); // never below zero
    expect(s.state.score[catSide === 'home' ? 0 : 1]).toBe(0);
    s = await ok(bob, { type: 'reroll', side: bobSide, delta: -1 });
    expect(s.state.rerolls[bobSide]).toBe(0);
    s = await ok(bob, { type: 'reroll', side: bobSide, delta: -1 });
    expect(s.state.rerolls[bobSide]).toBe(0);
  });

  it('rolls fair dice on the server and logs them for both coaches', async () => {
    refused(await act(bob, { type: 'roll', kind: 'd100' }), 400, 'Unknown dice');
    const ranges: Record<string, [number, number]> = { d3: [1, 3], d6: [1, 6], d8: [1, 8], d16: [1, 16], '2d6': [2, 12] };
    const seen = new Set<number>();
    for (const [kind, [lo, hi]] of Object.entries(ranges)) {
      for (let i = 0; i < (kind === 'd6' ? 60 : 8); i++) {
        const s = await ok(bob, { type: 'roll', kind });
        const dice = s.state.log.at(-1).dice;
        expect(dice.kind).toBe(kind);
        const value = kind === '2d6' ? Number(String(dice.results.at(-1)).replace(/\D+/g, ' ').trim().split(' ').at(-1)) : Number(dice.results[0]);
        expect(value).toBeGreaterThanOrEqual(lo);
        expect(value).toBeLessThanOrEqual(hi);
        if (kind === 'd6') seen.add(value);
      }
    }
    expect(seen.size).toBe(6); // 60 rolls: every face shows up
    const block = await ok(cat, { type: 'roll', kind: 'block', count: 3 });
    const faces = block.state.log.at(-1).dice.results;
    expect(faces).toHaveLength(3);
    for (const f of faces) expect(BLOCK_FACES as readonly string[]).toContain(f);
    const twice = await ok(cat, { type: 'roll', kind: 'd6', count: 2 });
    expect(twice.state.log.at(-1).dice.results).toHaveLength(2);
    const seenByOther = await bob.ok('GET', `/boards/${match}`);
    expect(seenByOther.state.log.at(-1)).toMatchObject({ who: 'Cat', side: catSide });
  });

  it('undoes only your own last change, and keeps the chat', async () => {
    const s0 = await bob.ok('GET', `/boards/${match}`);
    const p = mine(s0, bobSide)[0];
    const before = { x: p.x, y: p.y };
    await ok(bob, { type: 'move', pieceId: p.id, x: 1, y: 1 });
    refused(await act(cat, { type: 'undo' }), 400, 'made by your opponent');
    const s = await ok(bob, { type: 'undo' });
    expect(s.state.pieces.find((x: any) => x.id === p.id)).toMatchObject(before);
    refused(await act(bob, { type: 'note', text: '   ' }), 400, 'Write something');
    const chat = await ok(cat, { type: 'note', text: 'Good game!' });
    expect(chat.state.log.at(-1)).toMatchObject({ who: 'Cat', text: ': Good game!' });
    const ns = chat.state.log.map((l: any) => l.n);
    expect(ns).toEqual([...ns].sort((a: number, b: number) => a - b)); // in order
  });

  it('locks the pitch once the result is confirmed', async () => {
    await bob.ok('POST', `/matches/${match}/report`, { report: report({}) });
    await cat.ok('POST', `/matches/${match}/confirm`);
    const s = await bob.ok('GET', `/boards/${match}`);
    expect(s.readOnly).toBe(true);
    refused(await act(bob, { type: 'roll', kind: 'd6' }), 400, 'read-only');
  });
});

// ================================================================== 14. history

describe('14. History is kept', () => {
  it('records every step in the team log, newest first', async () => {
    const { log } = await ana.team(ids.anaOrcs);
    const kinds = log.map((l) => l.kind);
    for (const k of ['create', 'adjust', 'hire', 'buy_reroll', 'buy_staff', 'fire', 'join', 'match', 'revert', 'advance_skill', 'image']) {
      expect(kinds, `log should contain "${k}"`).toContain(k);
    }
    expect(kinds.at(-1)).toBe('create');
    expect(log.filter((l) => l.kind === 'match').length).toBeGreaterThanOrEqual(4);
  });

  it('keeps career totals equal to the sum of the confirmed reports', async () => {
    const { team, matches } = await ana.team(ids.anaOrcs);
    const totals = new Map<string, { td: number; games: number }>();
    for (const m of matches.filter((x) => x.status === 'confirmed')) {
      const full = await ana.ok('GET', `/matches/${m.id}`);
      const side = full.home.id === ids.anaOrcs ? 'home' : 'away';
      const t: Team = side === 'home' ? full.homeTeam : full.awayTeam;
      for (const [id, line] of Object.entries(full.report[side].players as Lines)) {
        const cur = totals.get(id) ?? { td: 0, games: 0 };
        cur.td += Number(line.td ?? 0);
        totals.set(id, cur);
      }
      expect(t.name).toBe(team.name);
    }
    for (const p of team.players) expect(p.career.td, p.name).toBe(totals.get(p.id)?.td ?? 0);
    expect(team.record.w + team.record.d + team.record.l).toBe(matches.filter((x) => x.status === 'confirmed').length);
  });

  it('includes everything in the commissioner\'s backup', async () => {
    const r = await ana.call('GET', '/admin/backup');
    expect(r.headers.get('content-disposition')).toMatch(/attachment; filename="sevens-league-\d{4}-\d{2}-\d{2}\.json"/);
    for (const t of ['settings', 'rulesets', 'coaches', 'teams', 'team_log', 'competitions', 'competition_teams', 'matches']) expect(r.data[t]?.length, t).toBeGreaterThan(0);
    expect(JSON.stringify(r.data.coaches)).not.toContain('pin_hash');
  });

  it('survives a server restart: logins, teams, results and the pitch are all still there', async () => {
    const team = await bob.ok('GET', `/teams/${ids.anaOrcs}`);
    const comp = await bob.ok('GET', `/competitions/${ids.spring}`);
    const boards = (await bob.ok('GET', `/teams/${ids.bobHumans}`)).matches.map((m: any) => m.id);
    const board = await bob.ok('GET', `/boards/${boards[0]}`);
    await srv.stop();
    await srv.start();
    expect(await bob.ok('GET', `/teams/${ids.anaOrcs}`)).toEqual({ ...team, canEdit: false });
    expect(await bob.ok('GET', `/competitions/${ids.spring}`)).toEqual(comp);
    expect({ ...(await bob.ok('GET', `/boards/${boards[0]}`)), now: 0 }).toEqual({ ...board, now: 0 });
    expect((await ana.ok('GET', '/settings')).leagueName).toBe('Acceptance League');
    const dash = await ana.ok('GET', '/dashboard');
    expect(dash.recent.length).toBeGreaterThan(0);
    expect(dash.myTeams.map((t: any) => t.name)).toContain('Ana Orcs');
  });
});

// ================================================================== 15. retiring

describe('15. Retiring a team', () => {
  it('freezes a retired team and keeps it out of new games', async () => {
    const signup = (await ana.ok('POST', '/competitions', { name: 'Autumn League', format: 'league', rulesetId: HYBRID })).id;
    await ana.ok('POST', `/competitions/${signup}/join`, { teamId: ids.anaSpare });
    refused(await bob.act(ids.anaSpare, { type: 'retire_team' }), 403);
    await ana.ok('POST', `/teams/${ids.anaSpare}/action`, { type: 'retire_team' });
    expect((await ana.team(ids.anaSpare)).summary.status).toBe('retired');
    expect((await ana.ok('GET', `/competitions/${signup}`)).teams).toHaveLength(0); // left sign-ups automatically
    refused(await ana.act(ids.anaSpare, { type: 'hire', positionId: lineman('human') }), 400, 'retired');
    refused(await ana.post(`/competitions/${signup}/join`, { teamId: ids.anaSpare }), 400, 'Only active teams');
    refused(await ana.post('/matches', { homeTeamId: ids.anaSpare, awayTeamId: ids.anaOrcs }), 400, 'must be active');
    // its history is still there
    expect((await ana.team(ids.anaSpare)).matches.length).toBeGreaterThan(0);
  });
});
