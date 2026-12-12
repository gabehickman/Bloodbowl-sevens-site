/** Home-brew team types: fetched after login and put where the rules engine looks rosters up. */
import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { setCustomRosters } from '../shared/rules.ts';
import type { TeamRoster } from '../shared/types.ts';

export type CustomRoster = TeamRoster & { custom: NonNullable<TeamRoster['custom']>; inUse: boolean };

const listeners = new Set<() => void>();

/** Fetches the home-brew team types this coach can see; the approved ones become buildable. */
export async function reloadRosters(): Promise<CustomRoster[]> {
  const list = await api.get<CustomRoster[]>('/custom-rosters');
  setCustomRosters(list.filter((r) => r.custom.status === 'approved'));
  for (const f of listeners) f();
  return list;
}

/** Re-renders a component whenever the home-brew team types are reloaded. */
export function useRostersVersion() {
  const [v, setV] = useState(0);
  useEffect(() => {
    const f = () => setV((x) => x + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  return v;
}
