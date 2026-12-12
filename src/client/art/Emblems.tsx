import type { ReactNode } from 'react';
import { PAL, gearPath, starPath } from './svgUtil.ts';

/*
 * Race emblems, each drawn on a 64x64 grid centred on 32,32.
 * Main shapes inherit `fill` (the emblem colour) and a dark outline from the wrapping <g>.
 * `ac()` returns a fixed accent colour (glowing eyes, crystals...) or ink when drawing the drop shadow.
 */

export interface EmblemCtx {
  /** main emblem colour */
  f: string;
  /** accent colour picker (returns ink in shadow mode) */
  ac: (c: string) => string;
  /** unique id prefix for defs */
  id: string;
  shadow: boolean;
}

const K = PAL.ink;
const Sh = ({ d, o = 0.28 }: { d: string; o?: number }) => <path d={d} fill={K} fillOpacity={o} stroke="none" />;
const Hi = ({ d, o = 0.35 }: { d: string; o?: number }) => <path d={d} fill="#fff" fillOpacity={o} stroke="none" />;
const Line = ({ d, w = 1.4, o = 1 }: { d: string; w?: number; o?: number }) => (
  <path d={d} fill="none" stroke={K} strokeWidth={w} strokeOpacity={o} />
);
/** thick outlined stroke (ink underneath, colour on top) */
const Bar = ({ d, w, color }: { d: string; w: number; color: string }) => (
  <>
    <path d={d} fill="none" stroke={K} strokeWidth={w + 4.4} />
    <path d={d} fill="none" stroke={color} strokeWidth={w} />
  </>
);
const mirror = 'translate(64 0) scale(-1 1)';

type Draw = (c: EmblemCtx) => ReactNode;

const SNAKE = 'M14 58C32 59 47 53 41 45.5C35.4 39 18 40.6 19.6 33.2C21.2 26.4 40.6 28.8 43.6 21.6C45 18 44 15.4 44.6 13.4';
const amazon: Draw = (c) => (
  <>
    <Bar d={SNAKE} w={5} color={c.f} />
    <path d={SNAKE} fill="none" stroke={K} strokeWidth={1.1} strokeDasharray="1.2 2.6" strokeOpacity={0.6} />
    <path d="M29.8 20H34.2V62H29.8Z" />
    <Sh d="M32 20H34.2V62H32Z" o={0.25} />
    <path d="M32 2C37.6 8 38.2 15.2 32 22.4C25.8 15.2 26.4 8 32 2Z" />
    <Sh d="M32 2C37.6 8 38.2 15.2 32 22.4Z" />
    <Line d="M32 6V19" w={1.1} o={0.7} />
    <Line d="M29.6 23.4H34.4M29.6 26.4H34.4" w={1.6} />
    {/* the middle coil wraps in front of the shaft */}
    <path d="M37.4 41.6C34.6 40.6 31 40.3 27.4 40.4" fill="none" stroke={K} strokeWidth={9.4} />
    <path d="M38.4 42C34.6 40.6 31 40.3 26.4 40.4" fill="none" stroke={c.f} strokeWidth={5} />
    <ellipse cx={45.6} cy={10.4} rx={4.2} ry={5.4} transform="rotate(16 45.6 10.4)" />
    <circle cx={46.8} cy={9.2} r={1.1} fill={c.ac('#d6a83a')} stroke={K} strokeWidth={0.6} />
    <path d="M44.4 5.2L43.6 2.2M43.6 2.2L41.8 1M43.6 2.2L44.4 0.4" fill="none" stroke={c.ac(PAL.bloodBright)} strokeWidth={1.1} />
  </>
);

const blackOrc: Draw = (c) => (
  <>
    <g transform="rotate(-35 34 22)">
      <path d="M32.3 9H35.7V37H32.3Z" />
      <path d="M24 3.5H44L46.2 5.7V12.3L44 14.5H24L21.8 12.3V5.7Z" />
      <Sh d="M21.8 10H46.2V12.3L44 14.5H24L21.8 12.3Z" o={0.35} />
      <Hi d="M24 5H44V6.4H24Z" />
      <Line d="M27 3.5V14.5M41 3.5V14.5" w={1.2} />
    </g>
    <path d="M3.5 36C10 35.6 14 34 18 34H54V41C50 41 46.5 42.5 45.5 46L47 52H53V58.5H15V52H21L22.5 46C21.5 42.5 18 41 14 41C10 41 6.8 39.2 3.5 36Z" />
    <Hi d="M18 35.6H52.4V37.4H18Z" />
    <Sh d="M15 54.5H53V58.5H15ZM45.5 46L47 52H40Z" o={0.35} />
    {[
      [12, 26, 4.2],
      [52, 24, 3.4],
      [18, 17, 2.6],
      [58, 33, 2.4],
    ].map(([x, y, r]) => (
      <path key={x} d={starPath(x, y, r, r * 0.3, 4)} fill={c.ac('#ffd56a')} strokeWidth={0.9} />
    ))}
  </>
);

const fleurSide = (
  <>
    <path d="M28.5 33C19.5 35.5 8 31.5 7 21C6.4 15 11 11.2 16.2 12.8C12 15 11.6 20.6 15.2 23C19 25.8 24.4 26 29.4 29Z" />
    <path d="M28.6 35.6C25 41.2 20.2 44.6 14 44C17 49.6 24 49.2 30.4 42Z" />
  </>
);

const bretonnian: Draw = () => (
  <>
    {fleurSide}
    <g transform={mirror}>{fleurSide}</g>
    <path d="M32 2.6C40.2 10.8 41.2 21 35.6 31H28.4C22.8 21 23.8 10.8 32 2.6Z" />
    <Sh d="M32 2.6C40.2 10.8 41.2 21 35.6 31H32Z" />
    <Hi d="M30 10C30.8 8 31.4 7 32 6.2V20C31 17 30 13 30 10Z" />
    <path d="M29 35.4H35L33.6 50.6L32 57L30.4 50.6Z" />
    <rect x={18.5} y={28.8} width={27} height={6.8} rx={2} />
    <Line d="M22 32.2H42" w={1} o={0.5} />
  </>
);

const chaosHorn = (
  <>
    <path d="M24.8 30C15.6 31 7.6 26 5.6 16C4.6 10 6.8 4.6 10.2 1.6C11 9.6 14 16.8 20 20.2C23 22 26 23 29 24Z" />
    <Line d="M6.4 9.6L11.4 8.6M6 15L12.8 12.6M7.8 20.4L15.2 16.6M11.8 25L18.6 20.4M17 28.6L22.6 22.6" w={1.2} o={0.75} />
    <Hi d="M7.2 8C7.6 6 8.4 4.4 9.4 3.4C9.4 6 9.8 8.6 10.6 11C9.4 10.6 8 9.6 7.2 8Z" o={0.3} />
  </>
);

const chaosChosen: Draw = (c) => (
  <>
    {chaosHorn}
    <g transform={mirror}>{chaosHorn}</g>
    <path d="M23 24L25 17.4L27.6 24ZM36.4 24L39 17.4L41 24Z" />
    <path d="M28 24L32 9.6L36 24Z" />
    <path d="M20.6 23.6H43.4L41.8 44L32 58.4L22.2 44Z" />
    <Sh d="M32 23.6H43.4L41.8 44L32 58.4Z" />
    <path d="M25.2 30.6H38.8V35.2H34.2V48H29.8V35.2H25.2Z" fill={K} />
    <rect x={26.4} y={31.8} width={3.4} height={2} fill={c.ac('#ff5a2a')} stroke="none" />
    <rect x={34.2} y={31.8} width={3.4} height={2} fill={c.ac('#ff5a2a')} stroke="none" />
    <circle cx={23.6} cy={27} r={1} fill={K} stroke="none" />
    <circle cx={40.4} cy={27} r={1} fill={K} stroke="none" />
  </>
);

const cdHorn = <path d="M14.6 34.4C7 34.4 2.4 29 3.4 19.4C6.4 25.6 10.6 28 17 29Z" />;
const chaosDwarf: Draw = (c) => (
  <>
    {cdHorn}
    <g transform={mirror}>{cdHorn}</g>
    <path d="M17.6 37H46.4L43.2 50.4L38.8 47.8L35.6 58.2L32 53.8L28.4 58.2L25.2 47.8L20.8 50.4Z" />
    <Line d="M26.8 40V48M32 40V52M37.2 40V48" w={1.1} o={0.6} />
    <path d="M22.4 33.4L25.6 5H38.4L41.6 33.4Z" />
    <Sh d="M32 5H38.4L41.6 33.4H32Z" />
    <Hi d="M26.6 7H28.4L26.2 31H24.6Z" />
    <path d="M24.5 16H39.5L39.9 20H24.1Z" fill={K} fillOpacity={0.5} strokeWidth={1.2} />
    <path d="M28.8 25.6H35.2V31.6H28.8Z" fill={K} fillOpacity={0.45} strokeWidth={1.2} />
    <rect x={12.6} y={31.2} width={38.8} height={6.2} rx={2} />
    <path d="M21.6 38.6L28.4 40.2L27.6 41.8L22 40.6ZM42.4 38.6L35.6 40.2L36.4 41.8L42 40.6Z" fill={c.ac('#ff7a2a')} strokeWidth={1} />
  </>
);

const LINK = 'M-5 -6H5A6 6 0 0 1 5 6H-5A6 6 0 0 1 -5 -6Z';
const chaosRenegade: Draw = (c) => (
  <>
    <g transform="translate(17.5 46.5) rotate(-45)">
      <Bar d={LINK} w={4.6} color={c.f} />
    </g>
    <g transform="translate(46.5 17.5) rotate(-45)">
      <Bar d={LINK} w={4.6} color={c.f} />
    </g>
    <g transform="translate(32 32) rotate(45)">
      <g transform="translate(0 -4)">
        <Bar d="M-8.6 -1.6A6 6 0 0 1 -5 -6H5A6 6 0 0 1 8.6 -1.6" w={4.6} color={c.f} />
      </g>
      <g transform="translate(0 4)">
        <Bar d="M-8.6 1.6A6 6 0 0 0 -5 6H5A6 6 0 0 0 8.6 1.6" w={4.6} color={c.f} />
      </g>
    </g>
    <g stroke={c.ac('#ffd56a')} strokeWidth={1.6} fill="none">
      <path d="M22 22L17 17M42 42L47 47M18 30L11 29M46 34L53 35M30 18L29 11M34 46L35 53" />
    </g>
    <Line d="M22 22L17 17M42 42L47 47M18 30L11 29M46 34L53 35M30 18L29 11M34 46L35 53" w={0.5} />
  </>
);

const darkElf: Draw = (c) => (
  <>
    <path d="M29.4 41.4C27.6 32 25 24 26.8 15.8C28 10 31.8 5.8 38 2.4C36 8.8 35.8 14.4 36.8 20.4C38.2 28.4 36.6 35 34.8 41.4Z" />
    <Sh d="M38 2.4C36 8.8 35.8 14.4 36.8 20.4C38.2 28.4 36.6 35 34.8 41.4H32C33.4 34 33.6 27 32.6 20C31.8 13 33.6 7 38 2.4Z" o={0.3} />
    <Line d="M31.2 38C29.6 30 29 22.6 31 15.6" w={1.1} o={0.6} />
    <path d="M10.6 34.4C15.6 39.6 23.6 41.4 32 41.4C40.4 41.4 48.4 39.6 53.4 34.4C51.6 42 44 47 32 47C20 47 12.4 42 10.6 34.4Z" />
    <Sh d="M32 44C40 44 47 41.6 51.8 37.6C49 43.6 42 47 32 47C22 47 15 43.6 12.2 37.6C17 41.6 24 44 32 44Z" o={0.3} />
    <path d="M29.6 47H34.4V54.4H29.6Z" />
    <Line d="M29.6 49.4L34.4 50.8M29.6 52L34.4 53.4" w={1} />
    <path d="M32 54L36 58L32 62L28 58Z" fill={c.ac('#b71c1c')} />
  </>
);

const dwarf: Draw = () => (
  <g transform="translate(32 34) scale(0.84) translate(-32 -34)">
    <g transform="rotate(-28 32 34)">
      <path d="M30.3 12H33.7V61H30.3Z" />
      <Line d="M30.3 52L33.7 53.4M30.3 55.4L33.7 56.8M30.3 58.6L33.7 60" w={1} />
      <path d="M20 6.4H44L45.6 8V20.4L44 22H20L18.4 20.4V8Z" />
      <Sh d="M18.4 17H45.6V20.4L44 22H20L18.4 20.4Z" o={0.35} />
      <Hi d="M20.4 8H43.6V9.6H20.4Z" />
      <Line d="M24 6.4V22M40 6.4V22" w={1.2} />
      <path d="M30 6.4L32 1.6L34 6.4Z" />
    </g>
    <g transform="rotate(28 32 34)">
      <path d="M30.3 10H33.7V61H30.3Z" />
      <Line d="M30.3 52L33.7 53.4M30.3 55.4L33.7 56.8M30.3 58.6L33.7 60" w={1} />
      <path d="M30.6 12.6L22.4 16.8L30.6 21Z" />
      <path d="M33.4 9.6C39.4 8.8 45.4 6.4 50.6 2.6C54 10.6 54 20.6 50.6 28.6C45.4 25 39.4 23.2 33.4 22.6Z" />
      <Sh d="M33.4 16C39 16.6 45 18.2 51.6 21.8C51.4 24.2 51 26.4 50.6 28.6C45.4 25 39.4 23.2 33.4 22.6Z" />
      <Hi d="M48.4 6C50.6 11 50.8 18 49.6 24L48.4 23.4C49.2 18 49 12 47.2 7Z" o={0.5} />
      <path d="M29.6 4.4L32 1.2L34.4 4.4V10.4H29.6Z" />
    </g>
  </g>
);

const elfWing = (
  <>
    <path d="M21.4 32C16.4 21.6 10.4 14 1.8 9.8C2.6 15 4.2 18.2 6.4 20.6C3.8 20.8 2.4 21.8 1.8 23.4C4.8 25.4 8 26.4 10.6 26.4C8.6 27.8 7.6 29.8 7.6 31.8C12.4 33 17.2 33.2 21.4 32Z" />
    <Line d="M6.4 20.6C11 22.2 15.6 25.4 19.6 29.4M10.6 26.4C14 27.6 17 29.4 20.2 31.4M5.6 13.8C10 17 14.4 21.6 18 26.6" w={1.1} o={0.65} />
    <Hi d="M3.4 11.8C9 15 13.6 20 17 25.6C12.6 20.6 8.2 16.4 3.4 13.6Z" o={0.4} />
  </>
);
const elvenUnion: Draw = () => (
  <>
    {elfWing}
    <g transform={mirror}>{elfWing}</g>
    <path d="M14.6 37.4C20 26.8 44 26.8 49.4 37.4C44 48 20 48 14.6 37.4Z" />
    <Sh d="M14.6 37.4C20 48 44 48 49.4 37.4C42 42.6 22 42.6 14.6 37.4Z" o={0.32} />
    <Hi d="M21 33.4C25 31 32 30.2 38 31C32 31.6 26 32.4 21 33.4Z" o={0.5} />
    <Line d="M23.6 35.2H40.4" w={1.6} />
    <Line d="M26 33.2V37.2M29.2 32.8V37.6M32.4 32.8V37.6M35.6 32.8V37.6M38.6 33.2V37.2" w={1.1} />
  </>
);

const gnome: Draw = (c) => (
  <>
    <path d={gearPath(32, 42, 19.4, 14.6, 10, 9) + ' M38.4 42A6.4 6.4 0 1 0 25.6 42A6.4 6.4 0 1 0 38.4 42Z'} fillRule="evenodd" />
    <Sh d="M32 27.4A14.6 14.6 0 0 1 32 56.6Z" o={0.25} />
    <circle cx={32} cy={42} r={10.4} fill="none" stroke={K} strokeWidth={1} strokeOpacity={0.6} />
    <path d="M17.6 25.4C24 20.6 40 20.6 46.4 25.4C40 29.4 24 29.4 17.6 25.4Z" />
    <path d="M22.6 24.4C27 17 31.4 10 37.6 3.6C39.8 2 42.4 3 41.4 5.6C40 11.4 40.2 17.8 41.2 24.4C35 26.6 28.6 26.6 22.6 24.4Z" fill={c.ac('#b71c1c')} />
    <Sh d="M37.6 3.6C39.8 2 42.4 3 41.4 5.6C40 11.4 40.2 17.8 41.2 24.4C38.6 25.2 36 25.6 33.4 25.8C35.4 18.4 36.4 10.8 37.6 3.6Z" o={0.3} />
    <circle cx={40.4} cy={3.8} r={2.4} />
  </>
);

const goblin: Draw = () => (
  <>
    <Bar d="M7 7L17.4 17.4" w={5} color="currentColor" />
    <path d="M7 7L17.4 17.4" stroke={K} strokeWidth={1} strokeDasharray="1 2" />
    <circle cx={6} cy={6} r={3.6} />
    <ellipse cx={21} cy={21} rx={3.8} ry={2.2} transform="rotate(45 21 21)" fill="none" stroke={K} strokeWidth={4.2} />
    <ellipse cx={21} cy={21} rx={3.8} ry={2.2} transform="rotate(45 21 21)" fill="none" stroke="currentColor" strokeWidth={1.8} />
    <ellipse cx={25.6} cy={25.6} rx={3.8} ry={1.4} transform="rotate(-45 25.6 25.6)" />
    <ellipse cx={30} cy={30} rx={3.8} ry={2.2} transform="rotate(45 30 30)" fill="none" stroke={K} strokeWidth={4.2} />
    <ellipse cx={30} cy={30} rx={3.8} ry={2.2} transform="rotate(45 30 30)" fill="none" stroke="currentColor" strokeWidth={1.8} />
    <path d={starPath(41, 41, 19.6, 10, 10, -72)} />
    <circle cx={41} cy={41} r={12} />
    <Sh d="M49.5 32.5A12 12 0 0 1 32.5 49.5C40 50 49 44 49.5 32.5Z" o={0.35} />
    <Hi d="M33 37C34 33.6 37 31 40.6 30.4C38 32.6 36 35 35.2 38Z" o={0.45} />
    <circle cx={44} cy={44} r={1.3} fill={K} stroke="none" />
    <circle cx={38} cy={45.6} r={1} fill={K} stroke="none" />
    <circle cx={45.6} cy={37.6} r={1} fill={K} stroke="none" />
  </>
);

const steam = 'M22 22C19 18 25 15 22 11C20 8 23 6 22 3.6';
const halfling: Draw = (c) => (
  <>
    {[0, 10, 20].map((dx) => (
      <g key={dx} transform={`translate(${dx} ${dx === 10 ? -2 : 0})`}>
        <Bar d={steam} w={1.8} color={c.f} />
      </g>
    ))}
    <path d="M6.6 40H57.4L52.8 52.4C46 55.6 18 55.6 11.2 52.4Z" />
    <Sh d="M6.6 40H57.4L56 44C44 47 20 47 8 44Z" o={0.4} />
    <Sh d="M8 44C20 47 44 47 56 44L52.8 52.4C46 55.6 18 55.6 11.2 52.4Z" o={0.15} />
    <path d="M6.6 40C6.6 30.6 18 25.2 32 25.2C46 25.2 57.4 30.6 57.4 40C50 43.4 14 43.4 6.6 40Z" fill={c.ac(PAL.parchment2)} />
    <Hi d="M12 33C16 29 24 27 32 27C24 28 17 30.4 12 35Z" o={0.45} />
    <path d="M6.6 40C14 43.4 50 43.4 57.4 40" fill="none" stroke={K} strokeWidth={3.4} strokeDasharray="0.1 4.2" />
    <Line d="M20 30.4L17.6 36.6M28 28.6L26.6 38.4M36 28.6L37.4 38.4M44 30.4L46.4 36.6" w={1.8} />
  </>
);

const highElf: Draw = (c) => (
  <>
    <path d="M28 45C30.4 32 40 20.4 60 12.4C58.4 18 56.2 21.2 52.4 24C57 24.2 59 26 59.2 28C55.4 31 51.4 33 47.4 34.2C51 35.2 52.2 37.2 51.4 39.4C44.4 42.4 36.4 44.4 28 45Z" />
    <Line d="M33 40C38 33 45 27 52.4 24M38 41.6C42 38.6 46 36 47.4 34.2M36 34C42 26 48 20 56 15" w={1.1} o={0.6} />
    <Hi d="M31 41C34 32 41 24 54 16C44 23 37 31 33 41Z" o={0.4} />
    <path d="M13.6 43.6C17.6 54.4 44 57.4 54.4 46C46 47.4 30 47.4 13.6 43.6Z" />
    <Sh d="M17 48C26 54 44 55 54.4 46C47 52 28 53 17 48Z" o={0.35} />
    <Bar d="M24.6 46C16.6 38 17.6 27 23.8 21C27.8 17 30 13 26.8 9" w={5.4} color={c.f} />
    <ellipse cx={25.6} cy={8.6} rx={4.8} ry={4} />
    <path d="M21.6 7.4L12.6 11.2L21.6 11Z" fill={c.ac('#d6a83a')} strokeWidth={1.4} />
    <circle cx={25} cy={7.6} r={1.1} fill={K} stroke="none" />
    <Bar d="M7 59C13 56 19 62 25 59S37 56 43 59S53 62 58 59" w={1.4} color={c.f} />
  </>
);

const human: Draw = (c) => (
  <>
    <path d="M21.6 26.4L5.6 17.6L18.4 31.2ZM19.6 33L2.8 31.4L17.6 39.2ZM20.4 40L6.6 45L21 45.6Z" />
    <path d="M30 16L27 2.6L38.4 12.6Z" />
    <path d="M14.4 59C12 47 14 35 20 26.4C26 18 34 13 43 13C48 13 51 15 53 18L49 34C46.6 34.2 44.6 34.2 43.4 33.4C44.4 40.4 40.6 46.4 34.6 50.4C30.6 53.4 28.4 59 28.4 59Z" />
    <path d="M44.6 15.4C53.6 14.2 60.6 20 62.4 28.4C63.2 33 61.4 37.4 58 40.4C58.4 36 56.6 33 52.8 32.4L46.6 35.4Z" fill={c.ac('#d6a83a')} />
    <Sh d="M46.6 35.4L52.8 32.4C56.6 33 58.4 36 58 40.4C61.4 37.4 63.2 33 62.4 28.4C60 31 56 30 52 29.4Z" o={0.4} />
    <Line d="M47.6 29.6C50.6 29.4 53 30 55 31.6" w={1.2} />
    <Sh d="M14.4 59C12 47 14 35 20 26.4C18.4 34 18.4 46 22 59Z" o={0.3} />
    <path d="M35.6 17.6L50.6 21.4L49.6 24.4L36.6 21.4Z" fill={K} />
    <path d="M41 23.2L48 24.6C47.4 27 45.6 28 43.6 27.4C42 27 41 25.4 41 23.2Z" fill={c.ac('#f0c040')} strokeWidth={1} />
    <Line d="M24 30C27 33 30 34 33 33.6M21.6 37C25 40.6 29 42 32 41.6M20.4 44.6C23.6 48 26.4 49 29 49M27 24C29 27 32 28.4 35 28" w={1.2} o={0.6} />
    <Hi d="M22 26C27 19.6 34 15.4 41 15C34 17 28 21 23.4 27.4Z" o={0.4} />
  </>
);

const imperial: Draw = (c) => (
  <>
    <path d="M9.4 45.4L6.8 21.4L19.4 32.4L32 10.4L44.6 32.4L57.2 21.4L54.6 45.4Z" />
    <Sh d="M32 10.4L44.6 32.4L57.2 21.4L54.6 45.4H32Z" o={0.22} />
    <Line d="M19.4 32.4L20.6 44.6M44.6 32.4L43.4 44.6" w={1.1} o={0.55} />
    <Hi d="M9 23.6L18.4 32.6L19.6 36L10.2 28Z" o={0.4} />
    <circle cx={6.8} cy={19.4} r={3.2} />
    <circle cx={57.2} cy={19.4} r={3.2} />
    <circle cx={32} cy={8.4} r={3.4} />
    <path d="M30.6 0.6H33.4V2.6H35.4V5H33.4V5.6H30.6V5H28.6V2.6H30.6Z" strokeWidth={1.2} />
    <rect x={7.6} y={44.6} width={48.8} height={10.4} rx={2.2} />
    <Sh d="M7.6 51H56.4V52.8C56.4 54 55.4 55 54.2 55H9.8C8.6 55 7.6 54 7.6 52.8Z" o={0.3} />
    <path d="M32 46.4L35.4 49.8L32 53.2L28.6 49.8Z" fill={c.ac(PAL.bloodBright)} strokeWidth={1.2} />
    <circle cx={19.4} cy={49.8} r={2.2} fill={c.ac('#2a6fb8')} strokeWidth={1.2} />
    <circle cx={44.6} cy={49.8} r={2.2} fill={c.ac('#2a6fb8')} strokeWidth={1.2} />
  </>
);

const kAxe = (
  <g transform="rotate(-38 32 36)">
    <path d="M30.6 12H33.4V62H30.6Z" />
    <path d="M30.8 9C24 7.6 16.8 4.6 11.6 1.4C8.4 9.8 8.4 20 11.6 28.4C16.8 25 24 22.4 30.8 21.4Z" />
    <Sh d="M30.8 16C24 16.8 17 18.8 10 22.6C10.4 24.6 11 26.6 11.6 28.4C16.8 25 24 22.4 30.8 21.4Z" o={0.35} />
    <Hi d="M13.4 4.4C11.4 10.4 11.2 18 12.8 24.6L11.4 25.4C9.8 18.6 10 11 12 4Z" o={0.5} />
    <path d="M29.8 7.4L32 2.6L34.2 7.4V12H29.8Z" />
  </g>
);
const kHorn = <path d="M19.6 26.4C12.4 24.6 8.2 18 9.4 6.8C12.8 13.4 16.8 16.6 23.4 18.8Z" />;
const khorne: Draw = (c) => (
  <>
    {kAxe}
    <g transform={mirror}>{kAxe}</g>
    {kHorn}
    <g transform={mirror}>{kHorn}</g>
    <path d="M32 17.6C22.4 17.6 17 24.2 17 32.4C17 37.4 19.4 41 23 43V48C23 49.6 24 50.6 25.6 50.6H38.4C40 50.6 41 49.6 41 48V43C44.6 41 47 37.4 47 32.4C47 24.2 41.6 17.6 32 17.6Z" />
    <Sh d="M32 17.6C41.6 17.6 47 24.2 47 32.4C47 37.4 44.6 41 41 43V48C41 49.6 40 50.6 38.4 50.6H32Z" o={0.2} />
    <path d="M20.6 32.4C20.6 29.6 23 28 25.6 28.6C28 29.2 29.4 31 28.6 34C27.8 36.6 25.4 37.6 23.4 37C21.6 36.4 20.6 34.8 20.6 32.4ZM43.4 32.4C43.4 29.6 41 28 38.4 28.6C36 29.2 34.6 31 35.4 34C36.2 36.6 38.6 37.6 40.6 37C42.4 36.4 43.4 34.8 43.4 32.4Z" fill={K} />
    <circle cx={25} cy={33} r={1.4} fill={c.ac('#ff4422')} stroke="none" />
    <circle cx={39} cy={33} r={1.4} fill={c.ac('#ff4422')} stroke="none" />
    <path d="M32 37.6L29.6 42.2H34.4Z" fill={K} strokeWidth={1} />
    <Line d="M27.6 46V50.6M32 46V50.6M36.4 46V50.6" w={1.3} />
    <Line d="M33.4 17.8L32.2 22.4L34.4 25" w={1.1} />
  </>
);

const lizardmen: Draw = (c) => (
  <>
    <path d={starPath(32, 32, 30, 18.4, 12, -90)} />
    <Sh d={starPath(32, 32, 30, 18.4, 12, -90)} o={0.12} />
    <circle cx={32} cy={32} r={18.4} />
    <Hi d="M17 27C19 20 25 15.4 32 15C26 17 21 21 19 28Z" o={0.4} />
    <circle cx={32} cy={32} r={15} fill="none" stroke={K} strokeWidth={1} strokeOpacity={0.55} strokeDasharray="2.4 1.6" />
    <path d="M18.4 32C23.6 24 40.4 24 45.6 32C40.4 40 23.6 40 18.4 32Z" fill={K} />
    <circle cx={32} cy={32} r={6.8} fill={c.ac('#e8b53a')} stroke={K} strokeWidth={1} />
    <ellipse cx={32} cy={32} rx={1.7} ry={6.2} fill={K} stroke="none" />
    <circle cx={34.4} cy={29.4} r={1.2} fill="#fff" fillOpacity={c.shadow ? 0 : 0.85} stroke="none" />
  </>
);

const necro: Draw = (c) => (
  <>
    <circle cx={45} cy={17} r={15} fillOpacity={0.45} />
    <circle cx={50} cy={12} r={2.2} fill={K} fillOpacity={0.2} stroke="none" />
    <circle cx={53} cy={21} r={1.6} fill={K} fillOpacity={0.2} stroke="none" />
    <path d="M23 20.4L11.6 9.6L14.6 29.6L9.6 33.6L16.6 37.6L13.6 42L21.8 46C25 51.4 28 56 32 60.4C36 56 39 51.4 42.2 46L50.4 42L47.4 37.6L54.4 33.6L49.4 29.6L52.4 9.6L41 20.4C37 18.8 27 18.8 23 20.4Z" />
    <Sh d="M32 19.2C35 19.2 38.8 19.6 41 20.4L52.4 9.6L49.4 29.6L54.4 33.6L47.4 37.6L50.4 42L42.2 46C39 51.4 36 56 32 60.4Z" o={0.22} />
    <path d="M14.6 13.6L21.2 20.4L16.6 24.6Z" fill={K} fillOpacity={0.6} strokeWidth={1} />
    <path d="M49.4 13.6L42.8 20.4L47.4 24.6Z" fill={K} fillOpacity={0.6} strokeWidth={1} />
    <path d="M20.4 30.2L29 33.4L27.4 35.8L21.6 33.6ZM43.6 30.2L35 33.4L36.6 35.8L42.4 33.6Z" fill={c.ac('#f3e27a')} strokeWidth={1.2} />
    <Line d="M32 22.4V34M27 38.4C29 44 30.4 48 31 50.6M37 38.4C35 44 33.6 48 33 50.6" w={1.1} o={0.55} />
    <path d="M28.4 50.6C30 49.4 34 49.4 35.6 50.6L32 54.6Z" fill={K} />
  </>
);

const norseHorn = (
  <>
    <path d="M16.6 29.6C8.6 29.4 3.6 22 5 8.4C8.2 16.4 12.4 20.4 19.8 22.2Z" />
    <Line d="M6 14.6L9.4 13.6M7.4 20.2L11.6 18M10.6 24.8L15 21.6" w={1.2} o={0.7} />
    <Hi d="M5.8 11C6.6 15 8 18 10.4 20.4C8.4 18.4 6.8 15.4 6.2 12Z" o={0.5} />
  </>
);
const norse: Draw = () => (
  <>
    {norseHorn}
    <g transform={mirror}>{norseHorn}</g>
    <path d="M14 36C14 22 22 13 32 13C42 13 50 22 50 36Z" />
    <Sh d="M32 13C42 13 50 22 50 36H32Z" o={0.22} />
    <Hi d="M17.6 30C18.4 22.6 22.6 17.4 28 15.6C23.6 19 20.8 24 20.2 30Z" o={0.4} />
    <path d="M30 13.4H34V36H30Z" strokeWidth={1.4} />
    <path d="M16.6 40.4H47.4V46C47.4 50.6 43.4 52.6 39.4 50.6L34.4 47.6V58.6H29.6V47.6L24.6 50.6C20.6 52.6 16.6 50.6 16.6 46Z" />
    <path d="M19.8 43H28.8V45.6C27 48.2 21.6 48.2 19.8 45.6ZM44.2 43H35.2V45.6C37 48.2 42.4 48.2 44.2 45.6Z" fill={K} />
    <rect x={11} y={33.8} width={42} height={6.8} rx={2} />
    {[15.6, 23.8, 40.2, 48.4].map((x) => (
      <circle key={x} cx={x} cy={37.2} r={1.2} fill={K} stroke="none" />
    ))}
  </>
);

const flyWing = (
  <>
    <ellipse cx={17} cy={30} rx={15.6} ry={6.8} transform="rotate(-28 17 30)" fillOpacity={0.55} />
    <Line d="M27 31C20 30 12 27 5 22M26 33C19 34 12 33 6 30" w={1} o={0.55} />
  </>
);
const flyLegs = <path d="M26.6 29L16.6 35L12.6 43.4M27 35L19.4 45.4L18.6 54.4M27.6 25.4L18.6 21.8L15 15.4" />;
const nurgle: Draw = (c) => (
  <>
    {flyWing}
    <g transform={mirror}>{flyWing}</g>
    <g fill="none">
      <g stroke={K} strokeWidth={3.6}>
        {flyLegs}
        <g transform={mirror}>{flyLegs}</g>
      </g>
      <g stroke={c.f} strokeWidth={1.4}>
        {flyLegs}
        <g transform={mirror}>{flyLegs}</g>
      </g>
    </g>
    <ellipse cx={32} cy={44.4} rx={9.4} ry={13.4} />
    <Sh d="M32 31A9.4 13.4 0 0 1 32 57.8Z" o={0.25} />
    <Line d="M23.4 39.4C28.4 41.4 35.6 41.4 40.6 39.4M23 45.4C28.4 47.6 35.6 47.6 41 45.4M24.4 51.2C29 53 35 53 39.6 51.2" w={1.3} />
    <circle cx={27.6} cy={43} r={1.3} fill={K} fillOpacity={0.5} stroke="none" />
    <circle cx={36.4} cy={49} r={1.6} fill={K} fillOpacity={0.5} stroke="none" />
    <ellipse cx={32} cy={27.4} rx={7.6} ry={6.6} />
    <circle cx={32} cy={16.4} r={6.2} />
    <circle cx={26.4} cy={13.6} r={4.6} fill={c.ac('#b71c1c')} />
    <circle cx={37.6} cy={13.6} r={4.6} fill={c.ac('#b71c1c')} />
    <circle cx={25.2} cy={12.2} r={1.2} fill="#fff" fillOpacity={c.shadow ? 0 : 0.6} stroke="none" />
    <circle cx={36.4} cy={12.2} r={1.2} fill="#fff" fillOpacity={c.shadow ? 0 : 0.6} stroke="none" />
    <path d="M32 22.4V25" stroke={K} strokeWidth={1.6} />
  </>
);

const ogre: Draw = () => (
  <g transform="rotate(30 32 34) translate(32 34) scale(0.94) translate(-32 -34)">
    <path d="M22.4 14.4L13.4 11.8L21.8 19.6ZM22.4 25L14.4 27.8L23.6 29.6ZM43.4 13.6L52 9.8L44.4 19.4ZM42.8 24.4L50.8 27.4L41.4 29.4ZM31 4.4L29.4 -2.6L35 3.6Z" />
    <path d="M29.6 62C29.2 52 29.2 44 28.8 36.4C24.4 32.2 21.6 24.6 22.2 16.8C23 8.6 28.2 4 34 4C40.8 4 45.4 10 44.6 18.2C43.8 26 40.2 32.2 35.6 36.4C35.2 44 35 52 34.6 62Z" />
    <Sh d="M34 4C40.8 4 45.4 10 44.6 18.2C43.8 26 40.2 32.2 35.6 36.4C35.2 44 35 52 34.6 62H32.4C32.6 50 33 40 34.4 34C38.6 28 40.4 20 39.6 13C39 8 37 5 34 4Z" o={0.3} />
    <Hi d="M25 17C25.4 11 28.4 7.4 32 6.4C29 9.6 27.6 13.6 27.4 18Z" o={0.4} />
    <Line d="M29.4 47.4L34.8 49M29.4 51.4L34.8 53M29.4 55.4L34.8 57" w={1.4} />
    <Line d="M30 12C29.4 18 30.4 26 31.4 33M37 10C37.6 16 37 22 35 28" w={1} o={0.4} />
    <circle cx={29} cy={22} r={1.3} fill={K} stroke="none" />
    <circle cx={37} cy={17} r={1.3} fill={K} stroke="none" />
  </g>
);

const owaFlag = (
  <>
    <Bar d="M13 61L43 5" w={2.6} color="currentColor" />
    <path d="M43.6 0.6L45.2 6.4L40.8 4.6Z" />
    <path d="M42.4 7.4C48.4 5.6 53.6 9.6 60 7.4L56 13.6L61 19.4C54.6 21.6 49.4 17.6 37.4 17.4Z" />
    <Sh d="M39.4 13.6C46 13.8 51 17 58.4 16.4L61 19.4C54.6 21.6 49.4 17.6 37.4 17.4Z" o={0.3} />
    <Hi d="M43 8.6C47.6 7.6 51 10 55.6 9.4C51 10.8 47.4 9.4 43 10.4Z" o={0.45} />
  </>
);
const oldWorld: Draw = (c) => (
  <>
    <g color={c.f}>{owaFlag}</g>
    <g transform={mirror} color={c.f}>
      {owaFlag}
    </g>
    <circle cx={32} cy={38.6} r={7} />
    <path d={starPath(32, 38.6, 5.4, 2.2, 5)} fill={c.ac(PAL.bloodBright)} strokeWidth={0.9} />
  </>
);

const orc: Draw = (c) => (
  <>
    <path d="M14 24C14 13 22 7 32 7C42 7 50 13 50 24L60.6 19.6L52.4 32.6C51.4 34.4 51 36 51 38C51 50 43 58.4 32 58.4C21 58.4 13 50 13 38C13 36 12.6 34.4 11.6 32.6L3.4 19.6Z" />
    <Sh d="M32 7C42 7 50 13 50 24L60.6 19.6L52.4 32.6C51.4 34.4 51 36 51 38C51 50 43 58.4 32 58.4Z" o={0.2} />
    <Hi d="M18 20C19 13 24.6 9.4 30 9C25 11.4 21.4 15 20 21Z" o={0.4} />
    <path d="M16.4 24.6L30 29.6L32 27.6L34 29.6L47.6 24.6L46.6 28.6L34.6 33.2H29.4L17.4 28.6Z" fill={K} />
    <path d="M20.4 30.6L28.2 33.4L26.8 35.6L21.2 33.8ZM43.6 30.6L35.8 33.4L37.2 35.6L42.8 33.8Z" fill={c.ac('#ff4422')} strokeWidth={1} />
    <path d="M29 39L32 35.4L35 39L33.6 41H30.4Z" strokeWidth={1.4} />
    <path d="M18.6 44C25 48.4 39 48.4 45.4 44C43.4 51.4 38.4 54.6 32 54.6C25.6 54.6 20.6 51.4 18.6 44Z" fill={K} />
    <path d="M22.4 50.6L20.4 37.6L26.4 47.6ZM41.6 50.6L43.6 37.6L37.6 47.6Z" strokeWidth={1.6} />
    <path d="M28 53.6L29.2 50.4L30.6 53.8ZM33.4 53.8L34.8 50.4L36 53.6Z" strokeWidth={0.9} />
  </>
);

const bone = 'M9 29.4C6 26 1.4 28.4 3.6 31.6C1.4 34.8 6 38 9 34.6H55C58 38 62.6 34.8 60.4 31.6C62.6 28.4 58 26 55 29.4Z';
const undead: Draw = () => (
  <>
    <path d={bone} transform="rotate(38 32 34) translate(0 2)" />
    <path d={bone} transform="rotate(-38 32 34) translate(0 2)" />
    <path d="M32 6.6C20 6.6 13 14.6 13 25.2C13 32 16.4 36.6 21 39V46C21 48 22.4 49.4 24.4 49.4H39.6C41.6 49.4 43 48 43 46V39C47.6 36.6 51 32 51 25.2C51 14.6 44 6.6 32 6.6Z" />
    <Sh d="M32 6.6C44 6.6 51 14.6 51 25.2C51 32 47.6 36.6 43 39V46C43 48 41.6 49.4 39.6 49.4H32Z" o={0.2} />
    <Hi d="M17 22C18 15 23 10.6 29 9.6C24 12.6 20.4 16.6 19.4 22.6Z" o={0.45} />
    <path d="M17.6 26.6C17.6 22.8 20.6 20.6 24.2 21.2C27.2 21.8 28.8 24.6 27.8 28.4C27 31.4 24.4 33.2 21.8 32.6C19.4 32 17.6 29.8 17.6 26.6ZM46.4 26.6C46.4 22.8 43.4 20.6 39.8 21.2C36.8 21.8 35.2 24.6 36.2 28.4C37 31.4 39.6 33.2 42.2 32.6C44.6 32 46.4 29.8 46.4 26.6Z" fill={K} />
    <path d="M32 32.6L29.2 38.4H34.8Z" fill={K} />
    <path d="M23 49.4H41V54.6C41 56.4 39.6 57.8 37.8 57.8H26.2C24.4 57.8 23 56.4 23 54.6Z" />
    <Line d="M23.6 50.6H40.4M27.4 46V57.6M32 46V57.6M36.6 46V57.6" w={1.3} />
    <Line d="M36 7L34.4 12.4L37.6 15.6L36 19" w={1.2} />
  </>
);

const skaven: Draw = (c) => (
  <>
    <circle cx={15} cy={15} r={9.6} />
    <circle cx={49} cy={15} r={9.6} />
    <circle cx={15.6} cy={15.6} r={5.4} fill={K} fillOpacity={0.45} strokeWidth={1} />
    <circle cx={48.4} cy={15.6} r={5.4} fill={K} fillOpacity={0.45} strokeWidth={1} />
    <path d="M27 50.4L6 45.4M27 52.4L5 53.4M37 50.4L58 45.4M37 52.4L59 53.4" stroke={K} strokeWidth={1.3} />
    <path d="M30 54H34V60.4H30Z" strokeWidth={1.4} />
    <path d="M32 54V60.4" stroke={K} strokeWidth={0.9} />
    <path d="M32 57C28.4 57 26.6 54.6 25.2 51L16.6 31.4C14 25 18 18.2 25 17.2C29 16.6 35 16.6 39 17.2C46 18.2 50 25 47.4 31.4L38.8 51C37.4 54.6 35.6 57 32 57Z" />
    <Sh d="M32 16.8C34.4 16.8 37 16.9 39 17.2C46 18.2 50 25 47.4 31.4L38.8 51C37.4 54.6 35.6 57 32 57Z" o={0.22} />
    <path d="M25.6 17.2L27.4 11.6L29.6 16.6L32 10.4L34.4 16.6L36.6 11.6L38.4 17.2Z" />
    <path d="M21.4 27.6L29 31.6L27.4 34.2L22.4 31.6ZM42.6 27.6L35 31.6L36.6 34.2L41.6 31.6Z" fill={c.ac('#8cff3a')} strokeWidth={1.1} />
    <path d="M28.8 50.6C30.2 49.4 33.8 49.4 35.2 50.6L32 54Z" fill={K} />
    <Line d="M32 34V48" w={1} o={0.45} />
  </>
);

const snotling: Draw = () => (
  <>
    <path d="M25 34.4C25.4 44 23.4 52 21 58.4H43C40.6 52 38.6 44 39 34.4Z" />
    <Sh d="M32 34.4H39C38.6 44 40.6 52 43 58.4H34C35 50 34 42 32 34.4Z" o={0.2} />
    <ellipse cx={29} cy={44.6} rx={1.3} ry={1.9} fill={K} stroke="none" />
    <ellipse cx={35} cy={44.6} rx={1.3} ry={1.9} fill={K} stroke="none" />
    <path d="M28.6 49.4C30.6 51.4 33.4 51.4 35.4 49.4" fill="none" stroke={K} strokeWidth={1.3} />
    <path d="M7.6 32C7.6 16.6 18.6 6.6 32 6.6C45.4 6.6 56.4 16.6 56.4 32C48 36 16 36 7.6 32Z" />
    <Sh d="M7.6 32C16 36 48 36 56.4 32C56.4 30 56 28 55.6 26.4C46 30.4 18 30.4 8.4 26.4C8 28 7.6 30 7.6 32Z" o={0.3} />
    <Hi d="M13 24C14.6 16 21 10.4 28 9.2C21.4 12.4 16.6 17.4 15 24.6Z" o={0.45} />
    {[
      [20, 19, 3.6],
      [33, 13.4, 3],
      [44.4, 21, 4],
      [29.4, 25, 2.2],
      [12.6, 27.4, 1.8],
    ].map(([x, y, r]) => (
      <circle key={x} cx={x} cy={y} r={r} fill={K} fillOpacity={0.42} strokeWidth={1} />
    ))}
    <path d="M10.6 51.2L9.6 58.4H16.8L15.8 51.2Z" />
    <path d="M3.6 50.4C3.6 44.4 8 40.6 13.2 40.6C18.4 40.6 22.8 44.4 22.8 50.4C17.6 52.2 8.8 52.2 3.6 50.4Z" />
    <circle cx={10} cy={45} r={1.6} fill={K} fillOpacity={0.42} stroke="none" />
    <circle cx={16.4} cy={46.4} r={1.2} fill={K} fillOpacity={0.42} stroke="none" />
    <Line d="M2 58.6H62" w={2} />
  </>
);

const tombKings: Draw = (c) => (
  <>
    <path d="M20.8 15A11.2 13 0 1 0 43.2 15A11.2 13 0 1 0 20.8 15ZM27 16A5 7.4 0 1 1 37 16A5 7.4 0 1 1 27 16Z" fillRule="evenodd" />
    <path d="M8.6 26.4L14.6 28.6H49.4L55.4 26.4V35.8L49.4 33.6H14.6L8.6 35.8Z" />
    <path d="M28.4 33.6H35.6L39.8 59.6H24.2Z" />
    <Sh d="M32 33.6H35.6L39.8 59.6H32ZM32 28.6H49.4L55.4 26.4V35.8L49.4 33.6H32Z" o={0.22} />
    <Sh d="M32 2A11.2 13 0 0 1 43.2 15C43.2 21 40 25.6 35.6 27.4C38.6 24.6 39.4 20 39.2 16C38.8 9 36 4 32 2Z" o={0.2} />
    <Hi d="M23 12C24 7 27.4 4 31 3.6C27.6 6 25.6 9 24.8 13Z" o={0.45} />
    <Line d="M26.2 42H37.8M25.4 50H38.6" w={1.6} />
    <path d="M30 44.6L32 46.8L34 44.6M30.8 53L32 54.6L33.2 53" fill="none" stroke={c.ac('#2a6fb8')} strokeWidth={1.4} />
  </>
);

const underworld: Draw = (c) => (
  <>
    {!c.shadow && (
      <>
        <defs>
          <radialGradient id={`${c.id}-glow`}>
            <stop offset="0" stopColor="#9dff6a" stopOpacity={0.75} />
            <stop offset="0.55" stopColor="#5bd23a" stopOpacity={0.25} />
            <stop offset="1" stopColor="#5bd23a" stopOpacity={0} />
          </radialGradient>
        </defs>
        <circle cx={32} cy={34} r={30} fill={`url(#${c.id}-glow)`} stroke="none" />
      </>
    )}
    <g fill={c.ac('#6fe04f')}>
      <path d="M13.6 28L21.6 34.6L22.4 58.4H13.4L9.4 37.6Z" />
      <Sh d="M13.6 28L9.4 37.6L13.4 58.4H16.6Z" o={0.3} />
      <path d="M50.6 24.4L55.4 35.6L52.4 58.4H43.4L42.6 33.6Z" />
      <Sh d="M50.6 24.4L55.4 35.6L52.4 58.4H48.4Z" o={0.35} />
      <path d="M32 3L41.4 17.6L38.4 58.4H25.6L22.6 17.6Z" />
      <Sh d="M32 3L41.4 17.6L38.4 58.4H32Z" o={0.35} />
      <path d="M32 3L22.6 17.6L32 22L41.4 17.6Z" fill="#fff" fillOpacity={c.shadow ? 0 : 0.35} strokeWidth={1.2} />
      <Line d="M32 22V58" w={1} o={0.5} />
    </g>
    <path d="M5 59.4C7 54 12 52.6 16 55C18 51.6 24 51.6 26 55C30 53 34 53 38 55.4C41 52 47 52 49 55.4C53 53 58 54.6 59.4 59.4Z" fill={c.f} />
  </>
);

const vampire: Draw = (c) => (
  <>
    <g transform="translate(32 27) scale(1.06) translate(-32 -24)">
      <path d="M32 22C26 15 14 12 3 15C6 18 7.6 22 7.6 27C11 25 15.6 26 17.6 30.6C20 28.6 24 29 26 33C28 31 30.6 32 32 36C33.4 32 36 31 38 33C40 29 44 28.6 46.4 30.6C48.4 26 53 25 56.4 27C56.4 22 58 18 61 15C50 12 38 15 32 22Z" />
      <Line d="M28 22.6L8 16.6M28 24.4L17.6 30.6M29 25.6L26 33M36 22.6L56 16.6M36 24.4L46.4 30.6M35 25.6L38 33" w={1.1} o={0.6} />
      <Sh d="M32 22C38 15 50 12 61 15C58 18 56.4 22 56.4 27C53 25 48.4 26 46.4 30.6C44 28.6 40 29 38 33C36 31 33.4 32 32 36Z" o={0.2} />
      <ellipse cx={32} cy={28.6} rx={4.6} ry={7.6} />
      <path d="M32 24C28.6 24 27 21.6 27 19.2L25.4 11.4L29.4 15H34.6L38.6 11.4L37 19.2C37 21.6 35.4 24 32 24Z" />
      <circle cx={30} cy={19} r={0.95} fill={c.ac('#ff3a2a')} stroke="none" />
      <circle cx={34} cy={19} r={0.95} fill={c.ac('#ff3a2a')} stroke="none" />
    </g>
    <path d="M17 43.6C23 47.4 41 47.4 47 43.6C46.4 47 41 49.4 32 49.4C23 49.4 17.6 47 17 43.6Z" fill={c.ac('#7a0f16')} strokeWidth={1.6} />
    <path d="M22.4 46.6C23.6 51 25 55.4 27 60C28.6 55.4 29.4 51.2 29.6 47.8ZM41.6 46.6C40.4 51 39 55.4 37 60C35.4 55.4 34.6 51.2 34.4 47.8Z" />
    <Hi d="M23.8 48C24.6 51 25.4 53.6 26.6 56.6C26 53.6 25.6 51 25.4 48.2Z" o={0.5} />
  </>
);

const leaf = 'M32 3C45 13 50.4 28 45.4 43C42.4 51 37 55.4 32 58.4C27 55.4 21.6 51 18.6 43C13.6 28 19 13 32 3Z';
const leafVeins = 'M32 8V60M32 20L25 14.6M32 20L39 14.6M32 30L21.6 23.4M32 30L42.4 23.4M32 40L22.4 34.6M32 40L41.6 34.6M32 49L25.4 44.6M32 49L38.6 44.6';
const woodElf: Draw = () => (
  <>
    <g transform="rotate(-48 32 40) translate(-6 12) scale(0.62) ">
      <path d={leaf} />
      <Sh d="M32 3C45 13 50.4 28 45.4 43C42.4 51 37 55.4 32 58.4Z" o={0.3} />
      <Line d={leafVeins} w={1.6} o={0.6} />
    </g>
    <g transform="rotate(22 32 32)">
      <path d={leaf} />
      <Sh d="M32 3C45 13 50.4 28 45.4 43C42.4 51 37 55.4 32 58.4Z" o={0.25} />
      <Hi d="M22 28C23 19 26.6 12 31 7.4C27.6 13 25.4 20 24.6 28Z" o={0.4} />
      <Line d={leafVeins} w={1.3} o={0.65} />
      <Bar d="M32 58.4V63" w={2} color="currentColor" />
    </g>
  </>
);

const frogLegs = (
  <>
    <path d="M21 43.6C11 41.6 5 47.6 8 53.6L3.4 57.6L9.6 57L11.4 60.6L13.8 55.4C17.6 53.4 21.6 52.4 23.8 50.4Z" />
    <path d="M22.4 29.4C14.4 29.6 10.6 25 11.4 19L7 16.4L12.2 16.2L12.8 11.8L15 16.6C17 21.6 20 24 25 25Z" />
  </>
);
const slann: Draw = (c) => (
  <>
    {frogLegs}
    <g transform={mirror}>{frogLegs}</g>
    <path d="M32 17C42.6 17 46.6 25.6 46.6 35.6C46.6 47 40.6 54.4 32 54.4C23.4 54.4 17.4 47 17.4 35.6C17.4 25.6 21.4 17 32 17Z" />
    <Sh d="M32 17C42.6 17 46.6 25.6 46.6 35.6C46.6 47 40.6 54.4 32 54.4Z" o={0.22} />
    <Hi d="M21 30C21.6 24 25 20 29.6 19C26 22 24 26 23.4 31Z" o={0.4} />
    <circle cx={28} cy={36.6} r={2} fill={K} fillOpacity={0.35} stroke="none" />
    <circle cx={36.6} cy={41} r={2.6} fill={K} fillOpacity={0.35} stroke="none" />
    <circle cx={30.6} cy={46.4} r={1.6} fill={K} fillOpacity={0.35} stroke="none" />
    <circle cx={24} cy={17.6} r={6.2} />
    <circle cx={40} cy={17.6} r={6.2} />
    <ellipse cx={24} cy={17.6} rx={3.4} ry={2.2} fill={c.ac('#e8b53a')} stroke={K} strokeWidth={1} />
    <ellipse cx={40} cy={17.6} rx={3.4} ry={2.2} fill={c.ac('#e8b53a')} stroke={K} strokeWidth={1} />
    <rect x={22.2} y={17} width={3.6} height={1.2} fill={K} stroke="none" />
    <rect x={38.2} y={17} width={3.6} height={1.2} fill={K} stroke="none" />
    <path d="M23 26.4C27.4 29.6 36.6 29.6 41 26.4" fill="none" stroke={K} strokeWidth={1.4} />
  </>
);

const generic: Draw = () => (
  <g transform="rotate(-35 32 32)">
    <path d="M9 29L0.4 32L9 35ZM55 29L63.6 32L55 35ZM19.4 21.4L17.6 12.6L25 19.6ZM38.6 19.6L46.4 12.6L44.6 21.4ZM19.4 42.6L17.6 51.4L25 44.4ZM38.6 44.4L46.4 51.4L44.6 42.6Z" />
    <path d="M7.6 32C15.6 15.4 48.4 15.4 56.4 32C48.4 48.6 15.6 48.6 7.6 32Z" />
    <Sh d="M7.6 32C15.6 48.6 48.4 48.6 56.4 32C46 41 18 41 7.6 32Z" o={0.32} />
    <Hi d="M16 26.4C22 22 34 21 42 22.4C33 22.6 24 24 16 26.4Z" o={0.45} />
    <Line d="M22 28.6H42" w={1.8} />
    <Line d="M25 25.6V31.6M29 25.2V32M33 25.2V32M37 25.2V32M40.4 25.6V31.6" w={1.3} />
  </g>
);


/* Heraldic charges for designed crests (not tied to a race). */
const star: Draw = () => (
  <>
    <path d={starPath(32, 33, 27, 11.5, 5)} />
    <Hi d={starPath(32, 33, 12, 5, 5)} o={0.25} />
  </>
);
const crown: Draw = (c) => (
  <>
    <path d="M9 44L5 16L19.5 29L32 9L44.5 29L59 16L55 44Z" />
    <path d="M9 44H55V54H9Z" />
    <Sh d="M9 49H55V54H9Z" o={0.3} />
    <circle cx={5} cy={16} r={3.6} /><circle cx={32} cy={9} r={3.6} /><circle cx={59} cy={16} r={3.6} />
    <circle cx={20} cy={49} r={2.6} fill={c.ac('#b71c1c')} strokeWidth={1.2} />
    <circle cx={32} cy={49} r={2.6} fill={c.ac('#2a5fae')} strokeWidth={1.2} />
    <circle cx={44} cy={49} r={2.6} fill={c.ac('#b71c1c')} strokeWidth={1.2} />
  </>
);
const skull: Draw = () => (
  <>
    <path d="M32 7C17 7 9 17.5 9 30C9 37.6 12.8 42.4 18 44.6V52C18 55.4 20.6 58 24 58H40C43.4 58 46 55.4 46 52V44.6C51.2 42.4 55 37.6 55 30C55 17.5 47 7 32 7Z" />
    <Hi d="M16 24C18 15 26 11 33 11C25 13 19 18 16 24Z" o={0.4} />
    <ellipse cx={22.5} cy={30.5} rx={6.2} ry={6.8} fill={K} stroke="none" />
    <ellipse cx={41.5} cy={30.5} rx={6.2} ry={6.8} fill={K} stroke="none" />
    <path d="M32 37L27.6 45H36.4Z" fill={K} stroke="none" />
    <Line d="M25.5 50.5V58M32 50.5V58M38.5 50.5V58" w={1.8} />
  </>
);
const axe = (c: EmblemCtx) => (
  <>
    <Bar d="M13 59L47 11" w={4.2} color={c.f} />
    <path d="M37.6 7.8C45.6 1.6 58.4 5 61 17.4C57.4 15 53.4 15.6 50.6 19.8C48.6 15.4 43.6 11.4 37.6 7.8Z" />
    <Sh d="M50.6 19.8C53.4 15.6 57.4 15 61 17.4C57 17.4 54 18.4 50.6 19.8Z" o={0.35} />
  </>
);
const axes: Draw = (c) => (
  <>
    <g>{axe(c)}</g>
    <g transform={mirror}>{axe(c)}</g>
  </>
);
const bolt: Draw = () => (
  <>
    <path d="M39 3L13 36.5H29.5L22.5 61L51 25.5H34.5L43.5 3Z" />
    <Hi d="M39 3L16.5 32.5H21L41 5.5Z" o={0.35} />
  </>
);
const none: Draw = () => null;

export const EMBLEMS: Record<string, Draw> = {
  amazon,
  'black-orc': blackOrc,
  bretonnian,
  'chaos-chosen': chaosChosen,
  'chaos-dwarf': chaosDwarf,
  'chaos-renegade': chaosRenegade,
  'dark-elf': darkElf,
  dwarf,
  'elven-union': elvenUnion,
  gnome,
  goblin,
  halfling,
  'high-elf': highElf,
  human,
  'imperial-nobility': imperial,
  khorne,
  lizardmen,
  'necromantic-horror': necro,
  norse,
  nurgle,
  ogre,
  'old-world-alliance': oldWorld,
  orc,
  'shambling-undead': undead,
  skaven,
  snotling,
  'tomb-kings': tombKings,
  'underworld-denizens': underworld,
  vampire,
  'wood-elf': woodElf,
  slann,
};

/** Every emblem a designed crest can carry: race emblems first, then the heraldic extras. */
export const CHARGES: Record<string, Draw> = { ...EMBLEMS, ball: generic, star, crown, skull, axes, bolt, none };

/**
 * The emblem with a soft drop shadow, as SVG children for a 64x64 box.
 * `sw` is the outline width (thicker reads better at small sizes).
 */
export function EmblemLayers({ rosterId, color, id, sw = 2.4, shadow = true }: { rosterId: string; color: string; id: string; sw?: number; shadow?: boolean }) {
  const draw = CHARGES[rosterId] ?? generic;
  const main: EmblemCtx = { f: color, ac: (x) => x, id, shadow: false };
  const shade: EmblemCtx = { f: K, ac: () => K, id, shadow: true };
  return (
    <>
      {shadow && (
        <g transform="translate(1.4 2)" fill={K} stroke={K} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" opacity={0.5} color={K}>
          {draw(shade)}
        </g>
      )}
      <g fill={color} stroke={K} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" color={color}>
        {draw(main)}
      </g>
    </>
  );
}
