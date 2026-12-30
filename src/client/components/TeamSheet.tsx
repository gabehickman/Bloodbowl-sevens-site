import { getRoster } from '../../shared/rules.ts';
import { activePlayers, compareNumbers, nextAdvancementAt, playerProfile, type TeamValue } from '../../shared/engine.ts';
import type { Ruleset } from '../../shared/ruleset.ts';
import type { Team } from '../../shared/types.ts';
import { gp } from '../util.tsx';

/**
 * A one-page team sheet to take to the table: only shown when printing (the page's Print button).
 * Every active player with characteristics, skills, injuries, SPP and value, the team's staff and gold,
 * and blank boxes to tally touchdowns and casualties during the game.
 */
export function TeamSheet({ team, value, rules, coach, ruleset }: { team: Team; value: TeamValue; rules: Ruleset; coach: string; ruleset: string }) {
  const roster = getRoster(team.rosterId);
  const sppMode = rules.progression === 'spp';
  const players = activePlayers(team).sort((a, b) => compareNumbers(a.number, b.number));
  const posName = (pid: string) => roster?.positions.find((x) => x.id === pid)?.name ?? pid;
  const blank = Math.max(0, rules.maxPlayers - players.length);
  return (
    <section className="team-sheet" aria-label="Printable team sheet">
      <header className="ts-head">
        <div>
          <h1>{team.name}</h1>
          <p>{roster?.name ?? team.rosterId} · Coach {coach} · {ruleset}</p>
        </div>
        <div className="ts-tv">
          <b>TV {gp(value.tv)}</b>
          {value.ctv !== value.tv && <span>Current {gp(value.ctv)}</span>}
        </div>
      </header>
      <table className="ts-players">
        <thead>
          <tr>
            <th>#</th><th>Name</th><th>Position</th><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills and traits</th><th>Injuries</th>
            {sppMode && <th>SPP</th>}<th>Value</th><th>TD</th><th>CAS</th><th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => {
            const prof = playerProfile(team, p);
            const next = sppMode ? nextAdvancementAt(p, rules) : null;
            return (
              <tr key={p.id} className={p.missNextGame ? 'ts-out' : ''}>
                <td>{p.number}</td>
                <td>{p.name}{p.id === team.veteranId ? ' (Veteran)' : ''}{p.journeyman ? ' (Journeyman)' : ''}</td>
                <td>{posName(p.positionId)}</td>
                <td>{prof.ma}</td><td>{prof.st}</td><td>{prof.ag}+</td><td>{prof.pa == null ? '–' : `${prof.pa}+`}</td><td>{prof.av}+</td>
                <td>{prof.skills.map((s) => s.name).join(', ')}</td>
                <td>{[...prof.injuries, ...(p.tempRetired ? ['Temporarily Retired'] : p.missNextGame ? ['Misses next game'] : [])].join(', ')}</td>
                {sppMode && <td>{prof.sppAvailable}{next != null ? `/${next}` : ''}</td>}
                <td>{gp(prof.value)}</td>
                <td className="ts-box" /><td className="ts-box" /><td className="ts-box" />
              </tr>
            );
          })}
          {Array.from({ length: blank }, (_, i) => (
            <tr key={`blank${i}`} className="ts-blank">
              {Array.from({ length: sppMode ? 15 : 14 }, (__, j) => <td key={j} />)}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ts-foot">
        <div><span>Re-rolls</span><b>{team.rerolls}</b><small>{gp(roster?.rerollCost ?? 0)} each</small></div>
        <div><span>Apothecary</span><b>{roster?.apothecary ? (team.apothecary ? 'Yes' : 'No') : 'n/a'}</b></div>
        <div><span>Assistant coaches</span><b>{team.assistantCoaches}</b></div>
        <div><span>Cheerleaders</span><b>{team.cheerleaders}</b></div>
        <div><span>Dedicated fans</span><b>{team.dedicatedFans}</b></div>
        <div><span>Treasury</span><b>{gp(team.treasury)}</b></div>
        <div><span>Record</span><b>{team.record.w}–{team.record.d}–{team.record.l}</b></div>
      </div>
      <p className="ts-note">Printed {new Date().toLocaleDateString()} · players marked in grey miss the next game.</p>
    </section>
  );
}
