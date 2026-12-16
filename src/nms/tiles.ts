// NMS — the vector tiles. NMS has its own tile grid (z/x/y over the same Web Mercator pyramid) and its own tile contents: OpenStreetMap data is
// asked for by tile from Overpass, sorted into NMS layers (land use, water, buildings, roads, rails, places) and kept in a small compact form that
// the NMS renderer draws. Three levels of detail: major roads and big water for the regions (z 9–11), main streets and areas for cities
// (z 12–13) and everything, with buildings and names of places, for streets (z 14 and up). Below z 9 NMS draws its baked world base layer.
import { assembleRings, overpass, type OvElement } from './overpass';
import type { Tags } from './names';

export type PolyKind = 'water' | 'park' | 'wood' | 'landuse' | 'building' | 'airport' | 'sand' | 'farm';
export type LineKind = 'motorway' | 'primary' | 'secondary' | 'tertiary' | 'street' | 'service' | 'path' | 'rail' | 'subway' | 'river' | 'stream' | 'runway';
export interface Poly { k: PolyKind; r: number[][]; b: [number, number, number, number]; t?: Tags; h?: number }
export interface Line { k: LineKind; p: number[]; b: [number, number, number, number]; t?: Tags; bridge?: boolean; tunnel?: boolean; ref?: string }
export interface Pt { k: 'city' | 'town' | 'village' | 'suburb' | 'poi' | 'station'; x: number; y: number; t: Tags }
export interface NmsTile { key: string; level: Level; z: number; x: number; y: number; polys: Poly[]; lines: Line[]; pts: Pt[] }
export type Level = 'major' | 'mid' | 'full';

/** The level of detail that is drawn at a map zoom, and the zoom of the data tiles that hold it. */
export function levelFor(z: number): { level: Level; dz: number } | null {
  if (z < 9) return null;
  if (z < 12) return { level: 'major', dz: 9 };
  if (z < 14) return { level: 'mid', dz: 12 };
  return { level: 'full', dz: 14 };
}

export const tileBox = (z: number, x: number, y: number): [number, number, number, number] => {
  const n = 2 ** z;
  const lat = (yy: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return [lat(y + 1), (x / n) * 360 - 180, lat(y), ((x + 1) / n) * 360 - 180];
};

const KEEP_TAGS = /^(?:name|name:en|name:zh|name:zh-Hans|name:zh-Hant|name:zh-TW|name:zh-CN|name:zh-HK|int_name|name:latin|name:pinyin|ref|ele|alt_name)$/;
const nameTags = (t: Tags): Tags | undefined => {
  let out: Tags | undefined;
  for (const k in t) if (KEEP_TAGS.test(k)) (out ??= {})[k] = t[k];
  return out;
};

const ROAD: Record<string, LineKind> = {
  motorway: 'motorway', trunk: 'motorway', motorway_link: 'motorway', trunk_link: 'motorway', primary: 'primary', primary_link: 'primary', secondary: 'secondary', secondary_link: 'secondary',
  tertiary: 'tertiary', tertiary_link: 'tertiary', residential: 'street', unclassified: 'street', living_street: 'street', road: 'street', service: 'service', track: 'service',
  pedestrian: 'path', footway: 'path', path: 'path', steps: 'path', cycleway: 'path', bridleway: 'path',
};

function polyKind(t: Tags): PolyKind | null {
  if (t.building && t.building !== 'no') return 'building';
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin') return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub') return 'wood';
  if (['park', 'garden', 'pitch', 'playground', 'golf_course', 'nature_reserve', 'recreation_ground', 'common', 'dog_park'].includes(t.leisure) || ['grass', 'meadow', 'village_green', 'recreation_ground', 'cemetery'].includes(t.landuse) || t.natural === 'grassland' || t.natural === 'wetland') return 'park';
  if (t.natural === 'beach' || t.natural === 'sand') return 'sand';
  if (t.landuse === 'farmland' || t.landuse === 'orchard' || t.landuse === 'vineyard') return 'farm';
  if (t.aeroway === 'aerodrome') return 'airport';
  if (['residential', 'commercial', 'industrial', 'retail', 'construction', 'railway', 'military', 'education'].includes(t.landuse) || ['school', 'university', 'hospital', 'college'].includes(t.amenity)) return 'landuse';
  return null;
}

function lineKind(t: Tags): LineKind | null {
  if (t.highway) return ROAD[t.highway] ?? null;
  if (t.railway === 'rail') return t.service ? null : 'rail';
  if (t.railway === 'subway' || t.railway === 'light_rail' || t.railway === 'tram' || t.railway === 'monorail') return 'subway';
  if (t.waterway === 'river' || t.waterway === 'canal') return 'river';
  if (t.waterway === 'stream' || t.waterway === 'ditch' || t.waterway === 'drain') return 'stream';
  if (t.aeroway === 'runway' || t.aeroway === 'taxiway') return 'runway';
  return null;
}

function ptKind(t: Tags): Pt['k'] | null {
  switch (t.place) {
    case 'city': case 'municipality': return 'city';
    case 'town': return 'town';
    case 'village': case 'hamlet': return 'village';
    case 'suburb': case 'neighbourhood': case 'quarter': case 'borough': case 'district': return 'suburb';
  }
  if (t.railway === 'station' || t.railway === 'halt' || t.station === 'subway' || t.public_transport === 'station') return 'station';
  if (t.name && (t.amenity || t.tourism || t.historic || t.shop === 'mall' || t.leisure === 'park' || t.office === 'government')) return 'poi';
  return null;
}

const boxOf = (flat: number[]): [number, number, number, number] => {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < flat.length; i += 2) { const x = flat[i], y = flat[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
};
const flat = (g: { lat: number; lon: number }[]) => { const o: number[] = []; for (const p of g) o.push(p.lon, p.lat); return o; };

/** Turns an Overpass answer into the layers of an NMS tile. */
export function buildTile(key: string, level: Level, z: number, x: number, y: number, els: OvElement[]): NmsTile {
  const tile: NmsTile = { key, level, z, x, y, polys: [], lines: [], pts: [] };
  const seen = new Set<string>();
  for (const e of els) {
    const t = e.tags ?? {};
    const id = `${e.type[0]}${e.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (e.type === 'node') {
      const k = ptKind(t);
      if (k && e.lat !== undefined && e.lon !== undefined && (t.name || t['name:en'])) tile.pts.push({ k, x: e.lon, y: e.lat, t: nameTags(t) ?? {} });
      continue;
    }
    if (e.type === 'way' && e.geometry && e.geometry.length > 1) {
      const pts = flat(e.geometry);
      const closed = e.geometry.length > 3 && e.geometry[0].lat === e.geometry[e.geometry.length - 1].lat && e.geometry[0].lon === e.geometry[e.geometry.length - 1].lon;
      const pk = closed && t.area !== 'no' && !(t.highway && t.area !== 'yes') ? polyKind(t) : null;
      if (pk) {
        const h = t.height ? parseFloat(t.height) : t['building:levels'] ? parseFloat(t['building:levels']) * 3.2 : undefined;
        tile.polys.push({ k: pk, r: [pts], b: boxOf(pts), t: pk === 'building' ? (t.name ? nameTags(t) : undefined) : nameTags(t), h: Number.isFinite(h) ? h : undefined });
        const pt = ptKind(t);
        if (pt === 'poi' && t.name) { const b = boxOf(pts); tile.pts.push({ k: 'poi', x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, t: nameTags(t) ?? {} }); }
        continue;
      }
      const lk = lineKind(t);
      if (lk) tile.lines.push({ k: lk, p: pts, b: boxOf(pts), t: nameTags(t), bridge: t.bridge === 'yes' || t.bridge === 'viaduct', tunnel: t.tunnel === 'yes' || t.tunnel === 'building_passage', ref: t.ref });
      continue;
    }
    if (e.type === 'relation' && e.members) {
      const pk = polyKind(t);
      if (!pk) continue;
      const rings = assembleRings(e.members).map((r) => r.flat());
      if (!rings.length) continue;
      const all = rings.flat();
      tile.polys.push({ k: pk, r: rings, b: boxOf(all), t: pk === 'building' ? undefined : nameTags(t) });
    }
  }
  return tile;
}

/** The Overpass query of one tile at one level. */
export function tileQuery(level: Level, z: number, x: number, y: number): string {
  const [s, w, n, e] = tileBox(z, x, y);
  const b = `(${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)})`;
  const parts: string[] = [];
  if (level === 'major') {
    parts.push(`way["highway"~"^(motorway|trunk|primary)$"]${b};`, `way["waterway"="river"]${b};`, `way["natural"="water"]["name"]${b};`, `relation["natural"="water"]["name"]${b};`, `node["place"~"^(city|town)$"]${b};`);
  } else if (level === 'mid') {
    parts.push(`way["highway"~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link)$"]${b};`, `way["railway"="rail"][!"service"]${b};`, `way["waterway"~"^(river|canal)$"]${b};`, `way["natural"="water"]${b};`, `relation["natural"="water"]${b};`,
      `way["leisure"~"^(park|nature_reserve)$"]${b};`, `way["landuse"~"^(forest|cemetery)$"]${b};`, `way["natural"="wood"]${b};`, `node["place"~"^(city|town|village|suburb|quarter|borough|district)$"]${b};`);
  } else {
    parts.push(`way["highway"]["highway"!~"^(proposed|construction|raceway|corridor|elevator|platform|bus_guideway)$"]${b};`, `way["railway"~"^(rail|subway|light_rail|tram|monorail)$"]${b};`, `way["waterway"~"^(river|canal|stream)$"]${b};`,
      `way["natural"~"^(water|wood|scrub|grassland|beach|sand|wetland)$"]${b};`, `relation["natural"="water"]${b};`, `relation["leisure"="park"]${b};`,
      `way["leisure"~"^(park|garden|pitch|playground|golf_course|nature_reserve|recreation_ground)$"]${b};`, `way["landuse"~"^(forest|grass|meadow|cemetery|residential|commercial|industrial|retail|farmland|reservoir|basin|recreation_ground|village_green|orchard|vineyard)$"]${b};`,
      `way["building"]${b};`, `way["aeroway"~"^(aerodrome|runway|taxiway)$"]${b};`, `way["amenity"~"^(school|university|hospital|college)$"]["name"]${b};`,
      `node["place"~"^(city|town|village|hamlet|suburb|neighbourhood|quarter|borough)$"]${b};`, `node["name"]["railway"~"^(station|halt)$"]${b};`, `node["name"]["amenity"~"^(hospital|university|college|townhall|library|theatre|cinema|museum|place_of_worship|police|fire_station)$"]${b};`,
      `node["name"]["tourism"~"^(attraction|museum|hotel|viewpoint|zoo|theme_park)$"]${b};`, `node["name"]["historic"]${b};`);
  }
  return `[out:json][timeout:60][maxsize:200000000];(${parts.join('')});out tags geom;`;
}

// ---- cache ---------------------------------------------------------------------------------------------------------------------------

const cache = new Map<string, NmsTile | 'loading' | 'failed'>();
const stamp = new Map<string, number>();
const subs = new Set<() => void>();
const MAX_TILES = 48;
export const onTileLoad = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function getTile(level: Level, z: number, x: number, y: number, headers?: Record<string, string>): NmsTile | null {
  const key = `${level}/${z}/${x}/${y}`;
  stamp.set(key, Date.now());
  const hit = cache.get(key);
  if (hit && hit !== 'loading' && hit !== 'failed') return hit;
  if (hit === 'loading') return null;
  if (hit === 'failed') { if (Date.now() - (failedAt.get(key) ?? 0) < 20000) return null; }
  cache.set(key, 'loading');
  overpass(tileQuery(level, z, x, y), 50000, headers).then(
    (r) => { cache.set(key, buildTile(key, level, z, x, y, r.elements)); subs.forEach((f) => f()); },
    () => { cache.set(key, 'failed'); failedAt.set(key, Date.now()); subs.forEach((f) => f()); },
  );
  if (cache.size > MAX_TILES) {
    const old = [...cache.keys()].filter((k) => cache.get(k) !== 'loading').sort((a, b) => (stamp.get(a) ?? 0) - (stamp.get(b) ?? 0)).slice(0, 12);
    for (const k of old) { cache.delete(k); stamp.delete(k); }
  }
  return null;
}
const failedAt = new Map<string, number>();
/** A tile that is already here, without asking for it. */
export function peekTile(level: Level, z: number, x: number, y: number): NmsTile | null {
  const h = cache.get(`${level}/${z}/${x}/${y}`);
  return h && h !== 'loading' && h !== 'failed' ? h : null;
}
export const tileState = (level: Level, z: number, x: number, y: number) => { const h = cache.get(`${level}/${z}/${x}/${y}`); return h === 'loading' ? 'loading' : h === 'failed' ? 'failed' : h ? 'ready' : 'none'; };
/** Forgets every tile (used by tests). */
export const clearTiles = () => { cache.clear(); stamp.clear(); failedAt.clear(); };
