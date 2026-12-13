/**
 * Pushes on the virtual pitch (BB2025 "Pushed Players", "Chain Pushes", "Pushed into the Crowd",
 * "Follow-up") and the skills that change them: Dodge on a Stumble, Block and Wrestle on a Both Down,
 * Stand Firm, Sidestep, Grab, Fend, Frenzy and Juggernaut.
 */
import { describe, expect, it } from 'vitest';
import { applyBoardAction, newBoard, type ActContext, type BoardState } from '../src/shared/board.ts';
import { freeAround, profileKey, pushChoice, pushSquares, type PitchProfile } from '../src/shared/pitchRules.ts';

const prof = (o: Partial<PitchProfile> = {}): PitchProfile => ({ ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [], niggles: 0, ...o });
const dice = (...faces: number[]) => { const q = [...faces]; return () => { const f = q.shift(); if (f == null) throw new Error('out of dice'); return f; }; };
const face = (f: number, sides = 6) => (f - 0.5) / sides;
const d = (...f: number[]) => dice(...f.map((x) => face(x)));
/** Block die faces: 1 Player Down, 2 Both Down, 3–4 Push, 5 Stumble, 6 POW. */
const BLOCK = { pd: 1, bd: 2, push: 3, stumble: 5, pow: 6 };
const roster = {
  home: Array.from({ length: 7 }, (_, i) => ({ id: `hp${i + 1}`, label: `H${i + 1}` })),
  away: Array.from({ length: 7 }, (_, i) => ({ id: `ap${i + 1}`, label: `A${i + 1}` })),
};
const base: Record<string, PitchProfile> = {};
for (const side of ['home', 'away'] as const) for (const r of roster[side]) base[`${side}:${r.id}`] = prof();

/** A Sevens board with every piece in Reserves; tests put the players they need on the pitch (No Man's Land is clear). */
function board(): BoardState {
  const ctx0 = { side: 'home' as const, who: 'Ana', roster, rng: () => 0.5, now: 't', profiles: base };
  let b = newBoard(7, { home: 2, away: 1 }, { home: 0, away: 0 });
  b = applyBoardAction(b, { type: 'auto_assign' }, ctx0);
  b = applyBoardAction(b, { type: 'auto_assign' }, { ...ctx0, side: 'away' });
  for (const p of b.pieces) { p.x = null; p.y = null; p.dugout = 'reserves'; }
  return b;
}
const pc = (b: BoardState, id: string) => b.pieces.find((p) => p.id === id)!;
const put = (b: BoardState, id: string, x: number, y: number) => { const p = pc(b, id); p.x = x; p.y = y; p.dugout = null; p.status = 'standing'; return p; };
const lastLog = (b: BoardState) => b.log[b.log.length - 1].text;
const logText = (b: BoardState) => b.log.map((l) => l.text).join('\n');
/** Profiles with some players' skills changed. */
const skills = (b: BoardState, extra: Record<string, string[]>) => ({ ...base, ...Object.fromEntries(Object.entries(extra).map(([id, s]) => [profileKey(pc(b, id)), prof({ skills: s })])) });
const at = (b: BoardState, id: string) => { const p = pc(b, id); return p.dugout ? p.dugout : `${p.x},${p.y}`; };

function play(b: BoardState, profiles = base) {
  let s = b;
  const go = (side: 'home' | 'away', action: Parameters<typeof applyBoardAction>[1], rng: () => number = () => 0.5) => {
    s = applyBoardAction(s, action, { side, who: side, roster, rng, now: 't', profiles } satisfies ActContext);
    return s;
  };
  const block = (attacker: string, target: string, f: number, blitz = false) => go('home', { type: 'block', pieceId: attacker, targetId: target, blitz }, d(f));
  return { go, block, get: () => s };
}

describe('push squares', () => {
  it('are the three squares directly away from the blocker, not next to them', () => {
    const straight = pushSquares({ x: 4, y: 5 }, { x: 5, y: 5 }, 20, 11);
    expect(straight.map(({ x, y }) => `${x},${y}`)).toEqual(['6,4', '6,5', '6,6']);
    const diagonal = pushSquares({ x: 4, y: 4 }, { x: 5, y: 5 }, 20, 11);
    expect(diagonal.map(({ x, y }) => `${x},${y}`)).toEqual(['6,6', '6,5', '5,6']);
    const edge = pushSquares({ x: 5, y: 1 }, { x: 5, y: 0 }, 20, 11);
    expect(edge.every((q) => q.off)).toBe(true);
  });

  it('must use a free square; with none, the crowd if a square is off the pitch, else a chain push', () => {
    const sqs = pushSquares({ x: 4, y: 5 }, { x: 5, y: 5 }, 20, 11);
    expect(pushChoice(sqs, (x, y) => x === 6 && y === 4)).toEqual({ kind: 'squares', squares: [{ x: 6, y: 5 }, { x: 6, y: 6 }] });
    expect(pushChoice(sqs, () => true)).toEqual({ kind: 'chain', squares: sqs.map(({ x, y }) => ({ x, y })) });
    expect(pushChoice(sqs, () => true, () => true)).toEqual({ kind: 'none' });
    const corner = pushSquares({ x: 5, y: 1 }, { x: 6, y: 0 }, 20, 11);
    expect(pushChoice(corner, (x) => x === 7)).toEqual({ kind: 'crowd' });
    expect(freeAround({ x: 0, y: 0 }, 20, 11, () => false)).toHaveLength(3);
  });
});

describe('applying a block result', () => {
  it('Push: the blocker\'s coach picks a square, then may follow up', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    const g = play(b);
    g.block('h1', 'a1', BLOCK.push);
    expect(() => g.go('away', { type: 'block_result', face: 'Push' })).toThrow(/home coach chooses/);
    expect(() => g.go('home', { type: 'block_result', face: 'Pow' })).toThrow(/Pow was not rolled/);
    let s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(s.push).toMatchObject({ stage: 'square', chooser: 'home', options: [{ x: 10, y: 4 }, { x: 10, y: 5 }, { x: 10, y: 6 }] });
    expect(() => g.go('home', { type: 'push_to', x: 8, y: 4 })).toThrow(/marked squares/);
    expect(() => g.go('home', { type: 'push_to', crowd: true })).toThrow(/cannot be pushed into the crowd/);
    expect(() => g.go('away', { type: 'push_to', x: 10, y: 4 })).toThrow(/home coach picks/);
    s = g.go('home', { type: 'push_to', x: 10, y: 4 });
    expect(at(s, 'a1')).toBe('10,4');
    expect(s.push).toMatchObject({ stage: 'follow' });
    expect(() => g.go('away', { type: 'follow_up', follow: true })).toThrow(/home coach decides/);
    s = g.go('home', { type: 'follow_up', follow: true });
    expect(at(s, 'h1')).toBe('9,5');
    expect(s.push).toBeNull();
    expect(lastLog(s)).toMatch(/H1 follows up to square 10-6/);
    expect(() => g.go('home', { type: 'follow_up', follow: true })).toThrow(/no follow-up/);
    expect(() => g.go('home', { type: 'push_to', x: 1, y: 1 })).toThrow(/no push/);
  });

  it('POW: the target is knocked down where they land, after the follow-up is decided', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    const g = play(b);
    g.block('h1', 'a1', BLOCK.pow);
    g.go('home', { type: 'block_result', face: 'Pow' });
    let s = g.go('home', { type: 'push_to', x: 10, y: 5 });
    expect(pc(s, 'a1').status).toBe('standing');
    s = g.go('home', { type: 'follow_up', follow: false }, d(1, 2));
    expect(pc(s, 'a1')).toMatchObject({ x: 10, y: 5, status: 'prone' });
    expect(at(s, 'h1')).toBe('8,5');
    expect(lastLog(s)).toMatch(/H1 stays where they are\. A1 is Knocked Down\. Armour: 1\+2 = 3 against 9\+/);
  });

  it('Stumble is a Push against a player with Dodge, and a POW otherwise', () => {
    let b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5); put(b, 'a2', 10, 4); put(b, 'a3', 10, 6);
    let g = play(b, skills(b, { a1: ['Dodge'] }));
    g.block('h1', 'a1', BLOCK.stumble);
    let s = g.go('home', { type: 'block_result', face: 'Stumble' });
    // one free square: the push happens by itself
    expect(at(s, 'a1')).toBe('10,5');
    expect(logText(s)).toMatch(/Stumble \(Dodge: a Push\)/);
    s = g.go('home', { type: 'follow_up', follow: false });
    expect(pc(s, 'a1').status).toBe('standing');

    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5); put(b, 'a2', 10, 4); put(b, 'a3', 10, 6);
    g = play(b);
    g.block('h1', 'a1', BLOCK.stumble);
    g.go('home', { type: 'block_result', face: 'Stumble' });
    s = g.go('home', { type: 'follow_up', follow: true }, d(1, 1));
    expect(logText(s)).toMatch(/Stumble \(no Dodge: a POW\)/);
    expect(pc(s, 'a1').status).toBe('prone');
  });

  it('pushes a player at the sideline into the crowd: Injury by the Crowd, a throw-in, and the blocker may still follow up', () => {
    const b = board(); put(b, 'h1', 9, 1); put(b, 'a1', 9, 0);
    b.carrier = 'a1'; b.ball = { x: 9, y: 0 };
    const g = play(b);
    g.block('h1', 'a1', BLOCK.push);
    // injury 2+2 = 4: Stunned, so to the Reserves box instead
    let s = g.go('home', { type: 'block_result', face: 'Push' }, d(2, 2));
    expect(pc(s, 'a1').dugout).toBe('reserves');
    expect(s.carrier).toBeNull();
    expect(s.ball).toEqual({ x: 9, y: 0 });
    expect(logText(s)).toMatch(/A1 is pushed into the crowd: Injury roll 2\+2 = 4: Stunned, so to the Reserves box\. The ball is thrown in from where they left\./);
    s = g.go('home', { type: 'follow_up', follow: true });
    expect(at(s, 'h1')).toBe('9,0');
  });

  it('pushing a player of the active team into the crowd is a turnover; a Knocked-out one goes to the KO box', () => {
    const b = board(); put(b, 'a1', 9, 1); put(b, 'h1', 9, 0);
    b.active = 'away';
    let s = applyBoardAction(b, { type: 'block', pieceId: 'a1', targetId: 'h1' }, { side: 'away', who: 'Bob', roster, rng: d(BLOCK.push), now: 't', profiles: base });
    s = applyBoardAction(s, { type: 'block_result', face: 'Push' }, { side: 'away', who: 'Bob', roster, rng: d(4, 4), now: 't', profiles: base });
    expect(pc(s, 'h1').dugout).toBe('ko');
    expect(logText(s)).not.toMatch(/Turnover/);
    // a home player chain-pushed into the crowd in home's own turn: a turnover
    const b2 = board(); put(b2, 'h1', 9, 2); put(b2, 'a1', 9, 1);
    put(b2, 'h2', 9, 0); put(b2, 'a2', 8, 0); put(b2, 'a3', 10, 0);
    const g = play(b2);
    g.block('h1', 'a1', BLOCK.push);
    g.go('home', { type: 'block_result', face: 'Push' });
    s = g.go('home', { type: 'push_to', x: 9, y: 0 }, d(4, 4));
    expect(pc(s, 'h2').dugout).toBe('ko');
    expect(at(s, 'a1')).toBe('9,0');
    expect(lastLog(s)).toMatch(/H2 is pushed into the crowd: .* Turnover\. A1 is pushed to square 10-1\./);
  });

  it('chain pushes: with no free square, the pushed player is pushed into another, who is pushed on', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    put(b, 'a2', 10, 4); put(b, 'a3', 10, 5); put(b, 'h2', 10, 6);
    const g = play(b);
    g.block('h1', 'a1', BLOCK.push);
    let s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(s.push).toMatchObject({ current: 'a1', options: [{ x: 10, y: 4 }, { x: 10, y: 5 }, { x: 10, y: 6 }], note: 'no free square: a chain push' });
    s = g.go('home', { type: 'push_to', x: 10, y: 5 });
    // now A3 is pushed on, away from A1's square; the blocker's coach still picks
    expect(s.push).toMatchObject({ current: 'a3', chooser: 'home', options: [{ x: 11, y: 4 }, { x: 11, y: 5 }, { x: 11, y: 6 }] });
    expect(at(s, 'a1')).toBe('9,5');
    s = g.go('home', { type: 'push_to', x: 11, y: 6 });
    expect([at(s, 'a1'), at(s, 'a3')]).toEqual(['10,5', '11,6']);
    expect(lastLog(s)).toMatch(/A3 is pushed to square 12-7\. A1 is pushed to square 11-6\./);
  });

  it('a chain blocked by Stand Firm moves nobody; a POW still knocks the target down', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    for (const [id, y] of [['a2', 4], ['a3', 5], ['a4', 6]] as const) put(b, id, 10, y);
    const g = play(b, skills(b, { a2: ['Stand Firm'], a3: ['Stand Firm'], a4: ['Stand Firm'] }));
    g.block('h1', 'a1', BLOCK.pow);
    const s = g.go('home', { type: 'block_result', face: 'Pow' }, d(1, 1));
    expect(s.push).toBeNull();
    expect(at(s, 'a1')).toBe('9,5');
    expect(pc(s, 'a1').status).toBe('prone');
    expect(lastLog(s)).toMatch(/A1 has nowhere to be pushed and stays put\. A1 is Knocked Down/);
  });

  it('pushed onto the loose ball: it bounces', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5); put(b, 'a2', 10, 4); put(b, 'a3', 10, 6);
    b.ball = { x: 10, y: 5 };
    const g = play(b);
    g.block('h1', 'a1', BLOCK.push);
    // the push square is forced; the bounce rolls a D8: 5 is right
    const s = g.go('home', { type: 'block_result', face: 'Push' }, dice(face(5, 8)));
    expect(s.ball).toEqual({ x: 11, y: 5 });
    expect(logText(s)).toMatch(/They land on the ball, which bounces →: It lands in square 12-6/);
  });

  it('players moved by hand during a push end it; it can also be stopped', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    const g = play(b);
    g.block('h1', 'a1', BLOCK.push);
    let s = g.go('home', { type: 'block_result', face: 'Push' });
    s = g.go('away', { type: 'move', pieceId: 'a1', x: 12, y: 2 });
    expect(() => g.go('home', { type: 'push_to', x: 10, y: 5 })).toThrow(/finish it by hand/);
    // the failed call left the state as it was; stopping the push clears it
    s = g.go('home', { type: 'push_cancel' });
    expect(s.push).toBeNull();
    expect(() => g.go('home', { type: 'push_cancel' })).toThrow(/no push to cancel/);
    expect(() => play(board()).go('home', { type: 'block_result', face: 'Push' })).toThrow(/Roll a block first/);
  });

  it('ending the turn clears a push that was never finished', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    const g = play(b);
    g.block('h1', 'a1', BLOCK.push);
    g.go('home', { type: 'block_result', face: 'Push' });
    const s = g.go('home', { type: 'end_turn' });
    expect(s.push).toBeNull();
  });
});

describe('Player Down and Both Down', () => {
  it('Player Down knocks the blocker down, with the target\'s Mighty Blow, and is a turnover', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    const g = play(b, skills(b, { a1: ['Mighty Blow'] }));
    g.block('h1', 'a1', BLOCK.pd);
    // armour 4+4, +1 for Mighty Blow breaks AV 9; injury 4+4 = 8: Knocked-out
    const s = g.go('home', { type: 'block_result', face: 'Player Down' }, d(4, 4, 4, 4));
    expect(pc(s, 'h1').dugout).toBe('ko');
    expect(lastLog(s)).toMatch(/H1 is Knocked Down\. Armour: 4\+4\+1 = 9 against 9\+.*Turnover\./);
  });

  it('Both Down: Block keeps a player up; both without it go down', () => {
    let b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    let g = play(b, skills(b, { h1: ['Block'] }));
    g.block('h1', 'a1', BLOCK.bd);
    let s = g.go('home', { type: 'block_result', face: 'Both Down' }, d(1, 1));
    expect([pc(s, 'h1').status, pc(s, 'a1').status]).toEqual(['standing', 'prone']);
    expect(lastLog(s)).toMatch(/H1 has Block and stays up/);
    expect(lastLog(s)).not.toMatch(/Turnover/);

    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    g = play(b, skills(b, { a1: ['Block'] }));
    g.block('h1', 'a1', BLOCK.bd);
    s = g.go('home', { type: 'block_result', face: 'Both Down' }, d(1, 1));
    expect([pc(s, 'h1').status, pc(s, 'a1').status]).toEqual(['prone', 'standing']);
    expect(lastLog(s)).toMatch(/A1 has Block and stays up.*Turnover/);

    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    g = play(b);
    g.block('h1', 'a1', BLOCK.bd);
    s = g.go('home', { type: 'block_result', face: 'Both Down' }, d(1, 1, 1, 1));
    expect([pc(s, 'h1').status, pc(s, 'a1').status]).toEqual(['prone', 'prone']);
  });

  it('Wrestle puts both players Prone with no Armour rolls; Juggernaut on a Blitz can make Both Down a Push and stops Wrestle', () => {
    let b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    let g = play(b, skills(b, { a1: ['Wrestle'] }));
    g.block('h1', 'a1', BLOCK.bd);
    let s = g.go('home', { type: 'block_result', face: 'Both Down', wrestle: true });
    expect([pc(s, 'h1').status, pc(s, 'a1').status]).toEqual(['prone', 'prone']);
    expect(lastLog(s)).toMatch(/Wrestle puts both players Prone/);

    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    g = play(b, skills(b, { h1: ['Juggernaut'], a1: ['Wrestle', 'Stand Firm', 'Fend'] }));
    g.block('h1', 'a1', BLOCK.bd, true);
    s = g.go('home', { type: 'block_result', face: 'Both Down', juggernaut: true });
    expect(s.push).toMatchObject({ stage: 'square', follow: 'may' });
    expect(logText(s)).toMatch(/Both Down as a Push \(Juggernaut\)/);
    // Juggernaut also stops the target's Wrestle
    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    g = play(b, skills(b, { h1: ['Juggernaut'], a1: ['Wrestle'] }));
    g.block('h1', 'a1', BLOCK.bd, true);
    s = g.go('home', { type: 'block_result', face: 'Both Down', wrestle: true }, d(1, 1, 1, 1));
    expect(lastLog(s)).not.toMatch(/Wrestle/);
  });
});

describe('skills that change a push', () => {
  it('Stand Firm: the target stays put, and a POW still knocks them down; Frenzy must block again if they stand', () => {
    let b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    let g = play(b, skills(b, { a1: ['Stand Firm'], h1: ['Frenzy'] }));
    g.block('h1', 'a1', BLOCK.push);
    let s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(s.push).toBeNull();
    expect(lastLog(s)).toMatch(/A1 has Stand Firm and stays put\. Frenzy: H1 must block again\./);

    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    g = play(b, skills(b, { a1: ['Stand Firm'] }));
    g.block('h1', 'a1', BLOCK.pow);
    s = g.go('home', { type: 'block_result', face: 'Pow' }, d(1, 1));
    expect(pc(s, 'a1')).toMatchObject({ x: 9, y: 5, status: 'prone' });
  });

  it('Frenzy follows up by itself and blocks again; Fend stops the follow-up', () => {
    let b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5); put(b, 'a2', 10, 4); put(b, 'a3', 10, 6);
    let g = play(b, skills(b, { h1: ['Frenzy'] }));
    g.block('h1', 'a1', BLOCK.push);
    let s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(at(s, 'h1')).toBe('9,5');
    expect(lastLog(s)).toMatch(/Frenzy: H1 follows up to square 10-6\. Frenzy: H1 must block A1 again\./);

    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5); put(b, 'a2', 10, 4); put(b, 'a3', 10, 6);
    g = play(b, skills(b, { a1: ['Fend'] }));
    g.block('h1', 'a1', BLOCK.push);
    s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(s.push).toBeNull();
    expect(at(s, 'h1')).toBe('8,5');
    expect(logText(s)).toMatch(/A1 has Fend: H1 cannot follow up\./);
  });

  it('Sidestep: the target\'s coach picks any free square next to them, unless the blocker has Grab', () => {
    let b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    let g = play(b, skills(b, { a1: ['Sidestep'] }));
    g.block('h1', 'a1', BLOCK.push);
    let s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(s.push).toMatchObject({ chooser: 'away', note: 'Sidestep: any free square next to them' });
    expect(s.push!.options).toHaveLength(7);
    expect(lastLog(s)).toMatch(/A1 has Sidestep: the away coach picks/);
    expect(() => g.go('home', { type: 'push_to', x: 9, y: 4 })).toThrow(/away coach picks/);
    s = g.go('away', { type: 'push_to', x: 8, y: 4 });
    expect(at(s, 'a1')).toBe('8,4');

    b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    g = play(b, skills(b, { a1: ['Sidestep'], h1: ['Grab'] }));
    g.block('h1', 'a1', BLOCK.push);
    s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(s.push).toMatchObject({ chooser: 'home', note: 'Grab: any free square next to them' });
    expect(s.push!.options).toHaveLength(7);
  });

  it('Grab does not work on a Blitz', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    const g = play(b, skills(b, { h1: ['Grab'] }));
    g.block('h1', 'a1', BLOCK.push, true);
    const s = g.go('home', { type: 'block_result', face: 'Push' });
    expect(s.push!.options).toHaveLength(3);
  });

  it('refuses a result once the players are no longer side by side', () => {
    const b = board(); put(b, 'h1', 8, 5); put(b, 'a1', 9, 5);
    const g = play(b);
    g.block('h1', 'a1', BLOCK.push);
    g.go('away', { type: 'move', pieceId: 'a1', x: 12, y: 2 });
    expect(() => g.go('home', { type: 'block_result', face: 'Push' })).toThrow(/no longer standing next to each other/);
  });
});
