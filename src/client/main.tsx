import { StrictMode, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api.ts';
import './styles.css';
import { LoginPage } from './pages/Login.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { TeamsPage } from './pages/Teams.tsx';
import { TeamBuilder } from './pages/TeamBuilder.tsx';
import { TeamPage } from './pages/Team.tsx';
import { CompetitionsPage } from './pages/Competitions.tsx';
import { CompetitionPage } from './pages/Competition.tsx';
import { MatchPage } from './pages/Match.tsx';
import { RulesPage } from './pages/Rules.tsx';
import { AdminPage } from './pages/Admin.tsx';

export interface Me { id: number; name: string; is_admin: number }

const AuthCtx = createContext<{ me: Me | null; setMe: (m: Me | null) => void }>({ me: null, setMe: () => {} });
export const useAuth = () => useContext(AuthCtx);

function RequireAuth({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const loc = useLocation();
  if (!me) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  return <>{children}</>;
}

function TopBar() {
  const { me, setMe } = useAuth();
  const logout = async () => {
    await api.post('/auth/logout');
    setMe(null);
  };
  return (
    <header className="topbar">
      <NavLink to="/" className="brand">
        <img src="/favicon.svg" alt="" /> Sevens League
      </NavLink>
      {me && (
        <nav className="nav">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/teams">Teams</NavLink>
          <NavLink to="/competitions">Competitions</NavLink>
          <NavLink to="/rules">Rules</NavLink>
          <NavLink to="/admin">{me.is_admin ? 'Commissioner' : 'Account'}</NavLink>
        </nav>
      )}
      {me && (
        <div className="who">
          <span className="muted">{me.name}</span>
          <button className="small" onClick={logout}>Log out</button>
        </div>
      )}
    </header>
  );
}

function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api
      .get<{ coach: Me | null }>('/auth/me')
      .then((r) => setMe(r.coach))
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, []);
  if (loading) return null;
  return (
    <AuthCtx.Provider value={{ me, setMe }}>
      <BrowserRouter>
        <TopBar />
        <main>
          <Routes>
            <Route path="/login" element={me ? <Navigate to="/" replace /> : <LoginPage />} />
            <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
            <Route path="/teams" element={<RequireAuth><TeamsPage /></RequireAuth>} />
            <Route path="/teams/new" element={<RequireAuth><TeamBuilder /></RequireAuth>} />
            <Route path="/teams/:id" element={<RequireAuth><TeamPage /></RequireAuth>} />
            <Route path="/competitions" element={<RequireAuth><CompetitionsPage /></RequireAuth>} />
            <Route path="/competitions/:id" element={<RequireAuth><CompetitionPage /></RequireAuth>} />
            <Route path="/matches/:id" element={<RequireAuth><MatchPage /></RequireAuth>} />
            <Route path="/rules" element={<RequireAuth><RulesPage /></RequireAuth>} />
            <Route path="/rules/:tab" element={<RequireAuth><RulesPage /></RequireAuth>} />
            <Route path="/admin" element={<RequireAuth><AdminPage /></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </BrowserRouter>
    </AuthCtx.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
