// @vitest-environment jsdom
// The drawing of the graph types: the shared plot component, the full-size window (zoom redraws from the maths) and the node face.
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import * as A from '../core/algebra';
import * as R from '../core/algebra/rational';
import { buildOde, buildParametric, buildRelation, buildSequence } from '../core/graphing/build';
import type { Plot } from '../core/equation';
import { DETAIL_H, DETAIL_PAD, DETAIL_W, EquationPlot } from './EquationPlot';
import { PlotView } from './PlotView';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const mount = () => { const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host); return { host, root, done: () => act(async () => { root.unmount(); host.remove(); }) }; };
const p = (s: string) => A.simplify(A.parse(s));
const W = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
const ok = (b: { ok: boolean }): Plot => { const r = b as { ok: true; plot: Plot }; if (!r.ok) throw new Error((b as unknown as { error: string }).error); return r.plot; };

describe('EquationPlot draws geometry layers', () => {
  it('a relation: one path per curve, a fill for an inequality, dashed for a strict boundary', async () => {
    const plot = ok(buildRelation([p('x^2+y^2<25'), p('x*y=4')], { win: W, res: 100, equal: true, yAuto: true }));
    const m = mount();
    await act(async () => m.root.render(<EquationPlot plot={plot} detail />));
    expect(m.host.querySelectorAll('.eq-fill').length).toBe(1);
    const curves = [...m.host.querySelectorAll('.eq-curve')];
    expect(curves.length).toBe(2);
    expect(curves[0]!.getAttribute('stroke-dasharray')).toBeTruthy();
    expect(curves[1]!.getAttribute('stroke-dasharray')).toBeNull();
    expect(curves[0]!.getAttribute('stroke')).not.toBe(curves[1]!.getAttribute('stroke'));
    await m.done();
  });
  it('a parametric curve in the compact node face has axes and a path, and an accessible title', async () => {
    const plot = ok(buildParametric(p('cos(t)'), p('sin(t)'), { t0: 0, t1: 2 * Math.PI, samples: 100, angle: 'rad', win: W, equal: true, yAuto: true }));
    const m = mount();
    await act(async () => m.root.render(<EquationPlot plot={plot} />));
    expect(m.host.querySelectorAll('.eq-axis').length).toBe(2);
    expect(m.host.querySelector('.eq-curve')!.getAttribute('d')).toMatch(/Z$/);
    expect(m.host.querySelector('svg')!.getAttribute('role')).toBe('img');
    expect(m.host.querySelector('title')!.textContent).toMatch(/cos/);
    await m.done();
  });
  it('sequence points are discrete, with stems when asked', async () => {
    const seq = buildSequence({ form: 'explicit', expr: p('n^2'), order: 1, init: [], n0: 1, n1: 6, style: 'stems', win: W, yAuto: true });
    const m = mount();
    await act(async () => m.root.render(<EquationPlot plot={ok(seq)} detail />));
    const g = m.host.querySelector('.eq-points')!;
    expect(g.querySelectorAll('path').length).toBe(2); // stems + dots
    expect(g.querySelector('path:last-child')!.getAttribute('d')!.match(/h0/g)!.length).toBe(6);
    await m.done();
  });
  it('a solution curve and its initial-condition marker', async () => {
    const r = buildOde({ rhs: A.parse('y'), dep: 'y', ivar: 'x', order: 1, x0: R.qi(0), y0: [R.qi(1)], v0: [], win: { xMin: 0, xMax: 2, yMin: 0, yMax: 8 }, yAuto: true, method: 'rk45', tol: 1e-6, steps: 100, maxSteps: 5000 });
    const m = mount();
    await act(async () => m.root.render(<EquationPlot plot={ok(r)} detail />));
    expect(m.host.querySelectorAll('.eq-curve').length).toBe(1);
    expect(m.host.querySelectorAll('.eq-points').length).toBe(1);
    await m.done();
  });
});

describe('PlotView redraws a graph from its mathematics', () => {
  it('zooming resamples the relation for the new window instead of scaling the old picture', async () => {
    const plot = ok(buildRelation([p('x^2+y^2=25')], { win: W, res: 80, equal: true, yAuto: true }));
    let calls = 0;
    const counted: Plot = { ...plot, resample: (w) => { calls++; return plot.resample!(w); } };
    const m = mount();
    await act(async () => m.root.render(<PlotView plot={counted} />));
    const before = calls;
    const zoomIn = m.host.querySelector('button[aria-label="Zoom in"]') as HTMLButtonElement;
    await act(async () => zoomIn.click());
    expect(calls).toBeGreaterThan(before);
    const reset = m.host.querySelector('button[aria-label="Reset the view"]') as HTMLButtonElement;
    await act(async () => reset.click());
    expect(m.host.querySelectorAll('.eq-curve').length).toBe(1);
    await m.done();
  });
  it('an equal-axes graph is fitted to the full-size frame: a unit is as long on y as on x', async () => {
    const plot = ok(buildRelation([p('x^2+y^2=25')], { win: W, res: 80, equal: true, yAuto: true }));
    let seen: { xMin: number; xMax: number; yMin: number; yMax: number } | null = null;
    const spy: Plot = { ...plot, resample: (w) => { seen = w; return plot.resample!(w); } };
    const m = mount();
    await act(async () => m.root.render(<PlotView plot={spy} />));
    const w = seen!;
    // the full-size frame's plot area is square (DETAIL_W−pads × DETAIL_H−pads), so equal axes give a 1:1 window
    const aspect = (DETAIL_W - DETAIL_PAD.l - DETAIL_PAD.r) / (DETAIL_H - DETAIL_PAD.t - DETAIL_PAD.b);
    expect((w.xMax - w.xMin) / (w.yMax - w.yMin)).toBeCloseTo(aspect, 6);
    await m.done();
  });
});
