import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { gp } from '../util.tsx';
import {
  ARGUE_THE_CALL_SEVENS, DESPERATE_MEASURES, KICKOFF_CORE, KICKOFF_SEVENS, PRAYERS_SEVENS, PRAYERS_CORE, WEATHER,
  inducementList, inducementMax, isSevens, lookup, prayersTable, type Budget, type GameNight, type GameNightAction, type Side, type TableRow,
} from '../../shared/gamenight.ts';
import type { Ruleset } from '../../shared/ruleset.ts';
import type { Team } from '../../shared/types.ts';
import { IconDice } from '../art/Icons.tsx';

export interface GameNightData { gameNight: GameNight; gameBudgets: Record<Side, Budget> }

const SIDES = ['home', 'away'] as const;

function Result({ row, dice }: { row: TableRow; dice?: number[] }) {
  return (
    <div className="gn-result">
      <b>{row.name}</b>{dice ? <span className="muted"> · rolled {dice.join(' + ')}{dice.length > 1 ? ` = ${dice.reduce((a, b) => a + b, 0)}` : ''}</span> : null}
      <div className="muted">{row.effect}</div>
    </div>
  );
}

function Table({ title, rows, die }: { title: string; rows: TableRow[]; die: string }) {
  return (
    <details className="gn-table">
      <summary>{title}</summary>
      <table>
        <thead><tr><th className="c">{die}</th><th>Result</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td className="c">{Array.isArray(r.roll) ? `${r.roll[0]}–${r.roll[1]}` : r.roll}</td>
              <td><b>{r.name}</b><br /><small className="muted">{r.effect}</small></td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Pre-game helpers: fans, weather, journeymen, petty cash, inducements and kick-off rolls. */
export function GameNightPanel({ matchId, data, teams, rules, mySides, isAdmin, readOnly, onChange }: {
  matchId: number | string; data: GameNightData; teams: Record<Side, Team>; rules: Ruleset;
  mySides: Record<Side, boolean>; isAdmin: boolean; readOnly: boolean; onChange: (d: GameNightData) => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const gn = data.gameNight;
  const b = data.gameBudgets;
  const sevens = isSevens(rules);
  const kickoffTable = sevens ? KICKOFF_SEVENS : KICKOFF_CORE;

  const act = async (action: GameNightAction) => {
    setError(''); setBusy(true);
    try { onChange(await api.post<GameNightData>(`/matches/${matchId}/gamenight`, action)); }
    catch (e) { setError((e as ApiError).message); }
    finally { setBusy(false); }
  };
  const higher = b.home.higher;

  return (
    <section className="panel game-night">
      <h2>Game night <span className="h2-aside">pre-game sequence and kick-offs</span></h2>
      {error && <div className="alert error">{error}</div>}
      <p className="muted" style={{ marginTop: 0 }}>
        Dice are rolled by the site and saved, so both coaches see the same results on their own phones.
        The fans, journeymen and Treasury spent are copied into the match report for you.
      </p>

      <div className="grid cols-2">
        <div className="card">
          <div className="title">1 · The fans</div>
          {SIDES.map((s) => (
            <div className="row" key={s} style={{ marginTop: '0.4rem' }}>
              <span style={{ flex: '1 1 8rem' }}>{teams[s].name}</span>
              {gn[s].fanFactor != null
                ? <span className="badge gold">Fan Factor {gn[s].fanFactor} <small>(D3 {gn[s].fansRoll} + {teams[s].dedicatedFans})</small></span>
                : mySides[s] && !readOnly
                  ? <button className="small" disabled={busy} onClick={() => act({ type: 'fans', side: s })}><IconDice size={14} /> Roll D3 + {teams[s].dedicatedFans}</button>
                  : <span className="muted">not rolled</span>}
            </div>
          ))}
          {gn.home.fanFactor != null && gn.away.fanFactor != null && <p style={{ marginBottom: 0 }}>Fan attendance: <b>{gn.home.fanFactor + gn.away.fanFactor}</b></p>}
        </div>

        <div className="card">
          <div className="title">2 · The weather</div>
          {gn.weather
            ? <Result row={lookup(WEATHER, gn.weather.total)} dice={gn.weather.dice} />
            : !readOnly && <button className="small" disabled={busy} onClick={() => act({ type: 'weather' })}><IconDice size={14} /> Roll 2D6</button>}
          <Table title="Weather table" rows={WEATHER} die="2D6" />
        </div>
      </div>

      <div className="card" style={{ marginTop: '0.8rem' }}>
        <div className="title">3 · Journeymen and inducements</div>
        <div className="row" style={{ marginTop: '0.3rem' }}>
          {SIDES.map((s) => (
            <span key={s} className="badge dark">
              {teams[s].name}: CTV {gp(b[s].ctv)}{b[s].journeymen ? ` incl. ${b[s].journeymen} Journeym${b[s].journeymen > 1 ? 'en' : 'an'}` : ''}
            </span>
          ))}
        </div>
        <p className="muted" style={{ fontSize: '0.9rem' }}>
          {higher
            ? <>{teams[higher].name} have the higher CTV and buy first, paying from their Treasury. {teams[higher === 'home' ? 'away' : 'home'].name} then get
              petty cash of the CTV gap ({gp(b[higher].ctv - b[higher === 'home' ? 'away' : 'home'].ctv)}) plus whatever {teams[higher].name} spent, and may add up to 50k of their own Treasury.
              Unspent petty cash is lost.</>
            : <>The CTVs are equal, so neither team gets petty cash or may spend its Treasury on inducements.</>}
          {SIDES.some((s) => b[s].journeymen) && <> Journeymen are Linemen with Loner (5+); they count towards CTV.</>}
        </p>
        <div className="grid cols-2">
          {SIDES.map((s) => (
            <InducementSide key={s} side={s} team={teams[s]} rules={rules} gn={gn} budget={b[s]}
              editable={mySides[s] && !readOnly && !gn[s].ready} canLock={mySides[s] && !readOnly}
              waiting={!!higher && higher !== s && !gn[higher].ready} busy={busy} act={act} />
          ))}
        </div>
        {sevens ? (
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Table title="Sevens Prayers to Nuffle (D8)" rows={PRAYERS_SEVENS} die="D8" />
            <Table title="Desperate Measures (D8)" rows={DESPERATE_MEASURES} die="D8" />
          </div>
        ) : (
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Table title="Prayers to Nuffle (D16)" rows={PRAYERS_CORE} die="D16" />
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: '0.8rem' }}>
        <div className="title">4 · Kick-off</div>
        {!readOnly && (
          <button className="small" disabled={busy || !gn.weather} onClick={() => act({ type: 'kickoff' })} title={gn.weather ? '' : 'Roll the weather first'}>
            <IconDice size={14} /> Roll kick-off event (2D6)
          </button>
        )}
        {gn.kickoffs.length === 0 && <p className="muted">No kick-offs rolled yet.</p>}
        <ol className="gn-kickoffs" reversed>
          {[...gn.kickoffs].reverse().map((k, i) => (
            <li key={gn.kickoffs.length - i}>
              <Result row={lookup(kickoffTable, k.total)} dice={k.dice} />
              {k.weather && <div style={{ marginTop: '0.2rem' }}>New weather: <Result row={lookup(WEATHER, k.weather.total)} dice={k.weather.dice} /></div>}
            </li>
          ))}
        </ol>
        <Table title={sevens ? 'Sevens kick-off table' : 'Kick-off table'} rows={kickoffTable} die="2D6" />
        {sevens && <Table title="Argue the Call (Sevens)" rows={ARGUE_THE_CALL_SEVENS} die="D6" />}
      </div>

      {isAdmin && !readOnly && (
        <button className="small danger" style={{ marginTop: '0.8rem' }} disabled={busy}
          onClick={() => confirm('Clear all the pre-game rolls and inducements for this match?') && act({ type: 'reset' })}>Start the pre-game again (commissioner)</button>
      )}
    </section>
  );
}

function InducementSide({ side, team, rules, gn, budget, editable, canLock, waiting, busy, act }: {
  side: Side; team: Team; rules: Ruleset; gn: GameNight; budget: Budget; editable: boolean; canLock: boolean; waiting: boolean; busy: boolean;
  act: (a: GameNightAction) => void;
}) {
  const saved = gn[side];
  const list = inducementList(rules);
  const [buys, setBuys] = useState<Record<string, number>>(saved.buys);
  const [other, setOther] = useState<number>(saved.other ?? 0);
  useEffect(() => { setBuys(saved.buys); setOther(saved.other ?? 0); }, [saved.buys, saved.other]);
  const cost = list.reduce((t, i) => t + (buys[i.id] ?? 0) * i.cost(team.rosterId), other);
  const dirty = JSON.stringify(Object.fromEntries(Object.entries(buys).filter(([, v]) => v))) !== JSON.stringify(saved.buys) || other !== (saved.other ?? 0);
  const over = cost > budget.available;

  return (
    <div className="gn-side">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{team.name}</b>
        {saved.ready ? <span className="badge green">Locked in</span> : budget.higher === side ? <span className="badge">buys first</span> : null}
      </div>
      <small className="muted">
        Petty cash {gp(budget.pettyCash)} · Treasury {gp(team.treasury)} (may use {gp(budget.treasuryMax)})
      </small>
      {list.length > 0 ? (
        <table className="gn-buys">
          <tbody>
            {list.map((ind) => {
              const blocked = ind.blocked(team.rosterId);
              const n = buys[ind.id] ?? 0;
              if (!editable && !n) return null;
              const note = ind.note?.(team.rosterId);
              const max = inducementMax(ind, team.rosterId, rules);
              return (
                <tr key={ind.id} className={blocked ? 'dim' : ''} title={blocked ?? ind.effect}>
                  <td>{ind.name} <small className="muted">0-{max} · {gp(ind.cost(team.rosterId))}{note ? ` · ${note}` : ''}</small></td>
                  <td className="c">
                    {editable && !blocked
                      ? <input className="num" type="number" min={0} max={max} value={n} aria-label={ind.name}
                        onChange={(e) => setBuys({ ...buys, [ind.id]: Math.max(0, Math.min(max, Math.trunc(+e.target.value || 0))) })} />
                      : n || '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
      {(editable || other > 0) && (
        <div className="row" style={{ marginTop: '0.4rem' }}>
          <label className="row" style={{ margin: 0 }}>{list.length ? 'Star Players, Mercenaries and other inducements (k)' : 'Gold spent on inducements (k)'}
            {editable
              ? <input className="num" type="number" min={0} step={5} value={other / 1000} onChange={(e) => setOther(Math.max(0, Math.round(+e.target.value || 0) * 1000))} />
              : <b>{gp(other)}</b>}
          </label>
        </div>
      )}
      <div className="row" style={{ marginTop: '0.4rem' }}>
        <span>Cost <b className={over ? 'bad' : 'money'}>{gp(cost)}</b> of {gp(budget.available)}</span>
        {!dirty && budget.cost > 0 && <small className="muted">({gp(budget.fromPetty)} petty cash, {gp(budget.fromTreasury)} from the Treasury)</small>}
      </div>
      {editable && (
        <div className="row" style={{ marginTop: '0.4rem' }}>
          <button className="small" disabled={busy || !dirty || over} onClick={() => act({ type: 'buy', side, buys, other: other || undefined })}>Save</button>
          <button className="small primary" disabled={busy || dirty || waiting || !canLock}
            title={waiting ? 'The team with the higher CTV buys first' : dirty ? 'Save first' : ''}
            onClick={() => confirm(`Lock in ${team.name}'s inducements${saved.buys.prayers || saved.buys.measures ? ' and roll for Prayers / Desperate Measures' : ''}? This cannot be changed afterwards.`) && act({ type: 'ready', side })}>
            Lock in{saved.buys.prayers || saved.buys.measures ? ' & roll' : ''}
          </button>
          {waiting && <small className="muted">waiting for the other team to buy first</small>}
        </div>
      )}
      {(saved.prayers?.length ?? 0) > 0 && (
        <div style={{ marginTop: '0.5rem' }}>
          <b>Prayers to Nuffle</b>
          {saved.prayers!.map((r) => <Result key={r} row={lookup(prayersTable(rules), r)} dice={[r]} />)}
        </div>
      )}
      {(saved.measures?.length ?? 0) > 0 && (
        <div style={{ marginTop: '0.5rem' }}>
          <b>Desperate Measures</b> <small className="muted">(each once per game)</small>
          {saved.measures!.map((r) => <Result key={r} row={lookup(DESPERATE_MEASURES, r)} dice={[r]} />)}
        </div>
      )}
    </div>
  );
}
