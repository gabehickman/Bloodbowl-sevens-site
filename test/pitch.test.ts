/**
 * Virtual pitch tools over the API: Star Player Points credited on the pitch reach the match page
 * (the report still has to be submitted and confirmed), the turn clock, and practice pitches where
 * one coach plays both sides.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Coach, HYBRID, TestServer, lineman, refused, teamBody, startMatch, times } from './helpers.ts';

describe('virtual pitch tools', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234'); // commissioner
  const bob = new Coach(srv, 'Bob', '5678');
  const cat = new Coach(srv, 'Cat', '9012');
  const team: Record<string, number> = {};
  let match = 0;
  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob, cat]) {
      await c.register();
      team[c.name] = (await c.ok('POST', '/teams', teamBody(`${c.name} Orcs`, 'orc', HYBRID, times(7, lineman('orc'))))).id;
    }
    match = (await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Cat })).id;
  });
  afterAll(() => srv.dispose());
  const act = (c: Coach, action: Record<string, unknown>, as?: string) => c.ok('POST', `/boards/${match}/action`, { action, as });

  it('has nothing to report until the pitch is used', async () => {
    expect((await bob.ok('GET', `/matches/${match}`)).pitch).toBeNull();
    await bob.ok('GET', `/boards/${match}`); // creates the board
    expect((await bob.ok('GET', `/matches/${match}`)).pitch).toBeNull();
  });

  it('sends Star Player Points credited on the pitch to the match page', async () => {
    await startMatch(bob, cat, match);
    await act(bob, { type: 'auto_assign' });
    await act(cat, { type: 'auto_assign' });
    const s = await bob.ok('GET', `/boards/${match}`);
    const home = s.state.pieces.filter((p: any) => p.side === 'home');
    const away = s.state.pieces.filter((p: any) => p.side === 'away');
    // each entry waits for the other coach: until then it counts for nothing, and a touchdown stops play
    const pendingId = async () => (await bob.ok('GET', `/boards/${match}`)).state.events.find((e: any) => e.pending).id as number;
    const first = await act(bob, { type: 'award', pieceId: home[0].id, kind: 'td' });
    expect(first.state.score).toEqual([0, 0]);
    expect(first.state.events[0]).toMatchObject({ kind: 'td', pending: true });
    expect((await cat.ok('GET', `/matches/${match}`)).pitch).toBeNull();
    refused(await bob.post(`/boards/${match}/action`, { action: { type: 'roll', kind: 'd6' } }), 400, 'waiting for the away coach to confirm');
    refused(await bob.post(`/boards/${match}/action`, { action: { type: 'confirm_award', eventId: await pendingId() } }), 400, 'away coach confirms it');
    const scored = await act(cat, { type: 'confirm_award', eventId: await pendingId() });
    expect(scored.state.score).toEqual([1, 0]);
    expect(scored.state.setup).toEqual({ kicking: 'home' });
    expect(scored.state.active).toBe('away');
    expect(scored.state.log.at(-1).text).toMatch(/confirmed the Touchdown .* New drive/);
    // a second touchdown, a kill and a completion, each confirmed by the other coach
    await act(bob, { type: 'award', pieceId: home[0].id, kind: 'td' });
    await act(cat, { type: 'confirm_award', eventId: await pendingId() });
    await act(bob, { type: 'award', pieceId: home[1].id, kind: 'kill' });
    await act(cat, { type: 'confirm_award', eventId: await pendingId() });
    await act(cat, { type: 'award', pieceId: away[2].id, kind: 'cmp' });
    await act(bob, { type: 'confirm_award', eventId: await pendingId() });
    // turned down: the entry goes
    await act(cat, { type: 'award', pieceId: away[2].id, kind: 'int' });
    const no = await act(bob, { type: 'reject_award', eventId: await pendingId() });
    expect(no.state.events.some((e: any) => e.kind === 'int')).toBe(false);
    expect(no.state.log.at(-1).text).toMatch(/didn't happen/);
    // the kick-off ends the set-up
    expect((await act(bob, { type: 'kickoff' })).state.setup).toBeNull();
    const m = await cat.ok('GET', `/matches/${match}`);
    expect(m.pitch.score).toEqual([2, 0]);
    expect(m.pitch.events).toBe(4);
    expect(m.pitch.players.home[home[0].playerId]).toMatchObject({ td: 2 });
    expect(m.pitch.players.home[home[1].playerId]).toMatchObject({ cas: 1, kills: 1 });
    expect(m.pitch.players.away[away[2].playerId]).toMatchObject({ cmp: 1 });
    // Bob cannot credit Cat's players
    refused(await bob.post(`/boards/${match}/action`, { action: { type: 'award', pieceId: away[0].id, kind: 'td' } }), 400, 'your own');
  });

  it('ends a turn when a forced turn clock runs out', async () => {
    const before = (await bob.ok('GET', `/boards/${match}`)).state.active;
    await act(bob, { type: 'timer', seconds: 1, force: true });
    await act(bob, { type: 'timer_start' });
    await new Promise((r) => setTimeout(r, 1100));
    const s = await cat.ok('GET', `/boards/${match}`);
    expect(s.state.active).toBe(before === 'home' ? 'away' : 'home');
    expect(s.state.log.at(-1)).toMatchObject({ who: 'Turn clock' });
    expect(typeof s.now).toBe('string');
    // a finished match leaves the clock alone
    await act(cat, { type: 'timer', seconds: 0, force: false });
  });

  it('lets a coach play both sides of a practice pitch, recording nothing', async () => {
    refused(await bob.post('/practice', { homeTeamId: team.Bob, awayTeamId: 9999 }), 400, 'Pick two teams');
    const { id } = await bob.ok('POST', '/practice', { homeTeamId: team.Bob, awayTeamId: team.Ana });
    const list = await bob.ok('GET', '/practice');
    expect(list).toMatchObject([{ id, home: { id: team.Bob, name: 'Bob Orcs' }, away: { id: team.Ana, name: 'Ana Orcs' } }]);
    expect(await cat.ok('GET', '/practice')).toEqual([]);
    const s = await bob.ok('GET', `/practice/${id}`);
    expect(s).toMatchObject({ sides: ['home', 'away'], practice: { id }, match: null, readOnly: false });
    expect(s.state.pieces).toHaveLength(14);
    // Bob plays both teams, including the other coach's
    const p = (as: string, action: Record<string, unknown>) => bob.ok('POST', `/practice/${id}/action`, { action, as });
    await p('home', { type: 'auto_assign' });
    const done = await p('away', { type: 'auto_assign' });
    expect(done.state.pieces.every((x: any) => x.playerId)).toBe(true);
    const ballCarrier = done.state.pieces.find((x: any) => x.side === 'away');
    await p('away', { type: 'award', pieceId: ballCarrier.id, kind: 'td' });
    const again = await bob.ok('GET', `/practice/${id}?v=${(await bob.ok('GET', `/practice/${id}`)).version}`);
    expect(again.unchanged).toBe(true);
    // others may watch but not play; nothing reaches the teams
    expect((await cat.ok('GET', `/practice/${id}`)).sides).toEqual([]);
    refused(await cat.post(`/practice/${id}/action`, { action: { type: 'roll', kind: 'd6' } }), 403, 'set up this practice pitch');
    expect((await ana.ok('GET', `/practice/${id}`)).sides).toEqual(['home', 'away']); // the commissioner can step in
    expect((await ana.team(team.Ana)).team.players.every((x: any) => !x.spp && !x.career?.td)).toBe(true);
    // missing pitches, and deleting
    refused(await bob.get('/practice/9999'), 404);
    refused(await bob.post('/practice/9999/action', { action: { type: 'roll', kind: 'd6' } }), 404);
    refused(await bob.del('/practice/9999'), 404);
    refused(await cat.del(`/practice/${id}`), 403, 'Only the coach');
    await bob.ok('DELETE', `/practice/${id}`);
    expect(await bob.ok('GET', '/practice')).toEqual([]);
  });
});
