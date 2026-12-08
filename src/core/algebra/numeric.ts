// Numerical approximation of exact values to any number of digits: BigInt fixed point (never a JavaScript double), real and complex.
// Used only when a numerical result is asked for (Convert to decimal, the Numerical solving mode) and to decide signs of exact constants.

import * as R from './rational';
import { AlgebraError, type Q } from './rational';
import * as X from './expr';
import type { Expr } from './expr';

interface C { re: bigint; im: bigint }
interface Ctx { S: bigint; W: number }

const div0 = () => new AlgebraError('Division by zero.', 'undefined');
const mulF = (c: Ctx, a: bigint, b: bigint) => (a * b) / c.S;
const divF = (c: Ctx, a: bigint, b: bigint) => { if (b === 0n) throw div0(); return (a * c.S) / b; };
const sqrtF = (c: Ctx, a: bigint) => { if (a < 0n) throw new AlgebraError('Square root of a negative number.', 'undefined'); return R.isqrt(a * c.S); };
const absB = R.babs;

const piCache = new Map<number, bigint>();
/** atan(1/n) in fixed point (series). */
function atanInv(c: Ctx, n: bigint): bigint {
  let term = c.S / n, sum = term, k = 1n, sgn = -1n;
  const n2 = n * n;
  while (term !== 0n) { term /= n2; k += 2n; sum += sgn * (term / k); sgn = -sgn; }
  return sum;
}
function piF(c: Ctx): bigint {
  const hit = piCache.get(c.W);
  if (hit !== undefined) return hit;
  const v = 16n * atanInv(c, 5n) - 4n * atanInv(c, 239n); // Machin
  piCache.set(c.W, v);
  return v;
}
function expF(c: Ctx, x: bigint): bigint {
  if (x < 0n) return divF(c, c.S, expF(c, -x));
  let k = 0;
  const small = c.S / 1000n;
  while (x > small) { x /= 2n; k++; }
  let term = c.S, sum = c.S, n = 1n;
  while (term !== 0n) { term = mulF(c, term, x) / n; sum += term; n++; }
  for (let i = 0; i < k; i++) sum = mulF(c, sum, sum);
  return sum;
}
function lnF(c: Ctx, x: bigint): bigint {
  if (x <= 0n) throw new AlgebraError('The logarithm needs a number above zero.', 'undefined');
  let k = 0;
  const tol = c.S / 1000n;
  while (absB(x - c.S) > tol) { x = sqrtF(c, x); k++; if (k > 4000) break; }
  // ln x = 2 atanh((x − 1)/(x + 1))
  const y = divF(c, x - c.S, x + c.S), y2 = mulF(c, y, y);
  let term = y, sum = y, n = 1n;
  while (term !== 0n) { term = mulF(c, term, y2); n += 2n; sum += term / n; }
  return 2n * sum * (1n << BigInt(k));
}
function sinCosF(c: Ctx, x: bigint): [bigint, bigint] {
  const twoPi = 2n * piF(c);
  // reduce to [−π, π]
  const k = (x * 2n + twoPi) / (2n * twoPi);
  x -= k * twoPi;
  let h = 0;
  const small = c.S / 100n;
  while (absB(x) > small) { x /= 2n; h++; }
  const x2 = mulF(c, x, x);
  let s = x, t = x, n = 1n;
  while (t !== 0n) { t = -mulF(c, t, x2) / ((n + 1n) * (n + 2n)); s += t; n += 2n; }
  let co = c.S; t = c.S; n = 0n;
  while (t !== 0n) { t = -mulF(c, t, x2) / ((n + 1n) * (n + 2n)); co += t; n += 2n; }
  for (let i = 0; i < h; i++) { const s2 = 2n * mulF(c, s, co); co = 2n * mulF(c, co, co) - c.S; s = s2; }
  return [s, co];
}
function atanF(c: Ctx, x: bigint): bigint {
  if (x < 0n) return -atanF(c, -x);
  if (x > c.S) return piF(c) / 2n - atanF(c, divF(c, c.S, x));
  let k = 0;
  const small = c.S / 100n;
  while (x > small) { x = divF(c, x, c.S + sqrtF(c, c.S + mulF(c, x, x))); k++; }
  const x2 = mulF(c, x, x);
  let t = x, s = x, n = 1n, sg = -1n;
  while (t !== 0n) { t = mulF(c, t, x2); n += 2n; s += sg * (t / n); sg = -sg; }
  return s * (1n << BigInt(k));
}
function atan2F(c: Ctx, y: bigint, x: bigint): bigint {
  if (x === 0n) { if (y === 0n) return 0n; return y > 0n ? piF(c) / 2n : -piF(c) / 2n; }
  const a = atanF(c, divF(c, y, x));
  if (x > 0n) return a;
  return y >= 0n ? a + piF(c) : a - piF(c);
}

const re = (v: bigint): C => ({ re: v, im: 0n });
function cMul(c: Ctx, a: C, b: C): C { return { re: mulF(c, a.re, b.re) - mulF(c, a.im, b.im), im: mulF(c, a.re, b.im) + mulF(c, a.im, b.re) }; }
function cDiv(c: Ctx, a: C, b: C): C {
  const d = mulF(c, b.re, b.re) + mulF(c, b.im, b.im);
  if (d === 0n) throw div0();
  return { re: divF(c, mulF(c, a.re, b.re) + mulF(c, a.im, b.im), d), im: divF(c, mulF(c, a.im, b.re) - mulF(c, a.re, b.im), d) };
}
const cAbs = (c: Ctx, a: C) => sqrtF(c, mulF(c, a.re, a.re) + mulF(c, a.im, a.im));
function cExp(c: Ctx, a: C): C { const m = expF(c, a.re); if (a.im === 0n) return re(m); const [s, co] = sinCosF(c, a.im); return { re: mulF(c, m, co), im: mulF(c, m, s) }; }
function cLn(c: Ctx, a: C): C { if (a.im === 0n && a.re > 0n) return re(lnF(c, a.re)); const m = cAbs(c, a); if (m === 0n) throw new AlgebraError('ln(0) is undefined.', 'undefined'); return { re: lnF(c, m), im: atan2F(c, a.im, a.re) }; }
function cSqrt(c: Ctx, a: C): C {
  if (a.im === 0n) return a.re >= 0n ? re(sqrtF(c, a.re)) : { re: 0n, im: sqrtF(c, -a.re) };
  const m = cAbs(c, a);
  const r = sqrtF(c, (m + a.re) / 2n), i = sqrtF(c, (m - a.re) / 2n);
  return { re: r, im: a.im < 0n ? -i : i };
}
function cPowInt(c: Ctx, a: C, n: bigint): C {
  if (n < 0n) return cDiv(c, re(c.S), cPowInt(c, a, -n));
  let r = re(c.S), b = a;
  while (n > 0n) { if (n & 1n) r = cMul(c, r, b); b = cMul(c, b, b); n >>= 1n; }
  return r;
}
function cSinCos(c: Ctx, a: C): [C, C] {
  const [s, co] = sinCosF(c, a.re);
  if (a.im === 0n) return [re(s), re(co)];
  const ep = expF(c, a.im), em = divF(c, c.S, ep);
  const ch = (ep + em) / 2n, sh = (ep - em) / 2n;
  return [{ re: mulF(c, s, ch), im: mulF(c, co, sh) }, { re: mulF(c, co, ch), im: -mulF(c, s, sh) }];
}
const realOnly = (a: C, what: string) => { if (a.im !== 0n) throw new AlgebraError(`${what} is only worked out for real numbers.`, 'unsupported'); return a.re; };

function ev(c: Ctx, e: Expr): C {
  switch (e.k) {
    case 'num': return re((e.q.n * c.S) / e.q.d);
    case 'const': return e.n === 'pi' ? re(piF(c)) : e.n === 'e' ? re(expF(c, c.S)) : { re: 0n, im: c.S };
    case 'sym': throw new AlgebraError(`“${e.n}” has no value, so the expression has no number.`, 'invalid');
    case 'add': return e.t.reduce<C>((s, t) => { const v = ev(c, t); return { re: s.re + v.re, im: s.im + v.im }; }, re(0n));
    case 'mul': return e.f.reduce<C>((s, f) => cMul(c, s, ev(c, f)), re(c.S));
    case 'pow': {
      if (e.e.k === 'num' && R.isInt(e.e.q)) return cPowInt(c, ev(c, e.b), e.e.q.n);
      const b = ev(c, e.b);
      if (e.e.k === 'num' && R.eq(e.e.q, R.HALF_Q)) return cSqrt(c, b);
      if (e.e.k === 'num' && b.im === 0n && b.re < 0n && e.e.q.d % 2n === 1n) {
        // real odd root of a negative number (the convention of the exact engine: ∛−8 = −2)
        const m = cExp(c, cMul(c, ev(c, X.num(R.q(e.e.q.n, e.e.q.d))), re(lnF(c, -b.re))));
        return e.e.q.n % 2n === 0n ? m : { re: -m.re, im: -m.im };
      }
      if (b.re === 0n && b.im === 0n) { const ex = ev(c, e.e); if (ex.re > 0n) return re(0n); throw div0(); }
      return cExp(c, cMul(c, ev(c, e.e), cLn(c, b)));
    }
    case 'fn': {
      const args = e.a.map((a) => ev(c, a));
      const a = args[0]!;
      const toRad = (v: C): C => (X.CTX.angle === 'deg' ? { re: divF(c, v.re * piF(c), 180n * c.S), im: divF(c, v.im * piF(c), 180n * c.S) } : v);
      const fromRad = (v: bigint): bigint => (X.CTX.angle === 'deg' ? divF(c, v * 180n, piF(c)) : v);
      switch (e.f) {
        case 'sin': return cSinCos(c, toRad(a))[0];
        case 'cos': return cSinCos(c, toRad(a))[1];
        case 'tan': { const [s, co] = cSinCos(c, toRad(a)); return cDiv(c, s, co); }
        case 'sec': return cDiv(c, re(c.S), cSinCos(c, toRad(a))[1]);
        case 'csc': return cDiv(c, re(c.S), cSinCos(c, toRad(a))[0]);
        case 'cot': { const [s, co] = cSinCos(c, toRad(a)); return cDiv(c, co, s); }
        case 'ln': return cLn(c, a);
        case 'exp': return cExp(c, a);
        case 'abs': return re(cAbs(c, a));
        case 'atan': return re(fromRad(atanF(c, realOnly(a, 'atan'))));
        case 'asin': { const x = realOnly(a, 'asin'); if (absB(x) > c.S) throw new AlgebraError('asin needs a number from −1 to 1.', 'undefined'); return re(fromRad(atan2F(c, x, sqrtF(c, c.S - mulF(c, x, x))))); }
        case 'acos': { const x = realOnly(a, 'acos'); if (absB(x) > c.S) throw new AlgebraError('acos needs a number from −1 to 1.', 'undefined'); return re(fromRad(piF(c) / 2n - atan2F(c, x, sqrtF(c, c.S - mulF(c, x, x))))); }
        case 'sinh': { const p = cExp(c, a), m = cExp(c, { re: -a.re, im: -a.im }); return { re: (p.re - m.re) / 2n, im: (p.im - m.im) / 2n }; }
        case 'cosh': { const p = cExp(c, a), m = cExp(c, { re: -a.re, im: -a.im }); return { re: (p.re + m.re) / 2n, im: (p.im + m.im) / 2n }; }
        case 'tanh': { const p = cExp(c, a), m = cExp(c, { re: -a.re, im: -a.im }); return cDiv(c, { re: p.re - m.re, im: p.im - m.im }, { re: p.re + m.re, im: p.im + m.im }); }
        case 're': return re(a.re);
        case 'im': return re(a.im);
        case 'conj': return { re: a.re, im: -a.im };
        case 'arg': return re(fromRad(atan2F(c, a.im, a.re)));
        case 'floor': case 'ceil': case 'round': case 'trunc': case 'sign': {
          const x = realOnly(a, e.f);
          const qv = R.q(x, c.S);
          const v = e.f === 'floor' ? R.floorQ(qv) : e.f === 'ceil' ? R.ceilQ(qv) : e.f === 'round' ? R.roundQ(qv) : e.f === 'trunc' ? R.truncQ(qv) : BigInt(R.sign(qv));
          return re(v * c.S);
        }
        case 'fact': { const x = realOnly(a, 'fact'); if (x % c.S !== 0n || x < 0n) throw new AlgebraError('The factorial needs a whole number, zero or more.', 'undefined'); const n = x / c.S; if (n > 5000n) throw new AlgebraError('That factorial is too large.', 'limit'); let r = 1n; for (let i = 2n; i <= n; i++) r *= i; return re(r * c.S); }
      }
      throw new AlgebraError(`${e.f}() has no numerical value here.`, 'unsupported');
    }
    case 'inf': throw new AlgebraError('∞ is not a number.', 'invalid');
    default: throw new AlgebraError('Only expressions have a numerical value (not equations or lists).', 'invalid');
  }
}

/** The value of a constant expression as two rationals (real and imaginary part), accurate to about `digits` significant digits. */
export function approxC(e: Expr, digits: number): { re: Q; im: Q } {
  if (digits < 1 || digits > 2000) throw new AlgebraError('The precision has to be between 1 and 2000 digits.', 'invalid');
  let extra = 0;
  for (let round = 0; round < 4; round++) {
    const W = digits + 25 + extra;
    const c: Ctx = { S: 10n ** BigInt(W), W };
    const v = ev(c, e);
    const big = absB(v.re) > absB(v.im) ? absB(v.re) : absB(v.im);
    // a small result has few significant digits at this scale: rerun with as many more as it is small
    const lead = big === 0n ? 0 : big.toString().length;
    if (big === 0n && round < 3) { extra += 80 * (round + 1); continue; }
    if (big !== 0n && lead < digits + 10 && round < 3) { extra += digits + 10 - lead + 5; continue; }
    const clean = (x: bigint): Q => (big === 0n || absB(x) * 10n ** BigInt(digits + 8) < big ? R.ZERO : R.q(x, c.S));
    return { re: clean(v.re), im: clean(v.im) };
  }
  return { re: R.ZERO, im: R.ZERO };
}
/** The real value of a real constant expression, or null when it has an imaginary part. */
export function approxReal(e: Expr, digits: number): Q | null {
  try {
    const v = approxC(e, digits);
    return R.isZero(v.im) ? v.re : null;
  } catch { return null; }
}
/** “1.4142135623730950488” or “0.5 + 0.8660254037844386468*i”. */
export function decimalText(v: { re: Q; im: Q }, digits: number): string {
  const r = R.qDecimal(v.re, digits), i = R.qDecimal(R.absQ(v.im), digits);
  if (R.isZero(v.im)) return r;
  const im = i === '1' ? 'i' : `${i}*i`;
  if (R.isZero(v.re)) return (v.im.n < 0n ? '-' : '') + im;
  return `${r} ${v.im.n < 0n ? '-' : '+'} ${im}`;
}
/** The decimal approximation as an expression (rational numbers of the rounded digits), for NES output. */
export function decimalExpr(v: { re: Q; im: Q }, digits: number): Expr {
  const r = R.parseQ(R.qDecimal(v.re, digits))!, i = R.parseQ(R.qDecimal(v.im, digits))!;
  return X.simpAdd([X.num(r), X.simpMul([X.num(i), X.I])]);
}

/** Complex roots of a polynomial with rational coefficients (Durand–Kerner), to about `digits` digits. */
export function complexRoots(p: Q[], digits: number): { re: Q; im: Q }[] {
  const n = p.length - 1;
  if (n < 1) return [];
  const W = digits + 20;
  const c: Ctx = { S: 10n ** BigInt(W), W };
  const lead = p[n]!;
  const co: C[] = p.map((x) => re((R.div(x, lead).n * c.S) / R.div(x, lead).d));
  const evalP = (z: C): C => { let r = re(0n); for (let i = n; i >= 0; i--) r = { re: cMul(c, r, z).re + co[i]!.re, im: cMul(c, r, z).im + co[i]!.im }; return r; };
  const seed: C = { re: (4n * c.S) / 10n, im: (9n * c.S) / 10n };
  let z: C[] = Array.from({ length: n }, (_, k) => cPowInt(c, seed, BigInt(k)));
  const tol = 10n ** BigInt(Math.max(1, 20 - 2));
  for (let it = 0; it < 2000; it++) {
    let moved = 0n;
    const next = z.map((zi, i) => {
      let den: C = re(c.S);
      z.forEach((zj, j) => { if (j !== i) den = cMul(c, den, { re: zi.re - zj.re, im: zi.im - zj.im }); });
      if (den.re === 0n && den.im === 0n) den = re(1n);
      const step = cDiv(c, evalP(zi), den);
      moved = absB(step.re) + absB(step.im) > moved ? absB(step.re) + absB(step.im) : moved;
      return { re: zi.re - step.re, im: zi.im - step.im };
    });
    z = next;
    if (moved < tol) break;
  }
  const tiny = 10n ** BigInt(W - digits - 5 > 0 ? 5 : 1);
  return z.map((v) => ({ re: R.q(absB(v.re) < tiny ? 0n : v.re, c.S), im: R.q(absB(v.im) < tiny ? 0n : v.im, c.S) }))
    .sort((a, b) => R.cmp(a.re, b.re) || R.cmp(a.im, b.im));
}

X.HOOKS.realValue = approxReal;
