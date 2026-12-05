// The vector operations of the Linear Algebra Engine. Each operation is written once, over a number system (exact fractions, doubles,
// complex numbers or symbolic entries: see vecfield.ts), reports its result line by line and, when asked, its derivation step by step.
// Pure logic, no UI.
import { astToNes, fromPlain } from '../nes/convert';
import { frac, group, id, matrix, num, op, pow, root, type Node, type Row } from '../nes/model';
import { compile, derivative, integrate, parseExpr, simplify } from './calcexpr';
import { integral as quad } from './calculus';
import { analyzeMulti, type MvOp } from './multivar';
import {
  LaError, QF, colspace, eliminate, fRow, identity, inverseM, matNode, mkQ, mulM, nullspace, qNum, qRow, rankOf, solveSystem, transpose, vecNode,
  type Field, type Mx, type Q,
} from './linearalgebra';
import { fieldOf, pickDomain, type Domain, type VF } from './vecfield';
import type { Item, LaLine, LaOut } from './linalgop';

// ---- the catalogue -----------------------------------------------------------------------------------------------------------------------
/** Which operands an operation reads: A, A and B, A B C, A B C D; every vector of the module (set); a vector A and the other vectors (setT); A, B and a matrix C (abM); none. */
export type Need = 'a' | 'ab' | 'abc' | 'abcd' | 'set' | 'setT' | 'abM' | 'none';
export interface VecOpDef {
  id: string; label: string; need: Need;
  /** How the face writes the operation: between its operands (infix), as a function call, a norm, c·v, v/c or v/‖v‖. */
  form: 'infix' | 'call' | 'norm' | 'smul' | 'sdiv' | 'unit'; sym: string;
  /** The extra settings it reads (names of settings, space separated). */
  x?: string;
}
const o = (id: string, label: string, need: Need, form: VecOpDef['form'], sym: string, x?: string): VecOpDef => ({ id, label, need, form, sym, x });
export const VEC_GROUPS: { id: string; label: string; ops: VecOpDef[] }[] = [
  { id: 'basic', label: 'Basic operations', ops: [
    o('add', 'Vector addition (u + v)', 'ab', 'infix', '+'), o('sub', 'Vector subtraction (u − v)', 'ab', 'infix', '−'),
    o('smul', 'Scalar multiplication (c · v)', 'a', 'smul', '·', 's'), o('sdiv', 'Scalar division (v / c)', 'a', 'sdiv', '/', 's'),
    o('norm', 'Magnitude / norm (‖v‖)', 'a', 'norm', 'norm'), o('unit', 'Unit vector / normalization (v / ‖v‖)', 'a', 'unit', 'unit'),
    o('dist', 'Distance between vectors (‖u − v‖)', 'ab', 'call', 'dist'), o('equal', 'Equality (component-wise comparison)', 'ab', 'call', 'equal'), o('iszero', 'Zero vector detection', 'a', 'call', 'is0'),
  ] },
  { id: 'products', label: 'Products', ops: [
    o('dot', 'Dot product (u · v)', 'ab', 'infix', '·'), o('cross', 'Cross product (u × v)', 'ab', 'infix', '×'),
    o('triple', 'Scalar triple product (u · (v × w))', 'abc', 'call', 'triple'), o('vtriple', 'Vector triple product (u × (v × w))', 'abc', 'call', 'vtriple'),
    o('hadamard', 'Hadamard (element-wise) product (u ∘ v)', 'ab', 'call', 'hadamard'), o('outer', 'Outer product (u vᵀ)', 'ab', 'call', 'outer'),
  ] },
  { id: 'angles', label: 'Angles and geometry', ops: [
    o('angle', 'Angle between vectors', 'ab', 'call', 'angle'), o('dircos', 'Direction cosines', 'a', 'call', 'cos'), o('proj', 'Projection of u onto v (scalar and vector)', 'ab', 'call', 'proj'),
    o('orth', 'Orthogonality test', 'ab', 'call', 'orth'), o('parallel', 'Parallelism test', 'ab', 'call', 'par'), o('perp', 'Perpendicularity test', 'ab', 'call', 'perp'),
    o('sangle', 'Signed angle in 2D', 'ab', 'call', 'sangle'), o('orient', 'Orientation and handedness (2D / 3D)', 'abc', 'call', 'orient'),
  ] },
  { id: 'combos', label: 'Linear combinations and span', ops: [
    o('lincomb', 'Linear combination (a u + b v)', 'ab', 'call', 'lincomb', 'vc'), o('wsum', 'Weighted sum of several vectors', 'set', 'call', 'Σ', 'vc'),
    o('span', 'Vector span', 'set', 'call', 'span'), o('basis', 'Basis construction', 'set', 'call', 'basis'), o('verifybasis', 'Basis verification', 'set', 'call', 'isbasis'),
    o('coords', 'Coordinates relative to a basis (A in the other vectors)', 'setT', 'call', 'coord'), o('changebasis', 'Change of basis (A and the other vectors)', 'setT', 'call', 'chbasis'),
    o('dimension', 'Dimension of a vector space', 'set', 'call', 'dim'), o('subspace', 'Subspace verification', 'set', 'call', 'subsp'),
  ] },
  { id: 'indep', label: 'Linear independence', ops: [
    o('indep', 'Linear independence test', 'set', 'call', 'indep'), o('dep', 'Linear dependence test', 'set', 'call', 'dep'), o('depcoef', 'Coefficients of a linear dependence', 'set', 'call', 'rel'),
    o('maxind', 'Maximal linearly independent subset', 'set', 'call', 'maxind'), o('rank', 'Vector rank', 'set', 'call', 'rank'), o('nullspace', 'Null space of a vector set', 'set', 'call', 'null'),
    o('gs', 'Gram–Schmidt orthogonalization', 'set', 'call', 'GS'), o('orthonormal', 'Orthonormal basis construction', 'set', 'call', 'ONB'),
  ] },
  { id: 'projections', label: 'Projections and distances', ops: [
    o('projsub', 'Projection onto a subspace (A onto the other vectors)', 'setT', 'call', 'projS'), o('distline', 'Distance from point A to the line B + t C', 'abc', 'call', 'dist'),
    o('distplane', 'Distance from point A to the plane through B with normal C', 'abc', 'call', 'dist'), o('distpts', 'Distance between points', 'ab', 'call', 'dist'),
    o('distsub', 'Distance from a point to a subspace (A to the other vectors)', 'setT', 'call', 'dist'), o('lsq', 'Least-squares projection (A onto the other vectors)', 'setT', 'call', 'lstsq'),
    o('resid', 'Residual vector (A minus its projection)', 'setT', 'call', 'resid'),
  ] },
  { id: 'lines', label: 'Lines and planes', ops: [
    o('paramline', 'Parametric line (point A, direction B)', 'ab', 'call', 'line'), o('vecline', 'Vector equation of a line (point A, direction B)', 'ab', 'call', 'r(t)'),
    o('line2pts', 'Line through two points', 'ab', 'call', 'line'), o('planeeq', 'Plane equation (point A, normal B)', 'ab', 'call', 'plane'),
    o('plane3', 'Plane through three points', 'abc', 'call', 'plane'), o('normal', 'Normal vector (of the plane spanned by A and B)', 'ab', 'call', 'normal'),
    o('lineint', 'Intersection of two lines (A + t B, C + s D)', 'abcd', 'call', 'meet'), o('lineplane', 'Intersection of a line and a plane (line A + t B, plane through C, normal D)', 'abcd', 'call', 'meet'),
    o('planeint', 'Intersection of two planes (A, normal B; C, normal D)', 'abcd', 'call', 'meet'), o('distparlines', 'Distance between parallel lines (A + t B, C + s D)', 'abcd', 'call', 'dist'),
    o('distparplanes', 'Distance between parallel planes (A, normal B; C, normal D)', 'abcd', 'call', 'dist'),
  ] },
  { id: 'advanced', label: 'Advanced operations', ops: [
    o('ndim', 'n-dimensional vector summary', 'a', 'call', 'info'), o('cinfo', 'Complex vector: conjugate, parts, Hermitian inner product', 'ab', 'call', 'herm'),
    o('norms', 'L¹, L² and L∞ norms', 'a', 'call', 'norms'), o('pnorm', 'p-norm', 'a', 'call', 'pnorm', 'vp'), o('winner', 'Weighted inner product', 'ab', 'call', 'inner', 'vw'),
    o('ginner', 'General inner product (uᵀ G v, G a matrix)', 'abM', 'call', 'inner'), o('orthcomp', 'Orthogonal complement', 'set', 'call', 'perp'),
    o('reflect', 'Reflection across a hyperplane (normal B)', 'ab', 'call', 'refl'), o('reflectline', 'Reflection across a line (direction B)', 'ab', 'call', 'refl'),
    o('rotate', 'Rotation (2D, or 3D about the axis B)', 'ab', 'call', 'rot', 'vang'), o('householder', 'Householder transformation (normal B)', 'ab', 'call', 'H'),
    o('vfdiff', 'Vector-valued function: derivative', 'none', 'call', 'r′', 'vfun vt vt0'), o('vfint', 'Vector-valued function: integral', 'none', 'call', '∫r', 'vfun vt vlo vhi'),
    o('grad', 'Gradient of a scalar field', 'none', 'call', 'grad', 'ffun vvars vpt'), o('div', 'Divergence of a vector field', 'none', 'call', 'div', 'ffun vvars vpt'),
    o('curl', 'Curl of a vector field', 'none', 'call', 'curl', 'ffun vvars vpt'), o('jac', 'Jacobian of a vector-valued function', 'none', 'call', 'J', 'ffun vvars vpt'),
  ] },
  { id: 'numeric', label: 'Numerical and computational tools', ops: [
    o('exactfloat', 'Exact and floating-point results side by side', 'ab', 'call', 'exact'), o('simplify', 'Component-wise simplification (symbolic entries)', 'a', 'call', 'simp'),
    o('check', 'Dimension compatibility and definedness check', 'ab', 'call', 'check'),
  ] },
];
export const VEC_OPS: VecOpDef[] = VEC_GROUPS.flatMap((g) => g.ops);
export const vecOpDef = (id: unknown): VecOpDef => VEC_OPS.find((x) => x.id === id) ?? VEC_OPS[0];
export const vecGroupOf = (id: unknown): string => VEC_GROUPS.find((g) => g.ops.some((x) => x.id === id))?.id ?? 'basic';
/** Does this operation read a given operand ('a' … 'd')? */
export const vecUses = (d: VecOpDef, k: 'a' | 'b' | 'c' | 'd'): boolean => (k === 'a' ? ['a', 'ab', 'abc', 'abcd', 'setT', 'abM'].includes(d.need) : k === 'b' ? ['ab', 'abc', 'abcd', 'abM'].includes(d.need) : k === 'c' ? ['abc', 'abcd', 'abM'].includes(d.need) : d.need === 'abcd');
export const vecUsesSetting = (d: VecOpDef, key: string): boolean => (d.x ?? '').split(' ').includes(key);

// ---- the specification and the result --------------------------------------------------------------------------------------------------------------
export interface VecSpec {
  op: string; items: Item[]; a: string; b: string; c: string; d: string; scalar: string; coeffs: string; p: string; weights: string; angle: number;
  vfun: string; vt: string; vt0: string; vlo: string; vhi: string; ffun: string; vvars: string; vpt: string; exact: boolean; steps: boolean;
}
export const APPROX = 'Approximate: computed in floating point.';

const rowOf = (s: string): Row => fromPlain(s).row;
const isMinus = (r: Row) => r[0]?.t === 'op' && (r[0].v === '−' || r[0].v === '-');
const gneg = (r: Row): Row => (isMinus(r) ? [group(r)] : r);
const join = (rows: Row[], sep: Node): Row => rows.flatMap((r, i) => (i ? [sep, ...r] : r));
const lst = (rows: Row[]): Row => join(rows, op(','));
const sumOf = (rows: Row[]): Row => (rows.length ? join(rows, op('+')) : [num('0')]);
const ints = (n: number): Row => [num(String(n))];
const textList = (s: string): string[] => {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if ((ch === ',' || ch === ';' || ch === '\n') && depth <= 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
};

/** coef·√S for rationals, with the largest square taken out of the root: the row, whether it came out rational, and the value. */
export function radical(coef: Q, S: Q): { row: Row; exact: Q | null; value: number } {
  const value = qNum(coef) * Math.sqrt(qNum(S));
  if (S.n === 0n || coef.n === 0n) return { row: [num('0')], exact: QF.zero, value: 0 };
  const m = S.n * S.d; let s = 1n, r = m;
  if (m < 10n ** 15n) { for (let p = 2n; p * p <= r; p++) { while (r % (p * p) === 0n) { r /= p * p; s *= p; } } }
  const k = mkQ(coef.n * s, coef.d * S.d);
  if (r === 1n) return { row: qRow(k), exact: k, value };
  const neg = k.n < 0n, kk = neg ? { n: -k.n, d: k.d } : k;
  const top: Row = [...(kk.n === 1n ? [] : [num(String(kk.n))]), root([num(String(r))])];
  const body: Row = kk.d === 1n ? top : [frac(top, [num(String(kk.d))])];
  return { row: [...(neg ? [op('−')] : []), ...body], exact: null, value };
}

const eName = (k: number, n: number) => (n <= 3 ? ['x', 'y', 'z'][k] : `x${'₁₂₃₄₅₆₇₈₉'[k] ?? k + 1}`);
function vecCells(it: Item): Row[] {
  if (it.vec || it.cols === 1 || it.rows === 1) return it.cells;
  throw new LaError('An operand is a matrix, but this operation needs a vector. Choose a vector for it in the settings, or add one with the v button.');
}
const find = (spec: VecSpec, name: string): Item => spec.items.find((x) => x.name === name) ?? spec.items[0];
export const isVecItem = (i: Item) => !!i.vec || i.cols === 1 || i.rows === 1;

export function runVec(spec: VecSpec): LaOut {
  const def = vecOpDef(spec.op);
  if (!spec.items.length) throw new LaError('Add a vector first.');
  const vecs = spec.items.filter(isVecItem);
  const pick = (k: 'a' | 'b' | 'c' | 'd'): Item => find(spec, spec[k]);
  let involved: Item[];
  if (def.need === 'set') involved = vecs;
  else if (def.need === 'setT') involved = [pick('a'), ...vecs.filter((v) => v.name !== spec.a)];
  else involved = (['a', 'b', 'c', 'd'] as const).filter((k) => vecUses(def, k) && !(def.need === 'abM' && k === 'c')).map(pick);
  const cells = involved.flatMap((i) => i.cells);
  const extra = [...(vecUsesSetting(def, 's') ? [spec.scalar] : []), ...(vecUsesSetting(def, 'vc') ? textList(spec.coeffs) : []), ...(vecUsesSetting(def, 'vw') || def.need === 'abM' ? textList(spec.weights) : [])].map(rowOf);
  const cm = def.need === 'abM' ? find(spec, spec.c).cells : [];
  let dom: Domain = def.need === 'none' ? 'f' : pickDomain([...cells, ...cm, ...(def.need === 'abM' ? [] : extra)], spec.exact);
  if (def.id === 'cinfo') dom = 'c';
  if (def.id === 'exactfloat' && dom !== 'q') throw new LaError('This comparison needs entries that are rational numbers.');
  const SYM_OK = ['add', 'sub', 'smul', 'sdiv', 'dot', 'cross', 'triple', 'vtriple', 'hadamard', 'outer', 'lincomb', 'wsum', 'simplify', 'equal', 'iszero'];
  if (dom === 's' && !SYM_OK.includes(def.id)) throw new LaError('This operation needs numeric entries: an entry contains a symbol with no value. Symbols work in sums, differences, scalar multiples, dot, cross, triple and Hadamard products, outer products and linear combinations.');
  const NO_COMPLEX = ['angle', 'dircos', 'sangle', 'cross', 'triple', 'vtriple', 'orient', 'rotate', 'pnorm', 'distline', 'distplane', 'lineint', 'lineplane', 'planeint', 'distparlines', 'distparplanes', 'planeeq', 'plane3', 'normal', 'paramline', 'vecline', 'line2pts', 'reflect', 'reflectline', 'householder', 'ginner', 'winner', 'lsq', 'projsub', 'distsub', 'resid', 'orthonormal', 'gs'];
  if (dom === 'c' && NO_COMPLEX.includes(def.id)) throw new LaError('This operation is not defined here for complex entries. Sums, scalar multiples, dot (Hermitian), norms, normalization and the Hadamard and outer products work with complex numbers.');
  const F = fieldOf(dom);
  const lines: LaLine[] = [];
  const res = go(F as VF<any>, spec, def, lines, vecs);
  const note = lines.some((l) => /pproximate/.test(l.text ?? ''));
  if (dom === 'f' && def.need !== 'none' && !note) lines.push({ text: spec.exact ? 'Some entries are not exact rational numbers, so this was computed in floating point.' : APPROX });
  if (dom === 'c') lines.push({ text: 'Complex entries are computed in floating point (approximate).' });
  return { lines, main: res.main, value: res.value ?? null, data: undefined, approx: (dom !== 'q' && dom !== 's') || note, short: def.sym };
}

interface Res { main?: Row; value?: number | null }

function go<T>(F: VF<T>, spec: VecSpec, def: VecOpDef, lines: LaLine[], vecs: Item[]): Res {
  const L = (k: string, row: Row) => { lines.push({ k, row }); };
  const Tx = (k: string | undefined, text: string) => { lines.push(k ? { k, text } : { text }); };
  const ST = (text: string, row?: Row) => { if (spec.steps) lines.push({ k: 'Step', text, ...(row ? { row } : {}) }); };
  const R = (x: T): Row => F.row(x);
  const g = (x: T): Row => gneg(R(x));
  const V = (v: T[]): Node => vecNode(v, R);
  const M = (m: Mx<T>): Node => matNode(m, R);
  const vcells = (it: Item): T[] => vecCells(it).map((c) => F.cell(c));
  const pickItem = (k: 'a' | 'b' | 'c' | 'd') => find(spec, spec[k]);
  const A = (): T[] => vcells(pickItem('a')), B = (): T[] => vcells(pickItem('b')), C = (): T[] => vcells(pickItem('c')), D = (): T[] => vcells(pickItem('d'));
  const same = (u: T[], v: T[], what: string) => { if (u.length !== v.length) throw new LaError(`${what} needs vectors of the same dimension: ${u.length} and ${v.length}.`); };
  const ip = (u: T[], v: T[]): T => u.reduce((s, x, i) => F.add(s, F.mul(F.conj(x), v[i])), F.zero);
  const dotp = (u: T[], v: T[]): T => u.reduce((s, x, i) => F.add(s, F.mul(x, v[i])), F.zero);
  const zero = (v: T[]) => v.every((x) => F.isZero(x));
  const sc = (text: string): T => { const t = text.trim(); if (!t) throw new LaError('Enter the scalar in the settings.'); return F.cell(rowOf(t)); };
  const addv = (u: T[], v: T[]) => u.map((x, i) => F.add(x, v[i])), subv = (u: T[], v: T[]) => u.map((x, i) => F.sub(x, v[i]));
  const scl = (s: T, v: T[]) => v.map((x) => F.mul(s, x));
  const setOf = (): { items: Item[]; vs: T[][] } => {
    const its = def.need === 'setT' ? vecs.filter((v) => v.name !== spec.a) : vecs;
    if (!its.length) throw new LaError(def.need === 'setT' ? 'Add a second vector: the other vectors form the basis or subspace.' : 'Add a vector first.');
    const vs = its.map((it) => vcells(it));
    if (vs.some((v) => v.length !== vs[0].length)) throw new LaError('The vectors have different dimensions, so they can’t be compared as one set.');
    return { items: its, vs };
  };
  const target = (vs: T[][]): T[] => { const t = A(); if (vs.length && t.length !== vs[0].length) throw new LaError(`The vector A has ${t.length} components, but the other vectors have ${vs[0].length}.`); return t; };
  const sqnorm = (v: T[]): T => ip(v, v);
  /** coef·√S: exact (a radical) for rational numbers, a decimal otherwise. */
  const rad = (coef: T, S: T): { row: Row; value: number; exact: boolean } => {
    if (F.domain === 'q') { const r = radical(coef as unknown as Q, S as unknown as Q); return { row: r.row, value: r.value, exact: r.exact !== null }; }
    const v = F.re(coef) * Math.sqrt(Math.max(0, F.re(S)));
    return { row: fRow(Number(v.toPrecision(10))), value: v, exact: false };
  };
  const normR = (v: T[]) => rad(F.one, sqnorm(v));
  const nonzero = (v: T[], what: string) => { if (zero(v)) throw new LaError(what); };
  const ZERO_NORM = 'The zero vector has no direction: this operation is undefined for it (division by zero).';
  const numRow = (x: number): Row => fRow(x);
  const angleOf = (cosv: number) => Math.acos(Math.max(-1, Math.min(1, cosv)));
  const deg = (r: number) => (r * 180) / Math.PI;
  const vecRows = (cs: Row[]): Node => { const n = matrix(cs.length, 1, cs); n.a = { ...n.a, k: 'vec' }; return n; };
  const unitCells = (v: T[]): { cells: Row[]; exact: boolean; vals: number[] } => {
    const S = sqnorm(v), cs = v.map((x) => rad(F.div(x, S), S));
    return { cells: cs.map((c) => c.row), exact: cs.every((c) => c.exact), vals: cs.map((c) => c.value) };
  };
  const abs = (x: T): T => (F.re(x) < 0 ? F.neg(x) : x);
  const affine = (a: T, b: T, v = 't'): Row => {
    const parts: Row = [];
    if (!F.isZero(a)) parts.push(...R(a));
    if (!F.isZero(b)) {
      const neg = F.re(b) < 0, mag = neg ? F.neg(b) : b, one = F.eq(mag, F.one);
      if (parts.length) parts.push(op(neg ? '−' : '+')); else if (neg) parts.push(op('−'));
      if (!one) parts.push(...R(mag));
      parts.push(id(v));
    }
    return parts.length ? parts : [num('0')];
  };
  const linEq = (coef: T[], rhs: T): Row => {
    const parts: Row = [];
    coef.forEach((c, i) => {
      if (F.isZero(c)) return;
      const neg = F.re(c) < 0, mag = neg ? F.neg(c) : c, one = F.eq(mag, F.one);
      if (parts.length) parts.push(op(neg ? '−' : '+')); else if (neg) parts.push(op('−'));
      if (!one) parts.push(...R(mag));
      parts.push(id(eName(i, coef.length)));
    });
    return [...(parts.length ? parts : [num('0')]), op('='), ...R(rhs)];
  };
  const cross3 = (u: T[], v: T[]): T[] => [F.sub(F.mul(u[1], v[2]), F.mul(u[2], v[1])), F.sub(F.mul(u[2], v[0]), F.mul(u[0], v[2])), F.sub(F.mul(u[0], v[1]), F.mul(u[1], v[0]))];
  const cross2 = (u: T[], v: T[]): T => F.sub(F.mul(u[0], v[1]), F.mul(u[1], v[0]));
  const need3 = (v: T[], what: string) => { if (v.length !== 3) throw new LaError(`${what} needs 3D vectors, but a vector here has ${v.length} component${v.length === 1 ? '' : 's'}.`); };
  const lineSetup = (p: T[], d: T[]) => { same(p, d, 'A line'); nonzero(d, 'A line needs a direction that is not the zero vector.'); };
  const termRows = (u: T[], v: T[], conj = false): Row[] => u.map((x, i) => [...g(conj ? F.conj(x) : x), op('·'), ...g(v[i])]);
  const main = (m: Row, value: number | null = null): Res => ({ main: m, value });
  const bool = (b: boolean): Res => main([id(b ? 'true' : 'false')], b ? 1 : 0);
  const tf = (b: boolean): Row => [id(b ? 'true' : 'false')];
  const realDom = F.domain === 'q' || F.domain === 'f';

  switch (def.id) {
    // ---- basic operations --------------------------------------------------------------------------------------------------------------------
    case 'add': case 'sub': {
      const u = A(), v = B(); same(u, v, def.id === 'add' ? 'Addition' : 'Subtraction');
      const r = def.id === 'add' ? addv(u, v) : subv(u, v);
      L(def.id === 'add' ? 'Sum' : 'Difference', [V(r)]);
      ST(def.id === 'add' ? 'Add the components one by one.' : 'Subtract the components one by one.', [vecRows(u.map((x, i) => [...g(x), op(def.id === 'add' ? '+' : '−'), ...g(v[i]), op('='), ...R(r[i])]))]);
      L('Dimension', ints(r.length));
      return main([V(r)]);
    }
    case 'smul': case 'sdiv': {
      const v = A(), s = sc(spec.scalar);
      if (def.id === 'sdiv' && F.isZero(s)) throw new LaError('Division by zero: the scalar is 0, so v / c is undefined.');
      const r = def.id === 'smul' ? scl(s, v) : v.map((x) => F.div(x, s));
      L(def.id === 'smul' ? 'Scalar multiple' : 'Quotient', [V(r)]);
      ST(def.id === 'smul' ? 'Multiply every component by the scalar.' : 'Divide every component by the scalar.', [vecRows(v.map((x, i) => [...(def.id === 'smul' ? [...g(s), op('·'), ...g(x)] : [...g(x), op('÷'), ...g(s)]), op('='), ...R(r[i])]))]);
      return main([V(r)]);
    }
    case 'norm': {
      const v = A(), S = sqnorm(v), n = normR(v);
      L('Norm ‖v‖', n.row); L('Squared norm ‖v‖²', R(S));
      ST('Add the squares of the components, then take the square root.', [...sumOf(v.map((x) => [pow(g(x), [num('2')])])), op('='), ...R(S)]);
      if (!n.exact && F.domain === 'q') Tx(undefined, 'The norm is an irrational number: it is written as a square root.');
      L('Value', numRow(Number(n.value.toPrecision(10))));
      return main(n.row, n.value);
    }
    case 'unit': {
      const v = A(); nonzero(v, ZERO_NORM);
      const n = normR(v), u = unitCells(v);
      L('Norm ‖v‖', n.row);
      lines.push({ k: 'Unit vector', row: [vecRows(u.cells)] });
      if (F.domain === 'q' && !u.exact) lines.push({ k: 'Unit vector (decimal)', row: [vecNode(u.vals, fRow)] });
      ST('Divide every component by the norm.');
      L('Check: ‖v̂‖ = 1', ints(1));
      return main([vecRows(u.cells)], n.value);
    }
    case 'dist': case 'distpts': {
      const u = A(), v = B(); same(u, v, 'A distance');
      const d = subv(u, v), n = normR(d);
      L('Difference u − v', [V(d)]); L(def.id === 'dist' ? 'Distance ‖u − v‖' : 'Distance', n.row);
      ST('Subtract the vectors, then take the norm of the difference.');
      L('Value', numRow(Number(n.value.toPrecision(10))));
      return main(n.row, n.value);
    }
    case 'equal': {
      const u = A(), v = B();
      if (u.length !== v.length) { Tx('Result', 'Not equal: the dimensions differ.'); L('Dimensions', [...ints(u.length), op(','), ...ints(v.length)]); return bool(false); }
      u.forEach((x, i) => { lines.push({ k: `${i + 1}`, row: [...R(x), op(F.eq(x, v[i]) ? '=' : '≠'), ...R(v[i])] }); });
      const all = u.every((x, i) => F.eq(x, v[i]));
      Tx('Result', all ? 'Equal: every component agrees.' : 'Not equal: at least one component differs.');
      return bool(all);
    }
    case 'iszero': {
      const v = A(), z = zero(v);
      Tx('Result', z ? 'It is the zero vector: every component is 0.' : 'It is not the zero vector.');
      if (!z && F.domain !== 's') L('Norm ‖v‖', normR(v).row);
      return bool(z);
    }
    // ---- products ----------------------------------------------------------------------------------------------------------------------
    case 'dot': {
      const u = A(), v = B(); same(u, v, 'The dot product');
      const d = ip(u, v);
      L('Dot product', R(d));
      ST('Multiply the matching components and add the products.', [...sumOf(termRows(u, v, F.domain === 'c')), op('='), ...R(d)]);
      if (F.domain === 'c') Tx(undefined, 'For complex vectors this is the Hermitian inner product: the first vector is conjugated.');
      else if (realDom) Tx(undefined, F.isZero(d) ? 'The dot product is 0: the vectors are orthogonal.' : F.re(d) > 0 ? 'The dot product is positive: the angle between the vectors is acute.' : 'The dot product is negative: the angle between the vectors is obtuse.');
      return main(R(d), F.domain === 's' ? null : F.re(d));
    }
    case 'cross': {
      const u = A(), v = B(); same(u, v, 'The cross product');
      if (u.length === 2) {
        const z = cross2(u, v); L('Cross product (z component)', R(z));
        Tx(undefined, 'In 2D the cross product is the scalar u₁v₂ − u₂v₁: the z component of the 3D cross product.');
        ST('Take u₁v₂ − u₂v₁.', [...g(u[0]), op('·'), ...g(v[1]), op('−'), ...g(u[1]), op('·'), ...g(v[0]), op('='), ...R(z)]);
        return main(R(z), realDom ? F.re(z) : null);
      }
      need3(u, 'The cross product');
      const r = cross3(u, v);
      L('Cross product', [V(r)]);
      ST('Each component is a 2 × 2 determinant of the other two components.', [vecRows([[...g(u[1]), op('·'), ...g(v[2]), op('−'), ...g(u[2]), op('·'), ...g(v[1])], [...g(u[2]), op('·'), ...g(v[0]), op('−'), ...g(u[0]), op('·'), ...g(v[2])], [...g(u[0]), op('·'), ...g(v[1]), op('−'), ...g(u[1]), op('·'), ...g(v[0])]])]);
      if (realDom) { const n = normR(r); L('Area of the parallelogram ‖u × v‖', n.row); L('Check: orthogonal to u and v', tf(F.isZero(dotp(r, u)) && F.isZero(dotp(r, v)))); return main([V(r)], n.value); }
      return main([V(r)]);
    }
    case 'triple': case 'vtriple': {
      const u = A(), v = B(), w = C(); need3(u, 'This product'); need3(v, 'This product'); need3(w, 'This product');
      const vw = cross3(v, w);
      if (def.id === 'triple') {
        const t = dotp(u, vw);
        L('Cross product v × w', [V(vw)]); L('Scalar triple product', R(t));
        ST('Compute v × w, then take its dot product with u. This equals the determinant of the matrix whose columns are u, v, w.', [...sumOf(termRows(u, vw)), op('='), ...R(t)]);
        if (realDom) { L('Volume of the parallelepiped', R(abs(t))); Tx(undefined, F.isZero(t) ? 'The triple product is 0: the three vectors are coplanar.' : F.re(t) > 0 ? 'Positive: u, v, w form a right-handed system.' : 'Negative: u, v, w form a left-handed system.'); }
        return main(R(t), realDom ? F.re(t) : null);
      }
      const r = cross3(u, vw);
      L('Inner cross product v × w', [V(vw)]); L('Vector triple product', [V(r)]);
      const bac = subv(scl(dotp(u, w), v), scl(dotp(u, v), w));
      L('Check: v (u · w) − w (u · v)', [V(bac)]);
      Tx(undefined, r.every((x, i) => F.eq(x, bac[i])) ? 'Verified: the BAC–CAB identity holds.' : 'Not verified within the tolerance.');
      return main([V(r)]);
    }
    case 'hadamard': {
      const u = A(), v = B(); same(u, v, 'The Hadamard product');
      const r = u.map((x, i) => F.mul(x, v[i]));
      L('Hadamard product', [V(r)]); ST('Multiply the matching components.', [vecRows(u.map((x, i) => [...g(x), op('·'), ...g(v[i]), op('='), ...R(r[i])]))]);
      return main([V(r)]);
    }
    case 'outer': {
      const u = A(), v = B(); if (u.length * v.length > 40000) throw new LaError('The outer product would be too large.');
      const m = u.map((x) => v.map((y) => F.mul(x, y)));
      L('Outer product u vᵀ', [M(m)]); L('Size', [...ints(u.length), op('×'), ...ints(v.length)]);
      ST('Entry (i, j) is uᵢ · vⱼ.');
      Tx(undefined, 'Its rank is 1 unless one of the vectors is zero.');
      return main([M(m)]);
    }
    // ---- angles and geometric relationships ------------------------------------------------------------------------------------------------------
    case 'dircos': {
      const v = A(); nonzero(v, ZERO_NORM);
      const S = sqnorm(v), n = normR(v), cs = v.map((x) => rad(F.div(x, S), S));
      L('Norm ‖v‖', n.row);
      cs.forEach((c, i) => lines.push({ k: `cos α${'₁₂₃₄₅₆₇₈₉'[i] ?? i + 1}`, row: c.row }));
      L('Angles with the axes (degrees)', lst(cs.map((c) => numRow(Number(deg(angleOf(c.value)).toFixed(6))))));
      ST('Divide each component by the norm: cos αᵢ = vᵢ / ‖v‖.');
      Tx(undefined, 'The squares of the direction cosines add up to 1.');
      return main([vecRows(cs.map((c) => c.row))], null);
    }
    case 'angle': {
      const u = A(), v = B(); same(u, v, 'The angle'); nonzero(u, ZERO_NORM); nonzero(v, ZERO_NORM);
      const d = dotp(u, v), P = F.mul(sqnorm(u), sqnorm(v));
      const c = rad(F.div(d, P), P), th = angleOf(c.value);
      L('Dot product', R(d)); L('cos θ', c.row);
      L('Angle θ (radians)', numRow(Number(th.toPrecision(10)))); L('Angle θ (degrees)', numRow(Number(deg(th).toPrecision(10))));
      ST('cos θ = (u · v) / (‖u‖ ‖v‖), then θ = arccos(cos θ).');
      if (F.domain === 'q') Tx(undefined, APPROX);
      return main(numRow(Number(th.toPrecision(10))), th);
    }
    case 'proj': {
      const u = A(), v = B(); same(u, v, 'A projection'); nonzero(v, 'The projection onto the zero vector is undefined.');
      const d = dotp(u, v), vv = dotp(v, v), k = F.div(d, vv), p = scl(k, v), rej = subv(u, p);
      L('Dot product u · v', R(d));
      const s = rad(F.div(d, vv), vv);
      L('Scalar projection (u · v) / ‖v‖', s.row); L('Vector projection', [V(p)]); L('Component orthogonal to v', [V(rej)]);
      ST('proj = ((u · v) / (v · v)) v, and the component orthogonal to v is u − proj.', [...g(k), op('·'), V(v), op('='), V(p)]);
      L('Check: (u − proj) · v = 0', tf(F.isZero(dotp(rej, v))));
      return main([V(p)], s.value);
    }
    case 'orth': case 'perp': {
      const u = A(), v = B(); same(u, v, def.id === 'orth' ? 'The orthogonality test' : 'The perpendicularity test');
      const d = dotp(u, v), ok = F.isZero(d);
      L('Dot product', R(d));
      ST('Two vectors are orthogonal exactly when their dot product is 0.');
      if (def.id === 'orth') { Tx('Result', ok ? 'Orthogonal: the dot product is 0 (a zero vector is orthogonal to every vector).' : 'Not orthogonal: the dot product is not 0.'); return bool(ok); }
      const nz = !zero(u) && !zero(v);
      Tx('Result', ok && nz ? 'Perpendicular: both vectors are non-zero and their dot product is 0.' : ok ? 'Not perpendicular: a zero vector has no direction, so it makes no right angle (it is only orthogonal).' : 'Not perpendicular: the dot product is not 0.');
      return bool(ok && nz);
    }
    case 'parallel': {
      const u = A(), v = B(); same(u, v, 'The parallelism test');
      const r = rankOf(F, [u, v]);
      L('Rank of [u, v]', ints(r));
      ST('Two vectors are parallel when the matrix with them as rows has rank 1 (or 0).');
      if (zero(u) || zero(v)) { Tx('Result', 'Parallel: a zero vector is parallel to every vector (but it has no direction).'); return bool(true); }
      const par = r === 1;
      if (par) {
        const i = u.findIndex((x) => !F.isZero(x)), lam = F.div(v[i], u[i]);
        L('v = λ u with λ', R(lam)); Tx('Result', F.re(lam) > 0 ? 'Parallel: the vectors point the same way.' : 'Parallel: the vectors point in opposite directions (antiparallel).');
      } else Tx('Result', 'Not parallel: the vectors are linearly independent.');
      return bool(par);
    }
    case 'sangle': {
      const u = A(), v = B(); if (u.length !== 2 || v.length !== 2) throw new LaError('The signed angle needs 2D vectors.');
      nonzero(u, ZERO_NORM); nonzero(v, ZERO_NORM);
      const x = F.re(dotp(u, v)), y = F.re(cross2(u, v)), th = Math.atan2(y, x);
      L('Dot product', R(dotp(u, v))); L('Cross product u₁v₂ − u₂v₁', R(cross2(u, v)));
      L('Signed angle (radians)', numRow(Number(th.toPrecision(10)))); L('Signed angle (degrees)', numRow(Number(deg(th).toPrecision(10))));
      ST('θ = atan2(u₁v₂ − u₂v₁, u · v): positive when v is counter-clockwise from u.');
      Tx(undefined, th > 0 && th < Math.PI ? 'Counter-clockwise from u to v.' : th < 0 ? 'Clockwise from u to v.' : 'u and v are parallel (same way or exactly opposite).');
      return main(numRow(Number(th.toPrecision(10))), th);
    }
    case 'orient': {
      const u = A(), v = B();
      if (u.length === 2 && v.length === 2) {
        const z = cross2(u, v); L('Determinant det[u v]', R(z));
        Tx('Orientation', F.isZero(z) ? 'Collinear: the vectors are parallel, so there is no orientation.' : F.re(z) > 0 ? 'Positive (counter-clockwise): the pair (u, v) is right-handed.' : 'Negative (clockwise): the pair (u, v) is left-handed.');
        ST('The sign of det[u v] gives the orientation of the pair.');
        return main(R(z), F.re(z));
      }
      const w = C(); need3(u, 'The orientation'); need3(v, 'The orientation'); need3(w, 'The orientation');
      const t = dotp(u, cross3(v, w)); L('Triple product u · (v × w)', R(t));
      Tx('Orientation', F.isZero(t) ? 'Coplanar: the three vectors lie in one plane, so there is no orientation.' : F.re(t) > 0 ? 'Positive: (u, v, w) is a right-handed system.' : 'Negative: (u, v, w) is a left-handed system.');
      ST('The sign of the scalar triple product gives the handedness.');
      return main(R(t), F.re(t));
    }
    // ---- linear combinations and span ------------------------------------------------------------------------------------------------------------
    case 'lincomb': case 'wsum': {
      const set = def.id === 'lincomb' ? [A(), B()] : setOf().vs;
      const cs = textList(spec.coeffs).map((t) => F.cell(rowOf(t)));
      if (cs.length !== set.length) throw new LaError(def.id === 'lincomb' ? 'Give exactly two coefficients, separated by commas (for example 2, −3).' : 'Give one weight for every vector, in order, separated by commas.');
      if (set.some((v) => v.length !== set[0].length)) throw new LaError('A linear combination needs vectors of the same dimension.');
      const r = set.reduce((acc, v, i) => addv(acc, scl(cs[i], v)), set[0].map(() => F.zero));
      L('Coefficients', lst(cs.map((c) => R(c))));
      L(def.id === 'lincomb' ? 'Linear combination' : 'Weighted sum', [V(r)]);
      ST('Multiply each vector by its coefficient and add the results.', [...join(cs.map((c, i) => [...g(c), op('·'), V(set[i])]), op('+')), op('='), V(r)]);
      if (def.id === 'wsum') { const tot = cs.reduce((s, c) => F.add(s, c), F.zero); L('Sum of the weights', R(tot)); if (!F.isZero(tot) && F.domain !== 's') L('Weighted mean (divided by the sum of the weights)', [V(r.map((x) => F.div(x, tot)))]); }
      return main([V(r)]);
    }
    case 'span': {
      const { vs } = setOf(), M0 = transpose(vs), r = rankOf(F, M0), n = vs[0].length;
      L('Number of vectors', ints(vs.length)); L('Dimension of the space', ints(n)); L('Dimension of the span (rank)', ints(r));
      ST('The dimension of the span is the rank of the matrix whose columns are the vectors.');
      Tx('Geometry', r === 0 ? 'The span is only the zero vector (a point).' : r === 1 ? 'The span is a line through the origin.' : r === n ? 'The span is the whole space.' : r === 2 ? 'The span is a plane through the origin.' : 'The span is a subspace through the origin.');
      colspace(F, M0).forEach((c, i) => lines.push({ k: i === 0 ? 'Basis of the span (pivot columns)' : undefined, row: [V(c)] }));
      return main(ints(r), r);
    }
    case 'basis': case 'verifybasis': {
      const { vs } = setOf(), M0 = transpose(vs), n = vs[0].length, r = eliminate(F, M0, false).pivots.length;
      if (def.id === 'verifybasis') {
        const ok = vs.length === n && r === n;
        L('Number of vectors', ints(vs.length)); L('Dimension of the space', ints(n)); L('Rank', ints(r));
        ST('The vectors form a basis of the whole space when there are exactly n of them and they are linearly independent (rank n).');
        Tx('Result', ok ? 'Yes: the vectors form a basis.' : vs.length !== n ? 'No: a basis needs exactly as many vectors as the dimension of the space.' : 'No: the vectors are linearly dependent.');
        return bool(ok);
      }
      const keep = colspace(F, M0); keep.forEach((c, i) => lines.push({ k: i === 0 ? 'Basis of the span' : undefined, row: [V(c)] }));
      L('Dimension', ints(r));
      const full = keep.slice(), added: T[][] = [];
      for (const ei of identity(F, n)) { if (full.length >= n) break; if (rankOf(F, transpose([...full, ei])) > full.length) { full.push(ei); added.push(ei); } }
      added.forEach((c, i) => lines.push({ k: i === 0 ? 'Added to extend it to a basis of the whole space' : undefined, row: [V(c)] }));
      ST('Keep the pivot columns (the vectors that add a new direction), then add standard unit vectors while the rank grows.');
      return main([M(transpose(full))], r);
    }
    case 'coords': case 'changebasis': {
      const { vs } = setOf(), t = target(vs), M0 = transpose(vs), n = t.length;
      if (def.id === 'coords') {
        const sol = solveSystem(F as Field<T>, M0, t);
        if (sol.kind === 'none') { Tx('Result', 'A is not in the span of the other vectors, so it has no coordinates relative to them.'); return main([num('∅')]); }
        if (sol.kind === 'infinite') { Tx('Result', 'The other vectors are linearly dependent (not a basis): the coordinates are not unique.'); L('One choice of coordinates', [V(sol.particular)]); return main([V(sol.particular)]); }
        L('Coordinates [A]', [V(sol.x)]);
        ST('Solve c₁v₁ + … + cₖvₖ = A for the coefficients cᵢ.', [...join(sol.x.map((c, i) => [...g(c), op('·'), V(vs[i])]), op('+')), op('='), V(t)]);
        Tx(undefined, 'These are the coordinates of A relative to the basis made of the other vectors, in order.');
        return main([V(sol.x)]);
      }
      if (vs.length !== n) throw new LaError('A change of basis needs as many other vectors as the dimension: they form the new basis.');
      const inv = inverseM(F, M0);
      L('Transition matrix P (basis vectors as columns)', [M(M0)]); L('Inverse P⁻¹', [M(inv)]);
      const coords = mulM(F, inv, t.map((x) => [x])).map((r) => r[0]), back = mulM(F, M0, t.map((x) => [x])).map((r) => r[0]);
      L('Coordinates of A in the new basis: P⁻¹ A', [V(coords)]); L('A read as coordinates, in the standard basis: P A', [V(back)]);
      ST('To pass from standard coordinates to the new basis multiply by P⁻¹; the other way, multiply by P.');
      return main([V(coords)]);
    }
    case 'dimension': {
      const { vs } = setOf(), r = rankOf(F, transpose(vs));
      L('Dimension of the span', ints(r)); L('Dimension of the ambient space', ints(vs[0].length)); L('Codimension', ints(vs[0].length - r));
      ST('The dimension of a span is the number of linearly independent vectors among them (the rank).');
      return main(ints(r), r);
    }
    case 'subspace': {
      const { vs } = setOf(), n = vs[0].length;
      const inSet = (v: T[]) => vs.some((w) => w.every((x, i) => F.eq(x, v[i])));
      const hasZero = vs.some(zero), closedAdd = vs.length <= 40 && vs.every((u) => vs.every((v) => inSet(addv(u, v)))), closedScale = vs.every((v) => inSet(scl(F.int(-1), v)) && inSet(scl(F.int(2), v)));
      L('The set contains the zero vector', tf(hasZero)); L('Closed under addition', tf(closedAdd)); L('Closed under scalar multiples', tf(closedScale));
      const ok = hasZero && closedAdd && closedScale;
      Tx('Result', ok ? 'The set itself is a subspace.' : 'The set itself is not a subspace.');
      L('The smallest subspace containing it is their span, of dimension', ints(rankOf(F, transpose(vs)))); L('Dimension of the ambient space', ints(n));
      ST('A subspace contains the zero vector and is closed under addition and scalar multiplication. Any span is a subspace.');
      return bool(ok);
    }
    // ---- linear independence and dependence ----------------------------------------------------------------------------------------------------
    case 'indep': case 'dep': case 'rank': case 'maxind': case 'depcoef': case 'nullspace': {
      const { items: its, vs } = setOf(), M0 = transpose(vs), e = eliminate(F, M0, false), r = e.pivots.length, k = vs.length;
      if (def.id === 'rank') { L('Rank', ints(r)); ST('The rank is the number of pivots after row reduction of the matrix with the vectors as columns.'); return main(ints(r), r); }
      if (def.id === 'maxind') {
        L('Number of vectors', ints(k)); L('Size of a maximal independent subset (rank)', ints(r));
        e.pivots.forEach((p, i) => lines.push({ k: i === 0 ? 'Vectors kept' : undefined, row: [id(its[p].name), op('='), V(vs[p])] }));
        const dropped = its.filter((_, i) => !e.pivots.includes(i)).map((x) => x.name);
        if (dropped.length) L('Vectors left out (they depend on the kept ones)', lst(dropped.map((n) => [id(n)])));
        ST('The pivot columns of the row-reduced matrix are the vectors to keep.');
        return main(ints(r), r);
      }
      const ns = nullspace(F, M0);
      const relation = (c: T[]): Row => [...join(c.map((x, j) => [...g(x), op('·'), id(its[j].name)]), op('+')), op('='), num('0')];
      if (def.id === 'indep' || def.id === 'dep') {
        const ind = r === k;
        L('Number of vectors', ints(k)); L('Rank', ints(r));
        ST('The vectors are linearly independent exactly when the rank equals their number.');
        if (def.id === 'indep') Tx('Result', ind ? 'Linearly independent: no vector is a combination of the others.' : 'Linearly dependent: at least one vector is a combination of the others.');
        else Tx('Result', ind ? 'Not linearly dependent: the vectors are independent.' : 'Linearly dependent: a non-trivial combination of them gives the zero vector.');
        if (!ind && ns[0]) lines.push({ k: 'A dependence relation', row: relation(ns[0]) });
        return bool(def.id === 'indep' ? ind : !ind);
      }
      L('Number of vectors', ints(k)); L('Rank', ints(r)); L('Nullity (number of independent relations)', ints(ns.length));
      if (!ns.length) { Tx(undefined, 'Only the trivial relation exists: the vectors are linearly independent, so the null space is {0}.'); return main([num('0')], 0); }
      ns.forEach((c, i) => lines.push({ k: i === 0 ? (def.id === 'depcoef' ? 'Coefficients of the relations' : 'Basis of the null space') : undefined, row: [V(c)] }));
      if (def.id === 'depcoef') ns.forEach((c, i) => lines.push({ k: i === 0 ? 'Written out (they add up to the zero vector)' : undefined, row: relation(c) }));
      ST('Solve c₁v₁ + … + cₖvₖ = 0: the null space of the matrix with the vectors as columns holds all the coefficient lists.');
      Tx(undefined, 'Rank + nullity = number of vectors.');
      return main([M(transpose(ns))], ns.length);
    }
    case 'gs': case 'orthonormal': {
      const { vs } = setOf(), ortho: T[][] = [], dropped: number[] = [];
      vs.forEach((v, i) => {
        let w = v.slice();
        for (const u of ortho) w = subv(w, scl(F.div(ip(u, w), ip(u, u)), u));
        if (zero(w)) dropped.push(i + 1); else ortho.push(w);
      });
      ortho.forEach((u, i) => lines.push({ k: i === 0 ? 'Orthogonal vectors (not normalised)' : undefined, row: [V(u)] }));
      if (dropped.length) L('Vectors left out (they depend on the earlier ones)', lst(dropped.map((n) => ints(n))));
      ST('Subtract from each vector its projections onto the vectors already found: wₖ = vₖ − Σ ((wⱼ · vₖ) / (wⱼ · wⱼ)) wⱼ.');
      if (def.id === 'gs') {
        const chk = ortho.every((u, i) => ortho.every((w, j) => i === j || F.isZero(ip(u, w))));
        Tx('Check', chk ? 'Verified: the vectors are pairwise orthogonal.' : 'Not verified within the tolerance.');
        return main(ortho.length ? [M(transpose(ortho))] : [num('0')], ortho.length);
      }
      const un = ortho.map(unitCells);
      un.forEach((u, i) => lines.push({ k: i === 0 ? 'Orthonormal basis' : undefined, row: [vecRows(u.cells)] }));
      if (F.domain === 'q' && !un.every((u) => u.exact)) un.forEach((u, i) => lines.push({ k: i === 0 ? 'Orthonormal basis (decimal)' : undefined, row: [vecNode(u.vals, fRow)] }));
      ST('Divide every orthogonal vector by its norm.');
      const cells = un.length ? un[0].cells.flatMap((_, r) => un.map((u) => u.cells[r])) : [[num('0')]];
      return main([matrix(un[0]?.cells.length ?? 1, un.length || 1, cells)], un.length);
    }
    // ---- projections and distances -------------------------------------------------------------------------------------------------------------
    case 'projsub': case 'distsub': case 'lsq': case 'resid': {
      const { vs } = setOf(), t = target(vs);
      const basis = eliminate(F, transpose(vs), false).pivots.map((i) => vs[i]);
      if (!basis.length) throw new LaError('The other vectors span only the zero vector.');
      const S = transpose(basis), St = transpose(S);
      const sol = solveSystem(F as Field<T>, mulM(F, St, S), mulM(F, St, t.map((q) => [q])).map((r) => r[0]));
      if (sol.kind !== 'unique') throw new LaError('The normal equations have no unique solution.');
      const x = sol.x, p = mulM(F, S, x.map((q) => [q])).map((r) => r[0]), res = subv(t, p), n = normR(res);
      if (def.id === 'lsq') {
        L('Least-squares coefficients x̂', [V(x)]); L('Projection S x̂', [V(p)]); L('Residual A − S x̂', [V(res)]); L('Squared length of the residual', R(sqnorm(res)));
        ST('Solve the normal equations Sᵀ S x̂ = Sᵀ A, where the columns of S are the other vectors.');
        if (basis.length < vs.length) Tx(undefined, 'Some vectors depend on the others and were left out of the fit.');
        return main([V(x)]);
      }
      if (def.id === 'projsub') {
        L('Projection onto the span', [V(p)]); L('Component orthogonal to the span', [V(res)]);
        ST('proj = S (Sᵀ S)⁻¹ Sᵀ A, where the columns of S are the other vectors.');
        L('Check: the residual is orthogonal to every vector', tf(basis.every((b) => F.isZero(ip(b, res)))));
        return main([V(p)]);
      }
      if (def.id === 'resid') { L('Projection onto the span', [V(p)]); L('Residual A − projection', [V(res)]); ST('Subtract the projection of A onto the span of the other vectors from A.'); return main([V(res)]); }
      L('Projection onto the span', [V(p)]); L('Distance', n.row); L('Value', numRow(Number(n.value.toPrecision(10)))); ST('The distance from A to the subspace is the norm of A − proj.');
      return main(n.row, n.value);
    }
    case 'distline': {
      const pnt = A(), q = B(), d = C(); same(pnt, q, 'A distance'); lineSetup(q, d); same(pnt, d, 'A distance');
      const w = subv(pnt, q), k = F.div(ip(d, w), ip(d, d)), foot = addv(q, scl(k, d)), rej = subv(w, scl(k, d)), n = normR(rej);
      L('Vector from the line’s point to A', [V(w)]); L('Closest point on the line', [V(foot)]); L('Distance', n.row); L('Value', numRow(Number(n.value.toPrecision(10))));
      ST('Remove from A − B its projection onto the direction C; the length of what is left is the distance.');
      return main(n.row, n.value);
    }
    case 'distplane': {
      const pnt = A(), q = B(), nv = C(); same(pnt, q, 'A distance'); same(pnt, nv, 'A distance'); nonzero(nv, 'A plane needs a normal vector that is not the zero vector.');
      const w = subv(pnt, q), s = dotp(nv, w), nn = dotp(nv, nv), sd = rad(F.div(s, nn), nn), ad = rad(F.div(abs(s), nn), nn), foot = subv(pnt, scl(F.div(s, nn), nv));
      L('n · (A − B)', R(s)); L('Signed distance', sd.row); L('Distance', ad.row); L('Closest point on the plane', [V(foot)]);
      ST('distance = |n · (A − B)| / ‖n‖; the sign says on which side of the plane A is.');
      return main(ad.row, ad.value);
    }
    // ---- lines and planes --------------------------------------------------------------------------------------------------------------------
    case 'paramline': case 'vecline': case 'line2pts': {
      const p = A(), q = B(); same(p, q, 'A line');
      const d = def.id === 'line2pts' ? subv(q, p) : q;
      lineSetup(p, d);
      if (def.id === 'line2pts') L('Direction B − A', [V(d)]);
      if (def.id !== 'paramline') L('Vector equation', [id('r'), group([id('t')]), op('='), V(p), op('+'), id('t'), op('·'), V(d)]);
      if (def.id !== 'vecline') p.forEach((a, i) => lines.push({ k: i === 0 ? 'Parametric equations' : undefined, row: [id(eName(i, p.length)), op('='), ...affine(a, d[i])] }));
      if (def.id === 'vecline') {
        const symm = p.map((a, i) => (F.isZero(d[i]) ? null : [group([id(eName(i, p.length)), ...(F.isZero(a) ? [] : [op('−'), ...g(a)])]), op('/'), ...g(d[i])] as Row)).filter((x): x is Row => !!x);
        if (symm.length > 1) L('Symmetric form', join(symm, op('=')));
        p.forEach((a, i) => { if (F.isZero(d[i])) lines.push({ k: 'Constant coordinate', row: [id(eName(i, p.length)), op('='), ...R(a)] }); });
        L('Length of the direction ‖d‖', normR(d).row);
      }
      if (def.id === 'line2pts') { L('Midpoint of the segment', [V(p.map((a, i) => F.div(F.add(a, q[i]), F.int(2))))]); L('Length of the segment', normR(d).row); Tx(undefined, 'The parameter t = 0 gives A and t = 1 gives B.'); }
      ST('A line is a point plus a multiple of a direction vector: r(t) = A + t d.');
      return main([V(p), op('+'), id('t'), op('·'), V(d)]);
    }
    case 'planeeq': case 'plane3': case 'normal': {
      let nv: T[], pt: T[];
      if (def.id === 'planeeq') { pt = A(); nv = B(); same(pt, nv, 'A plane'); nonzero(nv, 'A plane needs a normal vector that is not the zero vector.'); }
      else if (def.id === 'plane3') {
        pt = A(); const q = B(), r = C(); need3(pt, 'A plane through three points'); need3(q, 'A plane through three points'); need3(r, 'A plane through three points');
        const u = subv(q, pt), v = subv(r, pt); nv = cross3(u, v);
        L('Edge B − A', [V(u)]); L('Edge C − A', [V(v)]);
        if (zero(nv)) throw new LaError('The three points lie on one line, so they don’t determine a plane.');
        L('Normal vector (B − A) × (C − A)', [V(nv)]); L('Area of the triangle', [num('0.5'), op('·'), ...normR(nv).row]);
        ST('The normal of the plane is the cross product of two edges.');
      } else {
        const u = A(), v = B(); same(u, v, 'A normal vector');
        if (u.length === 2) {
          nonzero(u, ZERO_NORM); nv = [F.neg(u[1]), u[0]];
          L('Normal (rotated 90° counter-clockwise)', [V(nv)]); L('Unit normal', [vecRows(unitCells(nv).cells)]); ST('In 2D a normal of (a, b) is (−b, a).');
          return main([V(nv)]);
        }
        need3(u, 'A normal vector'); nv = cross3(u, v);
        if (zero(nv)) throw new LaError('The two vectors are parallel, so they span no plane and have no unique normal.');
        L('Normal vector u × v', [V(nv)]); L('Unit normal', [vecRows(unitCells(nv).cells)]); ST('The normal of the plane spanned by two vectors is their cross product.');
        return main([V(nv)]);
      }
      const d = dotp(nv, pt);
      L('Plane equation', linEq(nv, d)); L('Normal vector n', [V(nv)]);
      if (def.id === 'planeeq') { L('Constant d = n · A', R(d)); ST('The plane is all points x with n · (x − A) = 0, that is n · x = n · A.'); } else ST('Then n · x = n · A for any point x of the plane.');
      return main(linEq(nv, d));
    }
    case 'lineint': {
      const a = A(), b = B(), c = C(), d = D(); same(a, b, 'Lines'); same(a, c, 'Lines'); same(a, d, 'Lines'); lineSetup(a, b); lineSetup(c, d);
      const sol = solveSystem(F as Field<T>, transpose([b, d.map((x) => F.neg(x))]), subv(c, a));
      L('Line 1', [V(a), op('+'), id('t'), op('·'), V(b)]); L('Line 2', [V(c), op('+'), id('s'), op('·'), V(d)]);
      ST('Solve A + t B = C + s D for t and s: the linear system [B  −D] (t, s)ᵀ = C − A.');
      if (sol.kind === 'none') { Tx('Result', rankOf(F, [b, d]) === 1 ? 'The lines are parallel and distinct: they never meet.' : 'The lines are skew: they do not meet.'); return main([num('∅')]); }
      if (sol.kind === 'infinite') { Tx('Result', 'The lines coincide: every point of one is a point of the other.'); return main([id('line')]); }
      const pt = addv(a, scl(sol.x[0], b));
      L('Parameters t and s', lst([R(sol.x[0]), R(sol.x[1])])); L('Intersection point', [V(pt)]);
      return main([V(pt)]);
    }
    case 'lineplane': {
      const a = A(), b = B(), c = C(), nv = D(); same(a, b, 'A line and a plane'); same(a, c, 'A line and a plane'); same(a, nv, 'A line and a plane'); lineSetup(a, b); nonzero(nv, 'A plane needs a normal vector that is not the zero vector.');
      const den = dotp(nv, b), top = dotp(nv, subv(c, a));
      L('Plane equation', linEq(nv, dotp(nv, c)));
      ST('Put A + t B into n · x = n · C and solve for t: t = n · (C − A) / (n · B).');
      if (F.isZero(den)) { Tx('Result', F.isZero(top) ? 'The line lies in the plane: every point of it is common.' : 'The line is parallel to the plane and does not meet it.'); return main(F.isZero(top) ? [id('line')] : [num('∅')]); }
      const t = F.div(top, den), pt = addv(a, scl(t, b));
      L('Parameter t', R(t)); L('Intersection point', [V(pt)]);
      return main([V(pt)]);
    }
    case 'planeint': {
      const a = A(), n1 = B(), c = C(), n2 = D(); need3(a, 'Two planes'); need3(n1, 'Two planes'); need3(c, 'Two planes'); need3(n2, 'Two planes');
      nonzero(n1, 'A plane needs a normal vector that is not the zero vector.'); nonzero(n2, 'A plane needs a normal vector that is not the zero vector.');
      const d1 = dotp(n1, a), d2 = dotp(n2, c), dir = cross3(n1, n2);
      L('Plane 1', linEq(n1, d1)); L('Plane 2', linEq(n2, d2));
      ST('The line of intersection has the direction n₁ × n₂; a point on it solves both plane equations together with d · x = 0.');
      if (zero(dir)) { const coincide = rankOf(F, [[...n1, d1], [...n2, d2]]) === 1; Tx('Result', coincide ? 'The planes coincide.' : 'The planes are parallel and distinct: they never meet.'); return main(coincide ? [id('plane')] : [num('∅')]); }
      const pt = mulM(F, inverseM(F, [n1, n2, dir]), [[d1], [d2], [F.zero]]).map((r) => r[0]);
      L('Direction n₁ × n₂', [V(dir)]); L('A point on the line', [V(pt)]); L('Line of intersection', [id('r'), group([id('t')]), op('='), V(pt), op('+'), id('t'), op('·'), V(dir)]);
      return main([V(pt), op('+'), id('t'), op('·'), V(dir)]);
    }
    case 'distparlines': case 'distparplanes': {
      const a = A(), b = B(), c = C(), d = D(); same(a, b, 'This distance'); same(a, c, 'This distance'); same(a, d, 'This distance');
      nonzero(b, 'A direction or normal must not be the zero vector.'); nonzero(d, 'A direction or normal must not be the zero vector.');
      if (rankOf(F, [b, d]) !== 1) throw new LaError(def.id === 'distparlines' ? 'The lines are not parallel, so “the distance between parallel lines” is not defined for them.' : 'The planes are not parallel, so “the distance between parallel planes” is not defined for them.');
      const w = subv(c, a);
      if (def.id === 'distparlines') {
        const k = F.div(ip(b, w), ip(b, b)), rej = subv(w, scl(k, b)), n = normR(rej);
        L('Vector C − A', [V(w)]); L('Component of C − A across the lines', [V(rej)]); L('Distance', n.row); ST('The distance is the length of C − A with its component along the direction removed.');
        return main(n.row, n.value);
      }
      const s = dotp(b, w), nn = dotp(b, b), r = rad(F.div(abs(s), nn), nn);
      L('n · (C − A)', R(s)); L('Distance', r.row); ST('distance = |n · (C − A)| / ‖n‖.');
      return main(r.row, r.value);
    }
    // ---- advanced ----------------------------------------------------------------------------------------------------------------------
    case 'ndim': case 'norms': case 'pnorm': {
      const v = A(), n = v.length, mag = v.map((x) => F.abs(x));
      const l1 = mag.reduce((s, x) => s + x, 0), linf = Math.max(...mag), l2 = normR(v);
      const total = v.reduce((s, x) => F.add(s, x), F.zero);
      if (def.id === 'pnorm') {
        const ptxt = spec.p.trim().toLowerCase(), pv = ptxt === 'inf' || ptxt === '∞' ? Infinity : Number(ptxt.replace('−', '-'));
        if (!(pv >= 1)) throw new LaError('The exponent p has to be a number of at least 1 (or inf).');
        const val = pv === Infinity ? linf : Math.pow(mag.reduce((s, x) => s + Math.pow(x, pv), 0), 1 / pv);
        L('p-norm', numRow(Number(val.toPrecision(10)))); ST('‖v‖ₚ = (Σ |vᵢ|ᵖ)^(1/p); for p = ∞ it is the largest |vᵢ|.');
        return main(numRow(Number(val.toPrecision(10))), val);
      }
      if (def.id === 'ndim') { L('Dimension n', ints(n)); L('Components', [V(v)]); L('Sum of the components', R(total)); L('Mean', R(F.div(total, F.int(n)))); }
      L('L¹ norm (sum of |vᵢ|)', F.domain === 'q' ? R(v.reduce((s, x) => F.add(s, abs(x)), F.zero)) : numRow(Number(l1.toPrecision(10))));
      L('L² norm (Euclidean)', l2.row);
      L('L∞ norm (largest |vᵢ|)', F.domain === 'q' ? R(v.reduce((s, x) => (F.re(abs(x)) > F.re(s) ? abs(x) : s), F.zero)) : numRow(Number(linf.toPrecision(10))));
      if (def.id === 'norms') ST('L¹ adds the absolute values, L² is the square root of the sum of squares, L∞ is the largest absolute value.');
      else { if (realDom) { L('Smallest component', R(v.reduce((s, x) => (F.re(x) < F.re(s) ? x : s), v[0]))); L('Largest component', R(v.reduce((s, x) => (F.re(x) > F.re(s) ? x : s), v[0]))); } ST('A vector with n components lives in an n-dimensional space; every operation checks the dimensions first.'); }
      return main(l2.row, l2.value);
    }
    case 'cinfo': {
      const u = A(), v = B(); same(u, v, 'The Hermitian inner product');
      L('Conjugate of A', [V(u.map((x) => F.conj(x)))]); L('Real part of A', [vecNode(u.map((x) => F.re(x)), fRow)]); L('Imaginary part of A', [vecNode(u.map((x) => F.im(x)), fRow)]);
      L('Norm ‖A‖ = √(Σ |aᵢ|²)', normR(u).row);
      const h = ip(u, v); L('Hermitian inner product ⟨A, B⟩ = Σ conj(aᵢ) bᵢ', R(h));
      ST('Conjugate the first vector, multiply the matching components, then add.', [...sumOf(termRows(u, v, true)), op('='), ...R(h)]);
      return main(R(h), F.re(h));
    }
    case 'winner': {
      const u = A(), v = B(); same(u, v, 'A weighted inner product');
      const w = textList(spec.weights).map((t) => F.cell(rowOf(t)));
      if (w.length !== u.length) throw new LaError('Give one weight for every component, separated by commas.');
      if (w.some((x) => F.re(x) <= 0)) throw new LaError('Every weight has to be positive for this to be an inner product.');
      const d = u.reduce((s, x, i) => F.add(s, F.mul(w[i], F.mul(x, v[i]))), F.zero), nn = u.reduce((s, x, i) => F.add(s, F.mul(w[i], F.mul(x, x))), F.zero);
      L('Weights', [V(w)]); L('Weighted inner product Σ wᵢ uᵢ vᵢ', R(d)); L('Induced norm of u', rad(F.one, nn).row);
      ST('Multiply each product uᵢ vᵢ by its weight wᵢ, then add.');
      return main(R(d), F.re(d));
    }
    case 'ginner': {
      const u = A(), v = B(), G0 = find(spec, spec.c);
      if (G0.rows !== G0.cols) throw new LaError('The matrix G has to be square: choose a square matrix as operand C.');
      if (G0.rows !== u.length) throw new LaError(`The matrix G is ${G0.rows}×${G0.cols}, but the vectors have ${u.length} components.`);
      same(u, v, 'An inner product');
      const Gm: Mx<T> = Array.from({ length: G0.rows }, (_, r) => Array.from({ length: G0.cols }, (_, c) => F.cell(G0.cells[r * G0.cols + c])));
      const sym = Gm.every((r, i) => r.every((x, j) => F.eq(x, Gm[j][i])));
      let pd = sym;
      for (let k = 1; k <= Gm.length && pd; k++) {
        const e = eliminate(F, Gm.slice(0, k).map((r) => r.slice(0, k)), false), det = e.pivots.length < k ? F.zero : (e.swaps % 2 ? F.neg(e.scale) : e.scale);
        if (F.re(det) <= 0) pd = false;
      }
      L('Symmetric', tf(sym)); L('Positive definite (all leading minors > 0)', tf(pd));
      if (!pd) Tx(undefined, 'G is not symmetric positive definite, so this is a bilinear form, not an inner product.');
      const Gv = mulM(F, Gm, v.map((x) => [x])).map((r) => r[0]), d = dotp(u, Gv), nn = dotp(u, mulM(F, Gm, u.map((x) => [x])).map((r) => r[0]));
      L('G v', [V(Gv)]); L('Inner product uᵀ G v', R(d)); if (pd) L('Induced norm of u', rad(F.one, nn).row);
      ST('Multiply G by v, then take the dot product with u.');
      return main(R(d), F.re(d));
    }
    case 'orthcomp': {
      const { vs } = setOf(), ns = nullspace(F, vs), r = rankOf(F, vs), n = vs[0].length;
      L('Dimension of the space', ints(n)); L('Dimension of the span', ints(r)); L('Dimension of the orthogonal complement', ints(n - r));
      if (!ns.length) { Tx(undefined, 'The vectors span the whole space, so only the zero vector is orthogonal to all of them.'); return main([num('0')], 0); }
      ns.forEach((c, i) => lines.push({ k: i === 0 ? 'Basis of the orthogonal complement' : undefined, row: [V(c)] }));
      ST('A vector is orthogonal to all of them when it solves Sᵀ x = 0: the null space of the matrix with the vectors as rows.');
      return main([M(transpose(ns))], ns.length);
    }
    case 'reflect': case 'reflectline': case 'householder': {
      const v = A(), nvec = B(); same(v, nvec, 'A reflection');
      nonzero(nvec, def.id === 'reflectline' ? 'A line needs a direction that is not the zero vector.' : 'A hyperplane needs a normal vector that is not the zero vector.');
      const nn = dotp(nvec, nvec), k = F.div(dotp(v, nvec), nn), one = F.one, two = F.int(2);
      if (def.id === 'householder') {
        const H = identity(F, nvec.length).map((r, i) => r.map((x, j) => F.sub(x, F.mul(two, F.div(F.mul(nvec[i], nvec[j]), nn))))), Hv = mulM(F, H, v.map((x) => [x])).map((r) => r[0]);
        L('Householder matrix H = I − 2 n nᵀ / (nᵀ n)', [M(H)]); L('H A', [V(Hv)]);
        const eye = (m: Mx<T>) => m.every((r, i) => r.every((x, j) => F.eq(x, i === j ? one : F.zero)));
        L('Check: H is symmetric, orthogonal and H² = I', tf(eye(mulM(F, transpose(H), H)) && eye(mulM(F, H, H)) && H.every((r, i) => r.every((x, j) => F.eq(x, H[j][i])))));
        ST('H reflects every vector across the hyperplane through the origin that is orthogonal to n.');
        return main([M(H)]);
      }
      if (def.id === 'reflect') { const r = subv(v, scl(F.mul(two, k), nvec)); L('Reflection of A', [V(r)]); ST('Reflect across the hyperplane orthogonal to n: v − 2 ((v · n) / (n · n)) n.'); L('Check: same length as A', tf(F.eq(sqnorm(r), sqnorm(v)))); return main([V(r)]); }
      const p = scl(k, nvec), r = subv(scl(two, p), v);
      L('Projection of A onto the line', [V(p)]); L('Reflection of A', [V(r)]); ST('Reflect across the line spanned by d: 2 proj(v) − v.');
      return main([V(r)]);
    }
    case 'rotate': {
      const v = A().map((x) => F.re(x)), th = (spec.angle * Math.PI) / 180;
      const exact90 = Number.isInteger(spec.angle / 90), q = ((Math.round(spec.angle / 90) % 4) + 4) % 4;
      const c = exact90 ? [1, 0, -1, 0][q] : Math.cos(th), s = exact90 ? [0, 1, 0, -1][q] : Math.sin(th);
      let r: number[];
      if (v.length === 2) r = [c * v[0] - s * v[1], s * v[0] + c * v[1]];
      else if (v.length === 3) {
        const ax = B().map((x) => F.re(x)); if (ax.length !== 3) throw new LaError('The axis B has to be a 3D vector.');
        const len = Math.hypot(...ax); if (len === 0) throw new LaError('The rotation axis can’t be the zero vector.');
        const k = ax.map((x) => x / len), kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2], kx = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
        r = v.map((x, i) => x * c + kx[i] * s + k[i] * kv * (1 - c));
      } else throw new LaError('A rotation needs a 2D vector, or a 3D vector and an axis.');
      r = r.map((x) => (Math.abs(x) < 1e-12 ? 0 : Number(x.toPrecision(12))));
      L('Angle (degrees)', numRow(spec.angle)); L('cos θ and sin θ', lst([numRow(Number(c.toPrecision(10))), numRow(Number(s.toPrecision(10)))]));
      lines.push({ k: 'Rotated vector', row: [vecNode(r, fRow)] });
      ST(v.length === 2 ? 'Apply the rotation matrix [cos θ, −sin θ; sin θ, cos θ].' : 'Apply Rodrigues’ rotation formula about the unit axis k: v cos θ + (k × v) sin θ + k (k · v)(1 − cos θ).');
      if (!(exact90 && F.domain === 'q')) Tx(undefined, APPROX);
      Tx('Check', Math.abs(Math.hypot(...r) - Math.hypot(...v)) < 1e-9 * Math.max(1, Math.hypot(...v)) ? 'Verified: the length is unchanged.' : 'Not verified.');
      return main([vecNode(r, fRow)]);
    }
    case 'vfdiff': case 'vfint': {
      const comps = textList(spec.vfun); if (!comps.length) throw new LaError('Write the components of the vector function in the settings, separated by commas.');
      const v = spec.vt.trim() || 't';
      const asts = comps.map((s) => { try { return parseExpr(s.replace(/^\s*[a-z]\s*\(\s*\w+\s*\)\s*=/i, ''), new Set([v])); } catch (e) { throw new LaError(e instanceof Error ? e.message : String(e)); } });
      L('Components', [vecRows(asts.map((a) => astToNes(a)))]);
      if (def.id === 'vfdiff') {
        const d = asts.map((a) => simplify(derivative(a, v, 1))), t0 = Number(spec.vt0.replace('−', '-'));
        if (!Number.isFinite(t0)) throw new LaError('The point t₀ has to be a number.');
        const dr: Row[] = d.map((a) => astToNes(a));
        L('Derivative r′', [vecRows(dr)]);
        const val = d.map((a) => compile(a)({ [v]: t0, t: t0 })), speed = Math.hypot(...val);
        lines.push({ k: 'Derivative at t₀', row: [vecNode(val, fRow)] }); L('Speed ‖r′(t₀)‖', numRow(Number(speed.toPrecision(8))));
        if (speed > 0) lines.push({ k: 'Unit tangent vector', row: [vecNode(val.map((x) => x / speed), fRow)] });
        ST('Differentiate every component with respect to the parameter.');
        return main([vecRows(dr)], speed);
      }
      const anti = asts.map((a) => integrate(a, v)), lo = Number(spec.vlo.replace('−', '-')), hi = Number(spec.vhi.replace('−', '-'));
      if (anti.every((a) => a)) L('Antiderivative (without the constant)', [vecRows(anti.map((a) => astToNes(simplify(a!))))]);
      else Tx(undefined, 'At least one component has no closed-form antiderivative; the definite integral below is computed numerically.');
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new LaError('The bounds have to be numbers.');
      const defv = asts.map((a) => { const f = compile(a); const qd = quad((x) => f({ [v]: x, t: x }), lo, hi); if (!qd.ok) throw new LaError('A component’s integral does not converge on this interval.'); return qd.value; });
      lines.push({ k: 'Definite integral over the interval', row: [vecNode(defv.map((x) => Number(x.toPrecision(10))), fRow)] });
      ST('Integrate every component with respect to the parameter.');
      Tx(undefined, APPROX);
      return main([vecNode(defv.map((x) => Number(x.toPrecision(10))), fRow)]);
    }
    case 'grad': case 'div': case 'curl': case 'jac': {
      const comps = textList(spec.ffun); if (!comps.length) throw new LaError('Write the components of the field in the settings, separated by commas.');
      const mop: MvOp = def.id === 'grad' ? 'gradient' : def.id === 'div' ? 'divergence' : def.id === 'curl' ? 'curl' : 'jacobian';
      const sources = def.id === 'grad' ? [{ src: comps[0] }] : comps.map((src) => ({ src }));
      const r = analyzeMulti({ op: mop, sources, params: [], vars: spec.vvars, point: spec.vpt, dir: '', wrt: '', t: 0, window: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 } });
      r.rows.forEach((x) => { if (x.h !== undefined) lines.push({ text: x.h }); else if (x.v) lines.push(x.k ? { k: x.k, text: x.v } : { text: x.v }); });
      ST(def.id === 'grad' ? 'The gradient lists the partial derivatives with respect to every variable.' : def.id === 'div' ? 'The divergence adds ∂Fᵢ/∂xᵢ over the components.' : def.id === 'curl' ? 'The curl combines the cross partial derivatives of the 3D field.' : 'The Jacobian matrix holds ∂fᵢ/∂xⱼ.');
      const ex = r.exprs.filter(Boolean);
      return { main: ex.length ? (ex.length === 1 ? rowOf(ex[0]) : [vecRows(ex.map(rowOf))]) : undefined, value: r.value };
    }
    // ---- numerical and computational tools -----------------------------------------------------------------------------------------------------------
    case 'exactfloat': {
      const u = A() as unknown as Q[], v = B() as unknown as Q[]; same(u as unknown as T[], v as unknown as T[], 'This comparison');
      const d = u.reduce((s, x, i) => QF.add(s, QF.mul(x, v[i])), QF.zero), S = u.reduce((s, x) => QF.add(s, QF.mul(x, x)), QF.zero);
      const fd = u.reduce((s, x, i) => s + qNum(x) * qNum(v[i]), 0), fS = u.reduce((s, x) => s + qNum(x) * qNum(x), 0);
      L('Dot product, exact', qRow(d)); L('Dot product, floating point', numRow(fd)); L('Difference', numRow(fd - qNum(d)));
      L('Squared norm of u, exact', qRow(S)); L('Squared norm of u, floating point', numRow(fS));
      L('Norm of u, exact', radical(QF.one, S).row); L('Norm of u, floating point', numRow(Math.sqrt(fS)));
      ST('Rational entries are computed with exact fractions; the floating-point lines show what doubles would give.');
      Tx(undefined, 'Exact fractions have no rounding; doubles carry about 16 significant digits.');
      return main(qRow(d), qNum(d));
    }
    case 'simplify': {
      const v = A(), r = v.map((x) => R(x));
      L('Simplified vector', [vecRows(r)]); L('Original entries', [vecRows(vecCells(pickItem('a')))]);
      ST('Each component is simplified on its own: like terms are collected and constants are evaluated.');
      return main([vecRows(r)]);
    }
    case 'check': {
      const ia = pickItem('a'), ib = pickItem('b'), na = vecCells(ia).length, nb = vecCells(ib).length, sameDim = na === nb;
      L(`Dimension of ${ia.name}`, ints(na)); L(`Dimension of ${ib.name}`, ints(nb));
      let za = false, zb = false;
      try { za = zero(vcells(ia)); zb = zero(vcells(ib)); } catch { /* symbolic entries: the zero test is skipped */ }
      const st = (k: string, ok: boolean, why: string) => lines.push({ k, text: ok ? 'Defined' : why });
      const DIMS = 'Undefined: the dimensions differ.';
      st('Sum and difference', sameDim, DIMS); st('Dot product', sameDim, DIMS);
      st('Cross product', sameDim && (na === 3 || na === 2), sameDim ? 'Undefined: it needs 3D vectors (or 2D for the scalar form).' : DIMS);
      st('Normalization of A', !za, 'Undefined: the zero vector can’t be normalized.'); st('Normalization of B', !zb, 'Undefined: the zero vector can’t be normalized.');
      st('Angle between A and B', sameDim && !za && !zb, sameDim ? 'Undefined: a zero vector has no direction.' : DIMS);
      st('Projection of A onto B', sameDim && !zb, sameDim ? 'Undefined: B is the zero vector.' : DIMS);
      ST('Operations are checked for matching dimensions and for division by zero before anything is computed.');
      return main(tf(sameDim), sameDim ? 1 : 0);
    }
  }
  throw new LaError('This vector operation is not available.');
}
