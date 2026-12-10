import { useState } from 'react';
import { Modal, gp } from '../util.tsx';
import { getRoster, categoryName } from '../../shared/rules.ts';
import { TEAM_BUILDING, SEVENS_ADVANCEMENT, type LeagueSettings } from '../../shared/config.ts';
import { activePlayers, eligibleSkills, isLinemanType, playerValue, redraftBudget, type TeamAction } from '../../shared/engine.ts';
import type { Player, Team } from '../../shared/types.ts';
import { Skill } from './Bits.tsx';

export type Act = (a: TeamAction, ok?: string) => Promise<boolean>;

export function VeteranPicker({ team, act }: { team: Team; act: Act }) {
  const roster = getRoster(team.rosterId)!;
  const [pid, setPid] = useState('');
  const options = activePlayers(team).filter((p) => isLinemanType(roster.positions.find((x) => x.id === p.positionId)!));
  return (
    <div className="alert warn row between">
      <span>Your team has no Veteran. Name a player with the Lineman keyword.</span>
      <span className="row">
        <select value={pid} onChange={(e) => setPid(e.target.value)} style={{ width: 'auto' }}>
          <option value="">— choose —</option>
          {options.map((p) => <option key={p.id} value={p.id}>#{p.number} {p.name}</option>)}
        </select>
        <button className="small primary" disabled={!pid} onClick={() => act({ type: 'set_veteran', playerId: pid })}>Set Veteran</button>
      </span>
    </div>
  );
}

export function ProOffers({ team, act }: { team: Team; act: Act }) {
  return (
    <>
      {(team.proOffers ?? []).map((o) => {
        const p = team.players.find((x) => x.id === o.playerId)!;
        return (
          <div key={o.playerId} className="alert warn row between">
            <span>
              A pro team wants <strong>#{p.number} {p.name}</strong>. Pay {gp(o.cost)} to keep them (+{gp(SEVENS_ADVANCEMENT.proOfferValueIncrease)} value), or let them go.
            </span>
            <span className="row">
              <button className="small primary" disabled={team.treasury < o.cost} onClick={() => act({ type: 'pro_offer', playerId: p.id, keep: true })}>Keep ({gp(o.cost)})</button>
              <button className="small" onClick={() => act({ type: 'pro_offer', playerId: p.id, keep: false })}>Let go</button>
            </span>
          </div>
        );
      })}
    </>
  );
}

/** Official Sevens advancement: one skill per team per game (Primary trio + D3, or random player + Secondary). */
export function SevensPanel({ team, league, act }: { team: Team; league: LeagueSettings; act: Act }) {
  const tokens = team.sevensTokens ?? [];
  const [route, setRoute] = useState<'primary' | 'secondary' | null>(null);
  const [pid, setPid] = useState('');
  const [picks, setPicks] = useState(['', '', '']);
  const [cat, setCat] = useState('');
  if (!tokens.length || league.advancementMode !== 'sevens') return null;
  const t = tokens[0];
  const roster = getRoster(team.rosterId)!;
  const pos = (p: Player) => roster.positions.find((x) => x.id === p.positionId)!;
  const eligible = t.eligible.map((id) => team.players.find((p) => p.id === id)).filter((p): p is Player => !!p && p.status === 'active');
  const player = team.players.find((p) => p.id === pid);
  const banned = SEVENS_ADVANCEMENT.banned;
  const primaryPool = player ? eligibleSkills(team, player, 'primary', { banned }) : [];
  const firstCat = picks[0] ? primaryPool.find((s) => s.name === picks[0])?.category : undefined;
  const secPlayer = t.secondaryPlayerId ? team.players.find((p) => p.id === t.secondaryPlayerId) : undefined;
  const effectiveRoute = t.secondaryPlayerId ? 'secondary' : route;

  return (
    <section className="panel" style={{ borderColor: 'var(--gold-dim)' }}>
      <h3>Sevens advancement {tokens.length > 1 ? `(${tokens.length} waiting)` : ''}</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        After each game one player gains one skill (Leader and Pro can never be gained). Eligible players played the game and did not end it as a Casualty.
        {league.proTeamOffers ? ' Afterwards, each player with gained skills may attract a pro-team offer.' : ''}
      </p>
      {!effectiveRoute && (
        <div className="row">
          <button className="primary" onClick={() => setRoute('primary')} disabled={!eligible.length}>Primary route</button>
          <button onClick={() => setRoute('secondary')} disabled={!eligible.length}>Secondary route (random player)</button>
          {!eligible.length && <span className="muted">No eligible players — the commissioner can grant a fresh advancement if needed.</span>}
        </div>
      )}
      {effectiveRoute === 'primary' && (
        <div className="stack">
          <p style={{ margin: 0 }}>
            Pick the player, then name three skills from one Primary category: <strong>your pick</strong>, <strong>your opponent's pick</strong>,
            and <strong>your second pick</strong>. A D3 decides which one is learned.
          </p>
          <select value={pid} onChange={(e) => { setPid(e.target.value); setPicks(['', '', '']); }}>
            <option value="">— player —</option>
            {eligible.map((p) => <option key={p.id} value={p.id}>#{p.number} {p.name} ({pos(p).name}, primary {pos(p).primary.join('')})</option>)}
          </select>
          {player && ['Your pick', "Opponent's pick", 'Your second pick'].map((label, i) => (
            <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
              <span style={{ minWidth: 130 }}>{label}</span>
              <select value={picks[i]} onChange={(e) => setPicks(picks.map((x, j) => (j === i ? e.target.value : i === 0 ? '' : x)))}>
                <option value="">— skill —</option>
                {primaryPool
                  .filter((s) => (i === 0 || s.category === firstCat) && !picks.some((x, j) => j !== i && x === s.name))
                  .map((s) => <option key={s.name} value={s.name}>{s.name} ({categoryName(s.category)})</option>)}
              </select>
            </div>
          ))}
          <div className="row">
            <button className="primary" disabled={!player || picks.some((x) => !x)}
              onClick={async () => { if (await act({ type: 'sevens_primary', playerId: pid, skills: picks })) { setRoute(null); setPid(''); setPicks(['', '', '']); } }}>
              Roll D3
            </button>
            <button onClick={() => setRoute(null)}>Back</button>
          </div>
        </div>
      )}
      {effectiveRoute === 'secondary' && (
        <div className="stack">
          {!secPlayer ? (
            <div className="row">
              <button className="primary" onClick={() => act({ type: 'sevens_secondary_player' })}>Select random player</button>
              <button onClick={() => setRoute(null)}>Back</button>
            </div>
          ) : !t.secondaryOptions ? (
            <div className="row">
              <span>Selected: <strong>#{secPlayer.number} {secPlayer.name}</strong>. Choose a Secondary category:</span>
              <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ width: 'auto' }}>
                <option value="">—</option>
                {pos(secPlayer).secondary.map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}
              </select>
              <button className="primary" disabled={!cat} onClick={() => act({ type: 'sevens_secondary_roll', category: cat })}>Roll twice</button>
            </div>
          ) : (
            <div className="row">
              <span><strong>#{secPlayer.number} {secPlayer.name}</strong> — keep one:</span>
              {t.secondaryOptions.map((s) => (
                <button key={s} className="primary" onClick={() => act({ type: 'sevens_secondary_pick', skill: s })}>{s}</button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function RedraftModal({ team, onClose, act }: { team: Team; onClose: () => void; act: Act }) {
  const roster = getRoster(team.rosterId)!;
  const active = activePlayers(team);
  const [keep, setKeep] = useState<string[]>(active.map((p) => p.id));
  const [rerolls, setRerolls] = useState(Math.min(team.rerolls, TEAM_BUILDING.maxRerolls));
  const [apothecary, setApo] = useState(team.apothecary);
  const [assistantCoaches, setCoaches] = useState(team.assistantCoaches);
  const [cheerleaders, setCheer] = useState(team.cheerleaders);
  const budget = redraftBudget(team);
  const cost =
    active.filter((p) => keep.includes(p.id)).reduce((s, p) => s + playerValue(team, p), 0) +
    rerolls * TEAM_BUILDING.rerollCost + (apothecary ? TEAM_BUILDING.apothecaryCost : 0) +
    assistantCoaches * TEAM_BUILDING.assistantCoachCost + cheerleaders * TEAM_BUILDING.cheerleaderCost;
  return (
    <Modal title="Re-draft for a new season" onClose={onClose} wide>
      <p className="muted">
        Budget = {gp(TEAM_BUILDING.redraftBase)} + treasury ({gp(team.treasury)}), capped at {gp(TEAM_BUILDING.redraftCap)} → <strong>{gp(budget)}</strong>.
        Keep players at their current value; anyone not kept leaves. The season record resets and Miss Next Game is cleared.
      </p>
      <div className="table-wrap">
        <table>
          <tbody>
            {active.map((p) => (
              <tr key={p.id}>
                <td><input type="checkbox" checked={keep.includes(p.id)} onChange={(e) => setKeep(e.target.checked ? [...keep, p.id] : keep.filter((x) => x !== p.id))} /></td>
                <td>#{p.number} {p.name}</td>
                <td>{roster.positions.find((x) => x.id === p.positionId)?.name}</td>
                <td>{p.advancements.filter((a) => a.kind === 'skill').map((a, i) => <Skill key={i} name={(a as { skill: string }).skill} kind="gained" />)}</td>
                <td className="r money">{gp(playerValue(team, p))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: '0.6rem' }}>
        <label className="row" style={{ margin: 0 }}>Re-rolls <input className="num" type="number" min={0} max={TEAM_BUILDING.maxRerolls} value={rerolls} onChange={(e) => setRerolls(+e.target.value)} /></label>
        <label className="row" style={{ margin: 0 }}>Coaches <input className="num" type="number" min={0} max={TEAM_BUILDING.maxAssistantCoaches} value={assistantCoaches} onChange={(e) => setCoaches(+e.target.value)} /></label>
        <label className="row" style={{ margin: 0 }}>Cheerleaders <input className="num" type="number" min={0} max={TEAM_BUILDING.maxCheerleaders} value={cheerleaders} onChange={(e) => setCheer(+e.target.value)} /></label>
        {roster.apothecary && <label className="row" style={{ margin: 0 }}><input type="checkbox" checked={apothecary} onChange={(e) => setApo(e.target.checked)} /> Apothecary</label>}
      </div>
      <div className={`alert ${cost > budget ? 'error' : 'ok'}`}>Cost {gp(cost)} of {gp(budget)} → treasury after re-draft {gp(budget - cost)}</div>
      <button className="primary" disabled={cost > budget || keep.length === 0}
        onClick={async () => { if (confirm('Re-draft this team for a new season?') && await act({ type: 'redraft', keep, rerolls, apothecary, assistantCoaches, cheerleaders })) onClose(); }}>
        Re-draft
      </button>
    </Modal>
  );
}
