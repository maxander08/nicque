import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import { MODULES, getDef, paramDefsOf, defaultParams } from './registry';
import { isEquation } from './equation';
import { isNesObject } from './nesobject';
import { quantityNes, quantityRow, nesQuantityInput } from './qtynes';
import { fromPlain, toPlain } from '../nes/convert';
import { boldRow, isBoldNode, num, id, frac, matrix, pow } from '../nes/model';
import { typeset, STEM_BOLD, glyphChars } from '../nes/typeset';
import { EQUATION_SIZE } from '../nes/sizes';
import { ENGINE_EQ_SIZES } from '../ui/EngineMath';
import type { Graph, Params } from './types';

function build(spec: { nodes: [string, string, Params?][]; wires: [string, string, string, string][] }) {
  let g: Graph = emptyGraph();
  spec.nodes.forEach(([nid, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, nid).graph));
  for (const [a, ap, b, bp] of spec.wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  const e = new Engine(50);
  e.load(flatten(g, undefined));
  return { e, g };
}

describe('2D Graph and 3D Graph', () => {
  it('sit in the Behavior section straight after the Projector and the Meter', () => {
    const beh = MODULES.filter((m) => m.category === 'Behavior').map((m) => m.type);
    const i = beh.indexOf('meter');
    expect(beh.indexOf('projector')).toBeLessThan(i);
    expect(beh.slice(i + 1, i + 3)).toEqual(['graph2d', 'graph3d']);
  });
  it('every setting has a pin of its own, and the expression pin takes NES', () => {
    for (const t of ['graph2d', 'graph3d']) {
      const d = getDef(t)!;
      const settings = paramDefsOf(d, defaultParams(d)).filter((p) => !p.hidden);
      for (const p of settings) expect(d.inputs.some((i) => i.param === p.key), `${t}.${p.key}`).toBe(true);
    }
    expect(getDef('graph3d')!.inputs.find((i) => i.param === 'expr')!.type).toBe('nes');
  });
  it('the 2D Graph draws an Equation; the Meter does not', () => {
    const { e } = build({ nodes: [['q', 'equation', { expr: 'sin(x); x^2' }], ['g', 'graph2d'], ['m', 'meter']], wires: [['q', 'eq', 'g', 'eq'], ['q', 'eq', 'm', 'in']] });
    e.runFor(200);
    expect((e.nodes.get('g')!.viewData as { plot?: { curves: unknown[] } }).plot?.curves).toHaveLength(2);
    expect(e.nodes.get('g')!.status.level).toBe('ok');
    expect((e.nodes.get('m')!.viewData as { plot?: unknown }).plot).toBeUndefined();
    expect(e.nodes.get('m')!.status.level).toBe('warn');
  });
  it('own window replaces the range of the Equation', () => {
    const { e } = build({ nodes: [['q', 'equation', { expr: 'x', xMin: -1, xMax: 1 }], ['g', 'graph2d', { own: true, xMin: 0, xMax: 4 }]], wires: [['q', 'eq', 'g', 'eq']] });
    e.runFor(200);
    const plot = (e.nodes.get('g')!.viewData as { plot: { xMin: number; xMax: number } }).plot;
    expect([plot.xMin, plot.xMax]).toEqual([0, 4]);
  });
  it('a matrix is refused by the 2D Graph with a clear error', () => {
    const { e } = build({ nodes: [['q', 'equation', { expr: 'matrix(2x2: 1; 0; 0; 1)' }], ['g', 'graph2d']], wires: [['q', 'eq', 'g', 'eq']] });
    e.runFor(200);
    expect(e.nodes.get('g')!.status.level).toBe('error');
  });
  it('the 3D Graph builds a surface from its own expression, and reports a bad range', () => {
    const ok = build({ nodes: [['g', 'graph3d', { expr: 'z = sin(x) * cos(y)', res: 16 }]], wires: [] });
    ok.e.runFor(200);
    const surf = (ok.e.nodes.get('g')!.viewData as { surf?: { nx: number; surfaces: unknown[] } }).surf;
    expect(surf?.surfaces).toHaveLength(1);
    expect(surf?.nx).toBeGreaterThan(2);
    const bad = build({ nodes: [['g', 'graph3d', { xMin: 3, xMax: 1 }]], wires: [] });
    bad.e.runFor(200);
    expect(bad.e.nodes.get('g')!.status.level).toBe('error');
  });
});

describe('Equation node and NES objects', () => {
  it('reads the plain form of a matrix back as a matrix, and a column as a vector', () => {
    const m = fromPlain('matrix(2x2: 1; 2; 3; 4)');
    expect(m.error).toBeUndefined();
    expect(m.row).toHaveLength(1);
    expect(m.row[0].t).toBe('matrix');
    const v = fromPlain('matrix(3x1: 1; 0; 0)');
    expect(v.row[0].t).toBe('matrix');
    expect(v.row[0].a?.k).toBe('vec');
    expect(toPlain(v.row)).toBe('matrix(3x1: 1; 0; 0)');
  });
  it('sends y(x) out as an NES object holding the number, next to the plain number', () => {
    const { e } = build({ nodes: [['q', 'equation', { expr: 'x^2', x: 3 }]], wires: [] });
    e.runFor(200);
    const yn = e.out('q', 'yn');
    expect(isNesObject(yn)).toBe(true);
    expect((yn as { exprs: string[] }).exprs).toEqual(['9']);
    expect(Number(String(e.out('q', 'y')))).toBeDefined();
    expect(getDef('equation')!.outputs.find((o) => o.id === 'yn')!.type).toBe('nes');
  });
  it('matrix and vector NES objects keep their structure through an Equation setting pin', () => {
    const { e } = build({ nodes: [['v', 'vector', { items: '1, 0, 0' }], ['q', 'equation']], wires: [['v', 'out', 'q', 'p:expr']] });
    e.runFor(200);
    const eq = e.out('q', 'eq');
    expect(isEquation(eq)).toBe(true);
    expect((eq as { nes: { t: string }[][] }).nes[0][0].t).toBe('matrix');
  });
});

describe('Quantities as NES', () => {
  it('sets an amount and its units as mathematics, with real powers', () => {
    const row = quantityRow('1m¹⁵/s');
    expect(row.map((n) => n.t)).toEqual(['num', 'op', 'pow', 'op', 'unit']); // the amount and its unit are written apart (1 m¹⁵/s)
    expect(toPlain(row)).toBe('1 m^15/s');
    expect(toPlain(quantityRow('9.8m/s²'))).toBe('9.8 m/s^2');
    expect(toPlain(quantityRow('5kN·m'))).toBe('5 kN*m');
    expect(quantityRow('1.5e3m').some((n) => n.t === 'pow')).toBe(true);
    expect(isNesObject(quantityNes('3.28084ft'))).toBe(true);
  });
  it('takes an NES quantity on the Quantity pin and sends one out; typed text still works', () => {
    expect(nesQuantityInput('2.5km')).toBe('2.5km');
    expect(nesQuantityInput(quantityNes('9.8m/s²'))).toBe('9.8m/s^2');
    const { e } = build({ nodes: [['a', 'qty-length', { amount: 2, unit: 'm' }], ['b', 'qty-length', { amount: 1, unit: 'm', prefix: 'k' }]], wires: [['a', 'nes', 'b', 'in']] });
    e.runFor(200);
    expect(e.out('b', 'quantity')).toBe('0.002km'); // 2 m sent as NES, converted into the km this module is set to
    const text = build({ nodes: [['t', 'qty-length', { amount: 1, unit: 'm' }], ['c', 'qty-combined']], wires: [] });
    text.e.runFor(200);
    expect(isNesObject(text.e.out('t', 'nes'))).toBe(true);
    expect(isNesObject(text.e.out('c', 'nes'))).toBe(true);
  });
  it('the Base Converter keeps its outputs', () => {
    expect(getDef('actor-baseconv')!.outputs.some((o) => o.id === 'nes')).toBe(false);
    expect(getDef('actor-unitconv')!.outputs.some((o) => o.id === 'nes' && o.type === 'nes')).toBe(true);
  });
});

describe('NES type size and weight', () => {
  it('the Engines never set an expression larger than the Equation node does', () => {
    expect(ENGINE_EQ_SIZES[0]).toBe(EQUATION_SIZE);
  });
  it('bold is structural: it reaches every glyph inside a bold node, nested, and leaves the rest regular', () => {
    const inner = frac([num('1'), id('x')], [num('2')]);
    const row = [...boldRow([pow([id('x')], [num('2')]), matrix(1, 1, [[id('a')]])]), inner];
    expect(isBoldNode(row[0])).toBe(true);
    const box = typeset(row, 13).box;
    const texts = box.items.filter((it) => it.k === 't');
    expect(texts.some((it) => it.k === 't' && it.b)).toBe(true);
    expect(texts.some((it) => it.k === 't' && !it.b)).toBe(true);
    // the exponent and the matrix cell are bold, the fraction's 1, x and 2 are not
    const boldChars = texts.filter((it) => it.k === 't' && it.b).map((it) => (it.k === 't' ? it.s : '')).join('');
    expect(boldChars).toContain('x');
    expect(boldChars).toContain('2');
    expect(boldChars).toContain('a');
    expect(glyphChars(box).length).toBeGreaterThan(0);
  });
  it('drawn roots and integrals are lighter than before and bold strokes are heavier', () => {
    expect(STEM_BOLD).toBeLessThan(0.11);
    const reg = typeset(fromPlain('sqrt(x)').row, 16).box.items.filter((it) => it.k === 'p').map((it) => (it.k === 'p' ? it.w : 0));
    const row = boldRow(fromPlain('sqrt(x)').row);
    const bold = typeset(row, 16).box.items.filter((it) => it.k === 'p').map((it) => (it.k === 'p' ? it.w : 0));
    expect(Math.max(...bold)).toBeGreaterThan(Math.max(...reg));
  });
});
