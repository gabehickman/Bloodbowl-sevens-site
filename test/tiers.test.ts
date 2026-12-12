/**
 * The league's tier lists (Sevens and Elevens), and competitions that take only some tiers or
 * limit Team Value, overall and per tier.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_TIER_LISTS, allowedTiersText, capFor, cleanTierLists, entryRefusal, officialTier, setTierLists,
  tierFormat, tierGroups, tierName, tierOf, type EntryLimits,
} from '../src/shared/tiers.ts';
import { cleanSettings } from '../src/shared/competition.ts';
import { competitionEntryProblems } from '../src/shared/rulesetCheck.ts';
import { PRESETS } from '../src/shared/ruleset.ts';
import { Coach, HYBRID, lineman, refused, teamBody, TestServer, times } from './helpers.ts';

const limits = (l: Partial<EntryLimits> = {}): EntryLimits => ({ allowedRosters: [], maxTeamValue: 0, minTeamValue: 0, allowedTiers: [], tierMaxTeamValue: {}, ...l });
const SEVENS = { playersOnPitch: 7 };
const ELEVENS = { playersOnPitch: 11 };

describe('tier lists', () => {
  it('start as the official lists and take the commissioner\'s changes', () => {
    const lists = DEFAULT_TIER_LISTS();
    expect(tierFormat(SEVENS)).toBe('sevens');
    expect(tierFormat(ELEVENS)).toBe('elevens');
    expect(tierOf('sevens', 'human', lists)).toBe(1);
    expect(tierOf('elevens', 'human', lists)).toBe(2);
    expect(tierOf('sevens', 'night-goblin', lists)).toBeNull();
    expect(officialTier('sevens', 'custom-3')).toBeNull();
    lists.sevens.of.orc = 1;
    lists.sevens.of.human = null;
    expect(tierOf('sevens', 'orc', lists)).toBe(1);
    expect(tierOf('sevens', 'human', lists)).toBeNull();
    expect(tierName('sevens', null, lists)).toBe('No tier');
    // removing a tier leaves its team types with none
    lists.sevens.names = ['Top', 'Middle', 'Bottom'];
    expect(tierOf('sevens', 'goblin', lists)).toBeNull();
    const groups = tierGroups('sevens', lists);
    expect(groups.map((g) => g.name)).toEqual(['Top', 'Middle', 'Bottom', 'No tier']);
    expect(groups[0].rosterIds).toContain('orc');
    expect(groups[3].rosterIds).toEqual(expect.arrayContaining(['goblin', 'human', 'night-goblin']));
    expect(tierName('sevens', 9, lists)).toBe('Tier 9');
    expect(allowedTiersText('sevens', [0, 2, 1], lists)).toBe('Top, Middle, No tier');
  });

  it('cleans what is stored', () => {
    expect(cleanTierLists(null)).toEqual(DEFAULT_TIER_LISTS());
    const c = cleanTierLists({
      sevens: { names: ['  Elite ', '', 7, ...Array(9).fill('x')], of: { orc: 2, human: null, 'BAD ID': 1, dwarf: 99, elf: 1.5, goblin: '3' } },
      elevens: { names: [] },
    });
    expect(c.sevens.names).toHaveLength(8);
    expect(c.sevens.names.slice(0, 3)).toEqual(['Elite', 'Tier 2', 'Tier 3']);
    expect(c.sevens.of).toEqual({ orc: 2, human: null });
    expect(c.elevens.names).toEqual(['Tier 1', 'Tier 2', 'Tier 3', 'Tier 4']);
  });

  it('says why a team may not enter', () => {
    const lists = DEFAULT_TIER_LISTS();
    expect(entryRefusal(limits(), SEVENS, 'orc', 900_000, lists)).toBeNull();
    expect(entryRefusal(limits({ allowedRosters: ['human'] }), SEVENS, 'orc', 0, lists)).toMatch(/not allowed/);
    expect(entryRefusal(limits({ allowedTiers: [1] }), SEVENS, 'orc', 0, lists)).toBe('Orc is Tier 2 on the league\'s Sevens tier list; this competition takes Tier 1 only.');
    expect(entryRefusal(limits({ allowedTiers: [1] }), SEVENS, 'night-goblin', 0, lists)).toMatch(/is not on the league's Sevens tier list/);
    expect(entryRefusal(limits({ allowedTiers: [0] }), SEVENS, 'night-goblin', 0, lists)).toBeNull();
    // the Elevens list is used for eleven-a-side rulesets: Human is tier 2 there
    expect(entryRefusal(limits({ allowedTiers: [1] }), ELEVENS, 'human', 0, lists)).toMatch(/Tier 2 on the league's Elevens/);
    expect(entryRefusal(limits({ minTeamValue: 400_000 }), SEVENS, 'orc', 350_000, lists)).toBe('Team Value 350k is below this competition\'s minimum of 400k.');
    expect(entryRefusal(limits({ maxTeamValue: 300_000 }), SEVENS, 'orc', 350_000, lists)).toBe('Team Value 350k exceeds the cap of 300k.');
    const tiered = limits({ maxTeamValue: 300_000, tierMaxTeamValue: { 2: 400_000 } });
    expect(entryRefusal(tiered, SEVENS, 'orc', 350_000, lists)).toBeNull();
    expect(entryRefusal(tiered, SEVENS, 'orc', 450_000, lists)).toBe('Team Value 450k exceeds the 400k cap for Tier 2 teams.');
    expect(entryRefusal(tiered, SEVENS, 'human', 350_000, lists)).toMatch(/cap of 300k/);
    expect(capFor(tiered, null)).toBe(300_000);
  });

  it('refuses competition limits no team can meet', () => {
    const rules = { ...PRESETS['sevens-spp'], playersOnPitch: 7 };
    const lists = DEFAULT_TIER_LISTS();
    expect(competitionEntryProblems(rules, limits({ allowedTiers: [1] }), lists)).toEqual([]);
    expect(competitionEntryProblems(rules, limits({ allowedRosters: ['orc'], allowedTiers: [1] }), lists)[0]).toMatch(/No team type it allows is in Tier 1/);
    expect(competitionEntryProblems(rules, limits({ minTeamValue: 500_000, maxTeamValue: 400_000 }), lists)[0]).toMatch(/minimum Team Value \(500k\) is above a Team Value cap \(400k\)/);
    expect(competitionEntryProblems(rules, limits({ maxTeamValue: 50_000, tierMaxTeamValue: { 4: 60_000 } }), lists)[0]).toMatch(/Every team type it allows costs more/);
    expect(competitionEntryProblems(rules, limits({ maxTeamValue: 100_000, tierMaxTeamValue: { 4: 600_000 } }), lists)).toEqual([]);
  });

  it('keeps competition limits tidy', () => {
    const s = cleanSettings({ minTeamValue: 300_000, allowedTiers: [3, 1, 1, 0, 9, 'x', 2.5], tierMaxTeamValue: { 1: 900_000, 2: 0, 9: 5, x: 1, 3: -1, 4: 'a' } });
    expect(s.minTeamValue).toBe(300_000);
    expect(s.allowedTiers).toEqual([0, 1, 3]);
    expect(s.tierMaxTeamValue).toEqual({ 1: 900_000 });
    expect(cleanSettings({}).allowedTiers).toEqual([]);
    expect(cleanSettings({ tierMaxTeamValue: 'no' }).tierMaxTeamValue).toEqual({});
  });
});

describe('tier lists and entry limits through the server', () => {
  const srv = new TestServer();
  beforeAll(() => srv.start());
  afterAll(() => { srv.dispose(); setTierLists(DEFAULT_TIER_LISTS()); });
  const boss = new Coach(srv, 'Boss', '1234');
  const kim = new Coach(srv, 'Kim', '2222');
  let orcs = 0;
  let humans = 0;

  it('lets only the commissioner change the lists', async () => {
    await boss.register();
    await kim.register();
    const lists = await kim.ok('GET', '/tiers');
    expect(lists).toEqual(DEFAULT_TIER_LISTS());
    refused(await kim.put('/tiers', { lists }), 403);
    orcs = (await kim.ok('POST', '/teams', teamBody('Kim Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    humans = (await kim.ok('POST', '/teams', teamBody('Kim Humans', 'human', HYBRID, times(7, lineman('human'))))).id;
  });

  it('takes only the tiers a competition allows, and its Team Value limits', async () => {
    const top = (await boss.ok('POST', '/competitions', { name: 'Top Tier Cup', format: 'league', rulesetId: HYBRID, settings: { allowedTiers: [1], maxTeamsPerCoach: 0 } })).id;
    refused(await kim.post(`/competitions/${top}/join`, { teamId: orcs }), 400, 'Orc is Tier 2 on the league\'s Sevens tier list');
    await kim.ok('POST', `/competitions/${top}/join`, { teamId: humans });
    refused(await boss.post('/competitions', { name: 'Nobody', format: 'league', rulesetId: HYBRID, settings: { allowedRosters: ['orc'], allowedTiers: [1] } }), 400, 'No team type it allows');

    const tv = (await kim.team(orcs)).value.tv as number;
    const rich = (await boss.ok('POST', '/competitions', { name: 'Big Spenders', format: 'league', rulesetId: HYBRID, settings: { minTeamValue: tv + 10_000 } })).id;
    refused(await kim.post(`/competitions/${rich}/join`, { teamId: orcs }), 400, 'below this competition\'s minimum');
    const capped = (await boss.ok('POST', '/competitions', { name: 'Tiered Caps', format: 'league', rulesetId: HYBRID, settings: { maxTeamValue: tv - 10_000, tierMaxTeamValue: { 2: tv }, maxTeamsPerCoach: 0 } })).id;
    await kim.ok('POST', `/competitions/${capped}/join`, { teamId: orcs }); // Tier 2 gets the higher cap
    refused(await kim.post(`/competitions/${capped}/join`, { teamId: humans }), 400, 'exceeds the cap');
    // the limits are part of the settings and come back on the competition
    const c = await kim.ok('GET', `/competitions/${capped}`);
    expect(c.settings.tierMaxTeamValue).toEqual({ 2: tv });
    // a change that leaves nobody able to enter is refused; one that still works is saved
    refused(await boss.put(`/competitions/${rich}`, { settings: { ...c.settings, minTeamValue: 900_000, maxTeamValue: 500_000, tierMaxTeamValue: {} } }), 400, 'minimum Team Value');
    await boss.ok('PUT', `/competitions/${rich}`, { settings: { ...c.settings, minTeamValue: 0, allowedTiers: [2, 3] } });
  });

  it('moves a team type between tiers, and warns about competitions nobody could enter', async () => {
    const lists = await boss.ok('GET', '/tiers');
    lists.sevens.of.orc = 1;
    lists.sevens.of.human = 3;
    lists.sevens.names[0] = 'Elite';
    const res = await boss.ok('PUT', '/tiers', { lists });
    expect(res.lists.sevens.of).toEqual({ orc: 1, human: 3 });
    expect(res.warnings).toEqual([]);
    expect(tierOf('sevens', 'orc')).toBe(1);
    expect((await kim.ok('GET', '/tiers')).sevens.names[0]).toBe('Elite');
    // the Top Tier Cup now takes Orcs
    const top = (await kim.ok('GET', '/competitions')).find((c: any) => c.name === 'Top Tier Cup').id;
    await kim.ok('POST', `/competitions/${top}/join`, { teamId: orcs });
    // emptying tier 1 leaves the Top Tier Cup with no team type it could take
    const emptied = { ...res.lists, sevens: { names: res.lists.sevens.names, of: Object.fromEntries(['orc', 'amazon', 'chaos-dwarf', 'dark-elf', 'elven-union', 'high-elf', 'human', 'necromantic-horror', 'norse', 'old-world-alliance', 'skaven', 'wood-elf'].map((id) => [id, 2])) } };
    const after = await boss.ok('PUT', '/tiers', { lists: emptied });
    expect(after.warnings.join(' ')).toContain('Top Tier Cup: No team type it allows is in Elite');
    await boss.ok('PUT', '/tiers', { lists: DEFAULT_TIER_LISTS() });
  });
});
