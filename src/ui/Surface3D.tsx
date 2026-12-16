// The 3D graph of the Calculus Engine: surfaces z = ƒ(x, y) on a grid, drawn as depth-sorted quads in an orthographic view.
// It is plain SVG, so the labels use the NES Mono class (never a chart library's font), a switch back to 2D just unmounts it
// (nothing is left running), and a gap in the data (a pole, a square root of a negative) stays a gap instead of being joined up.
// The full-size view turns, pans and zooms (see useGraphGestures); the one on the module's face is a still picture.
import { memo, useMemo, useRef, useState } from 'react';
import type { SurfaceSet } from '../core/multivar';
import { CURVE_COLORS } from './EquationPlot';
import { fmtNum } from '../core/util';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import { GraphTools, clampZoom, svgPoint, useGraphGestures } from './useGraphGestures';
import '../nes/nes.css';

interface Quad { p: string; depth: number; color: string; t: number }
export interface Cam { az: number; el: number; zoom: number; ox: number; oy: number }
export const CAM0: Cam = { az: -0.62, el: 0.5, zoom: 1, ox: 0, oy: 0 };
export const clampEl = (e: number) => Math.max(-1.5, Math.min(1.5, e));

function project(surf: SurfaceSet, cam: Cam, W: number, H: number, step: number) {
  const { xMin, xMax, yMin, yMax, zMin, zMax, nx, ny } = surf;
  const ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
  const scale = Math.min(W, H) * 0.34 * cam.zoom;
  const P = (x: number, y: number, z: number): [number, number, number] => {
    const u = ((x - xMin) / (xMax - xMin)) * 2 - 1, v = ((y - yMin) / (yMax - yMin)) * 2 - 1, w = (((z - zMin) / (zMax - zMin)) * 2 - 1) * 0.8;
    const x1 = u * ca - v * sa, y1 = u * sa + v * ca;
    return [W / 2 + cam.ox + x1 * scale, H / 2 + cam.oy - (y1 * se + w * ce) * scale * 1.05 + scale * 0.05, y1 * ce - w * se];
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
  const [cam, setCam] = useState<Cam>(CAM0);
  const svgRef = useRef<SVGSVGElement>(null);
  // On the node the drawing is square and fitted, never stretched: 'meet' keeps a 3D graph the shape it has, whatever the shape of the node
  const W = detail ? 720 : 100, H = detail ? 440 : 100;
  const step = Math.max(1, Math.ceil(surf.nx / (detail ? 100 : 40)));
  const { quads, P } = useMemo(() => project(surf, cam, W, H, step), [surf, cam, W, H, step]);
  const fs = detail ? 11 : 5.5;
  const axis = useMemo(() => {
    const o = P(surf.xMin, surf.yMin, surf.zMin);
    const ends = [
      { n: 'x', a: P(surf.xMax, surf.yMin, surf.zMin), lo: surf.xMin, hi: surf.xMax },
      { n: 'y', a: P(surf.xMin, surf.yMax, surf.zMin), lo: surf.yMin, hi: surf.yMax },
      { n: 'z', a: P(surf.xMin, surf.yMin, surf.zMax), lo: surf.zMin, hi: surf.zMax },
    ];
    return { o, ends };
  }, [P, surf]);
  // The view in pixels of the screen: a drag of one pixel is 720 / width of the picture units, so the picture follows the pointer whatever size the window has.
  const unit = () => { const r = svgRef.current?.getBoundingClientRect(); return r && r.width ? Math.max(W / r.width, H / r.height) : 1; };
  const zoomBy = (f: number, cx?: number, cy?: number) => setCam((c) => {
    const zoom = clampZoom(c.zoom * f);
    if (cx === undefined || cy === undefined || !svgRef.current) return { ...c, zoom };
    const p = svgPoint(svgRef.current, cx, cy), k = zoom / c.zoom; // keep the point under the pointer where it is
    return { ...c, zoom, ox: p.x - (p.x - c.ox - W / 2) * k - W / 2, oy: p.y - (p.y - c.oy - H / 2) * k - H / 2 };
  });
  useGraphGestures(svgRef, {
    rotate: (dx, dy) => setCam((c) => ({ ...c, az: c.az + dx * 0.01, el: clampEl(c.el + dy * 0.01) })),
    pan: (dx, dy) => { const u = unit(); setCam((c) => ({ ...c, ox: c.ox + dx * u, oy: c.oy + dy * u })); },
    zoom: zoomBy,
    reset: () => setCam(CAM0),
  }, detail);
  const title = surf.surfaces.map((s) => `z = ${s.expr}`).join(' ; ');
  const svg = (
    <svg ref={svgRef} className={`art eqplot surf3d nes-graph${detail ? ' gv' : ''}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={tr('3D graph of {title}', { title })} data-i18n-exempt="math"
      tabIndex={detail ? 0 : undefined} data-interactive={detail ? '' : undefined}>
      <title>{title}</title>
      <defs><clipPath id={`s3clip-${detail ? 'd' : 'n'}`}><rect x="0" y="0" width={W} height={H} /></clipPath></defs>
      <g clipPath={`url(#s3clip-${detail ? 'd' : 'n'})`}>
        {quads.map((q, i) => <polygon key={i} points={q.p} fill={q.color} fillOpacity={0.14 + 0.5 * q.t} stroke={q.color} strokeOpacity={0.55} strokeWidth={detail ? 0.6 : 0.35} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />)}
        {axis.ends.map((e) => (
          <g key={e.n}>
            <line x1={axis.o[0]} y1={axis.o[1]} x2={e.a[0]} y2={e.a[1]} stroke="#8a8a8a" strokeOpacity={0.7} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <text className="nes-t" x={e.a[0] + 3} y={e.a[1] - 2} fontSize={fs}>{e.n}</text>
            {detail && <text className="nes-t" x={e.a[0] + 3} y={e.a[1] + fs} fontSize={fs - 1} fill="#8a8a8a">{fmtNum(e.hi, 2)}</text>}
            {detail && <text className="nes-t" x={axis.o[0] + (e.a[0] < axis.o[0] ? -3 : 3)} y={axis.o[1] + fs + (e.n === 'z' ? 0 : 2)} fontSize={fs - 1} fill="#8a8a8a" textAnchor={e.a[0] < axis.o[0] ? 'end' : 'start'}>{e.n === 'z' ? '' : fmtNum(e.lo, 2)}</text>}
          </g>
        ))}
      </g>
    </svg>
  );
  if (!detail) return svg;
  return (
    <div className="gv-wrap">
      {svg}
      <GraphTools three onZoom={(f) => zoomBy(f)} onReset={() => setCam(CAM0)} />
    </div>
  );
});
