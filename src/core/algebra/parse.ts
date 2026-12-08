// Plain text ⇄ Expr. Text is only an interchange format (setting pins, the Text output); the value is always the Expr.
// Numbers are read exactly (0.1 is 1/10). Accepts what the NES text form writes: 3/4 + x, 2x^2 - 3x, sqrt(2), pi, e, i, sin(x), y'' + y = 0.

import { AlgebraError, parseQ } from './rational';
import * as X from './expr';
import type { Expr, RelOp } from './expr';
import { missingMultiply } from '../ident';

export const FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'exp', 'ln', 'log', 'log10', 'log2', 'sqrt', 'cbrt', 'root',
  'abs', 'floor', 'ceil', 'round', 'trunc', 'sign', 'fact', 're', 'im', 'conj', 'arg',
]);
const ALIAS: Record<string, string> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', factorial: 'fact', real: 're', imag: 'im', conjugate: 'conj' };
const REL: Record<string, RelOp> = { '=': '=', '==': '=', '!=': '!=', '≠': '!=', '<': '<', '>': '>', '<=': '<=', '≤': '<=', '>=': '>=', '≥': '>=' };

type Tok = { k: 'num' | 'id' | 'op' | 'end'; v: string };
function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+(?![A-Za-z_]))?/.exec(rest);
    if (m) { out.push({ k: 'num', v: m[0] }); i += m[0].length; continue; }
    const id = /^[\p{L}][\p{L}\p{Nd}_]*/u.exec(rest);
    if (id && id[0] !== 'π') { out.push({ k: 'id', v: id[0] }); i += id[0].length; continue; }
    const two = rest.slice(0, 2);
    if (['<=', '>=', '!=', '==', '**'].includes(two)) { out.push({ k: 'op', v: two === '**' ? '^' : two }); i += 2; continue; }
    if (ch === '²' || ch === '³') { out.push({ k: 'op', v: '^' }, { k: 'num', v: ch === '²' ? '2' : '3' }); i++; continue; }
    const map: Record<string, string> = { '−': '-', '×': '*', '·': '*', '÷': '/', '′': "'", '″': "''", 'π': 'pi', '∞': 'inf', '√': 'sqrt' };
    if (map[ch]) { const v = map[ch]!; out.push(v === 'pi' || v === 'inf' ? { k: 'id', v } : v === 'sqrt' ? { k: 'op', v: 'sqrt' } : { k: 'op', v }); i++; continue; }
    if ("+-*/^()[],=<>!'|≤≥≠;".includes(ch)) { out.push({ k: 'op', v: ch }); i++; continue; }
    throw new AlgebraError(`Unexpected character “${ch}”.`, 'invalid');
  }
  out.push({ k: 'end', v: '' });
  return out;
}

export interface ParseOptions {
  /** Names read as a function of a point when followed by brackets: y in y(0) = 1 (initial conditions). */
  funcs?: string[];
}

/** Reads one expression, equation or inequality. Throws an AlgebraError naming the problem. */
export function parse(text: string, o: ParseOptions = {}): Expr {
  if (!text.trim()) throw new AlgebraError('The expression is empty.', 'invalid');
  const toks = tokenize(text);
  let p = 0;
  const peek = () => toks[p]!;
  const isOp = (v: string) => peek().k === 'op' && peek().v === v;
  const expectOp = (v: string) => { if (!isOp(v)) throw new AlgebraError(peek().k === 'end' ? `Expected “${v}” but the expression ended.` : `Expected “${v}” but found “${peek().v}”.`, 'invalid'); p++; };
  const startsOperand = () => { const t = peek(); return t.k === 'num' || t.k === 'id' || (t.k === 'op' && (t.v === '(' || t.v === 'sqrt' || t.v === '|')); };

  const relation = (): Expr => {
    const l = sum();
    const t = peek();
    if (t.k === 'op' && REL[t.v]) {
      p++;
      const r = sum();
      if (peek().k === 'op' && REL[peek().v]) throw new AlgebraError('Write a chain such as a < x < b as two inequalities.', 'unsupported');
      return { k: 'rel', op: REL[t.v]!, l, r };
    }
    return l;
  };
  const sum = (): Expr => {
    const terms = [term()];
    for (;;) {
      if (isOp('+')) { p++; terms.push(term()); }
      else if (isOp('-')) { p++; terms.push({ k: 'mul', f: [X.MINUS_ONE, term()] }); }
      else break;
    }
    return terms.length === 1 ? terms[0]! : { k: 'add', t: terms };
  };
  // Multiplication is written (a*x, x*(x+1)); the one shorthand kept is a number directly before a name, function or bracket (2x, 3sin(x)).
  const term = (): Expr => {
    let from = p;
    const fs = [unary()];
    for (;;) {
      const lastWasNumber = p - from === 1 && toks[from]!.k === 'num';
      from = p;
      if (isOp('*')) { p++; from = p; fs.push(unary()); }
      else if (isOp('/')) { p++; from = -9; fs.push({ k: 'pow', b: unary(), e: X.MINUS_ONE }); }
      else if (startsOperand() && !(isOp('|') && pipeDepth > 0)) {
        if (!lastWasNumber || peek().k === 'num') throw new AlgebraError(missingMultiply(toks[p - 1]!.v, peek().v), 'invalid');
        fs.push(power());
      }
      else break;
    }
    return fs.length === 1 ? fs[0]! : { k: 'mul', f: fs };
  };
  const unary = (): Expr => {
    if (isOp('-')) { p++; return { k: 'mul', f: [X.MINUS_ONE, unary()] }; }
    if (isOp('+')) { p++; return unary(); }
    return power();
  };
  const power = (): Expr => {
    const base = postfix();
    if (isOp('^')) { p++; return { k: 'pow', b: base, e: unary() }; }
    return base;
  };
  const postfix = (): Expr => {
    let a = primary();
    while (isOp('!')) { p++; a = { k: 'fn', f: 'fact', a: [a] }; }
    return a;
  };
  const args = (): Expr[] => {
    expectOp('(');
    const out: Expr[] = [];
    if (isOp(')')) { p++; return out; }
    out.push(relation());
    while (isOp(',')) { p++; out.push(relation()); }
    expectOp(')');
    return out;
  };
  let pipeDepth = 0;
  const primary = (): Expr => {
    const t = peek();
    if (t.k === 'num') { p++; const v = parseQ(t.v); if (!v) throw new AlgebraError(`“${t.v}” is not a number.`, 'invalid'); return X.num(v); }
    if (isOp('(') || isOp('[')) { const close = isOp('(') ? ')' : ']'; p++; const inner = relation(); expectOp(close); return inner; }
    if (isOp('|')) { p++; pipeDepth++; const inner = sum(); pipeDepth--; expectOp('|'); return { k: 'fn', f: 'abs', a: [inner] }; }
    if (isOp('sqrt')) { p++; return { k: 'fn', f: 'sqrt', a: [isOp('(') ? args()[0] ?? X.ZERO : power()] }; }
    if (t.k === 'id') {
      p++;
      const name = t.v, low = name.toLowerCase();
      const canon = ALIAS[low] ?? low;
      if (FUNCTIONS.has(canon)) {
        if (isOp('(')) return { k: 'fn', f: canon, a: args() };
        return { k: 'fn', f: canon, a: [power()] }; // sin x
      }
      let primes = 0;
      while (isOp("'") || isOp("''")) { primes += peek().v.length; p++; }
      if (primes) {
        const at = isOp('(') ? args() : [];
        if (at.length > 1) throw new AlgebraError(`${name}${"'".repeat(primes)} takes one point.`, 'invalid');
        return { k: 'deriv', f: name, o: primes, ...(at[0] ? { at: at[0] } : {}) };
      }
      if (o.funcs?.includes(name) && isOp('(')) {
        const at = args();
        if (at.length !== 1) throw new AlgebraError(`${name}( ) takes one point.`, 'invalid');
        return { k: 'deriv', f: name, o: 0, at: at[0]! };
      }
      if (low === 'pi') return X.PI;
      if (name === 'e') return X.E;
      if (name === 'i') return X.I;
      if (low === 'inf' || low === 'infinity') return { k: 'inf', s: 1 };
      if (low === 'tau') return { k: 'mul', f: [X.TWO, X.PI] };
      if (low === 'phi') return { k: 'mul', f: [X.HALF, { k: 'add', t: [X.ONE, { k: 'fn', f: 'sqrt', a: [X.int(5)] }] }] };
      // a longer name followed by brackets is a function of its own (f(x)); a single letter followed by brackets is not a product: write x * (x + 1)
      if (name.length > 1 && isOp('(') && !/_/.test(name)) return { k: 'fn', f: name, a: args() };
      return X.sym(name);
    }
    throw new AlgebraError(t.k === 'end' ? 'The expression ends too early.' : `Unexpected “${t.v}”.`, 'invalid');
  };

  const e = relation();
  if (peek().k !== 'end') throw new AlgebraError(`Unexpected “${peek().v}”.`, 'invalid');
  return e;
}

/** Several expressions: one per line, or separated by “;”. Empty parts are skipped. */
export function parseList(text: string, o: ParseOptions = {}): Expr[] {
  return text.split(/[\n;]/).map((s) => s.trim()).filter(Boolean).map((s) => parse(s, o));
}
/** A list of names: “x, y” → ['x', 'y']. */
export function parseNames(text: string): string[] {
  const out = text.split(/[,\s;]+/).map((s) => s.trim()).filter(Boolean);
  for (const n of out) if (!/^[\p{L}][\p{L}\p{Nd}_]*$/u.test(n)) throw new AlgebraError(`“${n}” is not a variable name.`, 'invalid');
  return out;
}
/** Like parseNames, but for reading a setting while the pins are being worked out: a name that is not valid (still being typed) is skipped, never an error. */
export function parseNamesSafe(text: string): string[] {
  return text.split(/[,\s;]+/).map((x) => x.trim()).filter((n) => /^[\p{L}][\p{L}\p{Nd}_]*$/u.test(n));
}
