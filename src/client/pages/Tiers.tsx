/**
 * The league's tier lists. Everyone can read them; the commissioner moves team types between
 * tiers, renames, adds and removes tiers, and can go back to the official GW list.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { getRoster } from '../../shared/rules.ts';
import {
  MAX_TIERS, TIER_FORMATS, TIER_FORMAT_LABEL, officialTier, tierGroups, tierLists,
  type TierFormat, type TierLists,
} from '../../shared/tiers.ts';
import { PageHeader, TeamCrest } from '../components/Ui.tsx';
import { reloadTiers } from '../rosters.ts';

const copy = (l: TierLists): TierLists => JSON.parse(JSON.stringify(l));

export function TiersPage() {
  const { me } = useAuth();
  const admin = !!me?.is_admin;
  const [format, setFormat] = useState<TierFormat>('sevens');
  const [draft, setDraft] = useState<TierLists>(() => copy(tierLists()));
  const [msg, setMsg] = useState<{ ok?: string; err?: string; warn?: string[] }>({});
  const list = draft[format];
  const changed = JSON.stringify(draft) !== JSON.stringify(tierLists());
  const update = (fn: (l: TierLists) => void) => { const next = copy(draft); fn(next); setDraft(next); setMsg({}); };

  const move = (rosterId: string, tier: number | null) => update((l) => {
    const official = officialTier(format, rosterId);
    if (tier === official && official != null && official <= l[format].names.length) delete l[format].of[rosterId];
    else l[format].of[rosterId] = tier;
  });
  const addTier = () => update((l) => { l[format].names.push(`Tier ${l[format].names.length + 1}`); });
  const removeLast = () => update((l) => {
    const n = l[format].names.length;
    for (const id of tierGroups(format, l)[n - 1].rosterIds) l[format].of[id] = null;
    l[format].names.pop();
  });
  const reset = () => update((l) => { l[format] = { names: ['Tier 1', 'Tier 2', 'Tier 3', 'Tier 4'], of: {} }; });
  const save = async () => {
    try {
      const res = await api.put<{ lists: TierLists; warnings: string[] }>('/tiers', { lists: draft });
      await reloadTiers();
      setDraft(copy(res.lists));
      setMsg({ ok: 'Tier lists saved.', warn: res.warnings });
    } catch (e) { setMsg({ err: (e as Error).message }); }
  };

  const groups = tierGroups(format, draft);
  return (
    <>
      <PageHeader
        kicker={<Link to="/rulesets">League rules</Link>}
        title="Tier lists"
        sub={<span>How strong each team type is, for Sevens and for eleven-a-side. Competitions can take only some tiers, or cap Team Value by tier. They start as the official GW lists{admin ? '; move team types to suit your league' : ''}.</span>}
      />
      <div className="tabs">
        {TIER_FORMATS.map((f) => (
          <button key={f} className={format === f ? 'active' : ''} onClick={() => setFormat(f)}>{TIER_FORMAT_LABEL[f]}</button>
        ))}
      </div>
      {msg.err && <div className="alert error">{msg.err}</div>}
      {msg.ok && <div className="alert ok">{msg.ok}</div>}
      {msg.warn && msg.warn.length > 0 && <div className="alert warn">No team could now enter: <ul>{msg.warn.map((w) => <li key={w}>{w}</li>)}</ul></div>}
      {admin && (
        <div className="btn-row" style={{ margin: '0.8rem 0' }}>
          <button className="primary" disabled={!changed} onClick={save}>Save tier lists</button>
          <button className="small" disabled={list.names.length >= MAX_TIERS} onClick={addTier}>+ Add a tier</button>
          <button className="small ghost" disabled={list.names.length <= 1} onClick={removeLast}>Remove {list.names[list.names.length - 1]}</button>
          <button className="small ghost" onClick={reset}>Back to the official {TIER_FORMAT_LABEL[format]} list</button>
          {changed && <span className="badge gold">Not saved yet</span>}
        </div>
      )}
      <div className="tier-board">
        {groups.map((g) => (
          <section key={g.tier ?? 'none'} className="panel tier-col">
            <div className="panel-head">
              {admin && g.tier != null ? (
                <input value={list.names[g.tier - 1]} aria-label={`Name of tier ${g.tier}`} maxLength={30}
                  onChange={(e) => update((l) => { l[format].names[g.tier! - 1] = e.target.value; })} />
              ) : <h2>{g.name}</h2>}
              <span className="muted">{g.rosterIds.length}</span>
            </div>
            {g.rosterIds.length === 0 ? <p className="muted">No team types.</p> : (
              <ul className="tier-list">
                {g.rosterIds.map((id) => {
                  const r = getRoster(id)!;
                  const official = officialTier(format, id);
                  const moved = id in list.of && list.of[id] !== official;
                  return (
                    <li key={id}>
                      <TeamCrest rosterId={id} size={26} />
                      <span className="tier-name">
                        {r.name}
                        {r.custom && <span className="badge">home-brew</span>}
                        {moved && <small className="muted"> (official: {official == null ? 'none' : `tier ${official}`})</small>}
                      </span>
                      {admin && (
                        <select aria-label={`Tier for ${r.name}`} value={g.tier ?? ''} onChange={(e) => move(id, e.target.value ? Number(e.target.value) : null)}>
                          {list.names.map((n, i) => <option key={i} value={i + 1}>{n}</option>)}
                          <option value="">No tier</option>
                        </select>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
      {!admin && <p className="muted">Only the commissioner can change the tier lists.</p>}
    </>
  );
}
