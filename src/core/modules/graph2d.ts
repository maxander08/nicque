// The 2D Graph with its graph types. One Behavior node, one settings schema, one variable pipeline; the graph type decides how the mathematics
// is read and which settings are shown (the others are kept, hidden, so switching type loses nothing: the Algebra Engine's convention).
//
//   NES rows ──rowToExpr──▶ exact Expr ──(parameters substituted exactly, graphing/scope)──▶ builders (graphing/build.ts) ──▶ Plot
//
// Function graphs keep the existing sampler (equation.ts samplePlot), so they behave exactly as before; the other types are drawn from geometry.
import type { Ctx, ModuleDef, ParamDef, Params } from '../types';
import { bol, inp, num, out, sel, txt } from './kit';
import { decodeRows } from '../../nes/store';
import { fromPlain, toPlain as nesPlain } from '../../nes/convert';
import type { Row } from '../../nes/model';
import { nesObject } from '../nesobject';
import { ENGINE_SQUARE } from './engines';
import { isEquation, samplePlot, type EquationData, type Plot, type Win } from '../equation';
import { tr } from '../../i18n';
import * as A from '../algebra';
import * as X from '../algebra/expr';
import * as R from '../algebra/rational';
import { buildOde, buildParametric, buildPolar, buildRelation, buildSequence, type Built } from '../graphing/build';
import { compileExpr, withAngle, type Angle } from '../graphing/compile';
import { GROUPS, MODES, graphGroup, graphMode, modesOf, reservedNames, depName, indepName, type ModeId } from '../graphing/modes';
import { TEMPLATE_BY_ID, buildTemplate, classifyConic, isTemplate, orientOf, validateTemplate } from '../graphing/templates';
import { LIMITS } from '../graphing/sample';

const SYMBOL_OF = (n: string) => A.symbolName(n);
const MAX_STALE = 32;

// ---- reading the expressions of a mode ------------------------------------------------------------------------------------------------

/** The text settings that hold each mode's expressions: [text key, structure key]. */
const EXPR_KEYS: Partial<Record<ModeId, [string, string][]>> = {
  function: [['fexpr', 'fexprNes']],
  relation: [['rexpr', 'rexprNes']],
  parametric: [['pxe', 'pxeNes'], ['pye', 'pyeNes']],
  polar: [['pre', 'preNes']],
  sequence: [['sexpr', 'sexprNes']],
  ode: [['oexpr', 'oexprNes']],
};
const rowsOfSetting = (p: Params, key: string, nes: string): Row[] => decodeRows(String(p[key] ?? ''), p[nes]).filter((r) => r.length > 0);

/** The rows a mode reads from its own settings. A template with a custom equation is read as a relation. */
function ownRows(p: Params, mode: ModeId): Row[][] {
  const custom = isTemplate(mode) ? rowsOfSetting(p, 'tcustom', 'tcustomNes') : [];
  if (custom.length) return [custom];
  return (EXPR_KEYS[mode] ?? []).map(([k, n]) => rowsOfSetting(p, k, n));
}
const usesCustom = (p: Params, mode: ModeId) => isTemplate(mode) && rowsOfSetting(p, 'tcustom', 'tcustomNes').length > 0;

/** Variable analysis of the node's own expressions: the names that need a value (one setting pin each, in order of appearance). Cached per settings. */
const analysisCache = new Map<string, string[]>();
export function graphVars(p: Params): string[] {
  const mode = graphMode(p).id;
  const custom = usesCustom(p, mode);
  if (isTemplate(mode) && !custom) return TEMPLATE_BY_ID.get(mode)!.params.map((q) => q.name);
  const keys = (EXPR_KEYS[custom ? 'relation' : mode] ?? []).map(([k, n]) => `${p[k] ?? ''}\u0001${p[n] ?? ''}`);
  const key = [mode, custom ? 'c' : '', p.dep, p.ivar, p.sform, p.tcustom, p.tcustomNes, ...keys].join('\u0000');
  let r = analysisCache.get(key);
  if (!r) {
    const rows = ownRows(p, mode).flat();
    const reserved = new Set(reservedNames(mode, p));
    const funcs = mode === 'ode' ? [depName(p)] : [];
    const an = A.analyse(rows as A.NesRow[], { needsVar: false, needsVars: false, ode: false, explicit: [], dep: depName(p) }, funcs);
    r = an.all.filter((n) => !reserved.has(n)).slice(0, A.MAX_VARS);
    if (analysisCache.size > 300) analysisCache.clear();
    analysisCache.set(key, r);
  }
  return r;
}

// ---- settings ---------------------------------------------------------------------------------------------------------------------------------

const exprParam = (key: string, nesKey: string, label: string, def: string, doc: string, placeholder: string, multi = true): ParamDef[] => [
  { ...txt(key, label, def, doc, { multiline: multi, maxLength: 6000, placeholder }), pinType: 'nes', nesKey, nesMulti: multi, ownVars: true } as ParamDef,
  { ...txt(nesKey, `${label} structure`, '', 'The structured form (NES) of the expression, kept next to the text. Only used while it agrees with the text.', { maxLength: 200000 }), hidden: true },
];
/** An exact value typed as text (a number, a fraction, π, an expression): the bounds and initial values. It has a pin of its own like every setting. */
const exactText = (key: string, label: string, def: string, doc: string): ParamDef => ({ ...txt(key, label, def, doc, { maxLength: 80 }), pinType: 'any', noVars: true, noSuggest: true } as ParamDef);

function graphParams(p: Params, all = false): ParamDef[] {
  const m = graphMode(p).id;
  const fn = m === 'function', tpl = isTemplate(m), custom = usesCustom(p, m);
  const when = (on: boolean, d: ParamDef): ParamDef => (all || on ? d : { ...d, hidden: true });
  const group = graphGroup(p);
  const options = (all ? MODES : modesOf(group)).map((x) => [x.id, x.label] as [string, string]);
  const recursive = m === 'sequence' && p.sform === 'recursive';
  const tmpl = TEMPLATE_BY_ID.get(m);
  const curves = m === 'parametric' || m === 'polar';
  const equalOk = m === 'relation' || (tpl && m !== 'line') || curves;
  const list: ParamDef[] = [
    sel('gcat', 'Category', 'functions', GROUPS, 'The family of graph types: functions and relations, equation templates, coordinate modes, discrete mathematics or differential equations. The settings of the other types are kept, just hidden.'),
    sel('gmode', 'Graph type', options[0]![0], options, 'What to draw. Function is y = ƒ(x); Relation is any equation or inequality in x and y; the templates build a relation from their parameters; Parametric and Polar draw a curve in the order of its parameter; Sequence draws discrete terms; Differential equation draws numerical solutions.'),
    bol('own', 'Own window', false, 'Use the x and y range and the number of samples set here instead of the ones the Equation carries. Used by Function graphs of a connected Equation; every other graph type always uses this window.'),
    ...exprParam('fexpr', 'fexprNes', 'Function', '', 'The function y = ƒ(x), any expression in x (and t, the simulation time): used when no Equation is connected. One per line to draw several. Other names are parameters with a setting each.', 'y = x^2 - 4x + 3').map((d) => when(fn, d)),
    ...exprParam('rexpr', 'rexprNes', 'Relation', 'x^2 + y^2 = 25', 'An equation or an inequality in x and y: x² + y² = 25, xy = 4, y² = x³ − x, y > x². One per line to draw several. Other names are parameters with a setting each.', 'x^2 + y^2 = 25').map((d) => when(m === 'relation', d)),
    when(m === 'parabola', sel('orientP', 'Orientation', 'vertical', [['vertical', 'Vertical: y = a(x − h)² + k'], ['horizontal', 'Horizontal: x = a(y − k)² + h']], 'Which way the parabola opens. A vertical parabola that is not rotated is a function of x; a horizontal or rotated one is a relation.')),
    when(m === 'hyperbola', sel('orientH', 'Orientation', 'horizontal', [['horizontal', 'Horizontal: (x − h)²/a² − (y − k)²/b² = 1'], ['vertical', 'Vertical: (y − k)²/a² − (x − h)²/b² = 1']], 'Which axis the hyperbola opens along.')),
    ...exprParam('tcustom', 'tcustomNes', 'Custom equation', '', 'Optional. When this has a relation in it, it is drawn instead of the template, as a Relation, and its other names are parameters.', 'x^2/4 + y^2 = 1').map((d) => when(tpl, d)),
    ...exprParam('pxe', 'pxeNes', 'x(t)', 'cos(t)', 'The x coordinate as an expression of the parameter t.', 'cos(t)', false).map((d) => when(m === 'parametric', d)),
    ...exprParam('pye', 'pyeNes', 'y(t)', 'sin(t)', 'The y coordinate as an expression of the parameter t.', 'sin(t)', false).map((d) => when(m === 'parametric', d)),
    ...exprParam('pre', 'preNes', 'r(θ)', '2 + 2cos(θ)', 'The radius as an expression of the angle θ. A negative r is the point on the opposite side of the pole.', '2 + 2cos(θ)', false).map((d) => when(m === 'polar', d)),
    when(curves, sel('angle', 'Angle unit', 'rad', [['rad', 'Radians'], ['deg', 'Degrees']], 'The unit of angles: trigonometric functions read their argument in it, and the angle bounds are written in it. Radians is the default.')),
    when(curves, exactText('tMin', m === 'polar' ? 'θ min' : 't min', '0', 'The lower bound of the parameter: a number, a fraction or an expression such as −π. Written in the angle unit.')),
    when(curves, exactText('tMax', m === 'polar' ? 'θ max' : 't max', '', 'The upper bound of the parameter. Empty is one full turn: 2π in radians, 360 in degrees.')),
    when(m === 'sequence', sel('sform', 'Form', 'explicit', [['explicit', 'Explicit: aₙ = ƒ(n)'], ['recursive', 'Recursive: aₙ₊₁ = g(n, aₙ)']], 'An explicit sequence gives each term from its index. A recursive one gives each term from the ones before it, so it needs initial values.')),
    ...exprParam('sexpr', 'sexprNes', recursive ? 'aₙ₊₁ =' : 'aₙ =', '1/n', 'The explicit term ƒ(n); or, for a recursive sequence, the rule g with n the index, a the term aₙ and b the term aₙ₋₁ (second order). Other names are parameters with a setting each.', recursive ? '2a' : '1/n', false).map((d) => when(m === 'sequence', d)),
    when(recursive, sel('order', 'Order', '1', [['1', 'First order (uses aₙ)'], ['2', 'Second order (uses aₙ and aₙ₋₁)']], 'How many previous terms the rule uses. A second-order rule needs two initial values.')),
    when(recursive, exactText('s0', 'First term', '1', 'The initial term, at the first index: a number or a fraction. It stays exact.')),
    when(recursive && p.order === '2', exactText('s1', 'Second term', '1', 'The second initial term, at the first index + 1.')),
    when(m === 'sequence', num('nMin', 'n min', 1, -100000, 100000, 1, 'The first index. A whole number.')),
    when(m === 'sequence', num('nMax', 'n max', 20, -100000, 100000, 1, `The last index, a whole number. At most ${LIMITS.terms} terms are drawn.`)),
    when(m === 'sequence', sel('sstyle', 'Display style', 'points', [['points', 'Points'], ['stems', 'Stems'], ['connected', 'Connected points']], 'Points are discrete values and do not imply anything between them; stems drop a line to the axis; connected points join them in order.')),
    ...exprParam('oexpr', 'oexprNes', 'Equation', "y' = y", "The differential equation, solved for its highest derivative: y′ = ƒ(x, y) or y″ = ƒ(x, y, y′). Write y′ or dy/dx on the left, or only the right-hand side. A linear equation not yet solved for y′ is rearranged. Other names are parameters.", "y' = x - y", false).map((d) => when(m === 'ode', d)),
    when(m === 'ode', { ...txt('dep', 'Function', 'y', 'The unknown function (y in y′ = y).', { maxLength: 20 }), noVars: true, noSuggest: true } as ParamDef),
    when(m === 'ode', { ...txt('ivar', 'Variable', 'x', 'The independent variable (x in y′ = y).', { maxLength: 20 }), noVars: true, noSuggest: true } as ParamDef),
    when(m === 'ode', exactText('x0', 'Initial x', '0', 'Where the initial conditions are given. Solutions are computed from here to x min and to x max.')),
    when(m === 'ode', { ...txt('ics', 'Initial values', '1', 'The values y(x₀), several separated by “;” to compare solution curves: 1; 2; −1. You may write y(0) = 1.', { maxLength: 400 }), noVars: true, noSuggest: true, pinType: 'any' } as ParamDef),
    when(m === 'ode' && (String(p.oexpr).includes("''") || String(p.oexpr).includes('″') || p.oorder === '2' || all), { ...txt('ics1', 'Initial slopes', '0', 'The values y′(x₀) for a second-order equation, paired with the initial values in order.', { maxLength: 400 }), noVars: true, noSuggest: true, pinType: 'any' } as ParamDef),
    when(m === 'ode', sel('oorder', 'Order', '1', [['1', 'First order'], ['2', 'Second order']], 'The order of the equation when only the right-hand side is written. An equation written with y′ or y″ on the left sets it itself.')),
    when(m === 'ode', sel('omethod', 'Solver', 'rk45', [['rk45', 'Adaptive Runge–Kutta 5(4)'], ['rk4', 'Fixed-step Runge–Kutta 4']], 'Adaptive steps control the error to the tolerance; fixed steps use the number of steps given.')),
    when(m === 'ode', num('tol', 'Tolerance', 1e-6, 1e-12, 1e-2, 1e-7, 'The relative error the adaptive solver keeps in each step (the absolute tolerance is a thousandth of it).')),
    when(m === 'ode', num('ostep', 'Steps', 200, 4, 5000, 10, 'Fixed solver: the number of steps over each side of the interval. Adaptive solver: the size of the first step guess.')),
    when(m === 'ode', num('omax', 'Step limit', 20000, 100, LIMITS.odeSteps, 100, 'The most steps the solver may take before it stops and says so.')),
    num('xMin', 'x min', -10, -1e6, 1e6, 0.1, 'The left edge of the graph. Used while Own window is on, and by every graph type other than Function.'),
    num('xMax', 'x max', 10, -1e6, 1e6, 0.1, 'The right edge of the graph. It has to be greater than x min. For a differential equation this is also where integration ends.'),
    bol('yAuto', 'Auto y range', true, 'Fits the vertical range to the graph (ignoring asymptotes). For relations and equal axes the y range follows the x range. Off uses y min and y max.'),
    num('yMin', 'y min', -1, -1e6, 1e6, 0.1, 'The bottom edge of the graph when Auto y range is off.'),
    num('yMax', 'y max', 1, -1e6, 1e6, 0.1, 'The top edge of the graph when Auto y range is off.'),
    when(fn || curves, num('samples', 'Samples', 200, 20, 2000, 10, 'How many points to work out for each curve. More points make smoother curves. Parametric and polar curves refine themselves where they bend.')),
    when(m === 'relation' || (tpl && m !== 'line'), num('res', 'Grid resolution', 160, 20, 400, 10, 'How many cells the relation is traced on, in each direction. More is finer and slower.')),
    when(equalOk, bol('equal', 'Equal axes', true, 'Draws one unit as long on y as on x, so a circle is round. Off stretches the graph to fill its frame.')),
  ];
  // the values of the parameters: one setting (and pin) per name that needs a value, then — hidden — the values kept for names that went away
  const names = all ? [] : graphVars(p);
  const live = new Set(names.map(A.varKey));
  const defs = new Map((tmpl && !custom ? tmpl.params : []).map((q) => [q.name, q] as const));
  for (const n of names) {
    const d = defs.get(n);
    list.push({
      ...txt(A.varKey(n), d?.label ?? n, d?.def ?? '', tr('The value of {name}: a number, a fraction, an exact decimal or an expression, written like the expression itself (3/4, 0.1, 2π). It replaces {name} everywhere in the graph, exactly. A signal on the setting pin replaces it while connected, and it replaces the value of a Variables node of the same name.', { name: d?.label ?? n }), { maxLength: 400 }),
      pinType: 'any', noVars: true, noSuggest: true, group: 'variables',
    } as ParamDef);
  }
  let stale = 0;
  for (const k of Object.keys(p)) {
    if (!A.isVarKey(k) || live.has(k) || stale >= MAX_STALE || typeof p[k] !== 'string' || !String(p[k]).trim()) continue;
    stale++;
    list.push({ ...txt(k, A.nameOfKey(k), '', tr('The value kept for {name}, which is not in the graph now. It comes back if {name} is written again.', { name: A.nameOfKey(k) }), { hidden: true, maxLength: 400 }), group: 'variables' } as ParamDef);
  }
  return list;
}

// ---- running -------------------------------------------------------------------------------------------------------------------------------

const textExpr = (s: string): A.Expr => A.parse(s);
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const refsOf = (rows: Row[]): string[] => {
  const out: string[] = [];
  const walk = (row: Row) => { for (const n of row) { if (n.t === 'id' && n.a?.ref && n.v && !out.includes(n.v)) out.push(n.v); if (n.s) Object.values(n.s).forEach(walk); } };
  rows.forEach(walk);
  return out;
};
/** The rows of an NES object that arrives on the Equation pin. */
const rowsOfObject = (v: EquationData): Row[] => (v.nes?.length === v.exprs.length ? v.nes : v.exprs.map((s) => fromPlain(s).row)).filter((r) => r.length > 0);

/** The exact value of a bound or an initial value written as text. Empty is `undefined`. */
function exactSetting(c: Ctx, key: string, what: string, angle: Angle = 'rad'): X.Expr | undefined {
  const pin = `p:${key}`;
  const raw = c.has(pin) ? c.get(pin) : c.str(key);
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
  try { return withAngle(angle, () => A.simplify(A.valueToExpr(raw, textExpr))); } catch (e) { throw new Error(`${what}: ${errText(e)}`); }
}
const numberOf = (e: X.Expr, angle: Angle, what: string): number => {
  const v = compileExpr(e, [], { angle })(new Float64Array(0));
  if (!Number.isFinite(v)) throw new Error(`${what} has to be a number.`);
  return v;
};
const ratOf = (e: X.Expr | undefined, what: string): R.Q => {
  const s = e ? A.simplify(e) : undefined;
  if (!s || s.k !== 'num') throw new Error(`${what} has to be a number or a fraction.`);
  return s.q;
};

/** Parameters: which setting wins (pin, typed value, Variables node), substituted exactly. Returns the bound expressions and the notes. */
function bindParams(c: Ctx, exprs: X.Expr[], rows: Row[], reserved: ReadonlySet<string>, angle: Angle): { exprs: X.Expr[]; notes: string[]; missing: string[] } {
  const refs = refsOf(rows);
  const refName = new Map(refs.map((r) => [A.symbolName(r), r] as const));
  const names = [...new Set(exprs.flatMap((e) => [...A.freeSyms(e)]))].filter((n) => !n.startsWith('__') && !reserved.has(n));
  const sources = (name: string): A.Sources => {
    const s: A.Sources = {};
    const pin = `p:${A.varKey(name)}`, local = c.str(A.varKey(name)).trim();
    const val = (what: string, raw: unknown) => { try { return A.valueToExpr(raw, textExpr); } catch (e) { throw new A.AlgebraError(`${what}: ${errText(e)}`, 'invalid'); } };
    if (c.has(pin)) s.pin = val(`The setting pin of ${name}`, c.get(pin));
    else if (local) s.local = val(`The value of ${name}`, local);
    const ref = refName.get(name);
    if (ref !== undefined) { const v = c.getVar(ref); if (v.found) s.variables = val(`The Variables node's ${name}`, v.value); }
    return s;
  };
  const res = withAngle(angle, () => A.resolveBindings(names, sources, reserved as Set<string>));
  if (refs.length) c.watchVars();
  const bound = withAngle(angle, () => exprs.map((e) => (res.bind.size ? A.substitute(e, res.bind) : A.simplify(e))));
  const missing = [...new Set(bound.flatMap((e) => [...A.freeSyms(e)]))].filter((n) => !n.startsWith('__') && !reserved.has(n));
  return { exprs: bound, notes: res.notes, missing };
}

/** A y = ƒ(x) relation “y = …” or “ƒ(x) = …” is a function: strip the label. Anything else with a relation belongs to the Relation type. */
function functionBody(e: X.Expr): X.Expr {
  if (e.k !== 'rel') return e;
  const lhsIsY = e.l.k === 'sym' && e.l.n === 'y';
  const lhsIsFx = e.l.k === 'mul' && e.l.f.length === 2 && e.l.f.every((f) => f.k === 'sym') && (e.l.f[1] as { n: string }).n === 'x';
  if (e.op === '=' && (lhsIsY || lhsIsFx)) return e.r;
  throw new Error(tr('This is a relation, not a function of x: choose the Relation graph type to draw it.'));
}

const DEFAULT_WINDOW = (c: Ctx): Win => ({ xMin: c.num('xMin'), xMax: c.num('xMax'), yMin: c.num('yMin'), yMax: c.num('yMax') });

/** Function graphs: the structure goes to the existing sampler, with the parameters already substituted. */
function functionPlot(c: Ctx, exprs: X.Expr[], win: Win, fromEquation?: EquationData): { plot: Plot } | { error: string } {
  const rows = exprs.map((e) => A.exprToRows(e)[0] as Row);
  if (rows.some((r) => !r)) return { error: 'The function is empty.' };
  const data: EquationData = {
    kind: 'nes', exprs: rows.map((r) => nesPlain(r)), nes: rows, ...win, yAuto: c.bool('yAuto'), samples: c.num('samples'), t: fromEquation?.t ?? c.time / 1000,
  };
  const r = samplePlot(data);
  return r.ok ? { plot: r.plot } : { error: r.error };
}

function show(c: Ctx, b: Built, rows: Row[] | null, texts: string[]): void {
  if (!b.ok) { c.view({}); c.fail(b.error); return; }
  c.view({ plot: b.plot, mode: b.plot.mode });
  if (b.warnings[0]) c.warn(b.warnings[0]);
  if (rows) c.emit('nes', rows.length ? nesObject(rows, texts) : undefined);
}

function runGraph(c: Ctx): void {
  const mode = graphMode(c.params).id;
  const angle: Angle = c.str('angle') === 'deg' ? 'deg' : 'rad';
  const eqIn = c.has('eq') ? c.get('eq') : undefined;
  if (c.has('eq') && !isEquation(eqIn)) { c.view({}); return c.fail('The Equation input needs an NES object from an Equation node or a Calculus Engine.'); }
  if (isEquation(eqIn) && eqIn.nes?.some((r) => r.some((n) => n.t === 'matrix'))) { c.view({}); return c.fail('A matrix or a vector is not a curve. Show it with a Display.'); }
  const ownWin = DEFAULT_WINDOW(c);
  const equal = c.bool('equal');
  const yAuto = c.bool('yAuto');
  // the expressions: a connected Equation replaces the node's own text (as it always did for Function)
  const given: Row[] = isEquation(eqIn) ? rowsOfObject(eqIn) : [];
  const own = ownRows(c.params, mode);
  const first: Row | undefined = given.length ? given[0] : own[0]?.[0];

  try {
    // ---- Function: the connected Equation is untouched; the node's own function is parameterised
    if (mode === 'function') {
      if (isEquation(eqIn) && !given.some((r) => A.namesOfRow(r as A.NesRow).names.some((n) => !['x', 't'].includes(n)))) {
        // exactly the previous behaviour
        const v = eqIn;
        const data: EquationData = c.bool('own') ? { ...v, ...ownWin, yAuto, samples: c.num('samples') } : v;
        if (!(data.xMax > data.xMin)) { c.view({}); return c.fail('x max must be greater than x min.'); }
        if (!data.yAuto && !(data.yMax > data.yMin)) { c.view({}); return c.fail('y max must be greater than y min.'); }
        const r = samplePlot(data);
        if (!r.ok) { c.view({}); return c.fail(r.error); }
        c.view({ plot: r.plot });
        if (r.plot.curves.some((q) => /\bt\b/.test(q.expr))) c.wake(c.tickMs);
        return;
      }
      const rows = given.length ? given : own[0] ?? [];
      if (!rows.length) { c.view({}); return; } // nothing connected and nothing written: idle, as before
      const exprs = rows.map((r) => functionBody(A.rowToExpr(r as A.NesRow)));
      const bound = bindParams(c, exprs, rows, new Set(['x', 't']), 'rad');
      if (bound.missing.length) { c.view({}); return c.fail(`No value for ${bound.missing.join(', ')}. Give it a value in its setting, or connect a signal to its pin.`); }
      if (!(ownWin.xMax > ownWin.xMin)) { c.view({}); return c.fail('x max must be greater than x min.'); }
      if (!yAuto && !(ownWin.yMax > ownWin.yMin)) { c.view({}); return c.fail('y max must be greater than y min.'); }
      const r = functionPlot(c, bound.exprs, ownWin);
      if ('error' in r) { c.view({}); return c.fail(r.error); }
      c.view({ plot: r.plot });
      if (bound.notes.length) c.warn(bound.notes[0]!);
      if (r.plot.usesT) c.wake(c.tickMs);
      return;
    }
    if (!(ownWin.xMax > ownWin.xMin)) { c.view({}); return c.fail('x max must be greater than x min.'); }
    if (!yAuto && !(ownWin.yMax > ownWin.yMin) && mode !== 'sequence') { c.view({}); return c.fail('y max must be greater than y min.'); }

    // ---- templates: a relation built from the parameters (or the custom equation, read as a relation)
    if (isTemplate(mode) && !usesCustom(c.params, mode)) {
      const tmpl = TEMPLATE_BY_ID.get(mode)!;
      const orient = orientOf(mode, mode === 'parabola' ? c.str('orientP') : mode === 'hyperbola' ? c.str('orientH') : '');
      // the parameters are the template's own symbols; their values go through the same resolution as any variable (pin, typed value, Variables node)
      const sym = tmpl.params.map((q) => q.name);
      const resolved = bindParams(c, sym.map((n) => X.sym(n)), [], new Set(), 'rad');
      const values = new Map<string, X.Expr>(sym.map((n, i) => [n, resolved.exprs[i]!] as const));
      const unset = sym.filter((n) => { const e = values.get(n)!; return e.k === 'sym' && e.n === n; });
      if (unset.length) { c.view({}); return c.fail(`No value for ${unset.join(', ')}. Give it a value in its setting, or connect a signal to its pin.`); }
      const co = (n: string) => values.get(n) ?? X.sym(n);
      const bad = validateTemplate(mode, co);
      if (bad) { c.view({}); return c.fail(bad); }
      const built = buildTemplate(mode, orient, co);
      const texts = [A.show(built.rel)];
      const rows = A.exprToRows(built.rel) as Row[];
      const notes: string[] = [];
      let points: [number, number][] | undefined;
      if (mode === 'conic') {
        const kind = classifyConic(sym.map((n) => co(n)));
        if (kind) {
          notes.push(kind.note);
          if (kind.type === 'imaginary' || (kind.type === 'constant' && kind.note.startsWith('The relation'))) { c.view({}); return c.fail(`${kind.note} There is nothing to draw.`); }
          if (kind.type === 'point' && kind.point) points = [kind.point];
        } else notes.push('A coefficient is not a plain number, so the conic is drawn without being classified.');
      }
      if (built.yOfX) {
        const r = functionPlot(c, [built.yOfX], ownWin);
        if ('error' in r) { c.view({}); return c.fail(r.error); }
        c.view({ plot: { ...r.plot, mode, notes }, mode });
        c.emit('nes', nesObject(rows, texts));
        return;
      }
      const b = buildRelation([built.rel], { win: ownWin, res: c.num('res'), equal, yAuto, points });
      if (b.ok) b.plot.notes = [...notes, ...(b.plot.notes ?? [])];
      if (b.ok && points) b.plot.notes = [...(b.plot.notes ?? []).filter((n) => !n.includes('no points of the curve'))];
      return show(c, b, rows, texts);
    }

    // ---- relation (and a template's custom equation)
    if (mode === 'relation' || isTemplate(mode)) {
      const rows = given.length ? given : own[0] ?? [];
      if (!rows.length) { c.view({}); return c.fail('Enter a relation, for example x^2 + y^2 = 25.'); }
      const exprs = rows.map((r) => A.rowToExpr(r as A.NesRow));
      const bound = bindParams(c, exprs, rows, new Set(['x', 'y']), 'rad');
      if (bound.missing.length) { c.view({}); return c.fail(`No value for ${bound.missing.join(', ')}. Give it a value in its setting, or connect a signal to its pin.`); }
      return show(c, buildRelation(bound.exprs, { win: ownWin, res: c.num('res'), equal, yAuto }), A.exprToRows(bound.exprs[0]!) as Row[], bound.exprs.map((e) => A.show(e)));
    }

    // ---- parametric and polar
    if (mode === 'parametric' || mode === 'polar') {
      const rowsOf = mode === 'parametric' ? [first, given.length ? given[1] : own[1]?.[0]] : [first];
      if (rowsOf.some((r) => !r)) { c.view({}); return c.fail(mode === 'parametric' ? 'Enter both x(t) and y(t).' : 'Enter r(θ).'); }
      const rows = rowsOf as Row[];
      const reserved = new Set(reservedNames(mode, c.params));
      const exprs = withAngle(angle, () => rows.map((r) => A.rowToExpr(r as A.NesRow)));
      const bound = bindParams(c, exprs, rows, reserved, angle);
      if (bound.missing.length) { c.view({}); return c.fail(`No value for ${bound.missing.join(', ')}. Give it a value in its setting, or connect a signal to its pin.`); }
      const turn = angle === 'deg' ? 360 : 2 * Math.PI;
      const lo = exactSetting(c, 'tMin', 'The lower bound', angle), hi = exactSetting(c, 'tMax', 'The upper bound', angle);
      const o = { t0: lo ? numberOf(lo, angle, 'The lower bound') : 0, t1: hi ? numberOf(hi, angle, 'The upper bound') : turn, samples: c.num('samples'), angle, win: ownWin, equal, yAuto };
      const b = mode === 'parametric' ? buildParametric(bound.exprs[0]!, bound.exprs[1]!, o) : buildPolar(bound.exprs[0]!, o);
      return show(c, b, bound.exprs.flatMap((e) => A.exprToRows(e) as Row[]), bound.exprs.map((e) => A.show(e)));
    }

    // ---- sequences
    if (mode === 'sequence') {
      const row = first;
      if (!row) { c.view({}); return c.fail('Enter the term ƒ(n), for example 1/n.'); }
      const recursive = c.str('sform') === 'recursive';
      const order = recursive && c.str('order') === '2' ? 2 : 1;
      const reserved = new Set(reservedNames('sequence', c.params));
      const bound = bindParams(c, [A.rowToExpr(row as A.NesRow)], [row], reserved, 'rad');
      if (bound.missing.length) { c.view({}); return c.fail(`No value for ${bound.missing.join(', ')}. Give it a value in its setting, or connect a signal to its pin.`); }
      const init = recursive ? [ratOf(exactSetting(c, 's0', 'The first term'), 'The first term'), ...(order === 2 ? [ratOf(exactSetting(c, 's1', 'The second term'), 'The second term')] : [])] : [];
      const r = buildSequence({ form: recursive ? 'recursive' : 'explicit', expr: bound.exprs[0]!, order, init, n0: Math.round(c.num('nMin')), n1: Math.round(c.num('nMax')), style: (['stems', 'connected'].includes(c.str('sstyle')) ? c.str('sstyle') : 'points') as 'points', win: ownWin, yAuto });
      if (r.ok && r.terms) {
        const first = r.terms.slice(0, 8).map((t) => `a(${t.n}) = ${t.exact ?? +t.value.toPrecision(10)}`).join(', ');
        r.plot.notes = [...(r.plot.notes ?? []), `${first}${r.terms.length > 8 ? ', …' : ''}`];
      }
      return show(c, r, A.exprToRows(bound.exprs[0]!) as Row[], [A.show(bound.exprs[0]!)]);
    }

    // ---- differential equations
    if (mode === 'ode') {
      const dep = depName(c.params), ivar = indepName(c.params);
      const row = first;
      if (!row) { c.view({}); return c.fail("Enter the differential equation, for example y' = x - y."); }
      const e0 = A.rowToExpr(row as A.NesRow, { funcs: [dep] });
      const reserved = new Set([dep, ivar]);
      const bound = bindParams(c, [e0], [row], reserved, 'rad');
      if (bound.missing.length) { c.view({}); return c.fail(`No value for ${bound.missing.join(', ')}. Give it a value in its setting, or connect a signal to its pin.`); }
      const { rhs, order, equation } = odeForm(bound.exprs[0]!, dep, ivar, c.str('oorder') === '2' ? 2 : 1);
      const x0 = ratOf(exactSetting(c, 'x0', 'Initial x'), 'Initial x');
      const { y0, v0 } = parseConditions(c, dep, x0, order);
      const b = buildOde({
        rhs, dep, ivar, order, x0, y0, v0, win: ownWin, yAuto, method: c.str('omethod') === 'rk4' ? 'rk4' : 'rk45',
        tol: Math.max(1e-12, c.num('tol')), steps: Math.round(c.num('ostep')), maxSteps: Math.round(c.num('omax')), equation,
      });
      return show(c, b, A.exprToRows(bound.exprs[0]!) as Row[], [A.show(bound.exprs[0]!)]);
    }
  } catch (e) {
    c.view({});
    return c.fail(errText(e));
  }
}

/** Read the equation as an explicit ODE: y′ = f, y″ = f, a bare f, or a linear equation solved for its highest derivative. */
function odeForm(e: X.Expr, dep: string, ivar: string, order: 1 | 2): { rhs: X.Expr; order: 1 | 2; equation?: X.Expr } {
  if (e.k !== 'rel') return { rhs: e, order, equation: X.rel('=', { k: 'deriv', f: dep, o: order }, e) };
  if (e.op !== '=') throw new Error('A differential equation is an equation (=), not an inequality.');
  const hi = (n: X.Expr): number => { let o = 0; X.mapExpr(n, (x) => { if (x.k === 'deriv' && x.f === dep && !x.at) o = Math.max(o, x.o); return x; }); return o; };
  const o = Math.max(hi(e.l), hi(e.r));
  if (o === 0) throw new Error(`The equation has no derivative of ${dep}. Write y′ = ƒ(x, y), for example y' = x - y.`);
  if (o > 2) throw new Error('Only first- and second-order equations are solved. Rewrite a higher-order equation as a system, or use the Algebra Engine for linear ones.');
  const D = { k: 'deriv', f: dep, o } as X.Expr;
  if (e.l.k === 'deriv' && e.l.f === dep && e.l.o === o && !e.l.at && hi(e.r) < o) return { rhs: e.r, order: o as 1 | 2, equation: e };
  // not yet solved for the highest derivative: G = l − r must be linear in it, G = c₁·D + c₀, so D = −c₀/c₁
  const tag = `__top`;
  const G = X.simplify(X.mapExpr(X.sub(e.l, e.r), (x) => (x.k === 'deriv' && x.f === dep && x.o === o && !x.at ? X.sym(tag) : x)));
  const co = X.polyCoeffs(G, tag);
  if (!co || co.length !== 2 || X.isZero(co[1]!)) throw new Error(`The equation is not linear in ${dep}${o === 2 ? '″' : '′'}, so it cannot be solved for it here. Write ${dep}${o === 2 ? '″' : '′'} = ƒ(…) explicitly.`);
  if (X.freeSyms(co[1]!).has(tag) || X.freeSyms(co[0]!).has(tag)) throw new Error(`${dep}${o === 2 ? '″' : '′'} appears nonlinearly.`);
  void ivar;
  return { rhs: X.simplify(X.neg(X.div(co[0]!, co[1]!))), order: o as 1 | 2, equation: X.rel('=', D, X.simplify(X.neg(X.div(co[0]!, co[1]!)))) };
}

/** The initial conditions: plain values (y(x₀) = v₁; v₂), or y(a) = v written out. Conditions at different points are a boundary-value problem, which is refused. */
function parseConditions(c: Ctx, dep: string, x0: R.Q, order: 1 | 2): { y0: R.Q[]; v0: R.Q[] } {
  const value = (s: string, what: string): R.Q => ratOf(withAngle('rad', () => A.simplify(A.parse(s))), what);
  const pinned = (key: string) => (c.has(`p:${key}`) ? String(c.get(`p:${key}`)) : c.str(key));
  const items = (s: string) => s.split(/[\n;]/).map((t) => t.trim()).filter(Boolean);
  const y0: R.Q[] = [], v0: R.Q[] = [];
  const same = (a: string) => ratOf(withAngle('rad', () => A.simplify(A.parse(a))), 'An initial point');
  for (const [text, bucket, deriv] of [[pinned('ics'), y0, false], [order === 2 ? pinned('ics1') : '', v0, true]] as const) {
    for (const it of items(text)) {
      const m = /^\s*(?:[A-Za-z_\u0370-\u03ff][A-Za-z0-9_]*)\s*('{0,2}|′|″)\s*\(\s*([^)]+)\)\s*=\s*(.+)$/.exec(it);
      if (m) {
        if (m[1] && !deriv) throw new Error(`“${it}” is a condition on the slope: put it in Initial slopes.`);
        if (!m[1] && deriv) throw new Error(`“${it}” is a condition on the value: put it in Initial values.`);
        if (!R.eq(same(m[2]!), x0)) throw new Error(`“${it}” is given at x = ${m[2]!.trim()}, not at the Initial x (${R.qText(x0)}). Conditions at different points make a boundary-value problem, which is not supported here.`);
        bucket.push(value(m[3]!, 'An initial value'));
      } else bucket.push(value(it, deriv ? 'An initial slope' : 'An initial value'));
    }
  }
  void dep;
  return { y0, v0 };
}

export const graph2d: ModuleDef = {
  category: 'Behavior', family: 'behavior', size: 'square', squarable: true, squareDim: ENGINE_SQUARE, type: 'graph2d', name: '2D Graph', caption: '2D Graph', glyph: '2D', source: true,
  keywords: 'graph plot curve function equation axes y x draw 2d relation implicit conic circle ellipse hyperbola parabola line parametric polar sequence differential ode',
  title: (p) => { const m = graphMode(p); return m.id === 'function' ? '2D Graph' : m.label; },
  inputs: [inp('eq', 'Equation', 'nes', 'The Equation to draw: the NES output of an Equation node, or of a Calculus Engine. Its curves are drawn as y against x on gray axes. For the other graph types it replaces the expression written in the node (Parametric reads its first two expressions as x(t) and y(t)).', 'top', true)],
  outputs: [out('nes', 'Relation', 'nes', 'The mathematics being drawn, as an NES object, with the parameters substituted: the relation a template made, or the expressions of the other graph types. Connect it to a Display or an Engine to inspect it. Nothing for a Function graph.', 'right')],
  params: graphParams({}, true),
  dynamicParams: (p) => graphParams(p),
  run: runGraph,
  doc: {
    summary: 'Draws functions, relations, equation templates, parametric and polar curves, sequences and numerical solutions of differential equations, on one set of axes.',
    runtime: 'Choose a Category and a Graph type. Function draws the Equation that is connected (or the function written in the node); every other type is written in the node, or taken from the connected Equation. The mathematics stays NES: names that are not coordinates (x and y, t, θ, n) are parameters, each with a setting pin, a typed exact value, or a Variables-node value. Relations are traced exactly where they hold (several branches stay apart; inequalities are shaded); templates build a relation from their parameters; parametric and polar curves are followed in the order of their parameter without joining across a discontinuity; sequences are discrete points with exact terms; differential equations are solved numerically from their initial conditions and labelled as numerical. The expand button opens the full-size graph (drag to pan, scroll or pinch to zoom, double-click to reset).',
    errors: [
      'An input that is not an Equation (NES) gives an error; so does a matrix or a vector.',
      'A name with no value, an equation that cannot be read, or a window whose max is not greater than its min gives an error naming the problem.',
      'A relation with no curve inside the window, a conic with no real points, a circle with r ≤ 0 or a parabola with a = 0 gives an error or a note rather than a different graph.',
      'A recursive sequence that runs away or becomes undefined stops at that term with a message; a differential equation whose solution blows up or whose derivative is undefined stops there with a message.',
      'Boundary-value problems, equations not solved for their highest derivative (unless linear in it), and equations above second order are refused, not approximated.',
    ],
    examples: ['Function: y = x² − 4x + 3.', 'Relation: x² + y² = 25, xy = 4, y² = x³ − x, or the region y > x².', 'Circle template: h = 1, k = −2, r = 3.', 'Parametric: x = cos t, y = sin t. Polar: r = 2 + 2cos θ.', 'Sequence: aₙ = 1/n, or a₀ = 1, aₙ₊₁ = 2aₙ.', "Differential equation: y' = y with y(0) = 1; compare 1; 2; −1."],
  },
};

void SYMBOL_OF;
