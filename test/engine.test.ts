import { describe, expect, it } from 'vitest';
import { ROSTERS, getRoster, skillInfo } from '../src/shared/rules.ts';
import {
  applyTeamAction, buildNewTeam, compositionErrors, isLinemanType, playerProfile, redraftBudget, teamValue, RuleError, type NewTeamRequest,
} from '../src/shared/engine.ts';
import { applyMatch, computeWinnings, validateReport, type MatchReport } from '../src/shared/postgame.ts';
import { expensiveMistake } from '../src/shared/config.ts';
import { DEFAULT_RULESET, PRESETS, sanitizeRuleset, type Ruleset } from '../src/shared/ruleset.ts';
import { roundRobin, standings, knockoutFirstRound } from '../src/shared/competition.ts';
import type { Team } from '../src/shared/types.ts';

const human = getRoster('human')!;
const pos = (name: string) => human.positions.find((p) => p.name.includes(name))!.id;
const SPP: Ruleset = DEFAULT_RULESET;
const SEVENS: Ruleset = { ...PRESETS['sevens-official'], id: 2, proTeamOffers: false };
const CLASSIC: Ruleset = { ...PRESETS['classic-bb2025'], id: 3 };

function humanRequest(over: Partial<NewTeamRequest> = {}): NewTeamRequest {
  return {
    name: 'Reikland Sevens',
    rosterId: 'human',
    players: [
      { positionId: pos('Blitzer') }, { positionId: pos('Blitzer') }, { positionId: pos('Thrower') }, { positionId: pos('Catcher') },
      { positionId: pos('Lineman') }, { positionId: pos('Lineman') }, { positionId: pos('Lineman') },
    ],
    veteranIndex: 4,
    rerolls: 1,
    apothecary: false,
    assistantCoaches: 0,
    cheerleaders: 0,
    dedicatedFans: 1,
    ...over,
  };
}
const seq = (...vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };

describe('rules data', () => {
  it('loads every roster with sane positionals', () => {
    expect(ROSTERS.length).toBeGreaterThanOrEqual(30);
    for (const r of ROSTERS) {
      expect(r.positions.length).toBeGreaterThan(1);
      expect(r.positions.some(isLinemanType), `${r.name} has a Lineman`).toBe(true);
      for (const p of r.positions) {
        expect(p.cost).toBeGreaterThan(0);
        expect(p.primary.length + p.secondary.length).toBeGreaterThan(0);
      }
    }
  });
  it('knows every skill printed on a roster', () => {
    const unknown = ROSTERS.flatMap((r) => r.positions.flatMap((p) => p.skills)).filter((s) => !skillInfo(s));
    expect([...new Set(unknown)]).toEqual([]);
  });
});

describe('team building', () => {
  it('builds a legal team and charges the Sevens prices', () => {
    const t = buildNewTeam(humanRequest());
    const cost = 2 * 85_000 + 75_000 + 75_000 + 3 * 50_000 + 100_000;
    expect(t.treasury).toBe(600_000 - cost);
    expect(t.players).toHaveLength(7);
    expect(t.veteranId).toBe(t.players[4].id);
    expect(teamValue(t).tv).toBe(cost);
  });
  it('rejects over budget, too few players and too many non-linemen', () => {
    const bad = (over: Partial<NewTeamRequest>) => {
      try { buildNewTeam(humanRequest(over)); return []; } catch (e) { return (e as RuleError).details; }
    };
    expect(bad({ rerolls: 3 }).join()).toMatch(/Over budget/);
    expect(bad({ players: humanRequest().players.slice(0, 6), veteranIndex: 4 }).join()).toMatch(/at least 7/);
    const five = [pos('Blitzer'), pos('Blitzer'), pos('Thrower'), pos('Catcher'), pos('Catcher'), pos('Lineman'), pos('Lineman')].map((positionId) => ({ positionId }));
    expect(bad({ players: five, veteranIndex: 5, rerolls: 0 }).join()).toMatch(/Lineman keyword/);
    expect(bad({ veteranIndex: 0 }).join()).toMatch(/Veteran must/);
    expect(bad({ apothecary: true, rerolls: 1 }).join()).toMatch(/Over budget/);
  });
});

describe('team management', () => {
  it('hires, buys re-rolls at the flat price and enforces the 11-player cap', () => {
    let t = buildNewTeam(humanRequest({ rerolls: 0 }));
    t = applyTeamAction(t, { type: 'buy_reroll' }).team;
    expect(t.rerolls).toBe(1);
    expect(t.treasury).toBe(600_000 - 470_000 - 100_000);
    t.treasury = 1_000_000;
    for (let i = 0; i < 4; i++) t = applyTeamAction(t, { type: 'hire', positionId: pos('Lineman') }).team;
    expect(() => applyTeamAction(t, { type: 'hire', positionId: pos('Lineman') })).toThrow(/at most 11/);
  });
  it('respects the league firing rule', () => {
    const t = buildNewTeam(humanRequest());
    expect(() => applyTeamAction(t, { type: 'fire', playerId: t.players[0].id }, { ...SPP, allowFiring: false })).toThrow(/cannot be released/);
    // A full team must stay available for the next game: hire the replacement first, then release
    expect(() => applyTeamAction(t, { type: 'fire', playerId: t.players[0].id }, SPP)).toThrow(/fewer than 7 players/);
    const bigger = applyTeamAction({ ...t, treasury: 100_000 }, { type: 'hire', positionId: t.players[t.players.length - 1].positionId }, SPP).team;
    expect(applyTeamAction(bigger, { type: 'fire', playerId: t.players[0].id }, SPP).team.players[0].status).toBe('retired');
  });
  it('re-drafts with the 750k cap', () => {
    const t = buildNewTeam(humanRequest());
    t.treasury = 300_000;
    expect(redraftBudget(t)).toBe(750_000);
    const keep = t.players.map((p) => p.id);
    // Keeping a player costs their value plus a 20k agent's fee for each season they have played
    expect(() => applyTeamAction(t, { type: 'redraft', keep, rerolls: 1, apothecary: true, assistantCoaches: 0, cheerleaders: 0 })).toThrow(/790k but the budget is only 750k/);
    const r = applyTeamAction(t, { type: 'redraft', keep, rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0 }).team;
    expect(r.treasury).toBe(750_000 - 470_000 - 7 * 20_000 - 100_000);
    expect(r.season).toBe(2);
  });
});

describe('SPP advancement', () => {
  it('charges SPP by advancement count and adds value', () => {
    let t = buildNewTeam(humanRequest());
    const p = t.players[0]; // blitzer
    t.players[0].sppEarned = 20;
    t = applyTeamAction(t, { type: 'advance_skill', playerId: p.id, source: 'primary', method: 'chosen', skill: 'Dauntless' }, SPP).team;
    expect(t.players[0].sppSpent).toBe(6);
    expect(playerProfile(t, t.players[0]).value).toBe(85_000 + 20_000);
    t = applyTeamAction(t, { type: 'advance_skill', playerId: p.id, source: 'secondary', method: 'chosen', skill: 'Dodge' }, SPP).team;
    expect(t.players[0].sppSpent).toBe(6 + 12);
    expect(playerProfile(t, t.players[0]).value).toBe(85_000 + 20_000 + 50_000); // elite secondary
    expect(() => applyTeamAction(t, { type: 'advance_skill', playerId: p.id, source: 'primary', method: 'chosen', skill: 'Guard' }, SPP)).toThrow(/Needs/);
  });
  it('refuses skills the player has or cannot take', () => {
    const t = buildNewTeam(humanRequest());
    t.players[0].sppEarned = 50;
    expect(() => applyTeamAction(t, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'chosen', skill: 'Block' }, SPP)).toThrow();
    expect(() => applyTeamAction(t, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'chosen', skill: 'Catch' }, SPP)).toThrow();
  });
  it('rolls on the characteristic table and lets you pick', () => {
    let t = buildNewTeam(humanRequest());
    t.players[0].sppEarned = 14;
    t = applyTeamAction(t, { type: 'roll_characteristic', playerId: t.players[0].id }, SPP, seq(0.99)).team; // D8 = 8
    expect(t.players[0].pendingCharacteristic?.roll).toBe(8);
    t = applyTeamAction(t, { type: 'take_characteristic', playerId: t.players[0].id, stat: 'ST' }, SPP).team;
    const prof = playerProfile(t, t.players[0]);
    expect(prof.st).toBe(4);
    expect(prof.value).toBe(85_000 + 60_000);
  });
  it('blocks SPP actions in Sevens mode', () => {
    const t = buildNewTeam(humanRequest());
    t.players[0].sppEarned = 20;
    expect(() => applyTeamAction(t, { type: 'roll_characteristic', playerId: t.players[0].id }, SEVENS)).toThrow(/does not use SPP/);
  });
});

function report(home: Team, away: Team, over: Partial<MatchReport> = {}): MatchReport {
  return {
    fanAttendance: 7,
    home: { players: { [home.players[0].id]: { td: 2, mvp: true }, [home.players[2].id]: { cmp: 1 } }, fansRoll: 6, stalled: false },
    away: { players: { [away.players[0].id]: { td: 1, cas: 1, injury: 'none' }, [away.players[1].id]: { injury: 'sh' } }, fansRoll: 1, stalled: true },
    ...over,
  };
}

describe('post-game', () => {
  it('computes winnings (FA/2 + TDs + 1 if not stalling)', () => {
    const h = buildNewTeam(humanRequest());
    const a = buildNewTeam(humanRequest({ name: 'Other' }));
    const r = report(h, a);
    expect(computeWinnings(r, 'home')).toBe((3.5 + 2 + 1) * 10_000);
    expect(computeWinnings(r, 'away')).toBe((3.5 + 1) * 10_000);
    expect(computeWinnings({ ...r, conceded: 'away' }, 'home')).toBe((7 + 2) * 10_000);
    expect(computeWinnings({ ...r, conceded: 'away' }, 'away')).toBe(0);
  });
  it('awards SPP, injuries, record and fans in SPP mode', () => {
    const h = buildNewTeam(humanRequest());
    const a = buildNewTeam(humanRequest({ name: 'Other' }));
    const res = applyMatch(h, a, report(h, a), SPP);
    expect(res.score).toEqual([2, 1]);
    expect(res.winner).toBe('home');
    expect(res.home.players[0].sppEarned).toBe(2 * 3 + 4);
    expect(res.home.players[2].sppEarned).toBe(1);
    expect(res.away.players[0].sppEarned).toBe(3 + 2);
    expect(res.away.players[1].missNextGame).toBe(true);
    expect(res.home.record.w).toBe(1);
    expect(res.away.record.l).toBe(1);
    expect(res.home.dedicatedFans).toBe(2);
    expect(res.away.dedicatedFans).toBe(1);
    expect(res.home.treasury).toBe(h.treasury + 65_000);
    expect(teamValue(res.away).ctv).toBe(teamValue(res.away).tv - 85_000);
    // the injured player sits out next time, then recovers
    const next = applyMatch(res.home, res.away, { fanAttendance: 4, home: { players: {} }, away: { players: {} } }, SPP);
    expect(next.away.players[1].missNextGame).toBe(false);
    expect(next.away.players[1].career.games).toBe(1);
  });
  it('rejects bad reports', () => {
    const h = buildNewTeam(humanRequest());
    const a = buildNewTeam(humanRequest({ name: 'Other' }));
    const r = report(h, a);
    r.home.players[h.players[1].id] = { mvp: true };
    expect(validateReport(h, a, r, SPP).join()).toMatch(/only 1 MVP/);
    const r2 = report(h, a);
    r2.away.players[a.players[0].id].injury = 'li-AV';
    expect(validateReport(h, a, r2, SEVENS).join()).toMatch(/not used/);
    expect(validateReport(h, a, r2, SPP)).toEqual([]);
  });
  it('gives Sevens advancement instead of SPP in Sevens mode', () => {
    const h = buildNewTeam(humanRequest());
    const a = buildNewTeam(humanRequest({ name: 'Other' }));
    const res = applyMatch(h, a, report(h, a), SEVENS, 42);
    expect(res.home.players[0].sppEarned).toBe(0);
    expect(res.home.sevensTokens).toHaveLength(1);
    expect(res.away.sevensTokens![0].eligible).not.toContain(a.players[1].id); // seriously hurt
    // Primary route: D3 picks the 2nd named skill
    const t = applyTeamAction(res.home, { type: 'sevens_primary', playerId: h.players[0].id, skills: ['Dauntless', 'Fend', 'Wrestle'] }, SEVENS, seq(0.5)).team;
    expect(t.players[0].advancements[0]).toMatchObject({ skill: 'Fend', value: 10_000 });
    expect(t.sevensTokens).toHaveLength(0);
    expect(() => applyTeamAction(res.home, { type: 'sevens_primary', playerId: h.players[0].id, skills: ['Pro', 'Fend', 'Wrestle'] }, SEVENS)).toThrow();
    // Secondary route
    let u = applyTeamAction(res.away, { type: 'sevens_secondary_player' }, SEVENS, seq(0)).team;
    const tok = u.sevensTokens![0];
    expect(tok.secondaryPlayerId).toBeDefined();
    u = applyTeamAction(u, { type: 'sevens_secondary_roll', category: 'A' }, SEVENS, seq(0, 0.5)).team;
    const opts = u.sevensTokens![0].secondaryOptions!;
    expect(opts.length).toBe(2);
    u = applyTeamAction(u, { type: 'sevens_secondary_pick', skill: opts[1] }, SEVENS).team;
    const gained = u.players.find((p) => p.id === tok.secondaryPlayerId)!.advancements[0];
    expect(gained).toMatchObject({ skill: opts[1], source: 'secondary', value: 20_000 });
  });
  it('looks up Expensive Mistakes', () => {
    expect(expensiveMistake(50_000, 1)).toBe('Crisis Averted');
    expect(expensiveMistake(150_000, 1)).toBe('Minor Incident');
    expect(expensiveMistake(650_000, 1)).toBe('Catastrophe');
  });
});

describe('competitions', () => {
  it('round robin plays everyone once', () => {
    const f = roundRobin([1, 2, 3, 4, 5]);
    expect(f).toHaveLength(10);
    const pairs = new Set(f.map((x) => [x.home, x.away].sort().join('-')));
    expect(pairs.size).toBe(10);
    expect(roundRobin([1, 2, 3, 4], 2)).toHaveLength(12);
  });
  it('knockout gives byes to fill the bracket', () => {
    const { fixtures, byes } = knockoutFirstRound([1, 2, 3, 4, 5, 6]);
    expect(byes).toEqual([1, 2]);
    expect(fixtures).toHaveLength(2);
  });
  it('ranks standings by points then TD difference', () => {
    const s = standings([1, 2, 3], [
      { home: 1, away: 2, homeScore: 2, awayScore: 0, homeCas: 0, awayCas: 0 },
      { home: 2, away: 3, homeScore: 1, awayScore: 1, homeCas: 0, awayCas: 0 },
      { home: 3, away: 1, homeScore: 0, awayScore: 0, homeCas: 0, awayCas: 0, concededBy: 3 },
    ]);
    expect(s.map((x) => x.teamId)).toEqual([1, 3, 2]);
    expect(s[0].points).toBe(6);
  });
});

it('composition stays valid after creation', () => {
  expect(compositionErrors(buildNewTeam(humanRequest()))).toEqual([]);
});

describe('rulesets', () => {
  const orc = getRoster('orc')!;
  const opos = (name: string) => orc.positions.find((p) => p.name === name)!.id;
  const classicOrcs = (over: Partial<NewTeamRequest> = {}): NewTeamRequest => ({
    name: 'Da Elevenz', rosterId: 'orc',
    players: [
      ...Array(2).fill({ positionId: opos('Orc Blitzer') }), ...Array(2).fill({ positionId: opos('Big Un Blocker') }),
      ...Array(2).fill({ positionId: opos('Orc Thrower') }), ...Array(6).fill({ positionId: opos('Orc Lineman') }),
    ],
    veteranIndex: null, rerolls: 2, apothecary: true, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 3, ...over,
  });

  it('classic 11s: big budget, no non-Lineman cap, roster-priced re-rolls, bought fans', () => {
    const t = buildNewTeam(classicOrcs(), CLASSIC);
    expect(t.players).toHaveLength(12);
    expect(t.veteranId).toBeUndefined();
    expect(t.rulesetId).toBe(3);
    const players = t.players.reduce((s, p) => s + getRoster('orc')!.positions.find((x) => x.id === p.positionId)!.cost, 0);
    expect(t.treasury).toBe(1_000_000 - players - 2 * orc.rerollCost - 50_000 - 2 * 5_000); // fans 5k each, up to 3
    expect(teamValue(t, CLASSIC).rerolls).toBe(2 * orc.rerollCost);
    // The same squad breaks the Sevens limits
    expect(() => buildNewTeam(classicOrcs(), SPP)).toThrow(RuleError);
  });

  it('classic 11s: re-rolls bought after the draft cost double but add base value', () => {
    const t = buildNewTeam(classicOrcs({ rerolls: 1 }), CLASSIC);
    t.treasury = 300_000;
    const after = applyTeamAction(t, { type: 'buy_reroll' }, CLASSIC).team;
    expect(t.treasury - after.treasury).toBe(2 * orc.rerollCost);
    expect(teamValue(after, CLASSIC).rerolls - teamValue(t, CLASSIC).rerolls).toBe(orc.rerollCost);
  });

  it('enforces minimum players and allowed team types per ruleset', () => {
    expect(() => buildNewTeam(humanRequest(), CLASSIC)).toThrow(RuleError); // 7 players < 11
    const onlyOrcs: Ruleset = { ...SPP, allowedRosters: ['orc'] };
    try { buildNewTeam(humanRequest(), onlyOrcs); expect.fail('should throw'); } catch (e) {
      expect((e as RuleError).details.join()).toMatch(/not allowed/);
    }
  });

  it('progression "none" awards no SPP and no Sevens advancement', () => {
    const NONE: Ruleset = { ...SPP, progression: 'none' };
    const h = buildNewTeam(humanRequest());
    const a = buildNewTeam(humanRequest({ name: 'B' }));
    const r: MatchReport = { fanAttendance: 6, home: { players: { [h.players[0].id]: { td: 2, mvp: true } } }, away: { players: {} } };
    const res = applyMatch(h, a, r, NONE);
    expect(res.home.players[0].sppEarned).toBe(0);
    expect(res.home.sevensTokens ?? []).toHaveLength(0);
    expect(res.home.players[0].career.td).toBe(2);
  });

  it('custom SPP awards are used', () => {
    const h = buildNewTeam(humanRequest());
    const a = buildNewTeam(humanRequest({ name: 'B' }));
    const r: MatchReport = { fanAttendance: 6, home: { players: { [h.players[0].id]: { td: 1 } } }, away: { players: {} } };
    const res = applyMatch(h, a, r, { ...SPP, sppAwards: { ...SPP.sppAwards, td: 5 } });
    expect(res.home.players[0].sppEarned).toBe(5);
  });

  it('sanitizes untrusted ruleset input', () => {
    const { data, errors } = sanitizeRuleset({ name: '  Test  ', budget: -5 as number, maxPlayers: 5, minPlayers: 9, progression: 'bogus' as never });
    expect(data.name).toBe('Test');
    expect(data.budget).toBe(0);
    expect(data.progression).toBe('spp');
    expect(errors.join()).toMatch(/Minimum players/);
  });
});
