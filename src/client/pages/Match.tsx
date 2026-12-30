import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api.ts';
import { useAuth } from '../main.tsx';
import { Errors, Loading, fmtDate, gp, roll, rollDice, useApi } from '../util.tsx';
import { getRoster } from '../../shared/rules.ts';
import { POSTGAME } from '../../shared/config.ts';
import type { Ruleset } from '../../shared/ruleset.ts';
import { activePlayers, compareNumbers, type TeamValue } from '../../shared/engine.ts';
import {
  ALL_INJURIES, computeWinnings, finalScore, rollExpensiveMistakes, injuryOptions, mvpAllowance, sideScore, sppFor, teamAwards, validateReport,
  type MatchReport, type PlayerLine, type SideReport,
} from '../../shared/postgame.ts';
import type { Team } from '../../shared/types.ts';
import { TeamCrest, teamColors, type MatchSide, type MatchSummary } from '../components/Ui.tsx';
import { IconDice, IconPitch, IconStar } from '../art/Icons.tsx';
import { GameNightPanel, type GameNightData } from '../components/GameNight.tsx';
import { comparePitch, type PitchRecord } from '../../shared/board.ts';

interface MatchDetail extends MatchSummary {
  report: MatchReport | null;
  outcome: { score: [number, number]; cas: [number, number]; winner: number | null; summary: { home: string[]; away: string[] } } | null;
  homeTeam: Team; awayTeam: Team; homeValue: TeamValue; awayValue: TeamValue; rules: Ruleset;
  requireConfirmation: boolean; canSubmit: boolean; canConfirm: boolean; canRevert: boolean;
  /** Why the game can't be played yet (held round, suspension, Team Value over the cap), if so. */
  playBlock: string | null;
  competitionFormat: string | null;
  /** For a game in an elimination stage: the tie it belongs to and what a level score needs. */
  knockout: { games: number; type: 'best_of' | 'aggregate'; game: number; final: boolean; winnerOnDraw: boolean; aggregateBefore: [number, number] | null } | null;
  canWalkover: boolean;
  playoff: { winnings: number } | null;
  /** The challenged team may turn the game down; isLoss = declining gives the challenger a walkover. */
  canDecline: { isLoss: boolean } | null;
  gameNight: GameNightData['gameNight']; gameBudgets: GameNightData['gameBudgets']; mySides: Record<'home' | 'away', boolean>;
  /** Score and Star Player Points recorded on the virtual pitch, if it was used. */
  pitch: PitchRecord | null;
  /** Sides the viewer may lend to another coach for this match, and the coaches to choose from. */
  canLoan: Record<'home' | 'away', boolean>;
  loanCandidates: { id: number; name: string }[];
}

/** How the report differs from the virtual pitch, if the pitch was used. */
function pitchDifferences(data: MatchDetail, report: MatchReport) {
  if (!data.pitch) return null;
  const names = (t: Team) => Object.fromEntries(t.players.map((p) => [p.id, `#${p.number} ${p.name}`]));
  return comparePitch(report, data.pitch, { home: names(data.homeTeam), away: names(data.awayTeam) }, { home: data.homeTeam.name, away: data.awayTeam.name });
}

function PitchCheck({ data, report, before }: { data: MatchDetail; report: MatchReport; before?: boolean }) {
  const diffs = pitchDifferences(data, report);
  if (!diffs) return null;
  if (!diffs.length) return <div className="alert ok pitch-check">This report matches the virtual pitch: {data.pitch!.score[0]}–{data.pitch!.score[1]}, {data.pitch!.events} Star Player Point action{data.pitch!.events === 1 ? '' : 's'}.</div>;
  return (
    <div className="alert warn pitch-check">
      {before ? 'This report differs from what was recorded on the virtual pitch. That is fine if it was corrected on purpose:' : 'Check before confirming: this report differs from what was recorded on the virtual pitch.'}
      <ul>{diffs.map((d, i) => <li key={i}>{d}</li>)}</ul>
    </div>
  );
}

type Side = 'home' | 'away';

function emptySide(team: Team): SideReport {
  const players: Record<string, PlayerLine> = {};
  for (const p of activePlayers(team)) players[p.id] = { played: !p.missNextGame };
  return { players, stalled: false, fansRoll: null, otherCas: 0, journeymen: 0 };
}

const hasGameNight = (gn: GameNightData['gameNight']) =>
  !!(gn.weather || gn.kickoffs.length || gn.home.fanFactor != null || gn.away.fanFactor != null || gn.home.ready || gn.away.ready);

/** A new report, with what the pre-game tools already know filled in. */
function prefilled(data: MatchDetail): MatchReport {
  const gn = data.gameNight;
  const side = (s: Side, team: Team): SideReport => {
    const base = emptySide(team);
    // Star Player Points credited on the virtual pitch
    for (const [pid, l] of Object.entries(data.pitch?.players[s] ?? {})) if (base.players[pid]) base.players[pid] = { ...base.players[pid], ...l, played: true };
    // Casualties rolled on the virtual pitch (after any Apothecary)
    for (const [pid, code] of Object.entries(data.pitch?.injuries?.[s] ?? {})) if (base.players[pid]) base.players[pid] = { ...base.players[pid], injury: code, played: true };
    return {
    ...base,
    fanFactor: gn[s].fanFactor,
    journeymen: data.gameBudgets[s].journeymen || 0,
    inducementSpend: gn[s].ready && data.gameBudgets[s].fromTreasury ? data.gameBudgets[s].fromTreasury : undefined,
    };
  };
  const ff = (gn.home.fanFactor ?? 0) + (gn.away.fanFactor ?? 0);
  return { fanAttendance: ff, conceded: null, knockoutWinner: null, home: side('home', data.homeTeam), away: side('away', data.awayTeam), notes: '' };
}

export function MatchPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const { data, error, reload, setData } = useApi<MatchDetail>(`/matches/${id}`);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; details?: string[] } | null>(null);
  const [editing, setEditing] = useState(false);
  if (!data) return <Loading error={error} />;
  const rules = data.rules;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ ok: true, text: ok }); setEditing(false); reload(); }
    catch (e) { const err = e as ApiError; setMsg({ ok: false, text: err.message, details: err.details as string[] | undefined }); }
  };

  const title = <Scoreboard data={data} />;

  const showForm = data.canSubmit && (data.status === 'scheduled' || (editing && data.status === 'submitted' && data.submittedBy === me?.id));

  return (
    <>
      {title}
      {msg && (
        <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>
          {msg.text}
          {msg.details && <ul>{msg.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
        </div>
      )}

      {data.status === 'void' && <div className="alert">This fixture was voided.</div>}
      {data.playBlock && <div className="alert warn" role="status">{data.playBlock}{me?.is_admin ? ' As commissioner you can still enter it.' : ''}</div>}
      {data.knockout && <div className="alert">{data.playoff ? <b>Play-off game. </b> : null}{tieText(data.knockout)}{data.playoff && data.playoff.winnings > 1 ? ` Winnings are multiplied by ${data.playoff.winnings}.` : ''}</div>}
      {data.status === 'forfeit' && (
        <div className="alert warn">
          {data.bothLose ? 'Not played: the commissioner recorded a loss for both teams.' : `Not played: a walkover to ${data.winnerId === data.home?.id ? data.home?.name : data.away?.name}.`}
          {data.canRevert && <> <button className="small ghost" onClick={() => confirm('Undo this walkover? The game goes back to being unplayed.') && run(() => api.post(`/matches/${id}/revert`), 'Walkover undone.')}>Undo walkover</button></>}
        </div>
      )}
      {data.canDecline && (
        <div className="card row" style={{ marginBottom: '1rem' }}>
          <span><b>{data.home?.name}</b> challenged {data.away?.name}.{data.canDecline.isLoss ? ' Declining gives them a walkover.' : ''}</span>
          <button className="small ghost" onClick={() => confirm(data.canDecline!.isLoss ? `Decline? ${data.home?.name} gets a walkover.` : 'Decline this game?') && run(() => api.post(`/matches/${id}/decline`), 'Game declined.')}>Decline</button>
        </div>
      )}
      {data.canWalkover && (
        <div className="card row" style={{ marginBottom: '1rem' }}>
          <b>Commissioner: game not played?</b>
          <button className="small ghost" onClick={() => confirm(`Give ${data.home?.name} a walkover?`) && run(() => api.post(`/matches/${id}/walkover`, { winner: data.home?.id }), 'Walkover recorded.')}>Walkover to {data.home?.name}</button>
          <button className="small ghost" onClick={() => confirm(`Give ${data.away?.name} a walkover?`) && run(() => api.post(`/matches/${id}/walkover`, { winner: data.away?.id }), 'Walkover recorded.')}>Walkover to {data.away?.name}</button>
          {!data.knockout && <button className="small ghost" onClick={() => confirm('Record a loss for both teams?') && run(() => api.post(`/matches/${id}/walkover`, { winner: null }), 'Recorded as a loss for both teams.')}>Loss for both</button>}
        </div>
      )}

      <LoanPanel data={data} meId={me?.id ?? null} run={(fn, ok) => run(fn, ok)} />

      {data.status !== 'void' && (
        <div className="pitch-cta">
          <IconPitch size={36} />
          <div style={{ minWidth: 0, flex: '1 1 220px' }}>
            <b>{data.online === 'live' ? <><span className="live-pill">Live</span> Being played online</> : data.status === 'scheduled' ? "Can't meet in person?" : 'Virtual pitch'}</b>
            <div className="muted">
              {data.online === 'live' ? 'Both coaches started this match on the virtual pitch. Anyone can watch.'
                : data.online === 'waiting' ? 'One coach has pressed Start the match on the virtual pitch: it begins when the other one does too.'
                : data.status === 'scheduled'
                ? 'Play this match on the shared online pitch: move your pieces, roll dice and track turns together. Both coaches press Start the match there to begin. Enter the result here afterwards.'
                : 'Look back at the online pitch for this match.'}
            </div>
          </div>
          <div className="btn-row">
            {data.status === 'scheduled' && <Link className="btn ghost" to="/practice">Practise first</Link>}
            <Link className="btn primary" to={`/matches/${id}/board`}>{data.online === 'live' ? 'Go to the pitch' : data.status === 'scheduled' ? 'Play online' : 'Open pitch'}</Link>
          </div>
        </div>
      )}

      {data.status === 'submitted' && data.report && (
        <>
          <div className="alert warn">
            Result submitted — waiting for {data.waitingFor ? (data.waitingFor.coachId === me?.id ? 'you' : data.waitingFor.coachName) : data.submittedBy === me?.id ? 'your opponent' : 'you'} to confirm. Nothing changes on the rosters until it is confirmed, and both rosters are locked meanwhile.
          </div>
          <div className="row" style={{ marginBottom: '1rem' }}>
            {data.canConfirm && <button className="primary" onClick={() => run(() => api.post(`/matches/${id}/confirm`), 'Result confirmed and applied to both rosters.')}>Confirm result</button>}
            {data.canSubmit && <button onClick={() => run(() => api.post(`/matches/${id}/reject`), 'Report rejected — it can be entered again.')}>Reject / re-enter</button>}
            {data.submittedBy === me?.id && !editing && <button onClick={() => setEditing(true)}>Edit my report</button>}
          </div>
          {!editing && <PitchCheck data={data} report={data.report} />}
          {!editing && <ReportView data={data} report={data.report} rules={rules} />}
        </>
      )}

      {data.status === 'confirmed' && data.outcome && (
        <>
          <div className="grid cols-2">
            {(['home', 'away'] as const).map((s) => (
              <section className="panel" key={s}>
                <h2>{s === 'home' ? data.home?.name : data.away?.name}: post-game</h2>
                <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>{data.outcome!.summary[s].map((l, i) => <li key={i}>{l}</li>)}</ul>
              </section>
            ))}
          </div>
          {data.report && <ReportView data={data} report={data.report} rules={rules} />}
          {data.canRevert && (
            <button className="danger" onClick={() => confirm('Revert this result? Both rosters go back to how they were before the match.') && run(() => api.post(`/matches/${id}/revert`), 'Result reverted.')}>
              Revert result (commissioner)
            </button>
          )}
        </>
      )}

      {data.status !== 'void' && (data.status === 'scheduled' ? data.canSubmit : hasGameNight(data.gameNight)) && (
        <GameNightPanel matchId={id!} data={data} teams={{ home: data.homeTeam, away: data.awayTeam }} rules={rules}
          mySides={data.mySides} isAdmin={!!me?.is_admin} readOnly={data.status !== 'scheduled'}
          onChange={(gn) => setData({ ...data, ...gn })} />
      )}

      {showForm && (
        <ReportForm data={data} rules={rules} initial={editing ? data.report : null}
          onSubmit={(report, applyNow) => run(() => api.post(`/matches/${id}/report`, { report, applyNow }), 'Report submitted.')}
          isAdmin={!!me?.is_admin} />
      )}

      {data.status === 'scheduled' && !data.canSubmit && <p className="muted">Waiting for one of the coaches to enter the result.</p>}

      {data.status !== 'confirmed' && data.status !== 'forfeit' && (me?.is_admin || (!data.competitionId && data.canSubmit)) ? (
        <button className="small danger" style={{ marginTop: '1rem' }}
          onClick={() => confirm('Remove this match?') && api.del(`/matches/${id}`).then(() => nav(-1), (e: Error) => setMsg({ ok: false, text: e.message }))}>Remove match</button>
      ) : null}
    </>
  );
}

function ReportView({ data, report }: { data: MatchDetail; report: MatchReport; rules: Ruleset }) {
  const injuryLabel = (c?: string) => ALL_INJURIES.find((o) => o.code === c)?.label ?? c ?? '';
  return (
    <div className="grid cols-2">
      {(['home', 'away'] as const).map((s) => {
        const team = s === 'home' ? data.homeTeam : data.awayTeam;
        const side = report[s];
        const lines = Object.entries(side.players).filter(([, l]) => (l.td || l.cas || l.cmp || l.int || l.ttm || l.mvp || (l.injury && l.injury !== 'none')));
        return (
          <section className="panel" key={s}>
            <h2>{team.name}: {sideScore(side)} TD</h2>
            <div className="table-wrap"><table>
              <thead><tr><th>Player</th><th className="c">TD</th><th className="c">CAS</th><th className="c">CMP</th><th className="c">INT</th><th className="c">MVP</th><th>Injury</th></tr></thead>
              <tbody>
                {lines.map(([pid, l]) => {
                  const p = team.players.find((x) => x.id === pid);
                  return (
                    <tr key={pid}>
                      <td>#{p?.number} {p?.name}</td>
                      <td className="c">{l.td || ''}</td><td className="c">{l.cas || ''}</td><td className="c">{l.cmp || ''}</td><td className="c">{l.int || ''}</td>
                      <td className="c">{l.mvp ? <IconStar size={16} title="MVP" /> : ''}</td><td>{l.injury && l.injury !== 'none' ? injuryLabel(l.injury) : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
            <p className="muted" style={{ marginBottom: 0 }}>
              Fan attendance {report.fanAttendance}{side.stalled ? ' · stalled' : ''}{side.fansRoll ? ` · fans roll ${side.fansRoll}` : ''}
              {side.inducementSpend ? ` · ${gp(side.inducementSpend)} of Treasury on inducements` : ''}
              {side.mistakesLabel ? ` · ${side.mistakesLabel}` : ''}{report.conceded === s ? ' · CONCEDED' : ''}
            </p>
          </section>
        );
      })}
    </div>
  );
}

function ReportForm({ data, rules, initial, onSubmit, isAdmin }: {
  data: MatchDetail; rules: Ruleset; initial: MatchReport | null; isAdmin: boolean;
  onSubmit: (r: MatchReport, applyNow: boolean) => void;
}) {
  const [report, setReport] = useState<MatchReport>(() => initial ?? prefilled(data));
  const [fanFactor, setFanFactor] = useState<Record<Side, number>>({ home: report.home.fanFactor ?? 0, away: report.away.fanFactor ?? 0 });
  const [applyNow, setApplyNow] = useState(false);
  // Keep the report in step with the game-night panel above it (fans rolled, inducements locked in).
  const gn = data.gameNight;
  const spend = { home: gn.home.ready ? data.gameBudgets.home.fromTreasury : 0, away: gn.away.ready ? data.gameBudgets.away.fromTreasury : 0 };
  useEffect(() => {
    if (initial) return;
    const ff = { home: gn.home.fanFactor ?? fanFactor.home, away: gn.away.fanFactor ?? fanFactor.away };
    setFanFactor(ff);
    setReport((r) => ({
      ...r, fanAttendance: ff.home + ff.away,
      home: { ...r.home, fanFactor: ff.home, inducementSpend: spend.home || r.home.inducementSpend },
      away: { ...r.away, fanFactor: ff.away, inducementSpend: spend.away || r.away.inducementSpend },
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gn.home.fanFactor, gn.away.fanFactor, spend.home, spend.away]);
  const teams: Record<Side, Team> = { home: data.homeTeam, away: data.awayTeam };
  const setSide = (s: Side, side: SideReport) => setReport((r) => ({ ...r, [s]: side }));
  const options = injuryOptions(rules);
  const errors = useMemo(() => validateReport(data.homeTeam, data.awayTeam, report, rules), [report, data, rules]);
  const score = finalScore(report);
  const winner: Side | null = report.conceded ? (report.conceded === 'home' ? 'away' : 'home') : score[0] > score[1] ? 'home' : score[1] > score[0] ? 'away' : null;

  const setFF = (s: Side, v: number) => {
    const next = { ...fanFactor, [s]: v };
    setFanFactor(next);
    setReport((r) => ({ ...r, fanAttendance: next.home + next.away, [s]: { ...r[s], fanFactor: v } }));
  };

  return (
    <div className="stack">
      {data.pitch && !initial && (
        <div className="alert plain">
          <IconPitch size={16} /> Filled in from the virtual pitch: score {data.pitch.score[0]}–{data.pitch.score[1]}, {data.pitch.events} Star Player Point action{data.pitch.events === 1 ? '' : 's'}. Add injuries, the MVP and anything missed, then submit: the other coach still confirms it.
        </div>
      )}
      <PitchCheck data={data} report={report} before />
      <section className="panel">
        <h2>1 · Fan attendance</h2>
        <p className="muted" style={{ marginTop: 0 }}>Each team's Fan Factor = D3 + Dedicated Fans (rolled before kick-off). Fan attendance is the total, used for winnings.</p>
        <div className="row">
          {(['home', 'away'] as const).map((s) => (
            <div key={s} className="field">
              <label>{teams[s].name} (fans {teams[s].dedicatedFans})</label>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="num" type="number" min={0} value={fanFactor[s]} onChange={(e) => setFF(s, +e.target.value)} />
                <button className="small" onClick={() => setFF(s, roll(3) + teams[s].dedicatedFans)}><IconDice size={14} /> Roll D3</button>
              </div>
            </div>
          ))}
          <div className="field">
            <label>Fan attendance</label>
            <input className="num" type="number" min={0} value={report.fanAttendance} onChange={(e) => setReport({ ...report, fanAttendance: +e.target.value })} />
          </div>
        </div>
      </section>

      {(['home', 'away'] as const).map((s) => (
        <SideForm key={s} team={teams[s]} side={report[s]} setSide={(v) => setSide(s, v)} rules={rules} options={options} title={`2${s === 'home' ? 'a' : 'b'} · ${teams[s].name}`}
          mvpMax={mvpAllowance(report, s)} />
      ))}

      <section className="panel">
        <h2>3 · Result & post-game</h2>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="score">{score[0]} – {score[1]}</div>
          <div className="field">
            <label>Concession</label>
            <select value={report.conceded ?? ''} onChange={(e) => {
              const c = (e.target.value || null) as Side | null;
              // the MVP rules change with a concession, so start the MVPs afresh
              const noMvp = (sd: SideReport) => ({ ...sd, players: Object.fromEntries(Object.entries(sd.players).map(([k, v]) => [k, { ...v, mvp: false }])) });
              setReport({ ...report, conceded: c, concededWithoutPenalty: c ? report.concededWithoutPenalty : false, home: noMvp(report.home), away: noMvp(report.away) });
            }}>
              <option value="">No concession</option>
              <option value="home">{teams.home.name} conceded</option>
              <option value="away">{teams.away.name} conceded</option>
            </select>
          </div>
          {report.conceded && (
            <label className="row" style={{ margin: 0 }} title="Allowed when a team cannot put 3 players on the Line of Scrimmage, or (BB2025 leagues) when a coach concedes a fixture because of real-life commitments. The winner then gets two MVPs; set its winnings to D6 x 10k if you follow the BB2025 rule.">
              <input type="checkbox" checked={!!report.concededWithoutPenalty} onChange={(e) => setReport({ ...report, concededWithoutPenalty: e.target.checked })} />
              Without penalty (could not field 3 players, or real-life commitments)
            </label>
          )}
          {needsDecider(data.knockout, score) && !report.conceded && (
            <div className="field">
              <label>{data.knockout?.aggregateBefore ? 'Level on aggregate: who won the tie? (extra time / shoot-out)' : 'Knockout: who advanced? (extra time / shoot-out)'}</label>
              <select value={report.knockoutWinner ?? ''} onChange={(e) => setReport({ ...report, knockoutWinner: (e.target.value || null) as Side | null })}>
                <option value="">—</option>
                <option value="home">{teams.home.name}</option>
                <option value="away">{teams.away.name}</option>
              </select>
            </div>
          )}
        </div>
        {report.conceded && !report.concededWithoutPenalty && (
          <p className="muted" style={{ fontSize: '0.9rem' }}>
            Conceding: {teams[report.conceded].name} lose 2–0 (or by more if already behind), earn no winnings, lose the SPP earned
            this game and D3 Dedicated Fans, and name no MVP; {teams[report.conceded === 'home' ? 'away' : 'home'].name} may name two MVPs.
            Players on the conceding team with 3+ advancements roll a D6 and quit on 1–3 (rolled when the result is applied).
          </p>
        )}
        <div className="grid cols-2">
          {(['home', 'away'] as const).map((s) => (
            <PostGameSide key={s} s={s} team={teams[s]} report={report} setSide={(v) => setSide(s, v)} rules={rules}
              result={winner === null ? 'D' : winner === s ? 'W' : 'L'} />
          ))}
        </div>
        <div className="field" style={{ marginTop: '0.8rem' }}>
          <label>Notes (weather, inducements, highlights…)</label>
          <textarea rows={2} value={report.notes ?? ''} onChange={(e) => setReport({ ...report, notes: e.target.value })} />
        </div>
        <Errors list={errors} />
        {isAdmin && (
          <label className="row"><input type="checkbox" checked={applyNow} onChange={(e) => setApplyNow(e.target.checked)} /> Apply immediately (skip opponent confirmation)</label>
        )}
        <button className="primary" disabled={errors.length > 0} onClick={() => onSubmit(report, applyNow)}>Submit result</button>
        <p className="muted" style={{ fontSize: '0.85rem' }}>
          {data.requireConfirmation ? 'The other coach confirms the report before anything is applied to the rosters.' : 'This competition applies results immediately.'}
        </p>
      </section>
    </div>
  );
}

function SideForm({ team, side, setSide, rules, options, title, mvpMax }: {
  team: Team; side: SideReport; setSide: (s: SideReport) => void; rules: Ruleset; options: ReturnType<typeof injuryOptions>; title: string; mvpMax: number;
}) {
  const roster = getRoster(team.rosterId)!;
  const players = activePlayers(team).sort((a, b) => compareNumbers(a.number, b.number));
  const line = (pid: string) => side.players[pid] ?? {};
  const set = (pid: string, patch: Partial<PlayerLine>) => {
    let players2 = { ...side.players, [pid]: { ...line(pid), ...patch } };
    if (patch.mvp && mvpMax <= 1) players2 = Object.fromEntries(Object.entries(players2).map(([k, v]) => [k, { ...v, mvp: k === pid }]));
    setSide({ ...side, players: players2 });
  };
  const playing = players.filter((p) => line(p.id).played !== false && !p.missNextGame);
  // BB2025: nominate six players who played, number them 1-6 and roll a D6
  const [nominees, setNominees] = useState<string[]>([]);
  const [mvpRoll, setMvpRoll] = useState<string>('');
  const nominate = (pid: string) => setNominees((n) => (n.includes(pid) ? n.filter((x) => x !== pid) : n.length < 6 ? [...n, pid] : n));
  const randomMvp = () => {
    const open = (nominees.length ? playing.filter((p) => nominees.includes(p.id)) : playing).filter((p) => !line(p.id).mvp);
    if (!open.length || !mvpMax) return;
    if (nominees.length === 6) {
      const d = 1 + Math.floor(Math.random() * 6);
      const pick = playing.find((p) => p.id === nominees[d - 1]);
      setMvpRoll(`Rolled ${d}: #${pick?.number} ${pick?.name}`);
      if (pick && !line(pick.id).mvp) set(pick.id, { mvp: true });
      return;
    }
    const pick = open[Math.floor(Math.random() * open.length)];
    setMvpRoll(`Picked at random: #${pick.number} ${pick.name}`);
    set(pick.id, { mvp: true });
  };
  const hires = side.hireJourneymen ?? [];
  const setHires = (h: { spp: number }[]) => setSide({ ...side, hireJourneymen: h.length ? h : undefined });
  const awards = teamAwards(team.rosterId, rules.sppAwards);
  const sppMode = rules.progression === 'spp';
  const num = (pid: string, k: 'td' | 'cas' | 'cmp' | 'int' | 'ttm' | 'kills') => (
    <input className="num" type="number" min={0} max={20} value={line(pid)[k] ?? 0}
      onChange={(e) => set(pid, { [k]: Math.max(0, Math.trunc(+e.target.value || 0)) })} style={{ width: '3.2rem' }} />
  );
  return (
    <section className="panel">
      <h2>{title} <span className="h2-aside">{sideScore(side)} TD</span></h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="c" title="Played">✓</th><th>Player</th><th className="c">TD</th><th className="c">CAS</th><th className="c" title="Casualties that were kills">Kill</th>
              <th className="c">CMP</th><th className="c">INT</th><th className="c" title="Throw Team-mate: 1 SPP to the thrower of a Superb Throw that lands on its feet, and 1 SPP to any thrown player who lands safely. Enter it for each.">TTM</th><th className="c">MVP</th><th>Injury</th>{sppMode && <th className="c">SPP</th>}
            </tr>
          </thead>
          <tbody>
            {players.map((p) => {
              const l = line(p.id);
              const mng = p.missNextGame;
              const played = !mng && l.played !== false;
              return (
                <tr key={p.id} className={!played ? 'dim' : ''}>
                  <td className="c">
                    {mng ? <span className="badge red" title="Misses this game (injury)">MNG</span>
                      : <input type="checkbox" checked={played} onChange={(e) => set(p.id, e.target.checked ? { played: true } : { played: false, td: 0, cas: 0, kills: 0, cmp: 0, int: 0, ttm: 0, mvp: false, injury: 'none' })} />}
                  </td>
                  <td>#{p.number} {p.name}<br /><small>{roster.positions.find((x) => x.id === p.positionId)?.name}</small></td>
                  {played ? (
                    <>
                      <td className="c">{num(p.id, 'td')}</td><td className="c">{num(p.id, 'cas')}</td><td className="c">{num(p.id, 'kills')}</td>
                      <td className="c">{num(p.id, 'cmp')}</td><td className="c">{num(p.id, 'int')}</td><td className="c">{num(p.id, 'ttm')}</td>
                      <td className="c">
                        {mvpMax > 1
                          ? <input type="checkbox" checked={!!l.mvp} onChange={(e) => set(p.id, { mvp: e.target.checked })} aria-label="MVP" />
                          : <input type="radio" name={`mvp-${team.name}`} checked={!!l.mvp} disabled={mvpMax === 0} onChange={() => set(p.id, { mvp: true })} aria-label="MVP" />}
                      </td>
                      <td>
                        <select value={l.injury ?? 'none'} onChange={(e) => set(p.id, { injury: e.target.value as PlayerLine['injury'] })} style={{ minWidth: 120 }}>
                          {options.map((o) => <option key={o.code} value={o.code} title={o.help}>{o.label}</option>)}
                        </select>
                      </td>
                      {sppMode && <td className="c"><strong>{sppFor(l, awards) || ''}</strong></td>}
                    </>
                  ) : <td colSpan={sppMode ? 9 : 8} className="muted">{mng ? 'Missing this game' : 'Did not play'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: '0.6rem' }}>
        <button className="small" onClick={randomMvp} disabled={!mvpMax}><IconDice size={14} /> {nominees.length === 6 ? 'Roll D6 for the MVP' : `Random MVP${mvpMax > 1 ? ` (up to ${mvpMax})` : ''}`}</button>
        {mvpRoll && <span className="badge gold">{mvpRoll}</span>}
        {awards !== rules.sppAwards && sppMode && <small className="muted">Brawlin' Brutes: {awards.td} SPP a touchdown, {awards.cas} a casualty.</small>}
        <label className="row" style={{ margin: 0 }}>Other casualties caused (crowd, fouls…) <input className="num" type="number" min={0} value={side.otherCas ?? 0} onChange={(e) => setSide({ ...side, otherCas: Math.max(0, +e.target.value) })} /></label>
        <label className="row" style={{ margin: 0 }}>Journeymen used <input className="num" type="number" min={0} max={rules.playersOnPitch} value={side.journeymen ?? 0}
          onChange={(e) => { const n = Math.max(0, Math.trunc(+e.target.value || 0)); setSide({ ...side, journeymen: n, hireJourneymen: hires.slice(0, n).length ? hires.slice(0, n) : undefined }); }} /></label>
      </div>
      {mvpMax > 0 && playing.length > 6 && (
        <div className="mvp-nominate">
          <small className="muted">MVP the BB2025 way: nominate six players who played (they are numbered 1–6 in the order you pick them), then roll a D6.</small>
          <div className="btn-row">
            {playing.map((p) => {
              const i = nominees.indexOf(p.id);
              return <button key={p.id} type="button" className={`tiny${i >= 0 ? ' primary' : ' ghost'}`} aria-pressed={i >= 0} onClick={() => nominate(p.id)}>{i >= 0 ? `${i + 1}: ` : ''}#{p.number}</button>;
            })}
          </div>
        </div>
      )}
      {(side.journeymen ?? 0) > 0 && (
        <div className="journeymen-hire">
          <b>Hire Journeymen after the game</b> <small className="muted">They join for their hiring fee from the Treasury{sppMode ? ' and keep the SPP they earned' : ''}; any not hired leave the team.</small>
          {Array.from({ length: side.journeymen ?? 0 }, (_, i) => (
            <div key={i} className="row" style={{ marginTop: '0.3rem' }}>
              <label className="check" style={{ margin: 0 }}>
                <input type="checkbox" checked={i < hires.length} onChange={(e) => setHires(e.target.checked ? [...hires, { spp: 0 }] : hires.slice(0, i).concat(hires.slice(i + 1)))} disabled={i > hires.length} /> Journeyman {i + 1}
              </label>
              {sppMode && i < hires.length && (
                <label className="row" style={{ margin: 0 }}>SPP earned <input className="num" type="number" min={0} max={60} value={hires[i].spp}
                  onChange={(e) => setHires(hires.map((h, j) => (j === i ? { spp: Math.max(0, Math.min(60, Math.trunc(+e.target.value || 0))) } : h)))} /></label>
              )}
            </div>
          ))}
        </div>
      )}
      {playing.length < rules.playersOnPitch && <p className="muted" style={{ fontSize: '0.85rem' }}>Fewer than {rules.playersOnPitch} players available: fill up with Journeymen (Linemen with Loner ({rules.playersOnPitch === 7 ? '5' : '4'}+)). You can hire them permanently below.</p>}
    </section>
  );
}

function PostGameSide({ s, team, report, setSide, rules, result }: {
  s: Side; team: Team; report: MatchReport; setSide: (v: SideReport) => void; rules: Ruleset; result: 'W' | 'D' | 'L';
}) {
  const side = report[s];
  const winnings = computeWinnings(report, s, rules);
  // Expensive Mistakes is judged on the treasury at that step: after this game's winnings.
  const spend = Math.min(team.treasury, side.inducementSpend ?? 0);
  const treasury = team.treasury - spend + winnings;
  const mistakesApply = rules.expensiveMistakes && treasury >= POSTGAME.expensiveMistakesThreshold;
  const conceding = report.conceded === s && !report.concededWithoutPenalty;
  const fansChange =
    side.fansRoll == null ? null
      : conceding ? `−${Math.min(side.fansRoll, team.dedicatedFans - 1)}`
      : result === 'W' && side.fansRoll >= team.dedicatedFans ? '+1'
      : result === 'L' && side.fansRoll < team.dedicatedFans ? '−1' : 'no change';

  const rollMistakes = () => {
    const m = rollExpensiveMistakes(treasury);
    setSide({ ...side, mistakesRoll: m.roll, mistakesLoss: m.loss, mistakesLabel: m.label });
  };

  return (
    <div className="card">
      <div className="title">{team.name} <span className="badge">{result === 'W' ? 'Win' : result === 'L' ? 'Loss' : 'Draw'}</span></div>
      <label className="row" style={{ margin: '0.4rem 0' }}>
        <input type="checkbox" checked={!!side.stalled} onChange={(e) => setSide({ ...side, stalled: e.target.checked })} /> A player was caught Stalling (no +1 winnings)
      </label>
      <div className="row">
        <span>Winnings: <strong className="money">{gp(winnings)}</strong></span>
        <small className="muted">
          {report.conceded === s ? 'conceded — no winnings' : report.conceded ? `(${report.fanAttendance} + ${sideScore(side)}) × ${gp(rules.winningsPerUnit)}` : `(${report.fanAttendance}/2 + ${sideScore(side)} TD${side.stalled ? '' : ' + 1'}) × ${gp(rules.winningsPerUnit)}`}
        </small>
      </div>
      {rules.dedicatedFansChange && <div className="row" style={{ marginTop: '0.4rem' }}>
        <span>Dedicated Fans ({team.dedicatedFans}) {conceding ? 'lost (D3)' : 'roll'}:</span>
        <input className="num" type="number" min={1} max={conceding ? 3 : 6} value={side.fansRoll ?? ''} onChange={(e) => setSide({ ...side, fansRoll: e.target.value ? +e.target.value : null })} />
        <button className="small" onClick={() => setSide({ ...side, fansRoll: roll(conceding ? 3 : 6) })} aria-label={conceding ? 'Roll D3' : 'Roll D6'}><IconDice size={14} /></button>
        {fansChange && <span className="badge">{fansChange}</span>}
        {result === 'D' && !conceding && <small className="muted">draws don't change fans</small>}
        {result !== 'D' && side.fansRoll == null && <small className="muted">left empty, the site rolls it</small>}
      </div>}
      {mistakesApply ? (
        <div className="row" style={{ marginTop: '0.4rem' }}>
          <span>Expensive Mistakes (treasury after {spend ? 'inducements and ' : ''}winnings {gp(treasury)}):</span>
          <button className="small" onClick={rollMistakes}><IconDice size={14} /> Roll</button>
          {side.mistakesLabel && <span className="badge red">{side.mistakesLabel}: −{gp(side.mistakesLoss ?? 0)}</span>}
        </div>
      ) : null}
      {mistakesApply && !side.mistakesLabel && <small className="muted">Not rolled here? The site rolls it when the result is applied.</small>}
      {!mistakesApply && <p className="muted" style={{ fontSize: '0.85rem', margin: '0.4rem 0 0' }}>No Expensive Mistakes roll{rules.expensiveMistakes ? ` (treasury under ${gp(POSTGAME.expensiveMistakesThreshold)})` : ` under ${rules.name}`}.</p>}
      <div className="row" style={{ marginTop: '0.4rem' }}>
        <label className="row" style={{ margin: 0 }} title="Gold taken from the Treasury for inducements before the game (not petty cash)">Treasury spent on inducements (k)
          <input className="num" type="number" min={0} step={5} value={side.inducementSpend ? side.inducementSpend / 1000 : ''} placeholder="0"
            onChange={(e) => setSide({ ...side, inducementSpend: e.target.value === '' ? undefined : Math.max(0, Math.round(+e.target.value)) * 1000 })} />
        </label>
        <label className="row" style={{ margin: 0 }}>Override winnings (k)
          <input className="num" type="number" min={0} max={500} value={side.winningsOverride != null ? side.winningsOverride / 1000 : ''} placeholder="auto"
            onChange={(e) => setSide({ ...side, winningsOverride: e.target.value === '' ? null : Math.round(+e.target.value * 1000) })} />
        </label>
      </div>
    </div>
  );
}

function ScoreSide({ side, value, away, borrower }: { side: MatchSide | null; value: number; away?: boolean; borrower?: string }) {
  if (!side) return <div className="sb-side" />;
  return (
    <Link to={`/teams/${side.id}`} className={`sb-side${away ? ' away' : ''}`}>
      <TeamCrest rosterId={side.rosterId} colors={side.colors} image={side.image} crest={side.crest} size={64} />
      <div style={{ minWidth: 0 }}>
        <div className="sb-name">{side.name}</div>
        <div className="sb-coach">{borrower ? <span title={`Lent by ${side.coachName} for this match`}>played by {borrower} (lent)</span> : <>coach {side.coachName}</>} · CTV {gp(value)}</div>
      </div>
    </Link>
  );
}

function Scoreboard({ data }: { data: MatchDetail }) {
  const h = data.home ? teamColors(data.home.rosterId, data.home.colors) : null;
  const a = data.away ? teamColors(data.away.rosterId, data.away.colors) : null;
  const status = data.status === 'confirmed' ? 'Full time' : data.status === 'forfeit' ? (data.bothLose ? 'Not played' : 'Walkover') : data.status === 'submitted' ? 'Awaiting confirmation' : data.status === 'void' ? 'Void' : 'Kick-off pending';
  return (
    <div className="scoreboard" style={{ '--home': h?.primary ?? '#8f1414', '--away': a?.primary ?? '#2e6a2c' } as CSSProperties}>
      <div className="sb-meta">
        {data.competitionName ? <Link to={`/competitions/${data.competitionId}`}>{data.competitionName}</Link> : 'Friendly'}
        {data.round ? ` · Round ${data.round}` : ''} · {data.rules.name}{data.playedAt ? ` · ${fmtDate(data.playedAt)}` : ''}
      </div>
      <div className="sb-row">
        <ScoreSide side={data.home} value={data.homeValue.ctv} borrower={data.loans?.home?.coachName} />
        <div className="sb-score">
          {data.score && data.status !== 'scheduled' ? <span>{data.score[0]}<i>–</i>{data.score[1]}</span> : <span className="vs">VS</span>}
          <small>{status}</small>
          {data.cas && data.status === 'confirmed' && <small className="cas">CAS {data.cas[0]} – {data.cas[1]}</small>}
        </div>
        <ScoreSide side={data.away} value={data.awayValue.ctv} away borrower={data.loans?.away?.coachName} />
      </div>
    </div>
  );
}

type KnockoutInfo = MatchDetail['knockout'];
/** A level score needs a team named: a one-game tie, or the last leg of a tie level on aggregate. */
function needsDecider(k: KnockoutInfo, score: [number, number]) {
  if (!k) return false;
  if (k.winnerOnDraw) return score[0] === score[1];
  return !!k.aggregateBefore && k.aggregateBefore[0] + score[0] === k.aggregateBefore[1] + score[1];
}
/** The tie a knockout game belongs to, in words. */
function tieText(k: NonNullable<KnockoutInfo>) {
  const what = k.final ? 'Final' : 'Knockout tie';
  if (k.games === 1) return `${what}: one game. A draw goes to extra time or a shoot-out, so name the team that went through.`;
  if (k.type === 'aggregate') {
    const agg = k.aggregateBefore ? ` Aggregate before this leg: ${k.aggregateBefore[0]} – ${k.aggregateBefore[1]} (home team first).` : '';
    return `${what}: leg ${k.game} of ${k.games}, won on aggregate touchdowns.${agg}`;
  }
  return `${what}: game ${k.game}${k.game > k.games ? ' (replay)' : ''}, best of ${k.games}. A drawn game counts for neither team and is replayed.`;
}

/**
 * Lending a team for one match: when a coach's two teams meet (or a coach can't make it), another
 * coach plays one of them: game night, the pitch, and entering or confirming the result.
 */
function LoanPanel({ data, meId, run }: { data: MatchDetail; meId: number | null; run: (fn: () => Promise<unknown>, ok: string) => void }) {
  const [pick, setPick] = useState<Record<'home' | 'away', string>>({ home: '', away: '' });
  const sides = (['home', 'away'] as const);
  const loans = data.loans ?? {};
  const anyLoan = sides.some((s) => loans[s]);
  const lendable = data.status === 'scheduled' && sides.some((s) => data.canLoan?.[s]);
  if (!anyLoan && !lendable) return null;
  const sameCoach = data.home && data.away && data.home.coachId === data.away.coachId && !anyLoan;
  const team = (s: 'home' | 'away') => (s === 'home' ? data.home : data.away)!;
  const other = (s: 'home' | 'away') => (s === 'home' ? 'away' : 'home');
  return (
    <div className="card loan-panel" style={{ marginBottom: '1rem' }}>
      <div className="title">Who plays which team</div>
      {sameCoach && lendable && <p className="loan-hint">You coach both teams. Lend one to another coach so they play it and confirm the result.</p>}
      {sides.map((s) => {
        const t = team(s);
        const loan = loans[s];
        if (loan) {
          return (
            <div key={s} className="row loan-row">
              <span><b>{t.name}</b> is played by <b>{loan.coachName}</b> in this match (lent by {t.coachName}).</span>
              {data.status === 'scheduled' && (data.canLoan?.[s] || loan.coachId === meId) && (
                <button className="small ghost" onClick={() => run(() => api.post(`/matches/${data.id}/loan`, { side: s, coachId: null }), `${t.name} is back with ${t.coachName}.`)}>
                  {loan.coachId === meId && !data.canLoan?.[s] ? 'Hand it back' : 'Take it back'}
                </button>
              )}
            </div>
          );
        }
        if (data.status !== 'scheduled' || !data.canLoan?.[s]) return null;
        const otherPlayer = loans[other(s)]?.coachId ?? team(other(s)).coachId;
        const options = data.loanCandidates.filter((c) => c.id !== t.coachId && c.id !== otherPlayer);
        return (
          <div key={s} className="row loan-row">
            <span>Lend <b>{t.name}</b> to</span>
            <span className="loan-pick">
              <select value={pick[s]} onChange={(e) => setPick({ ...pick, [s]: e.target.value })} aria-label={`Coach to lend ${t.name} to`}>
                <option value="">— choose a coach —</option>
                {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button className="small" disabled={!pick[s]}
                onClick={() => run(() => api.post(`/matches/${data.id}/loan`, { side: s, coachId: Number(pick[s]) }), `${t.name} is lent to ${options.find((c) => String(c.id) === pick[s])?.name ?? 'them'} for this match.`)}>Lend</button>
            </span>
          </div>
        );
      })}
      {lendable && <small className="muted">The coach you lend to plays this side for this match only: game night, the online pitch, and entering or confirming the result. The team stays yours, and you can take it back until the result is entered.</small>}
    </div>
  );
}
