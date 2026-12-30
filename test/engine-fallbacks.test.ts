/**
 * Off-season and settings fallbacks the season tests do not reach: Hatred fading, the Apothecary's +1
 * on Temporary Retirement, refusals, and settings saved by older versions of the site.
 */
import { describe, expect, it } from 'vitest';
import { getRoster } from '../src/shared/rules.ts';
import { applyTeamAction, buildNewTeam, canLevelUp, nextAdvancementAt, pendingAdvancements, type NewTeamRequest, type TeamAction } from '../src/shared/engine.ts';
import { isOverdue, teamsPerCoachLimit } from '../src/shared/competition.ts';
import { PRESETS, type Ruleset } from '../src/shared/ruleset.ts';
import type { Team } from '../src/shared/types.ts';

const HYBRID: Ruleset = { ...PRESETS['sevens-spp'], id: 2 };
const CLASSIC: Ruleset = { ...PRESETS['classic-bb2025'], id: 3 };
const NONE: Ruleset = { ...HYBRID, id: 4, name: 'No progression', progression: 'none' };

const pid = (name: string) => getRoster('human')!.positions.find((p) => p.name.toLowerCase().includes(name.toLowerCase()))!.id;
const eleven = (over: Partial<NewTeamRequest> = {}): Team => buildNewTeam({
  name: 'Test Team', rosterId: 'human',
  players: ['Blitzer', 'Thrower', 'Catcher', ...Array(8).fill('Lineman')].map((n) => ({ positionId: pid(n) })),
  veteranIndex: -1, rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1, ...over,
}, CLASSIC);
const run = (t: Team, a: TeamAction, rules: Ruleset = CLASSIC, rng?: () => number) => applyTeamAction(t, a, rules, rng);

describe('off-season recovery rolls', () => {
  it('lets Hatred fade on 4+ and keeps it on a lower roll', () => {
    const t = eleven();
    t.players[0].hatred = ['Orc', 'Elf'];
    const faded = run(t, { type: 'offseason_rolls' }, CLASSIC, () => 0.99);
    expect(faded.team.players[0].hatred).toEqual([]);
    expect(faded.message).toMatch(/Hatred \(Orc\) fades \(rolled 6\)/);
    expect(faded.team.offseasonRolled).toBe(1);
    const kept = run(t, { type: 'offseason_rolls' }, CLASSIC, () => 0);
    expect(kept.team.players[0].hatred).toEqual(['Orc', 'Elf']);
    expect(kept.message).toMatch(/Hatred \(Elf\) stays \(rolled 1\)/);
    // once rolled for this season, there is nothing left to roll
    expect(() => run(faded.team, { type: 'offseason_rolls' })).toThrow(/nothing to roll/);
  });

  it('adds the Apothecary to the Temporary Retirement healing roll', () => {
    const t = eleven({ apothecary: true });
    t.players[0].injuries.push({ kind: 'stat', stat: 'AV', label: 'Neck Injury (-1 AV)' } as never);
    const retired = run(t, { type: 'temp_retire', playerId: t.players[0].id }).team;
    expect(() => run(retired, { type: 'temp_retire', playerId: t.players[0].id })).toThrow(/cannot be Temporarily Retired/);
    // a 3 plus the Apothecary heals
    const healed = run(retired, { type: 'offseason_rolls' }, CLASSIC, () => 0.4);
    expect(healed.message).toMatch(/Neck Injury \(-1 AV\) healed \(rolled 4\)/);
    expect(healed.message).toMatch(/back from Temporary Retirement/);
    expect(healed.team.players[0].injuries).toHaveLength(0);
  });

  it('rejects a Hatred keyword that is too short or too long', () => {
    const t = eleven();
    t.players[0].pendingHatred = true;
    expect(() => run(t, { type: 'set_hatred', playerId: t.players[0].id, keyword: 'X' })).toThrow(/2–30 letters/);
    expect(() => run(t, { type: 'set_hatred', playerId: t.players[0].id, keyword: 'x'.repeat(31) })).toThrow(/2–30 letters/);
    expect(run(t, { type: 'set_hatred', playerId: t.players[0].id, keyword: '  Dwarf   Slayer ' }).team.players[0].hatred).toEqual(['Dwarf Slayer']);
  });
});

describe('fallbacks', () => {
  it('refuses an action the engine does not know', () => {
    expect(() => run(eleven(), { type: 'not_a_real_action' } as never)).toThrow(/Unknown action/);
  });

  it('reports no level-ups when the ruleset has no progression', () => {
    const t = eleven();
    t.players[0].sppEarned = 100;
    expect(canLevelUp(t.players[0], NONE)).toBe(false);
    expect(pendingAdvancements(t, NONE)).toBe(0);
    expect(canLevelUp(t.players[0], CLASSIC)).toBe(true);
    expect(nextAdvancementAt(t.players[0], CLASSIC)).toBeGreaterThan(0);
  });

  it('reads the teams-per-coach limit from settings saved before it was a number', () => {
    expect(teamsPerCoachLimit({ maxTeamsPerCoach: 2.7 })).toBe(2);
    expect(teamsPerCoachLimit({ maxTeamsPerCoach: -3 })).toBe(0);
    expect(teamsPerCoachLimit({ maxTeamsPerCoach: Number.NaN, oneTeamPerCoach: false })).toBe(0);
    expect(teamsPerCoachLimit({ oneTeamPerCoach: true })).toBe(1);
    expect(teamsPerCoachLimit({})).toBe(1);
  });

  it('treats a round as overdue only after its play-by date', () => {
    expect(isOverdue(null, '2026-05-01')).toBe(false);
    expect(isOverdue('2026-05-01', '2026-05-01')).toBe(false);
    expect(isOverdue('2026-05-01', '2026-05-02')).toBe(true);
  });
});

describe('post-game fallbacks', async () => {
  const { applyMatch, validateReport } = await import('../src/shared/postgame.ts');
  type Report = Parameters<typeof applyMatch>[2];
  const sevens = () => buildNewTeam({
    name: 'Sevens', rosterId: 'human', players: ['Blitzer', 'Thrower', 'Catcher', 'Lineman', 'Lineman', 'Lineman', 'Lineman'].map((n) => ({ positionId: pid(n) })),
    veteranIndex: 3, rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1,
  }, HYBRID);
  const quiet = { mistakesRoll: 6, mistakesLoss: 0 };
  const base = (home: Report['home']): Report => ({ fanAttendance: 6, home, away: { players: {} } });

  it('rejects a missing report, a quit roll for a stranger and a malformed Journeyman list', () => {
    const t = sevens();
    expect(validateReport(t, t, null as never, HYBRID)).toEqual(['Missing report.']);
    expect(validateReport(t, t, { fanAttendance: 6, home: { players: {} } } as never, HYBRID)).toEqual(['Missing a team in the report.']);
    expect(validateReport(t, t, base({ players: {}, quitRolls: { nobody: 3 } }), HYBRID).join()).toMatch(/invalid quit roll/);
    expect(validateReport(t, t, base({ players: {}, quitRolls: { [t.players[0].id]: 7 } }), HYBRID).join()).toMatch(/invalid quit roll/);
    expect(validateReport(t, t, base({ players: {}, journeymen: 1, hireJourneymen: [{ spp: 61 }] }), HYBRID).join()).toMatch(/invalid Journeymen/);
    expect(validateReport(t, t, base({ players: {}, journeymen: 1, hireJourneymen: 'two' as never }), HYBRID).join()).toMatch(/invalid Journeymen/);
  });

  it('will not hire a Journeyman onto a full roster or past the position limit', () => {
    const full = sevens();
    while (full.players.length < HYBRID.maxPlayers) full.players.push({ ...full.players[3], id: `x${full.players.length}`, number: String(50 + full.players.length) });
    const r = applyMatch(full, sevens(), base({ players: {}, journeymen: 1, hireJourneymen: [{ spp: 0 }], winningsOverride: 100_000, ...quiet }), HYBRID, 1);
    expect(r.homeLog.join(' ')).toMatch(/Could not hire a Journeyman: the roster is full \(11\)/);
    const lots = { ...HYBRID, maxPlayers: 40 };
    while (full.players.length < 30) full.players.push({ ...full.players[3], id: `x${full.players.length}`, number: String(50 + full.players.length) });
    const r2 = applyMatch(full, sevens(), base({ players: {}, journeymen: 1, hireJourneymen: [{ spp: 0 }], winningsOverride: 100_000, ...quiet }), lots, 1);
    expect(r2.homeLog.join(' ')).toMatch(/Could not hire a Journeyman: the team already has \d+ .*Linem[ae]n/);
  });

  it('logs a single other casualty in the singular', () => {
    const r = applyMatch(sevens(), sevens(), base({ players: {}, otherCas: 1, ...quiet }), HYBRID, 1);
    expect(r.homeLog.join(' ')).toContain('1 other casualty (crowd');
  });
});
