import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, Modal } from '../util.tsx';
import { getRoster } from '../../shared/rules.ts';
import { activePlayers, compareNumbers, pitchProfile, playerProfile } from '../../shared/engine.ts';
import {
  activationPlan, activationTraits, CATCH_SOURCE_LABEL, has, hasZone, lonerTarget, planBlock, planFoul, planTest, profileKey, SKILLS_APPLIED, SPECIAL_LABEL, specialsFor,
  scrimmage, TEST_LABEL, turnsPerHalf, type CatchSource, type PitchProfile, type TestKind,
} from '../../shared/pitchRules.ts';
import {
  AWARDS, BLOCK_FACES, DICE_LABEL, type BlockFace, PASS_BANDS, REROLL_LABEL, passRange, pieceColors, squaresUnder, tackleZones,
  type BoardAction, type RerollSource, type BoardState, type DiceKind, type DugoutBox, type Piece, type Side, type SppEvent, type Square,
} from '../../shared/board.ts';
import type { Player, Team } from '../../shared/types.ts';
import { Skill, Skills, StatTable } from '../components/Bits.tsx';
import { TeamCrest, teamColors, type MatchSummary } from '../components/Ui.tsx';
import { SpikedBall } from '../art/Football.tsx';
import { IconDice, IconFlag, IconReroll, IconSkull, IconStar, IconUsers, IconWhistle } from '../art/Icons.tsx';

interface BoardResp {
  version: number;
  unchanged?: boolean;
  /** Server time, to run the turn clock in step with it. */
  now: string;
  state: Omit<BoardState, 'undo'> & { undoSide: Side | null };
  /** The match this pitch belongs to, or null for a practice pitch. */
  match: MatchSummary | null;
  practice: { id: number; ownerId: number } | null;
  homeTeam: Team; awayTeam: Team;
  sides: Side[];
  readOnly: boolean;
  rules: { name: string; playersOnPitch: number; sppAwards: Record<string, number>; injuries?: string; from?: string };
  /** Set when the pitch's size does not match the ruleset's players-a-side. */
  mismatch?: string | null;
  /** Two different coaches play the sides: both press Start the match before it begins. */
  needsReady?: boolean;
  /** The sides this coach plays themselves (a commissioner acting for a side doesn't count). */
  ownSides?: Side[];
}
type Sel = { kind: 'piece'; id: string } | { kind: 'ball' } | null;
type Act = (a: BoardAction, as?: Side | null) => Promise<boolean>;
type Profiles = Record<string, PitchProfile>;
/** touch: opened by holding a finger on the player, which is still on the screen */
type Menu = { pieceId: string; x: number; y: number; touch?: boolean } | null;
/** A move or a touchdown shown first, sent only when the coach confirms it. */
type Pending = { kind: 'move' | 'td'; action: BoardAction; as: Side | null; text: string } | null;
/** How long the one-click undo stays up after a change. */
const QUICK_UNDO_MS = 12_000;

/** What the quick undo button says it takes back: moves, and Star Player Points entered or confirmed (null: no offer). */
function undoText(action: BoardAction, data: BoardResp, _as: Side | null): string | null {
  const who = (pieceId: string) => {
    const p = data.state.pieces.find((x) => x.id === pieceId);
    const pl = p?.playerId ? (p.side === 'home' ? data.homeTeam : data.awayTeam).players.find((x) => x.id === p.playerId) : null;
    return pl ? `#${pl.number} ${pl.name}` : 'the player';
  };
  switch (action.type) {
    case 'move': return `Moved ${who(action.pieceId)} to square ${action.x + 1}-${action.y + 1}`;
    case 'award': return `${AWARDS.find((a) => a.kind === action.kind)?.label ?? 'Star Player Points'} for ${who(action.pieceId)}${data.needsReady ? ' (sent to the other coach)' : ''}`;
    case 'confirm_award': return 'Confirmed the other coach\'s entry';
    case 'reject_award': return 'Turned down the other coach\'s entry';
    case 'dugout': return `Moved ${who(action.pieceId)} to the dugout`;
    default: return null;
  }
}

const BOXES: { box: DugoutBox; label: string }[] = [
  { box: 'reserves', label: 'Reserves' }, { box: 'ko', label: "KO'd" }, { box: 'cas', label: 'Casualties' },
];
const DICE: { kind: DiceKind; count?: number; label: string; key?: string }[] = [
  { kind: 'block', count: 1, label: '1 Block', key: '1' }, { kind: 'block', count: 2, label: '2 Block', key: '2' }, { kind: 'block', count: 3, label: '3 Block', key: '3' },
  { kind: 'd6', label: 'D6', key: 'D' }, { kind: '2d6', label: '2D6 sum', key: '⇧D' }, { kind: 'd6', count: 2, label: '2 × D6' },
  { kind: 'd3', label: 'D3' }, { kind: 'd8', label: 'D8' }, { kind: 'd16', label: 'D16' }, { kind: 'scatter', label: 'Scatter' },
];

/** Screens too narrow for the side column: the panels move into a dock and a sheet at the bottom. */
function useNarrow() {
  const q = '(max-width: 760px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** Keyboard shortcuts, shown in the help overlay and in button tooltips. */
export const SHORTCUTS: { keys: string; what: string; group: string }[] = [
  { group: 'Players', keys: 'N / Shift+N', what: 'Select your next / previous player on the pitch' },
  { group: 'Players', keys: '← ↑ → ↓', what: 'Move the selected player one square' },
  { group: 'Players', keys: 'Numpad 1–9', what: 'Move the selected player in any of the eight directions' },
  { group: 'Players', keys: 'U / P / S', what: 'Stand up / knock down (Prone) / Stunned' },
  { group: 'Players', keys: 'K / C', what: "Send to the KO'd box / the Casualties box" },
  { group: 'Players', keys: 'M', what: 'Mark as moved this turn (again to unlock)' },
  { group: 'Players', keys: 'G', what: 'Give the ball to the selected player' },
  { group: 'Players', keys: 'T', what: 'Touchdown for the selected player (Star Player Points and the score)' },
  { group: 'Dice', keys: '1 / 2 / 3', what: 'Roll 1, 2 or 3 block dice' },
  { group: 'Dice', keys: 'D / Shift+D', what: 'Roll a D6 / 2D6 (armour, injury)' },
  { group: 'Dice', keys: 'B', what: 'Bounce the loose ball' },
  { group: 'Dice', keys: 'A', what: 'Armour roll against the selected player (then injury and casualty)' },
  { group: 'Dice', keys: 'O', what: 'Dodge roll for the selected player' },
  { group: 'Dice', keys: 'R', what: 'Use one of your team re-rolls' },
  { group: 'Turn', keys: 'E', what: 'End your turn' },
  { group: 'Turn', keys: 'Ctrl+Z', what: 'Undo your last move' },
  { group: 'Tools', keys: 'Z', what: 'Show or hide tackle zones' },
  { group: 'Tools', keys: 'L', what: 'Range ruler (from the selected player)' },
  { group: 'Tools', keys: 'Esc', what: 'Deselect, cancel the ruler, close menus' },
  { group: 'Tools', keys: '?', what: 'Show these shortcuts' },
];
const kbd = (keys: string) => <kbd className="kbd">{keys}</kbd>;

// arrow keys and the numeric keypad move a player in the direction they point on screen
const SCREEN_STEP: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  Numpad8: [0, -1], Numpad2: [0, 1], Numpad4: [-1, 0], Numpad6: [1, 0],
  Numpad7: [-1, -1], Numpad9: [1, -1], Numpad1: [-1, 1], Numpad3: [1, 1],
};
type Sheet = 'dice' | 'team' | 'log' | 'spp' | null;

export function BoardPage({ practice = false }: { practice?: boolean }) {
  const { id } = useParams();
  const base = practice ? `/practice/${id}` : `/boards/${id}`;
  const [data, setData] = useState<BoardResp | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [sel, setSel] = useState<Sel>(null);
  const [swapOpen, setSwapOpen] = useState(false);
  const auth = useAuth();
  const [hover, setHover] = useState<string | null>(null);
  const [actingAs, setActingAs] = useState<Side | null>(null);
  const [showZones, setShowZones] = useState(() => localStorage.getItem('pitch-zones') === '1');
  const [ruler, setRuler] = useState<{ from: Square | null } | null>(null);
  const [hoverSq, setHoverSq] = useState<Square | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [help, setHelp] = useState(false);
  const [rulesInfo, setRulesInfo] = useState<'counts' | 'report' | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  /** A move or touchdown waiting for this coach's Confirm. */
  const [pending, setPending] = useState<Pending>(null);
  /** The change just made, offered for a one-click undo for a few seconds. */
  const [quickUndo, setQuickUndo] = useState<{ text: string; as: Side | null; t: number; seq: number } | null>(null);
  const narrow = useNarrow();
  const size = usePitchSize(data?.state.length ?? 20, data?.state.width ?? 11);
  const version = useRef(0);
  /** The version on screen: an answer older than it is never shown (answers can arrive out of order). */
  const shown = useRef(0);
  /** The pitch this page shows now: a late answer about the previous one is dropped. */
  const current = useRef(base);
  current.current = base;
  const busy = useRef(false);
  const inflight = useRef(0);
  /** Server clock minus ours, so the turn clock reads the same for both coaches. */
  const skew = useRef(0);
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});

  const load = useCallback(async () => {
    if (busy.current) return;
    try {
      const r = await api.get<BoardResp>(`${base}${version.current ? `?v=${version.current}` : ''}`);
      if (current.current !== base) return;
      // a poll sent before one of our own changes can come back after it: never go back in time
      if (!r.unchanged && !busy.current && r.version >= version.current && r.version >= shown.current) {
        version.current = r.version; shown.current = r.version; skew.current = Date.parse(r.now) - Date.now(); setData(r);
      }
      setError('');
    } catch (e) { setError((e as Error).message); }
  }, [base]);

  useEffect(() => {
    version.current = 0; // another pitch: its versions count from its own start
    shown.current = 0;
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 1500);
    return () => clearInterval(t);
  }, [load]);
  // the pitch may use the whole width of a big screen
  useEffect(() => {
    document.body.classList.add('wide-main');
    return () => document.body.classList.remove('wide-main');
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // a message about the last action goes away by itself after a while
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(''), 9000);
    return () => clearTimeout(t);
  }, [flash]);

  const me: Side | null = data ? (actingAs && data.sides.includes(actingAs) ? actingAs : data.sides.length === 2 ? data.state.active : data.sides[0] ?? null) : null;

  /** Sends an action to the server as it is (no confirmation step). */
  const send: Act = async (action, as) => {
    inflight.current += 1;
    busy.current = true;
    setFlash('');
    // a move shows at once, so a second key press moves on from the new square
    if (action.type === 'move') {
      setData((d) => d && { ...d, state: { ...d.state, pieces: d.state.pieces.map((p) => (p.id === action.pieceId ? { ...p, x: action.x, y: action.y, dugout: null } : p)) } });
    }
    try {
      const r = await api.post<BoardResp>(`${base}/action`, { action, as: as ?? me });
      version.current = Math.max(version.current, r.version);
      skew.current = Date.parse(r.now) - Date.now();
      // while later changes are on their way, this answer is already out of date
      if (inflight.current === 1 && current.current === base && r.version >= shown.current) { shown.current = r.version; setData(r); }
      const text = data ? undoText(action, data, as ?? me) : null;
      // offered only while this change is still the last thing that happened on the board
      setQuickUndo(text ? { text, as: as ?? me, t: Date.now(), seq: r.state.seq } : null);
      return true;
    } catch (e) {
      setFlash((e as Error).message);
      version.current = 0; // fetch the whole state again, undoing anything shown ahead of the server
      shown.current = 0;
      return false;
    } finally {
      inflight.current -= 1;
      busy.current = inflight.current > 0;
      if (!busy.current && version.current === 0) void load();
    }
  };

  /** Every action goes through here: a touchdown asks first (it ends the drive), everything else goes straight to the server. */
  const act: Act = async (action, as) => {
    if (action.type === 'award' && action.kind === 'td' && data) {
      const p = data.state.pieces.find((x) => x.id === action.pieceId);
      const pl = p?.playerId ? (p.side === 'home' ? data.homeTeam : data.awayTeam).players.find((x) => x.id === p.playerId) : null;
      setPending({ kind: 'td', action, as: as ?? me, text: `Touchdown for ${pl ? `#${pl.number} ${pl.name}` : 'this player'}? The drive ends and both teams set up again${data.needsReady ? ' once the other coach confirms it' : ''}.` });
      return true;
    }
    return send(action, as);
  };
  const confirmPending = async () => {
    if (!pending) return;
    const p = pending;
    setPending(null);
    await send(p.action, p.as);
  };
  // the turn changing, or another player being picked, drops a move that was waiting to be confirmed
  useEffect(() => {
    if (pending?.kind === 'move' && (sel?.kind !== 'piece' || sel.id !== (pending.action as { pieceId: string }).pieceId)) setPending(null);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  // the quick undo goes away by itself
  useEffect(() => {
    if (!quickUndo) return;
    const t = setTimeout(() => setQuickUndo(null), QUICK_UNDO_MS);
    return () => clearTimeout(t);
  }, [quickUndo]);

  const profiles = useMemo(() => {
    const out: Profiles = {};
    if (data) for (const [side, t] of [['home', data.homeTeam], ['away', data.awayTeam]] as const) for (const p of activePlayers(t)) out[profileKey({ side, playerId: p.id })] = pitchProfile(t, p);
    return out;
  }, [data?.homeTeam, data?.awayTeam]);

  if (!data) return <Loading error={error} />;
  const { state, homeTeam, awayTeam, match } = data;
  const teams: Record<Side, Team> = { home: homeTeam, away: awayTeam };
  const canAct = !!me && !data.readOnly;
  // before both coaches press Start the match only the set-up tools work
  const waiting = !!data.needsReady && !state.started && !data.readOnly;
  const canPlay = canAct && !waiting;
  const colors = pieceColors(teamColors(homeTeam.rosterId, homeTeam.colors), teamColors(awayTeam.rosterId, awayTeam.colors));
  const playerOf = (p: Piece) => (p.playerId ? teams[p.side].players.find((x) => x.id === p.playerId) ?? null : null);
  const selected = sel?.kind === 'piece' ? state.pieces.find((p) => p.id === sel.id) ?? null : null;
  /** The side to act as for a piece: its own coach, or the coach whose turn it is (pushing an opponent). */
  const sideFor = (p: Piece): Side | null => (data.readOnly ? null : data.sides.includes(p.side) ? p.side : me === state.active ? me : null);
  const occupied = (x: number, y: number) => state.pieces.find((p) => p.dugout === null && p.x === x && p.y === y);

  const clickSquare = async (x: number, y: number) => {
    if (!canAct) return;
    if (ruler) {
      if (!ruler.from) { setRuler({ from: { x, y } }); return; }
      if (ruler.from.x === x && ruler.from.y === y) { setRuler({ from: null }); return; }
      if (await act({ type: 'ruler', from: ruler.from, to: { x, y } })) setRuler(null);
      return;
    }
    // a push in progress: clicking a marked square sends the player there
    const push = state.push;
    if (push?.stage === 'square' && data.sides.includes(push.chooser) && push.options.some((o) => o.x === x && o.y === y)) {
      await act({ type: 'push_to', x, y }, push.chooser);
      return;
    }
    const occ = occupied(x, y);
    if (sel?.kind === 'ball') {
      if (occ) await act({ type: 'carry', pieceId: occ.id }); else await act({ type: 'ball', x, y });
      setSel(null);
      return;
    }
    if (selected && !occ && sideFor(selected)) {
      // a move waits for Confirm: clicking the same square again (or Enter) confirms it
      const target = pending?.kind === 'move' && pending.action.type === 'move' ? pending.action : null;
      if (target && target.pieceId === selected.id && target.x === x && target.y === y) { await confirmPending(); return; }
      askMove(selected, x, y);
      return;
    }
    if (occ) setSel(sel?.kind === 'piece' && sel.id === occ.id ? null : { kind: 'piece', id: occ.id });
    else setSel(null);
  };

  /** Shows where a player would go and waits for Confirm. */
  const askMove = (p: Piece, x: number, y: number) => {
    const pl = playerOf(p);
    const who = pl ? `#${pl.number} ${pl.name}` : 'this player';
    setPending({ kind: 'move', action: { type: 'move', pieceId: p.id, x, y }, as: sideFor(p),
      text: `${p.dugout ? `Put ${who} on the pitch at` : `Move ${who} to`} square ${x + 1}-${y + 1}?` });
  };

  // ---- keyboard shortcuts (not while typing, and not with Ctrl/Alt/Cmd except Ctrl+Z)
  onKey.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
    // Enter confirms, unless it would press some other button (a focused pitch square is fine)
    if (pending && e.key === 'Enter' && !(t && t.tagName === 'BUTTON' && !t.closest('.pitch'))) { e.preventDefault(); void confirmPending(); return; }
    if (pending && e.key === 'Escape') { setPending(null); return; }
    if (e.key === 'Escape') { setSel(null); setRuler(null); setMenu(null); setHelp(false); setSheet(null); return; }
    if (e.key === '?') { e.preventDefault(); setHelp((h) => !h); return; }
    // no pitch shortcuts while a dialog is open (E would end the turn behind it)
    if (menu || help || rulesInfo || document.querySelector('.modal-bg')) return;
    const undo = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z';
    if ((e.ctrlKey || e.metaKey || e.altKey) && !undo) return;
    const run = (fn: () => unknown) => { e.preventDefault(); void fn(); };
    if (e.key.toLowerCase() === 'z' && !undo) return run(() => { setShowZones(!showZones); localStorage.setItem('pitch-zones', showZones ? '0' : '1'); });
    if (!canAct) return;
    if (undo) {
      const last = state.undoSide;
      return last && data.sides.includes(last) ? run(() => { setQuickUndo(null); return send({ type: 'undo' }, last); }) : undefined;
    }
    const step = SCREEN_STEP[e.code] ?? SCREEN_STEP[e.key];
    if (step) {
      if (!selected || selected.dugout !== null || !sideFor(selected)) return;
      e.preventDefault();
      const [sx, sy] = step;
      const [dx, dy] = size.vertical ? [sy, sx] : [sx, sy];
      // the arrows move the square the player would go to; Enter confirms the move
      const from = pending?.kind === 'move' && pending.action.type === 'move' && pending.action.pieceId === selected.id ? pending.action : { x: selected.x!, y: selected.y! };
      const x = from.x + dx; const y = from.y + dy;
      if (x < 0 || y < 0 || x >= state.length || y >= state.width) return setFlash('That would take the player off the pitch. To send them to a dugout box, press K or C, or right-click them.');
      const occ = occupied(x, y);
      if (occ && occ.id !== selected.id) return setFlash('That square is taken. Move the other player first, or pick another direction.');
      if (x === selected.x && y === selected.y) { setPending(null); return; }
      askMove(selected, x, y);
      return;
    }
    if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') return run(() => act({ type: 'roll', kind: 'block', count: Number(e.code.slice(5)) }));
    const k = e.key.toLowerCase();
    if (k === 'd') return run(() => (e.shiftKey ? act({ type: 'roll', kind: '2d6' }) : act({ type: 'roll', kind: 'd6' })));
    if (k === 'e') return me === state.active ? run(() => act({ type: 'end_turn' }, state.active)) : undefined;
    if (k === 'r') return run(() => act({ type: 'reroll', side: me!, delta: -1 }));
    if (k === 'b') return state.ball && !state.carrier ? run(() => act({ type: 'scatter', mode: 'bounce' })) : undefined;
    if (k === 'n') {
      const mine = state.pieces.filter((p) => p.side === me && p.dugout === null)
        .sort((a, b) => compareNumbers(playerOf(a)?.number ?? '999', playerOf(b)?.number ?? '999') || a.id.localeCompare(b.id));
      if (!mine.length) return;
      const i = selected ? mine.findIndex((p) => p.id === selected.id) : -1;
      const next = mine[(i + (e.shiftKey ? -1 : 1) + mine.length + (i < 0 && e.shiftKey ? 1 : 0)) % mine.length];
      return run(() => setSel({ kind: 'piece', id: next.id }));
    }
    if (k === 'l') {
      if (selected && selected.dugout === null) return run(() => { setRuler({ from: { x: selected.x!, y: selected.y! } }); setSel(null); });
      return run(() => { setRuler(ruler ? null : { from: null }); setSel(null); });
    }
    if (!selected) return;
    const as = sideFor(selected);
    if (!as) return;
    const own = data.sides.includes(selected.side);
    const onPitch = selected.dugout === null;
    const status = ({ u: 'standing', p: 'prone', s: 'stunned' } as const)[k as 'u' | 'p' | 's'];
    if (status && onPitch) return run(() => act({ type: 'status', pieceId: selected.id, status }, as));
    if (k === 'a' && onPitch && selected.playerId) return run(() => act({ type: 'armour', pieceId: selected.id }, as ?? me));
    if (k === 'o' && onPitch && own && selected.playerId) return run(() => act({ type: 'test', pieceId: selected.id, kind: 'dodge' }, as));
    if (k === 'k') return run(() => act({ type: 'dugout', pieceId: selected.id, box: 'ko' }, as));
    if (k === 'c') return run(() => act({ type: 'dugout', pieceId: selected.id, box: 'cas' }, as));
    if (k === 'g' && onPitch) return run(() => act({ type: 'carry', pieceId: selected.id }, as));
    if (k === 'm' && onPitch && own) return run(() => act({ type: 'moved', pieceId: selected.id, moved: !selected.moved }, as));
    if (k === 't' && own && selected.playerId) return run(() => act({ type: 'award', pieceId: selected.id, kind: 'td' }, as));
  };

  const lastRoll = [...state.log].reverse().find((l) => l.dice);
  const pageLink = match ? <Link className="btn small ghost" to={`/matches/${match.id}`}>Match page & result</Link> : <Link className="btn small ghost" to="/practice">All practice pitches</Link>;
  const rulesLinks = (
    <>
      <button className="small ghost" onClick={() => setRulesInfo('counts')}>What the pitch counts</button>
      <button className="small ghost" onClick={() => setRulesInfo('report')}>Report a rules problem</button>
    </>
  );
  const panels = {
    dice: <DiceTray state={state} canAct={canPlay} waiting={waiting} act={act} me={me}
      reroll={<>
        <RerollOffer state={state} profiles={profiles} sides={canAct ? data.sides : []} act={act} labelOf={(p) => { const pl = playerOf(p); return pl ? `#${pl.number} ${pl.name}` : 'Unassigned'; }} />
        <BlockResultOffer state={state} profiles={profiles} sides={canAct ? data.sides : []} act={act} />
        <PushOffer state={state} sides={canAct ? data.sides : []} act={act} labelOf={(p) => { const pl = playerOf(p); return pl ? `#${pl.number} ${pl.name}` : 'Unassigned'; }} />
      </>} />,
    team: selected ? (
      <PiecePanel piece={selected} team={teams[selected.side]} state={state} mine={canAct && data.sides.includes(selected.side)}
        canAct={canAct} act={(a) => act(a, sideFor(selected))} onClose={() => setSel(null)} color={colors[selected.side].fill}
        spp={data.rules.sppAwards}
        rolls={<PlayerRolls key={selected.id} piece={selected} state={state} profiles={profiles} canAct={canAct} me={me} mine={canAct && data.sides.includes(selected.side)}
          act={act} labelOf={(p) => { const pl = playerOf(p); return pl ? `#${pl.number} ${pl.name}` : 'Unassigned'; }}
          measure={() => { setRuler({ from: { x: selected.x!, y: selected.y! } }); }} />} />
    ) : canAct ? <LineUp side={me!} team={teams[me!]} state={state} act={act} select={(pid) => setSel({ kind: 'piece', id: pid })} swapOpen={swapOpen} setSwapOpen={setSwapOpen} /> : null,
    spp: <SppPanel state={state} teams={teams} sides={data.readOnly ? [] : data.sides} act={act} spp={data.rules.sppAwards} practice={!!data.practice} />,
    log: <BoardLog state={state} canAct={canAct} act={act} teams={teams} />,
  };
  const ballPanel = sel?.kind === 'ball' && (
    <section className="panel ball-panel">
      <h2><SpikedBall size={20} /> The ball</h2>
      <p style={{ marginTop: 0 }}>{narrow ? 'Tap' : 'Click'} a square to drop it there, or a player to hand it over.</p>
      <div className="btn-row">
        <button className="small ghost" onClick={() => setSel(null)}>Cancel</button>
        {state.ball && <button className="small ghost" onClick={async () => { await act({ type: 'ball_off' }); setSel(null); }}>Take it off the pitch</button>}
      </div>
    </section>
  );

  return (
    <div className={`board-page${narrow ? ' narrow' : ''}`}>
      <BoardHeader data={data} colors={colors} me={me} act={act} canAct={canPlay} skew={skew.current} />
      {data.readOnly && <div className="alert plain">This match is finished, so the pitch is read-only.</div>}
      {!data.sides.length && <div className="alert plain">You are watching. {data.practice ? 'Only the coach who set up this practice pitch can play on it.' : 'Only the two coaches can move pieces.'}</div>}
      {data.practice && data.sides.length > 0 && <div className="alert plain">Practice only: nothing on this pitch reaches a match report or a team.</div>}
      {data.mismatch && (
        <div className="alert plain board-mismatch" role="status">
          {data.mismatch}
          {canAct && <button className="small" onClick={() => { if (confirm('Switch the pitch to the ruleset\'s size? Players on the pitch line up again; score, turns and the log stay.')) void act({ type: 'refit' }); }}>Switch the pitch</button>}
        </div>
      )}
      {waiting && <StartGate data={data} admin={!!auth.me?.is_admin} meId={auth.me?.id} act={act} />}
      <AwardConfirm data={data} act={send} myName={auth.me?.name ?? ''} />
      {state.setup && !data.readOnly && <DriveSetup data={data} canPlay={canPlay} act={send} />}
      {(pending || quickUndo) && (
        <ConfirmBar pending={pending} confirm={confirmPending} cancel={() => setPending(null)} narrow={narrow}
          undo={quickUndo && state.undoSide && state.undoSide === quickUndo.as && state.seq === quickUndo.seq ? { text: quickUndo.text, run: async () => { setQuickUndo(null); await send({ type: 'undo' }, quickUndo.as); } } : null} />
      )}
      {flash && <div className="alert error board-flash" role="alert">{flash}<button className="tiny ghost" aria-label="Dismiss" onClick={() => setFlash('')}>✕</button></div>}

      <div className="board-layout">
        <div className="board-main">
          <div className="board-bar">
            {data.sides.length === 2 && !data.readOnly && (
              <div className="acting-as" role="group" aria-label="Acting as">
                <span>{data.practice ? 'Practice: you play both. Acting as' : 'You coach both teams. Acting as'}</span>
                {(['home', 'away'] as const).map((s) => (
                  <button key={s} className={`small${me === s && actingAs ? ' primary' : ' ghost'}`} aria-pressed={me === s && !!actingAs} onClick={() => setActingAs(s)}>{teams[s].name}</button>
                ))}
                <button className={`small${actingAs === null ? ' primary' : ' ghost'}`} aria-pressed={actingAs === null} onClick={() => setActingAs(null)}>Follow the turn</button>
              </div>
            )}
            <PitchTools state={state} canAct={canAct} act={act} showZones={showZones}
              setShowZones={(v) => { setShowZones(v); localStorage.setItem('pitch-zones', v ? '1' : '0'); }}
              ruler={ruler} setRuler={(r) => { setRuler(r); setSel(null); }} onHelp={narrow ? undefined : () => setHelp(true)} />
          </div>
          <Pitch size={size} state={state} colors={colors} sel={sel} me={me} hover={hover} setHover={setHover} showZones={showZones}
            ghost={pending?.kind === 'move' && pending.action.type === 'move' ? pending.action : null}
            ruler={ruler?.from ? { from: ruler.from, to: hoverSq } : state.ruler ? { from: state.ruler.from, to: state.ruler.to } : null}
            setHoverSq={setHoverSq} onMenu={(p, x, y, touch) => setMenu({ pieceId: p.id, x, y, touch })}
            playerOf={playerOf} teams={teams} onSquare={clickSquare} onBall={() => canAct && !ruler && setSel(sel?.kind === 'ball' ? null : { kind: 'ball' })} />
          <p className="muted board-help">
            {!canAct ? (narrow ? 'Tap any circle to see the player.' : 'Hover any circle to see the player.')
              : narrow ? 'Tap a circle, then an empty square to move it. Hold a player for Star Player Points, "moved" and more. Tap the ball, then a square or a player, to move it.'
              : <>Click a circle, then an empty square to move it (on your turn you can push your opponent's players too). Right-click a player for Star Player Points, "moved" and more. Click the ball, then a square or a player, to move it. Press {kbd('?')} for keyboard shortcuts.</>}
          </p>
          <div className="dugouts">
            {(['home', 'away'] as const).map((s) => (
              <Dugout key={s} side={s} team={teams[s]} state={state} colors={colors} sel={sel} setSel={setSel} playerOf={playerOf} />
            ))}
          </div>
        </div>

        {!narrow && (
          <aside className="board-side">
            {panels.dice}
            {ballPanel}
            {panels.team}
            {panels.spp}
            {panels.log}
            <div className="btn-row" style={{ marginTop: '0.4rem' }}>
              {pageLink}
              {rulesLinks}
            </div>
          </aside>
        )}
      </div>
      {narrow && (
        <PhoneDock sheet={sheet} setSheet={setSheet} canAct={canPlay} me={me} state={state} act={act} lastRoll={lastRoll}
          selected={selected} sel={sel} ballPanel={ballPanel} panels={panels} teams={teams} playerOf={playerOf} sideFor={sideFor}
          link={<div className="btn-row" style={{ marginTop: '0.5rem' }}>{pageLink}{rulesLinks}</div>}
          clear={() => setSel(null)} />
      )}
      {menu && (() => {
        const p = state.pieces.find((x) => x.id === menu.pieceId);
        return p ? <PieceMenu menu={menu} piece={p} player={playerOf(p)} team={teams[p.side]} state={state} canAct={canAct} as={sideFor(p)}
          own={!data.readOnly && data.sides.includes(p.side)} spp={data.rules.sppAwards} act={act} close={() => setMenu(null)}
          profiles={profiles} me={me} playerOf={playerOf}
          measure={() => { setRuler({ from: { x: p.x!, y: p.y! } }); setSel(null); }} /> : null;
      })()}
      {help && <ShortcutHelp close={() => setHelp(false)} />}
      {rulesInfo === 'counts' && <RulesCounted rules={data.rules} close={() => setRulesInfo(null)} report={() => setRulesInfo('report')} />}
      {rulesInfo === 'report' && <RulesReport base={base} log={state.log} close={() => setRulesInfo(null)} />}
    </div>
  );
}

/**
 * The bar over the pitch: a move or touchdown waiting for Confirm (Enter, or the same square again), and after a
 * change a one-click Undo for a few seconds.
 */
function ConfirmBar({ pending, confirm, cancel, undo, narrow }: {
  pending: Pending; confirm: () => void; cancel: () => void; narrow: boolean;
  undo: { text: string; run: () => void } | null;
}) {
  if (!pending && !undo) return null;
  return (
    <div className={`confirm-bar${narrow ? ' narrow' : ''}${pending?.kind === 'td' ? ' td' : ''}`} role={pending ? 'alertdialog' : 'status'} aria-live="polite"
      aria-label={pending ? (pending.kind === 'td' ? 'Confirm the touchdown' : 'Confirm the move') : 'Undo'}>
      {pending ? (
        <>
          <span className="cb-text">{pending.text}</span>
          <span className="cb-buttons">
            <button className="small primary" autoFocus={pending.kind === 'td'} onClick={confirm}>{pending.kind === 'td' ? 'Touchdown!' : 'Confirm move'}{!narrow && <> {kbd('Enter')}</>}</button>
            <button className="small ghost" onClick={cancel}>Cancel{!narrow && <> {kbd('Esc')}</>}</button>
          </span>
        </>
      ) : undo && (
        <>
          <span className="cb-text"><span className="cb-done" aria-hidden="true">✓</span> {undo.text}</span>
          <span className="cb-buttons"><button className="small" onClick={undo.run}>Undo{!narrow && <> {kbd('Ctrl Z')}</>}</button></span>
        </>
      )}
    </div>
  );
}

/**
 * Star Player Points entered by one coach wait for the other to confirm them. The other coach sees Confirm and
 * "Didn't happen"; the coach who entered them sees that they are waiting, and can withdraw them.
 */
function AwardConfirm({ data, act, myName }: { data: BoardResp; act: Act; myName: string }) {
  const list = data.state.events.filter((e) => e.pending);
  if (!list.length || data.readOnly) return null;
  const own = data.ownSides ?? data.sides;
  const other = (s: Side): Side => (s === 'home' ? 'away' : 'home');
  const team = (s: Side) => (s === 'home' ? data.homeTeam : data.awayTeam);
  const coach = (x: Side) => data.match?.loans?.[x]?.coachName ?? data.match?.[x]?.coachName;
  // normally the other team's coach; when that coach entered it themselves (acting for both teams), the team's own coach
  const waitingFor = (e: SppEvent) => {
    const x = e.by && coach(other(e.side)) === e.by ? e.side : other(e.side);
    return coach(x) ?? `the ${team(x).name} coach`;
  };
  const who = (e: SppEvent) => { const pl = team(e.side).players.find((p) => p.id === e.playerId); return pl ? `#${pl.number} ${pl.name}` : 'a player'; };
  return (
    <section className="award-confirm" aria-label="Star Player Points waiting for confirmation">
      {list.map((e) => {
        // anyone but the coach who entered it confirms it, normally the other team's coach
        const canConfirm = e.by ? e.by !== myName && data.sides.length > 0 : data.sides.includes(other(e.side)) && !own.includes(e.side);
        const entered = e.by ? e.by === myName : own.includes(e.side) || (data.sides.includes(e.side) && !canConfirm);
        const as: Side = data.sides.includes(other(e.side)) ? other(e.side) : e.side;
        return (
          <div key={e.id} className={`ac-row${e.kind === 'td' ? ' td' : ''}`}>
            <span className="ac-text">
              <b>{AWARDS.find((a) => a.kind === e.kind)!.label}</b> for {who(e)} <span className="muted">({team(e.side).name})</span>
              {canConfirm ? <> — did it happen?</> : <> — waiting for {waitingFor(e)} to confirm{e.kind === 'td' ? '; play stops until then' : ''}.</>}
            </span>
            <span className="ac-buttons">
              {canConfirm && <button className="small primary" onClick={() => act({ type: 'confirm_award', eventId: e.id }, as)}>Confirm</button>}
              {canConfirm && <button className="small ghost" onClick={() => act({ type: 'reject_award', eventId: e.id }, as)}>Didn't happen</button>}
              {entered && !canConfirm && <button className="small ghost" onClick={() => act({ type: 'unaward', eventId: e.id }, e.side)}>Withdraw</button>}
            </span>
          </div>
        );
      })}
    </section>
  );
}

/** After a touchdown: both teams are back in formation; they adjust their set-up, then the kicking team kicks off. */
function DriveSetup({ data, canPlay, act }: { data: BoardResp; canPlay: boolean; act: Act }) {
  const kicking = data.state.setup!.kicking;
  const team = (s: Side) => (s === 'home' ? data.homeTeam : data.awayTeam).name;
  const receiving: Side = kicking === 'home' ? 'away' : 'home';
  const ko = data.state.pieces.some((p) => p.dugout === 'ko');
  return (
    <section className="drive-setup" role="status" aria-label="Set up for the next drive">
      <div>
        <b>New drive: set up</b>
        <div className="muted">
          Both teams are back in formation. {team(kicking)} kick off to {team(receiving)}: the kicking team sets up first, then the receiving team.
          Move players as usual (each move asks to confirm). {ko ? 'Roll KO recovery first for the players in the KO box. ' : ''}When both are set, roll the kick-off.
        </div>
      </div>
      {canPlay && (
        <div className="btn-row">
          {ko && <button className="small" onClick={() => act({ type: 'ko_recovery' })}>KO recovery</button>}
          <button className="small primary" onClick={() => act({ type: 'kickoff' })}>Roll the kick-off</button>
        </div>
      )}
    </section>
  );
}

/** Before the match: who has pressed Start the match, and the buttons to press it (or, for the commissioner, to skip the wait). */
function StartGate({ data, admin, meId, act }: { data: BoardResp; admin: boolean; meId?: number; act: Act }) {
  const { state, match } = data;
  const ready = state.ready ?? { home: false, away: false };
  const team = (s: Side) => (s === 'home' ? data.homeTeam : data.awayTeam).name;
  const coach = (s: Side) => match?.loans?.[s]?.coachName ?? match?.[s]?.coachName ?? `the ${s} coach`;
  // each coach presses only their own side's button (the commissioner, who may move either side, has the override below)
  const mine = (s: Side) => data.sides.includes(s) && (match?.loans?.[s]?.coachId ?? match?.[s]?.coachId) === meId;
  return (
    <section className="start-gate" role="status" aria-label="Waiting for kick-off">
      <div className="sg-head">
        <IconWhistle size={22} />
        <div>
          <b>Waiting for both coaches</b>
          <div className="muted">The match starts when both press <i>Start the match</i>. Until then you can line up, set up your players and chat; dice, kick-off and turns unlock once it starts.</div>
        </div>
      </div>
      <div className="sg-sides">
        {(['home', 'away'] as const).map((s) => (
          <div key={s} className={`sg-side${ready[s] ? ' is-ready' : ''}`}>
            <span className="sg-team">{team(s)}</span>
            <span className="sg-coach">{coach(s)}</span>
            <span className="sg-state">{ready[s] ? '✓ Ready' : 'Not ready yet'}</span>
            {mine(s) && (ready[s]
              ? <button className="small ghost" onClick={() => act({ type: 'ready', ready: false }, s)}>Not ready yet</button>
              : <button className="small primary" onClick={() => act({ type: 'ready', ready: true }, s)}>Start the match</button>)}
          </div>
        ))}
      </div>
      {admin && (
        <button className="small ghost" title="Commissioner: start without waiting for both coaches"
          onClick={() => confirm('Start this match without waiting for both coaches?') && act({ type: 'force_start' })}>Start without waiting (commissioner)</button>
      )}
    </section>
  );
}

function RulesCounted({ rules, close, report }: { rules: BoardResp['rules']; close: () => void; report: () => void }) {
  const sevens = rules.playersOnPitch <= 7;
  return (
    <Modal title="What the pitch counts" onClose={close} wide>
      <p style={{ marginTop: 0 }}>
        The pitch works out target numbers, block dice, fouls and the injury tables, and never stops you: if it gets a rule wrong,
        add a modifier, roll the plain dice in the dice tray, move the pieces by hand, and fix the match report afterwards.
      </p>
      <p className="rules-source">
        <b>Ruleset:</b> {rules.name}, from {rules.from ?? 'the match'}. {sevens
          ? 'Sevens rules (Spike! Journal 22): 6 turns a half, the Sevens kick-off table and set-up check, kick-offs deviate the lower of 2D6, throw-ins go D6+2 squares, the Sevens Argue the Call table'
          : `${rules.playersOnPitch}-a-side rules: 8 turns a half, the core kick-off table and set-up check, kick-offs deviate D6, throw-ins go 2D6 squares, the core Argue the Call table`}
        {rules.injuries === 'sevens' ? ', and the Sevens injury tables (no Casualty roll).' : ', and the core injury and Casualty tables.'}
      </p>
      <p><b>Counted for you:</b> Strength and assists (players marked by another opponent don't assist), marking, Distracted players losing their tackle zone, weather, pass ranges,
        block results (pick one after the dice: pushes with the squares marked, chain pushes, the crowd, follow-ups, and knock-downs with their Armour rolls) and these skills:</p>
      <table className="rules-counted"><tbody>{SKILLS_APPLIED.map((r) => <tr key={r.skill}><th>{r.skill}</th><td>{r.how}</td></tr>)}</tbody></table>
      <p><b>Left to you</b> (use the modifier boxes, or the dice tray): Throw Team-mate and Kick Team-mate, Multiple Block (−2 Blocker ST), rolling Frenzy's second block,
        a touchdown scored by a push, Bribes, and skills not in the list above. Any push can be stopped with <i>Do it by hand</i>.</p>
      <div className="btn-row"><button className="small" onClick={report}>Report a rules problem</button></div>
    </Modal>
  );
}

function RulesReport({ base, log, close }: { base: string; log: BoardResp['state']['log']; close: () => void }) {
  const rolls = [...log].reverse().filter((l) => l.dice).slice(0, 15);
  const [logN, setLogN] = useState<string>(rolls[0] ? String(rolls[0].n) : '');
  const [message, setMessage] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [err, setErr] = useState('');
  const send = async () => {
    setState('busy'); setErr('');
    try { await api.post(`${base}/report`, { message, logN: logN ? Number(logN) : undefined }); setState('sent'); } catch (e) { setErr((e as Error).message); setState('idle'); }
  };
  return (
    <Modal title="Report a rules problem" onClose={close}>
      {state === 'sent' ? (
        <>
          <p style={{ marginTop: 0 }}>Thanks. The commissioner can see it on the Commissioner page, with a copy of the pitch as it is now, to get the rule fixed.</p>
          <p className="muted">Carry on meanwhile: add a modifier or roll the plain dice in the dice tray, and fix the match report afterwards.</p>
          <div className="btn-row"><button className="small" onClick={close}>Close</button></div>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <p style={{ marginTop: 0 }} className="muted">A copy of the pitch (positions, players' skills, weather and the log) is saved with your note.</p>
          {err && <div className="alert error">{err}</div>}
          <label>Which roll was wrong?
            <select value={logN} onChange={(e) => setLogN(e.target.value)}>
              <option value="">Not a roll, or none of these</option>
              {rolls.map((l) => <option key={l.n} value={l.n}>{l.who}: {l.text.length > 90 ? `${l.text.slice(0, 90)}…` : l.text}</option>)}
            </select>
          </label>
          <label>What should have happened?
            <textarea rows={4} maxLength={1500} value={message} onChange={(e) => setMessage(e.target.value)} required
              placeholder="E.g. my Dauntless lineman ST 3 blocked an Ogre ST 5 with one assist: it said 2 dice, they pick; the rulebook (page …) says…" />
          </label>
          <div className="btn-row">
            <button className="primary small" disabled={!message.trim() || state === 'busy'}>Send report</button>
            <button type="button" className="small ghost" onClick={close}>Cancel</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ShortcutHelp({ close }: { close: () => void }) {
  const groups = [...new Set(SHORTCUTS.map((s) => s.group))];
  return (
    <Modal title="Keyboard shortcuts" onClose={close}>
      <p className="muted" style={{ marginTop: 0 }}>They work whenever you are not typing in a box. Player keys act on the selected player.</p>
      <div className="shortcut-groups">
        {groups.map((g) => (
          <div key={g}>
            <h3>{g}</h3>
            <table className="shortcuts">
              <tbody>
                {SHORTCUTS.filter((s) => s.group === g).map((s) => <tr key={s.keys}><td>{kbd(s.keys)}</td><td>{s.what}</td></tr>)}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/** Phones: a dock at the bottom for the panels, and a bar for the selected player. */
function PhoneDock({ sheet, setSheet, canAct, me, state, act, lastRoll, selected, sel, ballPanel, panels, teams, playerOf, sideFor, link, clear }: {
  sheet: Sheet; setSheet: (s: Sheet) => void; canAct: boolean; me: Side | null; state: BoardResp['state']; act: Act;
  lastRoll: BoardResp['state']['log'][number] | undefined; selected: Piece | null; sel: Sel; ballPanel: ReactNode;
  panels: Record<'dice' | 'team' | 'spp' | 'log', ReactNode>; teams: Record<Side, Team>; playerOf: (p: Piece) => Player | null;
  sideFor: (p: Piece) => Side | null; link: ReactNode; clear: () => void;
}) {
  const toggle = (s: Sheet) => setSheet(sheet === s ? null : s);
  const titles: Record<NonNullable<Sheet>, string> = { dice: 'Dice', team: selected ? 'Player' : 'Line-up', spp: 'Star Player Points', log: 'Match log' };
  const pl = selected ? playerOf(selected) : null;
  const as = selected ? sideFor(selected) : null;
  const prof = selected && pl ? playerProfile(teams[selected.side], pl) : null;
  const roll = lastRoll?.dice ? lastRoll.dice.results.join(' ') : '';
  return (
    <>
      {sheet && (
        <div className="board-sheet" role="dialog" aria-label={titles[sheet]}>
          <div className="sheet-head"><b>{titles[sheet]}</b><button className="small ghost" aria-label="Close" onClick={() => setSheet(null)}>✕</button></div>
          <div className="sheet-body">{panels[sheet] ?? <p className="muted">Nothing to show.</p>}{sheet === 'log' && link}</div>
        </div>
      )}
      {!sheet && sel?.kind === 'ball' && <div className="quick-bar">{ballPanel}</div>}
      {!sheet && selected && (
        <div className="quick-bar" aria-label="Selected player">
          <div className="qb-head">
            <span className="qb-name">{pl ? `#${pl.number} ${pl.name}` : 'Unassigned circle'}</span>
            {prof && <span className="qb-stats">MA {prof.ma} · ST {prof.st} · AG {prof.ag}+ · PA {prof.pa ? `${prof.pa}+` : '–'} · AV {prof.av}+</span>}
            <button className="small ghost" aria-label="Deselect" onClick={clear}>✕</button>
          </div>
          {as && selected.dugout === null && (
            <div className="qb-actions">
              {selected.status !== 'standing' && <button className="small" onClick={() => act({ type: 'status', pieceId: selected.id, status: 'standing' }, as)}>Stand up</button>}
              {selected.status !== 'prone' && <button className="small" onClick={() => act({ type: 'status', pieceId: selected.id, status: 'prone' }, as)}>Prone</button>}
              {selected.status !== 'stunned' && <button className="small" onClick={() => act({ type: 'status', pieceId: selected.id, status: 'stunned' }, as)}>Stunned</button>}
              <button className="small" onClick={() => act({ type: 'dugout', pieceId: selected.id, box: 'ko' }, as)}>KO'd</button>
              <button className="small" onClick={() => act({ type: 'dugout', pieceId: selected.id, box: 'cas' }, as)}>Casualty</button>
              {state.carrier !== selected.id && <button className="small" onClick={() => act({ type: 'carry', pieceId: selected.id }, as)}>Ball</button>}
              <button className="small primary" onClick={() => setSheet('team')}>Rolls & more</button>
            </div>
          )}
          {(!as || selected.dugout !== null) && <div className="qb-actions"><button className="small primary" onClick={() => setSheet('team')}>Details</button></div>}
        </div>
      )}
      <nav className="board-dock" aria-label="Pitch panels">
        <button className={sheet === 'dice' ? 'active' : ''} aria-pressed={sheet === 'dice'} onClick={() => toggle('dice')}>
          <IconDice size={18} /><span>Dice</span>{roll && <small className="dock-roll">{roll}</small>}
        </button>
        <button className={sheet === 'team' ? 'active' : ''} aria-pressed={sheet === 'team'} onClick={() => toggle('team')}><IconUsers size={18} /><span>{selected ? 'Player' : 'Team'}</span></button>
        <button className={sheet === 'spp' ? 'active' : ''} aria-pressed={sheet === 'spp'} onClick={() => toggle('spp')}><IconStar size={18} /><span>SPP</span></button>
        <button className={sheet === 'log' ? 'active' : ''} aria-pressed={sheet === 'log'} onClick={() => toggle('log')}><IconFlag size={18} /><span>Log</span></button>
        {canAct && me === state.active && (
          <button className="dock-end" onClick={() => act({ type: 'end_turn' }, state.active)}><IconWhistle size={18} /><span>End turn</span></button>
        )}
      </nav>
    </>
  );
}

// ---------------------------------------------------------------- header

function BoardHeader({ data, colors, me, act, canAct, skew }: {
  data: BoardResp; colors: ReturnType<typeof pieceColors>; me: Side | null; act: Act; canAct: boolean; skew: number;
}) {
  const { state, match } = data;
  const side = (s: Side) => {
    const t = match ? (s === 'home' ? match.home : match.away) : null;
    const team = s === 'home' ? data.homeTeam : data.awayTeam;
    return (
      <div className={`bh-side ${s}${state.active === s ? ' active' : ''}`}>
        <TeamCrest rosterId={team.rosterId} colors={team.colors} image={t?.image} crest={team.crest} size={44} />
        <div style={{ minWidth: 0 }}>
          <div className="bh-name"><span className="dot" style={{ background: colors[s].fill, borderColor: colors[s].ring }} />{team.name}</div>
          <div className="bh-meta">
            <span title="Team re-rolls left"><IconReroll size={14} /> {state.rerolls[s]}</span>
            {canAct && (
              <>
                <button className="tiny ghost" aria-label={`Use a ${s} re-roll`} title="Use a re-roll (R for your team)" onClick={() => act({ type: 'reroll', side: s, delta: -1 })}>−</button>
                <button className="tiny ghost" aria-label={`Add a ${s} re-roll`} onClick={() => act({ type: 'reroll', side: s, delta: 1 })}>+</button>
              </>
            )}
            {(state.apothecaries[s] > 0 || (canAct && data.sides.includes(s))) && (
              <span className="bh-apo" title="Apothecaries left this game">
                <span aria-hidden>✚</span> {state.apothecaries[s]}
                {canAct && data.sides.includes(s) && (
                  <>
                    <button className="tiny ghost" aria-label={`Remove a ${s} Apothecary`} onClick={() => act({ type: 'apothecaries', side: s, delta: -1 }, s)}>−</button>
                    <button className="tiny ghost" aria-label={`Add a ${s} Apothecary`} title="Add one (a Wandering Apothecary inducement)" onClick={() => act({ type: 'apothecaries', side: s, delta: 1 }, s)}>+</button>
                  </>
                )}
              </span>
            )}
            {t && <span className="muted">coach {match?.loans?.[s] ? `${match.loans[s]!.coachName} (lent)` : t.coachName}</span>}
          </div>
        </div>
      </div>
    );
  };
  const activeName = state.active === 'home' ? data.homeTeam.name : data.awayTeam.name;
  return (
    <div className="board-header">
      {side('home')}
      <div className="bh-mid">
        <div className="bh-score">
          {canAct && <button className="tiny ghost" aria-label="Home touchdown" title="Touchdown, home" onClick={() => act({ type: 'score', side: 'home', delta: 1 })}>+</button>}
          <span>{state.score[0]}<i>–</i>{state.score[1]}</span>
          {canAct && <button className="tiny ghost" aria-label="Away touchdown" title="Touchdown, away" onClick={() => act({ type: 'score', side: 'away', delta: 1 })}>+</button>}
        </div>
        <div className="bh-turn">
          {state.half > 2 ? 'Overtime' : `Half ${state.half}`} · Turn {Math.min(state.turns[state.active] + 1, turnsPerHalf(data.rules.playersOnPitch))} of {turnsPerHalf(data.rules.playersOnPitch)} · <b>{activeName}</b>
        </div>
        <div className="bh-rules muted" title={`The pitch follows ${data.rules.from ?? 'the match ruleset'}.`}>{data.rules.name} · {data.rules.playersOnPitch <= 7 ? 'Sevens' : `${data.rules.playersOnPitch}-a-side`}</div>
        {state.weather && <div className="bh-weather" title={`Weather roll ${state.weather.roll}`}>{state.weather.name}</div>}
        <div className="bh-controls">
          <TurnClock state={state} canAct={canAct} act={act} skew={skew} />
          {canAct && (me === state.active
            ? <button className="small primary" title="End turn (E)" onClick={() => act({ type: 'end_turn' }, state.active)}><IconWhistle size={14} /> End turn {kbd('E')}</button>
            : <span className="muted bh-wait">Waiting for {activeName}</span>)}
        </div>
      </div>
      {side('away')}
    </div>
  );
}

// ---------------------------------------------------------------- pitch

type PitchSize = { ref: (el: HTMLDivElement | null) => void; vertical: boolean; sq: number };

/**
 * Square size: as big as the width allows, and on a wide screen no taller than the window, so
 * the whole pitch is in view. Narrow screens turn the pitch on its side and scroll down it.
 */
function usePitchSize(length: number, width: number): PitchSize {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [w, setW] = useState(800);
  const [vh, setVh] = useState(() => window.innerHeight);
  useLayoutEffect(() => {
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => { ro.disconnect(); window.removeEventListener('resize', onResize); };
  }, [el]);
  const vertical = Math.floor(w / length) < 26;
  const across = Math.floor(w / (vertical ? width : length));
  // room left for the pitch below the site's bar, the score header and the tool row
  const tall = vertical ? Infinity : Math.max(34, Math.floor((vh - 250) / width));
  const sq = Math.max(16, Math.min(64, across, tall));
  return { ref: setEl, vertical, sq };
}

function Pitch({ size, state, colors, sel, me, hover, setHover, playerOf, teams, onSquare, onBall, showZones, ruler, setHoverSq, onMenu, ghost }: {
  size: PitchSize; state: BoardResp['state']; colors: ReturnType<typeof pieceColors>; sel: Sel; me: Side | null; hover: string | null;
  /** A move waiting for Confirm: where the player would go. */
  ghost?: { pieceId: string; x: number; y: number } | null;
  setHover: (id: string | null) => void; playerOf: (p: Piece) => Player | null; teams: Record<Side, Team>;
  onSquare: (x: number, y: number) => void; onBall: () => void;
  showZones: boolean; ruler: { from: Square; to: Square | null } | null; setHoverSq: (s: Square | null) => void;
  onMenu: (p: Piece, x: number, y: number, touch?: boolean) => void;
}) {
  const { length: L, width: W, wide } = state;
  const { ref, vertical, sq } = size;
  // touch: holding a player opens its menu (there is no right-click)
  const hold = useRef<{ t: number; x: number; y: number; fired: boolean } | null>(null);
  const startHold = (p: Piece, e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse') { hold.current = null; return; }
    const { clientX: x, clientY: y } = e;
    hold.current = { t: window.setTimeout(() => { if (hold.current) hold.current.fired = true; setHover(null); onMenu(p, x, y, true); navigator.vibrate?.(15); }, 480), x, y, fired: false };
  };
  const moveHold = (e: ReactPointerEvent) => {
    if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 10) { clearTimeout(hold.current.t); hold.current = null; }
  };
  const endHold = () => { if (hold.current) clearTimeout(hold.current.t); };
  const cols = vertical ? W : L;
  const rows = vertical ? L : W;
  const pos = (x: number, y: number) => (vertical ? { left: y * sq, top: x * sq } : { left: x * sq, top: y * sq });
  const squares = useMemo(() => {
    const out: { x: number; y: number }[] = [];
    for (let x = 0; x < L; x++) for (let y = 0; y < W; y++) out.push({ x, y });
    return out;
  }, [L, W]);
  const onPitch = state.pieces.filter((p) => p.dugout === null && p.x != null && p.y != null);
  const hovered = hover ? onPitch.find((p) => p.id === hover) : undefined;
  const zones = useMemo(() => (showZones ? tackleZones(state) : null), [showZones, state]);
  // the range ruler: the band, the squares it crosses and the opposing players who could interfere
  const measure = ruler?.to && (ruler.to.x !== ruler.from.x || ruler.to.y !== ruler.from.y) ? (() => {
    const range = passRange(ruler.from, ruler.to!);
    const under = squaresUnder(ruler.from, ruler.to!);
    const thrower = onPitch.find((p) => p.x === ruler.from.x && p.y === ruler.from.y);
    const threats = new Set(onPitch.filter((p) => thrower && p.side !== thrower.side && p.status === 'standing' && under.some((u) => u.x === p.x && u.y === p.y)).map((p) => p.id));
    return { range, under, threats };
  })() : null;
  const centre = (p: Square) => { const c = pos(p.x, p.y); return { x: c.left + sq / 2, y: c.top + sq / 2 }; };
  const los = scrimmage(L);
  const lineStyle = (at: number, along: 'length' | 'width'): CSSProperties =>
    (along === 'length') === !vertical ? { left: at * sq, top: 0, width: 2, height: rows * sq } : { top: at * sq, left: 0, height: 2, width: cols * sq };

  return (
    <div ref={ref} className="pitch-wrap">
      <div key={`${vertical ? 'v' : 'h'}${sq}`} className={`pitch${vertical ? ' vertical' : ''}`} style={{ width: cols * sq, height: rows * sq, '--sq': `${sq}px` } as CSSProperties}>
        {squares.map(({ x, y }) => (
          <button key={`${x}-${y}`} className={`sq${(x + y) % 2 ? ' alt' : ''}${x === 0 || x === L - 1 ? ' ez' : ''}${x > los.home && x < los.away ? ' nml' : ''}`} style={{ ...pos(x, y), width: sq, height: sq }}
            aria-label={`Square ${x + 1}, ${y + 1}`} onClick={() => onSquare(x, y)} tabIndex={-1}
            onMouseEnter={() => setHoverSq({ x, y })} />
        ))}
        {zones && (['home', 'away'] as const).flatMap((side) => [...zones[side]].map(([k, n]) => {
          const [x, y] = k.split(',').map(Number);
          const both = zones[side === 'home' ? 'away' : 'home'].has(k);
          return (
            <div key={`${side}${k}`} className={`tz ${side}${both ? ' split' : ''}`} style={{ ...pos(x, y), width: sq, height: sq, '--tz': colors[side].fill } as CSSProperties}>
              {n > 1 && <span>{n}</span>}
            </div>
          );
        }))}
        {measure && ruler?.to && (
          <>
            {measure.under.map((u) => <div key={`u${u.x},${u.y}`} className="ruler-sq" style={{ ...pos(u.x, u.y), width: sq, height: sq }} />)}
            <svg className={`ruler ${measure.range.band}`} width={cols * sq} height={rows * sq} aria-hidden="true">
              <line x1={centre(ruler.from).x} y1={centre(ruler.from).y} x2={centre(ruler.to).x} y2={centre(ruler.to).y} strokeWidth={Math.max(6, sq * 0.42)} />
              <circle cx={centre(ruler.from).x} cy={centre(ruler.from).y} r={sq * 0.18} />
            </svg>
            <div className={`ruler-label ${measure.range.band}`} style={{ left: (centre(ruler.from).x + centre(ruler.to).x) / 2, top: (centre(ruler.from).y + centre(ruler.to).y) / 2 }}>
              {PASS_BANDS[measure.range.band].label}
              {PASS_BANDS[measure.range.band].modifier != null && <> ({PASS_BANDS[measure.range.band].modifier === 0 ? '+0' : PASS_BANDS[measure.range.band].modifier})</>}
              {measure.threats.size > 0 && <> · {measure.threats.size} can interfere</>}
            </div>
          </>
        )}
        {ruler && !ruler.to && <div className="ruler-from" style={{ ...pos(ruler.from.x, ruler.from.y), width: sq, height: sq }} />}
        {state.push?.stage === 'square' && state.push.options.map((o) => (
          <div key={`push${o.x},${o.y}`} className={`push-opt${me === state.push!.chooser ? ' mine' : ''}`} style={{ ...pos(o.x, o.y), width: sq, height: sq }} aria-hidden="true" />
        ))}
        <div className="pline" style={lineStyle(1, 'length')} />
        <div className="pline" style={lineStyle(L - 1, 'length')} />
        {/* each Line of Scrimmage is drawn on the front edge of its team's area; in Sevens No Man's Land lies between them */}
        <div className="pline los" style={lineStyle(los.home + 1, 'length')} />
        {los.away !== los.home + 1 && <div className="pline los" style={lineStyle(los.away, 'length')} />}
        <div className="pline wide" style={lineStyle(wide, 'width')} />
        <div className="pline wide" style={lineStyle(W - wide, 'width')} />
        {state.ball && !state.carrier && (
          <button className={`ball-token${sel?.kind === 'ball' ? ' selected' : ''}`} aria-label="The ball" style={{ ...pos(state.ball.x, state.ball.y), width: sq, height: sq }} onClick={onBall}>
            <SpikedBall size={Math.round(sq * 0.62)} />
          </button>
        )}
        {onPitch.map((p) => {
          const pl = playerOf(p);
          const c = colors[p.side];
          const isSel = sel?.kind === 'piece' && sel.id === p.id;
          const ups = pl?.advancements.length ?? 0;
          return (
            <button key={p.id} data-lvl={levelTier(ups) || undefined} className={`piece ${p.status}${isSel ? ' selected' : ''}${p.side === me ? ' mine' : ''}${pl ? '' : ' empty'}${p.moved ? ' moved' : ''}${measure?.threats.has(p.id) ? ' threat' : ''}`}
              style={{ ...pos(p.x!, p.y!), width: sq, height: sq, '--d': `${Math.round(sq * 0.8)}px`, '--fill': c.fill, '--ring': c.ring, fontSize: Math.max(13, sq * 0.38) } as CSSProperties}
              aria-label={`${p.side} ${pl ? `#${pl.number} ${pl.name}` : 'unassigned circle'}${ups ? `, ${ups} level-up${ups > 1 ? 's' : ''}` : ''}${p.status !== 'standing' ? ` (${p.status})` : ''}${p.moved ? ' (moved)' : ''}`}
              onClick={() => { if (hold.current?.fired) { hold.current = null; return; } onSquare(p.x!, p.y!); }}
              onPointerDown={(e) => startHold(p, e)} onPointerMove={moveHold} onPointerUp={endHold} onPointerCancel={endHold}
              onContextMenu={(e) => { e.preventDefault(); if (hold.current) return; setHover(null); onMenu(p, e.clientX, e.clientY); }}
              onMouseEnter={() => { setHover(p.id); setHoverSq({ x: p.x!, y: p.y! }); }} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}>
              <span className="disc">{pl ? pl.number : '?'}</span>
              {ups > 0 && <span className="lvl" title={`${ups} level-up${ups > 1 ? 's' : ''}`} aria-hidden="true">{ups}</span>}
              {p.status !== 'standing' && <span className="st">{p.status === 'prone' ? 'P' : 'S'}</span>}
              {(p.distracted || p.rooted) && <span className="cond" title={[p.distracted ? 'Distracted: no tackle zone' : '', p.rooted ? 'Rooted' : ''].filter(Boolean).join(', ')}>{p.distracted ? 'D' : ''}{p.rooted ? 'R' : ''}</span>}
              {state.carrier === p.id && <span className="carry" onClick={(e) => { e.stopPropagation(); onBall(); }}><SpikedBall size={Math.round(sq * 0.42)} /></span>}
            </button>
          );
        })}
        {ghost && (() => {
          // a move waiting for Confirm: a dashed circle where the player would go, and a line from where they are
          const p = state.pieces.find((x) => x.id === ghost.pieceId);
          if (!p) return null;
          const pl = playerOf(p);
          const from = p.dugout === null && p.x != null && p.y != null ? centre({ x: p.x, y: p.y }) : null;
          const to = centre(ghost);
          return (
            <>
              {from && (
                <svg className="move-path" width={cols * sq} height={rows * sq} aria-hidden="true">
                  <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth={Math.max(3, sq * 0.1)} />
                </svg>
              )}
              <div className="ghost-piece" aria-hidden="true"
                style={{ ...pos(ghost.x, ghost.y), width: sq, height: sq, '--d': `${Math.round(sq * 0.8)}px`, '--fill': colors[p.side].fill, '--ring': colors[p.side].ring, fontSize: Math.max(13, sq * 0.38) } as CSSProperties}>
                <span>{pl ? pl.number : '?'}</span>
              </div>
            </>
          );
        })()}
        {hovered && (
          <HoverCard piece={hovered} player={playerOf(hovered)} team={teams[hovered.side]} sq={sq}
            at={pos(hovered.x!, hovered.y!)} pitchW={cols * sq} pitchH={rows * sq} />
        )}
      </div>
    </div>
  );
}

function HoverCard({ piece, player, team, at, sq, pitchW, pitchH }: {
  piece: Piece; player: Player | null; team: Team; at: { left: number; top: number }; sq: number; pitchW: number; pitchH: number;
}) {
  const W = 240;
  const left = Math.max(0, Math.min(pitchW - W, at.left + sq + 6 > pitchW - W ? at.left - W - 6 : at.left + sq + 6));
  const top = Math.max(0, Math.min(pitchH - 150, at.top - 10));
  // keep the whole card inside the window: a circle at the bottom (or top) of the screen pushes it up (or down)
  const ref = useRef<HTMLDivElement>(null);
  const [nudge, setNudge] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const base = r.top - nudge;
    const below = base + r.height - window.innerHeight;
    const next = below > 0 ? -below - 4 : base < 0 ? -base + 4 : 0;
    if (next !== nudge) setNudge(next);
  });
  return (
    <div ref={ref} className="hover-card" style={{ left, top: top + nudge, width: W }}>
      <PlayerInfo player={player} team={team} piece={piece} compact />
    </div>
  );
}

function PlayerInfo({ player, team, piece, compact = false }: { player: Player | null; team: Team; piece: Piece; compact?: boolean }) {
  if (!player) return <div><b>Unassigned circle</b><div className="muted">{team.name}. Its coach assigns a player.</div></div>;
  const prof = playerProfile(team, player);
  const pos = getRoster(team.rosterId)?.positions.find((x) => x.id === player.positionId);
  return (
    <div>
      <div className="pi-name">#{player.number} {player.name}</div>
      <div className="muted pi-pos">{pos?.name} · {team.name}{piece.status !== 'standing' ? ` · ${piece.status === 'prone' ? 'Prone' : 'Stunned'}` : ''}{piece.distracted ? ' · Distracted' : ''}{piece.rooted ? ' · Rooted' : ''}</div>
      <StatTable ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} className="pi-stats" />
      <div className="pi-skills">
        {prof.skills.map((s, i) => <Skill key={i} name={s.name} kind={s.source === 'gained' ? 'gained' : undefined} />)}
        <Skills list={prof.injuries} kind="injury" />
        {!prof.skills.length && !prof.injuries.length && !compact && <span className="muted">No skills</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- side panels

function PiecePanel({ piece, team, state, mine, canAct, act, onClose, color, spp, rolls }: {
  piece: Piece; team: Team; state: BoardResp['state']; mine: boolean; canAct: boolean; act: (a: BoardAction) => Promise<boolean>; onClose: () => void; color: string;
  spp: Record<string, number>; rolls?: ReactNode;
}) {
  const player = piece.playerId ? team.players.find((p) => p.id === piece.playerId) ?? null : null;
  const roster = getRoster(team.rosterId);
  const used = new Set(state.pieces.filter((p) => p.side === piece.side && p.id !== piece.id).map((p) => p.playerId));
  const options = activePlayers(team).sort((a, b) => compareNumbers(a.number, b.number));
  return (
    <section className="panel piece-panel">
      <h2><span className="dot" style={{ background: color }} /> {mine ? 'Your player' : 'Opponent'}<button className="tiny ghost" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Deselect">✕</button></h2>
      <PlayerInfo player={player} team={team} piece={piece} />
      {piece.injury && <div className="badge red pi-injury">Casualty: {piece.injury.label}</div>}
      {rolls}
      {mine && (
        <div className="stack" style={{ marginTop: '0.7rem' }}>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor={`circle-${piece.id}`}>Player in this circle</label>
            <select id={`circle-${piece.id}`} value={piece.playerId ?? ''} onChange={(e) => act({ type: 'assign', pieceId: piece.id, playerId: e.target.value || null })}>
              <option value="">— unassigned —</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>#{p.number} {p.name} ({roster?.positions.find((x) => x.id === p.positionId)?.name}){used.has(p.id) ? ' · in another circle' : ''}{p.missNextGame ? ' · MNG' : ''}</option>
              ))}
            </select>
          </div>
          {piece.dugout === null ? (
            <>
              <div className="btn-row">
                {(['standing', 'prone', 'stunned'] as const).map((s) => (
                  <button key={s} className={`small${piece.status === s ? ' primary' : ' ghost'}`} aria-pressed={piece.status === s} onClick={() => act({ type: 'status', pieceId: piece.id, status: s })}>
                    {s === 'standing' ? 'Standing' : s === 'prone' ? 'Prone' : 'Stunned'} {kbd(s === 'standing' ? 'U' : s === 'prone' ? 'P' : 'S')}
                  </button>
                ))}
              </div>
              <div className="btn-row">
                {state.carrier !== piece.id && <button className="small" onClick={() => act({ type: 'carry', pieceId: piece.id })}><SpikedBall size={14} /> Give ball {kbd('G')}</button>}
                {BOXES.map((b) => <button key={b.box} className="small ghost" onClick={() => act({ type: 'dugout', pieceId: piece.id, box: b.box })}>To {b.label}{b.box === 'ko' ? <> {kbd('K')}</> : b.box === 'cas' ? <> {kbd('C')}</> : null}</button>)}
              </div>
              <button className={`small${piece.moved ? ' primary' : ' ghost'}`} aria-pressed={!!piece.moved} onClick={() => act({ type: 'moved', pieceId: piece.id, moved: !piece.moved })}>
                {piece.moved ? 'Moved this turn (click to unlock)' : 'Mark as moved this turn'} {kbd('M')}
              </button>
              <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>{piece.moved ? 'Locked in place until the turn changes.' : 'Click an empty square to move this player.'}</p>
            </>
          ) : (
            <>
              <p className="muted" style={{ margin: 0 }}>In {BOXES.find((b) => b.box === piece.dugout)!.label}. Click an empty square to put this player on the pitch.</p>
              <div className="btn-row">
                {BOXES.filter((b) => b.box !== piece.dugout).map((b) => <button key={b.box} className="small ghost" onClick={() => act({ type: 'dugout', pieceId: piece.id, box: b.box })}>To {b.label}</button>)}
                {piece.dugout === 'reserves' && <button className="small danger" onClick={async () => { if (await act({ type: 'remove_piece', pieceId: piece.id })) onClose(); }}>Remove circle</button>}
              </div>
            </>
          )}
          {player && (
            <div className="spp-awards">
              <label>Star Player Points this game</label>
              <div className="btn-row">
                {AWARDS.map((a) => (
                  <button key={a.kind} className="tiny" onClick={() => act({ type: 'award', pieceId: piece.id, kind: a.kind })}>
                    {a.label} <span className="muted">+{spp[a.spp] ?? 0}</span>
                  </button>
                ))}
              </div>
              <EventList state={state} side={piece.side} playerId={player.id} act={act} canRemove />
            </div>
          )}
        </div>
      )}
      {!mine && player && <EventList state={state} side={piece.side} playerId={player.id} act={act} canRemove={false} />}
      {!mine && canAct && piece.dugout === null && state.carrier !== piece.id && (
        <div className="btn-row" style={{ marginTop: '0.6rem' }}>
          <button className="small" onClick={() => act({ type: 'carry', pieceId: piece.id })}><SpikedBall size={14} /> Give ball</button>
        </div>
      )}
    </section>
  );
}

/** The ring a circle wears for its player's level-ups: 1, 2, 3, 4, then 5 or more. */
const levelTier = (ups: number) => Math.min(5, Math.max(0, ups));

function LineUp({ side, team, state, act, select, swapOpen, setSwapOpen }: {
  side: Side; team: Team; state: BoardResp['state']; act: (a: BoardAction) => Promise<boolean>; select: (id: string) => void;
  /** Kept by the page, so the list stays open while a circle is selected and let go again. */
  swapOpen: boolean; setSwapOpen: (open: boolean) => void;
}) {
  const mine = state.pieces.filter((p) => p.side === side);
  const empty = mine.filter((p) => !p.playerId).length;
  const roster = getRoster(team.rosterId);
  const options = activePlayers(team).sort((a, b) => compareNumbers(a.number, b.number));
  return (
    <section className="panel">
      <h2><IconUsers size={18} /> Your team</h2>
      <p style={{ marginTop: 0 }}>Your players are lined up already: the most valuable start, the rest wait in Reserves. Move them as usual before kick-off, or swap who is in which circle below.</p>
      {empty > 0 && <p><b>{empty}</b> circle{empty > 1 ? 's have' : ' has'} no player.</p>}
      <details className="lineup-swap" open={swapOpen || empty > 0} onToggle={(e) => setSwapOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Swap players</summary>
        <div className="lineup">
          {mine.map((p) => (
            <div key={p.id} className="lineup-row">
              <button className="tiny ghost" onClick={() => select(p.id)} title="Select on the pitch">{p.dugout ? BOXES.find((b) => b.box === p.dugout)!.label : 'Pitch'}</button>
              <select aria-label={`Player for circle ${p.id}`} value={p.playerId ?? ''} onChange={(e) => act({ type: 'assign', pieceId: p.id, playerId: e.target.value || null })}>
                <option value="">— unassigned —</option>
                {options.map((o) => <option key={o.id} value={o.id}>#{o.number} {o.name} ({roster?.positions.find((x) => x.id === o.positionId)?.name})</option>)}
              </select>
            </div>
          ))}
        </div>
      </details>
      <div className="btn-row" style={{ marginTop: '0.6rem' }}>
        {empty > 0 && <button className="small primary" onClick={() => act({ type: 'auto_assign' })}>Fill the empty circles</button>}
        <button className="small ghost" onClick={() => act({ type: 'add_piece' })}>+ Reserve circle</button>
        <button className="small ghost" onClick={() => confirm('Move your players on the pitch back to the default formation?') && act({ type: 'reset_positions' })}>Reset formation</button>
        {state.undoSide === side && <button className="small ghost" onClick={() => act({ type: 'undo' })}>Undo</button>}
      </div>
      <details className="board-admin">
        <summary>Turn & half controls</summary>
        <div className="btn-row" style={{ marginTop: '0.5rem' }}>
          <button className="small ghost" onClick={() => act({ type: 'set_active', side: 'home' })}>Home team's turn</button>
          <button className="small ghost" onClick={() => act({ type: 'set_active', side: 'away' })}>Away team's turn</button>
          <button className="small ghost" onClick={() => confirm('Start the next half? Turn counters go back to 0.') && act({ type: 'next_half' })}>Next half</button>
          <button className="small ghost" onClick={() => act({ type: 'score', side, delta: -1 })}>Remove one of your TDs</button>
          <span className="admin-apo">Apothecaries: <b>{state.apothecaries[side]}</b>
            <button className="tiny ghost" aria-label="One Apothecary fewer" onClick={() => act({ type: 'apothecaries', side, delta: -1 })}>−</button>
            <button className="tiny ghost" aria-label="One more Apothecary" onClick={() => act({ type: 'apothecaries', side, delta: 1 })}>+</button>
          </span>
        </div>
      </details>
    </section>
  );
}

function Dugout({ side, team, state, colors, sel, setSel, playerOf }: {
  side: Side; team: Team; state: BoardResp['state']; colors: ReturnType<typeof pieceColors>; sel: Sel; setSel: (s: Sel) => void; playerOf: (p: Piece) => Player | null;
}) {
  const c = colors[side];
  return (
    <div className="dugout">
      <div className="dugout-title"><span className="dot" style={{ background: c.fill, borderColor: c.ring }} />{team.name} dugout</div>
      <div className="dugout-boxes">
        {BOXES.map((b) => {
          const list = state.pieces.filter((p) => p.side === side && p.dugout === b.box);
          return (
            <div key={b.box} className={`dbox ${b.box}`}>
              <div className="dbox-label">{b.box === 'cas' ? <IconSkull size={13} /> : b.box === 'ko' ? <IconFlag size={13} /> : <IconUsers size={13} />} {b.label}</div>
              <div className="dbox-pieces">
                {list.length === 0 && <span className="muted">—</span>}
                {list.map((p) => {
                  const pl = playerOf(p);
                  const isSel = sel?.kind === 'piece' && sel.id === p.id;
                  return (
                    <button key={p.id} className={`mini-piece${isSel ? ' selected' : ''}`} style={{ '--fill': c.fill, '--ring': c.ring } as CSSProperties}
                      data-lvl={levelTier(pl?.advancements.length ?? 0) || undefined}
                      title={pl ? `#${pl.number} ${pl.name}${pl.advancements.length ? ` (${pl.advancements.length} level-up${pl.advancements.length > 1 ? 's' : ''})` : ''}` : 'Unassigned'} onClick={() => setSel(isSel ? null : { kind: 'piece', id: p.id })}>
                      {pl ? pl.number : '?'}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DiceTray({ state, canAct, act, me, reroll, waiting }: { state: BoardResp['state']; canAct: boolean; act: Act; me: Side | null; reroll?: ReactNode; waiting?: boolean }) {
  const last = [...state.log].reverse().find((l) => l.dice);
  const [kegs, setKegs] = useState(0);
  const kod = state.pieces.filter((p) => p.dugout === 'ko').length;
  return (
    <section className="panel dark dice-tray">
      <h2><IconDice size={18} /> Dice</h2>
      {last && (
        <div className="last-roll">
          <div className="lr-who">{last.who} · {last.dice!.kind === 'block' ? 'Block dice' : DICE_LABEL[last.dice!.kind]}</div>
          <div className="lr-dice">
            {last.dice!.results.map((r, i) => (
              <span key={i} className={`die${last.dice!.kind === 'block' ? ` block b${BLOCK_FACES.indexOf(r as typeof BLOCK_FACES[number])}` : ''}${r.startsWith('=') ? ' sum' : ''}`}>{r}</span>
            ))}
          </div>
        </div>
      )}
      {reroll}
      {canAct ? (
        <div className="dice-buttons">
          {DICE.map((d) => <button key={d.label} className="small" title={d.key ? `Shortcut: ${d.key}` : undefined} onClick={() => act({ type: 'roll', kind: d.kind, count: d.count })}>{d.label}{d.key && <> {kbd(d.key)}</>}</button>)}
        </div>
      ) : <p className="muted" style={{ margin: 0 }}>{waiting ? 'The dice unlock once both coaches press Start the match.' : 'Coaches roll here; results appear for both of you.'}</p>}
      {(state.weather || state.kickoff) && (
        <div className="game-rolls-now">
          {state.weather && <div><b>Weather:</b> {state.weather.name}</div>}
          {state.kickoff && <div><b>Kick-off:</b> {state.kickoff.name} <span className="muted">({state.kickoff.roll})</span><div className="muted gr-effect">{state.kickoff.effect.replace(' (done for you below)', '')}</div></div>}
        </div>
      )}
      {canAct && (
        <div className="game-rolls">
          <div className="dice-buttons game-buttons">
            <button className="small" title="2D6 on the weather table (before the game)" onClick={() => act({ type: 'weather' })}>Weather</button>
            <button className="small" title="Checks both set-ups, then rolls 2D6 on the kick-off table" onClick={() => act({ type: 'kickoff' })}>Kick-off</button>
            <button className="small" disabled={!kod} title="After a touchdown or half-time: D6 for every player in a KO'd box, 4+ returns to Reserves" onClick={() => act({ type: 'ko_recovery', bonus: kegs && me ? { [me]: kegs } : undefined })}>KO recovery{kod ? ` (${kod})` : ''}</button>
          </div>
          {kod > 0 && (
            <label className="rolls-mod gr-kegs">Your team's bonus (Kegs, Bugman)
              <select value={kegs} onChange={(e) => setKegs(Number(e.target.value))}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n ? `+${n}` : 'none'}</option>)}</select>
            </label>
          )}
        </div>
      )}
    </section>
  );
}

function BoardLog({ state, canAct, act, teams }: { state: BoardResp['state']; canAct: boolean; act: (a: BoardAction) => Promise<boolean>; teams: Record<Side, Team> }) {
  const [text, setText] = useState('');
  const list = [...state.log].reverse().slice(0, 60);
  return (
    <section className="panel board-log">
      <h2>Match log</h2>
      {canAct && (
        <form className="row" style={{ flexWrap: 'nowrap', marginBottom: '0.5rem' }} onSubmit={async (e) => { e.preventDefault(); if (await act({ type: 'note', text })) setText(''); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something to your opponent…" maxLength={300} aria-label="Message" style={{ minWidth: 0 }} />
          <button className="small" disabled={!text.trim()}>Send</button>
        </form>
      )}
      {list.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing yet. Assign your players and kick off.</p> : (
        <ul className="log-list">
          {list.map((l) => (
            <li key={l.n} className={l.side ?? ''}>
              <b>{l.who}</b>{l.side ? <span className="muted"> ({teams[l.side].name})</span> : null}{l.text.startsWith(':') ? '' : ' '}{l.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- star player points

const awardLabel = (kind: string) => AWARDS.find((a) => a.kind === kind)!.label;

function EventList({ state, side, playerId, act, canRemove }: {
  state: BoardResp['state']; side: Side; playerId: string; act: (a: BoardAction) => Promise<boolean>; canRemove: boolean;
}) {
  const list = state.events.filter((e) => e.side === side && e.playerId === playerId);
  if (!list.length) return null;
  return (
    <ul className="event-list">
      {list.map((e) => (
        <li key={e.id}>
          {awardLabel(e.kind)} <span className="muted">· half {e.half}, turn {e.turn}</span>{e.pending && <span className="event-pending">awaiting confirmation</span>}
          {canRemove && <button className="tiny ghost" aria-label={`Remove ${awardLabel(e.kind)}`} onClick={() => act({ type: 'unaward', eventId: e.id })}>✕</button>}
        </li>
      ))}
    </ul>
  );
}

/** Everything credited on the pitch, ready for the match report. */
function SppPanel({ state, teams, sides, act, spp, practice }: {
  state: BoardResp['state']; teams: Record<Side, Team>; sides: Side[]; act: Act; spp: Record<string, number>; practice: boolean;
}) {
  if (!state.events.length && !sides.length) return null;
  return (
    <section className="panel spp-panel">
      <h2><IconStar size={18} /> Star Player Points</h2>
      {!state.events.length ? (
        <p className="muted" style={{ margin: 0 }}>Right-click a player (or select them) to credit a touchdown, casualty, completion or interception.{practice ? '' : ' The other coach confirms each one on the pitch, and they fill in the match report for you.'}</p>
      ) : (['home', 'away'] as const).map((side) => {
        const list = state.events.filter((e) => e.side === side);
        if (!list.length) return null;
        const team = teams[side];
        const total = list.filter((e) => !e.pending).reduce((n, e) => n + (spp[AWARDS.find((a) => a.kind === e.kind)!.spp] ?? 0), 0);
        return (
          <div key={side} className="spp-side">
            <div className="spp-team">{team.name} <span className="muted">· {total} SPP</span></div>
            <ul className="event-list">
              {list.map((e) => {
                const pl = team.players.find((p) => p.id === e.playerId);
                return (
                  <li key={e.id}>
                    <b>{pl ? `#${pl.number} ${pl.name}` : 'A player'}</b> {awardLabel(e.kind)}{e.pending && <span className="event-pending">awaiting confirmation</span>}
                    {sides.includes(side) && <button className="tiny ghost" aria-label={`Remove ${awardLabel(e.kind)}`} onClick={() => act({ type: 'unaward', eventId: e.id }, side)}>✕</button>}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/** Right-click menu on a player. */
function PieceMenu({ menu, piece, player, team, state, canAct, as, own, spp, act, close, measure, profiles, me, playerOf }: {
  menu: NonNullable<Menu>; piece: Piece; player: Player | null; team: Team; state: BoardResp['state']; canAct: boolean;
  /** The side to act as for this piece (null: hands off). */
  as: Side | null; own: boolean; spp: Record<string, number>; act: Act; close: () => void; measure: () => void;
  profiles: Profiles; me: Side | null; playerOf: (p: Piece) => Player | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<CSSProperties>({ left: menu.x, top: menu.y });
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    const vw = window.innerWidth; const vh = window.innerHeight;
    if (!menu.touch) {
      setAt({ left: Math.max(4, Math.min(menu.x, vw - r.width - 4)), top: Math.max(4, Math.min(menu.y, vh - r.height - 4)) });
      return;
    }
    // by touch, never under the finger: in the half of the screen the finger is not in, scrolling if it is long
    const room = vh / 2 - 24;
    const h = Math.min(r.height, room);
    const left = Math.max(6, Math.min(menu.x - r.width / 2, vw - r.width - 6));
    setAt({ left, maxHeight: room, top: menu.y < vh / 2 ? vh - h - 10 : 10 });
  }, [menu.x, menu.y, menu.touch]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [close]);
  const run = async (a: BoardAction) => { close(); await act(a, as); };
  const onPitch = piece.dugout === null;
  // a long press opens the menu while the finger is still down: the tap and the browser's own
  // long-press event that follow land on the backdrop and must not close it again
  const opened = useRef(Date.now());
  const early = () => !!menu.touch && Date.now() - opened.current < 700;
  const dismiss = (e: ReactMouseEvent) => { e.preventDefault(); if (!early()) close(); };
  return (
    <div className="menu-backdrop" onClick={dismiss} onContextMenu={dismiss}>
      <div ref={ref} className={`piece-menu${menu.touch ? ' touch' : ''}`} role="menu" style={at} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}
        onClickCapture={(e) => { if (early()) { e.stopPropagation(); e.preventDefault(); } }}>
        <div className="pm-head">{player ? `#${player.number} ${player.name}` : 'Unassigned circle'} <span className="muted">· {team.name}</span></div>
        {own && player && (
          <>
            <div className="pm-label">Star Player Points</div>
            {AWARDS.map((a) => (
              <button key={a.kind} role="menuitem" onClick={() => run({ type: 'award', pieceId: piece.id, kind: a.kind })}>
                <span>{a.label}{a.kind === 'td' && <> {kbd('T')}</>}</span><span className="pm-spp">+{spp[a.spp] ?? 0} SPP</span>
              </button>
            ))}
          </>
        )}
        {own && onPitch && (
          <>
            <div className="pm-label">This turn</div>
            <button role="menuitem" onClick={() => run({ type: 'moved', pieceId: piece.id, moved: !piece.moved })}>{piece.moved ? 'Unlock (not moved)' : 'Mark as moved'}{kbd('M')}</button>
          </>
        )}
        {as && onPitch && (
          <>
            <div className="pm-label">{own ? 'Status' : 'Block result'}</div>
            {(['standing', 'prone', 'stunned'] as const).filter((st) => st !== piece.status).map((st) => (
              <button key={st} role="menuitem" onClick={() => run({ type: 'status', pieceId: piece.id, status: st })}>{st === 'standing' ? 'Stand up' : st === 'prone' ? 'Knock down (Prone)' : 'Stunned'}{kbd(st === 'standing' ? 'U' : st === 'prone' ? 'P' : 'S')}</button>
            ))}
            {BOXES.map((b) => <button key={b.box} role="menuitem" onClick={() => run({ type: 'dugout', pieceId: piece.id, box: b.box })}>To {b.label}{b.box === 'ko' ? kbd('K') : b.box === 'cas' ? kbd('C') : null}</button>)}
          </>
        )}
        {canAct && onPitch && player && (() => {
          const prof = profiles[profileKey(piece)];
          if (!prof) return null;
          const tests = own ? testsFor(piece, prof, state, profiles) : [];
          const blocks = blockOptions(piece, state, profiles, me, { attacker: 0, defender: 0, blitz: false });
          const fouls = foulOptions(piece, state, profiles, me);
          const name = (p: Piece) => { const pl = playerOf(p); return pl ? `#${pl.number} ${pl.name}` : 'Unassigned'; };
          return (
            <>
              <div className="pm-label">Rolls</div>
              {tests.map((t) => (
                <button key={t.kind} role="menuitem" title={[...t.plan.mods, ...(t.plan.notes ?? [])].join('; ') || undefined} onClick={() => run({ type: 'test', pieceId: piece.id, kind: t.kind })}>
                  <span>{TEST_LABEL[t.kind]}{t.kind === 'dodge' && <> {kbd('O')}</>}</span><span className="pm-spp">{t.plan.need}+</span>
                </button>
              ))}
              {blocks.map((b) => (
                <button key={b.attacker.id + b.defender.id} role="menuitem" onClick={() => { close(); void act({ type: 'block', pieceId: b.attacker.id, targetId: b.defender.id }, me); }}>
                  <span>{b.attacker.id === piece.id ? `Block ${name(b.defender)}` : `Block with ${name(b.attacker)}`}</span><span className="pm-spp">{b.plan.dice} {b.plan.dice > 1 ? 'dice' : 'die'}{b.plan.chooser === 'defender' ? ' (they pick)' : ''}{b.plan.dauntless ? ', Dauntless' : ''}</span>
                </button>
              ))}
              {fouls.map((f) => (
                <button key={f.fouler.id + f.victim.id} role="menuitem" onClick={() => { close(); void act({ type: 'foul', pieceId: f.fouler.id, targetId: f.victim.id }, me); }}>
                  <span>{f.fouler.id === piece.id ? `Foul ${name(f.victim)}` : `Fouled by ${name(f.fouler)}`}</span><span className="pm-spp">armour {f.plan.mod > 0 ? `+${f.plan.mod}` : f.plan.mod < 0 ? `−${-f.plan.mod}` : '±0'}</span>
                </button>
              ))}
              <button role="menuitem" onClick={() => { close(); void act({ type: 'armour', pieceId: piece.id }, as ?? me); }}>
                <span>Armour roll {kbd('A')}</span><span className="pm-spp">AV {prof.av}+</span>
              </button>
            </>
          );
        })()}
        {canAct && onPitch && (
          <>
            <div className="pm-label">Ball</div>
            {state.carrier !== piece.id && <button role="menuitem" onClick={() => run({ type: 'carry', pieceId: piece.id })}>Give the ball{kbd('G')}</button>}
            <button role="menuitem" onClick={() => { close(); measure(); }}>Measure a pass from here{kbd('L')}</button>
          </>
        )}
        {!canAct && <div className="pm-label">You are watching.</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- tools

const fmtClock = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const CLOCK_CHOICES = [0, 60, 120, 180, 240, 300, 360];

function TurnClock({ state, canAct, act, skew }: { state: BoardResp['state']; canAct: boolean; act: Act; skew: number }) {
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const { seconds, force, startedAt } = state.timer;
  const elapsed = startedAt ? Date.now() + skew - Date.parse(startedAt) : 0;
  const left = seconds * 1000 - elapsed;
  const shown = !startedAt ? (seconds ? fmtClock(seconds * 1000) : '0:00') : seconds ? fmtClock(left) : fmtClock(elapsed);
  const state_ = !startedAt ? 'idle' : seconds && left <= 0 ? 'over' : seconds && left <= 30_000 ? 'low' : 'run';
  return (
    <div className="turn-clock">
      <span className={`tc-time ${state_}`} role="timer" aria-label="Turn clock">{shown}</span>
      <span className="tc-note muted">
        {!startedAt ? 'starts at the next turn' : state_ === 'over' ? (force ? 'time up' : "time's up (not enforced)") : seconds ? (force ? 'ends the turn at 0' : 'reminder only') : 'this turn so far'}
      </span>
      {canAct && (
        <>
          <button className="tiny ghost" onClick={() => act({ type: 'timer_start' })} title="Restart the clock for this turn">{startedAt ? 'Restart' : 'Start'}</button>
          <button className="tiny ghost" aria-expanded={open} onClick={() => setOpen(!open)}>Clock</button>
        </>
      )}
      {open && canAct && (
        <div className="tc-settings">
          <label>Time per turn
            <select value={seconds} onChange={(e) => act({ type: 'timer', seconds: Number(e.target.value), force })}>
              {CLOCK_CHOICES.map((c) => <option key={c} value={c}>{c ? `${c / 60} min` : 'No limit (count up)'}</option>)}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={force} disabled={!seconds} onChange={(e) => act({ type: 'timer', seconds, force: e.target.checked })} />
            Running out ends the turn
          </label>
        </div>
      )}
    </div>
  );
}

function PitchTools({ state, canAct, act, showZones, setShowZones, ruler, setRuler, onHelp }: {
  state: BoardResp['state']; canAct: boolean; act: Act; showZones: boolean; setShowZones: (v: boolean) => void;
  ruler: { from: Square | null } | null; setRuler: (r: { from: Square | null } | null) => void; onHelp?: () => void;
}) {
  const loose = !!state.ball && !state.carrier;
  const edge = loose && (state.ball!.x === 0 || state.ball!.y === 0 || state.ball!.x === state.length - 1 || state.ball!.y === state.width - 1);
  return (
    <div className="pitch-tools">
      <div className="btn-row">
        <button className={`small${showZones ? ' primary' : ' ghost'}`} aria-pressed={showZones} title="Tackle zones (Z)" onClick={() => setShowZones(!showZones)}>Tackle zones {kbd('Z')}</button>
        {canAct && <button className={`small${ruler ? ' primary' : ' ghost'}`} aria-pressed={!!ruler} title="Range ruler (L)" onClick={() => setRuler(ruler ? null : { from: null })}>Range ruler {kbd('L')}</button>}
        {canAct && state.ruler && !ruler && <button className="small ghost" onClick={() => act({ type: 'ruler_clear' })}>Clear ruler</button>}
        {onHelp && <button className="small ghost" title="Keyboard shortcuts (?)" onClick={onHelp}>Shortcuts {kbd('?')}</button>}
      </div>
      {canAct && loose && (
        <div className="btn-row">
          <span className="muted pt-label"><SpikedBall size={14} /> Loose ball:</span>
          <button className="small" onClick={() => act({ type: 'scatter', mode: 'bounce' })} title="D8, one square (a bounce). Shortcut: B">Bounce {kbd('B')}</button>
          <button className="small" onClick={() => act({ type: 'scatter', mode: 'scatter' })} title="D8 three times, one square each (an inaccurate pass)">Scatter ×3</button>
          <button className="small" onClick={() => act({ type: 'scatter', mode: 'deviate' })} title="D8 direction, D6 squares (a kick-off, or a wildly inaccurate pass)">Deviate</button>
          {edge && <button className="small" onClick={() => act({ type: 'throw_in' })} title="Throw-in template: D6 direction, 2D6 squares">Throw-in</button>}
        </div>
      )}
      {ruler && (
        <p className="tool-hint">{ruler.from ? 'Now click the target square. The ruler shows the range and who could interfere.' : 'Click the thrower, or the square to measure from.'}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- rules-aware rolls

/** The tests a player on the pitch might take now, with their target numbers. */
function testsFor(piece: Piece, prof: PitchProfile, state: BoardResp['state'], profiles: Profiles, extra = 0, breakTackle = false, source?: CatchSource, accurate = true): { kind: TestKind; plan: ReturnType<typeof planTest> }[] {
  if (piece.x == null || piece.y == null) return [];
  const at = { x: piece.x, y: piece.y };
  const from = piece.from ?? undefined;
  const jumped = from && Math.max(Math.abs(from.x - at.x), Math.abs(from.y - at.y)) === 2;
  // Secure the Ball: the ball loose in the player's square and no Standing, non-Distracted opponent within 2 squares
  const loose = !state.carrier && state.ball && state.ball.x === at.x && state.ball.y === at.y;
  const secure = loose && !state.pieces.some((o) => o.side !== piece.side && hasZone(o) && Math.max(Math.abs(o.x! - at.x), Math.abs(o.y! - at.y)) <= 2);
  // an interception: an opponent with a tackle zone while a pass is measured
  const intercept = state.ruler && state.ruler.side !== piece.side && hasZone(piece);
  const kinds: TestKind[] = piece.status === 'standing'
    ? ['dodge', ...(jumped ? [has(prof, 'Leap') ? 'leap' as const : 'jump' as const] : []), 'rush', 'pickup', 'catch', ...(secure ? ['secure' as const] : []), ...(intercept ? ['intercept' as const] : [])]
    : prof.ma < 3 ? ['standup'] : [];
  const ctx = { pieces: state.pieces, side: piece.side, at, weather: state.weather?.name, extra, from, profiles, breakTackle, source, accurate };
  const out = kinds.map((kind) => ({ kind, plan: planTest(kind, prof, ctx) }));
  const r = state.ruler;
  if (piece.status === 'standing' && r && r.from.x === piece.x && r.from.y === piece.y) {
    const band = PASS_BANDS[passRange(r.from, r.to).band];
    if (band.modifier != null) out.push({ kind: 'pass', plan: planTest('pass', prof, { ...ctx, band: { label: band.label, modifier: band.modifier } }) });
  }
  return out;
}

const near = (a: Piece, b: Piece) => a.x != null && b.x != null && Math.max(Math.abs(a.x - b.x), Math.abs(a.y! - b.y!)) === 1;

/** Blocks this piece could be part of: blocking a neighbour (its own team's turn) or being blocked. */
function blockOptions(piece: Piece, state: BoardResp['state'], profiles: Profiles, me: Side | null, extra: { attacker: number; defender: number; blitz: boolean }) {
  if (!me || me !== state.active || piece.dugout !== null || piece.status !== 'standing' || piece.x == null) return [];
  const next = state.pieces.filter((p) => p.side !== piece.side && p.dugout === null && p.status === 'standing' && near(p, piece));
  return next.map((other) => {
    const [attacker, defender] = piece.side === me ? [piece, other] : [other, piece];
    return { attacker, defender, plan: planBlock(state.pieces, attacker, defender, profiles, extra) };
  }).filter((b) => b.attacker.side === me);
}

/** Fouls this piece could be part of: fouling a Prone or Stunned neighbour, or being fouled. */
function foulOptions(piece: Piece, state: BoardResp['state'], profiles: Profiles, me: Side | null) {
  if (!me || me !== state.active || piece.dugout !== null || piece.x == null) return [];
  const pairs = piece.side === me
    ? (piece.status === 'standing' ? state.pieces.filter((p) => p.side !== me && p.dugout === null && p.status !== 'standing' && near(p, piece)).map((v) => [piece, v] as const) : [])
    : (piece.status !== 'standing' ? state.pieces.filter((p) => p.side === me && p.dugout === null && p.status === 'standing' && near(p, piece)).map((f) => [f, piece] as const) : []);
  return pairs.map(([fouler, victim]) => ({ fouler, victim, plan: planFoul(state.pieces, fouler, victim, profiles) }));
}

const signed = (n: number) => (n > 0 ? `+${n}` : n === 0 ? 'none' : `−${-n}`);
const MODS = [-3, -2, -1, 0, 1, 2, 3];

function PlayerRolls({ piece, state, profiles, canAct, me, mine, act, labelOf, measure }: {
  piece: Piece; state: BoardResp['state']; profiles: Profiles; canAct: boolean; me: Side | null; mine: boolean; act: Act;
  labelOf: (p: Piece) => string; measure: () => void;
}) {
  const [extra, setExtra] = useState(0);
  const [breakTackle, setBreakTackle] = useState(false);
  const [blk, setBlk] = useState({ attacker: 0, defender: 0, blitz: false });
  const [armourMod, setArmourMod] = useState(0);
  const [source, setSource] = useState<CatchSource>('pass');
  const [accurate, setAccurate] = useState(true);
  const [declared, setDeclared] = useState(false);
  const [lashAt, setLashAt] = useState('');
  const [chainsaw, setChainsaw] = useState(false);
  // Mighty Blow and Claws start ticked for the target of the last block when the blocker has them; a coach can change that
  const lb = state.lastBlock;
  const hitter = lb && lb.defender === piece.id ? lb.attacker : null;
  const hitterProf = hitter ? (() => { const h = state.pieces.find((x) => x.id === hitter); return h?.playerId ? profiles[profileKey(h)] : undefined; })() : undefined;
  const ticksKey = `${piece.id}|${lb ? `${lb.attacker}-${lb.defender}` : ''}`;
  const [ticks, setTicks] = useState<{ key: string; mighty: boolean; claws: boolean } | null>(null);
  const mighty = ticks?.key === ticksKey ? ticks.mighty : has(hitterProf, 'Mighty Blow');
  const claws = ticks?.key === ticksKey ? ticks.claws : has(hitterProf, 'Claws');
  const setTick = (k: 'mighty' | 'claws', v: boolean) => setTicks({ key: ticksKey, mighty, claws, [k]: v });
  if (!canAct) return null;
  const prof = piece.playerId ? profiles[profileKey(piece)] : undefined;
  const own: Side | null = mine ? piece.side : me;
  if (piece.dugout === 'ko' || piece.dugout === 'cas') {
    if (!mine) return null;
    if (piece.apothecary) {
      const { first, second } = piece.apothecary;
      return (
        <div className="rolls apo-pick" role="group" aria-label="Apothecary: choose a result">
          <label>Apothecary: keep which result?</label>
          <div className="btn-row">
            <button className="small" onClick={() => act({ type: 'apothecary_pick', pieceId: piece.id, pick: 'first' }, own)}>{first.label}</button>
            <button className="small" onClick={() => act({ type: 'apothecary_pick', pieceId: piece.id, pick: 'second' }, own)}>{second.label}</button>
          </div>
        </div>
      );
    }
    const left = state.apothecaries[piece.side];
    return (
      <div className="rolls">
        <button className="small" disabled={left < 1} onClick={() => act({ type: 'apothecary', pieceId: piece.id }, own)}>
          Use the Apothecary <span className="muted">({left} left)</span>
        </button>
        {piece.dugout === 'ko' && <p className="muted rolls-help">A Knocked-out player comes back Stunned where they fell.</p>}
      </div>
    );
  }
  if (piece.dugout !== null || !prof) return null;
  const tests = mine ? testsFor(piece, prof, state, profiles, extra, breakTackle, source, accurate) : [];
  const blocks = blockOptions(piece, state, profiles, me, blk);
  const fouls = foulOptions(piece, state, profiles, me);
  const passReady = tests.some((t) => t.kind === 'pass');
  const dodge = tests.find((t) => t.kind === 'dodge');
  const moveFirst = dodge?.plan.notes?.some((n) => n.startsWith('move the player')) && state.pieces.some((o) => o.side !== piece.side && o.dugout === null && o.status === 'standing' && near(o, piece));
  const blockTitle = (b: (typeof blocks)[number]) => [`ST ${b.plan.attackerSt} against ${b.plan.defenderSt}, assists included`, ...b.plan.notes].join('; ');
  const blocker = blocks.find((b) => b.attacker.id === piece.id) ? piece : blocks[0]?.attacker;
  const traits = activationTraits(prof);
  const mates = state.pieces.filter((m) => m.side === piece.side && m.id !== piece.id && m.dugout === null && m.status === 'standing' && near(m, piece));
  // special actions on the player's own turn, against a Standing opponent next to them
  const specials = mine && me === state.active && piece.status === 'standing' && !piece.distracted
    ? specialsFor(prof).flatMap((kind) => state.pieces.filter((o) => o.side !== piece.side && o.dugout === null && o.status === 'standing' && near(o, piece)).map((target) => ({ kind, target })))
    : [];
  const fouler = fouls.find((f) => f.fouler.id === piece.id)?.fouler ?? fouls[0]?.fouler;
  const foulerProf = fouler?.playerId ? profiles[profileKey(fouler)] : undefined;
  const sentOff = mine && state.log.slice(-6).some((l) => l.text.includes(`the referee sends ${labelOf(piece)} off`));
  const blockerProf = blocker?.playerId ? profiles[profileKey(blocker)] : undefined;
  return (
    <div className="rolls">
      <label>Rolls</label>
      {tests.length > 0 && (
        <>
          <div className="btn-row">
            {tests.map((t) => (
              <button key={t.kind} className="small" title={[...t.plan.mods, ...(t.plan.notes ?? []), t.plan.reroll ? `Skill re-roll: ${t.plan.reroll}` : ''].filter(Boolean).join('; ') || 'No modifiers'}
                onClick={() => act({
                  type: 'test', pieceId: piece.id, kind: t.kind, extra, breakTackle: t.kind === 'dodge' ? breakTackle : undefined,
                  source: t.kind === 'catch' ? source : undefined, accurate: t.kind === 'intercept' ? accurate : undefined,
                }, own)}>
                {TEST_LABEL[t.kind]} <b>{t.plan.need}+</b>
              </button>
            ))}
            {!passReady && piece.status === 'standing' && <button className="small ghost" onClick={measure} title="Pick the target square to roll a pass">Measure a pass</button>}
          </div>
          {moveFirst && <p className="muted rolls-help">Dodging? Move the player one square first, then roll: the dodge counts the square moved into, and the square left for Tackle and Prehensile Tail.</p>}
          <div className="row rolls-opts">
            <label className="rolls-mod">Other modifiers
              <select value={extra} onChange={(e) => setExtra(Number(e.target.value))}>
                {MODS.map((n) => <option key={n} value={n}>{signed(n)}</option>)}
              </select>
            </label>
            {has(prof, 'Break Tackle') && <label className="check"><input type="checkbox" checked={breakTackle} onChange={(e) => setBreakTackle(e.target.checked)} /> Use Break Tackle</label>}
            <label className="rolls-mod" title="A bounce or a throw-in is −1 to catch; Diving Catch is +1 in a pass's target square">Catching
              <select value={source} onChange={(e) => setSource(e.target.value as CatchSource)}>
                {(Object.keys(CATCH_SOURCE_LABEL) as CatchSource[]).map((k) => <option key={k} value={k}>{CATCH_SOURCE_LABEL[k]}</option>)}
              </select>
            </label>
            {tests.some((t) => t.kind === 'intercept') && (
              <label className="rolls-mod" title="Intercepting an Accurate pass is −3, an Inaccurate one −2">The pass is
                <select value={accurate ? 'a' : 'i'} onChange={(e) => setAccurate(e.target.value === 'a')}><option value="a">Accurate</option><option value="i">Inaccurate</option></select>
              </label>
            )}
          </div>
        </>
      )}
      {mine && traits.length > 0 && piece.status !== 'stunned' && (
        <div className="rolls-activation" role="group" aria-label="Activation roll">
          <div className="btn-row">
            {traits.map((t) => {
              const plan = activationPlan(t, state.pieces, piece, profiles, declared);
              return (
                <button key={t} className="small" title={`Roll when the player is activated, after declaring the action${plan.why ? `; ${plan.why}` : ''}`}
                  onClick={() => act({ type: 'activation', pieceId: piece.id, trait: t, blockDeclared: declared, targetId: lashAt || undefined }, own)}>
                  {t} <b>{Math.max(2, plan.need - plan.bonus)}+</b>
                </button>
              );
            })}
          </div>
          <div className="row rolls-opts">
            {traits.some((t) => t === 'Unchannelled Fury' || t === 'Animal Savagery') && (
              <label className="check"><input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} /> Block or Blitz declared (+2)</label>
            )}
            {traits.includes('Animal Savagery') && mates.length > 1 && (
              <label className="rolls-mod">On a fail, lash out at
                <select value={lashAt} onChange={(e) => setLashAt(e.target.value)}>{mates.map((m) => <option key={m.id} value={m.id}>{labelOf(m)}</option>)}</select>
              </label>
            )}
          </div>
        </div>
      )}
      {specials.length > 0 && (
        <div className="btn-row rolls-special">
          {specials.map(({ kind, target }) => (
            <button key={kind + target.id} className="small" onClick={() => act({ type: 'special', pieceId: piece.id, targetId: target.id, kind }, own)}
              title={SPECIAL_HELP[kind]}>
              {SPECIAL_LABEL[kind]}: {labelOf(target)}
            </button>
          ))}
        </div>
      )}
      {blocks.length > 0 && (
        <>
          <div className="btn-row">
            {blocks.map((b) => (
              <button key={b.attacker.id + b.defender.id} className="small" title={blockTitle(b)}
                onClick={() => act({ type: 'block', pieceId: b.attacker.id, targetId: b.defender.id, blitz: blk.blitz, extra: { attacker: blk.attacker, defender: blk.defender } }, me)}>
                {b.attacker.id === piece.id ? `${blk.blitz ? 'Blitz' : 'Block'} ${labelOf(b.defender)}` : `${blk.blitz ? 'Blitzed' : 'Blocked'} by ${labelOf(b.attacker)}`}: <b>{b.plan.dice} {b.plan.dice > 1 ? 'dice' : 'die'}</b>{b.plan.dice > 1 && b.plan.chooser === 'defender' ? ', they pick' : ''}
                {b.plan.dauntless ? <span className="muted"> · Dauntless roll first</span> : null}
                {b.plan.foulAppearance ? <span className="muted"> · Foul Appearance 2+</span> : null}
              </button>
            ))}
          </div>
          <div className="row rolls-opts" role="group" aria-label="Block options">
            <label className="check" title={has(blockerProf, 'Horns') ? 'Horns: +1 ST on a Blitz' : 'A block as part of a Blitz'}><input type="checkbox" checked={blk.blitz} onChange={(e) => setBlk({ ...blk, blitz: e.target.checked })} /> Blitz{has(blockerProf, 'Horns') ? ' (Horns +1)' : ''}</label>
            <label className="rolls-mod" title="E.g. −2 for Multiple Block">Blocker ST
              <select value={blk.attacker} onChange={(e) => setBlk({ ...blk, attacker: Number(e.target.value) })}>{MODS.map((n) => <option key={n} value={n}>{signed(n)}</option>)}</select>
            </label>
            <label className="rolls-mod">Target ST
              <select value={blk.defender} onChange={(e) => setBlk({ ...blk, defender: Number(e.target.value) })}>{MODS.map((n) => <option key={n} value={n}>{signed(n)}</option>)}</select>
            </label>
          </div>
        </>
      )}
      {fouls.length > 0 && (
        <div className="btn-row">
          {fouls.map((f) => (
            <button key={f.fouler.id + f.victim.id} className="small" title={`Armour ${signed(f.plan.mod)} from ${f.plan.offensive.length} offensive and ${f.plan.defensive.length} defensive assists${f.plan.dirtyPlayer ? '; Dirty Player +1' : ''}. A double on either roll gets the fouler sent off${f.plan.sneakyGit ? ' (Sneaky Git: not for an armour double that does not break)' : ''}.`}
              onClick={() => act({ type: 'foul', pieceId: f.fouler.id, targetId: f.victim.id, chainsaw: chainsaw && has(profiles[profileKey(f.fouler)], 'Chainsaw') }, me)}>
              {f.fouler.id === piece.id ? `Foul ${labelOf(f.victim)}` : `Fouled by ${labelOf(f.fouler)}`}: <b>armour {signed(f.plan.mod) === 'none' ? '±0' : signed(f.plan.mod)}</b>
            </button>
          ))}
          {has(foulerProf, 'Chainsaw') && <label className="check" title="+3 to the Armour roll, after a kick-back roll (a 1 knocks the fouler down)"><input type="checkbox" checked={chainsaw} onChange={(e) => setChainsaw(e.target.checked)} /> Use the chainsaw (+3)</label>}
        </div>
      )}
      {sentOff && (
        <div className="btn-row">
          <button className="small" onClick={() => act({ type: 'argue', pieceId: piece.id }, own)} title="D6 on the Argue the Call table for this ruleset">Argue the Call</button>
        </div>
      )}
      <div className="btn-row rolls-armour">
        <button className="small" onClick={() => act({ type: 'armour', pieceId: piece.id, plusOne: mighty, claws, mod: armourMod }, own ?? me)} title="2D6 against Armour, then injury and casualty if it breaks">
          Armour roll <b>AV {prof.av}+</b>
        </button>
        <label className="check" title="Mighty Blow, Arm Bar or any other +1 to armour or injury"><input type="checkbox" checked={mighty} onChange={(e) => setTick('mighty', e.target.checked)} /> Mighty Blow (+1)</label>
        <label className="check"><input type="checkbox" checked={claws} onChange={(e) => setTick('claws', e.target.checked)} /> Claws</label>
        <label className="rolls-mod">Armour modifier
          <select value={armourMod} onChange={(e) => setArmourMod(Number(e.target.value))}>{MODS.map((n) => <option key={n} value={n}>{signed(n)}</option>)}</select>
        </label>
      </div>
      <div className="row rolls-opts rolls-cond" role="group" aria-label="Conditions">
        <label className="check" title="No tackle zone: does not mark or assist, and fails any catch. Ends when the player is next activated or at the next kick-off.">
          <input type="checkbox" checked={!!piece.distracted} onChange={(e) => act({ type: 'condition', pieceId: piece.id, condition: 'distracted', on: e.target.checked }, own ?? me)} /> Distracted
        </label>
        {(piece.rooted || has(prof, 'Take Root')) && (
          <label className="check" title="Cannot move or be pushed until Knocked Down, Placed Prone or the drive ends">
            <input type="checkbox" checked={!!piece.rooted} onChange={(e) => act({ type: 'condition', pieceId: piece.id, condition: 'rooted', on: e.target.checked }, own ?? me)} /> Rooted
          </label>
        )}
      </div>
    </div>
  );
}

const SPECIAL_HELP: Record<string, string> = {
  stab: 'An unmodified Armour roll against them; an Injury roll if it breaks',
  chainsaw: 'D6: 2+ an Armour roll +3 against them; a 1 is kick-back and knocks your player down',
  vomit: 'D6: 2+ an unmodified Armour roll against them; a 1 is an unmodified Armour roll against your player',
  fire: 'D6 (−1 against ST 5+): 1 your player is Knocked Down, 2–3 nothing, 4+ they are Placed Prone, a natural 6 Knocked Down',
  gaze: 'D6: 3+ makes them Distracted (no tackle zone)',
};

/** After a block roll: one button per result rolled, for the coach who chooses (Wrestle and Juggernaut as their own choices). */
function BlockResultOffer({ state, profiles, sides, act }: { state: BoardResp['state']; profiles: Profiles; sides: Side[]; act: Act }) {
  const last = state.lastRoll;
  const lb = state.lastBlock;
  if (!last || last.kind !== 'block' || !lb || last.pieceId !== lb.attacker || last.targetId !== lb.defender || !sides.includes(last.chooser) || state.push) return null;
  const a = state.pieces.find((p) => p.id === lb.attacker);
  const t = state.pieces.find((p) => p.id === lb.defender);
  if (!a || !t) return null;
  const pa = a.playerId ? profiles[profileKey(a)] : undefined;
  const pt = t.playerId ? profiles[profileKey(t)] : undefined;
  const faces = [...new Set(last.results)] as BlockFace[];
  const jugg = last.blitz && has(pa, 'Juggernaut');
  const opts: { label: string; action: BoardAction; title?: string }[] = [];
  for (const f of faces) {
    if (f === 'Both Down') {
      opts.push({ label: 'Both Down', action: { type: 'block_result', face: f }, title: 'Both players are Knocked Down, unless they have Block' });
      if (has(pa, 'Wrestle') || (has(pt, 'Wrestle') && !jugg)) opts.push({ label: 'Both Down: Wrestle', action: { type: 'block_result', face: f, wrestle: true }, title: 'Both players are Placed Prone, no Armour rolls' });
      if (jugg) opts.push({ label: 'Both Down as a Push (Juggernaut)', action: { type: 'block_result', face: f, juggernaut: true } });
    } else opts.push({ label: f === 'Pow' ? 'POW' : f, action: { type: 'block_result', face: f } });
  }
  return (
    <div className="reroll-offer block-result" role="group" aria-label="Block result">
      <span>{last.results.length > 1 ? `The ${last.chooser} coach chooses a result:` : 'Apply the result:'}</span>
      <div className="btn-row">
        {opts.map((o) => <button key={o.label} className="small" title={o.title} onClick={() => act(o.action, last.chooser)}>{o.label}</button>)}
      </div>
    </div>
  );
}

/** A push being applied: pick a marked square (or the crowd), then follow up or stay. */
function PushOffer({ state, sides, act, labelOf }: { state: BoardResp['state']; sides: Side[]; act: Act; labelOf: (p: Piece) => string }) {
  const push = state.push;
  if (!push) return null;
  const cur = state.pieces.find((p) => p.id === push.current);
  const a = state.pieces.find((p) => p.id === push.attacker);
  if (!cur || !a) return null;
  if (push.stage === 'follow') {
    if (!sides.includes(a.side)) return <div className="reroll-offer push-offer" role="status">Waiting: does {labelOf(a)} follow up?</div>;
    return (
      <div className="reroll-offer push-offer" role="group" aria-label="Follow up">
        <span>Does {labelOf(a)} follow up into the empty square?</span>
        <div className="btn-row">
          <button className="small primary" onClick={() => act({ type: 'follow_up', follow: true }, a.side)}>Follow up</button>
          <button className="small" onClick={() => act({ type: 'follow_up', follow: false }, a.side)}>Stay</button>
        </div>
      </div>
    );
  }
  const mine = sides.includes(push.chooser);
  return (
    <div className="reroll-offer push-offer" role="group" aria-label="Push">
      <span>{mine ? `Pick where ${labelOf(cur)} is pushed: click a marked square` : `Waiting: the ${push.chooser} coach picks where ${labelOf(cur)} is pushed`}{push.note ? ` (${push.note})` : ''}.</span>
      {mine && (
        <div className="btn-row">
          {push.crowd && <button className="small danger" onClick={() => act({ type: 'push_to', crowd: true }, push.chooser)}>Into the crowd</button>}
          <button className="small ghost" title="Stop the push and move the players by hand" onClick={() => act({ type: 'push_cancel' }, push.chooser)}>Do it by hand</button>
        </div>
      )}
    </div>
  );
}

/** Re-rolls for the last test or block, when they could still help. */
function RerollOffer({ state, profiles, sides, act, labelOf }: { state: BoardResp['state']; profiles: Profiles; sides: Side[]; act: Act; labelOf: (p: Piece) => string }) {
  const last = state.lastRoll;
  if (!last || last.rerolled || !sides.includes(last.side)) return null;
  if (last.kind === 'test' && last.ok) return null;
  const piece = state.pieces.find((p) => p.id === last.pieceId);
  if (!piece) return null;
  const prof = piece.playerId ? profiles[profileKey(piece)] : undefined;
  const used = piece.used ?? [];
  const opts: { source: RerollSource; label: string; title?: string }[] = [];
  if (state.active === last.side && state.rerolls[last.side] > 0) {
    const loner = lonerTarget(prof);
    opts.push({ source: 'team', label: `Team re-roll (${state.rerolls[last.side]} left)`, title: loner ? `Loner: roll ${loner}+ first or the re-roll is lost` : undefined });
  }
  if (last.kind === 'test' && last.plan.reroll && !((last.plan.reroll === 'Dodge' || last.plan.reroll === 'Sure Feet') && used.includes(last.plan.reroll))) {
    opts.push({ source: 'skill', label: `${last.plan.reroll} re-roll` });
  }
  if (has(prof, 'Pro') && !used.includes('Pro')) opts.push({ source: 'pro', label: 'Pro (3+)', title: last.kind === 'block' ? 'Re-rolls one die: a Player Down, else a Both Down' : undefined });
  if (prof?.veteran && !state.veteranUsed?.[last.side] && (last.kind === 'block' || ['pickup', 'catch', 'pass'].includes(last.test))) opts.push({ source: 'veteran', label: 'Veteran (once a game)' });
  if (last.kind === 'block' && !last.blitz && has(prof, 'Brawler') && last.results.includes('Both Down')) opts.push({ source: 'brawler', label: 'Brawler: re-roll a Both Down' });
  if (!opts.length) return null;
  return (
    <div className="reroll-offer" role="group" aria-label="Re-roll">
      <span>Re-roll {labelOf(piece)}'s {last.kind === 'block' ? 'block' : TEST_LABEL[last.test]}?</span>
      <div className="btn-row">
        {opts.map((o) => <button key={o.source} className="small" title={o.title ?? REROLL_LABEL[o.source]} onClick={() => act({ type: 'reroll_last', source: o.source }, last.side)}>{o.label}</button>)}
      </div>
    </div>
  );
}
