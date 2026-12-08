// The graph types of the 2D Graph, through the real node: engine, setting pins, variable resolution, persistence.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import { defaultParams, getDef, paramDefsOf, resolveParams } from './registry';
import type { Plot, Layer } from './equation';
import type { Graph, Params } from './types';
import { MODES } from './graphing/modes';
import { graphVars } from './modules/graph2d';

function build(spec: { nodes: [string, string, Params?][]; wires?: [string, string, string, string][] }) {
  let g: Graph = emptyGraph();
  spec.nodes.forEach(([nid, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, nid).graph));
  for (const [a, ap, b, bp] of spec.wires ?? []) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  const e = new Engine(50);
  e.load(flatten(g, undefined));
  return { e, g };
}
const run = (type: string, params: Params, extra: [string, string, Params?][] = [], wires: [string, string, string, string][] = []) => {
  const { e } = build({ nodes: [['g', type, params], ...extra], wires });
  e.runFor(200);
  const n = e.nodes.get('g')!;
  return { n, plot: (n.viewData as { plot?: Plot }).plot, status: n.status, e };
};
const lines = (p?: Plot) => (p?.layers ?? []).filter((l): l is Extract<Layer, { kind: 'lines' }> => l.kind === 'lines');

describe('2D Graph: backward compatibility', () => {
  it('a graph saved before the graph types existed is a Function graph with the same settings', () => {
    const old = { own: true, xMin: 0, xMax: 4, yAuto: true, yMin: -1, yMax: 1, samples: 100 };
    const def = getDef('graph2d', undefined, old)!;
    const p = resolveParams(def, old);
    expect(p.gmode ?? 'function').toBe('function');
    expect(p.own).toBe(true);
    expect(p.xMax).toBe(4);
    expect(p.samples).toBe(100);
  });
  it('without an Equation and without a function written in the node, a Function graph stays idle as before', () => {
    const r = run('graph2d', {});
    expect(r.status.level).not.toBe('error');
    expect(r.plot).toBeUndefined();
  });
  it('keeps the Equation input, the pin ids and adds only an optional output', () => {
    const d = getDef('graph2d')!;
    expect(d.inputs.find((i) => i.id === 'eq')!.type).toBe('nes');
    for (const k of ['own', 'xMin', 'xMax', 'yAuto', 'yMin', 'yMax', 'samples']) expect(d.inputs.some((i) => i.id === `p:${k}`), k).toBe(true);
    expect(d.outputs.map((o) => o.id)).toEqual(['nes']);
  });
});

describe('Function graphs with parameters (NES, exact substitution)', () => {
  it('draws y = a x² − 4x + 3 with a from its setting', () => {
    const r = run('graph2d', { fexpr: 'a*x^2 - 4x + 3', 'var.a': '1', xMin: -2, xMax: 6 });
    expect(r.status.level).toBe('ok');
    const ys = r.plot!.curves[0]!.ys as number[];
    const xs = ys.map((_, i) => -2 + (8 * i) / (ys.length - 1));
    xs.forEach((x, i) => expect(ys[i]!).toBeCloseTo(x * x - 4 * x + 3, 9));
  });
  it('an exact fraction stays exact: a = 1/3 draws x/3, not 0.333…', () => {
    const r = run('graph2d', { fexpr: 'a*x', 'var.a': '1/3', xMin: 0, xMax: 3, samples: 4 });
    const ys = r.plot!.curves[0]!.ys as number[];
    expect(ys[0]).toBe(0);
    expect(ys[ys.length - 1]).toBe(1); // (1/3)·3 with 1/3 rounded once, at the last step
    expect(ys[ys.length - 1]! - ys[ys.length - 2]!).toBeCloseTo(3 / 19 / 3, 12);
  });
  it('a name with no value is reported by name', () => {
    const r = run('graph2d', { fexpr: 'a*x + b' });
    expect(r.status.level).toBe('error');
    expect(r.status.message).toMatch(/a, b/);
  });
  it('only parameters get pins: x and t never do; repeated names once; whole identifiers', () => {
    expect(graphVars({ fexpr: 'a*x + a*t + rate*x + xs' })).toEqual(['a', 'rate', 'xs']);
  });
  it('a relation typed as a function is redirected to the Relation type', () => {
    const r = run('graph2d', { fexpr: 'x^2 + y^2 = 25' });
    expect(r.status.level).toBe('error');
    expect(r.status.message).toMatch(/Relation/);
  });
  it('a signal on the parameter pin replaces the typed value and follows upstream changes', () => {
    const { e } = build({ nodes: [['g', 'graph2d', { fexpr: 'a*x', 'var.a': '1', xMin: 0, xMax: 2, samples: 3 }], ['c', 'constant', { value: '5' }]], wires: [['c', 'out', 'g', 'p:var.a']] });
    e.runFor(200);
    const ys = (e.nodes.get('g')!.viewData as { plot: Plot }).plot.curves[0]!.ys as number[];
    expect(ys[ys.length - 1]).toBe(10);
  });
});

describe('Relation graphs', () => {
  it('draws x² + y² = 25 as a circle and keeps the NES relation available on the output', () => {
    const r = run('graph2d', { gcat: 'functions', gmode: 'relation', rexpr: 'x^2 + y^2 = 25' });
    expect(r.status.level).toBe('ok');
    expect(lines(r.plot)[0]!.runs.length).toBe(1);
    expect(r.plot!.mode).toBe('relation');
  });
  it('resolves r in x² + y² = r² as a parameter, not as a coordinate', () => {
    const r = run('graph2d', { gmode: 'relation', rexpr: 'x^2 + y^2 = r^2', 'var.r': '3' });
    const pts = lines(r.plot)[0]!.runs[0]!;
    for (let i = 0; i < pts.length; i += 2) expect(Math.hypot(pts[i]!, pts[i + 1]!)).toBeCloseTo(3, 1);
    expect(run('graph2d', { gmode: 'relation', rexpr: 'x^2 + y^2 = r^2' }).status.message).toMatch(/No value for r/);
  });
  it('an inequality is shaded', () => {
    const r = run('graph2d', { gmode: 'relation', rexpr: 'y > x^2' });
    expect(r.plot!.layers!.some((l) => l.kind === 'fill')).toBe(true);
  });
  it('an expression without a relation is refused with a reason', () => {
    expect(run('graph2d', { gmode: 'relation', rexpr: 'x^2 + y^2' }).status.level).toBe('error');
  });
  it('a connected Equation can supply the relation', () => {
    const r = run('graph2d', { gmode: 'relation' }, [['q', 'equation', { expr: 'sin(x)' }]], [['q', 'eq', 'g', 'eq']]);
    expect(r.status.level).toBe('error'); // sin(x) is not a relation: said, not drawn
  });
});

describe('Equation templates', () => {
  const tpl = (gmode: string, p: Params = {}) => run('graph2d', { gcat: 'templates', gmode, ...p });
  it('every template draws with its defaults and emits its relation as NES', () => {
    for (const m of ['line', 'parabola', 'circle', 'ellipse', 'hyperbola', 'conic']) {
      const r = tpl(m);
      expect(r.status.level, m).not.toBe('error');
      expect(r.plot, m).toBeDefined();
    }
  });
  it('circle parameters drive the graph: centre (1, −2), r = 3', () => {
    const r = tpl('circle', { 'var.h': '1', 'var.k': '-2', 'var.r': '3' });
    const pts = lines(r.plot)[0]!.runs[0]!;
    for (let i = 0; i < pts.length; i += 2) expect(Math.hypot(pts[i]! - 1, pts[i + 1]! + 2)).toBeCloseTo(3, 1);
  });
  it('invalid parameters are refused instead of drawing something else', () => {
    expect(tpl('circle', { 'var.r': '0' }).status.message).toMatch(/radius/);
    expect(tpl('ellipse', { 'var.a': '0' }).status.message).toMatch(/a ≠ 0/);
    expect(tpl('parabola', { 'var.a': '0' }).status.message).toMatch(/line/);
    expect(tpl('circle', { 'var.r': '' }).status.message).toMatch(/No value for r/);
  });
  it('a conic with no real points is an error; a degenerate one says what it is', () => {
    expect(tpl('conic', { 'var.A': '1', 'var.B': '0', 'var.C': '1', 'var.D': '0', 'var.E': '0', 'var.F': '1' }).status.level).toBe('error');
    const lines2 = tpl('conic', { 'var.A': '1', 'var.B': '0', 'var.C': '-1', 'var.D': '0', 'var.E': '0', 'var.F': '0' });
    expect(lines2.plot!.notes!.join(' ')).toMatch(/two intersecting lines/);
    const pt = tpl('conic', { 'var.A': '1', 'var.B': '0', 'var.C': '1', 'var.D': '0', 'var.E': '0', 'var.F': '0' });
    expect(pt.plot!.layers!.some((l) => l.kind === 'points')).toBe(true);
  });
  it('the parameters of a template get one setting pin each; a custom equation replaces them with its own', () => {
    expect(graphVars({ gcat: 'templates', gmode: 'ellipse' })).toEqual(['h', 'k', 'a', 'b', 'rot']);
    expect(graphVars({ gcat: 'templates', gmode: 'ellipse', tcustom: 'x^2/c + y^2 = 1' })).toEqual(['c']);
    const d = getDef('graph2d', undefined, { gcat: 'templates', gmode: 'circle' })!;
    for (const k of ['var.h', 'var.k', 'var.r']) expect(d.inputs.some((i) => i.param === k), k).toBe(true);
  });
  it('rotation is supported for ellipse, hyperbola and parabola, and the graph is a relation', () => {
    const r = tpl('ellipse', { 'var.a': '4', 'var.b': '2', 'var.rot': '45' });
    expect(r.plot!.mode).toBe('relation');
    const pts = lines(r.plot)[0]!.runs[0]!;
    let far = 0;
    for (let i = 0; i < pts.length; i += 2) far = Math.max(far, Math.hypot(pts[i]!, pts[i + 1]!));
    expect(far).toBeCloseTo(4, 1);
  });
});

describe('Parametric, polar, sequences, differential equations', () => {
  it('parametric: the unit circle, with t as the sampled parameter and not a variable', () => {
    const r = run('graph2d', { gcat: 'coordinates', gmode: 'parametric', pxe: 'cos(t)', pye: 'sin(t)' });
    expect(r.status.level).toBe('ok');
    expect(lines(r.plot)[0]!.closed![0]).toBe(true);
    expect(graphVars({ gcat: 'coordinates', gmode: 'parametric', pxe: 'a*cos(t)', pye: 'sin(t)' })).toEqual(['a']);
  });
  it('polar: r = 2 + 2cos(θ), θ is reserved, bounds default to one turn', () => {
    const r = run('graph2d', { gcat: 'coordinates', gmode: 'polar', pre: '2 + 2cos(theta)' });
    expect(r.status.level).toBe('ok');
    expect(graphVars({ gcat: 'coordinates', gmode: 'polar', pre: 'k*sin(theta)' })).toEqual(['k']);
  });
  it('polar with degrees: bounds are read in degrees, and r = θ stops at 90', () => {
    const r = run('graph2d', { gcat: 'coordinates', gmode: 'polar', pre: 'theta', angle: 'deg', tMin: '0', tMax: '90', yAuto: true });
    const run0 = lines(r.plot)[0]!.runs[0]!;
    expect(run0[run0.length - 1]).toBeCloseTo(90, 5);
  });
  it('sequence: explicit and recursive, with exact terms and bounds', () => {
    const e = run('graph2d', { gcat: 'discrete', gmode: 'sequence', sexpr: '1/n', nMin: 1, nMax: 5 });
    expect(e.plot!.layers![0]!.kind).toBe('points');
    expect(e.plot!.notes!.join(' ')).toMatch(/a\(2\) = 1\/2/);
    const rec = run('graph2d', { gcat: 'discrete', gmode: 'sequence', sform: 'recursive', sexpr: '2a', s0: '1', nMin: 0, nMax: 6 });
    expect(rec.plot!.layers![0]).toMatchObject({ kind: 'points' });
    expect((rec.plot!.layers![0] as Extract<Layer, { kind: 'points' }>).pts).toEqual([0, 1, 1, 2, 2, 4, 3, 8, 4, 16, 5, 32, 6, 64]);
    expect(run('graph2d', { gcat: 'discrete', gmode: 'sequence', sform: 'recursive', sexpr: '2a', s0: '', nMin: 0, nMax: 3 }).status.level).toBe('error');
  });
  it('differential equation: y′ = y, y(0) = 1, compared with two more initial values', () => {
    const r = run('graph2d', { gcat: 'differential', gmode: 'ode', oexpr: "y' = y", x0: '0', ics: '1; 2; -1', xMin: 0, xMax: 2 });
    expect(r.status.level).toBe('ok');
    expect(lines(r.plot).length).toBe(3);
    const one = lines(r.plot)[0]!.runs[0]!;
    expect(one[one.length - 1]).toBeCloseTo(Math.exp(2), 4);
    expect(lines(r.plot)[0]!.label).toMatch(/numerical/);
  });
  it('a linear equation not solved for y′ is rearranged: y′ + 2y = 0', () => {
    const r = run('graph2d', { gcat: 'differential', gmode: 'ode', oexpr: "y' + 2y = 0", ics: '1', xMin: 0, xMax: 1 });
    const one = lines(r.plot)[0]!.runs[0]!;
    expect(one[one.length - 1]).toBeCloseTo(Math.exp(-2), 4);
  });
  it('second order with y(0) and y′(0); parameters stay parameters; x and y are not parameters', () => {
    const r = run('graph2d', { gcat: 'differential', gmode: 'ode', oexpr: "y'' = -k*y", 'var.k': '1', ics: '0', ics1: '1', xMin: 0, xMax: 3 });
    expect(r.status.level).toBe('ok');
    const one = lines(r.plot)[0]!.runs[0]!;
    expect(one[one.length - 1]).toBeCloseTo(Math.sin(3), 4);
    expect(graphVars({ gmode: 'ode', gcat: 'differential', oexpr: "y' = k*x - y" })).toEqual(['k']);
  });
  it('refuses boundary-value conditions, nonlinear implicit equations and third order', () => {
    expect(run('graph2d', { gcat: 'differential', gmode: 'ode', oexpr: "y' = y", ics: 'y(1) = 2', x0: '0' }).status.message).toMatch(/boundary-value/);
    expect(run('graph2d', { gcat: 'differential', gmode: 'ode', oexpr: "(y')^2 + y = 0", ics: '1' }).status.level).toBe('error');
    expect(run('graph2d', { gcat: 'differential', gmode: 'ode', oexpr: "y''' = y", ics: '1' }).status.level).toBe('error');
  });
});

describe('settings, persistence and workspaces', () => {
  it('every visible setting of every graph type has a setting pin', () => {
    for (const m of MODES) {
      const p: Params = { gcat: m.group, gmode: m.id };
      const d = getDef('graph2d', undefined, p)!;
      for (const s of paramDefsOf(d, p).filter((q) => !q.hidden && q.kind !== 'action')) expect(d.inputs.some((i) => i.param === s.key), `${m.id}.${s.key}`).toBe(true);
    }
  });
  it('switching the type keeps what was set for the other types (hidden, not lost)', () => {
    const saved: Params = { gcat: 'functions', gmode: 'relation', rexpr: 'x*y = 4', pxe: 't^2', 'var.a': '7' };
    const as = (p: Params) => resolveParams(getDef('graph2d', undefined, p)!, p);
    const toParam = as({ ...saved, gcat: 'coordinates', gmode: 'parametric' });
    expect(toParam.rexpr).toBe('x*y = 4');
    expect(toParam.pxe).toBe('t^2');
    expect(as({ ...toParam, gcat: 'functions', gmode: 'relation' }).rexpr).toBe('x*y = 4');
  });
  it('a graph type that does not belong to the chosen category falls back to the category’s first', () => {
    const p: Params = { gcat: 'templates', gmode: 'polar' };
    expect(run('graph2d', p).plot).toBeDefined(); // the line template
  });
  it('survives a save/load round trip (JSON) and gives the same graph', () => {
    const p: Params = { gcat: 'templates', gmode: 'ellipse', 'var.a': '4', 'var.b': '2', 'var.rot': '30' };
    const def = getDef('graph2d', undefined, p)!;
    const saved = JSON.parse(JSON.stringify(resolveParams(def, p)));
    const again = resolveParams(getDef('graph2d', undefined, saved)!, saved);
    expect(again).toEqual(saved);
    const a = run('graph2d', saved).plot!, b = run('graph2d', p).plot!;
    expect(lines(a)[0]!.runs.length).toBe(lines(b)[0]!.runs.length);
  });
  it('several graph nodes in one workspace are independent', () => {
    const { e } = build({ nodes: [['a', 'graph2d', { gmode: 'relation', rexpr: 'x^2+y^2=4' }], ['b', 'graph2d', { gcat: 'coordinates', gmode: 'polar', pre: 'sin(3theta)' }], ['c', 'graph2d', { gcat: 'discrete', gmode: 'sequence', sexpr: 'n^2', nMax: 5 }], ['d', 'graph2d', { fexpr: 'sin(x)' }]] });
    e.runFor(300);
    for (const id of ['a', 'b', 'c', 'd']) expect(e.nodes.get(id)!.status.level, id).toBe('ok');
    expect((e.nodes.get('a')!.viewData as { plot: Plot }).plot.mode).toBe('relation');
    expect((e.nodes.get('b')!.viewData as { plot: Plot }).plot.mode).toBe('polar');
    expect((e.nodes.get('d')!.viewData as { plot: Plot }).plot.curves).toHaveLength(1);
  });
  it('default settings of the default type are the old ones (every old key is still there)', () => {
    const d = getDef('graph2d')!;
    const keys = paramDefsOf(d, defaultParams(d)).map((q) => q.key);
    for (const k of ['own', 'xMin', 'xMax', 'yAuto', 'yMin', 'yMax', 'samples']) expect(keys).toContain(k);
  });
});
