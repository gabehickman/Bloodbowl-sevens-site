/**
 * How a stage moves on: which games to make next, when it is finished, and the order its teams
 * finish in. Pure functions of the stage's settings, its teams and the results so far, so the
 * server can call stageProgress() after every result and simply create whatever it returns.
 *
 * Anything decided by chance (a random draw for a round) is returned in `memo` and stored, so the
 * same answer comes back every time.
 */
import { standings, type Bonus, type CompetitionSettings, type ResultRow, type Standing, type Tiebreaker } from './competition.ts';
import { isElimination, type SeriesType, type StageConfig } from './stages.ts';

export type MatchStatus = 'scheduled' | 'submitted' | 'confirmed' | 'forfeit' | 'void';

export interface StageResult {
  homeScore: number; awayScore: number; homeCas: number; awayCas: number;
  /** Team that won the game, including one picked after a drawn knockout game. */
  winner: number | null;
  concededBy: number | null;
  /** Team named as winning a level knockout game or aggregate (extra time, shoot-out). */
  decider: number | null;
  walkover: boolean;
  /** A double forfeit: a loss for both teams. */
  bothLose?: boolean;
}

export interface StageMatch {
  id: number;
  /** Round within the stage, from 1 (null for open play and ladder challenges). */
  round: number | null;
  grp: number;
  tie: string;
  game: number;
  home: number;
  away: number;
  status: MatchStatus;
  result: StageResult | null;
  decidedAt: string | null;
}

export interface Bye { round: number; team: number; grp: number }
export interface TieInfo { games: number; type: SeriesType; final: boolean }

/** What a stage has decided so far that cannot be worked out again: draws, byes, series lengths. */
export interface StageMemo {
  byes: Bye[];
  /** Slots of each drawn round, `${grp}:${round}` (null = a bye); `${grp}:3rd` for the third-place game. */
  draws: Record<string, (number | null)[]>;
  ties: Record<string, TieInfo>;
}
export const emptyMemo = (): StageMemo => ({ byes: [], draws: {}, ties: {} });

export interface Scoring { points: CompetitionSettings['points']; bonus?: Bonus; tiebreakers?: Tiebreaker[]; bonusInPoints?: boolean; adjust?: Record<number, number> }

export interface StageInput {
  cfg: StageConfig;
  scoring: Scoring;
  /** The stage's teams by group, each in seed order. */
  groups: number[][];
  matches: StageMatch[];
  memo: StageMemo;
  withdrawn: number[];
  coachOf?: Record<number, number>;
  random?: () => number;
}

export interface NewFixture { grp: number; round: number | null; tie: string; game: number; home: number; away: number }

export interface GroupProgress {
  /** Seeded teams. */
  teams: number[];
  /** Every team, best first. For a ladder, the ladder itself. */
  ranking: number[];
  table: Standing[] | null;
  champion: number | null;
  complete: boolean;
}

export interface StageProgress {
  create: NewFixture[];
  memo: StageMemo;
  complete: boolean;
  groups: GroupProgress[];
}

const decided = (m: StageMatch) => (m.status === 'confirmed' || m.status === 'forfeit') && !!m.result;
const pending = (m: StageMatch) => m.status === 'scheduled' || m.status === 'submitted';
const live = (m: StageMatch) => m.status !== 'void';

export const toResultRow = (m: StageMatch): ResultRow => ({
  home: m.home, away: m.away, homeScore: m.result!.homeScore, awayScore: m.result!.awayScore,
  homeCas: m.result!.homeCas, awayCas: m.result!.awayCas, concededBy: m.result!.concededBy, walkover: m.result!.walkover, bothLose: m.result!.bothLose,
});

/** Seed positions of a bracket of `size` (a power of two): 1, 16, 8, 9, 5, 12, 4, 13… so 1 and 2 can only meet in the final. */
export function bracketOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export const nextPow2 = (n: number) => { let s = 1; while (s < n) s *= 2; return s; };

/**
 * Every team's final place in a competition: the last stage's ranking first (group winners, then
 * runners-up…), then the teams knocked out in each earlier stage in their order there; teams that
 * withdrew come last.
 */
export function finalOrder(stages: number[][][], withdrawn: number[] = []): number[] {
  const out = new Set(withdrawn);
  const seen = new Set<number>();
  const order: number[] = [];
  for (let i = stages.length - 1; i >= 0; i--) {
    const groups = stages[i];
    const longest = Math.max(0, ...groups.map((g) => g.length));
    for (let place = 0; place < longest; place++) {
      for (const g of groups) {
        const t = g[place];
        if (t != null && !seen.has(t) && !out.has(t)) { seen.add(t); order.push(t); }
      }
    }
  }
  for (const t of withdrawn) if (!seen.has(t)) order.push(t);
  return order;
}

/**
 * Divisions for the next season: the bottom `move` teams of each division go down one, the top
 * `move` of each go up one (division 0 is the top). Each list is a final ranking, best first.
 */
export function promoteRelegate(rankings: number[][], move: number): number[][] {
  if (move <= 0) return rankings.map((r) => [...r]);
  return rankings.map((r, d) => {
    const stay = r.slice(d > 0 ? move : 0, d < rankings.length - 1 ? r.length - move : r.length);
    const down = d > 0 ? rankings[d - 1].slice(-move) : [];
    const up = d < rankings.length - 1 ? rankings[d + 1].slice(0, move) : [];
    return [...down, ...stay, ...up];
  });
}

/**
 * Rearranges a seed list so that teams which should not meet early (from the same group, or of the
 * same coach) sit in different parts of the bracket, as the World Cup draw keeps group-mates apart
 * until the final. Only teams of the same tier swap places (a group winner with another group
 * winner, a runner-up with another runner-up), so every tier still meets the tier it was drawn
 * against. `conflict` scores how much two teams should be kept apart (0 = not at all).
 */
export function spreadBracket(seeded: number[], tierOf: (id: number) => number, conflict: (a: number, b: number) => number): number[] {
  const size = nextPow2(seeded.length);
  const order = bracketOrder(size);
  const slots = order.map((s) => seeded[s - 1] ?? null);
  const levels = Math.log2(size);
  // two slots meet in the round given by the highest bit in which they differ; the final costs nothing
  const weight = (i: number, j: number) => { const lvl = Math.floor(Math.log2(i ^ j)) + 1; return lvl >= levels ? 0 : 4 ** (levels - lvl); };
  const costOf = (k: number) => {
    let sum = 0;
    const a = slots[k];
    if (a == null) return 0;
    for (let j = 0; j < size; j++) { const b = slots[j]; if (j !== k && b != null) sum += conflict(a, b) * weight(k, j); }
    return sum;
  };
  for (let improved = true, guard = 0; improved && guard < 200; guard++) {
    improved = false;
    for (let i = 0; i < size && !improved; i++) {
      for (let j = i + 1; j < size && !improved; j++) {
        const a = slots[i];
        const b = slots[j];
        if (a == null || b == null || tierOf(a) !== tierOf(b)) continue;
        const before = costOf(i) + costOf(j);
        [slots[i], slots[j]] = [b, a];
        if (costOf(i) + costOf(j) < before) improved = true;
        else [slots[i], slots[j]] = [a, b];
      }
    }
  }
  const out = [...seeded];
  order.forEach((s, i) => { if (slots[i] != null) out[s - 1] = slots[i]!; });
  return out;
}

/** Splits seeded teams into groups: snake (1-2-3-4, 8-7-6-5…) keeps them balanced; blocks fills each in turn. */
export function makeGroups(ids: number[], groups: number, fill: 'snake' | 'blocks'): number[][] {
  const g = Math.max(1, Math.min(groups, ids.length || 1));
  const out: number[][] = Array.from({ length: g }, () => []);
  if (fill === 'blocks') {
    let at = 0;
    for (let i = 0; i < g; i++) {
      const size = Math.floor(ids.length / g) + (i < ids.length % g ? 1 : 0);
      out[i].push(...ids.slice(at, at + size));
      at += size;
    }
    return out;
  }
  ids.forEach((id, i) => {
    const row = Math.floor(i / g);
    const pos = i % g;
    out[row % 2 === 0 ? pos : g - 1 - pos].push(id);
  });
  return out;
}

export function shuffle<T>(list: T[], random: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Puts a stage's teams in seed order. */
export function seedTeams(ids: number[], mode: StageConfig['seeding'], opts: { tv?: Record<number, number>; random?: () => number } = {}): number[] {
  if (mode === 'random') return shuffle(ids, opts.random);
  if (mode === 'tv') return [...ids].sort((a, b) => (opts.tv?.[b] ?? 0) - (opts.tv?.[a] ?? 0));
  return [...ids];
}

/**
 * The teams that go through to the next stage, in seed order: the top `perGroup` of every group
 * (all the winners, then all the runners-up…), then the best `extra` teams in the next place.
 */
export function qualifiers(groups: GroupProgress[], perGroup: number, extra: number, withdrawn: number[] = []): number[] {
  const out = new Set(withdrawn);
  const lists = groups.map((g) => g.ranking.filter((id) => !out.has(id)));
  const picked: number[] = [];
  const take = perGroup <= 0 ? Math.max(...lists.map((l) => l.length), 0) : perGroup;
  for (let place = 0; place < take; place++) for (const l of lists) if (l[place] != null) picked.push(l[place]);
  if (extra > 0) {
    // a team from a bracket stage has no table row: it compares as zero on everything
    const zero = { points: 0, played: 0, byes: 0, tdFor: 0, tdAgainst: 0, casFor: 0, casAgainst: 0 };
    const next = lists.map((l, gi) => ({ id: l[take], row: groups[gi].table?.find((r) => r.teamId === l[take]) ?? zero, gi })).filter((x) => x.id != null);
    const perGame = (r: typeof zero) => (r.played + r.byes ? r.points / (r.played + r.byes) : 0);
    next.sort((a, b) => perGame(b.row) - perGame(a.row)
      || (b.row.tdFor - b.row.tdAgainst) - (a.row.tdFor - a.row.tdAgainst)
      || (b.row.casFor - b.row.casAgainst) - (a.row.casFor - a.row.casAgainst)
      || b.row.tdFor - a.row.tdFor
      || a.gi - b.gi);
    picked.push(...next.slice(0, extra).map((x) => x.id));
  }
  return picked;
}

/**
 * Pairs a list in order, avoiding rematches and same-coach games where it can (a backtracking
 * search, as Swiss pairing programs do). Returns null if no pairing exists within the limits.
 */
export function pairUp(list: number[], penalty: (a: number, b: number) => number): [number, number][] {
  for (const allowed of [0, 1, 2, 3]) {
    let steps = 0;
    const dfs = (rest: number[]): [number, number][] | null => {
      if (!rest.length) return [];
      if (++steps > 20000) return null;
      const [first, ...others] = rest;
      for (let j = 0; j < others.length; j++) {
        if (penalty(first, others[j]) > allowed) continue;
        const sub = dfs(others.filter((_, k) => k !== j));
        if (sub) return [[first, others[j]], ...sub];
      }
      return null;
    };
    const found = dfs(list);
    if (found) return found;
  }
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < list.length; i += 2) out.push([list[i], list[i + 1]]);
  return out;
}

// ------------------------------------------------------------------ ties (elimination games and series)

export interface TieState { decided: boolean; winner: number | null; loser: number | null; next: number | null; wins: [number, number]; aggregate: [number, number] }

/**
 * Where a tie between a (the higher seed, at home in game 1) and b stands, from its games so far.
 * Best of N: first to a majority of wins (a drawn game counts for neither). Aggregate: most
 * touchdowns over all the legs, then the team named after extra time in the last leg.
 * `next` is the number of the next game to play, if one is needed.
 */
export function tieState(games: StageMatch[], a: number, b: number, info: TieInfo, withdrawn: Set<number>): TieState {
  const ms = games.filter(live).sort((x, y) => x.game - y.game);
  const wins: [number, number] = [0, 0];
  const aggregate: [number, number] = [0, 0];
  for (const m of ms.filter(decided)) {
    const r = m.result!;
    if (r.winner === a) wins[0]++;
    if (r.winner === b) wins[1]++;
    aggregate[0] += m.home === a ? r.homeScore : r.awayScore;
    aggregate[1] += m.home === a ? r.awayScore : r.homeScore;
  }
  const done = (w: number | null): TieState => ({ decided: true, winner: w, loser: w === a ? b : w === b ? a : null, next: null, wins, aggregate });
  if (withdrawn.has(a) && !withdrawn.has(b)) return done(b);
  if (withdrawn.has(b) && !withdrawn.has(a)) return done(a);
  if (withdrawn.has(a) && withdrawn.has(b)) return done(null);
  const open: TieState = { decided: false, winner: null, loser: null, next: null, wins, aggregate };
  if (ms.some(pending)) return open;
  const played = ms.length;
  const nextGame = () => ({ ...open, next: (ms.at(-1)?.game ?? 0) + 1 });
  if (info.type === 'aggregate' && info.games > 1) {
    if (played < info.games) return nextGame();
    if (aggregate[0] !== aggregate[1]) return done(aggregate[0] > aggregate[1] ? a : b);
    const named = ms.at(-1)?.result?.decider;
    if (named === a || named === b) return done(named);
    return played < info.games + 3 ? nextGame() : done(a);
  }
  const need = Math.ceil(info.games / 2);
  if (wins[0] >= need) return done(a);
  if (wins[1] >= need) return done(b);
  return played < info.games * 2 + 1 ? nextGame() : done(wins[1] > wins[0] ? b : a);
}

/** Who is at home in game `n` of a tie: the higher seed in odd games. */
const homeIn = (n: number, a: number, b: number): [number, number] => (n % 2 === 1 ? [a, b] : [b, a]);

class Builder {
  create: NewFixture[] = [];
  constructor(public input: StageInput, public memo: StageMemo, public withdrawn: Set<number>) {}
  tieGames(grp: number, tie: string) { return this.input.matches.filter((m) => m.grp === grp && m.tie === tie); }
  /**
   * Resolves a tie, creating its first or next game when needed. A missing side is a bye.
   * Returns the winner and loser once decided.
   */
  tie(grp: number, tie: string, round: number, x: number | null, y: number | null, final: boolean): { decided: boolean; winner: number | null; loser: number | null } {
    if (x == null || y == null) return { decided: true, winner: x ?? y, loser: null };
    const key = `${grp}:${tie}`;
    const cfg = this.input.cfg;
    const info = this.memo.ties[key] ??= final
      ? { games: cfg.finalGames, type: cfg.finalSeriesType, final: true }
      : { games: cfg.games, type: cfg.seriesType, final: false };
    const games = this.tieGames(grp, tie);
    const [a, b] = games.length ? [games.sort((p, q) => p.game - q.game)[0].home, games[0].away] : [x, y];
    const st = tieState(games, a, b, info, this.withdrawn);
    if (!games.length && !st.decided) {
      this.create.push({ grp, round, tie, game: 1, home: x, away: y });
      return { decided: false, winner: null, loser: null };
    }
    if (st.next != null) {
      const [home, away] = homeIn(st.next, a, b);
      this.create.push({ grp, round, tie, game: st.next, home, away });
    }
    return st;
  }
}

// ------------------------------------------------------------------ the stage types

function tableFor(input: StageInput, teams: number[], grp: number | null, extraByes: { team: number; points: number }[] = []) {
  const results = input.matches.filter((m) => decided(m) && (grp == null || m.grp === grp)).map(toResultRow);
  return standings(teams, results, input.scoring.points, {
    bonus: input.scoring.bonus, tiebreakers: input.scoring.tiebreakers, byes: extraByes, seedOrder: teams,
    withdrawn: input.withdrawn, minGames: input.cfg.type === 'open' ? input.cfg.minGames : 0,
    bonusInPoints: input.scoring.bonusInPoints, adjust: input.scoring.adjust,
  });
}

function roundRobinStage(input: StageInput, b: Builder): StageProgress {
  const { cfg, groups } = input;
  if (!input.matches.length) {
    groups.forEach((teams, grp) => {
      const playing = teams.filter((t) => !b.withdrawn.has(t));
      for (const f of circle(playing, cfg.legs)) b.create.push({ grp, round: f.round, tie: 'rr', game: 1, home: f.home, away: f.away });
    });
  }
  const out = groups.map((teams, grp) => {
    const table = tableFor(input, teams, grp);
    const mine = input.matches.filter((m) => m.grp === grp);
    const complete = !b.create.some((f) => f.grp === grp) && !mine.some(pending);
    return { teams, ranking: table.map((r) => r.teamId), table, champion: complete ? table[0]?.teamId ?? null : null, complete };
  });
  return { create: b.create, memo: b.memo, complete: out.every((g) => g.complete), groups: out };
}

/** Circle-method round robin (kept here so stages do not depend on the legacy helper's shape). */
function circle(ids: number[], legs: number): { round: number; home: number; away: number }[] {
  const arr0: (number | null)[] = [...ids];
  if (arr0.length < 2) return [];
  if (arr0.length % 2) arr0.push(null);
  const n = arr0.length;
  const out: { round: number; home: number; away: number }[] = [];
  let arr = arr0;
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const x = arr[i], y = arr[n - 1 - i];
      if (x == null || y == null) continue;
      const flip = (r + i) % 2 === 1;
      out.push({ round: r + 1, home: flip ? y : x, away: flip ? x : y });
    }
    arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
  }
  const first = [...out];
  for (let leg = 1; leg < legs; leg++) out.push(...first.map((f) => ({ round: f.round + leg * (n - 1), home: leg % 2 ? f.away : f.home, away: leg % 2 ? f.home : f.away })));
  return out;
}

function swissStage(input: StageInput, b: Builder): StageProgress {
  const { cfg } = input;
  const teams = input.groups[0] ?? [];
  const byeValue = cfg.byePoints === 'win' ? input.scoring.points.win : cfg.byePoints === 'draw' ? input.scoring.points.draw : 0;
  const byes = () => b.memo.byes.map((x) => ({ team: x.team, points: byeValue }));
  const rounds = [...input.matches.map((m) => m.round ?? 0), ...b.memo.byes.map((x) => x.round)];
  const current = rounds.length ? Math.max(...rounds) : 0;
  const busy = input.matches.some(pending);
  const active = teams.filter((t) => !b.withdrawn.has(t));
  if (!busy && current < cfg.rounds && active.length >= 2) {
    const round = current + 1;
    // by seed in round 1, by the table after; the bye goes to the lowest-placed team that has not had one
    let list = round === 1 ? [...active] : tableFor(input, teams, null, byes()).map((r) => r.teamId).filter((t) => active.includes(t));
    if (list.length % 2) {
      const hadBye = new Set(b.memo.byes.map((x) => x.team));
      const bye = [...list].reverse().find((t) => !hadBye.has(t)) ?? list[list.length - 1];
      b.memo.byes.push({ round, team: bye, grp: 0 });
      list = list.filter((t) => t !== bye);
    }
    if (round === 1) list = dutch(list);
    const met = new Set(input.matches.filter(live).map((m) => pairKey(m.home, m.away)));
    const coach = input.coachOf ?? {};
    const pen = (x: number, y: number) => met.has(pairKey(x, y)) ? 2 : cfg.avoidSameCoach && coach[x] != null && coach[x] === coach[y] ? 1 : 0;
    for (const [x, y] of pairUp(list, pen)) b.create.push({ grp: 0, round, tie: `s${round}`, game: 1, home: x, away: y });
  }
  const table = tableFor(input, teams, null, byes());
  const complete = !busy && !b.create.length && (current >= cfg.rounds || active.length < 2);
  return {
    create: b.create, memo: b.memo, complete,
    groups: [{ teams, ranking: table.map((r) => r.teamId), table, champion: complete ? table[0]?.teamId ?? null : null, complete }],
  };
}

/** Round one of a Swiss: the top half meets the bottom half (1 v n/2+1, 2 v n/2+2…). */
function dutch(ids: number[]): number[] {
  const half = Math.ceil(ids.length / 2);
  const out: number[] = [];
  for (let i = 0; i < half; i++) { out.push(ids[i]); if (ids[i + half] != null) out.push(ids[i + half]); }
  return out;
}
const pairKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

function openStage(input: StageInput, b: Builder): StageProgress {
  const teams = input.groups.flat();
  const table = tableFor(input, teams, null);
  return { create: [], memo: b.memo, complete: false, groups: [{ teams, ranking: table.map((r) => r.teamId), table, champion: null, complete: false }] };
}

/** The ladder after replaying every challenge in the order results were decided. */
export function ladderOrder(input: Pick<StageInput, 'groups' | 'matches' | 'cfg' | 'withdrawn'>): number[] {
  const order = [...input.groups.flat()];
  const games = input.matches.filter(decided).sort((x, y) => (x.decidedAt ?? '').localeCompare(y.decidedAt ?? '') || x.id - y.id);
  for (const m of games) {
    const px = order.indexOf(m.home), py = order.indexOf(m.away);
    if (px < 0 || py < 0) continue;
    const [upper, lower] = px < py ? [m.home, m.away] : [m.away, m.home];
    if (m.result!.winner !== lower) continue;
    const at = order.indexOf(upper);
    if (input.cfg.ladderMove === 'swap') {
      order[order.indexOf(lower)] = upper;
      order[at] = lower;
    } else {
      order.splice(order.indexOf(lower), 1);
      order.splice(at, 0, lower);
    }
  }
  const out = new Set(input.withdrawn);
  return [...order.filter((t) => !out.has(t)), ...order.filter((t) => out.has(t))];
}

function ladderStage(input: StageInput, b: Builder): StageProgress {
  const teams = input.groups.flat();
  const ranking = ladderOrder(input);
  return { create: [], memo: b.memo, complete: false, groups: [{ teams, ranking, table: tableFor(input, teams, null), champion: null, complete: false }] };
}

/** Elimination rankings: champion, runner-up, then by how late each team went out, then by seed. */
function eliminationRanking(teams: number[], champion: number | null, outRound: Map<number, number>, top: number[] = []): number[] {
  const seed = new Map(teams.map((t, i) => [t, i]));
  const rest = teams.filter((t) => t !== champion && !top.includes(t))
    .sort((x, y) => (outRound.get(y) ?? 0) - (outRound.get(x) ?? 0) || seed.get(x)! - seed.get(y)!);
  return [...(champion != null ? [champion] : []), ...top, ...rest];
}

/** A random draw in pairs: where two teams of one coach are drawn together, swap one of them with a team from another pair. */
function splitCoaches(pairs: (number | null)[], coach: Record<number, number>) {
  const clash = (x: number | null, y: number | null) => x != null && y != null && coach[x] != null && coach[x] === coach[y];
  for (let i = 0; i < pairs.length; i += 2) {
    if (!clash(pairs[i], pairs[i + 1])) continue;
    for (let j = 0; j < pairs.length; j++) {
      if (j === i || j === i + 1) continue;
      const partner = j % 2 ? j - 1 : j + 1;
      if (!clash(pairs[i], pairs[j]) && !clash(pairs[i + 1], pairs[partner])) {
        [pairs[i + 1], pairs[j]] = [pairs[j], pairs[i + 1]];
        break;
      }
    }
  }
}

function singleElimStage(input: StageInput, b: Builder): StageProgress {
  const { cfg } = input;
  const out: GroupProgress[] = input.groups.map((teams, grp) => {
    const seed = new Map(teams.map((t, i) => [t, i]));
    const outRound = new Map<number, number>();
    if (teams.length <= 1) return { teams, ranking: teams, table: null, champion: teams[0] ?? null, complete: true };
    const first = `${grp}:1`;
    if (!b.memo.draws[first]) {
      const size = nextPow2(teams.length);
      if (cfg.draw === 'sequential') {
        // the top seeds get the byes; each then meets the winner of a first-round game (the lowest seeds'
        // game for the top seed), rather than another bye team
        const byes = teams.slice(0, size - teams.length);
        const playing = teams.slice(size - teams.length);
        const games: number[][] = [];
        for (let i = 0; i < playing.length / 2; i++) games.push([playing[i], playing[playing.length - 1 - i]]);
        games.reverse();
        const slots: (number | null)[] = [];
        for (const t of byes) { slots.push(t, null); const g = games.shift(); if (g) slots.push(...g); }
        for (const g of games) slots.push(...g);
        b.memo.draws[first] = slots;
      } else {
        b.memo.draws[first] = bracketOrder(size).map((s) => teams[s - 1] ?? null);
      }
    }
    let round = 1;
    let champion: number | null = null;
    let complete = false;
    let runnerUp: number | null = null;
    let third: number[] = [];
    for (;;) {
      const slots = b.memo.draws[`${grp}:${round}`];
      const final = slots.length === 2;
      const winners: (number | null)[] = [];
      const losers: number[] = [];
      let open = false;
      for (let i = 0; i + 1 < slots.length; i += 2) {
        const t = b.tie(grp, `r${round}-${i / 2}`, round, slots[i], slots[i + 1], final);
        if (!t.decided) { open = true; continue; }
        winners.push(t.winner);
        if (t.loser != null) { losers.push(t.loser); outRound.set(t.loser, round); }
      }
      // the third-place game is played alongside the final
      const th = final ? b.memo.draws[`${grp}:3rd`] : undefined;
      let thirdDone = true;
      if (th) {
        const t = b.tie(grp, '3rd', round, th[0], th[1], false);
        thirdDone = t.decided;
        if (t.decided) third = [t.winner, t.loser].filter((x): x is number => x != null);
      }
      if (open) break;
      if (final) {
        champion = winners[0] ?? null;
        runnerUp = losers[0] ?? null;
        complete = thirdDone;
        break;
      }
      const alive = winners.filter((w): w is number => w != null && !b.withdrawn.has(w));
      if (alive.length <= 1) { champion = alive[0] ?? null; complete = true; break; }
      const key = `${grp}:${round + 1}`;
      if (!b.memo.draws[key]) {
        let next: (number | null)[];
        if (cfg.draw === 'reseed') {
          const s = [...alive].sort((x, y) => seed.get(x)! - seed.get(y)!);
          next = [];
          while (s.length) { next.push(s.shift()!); next.push(s.pop() ?? null); }
        } else if (cfg.draw === 'redraw') {
          next = shuffle(alive, input.random);
          if (next.length % 2) next.push(null);
          if (cfg.avoidSameCoach) splitCoaches(next, input.coachOf ?? {});
        } else {
          // keep bracket positions; a team that withdrew leaves a bye
          next = winners.map((w) => (w != null && b.withdrawn.has(w) ? null : w));
          if (next.length % 2) next.push(null);
        }
        if (next.length === 2 && cfg.thirdPlace && losers.length === 2) b.memo.draws[`${grp}:3rd`] = [...losers].sort((x, y) => seed.get(x)! - seed.get(y)!);
        b.memo.draws[key] = next;
      }
      round++;
    }
    const top = [runnerUp, ...third].filter((x): x is number => x != null);
    return { teams, ranking: eliminationRanking(teams, champion, outRound, top), table: null, champion: complete ? champion : null, complete };
  });
  return { create: b.create, memo: b.memo, complete: out.every((g) => g.complete), groups: out };
}

/**
 * Double elimination, paired by record: each round, unbeaten teams play each other and once-beaten
 * teams play each other (avoiding rematches where possible); two lost ties and a team is out. The
 * last unbeaten team waits for the losers' bracket winner in the grand final, which is replayed if
 * the unbeaten team loses it and the reset is on.
 */
function doubleElimStage(input: StageInput, b: Builder): StageProgress {
  const { cfg } = input;
  const finalInfo = (): TieInfo => ({ games: cfg.finalGames, type: cfg.finalSeriesType, final: true });
  const out: GroupProgress[] = input.groups.map((teams, grp) => {
    const seed = new Map(teams.map((t, i) => [t, i]));
    if (teams.length <= 1) return { teams, ranking: teams, table: null, champion: teams[0] ?? null, complete: true };
    const losses = new Map(teams.map((t) => [t, 0]));
    const outRound = new Map<number, number>();
    const met = new Set<string>();
    const byes = new Map<number, number>();
    const gfKey = `${grp}:gf`;
    const first = `${grp}:1`;
    if (!b.memo.draws[first]) b.memo.draws[first] = bracketOrder(nextPow2(teams.length)).map((s) => teams[s - 1] ?? null);
    let champion: number | null = null;
    let complete = false;
    for (let round = 1; ; round++) {
      const slots = b.memo.draws[`${grp}:${round}`];
      let open = false;
      const unbeatenWinners: number[] = [];
      let lastWinner: number | null = null;
      for (let i = 0; i + 1 < slots.length; i += 2) {
        const x = slots[i], y = slots[i + 1];
        if (x != null && y == null) byes.set(x, (byes.get(x) ?? 0) + 1);
        const t = b.tie(grp, `d${round}-${i / 2}`, round, x, y, false);
        if (x != null && y != null) met.add(pairKey(x, y));
        if (!t.decided) { open = true; continue; }
        lastWinner = t.winner;
        if (t.winner != null && losses.get(t.winner) === 0) unbeatenWinners.push(t.winner);
        if (t.loser != null) {
          const l = (losses.get(t.loser) ?? 0) + 1;
          losses.set(t.loser, l);
          if (l >= 2) outRound.set(t.loser, round);
        }
      }
      if (open) break;
      for (const t of teams) if (b.withdrawn.has(t) && !outRound.has(t)) outRound.set(t, round);
      const alive = teams.filter((t) => (losses.get(t) ?? 0) < 2 && !b.withdrawn.has(t));
      const wasGrandFinal = (b.memo.draws[gfKey] ?? []).includes(round);
      if (alive.length <= 1) { champion = alive[0] ?? null; complete = true; break; }
      if (wasGrandFinal && !cfg.grandFinalReset) {
        champion = lastWinner;
        for (const t of alive) if (t !== champion) outRound.set(t, round);
        complete = true;
        break;
      }
      const key = `${grp}:${round + 1}`;
      if (!b.memo.draws[key]) {
        let next: (number | null)[] = [];
        if (alive.length === 2) {
          next = [...alive].sort((x, y) => losses.get(x)! - losses.get(y)! || seed.get(x)! - seed.get(y)!);
          const [lx, ly] = next.map((t) => losses.get(t!)!);
          // unbeaten v once-beaten is the grand final; both once-beaten after it is the reset
          if (lx !== ly || wasGrandFinal) b.memo.draws[gfKey] = [...(b.memo.draws[gfKey] ?? []), round + 1];
          if (lx !== ly || lx === 1) b.memo.ties[`${grp}:d${round + 1}-0`] = finalInfo();
        } else {
          const wb = [...unbeatenWinners.filter((t) => alive.includes(t)), ...alive.filter((t) => losses.get(t) === 0 && !unbeatenWinners.includes(t))];
          const lb = alive.filter((t) => losses.get(t) === 1);
          if (wb.length > 1) {
            const w = [...wb];
            if (w.length % 2) {
              const best = w.reduce((p, q) => (seed.get(q)! < seed.get(p)! ? q : p));
              w.splice(w.indexOf(best), 1);
              next.push(best, null);
            }
            for (let i = 0; i + 1 < w.length; i += 2) next.push(w[i], w[i + 1]);
          } else if (wb.length === 1) next.push(wb[0], null); // the unbeaten team waits for the losers' bracket
          let l = [...lb].sort((x, y) => seed.get(x)! - seed.get(y)!);
          if (l.length % 2) {
            const bye = [...l].sort((x, y) => (byes.get(x) ?? 0) - (byes.get(y) ?? 0) || seed.get(x)! - seed.get(y)!)[0];
            l = l.filter((t) => t !== bye);
            next.push(bye, null);
          }
          for (const [x, y] of pairUp(l, (x, y) => (met.has(pairKey(x, y)) ? 2 : 0))) next.push(x, y);
        }
        b.memo.draws[key] = next;
      }
    }
    return { teams, ranking: eliminationRanking(teams, champion, outRound), table: null, champion: complete ? champion : null, complete };
  });
  return { create: b.create, memo: b.memo, complete: out.every((g) => g.complete), groups: out };
}

function pageStage(input: StageInput, b: Builder): StageProgress {
  const teams = input.groups[0] ?? [];
  const t = [0, 1, 2, 3].map((i) => teams[i] ?? null);
  const outRound = new Map<number, number>();
  let champion: number | null = null;
  let runnerUp: number | null = null;
  let complete = false;
  const p1 = b.tie(0, 'p1', 1, t[0], t[1], false);
  const p2 = b.tie(0, 'p2', 1, t[2], t[3], false);
  if (p2.loser != null) outRound.set(p2.loser, 1);
  if (p1.decided && p2.decided) {
    const p3 = b.tie(0, 'p3', 2, p1.loser, p2.winner, false);
    if (p3.loser != null) outRound.set(p3.loser, 2);
    if (p3.decided) {
      const pf = b.tie(0, 'pf', 3, p1.winner, p3.winner, true);
      if (pf.decided) { champion = pf.winner; runnerUp = pf.loser; complete = true; }
    }
  }
  const ranking = eliminationRanking(teams, champion, outRound, runnerUp != null ? [runnerUp] : []);
  return { create: b.create, memo: b.memo, complete, groups: [{ teams, ranking, table: null, champion: complete ? champion : null, complete }] };
}

function stepladderStage(input: StageInput, b: Builder): StageProgress {
  const teams = input.groups[0] ?? [];
  const outRound = new Map<number, number>();
  let champion: number | null = null;
  let runnerUp: number | null = null;
  let complete = teams.length <= 1;
  if (complete) champion = teams[0] ?? null;
  let holder: number | null = teams[teams.length - 1] ?? null;
  for (let r = 1, i = teams.length - 2; i >= 0; r++, i--) {
    const t = b.tie(0, `s${r}`, r, teams[i], holder, i === 0);
    if (!t.decided) break;
    if (t.loser != null) outRound.set(t.loser, r);
    holder = t.winner;
    if (i === 0) { champion = t.winner; runnerUp = t.loser; complete = true; }
  }
  const ranking = eliminationRanking(teams, champion, outRound, runnerUp != null ? [runnerUp] : []);
  return { create: b.create, memo: b.memo, complete, groups: [{ teams, ranking, table: null, champion: complete ? champion : null, complete }] };
}

/** Everything about where a stage stands, and the games it needs next. */
export function stageProgress(input: StageInput): StageProgress {
  const memo: StageMemo = JSON.parse(JSON.stringify(input.memo ?? emptyMemo()));
  memo.byes ??= []; memo.draws ??= {}; memo.ties ??= {};
  const b = new Builder(input, memo, new Set(input.withdrawn));
  switch (input.cfg.type) {
    case 'round_robin': return roundRobinStage(input, b);
    case 'swiss': return swissStage(input, b);
    case 'open': return openStage(input, b);
    case 'ladder': return ladderStage(input, b);
    case 'single_elim': return singleElimStage(input, b);
    case 'double_elim': return doubleElimStage(input, b);
    case 'page': return pageStage(input, b);
    case 'stepladder': return stepladderStage(input, b);
  }
}

/**
 * What a knockout game needs from its report: whether a level score needs a team named as
 * winning (extra time or a shoot-out), and the aggregate so far for a multi-leg tie.
 */
export function knockoutRule(cfg: StageConfig, memo: StageMemo, m: StageMatch, tieGames: StageMatch[]): { games: number; type: SeriesType; game: number; final: boolean; winnerOnDraw: boolean; aggregateBefore: [number, number] | null } | null {
  if (!isElimination(cfg.type)) return null;
  const info = memo.ties[`${m.grp}:${m.tie}`] ?? { games: cfg.games, type: cfg.seriesType, final: false };
  const aggregate = info.type === 'aggregate' && info.games > 1;
  let before: [number, number] | null = null;
  if (aggregate) {
    before = [0, 0];
    for (const g of tieGames) {
      if (g.id === m.id || !decided(g) || g.game >= m.game) continue;
      const r = g.result!;
      before[0] += g.home === m.home ? r.homeScore : r.awayScore;
      before[1] += g.home === m.home ? r.awayScore : r.homeScore;
    }
  }
  return {
    games: info.games, type: info.type, game: m.game, final: info.final,
    // a single game must have a winner; so must the last leg of an aggregate tie that ends level
    winnerOnDraw: !aggregate && info.games === 1,
    aggregateBefore: aggregate && m.game >= info.games ? before : null,
  };
}
