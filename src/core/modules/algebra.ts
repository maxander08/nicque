// The Algebra Engine (Engines section): exact symbolic algebra on NES expressions, from src/core/algebra.
//
// Settings follow the setting-pin rules of the other Engines: every setting is a parameter, so it has its own setting pin, and the
// settings an operation does not read are kept but hidden (no inspector row, no pin), exactly like the Calculus Engine's modes.
//
// Variables. The variables of the expression are *detected*, never listed by hand: the expression is read (NES → exact Expr) and every
// distinct symbolic variable that needs a value gets one setting pin of its own, `var.<name>` (see algebra/vars.ts), in order of appearance.
// The unknowns of the operation (the variable being solved for, the polynomial variable …) get none: they are never given a value.
// A pin's value is resolved with this precedence (algebra/resolve.ts): a signal on the setting pin, then the value typed in the inspector, then
// the Variables node (only for a name the user accepted as a variable reference). A variable with no value stays a symbol.
// When the expression changes the pins follow it: a variable that is still there keeps its value and its wire, a new one gets an empty pin, and
// the value of one that went away is kept hidden (no pin, not used) so typing the name back restores it.
import type { ModuleDef, ParamDef, Params } from '../types';
import { num, out, sel, txt } from './kit';
import { decodeRows } from '../../nes/store';
import { fromPlain } from '../../nes/convert';
import type { Row } from '../../nes/model';
import { isNesObject, nesObject } from '../nesobject';
import { parseDec, type Dec } from '../decimal';
import * as D from '../decmath';
import { tr } from '../../i18n';
import * as A from '../algebra';
import { ENGINE_W } from './engines';
import type { Category, Need, OpDef } from '../algebra';

/** The node: the Engines' width, and the height of the header, one statement and a note line (grown for its setting pins like every module). */
export const ALGEBRA_DIM = { w: ENGINE_W, h: 168 };
const ALG_CATS = A.CATEGORIES.map(([c]) => c);
export const algCat = (p: Params): Category => (ALG_CATS.includes(p.cat as Category) ? (p.cat as Category) : 'evaluate');
/** The operation in effect: the chosen one when it belongs to the chosen category, otherwise the category's first. */
export function algOp(p: Params): OpDef {
  const cat = algCat(p);
  const chosen = A.OP_BY_ID.get(String(p.op));
  return chosen && chosen.cat === cat ? chosen : A.opsOf(cat)[0]!;
}
/** The variable analysis of the expression a module is set to: the variables that need a value (one setting pin each) and the unknowns of the operation.
 *  Cached, since the pins are asked for whenever the module is drawn; the cache is keyed by everything the answer depends on. */
const analysisCache = new Map<string, A.VariableAnalysis>();
export function algAnalysis(p: Params): A.VariableAnalysis {
  const op = algOp(p);
  const dep = String(p.dep ?? 'y').trim() || 'y';
  const second = op.needs.includes('expr2');
  const key = [op.id, p.expr, p.exprNes, second ? p.expr2 : '', second ? p.expr2Nes : '', p.vars, dep].map((x) => String(x ?? '')).join('\u0000');
  let r = analysisCache.get(key);
  if (!r) {
    const rows = [...decodeRows(String(p.expr ?? ''), p.exprNes), ...(second ? decodeRows(String(p.expr2 ?? ''), p.expr2Nes).slice(0, 1) : [])].filter((x) => x.length > 0);
    r = A.analyse(rows as A.NesRow[], { needsVar: op.needs.includes('var'), needsVars: op.needs.includes('vars'), ode: op.id === 'ode', explicit: A.parseNamesSafe(String(p.vars ?? '')), dep }, op.needs.includes('dep') ? [dep] : []);
    if (analysisCache.size > 300) analysisCache.clear();
    analysisCache.set(key, r);
  }
  return r;
}
/** The variables that get a setting pin, in order of appearance. */
export const algVars = (p: Params): string[] => algAnalysis(p).inputs;
/** Programs saved before the variables were detected listed them by hand (“Input variables”, one input pin each): the names, in the order of those pins. */
export function legacyAlgebraInputs(p: Params): string[] {
  return [...new Set(A.parseNamesSafe(String(p.ins ?? '')))].slice(0, 12);
}
/** The most values kept for variables that are no longer in the expression. */
const MAX_STALE = 32;

/** One setting for each variable the expression has that needs a value (a pin each), then — hidden, without a pin — the values kept for variables that went away. */
function variableParams(p: Params, all: boolean): ParamDef[] {
  if (all) return [];
  const names = algVars(p);
  const live = new Set(names.map(A.varKey));
  const out: ParamDef[] = names.map((n) => ({
    ...txt(A.varKey(n), n, '', tr('The value of {name}: a number, a fraction, an exact decimal or an expression, written like the expression itself (3/4, 0.1, 2y). It replaces {name} everywhere in the expression, exactly, except where {name} is the unknown being solved for. Empty keeps {name} as a symbol. A signal on the setting pin replaces it while connected, and it replaces the value of a Variables node of the same name.', { name: n }), { maxLength: 400, placeholder: tr('no value: stays a symbol') }),
    pinType: 'any', noVars: true, noSuggest: true, group: 'variables',
  } as ParamDef));
  let stale = 0;
  for (const k of Object.keys(p)) {
    if (!A.isVarKey(k) || live.has(k) || stale >= MAX_STALE) continue;
    if (typeof p[k] !== 'string' || !String(p[k]).trim()) continue;
    stale++;
    out.push({ ...txt(k, A.nameOfKey(k), '', tr('The value kept for {name}, which is not in the expression now. It is not used; it comes back if {name} is written again.', { name: A.nameOfKey(k) }), { hidden: true, maxLength: 400 }), group: 'variables' } as ParamDef);
  }
  return out;
}

function algebraParams(p: Params, all = false): ParamDef[] {
  const op = algOp(p);
  const needs = (n: Need) => op.needs.includes(n);
  const numeric = p.mode === 'numeric' || op.id === 'nsolve';
  const when = (on: boolean, d: ParamDef): ParamDef => (all || on ? d : { ...d, hidden: true });
  const opOptions = (all ? A.OPS : A.opsOf(algCat(p))).map((o) => [o.id, o.label] as [string, string]);
  return [
    sel('cat', 'Category', 'evaluate', A.CATEGORIES, 'The family of operations: evaluate and simplify, equations and inequalities, expression manipulation, polynomial tools, complex numbers, trigonometry, number tools or conversions. The settings of the other operations are kept, just hidden.'),
    sel('op', 'Operation', opOptions[0]![0], opOptions, 'What to work out. Every operation is exact (fractions, radicals, π) unless it says otherwise; decimals come only from Convert to decimal, Numerical solve and the Numerical solving mode.'),
    { ...txt('expr', 'Expression', '3/4 + x', 'The expression, equation or inequality, written with the NES editor: 3/4 + x, x^2 − 5x + 6 = 0, x^2 > 4. For a system, one equation per line. A variable you referenced (Global variables) is filled in with its value.', { maxLength: 20000 }), pinType: 'nes', nesKey: 'exprNes', nesMulti: true, ownVars: true } as ParamDef,
    { ...txt('exprNes', 'Expression structure', '', 'The structured form (NES) of the expressions, kept next to the text. Only used while it agrees with the text.', { maxLength: 200000 }), hidden: true },
    when(needs('expr2'), { ...txt('expr2', 'Second expression', 'x - 1', 'The second operand: the divisor D(x) of a polynomial division, the second polynomial of a GCD or LCM, or the second number of GCD, LCM and Remainder.', { maxLength: 4000 }), pinType: 'nes', nesKey: 'expr2Nes', ownVars: true } as ParamDef),
    { ...txt('expr2Nes', 'Second expression structure', '', 'The structured form (NES) of the second expression.', { maxLength: 100000 }), hidden: true },
    when(needs('var') || needs('vars'), { ...txt('vars', needs('vars') ? 'Unknowns' : 'Variable', '', 'The variable to solve for or to treat as the polynomial variable (for a system, the unknowns separated by commas: x, y). Empty: x, or the only variable there is. This variable is never replaced by an input value.', { maxLength: 200 }), noVars: true, noSuggest: true } as ParamDef),
    when(needs('dep'), { ...txt('dep', 'Function', 'y', 'The unknown function of the differential equation (y in y″ + y = 0). The Variable setting names its variable (x unless set).', { maxLength: 20 }), noVars: true, noSuggest: true } as ParamDef),
    when(needs('mode'), sel('mode', 'Solving mode', 'exact', [['exact', 'Exact'], ['numeric', 'Numerical']], 'Exact gives fractions, radicals and π, and names the parts it cannot solve exactly. Numerical gives decimals with the chosen precision for every root it finds.')),
    when(needs('domain'), sel('domain', 'Domain', 'real', [['real', 'Real numbers'], ['complex', 'Complex numbers']], 'Real keeps only real solutions; Complex gives every complex solution (with i).')),
    when(needs('field'), sel('field', 'Factor over', 'rational', [['rational', 'Rational numbers'], ['real', 'Real numbers'], ['complex', 'Complex numbers']], 'Rational numbers keeps factors with fractions only (x² − 2 stays whole); Real numbers splits it with radicals (x − √2)(x + √2); Complex numbers also splits x² + 4 into (x − 2i)(x + 2i).')),
    when(needs('angle'), sel('angle', 'Angle unit', 'rad', [['rad', 'Radians'], ['deg', 'Degrees']], 'How angles are read and written: sin(π/6) in radians, sin(30) in degrees. Exact values of the special angles are kept in both.')),
    when(needs('digits') && (numeric || op.id === 'approx'), num('digits', 'Precision (digits)', 20, 1, 1000, 1, 'How many significant digits a decimal result has. The digits are worked out exactly (never through floating point) and rounded once.')),
    when(needs('range') && numeric, txt('lo', 'Search from', '-100', 'The lower end of the interval the numerical solver searches (and where a general solution such as x = π/6 + 2πn is listed in Numerical mode).', { maxLength: 60 })),
    when(needs('range') && numeric, txt('hi', 'Search to', '100', 'The upper end of the search interval.', { maxLength: 60 })),
    when(needs('constraints'), { ...txt('constraints', 'Constraints', 'x > 0', 'Conditions every solution must meet, one per line or separated by “;”: x > 0, x != 2.', { maxLength: 2000 }), noVars: true } as ParamDef),
    when(needs('ics'), { ...txt('ics', 'Initial conditions', "y(0) = 1; y'(0) = 0", 'Conditions on the solution, one per line or separated by “;”: y(0) = 1, y′(0) = 0. Leave empty for the general solution with constants C1, C2 ….', { maxLength: 2000 }), noVars: true } as ParamDef),
    when(needs('part'), sel('part', 'Part', 'terms', [['terms', 'Terms'], ['factors', 'Factors'], ['numerator', 'Numerator'], ['denominator', 'Denominator']], 'Which part of the expression to take out.')),
    when(needs('places'), num('places', 'Decimal places', 2, 0, 1000, 1, 'How many digits after the point to round to. Halves are rounded away from zero.')),
    ...variableParams(p, all),
  ];
}

/** The rows of an expression setting: the NES object on its setting pin when one arrives there, otherwise the stored structure (or the text). */
function readRows(c: { has(p: string): boolean; get(p: string): unknown; str(k: string): string }, key: string, nesKey: string): Row[] {
  const raw = c.has('p:' + key) ? c.get('p:' + key) : undefined;
  if (raw !== undefined && isNesObject(raw)) return (raw.nes?.length ? raw.nes : raw.exprs.map((s) => fromPlain(s).row)).filter((r) => r.length > 0);
  return decodeRows(c.str(key), c.str(nesKey)).filter((r) => r.length > 0);
}
function refsOf(rows: Row[]): string[] {
  const out: string[] = [];
  const walk = (row: Row) => { for (const n of row) { if (n.t === 'id' && n.a?.ref && n.v && !out.includes(n.v)) out.push(n.v); if (n.s) Object.values(n.s).forEach(walk); } };
  rows.forEach(walk);
  return out;
}
const textExpr = (s: string): A.Expr => A.parse(s);
const numberSetting = (s: string, what: string): A.Q | undefined => {
  if (!s.trim()) return undefined;
  const e = A.simplify(A.parse(s));
  if (e.k !== 'num') throw new A.AlgebraError(`${what} has to be a number.`, 'invalid');
  return e.q;
};
/** The single real number of a result, as an exact decimal (a repeating one where the fraction repeats). */
function valueOf(r: A.OpResult): Dec | undefined {
  const v = r.value;
  if (!v || v.e.k !== 'num') return undefined;
  const q = v.e.q;
  if (v.approx) { const d = parseDec(A.qDecimal(q, v.approx)); return d.ok ? d.dec : undefined; }
  return D.div(D.fromBigInt(q.n), D.fromBigInt(q.d));
}

const algebra: ModuleDef = {
  type: 'engine-algebra', name: 'Algebra', caption: 'Algebra Engine', category: 'Engines', family: 'engine', glyph: 'x=', size: 'square', source: true,
  // The same width as the Linear Algebra and Calculus Engines (ENGINE_W) and the library card of a square module; the expression and its result are set like Linear Algebra's.
  dim: ALGEBRA_DIM,
  keywords: 'algebra cas symbolic exact fraction rational solve equation inequality system linear nonlinear zeros roots factor expand simplify common denominator partial fraction polynomial quotient remainder gcd lcm coefficients degree complex real imaginary conjugate argument magnitude trigonometry identity differential equation ode numerical approximate decimal degree radian prime factorial',
  inputs: [],
  outputs: [
    out('nes', 'Result', 'nes', 'The result as an NES object: exact fractions, radicals and π as structured mathematics (23/4 is a fraction, not text), one expression per solution. Connect it to a Projector, a Meter, an Equation pin or another Engine.', 'bottom'),
    out('text', 'Text', 'text', 'The result written out as text, one line per solution.', 'right'),
    out('value', 'Value', 'num', 'The result as a number, when it is a single real number: exact (every digit, a repeating decimal where the fraction repeats) or, for a decimal result, with the chosen precision. Nothing for symbolic results.', 'right'),
    out('report', 'Report', 'text', 'Notes on the result: assumptions (a ≠ 0), parts without an exact form, dropped candidates, multiplicities, free variables and constants, and the variables that had no value.', 'right'),
    out('bool', 'Boolean', 'bool', 'The answer of a yes/no operation (Is prime, Is even, Is odd) as a true/false value. Nothing for every other operation, and nothing while the answer is unresolved.', 'right'),
  ],
  params: algebraParams({}, true),
  dynamicParams: (p) => algebraParams(p),
  run(c) {
    const op = algOp(c.params);
    try {
      const dep = (c.str('dep') || 'y').trim();
      const funcs = op.needs.includes('dep') ? [dep] : [];
      const rows = readRows(c, 'expr', 'exprNes');
      if (!rows.length) { c.view({ label: op.label }); return c.fail('Enter an expression, or connect an NES object.'); }
      const exprs = rows.map((r) => A.rowToExpr(r as A.NesRow, { funcs }));
      const rows2 = op.needs.includes('expr2') ? readRows(c, 'expr2', 'expr2Nes') : [];
      const expr2 = rows2[0] ? A.rowToExpr(rows2[0] as A.NesRow) : null;
      // ---- variables: which ones the expression has, which are the operation's unknowns, and the value each one gets (algebra/resolve.ts)
      const explicit = A.parseNamesSafe(c.str('vars'));
      const an = A.analyse([...rows, ...rows2.slice(0, 1)] as A.NesRow[], { needsVar: op.needs.includes('var'), needsVars: op.needs.includes('vars'), ode: op.id === 'ode', explicit, dep }, funcs);
      const refs = refsOf([...rows, ...rows2]);
      const refName = new Map(refs.map((r) => [A.symbolName(r), r] as const));
      const valueOf1 = (what: string, raw: unknown): A.Expr => {
        try { return A.valueToExpr(raw, textExpr); } catch (e) { throw new A.AlgebraError(`${what}: ${e instanceof Error ? e.message : String(e)}`, 'invalid'); }
      };
      const sources = (name: string): A.Sources => {
        const s: A.Sources = {};
        const pin = `p:${A.varKey(name)}`, local = c.str(A.varKey(name)).trim();
        if (c.has(pin)) s.pin = valueOf1(`The setting pin of ${name}`, c.get(pin));
        else if (local) s.local = valueOf1(`The value of ${name}`, local);
        const ref = refName.get(name);
        if (ref !== undefined) { const v = c.getVar(ref); if (v.found) s.variables = valueOf1(`The Variables node's ${name}`, v.value); }
        return s;
      };
      const resolved = A.resolveBindings(an.all, sources, new Set(an.unknowns));
      const bind = resolved.bind;
      if (refs.length) c.watchVars();
      const res = A.runOp(op.id, {
        exprs, expr2, bind,
        vars: A.parseNames(c.str('vars')),
        mode: c.str('mode') === 'numeric' ? 'numeric' : 'exact',
        domain: c.str('domain') === 'complex' ? 'complex' : 'real',
        field: (['real', 'complex'].includes(c.str('field')) ? c.str('field') : 'rational') as A.OpInput['field'],
        angle: c.str('angle') === 'deg' ? 'deg' : 'rad',
        digits: Math.max(1, Math.min(1000, Math.round(c.num('digits')) || 20)),
        lo: op.needs.includes('range') ? numberSetting(c.str('lo'), 'Search from') : undefined,
        hi: op.needs.includes('range') ? numberSetting(c.str('hi'), 'Search to') : undefined,
        constraints: op.needs.includes('constraints') ? A.parseList(c.str('constraints')) : [],
        ics: op.needs.includes('ics') ? A.parseList(c.str('ics'), { funcs: [dep] }) : [],
        dep,
        part: (['factors', 'numerator', 'denominator'].includes(c.str('part')) ? c.str('part') : 'terms') as A.OpInput['part'],
        places: Math.max(0, Math.min(1000, Math.round(c.num('places')) || 0)),
      });
      const outRows = res.lines.flatMap((l) => A.exprToRows(l.e, l.approx ? { digits: l.approx } : {})) as Row[];
      const texts = res.lines.map((l) => A.show(l.e, l.approx ?? 0));
      c.emit('nes', outRows.length ? nesObject(outRows, texts) : undefined);
      c.emit('text', texts.length ? texts.join('\n') : undefined);
      c.emit('value', valueOf(res));
      // the report also says which variables had no value and were kept as symbols, and which source won where two disagreed
      const left = [...new Set(res.lines.flatMap((l) => [...A.freeSyms(l.e)]))].filter((n) => !n.startsWith('__') && an.all.includes(n) && !bind.has(n) && !an.unknowns.includes(n));
      const extra = [
        ...resolved.notes,
        ...(left.length ? [`No value for ${left.join(', ')}: kept as ${left.length > 1 ? 'symbols' : 'a symbol'}.`] : []),
        ...(an.truncated ? [`Only the first ${A.MAX_VARS} variables have a setting pin; the others are kept as symbols.`] : []),
      ];
      const report = [...res.notes.map((n) => tr(n)), ...extra];
      c.emit('report', report.length ? report.join('\n') : undefined);
      c.emit('bool', res.bool);
      if (res.unresolved) c.warn(res.notes[0] ?? 'Unresolved.');
      c.view({ label: op.label, rows: outRows, notes: res.notes, approx: !res.exact, count: outRows.length, bool: res.bool, unresolved: !!res.unresolved, vars: an.inputs });
    } catch (e) {
      c.view({ label: op.label });
      return c.fail(e instanceof Error ? e.message : String(e));
    }
  },
  doc: {
    summary: 'Exact algebra on NES expressions: evaluate with connected variables, solve equations, inequalities, systems and differential equations, factor and expand, and work with fractions, polynomials, complex numbers and trigonometry.',
    runtime: 'Write an expression, equation or inequality with the NES editor (or connect an NES object to its pin), choose a Category and an Operation, and read the result as structured mathematics on the Result pin. Everything is exact: numbers are fractions of whole numbers of any size (0.1 is 1/10), and radicals, π, e and i stay symbols, so 3/4 + x with 5 on the x pin gives the fraction 23/4, not 5.75. The settings an operation reads (the variable, the solving mode, the domain, the angle unit, the precision, constraints, initial conditions …) each have a setting pin; the others are kept but hidden. Every variable of the expression (x, y, rate, x₁ … any number of them, each counted once) gets a setting pin of its own, found by reading the expression, and the pins follow it as you edit: a variable that stays keeps its value and its wire. A value is a signal on the pin, a number or expression typed into the setting, or a variable of a Variables node that you accepted in the editor; the first of those that exists is used, in that order (a pin, then the typed value, then the Variables node), and the report says when another value was ignored. The variable being solved for is never replaced, and a variable with no value stays a symbol, never 0. Definitions may use each other (x = 2y, y = 3); a loop is reported by name. The Number tools Is even, Is odd, Square and Cube are exact; the two parity tools answer true or false on the Boolean pin, refuse anything that is not a whole number, and stay unresolved while a variable has no value. Solving: linear, quadratic and polynomial equations with rational, radical and complex roots (factors of degree 3 or more without a closed form are named, or approximated in the Numerical mode), rational equations (roots that make a denominator zero are dropped), equations with one radical (squared, then checked), exponential, logarithmic and trigonometric equations (with the general solution and its integer n), polynomial and rational inequalities as unions of intervals, linear systems by exact elimination (inconsistent and underdetermined systems are said so, with the free variables), nonlinear systems by substitution, and linear differential equations with constant coefficients and polynomial or exponential right-hand sides, with initial conditions. Decimals appear only from Convert to decimal, Numerical solve or the Numerical mode, with the chosen number of digits worked out exactly.',
    errors: [
      'An expression that cannot be read names the problem.',
      'Division by zero, 0^0, ln(0), tan(π/2) and the like are reported as undefined, never answered.',
      'A case the engine does not handle (a nonlinear differential equation, a polynomial of degree 3 or more with symbolic coefficients …) says so instead of giving a wrong or approximate answer.',
      'Very large powers, factorials and expansions stop with a message instead of freezing the page.',
    ],
    examples: [
      'Evaluate 3/4 + x + y with 5 in the x setting: 3/4 + x + y = y + 23/4. Give y a value too and the result is a number.',
      'Is even 100: true. Is odd −3: true. Is even 3/2 is refused: it is not a whole number.',
      'Square 3/4: 9/16. Cube −3: −27. Cube x: x³.',
      'Solve x² − 5x + 6 = 0: x = 2, x = 3. Solve x² = 2: x = −√2, x = √2.',
      'Solve √(x + 7) = x − 5: x = 9 (x = 2 is checked and dropped).',
      'Factor x⁴ + 4 over the rationals: (x² − 2x + 2)(x² + 2x + 2).',
      'Partial fraction expansion of (3x + 5)/(x² + 3x + 2): 2/(x + 1) + 1/(x + 2).',
      'Solve differential equation y″ + 4y = 0 with y(0) = 1, y′(0) = 0: y = cos(2x).',
    ],
  },
};

export const algebraEngine: ModuleDef = algebra;
