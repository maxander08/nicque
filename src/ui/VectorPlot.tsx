// The vectors of the Linear Algebra Engine, drawn as arrows from the origin: on a plane (2D) or in space (3D, the same orthographic camera as the
// Calculus Engine's surfaces). Each arrow starts at the origin (a dot) and ends at its tip (a dot with the vector's name, and in the full-size view
// its coordinates). Plain SVG with the NES Mono class for its labels, like every other graph. The full-size view pans, turns and zooms with
// the same gestures as the Calculus Engine's graphs (see useGraphGestures); the one on the module's face is a still picture.
import { memo, useMemo, useRef, useState } from 'react';
import { placeLabels, type LabelReq, type Rect } from './labels';
import { CURVE_COLORS } from './EquationPlot';
import { niceTicks } from '../core/equation';
import { fmtNum } from '../core/util';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import { CAM0, clampEl, type Cam } from './Surface3D';
import { GraphTools, clampZoom, svgPoint, useGraphGestures } from './useGraphGestures';
import '../nes/nes.css';

export interface PlotVector { name: string; comps: number[]; /** The result of the operation (drawn dashed). */ result?: boolean }
const niceMax = (m: number) => { const e = Math.pow(10, Math.floor(Math.log10(m))), f = m / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };
interface Win2 { cx: number; cy: number; r: number }

const AXIS = '#8a8a8a';
const coordText = (v: PlotVector, n: number) => `(${v.comps.slice(0, n).map((c) => fmtNum(c, 3)).join(', ')}${v.comps.length > n ? ', …' : ''})`;
/** The name of a vector as a label: “result” is translated, the others are the names the user gave them. */
export const vectorLabel = (v: PlotVector) => (v.result ? tr('result') : v.name);

export const VectorPlot = memo(function VectorPlot({ vectors, dim, detail = false }: { vectors: PlotVector[]; dim: '2d' | '3d'; detail?: boolean }) {
  useStore((s) => s.settings.language);
  const three = dim === '3d', n = three ? 3 : 2;
  const W = detail ? 720 : 200, H = detail ? 440 : 132, k = H / 132;
  const svgRef = useRef<SVGSVGElement>(null);
  const R = useMemo(() => niceMax(Math.max(1e-9, ...vectors.flatMap((v) => v.comps.slice(0, n).map(Math.abs))) * 1.15), [vectors, n]);
  const [win, setWin] = useState<Win2 | null>(null);
  const [cam, setCam] = useState<Cam>(CAM0);
  const w2 = win ?? { cx: 0, cy: 0, r: R };
  // 2D: r is the half-height in units; the width follows the picture's aspect. 3D: the camera of the Calculus Engine's surfaces.
  const sc2 = (H / 2 - (detail ? 28 : 14)) / w2.r;
  const sc3 = (H * 0.35 * cam.zoom) / R;
  const P = (x: number, y: number, z: number): [number, number] => {
    if (!three) return [W / 2 + (x - w2.cx) * sc2, H / 2 - (y - w2.cy) * sc2];
    const ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el), x1 = x * ca - y * sa, y1 = x * sa + y * ca;
    return [W / 2 + cam.ox + x1 * sc3, H / 2 + cam.oy + 6 * k - (y1 * se + z * ce) * sc3];
  };
  const o = P(0, 0, 0);
  const reset = () => { setWin(null); setCam(CAM0); };
  const zoomBy = (f: number, cx?: number, cy?: number) => {
    const at = cx !== undefined && cy !== undefined && svgRef.current ? svgPoint(svgRef.current, cx, cy) : null;
    if (three) {
      setCam((c) => {
        const zoom = clampZoom(c.zoom * f);
        if (!at) return { ...c, zoom };
        const q = zoom / c.zoom;
        return { ...c, zoom, ox: at.x - q * (at.x - c.ox - W / 2) - W / 2, oy: at.y - q * (at.y - c.oy - H / 2) - H / 2 };
      });
    } else setWin((cur) => {
      const w = cur ?? { cx: 0, cy: 0, r: R }, r = Math.min(R * 200, Math.max(R / 400, w.r / f));
      if (!at) return { ...w, r };
      const s0 = (H / 2 - 28) / w.r, s1 = (H / 2 - 28) / r, ax = w.cx + (at.x - W / 2) / s0, ay = w.cy - (at.y - H / 2) / s0;
      return { cx: ax - (at.x - W / 2) / s1, cy: ay + (at.y - H / 2) / s1, r };
    });
  };
  const unit = () => { const r = svgRef.current?.getBoundingClientRect(); return r && r.width ? Math.max(W / r.width, H / r.height) : 1; };
  useGraphGestures(svgRef, {
    rotate: three ? (dx, dy) => setCam((c) => ({ ...c, az: c.az + dx * 0.01, el: clampEl(c.el + dy * 0.01) })) : undefined,
    pan: (dx, dy) => {
      const u = unit();
      if (three) setCam((c) => ({ ...c, ox: c.ox + dx * u, oy: c.oy + dy * u }));
      else setWin((cur) => { const w = cur ?? { cx: 0, cy: 0, r: R }, s = (H / 2 - 28) / w.r; return { ...w, cx: w.cx - (dx * u) / s, cy: w.cy + (dy * u) / s }; });
    },
    zoom: zoomBy,
    reset,
  }, detail);

  const fs = detail ? 11 : 8;
  const axes: { n: string; a: [number, number]; b: [number, number] }[] = three
    ? [{ n: 'x', a: P(-R, 0, 0), b: P(R, 0, 0) }, { n: 'y', a: P(0, -R, 0), b: P(0, R, 0) }, { n: 'z', a: P(0, 0, -R), b: P(0, 0, R) }]
    : [{ n: 'x', a: [0, P(0, 0, 0)[1]], b: [W, P(0, 0, 0)[1]] }, { n: 'y', a: [P(0, 0, 0)[0], 0], b: [P(0, 0, 0)[0], H] }];
  // ticks and a grid in the full-size view
  const half = { x: (W / 2) / sc2, y: (H / 2) / sc2 };
  const xt = detail && !three ? niceTicks(w2.cx - half.x, w2.cx + half.x, 8) : [], yt = detail && !three ? niceTicks(w2.cy - half.y, w2.cy + half.y, 6) : [];
  const tickAxes = detail && three ? [0, 1, 2].flatMap((ax) => niceTicks(-R, R, 4).filter((v) => v !== 0).map((v) => ({ ax, v, p: ax === 0 ? P(v, 0, 0) : ax === 1 ? P(0, v, 0) : P(0, 0, v) }))) : [];
  const title = vectors.map((v) => `${vectorLabel(v)} = ${coordText(v, 99)}`).join('; ');
  const clip = `vpclip-${detail ? 'd' : 'n'}`;
  const svg = (
    <svg ref={svgRef} className={`art la-vplot nes-graph${detail ? ' gv' : ''}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio={detail ? 'xMidYMid meet' : 'xMidYMid meet'} role="img" aria-label={tr('{n}D graph of {title}', { n: three ? 3 : 2, title })}
      tabIndex={detail ? 0 : undefined} data-interactive={detail ? '' : undefined}>
      <title>{title}</title>
      <defs><clipPath id={clip}><rect x="0" y="0" width={W} height={H} /></clipPath></defs>
      <g clipPath={`url(#${clip})`}>
        {xt.map((v) => <line key={`gx${v}`} x1={P(v, 0, 0)[0]} x2={P(v, 0, 0)[0]} y1={0} y2={H} stroke={AXIS} strokeOpacity={0.12} vectorEffect="non-scaling-stroke" />)}
        {yt.map((v) => <line key={`gy${v}`} y1={P(0, v, 0)[1]} y2={P(0, v, 0)[1]} x1={0} x2={W} stroke={AXIS} strokeOpacity={0.12} vectorEffect="non-scaling-stroke" />)}
        {axes.map((a) => (
          <g key={a.n}>
            <line x1={a.a[0]} y1={a.a[1]} x2={a.b[0]} y2={a.b[1]} stroke={AXIS} strokeOpacity={0.55} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        {vectors.map((v, i) => {
          const c = CURVE_COLORS[i % CURVE_COLORS.length], p3: [number, number, number] = [v.comps[0] ?? 0, v.comps[1] ?? 0, three ? (v.comps[2] ?? 0) : 0], t = P(p3[0], p3[1], p3[2]);
          const dx = t[0] - o[0], dy = t[1] - o[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, hl = Math.min(8 * k, len * 0.5);
          const hx = (s: number) => t[0] - hl * (ux * Math.cos(s) - uy * Math.sin(s)), hy = (s: number) => t[1] - hl * (uy * Math.cos(s) + ux * Math.sin(s));
          const foot = three ? P(p3[0], p3[1], 0) : null, lw = detail ? 2.2 : 1.6;
          return (
            <g key={i} stroke={c} fill="none" strokeWidth={lw} strokeLinejoin="miter" vectorEffect="non-scaling-stroke">
              {foot && <path d={`M ${t[0]} ${t[1]} L ${foot[0]} ${foot[1]} L ${o[0]} ${o[1]}`} strokeWidth={0.8} strokeDasharray="2 2" strokeOpacity={0.6} vectorEffect="non-scaling-stroke" />}
              <line x1={o[0]} y1={o[1]} x2={t[0]} y2={t[1]} strokeDasharray={v.result ? `${5 * k} ${3 * k}` : undefined} vectorEffect="non-scaling-stroke" />
              <path d={`M ${hx(0.42)} ${hy(0.42)} L ${t[0]} ${t[1]} L ${hx(-0.42)} ${hy(-0.42)}`} vectorEffect="non-scaling-stroke" />
              <circle cx={t[0]} cy={t[1]} r={detail ? 3.4 : 1.8} fill={c} stroke="none" />
            </g>
          );
        })}
        {(() => {
          // every label of the drawing is placed together (ui/labels.ts): inside the picture, clear of the vector tips and of each other, the vector names first
          const reqs: LabelReq[] = [], avoid: Rect[] = [{ x0: o[0] - 4, x1: o[0] + 4, y0: o[1] - 4, y1: o[1] + 4 }];
          vectors.forEach((vc, i) => {
            const p3: [number, number, number] = [vc.comps[0] ?? 0, vc.comps[1] ?? 0, three ? (vc.comps[2] ?? 0) : 0], t = P(p3[0], p3[1], p3[2]);
            const dx = t[0] - o[0], dy = t[1] - o[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
            avoid.push({ x0: t[0] - 4, x1: t[0] + 4, y0: t[1] - 4, y1: t[1] + 4 });
            reqs.push({ key: `v${i}`, text: vectorLabel(vc) + (detail ? ` ${coordText(vc, n)}` : ''), x: t[0] + (ux >= 0 ? 6 : -6), y: t[1] + (uy > 0 ? 11 * k * 0.9 : -6), size: detail ? 12 : 9, anchor: ux >= 0 ? 'start' : 'end', prio: 3, fill: CURVE_COLORS[i % CURVE_COLORS.length] });
          });
          axes.forEach((a) => reqs.push({ key: `a${a.n}`, text: a.n, x: three ? a.b[0] + 3 : a.n === 'x' ? W - 10 : o[0] + 5, y: three ? a.b[1] - 3 : a.n === 'x' ? Math.min(H - 6, Math.max(12, a.a[1] - 5)) : 11, size: fs, anchor: 'start', prio: 2, fill: '#a8a8a8' }));
          xt.filter((q) => q !== 0).forEach((q) => reqs.push({ key: `tx${q}`, text: fmtNum(q, 2), x: P(q, 0, 0)[0], y: Math.min(H - 4, Math.max(12, o[1] + 14)), size: fs - 1, anchor: 'middle', prio: 1, fill: AXIS }));
          yt.filter((q) => q !== 0).forEach((q) => reqs.push({ key: `ty${q}`, text: fmtNum(q, 2), x: Math.max(4, Math.min(W - 28, o[0] - 6)), y: P(0, q, 0)[1] + 4, size: fs - 1, anchor: o[0] < 30 ? 'start' : 'end', prio: 1, fill: AXIS }));
          tickAxes.forEach((tk) => reqs.push({ key: `t${tk.ax}${tk.v}`, text: fmtNum(tk.v, 2), x: tk.p[0], y: tk.p[1] + 11, size: fs - 2, anchor: 'middle', prio: 1, fill: AXIS }));
          if (!three && !detail) reqs.push({ key: 'R', text: fmtNum(R, 2), x: P(R, 0, 0)[0], y: P(R, 0, 0)[1] + 10, size: 6.5, anchor: 'middle', prio: 1, fill: AXIS });
          return placeLabels(reqs, { w: W, h: H }, avoid).map((l) => <text key={l.key} className="nes-t" x={l.x} y={l.y} fontSize={l.size} fill={l.fill} stroke="none" textAnchor={l.anchor}>{l.text}</text>);
        })()}
        <circle cx={o[0]} cy={o[1]} r={detail ? 3.6 : 2} fill="#fff" fillOpacity={0.9} />
      </g>
    </svg>
  );
  if (!detail) return svg;
  return (
    <div className="gv-wrap">
      {svg}
      <GraphTools three={three} onZoom={(f) => zoomBy(f)} onReset={reset} />
    </div>
  );
});

/** The line under the full-size vector view: every arrow with its start (the origin) and its end point. */
export function VectorLegend({ vectors }: { vectors: PlotVector[] }) {
  return (
    <ul className="graph-legend">
      {vectors.map((v, i) => (
        <li key={i}><i style={{ background: CURVE_COLORS[i % CURVE_COLORS.length] }} /><span className="nes-t">{vectorLabel(v)}</span> <code>{coordText({ ...v, comps: v.comps.map(() => 0) }, 99)} → {coordText(v, 99)}</code></li>
      ))}
    </ul>
  );
}
