import { EmblemLayers } from './Emblems.tsx';
import type { CrestDesign, CrestDivision, CrestMetal, CrestShape } from '../../shared/crest.ts';
import { PAL, cubicAt, luminance, useSvgId, type Pt } from './svgUtil.ts';

/** Default team colours per roster id. */
export const ROSTER_COLORS: Record<string, { primary: string; secondary: string }> = {
  amazon: { primary: '#2f6b4f', secondary: '#b8902e' },
  'black-orc': { primary: '#24211d', secondary: '#7a1c14' },
  bretonnian: { primary: '#2a4f9c', secondary: '#a81c26' },
  'chaos-chosen': { primary: '#6b1010', secondary: '#2b2826' },
  'chaos-dwarf': { primary: '#7a3b12', secondary: '#221f1b' },
  'chaos-renegade': { primary: '#43295a', secondary: '#8e2a1e' },
  'dark-elf': { primary: '#3e1f56', secondary: '#1b1a22' },
  dwarf: { primary: '#1f4f7a', secondary: '#9c7a2e' },
  'elven-union': { primary: '#25708a', secondary: '#c2b48a' },
  gnome: { primary: '#2f5e6e', secondary: '#9b5a1e' },
  goblin: { primary: '#4f7a1f', secondary: '#5e3f22' },
  halfling: { primary: '#5f8a2a', secondary: '#9a5228' },
  'high-elf': { primary: '#1f4f9a', secondary: '#b8902e' },
  human: { primary: '#9a1f1f', secondary: '#2b3f7a' },
  'imperial-nobility': { primary: '#5a1a5e', secondary: '#b08a2a' },
  khorne: { primary: '#8a1010', secondary: '#1a1614' },
  lizardmen: { primary: '#1f6e5c', secondary: '#b8862a' },
  'necromantic-horror': { primary: '#3a3f52', secondary: '#5e1a1a' },
  norse: { primary: '#3f5a6e', secondary: '#8a2a1a' },
  nurgle: { primary: '#5e6e22', secondary: '#6e5a32' },
  ogre: { primary: '#7a4a24', secondary: '#3a4a5e' },
  'old-world-alliance': { primary: '#2a4f8a', secondary: '#8f1414' },
  orc: { primary: '#2f5e1f', secondary: '#1f1a16' },
  'shambling-undead': { primary: '#3e4a3a', secondary: '#2a2420' },
  skaven: { primary: '#5e4f36', secondary: '#3f6a2a' },
  snotling: { primary: '#a0461e', secondary: '#4a6e1e' },
  'tomb-kings': { primary: '#1f4a7a', secondary: '#b0893e' },
  'underworld-denizens': { primary: '#2a2a3a', secondary: '#3a5a26' },
  vampire: { primary: '#5a0c14', secondary: '#141216' },
  'wood-elf': { primary: '#2e5e24', secondary: '#7a5230' },
  slann: { primary: '#1e6e6e', secondary: '#b0903e' },
};

const DEFAULT_COLORS = { primary: PAL.blood, secondary: PAL.iron2 };

type Division = CrestDivision;
type Metal = CrestMetal;

const STYLE: Record<string, [Division, Metal]> = {
  amazon: ['bend', 'brass'],
  'black-orc': ['chevron', 'iron'],
  bretonnian: ['quarterly', 'brass'],
  'chaos-chosen': ['saltire', 'iron'],
  'chaos-dwarf': ['chief', 'iron'],
  'chaos-renegade': ['bend-sinister', 'iron'],
  'dark-elf': ['chevron', 'iron'],
  dwarf: ['quarterly', 'brass'],
  'elven-union': ['pale', 'brass'],
  gnome: ['fess', 'brass'],
  goblin: ['bend', 'iron'],
  halfling: ['chief', 'brass'],
  'high-elf': ['chevron', 'brass'],
  human: ['quarterly', 'brass'],
  'imperial-nobility': ['pale', 'brass'],
  khorne: ['saltire', 'iron'],
  lizardmen: ['chief', 'brass'],
  'necromantic-horror': ['bend-sinister', 'iron'],
  norse: ['pale', 'iron'],
  nurgle: ['fess', 'iron'],
  ogre: ['bend', 'iron'],
  'old-world-alliance': ['quarterly', 'brass'],
  orc: ['pale', 'iron'],
  'shambling-undead': ['chevron', 'iron'],
  skaven: ['bend-sinister', 'iron'],
  snotling: ['fess', 'brass'],
  'tomb-kings': ['chief', 'brass'],
  'underworld-denizens': ['saltire', 'iron'],
  vampire: ['pale', 'iron'],
  'wood-elf': ['bend', 'brass'],
  slann: ['fess', 'brass'],
};

// Shield geometry, on a viewBox of -8 0 116 116. The emblem sits at 50,57.
const CX = 50;
const CY = 57;
const HEATER_OUTER = 'M50 3C64 3 79 6 93 11V52C93 80 74 100 50 113C26 100 7 80 7 52V11C21 6 36 3 50 3Z';
const HEATER_INNER = 'M50 11.5C62 11.5 74 14 85 17.5V52C85 75 70 91.5 50 103.5C30 91.5 15 75 15 52V17.5C26 14 38 11.5 50 11.5Z';
const HEATER_RIVETS: Pt[] = [
  [11, 13.6], [50, 7.2], [89, 13.6], [11, 33], [89, 33], [11, 52], [89, 52], [22, 85.6], [78, 85.6], [50, 108.2],
];
/** Outlines of the other shields, written with absolute M, L, C and Z only (so they can be scaled and sampled). */
const OUTLINES: Record<Exclude<CrestShape, 'heater'>, string> = {
  round: 'M50 4C79.3 4 103 27.7 103 57C103 86.3 79.3 110 50 110C20.7 110 -3 86.3 -3 57C-3 27.7 20.7 4 50 4Z',
  kite: 'M50 2C70 2 86 7 90 20C93 42 76 80 50 114C24 80 7 42 10 20C14 7 30 2 50 2Z',
  iberian: 'M7 6L93 6L93 62C93 90 72 108 50 112C28 108 7 90 7 62Z',
  banner: 'M7 4L93 4L93 112L50 94L7 112Z',
  angular: 'M50 3L93 16L93 64L50 113L7 64L7 16Z',
};

const fmt = (n: number) => String(Math.round(n * 100) / 100);
/** The same outline shrunk (or grown) about the emblem centre. */
export function scalePath(d: string, k: number): string {
  return d.replace(/(-?\d*\.?\d+)\s+(-?\d*\.?\d+)/g, (_, x: string, y: string) => `${fmt(CX + (+x - CX) * k)} ${fmt(CY + (+y - CY) * k)}`);
}

/** `n` points spread evenly along an M/L/C/Z outline, starting at its first point. */
export function samplePath(d: string, n: number): Pt[] {
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+/g) ?? [];
  const poly: Pt[] = [];
  let cur: Pt = [0, 0];
  let start: Pt = [0, 0];
  let cmd = 'M';
  const num = (i: number) => Number(tok[i]);
  for (let i = 0; i < tok.length;) {
    if (/[MLCZ]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'Z') { poly.push(start); cur = start; continue; }
    if (cmd === 'M') { cur = [num(i), num(i + 1)]; start = cur; poly.push(cur); i += 2; continue; }
    if (cmd === 'L') { cur = [num(i), num(i + 1)]; poly.push(cur); i += 2; continue; }
    const p1: Pt = [num(i), num(i + 1)], p2: Pt = [num(i + 2), num(i + 3)], p3: Pt = [num(i + 4), num(i + 5)];
    for (let s = 1; s <= 24; s++) poly.push(cubicAt(s / 24, cur, p1, p2, p3).p);
    cur = p3;
    i += 6;
  }
  const len = [0];
  for (let i = 1; i < poly.length; i++) len.push(len[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
  const total = len[len.length - 1];
  const out: Pt[] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const at = (total * k) / n;
    while (j < len.length - 1 && len[j] < at) j++;
    const t = (at - len[j - 1]) / (len[j] - len[j - 1] || 1);
    out.push([poly[j - 1][0] + (poly[j][0] - poly[j - 1][0]) * t, poly[j - 1][1] + (poly[j][1] - poly[j - 1][1]) * t]);
  }
  return out;
}

const GEOMETRY = new Map<CrestShape, { outer: string; inner: string; rivets: Pt[] }>();
function geometry(shape: CrestShape) {
  let g = GEOMETRY.get(shape);
  if (!g) {
    if (shape === 'heater') g = { outer: HEATER_OUTER, inner: HEATER_INNER, rivets: HEATER_RIVETS };
    else {
      const outer = OUTLINES[shape] ?? OUTLINES.round;
      g = { outer, inner: scalePath(outer, 0.85), rivets: samplePath(scalePath(outer, 0.925), shape === 'round' ? 12 : 10) };
    }
    GEOMETRY.set(shape, g);
  }
  return g;
}

const stripes = (n: number, vertical: boolean) => {
  let shape = '';
  let lines = '';
  const w = (vertical ? 100 : 116) / n;
  for (let i = 1; i < n; i++) {
    const a = +(i * w).toFixed(2);
    lines += vertical ? `M${a} 0V120` : `M-10 ${a}H110`;
    if (i % 2 === 1) {
      const b = +((i + 1) * w).toFixed(2);
      shape += vertical ? `M${a} -4H${b}V120H${a}Z` : `M-10 ${a}H110V${b}H-10Z`;
    }
  }
  return { shape, lines };
};

/** Pattern-colour shapes over the field colour, plus the dividing lines. */
function division(div: Division): { shape: string; lines: string } {
  switch (div) {
    case 'plain':
      return { shape: '', lines: '' };
    case 'pale':
      return { shape: 'M50 0H110V120H50Z', lines: 'M50 0V120' };
    case 'quarterly':
      return { shape: 'M50 0H110V56H50ZM-10 56H50V120H-10Z', lines: 'M50 0V120M0 56H100' };
    case 'bend':
      return { shape: 'M0 10L100 110V120H0Z', lines: 'M0 10L100 110' };
    case 'bend-sinister':
      return { shape: 'M100 10L0 110V120H100Z', lines: 'M100 10L0 110' };
    case 'fess':
      return { shape: 'M-10 58H110V120H-10Z', lines: 'M-10 58H110' };
    case 'chevron':
      return { shape: 'M-10 81.5L50 36L110 81.5V103.5L50 58L-10 103.5Z', lines: 'M-10 81.5L50 36L110 81.5M-10 103.5L50 58L110 103.5' };
    case 'chief':
      return { shape: 'M-10 0H110V34H-10Z', lines: 'M-10 34H110' };
    case 'saltire':
      return {
        shape: 'M0 0H14L50 44L86 0H100V12L60 56L100 100V120H86L50 70L14 120H0V100L40 56L0 12Z',
        lines: 'M14 0L50 44L86 0M100 12L60 56L100 100M86 120L50 70L14 120M0 100L40 56L0 12',
      };
    case 'per-saltire':
      return { shape: 'M-10 -6L50 57L110 -6ZM-10 120L50 57L110 120Z', lines: 'M-10 -6L110 120M110 -6L-10 120' };
    case 'cross':
      return { shape: 'M40 -4H60V45H110V65H60V120H40V65H-10V45H40Z', lines: 'M40 -4V45H-10M60 -4V45H110M40 120V65H-10M60 120V65H110' };
    case 'pall':
      return { shape: 'M-4 -4H12L50 40L88 -4H104V10L60 58V120H40V58L-4 10Z', lines: 'M12 -4L50 40L88 -4M104 10L60 58V120M40 120V58L-4 10' };
    case 'paly':
      return stripes(6, true);
    case 'barry':
      return stripes(7, false);
    case 'chequy': {
      let shape = '';
      const s = 100 / 6;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 6; c++) if ((r + c) % 2) shape += `M${+(c * s).toFixed(2)} ${+(r * s).toFixed(2)}h${+s.toFixed(2)}v${+s.toFixed(2)}h-${+s.toFixed(2)}Z`;
      return { shape, lines: '' };
    }
    case 'gyronny':
      return {
        shape: 'M50 57L50 -10L120 -10ZM50 57L120 57L120 130ZM50 57L50 130L-20 130ZM50 57L-20 57L-20 -10Z',
        lines: 'M50 -10V130M-20 57H120M-20 -14L120 128M120 -14L-20 128',
      };
    case 'bordure':
      return { shape: '', lines: '' }; // drawn from the shield outline instead
  }
}

const RIMS: Record<Metal, { rim: string[]; rivet: string }> = {
  brass: { rim: ['#f7dc8c', '#d2a446', '#8a6220', '#3e2a0a'], rivet: '#c99a3e' },
  iron: { rim: ['#b9b2a4', '#6f685d', '#3a342d', '#15120f'], rivet: PAL.gold },
  silver: { rim: ['#ffffff', '#d3d7da', '#878d93', '#2a2e32'], rivet: '#c9ced3' },
  copper: { rim: ['#ffd3ae', '#c8743e', '#7a3a18', '#2e1206'], rivet: '#d08a54' },
};

/** Emblem colour that stands out on the given field and pattern colours. */
export function autoChargeColor(field: string, pattern: string): string {
  const lp = luminance(field);
  const ls = luminance(pattern);
  const light = Math.max(lp, ls) > 0.55 || (lp + ls) / 2 > 0.45;
  return light ? PAL.iron2 : PAL.parchment;
}

/** The crest a team gets without designing one: its race's pattern and emblem in the team colours. */
export function defaultCrest(rosterId: string, primary?: string, secondary?: string): CrestDesign {
  const defaults = ROSTER_COLORS[rosterId] ?? DEFAULT_COLORS;
  const field = primary || defaults.primary;
  const pattern = secondary || defaults.secondary;
  const [div, metal] = STYLE[rosterId] ?? (['pale', 'brass'] as [Division, Metal]);
  return { shape: 'heater', division: div, field, pattern, metal, charge: rosterId, chargeColor: autoChargeColor(field, pattern), chargeSize: 100, chargeY: 0 };
}

export interface CrestProps {
  rosterId: string;
  primary?: string;
  secondary?: string;
  /** a designed crest; when given it replaces the race's standard one */
  design?: CrestDesign | null;
  size?: number;
  title?: string;
  className?: string;
}

/**
 * Team crest: a shield with a riveted metal rim, the field in a heraldic pattern, and an emblem in the centre.
 * Without a design it is the race's standard crest in the team colours. Square box of `size` px; reads well from 24px up.
 */
export function Crest({ rosterId, primary, secondary, design, size = 64, title, className }: CrestProps) {
  const id = useSvgId('crest');
  const d = design ?? defaultCrest(rosterId, primary, secondary);
  const { outer, inner, rivets } = geometry(d.shape);
  const { shape, lines } = division(d.division);
  const small = size < 44;
  const tiny = size < 30;
  const { rim, rivet } = RIMS[d.metal] ?? RIMS.brass;
  const shrink = `translate(${CX} ${CY}) scale(0.8) translate(-${CX} -${CY})`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="-8 0 116 116"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`${id}-rim`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor={rim[0]} />
          <stop offset="0.35" stopColor={rim[1]} />
          <stop offset="0.75" stopColor={rim[2]} />
          <stop offset="1" stopColor={rim[3]} />
        </linearGradient>
        <radialGradient id={`${id}-shade`} cx="0.36" cy="0.26" r="0.85">
          <stop offset="0" stopColor="#fff" stopOpacity={0.26} />
          <stop offset="0.45" stopColor="#fff" stopOpacity={0} />
          <stop offset="0.8" stopColor="#000" stopOpacity={0.25} />
          <stop offset="1" stopColor="#000" stopOpacity={0.55} />
        </radialGradient>
        <radialGradient id={`${id}-rivet`} cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#fff5cf" />
          <stop offset="0.35" stopColor={rivet} />
          <stop offset="1" stopColor="#3e2a0a" />
        </radialGradient>
        <pattern id={`${id}-weave`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0H4" stroke="#fff" strokeOpacity={0.05} strokeWidth={1.2} />
        </pattern>
        <clipPath id={`${id}-field`}>
          <path d={inner} />
        </clipPath>
      </defs>

      {/* drop shadow */}
      <path d={outer} fill={PAL.ink} opacity={0.45} transform="translate(1.5 3)" />
      {/* metal rim */}
      <path d={outer} fill={`url(#${id}-rim)`} stroke={PAL.ink} strokeWidth={tiny ? 5 : 3.2} strokeLinejoin="round" />
      {!tiny && <path d={outer} fill="none" stroke="#fff6d8" strokeOpacity={0.45} strokeWidth={1.2} transform={`translate(${CX} ${CY}) scale(0.965) translate(-${CX} -${CY})`} />}

      {/* field */}
      <g clipPath={`url(#${id}-field)`}>
        <rect x={-10} y={-4} width={120} height={124} fill={d.division === 'bordure' ? d.pattern : d.field} />
        {d.division === 'bordure' && <path d={inner} transform={shrink} fill={d.field} stroke={PAL.ink} strokeOpacity={0.55} strokeWidth={1.4 / 0.8} />}
        {shape && <path d={shape} fill={d.pattern} />}
        {lines && <path d={lines} fill="none" stroke={PAL.ink} strokeOpacity={0.55} strokeWidth={1.4} />}
        {!small && <rect x={-10} y={-4} width={120} height={124} fill={`url(#${id}-weave)`} />}
        <rect x={-10} y={-4} width={120} height={124} fill={`url(#${id}-shade)`} />
        <g transform={`translate(${CX} ${CY + d.chargeY}) scale(${(0.97 * d.chargeSize) / 100}) translate(-32 -32)`}>
          <EmblemLayers rosterId={d.charge} color={d.chargeColor} id={id} sw={small ? 3.4 : 2.4} shadow={!tiny} />
        </g>
        {/* inner bevel shadow */}
        <path d={inner} fill="none" stroke={PAL.ink} strokeOpacity={0.6} strokeWidth={7} />
      </g>
      <path d={inner} fill="none" stroke={PAL.ink} strokeWidth={tiny ? 3 : 2} strokeLinejoin="round" />

      {!small &&
        rivets.map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x + 0.4} cy={y + 0.8} r={2.7} fill={PAL.ink} opacity={0.55} />
            <circle cx={x} cy={y} r={2.5} fill={`url(#${id}-rivet)`} stroke={PAL.ink} strokeWidth={0.8} />
          </g>
        ))}
    </svg>
  );
}

/** Just the race emblem (no shield), on a 64x64 grid. Unknown ids give a spiked football. */
export function Emblem({ rosterId, size = 48, color = PAL.parchment, className, title }: { rosterId: string; size?: number; color?: string; className?: string; title?: string }) {
  const id = useSvgId('emblem');
  return (
    <svg
      width={size}
      height={size}
      viewBox="-2 -2 68 68"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <EmblemLayers rosterId={rosterId} color={color} id={id} sw={size < 40 ? 3.2 : 2.4} />
    </svg>
  );
}

/** All roster ids with an emblem, in alphabetical order. */
export const ROSTER_IDS = Object.keys(ROSTER_COLORS).sort();
