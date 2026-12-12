/**
 * Two whole seasons played through the site, the way the league will use it: six coaches, a round
 * robin, game-night tools, match reports with touchdowns, casualties, injuries and deaths, every
 * level-up spent, pro offers, hiring to stay at seven, then the end of season, the off-season rolls,
 * the re-draft and a second league with the same teams. Results come from seeded dice, so each run
 * is the same; after every step the teams must still be legal and nothing may be left stuck.
 * Run once with Official Sevens advancement and once with Star Player Points.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  activePlayers, canLevelUp, compositionErrors, eligibleSkills, offseasonRollsDue, pendingAdvancements, redraftBudget, rehireCost,
  type TeamAction,
} from '../src/shared/engine.ts';
import { journeymanPosition } from '../src/shared/gamenight.ts';
import { injuryOptions, type MatchReport, type PlayerLine, type SideReport } from '../src/shared/postgame.ts';
import type { Ruleset } from '../src/shared/ruleset.ts';
import type { Team } from '../src/shared/types.ts';
import { Coach, HYBRID, OFFICIAL, TestServer, refused, teamBody } from './helpers.ts';

/** Small seeded random numbers (mulberry32), so every run plays the same games. */
function seeded(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROSTERS = ['orc', 'skaven', 'dwarf', 'halfling', 'vampire', 'snotling'];
const NAMES = ['Ana', 'Bob', 'Cat', 'Dan', 'Eve', 'Fin'];

for (const [label, rulesetId] of [['Official Sevens advancement', OFFICIAL], ['Star Player Points', HYBRID]] as const) {
  describe(`two seasons with ${label}`, () => {
    const srv = new TestServer();
    const coaches = NAMES.map((n, i) => new Coach(srv, n, String(1000 + i)));
    const [ana] = coaches; // the commissioner
    const teamOf = new Map<number, Coach>();
    const teamIds: number[] = [];
    const rng = seeded(rulesetId * 7919);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
    let rules!: Ruleset;
    const stats = { games: 0, deaths: 0, hires: 0, concessions: 0, offers: 0 };

    beforeAll(async () => {
      await srv.start();
      for (const [i, c] of coaches.entries()) {
        await c.register();
        const line = journeymanPosition(ROSTERS[i])!.id;
        const id = (await c.ok('POST', '/teams', teamBody(`${c.name}'s ${ROSTERS[i]}`, ROSTERS[i], rulesetId, Array(7).fill(line), { rerolls: 1 }))).id;
        teamOf.set(id, c);
        teamIds.push(id);
      }
      rules = (await ana.team(teamIds[0])).rules;
    });
    afterAll(() => srv.dispose());

    /** The team must be legal and have nothing half-done. */
    const check = async (id: number) => {
      const { team, rules: r } = await teamOf.get(id)!.team(id);
      expect(compositionErrors(team, r), team.name).toEqual([]);
      expect(team.treasury, team.name).toBeGreaterThanOrEqual(0);
      for (const p of team.players) expect(p.advancements.length).toBeLessThanOrEqual(r.maxAdvancements);
      return team;
    };

    /** A random but legal report for one side. */
    const side = (team: Team, tds: number): SideReport => {
      const players: Record<string, PlayerLine> = {};
      const playing = activePlayers(team).filter((p) => !p.missNextGame);
      for (const p of playing) players[p.id] = { played: true };
      for (let i = 0; i < tds; i++) { const p = pick(playing); players[p.id].td = (players[p.id].td ?? 0) + 1; }
      for (const p of playing) {
        if (rng() < 0.25) players[p.id].cas = 1 + Math.floor(rng() * 2);
        if (players[p.id].cas && rng() < 0.2) players[p.id].kills = 1;
        if (rng() < 0.15) players[p.id].cmp = 1;
        if (rng() < 0.12) players[p.id].injury = pick(injuryOptions(rules).filter((o) => o.code !== 'none')).code;
      }
      if (playing.length) players[pick(playing).id].mvp = true;
      return { players, journeymen: Math.max(0, 7 - playing.length) };
    };

    /** Spend every level-up the team has, the way a coach would. */
    const spendAdvancements = async (id: number) => {
      const c = teamOf.get(id)!;
      const act = async (a: TeamAction) => (await c.ok('POST', `/teams/${id}/action`, a)).team as Team;
      let team = (await c.team(id)).team;
      for (let guard = 0; pendingAdvancements(team, rules) > 0; guard++) {
        expect(guard, `${team.name} stuck with advancements`).toBeLessThan(40);
        if (team.proOffers?.length) {
          const o = team.proOffers[0];
          stats.offers++;
          team = await act({ type: 'pro_offer', playerId: o.playerId, keep: team.treasury >= o.cost && rng() < 0.7 });
          continue;
        }
        if (rules.progression === 'sevens') {
          const tok = team.sevensTokens![0];
          const eligible = tok.eligible.map((pid) => team.players.find((p) => p.id === pid)!).filter((p) => p.status === 'active');
          const withTrio = eligible.filter((p) => {
            const pool = eligibleSkills(team, p, 'primary', { banned: rules.bannedSkills });
            return pool.some((s) => pool.filter((x) => x.category === s.category).length >= 3);
          });
          if (!tok.secondaryPlayerId && withTrio.length && rng() < 0.6) {
            const p = pick(withTrio);
            const pool = eligibleSkills(team, p, 'primary', { banned: rules.bannedSkills });
            const cat = pool.find((s) => pool.filter((x) => x.category === s.category).length >= 3)!.category;
            team = await act({ type: 'sevens_primary', playerId: p.id, skills: pool.filter((s) => s.category === cat).slice(0, 3).map((s) => s.name) });
          } else if (!tok.secondaryPlayerId) {
            const r = await c.post(`/teams/${id}/action`, { type: 'sevens_secondary_player' });
            if (r.status !== 200) {
              // nobody can take a skill by either route (everyone eligible was injured): it is given up
              expect(withTrio, JSON.stringify(r.data)).toHaveLength(0);
              team = await act({ type: 'sevens_forfeit' });
              continue;
            }
            team = r.data.team;
          } else if (!tok.secondaryOptions) {
            const p = team.players.find((x) => x.id === tok.secondaryPlayerId)!;
            const cats = [...new Set(eligibleSkills(team, p, 'secondary', { banned: rules.bannedSkills }).map((s) => s.category))];
            team = await act({ type: 'sevens_secondary_roll', category: pick(cats) });
          } else {
            team = await act({ type: 'sevens_secondary_pick', skill: pick(tok.secondaryOptions) });
          }
          continue;
        }
        // Star Player Points: pick a route the player can afford
        const p = activePlayers(team).find((x) => canLevelUp(x, rules))!;
        if (p.pendingRandomSkill) { team = await act({ type: 'pick_random_skill', playerId: p.id, skill: pick(p.pendingRandomSkill.options) }); continue; }
        if (p.pendingCharacteristic) {
          const ch = p.pendingCharacteristic;
          const prim = eligibleSkills(team, p, 'primary', { banned: rules.bannedSkills });
          const sec = eligibleSkills(team, p, 'secondary', { banned: rules.bannedSkills });
          team = ch.options.length
            ? await act({ type: 'take_characteristic', playerId: p.id, stat: pick(ch.options) })
            : await act({ type: 'advance_skill', playerId: p.id, source: prim.length ? 'primary' : 'secondary', method: 'chosen', skill: (prim.length ? prim : sec)[0].name, viaCharacteristic: true });
          continue;
        }
        const options: TeamAction[] = [];
        const prim = eligibleSkills(team, p, 'primary', { banned: rules.bannedSkills });
        const sec = eligibleSkills(team, p, 'secondary', { banned: rules.bannedSkills });
        if (prim.length) options.push({ type: 'advance_skill', playerId: p.id, source: 'primary', method: 'random', category: pick(prim).category });
        if (prim.length) options.push({ type: 'advance_skill', playerId: p.id, source: 'primary', method: 'chosen', skill: pick(prim).name });
        if (sec.length) options.push({ type: 'advance_skill', playerId: p.id, source: 'secondary', method: 'chosen', skill: pick(sec).name });
        options.push({ type: 'roll_characteristic', playerId: p.id });
        // try the routes in a random order; the cheaper ones may be all the player can afford
        let done = false;
        for (const a of options.sort(() => rng() - 0.5)) {
          const r = await c.post(`/teams/${id}/action`, a);
          if (r.status === 200) { team = r.data.team; done = true; break; }
          expect(r.data.error).toMatch(/Needs \d+ SPP/);
        }
        expect(done, `${p.name} can level up but no route worked`).toBe(true);
      }
    };

    /** Hire Linemen until seven players are available for the next game, if the gold allows. */
    const topUp = async (id: number) => {
      const c = teamOf.get(id)!;
      let team = (await c.team(id)).team;
      const line = journeymanPosition(team.rosterId)!;
      while (activePlayers(team).length < 7 && team.treasury >= line.cost) {
        team = (await c.ok('POST', `/teams/${id}/action`, { type: 'hire', positionId: line.id })).team;
        stats.hires++;
      }
    };

    /** Play one fixture from game night to the confirmed result. */
    const play = async (m: { id: number; home: { id: number }; away: { id: number } }) => {
      const home = teamOf.get(m.home.id)!;
      const away = teamOf.get(m.away.id)!;
      const gn = (a: object, who: Coach) => who.ok('POST', `/matches/${m.id}/gamenight`, a);
      await gn({ type: 'fans', side: 'home' }, home);
      await gn({ type: 'fans', side: 'away' }, away);
      await gn({ type: 'weather' }, home);
      // the higher-CTV team locks in first, buying nothing; the other spends some petty cash on Prayers
      let d = (await home.ok('GET', `/matches/${m.id}`));
      const order = d.gameBudgets.home.higher === 'away' ? (['away', 'home'] as const) : (['home', 'away'] as const);
      for (const s of order) {
        const who = s === 'home' ? home : away;
        if (d.gameBudgets[s].pettyCash >= 10_000) await gn({ type: 'buy', side: s, buys: { prayers: 2 } }, who);
        d = { ...d, ...(await gn({ type: 'ready', side: s }, who)) };
      }
      for (let i = 0; i < 2; i++) await gn({ type: 'kickoff' }, away);

      d = await home.ok('GET', `/matches/${m.id}`);
      const tds: [number, number] = [Math.floor(rng() * 4), Math.floor(rng() * 4)];
      const conceded = rng() < 0.08 ? pick(['home', 'away'] as const) : null;
      const report: MatchReport = {
        fanAttendance: d.gameNight.home.fanFactor + d.gameNight.away.fanFactor,
        home: { ...side(d.homeTeam, tds[0]), fanFactor: d.gameNight.home.fanFactor, inducementSpend: d.gameBudgets.home.fromTreasury || undefined },
        away: { ...side(d.awayTeam, tds[1]), fanFactor: d.gameNight.away.fanFactor, inducementSpend: d.gameBudgets.away.fromTreasury || undefined },
        conceded,
      };
      if (conceded) {
        stats.concessions++;
        for (const l of Object.values(report[conceded].players)) l.mvp = false;
      }
      const deadBefore = new Map<number, number>([[m.home.id, d.homeTeam], [m.away.id, d.awayTeam]].map(([id, t]) => [id as number, (t as Team).players.filter((p) => p.status === 'dead').length]));
      const r = await home.post(`/matches/${m.id}/report`, { report });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      await away.ok('POST', `/matches/${m.id}/confirm`);
      stats.games++;
      for (const id of [m.home.id, m.away.id]) {
        const t0 = await check(id);
        stats.deaths += t0.players.filter((p) => p.status === 'dead').length - (deadBefore.get(id) ?? 0);
        await spendAdvancements(id);
        await topUp(id);
        const t = await check(id);
        expect(pendingAdvancements(t, rules), `${t.name} has nothing left to spend`).toBe(0);
      }
    };

    const playLeague = async (name: string) => {
      const comp = (await ana.ok('POST', '/competitions', { name, format: 'league', rulesetId, settings: { requireConfirmation: true } })).id;
      for (const id of teamIds) await teamOf.get(id)!.ok('POST', `/competitions/${comp}/join`, { teamId: id });
      await ana.ok('POST', `/competitions/${comp}/start`);
      const rounds = 5;
      for (let r = 1; r <= rounds; r++) {
        await ana.ok('PUT', `/competitions/${comp}`, { settings: { deadlines: { [r]: `2027-0${r}-15` } } });
        const fixtures = (await ana.ok('GET', `/competitions/${comp}`)).matches.filter((m: { round: number }) => m.round === r);
        expect(fixtures).toHaveLength(3);
        for (const m of fixtures) {
          expect(m.playBy).toBe(`2027-0${r}-15`);
          await play(m);
        }
      }
      const c = await ana.ok('GET', `/competitions/${comp}`);
      expect(c.matches.every((m: { status: string }) => m.status === 'confirmed')).toBe(true);
      expect(c.standings.reduce((s: number, x: { played: number }) => s + x.played, 0)).toBe(30);
      await ana.ok('POST', `/competitions/${comp}/finish`);
      return { comp, standings: c.standings };
    };

    it('plays a whole first season without anything getting stuck', async () => {
      const { standings } = await playLeague('Season 1');
      const h = await ana.ok('GET', '/history');
      expect(h.champions[0].champion.id).toBe(standings[0].teamId);
      expect(h.totals.matches).toBe(15);
      expect(h.totals.deaths).toBe(stats.deaths);
      // one skill per team per game in Sevens; plenty in SPP
      let skills = 0;
      for (const id of teamIds) skills += (await check(id)).players.reduce((n, p) => n + p.advancements.length, 0);
      expect(skills).toBeGreaterThan(rules.progression === 'sevens' ? 15 : 20);
      // a lucky season loses nobody and hires nobody: then the commissioner gives a team gold and it hires a Lineman
      if (!stats.hires) {
        const id = teamIds[0];
        const before = await check(id);
        const line = journeymanPosition(before.rosterId)!;
        await ana.ok('POST', `/teams/${id}/action`, { type: 'adjust', treasury: line.cost, reason: 'test: hire a Lineman' });
        const hired = (await teamOf.get(id)!.ok('POST', `/teams/${id}/action`, { type: 'hire', positionId: line.id })).team as Team;
        expect(hired.players.length).toBe(before.players.length + 1);
        stats.hires++;
      }
      expect(stats.hires).toBeGreaterThan(0);
    });

    it('takes every team through the off-season into season two', async () => {
      for (const id of teamIds) {
        const c = teamOf.get(id)!;
        let { team } = await c.team(id);
        if (offseasonRollsDue(team, rules)) {
          refused(await c.post(`/teams/${id}/action`, { type: 'redraft', keep: [], rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0 }), 400, 'off-season rolls first');
          team = (await c.ok('POST', `/teams/${id}/action`, { type: 'offseason_rolls' })).team;
        }
        // keep players (cheapest first) while there is still gold to fill up to seven with new Linemen
        const line = journeymanPosition(team.rosterId)!.cost;
        let left = redraftBudget(team, rules);
        const keep: string[] = [];
        for (const p of activePlayers(team).sort((a, b) => rehireCost(team, a, rules) - rehireCost(team, b, rules))) {
          const cost = rehireCost(team, p, rules);
          if (keep.length < rules.maxPlayers && left - cost >= Math.max(0, 7 - keep.length - 1) * line) { keep.push(p.id); left -= cost; }
        }
        team = (await c.ok('POST', `/teams/${id}/action`, { type: 'redraft', keep, rerolls: 0, apothecary: false, assistantCoaches: 0, cheerleaders: 0 })).team;
        expect(team.season).toBe(2);
        expect(team.record).toEqual({ w: 0, d: 0, l: 0 });
        await topUp(id);
        const t = await check(id);
        expect(activePlayers(t).length, `${t.name} can field seven`).toBeGreaterThanOrEqual(7);
      }
    });

    it('plays season two with the re-drafted teams', async () => {
      await playLeague('Season 2');
      const h = await ana.ok('GET', '/history');
      expect(h.champions).toHaveLength(2);
      expect(h.totals.matches).toBe(30);
      expect(h.coaches.reduce((s: number, c: { played: number }) => s + c.played, 0)).toBe(60);
      for (const id of teamIds) await check(id);
      expect(stats.games).toBe(30);
    });
  });
}
