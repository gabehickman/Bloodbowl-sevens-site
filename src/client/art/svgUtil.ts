import { useId } from 'react';

/** Palette shared by all art components (mirrors the CSS custom properties in art.css). */
export const PAL = {
  ink: '#14110e',
  iron: '#1d1915',
  iron2: '#2a241e',
  parchment: '#efe2c0',
  parchment2: '#dcc896',
  blood: '#8f1414',
  bloodBright: '#b71c1c',
  gold: '#d6a83a',
  brass: '#a67c2e',
  turf: '#2e6a2c',
  turfDark: '#1d4a1f',
  chalk: '#f5f1e6',
} as const;

/** A React useId() that is safe to use inside url(#...) references. */
export function useSvgId(prefix = 'a'): string {
  const raw = useId();
  return prefix + raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

export type Pt = [number, number];

/** Point and unit tangent on a cubic bezier. */
export function cubicAt(t: number, p0: Pt, p1: Pt, p2: Pt, p3: Pt): { p: Pt; d: Pt } {
  const u = 1 - t;
  const p: Pt = [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
  const dx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
  const dy = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
  const l = Math.hypot(dx, dy) || 1;
  return { p, d: [dx / l, dy / l] };
}

/** Points of a regular star / gear outline, as an SVG path string. */
export function starPath(cx: number, cy: number, outer: number, inner: number, points: number, rot = -90): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = ((rot + (i * 180) / points) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return 'M' + pts.join('L') + 'Z';
}

/** Gear outline with trapezoid teeth. */
export function gearPath(cx: number, cy: number, outer: number, inner: number, teeth: number, rot = 0): string {
  const pts: string[] = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step + (rot * Math.PI) / 180;
    const angs: Array<[number, number]> = [
      [a - step * 0.3, inner],
      [a - step * 0.17, outer],
      [a + step * 0.17, outer],
      [a + step * 0.3, inner],
    ];
    for (const [ang, r] of angs) pts.push(`${(cx + r * Math.cos(ang)).toFixed(2)} ${(cy + r * Math.sin(ang)).toFixed(2)}`);
  }
  return 'M' + pts.join('L') + 'Z';
}

/** Deterministic pseudo-random generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Relative luminance (0..1) of a #rgb / #rrggbb colour. */
export function luminance(hex: string): number {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return 0.2;
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
