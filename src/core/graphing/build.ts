// The graph builders: exact NES values (algebra Exprs whose parameters were already substituted) + numeric settings → a Plot.
// One builder per kind of mathematics; each compiles its expressions once (compile.ts), draws through the shared samplers (sample.ts), and returns
// a Plot whose `resample` redraws the same graph for another window, so panning and zooming never re-read the maths.
//   Distinct kinds of data: the exact expression (input), the numeric samples (never stored), the drawn geometry (Plot.layers) and the messages
//   (notes: what was refused or approximated; `error`: why nothing can be drawn). A numerical result is always labelled as one.
import * as X from '../algebra/expr';
import type { Expr } from '../algebra/expr';
import * as R from '../algebra/rational';
import { AlgebraError } from '../algebra/rational';
import { show } from '../algebra/print';
import { solveODE } from '../algebra/solve';
import type { Layer, Plot, Win } from '../equation';
import { compileCached, derivSym, liftDerivatives, qToNumber, type Angle, type Fn } from './compile';
import { chain, clampInt, fitEqual, fitPoints, integrate, sampleCurve, shadeRegion, traceImplicit, type OdeOptions } from './sample';

/** Shape (width ÷ height) of the drawing area inside a node, and of the full-size window. Equal-axes graphs are fitted to it. */
export const COMPACT_ASPECT = 116 / 82;
export const DETAIL_ASPECT = 652 / 396;

export type Built = { ok: true; plot: Plot; warnings: string[] } | { ok: false; error: string };
const fail = (error: string): Built => ({ ok: false, error });
const base = (w: Win, extra: Partial<Plot>): Plot => ({ ...w, curves: [], t: 0, usesT: false, ...extra });
const point = (vars: number): Float64Array => new Float64Array(vars);
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The window to draw: the settings' window; for equal axes fitted to the drawing area, and with an automatic y range tied to the x range. */
export function startWindow(w: Win, o: { equal: boolean; yAuto: boolean }): Win {
  let win = w;
  if (o.yAuto) {
    const c = (w.yMin + w.yMax) / 2, s = (w.xMax - w.xMin) / COMPACT_ASPECT / 2;
    win = { ...w, yMin: c - s, yMax: c + s };
  }
  return o.equal ? fitEqual(win, COMPACT_ASPECT) : win;
}

// ---- relations -----------------------------------------------------------------------------------------------------------------------

const HOLDS: Record<string, (v: number) => boolean> = { '<': (v) => v < 0, '<=': (v) => v <= 0, '>': (v) => v > 0, '>=': (v) => v >= 0 };

export interface RelationOptions { win: Win; res: number; equal: boolean; yAuto: boolean; /** conics that are a single point: drawn as a point, since no curve exists */ points?: [number, number][] }

/** Implicit relations and inequalities in x and y. */
export function buildRelation(rels: readonly Expr[], o: RelationOptions): Built {
  const items: { label: string; F: (x: number, y: number) => number; op: string }[] = [];
  const v = point(2);
  for (const r of rels) {
    if (r.k !== 'rel') return fail('A relation needs “=”, “<”, “>”, “≤” or “≥”, as in x² + y² = 25. For y = ƒ(x) use the Function type.');
    if (r.op === '!=') return fail('“≠” has no curve to draw: it is every point except a curve. Write the curve with “=” and shade with an inequality.');
    try {
      const F = compileCached(X.sub(r.l, r.r), ['x', 'y']);
      items.push({ label: show(r), op: r.op, F: (x, y) => { v[0] = x; v[1] = y; return F(v); } });
    } catch (e) { return fail(errText(e)); }
  }
  if (!items.length) return fail('Enter a relation, for example x^2 + y^2 = 25.');
  const warnings: string[] = [];
  const draw = (w: Win): Plot => {
    const layers: Layer[] = [];
    const notes: string[] = [];
    for (const [ci, it] of items.entries()) {
      const hold = HOLDS[it.op];
      if (hold) {
        const f = shadeRegion(it.F, hold, w, Math.round(o.res / 2));
        layers.push({ kind: 'fill', label: it.label, rects: f.rects, color: ci });
        if (f.undefinedShare > 0.02) notes.push(`${it.label}: ${Math.round(f.undefinedShare * 100)} % of the window is outside its domain and is not shaded.`);
      }
      const t = traceImplicit(it.F, w, o.res);
      // the boundary of a strict inequality is not part of the solution set: dashed
      layers.push({ kind: 'lines', label: it.label, runs: t.runs, closed: t.closed, dashed: it.op === '<' || it.op === '>', color: ci });
      if (t.undefinedShare > 0.02) notes.push(`${it.label}: part of the window is undefined (a root or a logarithm of a negative number, a division by zero); no curve is drawn there.`);
      if (!t.runs.length && !hold) notes.push(`${it.label}: no points of the curve are inside this window.`);
    }
    if (o.points?.length) layers.push({ kind: 'points', color: 2, label: o.points.map(([a, b]) => `(${+a.toPrecision(6)}, ${+b.toPrecision(6)})`).join(' '), pts: o.points.flat() });
    return base(w, { layers, mode: 'relation', equal: o.equal, notes, resample: (nw) => draw(nw) });
  };
  const plot = draw(startWindow(o.win, { equal: o.equal, yAuto: o.yAuto }));
  return { ok: true, plot, warnings: [...warnings, ...(plot.notes ?? []).slice(0, 1)] };
}

// ---- parametric and polar curves -----------------------------------------------------------------------------------------------------

export interface CurveOptions { t0: number; t1: number; samples: number; angle: Angle; win: Win; equal: boolean; yAuto: boolean }

/** x = x(t), y = y(t). `angle` is the unit trigonometric functions read their argument in (t itself is a plain number). */
export function buildParametric(fx: Expr, fy: Expr, o: CurveOptions): Built {
  let X1: Fn, Y1: Fn;
  try { X1 = compileCached(fx, ['t'], { angle: o.angle }); Y1 = compileCached(fy, ['t'], { angle: o.angle }); } catch (e) { return fail(errText(e)); }
  const v = point(1);
  const pt = (t: number) => { v[0] = t; return [X1(v), Y1(v)] as const; };
  return curvePlot('parametric', pt, `x = ${show(fx)},  y = ${show(fy)}`, o);
}

/** r = r(θ): θ is read in `angle`, so degrees and radians are converted once, here, when the Cartesian point is made. A negative r is the opposite point. */
export function buildPolar(r: Expr, o: CurveOptions): Built {
  let R1: Fn;
  try { R1 = compileCached(r, ['theta'], { angle: o.angle }); } catch (e) { return fail(errText(e)); }
  const toRad = o.angle === 'deg' ? Math.PI / 180 : 1;
  const v = point(1);
  const pt = (t: number) => { v[0] = t; const rr = R1(v), a = t * toRad; return [rr * Math.cos(a), rr * Math.sin(a)] as const; };
  return curvePlot('polar', pt, `r = ${show(r)}`, o);
}

function curvePlot(mode: string, pt: (t: number) => readonly [number, number], label: string, o: CurveOptions): Built {
  if (!(o.t1 > o.t0)) return fail('The upper bound has to be greater than the lower bound.');
  const draw = (w: Win): Plot => {
    const c = sampleCurve(pt, o.t0, o.t1, o.samples, w);
    const notes: string[] = [];
    if (c.breaks) notes.push(`${c.breaks} discontinuit${c.breaks === 1 ? 'y' : 'ies'}: the curve is not joined across ${c.breaks === 1 ? 'it' : 'them'}.`);
    if (c.invalid) notes.push(`${c.invalid} sample${c.invalid === 1 ? ' is' : 's are'} undefined and left out.`);
    return base(w, { layers: [{ kind: 'lines', label, runs: c.runs, closed: c.closed }], mode, equal: o.equal, notes, resample: draw });
  };
  let w = o.win;
  if (o.yAuto) {
    // a first pass over a wide window finds where the curve is; the window is then fitted to it (and to the drawing area, for equal axes)
    const rough = sampleCurve(pt, o.t0, o.t1, Math.min(o.samples, 400), { xMin: -1e6, xMax: 1e6, yMin: -1e6, yMax: 1e6 });
    const robust = robustFit(rough.runs);
    if (robust) w = robust;
  }
  if (o.equal) w = fitEqual(w, COMPACT_ASPECT);
  const plot = draw(w);
  if (!plot.layers!.some((l) => l.kind === 'lines' && l.runs.length)) return fail('The curve has no defined points for these bounds.');
  return { ok: true, plot, warnings: (plot.notes ?? []).slice(0, 1) };
}

/** A window for points that may include a few runaway ones (an asymptote): the middle 96 % decide, with a margin. */
export function robustFit(runs: readonly (readonly number[])[], pad = 0.08): Win | null {
  const xs: number[] = [], ys: number[] = [];
  for (const r of runs) for (let i = 0; i + 1 < r.length; i += 2) if (Number.isFinite(r[i]!) && Number.isFinite(r[i + 1]!)) { xs.push(r[i]!); ys.push(r[i + 1]!); }
  if (!xs.length) return null;
  const span = (a: number[]): [number, number] => {
    a.sort((p, q) => p - q);
    const q = (f: number) => a[Math.min(a.length - 1, Math.max(0, Math.round(f * (a.length - 1))))]!;
    const lo = a[0]!, hi = a[a.length - 1]!, p2 = q(0.02), p98 = q(0.98), s = Math.max(p98 - p2, 1e-9);
    return [Math.max(lo, p2 - s), Math.min(hi, p98 + s)];
  };
  const [x0, x1] = span(xs), [y0, y1] = span(ys);
  return fitPoints([[x0, y0, x1, y1]], pad);
}

// ---- sequences ---------------------------------------------------------------------------------------------------------------------

class NotExact extends Error {}
/** Evaluate in exact rationals. Anything that is not rational arithmetic is "not exact", and the caller falls back to doubles for that term. */
function exactEval(e: Expr, env: ReadonlyMap<string, R.Q>): R.Q {
  switch (e.k) {
    case 'num': return e.q;
    case 'sym': { const v = env.get(e.n); if (!v) throw new NotExact(); return v; }
    case 'add': return e.t.reduce<R.Q>((s, t) => R.add(s, exactEval(t, env)), R.ZERO);
    case 'mul': return e.f.reduce<R.Q>((s, t) => R.mul(s, exactEval(t, env)), R.ONE);
    case 'pow': {
      const ex = exactEval(e.e, env); // the exponent may itself depend on n (2^n)
      if (!R.isInt(ex) || R.babs(ex.n) > 4096n) throw new NotExact();
      const b = exactEval(e.b, env), k = ex.n;
      return k >= 0n ? R.powInt(b, k) : R.inv(R.powInt(b, -k));
    }
    default: throw new NotExact();
  }
}
const MAX_EXACT_BITS = 4096;
const bits = (q: R.Q) => (q.n < 0n ? -q.n : q.n).toString(2).length + q.d.toString(2).length;

export interface SequenceOptions {
  form: 'explicit' | 'recursive';
  /** aₙ = ƒ(n); or the rule aₙ₊₁ = g(n, a, b) where a is aₙ and b is aₙ₋₁ */
  expr: Expr;
  order: 1 | 2;
  /** the initial terms aₙ₀, aₙ₀₊₁ (exact) */
  init: R.Q[];
  n0: number;
  n1: number;
  style: 'points' | 'stems' | 'connected';
  win: Win;
  yAuto: boolean;
}
export interface Term { n: number; value: number; exact?: string }
export const MAX_RUNAWAY = 1e300;

export function buildSequence(o: SequenceOptions): Built & { terms?: Term[] } {
  if (!Number.isInteger(o.n0) || !Number.isInteger(o.n1)) return fail('The index bounds have to be whole numbers.');
  if (o.n1 < o.n0) return fail('The last index has to be at least the first.');
  const warnings: string[] = [];
  const terms: Term[] = [];
  const free = [...X.freeSyms(o.expr)].filter((s) => !['n', 'a', 'b'].includes(s));
  if (free.length) return fail(`No value for ${free.join(', ')}.`);
  let F: Fn;
  try { F = compileCached(o.expr, ['n', 'a', 'b']); } catch (e) { return fail(errText(e)); }
  const v = point(3);
  const termText = (q: R.Q | undefined) => (q ? R.qText(q) : undefined);
  const stop = (n: number, why: string) => warnings.push(`The sequence stops at n = ${n}: ${why}`);

  if (o.form === 'explicit') {
    let undef = 0;
    for (let n = o.n0; n <= o.n1; n++) {
      let q: R.Q | undefined;
      try { q = exactEval(o.expr, new Map([['n', R.qi(n)]])); } catch (e) { if (e instanceof AlgebraError) { undef++; continue; } /* not rational: doubles */ }
      v[0] = n;
      const d = q ? qToNumber(q) : F(v);
      if (!Number.isFinite(d)) { undef++; continue; }
      terms.push({ n, value: d, exact: termText(q) });
    }
    if (undef) warnings.push(`${undef} term${undef === 1 ? ' is' : 's are'} undefined (for example a division by zero) and ${undef === 1 ? 'is' : 'are'} not drawn.`);
  } else {
    if (o.init.length < o.order) return fail(o.order === 2 ? 'A second-order recurrence needs two initial values.' : 'A recurrence needs an initial value.');
    // The terms are worked out in order, each from the ones before it. Exact rationals while they stay small; doubles after that (said in the notes).
    let prevQ: (R.Q | null)[] = [null, null]; // [aₙ₋₁, aₙ]
    let prevD: [number, number] = [0, 0];
    let exact = true;
    const seed = (n: number, q: R.Q) => { terms.push({ n, value: qToNumber(q), exact: termText(q) }); prevQ = [prevQ[1]!, q]; prevD = [prevD[1], qToNumber(q)]; };
    seed(o.n0, o.init[0]!);
    if (o.order === 2 && o.n1 > o.n0) seed(o.n0 + 1, o.init[1]!);
    for (let n = o.n0 + o.order; n <= o.n1; n++) {
      const k = n - 1; // the index of `a` in aₖ₊₁ = g(k, aₖ, aₖ₋₁)
      let next: R.Q | undefined, d: number;
      if (exact) {
        try {
          const env = new Map<string, R.Q>([['n', R.qi(k)], ['a', prevQ[1]!]]);
          if (o.order === 2) env.set('b', prevQ[0]!);
          next = exactEval(o.expr, env);
          if (bits(next) > MAX_EXACT_BITS) { next = undefined; exact = false; warnings.push(`From n = ${n} the terms are decimals (the exact fractions grew past ${MAX_EXACT_BITS} bits).`); }
        } catch (e) {
          if (e instanceof AlgebraError) { stop(n, 'the next term is undefined (a division by zero).'); break; }
          next = undefined; exact = false;
        }
      }
      if (next) { d = qToNumber(next); } else { v[0] = k; v[1] = prevD[1]; v[2] = prevD[0]; d = F(v); }
      if (!Number.isFinite(d)) { stop(n, 'the next term is undefined or beyond the range of a number.'); break; }
      if (Math.abs(d) > MAX_RUNAWAY) { stop(n, 'the terms grow without bound.'); break; }
      terms.push({ n, value: d, exact: termText(next) });
      prevQ = [prevQ[1]!, next ?? null]; prevD = [prevD[1], d];
    }
  }
  if (!terms.length) return fail('No term of the sequence is defined for these bounds.');
  const pts = terms.flatMap((t) => [t.n, t.value]);
  const ys = terms.map((t) => t.value);
  let w = o.win;
  if (o.yAuto) {
    // A range can hold a million terms now, so min/max walk the array: spreading it into Math.min overflows the stack.
    let lo = ys[0]!, hi = ys[0]!;
    for (let i = 1; i < ys.length; i++) { const y = ys[i]!; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (o.style === 'stems') { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const fit = fitPoints([[o.n0, lo, o.n1, hi]], 0.1)!;
    const padX = Math.max(0.6, (o.n1 - o.n0) * 0.04);
    w = { xMin: o.n0 - padX, xMax: o.n1 + padX, yMin: fit.yMin, yMax: fit.yMax };
  }
  const label = o.form === 'explicit' ? `aₙ = ${show(o.expr)}` : `aₙ₊₁ = ${show(o.expr)}`;
  const layer: Layer = { kind: 'points', label, pts, stems: o.style === 'stems', connect: o.style === 'connected' };
  const plot = base(w, { layers: [layer], mode: 'sequence', notes: warnings, resample: (nw) => ({ ...plot, ...nw }) });
  return { ok: true, plot, warnings, terms };
}

// ---- differential equations --------------------------------------------------------------------------------------------------------------

export interface OdeProblem {
  /** y′ = f(x, y) (order 1) or y″ = f(x, y, y′) (order 2): the right-hand side, with the derivatives still as derivative nodes */
  rhs: Expr;
  dep: string;
  ivar: string;
  order: 1 | 2;
  x0: R.Q;
  /** one entry per solution curve */
  y0: R.Q[];
  v0: R.Q[];
  win: Win;
  yAuto: boolean;
  method: 'rk45' | 'rk4';
  tol: number;
  steps: number;
  maxSteps: number;
  /** the original equation as an exact relation, for the Algebra Engine's closed form when it has one */
  equation?: Expr;
}

/**
 * Solve the initial-value problem(s) numerically. Supported: explicit first-order y′ = f(x, y) and second-order y″ = f(x, y, y′), with the
 * conditions given at one point (an initial-value problem). The curves are labelled numerical; when the Algebra Engine has a closed form
 * (linear, constant coefficients) it is reported next to them with the largest difference, never drawn in their place.
 */
export function buildOde(p: OdeProblem): Built {
  const left = [...X.freeSyms(p.rhs)].filter((s) => s !== p.ivar && s !== p.dep);
  if (left.length) return fail(`No value for ${left.join(', ')}.`);
  const lifted = liftDerivatives(p.rhs, p.dep);
  const usesDeriv = [...X.freeSyms(lifted)].includes(derivSym(1)) || [...X.freeSyms(lifted)].includes(derivSym(2));
  if (p.order === 1 && usesDeriv) return fail('A first-order equation y′ = ƒ(x, y) cannot contain y′ on the right. Choose second order, or solve it for y′.');
  if (X.freeSyms(lifted).has(derivSym(2))) return fail('The right-hand side of a second-order equation may contain y and y′, not y″.');
  let F: Fn;
  try { F = compileCached(lifted, [p.ivar, p.dep, derivSym(1)]); } catch (e) { return fail(errText(e)); }
  const v = point(3);
  const rhs = p.order === 1
    ? (x: number, y: Float64Array, out: Float64Array) => { v[0] = x; v[1] = y[0]!; v[2] = 0; out[0] = F(v); }
    : (x: number, y: Float64Array, out: Float64Array) => { v[0] = x; v[1] = y[0]!; v[2] = y[1]!; out[0] = y[1]!; out[1] = F(v); };
  if (!p.y0.length) return fail('Give at least one initial condition.');
  if (p.order === 2 && !p.v0.length) return fail('A second-order equation needs the initial slope y′ too.');
  const x0 = qToNumber(p.x0);
  const { xMin, xMax } = p.win;
  if (!(xMax > xMin)) return fail('x max must be greater than x min.');
  const opts: OdeOptions = { method: p.method, rtol: p.tol, atol: p.tol * 1e-3, steps: p.steps, maxSteps: p.maxSteps, blowup: 1e8 };
  const dim = p.order;
  const runs: number[][] = [], labels: string[] = [], starts: number[] = [];
  const notes: string[] = [];
  const warnings: string[] = [];
  let worst = 0;
  const count = Math.max(p.y0.length, p.order === 2 ? p.v0.length : 0);
  if (count > 12) return fail('At most 12 initial conditions can be compared at once.');
  for (let i = 0; i < count; i++) {
    const y0q = p.y0[Math.min(i, p.y0.length - 1)]!, v0q = p.v0[Math.min(i, Math.max(0, p.v0.length - 1))];
    const init = dim === 1 ? [qToNumber(y0q)] : [qToNumber(y0q), qToNumber(v0q ?? R.ZERO)];
    const pieces: number[][] = [];
    const goes = (to: number) => {
      if (to === x0) return;
      const r = integrate(rhs, x0, init, to, opts);
      worst = Math.max(worst, r.rejected);
      const pts: number[] = [];
      const order = to > x0 ? [...r.xs.keys()] : [...r.xs.keys()].reverse();
      for (const j of order) pts.push(r.xs[j]!, r.ys[j * dim]!);
      pieces.push(pts);
      if (r.status !== 'ok') {
        const msg = `Integration ${to > x0 ? 'forward' : 'backward'} from x = ${+x0.toPrecision(6)} stopped at x = ${+r.stopAt.toPrecision(6)}: ${r.message ?? r.status}`;
        notes.push(msg); warnings.push(msg);
      }
    };
    if (xMin < x0) goes(xMin);
    if (xMax > x0) goes(xMax);
    const run = pieces.flat();
    if (!Number.isFinite(x0) || run.length < 2) { notes.push('No solution could be computed for these conditions.'); continue; }
    runs.push(pieces.length === 2 ? [...pieces[0]!, ...pieces[1]!.slice(2)] : run);
    const yTxt = R.qText(y0q), vTxt = v0q ? R.qText(v0q) : '';
    labels.push(dim === 1 ? `${p.dep}(${R.qText(p.x0)}) = ${yTxt}` : `${p.dep}(${R.qText(p.x0)}) = ${yTxt}, ${p.dep}′(${R.qText(p.x0)}) = ${vTxt}`);
    starts.push(x0, init[0]!);
  }
  if (!runs.length) return fail(notes[0] ?? 'No solution could be computed.');
  const method = p.method === 'rk45' ? `adaptive Runge–Kutta 5(4), tolerance ${p.tol}` : `fixed-step Runge–Kutta 4, ${p.steps} steps`;
  notes.unshift(`Numerical solution (${method}). It is an approximation, not an exact formula.`);
  if (worst > 0) notes.push(`The solver rejected ${worst} step${worst === 1 ? '' : 's'} and retried them smaller.`);
  // closed form from the Algebra Engine, when there is one
  let exactFn: Fn | undefined;
  if (p.equation && count === 1) {
    try {
      const ics: Expr[] = [{ k: 'rel', op: '=', l: { k: 'deriv', f: p.dep, o: 0, at: X.num(p.x0) }, r: X.num(p.y0[0]!) }];
      if (p.order === 2) ics.push({ k: 'rel', op: '=', l: { k: 'deriv', f: p.dep, o: 1, at: X.num(p.x0) }, r: X.num(p.v0[0] ?? R.ZERO) });
      const sol = solveODE(p.equation, p.dep, p.ivar, ics).solution;
      const rhsOf = sol.k === 'rel' ? sol.r : sol;
      exactFn = compileCached(rhsOf, [p.ivar]);
      const run = runs[0]!, vv = point(1);
      let dev = 0;
      for (let i = 0; i < run.length; i += 2) { vv[0] = run[i]!; const e = exactFn(vv); if (Number.isFinite(e)) dev = Math.max(dev, Math.abs(e - run[i + 1]!)); }
      notes.push(`Closed form (Algebra Engine): ${p.dep} = ${show(rhsOf)}. The plotted curve is the numerical one; it differs from the closed form by at most ${dev.toExponential(2)} here.`);
    } catch (e) {
      if (!(e instanceof AlgebraError || e instanceof Error)) throw e;
      notes.push('No closed form is available from the Algebra Engine for this equation (only linear equations with constant coefficients are solved exactly).');
    }
  }
  // window: x from the bounds; y from the curves (the middle 96 %, so a solution running off to infinity does not flatten the rest)
  let w = p.win;
  if (p.yAuto) { const fit = robustFit(runs.map((r) => r.filter((_, i) => i % 2 === 1).flatMap((y) => [0, y])), 0.1); if (fit) w = { xMin, xMax, yMin: fit.yMin, yMax: fit.yMax }; }
  const layers: Layer[] = runs.map((r, i) => ({ kind: 'lines', label: `${labels[i]!}  ·  numerical`, runs: [r], color: i }));
  layers.push({ kind: 'points', color: 0, label: `initial condition${runs.length === 1 ? '' : 's'}`, pts: starts });
  const plot = base(w, { layers, mode: 'ode', notes, resample: (nw) => ({ ...plot, ...nw }) });
  return { ok: true, plot, warnings: warnings.slice(0, 1) };
}

export { chain, clampInt };
