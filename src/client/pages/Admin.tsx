import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, fmtDate, invalidateSettings, useApi, useRulesets } from '../util.tsx';
import type { LeagueSettings } from '../../shared/config.ts';
import { PageHeader, type TeamSummary } from '../components/Ui.tsx';
import { IconCog, IconScroll } from '../art/Icons.tsx';

interface CoachRow { id: number; name: string; is_admin: number; created_at: string; teams: number }

export function AdminPage() {
  const { me } = useAuth();
  const coaches = useApi<CoachRow[]>(me?.is_admin ? '/admin/coaches' : null);
  const teams = useApi<TeamSummary[]>('/teams');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pins, setPins] = useState<Record<number, string>>({});
  const [own, setOwn] = useState({ oldPin: '', newPin: '' });

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ ok: true, text: ok }); coaches.reload(); teams.reload(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };

  return (
    <>
      <PageHeader kicker={me?.name} title={me?.is_admin ? "Commissioner's office" : 'Account'} sub={me?.is_admin ? 'League settings, coaches, team ownership and backups.' : 'Your PIN.'} />
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <section className="panel">
        <h2>Change my PIN</h2>
        <div className="row">
          <input className="pin-input" style={{ maxWidth: 160, fontSize: '1.1rem' }} type="password" inputMode="numeric" placeholder="current" value={own.oldPin} onChange={(e) => setOwn({ ...own, oldPin: e.target.value })} />
          <input className="pin-input" style={{ maxWidth: 160, fontSize: '1.1rem' }} type="password" inputMode="numeric" placeholder="new" value={own.newPin} onChange={(e) => setOwn({ ...own, newPin: e.target.value })} />
          <button onClick={() => run(() => api.post('/auth/pin', own), 'PIN changed.')}>Change PIN</button>
        </div>
      </section>
      {me?.is_admin ? (
        <>
          <LeagueSettingsPanel onSaved={(t) => setMsg({ ok: true, text: t })} onError={(t) => setMsg({ ok: false, text: t })} />
          <section className="panel">
            <h2>Coaches</h2>
            {!coaches.data ? <Loading error={coaches.error} /> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Name</th><th>Joined</th><th className="c">Teams</th><th>Role</th><th>Reset PIN</th></tr></thead>
                  <tbody>
                    {coaches.data.map((c) => (
                      <tr key={c.id}>
                        <td>{c.name}</td>
                        <td>{fmtDate(c.created_at)}</td>
                        <td className="c">{c.teams}</td>
                        <td>
                          <label className="row" style={{ margin: 0 }}>
                            <input type="checkbox" checked={!!c.is_admin} disabled={c.id === me.id}
                              onChange={(e) => run(() => api.post(`/admin/coaches/${c.id}/admin`, { isAdmin: e.target.checked }), 'Role updated.')} />
                            commissioner
                          </label>
                        </td>
                        <td>
                          <div className="row">
                            <input style={{ width: 90 }} inputMode="numeric" placeholder="new PIN" value={pins[c.id] ?? ''} onChange={(e) => setPins({ ...pins, [c.id]: e.target.value.replace(/\D/g, '') })} />
                            <button className="small" onClick={() => run(() => api.post(`/admin/coaches/${c.id}/pin`, { pin: pins[c.id] }), `PIN for ${c.name} reset.`)}>Set</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="panel">
            <h2>Team ownership</h2>
            <p className="muted">Move a team to another coach (e.g. if someone registered twice).</p>
            {teams.data && coaches.data && (
              <div className="table-wrap"><table>
                <tbody>
                  {teams.data.map((t) => (
                    <tr key={t.id}>
                      <td>{t.name} <small>({t.rosterName})</small></td>
                      <td>
                        <select value={t.coachId} onChange={(e) => run(() => api.post(`/admin/teams/${t.id}/transfer`, { coachId: +e.target.value }), 'Team transferred.')}>
                          {coaches.data!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
          <section className="panel">
            <h2>Backup</h2>
            <p className="muted">Download everything (teams, matches, competitions) as JSON. PINs are not included.</p>
            <a className="btn" href="/api/admin/backup">Download backup</a>
          </section>
        </>
      ) : null}
    </>
  );
}

function LeagueSettingsPanel({ onSaved, onError }: { onSaved: (t: string) => void; onError: (t: string) => void }) {
  const { data, setData } = useApi<LeagueSettings>('/settings');
  const rulesets = useRulesets();
  if (!data) return null;
  const save = async (patch: Partial<LeagueSettings>) => {
    try {
      const next = await api.put<LeagueSettings>('/settings', { ...data, ...patch });
      setData(next);
      invalidateSettings();
      onSaved('League settings saved.');
    } catch (e) { onError((e as Error).message); }
  };
  return (
    <section className="panel">
      <h2><IconCog size={18} /> League</h2>
      <div className="field">
        <label>League name</label>
        <input defaultValue={data.leagueName} maxLength={60} onBlur={(e) => e.target.value.trim() && e.target.value !== data.leagueName && save({ leagueName: e.target.value.trim() })} style={{ maxWidth: 360 }} />
        <small>Shown in the top bar and on the login screen.</small>
      </div>
      <div className="card">
        <div className="section-mini"><IconScroll size={16} /> Rulesets</div>
        <p className="muted" style={{ margin: '0 0 0.5rem' }}>
          Team building, advancement, injuries and post-game rules live in rulesets. Each team picks one when it is created, and each competition only accepts teams built under its ruleset.
          {rulesets ? ` ${rulesets.filter((r) => !r.archived).length} active.` : ''}
        </p>
        <Link className="btn small" to="/rulesets">Manage rulesets</Link>
      </div>
    </section>
  );
}
