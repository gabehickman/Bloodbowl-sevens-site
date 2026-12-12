/**
 * Home-brew and mixed rosters: team types a coach designs (from scratch, or by taking positions
 * from several official teams), which the commissioner approves before any team is built from one.
 */
import { ROSTERS, SKILL_CATEGORIES, SKILLS, TRAITS, baseSkillName, getRoster } from './rules.ts';
import type { Position, TeamRoster } from './types.ts';

export const CUSTOM_PREFIX = 'custom-';
export const isCustomRoster = (id: string) => id.startsWith(CUSTOM_PREFIX);
export const MAX_CUSTOM_POSITIONS = 16;

const KNOWN = new Set([...SKILLS.map((s) => s.name), ...TRAITS.map((t) => t.name)].map((n) => baseSkillName(n).toLowerCase()));
const CATEGORIES = new Set(SKILL_CATEGORIES.map((c) => c.code));

const int = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v.map((x) => text(x, len)).filter(Boolean).slice(0, max) : []);

/** A position as sent by the editor, with its fields typed and trimmed (range checks are in `customRosterErrors`). */
function cleanPosition(raw: unknown, index: number, rosterId: string): Position {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const keywords = list(v.keywords, 8, 30);
  const bigGuy = v.bigGuy === true || keywords.includes('Big Guy');
  const origin = typeof v.origin === 'string' && ROSTERS.some((r) => r.id === v.origin) ? v.origin : undefined;
  return {
    id: `${rosterId}--p${index + 1}`,
    name: text(v.name, 40),
    max: int(v.max, 1), cost: int(v.cost, 50_000),
    ma: int(v.ma, 6), st: int(v.st, 3), ag: int(v.ag, 3), pa: v.pa == null || v.pa === 0 ? null : int(v.pa, 4), av: int(v.av, 9),
    skills: list(v.skills, 12, 40),
    primary: list(v.primary, 6, 2), secondary: list(v.secondary, 6, 2),
    keywords: bigGuy && !keywords.includes('Big Guy') ? [...keywords, 'Big Guy'] : keywords,
    bigGuy,
    ...(origin ? { origin } : {}),
  };
}

/** A roster as stored: the editor's fields typed and trimmed, positions numbered within it. */
export function cleanCustomRoster(raw: unknown, id: string): TeamRoster {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const positions = (Array.isArray(v.positions) ? v.positions : []).slice(0, MAX_CUSTOM_POSITIONS).map((p, i) => cleanPosition(p, i, id));
  const bigGuyLimit = v.bigGuyLimit == null || v.bigGuyLimit === '' ? undefined : int(v.bigGuyLimit, 0);
  return {
    id, name: text(v.name, 40), tier: null, sevensTier: null,
    leagues: list(v.leagues, 4, 40).length ? list(v.leagues, 4, 40) : ['Home-brew'],
    specialRules: list(v.specialRules, 8, 60),
    rerollCost: int(v.rerollCost, 60_000),
    apothecary: v.apothecary !== false,
    positions,
    ...(bigGuyLimit != null ? { bigGuyLimit } : {}),
    notes: text(v.notes, 1000),
  };
}

/** Why a roster cannot be submitted (empty = it can). */
export function customRosterErrors(r: TeamRoster): string[] {
  const errors: string[] = [];
  if (!r.name) errors.push('Give the team type a name.');
  else if (ROSTERS.some((o) => o.name.toLowerCase() === r.name.toLowerCase())) errors.push(`"${r.name}" is the name of an official team; choose another.`);
  if (r.rerollCost < 10_000 || r.rerollCost > 200_000 || r.rerollCost % 5_000) errors.push('A team re-roll costs between 10,000 and 200,000, in steps of 5,000.');
  if (r.bigGuyLimit != null && (r.bigGuyLimit < 0 || r.bigGuyLimit > 6)) errors.push('The shared Big Guy limit must be between 0 and 6.');
  if (!r.positions.length) errors.push('Add at least one position.');
  const names = new Set<string>();
  r.positions.forEach((p, i) => {
    const at = p.name ? `${p.name}:` : `Position ${i + 1}:`;
    if (!p.name) errors.push(`${at} give it a name.`);
    else if (names.has(p.name.toLowerCase())) errors.push(`${at} two positions have this name.`);
    names.add(p.name.toLowerCase());
    if (p.max < 1 || p.max > 16) errors.push(`${at} a team may have 1 to 16 of a position.`);
    if (p.cost < 0 || p.cost > 400_000 || p.cost % 5_000) errors.push(`${at} the cost must be 0 to 400,000, in steps of 5,000.`);
    if (p.ma < 1 || p.ma > 9) errors.push(`${at} MA must be 1 to 9.`);
    if (p.st < 1 || p.st > 8) errors.push(`${at} ST must be 1 to 8.`);
    if (p.ag < 1 || p.ag > 6) errors.push(`${at} AG must be 1+ to 6+.`);
    if (p.pa != null && (p.pa < 1 || p.pa > 6)) errors.push(`${at} PA must be 1+ to 6+, or none.`);
    if (p.av < 3 || p.av > 12) errors.push(`${at} AV must be 3+ to 12+.`);
    const unknown = p.skills.filter((s) => !KNOWN.has(baseSkillName(s).toLowerCase()));
    if (unknown.length) errors.push(`${at} unknown skills or traits: ${unknown.join(', ')}.`);
    if (!p.primary.length) errors.push(`${at} choose at least one primary skill category.`);
    const badCat = [...p.primary, ...p.secondary].filter((c) => !CATEGORIES.has(c));
    if (badCat.length) errors.push(`${at} unknown skill categories: ${badCat.join(', ')}.`);
    if (p.primary.some((c) => p.secondary.includes(c))) errors.push(`${at} a category cannot be both primary and secondary.`);
  });
  if (r.positions.length && !r.positions.some((p) => p.keywords?.includes('Lineman'))) errors.push('Mark at least one position as Lineman (the Sevens Veteran and Journeymen are Linemen).');
  if (r.positions.reduce((n, p) => n + p.max, 0) < 11) errors.push('The positions must allow at least 11 players in all, so the team can field a full side or re-draft.');
  return errors;
}

/** The official team types a mixed roster takes positions from. */
export function originsOf(r: TeamRoster): string[] {
  return [...new Set(r.positions.map((p) => p.origin).filter((o): o is string => !!o))].map((o) => getRoster(o)?.name ?? o);
}
