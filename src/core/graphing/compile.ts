// Graph evaluation: the exact NES value (an algebra Expr) → a fast closure that works in doubles at sampled points.
//
// This is the ONLY place where an exact expression becomes floating point, and it happens at the last moment: after the parameters were
// substituted exactly (scope.ts), so 1/3·x is evaluated as (1/3 → one rounding)·x and never as 0.333… carried through symbolic steps.
// An expression is walked structurally (never printed and re-read). Undefined results are NaN; the samplers turn those into gaps.
import * as X from '../algebra/expr';
import type { Expr } from '../algebra/expr';
import type { Q } from '../algebra/rational';

export type Fn = (v: Float64Array) => number;
export type Angle = 'rad' | 'deg';
export interface CompileOptions { angle?: Angle }

/** An exact rational as a double. Huge numerators and denominators are scaled first so neither overflows on its own. */
export function qToNumber(q: Q): number {
  const n = Number(q.n), d = Number(q.d);
  if (Number.isFinite(n) && Number.isFinite(d)) return n / d;
  const bits = (v: bigint) => (v < 0n ? -v : v).toString(2).length;
  const shift = BigInt(Math.max(0, Math.max(bits(q.n), bits(q.d)) - 900));
  return Number(q.n >> shift) / Number(q.d >> shift);
}

export class GraphCompileError extends Error {}

const DEG = Math.PI / 180;
const FACT = (a: number): number => {
  if (!Number.isInteger(a) || a < 0) return NaN;
  if (a > 170) return Infinity;
  let r = 1;
  for (let i = 2; i <= a; i++) r *= i;
  return r;
};

/** a^b for real numbers, with a negative base allowed when the exponent is a fraction with an odd denominator (x^(1/3), x^(2/3)). */
function powReal(a: number, b: number, rat?: Q): number {
  if (a >= 0 || Number.isInteger(b)) return Math.pow(a, b);
  if (rat && rat.d % 2n === 1n) {
    const r = Math.pow(-a, b);
    return rat.n % 2n === 0n ? r : -r;
  }
  return NaN;
}

/**
 * Compile an expression over the named variables (their values arrive in a Float64Array in this order).
 * A name that is not in `vars` is an error that names it: the caller decides what the unbound name means.
 */
export function compileExpr(e: Expr, vars: readonly string[], o: CompileOptions = {}): Fn {
  const angle = o.angle ?? 'rad';
  const toRad = angle === 'deg' ? DEG : 1;
  const fromRad = angle === 'deg' ? 1 / DEG : 1;
  const idx = new Map(vars.map((v, i) => [v, i] as const));
  const go = (n: Expr): Fn => {
    switch (n.k) {
      case 'num': { const c = qToNumber(n.q); return () => c; }
      case 'sym': {
        const i = idx.get(n.n);
        if (i === undefined) throw new GraphCompileError(`No value for ${n.n}.`);
        return (v) => v[i]!;
      }
      case 'const': {
        if (n.n === 'i') throw new GraphCompileError('The imaginary unit i cannot be graphed on real axes.');
        const c = n.n === 'pi' ? Math.PI : Math.E;
        return () => c;
      }
      case 'inf': throw new GraphCompileError('∞ is not a value a graph can be evaluated at.');
      case 'add': { const t = n.t.map(go); return t.length === 2 ? ((a, b) => (v: Float64Array) => a(v) + b(v))(t[0]!, t[1]!) : (v) => { let s = 0; for (const f of t) s += f(v); return s; }; }
      case 'mul': { const f = n.f.map(go); return f.length === 2 ? ((a, b) => (v: Float64Array) => a(v) * b(v))(f[0]!, f[1]!) : (v) => { let s = 1; for (const g of f) s *= g(v); return s; }; }
      case 'pow': {
        const b = go(n.b);
        if (n.e.k === 'num') {
          const q = n.e.q, ev = qToNumber(q);
          if (q.d === 1n && q.n === 2n) return (v) => { const t = b(v); return t * t; };
          if (q.d === 1n && q.n === -1n) return (v) => 1 / b(v);
          return (v) => powReal(b(v), ev, q);
        }
        const e = go(n.e);
        return (v) => powReal(b(v), e(v));
      }
      case 'fn': {
        const a = n.a.map(go);
        const one = (f: (x: number) => number): Fn => {
          if (a.length !== 1) throw new GraphCompileError(`${n.f}() takes 1 argument.`);
          const g = a[0]!;
          return (v) => f(g(v));
        };
        switch (n.f) {
          case 'sin': return one((x) => Math.sin(x * toRad));
          case 'cos': return one((x) => Math.cos(x * toRad));
          case 'tan': return one((x) => Math.tan(x * toRad));
          case 'sec': return one((x) => 1 / Math.cos(x * toRad));
          case 'csc': return one((x) => 1 / Math.sin(x * toRad));
          case 'cot': return one((x) => 1 / Math.tan(x * toRad));
          case 'asin': return one((x) => Math.asin(x) * fromRad);
          case 'acos': return one((x) => Math.acos(x) * fromRad);
          case 'atan': return one((x) => Math.atan(x) * fromRad);
          case 'sinh': return one(Math.sinh);
          case 'cosh': return one(Math.cosh);
          case 'tanh': return one(Math.tanh);
          case 'exp': return one(Math.exp);
          case 'ln': return one(Math.log);
          case 'log': if (a.length === 2) { const [p, q] = a as [Fn, Fn]; return (v) => Math.log(p(v)) / Math.log(q(v)); } return one(Math.log);
          case 'log10': return one(Math.log10);
          case 'log2': return one(Math.log2);
          case 'sqrt': return one(Math.sqrt);
          case 'cbrt': return one(Math.cbrt);
          case 'abs': return one(Math.abs);
          case 'floor': return one(Math.floor);
          case 'ceil': return one(Math.ceil);
          case 'round': return one(Math.round);
          case 'trunc': return one(Math.trunc);
          case 'sign': return one(Math.sign);
          case 'fact': return one(FACT);
          case 'min': return (v) => Math.min(...a.map((f) => f(v)));
          case 'max': return (v) => Math.max(...a.map((f) => f(v)));
          case 'atan2': { if (a.length !== 2) throw new GraphCompileError('atan2() takes 2 arguments.'); const [p, q] = a as [Fn, Fn]; return (v) => Math.atan2(p(v), q(v)) * fromRad; }
          case 'mod': { if (a.length !== 2) throw new GraphCompileError('mod() takes 2 arguments.'); const [p, q] = a as [Fn, Fn]; return (v) => { const m = q(v); return ((p(v) % m) + m) % m; }; }
          default: throw new GraphCompileError(`The function ${n.f}() cannot be graphed here.`);
        }
      }
      case 'deriv': throw new GraphCompileError(`${n.f}′ is a derivative of an unknown function; it is only read in a differential equation.`);
      case 'rel': throw new GraphCompileError('An equation or inequality is not a value.');
      case 'list': case 'set': throw new GraphCompileError('A list or a set is not a single value.');
    }
  };
  return go(e);
}

/** The internal name of the k-th derivative of the unknown function while a differential equation is evaluated. */
export const derivSym = (order: number) => `__d${order}`;
/** Replace the derivative nodes of a differential equation by plain variables (y′ → __d1), structurally. */
export function liftDerivatives(e: Expr, dep: string): Expr {
  return X.mapExpr(e, (n) => (n.k === 'deriv' && n.f === dep && !n.at && n.o >= 1 ? X.sym(derivSym(n.o)) : n));
}

// A compiled-expression cache: the same exact expression over the same variables is compiled once. Keyed by the canonical structure of the
// expression (never by its text), so a change of expression, of a bound parameter or of the angle unit is a different entry.
const cache = new Map<string, Fn>();
export function compileCached(e: Expr, vars: readonly string[], o: CompileOptions = {}): Fn {
  const key = `${o.angle ?? 'rad'}|${vars.join(',')}|${X.key(e)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const fn = compileExpr(e, vars, o);
  if (cache.size > 400) cache.clear();
  cache.set(key, fn);
  return fn;
}
export const compileCacheSize = () => cache.size;

/**
 * Run `fn` with the algebra's angle unit set (so sin(30) simplifies to 1/2 and asin(1/2) to 30 in degrees), and put it back. Parsing, substituting
 * and simplifying an expression must happen in the same unit it is later evaluated in, or π/6 would be read as 0.52° instead of 30°.
 */
export function withAngle<T>(angle: Angle, fn: () => T): T {
  const prev = X.CTX.angle;
  X.CTX.angle = angle;
  try { return fn(); } finally { X.CTX.angle = prev; }
}
