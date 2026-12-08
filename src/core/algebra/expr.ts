// The canonical NES mathematical value: a typed expression tree with exact rational numbers. Rendered text is never the value.
//
//   num    an exact rational (BigInt numerator / denominator)     sym    a variable (x, a, x_1)
//   const  π, e, i (imaginary unit)                                inf    ±∞ (only as an interval end)
//   add    a sum (canonical: flattened, like terms collected)      mul    a product (numeric coefficient first, powers merged)
//   pow    a power                                                 fn     a function (sin, ln, abs …) or an unknown function f(x)
//   deriv  y, y′, y″ … of an unknown function (differential equations; `at` = evaluated at a point: y′(0))
//   rel    =, ≠, <, ≤, >, ≥                                         list   several values      set   a union of real intervals
//
// Subtraction is a sum with a −1 coefficient and division a power with exponent −1, so `simplify` sees one structure for each value.
// Variables are taken to be real (|x²| = x², conj(x) = x); i is the only imaginary quantity.

import * as R from './rational';
import { AlgebraError, type Q } from './rational';

export type RelOp = '=' | '!=' | '<' | '<=' | '>' | '>=';
export interface Interval { lo: Expr | null; hi: Expr | null; loIn: boolean; hiIn: boolean }
export type Expr =
  | { k: 'num'; q: Q }
  | { k: 'sym'; n: string }
  | { k: 'const'; n: 'pi' | 'e' | 'i' }
  | { k: 'inf'; s: 1 | -1 }
  | { k: 'add'; t: Expr[] }
  | { k: 'mul'; f: Expr[] }
  | { k: 'pow'; b: Expr; e: Expr }
  | { k: 'fn'; f: string; a: Expr[] }
  | { k: 'deriv'; f: string; o: number; at?: Expr }
  | { k: 'rel'; op: RelOp; l: Expr; r: Expr }
  | { k: 'list'; v: Expr[] }
  | { k: 'set'; v: string; iv: Interval[] };

// ---- context ------------------------------------------------------------------------------------------------------------------
/** Angle unit for trigonometric arguments and inverse results ('deg': sin(30) = 1/2, asin(1/2) = 30). Set by the operation runner. */
export const CTX: { angle: 'rad' | 'deg' } = { angle: 'rad' };
/** Hooks filled by other modules of the engine (kept here to avoid import cycles). */
export const HOOKS: { realValue?: (e: Expr, digits: number) => Q | null } = {};

// ---- builders -----------------------------------------------------------------------------------------------------------------
export const num = (x: Q): Expr => ({ k: 'num', q: x });
export const int = (n: number | bigint): Expr => num(R.qi(n));
export const frac = (n: number | bigint, d: number | bigint): Expr => num(R.q(BigInt(n), BigInt(d)));
export const sym = (n: string): Expr => ({ k: 'sym', n });
export const PI: Expr = { k: 'const', n: 'pi' };
export const E: Expr = { k: 'const', n: 'e' };
export const I: Expr = { k: 'const', n: 'i' };
export const ZERO = int(0), ONE = int(1), TWO = int(2), MINUS_ONE = int(-1), HALF = frac(1, 2);
export const fn = (f: string, ...a: Expr[]): Expr => ({ k: 'fn', f, a });
export const rel = (op: RelOp, l: Expr, r: Expr): Expr => ({ k: 'rel', op, l, r });
/** Builders that simplify as they go. */
export const add = (...t: Expr[]): Expr => simpAdd(t);
export const mul = (...f: Expr[]): Expr => simpMul(f);
export const pow = (b: Expr, e: Expr): Expr => simpPow(b, e);
export const neg = (a: Expr): Expr => simpMul([MINUS_ONE, a]);
export const sub = (a: Expr, b: Expr): Expr => simpAdd([a, neg(b)]);
export const div = (a: Expr, b: Expr): Expr => simpMul([a, simpPow(b, MINUS_ONE)]);
export const sqrt = (a: Expr): Expr => simpPow(a, HALF);

export const isNum = (e: Expr): e is { k: 'num'; q: Q } => e.k === 'num';
export const isZero = (e: Expr): boolean => e.k === 'num' && e.q.n === 0n;
export const isOneE = (e: Expr): boolean => e.k === 'num' && R.isOne(e.q);

// ---- canonical key (structural identity) -------------------------------------------------------------------------------------------
const keyCache = new WeakMap<object, string>();
export function key(e: Expr): string {
  const hit = keyCache.get(e);
  if (hit !== undefined) return hit;
  let s = '';
  switch (e.k) {
    case 'num': s = `#${e.q.n}/${e.q.d}`; break;
    case 'sym': s = `s:${e.n}`; break;
    case 'const': s = `c:${e.n}`; break;
    case 'inf': s = e.s > 0 ? '+inf' : '-inf'; break;
    case 'add': s = `+(${e.t.map(key).join(',')})`; break;
    case 'mul': s = `*(${e.f.map(key).join(',')})`; break;
    case 'pow': s = `^(${key(e.b)},${key(e.e)})`; break;
    case 'fn': s = `f:${e.f}(${e.a.map(key).join(',')})`; break;
    case 'deriv': s = `d:${e.f}:${e.o}${e.at ? `@${key(e.at)}` : ''}`; break;
    case 'rel': s = `r:${e.op}(${key(e.l)},${key(e.r)})`; break;
    case 'list': s = `[${e.v.map(key).join(',')}]`; break;
    case 'set': s = `{${e.v}:${e.iv.map((i) => `${i.loIn ? '[' : '('}${i.lo ? key(i.lo) : '-inf'},${i.hi ? key(i.hi) : '+inf'}${i.hiIn ? ']' : ')'}`).join('u')}}`; break;
  }
  keyCache.set(e, s);
  return s;
}
export const same = (a: Expr, b: Expr): boolean => key(a) === key(b);
const byKey = (a: Expr, b: Expr) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);

/** Size guard: expressions beyond this many nodes are refused instead of freezing the page. */
export const MAX_NODES = 60000;
export function size(e: Expr): number {
  switch (e.k) {
    case 'add': return 1 + e.t.reduce((s, x) => s + size(x), 0);
    case 'mul': return 1 + e.f.reduce((s, x) => s + size(x), 0);
    case 'pow': return 1 + size(e.b) + size(e.e);
    case 'fn': return 1 + e.a.reduce((s, x) => s + size(x), 0);
    case 'rel': return 1 + size(e.l) + size(e.r);
    case 'list': return 1 + e.v.reduce((s, x) => s + size(x), 0);
    default: return 1;
  }
}

// ---- simplification ------------------------------------------------------------------------------------------------------------
export function simplify(e: Expr): Expr {
  switch (e.k) {
    case 'num': case 'sym': case 'const': case 'inf': case 'set': return e;
    case 'add': return simpAdd(e.t.map(simplify));
    case 'mul': return simpMul(e.f.map(simplify));
    case 'pow': return simpPow(simplify(e.b), simplify(e.e));
    case 'fn': return simpFn(e.f, e.a.map(simplify));
    case 'deriv': return e.at ? { ...e, at: simplify(e.at) } : e;
    case 'rel': return { k: 'rel', op: e.op, l: simplify(e.l), r: simplify(e.r) };
    case 'list': return { k: 'list', v: e.v.map(simplify) };
  }
}

/** Splits a canonical term into its numeric coefficient and the rest: 3·x² → [3, x²]. */
export function splitCoef(t: Expr): [Q, Expr] {
  if (t.k === 'num') return [t.q, ONE];
  if (t.k === 'mul' && t.f[0]?.k === 'num') {
    const rest = t.f.slice(1);
    return [t.f[0].q, rest.length === 1 ? rest[0]! : { k: 'mul', f: rest }];
  }
  return [R.ONE, t];
}
function scaled(c: Q, rest: Expr): Expr {
  if (R.isOne(c)) return rest;
  if (isOneE(rest)) return num(c);
  return rest.k === 'mul' ? { k: 'mul', f: [num(c), ...rest.f] } : { k: 'mul', f: [num(c), rest] };
}

export function simpAdd(input: Expr[]): Expr {
  const flat: Expr[] = [];
  for (const t of input) { if (t.k === 'add') flat.push(...t.t); else flat.push(t); }
  let c = R.ZERO;
  let inf = 0;
  const terms = new Map<string, { coef: Q; rest: Expr }>();
  for (const t of flat) {
    if (t.k === 'num') { c = R.add(c, t.q); continue; }
    if (t.k === 'inf') { if (inf && inf !== t.s) throw new AlgebraError('∞ − ∞ is undefined.', 'undefined'); inf = t.s; continue; }
    if (t.k === 'rel' || t.k === 'list' || t.k === 'set') throw new AlgebraError('An equation or a list cannot be added to.', 'invalid');
    const [k, rest] = splitCoef(t);
    const id = key(rest);
    const hit = terms.get(id);
    if (hit) hit.coef = R.add(hit.coef, k); else terms.set(id, { coef: k, rest });
  }
  if (inf) return { k: 'inf', s: inf as 1 | -1 };
  const out: Expr[] = [];
  for (const { coef, rest } of terms.values()) if (!R.isZero(coef)) out.push(scaled(coef, rest));
  if (!R.isZero(c)) out.push(num(c));
  if (out.length === 0) return ZERO;
  if (out.length === 1) return out[0]!;
  out.sort(byKey);
  return { k: 'add', t: out };
}

export function simpMul(input: Expr[]): Expr {
  const flat: Expr[] = [];
  for (const f of input) { if (f.k === 'mul') flat.push(...f.f); else flat.push(f); }
  let c = R.ONE;
  let iPow = 0;
  let infSign = 0;
  const bases = new Map<string, { b: Expr; e: Expr[] }>();
  const radicals = new Map<string, { rootOf: bigint; rad: Q }>();
  for (const f of flat) {
    if (f.k === 'num') { c = R.mul(c, f.q); continue; }
    if (f.k === 'const' && f.n === 'i') { iPow++; continue; }
    if (f.k === 'inf') { infSign = infSign ? infSign * f.s : f.s; continue; }
    if (f.k === 'rel' || f.k === 'list' || f.k === 'set') throw new AlgebraError('An equation or a list cannot be multiplied.', 'invalid');
    if (f.k === 'pow' && f.b.k === 'num' && f.e.k === 'num' && f.e.q.n === 1n && f.b.q.d === 1n && f.b.q.n > 0n) {
      // a canonical radical M^(1/k): radicals with the same index multiply under one root (√2·√3 = √6, √2·√2 = 2)
      const id = f.e.q.d.toString();
      const hit = radicals.get(id);
      if (hit) hit.rad = R.mul(hit.rad, f.b.q); else radicals.set(id, { rootOf: f.e.q.d, rad: f.b.q });
      continue;
    }
    const b = f.k === 'pow' ? f.b : f;
    const ex = f.k === 'pow' ? f.e : ONE;
    const id = key(b);
    const hit = bases.get(id);
    if (hit) hit.e.push(ex); else bases.set(id, { b, e: [ex] });
  }
  if (infSign) {
    if (R.isZero(c)) throw new AlgebraError('0 · ∞ is undefined.', 'undefined');
    return { k: 'inf', s: (infSign * R.sign(c)) as 1 | -1 };
  }
  if (R.isZero(c)) return ZERO;
  const out: Expr[] = [];
  const take = (x: Expr) => {
    if (x.k === 'num') c = R.mul(c, x.q);
    else if (x.k === 'mul') for (const y of x.f) { if (y.k === 'num') c = R.mul(c, y.q); else out.push(y); }
    else if (x.k === 'const' && x.n === 'i') iPow++;
    else out.push(x);
  };
  for (const { rootOf, rad } of radicals.values()) take(numPow(rad, R.q(1n, rootOf)));
  for (const { b, e } of bases.values()) {
    const ex = e.length === 1 ? e[0]! : simpAdd(e);
    if (isZero(ex)) continue;
    take(isOneE(ex) ? b : simpPow(b, ex));
  }
  const ip = ((iPow % 4) + 4) % 4;
  if (ip >= 2) c = R.neg(c);
  if (ip % 2 === 1) out.push(I);
  if (R.isZero(c)) return ZERO;
  if (out.length === 0) return num(c);
  out.sort(byKey);
  if (out.length === 1 && R.isOne(c)) return out[0]!;
  return { k: 'mul', f: R.isOne(c) ? out : [num(c), ...out] };
}

const SMALL_PRIMES: bigint[] = (() => {
  const lim = 20000, s = new Uint8Array(lim + 1), out: bigint[] = [];
  for (let i = 2; i <= lim; i++) if (!s[i]) { out.push(BigInt(i)); for (let j = i * i; j <= lim; j += i) s[j] = 1; }
  return out;
})();
export { SMALL_PRIMES };

/** N = outside^k · inside with the k-th powers of the small primes (and a perfect-power remainder) taken out. */
function extractRoot(N: bigint, k: number): [bigint, bigint] {
  const K = BigInt(k);
  let outside = 1n, inside = 1n, rest = N;
  if (N.toString().length > 3000) return [1n, N];
  for (const p of SMALL_PRIMES) {
    if (p * p > rest) break;
    let e = 0n;
    while (rest % p === 0n) { rest /= p; e++; }
    if (e) { outside *= p ** (e / K); inside *= p ** (e % K); }
  }
  if (rest > 1n) { const r = R.iroot(rest, k); if (r ** K === rest) outside *= r; else inside *= rest; }
  return [outside, inside];
}

/** base^exp for rationals: exact when the result is rational, otherwise the canonical radical c · M^(1/k) (M a whole number, k ≥ 2). */
export function numPow(base: Q, ex: Q): Expr {
  if (R.isInt(ex)) return num(R.powInt(base, ex.n));
  if (R.isZero(base)) { if (ex.n > 0n) return ZERO; throw new AlgebraError('Division by zero.', 'undefined'); }
  if (R.isOne(base)) return ONE;
  const p = ex.n, k = ex.d;
  if (base.n < 0n) {
    const absPart = numPow(R.neg(base), ex);
    if (k % 2n === 1n) return p % 2n === 0n ? absPart : simpMul([MINUS_ONE, absPart]); // real odd root
    if (k === 2n) return simpMul([simpPow(I, num(R.q(p))), absPart]); // √(−b) = i√b
    return { k: 'pow', b: num(base), e: num(ex) };
  }
  const whole = R.floorQ(ex);
  const r = p - whole * k; // 0 < r < k
  let coef = R.powInt(base, whole);
  const radicand = R.powInt(base, r);
  if (radicand.d.toString().length * Number(k) > 4000) return { k: 'pow', b: num(base), e: num(ex) };
  const N = radicand.n * radicand.d ** (k - 1n);
  coef = R.div(coef, q1(radicand.d));
  const [outside, inside0] = extractRoot(N, Number(k));
  coef = R.mul(coef, q1(outside));
  let inside = inside0, idx = k;
  if (inside === 1n) return num(coef);
  // a radicand that is itself a perfect power lowers the index: 4^(1/4) = 2^(1/2)
  for (let g = idx; g >= 2n; g--) {
    if (idx % g !== 0n) continue;
    const r2 = R.iroot(inside, Number(g));
    if (r2 ** g === inside) { inside = r2; idx /= g; break; }
  }
  if (idx === 1n) return num(R.mul(coef, q1(inside)));
  const rad: Expr = { k: 'pow', b: num(q1(inside)), e: num(R.q(1n, idx)) };
  return R.isOne(coef) ? rad : { k: 'mul', f: [num(coef), rad] };
}
const q1 = (n: bigint): Q => R.q(n);

export function simpPow(b: Expr, e: Expr): Expr {
  if (e.k === 'num') {
    if (R.isZero(e.q)) { if (isZero(b)) throw new AlgebraError('0^0 is undefined.', 'undefined'); return ONE; }
    if (R.isOne(e.q)) return b;
    if (b.k === 'num') return numPow(b.q, e.q);
    if (b.k === 'const' && b.n === 'i' && R.isInt(e.q)) {
      const r = Number(((e.q.n % 4n) + 4n) % 4n);
      return [ONE, I, MINUS_ONE, { k: 'mul', f: [MINUS_ONE, I] } as Expr][r]!;
    }
    if (b.k === 'pow' && R.isInt(e.q)) return simpPow(b.b, simpMul([b.e, e]));
    if (b.k === 'pow' && b.e.k === 'num' && R.isInt(b.e.q) && b.e.q.n % 2n === 1n) return simpPow(b.b, simpMul([b.e, e])); // (x³)^(1/3) = x for odd powers
    if (b.k === 'mul' && R.isInt(e.q)) return simpMul(b.f.map((f) => simpPow(f, e)));
    if (b.k === 'mul' && b.f[0]?.k === 'num' && b.f[0].q.n > 0n) {
      const [c, rest] = splitCoef(b);
      return simpMul([numPow(c, e.q), simpPow(rest, e)]);
    }
    if (b.k === 'inf') { if (e.q.n > 0n) return b.s > 0 || !R.isInt(e.q) ? { k: 'inf', s: 1 } : { k: 'inf', s: (e.q.n % 2n === 0n ? 1 : -1) as 1 | -1 }; return ZERO; }
  }
  if (b.k === 'const' && b.n === 'e' && e.k === 'fn' && (e.f === 'ln') && e.a.length === 1) return e.a[0]!;
  if (b.k === 'const' && b.n === 'e' && e.k === 'mul') {
    // e^(k·ln a) = a^k
    const lnF = e.f.find((x) => x.k === 'fn' && x.f === 'ln');
    if (lnF && lnF.k === 'fn') { const rest = e.f.filter((x) => x !== lnF); return simpPow(lnF.a[0]!, simpMul(rest)); }
  }
  if (b.k === 'num' && R.isOne(b.q)) return ONE;
  if (b.k === 'num' && R.isZero(b.q) && e.k === 'num') { if (e.q.n > 0n) return ZERO; throw new AlgebraError('Division by zero.', 'undefined'); }
  if (b.k === 'rel' || b.k === 'list') throw new AlgebraError('An equation or a list cannot be raised to a power.', 'invalid');
  return { k: 'pow', b, e };
}

// ---- exact values of functions ---------------------------------------------------------------------------------------------------
const S6 = (): Expr => numPow(R.qi(6), R.q(1n, 2n)), S2 = (): Expr => numPow(R.qi(2), R.q(1n, 2n)), S3 = (): Expr => numPow(R.qi(3), R.q(1n, 2n));
/** sin(kπ/12) for k = 0 … 6. */
const SIN12 = (): Expr[] => [
  ZERO, simpMul([frac(1, 4), simpAdd([S6(), neg(S2())])]), HALF, simpMul([HALF, S2()]), simpMul([HALF, S3()]), simpMul([frac(1, 4), simpAdd([S6(), S2()])]), ONE,
];
let sinTable: Expr[] | null = null;
const sinT = () => (sinTable ??= SIN12());
/** tan(kπ/12) for k = 0 … 5. */
let tanTable: Expr[] | null = null;
const tanT = () => (tanTable ??= [ZERO, simpAdd([TWO, neg(S3())]), simpMul([frac(1, 3), S3()]), ONE, S3(), simpAdd([TWO, S3()])]);

/** The rational r with arg = r·π (radians) or arg = r·180 (degrees), when the argument is such a multiple. */
export function piMultiple(a: Expr): Q | null {
  if (CTX.angle === 'deg') return a.k === 'num' ? R.div(a.q, R.qi(180)) : null;
  if (a.k === 'num') return R.isZero(a.q) ? R.ZERO : null;
  if (a.k === 'const' && a.n === 'pi') return R.ONE;
  if (a.k === 'mul' && a.f.length === 2 && a.f[0]!.k === 'num' && a.f[1]!.k === 'const' && a.f[1]!.n === 'pi') return a.f[0]!.q;
  return null;
}
/** The angle r·π in the current unit. */
export const angleOf = (r: Q): Expr => (CTX.angle === 'deg' ? num(R.mul(r, R.qi(180))) : simpMul([num(r), PI]));

/** sin(r·π) exactly when r is a multiple of 1/12, else null. */
export function sinPi(r0: Q): Expr | null {
  let r = R.sub(r0, R.mul(R.qi(2), q1(R.floorQ(R.div(r0, R.qi(2)))))); // r in [0, 2)
  let sgn = 1;
  if (R.cmp(r, R.ONE) >= 0) { r = R.sub(r, R.ONE); sgn = -1; }
  if (R.cmp(r, R.HALF_Q) > 0) r = R.sub(R.ONE, r);
  const t = R.mul(r, R.qi(12));
  if (!R.isInt(t)) return null;
  const v = sinT()[Number(t.n)]!;
  return sgn < 0 ? neg(v) : v;
}
export const cosPi = (r: Q): Expr | null => sinPi(R.add(r, R.HALF_Q));

/** A leading negative coefficient, taken out: −3x → [true, 3x]. */
function negLead(a: Expr): [boolean, Expr] {
  if (a.k === 'num' && a.q.n < 0n) return [true, num(R.neg(a.q))];
  if (a.k === 'mul' && a.f[0]?.k === 'num' && a.f[0].q.n < 0n) return [true, simpMul([num(R.neg(a.f[0].q)), ...a.f.slice(1)])];
  return [false, a];
}

function trig(f: string, a: Expr): Expr {
  const r = piMultiple(a);
  if (r) {
    const s = sinPi(r), c = cosPi(r);
    if (s && c) {
      const quot = (n: Expr, d: Expr) => { if (isZero(d)) throw new AlgebraError(`${f} is undefined at this angle.`, 'undefined'); return div(n, d); };
      switch (f) {
        case 'sin': return s; case 'cos': return c; case 'tan': return quot(s, c);
        case 'sec': return quot(ONE, c); case 'csc': return quot(ONE, s); case 'cot': return quot(c, s);
      }
    }
  }
  const [negative, abs] = negLead(a);
  if (negative) {
    const odd = f === 'sin' || f === 'tan' || f === 'csc' || f === 'cot';
    const v = trig(f, abs);
    return odd ? neg(v) : v;
  }
  return { k: 'fn', f, a: [a] };
}

function invTrig(f: string, v: Expr): Expr {
  const [negative, abs] = negLead(v);
  const tableHit = (tab: Expr[]): number => tab.findIndex((x) => same(x, abs));
  if (f === 'asin' || f === 'acos') {
    const k = tableHit(sinT());
    if (k >= 0) {
      let r = R.q(BigInt(k), 12n);
      if (negative) r = R.neg(r);
      if (f === 'acos') r = R.sub(R.HALF_Q, r);
      return angleOf(r);
    }
  }
  if (f === 'atan') {
    const k = tableHit(tanT());
    if (k >= 0) return angleOf(negative ? R.q(BigInt(-k), 12n) : R.q(BigInt(k), 12n));
    if (negative) return neg({ k: 'fn', f, a: [abs] });
  }
  if (f === 'asin' && negative) return neg({ k: 'fn', f, a: [abs] });
  return { k: 'fn', f, a: [v] };
}

/** True when the expression is certainly positive (a positive number, π, e, a root of something positive …). */
export function isPositive(e: Expr): boolean {
  switch (e.k) {
    case 'num': return e.q.n > 0n;
    case 'const': return e.n !== 'i';
    case 'pow': return isPositive(e.b) && !hasI(e.e);
    case 'mul': return e.f.every(isPositive);
    case 'add': return e.t.every(isPositive);
    case 'fn': return e.f === 'exp';
    default: return false;
  }
}
export const hasI = (e: Expr): boolean => contains(e, (x) => x.k === 'const' && x.n === 'i');

function logBase(x: Expr, b: Expr): Expr {
  if (x.k === 'num' && b.k === 'num' && x.q.n > 0n && b.q.n > 0n && !R.isOne(b.q)) {
    for (let k = -64; k <= 64; k++) {
      if (k === 0) continue;
      try { if (R.eq(R.powInt(b.q, BigInt(k)), x.q)) return int(k); if (R.eq(R.powInt(x.q, BigInt(k)), b.q)) return frac(1, k); } catch { /* too large */ }
    }
    if (R.isOne(x.q)) return ZERO;
  }
  return div(lnOf(x), lnOf(b));
}
function lnOf(x: Expr): Expr {
  if (x.k === 'num') {
    if (R.isZero(x.q)) throw new AlgebraError('ln(0) is undefined.', 'undefined');
    if (R.isOne(x.q)) return ZERO;
  }
  if (x.k === 'const' && x.n === 'e') return ONE;
  if (x.k === 'pow' && x.b.k === 'const' && x.b.n === 'e' && !hasI(x.e)) return x.e;
  if (x.k === 'pow' && isPositive(x.b) && x.e.k === 'num') return simpMul([x.e, lnOf(x.b)]);
  return { k: 'fn', f: 'ln', a: [x] };
}

export function simpFn(f: string, a: Expr[]): Expr {
  const x = a[0];
  const one = (n = 1) => { if (a.length !== n) throw new AlgebraError(`${f}() takes ${n} argument${n === 1 ? '' : 's'}.`, 'invalid'); };
  switch (f) {
    case 'sqrt': one(); return simpPow(x!, HALF);
    case 'cbrt': one(); return simpPow(x!, frac(1, 3));
    case 'root': one(2); return simpPow(x!, simpPow(a[1]!, MINUS_ONE));
    case 'exp': one(); return simpPow(E, x!);
    case 'ln': one(); return lnOf(x!);
    case 'log': if (a.length === 2) return logBase(x!, a[1]!); one(); return lnOf(x!);
    case 'log10': one(); return logBase(x!, int(10));
    case 'log2': one(); return logBase(x!, int(2));
    case 'sin': case 'cos': case 'tan': case 'sec': case 'csc': case 'cot': one(); return trig(f, x!);
    case 'asin': case 'acos': case 'atan': one(); return invTrig(f, x!);
    case 'abs': {
      one();
      if (x!.k === 'num') return num(R.absQ(x!.q));
      if (isPositive(x!)) return x!;
      if (x!.k === 'const' && x!.n === 'i') return ONE;
      if (x!.k === 'pow' && x!.e.k === 'num' && R.isInt(x!.e.q) && x!.e.q.n % 2n === 0n && !hasI(x!.b)) return x!;
      const [c, rest] = splitCoef(x!);
      if (!R.isOne(c)) return simpMul([num(R.absQ(c)), simpFn('abs', [rest])]);
      return { k: 'fn', f, a };
    }
    case 'fact': case 'factorial': {
      one();
      if (x!.k === 'num' && R.isInt(x!.q)) {
        if (x!.q.n < 0n) throw new AlgebraError('The factorial needs a whole number, zero or more.', 'undefined');
        if (x!.q.n > 5000n) throw new AlgebraError('That factorial is too large to work out exactly (the limit is 5000!).', 'limit');
        let r = 1n;
        for (let i = 2n; i <= x!.q.n; i++) r *= i;
        return int(r);
      }
      return { k: 'fn', f: 'fact', a };
    }
    case 'floor': case 'ceil': case 'round': case 'trunc': case 'sign': {
      one();
      let v: Q | null = x!.k === 'num' ? x!.q : null;
      if (!v && !hasI(x!) && freeSyms(x!).size === 0 && HOOKS.realValue) {
        // an exact real constant (√2, π …): decided on 60 digits; a value that sits on a whole number to that precision is left alone
        const approx = HOOKS.realValue(x!, 60);
        if (approx) { const frac0 = R.sub(approx, q1(R.floorQ(approx))); const tiny = R.q(1n, 10n ** 50n); if (R.cmp(frac0, tiny) > 0 && R.cmp(frac0, R.sub(R.ONE, tiny)) < 0 && !(f === 'round' && R.cmp(R.absQ(R.sub(frac0, R.HALF_Q)), tiny) < 0)) v = approx; }
      }
      if (v) {
        if (f === 'floor') return int(R.floorQ(v));
        if (f === 'ceil') return int(R.ceilQ(v));
        if (f === 'round') return int(R.roundQ(v));
        if (f === 'trunc') return int(R.truncQ(v));
        return int(R.sign(v));
      }
      return { k: 'fn', f, a };
    }
    default: return { k: 'fn', f, a };
  }
}

// ---- traversal -------------------------------------------------------------------------------------------------------------
export function children(e: Expr): Expr[] {
  switch (e.k) {
    case 'add': return e.t; case 'mul': return e.f; case 'pow': return [e.b, e.e]; case 'fn': return e.a;
    case 'rel': return [e.l, e.r]; case 'list': return e.v; case 'deriv': return e.at ? [e.at] : [];
    default: return [];
  }
}
export function contains(e: Expr, test: (x: Expr) => boolean): boolean {
  if (test(e)) return true;
  return children(e).some((c) => contains(c, test));
}
export const has = (e: Expr, x: string): boolean => contains(e, (y) => y.k === 'sym' && y.n === x);
export function freeSyms(e: Expr, out = new Set<string>()): Set<string> {
  if (e.k === 'sym') out.add(e.n);
  for (const c of children(e)) freeSyms(c, out);
  return out;
}
/** Rebuilds an expression with `f` applied to every node bottom-up (no simplification). */
export function mapExpr(e: Expr, f: (x: Expr) => Expr): Expr {
  let r: Expr;
  switch (e.k) {
    case 'add': r = { k: 'add', t: e.t.map((x) => mapExpr(x, f)) }; break;
    case 'mul': r = { k: 'mul', f: e.f.map((x) => mapExpr(x, f)) }; break;
    case 'pow': r = { k: 'pow', b: mapExpr(e.b, f), e: mapExpr(e.e, f) }; break;
    case 'fn': r = { k: 'fn', f: e.f, a: e.a.map((x) => mapExpr(x, f)) }; break;
    case 'rel': r = { k: 'rel', op: e.op, l: mapExpr(e.l, f), r: mapExpr(e.r, f) }; break;
    case 'list': r = { k: 'list', v: e.v.map((x) => mapExpr(x, f)) }; break;
    case 'deriv': r = e.at ? { ...e, at: mapExpr(e.at, f) } : e; break;
    default: r = e;
  }
  return f(r);
}
/** Structural substitution of variables (never text replacement: x never touches x_1 or xy). The result is simplified. */
export function substitute(e: Expr, bind: ReadonlyMap<string, Expr>): Expr {
  if (!bind.size) return e;
  return simplify(mapExpr(e, (x) => (x.k === 'sym' && bind.has(x.n) ? bind.get(x.n)! : x)));
}

// ---- expansion ------------------------------------------------------------------------------------------------------------------
const MAX_TERMS = 20000;
function expandProduct(factors: Expr[]): Expr {
  let terms: Expr[] = [ONE];
  for (const f of factors) {
    const parts = f.k === 'add' ? f.t : [f];
    if (terms.length * parts.length > MAX_TERMS) throw new AlgebraError('The expansion has too many terms.', 'limit');
    const next: Expr[] = [];
    for (const t of terms) for (const p of parts) next.push(simpMul([t, p]));
    terms = next;
  }
  return simpAdd(terms);
}
/** Multiplies out products and whole positive powers of sums. Denominators are expanded inside but stay denominators. */
export function expand(e: Expr): Expr {
  switch (e.k) {
    case 'add': return simpAdd(e.t.map(expand));
    case 'mul': return expandProduct(e.f.map(expand));
    case 'pow': {
      const b = expand(e.b), ex = expand(e.e);
      if (b.k === 'add' && ex.k === 'num' && R.isInt(ex.q)) {
        const n = ex.q.n;
        if (n > 0n && n <= 200n) return expandProduct(Array.from({ length: Number(n) }, () => b));
        if (n < 0n && n >= -200n) return simpPow(expandProduct(Array.from({ length: Number(-n) }, () => b)), MINUS_ONE);
      }
      return simpPow(b, ex);
    }
    case 'fn': return simpFn(e.f, e.a.map(expand));
    case 'rel': return { k: 'rel', op: e.op, l: expand(e.l), r: expand(e.r) };
    case 'list': return { k: 'list', v: e.v.map(expand) };
    default: return e;
  }
}

// ---- numerator / denominator, common denominator -------------------------------------------------------------------------------
/** [numerator, denominator] of a single term: factors with a negative exponent (and the denominator of the coefficient) go down. */
export function termND(t: Expr): [Expr, Expr] {
  const fs = t.k === 'mul' ? t.f : [t];
  const up: Expr[] = [], down: Expr[] = [];
  for (const f of fs) {
    if (f.k === 'num') { up.push(int(f.q.n)); if (f.q.d !== 1n) down.push(int(f.q.d)); continue; }
    if (f.k === 'pow' && f.e.k === 'num' && f.e.q.n < 0n) { down.push(simpPow(f.b, num(R.neg(f.e.q)))); continue; }
    if (f.k === 'pow' && f.e.k === 'mul' && f.e.f[0]?.k === 'num' && f.e.f[0].q.n < 0n) { down.push(simpPow(f.b, neg(f.e))); continue; }
    up.push(f);
  }
  return [simpMul(up), simpMul(down)];
}
/** Puts a sum over one denominator: a/b + c/d → (ad + cb)/(bd), with shared factors of the denominators counted once. */
export function together(e: Expr): [Expr, Expr] {
  e = simplify(e);
  if (e.k !== 'add') return termND(e);
  const parts = e.t.map((t) => termND(t));
  // the common denominator: every factor of every denominator, at its largest power
  const need = new Map<string, { b: Expr; e: Q }>();
  let numDen = 1n;
  for (const [, d] of parts) {
    const fs = d.k === 'mul' ? d.f : [d];
    for (const f of fs) {
      if (f.k === 'num') { numDen = R.blcm(numDen, f.q.n); continue; }
      const b = f.k === 'pow' && f.e.k === 'num' ? f.b : f;
      const ex = f.k === 'pow' && f.e.k === 'num' ? f.e.q : R.ONE;
      const id = key(b);
      const hit = need.get(id);
      if (!hit || R.cmp(ex, hit.e) > 0) need.set(id, { b, e: ex });
    }
  }
  const D = simpMul([int(numDen), ...[...need.values()].map(({ b, e: ex }) => simpPow(b, num(ex)))]);
  const N = simpAdd(parts.map(([n, d]) => simpMul([n, D, simpPow(d, MINUS_ONE)])));
  return [N, D];
}

// ---- differentiation ------------------------------------------------------------------------------------------------------------
export function diff(e: Expr, x: string): Expr {
  if (!has(e, x)) return ZERO;
  switch (e.k) {
    case 'sym': return e.n === x ? ONE : ZERO;
    case 'add': return simpAdd(e.t.map((t) => diff(t, x)));
    case 'mul': return simpAdd(e.f.map((f, i) => simpMul([diff(f, x), ...e.f.filter((_, j) => j !== i)])));
    case 'pow': {
      const { b, e: ex } = e;
      if (!has(ex, x)) return simpMul([ex, simpPow(b, simpAdd([ex, MINUS_ONE])), diff(b, x)]);
      if (!has(b, x)) return simpMul([e, simpFn('ln', [b]), diff(ex, x)]);
      return simpMul([e, simpAdd([simpMul([diff(ex, x), simpFn('ln', [b])]), simpMul([ex, diff(b, x), simpPow(b, MINUS_ONE)])])]);
    }
    case 'fn': {
      const u = e.a[0]!, du = diff(u, x);
      const k = CTX.angle === 'deg' ? div(PI, int(180)) : ONE; // d/dx sin(x°) = (π/180) cos(x°)
      switch (e.f) {
        case 'sin': return simpMul([k, simpFn('cos', [u]), du]);
        case 'cos': return simpMul([MINUS_ONE, k, simpFn('sin', [u]), du]);
        case 'tan': return simpMul([k, simpPow(simpFn('cos', [u]), int(-2)), du]);
        case 'ln': return simpMul([du, simpPow(u, MINUS_ONE)]);
        case 'asin': return simpMul([du, simpPow(simpAdd([ONE, neg(simpPow(u, TWO))]), frac(-1, 2))]);
        case 'acos': return simpMul([MINUS_ONE, du, simpPow(simpAdd([ONE, neg(simpPow(u, TWO))]), frac(-1, 2))]);
        case 'atan': return simpMul([du, simpPow(simpAdd([ONE, simpPow(u, TWO)]), MINUS_ONE)]);
        case 'abs': return simpMul([u, du, simpPow(simpFn('abs', [u]), MINUS_ONE)]);
      }
      throw new AlgebraError(`The derivative of ${e.f}() is not available.`, 'unsupported');
    }
    default: throw new AlgebraError('This expression cannot be differentiated.', 'unsupported');
  }
}

// ---- polynomial coefficients ----------------------------------------------------------------------------------------------------
/** The coefficients of e as a polynomial in x (index = power), each free of x; null when e is not a polynomial in x. [] is the zero polynomial. */
export function polyCoeffs(e: Expr, x: string): Expr[] | null {
  const ex = expand(e);
  const terms = ex.k === 'add' ? ex.t : [ex];
  const acc: Expr[][] = [];
  for (const t of terms) {
    if (!has(t, x)) { (acc[0] ??= []).push(t); continue; }
    const fs = t.k === 'mul' ? t.f : [t];
    let deg = -1;
    const rest: Expr[] = [];
    for (const f of fs) {
      if (f.k === 'sym' && f.n === x) { if (deg >= 0) return null; deg = 1; continue; }
      if (f.k === 'pow' && f.b.k === 'sym' && f.b.n === x && f.e.k === 'num' && R.isInt(f.e.q) && f.e.q.n > 0n && f.e.q.n < 100000n) { if (deg >= 0) return null; deg = Number(f.e.q.n); continue; }
      if (has(f, x)) return null;
      rest.push(f);
    }
    if (deg < 0) return null;
    (acc[deg] ??= []).push(simpMul(rest));
  }
  const out: Expr[] = [];
  for (let i = 0; i < acc.length; i++) out.push(acc[i] ? simpAdd(acc[i]!) : ZERO);
  while (out.length && isZero(out[out.length - 1]!)) out.pop();
  return out;
}
/** c₀ + c₁x + … from coefficients. */
export const fromCoeffs = (c: Expr[], x: string): Expr => simpAdd(c.map((k, i) => simpMul([k, simpPow(sym(x), int(i))])));

// ---- zero test ---------------------------------------------------------------------------------------------------------------
/** Whether e is exactly zero: decided structurally after expansion; when that cannot tell (identities among radicals), on 60 digits. */
export function isZeroExpr(e: Expr): boolean {
  const s = simplify(e);
  if (isZero(s)) return true;
  let x: Expr;
  try { x = expand(s); } catch { x = s; }
  if (isZero(x)) return true;
  if (freeSyms(x).size === 0 && HOOKS.realValue) {
    // a constant: compare its size with 10^-50 (real and imaginary parts are checked by the caller through hasI)
    if (hasI(x)) return false;
    const v = HOOKS.realValue(x, 60);
    if (v) return R.cmp(R.absQ(v), R.q(1n, 10n ** 50n)) < 0;
  }
  return false;
}
