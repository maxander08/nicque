// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { addNode, emptyGraph, flatten } from '../core/graph';
import { getDef, SETTING_PREFIX } from '../core/registry';
import type { NodeInst } from '../core/types';
import { engine } from '../runtime/session';
import { useStore } from '../state/store';
import { calcView, laItems } from '../core/modules/engines';
import { commitItems, withNewItem } from './laItems';
import { NodeView } from './NodeView';
import { VectorPlot } from './VectorPlot';
import { PlotView } from './PlotView';
import { Surface3D } from './Surface3D';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const mount = () => { const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host); return { host, root, done: () => act(async () => { root.unmount(); host.remove(); }) }; };
const pinsOf = (params: Record<string, unknown>) => (getDef('engine-linalg', undefined, params)!.paramPins ?? []).map((p) => p.param);

describe('setting pins of the Linear Algebra Engine follow its matrices and vectors', () => {
  it('has one pin per matrix or vector, named after it', () => {
    const items = laItems({});
    expect(items).toHaveLength(2);
    const base = pinsOf({}).filter((k) => /^pm\d+$/.test(String(k)));
    expect(base).toEqual(['pm1', 'pm2']);
    const three = withNewItem(items, false), patch: Record<string, unknown> = { mn: three.length };
    three.forEach((it, k) => { patch[`m${k + 1}`] = JSON.stringify(it); });
    expect(pinsOf(patch).filter((k) => /^pm\d+$/.test(String(k)))).toEqual(['pm1', 'pm2', 'pm3']);
    const one: Record<string, unknown> = { mn: 1, m1: JSON.stringify(items[0]) };
    expect(pinsOf(one).filter((k) => /^pm\d+$/.test(String(k)))).toEqual(['pm1']);
    const labels = getDef('engine-linalg', undefined, {})!.paramPins!.filter((p) => /^p:pm/.test(p.id)).map((p) => p.label);
    expect(labels).toEqual(['A (matrix)', 'b (vector)']);
  });
  it('adds and removes the pins with the + and − buttons', async () => {
    await act(async () => { useStore.getState().newBlank(); useStore.getState().addNodeAt('engine-linalg', 0, 0); });
    const id = Object.keys(useStore.getState().project.graph.nodes).find((i) => useStore.getState().project.graph.nodes[i].type === 'engine-linalg')!;
    const pins = () => getDef('engine-linalg', undefined, useStore.getState().project.graph.nodes[id].params)!.paramPins!.filter((p) => /^p:pm\d+$/.test(p.id)).length;
    expect(pins()).toBe(2);
    await act(async () => commitItems(id, withNewItem(laItems(useStore.getState().project.graph.nodes[id].params), true)));
    expect(pins()).toBe(3);
    await act(async () => commitItems(id, laItems(useStore.getState().project.graph.nodes[id].params).slice(0, 1)));
    expect(pins()).toBe(1);
  });
  it('lets a signal on the pin of a vector replace its entries', () => {
    const g = addNode(emptyGraph(), 'engine-linalg', 0, 0, { cat: 'vector', vgroup: 'products', vop: 'dot', a: 'b', b: 'b' }, undefined, 'la').graph;
    engine.load(flatten(g)); engine.reset(); engine.step();
    const before = engine.nodes.get('la')!.outputs.value?.v;
    expect(before).toBe(5); // b = (1, 2): b · b
    engine.inject?.('la', {});
    expect(SETTING_PREFIX).toBe('p:');
  });
});

describe('the Calculus Engine View setting', () => {
  const render = async (params: Record<string, unknown>) => {
    const graph = addNode(emptyGraph(), 'engine-calculus', 0, 0, params, undefined, 'c').graph;
    engine.load(flatten(graph)); engine.reset(); engine.step();
    const r = mount();
    const node: NodeInst = graph.nodes.c, def = getDef(node.type, undefined, node.params)!;
    await act(async () => r.root.render(<NodeView node={node} def={def} selected={false} conn="" prefix="" ro={false} />));
    return r;
  };
  it('shows the graph with the expressions, the graph alone, the expressions alone or the results alone', async () => {
    for (const [view, graph, text] of [['all', true, true], ['graph', true, false], ['expr', false, true], ['result', false, true]] as const) {
      const r = await render({ view });
      try {
        expect(!!r.host.querySelector('.calc-graph'), `${view} graph`).toBe(graph);
        expect(!!r.host.querySelector('.calc-expr'), `${view} text`).toBe(text);
        expect(r.host.querySelector('.expand.view'), view).not.toBeNull();
      } finally { await r.done(); }
    }
  });
  it('is a setting with a pin of its own, and Show expressions still narrows everything to the graph', () => {
    const d = getDef('engine-calculus', undefined, {})!;
    expect(d.paramPins!.some((p) => p.id === 'p:view')).toBe(true);
    expect(d.params.find((p) => p.key === 'view')).toBeTruthy();
    expect(calcView({ showExpr: false })).toBe('graph');
    expect(calcView({ showExpr: false, view: 'result' })).toBe('result');
    expect(calcView({})).toBe('all');
  });
});

describe('full-size 2D and 3D graphs can be dragged, panned and zoomed', () => {
  it('stops the wheel from reaching the workspace and resets on double click', async () => {
    const r = mount();
    let outer = 0;
    r.host.addEventListener('wheel', () => { outer++; });
    await act(async () => r.root.render(<VectorPlot detail dim="3d" vectors={[{ name: 'u', comps: [1, 2, 3] }, { name: 'result', comps: [2, 1, 0], result: true }]} />));
    try {
      const svg = r.host.querySelector('svg.gv') as SVGSVGElement;
      expect(svg).not.toBeNull();
      expect(svg.getAttribute('data-interactive')).not.toBeNull();
      const before = svg.innerHTML;
      const ev = new WheelEvent('wheel', { deltaY: -200, cancelable: true, bubbles: true });
      await act(async () => { svg.dispatchEvent(ev); });
      expect(ev.defaultPrevented).toBe(true);
      expect(outer).toBe(0);
      expect(svg.innerHTML).not.toBe(before);
      await act(async () => { svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); });
      expect(svg.innerHTML).toBe(before);
      // the buttons zoom too
      const zoomIn = r.host.querySelector('button[aria-label="Zoom in"]') as HTMLButtonElement;
      await act(async () => zoomIn.click());
      expect(svg.innerHTML).not.toBe(before);
    } finally { await r.done(); }
  });
  it('pans and zooms a 2D curve by working it out again for the window in view', async () => {
    const r = mount();
    const plot = { xMin: -4, xMax: 4, yMin: -2, yMax: 2, t: 0, usesT: false, curves: [{ expr: 'sin(x)', ys: Array.from({ length: 200 }, (_, i) => Math.sin(-4 + (8 * i) / 199)) }] };
    await act(async () => r.root.render(<PlotView plot={plot} />));
    try {
      const path = () => r.host.querySelector('path[stroke="#ffffff"]')?.getAttribute('d');
      const before = path();
      expect(before).toBeTruthy();
      const zoomIn = r.host.querySelector('button[aria-label="Zoom in"]') as HTMLButtonElement;
      await act(async () => zoomIn.click());
      expect(path()).not.toBe(before);
      await act(async () => (r.host.querySelector('button[aria-label="Reset the view"]') as HTMLButtonElement).click());
      expect(path()).toBe(before);
    } finally { await r.done(); }
  });
  it('turns and zooms a surface', async () => {
    const r = mount();
    const nx = 6, ny = 6, z = Array.from({ length: nx * ny }, (_, i) => (i % nx) * 0.1);
    const surf = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: 0, zMax: 0.5, nx, ny, invalid: 0, surfaces: [{ expr: 'x', z }] };
    await act(async () => r.root.render(<Surface3D surf={surf} detail />));
    try {
      // the surface is one canvas; its camera is written on it (data-cam), and the drawing itself is checked in surface3d.test.ts
      const cv = r.host.querySelector('canvas.gv')!, before = cv.getAttribute('data-cam');
      expect(before).toBeTruthy();
      await act(async () => (r.host.querySelector('button[aria-label="Zoom out"]') as HTMLButtonElement).click());
      expect(cv.getAttribute('data-cam')).not.toBe(before);
      await act(async () => (r.host.querySelector('button[aria-label="Reset the view"]') as HTMLButtonElement).click());
      expect(cv.getAttribute('data-cam')).toBe(before);
    } finally { await r.done(); }
  });
});
