// @vitest-environment jsdom
import './test-env';
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { addNode, emptyGraph, flatten } from '../core/graph';
import { getDef } from '../core/registry';
import type { NodeInst } from '../core/types';
import { laItems } from '../core/modules/engines';
import { engine } from '../runtime/session';
import { useStore } from '../state/store';
import { toPlain } from '../nes/convert';
import { id, num, op } from '../nes/model';
import { withNewItem, lastOfKind } from './laItems';
import { LaLines } from './LaFace';
import { ENGINE_EQ_SIZES } from './EngineMath';
import { laOpRow } from './laOpLabel';
import { NodeView } from './NodeView';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

function mountNode(read: () => NodeInst) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  return {
    host,
    render: () => act(async () => {
      const node = { ...read() };
      const def = getDef(node.type, undefined, node.params)!;
      root.render(<NodeView node={node} def={def} selected={false} conn="" prefix="" ro={false} />);
    }),
    unmount: () => act(async () => { root.unmount(); host.remove(); }),
  };
}

describe('Linear Algebra Engine node controls', () => {
  it('shows the selected operation on the face and keeps the computed result below it', async () => {
    const graph = addNode(emptyGraph(), 'engine-linalg', 0, 0, { op: 'det' }, undefined, 'la-test').graph;
    engine.load(flatten(graph));
    engine.reset();
    engine.step();
    const r = mountNode(() => graph.nodes['la-test']);
    await r.render();
    try {
      expect(toPlain(laOpRow(graph.nodes['la-test'].params))).toBe('det(A)');
      expect(r.host.querySelector('.la-lhs')).not.toBeNull();
      expect(r.host.querySelector('.la-rhs')?.textContent?.trim()).toContain('10');
      expect(r.host.querySelectorAll('.la-face .eng-step')).toHaveLength(2);
      expect([...r.host.querySelectorAll<HTMLElement>('.la-face .eng-step')].map((g) => g.getAttribute('aria-label'))).toEqual(['Matrices', 'Vectors']);
    } finally { await r.unmount(); }
  });

  it('keeps equations inline when they fit, stacks at the largest readable size, and shrinks to the face height', async () => {
    const show = { lhs: [id('x'), op('+'), id('y')], rhs: [num('2')], join: true };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const render = async (avail: number, availH: number) => act(async () => {
      root.render(<LaLines show={show} avail={avail} availH={availH} />);
    });
    try {
      await render(45, 60);
      expect(host.querySelector('.la-eq')?.classList.contains('inline')).toBe(false);
      // stacked at the largest rung of the shared Engine ladder that fits; the gap is half that size
      const stackedSize = Number(host.querySelector('.la-eq svg.nes text')?.getAttribute('font-size'));
      expect(ENGINE_EQ_SIZES).toContain(stackedSize);
      expect((host.querySelector('.la-eq') as HTMLElement).style.gap).toBe(`${Math.round(stackedSize * 0.5)}px`);

      await render(100, 60);
      expect(host.querySelector('.la-eq')?.classList.contains('inline')).toBe(true);

      await render(100, 14);
      expect(host.querySelector('.la-eq')?.classList.contains('inline')).toBe(true);
      const heights = [...host.querySelectorAll<SVGSVGElement>('.la-eq svg.nes')].map((svg) => Number(svg.getAttribute('height')));
      expect(heights).toHaveLength(1); // inline, the whole equation is one svg (one baseline)
      expect(Math.max(...heights)).toBeLessThanOrEqual(14);
      expect(Math.max(...heights)).toBeGreaterThan(10); // half-point sizing below the default ladder, without clipping the math
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('adds unique matrices/vectors and removes only the last item of a chosen kind', () => {
    const initial = laItems({});
    const withMatrix = withNewItem(initial, false);
    const withVector = withNewItem(initial, true);
    expect(withMatrix).toHaveLength(initial.length + 1);
    expect(withMatrix.at(-1)).toMatchObject({ rows: 2, cols: 2, cells: expect.any(Array) });
    expect(withVector.at(-1)).toMatchObject({ rows: 2, cols: 1, vec: true, cells: [[], []] });
    expect(lastOfKind(initial, false)).toBe(0);
    expect(lastOfKind(initial, true)).toBe(1);
    expect(lastOfKind(withMatrix, false)).toBe(2);
    expect(new Set(withMatrix.map((item) => item.name)).size).toBe(withMatrix.length);
    expect(new Set(withVector.map((item) => item.name)).size).toBe(withVector.length);
  });

  it('keeps at least one matrix or vector while allowing the other kind to be removed', async () => {
    await act(async () => {
      useStore.getState().newBlank();
      useStore.getState().addNodeAt('engine-linalg', 0, 0);
    });
    const nodeId = Object.keys(useStore.getState().project.graph.nodes).find((id) => useStore.getState().project.graph.nodes[id].type === 'engine-linalg')!;
    const read = () => useStore.getState().project.graph.nodes[nodeId];
    const graph = useStore.getState().project.graph;
    engine.load(flatten(graph));
    engine.reset();
    const r = mountNode(read);
    await r.render();
    try {
      const groups = () => [...r.host.querySelectorAll<HTMLElement>('.la-face .eng-step')];
      const counts = () => groups().map((g) => g.querySelector('output')?.textContent);
      const press = async (group: number, button: 0 | 1) => {
        await act(async () => { groups()[group].querySelectorAll<HTMLButtonElement>('.eng-b')[button].click(); });
        await r.render();
      };
      expect(counts()).toEqual(['1', '1']);
      await press(0, 1); // add a matrix
      expect(laItems(read().params)).toHaveLength(3);
      await press(1, 0); // remove the vector
      expect(laItems(read().params)).toHaveLength(2);
      await press(1, 0); // the empty vector stepper cannot remove another item
      expect(laItems(read().params)).toHaveLength(2);
      await press(0, 0);
      await press(0, 0);
      expect(laItems(read().params)).toHaveLength(1);
      expect(groups()[0].querySelectorAll<HTMLButtonElement>('.eng-b')[0].disabled).toBe(true);
      expect(groups()[1].querySelectorAll<HTMLButtonElement>('.eng-b')[0].disabled).toBe(true);
    } finally { await r.unmount(); }
  });
});
