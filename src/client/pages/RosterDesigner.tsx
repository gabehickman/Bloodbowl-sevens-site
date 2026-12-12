/**
 * Home-brew and mixed team types. A coach designs one (from scratch, or by taking positions from
 * several official teams) and sends it to the commissioner; once approved, any coach can draft a
 * team from it, wherever a ruleset allows it.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, gp } from '../util.tsx';
import { ROSTERS, SKILL_CATEGORIES, getRoster } from '../../shared/rules.ts';
import { cleanCustomRoster, customRosterErrors, originsOf } from '../../shared/customRoster.ts';
import type { Position, TeamRoster } from '../../shared/types.ts';
import { PageHeader, TeamCrest } from '../components/Ui.tsx';
import { reloadRosters, type CustomRoster } from '../rosters.ts';

const STATUS: Record<string, { label: string; badge: string }> = {
  pending: { label: 'Waiting for the commissioner', badge: 'gold' },
  approved: { label: 'Approved', badge: 'green' },
  rejected: { label: 'Sent back', badge: 'dark' },
};

/** The home-brew section of the Teams page: every team type this coach can see, and the commissioner's approvals. */
export function CustomRosterList() {
  const { me } = useAuth();
  const [list, setList] = useState<CustomRoster[] | null>(null);
  const [err, setErr] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const load = () => reloadRosters().then(setList, (e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, []);
  const act = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); await load(); } catch (e) { setErr((e as Error).message); } };
  if (!list) return null;
  const num = (r: CustomRoster) => r.id.replace('custom-', '');
  return (
    <section className="panel" style={{ marginTop: '1.2rem' }}>
      <div className="panel-head">
        <h2>Home-brew team types</h2>
        <Link className="btn small" to="/rosters/new">Design a team type</Link>
      </div>
      <p className="muted">Design your own team, or mix positions from several official teams. The commissioner approves a design before anyone can draft it.</p>
      {err && <div className="alert error">{err}</div>}
      {list.length === 0 ? <p className="muted">No home-brew team types yet.</p> : (
        <ul className="custom-roster-list">
          {list.map((r) => {
            const mine = r.custom.ownerId === me?.id;
            const origins = originsOf(r);
            return (
              <li key={r.id} className="card">
                <TeamCrest rosterId={r.id} size={40} />
                <div style={{ minWidth: 0, flex: '1 1 14rem' }}>
                  <div className="title">{r.name} <span className={`badge ${STATUS[r.custom.status].badge}`}>{STATUS[r.custom.status].label}</span></div>
                  <div className="muted">by {r.custom.ownerName} · {r.positions.length} positions · re-roll {gp(r.rerollCost)}{origins.length > 1 ? ` · mixed: ${origins.join(', ')}` : ''}{r.inUse ? ' · in use' : ''}</div>
                  {r.custom.reviewNote && <div className="muted">Commissioner: “{r.custom.reviewNote}”</div>}
                </div>
                <div className="btn-row">
                  <Link className="btn small ghost" to={`/rosters/${num(r)}`}>{(mine || me?.is_admin) && !r.inUse ? 'Edit' : 'View'}</Link>
                  {me?.is_admin && r.custom.status === 'pending' && (
                    <>
                      <input value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} placeholder="Note (optional)" aria-label={`Note for ${r.name}`} style={{ width: '10rem' }} />
                      <button className="small primary" onClick={() => act(() => api.post(`/custom-rosters/${num(r)}/review`, { approve: true, note: notes[r.id] ?? '' }))}>Approve</button>
                      <button className="small ghost" onClick={() => act(() => api.post(`/custom-rosters/${num(r)}/review`, { approve: false, note: notes[r.id] ?? '' }))}>Send back</button>
                    </>
                  )}
                  {(mine || me?.is_admin) && !r.inUse && (
                    <button className="small danger" onClick={() => confirm(`Delete ${r.name}?`) && act(() => api.del(`/custom-rosters/${num(r)}`))}>Delete</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const blankPosition = (): Position => ({
  id: '', name: '', max: 16, cost: 50_000, ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [], primary: ['G'], secondary: ['A', 'S'], keywords: ['Lineman'], bigGuy: false,
});
const blank = (): TeamRoster => ({ id: '', name: '', leagues: ['Home-brew'], specialRules: [], rerollCost: 60_000, apothecary: true, positions: [blankPosition()], notes: '' });
const csv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function RosterDesignerPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const [r, setR] = useState<TeamRoster | null>(id ? null : blank());
  const [meta, setMeta] = useState<CustomRoster | null>(null);
  const [err, setErr] = useState('');
  const [from, setFrom] = useState({ team: '', position: '' });
  // text fields are kept as typed, so commas can be entered
  const [skillText, setSkillText] = useState<string[]>(id ? [] : ['']);
  useEffect(() => {
    if (!id) return;
    reloadRosters().then((list) => {
      const found = list.find((x) => x.id === `custom-${id}`);
      if (!found) { setErr('Team type not found.'); return; }
      setMeta(found);
      setR(found);
      setSkillText(found.positions.map((p) => p.skills.join(', ')));
    }, (e) => setErr((e as Error).message));
  }, [id]);
  if (!r) return <Loading error={err || undefined} />;
  const canEdit = !meta || ((meta.custom.ownerId === me?.id || !!me?.is_admin) && !meta.inUse);
  const cleaned = cleanCustomRoster({ ...r, positions: r.positions.map((p, i) => ({ ...p, skills: csv(skillText[i] ?? '') })) }, r.id || 'custom-new');
  const errors = customRosterErrors(cleaned);
  const setPos = (i: number, patch: Partial<Position>) => setR({ ...r, positions: r.positions.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const addPositions = (ps: Position[], origin?: string) => {
    setR({ ...r, positions: [...r.positions, ...ps.map((p) => ({ ...p, origin: origin ?? p.origin }))].slice(0, 16) });
    setSkillText([...skillText, ...ps.map((p) => p.skills.join(', '))].slice(0, 16));
  };
  const removePos = (i: number) => { setR({ ...r, positions: r.positions.filter((_, j) => j !== i) }); setSkillText(skillText.filter((_, j) => j !== i)); };
  const save = async () => {
    setErr('');
    try {
      const res = meta
        ? await api.put<{ status: string }>(`/custom-rosters/${id}`, { roster: cleaned })
        : await api.post<{ id: string; status: string }>('/custom-rosters', { roster: cleaned });
      await reloadRosters();
      alert(res.status === 'approved' ? 'Saved. Coaches can draft it now.' : 'Sent to the commissioner for approval.');
      nav('/teams');
    } catch (e) { setErr((e as Error).message); }
  };
  const sourceTeam = from.team ? getRoster(from.team) : undefined;
  const cats = (list: string[], set: (next: string[]) => void, label: string) => (
    <div className="cat-picks" role="group" aria-label={label}>
      {SKILL_CATEGORIES.map((c) => (
        <label key={c.code} className="check" title={c.name}>
          <input type="checkbox" disabled={!canEdit} checked={list.includes(c.code)} onChange={(e) => set(e.target.checked ? [...list, c.code] : list.filter((x) => x !== c.code))} />
          <span>{c.code}</span>
        </label>
      ))}
    </div>
  );
  const numField = (label: string, value: number, set: (n: number) => void, min: number, max: number, step = 1) => (
    <div className="field"><label>{label}</label><input className="num" type="number" min={min} max={max} step={step} value={value} disabled={!canEdit} onChange={(e) => set(Math.round(+e.target.value || 0))} /></div>
  );
  return (
    <>
      <PageHeader
        kicker={<Link to="/teams">Home-brew team types</Link>}
        title={meta ? r.name || 'Team type' : 'Design a team type'}
        sub={meta ? <span className={`badge ${STATUS[meta.custom.status].badge}`}>{STATUS[meta.custom.status].label}</span> : <span className="muted">Start from scratch, or take positions from official teams to make a mixed team.</span>}
      />
      {meta?.inUse && <div className="alert">Teams have been drafted from this team type, so it can no longer change.</div>}
      {err && <div className="alert error">{err}</div>}
      <section className="panel">
        <h2>The team</h2>
        <div className="form-grid">
          <div className="field"><label>Name</label><input value={r.name} disabled={!canEdit} maxLength={40} onChange={(e) => setR({ ...r, name: e.target.value })} /></div>
          <div className="field"><label>Re-roll cost (k)</label><input className="num" type="number" min={10} max={200} step={5} value={r.rerollCost / 1000} disabled={!canEdit} onChange={(e) => setR({ ...r, rerollCost: Math.round(+e.target.value || 0) * 1000 })} /></div>
          <div className="field"><label>Shared Big Guy limit (blank = none)</label><input className="num" type="number" min={0} max={6} value={r.bigGuyLimit ?? ''} disabled={!canEdit} onChange={(e) => setR({ ...r, bigGuyLimit: e.target.value === '' ? undefined : +e.target.value })} /></div>
          <div className="field"><label>League</label><input value={r.leagues.join(', ')} disabled={!canEdit} onChange={(e) => setR({ ...r, leagues: csv(e.target.value) })} placeholder="Home-brew" /></div>
          <div className="field"><label>Special rules</label><input value={r.specialRules.join(', ')} disabled={!canEdit} onChange={(e) => setR({ ...r, specialRules: csv(e.target.value) })} placeholder="e.g. Team Captain" /></div>
        </div>
        <label className="check"><input type="checkbox" checked={r.apothecary} disabled={!canEdit} onChange={(e) => setR({ ...r, apothecary: e.target.checked })} /> <span>May hire an apothecary</span></label>
        <div className="field"><label>Notes for the commissioner</label><textarea rows={2} value={r.notes ?? ''} disabled={!canEdit} maxLength={1000} onChange={(e) => setR({ ...r, notes: e.target.value })} /></div>
      </section>

      <section className="panel">
        <h2>Positions ({r.positions.length}/16)</h2>
        {r.positions.map((p, i) => (
          <div key={i} className="card position-editor">
            <div className="row">
              <input value={p.name} disabled={!canEdit} placeholder="Position name" aria-label={`Position ${i + 1} name`} maxLength={40} onChange={(e) => setPos(i, { name: e.target.value })} style={{ flex: '1 1 12rem', width: 'auto' }} />
              {p.origin && <span className="badge">from {getRoster(p.origin)?.name ?? p.origin}</span>}
              {canEdit && <button type="button" className="small ghost" onClick={() => removePos(i)} aria-label={`Remove ${p.name || `position ${i + 1}`}`}>✕</button>}
            </div>
            <div className="stat-grid">
              {numField('0 – max', p.max, (n) => setPos(i, { max: n }), 1, 16)}
              <div className="field"><label>Cost (k)</label><input className="num" type="number" min={0} max={400} step={5} value={p.cost / 1000} disabled={!canEdit} onChange={(e) => setPos(i, { cost: Math.round(+e.target.value || 0) * 1000 })} /></div>
              {numField('MA', p.ma, (n) => setPos(i, { ma: n }), 1, 9)}
              {numField('ST', p.st, (n) => setPos(i, { st: n }), 1, 8)}
              {numField('AG +', p.ag, (n) => setPos(i, { ag: n }), 1, 6)}
              <div className="field"><label>PA + (0 = none)</label><input className="num" type="number" min={0} max={6} value={p.pa ?? 0} disabled={!canEdit} onChange={(e) => setPos(i, { pa: +e.target.value || null })} /></div>
              {numField('AV +', p.av, (n) => setPos(i, { av: n }), 3, 12)}
            </div>
            <div className="field"><label>Skills and traits (comma between)</label><input value={skillText[i] ?? ''} disabled={!canEdit} aria-label={`Position ${i + 1} skills`} onChange={(e) => setSkillText(skillText.map((t, j) => (j === i ? e.target.value : t)))} placeholder="e.g. Block, Dodge" /></div>
            <div className="row" style={{ flexWrap: 'wrap', gap: '0.8rem' }}>
              <span className="muted">Primary</span>{cats(p.primary, (next) => setPos(i, { primary: next }), `Position ${i + 1} primary skills`)}
              <span className="muted">Secondary</span>{cats(p.secondary, (next) => setPos(i, { secondary: next }), `Position ${i + 1} secondary skills`)}
            </div>
            <div className="row">
              <label className="check"><input type="checkbox" disabled={!canEdit} checked={!!p.keywords?.includes('Lineman')} onChange={(e) => setPos(i, { keywords: e.target.checked ? [...(p.keywords ?? []), 'Lineman'] : (p.keywords ?? []).filter((k) => k !== 'Lineman') })} /> <span>Lineman</span></label>
              <label className="check"><input type="checkbox" disabled={!canEdit} checked={!!p.bigGuy} onChange={(e) => setPos(i, { bigGuy: e.target.checked, keywords: e.target.checked ? [...(p.keywords ?? []).filter((k) => k !== 'Big Guy'), 'Big Guy'] : (p.keywords ?? []).filter((k) => k !== 'Big Guy') })} /> <span>Big Guy</span></label>
            </div>
          </div>
        ))}
        {canEdit && r.positions.length < 16 && (
          <div className="card">
            <div className="section-mini">Add a position</div>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="small" onClick={() => addPositions([blankPosition()])}>+ A new position</button>
              <span className="muted">or take one from an official team:</span>
              <select value={from.team} onChange={(e) => setFrom({ team: e.target.value, position: '' })} aria-label="Official team" style={{ width: 'auto' }}>
                <option value="">— team —</option>
                {ROSTERS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {sourceTeam && (
                <select value={from.position} onChange={(e) => setFrom({ ...from, position: e.target.value })} aria-label="Official position" style={{ width: 'auto' }}>
                  <option value="">— position —</option>
                  {sourceTeam.positions.map((p) => <option key={p.id} value={p.id}>{p.name} ({gp(p.cost)})</option>)}
                </select>
              )}
              <button type="button" className="small" disabled={!from.position} onClick={() => { const p = sourceTeam?.positions.find((x) => x.id === from.position); if (p) addPositions([p], from.team); setFrom({ ...from, position: '' }); }}>Add it</button>
              {sourceTeam && !meta && r.positions.length <= 1 && !r.positions[0]?.name && (
                <button type="button" className="small ghost" onClick={() => { setR({ ...r, rerollCost: sourceTeam.rerollCost, apothecary: sourceTeam.apothecary, positions: sourceTeam.positions.map((p) => ({ ...p, origin: sourceTeam.id })) }); setSkillText(sourceTeam.positions.map((p) => p.skills.join(', '))); }}>Start from the whole {sourceTeam.name} team</button>
              )}
            </div>
          </div>
        )}
      </section>

      {canEdit && (
        <section className="panel">
          {errors.length > 0 ? (
            <div className="alert warn">Before it can be sent: <ul>{errors.map((e, k) => <li key={k}>{e}</li>)}</ul></div>
          ) : <div className="alert ok">{me?.is_admin ? 'Ready to save. As commissioner, your designs are approved at once.' : 'Ready to send to the commissioner.'}</div>}
          <div className="btn-row">
            <button className="primary" disabled={errors.length > 0} onClick={save}>{me?.is_admin ? 'Save' : meta ? 'Send the changes for approval' : 'Send for approval'}</button>
            <Link className="btn ghost" to="/teams">Cancel</Link>
          </div>
        </section>
      )}
    </>
  );
}
