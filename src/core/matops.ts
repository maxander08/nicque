// More operations of the Linear Algebra Engine on matrices: powers, Hadamard and Kronecker products, minors, cofactors and the adjugate,
// the pseudo-inverse, matrix norms and the condition number, a classification of the matrix, Cholesky, definiteness and Cramer's rule.
// Written once for exact (Q) and approximate (number) arithmetic like the operations in linalgop.ts. Pure logic.
import { id, num, op, type Row } from '../nes/model';
import {
  LaError, QF, colspace, detM, eliminate, fRow, floatField, identity, inverseM, jacobiEigen, matNode, mulM, qNum, rankOf, svdM, transpose, vecNode,
  type Field, type Mx, type Q,
} from './linearalgebra';
import { radical } from './vecops';
import type { LaLine } from './linalgop';

export const MATRIX_EXTRA = ['power', 'hadamard', 'kronecker', 'minors', 'cofactors', 'adjugate', 'pinv', 'mnorm', 'cond', 'properties', 'cholesky', 'definite', 'cramer'] as const;
export type MatExtra = (typeof MATRIX_EXTRA)[number];
export const isMatExtra = (o: string): o is MatExtra => (MATRIX_EXTRA as readonly string[]).includes(o);

export interface MatCtx<T> {
  F: Field<T>; cell: (x: T) => Row; A: Mx<T>; B?: Mx<T>; Af: Mx<number>; rows: number; cols: number; bCols: number; bRows: number; scalar: string;
  lines: LaLine[]; out: (r: Row, v?: number | null) => void;
}

const eyeCheck = <T>(F: Field<T>, M: Mx<T>) => M.every((r, i) => r.every((x, j) => F.eq(x, i === j ? F.one : F.zero)));

export function matExtra<T>(op_: MatExtra, c: MatCtx<T>): string {
  const { F, cell, A, lines, out } = c, exact = !F.float;
  const M = (m: Mx<T>) => matNode(m, cell);
  const L = (k: string, row: Row) => lines.push({ k, row });
  const Tx = (k: string | undefined, text: string) => lines.push(k ? { k, text } : { text });
  const ints = (n: number): Row => [num(String(n))];
  const square = (what: string) => { if (c.rows !== c.cols) throw new LaError(`${what} needs a square matrix, but this one is ${c.rows}×${c.cols}.`); };
  const needB = () => { if (!c.B) throw new LaError('This operation needs a second matrix or vector.'); return c.B; };
  const minor = (i: number, j: number): T => detM(F, A.filter((_, r) => r !== i).map((r) => r.filter((_, k) => k !== j)));
  const cof = (i: number, j: number): T => ((i + j) % 2 ? F.neg(minor(i, j)) : minor(i, j));
  switch (op_) {
    case 'power': {
      square('A power');
      const e = Number(c.scalar.trim().replace('−', '-'));
      if (!Number.isInteger(e) || Math.abs(e) > 1000) throw new LaError('The exponent has to be a whole number between −1000 and 1000 (type it in the Scalar setting).');
      let base = e < 0 ? inverseM(F, A) : A, r = identity(F, c.rows), k = Math.abs(e);
      while (k > 0) { if (k & 1) r = mulM(F, r, base); k >>= 1; if (k) base = mulM(F, base, base); }
      L('Exponent n', fRow(e)); L('Power Aⁿ', [M(r)]);
      if (e < 0) Tx(undefined, 'A negative power is the power of the inverse matrix.');
      out([M(r)]); return 'A^n';
    }
    case 'hadamard': {
      const B = needB(); if (c.rows !== c.bRows || c.cols !== c.bCols) throw new LaError(`The Hadamard product needs matrices of the same size: ${c.rows}×${c.cols} and ${c.bRows}×${c.bCols}.`);
      const R = A.map((r, i) => r.map((x, j) => F.mul(x, B[i][j])));
      L('Hadamard product (entry by entry)', [M(R)]); out([M(R)]); return 'A∘B';
    }
    case 'kronecker': {
      const B = needB(); if (c.rows * c.bRows * c.cols * c.bCols > 40000) throw new LaError('The Kronecker product would be too large.');
      const R: Mx<T> = Array.from({ length: c.rows * c.bRows }, (_, i) => Array.from({ length: c.cols * c.bCols }, (_, j) => F.mul(A[Math.floor(i / c.bRows)][Math.floor(j / c.bCols)], B[i % c.bRows][j % c.bCols])));
      L('Kronecker product', [M(R)]); L('Size', [num(String(R.length)), op('×'), num(String(R[0]?.length ?? 0))]); Tx(undefined, 'Block (i, j) is aᵢⱼ times the whole matrix B.');
      out([M(R)]); return 'A⊗B';
    }
    case 'minors': case 'cofactors': case 'adjugate': {
      square('The minors'); if (c.rows < 2) throw new LaError('Minors need a matrix of at least 2 × 2.'); if (c.rows > 9) throw new LaError('Minors, cofactors and the adjugate are computed for matrices up to 9 × 9.');
      const Mi: Mx<T> = A.map((r, i) => r.map((_, j) => minor(i, j))), Co: Mx<T> = A.map((r, i) => r.map((_, j) => cof(i, j)));
      if (op_ === 'minors') { L('Matrix of minors', [M(Mi)]); out([M(Mi)]); return 'minors'; }
      L('Matrix of cofactors', [M(Co)]);
      if (op_ === 'cofactors') { Tx(undefined, 'Each cofactor is the minor with the sign (−1)^(i+j).'); out([M(Co)]); return 'cof'; }
      const adj = transpose(Co), d = detM(F, A);
      L('Adjugate (transpose of the cofactors)', [M(adj)]);
      Tx('Check: A · adj(A) = det(A) · I', eyeCheck(F, mulM(F, A, adj).map((r) => r.map((x) => (F.isZero(d) ? x : F.div(x, d))))) || F.isZero(d) ? (exact ? 'Verified exactly.' : 'Verified within the tolerance.') : 'Not verified.');
      if (!F.isZero(d)) L('Inverse = adj(A) / det(A)', [M(adj.map((r) => r.map((x) => F.div(x, d))))]); else Tx(undefined, 'The determinant is 0, so there is no inverse.');
      out([M(adj)]); return 'adj';
    }
    case 'pinv': {
      const r = rankOf(F, A); if (r === 0) { const Z = transpose(A).map((row) => row.map(() => F.zero)); L('Pseudo-inverse', [M(Z)]); out([M(Z)]); return 'pinv'; }
      const Cc = transpose(colspace(F, A)), E = eliminate(F, A, true).R.slice(0, r);
      const Ct = transpose(Cc), Et = transpose(E);
      const P = mulM(F, mulM(F, mulM(F, Et, inverseM(F, mulM(F, E, Et))), inverseM(F, mulM(F, Ct, Cc))), Ct);
      L('Pseudo-inverse A⁺ (Moore–Penrose)', [M(P)]); L('Rank', ints(r));
      const APA = mulM(F, mulM(F, A, P), A), same = APA.every((row, i) => row.every((x, j) => F.eq(x, A[i][j])));
      Tx('Check: A A⁺ A = A', same ? (exact ? 'Verified exactly.' : 'Verified within the tolerance.') : 'Not verified.');
      Tx(undefined, 'Computed from a full-rank factorisation A = C F: A⁺ = Fᵀ (F Fᵀ)⁻¹ (Cᵀ C)⁻¹ Cᵀ.');
      out([M(P)]); return 'pinv';
    }
    case 'mnorm': {
      const abs = (x: T): T => (F.abs(x) === 0 ? F.zero : qNumOr(F, x) < 0 ? F.neg(x) : x);
      const colSums = transpose(A).map((col) => col.reduce((s, x) => F.add(s, abs(x)), F.zero)), rowSums = A.map((row) => row.reduce((s, x) => F.add(s, abs(x)), F.zero));
      const max = (xs: T[]) => xs.reduce((m, x) => (qNumOr(F, x) > qNumOr(F, m) ? x : m), F.zero);
      const sq = A.flat().reduce((s, x) => F.add(s, F.mul(x, x)), F.zero);
      const fro = exact ? radical(sq as unknown as Q, QF.one) : { row: fRow(Math.sqrt(qNumOr(F, sq))), value: Math.sqrt(qNumOr(F, sq)) };
      L('1-norm (largest column sum)', cell(max(colSums))); L('∞-norm (largest row sum)', cell(max(rowSums)));
      L('Frobenius norm', exact ? radicalOf(sq as unknown as Q) : fro.row);
      const sv = svdM(c.Af).S; const two = sv[0] ?? 0;
      L('Spectral norm (largest singular value)', fRow(Number(two.toPrecision(10)))); Tx(undefined, 'The spectral norm is computed in floating point (approximate).');
      out(cell(max(colSums)), qNumOr(F, max(colSums))); return 'norm';
    }
    case 'cond': {
      square('The condition number');
      const sv = svdM(c.Af).S, full = sv.length === c.rows;
      L('Largest singular value', fRow(Number((sv[0] ?? 0).toPrecision(10)))); L('Smallest singular value', fRow(Number((full ? sv[sv.length - 1] : 0).toPrecision(10))));
      if (!full || !(sv[sv.length - 1] > 0)) { Tx('Condition number', 'Infinite: the matrix is singular.'); out([id('∞')]); return 'cond'; }
      const k = sv[0] / sv[sv.length - 1];
      L('Condition number κ₂ = σmax / σmin', fRow(Number(k.toPrecision(10)))); Tx(undefined, k > 1e8 ? 'The matrix is badly conditioned: small changes in the data change the solution a lot.' : 'The matrix is well conditioned.');
      Tx(undefined, 'Approximate: computed in floating point.'); out(fRow(Number(k.toPrecision(10))), k); return 'cond';
    }
    case 'properties': {
      const sq = c.rows === c.cols, n = c.rows;
      const yn = (k: string, b: boolean) => Tx(k, b ? 'Yes' : 'No');
      L('Size', [num(String(c.rows)), op('×'), num(String(c.cols))]); L('Rank', ints(rankOf(F, A)));
      yn('Square', sq);
      yn('Zero matrix', A.every((r) => r.every((x) => F.isZero(x))));
      if (sq) {
        const At = transpose(A), eq = (X: Mx<T>, Y: Mx<T>) => X.every((r, i) => r.every((x, j) => F.eq(x, Y[i][j])));
        const I = identity(F, n), A2 = mulM(F, A, A);
        const d = detM(F, A);
        yn('Identity matrix', eq(A, I)); yn('Diagonal', A.every((r, i) => r.every((x, j) => i === j || F.isZero(x))));
        yn('Upper triangular', A.every((r, i) => r.every((x, j) => j >= i || F.isZero(x)))); yn('Lower triangular', A.every((r, i) => r.every((x, j) => j <= i || F.isZero(x))));
        const symm = eq(A, At); yn('Symmetric', symm); yn('Skew-symmetric', eq(A, At.map((r) => r.map((x) => F.neg(x)))));
        yn('Orthogonal (Aᵀ A = I)', eq(mulM(F, At, A), I)); yn('Invertible (det ≠ 0)', !F.isZero(d)); yn('Idempotent (A² = A)', eq(A2, A)); yn('Involutory (A² = I)', eq(A2, I));
        let P = A, nil = false; for (let k = 1; k <= n; k++) { if (P.every((r) => r.every((x) => F.isZero(x)))) { nil = true; break; } P = mulM(F, P, A); }
        yn('Nilpotent', nil);
        let pd = symm; for (let k = 1; k <= n && pd; k++) { const dk = detM(F, A.slice(0, k).map((r) => r.slice(0, k))); if (qNumOr(F, dk) <= 0) pd = false; }
        yn('Positive definite', pd);
        L('Trace', cell(A.reduce((s, r, i) => F.add(s, r[i]), F.zero))); L('Determinant', cell(d));
      }
      out([num(String(rankOf(F, A)))], rankOf(F, A)); return 'props';
    }
    case 'cholesky': {
      square('The Cholesky factorisation');
      const n = c.rows, Af = c.Af;
      if (!Af.every((r, i) => r.every((x, j) => Math.abs(x - Af[j][i]) <= 1e-9 * Math.max(1, Math.abs(x))))) throw new LaError('The Cholesky factorisation needs a symmetric matrix.');
      const Lm: number[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
      for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
        let s = Af[i][j]; for (let k = 0; k < j; k++) s -= Lm[i][k] * Lm[j][k];
        if (i === j) { if (s <= 1e-12) throw new LaError('The matrix is not positive definite, so it has no Cholesky factorisation.'); Lm[i][i] = Math.sqrt(s); } else Lm[i][j] = s / Lm[j][j];
      }
      const G = floatField(), rec = mulM(G, Lm, transpose(Lm)), err = Math.max(...rec.map((r, i) => Math.max(...r.map((x, j) => Math.abs(x - Af[i][j])))));
      L('L (lower triangular)', [matNode(Lm, fRow)]); L('Lᵀ', [matNode(transpose(Lm), fRow)]); L('Largest error of L Lᵀ − A', fRow(Number(err.toPrecision(3))));
      Tx(undefined, 'Approximate: the diagonal of L needs square roots.');
      out([matNode(Lm, fRow), op('·'), matNode(transpose(Lm), fRow)]); return 'chol';
    }
    case 'definite': {
      square('Definiteness');
      const Af = c.Af; if (!Af.every((r, i) => r.every((x, j) => Math.abs(x - Af[j][i]) <= 1e-9 * Math.max(1, Math.abs(x))))) { Tx('Result', 'Not symmetric: definiteness is defined here for symmetric matrices.'); out([id('n/a')]); return 'def'; }
      const ev = jacobiEigen(Af).values, tol = 1e-9 * Math.max(1, ...ev.map(Math.abs));
      const pos = ev.every((x) => x > tol), neg = ev.every((x) => x < -tol), psd = ev.every((x) => x >= -tol), nsd = ev.every((x) => x <= tol);
      const kind = pos ? 'Positive definite: every eigenvalue is positive.' : neg ? 'Negative definite: every eigenvalue is negative.' : psd ? 'Positive semidefinite: no eigenvalue is negative, and at least one is 0.' : nsd ? 'Negative semidefinite: no eigenvalue is positive, and at least one is 0.' : 'Indefinite: there are eigenvalues of both signs.';
      L('Eigenvalues', ev.flatMap((x, i) => [...(i ? [op(',')] : []), ...fRow(Number(x.toPrecision(8)))])); Tx('Result', kind);
      if (exact) { const minors = A.map((_, k) => detM(F, A.slice(0, k + 1).map((r) => r.slice(0, k + 1)))); L('Leading principal minors (Sylvester)', minors.flatMap((x, i) => [...(i ? [op(',')] : []), ...cell(x)])); }
      Tx(undefined, 'The eigenvalues are approximate; the minors are exact.');
      out([id(pos ? 'PD' : neg ? 'ND' : psd ? 'PSD' : nsd ? 'NSD' : 'indef')]); return 'def';
    }
    case 'cramer': {
      square("Cramer's rule"); const B = needB(); if (B.length !== c.rows) throw new LaError(`The right-hand side has ${B.length} entries, but the system has ${c.rows} equations.`);
      const d = detM(F, A); L('det(A)', cell(d));
      if (F.isZero(d)) { Tx('Result', 'det(A) = 0: Cramer’s rule does not apply. The system has no solution or infinitely many.'); out([num('∅')]); return 'cramer'; }
      const xs = A.map((_, i) => { const Ai = A.map((r, k) => r.map((x, j) => (j === i ? B[k][0] : x))); const di = detM(F, Ai); L(`det(A${'₁₂₃₄₅₆₇₈₉'[i] ?? i + 1})`, cell(di)); return F.div(di, d); });
      L('Solution xᵢ = det(Aᵢ) / det(A)', [vecNode(xs, cell)]); Tx(undefined, 'Aᵢ is A with its i-th column replaced by b.');
      out([vecNode(xs, cell)]); return 'x';
    }
  }
}

/** The value of an entry as a double (exact or not). */
function qNumOr<T>(F: Field<T>, x: T): number { return F.float ? (x as unknown as number) : qNum(x as unknown as Q); }
const radicalOf = (S: Q): Row => radical(QF.one, S).row;

