import { describe, expect, it } from 'vitest';
import { geocode, type Hit, type NmsIo } from './geocoder';
import { airportCodes, parseLineQuery, routeMatches } from './special';
import { expandBases, parseStreetQuery, roadKey, wayMatches, type RoadTarget } from './names';
import { lineColor, lineTitle, readRoutes, segmentsOf } from './transit';
import { tracePlace } from './overlay';

describe('NMS metro lines', () => {
  it('tells a metro line from a road and reads its number, name and city', () => {
    expect(parseLineQuery('Bannan Line')).toEqual({ num: null, words: ['bannan'], cjk: '' });
    // fold() turns the apostrophe into a space, so “Xi'an” is the two words xi, an (routeMatches needs each of them present)
    expect(parseLineQuery("Xi'an Metro Line 2")).toMatchObject({ num: 2, words: ['xi', 'an'] });
    expect(parseLineQuery('板南線')).toEqual({ num: null, words: [], cjk: '板南' });
    expect(parseLineQuery('西安地铁2号线')).toEqual({ num: 2, words: [], cjk: '西安' });
    expect(parseLineQuery('Piccadilly line')?.words).toEqual(['piccadilly']);
    expect(parseLineQuery('Zhongxiao E Rd, Taipei')).toBeNull();
    expect(parseLineQuery('Main Street Line')).toBeNull();
  });
  it('matches a route by its English name or its local name, and by its number inside a city', () => {
    const q = parseLineQuery('Bannan Line')!;
    expect(routeMatches({ route: 'subway', name: '捷運板南線', 'name:en': 'Taipei Metro Bannan Line: Dingpu => Nangang' }, q, false)).toBe(true);
    expect(routeMatches({ route: 'subway', name: '捷運文湖線', 'name:en': 'Wenhu Line' }, q, false)).toBe(false);
    expect(routeMatches({ route: 'subway', name: '捷運板南線' }, parseLineQuery('板南線')!, false)).toBe(true);
    const two = parseLineQuery('西安地铁2号线')!;
    expect(routeMatches({ route: 'subway', ref: '2', name: '西安地铁2号线' }, two, true)).toBe(true);
    expect(routeMatches({ route: 'subway', ref: '3', name: '西安地铁3号线' }, two, true)).toBe(false);
  });
  it('colours a line as its operator does and joins its two directions', () => {
    expect(lineColor({ colour: '#E3002C' })).toBe('#E3002C');
    expect(lineColor({ colour: 'blue' })).toBe('blue');
    expect(lineColor({ ref: '7' })).toMatch(/^hsl\(/);
    expect(lineTitle('Taipei Metro Bannan Line: Dingpu => Nangang')).toBe('Taipei Metro Bannan Line');
    const way = { type: 'way' as const, ref: 5, role: '', geometry: [{ lat: 1, lon: 1 }, { lat: 1.1, lon: 1.1 }] };
    const els = [1, 2].map((id) => ({ type: 'relation' as const, id, tags: { route: 'subway', colour: '#0070BD' }, members: [way] }));
    expect(segmentsOf(readRoutes(els))).toHaveLength(1);
  });
  it('finds the whole line and gives it its colour (Place.color)', async () => {
    const io: NmsIo = {
      nominatim: async () => [],
      overpass: async () => ({ elements: [
        { type: 'relation', id: 1, tags: { route: 'subway', colour: '#0070BD', ref: 'BL', name: '捷運板南線', 'name:en': 'Taipei Metro Bannan Line: A => B' }, members: [{ type: 'way', ref: 1, role: '', geometry: [{ lat: 25.0, lon: 121.4 }, { lat: 25.04, lon: 121.5 }] }, { type: 'way', ref: 2, role: '', geometry: [{ lat: 25.04, lon: 121.5 }, { lat: 25.05, lon: 121.6 }] }] },
        { type: 'relation', id: 2, tags: { route: 'subway', colour: '#0070BD', ref: 'BL', name: '捷運板南線', 'name:en': 'Taipei Metro Bannan Line: B => A' }, members: [{ type: 'way', ref: 1, role: '', geometry: [{ lat: 25.0, lon: 121.4 }, { lat: 25.04, lon: 121.5 }] }] },
      ] }),
    };
    const en = await geocode('Bannan Line', 'en', io);
    expect(en).toMatchObject({ kind: 'metro line', color: '#0070BD', name: 'Taipei Metro Bannan Line' });
    expect(en?.lines).toHaveLength(2);
    const zh = await geocode('板南線', 'zh-Hant', io);
    expect(zh?.lines).toHaveLength(2);
    expect(zh?.color).toBe('#0070BD');
  });
});

describe('NMS airports', () => {
  it('reads the code beside the word airport', () => {
    expect(airportCodes('TPE airport')).toEqual(['TPE']);
    expect(airportCodes('WSSS airport')).toEqual(['WSSS']);
    expect(airportCodes('New York JFK Airport')).toEqual(['JFK']);
    expect(airportCodes('LaGuardia Airport')).toEqual([]);
    expect(airportCodes('jfk airport')).toEqual(['JFK']);
    expect(airportCodes('TPE')).toEqual([]);
  });
  it('pulls up the airport a code stands for, and a name goes the usual way', async () => {
    const asked: string[] = [];
    const io: NmsIo = {
      nominatim: async (q) => { asked.push(q); return [{ lat: '25.0777', lon: '121.2325', display_name: `${q}, Taiwan`, name: q, category: 'aeroway', type: 'aerodrome', boundingbox: ['25.04', '25.1', '121.2', '121.27'] } as Hit]; },
      overpass: async () => ({ elements: [] }),
    };
    const p = await geocode('TPE airport', 'en', io);
    expect(asked[0]).toBe('Taiwan Taoyuan International Airport');
    expect(p?.query).toBe('TPE airport');
    expect(p?.outline).toBeUndefined();
    await geocode('New York JFK Airport', 'en', io);
    expect(asked[1]).toBe('John F. Kennedy International Airport');
    await geocode('WSSS airport', 'en', io);
    expect(asked[2]).toBe('Singapore Changi Airport');
  });
});

describe('NMS road names: English and the local language only', () => {
  const t = (q: string, extra: string[] = []): RoadTarget => { const k = parseStreetQuery(q)!.key; return { bases: expandBases([k.base, ...extra.map((e) => roadKey(e).base)]), section: k.section, tail: k.tail }; };
  it('does not take a name in a third language', () => {
    const target = t('Zhongxiao E Rd', ['忠孝東路']);
    expect(wayMatches({ highway: 'primary', name: '忠孝東路', 'name:en': 'Zhongxiao East Road' } as never, target)).toBe(true);
    expect(wayMatches({ highway: 'primary', name: 'X', 'name:ja': '忠孝東路' } as never, target)).toBe(false);
    expect(wayMatches({ highway: 'primary', name: 'X', 'name:fr': 'Zhongxiao East Road' } as never, target)).toBe(false);
  });
  it('a road with no English name is found by its local name alone', () => {
    const target = t('Hauptstraße, Berlin');
    expect(wayMatches({ name: 'Hauptstraße' } as never, target)).toBe(true);
    expect(wayMatches({ name: 'Hauptstraße', 'name:fr': 'Rue Principale' } as never, t('Rue Principale, Berlin'))).toBe(false);
  });
  it('Jalan, Jl. and Street are one road', () => {
    const local = { highway: 'primary', name: 'Jalan Kayoon' } as never;
    for (const q of ['Kayoon St, Surabaya', 'Jalan Kayoon, Surabaya', 'Jl. Kayoon, Surabaya', 'Kayoon Street, Surabaya']) expect(wayMatches(local, t(q)), q).toBe(true);
    expect(wayMatches({ highway: 'primary', name: 'Jalan Darmo' } as never, t('Kayoon St, Surabaya'))).toBe(false);
  });
});

describe('NMS borders', () => {
  it('are smoothed where the picture is closer than the data, and left alone where the points are dense', () => {
    const calls: string[] = [];
    const path = { moveTo: () => calls.push('m'), lineTo: () => calls.push('l'), quadraticCurveTo: () => calls.push('q') } as unknown as Path2D;
    const f = { W: 256 * 2 ** 18, ox: 0, oy: 0, w: 4000, h: 4000 };
    const x0 = 100 / f.W * 360 - 180;
    const wide: [number, number][] = [[x0, 85], [x0 + 0.002, 85], [x0 + 0.002, 84.998], [x0, 84.998]];
    // vertices a hundred pixels apart: rounded. The frame's top edge (oy) is set so the lat-84 ring
    // lands in the middle of the picture — at oy = 0 the ring is 32 000 px below the top and culled.
    const W12 = 256 * 2 ** 12;
    const s84 = Math.sin((84 * Math.PI) / 180);
    const merc84 = 0.5 - Math.log((1 + s84) / (1 - s84)) / (4 * Math.PI);
    const big = { W: W12, ox: 0, oy: Math.round(merc84 * W12) - 2000, w: 4000, h: 4000 };
    const ring: [number, number][] = [[-179.9, 84], [-179.8, 84.05], [-179.7, 84], [-179.6, 84.05], [-179.5, 84]];
    tracePlace(path, [ring], big, true);
    expect(calls).toContain('q');
    calls.length = 0;
    tracePlace(path, [ring], big, false);
    expect(calls).not.toContain('q');
    void wide; void f;
  });
});
