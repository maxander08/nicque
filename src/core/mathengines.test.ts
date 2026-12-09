import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import { getDef, MODULES } from './registry';
import { compatibility, coerceTo, typeOfValue } from './util';
import { isEquation } from './equation';
import { analyzeMulti, buildSurfaces, gaussLegendre2D, type MvSpec } from './multivar';
import { LA_OPS, itemFromData, runLinAlg, type Item, type LaOp, type LaSpec } from './linalgop';
import { QF, charpoly, detM, eigenQ, exactOfRow, floatField, gramSchmidt, inverseM, jacobiEigen, luM, mkQ, mulM, nullspace, qNum, qrM, rationalRoots, rref, solveSystem, svdM, transpose, type Q } from './linearalgebra';
import { fromPlain, toPlain } from '../nes/convert';
import { parseMarkdown, parseInline, looksLikeMarkdown } from '../ui/Markdown';
import type { Graph, Params } from './types';

const build = (nodes: [string, string, Params?][], wires: [string, string, string, string][] = []) => {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  const e = new Engine(50); e.load(flatten(g, undefined)); return { e, g };
};
const Qm = (rows: number[][]): Q[][] => rows.map((r) => r.map((x) => mkQ(BigInt(x))));
const show = (A: Q[][]) => A.map((r) => r.map((q) => (q.d === 1n ? String(q.n) : `${q.n}/${q.d}`)).join(' '));
const item = (name: string, rows: string[][], vec = false): Item => ({ name, rows: rows.length, cols: rows[0].length, cells: rows.flat().map((s) => fromPlain(s).row), vec });
const la = (op: LaOp, items: Item[], extra: Partial<LaSpec> = {}) => runLinAlg({ op, items, a: items[0].name, b: items[1]?.name ?? items[0].name, scalar: '2', rowops: '', exact: true, ...extra });
const text = (r: ReturnType<typeof la>) => r.lines.map((l) => `${l.k ?? ''}: ${l.row ? toPlain(l.row) : l.text}`).join('\n');

const mv = (o: Partial<MvSpec>) => analyzeMulti({ op: 'gradient', sources: [{ src: 'x^2*y + y^3' }], params: [], vars: 'x, y', point: '1, 2', dir: '1, 1', wrt: 'x, y', t: 0, window: { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }, ...o });

describe('Equation type contract', () => {
  it('the Equation node outputs Equation (equation) and carries structure', () => {
    const d = getDef('equation')!;
    expect(d.outputs[0]).toMatchObject({ id: 'eq', label: 'Equation', type: 'nes' });
    const { e } = build([['q', 'equation', { expr: '(sin(x))^2' }]]);
    e.runFor(100);
    const eq = e.out('q', 'eq') as { nes: unknown[]; exprs: string[] };
    expect(isEquation(eq)).toBe(true);
    expect(eq.exprs).toEqual(['(sin(x))^2']);
    expect(eq.nes[0]).toMatchObject([{ t: 'pow' }]);
    expect(typeOfValue(eq)).toBe('nes');
  });
  it('propagates Equation → Calculus Engine → Equation, and equation pins are not plain text or numbers', () => {
    const { e } = build([['q', 'equation', { expr: 'x^3' }], ['c', 'engine-calculus', { mode: 'derivative', at: 2 }]], [['q', 'eq', 'c', 'eq']]);
    e.runFor(200);
    expect(e.out('c', 'value')).toBeCloseTo(12, 9);
    const out = e.out('c', 'eq') as { exprs: string[]; nes: unknown[] };
    expect(out.exprs).toContain('3*x^2');
    expect(out.nes.length).toBe(out.exprs.length);
    expect(compatibility('nes', 'num').ok).toBe(false);
    expect(compatibility('num', 'nes').ok).toBe(true); // a plain number coerces into an NES pin
    expect(compatibility('nes', 'nes')).toEqual({ ok: true, coerce: false });
    expect(coerceTo('x^2 + 1', 'nes')).toMatchObject({ kind: 'nes', exprs: ['x^2 + 1'] });
    expect(coerceTo({ kind: 'equation', exprs: ['x'] }, 'text')).toBe('x');
  });
  it('legacy projects (text only, no structure) keep their meaning', () => {
    const { e } = build([['q', 'equation', { expr: 'y = x^2 - 3x + 1\nsin(x); cos(x)' }]]);
    e.runFor(100);
    const eq = e.out('q', 'eq') as { exprs: string[]; nes: unknown[] };
    expect(eq.exprs).toEqual(['y = x^2 - 3x + 1', 'sin(x)', 'cos(x)']);
    expect(eq.nes.length).toBe(3);
    expect(e.out('q', 'text')).toBe('y = x^2 - 3x + 1\nsin(x)\ncos(x)');
  });
});

describe('Calculus Engine · multivariable', () => {
  it('gradient, Hessian and classification of x²y + y³ and of a bowl', () => {
    const g = mv({});
    expect(g.rows.find((r) => r.k === 'Gradient')!.v).toBe('(2*x*y, x^2 + 3*y^2)');
    expect(g.value).toBeCloseTo(Math.hypot(4, 13), 9);
    const h = mv({ op: 'hessian', sources: [{ src: 'x^2 + y^2' }], point: '0, 0' });
    expect(h.rows.find((r) => r.k === 'Classification')!.v).toBe('Local minimum');
    expect(h.value).toBe(4);
    expect(mv({ op: 'hessian', sources: [{ src: 'x^2 - y^2' }], point: '0, 0' }).rows.find((r) => r.k === 'Classification')!.v).toBe('Saddle point');
  });
  it('partial, mixed partial, Laplacian, Jacobian, divergence, curl, directional derivative, tangent plane', () => {
    expect(mv({ op: 'partial', wrt: 'x, y' }).value).toBeCloseTo(2, 9); // ∂²/∂x∂y (x²y + y³) = 2x at x=1
    expect(mv({ op: 'partial', wrt: 'y, y' }).value).toBeCloseTo(12, 9); // 6y at y=2
    expect(mv({ op: 'laplacian', sources: [{ src: 'x^2 + y^2 + z^2' }], vars: 'x, y, z', point: '1, 1, 1' }).value).toBeCloseTo(6, 9);
    const J = mv({ op: 'jacobian', sources: [{ src: 'x*y' }, { src: 'x + y' }], point: '2, 3' });
    expect(J.rows.find((r) => r.k === 'Jacobian matrix')!.v).toBe('[[y, x], [1, 1]]');
    expect(J.value).toBeCloseTo(3 - 2, 9);
    expect(mv({ op: 'divergence', sources: [{ src: 'x^2' }, { src: 'y^2' }], point: '1, 2' }).value).toBeCloseTo(2 + 4, 9);
    const c = mv({ op: 'curl', sources: [{ src: '-y' }, { src: 'x' }, { src: '0' }], vars: 'x, y, z', point: '0, 0, 0' });
    expect(c.rows.find((r) => r.k === 'Curl')!.v).toBe('(0, 0, 2)');
    expect(mv({ op: 'directional', sources: [{ src: 'x*y' }], point: '1, 2', dir: '1, 1' }).value).toBeCloseTo((2 + 1) / Math.SQRT2, 9);
    expect(mv({ op: 'tangent', sources: [{ src: 'x^2 + y^2' }], point: '1, 1' }).exprs[0]).toMatch(/2/);
  });
  it('double integrals are exact for polynomials and refuse singularities', () => {
    expect(mv({ op: 'double', sources: [{ src: 'x*y' }], window: { xMin: 0, xMax: 2, yMin: 0, yMax: 3 } }).value).toBeCloseTo(9, 9);
    expect(gaussLegendre2D((x, y) => Math.sin(x) * Math.cos(y), 0, Math.PI, 0, Math.PI / 2)).toBeCloseTo(2, 9);
    expect(gaussLegendre2D((x, y) => Math.sqrt(x) * y, -1, 1, -1, 1, 8)).toBeNull(); // not finite inside the region
  });
  it('rejects bad input with a specific message', () => {
    expect(() => mv({ vars: '' })).toThrow(/at least one variable/);
    expect(() => mv({ op: 'curl' })).toThrow(/three components/);
    expect(() => mv({ op: 'divergence' })).toThrow(/one component per variable/);
    expect(() => mv({ sources: [{ src: 'sin(' }] })).toThrow();
  });
  it('3D grids: values, ranges, gaps at poles, and a structure-first read of the expression', () => {
    const s = buildSurfaces([{ src: 'x^2 + y^2' }], [], { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, 21);
    expect(s.nx).toBe(21); expect(s.surfaces[0].z[10 * 21 + 10]).toBe(0); expect(s.surfaces[0].z[0]).toBe(8);
    expect(s.zMin).toBeLessThan(0.1); expect(s.invalid).toBe(0);
    const pole = buildSurfaces([{ src: '1/(x*x + y*y)' }], [], { xMin: -1, xMax: 1, yMin: -1, yMax: 1 }, 21);
    expect(Number.isNaN(pole.surfaces[0].z[10 * 21 + 10])).toBe(true);
    const several = buildSurfaces([{ src: 'x*y' }, { src: 'sin(x)*cos(y)' }, { src: 'a*x' }], [{ name: 'a', value: 2 }], { xMin: -1, xMax: 1, yMin: -1, yMax: 1 }, 9);
    expect(several.surfaces.length).toBe(3);
    const fromNes = buildSurfaces([{ src: 'x^2*y', nes: fromPlain('x^2*y').row }], [], { xMin: 0, xMax: 2, yMin: 0, yMax: 2 }, 4);
    expect(fromNes.surfaces[0].z[3 * 4 + 3]).toBe(8);
    expect(() => buildSurfaces([{ src: 'x' }], [], { xMin: 1, xMax: 0, yMin: 0, yMax: 1 }, 9)).toThrow(/greater than/);
  });
  it('the module switches between 2D and 3D without losing its expressions, and stays stable across repeated switches', () => {
    let { e } = build([['c', 'engine-calculus', { f1: 'x^2 + y^2', mode: 'multivar', mv: 'gradient', pt: '1, 1' }]]);
    e.runFor(100);
    expect(e.out('c', 'value')).toBeCloseTo(Math.hypot(2, 2), 9);
    expect((e.nodes.get('c')!.viewData as { surf?: unknown }).surf).toBeUndefined();
    ({ e } = build([['c', 'engine-calculus', { f1: 'x^2 + y^2', mode: 'multivar', mv: 'gradient', pt: '1, 1', dim: '3d', res: 16 }]]));
    e.runFor(100);
    const v = e.nodes.get('c')!.viewData as { surf?: { surfaces: unknown[] }; dim?: string };
    expect(v.dim).toBe('3d'); expect(v.surf!.surfaces.length).toBe(1);
    expect(e.out('c', 'value')).toBeCloseTo(Math.hypot(2, 2), 9); // the analysis is unchanged by the view
    for (let i = 0; i < 20; i++) { ({ e } = build([['c', 'engine-calculus', { f1: 'sin(x)', dim: i % 2 ? '2d' : '3d' }]])); e.runFor(50); }
    expect((e.nodes.get('c')!.viewData as { plot?: unknown }).plot).toBeDefined();
  });
});

describe('Linear Algebra Engine · registration and shape', () => {
  it('is registered next to the Calculus Engine, has a shape button, and takes Base Data matrices', () => {
    const d = MODULES.find((m) => m.type === 'engine-linalg')!;
    expect(d.family).toBe('engine'); expect(d.squarable).toBe(true); // like the Calculus Engine, it has a shape button
    expect(MODULES.find((m) => m.type === 'engine-calculus')!.squarable).toBe(true);
    expect(getDef('engine-linalg')!.inputs.filter((p) => !p.id.startsWith('p:')).map((p) => p.type)).toEqual(['nes', 'nes']);
    expect(getDef('engine-linalg')!.outputs.find((p) => p.id === 'eq')!.type).toBe('nes');
    expect(LA_OPS.length).toBeGreaterThanOrEqual(27);
  });
  it('runs in a graph, fed by Base Data Matrix modules, with any number of matrices', () => {
    const { e } = build([['m', 'matrix', {}], ['l', 'engine-linalg', { op: 'det', a: 'A' }]]);
    e.runFor(100);
    expect(e.out('l', 'value')).toBe(10); // the default A = [[4,1],[2,3]]
    const { e: e2 } = build([['l', 'engine-linalg', { op: 'multiply', mn: 40, a: 'A', b: 'A' }]]);
    e2.runFor(100);
    expect(e2.out('l', 'result')).toEqual([[18, 7], [14, 11]]);
    expect(isEquation(e2.out('l', 'eq'))).toBe(true);
    const bad = build([['l', 'engine-linalg', { op: 'inverse', m1: JSON.stringify(item('A', [['1', '2'], ['2', '4']])) }]]);
    bad.e.runFor(100);
    expect(bad.e.nodes.get('l')!.status.level).toBe('error');
    expect(bad.e.nodes.get('l')!.status.message).toMatch(/singular/);
  });
  it('keeps one-column matrices distinct from vector results', () => {
    expect(la('rref', [item('A', [['1'], ['2']])]).data).toEqual([[1], [0]]);
    expect(la('solve', [item('A', [['1']]), item('b', [['5']], true)]).data).toEqual([5]);
  });
});

describe('Linear Algebra · exact arithmetic', () => {
  const A = Qm([[1, 2], [3, 4]]);
  it('determinant, inverse, product, with invariants', () => {
    expect(qNum(detM(QF, A))).toBe(-2);
    expect(show(inverseM(QF, A))).toEqual(['-2 1', '3/2 -1/2']);
    expect(show(mulM(QF, A, inverseM(QF, A)))).toEqual(['1 0', '0 1']);
    const big = Qm([[2, 0, 1], [1, 3, 2], [1, 1, 1]]);
    expect(qNum(detM(QF, big))).toBe(2 * (3 - 2) - 0 + 1 * (1 - 3));
    expect(() => inverseM(QF, Qm([[1, 2], [2, 4]]))).toThrow(/singular/);
    expect(() => mulM(QF, Qm([[1, 2, 3]]), Qm([[1, 2, 3]]))).toThrow(/1×3 times 1×3/);
  });
  it('exact on large entries (no rounding)', () => {
    const M: Q[][] = [[mkQ(10n ** 30n), mkQ(1n)], [mkQ(1n), mkQ(1n)]];
    expect(detM(QF, M).n).toBe(10n ** 30n - 1n);
    const H = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => mkQ(1n, BigInt(i + j + 1)))); // Hilbert: ill-conditioned in floats
    const prod = mulM(QF, H, inverseM(QF, H));
    expect(prod.every((r, i) => r.every((x, j) => x.n === (i === j ? 1n : 0n) && x.d === 1n))).toBe(true);
  });
  it('rank, RREF, null space, rank–nullity', () => {
    const M = Qm([[1, 2, 3], [2, 4, 6], [1, 0, 1]]);
    const e = rref(QF, M);
    expect(show(e.R)).toEqual(['1 0 1', '0 1 1', '0 0 0']); expect(e.pivots).toEqual([0, 1]);
    const ns = nullspace(QF, M);
    expect(ns.length).toBe(3 - 2); expect(show(mulM(QF, M, transpose(ns)))).toEqual(['0', '0', '0']);
  });
  it('linear systems: unique, none, infinitely many', () => {
    const u = solveSystem(QF, Qm([[2, 1], [1, 3]]), Qm([[3], [5]]).map((r) => r[0]));
    expect(u.kind).toBe('unique'); if (u.kind === 'unique') expect(u.x.map(qNum)).toEqual([4 / 5, 7 / 5]);
    expect(solveSystem(QF, Qm([[1, 1], [2, 2]]), [mkQ(1n), mkQ(3n)]).kind).toBe('none');
    const inf = solveSystem(QF, Qm([[1, 1], [2, 2]]), [mkQ(1n), mkQ(2n)]);
    expect(inf.kind).toBe('infinite'); if (inf.kind === 'infinite') { expect(inf.basis.length).toBe(1); expect(inf.freeCols).toEqual([1]); }
  });
  it('LU: PA = LU', () => {
    const M = Qm([[0, 2, 1], [1, 1, 1], [2, 1, 0]]);
    const { P, L, U } = luM(QF, M);
    expect(show(mulM(QF, P, M))).toEqual(show(mulM(QF, L, U)));
    expect(U.every((r, i) => r.every((x, j) => j >= i || x.n === 0n))).toBe(true);
  });
  it('characteristic polynomial and exact eigen-structure', () => {
    expect(charpoly(QF, Qm([[4, 1], [2, 3]])).map(qNum)).toEqual([1, -7, 10]);
    const r = rationalRoots(charpoly(QF, Qm([[4, 1], [2, 3]])));
    expect(r.roots.map((x) => qNum(x.value)).sort()).toEqual([2, 5]);
    const ev = eigenQ(Qm([[4, 1], [2, 3]]));
    expect(ev.diagonalizable).toBe(true); expect(ev.exact).toBe(true);
    ev.pairs.forEach((p) => { const lam = p.value as Q; (p.vectors as Q[][]).forEach((v) => { const Av = mulM(QF, Qm([[4, 1], [2, 3]]), v.map((x) => [x])); expect(show(Av)).toEqual(show(v.map((x) => [QF.mul(lam, x)]))); }); });
    const rep = eigenQ(Qm([[2, 0], [0, 2]]));
    expect(rep.pairs).toHaveLength(1); expect(rep.pairs[0]).toMatchObject({ algebraic: 2, geometric: 2 }); expect(rep.diagonalizable).toBe(true);
    const defective = eigenQ(Qm([[1, 1], [0, 1]]));
    expect(defective.pairs[0]).toMatchObject({ algebraic: 2, geometric: 1 }); expect(defective.diagonalizable).toBe(false);
    const rot = eigenQ(Qm([[0, -1], [1, 0]]));
    expect(rot.complex.length).toBe(2); expect(rot.complex[0].value.im).toBeCloseTo(-1, 6); expect(rot.diagonalizable).toBe(false);
    const irr = eigenQ(Qm([[2, 1], [1, 1]]));
    expect(irr.exact).toBe(false); expect(irr.pairs.map((p) => (typeof p.value === 'number' ? p.value : qNum(p.value))).sort((a, b) => a - b)[1]).toBeCloseTo((3 + Math.sqrt(5)) / 2, 7);
  });
  it('Gram–Schmidt is exactly orthogonal; entries are read exactly or not at all', () => {
    const g = gramSchmidt(Qm([[1, 1, 0], [0, 1, 1], [1, 0, 1]]));
    for (let i = 0; i < g.orthogonal.length; i++) for (let j = 0; j < i; j++) expect(g.orthogonal[i].reduce((s, x, k) => QF.add(s, QF.mul(x, g.orthogonal[j][k])), QF.zero).n).toBe(0n);
    expect(gramSchmidt(Qm([[1, 2], [2, 4]])).dropped).toEqual([1]);
    expect(exactOfRow(fromPlain('1/3 + 1/6').row)).toEqual(mkQ(1n, 2n));
    expect(exactOfRow(fromPlain('0.125').row)).toEqual(mkQ(1n, 8n));
    expect(exactOfRow(fromPlain('sqrt(16)').row)).toEqual(mkQ(4n));
    expect(exactOfRow(fromPlain('sqrt(2)').row)).toBeNull();
    expect(exactOfRow(fromPlain('pi').row)).toBeNull();
    expect(exactOfRow(fromPlain('2^10').row)).toEqual(mkQ(1024n));
  });
});

describe('Linear Algebra · floating point decompositions (checked by their invariants)', () => {
  const F = floatField();
  it('QR: Q R = A and QᵀQ = I', () => {
    const A = [[12, -51, 4], [6, 167, -68], [-4, 24, -41]];
    const { Q, R } = qrM(A);
    const rec = mulM(F, Q, R); rec.forEach((r, i) => r.forEach((x, j) => expect(x).toBeCloseTo(A[i][j], 8)));
    const I = mulM(F, transpose(Q), Q); I.forEach((r, i) => r.forEach((x, j) => expect(x).toBeCloseTo(i === j ? 1 : 0, 10)));
    R.forEach((r, i) => r.forEach((x, j) => { if (j < i) expect(Math.abs(x)).toBeLessThan(1e-9); }));
  });
  it('SVD: singular values of a diagonal matrix, reconstruction, rank-deficient input', () => {
    expect(svdM([[3, 0], [0, 4]]).S.map((x) => Number(x.toFixed(9)))).toEqual([4, 3]);
    const A = [[1, 2], [3, 4], [5, 6]];
    const { U, S, V } = svdM(A);
    const rec = mulM(F, mulM(F, U, S.map((s, i) => S.map((_, j) => (i === j ? s : 0)))), transpose(V));
    rec.forEach((r, i) => r.forEach((x, j) => expect(x).toBeCloseTo(A[i][j], 8)));
    expect(svdM([[1, 2], [2, 4]]).S.length).toBe(1);
    const { values } = jacobiEigen([[2, 1], [1, 2]]); expect(values[0]).toBeCloseTo(3, 10); expect(values[1]).toBeCloseTo(1, 10);
  });
  it('operations through the engine: eigen, diagonalization, least squares, projections, dimension errors', () => {
    const A = item('A', [['4', '1'], ['2', '3']]);
    const ei = la('eigen', [A]);
    expect(ei.error).toBeUndefined(); expect(text(ei)).toContain('Eigenvalue: lambda=2'); expect(text(ei)).toContain('Eigenvalue: lambda=5');
    expect(text(la('diagonalize', [A]))).toContain('Verified exactly.');
    expect(text(la('diagonalize', [item('A', [['1', '1'], ['0', '1']])]))).not.toContain('Verified');
    expect(text(la('eigen', [item('A', [['1', '1'], ['0', '1']])]))).toContain('defective');
    const X = item('A', [['1', '0'], ['1', '1'], ['1', '2']]), b = item('b', [['6'], ['0'], ['0']], true);
    const ls = la('leastsquares', [X, b]); expect(ls.main && toPlain(ls.main)).toContain('matrix(2x1: 5; -3)');
    expect(la('multiply', [item('A', [['1', '2', '3']]), item('B', [['1', '2', '3']])]).error).toMatch(/can’t be multiplied/);
    expect(la('det', [item('A', [['1', '2', '3']])]).error).toMatch(/square/);
    const proj = la('projection', [item('A', [['1'], ['0'], ['0']]), item('b', [['3'], ['4'], ['5']], true)]);
    expect(text(proj)).toContain('matrix(3x1: 3; 0; 0)');
    expect(la('qr', [A]).approx).toBe(true); expect(la('inverse', [A]).approx).toBe(false);
    expect(la('inverse', [item('A', [['sqrt(2)', '0'], ['0', '1']])]).approx).toBe(true);
  });
  it('every operation runs on a sample matrix without throwing, and reports instead of faking', () => {
    const A = item('A', [['2', '1', '0'], ['1', '3', '1'], ['0', '1', '4']]), B = item('B', [['1', '2', '3'], ['0', '1', '4'], ['5', '6', '0']]);
    for (const [op] of LA_OPS) {
      const r = la(op, [A, B], { rowops: 'swap 1 2\nadd 2 1 -2\nscale 3 1/2' });
      expect(r.error, op).toBeUndefined(); expect(r.main, op).toBeDefined();
    }
    expect(la('rowop', [A], { rowops: 'swap 1 9' }).error).toMatch(/no row 9/);
    expect(la('rowop', [A], { rowops: 'shear 1 2' }).error).toMatch(/don’t understand/);
  });
  it('Base Data matrices and vectors are accepted as inputs', () => {
    expect(itemFromData('A', [[1, 2], [3, 4]])).toMatchObject({ rows: 2, cols: 2 });
    expect(itemFromData('v', [1, 2, 3])).toMatchObject({ rows: 3, cols: 1, vec: true });
    expect(itemFromData('A', [[1, 2], [3]])).toBeNull(); expect(itemFromData('A', 'x')).toBeNull();
  });
});

describe('Markdown (Text Display for signals; the Projector only labels .md files)', () => {
  it('parses headings, emphasis, lists, quotes, code, rules, links and tables', () => {
    const b = parseMarkdown('# Title\n\nSome **bold**, *italic* and `code`.\n\n- a\n- b\n\n1. one\n2. two\n\n> quote\n\n---\n\n```js\nlet x = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[site](https://example.com)');
    expect(b.map((x) => x.k)).toEqual(['h', 'p', 'list', 'list', 'quote', 'hr', 'code', 'table', 'p']);
    expect(b[2]).toMatchObject({ k: 'list', ordered: false }); expect(b[3]).toMatchObject({ k: 'list', ordered: true });
    expect(parseInline('**b** *i* `c`').map((x) => x.k)).toEqual(['b', 'text', 'i', 'text', 'code']);
  });
  it('is safe: raw HTML stays text, dangerous links are dropped, nothing is injected', () => {
    const i = parseInline('<script>alert(1)</script> [x](javascript:alert(1)) [ok](https://a.b)');
    expect(i.some((n) => n.k === 'a' && n.href.startsWith('javascript'))).toBe(false);
    expect(i.filter((n) => n.k === 'a').length).toBe(1);
    expect(JSON.stringify(i)).toContain('<script>');
    expect(looksLikeMarkdown('plain text with a*b and 2 * 3')).toBe(false);
    expect(looksLikeMarkdown('# Hello')).toBe(true); expect(looksLikeMarkdown('Hello World')).toBe(false);
  });
  it('is enabled only by the Text Display face', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const sources = ['src/ui/NodeView.tsx', 'src/ui/Inspector.tsx', 'src/ui/ProjectorWindow.tsx'].map((f) => fs.readFileSync(f, 'utf8'));
    expect(sources[0].match(/<Markdown /g)!.length).toBe(1);
    expect(sources[0]).toMatch(/case 'text': body = typeof view\.text === 'string' && looksLikeMarkdown/);
    expect(sources[1]).not.toMatch(/Markdown/);
    // The Projector names .md files ("Rendered" / "Markdown source") but never renders signal text as Markdown: no Markdown component.
    expect(sources[2]).not.toMatch(/<Markdown /);
  });
});
