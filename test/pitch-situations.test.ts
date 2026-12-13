/**
 * Game situations on the pitch that only come up now and then: an Apothecary when the square is taken,
 * keeping the second Casualty result, Stunty and Thick Skull injuries, Lasting Injuries, KO recovery
 * failing, refusals that stop a roll that cannot happen, and the rarer skill paths.
 */
import { describe, expect, it } from 'vitest';
import { applyBoardAction, comparePitch, newBoard, pitchTally, type ActContext, type BoardState } from '../src/shared/board.ts';
import { activationPlan, armourCheck, injuryResult, planBlock, planTest, profileKey, scrimmage, testOutcome, type PitchProfile } from '../src/shared/pitchRules.ts';

const prof = (o: Partial<PitchProfile> = {}): PitchProfile => ({ ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [], niggles: 0, ...o });
const dice = (...faces: number[]) => { const q = [...faces]; return () => { const f = q.shift(); if (f == null) throw new Error('out of dice'); return f; }; };
const face = (f: number, sides = 6) => (f - 0.5) / sides;
const d = (...f: number[]) => dice(...f.map((x) => face(x)));
const roster = {
  home: Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, label: `#${i + 1} H${i}` })),
  away: Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, label: `#${i + 1} A${i}` })),
};
const base: Record<string, PitchProfile> = {};
for (const side of ['home', 'away'] as const) for (const r of roster[side]) base[`${side}:${r.id}`] = prof();
const ctx = (side: 'home' | 'away', rng: () => number = () => 0.5, extra: Partial<ActContext> = {}): ActContext => ({ side, who: side === 'home' ? 'Ana' : 'Bob', roster, rng, now: 't', profiles: base, ...extra });

function board(): BoardState {
  let b = newBoard(7, { home: 2, away: 1 }, { home: 2, away: 0 });
  b = applyBoardAction(b, { type: 'auto_assign' }, ctx('home'));
  b = applyBoardAction(b, { type: 'auto_assign' }, ctx('away'));
  return b;
}
/** Squares at x 0–3 are clear of the default formation. */
const put = (b: BoardState, id: string, x: number, y: number) => { const p = b.pieces.find((q) => q.id === id)!; p.x = x; p.y = y; p.dugout = null; p.status = 'standing'; return p; };
const pc = (b: BoardState, id: string) => b.pieces.find((p) => p.id === id)!;
const lastLog = (b: BoardState) => b.log[b.log.length - 1].text;
const withProfiles = (b: BoardState, extra: Record<string, PitchProfile>) => ({ ...base, ...Object.fromEntries(Object.entries(extra).map(([id, v]) => [profileKey(pc(b, id)), v])) });
/** Clear a piece's profile (an unassigned circle has none). */
const noProfile = (b: BoardState, id: string) => { const p = { ...base }; delete p[profileKey(pc(b, id))]; return p; };

describe('the Apothecary', () => {
  it('sends a Knocked-out player to Reserves when the square they fell on is taken', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    // armour 6+6 breaks AV 9; injury 4+4 = 8: Knocked-out
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', d(6, 6, 4, 4)));
    expect(pc(b, 'h1').dugout).toBe('ko');
    put(b, 'h2', 1, 0);
    b = applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('home'));
    expect(pc(b, 'h1').dugout).toBe('reserves');
    expect(lastLog(b)).toMatch(/goes to Reserves instead of Knocked-out/);
    expect(b.apothecaries.home).toBe(1);
  });

  it('rolls a second Casualty (with Decay and Niggling Injuries) and keeps whichever the coach picks', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    const p = withProfiles(b, { h1: prof({ niggles: 1, skills: ['Decay'] }) });
    // armour 6+6; injury 6+6 Casualty; D16 9 +1 +1 = 11: Serious Injury
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', dice(face(6), face(6), face(6), face(6), face(9, 16), face(1)), { profiles: p }));
    expect(pc(b, 'h1').injury!.code).toBe('si');
    expect(() => applyBoardAction(b, { type: 'apothecary_pick', pieceId: 'h1', pick: 'first' }, ctx('home', undefined, { profiles: p }))).toThrow(/no Apothecary choice/);
    // second roll: D16 11 +1 +1 = 13, Lasting Injury D6 3: Smashed Knee
    b = applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('home', dice(face(11, 16), face(3)), { profiles: p }));
    expect(lastLog(b)).toMatch(/second Casualty roll 13: Lasting Injury: Smashed Knee/);
    expect(() => applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('home', undefined, { profiles: p }))).toThrow(/Choose which Casualty result/);
    const second = applyBoardAction(b, { type: 'apothecary_pick', pieceId: 'h1', pick: 'second' }, ctx('home', undefined, { profiles: p }));
    expect(pc(second, 'h1').injury!.code).toBe('li-MA');
    expect(lastLog(second)).toMatch(/kept Lasting Injury: Smashed Knee/);
    const first = applyBoardAction(b, { type: 'apothecary_pick', pieceId: 'h1', pick: 'first' }, ctx('home', undefined, { profiles: p }));
    expect(pc(first, 'h1').injury!.code).toBe('si');
    expect(pc(first, 'h1').dugout).toBe('cas');
  });

  it('refuses when the team has none left, and changes the count one at a time', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', d(6, 6, 4, 4)));
    b.apothecaries.home = 0;
    expect(() => applyBoardAction(b, { type: 'apothecary', pieceId: 'h1' }, ctx('home'))).toThrow(/no Apothecary left/);
    expect(() => applyBoardAction(b, { type: 'apothecaries', side: 'home', delta: 2 }, ctx('home'))).toThrow(/one at a time/);
    b = applyBoardAction(b, { type: 'apothecaries', side: 'home', delta: 1 }, ctx('home'));
    b = applyBoardAction(b, { type: 'apothecaries', side: 'home', delta: -1 }, ctx('home'));
    expect(lastLog(b)).toMatch(/removed an Apothecary \(0 left\)/);
  });
});

describe('injuries', () => {
  it('Stunty players on the core table: a 9 is Badly Hurt with no Casualty roll', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', d(6, 6, 4, 5), { profiles: withProfiles(b, { h1: prof({ skills: ['Stunty'] }) }) }));
    expect(pc(b, 'h1')).toMatchObject({ dugout: 'cas', injury: { code: 'bh', label: 'Badly Hurt' } });
    expect(lastLog(b)).toMatch(/Badly Hurt \(Stunty: no Casualty roll\)/);
    expect(lastLog(b)).not.toMatch(/Casualty roll D16/);
  });

  it('names a Lasting Injury and its D6, with Niggling Injuries added', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', dice(face(6), face(6), face(6), face(6), face(13, 16), face(6)), { profiles: withProfiles(b, { h1: prof({ niggles: 1 }) }) }));
    expect(lastLog(b)).toMatch(/Casualty roll D16 13\+1 \(Niggling\) = 14, Lasting Injury D6 6: Lasting Injury: Broken Shoulder/);
  });

  it('Stunty and Thick Skull on the Sevens table', () => {
    expect(injuryResult(6, 'sevens', prof({ skills: ['Stunty'] }))).toMatchObject({ step: 'stunned' });
    expect(injuryResult(7, 'sevens', prof({ skills: ['Stunty', 'Thick Skull'] }))).toMatchObject({ label: 'Stunned (Thick Skull)' });
    expect(injuryResult(7, 'sevens', prof({ skills: ['Stunty'] }))).toMatchObject({ step: 'ko' });
    expect(injuryResult(9, 'sevens', prof({ skills: ['Stunty'] }))).toMatchObject({ sevens: 'bh' });
    expect(injuryResult(7, 'core', prof({ skills: ['Stunty', 'Thick Skull'] }))).toMatchObject({ label: 'Stunned (Thick Skull)' });
  });

  it('writes armour modifiers either way, and says when Iron Hard Skin ignored them', () => {
    expect(armourCheck([4, 4], 9, prof(), { mod: -1 }).text).toBe('4+4-1 = 7 against 9+: holds.');
    expect(armourCheck([5, 4], 9, prof(), { mod: 1 }).text).toBe('5+4+1 = 10 against 9+: broken.');
    expect(armourCheck([4, 4], 10, prof(), { mod: 1, plusOne: true }).text).toBe('4+4+1+1 = 10 against 10+: broken (the +1 went on armour).');
    expect(armourCheck([3, 4], 9, prof({ skills: ['Iron Hard Skin'] }), { mod: 2, claws: true }).text).toMatch(/holds\. \(Iron Hard Skin: no modifiers\.\)$/);
    expect(armourCheck([3, 4], 9, prof({ skills: ['Iron Hard Skin'] }), {}).text).toBe('3+4 = 7 against 9+: holds.');
  });
});

describe('KO recovery', () => {
  it('a player who rolls under 4 stays out; a bonus adds to the roll', () => {
    let b = board();
    pc(b, 'h1').dugout = 'ko'; pc(b, 'h1').x = null; pc(b, 'h1').y = null;
    pc(b, 'a1').dugout = 'ko'; pc(b, 'a1').x = null; pc(b, 'a1').y = null;
    b = applyBoardAction(b, { type: 'ko_recovery', bonus: { away: 2 } }, ctx('home', d(3, 2)));
    expect(pc(b, 'h1').dugout).toBe('ko');
    expect(pc(b, 'a1').dugout).toBe('reserves');
    expect(lastLog(b)).toMatch(/#1 H0 3 stays out; #1 A0 2\+2 recovers/);
  });
});

describe('rolls the pitch refuses', () => {
  it('tests need a player on the pitch, a pass in range, and no long passes in a Blizzard', () => {
    let b = board();
    pc(b, 'h1').dugout = 'reserves'; pc(b, 'h1').x = null;
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'rush' }, ctx('home'))).toThrow(/on the pitch first/);
    put(b, 'h1', 0, 0);
    b = applyBoardAction(b, { type: 'ruler', from: { x: 0, y: 0 }, to: { x: 19, y: 10 } }, ctx('home'));
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'pass' }, ctx('home'))).toThrow(/out of range/);
    b = applyBoardAction(b, { type: 'ruler', from: { x: 0, y: 0 }, to: { x: 8, y: 0 } }, ctx('home'));
    b.weather = { name: 'Blizzard', roll: 12 };
    expect(() => applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'pass' }, ctx('home'))).toThrow(/Blizzard/);
  });

  it('a player with no Passing Ability fumbles, and the log shows PA –', () => {
    let b = board();
    put(b, 'h1', 0, 0);
    b = applyBoardAction(b, { type: 'ruler', from: { x: 0, y: 0 }, to: { x: 2, y: 0 } }, ctx('home'));
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'pass' }, ctx('home', d(4), { profiles: withProfiles(b, { h1: prof({ pa: null }) }) }));
    expect(lastLog(b)).toMatch(/\(PA –\).*no Passing Ability/);
  });

  it('stands a player up on 4+', () => {
    let b = board();
    put(b, 'h1', 0, 0).status = 'prone';
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'standup' }, ctx('home', d(4), { profiles: withProfiles(b, { h1: prof({ ma: 2 }) }) }));
    expect(lastLog(b)).toMatch(/Stand up for .*needs 4\+ \(4\+\), rolled 4: success/);
  });

  it('a Prone or Stunned player fails a catch without rolling', () => {
    const b = board();
    put(b, 'h1', 0, 0).status = 'stunned';
    expect(lastLog(applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'catch' }, ctx('home')))).toMatch(/they are Stunned, so the catch fails/);
    pc(b, 'h1').status = 'prone';
    expect(lastLog(applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'catch' }, ctx('home')))).toMatch(/they are Prone/);
  });

  it('armour, fouls and blocks need assigned, adjacent, standing players', () => {
    const b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 3, 0);
    expect(() => applyBoardAction(b, { type: 'armour', pieceId: 'a1' }, ctx('home', undefined, { profiles: noProfile(b, 'a1') }))).toThrow(/Armour Value/);
    pc(b, 'a1').status = 'prone';
    expect(() => applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home'))).toThrow(/next to each other/);
    pc(b, 'a1').x = 2;
    expect(() => applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', undefined, { profiles: noProfile(b, 'a1') }))).toThrow(/Armour Value/);
    pc(b, 'a1').status = 'standing'; pc(b, 'h1').status = 'prone';
    expect(() => applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home'))).toThrow(/blocking player must be standing/);
  });

  it('fouls count defensive assists against the fouler', () => {
    let b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 2, 0); put(b, 'a2', 1, 1); put(b, 'a3', 0, 1);
    pc(b, 'a1').status = 'prone';
    // a2 and a3 mark the fouler; the fouler has no assists
    b = applyBoardAction(b, { type: 'foul', pieceId: 'h1', targetId: 'a1' }, ctx('home', d(3, 4)));
    expect(lastLog(b)).toMatch(/fouls #1 A0 \(2 defensive assists\): 3\+4-2 = 5/);
  });

  it('blocks name more than one assist', () => {
    let b = board();
    put(b, 'h1', 1, 1); put(b, 'a1', 2, 1); put(b, 'h2', 3, 0); put(b, 'h3', 3, 2);
    b = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', d(6, 6, 6)));
    expect(lastLog(b)).toMatch(/ST 5 \(2 assists\) against 3, 2 dice/);
  });
});

describe('rarer skill paths', () => {
  it('Sure Feet re-rolls once per turn, and only a player with Brawler uses Brawler', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    const p = withProfiles(b, { h1: prof({ skills: ['Sure Feet'] }) });
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'rush' }, ctx('home', d(1), { profiles: p }));
    b = applyBoardAction(b, { type: 'reroll_last', source: 'skill' }, ctx('home', d(1), { profiles: p }));
    b = applyBoardAction(b, { type: 'test', pieceId: 'h1', kind: 'rush' }, ctx('home', d(1), { profiles: p }));
    expect(() => applyBoardAction(b, { type: 'reroll_last', source: 'skill' }, ctx('home', undefined, { profiles: p }))).toThrow(/Sure Feet works once per turn/);
    put(b, 'a1', 2, 0);
    b = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', d(2), { profiles: p }));
    expect(() => applyBoardAction(b, { type: 'reroll_last', source: 'brawler' }, ctx('home', undefined, { profiles: p }))).toThrow(/does not have Brawler/);
  });

  it('Pro on a one-die block re-rolls the Both Down when there is no Player Down', () => {
    let b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 2, 0);
    const p = withProfiles(b, { h1: prof({ skills: ['Pro'] }) });
    b = applyBoardAction(b, { type: 'block', pieceId: 'h1', targetId: 'a1' }, ctx('home', d(2), { profiles: p }));
    b = applyBoardAction(b, { type: 'reroll_last', source: 'pro' }, ctx('home', d(4, 3), { profiles: p }));
    expect(b.lastRoll).toMatchObject({ results: ['Push'] });
    expect(lastLog(b)).toMatch(/re-rolled the block for #1 H0 against #1 A0 \(Pro; Pro 4, fine\): Push\.$/);
  });

  it('activation rolls need stats; Animal Savagery on an unassigned or ball-carrying team-mate', () => {
    const b = board();
    put(b, 'h1', 1, 0); put(b, 'h2', 1, 1);
    expect(() => applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Bone Head' }, ctx('home', undefined, { profiles: noProfile(b, 'h1') }))).toThrow(/Assign a roster player/);
    const p = withProfiles(b, { h1: prof({ skills: ['Animal Savagery'] }) });
    delete p[profileKey(pc(b, 'h2'))];
    const r = applyBoardAction(b, { type: 'activation', pieceId: 'h1', trait: 'Animal Savagery' }, ctx('home', d(1), { profiles: p }));
    expect(lastLog(r)).toMatch(/make the Armour roll by hand/);
    expect(pc(r, 'h2').status).toBe('prone');
    // the team-mate had the ball: Turnover
    const withBall = applyBoardAction(b, { type: 'carry', pieceId: 'h2' }, ctx('home'));
    const t = applyBoardAction(withBall, { type: 'activation', pieceId: 'h1', trait: 'Animal Savagery' }, ctx('home', d(1, 2, 2), { profiles: withProfiles(b, { h1: prof({ skills: ['Animal Savagery'] }) }) }));
    expect(lastLog(t)).toMatch(/They dropped the ball: Turnover\./);
    expect(t.carrier).toBeNull();
  });

  it('Really Stupid team-mates do not help each other', () => {
    const b = board();
    put(b, 'h1', 1, 0); put(b, 'h2', 1, 1);
    const p = withProfiles(b, { h1: prof({ skills: ['Really Stupid'] }), h2: prof({ skills: ['Really Stupid'] }) });
    expect(activationPlan('Really Stupid', b.pieces, pc(b, 'h1'), p, false)).toEqual({ need: 4, bonus: 0, why: '' });
  });

  it('special actions: unknown kinds, unassigned targets and unassigned attackers', () => {
    const b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 2, 0);
    const p = withProfiles(b, { h1: prof({ skills: ['Chainsaw', 'Projectile Vomit', 'Breathe Fire'] }) });
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'bite' as never }, ctx('home', undefined, { profiles: p }))).toThrow(/Unknown special action/);
    const noTarget = { ...p }; delete noTarget[profileKey(pc(b, 'a1'))];
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'chainsaw' }, ctx('home', undefined, { profiles: noTarget }))).toThrow(/Armour Value/);
    // a special action needs the attacker's skill, so an unassigned attacker is refused
    expect(() => applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'chainsaw' }, ctx('home', undefined, { profiles: noProfile(b, 'h1') }))).toThrow(/does not have Chainsaw/);
  });

  it('Breathe Fire placing a ball carrier Prone drops the ball', () => {
    let b = board();
    put(b, 'h1', 1, 0); put(b, 'a1', 2, 0);
    b = applyBoardAction(b, { type: 'carry', pieceId: 'a1' }, ctx('away'));
    b = applyBoardAction(b, { type: 'special', pieceId: 'h1', targetId: 'a1', kind: 'fire' }, ctx('home', d(5), { profiles: withProfiles(b, { h1: prof({ skills: ['Breathe Fire'] }) }) }));
    expect(lastLog(b)).toMatch(/is Placed Prone and drops the ball/);
    expect(b.carrier).toBeNull();
  });

  it('target numbers: Stunty with nobody marking, Big Hand with nothing to ignore, a Pass re-roll after an Inaccurate pass', () => {
    const lone = [{ id: 'h1', side: 'home' as const, playerId: 'h1', x: 5, y: 5, status: 'standing', dugout: null }];
    const stunty = planTest('dodge', prof({ skills: ['Stunty'] }), { pieces: lone, side: 'home', at: { x: 5, y: 5 }, from: { x: 4, y: 5 } });
    expect(stunty.notes).not.toContain('Stunty: marking ignored');
    expect(planTest('pickup', prof({ skills: ['Big Hand'] }), { pieces: lone, side: 'home', at: { x: 5, y: 5 } }).notes).toEqual([]);
    const pass = planTest('pass', prof({ pa: 3, skills: ['Pass'] }), { pieces: lone, side: 'home', at: { x: 5, y: 5 }, band: { label: 'Short Pass', modifier: -1 } });
    expect(testOutcome(pass, 3, prof({ pa: 3, skills: ['Pass'] })).text).toMatch(/Inaccurate.*\(Pass gives a re-roll\)/);
  });

  it('a weaker target ST is written with its sign', () => {
    const ps = [
      { id: 'h1', side: 'home' as const, playerId: 'h1', x: 5, y: 5, status: 'standing', dugout: null },
      { id: 'a1', side: 'away' as const, playerId: 'a1', x: 6, y: 5, status: 'standing', dugout: null },
    ];
    expect(planBlock(ps, ps[0], ps[1], {}, { defender: -1 }).notes).toContain('-1 ST to the target');
    expect(planBlock(ps, ps[0], ps[1], {}, { defender: 1 }).notes).toContain('+1 ST to the target');
  });
});

describe('the rest of the turn', () => {
  it('says when the last turn of the game is over', () => {
    let b = board();
    b.half = 2; b.turns = { home: 5, away: 6 };
    b = applyBoardAction(b, { type: 'end_turn' }, ctx('home'));
    expect(lastLog(b)).toMatch(/ended turn 6 of 6\. That was the last turn of the game\./);
  });

  it('a kick-off with good set-ups gives no warning', () => {
    let b = board();
    // three on the Line of Scrimmage in the centre field for each team
    const los = scrimmage(b.length);
    ['h1', 'h2', 'h3'].forEach((id, i) => put(b, id, los.home, 4 + i));
    ['a1', 'a2', 'a3'].forEach((id, i) => put(b, id, los.away, 4 + i));
    for (const p of b.pieces.filter((x) => !['h1', 'h2', 'h3', 'a1', 'a2', 'a3'].includes(x.id))) { p.dugout = 'reserves'; p.x = null; p.y = null; }
    b = applyBoardAction(b, { type: 'kickoff' }, ctx('home', d(3, 4)));
    expect(b.log.some((l) => l.text.startsWith('set-up check'))).toBe(false);
  });

  it('a player put back from the Casualty box loses the injury; so does one moved to Reserves', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', dice(face(6), face(6), face(6), face(6), face(5, 16), face(1))));
    expect(pc(b, 'h1').injury).toBeTruthy();
    const back = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 0, y: 0 }, ctx('home'));
    expect(pc(back, 'h1').injury).toBeNull();
    const res = applyBoardAction(b, { type: 'dugout', pieceId: 'h1', box: 'reserves' }, ctx('home'));
    expect(pc(res, 'h1').injury).toBeNull();
  });

  it('taking a touchdown off the away team lowers its score', () => {
    let b = board();
    b = applyBoardAction(b, { type: 'award', pieceId: 'a1', kind: 'td' }, ctx('away'));
    expect(b.score).toEqual([0, 1]);
    b = applyBoardAction(b, { type: 'unaward', eventId: b.events[0].id }, ctx('away'));
    expect(b.score).toEqual([0, 0]);
  });

  it('the report check names an injury the report left out', () => {
    let b = board();
    put(b, 'h1', 1, 0);
    b = applyBoardAction(b, { type: 'armour', pieceId: 'h1' }, ctx('away', dice(face(6), face(6), face(6), face(6), face(5, 16), face(1))));
    const tally = pitchTally(b);
    const out = comparePitch({ home: { players: {} }, away: { players: {} } }, tally, { home: {}, away: {} }, { home: 'Home', away: 'Away' });
    expect(out).toEqual(['A player (Home): no injury in the report, Badly Hurt on the pitch.']);
    // a record saved before injuries were tracked
    expect(comparePitch({ home: { players: {} }, away: { players: {} } }, { ...tally, injuries: undefined as never }, { home: {}, away: {} }, { home: 'Home', away: 'Away' })).toEqual([]);
  });
});
