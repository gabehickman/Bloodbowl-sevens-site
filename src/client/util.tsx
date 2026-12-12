import type { LeagueSettings } from '../shared/config.ts';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from './api.ts';

export const gp = (n: number) => (n >= 1000 ? `${Math.round(n / 1000).toLocaleString()}k` : `${n}`);

export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    if (!url) return;
    setLoading(true);
    api
      .get<T>(url)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [url]);
  useEffect(reload, [reload]);
  return { data, error, loading, reload, setData };
}

export function Loading({ error }: { error?: string }) {
  if (error) return <div className="alert error">{error}</div>;
  return <p className="muted">Loading…</p>;
}

export function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog">
        <header>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="small" onClick={onClose} aria-label="Close">✕</button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function Errors({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <div className="alert error">
      <ul>{list.map((e, i) => <li key={i}>{e}</li>)}</ul>
    </div>
  );
}

export const roll = (sides: number) => 1 + Math.floor(Math.random() * sides);
export const rollDice = (n: number, sides: number) => Array.from({ length: n }, () => roll(sides));

export function fmtDate(s?: string | null) {
  if (!s) return '';
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// ---- league settings (fetched once, shared)
let settingsCache: Promise<LeagueSettings> | null = null;
export function invalidateSettings() { settingsCache = null; }
export function useLeague(): LeagueSettings | null {
  const [s, setS] = useState<LeagueSettings | null>(null);
  useEffect(() => {
    settingsCache ??= api.get<LeagueSettings>('/settings');
    settingsCache.then(setS).catch(() => { settingsCache = null; });
  }, []);
  return s;
}

// ---- rulesets (fetched once per page load, refreshed after edits)
import type { Ruleset } from '../shared/ruleset.ts';
export type RulesetInfo = Ruleset & { archived: boolean; usage: { teams: number; competitions: number }; check?: { errors: string[]; warnings: string[] } };
let rulesetCache: Promise<RulesetInfo[]> | null = null;
export function invalidateRulesets() { rulesetCache = null; }
export function useRulesets(): RulesetInfo[] | null {
  const [s, setS] = useState<RulesetInfo[] | null>(null);
  useEffect(() => {
    rulesetCache ??= api.get<RulesetInfo[]>('/rulesets');
    rulesetCache.then(setS).catch(() => { rulesetCache = null; });
  }, []);
  return s;
}
