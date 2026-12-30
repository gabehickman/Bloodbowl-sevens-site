import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Loading, Modal, fmtDate, gp, useApi } from '../util.tsx';
import { ROSTERS, getRoster, categoryName, skillInfo } from '../../shared/rules.ts';
import { SkillPicker, SkillText } from '../components/SkillPicker.tsx';
import { NumberInput } from '../components/NumberInput.tsx';
import { MAX_ADVANCEMENTS } from '../../shared/config.ts';
import {
  HATRED_BANNED, advancementCost, activePlayers, canLevelUp, eligibleSkills, isLinemanType, nextAdvancementAt, playerProfile, positionMax,
  rerollPurchaseCost, compareNumbers, SHIRT_NUMBER, type TeamAction, type TeamValue,
} from '../../shared/engine.ts';
import type { Ruleset } from '../../shared/ruleset.ts';
import { randomPlayerName } from '../../shared/names.ts';
import { TeamSheet } from '../components/TeamSheet.tsx';
import { ProOffers, RedraftModal, SevensPanel, VeteranPicker, type Act } from '../components/TeamPanels.tsx';
import type { Player, Team } from '../../shared/types.ts';
import { PositionStats, Skill, Skills, StatHeader, StatTable, Statline, cats } from '../components/Bits.tsx';
import { Empty, Fixture, PageHeader, PriceTag, TeamCrest, Tile, teamColors, type MatchSummary, type TeamSummary } from '../components/Ui.tsx';
import {
  IconApothecary, IconBall, IconCoin, IconDice, IconFans, IconHelmet, IconLevelUp, IconMegaphone, IconPlus, IconReroll,
  IconScroll, IconShield, IconSkull, IconStar, IconSwords, IconTrophy, IconWhistle,
} from '../art/Icons.tsx';

interface TeamResponse {
  summary: TeamSummary; team: Team; rules: Ruleset; value: TeamValue; canEdit: boolean;
  log: { kind: string; text: string; at: string }[];
  matches: MatchSummary[];
  competitions: { id: number; name: string; status: string }[];
}

type ModalState =
  | null
  | { kind: 'hire' } | { kind: 'redraft' } | { kind: 'friendly' } | { kind: 'adjust' } | { kind: 'identity' }
  | { kind: 'advance'; playerId: string } | { kind: 'edit'; playerId: string } | { kind: 'player'; playerId: string };

type TabId = 'roster' | 'matches' | 'stats' | 'history' | 'notes';
const TABS: { id: TabId; label: string }[] = [
  { id: 'roster', label: 'Roster' }, { id: 'matches', label: 'Matches' }, { id: 'stats', label: 'Stats' },
  { id: 'history', label: 'History' }, { id: 'notes', label: 'Notes' },
];

export function TeamPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const { data, error, reload } = useApi<TeamResponse>(`/teams/${id}`);
  const [tab, setTab] = useState<TabId>('roster');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; details?: string[] } | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [showGone, setShowGone] = useState(false);

  if (!data) return <Loading error={error} />;
  const { team, value, canEdit, summary, rules } = data;
  const sppMode = rules.progression === 'spp';
  const roster = getRoster(team.rosterId)!;
  const isAdmin = !!me?.is_admin;
  const retired = summary.status === 'retired';
  const editable = canEdit && !retired;
  const colors = teamColors(team.rosterId, team.colors);

  const act: Act = async (action, okText) => {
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

  const players = team.players
    .filter((p) => showGone || p.status === 'active')
    .sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || compareNumbers(a.number, b.number));
  const active = activePlayers(team);
  const posName = (pid: string) => roster.positions.find((x) => x.id === pid)?.name ?? pid;
  const levelUps = active.filter((p) => canLevelUp(p, rules));
  const rrPrice = rerollPurchaseCost(team, rules);
  const playerById = (pid: string) => team.players.find((p) => p.id === pid)!;

  return (
    <div className="team-page" style={{ '--team-primary': colors.primary, '--team-secondary': colors.secondary } as CSSProperties}>
      <PageHeader
        crest={editable
          ? <Link to={`/teams/${id}/crest`} className="crest-edit" title="Design your crest"><TeamCrest rosterId={team.rosterId} colors={team.colors} image={summary.image} crest={team.crest} size={84} title={`${team.name} crest`} /><span className="crest-edit-label">Edit crest</span></Link>
          : <TeamCrest rosterId={team.rosterId} colors={team.colors} image={summary.image} crest={team.crest} size={84} title={`${team.name} crest`} />}
        kicker={<>{roster.name} · <Link to={`/rulesets/${summary.rulesetId ?? ''}`}>{summary.rulesetName}</Link>{team.season && team.season > 1 ? ` · season ${team.season}` : ''}</>}
        title={team.name}
        sub={
          <>
            <span>Coach {summary.coachName}</span>
            {retired && <span className="badge red">Retired</span>}
            {data.competitions.map((c) => <Link key={c.id} to={`/competitions/${c.id}`} className="badge blue">{c.name}</Link>)}
          </>
        }
        actions={(
          <>
            {editable && (
              <>
                <button className="primary" onClick={() => setModal({ kind: 'hire' })}><IconPlus size={16} /> Hire player</button>
                <button onClick={() => setModal({ kind: 'friendly' })}><IconSwords size={16} /> Friendly</button>
                <button className="ghost" onClick={() => setModal({ kind: 'identity' })}><IconShield size={16} /> Name & colours</button>
                {isAdmin && <button className="ghost" onClick={() => setModal({ kind: 'adjust' })}>Adjust</button>}
              </>
            )}
            <button className="ghost" onClick={() => window.print()} title="A one-page team sheet to take to the table">Print team sheet</button>
          </>
        )}
      />

      {/* a report waiting to be confirmed locks the roster: say which, and who it waits for */}
      {data.matches.filter((m) => m.status === 'submitted').map((m) => {
        const mine = m.waitingFor?.coachId === me?.id;
        return (
          <div key={m.id} className="alert warn team-alert">
            <span><b>Roster locked.</b> The report of {m.home?.name} v {m.away?.name} is waiting for {mine ? 'you' : m.waitingFor?.coachName ?? 'the other coach'} to confirm it.
              Until it is confirmed or rejected, level-ups, hiring and buying wait.</span>
            <Link className="btn small" to={`/matches/${m.id}`}>{mine ? 'Review and confirm' : 'Open the match'}</Link>
          </div>
        );
      })}
      {data.matches.filter((m) => m.online).map((m) => (
        <div key={m.id} className="alert team-alert">
          <span><span className="live-pill">{m.online === 'live' ? 'Live' : 'Waiting'}</span>{' '}
            {m.home?.name} v {m.away?.name} {m.online === 'live' ? 'is being played on the virtual pitch.' : 'is waiting for both coaches to press Start the match on the virtual pitch.'}</span>
          <Link className="btn small" to={`/matches/${m.id}/board`}>Go to the pitch</Link>
        </div>
      ))}
      <div className="stat-tiles">
        <Tile label="Team value" icon={<IconTrophy size={16} />} value={gp(value.tv)}>{value.ctv !== value.tv && <small className="muted">Current {gp(value.ctv)}</small>}</Tile>
        <Tile label="Treasury" icon={<IconCoin size={16} />} value={gp(team.treasury)} />
        <Tile label="Record" icon={<IconBall size={16} />} value={<>{team.record.w}<small>W</small> {team.record.d}<small>D</small> {team.record.l}<small>L</small></>} />
        <Tile label="Players" icon={<IconHelmet size={16} />} value={<>{active.length}<small> / {rules.maxPlayers}</small></>} />
        <Tile label="Re-rolls" icon={<IconReroll size={16} />} value={<>{team.rerolls}<small> / {rules.maxRerolls}</small></>}>
          {editable && team.rerolls < rules.maxRerolls && <button className="tiny" disabled={team.treasury < rrPrice} title={team.treasury < rrPrice ? 'Not enough gold' : undefined} onClick={() => act({ type: 'buy_reroll' })}>+ Buy {gp(rrPrice)}</button>}
        </Tile>
        <Tile label="Dedicated fans" icon={<IconFans size={16} />} value={<>{team.dedicatedFans}<small> / {rules.dedicatedFansMax}</small></>} />
        <Tile label="Apothecary" icon={<IconApothecary size={16} />} value={roster.apothecary ? (team.apothecary ? 'Yes' : 'No') : 'n/a'}>
          {editable && roster.apothecary && !team.apothecary && <button className="tiny" disabled={team.treasury < rules.apothecaryCost} onClick={() => act({ type: 'buy_staff', staff: 'apothecary' })}>+ Hire {gp(rules.apothecaryCost)}</button>}
        </Tile>
        <Tile label="Asst. coaches" icon={<IconWhistle size={16} />} value={<>{team.assistantCoaches}<small> / {rules.maxAssistantCoaches}</small></>}>
          {editable && team.assistantCoaches < rules.maxAssistantCoaches && <button className="tiny" disabled={team.treasury < rules.assistantCoachCost} onClick={() => act({ type: 'buy_staff', staff: 'assistantCoaches' })}>+ {gp(rules.assistantCoachCost)}</button>}
        </Tile>
        <Tile label="Cheerleaders" icon={<IconMegaphone size={16} />} value={<>{team.cheerleaders}<small> / {rules.maxCheerleaders}</small></>}>
          {editable && team.cheerleaders < rules.maxCheerleaders && <button className="tiny" disabled={team.treasury < rules.cheerleaderCost} onClick={() => act({ type: 'buy_staff', staff: 'cheerleaders' })}>+ {gp(rules.cheerleaderCost)}</button>}
        </Tile>
      </div>

      {!canEdit && (
        <div className="alert info view-only" role="note">
          <IconShield size={16} /> You are viewing {summary.coachName}'s team. Only {summary.coachName} and the commissioner can change it.
        </div>
      )}
      {canEdit && isAdmin && summary.coachId !== me?.id && (
        <div className="alert warn view-only" role="note">
          <IconShield size={16} /> Commissioner: this is {summary.coachName}'s team. You can change it, and every change shows in the team history and the competition activity log.
        </div>
      )}
      {msg && (
        <div className={`alert ${msg.ok ? 'ok' : 'error'}${modal ? ' toast' : ''}`} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
          {msg.details && msg.details.length > 1 && <ul>{msg.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
        </div>
      )}
      {active.length < rules.minPlayers && !retired && (
        <div className="alert warn">Only {active.length} players available. Hire more, or you will field Journeymen to reach {rules.minPlayers}.</div>
      )}
      {editable && levelUps.length > 0 && (
        <div className="alert ok level-banner">
          <IconLevelUp size={22} />
          <span>
            {levelUps.length === 1 ? `${levelUps[0].name} has` : `${levelUps.length} players have`} enough SPP to level up.
            {' '}Look for the glowing <strong>Level up</strong> buttons on the roster.
          </span>
        </div>
      )}

      {editable && <SevensPanel team={team} rules={rules} act={act} />}
      {editable && rules.progression === 'sevens' && <ProOffers team={team} act={act} />}
      {editable && rules.veteranRequired && !active.some((p) => p.id === team.veteranId) && <VeteranPicker team={team} act={act} />}

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}{t.id === 'roster' && levelUps.length > 0 ? ` (${levelUps.length}↑)` : ''}
          </button>
        ))}
      </div>

      {tab === 'roster' && (
        <section className="panel flush">
          <div className="table-wrap">
            <table className="roster roster-cards">
              <thead>
                <tr>
                  <th className="c">#</th><th>Player</th><th><StatHeader /></th><th>Skills & injuries</th>
                  {sppMode && <th className="c">SPP</th>}<th className="r">Value</th><th className="c" title="Touchdowns / Casualties / MVPs">TD·CAS·MVP</th><th></th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => {
                  const prof = playerProfile(team, p);
                  const next = nextAdvancementAt(p, rules);
                  const ready = canLevelUp(p, rules);
                  return (
                    <tr key={p.id} className={p.status !== 'active' ? 'dim' : ready ? 'highlight' : ''}>
                      <td className="num rc-num">{p.number}</td>
                      <td className="rc-player" style={{ minWidth: 150 }}>
                        <button className="link pname" onClick={() => setModal({ kind: 'player', playerId: p.id })}>{p.name}</button>
                        <div className="ppos">{posName(p.positionId)}{sppMode ? ` · ${prof.level}` : ''}</div>
                        <div className="row" style={{ gap: '0.25rem', marginTop: 2 }}>
                          {p.id === team.veteranId && <span className="badge gold" title="Team Veteran">Veteran</span>}
                          {p.tempRetired ? <span className="badge" title="Temporarily Retiring: out for the rest of the season">TR</span>
                            : p.missNextGame && <span className="badge red" title="Misses the next game">MNG</span>}
                          {p.pendingHatred && canEdit && <button className="badge gold link" onClick={() => setModal({ kind: 'edit', playerId: p.id })} title="Getting Even: choose the Hatred keyword">Choose Hatred</button>}
                          {p.journeyman && <span className="badge">Journeyman</span>}
                          {p.status === 'dead' && <span className="badge red">Dead</span>}
                          {p.status === 'retired' && <span className="badge">Released</span>}
                        </div>
                      </td>
                      <td className="rc-stats"><Statline ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} /></td>
                      <td className="skills-cell rc-skills">
                        {prof.skills.map((s, i) => <Skill key={i} name={s.name} kind={s.source === 'gained' ? 'gained' : undefined} />)}
                        <Skills list={prof.injuries} kind="injury" />
                        {!prof.skills.length && !prof.injuries.length && <span className="muted">—</span>}
                      </td>
                      {sppMode && (
                        <td className="c spp-cell rc-spp">
                          <span className="n">{prof.sppAvailable}</span>
                          {next != null ? <small className="muted"> / {next}</small> : <small className="muted"> max</small>}
                          {next != null && (
                            <div className={`progress${prof.sppAvailable >= next ? ' full' : ''}`} title={`${prof.sppAvailable} of ${next} SPP for the next advancement`}>
                              <i style={{ width: `${Math.min(100, (prof.sppAvailable / next) * 100)}%` }} />
                            </div>
                          )}
                        </td>
                      )}
                      <td className="r money rc-value">{gp(prof.value)}</td>
                      <td className="c rc-career"><small>{p.career.td}·{p.career.cas}·{p.career.mvp}</small></td>
                      <td className="r rc-actions">
                        {editable && p.status === 'active' && (
                          <div className="btn-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                            {ready && (
                              <button className="small level-up" onClick={() => setModal({ kind: 'advance', playerId: p.id })}>
                                <IconLevelUp size={14} /> {p.pendingCharacteristic ? 'Choose stat' : p.pendingRandomSkill ? 'Choose skill' : 'Level up'}
                              </button>
                            )}
                            <button className="small ghost" onClick={() => setModal({ kind: 'edit', playerId: p.id })}>Edit</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="panel-foot row between">
            <label className="check" style={{ padding: 0 }}>
              <input type="checkbox" checked={showGone} onChange={(e) => setShowGone(e.target.checked)} /> <span>Show dead & released players</span>
            </label>
            {editable && (
              <div className="btn-row">
                <button className="small" onClick={() => setModal({ kind: 'redraft' })}>Re-draft for a new season</button>
                <button className="small danger" onClick={() => confirm('Retire this team for good? It will be removed from competitions that have not started.') && act({ type: 'retire_team' }, 'Team retired.')}>
                  Retire team
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'matches' && (
        <section className="panel">
          <h2>Fixtures & results</h2>
          {data.matches.length === 0
            ? <Empty icon={<IconBall size={40} />}>No matches yet. Join a competition or arrange a friendly.</Empty>
            : data.matches.map((m) => <Fixture key={m.id} m={m} showComp />)}
        </section>
      )}

      {tab === 'stats' && <TeamStats team={team} teamId={Number(id)} matches={data.matches} sppMode={sppMode} openPlayer={(pid) => setModal({ kind: 'player', playerId: pid })} />}

      {tab === 'history' && (
        <section className="panel">
          <h2>Team history</h2>
          {data.log.length === 0 ? <p className="muted">Nothing yet.</p> : (
            <ul className="timeline">
              {data.log.map((l, i) => <li key={i}><time>{fmtDate(l.at)}</time>{l.text}</li>)}
            </ul>
          )}
        </section>
      )}

      {tab === 'notes' && <Notes team={team} canEdit={canEdit} save={(notes) => act({ type: 'notes', notes }, 'Notes saved.')} />}

      {modal?.kind === 'hire' && <HireModal team={team} rules={rules} onClose={() => setModal(null)} act={act} />}
      {modal?.kind === 'advance' && <AdvanceModal team={team} rules={rules} player={playerById(modal.playerId)} onClose={() => setModal(null)} act={act}
        locked={data.matches.find((m) => m.status === 'submitted')} meId={me?.id} />}
      {modal?.kind === 'edit' && <EditPlayerModal team={team} player={playerById(modal.playerId)} onClose={() => setModal(null)} act={act} canRelease={rules.allowFiring} rulesName={rules.name} coreInjuries={rules.injuries === 'core'} />}
      {modal?.kind === 'player' && <PlayerCard team={team} rules={rules} player={playerById(modal.playerId)} image={summary.image} onClose={() => setModal(null)} />}
      {modal?.kind === 'friendly' && <FriendlyModal teamId={Number(id)} rulesetId={summary.rulesetId} counts={rules.friendliesCount} onClose={() => setModal(null)} />}
      {modal?.kind === 'adjust' && <AdjustModal team={team} rules={rules} onClose={() => setModal(null)} act={act} />}
      {modal?.kind === 'identity' && <IdentityModal team={team} teamId={Number(id)} image={summary.image} onImage={reload} onClose={() => setModal(null)} act={act} />}
      {modal?.kind === 'redraft' && <RedraftModal team={team} rules={rules} onClose={() => setModal(null)} act={act} />}
      <TeamSheet team={team} value={value} rules={rules} coach={summary.coachName} ruleset={summary.rulesetName || rules.name} />
    </div>
  );
}

// ---------------------------------------------------------------- stats tab

function TeamStats({ team, teamId, matches, sppMode, openPlayer }: {
  team: Team; teamId: number; matches: MatchSummary[]; sppMode: boolean; openPlayer: (id: string) => void;
}) {
  const s = useMemo(() => {
    const t = { played: 0, w: 0, d: 0, l: 0, tdFor: 0, tdAgainst: 0, casFor: 0, casAgainst: 0 };
    for (const m of matches) {
      if (m.status !== 'confirmed' || !m.score) continue;
      const home = m.home?.id === teamId;
      const [f, a] = home ? m.score : [m.score[1], m.score[0]];
      const [cf, ca] = m.cas ? (home ? m.cas : [m.cas[1], m.cas[0]]) : [0, 0];
      t.played++; t.tdFor += f; t.tdAgainst += a; t.casFor += cf; t.casAgainst += ca;
      if (f > a) t.w++; else if (f < a) t.l++; else t.d++;
    }
    return t;
  }, [matches, teamId]);

  const everyone = team.players.filter((p) => p.career.games > 0 || p.status === 'active');
  const top = (key: (p: Player) => number, label: string, icon: ReactNode) => {
    const list = [...everyone].filter((p) => key(p) > 0).sort((a, b) => key(b) - key(a)).slice(0, 5);
    return (
      <div className="card">
        <div className="section-mini">{icon} {label}</div>
        {list.length === 0 ? <p className="muted" style={{ margin: 0 }}>No one yet.</p> : (
          <ol className="leader-list">
            {list.map((p, i) => (
              <li key={p.id}>
                <span className="rank">{i + 1}</span>
                <button className="link who-l" onClick={() => openPlayer(p.id)} style={{ textAlign: 'left' }}>
                  <b>{p.name}</b><small className="muted">#{p.number}{p.status !== 'active' ? ` · ${p.status === 'dead' ? 'dead' : 'released'}` : ''}</small>
                </button>
                <span className="val">{key(p)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  };
  const avg = (n: number) => (s.played ? (n / s.played).toFixed(1) : '0');

  return (
    <>
      <div className="stat-tiles">
        <Tile label="Games" icon={<IconBall size={16} />} value={s.played} />
        <Tile label="Win %" icon={<IconTrophy size={16} />} value={s.played ? `${Math.round(((s.w + s.d / 2) / s.played) * 100)}%` : '—'}><small className="muted">{s.w}-{s.d}-{s.l}</small></Tile>
        <Tile label="TD for / against" icon={<IconScroll size={16} />} value={<>{s.tdFor}<small> / {s.tdAgainst}</small></>}><small className="muted">{avg(s.tdFor)} per game</small></Tile>
        <Tile label="CAS for / against" icon={<IconSkull size={16} />} value={<>{s.casFor}<small> / {s.casAgainst}</small></>}><small className="muted">{avg(s.casFor)} per game</small></Tile>
        <Tile label="Deaths" icon={<IconSkull size={16} />} value={team.players.filter((p) => p.status === 'dead').length} />
      </div>
      <section className="panel">
        <h2>Team leaders</h2>
        <div className="grid cols-3">
          {top((p) => p.career.td, 'Touchdowns', <IconBall size={16} />)}
          {top((p) => p.career.cas, 'Casualties', <IconSkull size={16} />)}
          {sppMode ? top((p) => p.sppEarned, 'Star Player Points', <IconStar size={16} />) : top((p) => p.career.mvp, 'MVP awards', <IconStar size={16} />)}
          {top((p) => p.career.cmp, 'Completions', <IconBall size={16} />)}
          {top((p) => p.career.int, 'Interceptions', <IconShield size={16} />)}
          {top((p) => p.career.games, 'Games played', <IconHelmet size={16} />)}
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- modals

function HireModal({ team, rules, onClose, act }: { team: Team; rules: Ruleset; onClose: () => void; act: Act }) {
  const roster = getRoster(team.rosterId)!;
  const [names, setNames] = useState<Record<string, string>>({});
  const active = activePlayers(team);
  const nonLine = active.filter((p) => !isLinemanType(roster.positions.find((x) => x.id === p.positionId)!)).length;
  const posName = (id: string) => roster.positions.find((p) => p.id === id)?.name ?? '';
  const nameFor = (id: string) => names[id] ?? '';
  const reroll = (id: string) => setNames({ ...names, [id]: randomPlayerName(team.rosterId, posName(id)) });
  return (
    <Modal title="Hire a player" onClose={onClose} wide>
      <div className="row" style={{ marginBottom: '0.6rem' }}>
        <span className="badge gold">Treasury {gp(team.treasury)}</span>
        <span className="badge">{active.length}/{rules.maxPlayers} players</span>
        {rules.maxNonLinemen != null && <span className="badge">{nonLine}/{rules.maxNonLinemen} non-Linemen</span>}
      </div>
      <p className="muted" style={{ marginTop: 0 }}>Leave the name empty and the player gets a random name for their race.</p>
      {roster.positions.map((p) => {
        const max = positionMax(p, rules);
        const have = active.filter((x) => x.positionId === p.id).length;
        const reason = have >= max ? `${max} max`
          : active.length >= rules.maxPlayers ? 'Roster full'
          : !isLinemanType(p) && rules.maxNonLinemen != null && nonLine >= rules.maxNonLinemen ? 'Non-Lineman cap'
          : team.treasury < p.cost ? 'Too expensive' : '';
        return (
          <div key={p.id} className="market-row hire-row">
            <div style={{ minWidth: 0 }}>
              <div className="name-line"><span className="name">{p.name}</span><PriceTag cost={p.cost} short={team.treasury < p.cost} /></div>
              <small className="muted">{have} of {max} on the roster</small>
            </div>
            <div className="stats"><PositionStats p={p} /></div>
            <div className="skills"><Skills list={p.skills} />{!p.skills.length && <span className="muted">No skills</span>}</div>
            <div className="ctrl">
              <input aria-label={`Name for new ${p.name}`} placeholder="Random name" value={nameFor(p.id)} maxLength={40}
                onChange={(e) => setNames({ ...names, [p.id]: e.target.value })} style={{ width: 150 }} />
              <button className="icon ghost" title="Random name" aria-label="Random name" onClick={() => reroll(p.id)}><IconDice size={16} /></button>
              <button className="small primary" disabled={!!reason} title={reason || undefined}
                onClick={async () => {
                  const name = nameFor(p.id).trim() || randomPlayerName(team.rosterId, p.name);
                  if (await act({ type: 'hire', positionId: p.id, name })) onClose();
                }}>{reason || 'Hire'}</button>
            </div>
          </div>
        );
      })}
    </Modal>
  );
}

function AdvanceModal({ team, rules, player, onClose, act, locked, meId }: {
  team: Team; rules: Ruleset; player: Player; onClose: () => void; act: Act; locked?: MatchSummary; meId?: number;
}) {
  const prof = playerProfile(team, player);
  const pos = getRoster(team.rosterId)!.positions.find((x) => x.id === player.positionId)!;
  const [primarySkill, setPrimarySkill] = useState('');
  const [secondarySkill, setSecondarySkill] = useState('');
  const avail = prof.sppAvailable;
  const cost = {
    randomPrimary: advancementCost(player, 'randomPrimary', rules),
    chosenPrimary: advancementCost(player, 'chosenPrimary', rules),
    chosenSecondary: advancementCost(player, 'chosenSecondary', rules),
    characteristic: advancementCost(player, 'characteristic', rules),
  };
  const banned = rules.bannedSkills;
  const prim = eligibleSkills(team, player, 'primary', { banned });
  const sec = eligibleSkills(team, player, 'secondary', { banned });
  const pending = player.pendingCharacteristic;
  const done = async (a: TeamAction) => { if (await act(a)) onClose(); };
  const cap = Math.min(MAX_ADVANCEMENTS, rules.maxAdvancements);

  // hovering a skill in the list (or moving to it with the arrow keys) shows what it does
  const skillSelect = (list: typeof prim, value: string, set: (s: string) => void, label = 'Skill') => (
    <SkillPicker options={list} value={value} onChange={set} label={label} />
  );
  const option = (title: string, spp: number | null, body: ReactNode) => (
    <div className={`card advance-option${spp != null && avail >= spp ? ' affordable' : ''}`}>
      <div className="row between"><strong className="title" style={{ fontSize: '1.02rem' }}>{title}</strong><span className="badge gold">{spp ?? '—'} SPP</span></div>
      <div style={{ marginTop: '0.4rem' }}>{body}</div>
    </div>
  );

  return (
    <Modal title={<>Level up: #{player.number} {player.name}</>} onClose={onClose} wide>
      <div className="row" style={{ marginBottom: '0.8rem' }}>
        <Statline ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} />
        <span className="badge green">{avail} SPP available</span>
        <span className="badge">{player.advancements.length}/{cap} advancements · {prof.level}</span>
        <span className="badge">Primary {cats(pos.primary)} · Secondary {cats(pos.secondary)}</span>
      </div>
      {locked && (
        <div className="alert warn team-alert">
          <span>The roster is locked until the report of {locked.home?.name} v {locked.away?.name} is confirmed
            {locked.waitingFor ? <> (waiting for {locked.waitingFor.coachId === meId ? 'you' : locked.waitingFor.coachName})</> : null}. You can look through the skills, but level-ups wait until then.</span>
          <Link className="btn small" to={`/matches/${locked.id}`}>{locked.waitingFor?.coachId === meId ? 'Review and confirm' : 'Open the match'}</Link>
        </div>
      )}
      {player.pendingRandomSkill ? (
        <>
          <div className="alert warn">
            Random Primary skill: two skills were rolled ({player.pendingRandomSkill.spp} SPP already spent). Keep one of them.
          </div>
          <div className="btn-row">
            {player.pendingRandomSkill.options.map((sk) => (
              <button key={sk} className="primary" title={skillInfo(sk)?.summary} onClick={() => done({ type: 'pick_random_skill', playerId: player.id, skill: sk })}>Take {sk}</button>
            ))}
          </div>
          <div className="skill-texts">{player.pendingRandomSkill.options.map((sk) => <SkillText key={sk} name={sk} />)}</div>
        </>
      ) : pending ? (
        <>
          <div className="alert warn">
            Characteristic roll: <span className="dice"><span>{pending.roll}</span></span> on the D8. Choose one of the improvements below, or take a chosen
            Primary or Secondary skill instead (the {pending.spp} SPP are already spent).
          </div>
          <div className="btn-row">
            {pending.options.map((s) => (
              <button key={s} className="primary" onClick={() => done({ type: 'take_characteristic', playerId: player.id, stat: s })}>+1 {s}</button>
            ))}
            {pending.options.length === 0 && <span className="muted">No characteristic can be improved. Take a skill instead.</span>}
          </div>
          <h3 style={{ marginTop: '1rem' }}>…or a skill instead</h3>
          <div className="row">
            {skillSelect(prim, primarySkill, setPrimarySkill, 'Primary skill')}
            <button disabled={!primarySkill} onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'primary', method: 'chosen', skill: primarySkill, viaCharacteristic: true })}>Take primary</button>
          </div>
          <div className="row" style={{ marginTop: '0.4rem' }}>
            {skillSelect(sec, secondarySkill, setSecondarySkill, 'Secondary skill')}
            <button disabled={!secondarySkill} onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'secondary', method: 'chosen', skill: secondarySkill, viaCharacteristic: true })}>Take secondary</button>
          </div>
        </>
      ) : (
        <div className="grid cols-2">
          {option('Random Primary skill', cost.randomPrimary, (
            <>
              <p className="muted" style={{ margin: '0 0 0.5rem' }}>Choose a Primary category, roll twice in it (skills the player doesn't have) and keep one of the two.</p>
              <div className="btn-row">
                {pos.primary.map((c) => (
                  <button key={c} className="primary" disabled={cost.randomPrimary == null || avail < cost.randomPrimary || !prim.some((sk) => sk.category === c)}
                    onClick={() => confirm(`Roll a random ${categoryName(c)} skill?`) && done({ type: 'advance_skill', playerId: player.id, source: 'primary', method: 'random', category: c })}><IconDice size={16} /> Roll {categoryName(c)}</button>
                ))}
              </div>
            </>
          ))}
          {option('Characteristic improvement', cost.characteristic, (
            <>
              <p className="muted" style={{ margin: '0 0 0.5rem' }}>Roll a D8 on the characteristic table, then pick from the allowed improvements (or a chosen skill instead).</p>
              <button className="primary" disabled={cost.characteristic == null || avail < cost.characteristic}
                onClick={() => confirm(`Spend ${cost.characteristic} SPP and roll on the characteristic table?`) && act({ type: 'roll_characteristic', playerId: player.id })}><IconDice size={16} /> Roll D8</button>
            </>
          ))}
          {option('Chosen Primary skill', cost.chosenPrimary, (
            <div className="row">
              {skillSelect(prim, primarySkill, setPrimarySkill, 'Primary skill')}
              <button className="primary" disabled={!primarySkill || cost.chosenPrimary == null || avail < cost.chosenPrimary}
                onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'primary', method: 'chosen', skill: primarySkill })}>Take</button>
            </div>
          ))}
          {option('Chosen Secondary skill', cost.chosenSecondary, (
            <div className="row">
              {skillSelect(sec, secondarySkill, setSecondarySkill, 'Secondary skill')}
              <button className="primary" disabled={!secondarySkill || cost.chosenSecondary == null || avail < cost.chosenSecondary}
                onClick={() => done({ type: 'advance_skill', playerId: player.id, source: 'secondary', method: 'chosen', skill: secondarySkill })}>Take</button>
            </div>
          ))}
        </div>
      )}
      {banned.length > 0 && <p className="muted" style={{ marginBottom: 0 }}>Not available under {rules.name}: {banned.join(', ')}.</p>}
    </Modal>
  );
}

/** Keywords a Hatred can name: every keyword on the team lists, except the banned ones. */
const HATRED_KEYWORDS = [...new Set(ROSTERS.flatMap((r) => r.positions.flatMap((p) => p.keywords ?? [])))]
  .filter((k) => !HATRED_BANNED.includes(k)).sort();

function EditPlayerModal({ team, player, onClose, act, canRelease, rulesName, coreInjuries }: {
  team: Team; player: Player; onClose: () => void; act: Act; canRelease: boolean; rulesName: string; coreInjuries: boolean;
}) {
  const roster = getRoster(team.rosterId)!;
  const [hatred, setHatred] = useState('');
  const [name, setName] = useState(player.name);
  const [number, setNumber] = useState(String(player.number));
  const taken = activePlayers(team).filter((p) => p.id !== player.id).map((p) => String(p.number));
  const numberOk = SHIRT_NUMBER.test(number) && !taken.includes(number);
  const posName = roster.positions.find((p) => p.id === player.positionId)?.name ?? '';
  return (
    <Modal title={`Edit #${player.number} ${player.name}`} onClose={onClose}>
      <div className="form-grid">
        <div className="field">
          <label>Name</label>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} style={{ minWidth: 0 }} />
            <button className="icon ghost" title="Random name" aria-label="Random name" onClick={() => setName(randomPlayerName(team.rosterId, posName))}><IconDice size={16} /></button>
          </div>
        </div>
        <div className="field"><label>Number</label><NumberInput value={number} onChange={setNumber} taken={taken} /></div>
      </div>
      <p className="muted" style={{ margin: '-0.2rem 0 0.6rem', fontSize: '0.85rem' }}>
        One or two digits (0 and 00 both work). Names and numbers can be changed at any time: match reports, the pitch and the history follow the player, not the number.
      </p>
      <div className="row between">
        <button className="primary" disabled={!numberOk} onClick={async () => { if (await act({ type: 'edit_player', playerId: player.id, name, number }, 'Player updated.')) onClose(); }}>Save</button>
        {canRelease ? (
          <button className="danger" onClick={async () => {
            if (confirm(`Release ${player.name}? There is no refund.`) && await act({ type: 'fire', playerId: player.id })) onClose();
          }}>Release player</button>
        ) : <small className="muted">Players can't be released under {rulesName}.</small>}
      </div>
      <p className="muted" style={{ marginTop: '0.6rem', fontSize: '0.85rem' }}>
        Released players stay in the team history but no longer count toward the roster or team value.
      </p>
      {player.pendingHatred && (
        <div className="card" style={{ marginTop: '0.8rem' }}>
          <div className="title">Getting Even: Hatred</div>
          <p className="muted" style={{ marginTop: 0, fontSize: '0.9rem' }}>This player rolled 4+ after their Casualty. Pick one keyword of the player who caused it (not {HATRED_BANNED.join(', ')}).</p>
          <div className="row">
            <input list="hatred-keywords" value={hatred} onChange={(e) => setHatred(e.target.value)} placeholder="e.g. Orc, Elf, Skaven" maxLength={30} style={{ flex: '1 1 10rem', minWidth: 0 }} aria-label="Hatred keyword" />
            <datalist id="hatred-keywords">{HATRED_KEYWORDS.map((k) => <option key={k} value={k} />)}</datalist>
            <button className="primary" disabled={!hatred.trim()} onClick={async () => { if (await act({ type: 'set_hatred', playerId: player.id, keyword: hatred })) onClose(); }}>Gain Hatred</button>
          </div>
        </div>
      )}
      {coreInjuries && player.status === 'active' && !player.tempRetired && player.injuries.some((i) => i.kind === 'stat') && (
        <div className="card" style={{ marginTop: '0.8rem' }}>
          <div className="title">Temporarily Retire</div>
          <p className="muted" style={{ marginTop: 0, fontSize: '0.9rem' }}>
            Give a player with a Lasting Injury the rest of the season off. They stay on the roster (and count towards 16) but miss every game and leave CTV.
            In the off-season each characteristic reduction heals on a 4+ (+1 with an Apothecary).
          </p>
          <button onClick={async () => { if (confirm(`Temporarily retire ${player.name} for the rest of the season?`) && await act({ type: 'temp_retire', playerId: player.id })) onClose(); }}>Temporarily retire</button>
        </div>
      )}
    </Modal>
  );
}

function PlayerCard({ team, rules, player, image, onClose }: { team: Team; rules: Ruleset; player: Player; image?: string | null; onClose: () => void }) {
  const prof = playerProfile(team, player);
  const pos = getRoster(team.rosterId)!.positions.find((x) => x.id === player.positionId)!;
  const c = player.career;
  const next = nextAdvancementAt(player, rules);
  const sppMode = rules.progression === 'spp';
  return (
    <Modal title="Player card" onClose={onClose} wide>
      <div className="player-head">
        <TeamCrest rosterId={team.rosterId} colors={team.colors} image={image} crest={team.crest} size={54} />
        <span className="num-big">{player.number}</span>
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <div className="pname" style={{ fontSize: '1.4rem' }}>{player.name}</div>
          <div className="muted">{pos.name} · {sppMode ? `${prof.level} · ` : ''}value {gp(prof.value)}</div>
          <div className="row" style={{ gap: '0.3rem', marginTop: 4 }}>
            {player.id === team.veteranId && <span className="badge gold">Veteran</span>}
            {player.tempRetired ? <span className="badge">Temporarily Retiring</span> : player.missNextGame && <span className="badge red">Misses next game</span>}
            {player.status !== 'active' && <span className="badge red">{player.status === 'dead' ? 'Dead' : 'Released'}</span>}
          </div>
        </div>
      </div>
      <div className="grid cols-2" style={{ marginTop: '0.8rem' }}>
        <div>
          <StatTable ma={prof.ma} st={prof.st} ag={prof.ag} pa={prof.pa} av={prof.av} delta={prof.delta} />
          <h3 style={{ marginTop: '0.8rem' }}>Skills</h3>
          {prof.skills.length ? prof.skills.map((s, i) => <Skill key={i} name={s.name} kind={s.source === 'gained' ? 'gained' : undefined} />) : <span className="muted">None</span>}
          {prof.injuries.length > 0 && (<><h3>Injuries</h3><Skills list={prof.injuries} kind="injury" /></>)}
          {sppMode && (
            <>
              <h3>Star Player Points</h3>
              <div className="row between"><span>{prof.sppAvailable} unspent of {player.sppEarned} earned</span>{next != null && <small className="muted">next at {next}</small>}</div>
              {next != null && <div className={`progress${prof.sppAvailable >= next ? ' full' : ''}`} style={{ height: 8 }}><i style={{ width: `${Math.min(100, (prof.sppAvailable / next) * 100)}%` }} /></div>}
            </>
          )}
        </div>
        <div>
          <h3 style={{ marginTop: 0 }}>Advancements</h3>
          {player.advancements.length === 0 ? <p className="muted">None yet.</p> : (
            <ul className="timeline">
              {player.advancements.map((a, i) => (
                <li key={i}>
                  <time>Advancement {i + 1}{a.spp ? ` · ${a.spp} SPP` : ''}</time>
                  {a.kind === 'skill' ? <><Skill name={a.skill} kind="gained" /> <small className="muted">{a.method} {a.source}</small></> : <><strong>+1 {a.stat}</strong> <small className="muted">D8 roll {a.roll ?? '?'}</small></>}
                  <small className="muted"> · +{gp(a.value)}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <h3>Career</h3>
      <div className="career">
        {([['Games', c.games], ['TD', c.td], ['CAS', c.cas], ['Kills', c.kills], ['Comp', c.cmp], ['Int', c.int], ['TTM', c.ttm], ['MVP', c.mvp], ['SPP', player.sppEarned]] as const).map(([k, v]) => (
          <div key={k}><b>{v}</b><span>{k}</span></div>
        ))}
      </div>
    </Modal>
  );
}

function FriendlyModal({ teamId, rulesetId, counts, onClose }: { teamId: number; rulesetId: number | null; counts: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const { data } = useApi<TeamSummary[]>('/teams');
  const [opp, setOpp] = useState('');
  const [err, setErr] = useState('');
  const options = (data ?? []).filter((t) => t.id !== teamId && t.status === 'active' && t.rulesetId === rulesetId);
  return (
    <Modal title="Arrange a friendly" onClose={onClose}>
      <p className="muted">{counts
        ? "Friendlies don't count for any competition table, but the post-game sequence (SPP, injuries, winnings) still applies."
        : 'Under this ruleset friendlies follow BB2025: no SPP, winnings or lasting injuries, so neither team changes.'} Only teams built under the same ruleset can play each other.</p>
      {data && options.length === 0 ? <div className="alert warn">No other active teams use this ruleset yet.</div> : (
        <select aria-label="Opponent" value={opp} onChange={(e) => setOpp(e.target.value)}>
          <option value="">— opponent —</option>
          {options.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.rosterName}, {t.coachName})</option>)}
        </select>
      )}
      {err && <div className="alert error">{err}</div>}
      <button className="primary" style={{ marginTop: '0.8rem' }} disabled={!opp}
        onClick={async () => {
          try { const r = await api.post<{ id: number }>('/matches', { homeTeamId: teamId, awayTeamId: +opp }); nav(`/matches/${r.id}`); }
          catch (e) { setErr((e as Error).message); }
        }}>Create match</button>
    </Modal>
  );
}

function IdentityModal({ team, teamId, image, onImage, onClose, act }: { team: Team; teamId: number; image?: string | null; onImage: () => void; onClose: () => void; act: Act }) {
  const init = teamColors(team.rosterId, team.colors);
  const [name, setName] = useState(team.name);
  const [primary, setPrimary] = useState(init.primary);
  const [secondary, setSecondary] = useState(init.secondary);
  const [preview, setPreview] = useState<string | null>(null);
  const [imgErr, setImgErr] = useState('');
  const save = async () => {
    let ok = true;
    if (name.trim() && name.trim() !== team.name) ok = await act({ type: 'rename_team', name: name.trim() });
    if (ok && (primary !== init.primary || secondary !== init.secondary || !team.colors)) ok = await act({ type: 'set_colors', primary, secondary }, 'Team updated.');
    if (ok) onClose();
  };
  return (
    <Modal title="Team name & colours" onClose={onClose}>
      <div className="row" style={{ alignItems: 'center', gap: '1rem', flexWrap: 'nowrap' }}>
        <TeamCrest rosterId={team.rosterId} colors={{ primary, secondary }} image={preview ?? image} crest={team.crest} size={76} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="field"><label>Team name</label><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></div>
          <div className="color-row">
            <label className="check" style={{ alignItems: 'center' }}><input type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} aria-label="Primary colour" /> <span>Primary</span></label>
            <label className="check" style={{ alignItems: 'center' }}><input type="color" value={secondary} onChange={(e) => setSecondary(e.target.value)} aria-label="Secondary colour" /> <span>Secondary</span></label>
          </div>
        </div>
      </div>
      <div className="card" style={{ marginTop: '0.9rem' }}>
        <div className="section-mini">Crest</div>
        <p className="muted" style={{ margin: '0 0 0.5rem' }}>{team.crest ? 'This team has its own crest. The colours above still set the pitch pieces and the team stripe.' : 'Pick a shield, pattern, colours and emblem for a crest of your own.'}</p>
        <Link className="btn small" to={`/teams/${teamId}/crest`}>{team.crest ? 'Change the crest' : 'Design a crest'}</Link>
      </div>
      <div className="card" style={{ marginTop: '0.9rem' }}>
        <div className="section-mini">Team image</div>
        <p className="muted" style={{ margin: '0 0 0.5rem' }}>Shows instead of the crest everywhere on the site. Any picture works; it is cropped to a square and shrunk to 256 px.</p>
        <div className="btn-row">
          <label className="btn small">
            {image ? 'Replace image' : 'Upload image'}
            <input type="file" accept="image/*" aria-label="Team image file" style={{ display: 'none' }}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setImgErr('');
                try {
                  const dataUrl = await squareImage(file, 256);
                  setPreview(dataUrl);
                  await api.put(`/teams/${teamId}/image`, { dataUrl });
                  onImage();
                } catch (err) { setPreview(null); setImgErr((err as Error).message); }
              }} />
          </label>
          {(image || preview) && <button className="small ghost" onClick={() => api.del(`/teams/${teamId}/image`).then(() => { setPreview(null); onImage(); }, (e: Error) => alert(e.message))}>Remove image</button>}
        </div>
        {imgErr && <div className="alert error" style={{ marginTop: '0.5rem' }}>{imgErr}</div>}
      </div>
      <button className="primary" style={{ marginTop: '0.8rem' }} onClick={save}>Save</button>
    </Modal>
  );
}

function AdjustModal({ team, rules, onClose, act }: { team: Team; rules: Ruleset; onClose: () => void; act: Act }) {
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
      <div className="form-grid">
        <div className="field"><label>Treasury ± (k)</label><input className="num" type="number" step={5} value={treasury} onChange={(e) => setTreasury(+e.target.value)} /></div>
        <div className="field"><label>Fans ±</label><input className="num" type="number" value={fans} onChange={(e) => setFans(+e.target.value)} /></div>
        <div className="field"><label>Re-rolls ±</label><input className="num" type="number" value={rerolls} onChange={(e) => setRerolls(+e.target.value)} /></div>
      </div>
      <div className="field"><label>Reason</label><input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <div className="btn-row">
        <button onClick={async () => {
          // the amounts are cleared once applied, so a second click cannot apply them twice
          if (await act({ type: 'adjust', treasury: treasury ? treasury * 1000 : undefined, dedicatedFans: fans || undefined, rerolls: rerolls || undefined, reason })) { setTreasury(0); setFans(0); setRerolls(0); }
        }}>Apply team changes</button>
        {rules.progression === 'sevens' && <button onClick={() => act({ type: 'adjust', grantSevensToken: true, reason })}>Grant a Sevens advancement</button>}
      </div>
      <hr className="rule" />
      <div className="field">
        <label htmlFor="adjust-player">Player</label>
        <select id="adjust-player" value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
          <option value="">— choose —</option>
          {team.players.map((p) => <option key={p.id} value={p.id}>#{p.number} {p.name} ({p.status})</option>)}
        </select>
      </div>
      {player && (
        <div className="stack">
          {rules.progression === 'spp' && (
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <div className="field" style={{ margin: 0 }}><label>SPP ±</label><input className="num" type="number" value={spp} onChange={(e) => setSpp(+e.target.value)} /></div>
              <button disabled={!spp} onClick={async () => { if (await act({ type: 'adjust', playerId, spp, reason })) setSpp(0); }}>Apply SPP</button>
            </div>
          )}
          <div className="btn-row">
            {player.missNextGame && <button onClick={() => act({ type: 'adjust', playerId, clearMng: true, reason })}>Clear Miss Next Game</button>}
            {player.advancements.length > 0 && <button onClick={() => act({ type: 'adjust', playerId, removeLastAdvancement: true, reason })}>Undo last advancement</button>}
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
      <h2>Notes</h2>
      {canEdit ? (
        <>
          <textarea rows={10} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Team fluff, rivalries, grudges…" />
          <button className="primary" style={{ marginTop: '0.5rem' }} onClick={() => save(notes)}>Save notes</button>
        </>
      ) : <div className="rule-text">{team.notes || <span className="muted">No notes.</span>}</div>}
    </section>
  );
}

/** Crop an uploaded picture to a centred square and shrink it, so uploads stay small. */
async function squareImage(file: File, size: number): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error('Could not read that image.'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(size, side);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL('image/webp', 0.85);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
