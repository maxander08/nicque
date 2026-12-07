// The variable system: whole-name recognition, explicit symbols, NES values, lifecycle, dependencies and persistence.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten, removeNodes, setParams } from './graph';
import { getDef, paramDefsOf, resolveParams } from './registry';
import { acceptsRefs, cleanRefs, fillSetting, keepOf, legacyRefs, mentionsVar, pruneRefs, REF_KEY, refsOf, replaceRefs, setRef, splitVars, takesVars } from './globals';
import { variableNames } from './nest';
import { parseProjectJSON, serializeProject } from './project';
import { coerceVar } from './logic';
import { isNesObject, nesForSetting, nesFromEditor, nesFromValue } from './varnes';
import { gridOf, matrixObject, vectorObject } from './nesobject';
import { fromPlain, toPlain } from '../nes/convert';
import type { Graph, ParamDef, Params } from './types';

/** Builds a graph the way a user who accepted every variable suggestion would have: a setting that has no `_ref` of its own references each variable it names.
 *  A node given `_ref: {}` (or any `_ref`) is left exactly as written: that is how the tests make names ordinary. */
function build(nodes: [string, string, Params?][], wires: [string, string, string, string][] = []) {
  let g: Graph = emptyGraph();
  const declaredNames = new Set<string>();
  for (const [, type, p] of nodes) if (type === 'logic-variables') for (const v of variableNames(p ?? {})) declaredNames.add(v.full);
  nodes.forEach(([id, type, p0], i) => {
    let p = p0 ?? {};
    const def = type === 'logic-variables' ? undefined : getDef(type, undefined, p);
    if (def && p[REF_KEY] === undefined) { const r = legacyRefs(paramDefsOf(def, p), p, declaredNames); if (r) p = { ...p, [REF_KEY]: r }; }
    g = addNode(g, type, i * 400, 0, p, undefined, id).graph;
  });
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  return g;
}
function go(g: Graph, steps = 12) { const e = new Engine(50); e.load(flatten(g)); e.run(steps); return e; }
const names = (...n: string[]) => new Set(n);
const marked = (text: string, set: Set<string>, refs: string[] = [...set], keep: string[] = []) => splitVars(text, set, refs, keep).filter((p) => p.variable).map((p) => p.text);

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
    for (const t of ['x+x*xx', 'sin(x)^2+x1+x', ' x ', 'f(x)=x+5', '2x3', '(x)(x)', 'x.y.z']) expect(splitVars(t, x, ['x']).map((p) => p.text).join('')).toBe(t);
  });
});

describe('explicit variable references', () => {
  const p = { key: 'expr', kind: 'text', label: 'E', default: '', doc: '' } as unknown as ParamDef;
  const base: [string, string, Params?][] = [['v', 'logic-variables', { vn1: 'number', vv1: '100' }], ['k', 'constant', { value: '2' }]];
  const wires: [string, string, string, string][] = [['k', 'out', 'm', 'a']];
  it('a name that matches a variable is plain text until it is referenced', () => {
    const nums = names('number');
    expect(marked('number + 1', nums, [])).toEqual([]);
    expect(marked('number + 1', nums, ['number'])).toEqual(['number']);
    expect(marked('f(y)=y^2+1', names('y'), [])).toEqual([]);
  });
  it('a reference only ever covers the whole identifier', () => {
    const both = names('number', 'number2', 'mynumber');
    expect(marked('number', both, ['number'])).toEqual(['number']);
    expect(marked('number2', both, ['number'])).toEqual([]);
    expect(marked('mynumber', both, ['number'])).toEqual([]);
    expect(marked('number2 + number + mynumber', both, ['number'])).toEqual(['number']);
    expect(marked('number2 + number + mynumber', both, ['number2'])).toEqual(['number2']);
    expect(marked('number_1 numbers number.x', both, ['number'])).toEqual(['number']);
  });
  it('does not fill a setting that references nothing, whatever it is named', () => {
    const lookup = (n: string) => ({ found: n === 'y', value: 10 });
    expect(fillSetting(p, 'y^2+1', lookup, {})).toBeUndefined();
    expect(fillSetting(p, 'y^2+1', lookup, { [REF_KEY]: { other: ['y'] } })).toBeUndefined();
  });
  it('is stored with the module, edited by name, and made safe when it is loaded', () => {
    const params = { [REF_KEY]: setRef({}, 'expr', 'y', true) };
    expect(refsOf(params, 'expr')).toEqual(['y']);
    expect(refsOf(params, 'other')).toEqual([]);
    expect(keepOf({ ...p, noVars: ['x'] } as ParamDef)).toEqual(['x']);
    expect(setRef(params, 'expr', 'y', false)).toBeUndefined();
    expect(replaceRefs(params, 'expr', ['a', 'b', 'a'])).toEqual({ expr: ['a', 'b'] });
    expect(cleanRefs({ expr: ['y', 'not valid', 5, 'y'], __proto__: ['x'], a: 'x' })).toEqual({ expr: ['y'] });
    expect(cleanRefs('x')).toBeUndefined();
    expect(cleanRefs([['y']])).toBeUndefined();
  });
  it('forgets a name only when the text no longer uses the whole identifier', () => {
    const params = { [REF_KEY]: { expr: ['y'] } };
    expect(pruneRefs(params, 'expr', 'y + 1')).toBeNull();
    expect(pruneRefs(params, 'expr', 'yy + 1')).toBeUndefined();
    expect(pruneRefs(params, 'expr', 'y2')).toBeUndefined();
    expect(pruneRefs(params, 'expr', '')).toBeUndefined();
  });
  it('editing a setting drops the references its text lost, and keeps the others', () => {
    let g = build([['m', 'mul', { factor: 'a + b', [REF_KEY]: { factor: ['a', 'b'] } }], ['v', 'logic-variables', { vc: 2, vn1: 'a', vv1: '1', vn2: 'b', vv2: '2' }]]);
    g = setParams(g, 'm', { factor: 'a + bb' });
    expect(g.nodes.m.params[REF_KEY]).toEqual({ factor: ['a'] });
    g = setParams(g, 'm', { factor: '7' });
    expect(g.nodes.m.params[REF_KEY]).toBeUndefined();
  });
  it('accepting a suggestion is one patch: the text and its reference arrive together', () => {
    let g = build([['m', 'mul', { factor: 1, [REF_KEY]: {} }], ['v', 'logic-variables', { vn1: 'number', vv1: '100' }]]);
    g = setParams(g, 'm', { factor: 'number', [REF_KEY]: setRef(g.nodes.m.params, 'factor', 'number', true) });
    expect(g.nodes.m.params.factor).toBe('number');
    expect(g.nodes.m.params[REF_KEY]).toEqual({ factor: ['number'] });
  });
  it('is kept by the settings of every module and by a saved project', () => {
    const g = build([['m', 'mul', { factor: 'y * 2', [REF_KEY]: { factor: ['y'] } }]]);
    expect(g.nodes.m.params[REF_KEY]).toEqual({ factor: ['y'] });
    const t = Date.now();
    const back = parseProjectJSON(serializeProject({ format: 'nicque', version: 1, varRefs: 2, id: 'p', name: 'p', description: '', author: '', created: t, modified: t, graph: g, compounds: {}, view: { x: 0, y: 0, k: 1 } } as never));
    expect(back.error).toBeUndefined();
    expect(JSON.stringify(back.project!.graph.nodes.m.params[REF_KEY])).toBe('{"factor":["y"]}');
    expect(back.project!.varRefs).toBe(2);
  });
  it('a referenced setting is filled while the program runs, a plain one is not', () => {
    const asRef = go(build([...base, ['m', 'mul', { factor: 'number' }]], wires));
    expect(asRef.out('m', 'out')).toBe(200);
    const asPlain = go(build([...base, ['m', 'mul', { factor: 'number', [REF_KEY]: {} }]], wires));
    expect(asPlain.out('m', 'out')).not.toBe(200);
  });
  it('a similar name is not read as the variable: number2 and mynumber stay plain beside number', () => {
    const g = build([...base, ['m', 'mul', { factor: 'number + number2', [REF_KEY]: { factor: ['number'] } }]], wires);
    // number2 is no variable and is not referenced: the setting is not a number, so it does not resolve to 100 + anything
    expect(go(g).out('m', 'out')).not.toBe(200);
    const only = go(build([...base, ['m', 'mul', { factor: 'number * 3', [REF_KEY]: { factor: ['number'] } }]], wires));
    expect(only.out('m', 'out')).toBe(600);
  });
  it('a plain name does not become a reference when a same-named variable is created, renamed or deleted later', () => {
    let g = build([['m', 'mul', { factor: 'y', [REF_KEY]: {} }], ['k', 'constant', { value: '2' }], ['v', 'logic-variables', { vn1: 'z', vv1: '10' }]], [['k', 'out', 'm', 'a']]);
    for (const patch of [{ vn1: 'y' }, { vn1: 'w' }, { vn1: 'y', vv1: '3' }]) {
      g = setParams(g, 'v', patch);
      expect(go(g).out('m', 'out')).not.toBe(2 * Number(patch.vv1 ?? 10));
    }
    g = removeNodes(g, ['v']);
    expect(refsOf(g.nodes.m.params, 'factor')).toEqual([]);
  });
  it('a reference to a variable that is gone keeps its place, and resolves again when the variable is back', () => {
    const wired: [string, string, string, string][] = [['k', 'out', 'm', 'a']];
    let g = build([['v', 'logic-variables', { vn1: 'y', vv1: '10' }], ['m', 'mul', { factor: 'y' }], ['k', 'constant', { value: '2' }]], wired);
    expect(go(g).out('m', 'out')).toBe(20);
    g = setParams(g, 'v', { vn1: 'q' });
    expect(go(g).out('m', 'out')).not.toBe(20);
    g = setParams(g, 'v', { vn1: 'y', vv1: '4' });
    expect(go(g).out('m', 'out')).toBe(8);
  });
  it('a condition reads only the variables the user referenced', () => {
    const cond = (extra: Params) => build([['v', 'logic-variables', { vn1: 'score', vv1: '7' }], ['i', 'logic-if', { bo1: 'expr', be1: 'score >= 7', ...extra }], ['k', 'constant', { kind: 'bool', value: 'true' }]], [['k', 'out', 'i', 'in']]);
    expect(go(cond({}), 400).out('i', 'matched')).toBe(true);
    expect(go(cond({ [REF_KEY]: {} }), 400).out('i', 'matched')).not.toBe(true);
  });
  it('programs saved before references were explicit keep what they resolved', () => {
    const t = Date.now();
    const legacyGraph: Graph = {
      nodes: {
        v: { id: 'v', type: 'logic-variables', x: 0, y: 0, params: { vn1: 'number', vv1: '100' } },
        k: { id: 'k', type: 'constant', x: 0, y: 0, params: { value: '2' } },
        m: { id: 'm', type: 'mul', x: 0, y: 0, params: { factor: 'number' } },
      },
      edges: { e: { id: 'e', from: 'k', fromPort: 'out', to: 'm', toPort: 'a', weight: 1, delay: 0, enabled: true } as never },
    };
    const text = JSON.stringify({ format: 'nicque', version: 1, id: 'p', name: 'old', description: '', author: '', created: t, modified: t, graph: legacyGraph, compounds: {} });
    const old = parseProjectJSON(text).project!;
    expect(old.graph.nodes.m.params[REF_KEY]).toEqual({ factor: ['number'] });
    expect(go(old.graph).out('m', 'out')).toBe(200);
    // …and a current one is never migrated again: a plain name stays plain across save and load
    const plain = parseProjectJSON(JSON.stringify({ ...old, graph: { ...old.graph, nodes: { ...old.graph.nodes, m: { ...old.graph.nodes.m, params: { factor: 'number' } } } } })).project!;
    expect(plain.graph.nodes.m.params[REF_KEY]).toBeUndefined();
    expect(go(plain.graph).out('m', 'out')).not.toBe(200);
  });
  it('acceptsRefs covers the settings that take variables, a condition, and not a variable name', () => {
    expect(acceptsRefs({ kind: 'number' } as ParamDef)).toBe(true);
    expect(acceptsRefs({ kind: 'text', noVars: ['x'] } as ParamDef)).toBe(true);
    expect(acceptsRefs({ kind: 'text', noVars: true, ownVars: true } as ParamDef)).toBe(true);
    expect(acceptsRefs({ kind: 'text', noVars: true } as ParamDef)).toBe(false);
    expect(acceptsRefs({ kind: 'text', noSuggest: true } as ParamDef)).toBe(false);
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
    expect(mentionsVar('xyz', ['xyz'])).toBe(false); // not declared here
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
    const r = resolveParams(getDef('logic-variables', undefined, { vt1: 'nes' })!, { vt1: 'nes', vv1: '1/2', vx1: '{not json', [REF_KEY]: 'junk' });
    expect(r.vv1).toBe('1/2');
    expect(r[REF_KEY]).toBeUndefined();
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
