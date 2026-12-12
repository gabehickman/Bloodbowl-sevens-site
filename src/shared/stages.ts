/**
 * Competition stages: the building blocks every format is made from. A competition is one or more
 * stages played in order (a league, groups, Swiss rounds, a ladder, brackets); the best teams of
 * each stage go through to the next. This file holds the stage settings, their checks, plain-English
 * descriptions and the ready-made format templates. The pairing and ranking logic is in progress.ts.
 */

export type StageType = 'round_robin' | 'swiss' | 'open' | 'ladder' | 'single_elim' | 'double_elim' | 'page' | 'stepladder';
/** How a stage's teams are put in order before groups and pairings are made. */
export type Seeding = 'rank' | 'random' | 'signup' | 'tv' | 'manual';
export type SeriesType = 'best_of' | 'aggregate';
/** Single elimination: how each round is paired. */
export type DrawMode = 'bracket' | 'reseed' | 'redraw' | 'sequential';

export interface StageConfig {
  type: StageType;
  /** Shown on the competition page; empty = a name made from the type. */
  name: string;
  /** Entry, for every stage after the first: teams that go through from each group of the previous stage. */
  qualifyPerGroup: number;
  /** ...plus this many of the best teams in the next place across all groups ("best third-placed teams"). */
  qualifyExtra: number;
  seeding: Seeding;
  /** Round robin and brackets: independent groups (pods, pools, divisions, regionals). */
  groups: number;
  /** Snake keeps groups balanced (1st, 2nd... then back); blocks fills them in order. */
  groupFill: 'snake' | 'blocks';
  /** Round robin: times each pair meets. */
  legs: number;
  /** Swiss: number of rounds. */
  rounds: number;
  /** Swiss: what a bye is worth. */
  byePoints: 'win' | 'draw' | 'none';
  /** Swiss pairings and random draws: keep two teams of the same coach apart when possible. */
  avoidSameCoach: boolean;
  /** Open play: limits (0 = none) and the games needed to be ranked. */
  maxGamesPerPair: number;
  maxGamesPerTeam: number;
  minGames: number;
  /** Ladder: how many places above itself a team may challenge, and what a winning challenger does. */
  challengeRange: number;
  ladderMove: 'leapfrog' | 'swap';
  /** Single elimination pairing. */
  draw: DrawMode;
  thirdPlace: boolean;
  /** Elimination ties: games per tie, and how a tie is won. The final can differ. */
  games: number;
  seriesType: SeriesType;
  finalGames: number;
  finalSeriesType: SeriesType;
  /** Double elimination: if the losers' bracket winner wins the grand final, play it again. */
  grandFinalReset: boolean;
  /** Open play and ladders: the most games in a row a team may play against the same opponent (0 = any; the 2009 rulebook says 2). */
  maxInARow: number;
  /** Open play and ladders: the largest Team Value gap allowed between two teams, in thousands of gold (0 = any). */
  maxTvGap: number;
  /** Open play and ladders: a challenged team may decline; true = declining gives the challenger a walkover (the 2009 league challenges). */
  declineIsLoss: boolean;
  /** Elimination stages: play-off games, with the play-off prizes set on the competition. */
  playoff: boolean;
}

export const STAGE_TYPES: StageType[] = ['round_robin', 'swiss', 'open', 'ladder', 'single_elim', 'double_elim', 'page', 'stepladder'];

export const STAGE_LABEL: Record<StageType, string> = {
  round_robin: 'Round robin',
  swiss: 'Swiss rounds',
  open: 'Open play',
  ladder: 'Challenge ladder',
  single_elim: 'Single elimination',
  double_elim: 'Double elimination',
  page: 'Page playoff (top 4)',
  stepladder: 'Stepladder',
};

export const STAGE_HELP: Record<StageType, string> = {
  round_robin: 'Everyone in a group plays everyone else, once or more. One group is a league; several are pods, pools or divisions.',
  swiss: 'A set number of rounds; each round pairs teams on the same points who have not met yet. The usual tournament format.',
  open: 'No fixtures: coaches arrange games with anyone in the stage, and a table ranks them.',
  ladder: 'Teams stand in a ranked list and challenge teams a few places above. A winning challenger moves up.',
  single_elim: 'Lose a tie and you are out. Byes go to the top seeds when the numbers are not a power of two.',
  double_elim: 'A team is out after losing two ties: losers drop into a losers\' bracket, and its winner meets the unbeaten team in the grand final.',
  page: 'Exactly four teams. 1st v 2nd (winner to the final), 3rd v 4th (loser out); the 1v2 loser plays the 3v4 winner for the other place in the final.',
  stepladder: 'The lowest two seeds play; the winner meets the next seed up, and so on until the top seed plays the final.',
};

export const SEEDING_LABEL: Record<Seeding, string> = {
  rank: 'By finishing place in the previous stage',
  random: 'Random draw',
  signup: 'In sign-up order',
  tv: 'By Team Value, highest first',
  manual: 'Set by the commissioner when the stage starts',
};

export const DRAW_LABEL: Record<DrawMode, string> = {
  bracket: 'Seeded bracket (1 v 16, 8 v 9…), fixed',
  reseed: 'Re-seed every round (best v worst remaining)',
  redraw: 'Random draw every round',
  sequential: 'In order (1 v last, then winners in order)',
};

export const isElimination = (t: StageType) => t === 'single_elim' || t === 'double_elim' || t === 'page' || t === 'stepladder';
/** Stages where coaches arrange their own games instead of the site making fixtures. */
export const isFreePlay = (t: StageType) => t === 'open' || t === 'ladder';
export const usesGroups = (t: StageType) => t === 'round_robin' || t === 'single_elim' || t === 'double_elim';

export const DEFAULT_STAGE: StageConfig = {
  type: 'round_robin',
  name: '',
  qualifyPerGroup: 0,
  qualifyExtra: 0,
  seeding: 'random',
  groups: 1,
  groupFill: 'snake',
  legs: 1,
  rounds: 5,
  byePoints: 'win',
  avoidSameCoach: true,
  maxGamesPerPair: 0,
  maxGamesPerTeam: 0,
  minGames: 0,
  challengeRange: 3,
  ladderMove: 'leapfrog',
  draw: 'bracket',
  thirdPlace: false,
  games: 1,
  seriesType: 'best_of',
  finalGames: 1,
  finalSeriesType: 'best_of',
  grandFinalReset: true,
  maxInARow: 0,
  maxTvGap: 0,
  declineIsLoss: false,
  playoff: false,
};

export const stage = (type: StageType, extra: Partial<StageConfig> = {}): StageConfig => ({ ...DEFAULT_STAGE, type, ...extra });

const whole = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/** One stage as stored: every field checked, anything missing or out of range set to a sensible value. */
export function cleanStage(raw: unknown, index = 0): StageConfig {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_STAGE;
  const type = oneOf(v.type, STAGE_TYPES, d.type);
  const games = whole(v.games, d.games, 1, 7);
  const finalGames = whole(v.finalGames, games, 1, 7);
  return {
    type,
    name: typeof v.name === 'string' ? v.name.trim().slice(0, 60) : '',
    qualifyPerGroup: index === 0 ? 0 : whole(v.qualifyPerGroup, 2, 1, 64),
    qualifyExtra: index === 0 ? 0 : whole(v.qualifyExtra, 0, 0, 32),
    seeding: oneOf(v.seeding, ['rank', 'random', 'signup', 'tv', 'manual'] as const, index === 0 ? 'random' : 'rank'),
    groups: usesGroups(type) ? whole(v.groups, 1, 1, 32) : 1,
    groupFill: oneOf(v.groupFill, ['snake', 'blocks'] as const, d.groupFill),
    legs: whole(v.legs, d.legs, 1, 4),
    rounds: whole(v.rounds, d.rounds, 1, 20),
    byePoints: oneOf(v.byePoints, ['win', 'draw', 'none'] as const, d.byePoints),
    avoidSameCoach: typeof v.avoidSameCoach === 'boolean' ? v.avoidSameCoach : d.avoidSameCoach,
    maxGamesPerPair: whole(v.maxGamesPerPair, 0, 0, 20),
    maxGamesPerTeam: whole(v.maxGamesPerTeam, 0, 0, 100),
    minGames: whole(v.minGames, 0, 0, 100),
    challengeRange: whole(v.challengeRange, d.challengeRange, 1, 50),
    ladderMove: oneOf(v.ladderMove, ['leapfrog', 'swap'] as const, d.ladderMove),
    draw: oneOf(v.draw, ['bracket', 'reseed', 'redraw', 'sequential'] as const, d.draw),
    thirdPlace: v.thirdPlace === true,
    games,
    seriesType: oneOf(v.seriesType, ['best_of', 'aggregate'] as const, d.seriesType),
    finalGames,
    finalSeriesType: oneOf(v.finalSeriesType, ['best_of', 'aggregate'] as const, oneOf(v.seriesType, ['best_of', 'aggregate'] as const, d.seriesType)),
    grandFinalReset: typeof v.grandFinalReset === 'boolean' ? v.grandFinalReset : d.grandFinalReset,
    maxInARow: whole(v.maxInARow, 0, 0, 10),
    maxTvGap: whole(v.maxTvGap, 0, 0, 5000),
    declineIsLoss: v.declineIsLoss === true,
    // elimination stages after a season are play-offs unless switched off
    playoff: isElimination(type) && (typeof v.playoff === 'boolean' ? v.playoff : index > 0),
  };
}

export function cleanStages(raw: unknown): StageConfig[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  return raw.slice(0, MAX_STAGES).map((s, i) => cleanStage(s, i));
}

export const MAX_STAGES = 6;

/** The stage list a competition made before stages existed would have had. */
export function legacyStages(format: string, rounds: 1 | 2 = 1): StageConfig[] {
  if (format === 'knockout') return [stage('single_elim', { draw: 'sequential', seeding: 'signup' })];
  if (format === 'open') return [stage('open', { seeding: 'signup' })];
  return [stage('round_robin', { legs: rounds })];
}

/** The short format name stored with a competition and shown in lists. */
export function formatOf(stages: StageConfig[]): string {
  if (stages.length === 1) {
    const t = stages[0].type;
    if (t === 'round_robin' && stages[0].groups === 1) return 'league';
    if (t === 'single_elim' && stages[0].groups === 1 && stages[0].games === 1 && stages[0].finalGames === 1) return 'knockout';
    if (t === 'open') return 'open';
    return t;
  }
  return 'staged';
}

export const stageName = (s: StageConfig, i: number) => s.name || `Stage ${i + 1}: ${STAGE_LABEL[s.type]}`;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const LEGS = ['', 'once', 'twice', 'three times', 'four times'];
const seriesText = (games: number, type: SeriesType) =>
  games === 1 ? 'one game' : type === 'aggregate' ? `${games} legs, most touchdowns on aggregate` : `best of ${games}`;

/** One stage in plain English. */
const freeLimits = (s: StageConfig) => [
  s.maxInARow ? `, never the same opponent more than ${plural(s.maxInARow, 'game')} in a row` : '',
  s.maxTvGap ? `, at most ${s.maxTvGap}k Team Value apart` : '',
  s.declineIsLoss ? ', declining a challenge gives the challenger a walkover' : '',
].join('');

export function describeStage(s: StageConfig, i: number, prevGroups = 1): string {
  const parts: string[] = [];
  if (i > 0) {
    const per = prevGroups > 1 ? `the top ${s.qualifyPerGroup} of each group` : `the top ${s.qualifyPerGroup}`;
    parts.push(`${per}${s.qualifyExtra ? ` and the ${plural(s.qualifyExtra, 'best team')} in the next place` : ''} go through`);
  }
  const groups = s.groups > 1 ? `${s.groups} groups (${s.groupFill === 'snake' ? 'balanced by seed' : 'filled in seed order'}), ` : '';
  switch (s.type) {
    case 'round_robin': parts.push(`${groups}everyone plays everyone ${LEGS[s.legs]}`); break;
    case 'swiss': parts.push(`${plural(s.rounds, 'Swiss round')}, no rematches where possible, a bye is worth ${s.byePoints === 'none' ? 'nothing' : `a ${s.byePoints}`}`); break;
    case 'open': parts.push(`open play: arrange games with anyone${s.maxGamesPerPair ? `, at most ${plural(s.maxGamesPerPair, 'game')} per pair` : ''}${s.maxGamesPerTeam ? `, at most ${plural(s.maxGamesPerTeam, 'game')} per team` : ''}${s.minGames ? `, ${plural(s.minGames, 'game')} to be ranked` : ''}${freeLimits(s)}`); break;
    case 'ladder': parts.push(`challenge ladder: challenge up to ${plural(s.challengeRange, 'place')} above; a winning challenger ${s.ladderMove === 'swap' ? 'swaps places' : 'takes the place and everyone between moves down one'}${freeLimits(s)}`); break;
    case 'single_elim': parts.push(`${groups}single elimination, ${DRAW_LABEL[s.draw].split(' (')[0].toLowerCase()}${s.thirdPlace ? ', third-place game' : ''}`); break;
    case 'double_elim': parts.push(`${groups}double elimination${s.grandFinalReset ? ', grand final replayed if the losers\' bracket winner wins it' : ', one-game grand final'}`); break;
    case 'page': parts.push('Page playoff: 1v2 and 3v4, then the 1v2 loser plays the 3v4 winner for a place in the final'); break;
    case 'stepladder': parts.push('stepladder: the lowest seeds play first, each winner meets the next seed up'); break;
  }
  if (isElimination(s.type)) {
    const ties = seriesText(s.games, s.seriesType);
    const fin = seriesText(s.finalGames, s.finalSeriesType);
    parts.push(ties === fin ? `each tie ${ties}` : `each tie ${ties}, the final ${fin}`);
    if (s.playoff) parts.push('play-off games');
  }
  if (!(s.type === 'open')) parts.push(`seeding: ${SEEDING_LABEL[s.seeding].toLowerCase()}`);
  const text = parts.join('; ');
  return text.charAt(0).toUpperCase() + text.slice(1) + '.';
}

/** How many teams enter each stage when `teams` sign up (null for stages that cannot be worked out). */
export function entrantsPerStage(stages: StageConfig[], teams: number): number[] {
  const out: number[] = [];
  let prev = teams;
  let prevGroups = 1;
  stages.forEach((s, i) => {
    const n = i === 0 ? teams : Math.min(prev, s.qualifyPerGroup * prevGroups + s.qualifyExtra);
    out.push(n);
    // Every stage ranks all of its teams (an elimination stage by how far each got), so the next
    // stage can take any number of them.
    prev = n;
    prevGroups = s.groups;
  });
  return out;
}

/** Group sizes when n teams are split into g groups as evenly as possible. */
export const groupSizes = (n: number, g: number) => Array.from({ length: g }, (_, i) => Math.floor(n / g) + (i < n % g ? 1 : 0));

/**
 * Problems that make a stage list unplayable. With `teams`, also checks it works for that many
 * teams (used when the competition starts, and as a preview while it is being designed).
 */
export function validateStages(stages: StageConfig[], teams?: number | null): string[] {
  const errors: string[] = [];
  if (!stages.length) return ['Add at least one stage.'];
  if (stages.length > MAX_STAGES) errors.push(`At most ${MAX_STAGES} stages.`);
  stages.forEach((s, i) => {
    const label = stageName(s, i);
    const prev = stages[i - 1];
    if (i > 0 && prev.groups > 1 && s.qualifyExtra >= prev.groups) errors.push(`${label}: the extra qualifiers come from the next place in each group, so take fewer than ${prev.groups}.`);
    if (i > 0 && prev.groups === 1 && s.qualifyExtra) errors.push(`${label}: extra qualifiers only work after a stage with several groups; raise the number going through instead.`);
    if (isElimination(s.type)) {
      if (s.seriesType === 'best_of' && s.games % 2 === 0) errors.push(`${label}: a best-of series needs an odd number of games.`);
      if (s.finalSeriesType === 'best_of' && s.finalGames % 2 === 0) errors.push(`${label}: a best-of final needs an odd number of games.`);
    }
  });
  if (teams == null) return errors;
  const n = entrantsPerStage(stages, teams);
  stages.forEach((s, i) => {
    const label = stageName(s, i);
    const count = n[i];
    if (i > 0) {
      const prev = stages[i - 1];
      const prevSizes = groupSizes(n[i - 1], prev.groups);
      if (s.qualifyPerGroup > Math.min(...prevSizes)) errors.push(`${label}: takes the top ${s.qualifyPerGroup} of each group, but the smallest group in the stage before has only ${Math.min(...prevSizes)} teams.`);
      if (prev.groups > 1 && s.qualifyExtra && s.qualifyPerGroup >= Math.min(...prevSizes)) errors.push(`${label}: there is no next place to take extra qualifiers from.`);
    }
    if (count < 2 && !isFreePlay(s.type)) errors.push(`${label}: needs at least 2 teams (it would have ${count}).`);
    if (usesGroups(s.type) && s.groups > 1) {
      const smallest = Math.min(...groupSizes(count, s.groups));
      if (smallest < 2) errors.push(`${label}: ${count} teams cannot fill ${s.groups} groups with at least 2 each.`);
    }
    if (s.type === 'swiss' && count >= 2 && s.rounds > count - 1) errors.push(`${label}: ${count} teams can play at most ${count - 1} Swiss rounds without rematches.`);
    if (s.type === 'page' && count !== 4) errors.push(`${label}: a Page playoff needs exactly 4 teams (it would have ${count}).`);
    if (s.type === 'stepladder' && count < 3) errors.push(`${label}: a stepladder needs at least 3 teams.`);
  });
  return errors;
}

export interface FormatTemplate {
  id: string;
  name: string;
  blurb: string;
  /** Where it comes from: the Blood Bowl rules, the community, or another sport. */
  from: string;
  stages: StageConfig[];
  /** Suggested tie-breakers (after points), if not the defaults. */
  tiebreakers?: string[];
  /** Team counts that suit the template, for the hint shown with it. */
  suits?: string;
}

/** Ready-made formats. Each fills in the stage list, which can then be changed freely. */
const TEMPLATES: FormatTemplate[] = [
  { id: 'league', name: 'League', from: 'Blood Bowl league rules', blurb: 'Everyone plays everyone once; the table decides the champion.', suits: 'any number',
    stages: [stage('round_robin')] },
  { id: 'league-double', name: 'Double round robin', from: 'Leagues everywhere', blurb: 'Everyone plays everyone twice, home and away.', suits: 'any number',
    stages: [stage('round_robin', { legs: 2 })] },
  { id: 'league-playoffs', name: 'League + play-offs', from: 'Blood Bowl league rules', blurb: 'The BB2025 league season: everyone plays everyone once, then the top four play semi-finals, a final and a third-place play-off.', suits: '5+ teams',
    stages: [stage('round_robin', { name: 'Regular season' }), stage('single_elim', { name: 'Play-offs', qualifyPerGroup: 4, thirdPlace: true })] },
  { id: 'divisions-playoffs', name: 'Divisions + play-offs', from: 'Blood Bowl league rules, NFL', blurb: 'Divisions (drawn at random, as from a helmet) play their own round robin; the top two of each go into play-offs where division winners meet runners-up from another division, with a third-place play-off.', suits: '8+ teams',
    stages: [stage('round_robin', { name: 'Divisions', groups: 2 }), stage('single_elim', { name: 'Play-offs', qualifyPerGroup: 2, thirdPlace: true })] },
  { id: 'world-cup', name: 'Groups + knockout', from: 'FIFA World Cup, Euros', blurb: 'Pods play a round robin; the top two of each go into a knockout bracket with a third-place game. Group winners meet runners-up of another group first, and teams from one group can only meet again in the final.', suits: '8, 12, 16 teams',
    stages: [stage('round_robin', { name: 'Group stage', groups: 4 }), stage('single_elim', { name: 'Knockout', qualifyPerGroup: 2, thirdPlace: true })] },
  { id: 'champions-league', name: 'Groups + two-legged knockout', from: 'UEFA Champions League', blurb: 'Groups play home and away; knockout ties are two legs decided on aggregate touchdowns, with a one-game final.', suits: '8, 16 teams',
    stages: [stage('round_robin', { name: 'Group stage', groups: 2, legs: 2 }), stage('single_elim', { name: 'Knockout', qualifyPerGroup: 2, games: 2, seriesType: 'aggregate', finalGames: 1, finalSeriesType: 'best_of' })] },
  { id: 'swiss', name: 'Swiss tournament', from: 'NAF tournaments', blurb: 'A fixed number of rounds, pairing teams on equal points who have not met. Ranked on points, then strength of schedule.', suits: '6+ teams',
    stages: [stage('swiss', { rounds: 5 })], tiebreakers: ['sos', 'td_diff', 'cas_diff'] },
  { id: 'swiss-cut', name: 'Swiss + top-4 cut', from: 'Tournament play', blurb: 'Swiss rounds, then the top four play semi-finals and a final.', suits: '8+ teams',
    stages: [stage('swiss', { name: 'Swiss rounds', rounds: 4 }), stage('single_elim', { name: 'Top cut', qualifyPerGroup: 4 })], tiebreakers: ['sos', 'td_diff', 'cas_diff'] },
  { id: 'knockout', name: 'Knockout cup', from: 'Blood Bowl major tournaments', blurb: 'A seeded single-elimination bracket. Byes go to the top seeds.', suits: 'any number',
    stages: [stage('single_elim')] },
  { id: 'chaos-cup', name: 'Chaos Cup', from: 'Blood Bowl lore', blurb: 'Open to anyone who signs up, no seeding: a random draw for every round of a knockout.', suits: 'any number',
    stages: [stage('single_elim', { name: 'Chaos Cup', draw: 'redraw', seeding: 'random' })] },
  { id: 'double-elim', name: 'Double elimination', from: 'Esports, fighting games', blurb: 'Out after two lost ties. The grand final is replayed if the losers\' bracket winner wins it.', suits: '4+ teams',
    stages: [stage('double_elim')] },
  { id: 'cws', name: 'College World Series', from: 'NCAA baseball', blurb: 'Two double-elimination brackets of four; the bracket winners play a best-of-three final.', suits: '8 teams',
    stages: [stage('double_elim', { name: 'Brackets', groups: 2 }), stage('single_elim', { name: 'Finals', qualifyPerGroup: 1, games: 3, finalGames: 3 })] },
  { id: 'ncaa-baseball', name: 'Regionals to World Series', from: 'NCAA baseball tournament', blurb: 'Four-team double-elimination regionals, best-of-three super regionals, then the College World Series brackets and a best-of-three final.', suits: '32 teams (or 16)',
    stages: [
      stage('double_elim', { name: 'Regionals', groups: 8, seeding: 'tv' }),
      stage('single_elim', { name: 'Super regionals', groups: 4, qualifyPerGroup: 1, games: 3, finalGames: 3 }),
      stage('double_elim', { name: 'World Series brackets', groups: 2, qualifyPerGroup: 1 }),
      stage('single_elim', { name: 'Finals', qualifyPerGroup: 1, games: 3, finalGames: 3 }),
    ] },
  { id: 'league-page', name: 'League + Page playoff', from: 'Australian football, curling', blurb: 'A regular season, then the top four play a Page playoff: the top two get a second chance.', suits: '5+ teams',
    stages: [stage('round_robin', { name: 'Regular season' }), stage('page', { name: 'Finals', qualifyPerGroup: 4 })] },
  { id: 'league-stepladder', name: 'League + stepladder', from: 'Bowling, the PBA', blurb: 'A regular season, then a stepladder: the lowest qualifiers play first and the league winner waits in the final.', suits: '5+ teams',
    stages: [stage('round_robin', { name: 'Regular season' }), stage('stepladder', { name: 'Stepladder finals', qualifyPerGroup: 4 })] },
  { id: 'best-of-series', name: 'Play-off series', from: 'NBA, NHL, MLB', blurb: 'A regular season, then best-of-three play-off series with a best-of-five final.', suits: '6+ teams',
    stages: [stage('round_robin', { name: 'Regular season' }), stage('single_elim', { name: 'Play-offs', qualifyPerGroup: 4, games: 3, finalGames: 5 })] },
  { id: 'ladder', name: 'Challenge ladder', from: 'Club ladders', blurb: 'All season, challenge teams up to three places above you; beat them to take their place.', suits: 'any number',
    stages: [stage('ladder', { seeding: 'signup' })] },
  { id: 'ladder-playoffs', name: 'Ladder + play-offs', from: 'Club ladders', blurb: 'A challenge ladder season, then the top four play off.', suits: '5+ teams',
    stages: [stage('ladder', { name: 'Ladder season', seeding: 'signup' }), stage('single_elim', { name: 'Play-offs', qualifyPerGroup: 4 })] },
  { id: 'open', name: 'Open league', from: 'Blood Bowl open leagues', blurb: 'No fixtures: play whoever is free, as often as you like. A table ranks everyone.', suits: 'any number',
    stages: [stage('open', { seeding: 'signup' })] },
];

/** Ready-made formats; every stage after the first is seeded by where its teams finished. */
/** Later stages are seeded from the table, and the knockout stages after a season are play-offs. */
export const FORMAT_TEMPLATES: FormatTemplate[] = TEMPLATES.map((t) => ({
  ...t,
  stages: t.stages.map((s, i) => (i > 0 ? { ...s, seeding: 'rank' as const, playoff: isElimination(s.type) } : s)),
}));
