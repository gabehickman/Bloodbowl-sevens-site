/**
 * Tournament series: points for finishing places in several competitions, added up into one table
 * (like the NZ Sevens series). Listed on the Competitions page; each series has its own page.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, Modal, useApi } from '../util.tsx';
import { DEFAULT_SERIES, type SeriesSettings } from '../../shared/competition.ts';
import { Empty, PageHeader } from '../components/Ui.tsx';
import { IconStar } from '../art/Icons.tsx';

interface SeriesListItem { id: number; name: string; events: number }
interface SeriesDetail {
  id: number; name: string; settings: SeriesSettings;
  competitions: { id: number; name: string; status: string }[];
  table: { key: string; teamId: number | null; teamName: string | null; coachId: number; coachName: string; total: number; events: number;
    results: { competitionId: number; place: number; points: number; counted: boolean }[] }[];
}
interface CompOption { id: number; name: string; status: string }

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** The series section of the Competitions page. */
export function SeriesList() {
  const { me } = useAuth();
  const { data } = useApi<SeriesListItem[]>('/series');
  const [editing, setEditing] = useState(false);
  if (!data || (!data.length && !me?.is_admin)) return null;
  return (
    <section className="panel" style={{ marginTop: '1.2rem' }}>
      <div className="panel-head">
        <h2>Series</h2>
        {me?.is_admin && <button className="small" onClick={() => setEditing(true)}>New series</button>}
      </div>
      {data.length === 0 ? <p className="muted">A series adds up finishing places across several competitions into one table.</p> : (
        <ul className="series-list">
          {data.map((s) => <li key={s.id}><Link to={`/series/${s.id}`}>{s.name}</Link> <span className="muted">· {s.events} event{s.events === 1 ? '' : 's'}</span></li>)}
        </ul>
      )}
      {editing && <SeriesForm onClose={() => setEditing(false)} />}
    </section>
  );
}

function SeriesForm({ existing, onClose }: { existing?: SeriesDetail; onClose: () => void }) {
  const nav = useNavigate();
  const comps = useApi<CompOption[]>('/competitions');
  const [name, setName] = useState(existing?.name ?? '');
  const [s, setS] = useState<SeriesSettings>(existing?.settings ?? DEFAULT_SERIES);
  const [pointsText, setPointsText] = useState(s.points.join(', '));
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const points = pointsText.split(/[\s,]+/).filter(Boolean).map((x) => Math.max(0, Math.round(+x) || 0));
    const body = { name, settings: { ...s, points } };
    try {
      if (existing) { await api.put(`/series/${existing.id}`, body); onClose(); location.reload(); }
      else { const r = await api.post<{ id: number }>('/series', body); nav(`/series/${r.id}`); }
    } catch (x) { setErr((x as Error).message); }
  };
  return (
    <Modal title={existing ? 'Edit series' : 'New series'} onClose={onClose}>
      <form onSubmit={submit}>
        {err && <div className="alert error">{err}</div>}
        <div className="field"><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} /></div>
        <div className="field"><label>Description</label><textarea value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} rows={2} /></div>
        <div className="form-grid">
          <div className="field"><label>Points for 1st, 2nd, 3rd…</label><input value={pointsText} onChange={(e) => setPointsText(e.target.value)} aria-label="Points by place" /></div>
          <div className="field"><label>Points for taking part</label><input className="num" type="number" min={0} max={99} value={s.participation} onChange={(e) => setS({ ...s, participation: Math.max(0, +e.target.value || 0) })} /></div>
          <div className="field"><label>Count best … events (0 = all)</label><input className="num" type="number" min={0} max={50} value={s.best} onChange={(e) => setS({ ...s, best: Math.max(0, +e.target.value || 0) })} /></div>
          <div className="field">
            <label>Rank</label>
            <select value={s.by} onChange={(e) => setS({ ...s, by: e.target.value as SeriesSettings['by'] })}>
              <option value="coach">Coaches (their best team in each event)</option><option value="team">Teams</option>
            </select>
          </div>
        </div>
        <fieldset>
          <legend>Events</legend>
          {!comps.data ? <Loading /> : comps.data.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={s.competitionIds.includes(c.id)}
                onChange={(e) => setS({ ...s, competitionIds: e.target.checked ? [...s.competitionIds, c.id] : s.competitionIds.filter((x) => x !== c.id) })} />
              <span>{c.name}</span>
            </label>
          ))}
        </fieldset>
        <div className="btn-row">
          <button className="primary">{existing ? 'Save' : 'Create series'}</button>
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

export function SeriesPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const { data, error } = useApi<SeriesDetail>(`/series/${id}`);
  const [editing, setEditing] = useState(false);
  if (!data) return <Loading error={error} />;
  const s = data.settings;
  return (
    <>
      <PageHeader
        kicker={<Link to="/competitions">Series</Link>}
        title={data.name}
        sub={<span className="muted">{s.points.map((p, i) => `${ordinal(i + 1)} ${p}`).join(', ')}{s.participation ? `, +${s.participation} for taking part` : ''}{s.best ? `; best ${s.best} events count` : ''}</span>}
        actions={me?.is_admin ? (
          <>
            <button className="ghost" onClick={() => setEditing(true)}>Edit</button>
            <button className="danger" onClick={() => confirm('Delete this series? The competitions stay.') && api.del(`/series/${data.id}`).then(() => nav('/competitions'), (e: Error) => alert(e.message))}>Delete</button>
          </>
        ) : null}
      />
      {s.description && <div className="panel rule-text">{s.description}</div>}
      <section className="panel flush">
        {data.table.length === 0 ? <Empty icon={<IconStar size={44} />}>No results yet: the table fills in as the events are played.</Empty> : (
          <div className="table-wrap">
            <table className="standings">
              <thead>
                <tr>
                  <th className="c">#</th><th>{s.by === 'team' ? 'Team' : 'Coach'}</th>
                  {data.competitions.map((c) => <th key={c.id} className="c" title={c.name}><Link to={`/competitions/${c.id}`}>{c.name}</Link>{c.status !== 'finished' ? ' *' : ''}</th>)}
                  <th className="c">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.table.map((r, i) => (
                  <tr key={r.key} className={r.coachId === me?.id ? 'highlight' : ''}>
                    <td className="num">{i + 1}</td>
                    <td>{s.by === 'team' ? <><Link to={`/teams/${r.teamId}`}>{r.teamName}</Link><br /><small>{r.coachName}</small></> : r.coachName}</td>
                    {data.competitions.map((c) => {
                      const x = r.results.find((y) => y.competitionId === c.id);
                      return <td key={c.id} className="num" style={x && !x.counted ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{x ? <>{x.points}<br /><small>{ordinal(x.place)}</small></> : '–'}</td>;
                    })}
                    <td className="num"><b>{r.total}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.competitions.some((c) => c.status !== 'finished') && <p className="muted" style={{ padding: '0 1rem' }}>* still being played: places so far.</p>}
      </section>
      {editing && <SeriesForm existing={data} onClose={() => setEditing(false)} />}
    </>
  );
}
