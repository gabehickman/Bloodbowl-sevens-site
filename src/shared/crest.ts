/**
 * A crest a coach designs for their team: shield shape, heraldic pattern, colours, rim metal and
 * the emblem in the middle. Stored on the team; an uploaded team picture still takes its place.
 */

export const CREST_SHAPES = ['heater', 'round', 'kite', 'iberian', 'banner', 'angular'] as const;
export const CREST_DIVISIONS = [
  'plain', 'pale', 'fess', 'bend', 'bend-sinister', 'quarterly', 'per-saltire', 'chevron', 'chief',
  'cross', 'saltire', 'pall', 'bordure', 'paly', 'barry', 'chequy', 'gyronny',
] as const;
export const CREST_METALS = ['brass', 'iron', 'silver', 'copper'] as const;
/** Emblems that are not a race's: the ball, a few classic heraldic charges, or nothing. */
export const EXTRA_CHARGES = ['ball', 'star', 'crown', 'skull', 'axes', 'bolt', 'none'] as const;

export type CrestShape = (typeof CREST_SHAPES)[number];
export type CrestDivision = (typeof CREST_DIVISIONS)[number];
export type CrestMetal = (typeof CREST_METALS)[number];

export interface CrestDesign {
  shape: CrestShape;
  division: CrestDivision;
  /** main colour of the shield */
  field: string;
  /** colour of the pattern drawn over the field */
  pattern: string;
  metal: CrestMetal;
  /** a race emblem's roster id, or one of EXTRA_CHARGES */
  charge: string;
  chargeColor: string;
  /** emblem size, percent of normal (50–140) */
  chargeSize: number;
  /** emblem nudged up (negative) or down, in shield units (−20 to 20) */
  chargeY: number;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A valid design from untrusted input, or a reason it is not one. */
export function cleanCrest(v: unknown): CrestDesign | string {
  if (!v || typeof v !== 'object') return 'Send a crest design.';
  const c = v as Record<string, unknown>;
  if (!CREST_SHAPES.includes(c.shape as CrestShape)) return `Unknown shield shape. Pick one of: ${CREST_SHAPES.join(', ')}.`;
  if (!CREST_DIVISIONS.includes(c.division as CrestDivision)) return `Unknown pattern. Pick one of: ${CREST_DIVISIONS.join(', ')}.`;
  if (!CREST_METALS.includes(c.metal as CrestMetal)) return `Unknown rim. Pick one of: ${CREST_METALS.join(', ')}.`;
  for (const k of ['field', 'pattern', 'chargeColor'] as const) {
    if (typeof c[k] !== 'string' || !HEX.test(c[k] as string)) return 'Crest colours must be #rrggbb values.';
  }
  if (typeof c.charge !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(c.charge)) return 'Unknown emblem.';
  const size = Number(c.chargeSize);
  const y = Number(c.chargeY ?? 0);
  if (!Number.isFinite(size) || !Number.isFinite(y)) return 'Emblem size and position must be numbers.';
  return {
    shape: c.shape as CrestShape, division: c.division as CrestDivision, metal: c.metal as CrestMetal,
    field: (c.field as string).toLowerCase(), pattern: (c.pattern as string).toLowerCase(), chargeColor: (c.chargeColor as string).toLowerCase(),
    charge: c.charge, chargeSize: Math.round(clamp(size, 50, 140)), chargeY: Math.round(clamp(y, -20, 20)),
  };
}
