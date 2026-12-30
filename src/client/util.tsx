import type { LeagueSettings } from '../shared/config.ts';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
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
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
      // keep Tab inside the dialog
      if (e.key === 'Tab' && box.current) {
        const items = [...box.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // focus moves into the dialog when it opens, and back to where it was when it closes
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => { before?.focus?.(); };
  }, []);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={box}>
        <header>
          <h2 id={titleId} style={{ margin: 0 }}>{title}</h2>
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
const settingsListeners = new Set<() => void>();
/** Settings changed (e.g. the league name): every page part showing them fetches them again. */
export function invalidateSettings() { settingsCache = null; for (const fn of settingsListeners) fn(); }
export function useLeague(): LeagueSettings | null {
  const [s, setS] = useState<LeagueSettings | null>(null);
  const [gen, setGen] = useState(0);
  useEffect(() => {
    const bump = () => setGen((g) => g + 1);
    settingsListeners.add(bump);
    return () => { settingsListeners.delete(bump); };
  }, []);
  useEffect(() => {
    settingsCache ??= api.get<LeagueSettings>('/settings');
    settingsCache.then(setS).catch(() => { settingsCache = null; });
  }, [gen]);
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
