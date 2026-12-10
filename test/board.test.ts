import { describe, expect, it } from 'vitest';
import { applyBoardAction, newBoard, pieceColors, rollDice, BLOCK_FACES, type ActContext, type BoardState } from '../src/shared/board.ts';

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
    expect(b.pieces.find((p) => p.id === 'h2')!.status).toBe('prone');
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
});
