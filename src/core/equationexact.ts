// The Equation node's y(x) in exact decimals. No engine, no UI.
//
// The plot of an Equation is sampled in floating point (a screen has no use for more). Its y(x) output is a number other modules calculate
// with, so it is worked out here on exact decimals, with the same rules as the Math node: + − × ÷ mod, whole powers, floor/ceil/round, min/max
// and the like are exact; the functions that never end (sqrt, sin, exp, ln, atan …) are worked out to the Precision (50 significant digits
// unless told otherwise) and rounded once, correctly. A calculation with no answer (÷ 0, √ of a negative) throws a DecError.

import { approxDec, canon, parseDec, roundSignificant, type Dec } from './decimal';
import * as D from './decmath';
import { DecError } from './decmath';
import { boundPeriod } from './exactqty';
import type { Algebra } from './equation';

export interface ExactVars { x: Dec; t: Dec; /** every other variable by name; a name missing here is unresolved */ env?: Record<string, Dec> }
export type ExactFn = (v: ExactVars) => Dec;

const dec = (s: string): Dec => { const r = parseDec(s); if (!r.ok) throw new DecError(r.error); return r.dec; };
const HALF = dec('0.5'), TWO = dec('2'), FOUR = dec('4');
const fromBig = (v: bigint, places: number): Dec => dec(`${v}e-${places}`);

export function exactAlgebra(P: number = D.DEFAULT_PRECISION): Algebra<ExactFn> {
  const W = P + 25;
  /** Round once to P significant digits (a repeating number is worked out far enough first). */
  const rnd = (d: Dec): Dec => canon(roundSignificant(approxDec(d, P + 12), P));
  const rw = (d: Dec): Dec => canon(roundSignificant(approxDec(d, W + 12), W));
  const fin = (d: Dec): Dec => boundPeriod(canon(d), P);
  const PI = (): Dec => D.pi(W + 6);
  const HALF_PI = (): Dec => D.div(PI(), TWO);
  const floorOf = D.floor;
  const frac = (a: Dec): Dec => D.sub(a, floorOf(a));

  /** atan to W digits for any x. */
  function atan(x: Dec): Dec {
    if (D.isZero(x)) return D.ZERO;
    const negative = x.neg;
    let a = D.abs(x), flip = false;
    if (D.cmp(a, D.ONE) > 0) { a = rw(D.div(D.ONE, a)); flip = true; }
    // atan a = 2 atan(a / (1 + √(1 + a²))): halve the angle until the series converges fast.
    let doubled = 0;
    const small = dec('0.05');
    while (D.cmp(a, small) > 0) { a = rw(D.div(a, D.add(D.ONE, D.sqrt(D.add(D.ONE, D.mul(a, a)), W + 5)))); doubled++; }
    // Series in fixed point: a − a³/3 + a⁵/5 − …
    const S = 10n ** BigInt(W + 5);
    const fixed = BigInt(toIntText(D.floor(D.mul(a, { neg: false, digits: '1', scale: -(W + 5) }))));
    const a2 = (fixed * fixed) / S;
    let term = fixed, sum = fixed, n = 1n, sign = -1n;
    while (term !== 0n) { term = (term * a2) / S; n += 2n; sum += sign * (term / n); sign = -sign; }
    let r = fromBig(sum * (1n << BigInt(doubled)), W + 5);
    if (flip) r = D.sub(HALF_PI(), r);
    return negative ? D.neg(r) : r;
  }
  const toIntText = (d: Dec): string => { const c = canon(d); return c.digits + '0'.repeat(Math.max(0, -c.scale)); };

  function atan2(y: Dec, x: Dec): Dec {
    if (D.isZero(x)) return D.isZero(y) ? D.ZERO : y.neg ? D.neg(HALF_PI()) : HALF_PI();
    const a = atan(rw(D.div(y, x)));
    if (!x.neg) return a;
    return y.neg ? D.sub(a, PI()) : D.add(a, PI());
  }
  const need = (cond: boolean, msg: string) => { if (!cond) throw new DecError(msg); };

  const FN: Record<string, (a: Dec[]) => Dec> = {
    abs: ([a]) => D.abs(a),
    sqrt: ([a]) => D.sqrt(a, P),
    square: ([a]) => D.mul(a, a),
    sin: ([a]) => D.sin(a, P),
    cos: ([a]) => D.cos(a, P),
    tanh: ([a]) => D.tanh(a, P),
    exp: ([a]) => D.exp(a, P),
    log: ([a]) => { need(!a.neg && !D.isZero(a), 'The logarithm needs a number above zero.'); return D.ln(a, P); },
    ln: ([a]) => FN.log([a]),
    floor: ([a]) => D.floor(a), round: ([a]) => D.round(a), ceil: ([a]) => D.ceil(a), trunc: ([a]) => D.trunc(a),
    min: (a) => a.reduce((p, q) => D.min(p, q)), max: (a) => a.reduce((p, q) => D.max(p, q)),
    pow: ([a, b]) => D.pow(a, b, P),
    mod: ([a, b]) => D.mod(a, b),
    tan: ([a]) => { const c = D.cos(a, P + 10); return rnd(D.div(D.sin(a, P + 10), c)); },
    asin: ([a]) => { need(D.cmp(D.abs(a), D.ONE) <= 0, 'asin needs a number from −1 to 1.'); return rnd(atan2(a, D.sqrt(D.sub(D.ONE, D.mul(a, a)), W))); },
    acos: ([a]) => { need(D.cmp(D.abs(a), D.ONE) <= 0, 'acos needs a number from −1 to 1.'); return rnd(D.sub(HALF_PI(), atan2(a, D.sqrt(D.sub(D.ONE, D.mul(a, a)), W)))); },
    atan: ([a]) => rnd(atan(a)),
    atan2: ([y, x]) => rnd(atan2(y, x)),
    sinh: ([a]) => { const e = D.exp(a, W), f = D.exp(D.neg(a), W); return rnd(D.div(D.sub(e, f), TWO)); },
    cosh: ([a]) => { const e = D.exp(a, W), f = D.exp(D.neg(a), W); return rnd(D.div(D.add(e, f), TWO)); },
    log10: ([a]) => { need(!a.neg && !D.isZero(a), 'The logarithm needs a number above zero.'); return rnd(D.div(D.ln(a, W), D.ln(dec('10'), W))); },
    log2: ([a]) => { need(!a.neg && !D.isZero(a), 'The logarithm needs a number above zero.'); return rnd(D.div(D.ln(a, W), D.ln(TWO, W))); },
    cbrt: ([a]) => { if (D.isZero(a)) return D.ZERO; const r = D.pow(D.abs(a), D.div(D.ONE, dec('3')), P); return a.neg ? D.neg(r) : r; },
    sign: ([a]) => (D.isZero(a) ? D.ZERO : a.neg ? dec('-1') : D.ONE),
    fract: ([a]) => frac(a),
    hypot: (a) => D.sqrt(a.reduce((p, q) => D.add(p, D.mul(q, q)), D.ZERO), P),
    clamp: ([a, lo, hi]) => D.min(D.max(a, lo), hi),
    step: ([edge, a]) => (D.cmp(a, edge) >= 0 ? D.ONE : D.ZERO),
    saw: ([a]) => D.sub(D.mul(TWO, frac(a)), D.ONE),
    tri: ([a]) => D.sub(D.ONE, D.mul(FOUR, D.abs(D.sub(frac(a), HALF)))),
    sqr: ([a]) => (D.cmp(frac(a), HALF) < 0 ? D.ONE : dec('-1')),
    // n! on every digit: a whole number, zero or more (a BigInt product, so there is no rounding at all).
    fact: ([a]) => {
      const c = canon(a);
      need(!c.neg || D.isZero(c), 'The factorial needs a whole number, zero or more.');
      need(c.scale <= 0 && !c.tail, 'The factorial needs a whole number, zero or more.');
      const n = BigInt(toIntText(c));
      need(n <= 30000n, 'That factorial is too large to work out.');
      let r = 1n;
      for (let i = 2n; i <= n; i++) r *= i;
      return D.fromBigInt(r);
    },
  };

  const consts: Record<string, () => Dec> = {
    pi: () => rnd(D.pi(W)),
    e: () => D.exp(D.ONE, P),
    tau: () => rnd(D.mul(D.pi(W), TWO)),
    phi: () => rnd(D.div(D.add(D.ONE, D.sqrt(dec('5'), W)), TWO)),
  };

  return {
    num: (s) => { const d = dec(s); return () => d; },
    x: () => (v) => v.x,
    t: () => (v) => v.t,
    v: (name) => (v) => { const c = v.env?.[name]; if (c === undefined) throw new DecError(`“${name}” has no value yet.`); return c; },
    konst: (name) => { let c: Dec | undefined; return () => (c ??= consts[name]()); },
    neg: (a) => (v) => D.neg(a(v)),
    add: (a, b) => (v) => D.add(a(v), b(v)),
    sub: (a, b) => (v) => D.sub(a(v), b(v)),
    mul: (a, b) => (v) => D.mul(a(v), b(v)),
    div: (a, b) => (v) => D.div(a(v), b(v)),
    mod: (a, b) => (v) => D.mod(a(v), b(v)),
    pow: (a, b) => (v) => D.pow(a(v), b(v), P),
    call: (name, args) => {
      const f = FN[name];
      return (v) => fin(f(args.map((g) => g(v))));
    },
  };
}
