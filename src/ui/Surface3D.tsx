// The 3D graph of the Calculus Engine: surfaces z = ƒ(x, y) on a grid, drawn as depth-sorted quads in an orthographic view.
// It is plain SVG (it carries no text at all, so no chart library's font is involved), a switch back to 2D just unmounts it
// (nothing is left running), and a gap in the data (a pole, a square root of a negative) stays a gap instead of being joined up.
// The full-size view turns, pans and zooms (see useGraphGestures); the one on the module's face is a still picture.
import { memo, useMemo, useRef, useState } from 'react';
import type { SurfaceSet } from '../core/multivar';
import { CURVE_COLORS } from './EquationPlot';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import { GraphTools, clampZoom, svgPoint, useGraphGestures } from './useGraphGestures';
import '../nes/nes.css';

interface Quad { p: string; depth: number; color: string; t: number }
export interface Cam { az: number; el: number; zoom: number; ox: number; oy: number }
export const CAM0: Cam = { az: -0.62, el: 0.5, zoom: 1, ox: 0, oy: 0 };
export const clampEl = (e: number) => Math.max(-1.5, Math.min(1.5, e));

/** How the picture is placed in its frame: scaled about the middle of the frame by `k`, then moved by (dx, dy). */
interface Fit { k: number; dx: number; dy: number }
const NOFIT: Fit = { k: 1, dx: 0, dy: 0 };

/** The projection of the box of the surface (x, y, z) to the frame, for a camera. */
function projector(surf: SurfaceSet, cam: Cam, W: number, H: number, fit: Fit) {
  const { xMin, xMax, yMin, yMax, zMin, zMax } = surf;
  const ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
  const scale = Math.min(W, H) * 0.34 * cam.zoom;
  return (x: number, y: number, z: number): [number, number, number] => {
    const u = ((x - xMin) / (xMax - xMin)) * 2 - 1, v = ((y - yMin) / (yMax - yMin)) * 2 - 1, w = (((z - zMin) / (zMax - zMin)) * 2 - 1) * 0.8;
    const x1 = u * ca - v * sa, y1 = u * sa + v * ca;
    const rx = x1 * scale, ry = -(y1 * se + w * ce) * scale * 1.05 + scale * 0.05;
    return [W / 2 + rx * fit.k + fit.dx + cam.ox, H / 2 + ry * fit.k + fit.dy + cam.oy, y1 * ce - w * se];
  };
}

/**
 * Where to put the graph so that it is centred in its frame: the box that holds everything that is drawn (the surfaces and the three axes), seen from the
 * starting camera, is moved to the middle of the frame and scaled to fill it. It does not depend on what the surface looks like, so it is the same for a flat
 * plane and a tall wave, and the picture turns about that fixed centre when it is rotated.
 */
function fitOf(surf: SurfaceSet, W: number, H: number): Fit {
  const P = projector(surf, CAM0, W, H, NOFIT);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (q: [number, number, number]) => { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; };
  const { xMin, xMax, yMin, yMax, zMin, zMax, nx, ny } = surf;
  add(P(xMin, yMin, zMin)); add(P(xMax, yMin, zMin)); add(P(xMin, yMax, zMin)); add(P(xMin, yMin, zMax));
  const sx = Math.max(1, Math.floor(nx / 24)), sy = Math.max(1, Math.floor(ny / 24));
  for (const sf of surf.surfaces) {
    for (let j = 0; j < ny; j += sy) for (let i = 0; i < nx; i += sx) {
      const z = sf.z[j * nx + i];
      if (Number.isNaN(z)) continue;
      add(P(xMin + ((xMax - xMin) * i) / (nx - 1), yMin + ((yMax - yMin) * j) / (ny - 1), z));
    }
  }
  const bw = x1 - x0, bh = y1 - y0;
  if (!(bw > 0) || !(bh > 0) || !Number.isFinite(bw + bh)) return NOFIT;
  const k = Math.max(0.4, Math.min(1.8, 0.88 * Math.min(W / bw, H / bh)));
  // the middle of the box, after the scaling about the middle of the frame, goes to the middle of the frame
  return { k, dx: -((x0 + x1) / 2 - W / 2) * k, dy: -((y0 + y1) / 2 - H / 2) * k };
}

/**
 * The quads of the surface at a camera's turn (az, el) alone: the zoom and the pan are one transform of the whole picture (see below), so they change no point of it
 * and are never projected again — a pan or a zoom rewrites one attribute of one group, not ten thousand polygons.
 */
function project(surf: SurfaceSet, az: number, el: number, W: number, H: number, step: number, fit: Fit) {
  const { xMin, xMax, yMin, yMax, zMin, zMax, nx, ny } = surf;
  const P = projector(surf, { az, el, zoom: 1, ox: 0, oy: 0 }, W, H, fit);
  const X = (k: number) => xMin + ((xMax - xMin) * k) / (nx - 1), Y = (k: number) => yMin + ((yMax - yMin) * k) / (ny - 1);
  const quads: Quad[] = [];
  surf.surfaces.forEach((sf, si) => {
    const color = CURVE_COLORS[si % CURVE_COLORS.length];
    for (let j = 0; j + step < ny + step - 1 && j < ny - 1; j += step) {
      const j2 = Math.min(ny - 1, j + step);
      for (let i = 0; i < nx - 1; i += step) {
        const i2 = Math.min(nx - 1, i + step);
        const z0 = sf.z[j * nx + i], z1 = sf.z[j * nx + i2], z2 = sf.z[j2 * nx + i2], z3 = sf.z[j2 * nx + i];
        if (Number.isNaN(z0) || Number.isNaN(z1) || Number.isNaN(z2) || Number.isNaN(z3)) continue;
        const a = P(X(i), Y(j), z0), b = P(X(i2), Y(j), z1), c = P(X(i2), Y(j2), z2), d = P(X(i), Y(j2), z3);
        const zc = (z0 + z1 + z2 + z3) / 4;
        quads.push({
          p: `${a[0].toFixed(1)},${a[1].toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)} ${c[0].toFixed(1)},${c[1].toFixed(1)} ${d[0].toFixed(1)},${d[1].toFixed(1)}`,
          depth: (a[2] + b[2] + c[2] + d[2]) / 4, color, t: Math.min(1, Math.max(0, (zc - zMin) / (zMax - zMin))),
        });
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
  // the graph is centred in its frame (see fitOf), on the node and in the full-size window
  const fit = useMemo(() => fitOf(surf, W, H), [surf, W, H]);
  const { az, el, zoom, ox, oy } = cam;
  const { quads, P } = useMemo(() => project(surf, az, el, W, H, step, fit), [surf, az, el, W, H, step, fit]);
  // The zoom and the pan are the transform of the whole picture — the projection of a point at (zoom, ox, oy) is zoom·(its projection at 1, 0) plus this offset,
  // exactly as the projector wrote it — so turning the graph re-projects, but zooming or panning it touches one attribute of one group.
  const turn = zoom === 1 && ox === 0 && oy === 0 ? undefined
    : `translate(${(1 - zoom) * (W / 2 + fit.dx) + ox} ${(1 - zoom) * (H / 2 + fit.dy) + oy}) scale(${zoom})`;
  // the three axes are drawn as plain lines: no letters and no numbers on them
  const axis = useMemo(() => {
    const o = P(surf.xMin, surf.yMin, surf.zMin);
    const ends = [
      { n: 'x', a: P(surf.xMax, surf.yMin, surf.zMin) },
      { n: 'y', a: P(surf.xMin, surf.yMax, surf.zMin) },
      { n: 'z', a: P(surf.xMin, surf.yMin, surf.zMax) },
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
        <g transform={turn}>
          {quads.map((q, i) => <polygon key={i} points={q.p} fill={q.color} fillOpacity={0.14 + 0.5 * q.t} stroke={q.color} strokeOpacity={0.55} strokeWidth={detail ? 0.6 : 0.35} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />)}
          {axis.ends.map((e) => (
            <g key={e.n}>
              <line x1={axis.o[0]} y1={axis.o[1]} x2={e.a[0]} y2={e.a[1]} stroke="#8a8a8a" strokeOpacity={0.7} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </g>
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
