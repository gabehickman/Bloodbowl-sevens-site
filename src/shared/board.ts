/**
 * Virtual pitch: a shared board for playing a match online. It enforces no Blood Bowl rules:
 * it only tracks pieces, the ball, turns, score, re-rolls and dice so two coaches can play
 * with their own rulebooks. Dice are rolled by the server so both coaches see the same result.
 */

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
export interface SppEvent { id: number; side: Side; playerId: string; kind: AwardKind; half: number; turn: number }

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
}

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
  | { type: 'award'; pieceId: string; kind: AwardKind }
  | { type: 'unaward'; eventId: number }
  | { type: 'moved'; pieceId: string; moved: boolean }
  | { type: 'timer'; seconds: number; force: boolean }
  | { type: 'timer_start' }
  | { type: 'ruler'; from: Square; to: Square }
  | { type: 'ruler_clear' }
  | { type: 'scatter'; mode: 'bounce' | 'scatter' | 'deviate' }
  | { type: 'throw_in' };

export class BoardError extends Error {}

export const BLOCK_FACES = ['Player Down', 'Both Down', 'Push', 'Push', 'Stumble', 'Pow'] as const;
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
export function formation(side: Side, count: number, length: number, width: number): { x: number; y: number }[] {
  const half = length / 2;
  const cols = side === 'home' ? [half - 2, half - 4, half - 6, half - 8] : [half + 1, half + 3, half + 5, half + 7];
  const spots: { x: number; y: number }[] = [];
  const mid = Math.floor(width / 2);
  const rows: number[] = [mid];
  for (let d = 2; rows.length < width; d += 2) {
    if (mid - d >= 0) rows.push(mid - d);
    if (mid + d < width) rows.push(mid + d);
    if (mid - d < 0 && mid + d >= width) break;
  }
  for (const x of cols) for (const y of rows) if (spots.length < count && x >= 0 && x < length) spots.push({ x, y });
  return spots;
}

export function newBoard(playersOnPitch: number, rerolls: Record<Side, number>): BoardState {
  const { length, width, wide } = pitchFor(playersOnPitch);
  const pieces: Piece[] = [];
  for (const side of ['home', 'away'] as const) {
    formation(side, playersOnPitch, length, width).forEach((p, i) =>
      pieces.push({ id: `${side[0]}${i + 1}`, side, playerId: null, x: p.x, y: p.y, status: 'standing', dugout: null }));
  }
  return {
    length, width, wide, pieces, ball: null, carrier: null, half: 1, turns: { home: 0, away: 0 }, active: 'home',
    score: [0, 0], rerolls: { ...rerolls }, log: [], seq: 0, undo: [],
    events: [], eventSeq: 0, timer: { seconds: DEFAULT_TURN_SECONDS, force: false, startedAt: null }, ruler: null,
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
    if (p.dugout !== null || p.x == null || p.y == null || p.status !== 'standing') continue;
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
export function pitchTally(state: Pick<BoardState, 'events' | 'score'>) {
  type Line = { td: number; cas: number; kills: number; cmp: number; int: number; ttm: number };
  const players: Record<Side, Record<string, Line>> = { home: {}, away: {} };
  for (const e of state.events) {
    const l = (players[e.side][e.playerId] ??= { td: 0, cas: 0, kills: 0, cmp: 0, int: 0, ttm: 0 });
    if (e.kind === 'kill') { l.cas++; l.kills++; } else l[e.kind]++;
  }
  return { score: [...state.score] as [number, number], players, events: state.events.length };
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
  for (const p of s.pieces) if (p.side === side && p.status === 'stunned') p.status = 'prone';
  return s;
}

/** A new turn: the clock restarts, "moved" markers and the ruler are cleared. */
function turnChanged(s: BoardState, active: Side, at: string) {
  s.active = active;
  s.timer.startedAt = at;
  s.ruler = null;
  for (const p of s.pieces) delete p.moved;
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
  const dropBall = (p: Piece) => {
    if (s.carrier === p.id) { s.carrier = null; s.ball = p.x != null && p.y != null ? { x: p.x, y: p.y } : s.ball; }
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

  switch (action.type) {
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
      remember();
      const fromDugout = p.dugout !== null;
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
      p.dugout = action.box; p.x = null; p.y = null; p.status = 'standing';
      const where = { reserves: 'Reserves', ko: "the KO'd box", cas: 'the Casualty box' }[action.box];
      say(`moved ${label(p)} to ${where}.`);
      return s;
    }
    case 'status': {
      const p = piece(action.pieceId, 'push');
      if (p.dugout) throw new BoardError('Put the piece on the pitch first.');
      remember();
      if (action.status !== 'standing') dropBall(p);
      p.status = action.status;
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
      say(`ended turn ${s.turns[side]}.`);
      turnChanged(s, side === 'home' ? 'away' : 'home', at);
      for (const p of s.pieces) if (p.side === side && p.status === 'stunned') p.status = 'prone';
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
      say(s.half === 2 ? 'started the second half.' : `started period ${s.half} (overtime).`);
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
      s.events.push({ id: ++s.eventSeq, side, playerId: p.playerId, kind: award.kind, half: s.half, turn: s.turns[s.active] + 1 });
      if (award.kind === 'td') s.score[side === 'home' ? 0 : 1]++;
      say(`credited ${label(p)} with a ${award.label}${award.kind === 'td' ? ` (${s.score[0]}–${s.score[1]})` : ''}.`);
      return s;
    }
    case 'unaward': {
      const e = s.events.find((x) => x.id === action.eventId);
      if (!e) throw new BoardError('That Star Player Point entry is gone.');
      if (e.side !== side) throw new BoardError("Only that player's coach can remove it.");
      remember();
      s.events = s.events.filter((x) => x.id !== e.id);
      if (e.kind === 'td') { const i = side === 'home' ? 0 : 1; s.score[i] = Math.max(0, s.score[i] - 1); }
      const who = ctx.roster[side].find((r) => r.id === e.playerId)?.label ?? 'a player';
      say(`removed a ${AWARDS.find((a) => a.kind === e.kind)!.label} from ${who}.`);
      return s;
    }
    case 'moved': {
      const p = piece(action.pieceId);
      if (action.moved && p.dugout) throw new BoardError('Only a player on the pitch can be marked as moved.');
      if (action.moved) p.moved = true; else delete p.moved;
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
      if (mode === 'deviate') {
        const dir = d(8), dist = d(6);
        results.push(`${dir} ${SCATTER_ARROWS[dir - 1]}`, String(dist));
        for (let i = 0; i < dist; i++) steps.push(SCATTER_DIRS[dir - 1]);
      } else {
        for (let i = 0; i < (mode === 'scatter' ? 3 : 1); i++) {
          const dir = d(8);
          results.push(`${dir} ${SCATTER_ARROWS[dir - 1]}`);
          steps.push(SCATTER_DIRS[dir - 1]);
        }
      }
      const what = { bounce: 'The ball bounced', scatter: 'The pass scattered', deviate: 'The kick deviated' }[mode];
      say(`rolled: ${what}: ${results.join(', ')}. ${travel(steps)}`, { kind: 'scatter', results });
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
      const results = [`${d6} ${arrow}`, String(a), String(b), `= ${a + b}`];
      say(`rolled a throw-in: direction ${d6} ${arrow}, ${a + b} squares. ${travel(Array.from({ length: a + b }, () => dir))}`, { kind: 'scatter', results });
      return s;
    }
    case 'undo': {
      const last = s.undo[s.undo.length - 1];
      if (!last) throw new BoardError('Nothing to undo.');
      if (last.side !== side) throw new BoardError('The last change was made by your opponent.');
      const restored = JSON.parse(last.snapshot) as Omit<BoardState, 'undo' | 'log'>;
      const next: BoardState = { ...restored, log: s.log, undo: s.undo.slice(0, -1), seq: s.seq };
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
const STAT_NAMES = { td: 'TD', cas: 'CAS', kills: 'kills', cmp: 'completions', int: 'interceptions', ttm: 'team-mate throws' } as const;

/**
 * Where a match report differs from what the coaches recorded on the virtual pitch, in words.
 * The report wins (it is what gets confirmed); this is for the coaches to check.
 */
export function comparePitch(
  report: Record<Side, { players: Record<string, Partial<Record<keyof typeof STAT_NAMES, number>>> }>,
  pitch: PitchRecord, names: Record<Side, Record<string, string>>, teamNames: Record<Side, string>,
): string[] {
  const out: string[] = [];
  for (const side of ['home', 'away'] as const) {
    const ids = new Set([...Object.keys(pitch.players[side]), ...Object.keys(report[side].players)]);
    let tds = 0;
    for (const id of ids) {
      const onPitch = pitch.players[side][id];
      const line = report[side].players[id] ?? {};
      tds += line.td ?? 0;
      for (const k of Object.keys(STAT_NAMES) as (keyof typeof STAT_NAMES)[]) {
        const a = onPitch?.[k] ?? 0, b = line[k] ?? 0;
        if (a !== b) out.push(`${names[side][id] ?? 'A player'} (${teamNames[side]}): ${b} ${STAT_NAMES[k]} in the report, ${a} on the pitch.`);
      }
    }
    const scored = pitch.score[side === 'home' ? 0 : 1];
    if (tds !== scored) out.push(`${teamNames[side]}: ${tds} TD in the report, the pitch scoreboard shows ${scored}.`);
  }
  return out;
}
