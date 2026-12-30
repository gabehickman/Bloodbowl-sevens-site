import { describe, expect, it } from 'vitest';
import {
  applyBoardAction, comparePitch, expireTurn, newBoard, normalizeBoard, passRange, pieceColors, pitchTally, rollDice, squaresUnder, tackleZones, BLOCK_FACES,
  type ActContext, type BoardState,
} from '../src/shared/board.ts';

const roster = {
  home: Array.from({ length: 9 }, (_, i) => ({ id: `h${i}`, label: `#${i + 1} Home ${i}` })),
  away: Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, label: `#${i + 1} Away ${i}` })),
};
const H: ActContext = { side: 'home', who: 'Ana', roster, rng: () => 0.5, now: 't' };
const A: ActContext = { ...H, side: 'away', who: 'Bob' };

describe('virtual pitch', () => {
  it('sets up a Sevens pitch with seven circles a side in their own halves', () => {
    const b = newBoard(7, { home: 2, away: 1 });
    expect([b.length, b.width]).toEqual([20, 11]);
    expect(b.pieces.filter((p) => p.side === 'home')).toHaveLength(7);
    expect(b.pieces.filter((p) => p.side === 'home').every((p) => p.x! < 10)).toBe(true);
    expect(b.pieces.filter((p) => p.side === 'away').every((p) => p.x! >= 10)).toBe(true);
    expect(new Set(b.pieces.map((p) => `${p.x},${p.y}`)).size).toBe(14);
    const big = newBoard(11, { home: 0, away: 0 });
    expect([big.length, big.width]).toEqual([26, 15]);
    expect(new Set(big.pieces.map((p) => `${p.x},${p.y}`)).size).toBe(22);
  });

  it('assigns players, swaps duplicates and auto-fills', () => {
    let b = newBoard(7, { home: 0, away: 0 });
    b = applyBoardAction(b, { type: 'assign', pieceId: 'h1', playerId: 'h3' }, H);
    b = applyBoardAction(b, { type: 'assign', pieceId: 'h2', playerId: 'h3' }, H);
    expect(b.pieces.find((p) => p.id === 'h1')!.playerId).toBeNull();
    expect(b.pieces.find((p) => p.id === 'h2')!.playerId).toBe('h3');
    expect(() => applyBoardAction(b, { type: 'assign', pieceId: 'h1', playerId: 'a1' }, H)).toThrow(/active roster/);
    expect(() => applyBoardAction(b, { type: 'assign', pieceId: 'a1', playerId: 'a1' }, H)).toThrow(/your own/);
    b = applyBoardAction(b, { type: 'auto_assign' }, H);
    const ids = b.pieces.filter((p) => p.side === 'home').map((p) => p.playerId);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(7);
  });

  it('moves pieces, carries the ball, uses dugouts and undoes', () => {
    let b = newBoard(7, { home: 0, away: 0 });
    const away1 = b.pieces.find((p) => p.id === 'a1')!;
    expect(() => applyBoardAction(b, { type: 'move', pieceId: 'h1', x: away1.x!, y: away1.y! }, H)).toThrow(/taken/);
    expect(() => applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 20, y: 0 }, H)).toThrow(/off the pitch/);
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 9, y: 5 }, H);
    b = applyBoardAction(b, { type: 'carry', pieceId: 'h1' }, A);
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 12, y: 4 }, H);
    expect(b.ball).toEqual({ x: 12, y: 4 });
    b = applyBoardAction(b, { type: 'status', pieceId: 'h1', status: 'prone' }, H);
    expect(b.carrier).toBeNull();
    expect(b.ball).toEqual({ x: 12, y: 4 });
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'h1', box: 'ko' }, H);
    expect(b.pieces.find((p) => p.id === 'h1')).toMatchObject({ x: null, dugout: 'ko' });
    expect(() => applyBoardAction(b, { type: 'undo' }, A)).toThrow(/opponent/);
    b = applyBoardAction(b, { type: 'undo' }, H);
    expect(b.pieces.find((p) => p.id === 'h1')).toMatchObject({ x: 12, y: 4, dugout: null, status: 'prone' });
    expect(b.log.at(-1)!.text).toMatch(/undid/);
  });

  it('tracks turns, halves, score and re-rolls; stunned players recover at the end of their turn', () => {
    let b: BoardState = newBoard(7, { home: 2, away: 1 });
    expect(() => applyBoardAction(b, { type: 'end_turn' }, A)).toThrow(/your turn/);
    b = applyBoardAction(b, { type: 'status', pieceId: 'h2', status: 'stunned' }, H);
    b = applyBoardAction(b, { type: 'end_turn' }, H);
    expect(b.active).toBe('away');
    expect(b.turns.home).toBe(1);
    // Stunned in their own turn: still Stunned through the opponent's turn and their own next turn
    expect(b.pieces.find((p) => p.id === 'h2')!.status).toBe('stunned');
    // h3 is Stunned during away's turn: it begins home's next turn Stunned and recovers at its end
    b = applyBoardAction(b, { type: 'status', pieceId: 'h3', status: 'stunned' }, A);
    b = applyBoardAction(b, { type: 'end_turn' }, A);
    b = applyBoardAction(b, { type: 'end_turn' }, H);
    expect(b.pieces.find((p) => p.id === 'h2')!.status).toBe('prone');
    expect(b.pieces.find((p) => p.id === 'h3')!.status).toBe('prone'); // began home's turn Stunned
    b = applyBoardAction(b, { type: 'set_active', side: 'away' }, A);
    b = applyBoardAction(b, { type: 'reroll', side: 'away', delta: -1 }, A);
    b = applyBoardAction(b, { type: 'score', side: 'away', delta: 1 }, A);
    expect(b.score).toEqual([0, 1]);
    expect(b.rerolls.away).toBe(0);
    b = applyBoardAction(b, { type: 'next_half' }, A);
    expect(b.half).toBe(2);
    expect(b.turns).toEqual({ home: 0, away: 0 });
  });

  it('rolls dice on the server', () => {
    let n = 0;
    const seq = () => [0, 0.99, 0.5][n++ % 3];
    expect(rollDice('d6', 3, seq)).toEqual(['1', '6', '4']);
    expect(rollDice('block', 2, () => 0.99)).toEqual([BLOCK_FACES[5], BLOCK_FACES[5]]);
    expect(rollDice('2d6', 1, () => 0)).toEqual(['1', '1', '= 2']);
    expect(rollDice('scatter', 1, () => 0)[0]).toMatch(/^1 /);
    const b = applyBoardAction(newBoard(7, { home: 0, away: 0 }), { type: 'roll', kind: 'block', count: 2 }, H);
    expect(b.log.at(-1)!.dice!.results).toHaveLength(2);
    expect(b.undo).toHaveLength(0);
  });

  it('switches the away colour when the primaries clash', () => {
    const c = pieceColors({ primary: '#8f1414', secondary: '#d6a83a' }, { primary: '#901515', secondary: '#1d3f8f' });
    expect(c.away.fill).toBe('#1d3f8f');
    const d = pieceColors({ primary: '#8f1414', secondary: '#000000' }, { primary: '#2e6a2c', secondary: '#ffffff' });
    expect(d.away.fill).toBe('#2e6a2c');
  });

  const ready = () => {
    let b = newBoard(7, { home: 1, away: 1 });
    b = applyBoardAction(b, { type: 'auto_assign' }, H);
    return applyBoardAction(b, { type: 'auto_assign' }, A);
  };
  const at = (b: BoardState, id: string) => b.pieces.find((p) => p.id === id)!;

  it('credits Star Player Point actions to players; a touchdown also scores', () => {
    let b = ready();
    expect(() => applyBoardAction(newBoard(7, { home: 0, away: 0 }), { type: 'award', pieceId: 'h1', kind: 'td' }, H)).toThrow(/Assign a player/);
    expect(() => applyBoardAction(b, { type: 'award', pieceId: 'a1', kind: 'td' }, H)).toThrow(/your own/);
    expect(() => applyBoardAction(b, { type: 'award', pieceId: 'h1', kind: 'mvp' as never }, H)).toThrow(/Unknown Star Player/);
    b = applyBoardAction(b, { type: 'award', pieceId: 'h1', kind: 'td' }, H);
    b = applyBoardAction(b, { type: 'award', pieceId: 'h1', kind: 'cmp' }, H);
    b = applyBoardAction(b, { type: 'award', pieceId: 'h2', kind: 'kill' }, H);
    b = applyBoardAction(b, { type: 'award', pieceId: 'a3', kind: 'int' }, A);
    b = applyBoardAction(b, { type: 'award', pieceId: 'a3', kind: 'ttm' }, A);
    b = applyBoardAction(b, { type: 'award', pieceId: 'a3', kind: 'cas' }, A);
    expect(b.score).toEqual([1, 0]);
    expect(b.log.at(-6)!.text).toMatch(/Touchdown for the home team: 1–0! New drive/);
    const t = pitchTally(b);
    expect(t.score).toEqual([1, 0]);
    expect(t.events).toBe(6);
    expect(t.players.home[at(b, 'h1').playerId!]).toMatchObject({ td: 1, cmp: 1, cas: 0 });
    expect(t.players.home[at(b, 'h2').playerId!]).toMatchObject({ cas: 1, kills: 1 });
    expect(t.players.away[at(b, 'a3').playerId!]).toMatchObject({ int: 1, ttm: 1, cas: 1, kills: 0 });
    // removing: only by that player's coach; taking back a touchdown lowers the score
    const td = b.events.find((e) => e.kind === 'td')!;
    expect(() => applyBoardAction(b, { type: 'unaward', eventId: td.id }, A)).toThrow(/coach/);
    expect(() => applyBoardAction(b, { type: 'unaward', eventId: 999 }, H)).toThrow(/gone/);
    b = applyBoardAction(b, { type: 'unaward', eventId: td.id }, H);
    expect(b.score).toEqual([0, 0]);
    expect(b.log.at(-1)!.text).toMatch(/removed a Touchdown from #1 Home 0/);
    // an event whose player has left the roster still comes off
    b = applyBoardAction(b, { type: 'unaward', eventId: b.events.find((e) => e.kind === 'cmp')!.id }, { ...H, roster: { home: [], away: [] } });
    expect(b.log.at(-1)!.text).toMatch(/from a player/);
    // undo brings an award back
    b = applyBoardAction(b, { type: 'undo' }, H);
    expect(b.events.some((e) => e.kind === 'cmp')).toBe(true);
  });

  it('marks players as moved: locked in place until the turn changes', () => {
    let b = ready();
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 4, y: 3 }, H);
    b = applyBoardAction(b, { type: 'moved', pieceId: 'h1', moved: true }, H);
    expect(at(b, 'h1').moved).toBe(true);
    expect(() => applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 3, y: 4 }, H)).toThrow(/already moved/);
    expect(() => applyBoardAction(b, { type: 'moved', pieceId: 'a1', moved: true }, H)).toThrow(/your own/);
    b = applyBoardAction(b, { type: 'moved', pieceId: 'h1', moved: false }, H);
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 3, y: 4 }, H);
    b = applyBoardAction(b, { type: 'moved', pieceId: 'h1', moved: true }, H);
    b = applyBoardAction(b, { type: 'moved', pieceId: 'h2', moved: true }, H);
    b = applyBoardAction(b, { type: 'end_turn' }, H);
    expect(b.pieces.some((p) => p.moved)).toBe(false);
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'a1', box: 'reserves' }, A);
    expect(() => applyBoardAction(b, { type: 'moved', pieceId: 'a1', moved: true }, A)).toThrow(/on the pitch/);
    b = applyBoardAction(b, { type: 'moved', pieceId: 'a2', moved: true }, A);
    b = applyBoardAction(b, { type: 'set_active', side: 'home' }, A);
    expect(b.pieces.some((p) => p.moved)).toBe(false);
    b = applyBoardAction(b, { type: 'moved', pieceId: 'h2', moved: true }, H);
    b = applyBoardAction(b, { type: 'next_half' }, H);
    expect(b.pieces.some((p) => p.moved)).toBe(false);
  });

  it('lets the coach whose turn it is push, knock down and injure opposing players', () => {
    let b = ready();
    const a1 = at(b, 'a1');
    b = applyBoardAction(b, { type: 'move', pieceId: 'a1', x: a1.x! + 1, y: a1.y! }, H);
    expect(b.log.at(-1)!.text).toMatch(/pushed #1 Away 0 to square/);
    b = applyBoardAction(b, { type: 'status', pieceId: 'a1', status: 'stunned' }, H);
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'a2', box: 'cas' }, H);
    expect(() => applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 0, y: 0 }, A)).toThrow(/on your own turn/);
  });

  it('runs a turn clock that restarts each turn and only ends turns when told to', () => {
    const t0 = '2026-12-10T20:00:00.000Z';
    const ctx = (c: ActContext, now: string) => ({ ...c, now });
    let b = ready();
    expect(b.timer).toEqual({ seconds: 240, force: false, startedAt: null });
    expect(expireTurn(b, new Date('2027-01-01'))).toBeNull(); // not started, and not forced
    b = applyBoardAction(b, { type: 'timer_start' }, ctx(H, t0));
    expect(b.timer.startedAt).toBe(t0);
    expect(expireTurn(b, new Date('2026-12-10T21:00:00Z'))).toBeNull(); // a reminder only
    expect(() => applyBoardAction(b, { type: 'timer', seconds: -1, force: true }, H)).toThrow(/between/);
    expect(() => applyBoardAction(b, { type: 'timer', seconds: NaN, force: true }, H)).toThrow(/between/);
    b = applyBoardAction(b, { type: 'timer', seconds: 0, force: true }, H);
    expect(b.timer).toMatchObject({ seconds: 0, force: false });
    expect(b.log.at(-1)!.text).toMatch(/counts up/);
    b = applyBoardAction(b, { type: 'timer', seconds: 90, force: false }, H);
    expect(b.log.at(-1)!.text).toMatch(/1:30 \(a reminder only\)/);
    b = applyBoardAction(b, { type: 'timer', seconds: 120, force: true }, H);
    expect(b.log.at(-1)!.text).toMatch(/2:00, and running out ends the turn/);
    b = applyBoardAction(b, { type: 'status', pieceId: 'h3', status: 'stunned' }, H);
    expect(expireTurn(b, new Date('2026-12-10T20:01:59Z'))).toBeNull();
    const out = expireTurn(b, new Date('2026-12-10T20:02:00Z'))!;
    expect(out.active).toBe('away');
    expect(out.turns.home).toBe(1);
    expect(out.timer.startedAt).toBe('2026-12-10T20:02:00.000Z');
    expect(at(out, 'h3').status).toBe('stunned'); // Stunned during this turn: stays down through the next
    expect(out.log.at(-1)).toMatchObject({ who: 'Turn clock', text: 'ran out: turn 1 is over.' });
    expect(b.active).toBe('home'); // the input is untouched
    // ending the turn by hand restarts the clock too
    b = applyBoardAction(b, { type: 'end_turn' }, ctx(H, '2026-12-10T20:01:00.000Z'));
    expect(b.timer.startedAt).toBe('2026-12-10T20:01:00.000Z');
  });

  it('measures passes with the range ruler and finds the squares it crosses', () => {
    expect(passRange({ x: 5, y: 5 }, { x: 8, y: 5 })).toEqual({ band: 'quick', distance: 3 });
    expect(passRange({ x: 5, y: 5 }, { x: 8, y: 6 }).band).toBe('quick');
    expect(passRange({ x: 5, y: 5 }, { x: 8, y: 7 }).band).toBe('short');
    expect(passRange({ x: 0, y: 0 }, { x: 6, y: 0 }).band).toBe('short');
    expect(passRange({ x: 0, y: 0 }, { x: 10, y: 0 }).band).toBe('long');
    expect(passRange({ x: 0, y: 0 }, { x: 13, y: 0 }).band).toBe('bomb');
    expect(passRange({ x: 0, y: 0 }, { x: 14, y: 0 }).band).toBe('out');
    expect(squaresUnder({ x: 2, y: 2 }, { x: 6, y: 2 })).toEqual([{ x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }]);
    expect(squaresUnder({ x: 2, y: 2 }, { x: 2, y: 5 })).toEqual([{ x: 2, y: 3 }, { x: 2, y: 4 }]);
    // a diagonal touches the corners of its neighbours too
    expect(squaresUnder({ x: 0, y: 0 }, { x: 2, y: 2 })).toEqual([{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 1 }]);
    expect(squaresUnder({ x: 6, y: 1 }, { x: 2, y: 3 }).length).toBeGreaterThan(2);
    let b = ready();
    expect(() => applyBoardAction(b, { type: 'ruler', from: { x: 1, y: 1 }, to: { x: 1, y: 1 } }, H)).toThrow(/different/);
    expect(() => applyBoardAction(b, { type: 'ruler', from: { x: 1, y: 1 }, to: { x: 99, y: 1 } }, H)).toThrow(/off the pitch/);
    expect(() => applyBoardAction(b, { type: 'ruler' } as never, H)).toThrow(/off the pitch/);
    b = applyBoardAction(b, { type: 'ruler', from: { x: 1, y: 1 }, to: { x: 8, y: 1 } }, H);
    expect(b.ruler).toEqual({ from: { x: 1, y: 1 }, to: { x: 8, y: 1 }, side: 'home' });
    expect(b.log.at(-1)!.text).toMatch(/a Long Pass from square 2-2 to square 9-2/);
    b = applyBoardAction(b, { type: 'ruler', from: { x: 0, y: 0 }, to: { x: 19, y: 0 } }, H);
    expect(b.log.at(-1)!.text).toMatch(/out of range/);
    b = applyBoardAction(b, { type: 'ruler_clear' }, H);
    expect(b.ruler).toBeNull();
    b = applyBoardAction(b, { type: 'ruler', from: { x: 1, y: 1 }, to: { x: 2, y: 1 } }, H);
    b = applyBoardAction(b, { type: 'end_turn' }, H);
    expect(b.ruler).toBeNull();
  });

  it('shows the tackle zones of standing players', () => {
    let b = ready();
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 0, y: 0 }, H);
    b = applyBoardAction(b, { type: 'move', pieceId: 'h2', x: 2, y: 0 }, H);
    b = applyBoardAction(b, { type: 'status', pieceId: 'h3', status: 'prone' }, H);
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'h4', box: 'reserves' }, H);
    const z = tackleZones(b);
    expect(z.home.get('1,0')).toBe(2); // between the two
    expect(z.home.get('0,1')).toBe(1);
    expect(z.home.has('-1,0')).toBe(false);
    // prone players and players in the dugout have no tackle zone
    const lone = tackleZones({ ...b, pieces: b.pieces.filter((p) => p.id === 'h3' || p.id === 'h4') });
    expect(lone.home.size + lone.away.size).toBe(0);
    expect(z.away.size).toBeGreaterThan(0);
  });

  it('scatters, bounces and deviates the ball, and throws it back in', () => {
    const dice = (...faces: number[]) => { let i = 0; return () => (faces[i++] - 0.5) / 8; };
    const d6 = (...faces: number[]) => { let i = 0; return () => (faces[i++] - 0.5) / 6; };
    let b = ready();
    expect(() => applyBoardAction(b, { type: 'scatter', mode: 'bounce' }, H)).toThrow(/ball on the pitch/);
    expect(() => applyBoardAction(b, { type: 'throw_in' }, H)).toThrow(/ball on the pitch/);
    b = applyBoardAction(b, { type: 'ball', x: 10, y: 5 }, H);
    expect(() => applyBoardAction(b, { type: 'scatter', mode: 'sideways' as never }, H)).toThrow(/Unknown scatter/);
    expect(() => applyBoardAction(b, { type: 'throw_in' }, H)).toThrow(/edge of the pitch/);
    // bounce: one D8, one square (5 = right)
    b = applyBoardAction(b, { type: 'scatter', mode: 'bounce' }, { ...H, rng: dice(5) });
    expect(b.ball).toEqual({ x: 11, y: 5 });
    expect(b.log.at(-1)!.dice).toEqual({ kind: 'scatter', results: ['5 →'] });
    // an inaccurate pass scatters three times (2 up, 2 up, 4 left)
    b = applyBoardAction(b, { type: 'scatter', mode: 'scatter' }, { ...H, rng: dice(2, 2, 4) });
    expect(b.ball).toEqual({ x: 10, y: 3 });
    expect(b.log.at(-1)!.text).toMatch(/The pass scattered: 2 ↑, 2 ↑, 4 ←\. It lands in square 11-4/);
    // a Sevens kick deviates D8 direction, the lower of 2D6 squares: 7 (down), 6 and 6 runs off the pitch at the bottom edge
    b = applyBoardAction(b, { type: 'scatter', mode: 'deviate' }, { ...H, rng: (() => { const f = [(7 - 0.5) / 8, (6 - 0.5) / 6, (6 - 0.5) / 6]; let i = 0; return () => f[i++]; })() });
    expect(b.ball).toEqual({ x: 10, y: 9 });
    expect(b.log.at(-1)!.text).toMatch(/Sevens: the lower of 6 and 6/);
    // with 11 players a side the kick goes one D6: 7 for 2 squares
    const core = applyBoardAction({ ...b, ball: { x: 10, y: 3 } }, { type: 'scatter', mode: 'deviate' }, { ...H, playersOnPitch: 11, rng: (() => { const f = [(7 - 0.5) / 8, (2 - 0.5) / 6]; let i = 0; return () => f[i++]; })() });
    expect(core.ball).toEqual({ x: 10, y: 5 });
    expect(core.log.at(-1)!.dice!.results).toEqual(['7 ↓', '2']);
    // Sevens: the lower die wins
    const low = applyBoardAction({ ...b, ball: { x: 10, y: 3 } }, { type: 'scatter', mode: 'deviate' }, { ...H, rng: (() => { const f = [(7 - 0.5) / 8, (5 - 0.5) / 6, (2 - 0.5) / 6]; let i = 0; return () => f[i++]; })() });
    expect(low.ball).toEqual({ x: 10, y: 5 });
    b = applyBoardAction(b, { type: 'scatter', mode: 'bounce' }, { ...H, rng: dice(7) });
    expect(b.ball).toEqual({ x: 10, y: 10 });
    b = applyBoardAction(b, { type: 'scatter', mode: 'bounce' }, { ...H, rng: dice(7) });
    expect(b.ball).toEqual({ x: 10, y: 10 });
    expect(b.log.at(-1)!.text).toMatch(/out of bounds: throw it in from square 11-11/);
    // throw-in from the bottom edge, 11 a side: 3-4 straight back in (up), 2D6 squares
    const thrown = applyBoardAction(b, { type: 'throw_in' }, { ...H, playersOnPitch: 11, rng: d6(3, 2, 1) });
    expect(thrown.ball).toEqual({ x: 10, y: 8 }); // 3 squares, the edge square counting as the first
    expect(thrown.log.at(-1)!.dice!.results).toEqual(['3 ↑', '2', '1', '= 3']);
    // Sevens: D6 + 2 squares
    b = applyBoardAction(b, { type: 'throw_in' }, { ...H, rng: d6(3, 1) });
    expect(b.ball).toEqual({ x: 10, y: 8 });
    expect(b.log.at(-1)!.dice!.results).toEqual(['3 ↑', '1', '+2 = 3']);
    expect(b.log.at(-1)!.text).toMatch(/Sevens: D6\+2/);
    // a ball landing on a player says so
    const h1 = at(b, 'h1');
    b = applyBoardAction(b, { type: 'ball', x: h1.x! - 1, y: h1.y! }, H);
    b = applyBoardAction(b, { type: 'scatter', mode: 'bounce' }, { ...H, rng: dice(5) });
    expect(b.log.at(-1)!.text).toMatch(/on #1 Home 0/);
    // carried balls do not scatter
    b = applyBoardAction(b, { type: 'carry', pieceId: 'h1' }, H);
    expect(() => applyBoardAction(b, { type: 'scatter', mode: 'bounce' }, H)).toThrow(/holding the ball/);
    expect(() => applyBoardAction(b, { type: 'throw_in' }, H)).toThrow(/holding the ball/);
    // every edge: top (1-2 diagonal), left end, right end
    const edge = (x: number, y: number, faces: number[]) => {
      let e = applyBoardAction(ready(), { type: 'ball', x, y }, H);
      e = applyBoardAction(e, { type: 'throw_in' }, { ...H, playersOnPitch: 11, rng: d6(...faces) });
      return e.ball;
    };
    // (the edge square counts as the first of the squares rolled)
    expect(edge(5, 0, [1, 1, 1])).toEqual({ x: 4, y: 1 });
    expect(edge(0, 5, [6, 1, 1])).toEqual({ x: 1, y: 6 });
    expect(edge(19, 5, [3, 1, 2])).toEqual({ x: 17, y: 5 });
    // a throw-in that flies out again stops at the edge
    expect(edge(5, 0, [3, 6, 6])).toEqual({ x: 5, y: 10 });
  });

  it('upgrades boards saved before the newer tools', () => {
    const old = newBoard(7, { home: 0, away: 0 }) as Partial<BoardState>;
    delete old.events; delete old.eventSeq; delete old.timer; delete old.ruler;
    const b = normalizeBoard(old as BoardState);
    expect(b).toMatchObject({ events: [], eventSeq: 0, ruler: null, timer: { seconds: 240, force: false, startedAt: null } });
    const withEvents = normalizeBoard({ ...b, eventSeq: undefined as never, events: [{ id: 4, side: 'home', playerId: 'h1', kind: 'td', half: 1, turn: 1 }] });
    expect(withEvents.eventSeq).toBe(4);
  });

  it('compares a match report with what the pitch recorded', () => {
    let b = ready();
    b = applyBoardAction(b, { type: 'award', pieceId: 'h1', kind: 'td' }, H);
    b = applyBoardAction(b, { type: 'award', pieceId: 'h2', kind: 'kill' }, H);
    b = applyBoardAction(b, { type: 'score', side: 'away', delta: 1 }, A); // a TD nobody was credited with
    const pitch = pitchTally(b);
    const names = { home: { h0: '#1 Ana', h1: '#2 Ben' }, away: {} };
    const teams = { home: 'Reds', away: 'Blues' };
    const same = { home: { players: { h0: { td: 1 }, h1: { cas: 1, kills: 1 }, h2: {} } }, away: { players: { a0: { td: 1 } } } };
    expect(comparePitch(same, pitch, names, teams)).toEqual(['A player (Blues): 1 TD in the report, 0 on the pitch.']);
    const off = { home: { players: { h1: { cas: 1 } } }, away: { players: {} } };
    expect(comparePitch(off, pitch, names, teams)).toEqual([
      '#1 Ana (Reds): 0 TD in the report, 1 on the pitch.',
      '#2 Ben (Reds): 0 kills in the report, 1 on the pitch.',
      'Reds: 0 TD in the report, the pitch scoreboard shows 1.',
      'Blues: 0 TD in the report, the pitch scoreboard shows 1.',
    ]);
  });
});
