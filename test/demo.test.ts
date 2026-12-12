import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDemo, DEMO_PIN, type DemoSummary } from '../scripts/demo-data.ts';
import { Coach, TestServer } from './helpers.ts';

// The demo league (npm run demo) is built through the API, so it breaks if the rules change under it.
describe('demo league', () => {
  const srv = new TestServer();
  let demo: DemoSummary;
  let morgan: Coach;
  beforeAll(async () => {
    await srv.start();
    demo = await seedDemo(srv.base);
    morgan = new Coach(srv, 'Morgan', DEMO_PIN);
    await morgan.ok('POST', '/auth/login', { name: 'Morgan', pin: DEMO_PIN });
  }, 60_000);
  afterAll(() => srv.dispose());

  it('has a league in round 4 with a result waiting for the commissioner', async () => {
    const w = await morgan.ok('GET', `/competitions/${demo.competitions[0].id}`);
    expect(w.status).toBe('active');
    const by = (s: string) => w.matches.filter((m: any) => m.status === s);
    expect(by('confirmed')).toHaveLength(10);
    expect(by('submitted')).toHaveLength(1);
    expect(by('scheduled')).toHaveLength(4);
    const waiting = await morgan.ok('GET', `/matches/${by('submitted')[0].id}`);
    expect(waiting.canConfirm).toBe(true);
    expect(w.leaders.td.length).toBeGreaterThan(0);
    expect(w.settings.stages.map((s: any) => s.type)).toEqual(['round_robin', 'single_elim']);
    expect(w.nextStage.ready).toBe(false);
  });

  it('has a cup final to play and Sevens advancements to spend', async () => {
    const c = await morgan.ok('GET', `/competitions/${demo.competitions[1].id}`);
    expect(c.matches.filter((m: any) => m.status === 'confirmed')).toHaveLength(2);
    expect(c.matches.filter((m: any) => m.status === 'scheduled' && m.round === 2)).toHaveLength(1);
    const teams = await morgan.ok('GET', '/teams');
    expect(teams.filter((t: any) => t.rulesetId === 1 && t.pending > 0).length).toBeGreaterThanOrEqual(4);
  });

  it('has an open ladder, a league taking sign-ups and a game on the pitch', async () => {
    const l = await morgan.ok('GET', `/competitions/${demo.competitions[2].id}`);
    expect(l.matches.map((m: any) => m.status).sort()).toEqual(['confirmed', 'confirmed', 'scheduled']);
    const s = await morgan.ok('GET', `/competitions/${demo.competitions[3].id}`);
    expect(s.status).toBe('signup');
    expect(s.teams).toHaveLength(3);
    const b = await morgan.ok('GET', `/boards/${demo.boardMatchId}`);
    expect(b.state.score).toEqual([1, 0]);
    expect(b.state.active).toBe('away');
  });

  it('leaves the commissioner a level-up to take', async () => {
    const teams = await morgan.ok('GET', '/teams');
    const griffins = teams.find((t: any) => t.name === 'Altdorf Griffins');
    const { team, value } = await morgan.ok('GET', `/teams/${griffins.id}`);
    expect(team.players.length).toBeGreaterThanOrEqual(7);
    expect(value).toBeTruthy();
  });
});
