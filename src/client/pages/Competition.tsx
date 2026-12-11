import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, gp, useApi } from '../util.tsx';
import { teamsPerCoachLimit, type CompetitionSettings, type Standing } from '../../shared/competition.ts';
import type { Ruleset } from '../../shared/ruleset.ts';
import { Empty, Fixture, PageHeader, TeamCrest, fmtDay, localToday, type MatchSummary, type TeamSummary } from '../components/Ui.tsx';
import { CompetitionForm, FORMAT_LABEL, STATUS_LABEL } from './Competitions.tsx';
import { IconBall, IconCalendar, IconScroll, IconShield, IconSkull, IconStar, IconSwords, IconTrophy } from '../art/Icons.tsx';

interface Leader { teamId: number; teamName: string; playerId: string; name: string; number: number; td: number; cas: number; cmp: number; int: number; mvp: number; kills: number; spp: number }
interface CompDetail {
  id: number; name: string; format: string; status: string; settings: CompetitionSettings; rulesetId: number | null; rules: Ruleset;
  teams: TeamSummary[]; matches: MatchSummary[]; standings: Standing[];
  leaders: Record<'td' | 'cas' | 'cmp' | 'int' | 'mvp' | 'spp', Leader[]>;
}

export function CompetitionPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const { data, error, reload } = useApi<CompDetail>(`/competitions/${id}`);
  const allTeams = useApi<TeamSummary[]>('/teams');
  const [err, setErr] = useState('');
  const [joinId, setJoinId] = useState('');
  const [editing, setEditing] = useState(false);
  const [opp, setOpp] = useState({ mine: '', theirs: '' });
  const [tab, setTab] = useState<'table' | 'fixtures' | 'leaders' | 'activity'>('table');
  if (!data) return <Loading error={error} />;

  const act = async (fn: () => Promise<unknown>) => {
    setErr('');
    try { await fn(); reload(); } catch (e) { setErr((e as Error).message); }
  };
  const teamById = (tid: number) => data.teams.find((t) => t.id === tid);
  const mine = (allTeams.data ?? []).filter((t) => t.coachId === me?.id && t.status === 'active' && !data.teams.some((x) => x.id === t.id));
  const joinable = mine.filter((t) => t.rulesetId === data.rulesetId && (!data.settings.allowedRosters.length || data.settings.allowedRosters.includes(t.rosterId)));
  const wrongRuleset = mine.filter((t) => t.rulesetId !== data.rulesetId);
  const myInComp = data.teams.filter((t) => t.coachId === me?.id);
  const perCoach = teamsPerCoachLimit(data.settings);
  const atLimit = perCoach > 0 && myInComp.length >= perCoach;
  const rounds = [...new Set(data.matches.map((m) => m.round ?? 0))].sort((a, b) => a - b);
  const canJoin = data.status === 'signup' || (data.format === 'open' && data.status !== 'finished');
  const played = data.matches.filter((m) => m.status === 'confirmed').length;
  const champion = (() => {
    if (data.status !== 'finished') return null;
    if (data.format === 'knockout') {
      const last = data.matches.filter((m) => m.status === 'confirmed').at(-1);
      if (!last?.score) return null;
      const c = last.score[0] > last.score[1] ? last.home : last.away;
      return c ? teamById(c.id) ?? null : null;
    }
    return data.standings[0] ? teamById(data.standings[0].teamId) ?? null : null;
  })();

  return (
    <>
      <PageHeader
        kicker={<>{FORMAT_LABEL[data.format]} · <Link to={`/rulesets/${data.rulesetId ?? ''}`}>{data.rules.name}</Link></>}
        title={data.name}
        sub={
          <>
            <span className={`badge ${data.status === 'signup' ? 'green' : data.status === 'active' ? 'gold' : 'dark'}`}>{STATUS_LABEL[data.status] ?? data.status}</span>
            <span className="badge">{data.teams.length}{data.settings.maxTeams ? `/${data.settings.maxTeams}` : ''} teams</span>
            <span className="badge">W/D/L {data.settings.points.win}/{data.settings.points.draw}/{data.settings.points.loss} pts</span>
            {data.settings.maxTeamValue ? <span className="badge">TV cap {gp(data.settings.maxTeamValue)}</span> : null}
            <span className="badge">{perCoach ? `Max ${perCoach} team${perCoach > 1 ? 's' : ''} per coach` : 'Any number of teams per coach'}</span>
          </>
        }
        actions={me?.is_admin ? (
          <>
            {data.status === 'signup' && data.format !== 'open' && (
              <button className="primary" disabled={data.teams.length < 2} onClick={() => act(() => api.post(`/competitions/${id}/start`))}>Start & generate fixtures</button>
            )}
            {data.status === 'active' && data.format === 'knockout' && (
              <button className="primary" onClick={() => act(() => api.post(`/competitions/${id}/next-round`))}>Next round</button>
            )}
            <button className="ghost" onClick={() => setEditing(true)}>Edit</button>
            {data.status !== 'finished' && (
              <button className="ghost" onClick={() => confirm('Finish this competition? Unplayed fixtures become void.') && act(() => api.post(`/competitions/${id}/finish`))}>Finish</button>
            )}
            {!data.matches.some((m) => m.status === 'confirmed') && (
              <button className="danger" onClick={() => confirm('Delete this competition?') && api.del(`/competitions/${id}`).then(() => nav('/competitions'))}>Delete</button>
            )}
          </>
        ) : null}
      />

      {champion && (
        <div className="champion-banner">
          <IconTrophy size={46} />
          <TeamCrest rosterId={champion.rosterId} colors={champion.colors} image={champion.image} size={54} />
          <div style={{ minWidth: 0 }}>
            <div className="kicker">Champions</div>
            <Link to={`/teams/${champion.id}`} className="champ-name">{champion.name}</Link>
            <div className="muted">coach {champion.coachName}</div>
          </div>
        </div>
      )}
      {data.settings.description && <div className="panel rule-text">{data.settings.description}</div>}
      {err && <div className="alert error">{err}</div>}

      {canJoin && (joinable.length > 0 || wrongRuleset.length > 0) && (
        <section className="panel join-panel">
          <h2>Enter a team</h2>
          {atLimit ? (
            <p className="muted" style={{ margin: 0 }}>You have entered {myInComp.length} team{myInComp.length > 1 ? 's' : ''}, the most this competition allows per coach.</p>
          ) : joinable.length > 0 ? (
            <div className="row">
              <select value={joinId} onChange={(e) => setJoinId(e.target.value)} style={{ flex: '1 1 220px', width: 'auto', minWidth: 0 }}>
                <option value="">— choose your team —</option>
                {joinable.map((t) => <option key={t.id} value={t.id}>{t.name} (TV {gp(t.tv)})</option>)}
              </select>
              <button className="primary" disabled={!joinId} onClick={() => act(() => api.post(`/competitions/${id}/join`, { teamId: +joinId }))}>Join</button>
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>None of your teams can enter yet.</p>
          )}
          {wrongRuleset.length > 0 && (
            <p className="muted" style={{ margin: '0.5rem 0 0' }}>
              Only teams built under <strong>{data.rules.name}</strong> can join. Not eligible: {wrongRuleset.map((t) => `${t.name} (${t.rulesetName})`).join(', ')}.
              {' '}<Link to="/teams/new">Build a team for this ruleset</Link>.
            </p>
          )}
        </section>
      )}

      <div className="tabs">
        <button className={tab === 'table' ? 'active' : ''} onClick={() => setTab('table')}>{data.format === 'knockout' ? 'Teams' : 'Standings'}</button>
        <button className={tab === 'fixtures' ? 'active' : ''} onClick={() => setTab('fixtures')}>Fixtures ({played}/{data.matches.filter((m) => m.status !== 'void').length})</button>
        <button className={tab === 'leaders' ? 'active' : ''} onClick={() => setTab('leaders')}>Leaderboards</button>
        <button className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')}>Activity</button>
      </div>

      {tab === 'table' && (
        <section className="panel flush">
          {data.teams.length === 0 ? <Empty icon={<IconShield size={44} />}>No teams have joined yet.</Empty> : (
            <div className="table-wrap">
              <table className="standings">
                <thead>
                  <tr><th className="c">#</th><th>Team</th><th className="c">P</th><th className="c">W</th><th className="c">D</th><th className="c">L</th><th className="c">TD±</th><th className="c">CAS±</th><th className="c">Pts</th></tr>
                </thead>
                <tbody>
                  {data.standings.map((s, i) => {
                    const t = teamById(s.teamId);
                    const diff = (n: number) => `${n > 0 ? '+' : ''}${n}`;
                    return (
                      <tr key={s.teamId} className={t?.coachId === me?.id ? 'highlight' : ''}>
                        <td className="num">{i + 1}</td>
                        <td style={{ minWidth: 180 }}>
                          <div className="row" style={{ flexWrap: 'nowrap', gap: '0.55rem' }}>
                            {t && <TeamCrest rosterId={t.rosterId} colors={t.colors} image={t.image} size={30} />}
                            <div style={{ minWidth: 0 }}>
                              <Link to={`/teams/${s.teamId}`} className="pname">{t?.name}</Link>
                              <div className="ppos">{t?.rosterName} · {t?.coachName}</div>
                            </div>
                          </div>
                        </td>
                        <td className="c">{s.played}</td><td className="c">{s.won}</td><td className="c">{s.drawn}</td><td className="c">{s.lost}</td>
                        <td className="c">{diff(s.tdFor - s.tdAgainst)}</td>
                        <td className="c">{diff(s.casFor - s.casAgainst)}</td>
                        <td className="c"><strong className="pts">{s.points}</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data.status === 'signup' && myInComp.length > 0 && (
            <div className="panel-foot btn-row">
              {myInComp.map((t) => (
                <button key={t.id} className="small ghost" onClick={() => act(() => api.post(`/competitions/${id}/leave`, { teamId: t.id }))}>Withdraw {t.name}</button>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'fixtures' && (
        <section className="panel">
          <h2>Fixtures & results</h2>
          {data.format === 'open' && data.status !== 'finished' && myInComp.length > 0 && (
            <div className="card" style={{ marginBottom: '0.8rem' }}>
              <div className="section-mini"><IconSwords size={16} /> Arrange a match</div>
              <div className="row">
                <select value={opp.mine} onChange={(e) => setOpp({ ...opp, mine: e.target.value })} style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }}>
                  <option value="">your team</option>
                  {myInComp.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <span className="vs">vs</span>
                <select value={opp.theirs} onChange={(e) => setOpp({ ...opp, theirs: e.target.value })} style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }}>
                  <option value="">opponent</option>
                  {data.teams.filter((t) => t.coachId !== me?.id).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.coachName})</option>)}
                </select>
                <button className="primary" disabled={!opp.mine || !opp.theirs}
                  onClick={() => act(async () => {
                    const r = await api.post<{ id: number }>('/matches', { homeTeamId: +opp.mine, awayTeamId: +opp.theirs, competitionId: data.id });
                    nav(`/matches/${r.id}`);
                  })}>Create</button>
              </div>
            </div>
          )}
          {data.matches.length === 0 && (
            <Empty icon={<IconCalendar size={44} />}>
              {data.status === 'signup' ? 'Fixtures are generated when the commissioner starts the competition.' : 'No matches yet.'}
            </Empty>
          )}
          {rounds.map((r) => {
            const ms = data.matches.filter((m) => (m.round ?? 0) === r && m.status !== 'void');
            if (!ms.length) return null;
            return (
              <div key={r} className="round">
                {r > 0 && (
                  <div className="round-head">
                    <h3 className="round-title">{data.format === 'knockout' ? knockoutRoundName(r, data.matches) : `Round ${r}`}</h3>
                    <PlayBy due={data.settings.deadlines[r]} open={ms.some((m) => m.status !== 'confirmed')} admin={!!me?.is_admin && data.status !== 'finished'}
                      onChange={(v) => act(() => {
                        const deadlines = { ...data.settings.deadlines };
                        if (v) deadlines[r] = v; else delete deadlines[r];
                        return api.put(`/competitions/${id}`, { settings: { deadlines } });
                      })} />
                  </div>
                )}
                {ms.map((m) => <Fixture key={m.id} m={m} />)}
              </div>
            );
          })}
        </section>
      )}

      {tab === 'leaders' && (
        <section className="panel">
          <h2>Leaderboards</h2>
          {played === 0 ? <Empty icon={<IconStar size={44} />}>Leaderboards fill up once results are confirmed.</Empty> : (
            <div className="grid cols-3">
              <LeaderBoard title="Touchdowns" icon={<IconBall size={16} />} list={data.leaders.td} k="td" />
              <LeaderBoard title="Casualties" icon={<IconSkull size={16} />} list={data.leaders.cas} k="cas" />
              {data.rules.progression === 'spp' && <LeaderBoard title="Star Player Points" icon={<IconStar size={16} />} list={data.leaders.spp} k="spp" />}
              <LeaderBoard title="Completions" icon={<IconScroll size={16} />} list={data.leaders.cmp} k="cmp" />
              <LeaderBoard title="Interceptions" icon={<IconShield size={16} />} list={data.leaders.int} k="int" />
              <LeaderBoard title="MVP awards" icon={<IconTrophy size={16} />} list={data.leaders.mvp} k="mvp" />
            </div>
          )}
        </section>
      )}

      {tab === 'activity' && <Activity compId={data.id} teams={data.teams} />}

      {editing && <CompetitionForm existing={data} teamsJoined={data.teams.length} onClose={() => setEditing(false)} />}
    </>
  );
}

/** A round's play-by date: shown to everyone, set by the commissioner. Coaches get an email reminder two days before. */
function PlayBy({ due, open, admin, onChange }: { due?: string; open: boolean; admin: boolean; onChange: (v: string) => void }) {
  const overdue = open && !!due && localToday() > due;
  return (
    <div className="row play-by">
      {due && !admin && <span className={`badge ${overdue ? 'red' : open ? '' : 'dark'}`}>{overdue ? 'Overdue: ' : ''}play by {fmtDay(due)}</span>}
      {admin && (
        <label className="row" style={{ margin: 0 }} title="Coaches with unplayed games get an email reminder two days before">
          {overdue ? <span className="badge red">Overdue</span> : null} Play by
          <input type="date" value={due ?? ''} onChange={(e) => onChange(e.target.value)} aria-label="Play-by date" style={{ width: 'auto' }} />
        </label>
      )}
    </div>
  );
}

function LeaderBoard({ title, icon, list, k }: { title: string; icon: ReactNode; list: Leader[]; k: keyof Leader }) {
  return (
    <div className="card">
      <div className="section-mini">{icon} {title}</div>
      {list.length === 0 ? <p className="muted" style={{ margin: 0 }}>No one yet.</p> : (
        <ol className="leader-list">
          {list.map((l, i) => (
            <li key={`${l.teamId}:${l.playerId}`}>
              <span className="rank">{i + 1}</span>
              <Link to={`/teams/${l.teamId}`} className="who-l"><b>{l.name}</b><small className="muted">#{l.number} · {l.teamName}</small></Link>
              <span className="val">{l[k]}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function knockoutRoundName(r: number, matches: MatchSummary[]) {
  const inRound = matches.filter((m) => m.round === r && m.status !== 'void').length;
  if (inRound === 1) return 'Final';
  if (inRound === 2) return 'Semi-finals';
  if (inRound === 4) return 'Quarter-finals';
  return `Round ${r}`;
}

// ---------------------------------------------------------------- activity log

interface ActivityEntry { id: number; teamId: number; teamName: string; rosterId: string; kind: string; text: string; at: string; by: string | null }

/** What each kind of roster change is called in the activity log. */
const ACTIVITY_KINDS: Record<string, { label: string; group: string }> = {
  match: { label: 'Result', group: 'results' }, revert: { label: 'Result reverted', group: 'results' },
  hire: { label: 'Hired', group: 'roster' }, fire: { label: 'Released', group: 'roster' }, set_veteran: { label: 'Veteran', group: 'roster' },
  buy_reroll: { label: 'Re-roll', group: 'roster' }, buy_staff: { label: 'Staff', group: 'roster' }, drop_staff: { label: 'Staff', group: 'roster' },
  edit_player: { label: 'Player', group: 'roster' }, rename_player: { label: 'Player', group: 'roster' }, pro_offer: { label: 'Pro offer', group: 'roster' },
  advance_skill: { label: 'Level-up', group: 'levelups' }, pick_random_skill: { label: 'Level-up', group: 'levelups' },
  roll_characteristic: { label: 'Level-up', group: 'levelups' }, take_characteristic: { label: 'Level-up', group: 'levelups' },
  sevens_primary: { label: 'Advancement', group: 'levelups' }, sevens_secondary_player: { label: 'Advancement', group: 'levelups' },
  sevens_secondary_roll: { label: 'Advancement', group: 'levelups' }, sevens_secondary_pick: { label: 'Advancement', group: 'levelups' },
  sevens_forfeit: { label: 'Advancement', group: 'levelups' },
  adjust: { label: 'Commissioner', group: 'commissioner' }, transfer: { label: 'Commissioner', group: 'commissioner' },
  offseason_rolls: { label: 'Off-season', group: 'roster' }, redraft: { label: 'Re-draft', group: 'roster' },
  join: { label: 'Joined', group: 'team' }, create: { label: 'Founded', group: 'team' }, retire: { label: 'Retired', group: 'team' },
  retire_team: { label: 'Retired', group: 'team' }, rename_team: { label: 'Renamed', group: 'team' }, image: { label: 'Team image', group: 'team' },
};
const ACTIVITY_GROUPS: { id: string; label: string }[] = [
  { id: '', label: 'Everything' }, { id: 'results', label: 'Results' }, { id: 'levelups', label: 'Level-ups' },
  { id: 'roster', label: 'Hiring and roster' }, { id: 'commissioner', label: 'Commissioner changes' }, { id: 'team', label: 'Team' },
];
const BADGE: Record<string, string> = { results: 'green', levelups: 'gold', commissioner: 'red', team: 'blue', roster: 'dark' };
const kindOf = (k: string) => ACTIVITY_KINDS[k] ?? { label: 'Change', group: 'roster' };
const fmtWhen = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Every change to the rosters of the teams in this competition, for every coach to see. */
function Activity({ compId, teams }: { compId: number; teams: TeamSummary[] }) {
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');
  const [team, setTeam] = useState('');
  const [group, setGroup] = useState('');
  const load = async (before?: number) => {
    try {
      const r = await api.get<{ entries: ActivityEntry[]; more: boolean }>(`/competitions/${compId}/activity${before ? `?before=${before}` : ''}`);
      setEntries((cur) => (before && cur ? [...cur, ...r.entries] : r.entries));
      setMore(r.more);
    } catch (e) { setErr((e as ApiError).message); }
  };
  useEffect(() => { void load(); }, [compId]);
  if (!entries) return <section className="panel"><h2>Activity</h2><Loading error={err} /></section>;
  const shown = entries.filter((e) => (!team || String(e.teamId) === team) && (!group || kindOf(e.kind).group === group));
  return (
    <section className="panel activity">
      <h2>Activity</h2>
      <p className="muted" style={{ marginTop: 0 }}>Every change to the rosters of the teams in this competition since they joined: results, injuries, level-ups, hiring and firing, and commissioner adjustments. Click a team to see its roster.</p>
      <div className="row activity-filters">
        <select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team">
          <option value="">All teams</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Kind of change">
          {ACTIVITY_GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      </div>
      {shown.length === 0 ? <Empty>Nothing yet{team || group ? ' for this choice' : ''}.</Empty> : (
        <ul className="activity-list">
          {shown.map((e) => {
            const k = kindOf(e.kind);
            return (
              <li key={e.id} className={`act-${k.group}`}>
                <div className="act-head">
                  <TeamCrest rosterId={e.rosterId} size={22} />
                  <Link to={`/teams/${e.teamId}`}><b>{e.teamName}</b></Link>
                  <span className={`badge ${BADGE[k.group] ?? 'dark'}`}>{k.label}</span>
                  <time className="muted">{fmtWhen(e.at)}{e.by ? ` · ${e.by}` : ''}</time>
                </div>
                <div className="act-text">{e.text}</div>
              </li>
            );
          })}
        </ul>
      )}
      {more && <button className="small ghost" onClick={() => load(entries[entries.length - 1].id)}>Show older</button>}
    </section>
  );
}
