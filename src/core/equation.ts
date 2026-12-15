// Equation support: a small, safe (no eval / no Function) expression parser, plus the data model and
// sampler used by the Equation node and the Meter's graph view. Pure logic, testable in Node.

import { exactAlgebra, type ExactFn, type ExactVars } from './equationexact';
import { casAlgebra, casExactOf } from './nescas';
import { CONST_NAMES, GREEK_TO_NAME, type Node, type Row } from '../nes/model';
import { fromPlain, toPlain as rowToPlain } from '../nes/convert';
import { DecError } from './decmath';
import { parseDec, type Dec } from './decimal';
import { IDENT_AT, missingMultiply, nameRunLength, notAFunction, unresolvedName } from './ident';

// ---- evaluation -----------------------------------------------------------------------------------------------

export interface Vars {
  x: number;
  t: number;
  /** Values of every other variable by name (y, ax, velocity …). A name that is missing here is an unresolved symbol and evaluates to NaN. */
  env?: Record<string, number>;
}
export type EvalFn = (v: Vars) => number;

/** `fn` works in doubles (it draws the plot); `exact` works on exact decimals (it gives the y(x) output every digit). */
export type Compiled = { ok: true; fn: EvalFn; exact: ExactFn; usesX: boolean; usesT: boolean; /** names with no value: variables other than x and t */ free: string[]; text: string } | { ok: false; error: string };

const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2, phi: (1 + Math.sqrt(5)) / 2 };

/** [implementation, min args, max args]. The first block mirrors the Math node so both agree on semantics. */
const FUNCS: Record<string, [(...a: number[]) => number, number, number]> = {
  abs: [Math.abs, 1, 1],
  sqrt: [Math.sqrt, 1, 1],
  square: [(a) => a * a, 1, 1],
  sin: [Math.sin, 1, 1],
  cos: [Math.cos, 1, 1],
  tanh: [Math.tanh, 1, 1],
  exp: [Math.exp, 1, 1],
  log: [Math.log, 1, 1],
  floor: [Math.floor, 1, 1],
  round: [Math.round, 1, 1],
  ceil: [Math.ceil, 1, 1],
  min: [Math.min, 1, 99],
  max: [Math.max, 1, 99],
  pow: [Math.pow, 2, 2],
  mod: [(a, b) => ((a % b) + b) % b, 2, 2],
  // Extras
  tan: [Math.tan, 1, 1],
  asin: [Math.asin, 1, 1],
  acos: [Math.acos, 1, 1],
  atan: [Math.atan, 1, 1],
  atan2: [Math.atan2, 2, 2],
  sinh: [Math.sinh, 1, 1],
  cosh: [Math.cosh, 1, 1],
  ln: [Math.log, 1, 1],
  log10: [Math.log10, 1, 1],
  log2: [Math.log2, 1, 1],
  cbrt: [Math.cbrt, 1, 1],
  sign: [Math.sign, 1, 1],
  trunc: [Math.trunc, 1, 1],
  fract: [(a) => a - Math.floor(a), 1, 1],
  hypot: [Math.hypot, 1, 99],
  clamp: [(a, lo, hi) => Math.min(Math.max(a, lo), hi), 3, 3],
  step: [(edge, a) => (a >= edge ? 1 : 0), 2, 2],
  saw: [(a) => 2 * (a - Math.floor(a)) - 1, 1, 1],
  tri: [(a) => 1 - 4 * Math.abs(a - Math.floor(a) - 0.5), 1, 1],
  sqr: [(a) => (a - Math.floor(a) < 0.5 ? 1 : -1), 1, 1],
};
export const FUNCTION_NAMES = Object.keys(FUNCS);

/** Functions an NES expression can use that the typed-text reader does not list (kept out of FUNCS so the documented list is unchanged). */
const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
const gammaD = (z: number): number => {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gammaD(1 - z));
  z -= 1;
  let a = 0.99999999999980993;
  const t = z + 7.5;
  for (let i = 0; i < LANCZOS.length; i++) a += LANCZOS[i] / (z + i + 1);
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * a;
};
const factD = (a: number): number => {
  if (Number.isInteger(a)) { if (a < 0) return NaN; if (a > 170) return Infinity; let r = 1; for (let i = 2; i <= a; i++) r *= i; return r; }
  return gammaD(a + 1);
};
const EXTRA: Record<string, [(...a: number[]) => number, number, number]> = { fact: [factD, 1, 1] };
const funcInfo = (name: string) => FUNCS[name] ?? EXTRA[name];
export const CONSTANT_NAMES = Object.keys(CONSTS);

type Tok = { k: 'num'; v: number; s: string } | { k: 'id'; v: string } | { k: 'op'; v: string } | { k: 'end' };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    const num = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
    if (num) {
      out.push({ k: 'num', v: Number(num[0]), s: num[0] });
      i += num[0].length;
      continue;
    }
    const id = IDENT_AT.exec(rest);
    if (id) {
      out.push({ k: 'id', v: id[0] });
      i += id[0].length;
      continue;
    }
    if ('+-*/^%(),'.includes(ch)) { out.push({ k: 'op', v: ch }); i++; continue; }
    if (ch === '\u00d7' || ch === '\u00b7') { out.push({ k: 'op', v: '*' }); i++; continue; }
    if (ch === '\u00f7') { out.push({ k: 'op', v: '/' }); i++; continue; }
    if (ch === '\u2212') { out.push({ k: 'op', v: '-' }); i++; continue; }
    if (ch === '\u00b2') { out.push({ k: 'op', v: '^' }, { k: 'num', v: 2, s: '2' }); i++; continue; }
    if (ch === '\u00b3') { out.push({ k: 'op', v: '^' }, { k: 'num', v: 3, s: '3' }); i++; continue; }
    throw new Error(`Unexpected character “${ch}”.`);
  }
  out.push({ k: 'end' });
  return out;
}

const ALIASES: Record<string, string> = { '\u03c0': 'pi', '\u03c4': 'tau' };

/** Strip a leading "y =" / "f(x) =" so people can type equations the way they write them. */
export function stripLhs(line: string): string {
  return line.replace(/^\s*(?:y|f\s*\(\s*x\s*\)|f\s*\(\s*x\s*,\s*t\s*\))\s*=(?!=)/i, '').trim();
}

/** An equation block holds one or more equations, separated by new lines or semicolons. Blank lines and // comments are ignored. */
export function splitEquations(text: string): string[] {
  return text
    .split(/[\n;]/)
    .map((l) => l.replace(/\/\/.*$/, '').trim())
    .filter((l) => l !== '');
}

/** What an expression is built from: the same parse builds a closure that works in doubles (the plot) and one that works on exact decimals (y(x)). */
export interface Algebra<T> {
  num(text: string, value: number): T;
  x(): T;
  t(): T;
  /** A user-defined variable (any identifier that is not x, t, a constant or a function). */
  v(name: string): T;
  konst(name: string): T;
  neg(a: T): T;
  add(a: T, b: T): T;
  sub(a: T, b: T): T;
  mul(a: T, b: T): T;
  div(a: T, b: T): T;
  mod(a: T, b: T): T;
  pow(a: T, b: T): T;
  call(name: string, args: T[]): T;
}

export const doubles: Algebra<EvalFn> = {
  num: (_s, c) => () => c,
  x: () => (v) => v.x,
  t: () => (v) => v.t,
  v: (name) => (v) => v.env?.[name] ?? NaN,
  konst: (name) => { const c = CONSTS[name]; return () => c; },
  neg: (a) => (v) => -a(v),
  add: (a, b) => (v) => a(v) + b(v),
  sub: (a, b) => (v) => a(v) - b(v),
  mul: (a, b) => (v) => a(v) * b(v),
  div: (a, b) => (v) => a(v) / b(v),
  mod: (a, b) => (v) => ((a(v) % b(v)) + b(v)) % b(v),
  pow: (a, b) => (v) => Math.pow(a(v), b(v)),
  call: (name, args) => {
    const impl = funcInfo(name)[0];
    if (args.length === 1) { const [a] = args; return (v) => impl(a(v)); }
    return (v) => impl(...args.map((f) => f(v)));
  },
};

/**
 * The exact value of y(x): the same parse, built twice. First as a computer-algebra expression (√5·√5 is 5, (2³)⁵ is 2¹⁵, e^ln x is x: nothing is rounded
 * until the number leaves the node), then on exact decimals for the few functions the algebra does not carry (min, max, mod, atan2 …).
 */
function exactViaCas(build: <U>(A: Algebra<U>) => U, precision?: number): ExactFn {
  const dec = exactAlgebra(precision);
  const numeric = (name: string, args: Dec[], v: ExactVars) => dec.call(name, args.map((d) => () => d))(v);
  return casExactOf(build(casAlgebra(numeric, precision)), build(dec), precision);
}

/** Parse an expression once into whatever `A` builds. Throws an Error that names the problem. */
function parseWith<T>(text: string, A: Algebra<T>): { value: T; usesX: boolean; usesT: boolean; free: string[] } {
  let usesX = false, usesT = false;
  const free: string[] = [];
  const toks = tokenize(text);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => toks[p].k === 'op' && (toks[p] as { v: string }).v === v;
  const describeTok = (t: Tok) => (t.k === 'end' ? ' but the equation ended' : ` but found “${t.v}”`);
  const expectOp = (v: string) => {
    if (!isOp(v)) throw new Error(`Expected “${v}”${describeTok(peek())}.`);
    p++;
  };
  const startsOperand = () => {
    const t = peek();
    return t.k === 'num' || t.k === 'id' || (t.k === 'op' && t.v === '(');
  };

  const parseSum = (): T => {
    let l = parseTerm();
    while (isOp('+') || isOp('-')) {
      const plus = isOp('+');
      p++;
      const a = l, b = parseTerm();
      l = plus ? A.add(a, b) : A.sub(a, b);
    }
    return l;
  };
  // Terms: explicit * / %, and the one retained shorthand: a number directly before a name, function or bracket (2x, 3sin(x)).
  // Names that merely touch (a b, x(x+1), (x+1)(x-1)) are never a product: the multiplication has to be written.
  const textOf = (t: Tok) => (t.k === 'end' ? '' : t.k === 'num' ? t.s : t.v);
  const parseTerm = (): T => {
    let from = p;
    let l = parseUnary();
    for (;;) {
      const a = l;
      const lastWasNumber = p - from === 1 && toks[from].k === 'num';
      from = p;
      if (isOp('*')) { p++; from = p; l = A.mul(a, parseUnary()); }
      else if (isOp('/')) { p++; from = -9; l = A.div(a, parseUnary()); }
      else if (isOp('%')) { p++; from = -9; l = A.mod(a, parseUnary()); }
      else if (startsOperand()) {
        const next = peek();
        if (!lastWasNumber || next.k === 'num') throw new Error(missingMultiply(textOf(toks[p - 1]), textOf(next)));
        l = A.mul(a, parseUnary());
      }
      else return l;
    }
  };
  const parseUnary = (): T => {
    if (isOp('-')) { p++; return A.neg(parseUnary()); }
    if (isOp('+')) { p++; return parseUnary(); }
    return parsePow();
  };
  const parsePow = (): T => {
    const base = parsePrimary();
    if (isOp('^')) {
      p++;
      const ex = parseUnary(); // right-associative, and allows 2^-x
      return A.pow(base, ex);
    }
    return base;
  };
  const parsePrimary = (): T => {
    const t = peek();
    if (t.k === 'num') { p++; return A.num(t.s, t.v); }
    if (t.k === 'op' && t.v === '(') {
      p++;
      const e = parseSum();
      expectOp(')');
      return e;
    }
    if (t.k === 'id') {
      p++;
      const name = ALIASES[t.v] ?? t.v;
      const lname = name.toLowerCase();
      if (isOp('(') && FUNCS[lname]) {
        p++;
        const args: T[] = [];
        if (!isOp(')')) {
          args.push(parseSum());
          while (isOp(',')) { p++; args.push(parseSum()); }
        }
        expectOp(')');
        const [, lo, hi] = FUNCS[lname];
        if (args.length < lo || args.length > hi) {
          const want = lo === hi ? String(lo) : hi > 50 ? `${lo} or more` : `${lo}–${hi}`;
          throw new Error(`${lname}() takes ${want} argument${hi === 1 ? '' : 's'}, got ${args.length}.`);
        }
        return A.call(lname, args);
      }
      if (isOp('(')) throw new Error(notAFunction(t.v, FUNCTION_NAMES.join(', ')));
      if (name === 'x') { usesX = true; return A.x(); }
      if (name === 't') { usesT = true; return A.t(); }
      if (name in CONSTS) return A.konst(name);
      if (FUNCS[lname]) throw new Error(`“${name}” is a function: write ${name}(…).`);
      // Any other well-formed name is a variable of the user's: it stays symbolic until it has a value.
      if (!free.includes(t.v)) free.push(t.v);
      return A.v(t.v);
    }
    throw new Error(t.k === 'end' ? 'The equation ends too early.' : `Unexpected “${t.v}”.`);
  };

  const value = parseSum();
  const rest = peek();
  if (rest.k !== 'end') throw new Error(`Unexpected “${rest.v}”.`);
  return { value, usesX, usesT, free };
}

export function compileExpr(source: string): Compiled {
  const text = stripLhs(source);
  if (text === '') return { ok: false, error: 'The equation is empty.' };
  try {
    const { value: fn, usesX, usesT, free } = parseWith(text, doubles);
    // The same expression again, worked out on exact decimals for the y(x) output (the parse cannot fail now: it just succeeded).
    return { ok: true, fn, usesX, usesT, free, text, exact: exactViaCas((A) => parseWith(text, A).value) };
  } catch (err) {
    // The text reader is the narrower one: when it cannot read what the structure reader can (5!, θ, a bracketed list …), the structure decides.
    const read = fromPlain(text);
    if (!read.error) {
      const info = analyseRow(read.row);
      if (info.kind === 'curve') return info.compiled;
      if (info.kind === 'error') return { ok: false, error: info.error };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ---- equation data ---------------------------------------------------------------------------------------------

/** The value an Equation node emits. Plain JSON-compatible data, so it can be stored, shared and inspected. */
export interface EquationData {
  kind: 'equation' | 'nes';
  /** One expression per curve, exactly as typed (a leading "y =" is allowed). */
  exprs: string[];
  /** The same expressions as canonical NES structure (the source of truth; `exprs` is derived from it). Absent on equations made before NES. */
  nes?: Row[];
  xMin: number;
  xMax: number;
  /** Fixed y range, used when yAuto is false. */
  yMin: number;
  yMax: number;
  yAuto: boolean;
  samples: number;
  /** Simulation time in seconds, for equations that use t. */
  t: number;
  /** The values the equation's other variables were given (setting pins), by name, for the plot. A name that is not here is an unresolved symbol. */
  env?: Record<string, number>;
}

export function isEquation(v: unknown): v is EquationData {
  return !!v && typeof v === 'object' && ['equation', 'nes'].includes(String((v as { kind?: unknown }).kind)) && Array.isArray((v as { exprs?: unknown }).exprs);
}

export interface Curve {
  expr: string;
  /** y at each sample; null where the function is undefined (gaps in the line). */
  ys: (number | null)[];
}
/** The visible part of the plane. */
export interface Win { xMin: number; xMax: number; yMin: number; yMax: number }

/**
 * Rendered geometry of the graph modes beyond y = f(x): numbers only (the mathematics stays NES, in the node). Coordinates are flat
 * [x0, y0, x1, y1, …] arrays in graph units, so a layer is cheap to keep and to draw.
 *   lines   runs of connected points; a gap between runs is never bridged (a branch, a discontinuity, an undefined region)
 *   points  discrete points (a sequence, the samples of a solution); `stems` drops a line to the axis, `connect` joins them
 *   fill    axis-aligned rectangles that tile the solution region of an inequality
 */
export type Layer =
  | { kind: 'lines'; label: string; runs: number[][]; dashed?: boolean; closed?: boolean[]; color?: number }
  | { kind: 'points'; label: string; pts: number[]; stems?: boolean; connect?: boolean; color?: number }
  | { kind: 'fill'; label: string; rects: number[]; color?: number };

export interface Plot {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  curves: Curve[];
  t: number;
  usesT: boolean;
  /** Geometry of the non-function graph modes. Drawn after `curves`. */
  layers?: Layer[];
  /** The mode that made this plot (absent for y = f(x) from an Equation). */
  mode?: string;
  /** Equal scale on both axes: a circle is round. The window is fitted to the shape of the drawing area. */
  equal?: boolean;
  /** Redo the same graph for another window (pan, zoom, a different drawing area). Pure and bounded; absent for plots that carry no maths of their own. */
  resample?: (w: Win) => Plot | null;
  /** Plain notes about what was drawn (numerical solver, undefined regions…), shown with the legend. */
  notes?: string[];
}

/** Sample every curve and choose a y range. Returns an error message instead when anything cannot be plotted. */
export function samplePlot(eq: EquationData): { ok: true; plot: Plot } | { ok: false; error: string } {
  if (!(eq.xMax > eq.xMin)) return { ok: false, error: 'x max must be greater than x min.' };
  if (!eq.exprs.length) return { ok: false, error: 'The equation is empty.' };
  const n = Math.max(2, Math.min(4000, Math.round(eq.samples) || 200));
  const curves: Curve[] = [];
  let usesT = false;
  for (let ei = 0; ei < eq.exprs.length; ei++) {
    const expr = eq.exprs[ei];
    // The structure, when there is one, is the truth: it is read as structure, so the plot and the node's own check agree.
    const row = eq.nes && eq.nes.length === eq.exprs.length ? eq.nes[ei] : undefined;
    let c: Compiled;
    if (row && row.length) {
      const info = analyseRow(row);
      if (info.kind === 'object') return { ok: false, error: 'A matrix, vector or bar is data to read, not a curve to draw. Send it to a Display.' };
      if (info.kind === 'display') return { ok: false, error: info.note };
      c = info.kind === 'curve' ? info.compiled : { ok: false, error: info.kind === 'error' ? info.error : 'The equation is empty.' };
    } else c = compileExpr(expr);
    if (!c.ok) return { ok: false, error: `“${expr}”: ${c.error}` };
    // An unresolved symbol is not a mistake, but there is nothing to draw until it has a value.
    const open = c.free.filter((n) => !(eq.env && Number.isFinite(eq.env[n])));
    if (open.length) return { ok: false, error: `“${expr}”: ${unresolvedName(open)}` };
    usesT ||= c.usesT;
    const ys: (number | null)[] = [];
    for (let i = 0; i < n; i++) {
      const y = c.fn({ x: eq.xMin + ((eq.xMax - eq.xMin) * i) / (n - 1), t: eq.t, env: eq.env });
      ys.push(Number.isFinite(y) ? y : null);
    }
    curves.push({ expr, ys });
  }
  let yMin = eq.yMin, yMax = eq.yMax;
  if (eq.yAuto || !(yMax > yMin)) {
    const all: number[] = [];
    for (const c of curves) for (const y of c.ys) if (y !== null) all.push(y);
    if (!all.length) { yMin = -1; yMax = 1; }
    else {
      all.sort((a, b) => a - b);
      const q = (f: number) => all[Math.min(all.length - 1, Math.max(0, Math.round(f * (all.length - 1))))];
      const lo = all[0], hi = all[all.length - 1];
      // Robust against asymptotes (tan, 1/x): the extreme 2 % tails only count when they are of a similar magnitude.
      const p2 = q(0.02), p98 = q(0.98), span = Math.max(p98 - p2, 1e-9);
      yMin = Math.max(lo, p2 - span);
      yMax = Math.min(hi, p98 + span);
      if (yMax - yMin < 1e-9) { yMin -= 0.5; yMax += 0.5; }
      const pad = (yMax - yMin) * 0.06;
      yMin -= pad;
      yMax += pad;
    }
  }
  return { ok: true, plot: { xMin: eq.xMin, xMax: eq.xMax, yMin, yMax, curves, t: eq.t, usesT } };
}

/** "Nice" tick positions (1/2/5 × 10ⁿ) inside [lo, hi]. */
export function niceTicks(lo: number, hi: number, target = 5): number[] {
  const span = hi - lo;
  if (!(span > 0) || !Number.isFinite(span)) return [];
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return out;
}

// ---- NES rows ---------------------------------------------------------------------------------------------------------
// An Equation is edited as NES structure, so it is read as structure: `compileRow` walks the row itself (fractions, powers, roots,
// brackets, factorials, Greek names …) and builds the same two closures as the text reader: one in doubles for the plot, one on
// exact decimals for every value other modules calculate with. Nothing is turned into text and read back, so a construct the text
// reader could not tokenise (a “:”, a “!”, a Greek letter) is never mistaken for a mistake in the expression.
//
// `analyseRow` is the ONE place that decides what a row is: nothing, a curve, data to show (matrix, vector, bars, cases), a
// construct that is drawn but not worked out, or a real mistake. The node, the inspector's message, the graphs and the Quantities
// amount all read its answer, so they can never disagree about whether an expression is wrong.

export class RowError extends Error {}
const REL_OPS = new Set(['=', '≠', '<', '>', '≤', '≥', '≈']);
const ROW_ALIAS: Record<string, string> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', arctan2: 'atan2', gamma: 'fact' };
const latin = (v: string) => GREEK_TO_NAME[v] ?? v;
const nameOf = (row: Row): string | null => {
  let s = '';
  for (const n of row) { if (n.t === 'num' || n.t === 'id') s += latin(n.v ?? ''); else return null; }
  return s;
};
const KIND_NAMES: Record<string, string> = { big: 'summation, product or integral', lim: 'limit', deriv: 'derivative', matrix: 'matrix', cases: 'piecewise definition', over: 'bar or vector arrow' };

interface RowState { usesX: boolean; usesT: boolean; vars: boolean; free: string[] }

function buildRow<T>(row: Row, A: Algebra<T>, st: RowState, top = false): T {
  // “y = …” and “f(x) = …” on the left are only a label; any other relation is an equation, not an expression to evaluate.
  const rel = row.findIndex((n) => n.t === 'op' && REL_OPS.has(n.v ?? ''));
  if (rel >= 0) {
    const lhs = row.slice(0, rel);
    const label = nameOf(lhs);
    const fx = lhs.length === 2 && lhs[0].t === 'id' && lhs[1].t === 'group';
    if (top && row[rel].v === '=' && (label?.toLowerCase() === 'y' || fx)) return buildRow(row.slice(rel + 1), A, st, false);
    throw new RowError('This is an equation or inequality, not an expression to evaluate.');
  }
  if (row.length === 0) throw new RowError('The equation is empty.');
  let p = 0;
  const peekOp = () => (row[p]?.t === 'op' ? row[p].v : undefined);
  const startsOperand = () => p < row.length && row[p].t !== 'op';
  const slotOf = (n: Node, k: string, what: string): Row => {
    const r = n.s?.[k] ?? [];
    if (!r.length) throw new RowError(`The ${what} has an empty box.`);
    return r;
  };
  const sum = (): T => {
    let l = term();
    for (;;) {
      const v = peekOp();
      if (v === '+') { p++; const a = l; l = A.add(a, term()); }
      else if (v === '−' || v === '-') { p++; const a = l; l = A.sub(a, term()); }
      else return l;
    }
  };
  const shown = (n: Node | undefined): string => (n ? (n.t === 'op' ? n.v ?? '' : n.v ?? n.t) : '');
  const term = (): T => {
    let from = p;
    let l = unary();
    for (;;) {
      const v = peekOp();
      const a = l;
      const lastWasNumber = p - from === 1 && row[from].t === 'num';
      const prev = row[p - 1];
      from = p;
      if (v === '×' || v === '·' || v === '*') { p++; from = p; l = A.mul(a, unary()); }
      else if (v === '÷' || v === '/') { p++; from = -9; l = A.div(a, unary()); }
      else if (v === '%') { p++; from = -9; l = A.mod(a, unary()); }
      else if (startsOperand()) {
        // only a number may stand directly in front of a name, function or bracket (2x, 3sin(x)); nothing else is a product
        if (!lastWasNumber || row[p].t === 'num') throw new RowError(missingMultiply(shown(prev), shown(row[p])));
        l = A.mul(a, unary());
      }
      else return l;
    }
  };
  const unary = (): T => {
    const v = peekOp();
    if (v === '−' || v === '-') { p++; return A.neg(unary()); }
    if (v === '+') { p++; return unary(); }
    if (v === '±') throw new RowError('± gives two values, so it is not evaluated.');
    return postfix();
  };
  const postfix = (): T => {
    let a = atom();
    while (peekOp() === '!') { p++; a = A.call('fact', [a]); }
    return a;
  };
  const argsOf = (inner: Row): T[] => {
    const parts: Row[] = [[]];
    for (const n of inner) { if (n.t === 'op' && n.v === ',') parts.push([]); else parts[parts.length - 1].push(n); }
    if (parts.length === 1 && parts[0].length === 0) return [];
    return parts.map((r) => buildRow(r, A, st));
  };
  const name = (raw: string): T => {
    const lname = raw.toLowerCase();
    if (raw === 'x' || raw === 't') {
      if (!st.vars) throw new RowError(`Unknown name “${raw}”. Here you can use numbers, constants (${CONSTANT_NAMES.join(', ')}) and functions.`);
      if (raw === 'x') { st.usesX = true; return A.x(); }
      st.usesT = true; return A.t();
    }
    if (raw in CONSTS) return A.konst(raw);
    if (funcInfo(lname)) throw new RowError(`“${raw}” is a function: write ${raw}(…).`);
    // A plain number context (a Quantities amount) has no variables at all; everywhere else any other name is the user's variable.
    if (!st.vars) throw new RowError(`Unknown name “${raw}”. Here you can use numbers, constants (${CONSTANT_NAMES.join(', ')}) and functions.`);
    if (!st.free.includes(raw)) st.free.push(raw);
    return A.v(raw);
  };
  const atom = (): T => {
    const n = row[p];
    if (!n) throw new RowError('The equation ends too early.');
    if (n.t === 'op') throw new RowError(`Unexpected “${n.v}”.`);
    p++;
    switch (n.t) {
      case 'num': {
        const r = parseDec(n.v ?? '');
        if (!r.ok) throw new RowError(`“${n.v}” is not a number.`);
        return A.num(n.v ?? '', Number(n.v));
      }
      case 'id': {
        // letters that touch are ONE name (ax, velocity, x1): the editor stores them a node at a time
        const len = Math.max(1, nameRunLength(row, p - 1));
        const raw = row.slice(p - 1, p - 1 + len).map((m) => latin(m.v ?? '')).join('');
        p += len - 1;
        // a name followed by a bracket is a call: only a registered function can be called
        if (row[p]?.t === 'group' && (row[p].a?.o ?? '(') === '(' && !n.a?.ref && !funcInfo(raw.toLowerCase())) throw new RowError(notAFunction(raw, FUNCTION_NAMES.join(', ')));
        return name(raw);
      }
      case 'unit': throw new RowError(`“${n.v}” is a unit. A unit says what an amount is measured in, so it is not calculated with here: use a Quantities module or the Unit Converter.`);
      case 'const': {
        const c = CONST_NAMES[n.v ?? ''] ?? n.v ?? '';
        if (c === 'inf') throw new RowError('∞ is not a number, so it cannot be calculated with.');
        return name(c);
      }
      case 'fn': {
        const raw = n.v ?? '';
        let fname = ROW_ALIAS[raw] ?? raw;
        let args: T[];
        if (row[p]?.t === 'group') { args = argsOf(row[p].s?.x ?? []); p++; } else args = [unary()];
        const one = (): T => { if (args.length !== 1) throw new RowError(`${fname}() takes 1 argument, got ${args.length}.`); return args[0]; };
        if (fname === 'sec') return A.div(A.num('1', 1), A.call('cos', [one()]));
        if (fname === 'csc') return A.div(A.num('1', 1), A.call('sin', [one()]));
        if (fname === 'cot') { const a = one(); return A.div(A.call('cos', [a]), A.call('sin', [a])); }
        if (fname === 'log' && args.length === 2) return A.div(A.call('ln', [args[1]]), A.call('ln', [args[0]]));
        if (fname === 'cbrt' && args.length !== 1) throw new RowError(`cbrt() takes 1 argument, got ${args.length}.`);
        const info = funcInfo(fname);
        if (!info) throw new RowError(`The function ${fname}() is not available here.`);
        fname = fname.toLowerCase();
        const [, lo, hi] = info;
        if (args.length < lo || args.length > hi) {
          const want = lo === hi ? String(lo) : hi > 50 ? `${lo} or more` : `${lo}–${hi}`;
          throw new RowError(`${fname}() takes ${want} argument${hi === 1 ? '' : 's'}, got ${args.length}.`);
        }
        return A.call(fname, args);
      }
      case 'frac': return A.div(buildRow(slotOf(n, 'n', 'fraction'), A, st), buildRow(slotOf(n, 'd', 'fraction'), A, st));
      case 'pow': return A.pow(buildRow(slotOf(n, 'b', 'power'), A, st), buildRow(slotOf(n, 'e', 'power'), A, st));
      case 'sub': {
        const b = nameOf(n.s?.b ?? []), i = nameOf(n.s?.i ?? []);
        if (!b || !i) throw new RowError('A subscript is only evaluated when it names a variable, like x₁.');
        return name(`${b}_${i}`);
      }
      case 'root': {
        const x = buildRow(slotOf(n, 'x', 'root'), A, st);
        if (!n.s?.n) return A.call('sqrt', [x]);
        const k = buildRow(slotOf(n, 'n', 'root'), A, st);
        const kt = nameOf(n.s.n);
        if (kt === '2') return A.call('sqrt', [x]);
        if (kt === '3') return A.call('cbrt', [x]);
        return A.pow(x, A.div(A.num('1', 1), k));
      }
      case 'group': {
        const inner = n.s?.x ?? [];
        const open = String(n.a?.o ?? '(');
        if (!inner.length) throw new RowError('The brackets are empty.');
        if (open === '|' || open === '‖') return A.call('abs', [buildRow(inner, A, st)]);
        const parts = argsOf(inner);
        if (parts.length !== 1) throw new RowError('A list in brackets is not a single value.');
        return parts[0];
      }
      default:
        throw new RowError(`The ${KIND_NAMES[n.t] ?? n.t} is drawn here, but it is not worked out by this evaluator.`);
    }
  };
  const value = sum();
  if (p < row.length) { const n = row[p]; throw new RowError(`Unexpected “${n.t === 'op' ? n.v : n.v ?? n.t}”.`); }
  return value;
}

/** Compile one NES row. `vars: false` is for a plain number (a Quantities amount): x and t are then names nobody defined. */
export function compileRow(row: Row, o: { vars?: boolean; precision?: number } = {}): Compiled {
  const st = (): RowState => ({ usesX: false, usesT: false, vars: o.vars !== false, free: [] });
  try {
    const a = st();
    const fn = buildRow(row, doubles, a, true);
    const exact = exactViaCas((A) => buildRow(row, A, st(), true), o.precision);
    return { ok: true, fn, exact, usesX: a.usesX, usesT: a.usesT, free: a.free, text: rowToPlain(row) };
  } catch (err) {
    if (err instanceof RowError) return { ok: false, error: err.message };
    if (err instanceof DecError) return { ok: false, error: err.message };
    throw err;
  }
}

export type RowInfo =
  | { kind: 'empty' }
  | { kind: 'curve'; compiled: Extract<Compiled, { ok: true }> }
  | { kind: 'object' }
  | { kind: 'display'; note: string }
  | { kind: 'error'; error: string };

const isAtomRow = (row: Row) => row.every((n) => !n.s || Object.keys(n.s).length === 0);
const CALC_ONLY = new Set(['big', 'lim', 'deriv']);
const OBJECT_KINDS = new Set(['matrix', 'over', 'cases']);

/** What a row is. Matrices, vectors, bars and cases are data to show (never an error); summations, limits and derivatives are drawn but not worked out here. */
export function analyseRow(row: Row, o: { vars?: boolean; precision?: number } = {}): RowInfo {
  if (!row.length) return { kind: 'empty' };
  let object = false, display: string | undefined, unknown: string | undefined, unitSym: string | undefined;
  const visit = (r: Row) => {
    for (const n of r) {
      if (n.t === 'unit') unitSym ??= n.v ?? '';
      else if (OBJECT_KINDS.has(n.t)) object = true;
      else if (CALC_ONLY.has(n.t)) display ??= KIND_NAMES[n.t];
      else if (!['num', 'id', 'const', 'op', 'fn', 'frac', 'pow', 'sub', 'root', 'group'].includes(n.t)) unknown ??= n.t;
      if (n.s) for (const k of Object.keys(n.s)) visit(n.s[k]);
    }
  };
  visit(row);
  if (object) return { kind: 'object' };
  // A unit is its own kind of symbol: a quantity (5 m, 2 h 40 min) is drawn as it is, and is read by the Quantities modules and the Unit Converter, not by an equation.
  if (unitSym !== undefined) return { kind: 'display', note: `“${unitSym}” is a unit. Units are shown as they are and are read by the Quantities modules and the Unit Converter; an equation does not calculate with them.` };
  if (display) return { kind: 'display', note: `The ${display} is drawn, but this node does not work it out. Use a Calculus Engine for that.` };
  if (unknown) return { kind: 'display', note: `This build can draw “${unknown}” but does not know how to work it out.` };
  // Text that could not be read as structure is kept as a flat run of atoms: say what is wrong with the text, in the text reader's words.
  if (isAtomRow(row)) {
    const text = row.map((n) => n.v ?? '').join('');
    if (fromPlain(text).error) { const c = compileExpr(text); if (!c.ok) return { kind: 'error', error: c.error }; }
  }
  const c = compileRow(row, o);
  return c.ok ? { kind: 'curve', compiled: c } : { kind: 'error', error: c.error };
}
