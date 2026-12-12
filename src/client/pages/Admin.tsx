import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, fmtDate, invalidateSettings, useApi, useRulesets } from '../util.tsx';
import { DISCORD_KINDS, EMAIL_KINDS, type DiscordKind, type EmailKind, type LeagueSettings } from '../../shared/config.ts';
import { PageHeader, type TeamSummary } from '../components/Ui.tsx';
import { IconCog, IconScroll } from '../art/Icons.tsx';

interface CoachRow { id: number; name: string; is_admin: number; created_at: string; teams: number; has_email: number }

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
      <PageHeader kicker={me?.name} title={me?.is_admin ? "Commissioner's office" : 'Account'} sub={me?.is_admin ? 'League settings, coaches, team ownership, email, Discord and backups.' : 'Your PIN, email and Discord.'} />
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <section className="panel">
        <h2>Change my PIN</h2>
        <div className="row">
          <input className="pin-input" style={{ maxWidth: 160, fontSize: '1.1rem' }} type="password" inputMode="numeric" placeholder="current" aria-label="Current PIN" value={own.oldPin} onChange={(e) => setOwn({ ...own, oldPin: e.target.value })} />
          <input className="pin-input" style={{ maxWidth: 160, fontSize: '1.1rem' }} type="password" inputMode="numeric" placeholder="new" aria-label="New PIN" value={own.newPin} onChange={(e) => setOwn({ ...own, newPin: e.target.value })} />
          <button onClick={() => run(() => api.post('/auth/pin', own), 'PIN changed.')}>Change PIN</button>
        </div>
      </section>
      <EmailPanel admin={!!me?.is_admin} onMsg={setMsg} />
      <DiscordIdPanel onMsg={setMsg} />
      {me?.is_admin ? (
        <>
          <LeagueSettingsPanel onSaved={(t) => setMsg({ ok: true, text: t })} onError={(t) => setMsg({ ok: false, text: t })} />
          <section className="panel">
            <h2>Coaches</h2>
            {!coaches.data ? <Loading error={coaches.error} /> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Name</th><th>Email</th><th>Joined</th><th className="c">Teams</th><th>Role</th><th>Reset PIN</th></tr></thead>
                  <tbody>
                    {coaches.data.map((c) => (
                      <tr key={c.id}>
                        <td>{c.name}</td>
                        <td>{c.has_email ? 'yes' : <span className="muted">—</span>}</td>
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
                            <input style={{ width: 90 }} inputMode="numeric" placeholder="new PIN" aria-label={`New PIN for ${c.name}`} value={pins[c.id] ?? ''} onChange={(e) => setPins({ ...pins, [c.id]: e.target.value.replace(/\D/g, '') })} />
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
                        <select aria-label={`Coach of ${t.name}`} value={t.coachId} onChange={(e) => run(() => api.post(`/admin/teams/${t.id}/transfer`, { coachId: +e.target.value }), 'Team transferred.')}>
                          {coaches.data!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
          <RulesReportsPanel onMsg={setMsg} />
          <MailStatusPanel />
          <DiscordPanel onMsg={setMsg} />
          <BackupPanel onMsg={setMsg} />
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

interface RulesReport {
  id: number; coachName: string; matchId: number | null; practiceId: number | null; message: string; status: 'open' | 'fixed';
  createdAt: string; teams: string; line: string | null; snapshot: unknown;
}

/** Rules problems coaches flagged on the virtual pitch, each with a copy of the board to pass on to whoever fixes the site. */
function RulesReportsPanel({ onMsg }: { onMsg: (m: { ok: boolean; text: string }) => void }) {
  const list = useApi<RulesReport[]>('/rules-reports');
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); onMsg({ ok: true, text: ok }); list.reload(); } catch (e) { onMsg({ ok: false, text: (e as Error).message }); }
  };
  const copy = async (r: RulesReport) => {
    const text = `Rules problem on the virtual pitch (report #${r.id}, ${r.teams}, by ${r.coachName}):\n${r.message}\n\n${r.line ? `Roll flagged: ${r.line}\n\n` : ''}Board snapshot:\n${JSON.stringify(r.snapshot)}`;
    try { await navigator.clipboard.writeText(text); onMsg({ ok: true, text: 'Copied: paste it to whoever looks after the site.' }); } catch { onMsg({ ok: false, text: 'Your browser would not copy. Use Download instead.' }); }
  };
  const download = (r: RulesReport) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `rules-report-${r.id}.json`; a.click(); URL.revokeObjectURL(url);
  };
  const open = list.data?.filter((r) => r.status === 'open').length ?? 0;
  return (
    <section className="panel">
      <h2>Rules problems from the pitch{open ? <span className="badge" style={{ marginLeft: '0.5rem' }}>{open} open</span> : null}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Coaches can press <b>Report a rules problem</b> on the virtual pitch when it works something out wrong. Each report keeps a copy of the pitch at that moment.
        Copy or download one and pass it to whoever looks after the site, so the rule gets fixed and a test added for it.
      </p>
      {!list.data ? <Loading error={list.error} /> : !list.data.length ? <p className="muted">No reports yet.</p> : (
        <div className="rules-reports">
          {list.data.map((r) => (
            <div key={r.id} className={`card rules-report${r.status === 'fixed' ? ' fixed' : ''}`}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>#{r.id} · {r.teams}</b>
                <small className="muted">{r.coachName} · {fmtDate(r.createdAt)} · {r.status === 'fixed' ? 'fixed' : 'open'}</small>
              </div>
              {r.line && <p className="rr-line">{r.line}</p>}
              <p className="rr-msg">{r.message}</p>
              <div className="btn-row">
                {r.matchId != null && <Link className="btn small ghost" to={`/matches/${r.matchId}/board`}>Open the pitch</Link>}
                {r.practiceId != null && <Link className="btn small ghost" to={`/practice/${r.practiceId}`}>Open the practice pitch</Link>}
                <button className="small" onClick={() => copy(r)}>Copy details</button>
                <button className="small ghost" onClick={() => download(r)}>Download</button>
                <button className="small ghost" onClick={() => run(() => api.put(`/rules-reports/${r.id}`, { status: r.status === 'fixed' ? 'open' : 'fixed' }), r.status === 'fixed' ? 'Reopened.' : 'Marked as fixed.')}>{r.status === 'fixed' ? 'Reopen' : 'Mark fixed'}</button>
                <button className="small ghost" onClick={() => confirm('Delete this report?') && run(() => api.del(`/rules-reports/${r.id}`), 'Report deleted.')}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

interface BackupInfo { name: string; kind: 'auto' | 'manual' | 'before-restore'; size: number; at: string }
const KIND: Record<BackupInfo['kind'], string> = { auto: 'Daily', manual: 'Made by hand', 'before-restore': 'Before a restore' };

function BackupPanel({ onMsg }: { onMsg: (m: { ok: boolean; text: string }) => void }) {
  const list = useApi<{ enabled: boolean; backups: BackupInfo[] }>('/admin/backups');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); onMsg({ ok: true, text: ok }); list.reload(); } catch (e) { onMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  };
  const restored = (r: { coaches: number; teams: number; loggedOut: boolean }) => {
    onMsg({ ok: true, text: `Restored: ${r.coaches} coaches and ${r.teams} teams. Everyone else needs to log in again.${r.loggedOut ? ' You are not in that backup, so you are logged out too.' : ''} Reloading…` });
    setTimeout(() => window.location.reload(), 1500);
  };
  const restore = async (b: BackupInfo) => {
    if (!confirm(`Put the whole league back to how it was on ${fmtWhen(b.at)}?\n\nEverything after that is undone. A copy of the league as it is now is saved first, so this can be undone.`)) return;
    setBusy(true);
    try { restored(await api.post(`/admin/backups/${b.name}/restore`)); } catch (e) { onMsg({ ok: false, text: (e as Error).message }); setBusy(false); }
  };
  const restoreFile = async (file: File) => {
    if (!confirm(`Replace the whole league with the contents of "${file.name}"?\n\nA copy of the league as it is now is saved first, so this can be undone.`)) return;
    setBusy(true);
    try { restored(await api.upload('/admin/restore', file)); } catch (e) { onMsg({ ok: false, text: (e as Error).message }); setBusy(false); }
  };
  return (
    <section className="panel">
      <h2>Backups</h2>
      {!list.data ? <Loading error={list.error} /> : !list.data.enabled ? (
        <p className="muted">Backups are not set up on this server.</p>
      ) : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>
            A full copy of the league is saved automatically once a day (the last 14 are kept), next to the league's database.
            Download one now and then to keep a copy somewhere else too.
          </p>
          <div className="btn-row" style={{ marginBottom: '0.7rem' }}>
            <button className="primary" disabled={busy} onClick={() => run(() => api.post('/admin/backups'), 'Backup saved.')}>Back up now</button>
            <label className={`btn${busy ? ' disabled' : ''}`}>
              Restore from a file…
              <input type="file" accept=".db" aria-label="Backup file to restore" style={{ display: 'none' }} disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restoreFile(f); }} />
            </label>
          </div>
          {list.data.backups.length === 0 ? <p className="muted">No backups yet. The first one is made within the hour.</p> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Saved</th><th>Kind</th><th className="r">Size</th><th /></tr></thead>
              <tbody>
                {list.data.backups.map((b) => (
                  <tr key={b.name}>
                    <td>{fmtWhen(b.at)}</td>
                    <td>{KIND[b.kind]}</td>
                    <td className="r">{fmtSize(b.size)}</td>
                    <td className="r">
                      <div className="btn-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        <a className="btn small ghost" href={`/api/admin/backups/${b.name}`} download>Download</a>
                        <button className="small danger" disabled={busy} onClick={() => restore(b)}>Restore</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </>
      )}
      <p className="muted" style={{ marginBottom: 0, fontSize: '0.85rem' }}>
        Want to read the data rather than restore it? <a href="/api/admin/backup">Download it as JSON</a> (PINs are not included).
      </p>
    </section>
  );
}

const fmtWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

interface Account { email: string; prefs: Record<EmailKind, boolean>; mailEnabled: boolean; discordId: string; discordEnabled: boolean }

/** Every coach: their email address and which emails they want. */
function EmailPanel({ admin, onMsg }: { admin: boolean; onMsg: (m: { ok: boolean; text: string }) => void }) {
  const acc = useApi<Account>('/account');
  const [email, setEmail] = useState<string | null>(null);
  if (!acc.data) return <section className="panel"><h2>Email</h2><Loading error={acc.error} /></section>;
  const a = acc.data;
  const value = email ?? a.email;
  // A preference toggle saves only that preference: an address still being typed is saved by its own button.
  const save = async (prefs: Partial<Record<EmailKind, boolean>> = {}, text = 'Email settings saved.', withEmail = true) => {
    try {
      acc.setData(await api.put<Account>('/account', withEmail ? { email: value, prefs } : { prefs }));
      if (withEmail) setEmail(null);
      onMsg({ ok: true, text });
    } catch (e) { onMsg({ ok: false, text: (e as Error).message }); }
  };
  const test = async () => {
    try { await api.post('/account/test-email'); onMsg({ ok: true, text: `Test email sent to ${a.email}. If it doesn't arrive in a few minutes, check the spam folder.` }); }
    catch (e) { onMsg({ ok: false, text: (e as Error).message }); }
  };
  const kinds = (Object.keys(EMAIL_KINDS) as EmailKind[]).filter((k) => admin || !EMAIL_KINDS[k].adminOnly);
  return (
    <section className="panel">
      <h2>Email</h2>
      {!a.mailEnabled && <div className="alert warn">Email isn't set up on this site yet{admin ? ' (see "Email" in the README)' : ''}. You can still save your address for when it is.</div>}
      <p className="muted">Used for result confirmations, fixtures, play-by reminders and resetting a forgotten PIN. Only the league sees it.</p>
      <div className="row">
        <input type="email" style={{ maxWidth: 320 }} placeholder="you@example.com" value={value} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" />
        <button onClick={() => save()} disabled={email === null || email === a.email}>Save address</button>
        {a.mailEnabled && a.email && <button className="small" onClick={test}>Send me a test</button>}
      </div>
      <div className="email-prefs">
        {kinds.map((k) => (
          <label key={k} className="row" style={{ margin: '6px 0', alignItems: 'flex-start' }}>
            <input type="checkbox" checked={a.prefs[k]} onChange={(e) => save({ [k]: e.target.checked }, `${EMAIL_KINDS[k].label}: ${e.target.checked ? 'on' : 'off'}.`, false)} />
            <span><b>{EMAIL_KINDS[k].label}</b> <small>— {EMAIL_KINDS[k].help}</small></span>
          </label>
        ))}
      </div>
    </section>
  );
}

/** Commissioner: is email working? */
function MailStatusPanel() {
  const s = useApi<{ enabled: boolean; describe: string | null; sent: number; lastError: { at: string; message: string } | null }>('/admin/email');
  if (!s.data) return null;
  const d = s.data;
  return (
    <section className="panel">
      <h2>Email delivery</h2>
      {d.enabled ? (
        <>
          <p>Sending through <b>{d.describe}</b>. {d.sent} email{d.sent === 1 ? '' : 's'} sent since the server started.</p>
          {d.lastError && <div className="alert error">Last failure ({fmtWhen(d.lastError.at)}): {d.lastError.message}</div>}
        </>
      ) : (
        <p className="muted">Off. Set SMTP_URL (or SMTP_HOST, SMTP_USER, SMTP_PASS), MAIL_FROM and SITE_URL on the server to turn it on. The README has the steps for a Gmail account.</p>
      )}
    </section>
  );
}

/** Every coach: their Discord user ID, so the league channel can @mention them. */
function DiscordIdPanel({ onMsg }: { onMsg: (m: { ok: boolean; text: string }) => void }) {
  const acc = useApi<Account>('/account');
  const [id, setId] = useState<string | null>(null);
  if (!acc.data) return null;
  const a = acc.data;
  if (!a.discordEnabled && !a.discordId) return null;
  const value = id ?? a.discordId;
  const save = async () => {
    try {
      acc.setData(await api.put<Account>('/account', { discordId: value }));
      setId(null);
      onMsg({ ok: true, text: value ? 'Discord ID saved: the league channel will @mention you when something needs you.' : 'Discord ID removed.' });
    } catch (e) { onMsg({ ok: false, text: (e as Error).message }); }
  };
  return (
    <section className="panel">
      <h2>Discord</h2>
      <p className="muted" style={{ marginTop: 0 }}>The league posts results, fixtures and reminders in its Discord channel. Add your Discord user ID to be @mentioned when something needs you, such as a result to confirm.</p>
      <div className="row">
        <input style={{ maxWidth: 260 }} inputMode="numeric" placeholder="e.g. 123456789012345678" value={value} onChange={(e) => setId(e.target.value.trim())} aria-label="Discord user ID" />
        <button onClick={save} disabled={id === null || id === a.discordId}>Save</button>
      </div>
      <details className="help-details">
        <summary>How do I find my Discord user ID?</summary>
        <ol>
          <li>In Discord, open <b>User Settings → Advanced</b> and turn on <b>Developer Mode</b>.</li>
          <li>Right-click your own name (on a phone: tap your profile, then the ⋯ menu) and choose <b>Copy User ID</b>.</li>
          <li>Paste the long number here. It is not your user name.</li>
        </ol>
      </details>
    </section>
  );
}

interface DiscordView {
  available: boolean; fromServer: boolean; connected: boolean; webhook: string | null;
  events: Record<DiscordKind, boolean>; sent: number; lastError: { at: string; message: string } | null; coachesWithId: number;
}

/** Commissioner: connect the league's Discord channel and choose what it hears about. */
function DiscordPanel({ onMsg }: { onMsg: (m: { ok: boolean; text: string }) => void }) {
  const d = useApi<DiscordView>('/admin/discord');
  const [url, setUrl] = useState('');
  if (!d.data) return null;
  const v = d.data;
  const put = async (body: Record<string, unknown>, text: string) => {
    try { d.setData(await api.put<DiscordView>('/admin/discord', body)); setUrl(''); onMsg({ ok: true, text }); }
    catch (e) { onMsg({ ok: false, text: (e as Error).message }); }
  };
  const test = async () => {
    try { await api.post('/admin/discord/test'); onMsg({ ok: true, text: 'Test message sent. It should appear in the channel within a few seconds.' }); setTimeout(d.reload, 1500); }
    catch (e) { onMsg({ ok: false, text: (e as Error).message }); }
  };
  return (
    <section className="panel">
      <h2>Discord channel</h2>
      {!v.available ? <p className="muted">Discord posting is turned off on this server.</p> : (
        <>
          {v.connected ? (
            <p style={{ marginTop: 0 }}>Posting to <code className="webhook">{v.webhook}</code>{v.fromServer ? ' (set on the server with DISCORD_WEBHOOK_URL)' : ''}. {v.sent} message{v.sent === 1 ? '' : 's'} posted since the server started. {v.coachesWithId} coach{v.coachesWithId === 1 ? ' has' : 'es have'} added a Discord ID for @mentions.</p>
          ) : (
            <p className="muted" style={{ marginTop: 0 }}>Not connected. In Discord, open the channel's settings → <b>Integrations</b> → <b>Webhooks</b> → <b>New Webhook</b>, name it, then <b>Copy Webhook URL</b> and paste it here.</p>
          )}
          {v.lastError && <div className="alert error">Last failure ({fmtWhen(v.lastError.at)}): {v.lastError.message}</div>}
          {!v.fromServer && (
            <div className="row">
              <input style={{ flex: '1 1 280px', minWidth: 0 }} placeholder="https://discord.com/api/webhooks/…" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Discord webhook URL" />
              <button className="primary" disabled={!url.trim()} onClick={() => put({ url }, 'Discord channel connected. Send a test to check it.')}>{v.connected ? 'Replace' : 'Connect'}</button>
              {v.connected && <button className="danger" onClick={() => confirm('Disconnect the Discord channel?') && put({ url: '' }, 'Discord channel disconnected.')}>Disconnect</button>}
            </div>
          )}
          {v.connected && <div className="btn-row" style={{ marginTop: '0.5rem' }}><button className="small" onClick={test}>Send a test message</button></div>}
          <div className="email-prefs">
            {(Object.keys(DISCORD_KINDS) as DiscordKind[]).map((k) => (
              <label key={k} className="row" style={{ margin: '6px 0', alignItems: 'flex-start' }}>
                <input type="checkbox" aria-label={`Post ${DISCORD_KINDS[k].label}`} checked={v.events[k]} onChange={(e) => put({ events: { [k]: e.target.checked } }, `Discord, ${DISCORD_KINDS[k].label.toLowerCase()}: ${e.target.checked ? 'on' : 'off'}.`)} />
                <span><b>{DISCORD_KINDS[k].label}</b> <small>— {DISCORD_KINDS[k].help}</small></span>
              </label>
            ))}
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>Keep the webhook URL private: anyone who has it can post in the channel. Only the start of it is shown here.</p>
        </>
      )}
    </section>
  );
}
