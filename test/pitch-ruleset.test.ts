/**
 * The pitch follows the match's ruleset over the API: its size, turns and tables come from the ruleset
 * the match uses (the competition's, or the home team's for a friendly), a practice pitch can pick one,
 * and a pitch whose size no longer matches is rebuilt if untouched or flagged if in use.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC, Coach, HYBRID, TestServer, lineman, teamBody, startMatch, times } from './helpers.ts';

describe('the pitch follows the ruleset', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234');
  const bob = new Coach(srv, 'Bob', '5678');
  const team: Record<string, number> = {};
  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob]) {
      await c.register();
      team[c.name] = (await c.ok('POST', '/teams', teamBody(`${c.name} Orcs`, 'orc', HYBRID, times(7, lineman('orc'))))).id;
    }
  });
  afterAll(() => srv.dispose());

  it('a practice pitch can use any ruleset', async () => {
    const r = await bob.post('/practice', { homeTeamId: team.Bob, awayTeamId: team.Ana, rulesetId: 9999 });
    expect(r.status).toBe(400);
    const { id } = await bob.ok('POST', '/practice', { homeTeamId: team.Bob, awayTeamId: team.Ana, rulesetId: CLASSIC });
    const s = await bob.ok('GET', `/practice/${id}`);
    expect(s.rules).toMatchObject({ playersOnPitch: 11, from: 'the ruleset picked for this practice pitch' });
    expect([s.state.length, s.state.width]).toEqual([26, 15]);
    expect(s.mismatch).toBeNull();
    // 11-a-side turns: eight a half
    const turn = await bob.ok('POST', `/practice/${id}/action`, { action: { type: 'end_turn' }, as: 'home' });
    expect(turn.state.log.at(-1).text).toMatch(/turn 1 of 8/);
    expect((await bob.ok('GET', '/practice')).find((p: any) => p.id === id).ruleset).toBe(s.rules.name);
    // without a choice, the home team's
    const plain = await bob.ok('POST', '/practice', { homeTeamId: team.Bob, awayTeamId: team.Ana });
    const p = await bob.ok('GET', `/practice/${plain.id}`);
    expect(p.rules).toMatchObject({ playersOnPitch: 7, from: "the home team's ruleset" });
  });

  it('a friendly follows the home team, and a pitch that no longer fits is rebuilt or flagged', async () => {
    const { id } = await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Ana });
    const s = await bob.ok('GET', `/boards/${id}`);
    expect(s.rules).toMatchObject({ playersOnPitch: 7, from: "the home team's ruleset (a friendly)" });
    expect(s.state.length).toBe(20);
    // the ruleset changes to 11 a side before anyone touches the pitch: it starts again at the new size
    const row = srv.db.prepare('SELECT data FROM rulesets WHERE id = ?').get(HYBRID) as { data: string };
    const data = JSON.parse(row.data);
    srv.db.prepare('UPDATE rulesets SET data = ? WHERE id = ?').run(JSON.stringify({ ...data, playersOnPitch: 11 }), HYBRID);
    try {
      const big = await bob.ok('GET', `/boards/${id}`);
      expect(big.state.length).toBe(26);
      expect(big.mismatch).toBeNull();
      // used, then changed back: the pitch stays and says so; the rolls follow the ruleset
      await startMatch(bob, ana, id);
      await bob.ok('POST', `/boards/${id}/action`, { action: { type: 'roll', kind: 'd6' } });
      srv.db.prepare('UPDATE rulesets SET data = ? WHERE id = ?').run(row.data, HYBRID);
      const used = await bob.ok('GET', `/boards/${id}`);
      expect(used.state.length).toBe(26);
      expect(used.mismatch).toMatch(/26 x 15, but .* is played 7-a-side/);
      const turn = await bob.ok('POST', `/boards/${id}/action`, { action: { type: 'end_turn' } });
      expect(turn.state.log.at(-1).text).toMatch(/turn 1 of 6/);
      const fixed = await bob.ok('POST', `/boards/${id}/action`, { action: { type: 'refit' } });
      expect(fixed.state.length).toBe(20);
      expect(fixed.mismatch).toBeNull();
    } finally {
      srv.db.prepare('UPDATE rulesets SET data = ? WHERE id = ?').run(row.data, HYBRID);
    }
  });
});
