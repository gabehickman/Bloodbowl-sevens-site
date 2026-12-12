import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { gp, useRulesets } from '../util.tsx';
import { PageHeader, TeamCrest } from '../components/Ui.tsx';
import { rulesetSummary } from '../../shared/ruleset.ts';
import { ROSTERS, SKILL_CATEGORIES, SKILLS, TRAITS, CASUALTY_TABLE, categoryName } from '../../shared/rules.ts';
import {
  ADVANCEMENT_COSTS, CHARACTERISTIC_TABLE, EXPENSIVE_MISTAKES, LASTING_INJURIES, SPP_AWARDS, VALUE_INCREASE,
} from '../../shared/config.ts';
import { FAQ, RULES_UPDATED, SEVENS_RULES, SOURCES, type Confidence } from '../../shared/reference.ts';
import { isLinemanType } from '../../shared/engine.ts';
import { tierName, tierOf } from '../../shared/tiers.ts';
import { PositionStats, StatHeader, Skills, cats } from '../components/Bits.tsx';
import rosterData from '../../shared/data/rosters.json';

const TABS = [
  ['sevens', 'Sevens rules'],
  ['teams', 'Team rosters'],
  ['skills', 'Skills & traits'],
  ['advancement', 'Advancement & injuries'],
  ['faq', 'FAQ & errata'],
  ['sources', 'Sources'],
] as const;

const confBadge = (c?: Confidence) =>
  c ? <span className={`badge ${c === 'high' ? 'green' : c === 'medium' ? 'blue' : 'red'}`} title="How sure we are about this summary">{c}</span> : null;

export function RulesPage() {
  const { tab = 'sevens' } = useParams();
  const nav = useNavigate();
  return (
    <>
      <PageHeader
        kicker="The rulebook"
        title="Rules reference"
        sub={<>Blood Bowl Sevens for BB2025 (Spike! Journal 22) with FAQs and errata up to the 9 December 2026 update. Summaries are paraphrased, so check your rulebook when in doubt. Last reviewed {RULES_UPDATED}.</>}
      />
      <div className="tabs">
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => nav(`/rules/${k}`)}>{label}</button>)}
      </div>
      {tab === 'sevens' && <SevensTab />}
      {tab === 'teams' && <TeamsTab />}
      {tab === 'skills' && <SkillsTab />}
      {tab === 'advancement' && <AdvancementTab />}
      {tab === 'faq' && <FaqTab />}
      {tab === 'sources' && <SourcesTab />}
    </>
  );
}

function SevensTab() {
  const rulesets = useRulesets();
  const live = (rulesets ?? []).filter((r) => !r.archived);
  return (
    <>
      {live.length > 0 && (
        <section className="panel dark">
          <h2>Rulesets in this league</h2>
          <p className="muted" style={{ marginTop: 0 }}>Every team and competition runs under one of these. Where a ruleset differs from the Sevens text below, the ruleset wins.</p>
          <ul className="ruleset-mini">
            {live.map((r) => (
              <li key={r.id}>
                <Link to={`/rulesets/${r.id}`}><strong>{r.name}</strong></Link>
                <span className="muted">{rulesetSummary(r).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {SEVENS_RULES.map((sec) => (
        <section className="panel" key={sec.id}>
          <h2>{sec.title}</h2>
          {sec.items.map((it, i) => (
            <div key={i} style={{ padding: '0.45rem 0', borderBottom: '1px solid var(--line)' }}>
              <div className="row between"><strong>{it.title}</strong><span>{confBadge(it.confidence)}</span></div>
              <div>{it.text}</div>
              {it.source && <small>Source: {it.source}</small>}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function TeamsTab() {
  const [rid, setRid] = useState(ROSTERS[0]?.id ?? '');
  const r = ROSTERS.find((x) => x.id === rid);
  return (
    <>
      <div className="row" style={{ marginBottom: '1rem' }}>
        <select value={rid} onChange={(e) => setRid(e.target.value)} style={{ maxWidth: 300 }}>
          {ROSTERS.map((x) => <option key={x.id} value={x.id}>{x.name}{tierOf('sevens', x.id) != null ? ` (Sevens: ${tierName('sevens', tierOf('sevens', x.id))})` : ''}</option>)}
        </select>
      </div>
      {r && (
        <section className="panel">
          <h2><TeamCrest rosterId={r.id} size={30} /> {r.name}</h2>
          <div className="row">
            {tierOf('sevens', r.id) != null ? <Link to="/tiers" className="badge gold">Sevens: {tierName('sevens', tierOf('sevens', r.id))}</Link> : null}
            {tierOf('elevens', r.id) != null ? <Link to="/tiers" className="badge">Elevens: {tierName('elevens', tierOf('elevens', r.id))}</Link> : null}
            {r.leagues.map((l) => <span key={l} className="badge blue">{l}</span>)}
            {r.specialRules.map((l) => <span key={l} className="badge">{l}</span>)}
            <span className="badge">{r.apothecary ? 'Apothecary allowed' : 'No apothecary'}</span>
            <span className="badge">Re-rolls {gp(r.rerollCost)} (standard roster price)</span>
            {r.bigGuyLimit != null && <span className="badge red">Max {r.bigGuyLimit} Big Guy{r.bigGuyLimit > 1 ? 's' : ''}</span>}
          </div>
          {r.notes && <p className="muted">{r.notes}</p>}
          <div className="table-wrap">
            <table>
              <thead><tr><th>Qty</th><th>Position</th><th className="c">Cost</th><th><StatHeader /></th><th>Skills & traits</th><th className="c">Primary</th><th className="c">Secondary</th></tr></thead>
              <tbody>
                {r.positions.map((p) => (
                  <tr key={p.id}>
                    <td>0–{p.max}</td>
                    <td>
                      {p.name}
                      {!isLinemanType(p) ? <><br /><small>non-Lineman (counts toward the Sevens cap)</small></> : null}
                      {p.note && <><br /><small className="muted">{p.note}</small></>}
                    </td>
                    <td className="c money">{gp(p.cost)}</td>
                    <td><PositionStats p={p} /></td>
                    <td><Skills list={p.skills} /></td>
                    <td className="c">{cats(p.primary) || '—'}</td>
                    <td className="c">{cats(p.secondary) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function SkillsTab() {
  const [q, setQ] = useState('');
  const match = (s: { name: string; summary: string }) => !q || `${s.name} ${s.summary}`.toLowerCase().includes(q.toLowerCase());
  return (
    <>
      <input placeholder="Search skills…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320, marginBottom: '1rem' }} />
      <div className="grid cols-2">
        {SKILL_CATEGORIES.map((c) => (
          <section className="panel" key={c.code}>
            <h2>{c.name} <small className="muted">({c.code})</small></h2>
            {SKILLS.filter((s) => s.category === c.code && match(s)).map((s) => (
              <div key={s.name} style={{ marginBottom: '0.45rem' }}>
                <strong>{s.name}</strong>{s.elite && <span className="badge gold" title="Elite skill: +10k value">elite</span>} — {s.summary}
              </div>
            ))}
          </section>
        ))}
        <section className="panel">
          <h2>Traits</h2>
          {TRAITS.filter(match).map((s) => <div key={s.name} style={{ marginBottom: '0.45rem' }}><strong>{s.name}</strong> — {s.summary}</div>)}
        </section>
      </div>
    </>
  );
}

function AdvancementTab() {
  return (
    <div className="grid cols-2">
      <section className="panel">
        <h2>SPP awards (SPP mode)</h2>
        <div className="table-wrap"><table><tbody>
          <tr><td>Touchdown</td><td className="r">{SPP_AWARDS.td}</td></tr>
          <tr><td>Casualty (from a Block)</td><td className="r">{SPP_AWARDS.cas}</td></tr>
          <tr><td>Interception</td><td className="r">{SPP_AWARDS.int}</td></tr>
          <tr><td>Completion</td><td className="r">{SPP_AWARDS.cmp}</td></tr>
          <tr><td>Throw Team-mate (landed)</td><td className="r">{SPP_AWARDS.ttm}</td></tr>
          <tr><td>MVP (one per team)</td><td className="r">{SPP_AWARDS.mvp}</td></tr>
        </tbody></table></div>
      </section>
      <section className="panel">
        <h2>Advancement costs (SPP)</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Level</th><th className="c">Random Primary</th><th className="c">Chosen Primary</th><th className="c">Chosen Secondary</th><th className="c">Characteristic</th></tr></thead>
          <tbody>
            {ADVANCEMENT_COSTS.map((r, i) => (
              <tr key={i}><td>{i + 1}. {r.title}</td><td className="c">{r.randomPrimary}</td><td className="c">{r.chosenPrimary}</td><td className="c">{r.chosenSecondary}</td><td className="c">{r.characteristic}</td></tr>
            ))}
          </tbody>
        </table></div>
        <p className="muted">Max 6 advancements; each characteristic can be raised at most twice.</p>
      </section>
      <section className="panel">
        <h2>Value increases (SPP mode)</h2>
        <div className="table-wrap"><table><tbody>
          <tr><td>Primary skill</td><td className="r">+{gp(VALUE_INCREASE.primary)}</td></tr>
          <tr><td>Secondary skill</td><td className="r">+{gp(VALUE_INCREASE.secondary)}</td></tr>
          <tr><td>Elite skill surcharge ({VALUE_INCREASE.eliteSkills.join(', ')})</td><td className="r">+{gp(VALUE_INCREASE.eliteSurcharge)}</td></tr>
          {Object.entries(VALUE_INCREASE.stat).map(([k, v]) => <tr key={k}><td>+1 {k}</td><td className="r">+{gp(v)}</td></tr>)}
        </tbody></table></div>
      </section>
      <section className="panel">
        <h2>Characteristic improvement (D8)</h2>
        <div className="table-wrap"><table><tbody>
          {Object.entries(CHARACTERISTIC_TABLE).map(([roll, opts]) => <tr key={roll}><td className="c">{roll}</td><td>{opts.length === 5 ? 'Any characteristic' : opts.map((o) => `+1 ${o}`).join(' or ')}</td></tr>)}
        </tbody></table></div>
        <p className="muted">Instead of a characteristic you may take a chosen Primary or Secondary skill (the SPP are still spent).</p>
      </section>
      <section className="panel">
        <h2>Casualty table (core, SPP mode — D16)</h2>
        <div className="table-wrap"><table><tbody>{CASUALTY_TABLE.map((r) => <tr key={r.roll}><td className="c">{r.roll}</td><td><strong>{r.result}</strong> — {r.effect}</td></tr>)}</tbody></table></div>
        <h3>Lasting injuries (D6)</h3>
        <div className="table-wrap"><table><tbody>{LASTING_INJURIES.map((l) => <tr key={l.code}><td>{l.label}</td></tr>)}</tbody></table></div>
        <p className="muted">Sevens mode uses only Badly Hurt / Seriously Hurt (miss next game) / Dead.</p>
      </section>
      <section className="panel">
        <h2>Expensive Mistakes (D6)</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Treasury</th>{[1, 2, 3, 4, 5, 6].map((d) => <th key={d} className="c">{d}</th>)}</tr></thead>
          <tbody>
            {EXPENSIVE_MISTAKES.map((r, i) => (
              <tr key={r.from}>
                <td>{gp(r.from)}{EXPENSIVE_MISTAKES[i + 1] ? `–${gp(EXPENSIVE_MISTAKES[i + 1].from - 5000)}` : '+'}</td>
                {r.results.map((x, j) => <td key={j} className="c"><small>{x.replace(' Incident', '').replace('Crisis Averted', '—')}</small></td>)}
              </tr>
            ))}
          </tbody>
        </table></div>
        <p className="muted">Minor: lose D3×10k · Major: lose half (rounded down to 5k) · Catastrophe: keep only 2D6×10k. Table taken from the core rules (unverified for BB2025 Sevens).</p>
      </section>
    </div>
  );
}

function FaqTab() {
  return (
    <section className="panel">
      <h2>FAQ & errata</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Date</th><th>Question</th><th>Answer</th><th>Source</th></tr></thead>
        <tbody>
          {FAQ.map((f, i) => (
            <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{f.date}</td><td><strong>{f.q}</strong></td><td>{f.a}</td><td><small>{f.source}</small></td></tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

function SourcesTab() {
  const data = rosterData as unknown as { uncertain: string[] };
  return (
    <>
      <section className="panel">
        <h2>Sources</h2>
        <ul>{SOURCES.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></li>)}</ul>
        <p className="muted">
          Category codes: {SKILL_CATEGORIES.map((c) => `${c.code} = ${categoryName(c.code)}`).join(', ')}.
        </p>
      </section>
      <section className="panel">
        <h2>Known uncertainties in the roster data</h2>
        <p className="muted">Things our research could not confirm against the printed rules. The commissioner can fix any value in <code>src/shared/data/rosters.json</code>.</p>
        <ul>{data.uncertain.map((u, i) => <li key={i}>{u}</li>)}</ul>
      </section>
    </>
  );
}
