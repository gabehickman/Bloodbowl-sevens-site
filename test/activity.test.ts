/**
 * The competition activity log: every coach can see each change to the rosters of the teams in a
 * competition, from the moment each team joined until the competition finished. And anyone can
 * open another coach's team, but only its coach and the commissioner can change it.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Coach, HYBRID, TestServer, lineman, refused, report, teamBody, times } from './helpers.ts';

type Entry = { id: number; teamId: number; teamName: string; rosterId: string; kind: string; text: string; at: string; by: string | null };

describe('competition activity and viewing other teams', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234'); // commissioner
  const bob = new Coach(srv, 'Bob', '5678');
  const cat = new Coach(srv, 'Cat', '9012');
  const team: Record<string, number> = {};
  let league = 0;
  let other = 0;
  const activity = async (who: Coach, query = '') => (await who.ok('GET', `/competitions/${league}/activity${query}`)) as { entries: Entry[]; more: boolean };
  /** Move a team's log back in time, so it predates anything that happens next. */
  const age = (teamId: number) => srv.db.prepare(`UPDATE team_log SET at = datetime(at, '-1 day') WHERE team_id = ?`).run(teamId);

  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob, cat]) {
      await c.register();
      team[c.name] = (await c.ok('POST', '/teams', teamBody(`${c.name} Orcs`, 'orc', HYBRID, times(7, lineman('orc'))))).id;
      age(team[c.name]);
    }
    league = (await ana.ok('POST', '/competitions', { name: 'Winter League', format: 'league', rulesetId: HYBRID })).id;
    other = (await ana.ok('POST', '/competitions', { name: 'Side Cup', format: 'league', rulesetId: HYBRID })).id;
    srv.db.prepare(`UPDATE competition_teams SET joined_at = datetime('now', '-1 hour')`).run();
  });
  afterAll(() => srv.dispose());

  it('starts with the teams joining, not what they did before', async () => {
    await ana.ok('POST', `/competitions/${league}/join`, { teamId: team.Ana });
    await bob.ok('POST', `/competitions/${league}/join`, { teamId: team.Bob });
    await cat.ok('POST', `/competitions/${other}/join`, { teamId: team.Cat }); // not in this one
    const { entries, more } = await activity(cat); // Cat can read it without a team in it
    expect(more).toBe(false);
    expect(entries.map((e) => [e.teamName, e.kind, e.by])).toEqual([
      ['Bob Orcs', 'join', 'Bob'],
      ['Ana Orcs', 'join', 'Ana'],
    ]);
    expect(entries[0]).toMatchObject({ teamId: team.Bob, rosterId: 'orc', text: 'Joined competition "Winter League".' });
    refused(await cat.get('/competitions/9999/activity'), 404, 'Competition not found');
  });

  it('lists roster changes newest first, with who made them, renames included', async () => {
    const bobTeam = (await bob.team(team.Bob)).team;
    const p = bobTeam.players[0];
    await bob.ok('POST', `/teams/${team.Bob}/action`, { type: 'rename_player', playerId: p.id, name: 'Gutrot' });
    await bob.ok('POST', `/teams/${team.Bob}/action`, { type: 'buy_reroll' });
    await bob.ok('POST', `/teams/${team.Bob}/action`, { type: 'rename_player', playerId: p.id, name: 'Gutrot' }); // no change: not logged
    await cat.ok('POST', `/teams/${team.Cat}/action`, { type: 'buy_reroll' }); // in the other competition only
    const { entries } = await activity(ana);
    expect(entries.map((e) => e.kind)).toEqual(['buy_reroll', 'rename_player', 'join', 'join']);
    expect(entries[1].text).toBe(`#${p.number} ${p.name} is now #${p.number} Gutrot.`);
    expect(entries[0]).toMatchObject({ teamName: 'Bob Orcs', by: 'Bob' });
    expect((await activity(ana)).entries.every((e) => e.teamId !== team.Cat)).toBe(true);
    // the other competition has Cat's re-roll
    const side = (await ana.ok('GET', `/competitions/${other}/activity`)) as { entries: Entry[] };
    expect(side.entries.map((e) => e.kind)).toEqual(['buy_reroll', 'join']);
  });

  it('shows a commissioner change to another coach\'s team under the commissioner\'s name', async () => {
    await ana.ok('POST', `/teams/${team.Bob}/action`, { type: 'adjust', treasury: 10000, reason: 'Late fee refund' });
    const e = (await activity(bob)).entries[0];
    expect(e).toMatchObject({ kind: 'adjust', by: 'Ana', teamName: 'Bob Orcs' });
    expect(e.text).toContain('Late fee refund');
  });

  it('includes results, and pages back with before and limit', async () => {
    await ana.ok('POST', `/competitions/${league}/start`);
    const m = ((await ana.ok('GET', `/competitions/${league}`)).matches as any[])[0];
    const side = m.home.id === team.Bob ? 'home' : 'away';
    const scorer = (await bob.team(team.Bob)).team.players[0].id;
    await bob.ok('POST', `/matches/${m.id}/report`, { report: report({ [side]: { players: { [scorer]: { td: 1 } } } }) });
    await ana.ok('POST', `/matches/${m.id}/confirm`);
    const all = (await activity(cat)).entries;
    expect(all.filter((e) => e.kind === 'match')).toHaveLength(2); // both teams' rosters changed
    const first = await activity(cat, '?limit=2');
    expect(first.entries).toEqual(all.slice(0, 2));
    expect(first.more).toBe(true);
    const next = await activity(cat, `?limit=2&before=${first.entries[1].id}`);
    expect(next.entries).toEqual(all.slice(2, 4));
    const rest = await activity(cat, `?limit=500&before=${first.entries[1].id}`);
    expect(rest.entries).toEqual(all.slice(2));
    expect(rest.more).toBe(false);
    expect((await activity(cat, '?limit=nonsense')).entries).toEqual(all); // a bad limit falls back to the default
  });

  it('stops at the moment the competition finished', async () => {
    const before = (await activity(cat)).entries;
    await ana.ok('POST', `/competitions/${league}/finish`);
    srv.db.prepare(`UPDATE competitions SET finished_at = datetime('now', '-1 minute') WHERE id = ?`).run(league);
    await bob.ok('POST', `/teams/${team.Bob}/action`, { type: 'rename_team', name: 'Bob Orcs II' });
    const after = (await activity(cat)).entries;
    expect(after.map((e) => e.id)).toEqual(before.map((e) => e.id).filter((id) => after.some((a) => a.id === id)));
    expect(after.some((e) => e.kind === 'rename_team')).toBe(false);
  });

  it('lets any coach open another coach\'s team to read, but not change it', async () => {
    const seen = await cat.team(team.Bob);
    expect(seen.canEdit).toBe(false);
    expect(seen.team.players.length).toBeGreaterThan(0);
    expect(seen.log.length).toBeGreaterThan(0);
    refused(await cat.act(team.Bob, { type: 'buy_reroll' }), 403, 'Not your team');
    refused(await cat.act(team.Bob, { type: 'rename_team', name: 'Cat was here' }), 403, 'Not your team');
    expect((await ana.team(team.Bob)).canEdit).toBe(true); // the commissioner can
    expect((await bob.team(team.Bob)).canEdit).toBe(true);
  });
});
