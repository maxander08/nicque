import type { Plot } from '../core/equation';
import { tr } from '../i18n';
import { niceTicks } from '../core/equation';
import { fmtNum } from '../core/util';
import { labelWidth, thinTicks } from './labels';
import '../nes/nes.css';

/** Curve colours: the first is the Meter's white, the rest are the environment's family accents. */
export const CURVE_COLORS = ['#ffffff', '#2fd9cf', '#ffc933', '#ff8a50', '#a259ff', '#3ddc97', '#6fd3ee', '#ff5f8f'];
/** Axis lines are deliberately dim: they orient the eye without competing with the curves. */
const AXIS = '#8a8a8a';
const AXIS_OPACITY = 0.5;

function pathFor(ys: (number | null)[], plot: Plot, X: (x: number) => number, Y: (y: number) => number): string {
  const n = ys.length, span = plot.yMax - plot.yMin;
  const lo = plot.yMin - span, hi = plot.yMax + span;
  const clampY = (y: number) => Math.max(plot.yMin - 8 * span, Math.min(plot.yMax + 8 * span, y));
  let d = '';
  let prev: number | null = null;
  for (let i = 0; i < n; i++) {
    const y = ys[i];
    if (y === null) { prev = null; continue; }
    const x = plot.xMin + ((plot.xMax - plot.xMin) * i) / (n - 1);
    // Lift the pen across asymptotes (e.g. tan, 1/x) instead of drawing a vertical streak.
    const jump = prev !== null && Math.abs(y - prev) > 2 * span && (y < lo || y > hi || prev < lo || prev > hi);
    d += `${prev === null || jump ? 'M' : 'L'}${X(x).toFixed(2)} ${Y(clampY(y)).toFixed(2)}`;
    prev = y;
  }
  return d;
}

/** The full-size view of a graph. The frame of the curves is a square (as it is on the node), so that a unit is as long across as it is up: a circle is a circle, whatever
 *  the shape of the window it is shown in (the picture is fitted to it, never stretched). The margins hold the tick numbers. */
export const DETAIL_PAD = { l: 52, r: 16, t: 14, b: 30 };
export const DETAIL_PLOT = 400;
export const DETAIL_W = DETAIL_PAD.l + DETAIL_PLOT + DETAIL_PAD.r, DETAIL_H = DETAIL_PAD.t + DETAIL_PLOT + DETAIL_PAD.b;

/**
 * The graph of one or more equations. `detail` adds ticks, tick labels and a frame for the full-size view;
 * the compact version drawn inside a node shows just the curves on dimmed gray axes.
 */
export function EquationPlot({ plot, detail = false, className }: { plot: Plot; detail?: boolean; className?: string }) {
  // On the node the drawing is square (and fitted, never stretched: 'meet'), so a graph is the same shape whatever the shape of the node
  const W = detail ? DETAIL_W : 100, H = detail ? DETAIL_H : 100;
  const pad = detail ? DETAIL_PAD : { l: 2, r: 2, t: 3, b: 3 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const X = (x: number) => pad.l + ((x - plot.xMin) / (plot.xMax - plot.xMin)) * iw;
  const Y = (y: number) => pad.t + (1 - (y - plot.yMin) / (plot.yMax - plot.yMin)) * ih;
  const xAxis = plot.yMin < 0 && plot.yMax > 0;
  const yAxis = plot.xMin < 0 && plot.xMax > 0;
  const fs = 11;
  // Tick numbers that would run into the one before are left out, so the axes never carry overlapping labels, at any width or zoom.
  const allX = detail ? niceTicks(plot.xMin, plot.xMax, 8) : [], allY = detail ? niceTicks(plot.yMin, plot.yMax, 6) : [];
  const xt = thinTicks(allX, X, Math.max(...allX.map((v) => labelWidth(fmtNum(v, 2), fs)), 0) + 10);
  const yt = thinTicks([...allY].reverse(), Y, fs * 1.7).reverse();
  const title = `${[...plot.curves.map((c) => c.expr), ...(plot.layers ?? []).filter((l) => l.kind !== 'fill').map((l) => l.label)].join(' ; ')}  ·  x ∈ [${fmtNum(plot.xMin)}, ${fmtNum(plot.xMax)}]  ·  y ∈ [${fmtNum(plot.yMin, 2)}, ${fmtNum(plot.yMax, 2)}]`;
  const clipId = `plotclip-${detail ? 'd' : 'n'}`;
  const axisProps = { stroke: AXIS, strokeOpacity: AXIS_OPACITY, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const };

  return (
    <svg className={className ?? 'art eqplot'} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={tr('Graph of {title}', { title })} data-i18n-exempt="math">
      <title>{title}</title>
      <defs><clipPath id={clipId}><rect x={pad.l} y={pad.t} width={iw} height={ih} /></clipPath></defs>
      {detail && <rect x={pad.l} y={pad.t} width={iw} height={ih} fill="none" stroke={AXIS} strokeOpacity={0.18} />}
      {detail && xt.map((v) => <g key={`x${v}`}><line x1={X(v)} x2={X(v)} y1={pad.t + ih} y2={pad.t + ih + 4} {...axisProps} /><text className="nes-t" x={X(v)} y={pad.t + ih + 18} fontSize={fs} fill={AXIS} textAnchor="middle" opacity={0.85}>{fmtNum(v, 2)}</text></g>)}
      {detail && yt.map((v) => <g key={`y${v}`}><line x1={pad.l - 4} x2={pad.l} y1={Y(v)} y2={Y(v)} {...axisProps} /><text className="nes-t" x={pad.l - 8} y={Y(v) + 4} fontSize={fs} fill={AXIS} textAnchor="end" opacity={0.85}>{fmtNum(v, 2)}</text></g>)}
      {xAxis && <line className="eq-axis" x1={pad.l} x2={pad.l + iw} y1={Y(0)} y2={Y(0)} {...axisProps} />}
      {yAxis && <line className="eq-axis" x1={X(0)} x2={X(0)} y1={pad.t} y2={pad.t + ih} {...axisProps} />}
      <g clipPath={`url(#${clipId})`}>
        {plot.curves.map((c, i) => (
          <path key={i} d={pathFor(c.ys, plot, X, Y)} fill="none" stroke={CURVE_COLORS[i % CURVE_COLORS.length]} strokeWidth={detail ? 2 : 1.4} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {plot.layers && <GeometryLayers plot={plot} X={X} Y={Y} detail={detail} />}
      </g>
    </svg>
  );
}

const f2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** The geometry of the graph types beyond y = ƒ(x): traced curves (runs are never joined to each other), shaded regions and discrete points. */
function GeometryLayers({ plot, X, Y, detail }: { plot: Plot; X: (x: number) => number; Y: (y: number) => number; detail: boolean }) {
  let series = plot.curves.length;
  const w = detail ? 2 : 1.4;
  return (
    <>
      {plot.layers!.map((l, i) => {
        if (l.kind === 'fill') {
          const d = [];
          for (let k = 0; k + 3 < l.rects.length; k += 4) d.push(`M${f2(X(l.rects[k]!))} ${f2(Y(l.rects[k + 3]!))}H${f2(X(l.rects[k + 2]!))}V${f2(Y(l.rects[k + 1]!))}H${f2(X(l.rects[k]!))}Z`);
          return <path key={i} className="eq-fill" d={d.join('')} fill={CURVE_COLORS[(l.color ?? 0) % CURVE_COLORS.length]} fillOpacity={0.2} stroke="none" />;
        }
        const color = CURVE_COLORS[(l.color ?? series++) % CURVE_COLORS.length];
        if (l.kind === 'lines') {
          const d = l.runs.map((r, ri) => {
            let s = '';
            for (let k = 0; k + 1 < r.length; k += 2) s += `${k === 0 ? 'M' : 'L'}${f2(X(r[k]!))} ${f2(Y(r[k + 1]!))}`;
            return l.closed?.[ri] ? `${s}Z` : s;
          }).join('');
          return <path key={i} className="eq-curve" d={d} fill="none" stroke={color} strokeWidth={w} strokeDasharray={l.dashed ? '5 4' : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />;
        }
        // discrete points: a round dot made from a zero-length stroke, so a stretched compact frame cannot turn it into an ellipse
        let dots = '', stems = '', join = '';
        for (let k = 0; k + 1 < l.pts.length; k += 2) {
          const px = f2(X(l.pts[k]!)), py = f2(Y(l.pts[k + 1]!));
          dots += `M${px} ${py}h0`;
          if (l.stems) stems += `M${px} ${f2(Y(0))}L${px} ${py}`;
          if (l.connect) join += `${k === 0 ? 'M' : 'L'}${px} ${py}`;
        }
        return (
          <g key={i} className="eq-points" stroke={color} fill="none" vectorEffect="non-scaling-stroke" strokeLinecap="round">
            {stems && <path d={stems} strokeWidth={1} vectorEffect="non-scaling-stroke" strokeOpacity={0.7} />}
            {join && <path d={join} strokeWidth={w} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
            <path d={dots} strokeWidth={detail ? 6 : 3.4} vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </>
  );
}
