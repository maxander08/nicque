// The full-size 2D graph of the Calculus Engine and of a Meter that draws equations: the curves are drawn by EquationPlot, and here they can be dragged
// (panned) and zoomed. The curves are worked out again for whatever part of the plane is in view, so zooming in shows more detail rather than a
// bigger picture of the same samples. Double-click, or the reset button, brings back the window the module asked for.
import { useMemo, useRef, useState } from 'react';
import { samplePlot, type EquationData, type Plot } from '../core/equation';
import { EquationPlot } from './EquationPlot';
import { GraphTools, svgPoint, useGraphGestures } from './useGraphGestures';

interface Win { xMin: number; xMax: number; yMin: number; yMax: number }
// the geometry of EquationPlot's full-size view
const W = 720, H = 440, PAD = { l: 52, r: 16, t: 14, b: 30 };
const IW = W - PAD.l - PAD.r, IH = H - PAD.t - PAD.b;

export function PlotView({ plot }: { plot: Plot }) {
  const box = useRef<HTMLDivElement>(null);
  const [win, setWin] = useState<Win | null>(null);
  // a different set of curves starts from its own window again
  const key = plot.curves.map((c) => c.expr).join('\n');
  const keyRef = useRef(key);
  if (keyRef.current !== key) { keyRef.current = key; if (win) setWin(null); }
  const base: Win = { xMin: plot.xMin, xMax: plot.xMax, yMin: plot.yMin, yMax: plot.yMax };
  const shown = useMemo<Plot>(() => {
    if (!win) return plot;
    const data: EquationData = { kind: 'nes', exprs: plot.curves.map((c) => c.expr), xMin: win.xMin, xMax: win.xMax, yMin: win.yMin, yMax: win.yMax, yAuto: false, samples: 800, t: plot.t };
    const r = samplePlot(data);
    return r.ok ? r.plot : plot;
  }, [win, plot]);
  const svgOf = () => box.current?.querySelector('svg') as SVGSVGElement | null;
  const cur = () => win ?? base;
  const zoomBy = (f: number, cx?: number, cy?: number) => {
    const svg = svgOf(), w = cur();
    let fx = 0.5, fy = 0.5; // the fixed point, as a fraction of the plot area
    if (svg && cx !== undefined && cy !== undefined) { const p = svgPoint(svg, cx, cy); fx = Math.min(1, Math.max(0, (p.x - PAD.l) / IW)); fy = Math.min(1, Math.max(0, 1 - (p.y - PAD.t) / IH)); }
    const sx = (w.xMax - w.xMin), sy = (w.yMax - w.yMin);
    const bx = base.xMax - base.xMin, by = base.yMax - base.yMin;
    const nx = Math.min(bx * 1e6, Math.max(bx * 1e-9, sx / f)), ny = Math.min(by * 1e6, Math.max(by * 1e-9, sy / f));
    const ax = w.xMin + fx * sx, ay = w.yMin + fy * sy;
    setWin({ xMin: ax - fx * nx, xMax: ax + (1 - fx) * nx, yMin: ay - fy * ny, yMax: ay + (1 - fy) * ny });
  };
  useGraphGestures(box, {
    pan: (dx, dy) => {
      const svg = svgOf(), w = cur(), px = svg ? svgPoint(svg, 0, 0).px : 1;
      const ux = (dx / px / IW) * (w.xMax - w.xMin), uy = (dy / px / IH) * (w.yMax - w.yMin);
      setWin({ xMin: w.xMin - ux, xMax: w.xMax - ux, yMin: w.yMin + uy, yMax: w.yMax + uy });
    },
    zoom: zoomBy,
    reset: () => setWin(null),
  });
  return (
    <div className="gv-wrap">
      <div ref={box} className="gv gv-plot" tabIndex={0} data-interactive="">
        <EquationPlot plot={shown} detail />
      </div>
      <GraphTools onZoom={(f) => zoomBy(f)} onReset={() => setWin(null)} />
    </div>
  );
}
