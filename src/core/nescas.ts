// The NES computer algebra system (CAS): arbitrary-precision, symbolic first, numeric last.
//
// Every number is an exact rational (BigInt numerator and denominator, `algebra/rational.ts`) and every irrational stays what it is:
// √5 is the power 5^(1/2), π and e are constants, ln 2 is a logarithm. They combine by the rules of algebra, so √5 · √5 is 5, (2³)⁵ is 2¹⁵ (= 32768),
// e^(ln 7) is 7 and (√2 + 1)(√2 − 1) is 1, exactly, with no rounding anywhere. A decimal is only produced at the very end, when a signal has to leave
// the node as a number: it is worked out to the Precision (any number of digits, bounded only by the memory of the machine) and rounded once.
//
// Two layers use this file:
//   • `casAlgebra` plugs into the NES evaluator (`Algebra<T>` of equation.ts), so the y(x) of an Equation, a Quantities amount and every other expression
//     that is parsed from a NES row or its text is worked out symbolically (`casExactOf`).
//   • `casEvaluate` is the stand-alone entry point: text or a NES row in, the exact form, the merged power form and the digits out.

import * as X from './algebra/expr';
import { AlgebraError, q as mkQ, qDecimal, type Q } from './algebra/rational';
import { approxC } from './algebra/numeric';
import { parse } from './algebra/parse';
import { show } from './algebra/print';
import { rowToExpr, type NesRow } from './algebra/nes';
import { DEFAULT_PRECISION, DecError } from './decmath';
import { decToRat, parseDec, ratToDec, toPlain, type Dec } from './decimal';
import type { Algebra } from './equation';
import type { ExactFn, ExactVars } from './equationexact';

/** A value of the CAS evaluator: the exact expression of a (sub)expression for given values of x, t and the other variables. */
export type CasFn = (v: ExactVars) => X.Expr;

const toQ = (d: Dec): Q => { const r = decToRat(d); return mkQ(r.n, r.d); };
const numOf = (d: Dec): X.Expr => X.num(toQ(d));

/** A decimal literal (1.5, 2e-3) as the exact rational it writes. */
function literal(text: string, value: number): X.Expr {
  const r = parseDec(text);
  if (r.ok) return numOf(r.dec);
  const f = parseDec(String(value));
  if (f.ok) return numOf(f.dec);
  throw new DecError(`“${text}” is not a number.`);
}

/** Names the CAS keeps exact. Everything else (min, max, mod, atan2, hypot …) is worked out on exact decimals from the exact arguments. */
const SYMBOLIC = new Set(['sqrt', 'cbrt', 'exp', 'ln', 'log', 'log10', 'log2', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'abs', 'sinh', 'cosh', 'tanh', 'floor', 'ceil', 'round', 'trunc', 'sign', 'fact', 'square']);

/** The numeric implementation on exact decimals of the functions the CAS does not carry symbolically. */
export type NumericCall = (name: string, args: Dec[], v: ExactVars) => Dec;

function numericCall(name: string, args: X.Expr[], v: ExactVars, numeric: NumericCall, P: number): X.Expr {
  return numOf(numeric(name, args.map((a) => exprToDec(a, P + 25)), v));
}

/** The symbolic algebra: plugs into `parseWith` / `buildRow` of equation.ts and builds an exact expression for every node. */
export function casAlgebra(numeric: NumericCall, P: number = DEFAULT_PRECISION): Algebra<CasFn> {
  const consts: Record<string, X.Expr> = {
    pi: X.PI, e: X.E, tau: X.mul(X.int(2), X.PI),
    phi: X.div(X.add(X.ONE, X.sqrt(X.int(5))), X.int(2)),
  };
  return {
    num: (s, value) => { const e = literal(s, value); return () => e; },
    x: () => (v) => numOf(v.x),
    t: () => (v) => numOf(v.t),
    v: (name) => (v) => { const c = v.env?.[name]; if (c === undefined) throw new DecError(`“${name}” has no value yet.`); return numOf(c); },
    konst: (name) => { const c = consts[name]; if (!c) throw new DecError(`“${name}” is not a constant.`); return () => c; },
    neg: (a) => (v) => X.neg(a(v)),
    add: (a, b) => (v) => X.add(a(v), b(v)),
    sub: (a, b) => (v) => X.sub(a(v), b(v)),
    mul: (a, b) => (v) => X.mul(a(v), b(v)),
    div: (a, b) => (v) => X.div(a(v), b(v)),
    mod: (a, b) => (v) => numericCall('mod', [a(v), b(v)], v, numeric, P),
    pow: (a, b) => (v) => X.pow(a(v), b(v)),
    call: (name, args) => (v) => {
      const vals = args.map((g) => g(v));
      if (SYMBOLIC.has(name) && (vals.length === 1 || (name === 'log' && vals.length === 2))) {
        if (name === 'square') return X.pow(vals[0]!, X.int(2));
        try { return X.simplify(X.fn(name, ...vals)); } catch (err) { if (!(err instanceof AlgebraError) || err.code !== 'unsupported') throw err; }
      }
      return numericCall(name, vals, v, numeric, P);
    },
  };
}

/** Digits of an exact expression: a rational is exact (a repeating one keeps its repeat), anything else is worked out to `digits` significant digits and rounded once. */
export function exprToDec(e: X.Expr, digits: number): Dec {
  const s = X.simplify(e);
  if (s.k === 'num') return ratToDec(s.q.n, s.q.d);
  const saved = X.CTX.angle;
  X.CTX.angle = 'rad';
  try {
    const v = approxC(s, Math.max(1, digits));
    if (v.im.n !== 0n) throw new DecError('The result is not a real number.');
    const r = parseDec(qDecimal(v.re, Math.max(1, digits)));
    if (!r.ok) throw new DecError(r.error);
    return r.dec;
  } finally { X.CTX.angle = saved; }
}

/** The ExactFn of an expression: the CAS first, the exact-decimal evaluator for whatever the CAS cannot hold. */
export function casExactOf(sym: CasFn, dec: ExactFn, P: number = DEFAULT_PRECISION): ExactFn {
  return (v) => {
    let e: X.Expr;
    try { e = sym(v); } catch (err) {
      if (err instanceof AlgebraError) {
        if (err.code === 'unsupported' || err.code === 'limit') return dec(v);
        throw new DecError(err.message);
      }
      throw err;
    }
    try { return exprToDec(e, P); } catch (err) {
      if (err instanceof AlgebraError) {
        // “has no numerical value” and the like: the exact-decimal evaluator knows the answer or names the problem.
        if (err.code === 'undefined') throw new DecError(err.message);
        return dec(v);
      }
      throw err;
    }
  };
}

// ---- stand-alone entry point ----------------------------------------------------------------------------------------------------

export interface CasResult {
  /** The expression in its exact (symbolic) form: 5, 2*sqrt(2), pi/3 + ln(2). */
  exact: string;
  /** The exponent rule applied but not yet evaluated, when it applies: (2^3)^5 → 2^15. Empty otherwise. */
  merged: string;
  /** Every digit when the value is rational (a repeating one keeps its ellipsis), `digits` significant digits for an irrational, the exact form when variables remain. */
  value: string;
  expr: X.Expr;
}

/** (b^m)^n → b^(m·n) for whole numbers, written out. */
export function mergePowers(text: string): string {
  let s = text, prev = '';
  const rx = /\(\s*(\d+)\s*(?:\^|\*\*)\s*(\d+)\s*\)\s*(?:\^|\*\*)\s*(\d+)/;
  while (s !== prev) { prev = s; s = s.replace(rx, (_m, b: string, m: string, n: string) => `${b}^${BigInt(m) * BigInt(n)}`); }
  return s;
}

/** Evaluate text or a NES row with the CAS. Throws an AlgebraError that names the problem. */
export function casEvaluate(src: string | NesRow, o: { digits?: number } = {}): CasResult {
  const digits = o.digits ?? DEFAULT_PRECISION;
  const saved = X.CTX.angle;
  X.CTX.angle = 'rad';
  try {
    const expr = X.simplify(typeof src === 'string' ? parse(src) : rowToExpr(src));
    const exact = show(expr);
    const m = typeof src === 'string' ? mergePowers(src) : src;
    const merged = typeof m === 'string' && m !== src ? m.replace(/\s+/g, '') : '';
    const value = X.freeSyms(expr).size ? exact : toPlain(exprToDec(expr, digits));
    return { exact, merged, value, expr };
  } finally { X.CTX.angle = saved; }
}
