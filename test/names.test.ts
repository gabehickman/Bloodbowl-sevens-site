import { describe, expect, it } from 'vitest';
import { ROSTERS } from '../src/shared/rules.ts';
import { nameStyle, randomPlayerName, randomTeamName } from '../src/shared/names.ts';

/** Deterministic dice: walks through 0, 0.1, ... 0.9 so every list position is reached. */
const seq = () => { let i = 0; return () => (i++ % 10) / 10 + 0.05; };

describe('random names', () => {
  it('every team type and position has its own naming style', () => {
    for (const r of ROSTERS) for (const p of r.positions) expect(nameStyle(r.id, p.name), `${r.id} / ${p.name}`).toBeDefined();
  });

  it('picks race-appropriate styles for mixed rosters', () => {
    expect(nameStyle('orc', 'Goblin Lineman')).toBe('goblin');
    expect(nameStyle('orc', 'Orc Blitzer')).toBe('orc');
    expect(nameStyle('human', 'Ogre')).toBe('ogre');
    expect(nameStyle('human', 'Halfling Hopeful')).toBe('halfling');
    expect(nameStyle('skaven', 'Gutter Runner')).toBe('rat');
    expect(nameStyle('not-a-team')).toBeUndefined();
  });

  it('makes names that fit on the roster (player ≤ 40, team ≤ 48 characters)', () => {
    for (const r of ROSTERS) {
      const rng = seq();
      for (const p of r.positions) {
        for (let i = 0; i < 10; i++) {
          const n = randomPlayerName(r.id, p.name, rng);
          expect(n.trim()).toBe(n);
          expect(n.length).toBeGreaterThan(2);
          expect(n.length).toBeLessThanOrEqual(40);
        }
      }
      for (let i = 0; i < 10; i++) {
        const t = randomTeamName(r.id, rng);
        expect(t.length).toBeGreaterThan(3);
        expect(t.length).toBeLessThanOrEqual(48);
      }
    }
    expect(randomPlayerName('not-a-team')).toMatch(/\w+ \w+/); // falls back to human names
  });

  it('varies the names', () => {
    const names = new Set(Array.from({ length: 50 }, () => randomPlayerName('dwarf', 'Blitzer')));
    expect(names.size).toBeGreaterThan(20);
  });
});
