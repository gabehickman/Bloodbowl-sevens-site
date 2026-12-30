/**
 * The automatic line-up on the virtual pitch: every circle is filled from the rosters when a pitch is made,
 * in a legal kick-off set-up, so coaches can start straight away.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lineupOrder, newBoard } from '../src/shared/board.ts';
import { setupProblems } from '../src/shared/pitchRules.ts';
import { stage } from '../src/shared/stages.ts';
import { Coach, HYBRID, lineman, position, teamBody, TestServer, times } from './helpers.ts';

describe('the automatic line-up', () => {
  const c = (id: string, number: number, value: number, st: number, ma: number) => ({ id, number: String(number), value, st, ma });

  it('starts the most valuable players, strongest at the front, and keeps the rest in Reserves by shirt number', () => {
    const players = [
      c('lineman1', 1, 50, 3, 6), c('catcher', 2, 75, 2, 8), c('bigguy', 3, 110, 5, 4),
      c('lineman2', 4, 50, 3, 6), c('blitzer', 5, 90, 3, 7), c('lineman3', 6, 50, 3, 5),
    ];
    // four start: the Big Guy, then ST 3 by speed (slowest first), the catcher last; two linemen of equal value wait
    expect(lineupOrder(players, 4)).toEqual(['bigguy', 'lineman1', 'blitzer', 'catcher', 'lineman2', 'lineman3']);
    // ties in value go to the lower shirt number
    expect(lineupOrder(players, 5).slice(0, 5)).toContain('lineman1');
    expect(lineupOrder([], 7)).toEqual([]);
  });

  it('fills the formation, then puts everyone else in Reserves', () => {
    const ids = (side: string, n: number) => Array.from({ length: n }, (_, i) => `${side}${i + 1}`);
    const b = newBoard(7, { home: 2, away: 2 }, undefined, { home: ids('H', 9), away: ids('A', 5) });
    const home = b.pieces.filter((p) => p.side === 'home');
    expect(home).toHaveLength(9);
    expect(home.slice(0, 7).every((p) => p.dugout === null && p.playerId)).toBe(true);
    expect(home.slice(7)).toMatchObject([{ id: 'h8', playerId: 'H8', dugout: 'reserves', x: null }, { id: 'h9', playerId: 'H9', dugout: 'reserves' }]);
    // a short roster leaves the last circles empty, as before
    const away = b.pieces.filter((p) => p.side === 'away');
    expect(away).toHaveLength(7);
    expect(away.filter((p) => !p.playerId).map((p) => p.id)).toEqual(['a6', 'a7']);
    for (const side of ['home', 'away'] as const) expect(setupProblems(b.pieces, side, b, 7)).toEqual([]);
    // the eleven-a-side formation is legal too
    const big = newBoard(11, { home: 0, away: 0 });
    for (const side of ['home', 'away'] as const) expect(setupProblems(big.pieces, side, big, 11)).toEqual([]);
  });
});

describe('pitches lined up by the server', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1111');
  const bob = new Coach(srv, 'Bob', '2222');
  let home = 0, away = 0, match = 0;
  beforeAll(async () => {
    await srv.start(); await ana.register(); await bob.register();
    home = (await ana.ok('POST', '/teams', teamBody('Ana Orcs', 'orc', HYBRID, [position('orc', 'blitzer'), ...times(8, lineman('orc'))]))).id;
    away = (await bob.ok('POST', '/teams', teamBody('Bob Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    const comp = (await ana.ok('POST', '/competitions', { name: 'Line-ups', rulesetId: HYBRID, stages: [stage('round_robin')], settings: { maxTeamsPerCoach: 0 } })).id;
    await ana.ok('POST', `/competitions/${comp}/join`, { teamId: home });
    await bob.ok('POST', `/competitions/${comp}/join`, { teamId: away });
    await ana.ok('POST', `/competitions/${comp}/start`, { shuffle: false });
    match = (await ana.ok('GET', `/competitions/${comp}`)).matches[0].id;
  });
  afterAll(() => srv.dispose());

  const teamData = (id: number) => JSON.parse((srv.db.prepare('SELECT data FROM teams WHERE id = ?').get(id) as { data: string }).data);

  it('lines both teams up when the pitch is first opened, leaving out players who miss the game', async () => {
    // one of Ana's linemen is due to miss this game
    const t = teamData(home);
    const out = t.players[8];
    out.missNextGame = true;
    srv.db.prepare('UPDATE teams SET data = ? WHERE id = ?').run(JSON.stringify(t), home);
    const s = (await ana.ok('GET', `/boards/${match}`)).state;
    const mine = s.pieces.filter((p: any) => p.side === 'home');
    expect(mine).toHaveLength(8); // 7 on the pitch and 1 in Reserves; the injured player gets no circle
    expect(mine.filter((p: any) => p.dugout === 'reserves')).toHaveLength(1);
    expect(mine.some((p: any) => p.playerId === out.id)).toBe(false);
    // the Blitzer is the most valuable player, so starts
    const blitzer = t.players[0].id;
    expect(mine.find((p: any) => p.playerId === blitzer).dugout).toBeNull();
    expect(s.pieces.filter((p: any) => p.side === 'away' && p.playerId)).toHaveLength(7);
  });

  it('lines up a pitch made before line-ups were automatic, as long as nobody has touched it', async () => {
    const blank = newBoard(7, { home: 0, away: 0 });
    srv.db.prepare('UPDATE boards SET state = ? WHERE match_id = ?').run(JSON.stringify(blank), match);
    let s = (await bob.ok('GET', `/boards/${match}`)).state;
    expect(s.pieces.filter((p: any) => p.side === 'away' && p.playerId)).toHaveLength(7);
    // once a coach has used it, an empty circle stays empty
    await bob.ok('POST', `/boards/${match}/action`, { action: { type: 'assign', pieceId: 'a1', playerId: null } });
    s = (await bob.ok('GET', `/boards/${match}`)).state;
    expect(s.pieces.find((p: any) => p.id === 'a1').playerId).toBeNull();
  });

  it('includes players who miss the game on a practice pitch', async () => {
    const id = (await ana.ok('POST', '/practice', { homeTeamId: home, awayTeamId: away })).id;
    const s = (await ana.ok('GET', `/practice/${id}`)).state;
    expect(s.pieces.filter((p: any) => p.side === 'home' && p.playerId)).toHaveLength(9);
  });
});
