/** Coaches flag rules problems on the virtual pitch; the commissioner sees them with a copy of the board. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Coach, HYBRID, lineman, refused, teamBody, TestServer, startMatch, times } from './helpers.ts';

describe('reporting a rules problem from the pitch', () => {
  const srv = new TestServer();
  let ana: Coach; // commissioner
  let bob: Coach;
  let match = 0;
  let practice = 0;

  beforeAll(async () => {
    await srv.start();
    ana = new Coach(srv, 'Ana', '1111');
    bob = new Coach(srv, 'Bob', '2222');
    await ana.register(); await bob.register();
    const a = (await ana.ok('POST', '/teams', teamBody('Ana Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    const b = (await bob.ok('POST', '/teams', teamBody('Bob Humans', 'human', HYBRID, times(7, lineman('human'))))).id;
    match = (await bob.ok('POST', '/matches', { homeTeamId: b, awayTeamId: a })).id;
    practice = (await bob.ok('POST', '/practice', { homeTeamId: b, awayTeamId: a })).id;
  });
  afterAll(() => srv.dispose());

  it('saves the note, the roll flagged and a copy of the pitch', async () => {
    await bob.ok('POST', `/boards/${match}/action`, { action: { type: 'auto_assign' } });
    await startMatch(bob, ana, match);
    const rolled = await bob.ok('POST', `/boards/${match}/action`, { action: { type: 'weather' } });
    const n = rolled.state.log[rolled.state.log.length - 1].n;
    refused(await bob.post(`/boards/${match}/report`, { message: '  ' }), 400, 'what the pitch got wrong');
    await bob.ok('POST', `/boards/${match}/report`, { message: 'The weather table is wrong for 7.', logN: n });
    await bob.ok('POST', `/practice/${practice}/report`, { message: 'Block dice wrong with Horns.' });
    refused(await bob.post('/boards/9999/report', { message: 'x' }), 404);
    refused(await bob.post('/practice/9999/report', { message: 'x' }), 404);
  });

  it('shows the commissioner the reports, open first, to copy, fix or delete', async () => {
    refused(await bob.get('/rules-reports'), 403);
    const list = await ana.ok('GET', '/rules-reports');
    expect(list).toHaveLength(2);
    const onMatch = list.find((r: { matchId: number | null }) => r.matchId === match);
    expect(onMatch).toMatchObject({ coachName: 'Bob', teams: 'Bob Humans vs Ana Orcs', status: 'open', message: 'The weather table is wrong for 7.' });
    expect(onMatch.line).toMatch(/rolled the weather/);
    expect(onMatch.snapshot.state.pieces.length).toBeGreaterThan(0);
    expect(Object.values(onMatch.snapshot.profiles)[0]).toMatchObject({ name: expect.stringMatching(/^#\d+ /), av: expect.any(Number) });
    expect(onMatch.snapshot.rules.playersOnPitch).toBe(7);
    const onPractice = list.find((r: { practiceId: number | null }) => r.practiceId === practice);
    expect(onPractice.line).toBeNull();
    await ana.ok('PUT', `/rules-reports/${onMatch.id}`, { status: 'fixed' });
    const after = await ana.ok('GET', '/rules-reports');
    expect(after[0].id).toBe(onPractice.id);
    expect(after[1].status).toBe('fixed');
    refused(await ana.put('/rules-reports/9999', { status: 'fixed' }), 404);
    await ana.ok('DELETE', `/rules-reports/${onPractice.id}`);
    expect(await ana.ok('GET', '/rules-reports')).toHaveLength(1);
  });
});
