import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { Loading } from '../util.tsx';
import { getRoster } from '../../shared/rules.ts';
import { activePlayers, playerProfile } from '../../shared/engine.ts';
import {
  BLOCK_FACES, DICE_LABEL, pieceColors, type BoardAction, type BoardState, type DiceKind, type DugoutBox, type Piece, type Side,
} from '../../shared/board.ts';
import type { Player, Team } from '../../shared/types.ts';
import { Skill, Skills, StatHeader, Statline } from '../components/Bits.tsx';
import { TeamCrest, teamColors, type MatchSummary } from '../components/Ui.tsx';
import { SpikedBall } from '../art/Football.tsx';
import { IconDice, IconFlag, IconReroll, IconSkull, IconUsers, IconWhistle } from '../art/Icons.tsx';

interface BoardResp {
  version: number;
  unchanged?: boolean;
  state: Omit<BoardState, 'undo'> & { undoSide: Side | null };
  match: MatchSummary;
  homeTeam: Team; awayTeam: Team;
  sides: Side[];
  readOnly: boolean;
  rules: { name: string; playersOnPitch: number };
}
type Sel = { kind: 'piece'; id: string } | { kind: 'ball' } | null;

const BOXES: { box: DugoutBox; label: string }[] = [
  { box: 'reserves', label: 'Reserves' }, { box: 'ko', label: "KO'd" }, { box: 'cas', label: 'Casualties' },
];
const DICE: { kind: DiceKind; count?: number; label: string }[] = [
  { kind: 'd6', label: 'D6' }, { kind: 'd6', count: 2, label: '2 × D6' }, { kind: '2d6', label: '2D6 sum' }, { kind: 'd3', label: 'D3' },
  { kind: 'd8', label: 'D8' }, { kind: 'd16', label: 'D16' }, { kind: 'scatter', label: 'Scatter' },
  { kind: 'block', count: 1, label: '1 Block' }, { kind: 'block', count: 2, label: '2 Block' }, { kind: 'block', count: 3, label: '3 Block' },
];

export function BoardPage() {
  const { id } = useParams();
  const [data, setData] = useState<BoardResp | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [sel, setSel] = useState<Sel>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [actingAs, setActingAs] = useState<Side | null>(null);
  const version = useRef(0);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    try {
      const r = await api.get<BoardResp>(`/boards/${id}${version.current ? `?v=${version.current}` : ''}`);
      if (!r.unchanged && !busy.current) { version.current = r.version; setData(r); }
      setError('');
    } catch (e) { setError((e as Error).message); }
  }, [id]);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 1500);
    return () => clearInterval(t);
  }, [load]);

  const me: Side | null = data ? (actingAs && data.sides.includes(actingAs) ? actingAs : data.sides.length === 2 ? data.state.active : data.sides[0] ?? null) : null;

  const act = async (action: BoardAction) => {
    busy.current = true;
    setFlash('');
    try {
      const r = await api.post<BoardResp>(`/boards/${id}/action`, { action, as: me });
      version.current = r.version;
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

  const clickSquare = async (x: number, y: number) => {
    if (!canAct) return;
    const occ = state.pieces.find((p) => p.dugout === null && p.x === x && p.y === y);
    if (sel?.kind === 'ball') {
      if (occ) await act({ type: 'carry', pieceId: occ.id }); else await act({ type: 'ball', x, y });
      setSel(null);
      return;
    }
    if (selected && selected.side === me && !occ) {
      await act({ type: 'move', pieceId: selected.id, x, y });
      return;
    }
    if (occ) setSel(sel?.kind === 'piece' && sel.id === occ.id ? null : { kind: 'piece', id: occ.id });
    else setSel(null);
  };

  return (
    <div className="board-page">
      <BoardHeader data={data} colors={colors} me={me} act={act} canAct={canAct} />
      {data.sides.length === 2 && !data.readOnly && (
        <div className="acting-as">
          <span>You coach both teams. Acting as:</span>
          {(['home', 'away'] as const).map((s) => (
            <button key={s} className={`small${me === s ? ' primary' : ' ghost'}`} onClick={() => setActingAs(s)}>{teams[s].name}</button>
          ))}
          <button className={`small${actingAs === null ? ' primary' : ' ghost'}`} onClick={() => setActingAs(null)}>Follow the turn</button>
        </div>
      )}
      {data.readOnly && <div className="alert plain">This match is finished, so the pitch is read-only.</div>}
      {!data.sides.length && <div className="alert plain">You are watching. Only the two coaches can move pieces.</div>}
      {flash && <div className="alert error" role="alert">{flash}</div>}

      <div className="board-layout">
        <div className="board-main">
          <Pitch state={state} colors={colors} sel={sel} me={me} hover={hover} setHover={setHover}
            playerOf={playerOf} teams={teams} onSquare={clickSquare} onBall={() => canAct && setSel(sel?.kind === 'ball' ? null : { kind: 'ball' })} />
          <p className="muted board-help">
            {canAct
              ? 'Click one of your circles, then an empty square to move it. Click the ball, then a square or a player, to move it. Hover any circle to see the player.'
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
            <PiecePanel piece={selected} team={teams[selected.side]} state={state} mine={canAct && selected.side === me}
              canAct={canAct} act={act} onClose={() => setSel(null)} color={colors[selected.side].fill} />
          )}
          {!sel && canAct && <LineUp side={me!} team={teams[me!]} state={state} act={act} select={(pid) => setSel({ kind: 'piece', id: pid })} />}
          <DiceTray state={state} canAct={canAct} act={act} />
          <BoardLog state={state} canAct={canAct} act={act} teams={teams} />
          <div className="btn-row" style={{ marginTop: '0.4rem' }}>
            <Link className="btn small ghost" to={`/matches/${match.id}`}>Match page & result</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- header

function BoardHeader({ data, colors, me, act, canAct }: {
  data: BoardResp; colors: ReturnType<typeof pieceColors>; me: Side | null; act: (a: BoardAction) => Promise<boolean>; canAct: boolean;
}) {
  const { state, match } = data;
  const side = (s: Side) => {
    const t = s === 'home' ? match.home : match.away;
    const team = s === 'home' ? data.homeTeam : data.awayTeam;
    return (
      <div className={`bh-side ${s}${state.active === s ? ' active' : ''}`}>
        {t && <TeamCrest rosterId={t.rosterId} colors={t.colors} image={t.image} size={44} />}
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
            <span className="muted">coach {t?.coachName}</span>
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
        {canAct && (
          <div className="btn-row" style={{ justifyContent: 'center' }}>
            {me === state.active
              ? <button className="small primary" onClick={() => act({ type: 'end_turn' })}><IconWhistle size={14} /> End turn</button>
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

function Pitch({ state, colors, sel, me, hover, setHover, playerOf, teams, onSquare, onBall }: {
  state: BoardResp['state']; colors: ReturnType<typeof pieceColors>; sel: Sel; me: Side | null; hover: string | null;
  setHover: (id: string | null) => void; playerOf: (p: Piece) => Player | null; teams: Record<Side, Team>;
  onSquare: (x: number, y: number) => void; onBall: () => void;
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
  const lineStyle = (at: number, along: 'length' | 'width'): CSSProperties =>
    (along === 'length') === !vertical ? { left: at * sq, top: 0, width: 2, height: rows * sq } : { top: at * sq, left: 0, height: 2, width: cols * sq };

  return (
    <div ref={ref} className="pitch-wrap">
      <div key={`${vertical ? 'v' : 'h'}${sq}`} className={`pitch${vertical ? ' vertical' : ''}`} style={{ width: cols * sq, height: rows * sq, '--sq': `${sq}px` } as CSSProperties}>
        {squares.map(({ x, y }) => (
          <button key={`${x}-${y}`} className={`sq${(x + y) % 2 ? ' alt' : ''}${x === 0 || x === L - 1 ? ' ez' : ''}`} style={{ ...pos(x, y), width: sq, height: sq }}
            aria-label={`Square ${x + 1}, ${y + 1}`} onClick={() => onSquare(x, y)} tabIndex={-1} />
        ))}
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
            <button key={p.id} className={`piece ${p.status}${isSel ? ' selected' : ''}${p.side === me ? ' mine' : ''}${pl ? '' : ' empty'}`}
              style={{ ...pos(p.x!, p.y!), width: sq, height: sq, '--d': `${Math.round(sq * 0.8)}px`, '--fill': c.fill, '--ring': c.ring, fontSize: Math.max(10, sq * 0.38) } as CSSProperties}
              aria-label={`${p.side} ${pl ? `#${pl.number} ${pl.name}` : 'unassigned circle'}${p.status !== 'standing' ? ` (${p.status})` : ''}`}
              onClick={() => (sel?.kind === 'ball' ? onSquare(p.x!, p.y!) : onSquare(p.x!, p.y!))}
              onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}>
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

function PiecePanel({ piece, team, state, mine, canAct, act, onClose, color }: {
  piece: Piece; team: Team; state: BoardResp['state']; mine: boolean; canAct: boolean; act: (a: BoardAction) => Promise<boolean>; onClose: () => void; color: string;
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
              <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>Click an empty square to move this player.</p>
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
        </div>
      )}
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

