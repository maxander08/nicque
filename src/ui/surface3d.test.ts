// The canvas painter of the 3D graph: it paints every cell of the grid once, skips the gaps (a pole, a square root of a negative), and keeps the depth order the SVG had.
// The context is a recorder — jsdom has no canvas — so what is checked here is the geometry it is handed: how many cells, how they are filled and stroked.
import { describe, expect, it } from 'vitest';
import type { SurfaceSet } from '../core/multivar';
import { CAM0, fitOf, paintSurface } from './Surface3D';

function recorder(w: number, h: number) {
  const calls = { fill: 0, stroke: 0, fillStyles: [] as string[], alphas: [] as number[] };
  const g = {
    canvas: { width: w, height: h },
    lineJoin: '', lineWidth: 0, fillStyle: '', strokeStyle: '', globalAlpha: 1,
    setTransform() {}, clearRect() {}, save() {}, restore() {}, rect() {}, clip() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() { calls.fill++; calls.fillStyles.push(String(this.fillStyle)); calls.alphas.push(this.globalAlpha); },
    stroke() { calls.stroke++; },
  };
  return { g: g as unknown as CanvasRenderingContext2D, calls };
}

const surf = (z: number[]): SurfaceSet => ({
  xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: 0, zMax: 0.5, nx: 5, ny: 5, invalid: 0,
  surfaces: [{ expr: 'x', z }],
});

describe('paintSurface', () => {
  it('paints every cell of the grid, far first, in the colour of its surface', () => {
    const z = Array.from({ length: 25 }, (_, i) => (i % 7) * 0.07);
    const { g, calls } = recorder(720, 440);
    const n = paintSurface(g, surf(z), {
      cam: CAM0, W: 720, H: 440, fit: fitOf(surf(z), 720, 440), step: 1,
      cssW: 720, cssH: 440, dpr: 2, detail: true,
    });
    expect(n).toBe(16); // (5 − 1) × (5 − 1) cells
    expect(calls.fill).toBe(16);
    expect(calls.stroke).toBe(17); // sixteen cells and the axes drawn over them
    expect(calls.fillStyles.every((c) => c === calls.fillStyles[0])).toBe(true); // one surface, one colour
    expect(calls.alphas.every((a) => a >= 0.14 && a <= 0.64)).toBe(true); // the height tint of the old fillOpacity
  });

  it('leaves a gap where the data is missing instead of joining across it', () => {
    const z = Array.from({ length: 25 }, () => 0.2);
    z[12] = NaN; // the middle of the grid
    const { g, calls } = recorder(720, 440);
    const n = paintSurface(g, surf(z), {
      cam: CAM0, W: 720, H: 440, fit: fitOf(surf(z), 720, 440), step: 1,
      cssW: 720, cssH: 440, dpr: 2, detail: true,
    });
    expect(n).toBe(12); // the four cells around the missing point are dropped, the other twelve stand
    expect(calls.fill).toBe(12);
  });
});
