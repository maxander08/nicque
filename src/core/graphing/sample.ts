// Samplers: numbers in, geometry out. Nothing in this file knows what an expression is.
//   traceImplicit   F(x, y) = 0 as polylines (marching squares, refined where a thin feature or a saddle could hide, poles rejected)
//   shadeRegion     F(x, y) ▷ 0 as rectangles
//   sampleCurve     (x(t), y(t)) as runs in parameter order (adaptive; a discontinuity is a gap, never a line)
//   integrate       dy/dx = f(x, y) (and y″ = f(x, y, y′)) by adaptive Dormand–Prince or classic RK4
// No setting is capped: Nicque is limited only by the person using it, so a grid, a sample count, a step count and a number of terms are
// whatever is asked for. (curvePoints is the adaptive sampler's own refinement budget for one curve, not a setting.)
import type { Win } from '../equation';

export const LIMITS = { gridMax: Infinity, fillMax: Infinity, curveSamples: Infinity, curvePoints: 120000, odeSteps: Infinity, terms: Infinity } as const;

export const clampInt = (v: number, lo: number, hi: number, fallback: number): number => {
  const r = Math.round(v);
  return Number.isFinite(r) ? Math.max(lo, Math.min(hi, r)) : fallback;
};

// ---- windows -----------------------------------------------------------------------------------------------------------------------

/** Widen the window (about its centre) so one unit is as long on y as on x for a drawing area of the given width ÷ height. */
export function fitEqual(w: Win, aspect: number): Win {
  const cx = (w.xMin + w.xMax) / 2, cy = (w.yMin + w.yMax) / 2;
  let sx = w.xMax - w.xMin, sy = w.yMax - w.yMin;
  if (!(sx > 0) || !(sy > 0) || !(aspect > 0)) return w;
  if (sx / sy > aspect) sy = sx / aspect; else sx = sy * aspect;
  return { xMin: cx - sx / 2, xMax: cx + sx / 2, yMin: cy - sy / 2, yMax: cy + sy / 2 };
}

/** The window that holds a set of points, with a margin; never degenerate. */
export function fitPoints(runs: readonly (readonly number[])[], pad = 0.08): Win | null {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const r of runs) for (let i = 0; i + 1 < r.length; i += 2) {
    const x = r[i]!, y = r[i + 1]!;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!Number.isFinite(x0) || !Number.isFinite(y0)) return null;
  if (x1 - x0 < 1e-9) { x0 -= 0.5; x1 += 0.5; }
  if (y1 - y0 < 1e-9) { y0 -= 0.5; y1 += 0.5; }
  const px = (x1 - x0) * pad, py = (y1 - y0) * pad;
  return { xMin: x0 - px, xMax: x1 + px, yMin: y0 - py, yMax: y1 + py };
}

// ---- implicit curves ---------------------------------------------------------------------------------------------------------------

export type Field = (x: number, y: number) => number;
export interface Implicit { runs: number[][]; closed: boolean[]; /** share of the sampled grid where F is undefined */ undefinedShare: number; segments: number; poles: number }

const cls = (v: number) => (v >= 0 ? 1 : 0);

/**
 * The zero set of F in the window. Marching squares on a res × res grid: a cell whose corners all agree is still looked into (its centre can
 * disagree: a thin loop), and a saddle cell is split until the two readings of it are told apart. A crossing is found by bisection along the
 * cell edge; it is only a curve when F really goes to zero there: where |F| stays large at the sign change it is a pole or a jump (1/x), and
 * no line is drawn through it. Cells where F is undefined are skipped, so no curve runs through an undefined region.
 */
export function traceImplicit(F0: Field, w: Win, res: number): Implicit {
  // F exactly zero at a grid corner is read as a hair above zero: the curve then passes through the corner as it passes through anything else
  const F: Field = (x, y) => { const v = F0(x, y); return v === 0 ? 1e-300 : v; };
  const N = clampInt(res, 8, LIMITS.gridMax, 160);
  const hx = (w.xMax - w.xMin) / N, hy = (w.yMax - w.yMin) / N;
  const vals = new Float64Array((N + 1) * (N + 1));
  let bad = 0;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const v = F(w.xMin + i * hx, w.yMin + j * hy);
    const ok = Number.isFinite(v);
    vals[j * (N + 1) + i] = ok ? v : NaN;
    if (!ok) bad++;
  }
  const segs: number[][] = [];
  let poles = 0;

  /** The zero between two corners, from the lower-left one (so two cells that share an edge compute the same point), or null at a pole. */
  const cross = (ax: number, ay: number, fa: number, bx: number, by: number, fb: number): [number, number] | null => {
    // a corner where F is exactly zero is the crossing itself (every cell around it must agree on the point)
    if (fa === 0) return [ax, ay];
    if (fb === 0) return [bx, by];
    let lx = ax, ly = ay, lf = fa, rx = bx, ry = by;
    const sl = cls(lf);
    for (let k = 0; k < 14; k++) {
      const mx = (lx + rx) / 2, my = (ly + ry) / 2, mf = F(mx, my);
      if (!Number.isFinite(mf)) { poles++; return null; }
      if (cls(mf) === sl) { lx = mx; ly = my; lf = mf; } else { rx = mx; ry = my; }
    }
    const px = (lx + rx) / 2, py = (ly + ry) / 2, pf = Math.abs(F(px, py));
    const scale = Math.max(Math.abs(fa), Math.abs(fb));
    if (!(pf <= 0.25 * scale) && !(pf < 1e-12)) { poles++; return null; }
    return [px, py];
  };

  const cell = (x0: number, y0: number, x1: number, y1: number, v0: number, v1: number, v2: number, v3: number, depth: number, maxD: number) => {
    if (Number.isNaN(v0) || Number.isNaN(v1) || Number.isNaN(v2) || Number.isNaN(v3)) return;
    const s0 = cls(v0), s1 = cls(v1), s2 = cls(v2), s3 = cls(v3);
    const idx = s0 | (s1 << 1) | (s2 << 2) | (s3 << 3);
    const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
    const split = () => {
      const vb = F(xm, y0), vr = F(x1, ym), vt = F(xm, y1), vl = F(x0, ym), vc = F(xm, ym);
      cell(x0, y0, xm, ym, v0, vb, vc, vl, depth + 1, maxD);
      cell(xm, y0, x1, ym, vb, v1, vr, vc, depth + 1, maxD);
      cell(xm, ym, x1, y1, vc, vr, v2, vt, depth + 1, maxD);
      cell(x0, ym, xm, y1, vl, vc, vt, v3, depth + 1, maxD);
    };
    if (idx === 0 || idx === 15) {
      if (depth >= maxD) return;
      const vc = F(xm, ym);
      if (Number.isFinite(vc) && cls(vc) !== s0) split();
      return;
    }
    const saddle = idx === 5 || idx === 10;
    if (saddle && depth < maxD) { split(); return; }
    // crossing points of the four edges, found only when they are needed
    const e0 = () => (s0 !== s1 ? cross(x0, y0, v0, x1, y0, v1) : null);
    const e1 = () => (s1 !== s2 ? cross(x1, y0, v1, x1, y1, v2) : null);
    const e2 = () => (s3 !== s2 ? cross(x0, y1, v3, x1, y1, v2) : null);
    const e3 = () => (s0 !== s3 ? cross(x0, y0, v0, x0, y1, v3) : null);
    const E = [e0, e1, e2, e3];
    const link = (a: number, b: number) => {
      const p = E[a]!(), q = E[b]!();
      if (p && q && (p[0] !== q[0] || p[1] !== q[1])) segs.push([p[0], p[1], q[0], q[1]]); // a zero-length piece (the curve touching a corner) is nothing
    };
    switch (idx) {
      case 1: case 14: link(3, 0); break;
      case 2: case 13: link(0, 1); break;
      case 3: case 12: link(3, 1); break;
      case 4: case 11: link(1, 2); break;
      case 6: case 9: link(0, 2); break;
      case 7: case 8: link(3, 2); break;
      case 5: case 10: {
        const c = cls(F(xm, ym));
        const joined = idx === 5 ? c === 1 : c === 0; // the two positive corners are joined through the middle
        if (joined) { link(0, 1); link(3, 2); } else { link(3, 0); link(1, 2); }
        break;
      }
    }
  };

  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 2, d = a + N + 1;
    cell(w.xMin + i * hx, w.yMin + j * hy, w.xMin + (i + 1) * hx, w.yMin + (j + 1) * hy, vals[a]!, vals[b]!, vals[c]!, vals[d]!, 0, 3);
  }
  const q = Math.min(hx, hy) / 64;
  const { runs, closed } = chain(segs, q);
  return { runs, closed, undefinedShare: bad / vals.length, segments: segs.length, poles };
}

/** Join segments that share an end into polylines. A run that returns to its start is closed. */
export function chain(segs0: readonly (readonly number[])[], q: number): { runs: number[][]; closed: boolean[] } {
  const key = (x: number, y: number) => `${Math.round(x / q)},${Math.round(y / q)}`;
  const at = new Map<string, number[]>();
  let segs = segs0;
  segs = segs.filter((s) => key(s[0]!, s[1]!) !== key(s[2]!, s[3]!));
  segs.forEach((s, i) => {
    for (const k of [key(s[0]!, s[1]!), key(s[2]!, s[3]!)]) { const l = at.get(k); if (l) l.push(i); else at.set(k, [i]); }
  });
  const used = new Uint8Array(segs.length);
  const runs: number[][] = [], closed: boolean[] = [];
  const grow = (pts: number[], tail: boolean) => {
    for (;;) {
      const n = pts.length;
      const x = tail ? pts[n - 2]! : pts[0]!, y = tail ? pts[n - 1]! : pts[1]!;
      const next = (at.get(key(x, y)) ?? []).find((i) => !used[i]);
      if (next === undefined) return;
      used[next] = 1;
      const s = segs[next]!;
      const startsHere = key(s[0]!, s[1]!) === key(x, y);
      const px = startsHere ? s[2]! : s[0]!, py = startsHere ? s[3]! : s[1]!;
      if (tail) pts.push(px, py); else pts.unshift(px, py);
    }
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = segs[i]!;
    const pts = [s[0]!, s[1]!, s[2]!, s[3]!];
    grow(pts, true);
    grow(pts, false);
    const n = pts.length;
    const isClosed = n >= 8 && key(pts[0]!, pts[1]!) === key(pts[n - 2]!, pts[n - 1]!);
    if (isClosed) { pts[n - 2] = pts[0]!; pts[n - 1] = pts[1]!; }
    runs.push(pts); closed.push(isClosed);
  }
  return { runs, closed };
}

/** The region where `holds(F(x, y))` is true, sampled at cell centres and merged into one rectangle per horizontal run. */
export function shadeRegion(F: Field, holds: (v: number) => boolean, w: Win, res: number): { rects: number[]; undefinedShare: number } {
  const N = clampInt(res, 8, LIMITS.fillMax, 100);
  const hx = (w.xMax - w.xMin) / N, hy = (w.yMax - w.yMin) / N;
  const rects: number[] = [];
  let bad = 0;
  for (let j = 0; j < N; j++) {
    let start = -1;
    for (let i = 0; i <= N; i++) {
      let on = false;
      if (i < N) {
        const v = F(w.xMin + (i + 0.5) * hx, w.yMin + (j + 0.5) * hy);
        if (!Number.isFinite(v)) bad++; else on = holds(v);
      }
      if (on && start < 0) start = i;
      if (!on && start >= 0) { rects.push(w.xMin + start * hx, w.yMin + j * hy, w.xMin + i * hx, w.yMin + (j + 1) * hy); start = -1; }
    }
  }
  return { rects, undefinedShare: bad / (N * N) };
}

// ---- parametric curves -------------------------------------------------------------------------------------------------------------

export type CurvePoint = (t: number) => readonly [number, number] | null;
export interface Curve2 { runs: number[][]; closed: boolean[]; invalid: number; breaks: number }

const okPt = (p: readonly [number, number] | null): p is readonly [number, number] => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/**
 * Sample a plane curve in parameter order. Where consecutive samples are far apart, or the midpoint does not lie near the chord, the interval is
 * halved (to a bounded depth). An interval that is still a long jump after that is a discontinuity: the run ends, and a new one starts. A sample
 * that is undefined ends the run too, after the interval was bisected towards the edge of the domain so the curve reaches it.
 */
export function sampleCurve(pt: CurvePoint, t0: number, t1: number, n: number, w: Win): Curve2 {
  const N = clampInt(n, 2, LIMITS.curveSamples, 400);
  const sx = w.xMax - w.xMin || 1, sy = w.yMax - w.yMin || 1;
  const dist = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot((a[0] - b[0]) / sx, (a[1] - b[1]) / sy);
  const runs: number[][] = [];
  let cur: number[] | null = null;
  let invalid = 0, breaks = 0, budget = LIMITS.curvePoints;
  const push = (p: readonly [number, number]) => { if (!cur) { cur = []; runs.push(cur); } cur.push(p[0], p[1]); budget--; };
  const end = () => { cur = null; };
  const ts = (i: number) => t0 + ((t1 - t0) * i) / N;

  // `a`→`b` at parameters ta→tb; `a` has been pushed already. Pushes everything up to and including `b`.
  const seg = (ta: number, a: readonly [number, number], tb: number, b: readonly [number, number], depth: number) => {
    const d = dist(a, b);
    if (depth < 10 && budget > 0 && d > 0.0015) {
      const tm = (ta + tb) / 2, m = pt(tm);
      if (!okPt(m)) {
        // an undefined point inside a defined interval (a hole): end here, resume after it
        invalid++; breaks++; end(); push(b); return;
      }
      const chord = Math.hypot((m[0] - (a[0] + b[0]) / 2) / sx, (m[1] - (a[1] + b[1]) / 2) / sy);
      if (d > 0.02 || chord > 0.0008) { seg(ta, a, tm, m, depth + 1); seg(tm, m, tb, b, depth + 1); return; }
      push(m); push(b); return;
    }
    if (d > 0.35) { breaks++; end(); push(b); return; } // still a long jump after halving: a discontinuity
    push(b);
  };
  /** Find the last defined point between a defined `a` and an undefined parameter tb. */
  const edge = (ta: number, a: readonly [number, number], tb: number): readonly [number, number] => {
    let lo = ta, hi = tb, best = a;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2, p = pt(m); if (okPt(p)) { lo = m; best = p; } else hi = m; }
    return best;
  };

  let prevT = ts(0), prev = pt(prevT);
  if (okPt(prev)) push(prev); else invalid++;
  for (let i = 1; i <= N && budget > 0; i++) {
    const t = ts(i), p = pt(t);
    if (okPt(prev) && okPt(p)) seg(prevT, prev, t, p, 0);
    else if (okPt(prev) && !okPt(p)) { invalid++; const e = edge(prevT, prev, t); push(e); end(); }
    else if (!okPt(prev) && okPt(p)) {
      const e = edge(t, p, prevT); // from the defined side towards the undefined one
      end(); push(e); push(p);
    } else invalid++;
    prevT = t; prev = p;
  }
  const closed = runs.map((r) => {
    const m = r.length;
    return runs.length === 1 && m >= 8 && Math.hypot((r[0]! - r[m - 2]!) / sx, (r[1]! - r[m - 1]!) / sy) < 1e-6;
  });
  return { runs: runs.filter((r) => r.length >= 2), closed: closed.filter((_, i) => runs[i]!.length >= 2), invalid, breaks };
}

// ---- differential equations --------------------------------------------------------------------------------------------------------

/** y′ = f(x, y⃗): the state vector y⃗ is [y] for a first-order equation and [y, y′] for a second-order one. */
export type Rhs = (x: number, y: Float64Array, out: Float64Array) => void;
export interface OdeOptions { method: 'rk45' | 'rk4'; rtol: number; atol: number; /** rk4: steps over the whole interval; rk45: the first step is a guess from it */ steps: number; maxSteps: number; blowup: number }
export interface OdeRun { xs: number[]; ys: number[]; status: 'ok' | 'blowup' | 'undefined' | 'limit' | 'stiff'; stopAt: number; steps: number; rejected: number; message?: string }

const DP_C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const DP_A: number[][] = [
  [],
  [1 / 5],
  [3 / 40, 9 / 40],
  [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const DP_B5 = [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84, 0];
const DP_B4 = [5179 / 57600, 0, 7571 / 16695, 393 / 640, -92097 / 339200, 187 / 2100, 1 / 40];

/** Integrate from x0 (state y0) to x1 in the direction of x1; the samples are every accepted step (plus the end point). */
export function integrate(f: Rhs, x0: number, y0: readonly number[], x1: number, o: OdeOptions): OdeRun {
  const dim = y0.length;
  const dir = x1 >= x0 ? 1 : -1, span = Math.abs(x1 - x0);
  const xs = [x0], ys = [...y0];
  let y = Float64Array.from(y0), x = x0, steps = 0, rejected = 0;
  const bad = (v: Float64Array) => { for (let i = 0; i < dim; i++) if (!Number.isFinite(v[i]!) || Math.abs(v[i]!) > o.blowup) return true; return false; };
  const out = (status: OdeRun['status'], message?: string): OdeRun => ({ xs, ys, status, stopAt: x, steps, rejected, message });
  if (span === 0) return out('ok');
  const k = Array.from({ length: 7 }, () => new Float64Array(dim));
  const tmp = new Float64Array(dim);
  const fEval = (xx: number, yy: Float64Array, dst: Float64Array): boolean => { f(xx, yy, dst); for (let i = 0; i < dim; i++) if (!Number.isFinite(dst[i]!)) return false; return true; };

  if (o.method === 'rk4') {
    const n = clampInt(o.steps, 4, LIMITS.odeSteps, 200), h = (dir * span) / n;
    const k1 = new Float64Array(dim), k2 = new Float64Array(dim), k3 = new Float64Array(dim), k4 = new Float64Array(dim);
    for (let s = 0; s < n; s++) {
      if (!fEval(x, y, k1)) return out('undefined', 'The derivative is undefined here.');
      for (let i = 0; i < dim; i++) tmp[i] = y[i]! + (h / 2) * k1[i]!;
      if (!fEval(x + h / 2, tmp, k2)) return out('undefined', 'The derivative is undefined here.');
      for (let i = 0; i < dim; i++) tmp[i] = y[i]! + (h / 2) * k2[i]!;
      if (!fEval(x + h / 2, tmp, k3)) return out('undefined', 'The derivative is undefined here.');
      for (let i = 0; i < dim; i++) tmp[i] = y[i]! + h * k3[i]!;
      if (!fEval(x + h, tmp, k4)) return out('undefined', 'The derivative is undefined here.');
      const nx = new Float64Array(dim);
      for (let i = 0; i < dim; i++) nx[i] = y[i]! + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!);
      steps++;
      if (bad(nx)) return out('blowup', 'The solution grows without bound.');
      y = nx; x = s === n - 1 ? x1 : x0 + h * (s + 1);
      xs.push(x); for (let i = 0; i < dim; i++) ys.push(y[i]!);
    }
    return out('ok');
  }

  // Dormand–Prince 5(4) with step-size control (error measured on every component, scaled by atol + rtol·|y|).
  const maxSteps = clampInt(o.maxSteps, 10, LIMITS.odeSteps, 20000);
  let h = Math.min(span / clampInt(o.steps, 4, Infinity, 100), span);
  const hMin = span * 1e-12;
  if (!fEval(x, y, k[0]!)) return out('undefined', 'The derivative is undefined at the initial condition.');
  while (dir * (x1 - x) > 1e-14 * Math.max(1, Math.abs(x1))) {
    if (steps + rejected >= maxSteps) return out('limit', 'The step limit was reached before the end of the interval.');
    if (h > Math.abs(x1 - x)) h = Math.abs(x1 - x);
    const hs = dir * h;
    let failed = false;
    for (let s = 1; s < 7 && !failed; s++) {
      for (let i = 0; i < dim; i++) { let acc = 0; for (let j = 0; j < s; j++) acc += DP_A[s]![j]! * k[j]![i]!; tmp[i] = y[i]! + hs * acc; }
      if (!fEval(x + DP_C[s]! * hs, tmp, k[s]!)) failed = true;
    }
    if (failed) {
      // the derivative is undefined somewhere in this step: shorten it; if it keeps failing, the domain ends here
      h /= 4; rejected++;
      if (h < hMin) return out('undefined', 'The derivative is undefined beyond this point.');
      continue;
    }
    const y5 = new Float64Array(dim);
    let err = 0;
    for (let i = 0; i < dim; i++) {
      let a5 = 0, a4 = 0;
      for (let s = 0; s < 7; s++) { a5 += DP_B5[s]! * k[s]![i]!; a4 += DP_B4[s]! * k[s]![i]!; }
      y5[i] = y[i]! + hs * a5;
      const sc = o.atol + o.rtol * Math.max(Math.abs(y[i]!), Math.abs(y5[i]!));
      err = Math.max(err, Math.abs(hs * (a5 - a4)) / sc);
    }
    if (!(err <= 1)) {
      rejected++;
      h *= Math.max(0.1, 0.9 * Math.pow(err, -0.2));
      if (!Number.isFinite(h) || h < hMin) return out('stiff', 'The step size shrank to nothing: the equation is too stiff or singular here.');
      continue;
    }
    x += hs; y = y5; steps++;
    if (bad(y)) { x -= hs; return out('blowup', 'The solution grows without bound.'); }
    xs.push(x); for (let i = 0; i < dim; i++) ys.push(y[i]!);
    k[0]!.set(k[6]!); // first-same-as-last
    h *= err === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * Math.pow(err, -0.2)));
  }
  x = x1; xs[xs.length - 1] = x1;
  return out('ok');
}
