import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDb } from '../src/server/db.ts';
import { createApp } from '../src/server/app.ts';
import { getRoster } from '../src/shared/rules.ts';
import type { Team } from '../src/shared/types.ts';

let server: Server;
let base = '';

class Client {
  cookie = '';
  async call<T = any>(method: string, url: string, body?: unknown): Promise<{ status: number; data: T }> {
    const res = await fetch(base + '/api' + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null };
  }
}

const orc = getRoster('orc')!;
const human = getRoster('human')!;
const line = (r: typeof orc) => r.positions.find((p) => p.keywords?.includes('Lineman'))!.id;
// Seeded rulesets: 1 Official Sevens, 2 Sevens + BB2025 progression, 3 Classic BB2025
const OFFICIAL = 1;
const HYBRID = 2;
const teamBody = (name: string, r: typeof orc, rulesetId = HYBRID) => ({
  name, rosterId: r.id, players: Array.from({ length: 7 }, () => ({ positionId: line(r) })), veteranIndex: 0,
  rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1, rulesetId,
});

beforeAll(async () => {
  const app = createApp(openDb(':memory:'));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe('league flow', () => {
  const ana = new Client();
  const bob = new Client();
  let anaTeam = 0;
  let bobTeam = 0;
  let compId = 0;
  let matchId = 0;

  it('registers coaches with PINs; first is commissioner', async () => {
    expect((await ana.call('GET', '/auth/status')).data.firstRun).toBe(true);
    const a = await ana.call('POST', '/auth/register', { name: 'Ana', pin: '1234' });
    expect(a.data.coach.is_admin).toBe(1);
    const b = await bob.call('POST', '/auth/register', { name: 'Bob', pin: '9876' });
    expect(b.data.coach.is_admin).toBe(0);
    expect((await new Client().call('POST', '/auth/login', { name: 'Bob', pin: '0000' })).status).toBe(401);
    expect((await new Client().call('GET', '/teams')).status).toBe(401);
    const relog = new Client();
    expect((await relog.call('POST', '/auth/login', { name: 'bob', pin: '9876' })).status).toBe(200);
  });

  it('seeds the preset rulesets; only the commissioner manages them', async () => {
    const list = (await bob.call('GET', '/rulesets')).data as { id: number; name: string; progression: string }[];
    expect(list.map((r) => r.name)).toEqual(['Official Sevens', 'Sevens + BB2025 progression', 'Classic BB2025 (11s)']);
    expect(list[0].progression).toBe('sevens');
    expect((await bob.call('POST', '/rulesets', { preset: 'sevens-spp', name: 'Nope' })).status).toBe(403);
    const made = await ana.call('POST', '/rulesets', { preset: 'classic-bb2025', name: 'Big Pitch Cup', budget: 1_100_000 });
    expect(made.status).toBe(200);
    const r = (await ana.call('GET', `/rulesets/${made.data.id}`)).data;
    expect(r.budget).toBe(1_100_000);
    expect(r.maxPlayers).toBe(16);
    const bad = await ana.call('PUT', `/rulesets/${made.data.id}`, { minPlayers: 20 });
    expect(bad.status).toBe(400);
    expect((await ana.call('DELETE', `/rulesets/${made.data.id}`)).status).toBe(200);
  });

  it('creates teams with server-side validation', async () => {
    const noRules = await ana.call('POST', '/teams', { ...teamBody('No Rules', orc), rulesetId: undefined });
    expect(noRules.status).toBe(400);
    const bad = await ana.call('POST', '/teams', { ...teamBody('Too Rich', orc), rerolls: 4 });
    expect(bad.status).toBe(400);
    expect(bad.data.details.join()).toMatch(/Over budget/);
    anaTeam = (await ana.call('POST', '/teams', teamBody('Ana Orcs', orc))).data.id;
    bobTeam = (await bob.call('POST', '/teams', teamBody('Bob Humans', human))).data.id;
    expect(anaTeam).toBeGreaterThan(0);
    const forbidden = await bob.call('POST', `/teams/${anaTeam}/action`, { type: 'buy_reroll' });
    expect(forbidden.status).toBe(403);
  });

  it('runs a league competition', async () => {
    expect((await bob.call('POST', '/competitions', { name: 'x', format: 'league' })).status).toBe(403);
    expect((await ana.call('POST', '/competitions', { name: 'No rules', format: 'league' })).status).toBe(400);
    compId = (await ana.call('POST', '/competitions', { name: 'Winter Sevens', format: 'league', rulesetId: HYBRID })).data.id;
    // a team built under another ruleset cannot join
    const officialTeam = (await bob.call('POST', '/teams', teamBody('Bob Official', human, OFFICIAL))).data.id;
    const wrong = await bob.call('POST', `/competitions/${compId}/join`, { teamId: officialTeam });
    expect(wrong.status).toBe(400);
    expect(wrong.data.error).toMatch(/ruleset/);
    await bob.call('POST', `/teams/${officialTeam}/action`, { type: 'retire_team' });
    await ana.call('POST', `/competitions/${compId}/join`, { teamId: anaTeam });
    await bob.call('POST', `/competitions/${compId}/join`, { teamId: bobTeam });
    expect((await ana.call('POST', `/competitions/${compId}/start`)).status).toBe(200);
    const c = (await ana.call('GET', `/competitions/${compId}`)).data;
    expect(c.matches).toHaveLength(1);
    matchId = c.matches[0].id;
  });

  it('submits, confirms and applies a match report', async () => {
    const m = (await ana.call('GET', `/matches/${matchId}`)).data;
    const home: Team = m.homeTeam;
    const away: Team = m.awayTeam;
    const report = {
      fanAttendance: 6,
      home: { players: { [home.players[0].id]: { td: 2, mvp: true } }, fansRoll: 6, mistakesRoll: 6, mistakesLoss: 0 },
      away: { players: { [away.players[0].id]: { td: 1, injury: 'sh' }, [away.players[1].id]: { mvp: true } }, fansRoll: 1, mistakesRoll: 6, mistakesLoss: 0 },
    };
    const sub = await bob.call('POST', `/matches/${matchId}/report`, { report });
    expect(sub.status).toBe(200);
    expect(sub.data.status).toBe('submitted');
    // submitter cannot confirm their own report
    expect((await bob.call('POST', `/matches/${matchId}/confirm`)).status).toBe(403);
    expect((await ana.call('POST', `/matches/${matchId}/confirm`)).status).toBe(200);

    const comp = (await ana.call('GET', `/competitions/${compId}`)).data;
    const homeId = m.home.id;
    expect(comp.standings[0].teamId).toBe(homeId);
    expect(comp.standings[0].points).toBe(3);
    const ht = (await ana.call('GET', `/teams/${homeId}`)).data.team as Team;
    // 2 TD + MVP: 10 SPP, or 8 for Orcs (Brawlin' Brutes: 2 SPP a touchdown)
    const spp = home.rosterId === 'orc' ? 8 : 10;
    expect(ht.players[0].sppEarned).toBe(spp);
    expect(ht.record.w).toBe(1);
    expect(ht.treasury).toBe(home.treasury + (3 + 2 + 1) * 10_000);
    expect(comp.leaders.td[0].td).toBe(2);
    expect(comp.leaders.spp[0].spp).toBe(spp);
    const summary = (await ana.call('GET', `/teams/${homeId}`)).data.summary;
    expect(summary.pending).toBe(1); // that player can level up
    expect(summary.rulesetName).toBe('Sevens + BB2025 progression');
  });

  it('levels up a player with SPP (owner only)', async () => {
    const m = (await ana.call('GET', `/matches/${matchId}`)).data;
    const homeId = m.home.id;
    const owner = m.home.coachName === 'Ana' ? ana : bob;
    const t = (await owner.call('GET', `/teams/${homeId}`)).data.team as Team;
    const category = getRoster(t.rosterId)!.positions.find((x) => x.id === t.players[0].positionId)!.primary[0];
    const r = await owner.call('POST', `/teams/${homeId}/action`, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'random', category });
    expect(r.status).toBe(200);
    const rolled = r.data.team.players[0];
    if (rolled.pendingRandomSkill) {
      // two different skills were rolled: keep one
      expect(r.data.team.players[0].advancements).toHaveLength(0);
      const pick = await owner.call('POST', `/teams/${homeId}/action`, { type: 'pick_random_skill', playerId: rolled.id, skill: rolled.pendingRandomSkill.options[1] });
      expect(pick.data.team.players[0].advancements).toMatchObject([{ skill: rolled.pendingRandomSkill.options[1], method: 'random' }]);
    } else expect(rolled.advancements).toHaveLength(1);
    // revert now blocked because the team changed after the result
    expect((await ana.call('POST', `/matches/${matchId}/revert`)).status).toBe(409);
    await ana.call('POST', `/teams/${homeId}/action`, { type: 'adjust', playerId: t.players[0].id, removeLastAdvancement: true });
  });

  it('Official Sevens teams get one skill per game instead of SPP', async () => {
    expect((await bob.call('PUT', '/settings', { leagueName: 'Nope' })).status).toBe(403);
    expect((await ana.call('PUT', '/settings', { leagueName: 'Old World Sevens' })).data.leagueName).toBe('Old World Sevens');
    const a7 = (await ana.call('POST', '/teams', teamBody('Ana Official', orc, OFFICIAL))).data.id;
    const b7 = (await bob.call('POST', '/teams', teamBody('Bob Official II', human, OFFICIAL))).data.id;
    // friendlies need both teams on the same ruleset
    expect((await ana.call('POST', '/matches', { homeTeamId: a7, awayTeamId: bobTeam })).status).toBe(400);
    const fr = (await ana.call('POST', '/matches', { homeTeamId: a7, awayTeamId: b7 })).data.id;
    const m = (await ana.call('GET', `/matches/${fr}`)).data;
    expect(m.rules.progression).toBe('sevens');
    const report = { fanAttendance: 4, home: { players: {} }, away: { players: { [m.awayTeam.players[2].id]: { injury: 'li-AV' } } } };
    const bad = await ana.call('POST', `/matches/${fr}/report`, { report });
    expect(bad.status).toBe(400); // lasting injuries don't exist in Sevens mode
    report.away.players = {};
    await ana.call('POST', `/matches/${fr}/report`, { report });
    await bob.call('POST', `/matches/${fr}/confirm`);
    const t = (await ana.call('GET', `/teams/${a7}`)).data.team as Team;
    expect(t.sevensTokens).toHaveLength(1);
    expect(t.players.every((p) => p.sppEarned === 0)).toBe(true);
    expect((await ana.call('POST', `/teams/${a7}/action`, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'random' })).status).toBe(400);
    const p = t.players[1];
    const r = await ana.call('POST', `/teams/${a7}/action`, { type: 'sevens_primary', playerId: p.id, skills: ['Dauntless', 'Fend', 'Wrestle'] });
    expect(r.status).toBe(200);
    expect(r.data.team.sevensTokens).toHaveLength(0);
    expect(r.data.team.players[1].advancements).toHaveLength(1);
  });

  it('blocks reverting a result once a team has changed since', async () => {
    const list = (await ana.call('GET', '/teams')).data as { id: number; name: string }[];
    const b7 = list.find((t) => t.name === 'Bob Official II')!.id;
    const ms = (await ana.call('GET', `/teams/${b7}`)).data.matches as { id: number; status: string }[];
    const last = ms.find((x) => x.status === 'confirmed')!;
    // Ana's team learned a skill after this result, so revert is blocked
    expect((await ana.call('POST', `/matches/${last.id}/revert`)).status).toBe(409);
  });
});

describe('commissioner playing in their own league', () => {
  it('still needs the opponent to confirm unless they choose to apply now', async () => {
    const admin = new Client();
    const other = new Client();
    await admin.call('POST', '/auth/login', { name: 'Ana', pin: '1234' }); // Ana is the commissioner
    await other.call('POST', '/auth/register', { name: 'Cleo', pin: '2222' });
    const t1 = (await admin.call('POST', '/teams', teamBody('Ana Second', human))).data.id;
    const t2 = (await other.call('POST', '/teams', teamBody('Cleo Orcs', orc))).data.id;
    const mid = (await admin.call('POST', '/matches', { homeTeamId: t1, awayTeamId: t2 })).data.id;
    const r = await admin.call('POST', `/matches/${mid}/report`, { report: { fanAttendance: 2, home: { players: {} }, away: { players: {} } } });
    expect(r.data.status).toBe('submitted');
  });
});

describe('team images, teams per coach and the virtual pitch', () => {
  const cara = new Client();
  const dan = new Client();
  const ids: number[] = [];

  it('sets up two coaches with two teams each', async () => {
    await cara.call('POST', '/auth/register', { name: 'Cara', pin: '1111' });
    await dan.call('POST', '/auth/register', { name: 'Dan', pin: '2222' });
    for (const [c, n, r] of [[cara, 'Cara A', orc], [cara, 'Cara B', human], [dan, 'Dan A', human], [dan, 'Dan B', orc]] as const) {
      const t = await c.call('POST', '/teams', teamBody(n, r));
      expect(t.status).toBe(200);
      ids.push(t.data.id);
    }
  });

  it('stores, serves and removes a team image', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    expect((await dan.call('PUT', `/teams/${ids[0]}/image`, { dataUrl: png })).status).toBe(403);
    expect((await cara.call('PUT', `/teams/${ids[0]}/image`, { dataUrl: 'data:text/html;base64,PGI+' })).status).toBe(400);
    const up = await cara.call('PUT', `/teams/${ids[0]}/image`, { dataUrl: png });
    expect(up.data.image).toMatch(/\/api\/teams\/\d+\/image\?v=1/);
    const res = await fetch(base + up.data.image, { headers: { Cookie: cara.cookie } });
    expect(res.headers.get('content-type')).toBe('image/png');
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(50);
    const list = (await dan.call('GET', '/teams')).data as { id: number; image: string | null }[];
    expect(list.find((t) => t.id === ids[0])!.image).toBe(up.data.image);
    await cara.call('DELETE', `/teams/${ids[0]}/image`);
    expect((await cara.call('GET', `/teams/${ids[0]}`)).data.summary.image).toBeNull();
  });

  it('limits how many teams one coach can enter', async () => {
    const admin = new Client();
    await admin.call('POST', '/auth/login', { name: 'Ana', pin: '1234' });
    const one = (await admin.call('POST', '/competitions', { name: 'One each', format: 'league', rulesetId: HYBRID, settings: { maxTeamsPerCoach: 1 } })).data.id;
    expect((await cara.call('POST', `/competitions/${one}/join`, { teamId: ids[0] })).status).toBe(200);
    expect((await cara.call('POST', `/competitions/${one}/join`, { teamId: ids[1] })).data.error).toMatch(/already have a team/);
    const two = (await admin.call('POST', '/competitions', { name: 'Two each', format: 'league', rulesetId: HYBRID, settings: { maxTeamsPerCoach: 2 } })).data.id;
    expect((await cara.call('POST', `/competitions/${two}/join`, { teamId: ids[0] })).status).toBe(200);
    expect((await cara.call('POST', `/competitions/${two}/join`, { teamId: ids[1] })).status).toBe(200);
    const any = (await admin.call('POST', '/competitions', { name: 'Open', format: 'league', rulesetId: HYBRID, settings: { maxTeamsPerCoach: 0 } })).data.id;
    expect((await dan.call('POST', `/competitions/${any}/join`, { teamId: ids[2] })).status).toBe(200);
    expect((await dan.call('POST', `/competitions/${any}/join`, { teamId: ids[3] })).status).toBe(200);
    const legacy = (await admin.call('GET', `/competitions/${one}`)).data.settings;
    expect(legacy.maxTeamsPerCoach).toBe(1);
  });

  it('plays a match on the shared pitch', async () => {
    const m = (await cara.call('POST', '/matches', { homeTeamId: ids[0], awayTeamId: ids[2] })).data.id;
    const b = await cara.call('GET', `/boards/${m}`);
    expect(b.data.sides).toEqual(['home']);
    expect(b.data.state.pieces).toHaveLength(14);
    expect((await cara.call('GET', `/boards/${m}?v=${b.data.version}`)).data.unchanged).toBe(true);
    const outsider = new Client();
    await outsider.call('POST', '/auth/register', { name: 'Eve', pin: '3333' });
    expect((await outsider.call('POST', `/boards/${m}/action`, { action: { type: 'end_turn' } })).status).toBe(403);
    expect((await dan.call('POST', `/boards/${m}/action`, { action: { type: 'end_turn' } })).data.error).toMatch(/Start the match/);
    await cara.call('POST', `/boards/${m}/action`, { action: { type: 'ready', ready: true } });
    await dan.call('POST', `/boards/${m}/action`, { action: { type: 'ready', ready: true } });
    expect((await dan.call('POST', `/boards/${m}/action`, { action: { type: 'end_turn' } })).data.error).toMatch(/your turn/);
    const filled = await cara.call('POST', `/boards/${m}/action`, { action: { type: 'auto_assign' } });
    expect(filled.data.state.pieces.filter((p: { side: string; playerId: string | null }) => p.side === 'home' && p.playerId)).toHaveLength(7);
    const rolled = await dan.call('POST', `/boards/${m}/action`, { action: { type: 'roll', kind: 'block', count: 2 } });
    expect(rolled.data.state.log.at(-1).who).toBe('Dan');
    const ended = await cara.call('POST', `/boards/${m}/action`, { action: { type: 'end_turn' } });
    expect(ended.data.state.active).toBe('away');
    expect(ended.data.version).toBeGreaterThan(b.data.version);
  });
});
