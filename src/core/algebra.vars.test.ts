// The Algebra Engine's variables: detection, the generated setting pins and their lifecycle, resolution against the Variables node, and the
// new Number tools. Everything runs through the real registry, graph and engine (nothing here is a mock of the engine).
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten, sanitizeGraph, setParams } from './graph';
import { getDef, paramDefsOf, resolveParams } from './registry';
import { algAnalysis, algVars } from './modules/algebra';
import * as A from './algebra';
import { fromPlain } from '../nes/convert';
import { encodeRows } from '../nes/store';
import type { Row } from '../nes/model';
import type { Graph, Params } from './types';

/** The settings of an Algebra node for an expression, with the named variables accepted as references to a Variables node (the way the editor stores them). */
function alg(text: string, refs: string[] = [], extra: Params = {}): Params {
  const mark = (row: Row): Row => row.map((n) => (n.t === 'id' && refs.includes(n.v ?? '') ? { ...n, a: { ...(n.a ?? {}), ref: 1 } } : n));
  const rows = text.split('\n').map((l) => mark(fromPlain(l).row));
  const e = encodeRows(rows);
  return { expr: e.text, exprNes: e.json, ...extra };
}
const names = (text: string, extra: Params = {}) => algVars({ expr: text, ...extra });
const pinsOf = (p: Params) => getDef('engine-algebra', undefined, p)!.paramPins!.map((x) => x.param);
const varPins = (p: Params) => pinsOf(p).filter((k) => k?.startsWith('var.'));

function build(nodes: [string, string, Params?][], wires: [string, string, string, string][] = []): Graph {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 400, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  return g;
}
function go(g: Graph, steps = 10) { const e = new Engine(50); e.load(flatten(g)); e.run(steps); return e; }
const text = (e: Engine, id = 'a') => e.out(id, 'text') as string | undefined;
const status = (e: Engine, id = 'a') => e.nodes.get(id)!.status;

describe('variable detection', () => {
  it('finds one, two and many distinct variables', () => {
    expect(names('x + 1')).toEqual(['x']);
    expect(names('x + y')).toEqual(['x', 'y']);
    expect(names('x + y + z')).toEqual(['x', 'y', 'z']);
    expect(names('a*b + c')).toEqual(['a', 'b', 'c']);
    expect(names('x^2 + y^2')).toEqual(['x', 'y']);
    expect(names('sin(x) + cos(y) + z')).toEqual(['x', 'y', 'z']);
    expect(names('p + q + r + s + t + u + v + w')).toHaveLength(8);
  });
  it('counts a repeated variable once', () => {
    expect(names('x + x + y')).toEqual(['x', 'y']);
    expect(names('x*x*x')).toEqual(['x']);
  });
  it('keeps built-in constants, functions and operators out of the list', () => {
    expect(names('pi + e + i + x')).toEqual(['x']);
    expect(names('a/b + c*d - e')).toEqual(['a', 'b', 'c', 'd']); // e is Euler's number
    expect(names('sqrt(x) + ln(y) + abs(z)')).toEqual(['x', 'y', 'z']);
    expect(names('2 + 3')).toEqual([]);
  });
  it('respects identifier boundaries and multi-character names', () => {
    expect(names('max(a, b) + exp(c)')).toEqual(['a', 'b', 'c']);
    expect(names('x1 + x')).toEqual(['x1', 'x']);
    expect(names('x*x1')).toEqual(['x', 'x1']);
    expect(names('rate + 2rate')).toEqual(['rate']);
    expect(names('theta + alpha')).toEqual(['theta', 'alpha']);
    expect(names('x_1 + x_2')).toEqual(['x_1', 'x_2']);
  });
  it('keeps the variables of an expression that is still being typed', () => {
    expect(names('x + y +')).toEqual(['x', 'y']);
    expect(names('x*y + z +')).toEqual(['x', 'y', 'z']);
  });
  it('does not make the unknown of the operation an input', () => {
    expect(names('a*x^2 + b*x + c = 0', { cat: 'solve', op: 'solve' })).toEqual(['a', 'b', 'c']);
    expect(names('x + y = 5', { cat: 'solve', op: 'solve' })).toEqual(['y']);
    expect(names('a*t + b = 0', { cat: 'solve', op: 'solve', vars: 't' })).toEqual(['a', 'b']);
    expect(names('x + y = 5\nx - y = 1', { cat: 'solve', op: 'system' })).toEqual([]);
    expect(names('x + y = 5\nx - y = 1', { cat: 'solve', op: 'system', vars: 'x' })).toEqual(['y']);
    expect(names('x^2 + k', { cat: 'manip', op: 'factor' })).toEqual(['k']);
  });
  it('reads the second expression too, in order after the first', () => {
    expect(names('a + b', { cat: 'poly', op: 'pquo', expr2: 'x - c' })).toEqual(['a', 'b', 'c']); // no x in the first, so no implicit unknown there
    expect(names('x^2 + a', { cat: 'poly', op: 'pquo', expr2: 'x - c' })).toEqual(['a', 'c']);
  });
  it('is not fooled by the cache when the structure and the text disagree', () => {
    expect(algAnalysis({ expr: 'x + y', exprNes: 'garbage' }).inputs).toEqual(['x', 'y']);
  });
});

describe('generated setting pins', () => {
  const pin = (p: Params) => varPins(p);
  it('one pin per variable, named after it, in order', () => {
    expect(pin(alg('x+y+z'))).toEqual(['var.x', 'var.y', 'var.z']);
    expect(pin(alg('x+x+y'))).toEqual(['var.x', 'var.y']);
    expect(pin(alg('2+3'))).toEqual([]);
    const d = getDef('engine-algebra', undefined, alg('a+b'))!;
    expect(d.paramPins!.filter((x) => x.param!.startsWith('var.')).map((x) => [x.id, x.label, x.type])).toEqual([['p:var.a', 'a', 'any'], ['p:var.b', 'b', 'any']]);
  });
  it('starts empty: no value is invented', () => {
    const defs = paramDefsOf(getDef('engine-algebra', undefined, alg('x+y'))!, alg('x+y')).filter((q) => q.key.startsWith('var.'));
    expect(defs.map((q) => (q as { default: string }).default)).toEqual(['', '']);
  });
  it('keeps the value of a variable that stays, hides the one that goes, and brings it back', () => {
    let g = build([['a', 'engine-algebra', alg('x+y+z', [], { 'var.x': '1', 'var.y': '2', 'var.z': '3' })]]);
    expect(g.nodes.a.params).toMatchObject({ 'var.x': '1', 'var.y': '2', 'var.z': '3' });
    g = setParams(g, 'a', alg('x+y+w'));
    const p = g.nodes.a.params;
    expect(pin(p)).toEqual(['var.x', 'var.y', 'var.w']);
    expect(p['var.x']).toBe('1');
    expect(p['var.y']).toBe('2');
    expect(p['var.w']).toBe('');
    expect(p['var.z']).toBe('3'); // kept, hidden, with no pin
    expect(pin(p)).not.toContain('var.z');
    g = setParams(g, 'a', alg('x+y+z'));
    expect(g.nodes.a.params['var.z']).toBe('3');
    expect(pin(g.nodes.a.params)).toEqual(['var.x', 'var.y', 'var.z']);
  });
  it('drops only the wire of the pin that went away', () => {
    let g = build([['k1', 'constant', { value: '1' }], ['k2', 'constant', { value: '2' }], ['k3', 'constant', { value: '3' }], ['a', 'engine-algebra', alg('x+y+z')]],
      [['k1', 'out', 'a', 'p:var.x'], ['k2', 'out', 'a', 'p:var.y'], ['k3', 'out', 'a', 'p:var.z']]);
    g = setParams(g, 'a', alg('x+y+w'));
    const to = Object.values(g.edges).map((e) => e.toPort).sort();
    expect(to).toEqual(['p:var.x', 'p:var.y']);
  });
  it('does not touch the other settings when the expression changes', () => {
    let g = build([['a', 'engine-algebra', alg('x+y', [], { cat: 'solve', op: 'nsolve', digits: 33, lo: '-5' })]]);
    g = setParams(g, 'a', alg('x+y+z'));
    expect(g.nodes.a.params).toMatchObject({ cat: 'solve', op: 'nsolve', digits: 33, lo: '-5' });
  });
  it('is stable: the same expression gives the same pin set object, so nothing is rebuilt per keystroke', () => {
    const p = alg('x+y');
    expect(getDef('engine-algebra', undefined, p)).toBe(getDef('engine-algebra', undefined, { ...p }));
  });
  it('is saved and restored with the workspace (values and wires)', () => {
    const g = build([['k', 'constant', { value: '1' }], ['a', 'engine-algebra', alg('x+y', [], { 'var.x': '3/4' })]], [['k', 'out', 'a', 'p:var.y']]);
    const back = sanitizeGraph(JSON.parse(JSON.stringify(g)), {}).graph;
    expect(back.nodes.a.params['var.x']).toBe('3/4');
    expect(Object.values(back.edges).map((e) => e.toPort)).toEqual(['p:var.y']);
    expect(text(go(back))).toBe('7/4'); // y = 1 from the wire, x = 3/4 typed
  });
  it('a program saved with the old Input variables pins keeps its wires', () => {
    const g = build([['k', 'constant', { value: '5' }], ['a', 'engine-algebra', alg('x+a')]]);
    const old = JSON.parse(JSON.stringify(g));
    old.nodes.a.params.ins = 'x, a';
    old.edges.e1 = { id: 'e1', from: 'k', fromPort: 'out', to: 'a', toPort: 'v2', weight: 1, delay: 0, enabled: true };
    const back = sanitizeGraph(old, {}).graph;
    expect(Object.values(back.edges).map((e) => e.toPort)).toEqual(['p:var.a']);
    expect(text(go(back))).toBe('x + 5');
  });
  it('a hostile saved value cannot break the pin set', () => {
    const p = resolveParams(getDef('engine-algebra', undefined, alg('x'))!, { ...alg('x'), 'var.__proto__': 'x', 'var.': 'y', 'var.x': 5 });
    expect(Object.keys(p)).not.toContain('var.');
  });
});

describe('values: setting pins, typed values and the Variables node', () => {
  const vars = (v: Params = {}): [string, string, Params] => ['v', 'logic-variables', { vn1: 'x', vv1: '100', ...v }];
  it('an expression with no variables is evaluated exactly', () => {
    expect(text(go(build([['a', 'engine-algebra', alg('3/4 + 1/4')]])))).toBe('1');
  });
  it('a value typed on the variable’s setting resolves it exactly; the others stay symbolic', () => {
    const e = go(build([['a', 'engine-algebra', alg('3/4 + x + y', [], { 'var.x': '5' })]]));
    expect(text(e)).toBe('y + 23/4');
    expect(status(e).level).not.toBe('error');
  });
  it('a signal on the setting pin resolves it, and wins over the typed value', () => {
    const e = go(build([['k', 'constant', { value: '0.1' }], ['a', 'engine-algebra', alg('x + 1', [], { 'var.x': '7' })]], [['k', 'out', 'a', 'p:var.x']]));
    expect(text(e)).toBe('11/10'); // 0.1 stays the exact 1/10
  });
  it('x = 100 from the Variables node gives x + 5 = 105', () => {
    const e = go(build([vars(), ['a', 'engine-algebra', alg('x+5', ['x'])]]));
    expect(text(e)).toBe('105');
  });
  it('resolves what the Variables node defines and keeps y symbolic', () => {
    const e = go(build([vars(), ['a', 'engine-algebra', alg('x+y', ['x'])]]));
    expect(text(e)).toBe('y + 100');
    expect(e.out('a', 'report')).toContain('No value for y');
  });
  it('a matching name that was not accepted as a reference stays an ordinary symbol', () => {
    const e = go(build([vars(), ['a', 'engine-algebra', alg('x+5')]]));
    expect(text(e)).toBe('x + 5');
  });
  it('the typed value wins over the Variables node, and the report says so', () => {
    const e = go(build([vars(), ['a', 'engine-algebra', alg('x+5', ['x'], { 'var.x': '7' })]]));
    expect(text(e)).toBe('12');
    expect(e.out('a', 'report')).toMatch(/x: the value typed in the setting is used/);
  });
  it('a wire wins over the typed value and over the Variables node', () => {
    const e = go(build([vars(), ['k', 'constant', { value: '1' }], ['a', 'engine-algebra', alg('x+5', ['x'], { 'var.x': '7' })]], [['k', 'out', 'a', 'p:var.x']]));
    expect(text(e)).toBe('6');
  });
  it('follows the Variables node when it changes', () => {
    let g = build([vars(), ['a', 'engine-algebra', alg('x+5', ['x'])]]);
    const e = new Engine(50); e.load(flatten(g)); e.run(8);
    expect(text(e)).toBe('105');
    g = setParams(g, 'v', { vv1: '200' }); e.load(flatten(g)); e.run(8);
    expect(text(e)).toBe('205');
  });
  it('recalculates when a setting changes', () => {
    let g = build([['a', 'engine-algebra', alg('x+y', [], { 'var.x': '1' })]]);
    const e = new Engine(50); e.load(flatten(g)); e.run(6);
    expect(text(e)).toBe('y + 1');
    g = setParams(g, 'a', { 'var.y': '2' }); e.load(flatten(g)); e.run(6);
    expect(text(e)).toBe('3');
  });
  it('solving for x does not substitute x away, but the other variables are resolved', () => {
    const e = go(build([vars(), ['a', 'engine-algebra', alg('x+5=105', ['x'], { cat: 'solve', op: 'solve' })]]));
    expect(text(e)).toBe('x = 100');
    const e2 = go(build([['a', 'engine-algebra', alg('x + k = 105', [], { cat: 'solve', op: 'solve', 'var.k': '5' })]]));
    expect(text(e2)).toBe('x = 100');
  });
  it('an explicitly selected unknown is never replaced', () => {
    const e = go(build([['a', 'engine-algebra', alg('t + a = 10', [], { cat: 'solve', op: 'solve', vars: 't', 'var.a': '4', 'var.t': '99' })]]));
    expect(text(e)).toBe('t = 6');
  });
  it('a variable defined through another is resolved through it', () => {
    const e = go(build([['a', 'engine-algebra', alg('x + y', [], { 'var.x': '2y', 'var.y': '3' })]]));
    expect(text(e)).toBe('9');
  });
  it('detects circular references and invalid assignments, by name', () => {
    const loop = go(build([['a', 'engine-algebra', alg('x + y', [], { 'var.x': 'y', 'var.y': 'x' })]]));
    expect(status(loop).level).toBe('error');
    expect(status(loop).message).toMatch(/Circular definition: x → y → x/);
    const self = go(build([['a', 'engine-algebra', alg('x + 1', [], { 'var.x': 'x + 1' })]]));
    expect(status(self).message).toMatch(/Circular definition: x → x/);
    const bad = go(build([['a', 'engine-algebra', alg('x + 1', [], { 'var.x': '1 +' })]]));
    expect(status(bad).message).toMatch(/The value of x/);
    const eq = go(build([['a', 'engine-algebra', alg('x + 1', [], { 'var.x': 'y = 2' })]]));
    expect(status(eq).level).toBe('error');
  });
  it('an operation that needs a number says which variable has no value, not that the expression is invalid', () => {
    const e = go(build([['a', 'engine-algebra', alg('x + 1', [], { cat: 'convert', op: 'approx' })]]));
    expect(status(e).level).toBe('error');
    expect(status(e).message).toMatch(/x has no value yet/);
    const f = go(build([['a', 'engine-algebra', alg('1 +', [], { cat: 'convert', op: 'approx' })]]));
    expect(status(f).message).not.toMatch(/no value yet/);
  });
  it('never replaces a missing variable with 0 or a stale value', () => {
    let g = build([['a', 'engine-algebra', alg('x + 1', [], { 'var.x': '5' })]]);
    const e = new Engine(50); e.load(flatten(g)); e.run(6);
    expect(text(e)).toBe('6');
    g = setParams(g, 'a', { 'var.x': '' }); e.load(flatten(g)); e.run(6);
    expect(text(e)).toBe('x + 1');
  });
  it('keeps working for every other operation (solve, factor, expand, polynomial division)', () => {
    expect(text(go(build([['a', 'engine-algebra', alg('x^2 - 5x + 6 = 0', [], { cat: 'solve', op: 'solve' })]])))).toBe('x = 2\nx = 3');
    expect(text(go(build([['a', 'engine-algebra', alg('x^2 - 1', [], { cat: 'manip', op: 'factor' })]])))).toBe('(x - 1)*(x + 1)');
    expect(text(go(build([['a', 'engine-algebra', alg('(x+1)^2', [], { cat: 'manip', op: 'expand' })]])))).toBe('x^2 + 2*x + 1');
    expect(text(go(build([['a', 'engine-algebra', alg('x^2 - 1', [], { cat: 'poly', op: 'pquo', expr2: 'x - 1' })]])))).toBe('x + 1');
  });
});

describe('Number tools: Is even, Is odd, Square, Cube', () => {
  const run = (op: string, expr: string, extra: Params = {}) => go(build([['a', 'engine-algebra', alg(expr, [], { cat: 'number', op, ...extra })]]));
  const registered = (id: string) => A.OP_BY_ID.get(id);
  it('are registered in the Number tools category', () => {
    for (const id of ['iseven', 'isodd', 'square', 'cube']) expect(registered(id)?.cat).toBe('number');
    expect(A.opsOf('number').map((o) => o.label)).toEqual(expect.arrayContaining(['Is even', 'Is odd', 'Square', 'Cube']));
    const opts = paramDefsOf(getDef('engine-algebra', undefined, { cat: 'number' })!, { cat: 'number' }).find((q) => q.key === 'op') as { options: { value: string }[] };
    expect(opts.options.map((o) => o.value)).toEqual(expect.arrayContaining(['iseven', 'isodd', 'square', 'cube']));
  });
  it('Is even: 100, 101, 0, −4', () => {
    for (const [n, want] of [['100', true], ['101', false], ['0', true], ['-4', true], ['-3', false], ['2^70', true], ['2^70 + 1', false], ['10/2', false], ['9/3', false], ['8/2', true]] as const) {
      const e = run('iseven', n);
      expect(e.out('a', 'bool'), n).toBe(want);
      expect(text(e), n).toBe(String(want));
    }
  });
  it('Is odd: 100, 101, 0, −3', () => {
    for (const [n, want] of [['100', false], ['101', true], ['0', false], ['-3', true], ['-4', false]] as const) expect(run('isodd', n).out('a', 'bool'), n).toBe(want);
  });
  it('a Boolean result is a Boolean, not a number or an expression', () => {
    const e = run('iseven', '4');
    expect(e.out('a', 'bool')).toBe(true);
    expect(e.out('a', 'value')).toBeUndefined();
    expect(getDef('engine-algebra')!.outputs.find((o) => o.id === 'bool')!.type).toBe('bool');
    expect(e.nodes.get('a')!.viewData).toMatchObject({ bool: true });
    expect(run('square', '5').out('a', 'bool')).toBeUndefined();
  });
  it('refuses non-integers instead of truncating them', () => {
    for (const n of ['3/2', '0.5', '2.0001', 'pi', 'sqrt(2)', '1/3']) {
      const e = run('iseven', n);
      expect(status(e).level, n).toBe('error');
      expect(status(e).message, n).toMatch(/whole number/);
      expect(e.out('a', 'bool'), n).toBeUndefined();
    }
    expect(status(run('isodd', '2 + 3i')).level).toBe('error');
    expect(status(run('isodd', 'x = 2')).level).toBe('error');
  });
  it('is unresolved, not a made-up Boolean, while a variable has no value', () => {
    const e = run('iseven', 'n + 1');
    expect(e.out('a', 'bool')).toBeUndefined();
    expect(text(e)).toBe('?');
    expect(status(e).level).toBe('warn');
    expect(status(e).message).toMatch(/Unresolved: n has no value/);
    const f = run('iseven', 'n + 1', { 'var.n': '3' });
    expect(f.out('a', 'bool')).toBe(true);
    expect(run('isodd', '2n', { 'var.n': '3/2' }).out('a', 'bool')).toBe(true); // 2·3/2 = 3, exactly
  });
  it('Square: 5, −3, 3/4, x, expressions', () => {
    expect(text(run('square', '5'))).toBe('25');
    expect(text(run('square', '-3'))).toBe('9');
    expect(text(run('square', '3/4'))).toBe('9/16');
    expect(text(run('square', 'x'))).toBe('x^2');
    expect(text(run('square', 'x + 1'))).toBe('(x + 1)^2');
    expect(text(run('square', 'sqrt(2)'))).toBe('2');
    expect(text(run('square', 'x', { 'var.x': '4' }))).toBe('16');
    expect(run('square', '3/4').out('a', 'value')).toMatchObject({ digits: '5625', scale: 4 }); // exactly 0.5625
  });
  it('Cube: 5, −3, 2/3, x', () => {
    expect(text(run('cube', '5'))).toBe('125');
    expect(text(run('cube', '-3'))).toBe('-27');
    expect(text(run('cube', '2/3'))).toBe('8/27');
    expect(text(run('cube', 'x'))).toBe('x^3');
    expect(text(run('cube', '-x'))).toBe('-x^3');
  });
  it('the result is NES structure: a rational is a fraction node, not text', () => {
    const e = run('square', '3/4');
    const r = e.out('a', 'nes') as { nes: { t: string }[][] };
    expect(r.nes[0][0].t).toBe('frac');
  });
  it('Square and Cube refuse an equation', () => {
    expect(status(run('square', 'x = 2')).level).toBe('error');
  });
  it('the existing number tools still work', () => {
    expect(text(run('factorial', '5'))).toBe('120');
    expect(run('isprime', '7').out('a', 'bool')).toBe(true);
    expect(text(run('gcd', '12', { expr2: '18' }))).toBe('6');
    expect(text(run('floor', '7/2'))).toBe('3');
  });
});
