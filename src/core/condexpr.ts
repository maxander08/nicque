// Condition expressions: the text you type into an If / Else branch or a While condition, such as
//   x == 5 && y == 10        score >= 100 || !alive        (a + b) % 2 == 0 and name contains "Ada"
// Like the Equation node's reader this is a small, safe parser (no eval, no Function). It reads numbers, text in quotes,
// true / false, names (global variables, and the left / right pins of a test) and the usual symbols of logic and
// arithmetic, and it works on exact decimals, so 0.1 + 0.2 == 0.3 holds.
import { packDec, type Dec } from './decimal';
import * as D from './decmath';
import { DecError, toDec } from './decmath';
import { testRelation } from './logic';
import { toBool, toExactText } from './util';

export class ExprError extends Error {}

/** Where the names in an expression get their values. */
export interface Env {
  lookup(name: string): { found: boolean; value: unknown };
}
export type ExprFn = (env: Env) => unknown;
export type CompiledExpr = { ok: true; fn: ExprFn; names: string[] } | { ok: false; error: string };

type Tok = { k: 'num'; v: string } | { k: 'str'; v: string } | { k: 'id'; v: string } | { k: 'op'; v: string } | { k: 'end' };

// The constants are exact to 50 digits (the Precision default), not doubles: π, e, τ and φ come from the same decimal engine as everything else here.
const CONST_FN: Record<string, () => Dec> = {
  pi: () => D.pi(50), e: () => D.exp(D.ONE, 50), tau: () => D.mul(D.pi(50), toDec(2)!), phi: () => D.div(D.add(D.ONE, D.sqrt(toDec(5)!, 50)), toDec(2)!),
};
const CONST_CACHE: Record<string, unknown> = {};
const CONSTS = { has: (n: string) => n in CONST_FN, get: (n: string) => (CONST_CACHE[n] ??= packDec(CONST_FN[n]())) };
/** Words that act as operators, in any letter case: AND, OR, NOT, XOR, NAND, NOR, XNOR and the text tests. */
const WORD_OPS = new Set(['and', 'or', 'not', 'xor', 'nand', 'nor', 'xnor', 'contains', 'startswith', 'endswith']);
const OPS3 = ['===', '!=='];
const OPS2 = ['&&', '||', '^^', '==', '!=', '<>', '<=', '>=', '**'];
const OPS1 = '+-*/%^!<>=()&|,';
const SYMBOLS: Record<string, string> = { '×': '*', '·': '*', '÷': '/', '−': '-', '≠': '!=', '≤': '<=', '≥': '>=', '¬': '!', '∧': '&&', '∨': '||', '⊕': '^^' };
const IDENT_START = 'A-Za-z_\\u00c0-\\u024f\\u0370-\\u03ff\\u0400-\\u04ff\\u3040-\\u30ff\\u3400-\\u9fff';
const IDENT_PART = IDENT_START + '0-9';
const ID_RE = new RegExp(`^[${IDENT_START}][${IDENT_PART}]*(?:\\.[${IDENT_START}][${IDENT_PART}]*)*`);

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    const num = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
    if (num) { out.push({ k: 'num', v: num[0] }); i += num[0].length; continue; }
    if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
      const close = ch === '“' ? '”' : ch === '‘' ? '’' : ch;
      let j = i + 1, s = '';
      for (; j < src.length && src[j] !== close; j++) {
        if (src[j] === '\\' && j + 1 < src.length) { j++; s += src[j] === 'n' ? '\n' : src[j]; } else s += src[j];
      }
      if (j >= src.length) throw new ExprError('A piece of text is missing its closing quote.');
      out.push({ k: 'str', v: s });
      i = j + 1;
      continue;
    }
    const id = ID_RE.exec(rest);
    if (id) { out.push({ k: 'id', v: id[0] }); i += id[0].length; continue; }
    const three = rest.slice(0, 3), two = rest.slice(0, 2);
    if (OPS3.includes(three)) { out.push({ k: 'op', v: three === '===' ? '==' : '!=' }); i += 3; continue; }
    if (OPS2.includes(two)) { out.push({ k: 'op', v: two === '**' ? '^' : two === '<>' ? '!=' : two }); i += 2; continue; }
    if (OPS1.includes(ch)) { out.push({ k: 'op', v: ch === '&' ? '&&' : ch === '|' ? '||' : ch === '=' ? '==' : ch }); i++; continue; }
    if (ch === '²' || ch === '³') { out.push({ k: 'op', v: '^' }, { k: 'num', v: ch === '²' ? '2' : '3' }); i++; continue; }
    const sym = SYMBOLS[ch];
    if (sym) { out.push({ k: 'op', v: sym }); i++; continue; }
    throw new ExprError(`Unexpected character “${ch}”.`);
  }
  out.push({ k: 'end' });
  return out;
}

const fail = (msg: string): never => { throw new ExprError(msg); };
const asDec = (v: unknown, what: string): Dec => {
  if (typeof v === 'boolean') return v ? D.ONE : D.ZERO;
  const d = typeof v === 'string' && v.trim() === '' ? null : toDec(v);
  return d ?? fail(`${what} isn’t a number: “${toExactText(v)}”.`);
};
const num = (v: unknown, what = 'A value') => asDec(v, what);
const out$ = (d: Dec): unknown => packDec(d);
const textOf = (v: unknown) => (typeof v === 'string' ? v : toExactText(v));

function arith(op: string, a: unknown, b: unknown): unknown {
  if (op === '+' && ((typeof a === 'string' && !toDec(a)) || (typeof b === 'string' && !toDec(b)))) return textOf(a) + textOf(b);
  const x = num(a), y = num(b);
  switch (op) {
    case '+': return out$(D.add(x, y));
    case '-': return out$(D.sub(x, y));
    case '*': return out$(D.mul(x, y));
    case '/': if (D.isZero(y)) return fail('Can’t divide by zero.'); return out$(D.div(x, y));
    case '%': if (D.isZero(y)) return fail('Can’t take a remainder when dividing by zero.'); return out$(D.mod(x, y));
    default: return fail(`Unknown operator ${op}.`);
  }
}

const FUNCS: Record<string, [(...a: unknown[]) => unknown, number, number]> = {
  abs: [(a) => out$(D.abs(num(a))), 1, 1],
  sqrt: [(a) => out$(D.sqrt(num(a))), 1, 1],
  floor: [(a) => out$(D.floor(num(a))), 1, 1],
  ceil: [(a) => out$(D.ceil(num(a))), 1, 1],
  round: [(a) => out$(D.round(num(a))), 1, 1],
  trunc: [(a) => out$(D.trunc(num(a))), 1, 1],
  min: [(...a) => out$(a.map((v) => num(v)).reduce((m, v) => D.min(m, v))), 1, 99],
  max: [(...a) => out$(a.map((v) => num(v)).reduce((m, v) => D.max(m, v))), 1, 99],
  pow: [(a, b) => out$(D.pow(num(a), num(b))), 2, 2],
  mod: [(a, b) => arith('%', a, b), 2, 2],
  sin: [(a) => out$(D.sin(num(a))), 1, 1],
  cos: [(a) => out$(D.cos(num(a))), 1, 1],
  exp: [(a) => out$(D.exp(num(a))), 1, 1],
  ln: [(a) => out$(D.ln(num(a))), 1, 1],
  log: [(a) => out$(D.ln(num(a))), 1, 1],
  contains: [(a, b) => testRelation(a, b, 'contains'), 2, 2],
  startsWith: [(a, b) => testRelation(a, b, 'starts'), 2, 2],
  endsWith: [(a, b) => testRelation(a, b, 'ends'), 2, 2],
  isEmpty: [(a) => testRelation(a, undefined, 'isempty'), 1, 1],
  len: [(a) => (Array.isArray(a) ? a.length : [...textOf(a)].length), 1, 1],
  lower: [(a) => textOf(a).toLowerCase(), 1, 1],
  upper: [(a) => textOf(a).toUpperCase(), 1, 1],
  number: [(a) => out$(num(a)), 1, 1],
  text: [(a) => textOf(a), 1, 1],
  bool: [(a) => toBool(a), 1, 1],
};
export const EXPR_FUNCTIONS = Object.keys(FUNCS);
const FUNC_LOWER = new Map(Object.keys(FUNCS).map((k) => [k.toLowerCase(), k]));

/** Read an expression once into a function. Errors that depend on values (text used as a number) come out when it runs. */
export function compileCondition(source: string): CompiledExpr {
  const text = source.trim();
  if (text === '') return { ok: false, error: 'The condition is empty.' };
  const names: string[] = [];
  try {
    const toks = tokenize(text);
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v: string) => toks[p].k === 'op' && (toks[p] as { v: string }).v === v;
    const isWord = (v: string) => toks[p].k === 'id' && (toks[p] as { v: string }).v.toLowerCase() === v;
    const describe = (t: Tok) => (t.k === 'end' ? ' but the condition ended' : ` but found “${t.v}”`);
    const expectOp = (v: string) => { if (!isOp(v)) throw new ExprError(`Expected “${v}”${describe(peek())}.`); p++; };

    const parseOr = (): ExprFn => {
      let l = parseXor();
      for (;;) {
        const nor = isWord('nor');
        if (isOp('||') || isWord('or') || nor) { p++; const a = l, b = parseXor(); l = nor ? (e) => !(toBool(a(e)) || toBool(b(e))) : (e) => toBool(a(e)) || toBool(b(e)); } else return l;
      }
    };
    const parseXor = (): ExprFn => {
      let l = parseAnd();
      for (;;) {
        const xn = isWord('xnor');
        if (isOp('^^') || isWord('xor') || xn) { p++; const a = l, b = parseAnd(); l = xn ? (e) => toBool(a(e)) === toBool(b(e)) : (e) => toBool(a(e)) !== toBool(b(e)); } else return l;
      }
    };
    const parseAnd = (): ExprFn => {
      let l = parseEquality();
      for (;;) {
        const nand = isWord('nand');
        if (isOp('&&') || isWord('and') || nand) { p++; const a = l, b = parseEquality(); l = nand ? (e) => !(toBool(a(e)) && toBool(b(e))) : (e) => toBool(a(e)) && toBool(b(e)); } else return l;
      }
    };
    const parseEquality = (): ExprFn => {
      let l = parseRelational();
      for (;;) {
        const a = l;
        if (isOp('==')) { p++; const b = parseRelational(); l = (e) => testRelation(a(e), b(e), 'eq'); }
        else if (isOp('!=')) { p++; const b = parseRelational(); l = (e) => testRelation(a(e), b(e), 'ne'); }
        else if (isWord('contains') || isWord('startswith') || isWord('endswith')) {
          const rel = isWord('contains') ? 'contains' : isWord('startswith') ? 'starts' : 'ends';
          p++; const b = parseRelational(); l = (e) => testRelation(a(e), b(e), rel);
        } else return l;
      }
    };
    const parseRelational = (): ExprFn => {
      let l = parseSum();
      for (;;) {
        const a = l;
        const op = isOp('<') ? 'lt' : isOp('>') ? 'gt' : isOp('<=') ? 'le' : isOp('>=') ? 'ge' : '';
        if (!op) return l;
        p++; const b = parseSum(); l = (e) => testRelation(a(e), b(e), op);
      }
    };
    const parseSum = (): ExprFn => {
      let l = parseTerm();
      while (isOp('+') || isOp('-')) { const op = (peek() as { v: string }).v; p++; const a = l, b = parseTerm(); l = (e) => arith(op, a(e), b(e)); }
      return l;
    };
    const parseTerm = (): ExprFn => {
      let l = parseUnary();
      while (isOp('*') || isOp('/') || isOp('%')) { const op = (peek() as { v: string }).v; p++; const a = l, b = parseUnary(); l = (e) => arith(op, a(e), b(e)); }
      return l;
    };
    const parseUnary = (): ExprFn => {
      if (isOp('!') || isWord('not')) { p++; const a = parseUnary(); return (e) => !toBool(a(e)); }
      if (isOp('-')) { p++; const a = parseUnary(); return (e) => out$(D.neg(num(a(e)))); }
      if (isOp('+')) { p++; return parseUnary(); }
      return parsePow();
    };
    const parsePow = (): ExprFn => {
      const base = parsePrimary();
      if (isOp('^')) { p++; const ex = parseUnary(); return (e) => out$(D.pow(num(base(e)), num(ex(e)))); }
      return base;
    };
    const parsePrimary = (): ExprFn => {
      const t = peek();
      if (t.k === 'num') { p++; const v = out$(toDec(t.v)!); return () => v; }
      if (t.k === 'str') { p++; const s = t.v; return () => s; }
      if (t.k === 'op' && t.v === '(') { p++; const e = parseOr(); expectOp(')'); return e; }
      if (t.k === 'id') {
        if (WORD_OPS.has(t.v.toLowerCase())) throw new ExprError(`Unexpected “${t.v}”.`);
        p++;
        const name = t.v, lower = name.toLowerCase();
        if (isOp('(')) {
          const fname = FUNC_LOWER.get(lower);
          if (!fname) throw new ExprError(`Unknown function “${name}”. Functions: ${EXPR_FUNCTIONS.join(', ')}.`);
          p++;
          const args: ExprFn[] = [];
          if (!isOp(')')) { args.push(parseOr()); while (isOp(',')) { p++; args.push(parseOr()); } }
          expectOp(')');
          const [impl, lo, hi] = FUNCS[fname];
          if (args.length < lo || args.length > hi) throw new ExprError(`${fname}() takes ${lo === hi ? lo : hi > 50 ? `${lo} or more` : `${lo}–${hi}`} argument${hi === 1 ? '' : 's'}, got ${args.length}.`);
          return (e) => impl(...args.map((f) => f(e)));
        }
        if (lower === 'true') return () => true;
        if (lower === 'false') return () => false;
        names.push(name);
        return (e) => {
          const r = e.lookup(name);
          if (r.found) return r.value;
          if (CONSTS.has(lower)) return CONSTS.get(lower);
          return undefined;
        };
      }
      throw new ExprError(t.k === 'end' ? 'The condition ends too early.' : `Unexpected “${t.v}”.`);
    };

    const fn = parseOr();
    if (peek().k !== 'end') throw new ExprError(`Unexpected “${(peek() as { v: string }).v}”.`);
    return { ok: true, fn, names };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

const cache = new Map<string, CompiledExpr>();
export function compileCached(source: string): CompiledExpr {
  let c = cache.get(source);
  if (!c) {
    if (cache.size > 500) cache.clear();
    cache.set(source, (c = compileCondition(source)));
  }
  return c;
}

/** Work an expression out. Returns the value, or an error message (bad syntax, text used as a number). */
export function evaluateExpr(source: string, env: Env): { ok: true; value: unknown; names: string[] } | { ok: false; error: string } {
  const c = compileCached(source);
  if (!c.ok) return c;
  try {
    return { ok: true, value: c.fn(env), names: c.names };
  } catch (e) {
    if (e instanceof ExprError || e instanceof DecError) return { ok: false, error: e.message };
    if (e instanceof RangeError) return { ok: false, error: 'The result needs more memory than your browser can spare.' };
    throw e;
  }
}

/** Does the condition hold? An empty one never does. Errors are returned with it so a module can warn. */
export function testCondition(source: string, env: Env): { holds: boolean; error?: string } {
  if (source.trim() === '') return { holds: false };
  const r = evaluateExpr(source, env);
  if (!r.ok) return { holds: false, error: r.error };
  return { holds: r.value !== undefined && toBool(r.value) };
}

/** How an expression reads on a face: as typed, a long one cut short. */
export const exprFace = (source: string, max = 22): string => {
  const t = source.replace(/\s+/g, ' ').trim();
  return [...t].length > max ? [...t].slice(0, max - 1).join('') + '…' : t;
};
