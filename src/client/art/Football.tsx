import { PAL, cubicAt, useSvgId, type Pt } from './svgUtil.ts';

/*
 * The spiked football: a fat leather ball with iron spikes, brass bands and laces.
 * Drawn in a local coordinate system centred on 0,0 (roughly -36..36).
 */

const P0: Pt = [-28, 0];
const P1: Pt = [-19, -23];
const P2: Pt = [19, -23];
const P3: Pt = [28, 0];
const flip = (p: Pt): Pt => [p[0], -p[1]];

const BODY = `M${P0} C${P1} ${P2} ${P3} C${flip(P2)} ${flip(P1)} ${P0}Z`;

interface Spike { b1: Pt; b2: Pt; m: Pt; tip: Pt }

function makeSpike(base: Pt, normal: Pt, len: number, half: number): Spike {
  const tan: Pt = [-normal[1], normal[0]];
  const inset: Pt = [base[0] - normal[0] * 2.5, base[1] - normal[1] * 2.5];
  return {
    b1: [inset[0] + tan[0] * half, inset[1] + tan[1] * half],
    b2: [inset[0] - tan[0] * half, inset[1] - tan[1] * half],
    m: inset,
    tip: [base[0] + normal[0] * len, base[1] + normal[1] * len],
  };
}

const SPIKES: Spike[] = (() => {
  const out: Spike[] = [];
  for (const t of [0.24, 0.5, 0.76]) {
    const top = cubicAt(t, P0, P1, P2, P3);
    out.push(makeSpike(top.p, [top.d[1], -top.d[0]], 9.5, 4.2));
    const bp: Pt = [top.p[0], -top.p[1]];
    out.push(makeSpike(bp, [top.d[1], top.d[0]], 9.5, 4.2));
  }
  out.push(makeSpike([-27, 0], [-1, 0], 10.5, 4.6));
  out.push(makeSpike([27, 0], [1, 0], 10.5, 4.6));
  return out;
})();

const BAND_T = [0.27, 0.73];
const BANDS = BAND_T.map((t) => {
  const { p } = cubicAt(t, P0, P1, P2, P3);
  const bulge = p[0] > 0 ? 6.5 : -6.5;
  return { d: `M${p[0]} ${p[1] + 0.5} Q${p[0] + bulge} 0 ${p[0]} ${-p[1] - 0.5}`, x: p[0], y: p[1], bulge };
});

const pt = (p: Pt) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;

/** The ball as an SVG <g>, for embedding inside other SVGs. Local coords ~ -36..36. */
export function SpikedBallGroup({ transform, detail = true }: { transform?: string; detail?: boolean }) {
  const id = useSvgId('ball');
  return (
    <g transform={transform}>
      <defs>
        <radialGradient id={`${id}-leather`} cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#c27a43" />
          <stop offset="0.45" stopColor="#8a4520" />
          <stop offset="1" stopColor="#3a170a" />
        </radialGradient>
        <linearGradient id={`${id}-steel`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f2eee4" />
          <stop offset="0.5" stopColor="#a9a397" />
          <stop offset="1" stopColor="#4f4a42" />
        </linearGradient>
        <linearGradient id={`${id}-brass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3d27a" />
          <stop offset="0.5" stopColor={PAL.brass} />
          <stop offset="1" stopColor="#5b3f12" />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <path d={BODY} />
        </clipPath>
      </defs>
      <g transform="rotate(-28)">
        {/* spikes sit behind the body; two-tone facets for a forged look */}
        {SPIKES.map((s, i) => (
          <g key={i} strokeLinejoin="round">
            <path d={`M${pt(s.b1)}L${pt(s.tip)}L${pt(s.b2)}Z`} fill={PAL.ink} stroke={PAL.ink} strokeWidth={3.2} />
            <path d={`M${pt(s.b1)}L${pt(s.tip)}L${pt(s.m)}Z`} fill="#e9e4d8" />
            <path d={`M${pt(s.m)}L${pt(s.tip)}L${pt(s.b2)}Z`} fill="#6d675d" />
          </g>
        ))}
        <path d={BODY} fill={`url(#${id}-leather)`} />
        <g clipPath={`url(#${id}-clip)`}>
          {/* rim light along the lower edge and shadow on the far side */}
          <path d={BODY} fill="none" stroke="#f0b060" strokeOpacity={0.35} strokeWidth={3} transform="translate(0 2.5)" />
          <ellipse cx={-7} cy={-10} rx={12} ry={4} fill="#fff4dc" opacity={0.28} />
          {detail && (
            <path d="M-20 8 C-10 13 10 13 20 8" fill="none" stroke={PAL.ink} strokeOpacity={0.35} strokeWidth={1.2} />
          )}
          {BANDS.map((b, i) => (
            <g key={i}>
              <path d={b.d} fill="none" stroke={PAL.ink} strokeWidth={6.5} />
              <path d={b.d} fill="none" stroke={`url(#${id}-brass)`} strokeWidth={4} />
              {detail &&
                [-0.55, 0, 0.55].map((f) => (
                  <circle key={f} cx={b.x + b.bulge * 0.5 * (1 - f * f)} cy={b.y * -f} r={1.25} fill="#fbe7a8" stroke={PAL.ink} strokeWidth={0.6} />
                ))}
            </g>
          ))}
        </g>
        {/* laces */}
        <path d="M-11 -5 Q0 -8.5 11 -5" fill="none" stroke={PAL.ink} strokeWidth={2.6} strokeLinecap="round" />
        {[-8, -4, 0, 4, 8].map((x) => (
          <g key={x}>
            <path d={`M${x - 0.8} ${-9.6 + Math.abs(x) * 0.12} L${x + 0.8} ${-3.4 + Math.abs(x) * 0.12}`} stroke={PAL.ink} strokeWidth={3.6} strokeLinecap="round" />
            <path d={`M${x - 0.8} ${-9.6 + Math.abs(x) * 0.12} L${x + 0.8} ${-3.4 + Math.abs(x) * 0.12}`} stroke={PAL.chalk} strokeWidth={1.7} strokeLinecap="round" />
          </g>
        ))}
        <path d={BODY} fill="none" stroke={PAL.ink} strokeWidth={2.6} strokeLinejoin="round" />
      </g>
    </g>
  );
}

/** Detailed spiked leather football: the brand mark. Readable from 20px up. */
export function SpikedBall({ size = 64, className, title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-36 -36 72 72"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <SpikedBallGroup detail={size >= 40} />
    </svg>
  );
}
