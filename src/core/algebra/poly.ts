// Univariate polynomials with exact rational coefficients: arithmetic, division, gcd/lcm, square-free decomposition, rational roots,
// factorisation over ℚ (rational roots + Kronecker's method for higher factors) and exact real-root isolation (Sturm sequences).
// A polynomial is its coefficient list, index = power, no trailing zeros; [] is the zero polynomial.

import * as R from './rational';
import { AlgebraError, type Q } from './rational';
import * as X from './expr';
import type { Expr } from './expr';

export type P = Q[];
export const trim = (p: P): P => { let n = p.length; while (n > 0 && R.isZero(p[n - 1]!)) n--; return n === p.length ? p : p.slice(0, n); };
export const deg = (p: P): number => trim(p).length - 1;
export const lead = (p: P): Q => p[p.length - 1] ?? R.ZERO;
export const pAdd = (a: P, b: P): P => trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => R.add(a[i] ?? R.ZERO, b[i] ?? R.ZERO)));
export const pNeg = (a: P): P => a.map(R.neg);
export const pSub = (a: P, b: P): P => pAdd(a, pNeg(b));
export const pScale = (a: P, c: Q): P => trim(a.map((x) => R.mul(x, c)));
export function pMul(a: P, b: P): P {
  if (!a.length || !b.length) return [];
  const out: Q[] = Array.from({ length: a.length + b.length - 1 }, () => R.ZERO);
  a.forEach((x, i) => { if (!R.isZero(x)) b.forEach((y, j) => { out[i + j] = R.add(out[i + j]!, R.mul(x, y)); }); });
  return trim(out);
}
export const MAX_DEGREE = 400;
/** [quotient, remainder] with a = q·b + r and deg r < deg b. */
export function pDivMod(a: P, b: P): [P, P] {
  b = trim(b); a = trim(a);
  if (!b.length) throw new AlgebraError('Division by the zero polynomial.', 'undefined');
  if (a.length < b.length) return [[], a];
  const r = a.slice();
  const quo: Q[] = Array.from({ length: a.length - b.length + 1 }, () => R.ZERO);
  const lb = lead(b);
  for (let i = a.length - b.length; i >= 0; i--) {
    const c = R.div(r[i + b.length - 1]!, lb);
    quo[i] = c;
    if (!R.isZero(c)) for (let j = 0; j < b.length; j++) r[i + j] = R.sub(r[i + j]!, R.mul(c, b[j]!));
  }
  return [trim(quo), trim(r.slice(0, b.length - 1))];
}
export const pMonic = (a: P): P => (a.length ? pScale(a, R.inv(lead(a))) : a);
export function pGcd(a: P, b: P): P {
  a = trim(a); b = trim(b);
  while (b.length) { const [, r] = pDivMod(a, b); a = b; b = r; }
  return pMonic(a);
}
export function pLcm(a: P, b: P): P {
  if (!trim(a).length || !trim(b).length) return [];
  return pMonic(pDivMod(pMul(a, b), pGcd(a, b))[0]);
}
export const pDeriv = (a: P): P => trim(a.slice(1).map((c, i) => R.mul(c, R.qi(i + 1))));
export function pEval(a: P, x: Q): Q { let r = R.ZERO; for (let i = a.length - 1; i >= 0; i--) r = R.add(R.mul(r, x), a[i]!); return r; }
export function pPow(a: P, n: number): P { let r: P = [R.ONE]; for (let i = 0; i < n; i++) r = pMul(r, a); return r; }

/** The polynomial in x that e is, with rational coefficients; null otherwise. */
export function toP(e: Expr, x: string): P | null {
  const c = X.polyCoeffs(e, x);
  if (!c) return null;
  const out: Q[] = [];
  for (const k of c) { if (k.k !== 'num') return null; out.push(k.q); }
  if (out.length - 1 > MAX_DEGREE) throw new AlgebraError(`Polynomials of degree above ${MAX_DEGREE} are not handled.`, 'limit');
  return trim(out);
}
export const fromP = (p: P, x: string): Expr => X.simpAdd(p.map((c, i) => X.simpMul([X.num(c), X.simpPow(X.sym(x), X.int(i))])));

/** p = content · primitive, the primitive part with whole coprime coefficients and a positive leading one. */
export function primitive(p: P): { content: Q; prim: bigint[] } {
  p = trim(p);
  if (!p.length) return { content: R.ZERO, prim: [] };
  let den = 1n;
  for (const c of p) den = R.blcm(den, c.d);
  const ints = p.map((c) => c.n * (den / c.d));
  let g = 0n;
  for (const v of ints) g = R.bgcd(g, v);
  if (ints[ints.length - 1]! < 0n) g = -g;
  return { content: R.q(g, den), prim: ints.map((v) => v / g) };
}
const fromInts = (a: bigint[]): P => trim(a.map((v) => R.q(v)));

/** Square-free decomposition (Yun): p = c · Π fᵢ^i with every fᵢ monic, square-free and coprime to the others. */
export function squareFree(p: P): { f: P; m: number }[] {
  p = trim(p);
  if (deg(p) < 1) return [];
  const out: { f: P; m: number }[] = [];
  let a = pMonic(p), b = pDeriv(a), c = pGcd(a, b), w = pDivMod(a, c)[0];
  let y = pDivMod(b, c)[0], z = pSub(y, pDeriv(w));
  let i = 1;
  while (deg(w) > 0) {
    const g = pGcd(w, z);
    if (deg(g) > 0) out.push({ f: g, m: i });
    w = pDivMod(w, g)[0]; y = pDivMod(z, g)[0]; z = pSub(y, pDeriv(w));
    i++;
    if (i > 10000) break;
  }
  void a; void c;
  return out;
}

// ---- integers ------------------------------------------------------------------------------------------------------------------------
const MR_BASES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n];
function modPow(b: bigint, e: bigint, m: bigint): bigint { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; }
/**
 * Miller–Rabin with the first 13 prime bases: a proof of primality below 3.3 · 10²⁴; above that a “probable prime” (no composite
 * number is known to pass all 13, but it is not proved). `certain` says which.
 */
export function isPrime(n: bigint): { prime: boolean; certain: boolean } {
  if (n < 2n) return { prime: false, certain: true };
  for (const p of MR_BASES) { if (n === p) return { prime: true, certain: true }; if (n % p === 0n) return { prime: false, certain: true }; }
  let d = n - 1n, s = 0;
  while (d % 2n === 0n) { d /= 2n; s++; }
  for (const a of MR_BASES) {
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let comp = true;
    for (let r = 1; r < s; r++) { x = (x * x) % n; if (x === n - 1n) { comp = false; break; } }
    if (comp) return { prime: false, certain: true };
  }
  return { prime: true, certain: n < 3317044064679887385961981n };
}
/** Prime factorisation by trial division (and a primality test on what is left). Null when a large factor could not be split. */
export function factorInt(n: bigint, budget = 2_000_000): [bigint, number][] | null {
  n = R.babs(n);
  const out: [bigint, number][] = [];
  if (n < 2n) return out;
  let p = 2n, steps = 0;
  while (p * p <= n) {
    if (n % p === 0n) { let e = 0; while (n % p === 0n) { n /= p; e++; } out.push([p, e]); }
    p += p === 2n ? 1n : 2n;
    if (++steps > budget) { if (isPrime(n).prime) { out.push([n, 1]); return out; } return null; }
  }
  if (n > 1n) out.push([n, 1]);
  return out;
}
export function divisors(n: bigint): bigint[] | null {
  const f = factorInt(n, 200_000);
  if (!f) return null;
  let ds = [1n];
  for (const [p, e] of f) { const next: bigint[] = []; for (const d of ds) { let pk = 1n; for (let i = 0; i <= e; i++) { next.push(d * pk); pk *= p; } } ds = next; }
  return ds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

// ---- rational roots --------------------------------------------------------------------------------------------------------------
/** The distinct rational roots (rational root theorem). `complete` is false when a coefficient was too large to factor. */
export function rationalRoots(p: P): { roots: Q[]; complete: boolean } {
  p = trim(p);
  if (deg(p) < 1) return { roots: [], complete: true };
  const roots: Q[] = [];
  let low = 0;
  while (R.isZero(p[low]!)) low++;
  if (low > 0) roots.push(R.ZERO);
  const { prim } = primitive(p.slice(low));
  const a0 = prim[0]!, an = prim[prim.length - 1]!;
  const ps = divisors(a0), qs = divisors(an);
  if (!ps || !qs) return { roots, complete: false };
  if (ps.length * qs.length > 400000) return { roots, complete: false };
  const seen = new Set<string>();
  for (const a of ps) for (const b of qs) for (const s of [1n, -1n]) {
    const r = R.q(s * a, b);
    const id = R.qText(r);
    if (seen.has(id)) continue;
    seen.add(id);
    if (R.isZero(pEval(p, r))) roots.push(r);
  }
  return { roots: roots.sort(R.cmp), complete: true };
}

// ---- factorisation over ℚ ----------------------------------------------------------------------------------------------------------
export interface Factored { content: Q; factors: { f: P; m: number }[]; complete: boolean }

/** Lagrange interpolation through (xs[j], ys[j]); null unless every coefficient is a whole number. */
function interpolateInt(xs: bigint[], ys: bigint[]): bigint[] | null {
  let acc: P = [];
  for (let j = 0; j < xs.length; j++) {
    let basis: P = [R.ONE];
    let den = 1n;
    for (let m = 0; m < xs.length; m++) {
      if (m === j) continue;
      basis = pMul(basis, [R.q(-xs[m]!), R.ONE]);
      den *= xs[j]! - xs[m]!;
    }
    acc = pAdd(acc, pScale(basis, R.q(ys[j]!, den)));
  }
  const out: bigint[] = [];
  for (const c of acc) { if (c.d !== 1n) return null; out.push(c.n); }
  return out;
}
/** Kronecker: a factor of degree k of the whole primitive polynomial h (no rational roots), or null. `ok` false when the search gave up. */
function kroneckerFactor(h: bigint[], k: number, budget: { left: number }): { g: bigint[] | null; ok: boolean } {
  const xs: bigint[] = [], ds: bigint[][] = [];
  const hp = fromInts(h);
  for (let t = 0; xs.length < k + 1 && t < 40; t++) {
    const x = BigInt(t % 2 === 0 ? t / 2 : -(t + 1) / 2);
    const v = pEval(hp, R.q(x)).n;
    if (v === 0n) continue;
    const dv = divisors(v);
    if (!dv) return { g: null, ok: false };
    xs.push(x); ds.push(dv);
  }
  if (xs.length < k + 1) return { g: null, ok: false };
  const idx = new Array<number>(k + 1).fill(0);
  const signs = 1 << k; // the sign of the first value can be fixed (a factor and its negative are the same factor)
  for (;;) {
    for (let s = 0; s < signs; s++) {
      if (--budget.left < 0) return { g: null, ok: false };
      const ys = idx.map((i, j) => ds[j]![i]! * (j > 0 && (s >> (j - 1)) & 1 ? -1n : 1n));
      const g = interpolateInt(xs, ys);
      if (!g) continue;
      while (g.length && g[g.length - 1] === 0n) g.pop();
      if (g.length - 1 !== k) continue;
      const [quo, rem] = pDivMod(hp, fromInts(g));
      if (!rem.length && quo.every((c) => c.d === 1n)) return { g: g[g.length - 1]! < 0n ? g.map((v) => -v) : g, ok: true };
    }
    let j = 0;
    while (j <= k) { idx[j]!++; if (idx[j]! < ds[j]!.length) break; idx[j] = 0; j++; }
    if (j > k) return { g: null, ok: true };
  }
}
/** The irreducible factors over ℚ of a square-free primitive polynomial without rational roots. */
function splitIrreducible(h: bigint[], budget: { left: number }): { parts: bigint[][]; complete: boolean } {
  const n = h.length - 1;
  if (n <= 3) return { parts: [h], complete: true };
  for (let k = 2; k <= Math.floor(n / 2); k++) {
    const { g, ok } = kroneckerFactor(h, k, budget);
    if (!ok) return { parts: [h], complete: false };
    if (g) {
      const rest = primitive(pDivMod(fromInts(h), fromInts(g))[0]).prim;
      const a = splitIrreducible(g, budget), b = splitIrreducible(rest, budget);
      return { parts: [...a.parts, ...b.parts], complete: a.complete && b.complete };
    }
  }
  return { parts: [h], complete: true };
}
/** p = content · Π fᵢ^mᵢ over ℚ, each fᵢ irreducible with whole coprime coefficients and a positive leading coefficient. */
export function factorQ(p: P): Factored {
  p = trim(p);
  if (!p.length) return { content: R.ZERO, factors: [], complete: true };
  if (deg(p) === 0) return { content: p[0]!, factors: [], complete: true };
  const factors: { f: P; m: number }[] = [];
  let complete = true;
  const budget = { left: 300000 };
  for (const { f, m } of squareFree(p)) {
    let rest = primitive(f).prim;
    const { roots, complete: c1 } = rationalRoots(fromInts(rest));
    complete &&= c1;
    for (const r of roots) {
      const lin = [-r.n, r.d]; // d·x − n
      factors.push({ f: fromInts(lin), m });
      rest = primitive(pDivMod(fromInts(rest), fromInts(lin))[0]).prim;
    }
    if (rest.length > 1) {
      const { parts, complete: c2 } = splitIrreducible(rest, budget);
      complete &&= c2;
      for (const part of parts) factors.push({ f: fromInts(part), m });
    }
  }
  // the content makes the product equal to p exactly
  let prod: P = [R.ONE];
  for (const { f, m } of factors) prod = pMul(prod, pPow(f, m));
  const content = R.div(lead(p), lead(prod));
  factors.sort((a, b) => deg(a.f) - deg(b.f) || (R.qText(a.f[0]!) < R.qText(b.f[0]!) ? -1 : 1));
  return { content, factors, complete };
}

// ---- real roots (Sturm) ---------------------------------------------------------------------------------------------------------
function sturmChain(p: P): P[] {
  const chain: P[] = [p, pDeriv(p)];
  while (deg(chain[chain.length - 1]!) > 0) {
    const [, r] = pDivMod(chain[chain.length - 2]!, chain[chain.length - 1]!);
    if (!r.length) break;
    chain.push(pNeg(r));
  }
  return chain;
}
function variations(chain: P[], x: Q): number {
  let v = 0, last = 0;
  for (const p of chain) { const s = R.sign(pEval(p, x)); if (s !== 0) { if (last && s !== last) v++; last = s; } }
  return v;
}
/** A bound B with every root in (−B, B) (Cauchy). */
export function rootBound(p: P): Q {
  const l = R.absQ(lead(p));
  let m = R.ZERO;
  for (const c of p.slice(0, -1)) m = R.maxQ(m, R.div(R.absQ(c), l));
  return R.add(m, R.ONE);
}
/** Disjoint rational intervals [lo, hi], each holding exactly one real root of the square-free p (lo = hi for a rational root found on the way). */
export function isolateReal(p: P): [Q, Q][] {
  p = pMonic(trim(p));
  if (deg(p) < 1) return [];
  const chain = sturmChain(p);
  const B = rootBound(p);
  const out: [Q, Q][] = [];
  const go = (lo: Q, hi: Q, depth: number) => {
    const n = variations(chain, lo) - variations(chain, hi);
    if (n === 0) return;
    if (n === 1) { out.push([lo, hi]); return; }
    if (depth > 2000) throw new AlgebraError('Two roots are too close together to separate.', 'limit');
    const mid = R.div(R.add(lo, hi), R.qi(2));
    if (R.isZero(pEval(p, mid))) { out.push([mid, mid]); const eps = R.div(R.sub(hi, lo), R.qi(1 << 20)); go(lo, R.sub(mid, eps), depth + 1); go(R.add(mid, eps), hi, depth + 1); return; }
    go(lo, mid, depth + 1); go(mid, hi, depth + 1);
  };
  go(R.neg(B), B, 0);
  return out.sort((a, b) => R.cmp(a[0], b[0]));
}
/** Narrows an isolating interval (sign change at its ends, or a single point) to a width below 10^-digits. */
export function refineReal(p: P, lo: Q, hi: Q, digits: number): [Q, Q] {
  if (R.eq(lo, hi)) return [lo, hi];
  const width = R.q(1n, 10n ** BigInt(digits));
  let sLo = R.sign(pEval(p, lo));
  if (sLo === 0) return [lo, lo];
  for (let i = 0; i < 20000 && R.cmp(R.sub(hi, lo), width) > 0; i++) {
    const mid = R.div(R.add(lo, hi), R.qi(2));
    const s = R.sign(pEval(p, mid));
    if (s === 0) return [mid, mid];
    if (s === sLo) { lo = mid; sLo = s; } else hi = mid;
  }
  return [lo, hi];
}
