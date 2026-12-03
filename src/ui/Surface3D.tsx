// The 3D graph of the Calculus Engine: surfaces z = ƒ(x, y) on a grid, drawn as depth-sorted quads in an orthographic view.
// It is plain SVG, so the labels use the NES Mono class (never a chart library's font), a switch back to 2D just unmounts it
// (nothing is left running), and a gap in the data (a pole, a square root of a negative) stays a gap instead of being joined up.
import { memo, useMemo, useState } from 'react';
import type { SurfaceSet } from '../core/multivar';
import { CURVE_COLORS } from './EquationPlot';
import { fmtNum } from '../core/util';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import '../nes/nes.css';

interface Quad { p: string; depth: number; color: string; t: number }

function project(surf: SurfaceSet, az: number, el: number, W: number, H: number, step: number) {
  const { xMin, xMax, yMin, yMax, zMin, zMax, nx, ny } = surf;
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const scale = Math.min(W, H) * 0.34;
  const P = (x: number, y: number, z: number): [number, number, number] => {
    const u = ((x - xMin) / (xMax - xMin)) * 2 - 1, v = ((y - yMin) / (yMax - yMin)) * 2 - 1, w = (((z - zMin) / (zMax - zMin)) * 2 - 1) * 0.8;
    const x1 = u * ca - v * sa, y1 = u * sa + v * ca;
    return [W / 2 + x1 * scale, H / 2 - (y1 * se + w * ce) * scale * 1.05 + scale * 0.05, y1 * ce - w * se];
  };
  const quads: Quad[] = [];
  surf.surfaces.forEach((sf, si) => {
    const color = CURVE_COLORS[si % CURVE_COLORS.length];
    for (let j = 0; j + step < ny + step - 1 && j < ny - 1; j += step) {
      const j2 = Math.min(ny - 1, j + step);
      for (let i = 0; i < nx - 1; i += step) {
        const i2 = Math.min(nx - 1, i + step);
        const z = [sf.z[j * nx + i], sf.z[j * nx + i2], sf.z[j2 * nx + i2], sf.z[j2 * nx + i]];
        if (z.some((q) => Number.isNaN(q))) continue;
        const X = (k: number) => xMin + ((xMax - xMin) * k) / (nx - 1), Y = (k: number) => yMin + ((yMax - yMin) * k) / (ny - 1);
        const c = [P(X(i), Y(j), z[0]), P(X(i2), Y(j), z[1]), P(X(i2), Y(j2), z[2]), P(X(i), Y(j2), z[3])];
        const zc = (z[0] + z[1] + z[2] + z[3]) / 4;
        quads.push({ p: c.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' '), depth: (c[0][2] + c[1][2] + c[2][2] + c[3][2]) / 4, color, t: Math.min(1, Math.max(0, (zc - zMin) / (zMax - zMin))) });
      }
    }
  });
  quads.sort((a, b) => b.depth - a.depth); // far first
  return { quads, P };
}

export const Surface3D = memo(function Surface3D({ surf, detail = false }: { surf: SurfaceSet; detail?: boolean }) {
  useStore((s) => s.settings.language); // the accessible graph title changes with the interface language
  const [view, setView] = useState({ az: -0.62, el: 0.5 });
  const W = detail ? 720 : 120, H = detail ? 440 : 88;
  const step = Math.max(1, Math.ceil(surf.nx / (detail ? 100 : 40)));
  const { quads, P } = useMemo(() => project(surf, view.az, view.el, W, H, step), [surf, view, W, H, step]);
  const fs = detail ? 11 : 6;
  const axis = useMemo(() => {
    const o = P(surf.xMin, surf.yMin, surf.zMin);
    const ends = [
      { n: 'x', a: P(surf.xMax, surf.yMin, surf.zMin), lo: surf.xMin, hi: surf.xMax },
      { n: 'y', a: P(surf.xMin, surf.yMax, surf.zMin), lo: surf.yMin, hi: surf.yMax },
      { n: 'z', a: P(surf.xMin, surf.yMin, surf.zMax), lo: surf.zMin, hi: surf.zMax },
    ];
    return { o, ends };
  }, [P, surf]);
  const drag = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!detail) return;
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    let lx = e.clientX, ly = e.clientY;
    const move = (m: PointerEvent) => { setView((v) => ({ az: v.az + (m.clientX - lx) * 0.01, el: Math.max(-1.5, Math.min(1.5, v.el + (m.clientY - ly) * 0.01)) })); lx = m.clientX; ly = m.clientY; };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  const title = surf.surfaces.map((s) => `z = ${s.expr}`).join(' ; ');
  return (
    <svg className="art eqplot surf3d nes-graph" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio={detail ? 'xMidYMid meet' : 'none'} role="img" aria-label={tr('3D graph of {title}', { title })}
      tabIndex={detail ? 0 : undefined} data-interactive={detail ? '' : undefined} style={detail ? { touchAction: 'none', cursor: 'grab' } : undefined} onPointerDown={drag}
      onKeyDown={detail ? (e) => { const d: Record<string, [number, number]> = { ArrowLeft: [-0.08, 0], ArrowRight: [0.08, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }; if (d[e.key]) { e.preventDefault(); setView((v) => ({ az: v.az + d[e.key][0], el: Math.max(-1.5, Math.min(1.5, v.el + d[e.key][1])) })); } } : undefined}>
      <title>{title}</title>
      {quads.map((q, i) => <polygon key={i} points={q.p} fill={q.color} fillOpacity={0.14 + 0.5 * q.t} stroke={q.color} strokeOpacity={0.55} strokeWidth={detail ? 0.6 : 0.35} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />)}
      {axis.ends.map((e) => (
        <g key={e.n}>
          <line x1={axis.o[0]} y1={axis.o[1]} x2={e.a[0]} y2={e.a[1]} stroke="#8a8a8a" strokeOpacity={0.7} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <text className="nes-t" x={e.a[0] + 3} y={e.a[1] - 2} fontSize={fs}>{e.n}</text>
          {detail && <text className="nes-t" x={e.a[0] + 3} y={e.a[1] + fs} fontSize={fs - 1} fill="#8a8a8a">{fmtNum(e.hi, 2)}</text>}
          {detail && <text className="nes-t" x={axis.o[0] + (e.a[0] < axis.o[0] ? -3 : 3)} y={axis.o[1] + fs + (e.n === 'z' ? 0 : 2)} fontSize={fs - 1} fill="#8a8a8a" textAnchor={e.a[0] < axis.o[0] ? 'end' : 'start'}>{e.n === 'z' ? '' : fmtNum(e.lo, 2)}</text>}
        </g>
      ))}
    </svg>
  );
});
