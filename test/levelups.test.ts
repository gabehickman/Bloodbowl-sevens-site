/**
 * Every position of every team can level up, all the way to the limit, by every route the rules
 * allow, under both ways of progressing:
 *  - BB2025 Star Player Points (chosen and random Primary, chosen Secondary, characteristic rolls);
 *  - official Sevens advancement (the Primary trio + D3, or a random player + Secondary roll).
 * It also checks the roster and skill data the level-ups depend on.
 */
import { describe, expect, it } from 'vitest';
import {
  applyTeamAction, buildNewTeam, canLevelUp, eligibleSkills, playerProfile, playerValue, positionFor, sppAvailable,
  type TeamAction,
} from '../src/shared/engine.ts';
import { journeymanPosition } from '../src/shared/gamenight.ts';
import { ROSTERS, SKILLS, SKILL_CATEGORIES, getRoster, skillInfo } from '../src/shared/rules.ts';
import { PRESETS, type Ruleset } from '../src/shared/ruleset.ts';
import type { Player, Position, Team } from '../src/shared/types.ts';

const SPP: Ruleset = { ...PRESETS['sevens-spp'], id: 2 };
const SEVENS: Ruleset = { ...PRESETS['sevens-official'], id: 1 };

/** A legal team of linemen, plus one player of the position under test. */
function teamWith(rosterId: string, pos: Position, rules: Ruleset): { team: Team; player: Player } {
  const line = journeymanPosition(rosterId)!;
  const team = buildNewTeam({
    name: 'Audit', rosterId, players: Array(7).fill({ positionId: line.id }), veteranIndex: 0,
    rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1,
  }, rules);
  const player: Player = { ...structuredClone(team.players[1]), id: 'under-test', number: '99', name: pos.name, positionId: pos.id, hiredCost: pos.cost };
  team.players.push(player);
  team.treasury = 5_000_000;
  return { team, player };
}

/** Apply an action and carry on with the new team. */
const step = (t: { team: Team }, action: TeamAction, rules: Ruleset, rng = Math.random) => {
  t.team = applyTeamAction(t.team, action, rules, rng).team;
};
const me = (team: Team) => team.players.find((p) => p.id === 'under-test')!;
const positions = ROSTERS.flatMap((r) => r.positions.map((p) => [r.id, p.name, p] as const));

describe('roster and skill data', () => {
  const cats = new Set(SKILL_CATEGORIES.map((c) => c.code));
  it.each(positions)('%s %s: skill categories and starting skills are known', (_rosterId, _name, pos) => {
    for (const c of [...pos.primary, ...pos.secondary]) expect(cats.has(c), `category ${c}`).toBe(true);
    for (const s of pos.skills) expect(skillInfo(s), `starting skill "${s}"`).toBeTruthy();
    // a player who can take no skills at all would be stuck forever
    expect(pos.primary.length + pos.secondary.length, 'has some skill access').toBeGreaterThan(0);
  });

  it('every category has enough skills for the Sevens Primary trio', () => {
    for (const c of cats) expect(SKILLS.filter((s) => s.category === c).length, c).toBeGreaterThanOrEqual(6);
  });
});

describe('Star Player Points: every position reaches six advancements', () => {
  it.each(positions)('%s %s', (rosterId, _name, pos) => {
    const t = teamWith(rosterId, pos, SPP);
    me(t.team).sppEarned = 1_000;
    const cost0 = playerValue(t.team, me(t.team));
    const routes = ['chosenPrimary', 'randomPrimary', 'characteristic', 'chosenSecondary'] as const;
    for (let i = 0; canLevelUp(me(t.team), SPP); i++) {
      expect(i, 'too many tries').toBeLessThan(20);
      const p = me(t.team);
      const prim = eligibleSkills(t.team, p, 'primary', { banned: SPP.bannedSkills });
      const sec = eligibleSkills(t.team, p, 'secondary', { banned: SPP.bannedSkills });
      const route = routes[i % routes.length];
      const before = p.advancements.length;
      if (route === 'chosenPrimary' && prim.length) {
        step(t, { type: 'advance_skill', playerId: p.id, source: 'primary', method: 'chosen', skill: prim[0].name }, SPP);
      } else if (route === 'randomPrimary' && prim.length) {
        step(t, { type: 'advance_skill', playerId: p.id, source: 'primary', method: 'random', category: prim[0].category }, SPP);
        const pending = me(t.team).pendingRandomSkill;
        if (pending) {
          expect(pending.options).toHaveLength(2);
          step(t, { type: 'pick_random_skill', playerId: p.id, skill: pending.options[1] }, SPP);
        }
      } else if (route === 'characteristic') {
        step(t, { type: 'roll_characteristic', playerId: p.id }, SPP);
        const pending = me(t.team).pendingCharacteristic!;
        if (pending.options.length) step(t, { type: 'take_characteristic', playerId: p.id, stat: pending.options[0] }, SPP);
        else {
          // nothing on that roll can improve: a chosen skill instead
          const [source, pool] = prim.length ? ['primary', prim] as const : ['secondary', sec] as const;
          step(t, { type: 'advance_skill', playerId: p.id, source, method: 'chosen', skill: pool[0].name, viaCharacteristic: true }, SPP);
        }
      } else if (sec.length) {
        step(t, { type: 'advance_skill', playerId: p.id, source: 'secondary', method: 'chosen', skill: sec[0].name }, SPP);
      } else continue;
      expect(me(t.team).advancements.length, `advancement ${before + 1} via ${route}`).toBe(before + 1);
    }
    const p = me(t.team);
    expect(p.advancements).toHaveLength(6);
    expect(p.pendingCharacteristic ?? p.pendingRandomSkill).toBeUndefined();
    expect(sppAvailable(p)).toBe(1_000 - p.advancements.reduce((s, a) => s + a.spp, 0));
    expect(playerValue(t.team, p)).toBe(cost0 + p.advancements.reduce((s, a) => s + a.value, 0));
    // gained skills are real and not doubled up
    const skills = p.advancements.flatMap((a) => (a.kind === 'skill' ? [a.skill] : []));
    expect(new Set(skills).size).toBe(skills.length);
    for (const s of skills) expect(positionFor(t.team, p).skills).not.toContain(s);
    // characteristics stay inside the limits
    const prof = playerProfile(t.team, p);
    expect(prof.ma).toBeLessThanOrEqual(9);
    expect(prof.st).toBeLessThanOrEqual(8);
    expect(prof.av).toBeLessThanOrEqual(11);
    expect(prof.ag).toBeGreaterThanOrEqual(1);
    expect(() => applyTeamAction(t.team, { type: 'advance_skill', playerId: p.id, source: 'secondary', method: 'chosen', skill: 'Block' }, SPP)).toThrow(/maximum/);
  });
});

describe('Sevens advancement: every position can be advanced by each route it has', () => {
  it.each(positions)('%s %s', (rosterId, _name, pos) => {
    const t = teamWith(rosterId, pos, SEVENS);
    let match = 0;
    const token = () => { t.team.sevensTokens = [{ matchId: ++match, eligible: ['under-test'] }]; };
    for (let i = 0; me(t.team).advancements.length < SEVENS.maxAdvancements; i++) {
      expect(i, 'too many tries').toBeLessThan(20);
      const p = me(t.team);
      const before = p.advancements.length;
      token();
      const prim = eligibleSkills(t.team, p, 'primary', { banned: SEVENS.bannedSkills });
      const trioCat = [...new Set(prim.map((s) => s.category))].find((c) => prim.filter((s) => s.category === c).length >= 3);
      const secCats = [...new Set(eligibleSkills(t.team, p, 'secondary', { banned: SEVENS.bannedSkills }).map((s) => s.category))];
      if ((i % 2 === 0 && trioCat) || !secCats.length) {
        expect(trioCat, 'some Primary category has three skills to name').toBeTruthy();
        const trio = prim.filter((s) => s.category === trioCat).slice(0, 3).map((s) => s.name);
        step(t, { type: 'sevens_primary', playerId: p.id, skills: trio }, SEVENS);
      } else {
        step(t, { type: 'sevens_secondary_player' }, SEVENS);
        step(t, { type: 'sevens_secondary_roll', category: secCats[i % secCats.length] }, SEVENS);
        const options = t.team.sevensTokens![0].secondaryOptions!;
        step(t, { type: 'sevens_secondary_pick', skill: options[0] }, SEVENS);
      }
      expect(me(t.team).advancements.length).toBe(before + 1);
      expect(t.team.sevensTokens ?? []).toHaveLength(0);
      // pro-team offers: always pay to keep the player
      for (const o of [...(t.team.proOffers ?? [])]) step(t, { type: 'pro_offer', playerId: o.playerId, keep: true }, SEVENS);
      expect(me(t.team).status).toBe('active');
    }
    token();
    expect(() => applyTeamAction(t.team, { type: 'sevens_secondary_player' }, SEVENS)).toThrow();
    const skills = me(t.team).advancements.flatMap((a) => (a.kind === 'skill' ? [a.skill] : []));
    expect(new Set(skills).size).toBe(skills.length);
  });
});

it('covers every roster', () => {
  expect(ROSTERS.length).toBeGreaterThanOrEqual(32);
  expect(getRoster('night-goblin')).toBeTruthy();
  expect(positions.length).toBeGreaterThan(150);
});

describe('a Sevens advancement nobody can use', () => {
  it('can be given up, but only then', () => {
    const t = teamWith('human', getRoster('human')!.positions[0], SEVENS);
    t.team.sevensTokens = [{ matchId: 1, eligible: ['under-test'] }];
    expect(() => applyTeamAction(t.team, { type: 'sevens_forfeit' }, SEVENS)).toThrow(/can still take/);
    me(t.team).status = 'dead';
    const r = applyTeamAction(t.team, { type: 'sevens_forfeit' }, SEVENS);
    expect(r.team.sevensTokens).toEqual([]);
    expect(r.message).toMatch(/lost/);
    expect(() => applyTeamAction(r.team, { type: 'sevens_forfeit' }, SEVENS)).toThrow(/No Sevens advancement/);
  });
});
