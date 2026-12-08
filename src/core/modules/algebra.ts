// The Algebra Engine (Engines section): exact symbolic algebra on NES expressions, from src/core/algebra.
//
// Settings follow the setting-pin rules of the other Engines: every setting is a parameter, so it has its own setting pin, and the
// settings an operation does not read are kept but hidden (no inspector row, no pin), exactly like the Calculus Engine's modes.
// The values of variables are mathematical inputs, not settings: the Input variables setting (no pin of its own, since it changes the
// pin set) gives one input pin per name, and a connected value replaces that variable everywhere except where it is the unknown.
import type { ModuleDef, ParamDef, Params } from '../types';
import { inp, num, out, sel, txt } from './kit';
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
/** The names of the input variables (one input pin each), at most 12. */
export function algInputs(p: Params): string[] {
  try { return [...new Set(A.parseNames(String(p.ins ?? '')))].slice(0, 12); } catch { return []; }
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
    { ...txt('ins', 'Input variables', 'x', 'The names of the variables that get an input pin, separated by commas: x, a, b. A value connected there replaces the variable in every expression (exactly: 5 stays 5, 0.1 is 1/10), except where it is the unknown being solved for.', { maxLength: 200 }), pin: false, noVars: true, noSuggest: true } as ParamDef,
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
    out('report', 'Report', 'text', 'Notes on the result: assumptions (a ≠ 0), parts without an exact form, dropped candidates, multiplicities, free variables and constants.', 'right'),
  ],
  params: algebraParams({}, true),
  dynamicParams: (p) => algebraParams(p),
  dynamicPorts: (p) => ({
    inputs: algInputs(p).map((name, i) => inp(`v${i + 1}`, tr('Value of {name}', { name }), 'any', tr('The value of {name}: a number, an exact decimal, an NES object or an expression as text. It replaces {name} in every expression, exactly, except where {name} is the unknown being solved for.', { name }), 'top', true)),
  }),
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
      // input pins and referenced global variables become exact bindings
      const bind = new Map<string, A.Expr>();
      algInputs(c.params).forEach((name, i) => { if (c.has(`v${i + 1}`)) bind.set(name, A.valueToExpr(c.get(`v${i + 1}`), textExpr)); });
      const refs = refsOf([...rows, ...rows2]);
      for (const name of refs) {
        if (bind.has(name)) continue;
        const v = c.getVar(name);
        if (v.found) bind.set(name, A.valueToExpr(v.value, textExpr));
      }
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
      c.emit('report', res.notes.length ? res.notes.map((n) => tr(n)).join('\n') : undefined);
      c.view({ label: op.label, rows: outRows, notes: res.notes, approx: !res.exact, count: outRows.length });
    } catch (e) {
      c.view({ label: op.label });
      return c.fail(e instanceof Error ? e.message : String(e));
    }
  },
  doc: {
    summary: 'Exact algebra on NES expressions: evaluate with connected variables, solve equations, inequalities, systems and differential equations, factor and expand, and work with fractions, polynomials, complex numbers and trigonometry.',
    runtime: 'Write an expression, equation or inequality with the NES editor (or connect an NES object to its pin), choose a Category and an Operation, and read the result as structured mathematics on the Result pin. Everything is exact: numbers are fractions of whole numbers of any size (0.1 is 1/10), and radicals, π, e and i stay symbols, so 3/4 + x with 5 on the x pin gives the fraction 23/4, not 5.75. The settings an operation reads (the variable, the solving mode, the domain, the angle unit, the precision, constraints, initial conditions …) each have a setting pin; the others are kept but hidden. Input variables gives one input pin per name: a value connected there replaces that variable, exactly, except where it is the unknown being solved for. A variable you referenced in the editor (Global variables) is filled in the same way. Solving: linear, quadratic and polynomial equations with rational, radical and complex roots (factors of degree 3 or more without a closed form are named, or approximated in the Numerical mode), rational equations (roots that make a denominator zero are dropped), equations with one radical (squared, then checked), exponential, logarithmic and trigonometric equations (with the general solution and its integer n), polynomial and rational inequalities as unions of intervals, linear systems by exact elimination (inconsistent and underdetermined systems are said so, with the free variables), nonlinear systems by substitution, and linear differential equations with constant coefficients and polynomial or exponential right-hand sides, with initial conditions. Decimals appear only from Convert to decimal, Numerical solve or the Numerical mode, with the chosen number of digits worked out exactly.',
    errors: [
      'An expression that cannot be read names the problem.',
      'Division by zero, 0^0, ln(0), tan(π/2) and the like are reported as undefined, never answered.',
      'A case the engine does not handle (a nonlinear differential equation, a polynomial of degree 3 or more with symbolic coefficients …) says so instead of giving a wrong or approximate answer.',
      'Very large powers, factorials and expansions stop with a message instead of freezing the page.',
    ],
    examples: [
      'Evaluate 3/4 + x with 5 on the x pin: 23/4.',
      'Solve x² − 5x + 6 = 0: x = 2, x = 3. Solve x² = 2: x = −√2, x = √2.',
      'Solve √(x + 7) = x − 5: x = 9 (x = 2 is checked and dropped).',
      'Factor x⁴ + 4 over the rationals: (x² − 2x + 2)(x² + 2x + 2).',
      'Partial fraction expansion of (3x + 5)/(x² + 3x + 2): 2/(x + 1) + 1/(x + 2).',
      'Solve differential equation y″ + 4y = 0 with y(0) = 1, y′(0) = 0: y = cos(2x).',
    ],
  },
};

export const algebraEngine: ModuleDef = algebra;
