/**
 * Game-night tools: weather, kick-offs, fans, petty cash and inducements, and the Treasury
 * spent on inducements coming off when the result is applied.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CORE_INDUCEMENTS, DESPERATE_MEASURES, KICKOFF_CORE, KICKOFF_SEVENS, PRAYERS_CORE, PRAYERS_SEVENS, SEVENS_INDUCEMENTS, WEATHER, inducementMax, prayersTable,
  applyGameNight, budgetErrors, budgets, emptyGameNight, gameCtv, journeymanPosition, journeymenNeeded, lookup, parseGameNight, rollUnique,
  type Ctx, type GameNight, type GameNightAction,
} from '../src/shared/gamenight.ts';
import { buildNewTeam, teamValue, type NewTeamRequest } from '../src/shared/engine.ts';
import { ROSTERS, getRoster } from '../src/shared/rules.ts';
import { PRESETS, type Ruleset } from '../src/shared/ruleset.ts';
import type { Team } from '../src/shared/types.ts';
import { Coach, HYBRID, TestServer, lineman, position, refused, report, teamBody, times } from './helpers.ts';

const SEVENS: Ruleset = { ...PRESETS['sevens-spp'], id: 2 };
const CLASSIC: Ruleset = { ...PRESETS['classic-bb2025'], id: 3 };
const pid = (roster: string, name: string) => getRoster(roster)!.positions.find((p) => p.name.toLowerCase().includes(name.toLowerCase()))!.id;
const team = (roster: string, names: string[], name = roster): Team => {
  const req: NewTeamRequest = {
    name, rosterId: roster, players: names.map((n) => ({ positionId: pid(roster, n) })),
    veteranIndex: names.findIndex((n) => /lineman|^snotling$/i.test(n)), rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1,
  };
  return buildNewTeam(req, SEVENS);
};
const humans = () => team('human', ['Blitzer', 'Thrower', 'Catcher', 'Lineman', 'Lineman', 'Lineman', 'Lineman'], 'Humans');
/** A team of linemen; fewer than 7 are made by dropping players after the draft. */
const linemen = (roster: string, n: number, name = roster) => {
  const t = team(roster, Array(7).fill('Lineman'), name);
  t.players = t.players.slice(0, n);
  return t;
};
/** Dice that land on the given faces, in order, again and again (faces of a die with `sides`). */
const dice = (sides: number, ...faces: number[]) => { let i = 0; return () => (faces[i++ % faces.length] - 0.5) / sides; };
const both = { may: () => true, admin: false };

describe('tables', () => {
  it('covers every result of each table', () => {
    for (let n = 2; n <= 12; n++) {
      expect(lookup(WEATHER, n).name).toBeTruthy();
      expect(lookup(KICKOFF_SEVENS, n).roll).toBe(n);
      expect(lookup(KICKOFF_CORE, n).roll).toBe(n);
    }
    for (let n = 1; n <= 8; n++) { expect(lookup(PRAYERS_SEVENS, n).roll).toBe(n); expect(lookup(DESPERATE_MEASURES, n).roll).toBe(n); }
    expect(lookup(WEATHER, 7).name).toBe('Perfect Conditions');
    expect(lookup(KICKOFF_SEVENS, 4).name).toBe('Alert Defence');
    expect(lookup(KICKOFF_CORE, 4).name).toBe('Solid Defence');
  });

  it('rolls Prayers and Desperate Measures without duplicates', () => {
    // a die that keeps showing 3 then 5: the second 3 is re-rolled
    expect(rollUnique(2, 8, dice(8, 3, 3, 5))).toEqual([3, 5]);
    expect(new Set(rollUnique(5, 8)).size).toBe(5);
    expect(rollUnique(0, 8)).toEqual([]);
  });

  it('notes the special prices and conditions, and every roster has Journeymen', () => {
    const note = (id: string, roster: string) => SEVENS_INDUCEMENTS.find((i) => i.id === id)!.note?.(roster) ?? null;
    expect(note('plague', 'chaos-chosen')).toMatch(/chose Nurgle/);
    expect(note('plague', 'nurgle')).toBeNull();
    expect(note('chef', 'halfling')).toMatch(/100,000/);
    expect(note('chef', 'orc')).toBeNull();
    expect(note('bribes', 'goblin')).toMatch(/50,000/);
    expect(note('bribes', 'human')).toBeNull();
    expect(lookup(WEATHER, 99).name).toBe('Sweltering Heat'); // out of range falls back to the first row
    expect(journeymanPosition('no-such-team')).toBeNull();
    for (const r of ROSTERS) expect(journeymanPosition(r.id), r.id).toBeTruthy();
    expect(journeymanPosition('ogre')!.name).toMatch(/Gnoblar/);
  });

  it('prices the Sevens list per team', () => {
    const cost = (id: string, roster: string) => SEVENS_INDUCEMENTS.find((i) => i.id === id)!.cost(roster);
    const blocked = (id: string, roster: string) => SEVENS_INDUCEMENTS.find((i) => i.id === id)!.blocked(roster);
    expect([cost('bribes', 'human'), cost('bribes', 'goblin'), cost('bribes', 'night-goblin')]).toEqual([100_000, 50_000, 50_000]);
    expect([cost('chef', 'human'), cost('chef', 'halfling')]).toEqual([300_000, 100_000]);
    expect(cost('prayers', 'human')).toBe(5_000);
    expect(blocked('mortuary', 'human')).toMatch(/Masters of Undeath/);
    expect(blocked('mortuary', 'vampire')).toBeNull();
    expect(blocked('plague', 'nurgle')).toBeNull();
    expect(blocked('plague', 'chaos-chosen')).toBeNull();
    expect(blocked('plague', 'orc')).toMatch(/Nurgle/);
    expect(blocked('apothecary', 'shambling-undead')).toMatch(/Apothecary/);
  });
});

describe('team value for the game', () => {
  it('counts Journeymen when fewer than 7 can play', () => {
    const t = linemen('human', 5);
    expect(journeymenNeeded(t, SEVENS)).toBe(2);
    expect(gameCtv(t, SEVENS)).toEqual({ ctv: teamValue(t, SEVENS).ctv + 100_000, journeymen: 2, journeymanCost: 50_000 });
    t.players[0].missNextGame = true;
    expect(gameCtv(t, SEVENS).journeymen).toBe(3);
    expect(journeymenNeeded(humans(), SEVENS)).toBe(0);
    expect(journeymenNeeded(humans(), CLASSIC)).toBe(4);
  });

  it('Low Cost Linemen Journeymen count 0', () => {
    const t = team('snotling', Array(7).fill('Snotling'));
    t.players = t.players.slice(0, 5);
    expect(gameCtv(t, SEVENS)).toMatchObject({ journeymen: 2, journeymanCost: 0 });
  });
});

describe('petty cash', () => {
  const ctx = (home: Team, away: Team): Ctx => ({ home, away, rules: SEVENS });

  it('follows the League Play example: the higher team spends first, the lower gets the gap plus that', () => {
    const rich = humans(); rich.treasury = 200_000;
    const poor = linemen('human', 7, 'Poor'); poor.treasury = 80_000;
    const c = ctx(rich, poor);
    const gap = gameCtv(rich, SEVENS).ctv - gameCtv(poor, SEVENS).ctv;
    let gn = emptyGameNight();
    let b = budgets(gn, c);
    expect(b.home).toMatchObject({ higher: 'home', pettyCash: 0, treasuryMax: 200_000 });
    expect(b.away).toMatchObject({ pettyCash: gap, treasuryMax: 50_000 });
    // the richer team buys a 50k Keg from its Treasury
    gn = applyGameNight(gn, { type: 'buy', side: 'home', buys: { kegs: 1 } }, c, both);
    b = budgets(gn, c);
    expect(b.home).toMatchObject({ cost: 50_000, fromTreasury: 50_000 });
    expect(b.away.pettyCash).toBe(gap + 50_000);
    // the poorer team may spend all its petty cash and 50k more, not a penny over
    gn = applyGameNight(gn, { type: 'buy', side: 'away', buys: { training: 1, coaches: 1, prayers: 2 } }, c, both); // 125 + 15 + 10 = 150k
    const petty = gap + 50_000;
    expect(budgets(gn, c).away).toMatchObject({ cost: 150_000, fromPetty: Math.min(150_000, petty), fromTreasury: 150_000 - Math.min(150_000, petty) });
    expect(() => applyGameNight(gn, { type: 'buy', side: 'away', buys: { training: 2 } }, c, both)).toThrow(`only ${(petty + 50_000) / 1000}k is available`);
  });

  it('with equal CTVs neither team may spend its Treasury', () => {
    const a = humans(); const b2 = humans(); a.treasury = b2.treasury = 300_000;
    const c = ctx(a, b2);
    expect(budgets(emptyGameNight(), c).home).toMatchObject({ higher: null, pettyCash: 0, treasuryMax: 0 });
    expect(() => applyGameNight(emptyGameNight(), { type: 'buy', side: 'home', buys: { prayers: 1 } }, c, both)).toThrow(/CTVs are equal/);
  });

  it('checks limits and who may buy what', () => {
    const rich = humans(); rich.treasury = 1_000_000;
    const c = ctx(rich, linemen('human', 7));
    const buy = (buys: Record<string, number>) => () => applyGameNight(emptyGameNight(), { type: 'buy', side: 'home', buys }, c, both);
    expect(buy({ prayers: 3 })).toThrow(/at most 2 × Prayers/);
    expect(buy({ mortuary: 1 })).toThrow(/Masters of Undeath/);
    expect(buy({ wizard: 1 })).toThrow(/unknown inducement/);
    expect(buy({ training: 6 })).not.toThrow();
    const errs = budgetErrors({ ...emptyGameNight(), home: { buys: { prayers: 1.5 } } }, c);
    expect(errs.join()).toMatch(/invalid number/);
    expect(budgetErrors({ ...emptyGameNight(), home: { buys: {}, other: 3_000 } }, c).join()).toMatch(/5,000s/);
  });

  it('11s games use the BB2025 list, with Star Players and Mercenaries as a gold amount', () => {
    const rich = humans(); rich.treasury = 400_000;
    const c: Ctx = { home: rich, away: linemen('human', 7), rules: CLASSIC };
    expect(() => applyGameNight(emptyGameNight(), { type: 'buy', side: 'home', buys: { measures: 1 } }, c, both)).toThrow(/unknown inducement/);
    expect(() => applyGameNight(emptyGameNight(), { type: 'buy', side: 'home', buys: { bribes: 4 } }, c, both)).toThrow(/at most 3/);
    expect(() => applyGameNight(emptyGameNight(), { type: 'buy', side: 'home', buys: { rookies: 1 } }, c, both)).toThrow(/Low Cost Linemen/);
    let gn = applyGameNight(emptyGameNight(), { type: 'buy', side: 'home', buys: { prayers: 3, mascot: 1 }, other: 60_000 }, c, both);
    expect(budgets(gn, c).home.fromTreasury).toBe(3 * 25_000 + 25_000 + 60_000);
    // the D16 table, re-rolling repeats
    gn = applyGameNight(gn, { type: 'ready', side: 'home' }, c, { ...both, rng: dice(16, 16, 16, 9, 1) });
    expect(gn.home.prayers).toEqual([16, 9, 1]);
    expect(PRAYERS_CORE.map((r) => r.roll)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(lookup(prayersTable(CLASSIC), 16).name).toBe('Intensive Training');
    expect(inducementMax(CORE_INDUCEMENTS.find((i) => i.id === 'bribes')!, 'goblin', CLASSIC)).toBe(6);
    expect(CORE_INDUCEMENTS.find((i) => i.id === 'bribes')!.cost('goblin')).toBe(50_000);
  });
});

describe('the pre-game sequence', () => {
  const rich = humans(); rich.treasury = 200_000;
  const poor = linemen('human', 7, 'Poor'); poor.treasury = 100_000; poor.dedicatedFans = 3;
  const c: Ctx = { home: rich, away: poor, rules: SEVENS };
  const run = (gn: GameNight, a: GameNightAction, opts: Partial<{ may: (s: 'home' | 'away') => boolean; admin: boolean; rng: () => number }> = {}) =>
    applyGameNight(gn, a, c, { ...both, ...opts });

  it('rolls the weather once; a Changing Weather kick-off rolls it again', () => {
    let gn = emptyGameNight();
    expect(() => run(gn, { type: 'kickoff' })).toThrow(/weather first/);
    gn = run(gn, { type: 'weather' }, { rng: dice(6, 1, 1) });
    expect(gn.weather).toEqual({ dice: [1, 1], total: 2 });
    expect(() => run(gn, { type: 'weather' })).toThrow(/already been rolled/);
    gn = run(gn, { type: 'kickoff' }, { rng: dice(6, 3, 5, 6, 6) }); // 8 = Changing Weather, then 12 = Blizzard
    expect(gn.kickoffs[0]).toMatchObject({ total: 8, weather: { total: 12 } });
    expect(gn.weather!.total).toBe(12);
    gn = run(gn, { type: 'kickoff' }, { rng: dice(6, 6, 6) });
    expect(gn.kickoffs).toHaveLength(2);
    expect(gn.weather!.total).toBe(12);
  });

  it('rolls each Fan Factor once, for your own team only', () => {
    let gn = emptyGameNight();
    expect(() => run(gn, { type: 'fans', side: 'away' }, { may: (s) => s === 'home' })).toThrow(/other coach/);
    expect(() => run(gn, { type: 'fans' } as unknown as GameNightAction)).toThrow(/Pick a side/);
    gn = run(gn, { type: 'fans', side: 'away' }, { rng: dice(3, 2) });
    expect(gn.away).toMatchObject({ fansRoll: 2, fanFactor: 5 });
    expect(() => run(gn, { type: 'fans', side: 'away' })).toThrow(/already/);
  });

  it('the lower team waits for the higher, then both lock in and roll', () => {
    let gn = emptyGameNight();
    gn = run(gn, { type: 'buy', side: 'away', buys: { prayers: 2, measures: 1 } });
    expect(() => run(gn, { type: 'ready', side: 'away' })).toThrow(/higher CTV buys its inducements first/);
    gn = run(gn, { type: 'buy', side: 'home', buys: { prayers: 1 } });
    gn = run(gn, { type: 'ready', side: 'home' }, { rng: dice(8, 7) });
    expect(gn.home).toMatchObject({ ready: true, prayers: [7], measures: [] });
    expect(() => run(gn, { type: 'buy', side: 'home', buys: {} })).toThrow(/locked in/);
    expect(() => run(gn, { type: 'ready', side: 'home' })).toThrow(/Already/);
    // a buy with nothing in it clears the list; an over-budget list cannot be locked in
    expect(run(gn, { type: 'buy', side: 'away', buys: {} }).away.buys).toEqual({});
    expect(() => run({ ...gn, away: { buys: { training: 6 } } }, { type: 'ready', side: 'away' })).toThrow(/available/);
    gn = run(gn, { type: 'ready', side: 'away' }, { rng: dice(8, 1, 1, 4, 2) });
    expect(gn.away).toMatchObject({ ready: true, prayers: [1, 4], measures: [2] });
  });

  it('the higher team cannot change its spend after the lower team locked in', () => {
    let gn = emptyGameNight();
    gn = { ...gn, away: { buys: {}, ready: true } };
    expect(() => run(gn, { type: 'buy', side: 'home', buys: { kegs: 1 } })).toThrow(/already locked in/);
  });

  it('only the commissioner starts again', () => {
    const gn = run(emptyGameNight(), { type: 'weather' });
    expect(() => run(gn, { type: 'reset' })).toThrow(/commissioner/);
    expect(run(gn, { type: 'reset' }, { admin: true })).toEqual(emptyGameNight());
    expect(() => run(gn, { type: 'nonsense' } as unknown as GameNightAction)).toThrow(/Unknown/);
  });

  it('reads a stored record, tolerating junk', () => {
    expect(parseGameNight(null)).toEqual(emptyGameNight());
    expect(parseGameNight('{nope')).toEqual(emptyGameNight());
    expect(parseGameNight('{"kickoffs":[]}')).toEqual(emptyGameNight());
    expect(parseGameNight('{"home":{"fanFactor":3}}')).toEqual({ weather: undefined, kickoffs: [], home: { buys: {}, fanFactor: 3 }, away: { buys: {} } });
  });
});

describe('game night through the site', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1234'); // commissioner (first to register)
  const bob = new Coach(srv, 'Bob', '5678');
  const cat = new Coach(srv, 'Cat', '9999');
  let rich = 0, poor = 0, match = 0;
  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob, cat]) await c.register();
    rich = (await bob.ok('POST', '/teams', teamBody('Rich', 'human', HYBRID, [position('human', 'Blitzer'), position('human', 'Blitzer'), ...times(5, lineman('human'))], { rerolls: 0 }))).id;
    poor = (await cat.ok('POST', '/teams', teamBody('Poor', 'human', HYBRID, times(7, lineman('human')), { rerolls: 0 }))).id;
    match = (await bob.ok('POST', '/matches', { homeTeamId: rich, awayTeamId: poor })).id;
  });
  afterAll(() => srv.dispose());

  it('shows the budgets on the match page', async () => {
    const m = await bob.ok('GET', `/matches/${match}`);
    expect(m.mySides).toEqual({ home: true, away: false });
    expect(m.gameNight).toEqual(emptyGameNight());
    expect(m.gameBudgets.home.higher).toBe('home');
    expect(m.gameBudgets.away.pettyCash).toBe(m.homeValue.ctv - m.awayValue.ctv);
  });

  it('lets each coach act for their own team only', async () => {
    refused(await bob.post(`/matches/${match}/gamenight`, { type: 'fans', side: 'away' }), 400, 'other coach');
    refused(await new Coach(srv, 'x', '0').post(`/matches/${match}/gamenight`, { type: 'weather' }), 401);
    refused(await bob.post('/matches/999/gamenight', { type: 'weather' }), 404);
    const dan = new Coach(srv, 'Dan', '4321'); await dan.register();
    refused(await dan.post(`/matches/${match}/gamenight`, { type: 'weather' }), 403, 'two coaches');
    refused(await bob.post(`/matches/${match}/gamenight`, { type: 'reset' }), 400, 'commissioner');
    const w = await cat.ok('POST', `/matches/${match}/gamenight`, { type: 'weather' });
    expect(w.gameNight.weather.total).toBeGreaterThanOrEqual(2);
    refused(await bob.post(`/matches/${match}/gamenight`, { type: 'weather' }), 400, 'already');
    await ana.ok('POST', `/matches/${match}/gamenight`, { type: 'reset' });
    expect((await bob.ok('GET', `/matches/${match}`)).gameNight.weather).toBeUndefined();
  });

  it('takes the Treasury spent on inducements off when the result is applied', async () => {
    const before = (await bob.team(rich)).team.treasury;
    await bob.ok('POST', `/matches/${match}/gamenight`, { type: 'buy', side: 'home', buys: { kegs: 1 } });
    await bob.ok('POST', `/matches/${match}/gamenight`, { type: 'ready', side: 'home' });
    const m = await cat.ok('GET', `/matches/${match}`);
    expect(m.gameBudgets.home.fromTreasury).toBe(50_000);
    expect(m.gameNight.home.ready).toBe(true);
    // Too much is refused
    refused(await bob.post(`/matches/${match}/report`, { report: report({ home: { inducementSpend: before + 5_000 } }) }), 400, 'cannot spend');
    refused(await bob.post(`/matches/${match}/report`, { report: report({ home: { inducementSpend: -5 } }) }), 400, 'invalid Treasury');
    await bob.ok('POST', `/matches/${match}/report`, { report: report({ home: { inducementSpend: 50_000, mistakesRoll: 6, mistakesLoss: 0 } }) });
    refused(await bob.post(`/matches/${match}/gamenight`, { type: 'kickoff' }), 400, 'before the result');
    await cat.ok('POST', `/matches/${match}/confirm`);
    const t = await bob.team(rich);
    // 8 fans / 2 + 0 TD + 1 = 5 × 10k winnings, less the 50k keg
    expect(t.team.treasury).toBe(before - 50_000 + 50_000);
    expect(t.log[0].text).toMatch(/Spent 50k from the Treasury on inducements/);
  });
});

describe('every inducement against every team type', () => {
  const rules = (id: string) => getRoster(id)?.specialRules ?? [];
  const hasRule = (id: string, prefix: string) => rules(id).some((r) => r.startsWith(prefix));
  it('prices, allows and notes each inducement by the team\'s special rules', () => {
    const seen = new Set<string>();
    for (const list of [SEVENS_INDUCEMENTS, CORE_INDUCEMENTS]) {
      for (const r of ROSTERS) {
        for (const i of list) {
          const cost = i.cost(r.id);
          const blocked = i.blocked(r.id);
          const note = i.note?.(r.id) ?? null;
          expect(cost).toBeGreaterThan(0);
          if (i.id === 'apothecary') expect(blocked === null).toBe(!!r.apothecary);
          if (i.id === 'mortuary') expect(blocked === null).toBe(hasRule(r.id, 'Masters of Undeath'));
          if (i.id === 'rookies') expect(blocked === null).toBe(hasRule(r.id, 'Low Cost Linemen'));
          if (i.id === 'plague') expect(blocked === null).toBe(hasRule(r.id, 'Favoured of Nurgle') || hasRule(r.id, 'Favoured of... (choose'));
          if (i.id === 'chef') expect(cost).toBe(r.id === 'halfling' ? 100_000 : 300_000);
          if (i.id === 'bribes' || i.id === 'referee') expect(note !== null).toBe(hasRule(r.id, 'Bribery and Corruption'));
          if (blocked === null) seen.add(`${i.id}:ok`); else seen.add(`${i.id}:blocked`);
          if (note) seen.add(`${i.id}:note`);
        }
      }
    }
    // the league's team types reach both answers for the restricted ones
    for (const id of ['apothecary', 'mortuary', 'plague']) expect([...seen]).toEqual(expect.arrayContaining([`${id}:ok`, `${id}:blocked`]));
    expect([...seen]).toEqual(expect.arrayContaining(['chef:note', 'bribes:note', 'plague:note']));
  });
});
