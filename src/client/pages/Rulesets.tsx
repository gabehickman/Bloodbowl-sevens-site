import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Errors, Loading, Modal, gp, invalidateRulesets, useApi, type RulesetInfo } from '../util.tsx';
import { allRosters, SKILLS, categoryName } from '../../shared/rules.ts';
import { PRESETS, PRESET_IDS, type PresetId, type RulesetData } from '../../shared/ruleset.ts';
import { changeProblems, checkRuleset } from '../../shared/rulesetCheck.ts';
import { IconPlus, IconScroll } from '../art/Icons.tsx';
import { Empty, PageHeader, TeamCrest } from '../components/Ui.tsx';
import { plural } from '../../shared/stages.ts';

const PROGRESSION_LABEL = { spp: 'BB2025 Star Player Points', sevens: 'Sevens: one skill per team per game', none: 'No advancement' };
const INJURY_LABEL = { sevens: 'Sevens (Badly Hurt / Seriously Hurt / Dead)', core: 'Core casualty table (Niggling & Lasting Injuries)' };

export function RulesetFacts({ r }: { r: RulesetData }) {
  return (
    <div className="ruleset-facts">
      <span className="badge dark">{gp(r.budget)} draft</span>
      <span className="badge">{r.minPlayers}–{r.maxPlayers} players</span>
      {r.maxNonLinemen != null && <span className="badge">≤{r.maxNonLinemen} non-Linemen</span>}
      <span className={`badge ${r.progression === 'spp' ? 'green' : r.progression === 'sevens' ? 'gold' : ''}`}>
        {r.progression === 'spp' ? 'SPP' : r.progression === 'sevens' ? 'Sevens skills' : 'No progression'}
      </span>
      <span className="badge">{r.injuries === 'sevens' ? 'Sevens injuries' : 'Casualty table'}</span>
      <span className="badge">Re-rolls {r.rerollPricing === 'flat' ? gp(r.rerollFlatCost) : 'roster price'}{r.rerollDoubleAfterDraft ? ' ×2 later' : ''}</span>
      {r.allowedRosters.length > 0 && <span className="badge red">{r.allowedRosters.length} team types only</span>}
    </div>
  );
}

export function RulesetsPage() {
  const { me } = useAuth();
  const { data, error, reload } = useApi<RulesetInfo[]>('/rulesets');
  const [creating, setCreating] = useState(false);
  if (!data) return <Loading error={error} />;
  const active = data.filter((r) => !r.archived);
  const archived = data.filter((r) => r.archived);
  return (
    <>
      <PageHeader
        kicker="League rules"
        title="Rulesets"
        sub={<span>Every team is built under one ruleset, and competitions only accept teams with theirs.</span>}
        actions={<>
          <Link className="btn" to="/tiers">Tier lists</Link>
          {me?.is_admin && <button className="primary" onClick={() => setCreating(true)}><IconPlus size={18} /> New ruleset</button>}
        </>}
      />
      <div className="grid cards">
        {active.map((r) => <RulesetCard key={r.id} r={r} />)}
      </div>
      {archived.length > 0 && (
        <>
          <h2 className="section-title">Archived</h2>
          <div className="grid cards">{archived.map((r) => <RulesetCard key={r.id} r={r} />)}</div>
        </>
      )}
      {creating && <NewRulesetModal existing={data} onClose={() => { setCreating(false); reload(); }} />}
    </>
  );
}

function RulesetCard({ r }: { r: RulesetInfo }) {
  return (
    <Link to={`/rulesets/${r.id}`} className="card paper panel" style={{ margin: 0 }}>
      <div className="row between nowrap" style={{ alignItems: 'flex-start' }}>
        <div className="title" style={{ fontFamily: 'var(--display)', fontSize: '1.5rem', color: '#5e0e0e' }}>{r.name}</div>
        <IconScroll size={28} />
      </div>
      <p className="muted" style={{ margin: '0.3rem 0 0', fontSize: '0.9rem' }}>{r.description || PRESETS[r.base]?.description}</p>
      <RulesetFacts r={r} />
      <div className="row" style={{ marginTop: '0.6rem', gap: '0.3rem' }}>
        <span className="badge">{plural(r.usage.teams, 'team')}</span>
        <span className="badge">{plural(r.usage.competitions, 'competition')}</span>
        {r.archived && <span className="badge red">Archived</span>}
      </div>
    </Link>
  );
}

function NewRulesetModal({ existing, onClose }: { existing: RulesetInfo[]; onClose: () => void }) {
  const nav = useNavigate();
  const [source, setSource] = useState<string>('preset:sevens-spp');
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const create = async () => {
    setErrors([]);
    const [kind, id] = source.split(':');
    const base = kind === 'preset' ? PRESETS[id as PresetId] : existing.find((r) => r.id === Number(id))!;
    try {
      const r = await api.post<{ id: number }>('/rulesets', {
        ...(kind === 'preset' ? { preset: id } : { copyFrom: Number(id) }),
        name: name.trim() || `${base.name} (custom)`,
      });
      invalidateRulesets();
      nav(`/rulesets/${r.id}?edit=1`);
    } catch (e) {
      setErrors(e instanceof ApiError && Array.isArray(e.details) ? (e.details as string[]) : [(e as Error).message]);
    }
  };
  return (
    <Modal title="New ruleset" onClose={onClose}>
      <p className="muted">Start from a preset or copy an existing ruleset, then change anything you like.</p>
      <div className="stack" style={{ marginBottom: '0.8rem' }}>
        {PRESET_IDS.map((id) => (
          <label key={id} className={`card${source === `preset:${id}` ? ' selected' : ''}`} style={{ cursor: 'pointer' }}>
            <span className="check" style={{ padding: 0 }}>
              <input type="radio" name="src" checked={source === `preset:${id}`} onChange={() => setSource(`preset:${id}`)} />
              <span><b>{PRESETS[id].name}</b><small>{PRESETS[id].description}</small></span>
            </span>
          </label>
        ))}
        {existing.length > 0 && (
          <label className="field" style={{ margin: 0 }}>
            <span>…or copy an existing ruleset</span>
            <select value={source.startsWith('copy:') ? source : ''} onChange={(e) => e.target.value && setSource(e.target.value)}>
              <option value="">— choose —</option>
              {existing.map((r) => <option key={r.id} value={`copy:${r.id}`}>{r.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Winter Sevens house rules" />
      </label>
      <Errors list={errors} />
      <div className="btn-row"><button className="primary" onClick={create}>Create and edit</button><button onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

// ------------------------------------------------------------------ detail / editor

export function RulesetPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const { data, error, reload } = useApi<RulesetInfo>(`/rulesets/${id}`);
  const [editing, setEditing] = useState(() => new URLSearchParams(location.search).has('edit'));
  const [draft, setDraft] = useState<RulesetData | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (data) setDraft(structuredClone(data)); }, [data]);
  if (!data || !draft) return <Loading error={error} />;
  const admin = !!me?.is_admin;
  const r = editing ? draft : data;
  const set = <K extends keyof RulesetData>(k: K, v: RulesetData[K]) => setDraft({ ...draft, [k]: v });

  const live = checkRuleset(draft);
  const liveErrors = [...live.errors, ...changeProblems(data, draft, data.usage.teams).errors];
  const save = async () => {
    setErrors([]); setMsg('');
    try {
      const r = await api.put<{ warnings?: string[] }>(`/rulesets/${data.id}`, draft);
      invalidateRulesets();
      setEditing(false);
      setMsg(r.warnings?.length ? `Ruleset saved. Worth a look: ${r.warnings.join(' ')}` : 'Ruleset saved.');
      reload();
    } catch (e) {
      setErrors(e instanceof ApiError && Array.isArray(e.details) ? (e.details as string[]) : [(e as Error).message]);
    }
  };
  const archive = async (archived: boolean) => {
    setErrors([]);
    try {
      await api.put(`/rulesets/${data.id}`, { archived });
      invalidateRulesets();
      reload();
    } catch (e) { setErrors([(e as Error).message]); }
  };
  const remove = async () => {
    if (!confirm(`Delete "${data.name}"?`)) return;
    try {
      await api.del(`/rulesets/${data.id}`);
      invalidateRulesets();
      nav('/rulesets');
    } catch (e) { setErrors([(e as Error).message]); }
  };

  return (
    <>
      <PageHeader
        kicker={<Link to="/rulesets" style={{ color: 'inherit' }}>Rulesets</Link>}
        title={r.name}
        sub={<><span>Based on {PRESETS[data.base]?.name ?? data.base}</span><span className="badge">{plural(data.usage.teams, 'team')}</span><span className="badge">{plural(data.usage.competitions, 'competition')}</span>{data.archived && <span className="badge red">Archived</span>}</>}
        actions={admin ? (
          editing ? <><button className="primary" onClick={save} disabled={liveErrors.length > 0} title={liveErrors[0] ?? ''}>Save ruleset</button><button onClick={() => { setDraft(structuredClone(data)); setEditing(false); setErrors([]); }}>Cancel</button></>
            : <><button className="primary" onClick={() => setEditing(true)}>Edit</button>
                <button onClick={() => archive(!data.archived)}>{data.archived ? 'Restore' : 'Archive'}</button>
                {data.usage.teams + data.usage.competitions === 0 && <button className="danger" onClick={remove}>Delete</button>}</>
        ) : undefined}
      />
      {msg && <div className="alert ok">{msg}</div>}
      <Errors list={errors} />
      {editing && (liveErrors.length > 0 || live.warnings.length > 0) && (
        <div className="panel rules-check">
          <h2>Rules check</h2>
          {liveErrors.length > 0 && <div className="alert error">These settings cannot work together:<ul>{liveErrors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
          {live.warnings.length > 0 && <div className="alert warn">Allowed, but check these:<ul>{live.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
        </div>
      )}
      {!editing && admin && data.check && data.check.warnings.length > 0 && (
        <div className="alert warn">Rules check: <ul>{data.check.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul></div>
      )}
      {editing && data.usage.teams > 0 && (
        <div className="alert warn">{data.usage.teams} team{data.usage.teams > 1 ? 's' : ''} use this ruleset. Progression, injury and post-game changes apply to their next action or match; team-building limits apply to future hires and purchases.</div>
      )}

      <div className="panel">
        <h2>Overview</h2>
        {editing ? (
          <div className="form-grid">
            <Field label="Name"><input value={draft.name} maxLength={60} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="Players on the pitch" hint="7 for Sevens, 11 for classic"><Num value={draft.playersOnPitch} min={3} max={11} onChange={(v) => set('playersOnPitch', v)} /></Field>
            <div style={{ gridColumn: '1 / -1' }}>
              <Field label="Description"><textarea value={draft.description} onChange={(e) => set('description', e.target.value)} style={{ minHeight: '4rem' }} /></Field>
            </div>
          </div>
        ) : (
          <>
            <p>{r.description}</p>
            <RulesetFacts r={r} />
          </>
        )}
      </div>

      <div className="grid cols-2">
        <Section title="Team draft" editing={editing} view={[
          ['Budget', gp(r.budget)], ['Roster size', `${r.minPlayers}–${r.maxPlayers}`],
          ['Non-Linemen', r.maxNonLinemen == null ? 'no limit' : `at most ${r.maxNonLinemen}`],
          ['Veteran', r.veteranRequired ? 'one Lineman must be named Veteran' : 'not used'],
          ['Big Guy limits', r.bigGuyLimits ? 'roster limits apply' : 'ignored'],
        ]}>
          <Field label="Budget (k)"><Money value={draft.budget} onChange={(v) => set('budget', v)} /></Field>
          <Field label="Min players"><Num value={draft.minPlayers} min={1} max={30} onChange={(v) => set('minPlayers', v)} /></Field>
          <Field label="Max players"><Num value={draft.maxPlayers} min={1} max={30} onChange={(v) => set('maxPlayers', v)} /></Field>
          <Field label="Max non-Linemen" hint="blank = no limit"><Num value={draft.maxNonLinemen} min={0} max={30} allowBlank onChange={(v) => set('maxNonLinemen', v)} /></Field>
          <Toggle label="Team Veteran required" value={draft.veteranRequired} onChange={(v) => set('veteranRequired', v)} />
          <Toggle label="Apply Big Guy limits" value={draft.bigGuyLimits} onChange={(v) => set('bigGuyLimits', v)} />
        </Section>

        <Section title="Team re-rolls" editing={editing} view={[
          ['Price', r.rerollPricing === 'flat' ? `${gp(r.rerollFlatCost)} for every team` : 'each roster’s own price'],
          ['After the draft', r.rerollDoubleAfterDraft ? 'cost double' : 'same price'],
          ['Maximum', String(r.maxRerolls)],
        ]}>
          <Field label="Pricing">
            <select value={draft.rerollPricing} onChange={(e) => set('rerollPricing', e.target.value as RulesetData['rerollPricing'])}>
              <option value="flat">Flat price for every team</option>
              <option value="roster">Each roster’s own price</option>
            </select>
          </Field>
          {draft.rerollPricing === 'flat' && <Field label="Flat price (k)"><Money value={draft.rerollFlatCost} onChange={(v) => set('rerollFlatCost', v)} /></Field>}
          <Field label="Maximum re-rolls"><Num value={draft.maxRerolls} min={0} max={20} onChange={(v) => set('maxRerolls', v)} /></Field>
          <Toggle label="Double price after the draft" value={draft.rerollDoubleAfterDraft} onChange={(v) => set('rerollDoubleAfterDraft', v)} />
        </Section>

        <Section title="Sideline staff" editing={editing} view={[
          ['Apothecary', gp(r.apothecaryCost)],
          ['Assistant Coaches', `${gp(r.assistantCoachCost)}, max ${r.maxAssistantCoaches}`],
          ['Cheerleaders', `${gp(r.cheerleaderCost)}, max ${r.maxCheerleaders}`],
        ]}>
          <Field label="Apothecary (k)"><Money value={draft.apothecaryCost} onChange={(v) => set('apothecaryCost', v)} /></Field>
          <Field label="Assistant Coach (k)"><Money value={draft.assistantCoachCost} onChange={(v) => set('assistantCoachCost', v)} /></Field>
          <Field label="Max Assistant Coaches"><Num value={draft.maxAssistantCoaches} min={0} max={20} onChange={(v) => set('maxAssistantCoaches', v)} /></Field>
          <Field label="Cheerleader (k)"><Money value={draft.cheerleaderCost} onChange={(v) => set('cheerleaderCost', v)} /></Field>
          <Field label="Max Cheerleaders"><Num value={draft.maxCheerleaders} min={0} max={20} onChange={(v) => set('maxCheerleaders', v)} /></Field>
        </Section>

        <Section title="Dedicated Fans" editing={editing} view={[
          ['Start', String(r.dedicatedFansStart)],
          ['Buy at the draft', r.dedicatedFansMaxAtCreation > r.dedicatedFansStart ? `up to ${r.dedicatedFansMaxAtCreation} at ${gp(r.dedicatedFansCost)} each` : 'no'],
          ['Maximum', String(r.dedicatedFansMax)],
          ['Change after games', r.dedicatedFansChange ? 'yes (D6 roll)' : 'no'],
        ]}>
          <Field label="Start at"><Num value={draft.dedicatedFansStart} min={1} max={20} onChange={(v) => set('dedicatedFansStart', v)} /></Field>
          <Field label="Max at the draft"><Num value={draft.dedicatedFansMaxAtCreation} min={1} max={20} onChange={(v) => set('dedicatedFansMaxAtCreation', v)} /></Field>
          <Field label="Price each (k)"><Money value={draft.dedicatedFansCost} onChange={(v) => set('dedicatedFansCost', v)} /></Field>
          <Field label="Maximum ever"><Num value={draft.dedicatedFansMax} min={1} max={20} onChange={(v) => set('dedicatedFansMax', v)} /></Field>
          <Toggle label="Fans change after each game" value={draft.dedicatedFansChange} onChange={(v) => set('dedicatedFansChange', v)} />
        </Section>

        <Section title="Player progression" editing={editing} view={[
          ['System', PROGRESSION_LABEL[r.progression]],
          ...(r.progression === 'spp' ? [['SPP awards', `TD ${r.sppAwards.td} · CAS ${r.sppAwards.cas} · CMP ${r.sppAwards.cmp} · INT ${r.sppAwards.int} · TTM ${r.sppAwards.ttm} · MVP ${r.sppAwards.mvp}`]] as [string, string][] : []),
          ...(r.progression !== 'none' ? [['Max advancements per player', String(r.maxAdvancements)]] as [string, string][] : []),
          ...(r.progression === 'sevens' ? [['Pro-team offers', r.proTeamOffers ? 'on' : 'off']] as [string, string][] : []),
          ['Banned skills', r.bannedSkills.length ? r.bannedSkills.join(', ') : 'none'],
        ]}>
          <div style={{ gridColumn: '1 / -1' }}>
            <Field label="System">
              <select value={draft.progression} onChange={(e) => set('progression', e.target.value as RulesetData['progression'])}>
                {(['spp', 'sevens', 'none'] as const).map((p) => <option key={p} value={p}>{PROGRESSION_LABEL[p]}</option>)}
              </select>
            </Field>
          </div>
          {draft.progression === 'spp' && (
            <>
              {(['td', 'cas', 'cmp', 'int', 'ttm', 'mvp'] as const).map((k) => (
                <Field key={k} label={`SPP per ${k.toUpperCase()}`}><Num value={draft.sppAwards[k]} min={0} max={20} onChange={(v) => set('sppAwards', { ...draft.sppAwards, [k]: v })} /></Field>
              ))}
            </>
          )}
          {draft.progression !== 'none' && <Field label="Max advancements per player"><Num value={draft.maxAdvancements} min={0} max={6} onChange={(v) => set('maxAdvancements', v)} /></Field>}
          {draft.progression === 'sevens' && <Toggle label="Pro-team offers after advancement" value={draft.proTeamOffers} onChange={(v) => set('proTeamOffers', v)} />}
          <div style={{ gridColumn: '1 / -1' }}><BannedSkills value={draft.bannedSkills} onChange={(v) => set('bannedSkills', v)} /></div>
        </Section>

        <Section title="Games & post-game" editing={editing} view={[
          ['Injuries', INJURY_LABEL[r.injuries]],
          ['Winnings unit', gp(r.winningsPerUnit)],
          ['Expensive Mistakes', r.expensiveMistakes ? 'on' : 'off'],
          ['Friendlies', r.friendliesCount ? 'full post-game (SPP, winnings, injuries)' : 'no effect on the teams (BB2025)'],
          ['Releasing players & staff', r.allowFiring ? 'allowed' : 'not allowed'],
          ['Re-draft budget', `${gp(r.redraftBase)} + treasury${r.redraftPerGame ? ` + ${gp(r.redraftPerGame)}/game` : ''}${r.redraftPerWin ? ` + ${gp(r.redraftPerWin)}/win` : ''}${r.redraftPerDraw ? ` + ${gp(r.redraftPerDraw)}/draw` : ''}${r.redraftCap != null ? `, max ${gp(r.redraftCap)}` : ''}`],
          ['Agent\'s fee', `${gp(r.agentFee)} per season played, to keep a player at a re-draft`],
        ]}>
          <div style={{ gridColumn: '1 / -1' }}>
            <Field label="Injury table">
              <select value={draft.injuries} onChange={(e) => set('injuries', e.target.value as RulesetData['injuries'])}>
                <option value="sevens">{INJURY_LABEL.sevens}</option>
                <option value="core">{INJURY_LABEL.core}</option>
              </select>
            </Field>
          </div>
          <Field label="Winnings unit (k)"><Money value={draft.winningsPerUnit} onChange={(v) => set('winningsPerUnit', v)} /></Field>
          <Field label="Re-draft base (k)"><Money value={draft.redraftBase} onChange={(v) => set('redraftBase', v)} /></Field>
          <Field label="Re-draft cap (k)" hint="blank = no cap"><Money value={draft.redraftCap} allowBlank onChange={(v) => set('redraftCap', v)} /></Field>
          <Field label="Re-draft bonus per game (k)"><Money value={draft.redraftPerGame} onChange={(v) => set('redraftPerGame', v)} /></Field>
          <Field label="Re-draft bonus per win (k)"><Money value={draft.redraftPerWin} onChange={(v) => set('redraftPerWin', v)} /></Field>
          <Field label="Re-draft bonus per draw (k)"><Money value={draft.redraftPerDraw} onChange={(v) => set('redraftPerDraw', v)} /></Field>
          <Field label="Agent's fee per season (k)" hint="to keep a player at a re-draft"><Money value={draft.agentFee} onChange={(v) => set('agentFee', v)} /></Field>
          <Toggle label="Expensive Mistakes" value={draft.expensiveMistakes} onChange={(v) => set('expensiveMistakes', v)} />
          <Toggle label="Friendlies count (SPP, winnings, injuries). Off: no effect, as in BB2025" value={draft.friendliesCount} onChange={(v) => set('friendliesCount', v)} />
          <Toggle label="Allow releasing players & staff" value={draft.allowFiring} onChange={(v) => set('allowFiring', v)} />
        </Section>
      </div>

      <div className="panel">
        <h2>Allowed team types {r.allowedRosters.length === 0 && <span className="muted">— all teams</span>}</h2>
        {editing ? (
          <>
            <div className="btn-row" style={{ marginBottom: '0.6rem' }}>
              <button className="small" onClick={() => set('allowedRosters', [])}>Allow all</button>
              <button className="small" onClick={() => set('allowedRosters', allRosters().map((x) => x.id))}>Select all (then untick)</button>
            </div>
            <div className="pick-grid">
              {allRosters().map((ro) => {
                const on = draft.allowedRosters.length === 0 || draft.allowedRosters.includes(ro.id);
                const toggle = () => {
                  const cur = draft.allowedRosters.length === 0 ? allRosters().map((x) => x.id) : draft.allowedRosters;
                  const next = cur.includes(ro.id) ? cur.filter((x) => x !== ro.id) : [...cur, ro.id];
                  set('allowedRosters', next.length === allRosters().length ? [] : next);
                };
                return (
                  <button key={ro.id} className={`card${on ? ' selected' : ''}`} onClick={toggle} style={{ opacity: on ? 1 : 0.45 }}>
                    <TeamCrest rosterId={ro.id} size={40} />
                    <div className="title">{ro.name}</div>
                  </button>
                );
              })}
            </div>
          </>
        ) : r.allowedRosters.length > 0 ? (
          <div className="pick-grid">
            {r.allowedRosters.map((rid) => {
              const ro = allRosters().find((x) => x.id === rid);
              return ro ? <div key={rid} className="card" style={{ textAlign: 'center' }}><TeamCrest rosterId={rid} size={40} /><div className="title">{ro.name}</div></div> : null;
            })}
          </div>
        ) : <Empty>Every team type can be drafted under this ruleset.</Empty>}
      </div>
      {editing && <div className="btn-row"><button className="primary" onClick={save}>Save ruleset</button><button onClick={() => { setDraft(structuredClone(data)); setEditing(false); }}>Cancel</button></div>}
    </>
  );
}

// ------------------------------------------------------------------ form bits

function Section({ title, editing, view, children }: { title: string; editing: boolean; view: [string, string][]; children: ReactNode }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {editing ? <div className="form-grid">{children}</div> : (
        <dl className="kv">{view.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
      )}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <span className="hint">{hint}</span>}</label>;
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check" style={{ gridColumn: '1 / -1' }}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function Num({ value, onChange, min, max, allowBlank }: { value: number | null; onChange: (v: number) => void; min: number; max: number; allowBlank?: boolean }) {
  return (
    <input type="number" min={min} max={max} value={value ?? ''} placeholder={allowBlank ? 'no limit' : undefined}
      onChange={(e) => onChange((e.target.value === '' && allowBlank ? null : Number(e.target.value)) as number)} />
  );
}

function Money({ value, onChange, allowBlank }: { value: number | null; onChange: (v: number) => void; allowBlank?: boolean }) {
  return (
    <input type="number" min={0} step={5} value={value == null ? '' : value / 1000} placeholder={allowBlank ? 'no cap' : undefined}
      onChange={(e) => onChange((e.target.value === '' && allowBlank ? null : Math.round(Number(e.target.value) * 1000)) as number)} />
  );
}

function BannedSkills({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [pick, setPick] = useState('');
  return (
    <div className="field">
      <span>Skills that can never be gained</span>
      <div className="row" style={{ gap: '0.3rem' }}>
        {value.length === 0 && <span className="muted">None.</span>}
        {value.map((s) => (
          <span key={s} className="badge">{s} <button className="tiny ghost" onClick={() => onChange(value.filter((x) => x !== s))} aria-label={`Allow ${s}`}>✕</button></span>
        ))}
      </div>
      <div className="row nowrap" style={{ marginTop: '0.4rem' }}>
        <select value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">— add a skill —</option>
          {SKILLS.filter((s) => !value.includes(s.name)).map((s) => <option key={s.name} value={s.name}>{s.name} ({categoryName(s.category)})</option>)}
        </select>
        <button className="small" disabled={!pick} onClick={() => { onChange([...value, pick]); setPick(''); }}>Ban</button>
      </div>
    </div>
  );
}
