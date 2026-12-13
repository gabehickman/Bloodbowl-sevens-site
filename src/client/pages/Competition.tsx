import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { TIER_FORMAT_LABEL, allowedTiersText, entryRefusal, tierFormat, tierName } from '../../shared/tiers.ts';
import { ApiError, api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, gp, useApi } from '../util.tsx';
import { teamsPerCoachLimit, type CompetitionSettings, type Squad, type SquadStanding, type Standing } from '../../shared/competition.ts';
import { describeStage, isElimination, isFreePlay, stageName, type StageConfig } from '../../shared/stages.ts';
import type { Ruleset } from '../../shared/ruleset.ts';
import { Empty, Fixture, PageHeader, TeamCrest, fmtDay, localToday, type MatchSummary, type TeamSummary } from '../components/Ui.tsx';
import { CompetitionForm, FORMAT_LABEL, STATUS_LABEL } from './Competitions.tsx';
import { IconBall, IconCalendar, IconScroll, IconShield, IconSkull, IconStar, IconSwords, IconTrophy } from '../art/Icons.tsx';
import { plural } from '../../shared/stages.ts';

interface Leader { teamId: number; teamName: string; playerId: string; name: string; number: number; td: number; cas: number; cmp: number; int: number; mvp: number; kills: number; spp: number }
interface GroupView { teams: number[]; ranking: number[]; table: Standing[] | null; champion: number | null; complete: boolean }
interface StageView {
  index: number; name: string; type: StageConfig['type']; firstRound: number; complete: boolean; current: boolean;
  groups: GroupView[]; draws: Record<string, (number | null)[]>; ladder: number[] | null;
}
interface CompDetail {
  id: number; name: string; format: string; status: string; settings: CompetitionSettings; rulesetId: number | null; rules: Ruleset;
  teams: TeamSummary[]; matches: MatchSummary[]; standings: Standing[]; squads: SquadStanding[];
  leaders: Record<'td' | 'cas' | 'cmp' | 'int' | 'mvp' | 'spp', Leader[]>;
  stage: number; stages: StageView[]; withdrawn: number[]; champion: number | null; validation: string[];
  nextStage: { index: number; name: string; ready: boolean; entrants: number[] | null } | null;
  /** A new season's divisions after promotion and relegation, in order. */
  presetOrder: number[] | null;
  /** Games each team conceded, and the teams suspended for conceding too often. */
  concessions: Record<number, number>;
  suspended: number[];
}
/** A one-stage competition's stage is just its table, bracket or ladder. */
const plainName = (cfg: StageConfig) => (cfg.type === 'ladder' ? 'Ladder' : isElimination(cfg.type) ? 'Bracket' : 'Table');
const GROUP = (g: number) => `Group ${String.fromCharCode(65 + (g % 26))}${g >= 26 ? Math.floor(g / 26) : ''}`;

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
  const [seedOrder, setSeedOrder] = useState<number[]>([]);
  const [season, setSeason] = useState({ name: '', move: 1 });
  const [tab, setTab] = useState<'table' | 'fixtures' | 'leaders' | 'activity'>('table');
  // moving to another competition (a new season) starts its seeding afresh
  useEffect(() => { setSeedOrder([]); setErr(''); }, [id]);
  if (!data) return <Loading error={error} />;

  const act = async (fn: () => Promise<unknown>) => {
    setErr('');
    try { await fn(); reload(); } catch (e) { setErr((e as Error).message); }
  };
  const teamById = (tid: number) => data.teams.find((t) => t.id === tid);
  const mine = (allTeams.data ?? []).filter((t) => t.coachId === me?.id && t.status === 'active' && !data.teams.some((x) => x.id === t.id));
  const sameRules = mine.filter((t) => t.rulesetId === data.rulesetId);
  const refusedEntry = sameRules.flatMap((t) => { const why = entryRefusal(data.settings, data.rules, t.rosterId, t.tv); return why ? [{ t, why }] : []; });
  const joinable = sameRules.filter((t) => !refusedEntry.some((x) => x.t.id === t.id));
  const tf = tierFormat(data.rules);
  const wrongRuleset = mine.filter((t) => t.rulesetId !== data.rulesetId);
  const myInComp = data.teams.filter((t) => t.coachId === me?.id);
  const perCoach = teamsPerCoachLimit(data.settings);
  const atLimit = perCoach > 0 && myInComp.length >= perCoach;
  const cfgs = data.settings.stages;
  const curCfg = cfgs[Math.max(0, data.stage)];
  const freeNow = isFreePlay(curCfg.type) && data.status !== 'finished' && (data.status === 'active' || data.stage <= 0);
  const canJoin = data.status === 'signup' || (data.status === 'active' && data.stage === 0 && isFreePlay(cfgs[0].type));
  const played = data.matches.filter((m) => m.status === 'confirmed' || m.status === 'forfeit').length;
  const champion = data.status === 'finished' && data.champion ? teamById(data.champion) ?? null : null;
  const out = new Set(data.withdrawn);
  const ladder = data.stages[data.stage]?.ladder ?? null;
  // on a ladder, a team may only challenge the teams a few places above it
  const opponents = data.teams.filter((t) => t.coachId !== me?.id && !out.has(t.id) && (() => {
    if (!ladder || curCfg.type !== 'ladder' || !opp.mine) return true;
    const gap = ladder.indexOf(+opp.mine) - ladder.indexOf(t.id);
    return Math.abs(gap) <= curCfg.challengeRange;
  })());

  // a stage seeded by hand: the teams to put in order, kept in the order the commissioner chose
  const toSeed = !me?.is_admin ? null
    : data.status === 'signup' && cfgs[0].seeding === 'manual' ? data.teams.map((t) => t.id)
    : data.nextStage?.ready && data.nextStage.entrants ? data.nextStage.entrants : null;
  const startOrder = seedOrder.length ? seedOrder : data.status === 'signup' ? data.presetOrder ?? [] : [];
  const ordered = toSeed ? [...startOrder.filter((t) => toSeed.includes(t)), ...toSeed.filter((t) => !startOrder.includes(t))] : [];
  const divisions = cfgs[0].type === 'round_robin' && cfgs[0].groups > 1 && data.stages.length > 0;
  const orderBody = toSeed ? { order: ordered } : {};

  return (
    <>
      <PageHeader
        kicker={<>{FORMAT_LABEL[data.format] ?? data.format} · <Link to={`/rulesets/${data.rulesetId ?? ''}`}>{data.rules.name}</Link></>}
        title={data.name}
        sub={
          <>
            <span className={`badge ${data.status === 'signup' ? 'green' : data.status === 'active' ? 'gold' : 'dark'}`}>{STATUS_LABEL[data.status] ?? data.status}</span>
            <span className="badge">{data.settings.maxTeams ? `${data.teams.length}/${data.settings.maxTeams} teams` : plural(data.teams.length, 'team')}</span>
            <span className="badge">W/D/L {data.settings.points.win}/{data.settings.points.draw}/{data.settings.points.loss} pts</span>
            {data.settings.maxTeamValue ? <span className="badge">TV cap {gp(data.settings.maxTeamValue)}</span> : null}
            {data.settings.minTeamValue ? <span className="badge">TV at least {gp(data.settings.minTeamValue)}</span> : null}
            {data.settings.allowedTiers.length ? <Link to="/tiers" className="badge">{TIER_FORMAT_LABEL[tf]}: {allowedTiersText(tf, data.settings.allowedTiers)}</Link> : null}
            {Object.entries(data.settings.tierMaxTeamValue).map(([t, cap]) => <span key={t} className="badge">{tierName(tf, +t)} TV cap {gp(cap)}</span>)}
            <span className="badge">{perCoach ? `Max ${perCoach} team${perCoach > 1 ? 's' : ''} per coach` : 'Any number of teams per coach'}</span>
          </>
        }
        actions={me?.is_admin ? (
          <>
            {data.status === 'signup' && (
              <button className="primary" disabled={data.validation.length > 0 || (data.teams.length < 2 && !isFreePlay(cfgs[0].type))}
                title={data.validation[0] ?? ''} onClick={() => act(() => api.post(`/competitions/${id}/start`, orderBody))}>
                {isFreePlay(cfgs[0].type) ? 'Start' : 'Start & generate fixtures'}
              </button>
            )}
            {data.nextStage?.ready && (
              <button className="primary" onClick={() => confirm(`Start ${data.nextStage!.name}?${isFreePlay(curCfg.type) ? ' Games not yet played in this stage are voided.' : ''}`) && act(() => api.post(`/competitions/${id}/next-stage`, orderBody))}>
                Start {data.nextStage.name}
              </button>
            )}
            <button className="ghost" onClick={() => setEditing(true)}>Edit</button>
            {data.status !== 'finished' && (
              <button className="ghost" onClick={() => confirm('Finish this competition? Unplayed fixtures become void.') && act(() => api.post(`/competitions/${id}/finish`))}>Finish</button>
            )}
            {!data.matches.some((m) => m.status === 'confirmed' || m.status === 'forfeit') && (
              <button className="danger" onClick={() => confirm('Delete this competition?') && api.del(`/competitions/${id}`).then(() => nav('/competitions'), (e: Error) => setErr(e.message))}>Delete</button>
            )}
          </>
        ) : null}
      />

      {champion && (
        <div className="champion-banner">
          <IconTrophy size={46} />
          <TeamCrest rosterId={champion.rosterId} colors={champion.colors} image={champion.image} crest={champion.crest} size={54} />
          <div style={{ minWidth: 0 }}>
            <div className="kicker">Champions</div>
            <Link to={`/teams/${champion.id}`} className="champ-name">{champion.name}</Link>
            <div className="muted">coach {champion.coachName}</div>
          </div>
        </div>
      )}
      {data.settings.description && <div className="panel rule-text">{data.settings.description}</div>}
      {err && <div className="alert error">{err}</div>}
      {data.suspended.length > 0 && data.status !== 'finished' && (
        <div className="alert warn">
          Suspended for conceding {data.settings.concessionLimit} game{data.settings.concessionLimit > 1 ? 's' : ''}: their games wait until the commissioner lifts it.
          <ul>{data.suspended.map((tid) => (
            <li key={tid}>{teamById(tid)?.name ?? `Team ${tid}`}{me?.is_admin && <> <button className="small" onClick={() => act(() => api.post(`/competitions/${id}/lift-suspension`, { teamId: tid }))}>Lift suspension</button></>}</li>
          ))}</ul>
        </div>
      )}
      {data.status === 'signup' && data.validation.length > 0 && me?.is_admin && (
        <div className="alert warn">Not ready to start with {data.teams.length} teams: <ul>{data.validation.map((v, i) => <li key={i}>{v}</li>)}</ul></div>
      )}
      {data.status === 'active' && data.stages[data.stage]?.complete && !data.nextStage && !isElimination(curCfg.type) && me?.is_admin && (
        <div className="alert ok">Every game is played. Check the table (and any points adjustments), then press Finish to crown the champion.</div>
      )}
      {data.nextStage && !data.nextStage.ready && (
        <div className="alert">Next: <b>{data.nextStage.name}</b>. It starts {isElimination(curCfg.type) && !data.nextStage.entrants ? 'by itself' : 'when the commissioner presses Start'} once every game of {data.stages[data.stage].name} is played.</div>
      )}

      {data.status === 'finished' && me?.is_admin && (
        <section className="panel">
          <h2>Next season</h2>
          <p className="muted">Start a new competition with the same ruleset and format, with every team still active entered again.{divisions ? ' Division 1 is the top division.' : ''}</p>
          <form className="row" onSubmit={(e) => {
            e.preventDefault();
            setErr('');
            api.post<{ id: number }>(`/competitions/${id}/next-season`, { name: season.name, move: divisions ? season.move : 0 })
              .then((r) => nav(`/competitions/${r.id}`), (x) => setErr((x as Error).message));
          }}>
            <input value={season.name} onChange={(e) => setSeason({ ...season, name: e.target.value })} placeholder={`${data.name}, next season`} aria-label="Name of the next season" style={{ flex: '1 1 14rem' }} required />
            {divisions && (
              <label className="row" style={{ margin: 0 }}>
                Up and down between divisions <input className="num" type="number" min={0} max={8} value={season.move} onChange={(e) => setSeason({ ...season, move: Math.max(0, Math.min(8, +e.target.value || 0)) })} aria-label="Teams promoted and relegated" style={{ width: '4.5rem' }} />
              </label>
            )}
            <button className="primary">Create next season</button>
          </form>
        </section>
      )}
      {toSeed && toSeed.length > 0 && (
        <section className="panel">
          <h2>Seeding for {data.status === 'signup' ? stageName(cfgs[0], 0) : data.nextStage!.name}</h2>
          <p className="muted">You set this stage's seeding. Put the teams in order, best seed first, then press Start.</p>
          <ol className="tiebreak-list seed-list">
            {ordered.map((t, i) => {
              const team = data.teams.find((x) => x.id === t);
              const move = (d: number) => { const n = [...ordered]; [n[i], n[i + d]] = [n[i + d], n[i]]; setSeedOrder(n); };
              return (
                <li key={t}>
                  <span>{team?.name ?? `Team ${t}`}{team ? <span className="muted"> · {team.coachName}</span> : null}</span>
                  <button type="button" className="small ghost" disabled={i === 0} onClick={() => move(-1)} aria-label={`Move ${team?.name ?? t} up`}>↑</button>
                  <button type="button" className="small ghost" disabled={i === ordered.length - 1} onClick={() => move(1)} aria-label={`Move ${team?.name ?? t} down`}>↓</button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {canJoin && (sameRules.length > 0 || wrongRuleset.length > 0) && (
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
          {refusedEntry.length > 0 && !atLimit && (
            <ul className="muted entry-refused">{refusedEntry.map(({ t, why }) => <li key={t.id}><b>{t.name}</b>: {why}</li>)}</ul>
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
        <button className={tab === 'table' ? 'active' : ''} onClick={() => setTab('table')}>{!data.stages.length ? 'Teams & format' : cfgs.length === 1 ? plainName(cfgs[0]) : 'Standings'}</button>
        <button className={tab === 'fixtures' ? 'active' : ''} onClick={() => setTab('fixtures')}>Fixtures ({played}/{data.matches.filter((m) => m.status !== 'void').length})</button>
        <button className={tab === 'leaders' ? 'active' : ''} onClick={() => setTab('leaders')}>Leaderboards</button>
        <button className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')}>Activity</button>
      </div>

      {tab === 'table' && (
        <>
          {[...data.stages].reverse().map((sv) => (
            <StagePanel key={sv.index} sv={sv} cfg={cfgs[sv.index]} next={cfgs[sv.index + 1]} prevGroups={cfgs[sv.index - 1]?.groups} data={data} myId={me?.id}
              onChallenge={(mineId, theirs) => act(async () => {
                const r = await api.post<{ id: number }>('/matches', { homeTeamId: mineId, awayTeamId: theirs, competitionId: data.id });
                nav(`/matches/${r.id}`);
              })} />
          ))}
          {cfgs.length > 1 || !data.stages.length ? (
            <section className="panel">
              <h2>Format</h2>
              <ol className="stage-summary">
                {cfgs.map((c, i) => (
                  <li key={i} className={i === data.stage ? 'current' : i < data.stage ? 'done' : ''}>
                    <b>{stageName(c, i)}.</b> {describeStage(c, i, cfgs[i - 1]?.groups)}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          {!data.stages.length && (
            <section className="panel flush">
              {data.teams.length === 0 ? <Empty icon={<IconShield size={44} />}>No teams have joined yet.</Empty> : (
                <StandingsTable rows={data.standings} data={data} myId={me?.id} />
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
          {data.squads.length > 0 && <SquadTable data={data} />}
          {me?.is_admin && data.status === 'active' && <CommissionerTools data={data} act={act} />}
          {me?.is_admin && data.status !== 'finished' && data.teams.length > 1 && <SquadEditor data={data} act={act} />}
        </>
      )}

      {tab === 'fixtures' && (
        <section className="panel">
          <h2>Fixtures & results</h2>
          {freeNow && myInComp.some((t) => !out.has(t.id)) && (
            <div className="card" style={{ marginBottom: '0.8rem' }}>
              <div className="section-mini"><IconSwords size={16} /> {curCfg.type === 'ladder' ? `Make a challenge (up to ${curCfg.challengeRange} ${curCfg.challengeRange === 1 ? 'place' : 'places'} above)` : 'Arrange a match'}</div>
              <div className="row">
                <select value={opp.mine} onChange={(e) => setOpp({ ...opp, mine: e.target.value })} style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }}>
                  <option value="">your team</option>
                  {myInComp.filter((t) => !out.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <span className="vs">vs</span>
                <select value={opp.theirs} onChange={(e) => setOpp({ ...opp, theirs: e.target.value })} style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }}>
                  <option value="">opponent</option>
                  {opponents.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.coachName})</option>)}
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
          <FixtureList data={data} admin={!!me?.is_admin} act={act} />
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
  // Keep what is being typed here and save once: a half-typed date (year 0002 while typing 2027) must not be sent, and each keystroke must not be a request.
  const [typed, setTyped] = useState(due ?? '');
  useEffect(() => setTyped(due ?? ''), [due]);
  const commit = () => {
    if (typed === (due ?? '')) return;
    if (typed === '' || (/^\d{4}-\d{2}-\d{2}$/.test(typed) && +typed.slice(0, 4) >= 2000)) onChange(typed);
    else setTyped(due ?? '');
  };
  return (
    <div className="row play-by">
      {due && !admin && <span className={`badge ${overdue ? 'red' : open ? '' : 'dark'}`}>{overdue ? 'Overdue: ' : ''}play by {fmtDay(due)}</span>}
      {admin && (
        <label className="row" style={{ margin: 0 }} title="Coaches with unplayed games get an email reminder two days before">
          {overdue ? <span className="badge red">Overdue</span> : null} Play by
          <input type="date" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} aria-label="Play-by date" style={{ width: 'auto' }} />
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

// ---------------------------------------------------------------- stages

/** The ties of a round, by name: Final, Semi-finals, Quarter-finals or Round N. */
function roundName(r: number, ms: MatchSummary[], elimination: boolean) {
  if (!elimination) return `Round ${r}`;
  const ties = new Set(ms.filter((m) => m.tie !== '3rd').map((m) => `${m.grp}:${m.tie}`)).size;
  const groups = new Set(ms.map((m) => m.grp)).size;
  const per = ties / Math.max(1, groups);
  if (per === 1) return 'Final';
  if (per === 2) return 'Semi-finals';
  if (per === 4) return 'Quarter-finals';
  return `Round ${r}`;
}

/** What a fixture is within its stage: the group, and the game of a tie. */
function fixtureLabel(m: MatchSummary, cfg: StageConfig | undefined, groups: number) {
  const parts: string[] = [];
  if (groups > 1) parts.push(GROUP(m.grp ?? 0));
  if (m.tie === '3rd') parts.push('Third-place game');
  if (cfg && isElimination(cfg.type) && (m.game ?? 1) > 1) parts.push(cfg.seriesType === 'aggregate' || cfg.finalSeriesType === 'aggregate' ? `Leg ${m.game}` : `Game ${m.game}`);
  return parts.length ? parts.join(' · ') : undefined;
}

function FixtureList({ data, admin, act }: { data: CompDetail; admin: boolean; act: (fn: () => Promise<unknown>) => void }) {
  const live = data.matches.filter((m) => m.status !== 'void');
  const stageIds = [...new Set(live.map((m) => m.stage ?? 0))].sort((a, b) => a - b);
  return (
    <>
      {stageIds.map((si) => {
        const cfg = data.settings.stages[si];
        const sv = data.stages[si];
        const ms = live.filter((m) => (m.stage ?? 0) === si);
        const rounds = [...new Set(ms.map((m) => m.round ?? 0))].sort((a, b) => a - b);
        return (
          <div key={si}>
            {stageIds.length > 1 || data.settings.stages.length > 1 ? <h3 className="stage-title">{sv?.name ?? `Stage ${si + 1}`}</h3> : null}
            {rounds.map((r) => {
              const inRound = ms.filter((m) => (m.round ?? 0) === r);
              return (
                <div key={r} className="round">
                  {r > 0 && (
                    <div className="round-head">
                      <h3 className="round-title">{roundName(r, inRound, !!cfg && isElimination(cfg.type))}</h3>
                      {data.settings.holdRounds && r > data.settings.openRound && data.status !== 'finished' && (
                        <span className="badge dark" title="The commissioner opens each round in turn">Held</span>
                      )}
                      {admin && data.settings.holdRounds && r === data.settings.openRound + 1 && data.status === 'active' && (
                        <button className="small" onClick={() => act(() => api.post(`/competitions/${data.id}/open-round`, { round: r }))}>Open this round</button>
                      )}
                      <PlayBy due={data.settings.deadlines[r]} open={inRound.some((m) => m.status === 'scheduled' || m.status === 'submitted')} admin={admin && data.status !== 'finished'}
                        onChange={(v) => act(() => {
                          const deadlines = { ...data.settings.deadlines };
                          if (v) deadlines[r] = v; else delete deadlines[r];
                          return api.put(`/competitions/${data.id}`, { settings: { deadlines } });
                        })} />
                    </div>
                  )}
                  {inRound.map((m) => <Fixture key={m.id} m={m} label={fixtureLabel(m, cfg, sv?.groups.length ?? 1)} />)}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

function StandingsTable({ rows, data, myId, qualify = 0 }: { rows: Standing[]; data: CompDetail; myId?: number; qualify?: number }) {
  const teamById = (tid: number) => data.teams.find((t) => t.id === tid);
  const b = data.settings.bonus;
  const showBonus = !!(b.td || b.cas || b.cleanSheet || b.narrowLoss || b.concede);
  const out = new Set(data.withdrawn);
  const diff = (n: number) => `${n > 0 ? '+' : ''}${n}`;
  return (
    <div className="table-wrap">
      <table className="standings">
        <thead>
          <tr><th className="c">#</th><th>Team</th><th className="c">P</th><th className="c">W</th><th className="c">D</th><th className="c">L</th><th className="c">TD±</th><th className="c">CAS±</th>{showBonus && <th className="c" title="Bonus points">B</th>}<th className="c">Pts</th></tr>
        </thead>
        <tbody>
          {rows.map((s, i) => {
            const t = teamById(s.teamId);
            return (
              <tr key={s.teamId} className={[t?.coachId === myId ? 'highlight' : '', i < qualify && !out.has(s.teamId) ? 'qualify' : '', out.has(s.teamId) ? 'withdrawn' : ''].filter(Boolean).join(' ')}>
                <td className="num">{i + 1}</td>
                <td style={{ minWidth: 180 }}>
                  <div className="row" style={{ flexWrap: 'nowrap', gap: '0.55rem' }}>
                    {t && <TeamCrest rosterId={t.rosterId} colors={t.colors} image={t.image} crest={t.crest} size={30} />}
                    <div style={{ minWidth: 0 }}>
                      <Link to={`/teams/${s.teamId}`} className="pname">{t?.name}</Link>
                      <div className="ppos">{t?.rosterName} · {t?.coachName}{out.has(s.teamId) ? ' · withdrawn' : ''}{data.concessions[s.teamId] ? ` · conceded ${data.concessions[s.teamId]}` : ''}{data.suspended.includes(s.teamId) ? ' · suspended' : ''}</div>
                    </div>
                  </div>
                </td>
                <td className="c">{s.played}</td><td className="c">{s.won}</td><td className="c">{s.drawn}</td><td className="c">{s.lost}</td>
                <td className="c">{diff(s.tdFor - s.tdAgainst)}</td>
                <td className="c">{diff(s.casFor - s.casAgainst)}</td>
                {showBonus && <td className="c">{s.bonus}</td>}
                <td className="c"><strong className="pts">{s.points}</strong></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function StagePanel({ sv, cfg, next, prevGroups, data, myId, onChallenge }: {
  sv: StageView; cfg: StageConfig; next?: StageConfig; prevGroups?: number; data: CompDetail; myId?: number;
  onChallenge: (mine: number, theirs: number) => void;
}) {
  const teamById = (tid: number) => data.teams.find((t) => t.id === tid);
  const qualify = next ? next.qualifyPerGroup : 0;
  const ms = data.matches.filter((m) => (m.stage ?? 0) === sv.index && m.status !== 'void');
  return (
    <section className={`panel${isElimination(cfg.type) || cfg.type === 'ladder' ? '' : ' flush'}`}>
      <div className="stage-panel-head">
        <h2>{data.settings.stages.length === 1 && !cfg.name ? plainName(cfg) : sv.name}</h2>
        <span className={`badge ${sv.current && !sv.complete ? 'gold' : 'dark'}`}>{sv.current ? (sv.complete ? 'Complete' : 'In progress') : 'Finished'}</span>
      </div>
      <p className="muted stage-desc">{describeStage(cfg, sv.index, prevGroups)}{qualify ? ` The top ${qualify}${sv.groups.length > 1 ? ' of each group' : ''} go through.` : ''}</p>
      {sv.groups.map((g, gi) => (
        <div key={gi} className="stage-group">
          {sv.groups.length > 1 && <h3 className="group-title">{GROUP(gi)}{g.champion ? ` · won by ${teamById(g.champion)?.name ?? ''}` : ''}</h3>}
          {cfg.type === 'ladder' ? (
            <LadderView order={sv.ladder ?? g.ranking} data={data} myId={myId} cfg={cfg} matches={ms} active={sv.current && data.status === 'active'} onChallenge={onChallenge} />
          ) : g.table ? (
            <StandingsTable rows={g.table} data={data} myId={myId} qualify={qualify} />
          ) : (
            <Bracket matches={ms.filter((m) => (m.grp ?? 0) === gi)} data={data} firstRound={sv.firstRound} ranking={g.ranking} complete={g.complete} />
          )}
        </div>
      ))}
    </section>
  );
}

/** An elimination stage as columns of rounds, each tie with its games. */
function Bracket({ matches, data, firstRound, ranking, complete }: { matches: MatchSummary[]; data: CompDetail; firstRound: number; ranking: number[]; complete: boolean }) {
  const name = (tid: number | undefined) => (tid ? data.teams.find((t) => t.id === tid)?.name ?? '?' : 'bye');
  const rounds = [...new Set(matches.map((m) => m.round ?? 0))].sort((a, b) => a - b);
  if (!rounds.length) return <Empty>No games drawn yet.</Empty>;
  return (
    <>
      <div className="bracket">
        {rounds.map((r) => {
          const inRound = matches.filter((m) => m.round === r);
          const ties = [...new Set(inRound.map((m) => m.tie ?? ''))];
          return (
            <div key={r} className="bracket-round">
              <div className="bracket-head">{roundName(r, inRound, true)} <small className="muted">R{r - firstRound + 1}</small></div>
              {ties.map((tie) => {
                const games = inRound.filter((m) => m.tie === tie).sort((a, b) => (a.game ?? 1) - (b.game ?? 1));
                const a = games[0].home?.id, b = games[0].away?.id;
                const wins = (tid?: number) => games.filter((g) => g.winnerId === tid && tid != null).length;
                return (
                  <div key={tie} className="tie-card">
                    {tie === '3rd' && <div className="muted tie-tag">Third place</div>}
                    {[a, b].map((tid) => (
                      <div key={tid ?? 'x'} className="tie-team">
                        <span className="tie-name">{name(tid)}</span>
                        <span className="tie-games">
                          {games.map((g) => (
                            <Link key={g.id} to={`/matches/${g.id}`} className={g.winnerId === tid ? 'won' : ''}>
                              {g.status === 'scheduled' || g.status === 'submitted' ? '–' : g.home?.id === tid ? g.score?.[0] ?? '·' : g.score?.[1] ?? '·'}{g.walkover ? '*' : ''}
                            </Link>
                          ))}
                          {games.length > 1 && <b className="tie-wins">{wins(tid)}</b>}
                        </span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {complete && (
        <p className="muted bracket-foot">Final order: {ranking.slice(0, 4).map((t, i) => `${i + 1}. ${name(t)}`).join(' · ')}{ranking.length > 4 ? ' …' : ''}. <small>* walkover</small></p>
      )}
    </>
  );
}

function LadderView({ order, data, myId, cfg, matches, active, onChallenge }: {
  order: number[]; data: CompDetail; myId?: number; cfg: StageConfig; matches: MatchSummary[]; active: boolean; onChallenge: (mine: number, theirs: number) => void;
}) {
  const out = new Set(data.withdrawn);
  const busy = (tid: number) => matches.some((m) => (m.status === 'scheduled' || m.status === 'submitted') && (m.home?.id === tid || m.away?.id === tid));
  return (
    <ol className="ladder-list">
      {order.map((tid, i) => {
        const t = data.teams.find((x) => x.id === tid);
        const mine = data.teams.filter((x) => x.coachId === myId && !out.has(x.id) && !busy(x.id));
        // my teams below this one, within range
        const challengers = mine.filter((x) => { const at = order.indexOf(x.id); return at > i && at - i <= cfg.challengeRange; });
        return (
          <li key={tid} className={`${t?.coachId === myId ? 'mine' : ''}${out.has(tid) ? ' withdrawn' : ''}`}>
            <span className="rank">{i + 1}</span>
            {t && <TeamCrest rosterId={t.rosterId} colors={t.colors} image={t.image} crest={t.crest} size={28} />}
            <Link to={`/teams/${tid}`} className="who-l"><b>{t?.name}</b><small className="muted">{t?.coachName}{busy(tid) ? ' · challenge pending' : ''}{out.has(tid) ? ' · withdrawn' : ''}</small></Link>
            {active && !out.has(tid) && !busy(tid) && challengers.map((c) => (
              <button key={c.id} className="small" onClick={() => onChallenge(c.id, tid)}>{challengers.length > 1 ? `Challenge with ${c.name}` : 'Challenge'}</button>
            ))}
          </li>
        );
      })}
    </ol>
  );
}

/** Withdrawing a team and adjusting points: the commissioner's tools for a running competition. */
function CommissionerTools({ data, act }: { data: CompDetail; act: (fn: () => Promise<unknown>) => void }) {
  const [team, setTeam] = useState('');
  const [adj, setAdj] = useState({ team: '', points: '', reason: '' });
  const out = new Set(data.withdrawn);
  const inPlay = data.teams.filter((t) => !out.has(t.id));
  const name = (tid: number) => data.teams.find((t) => t.id === tid)?.name ?? '?';
  const list = data.settings.adjustments;
  const save = (adjustments: CompetitionSettings['adjustments']) => act(() => api.put(`/competitions/${data.id}`, { settings: { adjustments } }));
  return (
    <section className="panel">
      <h2>Commissioner tools</h2>
      <div className="grid cols-2">
        <div className="card">
          <div className="section-mini">Withdraw a team</div>
          <p className="muted" style={{ marginTop: 0 }}>Its remaining games become walkovers for the opponents, it drops to the bottom of the table and goes no further.</p>
          <div className="row">
            <select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team to withdraw" style={{ flex: '1 1 160px', width: 'auto' }}>
              <option value="">— team —</option>
              {inPlay.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="danger small" disabled={!team} onClick={() => confirm(`Withdraw ${name(+team)}? This cannot be undone.`) && act(() => api.post(`/competitions/${data.id}/withdraw`, { teamId: +team }))}>Withdraw</button>
          </div>
        </div>
        <div className="card">
          <div className="section-mini">Adjust points</div>
          <p className="muted" style={{ marginTop: 0 }}>Add or take away table points in {data.stages[data.stage]?.name ?? 'this stage'} (for example −3 for ducking a game).</p>
          <div className="row">
            <select value={adj.team} onChange={(e) => setAdj({ ...adj, team: e.target.value })} aria-label="Team to adjust" style={{ flex: '1 1 140px', width: 'auto' }}>
              <option value="">— team —</option>
              {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input className="num" type="number" min={-99} max={99} value={adj.points} placeholder="±pts" aria-label="Points" onChange={(e) => setAdj({ ...adj, points: e.target.value })} style={{ width: '5rem' }} />
            <input value={adj.reason} placeholder="Reason" aria-label="Reason" maxLength={200} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} style={{ flex: '2 1 160px', width: 'auto' }} />
            <button className="small" disabled={!adj.team || !+adj.points}
              onClick={() => { save([...list, { teamId: +adj.team, points: Math.trunc(+adj.points), reason: adj.reason, stage: Math.max(0, data.stage) }]); setAdj({ team: '', points: '', reason: '' }); }}>Add</button>
          </div>
          {list.length > 0 && (
            <ul className="adjust-list">
              {list.map((a, i) => (
                <li key={i}>
                  <b>{a.points > 0 ? '+' : ''}{a.points}</b> {name(a.teamId)} <span className="muted">({data.stages[a.stage]?.name ?? `stage ${a.stage + 1}`}{a.reason ? `: ${a.reason}` : ''})</span>
                  <button className="small ghost" onClick={() => save(list.filter((_, j) => j !== i))} aria-label="Remove adjustment">✕</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- squads

function SquadTable({ data }: { data: CompDetail }) {
  const name = (t: number) => data.teams.find((x) => x.id === t)?.name ?? '?';
  return (
    <section className="panel flush">
      <div className="panel-head"><h2>Squad table</h2></div>
      <div className="table-wrap">
        <table className="standings">
          <thead><tr><th className="c">#</th><th>Squad</th><th className="c">P</th><th className="c">W</th><th className="c">D</th><th className="c">L</th><th className="c">TD</th><th className="c">CAS</th><th className="c">Pts</th></tr></thead>
          <tbody>
            {data.squads.map((q, i) => (
              <tr key={q.name}>
                <td className="num">{i + 1}</td>
                <td><b>{q.name}</b><br /><small>{q.teamIds.map(name).join(', ')}</small></td>
                <td className="num">{q.played}</td><td className="num">{q.won}</td><td className="num">{q.drawn}</td><td className="num">{q.lost}</td>
                <td className="num">{q.tdFor}–{q.tdAgainst}</td><td className="num">{q.casFor}–{q.casAgainst}</td><td className="num"><b>{q.points}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Commissioner: group the entered teams into squads (NAF team events); squad-mates are kept apart in pairings. */
function SquadEditor({ data, act }: { data: CompDetail; act: (fn: () => Promise<unknown>) => void }) {
  const [draft, setDraft] = useState<{ name: string; teamIds: number[] }>({ name: '', teamIds: [] });
  const squads: Squad[] = data.settings.squads;
  const taken = new Set(squads.flatMap((q) => q.teamIds));
  const free = data.teams.filter((t) => !taken.has(t.id));
  const name = (t: number) => data.teams.find((x) => x.id === t)?.name ?? '?';
  const save = (next: Squad[]) => act(() => api.put(`/competitions/${data.id}`, { settings: { squads: next } }));
  return (
    <section className="panel">
      <h2>Squads</h2>
      <p className="muted" style={{ marginTop: 0 }}>For a squad event: the squad table adds up each squad's results, and squad-mates are kept apart in pairings and draws where possible.</p>
      {squads.length > 0 && (
        <ul className="adjust-list">
          {squads.map((q, i) => (
            <li key={q.name}>
              <b>{q.name}</b> <span className="muted">{q.teamIds.map(name).join(', ')}</span>
              <button className="small ghost" onClick={() => save(squads.filter((_, j) => j !== i))} aria-label={`Remove squad ${q.name}`}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 && (
        <form onSubmit={(e) => { e.preventDefault(); save([...squads, draft]); setDraft({ name: '', teamIds: [] }); }}>
          <div className="row">
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Squad name" aria-label="Squad name" maxLength={60} style={{ flex: '1 1 12rem', width: 'auto' }} />
            <button className="small" disabled={!draft.name.trim() || !draft.teamIds.length}>Add squad</button>
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {free.map((t) => (
              <label key={t.id} className="check">
                <input type="checkbox" checked={draft.teamIds.includes(t.id)} onChange={(e) => setDraft({ ...draft, teamIds: e.target.checked ? [...draft.teamIds, t.id] : draft.teamIds.filter((x) => x !== t.id) })} />
                <span>{t.name}</span>
              </label>
            ))}
          </div>
        </form>
      )}
    </section>
  );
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
