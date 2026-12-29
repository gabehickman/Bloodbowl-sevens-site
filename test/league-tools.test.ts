/**
 * League tools added in December 2026: the Sevens No Man's Land, Buchholz cut 1 and Sonneborn-Berger
 * tie-breakers, rounds held until the commissioner opens them, concession tracking with suspensions,
 * and the Team Value cap checked again before each game.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formation } from '../src/shared/board.ts';
import { cleanSettings, roundOpen, standings, type ResultRow } from '../src/shared/competition.ts';
import { inNoMansLand, scrimmage, setupProblems, type PitchPiece } from '../src/shared/pitchRules.ts';
import { kickoffTvRefusal } from '../src/shared/tiers.ts';
import { stage } from '../src/shared/stages.ts';
import { Coach, HYBRID, lineman, refused, report, teamBody, TestServer, times } from './helpers.ts';

describe('the Sevens pitch', () => {
  it('puts each Line of Scrimmage six squares in from its End Zone, with No Man\'s Land between', () => {
    expect(scrimmage(20)).toEqual({ home: 6, away: 13 });
    expect(scrimmage(26)).toEqual({ home: 12, away: 13 });
    expect([6, 7, 12, 13].map((x) => inNoMansLand(20, x))).toEqual([false, true, true, false]);
    expect(inNoMansLand(26, 12) || inNoMansLand(26, 13)).toBe(false);
  });

  it('lines teams up legally: three on their own Line of Scrimmage, never in No Man\'s Land', () => {
    for (const side of ['home', 'away'] as const) {
      const spots = formation(side, 7, 20, 11);
      expect(spots).toHaveLength(7);
      for (const s of spots) expect(side === 'home' ? s.x <= 6 : s.x >= 13).toBe(true);
      const pieces = spots.map((s, i) => ({ id: String(i), side, playerId: null, x: s.x, y: s.y, status: 'standing', dugout: null }));
      expect(setupProblems(pieces, side, { length: 20, width: 11, wide: 2 }, 7)).toEqual([]);
    }
  });

  it('warns about players set up in No Man\'s Land', () => {
    const mk = (id: string, x: number, y: number): PitchPiece => ({ id, side: 'away', playerId: null, x, y, status: 'standing', dugout: null });
    const pitch = { length: 20, width: 11, wide: 2 };
    expect(setupProblems([mk('1', 13, 4), mk('2', 13, 5), mk('3', 13, 6)], 'away', pitch, 7)).toEqual([]);
    const out = setupProblems([mk('1', 13, 4), mk('2', 13, 5), mk('3', 12, 6), mk('4', 3, 5)], 'away', pitch, 7).join(' ');
    expect(out).toMatch(/1 in No Man's Land/);
    expect(out).toMatch(/1 in the opponent's half/);
    expect(out).toMatch(/only 2 on the Line of Scrimmage/);
  });
});

describe('tie-breakers', () => {
  // 1 beats 2 and 3; 4 beats 2; 3 draws 4. Points (3/1/0): 1 = 6, 2 = 0, 3 = 1, 4 = 4.
  const r = (home: number, away: number, hs: number, as: number): ResultRow => ({ home, away, homeScore: hs, awayScore: as, homeCas: 0, awayCas: 0, concededBy: null, walkover: false, bothLose: false });
  const results = [r(1, 2, 1, 0), r(1, 3, 1, 0), r(4, 2, 1, 0), r(3, 4, 0, 0)];

  it('Buchholz cut 1 leaves out the weakest opponent; Sonneborn-Berger counts the opponents beaten and half the draws', () => {
    const rows = standings([1, 2, 3, 4], results, { win: 3, draw: 1, loss: 0 }, { tiebreakers: ['sb'] });
    expect(rows.map((s) => s.teamId)).toEqual([1, 4, 3, 2]);
    // teams level on points: 5 and 6 each beat one team; 5 beat the stronger one
    const more = [...results, r(5, 1, 1, 0), r(6, 2, 1, 0), r(5, 2, 0, 1), r(6, 1, 0, 1)];
    const sb = standings([1, 2, 3, 4, 5, 6], more, { win: 3, draw: 1, loss: 0 }, { tiebreakers: ['sb'] });
    expect(sb.findIndex((s) => s.teamId === 5)).toBeLessThan(sb.findIndex((s) => s.teamId === 6));
    // Buchholz cut 1: 5 and 6 both faced 1 and 2; dropping the weakest leaves 1's points for both, so the seed order decides
    const cut = standings([1, 2, 3, 4, 5, 6], more, { win: 3, draw: 1, loss: 0 }, { tiebreakers: ['buchholz_cut'], seedOrder: [6, 5] });
    expect(cut.findIndex((s) => s.teamId === 6)).toBeLessThan(cut.findIndex((s) => s.teamId === 5));
  });

  it('are kept when saved and offered in the list', () => {
    expect(cleanSettings({ tiebreakers: ['buchholz_cut', 'sb', 'nonsense'] }).tiebreakers).toEqual(['buchholz_cut', 'sb']);
  });
});

describe('settings for the new league tools', () => {
  it('clean bad values back to the defaults', () => {
    const s = cleanSettings({ holdRounds: 'yes', openRound: -2, concessionLimit: 99, concessionsForgiven: { 3: 2, x: 1, 4: -1 }, tvCheckAtKickoff: 1 });
    expect(s).toMatchObject({ holdRounds: false, openRound: 0, concessionLimit: 20, concessionsForgiven: { 3: 2 }, tvCheckAtKickoff: false });
    expect(roundOpen({ holdRounds: true, openRound: 2 }, 3)).toBe(false);
    expect(roundOpen({ holdRounds: true, openRound: 2 }, 2)).toBe(true);
    expect(roundOpen({ holdRounds: true, openRound: 0 }, null)).toBe(true);
    expect(roundOpen({ holdRounds: false, openRound: 0 }, 9)).toBe(true);
  });

  it('check only the Team Value cap before a game', () => {
    const limits = { allowedRosters: ['elf'], maxTeamValue: 900_000, minTeamValue: 800_000, allowedTiers: [], tierMaxTeamValue: {} };
    expect(kickoffTvRefusal(limits, { playersOnPitch: 7 }, 'orc', 700_000)).toBeNull();
    expect(kickoffTvRefusal(limits, { playersOnPitch: 7 }, 'orc', 950_000)).toMatch(/950k is over this competition's cap of 900k/);
  });
});

describe('competition rules for each game', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1111'); // the commissioner
  const bob = new Coach(srv, 'Bob', '2222');
  const T: number[] = [];
  beforeAll(async () => {
    await srv.start(); await ana.register(); await bob.register();
    for (let i = 0; i < 4; i++) T.push((await bob.ok('POST', '/teams', teamBody(`Orcs ${i + 1}`, 'orc', HYBRID, times(7, lineman('orc'))))).id);
  });
  afterAll(() => srv.dispose());

  const league = async (name: string, settings: Record<string, unknown>) => {
    const id = (await ana.ok('POST', '/competitions', { name, rulesetId: HYBRID, stages: [stage('round_robin')], settings: { maxTeamsPerCoach: 0, requireConfirmation: false, ...settings } })).id as number;
    for (const t of T) await bob.ok('POST', `/competitions/${id}/join`, { teamId: t });
    await ana.ok('POST', `/competitions/${id}/start`, { shuffle: false });
    return id;
  };
  const fixtures = async (id: number) => (await ana.ok('GET', `/competitions/${id}`)).matches as { id: number; round: number; status: string; home: { id: number }; away: { id: number } }[];

  it('holds rounds until the commissioner opens them', async () => {
    const id = await league('Held', { holdRounds: true });
    let c = await ana.ok('GET', `/competitions/${id}`);
    expect(c.settings.openRound).toBe(1);
    const ms = await fixtures(id);
    const r1 = ms.find((m) => m.round === 1)!;
    const r2 = ms.find((m) => m.round === 2)!;
    // round 1 is open; round 2 waits, for the report, the pre-game tools and the pitch
    await bob.ok('POST', `/matches/${r1.id}/report`, { report: report({}) });
    refused(await bob.post(`/matches/${r2.id}/report`, { report: report({}) }), 400, 'Round 2 is not open yet');
    refused(await bob.post(`/matches/${r2.id}/gamenight`, { type: 'weather' }), 400, 'not open yet');
    refused(await bob.post(`/boards/${r2.id}/action`, { action: { type: 'ruler_clear' } }), 400, 'not open yet');
    expect((await bob.ok('GET', `/matches/${r2.id}`)).playBlock).toMatch(/Round 2 is not open yet/);
    // only the commissioner opens rounds
    refused(await bob.post(`/competitions/${id}/open-round`, {}), 403);
    expect((await ana.ok('POST', `/competitions/${id}/open-round`, {})).openRound).toBe(2);
    expect((await bob.ok('GET', `/matches/${r2.id}`)).playBlock).toBeNull();
    await bob.ok('POST', `/matches/${r2.id}/report`, { report: report({}) });
    // a round can be opened by number, and the commissioner is never held up
    const r3 = ms.find((m) => m.round === 3)!;
    await ana.ok('POST', `/matches/${r3.id}/report`, { report: report({}) });
    refused(await ana.post(`/competitions/${id}/open-round`, { round: 'x' }), 400, 'Pick a round');
    c = await ana.ok('GET', `/competitions/${id}`);
    expect(c.settings.openRound).toBe(2);
  });

  it('opening rounds only applies to a competition that holds them; turning it on keeps the current round open', async () => {
    const id = await league('Not held', {});
    refused(await ana.post(`/competitions/${id}/open-round`, {}), 400, 'does not hold rounds');
    const ms = await fixtures(id);
    for (const m of ms.filter((x) => x.round === 1)) await bob.ok('POST', `/matches/${m.id}/report`, { report: report({}) });
    await ana.ok('PUT', `/competitions/${id}`, { settings: { holdRounds: true } });
    expect((await ana.ok('GET', `/competitions/${id}`)).settings.openRound).toBe(2);
    refused(await bob.post(`/matches/${ms.find((m) => m.round === 3)!.id}/report`, { report: report({}) }), 400, 'Round 3 is not open yet');
  });

  it('counts concessions and suspends a team that reaches the limit until the commissioner lifts it', async () => {
    const id = await league('Concessions', { concessionLimit: 1 });
    const ms = await fixtures(id);
    const first = ms[0];
    // conceding "without penalty" (could not field 3 players) does not count
    await bob.ok('POST', `/matches/${first.id}/report`, { report: report({}, { conceded: 'home', concededWithoutPenalty: true }) });
    let c = await ana.ok('GET', `/competitions/${id}`);
    expect(c.concessions).toEqual({});
    const quitter = ms.find((m) => m.status === 'scheduled' && m.home.id !== first.home.id && m.away.id !== first.home.id)!;
    await bob.ok('POST', `/matches/${quitter.id}/report`, { report: report({}, { conceded: 'home' }) });
    c = await ana.ok('GET', `/competitions/${id}`);
    expect(c.concessions).toEqual({ [quitter.home.id]: 1 });
    expect(c.suspended).toEqual([quitter.home.id]);
    const next = c.matches.find((m: any) => m.status === 'scheduled' && (m.home.id === quitter.home.id || m.away.id === quitter.home.id));
    refused(await bob.post(`/matches/${next.id}/report`, { report: report({}) }), 400, 'suspended');
    refused(await bob.post(`/competitions/${id}/lift-suspension`, { teamId: quitter.home.id }), 403);
    refused(await ana.post(`/competitions/${id}/lift-suspension`, { teamId: 9999 }), 400, 'not in this competition');
    await ana.ok('POST', `/competitions/${id}/lift-suspension`, { teamId: quitter.home.id });
    c = await ana.ok('GET', `/competitions/${id}`);
    expect(c.suspended).toEqual([]);
    expect(c.concessions).toEqual({ [quitter.home.id]: 1 });
    await bob.ok('POST', `/matches/${next.id}/report`, { report: report({}) });
    const log = (await bob.team(quitter.home.id)).log.map((l) => l.text).join(' ');
    expect(log).toMatch(/Suspension for conceding in "Concessions" lifted/);
  });

  it('checks the Team Value cap before each game when asked to', async () => {
    const id = await league('TV check', { maxTeamValue: 2_000_000 });
    const ms = await fixtures(id);
    const tv = (await bob.team(ms[0].home.id)).value.tv as number;
    // the cap drops below the teams' value: without the check nothing changes
    await ana.ok('PUT', `/competitions/${id}`, { settings: { maxTeamValue: tv - 10_000 } });
    await bob.ok('POST', `/matches/${ms[0].id}/report`, { report: report({}) });
    await ana.ok('PUT', `/competitions/${id}`, { settings: { tvCheckAtKickoff: true } });
    refused(await bob.post(`/matches/${ms[1].id}/report`, { report: report({}) }), 400, "over this competition's cap");
    expect((await ana.ok('GET', `/matches/${ms[1].id}`)).playBlock).toMatch(/checked before each game/);
    // the commissioner can still enter it
    await ana.ok('POST', `/matches/${ms[1].id}/report`, { report: report({}) });
  });
});
