import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { categoryName, skillInfo } from '../../shared/rules.ts';

export interface SkillOption { name: string; category: string; elite?: boolean }

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** A skill's rule text, as the rules reference gives it, with its category. */
export function SkillText({ name, className = '' }: { name: string; className?: string }) {
  const info = skillInfo(name);
  if (!info) return null;
  const kind = info.category ? `${categoryName(info.category)}${info.elite ? ' · elite' : ''}` : info.trait ? 'Trait' : '';
  return (
    <div className={`skill-text ${className}`.trim()}>
      <b>{name}</b>{kind && <span className="st-kind"> · {kind}</span>}
      <div>{info.summary}</div>
    </div>
  );
}

/**
 * Picks a skill from a list grouped by category. Unlike a plain drop-down, the skill under the mouse (or the one
 * reached with the arrow keys) shows its rule text inside the list, so coaches can read what a skill does before
 * taking it. Typing filters the list; Enter takes the highlighted skill, Escape closes it.
 */
export function SkillPicker({ options, value, onChange, label = 'Skill', placeholder = '— choose a skill —' }: {
  options: SkillOption[]; value: string; onChange: (skill: string) => void; label?: string; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.name.toLowerCase().includes(q) || categoryName(o.category).toLowerCase().includes(q)) : options;
  }, [options, query]);
  const cats = [...new Set(list.map((o) => o.category))];
  const ordered = cats.flatMap((c) => list.filter((o) => o.category === c));
  const has = (n: string | null) => !!n && ordered.some((o) => o.name === n);
  const shown = has(active) ? active : has(value) ? value : ordered[0]?.name ?? null;
  const optId = (n: string) => `${id}-${slug(n)}`;

  // a click anywhere else closes the list
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  // keep the highlighted skill in view while moving with the keys
  useEffect(() => {
    if (open && shown) document.getElementById(optId(shown))?.scrollIntoView({ block: 'nearest' });
  }, [open, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { setOpen(false); setQuery(''); setActive(null); trigger.current?.focus(); };
  const pick = (n: string) => { onChange(n); close(); };
  const step = (d: number) => {
    const i = ordered.findIndex((o) => o.name === shown);
    const next = ordered[Math.max(0, Math.min(ordered.length - 1, i + d))];
    if (next) setActive(next.name);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Home' && !query) { e.preventDefault(); setActive(ordered[0]?.name ?? null); }
    else if (e.key === 'End' && !query) { e.preventDefault(); setActive(ordered[ordered.length - 1]?.name ?? null); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown) pick(shown); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };

  return (
    <div className="skill-picker" ref={root}>
      <button ref={trigger} type="button" className={`sp-trigger${value ? ' chosen' : ''}`} aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${label}: ${value || 'none chosen'}`} disabled={!options.length}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen(true); } }}>
        <span className="sp-value">{value || (options.length ? placeholder : 'No skills to choose from')}</span>
        <span aria-hidden="true" className="sp-caret">▾</span>
      </button>
      {open && (
        <div className="sp-pop">
          <input autoFocus className="sp-search" placeholder="Type to search" value={query} onChange={(e) => { setQuery(e.target.value); setActive(null); }}
            onKeyDown={onKey} role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-list`}
            aria-activedescendant={shown ? optId(shown) : undefined} aria-label={`Search ${label.toLowerCase()}s`} />
          <div id={`${id}-list`} role="listbox" className="sp-list" aria-label={label}>
            {cats.map((c) => (
              <div key={c} role="group" aria-label={categoryName(c)}>
                <div className="sp-cat" aria-hidden="true">{categoryName(c)}</div>
                {list.filter((o) => o.category === c).map((o) => (
                  <div key={o.name} id={optId(o.name)} role="option" aria-selected={o.name === value}
                    className={`sp-opt${o.name === shown ? ' active' : ''}${o.name === value ? ' chosen' : ''}`}
                    onMouseEnter={() => setActive(o.name)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o.name)}>
                    <span>{o.name}</span>{o.elite && <span className="sp-elite">elite</span>}
                  </div>
                ))}
              </div>
            ))}
            {!ordered.length && <div className="sp-none muted">No skill matches “{query}”.</div>}
          </div>
          {shown && <SkillText name={shown} className="sp-preview" />}
        </div>
      )}
      {!open && value && <SkillText name={value} className="sp-chosen" />}
    </div>
  );
}
