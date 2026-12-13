// @vitest-environment jsdom
import './test-env';
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { getDef, nodeSize } from '../core/registry';
import type { NodeInst } from '../core/types';
import { NodeView } from './NodeView';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

async function face(model: string) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const node = { id: `never-run-${model}`, type: 'color', x: 0, y: 0, params: { model } } as unknown as NodeInst;
  await act(async () => { root.render(<NodeView node={node} def={getDef('color', undefined, node.params)!} selected={false} conn="" prefix="" ro />); });
  const out = { labels: host.querySelectorAll('.color-face ~ *, .color-face span').length, swatches: host.querySelectorAll('.color-face').length, text: host.querySelector('.color-face')?.parentElement?.textContent };
  await act(async () => { root.unmount(); host.remove(); });
  return out;
}

describe('Color face', () => {
  it('is only the swatch, whatever the color model: no letters above it', async () => {
    for (const model of ['hsv', 'cmyk', 'pantone', 'hex']) {
      const f = await face(model);
      expect(f.swatches, model).toBe(1);
      expect(f.labels, model).toBe(0);
      expect(f.text, model).toBe('');
    }
  });

  it('is the same size as the Display, in every color model', () => {
    const display = nodeSize(getDef('projector')!);
    for (const model of ['hsv', 'cmyk', 'pantone', 'hex']) expect(nodeSize(getDef('color', undefined, { model })!), model).toEqual(display);
  });
});
