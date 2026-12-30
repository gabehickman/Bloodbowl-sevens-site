/** Shared page building blocks: headers, crests, tiles, fixtures, empty states. */
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Crest, ROSTER_COLORS } from '../art/Crest.tsx';
import { gp } from '../util.tsx';
import type { CrestDesign } from '../../shared/crest.ts';
import { IconCoin } from '../art/Icons.tsx';

export type Colors = { primary: string; secondary: string } | null | undefined;

export function teamColors(rosterId: string, colors?: Colors): { primary: string; secondary: string } {
  return colors ?? ROSTER_COLORS[rosterId] ?? { primary: '#8f1414', secondary: '#d6a83a' };
}

export function TeamCrest({ rosterId, colors, size = 48, title, image, crest }: { rosterId: string; colors?: Colors; size?: number; title?: string; image?: string | null; crest?: CrestDesign | null }) {
  const c = teamColors(rosterId, colors);
  if (image) {
    return (
      <span className="crest-wrap crest-img" style={{ width: size, height: size, flex: 'none', '--team-primary': c.primary, '--team-secondary': c.secondary } as CSSProperties}>
        <img src={image} alt={title ?? 'Team image'} loading="lazy" />
      </span>
    );
  }
  return (
    <span className="crest-wrap" style={{ display: 'inline-flex', width: size, height: size * 1.15, flex: 'none' }}>
      <Crest rosterId={rosterId} primary={c.primary} secondary={c.secondary} design={crest} size={size} title={title} />
    </span>
  );
}

export function PageHeader({ title, kicker, sub, actions, crest }: {
  title: ReactNode; kicker?: ReactNode; sub?: ReactNode; actions?: ReactNode; crest?: ReactNode;
}) {
  return (
    <div className="page-head">
      {crest}
      <div className="titles">
        {kicker && <div className="kicker">{kicker}</div>}
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="section-title">{children}</h2>;
}

export function Tile({ label, icon, value, children }: { label: ReactNode; icon?: ReactNode; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="tile">
      <div className="k">{icon}{label}</div>
      <div className="v">{value}</div>
      {children && <div className="tile-actions">{children}</div>}
    </div>
  );
}

export function Empty({ icon, children, action }: { icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <p>{children}</p>
      {action}
    </div>
  );
}

export interface TeamSummary {
  id: number; name: string; rosterId: string; rosterName: string; coachId: number; coachName: string; status: string;
  tv: number; ctv: number; record: { w: number; d: number; l: number }; treasury: number; players: number;
  rulesetId: number | null; rulesetName: string; pending: number; colors: Colors; crest?: CrestDesign | null; image?: string | null;
}

export function TeamCard({ t, showCoach = true }: { t: TeamSummary; showCoach?: boolean }) {
  const c = teamColors(t.rosterId, t.colors);
  return (
    <Link to={`/teams/${t.id}`} className="card team-card" style={{ '--team-primary': c.primary, '--team-secondary': c.secondary } as CSSProperties}>
      <TeamCrest rosterId={t.rosterId} colors={t.colors} image={t.image} crest={t.crest} size={56} />
      <div style={{ minWidth: 0 }}>
        <div className="title">{t.name}</div>
        <div className="sub">{t.rosterName}{showCoach ? ` · coach ${t.coachName}` : ''}</div>
        <div className="meta">
          <span className="badge dark">TV {gp(t.tv)}</span>
          <span className="badge">{t.record.w}-{t.record.d}-{t.record.l}</span>
          <span className="badge">{t.players} players</span>
          <span className="badge" title="Ruleset">{t.rulesetName}</span>
          {t.status === 'retired' && <span className="badge red">Retired</span>}
          {t.pending > 0 && <span className="badge green pulse">{t.pending} level-up{t.pending > 1 ? 's' : ''}</span>}
        </div>
      </div>
    </Link>
  );
}

export interface MatchSide { id: number; name: string; coachId: number; coachName: string; rosterId: string; colors: Colors; crest?: CrestDesign | null; image?: string | null }
export interface MatchSummary {
  id: number; competitionId: number | null; competitionName: string | null; round: number | null; status: string;
  home: MatchSide | null; away: MatchSide | null; score: [number, number] | null; cas: [number, number] | null;
  winnerId: number | null; playedAt: string | null; submittedBy: number | null;
  /** The round's play-by date (YYYY-MM-DD), if the commissioner set one. */
  playBy?: string | null;
  /** Competition games: the stage, group, tie and game within the tie. */
  stage?: number | null; grp?: number; tie?: string | null; game?: number;
  /** Not played: a walkover, or a loss for both teams. */
  walkover?: boolean; bothLose?: boolean;
  /** Teams lent to another coach for this match: that coach plays the side. */
  loans?: Partial<Record<'home' | 'away', { coachId: number; coachName: string }>>;
  /** On the virtual pitch: 'live' once both coaches started it, 'waiting' while one has pressed Start the match. */
  online?: 'live' | 'waiting' | null;
  /** A submitted report: the coach who has to confirm it. */
  waitingFor?: { coachId: number; coachName: string } | null;
}

/** Today as YYYY-MM-DD in the viewer's own time zone. */
export const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fmtDay = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// a scheduled game already shows a big "vs": nothing to add
const STATUS_LABEL: Record<string, string> = { scheduled: '', submitted: 'awaiting confirmation', confirmed: 'full time', void: 'void', forfeit: 'walkover' };

export function Fixture({ m, showComp = false, label, to }: { m: MatchSummary; showComp?: boolean; label?: string; to?: string }) {
  const side = (s: MatchSide | null, away = false) => {
    const loan = m.loans?.[away ? 'away' : 'home'];
    return (
    <div className={`side${away ? ' away' : ''}`}>
      {!away && s && <TeamCrest rosterId={s.rosterId} colors={s.colors} image={s.image} crest={s.crest} size={30} />}
      <div style={{ minWidth: 0 }}>
        <div className="tname">{s?.name ?? '—'}</div>
        <div className="coach" title={loan ? `Lent by ${s?.coachName} for this match` : undefined}>{loan ? `${loan.coachName} (lent)` : s?.coachName}</div>
      </div>
      {away && s && <TeamCrest rosterId={s.rosterId} colors={s.colors} image={s.image} crest={s.crest} size={30} />}
    </div>
    );
  };
  return (
    <Link to={to ?? `/matches/${m.id}`} className="fixture">
      {side(m.home)}
      <div className="mid">
        {m.score ? `${m.score[0]} – ${m.score[1]}` : <span style={{ fontSize: '0.9rem' }}>VS</span>}
        <small className={m.status === 'submitted' ? '' : 'muted'} style={m.status === 'submitted' ? { color: 'var(--warn-ink, var(--warn))' } : undefined}>
          {label ?? (showComp && m.competitionName ? `${m.competitionName}${m.round ? ` · R${m.round}` : ''}` : m.round ? `Round ${m.round}` : m.competitionName ? '' : 'Friendly')}
          {m.status !== 'confirmed' && (m.bothLose || STATUS_LABEL[m.status] !== '') ? ` ${m.bothLose ? 'not played' : STATUS_LABEL[m.status] ?? m.status}` : ''}
          {m.status === 'submitted' && m.waitingFor ? ` by ${m.waitingFor.coachName}` : ''}
        </small>
        {m.online === 'live' && <span className="live-pill" title="Being played on the virtual pitch right now">Live online</span>}
        {m.online === 'waiting' && <span className="live-pill waiting" title="One coach has pressed Start the match on the virtual pitch">Waiting to kick off</span>}
        {m.playBy && m.status === 'scheduled' && (
          <small className={localToday() > m.playBy ? 'overdue' : 'muted'}>{localToday() > m.playBy ? 'overdue · ' : ''}play by {fmtDay(m.playBy)}</small>
        )}
      </div>
      {side(m.away, true)}
    </Link>
  );
}

/** A gold price plaque for hiring screens; turns red when the team can't afford it. */
export function PriceTag({ cost, short = false }: { cost: number; short?: boolean }) {
  return (
    <span className={`price-tag${short ? ' short' : ''}`} title={short ? 'Not enough gold in the treasury' : `Costs ${gp(cost)} gold`}>
      <IconCoin size={18} /><b>{gp(cost)}</b>
    </span>
  );
}
