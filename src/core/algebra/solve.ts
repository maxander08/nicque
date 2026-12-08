// Solving: equations and inequalities in one variable, linear and nonlinear systems, and linear ODEs with constant coefficients.
// Exact by default. Numerical results only in the Numerical mode (or for the Numerical Solve operation), and then they are flagged.
// Every candidate solution is checked against the original equation, so roots introduced by clearing denominators or squaring are dropped.

import * as R from './rational';
import { AlgebraError, type Q } from './rational';
import * as X from './expr';
import type { Expr, Interval } from './expr';
import * as P from './poly';
import { approxC, approxReal, complexRoots } from './numeric';
import { show } from './print';

export interface SolveOptions {
  domain: 'real' | 'complex';
  mode: 'exact' | 'numeric';
  digits: number;
  /** The search interval of the numerical solver (and of general trigonometric solutions in Numerical mode). */
  lo?: Q; hi?: Q;
  /** Extra conditions every solution must meet (x > 0, x ≠ 3 …). */
  constraints?: Expr[];
}
export interface Solved {
  kind: 'values' | 'all' | 'none' | 'set';
  sols: Expr[];
  mult: number[];
  set?: Interval[];
  approx: boolean;
  /** Solutions contain an integer parameter (named in `param`). */
  param?: string;
  notes: string[];
  /** Parts that could not be solved exactly (an irreducible quintic …), as equations. */
  unsolved: Expr[];
}
const none = (notes: string[] = []): Solved => ({ kind: 'none', sols: [], mult: [], approx: false, notes, unsolved: [] });

// ---- checking --------------------------------------------------------------------------------------------------------------
/** Whether e vanishes: exactly when it can be decided, otherwise on 60 digits (real and imaginary parts). */
export function vanishes(e: Expr): boolean {
  let s: Expr;
  try { s = X.simplify(e); } catch { return false; }
  if (X.isZero(s)) return true;
  try { const x = X.expand(s); if (X.isZero(x)) return true; s = x; } catch { /* keep s */ }
  if (X.freeSyms(s).size) return false;
  try { const v = approxC(s, 60); const tiny = R.q(1n, 10n ** 45n); return R.cmp(R.absQ(v.re), tiny) < 0 && R.cmp(R.absQ(v.im), tiny) < 0; } catch { return false; }
}
/** f(x = v) is defined and zero. */
function satisfies(f: Expr, x: string, v: Expr): boolean {
  try { return vanishes(X.substitute(f, new Map([[x, v]]))); } catch { return false; }
}
/** Real when the value has no imaginary part (exactly, or on 60 digits). */
export function isReal(v: Expr): boolean {
  const s = X.simplify(v);
  if (!X.hasI(s)) return true;
  if (X.freeSyms(s).size) return false;
  try { const c = approxC(s, 60); return R.cmp(R.absQ(c.im), R.q(1n, 10n ** 45n)) < 0; } catch { return false; }
}
/** The value of a constant real expression, on 40 digits (for ordering and testing conditions). */
export function realVal(v: Expr): Q | null { return v.k === 'num' ? v.q : approxReal(v, 40); }
function holds(c: Expr, bind: ReadonlyMap<string, Expr>): boolean {
  if (c.k !== 'rel') throw new AlgebraError('A constraint is a condition such as x > 0 or x != 2.', 'invalid');
  let l: Expr, r: Expr;
  try { l = X.substitute(c.l, bind); r = X.substitute(c.r, bind); } catch { return false; }
  if (c.op === '=' || c.op === '!=') { const z = vanishes(X.sub(l, r)); return c.op === '=' ? z : !z; }
  const a = realVal(l), b = realVal(r);
  if (!a || !b) throw new AlgebraError('A constraint could not be checked: it has to have a real value at every solution.', 'invalid');
  const d = R.cmp(a, b);
  return c.op === '<' ? d < 0 : c.op === '<=' ? d <= 0 : c.op === '>' ? d > 0 : d >= 0;
}

// ---- polynomial equations -------------------------------------------------------------------------------------------------------
const quadRoots = (a: Expr, b: Expr, c: Expr): Expr[] => {
  const disc = X.simplify(X.sub(X.pow(b, X.TWO), X.mul(X.int(4), a, c)));
  if (X.isZero(disc)) return [X.div(X.neg(b), X.mul(X.TWO, a))];
  const r = X.sqrt(disc);
  return [X.div(X.sub(X.neg(b), r), X.mul(X.TWO, a)), X.div(X.add(X.neg(b), r), X.mul(X.TWO, a))];
};
/** Exact roots of an irreducible binomial a·xⁿ + c (n ≥ 3): the real ones always, every complex one when the angles are exact. Null otherwise. */
function binomialRoots(f: P.P, domain: 'real' | 'complex'): Expr[] | null {
  const n = f.length - 1;
  if (n < 3) return null;
  for (let i = 1; i < n; i++) if (!R.isZero(f[i]!)) return null;
  const v = R.neg(R.div(f[0]!, f[n]!)); // xⁿ = v
  const r = X.pow(X.num(R.absQ(v)), X.frac(1, n));
  const odd = n % 2 === 1;
  if (domain === 'real') return v.n > 0n ? (odd ? [r] : [X.neg(r), r]) : odd ? [X.neg(r)] : [];
  const out: Expr[] = [];
  for (let k = 0; k < n; k++) {
    const t = R.q(BigInt(2 * k + (v.n < 0n ? 1 : 0)), BigInt(n)); // the angle t·π
    const prev = X.CTX.angle; X.CTX.angle = 'rad';
    const s = X.sinPi(t), c = X.cosPi(t);
    X.CTX.angle = prev;
    if (!s || !c) return null;
    out.push(X.mul(r, X.add(c, X.mul(X.I, s))));
  }
  return out;
}
/** Rational numbers of the decimal approximations of p's roots (real, or every complex root), with multiplicities. */
function numericPolyRoots(p: P.P, domain: 'real' | 'complex', digits: number): { v: Expr; m: number }[] {
  const out: { v: Expr; m: number }[] = [];
  for (const { f, m } of P.squareFree(p)) {
    if (domain === 'real') {
      for (const [lo, hi] of P.isolateReal(f)) { const [a] = P.refineReal(f, lo, hi, digits + 5); out.push({ v: X.num(a), m }); }
    } else {
      for (const z of complexRoots(f, digits + 5)) out.push({ v: X.simpAdd([X.num(z.re), X.simpMul([X.num(z.im), X.I])]), m });
    }
  }
  return out;
}
/** Roots of the polynomial N(x) (null when N is not a polynomial in x). */
function polyRoots(N: Expr, x: string, o: SolveOptions): Solved | null {
  const c = X.polyCoeffs(N, x);
  if (!c) return null;
  if (c.length === 0) return { kind: 'all', sols: [], mult: [], approx: false, notes: [], unsolved: [] };
  if (c.length === 1) return none();
  const out: Solved = { kind: 'values', sols: [], mult: [], approx: false, notes: [], unsolved: [] };
  const rational = c.every((k) => k.k === 'num');
  if (rational) {
    const p = P.trim(c.map((k) => (k as { k: 'num'; q: Q }).q));
    if (o.mode === 'numeric') {
      for (const r of numericPolyRoots(p, o.domain, o.digits)) { out.sols.push(r.v); out.mult.push(r.m); }
      out.approx = true;
      return out;
    }
    const fz = P.factorQ(p);
    if (!fz.complete) out.notes.push('The factor search reached its limit: some factors may not be split.');
    for (const { f, m } of fz.factors) {
      if (P.deg(f) === 1) { out.sols.push(X.num(R.neg(R.div(f[0]!, f[1]!)))); out.mult.push(m); continue; }
      if (P.deg(f) === 2) { for (const r of quadRoots(X.num(f[2]!), X.num(f[1]!), X.num(f[0]!))) { out.sols.push(r); out.mult.push(m); } continue; }
      const bin = binomialRoots(f, o.domain);
      if (bin) { for (const r of bin) { out.sols.push(r); out.mult.push(m); } continue; }
      out.unsolved.push(X.rel('=', P.fromP(f, x), X.ZERO));
    }
    if (out.unsolved.length) out.notes.push('Some roots have no exact form here (an irreducible factor of degree 3 or more). Choose the Numerical mode to approximate them.');
    return out;
  }
  // symbolic coefficients
  const deg = c.length - 1;
  const lead = c[deg]!;
  if (lead.k !== 'num') out.notes.push(`Assuming ${show(lead)} ≠ 0.`);
  if (deg === 1) { out.sols.push(X.div(X.neg(c[0]!), c[1]!)); out.mult.push(1); return out; }
  if (deg === 2) { for (const r of quadRoots(c[2]!, c[1]!, c[0]!)) { out.sols.push(r); out.mult.push(1); } return out; }
  throw new AlgebraError('Polynomial equations of degree 3 or more are solved only with numerical coefficients.', 'unsupported');
}

// ---- isolating the unknown ------------------------------------------------------------------------------------------------------
interface Branches { sols: Expr[]; param?: string }
function paramName(e: Expr): string { const used = X.freeSyms(e); for (const n of ['n', 'k', 'm', 'j']) if (!used.has(n)) return n; return 'n_1'; }
const fullTurn = (): Expr => (X.CTX.angle === 'deg' ? X.int(360) : X.mul(X.TWO, X.PI));
const halfTurn = (): Expr => (X.CTX.angle === 'deg' ? X.int(180) : X.PI);

function isolate(l: Expr, r: Expr, x: string, o: SolveOptions, pn: string, depth = 0): Branches | null {
  if (depth > 40) return null;
  if (l.k === 'sym' && l.n === x) return { sols: [r] };
  const go = (l2: Expr, r2: Expr) => isolate(X.simplify(l2), X.simplify(r2), x, o, pn, depth + 1);
  switch (l.k) {
    case 'add': {
      const w = l.t.filter((t) => X.has(t, x)), wo = l.t.filter((t) => !X.has(t, x));
      if (w.length !== 1) return null;
      return go(w[0]!, X.sub(r, X.simpAdd(wo)));
    }
    case 'mul': {
      const w = l.f.filter((t) => X.has(t, x)), wo = l.f.filter((t) => !X.has(t, x));
      if (w.length !== 1) return null;
      return go(w[0]!, X.div(r, X.simpMul(wo)));
    }
    case 'pow': {
      const bx = X.has(l.b, x), ex = X.has(l.e, x);
      if (bx && !ex) {
        if (l.e.k === 'num') {
          const p = l.e.q.n, qd = l.e.q.d;
          const root = X.pow(r, X.num(R.q(qd, p)));
          const absP = R.babs(p);
          if (absP === 1n) return go(l.b, root);
          if (o.domain === 'complex') {
            // all |p| roots: root · e^(2πik/p)
            const out: Expr[] = [];
            for (let k = 0n; k < absP; k++) {
              const t = R.q(2n * k, absP);
              const s = X.sinPi(t), c = X.cosPi(t);
              if (!s || !c) throw new AlgebraError('Complex roots of this order are not available in exact form. Use the Numerical mode.', 'unsupported');
              const sub = go(l.b, X.mul(root, X.add(c, X.mul(X.I, s))));
              if (!sub) return null;
              out.push(...sub.sols);
            }
            return { sols: out };
          }
          const branches = p % 2n === 0n ? [root, X.neg(root)] : [root];
          const out: Expr[] = [];
          for (const b of branches) { const s = go(l.b, b); if (!s) return null; out.push(...s.sols); }
          return { sols: out };
        }
        return go(l.b, X.pow(r, X.pow(l.e, X.MINUS_ONE)));
      }
      if (!bx && ex) {
        if (X.isPositive(l.b)) {
          const lnr = X.simpFn('ln', [r]);
          if (o.domain === 'complex') {
            const v = X.div(X.add(lnr, X.mul(X.TWO, X.PI, X.I, X.sym(pn))), X.simpFn('ln', [l.b]));
            const s = go(l.e, v);
            return s ? { sols: s.sols, param: pn } : null;
          }
          return go(l.e, X.simpFn('log', [r, l.b]));
        }
      }
      return null;
    }
    case 'fn': {
      const u = l.a[0]!;
      if (!X.has(u, x) || l.a.length !== 1) return null;
      const n = X.sym(pn);
      const many = (vals: Expr[]): Branches | null => { const out: Expr[] = []; for (const v of vals) { const s = go(u, v); if (!s) return null; out.push(...s.sols); } return { sols: out, param: pn }; };
      switch (l.f) {
        case 'ln': return go(u, X.pow(X.E, r));
        case 'abs': { if (o.domain === 'complex') return null; const s1 = go(u, r), s2 = go(u, X.neg(r)); return s1 && s2 ? { sols: [...s1.sols, ...s2.sols] } : null; }
        case 'sin': { const a = X.simpFn('asin', [r]); return many([X.add(a, X.mul(fullTurn(), n)), X.add(X.sub(halfTurn(), a), X.mul(fullTurn(), n))]); }
        case 'cos': { const a = X.simpFn('acos', [r]); return many([X.add(a, X.mul(fullTurn(), n)), X.add(X.neg(a), X.mul(fullTurn(), n))]); }
        case 'tan': return many([X.add(X.simpFn('atan', [r]), X.mul(halfTurn(), n))]);
        case 'sec': return go(X.simpFn('cos', [u]), X.div(X.ONE, r));
        case 'csc': return go(X.simpFn('sin', [u]), X.div(X.ONE, r));
        case 'cot': return go(X.simpFn('tan', [u]), X.div(X.ONE, r));
        case 'asin': return go(u, X.simpFn('sin', [r]));
        case 'acos': return go(u, X.simpFn('cos', [r]));
        case 'atan': return go(u, X.simpFn('tan', [r]));
      }
      return null;
    }
  }
  return null;
}

/** A single kernel g(x) (e^x, sin x, ln x …) through which x enters every term, with e^(kx) read as (e^x)^k. */
function kernelSubstitution(f: Expr, x: string): { poly: Expr; u: string; kernel: Expr } | null {
  const u = '__u';
  const kernels = new Map<string, Expr>();
  const visit = (e: Expr) => {
    if (!X.has(e, x)) return;
    if (e.k === 'pow' && !X.has(e.b, x) && X.has(e.e, x)) {
      const [c, rest] = X.splitCoef(e.e);
      if (R.isInt(c)) { const k: Expr = { k: 'pow', b: e.b, e: rest }; kernels.set(X.key(k), k); return; }
    }
    if (e.k === 'fn' || (e.k === 'pow' && !(e.e.k === 'num' && R.isInt(e.e.q)))) { kernels.set(X.key(e), e); return; }
    if (e.k === 'sym') { kernels.set(X.key(e), e); return; }
    X.children(e).forEach(visit);
  };
  visit(f);
  if (kernels.size !== 1) return null;
  const kernel = [...kernels.values()][0]!;
  if (kernel.k === 'sym') return null;
  const replaced = X.mapExpr(f, (e) => {
    if (X.same(e, kernel)) return X.sym(u);
    if (kernel.k === 'pow' && e.k === 'pow' && X.same(e.b, kernel.b)) {
      const [c, rest] = X.splitCoef(e.e);
      if (R.isInt(c) && X.same(rest, kernel.e)) return { k: 'pow', b: X.sym(u), e: X.num(c) };
    }
    return e;
  });
  const poly = X.simplify(replaced);
  if (X.has(poly, x)) return null;
  return { poly, u, kernel };
}

// ---- numerical search --------------------------------------------------------------------------------------------------------
function numericSearch(f: Expr, x: string, o: SolveOptions): Solved {
  const lo = o.lo ?? R.qi(-100), hi = o.hi ?? R.qi(100);
  if (R.cmp(hi, lo) <= 0) throw new AlgebraError('The upper end of the search interval has to be above the lower end.', 'invalid');
  const at = (t: Q, d: number): Q | null => { try { return approxReal(X.substitute(f, new Map([[x, X.num(t)]])), d); } catch { return null; } };
  const steps = 800;
  const width = R.div(R.sub(hi, lo), R.qi(steps));
  const roots: Q[] = [];
  let prevT = lo, prevV = at(lo, 20);
  for (let i = 1; i <= steps && roots.length < 200; i++) {
    const t = R.add(lo, R.mul(width, R.qi(i)));
    const v = at(t, 20);
    if (prevV && R.isZero(prevV)) roots.push(prevT);
    else if (prevV && v && R.sign(prevV) * R.sign(v) < 0) {
      let a = prevT, b = t, sa = R.sign(prevV);
      const eps = R.q(1n, 10n ** BigInt(o.digits + 3));
      for (let k = 0; k < 4000 && R.cmp(R.sub(b, a), eps) > 0; k++) {
        const m = R.div(R.add(a, b), R.qi(2));
        const vm = at(m, o.digits + 10);
        if (!vm) break;
        if (R.isZero(vm)) { a = m; b = m; break; }
        if (R.sign(vm) === sa) a = m; else b = m;
      }
      const m = R.div(R.add(a, b), R.qi(2));
      const vm = at(m, o.digits + 10);
      // a sign change across a pole is not a root: the value there must be small
      if (vm && R.cmp(R.absQ(vm), R.q(1n, 10n ** BigInt(Math.max(4, Math.floor(o.digits / 2))))) < 0) roots.push(m);
      void sa;
    }
    prevT = t; prevV = v;
  }
  if (prevV && R.isZero(prevV)) roots.push(prevT);
  return { kind: roots.length ? 'values' : 'none', sols: roots.map(X.num), mult: roots.map(() => 1), approx: true, unsolved: [],
    notes: [`Searched for sign changes from ${R.qDecimal(lo, 8)} to ${R.qDecimal(hi, 8)}; a root where the curve only touches zero is not found.`] };
}

// ---- radicals ---------------------------------------------------------------------------------------------------------------------
/** A·u^(p/q) + B = 0 with A, B free of the radical → A^q·u^p = (−B)^q (every candidate is checked against the original afterwards). */
function eliminateRadical(f: Expr, x: string): Expr | null {
  const ex = X.expand(f);
  const terms = ex.k === 'add' ? ex.t : [ex];
  let K: Expr | null = null;
  const find = (e: Expr) => { if (K) return; if (e.k === 'pow' && e.e.k === 'num' && !R.isInt(e.e.q) && e.e.q.n > 0n && X.has(e.b, x)) { K = e; return; } X.children(e).forEach(find); };
  terms.forEach(find);
  if (!K) return null;
  const k = K as Expr & { k: 'pow' };
  const A: Expr[] = [], B: Expr[] = [];
  for (const t of terms) {
    const fs = t.k === 'mul' ? t.f : [t];
    const hit = fs.findIndex((g) => X.same(g, k));
    if (hit >= 0) { const c = X.simpMul(fs.filter((_, i) => i !== hit)); if (X.contains(c, (g) => X.same(g, k))) return null; A.push(c); }
    else { if (X.contains(t, (g) => X.same(g, k))) return null; B.push(t); }
  }
  const p = (k.e as { q: Q }).q.n, qd = (k.e as { q: Q }).q.d;
  const a = X.simpAdd(A), b = X.simpAdd(B);
  return X.sub(X.mul(X.pow(a, X.num(R.q(qd))), X.pow(k.b, X.num(R.q(p)))), X.pow(X.neg(b), X.num(R.q(qd))));
}

// ---- one equation ------------------------------------------------------------------------------------------------------------------
export function solveEquation(eq: Expr, x: string, o: SolveOptions, depth = 0): Solved {
  if (eq.k === 'rel' && eq.op !== '=') return solveInequality(eq, x, o);
  const f = X.simplify(eq.k === 'rel' ? X.sub(eq.l, eq.r) : eq);
  if (!X.has(f, x)) {
    if (X.freeSyms(f).size === 0 || vanishes(f)) return vanishes(f) ? { kind: 'all', sols: [], mult: [], approx: false, notes: [], unsolved: [] } : none();
    return none([`The equation does not contain ${x}.`]);
  }
  let res: Solved | null = null;
  const [N] = X.together(f);
  res = polyRoots(N, x, o);
  if (!res) {
    const pn = paramName(f);
    const iso = isolate(f, X.ZERO, x, o, pn);
    if (iso) res = { kind: 'values', sols: iso.sols, mult: iso.sols.map(() => 1), approx: false, notes: [], unsolved: [], param: iso.param };
  }
  if (!res) {
    const ks = kernelSubstitution(N, x);
    if (ks) {
      const inner = solveEquation(ks.poly, ks.u, { ...o, constraints: [] });
      const sols: Expr[] = [];
      let param: string | undefined;
      const pn = paramName(f);
      for (const v of inner.sols) {
        const iso = isolate(ks.kernel, v, x, o, pn);
        if (iso) { sols.push(...iso.sols); param ??= iso.param; }
      }
      res = { kind: 'values', sols, mult: sols.map(() => 1), approx: inner.approx, notes: inner.notes, unsolved: inner.unsolved, param };
    }
  }
  if (!res && depth < 4) {
    const squared = eliminateRadical(N, x);
    if (squared) {
      const inner = solveEquation(squared, x, { ...o, constraints: [] }, depth + 1);
      if (inner.kind === 'values') res = { kind: 'values', sols: inner.sols, mult: inner.sols.map(() => 1), approx: inner.approx, notes: inner.notes.filter((n) => !/did not satisfy/.test(n)), unsolved: inner.unsolved };
    }
  }
  if (!res) {
    if (o.mode === 'numeric' && o.domain === 'real') res = numericSearch(f, x, o);
    else throw new AlgebraError('This equation has no exact solution method here. Switch the Solving mode to Numerical to search for real roots.', 'unsupported');
  }
  if (res.kind !== 'values') return res;
  // In Numerical mode a general solution with an integer parameter is listed inside the search interval.
  if (res.param && o.mode === 'numeric') {
    const pname = res.param;
    const lo = o.lo ?? R.qi(-10), hi = o.hi ?? R.qi(10);
    const list: Expr[] = [];
    for (const s of res.sols) for (let n = -2000; n <= 2000 && list.length < 400; n++) {
      const v = X.substitute(s, new Map([[pname, X.int(n)]]));
      const q = realVal(v);
      if (q && R.cmp(q, lo) >= 0 && R.cmp(q, hi) <= 0) list.push(X.num(q));
    }
    list.sort((a, b) => R.cmp((a as { q: Q }).q, (b as { q: Q }).q));
    res = { ...res, sols: list, mult: list.map(() => 1), param: undefined, approx: true, notes: [...res.notes, `Solutions listed from ${R.qDecimal(lo, 8)} to ${R.qDecimal(hi, 8)}.`] };
  }
  // check every candidate against the original equation, the domain and the constraints; drop repeats
  const seen = new Set<string>();
  const sols: Expr[] = [], mult: number[] = [];
  let dropped = 0;
  res.sols.forEach((s0, i) => {
    const s = X.simplify(s0);
    const id = X.key(s);
    if (seen.has(id)) return;
    if (o.domain === 'real' && !isReal(s)) return;
    if (!res!.param && !res!.approx && !satisfies(f, x, s)) { dropped++; return; }
    if (res!.approx && !res!.param) { try { X.substitute(f, new Map([[x, s]])); } catch { return; } }
    if (o.constraints?.length && !res!.param && !o.constraints.every((c) => holds(c, new Map([[x, s]])))) return;
    seen.add(id); sols.push(s); mult.push(res!.mult[i] ?? 1);
  });
  const notes = [...res.notes];
  if (dropped) notes.push(`${dropped} candidate${dropped > 1 ? 's' : ''} from clearing denominators or squaring did not satisfy the equation and ${dropped > 1 ? 'were' : 'was'} dropped.`);
  if (res.param) notes.push(`${res.param} is any integer.`);
  if (res.param && o.constraints?.length) notes.push('Constraints are not applied to a general solution; use the Numerical mode to list solutions in an interval.');
  return { ...res, sols, mult, notes, kind: sols.length || res.unsolved.length ? 'values' : 'none' };
}

// ---- inequalities --------------------------------------------------------------------------------------------------------------
interface Crit { v: Expr; val: Q; den: boolean }
function realRootsExact(p: P.P, digits: number): { v: Expr; val: Q; approx: boolean }[] {
  const out: { v: Expr; val: Q; approx: boolean }[] = [];
  for (const { f } of P.factorQ(p).factors) {
    if (P.deg(f) === 1) { const v = R.neg(R.div(f[0]!, f[1]!)); out.push({ v: X.num(v), val: v, approx: false }); continue; }
    if (P.deg(f) === 2) {
      for (const r of quadRoots(X.num(f[2]!), X.num(f[1]!), X.num(f[0]!))) { if (!isReal(r)) continue; out.push({ v: r, val: realVal(r)!, approx: false }); }
      continue;
    }
    const bin = binomialRoots(f, 'real');
    if (bin) { for (const r of bin) out.push({ v: r, val: realVal(r)!, approx: false }); continue; }
    for (const [lo, hi] of P.isolateReal(f)) { const [a] = P.refineReal(f, lo, hi, digits + 5); out.push({ v: X.num(a), val: a, approx: true }); }
  }
  return out;
}
export function solveInequality(eq: Expr & { k: 'rel' }, x: string, o: SolveOptions): Solved {
  if (o.domain === 'complex') throw new AlgebraError('Inequalities are solved over the real numbers only.', 'invalid');
  const g = X.simplify(X.sub(eq.l, eq.r));
  const [N0, D0] = X.together(g);
  const pN = P.toP(N0, x), pD = P.toP(D0, x);
  if (!pN || !pD) throw new AlgebraError('Only polynomial and rational inequalities are solved (both sides polynomials or fractions of polynomials in the variable).', 'unsupported');
  let approx = false;
  const crit: Crit[] = [];
  const addRoots = (p: P.P, den: boolean) => {
    for (const r of realRootsExact(p, o.digits)) {
      approx ||= r.approx;
      const near = crit.find((c) => R.cmp(R.absQ(R.sub(c.val, r.val)), R.q(1n, 10n ** 30n)) < 0);
      if (near) { near.den ||= den; continue; }
      crit.push({ v: r.v, val: r.val, den });
    }
  };
  if (P.deg(pN) >= 1) addRoots(pN, false);
  if (P.deg(pD) >= 1) addRoots(pD, true);
  crit.sort((a, b) => R.cmp(a.val, b.val));
  const test = (t: Q): boolean => {
    const d = P.pEval(pD, t);
    if (R.isZero(d)) return false;
    const s = R.sign(R.div(P.pEval(pN, t), d));
    return eq.op === '<' ? s < 0 : eq.op === '<=' ? s <= 0 : eq.op === '>' ? s > 0 : eq.op === '>=' ? s >= 0 : s !== 0;
  };
  // pieces in order: (−∞, c₀), {c₀}, (c₀, c₁), {c₁}, …, (cₙ, ∞)
  type Piece = { lo: Expr | null; hi: Expr | null; loIn: boolean; hiIn: boolean; ok: boolean };
  const pieces: Piece[] = [];
  const sample = (a: Q | null, b: Q | null): Q => (a && b ? R.div(R.add(a, b), R.qi(2)) : a ? R.add(a, R.ONE) : b ? R.sub(b, R.ONE) : R.ZERO);
  for (let i = 0; i <= crit.length; i++) {
    const a = crit[i - 1], b = crit[i];
    pieces.push({ lo: a ? a.v : null, hi: b ? b.v : null, loIn: false, hiIn: false, ok: test(sample(a ? a.val : null, b ? b.val : null)) });
    if (b) {
      const zero = !b.den;
      const ok = zero && (eq.op === '<=' || eq.op === '>=');
      pieces.push({ lo: b.v, hi: b.v, loIn: true, hiIn: true, ok });
    }
  }
  // merge neighbours that are both in the solution
  const set: Interval[] = [];
  for (const pc of pieces) {
    if (!pc.ok) continue;
    const last = set[set.length - 1];
    const touches = last && last.hi && pc.lo && X.same(last.hi, pc.lo) && (last.hiIn || pc.loIn);
    if (last && touches) { last.hi = pc.hi; last.hiIn = pc.hiIn; continue; }
    set.push({ lo: pc.lo, hi: pc.hi, loIn: pc.loIn, hiIn: pc.hiIn });
  }
  let result = set;
  if (o.constraints?.length) for (const c of o.constraints) {
    if (c.k !== 'rel' || !X.has(c, x)) continue;
    if (c.op === '=') throw new AlgebraError('An equality constraint cannot be applied to an inequality.', 'invalid');
    const cs = solveInequality(c, x, { ...o, constraints: [] });
    result = intersect(result, cs.set ?? []);
  }
  return { kind: 'set', sols: [], mult: [], set: result, approx, notes: approx ? ['Some ends of the intervals are approximate (roots of a factor of degree 3 or more).'] : [], unsolved: [] };
}
/** The intersection of two unions of intervals. */
export function intersect(A: Interval[], B: Interval[]): Interval[] {
  const val = (e: Expr | null): Q | null => {
    if (!e) return null;
    const v = realVal(e);
    if (!v) throw new AlgebraError('An interval end has no real value.', 'invalid');
    return v;
  };
  const out: Interval[] = [];
  for (const a of A) for (const b of B) {
    const alo = val(a.lo), blo = val(b.lo), ahi = val(a.hi), bhi = val(b.hi);
    // the larger lower end, the smaller upper end
    let lo = a.lo, loIn = a.loIn, loV = alo;
    if (b.lo && (!a.lo || R.cmp(blo!, alo!) > 0 || (R.cmp(blo!, alo!) === 0 && !b.loIn))) { lo = b.lo; loIn = b.loIn && (!a.lo || R.cmp(blo!, alo!) !== 0 || a.loIn); loV = blo; }
    let hi = a.hi, hiIn = a.hiIn, hiV = ahi;
    if (b.hi && (!a.hi || R.cmp(bhi!, ahi!) < 0 || (R.cmp(bhi!, ahi!) === 0 && !b.hiIn))) { hi = b.hi; hiIn = b.hiIn && (!a.hi || R.cmp(bhi!, ahi!) !== 0 || a.hiIn); hiV = bhi; }
    if (loV && hiV) { const d = R.cmp(loV, hiV); if (d > 0 || (d === 0 && !(loIn && hiIn))) continue; }
    out.push({ lo, hi, loIn, hiIn });
  }
  return out;
}

// ---- linear systems (exact Gauss–Jordan over expressions with exact zero tests) -------------------------------------------------------
export interface LinearResult { kind: 'unique' | 'none' | 'many'; values: Map<string, Expr>; free: string[]; notes: string[] }
export function gaussJordan(A: Expr[][], b: Expr[], vars: string[]): LinearResult {
  const m = A.length, n = vars.length;
  const M = A.map((row, i) => [...row.map((x) => X.simplify(x)), X.simplify(b[i]!)]);
  const pivCols: number[] = [];
  let r = 0;
  for (let c = 0; c < n && r < m; c++) {
    let pr = -1;
    for (let i = r; i < m; i++) if (!vanishes(M[i]![c]!)) { pr = i; break; }
    if (pr < 0) continue;
    [M[r], M[pr]] = [M[pr]!, M[r]!];
    const pv = M[r]![c]!;
    M[r] = M[r]!.map((x) => X.simplify(X.div(x, pv)));
    for (let i = 0; i < m; i++) {
      if (i === r || vanishes(M[i]![c]!)) continue;
      const k = M[i]![c]!;
      M[i] = M[i]!.map((x, j) => X.simplify(X.sub(x, X.mul(k, M[r]![j]!))));
    }
    pivCols.push(c); r++;
  }
  const notes: string[] = [];
  for (let i = r; i < m; i++) {
    const rhs = M[i]![n]!;
    if (vanishes(rhs)) continue;
    if (X.freeSyms(rhs).size === 0) return { kind: 'none', values: new Map(), free: [], notes: ['The equations contradict each other (the system is inconsistent).'] };
    notes.push('The system is consistent only when a condition on the parameters holds.');
  }
  const free = vars.filter((_, c) => !pivCols.includes(c));
  const values = new Map<string, Expr>();
  pivCols.forEach((c, i) => {
    let v = M[i]![n]!;
    for (const fc of free.map((f) => vars.indexOf(f))) v = X.sub(v, X.mul(M[i]![fc]!, X.sym(vars[fc]!)));
    values.set(vars[c]!, X.simplify(v));
  });
  return { kind: free.length ? 'many' : 'unique', values, free, notes };
}
/** The coefficient matrix of a linear system, or null when an equation is not linear in the unknowns. */
export function linearForm(fs: Expr[], vars: string[]): { A: Expr[][]; b: Expr[] } | null {
  const A: Expr[][] = [], b: Expr[] = [];
  for (const f of fs) {
    const ex = X.expand(f);
    const terms = ex.k === 'add' ? ex.t : [ex];
    const row = vars.map(() => [] as Expr[]);
    const rest: Expr[] = [];
    for (const t of terms) {
      const hits = vars.map((v, i) => [i, X.has(t, v)] as const).filter(([, h]) => h);
      if (!hits.length) { rest.push(t); continue; }
      if (hits.length > 1) return null;
      const i = hits[0]![0];
      const c = X.polyCoeffs(t, vars[i]!);
      if (!c || c.length !== 2 || !X.isZero(c[0]!) || vars.some((v) => X.has(c[1]!, v))) return null;
      row[i]!.push(c[1]!);
    }
    A.push(row.map((cs) => X.simpAdd(cs)));
    b.push(X.neg(X.simpAdd(rest)));
  }
  return { A, b };
}

// ---- systems ---------------------------------------------------------------------------------------------------------------------------
export interface SystemSolved { kind: 'values' | 'none' | 'many'; solutions: Map<string, Expr>[]; free: string[]; approx: boolean; notes: string[] }
export function solveSystem(eqs: Expr[], vars: string[], o: SolveOptions, linearOnly = false): SystemSolved {
  if (!vars.length) throw new AlgebraError('Name the unknowns of the system, for example x, y.', 'invalid');
  for (const e of eqs) if (e.k === 'rel' && e.op !== '=') throw new AlgebraError('A system is made of equations (=); inequalities are not solved together.', 'unsupported');
  const fs = eqs.map((e) => X.simplify(e.k === 'rel' ? X.sub(e.l, e.r) : e));
  const lin = linearForm(fs, vars);
  if (lin) {
    const g = gaussJordan(lin.A, lin.b, vars);
    if (g.kind === 'none') return { kind: 'none', solutions: [], free: [], approx: false, notes: g.notes };
    const sol = g.values;
    for (const v of g.free) sol.set(v, X.sym(v));
    const notes = [...g.notes];
    if (g.free.length) notes.push(`Infinitely many solutions: ${g.free.join(', ')} ${g.free.length > 1 ? 'are' : 'is'} free.`);
    if (o.domain === 'real' && [...sol.values()].some((v) => !isReal(v))) return { kind: 'none', solutions: [], free: [], approx: false, notes: ['The only solution is not real.'] };
    return { kind: g.free.length ? 'many' : 'values', solutions: [sol], free: g.free, approx: false, notes };
  }
  if (linearOnly) throw new AlgebraError('Solve Linear System needs equations that are linear in the unknowns. Use Solve System for nonlinear equations.', 'invalid');
  const notes: string[] = [];
  let approx = false;
  let budget = 64;
  const rec = (fs0: Expr[], vs: string[]): Map<string, Expr>[] => {
    if (--budget < 0) throw new AlgebraError('The system branches into too many cases.', 'limit');
    const live = fs0.map((f) => X.simplify(f)).filter((f) => !vanishes(f));
    for (const f of live) if (!vs.some((v) => X.has(f, v))) return []; // a constant that is not zero: contradiction
    if (!live.length) return [new Map()];
    // 1. an equation linear in one unknown, with a coefficient free of every unknown
    for (const f of live) for (const v of vs) {
      if (!X.has(f, v)) continue;
      const c = X.polyCoeffs(f, v);
      if (!c || c.length !== 2 || vs.some((w) => X.has(c[1]!, w)) || vanishes(c[1]!)) continue;
      const val = X.simplify(X.div(X.neg(c[0]!), c[1]!));
      const rest = live.filter((g) => g !== f).map((g) => X.substitute(g, new Map([[v, val]])));
      return rec(rest, vs.filter((w) => w !== v)).map((s) => { const m = new Map(s); m.set(v, X.substitute(val, s)); return m; });
    }
    // 2. an equation in one unknown only
    for (const f of live) {
      const inF = vs.filter((v) => X.has(f, v));
      if (inF.length !== 1) continue;
      const v = inF[0]!;
      const one = solveEquation(f, v, { ...o, constraints: [] });
      approx ||= one.approx;
      notes.push(...one.notes);
      if (one.kind === 'all') continue;
      const out: Map<string, Expr>[] = [];
      for (const val of one.sols) {
        const rest = live.filter((g) => g !== f).map((g) => X.substitute(g, new Map([[v, val]])));
        for (const s of rec(rest, vs.filter((w) => w !== v))) { const m = new Map(s); m.set(v, X.substitute(val, s)); out.push(m); }
      }
      return out;
    }
    // 3. an equation linear in one unknown whose coefficient holds other unknowns (assumed nonzero)
    for (const f of live) for (const v of vs) {
      const c = X.has(f, v) ? X.polyCoeffs(f, v) : null;
      if (!c || c.length !== 2) continue;
      notes.push(`Assuming the coefficient of ${v} is not zero.`);
      const val = X.simplify(X.div(X.neg(c[0]!), c[1]!));
      const rest = live.filter((g) => g !== f).map((g) => X.simplify(X.together(X.substitute(g, new Map([[v, val]])))[0]));
      return rec(rest, vs.filter((w) => w !== v)).map((s) => { const m = new Map(s); m.set(v, X.substitute(val, s)); return m; });
    }
    throw new AlgebraError('This system is beyond the exact methods here (substitution and elimination did not reduce it).', 'unsupported');
  };
  const raw = rec(fs, vars);
  // keep only real solutions (Real domain) that satisfy every original equation and the constraints; drop repeats
  const seen = new Set<string>();
  const solutions: Map<string, Expr>[] = [];
  for (const s of raw) {
    const vals = vars.map((v) => (s.has(v) ? X.simplify(s.get(v)!) : X.sym(v)));
    const m = new Map(vars.map((v, i) => [v, vals[i]!] as [string, Expr]));
    if (o.domain === 'real' && vals.some((v) => !isReal(v))) continue;
    if (!approx && !fs.every((f) => { try { return vanishes(X.substitute(f, m)); } catch { return false; } })) continue;
    if (o.constraints?.length && !o.constraints.every((c) => holds(c, m))) continue;
    const id = vals.map(X.key).join('|');
    if (seen.has(id)) continue;
    seen.add(id);
    solutions.push(m);
  }
  const free = vars.filter((v) => solutions.some((s) => X.same(s.get(v)!, X.sym(v))));
  return { kind: solutions.length ? (free.length ? 'many' : 'values') : 'none', solutions, free, approx, notes: [...new Set(notes)] };
}

// ---- linear ODEs with constant coefficients --------------------------------------------------------------------------------------
export interface OdeSolved { solution: Expr; constants: string[]; notes: string[] }
/** e as Σ pᵢ(x)·e^(kᵢx) with rational kᵢ and polynomial pᵢ; null when it is not of that form. */
function expPolyForm(g: Expr, x: string): { k: Q; p: P.P }[] | null {
  const ex = X.expand(g);
  const terms = ex.k === 'add' ? ex.t : X.isZero(ex) ? [] : [ex];
  const groups = new Map<string, { k: Q; parts: Expr[] }>();
  for (const t of terms) {
    const fs = t.k === 'mul' ? t.f : [t];
    let k = R.ZERO;
    const rest: Expr[] = [];
    for (const f of fs) {
      if (f.k === 'pow' && f.b.k === 'const' && f.b.n === 'e' && X.has(f.e, x)) {
        const c = X.polyCoeffs(f.e, x);
        if (!c || c.length !== 2 || c[0]!.k !== 'num' || !X.isZero(c[0]!) || c[1]!.k !== 'num') return null;
        k = R.add(k, c[1]!.q);
      } else rest.push(f);
    }
    const id = R.qText(k);
    const hit = groups.get(id);
    if (hit) hit.parts.push(X.simpMul(rest)); else groups.set(id, { k, parts: [X.simpMul(rest)] });
  }
  const out: { k: Q; p: P.P }[] = [];
  for (const { k, parts } of groups.values()) { const p = P.toP(X.simpAdd(parts), x); if (!p) return null; out.push({ k, p }); }
  return out;
}
export function solveODE(eq: Expr, dep: string, x: string, ics: Expr[]): OdeSolved {
  const D = (o: number) => `__D${o}`;
  let order = 0;
  const tag = (e: Expr): Expr => X.mapExpr(e, (n) => {
    if (n.k === 'deriv' && n.f === dep && !n.at) { order = Math.max(order, n.o); return X.sym(D(n.o)); }
    if (n.k === 'sym' && n.n === dep) return X.sym(D(0));
    if (n.k === 'fn' && n.f === dep && n.a.length === 1 && n.a[0]!.k === 'sym' && n.a[0]!.n === x) return X.sym(D(0));
    return n;
  });
  const f = X.simplify(tag(eq.k === 'rel' ? X.sub(eq.l, eq.r) : eq));
  if (order === 0) throw new AlgebraError(`The equation has no derivative of ${dep}. Write derivatives as ${dep}', ${dep}'' …`, 'invalid');
  const ds = Array.from({ length: order + 1 }, (_, i) => D(i));
  const lin = linearForm([f], ds);
  if (!lin) throw new AlgebraError('Only linear differential equations are solved (no products or powers of the unknown function).', 'unsupported');
  const coeffs = lin.A[0]!;
  if (coeffs.some((c) => c.k !== 'num')) throw new AlgebraError('Only constant (numerical) coefficients are solved: a·y″ + b·y′ + c·y = g(x).', 'unsupported');
  const charP = P.trim(coeffs.map((c) => (c as { q: Q }).q));
  const forcing = X.simplify(lin.b[0]!); // a·y″ + … = forcing
  // homogeneous solution from the roots of the characteristic polynomial
  const basis: Expr[] = [];
  const ex = (r: Expr) => X.pow(X.E, X.mul(r, X.sym(x)));
  const xp = (j: number) => X.pow(X.sym(x), X.int(j));
  const prevAngle = X.CTX.angle;
  X.CTX.angle = 'rad';
  try {
    for (const { f: fac, m } of P.factorQ(charP).factors) {
      if (P.deg(fac) === 1) { const r = X.num(R.neg(R.div(fac[0]!, fac[1]!))); for (let j = 0; j < m; j++) basis.push(X.mul(xp(j), ex(r))); continue; }
      if (P.deg(fac) === 2) {
        const a = X.num(fac[2]!), b = X.num(fac[1]!), c = X.num(fac[0]!);
        const disc = R.sub(R.mul(fac[1]!, fac[1]!), R.mul(R.qi(4), R.mul(fac[2]!, fac[0]!)));
        if (disc.n > 0n) { for (const r of quadRoots(a, b, c)) for (let j = 0; j < m; j++) basis.push(X.mul(xp(j), ex(r))); continue; }
        const alpha = X.num(R.div(R.neg(fac[1]!), R.mul(R.qi(2), fac[2]!)));
        const beta = X.simplify(X.div(X.sqrt(X.num(R.neg(disc))), X.mul(X.TWO, a)));
        for (let j = 0; j < m; j++) {
          basis.push(X.mul(xp(j), ex(alpha), X.simpFn('cos', [X.mul(beta, X.sym(x))])));
          basis.push(X.mul(xp(j), ex(alpha), X.simpFn('sin', [X.mul(beta, X.sym(x))])));
        }
        continue;
      }
      throw new AlgebraError('The characteristic polynomial has a factor of degree 3 or more with no exact roots.', 'unsupported');
    }
    // particular solution by undetermined coefficients: forcing = Σ p(x)·e^(kx)
    let yp: Expr = X.ZERO;
    if (!X.isZero(forcing)) {
      const parts = expPolyForm(forcing, x);
      if (!parts) throw new AlgebraError('Only right-hand sides made of polynomials and exponentials e^(kx) are solved.', 'unsupported');
      for (const { k, p } of parts) {
        // L[e^(kx)·u] = e^(kx)·Σ_j P^(j)(k)/j! · u^(j)
        const shift: Q[] = [];
        let dP = charP, fact = R.ONE;
        for (let j = 0; j <= order; j++) { shift.push(R.div(P.pEval(dP, k), fact)); dP = P.pDeriv(dP); fact = R.mul(fact, R.qi(j + 1)); }
        let s = 0;
        while (s < shift.length && R.isZero(shift[s]!)) s++;
        const d = P.deg(p);
        const unknowns = Array.from({ length: d + 1 }, (_, j) => `__b${j}`);
        const u = X.mul(xp(s), X.simpAdd(unknowns.map((n, j) => X.mul(X.sym(n), xp(j)))));
        let Lu: Expr = X.ZERO, deriv = u;
        for (let j = 0; j <= order; j++) { Lu = X.add(Lu, X.mul(X.num(shift[j]!), deriv)); deriv = X.diff(deriv, x); }
        const diffPoly = X.polyCoeffs(X.sub(Lu, P.fromP(p, x)), x) ?? [];
        const lf = linearForm(diffPoly, unknowns);
        if (!lf) throw new AlgebraError('The particular solution could not be set up.', 'unsupported');
        const g = gaussJordan(lf.A, lf.b, unknowns);
        if (g.kind === 'none') throw new AlgebraError('No particular solution of the expected form exists.', 'unsupported');
        yp = X.add(yp, X.mul(X.pow(X.E, X.mul(X.num(k), X.sym(x))), X.substitute(u, new Map(unknowns.map((n) => [n, g.values.get(n) ?? X.ZERO] as [string, Expr])))));
      }
    }
    const used = X.freeSyms(eq);
    const names: string[] = [];
    for (let i = 1; names.length < basis.length; i++) if (!used.has(`C${i}`)) names.push(`C${i}`);
    let general = X.add(...basis.map((b, i) => X.mul(X.sym(names[i]!), b)), yp);
    const notes: string[] = [];
    // initial conditions: y⁽ᵒ⁾(x₀) = v gives a linear equation in the constants
    if (ics.length) {
      const rows: Expr[] = [];
      for (const ic of ics) {
        if (ic.k !== 'rel' || ic.op !== '=' || ic.l.k !== 'deriv' || ic.l.f !== dep || !ic.l.at) throw new AlgebraError(`Write each initial condition as ${dep}(x₀) = value or ${dep}'(x₀) = value.`, 'invalid');
        let d = general;
        for (let j = 0; j < ic.l.o; j++) d = X.diff(d, x);
        rows.push(X.sub(X.substitute(d, new Map([[x, ic.l.at]])), ic.r));
      }
      const lf = linearForm(rows, names);
      if (!lf) throw new AlgebraError('The initial conditions could not be applied.', 'invalid');
      const g = gaussJordan(lf.A, lf.b, names);
      if (g.kind === 'none') throw new AlgebraError('The initial conditions contradict each other: no solution meets them all.', 'undefined');
      general = X.substitute(general, g.values);
      if (g.free.length) notes.push(`${g.free.join(', ')} ${g.free.length > 1 ? 'remain' : 'remains'} free: there are fewer conditions than the order of the equation.`);
    }
    const constants = names.filter((n) => X.has(general, n));
    if (constants.length) notes.push(`${constants.join(', ')} ${constants.length > 1 ? 'are' : 'is an'} arbitrary constant${constants.length > 1 ? 's' : ''}.`);
    return { solution: X.rel('=', X.sym(dep), X.simplify(general)), constants, notes };
  } finally { X.CTX.angle = prevAngle; }
}
