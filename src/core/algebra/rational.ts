// Exact rational numbers for the NES Algebra Engine: n/d with arbitrary-precision integers (BigInt). No floating point anywhere.
// Invariants of every Q: d > 0, gcd(|n|, d) = 1, zero is 0/1. Division by zero throws an AlgebraError; nothing is ever turned into a double.

export class AlgebraError extends Error {
  /** `unsupported`: the engine does not handle this case (not a wrong input). `undefined`: the mathematics has no answer (÷ 0, 0^0). `unresolved`: a variable has no value, so a numerical answer cannot be given (the expression itself is fine). */
  constructor(message: string, readonly code: 'invalid' | 'unsupported' | 'undefined' | 'limit' | 'unresolved' = 'invalid') { super(message); }
}

export interface Q { readonly n: bigint; readonly d: bigint }

export const babs = (a: bigint): bigint => (a < 0n ? -a : a);
export function bgcd(a: bigint, b: bigint): bigint {
  a = babs(a); b = babs(b);
  while (b !== 0n) { const t = a % b; a = b; b = t; }
  return a;
}
export const blcm = (a: bigint, b: bigint): bigint => (a === 0n || b === 0n ? 0n : babs(a / bgcd(a, b) * b));

/** A normalised rational. Throws on a zero denominator. */
export function q(n: bigint, d: bigint = 1n): Q {
  if (d === 0n) throw new AlgebraError('Division by zero.', 'undefined');
  if (d < 0n) { n = -n; d = -d; }
  if (n === 0n) return ZERO;
  const g = bgcd(n, d);
  return g === 1n ? { n, d } : { n: n / g, d: d / g };
}
export const ZERO: Q = { n: 0n, d: 1n };
export const ONE: Q = { n: 1n, d: 1n };
export const MINUS_ONE: Q = { n: -1n, d: 1n };
export const HALF_Q: Q = { n: 1n, d: 2n };
export const qi = (n: number | bigint): Q => q(BigInt(n));

export const add = (a: Q, b: Q): Q => (a.d === b.d ? q(a.n + b.n, a.d) : q(a.n * b.d + b.n * a.d, a.d * b.d));
export const sub = (a: Q, b: Q): Q => add(a, neg(b));
export const mul = (a: Q, b: Q): Q => q(a.n * b.n, a.d * b.d);
export const neg = (a: Q): Q => (a.n === 0n ? ZERO : { n: -a.n, d: a.d });
export function inv(a: Q): Q { if (a.n === 0n) throw new AlgebraError('Division by zero.', 'undefined'); return q(a.d, a.n); }
export const div = (a: Q, b: Q): Q => mul(a, inv(b));
export const cmp = (a: Q, b: Q): number => { const x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0; };
export const sign = (a: Q): number => (a.n < 0n ? -1 : a.n > 0n ? 1 : 0);
export const eq = (a: Q, b: Q): boolean => a.n === b.n && a.d === b.d;
export const isZero = (a: Q): boolean => a.n === 0n;
export const isOne = (a: Q): boolean => a.n === 1n && a.d === 1n;
export const isInt = (a: Q): boolean => a.d === 1n;
export const absQ = (a: Q): Q => (a.n < 0n ? neg(a) : a);
export const minQ = (a: Q, b: Q): Q => (cmp(a, b) <= 0 ? a : b);
export const maxQ = (a: Q, b: Q): Q => (cmp(a, b) >= 0 ? a : b);

/** Bits a result may have before the engine refuses to build it (keeps a typo such as 10^10^10 from freezing the page). */
export const MAX_BITS = 4_000_000;
const bitlen = (a: bigint): number => babs(a).toString(16).length * 4;

/** a^k for a whole number k (negative k inverts). */
export function powInt(a: Q, k: bigint): Q {
  if (k === 0n) {
    if (a.n === 0n) throw new AlgebraError('0^0 is undefined.', 'undefined');
    return ONE;
  }
  if (k < 0n) return powInt(inv(a), -k);
  if (a.n === 0n) return ZERO;
  if (babs(a.n) === 1n && a.d === 1n) return a.n === 1n || k % 2n === 0n ? ONE : MINUS_ONE;
  if (BigInt(Math.max(bitlen(a.n), bitlen(a.d))) * k > BigInt(MAX_BITS)) throw new AlgebraError('That power is too large to work out exactly.', 'limit');
  return { n: a.n ** k, d: a.d ** k }; // already in lowest terms
}

/** Floor, ceiling, truncation and rounding (half away from zero) of a rational, as a whole number. */
export function floorQ(a: Q): bigint { const t = a.n / a.d; return a.n < 0n && t * a.d !== a.n ? t - 1n : t; }
export const ceilQ = (a: Q): bigint => -floorQ(neg(a));
export const truncQ = (a: Q): bigint => a.n / a.d;
export function roundQ(a: Q): bigint { const h = add(absQ(a), q(1n, 2n)); const r = floorQ(h); return a.n < 0n ? -r : r; }

/** Integer square root (floor). */
export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new AlgebraError('Square root of a negative integer.', 'invalid');
  if (n < 2n) return n;
  // Newton from a power of two that is certainly above the root: the iterates decrease monotonically to the floor.
  let x = 1n << BigInt((bitlen(n) >> 1) + 1);
  for (;;) { const y = (x + n / x) >> 1n; if (y >= x) break; x = y; }
  return x;
}
/** Floor of the k-th root of n ≥ 0. */
export function iroot(n: bigint, k: number): bigint {
  if (k === 1) return n;
  if (k === 2) return isqrt(n);
  if (n < 2n) return n;
  const K = BigInt(k);
  let x = 1n << BigInt(Math.ceil(bitlen(n) / k) + 1);
  for (;;) { const y = ((K - 1n) * x + n / x ** (K - 1n)) / K; if (y >= x) break; x = y; }
  while (x ** K > n) x -= 1n;
  while ((x + 1n) ** K <= n) x += 1n;
  return x;
}

/**
 * Read a number exactly: 12, −3.75, .5, 6.022e23, 2.5E-3, 1_000. Never goes through a double: 0.1 is 1/10.
 * Returns null for text that is not a number.
 */
export function parseQ(text: string): Q | null {
  const t = text.trim().replace(/\u2212/g, '-').replace(/(?<=\d)_(?=\d)/g, '');
  const m = /^([+-])?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t);
  if (!m || (!m[2] && !m[3])) return null;
  const int = m[2] ?? '', frac = m[3] ?? '';
  const exp = m[4] ? Number(m[4]) : 0;
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 100000) return null;
  let n = BigInt((int + frac) || '0');
  let d = 10n ** BigInt(frac.length);
  if (exp > 0) n *= 10n ** BigInt(exp); else if (exp < 0) d *= 10n ** BigInt(-exp);
  return q(m[1] === '-' ? -n : n, d);
}

export const qText = (a: Q): string => (a.d === 1n ? a.n.toString() : `${a.n}/${a.d}`);

/** The decimal exponent of |a| (10^e ≤ |a| < 10^(e+1)); a must not be zero. */
export function decExp(a: Q): number {
  const x = absQ(a);
  let e = x.n.toString().length - x.d.toString().length;
  if (cmp(x, e >= 0 ? q(10n ** BigInt(e)) : q(1n, 10n ** BigInt(-e))) < 0) e -= 1;
  return e;
}
/**
 * A decimal for display: plain while the exponent is between −6 and `digits`, otherwise mantissa and exponent (1.9287 × 10⁻²²).
 * `m` carries the sign; `e` is null for plain notation.
 */
export function qSci(a: Q, digits: number): { m: string; e: number | null } {
  if (a.n === 0n) return { m: '0', e: null };
  const e = decExp(a);
  if (e >= -6 && e < Math.max(digits, 21)) return { m: qDecimal(a, digits), e: null };
  let m = qDecimal(mul(a, e >= 0 ? q(1n, 10n ** BigInt(e)) : q(10n ** BigInt(-e))), digits);
  let ex = e;
  if (/^-?10(\.|$)/.test(m)) { m = m.replace(/^(-?)10/, '$11'); ex += 1; } // rounding carried into a new digit
  return { m, e: ex };
}
export const sciText = (a: Q, digits: number): string => { const s = qSci(a, digits); return s.e === null ? s.m : `${s.m}e${s.e}`; };

/**
 * The decimal digits of a rational, rounded half away from zero. `places` digits after the point (fixed), or, with `significant`,
 * that many significant digits. Exact rationals with a terminating expansion that fits are written in full without trailing zeros.
 */
export function qDecimal(a: Q, digits: number, significant = true): string {
  if (a.n === 0n) return '0';
  const negative = a.n < 0n;
  const x = absQ(a);
  let places = digits;
  if (significant) {
    // position of the leading digit: 10^e ≤ x < 10^(e+1)
    let e = x.n.toString().length - x.d.toString().length;
    if (cmp(x, e >= 0 ? q(10n ** BigInt(e)) : q(1n, 10n ** BigInt(-e))) < 0) e -= 1;
    places = digits - 1 - e;
  }
  const scale = 10n ** BigInt(Math.max(0, places));
  let scaled: bigint;
  if (places >= 0) scaled = roundQ(mul(x, q(scale)));
  else { const unit = 10n ** BigInt(-places); scaled = roundQ(div(x, q(unit))) * unit; }
  let s = scaled.toString();
  if (places > 0) {
    s = s.padStart(places + 1, '0');
    s = `${s.slice(0, s.length - places)}.${s.slice(s.length - places)}`.replace(/\.?0+$/, '');
  }
  return (negative && s !== '0' ? '-' : '') + s;
}
