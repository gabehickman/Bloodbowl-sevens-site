import type { ReactNode } from 'react';
import { PAL, gearPath, starPath } from './svgUtil.ts';

/*
 * Small game icons on a 24x24 grid. Main shapes use currentColor (colour them with CSS `color`),
 * every shape carries a dark #14110e outline, and a soft highlight/shade pass gives them a
 * forged, slightly bevelled look rather than flat clip-art.
 */

export interface IconProps { size?: number; className?: string; title?: string }

const INK = PAL.ink;
const SW = 1.5; // outline width

function Svg({ size = 24, className, title, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className ? `bb-icon ${className}` : 'bb-icon'}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      fill="currentColor"
      stroke={INK}
      strokeWidth={SW}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

/** Light glint (no stroke). */
const Hi = ({ d }: { d: string }) => <path d={d} fill="#fff" fillOpacity={0.32} stroke="none" />;
/** Dark shading (no stroke). */
const Sh = ({ d, o = 0.3 }: { d: string; o?: number }) => <path d={d} fill={INK} fillOpacity={o} stroke="none" />;
/** An outlined thick line: dark stroke underneath, coloured stroke on top. */
const Bar = ({ d, w = 2.4, color = 'currentColor' }: { d: string; w?: number; color?: string }) => (
  <>
    <path d={d} fill="none" stroke={INK} strokeWidth={w + SW * 2} />
    <path d={d} fill="none" stroke={color} strokeWidth={w} />
  </>
);

export function IconHelmet(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6.2 9.2C4.2 8.4 3 6.2 3.2 3C4.6 4.8 6 5.6 7.8 6.3Z" />
      <path d="M17.8 9.2C19.8 8.4 21 6.2 20.8 3C19.4 4.8 18 5.6 16.2 6.3Z" />
      <path d="M5 13.5C5 8 8 4.5 12 4.5S19 8 19 13.5V17C19 19.2 17.3 20.8 15 20.8H9C6.7 20.8 5 19.2 5 17Z" />
      <Sh d="M12 4.5C16 4.5 19 8 19 13.5V17C19 19.2 17.3 20.8 15 20.8H12Z" o={0.22} />
      <Hi d="M7 12C7 8.6 8.8 6.3 11 5.8C9.4 7.4 8.6 9.6 8.6 12Z" />
      <path d="M7.4 11.6H16.6V14H7.4Z" fill={INK} />
      <path d="M12 14V20.6M8.6 17.4H15.4" fill="none" strokeWidth={1.3} />
      <path d="M12 4.6V9" fill="none" strokeWidth={1} />
    </Svg>
  );
}

export function IconBall(p: IconProps) {
  return (
    <Svg {...p}>
      <g transform="rotate(-35 12 12)">
        <path d="M2.2 12L-0.6 12L2.6 10.2ZM21.8 12L24.6 12L21.4 13.8Z" />
        <path d="M7 7.2L6.4 4.2L9.2 6.6ZM15 7.2L15.6 4.2L12.8 6.6ZM7 16.8L6.4 19.8L9.2 17.4ZM15 16.8L15.6 19.8L12.8 17.4Z" />
        <path d="M2.2 12C4.6 6.6 19.4 6.6 21.8 12C19.4 17.4 4.6 17.4 2.2 12Z" />
        <Sh d="M2.2 12C4.6 17.4 19.4 17.4 21.8 12C18 14.6 6 14.6 2.2 12Z" />
        <Hi d="M6 10C8 8.6 12 8.2 15 8.8C11.6 8.8 8.4 9.3 6 10Z" />
        <path d="M8 10.8H16" fill="none" strokeWidth={1.2} />
        <path d="M9.5 9.6V12M12 9.4V12.2M14.5 9.6V12" fill="none" strokeWidth={1} />
      </g>
    </Svg>
  );
}

export function IconSkull(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 2.6C7.2 2.6 4 6 4 10.4C4 13.2 5.4 15.2 7.4 16.3V19.8C7.4 20.7 8.1 21.4 9 21.4H15C15.9 21.4 16.6 20.7 16.6 19.8V16.3C18.6 15.2 20 13.2 20 10.4C20 6 16.8 2.6 12 2.6Z" />
      <Sh d="M12 2.6C16.8 2.6 20 6 20 10.4C20 13.2 18.6 15.2 16.6 16.3V19.8C16.6 20.7 15.9 21.4 15 21.4H12Z" o={0.2} />
      <Hi d="M6 9.4C6.2 6.6 8.2 4.6 10.8 4.2C8.8 5.4 7.4 7.2 6 9.4Z" />
      <path d="M6.7 11.2C6.7 9.6 8 8.7 9.3 8.9C10.4 9.1 10.9 10.2 10.6 11.6C10.3 12.8 9.3 13.6 8.3 13.4C7.4 13.2 6.7 12.4 6.7 11.2Z" fill={INK} />
      <path d="M17.3 11.2C17.3 9.6 16 8.7 14.7 8.9C13.6 9.1 13.1 10.2 13.4 11.6C13.7 12.8 14.7 13.6 15.7 13.4C16.6 13.2 17.3 12.4 17.3 11.2Z" fill={INK} />
      <path d="M12 13.6L10.9 15.8H13.1Z" fill={INK} strokeWidth={1} />
      <path d="M10 18.3V21.3M12 18.3V21.3M14 18.3V21.3" fill="none" strokeWidth={1.1} />
      <path d="M13.6 2.8L12.9 5L14.2 6.3" fill="none" strokeWidth={1} />
    </Svg>
  );
}

export function IconTouchdown(p: IconProps) {
  return (
    <Svg {...p}>
      <Bar d="M2 20.5H22" w={1.8} />
      <path d="M4 18.5L2.2 16.4M20 18.5L21.8 16.4M5.2 13.2L2.4 12.4M18.8 13.2L21.6 12.4M8.4 9L7.2 6.4M15.6 9L16.8 6.4M12 8V5" fill="none" strokeWidth={1.4} stroke="currentColor" />
      <path d="M4 18.5L2.2 16.4M20 18.5L21.8 16.4M5.2 13.2L2.4 12.4M18.8 13.2L21.6 12.4M8.4 9L7.2 6.4M15.6 9L16.8 6.4M12 8V5" fill="none" strokeWidth={0.5} />
      <g transform="rotate(-20 12 15)">
        <path d="M6 15L4.2 15L6.2 13.8ZM18 15L19.8 15L17.8 16.2Z" />
        <path d="M6 15C7.8 10.4 16.2 10.4 18 15C16.2 19.6 7.8 19.6 6 15Z" />
        <Sh d="M6 15C7.8 19.6 16.2 19.6 18 15C15 17 9 17 6 15Z" />
        <path d="M9 13.9H15M10.5 12.9V14.9M12 12.8V15M13.5 12.9V14.9" fill="none" strokeWidth={1} />
      </g>
    </Svg>
  );
}

export function IconTrophy(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M7 4.5H3.8C3.8 9 5.2 11.4 8.4 12M17 4.5H20.2C20.2 9 18.8 11.4 15.6 12" fill="none" stroke={INK} strokeWidth={3.6} />
      <path d="M7 4.5H3.8C3.8 9 5.2 11.4 8.4 12M17 4.5H20.2C20.2 9 18.8 11.4 15.6 12" fill="none" stroke="currentColor" strokeWidth={1.6} />
      <path d="M6.5 3H17.5V8.5C17.5 12.2 15.2 14.6 12 14.6S6.5 12.2 6.5 8.5Z" />
      <Sh d="M12 3H17.5V8.5C17.5 12.2 15.2 14.6 12 14.6Z" o={0.25} />
      <Hi d="M8.2 4.4H9.6V9C9.6 10.6 10.2 11.8 11 12.6C9.2 12.2 8.2 10.6 8.2 9Z" />
      <path d="M10.8 14.4H13.2L13.6 17.4H10.4Z" />
      <path d="M7.5 17.4H16.5L17.6 21H6.4Z" />
      <Sh d="M12 17.4H16.5L17.6 21H12Z" o={0.25} />
      <path d={starPath(12, 8.2, 2.6, 1.1, 5)} fill={INK} strokeWidth={0.4} />
    </Svg>
  );
}

export function IconCoin(p: IconProps) {
  const coin = (y: number) => (
    <g key={y}>
      <path d={`M2.5 ${y}V${y + 2}C2.5 ${y + 3.2} 5 ${y + 4} 8 ${y + 4}S13.5 ${y + 3.2} 13.5 ${y + 2}V${y}`} />
      <Sh d={`M8 ${y + 1}H13.5V${y + 2}C13.5 ${y + 3.2} 11 ${y + 4} 8 ${y + 4}Z`} o={0.25} />
      <ellipse cx={8} cy={y} rx={5.5} ry={2} />
    </g>
  );
  return (
    <Svg {...p}>
      {coin(17.5)}
      {coin(14)}
      {coin(10.5)}
      <circle cx={16.2} cy={9.2} r={6} />
      <Sh d="M16.2 3.2A6 6 0 0 1 16.2 15.2Z" o={0.22} />
      <circle cx={16.2} cy={9.2} r={4.2} fill="none" strokeWidth={0.9} />
      <path d="M14.2 10.8V8L15.2 9L16.2 7.4L17.2 9L18.2 8V10.8Z" fill={INK} strokeWidth={0.5} />
      <Hi d="M12.8 7C13.4 5.4 14.6 4.4 16 4.1C14.8 5 14 6 13.6 7.4Z" />
    </Svg>
  );
}

export function IconDice(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 2.4L21 7V17L12 21.6L3 17V7Z" />
      <Sh d="M3 7L12 11.6V21.6L3 17Z" o={0.18} />
      <Sh d="M21 7V17L12 21.6V11.6Z" o={0.42} />
      <path d="M3 7L12 11.6L21 7M12 11.6V21.6" fill="none" strokeWidth={1.1} />
      <Hi d="M12 3.6L19 7L12 10.4L5 7Z" />
      <g fill={INK} stroke="none">
        <ellipse cx={12} cy={7} rx={1.5} ry={0.95} />
        <ellipse cx={5.6} cy={11} rx={1} ry={1.25} transform="rotate(-25 5.6 11)" />
        <ellipse cx={9.4} cy={17.4} rx={1} ry={1.25} transform="rotate(-25 9.4 17.4)" />
        <ellipse cx={14.4} cy={12.4} rx={1} ry={1.25} transform="rotate(25 14.4 12.4)" />
        <ellipse cx={16.5} cy={15.3} rx={1} ry={1.25} transform="rotate(25 16.5 15.3)" />
        <ellipse cx={18.6} cy={10.2} rx={1} ry={1.25} transform="rotate(25 18.6 10.2)" />
        <ellipse cx={14.4} cy={18.4} rx={1} ry={1.25} transform="rotate(25 14.4 18.4)" />
      </g>
    </Svg>
  );
}

export function IconReroll(p: IconProps) {
  const arrow = (
    <>
      <Bar d="M4.9 9.4A7.5 7.5 0 0 1 19 9.4" w={2.2} />
      <path d="M21.6 7.6L20 12.4L16.2 9.6Z" />
    </>
  );
  return (
    <Svg {...p}>
      {arrow}
      <g transform="rotate(180 12 12)">{arrow}</g>
      <rect x={9} y={9} width={6} height={6} rx={1.2} transform="rotate(12 12 12)" />
      <circle cx={12} cy={12} r={1} fill={INK} stroke="none" />
    </Svg>
  );
}

export function IconApothecary(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9.8 2.2H14.2V4.6H9.8Z" />
      <path d="M10.2 4.6H13.8V8.6C16.9 9.5 18.8 12 18.8 15C18.8 18.8 15.8 21.6 12 21.6S5.2 18.8 5.2 15C5.2 12 7.1 9.5 10.2 8.6Z" />
      <path d="M6 14.2C8 13.2 10 15.2 12 14.2S16 13.2 18 14.2C18.4 18 15.6 20.8 12 20.8S5.6 18 6 14.2Z" fill={INK} fillOpacity={0.4} stroke="none" />
      <Hi d="M7.2 13.4C7.4 11.6 8.6 10.2 10 9.6C9 10.8 8.4 12 8.4 13.4Z" />
      <path d="M11 13.6H13V15.6H15V17.6H13V19.6H11V17.6H9V15.6H11Z" fill={PAL.chalk} strokeWidth={0.9} />
      <path d="M10.2 6.4H13.8" fill="none" strokeWidth={1} />
    </Svg>
  );
}

export function IconWhistle(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx={19.4} cy={5.6} r={2} fill="none" stroke={INK} strokeWidth={3.2} />
      <circle cx={19.4} cy={5.6} r={2} fill="none" stroke="currentColor" strokeWidth={1.3} />
      <path d="M3.4 7.6H15A5.6 5.6 0 1 1 9.5 12.2H3.4C2.9 12.2 2.5 11.8 2.5 11.3V8.5C2.5 8 2.9 7.6 3.4 7.6Z" />
      <Sh d="M20.6 13.2A5.6 5.6 0 0 1 9.5 13.2C12 16 18 16 20.6 13.2Z" o={0.3} />
      <Hi d="M4 8.6H13.8V9.6H4Z" />
      <path d="M11.4 7.6V9.8H13.6V7.6" fill={INK} strokeWidth={0.8} />
      <circle cx={15} cy={13.2} r={2} fill={INK} fillOpacity={0.45} strokeWidth={0.8} />
    </Svg>
  );
}

export function IconMegaphone(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M7.4 14L8.8 20.2H11.6L10.4 14.8" />
      <path d="M2.4 9.6H6L16 4V20L6 14.4H2.4Z" />
      <Sh d="M2.4 12H16V20L6 14.4H2.4Z" o={0.25} />
      <Hi d="M6.4 10.4L14.6 6V7.6L6.4 11.6Z" />
      <path d="M6 9.6V14.4" fill="none" strokeWidth={1.1} />
      <ellipse cx={16.4} cy={12} rx={1.7} ry={8} />
      <path d="M19.4 9C20.4 10.8 20.4 13.2 19.4 15M21.6 6.8C23.4 9.8 23.4 14.2 21.6 17.2" fill="none" stroke={INK} strokeWidth={2.6} />
      <path d="M19.4 9C20.4 10.8 20.4 13.2 19.4 15M21.6 6.8C23.4 9.8 23.4 14.2 21.6 17.2" fill="none" stroke="currentColor" strokeWidth={1} />
    </Svg>
  );
}

export function IconFans(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx={4} cy={11.4} r={2.1} />
      <path d="M0.6 21.5C0.6 17 1.8 14.4 4 14.4S7.4 16 7.4 18" />
      <circle cx={20} cy={11.4} r={2.1} />
      <path d="M23.4 21.5C23.4 17 22.2 14.4 20 14.4S16.6 16 16.6 18" />
      <Bar d="M9 15L6.2 6.8M15 15L17.8 6.8" w={1.9} />
      <circle cx={6} cy={5.6} r={1.5} />
      <circle cx={18} cy={5.6} r={1.5} />
      <path d="M6.6 21.6C6.6 16 8.6 13.4 12 13.4S17.4 16 17.4 21.6Z" />
      <Sh d="M12 13.4C15.4 13.4 17.4 16 17.4 21.6H12Z" o={0.25} />
      <circle cx={12} cy={9.4} r={2.9} />
      <Hi d="M10.2 8.6C10.4 7.6 11.2 7 12 6.9C11.4 7.4 11 8 11 8.8Z" />
    </Svg>
  );
}

export function IconShield(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 2.2L20.2 4.8V11C20.2 16 16.8 19.6 12 21.8C7.2 19.6 3.8 16 3.8 11V4.8Z" />
      <Sh d="M12 2.2L20.2 4.8V11C20.2 16 16.8 19.6 12 21.8Z" o={0.28} />
      <path d="M12 4.4L18.2 6.3V11C18.2 14.8 15.6 17.6 12 19.4C8.4 17.6 5.8 14.8 5.8 11V6.3Z" fill="none" strokeWidth={0.9} />
      <path d="M5.9 13.6L12 9.4L18.1 13.6" fill="none" stroke={INK} strokeWidth={3.4} />
      <path d="M5.9 13.6L12 9.4L18.1 13.6" fill="none" stroke="currentColor" strokeWidth={1.4} />
      <Hi d="M5.8 6.3L12 4.4V5.6L7 7.2V11C7 12.6 7.4 14 8.2 15.2C6.6 14 5.8 12.6 5.8 11Z" />
      <circle cx={12} cy={6.9} r={0.8} fill={INK} stroke="none" />
    </Svg>
  );
}

const SWORD = (
  <>
    <path d="M12 1.4L13.4 4V14.8H10.6V4Z" />
    <Sh d="M12 1.4L13.4 4V14.8H12Z" o={0.3} />
    <path d="M7.6 14.8H16.4V16.8H7.6Z" />
    <path d="M11.1 16.8H12.9V20.4H11.1Z" />
    <circle cx={12} cy={21.4} r={1.3} />
  </>
);

export function IconSwords(p: IconProps) {
  return (
    <Svg {...p}>
      <g transform="rotate(-42 12 12) translate(0 0.6)">{SWORD}</g>
      <g transform="rotate(42 12 12) translate(0 0.6)">{SWORD}</g>
      <circle cx={12} cy={12.4} r={0.9} fill={INK} stroke="none" />
    </Svg>
  );
}

export function IconScroll(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5.6 5H18.4V19H5.6Z" />
      <Sh d="M14 5H18.4V19H14C15 16 15 8 14 5Z" o={0.15} />
      <path d="M8.2 8.8H15.8M8.2 11.4H15.8M8.2 14H13.4" fill="none" strokeWidth={1} />
      <rect x={3.4} y={2.6} width={17.2} height={3.6} rx={1.8} />
      <rect x={3.4} y={17.8} width={17.2} height={3.6} rx={1.8} />
      <Hi d="M5 3.6H19V4.4H5Z" />
      <Hi d="M5 18.8H19V19.6H5Z" />
      <circle cx={16.4} cy={16.4} r={1.9} fill={PAL.blood} strokeWidth={1} />
    </Svg>
  );
}

export function IconCog(p: IconProps) {
  return (
    <Svg {...p}>
      <path d={gearPath(12, 12, 10.4, 7.6, 8, 0)} fillRule="evenodd" />
      <Sh d="M12 3.6A8.4 8.4 0 0 1 12 20.4Z" o={0.22} />
      <circle cx={12} cy={12} r={3.4} fill={INK} fillOpacity={0.85} />
      <circle cx={12} cy={12} r={5.6} fill="none" strokeWidth={0.9} />
      <Hi d="M6.6 10.2C7.2 8.4 8.6 7 10.4 6.5C9.2 7.6 8.2 8.8 7.8 10.4Z" />
    </Svg>
  );
}

export function IconStar(p: IconProps) {
  const outer = 10.4;
  const pts = Array.from({ length: 5 }, (_, i) => {
    const a = ((-90 + i * 72) * Math.PI) / 180;
    return [12 + outer * Math.cos(a), 12.6 + outer * Math.sin(a)];
  });
  const inner = Array.from({ length: 5 }, (_, i) => {
    const a = ((-54 + i * 72) * Math.PI) / 180;
    return [12 + 4.4 * Math.cos(a), 12.6 + 4.4 * Math.sin(a)];
  });
  return (
    <Svg {...p}>
      <path d={starPath(12, 12.6, outer, 4.4, 5)} />
      {pts.map((pt, i) => (
        <path key={i} d={`M12 12.6L${pt[0].toFixed(2)} ${pt[1].toFixed(2)}L${inner[i][0].toFixed(2)} ${inner[i][1].toFixed(2)}Z`} fill={INK} fillOpacity={0.28} stroke="none" />
      ))}
      <path d={pts.map((pt) => `M12 12.6L${pt[0].toFixed(2)} ${pt[1].toFixed(2)}`).join('')} fill="none" strokeWidth={0.6} strokeOpacity={0.6} />
    </Svg>
  );
}

export function IconLevelUp(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3.5 21L12 13L20.5 21V17.2L12 9.2L3.5 17.2Z" fillOpacity={0.6} />
      <path d="M3.5 14L12 6L20.5 14V10.2L12 2.2L3.5 10.2Z" />
      <Hi d="M4.6 10.6L12 3.6V5L4.6 12Z" />
    </Svg>
  );
}

export function IconBandage(p: IconProps) {
  const strip = (
    <>
      <rect x={1.8} y={8.6} width={20.4} height={6.8} rx={3.4} />
      <rect x={8.6} y={8.6} width={6.8} height={6.8} fill={INK} fillOpacity={0.28} strokeWidth={1} />
      <g fill={INK} stroke="none">
        <circle cx={10.4} cy={10.6} r={0.55} />
        <circle cx={13.6} cy={10.6} r={0.55} />
        <circle cx={12} cy={12} r={0.55} />
        <circle cx={10.4} cy={13.4} r={0.55} />
        <circle cx={13.6} cy={13.4} r={0.55} />
      </g>
    </>
  );
  return (
    <Svg {...p}>
      <g transform="rotate(-45 12 12)">{strip}</g>
      <g transform="rotate(45 12 12)">{strip}</g>
    </Svg>
  );
}

export function IconPitch(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x={1.8} y={4.6} width={20.4} height={14.8} rx={1} />
      <Sh d="M6.6 5.4H9V18.6H6.6ZM11.4 5.4H13.8V18.6H11.4ZM16.2 5.4H18.6V18.6H16.2Z" o={0.16} />
      <path d="M4.8 4.6V19.4M19.2 4.6V19.4M12 4.6V19.4M4.8 9.4H19.2M4.8 14.6H19.2" fill="none" strokeWidth={0.9} />
      <Sh d="M1.8 4.6H4.8V19.4H1.8ZM19.2 4.6H22.2V19.4H19.2Z" o={0.35} />
      <circle cx={12} cy={12} r={1.4} fill={INK} stroke="none" />
    </Svg>
  );
}

export function IconUsers(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx={16.4} cy={7.4} r={3.2} />
      <path d="M10.6 20.6C10.6 15.4 12.8 12.4 16.4 12.4S22.2 15.4 22.2 20.6Z" />
      <Sh d="M16.4 12.4C20 12.4 22.2 15.4 22.2 20.6H16.4Z" o={0.3} />
      <circle cx={8.6} cy={8.6} r={3.6} />
      <path d="M1.8 21.6C1.8 16 4.4 13.6 8.6 13.6S15.4 16 15.4 21.6Z" />
      <Sh d="M8.6 13.6C12.8 13.6 15.4 16 15.4 21.6H8.6Z" o={0.25} />
      <Hi d="M6.4 7.8C6.6 6.6 7.4 5.8 8.4 5.6C7.6 6.3 7.2 7 7.2 8Z" />
    </Svg>
  );
}

export function IconPlus(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9.4 3H14.6V9.4H21V14.6H14.6V21H9.4V14.6H3V9.4H9.4Z" />
      <Sh d="M14.6 9.4H21V14.6H14.6V21H12V12H14.6Z" o={0.22} />
      <Hi d="M10.4 4H11.4V10.4H4V11.4H10.4Z" />
    </Svg>
  );
}

export function IconBook(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5.4 18.6H19.4V21.6H6.4C5.6 21.6 4.6 21 4.6 20.1S5.4 18.6 5.4 18.6Z" fill={PAL.parchment} />
      <path d="M6.8 19.6H18.6M6.8 20.6H18.6" fill="none" strokeWidth={0.6} strokeOpacity={0.6} />
      <path d="M6 2.4H19.4V18.6H6C5.1 18.6 4.6 19.2 4.6 20V3.8C4.6 3 5.2 2.4 6 2.4Z" />
      <Sh d="M4.6 3.8C4.6 3 5.2 2.4 6 2.4H7.6V18.6H6C5.1 18.6 4.6 19.2 4.6 20Z" o={0.35} />
      <path d="M10 6.4H16.4V10H10Z" fill="none" strokeWidth={1} />
      <path d="M19.4 2.4V5.4L16.4 2.4ZM19.4 18.6V15.6L16.4 18.6Z" fill={INK} strokeWidth={0.6} />
      <path d="M18.4 9.8H21V12.6H18.4Z" />
      <Hi d="M8.6 3.4H18.4V4.2H8.6Z" />
    </Svg>
  );
}

export function IconCalendar(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x={3} y={4.6} width={18} height={16.8} rx={1.5} />
      <path d="M3 9.6V6.1C3 5.3 3.7 4.6 4.5 4.6H19.5C20.3 4.6 21 5.3 21 6.1V9.6Z" fill={INK} fillOpacity={0.4} />
      <g fill={INK} fillOpacity={0.3} stroke="none">
        <rect x={5.4} y={11.6} width={3.2} height={2.6} />
        <rect x={10.4} y={11.6} width={3.2} height={2.6} />
        <rect x={5.4} y={16.2} width={3.2} height={2.6} />
        <rect x={10.4} y={16.2} width={3.2} height={2.6} />
        <rect x={15.4} y={16.2} width={3.2} height={2.6} />
      </g>
      <path d="M15.4 11.4L18.6 14.4M18.6 11.4L15.4 14.4" fill="none" stroke={PAL.blood} strokeWidth={1.4} />
      <Bar d="M7.6 2.4V6.4M16.4 2.4V6.4" w={1.6} />
    </Svg>
  );
}

export function IconFlag(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6.6 3.6C10 2 13.2 5.2 20.4 3.8L17 8.6L20.6 13.2C14 14.4 10.6 11.2 6.6 12.6Z" />
      <Sh d="M6.6 8.4C10.6 7.4 13.6 10.4 18.6 10.6L20.6 13.2C14 14.4 10.6 11.2 6.6 12.6Z" o={0.28} />
      <Hi d="M7.4 4.6C9.6 3.8 11.6 4.8 14 5.2C11.6 5.4 9.6 4.8 7.4 5.6Z" />
      <path d="M4.4 3.4H6.6V21.8H4.4Z" fill={PAL.brass} />
      <circle cx={5.5} cy={2.4} r={1.4} fill={PAL.gold} />
    </Svg>
  );
}

export function IconBoot(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6 2.6H13V11.8L19.8 14.6C21.2 15.2 21.8 16.2 21.8 17.6V19.4H3.6V13.4C3.6 12.4 4.6 11.6 5.6 11.4L6 11.2Z" />
      <Sh d="M3.6 16.6H21.8V19.4H3.6Z" o={0.4} />
      <path d="M6 5.4H13M6 8.4H13" fill="none" strokeWidth={1} />
      <path d="M5 19.4L5.8 21.6L7.2 19.4ZM10 19.4L10.8 21.6L12.2 19.4ZM15 19.4L15.8 21.6L17.2 19.4ZM19.2 19.4L20 21.6L21.2 19.4Z" fill={PAL.chalk} strokeWidth={0.9} />
      <Hi d="M7 3.6H8.2V11.6H7Z" />
    </Svg>
  );
}

export function IconCheck(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2.8 12.6L6.4 9L10 12.6L18 4.6L21.6 8.2L10 19.8Z" />
      <Sh d="M10 19.8L21.6 8.2L20.4 7L10 17.4Z" o={0.3} />
    </Svg>
  );
}

export function IconCross(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6.2 3L12 8.8L17.8 3L21 6.2L15.2 12L21 17.8L17.8 21L12 15.2L6.2 21L3 17.8L8.8 12L3 6.2Z" />
      <Sh d="M12 15.2L17.8 21L21 17.8L15.2 12L13.6 13.6Z" o={0.25} />
    </Svg>
  );
}

/** Every icon by name, handy for pickers and the gallery. */
export const ICONS = {
  IconHelmet, IconBall, IconSkull, IconTouchdown, IconTrophy, IconCoin, IconDice, IconReroll,
  IconApothecary, IconWhistle, IconMegaphone, IconFans, IconShield, IconSwords, IconScroll, IconCog,
  IconStar, IconLevelUp, IconBandage, IconPitch, IconUsers, IconPlus, IconBook, IconCalendar, IconFlag,
  IconBoot, IconCheck, IconCross,
} as const;
