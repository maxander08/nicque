// NES conversions: plain text ⇄ NES, NES → calcexpr AST (the semantic layer every evaluator reads), LaTeX ⇄ NES, MathML, MathJSON.
// Text is only ever an interchange format. None of these change how an expression is drawn (always the Mono glyphs, see typeset.ts).

import { SET_TEX, SYM_CHARS, SYM_REL, SYM_BIN, SYM_TEX, SYM_TEX_BACK, SYM_SETS } from './symbols';
import { CONSTS, N, V, F, bin, neg, derivative, type Ast } from '../core/calcexpr';
import { missingMultiply, nameRunLength } from '../core/ident';
import { CONST_NAMES, FUNCTION_LIST, GREEK_NAMES, GREEK_TO_NAME, cst, fn, frac, group, id, isRefNode, num, op, pow, root, slotsOf, sub, type Node, type Row, cases, matrix, big, lim, type BigKind } from './model';

export class NesUnsupported extends Error {}
const SPACE = /\s/;

// ====================================================================================================================
// Semantic layer: NES row → Ast
// ====================================================================================================================
const ALIAS: Record<string, string> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', gamma: 'fact' };
const MUL = new Set(['×', '·', '*']), DIV = new Set(['÷', '/']);
export interface AstOpts {
  /** Names that are variables (so that `ax` can be read as a·x). */
  vars?: ReadonlySet<string>;
  /** Keep π, e … as symbols instead of numbers (MathJSON export). */
  keepConsts?: boolean;
}
const latinName = (v: string) => GREEK_TO_NAME[v] ?? v;
const textOf = (row: Row): string | null => {
  let s = '';
  for (const n of row) { if (n.t === 'num' || n.t === 'id') s += latinName(n.v ?? ''); else return null; }
  return s;
};
const isRel = (n: Node) => n.t === 'op' && ['=', '≠', '<', '>', '≤', '≥', '≈'].includes(n.v ?? '');

/** Reads a row as a mathematical expression. Throws NesUnsupported (with a plain-language reason) for constructs that are drawn but not computed. */
export function nesToAst(row: Row, o: AstOpts = {}): Ast {
  const rel = row.findIndex(isRel);
  if (rel >= 0) {
    const lhs = textOf(row.slice(0, rel));
    const lhsGroup = row.slice(0, rel).length === 2 && row[0].t === 'id' && row[1].t === 'group';
    if (row[rel].v === '=' && (lhs === 'y' || lhsGroup)) return nesToAst(row.slice(rel + 1), o);
    throw new NesUnsupported('This is an equation or inequality, not an expression to evaluate.');
  }
  if (row.length === 0) throw new NesUnsupported('The expression is empty.');
  let p = 0;
  const peekOp = () => (row[p]?.t === 'op' ? row[p].v : undefined);
  const startsOperand = () => p < row.length && row[p].t !== 'op';
  const sum = (): Ast => {
    let l = term();
    for (;;) {
      const v = peekOp();
      if (v === '+') { p++; l = bin('+', l, term()); } else if (v === '−' || v === '-') { p++; l = bin('-', l, term()); } else return l;
    }
  };
  // Multiplication is written (a × x); the one shorthand kept is a number directly before a name, function or bracket (2x, 3sin(x)).
  const shown = (n: Node | undefined) => (n ? n.v ?? n.t : '');
  const term = (): Ast => {
    let from = p;
    let l = unary();
    for (;;) {
      const v = peekOp();
      const lastWasNumber = p - from === 1 && row[from].t === 'num';
      const prev = row[p - 1];
      from = p;
      if (v && MUL.has(v)) { p++; from = p; l = bin('*', l, unary()); }
      else if (v && DIV.has(v)) { p++; from = -9; l = bin('/', l, unary()); }
      else if (v === '%') { p++; from = -9; l = F('mod', l, unary()); }
      else if (startsOperand()) {
        if (!lastWasNumber || row[p].t === 'num') throw new NesUnsupported(missingMultiply(shown(prev), shown(row[p])));
        l = bin('*', l, unary());
      }
      else return l;
    }
  };
  const unary = (): Ast => {
    const v = peekOp();
    if (v === '−' || v === '-') { p++; return neg(unary()); }
    if (v === '+') { p++; return unary(); }
    if (v === '±') throw new NesUnsupported('± gives two values, so it is not evaluated.');
    return postfix();
  };
  const postfix = (): Ast => {
    let a = atom();
    while (peekOp() === '!') { p++; a = F('fact', a); }
    return a;
  };
  const argsOf = (inner: Row): Ast[] => {
    const parts: Row[] = [[]];
    for (const n of inner) { if (n.t === 'op' && n.v === ',') parts.push([]); else parts[parts.length - 1].push(n); }
    return parts.filter((r, i) => r.length || parts.length > 1 && i < parts.length).map((r) => nesToAst(r, o));
  };
  const sym = (name: string): Ast => {
    const low = name.toLowerCase();
    if (low === 'inf' || low === 'infinity') return N(Infinity);
    if (low in CONSTS && !(o.vars?.has(name))) return o.keepConsts ? V(low) : N(CONSTS[low]);
    // a name is read whole: ax is the variable ax, never a·x (and x is never found inside ax or x1)
    return V(name);
  };
  const atom = (): Ast => {
    const n = row[p];
    if (!n) throw new NesUnsupported('The expression ends too early.');
    p++;
    switch (n.t) {
      case 'num': { const v = Number(n.v); if (!Number.isFinite(v)) throw new NesUnsupported(`“${n.v}” is not a number.`); return N(v); }
      case 'id': {
        // letters that touch are ONE name (ax, velocity, x1): the editor stores them a node at a time
        const len = n.a?.ref ? 1 : Math.max(1, nameRunLength(row, p - 1));
        const whole = row.slice(p - 1, p - 1 + len).map((m) => latinName(m.v ?? '')).join('');
        p += len - 1;
        return sym(whole);
      }
      case 'const': { const name = CONST_NAMES[n.v ?? ''] ?? n.v ?? ''; return name === 'inf' ? N(Infinity) : sym(name); }
      case 'unit': throw new NesUnsupported(`“${n.v}” is a unit. A unit says what an amount is measured in, so it is not calculated with here.`);
      case 'fn': {
        let name = ALIAS[n.v ?? ''] ?? n.v ?? '';
        let args: Ast[];
        if (row[p]?.t === 'group') { args = argsOf(row[p].s?.x ?? []); p++; } else args = [unary()];
        if (name === 'sec') return bin('/', N(1), F('cos', args[0]));
        if (name === 'csc') return bin('/', N(1), F('sin', args[0]));
        if (name === 'cot') return bin('/', F('cos', args[0]), F('sin', args[0]));
        if (name === 'log' && args.length === 2) return bin('/', F('ln', args[1]), F('ln', args[0]));
        name = name === 'arctan2' ? 'atan2' : name;
        return F(name, ...args);
      }
      case 'frac': return bin('/', nesToAst(n.s?.n ?? [], o), nesToAst(n.s?.d ?? [], o));
      case 'pow': return bin('^', nesToAst(n.s?.b ?? [], o), nesToAst(n.s?.e ?? [], o));
      case 'sub': {
        const b = textOf(n.s?.b ?? []), i = textOf(n.s?.i ?? []);
        if (b === null || i === null || !b || !i) throw new NesUnsupported('A subscript is only evaluated when it names a variable, like x₁.');
        return V(`${b}_${i}`);
      }
      case 'root': {
        const x = nesToAst(n.s?.x ?? [], o);
        if (!n.s?.n) return F('sqrt', x);
        const k = nesToAst(n.s.n, o);
        if (k.k === 'num' && k.v === 2) return F('sqrt', x);
        if (k.k === 'num' && k.v === 3) return F('cbrt', x);
        return bin('^', x, bin('/', N(1), k));
      }
      case 'group': {
        const inner = n.s?.x ?? [];
        const open = String(n.a?.o ?? '(');
        if (open === '|' || open === '‖') return F('abs', nesToAst(inner, o));
        const parts = argsOf(inner);
        if (parts.length !== 1) throw new NesUnsupported('A list in brackets is not a single value.');
        return parts[0];
      }
      case 'deriv': {
        const v = textOf(n.s?.x ?? []);
        if (!v) throw new NesUnsupported('Name the variable to differentiate by.');
        const k = (n.s?.k ?? []).length ? nesToAst(n.s!.k, o) : N(1);
        if (k.k !== 'num' || !Number.isInteger(k.v) || k.v < 1) throw new NesUnsupported('The order of a derivative has to be a whole number.');
        return derivative(nesToAst(n.s?.f ?? [], o), v, k.v);
      }
      default:
        throw new NesUnsupported(`“${describeKind(n)}” is drawn and exported, but this evaluator does not compute it.`);
    }
  };
  const ast = sum();
  if (p < row.length) throw new NesUnsupported(`Unexpected “${rowText([row[p]])}”.`);
  return ast;
}
const describeKind = (n: Node) => (n.t === 'big' ? ({ sum: 'summation', prod: 'product', int: 'integral', iint: 'double integral', iiint: 'triple integral', oint: 'contour integral' } as Record<string, string>)[n.v ?? ''] ?? 'operator' : n.t);

// ====================================================================================================================
// Plain text (the legacy interchange: what the existing parsers read)
// ====================================================================================================================
const OPS_PLAIN: Record<string, string> = { '−': '-', '×': '*', '·': '*', '÷': '/', '≤': '<=', '≥': '>=', '≠': '!=', '→': '->' };
const single = (r: Row) => r.length === 1 && (r[0].t === 'num' || r[0].t === 'id' || r[0].t === 'const' || r[0].t === 'unit' || r[0].t === 'group');
const par = (r: Row) => (single(r) ? toPlain(r) : `(${toPlain(r)})`);

/** The canonical text form. Evaluators that only read text receive this; it is derived from the structure, never the other way round. */
export function toPlain(row: Row): string {
  let out = '';
  for (let i = 0; i < row.length; i++) {
    const n = row[i];
    switch (n.t) {
      case 'num': out += n.v ?? ''; break;
      case 'id': out += latinName(n.v ?? ''); break;
      case 'const': out += CONST_NAMES[n.v ?? ''] ?? n.v ?? ''; break;
      case 'unit': out += n.v ?? ''; break;
      case 'op': out += (n.v === ',' ? ', ' : OPS_PLAIN[n.v ?? ''] ?? n.v ?? ''); break;
      case 'fn': out += ALIAS_BACK(n.v ?? ''); break;
      case 'frac': out += `${par(n.s?.n ?? [])}/${par(n.s?.d ?? [])}`; break;
      case 'pow': out += `${par(n.s?.b ?? [])}^${par(n.s?.e ?? [])}`; break;
      case 'sub': { const b = textOf(n.s?.b ?? []), s = textOf(n.s?.i ?? []); out += b && s ? `${b}_${s}` : `sub(${toPlain(n.s?.b ?? [])}, ${toPlain(n.s?.i ?? [])})`; break; }
      case 'over': out += `${n.v === 'vec' ? 'vec' : 'bar'}(${toPlain(n.s?.x ?? [])})`; break;
      case 'root': out += n.s?.n ? `(${toPlain(n.s.x)})^(1/(${toPlain(n.s.n)}))` : `sqrt(${toPlain(n.s?.x ?? [])})`; break;
      case 'group': { const o = String(n.a?.o ?? '('); const inner = toPlain(n.s?.x ?? []); out += o === '|' || o === '‖' ? `abs(${inner})` : `(${inner})`; break; }
      case 'deriv': out += `${n.v === '∂' ? 'partial' : 'diff'}(${toPlain(n.s?.f ?? [])}, ${toPlain(n.s?.x ?? [])}${(n.s?.k ?? []).length ? `, ${toPlain(n.s!.k)}` : ''})`; break;
      case 'big': out += `${n.v}(${toPlain(n.s?.lo ?? [])}, ${toPlain(n.s?.hi ?? [])}, ${toPlain(n.s?.x ?? [])})`; break;
      case 'lim': out += `lim(${toPlain(n.s?.v ?? [])} -> ${toPlain(n.s?.to ?? [])}, ${toPlain(n.s?.x ?? [])})`; break;
      case 'matrix': out += `matrix(${Number(n.a?.r)}x${Number(n.a?.c)}: ${slotsOf(n).map((k) => toPlain(n.s![k])).join('; ')})`; break;
      case 'cases': out += `cases(${slotsOf(n).map((k) => toPlain(n.s![k])).join('; ')})`; break;
      default: out += `${n.t}(${slotsOf(n).map((k) => toPlain(n.s![k])).join('; ')})`;
    }
    // keep adjacent atoms apart where gluing them would change the reading: 2 x → 2x is fine, but "x" then "y" must not become "xy"
    const nx = row[i + 1];
    // a variable reference is a name of its own: whatever touches it is a product (number2 would be another name, number(2) a function call)
    if (nx && (isRefNode(n) || isRefNode(nx)) && (n.t === 'id' || n.t === 'const' || n.t === 'num') && (nx.t === 'id' || nx.t === 'const' || nx.t === 'fn' || nx.t === 'num' || (isRefNode(n) && nx.t === 'group'))) out += ' * ';
    else if (nx && n.t === 'id' && nx.t === 'id') out += ''; // letters that touch are one name: ax stays ax
    else if (nx && (n.t === 'id' || n.t === 'const' || n.t === 'num') && (nx.t === 'id' || nx.t === 'const' || nx.t === 'fn') && n.t !== 'num') out += ' * ';
    else if (nx && n.t === 'num' && nx.t === 'num') out += ' * ';
    else if (nx && n.t === 'unit' && nx.t === 'unit') out += ' ';
  }
  return out;
}
const ALIAS_BACK = (v: string) => v;

// ---- plain text → NES -----------------------------------------------------------------------------------------------------------
type Tok = { k: 'num' | 'id' | 'op' | 'end'; v: string };
const REL_PLAIN: Record<string, string> = { '<=': '≤', '>=': '≥', '!=': '≠', '==': '=', '->': '→', '=>': '⇒' };
function tokenizePlain(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (SPACE.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+(?![A-Za-z_]))?/.exec(rest);
    if (m) { out.push({ k: 'num', v: m[0] }); i += m[0].length; continue; }
    const idm = /^[\p{L}][\p{L}\p{Nd}_]*/u.exec(rest);
    if (idm) { out.push({ k: 'id', v: idm[0] }); i += idm[0].length; continue; }
    const two = rest.slice(0, 2);
    if (REL_PLAIN[two]) { out.push({ k: 'op', v: REL_PLAIN[two] }); i += 2; continue; }
    if (ch === '²' || ch === '³') { out.push({ k: 'op', v: '^' }, { k: 'num', v: ch === '²' ? '2' : '3' }); i++; continue; }
    if ('+-*/^%(),!=<>;:'.includes(ch)) { out.push({ k: 'op', v: ch }); i++; continue; }
    if (('−×·÷≤≥≠≈±π√∞→⇒∈∉⊂⊆∪∩' + SYM_CHARS).includes(ch)) { out.push({ k: 'op', v: ch === '√' ? 'sqrt' : ch }); i++; continue; }
    throw new Error(`Unexpected character “${ch}”.`);
  }
  out.push({ k: 'end', v: '' });
  return out;
}
const REL_SET = new Set(['=', '≠', '<', '>', '≤', '≥', '≈', '→', '⇒', '∈', '∉', '⊂', '⊆', ':', ...SYM_REL, ...SYM_BIN]);

/**
 * Reads typed text into a structured expression: a/b becomes a fraction, a^b a power, sqrt(x) a root, sin(x) a function, x_1 a subscript.
 * Never throws: text that can't be read is kept as a flat run of atoms, and the reason is returned.
 */
export function fromPlain(text: string): { row: Row; error?: string } {
  try {
    const toks = tokenizePlain(text);
    let p = 0;
    const isOp = (v: string) => toks[p].k === 'op' && toks[p].v === v;
    const startsOperand = () => toks[p].k === 'num' || toks[p].k === 'id' || isOp('(') || isOp('sqrt');
    const unwrap = (r: Row): Row => (r.length === 1 && r[0].t === 'group' && r[0].a?.o === '(' ? r[0].s!.x : r);
    const rel = (): Row => {
      const out = sum();
      while (toks[p].k === 'op' && REL_SET.has(toks[p].v)) { out.push(op(toks[p].v)); p++; out.push(...sum()); }
      return out;
    };
    const sum = (): Row => {
      const out = product();
      while (isOp('+') || isOp('-') || isOp('−') || isOp('±')) { out.push(op(isOp('+') ? '+' : isOp('±') ? '±' : '−')); p++; out.push(...product()); }
      return out;
    };
    const product = (): Row => {
      let from = p;
      let f: Row = factor();
      for (;;) {
        const lastWasNumber = p - from === 1 && toks[from].k === 'num';
        const prev = toks[p - 1];
        from = p;
        if (isOp('*') || isOp('×') || isOp('·')) { p++; from = p; f.push(op('×'), ...factor()); }
        else if (isOp('/') || isOp('÷')) { p++; from = -9; const d = factor(); f = [frac(unwrap(f), unwrap(d))]; }
        else if (isOp('%')) { p++; from = -9; f.push(op('%'), ...factor()); }
        else if (startsOperand()) {
          // the one shorthand kept is a number directly before a name, function or bracket (2x); everything else is written with ×
          // f(x): a name followed by a bracket is call syntax; the reader that uses the row decides whether f is a function
          if (!(prev.k === 'id' && isOp('(')) && (!lastWasNumber || toks[p].k === 'num')) throw new Error(missingMultiply(prev.v, toks[p].v));
          f.push(...factor());
        }
        else return f;
      }
    };
    const factor = (): Row => {
      if (isOp('-') || isOp('−')) { p++; return [op('−'), ...factor()]; }
      if (isOp('+')) { p++; return factor(); }
      const base = postfix();
      if (isOp('^')) { p++; const e = factor(); return [pow(base, unwrap(e))]; }
      return base;
    };
    const postfix = (): Row => {
      const r = primary();
      while (isOp('!')) { p++; r.push(op('!')); }
      return r;
    };
    const args = (): Row => {
      const out: Row = [];
      if (isOp(')')) return out;
      out.push(...rel());
      while (isOp(',')) { p++; out.push(op(','), ...rel()); }
      return out;
    };
    const close = () => { if (!isOp(')')) throw new Error('Expected “)”.'); p++; };
    const primary = (): Row => {
      const t = toks[p];
      if (t.k === 'num') { p++; return [num(t.v)]; }
      if (isOp('(')) { p++; const inner = args(); close(); return [group(inner)]; }
      if (isOp('sqrt')) { p++; const x = factor(); return [root(unwrap(x))]; }
      if (t.k === 'id') {
        p++;
        const name = t.v;
        const low = name.toLowerCase();
        if (isOp('(') && low === 'matrix') {
          // matrix(RxC: a; b; …): the plain form toPlain writes for a matrix. Read it back as the matrix (a single column is a vector), so a
          // matrix that arrives as text (a pin without its structure, an old project) is still a matrix and not a run of characters.
          const save = p;
          p++;
          const dimTok = toks[p];
          const dm = dimTok.k === 'num' && toks[p + 1]?.k === 'id' ? /^x(\d+)$/.exec(toks[p + 1].v) : null;
          if (dm) {
            const R = Number(dimTok.v), C = Number(dm[1]);
            p += 2;
            if (isOp(':') && R >= 1 && C >= 1 && R * C <= 400) {
              p++;
              const cells: Row[] = [];
              for (;;) {
                cells.push(isOp(';') || isOp(')') ? [] : rel());
                if (isOp(';')) { p++; continue; }
                break;
              }
              close();
              if (cells.length !== R * C) throw new Error('A matrix has as many entries as rows times columns.');
              const node = matrix(R, C, cells);
              if (C === 1) node.a = { ...node.a, k: 'vec' };
              return [node];
            }
          }
          p = save;
        }
        if (isOp('(')) {
          if (low === 'sqrt') { p++; const inner = args(); close(); return [root(inner)]; }
          if (low === 'cbrt') { p++; const inner = args(); close(); return [root(inner, [num('3')])]; }
          if (low === 'abs') { p++; const inner = args(); close(); return [group(inner, '|', '|')]; }
          const canon = ({ arcsin: 'asin', arccos: 'acos', arctan: 'atan' } as Record<string, string>)[low] ?? low;
          if (FUNCTION_LIST.includes(canon) || ['pow', 'mod', 'atan2', 'hypot', 'cbrt', 'trunc', 'fract', 'square', 'log10', 'log2', 'clamp', 'step', 'saw', 'tri', 'sqr', 'round', 'fact', 'gamma'].includes(canon)) {
            p++; const inner = args(); close(); return [fn(canon), group(inner)];
          }
        }
        if (low === 'pi' || name === 'π') return [cst('π')];
        if (low === 'tau') return [cst('τ')];
        if (low === 'phi') return [cst('φ')];
        if (low === 'e' && name === 'e') return [cst('e')];
        if (low === 'inf' || low === 'infinity') return [cst('∞')];
        if (GREEK_NAMES[name]) return [id(GREEK_NAMES[name])];
        const sm = /^([\p{L}]+)_([\p{L}\p{Nd}]+)$/u.exec(name);
        if (sm) return [sub([id(GREEK_NAMES[sm[1]] ?? sm[1])], /^\d+$/.test(sm[2]) ? [num(sm[2])] : [id(GREEK_NAMES[sm[2]] ?? sm[2])])];
        return [id(name)];
      }
      throw new Error(t.k === 'end' ? 'The expression ends too early.' : `Unexpected “${t.v}”.`);
    };
    const row = rel();
    if (toks[p].k !== 'end') throw new Error(`Unexpected “${toks[p].v}”.`);
    return { row };
  } catch (e) {
    const flat: Row = [];
    for (const ch of Array.from(text)) { if (SPACE.test(ch)) continue; flat.push(/\d|\./.test(ch) ? num(ch) : /[\p{L}]/u.test(ch) ? id(ch) : op(ch)); }
    return { row: flat, error: e instanceof Error ? e.message : String(e) };
  }
}

// ====================================================================================================================
// Ast → NES (results of the engines are handed back as structured expressions)
// ====================================================================================================================
const numText = (v: number): string => { if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞'; const s = String(Number(v.toPrecision(12))); return /e/.test(s) ? Number(s).toFixed(6).replace(/\.?0+$/, '') : s; };
const prec = (a: Ast): number => (a.k === 'bin' ? (a.op === '+' || a.op === '-' ? 1 : a.op === '*' || a.op === '/' ? 2 : 4) : a.k === 'neg' ? 3 : 5);
export function astToNes(a: Ast): Row {
  const wrap = (x: Ast, min: number): Row => (prec(x) < min ? [group(astToNes(x))] : astToNes(x));
  switch (a.k) {
    case 'num': return a.v < 0 ? [op('−'), num(numText(-a.v))] : a.v === Infinity ? [cst('∞')] : [num(numText(a.v))];
    case 'var': { const m = /^([A-Za-z]+)_(\w+)$/.exec(a.n); const nm = (s: string) => id(GREEK_NAMES[s] ?? s); if (m) return [sub([nm(m[1])], /^\d+$/.test(m[2]) ? [num(m[2])] : [nm(m[2])])]; if (a.n === 'pi') return [cst('π')]; return [nm(a.n)]; }
    case 'neg': return [op('−'), ...wrap(a.a, 3)];
    case 'bin': {
      if (a.op === '/') return [frac(astToNes(a.a), astToNes(a.b))];
      if (a.op === '^') return [pow(prec(a.a) < 5 ? [group(astToNes(a.a))] : astToNes(a.a), astToNes(a.b))];
      if (a.op === '+') return [...astToNes(a.a), op('+'), ...wrap(a.b, 1)];
      if (a.op === '-') return [...astToNes(a.a), op('−'), ...wrap(a.b, 2)];
      const implicit = a.a.k === 'num' && a.a.v >= 0 && (a.b.k === 'var' || a.b.k === 'fn' || (a.b.k === 'bin' && a.b.op === '^'));
      return [...wrap(a.a, 2), ...(implicit ? [] : [op('×')]), ...wrap(a.b, 3)];
    }
    case 'fn': {
      if (a.f === 'sqrt') return [root(astToNes(a.a[0]))];
      if (a.f === 'cbrt') return [root(astToNes(a.a[0]), [num('3')])];
      if (a.f === 'abs') return [group(astToNes(a.a[0]), '|', '|')];
      if (a.f === 'fact') return [...wrap(a.a[0], 5), op('!')];
      const args: Row = [];
      a.a.forEach((x, i) => { if (i) args.push(op(',')); args.push(...astToNes(x)); });
      return [fn(a.f), group(args)];
    }
  }
}

// ====================================================================================================================
// LaTeX
// ====================================================================================================================
const TEX_OPS: Record<string, string> = { '×': '\\times ', '·': '\\cdot ', '÷': '\\div ', '≤': '\\leq ', '≥': '\\geq ', '≠': '\\neq ', '≈': '\\approx ', '±': '\\pm ', '→': '\\to ', '⇒': '\\Rightarrow ', '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊆': '\\subseteq ', '∪': '\\cup ', '∩': '\\cap ', '−': '-', '%': '\\%', ',': ',\\, ' };
const TEX_CONST: Record<string, string> = { 'π': '\\pi', 'τ': '\\tau', 'φ': '\\varphi', '∞': '\\infty', 'e': 'e' };
const TEX_FN: Record<string, string> = { asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan', sin: '\\sin', cos: '\\cos', tan: '\\tan', sec: '\\sec', csc: '\\csc', cot: '\\cot', sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', log: '\\log', exp: '\\exp', min: '\\min', max: '\\max', sign: '\\operatorname{sign}', floor: '\\operatorname{floor}', ceil: '\\operatorname{ceil}' };
const TEX_BIG: Record<string, string> = { sum: '\\sum', prod: '\\prod', int: '\\int', iint: '\\iint', iiint: '\\iiint', oint: '\\oint' };
const TEX_DELIM: Record<string, [string, string]> = { '(': ['\\left(', '\\right)'], '[': ['\\left[', '\\right]'], '{': ['\\left\\{', '\\right\\}'], '|': ['\\left|', '\\right|'], '‖': ['\\left\\|', '\\right\\|'] };
export function toLatex(row: Row): string {
  const S = (r: Row) => toLatex(r);
  return row.map((n) => {
    switch (n.t) {
      case 'num': return n.v ?? '';
      case 'id': { if (SET_TEX[n.v ?? '']) return SET_TEX[n.v ?? '']; const g = GREEK_TO_NAME[n.v ?? '']; return g ? `\\${g}` : (n.v ?? '').length > 1 ? `\\mathrm{${n.v}}` : n.v ?? ''; }
      case 'const': return TEX_CONST[n.v ?? ''] ?? n.v ?? '';
      case 'unit': return `\\mathrm{${n.v ?? ''}}`;
      case 'op': return TEX_OPS[n.v ?? ''] ?? SYM_TEX[n.v ?? ''] ?? n.v ?? '';
      case 'fn': return (TEX_FN[n.v ?? ''] ?? `\\operatorname{${n.v}}`) + ' ';
      case 'frac': return `\\frac{${S(n.s?.n ?? [])}}{${S(n.s?.d ?? [])}}`;
      case 'pow': return `{${S(n.s?.b ?? [])}}^{${S(n.s?.e ?? [])}}`;
      case 'sub': return `{${S(n.s?.b ?? [])}}_{${S(n.s?.i ?? [])}}`;
      case 'over': return `${n.v === 'vec' ? '\\vec' : '\\overline'}{${S(n.s?.x ?? [])}}`;
      case 'root': return n.s?.n ? `\\sqrt[${S(n.s.n)}]{${S(n.s.x)}}` : `\\sqrt{${S(n.s?.x ?? [])}}`;
      case 'group': { const [l, r] = TEX_DELIM[String(n.a?.o ?? '(')] ?? ['\\left(', '\\right)']; return `${l} ${S(n.s?.x ?? [])} ${r}`; }
      case 'big': return `${TEX_BIG[n.v ?? ''] ?? '\\sum'}${(n.s?.lo ?? []).length ? `_{${S(n.s!.lo)}}` : ''}${(n.s?.hi ?? []).length ? `^{${S(n.s!.hi)}}` : ''} ${S(n.s?.x ?? [])}${n.s?.v ? `\\,d${S(n.s.v)}` : ''}`;
      case 'lim': return `\\lim_{${S(n.s?.v ?? [])} \\to ${S(n.s?.to ?? [])}} ${S(n.s?.x ?? [])}`;
      case 'deriv': { const d = n.v === '∂' ? '\\partial' : 'd'; const k = (n.s?.k ?? []).length ? `^{${S(n.s!.k)}}` : ''; return `\\frac{${d}${k} ${S(n.s?.f ?? [])}}{${d} ${S(n.s?.x ?? [])}${k}}`; }
      case 'matrix': {
        const R = Number(n.a?.r), C = Number(n.a?.c), env = ({ '[': 'bmatrix', '(': 'pmatrix', '|': 'vmatrix', '{': 'Bmatrix', '‖': 'Vmatrix' } as Record<string, string>)[String(n.a?.d ?? '[')] ?? 'matrix';
        const rows: string[] = [];
        for (let r = 0; r < R; r++) rows.push(Array.from({ length: C }, (_, c) => S(n.s?.[`${r},${c}`] ?? [])).join(' & '));
        return `\\begin{${env}} ${rows.join(' \\\\ ')} \\end{${env}}`;
      }
      case 'cases': { const k = Number(n.a?.n); const rows: string[] = []; for (let i = 0; i < k; i++) rows.push(`${S(n.s?.[`v${i}`] ?? [])} & \\text{if } ${S(n.s?.[`c${i}`] ?? [])}`); return `\\begin{cases} ${rows.join(' \\\\ ')} \\end{cases}`; }
      default: return `\\text{${n.t}}`;
    }
  }).join(' ').replace(/\s+/g, ' ').replace(/ ([,)\]}])/g, '$1').trim();
}

type TT = { k: 'cmd' | 'ch' | 'num'; v: string };
function texTokens(src: string): TT[] {
  const out: TT[] = []; let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (SPACE.test(ch)) { i++; continue; }
    if (ch === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(src.slice(i));
      if (m) { out.push({ k: 'cmd', v: m[1] }); i += m[0].length; continue; }
    }
    const n = /^(?:\d+\.?\d*|\.\d+)/.exec(src.slice(i));
    if (n) { out.push({ k: 'num', v: n[0] }); i += n[0].length; continue; }
    out.push({ k: 'ch', v: ch }); i++;
  }
  return out;
}
const TEX_OP_BACK: Record<string, string> = { ...SYM_TEX_BACK, times: '×', cdot: '·', div: '÷', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', pm: '±', to: '→', rightarrow: '→', Rightarrow: '⇒', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩' };
const TEX_FN_BACK: Record<string, string> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', sin: 'sin', cos: 'cos', tan: 'tan', sec: 'sec', csc: 'csc', cot: 'cot', sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', ln: 'ln', log: 'log', exp: 'exp', min: 'min', max: 'max' };
const TEX_BIG_BACK: Record<string, BigKind> = { sum: 'sum', prod: 'prod', int: 'int', iint: 'iint', iiint: 'iiint', oint: 'oint' };
const TEX_CONST_BACK: Record<string, string> = { pi: 'π', tau: 'τ', varphi: 'φ', infty: '∞' };
const MATRIX_ENV: Record<string, string> = { bmatrix: '[', pmatrix: '(', vmatrix: '|', Bmatrix: '{', Vmatrix: '‖', matrix: '' };

/** Reads the common subset of LaTeX. Anything it doesn't understand is kept as an `unknown` node and listed in `warnings` (never silently dropped). */
export function fromLatex(src: string): { row: Row; warnings: string[] } {
  const toks = texTokens(src), warnings: string[] = [];
  let p = 0;
  const peek = () => toks[p];
  const isCh = (v: string) => toks[p]?.k === 'ch' && toks[p].v === v;
  const isCmd = (v: string) => toks[p]?.k === 'cmd' && toks[p].v === v;
  const braced = (): Row => { if (isCh('{')) { p++; const r = seq((t) => t.k === 'ch' && t.v === '}'); if (isCh('}')) p++; return r; } const t = toks[p]; if (!t) return []; p++; return atomOf(t); };
  const atomOf = (t: TT): Row => (t.k === 'num' ? [num(t.v)] : t.k === 'ch' ? [/\p{L}/u.test(t.v) ? id(t.v) : op(t.v === '-' ? '−' : t.v)] : [id(t.v)]);
  const unit = (r: Row): Row => { const last = r.pop(); if (!last) return []; if (last.t === 'group' && r[r.length - 1]?.t === 'fn') return [r.pop()!, last]; return [last]; };
  function seq(stop: (t: TT) => boolean): Row {
    const r: Row = [];
    while (p < toks.length && !stop(toks[p])) {
      const t = toks[p++];
      if (t.k === 'num') { r.push(num(t.v)); continue; }
      if (t.k === 'ch') {
        if (t.v === '^' || t.v === '_') {
          const arg = braced(); const base = unit(r);
          if (t.v === '^') r.push(pow(base.length ? base : [], arg)); else r.push(sub(base, arg));
          continue;
        }
        if (t.v === '(' || t.v === '[') {
          const close = t.v === '(' ? ')' : ']';
          const inner = seq((x) => x.k === 'ch' && x.v === close);
          if (isCh(close)) { p++; r.push(group(inner, t.v, close)); } else { warnings.push(`Unclosed “${t.v}”`); r.push(op(t.v), ...inner); }
          continue;
        }
        if (t.v === '{') { r.push(...seq((x) => x.k === 'ch' && x.v === '}')); if (isCh('}')) p++; continue; }
        if (t.v === '|') { const inner = seq((x) => x.k === 'ch' && x.v === '|'); if (isCh('|')) p++; r.push(group(inner, '|', '|')); continue; }
        r.push(...atomOf(t)); continue;
      }
      const c = t.v;
      if (c === 'frac' || c === 'dfrac' || c === 'tfrac') { const a = braced(), b = braced(); r.push(frac(a, b)); }
      else if (c === 'sqrt') { let n: Row | undefined; if (isCh('[')) { p++; n = seq((x) => x.k === 'ch' && x.v === ']'); if (isCh(']')) p++; } r.push(root(braced(), n)); }
      else if (c === 'left') {
        const d = toks[p++]; const o = d?.k === 'cmd' ? (d.v === '{' ? '{' : d.v === '|' ? '‖' : '(') : d?.v === '.' ? '(' : d?.v ?? '(';
        const inner = seq((x) => x.k === 'cmd' && x.v === 'right');
        if (isCmd('right')) { p++; p++; } else warnings.push('\\left without \\right');
        r.push(group(inner, o, o === '(' ? ')' : o === '[' ? ']' : o === '{' ? '}' : o));
      }
      else if (c === 'begin') {
        const env = braced().map((x) => x.v).join('');
        const endTest = (x: TT) => x.k === 'cmd' && x.v === 'end';
        const rows: Row[][] = [[]]; let cur: Row = [];
        const flushCell = () => { rows[rows.length - 1].push(cur); cur = []; };
        for (;;) {
          cur.push(...seq((x) => endTest(x) || (x.k === 'ch' && x.v === '&') || (x.k === 'cmd' && x.v === '\\')));
          if (isCh('&')) { p++; flushCell(); continue; }
          if (isCmd('\\')) { p++; flushCell(); rows.push([]); continue; }
          flushCell(); break;
        }
        if (isCmd('end')) { p++; braced(); }
        if (rows[rows.length - 1].length === 1 && rows[rows.length - 1][0].length === 0) rows.pop();
        if (env === 'cases') {
          const cs = cases(rows.length);
          rows.forEach((rw, i) => { cs.s![`v${i}`] = rw[0] ?? []; cs.s![`c${i}`] = (rw[1] ?? []).filter((x, j) => !(j === 0 && x.t === 'id' && x.v === 'i') && !(x.t === 'id' && x.v === 'f' && false)); });
          r.push(cs);
        } else if (env in MATRIX_ENV) {
          const C = Math.max(1, ...rows.map((x) => x.length));
          r.push(matrix(rows.length, C, rows.flatMap((rw) => Array.from({ length: C }, (_, i) => rw[i] ?? [])), MATRIX_ENV[env] || '['));
        } else { warnings.push(`Unknown environment “${env}”`); r.push({ t: 'unknown', v: `\\begin{${env}}` }); }
      }
      else if (c in TEX_BIG_BACK) {
        let lo: Row = [], hi: Row = [];
        for (let k = 0; k < 2; k++) { if (isCh('_')) { p++; lo = braced(); } else if (isCh('^')) { p++; hi = braced(); } }
        const body = seq((x) => (x.k === 'ch' && ['+', '-', '=', '<', '>', ',', ')', '}', ']', '&'].includes(x.v)) || (x.k === 'cmd' && ['\\', 'end', 'right', ...Object.keys(TEX_OP_BACK)].includes(x.v) && x.v !== 'cdot' && x.v !== 'times'));
        const n = big(TEX_BIG_BACK[c], body, lo, hi);
        if (n.s!.v) {
          // …\,dx  →  differential variable
          const k = body.findIndex((x, j) => x.t === 'id' && x.v === 'd' && j < body.length - 1 && body[j + 1].t === 'id');
          if (k >= 0) { n.s!.x = body.slice(0, k); n.s!.v = body.slice(k + 1); } else n.s!.v = [];
        }
        r.push(n);
      }
      else if (c === 'lim') {
        let under: Row = []; if (isCh('_')) { p++; under = braced(); }
        const at = under.findIndex((x) => x.t === 'op' && x.v === '→');
        const body = seq((x) => (x.k === 'ch' && ['+', '=', ')', '}', ','].includes(x.v)) || (x.k === 'cmd' && ['\\', 'end', 'right'].includes(x.v)));
        r.push(lim(at >= 0 ? under.slice(0, at) : under, at >= 0 ? under.slice(at + 1) : [], body));
      }
      else if (c in TEX_OP_BACK) r.push(op(TEX_OP_BACK[c]));
      else if (c in TEX_CONST_BACK) r.push(cst(TEX_CONST_BACK[c]));
      else if (c in TEX_FN_BACK) r.push(fn(TEX_FN_BACK[c]));
      else if (GREEK_NAMES[c]) r.push(id(GREEK_NAMES[c]));
      else if (c === 'partial') r.push(id('∂'));
      else if (c === 'operatorname' || c === 'mathrm' || c === 'text' || c === 'mathbf') { const w = braced().map((x) => x.v).join(''); r.push(FUNCTION_LIST.includes(w) ? fn(w) : id(w)); }
      else if (c === 'mathbb') { const w = braced().map((x) => x.v).join(''); const hit = SYM_SETS.find((q) => q.base === w); r.push(id(hit ? hit.ch : w)); }
      else if (c === 'cdots' || c === 'ldots') r.push(op('…'));
      else if (c === ',' || c === ';' || c === ' ' || c === '!' || c === 'quad' || c === 'qquad' || c === 'displaystyle' || c === 'limits') { /* spacing only */ }
      else if (c === '%') r.push(op('%'));
      else if (c === '{' || c === '}') r.push(op(c));
      else { warnings.push(`Unsupported LaTeX command \\${c}: kept as an unknown node`); r.push({ t: 'unknown', v: `\\${c}` }); }
    }
    return r;
  }
  const row = seq(() => false);
  void peek;
  return { row, warnings };
}

// ====================================================================================================================
// MathML (presentation) and MathJSON
// ====================================================================================================================
const esc = (s: string) => s.replace(/[<>&]/g, (c) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&amp;'));
export function toMathMLBody(row: Row): string {
  const M = (r: Row) => (r.length === 1 ? toMathMLBody(r) : `<mrow>${toMathMLBody(r)}</mrow>`);
  return row.map((n) => {
    switch (n.t) {
      case 'num': return `<mn>${esc(n.v ?? '')}</mn>`;
      case 'id': case 'const': return `<mi>${esc(n.v ?? '')}</mi>`;
      case 'unit': return `<mi mathvariant="normal">${esc(n.v ?? '')}</mi>`;
      case 'op': return `<mo>${esc(n.v ?? '')}</mo>`;
      case 'fn': return `<mi mathvariant="normal">${esc(n.v ?? '')}</mi><mo>&#x2061;</mo>`;
      case 'frac': return `<mfrac>${M(n.s?.n ?? [])}${M(n.s?.d ?? [])}</mfrac>`;
      case 'pow': return `<msup>${M(n.s?.b ?? [])}${M(n.s?.e ?? [])}</msup>`;
      case 'sub': return `<msub>${M(n.s?.b ?? [])}${M(n.s?.i ?? [])}</msub>`;
      case 'over': return `<mover>${M(n.s?.x ?? [])}<mo>${n.v === 'vec' ? '→' : '¯'}</mo></mover>`;
      case 'root': return n.s?.n ? `<mroot>${M(n.s.x)}${M(n.s.n)}</mroot>` : `<msqrt>${toMathMLBody(n.s?.x ?? [])}</msqrt>`;
      case 'group': return `<mrow><mo>${esc(String(n.a?.o ?? '('))}</mo>${toMathMLBody(n.s?.x ?? [])}<mo>${esc(String(n.a?.c ?? ')'))}</mo></mrow>`;
      case 'big': { const sym = `<mo largeop="true">${({ sum: '∑', prod: '∏', int: '∫', iint: '∬', iiint: '∭', oint: '∮' } as Record<string, string>)[n.v ?? ''] ?? '∑'}</mo>`; const lo = M(n.s?.lo ?? []), hi = M(n.s?.hi ?? []); const hasB = (n.s?.lo ?? []).length || (n.s?.hi ?? []).length; const head = !hasB ? sym : n.v === 'sum' || n.v === 'prod' ? `<munderover>${sym}${lo}${hi}</munderover>` : `<msubsup>${sym}${lo}${hi}</msubsup>`; return `<mrow>${head}${toMathMLBody(n.s?.x ?? [])}${n.s?.v ? `<mi>d</mi>${toMathMLBody(n.s.v)}` : ''}</mrow>`; }
      case 'lim': return `<mrow><munder><mo>lim</mo><mrow>${toMathMLBody(n.s?.v ?? [])}<mo>→</mo>${toMathMLBody(n.s?.to ?? [])}</mrow></munder>${toMathMLBody(n.s?.x ?? [])}</mrow>`;
      case 'deriv': return `<mfrac><mrow><mi>${n.v === '∂' ? '∂' : 'd'}</mi>${toMathMLBody(n.s?.f ?? [])}</mrow><mrow><mi>${n.v === '∂' ? '∂' : 'd'}</mi>${toMathMLBody(n.s?.x ?? [])}</mrow></mfrac>`;
      case 'matrix': { const R = Number(n.a?.r), C = Number(n.a?.c); let t = ''; for (let r = 0; r < R; r++) { t += '<mtr>'; for (let c = 0; c < C; c++) t += `<mtd>${toMathMLBody(n.s?.[`${r},${c}`] ?? [])}</mtd>`; t += '</mtr>'; } const o = String(n.a?.d ?? '['); return `<mrow><mo>${esc(o)}</mo><mtable>${t}</mtable><mo>${o === '[' ? ']' : o === '(' ? ')' : o === '{' ? '}' : esc(o)}</mo></mrow>`; }
      default: return `<mtext>${esc(n.t)}</mtext>`;
    }
  }).join('');
}
export const toMathML = (row: Row) => `<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow>${toMathMLBody(row)}</mrow></math>`;

export type MathJSON = number | string | MathJSON[];
const JSON_FN: Record<string, string> = { sin: 'Sin', cos: 'Cos', tan: 'Tan', asin: 'Arcsin', acos: 'Arccos', atan: 'Arctan', sinh: 'Sinh', cosh: 'Cosh', tanh: 'Tanh', exp: 'Exp', ln: 'Ln', log: 'Log', abs: 'Abs', sqrt: 'Sqrt', floor: 'Floor', ceil: 'Ceil', fact: 'Factorial', min: 'Min', max: 'Max' };
export function astToMathJSON(a: Ast): MathJSON {
  switch (a.k) {
    case 'num': return a.v === Infinity ? 'PositiveInfinity' : a.v;
    case 'var': return a.n === 'pi' ? 'Pi' : a.n === 'e' ? 'ExponentialE' : a.n;
    case 'neg': return ['Negate', astToMathJSON(a.a)];
    case 'bin': return [({ '+': 'Add', '-': 'Subtract', '*': 'Multiply', '/': 'Divide', '^': 'Power' })[a.op], astToMathJSON(a.a), astToMathJSON(a.b)];
    case 'fn': return [JSON_FN[a.f] ?? a.f, ...a.a.map(astToMathJSON)];
  }
}
/** Exports to MathJSON when the expression is a computable one; otherwise reports the reason (the structure is still exportable as NES or LaTeX). */
export function toMathJSON(row: Row): { ok: true; json: MathJSON } | { ok: false; reason: string } {
  try { return { ok: true, json: astToMathJSON(nesToAst(row, { keepConsts: true })) }; } catch (e) { return { ok: false, reason: e instanceof Error ? e.message : String(e) }; }
}
const JSON_BACK = Object.fromEntries(Object.entries(JSON_FN).map(([k, v]) => [v, k]));
export function mathJSONToAst(j: MathJSON): Ast {
  if (typeof j === 'number') return N(j);
  if (typeof j === 'string') return j === 'Pi' ? V('pi') : j === 'ExponentialE' ? V('e') : j === 'PositiveInfinity' ? N(Infinity) : V(j);
  const [h, ...rest] = j;
  const A = rest.map((x) => mathJSONToAst(x));
  switch (h) {
    case 'Add': return A.reduce((a, b) => bin('+', a, b));
    case 'Multiply': return A.reduce((a, b) => bin('*', a, b));
    case 'Subtract': return bin('-', A[0], A[1]);
    case 'Divide': return bin('/', A[0], A[1]);
    case 'Power': return bin('^', A[0], A[1]);
    case 'Negate': return neg(A[0]);
    case 'Rational': return bin('/', A[0], A[1]);
    case 'Square': return bin('^', A[0], N(2));
    default: { const f = JSON_BACK[String(h)]; if (!f) throw new NesUnsupported(`MathJSON operator “${String(h)}” is not supported.`); return F(f, ...A); }
  }
}
export const fromMathJSON = (j: MathJSON): Row => astToNes(mathJSONToAst(j));

// ---- spoken text ----------------------------------------------------------------------------------------------------------------------
/** A short readable description of a row, for accessibility labels and tooltips. */
export function rowText(row: Row): string {
  return row.map((n) => {
    switch (n.t) {
      case 'frac': return `(${rowText(n.s?.n ?? [])}) over (${rowText(n.s?.d ?? [])})`;
      case 'pow': return `${rowText(n.s?.b ?? [])} to the power ${rowText(n.s?.e ?? [])}`;
      case 'sub': return `${rowText(n.s?.b ?? [])} sub ${rowText(n.s?.i ?? [])}`;
      case 'over': return `${n.v === 'vec' ? 'vector' : 'bar'} ${rowText(n.s?.x ?? [])}`;
      case 'root': return n.s?.n ? `root ${rowText(n.s.n)} of ${rowText(n.s.x)}` : `square root of ${rowText(n.s?.x ?? [])}`;
      case 'group': return `(${rowText(n.s?.x ?? [])})`;
      case 'big': return `${describeKind(n)} from ${rowText(n.s?.lo ?? [])} to ${rowText(n.s?.hi ?? [])} of ${rowText(n.s?.x ?? [])}`;
      case 'matrix': return `${n.a?.r} by ${n.a?.c} matrix`;
      default: return n.v ?? n.t;
    }
  }).join(' ');
}
