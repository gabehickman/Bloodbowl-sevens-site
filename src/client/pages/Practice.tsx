import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, fmtDate, useApi } from '../util.tsx';
import { Empty, PageHeader } from '../components/Ui.tsx';
import { IconPitch } from '../art/Icons.tsx';

interface TeamRow { id: number; name: string; coachId: number; coachName: string; status: string; rosterName: string; rulesetName: string }
interface PracticeRow { id: number; updatedAt: string; home: { id: number; name: string }; away: { id: number; name: string }; ruleset?: string }
interface RulesetRow { id: number; name: string; playersOnPitch: number; archived?: boolean }

/** Practice pitches: pick any two teams and play both sides, to learn the pitch or try a play. */
export function PracticePage() {
  const { me } = useAuth();
  const nav = useNavigate();
  const teams = useApi<TeamRow[]>('/teams');
  const list = useApi<PracticeRow[]>('/practice');
  const rulesets = useApi<RulesetRow[]>('/rulesets');
  const [rulesetId, setRulesetId] = useState('');
  const [home, setHome] = useState('');
  const [away, setAway] = useState('');
  const [err, setErr] = useState('');
  if (!teams.data || !list.data) return <Loading error={teams.error || list.error} />;
  const usable = teams.data.filter((t) => t.status !== 'retired');
  const mine = usable.filter((t) => t.coachId === me?.id);
  const option = (t: TeamRow) => <option key={t.id} value={t.id}>{t.name} ({t.rosterName}, {t.coachName})</option>;
  const create = async () => {
    setErr('');
    try {
      const r = await api.post<{ id: number }>('/practice', { homeTeamId: Number(home), awayTeamId: Number(away), rulesetId: rulesetId ? Number(rulesetId) : null });
      nav(`/practice/${r.id}`);
    } catch (e) { setErr((e as Error).message); }
  };
  const remove = async (id: number) => {
    if (!confirm('Delete this practice pitch?')) return;
    try { await api.del(`/practice/${id}`); list.reload(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <>
      <PageHeader kicker="Virtual pitch" title="Practice pitch"
        sub="Set up any two teams and play both sides yourself: try the pitch tools, practise a play, or show a new coach the ropes. Nothing here reaches a match report or a team." />
      <section className="panel">
        <h2><IconPitch size={18} /> New practice pitch</h2>
        {err && <div className="alert error" role="alert">{err}</div>}
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label htmlFor="pr-home">Home team</label>
            <select id="pr-home" value={home} onChange={(e) => setHome(e.target.value)}>
              <option value="">— pick a team —</option>
              {mine.length > 0 && <optgroup label="Your teams">{mine.map(option)}</optgroup>}
              <optgroup label="Every team">{usable.map(option)}</optgroup>
            </select>
          </div>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label htmlFor="pr-away">Away team</label>
            <select id="pr-away" value={away} onChange={(e) => setAway(e.target.value)}>
              <option value="">— pick a team —</option>
              {usable.map(option)}
            </select>
          </div>
          <div className="field" style={{ flex: 1, minWidth: 200 }}>
            <label htmlFor="pr-rules">Rules</label>
            <select id="pr-rules" value={rulesetId} onChange={(e) => setRulesetId(e.target.value)}>
              <option value="">The home team's ruleset</option>
              {(rulesets.data ?? []).filter((r) => !r.archived).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.playersOnPitch <= 7 ? 'Sevens' : `${r.playersOnPitch}-a-side`})</option>)}
            </select>
          </div>
          <button className="primary" disabled={!home || !away} onClick={create}>Set up the pitch</button>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>The pitch size, turns, kick-off table and injury tables follow the ruleset you pick (or the home team's). The same team on both sides works too.</p>
      </section>
      <section className="panel">
        <h2>Your practice pitches</h2>
        {list.data.length === 0 ? <Empty>None yet.</Empty> : (
          <ul className="practice-list">
            {list.data.map((p) => (
              <li key={p.id}>
                <Link to={`/practice/${p.id}`}><b>{p.home.name}</b> v <b>{p.away.name}</b></Link>
                <span className="muted">{p.ruleset ? ` · ${p.ruleset}` : ''} · last used {fmtDate(p.updatedAt)}</span>
                <button className="tiny ghost danger" onClick={() => remove(p.id)}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
