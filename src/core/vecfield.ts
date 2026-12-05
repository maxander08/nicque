// Number systems of the vector operations. Every operation of vecops.ts is written once over a `VF<T>` and runs in
//   q  exact rational numbers (BigInt fractions, no rounding),
//   f  floating point,
//   c  complex numbers (an entry that uses the imaginary unit i),
//   s  symbolic entries (an entry with a letter that has no value): only the operations that need no comparisons run here.
// Pure logic, no UI.
import { astToNes, nesToAst } from '../nes/convert';
import { id as idNode, num as numNode, op, type Row } from '../nes/model';
import { CONSTS, N, V, bin, compile, neg as negA, simplify, show, varsOf, type Ast } from './calcexpr';
import { LaError, QF, exactOfRow, fRow, floatField, qNum, qRow, type Field, type Q } from './linearalgebra';

export type Domain = 'q' | 'f' | 'c' | 's';
export interface VF<T> extends Field<T> {
  domain: Domain;
  conj(a: T): T;
  row(a: T): Row;
  /** The real number a stands for (the real part, for a complex number). */
  re(a: T): number;
  im(a: T): number;
  /** From a double: rounded to the nearest simple fraction for exact numbers. */
  fromNum(x: number): T;
  /** From a cell of the user's: throws when the cell is not of this kind. */
  cell(r: Row): T;
}

export interface Cx { re: number; im: number }
const cmul = (a: Cx, b: Cx): Cx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cdiv = (a: Cx, b: Cx): Cx => { const d = b.re * b.re + b.im * b.im; return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d }; };
const cexp = (a: Cx): Cx => { const m = Math.exp(a.re); return { re: m * Math.cos(a.im), im: m * Math.sin(a.im) }; };
const clog = (a: Cx): Cx => ({ re: Math.log(Math.hypot(a.re, a.im)), im: Math.atan2(a.im, a.re) });
const csqrt = (a: Cx): Cx => { const r = Math.hypot(a.re, a.im), re = Math.sqrt((r + a.re) / 2), im = Math.sqrt(Math.max(0, (r - a.re) / 2)); return { re, im: a.im < 0 ? -im : im }; };

/** An expression tree evaluated in complex numbers: i is the imaginary unit. */
export function cEval(a: Ast): Cx {
  switch (a.k) {
    case 'num': return { re: a.v, im: 0 };
    case 'var': {
      if (a.n === 'i') return { re: 0, im: 1 };
      const c = CONSTS[a.n]; if (c !== undefined) return { re: c, im: 0 };
      throw new LaError(`“${a.n}” has no value, so it can’t be used as a complex number.`);
    }
    case 'neg': { const v = cEval(a.a); return { re: -v.re, im: -v.im }; }
    case 'bin': {
      const x = cEval(a.a), y = cEval(a.b);
      switch (a.op) {
        case '+': return { re: x.re + y.re, im: x.im + y.im };
        case '-': return { re: x.re - y.re, im: x.im - y.im };
        case '*': return cmul(x, y);
        case '/': if (y.re === 0 && y.im === 0) throw new LaError('Division by zero in an entry.'); return cdiv(x, y);
        default: {
          if (y.im === 0 && Number.isInteger(y.re) && Math.abs(y.re) <= 64) { let r: Cx = { re: 1, im: 0 }; for (let k = 0; k < Math.abs(y.re); k++) r = cmul(r, x); return y.re < 0 ? cdiv({ re: 1, im: 0 }, r) : r; }
          if (x.re === 0 && x.im === 0) return { re: 0, im: 0 };
          return cexp(cmul(y, clog(x)));
        }
      }
    }
    case 'fn': {
      const v = a.a[0] ? cEval(a.a[0]) : { re: 0, im: 0 };
      switch (a.f) {
        case 'sqrt': return csqrt(v);
        case 'exp': return cexp(v);
        case 'abs': return { re: Math.hypot(v.re, v.im), im: 0 };
        case 'conj': return { re: v.re, im: -v.im };
        case 're': return { re: v.re, im: 0 };
        case 'im': return { re: v.im, im: 0 };
        case 'sin': return { re: Math.sin(v.re) * Math.cosh(v.im), im: Math.cos(v.re) * Math.sinh(v.im) };
        case 'cos': return { re: Math.cos(v.re) * Math.cosh(v.im), im: -Math.sin(v.re) * Math.sinh(v.im) };
        default: if (v.im === 0) { try { const r = evalReal(a); return { re: r, im: 0 }; } catch { /* fall through */ } } throw new LaError(`The function “${a.f}” isn’t available for complex entries.`);
      }
    }
  }
}
const evalReal = (a: Ast): number => compile(a)({ t: 0 });

const fmt = (x: number) => { const r = Math.round(x); return Math.abs(x - r) < 1e-9 ? String(Math.abs(r)) : String(Number(Math.abs(x).toPrecision(7))); };
/** A complex number as an NES row: 3 − 2i, 4i, 1.5 … */
export function cRow(z: Cx): Row {
  const re = Math.abs(z.re) < 1e-12 ? 0 : z.re, im = Math.abs(z.im) < 1e-12 ? 0 : z.im;
  if (im === 0) return fRow(re);
  const imag: Row = Math.abs(im) === 1 ? [idNode('i')] : [numNode(fmt(im)), idNode('i')];
  if (re === 0) return im < 0 ? [op('−'), ...imag] : imag;
  return [...(re < 0 ? [op('−')] : []), numNode(fmt(re)), op(im < 0 ? '−' : '+'), ...imag];
}

const unitQ = (q: Q) => q;
export const QV: VF<Q> = {
  ...QF, domain: 'q', conj: unitQ, row: qRow, re: qNum, im: () => 0,
  fromNum: (x) => { const r = Math.round(x); if (Math.abs(x - r) < 1e-12) return QF.int(r); for (let d = 2; d <= 1000; d++) { const n = Math.round(x * d); if (Math.abs(x - n / d) < 1e-12) return { n: BigInt(n), d: BigInt(d) } as Q; } throw new LaError('That number isn’t a simple fraction.'); },
  cell: (r) => { if (!r.length) return QF.zero; const q = exactOfRow(r); if (!q) throw new LaError('An entry is not a rational number.'); return q; },
};
const FF = floatField(1e-9);
export const FV: VF<number> = {
  ...FF, domain: 'f', conj: (a) => a, row: fRow, re: (a) => a, im: () => 0, fromNum: (x) => x,
  cell: (r) => { if (!r.length) return 0; const v = cEval(nesToAst(r)); if (v.im !== 0) throw new LaError('An entry is complex.'); return v.re; },
};
const tolC = 1e-9;
export const CV: VF<Cx> = {
  float: true, domain: 'c', zero: { re: 0, im: 0 }, one: { re: 1, im: 0 },
  add: (a, b) => ({ re: a.re + b.re, im: a.im + b.im }), sub: (a, b) => ({ re: a.re - b.re, im: a.im - b.im }), mul: cmul,
  div: (a, b) => { if (Math.hypot(b.re, b.im) === 0) throw new LaError('Division by zero.'); return cdiv(a, b); },
  neg: (a) => ({ re: -a.re, im: -a.im }), isZero: (a) => Math.hypot(a.re, a.im) <= tolC, eq: (a, b) => Math.hypot(a.re - b.re, a.im - b.im) <= tolC,
  int: (n) => ({ re: n, im: 0 }), num: (a) => a.re, str: (a) => String(Number(a.re.toPrecision(8))) + (a.im ? `${a.im < 0 ? '-' : '+'}${Number(Math.abs(a.im).toPrecision(8))}i` : ''), abs: (a) => Math.hypot(a.re, a.im),
  conj: (a) => ({ re: a.re, im: -a.im }), row: cRow, re: (a) => a.re, im: (a) => a.im, fromNum: (x) => ({ re: x, im: 0 }),
  cell: (r) => (r.length ? cEval(nesToAst(r)) : { re: 0, im: 0 }),
};

// ---- symbolic entries: the field of expression trees, simplified after every step -------------------------------------------
const isN = (a: Ast, v: number): boolean => a.k === 'num' && a.v === v;

// A polynomial in the symbols (and numbers) of an entry, collected term by term: x + 2x becomes 3x, (a + b)(a − b) becomes a² − b².
type Poly = Map<string, number>;
const mono = (e: [string, number][]) => e.filter(([, k]) => k !== 0).sort((p, q) => (p[0] < q[0] ? -1 : 1)).map(([v, k]) => `${v}^${k}`).join('*');
const pAdd = (a: Poly, b: Poly, sign = 1): Poly => { const r = new Map(a); b.forEach((c, k) => r.set(k, (r.get(k) ?? 0) + sign * c)); return r; };
const pExp = (k: string): [string, number][] => (k ? k.split('*').map((t) => { const [v, e] = t.split('^'); return [v, Number(e)] as [string, number]; }) : []);
const pMul = (a: Poly, b: Poly): Poly => { const r: Poly = new Map(); a.forEach((c1, k1) => b.forEach((c2, k2) => { const m = new Map<string, number>(); [...pExp(k1), ...pExp(k2)].forEach(([v, e]) => m.set(v, (m.get(v) ?? 0) + e)); const key = mono([...m]); r.set(key, (r.get(key) ?? 0) + c1 * c2); })); return r; };
function toPoly(a: Ast): Poly | null {
  switch (a.k) {
    case 'num': return new Map([['', a.v]]);
    case 'var': return CONSTS[a.n] !== undefined ? new Map([['', CONSTS[a.n]]]) : new Map([[`${a.n}^1`, 1]]);
    case 'neg': { const p = toPoly(a.a); return p && pAdd(new Map(), p, -1); }
    case 'bin': {
      const x = toPoly(a.a), y = toPoly(a.b); if (!x || !y) return null;
      if (a.op === '+') return pAdd(x, y); if (a.op === '-') return pAdd(x, y, -1); if (a.op === '*') return pMul(x, y);
      if (a.op === '/') { const c = y.get('') ?? 0; return y.size === 1 && y.has('') && c !== 0 ? pAdd(new Map(), x, 1 / c) : null; }
      const e = y.size === 1 && y.has('') ? y.get('')! : NaN;
      if (!Number.isInteger(e) || e < 0 || e > 8) return null;
      let r: Poly = new Map([['', 1]]); for (let i = 0; i < e; i++) r = pMul(r, x); return r;
    }
    default: return null;
  }
}
function fromPoly(p: Poly): Ast {
  const terms = [...p].filter(([, c]) => Math.abs(c) > 1e-12).map(([k, c]) => ({ e: pExp(k), c: Number(c.toPrecision(12)) }));
  if (!terms.length) return N(0);
  terms.sort((a, b) => b.e.reduce((s, [, k]) => s + k, 0) - a.e.reduce((s, [, k]) => s + k, 0) || (mono(a.e) < mono(b.e) ? -1 : 1));
  const body = (e: [string, number][]): Ast | null => e.reduce<Ast | null>((acc, [v, k]) => { const f: Ast = k === 1 ? V(v) : bin('^', V(v), N(k)); return acc ? bin('*', acc, f) : f; }, null);
  let out: Ast | null = null;
  for (const t of terms) {
    const b = body(t.e), mag = Math.abs(t.c), term: Ast = b ? (mag === 1 ? b : bin('*', N(mag), b)) : N(mag);
    out = out ? bin(t.c < 0 ? '-' : '+', out, term) : t.c < 0 ? negA(term) : term;
  }
  return out!;
}
const norm = (a: Ast): Ast => { const p = toPoly(a); return p ? fromPoly(p) : simplify(a); };
export const SV: VF<Ast> = {
  float: false, domain: 's', zero: N(0), one: N(1),
  add: (a, b) => norm(bin('+', a, b)), sub: (a, b) => norm(bin('-', a, b)), mul: (a, b) => norm(bin('*', a, b)),
  div: (a, b) => { if (isN(b, 0)) throw new LaError('Division by zero.'); return norm(bin('/', a, b)); },
  neg: (a) => norm(negA(a)), isZero: (a) => isN(norm(a), 0), eq: (a, b) => show(norm(a)) === show(norm(b)),
  int: (n) => N(n), num: (a) => { throw new LaError(`This needs numbers, but an entry is symbolic (${show(a)}).`); }, str: (a) => show(a), abs: () => NaN,
  conj: (a) => a, row: (a) => astToNes(norm(a)), re: () => NaN, im: () => 0, fromNum: (x) => N(x),
  cell: (r) => (r.length ? norm(nesToAst(r)) : N(0)),
};

/** Which number system a set of entries (and scalar texts) lives in. */
export function pickDomain(cells: Row[], exact: boolean): Domain {
  let cx = false, sym = false, allQ = true;
  for (const r of cells) {
    if (!r.length) continue;
    let ast: Ast;
    try { ast = nesToAst(r); } catch { throw new LaError('An entry can’t be read as a number or an expression.'); }
    const vs = varsOf(ast);
    if (vs.has('i') && [...vs].every((v) => v === 'i' || CONSTS[v] !== undefined)) cx = true;
    else if ([...vs].some((v) => CONSTS[v] === undefined)) sym = true;
    if (allQ && !exactOfRow(r)) allQ = false;
  }
  if (sym) return 's';
  if (cx) return 'c';
  return exact && allQ ? 'q' : 'f';
}
export const fieldOf = (d: Domain): VF<any> => (d === 'q' ? QV : d === 'f' ? FV : d === 'c' ? CV : SV);
