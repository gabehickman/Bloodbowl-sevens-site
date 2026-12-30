import { Component, StrictMode, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, ApiError, onSessionLost } from './api.ts';
import '@fontsource/grenze-gotisch/700.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import './art/art.css';
import './styles.css';
import { LoginPage, ResetPinPage } from './pages/Login.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { TeamsPage } from './pages/Teams.tsx';
import { TeamBuilder } from './pages/TeamBuilder.tsx';
import { TeamPage } from './pages/Team.tsx';
import { CrestBuilderPage } from './pages/CrestBuilder.tsx';
import { CompetitionsPage } from './pages/Competitions.tsx';
import { CompetitionPage } from './pages/Competition.tsx';
import { MatchPage } from './pages/Match.tsx';
import { PracticePage } from './pages/Practice.tsx';
import { BoardPage } from './pages/Board.tsx';
import { LiveBar } from './components/LiveBar.tsx';
import { RulesPage } from './pages/Rules.tsx';
import { AdminPage } from './pages/Admin.tsx';
import { HistoryPage } from './pages/History.tsx';
import ArtGallery from './art/ArtGallery.tsx';
import { RulesetsPage, RulesetPage } from './pages/Rulesets.tsx';
import { SpikedBall } from './art/Football.tsx';
import { IconBook, IconCog, IconHelmet, IconPitch, IconScroll, IconStar, IconTrophy } from './art/Icons.tsx';
import { SeriesPage } from './pages/Series.tsx';
import { RosterDesignerPage } from './pages/RosterDesigner.tsx';
import { reloadRosters, reloadTiers, useRostersVersion } from './rosters.ts';
import { TiersPage } from './pages/Tiers.tsx';
import { useLeague } from './util.tsx';

export interface Me { id: number; name: string; is_admin: number }

const AuthCtx = createContext<{ me: Me | null; setMe: (m: Me | null) => void }>({ me: null, setMe: () => {} });
export const useAuth = () => useContext(AuthCtx);

/** After signing in, go back to the page that sent the coach to sign in (only a path on this site). */
function BackFromLogin() {
  const from = (useLocation().state as { from?: unknown } | null)?.from;
  return <Navigate to={typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && from !== '/login' ? from : '/'} replace />;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const loc = useLocation();
  if (!me) return <Navigate to="/login" state={{ from: loc.pathname + loc.search }} replace />;
  return <>{children}</>;
}

function TopBar() {
  const { me, setMe } = useAuth();
  const league = useLeague();
  const logout = async () => {
    // Signed out here whatever the server says: a failed request must not leave the button doing nothing.
    try { await api.post('/auth/logout'); } catch { /* the cookie may already be gone */ }
    setMe(null);
  };
  return (
    <header className="topbar">
      <NavLink to="/" className="brand" aria-label="Home">
        <SpikedBall size={36} />
        <span className="brand-name">{league?.leagueName ?? 'Sevens League'}</span>
      </NavLink>
      {me && (
        <nav className="nav">
          <NavLink to="/" end><IconPitch size={18} />Home</NavLink>
          <NavLink to="/teams"><IconHelmet size={18} />Teams</NavLink>
          <NavLink to="/competitions"><IconTrophy size={18} />Competitions</NavLink>
          <NavLink to="/history"><IconStar size={18} />History</NavLink>
          <NavLink to="/rulesets"><IconScroll size={18} />Rulesets</NavLink>
          <NavLink to="/rules"><IconBook size={18} />Rules</NavLink>
          <NavLink to="/admin"><IconCog size={18} />{me.is_admin ? 'Commissioner' : 'Account'}</NavLink>
        </nav>
      )}
      {me && (
        <div className="who">
          <span className="name">{me.name}</span>
          <button className="small" onClick={logout}>Log out</button>
        </div>
      )}
    </header>
  );
}

function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let done = false;
    const timer = setTimeout(() => { if (!done) setState('offline'); }, 10_000);
    api
      .get<{ coach: Me | null }>('/auth/me')
      .then((r) => { setMe(r.coach); setState('ready'); })
      .catch((e) => {
        // 401/403 just means "not logged in"; anything else means the server is unreachable.
        if (e instanceof ApiError && e.status < 500) { setMe(null); setState('ready'); } else setState('offline');
      })
      .finally(() => { done = true; clearTimeout(timer); });
    return () => { done = true; clearTimeout(timer); };
  }, [attempt]);
  // a session that ends while a page is open (PIN reset by the commissioner, logged out in another tab) goes back to the login screen
  useEffect(() => onSessionLost(() => setMe(null)), []);
  // home-brew team types are needed to show any team built from one
  const [rostersFor, setRostersFor] = useState<number | null>(null);
  useRostersVersion();
  useEffect(() => {
    if (!me) return;
    Promise.all([reloadRosters().catch(() => undefined), reloadTiers().catch(() => undefined)]).finally(() => setRostersFor(me.id));
  }, [me?.id]);
  if (state === 'loading' || (me && rostersFor !== me.id)) return <p className="boot">Loading the league…</p>;
  if (state === 'offline') {
    return (
      <div className="boot">
        <h2>Can't reach the league server</h2>
        <p>The page loaded, but the server behind it (port 3000) didn't answer. If you run it in Docker, check the container's log for errors, then try again.</p>
        <button onClick={() => { setState('loading'); setAttempt((n) => n + 1); }}>Retry</button>
      </div>
    );
  }
  return (
    <AuthCtx.Provider value={{ me, setMe }}>
      <BrowserRouter>
        <TopBar />
        <LiveBar />
        <main>
          <Routes>
            <Route path="/login" element={me ? <BackFromLogin /> : <LoginPage />} />
            <Route path="/reset-pin" element={me ? <Navigate to="/" replace /> : <ResetPinPage />} />
            <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
            <Route path="/teams" element={<RequireAuth><TeamsPage /></RequireAuth>} />
            <Route path="/teams/new" element={<RequireAuth><TeamBuilder /></RequireAuth>} />
            <Route path="/teams/:id" element={<RequireAuth><TeamPage /></RequireAuth>} />
            <Route path="/teams/:id/crest" element={<RequireAuth><CrestBuilderPage /></RequireAuth>} />
            <Route path="/competitions" element={<RequireAuth><CompetitionsPage /></RequireAuth>} />
            <Route path="/competitions/:id" element={<RequireAuth><CompetitionPage /></RequireAuth>} />
            <Route path="/matches/:id" element={<RequireAuth><MatchPage /></RequireAuth>} />
            <Route path="/matches/:id/board" element={<RequireAuth><BoardPage /></RequireAuth>} />
            <Route path="/practice" element={<RequireAuth><PracticePage /></RequireAuth>} />
            <Route path="/practice/:id" element={<RequireAuth><BoardPage key="practice" practice /></RequireAuth>} />
            <Route path="/rosters/new" element={<RequireAuth><RosterDesignerPage /></RequireAuth>} />
            <Route path="/rosters/:id" element={<RequireAuth><RosterDesignerPage key="edit" /></RequireAuth>} />
            <Route path="/tiers" element={<RequireAuth><TiersPage /></RequireAuth>} />
            <Route path="/series/:id" element={<RequireAuth><SeriesPage /></RequireAuth>} />
            <Route path="/history" element={<RequireAuth><HistoryPage /></RequireAuth>} />
            <Route path="/rules" element={<RequireAuth><RulesPage /></RequireAuth>} />
            <Route path="/rules/:tab" element={<RequireAuth><RulesPage /></RequireAuth>} />
            <Route path="/admin" element={<RequireAuth><AdminPage /></RequireAuth>} />
            <Route path="/rulesets" element={<RequireAuth><RulesetsPage /></RequireAuth>} />
            <Route path="/rulesets/:id" element={<RequireAuth><RulesetPage /></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </BrowserRouter>
    </AuthCtx.Provider>
  );
}

/** Shows the error instead of a blank page if a screen crashes. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="boot">
        <h2>Something went wrong on this page</h2>
        <pre className="boot-error">{this.state.error.message}</pre>
        <button onClick={() => { this.setState({ error: null }); location.href = '/'; }}>Back to the home page</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {location.pathname === '/art' ? <ArtGallery /> : <App />}
    </ErrorBoundary>
  </StrictMode>,
);
