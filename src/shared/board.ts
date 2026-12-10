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
}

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
  | { type: 'undo' };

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
  };
}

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
  const s: BoardState = structuredClone(input);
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
  const piece = (id: string, own = true) => {
    const p = s.pieces.find((x) => x.id === id);
    if (!p) throw new BoardError('That piece is not on the board.');
    if (own && p.side !== side) throw new BoardError("You can only move your own team's pieces.");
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
      const p = piece(action.pieceId);
      if (!inside(s, action.x, action.y)) throw new BoardError('That square is off the pitch.');
      const occ = occupant(action.x, action.y);
      if (occ && occ.id !== p.id) throw new BoardError('That square is taken.');
      remember();
      const fromDugout = p.dugout !== null;
      p.x = action.x; p.y = action.y; p.dugout = null;
      if (s.carrier === p.id) s.ball = { x: p.x, y: p.y };
      if (fromDugout) say(`put ${label(p)} on the pitch.`);
      return s;
    }
    case 'dugout': {
      const p = piece(action.pieceId);
      remember();
      dropBall(p);
      p.dugout = action.box; p.x = null; p.y = null; p.status = 'standing';
      const where = { reserves: 'Reserves', ko: "the KO'd box", cas: 'the Casualty box' }[action.box];
      say(`moved ${label(p)} to ${where}.`);
      return s;
    }
    case 'status': {
      const p = piece(action.pieceId);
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
      s.active = side === 'home' ? 'away' : 'home';
      for (const p of s.pieces) if (p.side === side && p.status === 'stunned') p.status = 'prone';
      return s;
    }
    case 'set_active': {
      remember();
      s.active = action.side;
      say(`gave the next turn to the ${action.side} team.`);
      return s;
    }
    case 'next_half': {
      remember();
      s.half++;
      s.turns = { home: 0, away: 0 };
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
