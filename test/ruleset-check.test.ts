/**
 * Rulesets whose settings cannot work together: no buildable team, a pitch bigger than the
 * roster, unknown team types, a progression change under teams that already use it, and
 * competitions whose entry limits shut every team out. Plus the warnings for likely mistakes.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PRESETS, sanitizeRuleset, type RulesetData } from '../src/shared/ruleset.ts';
import { changeProblems, checkRuleset, cheapestTeam, competitionEntryProblems } from '../src/shared/rulesetCheck.ts';
import { getRoster } from '../src/shared/rules.ts';
import type { TeamRoster } from '../src/shared/types.ts';
import { Coach, HYBRID, lineman, OFFICIAL, refused, teamBody, TestServer, times } from './helpers.ts';

vi.setConfig({ testTimeout: 60_000 });

const sevens = (patch: Partial<RulesetData> = {}) => sanitizeRuleset({ ...PRESETS['sevens-spp'], ...patch }).data;
const pos = (id: string, cost: number, max: number, line: boolean, extra: Record<string, unknown> = {}) => ({
  id, name: id, max, cost, ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [], primary: [], secondary: [], keywords: line ? ['Lineman'] : ['Blitzer'], ...extra,
});
const fake = (positions: ReturnType<typeof pos>[], extra: Partial<TeamRoster> = {}) =>
  ({ id: 'fake', name: 'Fake', rerollCost: 50_000, apothecary: true, tier: 1, positions, ...extra }) as unknown as TeamRoster;

describe('checking a ruleset', () => {
  it('finds nothing wrong with the presets', () => {
    for (const p of Object.values(PRESETS)) expect(checkRuleset(p)).toEqual({ errors: [], warnings: [] });
  });

  it('refuses combinations that cannot work', () => {
    expect(checkRuleset(sevens({ playersOnPitch: 11, maxPlayers: 10, minPlayers: 7 })).errors[0]).toMatch(/never put 11 on the pitch/);
    expect(checkRuleset(sevens({ budget: 100_000 })).errors[0]).toMatch(/^No team can be built/);
    expect(checkRuleset(sevens({ allowedRosters: ['dwarf'], budget: 450_000 })).errors[0]).toMatch(/Dwarf \(its cheapest legal roster costs 490k, over the 450k budget\)/);
    expect(checkRuleset(sevens({ allowedRosters: ['orc', 'nonsense'] })).errors).toEqual(['Unknown team type: nonsense.']);
  });

  it('warns about settings that are allowed but probably a mistake', () => {
    const w = (patch: Partial<RulesetData>) => checkRuleset(sevens(patch)).warnings.join(' | ');
    expect(w({ budget: 450_000 })).toMatch(/cannot be built.*Dwarf/);
    expect(w({ minPlayers: 5 })).toMatch(/Journeymen every game/);
    expect(w({ proTeamOffers: true })).toMatch(/Pro-team offers/);
    expect(w({ maxAdvancements: 0 })).toMatch(/can never advance/);
    expect(w({ sppAwards: { td: 0, cas: 0, cmp: 0, int: 0, ttm: 0, mvp: 0 } })).toMatch(/no action earns any SPP/);
    expect(w({ bannedSkills: ['Block', 'Telekinesis'] })).toMatch(/not found in the skill list: Telekinesis/);
    expect(w({ redraftCap: 500_000 })).toMatch(/below the re-draft base.*less than the 600k/);
    expect(w({ rerollFlatCost: 0 })).toMatch(/Re-rolls are free/);
    const classic = sanitizeRuleset({ ...PRESETS['classic-bb2025'], budget: 340_000, allowedRosters: ['halfling'] }).data;
    expect(checkRuleset(classic).warnings.join()).toMatch(/no room for a re-roll/);
  });

  it('builds the cheapest legal roster within every limit', () => {
    const r = sevens();
    expect(cheapestTeam(getRoster('orc')!, r)).toEqual({ cost: 4 * 40_000 + 3 * 50_000 }); // four 40k Linemen, then 50k ones
    // needs a Lineman for the Veteran: the dearest cheap pick is swapped for one
    const t = fake([pos('cheap', 10_000, 10, false), pos('line', 50_000, 16, true)]);
    expect(cheapestTeam(t, { ...r, minPlayers: 3, maxNonLinemen: null })).toEqual({ cost: 70_000 });
    expect(cheapestTeam(t, { ...r, minPlayers: 3, maxNonLinemen: null, veteranRequired: false })).toEqual({ cost: 30_000 });
    expect(cheapestTeam(fake([pos('a', 10_000, 2, false)]), r)).toEqual({ reason: 'it has no Lineman to name as the Veteran' });
    expect(cheapestTeam(fake([pos('a', 10_000, 2, false), pos('b', 20_000, 2, true)]), r)).toEqual({ reason: 'it can field at most 4 players under these limits, and 7 are needed' });
    // the Big Guy limit and the non-Lineman cap both count
    const big = fake([pos('big', 1_000, 4, false, { bigGuy: true }), pos('line', 50_000, 16, true)], { bigGuyLimit: 1 });
    expect(cheapestTeam(big, { ...r, minPlayers: 3, maxNonLinemen: 4 })).toEqual({ cost: 101_000 });
    expect(cheapestTeam(big, { ...r, minPlayers: 3, maxNonLinemen: 4, bigGuyLimits: false })).toEqual({ cost: 3_000 - 1_000 + 50_000 });
  });

  it('refuses to switch progression or injuries under teams that use the ruleset', () => {
    const a = sevens();
    expect(changeProblems(a, { ...a, progression: 'sevens' }, 0).errors).toEqual([]);
    expect(changeProblems(a, { ...a, progression: 'sevens', injuries: 'sevens' }, 2).errors.join()).toMatch(/2 teams.*progression cannot change.*injury model cannot change/);
    expect(changeProblems(a, { ...a, veteranRequired: false }, 2).errors).toEqual([]);
  });

  it('spots competition entry limits that no team can meet', () => {
    const only = sevens({ allowedRosters: ['orc'] });
    expect(competitionEntryProblems(only, { allowedRosters: ['dwarf'], maxTeamValue: 0 })[0]).toMatch(/None of the team types/);
    expect(competitionEntryProblems(only, { allowedRosters: [], maxTeamValue: 200_000 })[0]).toMatch(/cap \(200k\) is below the cheapest legal team \(310k\)/);
    expect(competitionEntryProblems(only, { allowedRosters: ['orc'], maxTeamValue: 320_000 })).toEqual([]);
    expect(competitionEntryProblems(sevens(), { allowedRosters: [], maxTeamValue: 0 })).toEqual([]);
  });

  it('keeps the players on the pitch within the game\'s eleven', () => {
    expect(sanitizeRuleset({ ...PRESETS['classic-bb2025'], playersOnPitch: 16 }).data.playersOnPitch).toBe(11);
  });
});

describe('the rules check through the API', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234');
  beforeAll(async () => { await srv.start(); await ana.register(); });
  afterAll(() => srv.dispose());

  it('refuses a ruleset no team can be built under, and saves one with warnings', async () => {
    refused(await ana.post('/rulesets', { preset: 'sevens-spp', name: 'Broke', budget: 100_000 }), 400, 'No team can be built');
    const r = await ana.ok('POST', '/rulesets', { preset: 'sevens-spp', name: 'Odd', proTeamOffers: true });
    expect(r.warnings.join()).toMatch(/Pro-team offers/);
    const got = await ana.ok('GET', `/rulesets/${r.id}`);
    expect(got.check.warnings.join()).toMatch(/Pro-team offers/);
    const check = await ana.ok('POST', '/rulesets/check', { id: r.id, maxPlayers: 6 });
    expect(check.errors.join()).toMatch(/never put 7 on the pitch/);
    expect((await ana.ok('POST', '/rulesets/check', { base: 'classic-bb2025' })).errors).toEqual([]);
  });

  it('protects the teams already playing under a ruleset', async () => {
    const team = await ana.ok('POST', '/teams', teamBody('Ana Orcs', 'orc', HYBRID, times(9, lineman('orc'))));
    expect(team.id).toBeGreaterThan(0);
    refused(await ana.put(`/rulesets/${HYBRID}`, { progression: 'sevens' }), 400, 'progression cannot change');
    const saved = await ana.ok('PUT', `/rulesets/${HYBRID}`, { maxPlayers: 8 });
    expect(saved.warnings.join()).toMatch(/This team no longer meets these rules.*Ana Orcs/);
    await ana.ok('PUT', `/rulesets/${HYBRID}`, { maxPlayers: 11 });
    // a ruleset nobody uses may switch freely
    await ana.ok('PUT', `/rulesets/${OFFICIAL}`, { progression: 'spp', proTeamOffers: false });
  });

  it('refuses a competition no team could enter', async () => {
    refused(await ana.post('/competitions', { name: 'Cheap Cup', format: 'league', rulesetId: HYBRID, settings: { maxTeamValue: 100_000 } }), 400, 'below the cheapest legal team');
    const id = (await ana.ok('POST', '/competitions', { name: 'Cup', format: 'league', rulesetId: HYBRID })).id;
    refused(await ana.put(`/competitions/${id}`, { settings: { allowedRosters: ['nonsense'] } }), 400, 'None of the team types');
    await ana.ok('PUT', `/competitions/${id}`, { settings: { description: 'fine' } });
  });
});
