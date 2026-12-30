import { Link } from 'react-router-dom';
import { useAuth } from '../main.tsx';
import { Loading, useApi } from '../util.tsx';
import { HeroArt } from '../art/HeroArt.tsx';
import { IconCalendar, IconHelmet, IconPlus, IconTrophy, IconLevelUp, IconPitch } from '../art/Icons.tsx';
import { Empty, Fixture, TeamCard, type MatchSummary, type TeamSummary } from '../components/Ui.tsx';
import { plural } from '../../shared/stages.ts';

export type { MatchSummary, TeamSummary };

interface CompLite { id: number; name: string; format: string; status: string; rulesetName: string | null; teams: number }

export function Dashboard() {
  const { me } = useAuth();
  const { data, error } = useApi<{ myTeams: TeamSummary[]; myMatches: MatchSummary[]; recent: MatchSummary[]; competitions: CompLite[]; live?: MatchSummary[] }>('/dashboard');
  if (!data) return <Loading error={error} />;
  const levelUps = data.myTeams.reduce((s, t) => s + t.pending, 0);
  const confirmList = data.myMatches.filter((m) => m.status === 'submitted' && (m.waitingFor ? m.waitingFor.coachId === me?.id : m.submittedBy !== me?.id));
  const toConfirm = confirmList.length;
  // reports you entered that wait for the other coach: until then both rosters are locked
  const theirList = data.myMatches.filter((m) => m.status === 'submitted' && !confirmList.includes(m));
  const myLive = data.myMatches.filter((m) => m.online);
  const live = data.live ?? [];
  const levelTeams = data.myTeams.filter((t) => t.pending > 0);
  return (
    <>
      <section className="hero">
        <div className="hero-art"><HeroArt /></div>
        <div className="hero-body row between" style={{ alignItems: 'flex-end' }}>
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <h1>Welcome back, coach {me?.name}</h1>
            <p className="hero-todo">
              {/* each thing waiting on you goes straight to where it is done */}
              {levelUps > 0 && <Link to={levelTeams.length === 1 ? `/teams/${levelTeams[0].id}` : '/teams'}>{levelUps} level-up{levelUps > 1 ? 's' : ''} waiting in your locker room</Link>}
              {toConfirm > 0 && <Link to={`/matches/${confirmList[0].id}`}>{toConfirm} result{toConfirm > 1 ? 's' : ''} need{toConfirm > 1 ? '' : 's'} your confirmation</Link>}
              {theirList.length > 0 && (
                <Link to={`/matches/${theirList[0].id}`} title="Rosters stay locked until it is confirmed">
                  {theirList.length === 1 ? `Your result is waiting for ${theirList[0].waitingFor?.coachName ?? 'your opponent'} to confirm` : `${theirList.length} results are waiting for your opponents to confirm`}
                </Link>
              )}
              {myLive.length > 0 && (
                <Link to={`/matches/${myLive[0].id}/board`}>
                  {myLive[0].online === 'live' ? `Your game ${myLive[0].home?.name} v ${myLive[0].away?.name} is live on the pitch` : `${myLive[0].home?.name} v ${myLive[0].away?.name}: waiting for kick-off on the pitch`}
                  {myLive.length > 1 ? ` (+${myLive.length - 1} more)` : ''}
                </Link>
              )}
              {!levelUps && !toConfirm && !theirList.length && !myLive.length ? 'The crowd is restless. Time to get some blood on the pitch.' : ''}
            </p>
          </div>
          <div className="btn-row">
            <Link className="btn ghost" to="/practice"><IconPitch size={18} /> Practice pitch</Link>
            <Link className="btn primary" to="/teams/new"><IconPlus size={18} /> Draft a team</Link>
          </div>
        </div>
      </section>

      {live.length > 0 && (
        <section className="panel flush live-now">
          <h2><span className="live-pill">Live</span> On the virtual pitch now</h2>
          {live.map((m) => <Fixture key={m.id} m={m} showComp to={`/matches/${m.id}/board`} />)}
        </section>
      )}

      <div className="grid cols-2">
        <section className="panel">
          <h2><IconHelmet size={20} /> My teams {levelUps > 0 && <span className="badge green pulse" title={`${levelUps} level-up${levelUps > 1 ? 's' : ''} to spend`}><IconLevelUp size={14} /> {levelUps}</span>}</h2>
          {data.myTeams.length === 0 ? (
            <Empty icon={<IconHelmet size={48} />} action={<Link className="btn primary" to="/teams/new">Draft your first team</Link>}>
              No teams yet. Every legend starts with seven nobodies and a bag of gold.
            </Empty>
          ) : (
            <div className="stack">{data.myTeams.map((t) => <TeamCard key={t.id} t={t} showCoach={false} />)}</div>
          )}
        </section>
        <section className="panel flush">
          <h2><IconCalendar size={20} /> My fixtures</h2>
          {data.myMatches.length === 0 ? (
            <Empty icon={<IconCalendar size={44} />}>Nothing scheduled. Join a competition, or arrange a friendly from your team page.</Empty>
          ) : data.myMatches.map((m) => <Fixture key={m.id} m={m} showComp />)}
        </section>
      </div>

      <div className="grid cols-2">
        <section className="panel">
          <h2><IconTrophy size={20} /> Competitions</h2>
          {data.competitions.length === 0 ? <Empty>No competitions running yet.</Empty> : (
            <div className="stack">
              {data.competitions.map((c) => (
                <Link key={c.id} to={`/competitions/${c.id}`} className="card">
                  <div className="row between">
                    <span className="title">{c.name}</span>
                    <span className={`badge ${c.status === 'signup' ? 'green' : 'gold'}`}>{c.status === 'signup' ? 'Sign-ups open' : 'In play'}</span>
                  </div>
                  <div className="row" style={{ marginTop: '0.35rem', gap: '0.3rem' }}>
                    <span className="badge">{c.format}</span>
                    <span className="badge">{plural(c.teams, 'team')}</span>
                    {c.rulesetName && <span className="badge dark">{c.rulesetName}</span>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
        <section className="panel flush">
          <h2>Latest results</h2>
          {data.recent.length === 0 ? <Empty>No games played yet.</Empty> : data.recent.map((m) => <Fixture key={m.id} m={m} showComp />)}
        </section>
      </div>
    </>
  );
}
