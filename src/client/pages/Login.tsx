import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { useAuth, type Me } from '../main.tsx';
import { HeroArt } from '../art/HeroArt.tsx';

interface Status { coaches: string[]; needsInvite: boolean; firstRun: boolean; leagueName: string; email: boolean }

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
  const [notice, setNotice] = useState('');

  const forgot = async () => {
    setError(''); setNotice('');
    if (!name) return setError('Pick your name first, then press “Forgot your PIN?” again.');
    try {
      const r = await api.post<{ message: string }>('/auth/forgot', { name });
      setNotice(r.message);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    api.get<Status>('/auth/status').then((s) => {
      setStatus(s);
      if (s.firstRun) setMode('register');
    }).catch(() => setError('Could not reach the league server.'));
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
    <>
      <section className="hero" style={{ minHeight: 300 }}>
        <div className="hero-art"><HeroArt /></div>
        <div className="hero-body">
          <div className="kicker">Blood Bowl league manager</div>
          <h1>{status?.leagueName ?? 'Sevens League'}</h1>
          <p>Draft your squad, bring it to the table, then come back to count the gold, the casualties and the glory.</p>
        </div>
      </section>
      <div className="panel" style={{ maxWidth: 460, margin: '0 auto' }}>
        <h2>{mode === 'login' ? 'Coaches’ entrance' : 'Sign a new coach'}</h2>
        <div className="tabs">
          <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')} type="button">Log in</button>
          <button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')} type="button">New coach</button>
        </div>
        {status?.firstRun && mode === 'register' && (
          <div className="alert warn">No coaches yet — the first coach to sign up becomes the league commissioner.</div>
        )}
        <form onSubmit={submit}>
          <label className="field">
            <span>Coach name</span>
            {mode === 'login' && status && status.coaches.length > 0 ? (
              <select value={name} onChange={(e) => setName(e.target.value)} required>
                <option value="">— pick your name —</option>
                {status.coaches.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            ) : (
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} required autoFocus />
            )}
          </label>
          <label className="field">
            <span>PIN (4–8 digits)</span>
            <input className="pin-input" type="password" inputMode="numeric" pattern="\d{4,8}" value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} maxLength={8} required />
          </label>
          {mode === 'register' && (
            <>
              <label className="field">
                <span>Confirm PIN</span>
                <input className="pin-input" type="password" inputMode="numeric" value={pin2}
                  onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} maxLength={8} required />
              </label>
              {status?.needsInvite && (
                <label className="field">
                  <span>League invite code</span>
                  <input value={invite} onChange={(e) => setInvite(e.target.value)} required />
                </label>
              )}
            </>
          )}
          {error && <div className="alert error">{error}</div>}
          {notice && <div className="alert">{notice}</div>}
          <button className="primary" disabled={busy} style={{ width: '100%' }}>
            {mode === 'login' ? 'Enter the stadium' : 'Create coach'}
          </button>
          {mode === 'login' && status && !status.firstRun && (
            <p className="muted small" style={{ textAlign: 'center', marginTop: 10 }}>
              {status.email
                ? <button type="button" className="linklike" onClick={forgot}>Forgot your PIN?</button>
                : 'Forgot your PIN? Ask the commissioner to reset it.'}
            </p>
          )}
        </form>
      </div>
    </>
  );
}

/** Opened from the "Reset your PIN" email. */
export function ResetPinPage() {
  const { setMe } = useAuth();
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (pin !== pin2) return setError('PINs do not match.');
    setBusy(true);
    try {
      const r = await api.post<{ coach: Me }>('/auth/reset', { token, pin });
      window.history.replaceState(null, '', '/');
      setMe(r.coach);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel" style={{ maxWidth: 460, margin: '40px auto' }}>
      <h2>Choose a new PIN</h2>
      {!token ? <div className="alert error">This link is missing its code. Open the link from the email again.</div> : (
        <form onSubmit={submit}>
          <label className="field">
            <span>New PIN (4–8 digits)</span>
            <input className="pin-input" type="password" inputMode="numeric" pattern="\d{4,8}" value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} maxLength={8} required autoFocus />
          </label>
          <label className="field">
            <span>Confirm PIN</span>
            <input className="pin-input" type="password" inputMode="numeric" value={pin2}
              onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} maxLength={8} required />
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="primary" disabled={busy} style={{ width: '100%' }}>Save PIN and log in</button>
        </form>
      )}
      <p className="muted small" style={{ marginTop: 10 }}><a className="back-link" href="/login">Back to the log-in page</a></p>
    </div>
  );
}
