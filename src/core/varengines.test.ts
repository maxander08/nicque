// One variable-resolution policy across the engines: the Calculus Engine keeps its differentiation variable symbolic, the Equation node keeps its
// own x and t, and the Linear Algebra Engine fills in referenced scalars in matrix entries (and only there).
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, emptyGraph, flatten, setParams } from './graph';
import { getDef } from './registry';
import { calcOwnVars } from './modules/engines';
import { writeItem, type Item } from './linalgop';
import { substituteRefs } from './varresolve';
import { refId, num, matrix, type Row } from '../nes/model';
import type { Graph, Params } from './types';

function build(nodes: [string, string, Params?][]): Graph {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 400, 0, p ?? {}, undefined, id).graph));
  return g;
}
function go(g: Graph, steps = 12) { const e = new Engine(50); e.load(flatten(g)); e.run(steps); return e; }
const vx = (v = '100'): [string, string, Params] => ['v', 'logic-variables', { vn1: 'x', vv1: v }];

describe('Calculus Engine · a defined x does not destroy symbolic differentiation', () => {
  it('d/dx x² stays 2x while x = 100 is defined and referenced in the expression', () => {
    const e = go(build([vx(), ['c', 'engine-calculus', { mode: 'derivative', f1: 'x^2', at: 3, _ref: { f1: ['x'] } }]]));
    const out = e.out('c', 'eq') as { exprs: string[] };
    expect(out.exprs).toContain('2*x');
    expect(e.out('c', 'value')).toBeCloseTo(6, 9); // evaluated at the Point x setting, 3
  });
  it('evaluating at x = 100 is explicit: Point x references the variable, and the result is 200', () => {
    const e = go(build([vx(), ['c', 'engine-calculus', { mode: 'derivative', f1: 'x^2', at: 'x', _ref: { f1: ['x'], at: ['x'] } }]]));
    expect((e.out('c', 'eq') as { exprs: string[] }).exprs).toContain('2*x');
    expect(e.out('c', 'value')).toBeCloseTo(200, 9);
  });
  it('follows the variable when it changes (the explicit evaluation only)', () => {
    let g = build([vx(), ['c', 'engine-calculus', { mode: 'derivative', f1: 'x^2', at: 'x', _ref: { f1: ['x'], at: ['x'] } }]]);
    const e = new Engine(50); e.load(flatten(g)); e.run(8);
    g = setParams(g, 'v', { vv1: '7' }); e.load(flatten(g)); e.run(8);
    expect((e.out('c', 'eq') as { exprs: string[] }).exprs).toContain('2*x');
    expect(e.out('c', 'value')).toBeCloseTo(14, 9);
  });
  it('names a parameter or another variable as a number, and keeps the differentiation variable out of it', () => {
    expect(calcOwnVars({ mode: 'derivative', wrt: 'k' })).toEqual(expect.arrayContaining(['x', 't', 'k']));
    expect(calcOwnVars({ mode: 'series', kind: 'sum' })).toContain('n');
    expect(calcOwnVars({ mode: 'multivar', mvars: 'x, y, z' })).toEqual(expect.arrayContaining(['y', 'z']));
    const k = (getDef('engine-calculus', undefined, { mode: 'derivative', wrt: 'k' })!.dynamicParams!({ mode: 'derivative', wrt: 'k' }) as { key: string; noVars?: unknown }[]).find((p) => p.key === 'f1')!;
    expect(k.noVars).toContain('k');
  });
  it('another variable (not the analysis variable) is still filled in the expression', () => {
    const e = go(build([['v', 'logic-variables', { vn1: 'c', vv1: '5' }], ['c', 'engine-calculus', { mode: 'derivative', f1: 'c*x^2', at: 1, _ref: { f1: ['c'] } }]]));
    expect((e.out('c', 'eq') as { exprs: string[] }).exprs.join(' ')).toMatch(/10\*x/);
    expect(e.out('c', 'value')).toBeCloseTo(10, 9);
  });
});

describe('Equation node · its own x is never substituted away', () => {
  it('x + 5 keeps x, and Evaluate at x takes the defined x', () => {
    const e = go(build([vx(), ['q', 'equation', { expr: 'x+5', x: 'x', _ref: { expr: ['x'], x: ['x'] } }]]));
    expect((e.out('q', 'eq') as { exprs: string[] }).exprs).toEqual(['x+5']);
    expect(e.out('q', 'y')).toBe(105);
  });
  it('without a reference the name is only a name', () => {
    const e = go(build([vx(), ['q', 'equation', { expr: 'x+5', x: 2, _ref: {} }]]));
    expect(e.out('q', 'y')).toBe(7);
  });
});

describe('Linear Algebra Engine · scalar variables in matrix entries', () => {
  const item = (cells: Row[]): Item => ({ name: 'A', rows: 2, cols: 2, cells });
  const A = (a: Row) => writeItem(item([a, [num('0')], [num('0')], [num('1')]]));
  const la = (m1: string, v: [string, string, Params] = ['v', 'logic-variables', { vn1: 'a', vv1: '3' }], extra: Params = {}) =>
    go(build([v, ['m', 'engine-linalg', { mn: 1, m1, a: 'A', op: 'det', ...extra }]]));
  it('a referenced scalar is resolved before the operation: det [[a,0],[0,1]] = 3 with a = 3', () => {
    const e = la(A([refId('a')]));
    expect(e.out('m', 'value')).toBe(3);
  });
  it('is exact: a fraction stays a fraction', () => {
    const e = la(A([refId('a')]), ['v', 'logic-variables', { vn1: 'a', vt1: 'nes', vv1: '3/4' }]);
    expect(e.out('m', 'value')).toBe(0.75);
  });
  it('an entry that is just the name (never accepted) is not resolved', () => {
    const e = la(A([{ t: 'id', v: 'a' }]));
    expect(e.out('m', 'value')).toBeUndefined();
    expect(e.nodes.get('m')!.status.level).toBe('error');
  });
  it('a variable that does not exist leaves the entry symbolic and says so', () => {
    const e = la(A([refId('zz')]));
    expect(e.out('m', 'value')).toBeUndefined();
    expect(e.nodes.get('m')!.status.level).toBe('error');
  });
  it('follows the variable when it changes', () => {
    let g = build([['v', 'logic-variables', { vn1: 'a', vv1: '3' }], ['m', 'engine-linalg', { mn: 1, m1: A([refId('a')]), a: 'A', op: 'det' }]]);
    const e = new Engine(50); e.load(flatten(g)); e.run(8);
    g = setParams(g, 'v', { vv1: '9' }); e.load(flatten(g)); e.run(8);
    expect(e.out('m', 'value')).toBe(9);
  });
  it('does not force a matrix into an entry, and does not touch matrix operands', () => {
    const r = substituteRefs([refId('M')], () => ({ found: true, value: { kind: 'nes', exprs: ['[[1,2],[3,4]]'], nes: [[matrix(2, 2, ['1', '2', '3', '4'].map((x) => [num(x)]))]] } }));
    expect(r.used).toEqual([]);
    expect(r.skipped).toEqual(['M']);
    expect(r.row[0]).toMatchObject({ t: 'id', v: 'M' });
  });
  it('substituteRefs never replaces a kept name or a name that is not a reference', () => {
    const look = () => ({ found: true, value: 5 });
    expect(substituteRefs([refId('x')], look, new Set(['x'])).used).toEqual([]);
    expect(substituteRefs([{ t: 'id', v: 'x' }], look).used).toEqual([]);
    const r = substituteRefs([refId('x'), { t: 'op', v: '+' }, num('1')], look);
    expect(r.row[0]).toMatchObject({ t: 'num', v: '5' });
  });
});
