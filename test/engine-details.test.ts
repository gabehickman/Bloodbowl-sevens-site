/**
 * Rules-engine details the season test does not reach: characteristic limits, lasting injuries,
 * Veteran replacement, staff release, every commissioner adjustment, and the finer post-game rules.
 * Dice are fixed so every case is exact.
 */
import { describe, expect, it } from 'vitest';
import { getRoster, SKILLS } from '../src/shared/rules.ts';
import {
  applyTeamAction, buildNewTeam, compositionErrors, pendingAdvancements, playerProfile, playerValue, statCanImprove, teamValue,
  type NewTeamRequest, type TeamAction,
} from '../src/shared/engine.ts';
import { applyMatch, computeWinnings, mistakeLossFits, rollExpensiveMistakes, type MatchReport } from '../src/shared/postgame.ts';
import { PRESETS, type Ruleset } from '../src/shared/ruleset.ts';
import { ADVANCEMENT_COSTS } from '../src/shared/config.ts';
import type { Team } from '../src/shared/types.ts';

const OFFICIAL: Ruleset = { ...PRESETS['sevens-official'], id: 1, proTeamOffers: false };
const HYBRID: Ruleset = { ...PRESETS['sevens-spp'], id: 2 };
const CLASSIC: Ruleset = { ...PRESETS['classic-bb2025'], id: 3 };
const NONE: Ruleset = { ...HYBRID, id: 4, name: 'No progression', progression: 'none' };

const pid = (roster: string, name: string) => getRoster(roster)!.positions.find((p) => p.name.toLowerCase().includes(name.toLowerCase()))!.id;
const request = (roster: string, names: string[], over: Partial<NewTeamRequest> = {}): NewTeamRequest => ({
  name: 'Test Team', rosterId: roster, players: names.map((n) => ({ positionId: pid(roster, n) })),
  veteranIndex: names.findIndex((n) => /lineman|beastman|zombie/i.test(n)), rerolls: 0, apothecary: false,
  assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1, ...over,
});
const humans = (rules: Ruleset = HYBRID) => buildNewTeam(request('human', ['Blitzer', 'Thrower', 'Catcher', 'Lineman', 'Lineman', 'Lineman', 'Lineman'], { rerolls: 1 }), rules);
const act = (t: Team, a: TeamAction, rules: Ruleset = HYBRID, rng?: () => number) => applyTeamAction(t, a, rules, rng).team;
/** Dice that always land on the given fraction of the range (0.99 → highest face). */
const dice = (...vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };
const D8 = (n: number) => (n - 0.5) / 8;

describe('characteristic improvements', () => {
  it('allows at most two increases of the same characteristic', () => {
    let t = humans();
    const p = t.players[0].id; // Blitzer MA 7
    t.players[0].sppEarned = 200;
    for (let i = 0; i < 2; i++) {
      t = act(t, { type: 'roll_characteristic', playerId: p }, HYBRID, dice(D8(8)));
      t = act(t, { type: 'take_characteristic', playerId: p, stat: 'MA' });
    }
    expect(playerProfile(t, t.players[0]).ma).toBe(9);
    expect(statCanImprove(t, t.players[0], 'MA')).toBe(false);
    t = act(t, { type: 'roll_characteristic', playerId: p }, HYBRID, dice(D8(8)));
    expect(t.players[0].pendingCharacteristic!.options).not.toContain('MA');
    expect(() => act(t, { type: 'take_characteristic', playerId: p, stat: 'MA' })).toThrow(/not an option/);
  });

  it('respects the characteristic maximums', () => {
    const skaven = buildNewTeam({ ...request('skaven', ['Gutter Runner', 'Clanrat', 'Clanrat', 'Clanrat', 'Clanrat', 'Clanrat', 'Clanrat']), veteranIndex: 1 }, HYBRID);
    expect(playerProfile(skaven, skaven.players[0]).ma).toBe(9);
    expect(statCanImprove(skaven, skaven.players[0], 'MA')).toBe(false); // MA 9 is the cap
    const dwarfs = buildNewTeam(request('dwarf', ['Deathroller', 'Lineman', 'Lineman', 'Lineman', 'Lineman', 'Lineman', 'Lineman']), HYBRID);
    const roller = dwarfs.players[0];
    expect(playerProfile(dwarfs, roller).pa).toBeNull();
    expect(statCanImprove(dwarfs, roller, 'PA')).toBe(false); // no passing characteristic at all
  });

  it('turns an unwanted characteristic roll into a chosen skill instead', () => {
    let t = humans();
    const p = t.players[3].id;
    t.players[3].sppEarned = ADVANCEMENT_COSTS[0].characteristic;
    t = act(t, { type: 'roll_characteristic', playerId: p }, HYBRID, dice(D8(1)));
    expect(t.players[3].pendingCharacteristic!.options).toEqual(['AV']);
    expect(() => act(t, { type: 'advance_skill', playerId: p, source: 'primary', method: 'random', viaCharacteristic: true })).toThrow(/Only a chosen skill/);
    t = act(t, { type: 'advance_skill', playerId: p, source: 'secondary', method: 'chosen', skill: 'Dodge', viaCharacteristic: true });
    expect(t.players[3].advancements[0]).toMatchObject({ kind: 'skill', skill: 'Dodge', spp: ADVANCEMENT_COSTS[0].characteristic });
    expect(t.players[3].sppSpent).toBe(ADVANCEMENT_COSTS[0].characteristic); // not charged twice
    expect(() => act(t, { type: 'advance_skill', playerId: p, source: 'primary', method: 'chosen', skill: 'Fend', viaCharacteristic: true })).toThrow(/No characteristic improvement pending/);
  });

  it('runs out of skills when the ruleset bans all of them', () => {
    const banAll: Ruleset = { ...HYBRID, bannedSkills: SKILLS.map((s) => s.name) };
    const t = humans(banAll);
    t.players[3].sppEarned = 50;
    expect(() => act(t, { type: 'advance_skill', playerId: t.players[3].id, source: 'primary', method: 'random', category: 'G' }, banAll)).toThrow(/No General skills left/);
  });

  it('names levels by the number of advancements', () => {
    let t = humans();
    expect(playerProfile(t, t.players[0]).level).toBe('Rookie');
    t.players[0].sppEarned = 3;
    t = act(t, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'random', category: 'G' }, HYBRID, dice(0));
    expect(playerProfile(t, t.players[0]).level).toBe(ADVANCEMENT_COSTS[0].title);
  });
});

describe('injuries on the roster', () => {
  const play = (home: Team, away: Team, lines: MatchReport['home']['players'], rules: Ruleset = HYBRID) =>
    applyMatch(home, away, { fanAttendance: 4, home: { players: lines }, away: { players: {} } }, rules, 1);

  it('lowers the characteristic for a Lasting Injury and records Niggling Injuries', () => {
    const t = humans();
    const r = play(t, humans(), { [t.players[0].id]: { injury: 'li-MA' }, [t.players[1].id]: { injury: 'li-AV' }, [t.players[2].id]: { injury: 'si' }, [t.players[3].id]: { injury: 'bh' } });
    const [blitzer, thrower, catcher, lineman] = r.home.players;
    expect(playerProfile(r.home, blitzer)).toMatchObject({ ma: 6, delta: { MA: -1 }, injuries: ['Smashed Knee (-1 MA)'] });
    expect(playerProfile(r.home, thrower).av).toBe(8);
    expect(catcher.injuries).toEqual([{ kind: 'niggling', label: 'Niggling Injury' }]);
    expect(lineman).toMatchObject({ missNextGame: false, injuries: [] }); // Badly Hurt: no lasting effect
    // players missing the next game don't count toward current team value
    const v = teamValue(r.home, HYBRID);
    expect(v.tv - v.ctv).toBe(playerValue(r.home, blitzer) + playerValue(r.home, thrower) + playerValue(r.home, catcher));
  });

  it('kills players outright in Sevens', () => {
    const t = humans(OFFICIAL);
    const r = play(t, humans(OFFICIAL), { [t.players[0].id]: { injury: 'dead' } }, OFFICIAL);
    expect(r.home.players[0].status).toBe('dead');
    expect(r.home.sevensTokens![0].eligible).not.toContain(t.players[0].id);
    expect(r.homeLog.join(' ')).toContain('was killed');
  });
});

describe('the Veteran (Sevens)', () => {
  it('can be replaced only once the Veteran has left, and only by an active Lineman', () => {
    let t = humans(OFFICIAL);
    const vet = t.veteranId!;
    const lineman = t.players.find((p) => p.id !== vet && p.positionId.includes('lineman'))!;
    expect(() => act(t, { type: 'set_veteran', playerId: lineman.id }, OFFICIAL)).toThrow(/already the Veteran/);
    t.players.find((p) => p.id === vet)!.status = 'dead';
    expect(() => act(t, { type: 'set_veteran', playerId: t.players[0].id }, OFFICIAL)).toThrow(/Lineman keyword/);
    const other = t.players.find((p) => p.id !== vet && p.id !== lineman.id && p.positionId.includes('lineman'))!;
    other.status = 'retired';
    expect(() => act(t, { type: 'set_veteran', playerId: other.id }, OFFICIAL)).toThrow(/active player/);
    t = act(t, { type: 'set_veteran', playerId: lineman.id }, OFFICIAL);
    expect(t.veteranId).toBe(lineman.id);
    const elevens = buildNewTeam(request('orc', Array(11).fill('Lineman')), CLASSIC);
    expect(() => act(elevens, { type: 'set_veteran', playerId: elevens.players[0].id }, CLASSIC)).toThrow(/does not use a team Veteran/);
  });
});

describe('staff', () => {
  it('releases staff and re-rolls without refund where allowed', () => {
    let t = humans();
    t.treasury = 500_000;
    t = act(t, { type: 'buy_staff', staff: 'apothecary' });
    t = act(t, { type: 'buy_staff', staff: 'assistantCoaches' });
    t = act(t, { type: 'buy_staff', staff: 'cheerleaders' });
    const gold = t.treasury;
    const rerolls = t.rerolls;
    for (const staff of ['apothecary', 'assistantCoaches', 'cheerleaders'] as const) t = act(t, { type: 'drop_staff', staff });
    expect([t.apothecary, t.assistantCoaches, t.cheerleaders]).toEqual([false, 0, 0]);
    expect(t.treasury).toBe(gold);
    expect(() => act(t, { type: 'drop_staff', staff: 'apothecary' })).toThrow(/No Apothecary/);
    expect(() => act(t, { type: 'drop_staff', staff: 'cheerleaders' })).toThrow(/Nothing to remove/);
    // Team re-rolls are never removed between games (only left out at a re-draft)
    expect(() => act(t, { type: 'drop_staff', staff: 'rerolls' as never })).toThrow(/re-rolls cannot be removed/);
    expect(t.rerolls).toBe(rerolls);
  });

  it('never hires an Apothecary for teams that cannot have one, even at a re-draft', () => {
    const zombies = buildNewTeam(request('necromantic-horror', Array(7).fill('Zombie')), HYBRID);
    zombies.treasury = 500_000;
    expect(() => act(zombies, { type: 'buy_staff', staff: 'apothecary' })).toThrow(/cannot hire an Apothecary/);
    expect(() => act(zombies, { type: 'redraft', keep: zombies.players.map((p) => p.id), rerolls: 0, apothecary: true, assistantCoaches: 0, cheerleaders: 0 })).toThrow(/cannot have an Apothecary/);
    expect(() => act(zombies, { type: 'hire', positionId: 'necromantic-horror--lich' })).toThrow(/Unknown position/);
  });
});

describe('commissioner adjustments', () => {
  it('changes fans and re-rolls within their limits', () => {
    let t = humans();
    t = act(t, { type: 'adjust', dedicatedFans: 20 });
    expect(t.dedicatedFans).toBe(HYBRID.dedicatedFansMax);
    t = act(t, { type: 'adjust', dedicatedFans: -20 });
    expect(t.dedicatedFans).toBe(1);
    t = act(t, { type: 'adjust', rerolls: -5 });
    expect(t.rerolls).toBe(0);
    t = act(t, { type: 'adjust', rerolls: 2 });
    expect(t.rerolls).toBe(2);
  });

  it('heals injuries, clears missed games, revives the dead and grants advancements', () => {
    const t0 = humans();
    const r = applyMatch(t0, humans(), { fanAttendance: 2, home: { players: { [t0.players[0].id]: { injury: 'li-MA' }, [t0.players[1].id]: { injury: 'dead' } } }, away: { players: {} } }, HYBRID, 1).home;
    const p0 = r.players[0].id;
    let t = applyTeamAction(r, { type: 'adjust', playerId: p0, clearMng: true, removeInjury: 0, reason: 'apothecary error' }, HYBRID);
    expect(t.message).toContain('cleared Miss Next Game');
    expect(t.message).toContain('healed Smashed Knee');
    expect(t.message).toContain('apothecary error');
    expect(t.team.players[0]).toMatchObject({ missNextGame: false, injuries: [] });
    expect(playerProfile(t.team, t.team.players[0]).ma).toBe(7);
    t = applyTeamAction(t.team, { type: 'adjust', playerId: r.players[1].id, revive: true }, HYBRID);
    expect(t.team.players[1].status).toBe('active');
    t = applyTeamAction(t.team, { type: 'adjust', playerId: p0, spp: -50 }, HYBRID);
    expect(t.team.players[0].sppEarned).toBe(0); // never negative
    const sevens = applyTeamAction(humans(OFFICIAL), { type: 'adjust', grantSevensToken: true }, OFFICIAL).team;
    expect(sevens.sevensTokens![0].eligible).toHaveLength(7);
  });

  it('removes a characteristic advancement and refunds its SPP', () => {
    let t = humans();
    const p = t.players[0].id;
    t.players[0].sppEarned = 20;
    t = act(t, { type: 'roll_characteristic', playerId: p }, HYBRID, dice(D8(7)));
    t = act(t, { type: 'take_characteristic', playerId: p, stat: 'ST' });
    expect(playerProfile(t, t.players[0]).st).toBe(4);
    t = act(t, { type: 'adjust', playerId: p, removeLastAdvancement: true });
    expect(t.players[0]).toMatchObject({ advancements: [], sppSpent: 0 });
    expect(playerProfile(t, t.players[0]).st).toBe(3);
  });
});

describe('Sevens Secondary route edge cases', () => {
  it('needs an eligible player who can still take a Secondary skill', () => {
    const t = humans(OFFICIAL);
    t.sevensTokens = [{ matchId: 1, eligible: [] }];
    expect(() => act(t, { type: 'sevens_secondary_player' }, OFFICIAL)).toThrow(/No eligible player/);
    // players at the advancement cap are not picked either
    const capped: Ruleset = { ...OFFICIAL, maxAdvancements: 0 };
    t.sevensTokens = [{ matchId: 1, eligible: t.players.map((p) => p.id) }];
    expect(() => act(t, { type: 'sevens_secondary_player' }, capped)).toThrow(/No eligible player/);
  });

  it('counts waiting advancements and pro offers as level-ups', () => {
    const t = humans(OFFICIAL);
    expect(pendingAdvancements(t, OFFICIAL)).toBe(0);
    t.sevensTokens = [{ matchId: 1, eligible: [] }, { matchId: 2, eligible: [] }];
    t.proOffers = [{ playerId: t.players[0].id, cost: 100_000 }];
    expect(pendingAdvancements(t, OFFICIAL)).toBe(3);
    expect(pendingAdvancements(t, NONE)).toBe(0);
  });
});

describe('post-game details', () => {
  const base = (over: Partial<MatchReport> = {}): MatchReport => ({ fanAttendance: 6, home: { players: {} }, away: { players: {} }, ...over });

  it('loses a Dedicated Fan on a loss with a low roll, never below 1 or above the maximum', () => {
    const home = humans();
    home.dedicatedFans = 3;
    const away = humans();
    away.dedicatedFans = HYBRID.dedicatedFansMax;
    const r = applyMatch(home, away, base({ home: { players: {}, fansRoll: 2 }, away: { players: { [away.players[0].id]: { td: 1 } }, fansRoll: 6 } }), HYBRID, 1);
    expect(r.home.dedicatedFans).toBe(2); // lost, rolled 2 < 3
    expect(r.away.dedicatedFans).toBe(HYBRID.dedicatedFansMax); // won, already at the maximum
    const draw = applyMatch(home, away, base({ home: { players: {}, fansRoll: 1 } }), HYBRID, 2);
    expect(draw.home.dedicatedFans).toBe(3); // draws never change fans
  });

  it('takes Expensive Mistakes from the treasury at that step (after winnings), never below 0', () => {
    const home = humans();
    home.treasury = 100_000;
    const won = computeWinnings(base(), 'home', HYBRID);
    const minor = { players: {}, mistakesRoll: 1, mistakesLoss: 20_000 };
    const r = applyMatch(home, humans(), base({ home: minor }), HYBRID, 1);
    expect(r.home.treasury).toBe(100_000 + won - 20_000);
    // a loss the reported roll could not give is not trusted: the site rolls the Minor Incident's D3 itself
    const wrong = applyMatch(home, humans(), base({ home: { ...minor, mistakesLoss: 500_000 } }), HYBRID, 1, () => 0.99);
    expect(wrong.home.treasury).toBe(100_000 + won - 30_000);
    expect(mistakeLossFits(650_000, 1, 0)).toBe(false);
    expect(mistakeLossFits(650_000, 1, 650_000 - 70_000)).toBe(true);
    const off = applyMatch(home, humans(), base({ home: minor }), { ...OFFICIAL, expensiveMistakes: false }, 1);
    expect(off.home.treasury).toBe(100_000 + won); // ruleset without Expensive Mistakes
    // under 100k after winnings: no roll at all
    const poor = humans(); poor.treasury = 0;
    expect(applyMatch(poor, humans(), base({ home: minor }), HYBRID, 1).home.treasury).toBe(won);
  });

  it('rolls Expensive Mistakes and the fans for you when nobody entered them', () => {
    const home = humans();
    home.treasury = 150_000;
    home.dedicatedFans = 3;
    const won = computeWinnings(base(), 'home', HYBRID);
    // the home team wins 1-0; dice: fans 6 (≥ 3: +1), mistakes 1 (Minor Incident), D3 2 → 20k
    const win = base({ home: { players: { [home.players[0].id]: { td: 1 } } } });
    const dice = [(6 - 0.5) / 6, (1 - 0.5) / 6, (2 - 0.5) / 3]; // D6, D6, D3
    let i = 0;
    const r = applyMatch(home, humans(), win, HYBRID, 1, () => dice[i++] ?? 0.99);
    expect(r.home.dedicatedFans).toBe(4);
    const wonWin = computeWinnings(win, 'home', HYBRID);
    expect(r.home.treasury).toBe(150_000 + wonWin - 20_000);
    expect(r.homeLog.join(' ')).toMatch(/Dedicated Fans roll: 6 \(rolled by the site\)/);
    expect(r.homeLog.join(' ')).toMatch(/Expensive Mistakes \(Minor Incident \(D3=2\), rolled 1, rolled by the site\): lost 20k/);
    // the Major Incident leaves half, rounded down to 5k
    expect(rollExpensiveMistakes(255_000, () => 0, 1)).toMatchObject({ result: 'Minor Incident' });
    expect(rollExpensiveMistakes(355_000, () => 0, 1)).toMatchObject({ result: 'Major Incident', loss: 355_000 - 175_000 });
    expect(rollExpensiveMistakes(650_000, () => 0, 1)).toMatchObject({ result: 'Catastrophe', loss: 650_000 - 20_000 });
    expect(won).toBeGreaterThan(0);
  });

  it('hires Journeymen who played after the game, keeping their SPP, if there is room and gold', () => {
    const t = humans();
    const r = applyMatch(t, humans(), base({ home: { players: {}, journeymen: 2, hireJourneymen: [{ spp: 3 }, { spp: 0 }], winningsOverride: 50_000, mistakesRoll: 6, mistakesLoss: 0 } }), HYBRID, 1);
    const hired = r.home.players.slice(t.players.length);
    expect(hired).toHaveLength(2);
    expect(hired.map((p) => p.sppEarned)).toEqual([3, 0]);
    expect(getRoster('human')!.positions.find((p) => p.id === hired[0].positionId)!.name).toMatch(/Lineman/);
    expect(r.home.treasury).toBe(t.treasury + 50_000 - 2 * 50_000);
    expect(r.homeLog.join(' ')).toMatch(/Hired a Journeyman as #\d+ .* keeping 3 SPP/);
    // not more than played, and not without gold
    expect(() => applyMatch(t, humans(), base({ home: { players: {}, journeymen: 1, hireJourneymen: [{ spp: 0 }, { spp: 0 }] } }), HYBRID, 1)).toThrow();
    const poor = { ...humans(), treasury: 0 };
    const q = applyMatch(poor, humans(), base({ home: { players: {}, journeymen: 1, hireJourneymen: [{ spp: 0 }], winningsOverride: 0, mistakesRoll: 6, mistakesLoss: 0 } }), HYBRID, 1);
    expect(q.homeLog.join(' ')).toMatch(/Could not hire a Journeyman: the Treasury has only 0k/);
  });

  it('uses a winnings override, counts other casualties and logs journeymen', () => {
    const r = applyMatch(humans(), humans(), base({ home: { players: {}, winningsOverride: 123_000, otherCas: 2, journeymen: 2, mistakesRoll: 6, mistakesLoss: 0 } }), HYBRID, 1);
    expect(r.home.treasury - humans().treasury).toBe(123_000);
    expect(r.cas).toEqual([0, 0]); // the league table counts only casualties that earned SPP
    expect(r.homeLog.join(' ')).toContain('2 other casualties');
    expect(r.homeLog.join(' ')).toContain('Fielded 2 Journeymen');
    // a play-off multiplier leaves winnings typed in by hand alone, and doubles the rest
    const p = applyMatch(humans(), humans(), base({ home: { players: {}, winningsOverride: 123_000, mistakesRoll: 6, mistakesLoss: 0 }, away: { players: {}, mistakesRoll: 6, mistakesLoss: 0 } }), HYBRID, 1, Math.random, 2);
    expect(p.home.treasury - humans().treasury).toBe(123_000);
    const plain = applyMatch(humans(), humans(), base({ away: { players: {}, mistakesRoll: 6, mistakesLoss: 0 } }), HYBRID, 1);
    expect(p.away.treasury - humans().treasury).toBe(2 * (plain.away.treasury - humans().treasury));
    expect(p.homeLog[0]).toBe('Play-off game: winnings x2.');
  });

  it('gives a conceding home team nothing and the away team the full gate', () => {
    const home = humans();
    const away = humans();
    const rep = base({ conceded: 'home', away: { players: { [away.players[0].id]: { td: 1 } } } });
    expect(computeWinnings(rep, 'home', HYBRID)).toBe(0);
    expect(computeWinnings(rep, 'away', HYBRID)).toBe((6 + 1) * 10_000);
    const r = applyMatch(home, away, rep, HYBRID, 1);
    expect(r.winner).toBe('away');
    expect(r.home.record.l).toBe(1);
  });

  it('awards nothing under a ruleset without progression', () => {
    const home = humans(NONE);
    const r = applyMatch(home, humans(NONE), base({ home: { players: { [home.players[0].id]: { td: 3, mvp: true } } } }), NONE, 1);
    expect(r.home.players[0].sppEarned).toBe(0);
    expect(r.home.players[0].career.td).toBe(3); // career stats are still kept
    expect(r.home.sevensTokens ?? []).toHaveLength(0);
    expect(pendingAdvancements(r.home, NONE)).toBe(0);
  });
});

describe('roster checks', () => {
  it('flags fans out of range, duplicate numbers and debt on any roster', () => {
    const t = humans();
    t.dedicatedFans = 0;
    t.players[1].number = t.players[0].number;
    t.treasury = -1;
    const errs = compositionErrors(t, HYBRID).join(' | ');
    expect(errs).toContain('Dedicated Fans must stay between 1 and');
    expect(errs).toContain('Duplicate shirt numbers');
    expect(errs).toContain('Treasury cannot go below 0');
  });
});

describe('more team actions', () => {
  it('renames the team and logs the old name', () => {
    const r = applyTeamAction(humans(), { type: 'rename_team', name: '  Altdorf Avengers ' }, HYBRID);
    expect(r.team.name).toBe('Altdorf Avengers');
    expect(r.message).toBe('Renamed from "Test Team" to "Altdorf Avengers".');
  });

  it('re-drafts, letting go of the players not kept', () => {
    let t = humans();
    t.treasury = 300_000;
    t = act(t, { type: 'hire', positionId: pid('human', 'Lineman') });
    t = act(t, { type: 'hire', positionId: pid('human', 'Lineman') });
    const keep = t.players.slice(0, 7).map((p) => p.id);
    const r = act(t, { type: 'redraft', keep, rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0 });
    expect(r.players.filter((p) => p.status === 'active').map((p) => p.id)).toEqual(keep);
    expect(r.players.slice(7).every((p) => p.status === 'retired')).toBe(true);
  });

  it('refuses characteristic rolls for absent or under-SPP players', () => {
    const t = humans();
    t.players[0].sppEarned = ADVANCEMENT_COSTS[0].characteristic - 1;
    expect(() => act(t, { type: 'roll_characteristic', playerId: t.players[0].id })).toThrow(`Needs ${ADVANCEMENT_COSTS[0].characteristic} SPP`);
    t.players[1].sppEarned = 50;
    t.players[1].status = 'dead';
    expect(() => act(t, { type: 'roll_characteristic', playerId: t.players[1].id })).toThrow(/Only active players/);
    expect(() => act(t, { type: 'roll_characteristic', playerId: 'ghost' })).toThrow(/Player not found/);
  });

  it('settles pro-team offers: pay to keep (+value) or let the player go', () => {
    const t = humans(OFFICIAL);
    t.treasury = 200_000;
    t.proOffers = [{ playerId: t.players[0].id, cost: 150_000 }, { playerId: t.players[1].id, cost: 120_000 }];
    const kept = act(t, { type: 'pro_offer', playerId: t.players[0].id, keep: true }, OFFICIAL);
    expect(kept.treasury).toBe(50_000);
    expect(kept.players[0].valueBonus).toBeGreaterThan(0);
    expect(() => act(kept, { type: 'pro_offer', playerId: t.players[1].id, keep: true }, OFFICIAL)).toThrow(/Not enough gold/);
    const gone = act(kept, { type: 'pro_offer', playerId: t.players[1].id, keep: false }, OFFICIAL);
    expect(gone.players[1].status).toBe('retired');
    expect(gone.proOffers).toEqual([]);
    expect(() => act(humans(HYBRID), { type: 'pro_offer', playerId: 'x', keep: true })).toThrow(/does not use Sevens advancement/);
  });

  it('refuses a request with no player list at all', () => {
    expect(() => buildNewTeam({ ...request('human', []), players: undefined as never }, HYBRID)).toThrow(/Invalid roster/);
  });
});

describe('ruleset checks', () => {
  it('refuses Dedicated Fans settings that contradict each other', async () => {
    const { sanitizeRuleset } = await import('../src/shared/ruleset.ts');
    const base = PRESETS['sevens-spp'];
    const errs = (over: Record<string, number>) => sanitizeRuleset({ ...base, ...over }, base).errors.join(' | ');
    expect(errs({ dedicatedFansStart: 0 })).toContain('start at 1 or more');
    expect(errs({ dedicatedFansStart: 3, dedicatedFansMaxAtCreation: 2 })).toContain('cannot be below the starting value');
    expect(errs({ dedicatedFansMaxAtCreation: 6, dedicatedFansMax: 5 })).toContain('maximum cannot be below');
    expect(errs({ minPlayers: 12, maxPlayers: 11 })).toContain('Minimum players');
    expect(errs({})).toBe('');
  });
});

describe('post-game input checks', () => {
  it('refuses a side without player lines', async () => {
    const { validateReport } = await import('../src/shared/postgame.ts');
    const t = humans();
    expect(validateReport(t, t, { fanAttendance: 2, home: {} as never, away: { players: {} } }, HYBRID).join()).toContain('missing player lines');
  });
});

describe('Getting Even and Temporary Retirement (BB2025 league play)', () => {
  const base = (over: Partial<MatchReport> = {}): MatchReport => ({ fanAttendance: 6, home: { players: {} }, away: { players: {} }, ...over });
  const quiet = { mistakesRoll: 6, mistakesLoss: 0, fansRoll: 3 };
  const eleven = () => buildNewTeam(request('human', ['Blitzer', 'Thrower', 'Catcher', ...Array(8).fill('Lineman')], { rerolls: 1, veteranIndex: -1 }), CLASSIC);

  it('rolls Getting Even after a lasting casualty and lets the coach name the Hatred keyword', () => {
    const t = eleven();
    const victim = t.players[0];
    // every die lands on 6: Getting Even succeeds
    const r = applyMatch(t, eleven(), base({ home: { players: { [victim.id]: { played: true, injury: 'li-AV' } }, ...quiet }, away: { players: {}, ...quiet } }), CLASSIC, 1, () => 0.99);
    const p = r.home.players.find((x) => x.id === victim.id)!;
    expect(p.pendingHatred).toBe(true);
    expect(r.homeLog.join(' ')).toMatch(/Getting Even: #\d+ .* rolled 6 and gains Hatred/);
    expect(() => act(r.home, { type: 'set_hatred', playerId: p.id, keyword: 'Lineman' }, CLASSIC)).toThrow(/cannot name/);
    const t2 = act(r.home, { type: 'set_hatred', playerId: p.id, keyword: 'Orc' }, CLASSIC);
    const p2 = t2.players.find((x) => x.id === p.id)!;
    expect(p2.hatred).toEqual(['Orc']);
    expect(playerProfile(t2, p2).skills.map((s) => s.name)).toContain('Hatred (Orc)');
    expect(() => act(t2, { type: 'set_hatred', playerId: p.id, keyword: 'Elf' }, CLASSIC)).toThrow(/no Hatred to choose/);
    // a low roll gains nothing, and Badly Hurt never rolls
    const low = applyMatch(t, eleven(), base({ home: { players: { [victim.id]: { played: true, injury: 'sh' } }, ...quiet }, away: { players: {}, ...quiet } }), CLASSIC, 1, () => 0);
    expect(low.home.players.find((x) => x.id === victim.id)!.pendingHatred).toBeFalsy();
    const bh = applyMatch(t, eleven(), base({ home: { players: { [victim.id]: { played: true, injury: 'bh' } }, ...quiet }, away: { players: {}, ...quiet } }), CLASSIC, 1, () => 0.99);
    expect(bh.homeLog.join(' ')).not.toMatch(/Getting Even/);
  });

  it('retires a player with a Lasting Injury for the season, out of CTV, and heals them in the off-season', () => {
    let t = eleven();
    const p = t.players[0];
    expect(() => act(t, { type: 'temp_retire', playerId: p.id }, CLASSIC)).toThrow(/Lasting Injury/);
    t.players[0].injuries.push({ kind: 'stat', stat: 'AV', label: 'Neck Injury (-1 AV)' } as never);
    expect(() => act(t, { type: 'temp_retire', playerId: p.id }, { ...CLASSIC, injuries: 'sevens' })).toThrow(/core injury table/);
    const ctvBefore = teamValue(t, CLASSIC).ctv;
    t = act(t, { type: 'temp_retire', playerId: p.id }, CLASSIC);
    expect(t.players[0]).toMatchObject({ tempRetired: true, missNextGame: true });
    expect(teamValue(t, CLASSIC).ctv).toBe(ctvBefore - playerValue(t, t.players[0]));
    // games go by: the player stays out
    const r = applyMatch(t, eleven(), base({ home: { players: {}, ...quiet }, away: { players: {}, ...quiet } }), CLASSIC, 1, () => 0.5);
    expect(r.home.players[0]).toMatchObject({ tempRetired: true, missNextGame: true });
    // off-season: 4+ heals the reduction and the player is back
    const healed = act(r.home, { type: 'offseason_rolls' }, CLASSIC, () => 0.99);
    expect(healed.players[0]).toMatchObject({ tempRetired: false, missNextGame: false });
    expect(healed.players[0].injuries.filter((i) => i.kind === 'stat')).toHaveLength(0);
    const sore = act(r.home, { type: 'offseason_rolls' }, CLASSIC, () => 0);
    expect(sore.players[0].injuries.filter((i) => i.kind === 'stat')).toHaveLength(1);
    expect(sore.players[0].tempRetired).toBe(false);
  });
});

describe('friendlies', () => {
  it('leave both teams unchanged when the ruleset follows BB2025, and run the post-game otherwise', () => {
    const t = humans();
    const victim = t.players[0];
    const report: MatchReport = { fanAttendance: 6, home: { players: { [victim.id]: { played: true, td: 2, injury: 'dead' } } }, away: { players: {} } };
    const off = applyMatch(t, humans(), report, { ...HYBRID, friendliesCount: false }, 1, Math.random, 1, { friendly: true });
    expect(off.home).toEqual(t);
    expect(off.score).toEqual([2, 0]);
    expect(off.homeLog).toEqual(['Friendly: no SPP, winnings or lasting injuries; the team is unchanged.']);
    const on = applyMatch(t, humans(), report, HYBRID, 1, Math.random, 1, { friendly: true });
    expect(on.home.players[0].status).toBe('dead');
    // competition games are never affected by the option
    const comp = applyMatch(t, humans(), report, { ...HYBRID, friendliesCount: false }, 1);
    expect(comp.home.players[0].status).toBe('dead');
  });
});
