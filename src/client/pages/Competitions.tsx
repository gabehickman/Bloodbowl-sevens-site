import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, Modal, gp, useApi } from '../util.tsx';
import { ROSTERS } from '../../shared/rules.ts';
import { DEFAULT_SETTINGS, type CompetitionSettings } from '../../shared/competition.ts';

interface CompListItem { id: number; name: string; format: string; status: string; settings: CompetitionSettings; teams: number }

export const FORMAT_LABEL: Record<string, string> = {
  league: 'League (round robin)',
  knockout: 'Knockout (single elimination)',
  open: 'Open ladder (play anyone, any time)',
};

export function CompetitionsPage() {
  const { me } = useAuth();
  const { data, error } = useApi<CompListItem[]>('/competitions');
  const [creating, setCreating] = useState(false);
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="row between">
        <h1>Competitions</h1>
        {me?.is_admin ? <button className="primary" onClick={() => setCreating(true)}>+ New competition</button> : null}
      </div>
      {data.length === 0 && <p className="muted">No competitions yet{me?.is_admin ? ' — create one!' : '. Ask the commissioner to set one up.'}</p>}
      <div className="grid cols-3">
        {data.map((c) => (
          <Link key={c.id} to={`/competitions/${c.id}`} className="card">
            <div className="title">{c.name}</div>
            <div className="muted">{FORMAT_LABEL[c.format]}</div>
            <div className="row" style={{ marginTop: '0.4rem' }}>
              <span className={`badge ${c.status === 'signup' ? 'green' : c.status === 'active' ? 'gold' : ''}`}>
                {c.status === 'signup' ? 'sign-ups open' : c.status}
              </span>
              <span className="badge">{c.teams}{c.settings.maxTeams ? `/${c.settings.maxTeams}` : ''} teams</span>
              {c.settings.maxTeamValue ? <span className="badge">TV ≤ {gp(c.settings.maxTeamValue)}</span> : null}
            </div>
          </Link>
        ))}
      </div>
      {creating && <CompetitionForm onClose={() => setCreating(false)} />}
    </>
  );
}

export function CompetitionForm({ onClose, existing }: { onClose: () => void; existing?: { id: number; name: string; format: string; settings: CompetitionSettings } }) {
  const nav = useNavigate();
  const [name, setName] = useState(existing?.name ?? '');
  const [format, setFormat] = useState(existing?.format ?? 'league');
  const [s, setS] = useState<CompetitionSettings>(existing?.settings ?? DEFAULT_SETTINGS);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (existing) {
        await api.put(`/competitions/${existing.id}`, { name, settings: s });
        onClose();
        window.location.reload();
      } else {
        const r = await api.post<{ id: number }>('/competitions', { name, format, settings: s });
        nav(`/competitions/${r.id}`);
      }
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title={existing ? 'Edit competition' : 'New competition'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field"><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} required /></div>
        {!existing && (
          <div className="field">
            <label>Format</label>
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              {Object.entries(FORMAT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        )}
        <div className="field"><label>Description / house rules</label><textarea rows={3} value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} /></div>
        <div className="row">
          <div className="field"><label>Win pts</label><input className="num" type="number" value={s.points.win} onChange={(e) => setS({ ...s, points: { ...s.points, win: +e.target.value } })} /></div>
          <div className="field"><label>Draw pts</label><input className="num" type="number" value={s.points.draw} onChange={(e) => setS({ ...s, points: { ...s.points, draw: +e.target.value } })} /></div>
          <div className="field"><label>Loss pts</label><input className="num" type="number" value={s.points.loss} onChange={(e) => setS({ ...s, points: { ...s.points, loss: +e.target.value } })} /></div>
          {format === 'league' && (
            <div className="field"><label>Rounds</label>
              <select value={s.rounds} onChange={(e) => setS({ ...s, rounds: +e.target.value as 1 | 2 })}>
                <option value={1}>Single round robin</option><option value={2}>Double (home & away)</option>
              </select>
            </div>
          )}
        </div>
        <div className="row">
          <div className="field"><label>Max teams (0 = any)</label><input className="num" type="number" min={0} value={s.maxTeams} onChange={(e) => setS({ ...s, maxTeams: +e.target.value })} /></div>
          <div className="field"><label>Max TV in k (0 = none)</label><input className="num" type="number" min={0} step={10} value={s.maxTeamValue / 1000} onChange={(e) => setS({ ...s, maxTeamValue: +e.target.value * 1000 })} /></div>
        </div>
        <label className="row"><input type="checkbox" checked={s.oneTeamPerCoach} onChange={(e) => setS({ ...s, oneTeamPerCoach: e.target.checked })} /> One team per coach</label>
        <label className="row"><input type="checkbox" checked={s.requireConfirmation} onChange={(e) => setS({ ...s, requireConfirmation: e.target.checked })} /> Opponent must confirm submitted results</label>
        <details>
          <summary>Allowed teams ({s.allowedRosters.length ? s.allowedRosters.length : 'all'})</summary>
          <div className="grid cols-3" style={{ gap: '0.2rem' }}>
            {ROSTERS.map((r) => (
              <label key={r.id} className="row" style={{ margin: 0 }}>
                <input type="checkbox" checked={s.allowedRosters.includes(r.id)}
                  onChange={(e) => setS({ ...s, allowedRosters: e.target.checked ? [...s.allowedRosters, r.id] : s.allowedRosters.filter((x) => x !== r.id) })} />
                {r.name}
              </label>
            ))}
          </div>
        </details>
        {err && <div className="alert error">{err}</div>}
        <div className="row" style={{ marginTop: '0.8rem' }}><button className="primary">{existing ? 'Save' : 'Create'}</button></div>
      </form>
    </Modal>
  );
}
