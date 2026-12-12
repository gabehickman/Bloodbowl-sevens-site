import rosterData from './data/rosters.json' with { type: 'json' };
import skillData from './data/skills.json' with { type: 'json' };
import type { Position, SkillDef, TeamRoster } from './types.ts';

export const ROSTERS: TeamRoster[] = (rosterData as unknown as { teams: TeamRoster[] }).teams
  .slice()
  .sort((a, b) => a.name.localeCompare(b.name));

export const SKILL_CATEGORIES: { code: string; name: string }[] = skillData.categories;
export const SKILLS: SkillDef[] = skillData.skills as SkillDef[];
export const TRAITS: { name: string; summary: string }[] = skillData.traits;
export const CASUALTY_TABLE = skillData.casualtyTable;
export const LASTING_INJURY_TABLE = skillData.lastingInjuryTable;

const rosterById = new Map(ROSTERS.map((r) => [r.id, r]));
/** Home-brew and mixed rosters the commissioner approved (ids start with "custom-"), loaded by the server and the client. */
const customById = new Map<string, TeamRoster>();
export function setCustomRosters(list: TeamRoster[]) {
  customById.clear();
  for (const r of list) customById.set(r.id, r);
}
/** Every team type a team can be built from: the official rosters, then the approved home-brew ones. */
export const allRosters = (): TeamRoster[] => [...ROSTERS, ...[...customById.values()].sort((a, b) => a.name.localeCompare(b.name))];
export const getRoster = (id: string) => rosterById.get(id) ?? customById.get(id);

export function getPosition(rosterId: string, positionId: string): Position | undefined {
  return getRoster(rosterId)?.positions.find((p) => p.id === positionId);
}

/** "Mighty Blow (+1)" -> "Mighty Blow"; "Loner (4+)" -> "Loner" */
export const baseSkillName = (s: string) => s.replace(/\s*\(.*\)\s*$/, '').trim();

const skillIndex = new Map<string, { name: string; summary: string; category?: string; elite?: boolean; trait?: boolean }>();
for (const s of SKILLS) skillIndex.set(baseSkillName(s.name).toLowerCase(), s);
for (const t of TRAITS) skillIndex.set(baseSkillName(t.name).toLowerCase(), { ...t, trait: true });

export function skillInfo(name: string) {
  return skillIndex.get(baseSkillName(name).toLowerCase());
}

export const categoryName = (code: string) => SKILL_CATEGORIES.find((c) => c.code === code)?.name ?? code;
export const skillsInCategory = (code: string) => SKILLS.filter((s) => s.category === code);
