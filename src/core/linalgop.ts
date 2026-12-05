// The operations of the Linear Algebra Engine: reads the matrices and vectors the user wrote (NES cells), picks exact or approximate
// arithmetic, runs the chosen operation from linearalgebra.ts and describes the result as NES, line by line. Pure logic.

import { fromPlain } from '../nes/convert';
import { id, matrix, num, op, sub, type Row } from '../nes/model';
import { gridOf, isNesObject, isObjectRow } from './nesobject';
import { isDec, toPlain } from './decimal';
import {
  LaError, QF, addM, applyRowOps, charpoly, colspace, detM, eigenQ, eliminate, exactOfRow, fRow, floatField, floatOfRow, gramSchmidt, identity, inverseM, lambdaEq, luM, matNode, mulM, mkQ, nullspace,
  pinvSolve, polyRow, qFromDecimal, qNum, qRow, qrM, qsub, rankOf, rowspace, scaleM, solveSystem, svdM, traceM, transpose, vecNode, type EigenPair, type Field, type Mx, type Q,
} from './linearalgebra';
import { isMatExtra, matExtra, type MatExtra } from './matops';
import { runVec, type VecSpec } from './vecops';

export type LaOp = 'add' | 'subtract' | 'multiply' | 'scalar' | 'transpose' | 'det' | 'inverse' | 'rank' | 'trace' | 'ref' | 'rref' | 'rowop' | 'solve' | 'nullspace' | 'colspace' | 'rowspace' | 'independence'
  | 'eigen' | 'charpoly' | 'diagonalize' | 'lu' | 'qr' | 'svd' | 'leastsquares' | 'gramschmidt' | 'projection' | 'changebasis' | MatExtra;
export const LA_OPS: [LaOp, string][] = [
  ['add', 'Add (A + B)'], ['subtract', 'Subtract (A − B)'], ['multiply', 'Multiply (A · B)'], ['scalar', 'Scalar multiple (s · A)'], ['transpose', 'Transpose'], ['det', 'Determinant'], ['inverse', 'Inverse'], ['rank', 'Rank'], ['trace', 'Trace'],
  ['ref', 'Row echelon form (REF)'], ['rref', 'Reduced row echelon form (RREF)'], ['rowop', 'Elementary row operations'], ['solve', 'Solve A x = b'], ['nullspace', 'Null space (kernel)'], ['colspace', 'Column space (image)'], ['rowspace', 'Row space'],
  ['independence', 'Linear independence, span, basis'], ['eigen', 'Eigenvalues and eigenvectors'], ['charpoly', 'Characteristic polynomial'], ['diagonalize', 'Diagonalization'], ['lu', 'LU decomposition'], ['qr', 'QR decomposition'],
  ['svd', 'Singular value decomposition'], ['leastsquares', 'Least squares'], ['gramschmidt', 'Gram–Schmidt orthogonalization'], ['projection', 'Orthogonal projection'], ['changebasis', 'Change of basis'],
  ['power', 'Matrix power (Aⁿ)'], ['hadamard', 'Hadamard product (A ∘ B)'], ['kronecker', 'Kronecker product (A ⊗ B)'], ['minors', 'Matrix of minors'], ['cofactors', 'Matrix of cofactors'], ['adjugate', 'Adjugate (classical adjoint)'],
  ['pinv', 'Pseudo-inverse (Moore–Penrose)'], ['mnorm', 'Matrix norms'], ['cond', 'Condition number'], ['properties', 'Matrix properties (symmetric, orthogonal …)'], ['cholesky', 'Cholesky decomposition'], ['definite', 'Definiteness'], ['cramer', 'Cramer’s rule'],
];
export const NEEDS_B: LaOp[] = ['add', 'subtract', 'multiply', 'solve', 'leastsquares', 'projection', 'changebasis', 'hadamard', 'kronecker', 'cramer'];

export interface Item { name: string; rows: number; cols: number; cells: Row[]; vec?: boolean }
export const MAX_CELLS = 40000;
export function readItem(json: unknown): Item | null {
  if (typeof json !== 'string' || !json) return null;
  try {
    const d = JSON.parse(json) as Item;
    if (!d || typeof d.name !== 'string' || !Number.isInteger(d.rows) || !Number.isInteger(d.cols) || d.rows < 1 || d.cols < 1 || d.rows * d.cols > MAX_CELLS || !Array.isArray(d.cells)) return null;
    const cells = Array.from({ length: d.rows * d.cols }, (_, i) => (Array.isArray(d.cells[i]) ? d.cells[i] : []));
    return { name: d.name, rows: d.rows, cols: d.cols, cells, vec: !!d.vec };
  } catch { return null; }
}
export const writeItem = (it: Item) => JSON.stringify(it);
const nr = (s: string): Row => fromPlain(s).row;
export const defaultItem = (k: number): Item => {
  if (k === 1) return { name: 'A', rows: 2, cols: 2, cells: ['4', '1', '2', '3'].map(nr) };
  if (k === 2) return { name: 'b', rows: 2, cols: 1, cells: ['1', '2'].map(nr), vec: true };
  const name = itemName(k, false);
  return { name, rows: 2, cols: 2, cells: ['1', '0', '0', '1'].map(nr) };
};
/** A, B, C … for matrices and u, v, w … for vectors, skipping names already taken. */
export function itemName(k: number, vec: boolean, taken: string[] = []): string {
  const pool = vec ? 'uvwxyz'.split('') : 'ABCDEFGHJKLMNPQRSTUVWXYZ'.split('');
  for (const n of pool) if (!taken.includes(n)) return n;
  for (let i = 1; ; i++) { const n = `${vec ? 'v' : 'M'}${i}`; if (!taken.includes(n)) return n; }
  void k;
}
/** From a Base Data Matrix or Vector (a list of rows of numbers, or a list of numbers). */
export function itemFromData(name: string, v: unknown): Item | null {
  if (isNesObject(v)) {
    // an NES object keeps its own entries (fractions, roots, π …); a vector stays a vector
    const g = gridOf(v);
    if (g) return g.rows * g.cols > MAX_CELLS ? null : { name, rows: g.rows, cols: g.cols, cells: g.cells, ...(g.vec ? { vec: true } : {}) };
    const row = v.nes?.length === 1 ? v.nes[0] : undefined;
    return row && row.length && !isObjectRow(row) ? { name, rows: 1, cols: 1, cells: [row] } : null;
  }
  const cellOf = (x: unknown): Row | null => {
    if (typeof x === 'number' && Number.isFinite(x)) return nr(String(x).includes('e') ? x.toFixed(12).replace(/\.?0+$/, '') : String(x));
    if (isDec(x)) return nr(toPlain(x));
    if (typeof x === 'string' && x.trim() !== '' && qFromDecimal(x.trim().replace(/^-/, '')) ) return nr(x.trim());
    return null;
  };
  if (!Array.isArray(v) || !v.length) return null;
  if (v.every((x) => !Array.isArray(x))) { const cells = v.map(cellOf); return cells.every(Boolean) ? { name, rows: v.length, cols: 1, cells: cells as Row[], vec: true } : null; }
  const c = Array.isArray(v[0]) ? v[0].length : 0;
  if (!c || !v.every((r) => Array.isArray(r) && r.length === c)) return null;
  const cells = (v as unknown[][]).flat().map(cellOf);
  return cells.every(Boolean) ? { name, rows: v.length, cols: c, cells: cells as Row[] } : null;
}

export interface LaSpec {
  op: LaOp; items: Item[]; a: string; b: string; scalar: string; rowops: string; exact: boolean;
  /** Matrix operations (the default) or vector operations. */
  cat?: 'matrix' | 'vector';
  /** The vector operation and everything it reads, when `cat` is 'vector'. */
  vec?: VecSpec;
}
export interface LaLine { h?: string; k?: string; row?: Row; text?: string }
export interface LaOut { error?: string; lines: LaLine[]; main?: Row; value: number | null; data: unknown; approx: boolean; short: string }

interface Loaded { Q?: Mx<Q>; F: Mx<number>; exact: boolean; rows: number; cols: number; name: string }
function load(it: Item, wantExact: boolean): Loaded {
  const exactCells = it.cells.map((c) => (c.length ? exactOfRow(c) : QF.zero));
  const allExact = exactCells.every((q) => q !== null);
  const F: Mx<number> = Array.from({ length: it.rows }, () => []);
  let Q: Mx<Q> | undefined = allExact && wantExact ? Array.from({ length: it.rows }, () => []) : undefined;
  it.cells.forEach((c, i) => {
    const r = Math.floor(i / it.cols);
    const q = exactCells[i];
    F[r].push(q ? qNum(q) : floatOfRow(c));
    if (Q) Q[r].push(q!);
  });
  return { Q, F, exact: !!Q, rows: it.rows, cols: it.cols, name: it.name };
}

const colOf = <T>(A: Mx<T>, j: number) => A.map((r) => r[j]);

export function runLinAlg(spec: LaSpec): LaOut {
  try { return run(spec); } catch (e) {
    if (e instanceof LaError) return { error: e.message, lines: [], value: null, data: undefined, approx: false, short: '' };
    const msg = e instanceof Error ? e.message : String(e);
    return { error: msg, lines: [], value: null, data: undefined, approx: false, short: '' };
  }
}

function run(spec: LaSpec): LaOut {
  if (spec.cat === 'vector' && spec.vec) {
    const r = runVec(spec.vec);
    return { ...r, lines: r.lines.filter((l) => l.text !== ''), data: r.main ? numbersOf(r.main) : undefined };
  }
  const find = (n: string) => spec.items.find((x) => x.name === n) ?? spec.items[0];
  if (!spec.items.length) throw new LaError('Add a matrix first.');
  const aItem = find(spec.a), bItem = NEEDS_B.includes(spec.op) ? find(spec.b) : undefined;
  if (NEEDS_B.includes(spec.op) && spec.items.length < 2 && spec.op !== 'multiply') throw new LaError('This operation needs a second matrix or vector: add one.');
  const A0 = load(aItem, spec.exact), B0 = bItem ? load(bItem, spec.exact) : undefined;
  const exact = !!A0.Q && (!B0 || !!B0.Q);
  const lines: LaLine[] = [];
  let main: Row | undefined, value: number | null = null, data: unknown, short = '';
  const approxNote = () => lines.push({ text: exact ? '' : 'Approximate: computed in floating point.' });
  const out = (r: Row, v: number | null = null) => { main = r; value = v; };

  if (exact) {
    const F = QF, A = A0.Q!, B = B0?.Q;
    short = body(F, qRow, A, B, A0, B0, spec, lines, out);
  } else {
    const F = floatField(1e-9);
    short = body(F, fRow, A0.F, B0?.F, A0, B0, spec, lines, out);
    if (spec.exact) lines.unshift({ text: 'Some entries are not exact rational numbers (they contain π, a root, a function …), so this was computed in floating point.' });
    approxNote();
  }
  // data output: the matrix result as a list of rows of numbers (the Base Data format)
  data = main ? numbersOf(main) : undefined;
  const approx = !exact || lines.some((l) => /pproximate/.test(l.text ?? ''));
  return { lines: lines.filter((l) => l.text !== ''), main, value, data, approx, short };
}

/** The numbers inside a result row, as the Base Data modules hold them: a matrix → rows, a vector → a list, a scalar → itself. */
function numbersOf(row: Row): unknown {
  const n = row[0];
  const cellNum = (r: Row): number | null => { try { return floatOfRow(r); } catch { return null; } };
  if (row.length === 1 && n?.t === 'matrix') {
    const R = Number(n.a?.r), C = Number(n.a?.c);
    const rows: (number | null)[][] = [];
    for (let i = 0; i < R; i++) { const r: (number | null)[] = []; for (let j = 0; j < C; j++) r.push(cellNum(n.s?.[`${i},${j}`] ?? [])); rows.push(r); }
    if (rows.some((r) => r.some((x) => x === null))) return undefined;
    return n.a?.k === 'vec' ? rows.map((r) => r[0]) : rows;
  }
  return undefined;
}

type RowOf<T> = (x: T) => Row;
/** One operation, written once for exact (Q) and approximate (number) arithmetic. Returns the short text for the node's title row. */
function body<T>(F: Field<T>, cell: RowOf<T>, A: Mx<T>, B: Mx<T> | undefined, A0: Loaded, B0: Loaded | undefined, spec: LaSpec, lines: LaLine[], out: (r: Row, v?: number | null) => void): string {
  const exact = !F.float;
  const M = (m: Mx<T>) => matNode(m, cell);
  const V = (v: T[]) => vecNode(v, cell);
  const mat = (k: string, m: Mx<T>) => { lines.push({ k, row: [M(m)] }); };
  const mats = (k: string, vs: T[][], asCols = true) => { vs.forEach((v, i) => lines.push({ k: i === 0 ? k : undefined, row: [V(v)] })); void asCols; };
  const eqn = (lhs: Row, rhs: Row): Row => [...lhs, op('='), ...rhs];
  const needB = () => { if (!B || !B0) throw new LaError('This operation needs a second matrix or vector.'); return B; };
  const ncell = (n: number): Row => [num(String(n))];
  const real = (x: T) => F.num(x);

  switch (spec.op) {
    case 'add': case 'subtract': {
      const R = addM(F, A, needB(), spec.op === 'add' ? 1 : -1);
      lines.push({ k: spec.op === 'add' ? 'Sum' : 'Difference', row: [M(R)] }); out([M(R)]); return spec.op === 'add' ? 'A + B' : 'A − B';
    }
    case 'multiply': {
      const Bm = B ?? A; const R = mulM(F, A, Bm);
      lines.push({ k: 'Product', row: [M(R)] }); lines.push({ k: 'Size', row: [num(String(R.length)), op('×'), num(String(R[0]?.length ?? 0))] }); out([M(R)]); return 'A · B';
    }
    case 'scalar': {
      const sRow = nr(spec.scalar);
      const q = exactOfRow(sRow);
      let s: T;
      if (exact) { if (!q) throw new LaError('In exact mode the scalar has to be a rational number.'); s = q as unknown as T; } else s = floatOfRow(sRow) as unknown as T;
      const R = scaleM(F, s, A); lines.push({ k: 'Scalar multiple', row: [M(R)] }); out([M(R)]); return 's · A';
    }
    case 'transpose': { const R = transpose(A); mat('Transpose', R); out([M(R)]); return 'trans'; }
    case 'det': {
      const d = detM(F, A);
      lines.push({ k: 'Determinant', row: cell(d) }); lines.push({ text: F.isZero(d) ? 'The determinant is 0: the matrix is singular (not invertible), and its rows and columns are linearly dependent.' : 'The determinant is not 0: the matrix is invertible.' });
      out(cell(d), real(d)); return 'det';
    }
    case 'inverse': {
      const R = inverseM(F, A);
      lines.push({ k: 'Inverse', row: [M(R)] });
      const chk = mulM(F, A, R); const I = identity(F, A.length);
      lines.push({ k: 'Check: A · A⁻¹ = I', text: chk.every((r, i) => r.every((x, j) => F.eq(x, I[i][j]))) ? (exact ? 'Verified exactly.' : 'Verified within the floating-point tolerance.') : 'Not verified: the result is numerically unreliable.' });
      out([M(R)]); return 'inv';
    }
    case 'rank': { const r = rankOf(F, A); lines.push({ k: 'Rank', row: ncell(r) }); lines.push({ k: 'Nullity', row: ncell(A0.cols - r) }); lines.push({ text: 'Rank + nullity = number of columns.' }); out(ncell(r), r); return 'rank'; }
    case 'trace': { const t = traceM(F, A); lines.push({ k: 'Trace', row: cell(t) }); out(cell(t), real(t)); return 'tr'; }
    case 'ref': case 'rref': {
      const e = eliminate(F, A, spec.op === 'rref');
      lines.push({ k: spec.op === 'rref' ? 'Reduced row echelon form' : 'Row echelon form', row: [M(e.R)] });
      lines.push({ k: 'Pivot columns', row: e.pivots.length ? e.pivots.flatMap((p, i) => [...(i ? [op(',')] : []), num(String(p + 1))]) : [num('0')] }); lines.push({ k: 'Rank', row: ncell(e.pivots.length) });
      lines.push({ text: 'Leading entries are scaled to 1.' });
      out([M(e.R)], e.pivots.length); return spec.op === 'rref' ? 'RREF' : 'REF';
    }
    case 'rowop': {
      if (!exact) throw new LaError('Row operations are carried out on exact numbers; the entries of this matrix are not rational.');
      const r = applyRowOps(A as unknown as Mx<Q>, spec.rowops);
      r.log.forEach((l, i) => lines.push({ k: `Step ${i + 1}`, row: stepRow(l) }));
      lines.push({ k: 'Result', row: [matNode(r.result, qRow)] }); out([matNode(r.result, qRow)]); return 'R';
    }
    case 'solve': {
      const b = colOf(needB(), 0);
      const sol = solveSystem(F, A, b);
      if (sol.kind === 'none') { lines.push({ k: 'Classification', text: 'No solution: the system is inconsistent.' }); lines.push({ text: `The rank of A (${rankOf(F, A)}) is smaller than the rank of the augmented matrix [A | b].` }); out([num('∅')]); return 'none'; }
      if (sol.kind === 'unique') { lines.push({ k: 'Classification', text: 'Exactly one solution.' }); lines.push({ k: 'Solution', row: eqn([id('x')], [V(sol.x)]) }); const chk = mulM(F, A, sol.x.map((x) => [x])); lines.push({ k: 'Check: A x = b', text: chk.every((r, i) => F.eq(r[0], b[i])) ? 'Verified.' : 'Not verified within the tolerance.' }); out([V(sol.x)]); return 'x'; }
      lines.push({ k: 'Classification', text: 'Infinitely many solutions.' });
      lines.push({ k: 'Free variables', row: sol.freeCols.flatMap((c, i) => [...(i ? [op(',')] : []), sub([id('x')], [num(String(c + 1))])]) });
      const general: Row = [V(sol.particular)];
      sol.basis.forEach((v, i) => general.push(op('+'), sub([id('t')], [num(String(i + 1))]), V(v)));
      lines.push({ k: 'General solution', row: eqn([id('x')], general) });
      out(general); return 'inf';
    }
    case 'nullspace': { const ns = nullspace(F, A); lines.push({ k: 'Dimension of the null space (nullity)', row: ncell(ns.length) }); if (ns.length) mats('Basis of the null space', ns); else lines.push({ text: 'Only the zero vector: the columns are linearly independent.' }); out(ns.length ? [M(transpose(ns))] : [num('0')], ns.length); return 'N(A)'; }
    case 'colspace': { const cs = colspace(F, A); lines.push({ k: 'Dimension of the column space (rank)', row: ncell(cs.length) }); mats('Basis of the column space', cs); out(cs.length ? [M(transpose(cs))] : [num('0')], cs.length); return 'Col(A)'; }
    case 'rowspace': { const rs = rowspace(F, A); lines.push({ k: 'Dimension of the row space (rank)', row: ncell(rs.length) }); mats('Basis of the row space', rs); out(rs.length ? [M(rs)] : [num('0')], rs.length); return 'Row(A)'; }
    case 'independence': {
      const r = rankOf(F, A), n = A0.cols;
      lines.push({ k: 'Vectors (columns)', row: ncell(n) }); lines.push({ k: 'Rank = dimension of their span', row: ncell(r) });
      lines.push({ k: 'Classification', text: r === n ? 'The columns are linearly independent: they form a basis of their span.' : 'The columns are linearly dependent.' });
      mats('Basis of the span (pivot columns)', colspace(F, A));
      if (r < n) { const ns = nullspace(F, A); mats('A dependence relation (coefficients)', ns.slice(0, 1)); }
      lines.push({ k: 'Span fills the space R^m', text: r === A0.rows ? 'Yes: the columns span the whole space.' : 'No: the columns span a proper subspace.' });
      out(ncell(r), r); return r === n ? 'indep.' : 'dep.';
    }
    case 'charpoly': { const c = charpoly(F, A); if (!exact) throw new LaError('The characteristic polynomial is shown with exact coefficients: switch to exact arithmetic (and rational entries).'); lines.push({ k: 'Characteristic polynomial', row: eqn([id('p'), { t: 'group', a: { o: '(', c: ')' }, s: { x: [id('λ')] } }], polyRow(c as unknown as Q[])) }); out(polyRow(c as unknown as Q[])); return 'charp'; }
    case 'eigen': case 'diagonalize': {
      if (A0.rows !== A0.cols) throw new LaError(`Eigenvalues need a square matrix, but this one is ${A0.rows}×${A0.cols}.`);
      const Aq = A0.Q ?? A0.F.map((r) => r.map((x) => rationalize(x)));
      const ev = eigenQ(Aq);
      lines.push({ k: 'Characteristic polynomial', row: eqn([id('p'), { t: 'group', a: { o: '(', c: ')' }, s: { x: [id('λ')] } }], polyRow(ev.poly)) });
      const pairRow = (p: EigenPair): Row => (typeof p.value === 'number' ? fRow(p.value) : qRow(p.value));
      ev.pairs.forEach((p) => {
        lines.push({ k: 'Eigenvalue', row: lambdaEq(pairRow(p)) });
        lines.push({ k: 'Algebraic multiplicity', row: ncell(p.algebraic) }); lines.push({ k: 'Geometric multiplicity (dimension of the eigenspace)', row: ncell(p.geometric) });
        (p.vectors as unknown[][]).forEach((v, i) => lines.push({ k: i === 0 ? 'Eigenvectors' : undefined, row: [vecNode(v, (x) => (typeof x === 'number' ? fRow(x) : qRow(x as Q)))] }));
        if (!p.exact) lines.push({ text: 'This eigenvalue is irrational: its value and eigenvectors are approximate.' });
      });
      ev.complex.forEach((z) => lines.push({ k: 'Complex eigenvalue', row: [id('λ'), op('='), ...fRow(z.value.re), op(z.value.im < 0 ? '−' : '+'), ...fRow(Math.abs(z.value.im)), id('i')] }));
      if (ev.complex.length) lines.push({ text: 'Complex eigenvalues come in conjugate pairs; their eigenvectors are not computed.' });
      lines.push({ k: 'Diagonalizable over the real numbers', text: ev.diagonalizable ? 'Yes: the eigenvectors span the whole space.' : ev.complex.length ? 'No: there are complex eigenvalues.' : 'No: the matrix is defective (a geometric multiplicity is smaller than its algebraic multiplicity).' });
      if (!ev.exact) lines.push({ text: 'Some eigenvalues are irrational, so those parts are approximate.' });
      if (spec.op === 'diagonalize') {
        if (!ev.diagonalizable) { out([num('0')]); return 'defective'; }
        const vs: (Q[] | number[])[] = ev.pairs.flatMap((p) => p.vectors);
        const asNum = (v: Q[] | number[]) => (v as unknown[]).map((x) => (typeof x === 'number' ? x : qNum(x as Q)));
        if (ev.exact) {
          const P = transpose(vs as Q[][]); const D = ev.pairs.flatMap((p) => Array.from({ length: p.algebraic }, () => p.value as Q));
          const Dm = D.map((d, i) => D.map((_, j) => (i === j ? d : QF.zero)));
          const ok = mulM(QF, mulM(QF, P, Dm), inverseM(QF, P)).every((r, i) => r.every((x, j) => QF.eq(x, Aq[i][j])));
          lines.push({ k: 'P (eigenvectors as columns)', row: [matNode(P, qRow)] }); lines.push({ k: 'D (eigenvalues on the diagonal)', row: [matNode(Dm, qRow)] });
          lines.push({ k: 'Check: A = P D P⁻¹', text: ok ? 'Verified exactly.' : 'Not verified.' });
          out([matNode(P, qRow), op('·'), matNode(Dm, qRow), op('·'), matNode(inverseM(QF, P), qRow)]);
        } else {
          const P = transpose(vs.map(asNum)); const Dn = ev.pairs.flatMap((p) => Array.from({ length: p.algebraic }, () => (typeof p.value === 'number' ? p.value : qNum(p.value))));
          const Dm = Dn.map((d, i) => Dn.map((_, j) => (i === j ? d : 0)));
          const G = floatField(1e-9); const rec = mulM(G, mulM(G, P, Dm), inverseM(G, P));
          const err = Math.max(...rec.map((r, i) => Math.max(...r.map((x, j) => Math.abs(x - qNum(Aq[i][j]))))));
          lines.push({ k: 'P (eigenvectors as columns)', row: [matNode(P, fRow)] }); lines.push({ k: 'D (eigenvalues on the diagonal)', row: [matNode(Dm, fRow)] });
          lines.push({ k: 'Largest error of P D P⁻¹ − A', row: fRow(err) });
          out([matNode(P, fRow), op('·'), matNode(Dm, fRow), op('·'), matNode(inverseM(G, P), fRow)]);
        }
        return 'diag';
      }
      const vals: Row[] = ev.pairs.flatMap((p) => Array.from({ length: p.algebraic }, () => pairRow(p)));
      out(vals.length ? [matrix(1, vals.length, vals)] : [num('0')]);
      return 'eig';
    }
    case 'lu': {
      const { P, L, U } = luM(F, A);
      lines.push({ k: 'P (row permutation)', row: [M(P)] }); lines.push({ k: 'L (unit lower triangular)', row: [M(L)] }); lines.push({ k: 'U (upper triangular)', row: [M(U)] });
      const ok = mulM(F, P, A).every((r, i) => r.every((x, j) => F.eq(x, mulM(F, L, U)[i][j])));
      lines.push({ k: 'Check: P A = L U', text: ok ? (exact ? 'Verified exactly.' : 'Verified within the tolerance.') : 'Not verified.' });
      out([M(P), op('·'), M(A), op('='), M(L), op('·'), M(U)]); return 'LU';
    }
    case 'qr': {
      const Af = A0.F; const { Q, R } = qrM(Af);
      lines.push({ k: 'Q (orthonormal columns)', row: [matNode(Q, fRow)] }); lines.push({ k: 'R (upper triangular)', row: [matNode(R, fRow)] });
      const G = floatField(); const rec = mulM(G, Q, R); const err = Math.max(0, ...rec.map((r, i) => Math.max(...r.map((x, j) => Math.abs(x - Af[i][j])))));
      const orth = mulM(G, transpose(Q), Q); const oerr = Math.max(0, ...orth.map((r, i) => Math.max(...r.map((x, j) => Math.abs(x - (i === j ? 1 : 0))))));
      lines.push({ k: 'Largest error of Q R − A', row: fRow(err) }); lines.push({ k: 'Largest error of QᵀQ − I', row: fRow(oerr) });
      lines.push({ text: 'Approximate: orthonormal vectors need square roots.' });
      out([matNode(Q, fRow), op('·'), matNode(R, fRow)]); return 'QR';
    }
    case 'svd': {
      const Af = A0.F; const { U, S, V: Vm } = svdM(Af);
      lines.push({ k: 'Singular values', row: S.flatMap((s, i) => [...(i ? [op(',')] : []), ...fRow(s)]) });
      lines.push({ k: 'U', row: [matNode(U, fRow)] }); lines.push({ k: 'Σ', row: [matNode(S.map((s, i) => S.map((_, j) => (i === j ? s : 0))), fRow)] }); lines.push({ k: 'V', row: [matNode(Vm, fRow)] });
      const G = floatField(); const Sm = S.map((s, i) => S.map((_, j) => (i === j ? s : 0)));
      const rec = U.length && S.length ? mulM(G, mulM(G, U, Sm), transpose(Vm)) : Af.map((r) => r.map(() => 0));
      lines.push({ k: 'Largest error of U Σ Vᵀ − A', row: fRow(Math.max(0, ...rec.map((r, i) => Math.max(...r.map((x, j) => Math.abs(x - Af[i][j])))))) });
      lines.push({ k: 'Numerical rank', row: ncell(S.length) });
      if (S.length > 1) lines.push({ k: 'Condition number', row: fRow(S[0] / S[S.length - 1]) });
      lines.push({ text: 'Approximate: computed in floating point.' });
      out(S.flatMap((s, i) => [...(i ? [op(',')] : []), ...fRow(s)]), S[0] ?? 0); return 'svd';
    }
    case 'leastsquares': {
      const Bm = needB(); const b = colOf(Bm, 0).map(real);
      if (A0.Q && B0?.Q && rankOf(QF, A0.Q) === A0.cols) {
        const At = transpose(A0.Q), N = mulM(QF, At, A0.Q), rhs = mulM(QF, At, B0.Q.map((r) => [r[0]]));
        const x = colOf(mulM(QF, inverseM(QF, N), rhs), 0);
        const res = mulM(QF, A0.Q, x.map((q) => [q])).map((r, i) => qsub(r[0], B0.Q![i][0]));
        lines.push({ k: 'Least-squares solution', row: eqn([id('x̂')], [vecNode(x, qRow)]) });
        lines.push({ k: 'Residual A x̂ − b', row: [vecNode(res, qRow)] });
        lines.push({ k: 'Squared length of the residual', row: qRow(res.reduce((s, q) => QF.add(s, QF.mul(q, q)), QF.zero)) });
        lines.push({ text: 'Solved exactly from the normal equations AᵀA x̂ = Aᵀb.' });
        out([vecNode(x, qRow)]); return 'lsq';
      }
      const x = pinvSolve(A0.F, b);
      const res = A0.F.map((r, i) => r.reduce((s, a, j) => s + a * x[j], 0) - b[i]);
      lines.push({ k: 'Least-squares solution', row: [vecNode(x, fRow)] }); lines.push({ k: 'Squared length of the residual', row: fRow(res.reduce((s, q) => s + q * q, 0)) });
      lines.push({ text: 'The columns are dependent (or entries are not rational): this is the minimum-norm solution from the SVD pseudo-inverse, approximate.' });
      out([vecNode(x, fRow)]); return 'lsq';
    }
    case 'gramschmidt': {
      if (!A0.Q) throw new LaError('Gram–Schmidt is carried out on exact vectors here; the entries have to be rational.');
      const g = gramSchmidt(A0.Q);
      g.orthogonal.forEach((v, i) => lines.push({ k: i === 0 ? 'Orthogonal vectors (exact, not normalised)' : undefined, row: [vecNode(v, qRow)] }));
      g.orthonormal.forEach((v, i) => lines.push({ k: i === 0 ? 'Orthonormal vectors (approximate)' : undefined, row: [vecNode(v, fRow)] }));
      if (g.dropped.length) lines.push({ text: `Columns ${g.dropped.map((d) => d + 1).join(', ')} depend on the earlier ones and were dropped.` });
      out(g.orthogonal.length ? [matNode(transpose(g.orthogonal), qRow)] : [num('0')], g.orthogonal.length); return 'GS';
    }
    case 'projection': {
      const Bm = needB();
      if (!A0.Q || !B0?.Q) throw new LaError('Projections are carried out exactly; the entries have to be rational.');
      const basis = transpose(colspace(QF, A0.Q)); if (!basis.length) throw new LaError('The columns of A span only the zero vector.');
      const At = transpose(basis); const P = mulM(QF, mulM(QF, basis, inverseM(QF, mulM(QF, At, basis))), At);
      lines.push({ k: 'Projection matrix onto the column space of A', row: [matNode(P, qRow)] });
      const pb = mulM(QF, P, B0.Q);
      lines.push({ k: `Projection of ${B0.name}`, row: [matNode(pb, qRow)] });
      const resid = pb.map((r, i) => r.map((x, j) => qsub(B0.Q![i][j], x)));
      lines.push({ k: 'Component orthogonal to the column space', row: [matNode(resid, qRow)] });
      lines.push({ k: 'Check: P² = P', text: mulM(QF, P, P).every((r, i) => r.every((x, j) => QF.eq(x, P[i][j]))) ? 'Verified exactly.' : 'Not verified.' });
      void Bm; out([matNode(pb, qRow)]); return 'proj';
    }
    case 'changebasis': {
      const Bm = needB();
      if (A0.rows !== A0.cols) throw new LaError('A change of basis needs a square matrix whose columns are the new basis vectors.');
      const coords = mulM(F, inverseM(F, A), Bm);
      lines.push({ k: 'Coordinates in the basis given by the columns of A', row: [M(coords)] });
      lines.push({ k: 'Transition matrix to the standard basis', row: [M(A)] }); lines.push({ k: 'Transition matrix from the standard basis', row: [M(inverseM(F, A))] });
      if (B0!.rows === B0!.cols) lines.push({ k: `Matrix of the linear map ${B0!.name} in this basis (A⁻¹ ${B0!.name} A)`, row: [M(mulM(F, mulM(F, inverseM(F, A), Bm), A))] });
      out([M(coords)]); return '[x]_B';
    }
    default: {
      if (!isMatExtra(spec.op)) throw new LaError('This operation is not available.');
      return matExtra(spec.op, { F, cell, A, B, Af: A0.F, rows: A0.rows, cols: A0.cols, bRows: B0?.rows ?? 0, bCols: B0?.cols ?? 0, scalar: spec.scalar, lines, out });
    }
  }
}

const stepRow = (l: string): Row => fromPlain(l.replace(/R(\d)/g, 'R_$1').replace('↔', '=').replace('←', '=').replace(/·/g, '*')).row;
/** A double as the exact rational it denotes (for eigenvalues of matrices that were typed with floats). */
function rationalize(x: number): Q {
  if (Number.isInteger(x)) return mkQ(BigInt(x));
  const q = qFromDecimal(String(Math.abs(x)).includes('e') ? Math.abs(x).toFixed(14) : String(Math.abs(x)));
  if (!q) throw new LaError('An entry is not a finite number.');
  return x < 0 ? { n: -q.n, d: q.d } : q;
}
