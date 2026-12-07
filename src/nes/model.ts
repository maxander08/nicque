// NES — the Nicque Equation System. The canonical, typed, recursive expression model.
//
// An expression is a Row: an ordered list of nodes. A node is either an atom (it has a text `v`) or a construct that owns named
// child rows (`s`, its “slots”), for example a fraction (slots n and d) or a summation (lo, hi, x). Everything that the editor,
// the typesetter, the serialisers and the evaluators do is driven by this one structure; text is only ever *derived* from it.
//
// Representation support, rendering support and computational support are three separate things (see CONSTRUCTS): a construct
// that is unknown to this build is preserved verbatim (t, v, s, a) and drawn as a labelled box, but never evaluated.

export type Row = Node[];
export interface Node {
  /** The kind of node: 'num' | 'id' | 'const' | 'op' | 'fn' | 'frac' | 'pow' | 'sub' | 'root' | 'over' | 'group' | 'big' | 'lim' | 'deriv' | 'matrix' | 'cases' …or anything unknown. */
  t: string;
  /** Text of an atom: the digits of a number, the name of an identifier, the symbol of an operator. */
  v?: string;
  /** Slots: named child rows. */
  s?: Record<string, Row>;
  /** Attributes (delimiters, matrix size, …). */
  a?: Record<string, string | number>;
}

/** Bold is structural: a node whose attribute `b` is 1 is set bold together with everything inside it (the typesetter inherits it down the tree).
 *  It is presentation only: it never changes the text form or the value of an expression. */
export const isBoldNode = (n: Node | undefined): boolean => !!n?.a?.b;
export const setBold = (n: Node, on: boolean): Node => {
  if (on) return { ...n, a: { ...n.a, b: 1 } };
  if (!n.a || !('b' in n.a)) return n;
  const { b: _b, ...rest } = n.a; void _b;
  return { ...n, a: Object.keys(rest).length ? rest : undefined };
};
/** A whole row set bold (or regular again). */
export const boldRow = (row: Row, on = true): Row => row.map((n) => setBold(n, on));

/** The version of the stored form. Bump it when the shape of a node changes, and add a migration to `readDoc`. */
export const NES_VERSION = 1;
export interface Doc { nes: typeof NES_VERSION; row: Row }

// ---- builders ---------------------------------------------------------------------------------------------------------
export const num = (v: string): Node => ({ t: 'num', v });
export const id = (v: string): Node => ({ t: 'id', v });
export const cst = (v: string): Node => ({ t: 'const', v });
/** A unit symbol (m, kg, min, °C …): a class of its own next to numbers, variables and constants. It is never a variable: it names what an amount is measured in. */
export const unit = (v: string): Node => ({ t: 'unit', v });
/** A reference to a variable: an identifier the user chose to resolve as the variable of that name (the attribute `ref`). A plain `id` of the same
 *  name is an ordinary symbol, however many variables share its name. It reads as its name in text, and its value is filled in while the program runs. */
export const refId = (name: string): Node => ({ t: 'id', v: name, a: { ref: 1 } });
export const isRefNode = (n: Node | undefined): boolean => !!n && n.t === 'id' && !!n.a?.ref;
/** The names of the variables an expression references, in order, without repeats (nodes inside fractions, powers and the like included). */
export function refsInRows(rows: Row[]): string[] {
  const out: string[] = [];
  const walk = (row: Row) => { for (const n of row) { if (isRefNode(n) && n.v && !out.includes(n.v)) out.push(n.v); if (n.s) for (const k of Object.keys(n.s)) walk(n.s[k]); } };
  rows.forEach(walk);
  return out;
}
export const op = (v: string): Node => ({ t: 'op', v });
export const fn = (v: string): Node => ({ t: 'fn', v });
export const group = (x: Row, o = '(', c = ')'): Node => ({ t: 'group', a: { o, c }, s: { x } });
export const frac = (n: Row, d: Row): Node => ({ t: 'frac', s: { n, d } });
export const pow = (b: Row, e: Row): Node => ({ t: 'pow', s: { b, e } });
export const sub = (b: Row, i: Row): Node => ({ t: 'sub', s: { b, i } });
export const over = (kind: 'bar' | 'vec', x: Row = []): Node => ({ t: 'over', v: kind, s: { x } });
export const root = (x: Row, n?: Row): Node => ({ t: 'root', s: n ? { n, x } : { x } });
export type BigKind = 'sum' | 'prod' | 'int' | 'iint' | 'iiint' | 'oint';
export const big = (kind: BigKind, x: Row = [], lo: Row = [], hi: Row = []): Node => (
  kind === 'sum' || kind === 'prod' ? { t: 'big', v: kind, s: { lo, hi, x } } : { t: 'big', v: kind, s: { lo, hi, x, v: [id('x')] } }
);
export const lim = (v: Row, to: Row, x: Row = []): Node => ({ t: 'lim', s: { v, to, x } });
export const deriv = (kind: 'd' | '∂', f: Row = [], x: Row = [id('x')], k: Row = []): Node => ({ t: 'deriv', v: kind, s: { k, f, x } });
export function matrix(rows: number, cols: number, cells?: Row[], d = '['): Node {
  const s: Record<string, Row> = {};
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s[`${r},${c}`] = cells?.[r * cols + c] ?? [];
  return { t: 'matrix', a: { r: rows, c: cols, d }, s };
}
export function cases(n: number): Node {
  const s: Record<string, Row> = {};
  for (let i = 0; i < n; i++) { s[`v${i}`] = []; s[`c${i}`] = []; }
  return { t: 'cases', a: { n }, s };
}

// ---- the construct registry (the extension mechanism) ------------------------------------------------------------------
export interface Construct {
  id: string;
  /** Semantic category, for the keyboard and the documentation. */
  category: 'atom' | 'unit' | 'algebra' | 'function' | 'calculus' | 'linear' | 'logic' | 'other';
  /** Slots in cursor order. */
  slots(n: Node): string[];
  /** Which slot is above/below which (arrow keys). Undefined = no vertical neighbour. */
  vertical?(n: Node, slot: string, dir: -1 | 1): string | undefined;
  /** Slots that must be filled for the construct to be valid. */
  required?: string[];
  /** Spoken description, for accessibility. */
  describe(n: Node): string;
  /** What this build can do with it: it is always represented; rendering and computing are separate flags. */
  support: { render: boolean; symbolic: boolean; numeric: boolean; graph: boolean };
}

const fixed = (...k: string[]) => () => k;
/** Vertical neighbour for a two-slot construct: `top` is above `bottom`. */
const vert = (top: string, bottom: string) => (_n: Node, slot: string, dir: -1 | 1) => (dir < 0 ? (slot === bottom ? top : undefined) : slot === top ? bottom : undefined);
const ALL = { render: true, symbolic: true, numeric: true, graph: true };
const RENDER_ONLY = { render: true, symbolic: false, numeric: false, graph: false };

export const CONSTRUCTS = new Map<string, Construct>();
/** Registers (or replaces) a construct. Adding one never requires touching the editor: it only reads `slots`. */
export function registerConstruct(c: Construct): void { CONSTRUCTS.set(c.id, c); }

const ordered = (order: string[]) => (n: Node) => order.filter((k) => n.s && k in n.s).concat(Object.keys(n.s ?? {}).filter((k) => !order.includes(k)));
const grid = (n: Node) => Object.keys(n.s ?? {});
const BASE: Construct[] = [
  { id: 'num', category: 'atom', slots: fixed(), describe: (n) => `number ${n.v}`, support: ALL },
  { id: 'id', category: 'atom', slots: fixed(), describe: (n) => `variable ${n.v}`, support: ALL },
  { id: 'const', category: 'atom', slots: fixed(), describe: (n) => `constant ${n.v}`, support: ALL },
  { id: 'unit', category: 'unit', slots: fixed(), describe: (n) => `unit ${n.v}`, support: { render: true, symbolic: false, numeric: false, graph: false } },
  { id: 'op', category: 'atom', slots: fixed(), describe: (n) => `operator ${n.v}`, support: ALL },
  { id: 'fn', category: 'function', slots: fixed(), describe: (n) => `function ${n.v}`, support: ALL },
  { id: 'frac', category: 'algebra', slots: fixed('n', 'd'), vertical: vert('n', 'd'), required: ['n', 'd'], describe: () => 'fraction', support: ALL },
  { id: 'pow', category: 'algebra', slots: fixed('b', 'e'), vertical: vert('e', 'b'), required: ['b', 'e'], describe: () => 'power', support: ALL },
  { id: 'sub', category: 'algebra', slots: fixed('b', 'i'), vertical: vert('b', 'i'), required: ['b', 'i'], describe: () => 'subscript', support: ALL },
  { id: 'root', category: 'algebra', slots: ordered(['n', 'x']), required: ['x'], describe: (n) => (n.s?.n ? 'root' : 'square root'), support: ALL },
  { id: 'over', category: 'algebra', slots: fixed('x'), required: ['x'], describe: (n) => (n.v === 'vec' ? 'vector arrow' : 'overbar'), support: RENDER_ONLY },
  { id: 'group', category: 'algebra', slots: fixed('x'), describe: (n) => `group ${n.a?.o ?? '('}${n.a?.c ?? ')'}`, support: ALL },
  { id: 'big', category: 'calculus', slots: ordered(['lo', 'hi', 'x', 'v']), vertical: vert('hi', 'lo'), required: ['x'], describe: (n) => String(n.v), support: RENDER_ONLY },
  { id: 'lim', category: 'calculus', slots: fixed('v', 'to', 'x'), required: ['v', 'to', 'x'], describe: () => 'limit', support: RENDER_ONLY },
  { id: 'deriv', category: 'calculus', slots: ordered(['f', 'x', 'k']), required: ['f', 'x'], describe: (n) => (n.v === '∂' ? 'partial derivative' : 'derivative'), support: ALL },
  { id: 'matrix', category: 'linear', slots: grid, describe: (n) => `matrix ${n.a?.r} by ${n.a?.c}`, support: RENDER_ONLY },
  { id: 'cases', category: 'logic', slots: grid, describe: () => 'piecewise definition', support: RENDER_ONLY },
];
BASE.forEach(registerConstruct);

/** True for a unit symbol, or a power of one (m²). Rows saved before units were a class of their own marked them with the attribute `u`. */
export const isUnitNode = (n: Node | undefined): boolean => !!n && (n.t === 'unit' || !!n.a?.u);

/** Rows saved before units were a class of their own wrote a unit as a styled identifier (`id` with the attribute `u`): read them as units. */
export function migrateUnits(row: Row): Row {
  let hits = 0;
  const fix = (r: Row): Row => r.map((n) => {
    let m = n;
    if (n.t === 'id' && n.a?.u) { hits++; m = { t: 'unit', v: n.v }; }
    if (m.s) {
      const s: Record<string, Row> = {};
      for (const k of Object.keys(m.s)) s[k] = fix(m.s[k]);
      m = { ...m, s };
    }
    return m;
  });
  const next = fix(row);
  return hits ? next : row;
}

/** Slots of a node in cursor order. Unknown constructs expose whatever slots they carry, so they stay editable and survive a round trip. */
export function slotsOf(n: Node): string[] {
  const c = CONSTRUCTS.get(n.t);
  return c ? c.slots(n).filter((k) => !!n.s && k in n.s) : Object.keys(n.s ?? {});
}
export const isKnown = (n: Node) => CONSTRUCTS.has(n.t);
export const isAtom = (n: Node) => !n.s || Object.keys(n.s).length === 0;

/** Visits every node (depth first). */
export function walk(row: Row, f: (n: Node, depth: number) => void, depth = 0): void {
  for (const n of row) { f(n, depth); if (n.s) for (const k of Object.keys(n.s)) walk(n.s[k], f, depth + 1); }
}
export const sizeOf = (row: Row): number => { let c = 0; walk(row, () => c++); return c; };
export const depthOf = (row: Row): number => { let m = 0; walk(row, (_n, d) => { if (d > m) m = d; }); return m + 1; };
/** True when every slot of the node is empty. */
export const isBlank = (n: Node) => !!n.s && Object.values(n.s).every((r) => r.length === 0);
/** The constructs of the row that this build can't draw or compute: kept, never dropped. */
export function unknownKinds(row: Row): string[] { const k = new Set<string>(); walk(row, (n) => { if (!isKnown(n)) k.add(n.t); }); return [...k]; }

// ---- validation ---------------------------------------------------------------------------------------------------------
export interface Issue { path: string; message: string }
/** Structural validation: required slots filled, matrix sizes consistent, no unknown constructs. */
export function validate(row: Row, path = ''): Issue[] {
  const out: Issue[] = [];
  row.forEach((n, i) => {
    const here = `${path}/${i}:${n?.t}`;
    if (!n || typeof n.t !== 'string') { out.push({ path: here, message: 'malformed node' }); return; }
    const c = CONSTRUCTS.get(n.t);
    if (!c) out.push({ path: here, message: `unknown construct “${n.t}”: kept, but it can't be drawn or evaluated` });
    else for (const k of c.required ?? []) {
      if (!n.s || !(k in n.s)) out.push({ path: here, message: `missing slot ${k}` });
      else if (n.s[k].length === 0) out.push({ path: `${here}.${k}`, message: 'empty' });
    }
    if (n.t === 'matrix') {
      const r = Number(n.a?.r), cc = Number(n.a?.c);
      if (!(r >= 1 && cc >= 1) || Object.keys(n.s ?? {}).length !== r * cc) out.push({ path: here, message: 'matrix size does not match its cells' });
    }
    if (n.s) for (const k of Object.keys(n.s)) out.push(...validate(n.s[k], `${here}.${k}`));
  });
  return out;
}

// ---- storage ------------------------------------------------------------------------------------------------------------
const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).t === 'string';
function cleanRow(v: unknown, depth: number): Row | null {
  if (!Array.isArray(v) || depth > 400) return null;
  const out: Row = [];
  for (const raw of v) {
    if (!isNode(raw)) return null;
    const n: Node = { t: raw.t };
    if (typeof raw.v === 'string') n.v = raw.v;
    if (raw.a && typeof raw.a === 'object') { n.a = {}; for (const [k, x] of Object.entries(raw.a)) if (typeof x === 'string' || typeof x === 'number') n.a[k] = x; }
    if (raw.s && typeof raw.s === 'object') {
      n.s = {};
      for (const [k, r] of Object.entries(raw.s)) { const c = cleanRow(r, depth + 1); if (!c) return null; n.s[k] = c; }
    }
    out.push(n);
  }
  return out;
}
export const writeDoc = (row: Row): string => JSON.stringify({ nes: NES_VERSION, row } satisfies Doc);
/** Reads a stored expression. Returns null for anything malformed or from a future version (the caller then falls back to the plain text). */
export function readDoc(json: unknown): Row | null {
  if (typeof json !== 'string' || json === '') return null;
  try {
    const d = JSON.parse(json) as { nes?: unknown; row?: unknown };
    if (!d || typeof d !== 'object' || typeof d.nes !== 'number' || d.nes > NES_VERSION || d.nes < 1) return null;
    return cleanRow(d.row, 0);
  } catch { return null; }
}
export const rowsEqual = (a: Row, b: Row) => JSON.stringify(a) === JSON.stringify(b);

// ---- Greek, constants, functions ------------------------------------------------------------------------------------------
export const GREEK_NAMES: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο',
  rho: 'ρ', sigma: 'σ', upsilon: 'υ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};
export const GREEK_TO_NAME: Record<string, string> = Object.fromEntries(Object.entries(GREEK_NAMES).map(([k, v]) => [v, k]));
export const GREEK_LOWER = 'αβγδεζηθικλμνξορστυφχψω'.split('');
export const GREEK_UPPER = 'ΓΔΘΛΞΠΣΦΨΩ'.split('');
/** Named constants: display glyph → name used by the evaluators. */
export const CONST_NAMES: Record<string, string> = { 'π': 'pi', 'e': 'e', 'τ': 'tau', 'φ': 'phi', '∞': 'inf' };
export const FUNCTION_LIST = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'ln', 'log', 'exp', 'min', 'max', 'floor', 'ceil', 'sign'];
/** How the typesetter writes an inverse function. */
export const DISPLAY_FN: Record<string, string> = { asin: 'arcsin', acos: 'arccos', atan: 'arctan' };
