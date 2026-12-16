import { describe, expect, it } from 'vitest';
import * as A from '../algebra';
import * as X from '../algebra/expr';
import * as R from '../algebra/rational';
import type { Layer, Plot } from '../equation';
import { buildOde, buildParametric, buildPolar, buildRelation, buildSequence, startWindow, type Built } from './build';
import { compileExpr, withAngle } from './compile';
import { classifyConic, buildTemplate, symbolic, validateTemplate } from './templates';
import { fitEqual, integrate, sampleCurve, traceImplicit } from './sample';

const W = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
const p = (s: string) => A.simplify(A.parse(s));
const ok = (b: Built): Plot => { if (!b.ok) throw new Error(b.error); return b.plot; };
const lines = (pl: Plot) => pl.layers!.filter((l): l is Extract<Layer, { kind: 'lines' }> => l.kind === 'lines');
const maxErr = (runs: number[][], f: (x: number, y: number) => number) => { let m = 0; for (const r of runs) for (let i = 0; i < r.length; i += 2) m = Math.max(m, Math.abs(f(r[i]!, r[i + 1]!))); return m; };

describe('compile: exact Expr → doubles', () => {
  it('evaluates structure, not text, and keeps rationals exact until the last step', () => {
    const f = compileExpr(p('(x-1/3)^2 + 2'), ['x']);
    expect(f(Float64Array.of(1 / 3))).toBeCloseTo(2, 14);
    expect(compileExpr(p('x^(1/3)'), ['x'])(Float64Array.of(-8))).toBeCloseTo(-2, 12);
    expect(compileExpr(p('sqrt(x)'), ['x'])(Float64Array.of(-1))).toBeNaN();
  });
  it('names the unbound variable', () => { expect(() => compileExpr(p('a*x'), ['x'])).toThrow(/a/); });
  it('reads trigonometric arguments in degrees on request', () => {
    expect(compileExpr(p('sin(x)'), ['x'], { angle: 'deg' })(Float64Array.of(30))).toBeCloseTo(0.5, 12);
    expect(compileExpr(withAngle('deg', () => p('asin(1/2)')), [], { angle: 'deg' })(new Float64Array(0))).toBeCloseTo(30, 12);
    expect(withAngle('deg', () => A.show(p('sin(30)')))).toBe('1/2');
    expect(A.show(p('sin(30)'))).not.toBe('1/2');
  });
});

describe('relations (marching squares)', () => {
  it('draws a circle as one closed curve of radius 5', () => {
    const pl = ok(buildRelation([p('x^2+y^2=25')], { win: W, res: 160, equal: false, yAuto: false }));
    const ls = lines(pl)[0]!;
    expect(ls.runs.length).toBe(1);
    expect(ls.closed![0]).toBe(true);
    expect(maxErr(ls.runs, (x, y) => Math.hypot(x, y) - 5)).toBeLessThan(0.01);
  });
  it('keeps both branches of a hyperbola apart, and both are on the curve', () => {
    const pl = ok(buildRelation([p('x^2-y^2=1')], { win: W, res: 160, equal: false, yAuto: false }));
    const ls = lines(pl)[0]!;
    expect(ls.runs.length).toBe(2);
    expect(maxErr(ls.runs, (x, y) => x * x - y * y - 1)).toBeLessThan(0.05);
  });
  it('xy = 4: two branches, none through the axes', () => {
    const ls = lines(ok(buildRelation([p('x*y=4')], { win: W, res: 160, equal: false, yAuto: false })))[0]!;
    expect(ls.runs.length).toBe(2);
    expect(maxErr(ls.runs, (x, y) => x * y - 4)).toBeLessThan(0.1);
  });
  it('y² = x³ − x: an oval and an unbounded branch (disconnected components)', () => {
    const ls = lines(ok(buildRelation([p('y^2=x^3-x')], { win: { xMin: -2, xMax: 3, yMin: -4, yMax: 4 }, res: 240, equal: false, yAuto: false })))[0]!;
    expect(ls.runs.length).toBe(2);
    expect(ls.closed!.filter(Boolean).length).toBe(1);
  });
  it('does not draw a line through a pole: y = 1/x as a relation has two branches', () => {
    const ls = lines(ok(buildRelation([p('y=1/x')], { win: W, res: 160, equal: false, yAuto: false })))[0]!;
    expect(ls.runs.length).toBe(2);
    for (const r of ls.runs) { const xs = r.filter((_, i) => i % 2 === 0); expect(xs.every((x) => x > 0) || xs.every((x) => x < 0)).toBe(true); }
  });
  it('leaves undefined regions empty: x = sqrt(y) has no points for y < 0', () => {
    const ls = lines(ok(buildRelation([p('x=sqrt(y)')], { win: W, res: 160, equal: false, yAuto: false })))[0]!;
    expect(ls.runs.length).toBeGreaterThan(0);
    for (const r of ls.runs) for (let i = 1; i < r.length; i += 2) expect(r[i]!).toBeGreaterThan(-0.2);
  });
  it('shades the solution of an inequality and dashes a strict boundary', () => {
    const pl = ok(buildRelation([p('x^2+y^2<25')], { win: W, res: 120, equal: false, yAuto: false }));
    const fill = pl.layers!.find((l) => l.kind === 'fill') as Extract<Layer, { kind: 'fill' }>;
    let area = 0;
    for (let i = 0; i < fill.rects.length; i += 4) area += (fill.rects[i + 2]! - fill.rects[i]!) * (fill.rects[i + 3]! - fill.rects[i + 1]!);
    expect(area).toBeGreaterThan(Math.PI * 25 * 0.93);
    expect(area).toBeLessThan(Math.PI * 25 * 1.07);
    expect(lines(pl)[0]!.dashed).toBe(true);
    const ge = ok(buildRelation([p('x^2+y^2>=25')], { win: W, res: 120, equal: false, yAuto: false }));
    expect(lines(ge)[0]!.dashed).toBe(false);
  });
  it('refuses what has no curve, naming the reason', () => {
    expect(buildRelation([p('x^2+y^2')], { win: W, res: 100, equal: false, yAuto: false }).ok).toBe(false);
    const ne = buildRelation([A.parse('x != y')], { win: W, res: 100, equal: false, yAuto: false });
    expect(ne.ok).toBe(false);
  });
  it('finds a thin loop that the grid corners alone would miss', () => {
    const t = traceImplicit((x, y) => x * x + y * y - 0.01, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 }, 10);
    expect(t.runs.length).toBe(1);
  });
  it('fits equal axes to the drawing area', () => {
    const w = fitEqual(W, 2);
    expect((w.xMax - w.xMin) / (w.yMax - w.yMin)).toBeCloseTo(2, 12);
    const s = startWindow(W, { equal: true, yAuto: true });
    expect(s.xMax - s.xMin).toBeGreaterThan(0);
  });
});

describe('equation templates', () => {
  const co = (m: Record<string, string>) => (n: string) => (m[n] !== undefined ? p(m[n]!) : X.sym(n));
  it('circle: (x−h)² + (y−k)² = r², exact', () => {
    const b = buildTemplate('circle', '', co({ h: '1', k: '-2', r: '3' }));
    expect(A.show(b.rel)).toMatch(/=/);
    const F = compileExpr(X.sub((b.rel as { l: X.Expr }).l, (b.rel as { r: X.Expr }).r), ['x', 'y']);
    expect(F(Float64Array.of(4, -2))).toBeCloseTo(0, 12);
    expect(F(Float64Array.of(1, 1))).toBeCloseTo(0, 12);
    expect(F(Float64Array.of(1, -2))).toBeCloseTo(-9, 12);
  });
  it('line and unrotated vertical parabola are functions; rotation turns a parabola into a relation', () => {
    expect(buildTemplate('line', '', co({ m: '2', b: '1' })).yOfX).toBeDefined();
    expect(buildTemplate('parabola', 'vertical', co({ a: '1', h: '0', k: '0', rot: '0' })).yOfX).toBeDefined();
    expect(buildTemplate('parabola', 'vertical', co({ a: '1', h: '0', k: '0', rot: '30' })).yOfX).toBeUndefined();
    expect(buildTemplate('parabola', 'horizontal', co({ a: '1', h: '0', k: '0', rot: '0' })).yOfX).toBeUndefined();
  });
  it('a rotated ellipse stays exact and is on the curve: points of the rotated axes', () => {
    const b = buildTemplate('ellipse', '', co({ h: '0', k: '0', a: '4', b: '2', rot: '90' }));
    const F = compileExpr(X.sub((b.rel as { l: X.Expr }).l, (b.rel as { r: X.Expr }).r), ['x', 'y']);
    expect(F(Float64Array.of(0, 4))).toBeCloseTo(0, 10); // the long axis now points along y
    expect(F(Float64Array.of(2, 0))).toBeCloseTo(0, 10);
    expect(F(Float64Array.of(4, 0))).toBeGreaterThan(1);
    // 30° gives exact √3/2 coefficients, never a decimal
    expect(A.show(buildTemplate('ellipse', '', co({ h: '0', k: '0', a: '4', b: '2', rot: '30' })).rel)).toMatch(/√3|sqrt|3\^\(1\/2\)/);
  });
  it('hyperbola in both orientations has two branches', () => {
    for (const orient of ['horizontal', 'vertical']) {
      const b = buildTemplate('hyperbola', orient, co({ h: '0', k: '0', a: '2', b: '1', rot: '0' }));
      expect(lines(ok(buildRelation([b.rel], { win: W, res: 200, equal: false, yAuto: false })))[0]!.runs.length).toBe(2);
    }
  });
  it('validates parameters and refuses degenerate shapes', () => {
    const c = (m: Record<string, string>) => (n: string) => p(m[n] ?? '1');
    expect(validateTemplate('circle', c({ r: '0' }))).toMatch(/radius/);
    expect(validateTemplate('circle', c({ r: '-2' }))).toMatch(/radius/);
    expect(validateTemplate('ellipse', c({ a: '0' }))).toMatch(/a ≠ 0/);
    expect(validateTemplate('parabola', c({ a: '0' }))).toMatch(/line/);
    expect(validateTemplate('circle', c({ r: '2' }))).toBeUndefined();
    expect(symbolic('m')).toEqual(X.sym('m'));
  });
  it('classifies general conics exactly, including degenerate ones', () => {
    const k = (...v: string[]) => classifyConic(v.map(p))!.type;
    expect(k('1', '0', '1', '0', '0', '-25')).toBe('circle');
    expect(k('1', '0', '4', '0', '0', '-4')).toBe('ellipse');
    expect(k('1', '0', '0', '0', '-1', '0')).toBe('parabola');
    expect(k('1', '0', '-1', '0', '0', '-1')).toBe('hyperbola');
    expect(k('1', '0', '-1', '0', '0', '0')).toBe('lines');
    expect(k('1', '0', '1', '0', '0', '0')).toBe('point');
    expect(k('1', '0', '1', '0', '0', '1')).toBe('imaginary');
    expect(k('0', '0', '0', '1', '1', '0')).toBe('line');
    expect(k('1', '1', '1', '0', '0', '-3')).toBe('ellipse');
    const pt = classifyConic(['1', '0', '1', '-2', '-4', '5'].map(p))!;
    expect(pt.type).toBe('point');
    expect(pt.point).toEqual([1, 2]);
  });
});

describe('parametric and polar', () => {
  const full = { t0: 0, t1: 2 * Math.PI, samples: 200, angle: 'rad' as const, win: W, equal: true, yAuto: true };
  it('x = cos t, y = sin t is one closed unit circle', () => {
    const pl = ok(buildParametric(p('cos(t)'), p('sin(t)'), full));
    const l = lines(pl)[0]!;
    expect(l.runs.length).toBe(1);
    expect(l.closed![0]).toBe(true);
    expect(maxErr(l.runs, (x, y) => Math.hypot(x, y) - 1)).toBeLessThan(1e-9);
    expect(pl.equal).toBe(true);
  });
  it('keeps loops (a Lissajous/limaçon crossing itself) as one run in parameter order', () => {
    const l = lines(ok(buildParametric(p('2*cos(t)+cos(2*t)'), p('2*sin(t)-sin(2*t)'), full)))[0]!;
    expect(l.runs.length).toBe(1);
  });
  it('does not join across a discontinuity: (t, 1/t) over [-2, 2]', () => {
    const pl = ok(buildParametric(p('t'), p('1/t'), { ...full, t0: -2, t1: 2, yAuto: false, equal: false, win: { xMin: -2, xMax: 2, yMin: -5, yMax: 5 } }));
    const runs = lines(pl)[0]!.runs;
    expect(runs.length).toBeGreaterThanOrEqual(2);
    for (const r of runs) { const xs = r.filter((_, i) => i % 2 === 0); expect(xs.every((x) => x >= 0) || xs.every((x) => x <= 0)).toBe(true); }
  });
  it('reaches the edge of a domain instead of stopping early: (t, sqrt t)', () => {
    const l = lines(ok(buildParametric(p('t'), p('sqrt(t)'), { ...full, t0: -1, t1: 1, yAuto: false, equal: false, win: { xMin: -1, xMax: 1, yMin: -1, yMax: 2 } })))[0]!;
    const xs = l.runs[0]!.filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeLessThan(1e-6);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
  });
  it('degree units are explicit: x = cos t, y = sin t with t in degrees over [0, 360]', () => {
    const pl = ok(buildParametric(p('cos(t)'), p('sin(t)'), { ...full, t1: 360, angle: 'deg' }));
    expect(maxErr(lines(pl)[0]!.runs, (x, y) => Math.hypot(x, y) - 1)).toBeLessThan(1e-9);
    expect(lines(pl)[0]!.closed![0]).toBe(true);
  });
  it('polar r = 2 + 2cos θ is a cardioid through (4, 0) and the pole', () => {
    const l = lines(ok(buildPolar(p('2+2*cos(theta)'), full)))[0]!;
    const xs = l.runs.flatMap((r) => r.filter((_, i) => i % 2 === 0));
    expect(Math.max(...xs)).toBeCloseTo(4, 3);
    expect(Math.min(...xs)).toBeCloseTo(-0.25 * 1, 0); // leftmost point x = −1/4 ... (r = 2+2cosθ gives min x = −0.25)
    expect(l.closed![0]).toBe(true);
  });
  it('polar r = sin 3θ is a three-petal rose, bounded by 1', () => {
    const pl = ok(buildPolar(p('sin(3*theta)'), { ...full, t1: Math.PI }));
    expect(maxErr(lines(pl)[0]!.runs, (x, y) => Math.max(0, Math.hypot(x, y) - 1))).toBeLessThan(1e-9);
  });
  it('a negative radius is the opposite point: r = −1 is the unit circle too, and r = θ in degrees uses degrees', () => {
    expect(maxErr(lines(ok(buildPolar(p('-1'), full)))[0]!.runs, (x, y) => Math.hypot(x, y) - 1)).toBeLessThan(1e-9);
    const deg = lines(ok(buildPolar(p('theta'), { ...full, angle: 'deg', t0: 0, t1: 90 })))[0]!.runs[0]!;
    // at θ = 90° the point is (0, r) with r = 90 (θ is a number of degrees), not r = π/2
    expect(deg[deg.length - 1]).toBeCloseTo(90, 6);
  });
  it('sampleCurve: bounded work however many samples are asked for', () => {
    const c = sampleCurve((t) => [t, Math.sin(t)], 0, 10, 1e9, W);
    expect(c.runs[0]!.length / 2).toBeLessThanOrEqual(120001);
  });
  it('polar bounds must increase', () => { expect(buildPolar(p('1'), { ...full, t0: 1, t1: 1 }).ok).toBe(false); });
});

describe('sequences', () => {
  const base = { form: 'explicit' as const, order: 1 as const, init: [], n0: 1, n1: 10, style: 'points' as const, win: W, yAuto: true };
  it('explicit aₙ = 1/n keeps exact fractions', () => {
    const r = buildSequence({ ...base, expr: p('1/n') });
    expect(r.ok).toBe(true);
    expect(r.terms!.map((t) => t.exact).slice(0, 4)).toEqual(['1', '1/2', '1/3', '1/4']);
    expect(r.terms![9]!.value).toBeCloseTo(0.1, 15);
  });
  it('explicit aₙ = 2ⁿ: exact big values, drawn as discrete points', () => {
    const r = buildSequence({ ...base, expr: p('2^n'), n0: 0, n1: 70 });
    expect(r.terms![70]!.exact).toBe('1180591620717411303424');
    const layer = (r as { ok: true; plot: Plot }).plot.layers![0] as Extract<Layer, { kind: 'points' }>;
    expect(layer.kind).toBe('points');
    expect(layer.connect).toBe(false);
  });
  it('an undefined term is left out, not invented: 1/n at n = 0', () => {
    const r = buildSequence({ ...base, expr: p('1/n'), n0: 0, n1: 3 });
    expect(r.terms!.map((t) => t.n)).toEqual([1, 2, 3]);
    expect((r as { warnings: string[] }).warnings.join(' ')).toMatch(/undefined/);
  });
  it('recursive a₀ = 1, aₙ₊₁ = 2aₙ gives 2ⁿ, in order of dependency', () => {
    const r = buildSequence({ ...base, form: 'recursive', expr: p('2*a'), init: [R.qi(1)], n0: 0, n1: 10 });
    expect(r.terms!.map((t) => t.value)).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]);
  });
  it('recursion may use the index: aₙ₊₁ = aₙ + n (triangular numbers)', () => {
    const r = buildSequence({ ...base, form: 'recursive', expr: p('a+n'), init: [R.qi(0)], n0: 0, n1: 6 });
    expect(r.terms!.map((t) => t.value)).toEqual([0, 0, 1, 3, 6, 10, 15]);
  });
  it('second order: Fibonacci from two initial values', () => {
    const r = buildSequence({ ...base, form: 'recursive', order: 2, expr: p('a+b'), init: [R.qi(0), R.qi(1)], n0: 0, n1: 12 });
    expect(r.terms!.map((t) => t.value)).toEqual([0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144]);
  });
  it('an exact recurrence stays exact: aₙ₊₁ = 1/2 aₙ + 1/3', () => {
    const r = buildSequence({ ...base, form: 'recursive', expr: p('a/2+1/3'), init: [R.qi(1)], n0: 0, n1: 3 });
    expect(r.terms!.map((t) => t.exact)).toEqual(['1', '5/6', '3/4', '17/24'].map((s, i) => (i === 3 ? '17/24' : s)).slice(0, 4).map((s) => s));
  });
  it('detects a runaway recurrence and stops with a message', () => {
    const r = buildSequence({ ...base, form: 'recursive', expr: p('a^2'), init: [R.qi(3)], n0: 0, n1: 60 });
    expect(r.ok).toBe(true);
    expect(r.terms!.length).toBeLessThan(15);
    expect((r as { warnings: string[] }).warnings.join(' ')).toMatch(/stops at n/);
  });
  it('a recurrence without an initial value or a bad range is refused, and a huge range is built', () => {
    expect(buildSequence({ ...base, form: 'recursive', expr: p('2*a'), init: [] }).ok).toBe(false);
    expect(buildSequence({ ...base, expr: p('n'), n0: 5, n1: 1 }).ok).toBe(false);
    // No terms cap: a million-term range is built (the stack-safe y-fit keeps it that way).
    expect(buildSequence({ ...base, expr: p('n'), n0: 0, n1: 1e6 }).ok).toBe(true);
    expect(buildSequence({ ...base, expr: p('c*n') }).ok).toBe(false);
  });
});

const ode = (rhs: string, y0: string[], extra: Record<string, unknown> = {}) => buildOde({
  rhs: A.parse(rhs), dep: 'y', ivar: 'x', order: 1, x0: R.qi(0), y0: y0.map((s) => R.parseQ(s)!), v0: [], win: { xMin: 0, xMax: 2, yMin: -1, yMax: 10 },
  yAuto: true, method: 'rk45', tol: 1e-8, steps: 100, maxSteps: 20000,
  equation: X.rel('=', { k: 'deriv', f: 'y', o: 1 }, A.parse(rhs)), ...extra,
} as Parameters<typeof buildOde>[0]);

describe('differential equations', () => {
  it('dy/dx = y, y(0) = 1 follows eˣ to the tolerance, and is labelled numerical', () => {
    const pl = ok(ode('y', ['1']));
    const run = lines(pl)[0]!.runs[0]!;
    for (let i = 0; i < run.length; i += 2) expect(Math.abs(run[i + 1]! - Math.exp(run[i]!))).toBeLessThan(1e-5);
    expect(run[run.length - 2]).toBe(2);
    expect(lines(pl)[0]!.label).toMatch(/numerical/);
    expect(pl.notes!.join(' ')).toMatch(/approximation, not an exact formula/);
  });
  it('compares several initial conditions in one graph', () => {
    const pl = ok(ode('-y', ['1', '2', '-1']));
    expect(lines(pl).length).toBe(3);
    for (const [i, y0] of [1, 2, -1].entries()) { const r = lines(pl)[i]!.runs[0]!; expect(r[r.length - 1]).toBeCloseTo(y0 * Math.exp(-2), 5); }
  });
  it('dy/dx = x − y: y = x − 1 + 2e⁻ˣ', () => {
    const pl = ok(ode('x-y', ['1']));
    const r = lines(pl)[0]!.runs[0]!;
    expect(r[r.length - 1]).toBeCloseTo(2 - 1 + 2 * Math.exp(-2), 5);
  });
  it('integrates backwards from x₀ inside the window, in increasing x order', () => {
    const pl = ok(ode('y', ['1'], { x0: R.qi(1), win: { xMin: 0, xMax: 2, yMin: 0, yMax: 8 } }));
    const r = lines(pl)[0]!.runs[0]!;
    expect(r[0]).toBe(0);
    expect(r[1]).toBeCloseTo(Math.exp(-1), 5);
    const xs = r.filter((_, i) => i % 2 === 0);
    expect(xs.every((x, i) => i === 0 || x > xs[i - 1]!)).toBe(true);
  });
  it('second order y″ = −y, y(0) = 0, y′(0) = 1 is sin x', () => {
    const pl = ok(ode('-y', ['0'], { order: 2, v0: [R.qi(1)], win: { xMin: 0, xMax: 6, yMin: -2, yMax: 2 } }));
    const r = lines(pl)[0]!.runs[0]!;
    for (let i = 0; i < r.length; i += 2) expect(Math.abs(r[i + 1]! - Math.sin(r[i]!))).toBeLessThan(1e-5);
  });
  it('fixed-step RK4 converges at fourth order: halving the step cuts the error ~16×', () => {
    const err = (steps: number) => { const r = integrate((_x, y, o) => { o[0] = y[0]!; }, 0, [1], 1, { method: 'rk4', rtol: 0, atol: 0, steps, maxSteps: 0, blowup: 1e9 }); return Math.abs(r.ys[r.ys.length - 1]! - Math.E); };
    const e1 = err(10), e2 = err(20);
    expect(e1 / e2).toBeGreaterThan(12);
    expect(e1 / e2).toBeLessThan(20);
    expect(e2).toBeLessThan(1e-5);
  });
  it('adaptive steps are tighter with a tighter tolerance', () => {
    const run = (tol: number) => { const r = integrate((_x, y, o) => { o[0] = Math.cos(5 * _x) * y[0]!; }, 0, [1], 4, { method: 'rk45', rtol: tol, atol: tol, steps: 20, maxSteps: 50000, blowup: 1e9 }); return r.steps; };
    expect(run(1e-10)).toBeGreaterThan(run(1e-3));
  });
  it('y′ = y², y(0) = 1 blows up at x = 1: the curve stops there, with a message, not a made-up tail', () => {
    const pl = ok(ode('y^2', ['1'], { win: { xMin: 0, xMax: 3, yMin: 0, yMax: 10 } }));
    const r = lines(pl)[0]!.runs[0]!;
    expect(r[r.length - 2]).toBeLessThan(1.001);
    expect(pl.notes!.join(' ')).toMatch(/grows without bound/);
  });
  it('an undefined derivative stops integration explicitly: y′ = 1/(x − 1) from x = 0', () => {
    const pl = ok(ode('1/(x-1)', ['0'], { win: { xMin: 0, xMax: 3, yMin: -5, yMax: 5 } }));
    const r = lines(pl)[0]!.runs[0]!;
    expect(r[r.length - 2]).toBeLessThan(1.0001);
    expect(pl.notes!.join(' ')).toMatch(/stopped at x/);
  });
  it('refuses: a missing initial condition, an unbound parameter, y′ on the right of a first-order equation, a bad window', () => {
    expect(ode('y', []).ok).toBe(false);
    expect(ode('k*y', ['1']).ok).toBe(false);
    expect(ode('y+yp', ['1']).ok).toBe(false);
    expect(ode('y', ['1'], { win: { xMin: 2, xMax: 1, yMin: 0, yMax: 1 } }).ok).toBe(false);
    expect(ode('-y', ['0'], { order: 2 }).ok).toBe(false);
  });
  it('reports the Algebra Engine closed form beside the numerical curve (linear, constant coefficients)', () => {
    const pl = ok(ode('y', ['1']));
    expect(pl.notes!.join(' ')).toMatch(/Closed form \(Algebra Engine\)/);
    const nl = ok(ode('y^2', ['1'], { win: { xMin: 0, xMax: 0.5, yMin: 0, yMax: 3 } }));
    expect(nl.notes!.join(' ')).toMatch(/No closed form/);
  });
});
