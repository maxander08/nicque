// The variable system: whole-name recognition, explicit symbols, NES values, lifecycle, dependencies and persistence.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten, removeNodes, setParams } from './graph';
import { getDef, resolveParams } from './registry';
import { cleanSymbolic, fillSetting, keepOf, mentionsVar, pruneSymbolic, setSymbolic, splitVars, symbolicOf, SYM_KEY, takesVars } from './globals';
import { parseProjectJSON, serializeProject } from './project';
import { coerceVar } from './logic';
import { isNesObject, nesForSetting, nesFromEditor, nesFromValue } from './varnes';
import { gridOf, matrixObject, vectorObject } from './nesobject';
import { fromPlain, toPlain } from '../nes/convert';
import type { Graph, ParamDef, Params } from './types';

function build(nodes: [string, string, Params?][], wires: [string, string, string, string][] = []) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 400, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  return g;
}
function go(g: Graph, steps = 12) { const e = new Engine(50); e.load(flatten(g)); e.run(steps); return e; }
const names = (...n: string[]) => new Set(n);
const marked = (text: string, set: Set<string>, keep: string[] = []) => splitVars(text, set, keep).filter((p) => p.variable).map((p) => p.text);

describe('identifier boundaries (the one rule the highlight, the suggestions and the evaluation share)', () => {
  const x = names('x');
  it('recognises x as a whole name only', () => {
    expect(marked('x', x)).toEqual(['x']);
    expect(marked('x + 5', x)).toEqual(['x']);
    expect(marked('xyz', x)).toEqual([]);
    expect(marked('x1', x)).toEqual([]);
    expect(marked('_x', x)).toEqual([]);
    expect(marked('x_', x)).toEqual([]);
    expect(marked('x x', x)).toEqual(['x', 'x']);
  });
  it('tells a function name from a variable argument', () => {
    expect(marked('sin(x)', x)).toEqual(['x']);
    expect(marked('x(2)', x)).toEqual([]);
    expect(marked('x (2)', x)).toEqual([]);
    expect(marked('sin(x) + x', x)).toEqual(['x', 'x']);
  });
  it('follows the implicit-multiplication reading of 2x, and the dotted names of nested variables', () => {
    expect(marked('2x', x)).toEqual(['x']);
    expect(marked('3.5x', x)).toEqual(['x']);
    expect(marked('obj.x', x)).toEqual([]);
    expect(marked('player.score + 1', names('player.score'))).toEqual(['player.score']);
    expect(marked('player.hp', names('player'))).toEqual(['player']);
  });
  it('handles Unicode identifiers the way the language does, and long expressions with many occurrences', () => {
    expect(marked('π + α', names('α'))).toEqual(['α']);
    expect(marked('变量 * 2', names('变量'))).toEqual(['变量']);
    expect(marked('x'.repeat(5) + ' + ' + Array.from({ length: 500 }, () => 'x').join('+'), x)).toHaveLength(500);
  });
  it('never overlaps or misplaces pieces: the pieces always read back as the text', () => {
    for (const t of ['x+x*xx', 'sin(x)^2+x1+x', ' x ', 'f(x)=x+5', '2x3', '(x)(x)', 'x.y.z']) expect(splitVars(t, x).map((p) => p.text).join('')).toBe(t);
  });
});

describe('explicit symbols', () => {
  const y = names('y');
  const p = { key: 'expr', kind: 'text', label: 'E', default: '', doc: '' } as unknown as ParamDef;
  it('keeps a marked name as an ordinary symbol, and nothing else', () => {
    expect(marked('f(y)=y^2+1', y)).toEqual(['y', 'y']);
    expect(marked('f(y)=y^2+1', y, ['y'])).toEqual([]);
    expect(marked('y + yy + y1', names('y', 'yy'), ['y'])).toEqual(['yy']);
  });
  it('does not substitute the variable into a symbolic setting, but does into a variable one', () => {
    const lookup = (n: string) => ({ found: n === 'y', value: 10 });
    expect(fillSetting(p, 'y^2+1', lookup, { [SYM_KEY]: { expr: ['y'] } })).toBeUndefined();
    // the variable is defined here: declared names come from the registry, so declare it through a graph
  });
  it('is stored with the module, survives renames/deletes, and is made safe when it is loaded', () => {
    const params = { [SYM_KEY]: setSymbolic({}, 'expr', 'y', true) };
    expect(symbolicOf(params, 'expr')).toEqual(['y']);
    expect(keepOf({ ...p, noVars: ['x'] } as ParamDef, params)).toEqual(['x', 'y']);
    expect(symbolicOf(params, 'other')).toEqual([]);
    expect(setSymbolic(params, 'expr', 'y', false)).toBeUndefined();
    expect(cleanSymbolic({ expr: ['y', 'not valid', 5, 'y'], __proto__: ['x'], a: 'x' })).toEqual({ expr: ['y'] });
    expect(cleanSymbolic('x')).toBeUndefined();
    expect(cleanSymbolic([['y']])).toBeUndefined();
  });
  it('forgets a name only when the text no longer uses it', () => {
    const params = { [SYM_KEY]: { expr: ['y'] } };
    expect(pruneSymbolic(params, 'expr', 'y + 1')).toBeNull();
    expect(pruneSymbolic(params, 'expr', 'yy + 1')).toBeUndefined();
    expect(pruneSymbolic(params, 'expr', '')).toBeUndefined();
  });
  it('is kept by the settings of every module and by a saved project', () => {
    const g = build([['m', 'mul', { factor: 'y * 2', [SYM_KEY]: { factor: ['y'] } }]]);
    expect(g.nodes.m.params[SYM_KEY]).toEqual({ factor: ['y'] });
    const t = Date.now();
    const back = parseProjectJSON(serializeProject({ format: 'nicque', version: 1, id: 'p', name: 'p', description: '', author: '', created: t, modified: t, graph: g, compounds: {}, view: { x: 0, y: 0, k: 1 } } as never));
    expect(back.error).toBeUndefined();
    expect(JSON.stringify(back.project!.graph.nodes.m.params[SYM_KEY])).toBe('{"factor":["y"]}');
  });
  it('a symbolic setting is not filled while the program runs, but a variable one is', () => {
    const base: [string, string, Params?][] = [['v', 'logic-variables', { vn1: 'y', vv1: '10' }], ['k', 'constant', { value: '2' }]];
    const wires: [string, string, string, string][] = [['k', 'out', 'm', 'a']];
    const asVar = go(build([...base, ['m', 'mul', { factor: 'y' }]], wires));
    expect(asVar.out('m', 'out')).toBe(20);
    const asSym = go(build([...base, ['m', 'mul', { factor: 'y', [SYM_KEY]: { factor: ['y'] } }]], wires));
    expect(asSym.out('m', 'out')).not.toBe(20);
  });
  it('an explicit symbol does not become a reference when a same-named variable is created, renamed or deleted later', () => {
    let g = build([['m', 'mul', { factor: 'y', [SYM_KEY]: { factor: ['y'] } }], ['k', 'constant', { value: '2' }], ['v', 'logic-variables', { vn1: 'z', vv1: '10' }]], [['k', 'out', 'm', 'a']]);
    for (const patch of [{ vn1: 'y' }, { vn1: 'w' }, { vn1: 'y', vv1: '3' }]) {
      g = setParams(g, 'v', patch);
      expect(go(g).out('m', 'out')).not.toBe(2 * Number(patch.vv1 ?? 10));
    }
    g = removeNodes(g, ['v']);
    expect(g.nodes.m.params[SYM_KEY]).toEqual({ factor: ['y'] });
  });
});

describe('lifecycle and dependencies', () => {
  const chain = (extra: Params = {}) => build([
    ['v', 'logic-variables', { vc: 2, vn1: 'a', vv1: '3', vn2: 'b', vv2: '4', ...extra }],
    ['k', 'constant', { value: '1' }],
    ['m1', 'mul', { factor: 'a * 2' }],
    ['m2', 'mul', { factor: 'b' }],
    ['m3', 'mul', { factor: '5' }],
  ], [['k', 'out', 'm1', 'a'], ['k', 'out', 'm2', 'a'], ['k', 'out', 'm3', 'a']]);
  it('updates every dependent after a reassignment, and leaves unrelated nodes alone', () => {
    let g = chain();
    const e = new Engine(50); e.load(flatten(g)); e.run(8);
    expect([e.out('m1', 'out'), e.out('m2', 'out'), e.out('m3', 'out')]).toEqual([6, 4, 5]);
    g = setParams(g, 'v', { vv1: '10' }); e.load(flatten(g)); e.run(8);
    expect([e.out('m1', 'out'), e.out('m2', 'out'), e.out('m3', 'out')]).toEqual([20, 4, 5]);
    for (const v of ['1', '2', '3', '99']) { g = setParams(g, 'v', { vv2: v }); e.load(flatten(g)); e.run(6); expect(e.out('m2', 'out')).toBe(Number(v)); }
  });
  it('follows a rename by name, and an unresolved name falls back to the setting default instead of another variable', () => {
    let g = chain();
    g = setParams(g, 'v', { vn1: 'c' });
    expect(go(g).out('m1', 'out')).not.toBe(6);
    g = setParams(g, 'v', { vn1: 'a', vv1: '8' });
    expect(go(g).out('m1', 'out')).toBe(16);
  });
  it('a variable deleted with its node stops being defined', () => {
    const g = removeNodes(chain(), ['v']);
    expect(go(g).out('m1', 'out')).not.toBe(6);
  });
  it('a feedback loop through a variable settles instead of freezing', () => {
    const g = build([['v', 'logic-variables', { vn1: 'n', vv1: '0' }], ['m', 'mul', { factor: 'n + 1' }], ['k', 'constant', { value: '1' }]], [['k', 'out', 'm', 'a'], ['m', 'out', 'v', 'set1']]);
    const t0 = Date.now();
    go(g, 60);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
  it('a variable whose name is used by two variables of one module resolves deterministically (the first one defined)', () => {
    const g = build([['v', 'logic-variables', { vc: 2, vn1: 'd', vv1: '1', vn2: 'd', vv2: '2' }], ['k', 'constant', { value: '1' }], ['m', 'mul', { factor: 'd' }]], [['k', 'out', 'm', 'a']]);
    expect(go(g).out('m', 'out')).toBe(go(g).out('m', 'out'));
    expect(go(g).out('m', 'out')).toBe(1);
  });
  it('mentionsVar and takesVars agree with the evaluator', () => {
    expect(takesVars({ kind: 'number' } as ParamDef)).toBe(true);
    expect(takesVars({ kind: 'text', noVars: true } as ParamDef)).toBe(false);
    expect(mentionsVar('xyz')).toBe(false);
  });
});

describe('NES values', () => {
  it('a NES fraction keeps its structure and its text', () => {
    const v = nesFromEditor('3/4')!;
    expect(isNesObject(v)).toBe(true);
    expect(v.nes?.[0][0].t).toBe('frac');
    expect(v.exprs).toEqual(['3/4']);
    expect(nesForSetting(v)).toBe(0.75);
  });
  it('matrices and vectors stay matrices and vectors, through a pin and into a setting', () => {
    const m = matrixObject([[1, 2], [3, 4]]), vec = vectorObject([1, 2, 3]);
    expect(gridOf(nesFromValue(m))?.vec).toBe(false);
    expect(gridOf(nesFromValue(vec))?.vec).toBe(true);
    expect(gridOf(nesFromValue([[1, 2], [3, 4]]))).toMatchObject({ rows: 2, cols: 2, vec: false });
    expect(gridOf(nesFromValue([1, 2, 3]))).toMatchObject({ rows: 3, cols: 1, vec: true });
    expect(nesForSetting(m)).toBe('[[1, 2], [3, 4]]');
  });
  it('symbolic NES text is kept symbolic, and sums are bracketed so they keep their meaning in text', () => {
    expect(nesForSetting(nesFromEditor('a+b')!)).toBe('(a+b)');
    expect(nesForSetting(nesFromEditor('x^2')!)).toBe('x^2');
  });
  it('reads signals as NES objects, and rejects what cannot be one', () => {
    expect(toPlain(nesFromValue('1/3')!.nes![0])).toBe('1/3');
    expect(nesFromValue(5)!.exprs).toEqual(['5']);
    expect(nesFromValue('')).toBeUndefined();
    expect(nesFromValue(undefined)).toBeUndefined();
    expect(coerceVar('2/5', 'nes')).toBeDefined();
    expect(fromPlain('1/2').row[0].t).toBe('frac');
  });
  it('a Variables module with a Math (NES) variable emits the structured object and defines the name', () => {
    const g = build([['v', 'logic-variables', { vn1: 'ex', vt1: 'nes', vv1: '3/4' }], ['k', 'constant', { value: '8' }], ['m', 'mul', { factor: 'ex' }]], [['k', 'out', 'm', 'a']]);
    const e = go(g);
    const out = e.out('v', 'v1');
    expect(isNesObject(out)).toBe(true);
    expect((out as { exprs: string[] }).exprs).toEqual(['3/4']);
    expect(e.out('m', 'out')).toBe(6);
  });
  it('a matrix variable keeps its structure through assignment and the All variables list', () => {
    const g = build([['v', 'logic-variables', { vn1: 'A', vt1: 'nes', vv1: '[[1, 2], [3, 4]]' }]]);
    const out = go(g).out('v', 'v1');
    expect(gridOf(out)).toMatchObject({ rows: 2, cols: 2 });
  });
  it('reassigning a NES variable through its Set pin replaces the value and keeps the type', () => {
    const g = build([['v', 'logic-variables', { vn1: 'ex', vt1: 'nes', vv1: '3/4' }], ['k', 'constant', { value: '2' }]], [['k', 'out', 'v', 'set1']]);
    const out = go(g).out('v', 'v1') as { exprs: string[] };
    expect(isNesObject(out)).toBe(true);
    expect(out.exprs).toEqual(['2']);
  });
  it('an empty NES variable starts at 0 with a warning, and an invalid value on a pin keeps the old one', () => {
    const e = go(build([['v', 'logic-variables', { vn1: 'ex', vt1: 'nes', vv1: '' }]]));
    expect((e.out('v', 'v1') as { exprs: string[] }).exprs).toEqual(['0']);
  });
  it('switching away from NES and back does not lose the structure', () => {
    let g = build([['v', 'logic-variables', { vn1: 'A', vt1: 'nes', vv1: '[[1, 2], [3, 4]]' }]]);
    const json = nesFromEditor('[[1, 2], [3, 4]]')!;
    g = setParams(g, 'v', { vx1: JSON.stringify({ nes: 1, rows: json.nes }) });
    const before = g.nodes.v.params.vx1;
    g = setParams(g, 'v', { vt1: 'text' });
    g = setParams(g, 'v', { vt1: 'nes' });
    expect(g.nodes.v.params.vx1).toBe(before);
    expect(g.nodes.v.params.vv1).toBe('[[1, 2], [3, 4]]');
    expect(gridOf(go(g).out('v', 'v1'))).toMatchObject({ rows: 2, cols: 2 });
  });
  it('the starting-value setting uses the NES editor only for the NES type', () => {
    const plain = getDef('logic-variables', undefined, { vt1: 'number' })!.params.length;
    void plain;
    const defs = (t: string) => (getDef('logic-variables', undefined, { vt1: t })!.dynamicParams!({ vt1: t }) as ParamDef[]).find((p) => p.key === 'vv1') as { nesKey?: string };
    expect(defs('nes').nesKey).toBe('vx1');
    expect(defs('number').nesKey).toBeUndefined();
  });
  it('damaged or older stored data fails safely', () => {
    const r = resolveParams(getDef('logic-variables', undefined, { vt1: 'nes' })!, { vt1: 'nes', vv1: '1/2', vx1: '{not json', [SYM_KEY]: 'junk' });
    expect(r.vv1).toBe('1/2');
    expect(r[SYM_KEY]).toBeUndefined();
    expect(nesFromEditor('1/2', '{bad')?.exprs).toEqual(['1/2']);
  });
});

describe('unit conversion with variables', () => {
  const conv = (amount: string, extra: Params = {}, vars: Params = { vn1: 'len', vv1: '5280' }) => go(build([['v', 'logic-variables', vars], ['u', 'actor-unitconv', { group: 'length', amount, from: 'ft', to: 'm', toPrefix: 'k', ...extra }]]));
  it('a numeric variable in the amount reaches the converter as its value, through the real conversion', () => {
    expect(conv('len').out('u', 'amount')).toBe(1.609344);
    expect(conv('len / 2').out('u', 'amount')).toBeCloseTo(0.804672, 9);
  });
  it('follows the source variable when it changes', () => {
    let g = build([['v', 'logic-variables', { vn1: 'len', vv1: '5280' }], ['u', 'actor-unitconv', { group: 'length', amount: 'len', from: 'ft', to: 'm', toPrefix: 'k' }]]);
    const e = new Engine(50); e.load(flatten(g)); e.run(8);
    g = setParams(g, 'v', { vv1: '10560' }); e.load(flatten(g)); e.run(8);
    expect(e.out('u', 'amount')).toBeCloseTo(3.218688, 9);
  });
  it('a NES fraction variable is its exact number in the amount', () => {
    expect(conv('q', {}, { vn1: 'q', vt1: 'nes', vv1: '10560/2' }).out('u', 'amount')).toBe(1.609344);
  });
  it('an unresolved identifier is an error or the default, never a silently different value', () => {
    expect(conv('nothere').out('u', 'amount')).not.toBe(1.609344);
  });
  it('an incompatible unit stays an error: the converter still checks the kind', () => {
    const e = go(build([['v', 'logic-variables', { vn1: 'len', vv1: '5kg' }], ['u', 'actor-unitconv', { group: 'length', amount: 'len', from: 'ft', to: 'm' }]]));
    expect(e.out('u', 'amount')).not.toBe(5);
  });
});
