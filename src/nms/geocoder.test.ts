import { describe, expect, it } from 'vitest';
import { connected, geocode, stripSection, type Hit, type NmsIo } from './geocoder';
import type { Place } from '../core/geo';
import type { OvElement } from './overpass';

// A small Taipei: sections of Zhongxiao East Road in a row, the road west of it, a lane off it, and a road of the same name far away.
const way = (id: number, tags: Record<string, string>, x0: number, x1: number, y = 25.04): OvElement => ({ type: 'way', id, tags: { highway: 'primary', ...tags }, geometry: [{ lon: x0, lat: y }, { lon: (x0 + x1) / 2, lat: y }, { lon: x1, lat: y }] });
const ELS: OvElement[] = [
  way(1, { name: '忠孝東路三段', 'name:en': 'Section 3, Zhongxiao East Road' }, 121.53, 121.55),
  way(2, { name: '忠孝東路四段', 'name:en': 'Section 4, Zhongxiao East Road' }, 121.55, 121.58),
  way(3, { name: '忠孝東路五段', 'name:zh-Hans': '忠孝东路五段' }, 121.58, 121.60),
  way(4, { name: '忠孝西路一段', 'name:en': 'Section 1, Zhongxiao West Road' }, 121.50, 121.52),
  way(5, { name: '忠孝東路四段181巷' }, 121.56, 121.561, 25.041),
  way(6, { name: '忠孝東路' }, 121.60, 121.62),
  way(7, { name: '忠孝東路二段', 'name:en': 'Section 2, Zhongxiao East Road' }, 125.0, 125.02, 30),
];
const taipei: Hit = { osm_type: 'relation', osm_id: 1293250, lat: '25.05', lon: '121.55', display_name: 'Taipei, Taiwan', name: 'Taipei', namedetails: { name: '臺北市', 'name:en': 'Taipei', 'name:zh-hant': '臺北市', 'name:zh-hans': '台北市' } };
const seed: Hit = { osm_type: 'way', osm_id: 2, lat: '25.04', lon: '121.56', display_name: 'ZhongXiao East Road', category: 'highway', namedetails: { name: '忠孝東路', 'name:en': 'ZhongXiao East Road', 'name:zh-hant': '忠孝東路' } };
const io: NmsIo = {
  async nominatim(q) { return /^(Taipei|台北市|臺北市|台北)$/.test(q) ? [taipei] : /忠孝|Zhongxiao/i.test(q) ? [seed] : []; },
  async overpass(ql) {
    const m = /"([^"]*)",i/.exec(ql)!;
    const re = new RegExp(m[1], 'i');
    const inArea = (e: OvElement) => !ql.includes('area(id:') || e.geometry![0].lon < 122; // the area of Taipei does not hold the far-away road
    return { elements: ELS.filter((e) => inArea(e) && Object.entries(e.tags!).some(([k, v]) => /^name/.test(k) && re.test(v))) };
  },
};
const ids = (p: { lines?: unknown[][] } | null) => p!.lines!.length;

describe('NMS geocoder with a recorded Taipei', () => {
  it('highlights the whole of the road, in any writing, without the road west of it or the lanes', async () => {
    for (const [q, lang] of [['Zhongxiao E Rd, Taipei', 'en'], ['台北市忠孝東路', 'zh-Hant'], ['台北市忠孝东路', 'zh-Hans'], ['Zhongxiao East Road, Taipei', 'en']] as const) {
      const p = await geocode(q, lang, io);
      expect(p?.kind, q).toBe('road');
      expect(ids(p), q).toBe(4); // sections 3, 4, 5 and the unnumbered stretch; the far-away road is outside Taipei
      expect(p!.bbox[3], q).toBeLessThan(121.7);
      expect(p!.bbox[1], q).toBeGreaterThan(121.52);
    }
  });
  it('highlights only the section that was asked for', async () => {
    for (const q of ['Zhongxiao E Rd Sec 3, Taipei', '台北市忠孝東路三段', '台北市忠孝东路三段', 'Section 3, Zhongxiao East Road, Taipei']) {
      const p = await geocode(q, 'en', io);
      expect(ids(p), q).toBe(1);
      expect(p!.kind).toBe('road section');
    }
  });
  it('highlights one lane only', async () => {
    const p = await geocode('台北市忠孝東路四段181巷', 'zh-Hant', io);
    expect(ids(p)).toBe(1);
    expect(p!.kind).toBe('lane');
  });
  it('names the road in the language', async () => {
    expect((await geocode('Zhongxiao E Rd, Taipei', 'en', io))!.name).toMatch(/Zhongxiao East Road/);
    expect((await geocode('台北市忠孝東路', 'zh-Hans', io))!.name).toBe('忠孝东路');
    expect((await geocode('台北市忠孝東路', 'zh-Hant', io))!.name).toBe('忠孝東路');
  });
  it('strips sections from a name', () => {
    expect(stripSection('忠孝東路三段')).toBe('忠孝東路');
    expect(stripSection('Section 3, Zhongxiao East Road')).toBe('Zhongxiao East Road');
  });
  it('keeps the stretches that join the seed', () => {
    const ws = [{ pts: [[0, 0], [0.01, 0]] as [number, number][] }, { pts: [[0.01, 0], [0.02, 0]] as [number, number][] }, { pts: [[5, 5], [5.1, 5]] as [number, number][] }];
    expect(connected(ws, [0, 0]).sort()).toEqual([0, 1]);
  });
  it('answers with the outline of the search at once and sharpens it when the full detail arrives', async () => {
    // The outline of an area as a square; the fuller one has a point on every edge, far past the tolerance readOutline drops points by, so it keeps them all.
    const jag = (per: number): [number, number][] => {
      const corners: [number, number][] = [[121.5, 25], [121.7, 25], [121.7, 25.2], [121.5, 25.2], [121.5, 25]];
      if (!per) return corners;
      const out: [number, number][] = [];
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[i + 1];
        for (let k = 0; k < per; k++) { const t = k / per; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + (k % 2 ? 0.001 : -0.001)]); }
      }
      out.push(out[0]);
      return out;
    };
    const hit: Hit = { ...taipei, geojson: { type: 'Polygon', coordinates: [jag(1)] } };
    const io2: NmsIo = {
      ...io,
      nominatim: async () => [hit],
      // the full detail takes a moment, as it does on the wire
      lookup: () => new Promise((r) => setTimeout(() => r([{ ...hit, geojson: { type: 'Polygon', coordinates: [jag(8)] } }]), 20)),
    };
    const ups: Place[] = [];
    const p = await geocode('Taipei', 'en', io2, (x) => ups.push(x));
    const simpleN = p!.outline![0].length;
    expect(simpleN).toBeGreaterThan(3);
    expect(ups).toHaveLength(0); // the fuller outline is still on its way; the border is on the screen already
    await new Promise((r) => setTimeout(r, 40));
    expect(ups).toHaveLength(1);
    expect(ups[0].outline![0].length).toBeGreaterThan(simpleN);
    // with nobody to hand the upgrade to, the fuller outline is awaited, as it always was
    const io3: NmsIo = { ...io, nominatim: async () => [hit], lookup: async () => [{ ...hit, geojson: { type: 'Polygon', coordinates: [jag(8)] } }] };
    expect((await geocode('Taipei', 'en', io3))!.outline![0].length).toBeGreaterThan(simpleN);
  });
});
