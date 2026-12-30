import { useState } from 'react';
import { Modal, gp } from '../util.tsx';
import { getRoster, categoryName, skillInfo } from '../../shared/rules.ts';
import { SkillPicker, SkillText } from './SkillPicker.tsx';
import { SEVENS_ADVANCEMENT } from '../../shared/config.ts';
import {
  activePlayers, callUpCandidates, eligibleSkills, isLinemanType, offseasonRollsDue, playerValue, redraftBreakdown, rehireCost, rerollDraftCost,
  seasonsPlayed, type TeamAction,
} from '../../shared/engine.ts';
import type { Ruleset } from '../../shared/ruleset.ts';
import type { Player, Team } from '../../shared/types.ts';
import { Skill } from './Bits.tsx';
import { IconDice, IconLevelUp, IconStar } from '../art/Icons.tsx';

export type Act = (a: TeamAction, ok?: string) => Promise<boolean>;

export function VeteranPicker({ team, act }: { team: Team; act: Act }) {
  const roster = getRoster(team.rosterId)!;
  const [pid, setPid] = useState('');
  const options = activePlayers(team).filter((p) => isLinemanType(roster.positions.find((x) => x.id === p.positionId)!));
  return (
    <div className="alert warn">
      <p style={{ margin: '0 0 0.5rem' }}>Your team has no Veteran. Name a player with the Lineman keyword.</p>
      <div className="row">
        <select value={pid} onChange={(e) => setPid(e.target.value)} style={{ flex: '1 1 200px', width: 'auto' }}>
          <option value="">— choose —</option>
          {options.map((p) => <option key={p.id} value={p.id}>#{p.number} {p.name}</option>)}
        </select>
        <button className="small primary" disabled={!pid} onClick={() => act({ type: 'set_veteran', playerId: pid })}>Set Veteran</button>
      </div>
    </div>
  );
}

export function ProOffers({ team, act }: { team: Team; act: Act }) {
  return (
    <>
      {(team.proOffers ?? []).map((o) => {
        const p = team.players.find((x) => x.id === o.playerId);
        if (!p) return null;
        return (
          <div key={o.playerId} className="alert warn">
            <p style={{ margin: '0 0 0.5rem' }}>
              A pro team wants <strong>#{p.number} {p.name}</strong>. Pay {gp(o.cost)} to keep them (+{gp(SEVENS_ADVANCEMENT.proOfferValueIncrease)} value), or let them go.
            </p>
            <div className="row">
              <button className="small primary" disabled={team.treasury < o.cost} onClick={() => act({ type: 'pro_offer', playerId: p.id, keep: true })}>Keep ({gp(o.cost)})</button>
              <button className="small" onClick={() => act({ type: 'pro_offer', playerId: p.id, keep: false })}>Let go</button>
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Official Sevens advancement: one skill per team per game (Primary trio + D3, or random player + Secondary). */
export function SevensPanel({ team, rules, act }: { team: Team; rules: Ruleset; act: Act }) {
  const tokens = team.sevensTokens ?? [];
  const [route, setRoute] = useState<'primary' | 'secondary' | null>(null);
  const [pid, setPid] = useState('');
  const [picks, setPicks] = useState(['', '', '']);
  const [cat, setCat] = useState('');
  if (!tokens.length || rules.progression !== 'sevens') return null;
  const t = tokens[0];
  const roster = getRoster(team.rosterId)!;
  const pos = (p: Player) => roster.positions.find((x) => x.id === p.positionId)!;
  const eligible = t.eligible.map((id) => team.players.find((p) => p.id === id)).filter((p): p is Player => !!p && p.status === 'active');
  const player = team.players.find((p) => p.id === pid);
  const banned = rules.bannedSkills;
  // The Primary route names three skills from one category, so only categories with three left count.
  const trioPool = (p: Player) => {
    const pool = eligibleSkills(team, p, 'primary', { banned });
    return pool.filter((s) => pool.filter((x) => x.category === s.category).length >= 3);
  };
  const primaryPool = player ? trioPool(player) : [];
  const primaryEligible = eligible.filter((p) => trioPool(p).length > 0);
  const firstCat = picks[0] ? primaryPool.find((s) => s.name === picks[0])?.category : undefined;
  const secPlayer = t.secondaryPlayerId ? team.players.find((p) => p.id === t.secondaryPlayerId) : undefined;
  const effectiveRoute = t.secondaryPlayerId ? 'secondary' : route;

  return (
    <section className="panel level-panel">
      <h2><IconLevelUp size={20} /> Sevens advancement {tokens.length > 1 ? `(${tokens.length} waiting)` : ''}</h2>
      <p className="muted">
        After each game one player gains one skill{banned.length ? ` (${banned.join(' and ')} can never be gained)` : ''}. Eligible players played the game and did not end it as a Casualty.
        {rules.proTeamOffers ? ' Afterwards, each player with gained skills may attract a pro-team offer.' : ''}
      </p>
      {!effectiveRoute && (
        <div className="btn-row">
          <button className="primary" onClick={() => setRoute('primary')} disabled={!eligible.length}><IconStar size={16} /> Primary route</button>
          <button onClick={() => setRoute('secondary')} disabled={!eligible.length}><IconDice size={16} /> Secondary route (random player)</button>
          {!eligible.some((p) => trioPool(p).length || eligibleSkills(team, p, 'secondary', { banned }).length) && (
            <>
              <span className="muted">No eligible player can take a skill (all were injured, or are at the limit).</span>
              <button className="small" onClick={() => act({ type: 'sevens_forfeit' })}>Give up this advancement</button>
            </>
          )}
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
            {primaryEligible.map((p) => <option key={p.id} value={p.id}>#{p.number} {p.name} ({pos(p).name}, primary {pos(p).primary.join('')})</option>)}
          </select>
          {primaryEligible.length < eligible.length && (
            <small className="muted">
              Not listed (no Primary skills to name): {eligible.filter((p) => !primaryEligible.includes(p)).map((p) => `#${p.number} ${p.name}`).join(', ')}. They can still be picked by the Secondary route.
            </small>
          )}
          {player && ['Your pick', "Opponent's pick", 'Your second pick'].map((label, i) => (
            <div key={i} className="field" style={{ margin: 0 }}>
              <label>{label}</label>
              <SkillPicker label={label} value={picks[i]}
                options={primaryPool.filter((s) => (i === 0 || s.category === firstCat) && !picks.some((x, j) => j !== i && x === s.name))}
                onChange={(v) => setPicks(picks.map((x, j) => (j === i ? v : i === 0 ? '' : x)))} />
            </div>
          ))}
          <div className="btn-row">
            <button className="primary" disabled={!player || picks.some((x) => !x)}
              onClick={async () => { if (await act({ type: 'sevens_primary', playerId: pid, skills: picks })) { setRoute(null); setPid(''); setPicks(['', '', '']); } }}>
              <IconDice size={16} /> Roll D3
            </button>
            <button onClick={() => setRoute(null)}>Back</button>
          </div>
        </div>
      )}
      {effectiveRoute === 'secondary' && (
        <div className="stack">
          {!secPlayer ? (
            <div className="btn-row">
              <button className="primary" onClick={() => act({ type: 'sevens_secondary_player' })}><IconDice size={16} /> Select random player</button>
              <button onClick={() => setRoute(null)}>Back</button>
            </div>
          ) : !t.secondaryOptions ? (
            <div className="stack">
              <span>Selected: <strong>#{secPlayer.number} {secPlayer.name}</strong>. Choose a Secondary category:</span>
              <div className="row">
                <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ flex: '1 1 180px', width: 'auto' }}>
                  <option value="">—</option>
                  {pos(secPlayer).secondary.map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}
                </select>
                <button className="primary" disabled={!cat} onClick={() => act({ type: 'sevens_secondary_roll', category: cat })}><IconDice size={16} /> Roll twice</button>
              </div>
            </div>
          ) : (
            <div className="stack">
              <span><strong>#{secPlayer.number} {secPlayer.name}</strong>: keep one.</span>
              <div className="btn-row">
                {t.secondaryOptions.map((s) => (
                  <button key={s} className="primary" title={skillInfo(s)?.summary} onClick={() => act({ type: 'sevens_secondary_pick', skill: s })}>{s}</button>
                ))}
              </div>
              <div className="skill-texts">{t.secondaryOptions.map((s) => <SkillText key={s} name={s} />)}</div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function RedraftModal({ team, rules, onClose, act }: { team: Team; rules: Ruleset; onClose: () => void; act: Act }) {
  const roster = getRoster(team.rosterId)!;
  const active = activePlayers(team);
  const [keep, setKeep] = useState<string[]>(active.map((p) => p.id));
  const [rerolls, setRerolls] = useState(Math.min(team.rerolls, rules.maxRerolls));
  const [apothecary, setApo] = useState(team.apothecary);
  const [assistantCoaches, setCoaches] = useState(Math.min(team.assistantCoaches, rules.maxAssistantCoaches));
  const [cheerleaders, setCheer] = useState(Math.min(team.cheerleaders, rules.maxCheerleaders));
  const b = redraftBreakdown(team, rules);
  const budget = b.total;
  const rrCost = rerollDraftCost(team.rosterId, rules);
  const rollsDue = offseasonRollsDue(team, rules);
  const cost =
    active.filter((p) => keep.includes(p.id)).reduce((s, p) => s + rehireCost(team, p, rules), 0) +
    rerolls * rrCost + (apothecary ? rules.apothecaryCost : 0) +
    assistantCoaches * rules.assistantCoachCost + cheerleaders * rules.cheerleaderCost;
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.floor(v) || 0));
  return (
    <Modal title="Re-draft for a new season" onClose={onClose} wide>
      {rollsDue && (
        <div className="alert warn">
          <p style={{ marginTop: 0 }}>
            First, the off-season rolls:{' '}
            {callUpCandidates(team, rules).length > 0 && 'Emergency Call-ups (a D6 for each player who gained a skill: on a 1 they leave for a full-size team). '}
            {rules.injuries === 'core' && 'Rest & Relaxation (a D6 for each Niggling Injury: healed on 4+, +1 with an Apothecary). '}
            The results are saved before you choose who to keep.
          </p>
          <button className="primary" onClick={() => act({ type: 'offseason_rolls' })}><IconDice size={16} /> Make the off-season rolls</button>
        </div>
      )}
      <p className="muted">
        Budget = {gp(b.base)} + treasury {gp(b.treasury)}{b.bonus ? ` + ${gp(b.bonus)} for last season's games (${team.record.w}W ${team.record.d}D ${team.record.l}L)` : ''}
        {b.cap != null ? `, capped at ${gp(b.cap)}` : ''} → <strong>{gp(budget)}</strong>.
        Keeping a player costs their current value plus a {gp(rules.agentFee)} agent's fee for each season they have played.
        Anyone not kept leaves. The season record resets and Miss Next Game is cleared.
      </p>
      <div className="table-wrap">
        <table>
          <tbody>
            {active.map((p) => (
              <tr key={p.id}>
                <td style={{ width: '2rem' }}><input type="checkbox" aria-label={`Keep ${p.name}`} checked={keep.includes(p.id)} onChange={(e) => setKeep(e.target.checked ? [...keep, p.id] : keep.filter((x) => x !== p.id))} /></td>
                <td><div className="pname">#{p.number} {p.name}</div><div className="ppos">{roster.positions.find((x) => x.id === p.positionId)?.name}</div></td>
                <td>{p.advancements.filter((a) => a.kind === 'skill').map((a, i) => <Skill key={i} name={(a as { skill: string }).skill} kind="gained" />)}</td>
                <td className="r money" title={`Value ${gp(playerValue(team, p))} + agent's fee ${gp(rehireCost(team, p, rules) - playerValue(team, p))} (${seasonsPlayed(team, p)} season${seasonsPlayed(team, p) > 1 ? 's' : ''})`}>{gp(rehireCost(team, p, rules))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="form-grid" style={{ marginTop: '0.8rem' }}>
        <div className="field"><label>Re-rolls ({gp(rrCost)} each, max {rules.maxRerolls})</label><input className="num" type="number" min={0} max={rules.maxRerolls} value={rerolls} onChange={(e) => setRerolls(clamp(+e.target.value, rules.maxRerolls))} /></div>
        <div className="field"><label>Asst. coaches ({gp(rules.assistantCoachCost)}, max {rules.maxAssistantCoaches})</label><input className="num" type="number" min={0} max={rules.maxAssistantCoaches} value={assistantCoaches} onChange={(e) => setCoaches(clamp(+e.target.value, rules.maxAssistantCoaches))} /></div>
        <div className="field"><label>Cheerleaders ({gp(rules.cheerleaderCost)}, max {rules.maxCheerleaders})</label><input className="num" type="number" min={0} max={rules.maxCheerleaders} value={cheerleaders} onChange={(e) => setCheer(clamp(+e.target.value, rules.maxCheerleaders))} /></div>
        {roster.apothecary && <label className="check"><input type="checkbox" checked={apothecary} onChange={(e) => setApo(e.target.checked)} /> Apothecary ({gp(rules.apothecaryCost)})</label>}
      </div>
      <div className={`alert ${cost > budget ? 'error' : 'ok'}`}>Cost {gp(cost)} of {gp(budget)} → treasury after re-draft {gp(budget - cost)}</div>
      <button className="primary" disabled={rollsDue || cost > budget || keep.length === 0}
        onClick={async () => { if (confirm('Re-draft this team for a new season?') && await act({ type: 'redraft', keep, rerolls, apothecary, assistantCoaches, cheerleaders })) onClose(); }}>
        Re-draft
      </button>
    </Modal>
  );
}
