// NMS — the vector tiles. Streets, buildings, water, parks, railways and the names of places are real OpenStreetMap vector tiles (OpenMapTiles schema,
// served by OpenFreeMap: free, no account, no key), drawn by NMS itself. The tiles come from z 0 to z 14 and are drawn bigger above that, so a street keeps
// its shape at any zoom: the closer the view, the more of the world there is, like in any web map.
//
// A tile is kept in a compact form: geometry in tile units (0 … extent) sorted by what it is (a kind of area, a class of road), names reduced to the tags
// NMS reads, and the Path2D of every layer built once on first use. All maps and globes share one cache, so a hundred Map nodes on the same city cost one
// download and one decode, and drawing a tile again is a matter of a transform and a stroke.
import { decodeMvt, type MvtFeature, type MvtLayer } from './mvt';
import type { Tags } from './names';
import { onlineServices } from './online';

export type PolyKind = 'water' | 'park' | 'wood' | 'landuse' | 'building' | 'airport' | 'apron' | 'sand' | 'farm' | 'ice';
export type LineKind = 'motorway' | 'primary' | 'secondary' | 'tertiary' | 'street' | 'service' | 'path' | 'rail' | 'subway' | 'river' | 'stream' | 'runway' | 'taxiway' | 'ferry';
export type PtKind = 'continent' | 'country' | 'state' | 'city' | 'town' | 'village' | 'suburb' | 'island' | 'poi' | 'station' | 'peak' | 'airport' | 'ocean' | 'water' | 'park';
export interface PointLabel { k: PtKind; x: number; y: number; rank: number; t: Tags; iso?: string }
export interface LineLabel { k: LineKind; p: number[]; t: Tags; ref?: string }
export interface VTile {
  key: string; z: number; x: number; y: number; extent: number;
  polys: Partial<Record<PolyKind, number[][]>>;
  /** by road/line kind; tunnels are `kind:t`, bridges `kind:b` */
  lines: Record<string, number[][]>;
  borders: { country: number[][]; region: number[][] };
  pts: PointLabel[];
  names: LineLabel[];
  paths: Map<string, Path2D>;
  /** where each feature of a kind of area begins in `polys` (a feature is an outline and its holes, which must be filled together) */
  starts: Partial<Record<PolyKind, number[]>>;
  /** the spatial cells of every layer (see tileCells) */
  cells: Map<string, PathCell[]>;
}
/** A part of one layer of a tile: the Path2D of the features that lie in one square of the tile, and the box (tile units) that those features fill. */
export interface PathCell { path: Path2D; x0: number; y0: number; x1: number; y1: number }

/** The deepest zoom the tiles hold: above it the zoom-14 tiles are drawn bigger. */
export const MAX_DATA_ZOOM = 14;
/** The zoom of the data tiles drawn at a map zoom. */
export const dataZoom = (z: number) => Math.max(0, Math.min(MAX_DATA_ZOOM, Math.floor(z + 1e-6)));

export const tileBox = (z: number, x: number, y: number): [number, number, number, number] => {
  const n = 2 ** z;
  const lat = (yy: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return [lat(y + 1), (x / n) * 360 - 180, lat(y), ((x + 1) / n) * 360 - 180];
};

// ---- reading a tile --------------------------------------------------------------------------------------------------------------------

const LAYERS = new Set(['water', 'waterway', 'landcover', 'landuse', 'park', 'building', 'aeroway', 'transportation', 'transportation_name', 'boundary', 'place', 'poi', 'mountain_peak', 'water_name', 'aerodrome_label']);
const isLatin = (s: string) => /[A-Za-z\u00c0-\u024f]/.test(s) && !/[\u0370-\uffff]/.test(s);

/** The names of a feature, reduced to the tags NMS reads (names.ts): the local name, English, Latin, and the Chinese ones. */
function nameTags(p: MvtFeature['props']): Tags {
  const t: Tags = {};
  const s = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');
  const local = s('name');
  if (local) t.name = local;
  const en = s('name:en') || (isLatin(s('name_en')) ? s('name_en') : '');
  if (en) t['name:en'] = en;
  const lat = s('name:latin') || (isLatin(s('name_int')) ? s('name_int') : '');
  if (lat) t['name:latin'] = lat;
  for (const k of ['name:zh-Hans', 'name:zh-Hant', 'name:zh', 'name:zh-TW', 'name:zh-CN', 'name:zh-HK']) { const v = s(k); if (v) t[k] = v; }
  const ref = s('ref'); if (ref) t.ref = ref;
  return t;
}

const ROAD: Record<string, LineKind> = { motorway: 'motorway', trunk: 'motorway', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary', minor: 'street', service: 'service', track: 'service', path: 'path', pier: 'path', rail: 'rail', transit: 'subway', ferry: 'ferry' };
const LANDCOVER: Record<string, PolyKind> = { wood: 'wood', forest: 'wood', grass: 'park', wetland: 'park', farmland: 'farm', sand: 'sand', ice: 'ice' };
const LANDUSE: Record<string, PolyKind> = {
  residential: 'landuse', suburb: 'landuse', neighbourhood: 'landuse', quarter: 'landuse', commercial: 'landuse', industrial: 'landuse', retail: 'landuse', military: 'landuse', railway: 'landuse',
  hospital: 'landuse', school: 'landuse', university: 'landuse', college: 'landuse', kindergarten: 'landuse', bus_station: 'landuse', garages: 'landuse',
  cemetery: 'park', pitch: 'park', playground: 'park', garden: 'park', stadium: 'park', zoo: 'park', theme_park: 'park', dog_park: 'park', allotments: 'farm',
};
const PLACE: Record<string, PtKind> = { continent: 'continent', country: 'country', state: 'state', province: 'state', city: 'city', town: 'town', village: 'village', hamlet: 'village', suburb: 'suburb', quarter: 'suburb', neighbourhood: 'suburb', borough: 'suburb', island: 'island', islet: 'island' };
const POI = new Set(['hospital', 'college', 'school', 'library', 'museum', 'attraction', 'monument', 'stadium', 'zoo', 'park', 'castle', 'art_gallery', 'theatre', 'cinema', 'town_hall', 'police', 'fire_station', 'place_of_worship', 'harbor', 'ferry_terminal', 'aerialway', 'lodging', 'bank', 'post', 'courthouse', 'embassy']);

const push = <T,>(o: Record<string, T[]>, k: string, v: T) => { (o[k] ??= []).push(v); };
const bboxMid = (rings: number[][]): [number, number, number] => {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { if (r[i] < x0) x0 = r[i]; if (r[i] > x1) x1 = r[i]; if (r[i + 1] < y0) y0 = r[i + 1]; if (r[i + 1] > y1) y1 = r[i + 1]; }
  return [(x0 + x1) / 2, (y0 + y1) / 2, Math.min(x1 - x0, 1e9)];
};

/** Sorts the layers of a decoded tile into the NMS form. */
export function buildTile(key: string, z: number, x: number, y: number, layers: Record<string, MvtLayer>): VTile {
  const extent = Object.values(layers)[0]?.extent ?? 4096;
  const tile: VTile = { key, z, x, y, extent, polys: {}, lines: {}, borders: { country: [], region: [] }, pts: [], names: [], paths: new Map(), starts: {}, cells: new Map() };
  const poly = (k: PolyKind, rings: number[][]) => { const a = (tile.polys[k] ??= []); (tile.starts[k] ??= []).push(a.length); for (const r of rings) a.push(r); };
  for (const f of layers.landcover?.features ?? []) { const k = LANDCOVER[String(f.props.class)]; if (k && f.type === 3) poly(k, f.geom); }
  for (const f of layers.landuse?.features ?? []) { const k = LANDUSE[String(f.props.class)]; if (k && f.type === 3) poly(k, f.geom); }
  for (const f of layers.park?.features ?? []) {
    if (f.type === 3) {
      poly('park', f.geom);
      if (f.props.name) { const [mx, my, w] = bboxMid(f.geom); tile.pts.push({ k: 'park', x: mx, y: my, rank: Number(f.props.rank) || 9, t: nameTags(f.props), iso: String(Math.round(w)) }); }
    } else if (f.type === 1 && f.props.name && f.geom[0]) tile.pts.push({ k: 'park', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props), iso: '0' });
  }
  for (const f of layers.water?.features ?? []) if (f.type === 3) poly('water', f.geom);
  for (const f of layers.aeroway?.features ?? []) {
    if (f.type === 3 && f.props.class === 'aerodrome') poly('airport', f.geom);
    else if (f.type === 3 && f.props.class === 'apron') poly('apron', f.geom);
    // a runway and a taxiway are kept apart: they are not drawn like roads (render.ts draws them at the width they have on the ground)
    else if (f.type === 3 && (f.props.class === 'runway' || f.props.class === 'taxiway')) poly('apron', f.geom);
    else if (f.type === 2 && (f.props.class === 'runway' || f.props.class === 'taxiway')) for (const g of f.geom) push(tile.lines, String(f.props.class), g);
  }
  for (const f of layers.building?.features ?? []) if (f.type === 3) poly('building', f.geom);
  for (const f of layers.waterway?.features ?? []) {
    if (f.type !== 2) continue;
    const c = String(f.props.class), k: LineKind = c === 'river' || c === 'canal' ? 'river' : 'stream';
    for (const g of f.geom) push(tile.lines, f.props.brunnel === 'tunnel' ? `${k}:t` : k, g);
  }
  for (const f of layers.transportation?.features ?? []) {
    if (f.type !== 2) continue;
    const k = ROAD[String(f.props.class)];
    if (!k) continue;
    const kk = f.props.brunnel === 'tunnel' ? `${k}:t` : f.props.brunnel === 'bridge' ? `${k}:b` : k;
    for (const g of f.geom) push(tile.lines, kk, g);
  }
  for (const f of layers.boundary?.features ?? []) {
    if (f.type !== 2 || Number(f.props.maritime) === 1) continue;
    const lv = Number(f.props.admin_level);
    const into = lv === 2 ? tile.borders.country : lv <= 4 ? tile.borders.region : null;
    if (into) into.push(...f.geom);
  }
  // names: places, roads, waters, peaks, airports and the points of interest that matter
  for (const f of layers.place?.features ?? []) {
    const k = PLACE[String(f.props.class)];
    if (!k || f.type !== 1 || !f.geom[0] || !f.props.name) continue;
    tile.pts.push({ k, x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props), iso: typeof f.props.iso_a2 === 'string' ? f.props.iso_a2 : undefined });
  }
  for (const f of layers.water_name?.features ?? []) {
    if (!f.props.name) continue;
    const c = String(f.props.class);
    if (f.type === 1 && f.geom[0]) tile.pts.push({ k: c === 'ocean' || c === 'sea' ? 'ocean' : 'water', x: f.geom[0][0], y: f.geom[0][1], rank: 9, t: nameTags(f.props) });
    else if (f.type === 2) for (const g of f.geom) tile.names.push({ k: 'river', p: g, t: nameTags(f.props) });
  }
  for (const f of layers.waterway?.features ?? []) {
    if (f.type === 2 && f.props.name && String(f.props.class) === 'river') for (const g of f.geom) tile.names.push({ k: 'river', p: g, t: nameTags(f.props) });
  }
  for (const f of layers.transportation_name?.features ?? []) {
    if (f.type !== 2 || (!f.props.name && !f.props.ref)) continue;
    const k = ROAD[String(f.props.class)];
    if (!k || k === 'rail' || k === 'subway' || k === 'ferry') continue;
    const t = nameTags(f.props);
    if (!t.name && !t.ref) continue;
    for (const g of f.geom) tile.names.push({ k, p: g, t, ref: t.ref });
  }
  for (const f of layers.poi?.features ?? []) {
    if (f.type !== 1 || !f.geom[0] || !f.props.name) continue;
    const c = String(f.props.class);
    if (c === 'railway' && (f.props.subclass === 'station' || f.props.subclass === 'halt' || f.props.subclass === 'subway')) tile.pts.push({ k: 'station', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props) });
    else if (POI.has(c)) tile.pts.push({ k: 'poi', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props) });
  }
  for (const f of layers.mountain_peak?.features ?? []) if (f.type === 1 && f.geom[0] && f.props.name) tile.pts.push({ k: 'peak', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props) });
  for (const f of layers.aerodrome_label?.features ?? []) if (f.type === 1 && f.geom[0] && f.props.name) tile.pts.push({ k: 'airport', x: f.geom[0][0], y: f.geom[0][1], rank: 5, t: nameTags(f.props) });
  return tile;
}

/** The Path2D of one layer of a tile, in tile units (built on first use, then kept with the tile). `closed` rings are the areas. */
export function tilePath(t: VTile, group: 'poly' | 'line' | 'border', kind: string): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  const id = `${group}:${kind}`;
  let p = t.paths.get(id);
  if (p) return p;
  const src = group === 'poly' ? t.polys[kind as PolyKind] : group === 'line' ? t.lines[kind] : kind === 'country' ? t.borders.country : t.borders.region;
  if (!src || !src.length) return null;
  p = new Path2D();
  for (const r of src) {
    if (r.length < 4) continue;
    p.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
    if (group === 'poly') p.closePath();
  }
  t.paths.set(id, p);
  return p;
}

/**
 * The Path2D of a layer of a tile cut into cells, so that only the cells that lie in the part of the picture being drawn are filled or stroked. A tile at z 14 holds tens of
 * thousands of buildings; drawing the strip that a drag has uncovered must not cost the fill of every one of them. A feature goes into the cell its middle is in (the big
 * ones, which would stretch a fine cell, into a coarse one), and a cell knows the box of what it holds. With `grouped` off the layer is one cell: that is for strokes that
 * are not opaque, where paths drawn one after the other would show darker (or brighter) where they cross.
 */
export function tileCells(t: VTile, group: 'poly' | 'line' | 'border', kind: string, grouped = true): PathCell[] {
  if (typeof Path2D === 'undefined') return [];
  const id = `${group}:${kind}:${grouped ? 'g' : 'w'}`;
  let out = t.cells.get(id);
  if (out) return out;
  const src = group === 'poly' ? t.polys[kind as PolyKind] : group === 'line' ? t.lines[kind] : kind === 'country' ? t.borders.country : t.borders.region;
  out = [];
  t.cells.set(id, out);
  if (!src || !src.length) return out;
  // the features: a polygon feature is a run of rings, a line (or a border) is one array
  const st = group === 'poly' ? t.starts[kind as PolyKind] : undefined;
  const feats: [number, number][] = [];
  if (st && st.length) for (let i = 0; i < st.length; i++) feats.push([st[i], i + 1 < st.length ? st[i + 1] : src.length]);
  else for (let i = 0; i < src.length; i++) feats.push([i, i + 1]);
  const E = t.extent, FINE = 8, COARSE = 2;
  const cells = new Map<number, { path: Path2D; x0: number; y0: number; x1: number; y1: number }>();
  for (const [a, b] of feats) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, any = false;
    for (let j = a; j < b; j++) { const r = src[j]; if (r.length < 4) continue; any = true; for (let i = 0; i < r.length; i += 2) { const x = r[i], y = r[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (!any) continue;
    let key = 0;
    if (grouped) {
      const big = Math.max(x1 - x0, y1 - y0) > E / 4, n = big ? COARSE : FINE;
      const cx = Math.min(n - 1, Math.max(0, Math.floor(((x0 + x1) / 2 / E) * n))), cy = Math.min(n - 1, Math.max(0, Math.floor(((y0 + y1) / 2 / E) * n)));
      key = (big ? 1000 : 0) + cy * n + cx;
    }
    let c = cells.get(key);
    if (!c) { c = { path: new Path2D(), x0, y0, x1, y1 }; cells.set(key, c); }
    else { if (x0 < c.x0) c.x0 = x0; if (y0 < c.y0) c.y0 = y0; if (x1 > c.x1) c.x1 = x1; if (y1 > c.y1) c.y1 = y1; }
    for (let j = a; j < b; j++) {
      const r = src[j];
      if (r.length < 4) continue;
      c.path.moveTo(r[0], r[1]);
      for (let i = 2; i < r.length; i += 2) c.path.lineTo(r[i], r[i + 1]);
      if (group === 'poly') c.path.closePath();
    }
  }
  for (const c of cells.values()) out.push(c);
  return out;
}

// ---- getting tiles ---------------------------------------------------------------------------------------------------------------------

const TILEJSON = 'https://tiles.openfreemap.org/planet';
let template: Promise<string> | null = null;
let templateFailed = 0;
/** The address pattern of the tiles. OpenFreeMap puts the date of its data in it, so it is read from the TileJSON once. */
function tileTemplate(): Promise<string> {
  if (template && (templateFailed === 0 || Date.now() - templateFailed < 15000)) return template;
  templateFailed = 0;
  template = fetch(TILEJSON, { headers: { Accept: 'application/json' } }).then(async (r) => {
    if (!r.ok) throw new Error(`TileJSON answered ${r.status}`);
    const j = (await r.json()) as { tiles?: string[] };
    if (!j.tiles?.[0]) throw new Error('TileJSON holds no tiles');
    return j.tiles[0];
  });
  template.catch(() => { templateFailed = Date.now(); });
  return template;
}

/** The first map on a page waits for the TileJSON answer before it can ask for a single tile; ask for it as soon as the app starts, so that by the time a map opens the
 *  address of the tiles is already known and the first tile goes out with no round trip of its own. */
export const warmTiles = () => { if (onlineServices()) void tileTemplate(); };

const cache = new Map<string, VTile | 'loading' | 'failed'>();
const stamp = new Map<string, number>();
const failedAt = new Map<string, number>();
const subs = new Set<(z: number, x: number, y: number) => void>();
const MAX_TILES = 260;
const MAX_ACTIVE = 8;
let active = 0;
const queue: { key: string; z: number; x: number; y: number }[] = [];
/** Asks to be told when a tile has arrived (or failed to), with which tile it was, so that a view can draw just that place again. */
export const onTileLoad = (f: (z: number, x: number, y: number) => void) => { subs.add(f); return () => { subs.delete(f); }; };
const notify = (z: number, x: number, y: number) => subs.forEach((f) => f(z, x, y));
const keyOf = (z: number, x: number, y: number) => `${z}/${x}/${y}`;

async function fetchTile(z: number, x: number, y: number): Promise<VTile> {
  const url = (await tileTemplate()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    const key = keyOf(z, x, y);
    if (r.status === 404 || r.status === 204) return buildTile(key, z, x, y, {}); // no data there: open sea, ice, desert
    if (!r.ok) throw new Error(`tile answered ${r.status}`);
    return buildTile(key, z, x, y, decodeMvt(new Uint8Array(await r.arrayBuffer()), (n) => LAYERS.has(n)));
  } finally { clearTimeout(timer); }
}

function pump() {
  while (active < MAX_ACTIVE && queue.length) {
    const job = queue.pop()!; // the tile asked for last is the one the view needs now
    if (!onlineServices()) { cache.delete(job.key); continue; } // switched off while it waited
    if (Date.now() - (stamp.get(job.key) ?? 0) > 4000) { cache.delete(job.key); continue; } // nobody looks at it any more
    active++;
    fetchTile(job.z, job.x, job.y).then(
      (t) => { cache.set(job.key, t); },
      () => { cache.set(job.key, 'failed'); failedAt.set(job.key, Date.now()); },
    ).finally(() => { active--; notify(job.z, job.x, job.y); pump(); });
  }
}

function evict() {
  if (cache.size <= MAX_TILES) return;
  const old = [...cache.keys()].filter((k) => cache.get(k) !== 'loading').sort((a, b) => (stamp.get(a) ?? 0) - (stamp.get(b) ?? 0)).slice(0, 40);
  for (const k of old) { cache.delete(k); stamp.delete(k); failedAt.delete(k); }
}

/** A tile of the data pyramid (z 0 … 14) when it is here; asks for it when it is not. */
export function getTile(z: number, x: number, y: number): VTile | null {
  const key = keyOf(z, x, y);
  stamp.set(key, Date.now());
  const hit = cache.get(key);
  if (hit && hit !== 'loading' && hit !== 'failed') return hit;
  if (hit === 'loading') return null;
  if (hit === 'failed' && Date.now() - (failedAt.get(key) ?? 0) < 20000) return null;
  if (!onlineServices()) return null; // “Show online map services” is off: no tile is asked for
  cache.set(key, 'loading');
  queue.push({ key, z, x, y });
  evict();
  pump();
  return null;
}
/** A tile that is already here, without asking for it. */
export function peekTile(z: number, x: number, y: number): VTile | null {
  const h = cache.get(keyOf(z, x, y));
  if (h && h !== 'loading' && h !== 'failed') { stamp.set(keyOf(z, x, y), Date.now()); return h; }
  return null;
}
export const tileState = (z: number, x: number, y: number) => { const h = cache.get(keyOf(z, x, y)); return h === 'loading' ? 'loading' : h === 'failed' ? 'failed' : h ? 'ready' : 'none'; };
/** Forgets every tile (used by tests). */
export const clearTiles = () => { cache.clear(); stamp.clear(); failedAt.clear(); queue.length = 0; };
