import { substituteRefs } from '../varresolve';
import type { ModuleDef, ParamDef, Params } from '../types';
import { compileExpr, isEquation, samplePlot, type EquationData } from '../equation';
import { CALC_MODES, SUB, analyze, rowText, type CalcMode, type CalcSpec } from '../calculus';
import { bol, inp, num, out, sel, txt } from './kit';
import { fromPlain } from '../../nes/convert';
import { decodeRows } from '../../nes/store';
import { MV_OPS, analyzeMulti, buildSurfaces, type MvOp, type Source } from '../multivar';
import { LA_OPS, NEEDS_B, defaultItem, itemFromData, readItem, runLinAlg, writeItem, type Item, type LaOp } from '../linalgop';
import { VEC_GROUPS, isVecItem, vecGroupOf, vecUses, vecUsesSetting, type VecOpDef, type VecSpec } from '../vecops';
import type { Row } from '../../nes/model';
import { tr } from '../../i18n';
import { toPlain } from '../../nes/convert';
import { calcShowParts } from '../calcshow';
import { laShow, vecShow } from '../linalgshow';
import { floatOfRow } from '../linearalgebra';
import { isVecNode, nesObject, objectText } from '../nesobject';
import { SIZES } from '../types';

const MV_OPTIONS: [string, string][] = [['gradient', 'Gradient'], ['partial', 'Partial derivatives'], ['hessian', 'Hessian matrix'], ['jacobian', 'Jacobian matrix'], ['laplacian', 'Laplacian'], ['divergence', 'Divergence'], ['curl', 'Curl'], ['directional', 'Directional derivative'], ['tangent', 'Tangent plane'], ['double', 'Double integral']];

// The Engines section: modules that carry out a whole field of mathematics. They look like a Meter (a graph on the face, the
// latest number in the title row) and take their settings from the inspector or, one pin per setting, from signals.
//
// The Calculus Engine is open-ended. It holds any number of expressions (ƒ₁, ƒ₂, …) and any number of named parameters (a, b, c…);
// each expression, and each parameter's name and value, is a setting like any other and so has its own setting pin. The number of
// expressions and of parameters are themselves settings, changed with the + and − buttons on the module (or in the inspector).

const clampCount = (v: unknown, lo: number, hi: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
export const calcExprCount = (p: Params) => clampCount(p.fn, 1, Infinity, 1);
export const calcParamCount = (p: Params) => clampCount(p.pn, 0, Infinity, 0);
/** What the module's face shows: everything, the graph alone, the expressions alone or the results alone. */
export const CALC_VIEWS = ['all', 'graph', 'expr', 'result'] as const;
export type CalcView = (typeof CALC_VIEWS)[number];
export const calcView = (p: Params): CalcView => {
  const v = CALC_VIEWS.includes(p.view as CalcView) ? (p.view as CalcView) : 'all';
  // “Show expressions” off narrows “everything” to the graph, as it always did
  return v === 'all' && p.showExpr === false ? 'graph' : v;
};
export const calcMode = (p: Params): CalcMode => (CALC_MODES.includes(p.mode as CalcMode) ? (p.mode as CalcMode) : 'derivative');

const POOL = 'abcdfghkmpqrsuvwyz'.split('');
/** The name a new parameter starts with: a, b, c, d, f … (never e, t, x or n, which mean something). */
export const defaultParamName = (k: number) => (k <= POOL.length ? POOL[k - 1] : `p${k}`);

const FN_DOC = 'Write it in x; you can also use t (the simulation time in seconds) and the names of your parameters. It understands everything the Equation node does, plus sec, csc, cot and the factorial n!. Constants: pi, e, tau, phi. A leading “y =” is fine, and an empty expression is skipped.';

/** The names an expression of the Calculus Engine keeps for itself: they are the variables of the analysis, not inputs. */
export function calcOwnVars(p: Params): string[] {
  const mode = calcMode(p);
  const names = new Set<string>(['x', 't']);
  if (mode === 'derivative') String(p.wrt ?? 'x').split(/[,\s]+/).filter(Boolean).forEach((n) => names.add(n));
  if (mode === 'series') names.add('n');
  if (mode === 'multivar' || mode === 'integral') [p.mvars, p.mwrt].forEach((v) => String(v ?? '').split(/[,\s]+/).filter(Boolean).forEach((n) => names.add(n)));
  return [...names];
}

/**
 * Every setting of the engine, in the order of its pins. Settings of the other modes are kept (a value typed for one mode is still
 * there after a visit to another) but hidden, so they have neither an inspector row nor a setting pin. `all` lists every one, for the
 * documentation.
 */
function calculusParams(p: Params, all = false): ParamDef[] {
  const mode = calcMode(p);
  const kind = ['sum', 'taylor', 'fourier'].includes(String(p.kind)) ? String(p.kind) : 'sum';
  const nf = calcExprCount(p), np = calcParamCount(p);
  const dim3 = p.dim === '3d';
  const mvOp = MV_OPS.includes(p.mv as MvOp) ? (p.mv as MvOp) : 'gradient';
  const when = (on: boolean, d: ParamDef): ParamDef => (all || on ? d : { ...d, hidden: true });
  const m = (...modes: CalcMode[]) => modes.includes(mode);
  const list: ParamDef[] = [
    sel('mode', 'Analysis', 'derivative', [['derivative', 'Derivative'], ['integral', 'Integral'], ['limit', 'Function limit'], ['series', 'Series'], ['curve', 'Curve analysis'], ['multivar', 'Multivariable']],
      'What to work out: a derivative, an integral, a limit, a series (a sum, a Taylor series or a Fourier series), a full curve analysis, or a multivariable operation (partial derivatives, gradient, Hessian, Jacobian, divergence, curl, a double integral …). Each choice has its own settings, and the settings of the others are kept, just hidden.'),
    { ...num('fn', 'Expressions', 1, 1, Infinity, 1, 'How many expressions the module holds: any number, 1 or more. Each one gets its own pin (ƒ₁, ƒ₂ …). Use the + and − buttons on the module or type a number here. Removing an expression removes its pin and its text.'), pin: false, hideRange: true },
  ];
  for (let k = 1; k <= nf; k++) {
    // The pin of each expression takes an NES object (type nes), not text.
    // The variable the analysis works on (x, t, what it differentiates by, n in a sum, the variables of a multivariable analysis) is never replaced by the value
    // of a variable of the same name: d/dx x² is 2x whatever x is in a Variables module. Evaluating at a value is what Point x (and the bounds) are for.
    list.push({ ...txt(`f${k}`, `ƒ${SUB(k)}(x)`, k === 1 ? 'x^3 - 3x' : '', `Expression ƒ${SUB(k)}. ${FN_DOC}`, { maxLength: 400, placeholder: 'y = sin(x)' }), pinType: 'nes', nesKey: `nf${k}`, noVars: calcOwnVars(p) } as ParamDef);
    list.push({ ...txt(`nf${k}`, `ƒ${SUB(k)} structure`, '', 'The structured form (NES) of this expression, kept next to the text. Only used while it agrees with the text.', { maxLength: 100000 }), hidden: true });
  }
  list.push({ ...num('pn', 'Parameters', 0, 0, Infinity, 1, 'How many named parameters the module holds: any number, 0 or more. A parameter is a number with a name (a, b, c …) that every expression can use and that a signal can change while the program runs. Use the “p” buttons on the module or type a number here. Removing a parameter removes its pins.'), pin: false, hideRange: true });
  for (let k = 1; k <= np; k++) {
    list.push(txt(`pn${k}`, `Name of parameter ${k}`, defaultParamName(k), `The name of parameter ${k}: letters, digits and _, starting with a letter. Use it in your expressions, like a*x^2. Names such as x, t, pi or sin are already taken.`, { maxLength: 20 }));
    list.push(num(`pv${k}`, `Value of parameter ${k}`, 1, -1e9, 1e9, 0.1, `The number that parameter ${k} stands for in every expression.`));
  }
  list.push(
    // the 2D / 3D view: set by the 2D/3D button on the module, kept with the module, never a pin of its own
    { ...sel('dim', 'Graph', '2d', [['2d', '2D'], ['3d', '3D']], 'Whether the graph is drawn flat (2D, y against x) or as surfaces z = ƒ(x, y) (3D). Changed with the 2D/3D button on the module; the expressions and settings are kept when you switch.'), hidden: true },
    when(dim3, num('res', 'Grid resolution', 40, 8, 200, 4, 'How many grid lines the 3D surfaces have in each direction. More is smoother and slower.')),
    when(m('multivar'), sel('mv', 'Operation', 'gradient', MV_OPTIONS, 'The multivariable operation. The expressions ƒ₁, ƒ₂ … are functions of the variables below; for the divergence and the curl they are the components of a vector field, for the Jacobian they are the components of a vector function.')),
    when(m('multivar'), txt('mvars', 'Variables', 'x, y', 'The names of the variables, in order, separated by commas: x, y or x, y, z. Parameters can’t share their names.', { maxLength: 60 })),
    when(m('multivar'), txt('pt', 'Point', '1, 1', 'The point where results are evaluated: one number per variable, for example 1, 2.', { maxLength: 80 })),
    when(m('multivar') && mvOp === 'directional', txt('dir', 'Direction', '1, 1', 'The direction of the derivative: one number per variable. It is scaled to length 1.', { maxLength: 80 })),
    when(m('multivar') && mvOp === 'partial', txt('mwrt', 'Differentiate by', 'x, y', 'The variables to differentiate by, in order: x, y is the mixed partial derivative ∂²ƒ/∂x∂y; x, x, y is ∂³ƒ/∂x²∂y.', { maxLength: 80 })),
    when(m('derivative', 'integral', 'series'), sel('show', 'Draw', 'both', [['both', 'Function and result'], ['result', 'Result only'], ['function', 'Function only']],
      'What goes on the graph: the function and its result, only the result, or only the function. Pick “Result only” if you want another Calculus Engine or a Meter to work with just the result.')),
    num('xMin', 'x min', -4, -1e6, 1e6, 0.1, 'The left edge of the graph, and the stretch of x the curve analysis looks at. If an Equation is connected, its range is used instead.'),
    num('xMax', 'x max', 4, -1e6, 1e6, 0.1, 'The right edge of the graph. It has to be greater than x min. If an Equation is connected, its range is used instead.'),
    bol('yAuto', 'Auto y range', true, 'Fits the vertical range to the curves (ignoring asymptotes). Off uses y min and y max instead.'),
    num('yMin', 'y min', -10, -1e6, 1e6, 0.1, 'The bottom edge of the graph when Auto y range is off.'),
    num('yMax', 'y max', 10, -1e6, 1e6, 0.1, 'The top edge of the graph when Auto y range is off.'),
    num('samples', 'Samples', 200, 20, 2000, 10, 'How many points to work out for each curve. More points make smoother curves.'),
    { ...num('target', 'Output expression', 1, 1, Infinity, 1, 'Which expression’s result goes to the Value output (1 is ƒ₁). The Values output lists the results of all of them.'), hideRange: true },
    when(m('derivative') || (m('series') && kind !== 'sum') || m('curve'), num('at', 'Point x', 0, -1e6, 1e6, 0.1, 'The x where the result is worked out: the value of the derivative, of the curve, or of the Taylor or Fourier series.')),
    // derivative
    when(m('derivative'), num('order', 'Order', 1, 1, 10, 1, 'Which derivative you want: 1 is the first, 2 the second, and so on: there is no highest order.')),
    when(m('derivative'), txt('wrt', 'Differentiate by', 'x', 'What to differentiate with respect to: x, t, or the name of a parameter (for a partial derivative).', { maxLength: 20 })),
    when(m('derivative'), bol('tangent', 'Tangent line', false, 'Also draw the tangent line to each function at the point x.')),
    // integral
    when(m('integral'), txt('lower', 'Lower bound', '0', 'The lower bound: a number, an expression of the parameters like pi/2, or -inf for an improper integral.', { maxLength: 40 })),
    when(m('integral'), txt('upper', 'Upper bound', '1', 'The upper bound: a number, an expression of the parameters like pi/2, or inf for an improper integral.', { maxLength: 40 })),
    when(m('integral'), sel('method', 'Method', 'adaptive', [['adaptive', 'Adaptive (Gauss–Kronrod)'], ['simpson', 'Simpson’s rule'], ['trapezoid', 'Trapezoid rule'], ['midpoint', 'Midpoint rule']],
      'How the definite integral is computed. The adaptive rule is the most accurate and copes with improper integrals. The others are the classic fixed-step rules, and they use the number of intervals below.')),
    when(m('integral'), num('intervals', 'Intervals', 100, 2, 100000, 1, 'How many equal steps the Simpson, trapezoid and midpoint rules use. The adaptive rule ignores it.')),
    // limit
    when(m('limit'), txt('to', 'x approaches', '0', 'The point x heads towards: a number, an expression of the parameters, or inf / -inf for a limit at infinity.', { maxLength: 40 })),
    when(m('limit'), sel('side', 'Side', 'both', [['both', 'Both sides'], ['left', 'From the left'], ['right', 'From the right']], 'Which side to approach from. For a two-sided limit to exist, both sides have to agree.')),
    // series
    when(m('series'), sel('kind', 'Series', 'sum', [['sum', 'Sum of terms'], ['taylor', 'Taylor series'], ['fourier', 'Fourier series']],
      'Either a sum of terms Σ ƒ(n) written in n, the Taylor polynomial of the function around a point, or its Fourier series on a symmetric interval.')),
    when(m('series') && kind === 'sum', num('start', 'First n', 1, -1e6, 1e6, 1, 'The first value of n in the sum. The expression is the general term, written in n.')),
    when(m('series') && kind === 'sum', num('terms', 'Terms', 100, 2, 20000, 1, 'How many terms to add. An infinite series is also estimated beyond them.')),
    when(m('series') && kind === 'sum', bol('infinite', 'Infinite series', true, 'On: treat the sum as infinite, test whether it converges and estimate its value. Off: add up exactly the terms given.')),
    when(m('series') && kind === 'taylor', num('center', 'Centre a', 0, -1e6, 1e6, 0.1, 'The point the Taylor polynomial is built around (a = 0 gives a Maclaurin series).')),
    when(m('series') && kind === 'taylor', num('degree', 'Degree', 5, 0, 16, 1, 'The highest power in the Taylor polynomial.')),
    when(m('series') && kind === 'fourier', num('halfPeriod', 'Half period L', Math.PI, 0.001, 1e6, 0.1, 'The Fourier series is built on the interval from −L to L and repeats with period 2L.')),
    when(m('series') && kind === 'fourier', num('harmonics', 'Harmonics', 5, 1, 60, 1, 'How many sine and cosine pairs the Fourier series has.')),
  );
  // Written last so every other setting pin keeps its place.
  list.push(bol('showExpr', 'Show expressions', true, 'Writes each expression being worked out, with its result, on the module to the right of the graph. Off: the graph alone, on the narrower module.'));
  list.push(sel('view', 'View', 'all', [['all', 'Graph, expressions and results'], ['graph', 'Graph only'], ['expr', 'Expressions only'], ['result', 'Results only']],
    'What the module shows on its face: everything (the graph with the expressions and their results), the graph alone, the expressions alone, or the results alone. Changed with the view button on the module. The outputs are not affected. With Show expressions off, “everything” is the graph alone.'));
  return list;
}

/** Everything the analysis needs, read from the settings in effect. */
function specOf(c: { str(k: string): string; num(k: string): number; bool(k: string): boolean; params: Params }, eq: EquationData | undefined, pinned: (k: string) => boolean): CalcSpec {
  const p = c.params;
  const nf = calcExprCount(p), np = calcParamCount(p);
  const exprs = eq ? eq.exprs.slice() : Array.from({ length: nf }, (_, k) => c.str(`f${k + 1}`));
  const params = Array.from({ length: np }, (_, k) => ({ name: c.str(`pn${k + 1}`), value: c.num(`pv${k + 1}`) }));
  // An Equation that is connected supplies the expressions and the plot range, unless a setting pin is driving that setting.
  const win = (key: 'xMin' | 'xMax' | 'yMin' | 'yMax' | 'yAuto' | 'samples') => (eq && !pinned(key) ? eq[key] : undefined);
  return {
    mode: calcMode(p), exprs, params,
    show: c.str('show') as CalcSpec['show'],
    xMin: (win('xMin') as number | undefined) ?? c.num('xMin'), xMax: (win('xMax') as number | undefined) ?? c.num('xMax'),
    samples: (win('samples') as number | undefined) ?? c.num('samples'),
    t: 0, target: c.num('target'), at: c.num('at'), order: c.num('order'), wrt: c.str('wrt'), tangent: c.bool('tangent'),
    lower: c.str('lower'), upper: c.str('upper'), method: c.str('method') as CalcSpec['method'], intervals: c.num('intervals'),
    to: c.str('to'), side: c.str('side') as CalcSpec['side'],
    kind: c.str('kind') as CalcSpec['kind'], start: c.num('start'), terms: c.num('terms'), infinite: c.bool('infinite'),
    center: c.num('center'), degree: c.num('degree'), halfPeriod: c.num('halfPeriod'), harmonics: c.num('harmonics'),
  };
}

/** The size both Engines are drawn at. Their setting pins sit on the left edge, PIN_SPACING apart, and the Calculus Engine has the most of
 *  them (16 by default: 17 × 24 = 408 px), so that sets the height; the Linear Algebra Engine takes the same size so that the two read as one
 *  kind of node. A pin never moves: more pins (more expressions, more matrices) grow a node past this size, as they always did. */
export const ENGINE_W = 228;
export const ENGINE_DIM = { w: ENGINE_W, h: 408 };
/** The Calculus Engine's square shape (its shape button): the longer side of ENGINE_DIM on both sides. The graph nodes take exactly this square. */
export const ENGINE_SQUARE = { w: Math.max(ENGINE_DIM.w, ENGINE_DIM.h), h: Math.max(ENGINE_DIM.w, ENGINE_DIM.h) };
/** The Linear Algebra Engine has far fewer setting pins than the Calculus Engine, so it does not need to be as tall: same width, a shorter face. */
export const LINALG_DIM = { w: ENGINE_W, h: 324 };

const calculus: ModuleDef = {
  type: 'engine-calculus', name: 'Calculus', caption: 'Calculus Engine', category: 'Engines', family: 'engine', glyph: 'f′', size: 'square', squarable: true, source: true,
  // The shared Engine size (see ENGINE_DIM); the narrow module comes back when the View is “graph” alone.
  dim: ENGINE_DIM, dimFor: (p) => (calcView(p) === 'graph' ? { w: SIZES.square.w, h: SIZES.square.h } : undefined),
  keywords: 'calculus derivative differentiate slope tangent integral antiderivative area limit series sum taylor maclaurin fourier convergence curve analysis extrema maxima minima inflection asymptote roots equation expression parameter math engine',
  inputs: [inp('eq', 'NES', 'nes', 'An NES object: the NES output of an Equation node, or of another Calculus Engine. While it’s connected, its expressions and its x and y range replace the ones set here.', 'top', true)],
  outputs: [
    out('eq', 'NES', 'nes', 'The functions and their results as an NES object (the expressions, the plot range and the time). Connect it to a Meter to draw the graph, or to another Calculus Engine to keep working on it.', 'bottom'),
    out('value', 'Value', 'num', 'The number the analysis finds for the Output expression: the derivative at the point, the definite integral, the limit, the sum or the series’ value, or the curve’s value at the point. If there’s no such number (a limit that doesn’t exist, a series that diverges), nothing is sent.', 'right'),
    out('values', 'Values', 'data', 'The same number for every expression, as a list in the same order as the expressions. If an expression has no such number, you get null.', 'right'),
    out('report', 'Report', 'text', 'The whole analysis written out line by line: the result for every expression, including what the curve analysis finds (intercepts, extrema, inflection points, asymptotes, intervals).', 'right'),
    out('result', 'Result', 'text', 'The result of each expression written out as an expression, one per line: the derivative, the antiderivative, the Taylor or Fourier polynomial, or the limit.', 'right'),
  ],
  params: calculusParams({}, true),
  dynamicParams: (p) => calculusParams(p),
  run(c) {
    const raw = c.has('eq') ? c.get('eq') : undefined;
    if (c.has('eq') && !isEquation(raw)) { c.view({}); return c.fail('The NES pin needs an NES object: connect the NES output of an Equation node or of another Calculus Engine.'); }
    const eq = raw as EquationData | undefined;
    const spec = specOf(c, eq, (k) => c.has('p:' + k));
    spec.t = eq ? eq.t : c.time / 1000;
    const dim3 = c.str('dim') === '3d';
    const sources: Source[] = eq
      ? eq.exprs.map((src, i) => ({ src, nes: eq.nes?.[i] }))
      : Array.from({ length: calcExprCount(c.params) }, (_, k) => ({ src: c.str(`f${k + 1}`), nes: decodeRows(c.str(`f${k + 1}`), c.str(`nf${k + 1}`))[0] }));
    const yAuto0 = eq && !c.has('p:yAuto') ? eq.yAuto : c.bool('yAuto');
    const win = { xMin: spec.xMin, xMax: spec.xMax, yMin: yAuto0 ? spec.xMin : (eq && !c.has('p:yMin') ? eq.yMin : c.num('yMin')), yMax: yAuto0 ? spec.xMax : (eq && !c.has('p:yMax') ? eq.yMax : c.num('yMax')) };
    let r: ReturnType<typeof analyze>;
    if (spec.mode === 'multivar') {
      try {
        const mv = analyzeMulti({ op: MV_OPS.includes(c.str('mv') as MvOp) ? (c.str('mv') as MvOp) : 'gradient', sources, params: spec.params, vars: c.str('mvars'), point: c.str('pt'), dir: c.str('dir'), wrt: c.str('mwrt'), t: spec.t, window: win });
        r = { curves: [], values: mv.values, value: mv.value, exprs: mv.exprs, rows: mv.rows, usesT: false, short: mv.short };
      } catch (e) { c.view({}); return c.fail(e instanceof Error ? e.message : String(e)); }
    } else {
      r = analyze(spec);
      // In 3D the surfaces are the point: an analysis that is written for a single variable may fail without stopping them.
      if (r.error && dim3) { c.warn(r.error); r = { curves: [], values: [], value: null, exprs: [], rows: [], usesT: false, short: '' }; }
      else if (r.error) { c.view({}); return c.fail(r.error); }
    }
    let surf: ReturnType<typeof buildSurfaces> | undefined;
    if (dim3) {
      try { surf = buildSurfaces(sources, spec.params, win, c.num('res'), spec.t); } catch (e) { c.view({}); return c.fail(e instanceof Error ? e.message : String(e)); }
      if (surf.invalid > 0) c.warn('Parts of the surface are undefined or run off to infinity; they are left as gaps.');
    }
    // The Meter reads equations with the Equation node's parser, which has no n! and no parameters: results it cannot read stay off the graph.
    const sumMode = spec.mode === 'series' && spec.kind === 'sum';
    const drawn0 = r.curves.map((s) => (sumMode ? s.replace(/\bn\b/g, 'x') : s)).filter((s) => compileExpr(s).ok);
    // In 3D and in the multivariable mode the Equation output carries the functions themselves.
    const drawn = drawn0.length || !(dim3 || spec.mode === 'multivar') ? drawn0 : sources.map((x) => x.src).filter((x) => x.trim() !== '');
    if (drawn0.length < r.curves.length) c.warn('Some results can’t be drawn on a graph, but they’re still in the Report and Result outputs.');
    const yAuto = eq && !c.has('p:yAuto') ? eq.yAuto : c.bool('yAuto');
    const data: EquationData | undefined = drawn.length ? {
      kind: 'nes', exprs: drawn, nes: drawn.map((s) => fromPlain(s).row), xMin: spec.xMin, xMax: spec.xMax,
      yMin: eq && !c.has('p:yMin') ? eq.yMin : c.num('yMin'), yMax: eq && !c.has('p:yMax') ? eq.yMax : c.num('yMax'), yAuto,
      samples: spec.samples, t: spec.t,
    } : undefined;
    const plot = data && !dim3 && spec.mode !== 'multivar' ? samplePlot(data) : undefined;
    c.emit('eq', data);
    c.emit('value', r.value ?? undefined);
    c.emit('values', r.values);
    c.emit('report', r.rows.map((row) => { const t = rowText(row); return t.label ? `${t.label}: ${t.value}` : t.value; }).join('\n'));
    c.emit('result', r.exprs.filter(Boolean).join('\n') || undefined);
    const vw = calcView(c.params);
    const parts = vw === 'graph' ? undefined : calcShowParts(spec, c.str('mv'), sources, r);
    c.view({ plot: plot && plot.ok ? plot.plot : undefined, surf, dim: dim3 ? '3d' : '2d', short: r.short, rows: r.rows, mode: spec.mode, count: r.values.length, show: parts?.full, showL: parts?.lhs, showR: parts?.rhs, showRel: parts?.rel });
    if (r.usesT) c.wake(c.tickMs);
  },
  doc: {
    summary: 'All of calculus in one module: derivatives, integrals, limits, series and curve analysis, for as many expressions and parameters as you like.',
    runtime: 'This module holds a list of expressions (ƒ₁, ƒ₂ …) and a list of named parameters (a, b, c …). Both lists can grow as long as you want. Hover over or select the module and use the + and − buttons to add or remove an expression (the ƒ buttons) or a parameter (the p buttons). Every expression, parameter name and parameter value is a setting with its own pin, like any other setting. The Analysis setting picks the topic. Derivative: exact symbolic derivatives of any order, with respect to x, t or a parameter, with the value at a point and an optional tangent line. Integral: a closed-form antiderivative when one is known, and the definite integral by adaptive Gauss–Kronrod (improper bounds included) or by Simpson, trapezoid or midpoint steps. Limit: two-sided and one-sided limits at a point or at infinity. It tells you when the limit is infinite or doesn’t exist. Series: a sum of terms with its convergence test and estimated value, the Taylor polynomial about any point, or the Fourier series on −L…L. Curve analysis: domain gaps, symmetry, intercepts, local maxima and minima, inflection points, vertical, horizontal and slant asymptotes, where the curve rises, falls and bends, plus the area and arc length over the window. The face is a graph like a Meter’s, with the latest number in the title row. The Equation output carries the functions and their results, so a Meter can draw them. Connect an Equation to the Equation pin and it replaces the typed expressions and the plot range. Expressions that use t are recomputed every tick.',
    errors: [
      'An expression that can’t be parsed gives an error that names the problem.',
      'A parameter whose name is empty, repeated or already taken (x, t, pi, sin…) gives an error.',
      'A bound or limit point that isn’t a number gives an error.',
      'A function with no closed-form derivative (min, max, clamp, n!) is differentiated numerically, up to the fourth order.',
      'If a limit doesn’t exist, a series diverges or an integral doesn’t converge, nothing is sent to Value, and the Report tells you why.',
    ],
    examples: ['x^3 - 3x with Curve analysis: roots at 0 and ±√3, a maximum at −1, a minimum at 1, an inflection point at 0.', 'sin(x)/x with Limit, x approaches 0: the limit is 1.', '1/n^2 with Series, Sum of terms: converges to π²/6.', 'a*exp(-b*x) with two parameters and Integral from 0 to inf: a/b.', 'Wire an Equation node to the Equation pin, then the Equation output to a Meter, and you’ll see the derivative drawn next to the function.'],
  },
};

// ---- Linear Algebra Engine ------------------------------------------------------------------------------------------------------------------------
// Holds any number of named matrices and vectors (each one a setting that is edited with NES cells, and each one with a setting pin of its own),
// applies one operation to them (a matrix operation or a vector operation: the Operation type setting), and reports the result exactly
// (rational arithmetic) or, where it has to, approximately. Like the Calculus Engine it has a shape button, and it has the same size.

export const laItemCount = (p: Params) => clampCount(p.mn, 1, Infinity, 2);
export const laItems = (p: Params): Item[] => Array.from({ length: laItemCount(p) }, (_, k) => readItem(p[`m${k + 1}`]) ?? defaultItem(k + 1));
export const laOp = (p: Params): LaOp => (LA_OPS.some(([v]) => v === p.op) ? (p.op as LaOp) : 'det');
/** Matrix operations (the default) or vector operations. */
export const laCat = (p: Params): 'matrix' | 'vector' => (p.cat === 'vector' ? 'vector' : 'matrix');
/** The topic of the vector operations, and the operation inside it. */
export const laVecGroup = (p: Params) => VEC_GROUPS.find((g) => g.id === p.vgroup) ?? VEC_GROUPS.find((g) => g.id === vecGroupOf(p.vop)) ?? VEC_GROUPS[0];
export const laVecOp = (p: Params): VecOpDef => { const g = laVecGroup(p); return g.ops.find((x) => x.id === p.vop) ?? g.ops[0]; };

/** What the face writes for the operation in effect: the operation with its operands, and `main` (the result) when it has run. */
export function laShowFor(p: Params, items: Item[], main?: Row): ReturnType<typeof laShow> {
  const pick = (k: unknown, d: number) => items.find((x) => x.name === k) ?? items[d] ?? items[0];
  if (laCat(p) === 'vector') {
    const d = laVecOp(p), vecs = items.filter(isVecItem);
    const set = d.need === 'setT' ? vecs.filter((v) => v.name !== p.a) : vecs;
    const fun = d.id === 'vfdiff' || d.id === 'vfint' ? String(p.vfun ?? '') : String(p.ffun ?? '');
    return vecShow(d, { a: pick(p.a, 0), b: pick(p.b, 1), c: pick(p.c, 2), d: pick(p.d, 3), set }, String(p.s ?? ''), fun, main);
  }
  const op = laOp(p);
  return laShow(op, pick(p.a, 0), pick(p.b, 1), String(p.s ?? ''), main);
}

const SCALAR_OPS: LaOp[] = ['scalar', 'power'];
const VEC_FUN_DOC = 'The components of the vector function r(t), separated by commas (or one per line), written in the variable below: cos(t), sin(t), t.';

function linalgParams(p: Params, all = false): ParamDef[] {
  const items = laItems(p), names = items.map((i) => i.name);
  const cat = laCat(p), vector = cat === 'vector';
  const op = laOp(p), grp = laVecGroup(p), vdef = laVecOp(p);
  const when = (on: boolean, d: ParamDef): ParamDef => (all || on ? d : { ...d, hidden: true });
  const vnames = items.filter(isVecItem).map((i) => i.name);
  // Vector operations offer the vectors as operands; matrix operations offer everything (as they always did).
  const pool = vector && vnames.length ? vnames : names;
  const opts = (list: string[]): [string, string][] => list.map((n) => [n, n]);
  const uses = (k: 'a' | 'b' | 'c' | 'd') => (vector ? vecUses(vdef, k) : k === 'a' || (k === 'b' && NEEDS_B.includes(op)));
  const vset = (key: string) => vector && vecUsesSetting(vdef, key);
  const list: ParamDef[] = [
    sel('cat', 'Operation type', 'matrix', [['matrix', 'Matrix operations'], ['vector', 'Vector operations']],
      'Which kind of operation to work out: a matrix operation (determinant, inverse, rank, decompositions, powers …) or a vector operation (sums, products, angles, projections, spans, lines and planes, vector calculus …). The settings of the other kind are kept, just hidden.'),
    when(!vector, sel('op', 'Operation', 'det', LA_OPS.map(([v, l]) => [v, l] as [string, string]), 'What to work out. Each operation says in its result whether it was computed exactly (rational numbers, no rounding) or approximately (floating point).')),
    when(vector, sel('vgroup', 'Vector topic', 'basic', VEC_GROUPS.map((g) => [g.id, g.label] as [string, string]), 'The family of vector operations: basic operations, products, angles and geometry, linear combinations and span, linear independence, projections and distances, lines and planes, advanced operations, or numerical tools.')),
    when(vector, sel('vop', 'Vector operation', grp.ops[0].id, grp.ops.map((x) => [x.id, x.label] as [string, string]), 'What to work out with the vectors. Operations on a set of vectors (span, independence, basis …) use every vector of the module; the ones marked “A and the other vectors” take A as the target and the others as the basis or subspace. Each result says whether it was computed exactly or approximately.')),
    { ...num('mn', 'Matrices and vectors', 2, 1, Infinity, 1, 'How many matrices and vectors the module holds: any number, 1 or more. Each one has a setting pin of its own. Add, remove, resize and edit them in the Matrices and vectors section of the inspector, or with the M and v buttons on the module.'), hideRange: true },
  ];
  items.forEach((it, k) => {
    list.push({ ...txt(`m${k + 1}`, `Matrix ${k + 1}`, writeItem(defaultItem(k + 1)), `The entries of ${it.name}: every entry is an NES expression (a number, a fraction, √2, π …).`, { maxLength: 4000000 }), hidden: true } as ParamDef);
    // One setting pin for each matrix or vector: it takes an NES object (or a list of numbers) and replaces the entries of that matrix or vector while it is connected.
    list.push({
      ...txt(`pm${k + 1}`, tr(it.vec ? '{name} (vector)' : '{name} (matrix)', { name: it.name }), '', `The entries of ${it.name} as an NES object (the NES output of a Matrix or Vector node, or of another Linear Algebra Engine), or a list of rows of numbers (a matrix) or of numbers (a vector). While it is connected, it replaces the entries typed in the inspector.`, { maxLength: 4000000 }),
      pinType: 'nes', hidden: true, compatibility: true,
    } as ParamDef);
  });
  list.push(
    when(uses('a'), sel('a', 'Operand A', pool[0], opts(pool), 'The matrix or vector the operation works on (the first operand). A connected A pin replaces its entries.')),
    when(uses('b'), sel('b', 'Operand B', pool[1] ?? pool[0], opts(pool), 'The second operand: the matrix to add, subtract or multiply by, the right-hand side b of A x = b, the vector to project, or the vector to express in the basis A. A connected B pin replaces its entries.')),
    when(uses('c'), sel('c', 'Operand C', vector && vdef.need === 'abM' ? names[0] : pool[2] ?? pool[0], vector && vdef.need === 'abM' ? opts(names) : opts(pool), 'The third operand: the third vector of a triple product or of a plane through three points, the direction or normal of a line or plane, the second line’s point, or the matrix G of a general inner product.')),
    when(uses('d'), sel('d', 'Operand D', pool[3] ?? pool[0], opts(pool), 'The fourth operand: the second line’s direction, or the second plane’s normal.')),
    when((!vector && SCALAR_OPS.includes(op)) || vset('s'), txt('s', 'Scalar', '2', 'The number to multiply by or divide by (or, for a matrix power, the whole-number exponent): an integer, a fraction like 1/3, a decimal, or an expression.', { maxLength: 60 })),
    when(!vector && op === 'rowop', txt('rowops', 'Row operations', 'swap 1 2\nadd 2 1 -3', 'One operation per line, applied in order to operand A, with exact numbers: “swap 1 2” exchanges rows 1 and 2; “scale 2 1/3” multiplies row 2 by 1/3; “add 2 1 -3” adds −3 times row 1 to row 2.', { multiline: true, maxLength: 4000 })),
    bol('exact', 'Exact arithmetic', true, 'On: entries that are rational numbers are computed with exact fractions (no rounding). Entries such as π or √2 always make the operation approximate. Off: everything is computed in floating point.'),
  );
  // The 2D / 3D view of the vectors: set by the 2D/3D button on the module, kept with the module, never a pin of its own
  list.push({ ...sel('dim', 'Graph', '2d', [['2d', '2D'], ['3d', '3D']], 'Whether the vectors of the operation (its operands and its result) are drawn on a plane (2D) or in space (3D), as arrows from the origin. Changed with the 2D/3D button on the module.'), hidden: true });
  // Written after the settings above so every pin that existed before keeps its place.
  list.push(
    when(vset('vc'), txt('vc', 'Coefficients', '2, -1', 'The coefficients, separated by commas: two for a linear combination of A and B (a, b), or one weight for every vector of a weighted sum, in the order of the vectors in the module.', { maxLength: 400 })),
    when(vset('vp'), txt('vp', 'Exponent p', '3', 'The exponent p of the p-norm: a number of at least 1, or inf for the largest component.', { maxLength: 20 })),
    when(vset('vw'), txt('vw', 'Weights', '1, 2', 'The positive weights of a weighted inner product, one per component, separated by commas.', { maxLength: 400 })),
    when(vset('vang'), num('vang', 'Angle (degrees)', 90, -36000, 36000, 15, 'The angle of the rotation, in degrees: counter-clockwise in 2D, and about the axis B (right-hand rule) in 3D.')),
    when(vset('vfun'), txt('vfun', 'Vector function r(t)', 'cos(t), sin(t), t', VEC_FUN_DOC, { maxLength: 400 })),
    when(vset('vt'), txt('vt', 'Parameter', 't', 'The name of the parameter of the vector function (a letter, usually t).', { maxLength: 12 })),
    when(vset('vt0'), txt('vt0', 'Point t₀', '0', 'The value of the parameter where the derivative is evaluated.', { maxLength: 40 })),
    when(vset('vlo'), txt('vlo', 'Lower bound', '0', 'The lower bound of the integral of the vector function.', { maxLength: 40 })),
    when(vset('vhi'), txt('vhi', 'Upper bound', '1', 'The upper bound of the integral of the vector function.', { maxLength: 40 })),
    when(vset('ffun'), txt('ffun', 'Field components', 'x*y, y*z, z*x', 'The components of the field, separated by commas (or one per line), written in the variables below. A scalar field (for the gradient) is one expression; a vector field (divergence, curl) has one component per variable; the Jacobian takes the components of a vector function.', { maxLength: 400 })),
    when(vset('vvars'), txt('vvars', 'Variables', 'x, y, z', 'The names of the variables, in order, separated by commas: x, y or x, y, z.', { maxLength: 60 })),
    when(vset('vpt'), txt('vpt', 'Point', '1, 1, 1', 'The point where the result is evaluated: one number per variable, for example 1, 2, 3.', { maxLength: 80 })),
    when(vector, bol('steps', 'Show steps', true, 'Writes the derivation of a vector operation step by step in the result. Off: the result lines alone.')),
  );
  return list;
}

const plotComps = (cells: Item['cells']): number[] | null => { try { return cells.map((x) => floatOfRow(x)); } catch { return null; } };

const linalg: ModuleDef = {
  type: 'engine-linalg', name: 'Linear Algebra', caption: 'Linear Algebra Engine', category: 'Engines', family: 'engine', glyph: 'A·x', size: 'square', squarable: true, source: true,
  // The same width as the Calculus Engine (see ENGINE_W), and as tall as its own pins and content need (LINALG_DIM): the operation is written out with its matrices, and a vector is drawn above it.
  dim: LINALG_DIM,
  keywords: 'linear algebra matrix vector determinant inverse rank rref echelon gauss eigenvalue eigenvector decomposition svd lu qr least squares null space span basis projection gram schmidt transpose dot cross product norm angle plane line orthogonal independence cholesky kronecker pseudo-inverse',
  inputs: [
    inp('a', 'Matrix A', 'nes', 'A matrix or vector as an NES object (the NES output of a Matrix or Vector node, or of another Linear Algebra Engine). A list of rows of numbers is read as a matrix, a list of numbers as a vector. It replaces the entries of the matrix chosen as operand A. A vector is drawn in 2D or 3D.', 'top', true),
    inp('b', 'Matrix B', 'nes', 'A matrix or vector as an NES object, read like the A pin. It replaces the entries of the matrix chosen as operand B. A vector is drawn in 2D or 3D.', 'top', true),
  ],
  outputs: [
    out('result', 'Result', 'data', 'The result as a Matrix or Vector of the Base Data section (a list of rows of numbers, or a list of numbers). Exact fractions become the nearest double here.', 'bottom'),
    out('eq', 'NES', 'nes', 'The result as an NES object: a matrix, a vector or a number. Exact results keep their fractions.', 'bottom'),
    out('value', 'Value', 'num', 'The number the operation produces: the determinant, trace, rank, the dimension of a space, a norm, a dot product, an angle or a distance.', 'right'),
    out('report', 'Report', 'text', 'The whole result written out line by line, in plain text.', 'right'),
  ],
  params: linalgParams({}, true),
  dynamicParams: (p) => linalgParams(p),
  run(c) {
    const list = laItems(c.params).slice();
    // a setting pin of a matrix or vector replaces its entries while it carries a signal
    for (let k = 0; k < list.length; k++) {
      const key = `p:pm${k + 1}`;
      if (!c.has(key)) continue;
      const it = itemFromData(list[k].name, c.get(key));
      if (!it) { c.view({}); return c.fail(`The pin of ${list[k].name} needs a matrix or a vector (an NES object, a list of rows of numbers, or a list of numbers).`); }
      list[k] = it;
    }
    const put = (pin: string, key: string) => {
      if (!c.has(pin)) return true;
      const want = c.str(key);
      const it = itemFromData(want, c.get(pin));
      if (!it) { c.fail(`The ${pin.toUpperCase()} pin needs a matrix or a vector (an NES object, a list of rows of numbers, or a list of numbers).`); return false; }
      const k = list.findIndex((x) => x.name === want);
      if (k >= 0) list[k] = it; else list.push(it);
      return true;
    };
    if (!put('a', 'a') || !put('b', 'b')) { c.view({}); return; }
    // A matrix entry that references a variable (a name the user accepted from the Variables node) gets the variable's value, exactly, before the
    // operation runs. Only entries are touched, and only scalars go in: a matrix is never forced into an entry, and the operands are not overwritten.
    const unresolvedRefs: string[] = [];
    let followsVars = false;
    for (let k = 0; k < list.length; k++) {
      let changed = false;
      const cells = list[k].cells.map((row) => {
        const r = substituteRefs(row, (name) => c.getVar(name));
        if (r.refs.length) followsVars = true;
        r.skipped.forEach((n) => { if (!unresolvedRefs.includes(n)) unresolvedRefs.push(n); });
        if (r.used.length) changed = true;
        return r.row;
      });
      if (changed) list[k] = { ...list[k], cells };
    }
    if (followsVars) c.watchVars();
    if (unresolvedRefs.length) c.warn(`No usable value for ${unresolvedRefs.join(', ')} from the Variables node (it is missing, or it is not a single number or expression), so ${unresolvedRefs.length > 1 ? 'they are' : 'it is'} left as ${unresolvedRefs.length > 1 ? 'symbols' : 'a symbol'} in the entries.`);
    const cat = laCat(c.params), vdef = laVecOp(c.params);
    const vec: VecSpec | undefined = cat === 'vector' ? {
      op: vdef.id, items: list, a: c.str('a'), b: c.str('b'), c: c.str('c'), d: c.str('d'), scalar: c.str('s'), coeffs: c.str('vc'), p: c.str('vp'), weights: c.str('vw'), angle: c.num('vang'),
      vfun: c.str('vfun'), vt: c.str('vt'), vt0: c.str('vt0'), vlo: c.str('vlo'), vhi: c.str('vhi'), ffun: c.str('ffun'), vvars: c.str('vvars'), vpt: c.str('vpt'), exact: c.bool('exact'), steps: c.bool('steps'),
    } : undefined;
    const opName = laOp(c.params);
    const r = runLinAlg({ op: opName, items: list, a: c.str('a'), b: c.str('b'), scalar: c.str('s'), rowops: c.str('rowops'), exact: c.bool('exact'), cat, vec });
    if (r.error) { c.view({}); return c.fail(r.error); }
    c.emit('result', r.data);
    c.emit('eq', r.main ? nesObject([r.main], objectText([r.main])) : undefined);
    c.emit('value', r.value ?? undefined);
    c.emit('report', r.lines.map((l) => `${l.k ? `${l.k}: ` : ''}${l.row ? toPlain(l.row) : ''}${l.row && l.text ? '  ' : ''}${l.text ?? ''}`).join('\n'));
    // What the face writes: the operation with its matrices in it, and the result. The vectors the operation reads (and the one it gives) are drawn (2D or 3D).
    const pick = (k: string) => list.find((x) => x.name === k) ?? list[0];
    const show = laShowFor({ ...c.params, a: c.str('a'), b: c.str('b') }, list, r.main);
    const operands: Item[] = [];
    const addOperand = (it: Item | undefined) => { if (it && isVecItem(it) && !operands.some((x) => x.name === it.name)) operands.push(it); };
    if (cat === 'vector') {
      const g = (k: 'a' | 'b' | 'c' | 'd') => (vecUses(vdef, k) && !(vdef.need === 'abM' && k === 'c') ? pick(c.str(k)) : undefined);
      if (vdef.need === 'set') list.filter(isVecItem).forEach(addOperand);
      else if (vdef.need === 'setT') { addOperand(g('a')); list.filter((x) => isVecItem(x) && x.name !== c.str('a')).forEach(addOperand); }
      else (['a', 'b', 'c', 'd'] as const).forEach((k) => addOperand(g(k)));
    } else { addOperand(pick(c.str('a'))); if (NEEDS_B.includes(opName)) addOperand(pick(c.str('b'))); }
    const vectors: { name: string; comps: number[]; result?: boolean }[] = [];
    for (const it of operands) { const v = plotComps(it.cells); if (v && v.length) vectors.push({ name: it.name, comps: v }); }
    if (vectors.length && r.main?.length === 1 && isVecNode(r.main[0])) {
      const n = r.main[0], v = plotComps(Array.from({ length: Number(n.a?.r) }, (_, i) => n.s?.[`${i},0`] ?? []));
      if (v && v.length) vectors.push({ name: 'result', comps: v, result: true });
    }
    c.view({ main: r.main, lines: r.lines, short: r.short, approx: r.approx, show, vectors: vectors.length ? vectors : undefined, dim: c.str('dim') === '3d' ? '3d' : '2d', cat });
  },
  doc: {
    summary: 'Matrices, vectors and linear algebra: arithmetic, determinants, inverses, rank, row reduction, linear systems, vector spaces, eigenvalues, decompositions, and a full set of vector operations (products, angles, projections, spans, lines and planes, vector calculus), exact wherever the numbers allow it.',
    runtime: 'The module holds any number of named matrices and vectors, each with a setting pin of its own; every entry is an NES expression, so fractions, roots and π are written the way you would on paper. The Operation type setting picks the kind of work: matrix operations or vector operations. Choose an operation and the operands A and B (and C and D for operations on three or four vectors). Entries that are rational numbers are computed with exact fractions (arbitrary size, no rounding), so determinants, inverses, RREF, null spaces, characteristic polynomials, LU factorisations, exact eigenvalues and eigenvectors, projections, dot and cross products, spans, bases and least squares come out as exact fractions, and norms and angles as exact square roots. QR, singular value decomposition, Cholesky, orthonormal bases and irrational or complex eigenvalues need square roots or iteration, so they are computed in floating point and labelled approximate. Every result is checked against its defining identity (A·A⁻¹ = I, P·A = L·U, Q·R = A, A = P·D·P⁻¹ …) and the check is reported. The vector operations are grouped by topic: basic operations, products, angles and geometry, linear combinations and span, linear independence, projections and distances, lines and planes, advanced operations (norms, inner products, reflections, rotations, Householder matrices, derivatives and integrals of vector functions, gradient, divergence, curl and the Jacobian) and numerical tools. They check dimensions before computing, refuse operations that are undefined (such as normalizing the zero vector) and write their derivation step by step. Entries may be complex (with i) for sums, scalar multiples, the Hermitian dot product, norms and normalization, and symbolic (a letter with no value) for sums, scalar multiples, dot, cross and triple products, Hadamard and outer products and linear combinations. The vectors an operation reads, and the vector it gives, are drawn as arrows from the origin in 2D or 3D, with the same camera as the Calculus Engine’s graph. Connect Matrix or Vector modules to the pin of a matrix or vector (or to A and B) to feed it, and take the result as a Matrix, as an NES object (a structured matrix) or as a Value. Matrices of up to 40,000 entries are accepted.',
    errors: ['A size mismatch (for example multiplying a 2×3 by a 2×3 matrix, or adding vectors of different dimensions) names both sizes.', 'The inverse of a singular matrix, or the determinant or eigenvalues of a non-square one, say why they do not exist.', 'A system with no solution, or with infinitely many, is classified and (for infinitely many) given as a general solution.', 'A defective matrix is reported as not diagonalizable, with its algebraic and geometric multiplicities.', 'An operation that is undefined (normalizing or taking the angle of the zero vector, a cross product outside 3D, a projection onto the zero vector) says why.'],
    examples: ['A = [[4, 1], [2, 3]] with Eigenvalues: λ = 2 and λ = 5, with eigenvectors.', 'A = [[1, 2], [3, 4]] with Inverse: [[−2, 1], [3/2, −1/2]], exactly.', 'A = [[1, 1], [0, 1]] with Diagonalization: not diagonalizable (a repeated eigenvalue with one eigenvector).', 'A = [[1, 0], [1, 1], [1, 2]] and b = (6, 0, 0) with Least squares: x = (5, −3).', 'Vector operations, Cross product of u = (1, 2, 3) and v = (4, 5, 6): (−3, 6, −3), drawn in 3D with the result.', 'Vector operations, Angle between (1, 0) and (1, 1): 45°.'],
  },
};

export const engines: ModuleDef[] = [calculus, linalg];
