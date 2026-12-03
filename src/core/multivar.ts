// Multivariable calculus for the Calculus Engine: exact symbolic partial derivatives (the existing calcexpr differentiator, for any
// variable), then everything built from them (gradient, Hessian, Jacobian, Laplacian, divergence, curl, directional derivative, tangent
// plane), numeric double integrals, and the grids the 3D view draws. Pure logic, no UI.
//
// Expressions arrive as NES structure when there is one (and its text still agrees); the semantic layer (nesToAst) reads the structure
// itself. Only expressions that have no structure (an old project, a pin that supplied text) are parsed from text.

import { N, V, bin, bind, compile, derivative, parseExpr, show, simplify, stripName, RESERVED, varsOf, type Ast, type Env } from './calcexpr';
import { nesToAst } from '../nes/convert';
import { toPlain } from '../nes/convert';
import type { Row } from '../nes/model';

export interface Source { src: string; nes?: Row }
export interface MvParam { name: string; value: number }

/** Reads one expression into an Ast using only the names in `scope`. */
export function astOf(s: Source, scope: ReadonlySet<string>): Ast {
  if (s.nes && s.nes.length && toPlain(s.nes) === s.src.trim()) return nesToAst(s.nes, { vars: scope });
  return parseExpr(s.src, scope);
}

const fmt = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(7))) : v > 0 ? '∞' : v < 0 ? '−∞' : 'undefined');
const tidy = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
export interface MvRow { h?: string; k?: string; v?: string; t?: boolean }
export interface MvResult { rows: MvRow[]; exprs: string[]; values: (number | null)[]; value: number | null; short: string }

export type MvOp = 'gradient' | 'hessian' | 'jacobian' | 'laplacian' | 'divergence' | 'curl' | 'directional' | 'tangent' | 'partial' | 'double';
export const MV_OPS: MvOp[] = ['gradient', 'hessian', 'jacobian', 'laplacian', 'divergence', 'curl', 'directional', 'tangent', 'partial', 'double'];

export interface MvSpec {
  op: MvOp;
  sources: Source[];
  params: MvParam[];
  /** Names of the variables, in order: "x, y" */
  vars: string;
  /** Point of evaluation, one number per variable. */
  point: string;
  dir: string;
  /** For a partial derivative: the variables to differentiate by, in order ("x, y" is ∂²f/∂x∂y). */
  wrt: string;
  t: number;
  window: { xMin: number; xMax: number; yMin: number; yMax: number };
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const list = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

function numberOf(text: string, what: string): number {
  const v = Number(text.replace('−', '-'));
  if (!Number.isFinite(v)) {
    try { const a = parseExpr(text, new Set()); const r = compile(simplify(a))({}); if (Number.isFinite(r)) return r; } catch { /* fall through */ }
    throw new Error(`“${text}” isn’t a number (${what}).`);
  }
  return v;
}

export function analyzeMulti(spec: MvSpec): MvResult {
  const vars = list(spec.vars);
  if (!vars.length) throw new Error('Name at least one variable, for example x, y.');
  for (const v of vars) if (!NAME.test(v) || (RESERVED.has(v.toLowerCase()) && v !== 'x' && v !== 't')) throw new Error(`“${v}” can’t be used as a variable name.`);
  if (new Set(vars).size !== vars.length) throw new Error('Two variables have the same name.');
  const consts: Record<string, number> = {};
  for (const p of spec.params) { if (!NAME.test(p.name.trim())) throw new Error(`“${p.name}” can’t be used as a parameter name.`); if (vars.includes(p.name.trim())) throw new Error(`“${p.name}” is both a variable and a parameter.`); consts[p.name.trim()] = p.value; }
  const scope = new Set<string>([...vars, 't', ...Object.keys(consts)]);
  const items = spec.sources.filter((s) => stripName(s.src) !== '').map((s) => ({ s, ast: astOf(s, scope) }));
  if (!items.length) throw new Error('Enter an expression, or connect an Equation.');
  const pts = list(spec.point);
  const point = vars.map((_, i) => numberOf(pts[i] ?? '0', 'the point'));
  const env: Env = { t: spec.t };
  vars.forEach((v, i) => { env[v] = point[i]; });
  const ev = (a: Ast) => compile(simplify(bind(a, consts)))(env);
  const sym = (a: Ast) => simplify(bind(a, consts));
  const d1 = (a: Ast, v: string) => derivative(a, v, 1);
  const rows: MvRow[] = [], exprs: string[] = [], values: (number | null)[] = [];
  const name = (i: number) => `ƒ${i + 1}`;
  const at = vars.map((v, i) => `${v} = ${fmt(point[i])}`).join(', ');
  const need = (n: number, what: string) => { if (vars.length < n) throw new Error(`${what} needs at least ${n} variable${n > 1 ? 's' : ''}.`); };
  const head = (i: number) => rows.push({ h: `${name(i)}(${vars.join(', ')}) = ${show(sym(items[i].ast))}` });
  let value: number | null = null, short = 'ƒ';
  const num = (a: Ast) => { const v = tidy(ev(a)); return Number.isFinite(v) ? v : null; };

  switch (spec.op) {
    case 'gradient': {
      items.forEach((it, i) => {
        head(i);
        const g = vars.map((v) => sym(d1(it.ast, v)));
        const gv = g.map(num);
        rows.push({ k: 'Gradient', v: `(${g.map(show).join(', ')})` });
        rows.push({ k: 'Value at the point', v: `${at}: (${gv.map((x) => (x === null ? 'undefined' : fmt(x))).join(', ')})` });
        const mag = gv.every((x) => x !== null) ? Math.hypot(...(gv as number[])) : null;
        rows.push({ k: 'Magnitude', v: mag === null ? 'undefined' : fmt(mag) });
        exprs.push(g.map(show).join('; ')); values.push(mag);
        if (i === 0) value = mag;
      });
      short = '∇ƒ'; break;
    }
    case 'hessian': {
      const it = items[0]; head(0);
      const H = vars.map((a) => vars.map((b) => sym(d1(d1(it.ast, a), b))));
      const Hv = H.map((r) => r.map(num));
      rows.push({ k: 'Hessian matrix', v: `[${H.map((r) => `[${r.map(show).join(', ')}]`).join(', ')}]` });
      rows.push({ k: 'Value at the point', v: `[${Hv.map((r) => `[${r.map((x) => (x === null ? 'undefined' : fmt(x))).join(', ')}]`).join(', ')}]` });
      if (Hv.every((r) => r.every((x) => x !== null))) {
        const m = Hv as number[][];
        if (m.length === 2) {
          const det = m[0][0] * m[1][1] - m[0][1] * m[1][0];
          rows.push({ k: 'Determinant', v: fmt(tidy(det)) }); value = tidy(det);
          const g = vars.map((v) => num(d1(it.ast, v)));
          const critical = g.every((x) => x !== null && Math.abs(x) < 1e-7);
          rows.push({ k: 'Classification', v: !critical ? 'Not a critical point (the gradient is not zero)' : det > 1e-12 ? (m[0][0] > 0 ? 'Local minimum' : 'Local maximum') : det < -1e-12 ? 'Saddle point' : 'Inconclusive (the determinant is zero)', t: true });
        }
      }
      exprs.push(H.map((r) => r.map(show).join(', ')).join('; ')); values.push(value);
      short = 'H'; break;
    }
    case 'jacobian': {
      const J = items.map((it, i) => { head(i); return vars.map((v) => sym(d1(it.ast, v))); });
      rows.push({ k: 'Jacobian matrix', v: `[${J.map((r) => `[${r.map(show).join(', ')}]`).join(', ')}]` });
      const Jv = J.map((r) => r.map(num));
      rows.push({ k: 'Value at the point', v: `[${Jv.map((r) => `[${r.map((x) => (x === null ? 'undefined' : fmt(x))).join(', ')}]`).join(', ')}]` });
      if (J.length === vars.length && Jv.every((r) => r.every((x) => x !== null))) {
        // determinant by cofactor expansion on exact numbers (small square systems)
        const det = (m: number[][]): number => (m.length === 1 ? m[0][0] : m[0].reduce((s, x, c) => s + (c % 2 ? -1 : 1) * x * det(m.slice(1).map((r) => r.filter((_, j) => j !== c))), 0));
        value = tidy(det(Jv as number[][]));
        rows.push({ k: 'Determinant', v: fmt(value) });
      }
      exprs.push(J.map((r) => r.map(show).join(', ')).join('; ')); values.push(value);
      short = 'J'; break;
    }
    case 'laplacian': {
      items.forEach((it, i) => {
        head(i);
        const l = sym(vars.map((v) => derivative(it.ast, v, 2)).reduce((a, b) => bin('+', a, b)));
        const lv = num(l);
        rows.push({ k: 'Laplacian', v: show(l) }); rows.push({ k: 'Value at the point', v: `${at}: ${lv === null ? 'undefined' : fmt(lv)}` });
        exprs.push(show(l)); values.push(lv); if (i === 0) value = lv;
      });
      short = '∇²ƒ'; break;
    }
    case 'divergence': {
      if (items.length !== vars.length) throw new Error(`The divergence needs one component per variable: ${vars.length} expressions for ${vars.join(', ')}, but there ${items.length === 1 ? 'is' : 'are'} ${items.length}.`);
      items.forEach((_, i) => head(i));
      const dv = sym(items.map((it, i) => d1(it.ast, vars[i])).reduce((a, b) => bin('+', a, b)));
      value = num(dv);
      rows.push({ k: 'Divergence', v: show(dv) }); rows.push({ k: 'Value at the point', v: `${at}: ${value === null ? 'undefined' : fmt(value)}` });
      exprs.push(show(dv)); values.push(value); short = '∇·F'; break;
    }
    case 'curl': {
      if (items.length !== 3 || vars.length !== 3) throw new Error('The curl needs a vector field with three components and three variables, for example x, y, z.');
      items.forEach((_, i) => head(i));
      const [F1, F2, F3] = items.map((it) => it.ast), [x, y, z] = vars;
      const c = [bin('-', d1(F3, y), d1(F2, z)), bin('-', d1(F1, z), d1(F3, x)), bin('-', d1(F2, x), d1(F1, y))].map(sym);
      const cv = c.map(num);
      rows.push({ k: 'Curl', v: `(${c.map(show).join(', ')})` });
      rows.push({ k: 'Value at the point', v: `${at}: (${cv.map((q) => (q === null ? 'undefined' : fmt(q))).join(', ')})` });
      exprs.push(c.map(show).join('; ')); values.push(cv.every((q) => q !== null) ? Math.hypot(...(cv as number[])) : null); value = values[0]; short = '∇×F'; break;
    }
    case 'directional': {
      const dd = list(spec.dir).map((q) => numberOf(q, 'the direction'));
      if (dd.length !== vars.length) throw new Error(`The direction needs ${vars.length} number${vars.length > 1 ? 's' : ''}, one per variable.`);
      const norm = Math.hypot(...dd);
      if (!(norm > 0)) throw new Error('The direction can’t be the zero vector.');
      const u = dd.map((q) => q / norm);
      items.forEach((it, i) => {
        head(i);
        const g = vars.map((v) => num(d1(it.ast, v)));
        if (g.some((q) => q === null)) { rows.push({ k: 'Directional derivative', v: 'undefined' }); values.push(null); exprs.push(''); return; }
        const dv = (g as number[]).reduce((s, q, j) => s + q * u[j], 0);
        rows.push({ k: 'Unit direction', v: `(${u.map((q) => fmt(q)).join(', ')})` });
        rows.push({ k: 'Directional derivative', v: `${at}: ${fmt(tidy(dv))}` });
        exprs.push(fmt(tidy(dv))); values.push(tidy(dv)); if (i === 0) value = tidy(dv);
      });
      short = 'D_u ƒ'; break;
    }
    case 'tangent': {
      need(1, 'The tangent plane');
      items.forEach((it, i) => {
        head(i);
        const f0 = num(it.ast);
        const parts: Ast[] = [N(f0 ?? NaN)];
        vars.forEach((v) => { const g = num(d1(it.ast, v)); parts.push(bin('*', N(g ?? NaN), bin('-', V(v), N(env[v])))); });
        const plane = simplify(parts.reduce((a, b) => bin('+', a, b)));
        rows.push({ k: vars.length === 2 ? 'Tangent plane' : vars.length === 1 ? 'Tangent line' : 'Tangent hyperplane', v: `${vars.length === 2 ? 'z' : 'w'} = ${show(plane)}` });
        rows.push({ k: 'Value at the point', v: `${at}: ${f0 === null ? 'undefined' : fmt(f0)}` });
        exprs.push(show(plane)); values.push(f0); if (i === 0) value = f0;
      });
      short = 'T'; break;
    }
    case 'partial': {
      const order = list(spec.wrt);
      if (!order.length) throw new Error('Name the variables to differentiate by, for example x, y for ∂²ƒ/∂x∂y.');
      for (const v of order) if (!vars.includes(v) && !(v in consts)) throw new Error(`“${v}” isn’t one of the variables.`);
      items.forEach((it, i) => {
        head(i);
        const p = sym(order.reduce((a, v) => d1(a, v), it.ast));
        const pv = num(p);
        rows.push({ k: order.length > 1 ? 'Higher-order partial derivative' : 'Partial derivative', v: show(p) });
        rows.push({ k: 'Value at the point', v: `${at}: ${pv === null ? 'undefined' : fmt(pv)}` });
        exprs.push(show(p)); values.push(pv); if (i === 0) value = pv;
      });
      short = '∂ƒ'; break;
    }
    case 'double': {
      need(2, 'A double integral');
      const [vx, vy] = vars, w = spec.window;
      items.forEach((it, i) => {
        head(i);
        const f = compile(simplify(bind(it.ast, consts)));
        const e: Env = { ...env };
        const q = gaussLegendre2D((x, y) => { e[vx] = x; e[vy] = y; return f(e); }, w.xMin, w.xMax, w.yMin, w.yMax, 64);
        rows.push({ k: 'Double integral', v: `${vx} ∈ [${fmt(w.xMin)}, ${fmt(w.xMax)}], ${vy} ∈ [${fmt(w.yMin)}, ${fmt(w.yMax)}]: ${q === null ? 'undefined (singular or not finite)' : fmt(q)}` });
        rows.push({ k: 'Method', v: 'Numerical (Gauss–Legendre, 64 × 64 points)', t: true });
        exprs.push(q === null ? '' : fmt(q)); values.push(q); if (i === 0) value = q;
      });
      short = '∬'; break;
    }
  }
  void varsOf;
  return { rows, exprs, values, value, short };
}

// ---- 2D numeric integration -----------------------------------------------------------------------------------------------------------------
const GL = new Map<number, [number[], number[]]>();
function legendre(n: number): [number[], number[]] {
  const hit = GL.get(n); if (hit) return hit;
  const xs: number[] = [], ws: number[] = [];
  for (let i = 0; i < n; i++) {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5)), dp = 1;
    for (let it = 0; it < 100; it++) {
      let p0 = 1, p1 = x;
      for (let k = 2; k <= n; k++) { const p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
      dp = (n * (x * p1 - p0)) / (x * x - 1);
      const dx = p1 / dp; x -= dx;
      if (Math.abs(dx) < 1e-15) break;
    }
    xs.push(x); ws.push(2 / ((1 - x * x) * dp * dp));
  }
  GL.set(n, [xs, ws]); return [xs, ws];
}
/** ∬ f over a rectangle; null when f is not finite at a sample (a singularity inside the region). */
export function gaussLegendre2D(f: (x: number, y: number) => number, x0: number, x1: number, y0: number, y1: number, n = 48): number | null {
  const [xs, ws] = legendre(n);
  const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
  let s = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const v = f(x0 + hx * (xs[i] + 1), y0 + hy * (xs[j] + 1));
    if (!Number.isFinite(v)) return null;
    s += ws[i] * ws[j] * v;
  }
  return s * hx * hy;
}

// ---- 3D surfaces ----------------------------------------------------------------------------------------------------------------------------
export interface Surface { expr: string; z: number[] }
export interface SurfaceSet { xMin: number; xMax: number; yMin: number; yMax: number; zMin: number; zMax: number; nx: number; ny: number; surfaces: Surface[]; invalid: number }

/** z = f(x, y) on a grid, for every expression. Values that are not finite, or lie absurdly far outside the bulk of the surface (a pole), are left as gaps (NaN), never joined up. */
export function buildSurfaces(sources: Source[], params: MvParam[], win: { xMin: number; xMax: number; yMin: number; yMax: number }, res: number, t = 0): SurfaceSet {
  if (!(win.xMax > win.xMin) || !(win.yMax > win.yMin)) throw new Error('The x and y ranges need a maximum greater than the minimum.');
  const consts: Record<string, number> = {};
  for (const p of params) consts[p.name.trim()] = p.value;
  const scope = new Set<string>(['x', 'y', 't', ...Object.keys(consts)]);
  const n = Math.max(4, Math.min(300, Math.round(res)));
  const live = sources.filter((s) => stripName(s.src) !== '');
  if (!live.length) throw new Error('Enter an expression, or connect an Equation.');
  const surfaces: Surface[] = [];
  let invalid = 0;
  const finite: number[] = [];
  const env: Env = { x: 0, y: 0, t };
  for (const s of live) {
    const ast = simplify(bind(astOf(s, scope), consts));
    const f = compile(ast);
    const z: number[] = new Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      env.x = win.xMin + ((win.xMax - win.xMin) * i) / (n - 1); env.y = win.yMin + ((win.yMax - win.yMin) * j) / (n - 1);
      const v = f(env);
      z[j * n + i] = Number.isFinite(v) ? v : NaN;
    }
    surfaces.push({ expr: show(ast), z });
  }
  // robust z range: ignore the extreme 1% on each side, and cut what lies far beyond the rest (poles)
  for (const sf of surfaces) for (const v of sf.z) if (!Number.isNaN(v)) finite.push(v);
  let zMin = 0, zMax = 1;
  if (finite.length) {
    const sorted = finite.slice().sort((a, b) => a - b);
    const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
    const lo = q(0.01), hi = q(0.99);
    const span = Math.max(hi - lo, 1e-9);
    zMin = lo - 0.05 * span; zMax = hi + 0.05 * span;
    const cut = 5 * span;
    for (const sf of surfaces) for (let k = 0; k < sf.z.length; k++) { const v = sf.z[k]; if (!Number.isNaN(v) && (v < lo - cut || v > hi + cut)) sf.z[k] = NaN; }
    if (zMax - zMin < 1e-9) { zMin -= 0.5; zMax += 0.5; }
  }
  for (const sf of surfaces) for (const v of sf.z) if (Number.isNaN(v)) invalid++;
  return { ...win, zMin, zMax, nx: n, ny: n, surfaces, invalid };
}
