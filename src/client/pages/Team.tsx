import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, Modal, fmtDate, gp, useApi, useLeague } from '../util.tsx';
import { getRoster, categoryName } from '../../shared/rules.ts';
import { TEAM_BUILDING, MAX_ADVANCEMENTS } from '../../shared/config.ts';
import {
  advancementCost, activePlayers, eligibleSkills, playerProfile, sevensMax, isLinemanType, type TeamAction, type TeamValue,
} from '../../shared/engine.ts';
import { ProOffers, RedraftModal, SevensPanel, VeteranPicker } from '../components/TeamPanels.tsx';
import type { Player, Team } from '../../shared/types.ts';
import { Skill, StatHeader, Statline, PositionStats, Skills, cats } from '../components/Bits.tsx';
import { MatchLine, type MatchSummary, type TeamSummary } from './Dashboard.tsx';

interface TeamResponse {
  summary: TeamSummary; team: Team; value: TeamValue; canEdit: boolean;
  log: { kind: string; text: string; at: string }[];
  matches: MatchSummary[];
  competitions: { id: number; name: string; status: string }[];
}

type P = Player;

export function TeamPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const { data, error, reload } = useApi<TeamResponse>(`/teams/${id}`);
  const league = useLeague();
  const [tab, setTab] = useState<'roster' | 'matches' | 'history' | 'notes'>('roster');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; details?: string[] } | null>(null);
  const [modal, setModal] = useState<null | { kind: 'hire' } | { kind: 'redraft' } | { kind: 'advance'; playerId: string } | { kind: 'edit'; playerId: string } | { kind: 'friendly' } | { kind: 'adjust' } | { kind: 'player'; playerId: string }>(null);
  const [showGone, setShowGone] = useState(false);

  if (!data || !league) return <Loading error={error} />;
  const { team, value, canEdit, summary } = data;
  const sppMode = league.advancementMode === 'spp';
  const roster = getRoster(team.rosterId)!;
  const isAdmin = !!me?.is_admin;

  const act = async (action: TeamAction, okText?: string) => {
    setMsg(null);
    try {
      const r = await api.post<{ message: string }>(`/teams/${id}/action`, action);
      setMsg({ ok: true, text: okText ?? r.message ?? 'Done.' });
      reload();
      return true;
    } catch (e) {
      const err = e as Error & { details?: string[] };
      setMsg({ ok: false, text: err.message, details: err.details });
      return false;
    }
  };

  const players = (team.players as P[])
    .filter((p) => showGone || p.status === 'active')
    .sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || a.number - b.number);
  const active = activePlayers(team);
  const posName = (pid: string) => roster.positions.find((x) => x.id === pid)?.name ?? pid;
  const canAdvance = (p: P) => {
    if (p.status !== 'active' || !sppMode) return false;
    if (p.pendingCharacteristic) return true;
    const c = advancementCost(p, 'randomPrimary');
    return c != null && p.sppEarned - p.sppSpent >= c;
  };
  const retired = summary.status === 'retired';

  return (
    <>
      <div className="row between">
        <div>
          <h1 style={{ marginBottom: 0 }}>{team.name}</h1>
          <div className="muted">
            {roster.name} · coach {summary.coachName}
            {retired && <span className="badge red" style={{ marginLeft: 8 }}>retired</span>}
            {data.competitions.map((c) => <Link key={c.id} to={`/competitions/${c.id}`} className="badge blue" style={{ marginLeft: 6 }}>{c.name}</Link>)}
          </div>
        </div>
        {canEdit && !retired && (
          <div className="row">
            <button className="primary" onClick={() => setModal({ kind: 'hire' })}>Hire player</button>
            <button onClick={() => setModal({ kind: 'friendly' })}>Arrange friendly</button>
            {isAdmin && <button onClick={() => setModal({ kind: 'adjust' })}>Adjust</button>}
          </div>
        )}
      </div>

      <div className="stat-tiles" style={{ margin: '1rem 0' }}>
        <div className="tile"><div className="k">Team value</div><div className="v">{gp(value.tv)}</div></div>
        <div className="tile"><div className="k">Current TV</div><div className="v">{gp(value.ctv)}</div></div>
        <div className="tile"><div className="k">Treasury</div><div className="v">{gp(team.treasury)}</div></div>
        <div className="tile"><div className="k">Record W/D/L</div><div className="v">{team.record.w}/{team.record.d}/{team.record.l}</div></div>
        <div className="tile"><div className="k">Players</div><div className="v">{active.length}/{TEAM_BUILDING.maxPlayers}</div></div>
        <div className="tile">
          <div className="k">Re-rolls</div><div className="v">{team.rerolls}</div>
          {canEdit && !retired && <button className="small" onClick={() => act({ type: 'buy_reroll' })}>+ buy ({gp(TEAM_BUILDING.rerollCost)})</button>}
        </div>
        <div className="tile"><div className="k">Dedicated fans</div><div className="v">{team.dedicatedFans}</div></div>
        <div className="tile">
          <div className="k">Apothecary</div><div className="v">{team.apothecary ? 'Yes' : 'No'}</div>
          {canEdit && !retired && roster.apothecary && !team.apothecary && <button className="small" onClick={() => act({ type: 'buy_staff', staff: 'apothecary' })}>+ hire ({gp(TEAM_BUILDING.apothecaryCost)})</button>}
        </div>
        <div className="tile">
          <div className="k">Asst. coaches</div><div className="v">{team.assistantCoaches}</div>
          {canEdit && !retired && <button className="small" onClick={() => act({ type: 'buy_staff', staff: 'assistantCoaches' })}>+ {gp(TEAM_BUILDING.assistantCoachCost)}</button>}
        </div>
        <div className="tile">
          <div className="k">Cheerleaders</div><div className="v">{team.cheerleaders}</div>
          {canEdit && !retired && <button className="small" onClick={() => act({ type: 'buy_staff', staff: 'cheerleaders' })}>+ {gp(TEAM_BUILDING.cheerleaderCost)}</button>}
        </div>
      </div>

      {msg && (
        <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>
          {msg.text}
          {msg.details && msg.details.length > 1 && <ul>{msg.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
        </div>
      )}
      {active.length < TEAM_BUILDING.minPlayers && !retired && (
        <div className="alert warn">Only {active.length} players available — hire more, or you will field Journeymen to reach {TEAM_BUILDING.minPlayers}.</div>
      )}

      {canEdit && !retired && <SevensPanel team={team} league={league} act={act} />}
      {canEdit && !retired && <ProOffers team={team} act={act} />}
      {canEdit && !retired && !active.some((p) => p.id === team.veteranId) && <VeteranPicker team={team} act={act} />}

      <div className="tabs">
        {(['roster', 'matches', 'history', 'notes'] as const).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>

      {tab === 'roster' && (
        <section className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="c">#</th><th>Player</th><th><StatHeader /></th><th>Skills & injuries</th>
                  {sppMode && <th className="c">SPP</th>}<th className="c">Value</th><th className="c">TD/CAS/MVP</th><th></th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => {
                  const prof = playerProfile(team, p);
                  return (
                    <tr key={p.id} className={p.status !== 'active' ? 'dim' : p.missNextGame ? 'mng' : ''}>
                      <td className="c">{p.number}</td>
                      <td>
                        <button className="link" onClick={() => setModal({ kind: 'player', playerId: p.id })}><strong>{p.name}</strong></button><br />
                        <small>{posName(p.positionId)}{sppMode ? ` · ${prof.level}` : ''}</small>
                        {p.id === team.veteranId && <span className="badge gold" title="Team Veteran">Veteran</span>}
                        {p.missNextGame && <span className="badge red" title="Misses the next game">MNG</span>}
                        {p.status === 'dead' && <span className="badge red">dead</span>}
                        {p.status === 'retired' && <span className="badge">released</span>}
                      </td>
                      <td><Statline ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} /></td>
                      <td>
                        {prof.skills.map((s, i) => <Skill key={i} name={s.name} kind={s.source === 'gained' ? 'gained' : undefined} />)}
                        <Skills list={prof.injuries} kind="injury" />
                      </td>
                      {sppMode && (
                        <td className="c">
                          <strong>{prof.sppAvailable}</strong>
                          <br /><small>of {p.sppEarned}</small>
                        </td>
                      )}
                      <td className="c money">{gp(prof.value)}</td>
                      <td className="c"><small>{p.career.td}/{p.career.cas}/{p.career.mvp}</small></td>
                      <td className="r">
                        {canEdit && !retired && p.status === 'active' && (
                          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                            {(canAdvance(p) || p.pendingCharacteristic) && (
                              <button className="small primary" onClick={() => setModal({ kind: 'advance', playerId: p.id })}>
                                {p.pendingCharacteristic ? 'Choose stat' : 'Level up'}
                              </button>
                            )}
                            <button className="small" onClick={() => setModal({ kind: 'edit', playerId: p.id })}>Edit</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <label className="row" style={{ marginTop: '0.6rem' }}>
            <input type="checkbox" checked={showGone} onChange={(e) => setShowGone(e.target.checked)} /> show dead & released players
          </label>
          {canEdit && !retired && (
            <div className="row" style={{ marginTop: '1rem' }}>
              <button className="small" onClick={() => setModal({ kind: 'redraft' })}>Re-draft for a new season</button>
              <button className="small danger" onClick={() => confirm('Retire this team for good? It will be removed from competitions that have not started.') && act({ type: 'retire_team' }, 'Team retired.')}>
                Retire team
              </button>
            </div>
          )}
        </section>
      )}

      {tab === 'matches' && (
        <section className="panel">
          {data.matches.length === 0 && <p className="muted">No matches yet.</p>}
          {data.matches.map((m) => <MatchLine key={m.id} m={m} />)}
        </section>
      )}

      {tab === 'history' && (
        <section className="panel">
          {data.log.map((l, i) => (
            <div key={i} style={{ padding: '0.35rem 0', borderBottom: '1px solid var(--line)' }}>
              <small className="muted">{fmtDate(l.at)}</small> {l.text}
            </div>
          ))}
        </section>
      )}

      {tab === 'notes' && <Notes team={team} canEdit={canEdit} save={(notes) => act({ type: 'notes', notes }, 'Notes saved.')} />}

      {modal?.kind === 'hire' && <HireModal team={team} onClose={() => setModal(null)} act={act} />}
      {modal?.kind === 'advance' && (
        <AdvanceModal team={team} player={team.players.find((p) => p.id === modal.playerId) as P} onClose={() => setModal(null)} act={act} />
      )}
      {modal?.kind === 'edit' && (
        <EditPlayerModal team={team} player={team.players.find((p) => p.id === modal.playerId)!} onClose={() => setModal(null)} act={act} canRelease={league.allowFiring || isAdmin} />
      )}
      {modal?.kind === 'player' && (
        <PlayerCard team={team} player={team.players.find((p) => p.id === modal.playerId)!} onClose={() => setModal(null)} />
      )}
      {modal?.kind === 'friendly' && <FriendlyModal teamId={Number(id)} onClose={() => setModal(null)} />}
      {modal?.kind === 'adjust' && <AdjustModal team={team} onClose={() => setModal(null)} act={act} />}
      {modal?.kind === 'redraft' && <RedraftModal team={team} onClose={() => setModal(null)} act={act} />}
    </>
  );
}

import type { Act } from '../components/TeamPanels.tsx';

function HireModal({ team, onClose, act }: { team: Team; onClose: () => void; act: Act }) {
  const roster = getRoster(team.rosterId)!;
  const [name, setName] = useState('');
  const active = activePlayers(team);
  const nonLine = active.filter((p) => !isLinemanType(roster.positions.find((x) => x.id === p.positionId)!)).length;
  return (
    <Modal title="Hire a player" onClose={onClose} wide>
      <p className="muted">
        Treasury {gp(team.treasury)} · {active.length}/{TEAM_BUILDING.maxPlayers} players · {nonLine}/{TEAM_BUILDING.maxNonLinemen} non-Linemen
      </p>
      <div className="field"><label>Name (optional)</label><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Position</th><th className="c">Have</th><th className="c">Cost</th><th><StatHeader /></th><th>Skills</th><th></th></tr></thead>
          <tbody>
            {roster.positions.map((p) => {
              const have = active.filter((x) => x.positionId === p.id).length;
              const full = have >= sevensMax(p) || active.length >= TEAM_BUILDING.maxPlayers || (!isLinemanType(p) && nonLine >= TEAM_BUILDING.maxNonLinemen);
              return (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="c">{have}/{sevensMax(p)}</td>
                  <td className="c money">{gp(p.cost)}</td>
                  <td><PositionStats p={p} /></td>
                  <td><Skills list={p.skills} /></td>
                  <td>
                    <button className="small primary" disabled={full || team.treasury < p.cost}
                      onClick={async () => { if (await act({ type: 'hire', positionId: p.id, name })) onClose(); }}>Hire</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function AdvanceModal({ team, player, onClose, act }: { team: Team; player: P; onClose: () => void; act: Act }) {
  const prof = playerProfile(team, player);
  const pos = getRoster(team.rosterId)!.positions.find((x) => x.id === player.positionId)!;
  const [primarySkill, setPrimarySkill] = useState('');
  const [secondarySkill, setSecondarySkill] = useState('');
  const avail = prof.sppAvailable;
  const cost = {
    randomPrimary: advancementCost(player, 'randomPrimary'),
    chosenPrimary: advancementCost(player, 'chosenPrimary'),
    chosenSecondary: advancementCost(player, 'chosenSecondary'),
    characteristic: advancementCost(player, 'characteristic'),
  };
  const prim = eligibleSkills(team, player, 'primary');
  const sec = eligibleSkills(team, player, 'secondary');
  const pending = player.pendingCharacteristic;
  const done = async (a: TeamAction) => { if (await act(a)) onClose(); };

  const SkillSelect = ({ list, value, set }: { list: typeof prim; value: string; set: (s: string) => void }) => (
    <select value={value} onChange={(e) => set(e.target.value)}>
      <option value="">— choose a skill —</option>
      {[...new Set(list.map((s) => s.category))].map((c: string) => (
        <optgroup key={c} label={categoryName(c)}>
          {list.filter((s) => s.category === c).map((s) => <option key={s.name} value={s.name}>{s.name}{s.elite ? ' (elite)' : ''}</option>)}
        </optgroup>
      ))}
    </select>
  );

  return (
    <Modal title={`Level up: #${player.number} ${player.name}`} onClose={onClose}>
      <div className="row" style={{ marginBottom: '0.6rem' }}>
        <Statline ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} />
        <span className="badge gold">{avail} SPP available</span>
        <span className="badge">{player.advancements.length}/{MAX_ADVANCEMENTS} advancements</span>
        <span className="badge">Primary {cats(pos.primary)} · Secondary {cats(pos.secondary)}</span>
      </div>
      {pending ? (
        <>
          <div className="alert warn">
            Characteristic roll: <span className="dice">D8 = {pending.roll}</span>. Choose one of the improvements below, or take a chosen
            Primary or Secondary skill instead (the {pending.spp} SPP are already spent).
          </div>
          <div className="row">
            {pending.options.map((s) => (
              <button key={s} className="primary" onClick={() => done({ type: 'take_characteristic', playerId: player.id, stat: s })}>+1 {s}</button>
            ))}
            {pending.options.length === 0 && <span className="muted">No characteristic can be improved — take a skill instead.</span>}
          </div>
          <h3 style={{ marginTop: '1rem' }}>…or a skill instead</h3>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <SkillSelect list={prim} value={primarySkill} set={setPrimarySkill} />
            <button disabled={!primarySkill} onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'primary', method: 'chosen', skill: primarySkill, viaCharacteristic: true })}>Take primary</button>
          </div>
          <div className="row" style={{ flexWrap: 'nowrap', marginTop: '0.4rem' }}>
            <SkillSelect list={sec} value={secondarySkill} set={setSecondarySkill} />
            <button disabled={!secondarySkill} onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'secondary', method: 'chosen', skill: secondarySkill, viaCharacteristic: true })}>Take secondary</button>
          </div>
        </>
      ) : (
        <div className="stack">
          <div className="card">
            <div className="row between">
              <strong>Random Primary skill</strong>
              <span className="badge">{cost.randomPrimary ?? '—'} SPP</span>
            </div>
            <p className="muted" style={{ margin: '0.2rem 0' }}>The site picks a random skill from {pos.primary.map(categoryName).join(' / ')} that the player does not have.</p>
            <button disabled={cost.randomPrimary == null || avail < cost.randomPrimary || !prim.length}
              onClick={() => confirm('Roll a random Primary skill?') && done({ type: 'advance_skill', playerId: player.id, source: 'primary', method: 'random' })}>Roll random skill</button>
          </div>
          <div className="card">
            <div className="row between"><strong>Chosen Primary skill</strong><span className="badge">{cost.chosenPrimary ?? '—'} SPP</span></div>
            <div className="row" style={{ flexWrap: 'nowrap', marginTop: '0.4rem' }}>
              <SkillSelect list={prim} value={primarySkill} set={setPrimarySkill} />
              <button disabled={!primarySkill || cost.chosenPrimary == null || avail < cost.chosenPrimary}
                onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'primary', method: 'chosen', skill: primarySkill })}>Take</button>
            </div>
          </div>
          <div className="card">
            <div className="row between"><strong>Chosen Secondary skill</strong><span className="badge">{cost.chosenSecondary ?? '—'} SPP</span></div>
            <div className="row" style={{ flexWrap: 'nowrap', marginTop: '0.4rem' }}>
              <SkillSelect list={sec} value={secondarySkill} set={setSecondarySkill} />
              <button disabled={!secondarySkill || cost.chosenSecondary == null || avail < cost.chosenSecondary}
                onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'secondary', method: 'chosen', skill: secondarySkill })}>Take</button>
            </div>
          </div>
          <div className="card">
            <div className="row between"><strong>Characteristic improvement</strong><span className="badge">{cost.characteristic ?? '—'} SPP</span></div>
            <p className="muted" style={{ margin: '0.2rem 0' }}>Roll a D8 on the characteristic table, then pick from the allowed improvements (or a chosen skill instead).</p>
            <button disabled={cost.characteristic == null || avail < cost.characteristic}
              onClick={() => confirm(`Spend ${cost.characteristic} SPP and roll on the characteristic table?`) && act({ type: 'roll_characteristic', playerId: player.id })}>Roll D8</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function EditPlayerModal({ team, player, onClose, act, canRelease }: { team: Team; player: Player; onClose: () => void; act: Act; canRelease: boolean }) {
  const [name, setName] = useState(player.name);
  const [number, setNumber] = useState(player.number);
  return (
    <Modal title={`Edit #${player.number} ${player.name}`} onClose={onClose}>
      <div className="row">
        <div className="field" style={{ flex: 1 }}><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
        <div className="field"><label>Number</label><input className="num" type="number" min={1} max={99} value={number} onChange={(e) => setNumber(+e.target.value)} /></div>
      </div>
      <div className="row between">
        <button className="primary" onClick={async () => { if (await act({ type: 'edit_player', playerId: player.id, name, number }, 'Player updated.')) onClose(); }}>Save</button>
        {canRelease ? (
          <button className="danger" onClick={async () => {
            if (confirm(`Release ${player.name}? There is no refund.`) && await act({ type: 'fire', playerId: player.id })) onClose();
          }}>Release player</button>
        ) : <small className="muted">Players can't be released in this league.</small>}
      </div>
      <p className="muted" style={{ marginTop: '0.6rem', fontSize: '0.85rem' }}>
        {team.name}: released players stay in the history but no longer count toward the roster or team value.
      </p>
    </Modal>
  );
}

function PlayerCard({ team, player, onClose }: { team: Team; player: Player; onClose: () => void }) {
  const prof = playerProfile(team, player);
  const pos = getRoster(team.rosterId)!.positions.find((x) => x.id === player.positionId)!;
  const c = player.career;
  return (
    <Modal title={`#${player.number} ${player.name}`} onClose={onClose}>
      <p className="muted">{pos.name} · {prof.level} · value {gp(prof.value)}</p>
      <div className="row"><StatHeader /></div>
      <div className="row"><Statline ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} /></div>
      <h3 style={{ marginTop: '0.8rem' }}>Skills</h3>
      {prof.skills.map((s, i) => <Skill key={i} name={s.name} kind={s.source === 'gained' ? 'gained' : undefined} />)}
      {prof.injuries.length > 0 && (<><h3>Injuries</h3><Skills list={prof.injuries} kind="injury" /></>)}
      <h3>Advancements</h3>
      {player.advancements.length === 0 && <p className="muted">None yet.</p>}
      <ul>
        {player.advancements.map((a, i) => (
          <li key={i}>{a.kind === 'skill' ? `${a.skill} (${a.method} ${a.source})` : `+1 ${a.stat} (D8 roll ${a.roll ?? '?'})`} — {a.spp} SPP, +{gp(a.value)}</li>
        ))}
      </ul>
      <h3>Career</h3>
      <div className="stat-tiles">
        {[['Games', c.games], ['TD', c.td], ['CAS', c.cas], ['Kills', c.kills], ['Comp', c.cmp], ['Int', c.int], ['TTM', c.ttm], ['MVP', c.mvp], ['SPP', player.sppEarned]].map(([k, v]) => (
          <div className="tile" key={k as string}><div className="k">{k}</div><div className="v">{v}</div></div>
        ))}
      </div>
    </Modal>
  );
}

function FriendlyModal({ teamId, onClose }: { teamId: number; onClose: () => void }) {
  const nav = useNavigate();
  const { data } = useApi<TeamSummary[]>('/teams');
  const [opp, setOpp] = useState('');
  const [err, setErr] = useState('');
  return (
    <Modal title="Arrange a friendly" onClose={onClose}>
      <p className="muted">Friendlies don't count for any competition table, but the post-game sequence (SPP, injuries, winnings) still applies.</p>
      <select value={opp} onChange={(e) => setOpp(e.target.value)}>
        <option value="">— opponent —</option>
        {(data ?? []).filter((t) => t.id !== teamId && t.status === 'active').map((t) => <option key={t.id} value={t.id}>{t.name} ({t.rosterName}, {t.coachName})</option>)}
      </select>
      {err && <div className="alert error">{err}</div>}
      <button className="primary" style={{ marginTop: '0.8rem' }} disabled={!opp}
        onClick={async () => {
          try { const r = await api.post<{ id: number }>('/matches', { homeTeamId: teamId, awayTeamId: +opp }); nav(`/matches/${r.id}`); }
          catch (e) { setErr((e as Error).message); }
        }}>Create match</button>
    </Modal>
  );
}

function AdjustModal({ team, onClose, act }: { team: Team; onClose: () => void; act: Act }) {
  const [treasury, setTreasury] = useState(0);
  const [fans, setFans] = useState(0);
  const [rerolls, setRerolls] = useState(0);
  const [playerId, setPlayerId] = useState('');
  const [spp, setSpp] = useState(0);
  const [reason, setReason] = useState('');
  const player = team.players.find((p) => p.id === playerId);
  return (
    <Modal title="Commissioner adjustment" onClose={onClose}>
      <p className="muted">Fix mistakes or apply house rules. Every change is written to the team history.</p>
      <div className="row">
        <div className="field"><label>Treasury ± (k)</label><input className="num" type="number" step={5} value={treasury} onChange={(e) => setTreasury(+e.target.value)} /></div>
        <div className="field"><label>Fans ±</label><input className="num" type="number" value={fans} onChange={(e) => setFans(+e.target.value)} /></div>
        <div className="field"><label>Re-rolls ±</label><input className="num" type="number" value={rerolls} onChange={(e) => setRerolls(+e.target.value)} /></div>
      </div>
      <div className="field"><label>Reason</label><input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <div className="row">
        <button onClick={() => act({ type: 'adjust', treasury: treasury ? treasury * 1000 : undefined, dedicatedFans: fans || undefined, rerolls: rerolls || undefined, reason })}>Apply team changes</button>
        <button onClick={() => act({ type: 'adjust', grantSevensToken: true, reason })}>Grant a Sevens advancement</button>
      </div>
      <hr style={{ borderColor: 'var(--line)', margin: '1rem 0' }} />
      <div className="field">
        <label>Player</label>
        <select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
          <option value="">— choose —</option>
          {team.players.map((p) => <option key={p.id} value={p.id}>#{p.number} {p.name} ({p.status})</option>)}
        </select>
      </div>
      {player && (
        <div className="stack">
          <div className="row">
            <div className="field"><label>SPP ±</label><input className="num" type="number" value={spp} onChange={(e) => setSpp(+e.target.value)} /></div>
            <button disabled={!spp} onClick={() => act({ type: 'adjust', playerId, spp, reason })}>Apply SPP</button>
          </div>
          <div className="row">
            {player.missNextGame && <button onClick={() => act({ type: 'adjust', playerId, clearMng: true, reason })}>Clear Miss Next Game</button>}
            {player.advancements.length > 0 && <button onClick={() => act({ type: 'adjust', playerId, removeLastAdvancement: true, reason })}>Undo last advancement (refund SPP)</button>}
            {player.status !== 'active' && <button onClick={() => act({ type: 'adjust', playerId, revive: true, reason })}>Return to roster</button>}
          </div>
          {player.injuries.map((inj, i) => (
            <button key={i} className="small" onClick={() => act({ type: 'adjust', playerId, removeInjury: i, reason })}>Remove injury: {inj.label}</button>
          ))}
        </div>
      )}
    </Modal>
  );
}

function Notes({ team, canEdit, save }: { team: Team; canEdit: boolean; save: (n: string) => void }) {
  const [notes, setNotes] = useState(team.notes ?? '');
  return (
    <section className="panel">
      {canEdit ? (
        <>
          <textarea rows={10} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Team fluff, colours, rivalries…" />
          <button className="primary" style={{ marginTop: '0.5rem' }} onClick={() => save(notes)}>Save notes</button>
        </>
      ) : <div className="rule-text">{team.notes || <span className="muted">No notes.</span>}</div>}
    </section>
  );
}
