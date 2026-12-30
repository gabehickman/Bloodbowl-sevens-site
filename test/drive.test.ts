/**
 * Star Player Points the other coach confirms, and the new drive after a touchdown: both teams back in formation,
 * the turn over, the scoring team kicking off. Also shirt numbers as text (0 and 00 differ), set at the draft.
 */
import { describe, expect, it } from 'vitest';
import { applyBoardAction, formation, newBoard, pitchTally, type ActContext, type BoardState } from '../src/shared/board.ts';
import { buildNewTeam, applyTeamAction, compareNumbers, RuleError, shirtNumber } from '../src/shared/engine.ts';
import { getRoster } from '../src/shared/rules.ts';
import { DEFAULT_RULESET } from '../src/shared/ruleset.ts';

const roster = {
  home: Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, label: `#${i + 1} Home ${i}` })),
  away: Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, label: `#${i + 1} Away ${i}` })),
};
const H: ActContext = { side: 'home', who: 'Ana', roster, rng: () => 0.5, now: 't', needsReady: true, ownSides: ['home'] };
const A: ActContext = { ...H, side: 'away', who: 'Bob', ownSides: ['away'] };
const lined = (): BoardState => {
  const b = newBoard(7, { home: 1, away: 1 }, { home: 0, away: 0 }, { home: roster.home.map((r) => r.id), away: roster.away.map((r) => r.id) });
  return { ...b, started: true, ready: { home: true, away: true } };
};

describe('Star Player Points the other coach confirms', () => {
  it('counts an entry only once confirmed, and stops play while a touchdown waits', () => {
    let b = applyBoardAction(lined(), { type: 'award', pieceId: 'h1', kind: 'cmp' }, H);
    expect(b.events[0]).toMatchObject({ kind: 'cmp', pending: true });
    expect(pitchTally(b)).toMatchObject({ events: 0, players: { home: {} } });
    // play goes on while a completion waits; the entering coach can't confirm it, nor confirm it twice
    b = applyBoardAction(b, { type: 'roll', kind: 'd6' }, A);
    expect(() => applyBoardAction(b, { type: 'confirm_award', eventId: b.events[0].id }, H)).toThrow(/away coach confirms it/);
    b = applyBoardAction(b, { type: 'confirm_award', eventId: b.events[0].id }, A);
    expect(pitchTally(b).players.home.h0).toMatchObject({ cmp: 1 });
    expect(() => applyBoardAction(b, { type: 'confirm_award', eventId: b.events[0].id }, A)).toThrow(/already confirmed/);
    expect(() => applyBoardAction(b, { type: 'reject_award', eventId: 999 }, A)).toThrow(/gone/);
    // a touchdown: nothing but confirming, turning down, withdrawing, talking or undoing until it is settled
    b = applyBoardAction(b, { type: 'award', pieceId: 'h2', kind: 'td' }, H);
    expect(b.score).toEqual([0, 0]);
    expect(b.log.at(-1)!.text).toMatch(/play stops until then/);
    expect(() => applyBoardAction(b, { type: 'move', pieceId: 'a1', x: 15, y: 0 }, A)).toThrow(/touchdown is waiting for the away coach/);
    expect(() => applyBoardAction(b, { type: 'end_turn' }, H)).toThrow(/touchdown is waiting/);
    const note = applyBoardAction(b, { type: 'note', text: 'Was that in?' }, A);
    expect(note.log.at(-1)!.text).toMatch(/Was that in/);
    const no = applyBoardAction(b, { type: 'reject_award', eventId: b.events[1].id }, A);
    expect(no.events).toHaveLength(1);
    expect(no.score).toEqual([0, 0]);
  });

  it('is confirmed by anyone but the coach who entered it, even one who can act for both teams', () => {
    // the commissioner, acting for the away team, credits an away player: they can't confirm it as home; the away coach can
    const gabe: ActContext = { ...A, who: 'Gabe', ownSides: ['home'] };
    let b = applyBoardAction(lined(), { type: 'award', pieceId: 'a1', kind: 'cas' }, gabe);
    expect(b.events[0]).toMatchObject({ pending: true, by: 'Gabe' });
    expect(() => applyBoardAction(b, { type: 'confirm_award', eventId: b.events[0].id }, { ...gabe, side: 'home' })).toThrow(/not the coach who entered it/);
    // they can withdraw it from either side; the away coach confirms it
    expect(applyBoardAction(b, { type: 'unaward', eventId: b.events[0].id }, { ...gabe, side: 'home' }).events).toEqual([]);
    expect(() => applyBoardAction(b, { type: 'unaward', eventId: b.events[0].id }, H)).toThrow(/Only that player's coach/);
    b = applyBoardAction(b, { type: 'confirm_award', eventId: b.events[0].id }, A);
    expect(b.events[0].pending).toBeUndefined();
    // an entry saved before entries named who made them: the other team's coach
    const old = { ...lined(), events: [{ id: 1, side: 'home' as const, playerId: 'h0', kind: 'cmp' as const, half: 1, turn: 1, pending: true }], eventSeq: 1 };
    expect(() => applyBoardAction(old, { type: 'confirm_award', eventId: 1 }, H)).toThrow(/away coach confirms it/);
    expect(applyBoardAction(old, { type: 'confirm_award', eventId: 1 }, A).events[0].pending).toBeUndefined();
  });

  it('starts a new drive when a touchdown is confirmed', () => {
    let b = lined();
    // the drive so far: the home team in its turn, players moved, one down, the ball carried into the end zone
    b = applyBoardAction(b, { type: 'move', pieceId: 'h1', x: 19, y: 5 }, H);
    b = applyBoardAction(b, { type: 'status', pieceId: 'h2', status: 'stunned' }, H);
    b = applyBoardAction(b, { type: 'carry', pieceId: 'h1' }, H);
    b = applyBoardAction(b, { type: 'dugout', pieceId: 'a3', box: 'ko' }, A);
    b = applyBoardAction(b, { type: 'award', pieceId: 'h1', kind: 'td' }, H);
    b = applyBoardAction(b, { type: 'confirm_award', eventId: b.events[0].id }, A);
    expect(b.score).toEqual([1, 0]);
    expect(b.turns.home).toBe(1); // scoring ends the turn
    expect(b.active).toBe('away');
    expect(b.setup).toEqual({ kicking: 'home' });
    expect(b.ball).toBeNull();
    expect(b.carrier).toBeNull();
    // back in formation, standing; the KO'd player stays in the KO box for the recovery roll
    const spots = formation('home', 7, b.length, b.width);
    for (const p of b.pieces.filter((x) => x.side === 'home')) {
      expect(p.status).toBe('standing');
      expect(spots).toContainEqual({ x: p.x, y: p.y });
    }
    expect(b.pieces.find((p) => p.id === 'a3')!.dugout).toBe('ko');
    expect(b.pieces.filter((p) => p.side === 'away' && p.dugout === null)).toHaveLength(6);
    expect(b.log.at(-1)!.text).toMatch(/Touchdown for the home team: 1–0! New drive: .* the home team kicks off to the away team/);
    expect(pitchTally(b).players.home.h0).toMatchObject({ td: 1 });
    // the confirming coach can take it back at once with undo
    const undone = applyBoardAction(b, { type: 'undo' }, A);
    expect(undone.score).toEqual([0, 0]);
    expect(undone.events[0].pending).toBe(true);
    // the kick-off ends the set-up
    b = applyBoardAction(b, { type: 'kickoff' }, A);
    expect(b.setup).toBeNull();
  });

  it('says when the touchdown came on the last turn of a half or the game', () => {
    let b = { ...lined(), turns: { home: 5, away: 6 } };
    b = applyBoardAction(b, { type: 'award', pieceId: 'h1', kind: 'td' }, { ...H, needsReady: false });
    expect(b.log.at(-1)!.text).toMatch(/last turn of the half/);
    let c = { ...lined(), half: 2, turns: { home: 5, away: 6 } };
    c = applyBoardAction(c, { type: 'award', pieceId: 'h1', kind: 'td' }, { ...H, needsReady: false });
    expect(c.log.at(-1)!.text).toMatch(/last turn of the game/);
  });

  it('scores at once when one coach plays both sides, and a confirmed touchdown taken off lowers the score', () => {
    const solo = { ...H, needsReady: false, ownSides: ['home', 'away'] as ('home' | 'away')[] };
    let b = applyBoardAction(lined(), { type: 'award', pieceId: 'h1', kind: 'td' }, solo);
    expect(b.score).toEqual([1, 0]);
    expect(b.events[0].pending).toBeUndefined();
    b = applyBoardAction(b, { type: 'unaward', eventId: b.events[0].id }, solo);
    expect(b.score).toEqual([0, 0]);
  });

  it('moves a player past the formation spots to Reserves when more are on the pitch than it has room for', () => {
    let b = lined();
    b = applyBoardAction(b, { type: 'add_piece' }, { ...H, roster: { ...roster, home: [...roster.home, { id: 'h7', label: '#8 Home 7' }] } });
    const extra = b.pieces.find((p) => p.side === 'home' && p.dugout === 'reserves')!;
    b = applyBoardAction(b, { type: 'move', pieceId: extra.id, x: 2, y: 0 }, H);
    b = applyBoardAction(b, { type: 'award', pieceId: 'h1', kind: 'td' }, { ...H, needsReady: false });
    expect(b.pieces.filter((p) => p.side === 'home' && p.dugout === null)).toHaveLength(7);
    expect(b.pieces.find((p) => p.id === extra.id)).toMatchObject({ dugout: 'reserves' });
  });
});

describe('shirt numbers', () => {
  const rules = { ...DEFAULT_RULESET };
  const roster = getRoster('human')!;
  const line = roster.positions.find((p) => p.name.includes('Lineman'))!.id;
  const req = (numbers: (string | number | undefined)[]) => ({
    name: 'Numbers FC', rosterId: 'human', players: numbers.map((number) => ({ positionId: line, number })),
    veteranIndex: 0, rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: rules.dedicatedFansStart,
  });
  const fails = (numbers: (string | number | undefined)[]) => {
    try { buildNewTeam(req(numbers), rules); return []; } catch (e) { return (e as RuleError).details; }
  };

  it('are chosen at the draft: one or two digits each, 0 and 00 both allowed, none worn twice', () => {
    const t = buildNewTeam(req(['0', '00', '7', '07', '99', '12', '3']), rules);
    expect(t.players.map((p) => p.number)).toEqual(['0', '00', '7', '07', '99', '12', '3']);
    expect(fails(['1', '1', '2', '3', '4', '5', '6'])).toContain("Two players can't share a number: 1.");
    expect(fails(['100', '1', '2', '3', '4', '5', '6']).join(' ')).toMatch(/Player 1: shirt numbers are one or two digits/);
    expect(fails(['a', '1', '2', '3', '4', '5', '6']).join(' ')).toMatch(/one or two digits/);
    // no number given: the lowest free one
    expect(buildNewTeam(req([undefined, '1', undefined, '3', '4', '5', '6']), rules).players.map((p) => p.number)).toEqual(['2', '1', '7', '3', '4', '5', '6']);
  });

  it('can be changed at any time, while the player stays the same', () => {
    const t = buildNewTeam(req(['1', '2', '3', '4', '5', '6', '7']), rules);
    const id = t.players[0].id;
    const r = applyTeamAction(t, { type: 'edit_player', playerId: id, number: '00', name: t.players[1].name }, rules);
    expect(r.team.players[0]).toMatchObject({ id, number: '00', name: t.players[1].name });
    expect(() => applyTeamAction(r.team, { type: 'edit_player', playerId: t.players[1].id, number: '00' }, rules)).toThrow(/00 is already taken/);
    expect(() => applyTeamAction(r.team, { type: 'edit_player', playerId: t.players[1].id, number: ' ' }, rules)).toThrow(/Give the player a shirt number/);
    // hiring with a number, or with the lowest free one
    const hired = applyTeamAction({ ...r.team, treasury: 500_000 }, { type: 'hire', positionId: line, number: '0' }, rules);
    expect(hired.team.players.at(-1)!.number).toBe('0');
    expect(() => applyTeamAction(hired.team, { type: 'hire', positionId: line, number: '0' }, rules)).toThrow(/0 is already taken/);
  });

  it('sort by value, 0 before 00, and read the integers older saves stored', () => {
    expect(['10', '00', '2', '0', '07', '7'].sort(compareNumbers)).toEqual(['0', '00', '2', '7', '07', '10']);
    expect(shirtNumber(7)).toBe('7');
    expect(shirtNumber(' 12 ')).toBe('12');
    expect(shirtNumber(undefined)).toBe('');
  });
});
