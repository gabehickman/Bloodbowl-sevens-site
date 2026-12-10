import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { useAuth, type Me } from '../main.tsx';

interface Status { coaches: string[]; needsInvite: boolean; firstRun: boolean }

export function LoginPage() {
  const { setMe } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Status>('/auth/status').then((s) => {
      setStatus(s);
      if (s.firstRun) setMode('register');
    });
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'register' && pin !== pin2) return setError('PINs do not match.');
    setBusy(true);
    try {
      const r = await api.post<{ coach: Me }>(`/auth/${mode}`, { name, pin, invite });
      setMe(r.coach);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 420, margin: '0 auto' }}>
      <div className="hero">
        <h1>Sevens League</h1>
        <p className="muted">Rosters, results and glory for our Blood Bowl Sevens table.</p>
      </div>
      <div className="panel">
        <div className="tabs">
          <button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')} type="button">Log in</button>
          <button className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')} type="button">New coach</button>
        </div>
        {status?.firstRun && mode === 'register' && (
          <div className="alert warn">No coaches yet — the first coach to sign up becomes the league commissioner.</div>
        )}
        <form onSubmit={submit}>
          <div className="field">
            <label>Coach name</label>
            {mode === 'login' && status && status.coaches.length > 0 ? (
              <select value={name} onChange={(e) => setName(e.target.value)} required>
                <option value="">— pick your name —</option>
                {status.coaches.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            ) : (
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} required autoFocus />
            )}
          </div>
          <div className="field">
            <label>PIN (4–8 digits)</label>
            <input className="pin-input" type="password" inputMode="numeric" pattern="\d{4,8}" value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} maxLength={8} required />
          </div>
          {mode === 'register' && (
            <>
              <div className="field">
                <label>Confirm PIN</label>
                <input className="pin-input" type="password" inputMode="numeric" value={pin2}
                  onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} maxLength={8} required />
              </div>
              {status?.needsInvite && (
                <div className="field">
                  <label>League invite code</label>
                  <input value={invite} onChange={(e) => setInvite(e.target.value)} required />
                </div>
              )}
            </>
          )}
          {error && <div className="alert error">{error}</div>}
          <button className="primary" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
            {mode === 'login' ? 'Enter the stadium' : 'Create coach'}
          </button>
        </form>
      </div>
    </div>
  );
}
