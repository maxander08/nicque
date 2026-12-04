// The Linear Algebra Engine's mathematics. Pure logic, no UI.
//
// Exact arithmetic: entries are rational numbers held as BigInt fractions, so a determinant, an inverse, an RREF, a null space,
// a characteristic polynomial or an LU factorisation has no rounding at all. Everything that needs square roots (QR, SVD,
// orthonormal bases) or numerical root finding (irrational / complex eigenvalues) is done in doubles and labelled approximate.
// One generic elimination engine works over both kinds of number (a `Field`), so the algorithms exist once.
//
// Nothing is presented as exact unless it was computed exactly.

import { nesToAst } from '../nes/convert';
import { compile } from './calcexpr';
import { cst, frac, group, id, matrix, num, op, pow, type Node, type Row } from '../nes/model';

export class LaError extends Error {}

// ---- rationals -----------------------------------------------------------------------------------------------------------------------
export interface Q { n: bigint; d: bigint }
const babs = (a: bigint) => (a < 0n ? -a : a);
function gcd(a: bigint, b: bigint): bigint { a = babs(a); b = babs(b); while (b) { [a, b] = [b, a % b]; } return a; }
export function mkQ(n: bigint, d: bigint = 1n): Q {
  if (d === 0n) throw new LaError('Division by zero.');
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
export const qInt = (n: number) => mkQ(BigInt(Math.round(n)));
export const qadd = (a: Q, b: Q) => mkQ(a.n * b.d + b.n * a.d, a.d * b.d);
export const qsub = (a: Q, b: Q) => mkQ(a.n * b.d - b.n * a.d, a.d * b.d);
export const qmul = (a: Q, b: Q) => mkQ(a.n * b.n, a.d * b.d);
export const qdiv = (a: Q, b: Q) => mkQ(a.n * b.d, a.d * b.n);
export const qneg = (a: Q): Q => ({ n: -a.n, d: a.d });
export const qNum = (a: Q): number => {
  const x = Number(a.n) / Number(a.d);
  if (Number.isFinite(x)) return x;
  return Number((a.n * 10n ** 18n) / a.d) / 1e18;
};
export const qStr = (a: Q) => (a.d === 1n ? String(a.n) : `${a.n}/${a.d}`);
/** An exact decimal like 0.125 or 3e-2 as a rational. */
export function qFromDecimal(text: string): Q | null {
  const m = /^(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text.trim());
  if (!m || (m[1] === '' && (m[2] ?? '') === '')) return null;
  const frac = m[2] ?? '';
  let n = BigInt((m[1] || '0') + frac), d = 10n ** BigInt(frac.length);
  const e = m[3] ? Number(m[3]) : 0;
  if (Math.abs(e) > 400) return null;
  if (e > 0) n *= 10n ** BigInt(e); else if (e < 0) d *= 10n ** BigInt(-e);
  return mkQ(n, d);
}

// ---- fields ----------------------------------------------------------------------------------------------------------------------------
export interface Field<T> { /** Doubles: pivots are chosen by size and a tolerance decides what is zero. */ float: boolean; zero: T; one: T; add(a: T, b: T): T; sub(a: T, b: T): T; mul(a: T, b: T): T; div(a: T, b: T): T; neg(a: T): T; isZero(a: T): boolean; eq(a: T, b: T): boolean; int(n: number): T; num(a: T): number; str(a: T): string; abs(a: T): number }
export const QF: Field<Q> = {
  float: false, zero: mkQ(0n), one: mkQ(1n), add: qadd, sub: qsub, mul: qmul, div: qdiv, neg: qneg, isZero: (a) => a.n === 0n, eq: (a, b) => a.n === b.n && a.d === b.d,
  int: qInt, num: qNum, str: qStr, abs: (a) => Math.abs(qNum(a)),
};
/** Doubles, with a tolerance below which a number counts as zero. */
export const floatField = (tol = 1e-9): Field<number> => ({
  float: true, zero: 0, one: 1, add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b, neg: (a) => -a, isZero: (a) => Math.abs(a) <= tol, eq: (a, b) => Math.abs(a - b) <= tol,
  int: (n) => n, num: (a) => a, str: (a) => String(Number(a.toPrecision(8))), abs: Math.abs,
});

export type Mx<T> = T[][];
const dims = <T>(A: Mx<T>) => ({ r: A.length, c: A[0]?.length ?? 0 });
const clone = <T>(A: Mx<T>): Mx<T> => A.map((r) => r.slice());
export const identity = <T>(F: Field<T>, n: number): Mx<T> => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? F.one : F.zero)));
export const transpose = <T>(A: Mx<T>): Mx<T> => (A.length ? A[0].map((_, j) => A.map((r) => r[j])) : []);

function same<T>(A: Mx<T>, B: Mx<T>, what: string) {
  const a = dims(A), b = dims(B);
  if (a.r !== b.r || a.c !== b.c) throw new LaError(`${what} needs matrices of the same size: ${a.r}×${a.c} and ${b.r}×${b.c}.`);
}
export function addM<T>(F: Field<T>, A: Mx<T>, B: Mx<T>, sign = 1): Mx<T> { same(A, B, sign > 0 ? 'Addition' : 'Subtraction'); return A.map((r, i) => r.map((x, j) => (sign > 0 ? F.add(x, B[i][j]) : F.sub(x, B[i][j])))); }
export const scaleM = <T>(F: Field<T>, s: T, A: Mx<T>): Mx<T> => A.map((r) => r.map((x) => F.mul(s, x)));
export function mulM<T>(F: Field<T>, A: Mx<T>, B: Mx<T>): Mx<T> {
  const a = dims(A), b = dims(B);
  if (a.c !== b.r) throw new LaError(`These matrices can’t be multiplied: ${a.r}×${a.c} times ${b.r}×${b.c}. The number of columns of the first (${a.c}) has to equal the number of rows of the second (${b.r}).`);
  return Array.from({ length: a.r }, (_, i) => Array.from({ length: b.c }, (_, j) => { let s = F.zero; for (let k = 0; k < a.c; k++) s = F.add(s, F.mul(A[i][k], B[k][j])); return s; }));
}
export function traceM<T>(F: Field<T>, A: Mx<T>): T { const { r, c } = dims(A); if (r !== c) throw new LaError(`The trace needs a square matrix, but this one is ${r}×${c}.`); let s = F.zero; for (let i = 0; i < r; i++) s = F.add(s, A[i][i]); return s; }

// ---- elimination -----------------------------------------------------------------------------------------------------------------------
export interface Elim<T> { R: Mx<T>; pivots: number[]; swaps: number; /** product of the scalings applied (for the determinant) */ scale: T }
/** Gaussian (reduced = false) or Gauss–Jordan (reduced = true) elimination. Leading entries are made 1 unless `normalize` is false. */
export function eliminate<T>(F: Field<T>, A: Mx<T>, reduced: boolean, cols = A[0]?.length ?? 0, normalize = true): Elim<T> {
  const R = clone(A);
  const rows = R.length;
  const pivots: number[] = [];
  let row = 0, swaps = 0, scale = F.one;
  for (let col = 0; col < cols && row < rows; col++) {
    // partial pivoting for doubles; the first non-zero entry for exact numbers
    let best = -1;
    for (let i = row; i < rows; i++) {
      if (F.isZero(R[i][col])) continue;
      if (best < 0 || (F.float && F.abs(R[i][col]) > F.abs(R[best][col]))) best = i;
      if (!F.float) break;
    }
    if (best < 0) continue;
    if (best !== row) { [R[best], R[row]] = [R[row], R[best]]; swaps++; }
    const p = R[row][col];
    if (normalize) { scale = F.mul(scale, p); for (let j = col; j < R[row].length; j++) R[row][j] = F.div(R[row][j], p); }
    for (let i = reduced ? 0 : row + 1; i < rows; i++) {
      if (i === row || F.isZero(R[i][col])) continue;
      const f = normalize ? R[i][col] : F.div(R[i][col], p);
      for (let j = col; j < R[i].length; j++) R[i][j] = F.sub(R[i][j], F.mul(f, R[row][j]));
      R[i][col] = F.zero;
    }
    pivots.push(col); row++;
  }
  return { R, pivots, swaps, scale };
}
export const rref = <T>(F: Field<T>, A: Mx<T>) => eliminate(F, A, true);
export const ref = <T>(F: Field<T>, A: Mx<T>) => eliminate(F, A, false);
export const rankOf = <T>(F: Field<T>, A: Mx<T>) => (A.length ? eliminate(F, A, false).pivots.length : 0);

export function detM<T>(F: Field<T>, A: Mx<T>): T {
  const { r, c } = dims(A);
  if (r !== c) throw new LaError(`The determinant needs a square matrix, but this one is ${r}×${c}.`);
  if (r === 0) return F.one;
  const e = eliminate(F, A, false, c, true);
  if (e.pivots.length < r) return F.zero;
  const d = e.scale;
  return e.swaps % 2 ? F.neg(d) : d;
}
export function inverseM<T>(F: Field<T>, A: Mx<T>): Mx<T> {
  const { r, c } = dims(A);
  if (r !== c) throw new LaError(`Only a square matrix has an inverse, but this one is ${r}×${c}.`);
  const aug = A.map((row, i) => [...row, ...identity(F, r)[i]]);
  const e = eliminate(F, aug, true, r);
  if (e.pivots.length < r) throw new LaError(`This matrix is singular (its rank is ${e.pivots.length}, not ${r}; its determinant is 0), so it has no inverse.`);
  return e.R.map((row) => row.slice(r));
}
export function nullspace<T>(F: Field<T>, A: Mx<T>): Mx<T> {
  const n = A[0]?.length ?? 0;
  const e = rref(F, A);
  const free = Array.from({ length: n }, (_, j) => j).filter((j) => !e.pivots.includes(j));
  return free.map((fj) => {
    const v = Array.from({ length: n }, () => F.zero);
    v[fj] = F.one;
    e.pivots.forEach((pc, k) => { v[pc] = F.neg(e.R[k][fj]); });
    return v;
  });
}
/** Column space (pivot columns of the original), row space (non-zero rows of the RREF). */
export function colspace<T>(F: Field<T>, A: Mx<T>): Mx<T> { const e = rref(F, A); return e.pivots.map((c) => A.map((r) => r[c])); }
export function rowspace<T>(F: Field<T>, A: Mx<T>): Mx<T> { const e = rref(F, A); return e.R.slice(0, e.pivots.length); }

export type Solution<T> = { kind: 'unique'; x: T[] } | { kind: 'infinite'; particular: T[]; basis: Mx<T>; freeCols: number[] } | { kind: 'none' };
export function solveSystem<T>(F: Field<T>, A: Mx<T>, b: T[]): Solution<T> {
  const { r, c } = dims(A);
  if (b.length !== r) throw new LaError(`The right-hand side has ${b.length} entries, but the system has ${r} equations.`);
  const aug = A.map((row, i) => [...row, b[i]]);
  const e = rref(F, aug);
  if (e.pivots.includes(c)) return { kind: 'none' };
  if (e.pivots.length === c) { const x = Array.from({ length: c }, () => F.zero); e.pivots.forEach((pc, k) => { x[pc] = e.R[k][c]; }); return { kind: 'unique', x }; }
  const particular = Array.from({ length: c }, () => F.zero);
  e.pivots.forEach((pc, k) => { particular[pc] = e.R[k][c]; });
  const free = Array.from({ length: c }, (_, j) => j).filter((j) => !e.pivots.includes(j));
  return { kind: 'infinite', particular, basis: nullspace(F, A), freeCols: free };
}

/** PA = LU (L is r×r unit lower triangular, U is r×c). Rows are swapped only when a pivot is zero (exact) or smaller than another candidate (doubles). */
export function luM<T>(F: Field<T>, A: Mx<T>): { P: Mx<T>; L: Mx<T>; U: Mx<T> } {
  const { r, c } = dims(A);
  const U = clone(A), perm = Array.from({ length: r }, (_, i) => i);
  const L = Array.from({ length: r }, () => Array.from({ length: r }, () => F.zero));
  let row = 0;
  for (let col = 0; col < c && row < r; col++) {
    let best = -1;
    for (let i = row; i < r; i++) {
      if (F.isZero(U[i][col])) continue;
      if (best < 0 || (F.float && F.abs(U[i][col]) > F.abs(U[best][col]))) best = i;
      if (!F.float) break;
    }
    if (best < 0) continue;
    if (best !== row) { [U[best], U[row]] = [U[row], U[best]]; [perm[best], perm[row]] = [perm[row], perm[best]]; for (let j = 0; j < row; j++) [L[best][j], L[row][j]] = [L[row][j], L[best][j]]; }
    for (let i = row + 1; i < r; i++) {
      if (F.isZero(U[i][col])) continue;
      const f = F.div(U[i][col], U[row][col]);
      L[i][row] = f;
      for (let j = col; j < c; j++) U[i][j] = F.sub(U[i][j], F.mul(f, U[row][j]));
      U[i][col] = F.zero;
    }
    row++;
  }
  for (let i = 0; i < r; i++) L[i][i] = F.one;
  const P = Array.from({ length: r }, (_, i) => Array.from({ length: r }, (_, j) => (perm[i] === j ? F.one : F.zero)));
  return { P, L, U };
}

// ---- characteristic polynomial and eigenvalues -------------------------------------------------------------------------------------------
/** Coefficients of det(λI − A) = λⁿ + c₍ₙ₋₁₎λⁿ⁻¹ + … + c₀, from highest power to lowest (Faddeev–LeVerrier: exact, no determinant expansion). */
export function charpoly<T>(F: Field<T>, A: Mx<T>): T[] {
  const n = A.length;
  if (n !== (A[0]?.length ?? 0)) throw new LaError('The characteristic polynomial needs a square matrix.');
  const coeffs: T[] = [F.one];
  let M: Mx<T> = Array.from({ length: n }, () => Array.from({ length: n }, () => F.zero));
  for (let k = 1; k <= n; k++) {
    // M_k = A·M_{k-1} + c_{n-k+1} I
    M = mulM(F, A, M).map((row, i) => row.map((x, j) => (i === j ? F.add(x, coeffs[k - 1]) : x)));
    const AM = mulM(F, A, M);
    let tr = F.zero; for (let i = 0; i < n; i++) tr = F.add(tr, AM[i][i]);
    coeffs.push(F.neg(F.div(tr, F.int(k))));
  }
  return coeffs;
}
const divisors = (n: bigint): bigint[] => {
  n = babs(n);
  if (n === 0n) return [];
  if (n > 10n ** 14n) return [];
  const out: bigint[] = [], N = Number(n);
  for (let i = 1; i * i <= N; i++) if (N % i === 0) { out.push(BigInt(i)); if (i * i !== N) out.push(BigInt(N / i)); }
  return out;
};
const evalPoly = (c: Q[], x: Q) => c.reduce((s, a) => qadd(qmul(s, x), a), QF.zero);
/** Rational roots of a polynomial with rational coefficients (highest power first), with multiplicities, and the polynomial left over. */
export function rationalRoots(coeffs: Q[]): { roots: { value: Q; mult: number }[]; rest: Q[] } {
  let p = coeffs.slice();
  const roots: { value: Q; mult: number }[] = [];
  const addRoot = (v: Q) => { const hit = roots.find((r) => QF.eq(r.value, v)); if (hit) hit.mult++; else roots.push({ value: v, mult: 1 }); };
  const divide = (v: Q) => { const out: Q[] = []; let carry = QF.zero; for (let i = 0; i < p.length - 1; i++) { carry = qadd(qmul(carry, v), p[i]); out.push(carry); } p = out; };
  while (p.length > 1 && QF.isZero(p[p.length - 1])) { addRoot(QF.zero); p = p.slice(0, -1); }
  for (;;) {
    if (p.length <= 1) break;
    let lcm = 1n; for (const a of p) lcm = (lcm / gcd(lcm, a.d)) * a.d;
    const ints = p.map((a) => (a.n * lcm) / a.d);
    const a0 = ints[ints.length - 1], an = ints[0];
    let found: Q | null = null;
    for (const pn of divisors(a0)) { for (const qd of divisors(an)) for (const s of [1n, -1n]) { const cand = mkQ(s * pn, qd); if (QF.isZero(evalPoly(p, cand))) { found = cand; break; } } if (found) break; }
    if (!found) break;
    addRoot(found); divide(found);
  }
  return { roots, rest: p };
}
export interface Complex { re: number; im: number }
/** All complex roots of a real polynomial (highest power first) by the Durand–Kerner iteration. Approximate. */
export function numericRoots(coeffs: number[]): Complex[] {
  const n = coeffs.length - 1;
  if (n < 1) return [];
  const a = coeffs.map((x) => x / coeffs[0]);
  const rad = 1 + Math.max(...a.slice(1).map(Math.abs));
  let z: Complex[] = Array.from({ length: n }, (_, k) => ({ re: rad * 0.7 * Math.cos(0.4 + (2 * Math.PI * k) / n), im: rad * 0.7 * Math.sin(0.4 + (2 * Math.PI * k) / n) }));
  const mul = (p: Complex, q: Complex): Complex => ({ re: p.re * q.re - p.im * q.im, im: p.re * q.im + p.im * q.re });
  const sub2 = (p: Complex, q: Complex): Complex => ({ re: p.re - q.re, im: p.im - q.im });
  const div = (p: Complex, q: Complex): Complex => { const d = q.re * q.re + q.im * q.im || 1e-300; return { re: (p.re * q.re + p.im * q.im) / d, im: (p.im * q.re - p.re * q.im) / d }; };
  for (let it = 0; it < 500; it++) {
    let delta = 0;
    z = z.map((zi, i) => {
      let pv: Complex = { re: a[0], im: 0 };
      for (let k = 1; k <= n; k++) pv = { ...mul(pv, zi), re: mul(pv, zi).re + a[k], im: mul(pv, zi).im };
      let den: Complex = { re: 1, im: 0 };
      z.forEach((zj, j) => { if (j !== i) den = mul(den, sub2(zi, zj)); });
      const step = div(pv, den);
      delta = Math.max(delta, Math.hypot(step.re, step.im));
      return sub2(zi, step);
    });
    if (delta < 1e-14) break;
  }
  return z.map((c) => ({ re: Math.abs(c.re) < 1e-10 ? 0 : c.re, im: Math.abs(c.im) < 1e-10 ? 0 : c.im })).sort((p, q) => p.re - q.re || p.im - q.im);
}

export interface EigenPair { value: Q | number; exact: boolean; algebraic: number; vectors: (Q[] | number[])[]; geometric: number }
export interface EigenResult { pairs: EigenPair[]; complex: { value: Complex; algebraic: number }[]; poly: Q[]; diagonalizable: boolean; exact: boolean }
export function eigenQ(A: Mx<Q>): EigenResult {
  const n = A.length;
  const poly = charpoly(QF, A);
  const { roots, rest } = rationalRoots(poly);
  const pairs: EigenPair[] = roots.map((r) => ({ value: r.value, exact: true, algebraic: r.mult, vectors: nullspace(QF, addM(QF, A, scaleM(QF, r.value, identity(QF, n)), -1)), geometric: 0 }));
  pairs.forEach((p) => { p.geometric = p.vectors.length; });
  const complex: EigenResult['complex'] = [];
  let allExact = true;
  if (rest.length > 1) {
    allExact = false;
    const rr = numericRoots(rest.map(qNum));
    const used = new Set<number>();
    rr.forEach((z, i) => {
      if (used.has(i)) return;
      if (Math.abs(z.im) < 1e-7) {
        const same = rr.map((w, j) => (!used.has(j) && Math.abs(w.im) < 1e-7 && Math.abs(w.re - z.re) < 1e-5 ? j : -1)).filter((j) => j >= 0);
        same.forEach((j) => used.add(j));
        const lam = rr.filter((_, j) => same.includes(j)).reduce((s, w) => s + w.re, 0) / same.length;
        const F = floatField(1e-7);
        const M = A.map((row, a) => row.map((x, b) => qNum(x) - (a === b ? lam : 0)));
        const vs = nullspaceTol(F, M);
        pairs.push({ value: lam, exact: false, algebraic: same.length, vectors: vs, geometric: vs.length });
      } else { used.add(i); complex.push({ value: z, algebraic: 1 }); }
    });
  }
  const real = pairs.reduce((s, p) => s + p.algebraic, 0);
  const diagonalizable = complex.length === 0 && real === n && pairs.every((p) => p.geometric === p.algebraic);
  pairs.sort((a, b) => (typeof a.value === 'number' ? a.value : qNum(a.value)) - (typeof b.value === 'number' ? b.value : qNum(b.value)));
  return { pairs, complex, poly, diagonalizable, exact: allExact };
}
/** Null space of a matrix of doubles, with a looser tolerance (for eigenvectors of eigenvalues found numerically); vectors are scaled to length 1. */
function nullspaceTol(F: Field<number>, A: Mx<number>): number[][] {
  const scale = Math.max(1, ...A.flat().map(Math.abs));
  const G = floatField(1e-7 * scale);
  const vs = nullspace(G, A);
  void F;
  return vs.map((v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); });
}

// ---- orthogonality, QR, SVD, least squares ------------------------------------------------------------------------------------------------
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
/** Gram–Schmidt on the columns of A: the exact orthogonal basis (not normalised), and the orthonormal one in doubles. Dependent columns are dropped. */
export function gramSchmidt(A: Mx<Q>): { orthogonal: Q[][]; orthonormal: number[][]; dropped: number[] } {
  const cols = transpose(A);
  const ortho: Q[][] = [], dropped: number[] = [];
  cols.forEach((v, idx) => {
    let w = v.slice();
    for (const u of ortho) {
      const uu = u.reduce((s, x) => qadd(s, qmul(x, x)), QF.zero);
      const vu = w.reduce((s, x, i) => qadd(s, qmul(x, u[i])), QF.zero);
      const f = qdiv(vu, uu);
      w = w.map((x, i) => qsub(x, qmul(f, u[i])));
    }
    if (w.every((x) => x.n === 0n)) dropped.push(idx); else ortho.push(w);
  });
  const orthonormal = ortho.map((u) => { const f = u.map(qNum); const n = Math.hypot(...f); return f.map((x) => x / n); });
  return { orthogonal: ortho, orthonormal, dropped };
}
/** A = QR with orthonormal Q (m×k) and upper-triangular R (k×n), by Gram–Schmidt with re-orthogonalisation. Doubles. */
export function qrM(A: Mx<number>): { Q: Mx<number>; R: Mx<number> } {
  const m = A.length, n = A[0]?.length ?? 0;
  const cols = transpose(A);
  const Qc: number[][] = [];
  const R: number[][] = Array.from({ length: Math.min(m, n) }, () => Array.from({ length: n }, () => 0));
  cols.forEach((v, j) => {
    let w = v.slice();
    for (let pass = 0; pass < 2; pass++) Qc.forEach((q, i) => { const c = dot(q, w); if (pass === 0 && i < R.length) R[i][j] += c; else if (i < R.length) R[i][j] += c; w = w.map((x, k) => x - c * q[k]); });
    const nrm = Math.hypot(...w);
    if (Qc.length < Math.min(m, n) && nrm > 1e-10 * Math.max(1, Math.hypot(...v))) { R[Qc.length][j] = nrm; Qc.push(w.map((x) => x / nrm)); }
  });
  return { Q: transpose(Qc), R };
}
/** Eigen-decomposition of a symmetric matrix by cyclic Jacobi rotations: eigenvalues descending, eigenvectors as columns. */
export function jacobiEigen(S: Mx<number>): { values: number[]; vectors: Mx<number> } {
  const n = S.length;
  const A = clone(S), V = identity(floatField(), n);
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
    if (off < 1e-26) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const kp = A[k][p], kq = A[k][q]; A[k][p] = c * kp - s * kq; A[k][q] = s * kp + c * kq; }
      for (let k = 0; k < n; k++) { const pk = A[p][k], qk = A[q][k]; A[p][k] = c * pk - s * qk; A[q][k] = s * pk + c * qk; }
      for (let k = 0; k < n; k++) { const kp = V[k][p], kq = V[k][q]; V[k][p] = c * kp - s * kq; V[k][q] = s * kp + c * kq; }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[b][b] - A[a][a]);
  return { values: order.map((i) => A[i][i]), vectors: V.map((row) => order.map((i) => row[i])) };
}
/** Thin singular value decomposition A = U Σ Vᵀ (doubles). Singular values descending; only non-zero ones are kept in U and V. */
export function svdM(A: Mx<number>): { U: Mx<number>; S: number[]; V: Mx<number> } {
  const m = A.length, n = A[0]?.length ?? 0;
  const AtA = mulM(floatField(), transpose(A), A);
  const { values, vectors } = jacobiEigen(AtA);
  const top = Math.max(0, ...values);
  const keep = values.map((v, i) => (v > 1e-12 * Math.max(1, top) ? i : -1)).filter((i) => i >= 0);
  const S = keep.map((i) => Math.sqrt(values[i]));
  const V = vectors.map((row) => keep.map((i) => row[i]));
  const U = Array.from({ length: m }, (_, r) => keep.map((i, k) => { let s = 0; for (let c = 0; c < n; c++) s += A[r][c] * vectors[c][i]; return s / S[k]; }));
  return { U, S, V };
}
/** Minimum-norm least-squares solution through the SVD pseudo-inverse (also valid when the columns are dependent). */
export function pinvSolve(A: Mx<number>, b: number[]): number[] {
  const { U, S, V } = svdM(A);
  const n = A[0]?.length ?? 0;
  const x = Array.from({ length: n }, () => 0);
  S.forEach((s, k) => { const c = U.reduce((acc, row, i) => acc + row[k] * b[i], 0) / s; for (let j = 0; j < n; j++) x[j] += c * V[j][k]; });
  return x;
}

// ---- entries: reading a cell (a NES row) as an exact rational or a double -----------------------------------------------------------------------------
/** Evaluates a row exactly when it only contains numbers, + − × ÷, fractions, whole powers, parentheses and perfect-square roots. Otherwise null. */
export function exactOfRow(row: Row): Q | null {
  let p = 0;
  const peek = () => row[p];
  const isOp = (...v: string[]) => peek()?.t === 'op' && v.includes(peek().v ?? '');
  const sum = (): Q | null => { let l = term(); while (l && isOp('+', '−', '-')) { const minus = peek().v !== '+'; p++; const r = term(); l = r ? (minus ? qsub(l, r) : qadd(l, r)) : null; } return l; };
  const term = (): Q | null => {
    let l = unary();
    for (;;) {
      if (!l) return null;
      if (isOp('×', '·', '*')) { p++; const r = unary(); l = r ? qmul(l, r) : null; }
      else if (isOp('÷', '/')) { p++; const r = unary(); if (!r || r.n === 0n) return null; l = qdiv(l, r); }
      else if (p < row.length && peek().t !== 'op') { const r = unary(); l = r ? qmul(l, r) : null; }
      else return l;
    }
  };
  const unary = (): Q | null => { if (isOp('−', '-')) { p++; const v = unary(); return v ? qneg(v) : null; } if (isOp('+')) { p++; return unary(); } return atom(); };
  const atom = (): Q | null => {
    const n = row[p++];
    if (!n) return null;
    switch (n.t) {
      case 'num': return qFromDecimal(n.v ?? '');
      case 'frac': { const a = exactOfRow(n.s?.n ?? []), b = exactOfRow(n.s?.d ?? []); return a && b && b.n !== 0n ? qdiv(a, b) : null; }
      case 'group': return (n.a?.o ?? '(') === '(' || n.a?.o === '[' || n.a?.o === '{' ? exactOfRow(n.s?.x ?? []) : null;
      case 'pow': {
        const b = exactOfRow(n.s?.b ?? []), e = exactOfRow(n.s?.e ?? []);
        if (!b || !e || e.d !== 1n || babs(e.n) > 400n) return null;
        let r = QF.one; for (let i = 0n; i < babs(e.n); i++) r = qmul(r, b);
        return e.n < 0n ? (r.n === 0n ? null : qdiv(QF.one, r)) : r;
      }
      case 'root': {
        if (n.s?.n) return null;
        const x = exactOfRow(n.s?.x ?? []); if (!x || x.n < 0n) return null;
        const sn = isqrt(x.n), sd = isqrt(x.d);
        return sn * sn === x.n && sd * sd === x.d ? mkQ(sn, sd) : null;
      }
      default: return null;
    }
  };
  if (!row.length) return null;
  const v = sum();
  return p === row.length ? v : null;
}
const isqrt = (n: bigint): bigint => { if (n < 2n) return n; let x = BigInt(Math.floor(Math.sqrt(Number(n)))); while (x * x > n) x--; while ((x + 1n) * (x + 1n) <= n) x++; return x; };
/** A cell as a double (π, sin(2), √2 … are fine); throws for a symbol with no value. */
export function floatOfRow(row: Row): number {
  if (!row.length) return 0;
  const ast = nesToAst(row);
  const v = compile(ast)({ t: 0 });
  if (!Number.isFinite(v)) throw new LaError('An entry is not a finite number (it may contain a symbol with no value, or divide by zero).');
  return v;
}

// ---- NES output ------------------------------------------------------------------------------------------------------------------------------------
export const qRow = (q: Q): Row => {
  const neg = q.n < 0n, n = babs(q.n);
  const body: Row = q.d === 1n ? [num(String(n))] : [frac([num(String(n))], [num(String(q.d))])];
  return neg ? [op('−'), ...body] : body;
};
export const fRow = (v: number): Row => {
  if (!Number.isFinite(v)) return [id('NaN')];
  const r = Math.round(v), s = Math.abs(Math.abs(v - r) < 1e-9 ? r : v);
  const text = Math.abs(v - r) < 1e-9 ? String(Math.abs(r)) : String(Number(s.toPrecision(7)));
  const t = /e/.test(text) ? Number(text).toFixed(8).replace(/\.?0+$/, '') : text;
  return v < 0 && s !== 0 ? [op('−'), num(t)] : [num(t)];
};
export const matNode = <T>(A: Mx<T>, cell: (x: T) => Row, delim = '['): Node => matrix(A.length, A[0]?.length ?? 0, A.flat().map(cell), delim);
export const vecNode = <T>(v: T[], cell: (x: T) => Row, delim = '['): Node => { const n = matrix(v.length, 1, v.map(cell), delim); n.a = { ...n.a, k: 'vec' }; return n; };
export const eqRow = (lhs: Row, rhs: Row): Row => [...lhs, op('='), ...rhs];
/** Polynomial in λ from coefficients (highest power first). */
export function polyRow(c: Q[]): Row {
  const out: Row = [];
  const n = c.length - 1;
  c.forEach((a, i) => {
    if (a.n === 0n) return;
    const k = n - i;
    const mag = a.n < 0n ? qneg(a) : a;
    if (out.length) out.push(op(a.n < 0n ? '−' : '+')); else if (a.n < 0n) out.push(op('−'));
    const one = mag.n === 1n && mag.d === 1n;
    if (k === 0) out.push(...qRow(mag)); else {
      if (!one) out.push(...(mag.d === 1n ? [num(String(mag.n))] : [group(qRow(mag))]));
      out.push(k === 1 ? id('λ') : pow([id('λ')], [num(String(k))]));
    }
  });
  return out.length ? out : [num('0')];
}
export const lambdaEq = (value: Row): Row => [id('λ'), op('='), ...value];
export const piConst = () => cst('π');

// ---- elementary row operations ------------------------------------------------------------------------------------------------------------------
/** Applies "swap 1 2", "scale 2 1/3" and "add 2 1 -3" (row 2 += −3·row 1), one per line, to an exact matrix. Rows are numbered from 1. */
export function applyRowOps(A: Mx<Q>, text: string): { result: Mx<Q>; log: string[] } {
  let M = clone(A);
  const log: string[] = [];
  const rd = (s: string) => { const q = s.includes('/') ? (() => { const [a, b] = s.split('/'); return mkQ(BigInt(a), BigInt(b)); })() : qFromDecimal(s.replace('−', '-').replace(/^-/, '')); if (!q) throw new LaError(`“${s}” isn’t a number.`); return s.trim().startsWith('-') || s.trim().startsWith('−') ? qneg(q) : q; };
  const row = (s: string) => { const i = Number(s) - 1; if (!Number.isInteger(i) || i < 0 || i >= M.length) throw new LaError(`There is no row ${s}; this matrix has ${M.length} row${M.length === 1 ? '' : 's'}.`); return i; };
  for (const line of text.split(/[\n;]/).map((l) => l.trim()).filter(Boolean)) {
    const t = line.split(/\s+/);
    if (t[0] === 'swap' && t.length === 3) { const a = row(t[1]), b = row(t[2]); [M[a], M[b]] = [M[b], M[a]]; log.push(`R${a + 1} ↔ R${b + 1}`); }
    else if (t[0] === 'scale' && t.length === 3) { const a = row(t[1]), s = rd(t[2]); if (s.n === 0n) throw new LaError('A row can’t be scaled by zero: that isn’t a reversible row operation.'); M[a] = M[a].map((x) => qmul(x, s)); log.push(`R${a + 1} ← ${qStr(s)}·R${a + 1}`); }
    else if (t[0] === 'add' && t.length === 4) { const a = row(t[1]), b = row(t[2]), s = rd(t[3]); if (a === b) throw new LaError('Add a multiple of a different row.'); M[a] = M[a].map((x, j) => qadd(x, qmul(s, M[b][j]))); log.push(`R${a + 1} ← R${a + 1} + ${qStr(s)}·R${b + 1}`); }
    else throw new LaError(`I don’t understand “${line}”. Use: swap 1 2 · scale 2 1/3 · add 2 1 -3`);
  }
  M = M.map((r) => r.slice());
  return { result: M, log };
}
