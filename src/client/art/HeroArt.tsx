import type { CSSProperties, ReactNode } from 'react';
import { SpikedBallGroup } from './Football.tsx';
import { PAL, rng, useSvgId } from './svgUtil.ts';

/* ------------------------------------------------------------------------------------------------
 * HeroArt: a floodlit night stadium, 1600x420, sliced to fill its box. The focal point (the clash
 * and the loose ball) sits in the middle ~700px so it survives a narrow phone crop.
 * ---------------------------------------------------------------------------------------------- */

const W = 1600;
const H = 420;
const HORIZON = 298; // far edge of the pitch
const FEET = 368; // where the players stand
const CLASH_X = 806;
const CLASH_Y = FEET - 132;

const TOWERS = [120, 470, 1130, 1480];

// stars
const STARS = (() => {
  const r = rng(7);
  return Array.from({ length: 110 }, () => ({ x: r() * W, y: r() * 150, s: 0.4 + r() * 1.3, o: 0.25 + r() * 0.6 }));
})();

// crowd tile, generated once: two staggered rows of heads, shoulders and the odd raised arm
const TILE_W = 168;
const TILE_H = 30;
const CROWD = (() => {
  const r = rng(42);
  const heads: Array<{ x: number; y: number; r: number; arm: number; lit: boolean }> = [];
  for (let row = 0; row < 2; row++) {
    for (let x = row * 5 + 3; x < TILE_W; x += 8.5 + r() * 3.5) {
      heads.push({ x, y: row * 15 + 6 + r() * 2.4, r: 2.7 + r() * 1.1, arm: r() < 0.18 ? (r() < 0.5 ? -1 : 1) : 0, lit: r() < 0.35 });
    }
  }
  return heads;
})();

// banners waved in the stands
const FLAGS = (() => {
  const r = rng(99);
  const cols = [PAL.blood, PAL.gold, PAL.parchment, PAL.bloodBright, PAL.turf, '#2a4f9c'];
  return Array.from({ length: 22 }, (_, i) => ({
    x: 40 + i * 72 + r() * 40,
    y: 196 + r() * 52,
    c: cols[Math.floor(r() * cols.length)],
    lean: -10 + r() * 20,
    h: 22 + r() * 16,
  }));
})();

// pitch stripes in perspective
const STRIPES = 22;
const farX = (i: number) => -150 + (i * (W + 300)) / STRIPES;
const nearX = (i: number) => -1100 + (i * (W + 2200)) / STRIPES;
const lerpX = (i: number, y: number) => {
  const t = (y - HORIZON) / (H - HORIZON);
  return farX(i) + (nearX(i) - farX(i)) * t;
};
const GRID_Y = [306, 315, 326, 339, 355, 374, 397, 424];

// Armoured player built from chunky parts (feet at 0,0, facing right, ~195 tall, shoulder-charging).
function Figure({ body, plate, horns, detail }: { body: string; plate: string; horns: boolean; detail?: string }) {
  const limb = { fill: 'none', stroke: body, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <>
      {/* back arm */}
      <path d="M26 -146L2 -122L16 -102" {...limb} strokeWidth={17} />
      {/* back leg + boot */}
      <path d="M2 -92L-28 -54L-48 -18" {...limb} strokeWidth={25} />
      <path d="M-68 0L-66 -16L-56 -26L-38 -20L-28 -6L-24 0Z" fill={body} />
      {/* torso */}
      <path d="M6 -96L42 -146" {...limb} strokeWidth={52} />
      <path d="M-14 -100L22 -90L26 -76L-10 -82Z" fill={plate} />
      {/* front leg + boot */}
      <path d="M14 -92L44 -60L36 -18" {...limb} strokeWidth={27} />
      <path d="M20 0L22 -20L46 -24L64 -8L66 0Z" fill={body} />
      <path d="M33 -72L52 -64L48 -46L32 -52Z" fill={plate} />
      {/* back pauldron with spikes */}
      <path d="M8 -172L2 -192L18 -178ZM22 -182L22 -204L34 -184ZM38 -184L44 -204L48 -182Z" fill={plate} />
      <ellipse cx={28} cy={-164} rx={30} ry={21} transform="rotate(-18 28 -164)" fill={plate} />
      {/* helmet */}
      {horns ? (
        <path d="M72 -190C64 -204 52 -212 38 -216C48 -206 54 -196 58 -186ZM90 -188C96 -202 96 -212 92 -222C102 -212 106 -200 102 -184Z" fill={plate} />
      ) : (
        <path d="M64 -192L74 -212L84 -192Z" fill={plate} />
      )}
      <circle cx={80} cy={-176} r={19} fill={plate} />
      <path d="M82 -192C94 -190 102 -180 102 -170L100 -158H84Z" fill={body} />
      {/* front pauldron */}
      <ellipse cx={62} cy={-146} rx={24} ry={17} transform="rotate(-22 62 -146)" fill={plate} />
      {/* forearm tucked across, fist */}
      <path d="M66 -136L84 -112L104 -122" {...limb} strokeWidth={17} />
      <circle cx={106} cy={-124} r={11} fill={plate} />
      {detail && (
        <g fill="none" stroke={detail} strokeLinecap="round">
          <path d="M-2 -176C8 -186 26 -192 46 -186" strokeWidth={3} strokeOpacity={0.55} />
          <path d="M44 -156C52 -162 66 -164 78 -158" strokeWidth={2.6} strokeOpacity={0.55} />
          <path d="M64 -186C68 -192 76 -196 84 -195" strokeWidth={2.6} strokeOpacity={0.6} />
          <path d="M88 -180V-160M94 -178V-162" strokeWidth={1.6} strokeOpacity={0.35} />
          <path d="M98 -132C102 -136 108 -136 112 -132" strokeWidth={2} strokeOpacity={0.5} />
          <path d="M-8 -96C4 -92 16 -90 24 -86" strokeWidth={2} strokeOpacity={0.3} />
        </g>
      )}
    </>
  );
}

function Player({ x, s, flip, horns, rim }: { x: number; s: number; flip: boolean; horns: boolean; rim: string }) {
  const sx = flip ? -s : s;
  return (
    <g transform={`translate(${x} ${FEET}) scale(${sx} ${s})`}>
      <g transform="translate(-3.5 -3)">
        <Figure body={rim} plate={rim} horns={horns} />
      </g>
      <Figure body="#120e0b" plate="#211a14" horns={horns} detail={rim} />
    </g>
  );
}

function Tower({ x, id }: { x: number; id: string }) {
  const braces: string[] = [];
  for (let y = 300; y > 70; y -= 26) {
    const t1 = (300 - y) / 240;
    const t2 = (300 - (y - 26)) / 240;
    const l1 = x - 26 + 14 * t1;
    const r1 = x + 26 - 14 * t1;
    const l2 = x - 26 + 14 * t2;
    const r2 = x + 26 - 14 * t2;
    braces.push(`M${l1} ${y}L${r2} ${y - 26}M${r1} ${y}L${l2} ${y - 26}M${l1} ${y}H${r1}`);
  }
  const lamps: Array<[number, number]> = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) lamps.push([x - 30 + c * 20, 30 + r * 18]);
  return (
    <g>
      <circle cx={x} cy={40} r={170} fill={`url(#${id}-glow)`} />
      <path d={`M${x - 26} 300L${x - 12} 60M${x + 26} 300L${x + 12} 60`} stroke="#0b0908" strokeWidth={4} />
      <path d={braces.join('')} stroke="#0b0908" strokeWidth={1.6} fill="none" />
      <rect x={x - 44} y={18} width={88} height={42} rx={3} fill="#0d0b09" stroke="#3a2f24" strokeWidth={1.5} />
      {lamps.map(([lx, ly]) => (
        <g key={`${lx}-${ly}`}>
          <circle cx={lx} cy={ly} r={11} fill="#fff1c4" opacity={0.35} />
          <circle cx={lx} cy={ly} r={7} fill="#fffaf0" />
        </g>
      ))}
    </g>
  );
}

export interface HeroArtProps {
  className?: string;
  /** CSS height of the banner (number = px). Default 320. */
  height?: number | string;
  style?: CSSProperties;
  title?: string;
}

/** Wide night-stadium banner. Fills its container's width; crop is centred. */
export function HeroArt({ className, height = 320, style, title }: HeroArtProps) {
  const id = useSvgId('hero');
  const pitchPoly = `M${farX(0)} ${HORIZON}L${farX(STRIPES)} ${HORIZON}L${nearX(STRIPES)} ${H}L${nearX(0)} ${H}Z`;
  const beams = TOWERS.flatMap((tx) => {
    const target = 800 + (tx - 800) * 0.25;
    return [
      `M${tx - 30} 50L${tx + 30} 50L${target + 260} ${H}L${target - 260} ${H}Z`,
    ];
  });

  return (
    <svg
      className={className}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      width="100%"
      height={height}
      style={{ display: 'block', ...style }}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#05060b" />
          <stop offset="0.45" stopColor="#141019" />
          <stop offset="0.72" stopColor="#2b1c17" />
          <stop offset="1" stopColor="#3a2418" />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor="#fff3cf" stopOpacity={0.75} />
          <stop offset="0.18" stopColor="#ffe2a0" stopOpacity={0.35} />
          <stop offset="0.5" stopColor="#d6a83a" stopOpacity={0.1} />
          <stop offset="1" stopColor="#d6a83a" stopOpacity={0} />
        </radialGradient>
        <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff6dc" stopOpacity={0.38} />
          <stop offset="0.6" stopColor="#fff0c8" stopOpacity={0.1} />
          <stop offset="1" stopColor="#fff0c8" stopOpacity={0.04} />
        </linearGradient>
        <linearGradient id={`${id}-stand`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2c221b" />
          <stop offset="1" stopColor="#120e0b" />
        </linearGradient>
        <pattern id={`${id}-crowd`} width={TILE_W} height={TILE_H} patternUnits="userSpaceOnUse" y={4}>
          {CROWD.map((h, i) => (
            <g key={i}>
              {h.arm !== 0 && (
                <>
                  <path d={`M${h.x + h.arm * 2.5} ${h.y + 4}L${h.x + h.arm * 6} ${h.y - 7}`} stroke="#0c0a08" strokeWidth={2.4} strokeLinecap="round" />
                  <circle cx={h.x + h.arm * 6.2} cy={h.y - 8} r={1.8} fill="#0c0a08" />
                </>
              )}
              <path d={`M${h.x - h.r * 2} ${h.y + 14}C${h.x - h.r * 2} ${h.y + 4} ${h.x + h.r * 2} ${h.y + 4} ${h.x + h.r * 2} ${h.y + 14}Z`} fill="#0c0a08" />
              <circle cx={h.x} cy={h.y} r={h.r} fill="#0c0a08" />
              {h.lit && <path d={`M${h.x - h.r * 0.8} ${h.y - h.r * 0.5}A${h.r} ${h.r} 0 0 1 ${h.x + h.r * 0.8} ${h.y - h.r * 0.5}`} fill="none" stroke="#c9a060" strokeOpacity={0.55} strokeWidth={1} />}
            </g>
          ))}
        </pattern>
        <radialGradient id={`${id}-pitchlight`} cx="0.5" cy="0.35" r="0.6">
          <stop offset="0" stopColor="#f4ffd8" stopOpacity={0.28} />
          <stop offset="0.5" stopColor="#f4ffd8" stopOpacity={0.06} />
          <stop offset="1" stopColor="#000" stopOpacity={0.55} />
        </radialGradient>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e1813" />
          <stop offset="1" stopColor="#0a0807" />
        </linearGradient>
        <radialGradient id={`${id}-flash`}>
          <stop offset="0" stopColor="#fffbe8" stopOpacity={1} />
          <stop offset="0.25" stopColor="#ffe08a" stopOpacity={0.8} />
          <stop offset="1" stopColor="#d6a83a" stopOpacity={0} />
        </radialGradient>
        <linearGradient id={`${id}-trail`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff6dc" stopOpacity={0.9} />
          <stop offset="1" stopColor="#fff6dc" stopOpacity={0} />
        </linearGradient>
        <linearGradient id={`${id}-vignette`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity={0.75} />
          <stop offset="0.2" stopColor="#000" stopOpacity={0} />
          <stop offset="0.8" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor="#000" stopOpacity={0.75} />
        </linearGradient>
        <linearGradient id={`${id}-floor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity={0} />
          <stop offset="0.7" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor="#000" stopOpacity={0.6} />
        </linearGradient>
        <clipPath id={`${id}-standclip`}>
          <path d="M0 178Q800 128 1600 178V292H0Z" />
        </clipPath>
      </defs>

      {/* sky */}
      <rect width={W} height={H} fill={`url(#${id}-sky)`} />
      {STARS.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.s} fill="#fff6e0" opacity={s.o} />
      ))}
      <circle cx={1290} cy={74} r={22} fill="#efe2c0" opacity={0.18} />
      <circle cx={1296} cy={70} r={20} fill="#05060b" opacity={0.16} />

      {/* floodlights */}
      {TOWERS.map((x) => (
        <Tower key={x} x={x} id={id} />
      ))}

      {/* the stands */}
      <path d="M0 178Q800 128 1600 178V292H0Z" fill={`url(#${id}-stand)`} />
      <g clipPath={`url(#${id}-standclip)`}>
        <rect x={0} y={150} width={W} height={150} fill={`url(#${id}-crowd)`} />
        {[196, 214, 232, 250, 268].map((y) => (
          <path key={y} d={`M0 ${y + 10}Q800 ${y - 40 + (y - 196) * 0.55} 1600 ${y + 10}`} stroke="#4a3a2c" strokeOpacity={0.35} strokeWidth={1} fill="none" />
        ))}
        {FLAGS.map((f, i) => (
          <g key={i} transform={`translate(${f.x} ${f.y}) rotate(${f.lean})`}>
            <path d={`M0 0V${-f.h - 6}`} stroke="#0c0a08" strokeWidth={1.8} />
            <path d={`M0 ${-f.h - 6}C8 ${-f.h - 10} 14 ${-f.h - 2} 24 ${-f.h - 6}L20 ${-f.h + 2}L24 ${-f.h + 8}C14 ${-f.h + 10} 8 ${-f.h + 2} 0 ${-f.h + 6}Z`} fill={f.c} stroke={PAL.ink} strokeWidth={1} />
            <path d={`M0 ${-f.h + 1}C8 ${-f.h - 2} 14 ${-f.h + 6} 22 ${-f.h + 3}`} stroke="#000" strokeOpacity={0.25} strokeWidth={3} fill="none" />
          </g>
        ))}
      </g>
      {/* roof edge with rim light */}
      <path d="M0 178Q800 128 1600 178" fill="none" stroke="#0b0908" strokeWidth={8} />
      <path d="M0 175Q800 125 1600 175" fill="none" stroke="#c9a060" strokeOpacity={0.45} strokeWidth={1.5} />
      {/* hanging drop banners */}
      {[250, 600, 1000, 1350].map((x, i) => {
        const top = 178 - (1 - Math.pow((x - 800) / 800, 2)) * 25 - 4;
        return (
          <g key={x} transform={`translate(${x} ${top})`}>
            <path d="M-24 0H24V66L0 54L-24 66Z" fill={i % 2 ? PAL.blood : '#6e0f0f'} stroke={PAL.ink} strokeWidth={2} />
            <path d="M-24 0H24V8H-24Z" fill={PAL.brass} stroke={PAL.ink} strokeWidth={1.5} />
            <path d="M-18 10V58M18 10V58" stroke={PAL.gold} strokeOpacity={0.7} strokeWidth={1.5} />
            <circle cx={0} cy={30} r={11} fill="none" stroke={PAL.gold} strokeWidth={2} />
            <path d="M-6 30C-3 24 3 24 6 30C3 36 -3 36 -6 30Z" fill={PAL.gold} />
            <path d="M-24 0H0V66L-24 66Z" fill="#fff" opacity={0.06} />
          </g>
        );
      })}

      {/* pitch-side wall */}
      <path d={`M0 284H${W}V${HORIZON + 2}H0Z`} fill="#17120e" />
      {Array.from({ length: 17 }, (_, i) => (
        <g key={i}>
          <rect x={i * 100 - 20} y={286} width={92} height={11} fill={i % 3 === 0 ? '#5e0e0e' : i % 3 === 1 ? '#231c16' : '#2e2419'} stroke="#0b0908" strokeWidth={1.4} />
          <path d={`M${i * 100 - 16} 287.5H${i * 100 + 68}`} stroke="#fff" strokeOpacity={0.12} />
          <circle cx={i * 100 - 15} cy={291.5} r={1.4} fill={PAL.brass} />
          <circle cx={i * 100 + 67} cy={291.5} r={1.4} fill={PAL.brass} />
        </g>
      ))}
      <path d={`M0 284H${W}`} stroke={PAL.brass} strokeOpacity={0.6} strokeWidth={1.5} />

      {/* pitch */}
      <path d={pitchPoly} fill={PAL.turfDark} />
      {Array.from({ length: STRIPES }, (_, i) =>
        i % 2 === 0 ? (
          <path key={i} d={`M${farX(i)} ${HORIZON}L${farX(i + 1)} ${HORIZON}L${nearX(i + 1)} ${H}L${nearX(i)} ${H}Z`} fill={PAL.turf} />
        ) : null,
      )}
      {/* end zone */}
      <path d={`M${farX(0)} ${HORIZON}L${farX(STRIPES)} ${HORIZON}L${lerpX(STRIPES, 312)} 312L${lerpX(0, 312)} 312Z`} fill={PAL.blood} opacity={0.45} />
      {/* faint square grid */}
      <g stroke={PAL.chalk} strokeOpacity={0.1} strokeWidth={1} fill="none">
        {Array.from({ length: STRIPES + 1 }, (_, i) => (
          <path key={i} d={`M${farX(i)} ${HORIZON}L${nearX(i)} ${H}`} />
        ))}
        {GRID_Y.map((y) => (
          <path key={y} d={`M0 ${y}H${W}`} />
        ))}
      </g>
      {/* chalk lines */}
      <g stroke={PAL.chalk} strokeLinecap="round" fill="none" opacity={0.85}>
        <path d={`M${lerpX(3, HORIZON)} ${HORIZON}L${nearX(3)} ${H}M${lerpX(STRIPES - 3, HORIZON)} ${HORIZON}L${nearX(STRIPES - 3)} ${H}`} strokeWidth={2.4} />
        <path d={`M${lerpX(3, 312)} 312L${lerpX(STRIPES - 3, 312)} 312`} strokeWidth={2.6} />
        <path d={`M${lerpX(3, 355)} 355L${lerpX(STRIPES - 3, 355)} 355`} strokeWidth={3.2} strokeDasharray="22 6" />
        <path d={`M${lerpX(3, HORIZON + 1)} ${HORIZON + 1}L${lerpX(STRIPES - 3, HORIZON + 1)} ${HORIZON + 1}`} strokeWidth={1.6} />
      </g>
      <rect x={0} y={HORIZON} width={W} height={H - HORIZON} fill={`url(#${id}-pitchlight)`} />
      {/* mist over the grass */}
      <rect x={0} y={270} width={W} height={60} fill="#fff6dc" opacity={0.05} />

      {/* light beams */}
      {beams.map((d, i) => (
        <path key={i} d={d} fill={`url(#${id}-beam)`} style={{ mixBlendMode: 'screen' }} />
      ))}

      {/* players clashing */}
      <ellipse cx={714} cy={FEET + 2} rx={86} ry={9} fill="#000" opacity={0.55} />
      <ellipse cx={904} cy={FEET + 2} rx={92} ry={9} fill="#000" opacity={0.55} />
      <circle cx={CLASH_X} cy={CLASH_Y} r={80} fill={`url(#${id}-flash)`} opacity={0.8} />
      <Player x={CLASH_X - 104 * 0.92} s={0.92} flip={false} horns={false} rim="#efcf86" />
      <Player x={CLASH_X + 104 * 1} s={1} flip horns rim="#f6dfa8" />
      <g stroke="#fff4d0" strokeWidth={2.4} strokeLinecap="round" opacity={0.9} transform={`translate(${CLASH_X} ${CLASH_Y})`}>
        <path d="M0 -26L-4 -50M12 -20L32 -38M-12 -20L-32 -34M16 -4L42 -2M-16 -2L-40 2M6 14L16 34M-8 14L-18 32" />
      </g>
      {/* chalk dust kicked up */}
      {Array.from({ length: 26 }, (_, i) => {
        const r = rng(500 + i);
        return <circle key={i} cx={600 + r() * 420} cy={FEET - 4 - r() * 26} r={0.8 + r() * 2.2} fill={PAL.chalk} opacity={0.15 + r() * 0.35} />;
      })}

      {/* the loose ball */}
      <g opacity={0.85}>
        {[
          [905, 128, 845, 140, 5],
          [910, 144, 858, 160, 3.5],
          [904, 112, 852, 118, 3],
          [922, 158, 884, 176, 2.2],
        ].map(([x1, y1, x2, y2, w], i) => (
          <path key={i} d={`M${x1} ${y1}L${x2} ${y2}`} stroke={`url(#${id}-trail)`} strokeWidth={w} strokeLinecap="round" />
        ))}
      </g>
      <circle cx={948} cy={108} r={64} fill={`url(#${id}-glow)`} opacity={0.6} />
      <SpikedBallGroup transform="translate(948 108) scale(1.45) rotate(-15)" />

      {/* framing */}
      <rect width={W} height={H} fill={`url(#${id}-vignette)`} />
      <rect width={W} height={H} fill={`url(#${id}-floor)`} />
    </svg>
  );
}

/** Thin decorative turf strip with a chalk line and yard ticks, for section headers. Fills its width. */
export function PitchStrip({ className, height = 14, style }: { className?: string; height?: number; style?: CSSProperties }) {
  const id = useSvgId('strip');
  const h = height;
  return (
    <svg className={className} width="100%" height={h} style={{ display: 'block', ...style }} aria-hidden>
      <defs>
        <pattern id={`${id}-p`} width={48} height={h} patternUnits="userSpaceOnUse">
          <rect width={24} height={h} fill={PAL.turf} />
          <rect x={24} width={24} height={h} fill={PAL.turfDark} />
          <path d={`M0 ${h * 0.28}V${h * 0.72}M24 ${h * 0.36}V${h * 0.64}`} stroke={PAL.chalk} strokeOpacity={0.8} strokeWidth={1.5} />
        </pattern>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity={0.5} />
          <stop offset="0.3" stopColor="#000" stopOpacity={0} />
          <stop offset="0.7" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor="#000" stopOpacity={0.6} />
        </linearGradient>
      </defs>
      <rect width="100%" height={h} fill={`url(#${id}-p)`} />
      <rect y={h / 2 - 1} width="100%" height={2} fill={PAL.chalk} opacity={0.85} />
      <rect width="100%" height={h} fill={`url(#${id}-g)`} />
      <rect width="100%" height={1} fill={PAL.brass} opacity={0.8} />
      <rect y={h - 1} width="100%" height={1} fill={PAL.ink} />
    </svg>
  );
}

const TAIL = (
  <>
    <path d="M0 1H40V59H0L13 30Z" fill="#6a0d0d" stroke={PAL.ink} strokeWidth={2.4} strokeLinejoin="round" />
    <path d="M0 1H40V20H8Z" fill="#fff" opacity={0.07} />
    <path d="M6 6.5H40M6 53.5H40" stroke={PAL.gold} strokeOpacity={0.5} strokeWidth={1.4} strokeDasharray="3 3" />
  </>
);

/** Blood-red ribbon banner behind a title. Inline-level; text inherits nothing but font-size. */
export function BannerRibbon({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <span className={className ? `bb-ribbon ${className}` : 'bb-ribbon'} style={style}>
      <span className="bb-ribbon__tail bb-ribbon__tail--l" aria-hidden>
        <svg viewBox="0 0 40 60" preserveAspectRatio="none">{TAIL}</svg>
      </span>
      <span className="bb-ribbon__band">{children}</span>
      <span className="bb-ribbon__tail bb-ribbon__tail--r" aria-hidden>
        <svg viewBox="0 0 40 60" preserveAspectRatio="none">
          <g transform="translate(40 0) scale(-1 1)">{TAIL}</g>
        </svg>
      </span>
    </span>
  );
}
