/**
 * Season tools: play-by dates shown on fixtures, and the league history page
 * (champions, all-time records, career leaders, record games and the fallen).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Coach, HYBRID, TestServer, lineman, report, teamBody, times } from './helpers.ts';

describe('play-by dates and league history', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234'); // commissioner
  const bob = new Coach(srv, 'Bob', '5678');
  const team: Record<string, number> = {};
  let cup = 0;
  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob]) {
      await c.register();
      team[c.name] = (await c.ok('POST', '/teams', teamBody(`${c.name} Orcs`, 'orc', HYBRID, times(7, lineman('orc'))))).id;
    }
  });
  afterAll(() => srv.dispose());

  it('starts with an empty history', async () => {
    const h = await bob.ok('GET', '/history');
    expect(h).toMatchObject({ champions: [], teams: [], coaches: [], fallen: [], totals: { matches: 0, touchdowns: 0, casualties: 0, deaths: 0 } });
  });

  it('shows a round\'s play-by date on its fixtures, and only the commissioner sets it', async () => {
    cup = (await ana.ok('POST', '/competitions', { name: 'Cup', format: 'knockout', rulesetId: HYBRID, settings: { requireConfirmation: false } })).id;
    for (const c of [ana, bob]) await c.ok('POST', `/competitions/${cup}/join`, { teamId: team[c.name] });
    await ana.ok('POST', `/competitions/${cup}/start`, { shuffle: false });
    expect((await bob.put(`/competitions/${cup}`, { settings: { deadlines: { 1: '2027-01-10' } } })).status).toBe(403);
    await ana.ok('PUT', `/competitions/${cup}`, { settings: { deadlines: { 1: '2027-01-10' } } });
    const c = await bob.ok('GET', `/competitions/${cup}`);
    expect(c.settings.deadlines).toEqual({ 1: '2027-01-10' });
    expect(c.matches[0].playBy).toBe('2027-01-10');
    expect((await bob.ok('GET', '/dashboard')).myMatches[0].playBy).toBe('2027-01-10');
    // Clearing it
    await ana.ok('PUT', `/competitions/${cup}`, { settings: { deadlines: {} } });
    expect((await bob.ok('GET', `/competitions/${cup}`)).matches[0].playBy).toBeNull();
  });

  it('records the champion, the records and the fallen', async () => {
    const [m] = (await ana.ok('GET', `/competitions/${cup}`)).matches;
    const anaP = (await ana.team(team.Ana)).team.players;
    const bobP = (await bob.team(team.Bob)).team.players;
    await ana.ok('POST', `/matches/${m.id}/report`, {
      report: report({
        home: { players: { [anaP[0].id]: { td: 3, cas: 1, kills: 1, mvp: true } } },
        away: { players: { [bobP[0].id]: { td: 1 }, [bobP[1].id]: { injury: 'dead' } } },
      }),
    });
    await ana.ok('POST', `/competitions/${cup}/next-round`);
    // and a friendly afterwards, a draw
    const f = (await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Ana })).id;
    await bob.ok('POST', `/matches/${f}/report`, { report: report({}) });
    await ana.ok('POST', `/matches/${f}/confirm`);

    const h = await bob.ok('GET', '/history');
    expect(h.champions).toHaveLength(1);
    expect(h.champions[0]).toMatchObject({ name: 'Cup', format: 'knockout', champion: { id: team.Ana, name: 'Ana Orcs', coachName: 'Ana' } });
    expect(h.totals).toEqual({ matches: 2, touchdowns: 4, casualties: 1, deaths: 1 });
    expect(h.teams.map((t: { name: string }) => t.name)).toEqual(['Ana Orcs', 'Bob Orcs']);
    expect(h.teams[0]).toMatchObject({ played: 2, won: 1, drawn: 1, lost: 0, tdFor: 3, tdAgainst: 1, casFor: 1, titles: 1 });
    expect(h.coaches[1]).toMatchObject({ coachName: 'Bob', played: 2, won: 0, drawn: 1, lost: 1, teams: 1, titles: 0 });
    expect(h.players.td[0]).toMatchObject({ name: anaP[0].name, td: 3, teamName: 'Ana Orcs' });
    expect(h.players.kills[0]).toMatchObject({ kills: 1 });
    expect(h.players.mvp[0].mvp).toBe(1);
    expect(h.games.biggestWin[0]).toMatchObject({ id: m.id, score: [3, 1] });
    expect(h.games.mostTouchdowns[0].id).toBe(m.id);
    expect(h.games.mostCasualties).toHaveLength(1);
    expect(h.fallen).toEqual([expect.objectContaining({ teamId: team.Bob, name: bobP[1].name, matchId: m.id, opponent: 'Ana Orcs' })]);
    expect(h.fallen[0].position).toMatch(/Orc/);
  });

  it('counts a knockout draw for the team that went through, and a league finished early has no champion', async () => {
    const ko = (await ana.ok('POST', '/competitions', { name: 'Shoot-out Cup', format: 'knockout', rulesetId: HYBRID, settings: { requireConfirmation: false } })).id;
    for (const c of [ana, bob]) await c.ok('POST', `/competitions/${ko}/join`, { teamId: team[c.name] });
    await ana.ok('POST', `/competitions/${ko}/start`, { shuffle: false });
    const [m] = (await ana.ok('GET', `/competitions/${ko}`)).matches;
    const bobP = (await bob.team(team.Bob)).team.players.filter((p: { status: string; missNextGame: boolean }) => p.status === 'active' && !p.missNextGame);
    const awaySide = m.away.id === team.Bob ? 'away' : 'home';
    await ana.ok('POST', `/matches/${m.id}/report`, {
      report: report({ [awaySide]: { players: { [bobP[0].id]: { injury: 'dead' } } } }, { knockoutWinner: awaySide }),
    });
    await ana.ok('POST', `/competitions/${ko}/next-round`);
    const early = (await ana.ok('POST', '/competitions', { name: 'Abandoned', format: 'league', rulesetId: HYBRID })).id;
    await ana.ok('POST', `/competitions/${early}/finish`);

    const h = await bob.ok('GET', '/history');
    expect(h.champions[0]).toMatchObject({ name: 'Abandoned', champion: null, finishedOn: null });
    expect(h.champions[1]).toMatchObject({ name: 'Shoot-out Cup', champion: { id: team.Bob } });
    const bobRec = h.teams.find((t: { id: number }) => t.id === team.Bob);
    expect(bobRec).toMatchObject({ played: 3, won: 1, drawn: 1, lost: 1, titles: 1 });
    expect(h.fallen).toHaveLength(2);
    expect(h.fallen[0].name).toBe(bobP[0].name); // newest first
  });
});
