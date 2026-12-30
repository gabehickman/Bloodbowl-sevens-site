import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NumberInput } from '../components/NumberInput.tsx';
import { api, ApiError } from '../api.ts';
import { Errors, Loading, gp, useRulesets, type RulesetInfo } from '../util.tsx';
import { allRosters, getRoster } from '../../shared/rules.ts';
import { TIER_FORMAT_LABEL, tierFormat, tierName, tierOf } from '../../shared/tiers.ts';
import {
  buildNewTeam, creationCost, isLinemanType, positionMax, rerollDraftCost, RuleError, type NewTeamRequest,
} from '../../shared/engine.ts';
import { randomPlayerName, randomTeamName } from '../../shared/names.ts';
import { PositionStats, Skills, cats } from '../components/Bits.tsx';
import { PageHeader, PriceTag, TeamCrest, teamColors } from '../components/Ui.tsx';
import { RulesetFacts } from './Rulesets.tsx';
import { IconDice, IconScroll } from '../art/Icons.tsx';

interface Pick { positionId: string; name: string; number: string }

export function TeamBuilder() {
  const rulesets = useRulesets();
  const [rulesetId, setRulesetId] = useState<number | null>(null);
  const [rosterId, setRosterId] = useState('');
  if (!rulesets) return <Loading />;
  const usable = rulesets.filter((r) => !r.archived);
  const rules = usable.find((r) => r.id === rulesetId) ?? (usable.length === 1 ? usable[0] : undefined);

  if (!rules) return <ChooseRuleset rulesets={usable} onPick={setRulesetId} />;
  if (!rosterId) return <ChooseRoster rules={rules} onPick={setRosterId} onBack={usable.length > 1 ? () => setRulesetId(null) : undefined} />;
  return <Draft key={`${rules.id}-${rosterId}`} rules={rules} rosterId={rosterId} onBack={() => setRosterId('')} />;
}

function ChooseRuleset({ rulesets, onPick }: { rulesets: RulesetInfo[]; onPick: (id: number) => void }) {
  return (
    <>
      <PageHeader kicker="Draft a team · step 1 of 3" title="Choose a ruleset" sub={<span>Your team is built and plays under this ruleset for its whole career. Competitions only accept teams with their ruleset.</span>} />
      {rulesets.length === 0 && <div className="alert warn">The commissioner hasn’t set up any rulesets yet.</div>}
      <div className="preset-cards">
        {rulesets.map((r) => (
          <button key={r.id} className="card panel" style={{ margin: 0, textAlign: 'left' }} onClick={() => onPick(r.id)}>
            <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              <div className="title" style={{ fontFamily: 'var(--display)', fontSize: '1.45rem', color: '#5e0e0e', flex: '1 1 0', minWidth: 0 }}>{r.name}</div>
              <IconScroll size={26} />
            </div>
            <p className="muted" style={{ fontSize: '0.88rem', margin: '0.3rem 0 0' }}>{r.description}</p>
            <RulesetFacts r={r} />
            <div className="row" style={{ marginTop: '0.5rem', gap: '0.3rem' }}>
              <span className="badge">{r.usage.teams} teams</span><span className="badge">{r.usage.competitions} competitions</span>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function ChooseRoster({ rules, onPick, onBack }: { rules: RulesetInfo; onPick: (id: string) => void; onBack?: () => void }) {
  const [filter, setFilter] = useState('');
  const allowed = allRosters().filter((r) => !rules.allowedRosters.length || rules.allowedRosters.includes(r.id));
  const list = allowed.filter((r) => r.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <PageHeader
        kicker={`Draft a team · step 2 of 3 · ${rules.name}`}
        title="Pick your team"
        sub={<RulesetFacts r={rules} />}
        actions={onBack && <button onClick={onBack}>← Change ruleset</button>}
      />
      <input placeholder="Search team types…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 340, marginBottom: '1rem' }} />
      <div className="grid cards">
        {list.map((r) => {
          const c = teamColors(r.id);
          return (
            <button key={r.id} className="card team-card iron" onClick={() => onPick(r.id)}
              style={{ '--team-primary': c.primary, '--team-secondary': c.secondary } as CSSProperties}>
              <TeamCrest rosterId={r.id} size={64} />
              <div style={{ minWidth: 0 }}>
                <div className="title" style={{ color: 'var(--gold-light)' }}>{r.name}</div>
                <div className="sub">{r.specialRules.join(' · ') || r.leagues.join(', ')}</div>
                <div className="meta">
                  {(() => { const f = tierFormat(rules), t = tierOf(f, r.id); return t != null ? <span className="badge gold">{TIER_FORMAT_LABEL[f]}: {tierName(f, t)}</span> : null; })()}
                  {!r.apothecary && <span className="badge red">No apothecary</span>}
                  {rules.rerollPricing === 'roster' && <span className="badge">Re-roll {gp(r.rerollCost)}</span>}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Draft({ rules, rosterId, onBack }: { rules: RulesetInfo; rosterId: string; onBack: () => void }) {
  const nav = useNavigate();
  const roster = getRoster(rosterId)!;
  const [name, setName] = useState('');
  const [picks, setPicks] = useState<Pick[]>([]);
  const [rerolls, setRerolls] = useState(0);
  const [apothecary, setApothecary] = useState(false);
  const [assistantCoaches, setCoaches] = useState(0);
  const [cheerleaders, setCheer] = useState(0);
  const [dedicatedFans, setFans] = useState(rules.dedicatedFansStart);
  const [veteranIndex, setVeteran] = useState<number | null>(null);
  const [colors, setColors] = useState(teamColors(rosterId));
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const req: NewTeamRequest = { name: name || 'x', rosterId, players: picks, veteranIndex, rerolls, apothecary, assistantCoaches, cheerleaders, dedicatedFans };
  const cost = creationCost(req, rules);
  const errors = useMemo(() => {
    try { buildNewTeam(req, rules); return []; } catch (e) { return e instanceof RuleError ? e.details : [(e as Error).message]; }
  }, [JSON.stringify(req), rules]); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = (id: string) => roster.positions.find((x) => x.id === id)!;
  const count = (pid: string) => picks.filter((p) => p.positionId === pid).length;
  const nonLine = picks.filter((p) => !isLinemanType(pos(p.positionId))).length;
  // a new player wears the lowest number nobody has yet; coaches can change it (one or two digits, 0 and 00 included)
  const freeNumber = () => { let n = 1; while (picks.some((p) => p.number === String(n)) && n < 99) n++; return String(n); };
  const add = (pid: string) => setPicks([...picks, { positionId: pid, name: randomPlayerName(rosterId, pos(pid).name), number: freeNumber() }]);
  const remove = (pid: string) => {
    const i = picks.map((p) => p.positionId).lastIndexOf(pid);
    if (i < 0) return;
    setPicks(picks.filter((_, j) => j !== i));
    if (veteranIndex === i) setVeteran(null);
    else if (veteranIndex != null && veteranIndex > i) setVeteran(veteranIndex - 1);
  };
  const rerollPrice = rerollDraftCost(rosterId, rules);

  const submit = async () => {
    setBusy(true);
    setServerErrors([]);
    try {
      const r = await api.post<{ id: number }>('/teams', { ...req, name, rulesetId: rules.id, colors, players: picks });
      nav(`/teams/${r.id}`);
    } catch (e) {
      setServerErrors(e instanceof ApiError && Array.isArray(e.details) ? (e.details as string[]) : [(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };
  const visibleErrors = errors.filter((e) => !(e.includes('team a name') && !name));

  return (
    <>
      <PageHeader
        kicker={`Draft a team · step 3 of 3 · ${rules.name}`}
        title={name || `New ${roster.name} team`}
        crest={<TeamCrest rosterId={rosterId} colors={colors} size={72} />}
        sub={<><span className="badge dark">{roster.name}</span><span>{gp(rules.budget)} to spend · {rules.minPlayers}–{rules.maxPlayers} players</span></>}
        actions={<button onClick={onBack}>← Change team type</button>}
      />
      <div className="grid builder">
        <div>
          <section className="panel">
            <h2>Team identity</h2>
            <div className="row top">
              <label className="field grow" style={{ flexBasis: 260 }}>
                <span>Team name</span>
                <div className="row nowrap">
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Reikland Reavers" maxLength={48} />
                  <button className="icon" title="Random name" aria-label="Random team name" onClick={() => setName(randomTeamName(rosterId))}><IconDice size={20} /></button>
                </div>
              </label>
              <div className="field">
                <span>Team colours</span>
                <div className="color-row">
                  <input type="color" value={colors.primary} onChange={(e) => setColors({ ...colors, primary: e.target.value })} aria-label="Primary colour" />
                  <input type="color" value={colors.secondary} onChange={(e) => setColors({ ...colors, secondary: e.target.value })} aria-label="Secondary colour" />
                  <button className="small" onClick={() => setColors(teamColors(rosterId))}>Default</button>
                </div>
              </div>
            </div>
          </section>

          <section className="panel">
            <h2>Hire players <span className="muted">— {roster.name} roster</span></h2>
            {roster.positions.map((p) => {
              const n = count(p.id);
              const max = positionMax(p, rules);
              const full = n >= max || picks.length >= rules.maxPlayers || (!isLinemanType(p) && rules.maxNonLinemen != null && nonLine >= rules.maxNonLinemen);
              return (
                <div key={p.id} className="market-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="name-line"><span className="name">{p.name}</span><PriceTag cost={p.cost} /></div>
                    <div className="row" style={{ gap: '0.25rem' }}>
                      <span className="badge">0–{max}</span>
                      {!isLinemanType(p) && rules.maxNonLinemen != null && <span className="badge">non-Lineman</span>}
                      {p.bigGuy && <span className="badge red">Big Guy</span>}
                      <span className="badge" title="Primary / secondary skill access">{cats(p.primary)}/{cats(p.secondary) || '–'}</span>
                    </div>
                  </div>
                  <div className="stats"><PositionStats p={p} /></div>
                  <div className="skills"><Skills list={p.skills} /></div>
                  <div className="ctrl">
                    <button className="small" onClick={() => remove(p.id)} disabled={n === 0} aria-label={`Remove ${p.name}`}>−</button>
                    <span className="count">{n}</span>
                    <button className="small primary" onClick={() => add(p.id)} disabled={full} aria-label={`Hire ${p.name}`}>+</button>
                  </div>
                </div>
              );
            })}
          </section>

          {picks.length > 0 && (
            <section className="panel">
              <h2>Your squad</h2>
              <p className="muted" style={{ marginTop: 0 }}>
                Names are pre-filled at random — change them or roll again. Shirt numbers are one or two digits (0 and 00 both work), each worn by one player; names may repeat.
                {rules.veteranRequired ? ' Pick one player with the Lineman keyword as your team Veteran.' : ''}
              </p>
              <div className="stack" style={{ gap: '0.4rem' }}>
                {picks.map((p, i) => {
                  const pp = pos(p.positionId);
                  return (
                    <div key={i} className="squad-row">
                      <NumberInput value={p.number} label={`Number of player ${i + 1}`} className="squad-num"
                        taken={picks.filter((_, j) => j !== i).map((x) => x.number)}
                        onChange={(v) => setPicks(picks.map((x, j) => (j === i ? { ...x, number: v } : x)))} />
                      <input value={p.name} placeholder={pp.name} aria-label={`Name of player ${i + 1}`}
                        onChange={(e) => setPicks(picks.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <button className="icon" title="Random name" aria-label={`Random name for player ${i + 1}`}
                        onClick={() => setPicks(picks.map((x, j) => (j === i ? { ...x, name: randomPlayerName(rosterId, pp.name) } : x)))}><IconDice size={18} /></button>
                      <span className="muted ellipsis squad-pos" title={pp.name}>{pp.name}</span>
                      {rules.veteranRequired && isLinemanType(pp) && (
                        <label className="check nowrap squad-vet" title="Team Veteran" style={{ padding: 0 }}>
                          <input type="radio" name="veteran" checked={veteranIndex === i} onChange={() => setVeteran(i)} /> <span>Veteran</span>
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <aside className="panel sticky-side">
          <h2>Treasury & staff</h2>
          <div className="stat-tiles" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            <div className="tile"><div className="k">Players</div><div className="v">{picks.length}<small>/{rules.maxPlayers}</small></div></div>
            {rules.maxNonLinemen != null
              ? <div className="tile"><div className="k">Non-Linemen</div><div className="v">{nonLine}<small>/{rules.maxNonLinemen}</small></div></div>
              : <div className="tile"><div className="k">Minimum</div><div className="v">{rules.minPlayers}</div></div>}
            <div className="tile"><div className="k">Spent</div><div className="v">{gp(cost.total)}</div></div>
            <div className="tile"><div className="k">Left</div><div className="v" style={{ color: cost.remaining < 0 ? '#ff6b5b' : undefined }}>{gp(cost.remaining)}</div></div>
          </div>
          <Counter label="Team re-rolls" price={rerollPrice} value={rerolls} set={setRerolls} max={rules.maxRerolls} />
          <Counter label="Assistant Coaches" price={rules.assistantCoachCost} value={assistantCoaches} set={setCoaches} max={rules.maxAssistantCoaches} />
          <Counter label="Cheerleaders" price={rules.cheerleaderCost} value={cheerleaders} set={setCheer} max={rules.maxCheerleaders} />
          {rules.dedicatedFansMaxAtCreation > rules.dedicatedFansStart ? (
            <Counter label={`Dedicated Fans (first ${rules.dedicatedFansStart} free)`} price={rules.dedicatedFansCost} value={dedicatedFans} set={setFans} min={rules.dedicatedFansStart} max={rules.dedicatedFansMaxAtCreation} />
          ) : <p className="muted" style={{ fontSize: '0.85rem', margin: '0.4rem 0' }}>Dedicated Fans start at {rules.dedicatedFansStart} (max {rules.dedicatedFansMax}).</p>}
          {roster.apothecary ? (
            <label className="check">
              <input type="checkbox" checked={apothecary} onChange={(e) => setApothecary(e.target.checked)} />
              <span>Apothecary <small>{gp(rules.apothecaryCost)}</small></span>
            </label>
          ) : <p className="muted" style={{ fontSize: '0.85rem' }}>{roster.name} teams cannot hire an Apothecary.</p>}
          <hr />
          {visibleErrors.length ? <Errors list={visibleErrors} /> : name ? <div className="alert ok">Roster is legal.</div> : null}
          {!name && <div className="alert warn">Give your team a name.</div>}
          <Errors list={serverErrors} />
          <button className="primary" style={{ width: '100%' }} disabled={busy || errors.length > 0 || !name} onClick={submit}>Found the team</button>
          <p className="muted" style={{ fontSize: '0.8rem', margin: '0.5rem 0 0' }}>Unspent gold goes into the treasury. <Link to={`/rulesets/${rules.id}`}>Ruleset details</Link></p>
        </aside>
      </div>
    </>
  );
}

function Counter({ label, price, value, set, min = 0, max }: { label: string; price: number; value: number; set: (n: number) => void; min?: number; max: number }) {
  return (
    <div className="row between nowrap" style={{ margin: '0.4rem 0' }}>
      <span style={{ fontSize: '0.92rem', minWidth: 0 }}>{label} <small className="muted nowrap">{gp(price)}</small></span>
      <span className="row nowrap" style={{ gap: '0.3rem' }}>
        <button className="small" onClick={() => set(value - 1)} disabled={value <= min} aria-label={`Fewer ${label}`}>−</button>
        <strong style={{ minWidth: '1.4rem', textAlign: 'center', fontFamily: 'var(--label)', fontSize: '1.1rem' }}>{value}</strong>
        <button className="small" onClick={() => set(value + 1)} disabled={value >= max} aria-label={`More ${label}`}>+</button>
      </span>
    </div>
  );
}
