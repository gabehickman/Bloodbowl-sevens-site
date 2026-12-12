/**
 * League rules corrected after the December 2026 review: the concession scoreline, whole-gold
 * winnings, Temporarily Retired players who sat the game out, Expensive Mistakes losses that must fit
 * the roll, friendlies and the re-draft bonus, the Swiss round-one bye, the sequential knockout draw,
 * and divisions kept as worked out for the next season.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRoster } from '../src/shared/rules.ts';
import { buildNewTeam, redraftBreakdown, type NewTeamRequest } from '../src/shared/engine.ts';
import { applyMatch, computeWinnings, finalScore, mistakeLossFits, type MatchReport } from '../src/shared/postgame.ts';
import { emptyMemo, stageProgress, type StageInput } from '../src/shared/progress.ts';
import { DEFAULT_SETTINGS } from '../src/shared/competition.ts';
import { stage } from '../src/shared/stages.ts';
import { PRESETS, type Ruleset } from '../src/shared/ruleset.ts';
import { Coach, HYBRID as HYBRID_ID, lineman, report, teamBody, TestServer, times } from './helpers.ts';

const HYBRID: Ruleset = { ...PRESETS['sevens-spp'], id: 2 };
const CLASSIC: Ruleset = { ...PRESETS['classic-bb2025'], id: 3 };
const pid = (name: string) => getRoster('human')!.positions.find((p) => p.name.toLowerCase().includes(name.toLowerCase()))!.id;
const humans = (rules: Ruleset = HYBRID, over: Partial<NewTeamRequest> = {}) => buildNewTeam({
  name: 'Humans', rosterId: 'human', players: ['Blitzer', 'Thrower', 'Catcher', 'Lineman', 'Lineman', 'Lineman', 'Lineman'].map((n) => ({ positionId: pid(n) })),
  veteranIndex: 3, rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1, ...over,
}, rules);
const quiet = { mistakesRoll: 6, mistakesLoss: 0, fansRoll: 3 };
const td = (team: ReturnType<typeof humans>, n: number) => ({ players: { [team.players[0].id]: { played: true, td: n } } });

describe('post-game', () => {
  it('a concession counts as X-0: the conceding team keeps none of its touchdowns', () => {
    const h = humans(); const a = humans();
    const base = (home: number, away: number): MatchReport => ({ fanAttendance: 6, home: { ...td(h, home), ...quiet }, away: { ...td(a, away), ...quiet }, conceded: 'away' });
    expect(finalScore(base(3, 2))).toEqual([3, 0]);
    expect(finalScore(base(1, 2))).toEqual([2, 0]);
    expect(finalScore({ ...base(0, 4), conceded: 'home' })).toEqual([0, 4]);
  });

  it('pays winnings in whole gold pieces, whatever the unit', () => {
    const r: MatchReport = { fanAttendance: 5, home: { players: {} }, away: { players: {} } };
    expect(computeWinnings(r, 'home', { winningsPerUnit: 5_001 })).toBe(Math.floor(3.5 * 5_001));
  });

  it('a Temporarily Retired player left out of the report did not play', () => {
    const h = humans();
    h.players[0].tempRetired = true; h.players[0].missNextGame = true;
    const r = applyMatch(h, humans(), { fanAttendance: 6, home: { players: {}, ...quiet }, away: { players: {}, ...quiet } }, HYBRID, 1, () => 0.5);
    expect(r.home.players[0].career.games).toBe(0);
    expect(r.home.players[1].career.games).toBe(1);
  });

  it('keeps an Expensive Mistakes loss from the table only if the roll could give it', () => {
    expect(mistakeLossFits(150_000, 1, 20_000)).toBe(true); // Minor Incident: D3 x 10k
    expect(mistakeLossFits(150_000, 1, 25_000)).toBe(false);
    expect(mistakeLossFits(150_000, 6, 0)).toBe(true);
    expect(mistakeLossFits(150_000, 6, 10_000)).toBe(false);
    expect(mistakeLossFits(150_000, 9, 0)).toBe(false);
  });

  it('friendlies do not earn the re-draft bonus (only League Fixtures do), and BB2025 friendlies change nothing', () => {
    let h = humans(); const a = humans();
    const win: MatchReport = { fanAttendance: 6, home: { ...td(h, 2), ...quiet }, away: { players: {}, ...quiet } };
    h = applyMatch(h, a, win, HYBRID, 1, () => 0.5, 1, { friendly: true }).home;
    expect(h.record.w).toBe(1);
    expect(redraftBreakdown(h, HYBRID).bonus).toBe(0);
    h = applyMatch(h, a, win, HYBRID, 2, () => 0.5).home;
    expect(redraftBreakdown(h, HYBRID).bonus).toBe(HYBRID.redraftPerWin);
    expect(PRESETS['classic-bb2025'].friendliesCount).toBe(false);
  });
});

describe('competitions', () => {
  const input = (cfg: ReturnType<typeof stage>, teams: number[]): StageInput => ({ cfg, scoring: { points: DEFAULT_SETTINGS.points }, groups: [teams], matches: [], memo: emptyMemo(), withdrawn: [], random: () => 0.5 });

  it('gives the Swiss round-one bye to the lowest seed, and pairs the rest top half against bottom half', () => {
    const p = stageProgress(input(stage('swiss', { rounds: 3 }), [1, 2, 3, 4, 5, 6, 7]));
    expect(p.memo.byes).toEqual([{ round: 1, team: 7, grp: 0 }]);
    expect(p.create.map((m) => [m.home, m.away])).toEqual([[1, 4], [2, 5], [3, 6]]);
  });

  it('a sequential knockout draw sends each bye team against a first-round winner', () => {
    const six = stageProgress(input(stage('single_elim', { draw: 'sequential' }), [1, 2, 3, 4, 5, 6]));
    // round one: 4 v 5 and 3 v 6; seed 1 then meets the 4/5 winner and seed 2 the 3/6 winner
    expect(six.memo.draws['0:1']).toEqual([1, null, 4, 5, 2, null, 3, 6]);
    const five = stageProgress(input(stage('single_elim', { draw: 'sequential' }), [1, 2, 3, 4, 5]));
    expect(five.memo.draws['0:1']).toEqual([1, null, 4, 5, 2, null, 3, null]);
  });
});

describe('next season after promotion and relegation', () => {
  const srv = new TestServer();
  const ana = new Coach(srv, 'Ana', '1111');
  beforeAll(async () => { await srv.start(); await ana.register(); });
  afterAll(() => srv.dispose());

  it('keeps the divisions as worked out, even when a team has retired since', async () => {
    const T: number[] = [];
    for (let i = 0; i < 12; i++) T.push((await ana.ok('POST', '/teams', teamBody(`Team ${i + 1}`, 'orc', HYBRID_ID, times(7, lineman('orc'))))).id);
    const id = (await ana.ok('POST', '/competitions', {
      name: 'Divisions', rulesetId: HYBRID_ID, stages: [stage('round_robin', { groups: 2, groupFill: 'blocks' })], settings: { maxTeamsPerCoach: 0, requireConfirmation: false },
    })).id;
    for (const t of T) await ana.ok('POST', `/competitions/${id}/join`, { teamId: t });
    await ana.ok('POST', `/competitions/${id}/start`, { shuffle: false });
    let c = await ana.ok('GET', `/competitions/${id}`);
    const [top, bottom] = c.stages[0].groups.map((g: { teams: number[] }) => g.teams) as number[][];
    // every game goes to the team with the lower id
    for (let guard = 0; guard < 100; guard++) {
      c = await ana.ok('GET', `/competitions/${id}`);
      const open = c.matches.filter((m: any) => m.status === 'scheduled');
      if (!open.length) break;
      for (const m of open) await ana.ok('POST', `/matches/${m.id}/walkover`, { winner: Math.min(m.home.id, m.away.id) });
    }
    if (c.status !== 'finished') await ana.ok('POST', `/competitions/${id}/finish`);
    c = await ana.ok('GET', `/competitions/${id}`);
    expect(c.status).toBe('finished');
    // the bottom team of the top division retires before the next season
    await ana.ok('POST', `/teams/${top[5]}/action`, { type: 'retire_team' });
    const next = (await ana.ok('POST', `/competitions/${id}/next-season`, { name: 'Divisions 2', move: 1 })).id;
    await ana.ok('POST', `/competitions/${next}/start`);
    const n = await ana.ok('GET', `/competitions/${next}`);
    const [newTop, newBottom] = n.stages[0].groups.map((g: { teams: number[] }) => g.teams) as number[][];
    // the worst top team still playing goes down, the best bottom team comes up
    expect(newTop).toContain(bottom[0]);
    expect(newTop).not.toContain(top[4]);
    expect(newBottom).toContain(top[4]);
    expect(newTop).toHaveLength(5);
    expect(newBottom).toHaveLength(6);
  });
});
