import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loading, fmtDate, useApi } from '../util.tsx';
import { Empty, PageHeader, TeamCrest, type MatchSide } from '../components/Ui.tsx';
import { IconBall, IconFlag, IconScroll, IconShield, IconSkull, IconStar, IconSwords, IconTrophy, IconUsers } from '../art/Icons.tsx';
import type { CareerStats } from '../../shared/types.ts';

interface Rec { played: number; won: number; drawn: number; lost: number; tdFor: number; tdAgainst: number; casFor: number; casAgainst: number; titles: number }
interface PlayerRow { teamId: number; teamName: string; playerId: string; name: string; number: number; status: string; td: number; cas: number; kills: number; cmp: number; int: number; mvp: number; games: number; spp: number }
interface Game { id: number; home: MatchSide | null; away: MatchSide | null; score: [number, number]; cas: [number, number]; playedAt: string | null }
interface History {
  champions: { id: number; name: string; format: string; rulesetName: string; champion: MatchSide | null; finishedOn: string | null }[];
  teams: (MatchSide & Rec & { status: string })[];
  coaches: (Rec & { coachId: number; coachName: string; teams: number })[];
  players: Record<'td' | 'cas' | 'kills' | 'spp' | 'mvp' | 'cmp' | 'games', PlayerRow[]>;
  games: Record<'biggestWin' | 'mostTouchdowns' | 'mostCasualties', Game[]>;
  fallen: { teamId: number; teamName: string; playerId: string; name: string; number: number; position: string; career: CareerStats; matchId: number | null; opponent: string | null; diedOn: string | null }[];
  totals: { matches: number; touchdowns: number; casualties: number; deaths: number };
}

const pct = (r: Rec) => (r.played ? `${Math.round(((r.won + r.drawn / 2) / r.played) * 100)}%` : '—');
const diff = (n: number) => `${n > 0 ? '+' : ''}${n}`;

export function HistoryPage() {
  const { data, error } = useApi<History>('/history');
  if (!data) return <Loading error={error} />;
  const t = data.totals;
  return (
    <>
      <PageHeader kicker="The league's story so far" title="Hall of Fame"
        sub={<>
          <span className="badge">{t.matches} games played</span>
          <span className="badge">{t.touchdowns} touchdowns</span>
          <span className="badge">{t.casualties} casualties</span>
          <span className="badge red">{t.deaths} fallen</span>
        </>} />

      <section className="panel">
        <h2><IconTrophy size={20} /> Champions</h2>
        {data.champions.length === 0 ? <Empty icon={<IconTrophy size={44} />}>No competition has finished yet. Champions are listed here once the commissioner finishes one.</Empty> : (
          <div className="champions">
            {data.champions.map((c) => (
              <div className="card champ-card" key={c.id}>
                {c.champion
                  ? <TeamCrest rosterId={c.champion.rosterId} colors={c.champion.colors} image={c.champion.image} crest={c.champion.crest} size={46} />
                  : <IconTrophy size={40} />}
                <div style={{ minWidth: 0 }}>
                  <Link to={`/competitions/${c.id}`} className="kicker">{c.name}</Link>
                  {c.champion
                    ? <div><Link to={`/teams/${c.champion.id}`} className="pname">{c.champion.name}</Link> <small className="muted">coach {c.champion.coachName}</small></div>
                    : <div className="muted">No champion (finished early)</div>}
                  <small className="muted">{c.rulesetName}{c.finishedOn ? ` · ${fmtDate(c.finishedOn)}` : ''}</small>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid cols-2">
        <section className="panel flush">
          <h2 style={{ padding: '0 1rem' }}><IconUsers size={20} /> Coaches</h2>
          <RecordTable rows={data.coaches.map((c) => ({ key: `c${c.coachId}`, label: <b>{c.coachName}</b>, sub: `${c.teams} team${c.teams > 1 ? 's' : ''}`, r: c }))} />
        </section>
        <section className="panel flush">
          <h2 style={{ padding: '0 1rem' }}><IconShield size={20} /> Teams</h2>
          <RecordTable rows={data.teams.map((tm) => ({
            key: `t${tm.id}`,
            label: <Link to={`/teams/${tm.id}`} className="pname">{tm.name}</Link>,
            sub: `${tm.coachName}${tm.status === 'retired' ? ' · retired' : ''}`, r: tm,
          }))} />
        </section>
      </div>

      <section className="panel">
        <h2><IconStar size={20} /> Career leaders</h2>
        <div className="grid cols-3">
          <Leaders title="Touchdowns" icon={<IconBall size={16} />} list={data.players.td} k="td" />
          <Leaders title="Casualties" icon={<IconSkull size={16} />} list={data.players.cas} k="cas" />
          <Leaders title="Kills" icon={<IconSkull size={16} />} list={data.players.kills} k="kills" />
          <Leaders title="Star Player Points" icon={<IconStar size={16} />} list={data.players.spp} k="spp" />
          <Leaders title="MVP awards" icon={<IconTrophy size={16} />} list={data.players.mvp} k="mvp" />
          <Leaders title="Completions" icon={<IconScroll size={16} />} list={data.players.cmp} k="cmp" />
          <Leaders title="Most games" icon={<IconFlag size={16} />} list={data.players.games} k="games" />
        </div>
      </section>

      <section className="panel">
        <h2><IconSwords size={20} /> Record games</h2>
        <div className="grid cols-3">
          <Games title="Biggest wins" list={data.games.biggestWin} />
          <Games title="Most touchdowns" list={data.games.mostTouchdowns} />
          <Games title="Bloodiest games" list={data.games.mostCasualties} cas />
        </div>
      </section>

      <section className="panel">
        <h2><IconSkull size={20} /> The fallen</h2>
        {data.fallen.length === 0 ? <Empty icon={<IconSkull size={44} />}>No player has died yet. Nuffle is patient.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Player</th><th>Team</th><th className="c">Games</th><th className="c">TD</th><th className="c">CAS</th><th className="c">MVP</th><th>Fell</th></tr></thead>
              <tbody>
                {data.fallen.map((f) => (
                  <tr key={`${f.teamId}:${f.playerId}`}>
                    <td><b>#{f.number} {f.name}</b><br /><small className="muted">{f.position}</small></td>
                    <td><Link to={`/teams/${f.teamId}`}>{f.teamName}</Link></td>
                    <td className="c">{f.career.games}</td><td className="c">{f.career.td}</td><td className="c">{f.career.cas}</td><td className="c">{f.career.mvp}</td>
                    <td>{f.matchId ? <Link to={`/matches/${f.matchId}`}>vs {f.opponent}</Link> : <span className="muted">—</span>}{f.diedOn ? <><br /><small className="muted">{fmtDate(f.diedOn)}</small></> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function RecordTable({ rows }: { rows: { key: string; label: ReactNode; sub: string; r: Rec }[] }) {
  if (!rows.length) return <div style={{ padding: '0 1rem 1rem' }}><Empty>No games played yet.</Empty></div>;
  return (
    <div className="table-wrap">
      <table className="standings">
        <thead><tr><th>Name</th><th className="c" title="Titles">🏆</th><th className="c">P</th><th className="c">W</th><th className="c">D</th><th className="c">L</th><th className="c" title="Wins + half the draws">Win%</th><th className="c">TD±</th><th className="c">CAS±</th></tr></thead>
        <tbody>
          {rows.map(({ key, label, sub, r }) => (
            <tr key={key}>
              <td style={{ minWidth: 140 }}>{label}<div className="ppos">{sub}</div></td>
              <td className="c">{r.titles || ''}</td>
              <td className="c">{r.played}</td><td className="c">{r.won}</td><td className="c">{r.drawn}</td><td className="c">{r.lost}</td>
              <td className="c">{pct(r)}</td><td className="c">{diff(r.tdFor - r.tdAgainst)}</td><td className="c">{diff(r.casFor - r.casAgainst)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Leaders({ title, icon, list, k }: { title: string; icon: ReactNode; list: PlayerRow[]; k: keyof PlayerRow }) {
  return (
    <div className="card">
      <div className="section-mini">{icon} {title}</div>
      {list.length === 0 ? <p className="muted" style={{ margin: 0 }}>No one yet.</p> : (
        <ol className="leader-list">
          {list.map((l, i) => (
            <li key={`${l.teamId}:${l.playerId}`}>
              <span className="rank">{i + 1}</span>
              <Link to={`/teams/${l.teamId}`} className="who-l">
                <b>{l.name}{l.status === 'dead' ? ' †' : ''}</b>
                <small className="muted">#{l.number} · {l.teamName}{l.status === 'retired' ? ' · retired' : ''}</small>
              </Link>
              <span className="val">{l[k]}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Games({ title, list, cas }: { title: string; list: Game[]; cas?: boolean }) {
  return (
    <div className="card">
      <div className="section-mini">{title}</div>
      {list.length === 0 ? <p className="muted" style={{ margin: 0 }}>None yet.</p> : (
        <ol className="leader-list">
          {list.map((g, i) => (
            <li key={g.id}>
              <span className="rank">{i + 1}</span>
              <Link to={`/matches/${g.id}`} className="who-l">
                <b>{g.home?.name} {g.score[0]}–{g.score[1]} {g.away?.name}</b>
                <small className="muted">{cas ? `CAS ${g.cas[0]}–${g.cas[1]}` : ''}{g.playedAt ? `${cas ? ' · ' : ''}${fmtDate(g.playedAt)}` : ''}</small>
              </Link>
              <span className="val">{cas ? g.cas[0] + g.cas[1] : title.startsWith('Biggest') ? Math.abs(g.score[0] - g.score[1]) : g.score[0] + g.score[1]}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
