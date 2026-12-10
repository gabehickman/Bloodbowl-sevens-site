import { EmblemLayers } from './Emblems.tsx';
import { PAL, luminance, useSvgId } from './svgUtil.ts';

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

type Division = 'pale' | 'quarterly' | 'bend' | 'bend-sinister' | 'fess' | 'chevron' | 'chief' | 'saltire';
type Metal = 'brass' | 'iron';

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

// Shield geometry (viewBox -8 0 116 116 -> square).
const OUTER = 'M50 3C64 3 79 6 93 11V52C93 80 74 100 50 113C26 100 7 80 7 52V11C21 6 36 3 50 3Z';
const INNER = 'M50 11.5C62 11.5 74 14 85 17.5V52C85 75 70 91.5 50 103.5C30 91.5 15 75 15 52V17.5C26 14 38 11.5 50 11.5Z';
const RIVETS: Array<[number, number]> = [
  [11, 13.6], [50, 7.2], [89, 13.6], [11, 33], [89, 33], [11, 52], [89, 52], [22, 85.6], [78, 85.6], [50, 108.2],
];

/** Secondary-colour shapes over a primary field, plus the dividing lines. */
function division(div: Division): { shape: string; lines: string } {
  switch (div) {
    case 'pale':
      return { shape: 'M50 0H110V120H50Z', lines: 'M50 0V120' };
    case 'quarterly':
      return { shape: 'M50 0H110V56H50ZM-10 56H50V120H-10Z', lines: 'M50 0V120M0 56H100' };
    case 'bend':
      return { shape: 'M0 10L100 110V120H0Z', lines: 'M0 10L100 110' };
    case 'bend-sinister':
      return { shape: 'M100 10L0 110V120H100Z', lines: 'M100 10L0 110' };
    case 'fess':
      return { shape: 'M0 58H100V120H0Z', lines: 'M0 58H100' };
    case 'chevron':
      return { shape: 'M0 74L50 36L100 74V96L50 58L0 96Z', lines: 'M0 74L50 36L100 74M0 96L50 58L100 96' };
    case 'chief':
      return { shape: 'M0 0H100V34H0Z', lines: 'M0 34H100' };
    case 'saltire':
      return {
        shape: 'M0 0H14L50 44L86 0H100V12L60 56L100 100V120H86L50 70L14 120H0V100L40 56L0 12Z',
        lines: 'M14 0L50 44L86 0M100 12L60 56L100 100M86 120L50 70L14 120M0 100L40 56L0 12',
      };
  }
}

export interface CrestProps {
  rosterId: string;
  primary?: string;
  secondary?: string;
  size?: number;
  title?: string;
  className?: string;
}

/**
 * Heater-shield team crest: riveted brass or iron rim, team colours in a heraldic division,
 * race emblem in the centre. Square box of `size` px; reads well from 24px to 200px+.
 */
export function Crest({ rosterId, primary, secondary, size = 64, title, className }: CrestProps) {
  const id = useSvgId('crest');
  const defaults = ROSTER_COLORS[rosterId] ?? DEFAULT_COLORS;
  const p = primary || defaults.primary;
  const s = secondary || defaults.secondary;
  const [div, metal] = STYLE[rosterId] ?? (['pale', 'brass'] as [Division, Metal]);
  const { shape, lines } = division(div);
  const small = size < 44;
  const tiny = size < 30;
  const lp = luminance(p);
  const ls = luminance(s);
  const light = Math.max(lp, ls) > 0.55 || (lp + ls) / 2 > 0.45;
  const emblemColor = light ? PAL.iron2 : PAL.parchment;
  const rim =
    metal === 'brass'
      ? ['#f7dc8c', '#d2a446', '#8a6220', '#3e2a0a']
      : ['#b9b2a4', '#6f685d', '#3a342d', '#15120f'];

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
          <stop offset="0.35" stopColor={metal === 'brass' ? '#c99a3e' : PAL.gold} />
          <stop offset="1" stopColor="#3e2a0a" />
        </radialGradient>
        <pattern id={`${id}-weave`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0H4" stroke="#fff" strokeOpacity={0.05} strokeWidth={1.2} />
        </pattern>
        <clipPath id={`${id}-field`}>
          <path d={INNER} />
        </clipPath>
      </defs>

      {/* drop shadow */}
      <path d={OUTER} fill={PAL.ink} opacity={0.45} transform="translate(1.5 3)" />
      {/* metal rim */}
      <path d={OUTER} fill={`url(#${id}-rim)`} stroke={PAL.ink} strokeWidth={tiny ? 5 : 3.2} strokeLinejoin="round" />
      {!tiny && <path d={OUTER} fill="none" stroke="#fff6d8" strokeOpacity={0.45} strokeWidth={1.2} transform="translate(50 57) scale(0.965) translate(-50 -57)" />}

      {/* field */}
      <g clipPath={`url(#${id}-field)`}>
        <rect x={0} y={0} width={100} height={116} fill={p} />
        <path d={shape} fill={s} />
        <path d={lines} fill="none" stroke={PAL.ink} strokeOpacity={0.55} strokeWidth={1.4} />
        {!small && <rect x={0} y={0} width={100} height={116} fill={`url(#${id}-weave)`} />}
        <rect x={0} y={0} width={100} height={116} fill={`url(#${id}-shade)`} />
        <g transform="translate(50 57) scale(0.97) translate(-32 -32)">
          <EmblemLayers rosterId={rosterId} color={emblemColor} id={id} sw={small ? 3.4 : 2.4} shadow={!tiny} />
        </g>
        {/* inner bevel shadow */}
        <path d={INNER} fill="none" stroke={PAL.ink} strokeOpacity={0.6} strokeWidth={7} />
      </g>
      <path d={INNER} fill="none" stroke={PAL.ink} strokeWidth={tiny ? 3 : 2} strokeLinejoin="round" />

      {!small &&
        RIVETS.map(([x, y]) => (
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
