import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import { compatibility } from './util';
import type { Graph, Params } from './types';

type Feed = { id: string; type: string; params: Params; from: string; to: string };

function build(type: string, params: Params, feeds: Feed[]) {
  let g: Graph = emptyGraph();
  g = addNode(g, type, 400, 0, params, undefined, 'n').graph;
  for (const f of feeds) {
    g = addNode(g, f.type, 0, 100, f.params, undefined, f.id).graph;
    const r = connect(g, f.id, f.from, 'n', f.to);
    if (r.error) throw new Error(r.error);
    g = r.graph;
  }
  const e = new Engine(50);
  e.load(flatten(g));
  e.runFor(300);
  return e;
}
const list = (id: string, items: unknown[], to: string): Feed => ({ id, type: 'array', params: { items: JSON.stringify(items) }, from: 'out', to });
const val = (e: Engine, port = 'out') => e.nodes.get('n')!.outputs[port]?.v;
const num = (v: unknown): unknown => (Array.isArray(v) ? v.map(num) : v === null ? null : Number(String(v)));
const status = (e: Engine) => e.nodes.get('n')!.status;

describe('lists as operands', () => {
  it('lets a list drive number inputs, one item at a time', () => {
    const e = build('add', {}, [list('l', [1, 2, 3], 'a')]);
    expect(num(val(e))).toEqual([1, 2, 3]);
    const f = build('add', { offset: 10 }, [list('l', [1, 2, 3], 'a')]);
    expect(num(val(f))).toEqual([11, 12, 13]);
  });

  it('adds two lists item by item, like matrices, rather than counting entries', () => {
    const e = build('add', {}, [list('l', [1, 2, 3], 'a'), list('m', [10, 20, 30], 'b')]);
    expect(num(val(e))).toEqual([11, 22, 33]);
  });

  it('stretches a single value or a one-item list over a longer list', () => {
    const e = build('mul', {}, [list('l', [1, 2, 3], 'a'), list('m', [5], 'b')]);
    expect(num(val(e))).toEqual([5, 10, 15]);
  });

  it('keeps the shortest length when two lists differ, and says so', () => {
    const e = build('add', {}, [list('l', [1, 2, 3], 'a'), list('m', [10, 20], 'b')]);
    expect(num(val(e))).toEqual([11, 22]);
    expect(status(e).level).toBe('warn');
    expect(status(e).message).toMatch(/differ in length/);
  });

  it('works through lists of lists (a matrix) by rows and columns', () => {
    const e = build('add', { offset: 1 }, [list('l', [[1, 2], [3, 4]], 'a')]);
    expect(num(val(e))).toEqual([[2, 3], [4, 5]]);
  });

  it('gives an empty list for an empty list', () => {
    const e = build('add', {}, [list('l', [], 'a')]);
    expect(val(e)).toEqual([]);
  });

  it('works through a list of text on text inputs', () => {
    const e = build('str-case', { mode: 'upper' }, [list('l', ['ab', 'cd'], 'in')]);
    expect(val(e)).toEqual(['AB', 'CD']);
  });

  it('turns every item into text for a text input, whatever its type: ["8", 910, "x"]', () => {
    const e = build('str-case', { mode: 'upper' }, [list('l', ['8', 910, 'x'], 'in')]);
    expect(val(e)).toEqual(['8', '910', 'X']);
    expect(status(e).level).toBe('ok');
    const r = build('str-reverse', {}, [list('l', ['8', 910, 'x'], 'in')]);
    expect(val(r)).toEqual(['8', '019', 'x']);
  });

  it('reads the numbers in a mixed list and flags only the item that is not a number: ["8", 910, "x"]', () => {
    const e = build('add', {}, [list('l', ['8', 910, 'x'], 'a')]);
    expect(num(val(e))).toEqual([8, 910, null]);
    expect(status(e).level).toBe('warn');
    expect(status(e).message).toMatch(/can’t be converted to num.*\(item 3\)/);
  });

  it('errors when no item can be used', () => {
    const e = build('add', {}, [list('l', ['x', 'y'], 'a')]);
    expect(status(e).level).toBe('error');
    expect(val(e)).toBeUndefined();
  });

  it('lists of numbers work on text modifiers too', () => {
    const e = build('str-len', {}, [list('l', [1, 22, 333], 'in')]);
    expect(num(val(e))).toEqual([1, 2, 3]);
  });

  it('turns true/false inputs into one answer per item', () => {
    const e = build('gate-and', {}, [list('l', [true, true, false], 'a'), list('m', [true, false, false], 'b')]);
    expect(val(e)).toEqual([true, false, false]);
    const n = build('gate-not', {}, [list('l', [true, 0, 'yes'], 'a')]);
    expect(val(n)).toEqual([false, true, false]);
  });

  it('puts every output pin in a list', () => {
    const e = build('str-find', { sub: 'b' }, [list('l', ['abc', 'xyz'], 'in')]);
    expect(num(val(e, 'index'))).toEqual([1, -1]);
    expect(val(e, 'found')).toEqual([true, false]);
  });

  it('lets a list drive a setting pin, one setting per item', () => {
    const e = build('add', {}, [list('l', [1, 1, 1], 'a'), list('m', [0, 5, 10], 'p:offset')]);
    expect(num(val(e))).toEqual([1, 6, 11]);
  });

  it('works through operands that are typed “any” but stand for one value', () => {
    const e = build('compare', { op: '>', fallback: '2' }, [list('l', [1, 2, 3], 'a')]);
    expect(val(e)).toEqual([false, false, true]);
    const i = build('invert', { mode: 'negate' }, [list('l', [1, true, 'x'], 'in')]);
    const r = val(i) as unknown[];
    expect(Number(String(r[0]))).toBe(-1);
    expect(r[1]).toBe(false);
    expect(r[2]).toBeNull();
  });

  it('leaves modules that take a whole list alone', () => {
    const e = build('array', {}, [list('l', [1, 2, 3], 'in')]);
    expect(num(val(e, 'length'))).toBe(3);
    const v = build('vector', {}, [list('l', [3, 4], 'in')]);
    expect(num(val(v, 'magnitude'))).toBe(5);
  });

  it('does not feed a list to modules that keep state over time', () => {
    const e = build('inductor', {}, [list('l', [1, 2], 'in')]);
    expect(status(e).message).toMatch(/one value at a time/);
  });

  it('keeps each item’s own memory in modules that remember (a threshold with hysteresis)', () => {
    const e = build('threshold', { threshold: 0.5, hysteresis: 0.2, mode: 'above' }, [list('l', [0.6, 0.1], 'in')]);
    expect(val(e, 'over')).toEqual([true, false]);
  });

  it('leaves single values exactly as before', () => {
    const e = build('add', { offset: 1 }, [{ id: 's', type: 'decimal', params: { value: 2 }, from: 'out', to: 'a' }]);
    expect(num(val(e))).toBe(3);
  });

  it('allows a list pin to be wired to number, true/false and picture inputs', () => {
    expect(compatibility('data', 'num').ok).toBe(true);
    expect(compatibility('data', 'bool').ok).toBe(true);
    expect(compatibility('data', 'text').ok).toBe(true);
  });
});
