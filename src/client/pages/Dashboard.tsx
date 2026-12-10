import { Link } from 'react-router-dom';
import { useAuth } from '../main.tsx';
import { Loading, gp, useApi } from '../util.tsx';

export interface TeamSummary {
  id: number; name: string; rosterId: string; rosterName: string; coachId: number; coachName: string; status: string;
  tv: number; ctv: number; record: { w: number; d: number; l: number }; treasury: number; players: number;
}
export interface MatchSummary {
  id: number; competitionId: number | null; competitionName: string | null; round: number | null; status: string;
  home: { id: number; name: string; coachId: number; coachName: string; rosterId: string } | null;
  away: { id: number; name: string; coachId: number; coachName: string; rosterId: string } | null;
  score: [number, number] | null; playedAt: string | null; submittedBy: number | null;
}

export function MatchLine({ m }: { m: MatchSummary }) {
  return (
    <Link to={`/matches/${m.id}`} className="card row between" style={{ marginBottom: '0.4rem' }}>
      <span>
        <strong>{m.home?.name}</strong> <span className="muted">vs</span> <strong>{m.away?.name}</strong>
        <br />
        <small>
          {m.competitionName ? `${m.competitionName}${m.round ? ` · Round ${m.round}` : ''}` : 'Friendly'}
        </small>
      </span>
      <span>
        {m.status === 'confirmed' && m.score ? (
          <span className="score" style={{ fontSize: '1.4rem' }}>{m.score[0]} – {m.score[1]}</span>
        ) : m.status === 'submitted' ? (
          <span className="badge gold">awaiting confirmation</span>
        ) : m.status === 'void' ? (
          <span className="badge">void</span>
        ) : (
          <span className="badge blue">to play</span>
        )}
      </span>
    </Link>
  );
}

export function TeamCard({ t }: { t: TeamSummary }) {
  return (
    <Link to={`/teams/${t.id}`} className="card">
      <div className="title">{t.name}</div>
      <div className="muted">{t.rosterName} · coach {t.coachName}</div>
      <div className="row" style={{ marginTop: '0.4rem' }}>
        <span className="badge gold">TV {gp(t.tv)}</span>
        <span className="badge">{t.record.w}/{t.record.d}/{t.record.l}</span>
        <span className="badge">{t.players} players</span>
        <span className="badge green">{gp(t.treasury)} gp</span>
        {t.status === 'retired' && <span className="badge red">retired</span>}
      </div>
    </Link>
  );
}

export function Dashboard() {
  const { me } = useAuth();
  const { data, error } = useApi<{
    myTeams: TeamSummary[]; myMatches: MatchSummary[]; recent: MatchSummary[];
    competitions: { id: number; name: string; format: string; status: string }[];
  }>('/dashboard');
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="row between">
        <h1>Welcome, coach {me?.name}</h1>
        <Link className="btn primary" to="/teams/new">+ New team</Link>
      </div>
      <div className="grid cols-2">
        <section className="panel">
          <h2>My teams</h2>
          {data.myTeams.length === 0 && (
            <p className="muted">No teams yet. <Link to="/teams/new">Draft your first Sevens team</Link>.</p>
          )}
          <div className="stack">{data.myTeams.map((t) => <TeamCard key={t.id} t={t} />)}</div>
        </section>
        <section className="panel">
          <h2>My upcoming matches</h2>
          {data.myMatches.length === 0 && <p className="muted">Nothing scheduled. Join a competition or set up a friendly from your team page.</p>}
          {data.myMatches.map((m) => <MatchLine key={m.id} m={m} />)}
          <h2 style={{ marginTop: '1rem' }}>Running competitions</h2>
          {data.competitions.length === 0 && <p className="muted">None yet.</p>}
          {data.competitions.map((c) => (
            <Link key={c.id} to={`/competitions/${c.id}`} className="card row between" style={{ marginBottom: '0.4rem' }}>
              <span className="title">{c.name}</span>
              <span><span className="badge">{c.format}</span> <span className={`badge ${c.status === 'signup' ? 'green' : 'gold'}`}>{c.status === 'signup' ? 'sign-ups open' : c.status}</span></span>
            </Link>
          ))}
        </section>
      </div>
      <section className="panel">
        <h2>Latest results</h2>
        {data.recent.length === 0 && <p className="muted">No games played yet.</p>}
        {data.recent.map((m) => <MatchLine key={m.id} m={m} />)}
      </section>
    </>
  );
}
