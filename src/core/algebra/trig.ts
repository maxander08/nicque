// Trigonometric rewriting (expand, collect, convert) and the parts of a complex number. Identities are applied only where they hold:
// conversions that divide by cos u (to tan) note the condition cos u ≠ 0.

import * as R from './rational';
import { AlgebraError, type Q } from './rational';
import * as X from './expr';
import type { Expr } from './expr';
import { realVal } from './solve';

const isTrig = (e: Expr, ...names: string[]): e is Expr & { k: 'fn' } => e.k === 'fn' && names.includes(e.f) && e.a.length === 1;

// ---- expand ---------------------------------------------------------------------------------------------------------------------
/** sin(a + b), cos(a + b), tan(a + b) and multiple angles sin(n·u), cos(n·u) written in single angles. */
export function texpand(e: Expr): Expr {
  const sin = (u: Expr): Expr => expandFn('sin', u), cos = (u: Expr): Expr => expandFn('cos', u);
  function expandFn(f: string, u: Expr): Expr {
    u = X.simplify(u);
    let a: Expr | null = null, b: Expr | null = null;
    if (u.k === 'add') { a = u.t[0]!; b = X.simpAdd(u.t.slice(1)); }
    else {
      const [c, rest] = X.splitCoef(u);
      if (R.isInt(c) && R.cmp(R.absQ(c), R.ONE) > 0 && R.cmp(R.absQ(c), R.qi(40)) <= 0 && !X.isOneE(rest)) { a = X.mul(X.num(R.sub(c, R.sign(c) > 0 ? R.ONE : R.MINUS_ONE)), rest); b = X.mul(X.num(R.sign(c) > 0 ? R.ONE : R.MINUS_ONE), rest); }
    }
    if (!a || !b) return X.simpFn(f, [u]);
    if (f === 'sin') return X.add(X.mul(sin(a), cos(b)), X.mul(cos(a), sin(b)));
    if (f === 'cos') return X.sub(X.mul(cos(a), cos(b)), X.mul(sin(a), sin(b)));
    const ta = expandFn('tan', a), tb = expandFn('tan', b);
    return X.div(X.add(ta, tb), X.sub(X.ONE, X.mul(ta, tb)));
  }
  const out = X.mapExpr(X.simplify(e), (n) => (isTrig(n, 'sin', 'cos', 'tan') ? expandFn(n.f, n.a[0]!) : n));
  return X.expand(X.simplify(out));
}

// ---- convert --------------------------------------------------------------------------------------------------------------------
/** tan, sec, csc and cot written with sin and cos. */
export function toSinCos(e: Expr): Expr {
  return X.simplify(X.mapExpr(e, (n) => {
    if (!isTrig(n, 'tan', 'sec', 'csc', 'cot')) return n;
    const u = n.a[0]!, s = X.simpFn('sin', [u]), c = X.simpFn('cos', [u]);
    return n.f === 'tan' ? X.div(s, c) : n.f === 'sec' ? X.div(X.ONE, c) : n.f === 'csc' ? X.div(X.ONE, s) : X.div(c, s);
  }));
}
/** Even powers of cos (to sin) or of sin (to cos) replaced with the Pythagorean identity; odd powers are left as they are. */
export function toOne(e: Expr, target: 'sin' | 'cos'): { e: Expr; odd: boolean } {
  const other = target === 'sin' ? 'cos' : 'sin';
  let odd = false;
  const r = X.mapExpr(toSinCos(e), (n) => {
    if (n.k === 'pow' && isTrig(n.b, other) && n.e.k === 'num' && R.isInt(n.e.q)) {
      const k = n.e.q.n;
      if (k % 2n !== 0n) { odd = true; return n; }
      return X.pow(X.sub(X.ONE, X.pow(X.simpFn(target, [n.b.a[0]!]), X.TWO)), X.num(R.q(k / 2n)));
    }
    if (isTrig(n, other)) odd = true;
    return n;
  });
  return { e: X.expand(X.simplify(r)), odd };
}
/** sin and cos combined into tan where their powers allow it (sinᵃ·cos⁻ᵃ = tanᵃ, cos⁻² = 1 + tan²); valid where cos u ≠ 0. */
export function toTan(e: Expr): { e: Expr; left: boolean } {
  let left = false;
  const step = (t: Expr): Expr => {
    const fs = t.k === 'mul' ? t.f : [t];
    const powers = new Map<string, { u: Expr; s: Q; c: Q }>();
    const rest: Expr[] = [];
    for (const f of fs) {
      const base = f.k === 'pow' ? f.b : f, ex = f.k === 'pow' && f.e.k === 'num' ? f.e.q : f.k === 'pow' ? null : R.ONE;
      if (ex && isTrig(base, 'sin', 'cos')) {
        const id = X.key(base.a[0]!);
        const hit = powers.get(id) ?? { u: base.a[0]!, s: R.ZERO, c: R.ZERO };
        if (base.f === 'sin') hit.s = R.add(hit.s, ex); else hit.c = R.add(hit.c, ex);
        powers.set(id, hit);
      } else rest.push(f);
    }
    for (const { u, s, c } of powers.values()) {
      const tan = X.simpFn('tan', [u]);
      rest.push(X.pow(tan, X.num(s)));
      const c2 = R.add(s, c); // what is left: cos^(s + c)
      if (R.isZero(c2)) continue;
      if (R.isInt(c2) && c2.n % 2n === 0n) rest.push(X.pow(X.add(X.ONE, X.pow(tan, X.TWO)), X.num(R.q(-c2.n / 2n))));
      else { left = true; rest.push(X.pow(X.simpFn('cos', [u]), X.num(c2))); }
    }
    return X.simpMul(rest);
  };
  const s = X.simplify(toSinCos(e));
  const terms = s.k === 'add' ? s.t : [s];
  return { e: X.simplify(X.simpAdd(terms.map(step))), left };
}

// ---- collect (product-to-sum) ---------------------------------------------------------------------------------------------------
/** Products and powers of sin and cos rewritten as sums of single sines and cosines of combined angles (the inverse of texpand). */
export function tcollect(e: Expr): { e: Expr; left: boolean } {
  let left = false;
  let budget = 4000;
  const p2s = (a: Expr & { k: 'fn' }, b: Expr & { k: 'fn' }): Expr => {
    const u = a.a[0]!, v = b.a[0]!;
    const sum = X.add(u, v), dif = X.sub(u, v);
    const S = (z: Expr) => X.simpFn('sin', [z]), C = (z: Expr) => X.simpFn('cos', [z]);
    if (a.f === 'sin' && b.f === 'sin') return X.mul(X.HALF, X.sub(C(dif), C(sum)));
    if (a.f === 'cos' && b.f === 'cos') return X.mul(X.HALF, X.add(C(dif), C(sum)));
    if (a.f === 'sin') return X.mul(X.HALF, X.add(S(sum), S(dif)));
    return X.mul(X.HALF, X.sub(S(sum), S(dif)));
  };
  const linear = (t: Expr): Expr => {
    if (--budget < 0) throw new AlgebraError('The trigonometric expression is too large to collect.', 'limit');
    const fs = t.k === 'mul' ? t.f : [t];
    const trig: (Expr & { k: 'fn' })[] = [];
    const rest: Expr[] = [];
    for (const f of fs) {
      if (isTrig(f, 'sin', 'cos')) { trig.push(f); continue; }
      if (f.k === 'pow' && isTrig(f.b, 'sin', 'cos') && f.e.k === 'num' && R.isInt(f.e.q)) {
        if (f.e.q.n > 0n && f.e.q.n <= 40n) { for (let i = 0n; i < f.e.q.n; i++) trig.push(f.b); continue; }
        left = true;
      }
      rest.push(f);
    }
    if (trig.length <= 1) return t;
    const combined = p2s(trig[0]!, trig[1]!);
    const next = X.expand(X.simpMul([...rest, combined, ...trig.slice(2)]));
    const terms = next.k === 'add' ? next.t : [next];
    return X.simpAdd(terms.map(linear));
  };
  const s = X.expand(toSinCos(e));
  const terms = s.k === 'add' ? s.t : [s];
  return { e: X.simplify(X.simpAdd(terms.map(linear))), left };
}

// ---- complex numbers --------------------------------------------------------------------------------------------------------------
/** [real part, imaginary part] of an expression; variables are taken to be real. */
export function split(e: Expr): [Expr, Expr] {
  const s = X.simplify(e);
  switch (s.k) {
    case 'num': case 'sym': return [s, X.ZERO];
    case 'const': return s.n === 'i' ? [X.ZERO, X.ONE] : [s, X.ZERO];
    case 'add': { const ps = s.t.map(split); return [X.simpAdd(ps.map((p) => p[0])), X.simpAdd(ps.map((p) => p[1]))]; }
    case 'mul': return s.f.map(split).reduce<[Expr, Expr]>(([a, b], [c, d]) => [X.sub(X.mul(a, c), X.mul(b, d)), X.add(X.mul(a, d), X.mul(b, c))], [X.ONE, X.ZERO]);
    case 'pow': {
      if (!X.hasI(s)) return [s, X.ZERO];
      if (s.e.k === 'num' && R.isInt(s.e.q) && R.babs(s.e.q.n) <= 64n) {
        const [a, b] = split(s.b);
        let r: [Expr, Expr] = [X.ONE, X.ZERO];
        for (let i = 0n; i < R.babs(s.e.q.n); i++) r = [X.sub(X.mul(r[0], a), X.mul(r[1], b)), X.add(X.mul(r[0], b), X.mul(r[1], a))];
        if (s.e.q.n > 0n) return r;
        const m = X.add(X.pow(r[0], X.TWO), X.pow(r[1], X.TWO));
        return [X.div(r[0], m), X.div(X.neg(r[1]), m)];
      }
      if (s.b.k === 'const' && s.b.n === 'e') {
        const [a, b] = split(s.e);
        const m = X.pow(X.E, a);
        const prev = X.CTX.angle; X.CTX.angle = 'rad';
        try { return [X.mul(m, X.simpFn('cos', [b])), X.mul(m, X.simpFn('sin', [b]))]; } finally { X.CTX.angle = prev; }
      }
      throw new AlgebraError('The real and imaginary parts of this power are not available in exact form.', 'unsupported');
    }
    case 'fn': if (!X.hasI(s)) return [s, X.ZERO]; throw new AlgebraError(`The real and imaginary parts of ${s.f}() with a complex argument are not available in exact form.`, 'unsupported');
    default: throw new AlgebraError('Only expressions have real and imaginary parts.', 'invalid');
  }
}
export const conj = (e: Expr): Expr => { const [a, b] = split(e); return X.sub(a, X.mul(X.I, b)); };
export const cabs = (e: Expr): Expr => { const [a, b] = split(e); return X.sqrt(X.add(X.pow(a, X.TWO), X.pow(b, X.TWO))); };
/** The principal argument in (−π, π] (or (−180, 180] in degrees), exact at the special angles. */
export function carg(e: Expr): Expr {
  const [a, b] = split(e).map((p) => X.simplify(p)) as [Expr, Expr];
  if (X.freeSyms(a).size || X.freeSyms(b).size) return X.simpFn('arg', [X.simplify(e)]);
  const va = realVal(a), vb = realVal(b);
  if (!va || !vb) throw new AlgebraError('The argument could not be decided.', 'unsupported');
  if (R.isZero(va) && R.isZero(vb)) throw new AlgebraError('The argument of 0 is undefined.', 'undefined');
  const turn = (r: Q) => X.angleOf(r);
  if (R.isZero(vb)) return turn(R.sign(va) > 0 ? R.ZERO : R.ONE);
  if (R.isZero(va)) return turn(R.q(BigInt(R.sign(vb)), 2n));
  const base = X.simpFn('atan', [X.div(X.simpFn('abs', [b]), X.simpFn('abs', [a]))]); // in [0, π/2)
  const half = turn(R.ONE);
  // quadrants: I θ, II π − θ, III −(π − θ), IV −θ
  if (R.sign(va) > 0) return R.sign(vb) > 0 ? base : X.neg(base);
  return R.sign(vb) > 0 ? X.sub(half, base) : X.neg(X.sub(half, base));
}
