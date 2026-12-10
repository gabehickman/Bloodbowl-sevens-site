import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loading, useApi } from '../util.tsx';
import { IconPlus } from '../art/Icons.tsx';
import { Empty, PageHeader, TeamCard, type TeamSummary } from '../components/Ui.tsx';

export function TeamsPage() {
  const { data, error } = useApi<TeamSummary[]>('/teams');
  const [showRetired, setShowRetired] = useState(false);
  const [ruleset, setRuleset] = useState('');
  const rulesets = useMemo(() => [...new Set((data ?? []).map((t) => t.rulesetName))], [data]);
  if (!data) return <Loading error={error} />;
  const list = data.filter((t) => (showRetired || t.status !== 'retired') && (!ruleset || t.rulesetName === ruleset));
  return (
    <>
      <PageHeader
        kicker="The league"
        title="Teams"
        sub={<span>{data.filter((t) => t.status !== 'retired').length} active teams</span>}
        actions={<Link className="btn primary" to="/teams/new"><IconPlus size={18} /> Draft a team</Link>}
      />
      <div className="row" style={{ marginBottom: '1rem' }}>
        <select value={ruleset} onChange={(e) => setRuleset(e.target.value)} style={{ width: 'auto', minWidth: 220 }} aria-label="Filter by ruleset">
          <option value="">All rulesets</option>
          {rulesets.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <label className="check" style={{ color: 'var(--chalk)' }}>
          <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> <span>Show retired</span>
        </label>
      </div>
      {list.length === 0 ? <div className="panel"><Empty>No teams match.</Empty></div> : (
        <div className="grid cards">{list.map((t) => <TeamCard key={t.id} t={t} />)}</div>
      )}
    </>
  );
}
