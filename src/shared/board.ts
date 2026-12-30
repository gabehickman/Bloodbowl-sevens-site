/**
 * Virtual pitch: a shared board for playing a match online. It enforces no Blood Bowl rules:
 * it only tracks pieces, the ball, turns, score, re-rolls and dice so two coaches can play
 * with their own rulebooks. Dice are rolled by the server so both coaches see the same result.
 */

import { ARGUE_THE_CALL_SEVENS, KICKOFF_CORE, KICKOFF_SEVENS, WEATHER, lookup } from './gamenight.ts';
import type { InjuryCode } from './postgame.ts';
import {
  SPECIAL_LABEL, SPECIAL_SKILL, TEST_LABEL, activationPlan, armourCheck, blockDice, casualtyResult, has, hasZone, injuryResult, lonerTarget, planBlock,
  freeAround, planFoul, profileKey, planTest, pushChoice, pushSquares, scrimmage, setupProblems, testOutcome, turnsPerHalf,
  type ActivationTrait, type CatchSource, type PitchProfile, type SpecialKind, type TestKind, type TestPlan, type Weather,
} from './pitchRules.ts';
import { compareNumbers } from './numbers.ts';

export type Side = 'home' | 'away';
export type PieceStatus = 'standing' | 'prone' | 'stunned';
export type DugoutBox = 'reserves' | 'ko' | 'cas';
export type DiceKind = 'd3' | 'd6' | '2d6' | 'd8' | 'd16' | 'block' | 'scatter';

export interface Piece {
  id: string;
  side: Side;
  /** Roster player assigned to this circle (null until a coach assigns one). */
  playerId: string | null;
  /** Square, or null when the piece is in a dugout box. */
  x: number | null;
  y: number | null;
  status: PieceStatus;
  dugout: DugoutBox | null;
  /** Marked as having moved this turn: locked in place until the turn changes. */
  moved?: boolean;
  /** Casualty result rolled on the pitch; it fills in the match report. */
  injury?: { code: InjuryCode; label: string } | null;
  /** Square the piece was on when an injury took it off (an Apothecary can put a KO'd player back). */
  lastSquare?: Square | null;
  /** Apothecary used on a Casualty: the two results to choose from. */
  apothecary?: { first: { code: InjuryCode; label: string }; second: { code: InjuryCode; label: string } } | null;
  /** Square the piece last moved from this turn, for dodges and jumps (skills of opponents marking it). */
  from?: Square | null;
  /** Distracted: no tackle zone until the player is next activated (Bone Head, Really Stupid, Hypnotic Gaze). */
  distracted?: boolean;
  /** Rooted (Take Root): cannot leave the square until Knocked Down, Placed Prone or the drive ends. */
  rooted?: boolean;
  /** Once-per-turn re-rolls used this turn (Dodge, Sure Feet, Pro). */
  used?: string[];
  /** Stunned during their own team's turn: they stay Stunned until the end of that team's next turn. */
  stunnedOwnTurn?: boolean;
}

/** Star Player Point actions a coach can credit on the pitch. A kill is a casualty that killed. */
export type AwardKind = 'td' | 'cas' | 'kill' | 'cmp' | 'int' | 'ttm';
export const AWARDS: { kind: AwardKind; label: string; spp: 'td' | 'cas' | 'cmp' | 'int' | 'ttm' }[] = [
  { kind: 'td', label: 'Touchdown', spp: 'td' },
  { kind: 'cas', label: 'Casualty', spp: 'cas' },
  { kind: 'kill', label: 'Casualty (killed)', spp: 'cas' },
  { kind: 'cmp', label: 'Completed pass', spp: 'cmp' },
  { kind: 'int', label: 'Interception', spp: 'int' },
  { kind: 'ttm', label: 'Landed team-mate throw', spp: 'ttm' },
];
export interface SppEvent {
  id: number; side: Side; playerId: string; kind: AwardKind; half: number; turn: number;
  /** Credited by one coach and not yet confirmed by the other: it counts for nothing (not even the score) until then. */
  pending?: boolean;
  /** Who entered a pending entry: anyone but them can confirm it (the commissioner can act for either team, but never confirms their own entry). */
  by?: string;
}

export interface Square { x: number; y: number }

export interface BoardLog { n: number; at: string; side: Side | null; who: string; text: string; dice?: { kind: DiceKind; results: string[] } }

export interface BoardState {
  /** Squares from end zone to end zone, and from sideline to sideline. */
  length: number;
  width: number;
  /** Width of each wide zone, for the pitch markings. */
  wide: number;
  pieces: Piece[];
  ball: { x: number; y: number } | null;
  /** Piece carrying the ball (the ball's square follows it). */
  carrier: string | null;
  half: number;
  /** Turns completed by each side this half. */
  turns: Record<Side, number>;
  active: Side;
  score: [number, number];
  rerolls: Record<Side, number>;
  log: BoardLog[];
  seq: number;
  /** Snapshots for undo, newest last. */
  undo: { side: Side; snapshot: string }[];
  /** Star Player Point actions credited during the game; they fill in the match report. */
  events: SppEvent[];
  eventSeq: number;
  /** Turn clock: a limit in seconds (0 = just count up), and whether running out ends the turn. */
  timer: { seconds: number; force: boolean; startedAt: string | null };
  /** The range ruler, as placed by a coach (both coaches see it). */
  ruler: { from: Square; to: Square; side: Side } | null;
  /** Current weather, once rolled. */
  weather: { name: Weather; roll: number } | null;
  /** Team re-rolls at the start of the game; they come back at half-time. */
  startRerolls: Record<Side, number>;
  /** Apothecaries left to use this game (the team's own plus any Wandering Apothecaries). */
  apothecaries: Record<Side, number>;
  /** The last kick-off event, shown under the score. */
  kickoff: { name: string; effect: string; roll: number } | null;
  /** The last block this turn, so an Armour roll knows the blocker's Mighty Blow and Claws. */
  lastBlock?: { attacker: string; defender: string } | null;
  /** The last test or block, so it can be re-rolled. */
  lastRoll?: LastRoll | null;
  /** Each side's Sevens Veteran has used their once-per-game re-roll. */
  veteranUsed?: Record<Side, boolean>;
  /** A "You're outta here!" means that coach cannot Argue the Call again this game. */
  argueBanned?: Record<Side, boolean>;
  /** A block result being applied: where the pushed player goes, then whether the blocker follows up. */
  push?: PendingPush | null;
  /** The match has started: both coaches pressed Start the match (or one coach plays both sides). */
  started?: boolean;
  /** Which coaches have pressed Start the match. */
  ready?: Record<Side, boolean>;
  /** A drive is being set up (after a touchdown): both teams line up again and `kicking` kicks off. Cleared by the kick-off roll. */
  setup?: { kicking: Side } | null;
}

/** What coaches may do on the pitch before the match starts: line up, set up, talk, and say they are ready. */
export const BEFORE_START: BoardAction['type'][] = ['assign', 'auto_assign', 'add_piece', 'remove_piece', 'move', 'reset_positions', 'note', 'undo', 'ready', 'force_start', 'refit'];
/** What coaches may do while a touchdown waits for the other coach to confirm it: the drive is over until then. */
export const WHILE_TD_PENDING: BoardAction['type'][] = ['confirm_award', 'reject_award', 'unaward', 'note', 'undo', 'ruler', 'ruler_clear', 'timer'];

/**
 * A Push Back in progress. `stage: 'square'`: the chooser picks where `current` is pushed (one of `options`,
 * or the crowd); a pick on an occupied square pushes that player on. `stage: 'follow'`: the blocker may follow up.
 * Nothing moves until the whole chain is decided; the target is knocked down after the follow-up (BB2025).
 */
export interface PendingPush {
  stage: 'square' | 'follow';
  attacker: string;
  defender: string;
  /** Knock the target down once the push is done (POW, or Stumble against a player without Dodge). */
  knock: boolean;
  follow: 'may' | 'must' | 'no';
  blitz: boolean;
  /** Where each player in the push started, to check nobody has been moved by hand meanwhile. */
  at: Record<string, Square>;
  /** Pushes decided so far, in order: the target first, then any chain-pushed players. */
  chain: { id: string; to: Square | 'crowd' }[];
  current: string;
  chooser: Side;
  options: Square[];
  crowd: boolean;
  /** Skills that shaped the choice, for the coaches. */
  note?: string;
}

/** A roll that can still be re-rolled. */
export type LastRoll =
  | { kind: 'test'; side: Side; pieceId: string; test: TestKind; plan: TestPlan; roll: number; ok: boolean; rerolled?: boolean }
  | { kind: 'block'; side: Side; pieceId: string; targetId: string; dice: number; chooser: Side; results: string[]; blitz: boolean; rerolled?: boolean };

export type RerollSource = 'team' | 'skill' | 'pro' | 'veteran' | 'brawler';
export const REROLL_LABEL: Record<RerollSource, string> = { team: 'Team re-roll', skill: 'Skill re-roll', pro: 'Pro', veteran: 'Veteran', brawler: 'Brawler' };

export type BoardAction =
  | { type: 'assign'; pieceId: string; playerId: string | null }
  | { type: 'auto_assign' }
  | { type: 'add_piece' }
  | { type: 'remove_piece'; pieceId: string }
  | { type: 'move'; pieceId: string; x: number; y: number }
  | { type: 'dugout'; pieceId: string; box: DugoutBox }
  | { type: 'status'; pieceId: string; status: PieceStatus }
  | { type: 'ball'; x: number; y: number }
  | { type: 'carry'; pieceId: string }
  | { type: 'ball_off' }
  | { type: 'roll'; kind: DiceKind; count?: number }
  | { type: 'end_turn' }
  | { type: 'set_active'; side: Side }
  | { type: 'next_half' }
  | { type: 'score'; side: Side; delta: number }
  | { type: 'reroll'; side: Side; delta: number }
  | { type: 'reset_positions' }
  | { type: 'note'; text: string }
  | { type: 'undo' }
  | { type: 'ready'; ready: boolean }
  | { type: 'force_start' }
  | { type: 'award'; pieceId: string; kind: AwardKind }
  | { type: 'unaward'; eventId: number }
  | { type: 'confirm_award'; eventId: number }
  | { type: 'reject_award'; eventId: number }
  | { type: 'moved'; pieceId: string; moved: boolean }
  | { type: 'timer'; seconds: number; force: boolean }
  | { type: 'timer_start' }
  | { type: 'ruler'; from: Square; to: Square }
  | { type: 'ruler_clear' }
  | { type: 'scatter'; mode: 'bounce' | 'scatter' | 'deviate' }
  | { type: 'throw_in' }
  | { type: 'weather' }
  | { type: 'kickoff' }
  | { type: 'test'; pieceId: string; kind: TestKind; extra?: number; breakTackle?: boolean; source?: CatchSource; accurate?: boolean }
  | { type: 'armour'; pieceId: string; plusOne?: boolean; claws?: boolean; mod?: number }
  | { type: 'foul'; pieceId: string; targetId: string; chainsaw?: boolean }
  | { type: 'condition'; pieceId: string; condition: 'distracted' | 'rooted'; on: boolean }
  | { type: 'activation'; pieceId: string; trait: ActivationTrait; blockDeclared?: boolean; targetId?: string }
  | { type: 'special'; pieceId: string; targetId: string; kind: SpecialKind }
  | { type: 'reroll_last'; source: RerollSource; die?: number }
  | { type: 'argue'; pieceId: string; friends?: boolean }
  | { type: 'refit' }
  | { type: 'apothecary'; pieceId: string }
  | { type: 'apothecary_pick'; pieceId: string; pick: 'first' | 'second' }
  | { type: 'apothecaries'; side: Side; delta: number }
  | { type: 'ko_recovery'; bonus?: Partial<Record<Side, number>> }
  | { type: 'block'; pieceId: string; targetId: string; extra?: { attacker?: number; defender?: number }; blitz?: boolean }
  | { type: 'block_result'; face: BlockFace; juggernaut?: boolean; wrestle?: boolean }
  | { type: 'push_to'; x?: number; y?: number; crowd?: boolean }
  | { type: 'follow_up'; follow: boolean }
  | { type: 'push_cancel' };

export class BoardError extends Error {}

export const BLOCK_FACES = ['Player Down', 'Both Down', 'Push', 'Push', 'Stumble', 'Pow'] as const;
export type BlockFace = (typeof BLOCK_FACES)[number];
/** D8 scatter: 1 2 3 across the top, 4 and 5 left/right, 6 7 8 along the bottom. */
export const SCATTER_ARROWS = ['↖', '↑', '↗', '←', '→', '↙', '↓', '↘'] as const;
export const DICE_LABEL: Record<DiceKind, string> = { d3: 'D3', d6: 'D6', '2d6': '2D6', d8: 'D8', d16: 'D16', block: 'Block', scatter: 'Scatter' };

const UNDO_LIMIT = 15;
const LOG_LIMIT = 250;

/** Sevens is played on a 20 x 11 pitch; anything else uses the full 26 x 15 pitch. */
export function pitchFor(playersOnPitch: number) {
  return playersOnPitch <= 7 ? { length: 20, width: 11, wide: 2 } : { length: 26, width: 15, wide: 4 };
}

/** Default formation: pieces spread over the back of their own half, the line of scrimmage left clear. */
/**
 * A legal kick-off set-up: three players on the Line of Scrimmage in the centre field, the rest behind them, with no
 * more in each Wide Zone than the rules allow (one in Sevens, two otherwise). The spots come in this order: the
 * Line of Scrimmage first, then the centre behind it, then the wide zones.
 */
export function formation(side: Side, count: number, length: number, width: number): { x: number; y: number }[] {
  const los = scrimmage(length)[side];
  const back = (n: number) => (side === 'home' ? los - n : los + n);
  const mid = Math.floor(width / 2);
  const wide = Math.max(0, Math.floor((width - 7) / 2));
  const sevens = width <= 11;
  const line = [[0, mid], [0, mid - 1], [0, mid + 1]];
  const centre = sevens ? [[3, mid - 2], [3, mid + 2]] : [[2, mid - 2], [2, mid + 2], [4, mid], [6, mid]];
  const flanks = [[2, wide - 1], [2, width - wide]];
  if (!sevens) flanks.push([4, wide - 3], [4, width - wide + 2]);
  // more players than a full team (extra circles): keep filling the centre further back
  const extra = [[5, mid - 2], [5, mid + 2], [7, mid - 1], [7, mid + 1], [8, mid]];
  return [...line, ...centre, ...flanks, ...extra]
    .map(([d, y]) => ({ x: back(d), y }))
    .filter((p) => p.x > 0 && p.x < length - 1 && p.y >= 0 && p.y < width)
    .slice(0, count);
}

/** A player as the automatic line-up sees them. */
export interface LineupCandidate { id: string; number: string; value: number; st: number; ma: number }

/**
 * The automatic line-up: the most valuable players start (ties to the lower shirt number), the rest wait in Reserves.
 * Among the starters the strongest (then the slowest) take the front spots of the formation, the fast ones the back.
 * Returns the player ids in circle order: starters first, in formation order, then the reserves.
 */
export function lineupOrder(players: LineupCandidate[], onPitch: number): string[] {
  const byValue = [...players].sort((a, b) => b.value - a.value || compareNumbers(a.number, b.number));
  const starters = byValue.slice(0, onPitch).sort((a, b) => b.st - a.st || a.ma - b.ma || compareNumbers(a.number, b.number));
  const reserves = byValue.slice(onPitch).sort((a, b) => compareNumbers(a.number, b.number));
  return [...starters, ...reserves].map((p) => p.id);
}

/**
 * A new pitch with each team in its kick-off formation. With `lineups` (player ids in circle order, see lineupOrder)
 * the circles are filled from the rosters straight away, and players beyond those on the pitch get circles in Reserves.
 */
export function newBoard(playersOnPitch: number, rerolls: Record<Side, number>, apothecaries: Record<Side, number> = { home: 0, away: 0 },
  lineups?: Record<Side, string[]>): BoardState {
  const { length, width, wide } = pitchFor(playersOnPitch);
  const pieces: Piece[] = [];
  for (const side of ['home', 'away'] as const) {
    const ids = lineups?.[side] ?? [];
    const spots = formation(side, playersOnPitch, length, width);
    spots.forEach((p, i) =>
      pieces.push({ id: `${side[0]}${i + 1}`, side, playerId: ids[i] ?? null, x: p.x, y: p.y, status: 'standing', dugout: null }));
    ids.slice(spots.length).forEach((playerId, i) =>
      pieces.push({ id: `${side[0]}${spots.length + i + 1}`, side, playerId, x: null, y: null, status: 'standing', dugout: 'reserves' }));
  }
  return {
    length, width, wide, pieces, ball: null, carrier: null, half: 1, turns: { home: 0, away: 0 }, active: 'home',
    score: [0, 0], rerolls: { ...rerolls }, log: [], seq: 0, undo: [],
    events: [], eventSeq: 0, timer: { seconds: DEFAULT_TURN_SECONDS, force: false, startedAt: null }, ruler: null,
    weather: null, startRerolls: { ...rerolls }, apothecaries: { ...apothecaries }, kickoff: null,
    started: false, ready: { home: false, away: false },
  };
}

/** The tabletop game gives each turn four minutes. */
export const DEFAULT_TURN_SECONDS = 240;

/** Boards saved before the newer tools existed get their defaults. */
export function normalizeBoard(s: BoardState): BoardState {
  s.events ??= [];
  s.eventSeq ??= s.events.reduce((m, e) => Math.max(m, e.id), 0);
  s.timer ??= { seconds: DEFAULT_TURN_SECONDS, force: false, startedAt: null };
  s.ruler ??= null;
  s.weather ??= null;
  s.startRerolls ??= { ...s.rerolls };
  s.apothecaries ??= { home: 0, away: 0 };
  s.kickoff ??= null;
  s.veteranUsed ??= { home: false, away: false };
  s.argueBanned ??= { home: false, away: false };
  s.ready ??= { home: false, away: false };
  // a pitch from before the start check that had been used is a game already under way
  s.started ??= s.seq > 0;
  s.setup ??= null;
  return s;
}

/**
 * Rebuild the pitch for a different number of players (the match's ruleset changed after the board was
 * made). Score, turns, re-rolls, log and Star Player Points stay; players on the pitch line up again.
 */
export function refitBoard(state: BoardState, playersOnPitch: number): BoardState {
  const s: BoardState = normalizeBoard(structuredClone(state));
  const { length, width, wide } = pitchFor(playersOnPitch);
  s.length = length; s.width = width; s.wide = wide;
  s.ball = null; s.carrier = null; s.ruler = null; s.lastBlock = null; s.lastRoll = null;
  for (const side of ['home', 'away'] as const) {
    const onPitch = s.pieces.filter((p) => p.side === side && p.dugout === null);
    const spots = formation(side, playersOnPitch, length, width);
    onPitch.forEach((p, i) => {
      delete p.from; delete p.moved; delete p.rooted; delete p.distracted;
      if (i < spots.length) { p.x = spots[i].x; p.y = spots[i].y; p.status = 'standing'; } else { p.x = null; p.y = null; p.dugout = 'reserves'; p.status = 'standing'; }
    });
    const have = s.pieces.filter((p) => p.side === side).length;
    for (let i = have; i < playersOnPitch; i++) {
      let n = i + 1;
      while (s.pieces.some((p) => p.id === `${side[0]}${n}`)) n++;
      s.pieces.push({ id: `${side[0]}${n}`, side, playerId: null, x: null, y: null, status: 'standing', dugout: 'reserves' });
    }
  }
  return s;
}

// ---------------------------------------------------------------- passing and scatter

/** D8 directions, numbered as on the scatter template: 1 2 3 above, 4 5 beside, 6 7 8 below. */
export const SCATTER_DIRS: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export type PassBand = 'quick' | 'short' | 'long' | 'bomb' | 'out';
export const PASS_BANDS: Record<PassBand, { label: string; modifier: number | null }> = {
  quick: { label: 'Quick Pass', modifier: 0 },
  short: { label: 'Short Pass', modifier: -1 },
  long: { label: 'Long Pass', modifier: -2 },
  bomb: { label: 'Long Bomb', modifier: -3 },
  out: { label: 'Out of range', modifier: null },
};

/**
 * Range ruler: the distance between the centres of the two squares, in squares, read against the
 * ruler's bands (Quick up to 3, Short up to 6, Long up to 10, Long Bomb up to 13). A target on a
 * boundary takes the longer range, as the ruler does.
 */
export function passRange(from: Square, to: Square): { band: PassBand; distance: number } {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const band: PassBand = distance < 3.5 ? 'quick' : distance < 6.5 ? 'short' : distance < 10.5 ? 'long' : distance < 13.5 ? 'bomb' : 'out';
  return { band, distance: Math.round(distance * 10) / 10 };
}

/** Squares the ruler's centre line crosses between thrower and target (not their own squares). */
export function squaresUnder(from: Square, to: Square): Square[] {
  const out: Square[] = [];
  const dx = to.x - from.x, dy = to.y - from.y;
  const eps = 1e-9;
  for (let x = Math.min(from.x, to.x); x <= Math.max(from.x, to.x); x++) {
    for (let y = Math.min(from.y, to.y); y <= Math.max(from.y, to.y); y++) {
      if ((x === from.x && y === from.y) || (x === to.x && y === to.y)) continue;
      // Liang-Barsky: does the segment touch the square [x-0.5, x+0.5] x [y-0.5, y+0.5]?
      let t0 = 0, t1 = 1;
      const clip = (p: number, q: number) => {
        if (Math.abs(p) < eps) return q >= -eps;
        const r = q / p;
        if (p < 0) { if (r > t1 + eps) return false; t0 = Math.max(t0, r); } else { if (r < t0 - eps) return false; t1 = Math.min(t1, r); }
        return true;
      };
      if (clip(-dx, from.x - (x - 0.5)) && clip(dx, x + 0.5 - from.x) && clip(-dy, from.y - (y - 0.5)) && clip(dy, y + 0.5 - from.y)) out.push({ x, y });
    }
  }
  return out;
}

/** Squares in a standing player's tackle zone (the eight around it). */
export function tackleZones(state: Pick<BoardState, 'pieces' | 'length' | 'width'>): Record<Side, Map<string, number>> {
  const zones = { home: new Map<string, number>(), away: new Map<string, number>() };
  for (const p of state.pieces) {
    if (p.dugout !== null || p.x == null || p.y == null || p.status !== 'standing' || p.distracted) continue;
    for (const [dx, dy] of SCATTER_DIRS) {
      const x = p.x + dx, y = p.y + dy;
      if (x < 0 || y < 0 || x >= state.length || y >= state.width) continue;
      const k = `${x},${y}`;
      zones[p.side].set(k, (zones[p.side].get(k) ?? 0) + 1);
    }
  }
  return zones;
}

/** What the pitch recorded, per player, in match-report terms. */
export function pitchTally(state: Pick<BoardState, 'events' | 'score'> & { pieces?: Piece[] }) {
  type Line = { td: number; cas: number; kills: number; cmp: number; int: number; ttm: number };
  const players: Record<Side, Record<string, Line>> = { home: {}, away: {} };
  for (const e of state.events) {
    if (e.pending) continue; // not confirmed by the other coach: it doesn't count
    const l = (players[e.side][e.playerId] ??= { td: 0, cas: 0, kills: 0, cmp: 0, int: 0, ttm: 0 });
    if (e.kind === 'kill') { l.cas++; l.kills++; } else l[e.kind]++;
  }
  const injuries: Record<Side, Record<string, InjuryCode>> = { home: {}, away: {} };
  for (const p of state.pieces ?? []) if (p.playerId && p.injury) injuries[p.side][p.playerId] = p.injury.code;
  return { score: [...state.score] as [number, number], players, events: state.events.filter((e) => !e.pending).length, injuries };
}

/** If the turn clock is set to end turns and has run out, end the turn. Returns null when nothing changes. */
export function expireTurn(state: BoardState, now: Date = new Date()): BoardState | null {
  const t = state.timer;
  if (!t || !t.force || !t.seconds || !t.startedAt) return null;
  if (now.getTime() < Date.parse(t.startedAt) + t.seconds * 1000) return null;
  const s: BoardState = structuredClone(state);
  const side = s.active;
  s.turns[side]++;
  s.seq++;
  s.log.push({ n: s.seq, at: now.toISOString(), side, who: 'Turn clock', text: `ran out: turn ${s.turns[side]} is over.` });
  if (s.log.length > LOG_LIMIT) s.log.splice(0, s.log.length - LOG_LIMIT);
  turnChanged(s, side === 'home' ? 'away' : 'home', now.toISOString());
  recoverStunned(s, side);
  return s;
}

/**
 * The end of a team's turn: its players who began the turn Stunned roll over to Prone. One Stunned during
 * this very turn (a failed dodge, a Both Down) stays Stunned through their team's next turn.
 */
function recoverStunned(s: BoardState, side: Side) {
  for (const p of s.pieces) {
    if (p.side !== side) continue;
    if (p.status === 'stunned' && !p.stunnedOwnTurn) p.status = 'prone';
    delete p.stunnedOwnTurn;
  }
}
/** Marks a player Stunned, remembering whether it happened in their own team's turn. */
function stun(s: BoardState, p: Piece) {
  p.status = 'stunned';
  if (p.side === s.active) p.stunnedOwnTurn = true; else delete p.stunnedOwnTurn;
}

/** A new turn: the clock restarts, "moved" markers and the ruler are cleared. */
function turnChanged(s: BoardState, active: Side, at: string) {
  s.active = active;
  s.timer.startedAt = at;
  s.ruler = null;
  s.lastBlock = null;
  s.lastRoll = null;
  s.push = null;
  for (const p of s.pieces) { delete p.moved; delete p.from; delete p.used; }
}

const sq = (p: Square) => `square ${p.x + 1}-${p.y + 1}`;

export interface ActContext {
  side: Side;
  /** Display name of the coach acting. */
  who: string;
  /** Roster player ids available to each side (active players). */
  roster: Record<Side, { id: string; label: string }[]>;
  rng?: () => number;
  now?: string;
  /** Stats and skills of each roster player, for the rules-aware rolls. */
  profiles?: Record<string, PitchProfile>;
  /** Which injury table the game uses. */
  injuries?: 'core' | 'sevens';
  /** Players a side fields, from the match's ruleset: 7 means the Sevens rules (Spike! Journal 22). */
  playersOnPitch?: number;
  /**
   * Two different coaches play the sides, so the match only starts once both press Start the match.
   * Off for a practice pitch, or when one coach plays both teams.
   */
  needsReady?: boolean;
  /** The coach acting is the commissioner, who can start a match without waiting. */
  admin?: boolean;
  /**
   * The sides the acting coach plays themselves. A coach who entered a Star Player Point action can't confirm it
   * by acting for the other side (a commissioner may act for either side, but not to confirm their own entry).
   */
  ownSides?: Side[];
}

const inside = (s: BoardState, x: number, y: number) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < s.length && y < s.width;

export function rollDice(kind: DiceKind, count = 1, rng: () => number = Math.random): string[] {
  const d = (n: number) => 1 + Math.floor(rng() * n);
  const n = Math.max(1, Math.min(3, Math.floor(count) || 1));
  switch (kind) {
    case 'd3': case 'd6': case 'd8': case 'd16': {
      const sides = Number(kind.slice(1));
      return Array.from({ length: n }, () => String(d(sides)));
    }
    case '2d6': { const a = d(6), b = d(6); return [String(a), String(b), `= ${a + b}`]; }
    case 'block': return Array.from({ length: n }, () => BLOCK_FACES[d(6) - 1]);
    case 'scatter': { const r = d(8); return [`${r} ${SCATTER_ARROWS[r - 1]}`]; }
  }
}

/** The unmodified target of a test, as the log shows it. */
function testBase(kind: TestKind, prof: PitchProfile): string {
  if (kind === 'rush' || kind === 'secure') return '2+';
  if (kind === 'standup') return '4+';
  if (kind === 'pass') return `PA ${prof.pa ?? '–'}${prof.pa ? '+' : ''}`;
  return `AG ${prof.ag}+`;
}

/** Apply one action for `ctx.side`. Returns a new state and leaves the input untouched. */
export function applyBoardAction(input: BoardState, action: BoardAction, ctx: ActContext): BoardState {
  const s: BoardState = normalizeBoard(structuredClone(input));
  const side = ctx.side;
  const rng = ctx.rng ?? Math.random;
  const at = ctx.now ?? new Date().toISOString();
  const say = (text: string, dice?: BoardLog['dice']) => {
    s.seq++;
    s.log.push({ n: s.seq, at, side, who: ctx.who, text, dice });
    if (s.log.length > LOG_LIMIT) s.log.splice(0, s.log.length - LOG_LIMIT);
  };
  const remember = () => {
    const { undo: _u, log: _l, ...rest } = input;
    s.undo.push({ side, snapshot: JSON.stringify(rest) });
    if (s.undo.length > UNDO_LIMIT) s.undo.splice(0, s.undo.length - UNDO_LIMIT);
  };
  const piece = (id: string, own: boolean | 'push' = true) => {
    const p = s.pieces.find((x) => x.id === id);
    if (!p) throw new BoardError('That piece is not on the board.');
    if (own && p.side !== side) {
      if (own !== 'push') throw new BoardError("You can only change your own team's pieces.");
      if (s.active !== side) throw new BoardError("You can only move your own team's pieces, or push your opponent's on your own turn.");
    }
    return p;
  };
  const label = (p: Piece) => {
    const r = ctx.roster[p.side].find((x) => x.id === p.playerId);
    return r ? r.label : `an unassigned ${p.side} piece`;
  };
  const occupant = (x: number, y: number) => s.pieces.find((p) => p.x === x && p.y === y && p.dugout === null);
  const d6 = () => 1 + Math.floor(rng() * 6);
  const d16 = () => 1 + Math.floor(rng() * 16);
  const profileOf = (p: Piece) => (p.playerId ? ctx.profiles?.[profileKey(p)] : undefined);
  const allProfiles = () => Object.fromEntries(s.pieces.filter((x) => x.playerId).map((x) => [profileKey(x), profileOf(x)]));
  const players = ctx.playersOnPitch ?? (s.length <= 20 ? 7 : 11);
  const sevens = players <= 7;
  /**
   * Armour, then injury, Regeneration and casualty for a player who was knocked down, fouled or hit by a
   * special action. The +1 (Mighty Blow, Dirty Player) goes on armour only if that is what breaks it,
   * otherwise on injury. Iron Hard Skin stops modifiers to the Armour roll only. A Chainsaw player who goes
   * down always takes +3 on their own Armour roll. `unmodified` (Stab, Projectile Vomit) allows no modifier;
   * `stays` leaves a Standing player up unless the injury puts them down.
   */
  const knockDown = (p: Piece, prof: PitchProfile, o: { plusOne?: boolean; claws?: boolean; mod?: number; foul?: boolean; unmodified?: boolean; stays?: boolean }) => {
    if (p.status === 'standing' && !o.stays) { p.status = 'prone'; dropBall(p); }
    if (p.status !== 'standing') delete p.rooted;
    const dice: [number, number] = [d6(), d6()];
    const saw = has(prof, 'Chainsaw') && !o.unmodified && !o.foul && !o.stays ? 3 : 0;
    const arm = o.unmodified
      ? armourCheck(dice, prof.av, undefined, {})
      : armourCheck(dice, prof.av, prof, { plusOne: o.plusOne, claws: o.claws, mod: (o.mod ?? 0) + saw });
    const results = [String(dice[0]), String(dice[1]), `= ${arm.total}`];
    const armourDouble = dice[0] === dice[1];
    const armText = saw ? `${arm.text} (Chainsaw: +3 against them.)` : arm.text;
    if (!arm.broken) return { text: armText, results, broken: false, armourDouble, injuryDouble: false };
    const injMod = o.plusOne && !arm.usedPlusOne && !o.unmodified ? 1 : 0;
    const inj = sufferInjury(p, prof, injMod, results);
    return { text: `${armText} ${inj.text}`, results, broken: true, armourDouble, injuryDouble: inj.double };
  };
  /**
   * The Injury roll and what follows: Stunned, KO'd or a Casualty (Regeneration first, then the Casualty roll).
   * `crowd`: Injury by the Crowd, where a Stunned player goes to the Reserves box instead.
   */
  const sufferInjury = (p: Piece, prof: PitchProfile, injMod: number, results: string[], crowd = false) => {
    const i1 = d6(), i2 = d6();
    const inj = injuryResult(i1 + i2 + injMod, ctx.injuries ?? 'core', prof);
    let text = `Injury roll ${i1}+${i2}${injMod ? '+1' : ''} = ${i1 + i2 + injMod}: ${inj.label}${crowd && inj.step === 'stunned' ? ', so to the Reserves box' : ''}.`;
    results.push(`inj ${i1}+${i2}${injMod ? '+1' : ''}`);
    if (inj.step === 'stunned' && !crowd) { stun(s, p); delete p.rooted; dropBall(p); }
    else if (inj.step === 'stunned') {
      dropBall(p);
      if (p.x != null && p.y != null) p.lastSquare = { x: p.x, y: p.y };
      p.x = null; p.y = null; p.status = 'standing'; p.dugout = 'reserves';
      delete p.rooted; delete p.distracted;
    } else {
      dropBall(p);
      if (p.x != null && p.y != null) p.lastSquare = { x: p.x, y: p.y };
      p.x = null; p.y = null; p.status = 'standing';
      delete p.rooted; delete p.distracted;
      if (inj.step === 'ko') p.dugout = 'ko';
      else {
        p.dugout = 'cas';
        // Regeneration is rolled before the Casualty roll: on a 4+ there is no Casualty roll at all
        const regen = has(prof, 'Regeneration') ? d6() : 0;
        if (regen) results.push(`regen ${regen}`);
        if (regen >= 4) { p.injury = null; p.dugout = 'reserves'; text += ` Regeneration ${regen}: they regenerate and go to Reserves.`; }
        else {
          if (regen) text += ` Regeneration ${regen}: no luck.`;
          if (inj.step === 'bh') p.injury = { code: 'bh', label: 'Badly Hurt' };
          else if (inj.sevens) p.injury = { code: inj.sevens, label: inj.label };
          else {
            const c = d16(), lasting = d6();
            const decay = has(prof, 'Decay') ? 1 : 0;
            const total = c + prof.niggles + decay;
            const cas = casualtyResult(total, lasting);
            p.injury = cas;
            text += ` Casualty roll D16 ${c}${prof.niggles ? `+${prof.niggles} (Niggling)` : ''}${decay ? '+1 (Decay)' : ''} = ${total}${cas.code.startsWith('li-') ? `, Lasting Injury D6 ${lasting}` : ''}: ${cas.label}.`;
            results.push(`cas ${total}`);
          }
        }
      }
    }
    return { text, double: i1 === i2 };
  };
  const near = (a: Piece, b: Piece) => a.dugout === null && b.dugout === null && a.x != null && b.x != null && Math.max(Math.abs(a.x - b.x!), Math.abs(a.y! - b.y!)) === 1;
  const activated = (p: Piece) => { if (p.side === side) delete p.distracted; };
  const dropBall = (p: Piece) => {
    if (s.carrier === p.id) { s.carrier = null; s.ball = p.x != null && p.y != null ? { x: p.x, y: p.y } : s.ball; }
  };


  // ---------- pushes (BB2025 "Pushed Players", "Chain Pushes", "Pushed into the Crowd", "Follow-up") ----------
  /** The squares the player being pushed can go to now, and who picks. `first`: the target of the block itself. */
  const offerPush = (p: Piece, pusher: Piece, first: boolean) => {
    const pp = s.push!;
    const from = { x: pusher.x!, y: pusher.y! };
    const atNow = { x: p.x!, y: p.y! };
    pp.at[p.id] = atNow;
    const a = s.pieces.find((x) => x.id === pp.attacker)!;
    const ap = profileOf(a), prof = profileOf(p);
    // nobody has moved yet: a square is taken if a player is in it or a push already decided ends there
    const taken = (x: number, y: number) => !!occupant(x, y) || pp.chain.some((c) => c.to !== 'crowd' && c.to.x === x && c.to.y === y);
    const standFirm = (x: number, y: number) => {
      const q = occupant(x, y);
      return !!q && q.status === 'standing' && has(profileOf(q), 'Stand Firm') && !(pp.blitz && has(ap, 'Juggernaut') && q.side !== a.side);
    };
    pp.current = p.id; pp.chooser = a.side; pp.crowd = false; pp.note = undefined;
    const around = freeAround(atNow, s.length, s.width, taken);
    if (has(prof, 'Sidestep') && p.status === 'standing' && !has(ap, 'Grab') && around.length) { pp.chooser = p.side; pp.options = around; pp.note = 'Sidestep: any free square next to them'; return; }
    if (first && has(ap, 'Grab') && !pp.blitz && around.length) { pp.options = around; pp.note = 'Grab: any free square next to them'; return; }
    const choice = pushChoice(pushSquares(from, atNow, s.length, s.width), taken, standFirm);
    pp.options = choice.kind === 'squares' || choice.kind === 'chain' ? choice.squares : [];
    pp.crowd = choice.kind === 'crowd';
    if (choice.kind === 'chain') pp.note = 'no free square: a chain push';
  };
  /** The players have not been moved by hand since the push began. */
  const checkPush = (pp: PendingPush) => {
    for (const [id, q] of Object.entries(pp.at)) {
      const p = s.pieces.find((x) => x.id === id);
      if (!p || p.dugout !== null || p.x !== q.x || p.y !== q.y) {
        s.push = null;
        throw new BoardError('Players have moved since the push began: finish it by hand.');
      }
    }
  };
  /** Decides where the current player goes; an occupied square pushes its player on. */
  const pushStep = (to: Square | 'crowd') => {
    const pp = s.push!;
    const cur = s.pieces.find((x) => x.id === pp.current)!;
    pp.chain.push({ id: cur.id, to });
    const next = to === 'crowd' ? undefined : s.pieces.find((q) => q.dugout === null && q.x === to.x && q.y === to.y && !pp.chain.some((c) => c.id === q.id));
    if (next) { offerPush(next, cur, false); return; }
    applyPushes();
  };
  /** Applies a forced choice by itself (one square, only the crowd, or nowhere to go). */
  const autoPush = (): BoardState => {
    for (let guard = 0; guard < 30 && s.push?.stage === 'square'; guard++) {
      const pp = s.push;
      if (pp.options.length === 1 && !pp.crowd) pushStep(pp.options[0]);
      else if (!pp.options.length && pp.crowd) pushStep('crowd');
      else if (!pp.options.length) finishStay(pp.chain.length > 0);
      else break;
    }
    return s;
  };
  /** The push can't happen (nowhere to go, or a chain blocked by Stand Firm): nobody moves, and a POW still knocks the target down. */
  const finishStay = (chain: boolean) => {
    const pp = s.push!;
    const a = s.pieces.find((x) => x.id === pp.attacker)!;
    const t = s.pieces.find((x) => x.id === pp.defender)!;
    s.push = null;
    say(`${chain ? 'The chain push is blocked, so nobody moves' : `${label(t)} has nowhere to be pushed and stays put`}.${pp.knock ? ` ${knockText(t, a)}` : ''}`);
  };
  const knockText = (p: Piece, by: Piece) => {
    const prof = profileOf(p);
    if (!prof) { p.status = 'prone'; dropBall(p); return `${label(p)} is Knocked Down (no roster player: roll their armour by hand).`; }
    const bp = profileOf(by);
    const r = knockDown(p, prof, { plusOne: has(bp, 'Mighty Blow'), claws: has(bp, 'Claws') });
    return `${label(p)} is Knocked Down. Armour: ${r.text}`;
  };
  /** Moves everyone in the chain, last first; the crowd injures whoever goes into it. */
  const applyPushes = () => {
    const pp = s.push!;
    const parts: string[] = [];
    let ballHit = false;
    for (const c of [...pp.chain].reverse()) {
      const p = s.pieces.find((x) => x.id === c.id)!;
      if (c.to === 'crowd') {
        const carried = s.carrier === p.id;
        const prof = profileOf(p);
        const results: string[] = [];
        const r = prof ? sufferInjury(p, prof, 0, results, true) : null;
        if (!prof) { dropBall(p); p.lastSquare = { x: p.x!, y: p.y! }; p.x = null; p.y = null; p.dugout = 'reserves'; }
        parts.push(`${label(p)} is pushed into the crowd${r ? `: ${r.text}` : ' (no roster player: roll the injury by hand)'}${carried ? ' The ball is thrown in from where they left.' : ''}${p.side === s.active ? ' Turnover.' : ''}`);
        continue;
      }
      p.x = c.to.x; p.y = c.to.y;
      if (s.carrier === p.id) s.ball = { x: p.x, y: p.y };
      else if (s.ball && !s.carrier && s.ball.x === p.x && s.ball.y === p.y) ballHit = true;
      parts.push(`${label(p)} is pushed to ${sq(c.to)}.`);
    }
    if (ballHit) {
      const dir = 1 + Math.floor(rng() * 8);
      parts.push(`They land on the ball, which bounces ${SCATTER_ARROWS[dir - 1]}: ${travel([SCATTER_DIRS[dir - 1]])}`);
    }
    const t = s.pieces.find((x) => x.id === pp.defender)!;
    const a = s.pieces.find((x) => x.id === pp.attacker)!;
    say(parts.join(' '));
    // the follow-up is decided before the target is knocked down (they may follow even into a square left for the crowd)
    pp.stage = 'follow'; pp.options = []; pp.crowd = false; pp.chooser = a.side; pp.note = undefined;
    if (pp.follow === 'no' || a.rooted) {
      if (pp.follow === 'no') say(`${label(t)} has Fend: ${label(a)} cannot follow up.`);
      finishPush(false);
    } else if (pp.follow === 'must') finishPush(true, 'Frenzy: ');
  };
  /** Follow-up or not, then the target is knocked down if it was a POW; Frenzy blocks again. */
  const finishPush = (follow: boolean, why = '') => {
    const pp = s.push!;
    const a = s.pieces.find((x) => x.id === pp.attacker)!;
    const t = s.pieces.find((x) => x.id === pp.defender)!;
    const vacated = pp.at[t.id];
    s.push = null;
    const parts: string[] = [];
    if (follow && vacated && !occupant(vacated.x, vacated.y)) {
      a.x = vacated.x; a.y = vacated.y;
      if (s.carrier === a.id) s.ball = { x: a.x, y: a.y };
      parts.push(`${why}${label(a)} follows up to ${sq(vacated)}.`);
    } else if (pp.follow !== 'no' && !a.rooted) parts.push(`${label(a)} stays where they are.`);
    if (pp.knock && t.dugout === null) parts.push(knockText(t, a));
    if (has(profileOf(a), 'Frenzy') && t.dugout === null && t.status === 'standing' && near(a, t)) parts.push(`Frenzy: ${label(a)} must block ${label(t)} again.`);
    if (parts.length) say(parts.join(' '));
  };

  /** Moves the loose ball one square per step; it stops at the last square on the pitch if it goes out. */
  const travel = (steps: [number, number][]) => {
    let { x, y } = s.ball!;
    for (const [dx, dy] of steps) {
      if (!inside(s, x + dx, y + dy)) {
        s.ball = { x, y };
        return `It went out of bounds: throw it in from ${sq({ x, y })}.`;
      }
      x += dx; y += dy;
    }
    s.ball = { x, y };
    const on = occupant(x, y);
    return `It lands in ${sq({ x, y })}${on ? `, on ${label(on)}` : ''}.`;
  };

  if (!s.started && !BEFORE_START.includes(action.type)) {
    if (ctx.needsReady) {
      const waiting = (['home', 'away'] as const).filter((x) => !s.ready![x]);
      throw new BoardError(`The match has not started yet: ${waiting.length === 2 ? 'both coaches press' : `the ${waiting[0]} coach presses`} Start the match first. Until then you can line up, set up and talk.`);
    }
    s.started = true; // one coach plays both sides: the first move of the game starts it
  }
  const pendingTd = s.events.find((e) => e.pending && e.kind === 'td');
  if (pendingTd && !WHILE_TD_PENDING.includes(action.type)) {
    throw new BoardError(`A touchdown is waiting for the ${pendingTd.side === 'home' ? 'away' : 'home'} coach to confirm it: the drive is over until then.`);
  }
  const awardLabel = (e: SppEvent) => AWARDS.find((a) => a.kind === e.kind)!.label;
  const eventPlayer = (e: SppEvent) => ctx.roster[e.side].find((r) => r.id === e.playerId)?.label ?? 'a player';
  /**
   * A touchdown counts: the score goes up, the turn ends and both teams set up again for a new drive, the scoring
   * team kicking off. Players on the pitch go back to their formation, standing; the ball comes off.
   */
  const touchdown = (scorer: Side) => {
    const i = scorer === 'home' ? 0 : 1;
    s.score[i]++;
    s.turns[s.active]++;
    const last = turnsPerHalf(players);
    const halfOver = s.half <= 2 && s.turns.home >= last && s.turns.away >= last;
    const receiver: Side = scorer === 'home' ? 'away' : 'home';
    s.ball = null; s.carrier = null; s.kickoff = null;
    for (const t of ['home', 'away'] as const) {
      const onPitch = s.pieces.filter((p) => p.side === t && p.dugout === null);
      for (const p of onPitch) { p.x = null; p.y = null; }
      // as many as may play line up again; anyone beyond that goes to Reserves
      const spots = formation(t, Math.min(onPitch.length, players), s.length, s.width);
      onPitch.forEach((p, k) => {
        const spot = spots[k];
        if (spot) { p.x = spot.x; p.y = spot.y; } else { p.dugout = 'reserves'; }
        p.status = 'standing';
        delete p.moved; delete p.from; delete p.used; delete p.distracted; delete p.rooted; delete p.stunnedOwnTurn;
      });
    }
    turnChanged(s, receiver, at);
    s.setup = { kicking: scorer };
    return `Touchdown for the ${scorer} team: ${s.score[0]}–${s.score[1]}! `
      + (halfOver ? (s.half === 1 ? 'That was the last turn of the half: start the second half, then set up. ' : 'That was the last turn of the game. ')
        : '')
      + `New drive: both teams are back in formation to set up (any KO'd players roll to recover first), and the ${scorer} team kicks off to the ${receiver} team.`;
  };

  switch (action.type) {
    case 'ready': {
      if (s.started) throw new BoardError('The match has already started.');
      if (!ctx.needsReady) throw new BoardError('No need to wait here: just start playing.');
      s.ready![side] = !!action.ready;
      const other: Side = side === 'home' ? 'away' : 'home';
      if (s.ready!.home && s.ready!.away) {
        s.started = true;
        say('is ready too. Both coaches are ready: the match starts!');
      } else say(action.ready ? `is ready to start the match. Waiting for the ${other} coach.` : 'is not ready after all.');
      return s;
    }
    case 'force_start': {
      if (s.started) throw new BoardError('The match has already started.');
      if (!ctx.admin) throw new BoardError('Only the commissioner can start a match without both coaches.');
      s.started = true;
      say('started the match without waiting for both coaches (commissioner).');
      return s;
    }
    case 'assign': {
      const p = piece(action.pieceId);
      if (action.playerId != null) {
        if (!ctx.roster[side].some((r) => r.id === action.playerId)) throw new BoardError('That player is not on your active roster.');
        const other = s.pieces.find((x) => x.side === side && x.playerId === action.playerId && x.id !== p.id);
        if (other) other.playerId = null; // swap: the player moves to this circle
      }
      remember();
      p.playerId = action.playerId;
      return s;
    }
    case 'auto_assign': {
      remember();
      const used = new Set(s.pieces.filter((p) => p.side === side && p.playerId).map((p) => p.playerId));
      const free = ctx.roster[side].filter((r) => !used.has(r.id));
      for (const p of s.pieces) if (p.side === side && !p.playerId && free.length) p.playerId = free.shift()!.id;
      say('filled the empty circles from the roster.');
      return s;
    }
    case 'add_piece': {
      const mine = s.pieces.filter((p) => p.side === side);
      if (mine.length >= Math.max(ctx.roster[side].length, 1) + 2) throw new BoardError('Every player on your roster already has a circle.');
      remember();
      let i = mine.length + 1;
      while (s.pieces.some((p) => p.id === `${side[0]}${i}`)) i++;
      s.pieces.push({ id: `${side[0]}${i}`, side, playerId: null, x: null, y: null, status: 'standing', dugout: 'reserves' });
      return s;
    }
    case 'remove_piece': {
      const p = piece(action.pieceId);
      if (p.dugout !== 'reserves') throw new BoardError('Move the piece to Reserves before removing it.');
      remember();
      s.pieces = s.pieces.filter((x) => x.id !== p.id);
      return s;
    }
    case 'move': {
      const p = piece(action.pieceId, 'push');
      if (p.moved) throw new BoardError(`${label(p)} has already moved this turn. Unmark them first.`);
      if (!inside(s, action.x, action.y)) throw new BoardError('That square is off the pitch.');
      const occ = occupant(action.x, action.y);
      if (occ && occ.id !== p.id) throw new BoardError('That square is taken.');
      if (p.rooted && p.dugout === null) throw new BoardError(`${label(p)} is Rooted and cannot leave their square. Clear Rooted from their menu if that has changed.`);
      remember();
      const fromDugout = p.dugout !== null;
      if (!fromDugout && s.active === side) activated(p);
      if (p.dugout === 'cas') { p.injury = null; p.apothecary = null; }
      p.from = fromDugout ? null : { x: p.x!, y: p.y! };
      p.x = action.x; p.y = action.y; p.dugout = null;
      if (s.carrier === p.id) s.ball = { x: p.x, y: p.y };
      if (fromDugout) say(`put ${label(p)} on the pitch.`);
      else if (p.side !== side) say(`pushed ${label(p)} to ${sq(p as Square)}.`);
      return s;
    }
    case 'dugout': {
      const p = piece(action.pieceId, 'push');
      remember();
      dropBall(p);
      if (p.dugout === 'cas' && action.box !== 'cas') { p.injury = null; p.apothecary = null; }
      // the square left is where an Apothecary would put a KO'd player back
      if (p.x != null && p.y != null) p.lastSquare = { x: p.x, y: p.y }; else delete p.lastSquare;
      p.dugout = action.box; p.x = null; p.y = null; p.status = 'standing';
      delete p.distracted; delete p.rooted;
      const where = { reserves: 'Reserves', ko: "the KO'd box", cas: 'the Casualty box' }[action.box];
      say(`moved ${label(p)} to ${where}.`);
      return s;
    }
    case 'status': {
      const p = piece(action.pieceId, 'push');
      if (p.dugout) throw new BoardError('Put the piece on the pitch first.');
      remember();
      if (action.status !== 'standing') { dropBall(p); delete p.rooted; }
      if (action.status === 'stunned') stun(s, p); else { p.status = action.status; delete p.stunnedOwnTurn; }
      say(action.status === 'standing' ? `stood ${label(p)} up.` : `marked ${label(p)} as ${action.status === 'prone' ? 'Prone' : 'Stunned'}.`);
      return s;
    }
    case 'ball': {
      if (!inside(s, action.x, action.y)) throw new BoardError('That square is off the pitch.');
      remember();
      s.carrier = null;
      s.ball = { x: action.x, y: action.y };
      return s;
    }
    case 'carry': {
      const p = piece(action.pieceId, false);
      if (p.dugout || p.x == null || p.y == null) throw new BoardError('Only a piece on the pitch can hold the ball.');
      remember();
      s.carrier = p.id;
      s.ball = { x: p.x, y: p.y };
      say(`gave the ball to ${label(p)}.`);
      return s;
    }
    case 'ball_off': {
      remember();
      s.ball = null; s.carrier = null;
      say('took the ball off the pitch.');
      return s;
    }
    case 'roll': {
      if (!(action.kind in DICE_LABEL)) throw new BoardError('Unknown dice.');
      const results = rollDice(action.kind, action.count, rng);
      const n = action.kind === 'block' ? Math.max(1, Math.min(3, Math.floor(action.count ?? 1))) : action.kind === '2d6' || action.kind === 'scatter' ? 1 : Math.max(1, Math.min(3, Math.floor(action.count ?? 1)));
      const name = action.kind === 'block' ? `${n} block ${n > 1 ? 'dice' : 'die'}` : `${n > 1 ? n : ''}${DICE_LABEL[action.kind]}`;
      say(`rolled ${name}: ${results.join(' ')}`, { kind: action.kind, results });
      return s;
    }
    case 'end_turn': {
      if (s.active !== side) throw new BoardError("It isn't your turn.");
      remember();
      s.turns[side]++;
      const last = turnsPerHalf(players);
      const over = s.half <= 2 && s.turns.home >= last && s.turns.away >= last;
      say(`ended turn ${s.turns[side]}${s.half <= 2 ? ` of ${last}` : ''}.${over ? (s.half === 1 ? ' That was the last turn of the first half: KO recovery, then start the second half.' : ' That was the last turn of the game.') : ''}`);
      turnChanged(s, side === 'home' ? 'away' : 'home', at);
      recoverStunned(s, side);
      return s;
    }
    case 'set_active': {
      remember();
      turnChanged(s, action.side, at);
      say(`gave the next turn to the ${action.side} team.`);
      return s;
    }
    case 'next_half': {
      remember();
      s.half++;
      s.turns = { home: 0, away: 0 };
      turnChanged(s, s.active, at);
      for (const p of s.pieces) { delete p.distracted; delete p.rooted; }
      if (s.half === 2) s.rerolls = { ...s.startRerolls };
      say(s.half === 2 ? `started the second half. Team re-rolls are back to ${s.rerolls.home} and ${s.rerolls.away}.` : `started period ${s.half} (overtime; re-rolls left over from the second half carry on).`);
      return s;
    }
    case 'score': {
      const d = Math.trunc(action.delta);
      if (d !== 1 && d !== -1) throw new BoardError('Change the score one at a time.');
      remember();
      const i = action.side === 'home' ? 0 : 1;
      s.score[i] = Math.max(0, s.score[i] + d);
      say(d > 0 ? `scored a touchdown for the ${action.side} team (${s.score[0]}–${s.score[1]}).` : `took a touchdown off the ${action.side} team (${s.score[0]}–${s.score[1]}).`);
      return s;
    }
    case 'reroll': {
      const d = Math.trunc(action.delta);
      if (d !== 1 && d !== -1) throw new BoardError('Change re-rolls one at a time.');
      remember();
      s.rerolls[action.side] = Math.max(0, s.rerolls[action.side] + d);
      say(d < 0 ? `used a ${action.side} team re-roll (${s.rerolls[action.side]} left).` : `added a ${action.side} team re-roll (${s.rerolls[action.side]} left).`);
      return s;
    }
    case 'reset_positions': {
      remember();
      const mine = s.pieces.filter((p) => p.side === side && p.dugout === null);
      for (const p of mine) { dropBall(p); p.x = null; p.y = null; }
      const spots = formation(side, mine.length, s.length, s.width);
      mine.forEach((p, i) => {
        const spot = spots.find((sp) => !occupant(sp.x, sp.y)) ?? spots[i];
        p.x = spot.x; p.y = spot.y; p.status = 'standing';
      });
      say('reset their formation.');
      return s;
    }
    case 'note': {
      const text = String(action.text ?? '').trim().slice(0, 300);
      if (!text) throw new BoardError('Write something first.');
      say(`: ${text}`);
      return s;
    }
    case 'award': {
      const p = piece(action.pieceId);
      const award = AWARDS.find((a) => a.kind === action.kind);
      if (!award) throw new BoardError('Unknown Star Player Point action.');
      if (!p.playerId) throw new BoardError('Assign a player to this circle first.');
      remember();
      // with two coaches the other one confirms it happened; until then it counts for nothing
      const pending = !!ctx.needsReady;
      const e: SppEvent = { id: ++s.eventSeq, side, playerId: p.playerId, kind: award.kind, half: s.half, turn: s.turns[s.active] + 1, ...(pending ? { pending: true, by: ctx.who } : {}) };
      s.events.push(e);
      if (pending) say(`credited ${label(p)} with a ${award.label}. Waiting for the ${side === 'home' ? 'away' : 'home'} coach to confirm it${award.kind === 'td' ? ': play stops until then' : ''}.`);
      else say(award.kind === 'td' ? `credited ${label(p)} with a Touchdown. ${touchdown(side)}` : `credited ${label(p)} with a ${award.label}.`);
      return s;
    }
    case 'confirm_award':
    case 'reject_award': {
      const e = s.events.find((x) => x.id === action.eventId);
      if (!e) throw new BoardError('That Star Player Point entry is gone.');
      if (!e.pending) throw new BoardError('That entry is already confirmed.');
      // someone other than whoever entered it; an entry from before entries named who made them goes to the other team's coach
      if (e.by ? e.by === ctx.who : e.side === side || (ctx.needsReady && ctx.ownSides?.includes(e.side))) {
        throw new BoardError(`The ${e.side === 'home' ? 'away' : 'home'} coach confirms it, not the coach who entered it.`);
      }
      remember();
      if (action.type === 'reject_award') {
        s.events = s.events.filter((x) => x.id !== e.id);
        say(`says the ${awardLabel(e)} for ${eventPlayer(e)} didn't happen: it is removed. Talk it over, and the ${e.side} coach can enter it again.`);
        return s;
      }
      delete e.pending;
      say(e.kind === 'td' ? `confirmed the Touchdown by ${eventPlayer(e)}. ${touchdown(e.side)}` : `confirmed the ${awardLabel(e)} for ${eventPlayer(e)}.`);
      return s;
    }
    case 'unaward': {
      const e = s.events.find((x) => x.id === action.eventId);
      if (!e) throw new BoardError('That Star Player Point entry is gone.');
      if (e.side !== side && !(e.pending && e.by === ctx.who)) throw new BoardError("Only that player's coach can remove it.");
      remember();
      s.events = s.events.filter((x) => x.id !== e.id);
      if (e.kind === 'td' && !e.pending) { const i = side === 'home' ? 0 : 1; s.score[i] = Math.max(0, s.score[i] - 1); }
      say(`${e.pending ? 'withdrew' : 'removed'} a ${awardLabel(e)} ${e.pending ? 'for' : 'from'} ${eventPlayer(e)}.`);
      return s;
    }
    case 'moved': {
      const p = piece(action.pieceId);
      if (action.moved && p.dugout) throw new BoardError('Only a player on the pitch can be marked as moved.');
      if (action.moved) { p.moved = true; activated(p); } else delete p.moved;
      return s;
    }
    case 'timer': {
      const seconds = Math.trunc(Number(action.seconds));
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 3600) throw new BoardError('Pick a turn time between 0 and 60 minutes.');
      s.timer.seconds = seconds;
      s.timer.force = !!action.force && seconds > 0;
      say(seconds ? `set the turn clock to ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}${s.timer.force ? ', and running out ends the turn' : ' (a reminder only)'}.` : 'turned the turn limit off (the clock just counts up).');
      return s;
    }
    case 'timer_start': {
      s.timer.startedAt = at;
      say('restarted the turn clock.');
      return s;
    }
    case 'ruler': {
      const { from, to } = action;
      if (!from || !to || !inside(s, from.x, from.y) || !inside(s, to.x, to.y)) throw new BoardError('That square is off the pitch.');
      if (from.x === to.x && from.y === to.y) throw new BoardError('Pick a different target square.');
      s.ruler = { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, side };
      const r = passRange(from, to);
      say(`measured ${r.band === 'out' ? 'a throw that is out of range' : `a ${PASS_BANDS[r.band].label}`} from ${sq(from)} to ${sq(to)}.`);
      return s;
    }
    case 'ruler_clear': {
      s.ruler = null;
      return s;
    }
    case 'scatter': {
      if (!s.ball) throw new BoardError('Put the ball on the pitch first.');
      if (s.carrier) throw new BoardError('A player is holding the ball. Knock them down or drop it first.');
      const mode = action.mode;
      if (!['bounce', 'scatter', 'deviate'].includes(mode)) throw new BoardError('Unknown scatter.');
      remember();
      const d = (n: number) => 1 + Math.floor(rng() * n);
      const steps: [number, number][] = [];
      const results: string[] = [];
      let note = '';
      if (mode === 'deviate') {
        // Sevens: the kick goes the lower of two D6, and landing in No Man's Land is not a touchback (Spike! Journal 22)
        const dir = d(8), a = d(6), b2 = sevens ? d(6) : 0;
        const dist = sevens ? Math.min(a, b2) : a;
        results.push(`${dir} ${SCATTER_ARROWS[dir - 1]}`, ...(sevens ? [String(a), String(b2), `low ${dist}`] : [String(dist)]));
        for (let i = 0; i < dist; i++) steps.push(SCATTER_DIRS[dir - 1]);
        note = sevens ? ` (Sevens: the lower of ${a} and ${b2}. A touchback only if it leaves the pitch or crosses the kicking team's Line of Scrimmage.)` : '';
      } else {
        for (let i = 0; i < (mode === 'scatter' ? 3 : 1); i++) {
          const dir = d(8);
          results.push(`${dir} ${SCATTER_ARROWS[dir - 1]}`);
          steps.push(SCATTER_DIRS[dir - 1]);
        }
      }
      const what = { bounce: 'The ball bounced', scatter: 'The pass scattered', deviate: 'The kick deviated' }[mode];
      say(`rolled: ${what}: ${results.join(', ')}.${note} ${travel(steps)}`, { kind: 'scatter', results });
      return s;
    }
    case 'throw_in': {
      if (!s.ball) throw new BoardError('Put the ball on the pitch first.');
      if (s.carrier) throw new BoardError('A player is holding the ball.');
      const { x, y } = s.ball;
      let inward: [number, number];
      if (y === 0) inward = [0, 1];
      else if (y === s.width - 1) inward = [0, -1];
      else if (x === 0) inward = [1, 0];
      else if (x === s.length - 1) inward = [-1, 0];
      else throw new BoardError('A throw-in starts from the edge of the pitch, where the ball went out.');
      remember();
      // throw-in template: 1-2 one diagonal, 3-4 straight in, 5-6 the other diagonal
      const [ix, iy] = inward;
      const dirs: [number, number][] = ix === 0 ? [[-1, iy], [0, iy], [1, iy]] : [[ix, -1], [ix, 0], [ix, 1]];
      const d6 = 1 + Math.floor(rng() * 6), a = 1 + Math.floor(rng() * 6), b = 1 + Math.floor(rng() * 6);
      const dir = dirs[Math.floor((d6 - 1) / 2)];
      const arrow = SCATTER_ARROWS[SCATTER_DIRS.findIndex(([dx, dy]) => dx === dir[0] && dy === dir[1])];
      // Sevens: D6 + 2 squares instead of 2D6 (Spike! Journal 22)
      const dist = sevens ? a + 2 : a + b;
      const results = sevens ? [`${d6} ${arrow}`, String(a), `+2 = ${dist}`] : [`${d6} ${arrow}`, String(a), String(b), `= ${dist}`];
      // the square under the template's logo (where the ball went out) counts as the first square
      say(`rolled a throw-in: direction ${d6} ${arrow}, ${dist} squares counting the edge square${sevens ? ' (Sevens: D6+2)' : ''}. ${travel(Array.from({ length: dist - 1 }, () => dir))}`, { kind: 'scatter', results });
      return s;
    }
    case 'weather': {
      remember();
      const a = d6(), b = d6();
      const row = lookup(WEATHER, a + b);
      s.weather = { name: row.name as Weather, roll: a + b };
      say(`rolled the weather: ${a}+${b} = ${a + b}, ${row.name}. ${row.effect}`, { kind: '2d6', results: [String(a), String(b), `= ${a + b}`] });
      return s;
    }
    case 'kickoff': {
      remember();
      s.setup = null; // the drive is set up: play on
      // a new drive: Distracted and Rooted end
      for (const p of s.pieces) { delete p.distracted; delete p.rooted; }
      for (const t of ['home', 'away'] as const) {
        const problems = setupProblems(s.pieces, t, s, players);
        if (problems.length) say(`set-up check, ${t} team: ${problems.join(' ')}`);
      }
      const a = d6(), b = d6();
      const row = lookup(sevens ? KICKOFF_SEVENS : KICKOFF_CORE, a + b);
      s.kickoff = { name: row.name, effect: row.effect, roll: a + b };
      say(`rolled the kick-off event: ${a}+${b} = ${a + b}, ${row.name}. ${row.effect.replace(' (done for you below)', '')}`, { kind: '2d6', results: [String(a), String(b), `= ${a + b}`] });
      if (row.name === 'Changing Weather') {
        const c = d6(), e = d6();
        const w = lookup(WEATHER, c + e);
        s.weather = { name: w.name as Weather, roll: c + e };
        say(`re-rolled the weather: ${c}+${e} = ${c + e}, ${w.name}. ${w.effect}`, { kind: '2d6', results: [String(c), String(e), `= ${c + e}`] });
      }
      return s;
    }
    case 'test': {
      const p = piece(action.pieceId, false);
      if (p.dugout || p.x == null || p.y == null) throw new BoardError('Put the player on the pitch first.');
      if (!(action.kind in TEST_LABEL)) throw new BoardError('Unknown test.');
      const prof = profileOf(p);
      if (!prof) throw new BoardError('Assign a roster player to this circle first: the pitch needs their stats.');
      const kind = action.kind;
      const extra = Math.max(-3, Math.min(3, Math.trunc(action.extra ?? 0)));
      let band: { label: string; modifier: number } | undefined;
      if ((kind === 'jump' || kind === 'leap') && !(p.from && Math.max(Math.abs(p.from.x - p.x), Math.abs(p.from.y - p.y)) === 2)) {
        throw new BoardError(`Move the player to the square they ${kind} to first (two squares from where they were).`);
      }
      if (kind === 'leap' && !has(prof, 'Leap')) throw new BoardError(`${label(p)} does not have Leap.`);
      if (kind === 'pass') {
        const r = s.ruler;
        if (!r || r.from.x !== p.x || r.from.y !== p.y) throw new BoardError('Measure the pass first: use the range ruler from this player to the target square.');
        const range = passRange(r.from, r.to);
        const info = PASS_BANDS[range.band];
        if (info.modifier == null) throw new BoardError('The target is out of range.');
        if (s.weather?.name === 'Blizzard' && (range.band === 'long' || range.band === 'bomb')) throw new BoardError('In a Blizzard only Quick and Short passes may be thrown.');
        band = { label: info.label, modifier: info.modifier };
      }
      if (kind === 'intercept' && !hasZone(p)) throw new BoardError(`${label(p)} has lost their tackle zone (Prone, Stunned or Distracted) and cannot intercept.`);
      if (kind === 'secure') {
        if (s.carrier || !s.ball || s.ball.x !== p.x || s.ball.y !== p.y) throw new BoardError('Secure the Ball needs the ball loose on the ground in this player\'s square.');
        const close = s.pieces.filter((o) => o.side !== p.side && hasZone(o) && Math.max(Math.abs(o.x! - p.x!), Math.abs(o.y! - p.y!)) <= 2);
        if (close.length) throw new BoardError(`Secure the Ball is not allowed: ${label(close[0])} is within 2 squares of the ball. Pick it up instead.`);
      }
      const plan = planTest(kind, prof, {
        pieces: s.pieces, side: p.side, at: p as Square, weather: s.weather?.name, extra, band, from: p.from ?? undefined, profiles: allProfiles(), breakTackle: action.breakTackle,
        source: action.source, accurate: action.accurate,
      });
      remember();
      // a Prone, Stunned or Distracted player fails any catch without rolling
      if (kind === 'catch' && (p.status !== 'standing' || p.distracted)) {
        s.lastRoll = null;
        say(`Catch for ${label(p)}: they are ${p.status !== 'standing' ? (p.status === 'stunned' ? 'Stunned' : 'Prone') : 'Distracted'}, so the catch fails and the ball bounces.`);
        return s;
      }
      const roll = d6();
      const out = testOutcome(plan, roll, prof, (id) => label(s.pieces.find((x) => x.id === id)!));
      s.lastRoll = { kind: 'test', side: p.side, pieceId: p.id, test: kind, plan, roll, ok: out.ok };
      const notes = (plan.notes ?? []).filter((n) => !n.startsWith('move the player'));
      say(`${TEST_LABEL[kind]} for ${label(p)}: needs ${plan.need}+ (${[testBase(kind, prof), ...plan.mods, ...notes].join(', ')}), rolled ${roll}: ${out.text}`, { kind: 'd6', results: [String(roll)] });
      return s;
    }
    case 'reroll_last': {
      const last = s.lastRoll;
      if (!last) throw new BoardError('There is no roll to re-roll this turn.');
      if (last.side !== side) throw new BoardError('Only that player\'s coach can re-roll it.');
      if (last.rerolled) throw new BoardError('That roll has already been re-rolled: a dice can only be re-rolled once.');
      const p = piece(last.pieceId);
      const prof = profileOf(p);
      const src = action.source;
      if (!(src in REROLL_LABEL)) throw new BoardError('Unknown re-roll.');
      const used = (p.used ??= []);
      if (src === 'team') {
        if (s.active !== side) throw new BoardError('Team re-rolls can only be used in your own turn.');
        if (s.rerolls[side] < 1) throw new BoardError('No team re-rolls left.');
      } else if (src === 'skill') {
        if (last.kind !== 'test' || !last.plan.reroll) throw new BoardError('This player has no skill that re-rolls this.');
        if ((last.plan.reroll === 'Dodge' || last.plan.reroll === 'Sure Feet') && used.includes(last.plan.reroll)) throw new BoardError(`${last.plan.reroll} works once per turn.`);
      } else if (src === 'pro') {
        if (!has(prof, 'Pro')) throw new BoardError(`${label(p)} does not have Pro.`);
        if (used.includes('Pro')) throw new BoardError('Pro works once per activation.');
      } else if (src === 'veteran') {
        if (!prof?.veteran) throw new BoardError(`${label(p)} is not the team's Veteran.`);
        if (s.veteranUsed![side]) throw new BoardError('The Veteran has used their re-roll this game.');
        if (last.kind === 'test' && !['pickup', 'catch', 'pass'].includes(last.test)) throw new BoardError('The Veteran re-rolls a failed pick-up, catch or pass, or their own block.');
      } else if (src === 'brawler') {
        if (last.kind !== 'block' || last.blitz) throw new BoardError('Brawler re-rolls a Both Down on a block (not a Blitz).');
        if (!has(prof, 'Brawler')) throw new BoardError(`${label(p)} does not have Brawler.`);
        if (!last.results.includes('Both Down')) throw new BoardError('There is no Both Down to re-roll.');
      }
      if (last.kind === 'test' && last.ok) throw new BoardError('That roll passed: nothing to re-roll.');
      remember();
      last.rerolled = true;
      const pre: string[] = [];
      const preDice: string[] = [];
      if (src === 'team') {
        s.rerolls[side]--;
        const loner = lonerTarget(prof);
        if (loner) {
          const r = d6();
          preDice.push(`Loner ${r}`);
          if (r < loner) {
            say(`used a Team re-roll for ${label(p)}: Loner (${loner}+) roll ${r}, the re-roll is lost (${s.rerolls[side]} left).`, { kind: 'd6', results: preDice });
            return s;
          }
          pre.push(`Loner ${r}, fine`);
        }
      }
      if (src === 'pro') {
        used.push('Pro');
        const r = d6();
        preDice.push(`Pro ${r}`);
        if (r < 3) {
          say(`${label(p)} tries Pro: rolled ${r}, no re-roll (and no other re-roll may be used).`, { kind: 'd6', results: preDice });
          return s;
        }
        pre.push(`Pro ${r}, fine`);
      }
      if (src === 'skill' && last.kind === 'test') used.push(last.plan.reroll!);
      if (src === 'veteran') s.veteranUsed![side] = true;
      const how = `${REROLL_LABEL[src]}${src === 'skill' && last.kind === 'test' ? ` (${last.plan.reroll})` : ''}${src === 'team' ? `, ${s.rerolls[side]} left` : ''}${pre.length ? `; ${pre.join('; ')}` : ''}`;
      if (last.kind === 'test') {
        const roll = d6();
        const out = testOutcome(last.plan, roll, prof, (id) => label(s.pieces.find((x) => x.id === id)!));
        last.roll = roll; last.ok = out.ok;
        say(`re-rolled the ${TEST_LABEL[last.test]} for ${label(p)} (${how}): needs ${last.plan.need}+, rolled ${roll}: ${out.text}`, { kind: 'd6', results: [...preDice, String(roll)] });
        return s;
      }
      // block dice: a team re-roll or the Veteran re-rolls them all; Pro one die; Brawler one Both Down
      let idx: number[];
      if (src === 'brawler') idx = [last.results.indexOf('Both Down')];
      else if (src === 'pro') {
        const want = Math.trunc(action.die ?? -1);
        const fallback = Math.max(0, last.results.indexOf('Player Down') >= 0 ? last.results.indexOf('Player Down') : last.results.indexOf('Both Down'));
        idx = [want >= 0 && want < last.results.length ? want : fallback];
      } else idx = last.results.map((_r, i) => i);
      const fresh = rollDice('block', idx.length, rng);
      idx.forEach((i, k) => { last.results[i] = fresh[k]; });
      const t = s.pieces.find((x) => x.id === last.targetId);
      say(`re-rolled ${idx.length === 1 && last.dice > 1 ? 'one block die' : 'the block'} for ${label(p)}${t ? ` against ${label(t)}` : ''} (${how}): ${last.results.join(', ')}${last.dice > 1 ? `, the ${last.chooser} coach chooses` : ''}.`, { kind: 'block', results: [...preDice, ...last.results] });
      return s;
    }
    case 'condition': {
      const p = piece(action.pieceId, false);
      if (p.dugout) throw new BoardError('Put the piece on the pitch first.');
      remember();
      if (action.condition === 'rooted') { if (action.on) p.rooted = true; else delete p.rooted; }
      else if (action.on) p.distracted = true; else delete p.distracted;
      say(`${action.on ? 'marked' : 'cleared'} ${label(p)} as ${action.condition === 'rooted' ? 'Rooted' : 'Distracted'}.`);
      return s;
    }
    case 'activation': {
      const p = piece(action.pieceId);
      const prof = profileOf(p);
      if (!prof) throw new BoardError('Assign a roster player to this circle first.');
      if (p.dugout || p.x == null) throw new BoardError('Put the player on the pitch first.');
      if (!has(prof, action.trait)) throw new BoardError(`${label(p)} does not have ${action.trait}.`);
      if (action.trait === 'Take Root' && p.status !== 'standing') throw new BoardError('Take Root is only rolled for a Standing player.');
      remember();
      delete p.distracted; // activating a player ends Distracted before the roll
      const plan = activationPlan(action.trait, s.pieces, p, allProfiles(), !!action.blockDeclared);
      const r = d6();
      const total = r + plan.bonus;
      const ok = r !== 1 && total >= plan.need;
      let text = `${action.trait} for ${label(p)}: needs ${plan.need}+${plan.why ? ` (${plan.why})` : ''}, rolled ${r}${plan.bonus ? ` = ${total}` : ''}: `;
      const dice = [String(r)];
      if (ok) text += 'they act as declared.';
      else if (action.trait === 'Bone Head' || action.trait === 'Really Stupid') { p.distracted = true; p.moved = true; text += 'they are Distracted (no tackle zone) and their activation ends.'; }
      else if (action.trait === 'Take Root') { p.rooted = true; text += 'they are Rooted: they cannot move or be pushed until Knocked Down, Placed Prone or the drive ends.'; }
      else if (action.trait === 'Unchannelled Fury') { p.moved = true; text += 'they rage incoherently and their activation ends.'; }
      else {
        // Animal Savagery: Knock Down an adjacent Standing team-mate (with their own Claws and Mighty Blow), else Distracted
        const mates = s.pieces.filter((m) => m.side === p.side && m.id !== p.id && m.status === 'standing' && near(m, p));
        const victim = mates.find((m) => m.id === action.targetId) ?? mates[0];
        if (!victim) { p.distracted = true; p.moved = true; text += 'no team-mate is next to them, so they are Distracted.'; }
        else {
          const vp = profileOf(victim);
          const hadBall = s.carrier === victim.id;
          if (!vp) { victim.status = 'prone'; dropBall(victim); text += `they lash out at ${label(victim)}, who is Knocked Down (make the Armour roll by hand: no stats assigned).`; }
          else {
            const k = knockDown(victim, vp, { plusOne: has(prof, 'Mighty Blow'), claws: has(prof, 'Claws') });
            text += `they lash out at ${label(victim)}, who is Knocked Down: ${k.text}${hadBall ? ' They dropped the ball: Turnover.' : ''}`;
            dice.push(...k.results);
          }
        }
      }
      say(text, { kind: 'd6', results: dice });
      return s;
    }
    case 'special': {
      const a = piece(action.pieceId);
      const t = piece(action.targetId, false);
      const kind = action.kind;
      if (!(kind in SPECIAL_SKILL)) throw new BoardError('Unknown special action.');
      const ap = profileOf(a);
      if (!has(ap, SPECIAL_SKILL[kind])) throw new BoardError(`${label(a)} does not have ${SPECIAL_SKILL[kind]}.`);
      if (a.side === t.side) throw new BoardError('Pick a player from the other team.');
      if (!near(a, t)) throw new BoardError('The two players must be next to each other on the pitch.');
      if (a.status !== 'standing' || a.distracted) throw new BoardError(`${label(a)} must be Standing and not Distracted.`);
      if (t.status !== 'standing') throw new BoardError('The target must be Standing.');
      const tp = profileOf(t);
      if (!tp && kind !== 'gaze') throw new BoardError('Assign a roster player to the target first: the pitch needs their Armour Value.');
      remember();
      activated(a);
      a.moved = true; // a special action ends the activation
      const name = SPECIAL_LABEL[kind];
      // Foul Appearance also covers a Special Action aimed at the player
      if (has(tp, 'Foul Appearance')) {
        const fa = d6();
        if (fa === 1) {
          say(`${label(a)}: ${name} on ${label(t)}: Foul Appearance roll 1, the action is wasted and ${label(a)}'s activation ends.`, { kind: 'd6', results: [`FA ${fa}`] });
          return s;
        }
      }
      const r = kind === 'stab' ? 0 : d6();
      const dice = r ? [String(r)] : [];
      let text = `${label(a)}: ${name} on ${label(t)}`;
      if (kind === 'gaze') {
        if (r >= 3) { t.distracted = true; text += `, rolled ${r}: ${label(t)} is Distracted (no tackle zone until activated).`; }
        else text += `, rolled ${r}: nothing happens.`;
        text += ` ${label(a)}'s activation ends.`;
      } else if (kind === 'stab') {
        const k = knockDown(t, tp!, { unmodified: true, stays: true });
        text += ` (unmodified Armour roll): ${k.text}`;
        dice.push(...k.results);
      } else if (kind === 'chainsaw') {
        if (r === 1) {
          text += `, rolled 1: kick-back! ${label(a)} is Knocked Down.`;
          if (ap) { const k = knockDown(a, ap, {}); text += ` ${k.text}`; dice.push(...k.results); } else { a.status = 'prone'; dropBall(a); }
          text += ' Turnover.';
        } else {
          const k = knockDown(t, tp!, { mod: 3, stays: true });
          text += `, rolled ${r}: Armour roll +3: ${k.text}`;
          dice.push(...k.results);
        }
      } else if (kind === 'vomit') {
        if (r === 1) {
          text += `, rolled 1: they cover themselves in bile.`;
          if (ap) { const k = knockDown(a, ap, { unmodified: true, stays: true }); text += ` ${k.text}`; dice.push(...k.results); }
        } else {
          const k = knockDown(t, tp!, { unmodified: true, stays: true });
          text += `, rolled ${r}: a hit (unmodified Armour roll): ${k.text}`;
          dice.push(...k.results);
        }
      } else {
        // Breathe Fire: −1 against ST 5+; 1 Knocked Down yourself, 2–3 nothing, 4+ Placed Prone, a natural 6 Knocked Down
        const big = tp!.st >= 5;
        const total = r - (big ? 1 : 0);
        text += `, rolled ${r}${big ? ' −1 (ST 5+)' : ''}`;
        if (r === 6) { const k = knockDown(t, tp!, {}); text += `: a natural 6, ${label(t)} is Knocked Down: ${k.text}`; dice.push(...k.results); }
        else if (r === 1 || total <= 1) {
          text += `: ${label(a)} is Knocked Down.`;
          if (ap) { const k = knockDown(a, ap, {}); text += ` ${k.text}`; dice.push(...k.results); } else { a.status = 'prone'; dropBall(a); }
          text += ' Turnover.';
        } else if (total <= 3) text += ': nothing happens.';
        else { t.status = 'prone'; delete t.rooted; dropBall(t); text += `: ${label(t)} is Placed Prone${s.ball && !s.carrier && s.ball.x === t.x && s.ball.y === t.y ? ' and drops the ball' : ''}.`; }
        text += ` ${label(a)}'s activation ends.`;
      }
      // not a Block Action: a later Armour roll must not pick up this player's Mighty Blow or Claws
      s.lastBlock = null;
      say(text, dice.length ? { kind: dice.length === 1 ? 'd6' : '2d6', results: dice } : undefined);
      return s;
    }
    case 'argue': {
      const p = piece(action.pieceId);
      if (s.argueBanned![side]) throw new BoardError('"You\'re outta here!" — you cannot Argue the Call again this game.');
      remember();
      const r = d6();
      let text: string;
      if (sevens) {
        const row = lookup(ARGUE_THE_CALL_SEVENS, r);
        text = `${row.name} ${r >= 5 ? `${label(p)} goes back to their square and is not Sent-off; the Turnover still happens.` : `${label(p)} is still Sent-off.`}`;
      } else if (r === 1) { s.argueBanned![side] = true; text = `"You're outta here!" ${label(p)} is still Sent-off, and the coach cannot Argue the Call again this game.`; }
      else if (r >= (action.friends ? 5 : 6)) text = `"Well, when you put it like that..." ${label(p)} goes back to their square and is not Sent-off; the Turnover still happens.`;
      else text = `"I don't care!" ${label(p)} is still Sent-off.`;
      say(`argued the call for ${label(p)}${sevens ? ' (Sevens table)' : ''}: rolled ${r}. ${text}`, { kind: 'd6', results: [String(r)] });
      return s;
    }
    case 'refit': {
      if (s.length === pitchFor(players).length) throw new BoardError('The pitch already matches the ruleset.');
      const next = refitBoard(s, players);
      next.undo.push({ side, snapshot: JSON.stringify((({ undo: _u, log: _l, ...rest }) => rest)(input)) });
      next.seq++;
      next.log.push({ n: next.seq, at, side, who: ctx.who, text: `switched the pitch to the ruleset's ${players}-a-side size (${next.length} x ${next.width}); players on the pitch lined up again.` });
      return next;
    }
    case 'armour': {
      const p = piece(action.pieceId, false);
      const prof = profileOf(p);
      if (!prof) throw new BoardError('Assign a roster player to this circle first: the pitch needs their Armour Value.');
      if (p.dugout) throw new BoardError('That player is already off the pitch.');
      // unless the coach said otherwise, the target of this turn's last block takes the blocker's Mighty Blow and Claws;
      // a blocker knocked down by Player Down or Both Down takes the target's (BB2025: "as if the target player had
      // performed a Block Action")
      const lb = s.lastBlock;
      const hitterId = lb && lb.defender === p.id ? lb.attacker : lb && lb.attacker === p.id ? lb.defender : null;
      const hitter = hitterId ? s.pieces.find((x) => x.id === hitterId) : undefined;
      const hp = hitter ? profileOf(hitter) : undefined;
      const plusOne = action.plusOne ?? has(hp, 'Mighty Blow');
      const claws = action.claws ?? has(hp, 'Claws');
      remember();
      const r = knockDown(p, prof, { plusOne, claws, mod: Math.max(-6, Math.min(6, Math.trunc(action.mod ?? 0))) });
      const used = [action.plusOne === undefined && plusOne ? 'Mighty Blow' : '', action.claws === undefined && claws ? 'Claws' : ''].filter(Boolean);
      say(`made an Armour roll against ${label(p)}${used.length && hitter ? ` (${label(hitter)}'s ${used.join(' and ')})` : ''}: ${r.text}`, { kind: '2d6', results: r.results });
      return s;
    }
    case 'foul': {
      const f = piece(action.pieceId);
      const v = piece(action.targetId, false);
      if (f.side === v.side) throw new BoardError('Foul a player from the other team.');
      if (f.dugout || v.dugout || f.x == null || v.x == null || Math.max(Math.abs(f.x - v.x!), Math.abs(f.y! - v.y!)) !== 1) throw new BoardError('The two players must be next to each other on the pitch.');
      if (f.status !== 'standing') throw new BoardError('The fouling player must be standing.');
      if (v.status === 'standing') throw new BoardError('You can only foul a player who is Prone or Stunned.');
      const prof = profileOf(v);
      if (!prof) throw new BoardError('Assign a roster player to that circle first: the pitch needs their Armour Value.');
      const plan = planFoul(s.pieces, f, v, allProfiles());
      if (action.chainsaw && !has(profileOf(f), 'Chainsaw')) throw new BoardError(`${label(f)} does not have a Chainsaw.`);
      remember();
      activated(f);
      if (action.chainsaw) {
        const kb = d6();
        if (kb === 1) {
          const fp = profileOf(f)!;
          const k = knockDown(f, fp, {});
          say(`${label(f)} fouls ${label(v)} with the chainsaw: kick-back roll 1, ${label(f)} is Knocked Down: ${k.text} Turnover.`, { kind: '2d6', results: [`KB ${kb}`, ...k.results] });
          return s;
        }
      }
      const r = knockDown(v, prof, { plusOne: plan.dirtyPlayer, mod: plan.mod + (action.chainsaw ? 3 : 0), foul: true });
      const assists = [plan.offensive.length ? `${plan.offensive.length} offensive assist${plan.offensive.length > 1 ? 's' : ''}` : '', plan.defensive.length ? `${plan.defensive.length} defensive assist${plan.defensive.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
      let ref = '';
      if (r.armourDouble && !(plan.sneakyGit && !r.broken)) ref = ` A double on the Armour roll: the referee sends ${label(f)} off (a Bribe or Arguing the Call may save them). Turnover.`;
      else if (r.injuryDouble) ref = ` A double on the Injury roll: the referee sends ${label(f)} off (a Bribe or Arguing the Call may save them). Turnover.`;
      else if (r.armourDouble) ref = ` A double on the Armour roll, but Sneaky Git: ${label(f)} stays on.`;
      say(`${label(f)} fouls ${label(v)}${assists ? ` (${assists})` : ''}${plan.dirtyPlayer ? ', Dirty Player' : ''}${action.chainsaw ? ', chainsaw +3' : ''}: ${r.text}${ref}`, { kind: '2d6', results: r.results });
      return s;
    }
    case 'apothecary': {
      const p = piece(action.pieceId);
      if (p.dugout !== 'ko' && p.dugout !== 'cas') throw new BoardError("An Apothecary patches up a player who was Knocked-out or suffered a Casualty.");
      if (p.apothecary) throw new BoardError('Choose which Casualty result to keep first.');
      if (s.apothecaries[side] < 1) throw new BoardError('Your team has no Apothecary left to use this game.');
      remember();
      s.apothecaries[side]--;
      if (p.dugout === 'ko') {
        const back = p.lastSquare && inside(s, p.lastSquare.x, p.lastSquare.y) && !occupant(p.lastSquare.x, p.lastSquare.y) ? p.lastSquare : null;
        if (back) { p.x = back.x; p.y = back.y; p.dugout = null; stun(s, p); say(`used the Apothecary: ${label(p)} is Stunned on ${sq(back)} instead of Knocked-out.`); }
        else { p.dugout = 'reserves'; say(`used the Apothecary: ${label(p)} goes to Reserves instead of Knocked-out.`); }
        return s;
      }
      if ((ctx.injuries ?? 'core') === 'sevens' || !p.injury) {
        say(`used the Apothecary on ${label(p)}. Apply your rulebook's patch-up, then move them to Reserves by hand if it works.`);
        return s;
      }
      const prof = profileOf(p);
      const c = d16(), lasting = d6();
      const total = c + (prof?.niggles ?? 0) + (has(prof, 'Decay') ? 1 : 0);
      const second = casualtyResult(total, lasting);
      p.apothecary = { first: p.injury, second };
      say(`used the Apothecary on ${label(p)}: second Casualty roll ${total}: ${second.label}. Choose which result to keep.`, { kind: 'd16', results: [String(total)] });
      return s;
    }
    case 'apothecary_pick': {
      const p = piece(action.pieceId);
      if (!p.apothecary) throw new BoardError('There is no Apothecary choice to make for this player.');
      remember();
      const chosen = action.pick === 'second' ? p.apothecary.second : p.apothecary.first;
      p.apothecary = null;
      if (chosen.code === 'bh') { p.injury = null; p.dugout = 'reserves'; say(`kept Badly Hurt for ${label(p)}: patched up, they go to Reserves.`); }
      else { p.injury = chosen; say(`kept ${chosen.label} for ${label(p)}.`); }
      return s;
    }
    case 'apothecaries': {
      const d = Math.trunc(action.delta);
      if (d !== 1 && d !== -1) throw new BoardError('Change Apothecaries one at a time.');
      if (action.side !== side) throw new BoardError("You can only change your own team's Apothecaries.");
      remember();
      s.apothecaries[side] = Math.max(0, Math.min(3, s.apothecaries[side] + d));
      say(`${d > 0 ? 'added an' : 'removed an'} Apothecary (${s.apothecaries[side]} left).`);
      return s;
    }
    case 'ko_recovery': {
      const kod = s.pieces.filter((p) => p.dugout === 'ko');
      if (!kod.length) throw new BoardError("Nobody is in a KO'd box.");
      remember();
      const parts: string[] = [];
      const results: string[] = [];
      for (const p of kod) {
        const bonus = Math.max(0, Math.min(3, Math.trunc(action.bonus?.[p.side] ?? 0)));
        const r = d6();
        const ok = r + bonus >= 4;
        if (ok) p.dugout = 'reserves';
        parts.push(`${label(p)} ${r}${bonus ? `+${bonus}` : ''} ${ok ? 'recovers' : 'stays out'}`);
        results.push(String(r));
      }
      say(`rolled KO recovery (4+): ${parts.join('; ')}.`, { kind: 'd6', results });
      return s;
    }
    case 'block': {
      const a = piece(action.pieceId, false);
      const t = piece(action.targetId, false);
      if (a.side === t.side) throw new BoardError('Block a player from the other team.');
      if (a.dugout || t.dugout || a.x == null || t.x == null || Math.max(Math.abs(a.x - t.x!), Math.abs(a.y! - t.y!)) !== 1) throw new BoardError('The two players must be next to each other on the pitch.');
      if (a.status !== 'standing') throw new BoardError('The blocking player must be standing.');
      if (t.status !== 'standing') throw new BoardError('You can only block a standing player.');
      const plan = planBlock(s.pieces, a, t, allProfiles(), {
        attacker: Math.max(-3, Math.min(3, Math.trunc(action.extra?.attacker ?? 0))), defender: Math.max(-3, Math.min(3, Math.trunc(action.extra?.defender ?? 0))),
        blitz: !!action.blitz,
      });
      if (a.distracted && a.moved) throw new BoardError(`${label(a)} became Distracted this turn and their activation has ended.`);
      remember();
      activated(a);
      s.lastBlock = { attacker: a.id, defender: t.id };
      s.lastRoll = null;
      s.push = null;
      const pre: string[] = [];
      const preDice: string[] = [];
      if (plan.foulAppearance) {
        const r = d6();
        preDice.push(`FA ${r}`);
        if (r === 1) {
          a.moved = true; // the activation ends
          say(`${label(a)} tries to block ${label(t)}: Foul Appearance roll ${r}, the block is wasted and the activation ends.`, { kind: 'd6', results: preDice });
          return s;
        }
        pre.push(`Foul Appearance roll ${r}, fine`);
      }
      let aSt = plan.attackerSt;
      if (plan.dauntless) {
        const r = d6();
        preDice.push(`Dauntless ${r}`);
        const works = r + plan.attackerBase > plan.defenderBase;
        if (works) aSt = plan.defenderBase + plan.attackerMods + plan.offensive.length;
        pre.push(`Dauntless ${r}+${plan.attackerBase} = ${r + plan.attackerBase}${works ? `: ST ${plan.defenderBase}${plan.attackerMods ? `, ${plan.defenderBase + plan.attackerMods} with modifiers` : ''}` : ': no change'}`);
      }
      const { dice, chooser: who } = blockDice(aSt, plan.defenderSt);
      const results = rollDice('block', dice, rng);
      const chooser = who === 'attacker' ? `${a.side} coach` : `${t.side} coach`;
      s.lastRoll = { kind: 'block', side: a.side, pieceId: a.id, targetId: t.id, dice, chooser: who === 'attacker' ? a.side : t.side, results, blitz: !!action.blitz };
      const assists = (ids: string[]) => (ids.length ? ` (${ids.length} assist${ids.length > 1 ? 's' : ''})` : '');
      const counted = [...pre, ...plan.notes.filter((n) => !n.startsWith('Dauntless') && !n.startsWith('Foul Appearance'))];
      say(`${label(a)} ${action.blitz ? 'blitzes' : 'blocks'} ${label(t)}${counted.length ? ` (${counted.join('; ')})` : ''}: ST ${aSt}${assists(plan.offensive)} against ${plan.defenderSt}${assists(plan.defensive)}, ${dice} ${dice > 1 ? 'dice' : 'die'}${dice > 1 ? `, the ${chooser} chooses` : ''}: ${results.join(', ')}.`, { kind: 'block', results: [...preDice, ...results] });
      return s;
    }
    case 'block_result': {
      const lb = s.lastBlock;
      if (!lb) throw new BoardError('Roll a block first.');
      const a = s.pieces.find((x) => x.id === lb.attacker)!;
      const t = s.pieces.find((x) => x.id === lb.defender)!;
      const last = s.lastRoll?.kind === 'block' && s.lastRoll.pieceId === a.id && s.lastRoll.targetId === t.id ? s.lastRoll : null;
      const chooser = last ? last.chooser : a.side;
      if (side !== chooser) throw new BoardError(`The ${chooser} coach chooses the block result.`);
      if (!BLOCK_FACES.includes(action.face)) throw new BoardError('Unknown block result.');
      if (last && !last.results.includes(action.face)) throw new BoardError(`${action.face} was not rolled.`);
      if (!near(a, t) || a.status !== 'standing' || t.status !== 'standing') throw new BoardError('The two players are no longer standing next to each other: apply the result by hand.');
      const blitz = !!last?.blitz;
      const ap = profileOf(a), tp = profileOf(t);
      const jugg = blitz && has(ap, 'Juggernaut');
      remember();
      s.lastRoll = null;
      s.push = null;
      let face: BlockFace = action.face;
      if (face === 'Both Down' && jugg && action.juggernaut) face = 'Push';
      if (face === 'Player Down') {
        say(`chose Player Down: ${knockText(a, t)} Turnover.`);
        return s;
      }
      if (face === 'Both Down') {
        const wrestle = action.wrestle && (has(ap, 'Wrestle') || (has(tp, 'Wrestle') && !jugg));
        if (wrestle) {
          for (const p of [a, t]) { p.status = 'prone'; dropBall(p); delete p.rooted; }
          say(`chose Both Down, and Wrestle puts both players Prone (no Armour rolls).${s.ball && !s.carrier ? ' If the ball fell, bounce it.' : ''}`);
          return s;
        }
        const parts: string[] = [];
        const aDown = !has(ap, 'Block');
        if (has(ap, 'Block')) parts.push(`${label(a)} has Block and stays up.`);
        if (has(tp, 'Block')) parts.push(`${label(t)} has Block and stays up.`);
        else parts.push(knockText(t, a));
        if (aDown) parts.push(`${knockText(a, t)} Turnover.`);
        say(`chose Both Down: ${parts.join(' ')}`);
        return s;
      }
      // Push, Stumble (a Push against a player with Dodge, else a POW) and POW
      const dodged = face === 'Stumble' && has(tp, 'Dodge');
      const knock = face === 'Pow' || (face === 'Stumble' && !dodged);
      const words = face === 'Stumble' ? (dodged ? 'Stumble (Dodge: a Push)' : 'Stumble (no Dodge: a POW)') : face === 'Pow' ? 'POW' : action.face === 'Both Down' ? 'Both Down as a Push (Juggernaut)' : 'Push';
      const follow: PendingPush['follow'] = has(tp, 'Fend') && !jugg && !has(ap, 'Ball & Chain') ? 'no' : has(ap, 'Frenzy') ? 'must' : 'may';
      if (has(tp, 'Stand Firm') && !jugg) {
        say(`chose ${words}: ${label(t)} has Stand Firm and stays put.${knock ? ` ${knockText(t, a)}` : ''}${has(ap, 'Frenzy') && t.status === 'standing' ? ` Frenzy: ${label(a)} must block again.` : ''}`);
        return s;
      }
      const at = { [a.id]: { x: a.x!, y: a.y! }, [t.id]: { x: t.x!, y: t.y! } };
      s.push = { stage: 'square', attacker: a.id, defender: t.id, knock, follow, blitz, at, chain: [], current: t.id, chooser: a.side, options: [], crowd: false };
      offerPush(t, a, true);
      say(`chose ${words}: ${s.push.chooser === a.side ? 'the ' + a.side + ' coach picks' : `${label(t)} has Sidestep: the ${t.side} coach picks`} where ${label(t)} is pushed${s.push.note ? ` (${s.push.note})` : ''}.`);
      return autoPush();
    }
    case 'push_to': {
      const pp = s.push;
      if (!pp || pp.stage !== 'square') throw new BoardError('There is no push to apply.');
      if (side !== pp.chooser) throw new BoardError(`The ${pp.chooser} coach picks where the player is pushed.`);
      checkPush(pp);
      if (action.crowd) {
        if (!pp.crowd) throw new BoardError('This player cannot be pushed into the crowd: pick one of the marked squares.');
      } else if (!pp.options.some((o) => o.x === action.x && o.y === action.y)) throw new BoardError('Pick one of the marked squares.');
      remember();
      pushStep(action.crowd ? 'crowd' : { x: action.x!, y: action.y! });
      return autoPush();
    }
    case 'follow_up': {
      const pp = s.push;
      if (!pp || pp.stage !== 'follow') throw new BoardError('There is no follow-up to decide.');
      const a = s.pieces.find((x) => x.id === pp.attacker)!;
      if (side !== a.side) throw new BoardError(`The ${a.side} coach decides whether to follow up.`);
      remember();
      finishPush(action.follow);
      return s;
    }
    case 'push_cancel': {
      if (!s.push) throw new BoardError('There is no push to cancel.');
      remember();
      s.push = null;
      say('stopped applying the push: move the players by hand.');
      return s;
    }
    case 'undo': {
      const last = s.undo[s.undo.length - 1];
      if (!last) throw new BoardError('Nothing to undo.');
      if (last.side !== side) throw new BoardError('The last change was made by your opponent.');
      const restored = JSON.parse(last.snapshot) as Omit<BoardState, 'undo' | 'log'>;
      // undo never takes back the start of the match
      const next: BoardState = { ...restored, log: s.log, undo: s.undo.slice(0, -1), seq: s.seq, started: s.started, ready: s.ready };
      const msg = { n: next.seq + 1, at, side, who: ctx.who, text: 'undid their last change.' };
      next.seq++;
      next.log = [...next.log, msg].slice(-LOG_LIMIT);
      return next;
    }
  }
  throw new BoardError('Unknown action.');
}

/** Colour distance in RGB space (0–441). */
export function colorDistance(a: string, b: string): number {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

/** Piece colours: each team's primary, unless the two clash, then the away team switches. */
export function pieceColors(home: { primary: string; secondary: string }, away: { primary: string; secondary: string }) {
  const close = (a: string, b: string) => colorDistance(a, b) < 110;
  const h = home.primary;
  let a = away.primary;
  if (close(h, a)) a = close(h, away.secondary) ? (colorDistance(h, '#f5f1e6') > colorDistance(h, '#14110e') ? '#f5f1e6' : '#14110e') : away.secondary;
  return { home: { fill: h, ring: home.secondary }, away: { fill: a, ring: a === away.primary ? away.secondary : away.primary } };
}

export type PitchRecord = ReturnType<typeof pitchTally>;
const INJURY_WORDS: Record<InjuryCode, string> = {
  none: 'no injury', bh: 'Badly Hurt', sh: 'Seriously Hurt', si: 'Serious Injury', 'li-AV': 'a Lasting Injury (AV)', 'li-MA': 'a Lasting Injury (MA)',
  'li-PA': 'a Lasting Injury (PA)', 'li-AG': 'a Lasting Injury (AG)', 'li-ST': 'a Lasting Injury (ST)', dead: 'Dead',
};
const STAT_NAMES = { td: 'TD', cas: 'CAS', kills: 'kills', cmp: 'completions', int: 'interceptions', ttm: 'team-mate throws' } as const;

/**
 * Where a match report differs from what the coaches recorded on the virtual pitch, in words.
 * The report wins (it is what gets confirmed); this is for the coaches to check.
 */
export function comparePitch(
  report: Record<Side, { players: Record<string, Partial<Record<keyof typeof STAT_NAMES, number>> & { injury?: InjuryCode }> }>,
  pitch: PitchRecord, names: Record<Side, Record<string, string>>, teamNames: Record<Side, string>,
): string[] {
  const out: string[] = [];
  for (const side of ['home', 'away'] as const) {
    const injuries = pitch.injuries?.[side] ?? {};
    const ids = new Set([...Object.keys(pitch.players[side]), ...Object.keys(report[side].players), ...Object.keys(injuries)]);
    let tds = 0;
    for (const id of ids) {
      const onPitch = pitch.players[side][id];
      const line = report[side].players[id] ?? {};
      tds += line.td ?? 0;
      for (const k of Object.keys(STAT_NAMES) as (keyof typeof STAT_NAMES)[]) {
        const a = onPitch?.[k] ?? 0, b = line[k] ?? 0;
        if (a !== b) out.push(`${names[side][id] ?? 'A player'} (${teamNames[side]}): ${b} ${STAT_NAMES[k]} in the report, ${a} on the pitch.`);
      }
      const hurt = injuries[id] ?? 'none', reported = line.injury ?? 'none';
      if (hurt !== reported) out.push(`${names[side][id] ?? 'A player'} (${teamNames[side]}): ${INJURY_WORDS[reported]} in the report, ${INJURY_WORDS[hurt]} on the pitch.`);
    }
    const scored = pitch.score[side === 'home' ? 0 : 1];
    if (tds !== scored) out.push(`${teamNames[side]}: ${tds} TD in the report, the pitch scoreboard shows ${scored}.`);
  }
  return out;
}
