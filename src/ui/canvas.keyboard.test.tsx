// @vitest-environment jsdom
import './test-env';
// QA regression: Tab inside the workspace walks through the modules but must never trap keyboard focus (WCAG 2.1.2).
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { addNode } from '../core/graph';
import { useStore } from '../state/store';
import { Canvas } from './Canvas';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
if (!(globalThis as any).ResizeObserver) (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

describe('workspace Tab navigation', () => {
  it('moves selection through modules and releases focus at both ends', async () => {
    let g = { nodes: {}, edges: {} } as any;
    for (const [i, id] of ['a', 'b', 'c'].entries()) g = addNode(g, 'constant', i * 200, 0, {}, undefined, id).graph;
    act(() => { useStore.getState().openProject({ ...useStore.getState().project, graph: g, compounds: {} }); useStore.getState().select([]); });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(<Canvas main graph={useStore.getState().project.graph} compounds={{}} />); });
    const el = host.querySelector('.canvas-root') as HTMLElement;
    const press = (shiftKey = false) => {
      const ev = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      act(() => { el.dispatchEvent(ev); });
      return ev.defaultPrevented;
    };
    const sel = () => useStore.getState().selection[0];

    expect(press()).toBe(true); expect(sel()).toBe('a');
    expect(press()).toBe(true); expect(sel()).toBe('b');
    expect(press()).toBe(true); expect(sel()).toBe('c');
    // last module: Tab must be left to the browser so focus can leave
    expect(press()).toBe(false); expect(sel()).toBe('c');
    expect(press(true)).toBe(true); expect(sel()).toBe('b');
    expect(press(true)).toBe(true); expect(sel()).toBe('a');
    // first module: Shift+Tab leaves
    expect(press(true)).toBe(false); expect(sel()).toBe('a');
    await act(async () => { root.unmount(); });
    host.remove();
  });
});
