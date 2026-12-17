import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The lines come from Overpass: the answers are recorded here, so that no test ever asks a server.
const { overpassMock } = vi.hoisted(() => ({ overpassMock: vi.fn() }));
vi.mock('./overpass', async (importOriginal) => ({ ...(await importOriginal<typeof import('./overpass')>()), overpass: overpassMock }));

import { TRANSIT_MIN_Z, clearTransit, setTransitStore, transitView } from './transit';
import type { OvElement } from './overpass';
import { toPixel } from '../core/geo';

// The gate reads `fetch`; a runtime without it would take every view for offline.
if (typeof fetch === 'undefined') (globalThis as { fetch?: unknown }).fetch = () => Promise.reject(new Error('no network in tests'));

// One metro line through Taipei, shaped as an Overpass answer gives it.
const REL: OvElement = {
  type: 'relation', id: 7,
  tags: { colour: '#E3002C', ref: 'BL', name: 'Taipei Metro Bannan Line', network: 'Taipei Metro' },
  members: [{ type: 'way', ref: 1, role: '', geometry: [{ lon: 121.5, lat: 25.04 }, { lon: 121.55, lat: 25.05 }] }],
};

/** A view of w×h centred on a place: the zoom, the world pixel of its top-left corner, its size. */
const at = (z: number, lat: number, lon: number, w: number, h: number): [number, number, number, number, number] => {
  const c = toPixel(lat, lon, z);
  return [z, c.x - w / 2, c.y - h / 2, w, h];
};
/** Long enough for the asks of a view to have their answers. */
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('the metro lines of a view', () => {
  beforeEach(() => {
    clearTransit();
    setTransitStore(null); // the answers come from the mock, never from storage
    overpassMock.mockReset();
    overpassMock.mockResolvedValue({ elements: [REL] });
  });
  afterEach(() => { clearTransit(); setTransitStore(undefined); });

  it('are not looked for below the zoom they can be read at', () => {
    expect(transitView(...at(TRANSIT_MIN_Z - 1, 25.04, 121.55, 900, 700))).toEqual({ segs: [], failed: false });
    expect(overpassMock).not.toHaveBeenCalled();
  });

  it('are asked for at once at the zoom a name is fitted at — what happens when a place is typed', async () => {
    transitView(...at(10, 25.04, 121.55, 900, 700)); // a window fits Taipei at z 10
    await flush(); // the ask goes out a moment after the view asks for it
    expect(overpassMock.mock.calls.length).toBeGreaterThan(0);
    expect(overpassMock.mock.calls.length).toBeLessThanOrEqual(12);
    expect(transitView(...at(10, 25.04, 121.55, 900, 700)).segs.length).toBeGreaterThan(0);
  });

  it('are asked for at the zoom a node map fits a city at', async () => {
    transitView(...at(8, 25.04, 121.55, 144, 180));
    await flush();
    expect(overpassMock.mock.calls.length).toBeGreaterThan(0);
  });

  it('a view of a whole country draws the lines it has and asks for nothing new', async () => {
    transitView(...at(10, 25.04, 121.55, 900, 700));
    await flush();
    const before = overpassMock.mock.calls.length;
    const v = transitView(...at(8, 25.04, 121.55, 1340, 1140)); // hundreds of cells under it
    expect(overpassMock.mock.calls.length).toBe(before);
    expect(v.segs.length).toBeGreaterThan(0);
  });
});
