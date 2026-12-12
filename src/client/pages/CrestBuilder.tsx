import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { Loading, useApi } from '../util.tsx';
import { getRoster } from '../../shared/rules.ts';
import type { Team } from '../../shared/types.ts';
import { CREST_DIVISIONS, CREST_METALS, CREST_SHAPES, EXTRA_CHARGES, type CrestDesign, type CrestDivision, type CrestMetal, type CrestShape } from '../../shared/crest.ts';
import { Crest, ROSTER_IDS, autoChargeColor, defaultCrest } from '../art/Crest.tsx';
import { CHARGES } from '../art/Emblems.tsx';
import { luminance } from '../art/svgUtil.ts';
import { PageHeader, teamColors, type TeamSummary } from '../components/Ui.tsx';
import { IconDice } from '../art/Icons.tsx';

interface TeamResponse { summary: TeamSummary; team: Team; canEdit: boolean }

const SHAPE_NAMES: Record<CrestShape, string> = {
  heater: 'Classic', round: 'Round', kite: 'Kite', iberian: 'Rounded base', banner: 'Banner', angular: 'Angular',
};
const DIVISION_NAMES: Record<CrestDivision, string> = {
  plain: 'Plain', pale: 'Halves', fess: 'Top and bottom', bend: 'Diagonal', 'bend-sinister': 'Other diagonal',
  quarterly: 'Quarters', 'per-saltire': 'Diagonal quarters', chevron: 'Chevron', chief: 'Top band', cross: 'Cross',
  saltire: 'Saltire', pall: 'Y-shape', bordure: 'Border', paly: 'Stripes', barry: 'Bars', chequy: 'Checks', gyronny: 'Pinwheel',
};
const METAL_NAMES: Record<CrestMetal, string> = { brass: 'Brass', iron: 'Iron', silver: 'Silver', copper: 'Copper' };
const EXTRA_NAMES: Record<string, string> = {
  ball: 'Ball', star: 'Star', crown: 'Crown', skull: 'Skull', axes: 'Crossed axes', bolt: 'Lightning', none: 'No emblem',
};
/** Classic heraldic tinctures, tuned to sit well with the site's colours. */
const TINCTURES: { name: string; hex: string }[] = [
  { name: 'Red', hex: '#9a1f1f' }, { name: 'Crimson', hex: '#5a0c14' }, { name: 'Orange', hex: '#b5561c' }, { name: 'Gold', hex: '#d6a83a' },
  { name: 'Parchment', hex: '#efe2c0' }, { name: 'White', hex: '#f5f1e6' }, { name: 'Green', hex: '#2e6a2c' }, { name: 'Teal', hex: '#1f6e6e' },
  { name: 'Blue', hex: '#2a4f9c' }, { name: 'Sky', hex: '#5f8fc4' }, { name: 'Purple', hex: '#5a1a5e' }, { name: 'Brown', hex: '#6e4524' },
  { name: 'Grey', hex: '#6f685d' }, { name: 'Black', hex: '#1d1915' },
];

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
/** WCAG contrast ratio between two colours. */
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const chargeName = (id: string) => EXTRA_NAMES[id] ?? getRoster(id)?.name ?? id;

/** The crest a team starts the builder with: its saved design, else its standard crest in its colours. */
function startingDesign(team: Team): CrestDesign {
  if (team.crest) return team.crest;
  const c = teamColors(team.rosterId, team.colors);
  const d = defaultCrest(team.rosterId, c.primary, c.secondary);
  return CHARGES[d.charge] ? d : { ...d, charge: 'ball' };
}

function randomDesign(team: Team): CrestDesign {
  const field = pick(TINCTURES).hex;
  let pattern = pick(TINCTURES).hex;
  while (contrast(field, pattern) < 1.6) pattern = pick(TINCTURES).hex;
  const own = CHARGES[team.rosterId] ? team.rosterId : 'ball';
  const charges = [...ROSTER_IDS, ...EXTRA_CHARGES.filter((x) => x !== 'none')];
  return {
    shape: pick(CREST_SHAPES), division: pick(CREST_DIVISIONS), metal: pick(CREST_METALS), field, pattern,
    charge: Math.random() < 0.5 ? own : pick(charges), chargeColor: autoChargeColor(field, pattern),
    chargeSize: 90 + Math.round(Math.random() * 20), chargeY: 0,
  };
}

export function CrestBuilderPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, error, reload } = useApi<TeamResponse>(`/teams/${id}`);
  const [d, setD] = useState<CrestDesign | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (data && !d) setD(startingDesign(data.team)); }, [data, d]);
  // the sticky preview sits just under the top bar, whose height changes when it wraps on small screens
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('.topbar');
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--topbar-h', `${bar?.offsetHeight ?? 64}px`);
    measure();
    window.addEventListener('resize', measure);
    return () => { window.removeEventListener('resize', measure); root.style.removeProperty('--topbar-h'); };
  }, []);
  if (!data || !d) return <Loading error={error} />;
  const { team, summary, canEdit } = data;
  const set = (patch: Partial<CrestDesign>) => setD({ ...d, ...patch });
  const team2 = teamColors(team.rosterId, team.colors);
  const weak = d.charge !== 'none' && Math.max(contrast(d.chargeColor, d.field), d.division === 'plain' ? 0 : contrast(d.chargeColor, d.pattern)) < 2.2;

  const save = async (crest: CrestDesign | null) => {
    setErr('');
    setBusy(true);
    try {
      await api.post(`/teams/${id}/action`, { type: 'set_crest', crest });
      nav(`/teams/${id}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  const crestWith = (patch: Partial<CrestDesign>, size: number) => <Crest rosterId={team.rosterId} design={{ ...d, ...patch }} size={size} />;

  return (
    <div className="crest-builder">
      <PageHeader
        kicker={<Link to={`/teams/${id}`}>{team.name}</Link>}
        title="Crest builder"
        sub={<span>Design the shield your team carries on every page, fixture and pitch.</span>}
      />
      {summary.image && (
        <div className="alert warn">
          This team has an uploaded picture, which shows instead of any crest. Remove the picture to use the crest you design here.
          {canEdit && <button className="small" style={{ marginLeft: '0.6rem' }} onClick={() => api.del(`/teams/${id}/image`).then(reload, (e: Error) => alert(e.message))}>Remove picture</button>}
        </div>
      )}
      {!canEdit && <div className="alert">Only this team's coach or the commissioner can change its crest. You can still play with the designer.</div>}

      <div className="cb-layout">
        <aside className="cb-stage" aria-label="Preview">
          <div className="cb-hero"><Crest rosterId={team.rosterId} design={d} size={220} title={`${team.name} crest`} /></div>
          <div className="cb-sizes" aria-label="How it looks at the sizes the site uses">
            {[84, 56, 30].map((s) => <div key={s}><Crest rosterId={team.rosterId} design={d} size={s} /><small>{s === 84 ? 'Team page' : s === 56 ? 'Team card' : 'Fixture'}</small></div>)}
          </div>
          <div className="cb-actions">
            <button className="primary" disabled={!canEdit || busy} onClick={() => save(d)}>Save crest</button>
            <button onClick={() => setD(randomDesign(team))}><IconDice size={16} /> Surprise me</button>
          </div>
          {err && <div className="alert error">{err}</div>}
        </aside>

        <div className="cb-controls">
          <Group title="Shield">
            <div className="cb-grid">
              {CREST_SHAPES.map((s) => <Opt key={s} on={d.shape === s} label={SHAPE_NAMES[s]} onClick={() => set({ shape: s })}>{crestWith({ shape: s }, 52)}</Opt>)}
            </div>
          </Group>

          <Group title="Pattern">
            <div className="cb-grid">
              {CREST_DIVISIONS.map((v) => <Opt key={v} on={d.division === v} label={DIVISION_NAMES[v]} onClick={() => set({ division: v })}>{crestWith({ division: v, shape: 'heater', charge: 'none' }, 52)}</Opt>)}
            </div>
          </Group>

          <Group title="Colours">
            <Swatches label="Field" value={d.field} onChange={(field) => set({ field })} />
            {d.division !== 'plain' && <Swatches label="Pattern" value={d.pattern} onChange={(pattern) => set({ pattern })} />}
            <div className="btn-row">
              <button className="small" onClick={() => set({ field: team2.primary, pattern: team2.secondary, chargeColor: autoChargeColor(team2.primary, team2.secondary) })}>Use team colours</button>
              <button className="small" onClick={() => set({ field: d.pattern, pattern: d.field })}>Swap field and pattern</button>
            </div>
          </Group>

          <Group title="Emblem">
            <div className="cb-grid charges">
              {[...ROSTER_IDS, ...EXTRA_CHARGES].map((c) => (
                <Opt key={c} on={d.charge === c} label={chargeName(c)} onClick={() => set({ charge: c })}>
                  {crestWith({ charge: c, shape: 'heater', division: 'plain', chargeSize: 112, chargeY: 0 }, 52)}
                </Opt>
              ))}
            </div>
            {d.charge !== 'none' && (
              <>
                <Swatches label="Emblem colour" value={d.chargeColor} onChange={(chargeColor) => set({ chargeColor })} />
                {weak && (
                  <div className="alert warn">
                    The emblem is hard to see against the shield, especially at small sizes.
                    <button className="small" style={{ marginLeft: '0.6rem' }} onClick={() => set({ chargeColor: autoChargeColor(d.field, d.pattern) })}>Pick a clearer colour</button>
                  </div>
                )}
                <div className="cb-sliders">
                  <label className="field"><span>Size <b>{d.chargeSize}%</b></span>
                    <input type="range" min={50} max={140} step={5} value={d.chargeSize} onChange={(e) => set({ chargeSize: +e.target.value })} />
                  </label>
                  <label className="field"><span>Height <b>{d.chargeY === 0 ? 'centre' : d.chargeY < 0 ? `up ${-d.chargeY}` : `down ${d.chargeY}`}</b></span>
                    <input type="range" min={-20} max={20} step={2} value={d.chargeY} onChange={(e) => set({ chargeY: +e.target.value })} />
                  </label>
                </div>
              </>
            )}
          </Group>

          <Group title="Rim">
            <div className="cb-grid">
              {CREST_METALS.map((m) => <Opt key={m} on={d.metal === m} label={METAL_NAMES[m]} onClick={() => set({ metal: m })}>{crestWith({ metal: m }, 52)}</Opt>)}
            </div>
          </Group>
          <Group title="Start over">
            <div className="btn-row">
              <button onClick={() => setD(startingDesign({ ...team, crest: undefined }))}>Start from the standard crest</button>
              {team.crest && canEdit && <button className="ghost" disabled={busy} onClick={() => save(null)}>Go back to the standard crest for good</button>}
            </div>
          </Group>
        </div>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel cb-group">
      <h2>{title}</h2>
      <div className="cb-body">{children}</div>
    </section>
  );
}

function Opt({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`cb-opt${on ? ' on' : ''}`} aria-pressed={on} title={label} onClick={onClick}>
      {children}
      <span>{label}</span>
    </button>
  );
}

function Swatches({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const known = TINCTURES.some((t) => t.hex === value);
  return (
    <div className="cb-swatches" role="group" aria-label={label}>
      <span className="cb-swatch-label">{label}</span>
      <div className="cb-swatch-row">
        {TINCTURES.map((t) => (
          <button key={t.hex} type="button" className={`cb-swatch${t.hex === value ? ' on' : ''}`} style={{ background: t.hex }}
            aria-pressed={t.hex === value} aria-label={`${label}: ${t.name}`} title={t.name} onClick={() => onChange(t.hex)} />
        ))}
        <label className={`cb-swatch custom${known ? '' : ' on'}`} title="Any colour" style={known ? undefined : { background: value }}>
          <input type="color" value={value} aria-label={`${label}: any colour`} onChange={(e) => onChange(e.target.value)} />
          <span aria-hidden>+</span>
        </label>
      </div>
    </div>
  );
}
