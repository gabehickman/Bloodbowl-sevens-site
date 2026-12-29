import { describe, expect, it } from 'vitest';
import { applyBoardAction, comparePitch, newBoard, pitchTally, type ActContext, type BoardState, type Piece } from '../src/shared/board.ts';
import {
  armourCheck, casualtyResult, injuryResult, markers, planBlock, planFoul, planTest, profileKey, setupProblems, testOutcome, turnsPerHalf, type PitchProfile,
} from '../src/shared/pitchRules.ts';

const prof = (o: Partial<PitchProfile> = {}): PitchProfile => ({ ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [], niggles: 0, ...o });
/** A queue of dice: each value is a face (1–6 for D6, 1–16 for D16 calls get scaled by the caller's sides). */
const dice = (...faces: number[]) => {
  const q = [...faces];
  return { rng: () => { const f = q.shift(); if (f == null) throw new Error('out of dice'); return f; } };
};
/** rng value that makes `1 + floor(rng * sides)` equal `face`. */
const face = (f: number, sides = 6) => (f - 0.5) / sides;

const roster = {
  home: Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, label: `#${i + 1} H${i}` })),
  away: Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, label: `#${i + 1} A${i}` })),
};
const profiles: Record<string, PitchProfile> = {};
for (const side of ['home', 'away'] as const) for (const r of roster[side]) profiles[`${side}:${r.id}`] = prof();
const ctx = (side: 'home' | 'away', rng: () => number, extra: Partial<ActContext> = {}): ActContext => ({ side, who: side === 'home' ? 'Ana' : 'Bob', roster, rng, now: 't', profiles, ...extra });

/** A Sevens board with every circle assigned and two players placed side by side. */
function board(): BoardState {
  let b = newBoard(7, { home: 2, away: 1 }, { home: 1, away: 0 });
  b = applyBoardAction(b, { type: 'auto_assign' }, ctx('home', () => 0.5));
  b = applyBoardAction(b, { type: 'auto_assign' }, ctx('away', () => 0.5));
  return b;
}
const put = (b: BoardState, id: string, x: number, y: number) => { const p = b.pieces.find((q) => q.id === id)!; p.x = x; p.y = y; p.dugout = null; p.status = 'standing'; return p; };
const pc = (b: BoardState, id: string) => b.pieces.find((p) => p.id === id)!;
const lastLog = (b: BoardState) => b.log[b.log.length - 1].text;

describe('target numbers', () => {
  const pieces: Piece[] = [
    { id: 'h1', side: 'home', playerId: 'h1', x: 5, y: 5, status: 'standing', dugout: null },
    { id: 'a1', side: 'away', playerId: 'a1', x: 6, y: 5, status: 'standing', dugout: null },
    { id: 'a2', side: 'away', playerId: 'a2', x: 6, y: 6, status: 'prone', dugout: null },
  ];
  it('counts standing opponents marking a square', () => {
    expect(markers(pieces, 'home', { x: 5, y: 5 }).map((p) => p.id)).toEqual(['a1']);
    expect(markers(pieces, 'home', { x: 7, y: 7 })).toHaveLength(0); // the prone player does not mark
  });
  it('dodges with −1 per marker, picks up in the rain, rushes harder in a Blizzard', () => {
    expect(planTest('dodge', prof(), { pieces, side: 'home', at: { x: 5, y: 5 } })).toMatchObject({ need: 4, chance: 50 });
    expect(planTest('dodge', prof({ skills: ['Dodge'] }), { pieces, side: 'home', at: { x: 4, y: 4 } })).toMatchObject({ need: 3, reroll: 'Dodge' });
    expect(planTest('pickup', prof(), { pieces, side: 'home', at: { x: 5, y: 5 }, weather: 'Pouring Rain' }).need).toBe(5);
    expect(planTest('rush', prof(), { pieces, side: 'home', at: { x: 5, y: 5 }, weather: 'Blizzard' }).need).toBe(3);
    expect(planTest('rush', prof(), { pieces, side: 'home', at: { x: 5, y: 5 } }).need).toBe(2);
    // never better than 2+ or worse than 6+
    expect(planTest('dodge', prof({ ag: 1 }), { pieces, side: 'home', at: { x: 4, y: 4 }, extra: 3 }).need).toBe(2);
    expect(planTest('dodge', prof({ ag: 5 }), { pieces, side: 'home', at: { x: 5, y: 5 }, extra: -3 }).need).toBe(6);
  });
  it('passes with the range band, Accurate and Nerves of Steel, and names the result', () => {
    const short = { label: 'Short Pass', modifier: -1 };
    const plan = planTest('pass', prof({ pa: 3 }), { pieces, side: 'home', at: { x: 5, y: 5 }, band: short, weather: 'Very Sunny' });
    expect(plan.need).toBe(6); // 3+ with −1 short, −1 marked, −1 sunny
    expect(planTest('pass', prof({ pa: 3, skills: ['Accurate', 'Nerves of Steel'] }), { pieces, side: 'home', at: { x: 5, y: 5 }, band: short }).need).toBe(3);
    expect(testOutcome(plan, 1, prof({ pa: 3 })).text).toMatch(/Fumbled/);
    expect(testOutcome(plan, 6, prof({ pa: 3 })).text).toMatch(/Accurate/);
    // BB2025 has no Wildly Inaccurate: 1 after modifiers is still Inaccurate; below 1 is Fumbled (FAQ)
    expect(testOutcome(plan, 4, prof({ pa: 3 })).text).toMatch(/^Inaccurate/); // 4 − 3 = 1 after modifiers
    expect(testOutcome(plan, 5, prof({ pa: 3 })).text).toMatch(/^Inaccurate/);
    expect(testOutcome({ ...plan, mod: -3 }, 2, prof({ pa: 3 })).text).toMatch(/^Fumbled \(below 1/);
    // Safe Pass only saves a natural 1, not a fumble made by modifiers
    expect(testOutcome({ ...plan, mod: -3 }, 2, prof({ pa: 3, skills: ['Safe Pass'] })).text).toBe('Fumbled (below 1 after modifiers): the ball bounces from the thrower. Turnover.');
    expect(testOutcome(plan, 3, prof({ pa: null })).text).toMatch(/no Passing Ability/);
  });
  it('natural 1s fail and 6s pass', () => {
    const plan = planTest('dodge', prof({ ag: 2 }), { pieces, side: 'home', at: { x: 4, y: 4 } });
    expect(testOutcome(plan, 1).ok).toBe(false);
    expect(testOutcome({ ...plan, need: 6 }, 6).ok).toBe(true);
  });
});

describe('armour, injury and casualty tables', () => {
  it('breaks armour on AV or more, spends Mighty Blow only where it breaks it, honours Claws and Iron Hard Skin', () => {
    expect(armourCheck([4, 5], 9, prof(), {}).broken).toBe(true);
    expect(armourCheck([4, 4], 9, prof(), {}).broken).toBe(false);
    expect(armourCheck([4, 4], 9, prof(), { plusOne: true })).toMatchObject({ broken: true, usedPlusOne: true });
    expect(armourCheck([5, 5], 9, prof(), { plusOne: true })).toMatchObject({ broken: true, usedPlusOne: false });
    expect(armourCheck([4, 4], 10, prof(), { claws: true }).broken).toBe(true);
    expect(armourCheck([4, 4], 10, prof({ skills: ['Iron Hard Skin'] }), { claws: true, plusOne: true }).broken).toBe(false);
  });
  it('reads the core, Stunty and Sevens injury tables, with Thick Skull', () => {
    expect(injuryResult(7, 'core', prof()).step).toBe('stunned');
    expect(injuryResult(8, 'core', prof()).step).toBe('ko');
    expect(injuryResult(8, 'core', prof({ skills: ['Thick Skull'] })).step).toBe('stunned');
    expect(injuryResult(10, 'core', prof()).step).toBe('cas');
    expect(injuryResult(9, 'core', prof({ skills: ['Stunty'] })).step).toBe('bh');
    expect(injuryResult(7, 'core', prof({ skills: ['Stunty'] })).step).toBe('ko');
    expect(injuryResult(10, 'sevens', prof())).toMatchObject({ step: 'cas', sevens: 'bh' });
    expect(injuryResult(11, 'sevens', prof())).toMatchObject({ sevens: 'sh' });
    expect(injuryResult(12, 'sevens', prof())).toMatchObject({ sevens: 'dead' });
    expect(injuryResult(9, 'sevens', prof({ skills: ['Stunty'] }))).toMatchObject({ sevens: 'bh' });
  });
  it('reads the BB2025 casualty table and the lasting injury D6', () => {
    expect(casualtyResult(8).code).toBe('bh');
    expect(casualtyResult(9).code).toBe('sh');
    expect(casualtyResult(12).code).toBe('si');
    expect(casualtyResult(13, 2).code).toBe('li-AV');
    expect(casualtyResult(14, 3).code).toBe('li-MA');
    expect(casualtyResult(13, 4).code).toBe('li-PA');
    expect(casualtyResult(13, 5).code).toBe('li-AG');
    expect(casualtyResult(13, 6).code).toBe('li-ST');
    expect(casualtyResult(15).code).toBe('dead');
    expect(casualtyResult(18).code).toBe('dead');
  });
});

describe('blocks and set-up', () => {
  it('counts assists from free team-mates, and Guard while marked', () => {
    const pieces: Piece[] = [
      { id: 'h1', side: 'home', playerId: 'h1', x: 5, y: 5, status: 'standing', dugout: null },
      { id: 'a1', side: 'away', playerId: 'a1', x: 6, y: 5, status: 'standing', dugout: null },
      { id: 'h2', side: 'home', playerId: 'h2', x: 7, y: 4, status: 'standing', dugout: null }, // assists, free
      { id: 'h3', side: 'home', playerId: 'h3', x: 7, y: 6, status: 'standing', dugout: null }, // marked by a2
      { id: 'a2', side: 'away', playerId: 'a2', x: 8, y: 7, status: 'standing', dugout: null },
    ];
    const p = { 'home:h1': prof(), 'home:h2': prof(), 'home:h3': prof(), 'away:a1': prof(), 'away:a2': prof() };
    const plan = planBlock(pieces, pieces[0], pieces[1], p);
    expect(plan).toMatchObject({ attackerSt: 4, defenderSt: 3, dice: 2, chooser: 'attacker', offensive: ['h2'] });
    const guarded = planBlock(pieces, pieces[0], pieces[1], { ...p, 'home:h3': prof({ skills: ['Guard'] }) });
    expect(guarded).toMatchObject({ attackerSt: 5, dice: 2 });
    const big = planBlock(pieces, pieces[1], pieces[0], { ...p, 'away:a1': prof({ st: 7 }) });
    expect(big).toMatchObject({ dice: 2, chooser: 'attacker' }); // 7 against 3 + 1 assist from h2
    const huge = planBlock(pieces.slice(0, 2), pieces[1], pieces[0], { ...p, 'away:a1': prof({ st: 7 }) });
    expect(huge).toMatchObject({ attackerSt: 7, defenderSt: 3, dice: 3 });
    const weak = planBlock(pieces.slice(0, 2), pieces[0], pieces[1], { ...p, 'away:a1': prof({ st: 5 }) });
    expect(weak).toMatchObject({ dice: 2, chooser: 'defender' });
  });
  it('warns about the Line of Scrimmage, wide zones and too many players', () => {
    const pitch = { length: 20, width: 11, wide: 2 };
    const mk = (id: string, x: number, y: number): Piece => ({ id, side: 'home', playerId: null, x, y, status: 'standing', dugout: null });
    // Sevens: the home Line of Scrimmage is 6 squares in from the End Zone (column 6); columns 7 to 12 are No Man's Land
    const ok = [mk('1', 6, 4), mk('2', 6, 5), mk('3', 6, 6), mk('4', 3, 0), mk('5', 3, 10)];
    expect(setupProblems(ok, 'home', pitch, 7)).toEqual([]);
    const bad = [mk('1', 6, 4), mk('2', 2, 0), mk('3', 2, 1), mk('4', 15, 5), mk('5', 9, 5)];
    const out = setupProblems(bad, 'home', pitch, 7).join(' ');
    expect(out).toMatch(/1 in the opponent's half/);
    expect(out).toMatch(/1 in No Man's Land/);
    expect(out).toMatch(/only 1 on the Line of Scrimmage/);
    expect(out).toMatch(/2 in the top wide zone \(at most 1\)/);
    expect(setupProblems(Array.from({ length: 8 }, (_, i) => mk(String(i), 6, i + 2)), 'home', pitch, 7).join(' ')).toMatch(/8 players on the pitch/);
    expect(turnsPerHalf(7)).toBe(6);
    expect(turnsPerHalf(11)).toBe(8);
  });
});

describe('rules-aware rolls on the pitch', () => {
  it('rolls the weather and the kick-off, re-rolling the weather on Changing Weather, and checks set-ups', () => {
    let b = board();
    b = applyBoardAction(b, { type: 'weather' }, ctx('home', dice(face(6), face(6)).rng));
    expect(b.weather).toEqual({ name: 'Blizzard', roll: 12 });
    b = applyBoardAction(b, { type: 'kickoff' }, ctx('home', dice(face(4), face(4), face(3), face(4)).rng));
    expect(b.kickoff?.name).toBe('Changing Weather');
    expect(b.weather?.name).toBe('Perfect Conditions');
    expect(b.log.some((l) => /set-up check/.test(l.text))).toBe(false); // the default formation is a legal set-up
    // a player stepping off the Line of Scrimmage leaves too few on it
    const front = b.pieces.find((p) => p.side === 'home' && p.x === 6)!;
    b = applyBoardAction(b, { type: 'move', pieceId: front.id, x: 2, y: 5 }, ctx('home', () => 0.5));
    b = applyBoardAction(b, { type: 'kickoff' }, ctx('home', dice(face(1), face(2)).rng));
    expect(b.log.some((l) => /set-up check, home team: only 2 on the Line of Scrimmage/.test(l.text))).toBe(true);
  });

  it('rolls a Dodge with the right target and refuses unassigned or off-pitch players', () => {
    let b = board();
    put(b, 'h1', 5, 5); put(b, 'a1', 6, 5);
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'dodge' }, ctx('home', dice(face(4)).rng));
    expect(lastLog(b)).toMatch(/Dodge for #\d H\d: needs 4\+ \(AG 3\+, −1: 1 opponent marking the square moved into\), rolled 4: success/);
    pc(b, 'h2').playerId = null;
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h2', kind: 'dodge' }, ctx('home', () => 0.5))).toThrow(/Assign a roster player/);
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'pass' }, ctx('home', () => 0.5))).toThrow(/range ruler/);
  });

  it('passes off the range ruler and stops long passes in a Blizzard', () => {
    let b = board();
    put(b, 'h1', 5, 5);
    for (const p of b.pieces) if (p.side === 'away') { p.x = null; p.y = null; p.dugout = 'reserves'; }
    b = applyBoardAction(b, { type: 'ruler', from: { x: 5, y: 5 }, to: { x: 10, y: 5 } }, ctx('home', () => 0.5));
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'pass' }, ctx('home', dice(face(3)).rng));
    expect(lastLog(b)).toMatch(/Pass .*needs 5\+ \(PA 4\+, −1: Short Pass\), rolled 3: Inaccurate/);
    b.ruler = { from: { x: 5, y: 5 }, to: { x: 14, y: 5 }, side: 'home' };
    b.weather = { name: 'Blizzard', roll: 12 };
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'pass' }, ctx('home', () => 0.5))).toThrow(/Blizzard/);
  });

  it('runs armour, injury and casualty, fills the report, and lets the Apothecary choose', () => {
    let b = board();
    const victim = put(b, 'h1', 5, 5);
    b.carrier = 'h1'; b.ball = { x: 5, y: 5 };
    // armour 5+5 breaks AV 9, injury 6+5 = casualty, casualty D16 13, lasting D6 6 (−1 ST)
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', dice(face(5), face(5), face(6), face(5), face(13, 16), face(6)).rng));
    let v = pc(b, 'h1');
    expect(v.dugout).toBe('cas');
    expect(v.injury?.code).toBe('li-ST');
    expect(b.carrier).toBeNull();
    expect(b.ball).toEqual({ x: 5, y: 5 });
    expect(pitchTally(b).injuries.home[victim.playerId!]).toBe('li-ST');
    // only the owner may use their Apothecary; second roll 3 = Badly Hurt
    expect(() => applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('away', () => 0.5))).toThrow(/own team/);
    b = applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('home', dice(face(3, 16), face(1)).rng));
    expect(b.apothecaries.home).toBe(0);
    expect(pc(b, 'h1').apothecary?.second.code).toBe('bh');
    expect(() => applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('home', () => 0.5))).toThrow(/Choose which/);
    b = applyBoardAction(b, { type: 'apothecary_pick', pieceId: 'h1', pick: 'second' }, ctx('home', () => 0.5));
    v = pc(b, 'h1');
    expect(v.dugout).toBe('reserves');
    expect(v.injury).toBeNull();
    expect(pitchTally(b).injuries.home[victim.playerId!]).toBeUndefined();
    expect(() => applyBoardAction(b, { type: 'apothecary', pieceId: 'h2' }, ctx('home', () => 0.5))).toThrow(/Knocked-out or suffered a Casualty/);
  });

  it('knocks players out, patches a KO back onto the pitch as Stunned, and rolls KO recovery', () => {
    let b = board();
    put(b, 'h1', 5, 5); put(b, 'a1', 12, 5);
    // armour 6+4, injury 4+4 = KO
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', dice(face(6), face(4), face(4), face(4)).rng));
    expect(pc(b, 'h1').dugout).toBe('ko');
    b = applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('home', () => 0.5));
    expect(pc(b, 'h1')).toMatchObject({ x: 5, y: 5, status: 'stunned', dugout: null });
    // a held armour roll leaves the player prone; Mighty Blow goes on injury when armour broke without it
    b = applyBoardAction(b, { type: 'armour', pieceId: 'a1' }, ctx('home', dice(face(2), face(3)).rng));
    expect(pc(b, 'a1')).toMatchObject({ status: 'prone', dugout: null });
    pc(b, 'a1').status = 'standing';
    b = applyBoardAction(b, { type: 'armour', pieceId: 'a1', plusOne: true }, ctx('home', dice(face(5), face(5), face(4), face(3)).rng));
    expect(pc(b, 'a1').dugout).toBe('ko'); // 4+3+1 = 8
    b = applyBoardAction(b, { type: 'ko_recovery', bonus: { away: 1 } }, ctx('home', dice(face(3)).rng));
    expect(pc(b, 'a1').dugout).toBe('reserves');
    expect(() => applyBoardAction(b, { type: 'ko_recovery' }, ctx('home', () => 0.5))).toThrow(/Nobody/);
  });

  it('uses the Sevens injury table and leaves the Sevens Apothecary to the coaches', () => {
    let b = board();
    put(b, 'h1', 5, 5);
    const sevens = (side: 'home' | 'away', rng: () => number) => ctx(side, rng, { injuries: 'sevens' });
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, sevens('away', dice(face(6), face(6), face(6), face(5)).rng));
    expect(pc(b, 'h1').injury?.code).toBe('sh');
    b = applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, sevens('home', () => 0.5));
    expect(lastLog(b)).toMatch(/patch-up/);
    expect(pc(b, 'h1').dugout).toBe('cas');
  });

  it('tells apart two players with the same id on different teams', () => {
    let b = board();
    put(b, 'h1', 5, 5).playerId = 'p1';
    put(b, 'a1', 12, 5).playerId = 'p1';
    const both = { ...profiles, 'home:p1': prof({ av: 8 }), 'away:p1': prof({ av: 10 }) };
    // 4+4 = 8 breaks AV 8 but not AV 10
    b = applyBoardAction(b, { type: 'armour', pieceId: 'a1' }, ctx('home', dice(face(4), face(4)).rng, { profiles: both }));
    expect(pc(b, 'a1').dugout).toBeNull();
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', dice(face(4), face(4), face(1), face(1)).rng, { profiles: both }));
    expect(lastLog(b)).toMatch(/broken|Injury roll/);
  });

  it('rolls blocks with the dice count and who chooses', () => {
    let b = board();
    for (const p of b.pieces) { p.x = null; p.y = null; p.dugout = 'reserves'; }
    put(b, 'h1', 5, 5); put(b, 'a1', 6, 5); put(b, 'h2', 7, 4);
    b = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(6), face(3)).rng));
    expect(lastLog(b)).toMatch(/ST 4 \(1 assist\) against 3, 2 dice, the home coach chooses: Pow, Push/);
    expect(() => applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'h2' }, ctx('home', () => 0.5))).toThrow(/other team/);
    put(b, 'a2', 12, 5);
    expect(() => applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a2' }, ctx('home', () => 0.5))).toThrow(/next to each other/);
  });

  it('counts turns per half, brings re-rolls back at half-time and lets a team add a Wandering Apothecary', () => {
    let b = board();
    b.rerolls = { home: 0, away: 0 };
    for (let i = 0; i < 6; i++) {
      b = applyBoardAction(b, { type: 'end_turn' }, ctx('home', () => 0.5));
      b = applyBoardAction(b, { type: 'end_turn' }, ctx('away', () => 0.5));
    }
    expect(lastLog(b)).toMatch(/turn 6 of 6\. That was the last turn of the first half/);
    b = applyBoardAction(b, { type: 'next_half' }, ctx('home', () => 0.5));
    expect(b.rerolls).toEqual({ home: 2, away: 1 });
    b = applyBoardAction(b, { type: 'apothecaries', side: 'away', delta: 1 }, ctx('away', () => 0.5));
    expect(b.apothecaries.away).toBe(1);
    expect(() => applyBoardAction(b, { type: 'apothecaries', side: 'home', delta: 1 }, ctx('away', () => 0.5))).toThrow(/own team/);
  });
});

describe('the match report and the pitch', () => {
  it('points out a casualty from the pitch that the report leaves out', () => {
    const pitch = { score: [0, 0] as [number, number], players: { home: {}, away: {} }, events: 0, injuries: { home: { h1: 'sh' as const }, away: {} } };
    const names = { home: { h1: 'Ana' }, away: {} };
    const teams = { home: 'Reds', away: 'Blues' };
    expect(comparePitch({ home: { players: { h1: { injury: 'sh' } } }, away: { players: {} } }, pitch, names, teams)).toEqual([]);
    expect(comparePitch({ home: { players: {} }, away: { players: {} } }, pitch, names, teams))
      .toEqual(['Ana (Reds): no injury in the report, Seriously Hurt on the pitch.']);
  });
});

describe('target numbers and tables: the less common cases', () => {
  const pieces: Piece[] = [
    { id: 'h1', side: 'home', playerId: 'h1', x: 5, y: 5, status: 'standing', dugout: null },
    { id: 'a1', side: 'away', playerId: 'a1', x: 6, y: 5, status: 'standing', dugout: null },
    { id: 'a2', side: 'away', playerId: 'a2', x: 4, y: 3, status: 'standing', dugout: null },
  ];
  const at = { x: 5, y: 5 };

  it('jumps use the more heavily marked square, and weather changes rushes, pick-ups, catches and passes', () => {
    // from (5,5): a1 marks it; landing at (3,2): a2 marks it too, so the higher count is 1 either way
    const jump = planTest('jump', prof(), { pieces, side: 'home', at: { x: 3, y: 2 }, from: at });
    expect(jump.need).toBe(4);
    expect(jump.mods[0]).toMatch(/1 opponent marking/);
    // two opponents next to the landing square
    const two = planTest('jump', prof(), { pieces, side: 'home', at: { x: 5, y: 4 } });
    expect(two.mods[0]).toMatch(/2 opponents marking/);
    expect(planTest('rush', prof(), { pieces, side: 'home', at, weather: 'Blizzard' }).need).toBe(3);
    expect(planTest('secure', prof(), { pieces, side: 'home', at }).need).toBe(2);
    expect(planTest('standup', prof(), { pieces, side: 'home', at }).need).toBe(4);
    expect(planTest('pickup', prof(), { pieces, side: 'home', at: { x: 1, y: 1 }, weather: 'Pouring Rain' }).need).toBe(4);
    expect(planTest('catch', prof(), { pieces, side: 'home', at, weather: 'Pouring Rain' }).need).toBe(5);
    expect(planTest('pass', prof(), { pieces, side: 'home', at: { x: 1, y: 1 }, weather: 'Very Sunny' }).need).toBe(5);
    // no PA reads as 7+, capped at 6
    expect(planTest('pass', prof({ pa: null }), { pieces, side: 'home', at: { x: 1, y: 1 } }).need).toBe(6);
  });

  it('Nerves of Steel ignores markers on catches and passes; Accurate helps short passes only; your own modifier counts', () => {
    const nos = prof({ skills: ['Nerves of Steel', 'Accurate'] });
    expect(planTest('catch', nos, { pieces, side: 'home', at }).need).toBe(3);
    expect(planTest('pass', nos, { pieces, side: 'home', at, band: { label: 'Short pass', modifier: -1 } }).need).toBe(4);
    expect(planTest('pass', nos, { pieces, side: 'home', at, band: { label: 'Long bomb', modifier: -3 } }).need).toBe(6);
    const extra = planTest('dodge', prof(), { pieces, side: 'home', at: { x: 1, y: 1 }, extra: 1 });
    expect(extra.need).toBe(2);
    expect(extra.mods).toEqual(['+1: your modifier']);
    expect(planTest('dodge', prof(), { pieces, side: 'home', at: { x: 1, y: 1 }, extra: -2 }).mods).toEqual(['−2: your modifier']);
  });

  it('reads pass results, fumbles and failures with a re-roll skill', () => {
    const plan = planTest('pass', prof(), { pieces, side: 'home', at: { x: 1, y: 1 } });
    expect(testOutcome(plan, 3, prof({ pa: null })).text).toMatch(/no Passing Ability/);
    expect(testOutcome(plan, 1, prof()).text).toMatch(/Fumbled/);
    expect(testOutcome(plan, 6, prof()).ok).toBe(true);
    expect(testOutcome(plan, 3, prof()).text).toMatch(/^Inaccurate/);
    const dodge = planTest('dodge', prof({ skills: ['Dodge'] }), { pieces, side: 'home', at });
    expect(testOutcome(dodge, 2).text).toBe('failed (Dodge gives a re-roll).');
    expect(testOutcome(dodge, 6).text).toBe('success.');
  });

  it('applies Stunty and Thick Skull on both injury tables', () => {
    const stunty = prof({ skills: ['Stunty'] });
    const thick = prof({ skills: ['Thick Skull'] });
    const both = prof({ skills: ['Stunty', 'Thick Skull'] });
    expect(injuryResult(7, 'sevens', stunty).step).toBe('ko');
    expect(injuryResult(7, 'sevens', both).label).toMatch(/Thick Skull/);
    expect(injuryResult(8, 'sevens', thick).label).toMatch(/Thick Skull/);
    expect(injuryResult(9, 'sevens', stunty).sevens).toBe('bh');
    expect(injuryResult(11, 'sevens', undefined).sevens).toBe('sh');
    expect(injuryResult(12, 'sevens', undefined).sevens).toBe('dead');
    expect(injuryResult(8, 'core', thick).step).toBe('stunned');
    expect(injuryResult(9, 'core', stunty).step).toBe('bh');
    expect(injuryResult(9, 'core', undefined).step).toBe('ko');
    expect(injuryResult(10, 'core', undefined).step).toBe('cas');
  });

  it('names every Lasting Injury', () => {
    expect([1, 3, 4, 5, 6].map((d) => casualtyResult(13, d).code)).toEqual(['li-AV', 'li-MA', 'li-PA', 'li-AG', 'li-ST']);
    expect(casualtyResult(14).code).toBe('li-AV');
    expect(casualtyResult(16).code).toBe('dead');
  });

  it('breaks armour with Claws and modifiers, and Iron Hard Skin ignores them all', () => {
    expect(armourCheck([4, 4], 10, undefined, { claws: true }).broken).toBe(true);
    const fouled = armourCheck([4, 4], 10, undefined, { mod: 2 });
    expect(fouled.broken).toBe(true);
    expect(fouled.text).toMatch(/4\+4\+2 = 10/);
    expect(armourCheck([3, 3], 10, undefined, { mod: -1 }).text).toMatch(/3\+3-1 = 5 against 10\+: holds/);
    expect(armourCheck([4, 5], 10, undefined, { plusOne: true, mod: 0 }).usedPlusOne).toBe(true);
    const ihs = armourCheck([4, 4], 10, prof({ skills: ['Iron Hard Skin'] }), { claws: true, plusOne: true, mod: 1 });
    expect(ihs.broken).toBe(false);
    expect(ihs.text).toMatch(/Iron Hard Skin/);
  });

  it('counts block assists with extra strength, and three dice when one side is more than twice as strong', () => {
    const p = { 'home:h1': prof({ st: 3 }), 'away:a1': prof({ st: 3 }) };
    const plan = planBlock(pieces, pieces[0], pieces[1], p, { attacker: 4 });
    expect(plan.attackerSt).toBe(7);
    expect(plan.dice).toBe(3);
    const weak = planBlock(pieces, pieces[0], pieces[1], p, { defender: 1 });
    expect(weak.chooser).toBe('defender');
    expect(weak.dice).toBe(2);
    // without profiles both are ST 3
    expect(planBlock(pieces, pieces[0], pieces[1], {}).dice).toBe(1);
  });

  it('warns about too many players, the wrong half and crowded wide zones', () => {
    const pitch = { length: 20, width: 11, wide: 2 };
    const many: Piece[] = Array.from({ length: 9 }, (_, i) => ({ id: `x${i}`, side: 'away', playerId: `x${i}`, x: 12, y: i < 2 ? i : 10, status: 'standing', dugout: null }));
    const out = setupProblems(many, 'away', pitch, 7);
    expect(out.join(' ')).toMatch(/9 players on the pitch/);
    expect(out.join(' ')).toMatch(/only 0 on the Line of Scrimmage/);
    expect(out.join(' ')).toMatch(/in the top wide zone|in the bottom wide zone/);
    const wrong = setupProblems([{ id: 'h', side: 'home', playerId: 'h', x: 15, y: 5, status: 'standing', dugout: null }], 'home', pitch, 7);
    expect(wrong.join(' ')).toMatch(/opponent's half/);
  });
});

describe('skills on dodges, jumps, catches, passes and pick-ups', () => {
  const P = (id: string, side: 'home' | 'away', x: number, y: number, status = 'standing'): Piece => ({ id, side, playerId: id, x, y, status: status as Piece['status'], dugout: null });
  const pieces = [P('h1', 'home', 5, 5), P('a1', 'away', 7, 5), P('a2', 'away', 4, 4)];
  // h1 dodges from (5,5) to (6,5): a1 marks the new square; a2 marked the square left
  const at = { x: 6, y: 5 };
  const from = { x: 5, y: 5 };

  it('counts the square moved into, and the opponents marking the square left', () => {
    const plain = planTest('dodge', prof(), { pieces, side: 'home', at, from, profiles: {} });
    expect(plain.need).toBe(4);
    expect(plain.notes).toEqual([]);
    const tail = planTest('dodge', prof({ skills: ['Dodge'] }), { pieces, side: 'home', at, from, profiles: { 'away:a2': prof({ skills: ['Prehensile Tail', 'Tackle', 'Diving Tackle', 'Shadowing', 'Arm Bar'] }) } });
    expect(tail.need).toBe(5);
    expect(tail.reroll).toBeUndefined();
    expect(tail.notes).toContain('Tackle: no Dodge re-roll');
    expect(tail.divingTackle).toEqual(['a2']);
    expect(testOutcome(tail, 5, undefined, (id) => `#${id}`).text).toMatch(/#a2 may use Diving Tackle.*makes it 1 against 3, a fail.*#a2 may use Shadowing/);
    expect(testOutcome(tail, 6).text).not.toMatch(/Diving Tackle/);
    expect(testOutcome(tail, 2).text).toMatch(/Arm Bar \(a2\): \+1/);
    // without a one-square step the pitch says so
    expect(planTest('dodge', prof(), { pieces, side: 'home', at }).notes?.[0]).toMatch(/move the player one square first/);
  });

  it('applies Stunty, Titchy, Two Heads and Break Tackle', () => {
    expect(planTest('dodge', prof({ skills: ['Stunty'] }), { pieces, side: 'home', at, from }).need).toBe(3);
    expect(planTest('dodge', prof(), { pieces, side: 'home', at, from, profiles: { 'away:a1': prof({ skills: ['Titchy'] }) } }).need).toBe(3);
    expect(planTest('dodge', prof({ skills: ['Titchy', 'Two Heads'] }), { pieces, side: 'home', at, from }).need).toBe(2);
    const bt = (st: number) => planTest('dodge', prof({ st, ag: 5, skills: ['Break Tackle'] }), { pieces, side: 'home', at, from, breakTackle: true }).need;
    expect([bt(3), bt(4), bt(5)]).toEqual([5, 4, 3]);
    expect(planTest('dodge', prof({ ag: 5, skills: ['Break Tackle'] }), { pieces, side: 'home', at, from }).need).toBe(6);
  });

  it('jumps take Prehensile Tail and Very Long Legs into account', () => {
    const jp = [P('h1', 'home', 7, 7), P('a1', 'away', 6, 6), P('a2', 'away', 4, 4), P('a3', 'away', 4, 5)];
    // jumping from (5,5) to (7,7): (5,5) is marked by a1, a2 and a3; (7,7) by a1
    const j = planTest('jump', prof(), { pieces: jp, side: 'home', at: { x: 7, y: 7 }, from: { x: 5, y: 5 }, profiles: { 'away:a2': prof({ skills: ['Prehensile Tail', 'Diving Tackle'] }) } });
    expect(j.mod).toBe(-4);
    expect(j.divingTackle).toEqual(['a2']);
    expect(planTest('jump', prof({ skills: ['Very Long Legs'] }), { pieces: jp, side: 'home', at: { x: 7, y: 7 }, from: { x: 5, y: 5 } }).mod).toBe(-2);
  });

  it('Big Hand, Extra Arms, Disturbing Presence, Cannoneer and Safe Pass', () => {
    const near = { pieces, side: 'home' as const, at: { x: 5, y: 5 }, weather: 'Pouring Rain' as const };
    expect(planTest('pickup', prof(), near).need).toBe(5);
    expect(planTest('pickup', prof({ skills: ['Big Hand', 'Extra Arms'] }), near).need).toBe(2);
    const dp = { 'away:a1': prof({ skills: ['Disturbing Presence'] }) };
    expect(planTest('catch', prof({ skills: ['Extra Arms'] }), { pieces, side: 'home', at: { x: 5, y: 5 }, profiles: dp }).need).toBe(4);
    expect(planTest('pass', prof(), { pieces, side: 'home', at: { x: 1, y: 9 }, profiles: dp }).need).toBe(4);
    expect(planTest('pass', prof(), { pieces, side: 'home', at: { x: 5, y: 5 }, profiles: dp }).need).toBe(6);
    expect(planTest('pass', prof({ skills: ['Cannoneer'] }), { pieces, side: 'home', at: { x: 1, y: 9 }, band: { label: 'Long Pass', modifier: -2 } }).need).toBe(5);
    const plan = planTest('pass', prof({ skills: ['Safe Pass'] }), { pieces, side: 'home', at: { x: 1, y: 9 } });
    expect(testOutcome(plan, 1, prof({ skills: ['Safe Pass'] })).text).toMatch(/Safe Pass: they keep the ball/);
    expect(testOutcome(plan, 3, prof({ pa: null, skills: ['Safe Pass'] })).text).toBe('Fumbled: this player has no Passing Ability. Turnover.');
  });
});

describe('blocks and fouls with skills', () => {
  const P = (id: string, side: 'home' | 'away', x: number, y: number, status = 'standing'): Piece => ({ id, side, playerId: id, x, y, status: status as Piece['status'], dugout: null });

  it('Horns on a Blitz, Dauntless, Foul Appearance, and Defensive stopping Guard', () => {
    const ps = [P('h1', 'home', 5, 5), P('a1', 'away', 6, 5), P('h2', 'home', 7, 5), P('a2', 'away', 8, 5)];
    const pr = { 'home:h1': prof({ st: 3, skills: ['Horns', 'Dauntless'] }), 'away:a1': prof({ st: 5, skills: ['Foul Appearance'] }), 'home:h2': prof({ skills: ['Guard'] }), 'away:a2': prof() };
    const plain = planBlock(ps, ps[0], ps[1], pr);
    // h2 assists despite a2 marking it, thanks to Guard
    expect(plain.offensive).toEqual(['h2']);
    expect(plain.dauntless).toBe(true);
    expect(plain.foulAppearance).toBe(true);
    const blitz = planBlock(ps, ps[0], ps[1], pr, { blitz: true });
    // Dauntless compares unmodified Strength; Horns is a modifier applied afterwards
    expect(blitz.attackerBase).toBe(3);
    expect(blitz.attackerMods).toBe(1);
    expect(blitz.attackerSt).toBe(5);
    expect(blitz.notes.join(' ')).toMatch(/Horns/);
    // a2 has Defensive: during home's turn h2 cannot use Guard
    const def = planBlock(ps, ps[0], ps[1], { ...pr, 'away:a2': prof({ skills: ['Defensive'] }) });
    expect(def.offensive).toEqual([]);
    expect(planBlock(ps, ps[0], ps[1], pr, { attacker: -2 }).notes[0]).toBe('-2 ST to the blocker');
  });

  it('works out foul assists, Dirty Player and Sneaky Git', () => {
    const ps = [P('h1', 'home', 5, 5), P('a1', 'away', 6, 5, 'prone'), P('h2', 'home', 7, 5), P('h3', 'home', 7, 6), P('a2', 'away', 4, 5)];
    const pr = { 'home:h1': prof({ skills: ['Dirty Player', 'Sneaky Git'] }) };
    const f = planFoul(ps, ps[0], ps[1], pr);
    expect(f.offensive.sort()).toEqual(['h2', 'h3']);
    expect(f.defensive).toEqual(['a2']);
    expect(f.mod).toBe(1);
    expect(f.dirtyPlayer && f.sneakyGit).toBe(true);
  });
});

describe('the pitch engine: fouls, blocks, armour, Regeneration and Decay', () => {
  /** Profiles by piece id (pieces hold roster players with other ids). */
  const withProfiles = (b: BoardState, extra: Record<string, PitchProfile>) => ({ ...profiles, ...Object.fromEntries(Object.entries(extra).map(([id, v]) => [profileKey(pc(b, id)), v])) });

  it('remembers the square a player moved from, and forgets it at the end of the turn', () => {
    let b = board();
    put(b, 'h1', 5, 0);
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 6, y: 0 }, ctx('home', () => 0.5));
    expect(pc(b, 'h1').from).toEqual({ x: 5, y: 0 });
    // a jump must end two squares away
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'jump' }, ctx('home', () => 0.5))).toThrow(/two squares/);
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 8, y: 0 }, ctx('home', () => 0.5));
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'jump' }, ctx('home', () => face(6)));
    expect(lastLog(b)).toMatch(/Jump for .*success/);
    b = applyBoardAction(b, { type: 'end_turn' }, ctx('home', () => 0.5));
    expect(pc(b, 'h1').from).toBeUndefined();
  });

  it('rolls Dauntless and Foul Appearance with a block, and remembers the blocker for the Armour roll', () => {
    let b = board();
    put(b, 'h1', 9, 0); put(b, 'a1', 10, 0);
    const pr = withProfiles(b, { 'h1': prof({ st: 3, skills: ['Dauntless', 'Mighty Blow', 'Claws'] }), 'a1': prof({ st: 5, av: 10, skills: ['Foul Appearance'] }) });
    // Foul Appearance 1: wasted
    let r = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(1)).rng, { profiles: pr }));
    expect(lastLog(r)).toMatch(/Foul Appearance roll 1, the block is wasted/);
    // Foul Appearance 4, Dauntless 3 + 3 = 6 > 5: ST 5 against 5, one die
    r = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1', blitz: true }, ctx('home', dice(face(4), face(3), face(6)).rng, { profiles: pr }));
    expect(lastLog(r)).toMatch(/blitzes .*Foul Appearance roll 4, fine; Dauntless 3\+3 = 6: ST 5\): ST 5 against 5, 1 die/);
    expect(r.lastBlock).toEqual({ attacker: 'h1', defender: 'a1' });
    // Dauntless fails: 2 dice, the away coach picks
    const fail = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(4), face(1), face(1), face(1)).rng, { profiles: pr }));
    expect(lastLog(fail)).toMatch(/no change\): ST 3 against 5, 2 dice, the away coach chooses/);
    // the Armour roll on a1 uses h1's Claws and Mighty Blow: 4+4 = 8 breaks AV 10 with Claws; injury 3+3+1 = 7 stunned
    r = applyBoardAction(r, { type: 'armour', pieceId: 'a1' }, ctx('home', dice(face(4), face(4), face(3), face(3)).rng, { profiles: pr }));
    expect(lastLog(r)).toMatch(/\(#\d H\d's Mighty Blow and Claws\): 4\+4 = 8 against 10\+: a natural 8, Claws break the armour\. Injury roll 3\+3\+1 = 7: Stunned/);
    // a coach can untick them
    const plain = applyBoardAction(fail, { type: 'armour', pieceId: 'a1', plusOne: false, claws: false }, ctx('home', dice(face(4), face(4)).rng, { profiles: pr }));
    expect(lastLog(plain)).toMatch(/= 8 against 10\+: holds/);
  });

  it('fouls with assists, and the referee spots doubles (Sneaky Git only escapes an armour double that holds)', () => {
    let b = board();
    put(b, 'h1', 9, 0); put(b, 'a1', 10, 0); put(b, 'h2', 11, 0);
    pc(b, 'a1').status = 'prone';
    expect(() => applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'h2' }, ctx('home', () => 0.5))).toThrow(/other team/);
    const pr = withProfiles(b, { 'h1': prof({ skills: ['Dirty Player'] }), 'a1': prof({ av: 9 }) });
    // armour 3+4 +1 assist = 8, +1 Dirty Player = 9: broken; injury 2+3 = 5 stunned
    let r = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(3), face(4), face(2), face(3)).rng, { profiles: pr }));
    expect(lastLog(r)).toMatch(/fouls .*\(1 offensive assist\), Dirty Player: 3\+4\+1\+1 = 9 against 9\+: broken \(the \+1 went on armour\)\. Injury roll 2\+3 = 5: Stunned\.$/);
    // a double on armour: sent off
    r = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(2), face(2)).rng, { profiles: pr }));
    expect(lastLog(r)).toMatch(/double on the Armour roll: the referee sends .* off/);
    // Sneaky Git: an armour double that holds is fine
    const git = withProfiles(b, { 'h1': prof({ skills: ['Sneaky Git'] }), 'a1': prof({ av: 9 }) });
    r = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(2), face(2)).rng, { profiles: git }));
    expect(lastLog(r)).toMatch(/but Sneaky Git: .* stays on/);
    // a double on injury: sent off too
    r = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(5), face(6), face(4), face(4)).rng, { profiles: git }));
    expect(lastLog(r)).toMatch(/double on the Injury roll: the referee sends/);
    // only Prone or Stunned players
    pc(b, 'a1').status = 'standing';
    expect(() => applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', () => 0.5))).toThrow(/Prone or Stunned/);
  });

  it('Iron Hard Skin still lets Mighty Blow add to the injury; Decay and Regeneration on casualties', () => {
    let b = board();
    put(b, 'a1', 6, 5);
    const ihs = withProfiles(b, { 'a1': prof({ av: 8, skills: ['Iron Hard Skin', 'Decay', 'Regeneration'] }) });
    // armour 4+4 = 8 breaks AV 8; injury 4+5+1 = 10 casualty; Regeneration 2 (rolled first): no luck; D16 face 8 +1 Decay = 9 Seriously Hurt
    let r = applyBoardAction(b, { type: 'armour', pieceId: 'a1', plusOne: true }, ctx('home', dice(face(4), face(4), face(4), face(5), face(2), face(8, 16), face(1)).rng, { profiles: ihs }));
    expect(lastLog(r)).toMatch(/Injury roll 4\+5\+1 = 10: Casualty\. Regeneration 2: no luck\. Casualty roll D16 8\+1 \(Decay\) = 9: Seriously Hurt/);
    expect(pc(r, 'a1').dugout).toBe('cas');
    // Regeneration 5: back to Reserves, and no Casualty roll is made
    r = applyBoardAction(b, { type: 'armour', pieceId: 'a1' }, ctx('home', dice(face(4), face(4), face(5), face(5), face(5)).rng, { profiles: ihs }));
    expect(lastLog(r)).toMatch(/Regeneration 5: they regenerate and go to Reserves\.$/);
    expect(lastLog(r)).not.toMatch(/Casualty roll/);
    expect(pc(r, 'a1').dugout).toBe('reserves');
    expect(pc(r, 'a1').injury).toBeNull();
  });
});

describe('Mighty Blow and Claws after a Both Down', () => {
  it('are used against the blocker, who was knocked down as if the target had blocked (BB2025)', () => {
    let b = board();
    put(b, 'h1', 9, 0); put(b, 'a1', 10, 0);
    const pr = { ...profiles, [profileKey(pc(b, 'a1'))]: prof({ skills: ['Mighty Blow', 'Claws'] }), [profileKey(pc(b, 'h1'))]: prof({ av: 10 }) };
    b = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', dice(face(2)).rng, { profiles: pr }));
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('home', dice(face(4), face(4), face(1), face(1)).rng, { profiles: pr }));
    expect(lastLog(b)).toMatch(/against #\d H\d \(#\d A\d's Mighty Blow and Claws\): 4\+4 = 8 against 10\+: a natural 8, Claws break the armour\. Injury roll 1\+1\+1 = 3/);
    // a modified 8 is not enough for Claws: 3+3 with Mighty Blow is 7, and the armour holds
    const held = applyBoardAction(b, { type: 'undo' }, ctx('home', () => 0.5));
    const r = applyBoardAction(held, { type: 'armour', pieceId: 'h1' }, ctx('home', dice(face(4), face(3)).rng, { profiles: pr }));
    expect(lastLog(r)).toMatch(/4\+3\+1 = 8 against 10\+: holds|4\+3 = 7 against 10\+: holds/);
  });
});
