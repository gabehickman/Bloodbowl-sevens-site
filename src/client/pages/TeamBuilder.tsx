import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api.ts';
import { Errors, gp } from '../util.tsx';
import { ROSTERS, getRoster } from '../../shared/rules.ts';
import { TEAM_BUILDING } from '../../shared/config.ts';
import { buildNewTeam, creationCost, isLinemanType, sevensMax, RuleError, type NewTeamRequest } from '../../shared/engine.ts';
import { PositionStats, StatHeader, Skills, cats } from '../components/Bits.tsx';

interface Pick { positionId: string; name: string }

export function TeamBuilder() {
  const nav = useNavigate();
  const [rosterId, setRosterId] = useState('');
  const [filter, setFilter] = useState('');
  const roster = rosterId ? getRoster(rosterId) : undefined;
  const [name, setName] = useState('');
  const [picks, setPicks] = useState<Pick[]>([]);
  const [rerolls, setRerolls] = useState(0);
  const [apothecary, setApothecary] = useState(false);
  const [assistantCoaches, setCoaches] = useState(0);
  const [cheerleaders, setCheer] = useState(0);
  const [dedicatedFans, setFans] = useState(TEAM_BUILDING.dedicatedFansStart);
  const [veteranIndex, setVeteran] = useState<number | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const req: NewTeamRequest | null = roster
    ? { name: name || 'x', rosterId: roster.id, players: picks, veteranIndex, rerolls, apothecary, assistantCoaches, cheerleaders, dedicatedFans }
    : null;
  const cost = req ? creationCost(req) : null;
  const errors = useMemo(() => {
    if (!req) return [];
    try { buildNewTeam(req); return []; } catch (e) { return e instanceof RuleError ? e.details : [(e as Error).message]; }
  }, [JSON.stringify(req)]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (pid: string) => picks.filter((p) => p.positionId === pid).length;
  const nonLine = roster ? picks.filter((p) => !isLinemanType(roster.positions.find((x) => x.id === p.positionId)!)).length : 0;
  const add = (pid: string) => setPicks([...picks, { positionId: pid, name: '' }]);
  const remove = (pid: string) => {
    const i = picks.map((p) => p.positionId).lastIndexOf(pid);
    if (i < 0) return;
    setPicks(picks.filter((_, j) => j !== i));
    if (veteranIndex === i) setVeteran(null);
    else if (veteranIndex != null && veteranIndex > i) setVeteran(veteranIndex - 1);
  };
  const choose = (id: string) => {
    setRosterId(id); setPicks([]); setVeteran(null); setRerolls(0); setApothecary(false); setCoaches(0); setCheer(0); setFans(TEAM_BUILDING.dedicatedFansStart);
  };

  const submit = async () => {
    if (!req) return;
    setBusy(true);
    setServerErrors([]);
    try {
      const r = await api.post<{ id: number }>('/teams', { ...req, name, players: picks.map((p, i) => ({ ...p, number: i + 1 })) });
      nav(`/teams/${r.id}`);
    } catch (e) {
      setServerErrors(e instanceof ApiError && Array.isArray(e.details) ? (e.details as string[]) : [(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };

  if (!roster) {
    const list = ROSTERS.filter((r) => r.name.toLowerCase().includes(filter.toLowerCase()));
    return (
      <>
        <h1>Draft a new Sevens team</h1>
        <p className="muted">
          {gp(TEAM_BUILDING.budget)} gold · {TEAM_BUILDING.minPlayers}–{TEAM_BUILDING.maxPlayers} players · at most {TEAM_BUILDING.maxNonLinemen} players without
          the Lineman keyword · one Lineman named as Veteran · re-rolls {gp(TEAM_BUILDING.rerollCost)} each. Pick a team type to start.
        </p>
        <input placeholder="Search teams…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 320, marginBottom: '1rem' }} />
        <div className="grid cols-3">
          {list.map((r) => (
            <button key={r.id} className="card" style={{ textAlign: 'left', display: 'block' }} onClick={() => choose(r.id)}>
              <div className="title">{r.name}</div>
              <div className="row" style={{ marginTop: '0.3rem' }}>
                {r.sevensTier ? <span className="badge gold">Sevens tier {r.sevensTier}</span> : null}
                {r.tier ? <span className="badge">Tier {r.tier}</span> : null}
                {!r.apothecary && <span className="badge red">no apothecary</span>}
              </div>
              <small>{r.leagues.join(', ')}{r.specialRules.length ? ` · ${r.specialRules.join(', ')}` : ''}</small>
            </button>
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="row between">
        <h1>New {roster.name} team</h1>
        <button onClick={() => setRosterId('')}>← Change team type</button>
      </div>
      <div className="grid builder">
        <div>
          <section className="panel">
            <div className="field">
              <label>Team name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Reikland Sevens" maxLength={48} />
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Position</th><th className="c">Max</th><th className="c">Cost</th><th><StatHeader /></th><th>Skills</th><th className="c">Skill access</th><th className="c">Hired</th></tr>
                </thead>
                <tbody>
                  {roster.positions.map((p) => {
                    const n = count(p.id);
                    const max = sevensMax(p);
                    return (
                      <tr key={p.id}>
                        <td><strong>{p.name}</strong>{!isLinemanType(p) && <><br /><small>non-Lineman</small></>}{p.bigGuy && <span className="badge red">Big Guy</span>}</td>
                        <td className="c">0–{max}</td>
                        <td className="c money">{gp(p.cost)}</td>
                        <td><PositionStats p={p} /></td>
                        <td><Skills list={p.skills} /></td>
                        <td className="c"><small>{cats(p.primary)} / {cats(p.secondary)}</small></td>
                        <td className="c">
                          <div className="row" style={{ flexWrap: 'nowrap', justifyContent: 'center' }}>
                            <button className="small" onClick={() => remove(p.id)} disabled={n === 0}>−</button>
                            <strong style={{ minWidth: '1.2rem' }}>{n}</strong>
                            <button className="small" onClick={() => add(p.id)} disabled={n >= max || picks.length >= TEAM_BUILDING.maxPlayers}>+</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {picks.length > 0 && (
            <section className="panel">
              <h3>Name your players & pick the Veteran</h3>
              <p className="muted" style={{ marginTop: 0 }}>Names are optional. One player with the Lineman keyword must be your team's Veteran.</p>
              <div className="grid cols-2" style={{ gap: '0.4rem' }}>
                {picks.map((p, i) => {
                  const pp = roster.positions.find((x) => x.id === p.positionId)!;
                  return (
                    <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
                      <span className="badge" style={{ minWidth: '2rem', textAlign: 'center' }}>#{i + 1}</span>
                      <input value={p.name} placeholder={pp.name}
                        onChange={(e) => setPicks(picks.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      {isLinemanType(pp) && (
                        <label className="row" style={{ margin: 0, flexWrap: 'nowrap' }} title="Team Veteran">
                          <input type="radio" name="veteran" checked={veteranIndex === i} onChange={() => setVeteran(i)} /> Vet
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
          <h3>Team staff</h3>
          <Counter label={`Team re-rolls (${gp(TEAM_BUILDING.rerollCost)} each)`} value={rerolls} set={setRerolls} max={TEAM_BUILDING.maxRerolls} />
          <Counter label={`Assistant coaches (${gp(TEAM_BUILDING.assistantCoachCost)})`} value={assistantCoaches} set={setCoaches} max={TEAM_BUILDING.maxAssistantCoaches} />
          <Counter label={`Cheerleaders (${gp(TEAM_BUILDING.cheerleaderCost)})`} value={cheerleaders} set={setCheer} max={TEAM_BUILDING.maxCheerleaders} />
          {TEAM_BUILDING.dedicatedFansMaxAtCreation > TEAM_BUILDING.dedicatedFansStart ? (
            <Counter label={`Dedicated fans (first free, +${gp(TEAM_BUILDING.dedicatedFansCost)} each)`} value={dedicatedFans} set={setFans} min={TEAM_BUILDING.dedicatedFansStart} max={TEAM_BUILDING.dedicatedFansMaxAtCreation} />
          ) : <p className="muted" style={{ fontSize: '0.85rem', margin: '0.3rem 0' }}>Dedicated Fans start at {TEAM_BUILDING.dedicatedFansStart} (max {TEAM_BUILDING.dedicatedFansMax}).</p>}
          {roster.apothecary ? (
            <label className="row" style={{ margin: '0.4rem 0' }}>
              <input type="checkbox" checked={apothecary} onChange={(e) => setApothecary(e.target.checked)} /> Apothecary ({gp(TEAM_BUILDING.apothecaryCost)})
            </label>
          ) : <p className="muted">This team cannot hire an Apothecary.</p>}
          <hr style={{ borderColor: 'var(--line)' }} />
          {cost && (
            <div className="stat-tiles">
              <div className="tile"><div className="k">Players</div><div className="v">{picks.length}/{TEAM_BUILDING.maxPlayers}</div></div>
              <div className="tile"><div className="k">Non-Linemen</div><div className="v">{nonLine}/{TEAM_BUILDING.maxNonLinemen}</div></div>
              <div className="tile"><div className="k">Spent</div><div className="v">{gp(cost.total)}</div></div>
              <div className="tile"><div className="k">Left</div><div className="v" style={{ color: cost.remaining < 0 ? 'var(--blood)' : undefined }}>{gp(cost.remaining)}</div></div>
            </div>
          )}
          <div style={{ marginTop: '0.8rem' }}>
            {errors.length ? <Errors list={errors.filter((e) => !(e.includes('team a name') && !name))} /> : <div className="alert ok">Roster is legal ✔</div>}
            {!name && <div className="alert warn">Give your team a name.</div>}
            <Errors list={serverErrors} />
          </div>
          <button className="primary" style={{ width: '100%', justifyContent: 'center', marginTop: '0.6rem' }} disabled={busy || errors.length > 0 || !name} onClick={submit}>
            Found team
          </button>
          <p className="muted" style={{ fontSize: '0.8rem' }}>Unspent gold goes into the team treasury.</p>
        </aside>
      </div>
    </>
  );
}

function Counter({ label, value, set, min = 0, max }: { label: string; value: number; set: (n: number) => void; min?: number; max: number }) {
  return (
    <div className="row between" style={{ margin: '0.35rem 0', flexWrap: 'nowrap' }}>
      <span style={{ fontSize: '0.9rem' }}>{label}</span>
      <span className="row" style={{ flexWrap: 'nowrap' }}>
        <button className="small" onClick={() => set(value - 1)} disabled={value <= min}>−</button>
        <strong style={{ minWidth: '1.2rem', textAlign: 'center' }}>{value}</strong>
        <button className="small" onClick={() => set(value + 1)} disabled={value >= max}>+</button>
      </span>
    </div>
  );
}
