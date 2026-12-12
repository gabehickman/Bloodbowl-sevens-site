/**
 * Designing a competition: ready-made formats, the stage list (each stage's type and options),
 * and how games are scored and ties broken. A live check shows how the design plays out for a
 * number of teams and what would stop it working.
 */
import { useState } from 'react';
import {
  DRAW_LABEL, FORMAT_TEMPLATES, MAX_STAGES, SEEDING_LABEL, STAGE_HELP, STAGE_LABEL, STAGE_TYPES,
  cleanStage, describeStage, entrantsPerStage, groupSizes, isElimination, isFreePlay, stage, stageName, usesGroups, validateStages,
  type DrawMode, type Seeding, type SeriesType, type StageConfig, type StageType,
} from '../../shared/stages.ts';
import { POINTS_PRESETS, TIEBREAKERS, TIEBREAKER_LABEL, type CompetitionSettings, type Tiebreaker } from '../../shared/competition.ts';

const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(Number(v) || 0)));

export function TemplatePicker({ onPick, current }: { onPick: (stages: StageConfig[], tiebreakers?: Tiebreaker[]) => void; current: string }) {
  return (
    <div className="template-grid">
      {FORMAT_TEMPLATES.map((t) => (
        <button type="button" key={t.id} className={`card template${current === t.id ? ' selected' : ''}`} aria-pressed={current === t.id}
          onClick={() => onPick(t.stages.map((s, i) => cleanStage(s, i)), t.tiebreakers as Tiebreaker[] | undefined)}>
          <div className="title">{t.name}</div>
          <div className="t-from">{t.from}{t.suits ? ` · ${t.suits}` : ''}</div>
          <div className="t-blurb">{t.blurb}</div>
        </button>
      ))}
    </div>
  );
}

/** The template a stage list matches exactly, if any. */
export function templateOf(stages: StageConfig[]): string {
  const key = JSON.stringify(stages.map((s, i) => cleanStage(s, i)));
  return FORMAT_TEMPLATES.find((t) => JSON.stringify(t.stages.map((s, i) => cleanStage(s, i))) === key)?.id ?? '';
}

export function StageEditor({ stages, onChange, teams, locked }: { stages: StageConfig[]; onChange: (s: StageConfig[]) => void; teams: number; locked: boolean }) {
  const [tryTeams, setTryTeams] = useState(Math.max(teams, 8));
  const set = (i: number, patch: Partial<StageConfig>) => onChange(stages.map((s, j) => (j === i ? cleanStage({ ...s, ...patch }, i) : s)));
  const move = (i: number, d: number) => {
    const next = [...stages];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next.map((s, j) => cleanStage({ ...s, seeding: j === 0 && s.seeding === 'rank' ? 'random' : s.seeding }, j)));
  };
  const remove = (i: number) => onChange(stages.filter((_, j) => j !== i).map((s, j) => cleanStage(s, j)));
  const add = () => onChange([...stages, cleanStage(stage('single_elim', { qualifyPerGroup: 4, seeding: 'rank', playoff: true }), stages.length)]);
  const n = entrantsPerStage(stages, tryTeams);
  const problems = validateStages(stages, tryTeams);

  if (locked) {
    return (
      <ol className="stage-summary">
        {stages.map((s, i) => <li key={i}><b>{stageName(s, i)}.</b> {describeStage(s, i, stages[i - 1]?.groups)}</li>)}
      </ol>
    );
  }
  return (
    <div className="stage-editor">
      {stages.map((s, i) => (
        <div className="card stage-card" key={i}>
          <div className="stage-head">
            <span className="stage-no">{i + 1}</span>
            <input aria-label={`Stage ${i + 1} name`} value={s.name} placeholder={stageName({ ...s, name: '' }, i)} maxLength={60} onChange={(e) => set(i, { name: e.target.value })} />
            <select aria-label={`Stage ${i + 1} type`} value={s.type} onChange={(e) => set(i, { type: e.target.value as StageType })}>
              {STAGE_TYPES.map((t) => <option key={t} value={t}>{STAGE_LABEL[t]}</option>)}
            </select>
            <div className="btn-row">
              <button type="button" className="small ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button type="button" className="small ghost" disabled={i === stages.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button type="button" className="small ghost" disabled={stages.length === 1} onClick={() => remove(i)}>Remove</button>
            </div>
          </div>
          <p className="muted stage-help">{STAGE_HELP[s.type]}</p>
          <div className="form-grid">
            {i > 0 && (
              <div className="field">
                <label>{stages[i - 1].groups > 1 ? 'Go through from each group' : 'Teams that go through'}</label>
                <input className="num" type="number" min={1} max={64} value={s.qualifyPerGroup} onChange={(e) => set(i, { qualifyPerGroup: num(e.target.value, 1, 64) })} />
              </div>
            )}
            {i > 0 && stages[i - 1].groups > 1 && (
              <div className="field">
                <label>…plus best teams in the next place</label>
                <input className="num" type="number" min={0} max={stages[i - 1].groups - 1} value={s.qualifyExtra} onChange={(e) => set(i, { qualifyExtra: num(e.target.value, 0, 32) })} />
              </div>
            )}
            {s.type !== 'open' && (
              <div className="field">
                <label>Seeding</label>
                <select value={s.seeding} onChange={(e) => set(i, { seeding: e.target.value as Seeding })}>
                  {(Object.keys(SEEDING_LABEL) as Seeding[]).filter((k) => i > 0 || k !== 'rank').map((k) => <option key={k} value={k}>{SEEDING_LABEL[k]}</option>)}
                </select>
              </div>
            )}
            {usesGroups(s.type) && (
              <div className="field">
                <label>Groups (pods, pools, divisions)</label>
                <input className="num" type="number" min={1} max={32} value={s.groups} onChange={(e) => set(i, { groups: num(e.target.value, 1, 32) })} />
              </div>
            )}
            {usesGroups(s.type) && s.groups > 1 && (
              <div className="field">
                <label>Fill groups</label>
                <select value={s.groupFill} onChange={(e) => set(i, { groupFill: e.target.value as 'snake' | 'blocks' })}>
                  <option value="snake">Balanced by seed (snake)</option>
                  <option value="blocks">In seed order (top seeds together)</option>
                </select>
              </div>
            )}
            {s.type === 'round_robin' && (
              <div className="field">
                <label>Each pair meets</label>
                <select value={s.legs} onChange={(e) => set(i, { legs: +e.target.value })}>
                  <option value={1}>Once (single round robin)</option>
                  <option value={2}>Twice (double, home and away)</option>
                  <option value={3}>Three times</option>
                  <option value={4}>Four times</option>
                </select>
              </div>
            )}
            {s.type === 'swiss' && (
              <>
                <div className="field"><label>Rounds</label><input className="num" type="number" min={1} max={20} value={s.rounds} onChange={(e) => set(i, { rounds: num(e.target.value, 1, 20) })} /></div>
                <div className="field">
                  <label>A bye is worth</label>
                  <select value={s.byePoints} onChange={(e) => set(i, { byePoints: e.target.value as StageConfig['byePoints'] })}>
                    <option value="win">A win</option><option value="draw">A draw</option><option value="none">Nothing</option>
                  </select>
                </div>
              </>
            )}
            {s.type === 'open' && (
              <>
                <div className="field"><label>Games per pair (0 = any)</label><input className="num" type="number" min={0} max={20} value={s.maxGamesPerPair} onChange={(e) => set(i, { maxGamesPerPair: num(e.target.value, 0, 20) })} /></div>
                <div className="field"><label>Games per team (0 = any)</label><input className="num" type="number" min={0} max={100} value={s.maxGamesPerTeam} onChange={(e) => set(i, { maxGamesPerTeam: num(e.target.value, 0, 100) })} /></div>
                <div className="field"><label>Games to be ranked</label><input className="num" type="number" min={0} max={100} value={s.minGames} onChange={(e) => set(i, { minGames: num(e.target.value, 0, 100) })} /></div>
              </>
            )}
            {isFreePlay(s.type) && (
              <>
                <div className="field"><label>Same opponent, most in a row (0 = any)</label><input className="num" type="number" min={0} max={10} value={s.maxInARow} onChange={(e) => set(i, { maxInARow: num(e.target.value, 0, 10) })} /></div>
                <div className="field"><label>Largest Team Value gap, k (0 = any)</label><input className="num" type="number" min={0} max={5000} step={50} value={s.maxTvGap} onChange={(e) => set(i, { maxTvGap: num(e.target.value, 0, 5000) })} /></div>
              </>
            )}
            {s.type === 'ladder' && (
              <>
                <div className="field"><label>Challenge up to … places above</label><input className="num" type="number" min={1} max={50} value={s.challengeRange} onChange={(e) => set(i, { challengeRange: num(e.target.value, 1, 50) })} /></div>
                <div className="field">
                  <label>A winning challenger</label>
                  <select value={s.ladderMove} onChange={(e) => set(i, { ladderMove: e.target.value as 'leapfrog' | 'swap' })}>
                    <option value="leapfrog">Takes the place; those between move down</option>
                    <option value="swap">Swaps places</option>
                  </select>
                </div>
              </>
            )}
            {s.type === 'single_elim' && (
              <div className="field">
                <label>Draw</label>
                <select value={s.draw} onChange={(e) => set(i, { draw: e.target.value as DrawMode })}>
                  {(['bracket', 'reseed', 'redraw'] as const).map((k) => <option key={k} value={k}>{DRAW_LABEL[k]}</option>)}
                  {s.draw === 'sequential' && <option value="sequential">{DRAW_LABEL.sequential}</option>}
                </select>
              </div>
            )}
            {isElimination(s.type) && (
              <>
                <SeriesField label="Each tie" games={s.games} type={s.seriesType} onChange={(games, seriesType) => set(i, { games, seriesType, ...(s.finalGames === s.games && s.finalSeriesType === s.seriesType ? { finalGames: games, finalSeriesType: seriesType } : {}) })} />
                <SeriesField label="The final" games={s.finalGames} type={s.finalSeriesType} onChange={(finalGames, finalSeriesType) => set(i, { finalGames, finalSeriesType })} />
              </>
            )}
          </div>
          {(isElimination(s.type) || s.type === 'swiss' || isFreePlay(s.type)) && (
            <div className="row">
              {isFreePlay(s.type) && <label className="check"><input type="checkbox" checked={s.declineIsLoss} onChange={(e) => set(i, { declineIsLoss: e.target.checked })} /> <span>Declining a challenge gives the challenger a walkover</span></label>}
              {isElimination(s.type) && <label className="check"><input type="checkbox" checked={s.playoff} onChange={(e) => set(i, { playoff: e.target.checked })} /> <span>Play-off games (play-off prizes apply)</span></label>}
              {s.type === 'single_elim' && <label className="check"><input type="checkbox" checked={s.thirdPlace} onChange={(e) => set(i, { thirdPlace: e.target.checked })} /> <span>Third-place game</span></label>}
              {s.type === 'double_elim' && <label className="check"><input type="checkbox" checked={s.grandFinalReset} onChange={(e) => set(i, { grandFinalReset: e.target.checked })} /> <span>Replay the grand final if the losers' bracket winner wins it</span></label>}
              {(s.type === 'swiss' || (s.seeding === 'random' && (s.type === 'double_elim' || s.draw === 'bracket' || s.draw === 'redraw'))) && <label className="check"><input type="checkbox" checked={s.avoidSameCoach} onChange={(e) => set(i, { avoidSameCoach: e.target.checked })} /> <span>Keep a coach's teams apart where possible</span></label>}
            </div>
          )}
          <p className="stage-desc">{describeStage(s, i, stages[i - 1]?.groups)} <b>{n[i]} teams{usesGroups(s.type) && s.groups > 1 ? ` in groups of ${[...new Set(groupSizes(n[i], s.groups))].join(' or ')}` : ''}.</b></p>
        </div>
      ))}
      <div className="row">
        <button type="button" className="small" disabled={stages.length >= MAX_STAGES} onClick={add}>+ Add a stage</button>
        <label className="row" style={{ margin: 0 }}>
          Check it with <input className="num" type="number" min={2} max={256} value={tryTeams} onChange={(e) => setTryTeams(num(e.target.value, 2, 256))} style={{ width: '5rem' }} aria-label="Teams to check with" /> teams
        </label>
      </div>
      {problems.length > 0 ? (
        <div className="alert error" role="alert">
          With {tryTeams} teams this will not work:
          <ul>{problems.map((p, k) => <li key={k}>{p}</li>)}</ul>
        </div>
      ) : <div className="alert ok">Works with {tryTeams} teams.</div>}
    </div>
  );
}

function SeriesField({ label, games, type, onChange }: { label: string; games: number; type: SeriesType; onChange: (games: number, type: SeriesType) => void }) {
  const options: [number, SeriesType, string][] = [
    [1, 'best_of', 'One game'], [3, 'best_of', 'Best of 3'], [5, 'best_of', 'Best of 5'], [7, 'best_of', 'Best of 7'],
    [2, 'aggregate', 'Two legs, aggregate touchdowns'], [3, 'aggregate', 'Three legs, aggregate'],
  ];
  const key = `${games}:${type}`;
  return (
    <div className="field">
      <label>{label}</label>
      <select value={key} onChange={(e) => { const [g, t] = e.target.value.split(':'); onChange(+g, t as SeriesType); }}>
        {options.map(([g, t, text]) => <option key={`${g}:${t}`} value={`${g}:${t}`}>{text}</option>)}
        {!options.some(([g, t]) => `${g}:${t}` === key) && <option value={key}>{games} games ({type === 'aggregate' ? 'aggregate' : 'best of'})</option>}
      </select>
    </div>
  );
}

/** Points, bonus points, walkovers and tie-breakers. */
export function ScoringEditor({ s, setS }: { s: CompetitionSettings; setS: (s: CompetitionSettings) => void }) {
  const preset = POINTS_PRESETS.findIndex((p) => p.points.win === s.points.win && p.points.draw === s.points.draw && p.points.loss === s.points.loss);
  const pts = (k: 'win' | 'draw' | 'loss', label: string) => (
    <div className="field"><label>{label}</label><input className="num" type="number" min={0} max={99} value={s.points[k]} onChange={(e) => setS({ ...s, points: { ...s.points, [k]: num(e.target.value, 0, 99) } })} /></div>
  );
  const bonus = (k: keyof CompetitionSettings['bonus'], label: string) => (
    <div className="field"><label>{label}</label><input className="num" type="number" min={0} max={20} value={s.bonus[k]} onChange={(e) => setS({ ...s, bonus: { ...s.bonus, [k]: num(e.target.value, 0, 20) } })} /></div>
  );
  const tb = s.tiebreakers;
  const setTb = (list: Tiebreaker[]) => setS({ ...s, tiebreakers: list });
  return (
    <>
      <div className="form-grid">
        <div className="field">
          <label>Points</label>
          <select value={preset} onChange={(e) => { const p = POINTS_PRESETS[+e.target.value]; if (p) setS({ ...s, points: { ...p.points } }); }}>
            {POINTS_PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
            {preset < 0 && <option value={-1}>Custom</option>}
          </select>
        </div>
        {pts('win', 'Win')}{pts('draw', 'Draw')}{pts('loss', 'Loss')}
        <div className="field"><label>Walkover score (TDs)</label><input className="num" type="number" min={0} max={10} value={s.walkoverScore} onChange={(e) => setS({ ...s, walkoverScore: num(e.target.value, 0, 10) })} /></div>
        <div className="field">
          <label>Winnings in play-off games</label>
          <select value={s.playoffWinnings} onChange={(e) => setS({ ...s, playoffWinnings: +e.target.value })}>
            <option value={1}>Normal</option><option value={2}>Doubled (2009 rulebook)</option><option value={3}>Tripled</option>
          </select>
        </div>
      </div>
      <details>
        <summary>Bonus points ({[s.bonus.td && `${s.bonus.td} for ${s.bonus.tdAt}+ TD`, s.bonus.cas && `${s.bonus.cas} for ${s.bonus.casAt}+ CAS`, s.bonus.cleanSheet && 'clean sheet', s.bonus.narrowLoss && 'narrow loss', s.bonus.concede && 'concession penalty'].filter(Boolean).join(', ') || 'none'})</summary>
        <p className="muted">The BB2025 league rules suggest +1 for scoring 3 or more touchdowns, +1 for a clean sheet and +1 for causing 3 or more casualties.</p>
        <div className="form-grid">
          {bonus('tdAt', 'Touchdowns needed')}{bonus('td', 'Points for them')}
          {bonus('casAt', 'Casualties needed')}{bonus('cas', 'Points for them')}
          {bonus('cleanSheet', 'Clean sheet (no TD against)')}{bonus('narrowLoss', 'Losing by one TD')}{bonus('concede', 'Penalty for conceding')}
        </div>
        <label className="check"><input type="checkbox" checked={!s.bonusInPoints} onChange={(e) => setS({ ...s, bonusInPoints: !e.target.checked })} /> <span>Bonus points only break ties (not added to the table)</span></label>
      </details>
      <div className="field" style={{ marginTop: '0.6rem' }}>
        <label>Tie-breakers, in order (after points)</label>
        <ol className="tiebreak-list">
          {tb.map((t, i) => (
            <li key={t}>
              <span>{TIEBREAKER_LABEL[t]}</span>
              <button type="button" className="small ghost" disabled={i === 0} onClick={() => { const n = [...tb]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setTb(n); }} aria-label="Earlier">↑</button>
              <button type="button" className="small ghost" onClick={() => setTb(tb.filter((x) => x !== t))} aria-label="Remove">✕</button>
            </li>
          ))}
        </ol>
        {tb.length < TIEBREAKERS.length && (
          <select value="" onChange={(e) => e.target.value && setTb([...tb, e.target.value as Tiebreaker])} aria-label="Add a tie-breaker" style={{ width: 'auto' }}>
            <option value="">+ add a tie-breaker</option>
            {TIEBREAKERS.filter((t) => !tb.includes(t)).map((t) => <option key={t} value={t}>{TIEBREAKER_LABEL[t]}</option>)}
          </select>
        )}
        <small className="muted">Anything still level after these is settled by seed.</small>
      </div>
    </>
  );
}
