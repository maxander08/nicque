// The infinity switch under a minimum (−∞) or a maximum (+∞): Counter, Attention and Decision.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import type { Graph, Params } from './types';
import { toText } from './util';
import { getDef, resolveParams } from './registry';
import { zhHans } from '../i18n/zh-Hans';
import { zhHant } from '../i18n/zh-Hant';
import { textGlyph } from '../ui/textGlyph';

function build(nodes: [string, string, Params?][], wires: [string, string, string, string][] = [], ms = 300) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) {
    const r = connect(g, a, ap, b, bp);
    if (r.error) throw new Error(r.error);
    g = r.graph;
  }
  const e = new Engine(50);
  e.load(flatten(g));
  e.runFor(ms);
  return e;
}
const count = (extra: Params, ms: number, wires: [string, string, string, string][] = [['p', 'out', 'c', 'inc']]) =>
  Number(toText(build([['p', 'pulse', { period: 100, width: 20 }], ['c', 'counter', extra]], wires, ms).out('c', 'out')));

describe('Counter: Minimum is −∞ / Maximum is +∞', () => {
  it('stops at Maximum by default and counts on past it with Maximum is +∞', () => {
    expect(count({ max: 3 }, 2000)).toBe(3);
    expect(count({ max: 3, maxInf: true }, 2000)).toBeGreaterThan(10);
  });
  it('counts down past Minimum with Minimum is −∞', () => {
    expect(count({ step: -1, min: -2 }, 1500, [['p', 'out', 'c', 'inc']])).toBe(-2);
    expect(count({ step: -1, min: -2, minInf: true }, 1500, [['p', 'out', 'c', 'inc']])).toBeLessThan(-5);
  });
  it('wraps between two finite limits, and stops at the one that is left when the other is infinite', () => {
    const w = count({ max: 3, wrap: true }, 2000);
    expect(w).toBeGreaterThanOrEqual(0); expect(w).toBeLessThanOrEqual(3);
    expect(count({ max: 3, wrap: true, minInf: true }, 2000)).toBe(3);
    expect(count({ step: -1, min: -3, wrap: true, maxInf: true }, 2000)).toBe(-3);
  });
  it('has a bool setting pin for each switch, next to the number it belongs to', () => {
    const def = getDef('counter')!;
    for (const k of ['minInf', 'maxInf']) {
      const pin = def.inputs.find((p) => p.id === `p:${k}`)!;
      expect(pin).toBeTruthy(); expect(pin.type).toBe('bool'); expect(pin.param).toBe(k);
    }
    const keys = def.params.map((p) => p.key);
    expect(keys.indexOf('minInf')).toBe(keys.indexOf('min') + 1);
    expect(keys.indexOf('maxInf')).toBe(keys.indexOf('max') + 1);
    expect(resolveParams(def, { minInf: true, maxInf: 'x' })).toMatchObject({ minInf: true, maxInf: false });
  });
  it('is driven by a signal on the switch pin', () => {
    const e = build([['p', 'pulse', { period: 100, width: 20 }], ['k', 'constant', { kind: 'bool', value: 'true' }], ['c', 'counter', { max: 3 }]], [['p', 'out', 'c', 'inc'], ['k', 'out', 'c', 'p:maxInf']], 2000);
    expect(Number(toText(e.out('c', 'out')))).toBeGreaterThan(10);
  });
});

describe('Attention and Decision: minimum is −∞', () => {
  it('Attention drops a weak winner unless Minimum salience is −∞', () => {
    const run = (extra: Params) => toText(build([['k', 'constant', { value: '0.01' }], ['a', 'attention', { min: 5, ...extra }]], [['k', 'out', 'a', 'a']]).out('a', 'index'));
    expect(run({})).toBe('-1');
    expect(run({ minInf: true })).toBe('0');
  });
  it('Decision refuses a low score unless Minimum score is −∞', () => {
    const run = (extra: Params) => toText(build([['k', 'constant', { value: '1' }], ['d', 'decision', { min: 50, ...extra }]], [['k', 'out', 'd', 'a']]).out('d', 'choice'));
    expect(run({})).toBe('-1');
    expect(run({ minInf: true })).toBe('0');
  });
  it('all three modules mark their limit and have the switch pin', () => {
    for (const t of ['counter', 'attention', 'decision']) {
      const def = getDef(t)!;
      const lim = def.params.filter((p) => p.kind === 'number' && p.unboundedBy);
      expect(lim.length).toBeGreaterThan(0);
      for (const p of lim) expect(def.inputs.some((i) => i.id === `p:${(p as any).unboundedBy}` && i.type === 'bool')).toBe(true);
    }
  });
});

describe('texts and glyphs', () => {
  const labels = ['Minimum is −∞', 'Maximum is +∞', 'Minimum salience is −∞', 'Minimum score is −∞', 'Not used while “{label}” is on.'];
  it('are translated into both Chinese scripts', () => {
    for (const l of labels) { expect(zhHans[l], l).toBeTruthy(); expect(zhHant[l], l).toBeTruthy(); }
    for (const t of ['counter', 'attention', 'decision']) for (const p of getDef(t)!.params) if (p.key.endsWith('Inf')) { expect(zhHans[p.label]).toBeTruthy(); expect(zhHans[p.doc]).toBeTruthy(); expect(zhHant[p.doc]).toBeTruthy(); }
  });
  it('pins the emoji-capable node glyphs to their text form', () => {
    expect(textGlyph('⏸')).toBe('⏸\uFE0E');
    expect(textGlyph('⏸\uFE0F')).toBe('⏸\uFE0E');
    expect(textGlyph('#')).toBe('#');
    expect(textGlyph('SEQ')).toBe('SEQ');
    for (const t of ['pulse', 'timer', 'stopwatch', 'alarm']) expect(textGlyph(getDef(t)!.glyph)).toMatch(/\uFE0E$/);
  });
});
