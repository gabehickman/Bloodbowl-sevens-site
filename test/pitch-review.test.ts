/**
 * Pitch rules corrected after the December 2026 review, as worded in the BB2025 rulebook and FAQ:
 * Claws on a natural 8, Dauntless on unmodified Strength, Guard on blocks only, Safe Pass on a natural 1,
 * Chainsaw's +3 only when its player goes down, Disturbing Presence whatever the status, Foul Appearance
 * against special actions, Secure the Ball in Pouring Rain, Arm Bar on jumps, Player Down and Both Down,
 * Stunned players recovering a turn later, and throw-ins counting the edge square.
 */
import { describe, expect, it } from 'vitest';
import { applyBoardAction, newBoard, type ActContext, type BoardState, type Piece } from '../src/shared/board.ts';
import { armourCheck, planBlock, planFoul, planTest, profileKey, testOutcome, type PitchProfile } from '../src/shared/pitchRules.ts';

const prof = (o: Partial<PitchProfile> = {}): PitchProfile => ({ ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [], niggles: 0, ...o });
const dice = (...faces: number[]) => { const q = [...faces]; return () => { const f = q.shift(); if (f == null) throw new Error('out of dice'); return f; }; };
const face = (f: number, sides = 6) => (f - 0.5) / sides;
const roster = {
  home: Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, label: `#${i + 1} H${i}` })),
  away: Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, label: `#${i + 1} A${i}` })),
};
const base: Record<string, PitchProfile> = {};
for (const side of ['home', 'away'] as const) for (const r of roster[side]) base[`${side}:${r.id}`] = prof();
const ctx = (side: 'home' | 'away', rng: () => number = () => 0.5, extra: Partial<ActContext> = {}): ActContext => ({ side, who: side === 'home' ? 'Ana' : 'Bob', roster, rng, now: 't', profiles: base, ...extra });

function board(): BoardState {
  let b = newBoard(7, { home: 2, away: 1 }, { home: 0, away: 0 });
  b = applyBoardAction(b, { type: 'auto_assign' }, ctx('home'));
  b = applyBoardAction(b, { type: 'auto_assign' }, ctx('away'));
  return b;
}
/** Squares at x 0–3 are clear of the default formation. */
const put = (b: BoardState, id: string, x: number, y: number) => { const p = b.pieces.find((q) => q.id === id)!; p.x = x; p.y = y; p.dugout = null; p.status = 'standing'; return p; };
const pc = (b: BoardState, id: string) => b.pieces.find((p) => p.id === id)!;
const lastLog = (b: BoardState) => b.log[b.log.length - 1].text;
/** Profiles by piece id. */
const withProfiles = (b: BoardState, extra: Record<string, PitchProfile>) => ({ ...base, ...Object.fromEntries(Object.entries(extra).map(([id, v]) => [profileKey(pc(b, id)), v])) });

const P = (id: string, side: 'home' | 'away', x: number, y: number, status: Piece['status'] = 'standing'): Piece => ({ id, side, playerId: id, x, y, status, dugout: null });

describe('armour and Strength', () => {
  it('Claws break armour on a natural 8+, never on a total pushed to 8 by modifiers', () => {
    expect(armourCheck([4, 4], 10, prof(), { claws: true }).text).toMatch(/a natural 8, Claws break the armour/);
    expect(armourCheck([4, 3], 10, prof(), { claws: true, plusOne: true }).broken).toBe(false);
    expect(armourCheck([4, 3], 10, prof(), { claws: true, mod: 1 }).broken).toBe(false);
    expect(armourCheck([5, 5], 10, prof(), { claws: true }).text).toMatch(/= 10 against 10\+: broken/);
    expect(armourCheck([4, 4], 10, prof({ skills: ['Iron Hard Skin'] }), { claws: true }).broken).toBe(false);
  });

  it('Dauntless compares unmodified Strength, and modifiers apply afterwards', () => {
    const ps = [P('h1', 'home', 1, 1), P('a1', 'away', 2, 1)];
    const even = { 'home:h1': prof({ skills: ['Dauntless', 'Horns'] }), 'away:a1': prof() };
    // equal ST, Multiple Block −2: no Dauntless roll, ST 1 against 3 (more than double: 3 dice)
    const multi = planBlock(ps, ps[0], ps[1], even, { attacker: -2 });
    expect(multi).toMatchObject({ dauntless: false, attackerSt: 1, dice: 3, chooser: 'defender' });
    // ST 3 with Horns blitzing ST 4: Dauntless is rolled; success makes ST 4, then Horns makes 5
    let b = board();
    put(b, 'h1', 1, 1); put(b, 'a1', 2, 1);
    const pr = withProfiles(b, { h1: prof({ skills: ['Dauntless', 'Horns'] }), a1: prof({ st: 4 }) });
    b = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1', blitz: true }, ctx('home', dice(face(2), face(1), face(1)), { profiles: pr }));
    expect(lastLog(b)).toMatch(/Dauntless 2\+3 = 5: ST 4, 5 with modifiers.*ST 5 against 4, 2 dice, the home coach chooses/);
  });

  it('Guard gives assists on blocks only: a marked Guard player does not help a foul', () => {
    const ps = [P('h1', 'home', 1, 1), P('a1', 'away', 2, 1, 'prone'), P('h2', 'home', 2, 2), P('a2', 'away', 3, 3)];
    const pr = { 'home:h2': prof({ skills: ['Guard'] }) };
    expect(planFoul(ps, ps[0], ps[1], pr).offensive).toEqual([]);
    const standing = ps.map((p) => (p.id === 'a1' ? { ...p, status: 'standing' as const } : p));
    expect(planBlock(standing, standing[0], standing[1], pr).offensive).toEqual(['h2']);
  });

  it("a Chainsaw player's +3 applies when they go down, not when fouled", () => {
    let b = board();
    put(b, 'h1', 1, 1); put(b, 'a1', 2, 1).status = 'prone';
    const pr = withProfiles(b, { a1: prof({ skills: ['Chainsaw'] }) });
    const fouled = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(3), face(3)), { profiles: pr }));
    expect(lastLog(fouled)).not.toMatch(/Chainsaw/);
    pc(b, 'a1').status = 'standing';
    const down = applyBoardAction(b, { type: 'armour', pieceId: 'a1' }, ctx('home', dice(face(3), face(3), face(1), face(1)), { profiles: pr }));
    expect(lastLog(down)).toMatch(/3\+3\+3 = 9 against 9\+: broken.*Chainsaw: \+3 against them/);
  });
});

describe('tests', () => {
  it('Safe Pass saves only a natural 1', () => {
    const plan = planTest('pass', prof({ skills: ['Safe Pass'] }), { pieces: [], side: 'home', at: { x: 1, y: 1 }, band: { label: 'Long Bomb', modifier: -3 } });
    expect(testOutcome(plan, 1, prof({ skills: ['Safe Pass'] })).text).toMatch(/Safe Pass: they keep the ball/);
    expect(testOutcome(plan, 2, prof({ skills: ['Safe Pass'] })).text).toMatch(/^Fumbled \(below 1 after modifiers\).*Turnover/);
  });

  it('Disturbing Presence counts even when its player is Prone', () => {
    const ps = [P('h1', 'home', 1, 1), P('a1', 'away', 3, 3, 'prone')];
    const plan = planTest('catch', prof(), { pieces: ps, side: 'home', at: { x: 1, y: 1 }, profiles: { 'away:a1': prof({ skills: ['Disturbing Presence'] }) } });
    expect(plan.mods.join(' ')).toMatch(/Disturbing Presence/);
    expect(plan.need).toBe(4);
  });

  it('Secure the Ball takes the Pouring Rain −1 (FAQ), which Big Hand ignores', () => {
    const at = { x: 1, y: 1 };
    expect(planTest('secure', prof(), { pieces: [], side: 'home', at, weather: 'Pouring Rain' }).need).toBe(3);
    expect(planTest('secure', prof({ skills: ['Big Hand'] }), { pieces: [], side: 'home', at, weather: 'Pouring Rain' }).need).toBe(2);
    expect(planTest('secure', prof(), { pieces: [], side: 'home', at }).need).toBe(2);
  });

  it('Arm Bar is pointed out on a failed jump away from its player', () => {
    const ps = [P('h1', 'home', 3, 1), P('a1', 'away', 1, 2)];
    const plan = planTest('jump', prof(), { pieces: ps, side: 'home', at: { x: 3, y: 1 }, from: { x: 1, y: 1 }, profiles: { 'away:a1': prof({ skills: ['Arm Bar'] }) } });
    expect(plan.armBar).toEqual(['a1']);
    expect(testOutcome(plan, 1).text).toMatch(/Arm Bar \(a1\)/);
  });

  it('Diving Tackle is judged on the real total when the target was kept at 2+', () => {
    const plan = { kind: 'dodge' as const, need: 2, base: 3, mod: 4, mods: [], chance: 83, divingTackle: ['a1'] };
    // 3 + 4 − 2 = 5 against 3: still a pass, so Diving Tackle is not worth it
    expect(testOutcome(plan, 3).text).not.toMatch(/Diving Tackle/);
    expect(testOutcome({ ...plan, mod: 0, need: 3 }, 4).text).toMatch(/makes it 2 against 3, a fail/);
  });
});

describe('special actions and blocks', () => {
  it('Foul Appearance makes a special action roll 2+ first; a 1 wastes it and ends the activation', () => {
    let b = board();
    put(b, 'h1', 1, 1); put(b, 'a1', 2, 1);
    const pr = withProfiles(b, { h1: prof({ skills: ['Stab'] }), a1: prof({ skills: ['Foul Appearance'] }) });
    const wasted = applyBoardAction(b, { type: 'special', kind: 'stab', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(1)), { profiles: pr }));
    expect(lastLog(wasted)).toMatch(/Foul Appearance roll 1, the action is wasted/);
    expect(pc(wasted, 'h1').moved).toBe(true);
    expect(pc(wasted, 'a1').status).toBe('standing');
    // a block wasted by Foul Appearance also ends the activation
    const blocked = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(1)), { profiles: pr }));
    expect(lastLog(blocked)).toMatch(/the block is wasted and the activation ends/);
    expect(pc(blocked, 'h1').moved).toBe(true);
  });

  it("a Stunned ball carrier drops the ball, and a special action is not a block for Mighty Blow", () => {
    let b = board();
    put(b, 'h1', 1, 1); put(b, 'a1', 2, 1);
    b.ball = { x: 2, y: 1 }; b.carrier = 'a1';
    const pr = withProfiles(b, { h1: prof({ skills: ['Stab', 'Mighty Blow'] }) });
    // armour 6+6 breaks AV 9; injury 1+1 = Stunned
    b = applyBoardAction(b, { type: 'special', kind: 'stab', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(6), face(6), face(1), face(1)), { profiles: pr }));
    expect(pc(b, 'a1').status).toBe('stunned');
    expect(b.carrier).toBeNull();
    expect(b.lastBlock).toBeNull();
  });

  it("moving a player to the KO box by hand remembers their square for the Apothecary", () => {
    let b = board();
    put(b, 'a1', 2, 1);
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'a1', box: 'ko' }, ctx('away'));
    expect(pc(b, 'a1').lastSquare).toEqual({ x: 2, y: 1 });
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'a1', box: 'reserves' }, ctx('away'));
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'a1', box: 'ko' }, ctx('away'));
    expect(pc(b, 'a1').lastSquare).toBeUndefined();
  });
});
