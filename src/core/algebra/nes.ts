// NES ⇄ Expr. Reads the structured NES rows the editor produces (fractions, powers, roots, functions, variable references, y′ …) into the
// exact Expr, and writes results back as NES rows, so an exact 23/4 is a fraction node, never the text “23/4”.
// The node shape is the one of src/nes/model.ts (t, v, s, a); it is restated here so this layer has no import of the editor.

import * as R from './rational';
import { AlgebraError } from './rational';
import * as X from './expr';
import type { Expr, Interval, RelOp } from './expr';
import { displayOrder, splitFraction } from './print';
import { missingMultiply, nameRunLength } from '../ident';

export interface NesNode { t: string; v?: string; s?: Record<string, NesNode[]>; a?: Record<string, string | number> }
export type NesRow = NesNode[];

const FN_ALIAS: Record<string, string> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', factorial: 'fact', gamma: 'fact', real: 're', imag: 'im' };
const REL: Record<string, RelOp> = { '=': '=', '≠': '!=', '<': '<', '>': '>', '≤': '<=', '≥': '>=' };
const PRIME: Record<string, number> = { "'": 1, '′': 1, '″': 2, '‴': 3 };
const GREEK_NAME: Record<string, string> = { 'α': 'alpha', 'β': 'beta', 'γ': 'gamma_', 'δ': 'delta', 'θ': 'theta', 'λ': 'lambda', 'μ': 'mu', 'σ': 'sigma', 'ω': 'omega', 'φ': 'phi_', 'ψ': 'psi' };
/** The name a symbol has inside the engine: α is alpha, and every other name is itself. */
export const symbolName = (v: string): string => GREEK_NAME[v] ?? v;
const textOf = (row: NesRow): string | null => { let s = ''; for (const n of row) { if (n.t === 'num' || n.t === 'id') s += n.v ?? ''; else return null; } return s; };
const isOp = (n: NesNode | undefined, ...v: string[]) => !!n && n.t === 'op' && v.includes(n.v ?? '');

export interface RowOptions { funcs?: string[] }
/** The value of an NES row. Throws an AlgebraError (with a plain reason) for constructs that are drawn but not computed (Σ, lim, matrices …). */
export function rowToExpr(row: NesRow, o: RowOptions = {}): Expr {
  if (!row.length) throw new AlgebraError('The expression is empty.', 'invalid');
  let p = 0;
  const relation = (): Expr => {
    const l = sum();
    const n = row[p];
    if (n && n.t === 'op' && REL[n.v ?? '']) { p++; return { k: 'rel', op: REL[n.v!]!, l, r: sum() }; }
    return l;
  };
  const sum = (): Expr => {
    const t = [term()];
    for (;;) {
      if (isOp(row[p], '+')) { p++; t.push(term()); }
      else if (isOp(row[p], '−', '-')) { p++; t.push({ k: 'mul', f: [X.MINUS_ONE, term()] }); }
      else break;
    }
    return t.length === 1 ? t[0]! : { k: 'add', t };
  };
  const startsOperand = () => p < row.length && row[p]!.t !== 'op';
  // Multiplication is written (a × x, a * x); the one shorthand kept is a number directly before a name, function or bracket (2x, 3sin(x)).
  const shown = (n: NesNode | undefined) => (n ? n.v ?? n.t : '');
  const term = (): Expr => {
    let from = p;
    const f = [unary()];
    for (;;) {
      const lastWasNumber = p - from === 1 && row[from]!.t === 'num';
      const prev = row[p - 1];
      from = p;
      if (isOp(row[p], '×', '·', '*')) { p++; from = p; f.push(unary()); }
      else if (isOp(row[p], '÷', '/')) { p++; from = -9; f.push({ k: 'pow', b: unary(), e: X.MINUS_ONE }); }
      else if (startsOperand()) {
        if (!lastWasNumber || row[p]!.t === 'num') throw new AlgebraError(missingMultiply(shown(prev), shown(row[p])), 'invalid');
        f.push(postfix());
      }
      else break;
    }
    return f.length === 1 ? f[0]! : { k: 'mul', f };
  };
  const unary = (): Expr => {
    if (isOp(row[p], '−', '-')) { p++; return { k: 'mul', f: [X.MINUS_ONE, unary()] }; }
    if (isOp(row[p], '+')) { p++; return unary(); }
    if (isOp(row[p], '±')) throw new AlgebraError('± gives two values: write the two cases separately.', 'unsupported');
    return postfix();
  };
  const postfix = (): Expr => {
    let a = atom();
    while (isOp(row[p], '!')) { p++; a = { k: 'fn', f: 'fact', a: [a] }; }
    return a;
  };
  const args = (inner: NesRow): Expr[] => {
    const parts: NesRow[] = [[]];
    for (const n of inner) { if (isOp(n, ',')) parts.push([]); else parts[parts.length - 1]!.push(n); }
    return parts.filter((r) => r.length).map((r) => rowToExpr(r, o));
  };
  const atom = (): Expr => {
    const n = row[p];
    if (!n) throw new AlgebraError('The expression ends too early.', 'invalid');
    p++;
    switch (n.t) {
      case 'num': { const v = R.parseQ(n.v ?? ''); if (!v) throw new AlgebraError(`“${n.v}” is not a number.`, 'invalid'); return X.num(v); }
      case 'id': {
        // letters that touch are ONE name (ax, velocity, x1): the editor stores them a node at a time
        const run = n.a?.ref ? 1 : Math.max(1, nameRunLength(row, p - 1));
        const name = run === 1 ? GREEK_NAME[n.v ?? ''] ?? n.v ?? '' : row.slice(p - 1, p - 1 + run).map((m) => GREEK_NAME[m.v ?? ''] ?? m.v ?? '').join('');
        p += run - 1;
        if (!n.a?.ref) {
          if (name === 'i') return X.I;
          if (name === 'e') return X.E;
          if (name === 'π') return X.PI;
        }
        let primes = 0;
        while (row[p] && row[p]!.t === 'op' && PRIME[row[p]!.v ?? '']) { primes += PRIME[row[p]!.v!]!; p++; }
        const next = row[p];
        const grouped = next && next.t === 'group' && (next.a?.o ?? '(') === '(';
        if (primes || (o.funcs?.includes(name) && grouped)) {
          let at: Expr | undefined;
          if (grouped) { const a = args(next!.s?.x ?? []); if (a.length !== 1) throw new AlgebraError(`${name} takes one point.`, 'invalid'); at = a[0]; p++; }
          return { k: 'deriv', f: name, o: primes, ...(at ? { at } : {}) };
        }
        if (name.length > 1 && grouped && !n.a?.ref) { p++; return { k: 'fn', f: name, a: args(next!.s?.x ?? []) }; }
        return X.sym(name);
      }
      case 'const': {
        switch (n.v) {
          case 'π': return X.PI; case 'e': return X.E; case '∞': return { k: 'inf', s: 1 }; case 'i': return X.I;
          case 'τ': return { k: 'mul', f: [X.TWO, X.PI] };
          case 'φ': return { k: 'mul', f: [X.HALF, { k: 'add', t: [X.ONE, { k: 'fn', f: 'sqrt', a: [X.int(5)] }] }] };
        }
        return X.sym(n.v ?? '');
      }
      case 'fn': {
        const name = FN_ALIAS[n.v ?? ''] ?? n.v ?? '';
        if (row[p]?.t === 'group') { const a = args(row[p]!.s?.x ?? []); p++; return { k: 'fn', f: name, a }; }
        return { k: 'fn', f: name, a: [postfix()] };
      }
      case 'frac': return { k: 'mul', f: [rowToExpr(n.s?.n ?? [], o), { k: 'pow', b: rowToExpr(n.s?.d ?? [], o), e: X.MINUS_ONE }] };
      case 'pow': return { k: 'pow', b: rowToExpr(n.s?.b ?? [], o), e: rowToExpr(n.s?.e ?? [], o) };
      case 'root': {
        const x = rowToExpr(n.s?.x ?? [], o);
        if (!n.s?.n || !n.s.n.length) return { k: 'fn', f: 'sqrt', a: [x] };
        return { k: 'pow', b: x, e: { k: 'pow', b: rowToExpr(n.s.n, o), e: X.MINUS_ONE } };
      }
      case 'sub': {
        const b = textOf(n.s?.b ?? []), i = textOf(n.s?.i ?? []);
        if (!b || !i) throw new AlgebraError('A subscript is read only as part of a name, like x₁.', 'unsupported');
        return X.sym(`${b}_${i}`);
      }
      case 'group': {
        const open = String(n.a?.o ?? '(');
        const inner = n.s?.x ?? [];
        if (open === '|' || open === '‖') return { k: 'fn', f: 'abs', a: [rowToExpr(inner, o)] };
        const a = args(inner);
        if (a.length !== 1) throw new AlgebraError('A list in brackets is not one value.', 'unsupported');
        return a[0]!;
      }
      case 'deriv': {
        const f = textOf(n.s?.f ?? []);
        const k = (n.s?.k ?? []).length ? R.parseQ(textOf(n.s!.k) ?? '') : R.ONE;
        if (!f || !k || !R.isInt(k)) throw new AlgebraError('Only the derivative of the unknown function (d/dx y, d²y/dx²) is read here.', 'unsupported');
        return { k: 'deriv', f, o: Number(k.n) };
      }
      case 'unit': throw new AlgebraError(`“${n.v}” is a unit, not a quantity to calculate with.`, 'unsupported');
      case 'matrix': throw new AlgebraError('Matrices and vectors are worked on by the Linear Algebra Engine.', 'unsupported');
      case 'big': case 'lim': throw new AlgebraError('Sums, products, integrals and limits are worked on by the Calculus Engine.', 'unsupported');
      case 'op': throw new AlgebraError(`Unexpected “${n.v}”.`, 'invalid');
      default: throw new AlgebraError(`“${n.t}” is drawn but not calculated with.`, 'unsupported');
    }
  };
  const e = relation();
  if (p < row.length) throw new AlgebraError(`Unexpected “${row[p]!.v ?? row[p]!.t}”.`, 'invalid');
  return e;
}

// ---- Expr → NES ------------------------------------------------------------------------------------------------------------------
const N = (v: string): NesNode => ({ t: 'num', v });
const ID = (v: string): NesNode => ({ t: 'id', v });
const OP = (v: string): NesNode => ({ t: 'op', v });
const CST = (v: string): NesNode => ({ t: 'const', v });
const GROUP = (x: NesRow, o = '(', c = ')'): NesNode => ({ t: 'group', a: { o, c }, s: { x } });
const FRAC = (n: NesRow, d: NesRow): NesNode => ({ t: 'frac', s: { n, d } });
const POW = (b: NesRow, e: NesRow): NesNode => ({ t: 'pow', s: { b, e } });
const ROOT = (x: NesRow, n?: NesRow): NesNode => ({ t: 'root', s: n ? { n, x } : { x } });
const SUB = (b: NesRow, i: NesRow): NesNode => ({ t: 'sub', s: { b, i } });
const REL_GLYPH: Record<RelOp, string> = { '=': '=', '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };

export interface WriteOptions { /** Write numbers as decimals with this many significant digits (an approximate result). */ digits?: number }

export function exprToRows(e: Expr, o: WriteOptions = {}): NesRow[] {
  if (e.k === 'set') return setRows(e.v, e.iv, o);
  return [build(e, o)];
}
function numRow(q: R.Q, o: WriteOptions): NesRow {
  if (o.digits) {
    const s = R.qSci(R.absQ(q), o.digits);
    const body: NesRow = s.e === null ? [N(s.m)] : [N(s.m), OP('×'), POW([N('10')], s.e < 0 ? [OP('−'), N(String(-s.e))] : [N(String(s.e))])];
    return q.n < 0n ? [OP('−'), ...body] : body;
  }
  const body: NesRow = q.d === 1n ? [N(R.babs(q.n).toString())] : [FRAC([N(R.babs(q.n).toString())], [N(q.d.toString())])];
  return q.n < 0n ? [OP('−'), ...body] : body;
}
const startsNum = (r: NesRow) => r[0]?.t === 'num';
const endsNum = (r: NesRow) => r[r.length - 1]?.t === 'num';
function factorRow(f: Expr, o: WriteOptions): NesRow {
  const r = build(f, o);
  return f.k === 'add' || (f.k === 'num' && (f.q.n < 0n || f.q.d !== 1n)) || r[0]?.t === 'op' ? [GROUP(r)] : r;
}
function product(fs: Expr[], o: WriteOptions, lead?: NesRow): NesRow {
  const out: NesRow = lead ? [...lead] : [];
  for (const f of fs) {
    const r = factorRow(f, o);
    // the written form is read back by the same grammar: factors are joined by ×, except a leading number (2x, 3sin(x))
    const coefficient = lead && out.length === lead.length && out.length === 1 && out[0]!.t === 'num';
    if (out.length && endsNum(out) && startsNum(r)) out.push(OP('·'));
    else if (out.length && !coefficient) out.push(OP('×'));
    out.push(...r);
  }
  return out;
}
function build(e: Expr, o: WriteOptions): NesRow {
  switch (e.k) {
    case 'num': return numRow(e.q, o);
    case 'sym': { const m = /^(.+)_(.+)$/.exec(e.n); if (m) return [SUB([ID(m[1]!)], [/^\d+$/.test(m[2]!) ? N(m[2]!) : ID(m[2]!)])]; return [ID(e.n)]; }
    case 'const': return e.n === 'pi' ? [CST('π')] : e.n === 'e' ? [CST('e')] : [ID('i')];
    case 'inf': return e.s > 0 ? [CST('∞')] : [OP('−'), CST('∞')];
    case 'add': {
      const out: NesRow = [];
      displayOrder(e.t).forEach((t, i) => {
        const [c] = X.splitCoef(t);
        if (i === 0) { out.push(...build(t, o)); return; }
        if (c.n < 0n) out.push(OP('−'), ...build(negate(t), o)); else out.push(OP('+'), ...build(t, o));
      });
      return out;
    }
    case 'mul': {
      const { c, up, down } = splitFraction(e);
      const sign: NesRow = c.n < 0n ? [OP('−')] : [];
      const cn = R.babs(c.n);
      const coef: NesRow | undefined = cn !== 1n || !up.length ? (o.digits ? numRow(R.q(cn), o) : [N(cn.toString())]) : undefined;
      const top = product(up, o, coef);
      if (!down.length && c.d === 1n) return [...sign, ...top];
      const bottom = product(down, o, c.d !== 1n ? [N(c.d.toString())] : undefined);
      return [...sign, FRAC(top.length ? top : [N('1')], bottom)];
    }
    case 'pow': {
      if (e.e.k === 'num') {
        const q = e.e.q;
        if (q.n < 0n) return [FRAC([N('1')], build({ k: 'pow', b: e.b, e: X.num(R.neg(q)) }, o))];
        if (q.n === 1n && q.d === 2n) return [ROOT(build(e.b, o))];
        if (q.n === 1n && q.d > 2n) return [ROOT(build(e.b, o), [N(q.d.toString())])];
      }
      const b = e.b;
      const base = b.k === 'add' || b.k === 'mul' || b.k === 'pow' || (b.k === 'num' && (b.q.n < 0n || b.q.d !== 1n)) || b.k === 'fn' ? [GROUP(build(b, o))] : build(b, o);
      return [POW(base, build(e.e, o))];
    }
    case 'fn': {
      if (e.f === 'abs') return [GROUP(build(e.a[0]!, o), '|', '|')];
      if (e.f === 'fact') return [...factorRow(e.a[0]!, o), OP('!')];
      const inner: NesRow = [];
      e.a.forEach((a, i) => { if (i) inner.push(OP(',')); inner.push(...build(a, o)); });
      return [{ t: 'fn', v: e.f }, GROUP(inner)];
    }
    case 'deriv': {
      const marks: NesRow = e.o === 2 ? [OP('″')] : Array.from({ length: e.o }, () => OP('′'));
      return [ID(e.f), ...marks, ...(e.at ? [GROUP(build(e.at, o))] : [])];
    }
    case 'rel': return [...build(e.l, o), OP(REL_GLYPH[e.op]), ...build(e.r, o)];
    case 'list': { const out: NesRow = []; e.v.forEach((x, i) => { if (i) out.push(OP(',')); out.push(...build(x, o)); }); return out; }
    case 'set': return setRows(e.v, e.iv, o)[0] ?? [];
  }
}
function negate(t: Expr): Expr {
  const [c, rest] = X.splitCoef(t);
  const nc = R.neg(c);
  if (R.isOne(nc)) return rest;
  if (rest.k === 'num' || X.isOneE(rest)) return X.num(nc);
  return { k: 'mul', f: [X.num(nc), ...(rest.k === 'mul' ? rest.f : [rest])] };
}
/** One row per interval, as an inequality: −2 < x ≤ 1, x > 3, x = 4. All reals is −∞ < x < ∞. */
function setRows(v: string, iv: Interval[], o: WriteOptions): NesRow[] {
  const x = build(X.sym(v), {});
  return iv.map((i) => {
    if (i.lo && i.hi && X.same(i.lo, i.hi)) return [...x, OP('='), ...build(i.lo, o)];
    const lo: NesRow = i.lo ? [...build(i.lo, o), OP(i.loIn ? '≤' : '<')] : [];
    const hi: NesRow = i.hi ? [OP(i.hiIn ? '≤' : '<'), ...build(i.hi, o)] : [];
    if (!i.lo && !i.hi) return [OP('−'), CST('∞'), OP('<'), ...x, OP('<'), CST('∞')];
    if (!i.lo) return [...x, ...hi];
    if (!i.hi) return [...x, OP(i.loIn ? '≥' : '>'), ...build(i.lo, o)];
    return [...lo, ...x, ...hi];
  });
}

/** The value a signal carries (a number, an exact decimal, an NES object, text) as an exact Expr. */
export function valueToExpr(v: unknown, parseText: (s: string) => Expr): Expr {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new AlgebraError('The value is not a finite number.', 'invalid');
    const q = R.parseQ(String(v));
    if (!q) throw new AlgebraError('The value is not a number.', 'invalid');
    return X.num(q);
  }
  if (typeof v === 'bigint') return X.int(v);
  if (typeof v === 'string') return parseText(v);
  if (v && typeof v === 'object') {
    const d = v as { neg?: unknown; digits?: unknown; scale?: unknown; tail?: { n?: unknown; d?: unknown } };
    if (typeof d.digits === 'string' && typeof d.scale === 'number') {
      // an exact decimal: ±digits·10^−scale, plus a repeating tail n/d after the first `scale` digits
      const unit = d.scale >= 0 ? R.q(1n, 10n ** BigInt(d.scale)) : R.q(10n ** BigInt(-d.scale));
      let q = R.mul(R.q(BigInt(d.digits || '0')), unit);
      if (d.tail && typeof d.tail.n === 'string' && typeof d.tail.d === 'string') q = R.add(q, R.mul(R.q(BigInt(d.tail.n), BigInt(d.tail.d)), unit));
      return X.num(d.neg ? R.neg(q) : q);
    }
    const nes = (v as { nes?: unknown; exprs?: unknown }).nes;
    if (Array.isArray(nes) && Array.isArray(nes[0])) return rowToExpr(nes[0] as NesRow);
    const exprs = (v as { exprs?: unknown }).exprs;
    if (Array.isArray(exprs) && typeof exprs[0] === 'string') return parseText(exprs[0]);
  }
  if (typeof v === 'boolean') throw new AlgebraError('A true/false value is not a number.', 'invalid');
  throw new AlgebraError('This value cannot be read as a number or an expression.', 'invalid');
}
