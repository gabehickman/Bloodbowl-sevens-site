import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, Modal, gp, useApi, useRulesets } from '../util.tsx';
import { allRosters } from '../../shared/rules.ts';
import { DEFAULT_SETTINGS, cleanSettings, teamsPerCoachLimit, type CompetitionSettings } from '../../shared/competition.ts';
import { formatOf } from '../../shared/stages.ts';
import { competitionEntryProblems } from '../../shared/rulesetCheck.ts';
import type { RulesetData } from '../../shared/ruleset.ts';
import { TIER_FORMAT_LABEL, allowedTiersText, tierAllowed, tierFormat, tierGroups, type TierFormat } from '../../shared/tiers.ts';
import { ScoringEditor, StageEditor, TemplatePicker, templateOf } from '../components/StageEditor.tsx';
import { Empty, PageHeader, TeamCrest } from '../components/Ui.tsx';
import { SeriesList } from './Series.tsx';
import { IconCalendar, IconFlag, IconPlus, IconScroll, IconSwords, IconTrophy } from '../art/Icons.tsx';
import { plural } from '../../shared/stages.ts';

interface CompListItem {
  id: number; name: string; format: string; status: string; settings: CompetitionSettings; teams: number;
  rulesetId: number | null; rulesetName: string | null;
}

export const FORMAT_LABEL: Record<string, string> = {
  league: 'League (round robin)',
  knockout: 'Knockout (single elimination)',
  open: 'Open league (play anyone, any time)',
  round_robin: 'Round robin in groups',
  swiss: 'Swiss tournament',
  ladder: 'Challenge ladder',
  single_elim: 'Knockout (single elimination)',
  double_elim: 'Double elimination',
  page: 'Page playoff',
  stepladder: 'Stepladder',
  staged: 'Multi-stage competition',
};
export const FORMAT_SHORT: Record<string, string> = {
  league: 'League', knockout: 'Knockout', open: 'Open league', round_robin: 'Groups', swiss: 'Swiss', ladder: 'Ladder',
  single_elim: 'Knockout', double_elim: 'Double elimination', page: 'Page playoff', stepladder: 'Stepladder', staged: 'Multi-stage',
};
const FORMAT_ICON: Record<string, typeof IconTrophy> = { league: IconCalendar, round_robin: IconCalendar, swiss: IconCalendar, knockout: IconTrophy, open: IconSwords, ladder: IconSwords };
export const STATUS_LABEL: Record<string, string> = { signup: 'Sign-ups open', active: 'In progress', finished: 'Finished' };

export function CompetitionsPage() {
  const { me } = useAuth();
  const { data, error } = useApi<CompListItem[]>('/competitions');
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<'all' | 'signup' | 'active' | 'finished'>('all');
  if (!data) return <Loading error={error} />;
  const list = data.filter((c) => filter === 'all' || c.status === filter);
  return (
    <>
      <PageHeader
        kicker="Leagues, cups & ladders"
        title="Competitions"
        sub="Each competition runs under one ruleset. Only teams built under that ruleset can join."
        actions={me?.is_admin ? <button className="primary" onClick={() => setCreating(true)}><IconPlus size={16} /> New competition</button> : null}
      />
      <div className="tabs">
        {(['all', 'signup', 'active', 'finished'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : STATUS_LABEL[f]} ({f === 'all' ? data.length : data.filter((c) => c.status === f).length})
          </button>
        ))}
      </div>
      {list.length === 0 && (
        <div className="panel">
          <Empty icon={<IconTrophy size={44} />}>
            No competitions here yet{me?.is_admin ? '. Create one and pick its ruleset.' : '. Ask the commissioner to set one up.'}
          </Empty>
        </div>
      )}
      <div className="grid cards">
        {list.map((c) => {
          const Icon = FORMAT_ICON[c.format] ?? IconTrophy;
          return (
            <Link key={c.id} to={`/competitions/${c.id}`} className={`card comp-card status-${c.status}`}>
              <div className="comp-icon"><Icon size={30} /></div>
              <div style={{ minWidth: 0 }}>
                <div className="title">{c.name}</div>
                <div className="sub">{FORMAT_SHORT[c.format] ?? c.format} · {c.rulesetName ?? 'No ruleset'}</div>
                <div className="meta">
                  <span className={`badge ${c.status === 'signup' ? 'green' : c.status === 'active' ? 'gold' : 'dark'}`}>{STATUS_LABEL[c.status] ?? c.status}</span>
                  <span className="badge">{c.settings.maxTeams ? `${c.teams}/${c.settings.maxTeams} teams` : plural(c.teams, 'team')}</span>
                  {c.settings.maxTeamValue ? <span className="badge">TV ≤ {gp(c.settings.maxTeamValue)}</span> : null}
                  {c.settings.minTeamValue ? <span className="badge">TV ≥ {gp(c.settings.minTeamValue)}</span> : null}
                  {c.settings.allowedTiers?.length ? <span className="badge">Some tiers only</span> : null}
                  <span className="badge">{teamsPerCoachLimit(c.settings) ? `${teamsPerCoachLimit(c.settings)} per coach` : 'Any number per coach'}</span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
      <SeriesList />
      {creating && <CompetitionForm onClose={() => setCreating(false)} />}
    </>
  );
}

export function CompetitionForm({ onClose, existing, teamsJoined = 0 }: {
  onClose: () => void;
  existing?: { id: number; name: string; format: string; status: string; settings: CompetitionSettings; rulesetId: number | null };
  teamsJoined?: number;
}) {
  const nav = useNavigate();
  const rulesets = useRulesets();
  const [name, setName] = useState(existing?.name ?? '');
  const [pickedRuleset, setRulesetId] = useState<string>(existing?.rulesetId ? String(existing.rulesetId) : '');
  const [s, setS] = useState<CompetitionSettings>(() => {
    const base = cleanSettings(existing?.settings ?? DEFAULT_SETTINGS);
    return { ...base, maxTeamsPerCoach: teamsPerCoachLimit(base) };
  });
  const stagesLocked = !!existing && existing.status !== 'signup';
  const [err, setErr] = useState('');
  if (!rulesets) return null;
  const usable = rulesets.filter((r) => !r.archived || String(r.id) === pickedRuleset);
  const rulesetId = pickedRuleset || (usable.length === 1 ? String(usable[0].id) : '');
  const ruleset = rulesets.find((r) => String(r.id) === rulesetId);
  const rosterChoices = allRosters().filter((r) => !ruleset?.allowedRosters.length || ruleset.allowedRosters.includes(r.id));
  const lockedRuleset = !!existing && teamsJoined > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!rulesetId) return setErr('Choose a ruleset.');
    try {
      const settings = { ...s, allowedRosters: s.allowedRosters.filter((id) => rosterChoices.some((r) => r.id === id)) };
      if (existing) {
        await api.put(`/competitions/${existing.id}`, { name, settings, rulesetId: +rulesetId });
        onClose();
        window.location.reload();
      } else {
        const r = await api.post<{ id: number }>('/competitions', { name, settings, rulesetId: +rulesetId });
        nav(`/competitions/${r.id}`);
      }
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title={existing ? 'Edit competition' : 'New competition'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="field"><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="e.g. Spring Sevens Cup" /></div>
          <div className="field">
            <label>Ruleset</label>
            <select value={rulesetId} onChange={(e) => setRulesetId(e.target.value)} disabled={lockedRuleset} required>
              <option value="">— choose a ruleset —</option>
              {usable.map((r) => <option key={r.id} value={r.id}>{r.name}{r.archived ? ' (archived)' : ''}</option>)}
            </select>
            {lockedRuleset && <small className="muted">Teams have joined, so the ruleset is locked.</small>}
          </div>
        </div>
        {ruleset && (
          <div className="card" style={{ marginBottom: '0.8rem' }}>
            <div className="section-mini"><IconScroll size={16} /> {ruleset.name}</div>
            <p className="muted" style={{ margin: 0 }}>{ruleset.description || 'No description.'} <Link to={`/rulesets/${ruleset.id}`} target="_blank">See the full ruleset</Link></p>
          </div>
        )}
        <div className="field"><label>Description / house rules</label><textarea rows={3} value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} /></div>
        <fieldset className="comp-section">
          <legend>Format: {FORMAT_LABEL[formatOf(s.stages)] ?? 'Custom'}</legend>
          {stagesLocked ? (
            <p className="muted" style={{ marginTop: 0 }}>The competition has started, so its stages are fixed.</p>
          ) : (
            <details open={!existing}>
              <summary>Start from a ready-made format</summary>
              <TemplatePicker current={templateOf(s.stages)} onPick={(stages, tiebreakers) => setS({ ...s, stages, ...(tiebreakers ? { tiebreakers } : {}) })} />
            </details>
          )}
          <StageEditor stages={s.stages} onChange={(stages) => setS({ ...s, stages })} teams={teamsJoined} locked={stagesLocked} />
        </fieldset>
        <fieldset className="comp-section">
          <legend>Scoring and tie-breakers</legend>
          <ScoringEditor s={s} setS={setS} />
        </fieldset>
        <div className="form-grid">
          <div className="field">
            <label>Teams per coach (0 = no limit)</label>
            <input className="num" type="number" min={0} max={20} value={s.maxTeamsPerCoach}
              onChange={(e) => setS({ ...s, maxTeamsPerCoach: Math.max(0, Math.floor(+e.target.value || 0)) })} />
          </div>
          <div className="field"><label>Max teams (0 = any)</label><input className="num" type="number" min={0} value={s.maxTeams} onChange={(e) => setS({ ...s, maxTeams: +e.target.value })} /></div>
          <div className="field"><label>Max TV in k (0 = none)</label><input className="num" type="number" min={0} step={10} value={s.maxTeamValue / 1000} onChange={(e) => setS({ ...s, maxTeamValue: Math.max(0, Math.round(+e.target.value || 0)) * 1000 })} /></div>
          <div className="field"><label>Min TV in k (0 = none)</label><input className="num" type="number" min={0} step={10} value={s.minTeamValue / 1000} onChange={(e) => setS({ ...s, minTeamValue: Math.max(0, Math.round(+e.target.value || 0)) * 1000 })} /></div>
        </div>
        <label className="check"><input type="checkbox" checked={s.requireConfirmation} onChange={(e) => setS({ ...s, requireConfirmation: e.target.checked })} /> <span>Opponent must confirm submitted results</span></label>
        <label className="check"><input type="checkbox" checked={s.tvCheckAtKickoff} onChange={(e) => setS({ ...s, tvCheckAtKickoff: e.target.checked })} /> <span>Check the Team Value cap before every game, not only on entry (a team over it can't play until it gets back under)</span></label>
        <label className="check"><input type="checkbox" checked={s.holdRounds} onChange={(e) => setS({ ...s, holdRounds: e.target.checked })} /> <span>Hold each round until the commissioner opens it (no playing ahead)</span></label>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="concession-limit">Suspend a team after this many concessions (0 = never)</label>
            <input id="concession-limit" className="num" type="number" min={0} max={20} value={s.concessionLimit}
              onChange={(e) => setS({ ...s, concessionLimit: Math.max(0, Math.min(20, Math.floor(+e.target.value || 0))) })} />
          </div>
        </div>
        <details style={{ marginTop: '0.4rem' }}>
          <summary><IconFlag size={14} /> Restrict team types ({s.allowedRosters.length ? `${s.allowedRosters.length} allowed` : `all ${rosterChoices.length} the ruleset allows`})</summary>
          <div className="row" style={{ marginTop: '0.6rem', flexWrap: 'wrap' }}>
            <span className="muted">Pick by league:</span>
            {[...new Set(rosterChoices.flatMap((r) => r.leagues))].sort().map((lg) => {
              const ids = rosterChoices.filter((r) => r.leagues.includes(lg)).map((r) => r.id);
              const all = ids.every((x) => s.allowedRosters.includes(x));
              return (
                <button type="button" key={lg} className={`small${all ? '' : ' ghost'}`} aria-pressed={all}
                  onClick={() => setS({ ...s, allowedRosters: all ? s.allowedRosters.filter((x) => !ids.includes(x)) : [...new Set([...s.allowedRosters, ...ids])] })}>
                  {lg} ({ids.length})
                </button>
              );
            })}
            {s.allowedRosters.length > 0 && <button type="button" className="small ghost" onClick={() => setS({ ...s, allowedRosters: [] })}>Allow all</button>}
          </div>
          <div className="pick-grid" style={{ marginTop: '0.6rem' }}>
            {rosterChoices.map((r) => {
              const on = s.allowedRosters.includes(r.id);
              return (
                <button type="button" key={r.id} className={`card${on ? ' selected' : ''}`} aria-pressed={on}
                  onClick={() => setS({ ...s, allowedRosters: on ? s.allowedRosters.filter((x) => x !== r.id) : [...s.allowedRosters, r.id] })}>
                  <TeamCrest rosterId={r.id} size={40} />
                  <div className="title">{r.name}</div>
                </button>
              );
            })}
          </div>
        </details>
        <TierLimits s={s} setS={setS} format={tierFormat(ruleset ?? { playersOnPitch: 7 })} rosterIds={rosterChoices.map((r) => r.id)} />
        {ruleset && entryProblems(ruleset, s).map((p) => <div key={p} className="alert warn" style={{ marginTop: '0.6rem' }}>{p}</div>)}
        {err && <div className="alert error" style={{ marginTop: '0.8rem' }}>{err}</div>}
        <div className="btn-row" style={{ marginTop: '0.9rem' }}><button className="primary">{existing ? 'Save' : 'Create competition'}</button></div>
      </form>
    </Modal>
  );
}

const entryProblems = (ruleset: RulesetData, s: CompetitionSettings) => competitionEntryProblems(ruleset, s);

/** Which tiers of the league's tier list may enter, and a Team Value cap for each. */
function TierLimits({ s, setS, format, rosterIds }: { s: CompetitionSettings; setS: (s: CompetitionSettings) => void; format: TierFormat; rosterIds: string[] }) {
  const groups = tierGroups(format).map((g) => ({ ...g, rosterIds: g.rosterIds.filter((id) => rosterIds.includes(id)) }));
  const capped = Object.keys(s.tierMaxTeamValue).length;
  const summary = [
    s.allowedTiers.length ? allowedTiersText(format, s.allowedTiers) : 'every tier',
    capped ? `${capped} tier cap${capped > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' · ');
  const toggle = (t: number) => {
    const all = groups.map((g) => g.tier ?? 0);
    const cur = s.allowedTiers.length ? s.allowedTiers : all;
    const next = cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t];
    setS({ ...s, allowedTiers: next.length === all.length ? [] : next.sort((a, b) => a - b) });
  };
  return (
    <details style={{ marginTop: '0.4rem' }}>
      <summary><IconFlag size={14} /> Tiers and Team Value by tier ({summary})</summary>
      <p className="muted" style={{ margin: '0.5rem 0' }}>
        Uses the league's <Link to="/tiers" target="_blank">{TIER_FORMAT_LABEL[format]} tier list</Link>. Untick a tier to keep it out. A tier's own cap replaces the Max TV above (leave 0 to use it), so weaker tiers can be allowed a higher Team Value.
      </p>
      <div className="tier-limits">
        {groups.map((g) => {
          const t = g.tier ?? 0;
          const on = tierAllowed(s, g.tier);
          return (
            <div key={t} className="card">
              <label className="check"><input type="checkbox" checked={on} onChange={() => toggle(t)} aria-label={`${g.name} may enter`} /> <span><b>{g.name}</b> <small className="muted">{g.rosterIds.length} team type{g.rosterIds.length === 1 ? '' : 's'}</small></span></label>
              {g.tier != null && on && (
                <div className="field" style={{ margin: 0 }}>
                  <label>Max TV in k for {g.name}</label>
                  <input className="num" type="number" min={0} step={10} aria-label={`Max TV for ${g.name}`} value={(s.tierMaxTeamValue[g.tier] ?? 0) / 1000}
                    onChange={(e) => {
                      const caps = { ...s.tierMaxTeamValue };
                      const v = Math.max(0, Math.round(+e.target.value || 0)) * 1000;
                      if (v) caps[g.tier!] = v; else delete caps[g.tier!];
                      setS({ ...s, tierMaxTeamValue: caps });
                    }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}
