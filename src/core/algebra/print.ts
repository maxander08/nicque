// Expr → plain text, in the form the NES text reader (fromPlain) and this engine's parser both read back to the same value.
import * as R from './rational';
import type { Expr, Interval } from './expr';
import { key, splitCoef } from './expr';

/** How far a term goes in a polynomial ordering: x³ before x² before x before constants, fractions last. Numerical coefficients do not count. */
function degreeOf(t: Expr): number {
  if (t.k === 'const' && t.n === 'i') return -1.5;
  if (t.k === 'mul' && t.f.some((f) => f.k === 'const' && f.n === 'i') && t.f.every((f) => f.k === 'num' || f.k === 'const')) return -1.5;
  switch (t.k) {
    case 'sym': return 1;
    case 'pow':
      if (t.e.k === 'num') { if (t.b.k === 'sym') return Number(t.e.q.n) / Number(t.e.q.d); return t.e.q.n < 0n ? -2 : 0.5; }
      return 0.5;
    case 'mul': { const fs = t.f.filter((f) => f.k !== 'num'); return fs.length ? fs.reduce((s, f) => s + degreeOf(f), 0) : -1; }
    case 'num': return -1;
    case 'const': return -0.5;
    default: return 0.25;
  }
}
/** Terms of a sum in reading order: highest degree first, constants, then fractions. A sum of plain numbers (a mixed number) keeps its order. */
export function displayOrder(ts: Expr[]): Expr[] {
  if (ts.every((t) => t.k === 'num')) return ts;
  return ts.slice().sort((a, b) => degreeOf(b) - degreeOf(a) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

const isAtom = (e: Expr) => e.k === 'sym' || e.k === 'const' || (e.k === 'num' && e.q.d === 1n && e.q.n >= 0n) || e.k === 'fn' || e.k === 'inf';
/** A factor of a product needs brackets only when it is a sum (or a signed / fractional number). */
const paren = (s: string, e: Expr) => (e.k === 'add' || e.k === 'rel' || (e.k === 'num' && (e.q.n < 0n || e.q.d !== 1n)) ? `(${s})` : s);

/** Reading order of the factors of a product: variables, powers of variables, constants, other powers, functions, sums. */
const factorRank = (f: Expr): number => (f.k === 'sym' ? 0 : f.k === 'pow' && f.b.k === 'sym' ? 1 : f.k === 'const' ? 2 : f.k === 'pow' && f.e.k === 'num' ? 3 : f.k === 'pow' ? 4 : f.k === 'fn' ? 5 : 6);
const byRank = (a: Expr, b: Expr) => factorRank(a) - factorRank(b) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);

/** [numerator factors, denominator factors, coefficient] of a product, for writing it as a fraction. */
export function splitFraction(e: Expr): { c: R.Q; up: Expr[]; down: Expr[] } {
  const [c, rest] = splitCoef(e);
  const fs = (rest.k === 'mul' ? rest.f : rest.k === 'num' ? [] : [rest]).slice().sort(byRank);
  const up: Expr[] = [], down: Expr[] = [];
  for (const f of fs) {
    if (f.k === 'pow' && f.e.k === 'num' && f.e.q.n < 0n) {
      const ex = R.neg(f.e.q);
      down.push(R.isOne(ex) ? f.b : { k: 'pow', b: f.b, e: { k: 'num', q: ex } });
    } else up.push(f);
  }
  return { c, up, down };
}

const REL_TEXT: Record<string, string> = { '=': ' = ', '!=': ' != ', '<': ' < ', '<=': ' <= ', '>': ' > ', '>=': ' >= ' };

/** Significant digits for numbers while an approximate result is written (0: exact). */
let DIGITS = 0;
/** The text of an expression; with `digits`, its numbers are written as decimals (an approximate result). */
export function show(e: Expr, digits = 0): string {
  const prev = DIGITS;
  DIGITS = digits;
  try { return showE(e); } finally { DIGITS = prev; }
}
function showE(e: Expr): string {
  const show = showE;
  switch (e.k) {
    case 'num': return DIGITS ? R.sciText(e.q, DIGITS) : R.qText(e.q);
    case 'sym': return e.n;
    case 'const': return e.n;
    case 'inf': return e.s > 0 ? 'inf' : '-inf';
    case 'add': {
      let s = '';
      displayOrder(e.t).forEach((t, i) => {
        const [c] = splitCoef(t);
        if (i === 0) { s = show(t); return; }
        if (c.n < 0n) s += ` - ${show(negate(t))}`; else s += ` + ${show(t)}`;
      });
      return s;
    }
    case 'mul': {
      const { c, up, down } = splitFraction(e);
      const negative = c.n < 0n;
      const cn = R.babs(c.n), cd = c.d;
      const ups = up.map((f) => paren(show(f), f));
      let top = ups.join('*');
      const cText = DIGITS ? R.sciText(R.q(cn, cd), DIGITS) : cn.toString();
      if (DIGITS) { if (cText !== '1' || !top) top = top ? `${cText}*${top}` : cText; return (negative ? '-' : '') + top + (down.length ? `/${down.length > 1 ? `(${down.map((f) => paren(show(f), f)).join('*')})` : paren(show(down[0]!), down[0]!)}` : ''); }
      if (cn !== 1n || !top) top = top ? `${cn}*${top}` : `${cn}`;
      const downs = down.map((f) => paren(show(f), f));
      if (cd !== 1n) downs.unshift(cd.toString());
      let s = top;
      if (downs.length) {
        const bottom = downs.join('*');
        s = `${up.length > 1 || (up.length === 1 && cn !== 1n) ? `(${top})` : top}/${downs.length > 1 ? `(${bottom})` : bottom}`;
      }
      return (negative ? '-' : '') + s;
    }
    case 'pow': {
      if (e.e.k === 'num') {
        if (R.eq(e.e.q, R.q(1n, 2n))) return `sqrt(${show(e.b)})`;
        if (e.e.q.n < 0n) {
          const ex = R.neg(e.e.q);
          const d: Expr = R.isOne(ex) ? e.b : { k: 'pow', b: e.b, e: { k: 'num', q: ex } };
          return `1/${d.k === 'add' || d.k === 'mul' ? `(${show(d)})` : show(d)}`;
        }
      }
      const b = e.b.k === 'pow' || !isAtom(e.b) ? `(${show(e.b)})` : show(e.b);
      const ex = isAtom(e.e) && !(e.e.k === 'num' && e.e.q.n < 0n) ? show(e.e) : `(${show(e.e)})`;
      return `${b}^${ex}`;
    }
    case 'fn': return e.f === 'fact' ? `${paren(show(e.a[0]!), e.a[0]!)}!` : `${e.f}(${e.a.map(show).join(', ')})`;
    case 'deriv': return `${e.f}${"'".repeat(e.o)}${e.at ? `(${show(e.at)})` : ''}`;
    case 'rel': return `${show(e.l)}${REL_TEXT[e.op]}${show(e.r)}`;
    case 'list': return e.v.map(show).join(', ');
    case 'set': return showSet(e.v, e.iv);
  }
}
function negate(t: Expr): Expr {
  const [c, rest] = splitCoef(t);
  const nc = R.neg(c);
  if (R.isOne(nc)) return rest;
  if (rest.k === 'num') return { k: 'num', q: nc };
  return { k: 'mul', f: [{ k: 'num', q: nc }, ...(rest.k === 'mul' ? rest.f : [rest])] };
}
export function showInterval(v: string, i: Interval): string {
  const show = showE;
  if (i.lo && i.hi && key(i.lo) === key(i.hi)) return `${v} = ${show(i.lo)}`;
  if (!i.lo && !i.hi) return `-inf < ${v} < inf`;
  if (!i.lo) return `${v} ${i.hiIn ? '<=' : '<'} ${show(i.hi!)}`;
  if (!i.hi) return `${v} ${i.loIn ? '>=' : '>'} ${show(i.lo)}`;
  return `${show(i.lo)} ${i.loIn ? '<=' : '<'} ${v} ${i.hiIn ? '<=' : '<'} ${show(i.hi)}`;
}
export const showSet = (v: string, iv: Interval[]): string => (iv.length ? iv.map((i) => showInterval(v, i)).join(' or ') : 'no solution');
