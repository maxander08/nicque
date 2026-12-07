// The Logic section: Variables, If / Else, While and For. Every list is open-ended, and so are the Calculus Engine's.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten, setParams } from './graph';
import { getDef, resolveParams } from './registry';
import type { Graph, Params } from './types';
import { testRelation, coerceVar, forValue } from './logic';
import { fromInt } from './decmath';
import { calcExprCount, calcParamCount } from './modules/engines';

function build(nodes: [string, string, Params?][], wires: [string, string, string, string][] = []) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 400, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  return g;
}
function go(g: Graph, ms = 600) {
  const e = new Engine(50);
  e.load(flatten(g));
  for (let t = 0; t < ms; t += 50) e.step();
  return e;
}

describe('no limits on the Calculus Engine', () => {
  it('holds any number of expressions and parameters', () => {
    expect(calcExprCount({ fn: 100 })).toBe(100);
    expect(calcExprCount({ fn: 5000 })).toBe(5000);
    expect(calcParamCount({ pn: 250 })).toBe(250);
    expect(calcExprCount({ fn: 0 })).toBe(1);
    const def = getDef('engine-calculus', undefined, { fn: 150, pn: 120 })!;
    const out = resolveParams(def, { fn: 150, pn: 120 });
    expect(out.fn).toBe(150);
    expect(out.pn).toBe(120);
    expect(out.f150).toBe('');
    expect(out.pn120).toBeTypeOf('string');
    expect(def.inputs.filter((p) => p.param).length).toBeGreaterThan(400);
  });
  it('still works with many expressions', () => {
    const p: Params = { fn: 120, mode: 'derivative', f1: 'x^2', f120: 'x^3', at: 2, target: 120 };
    const e = go(build([['c', 'engine-calculus', p]]), 100);
    expect(e.out('c', 'value')).toBe(12);
  });
});

describe('relations', () => {
  it('compares numbers exactly, booleans and text', () => {
    expect(testRelation('10', '9', 'gt')).toBe(true);
    expect(testRelation(0.30000000000000004, '0.3', 'eq')).toBe(false);
    expect(testRelation('0.3', 0.3, 'eq')).toBe(true);
    expect(testRelation(true, 'true', 'eq')).toBe(true);
    expect(testRelation('apple', 'app', 'starts')).toBe(true);
    expect(testRelation('apple', 'ple', 'ends')).toBe(true);
    expect(testRelation([1, 2, 3], '2', 'contains')).toBe(true);
    expect(testRelation('', undefined, 'isempty')).toBe(true);
    expect(testRelation(undefined, '5', 'gt')).toBe(false);
    expect(testRelation(undefined, '5', 'ne')).toBe(true);
    expect(testRelation(0, '', 'istrue')).toBe(false);
    expect(testRelation('abc', 'abd', 'lt')).toBe(true);
  });
  it('turns values into the type of a variable', () => {
    expect(coerceVar('5', 'auto')).toBe(5);
    expect(coerceVar('true', 'auto')).toBe(true);
    expect(coerceVar('hello', 'auto')).toBe('hello');
    expect(coerceVar('hello', 'number')).toBeUndefined();
    expect(coerceVar(3, 'text')).toBe('3');
    expect(coerceVar('no', 'boolean')).toBe(true);
    expect(coerceVar('false', 'boolean')).toBe(false);
  });
  it('counts up and down exactly', () => {
    const d = (n: number) => fromInt(n);
    expect(forValue(d(1), d(3), d(1), 2)?.more).toBe(true);
    expect(forValue(d(1), d(3), d(1), 3)?.more).toBe(false);
    expect(forValue(d(5), d(1), d(2), 2)?.more).toBe(true);
    expect(forValue(d(5), d(1), d(2), 3)?.more).toBe(false);
    expect(forValue(d(5), d(1), d(0), 0)).toBeNull();
  });
});

describe('Variables', () => {
  it('holds any number of variables, each with its own pins', () => {
    const def = getDef('logic-variables', undefined, { vc: 40 })!;
    expect(def.outputs.filter((p) => /^v\d+$/.test(p.id)).length).toBe(40);
    expect(def.inputs.filter((p) => /^set\d+$/.test(p.id)).length).toBe(40);
    expect(def.dim!.h).toBeGreaterThan(132);
    const big = getDef('logic-variables', undefined, { vc: 500 })!;
    expect(big.outputs.length).toBeGreaterThan(500);
  });
  it('starts with its starting values and keeps what is set', () => {
    const g = build([
      ['v', 'logic-variables', { vc: 2, vn1: 'score', vv1: '7', vn2: 'who', vv2: 'Ada' }],
      ['k', 'constant', { value: 42 }],
    ], [['k', 'out', 'v', 'set1']]);
    const e = go(g);
    expect(e.out('v', 'v1')).toBe(42);
    expect(e.out('v', 'v2')).toBe('Ada');
    expect(e.out('v', 'all')).toEqual([42, 'Ada']);
    expect(getDef('logic-variables', undefined, { vc: 2, vn1: 'score' })!.outputs.find((p) => p.id === 'v1')!.label).toBe('score');
  });
  it('supports nested variables and publishes their qualified global names', () => {
    const p = { vc: 1, vn1: 'player', vs1: 1, vn1_1: 'stats', vs1_1: 1, vn1_1_1: 'score', vv1_1_1: '12' };
    const d = getDef('logic-variables', undefined, p)!;
    expect(d.outputs.map((x) => x.id)).toContain('v1_1_1');
    expect(d.outputs.find((x) => x.id === 'v1_1_1')!.label).toBe('player.stats.score');
    const e = go(build([['v', 'logic-variables', p]]));
    expect(e.getVar('player.stats.score')).toEqual({ found: true, value: 12 });
    expect(e.out('v', 'all')).toEqual([0, 0, 12]);
  });
  it('counts through a feedback loop', () => {
    const g = build([
      ['v', 'logic-variables', { vv1: '0' }],
      ['a', 'add', { offset: 1 }],
    ], [['v', 'v1', 'a', 'a'], ['a', 'out', 'v', 'set1']]);
    // Adder has no trigger: the loop settles on its own and must not run away.
    const e = go(g, 1000);
    expect(Number(e.out('v', 'v1'))).toBeGreaterThan(1);
  });
  it('drops wires to the pins of a variable that was removed', () => {
    let g = build([['v', 'logic-variables', { vc: 3 }], ['k', 'constant', { value: 1 }]], [['k', 'out', 'v', 'set3']]);
    expect(Object.keys(g.edges).length).toBe(1);
    g = setParams(g, 'v', { vc: 2 });
    expect(Object.keys(g.edges).length).toBe(0);
  });
});

describe('global variables', () => {
  it('fills numeric expressions and text settings with live variable values', () => {
    const g = build([
      ['v', 'logic-variables', { vn1: 'score', vv1: '7' }],
      ['k', 'constant', { value: '2' }],
      ['m', 'mul', { factor: 'score * 2', _ref: { factor: ['score'] } }],
      ['s', 'constant', { kind: 'text', value: 'Score: score', _ref: { value: ['score'] } }],
    ], [['k', 'out', 'm', 'a']]);
    const e = go(g, 400);
    expect(e.out('m', 'out')).toBe(28);
    expect(e.out('s', 'out')).toBe('Score: 7');
  });

  it('re-evaluates settings that use a variable when that variable changes', () => {
    let g = build([
      ['v', 'logic-variables', { vn1: 'score', vv1: '7' }],
      ['k', 'constant', { value: '2' }],
      ['m', 'mul', { factor: 'score * 2', _ref: { factor: ['score'] } }],
    ], [['k', 'out', 'm', 'a']]);
    const e = new Engine(50);
    e.load(flatten(g));
    e.run(6);
    expect(e.out('m', 'out')).toBe(28);
    g = setParams(g, 'v', { vv1: '4' });
    e.load(flatten(g));
    e.run(6);
    expect(e.out('m', 'out')).toBe(16);
  });

  it('lets an If expression test a global variable', () => {
    const g = build([
      ['i', 'logic-if', { bo1: 'expr', be1: 'score >= 7', _ref: { be1: ['score'] } }],
      ['v', 'logic-variables', { vn1: 'score', vv1: '7' }],
      ['k', 'constant', { kind: 'bool', value: 'true' }],
    ], [['k', 'out', 'i', 'in']]);
    const e = go(g, 400);
    expect(e.out('i', 'o1')).toBe(true);
    expect(e.out('i', 'matched')).toBe(true);
  });
});

describe('If / Else', () => {
  const chain = (x: number, extra: Params = {}) => build([
    ['i', 'logic-if', { bn: 3, ba1: '', bo1: 'gt', bb1: '30', bo2: 'gt', bb2: '20', bo3: 'gt', bb3: '10', ...extra }],
    ['k', 'constant', { value: x }],
  ], [['k', 'out', 'i', 'ba1'], ['k', 'out', 'i', 'ba2'], ['k', 'out', 'i', 'ba3']]);
  it('sends the value to the first branch that holds, and to Else when none does', () => {
    let e = go(chain(35));
    expect(e.out('i', 'o1')).toBe(35); expect(e.out('i', 'o2')).toBeUndefined(); expect(e.out('i', 'index')).toBe(1);
    e = go(chain(25));
    expect(e.out('i', 'o1')).toBeUndefined(); expect(e.out('i', 'o2')).toBe(25); expect(e.out('i', 'o3')).toBeUndefined(); expect(e.out('i', 'index')).toBe(2);
    e = go(chain(5));
    expect(e.out('i', 'else')).toBe(5); expect(e.out('i', 'index')).toBe(0); expect(e.out('i', 'matched')).toBe(false);
  });
  it('can let every branch that holds fire', () => {
    const e = go(chain(35, { mode: 'all' }));
    expect(e.out('i', 'o1')).toBe(35); expect(e.out('i', 'o2')).toBe(35); expect(e.out('i', 'o3')).toBe(35);
  });
  it('names its pins after the branches and holds any number of them', () => {
    const def = getDef('logic-if', undefined, { bn: 60, bl2: 'Hot' })!;
    expect(def.outputs.filter((p) => /^o\d+$/.test(p.id)).length).toBe(60);
    expect(def.outputs.find((p) => p.id === 'o2')!.label).toBe('Hot');
    expect(def.outputs.find((p) => p.id === 'o3')!.label).toBe('Else if 3');
    expect(getDef('logic-if', undefined, { else: false })!.outputs.some((p) => p.id === 'else')).toBe(false);
  });
  it('allows an If branch to contain its own branch and Else output', () => {
    const p = { bn: 1, bo1: 'expr', be1: 'true', bs1: 1, bo1_1: 'expr', be1_1: 'false' };
    const def = getDef('logic-if', undefined, p)!;
    expect(def.outputs.map((x) => x.id)).toContain('o1_1');
    expect(def.outputs.map((x) => x.id)).toContain('else1');
    const g = build([['i', 'logic-if', p], ['k', 'constant', { kind: 'bool', value: 'true' }]], [['k', 'out', 'i', 'in']]);
    const e = go(g);
    expect(e.out('i', 'o1')).toBe(true);
    expect(e.out('i', 'o1_1')).toBeUndefined();
    expect(e.out('i', 'else1')).toBe(true);
  });
});

describe('logic gates and arithmetic modules', () => {
  it('registers and evaluates all seven Boolean gates', () => {
    const gates = ['not', 'or', 'nor', 'xor', 'xnor', 'and', 'nand'] as const;
    const nodes: [string, string, Params?][] = [
      ['a', 'constant', { kind: 'bool', value: 'true' }],
      ['b', 'constant', { kind: 'bool', value: 'false' }],
      ...gates.map((name) => [name, `gate-${name}`] as [string, string]),
    ];
    const wires: [string, string, string, string][] = [];
    for (const name of gates) {
      wires.push(['a', 'out', name, 'a']);
      if (name !== 'not') wires.push(['b', 'out', name, 'b']);
    }
    const e = go(build(nodes, wires));
    expect(gates.map((name) => e.out(name, 'out'))).toEqual([false, true, false, true, false, false, true]);
    expect(getDef('gate-xnor')!.category).toBe('Logic Gates');
  });

  it('supports the new Exponent and Modulo nodes', () => {
    const g = build([
      ['base', 'constant', { value: '2' }],
      ['power', 'exp', { power: -2 }],
      ['value', 'constant', { value: '5.5' }],
      ['remainder', 'mod', { modulus: 2 }],
    ], [['base', 'out', 'power', 'a'], ['value', 'out', 'remainder', 'a']]);
    const e = go(g);
    expect(e.out('power', 'out')).toBe(0.25);
    expect(e.out('remainder', 'out')).toBe(1.5);
  });
});

describe('loops', () => {
  it('While goes round until its condition stops holding', () => {
    const w = build([['w', 'logic-while', { cn: 1, ca1: '1', co1: 'lt', cb1: '3', limit: 4, pace: 100 }]]);
    const e = go(w, 2000);
    // 1 < 3 never changes, so only the safety stop ends it.
    expect(e.out('w', 'running')).toBe(false);
    expect(e.out('w', 'index')).toBe(4);
    expect(e.out('w', 'done')).toBe(4);
  });
  it('While with a false condition goes round zero times, or once with “always once”', () => {
    let e = go(build([['w', 'logic-while', { ca1: '5', co1: 'lt', cb1: '3' }]]));
    expect(e.out('w', 'index')).toBe(0); expect(e.out('w', 'done')).toBe(0);
    e = go(build([['w', 'logic-while', { ca1: '5', co1: 'lt', cb1: '3', once: true }]]));
    expect(e.out('w', 'done')).toBe(1);
  });
  it('While can wait for Start, and Until turns the test round', () => {
    let e = go(build([['w', 'logic-while', { auto: false, ca1: '1', co1: 'lt', cb1: '3', limit: 3 }]]));
    expect(e.out('w', 'running')).toBe(false); expect(e.out('w', 'index')).toBe(0);
    e = go(build([['w', 'logic-while', { kind: 'until', ca1: '1', co1: 'gt', cb1: '3', limit: 2 }]]));
    expect(e.out('w', 'done')).toBe(2);
  });
  it('While holds any number of conditions', () => {
    const def = getDef('logic-while', undefined, { cn: 75 })!;
    expect(def.inputs.filter((p) => /^c[ab]\d+$/.test(p.id)).length).toBe(150);
    const e = go(build([['w', 'logic-while', { cn: 3, join: 'any', ca1: '1', co1: 'gt', cb1: '5', ca2: '1', co2: 'gt', cb2: '5', ca3: '9', co3: 'gt', cb3: '5', limit: 2 }]]));
    expect(e.out('w', 'done')).toBe(2);
  });
  it('For counts up and down, and a zero step is an error', () => {
    const body: number[] = [];
    const g = build([['f', 'logic-for', { from: 1, to: 4, step: 1, pace: 50 }]]);
    const e = new Engine(50);
    e.load(flatten(g));
    for (let t = 0; t < 1000; t += 50) { e.step(); const b = e.out('f', 'body'); if (typeof b === 'number' && body[body.length - 1] !== b) body.push(b); }
    expect(body).toEqual([1, 2, 3, 4]);
    expect(e.out('f', 'done')).toBe(4);
    const d = go(build([['f', 'logic-for', { from: 3, to: 1, step: 1 }]]), 1000);
    expect(d.out('f', 'done')).toBe(3);
    const z = go(build([['f', 'logic-for', { step: 0 }]]));
    expect(z.diagnostics().some((x) => x.level === 'error')).toBe(true);
  });
  it('runs a nested For loop to completion on each outer iteration', () => {
    const p = { from: 1, to: 2, step: 1, pace: 50, ls: 1, 'from@1': 1, 'to@1': 2, 'step@1': 1 };
    const def = getDef('logic-for', undefined, p)!;
    expect(def.outputs.map((x) => x.id)).toContain('body@1');
    expect(def.outputs.map((x) => x.id)).toContain('done@1');
    const e = go(build([['f', 'logic-for', p]]), 2000);
    expect(e.out('f', 'done')).toBe(2);
    expect(e.out('f', 'index@1')).toBe(2);
    expect(e.out('f', 'done@1')).toBe(2);
  });
  it('Stop ends a loop at once', () => {
    const g = build([['f', 'logic-for', { from: 1, to: 1000000, pace: 50 }], ['s', 'constant', { value: true }], ['d', 'delay', { ms: 300 }]], [['s', 'out', 'd', 'in'], ['d', 'out', 'f', 'stop']]);
    const e = go(g, 1000);
    expect(e.out('f', 'running')).toBe(false);
    expect(Number(e.out('f', 'index'))).toBeLessThan(10);
  });
  it('a While loop and a variable count to 3 and stop', () => {
    const g = build([
      ['v', 'logic-variables', { vv1: '0' }],
      ['w', 'logic-while', { ca1: '', co1: 'lt', cb1: '3', pace: 100 }],
      ['a', 'add', { offset: 1 }],
      ['r', 'register'],
    ], [['v', 'v1', 'w', 'ca1'], ['v', 'v1', 'a', 'a'], ['w', 'body', 'r', 'store'], ['a', 'out', 'r', 'in'], ['r', 'out', 'v', 'set1']]);
    const e = go(g, 3000);
    expect(e.out('v', 'v1')).toBe(3);
    expect(e.out('w', 'done')).toBe(3);
    expect(e.out('w', 'running')).toBe(false);
  });
});
