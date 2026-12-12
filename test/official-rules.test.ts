/**
 * Rules corrected after checking the site against the official sources in December 2026
 * (BB2025 rulebook league pages, Spike! Journal 22 for Sevens, and the November 2026 Designer's
 * Commentary). Each test names the rule it guards. Dice are fixed so every case is exact.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getRoster } from '../src/shared/rules.ts';
import {
  applyTeamAction, buildNewTeam, offseasonRollsDue, playerProfile, redraftBreakdown, rehireCost, teamValue,
  type NewTeamRequest, type TeamAction,
} from '../src/shared/engine.ts';
import { applyMatch, computeWinnings, finalScore, mvpAllowance, validateReport, type MatchReport } from '../src/shared/postgame.ts';
import { PRESETS, type Ruleset } from '../src/shared/ruleset.ts';
import { LASTING_INJURIES } from '../src/shared/config.ts';
import { openDb } from '../src/server/db.ts';
import type { Team } from '../src/shared/types.ts';

const OFFICIAL: Ruleset = { ...PRESETS['sevens-official'], id: 1 };
const HYBRID: Ruleset = { ...PRESETS['sevens-spp'], id: 2 };
const CLASSIC: Ruleset = { ...PRESETS['classic-bb2025'], id: 3 };

const pid = (roster: string, name: string) => getRoster(roster)!.positions.find((p) => p.name.toLowerCase().includes(name.toLowerCase()))!.id;
const request = (roster: string, names: string[], over: Partial<NewTeamRequest> = {}): NewTeamRequest => ({
  name: 'Test Team', rosterId: roster, players: names.map((n) => ({ positionId: pid(roster, n) })),
  veteranIndex: names.findIndex((n) => /lineman|gnoblar/i.test(n)), rerolls: 0, apothecary: false,
  assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1, ...over,
});
const humans = (rules: Ruleset = HYBRID) => buildNewTeam(request('human', ['Blitzer', 'Thrower', 'Catcher', 'Lineman', 'Lineman', 'Lineman', 'Lineman']), rules);
const orcs = (rules: Ruleset = HYBRID) => buildNewTeam(request('orc', ['Orc Blitzer', 'Orc Lineman', 'Orc Lineman', 'Orc Lineman', 'Orc Lineman', 'Orc Lineman', 'Orc Lineman']), rules);
const act = (t: Team, a: TeamAction, rules: Ruleset, rng?: () => number) => applyTeamAction(t, a, rules, rng);
/** Dice that land on the given face of a D6 every time. */
const d6 = (...faces: number[]) => { let i = 0; return () => (faces[i++ % faces.length] - 0.5) / 6; };
const base = (over: Partial<MatchReport> = {}): MatchReport => ({ fanAttendance: 6, home: { players: {} }, away: { players: {} }, ...over });

describe('presets match the official numbers', () => {
  it('Sevens: Dedicated Fans can be raised once at the draft for 20k, and Expensive Mistakes applies', () => {
    const t = buildNewTeam(request('human', ['Blitzer', 'Lineman', 'Lineman', 'Lineman', 'Lineman', 'Lineman', 'Lineman'], { dedicatedFans: 2 }), OFFICIAL);
    expect(t.dedicatedFans).toBe(2);
    expect(600_000 - t.treasury).toBe(85_000 + 6 * 50_000 + 20_000);
    expect(() => buildNewTeam(request('human', ['Lineman', 'Lineman', 'Lineman', 'Lineman', 'Lineman', 'Lineman', 'Lineman'], { dedicatedFans: 3 }), OFFICIAL)).toThrow();
    expect(OFFICIAL.expensiveMistakes).toBe(true);
  });

  it('Classic 11s: at most 6 cheerleaders, Dedicated Fans up to 3 at 5k each', () => {
    expect([CLASSIC.maxCheerleaders, CLASSIC.dedicatedFansMaxAtCreation, CLASSIC.dedicatedFansCost]).toEqual([6, 3, 5_000]);
  });

  it('Lasting Injury names follow the rulebook table', () => {
    expect(LASTING_INJURIES.map((l) => l.label)).toEqual([
      'Head Injury (-1 AV)', 'Smashed Knee (-1 MA)', 'Broken Arm (-1 PA)', 'Dislocated Hip (-1 AG)', 'Broken Shoulder (-1 ST)',
    ]);
  });

  it('Bretonnian knights carry the December 2026 costs', () => {
    const b = getRoster('bretonnian')!;
    expect(b.positions.find((p) => p.name === 'Grail Knight')!.cost).toBe(100_000);
    expect(b.positions.find((p) => /Knight Catcher/.test(p.name))!.cost).toBe(90_000);
  });
});

describe('team building and value', () => {
  it('the Sevens Veteran plays with 1 less MA', () => {
    const t = humans(OFFICIAL);
    const vet = t.players.find((p) => p.id === t.veteranId)!;
    const other = t.players.find((p) => p.id !== t.veteranId && p.positionId === vet.positionId)!;
    expect(playerProfile(t, vet).ma).toBe(playerProfile(t, other).ma - 1);
    expect(playerProfile(t, vet).delta.MA).toBe(-1);
  });

  it('Low Cost Linemen count as 0 in Current Team Value, but not in Team Value', () => {
    const t = buildNewTeam(request('ogre', ['Ogre Blocker', 'Gnoblar', 'Gnoblar', 'Gnoblar', 'Gnoblar', 'Gnoblar', 'Gnoblar']), OFFICIAL);
    const v = teamValue(t, OFFICIAL);
    expect(v.tv - v.ctv).toBe(6 * 15_000);
  });
});

describe('post-game sequence', () => {
  it("Brawlin' Brutes earn 2 SPP a touchdown and 3 a casualty", () => {
    const home = orcs();
    const away = humans();
    const r = applyMatch(home, away, base({
      home: { players: { [home.players[0].id]: { td: 1, cas: 1 } } },
      away: { players: { [away.players[0].id]: { td: 1, cas: 1 } } },
    }), HYBRID, 1);
    expect(r.home.players[0].sppEarned).toBe(2 + 3);
    expect(r.away.players[0].sppEarned).toBe(3 + 2);
  });

  it('a Lasting Injury that cannot lower the characteristic any further counts as Seriously Hurt', () => {
    const home = humans();
    const thrower = home.players[1];
    thrower.injuries.push({ kind: 'stat', stat: 'ST', label: 'Broken Shoulder (-1 ST)' }, { kind: 'stat', stat: 'ST', label: 'Broken Shoulder (-1 ST)' });
    expect(playerProfile(home, thrower).st).toBe(1);
    const r = applyMatch(home, humans(), base({ home: { players: { [thrower.id]: { injury: 'li-ST' } } } }), HYBRID, 1);
    const after = r.home.players[1];
    expect(after.injuries).toHaveLength(2);
    expect(after.missNextGame).toBe(true);
    expect(r.homeLog.join(' ')).toMatch(/cannot lower ST any further/);
  });

  it('Sevens: every player not removed as a Casualty may gain the skill, including those who sat out', () => {
    const home = humans(OFFICIAL);
    home.players[6].missNextGame = true; // serving a Seriously Hurt from last game
    const r = applyMatch(home, humans(OFFICIAL), base({
      home: { players: { [home.players[0].id]: { injury: 'sh' }, [home.players[5].id]: { played: false } } },
    }), OFFICIAL, 1);
    const eligible = r.home.sevensTokens![0].eligible;
    expect(eligible).not.toContain(home.players[0].id);
    expect(eligible).toContain(home.players[5].id);
    expect(eligible).toContain(home.players[6].id);
  });
});

describe('conceding a match', () => {
  const conceded = (over: Partial<MatchReport> = {}) => base({ conceded: 'home', ...over });

  it('the opponent wins 2-0 unless it had already scored more', () => {
    expect(finalScore(conceded())).toEqual([0, 2]);
    const home = humans();
    const away = humans();
    const one = (n: number) => ({ players: { [away.players[0].id]: { td: n } } });
    expect(finalScore(conceded({ away: one(1) }))).toEqual([0, 2]);
    expect(finalScore(conceded({ away: one(3) }))).toEqual([0, 3]);
    expect(applyMatch(home, away, conceded(), HYBRID, 1)).toMatchObject({ score: [0, 2], winner: 'away' });
  });

  it('the conceding team names no MVP; its opponent may name two', () => {
    const home = humans();
    const away = humans();
    expect([mvpAllowance(conceded(), 'home'), mvpAllowance(conceded(), 'away')]).toEqual([0, 2]);
    const two = conceded({ away: { players: { [away.players[0].id]: { mvp: true }, [away.players[1].id]: { mvp: true } } } });
    expect(validateReport(home, away, two, HYBRID)).toEqual([]);
    const homeMvp = conceded({ home: { players: { [home.players[0].id]: { mvp: true } } } });
    expect(validateReport(home, away, homeMvp, HYBRID).join(' ')).toMatch(/names no MVP/);
    // a normal game still allows one each
    expect(validateReport(home, away, base({ away: two.away }), HYBRID).join(' ')).toMatch(/only 1 MVP/);
  });

  it('the conceding team loses its SPP and D3 Dedicated Fans, and gets no winnings', () => {
    const home = humans();
    home.dedicatedFans = 3;
    const away = humans();
    const r = applyMatch(home, away, conceded({ home: { players: { [home.players[0].id]: { td: 1 } }, fansRoll: 2, mistakesRoll: 6, mistakesLoss: 0 } }), HYBRID, 1);
    expect(r.home.players[0].sppEarned).toBe(0);
    expect(r.home.players[0].career.td).toBe(1); // the touchdown still happened
    expect(r.home.dedicatedFans).toBe(1);
    expect(r.home.treasury).toBe(home.treasury);
    expect(r.homeLog.join(' ')).toMatch(/SPP earned in this game are lost/);
    // a D3, not a D6
    expect(validateReport(home, away, conceded({ home: { players: {}, fansRoll: 4 } }), HYBRID).join(' ')).toMatch(/1–3/);
  });

  it('players with 3+ advancements roll to quit: 1-3 they leave', () => {
    const home = humans();
    for (const p of home.players.slice(0, 2)) {
      p.advancements = ['Block', 'Dodge', 'Tackle'].map((skill) => ({ kind: 'skill' as const, skill, category: 'G', source: 'primary' as const, method: 'chosen' as const, spp: 6, value: 20_000 }));
    }
    const [a, b] = home.players;
    const r = applyMatch(home, humans(), conceded({ home: { players: {}, fansRoll: 1, quitRolls: { [a.id]: 3, [b.id]: 4 } } }), HYBRID, 1);
    expect(r.home.players[0].status).toBe('retired');
    expect(r.home.players[1].status).toBe('active');
    // rolled for you when not entered
    const auto = applyMatch(home, humans(), conceded({ home: { players: {}, fansRoll: 1 } }), HYBRID, 1, d6(1));
    expect(auto.home.players.slice(0, 2).map((p) => p.status)).toEqual(['retired', 'retired']);
  });

  it('conceding "without penalty" is a 2-0 loss and nothing else', () => {
    const home = humans();
    home.dedicatedFans = 3;
    const away = humans();
    const rep = conceded({ concededWithoutPenalty: true, home: { players: { [home.players[0].id]: { td: 1, mvp: true } }, fansRoll: 6 } });
    expect(computeWinnings(rep, 'home', HYBRID)).toBe((3 + 1 + 1) * 10_000);
    const r = applyMatch(home, away, rep, HYBRID, 1);
    expect(r.score).toEqual([0, 2]);
    expect(r.home.players[0].sppEarned).toBe(3 + 4);
    expect(r.home.dedicatedFans).toBe(3); // a loss roll of 6 keeps the fans
  });
});

describe('between games', () => {
  it('a random Primary skill is rolled twice and the coach keeps one', () => {
    let t = humans();
    t.players[0].sppEarned = 50;
    // a position with two Primary categories must say which one to roll in
    expect(() => act(t, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'random' }, HYBRID)).toThrow(/Choose the Primary category/);
    expect(() => act(t, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'random', category: 'P' }, HYBRID)).toThrow(/not a Primary category/);
    const first = act(t, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'random', category: 'S' }, HYBRID, d6(1, 6));
    t = first.team;
    const pending = t.players[0].pendingRandomSkill!;
    expect(pending.options).toHaveLength(2);
    expect(t.players[0].sppSpent).toBe(pending.spp); // the SPP are spent when rolling
    t = act(t, { type: 'pick_random_skill', playerId: t.players[0].id, skill: pending.options[0] }, HYBRID).team;
    expect(t.players[0].advancements[0]).toMatchObject({ skill: pending.options[0], method: 'random', source: 'primary' });
    expect(t.players[0].pendingRandomSkill).toBeUndefined();
    // the same skill twice: it is simply gained
    const same = act(t, { type: 'advance_skill', playerId: t.players[0].id, source: 'primary', method: 'random', category: 'G' }, HYBRID, d6(2, 2)).team;
    expect(same.players[0].advancements).toHaveLength(2);
    expect(() => act(t, { type: 'pick_random_skill', playerId: t.players[1].id, skill: 'Block' }, HYBRID)).toThrow(/No random skill roll/);
  });

  it('a team must keep a full side for the next game when releasing players', () => {
    const t = humans();
    expect(() => act(t, { type: 'fire', playerId: t.players[0].id }, HYBRID)).toThrow(/fewer than 7 players/);
    // a player who would miss the next game anyway can go
    t.players[0].missNextGame = true;
    expect(act(t, { type: 'fire', playerId: t.players[0].id }, HYBRID).team.players[0].status).toBe('retired');
  });
});

describe('re-drafting', () => {
  it('Sevens budget: 600k + treasury + 10k per win, at most 750k', () => {
    const t = humans(OFFICIAL);
    t.treasury = 40_000;
    t.record = { w: 3, d: 2, l: 1 };
    expect(redraftBreakdown(t, OFFICIAL)).toMatchObject({ base: 600_000, treasury: 40_000, bonus: 30_000, total: 670_000 });
    t.treasury = 200_000;
    expect(redraftBreakdown(t, OFFICIAL)).toMatchObject({ uncapped: 830_000, total: 750_000 });
  });

  it('core budget: 1,000k + treasury + 20k a game, 20k a win, 10k a draw, at most 1,300k', () => {
    const t = humans() /* a 7-player squad is enough for the sums */;
    t.treasury = 50_000;
    t.record = { w: 3, d: 2, l: 1 };
    expect(redraftBreakdown(t, CLASSIC).total).toBe(1_000_000 + 50_000 + 6 * 20_000 + 3 * 20_000 + 2 * 10_000);
    t.treasury = 300_000;
    expect(redraftBreakdown(t, CLASSIC).total).toBe(1_300_000);
  });

  it("keeping a player costs their value plus 20k agent's fee per season played", () => {
    const t = humans(OFFICIAL);
    t.season = 3;
    t.players[0].joinedSeason = 1;
    t.players[1].joinedSeason = 3;
    expect(rehireCost(t, t.players[0], OFFICIAL)).toBe(85_000 + 3 * 20_000);
    expect(rehireCost(t, t.players[1], OFFICIAL)).toBe(75_000 + 20_000);
  });

  it('Sevens Emergency Call-ups: skilled players leave on a 1, rolled once and kept', () => {
    let t = humans(OFFICIAL);
    t.players[0].advancements.push({ kind: 'skill', skill: 'Block', category: 'G', source: 'primary', method: 'chosen', spp: 0, value: 10_000 });
    t.players[1].advancements.push({ kind: 'skill', skill: 'Dodge', category: 'A', source: 'secondary', method: 'random', spp: 0, value: 20_000 });
    expect(offseasonRollsDue(t, OFFICIAL)).toBe(true);
    const keep = t.players.map((p) => p.id);
    const redraft: TeamAction = { type: 'redraft', keep, rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0 };
    expect(() => act(t, redraft, OFFICIAL)).toThrow(/off-season rolls first/);
    const rolled = act(t, { type: 'offseason_rolls' }, OFFICIAL, d6(1, 5));
    t = rolled.team;
    expect(t.players[0].status).toBe('retired');
    expect(t.players[1].status).toBe('active');
    expect(rolled.message).toMatch(/called up to a full-size team \(rolled 1\)/);
    expect(offseasonRollsDue(t, OFFICIAL)).toBe(false);
    expect(() => act(t, { type: 'offseason_rolls' }, OFFICIAL)).toThrow(/nothing to roll/);
    t.treasury = 0;
    const next = act(t, redraft, OFFICIAL).team;
    expect(next.players.filter((p) => p.status === 'active')).toHaveLength(6);
    // a team with nothing to roll re-drafts straight away
    expect(offseasonRollsDue(humans(OFFICIAL), OFFICIAL)).toBe(false);
  });

  it('core: a Niggling Injury heals on 4+ (+1 with an Apothecary) before the re-draft', () => {
    let t = humans() /* a 7-player squad is enough for the sums */;
    t.players[0].injuries.push({ kind: 'niggling', label: 'Niggling Injury' });
    t.players[1].injuries.push({ kind: 'niggling', label: 'Niggling Injury' });
    t.apothecary = true;
    t = act(t, { type: 'offseason_rolls' }, CLASSIC, d6(3, 2)).team; // 3+1 heals, 2+1 does not
    expect(t.players[0].injuries).toHaveLength(0);
    expect(t.players[1].injuries).toHaveLength(1);
  });
});

describe('leagues created before the corrections', () => {
  it('get the corrected preset values, unless the commissioner had changed them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb7-errata-'));
    try {
      const file = path.join(dir, 'league.db');
      const db = openDb(file);
      const stale = (id: number, patch: Record<string, unknown>) => {
        const row = db.prepare('SELECT data FROM rulesets WHERE id = ?').get(id) as { data: string };
        db.prepare('UPDATE rulesets SET data = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(row.data), ...patch }), id);
      };
      // As saved by the old version; the commissioner had set Classic's cheerleaders to 4 themselves
      stale(1, { expensiveMistakes: false, dedicatedFansMaxAtCreation: 1 });
      stale(3, { maxCheerleaders: 4, dedicatedFansMaxAtCreation: 6, dedicatedFansCost: 10_000, redraftCap: null });
      db.prepare(`DELETE FROM settings WHERE key = 'rules_errata'`).run();
      db.close();
      const again = openDb(file);
      const data = (id: number) => JSON.parse((again.prepare('SELECT data FROM rulesets WHERE id = ?').get(id) as { data: string }).data);
      expect(data(1)).toMatchObject({ expensiveMistakes: true, dedicatedFansMaxAtCreation: 2 });
      expect(data(3)).toMatchObject({ maxCheerleaders: 4, dedicatedFansMaxAtCreation: 3, dedicatedFansCost: 5_000, redraftCap: 1_300_000 });
      // only once: a later deliberate change back is respected
      again.prepare('UPDATE rulesets SET data = ? WHERE id = 1').run(JSON.stringify({ ...data(1), expensiveMistakes: false }));
      again.close();
      const third = openDb(file);
      expect(JSON.parse((third.prepare('SELECT data FROM rulesets WHERE id = 1').get() as { data: string }).data).expensiveMistakes).toBe(false);
      third.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
