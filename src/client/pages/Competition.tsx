import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, gp, useApi } from '../util.tsx';
import type { CompetitionSettings, Standing } from '../../shared/competition.ts';
import { MatchLine, type MatchSummary, type TeamSummary } from './Dashboard.tsx';
import { CompetitionForm, FORMAT_LABEL } from './Competitions.tsx';

interface CompDetail {
  id: number; name: string; format: string; status: string; settings: CompetitionSettings;
  teams: TeamSummary[]; matches: MatchSummary[]; standings: Standing[];
}

export function CompetitionPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const { data, error, reload } = useApi<CompDetail>(`/competitions/${id}`);
  const myTeams = useApi<TeamSummary[]>('/teams');
  const [err, setErr] = useState('');
  const [joinId, setJoinId] = useState('');
  const [editing, setEditing] = useState(false);
  const [opp, setOpp] = useState({ mine: '', theirs: '' });
  if (!data) return <Loading error={error} />;

  const act = async (fn: () => Promise<unknown>) => {
    setErr('');
    try { await fn(); reload(); } catch (e) { setErr((e as Error).message); }
  };
  const teamName = (tid: number) => data.teams.find((t) => t.id === tid)?.name ?? `#${tid}`;
  const mine = (myTeams.data ?? []).filter((t) => t.coachId === me?.id && t.status === 'active');
  const joinable = mine.filter((t) => !data.teams.some((x) => x.id === t.id));
  const myInComp = data.teams.filter((t) => t.coachId === me?.id);
  const rounds = [...new Set(data.matches.map((m) => m.round ?? 0))].sort((a, b) => a - b);
  const canJoin = data.status === 'signup' || (data.format === 'open' && data.status !== 'finished');

  return (
    <>
      <div className="row between">
        <div>
          <h1>{data.name}</h1>
          <div className="row">
            <span className="badge">{FORMAT_LABEL[data.format]}</span>
            <span className={`badge ${data.status === 'signup' ? 'green' : 'gold'}`}>{data.status === 'signup' ? 'sign-ups open' : data.status}</span>
            <span className="badge">W/D/L = {data.settings.points.win}/{data.settings.points.draw}/{data.settings.points.loss} pts</span>
            {data.settings.maxTeamValue ? <span className="badge">TV cap {gp(data.settings.maxTeamValue)}</span> : null}
          </div>
        </div>
        {me?.is_admin ? (
          <div className="row">
            <button onClick={() => setEditing(true)}>Edit</button>
            {data.status === 'signup' && data.format !== 'open' && (
              <button className="primary" onClick={() => act(() => api.post(`/competitions/${id}/start`))}>Start & generate fixtures</button>
            )}
            {data.status === 'active' && data.format === 'knockout' && (
              <button className="primary" onClick={() => act(() => api.post(`/competitions/${id}/next-round`))}>Next round</button>
            )}
            {data.status !== 'finished' && (
              <button onClick={() => confirm('Finish this competition? Unplayed fixtures become void.') && act(() => api.post(`/competitions/${id}/finish`))}>Finish</button>
            )}
            {!data.matches.some((m) => m.status === 'confirmed') && (
              <button className="danger" onClick={() => confirm('Delete this competition?') && api.del(`/competitions/${id}`).then(() => nav('/competitions'))}>Delete</button>
            )}
          </div>
        ) : null}
      </div>
      {data.settings.description && <div className="panel rule-text">{data.settings.description}</div>}
      {err && <div className="alert error">{err}</div>}

      <div className="grid cols-2">
        <section className="panel">
          <h2>{data.format === 'knockout' ? 'Teams' : 'Standings'}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>#</th><th>Team</th><th className="c">P</th><th className="c">W</th><th className="c">D</th><th className="c">L</th><th className="c">TD±</th><th className="c">CAS±</th><th className="c">Pts</th></tr>
              </thead>
              <tbody>
                {data.standings.map((s, i) => {
                  const t = data.teams.find((x) => x.id === s.teamId)!;
                  return (
                    <tr key={s.teamId}>
                      <td>{i + 1}</td>
                      <td><Link to={`/teams/${s.teamId}`}>{t?.name}</Link><br /><small>{t?.rosterName} · {t?.coachName}</small></td>
                      <td className="c">{s.played}</td><td className="c">{s.won}</td><td className="c">{s.drawn}</td><td className="c">{s.lost}</td>
                      <td className="c">{s.tdFor - s.tdAgainst > 0 ? '+' : ''}{s.tdFor - s.tdAgainst}</td>
                      <td className="c">{s.casFor - s.casAgainst > 0 ? '+' : ''}{s.casFor - s.casAgainst}</td>
                      <td className="c"><strong>{s.points}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {data.teams.length === 0 && <p className="muted">No teams have joined yet.</p>}

          {canJoin && joinable.length > 0 && (
            <div className="row" style={{ marginTop: '0.8rem' }}>
              <select value={joinId} onChange={(e) => setJoinId(e.target.value)} style={{ maxWidth: 260 }}>
                <option value="">— choose your team —</option>
                {joinable.map((t) => <option key={t.id} value={t.id}>{t.name} (TV {gp(t.tv)})</option>)}
              </select>
              <button className="primary" disabled={!joinId} onClick={() => act(() => api.post(`/competitions/${id}/join`, { teamId: +joinId }))}>Join</button>
            </div>
          )}
          {data.status === 'signup' && myInComp.map((t) => (
            <button key={t.id} className="small" style={{ marginTop: '0.5rem' }} onClick={() => act(() => api.post(`/competitions/${id}/leave`, { teamId: t.id }))}>
              Withdraw {t.name}
            </button>
          ))}
        </section>

        <section className="panel">
          <h2>Fixtures & results</h2>
          {data.format === 'open' && data.status !== 'finished' && myInComp.length > 0 && (
            <div className="card" style={{ marginBottom: '0.8rem' }}>
              <strong>Arrange a match</strong>
              <div className="row" style={{ marginTop: '0.4rem' }}>
                <select value={opp.mine} onChange={(e) => setOpp({ ...opp, mine: e.target.value })} style={{ maxWidth: 200 }}>
                  <option value="">your team</option>
                  {myInComp.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <span>vs</span>
                <select value={opp.theirs} onChange={(e) => setOpp({ ...opp, theirs: e.target.value })} style={{ maxWidth: 200 }}>
                  <option value="">opponent</option>
                  {data.teams.filter((t) => t.coachId !== me?.id).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.coachName})</option>)}
                </select>
                <button className="primary" disabled={!opp.mine || !opp.theirs}
                  onClick={() => act(async () => {
                    const r = await api.post<{ id: number }>('/matches', { homeTeamId: +opp.mine, awayTeamId: +opp.theirs, competitionId: data.id });
                    nav(`/matches/${r.id}`);
                  })}>Create</button>
              </div>
            </div>
          )}
          {data.matches.length === 0 && <p className="muted">{data.status === 'signup' ? 'Fixtures are generated when the commissioner starts the competition.' : 'No matches yet.'}</p>}
          {rounds.map((r) => (
            <div key={r}>
              {r > 0 && <h3>{data.format === 'knockout' ? knockoutRoundName(r, data.matches) : `Round ${r}`}</h3>}
              {data.matches.filter((m) => (m.round ?? 0) === r && m.status !== 'void').map((m) => <MatchLine key={m.id} m={m} />)}
            </div>
          ))}
          {data.status === 'finished' && data.format === 'knockout' && (() => {
            const last = data.matches.filter((m) => m.status === 'confirmed').at(-1);
            if (!last || !last.score) return null;
            const champ = last.score[0] > last.score[1] ? last.home : last.away;
            return champ ? <div className="alert ok">🏆 Champion: <strong>{teamName(champ.id)}</strong></div> : null;
          })()}
        </section>
      </div>
      {editing && <CompetitionForm existing={data} onClose={() => setEditing(false)} />}
    </>
  );
}

function knockoutRoundName(r: number, matches: MatchSummary[]) {
  const inRound = matches.filter((m) => m.round === r && m.status !== 'void').length;
  if (inRound === 1) return 'Final';
  if (inRound === 2) return 'Semi-finals';
  if (inRound === 4) return 'Quarter-finals';
  return `Round ${r}`;
}
