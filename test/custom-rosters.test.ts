/**
 * Home-brew and mixed team types: designed by a coach, approved by the commissioner, then built,
 * played and protected from changes once teams use them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRoster } from '../src/shared/rules.ts';
import { cleanCustomRoster, customRosterErrors, originsOf } from '../src/shared/customRoster.ts';
import { nameStyle } from '../src/shared/names.ts';
import { Coach, HYBRID, refused, teamBody, TestServer, times } from './helpers.ts';

const srv = new TestServer();
beforeAll(() => srv.start());
afterAll(() => srv.dispose());
const boss = new Coach(srv, 'Boss', '1234');
const kim = new Coach(srv, 'Kim', '2222');

const copy = (rosterId: string, name: string, extra: Record<string, unknown> = {}) => {
  const p = getRoster(rosterId)!.positions.find((x) => x.name === name)!;
  return { ...p, origin: rosterId, ...extra };
};
/** A mixed team: Orc linemen, a Human blitzer and catcher, a Dwarf runner. */
const mixed = (name = 'Border Raiders') => ({
  name, rerollCost: 60_000, apothecary: true, specialRules: ['Team Captain'], leagues: ['Badlands Brawl'],
  positions: [copy('orc', 'Orc Lineman'), copy('human', 'Human Blitzer'), copy('human', 'Human Catcher'), copy('dwarf', 'Dwarf Runner')],
});

describe('designing a team type', () => {
  it('checks every field of a design', () => {
    expect(customRosterErrors(cleanCustomRoster(mixed(), 'custom-x'))).toEqual([]);
    const bad = cleanCustomRoster({
      name: 'Orc', rerollCost: 7_000, bigGuyLimit: 9,
      positions: [
        { name: 'Thing', max: 0, cost: 1_234, ma: 0, st: 9, ag: 7, pa: 9, av: 2, skills: ['Flying Kick'], primary: [], secondary: ['Q'] },
        { name: 'Thing', max: 3, cost: 50_000, ma: 6, st: 3, ag: 3, pa: null, av: 9, skills: [], primary: ['G'], secondary: ['G'] },
      ],
    }, 'custom-y');
    const errors = customRosterErrors(bad).join(' | ');
    for (const part of ['name of an official team', 'between 10,000 and 200,000', 'Big Guy limit', '1 to 16 of a position', 'steps of 5,000', 'MA must', 'ST must', 'AG must', 'PA must', 'AV must',
      'unknown skills or traits: Flying Kick', 'at least one primary', 'unknown skill categories: Q', 'two positions have this name', 'both primary and secondary', 'as Lineman', 'at least 11 players']) {
      expect(errors).toContain(part);
    }
    expect(customRosterErrors(cleanCustomRoster({}, 'custom-z')).join(' ')).toContain('Give the team type a name');
    expect(customRosterErrors(cleanCustomRoster({ name: 'Empty' }, 'custom-z'))).toContain('Add at least one position.');
    expect(cleanCustomRoster({ name: 'Untitled', positions: [{}] }, 'custom-z').positions[0].name).toBe('');
    expect(customRosterErrors(cleanCustomRoster({ name: 'P', positions: [{ name: '', primary: ['G'] }] }, 'c')).join(' ')).toContain('Position 1: give it a name');
    // Big Guys keep their keyword, and the copied positions remember their team
    const r = cleanCustomRoster({ ...mixed(), positions: [...mixed().positions, { ...copy('orc', 'Troll'), keywords: [] , bigGuy: true }] }, 'custom-q');
    expect(r.positions.at(-1)!.keywords).toContain('Big Guy');
    expect(originsOf(r)).toEqual(['Orc', 'Human', 'Dwarf']);
    expect(r.leagues).toEqual(['Badlands Brawl']);
    expect(cleanCustomRoster({ name: 'X' }, 'c').leagues).toEqual(['Home-brew']);
  });
});

describe('submitting, approving and building', () => {
  let id = '';
  let teamId = 0;
  it('sends a coach\'s design to the commissioner, who approves it', async () => {
    await boss.register();
    await kim.register();
    refused(await kim.post('/custom-rosters', { roster: { name: '' } }), 400, 'Give the team type a name');
    const r = await kim.ok('POST', '/custom-rosters', { roster: mixed() });
    expect(r.status).toBe('pending');
    id = r.id;
    // a design waiting for approval cannot be built yet, and other coaches do not see it
    const lineman = `${id}--p1`;
    refused(await kim.post('/teams', { ...teamBody('Too Soon', 'orc', HYBRID, []), rosterId: id, players: times(7, lineman).map((positionId) => ({ positionId })), veteranIndex: 0 }), 400);
    const other = new Coach(srv, 'Lee', '3333');
    await other.register();
    expect((await other.ok('GET', '/custom-rosters')).map((x: any) => x.id)).not.toContain(id);
    expect((await boss.ok('GET', '/custom-rosters')).find((x: any) => x.id === id).custom).toMatchObject({ status: 'pending', ownerName: 'Kim' });

    refused(await kim.post(`/custom-rosters/${id.slice(7)}/review`, { approve: true }), 403);
    await boss.ok('POST', `/custom-rosters/${id.slice(7)}/review`, { approve: false, note: 'Too many blitzers' });
    expect((await kim.ok('GET', '/custom-rosters')).find((x: any) => x.id === id).custom).toMatchObject({ status: 'rejected', reviewNote: 'Too many blitzers' });
    // changing it sends it back for approval
    const again = await kim.ok('PUT', `/custom-rosters/${id.slice(7)}`, { roster: mixed('Border Reavers') });
    expect(again.status).toBe('pending');
    await boss.ok('POST', `/custom-rosters/${id.slice(7)}/review`, { approve: true });
    expect((await other.ok('GET', '/custom-rosters')).find((x: any) => x.id === id)).toMatchObject({ name: 'Border Reavers', inUse: false });
  });

  it('builds a team from it under the ruleset\'s limits, with names from each position\'s own team', async () => {
    const [line, blitzer, catcher] = [1, 2, 3].map((n) => `${id}--p${n}`);
    teamId = (await kim.ok('POST', '/teams', teamBody('Reavers XI', id, HYBRID, [blitzer, catcher, ...times(5, line)]))).id;
    const { team, value } = await kim.team(teamId);
    expect(team.rosterId).toBe(id);
    expect(team.players).toHaveLength(7);
    expect(value.tv).toBeGreaterThan(0);
    expect(nameStyle(id, 'Orc Lineman')).toBe('orc');
    expect(nameStyle(id, 'Human Blitzer')).toBe('human');
    // the Sevens limits still apply: at most 4 non-Linemen
    refused(await kim.post('/teams', teamBody('Too Fancy', id, HYBRID, [blitzer, blitzer, catcher, catcher, `${id}--p4`, line, line])), 400);
  });

  it('keeps a team type that teams use from changing or disappearing', async () => {
    const n = id.slice(7);
    refused(await kim.put(`/custom-rosters/${n}`, { roster: mixed('Renamed') }), 400, 'can no longer change');
    refused(await kim.del(`/custom-rosters/${n}`), 400, 'cannot be deleted');
    refused(await boss.post(`/custom-rosters/${n}/review`, { approve: false }), 400, 'stays approved');
    expect((await kim.ok('GET', '/custom-rosters')).find((x: any) => x.id === id).inUse).toBe(true);
  });

  it('lets the commissioner\'s own designs through at once, and only the designer or commissioner change one', async () => {
    const mine = await boss.ok('POST', '/custom-rosters', { roster: mixed('Commish Select') });
    expect(mine.status).toBe('approved');
    const n = mine.id.slice(7);
    refused(await kim.put(`/custom-rosters/${n}`, { roster: mixed('Stolen') }), 403);
    refused(await kim.del(`/custom-rosters/${n}`), 403);
    refused(await boss.put(`/custom-rosters/${n}`, { roster: { name: 'Bad' } }), 400, 'Add at least one position');
    expect((await boss.ok('PUT', `/custom-rosters/${n}`, { roster: mixed('Commish Choice') })).status).toBe('approved');
    await boss.ok('DELETE', `/custom-rosters/${n}`);
    for (const call of [boss.put('/custom-rosters/999', { roster: mixed() }), boss.post('/custom-rosters/999/review', { approve: true }), boss.del('/custom-rosters/999')]) refused(await call, 404);
    expect(getRoster(mine.id)).toBeUndefined();
  });
});
