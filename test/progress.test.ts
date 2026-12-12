/**
 * The stage engine, played to the end with random results: every format must finish, crown one
 * champion and rank every team, for every number of teams from 2 to 20.
 */
import { describe, expect, it } from 'vitest';
import {
  bracketOrder, emptyMemo, knockoutRule, ladderOrder, makeGroups, pairUp, qualifiers, seedTeams, stageProgress, tieState,
  type StageInput, type StageMatch, type StageMemo,
} from '../src/shared/progress.ts';
import { DEFAULT_SETTINGS, standings, type ResultRow } from '../src/shared/competition.ts';
import { FORMAT_TEMPLATES, cleanStage, describeStage, entrantsPerStage, formatOf, legacyStages, stage, validateStages, type StageConfig } from '../src/shared/stages.ts';

/** A seeded random number generator, so a failing case can be repeated. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

interface Sim { matches: StageMatch[]; memo: StageMemo; created: number; guard: number }

/** Plays a stage: creates what it asks for, decides every game at random, until it is finished. */
function play(cfg: StageConfig, groups: number[][], opts: { seed?: number; draws?: boolean; withdraw?: { after: number; team: number }; coachOf?: Record<number, number> } = {}) {
  const random = rng(opts.seed ?? 1);
  const sim: Sim = { matches: [], memo: emptyMemo(), created: 0, guard: 0 };
  const withdrawn: number[] = [];
  const input = (): StageInput => ({ cfg, scoring: { points: DEFAULT_SETTINGS.points }, groups, matches: sim.matches, memo: sim.memo, withdrawn, coachOf: opts.coachOf, random });
  let p = stageProgress(input());
  while (sim.guard++ < 500) {
    sim.memo = p.memo;
    for (const f of p.create) sim.matches.push({ id: ++sim.created, round: f.round, grp: f.grp, tie: f.tie, game: f.game, home: f.home, away: f.away, status: 'scheduled', result: null, decidedAt: null });
    const todo = sim.matches.filter((m) => m.status === 'scheduled');
    if (!todo.length) { p = stageProgress(input()); if (!p.create.length) break; continue; }
    for (const m of todo) {
      if (opts.withdraw && sim.created >= opts.withdraw.after && !withdrawn.includes(opts.withdraw.team)) withdrawn.push(opts.withdraw.team);
      const hs = Math.floor(random() * 4), as = Math.floor(random() * 4);
      const level = hs === as;
      const ko = knockoutRule(cfg, sim.memo, m, sim.matches.filter((x) => x.grp === m.grp && x.tie === m.tie));
      let winner: number | null = hs > as ? m.home : as > hs ? m.away : null;
      let decider: number | null = null;
      if (level && (!opts.draws || ko?.winnerOnDraw)) { decider = random() < 0.5 ? m.home : m.away; winner = decider; }
      if (ko?.aggregateBefore) {
        const agg = [ko.aggregateBefore[0] + hs, ko.aggregateBefore[1] + as];
        if (agg[0] === agg[1]) decider = random() < 0.5 ? m.home : m.away;
      }
      m.status = 'confirmed';
      m.result = { homeScore: hs, awayScore: as, homeCas: 0, awayCas: 0, winner, concededBy: null, decider, walkover: false };
      m.decidedAt = String(m.id).padStart(5, '0');
    }
    p = stageProgress(input());
  }
  return { p, sim, withdrawn };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Tie results: who lost each decided tie. */
function tieLosers(sim: Sim, cfg: StageConfig) {
  const byTie = new Map<string, StageMatch[]>();
  for (const m of sim.matches) byTie.set(`${m.grp}:${m.tie}`, [...(byTie.get(`${m.grp}:${m.tie}`) ?? []), m]);
  const losers: number[] = [];
  for (const [k, ms] of byTie) {
    const info = sim.memo.ties[k] ?? { games: cfg.games, type: cfg.seriesType, final: false };
    const st = tieState(ms, ms[0].home, ms[0].away, info, new Set());
    expect(st.decided, `tie ${k} undecided`).toBe(true);
    if (st.loser != null) losers.push(st.loser);
  }
  return losers;
}

describe('stage engine: every format runs to the end', () => {
  for (let n = 2; n <= 20; n++) {
    it(`${n} teams`, () => {
      // single elimination, each draw mode, with and without a third-place game
      for (const draw of ['bracket', 'reseed', 'redraw', 'sequential'] as const) {
        for (const thirdPlace of [false, true]) {
          const cfg = stage('single_elim', { draw, thirdPlace });
          const { p, sim } = play(cfg, [ids(n)], { seed: n * 7 + draw.length });
          expect(p.complete, `${draw} ${n}`).toBe(true);
          const g = p.groups[0];
          expect(g.champion).not.toBeNull();
          expect([...g.ranking].sort((a, b) => a - b)).toEqual(ids(n));
          const losers = tieLosers(sim, cfg);
          const lost = new Map<number, number>();
          for (const l of losers) lost.set(l, (lost.get(l) ?? 0) + 1);
          // everyone but the champion lost exactly one tie (plus the third-place game loser, once more)
          expect(lost.has(g.champion!)).toBe(false);
          const third = thirdPlace && n >= 4 ? 1 : 0;
          expect(losers.length).toBe(n - 1 + third);
          if (thirdPlace && n >= 4) expect(sim.matches.some((m) => m.tie === '3rd')).toBe(true);
        }
      }
      // double elimination, with and without the reset
      for (const grandFinalReset of [true, false]) {
        const cfg = stage('double_elim', { grandFinalReset });
        for (const seed of [1, 2, 3]) {
          const { p, sim } = play(cfg, [ids(n)], { seed: seed * 31 + n });
          expect(p.complete, `double ${n} seed ${seed}`).toBe(true);
          const g = p.groups[0];
          expect([...g.ranking].sort((a, b) => a - b)).toEqual(ids(n));
          const lost = new Map<number, number>();
          for (const l of tieLosers(sim, cfg)) lost.set(l, (lost.get(l) ?? 0) + 1);
          for (const t of ids(n)) {
            if (t === g.champion) expect(lost.get(t) ?? 0).toBeLessThanOrEqual(grandFinalReset ? 1 : 2);
            else expect(lost.get(t) ?? 0, `team ${t} of ${n}`).toBe(2 - (grandFinalReset ? 0 : (g.ranking[1] === t && (lost.get(t) ?? 0) === 1 ? 1 : 0)));
          }
          expect(sim.matches.length).toBeLessThanOrEqual(2 * n);
        }
      }
      // round robin in 1 to 4 groups, 1 or 2 legs
      for (const groups of [1, 2, 3, 4].filter((g) => n / g >= 2)) {
        for (const legs of [1, 2]) {
          const cfg = stage('round_robin', { groups, legs });
          const split = makeGroups(ids(n), groups, 'snake');
          const { p, sim } = play(cfg, split);
          expect(p.complete).toBe(true);
          const expected = split.reduce((t, g) => t + (g.length * (g.length - 1) / 2) * legs, 0);
          expect(sim.matches).toHaveLength(expected);
          p.groups.forEach((g, i) => expect([...g.ranking].sort((a, b) => a - b)).toEqual([...split[i]].sort((a, b) => a - b)));
        }
      }
      // Swiss: no rematches while unplayed pairings remain
      const rounds = Math.min(5, n - 1 - (n % 2 === 0 ? 0 : 0));
      const swiss = stage('swiss', { rounds: Math.max(1, Math.min(rounds, n % 2 ? n - 1 : n - 1)) });
      const { p: sp, sim: ss } = play(swiss, [ids(n)], { seed: n });
      expect(sp.complete).toBe(true);
      const pairs = ss.matches.map((m) => [m.home, m.away].sort((a, b) => a - b).join('-'));
      if (swiss.rounds <= Math.floor(n / 2)) expect(new Set(pairs).size, `rematch in a ${n}-team Swiss`).toBe(pairs.length);
      const byes = sp.memo.byes.map((b) => b.team);
      expect(new Set(byes).size).toBe(byes.length); // nobody gets two byes
      // page and stepladder
      if (n === 4) {
        const { p: pp, sim: ps } = play(stage('page'), [ids(4)]);
        expect(pp.complete).toBe(true);
        expect(ps.matches.map((m) => m.tie).sort()).toEqual(['p1', 'p2', 'p3', 'pf']);
      }
      if (n >= 3) {
        const { p: lp, sim: ls } = play(stage('stepladder'), [ids(n)]);
        expect(lp.complete).toBe(true);
        expect(ls.matches).toHaveLength(n - 1);
        expect(ls.matches.at(-1)!.home).toBe(1); // the top seed waits for the final, at home
      }
    });
  }
});

describe('stage engine details', () => {
  it('places seeds so the top two can only meet in the final', () => {
    expect(bracketOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(bracketOrder(4)).toEqual([1, 4, 2, 3]);
    const { sim } = play(stage('single_elim'), [ids(6)]);
    // 6 teams in a bracket of 8: seeds 1 and 2 get byes
    const r1 = sim.matches.filter((m) => m.round === 1).flatMap((m) => [m.home, m.away]);
    expect(r1).not.toContain(1);
    expect(r1).not.toContain(2);
    expect(r1.sort()).toEqual([3, 4, 5, 6]);
  });

  it('splits groups by snake or in blocks, and seeds by draw or Team Value', () => {
    expect(makeGroups(ids(8), 2, 'snake')).toEqual([[1, 4, 5, 8], [2, 3, 6, 7]]);
    expect(makeGroups(ids(7), 2, 'blocks')).toEqual([[1, 2, 3, 4], [5, 6, 7]]);
    expect(seedTeams([1, 2, 3], 'tv', { tv: { 1: 500, 2: 900, 3: 700 } })).toEqual([2, 3, 1]);
    expect(seedTeams([1, 2, 3], 'signup')).toEqual([1, 2, 3]);
    expect(seedTeams(ids(10), 'random', { random: rng(3) }).sort((a, b) => a - b)).toEqual(ids(10));
  });

  it('takes group winners first, then runners-up, then the best of the next place', () => {
    const groups = [
      { teams: [1, 2, 3], ranking: [1, 2, 3], champion: 1, complete: true, table: standings([1, 2, 3], [r(1, 2, 2, 0), r(1, 3, 1, 0), r(2, 3, 1, 1)]) },
      { teams: [4, 5, 6], ranking: [4, 5, 6], champion: 4, complete: true, table: standings([4, 5, 6], [r(4, 5, 1, 0), r(4, 6, 1, 0), r(5, 6, 0, 3)]) },
    ];
    expect(qualifiers(groups, 1, 0)).toEqual([1, 4]);
    expect(qualifiers(groups, 1, 1)).toEqual([1, 4, 2]); // 2 drew a game; 5 lost both
    expect(qualifiers(groups, 2, 0, [4])).toEqual([1, 5, 2, 6]);
  });

  it('pairs a two-legged tie on aggregate, then on the team named after extra time', () => {
    const cfg = stage('single_elim', { games: 2, seriesType: 'aggregate' });
    const m = (id: number, game: number, home: number, away: number, hs: number, as: number, decider: number | null = null): StageMatch =>
      ({ id, round: 1, grp: 0, tie: 'r1-0', game, home, away, status: 'confirmed', result: { homeScore: hs, awayScore: as, homeCas: 0, awayCas: 0, winner: hs > as ? home : as > hs ? away : null, concededBy: null, decider, walkover: false }, decidedAt: null });
    const info = { games: 2, type: 'aggregate' as const, final: false };
    expect(tieState([m(1, 1, 1, 2, 2, 0)], 1, 2, info, new Set()).next).toBe(2);
    expect(tieState([m(1, 1, 1, 2, 2, 0), m(2, 2, 2, 1, 1, 0)], 1, 2, info, new Set()).winner).toBe(1); // 2-1 on aggregate
    expect(tieState([m(1, 1, 1, 2, 2, 0), m(2, 2, 2, 1, 2, 0)], 1, 2, info, new Set()).next).toBe(3); // level, nobody named: replay
    expect(tieState([m(1, 1, 1, 2, 2, 0), m(2, 2, 2, 1, 2, 0, 2)], 1, 2, info, new Set()).winner).toBe(2);
    const rule = knockoutRule(cfg, { ...emptyMemo(), ties: { '0:r1-0': info } }, m(2, 2, 2, 1, 0, 0), [m(1, 1, 1, 2, 2, 0)]);
    expect(rule).toMatchObject({ aggregateBefore: [0, 2], winnerOnDraw: false, game: 2 });
    expect(knockoutRule(stage('round_robin'), emptyMemo(), m(3, 1, 1, 2, 0, 0), [])).toBeNull();
    // best of three: first to two wins; a draw counts for nobody
    const bo3 = { games: 3, type: 'best_of' as const, final: false };
    expect(tieState([m(1, 1, 1, 2, 1, 1), m(2, 2, 2, 1, 1, 0)], 1, 2, bo3, new Set())).toMatchObject({ decided: false, next: 3, wins: [0, 1] });
    expect(tieState([m(1, 1, 1, 2, 0, 1), m(2, 2, 2, 1, 1, 0)], 1, 2, bo3, new Set())).toMatchObject({ decided: true, winner: 2 });
    // a team that withdraws loses the tie
    expect(tieState([], 1, 2, bo3, new Set([1]))).toMatchObject({ decided: true, winner: 2 });
  });

  it('plays best-of-three series and a best-of-five final to the end, draws and all', () => {
    const cfg = stage('single_elim', { games: 3, finalGames: 5 });
    const { p, sim } = play(cfg, [ids(8)], { draws: true, seed: 9 });
    expect(p.complete).toBe(true);
    const final = Object.entries(sim.memo.ties).find(([, t]) => t.final)!;
    expect(final[1].games).toBe(5);
    const finalGames = sim.matches.filter((m) => `${m.grp}:${m.tie}` === final[0]);
    expect(finalGames.length).toBeGreaterThanOrEqual(3);
    // home alternates within a series
    expect(finalGames[1].home).toBe(finalGames[0].away);
  });

  it('runs a College World Series bracket: two double-elimination groups of four', () => {
    const cfg = stage('double_elim', { groups: 2 });
    const { p, sim } = play(cfg, makeGroups(ids(8), 2, 'snake'), { seed: 4 });
    expect(p.complete).toBe(true);
    expect(p.groups.map((g) => g.champion)).not.toContain(null);
    for (const grp of [0, 1]) {
      const n = sim.matches.filter((m) => m.grp === grp).length;
      expect(n).toBeGreaterThanOrEqual(6); // 6 games, 7 if the "if necessary" game is needed
      expect(n).toBeLessThanOrEqual(7);
    }
  });

  it('gives a withdrawn team\'s ties to its opponents and leaves it out of later rounds', () => {
    const { p, withdrawn } = play(stage('single_elim'), [ids(8)], { withdraw: { after: 2, team: 1 }, seed: 5 });
    expect(withdrawn).toEqual([1]);
    expect(p.complete).toBe(true);
    expect(p.groups[0].champion).not.toBe(1);
    const sw = play(stage('swiss', { rounds: 3 }), [ids(6)], { withdraw: { after: 3, team: 6 }, seed: 2 });
    expect(sw.p.complete).toBe(true);
    expect(sw.p.groups[0].ranking.at(-1)).toBe(6);
    expect(sw.sim.matches.filter((m) => m.round === 3 && (m.home === 6 || m.away === 6))).toHaveLength(0);
  });

  it('plays on through withdrawals in every bracket and draw', () => {
    for (const draw of ['bracket', 'reseed', 'redraw'] as const) {
      for (let team = 1; team <= 6; team++) {
        const r = play(stage('single_elim', { draw, thirdPlace: true }), [ids(6)], { withdraw: { after: 1, team }, seed: team });
        expect(r.p.complete, `${draw} without ${team}`).toBe(true);
        expect(r.p.groups[0].champion).not.toBe(team);
      }
    }
    for (let team = 1; team <= 5; team++) {
      const d = play(stage('double_elim'), [ids(5)], { withdraw: { after: 3, team }, seed: team });
      expect(d.p.complete).toBe(true);
      expect(d.p.groups[0].champion).not.toBe(team);
      const page = play(stage('page'), [ids(4)], { withdraw: { after: 1, team: Math.min(team, 4) }, seed: team });
      expect(page.p.complete).toBe(true);
      const step = play(stage('stepladder'), [ids(5)], { withdraw: { after: 1, team }, seed: team });
      expect(step.p.complete).toBe(true);
    }
    // a group of one is decided before it starts
    const one = stageProgress({ cfg: stage('single_elim'), scoring: { points: DEFAULT_SETTINGS.points }, groups: [[7]], matches: [], memo: emptyMemo(), withdrawn: [] });
    expect(one).toMatchObject({ complete: true, create: [] });
    expect(one.groups[0].champion).toBe(7);
    const oneD = stageProgress({ cfg: stage('double_elim'), scoring: { points: DEFAULT_SETTINGS.points }, groups: [[7]], matches: [], memo: emptyMemo(), withdrawn: [] });
    expect(oneD.groups[0].champion).toBe(7);
  });

  it('settles a tie both teams left, and caps endless replays', () => {
    const info = { games: 3, type: 'best_of' as const, final: false };
    expect(tieState([], 1, 2, info, new Set([1, 2]))).toMatchObject({ decided: true, winner: null, loser: null });
    expect(tieState([], 1, 2, info, new Set([1]))).toMatchObject({ winner: 2, loser: 1 });
    const g = (n: number, hs: number, as: number, home = n % 2 ? 1 : 2): StageMatch => ({
      id: n, round: 1, grp: 0, tie: 't', game: n, home, away: home === 1 ? 2 : 1, status: 'confirmed', decidedAt: null,
      result: { homeScore: hs, awayScore: as, homeCas: 0, awayCas: 0, winner: hs > as ? home : as > hs ? (home === 1 ? 2 : 1) : null, concededBy: null, decider: null, walkover: false },
    });
    // seven draws in a best of three: the higher seed goes through
    expect(tieState(Array.from({ length: 7 }, (_, i) => g(i + 1, 1, 1)), 1, 2, info, new Set())).toMatchObject({ decided: true, winner: 1 });
    // two legs level on aggregate with no team named: replayed, then the higher seed after three replays
    const agg = { games: 2, type: 'aggregate' as const, final: false };
    expect(tieState([g(1, 1, 1), g(2, 0, 0)], 1, 2, agg, new Set()).next).toBe(3);
    expect(tieState([1, 2, 3, 4, 5].map((n) => g(n, 0, 0)), 1, 2, agg, new Set())).toMatchObject({ decided: true, winner: 1 });
    expect(tieState([g(1, 0, 2), g(2, 1, 0)], 1, 2, agg, new Set())).toMatchObject({ decided: true, winner: 2 });
  });

  it('values a Swiss bye as the stage says', () => {
    for (const byePoints of ['win', 'draw', 'none'] as const) {
      const r = play(stage('swiss', { rounds: 2, byePoints }), [ids(5)], { seed: 3 });
      expect(r.p.complete).toBe(true);
      const bye = r.p.memo.byes[0];
      const row = r.p.groups[0].table!.find((x) => x.teamId === bye.team)!;
      expect(row.byes).toBe(1);
    }
  });

  it('keeps a coach\'s two teams apart in a Swiss when it can', () => {
    const { sim } = play(stage('swiss', { rounds: 3 }), [ids(6)], { coachOf: { 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3 }, seed: 8 });
    const same = sim.matches.filter((m) => Math.ceil(m.home / 2) === Math.ceil(m.away / 2));
    expect(same).toHaveLength(0);
  });

  it('pairs without rematches by searching, and falls back when it must', () => {
    expect(pairUp([1, 2, 3, 4], (a, b) => (a + b === 3 ? 2 : 0))).toEqual([[1, 3], [2, 4]]);
    expect(pairUp([1, 2], () => 9)).toEqual([[1, 2]]);
  });

  it('moves a winning ladder challenger up, by leapfrog or swap', () => {
    const m = (id: number, home: number, away: number, winner: number): StageMatch =>
      ({ id, round: null, grp: 0, tie: 'ladder', game: 1, home, away, status: 'confirmed', result: { homeScore: 1, awayScore: 0, homeCas: 0, awayCas: 0, winner, concededBy: null, decider: null, walkover: false }, decidedAt: `t${id}` });
    const base = { groups: [[1, 2, 3, 4, 5]], withdrawn: [] as number[] };
    expect(ladderOrder({ ...base, cfg: stage('ladder'), matches: [m(1, 4, 2, 4)] })).toEqual([1, 4, 2, 3, 5]);
    expect(ladderOrder({ ...base, cfg: stage('ladder', { ladderMove: 'swap' }), matches: [m(1, 4, 2, 4)] })).toEqual([1, 4, 3, 2, 5]);
    expect(ladderOrder({ ...base, cfg: stage('ladder'), matches: [m(1, 4, 2, 2)] })).toEqual([1, 2, 3, 4, 5]); // defender held
    expect(ladderOrder({ ...base, withdrawn: [1], cfg: stage('ladder'), matches: [] })).toEqual([2, 3, 4, 5, 1]);
    const lp = stageProgress({ cfg: stage('ladder'), scoring: { points: DEFAULT_SETTINGS.points }, groups: [[1, 2, 3]], matches: [m(1, 3, 1, 3)], memo: emptyMemo(), withdrawn: [] });
    expect(lp.groups[0].ranking).toEqual([3, 1, 2]);
    expect(lp.complete).toBe(false);
    const op = stageProgress({ cfg: stage('open', { minGames: 1 }), scoring: { points: DEFAULT_SETTINGS.points }, groups: [[1, 2, 3]], matches: [m(1, 3, 1, 3)], memo: emptyMemo(), withdrawn: [] });
    expect(op.groups[0].ranking).toEqual([3, 1, 2]); // 2 has not played: ranked last
  });
});

const r = (home: number, away: number, hs: number, as: number): ResultRow => ({ home, away, homeScore: hs, awayScore: as, homeCas: 0, awayCas: 0 });

describe('tables: bonus points and tie-breakers', () => {
  it('adds bonus points and takes points off a team that concedes', () => {
    const bonus = { tdAt: 3, td: 1, casAt: 3, cas: 1, cleanSheet: 0, narrowLoss: 1, concede: 1 };
    const t = standings([1, 2, 3], [
      { ...r(1, 2, 3, 2), homeCas: 3 }, // 1: win 3 + td bonus + cas bonus; 2: narrow loss bonus
      { ...r(3, 2, 0, 2), concededBy: 3 }, // 3 conceded: loss, minus 1
    ], { win: 3, draw: 1, loss: 0 }, { bonus });
    const row = (id: number) => t.find((s) => s.teamId === id)!;
    expect(row(1)).toMatchObject({ points: 5, bonus: 2 });
    expect(row(2)).toMatchObject({ points: 4, bonus: 1 });
    expect(row(3)).toMatchObject({ points: -1, bonus: -1 });
  });

  it('breaks ties in the order chosen: head to head among the tied teams, strength of schedule…', () => {
    // 1 and 2 both win twice; 2 beat 1
    const res = [r(2, 1, 1, 0), r(1, 3, 5, 0), r(1, 4, 5, 0), r(2, 3, 1, 0), r(4, 2, 1, 0)];
    // 1 has the better TD difference, but 2 wins head to head
    expect(standings([1, 2, 3, 4], res).map((s) => s.teamId).slice(0, 2)).toEqual([1, 2]);
    expect(standings([1, 2, 3, 4], res, undefined, { tiebreakers: ['h2h', 'td_diff'] }).map((s) => s.teamId).slice(0, 2)).toEqual([2, 1]);
    const sos = standings([1, 2, 3, 4], res, undefined, { tiebreakers: ['sos'] });
    expect(sos.find((s) => s.teamId === 1)!.sos).toBeGreaterThan(0);
    // a withdrawn team goes to the bottom; seed order settles the rest
    expect(standings([1, 2], [], undefined, { withdrawn: [1] }).map((s) => s.teamId)).toEqual([2, 1]);
    expect(standings([1, 2], [], undefined, { seedOrder: [2, 1] }).map((s) => s.teamId)).toEqual([2, 1]);
    // walkovers count, without bonus points; a bye counts its points but no game
    const w = standings([1, 2], [{ ...r(1, 2, 2, 0), walkover: true, concededBy: 2 }], undefined, { bonus: { tdAt: 1, td: 5, casAt: 0, cas: 0, cleanSheet: 0, narrowLoss: 0, concede: 1 }, byes: [{ team: 2, points: 3 }] });
    expect(w.find((s) => s.teamId === 1)).toMatchObject({ points: 3, bonus: 0 });
    expect(w.find((s) => s.teamId === 2)).toMatchObject({ points: 2, byes: 1, played: 1 });
  });
});

describe('tables: the BB2025 options', () => {
  it('gives a clean-sheet bonus, can keep bonus points out of the total, scores a loss for both, and applies deductions', () => {
    const bonus = { tdAt: 3, td: 1, casAt: 0, cas: 0, cleanSheet: 1, narrowLoss: 0, concede: 0 };
    const res = [r(1, 2, 3, 0), { ...r(1, 3, 0, 0), bothLose: true, walkover: true }];
    const inPoints = standings([1, 2, 3], res, undefined, { bonus });
    expect(inPoints.find((s) => s.teamId === 1)).toMatchObject({ points: 5, bonus: 2, lost: 1 });
    expect(inPoints.find((s) => s.teamId === 3)).toMatchObject({ points: 0, lost: 1 });
    // every tie-breaker can be chosen; an unknown one changes nothing
    const tb = (t: string) => standings([1, 2, 3], res, undefined, { tiebreakers: [t as 'wins'] }).length;
    for (const t of ['cas_for', 'td_against', 'wins', 'td_for', 'cas_diff', 'nonsense']) expect(tb(t)).toBe(3);
    const tiebreakOnly = standings([1, 2, 3], res, undefined, { bonus, bonusInPoints: false, tiebreakers: ['bonus'] });
    expect(tiebreakOnly.find((s) => s.teamId === 1)).toMatchObject({ points: 3, bonus: 2 });
    const docked = standings([1, 2, 3], res, undefined, { adjust: { 1: -3 } });
    expect(docked.find((s) => s.teamId === 1)!.points).toBe(0);
  });
});

describe('stage settings', () => {
  it('cleans what is stored and fills in sensible values', () => {
    expect(cleanStage({ type: 'nonsense', groups: 99, games: 0 })).toMatchObject({ type: 'round_robin', groups: 32, games: 1 });
    expect(cleanStage({ type: 'swiss', groups: 4 }).groups).toBe(1); // only group stages and brackets have groups
    expect(cleanStage({ type: 'single_elim' }, 1)).toMatchObject({ qualifyPerGroup: 2, seeding: 'rank' });
    expect(cleanStage({ type: 'single_elim', qualifyPerGroup: 4 }, 0).qualifyPerGroup).toBe(0); // the first stage takes everyone
    expect(legacyStages('knockout')[0]).toMatchObject({ type: 'single_elim', draw: 'sequential' });
    expect(legacyStages('open')[0].type).toBe('open');
    expect(legacyStages('league', 2)[0]).toMatchObject({ type: 'round_robin', legs: 2 });
    expect(formatOf([stage('round_robin')])).toBe('league');
    expect(formatOf([stage('single_elim')])).toBe('knockout');
    expect(formatOf([stage('swiss')])).toBe('swiss');
    expect(formatOf([stage('round_robin'), stage('single_elim')])).toBe('staged');
  });

  it('refuses formats that cannot be played, with the reason', () => {
    expect(validateStages([])).toEqual(['Add at least one stage.']);
    const page = [stage('round_robin'), stage('page', { qualifyPerGroup: 3 })];
    expect(validateStages(page, 8).join(' ')).toMatch(/exactly 4 teams/);
    expect(validateStages([stage('round_robin', { groups: 4 })], 6).join(' ')).toMatch(/cannot fill 4 groups/);
    expect(validateStages([stage('swiss', { rounds: 6 })], 6).join(' ')).toMatch(/at most 5 Swiss rounds/);
    expect(validateStages([stage('round_robin', { groups: 2 }), stage('single_elim', { qualifyPerGroup: 5 })], 8).join(' ')).toMatch(/smallest group/);
    expect(validateStages([stage('round_robin', { groups: 2 }), stage('single_elim', { qualifyPerGroup: 1, qualifyExtra: 2 })], 8).join(' ')).toMatch(/fewer than 2/);
    expect(validateStages([stage('round_robin'), stage('single_elim', { qualifyPerGroup: 2, qualifyExtra: 1 })], 8).join(' ')).toMatch(/several groups/);
    expect(validateStages([stage('single_elim', { games: 2 })]).join(' ')).toMatch(/odd number/);
    expect(validateStages([stage('stepladder')], 2).join(' ')).toMatch(/at least 3/);
    expect(validateStages([stage('single_elim')], 1).join(' ')).toMatch(/at least 2 teams/);
    expect(validateStages([stage('open')], 1)).toEqual([]); // open play can start with anyone
    expect(validateStages(Array.from({ length: 7 }, () => stage('round_robin'))).join(' ')).toMatch(/At most 6 stages/);
    expect(validateStages([stage('single_elim', { finalGames: 2 })]).join(' ')).toMatch(/best-of final needs an odd number/);
    expect(validateStages([stage('round_robin', { groups: 2 }), stage('single_elim', { qualifyPerGroup: 4, qualifyExtra: 1 })], 8).join(' ')).toMatch(/no next place/);
  });

  it('describes each kind of stage in plain words', () => {
    const d = (s: StageConfig, i = 0, prev = 1) => describeStage(s, i, prev);
    expect(d(stage('swiss', { rounds: 1, byePoints: 'none' }))).toMatch(/^1 Swiss round, .*a bye is worth nothing/);
    expect(d(stage('swiss', { byePoints: 'draw' }))).toMatch(/a bye is worth a draw/);
    expect(d(stage('open', { maxGamesPerPair: 1, maxGamesPerTeam: 6, minGames: 3 }))).toMatch(/at most 1 game per pair, at most 6 games per team, 3 games to be ranked/);
    expect(d(stage('ladder', { challengeRange: 1, ladderMove: 'swap' }))).toMatch(/up to 1 place above; a winning challenger swaps places/);
    expect(d(stage('double_elim', { grandFinalReset: false, groups: 2, groupFill: 'blocks' }))).toMatch(/2 groups \(filled in seed order\), double elimination, one-game grand final/);
    expect(d(stage('single_elim', { qualifyPerGroup: 2, qualifyExtra: 2, games: 3, finalGames: 5 }), 1, 4)).toMatch(/^The top 2 of each group and the 2 best teams in the next place go through.*best of 3, the final best of 5/);
    expect(d(stage('single_elim', { games: 2, seriesType: 'aggregate', finalGames: 2, finalSeriesType: 'aggregate' }))).toMatch(/each tie 2 legs, most touchdowns on aggregate;/);
    expect(d(stage('page'))).toMatch(/Page playoff/);
    expect(d(stage("stepladder"))).toMatch(/^Stepladder/);
    expect(d(stage('open'))).not.toMatch(/seeding/);
  });

  it('cleans stage settings from untrusted input', () => {
    expect(cleanStage('nonsense')).toMatchObject({ type: 'round_robin', seeding: 'random', qualifyPerGroup: 0 });
    expect(cleanStage({ type: 'swiss', groups: 4 }, 1)).toMatchObject({ groups: 1, seeding: 'rank', qualifyPerGroup: 2 });
    expect(cleanStage({ type: 'single_elim', games: 99, name: 7 })).toMatchObject({ games: 7, finalGames: 7, name: '' });
  });

  it('has templates that all work for the team counts they suit, and describes every stage', () => {
    const counts: Record<string, number> = { cws: 8, 'ncaa-baseball': 32, 'world-cup': 16, 'champions-league': 8, 'divisions-playoffs': 8 };
    for (const t of FORMAT_TEMPLATES) {
      const n = counts[t.id] ?? 8;
      expect(validateStages(t.stages, n), t.id).toEqual([]);
      t.stages.forEach((s, i) => expect(describeStage(s, i, t.stages[i - 1]?.groups).length).toBeGreaterThan(10));
    }
    expect(entrantsPerStage(FORMAT_TEMPLATES.find((t) => t.id === 'ncaa-baseball')!.stages, 32)).toEqual([32, 8, 4, 2]);
  });
});

describe('spreadBracket', () => {
  it('moves group-mates into different halves, swapping only teams of the same place', async () => {
    const { spreadBracket, bracketOrder } = await import('../src/shared/progress.ts');
    // seeds 1-4 are the winners of groups 0-3, seeds 5-8 the runners-up of groups 0-3
    const grp = (t: number) => (t - 1) % 4;
    const tier = (t: number) => (t <= 4 ? 0 : 1);
    const seeded = spreadBracket([1, 2, 3, 4, 5, 6, 7, 8], tier, (a, b) => (grp(a) === grp(b) ? 1 : 0));
    const slots = bracketOrder(8).map((s) => seeded[s - 1]);
    for (const half of [slots.slice(0, 4), slots.slice(4)]) expect(new Set(half.map(grp)).size).toBe(4);
    expect(seeded.slice(0, 4).every((t) => t <= 4)).toBe(true);
  });
  it('leaves a bracket alone when nothing conflicts, and keeps byes where they were', async () => {
    const { spreadBracket } = await import('../src/shared/progress.ts');
    expect(spreadBracket([1, 2, 3, 4, 5], () => 0, () => 0)).toEqual([1, 2, 3, 4, 5]);
    // two teams of one coach drawn together in round one are split up
    const coach = (t: number) => (t === 1 || t === 4 ? 'x' : String(t));
    const out = spreadBracket([1, 2, 3, 4], () => 0, (a, b) => (coach(a) === coach(b) ? 1 : 0));
    expect(out).toHaveLength(4);
    const firstRound = [[out[0], out[3]], [out[1], out[2]]];
    expect(firstRound.some((p) => p.includes(1) && p.includes(4))).toBe(false);
  });
});

describe('random redraws', () => {
  it('keep two teams of one coach apart where they can', () => {
    const coachOf: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4 };
    let clashes = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const avoidSameCoach of [true, false]) {
        const { sim } = play(stage('single_elim', { draw: 'redraw', avoidSameCoach }), [ids(8)], { seed, coachOf });
        // the quarter-finals were drawn in seed order; the semi-finals were drawn at random
        const semis = sim.matches.filter((m) => m.round === 2);
        expect(semis).toHaveLength(2);
        const clash = semis.filter((m) => coachOf[m.home] === coachOf[m.away]).length;
        if (avoidSameCoach) expect(clash, `seed ${seed}`).toBe(0);
        else clashes += clash;
      }
    }
    expect(clashes).toBeGreaterThan(0);
  });
});

describe('stage and settings details', () => {
  it('describes and cleans the open-play limits, play-offs and squads', async () => {
    const { cleanSettings } = await import('../src/shared/competition.ts');
    const o = cleanStage({ type: 'open', maxInARow: 2, maxTvGap: 150, declineIsLoss: true }, 0);
    expect(describeStage(o, 0)).toContain('never the same opponent more than 2 games in a row, at most 150k Team Value apart, declining a challenge gives the challenger a walkover');
    expect(cleanStage({ type: 'single_elim' }, 1).playoff).toBe(true);
    expect(cleanStage({ type: 'single_elim', playoff: false }, 1).playoff).toBe(false);
    expect(cleanStage({ type: 'round_robin', playoff: true }, 1).playoff).toBe(false);
    expect(describeStage(cleanStage({ type: 'page' }, 1), 1)).toContain('play-off games');
    expect(FORMAT_TEMPLATES.find((t) => t.id === 'league-playoffs')!.stages.map((x) => x.playoff)).toEqual([false, true]);
    const set = cleanSettings({ playoffWinnings: 9, squads: [{ name: ' Reds ', teamIds: [1, 2, 'x'] }, { name: 'Blues', teamIds: [2, 3] }, { name: '', teamIds: [4] }, { name: 'Empty', teamIds: [2] }, null] });
    expect(set.playoffWinnings).toBe(3);
    expect(set.squads).toEqual([{ name: 'Reds', teamIds: [1, 2] }, { name: 'Blues', teamIds: [3] }]);
    expect(cleanSettings({}).playoffWinnings).toBe(1);
    expect(cleanSettings({ squads: 'no' }).squads).toEqual([]);
  });
});


describe('promotion and relegation', () => {
  it('moves the bottom teams down and the top teams up through every division', async () => {
    const { promoteRelegate } = await import('../src/shared/progress.ts');
    expect(promoteRelegate([[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]], 1)).toEqual([[1, 2, 3, 5], [4, 6, 7, 9], [8, 10, 11, 12]]);
    expect(promoteRelegate([[1, 2, 3, 4], [5, 6, 7, 8]], 2)).toEqual([[1, 2, 5, 6], [3, 4, 7, 8]]);
    expect(promoteRelegate([[1, 2], [3, 4]], 0)).toEqual([[1, 2], [3, 4]]);
  });
});

describe('squad table', () => {
  it('ranks squads on points, then touchdown and casualty difference, then name', async () => {
    const { squadStandings } = await import('../src/shared/competition.ts');
    const row = (teamId: number, points: number, tdFor = 0, casFor = 0) => ({ teamId, played: 1, won: 0, drawn: 0, lost: 0, tdFor, tdAgainst: 0, casFor, casAgainst: 0, points, bonus: 0, byes: 0, sos: 0 });
    const table = [row(1, 3, 1), row(2, 3, 2), row(3, 3, 1, 2), row(4, 3, 1, 1), row(5, 3, 1, 1)];
    const q = squadStandings([{ name: 'E', teamIds: [5] }, { name: 'A', teamIds: [1] }, { name: 'B', teamIds: [2] }, { name: 'C', teamIds: [3] }, { name: 'D', teamIds: [4, 99] }], table);
    expect(q.map((x) => x.name)).toEqual(['B', 'C', 'D', 'E', 'A']);
  });
});

describe('final order', () => {
  it('ranks the last stage first, then those out earlier, then teams that withdrew', async () => {
    const { finalOrder } = await import('../src/shared/progress.ts');
    // groups of 3, then a final between the two group winners
    expect(finalOrder([[[1, 2, 3], [4, 5, 6]], [[4, 1]]], [6])).toEqual([4, 1, 2, 5, 3, 6]);
    expect(finalOrder([], [9])).toEqual([9]);
  });
});
