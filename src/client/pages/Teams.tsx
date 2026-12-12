import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loading, useApi } from '../util.tsx';
import { IconPlus } from '../art/Icons.tsx';
import { CustomRosterList } from './RosterDesigner.tsx';
import { Empty, PageHeader, TeamCard, type TeamSummary } from '../components/Ui.tsx';

export function TeamsPage() {
  const { data, error } = useApi<TeamSummary[]>('/teams');
  const [showRetired, setShowRetired] = useState(false);
  const [ruleset, setRuleset] = useState('');
  const [coach, setCoach] = useState('');
  const coaches = useMemo(() => [...new Map((data ?? []).map((t) => [t.coachId, t.coachName])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [data]);
  const rulesets = useMemo(() => [...new Set((data ?? []).map((t) => t.rulesetName))], [data]);
  if (!data) return <Loading error={error} />;
  const list = data.filter((t) => (showRetired || t.status !== 'retired') && (!ruleset || t.rulesetName === ruleset) && (!coach || String(t.coachId) === coach));
  return (
    <>
      <PageHeader
        kicker="The league"
        title="Teams"
        sub={<span>{data.filter((t) => t.status !== 'retired').length} active teams. Open any team to see its roster.</span>}
        actions={<Link className="btn primary" to="/teams/new"><IconPlus size={18} /> Draft a team</Link>}
      />
      <div className="row" style={{ marginBottom: '1rem' }}>
        <select value={ruleset} onChange={(e) => setRuleset(e.target.value)} style={{ width: 'auto', minWidth: 220 }} aria-label="Filter by ruleset">
          <option value="">All rulesets</option>
          {rulesets.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select value={coach} onChange={(e) => setCoach(e.target.value)} style={{ width: 'auto', minWidth: 180 }} aria-label="Filter by coach">
          <option value="">Every coach</option>
          {coaches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <label className="check" style={{ color: 'var(--chalk)' }}>
          <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> <span>Show retired</span>
        </label>
      </div>
      {list.length === 0 ? <div className="panel"><Empty>No teams match.</Empty></div> : (
        <div className="grid cards">{list.map((t) => <TeamCard key={t.id} t={t} />)}</div>
      )}
      <CustomRosterList />
    </>
  );
}
