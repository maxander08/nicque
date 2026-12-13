// @vitest-environment jsdom
import './test-env';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { Inspector } from './Inspector';
import { useStore } from '../state/store';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('Inspector setting pins', () => {
  it('lets me disconnect a Math Precision pin in the Inspector, then edit Precision', async () => {
    useStore.getState().newBlank();
    let source = '', math = '';
    await act(async () => {
      source = useStore.getState().addNodeAt('constant', 0, 0, { kind: 'number', value: '80' }) ?? '';
      math = useStore.getState().addNodeAt('math', 300, 0) ?? '';
      useStore.getState().connectPorts(source, 'out', math, 'p:precision');
      useStore.getState().select([math]);
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const render = () => act(async () => { root.render(<Inspector />); });
    try {
      await render();
      const field = () => host.querySelector<HTMLInputElement>('input[aria-label="Precision value"]');
      expect(field()).not.toBeNull();
      expect(field()!.closest('fieldset')?.disabled).toBe(true);

      const disconnect = host.querySelector<HTMLButtonElement>('button[aria-label="Disconnect Precision"]');
      expect(disconnect).not.toBeNull();
      await act(async () => { disconnect!.click(); });
      expect(Object.values(useStore.getState().project.graph.edges).some((e) => e.to === math && e.toPort === 'p:precision')).toBe(false);
      expect(field()!.closest('fieldset')).toBeNull();

      await act(async () => {
        const input = field()!;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, '120');
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      expect(useStore.getState().project.graph.nodes[math].params.precision).toBe(120);
    } finally {
      await act(async () => { root.unmount(); });
      host.remove();
    }
  });
});
