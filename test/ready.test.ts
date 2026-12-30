/**
 * Starting an online match: two different coaches both press Start the match before dice and turns unlock;
 * a practice pitch, or one coach playing both sides, starts at once; the commissioner can start without waiting.
 * Also what the league shows about it: games live on the pitch, and a report waiting for confirmation that
 * locks both rosters (with who has to confirm it).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyBoardAction, newBoard, normalizeBoard, BEFORE_START, type ActContext, type BoardAction, type BoardState } from '../src/shared/board.ts';
import { Coach, HYBRID, TestServer, lineman, refused, report, teamBody, times } from './helpers.ts';

describe('the start check, in the engine', () => {
  const fresh = () => newBoard(7, { home: 1, away: 1 }, { home: 0, away: 0 });
  const roster = { home: [], away: [] };
  const ctx = (extra: Partial<ActContext> = {}): ActContext => ({ side: 'home', who: 'Ana', roster, rng: () => 0.5, now: 't', ...extra });
  const go = (s: BoardState, action: BoardAction, extra: Partial<ActContext> = {}) => applyBoardAction(s, action, ctx(extra));

  it('refuses play before both coaches are ready, and lets set-up through', () => {
    let s = fresh();
    expect(s.started).toBe(false);
    expect(() => go(s, { type: 'roll', kind: 'd6' }, { needsReady: true })).toThrow(/both coaches press Start the match/);
    expect(BEFORE_START).toEqual(expect.arrayContaining(['note', 'reset_positions', 'move', 'auto_assign']));
    s = go(s, { type: 'note', text: 'Good luck' }, { needsReady: true });
    s = go(s, { type: 'reset_positions' }, { needsReady: true });
    expect(s.started).toBe(false);
    s = go(s, { type: 'ready', ready: true }, { needsReady: true });
    expect(s.ready).toEqual({ home: true, away: false });
    expect(s.log.at(-1)!.text).toMatch(/Waiting for the away coach/);
    expect(() => go(s, { type: 'end_turn' }, { needsReady: true, side: 'away', who: 'Bob' })).toThrow(/the away coach presses Start the match/);
    s = go(s, { type: 'ready', ready: false }, { needsReady: true });
    expect(s.log.at(-1)!.text).toMatch(/not ready after all/);
    s = go(s, { type: 'ready', ready: true }, { needsReady: true });
    s = go(s, { type: 'ready', ready: true }, { needsReady: true, side: 'away', who: 'Bob' });
    expect(s.started).toBe(true);
    expect(s.log.at(-1)!.text).toMatch(/the match starts/);
  });

  it('starts at the first action when no ready check is needed', () => {
    const s = go(fresh(), { type: 'roll', kind: 'd6' });
    expect(s.started).toBe(true);
    expect(() => go(s, { type: 'ready', ready: true }, { needsReady: true })).toThrow(/already started/);
    expect(() => go(fresh(), { type: 'ready', ready: true })).toThrow(/just start playing/);
  });

  it('keeps the start through an undo, and lets the commissioner start without waiting', () => {
    expect(() => go(fresh(), { type: 'force_start' }, { needsReady: true })).toThrow(/Only the commissioner/);
    let s = go(fresh(), { type: 'force_start' }, { needsReady: true, admin: true });
    expect(s.started).toBe(true);
    expect(s.log.at(-1)!.text).toMatch(/without waiting/);
    const piece = s.pieces.find((p) => p.side === 'home' && p.dugout === null)!;
    s = go(s, { type: 'move', pieceId: piece.id, x: 0, y: 0 }, { needsReady: true });
    s = go(s, { type: 'undo' }, { needsReady: true });
    expect(s.pieces.find((p) => p.id === piece.id)).toMatchObject({ x: piece.x, y: piece.y });
    expect(s.started).toBe(true);
    expect(() => go(s, { type: 'force_start' }, { needsReady: true, admin: true })).toThrow(/already started/);
  });

  it('reads an old saved pitch as started once anything happened on it', () => {
    const s = fresh() as Partial<BoardState> & BoardState;
    delete s.started; delete s.ready; s.seq = 4;
    expect(normalizeBoard(s)).toMatchObject({ started: true, ready: { home: false, away: false } });
  });
});

describe('the start check, over the API', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234'); // commissioner
  const bob = new Coach(srv, 'Bob', '5678');
  const cat = new Coach(srv, 'Cat', '9012');
  const team: Record<string, number> = {};
  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob, cat]) {
      await c.register();
      team[c.name] = (await c.ok('POST', '/teams', teamBody(`${c.name} Orcs`, 'orc', HYBRID, times(7, lineman('orc'))))).id;
    }
    team.Bob2 = (await bob.ok('POST', '/teams', teamBody('Bob Second', 'orc', HYBRID, times(7, lineman('orc'))))).id;
  });
  afterAll(() => srv.dispose());
  const act = (c: Coach, id: number, action: Record<string, unknown>, as?: string) => c.post(`/boards/${id}/action`, { action, as });

  it('starts a practice pitch, or one coach playing both teams, without waiting', async () => {
    const p = (await bob.ok('POST', '/practice', { homeTeamId: team.Bob, awayTeamId: team.Cat })).id;
    expect((await bob.ok('GET', `/practice/${p}`)).needsReady).toBe(false);
    await bob.ok('POST', `/practice/${p}/action`, { action: { type: 'roll', kind: 'd6' }, as: 'home' });
    const own = (await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Bob2 })).id;
    expect((await bob.ok('GET', `/boards/${own}`)).needsReady).toBe(false);
    expect((await act(bob, own, { type: 'roll', kind: 'd6' }, 'home')).status).toBe(200);
    expect((await bob.ok('GET', `/matches/${own}`)).online).toBe('live');
  });

  it('lets the commissioner start a match between two other coaches', async () => {
    const m = (await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Cat })).id;
    expect((await bob.ok('GET', `/matches/${m}`)).online).toBeNull(); // no pitch yet
    refused(await act(bob, m, { type: 'force_start' }), 400, 'Only the commissioner');
    await ana.ok('POST', `/boards/${m}/action`, { action: { type: 'force_start' }, as: 'home' });
    expect((await bob.ok('GET', `/boards/${m}`)).state.started).toBe(true);
    const dash = await cat.ok('GET', '/dashboard');
    expect(dash.live.map((x: any) => x.id)).toContain(m);
    expect(dash.myMatches.find((x: any) => x.id === m).online).toBe('live');
  });

  it("doesn't let a commissioner who plays one side confirm their own Star Player Points as the other side", async () => {
    const m = (await ana.ok('POST', '/matches', { homeTeamId: team.Ana, awayTeamId: team.Bob })).id;
    await ana.ok('POST', `/boards/${m}/action`, { action: { type: 'ready', ready: true }, as: 'home' });
    await bob.ok('POST', `/boards/${m}/action`, { action: { type: 'ready', ready: true } });
    const s = await ana.ok('GET', `/boards/${m}`);
    expect(s.ownSides).toEqual(['home']);
    expect(s.sides).toEqual(['home', 'away']);
    const p = s.state.pieces.find((x: any) => x.side === 'home' && x.playerId);
    const e = (await ana.ok('POST', `/boards/${m}/action`, { action: { type: 'award', pieceId: p.id, kind: 'cmp' }, as: 'home' })).state.events[0];
    expect(e.pending).toBe(true);
    refused(await act(ana, m, { type: 'confirm_award', eventId: e.id }, 'away'), 400, 'not the coach who entered it');
    // the coach who entered it can withdraw it
    const gone = await ana.ok('POST', `/boards/${m}/action`, { action: { type: 'unaward', eventId: e.id }, as: 'home' });
    expect(gone.state.events).toEqual([]);
    expect(gone.state.log.at(-1).text).toMatch(/withdrew a Completed pass/);
    // a pending touchdown can be withdrawn too, and play goes on
    const td = (await ana.ok('POST', `/boards/${m}/action`, { action: { type: 'award', pieceId: p.id, kind: 'td' }, as: 'home' })).state.events[0];
    const back = await ana.ok('POST', `/boards/${m}/action`, { action: { type: 'unaward', eventId: td.id }, as: 'home' });
    expect(back.state.score).toEqual([0, 0]);
    expect((await act(bob, m, { type: 'roll', kind: 'd6' })).status).toBe(200);
    // the open-match bar lists it, with the side each coach plays
    const open = await bob.ok('GET', '/live');
    expect(open.find((x: any) => x.id === m)).toMatchObject({ online: 'live', mySide: 'away', ready: { home: true, away: true } });
    expect((await cat.ok('GET', '/live')).find((x: any) => x.id === m).mySide).toBeNull();
  });

  it('lists a match waiting for one coach in the open-match bar', async () => {
    const m = (await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Cat })).id;
    await bob.ok('POST', `/boards/${m}/action`, { action: { type: 'ready', ready: true } });
    const row = (await cat.ok('GET', '/live')).find((x: any) => x.id === m);
    expect(row).toMatchObject({ online: 'waiting', mySide: 'away', ready: { home: true, away: false } });
  });

  it('says which report locks the roster, and who has to confirm it', async () => {
    const m = (await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Cat })).id;
    await bob.ok('POST', `/matches/${m}/report`, { report: report({ home: { touchdowns: 1 } }) });
    const seen = await cat.ok('GET', `/matches/${m}`);
    expect(seen.waitingFor).toMatchObject({ coachName: 'Cat' });
    expect(seen.online).toBeNull(); // a submitted match is no longer on the pitch
    const r = await bob.act(team.Bob, { type: 'buy_reroll' });
    refused(r, 409, "Bob Orcs's game against Cat Orcs is awaiting confirmation by Cat");
    expect(r.data.matchId).toBe(m);
    refused(await cat.act(team.Cat, { type: 'buy_reroll' }), 409, 'awaiting confirmation by you');
    expect((await bob.team(team.Bob)).matches.find((x: any) => x.id === m).waitingFor.coachName).toBe('Cat');
    expect((await bob.ok('GET', '/dashboard')).myMatches.find((x: any) => x.id === m).waitingFor.coachName).toBe('Cat');
    await cat.ok('POST', `/matches/${m}/confirm`);
    expect((await bob.ok('GET', `/matches/${m}`)).waitingFor).toBeNull();
  });
});
