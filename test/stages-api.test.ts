/**
 * Competitions built from stages, played through the API: league + play-offs, groups into a
 * knockout, College World Series, Swiss, ladder, Chaos Cup, multi-leg and best-of ties,
 * walkovers, withdrawals, reverting a result a draw depends on, and upgrading old competitions.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { FORMAT_TEMPLATES, stage } from '../src/shared/stages.ts';
import { Coach, HYBRID, lineman, refused, report, teamBody, TestServer, times } from './helpers.ts';

vi.setConfig({ testTimeout: 120_000 });

const srv = new TestServer();
beforeAll(() => srv.start());
afterAll(() => srv.dispose());

const ana = new Coach(srv, 'Ana', '1234');
const bob = new Coach(srv, 'Bob', '2222');
const T: number[] = []; // Ana's teams
let bobTeam = 0;

type M = { id: number; status: string; round: number | null; stage: number; grp: number; tie: string; game: number; home: { id: number }; away: { id: number }; winnerId: number | null; walkover: boolean; bothLose: boolean };
const get = (id: number) => ana.ok('GET', `/competitions/${id}`);
const make = async (stages: unknown[], settings: Record<string, unknown> = {}, teams = T.slice(0, 4)) => {
  const id = (await ana.ok('POST', '/competitions', { name: `Comp ${Math.random()}`, rulesetId: HYBRID, stages, settings: { maxTeamsPerCoach: 0, requireConfirmation: false, ...settings } })).id as number;
  for (const t of teams) await ana.ok('POST', `/competitions/${id}/join`, { teamId: t });
  return id;
};
const open = (c: { matches: M[] }) => c.matches.filter((m) => m.status === 'scheduled');
const walkover = (m: M, winner: number | null) => ana.ok('POST', `/matches/${m.id}/walkover`, { winner });
/** Plays every game as it appears, the winner chosen by `pick`, until nothing is left to play. */
async function playOut(id: number, pick: (m: M) => number = (m) => Math.min(m.home.id, m.away.id)) {
  for (let guard = 0; guard < 200; guard++) {
    const left = open(await get(id));
    if (!left.length) return get(id);
    for (const m of left) await walkover(m, pick(m));
  }
  throw new Error('never finished');
}

describe('setup', () => {
  it('registers a commissioner with sixteen teams and a second coach', async () => {
    await ana.register();
    await bob.register();
    for (let i = 0; i < 16; i++) T.push((await ana.ok('POST', '/teams', teamBody(`Team ${i + 1}`, 'orc', HYBRID, times(7, lineman('orc'))))).id);
    bobTeam = (await bob.ok('POST', '/teams', teamBody('Bob Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
  });
});

describe('designing a competition', () => {
  it('accepts every ready-made format and refuses stage lists that cannot work', async () => {
    for (const t of FORMAT_TEMPLATES) await ana.ok('POST', '/competitions', { name: t.name, rulesetId: HYBRID, stages: t.stages });
    refused(await ana.post('/competitions', { name: 'X', rulesetId: HYBRID, stages: [stage('single_elim', { games: 2, seriesType: 'best_of' })] }), 400, 'odd number');
    refused(await ana.post('/competitions', { name: 'X', rulesetId: HYBRID, stages: [stage('round_robin'), stage('single_elim', { qualifyPerGroup: 4, qualifyExtra: 1 })] }), 400, 'several groups');
    refused(await ana.post('/competitions', { name: 'X', rulesetId: HYBRID, format: 'bracket' }), 400, 'Unknown format');
  });

  it('shows why a design does not fit the teams entered, and refuses to start it', async () => {
    const id = await make([stage('page')], {}, T.slice(0, 3));
    expect((await get(id)).validation[0]).toMatch(/exactly 4 teams/);
    refused(await ana.post(`/competitions/${id}/start`), 400, 'exactly 4 teams');
    await ana.ok('PUT', `/competitions/${id}`, { stages: [stage('stepladder')] });
    expect((await get(id)).format).toBe('stepladder');
    await ana.ok('POST', `/competitions/${id}/start`);
    refused(await ana.put(`/competitions/${id}`, { stages: [stage('page')] }), 400, 'can no longer change');
    await ana.ok('PUT', `/competitions/${id}`, { settings: { description: 'still editable' } });
  });
});

describe('league then play-offs', () => {
  let id = 0;
  it('plays the league, waits for the commissioner, then seeds the play-offs from the table', async () => {
    const tpl = FORMAT_TEMPLATES.find((t) => t.id === 'league-playoffs')!;
    id = await make(tpl.stages, {}, T.slice(0, 6));
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await get(id);
    expect(c.matches).toHaveLength(15);
    refused(await ana.post(`/competitions/${id}/next-stage`), 400, 'Finish every game');
    // a real result too: a 0–0 draw
    await ana.ok('POST', `/matches/${open(c)[0].id}/report`, { report: report({}) });
    c = await playOut(id);
    expect(c.stage).toBe(0);
    expect(c.nextStage).toMatchObject({ index: 1, ready: true });
    const table: number[] = c.stages[0].groups[0].ranking;
    await ana.ok('POST', `/competitions/${id}/next-stage`);
    c = await get(id);
    const semis = open(c);
    expect(semis.map((m) => [m.home.id, m.away.id])).toEqual([[table[0], table[3]], [table[1], table[2]]]);
    expect(semis.every((m) => m.round === 6)).toBe(true); // rounds carry on after the league's five
  });

  it('draws the final and the third-place game, then crowns the champion by itself', async () => {
    let c = await get(id);
    const [sf1, sf2] = open(c);
    await walkover(sf1, sf1.home.id);
    await walkover(sf2, sf2.away.id);
    c = await get(id);
    const next = open(c);
    expect(next).toHaveLength(2);
    const final = next.find((m) => m.tie !== '3rd')!;
    expect([final.home.id, final.away.id]).toEqual([sf1.home.id, sf2.away.id]);
    expect(next.find((m) => m.tie === '3rd')).toBeTruthy();
    for (const m of next) await walkover(m, m.away.id);
    c = await get(id);
    expect(c.status).toBe('finished');
    expect(c.champion).toBe(sf2.away.id);
    expect(c.stages[1].groups[0].ranking.slice(0, 2)).toEqual([sf2.away.id, sf1.home.id]);
    const h = await ana.ok('GET', '/history');
    expect(h.champions.find((x: any) => x.id === id)?.champion.id).toBe(sf2.away.id);
  });
});

describe('groups into a knockout', () => {
  it('keeps group winners apart in the semi-finals', async () => {
    const tpl = FORMAT_TEMPLATES.find((t) => t.id === 'divisions-playoffs')!;
    const id = await make(tpl.stages, {}, T.slice(0, 8));
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await get(id);
    expect(c.stages[0].groups.map((g: any) => g.teams.length)).toEqual([4, 4]);
    expect(c.matches).toHaveLength(12);
    c = await playOut(id);
    await ana.ok('POST', `/competitions/${id}/next-stage`);
    c = await get(id);
    const groupOf = (t: number) => c.stages[0].groups.findIndex((g: any) => g.teams.includes(t));
    const semis = open(c);
    expect(semis).toHaveLength(2);
    for (const m of semis) expect(groupOf(m.home.id)).not.toBe(groupOf(m.away.id));
    const winners = c.stages[0].groups.map((g: any) => g.ranking[0]);
    expect(semis.map((m) => m.home.id).sort()).toEqual([...winners].sort());
  });
});

describe('groups into a knockout', () => {
  it('keeps group-mates in different halves of the bracket, so they can only meet in the final', async () => {
    const tpl = FORMAT_TEMPLATES.find((t) => t.id === 'world-cup')!;
    const id = await make(tpl.stages, {}, T.slice(0, 16));
    await ana.ok('POST', `/competitions/${id}/start`);
    await playOut(id);
    await ana.ok('POST', `/competitions/${id}/next-stage`);
    const c = await get(id);
    const groupOf = (t: number) => c.stages[0].groups.findIndex((g: any) => g.teams.includes(t));
    const placeOf = (t: number) => c.stages[0].groups[groupOf(t)].ranking.indexOf(t);
    const slots: number[] = c.stages[1].draws['0:1'];
    expect(slots).toHaveLength(8);
    for (const half of [slots.slice(0, 4), slots.slice(4)]) expect(new Set(half.map(groupOf)).size).toBe(4);
    // every quarter-final is still a group winner against a runner-up
    for (let i = 0; i < 8; i += 2) expect([placeOf(slots[i]), placeOf(slots[i + 1])].sort()).toEqual([0, 1]);
  });
});

describe('College World Series', () => {
  it('runs two double-elimination brackets, then a best-of-three final', async () => {
    const tpl = FORMAT_TEMPLATES.find((t) => t.id === 'cws')!;
    const id = await make(tpl.stages, {}, T.slice(0, 8));
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await get(id);
    expect(c.stage).toBe(0);
    // play out the double-elimination brackets: the next stage starts on its own
    for (let guard = 0; guard < 50 && c.stage === 0; guard++) {
      for (const m of open(c)) await walkover(m, Math.min(m.home.id, m.away.id));
      c = await get(id);
    }
    expect(c.stage).toBe(1);
    const losses = new Map<number, number>();
    for (const m of c.matches.filter((x: M) => x.stage === 0)) {
      const loser = m.winnerId === m.home.id ? m.away.id : m.home.id;
      losses.set(loser, (losses.get(loser) ?? 0) + 1);
    }
    const finalists = c.stages[1].groups[0].teams as number[];
    expect(finalists).toHaveLength(2);
    for (const t of T.slice(0, 8)) {
      if (finalists.includes(t)) expect(losses.get(t) ?? 0).toBeLessThan(2);
      else expect(losses.get(t)).toBe(2);
    }
    // best of three: game 1 to one team, game 2 to the other, game 3 decides it
    let [g] = open(c);
    expect(g.game).toBe(1);
    await walkover(g, finalists[0]);
    [g] = open(await get(id));
    expect(g.game).toBe(2);
    expect(g.home.id).toBe(finalists[1]); // home alternates
    await walkover(g, finalists[1]);
    [g] = open(await get(id));
    expect(g.game).toBe(3);
    const m = await ana.ok('GET', `/matches/${g.id}`);
    expect(m.knockout).toMatchObject({ games: 3, type: 'best_of', game: 3, final: true });
    await walkover(g, finalists[1]);
    c = await get(id);
    expect(c.status).toBe('finished');
    expect(c.champion).toBe(finalists[1]);
  });
});

describe('Swiss', () => {
  it('pairs one round at a time with no rematches, and waits for the commissioner to finish', async () => {
    const id = await make([stage('swiss', { rounds: 3 })], { tiebreakers: ['sos', 'td_diff'] }, T.slice(0, 6));
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await get(id);
    expect(open(c)).toHaveLength(3);
    const seen = new Set<string>();
    for (let r = 1; r <= 3; r++) {
      c = await get(id);
      const round = open(c);
      expect(round.every((m) => m.round === r)).toBe(true);
      for (const m of round) {
        const k = [m.home.id, m.away.id].sort().join('-');
        expect(seen.has(k)).toBe(false);
        seen.add(k);
        await walkover(m, Math.max(m.home.id, m.away.id));
      }
      refused(await ana.del(`/matches/${round[0].id}`), 400, 'Revert the result first');
    }
    c = await get(id);
    expect(c.status).toBe('active');
    expect(c.matches).toHaveLength(9);
    await ana.ok('POST', `/competitions/${id}/finish`);
    expect((await get(id)).champion).toBe(c.stages[0].groups[0].ranking[0]);
  });
});

describe('ladder', () => {
  it('lets teams challenge upwards, moves winners up, and puts newcomers at the bottom', async () => {
    const id = await make([stage('ladder', { challengeRange: 1, seeding: 'signup' })], {}, T.slice(0, 4));
    // the first challenge starts the ladder
    refused(await ana.post('/matches', { homeTeamId: T[3], awayTeamId: T[1], competitionId: id }), 400, 'at most 1 place');
    const first = (await ana.ok('POST', '/matches', { homeTeamId: T[3], awayTeamId: T[2], competitionId: id })).id;
    let c = await get(id);
    expect(c.status).toBe('active');
    expect(c.stages[0].ladder).toEqual(T.slice(0, 4));
    refused(await ana.post('/matches', { homeTeamId: T[2], awayTeamId: T[1], competitionId: id }), 400, 'already has a challenge');
    await ana.ok('POST', `/matches/${first}/walkover`, { winner: T[3] });
    c = await get(id);
    expect(c.stages[0].ladder).toEqual([T[0], T[1], T[3], T[2]]);
    await ana.ok('POST', `/competitions/${id}/join`, { teamId: T[4] });
    expect((await get(id)).stages[0].ladder).toEqual([T[0], T[1], T[3], T[2], T[4]]);
    // a drawn challenge changes nothing
    const draw = (await ana.ok('POST', '/matches', { homeTeamId: T[4], awayTeamId: T[2], competitionId: id })).id;
    await ana.ok('POST', `/matches/${draw}/report`, { report: report({}) });
    expect((await get(id)).stages[0].ladder).toEqual([T[0], T[1], T[3], T[2], T[4]]);
  });

  it('caps games per pair and per team in open play', async () => {
    const id = await make([stage('open', { maxGamesPerPair: 1, maxGamesPerTeam: 2 })], {}, T.slice(0, 4));
    await ana.ok('POST', '/matches', { homeTeamId: T[0], awayTeamId: T[1], competitionId: id });
    refused(await ana.post('/matches', { homeTeamId: T[1], awayTeamId: T[0], competitionId: id }), 400, 'already played each other once');
    await ana.ok('POST', '/matches', { homeTeamId: T[0], awayTeamId: T[2], competitionId: id });
    refused(await ana.post('/matches', { homeTeamId: T[0], awayTeamId: T[3], competitionId: id }), 400, 'has played its 2 games');
  });
});

describe('Chaos Cup', () => {
  it('redraws every round at random and still crowns one champion', async () => {
    const tpl = FORMAT_TEMPLATES.find((t) => t.id === 'chaos-cup')!;
    const id = await make(tpl.stages, {}, T.slice(0, 5));
    await ana.ok('POST', `/competitions/${id}/start`);
    const c = await playOut(id);
    expect(c.status).toBe('finished');
    expect(T.slice(0, 5)).toContain(c.champion);
    expect(c.matches.filter((m: M) => m.status === 'forfeit')).toHaveLength(4); // five teams, four games
  });
});

describe('ties over more than one game', () => {
  it('needs a team named when a two-legged tie ends level on aggregate', async () => {
    const id = await make([stage('single_elim', { games: 2, seriesType: 'aggregate', finalGames: 2, finalSeriesType: 'aggregate' })], {}, T.slice(0, 2));
    await ana.ok('POST', `/competitions/${id}/start`);
    let [leg] = open(await get(id));
    await ana.ok('POST', `/matches/${leg.id}/report`, { report: report({}) });
    [leg] = open(await get(id));
    expect(leg.game).toBe(2);
    expect((await ana.ok('GET', `/matches/${leg.id}`)).knockout).toMatchObject({ aggregateBefore: [0, 0], type: 'aggregate' });
    refused(await ana.post(`/matches/${leg.id}/report`, { report: report({}) }), 400, 'level on aggregate (0 – 0)');
    await ana.ok('POST', `/matches/${leg.id}/report`, { report: report({}, { knockoutWinner: 'away' }) });
    const c = await get(id);
    expect(c.status).toBe('finished');
    expect(c.champion).toBe(leg.away.id);
  });

  it('replays a drawn game in a best-of series', async () => {
    const id = await make([stage('single_elim', { games: 3, finalGames: 3 })], {}, T.slice(0, 2));
    await ana.ok('POST', `/competitions/${id}/start`);
    let [g] = open(await get(id));
    await ana.ok('POST', `/matches/${g.id}/report`, { report: report({}) }); // a draw needs no winner here
    expect((await ana.ok('GET', `/matches/${g.id}`)).winnerId).toBeNull();
    for (let n = 2; n <= 3; n++) {
      [g] = open(await get(id));
      expect(g.game).toBe(n);
      await walkover(g, T[0]);
    }
    expect((await get(id)).champion).toBe(T[0]);
  });
});

describe('walkovers, withdrawals and corrections', () => {
  it('gives walkovers and double forfeits in a league, and adjusts points', async () => {
    const id = await make([stage('round_robin')], { walkoverScore: 3 }, T.slice(0, 4));
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await get(id);
    const [a, b] = open(c);
    await walkover(a, a.home.id);
    await walkover(b, null);
    refused(await ana.post(`/matches/${a.id}/walkover`, { winner: a.home.id }), 400, 'forfeit');
    refused(await bob.post(`/matches/${open(await get(id))[0].id}/walkover`, { winner: null }), 403);
    c = await get(id);
    const row = (t: number) => c.stages[0].groups[0].table.find((r: any) => r.teamId === t);
    expect(row(a.home.id)).toMatchObject({ won: 1, points: 3, tdFor: 3 });
    expect(row(b.home.id)).toMatchObject({ lost: 1, points: 0 });
    expect(row(b.away.id)).toMatchObject({ lost: 1, points: 0 });
    expect(c.matches.find((m: M) => m.id === b.id)).toMatchObject({ walkover: true, bothLose: true });
    await ana.ok('PUT', `/competitions/${id}`, { settings: { adjustments: [{ teamId: b.home.id, points: -2, reason: 'Ducked a game', stage: 0 }] } });
    expect((await get(id)).stages[0].groups[0].table.find((r: any) => r.teamId === b.home.id).points).toBe(-2);
    // undoing a walkover puts the game back
    await ana.ok('POST', `/matches/${a.id}/revert`);
    expect((await ana.ok('GET', `/matches/${a.id}`)).status).toBe('scheduled');
  });

  it('withdraws a team: walkovers for its games, last in the table, out of later stages', async () => {
    const id = await make([stage('round_robin'), stage('single_elim', { qualifyPerGroup: 2 })], {}, T.slice(0, 4));
    await ana.ok('POST', `/competitions/${id}/start`);
    refused(await ana.post(`/competitions/${id}/withdraw`, { teamId: T[9] }), 400, 'not in this competition');
    await ana.ok('POST', `/competitions/${id}/withdraw`, { teamId: T[0] });
    refused(await ana.post(`/competitions/${id}/withdraw`, { teamId: T[0] }), 400, 'already withdrawn');
    let c = await get(id);
    expect(c.withdrawn).toEqual([T[0]]);
    const theirs = c.matches.filter((m: M) => m.home.id === T[0] || m.away.id === T[0]);
    expect(theirs.every((m: M) => m.status === 'forfeit' && m.winnerId !== T[0])).toBe(true);
    c = await playOut(id, (m) => Math.max(m.home.id, m.away.id));
    expect(c.stages[0].groups[0].ranking.at(-1)).toBe(T[0]);
    await ana.ok('POST', `/competitions/${id}/next-stage`);
    c = await get(id);
    expect(c.stages[1].groups[0].teams).not.toContain(T[0]);
    expect(c.stages[1].groups[0].teams).toHaveLength(2);
    // a coach leaving a running competition is withdrawn the same way
    const [fin] = open(c);
    await ana.ok('POST', `/competitions/${id}/leave`, { teamId: fin.home.id });
    c = await get(id);
    expect(c.status).toBe('finished');
    expect(c.champion).toBe(fin.away.id);
  });

  it('refuses a double forfeit in a knockout, and undoes a result the draw depends on', async () => {
    const id = await make([stage('single_elim'), stage('round_robin', { qualifyPerGroup: 2, seeding: 'rank' })], {}, T.slice(0, 4));
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await get(id);
    const [sf1, sf2] = open(c);
    refused(await ana.post(`/matches/${sf1.id}/walkover`, { winner: null }), 400, 'needs a winner');
    refused(await ana.post(`/matches/${sf1.id}/walkover`, { winner: T[9] }), 400, 'one of the two teams');
    refused(await ana.del(`/matches/${sf1.id}`), 400, 'give a walkover instead');
    await walkover(sf1, sf1.home.id);
    await walkover(sf2, sf2.home.id);
    c = await get(id);
    const [final] = open(c);
    expect([final.home.id, final.away.id]).toEqual([sf1.home.id, sf2.home.id]);
    // undoing a semi-final removes the final drawn from it
    await ana.ok('POST', `/matches/${sf2.id}/revert`);
    c = await get(id);
    expect(c.matches.find((m: M) => m.id === final.id)).toBeUndefined();
    await walkover(c.matches.find((m: M) => m.id === sf2.id), sf2.away.id);
    c = await get(id);
    const [final2] = open(c);
    expect([final2.home.id, final2.away.id]).toEqual([sf1.home.id, sf2.away.id]);
    await ana.ok('POST', `/matches/${final2.id}/report`, { report: report({}, { knockoutWinner: 'home' }) });
    // the knockout finished, so the next stage (a play-off league of the finalists) started on its own
    c = await get(id);
    expect(c.stage).toBe(1);
    expect(c.stages[1].groups[0].teams).toEqual([sf1.home.id, sf2.away.id]);
    refused(await ana.post(`/matches/${final2.id}/revert`), 409, 'later stage');
    refused(await ana.post(`/matches/${sf1.id}/revert`), 409, 'later stage');
    refused(await ana.post(`/competitions/${id}/next-stage`), 400, 'last stage');
    refused(await ana.post(`/competitions/${id}/next-round`), 400, 'Knockout competitions only');
  });

  it('will not undo a semi-final once a game drawn from it has been played', async () => {
    const id = await make([stage('single_elim', { thirdPlace: true })], {}, T.slice(0, 4));
    await ana.ok('POST', `/competitions/${id}/start`);
    const [sf1, sf2] = open(await get(id));
    await walkover(sf1, sf1.home.id);
    await walkover(sf2, sf2.home.id);
    const next = open(await get(id));
    expect(next.map((m) => m.tie).sort()).toEqual(['3rd', 'r2-0']);
    await walkover(next.find((m) => m.tie === '3rd')!, sf1.away.id);
    expect((await get(id)).status).toBe('active'); // the final is still to play
    refused(await ana.post(`/matches/${sf1.id}/revert`), 409, 'have been played');
  });

  it('keeps teams of the same coach apart in Swiss pairings where it can', async () => {
    const id = await make([stage('swiss', { rounds: 1, avoidSameCoach: true, seeding: 'signup' })], {}, [T[0], T[1]]);
    await bob.ok('POST', `/competitions/${id}/join`, { teamId: bobTeam });
    await ana.ok('POST', `/competitions/${id}/join`, { teamId: T[2] });
    await ana.ok('POST', `/competitions/${id}/start`);
    const games = open(await get(id));
    expect(games).toHaveLength(2);
    // Ana has three teams, so one of her games is against Bob and one against herself
    expect(games.filter((m) => m.home.id === bobTeam || m.away.id === bobTeam)).toHaveLength(1);
  });
});

describe('when a stage cannot go on', () => {
  it('explains why the next stage cannot start after withdrawals', async () => {
    const id = await make([stage('round_robin'), stage('page', { qualifyPerGroup: 4, seeding: 'rank' })], {}, T.slice(0, 4));
    await ana.ok('POST', `/competitions/${id}/start`);
    await ana.ok('POST', `/competitions/${id}/withdraw`, { teamId: T[3] });
    await playOut(id);
    refused(await ana.post(`/competitions/${id}/next-stage`), 400, 'needs exactly 4 teams (there are 3)');
    const step = await make([stage('round_robin'), stage('stepladder', { qualifyPerGroup: 3, seeding: 'rank' })], {}, T.slice(0, 3));
    await ana.ok('POST', `/competitions/${step}/start`);
    await ana.ok('POST', `/competitions/${step}/withdraw`, { teamId: T[0] });
    await playOut(step);
    refused(await ana.post(`/competitions/${step}/next-stage`), 400, 'needs at least 3 teams');
    const grp = await make([stage('round_robin'), stage('single_elim', { qualifyPerGroup: 4, groups: 2, seeding: 'rank' })], {}, T.slice(0, 4));
    await ana.ok('POST', `/competitions/${grp}/start`);
    await ana.ok('POST', `/competitions/${grp}/withdraw`, { teamId: T[0] });
    await playOut(grp);
    refused(await ana.post(`/competitions/${grp}/next-stage`), 400, 'cannot fill 2 groups');
    const two = await make([stage('round_robin'), stage('single_elim', { qualifyPerGroup: 2, seeding: 'rank' })], {}, T.slice(0, 3));
    await ana.ok('POST', `/competitions/${two}/start`);
    for (const t of [T[0], T[1]]) await ana.ok('POST', `/competitions/${two}/withdraw`, { teamId: t });
    await playOut(two);
    refused(await ana.post(`/competitions/${two}/next-stage`), 400, 'needs at least 2 teams');
  });

  it('checks the commissioner tools are used on the right competitions', async () => {
    refused(await ana.post('/competitions/9999/withdraw', { teamId: T[0] }), 404);
    refused(await ana.post('/competitions/9999/next-stage'), 404);
    const id = await make([stage('round_robin'), stage('single_elim', { qualifyPerGroup: 2 })], {}, T.slice(0, 2));
    refused(await ana.post(`/competitions/${id}/withdraw`, { teamId: T[0] }), 400, 'Only a running competition');
    refused(await ana.post(`/competitions/${id}/next-stage`), 400, 'not running');
    await ana.ok('POST', `/competitions/${id}/start`);
    await ana.ok('POST', `/competitions/${id}/leave`, { teamId: T[0] });
    refused(await ana.post(`/competitions/${id}/leave`, { teamId: T[0] }), 400, 'already withdrawn');
    await ana.ok('POST', `/competitions/${id}/finish`);
    await ana.ok('POST', `/competitions/${id}/finish`); // finishing twice changes nothing
    expect((await get(id)).status).toBe('finished');
  });

  it('seeds by Team Value, and waits for results to be confirmed before the next stage', async () => {
    // a richer team is seeded first
    await ana.ok('POST', `/teams/${T[5]}/action`, { type: 'buy_reroll' });
    const id = await make([stage('open', { maxGamesPerPair: 2 }), stage('single_elim', { qualifyPerGroup: 2, seeding: 'tv' })], { requireConfirmation: true }, [T[4], T[5]]);
    await bob.ok('POST', `/competitions/${id}/join`, { teamId: bobTeam });
    const m = (await bob.ok('POST', '/matches', { homeTeamId: bobTeam, awayTeamId: T[4], competitionId: id })).id;
    await ana.ok('POST', '/matches', { homeTeamId: T[4], awayTeamId: T[5], competitionId: id });
    await ana.ok('POST', '/matches', { homeTeamId: T[5], awayTeamId: T[4], competitionId: id });
    refused(await ana.post('/matches', { homeTeamId: T[4], awayTeamId: T[5], competitionId: id }), 400, 'already played each other 2 times');
    await bob.ok('POST', `/matches/${m}/report`, { report: report({}) });
    refused(await ana.post(`/competitions/${id}/next-stage`), 400, 'waiting to be confirmed');
    await ana.ok('POST', `/matches/${m}/confirm`);
    // the open games not played are voided when the stage ends
    await ana.ok('POST', `/competitions/${id}/next-stage`);
    const c = await get(id);
    expect(c.matches.filter((x: M) => x.stage === 0 && x.status === 'void')).toHaveLength(2);
    expect(c.stages[1].groups[0].teams).toHaveLength(2);
    const ladder = await make([stage('ladder', { challengeRange: 2, seeding: 'signup' })], {}, T.slice(0, 4));
    refused(await ana.post('/matches', { homeTeamId: T[3], awayTeamId: T[0], competitionId: ladder }), 400, 'at most 2 places');
  });

  it('voids a withdrawn team\'s open-play games instead of awarding them', async () => {
    const id = await make([stage('open')], {}, T.slice(0, 3));
    const m = (await ana.ok('POST', '/matches', { homeTeamId: T[0], awayTeamId: T[1], competitionId: id })).id;
    await ana.ok('POST', `/competitions/${id}/withdraw`, { teamId: T[0] });
    expect((await ana.ok('GET', `/matches/${m}`)).status).toBe('void');
    refused(await ana.post('/matches', { homeTeamId: T[0], awayTeamId: T[2], competitionId: id }), 400, 'Both teams must be in');
  });

  it('changes a league\'s legs through the old settings, and refuses a broken stage list', async () => {
    const id = (await ana.ok('POST', '/competitions', { name: 'Legacy form', format: 'league', rulesetId: HYBRID })).id;
    await ana.ok('PUT', `/competitions/${id}`, { settings: { rounds: 2 } });
    expect((await get(id)).settings.stages[0].legs).toBe(2);
    refused(await ana.put(`/competitions/${id}`, { stages: [stage('single_elim', { games: 4 })] }), 400, 'odd number');
  });
});

describe('upgrading competitions from before stages', () => {
  it('turns a knockout in progress into a stage and carries on from where it was', async () => {
    const old = new TestServer();
    await old.start();
    const gabe = new Coach(old, 'Gabe', '1234');
    await gabe.register();
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) ids.push((await gabe.ok('POST', '/teams', teamBody(`Old ${i}`, 'orc', HYBRID, times(7, lineman('orc'))))).id);
    const cup = (await gabe.ok('POST', '/competitions', { name: 'Old Cup', format: 'knockout', rulesetId: HYBRID, settings: { maxTeamsPerCoach: 0, requireConfirmation: false } })).id;
    for (const t of ids) await gabe.ok('POST', `/competitions/${cup}/join`, { teamId: t });
    await gabe.ok('POST', `/competitions/${cup}/start`, { shuffle: false });
    const league = (await gabe.ok('POST', '/competitions', { name: 'Old League', format: 'league', rulesetId: HYBRID, settings: { maxTeamsPerCoach: 0, rounds: 2 } })).id;
    await old.stop();
    // wind the database back to how the old version stored it
    const db = new DatabaseSync(old.file);
    for (const c of [cup, league]) {
      const s = JSON.parse((db.prepare('SELECT settings FROM competitions WHERE id = ?').get(c) as { settings: string }).settings);
      delete s.stages;
      db.prepare('UPDATE competitions SET state = NULL, settings = ? WHERE id = ?').run(JSON.stringify(s), c);
    }
    db.prepare('UPDATE matches SET stage = NULL, tie = NULL').run();
    db.close();
    await old.start();
    try {
      await gabe.ok('POST', '/auth/login', { name: 'Gabe', pin: '1234' });
      let c = await gabe.ok('GET', `/competitions/${cup}`);
      expect(c.settings.stages).toHaveLength(1);
      expect(c.settings.stages[0]).toMatchObject({ type: 'single_elim', draw: 'sequential' });
      expect(c.stage).toBe(0);
      const [m] = c.matches.filter((x: M) => x.status === 'scheduled');
      expect(m).toMatchObject({ stage: 0, tie: 'r1-1' }); // the first seed had the bye
      await gabe.ok('POST', `/matches/${m.id}/walkover`, { winner: m.away.id });
      c = await gabe.ok('GET', `/competitions/${cup}`);
      const [final] = c.matches.filter((x: M) => x.status === 'scheduled');
      expect([final.home.id, final.away.id]).toEqual([ids[0], m.away.id]);
      const l = await gabe.ok('GET', `/competitions/${league}`);
      expect(l.settings.stages[0]).toMatchObject({ type: 'round_robin', legs: 2 });
      expect(l.stage).toBe(-1);
    } finally {
      await old.dispose();
    }
  });
});

describe('open play and ladder rules', () => {
  const arrange = (c: Coach, home: number, away: number, comp: number) => c.call('POST', '/matches', { homeTeamId: home, awayTeamId: away, competitionId: comp });

  it('stops the same pairing more than N games in a row', async () => {
    const id = await make([stage('open', { maxInARow: 2 })], {}, T.slice(0, 3));
    for (let n = 0; n < 2; n++) await walkover({ id: (await arrange(ana, T[0], T[1], id)).data.id } as M, T[0]);
    refused(await arrange(ana, T[1], T[0], id), 400, 'last 2 games against this opponent');
    await walkover({ id: (await arrange(ana, T[0], T[2], id)).data.id } as M, T[0]);
    // T[0] has played someone else in between; T[1] has not, so it still may not
    refused(await arrange(ana, T[0], T[1], id), 400, 'last 2 games against this opponent');
    await walkover({ id: (await arrange(ana, T[1], T[2], id)).data.id } as M, T[1]);
    expect((await arrange(ana, T[0], T[1], id)).status).toBe(200);
  });

  it('keeps games within a Team Value gap', async () => {
    const big = (await ana.ok('POST', '/teams', teamBody('Big Orcs', 'orc', HYBRID, times(9, lineman('orc'))))).id as number;
    const tight = await make([stage('open', { maxTvGap: 50 })], {}, [T[0], big]);
    refused(await arrange(ana, T[0], big, tight), 400, 'this competition allows at most 50k');
    const loose = await make([stage('open', { maxTvGap: 200 })], {}, [T[0], big]);
    expect((await arrange(ana, T[0], big, loose)).status).toBe(200);
  });

  it('lets the challenged team decline: a walkover or a void game, as the stage says', async () => {
    const soft = await make([stage('ladder')], {}, [T[0], T[1]]);
    const a = (await arrange(ana, T[0], T[1], soft)).data.id as number;
    expect((await ana.ok('GET', `/matches/${a}`)).canDecline).toEqual({ isLoss: false });
    await ana.ok('POST', `/matches/${a}/decline`);
    expect((await ana.ok('GET', `/matches/${a}`)).status).toBe('void');
    refused(await ana.post(`/matches/${a}/decline`), 400, 'void');

    const hard = await make([stage('open', { declineIsLoss: true })], { maxTeamsPerCoach: 0 }, [T[0], bobTeam]);
    const b = (await arrange(bob, bobTeam, T[0], hard)).data.id as number;
    expect((await bob.ok('GET', `/matches/${b}`)).canDecline).toBeNull();
    refused(await bob.post(`/matches/${b}/decline`), 403, 'the team challenged');
    expect((await ana.ok('POST', `/matches/${b}/decline`)).walkover).toBe(true);
    const m = await ana.ok('GET', `/matches/${b}`);
    expect(m).toMatchObject({ status: 'forfeit', winnerId: bobTeam });

    const league = await make([stage('round_robin')], {}, [T[0], T[1]]);
    await ana.ok('POST', `/competitions/${league}/start`);
    refused(await ana.post(`/matches/${open(await get(league))[0].id}/decline`), 400, 'open play or on a ladder');
  });
});

describe('play-offs and seeding by hand', () => {
  it('multiplies winnings in play-off games only', async () => {
    /** Plays a two-team season and its final with the same reports; returns what the final's winner earned. */
    const season = async (factor: number) => {
      const id = await make([stage('round_robin'), stage('single_elim', { qualifyPerGroup: 2, seeding: 'rank', playoff: true })], { playoffWinnings: factor }, T.slice(4, 6));
      await ana.ok('POST', `/competitions/${id}/start`);
      const [game] = open(await get(id));
      expect((await ana.ok('GET', `/matches/${game.id}`)).playoff).toBeNull();
      await ana.ok('POST', `/matches/${game.id}/report`, { report: report({}) });
      await ana.ok('POST', `/competitions/${id}/next-stage`);
      const [final] = open(await get(id));
      expect((await ana.ok('GET', `/matches/${final.id}`)).playoff).toEqual({ winnings: factor });
      await ana.ok('POST', `/matches/${final.id}/report`, { report: report({}, { knockoutWinner: 'home' }) });
      const log = (await ana.ok('GET', `/matches/${final.id}`)).outcome.summary.home as string[];
      return { earned: Number(log.find((l) => l.startsWith('Winnings'))!.replace(/\D/g, '')), log };
    };
    const normal = await season(1);
    const doubled = await season(2);
    expect(normal.earned).toBeGreaterThan(0);
    expect(doubled.earned).toBe(2 * normal.earned);
    expect(doubled.log).toContain('Play-off game: winnings x2.');
    expect(normal.log.some((l) => l.startsWith('Play-off'))).toBe(false);
  });

  it('starts a stage seeded by hand only with a full order', async () => {
    const id = await make([stage('single_elim', { seeding: 'manual' })], {}, T.slice(0, 4));
    refused(await ana.post(`/competitions/${id}/start`), 400, 'put the 4 teams in order');
    refused(await ana.post(`/competitions/${id}/start`, { order: [T[0], T[1], T[2], T[2]] }), 400, 'exactly once');
    await ana.ok('POST', `/competitions/${id}/start`, { order: [T[3], T[2], T[1], T[0]] });
    expect((await get(id)).stages[0].draws['0:1']).toEqual([T[3], T[0], T[2], T[1]]); // seeds 1 v 4, 2 v 3
  });

  it('waits for the commissioner to seed a later stage by hand', async () => {
    const id = await make([stage('round_robin'), stage('single_elim', { qualifyPerGroup: 4, seeding: 'manual' })], {}, T.slice(0, 5));
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await playOut(id);
    expect(c.nextStage.ready).toBe(true);
    const entrants: number[] = c.nextStage.entrants;
    expect(entrants).toHaveLength(4);
    refused(await ana.post(`/competitions/${id}/next-stage`), 400, 'put the 4 teams in order');
    await ana.ok('POST', `/competitions/${id}/next-stage`, { order: [...entrants].reverse() });
    c = await get(id);
    expect(c.stages[1].draws['0:1']).toEqual([entrants[3], entrants[0], entrants[2], entrants[1]]);
  });
});

describe('next season', () => {
  it('enters the teams again, with promotion and relegation between divisions', async () => {
    const id = await make([stage('round_robin', { groups: 2, groupFill: 'blocks', seeding: 'signup' })], {}, T.slice(0, 8));
    refused(await ana.post(`/competitions/${id}/next-season`, { name: 'Again' }), 400, 'Finish this competition');
    await ana.ok('POST', `/competitions/${id}/start`);
    let c = await playOut(id);
    await ana.ok('POST', `/competitions/${id}/finish`);
    c = await get(id);
    const [top, bottom] = c.stages[0].groups.map((g: any) => g.ranking as number[]);
    refused(await ana.post(`/competitions/${id}/next-season`, { name: '' }), 400, 'Name required');
    refused(await ana.post(`/competitions/${id}/next-season`, { name: 'Too many', move: 3 }), 400, 'divisions of at least 6 teams');
    const next = (await ana.ok('POST', `/competitions/${id}/next-season`, { name: 'Season 2', move: 1 })).id as number;
    let n = await get(next);
    expect(n.status).toBe('signup');
    expect(n.teams).toHaveLength(8);
    expect(n.settings.adjustments).toEqual([]);
    expect(n.presetOrder).toEqual([...top.slice(0, 3), bottom[0], top[3], ...bottom.slice(1)]);
    await ana.ok('POST', `/competitions/${next}/start`);
    n = await get(next);
    expect(n.stages[0].groups.map((g: any) => [...g.teams].sort())).toEqual([
      [...top.slice(0, 3), bottom[0]].sort(), [top[3], ...bottom.slice(1)].sort(),
    ]);
  });

  it('copies a competition without divisions as it was, and refuses promotion there', async () => {
    const id = await make([stage('single_elim')], {}, T.slice(0, 2));
    await ana.ok('POST', `/competitions/${id}/start`);
    await playOut(id);
    refused(await ana.post(`/competitions/${id}/next-season`, { name: 'Up', move: 1 }), 400, 'need a first stage of divisions');
    const next = (await ana.ok('POST', `/competitions/${id}/next-season`, { name: 'Cup 2' })).id as number;
    const n = await get(next);
    expect(n.teams.map((t: any) => t.id).sort()).toEqual(T.slice(0, 2).sort());
    expect(n.settings.stages[0].type).toBe('single_elim');
    expect(n.presetOrder).toBeNull();
    refused(await ana.post('/competitions/99999/next-season', { name: 'x' }), 404);
  });
});

describe('squads', () => {
  it('adds up squad results and keeps squad-mates apart in Swiss pairings', async () => {
    const id = await make([stage('swiss', { rounds: 3 })], {}, T.slice(0, 8));
    // a squad listing a team that is not entered keeps only its entered teams
    await ana.ok('PUT', `/competitions/${id}`, { settings: { squads: [
      { name: 'Reds', teamIds: [T[0], T[1], T[2], T[3], T[12]] }, { name: 'Blues', teamIds: [T[4], T[5], T[6], T[7]] },
    ] } });
    let c = await get(id);
    expect(c.settings.squads[0].teamIds).toEqual(T.slice(0, 4));
    await ana.ok('POST', `/competitions/${id}/start`);
    const squadOf = (t: number) => (T.indexOf(t) < 4 ? 'Reds' : 'Blues');
    for (let round = 0; round < 3; round++) {
      c = await get(id);
      for (const m of open(c)) {
        expect(squadOf(m.home.id), `round ${round + 1}`).not.toBe(squadOf(m.away.id));
        await walkover(m, T.indexOf(m.home.id) < 4 ? m.home.id : m.away.id);
      }
    }
    c = await get(id);
    expect(c.squads.map((q: any) => [q.name, q.won, q.lost])).toEqual([['Reds', 12, 0], ['Blues', 0, 12]]);
    expect(c.squads[0].points).toBe(36);
  });
});

describe('tournament series', () => {
  it('adds up finishing places across events, by coach or by team, counting the best N', async () => {
    const cup = await make([stage('single_elim', { thirdPlace: true })], {}, T.slice(0, 4));
    await ana.ok('POST', `/competitions/${cup}/start`);
    await playOut(cup); // the lowest team id wins every game
    const league = await make([stage('round_robin')], { maxTeamsPerCoach: 0 }, [T[0], bobTeam]);
    await ana.ok('POST', `/competitions/${league}/start`);
    await playOut(league, (m) => (m.home.id === bobTeam || m.away.id === bobTeam ? bobTeam : m.home.id));
    const unstarted = await make([stage('round_robin')], {}, T.slice(0, 2));

    refused(await ana.post('/series', { name: '' }), 400, 'Name required');
    refused(await ana.post('/series', { name: 'X', settings: { competitionIds: [99999] } }), 400, 'not found');
    refused(await bob.post('/series', { name: 'Mine' }), 403);
    const id = (await ana.ok('POST', '/series', { name: 'Summer series', settings: { competitionIds: [cup, league, unstarted], points: [10, 6, 4, 2], participation: 1, by: 'team' } })).id as number;
    let s = await ana.ok('GET', `/series/${id}`);
    expect(s.competitions.map((c: any) => c.id)).toEqual([cup, league, unstarted]);
    const total = (t: number) => s.table.find((r: any) => r.teamId === t)?.total;
    // the cup: lowest ids first; the league: Bob's team won, T[0] second
    const cupOrder = [...T.slice(0, 4)].sort((a, b) => a - b);
    expect(total(cupOrder[0])).toBe(11 + 7);
    expect(total(bobTeam)).toBe(11);
    expect(total(cupOrder[3])).toBe(3);

    // by coach: Ana's best team in each event
    await ana.ok('PUT', `/series/${id}`, { settings: { by: 'coach', best: 1 } });
    s = await ana.ok('GET', `/series/${id}`);
    const anaRow = s.table.find((r: any) => r.coachName === 'Ana');
    expect(anaRow.results.map((r: any) => r.place)).toEqual([1, 2]);
    expect(anaRow.total).toBe(11);
    expect(anaRow.results.find((r: any) => !r.counted).points).toBe(7);
    expect(s.table[0].coachName).toBe('Ana');
    expect((await ana.ok('GET', '/series')).find((x: any) => x.id === id)).toEqual({ id, name: 'Summer series', events: 3 });
    refused(await ana.put('/series/99999', { name: 'x' }), 404);
    refused(await ana.call('GET', '/series/99999'), 404);
    await ana.ok('DELETE', `/series/${id}`);
    refused(await ana.call('GET', `/series/${id}`), 404);
  });
});
