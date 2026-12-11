import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { Loading } from '../util.tsx';
import { getRoster } from '../../shared/rules.ts';
import { activePlayers, playerProfile } from '../../shared/engine.ts';
import {
  AWARDS, BLOCK_FACES, DICE_LABEL, PASS_BANDS, passRange, pieceColors, squaresUnder, tackleZones,
  type BoardAction, type BoardState, type DiceKind, type DugoutBox, type Piece, type Side, type Square,
} from '../../shared/board.ts';
import type { Player, Team } from '../../shared/types.ts';
import { Skill, Skills, StatHeader, Statline } from '../components/Bits.tsx';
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
  rules: { name: string; playersOnPitch: number; sppAwards: Record<string, number> };
}
type Sel = { kind: 'piece'; id: string } | { kind: 'ball' } | null;
type Act = (a: BoardAction, as?: Side | null) => Promise<boolean>;
type Menu = { pieceId: string; x: number; y: number } | null;

const BOXES: { box: DugoutBox; label: string }[] = [
  { box: 'reserves', label: 'Reserves' }, { box: 'ko', label: "KO'd" }, { box: 'cas', label: 'Casualties' },
];
const DICE: { kind: DiceKind; count?: number; label: string }[] = [
  { kind: 'd6', label: 'D6' }, { kind: 'd6', count: 2, label: '2 × D6' }, { kind: '2d6', label: '2D6 sum' }, { kind: 'd3', label: 'D3' },
  { kind: 'd8', label: 'D8' }, { kind: 'd16', label: 'D16' }, { kind: 'scatter', label: 'Scatter' },
  { kind: 'block', count: 1, label: '1 Block' }, { kind: 'block', count: 2, label: '2 Block' }, { kind: 'block', count: 3, label: '3 Block' },
];

export function BoardPage({ practice = false }: { practice?: boolean }) {
  const { id } = useParams();
  const base = practice ? `/practice/${id}` : `/boards/${id}`;
  const [data, setData] = useState<BoardResp | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [sel, setSel] = useState<Sel>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [actingAs, setActingAs] = useState<Side | null>(null);
  const [showZones, setShowZones] = useState(() => localStorage.getItem('pitch-zones') === '1');
  const [ruler, setRuler] = useState<{ from: Square | null } | null>(null);
  const [hoverSq, setHoverSq] = useState<Square | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const version = useRef(0);
  const busy = useRef(false);
  /** Server clock minus ours, so the turn clock reads the same for both coaches. */
  const skew = useRef(0);

  const load = useCallback(async () => {
    if (busy.current) return;
    try {
      const r = await api.get<BoardResp>(`${base}${version.current ? `?v=${version.current}` : ''}`);
      if (!r.unchanged && !busy.current) { version.current = r.version; skew.current = Date.parse(r.now) - Date.now(); setData(r); }
      setError('');
    } catch (e) { setError((e as Error).message); }
  }, [base]);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 1500);
    return () => clearInterval(t);
  }, [load]);

  const me: Side | null = data ? (actingAs && data.sides.includes(actingAs) ? actingAs : data.sides.length === 2 ? data.state.active : data.sides[0] ?? null) : null;

  const act: Act = async (action, as) => {
    busy.current = true;
    setFlash('');
    try {
      const r = await api.post<BoardResp>(`${base}/action`, { action, as: as ?? me });
      version.current = r.version;
      skew.current = Date.parse(r.now) - Date.now();
      setData(r);
      return true;
    } catch (e) {
      setFlash((e as Error).message);
      return false;
    } finally {
      busy.current = false;
    }
  };

  if (!data) return <Loading error={error} />;
  const { state, homeTeam, awayTeam, match } = data;
  const teams: Record<Side, Team> = { home: homeTeam, away: awayTeam };
  const canAct = !!me && !data.readOnly;
  const colors = pieceColors(teamColors(homeTeam.rosterId, homeTeam.colors), teamColors(awayTeam.rosterId, awayTeam.colors));
  const playerOf = (p: Piece) => (p.playerId ? teams[p.side].players.find((x) => x.id === p.playerId) ?? null : null);
  const selected = sel?.kind === 'piece' ? state.pieces.find((p) => p.id === sel.id) ?? null : null;
  /** The side to act as for a piece: its own coach, or the coach whose turn it is (pushing an opponent). */
  const sideFor = (p: Piece): Side | null => (data.readOnly ? null : data.sides.includes(p.side) ? p.side : me === state.active ? me : null);

  const clickSquare = async (x: number, y: number) => {
    if (!canAct) return;
    if (ruler) {
      if (!ruler.from) { setRuler({ from: { x, y } }); return; }
      if (ruler.from.x === x && ruler.from.y === y) { setRuler({ from: null }); return; }
      if (await act({ type: 'ruler', from: ruler.from, to: { x, y } })) setRuler(null);
      return;
    }
    const occ = state.pieces.find((p) => p.dugout === null && p.x === x && p.y === y);
    if (sel?.kind === 'ball') {
      if (occ) await act({ type: 'carry', pieceId: occ.id }); else await act({ type: 'ball', x, y });
      setSel(null);
      return;
    }
    if (selected && !occ && sideFor(selected)) {
      await act({ type: 'move', pieceId: selected.id, x, y }, sideFor(selected));
      return;
    }
    if (occ) setSel(sel?.kind === 'piece' && sel.id === occ.id ? null : { kind: 'piece', id: occ.id });
    else setSel(null);
  };

  return (
    <div className="board-page">
      <BoardHeader data={data} colors={colors} me={me} act={act} canAct={canAct} skew={skew.current} />
      {data.sides.length === 2 && !data.readOnly && (
        <div className="acting-as">
          <span>{data.practice ? 'Practice pitch: you play both teams. Acting as:' : 'You coach both teams. Acting as:'}</span>
          {(['home', 'away'] as const).map((s) => (
            <button key={s} className={`small${me === s ? ' primary' : ' ghost'}`} onClick={() => setActingAs(s)}>{teams[s].name}</button>
          ))}
          <button className={`small${actingAs === null ? ' primary' : ' ghost'}`} onClick={() => setActingAs(null)}>Follow the turn</button>
        </div>
      )}
      {data.readOnly && <div className="alert plain">This match is finished, so the pitch is read-only.</div>}
      {!data.sides.length && <div className="alert plain">You are watching. {data.practice ? 'Only the coach who set up this practice pitch can play on it.' : 'Only the two coaches can move pieces.'}</div>}
      {data.practice && data.sides.length > 0 && <div className="alert plain">Practice only: nothing on this pitch reaches a match report or a team.</div>}
      {flash && <div className="alert error" role="alert">{flash}</div>}

      <div className="board-layout">
        <div className="board-main">
          <PitchTools state={state} canAct={canAct} act={act} showZones={showZones}
            setShowZones={(v) => { setShowZones(v); localStorage.setItem('pitch-zones', v ? '1' : '0'); }}
            ruler={ruler} setRuler={(r) => { setRuler(r); setSel(null); }} />
          <Pitch state={state} colors={colors} sel={sel} me={me} hover={hover} setHover={setHover} showZones={showZones}
            ruler={ruler?.from ? { from: ruler.from, to: hoverSq } : state.ruler ? { from: state.ruler.from, to: state.ruler.to } : null}
            setHoverSq={setHoverSq} onMenu={(p, x, y) => setMenu({ pieceId: p.id, x, y })}
            playerOf={playerOf} teams={teams} onSquare={clickSquare} onBall={() => canAct && !ruler && setSel(sel?.kind === 'ball' ? null : { kind: 'ball' })} />
          <p className="muted board-help">
            {canAct
              ? 'Click a circle, then an empty square to move it (on your turn you can push your opponent\'s players too). Right-click a player for Star Player Points, "moved" and more. Click the ball, then a square or a player, to move it.'
              : 'Hover any circle to see the player.'}
          </p>
          <div className="dugouts">
            {(['home', 'away'] as const).map((s) => (
              <Dugout key={s} side={s} team={teams[s]} state={state} colors={colors} sel={sel} setSel={setSel} playerOf={playerOf} />
            ))}
          </div>
        </div>

        <aside className="board-side">
          {sel?.kind === 'ball' && (
            <section className="panel">
              <h2><SpikedBall size={20} /> The ball</h2>
              <p style={{ marginTop: 0 }}>Click a square to drop it there, or click a player to hand it over.</p>
              <div className="btn-row">
                <button className="small ghost" onClick={() => setSel(null)}>Cancel</button>
                {state.ball && <button className="small ghost" onClick={async () => { await act({ type: 'ball_off' }); setSel(null); }}>Take it off the pitch</button>}
              </div>
            </section>
          )}
          {selected && (
            <PiecePanel piece={selected} team={teams[selected.side]} state={state} mine={canAct && data.sides.includes(selected.side)}
              canAct={canAct} act={(a) => act(a, sideFor(selected))} onClose={() => setSel(null)} color={colors[selected.side].fill}
              spp={data.rules.sppAwards} />
          )}
          {!sel && canAct && <LineUp side={me!} team={teams[me!]} state={state} act={act} select={(pid) => setSel({ kind: 'piece', id: pid })} />}
          <SppPanel state={state} teams={teams} sides={data.readOnly ? [] : data.sides} act={act} spp={data.rules.sppAwards} practice={!!data.practice} />
          <DiceTray state={state} canAct={canAct} act={act} />
          <BoardLog state={state} canAct={canAct} act={act} teams={teams} />
          <div className="btn-row" style={{ marginTop: '0.4rem' }}>
            {match ? <Link className="btn small ghost" to={`/matches/${match.id}`}>Match page & result</Link>
              : <Link className="btn small ghost" to="/practice">All practice pitches</Link>}
          </div>
        </aside>
      </div>
      {menu && (() => {
        const p = state.pieces.find((x) => x.id === menu.pieceId);
        return p ? <PieceMenu menu={menu} piece={p} player={playerOf(p)} team={teams[p.side]} state={state} canAct={canAct} as={sideFor(p)}
          own={!data.readOnly && data.sides.includes(p.side)} spp={data.rules.sppAwards} act={act} close={() => setMenu(null)}
          measure={() => { setRuler({ from: { x: p.x!, y: p.y! } }); setSel(null); }} /> : null;
      })()}
    </div>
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
        <TeamCrest rosterId={team.rosterId} colors={team.colors} image={t?.image} size={44} />
        <div style={{ minWidth: 0 }}>
          <div className="bh-name"><span className="dot" style={{ background: colors[s].fill, borderColor: colors[s].ring }} />{team.name}</div>
          <div className="bh-meta">
            <span title="Team re-rolls left"><IconReroll size={14} /> {state.rerolls[s]}</span>
            {canAct && (
              <>
                <button className="tiny ghost" aria-label={`Use a ${s} re-roll`} onClick={() => act({ type: 'reroll', side: s, delta: -1 })}>−</button>
                <button className="tiny ghost" aria-label={`Add a ${s} re-roll`} onClick={() => act({ type: 'reroll', side: s, delta: 1 })}>+</button>
              </>
            )}
            {t && <span className="muted">coach {t.coachName}</span>}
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
          {state.half > 2 ? 'Overtime' : `Half ${state.half}`} · Turn {state.turns[state.active] + 1} · <b>{activeName}</b>
        </div>
        <TurnClock state={state} canAct={canAct} act={act} skew={skew} />
        {canAct && (
          <div className="btn-row" style={{ justifyContent: 'center' }}>
            {me === state.active
              ? <button className="small primary" onClick={() => act({ type: 'end_turn' }, state.active)}><IconWhistle size={14} /> End turn</button>
              : <span className="muted bh-wait">Waiting for {activeName}</span>}
          </div>
        )}
      </div>
      {side('away')}
    </div>
  );
}

// ---------------------------------------------------------------- pitch

function usePitchSize(length: number, width: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(800);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const horizontalSq = Math.floor(w / length);
  const vertical = horizontalSq < 26;
  const sq = Math.max(16, Math.min(46, Math.floor(w / (vertical ? width : length))));
  return { ref, vertical, sq };
}

function Pitch({ state, colors, sel, me, hover, setHover, playerOf, teams, onSquare, onBall, showZones, ruler, setHoverSq, onMenu }: {
  state: BoardResp['state']; colors: ReturnType<typeof pieceColors>; sel: Sel; me: Side | null; hover: string | null;
  setHover: (id: string | null) => void; playerOf: (p: Piece) => Player | null; teams: Record<Side, Team>;
  onSquare: (x: number, y: number) => void; onBall: () => void;
  showZones: boolean; ruler: { from: Square; to: Square | null } | null; setHoverSq: (s: Square | null) => void;
  onMenu: (p: Piece, x: number, y: number) => void;
}) {
  const { length: L, width: W, wide } = state;
  const { ref, vertical, sq } = usePitchSize(L, W);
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
  const lineStyle = (at: number, along: 'length' | 'width'): CSSProperties =>
    (along === 'length') === !vertical ? { left: at * sq, top: 0, width: 2, height: rows * sq } : { top: at * sq, left: 0, height: 2, width: cols * sq };

  return (
    <div ref={ref} className="pitch-wrap">
      <div key={`${vertical ? 'v' : 'h'}${sq}`} className={`pitch${vertical ? ' vertical' : ''}`} style={{ width: cols * sq, height: rows * sq, '--sq': `${sq}px` } as CSSProperties}>
        {squares.map(({ x, y }) => (
          <button key={`${x}-${y}`} className={`sq${(x + y) % 2 ? ' alt' : ''}${x === 0 || x === L - 1 ? ' ez' : ''}`} style={{ ...pos(x, y), width: sq, height: sq }}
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
        <div className="pline" style={lineStyle(1, 'length')} />
        <div className="pline" style={lineStyle(L - 1, 'length')} />
        <div className="pline los" style={lineStyle(L / 2, 'length')} />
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
          return (
            <button key={p.id} className={`piece ${p.status}${isSel ? ' selected' : ''}${p.side === me ? ' mine' : ''}${pl ? '' : ' empty'}${p.moved ? ' moved' : ''}${measure?.threats.has(p.id) ? ' threat' : ''}`}
              style={{ ...pos(p.x!, p.y!), width: sq, height: sq, '--d': `${Math.round(sq * 0.8)}px`, '--fill': c.fill, '--ring': c.ring, fontSize: Math.max(10, sq * 0.38) } as CSSProperties}
              aria-label={`${p.side} ${pl ? `#${pl.number} ${pl.name}` : 'unassigned circle'}${p.status !== 'standing' ? ` (${p.status})` : ''}${p.moved ? ' (moved)' : ''}`}
              onClick={() => onSquare(p.x!, p.y!)}
              onContextMenu={(e) => { e.preventDefault(); setHover(null); onMenu(p, e.clientX, e.clientY); }}
              onMouseEnter={() => { setHover(p.id); setHoverSq({ x: p.x!, y: p.y! }); }} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}>
              <span className="disc">{pl ? pl.number : '?'}</span>
              {p.status !== 'standing' && <span className="st">{p.status === 'prone' ? 'P' : 'S'}</span>}
              {state.carrier === p.id && <span className="carry" onClick={(e) => { e.stopPropagation(); onBall(); }}><SpikedBall size={Math.round(sq * 0.42)} /></span>}
            </button>
          );
        })}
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
  return (
    <div className="hover-card" style={{ left, top, width: W }}>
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
      <div className="muted pi-pos">{pos?.name} · {team.name}{piece.status !== 'standing' ? ` · ${piece.status === 'prone' ? 'Prone' : 'Stunned'}` : ''}</div>
      <div className="pi-stats"><StatHeader /><Statline ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} /></div>
      <div className="pi-skills">
        {prof.skills.map((s, i) => <Skill key={i} name={s.name} kind={s.source === 'gained' ? 'gained' : undefined} />)}
        <Skills list={prof.injuries} kind="injury" />
        {!prof.skills.length && !prof.injuries.length && !compact && <span className="muted">No skills</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- side panels

function PiecePanel({ piece, team, state, mine, canAct, act, onClose, color, spp }: {
  piece: Piece; team: Team; state: BoardResp['state']; mine: boolean; canAct: boolean; act: (a: BoardAction) => Promise<boolean>; onClose: () => void; color: string;
  spp: Record<string, number>;
}) {
  const player = piece.playerId ? team.players.find((p) => p.id === piece.playerId) ?? null : null;
  const roster = getRoster(team.rosterId);
  const used = new Set(state.pieces.filter((p) => p.side === piece.side && p.id !== piece.id).map((p) => p.playerId));
  const options = activePlayers(team).sort((a, b) => a.number - b.number);
  return (
    <section className="panel piece-panel">
      <h2><span className="dot" style={{ background: color }} /> {mine ? 'Your player' : 'Opponent'}<button className="tiny ghost" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Deselect">✕</button></h2>
      <PlayerInfo player={player} team={team} piece={piece} />
      {mine && (
        <div className="stack" style={{ marginTop: '0.7rem' }}>
          <div className="field" style={{ margin: 0 }}>
            <label>Player in this circle</label>
            <select value={piece.playerId ?? ''} onChange={(e) => act({ type: 'assign', pieceId: piece.id, playerId: e.target.value || null })}>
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
                  <button key={s} className={`small${piece.status === s ? ' primary' : ' ghost'}`} onClick={() => act({ type: 'status', pieceId: piece.id, status: s })}>
                    {s === 'standing' ? 'Standing' : s === 'prone' ? 'Prone' : 'Stunned'}
                  </button>
                ))}
              </div>
              <div className="btn-row">
                {state.carrier !== piece.id && <button className="small" onClick={() => act({ type: 'carry', pieceId: piece.id })}><SpikedBall size={14} /> Give ball</button>}
                {BOXES.map((b) => <button key={b.box} className="small ghost" onClick={() => act({ type: 'dugout', pieceId: piece.id, box: b.box })}>To {b.label}</button>)}
              </div>
              <button className={`small${piece.moved ? ' primary' : ' ghost'}`} aria-pressed={!!piece.moved} onClick={() => act({ type: 'moved', pieceId: piece.id, moved: !piece.moved })}>
                {piece.moved ? 'Moved this turn (click to unlock)' : 'Mark as moved this turn'}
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

function LineUp({ side, team, state, act, select }: { side: Side; team: Team; state: BoardResp['state']; act: (a: BoardAction) => Promise<boolean>; select: (id: string) => void }) {
  const mine = state.pieces.filter((p) => p.side === side);
  const empty = mine.filter((p) => !p.playerId).length;
  const roster = getRoster(team.rosterId);
  const options = activePlayers(team).sort((a, b) => a.number - b.number);
  return (
    <section className="panel">
      <h2><IconUsers size={18} /> Your line-up</h2>
      {empty > 0 && <p style={{ marginTop: 0 }}><b>{empty}</b> circle{empty > 1 ? 's have' : ' has'} no player yet. Pick one for each, or fill them in roster order.</p>}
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
      <div className="btn-row" style={{ marginTop: '0.6rem' }}>
        {empty > 0 && <button className="small primary" onClick={() => act({ type: 'auto_assign' })}>Fill in roster order</button>}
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
                      title={pl ? `#${pl.number} ${pl.name}` : 'Unassigned'} onClick={() => setSel(isSel ? null : { kind: 'piece', id: p.id })}>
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

function DiceTray({ state, canAct, act }: { state: BoardResp['state']; canAct: boolean; act: (a: BoardAction) => Promise<boolean> }) {
  const last = [...state.log].reverse().find((l) => l.dice);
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
      {canAct ? (
        <div className="dice-buttons">
          {DICE.map((d) => <button key={d.label} className="small" onClick={() => act({ type: 'roll', kind: d.kind, count: d.count })}>{d.label}</button>)}
        </div>
      ) : <p className="muted" style={{ margin: 0 }}>Coaches roll here; results appear for both of you.</p>}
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
          {awardLabel(e.kind)} <span className="muted">· half {e.half}, turn {e.turn}</span>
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
        <p className="muted" style={{ margin: 0 }}>Right-click a player (or select them) to credit a touchdown, casualty, completion or interception.{practice ? '' : ' They fill in the match report for you; the other coach still confirms it.'}</p>
      ) : (['home', 'away'] as const).map((side) => {
        const list = state.events.filter((e) => e.side === side);
        if (!list.length) return null;
        const team = teams[side];
        const total = list.reduce((n, e) => n + (spp[AWARDS.find((a) => a.kind === e.kind)!.spp] ?? 0), 0);
        return (
          <div key={side} className="spp-side">
            <div className="spp-team">{team.name} <span className="muted">· {total} SPP</span></div>
            <ul className="event-list">
              {list.map((e) => {
                const pl = team.players.find((p) => p.id === e.playerId);
                return (
                  <li key={e.id}>
                    <b>{pl ? `#${pl.number} ${pl.name}` : 'A player'}</b> {awardLabel(e.kind)}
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
function PieceMenu({ menu, piece, player, team, state, canAct, as, own, spp, act, close, measure }: {
  menu: NonNullable<Menu>; piece: Piece; player: Player | null; team: Team; state: BoardResp['state']; canAct: boolean;
  /** The side to act as for this piece (null: hands off). */
  as: Side | null; own: boolean; spp: Record<string, number>; act: Act; close: () => void; measure: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: menu.x, top: menu.y });
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setAt({ left: Math.max(4, Math.min(menu.x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(menu.y, window.innerHeight - r.height - 4)) });
  }, [menu.x, menu.y]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [close]);
  const run = async (a: BoardAction) => { close(); await act(a, as); };
  const onPitch = piece.dugout === null;
  return (
    <div className="menu-backdrop" onClick={close} onContextMenu={(e) => { e.preventDefault(); close(); }}>
      <div ref={ref} className="piece-menu" role="menu" style={at} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
        <div className="pm-head">{player ? `#${player.number} ${player.name}` : 'Unassigned circle'} <span className="muted">· {team.name}</span></div>
        {own && player && (
          <>
            <div className="pm-label">Star Player Points</div>
            {AWARDS.map((a) => (
              <button key={a.kind} role="menuitem" onClick={() => run({ type: 'award', pieceId: piece.id, kind: a.kind })}>
                {a.label}<span className="pm-spp">+{spp[a.spp] ?? 0} SPP</span>
              </button>
            ))}
          </>
        )}
        {own && onPitch && (
          <>
            <div className="pm-label">This turn</div>
            <button role="menuitem" onClick={() => run({ type: 'moved', pieceId: piece.id, moved: !piece.moved })}>{piece.moved ? 'Unlock (not moved)' : 'Mark as moved'}</button>
          </>
        )}
        {as && onPitch && (
          <>
            <div className="pm-label">{own ? 'Status' : 'Block result'}</div>
            {(['standing', 'prone', 'stunned'] as const).filter((st) => st !== piece.status).map((st) => (
              <button key={st} role="menuitem" onClick={() => run({ type: 'status', pieceId: piece.id, status: st })}>{st === 'standing' ? 'Stand up' : st === 'prone' ? 'Knock down (Prone)' : 'Stunned'}</button>
            ))}
            {BOXES.map((b) => <button key={b.box} role="menuitem" onClick={() => run({ type: 'dugout', pieceId: piece.id, box: b.box })}>To {b.label}</button>)}
          </>
        )}
        {canAct && onPitch && (
          <>
            <div className="pm-label">Ball</div>
            {state.carrier !== piece.id && <button role="menuitem" onClick={() => run({ type: 'carry', pieceId: piece.id })}>Give the ball</button>}
            <button role="menuitem" onClick={() => { close(); measure(); }}>Measure a pass from here</button>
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

function PitchTools({ state, canAct, act, showZones, setShowZones, ruler, setRuler }: {
  state: BoardResp['state']; canAct: boolean; act: Act; showZones: boolean; setShowZones: (v: boolean) => void;
  ruler: { from: Square | null } | null; setRuler: (r: { from: Square | null } | null) => void;
}) {
  const loose = !!state.ball && !state.carrier;
  const edge = loose && (state.ball!.x === 0 || state.ball!.y === 0 || state.ball!.x === state.length - 1 || state.ball!.y === state.width - 1);
  return (
    <div className="pitch-tools">
      <div className="btn-row">
        <button className={`small${showZones ? ' primary' : ' ghost'}`} aria-pressed={showZones} onClick={() => setShowZones(!showZones)}>Tackle zones</button>
        {canAct && <button className={`small${ruler ? ' primary' : ' ghost'}`} aria-pressed={!!ruler} onClick={() => setRuler(ruler ? null : { from: null })}>Range ruler</button>}
        {canAct && state.ruler && !ruler && <button className="small ghost" onClick={() => act({ type: 'ruler_clear' })}>Clear ruler</button>}
      </div>
      {canAct && loose && (
        <div className="btn-row">
          <span className="muted pt-label"><SpikedBall size={14} /> Loose ball:</span>
          <button className="small" onClick={() => act({ type: 'scatter', mode: 'bounce' })} title="D8, one square (a bounce)">Bounce</button>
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
