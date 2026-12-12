/**
 * The pitch follows the match's ruleset (Sevens or 11-a-side), and rolls the rules coaches used to do by
 * hand: Distracted and Rooted players, activation rolls, special actions, re-rolls and interceptions.
 * Rules as worded in the BB2025 rulebook, its FAQ and Spike! Journal 22.
 */
import { describe, expect, it } from 'vitest';
import { applyBoardAction, newBoard, refitBoard, tackleZones, type ActContext, type BoardState } from '../src/shared/board.ts';
import {
  activationPlan, activationTraits, lonerTarget, markers, planBlock, planTest, profileKey, specialsFor, testOutcome, type PitchProfile,
} from '../src/shared/pitchRules.ts';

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

describe('the pitch follows the ruleset', () => {
  it('counts six turns a half in Sevens and eight with 11 a side, whatever size the board is', () => {
    let b = board();
    b = applyBoardAction(b, { type: 'end_turn' }, ctx('home'));
    expect(lastLog(b)).toMatch(/ended turn 1 of 6/);
    b = applyBoardAction(b, { type: 'end_turn' }, ctx('away', undefined, { playersOnPitch: 11 }));
    expect(lastLog(b)).toMatch(/ended turn 1 of 8/);
  });

  it('uses the kick-off table and set-up check of the ruleset', () => {
    // 2+2 = 4: Alert Defence in Sevens, Solid Defence in the core rules
    const sevens = applyBoardAction(board(), { type: 'kickoff' }, ctx('home', dice(face(2), face(2))));
    expect(sevens.kickoff!.name).toBe('Alert Defence');
    const core = applyBoardAction(board(), { type: 'kickoff' }, ctx('home', dice(face(2), face(2)), { playersOnPitch: 11 }));
    expect(core.kickoff!.name).toBe('Solid Defence');
  });

  it('switches a pitch to a different size, keeping the score and log', () => {
    let b = board();
    b = applyBoardAction(b, { type: 'score', side: 'home', delta: 1 }, ctx('home'));
    expect(() => applyBoardAction(b, { type: 'refit' }, ctx('home'))).toThrow(/already matches/);
    const big = applyBoardAction(b, { type: 'refit' }, ctx('home', undefined, { playersOnPitch: 11 }));
    expect([big.length, big.width, big.wide]).toEqual([26, 15, 4]);
    expect(big.score).toEqual([1, 0]);
    expect(big.pieces.filter((p) => p.side === 'home')).toHaveLength(11);
    expect(lastLog(big)).toMatch(/11-a-side size \(26 x 15\)/);
    // undo goes back to the Sevens pitch
    expect(applyBoardAction(big, { type: 'undo' }, ctx('home')).length).toBe(20);
    // shrinking sends the extra players to Reserves
    const small = refitBoard(big, 7);
    expect(small.pieces.filter((p) => p.side === 'away' && p.dugout === null)).toHaveLength(7);
    expect(small.pieces.filter((p) => p.side === 'away' && p.dugout === 'reserves')).toHaveLength(4);
  });

  it('argues the call on the Sevens or the core table', () => {
    const b = board();
    expect(lastLog(applyBoardAction(b, { type: 'argue', pieceId: 'h1' }, ctx('home', dice(face(5)))))).toMatch(/Sevens table.*Well, When You Put It Like That.*not Sent-off/);
    expect(lastLog(applyBoardAction(b, { type: 'argue', pieceId: 'h1' }, ctx('home', dice(face(4)))))).toMatch(/I Don't Care.*still Sent-off/);
    const core = (r: number, friends = false) => applyBoardAction(b, { type: 'argue', pieceId: 'h1', friends }, ctx('home', dice(face(r)), { playersOnPitch: 11 }));
    expect(lastLog(core(5))).toMatch(/"I don't care!"/);
    expect(lastLog(core(5, true))).toMatch(/Well, when you put it like that/);
    expect(lastLog(core(6))).toMatch(/Well, when you put it like that/);
    const out = core(1);
    expect(lastLog(out)).toMatch(/You're outta here!/);
    expect(() => applyBoardAction(out, { type: 'argue', pieceId: 'h1' }, ctx('home', undefined, { playersOnPitch: 11 }))).toThrow(/cannot Argue the Call again/);
  });
});

describe('rules corrected to BB2025', () => {
  const pieces = (extra: { id: string; side: 'home' | 'away'; x: number; y: number; status?: string; distracted?: boolean }[]) =>
    extra.map((p) => ({ playerId: p.id, dugout: null, status: 'standing', ...p }));
  const pr = (o: Record<string, PitchProfile>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [`${k.startsWith('h') ? 'home' : 'away'}:${k}`, v]));

  it('counts only one Prehensile Tail on a dodge', () => {
    const ps = pieces([{ id: 'h1', side: 'home', x: 5, y: 5 }, { id: 'a1', side: 'away', x: 4, y: 4 }, { id: 'a2', side: 'away', x: 4, y: 6 }]);
    const tails = pr({ a1: prof({ skills: ['Prehensile Tail'] }), a2: prof({ skills: ['Prehensile Tail'] }) });
    const plan = planTest('dodge', prof(), { pieces: ps, side: 'home', at: { x: 6, y: 5 }, from: { x: 5, y: 5 }, profiles: tails });
    expect(plan.mods).toEqual(['−1: Prehensile Tail on the square left']);
    expect(plan.need).toBe(4);
  });

  it('jumps and leaps: Very Long Legs +1, Leap one negative less, a natural 1 falls over', () => {
    const ps = pieces([{ id: 'h1', side: 'home', x: 7, y: 5 }, { id: 'a1', side: 'away', x: 6, y: 4 }, { id: 'a2', side: 'away', x: 6, y: 6 }]);
    const jump = planTest('jump', prof(), { pieces: ps, side: 'home', at: { x: 7, y: 5 }, from: { x: 5, y: 5 } });
    expect(jump.need).toBe(5); // AG 3, −2 marking
    expect(planTest('jump', prof({ skills: ['Very Long Legs'] }), { pieces: ps, side: 'home', at: { x: 7, y: 5 }, from: { x: 5, y: 5 } }).need).toBe(4);
    const leap = planTest('leap', prof({ skills: ['Leap'] }), { pieces: ps, side: 'home', at: { x: 7, y: 5 }, from: { x: 5, y: 5 } });
    expect(leap.need).toBe(4);
    expect(leap.notes).toContain('Leap: 1 less');
    expect(testOutcome(jump, 1).text).toMatch(/natural 1: they fall over in the square they jumped from/);
  });

  it('Big Hand ignores every negative modifier on a pick-up', () => {
    const ps = pieces([{ id: 'h1', side: 'home', x: 5, y: 5 }, { id: 'a1', side: 'away', x: 6, y: 5 }]);
    const plan = planTest('pickup', prof({ skills: ['Big Hand'] }), { pieces: ps, side: 'home', at: { x: 5, y: 5 }, weather: 'Pouring Rain', extra: -2 });
    expect(plan.need).toBe(3);
    expect(plan.notes).toContain('Big Hand: negative modifiers ignored');
    expect(planTest('pickup', prof({ skills: ['Big Hand'] }), { pieces: ps, side: 'home', at: { x: 5, y: 5 }, extra: 1 }).need).toBe(2);
  });

  it('catches: −1 from a bounce or throw-in, +1 Diving Catch in the target square', () => {
    const ps = pieces([{ id: 'h1', side: 'home', x: 5, y: 5 }]);
    expect(planTest('catch', prof(), { pieces: ps, side: 'home', at: { x: 5, y: 5 }, source: 'bounce' }).need).toBe(4);
    expect(planTest('catch', prof(), { pieces: ps, side: 'home', at: { x: 5, y: 5 }, source: 'throwin' }).mods).toEqual(['−1: a throw-in']);
    expect(planTest('catch', prof({ skills: ['Diving Catch'] }), { pieces: ps, side: 'home', at: { x: 5, y: 5 }, source: 'pass' }).need).toBe(2);
    expect(planTest('catch', prof({ skills: ['Diving Catch'] }), { pieces: ps, side: 'home', at: { x: 5, y: 5 }, source: 'handoff' }).need).toBe(3);
  });

  it('intercepts: −3 against an Accurate pass, −2 Inaccurate, with skills', () => {
    const ps = pieces([{ id: 'a1', side: 'away', x: 5, y: 5 }, { id: 'h1', side: 'home', x: 6, y: 5 }]);
    const acc = planTest('intercept', prof({ ag: 2 }), { pieces: ps, side: 'away', at: { x: 5, y: 5 } });
    expect(acc.mods).toEqual(['−3: Accurate pass', '−1: 1 opponent marking']);
    expect(acc.need).toBe(6);
    const vll = planTest('intercept', prof({ ag: 2, skills: ['Very Long Legs', 'Extra Arms', 'Stunty'] }), { pieces: ps, side: 'away', at: { x: 5, y: 5 }, accurate: false, weather: 'Pouring Rain' });
    expect(vll.mod).toBe(-2 - 1 - 1 + 1 + 2 - 1);
    expect(testOutcome(acc, 6).text).toMatch(/intercepted! .*Turnover/);
    expect(testOutcome(acc, 5)).toMatchObject({ ok: false, text: expect.stringMatching(/missed/) });
  });

  it('Distracted players do not mark, assist or cast a tackle zone', () => {
    const ps = pieces([{ id: 'h1', side: 'home', x: 5, y: 5 }, { id: 'a1', side: 'away', x: 6, y: 5, distracted: true }, { id: 'h2', side: 'home', x: 7, y: 6, distracted: true }]);
    expect(markers(ps, 'home', { x: 5, y: 5 })).toHaveLength(0);
    const zones = tackleZones({ pieces: ps as never, length: 20, width: 11 });
    expect(zones.away.size).toBe(0);
    const blk = planBlock(ps, ps[0], { ...ps[1], distracted: false }, {});
    expect(blk.offensive).toEqual([]); // h2 is Distracted
  });

  it('points out Juggernaut on a Blitz and Brawler on a block', () => {
    const ps = pieces([{ id: 'h1', side: 'home', x: 5, y: 5 }, { id: 'a1', side: 'away', x: 6, y: 5 }]);
    const p = pr({ h1: prof({ skills: ['Juggernaut', 'Brawler'] }) });
    expect(planBlock(ps, ps[0], ps[1], p, { blitz: true }).notes.join(' ')).toMatch(/Juggernaut: Both Down counts as Push/);
    expect(planBlock(ps, ps[0], ps[1], p).notes.join(' ')).toMatch(/Brawler: may re-roll one Both Down/);
  });

  it('reads Loner, activation traits and special actions from the skills', () => {
    expect(lonerTarget(prof({ skills: ['Loner (4+)'] }))).toBe(4);
    expect(lonerTarget(prof({ skills: ['Loner (3+)'] }))).toBe(3);
    expect(lonerTarget(prof({ skills: ['Loner'] }))).toBe(4);
    expect(lonerTarget(prof())).toBeNull();
    expect(activationTraits(prof({ skills: ['Bone Head', 'Block', 'Take Root'] }))).toEqual(['Bone Head', 'Take Root']);
    expect(specialsFor(prof({ skills: ['Stab', 'Hypnotic Gaze'] }))).toEqual(['stab', 'gaze']);
  });
});

describe('Distracted, Rooted and Secure the Ball on the pitch', () => {
  it('toggles conditions, fails catches and blocks interceptions by Distracted players', () => {
    let b = board();
    put(b, 'h1', 2, 0); put(b, 'a1', 3, 0);
    b = applyBoardAction(b, { type: 'condition', pieceId: 'a1', condition: 'distracted', on: true }, ctx('home'));
    expect(pc(b, 'a1').distracted).toBe(true);
    expect(lastLog(b)).toMatch(/marked #1 A0 as Distracted/);
    const caught = applyBoardAction(b, { type: 'test', pieceId: 'a1', kind: 'catch' }, ctx('away'));
    expect(lastLog(caught)).toMatch(/they are Distracted, so the catch fails and the ball bounces/);
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'a1', kind: 'intercept' }, ctx('away'))).toThrow(/lost their tackle zone/);
    // the opponent's own move activates them and ends Distracted
    b.active = 'away';
    b = applyBoardAction(b, { type: 'move', pieceId: 'a1', x: 3, y: 1 }, ctx('away'));
    expect(pc(b, 'a1').distracted).toBeUndefined();
    b = applyBoardAction(b, { type: 'condition', pieceId: 'a1', condition: 'distracted', on: true }, ctx('home'));
    b = applyBoardAction(b, { type: 'condition', pieceId: 'a1', condition: 'distracted', on: false }, ctx('home'));
    expect(pc(b, 'a1').distracted).toBeUndefined();
    pc(b, 'a1').dugout = 'reserves';
    expect(() => applyBoardAction(b, { type: 'condition', pieceId: 'a1', condition: 'rooted', on: true }, ctx('home'))).toThrow(/on the pitch/);
  });

  it('Rooted players stay put until they go down or the drive ends', () => {
    let b = board();
    put(b, 'h1', 2, 0);
    b = applyBoardAction(b, { type: 'condition', pieceId: 'h1', condition: 'rooted', on: true }, ctx('home'));
    expect(() => applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 2, y: 1 }, ctx('home'))).toThrow(/Rooted/);
    const down = applyBoardAction(b, { type: 'status', pieceId: 'h1', status: 'prone' }, ctx('home'));
    expect(pc(down, 'h1').rooted).toBeUndefined();
    const off = applyBoardAction(b, { type: 'condition', pieceId: 'h1', condition: 'rooted', on: false }, ctx('home'));
    expect(pc(off, 'h1').rooted).toBeUndefined();
    const kick = applyBoardAction(b, { type: 'kickoff' }, ctx('home', dice(face(3), face(4))));
    expect(pc(kick, 'h1').rooted).toBeUndefined();
    const half = applyBoardAction(b, { type: 'next_half' }, ctx('home'));
    expect(pc(half, 'h1').rooted).toBeUndefined();
    const dug = applyBoardAction(b, { type: 'dugout', pieceId: 'h1', box: 'reserves' }, ctx('home'));
    expect(pc(dug, 'h1').rooted).toBeUndefined();
  });

  it('Secure the Ball needs the ball loose in the square and no opponent within two squares', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'secure' }, ctx('home'))).toThrow(/loose on the ground/);
    b = applyBoardAction(b, { type: 'ball', x: 1, y: 0 }, ctx('home'));
    put(b, 'a1', 3, 2);
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'secure' }, ctx('home'))).toThrow(/within 2 squares/);
    pc(b, 'a1').distracted = true; // a Distracted opponent does not count
    const ok = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'secure' }, ctx('home', dice(face(2))));
    expect(lastLog(ok)).toMatch(/Secure the ball for .*needs 2\+.*success/);
  });

  it('a leap needs Leap and a two-square move', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 3, y: 0 }, ctx('home'));
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'leap' }, ctx('home'))).toThrow(/does not have Leap/);
    const r = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'leap' }, ctx('home', dice(face(1)), { profiles: withProfiles(b, { h1: prof({ skills: ['Leap'] }) }) }));
    expect(lastLog(r)).toMatch(/Leap for .*rolled 1: failed.*fall over/);
  });
});

describe('activation rolls', () => {
  it('Bone Head and Really Stupid make the player Distracted on a fail, ending the activation', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    const p = withProfiles(b, { h1: prof({ skills: ['Bone Head', 'Really Stupid'] }) });
    expect(() => applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Take Root' }, ctx('home', undefined, { profiles: p }))).toThrow(/does not have Take Root/);
    const bone = applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Bone Head' }, ctx('home', dice(face(1)), { profiles: p }));
    expect(lastLog(bone)).toMatch(/Bone Head for .*needs 2\+, rolled 1: they are Distracted/);
    expect(pc(bone, 'h1')).toMatchObject({ distracted: true, moved: true });
    // a Distracted player whose activation ended cannot block this turn
    put(bone, 'a1', 2, 0);
    expect(() => applyBoardAction(bone, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', undefined, { profiles: p }))).toThrow(/activation has ended/);
    // Really Stupid: +2 with a clear-headed team-mate next to them
    put(b, 'h2', 1, 1);
    const rs = applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Really Stupid' }, ctx('home', dice(face(2)), { profiles: p }));
    expect(lastLog(rs)).toMatch(/needs 4\+ \(\+2: a clear-headed team-mate next to them\), rolled 2 = 4: they act as declared/);
    expect(pc(rs, 'h1').distracted).toBeUndefined();
  });

  it('Unchannelled Fury gets +2 for a declared Block; Take Root roots the player', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    const p = withProfiles(b, { h1: prof({ skills: ['Unchannelled Fury', 'Take Root'] }) });
    const uf = applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Unchannelled Fury', blockDeclared: true }, ctx('home', dice(face(2)), { profiles: p }));
    expect(lastLog(uf)).toMatch(/\+2: Block or Blitz declared\), rolled 2 = 4: they act/);
    const ufFail = applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Unchannelled Fury' }, ctx('home', dice(face(3)), { profiles: p }));
    expect(lastLog(ufFail)).toMatch(/rage incoherently/);
    expect(pc(ufFail, 'h1').moved).toBe(true);
    const root = applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Take Root' }, ctx('home', dice(face(1)), { profiles: p }));
    expect(pc(root, 'h1').rooted).toBe(true);
    pc(b, 'h1').status = 'prone';
    expect(() => applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Take Root' }, ctx('home', undefined, { profiles: p }))).toThrow(/Standing/);
  });

  it('Animal Savagery lashes out at a team-mate with its own Mighty Blow, or is Distracted alone', () => {
    let b = board();
    put(b, 'h1', 1, 0); put(b, 'h2', 1, 1); put(b, 'h3', 2, 1);
    const p = withProfiles(b, { h1: prof({ skills: ['Animal Savagery', 'Mighty Blow'] }), h3: prof({ av: 8 }) });
    // 3: fails; lash out at h3; armour 4+3 = 7, +1 Mighty Blow = 8 breaks AV 8; injury 2+2 = 4 Stunned
    const r = applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Animal Savagery', targetId: 'h3' }, ctx('home', dice(face(3), face(4), face(3), face(2), face(2)), { profiles: p }));
    expect(lastLog(r)).toMatch(/lash out at #3 H2, who is Knocked Down: 4\+3\+1 = 8 against 8\+: broken/);
    expect(pc(r, 'h3').status).toBe('stunned');
    expect(pc(r, 'h1').moved).toBeUndefined(); // the activation carries on (FAQ)
    // nobody next to them: Distracted
    const alone = board();
    put(alone, 'h1', 1, 0);
    const a = applyBoardAction(alone, { type: 'activation', pieceId: 'h1', trait: 'Animal Savagery' }, ctx('home', dice(face(1)), { profiles: withProfiles(alone, { h1: prof({ skills: ['Animal Savagery'] }) }) }));
    expect(pc(a, 'h1').distracted).toBe(true);
    expect(activationPlan('Animal Savagery', alone.pieces, pc(alone, 'h1'), {}, true)).toMatchObject({ need: 4, bonus: 2 });
  });
});

describe('special actions', () => {
  const setup = (skills: string[], target: Partial<PitchProfile> = {}) => {
    const b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 2, 0);
    return { b, p: withProfiles(b, { h1: prof({ skills }), a1: prof({ av: 8, ...target }) }) };
  };
  it('checks the skill, the target and the distance', () => {
    const { b, p } = setup(['Stab']);
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'gaze' }, ctx('home', undefined, { profiles: p }))).toThrow(/does not have Hypnotic Gaze/);
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'h2', kind: 'stab' }, ctx('home', undefined, { profiles: p }))).toThrow(/other team/);
    pc(b, 'a1').x = 3;
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'stab' }, ctx('home', undefined, { profiles: p }))).toThrow(/next to each other/);
    pc(b, 'a1').x = 2; pc(b, 'a1').status = 'prone';
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'stab' }, ctx('home', undefined, { profiles: p }))).toThrow(/must be Standing/);
    pc(b, 'a1').status = 'standing'; pc(b, 'h1').distracted = true;
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'stab' }, ctx('home', undefined, { profiles: p }))).toThrow(/not Distracted/);
  });

  it('Stab: an unmodified Armour roll, and the target stays up unless injured', () => {
    const { b, p } = setup(['Stab', 'Mighty Blow']);
    const held = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'stab' }, ctx('home', dice(face(3), face(4)), { profiles: p }));
    expect(lastLog(held)).toMatch(/Stab on #1 A0 \(unmodified Armour roll\): 3\+4 = 7 against 8\+: holds/);
    expect(pc(held, 'a1').status).toBe('standing');
    expect(pc(held, 'h1').moved).toBe(true);
    const hurt = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'stab' }, ctx('home', dice(face(4), face(4), face(3), face(3)), { profiles: p }));
    expect(lastLog(hurt)).toMatch(/4\+4 = 8 against 8\+: broken\. Injury roll 3\+3 = 6: Stunned/); // Mighty Blow does not count
    expect(pc(hurt, 'a1').status).toBe('stunned');
  });

  it('Chainsaw: kick-back on a 1 with +3 against the chainsaw player, else +3 to armour', () => {
    const { b, p } = setup(['Chainsaw']);
    const kick = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'chainsaw' }, ctx('home', dice(face(1), face(3), face(3), face(1), face(1)), { profiles: p }));
    expect(lastLog(kick)).toMatch(/kick-back! #1 H0 is Knocked Down\. 3\+3\+3 = 9 against 9\+: broken.*\(Chainsaw: \+3 against them\.\).*Turnover/);
    const hit = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'chainsaw' }, ctx('home', dice(face(4), face(2), face(2), face(1), face(1)), { profiles: p }));
    expect(lastLog(hit)).toMatch(/rolled 4: Armour roll \+3: 2\+2\+3 = 7 against 8\+: holds/);
  });

  it('Projectile Vomit: 2+ hits the target, a 1 the vomiter, both unmodified', () => {
    const { b, p } = setup(['Projectile Vomit']);
    const hit = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'vomit' }, ctx('home', dice(face(2), face(4), face(4), face(1), face(2)), { profiles: p }));
    expect(lastLog(hit)).toMatch(/rolled 2: a hit \(unmodified Armour roll\): 4\+4 = 8 against 8\+: broken\. Injury roll 1\+2 = 3: Stunned/);
    expect(pc(hit, 'a1').status).toBe('stunned');
    const self = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'vomit' }, ctx('home', dice(face(1), face(1), face(2)), { profiles: p }));
    expect(lastLog(self)).toMatch(/cover themselves in bile\. 1\+2 = 3 against 9\+: holds/);
  });

  it('Breathe Fire: 1 knocks the breather down, 2–3 nothing, 4+ Prone, a natural 6 Knocked Down, −1 against ST 5+', () => {
    const { b, p } = setup(['Breathe Fire']);
    const fire = (...f: number[]) => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'fire' }, ctx('home', dice(...f.map((x) => face(x))), { profiles: p }));
    expect(lastLog(fire(1, 1, 1))).toMatch(/#1 H0 is Knocked Down\. .*Turnover/);
    expect(lastLog(fire(3))).toMatch(/nothing happens/);
    const prone = fire(4);
    expect(lastLog(prone)).toMatch(/#1 A0 is Placed Prone/);
    expect(pc(prone, 'a1').status).toBe('prone');
    expect(lastLog(fire(6, 1, 1))).toMatch(/a natural 6, #1 A0 is Knocked Down/);
    const big = setup(['Breathe Fire'], { st: 5 });
    const r = applyBoardAction(big.b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'fire' }, ctx('home', dice(face(2), face(1), face(1)), { profiles: big.p }));
    expect(lastLog(r)).toMatch(/rolled 2 −1 \(ST 5\+\): #1 H0 is Knocked Down/);
  });

  it('Hypnotic Gaze: 3+ makes the target Distracted', () => {
    const { b, p } = setup(['Hypnotic Gaze']);
    const r = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'gaze' }, ctx('home', dice(face(3)), { profiles: p }));
    expect(pc(r, 'a1').distracted).toBe(true);
    expect(lastLog(r)).toMatch(/is Distracted/);
    expect(pc(applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'gaze' }, ctx('home', dice(face(2)), { profiles: p })), 'a1').distracted).toBeUndefined();
  });

  it('a chainsaw on a foul: +3, after a kick-back roll', () => {
    const { b, p } = setup(['Chainsaw']);
    pc(b, 'a1').status = 'prone';
    const plain = withProfiles(b, { h1: prof(), a1: prof() });
    expect(() => applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1', chainsaw: true }, ctx('home', undefined, { profiles: plain }))).toThrow(/does not have a Chainsaw/);
    const hit = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1', chainsaw: true }, ctx('home', dice(face(5), face(2), face(3), face(1), face(2)), { profiles: p }));
    expect(lastLog(hit)).toMatch(/chainsaw \+3: 2\+3\+3 = 8 against 8\+: broken/);
    const kick = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1', chainsaw: true }, ctx('home', dice(face(1), face(1), face(2)), { profiles: p }));
    expect(lastLog(kick)).toMatch(/kick-back roll 1, #1 H0 is Knocked Down/);
  });
});

describe('re-rolls', () => {
  const dodgeFail = (skills: string[], d = 1) => {
    let b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 2, 1);
    const p = withProfiles(b, { h1: prof({ skills }) });
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 0, y: 1 }, ctx('home', undefined, { profiles: p }));
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'dodge' }, ctx('home', dice(face(d)), { profiles: p }));
    return { b, p };
  };

  it('needs a failed roll by your own player, once', () => {
    expect(() => applyBoardAction(board(), { type: 'reroll_last', source: 'team' }, ctx('home'))).toThrow(/no roll to re-roll/);
    const { b, p } = dodgeFail([], 6);
    expect(() => applyBoardAction(b, { type: 'reroll_last', source: 'team' }, ctx('home', undefined, { profiles: p }))).toThrow(/passed/);
    const fail = dodgeFail([]);
    expect(() => applyBoardAction(fail.b, { type: 'reroll_last', source: 'team' }, ctx('away', undefined, { profiles: fail.p }))).toThrow(/Only that player's coach/);
    expect(() => applyBoardAction(fail.b, { type: 'reroll_last', source: 'skill' }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/no skill/);
    expect(() => applyBoardAction(fail.b, { type: 'reroll_last', source: 'pro' }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/does not have Pro/);
    expect(() => applyBoardAction(fail.b, { type: 'reroll_last', source: 'veteran' }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/not the team's Veteran/);
    expect(() => applyBoardAction(fail.b, { type: 'reroll_last', source: 'brawler' }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/Brawler re-rolls/);
    expect(() => applyBoardAction(fail.b, { type: 'reroll_last', source: 'magic' as never }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/Unknown re-roll/);
    const r = applyBoardAction(fail.b, { type: 'reroll_last', source: 'team' }, ctx('home', dice(face(5)), { profiles: fail.p }));
    expect(lastLog(r)).toMatch(/re-rolled the Dodge for #1 H0 \(Team re-roll, 1 left\): needs 3\+, rolled 5: success/);
    expect(r.rerolls.home).toBe(1);
    expect(() => applyBoardAction(r, { type: 'reroll_last', source: 'team' }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/only be re-rolled once/);
    // team re-rolls are for your own turn, while you have one
    const theirs = structuredClone(fail.b); theirs.active = 'away';
    expect(() => applyBoardAction(theirs, { type: 'reroll_last', source: 'team' }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/own turn/);
    const none = structuredClone(fail.b); none.rerolls.home = 0;
    expect(() => applyBoardAction(none, { type: 'reroll_last', source: 'team' }, ctx('home', undefined, { profiles: fail.p }))).toThrow(/No team re-rolls/);
    // a new turn forgets the roll
    expect(applyBoardAction(fail.b, { type: 'end_turn' }, ctx('home')).lastRoll).toBeNull();
  });

  it('Loner: a failed roll loses the team re-roll', () => {
    const { b, p } = dodgeFail(['Loner (4+)']);
    const lost = applyBoardAction(b, { type: 'reroll_last', source: 'team' }, ctx('home', dice(face(3)), { profiles: p }));
    expect(lastLog(lost)).toMatch(/Loner \(4\+\) roll 3, the re-roll is lost \(1 left\)/);
    const ok = applyBoardAction(b, { type: 'reroll_last', source: 'team' }, ctx('home', dice(face(4), face(6)), { profiles: p }));
    expect(lastLog(ok)).toMatch(/Loner 4, fine\): needs 3\+, rolled 6: success/);
  });

  it('Dodge re-rolls once per turn; Pro needs 3+', () => {
    const { b, p } = dodgeFail(['Dodge', 'Pro']);
    const r = applyBoardAction(b, { type: 'reroll_last', source: 'skill' }, ctx('home', dice(face(2)), { profiles: p }));
    expect(lastLog(r)).toMatch(/Skill re-roll \(Dodge\)\): needs 3\+, rolled 2: failed/);
    expect(pc(r, 'h1').used).toEqual(['Dodge']);
    // a second dodge failing this turn cannot use Dodge again
    const second = { ...r, lastRoll: { ...r.lastRoll!, rerolled: false } };
    expect(() => applyBoardAction(second, { type: 'reroll_last', source: 'skill' }, ctx('home', undefined, { profiles: p }))).toThrow(/once per turn/);
    // Pro: a 2 fails and the roll stands; a 3+ re-rolls
    const proFail = applyBoardAction(second, { type: 'reroll_last', source: 'pro' }, ctx('home', dice(face(2)), { profiles: p }));
    expect(lastLog(proFail)).toMatch(/tries Pro: rolled 2, no re-roll/);
    expect(() => applyBoardAction(proFail, { type: 'reroll_last', source: 'team' }, ctx('home', undefined, { profiles: p }))).toThrow(/only be re-rolled once/);
    const proOk = applyBoardAction(second, { type: 'reroll_last', source: 'pro' }, ctx('home', dice(face(3), face(5)), { profiles: p }));
    expect(lastLog(proOk)).toMatch(/\(Pro; Pro 3, fine\): needs 3\+, rolled 5: success/);
    const proAgain = { ...proOk, lastRoll: { ...proOk.lastRoll!, rerolled: false, ok: false } };
    expect(() => applyBoardAction(proAgain, { type: 'reroll_last', source: 'pro' }, ctx('home', undefined, { profiles: p }))).toThrow(/once per activation/);
  });

  it('the Veteran re-rolls a failed pick-up, catch, pass or block once a game', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    const p = withProfiles(b, { h1: prof({ veteran: true }) });
    b = applyBoardAction(b, { type: 'ball', x: 1, y: 0 }, ctx('home'));
    const dodge = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'rush' }, ctx('home', dice(face(1)), { profiles: p }));
    expect(() => applyBoardAction(dodge, { type: 'reroll_last', source: 'veteran' }, ctx('home', undefined, { profiles: p }))).toThrow(/pick-up, catch or pass/);
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'pickup' }, ctx('home', dice(face(1)), { profiles: p }));
    const r = applyBoardAction(b, { type: 'reroll_last', source: 'veteran' }, ctx('home', dice(face(4)), { profiles: p }));
    expect(lastLog(r)).toMatch(/re-rolled the Pick up for #1 H0 \(Veteran\): needs 3\+, rolled 4: success/);
    expect(r.veteranUsed!.home).toBe(true);
    const later = applyBoardAction(r, { type: 'test', pieceId: 'h1', kind: 'pickup' }, ctx('home', dice(face(1)), { profiles: p }));
    expect(() => applyBoardAction(later, { type: 'reroll_last', source: 'veteran' }, ctx('home', undefined, { profiles: p }))).toThrow(/used their re-roll this game/);
  });

  it('re-rolls block dice: all of them with a team re-roll, one Both Down with Brawler, one die with Pro', () => {
    let b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 2, 0);
    const p = withProfiles(b, { h1: prof({ st: 4, skills: ['Brawler', 'Pro'] }) });
    // ST 4 against 3: two dice, Both Down and Player Down (faces 2 and 1)
    b = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(2), face(1)), { profiles: p }));
    expect(b.lastRoll).toMatchObject({ kind: 'block', results: ['Both Down', 'Player Down'], dice: 2, chooser: 'home' });
    const brawl = applyBoardAction(b, { type: 'reroll_last', source: 'brawler' }, ctx('home', dice(face(6)), { profiles: p }));
    expect(brawl.lastRoll).toMatchObject({ results: ['Pow', 'Player Down'], rerolled: true });
    expect(lastLog(brawl)).toMatch(/re-rolled one block die for #1 H0 against #1 A0 \(Brawler\): Pow, Player Down, the home coach chooses/);
    const pro = applyBoardAction(b, { type: 'reroll_last', source: 'pro' }, ctx('home', dice(face(4), face(5)), { profiles: p }));
    expect(pro.lastRoll).toMatchObject({ results: ['Both Down', 'Stumble'] });
    const pick = applyBoardAction(b, { type: 'reroll_last', source: 'pro', die: 0 }, ctx('home', dice(face(4), face(6)), { profiles: p }));
    expect(pick.lastRoll).toMatchObject({ results: ['Pow', 'Player Down'] });
    const team = applyBoardAction(b, { type: 'reroll_last', source: 'team' }, ctx('home', dice(face(6), face(6)), { profiles: p }));
    expect(team.lastRoll).toMatchObject({ results: ['Pow', 'Pow'] });
    const vet = applyBoardAction(b, { type: 'reroll_last', source: 'veteran' }, ctx('home', dice(face(3), face(3)), { profiles: withProfiles(b, { h1: prof({ st: 4, veteran: true }) }) }));
    expect(vet.lastRoll).toMatchObject({ results: ['Push', 'Push'] });
    // no Brawler on a Blitz, or without a Both Down
    const blitz = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1', blitz: true }, ctx('home', dice(face(2), face(1)), { profiles: p }));
    expect(() => applyBoardAction(blitz, { type: 'reroll_last', source: 'brawler' }, ctx('home', undefined, { profiles: p }))).toThrow(/not a Blitz/);
    const clean = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(3), face(1)), { profiles: p }));
    expect(() => applyBoardAction(clean, { type: 'reroll_last', source: 'brawler' }, ctx('home', undefined, { profiles: p }))).toThrow(/no Both Down/);
  });
});
