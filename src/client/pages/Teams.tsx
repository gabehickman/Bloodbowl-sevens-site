import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loading, useApi } from '../util.tsx';
import { TeamCard, type TeamSummary } from './Dashboard.tsx';

export function TeamsPage() {
  const { data, error } = useApi<TeamSummary[]>('/teams');
  const [showRetired, setShowRetired] = useState(false);
  if (!data) return <Loading error={error} />;
  const list = data.filter((t) => showRetired || t.status !== 'retired');
  return (
    <>
      <div className="row between">
        <h1>Teams</h1>
        <div className="row">
          <label className="row" style={{ margin: 0 }}>
            <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> show retired
          </label>
          <Link className="btn primary" to="/teams/new">+ New team</Link>
        </div>
      </div>
      {list.length === 0 && <p className="muted">No teams yet.</p>}
      <div className="grid cols-3">{list.map((t) => <TeamCard key={t.id} t={t} />)}</div>
    </>
  );
}
