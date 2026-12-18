// NMS — the vector tiles. Streets, buildings, water, parks, railways and the names of places are real OpenStreetMap vector tiles (OpenMapTiles schema,
// served by OpenFreeMap: free, no account, no key), drawn by NMS itself. The tiles come from z 0 to z 14 and are drawn bigger above that, so a street keeps
// its shape at any zoom: the closer the view, the more of the world there is, like in any web map.
//
// A tile is kept in a compact form: geometry in tile units (0 … extent) sorted by what it is (a kind of area, a class of road), names reduced to the tags
// NMS reads, and the Path2D of every layer built once on first use. All maps and globes share one cache, so a hundred Map nodes on the same city cost one
// download and one decode, and drawing a tile again is a matter of a transform and a stroke.
import { decodeMvt } from './mvt';
import type { Tags } from './names';
import { onlineServices } from './online';
import TileDecoder from './tileWorker?worker&inline';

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

export { buildTile, WANTED_LAYERS } from './tileBuild';
import { buildTile, WANTED_LAYERS } from './tileBuild';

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
const MAX_ACTIVE = 16;
let active = 0;
const queue: { key: string; z: number; x: number; y: number }[] = [];
/** Asks to be told when a tile has arrived (or failed to), with which tile it was, so that a view can draw just that place again. */
export const onTileLoad = (f: (z: number, x: number, y: number) => void) => { subs.add(f); return () => { subs.delete(f); }; };
const notify = (z: number, x: number, y: number) => subs.forEach((f) => f(z, x, y));
const keyOf = (z: number, x: number, y: number) => `${z}/${x}/${y}`;

// ---- having the shapes ready before the first picture ------------------------------------------------------------------------------------------------------------------

/** What render.ts draws of a tile — the same list, kept here so it can be built when the tile arrives: the areas, the waterways, the rails, the airfields, the roads
 * with their three variants, the borders. The build is plain CPU on the main thread, and one tile of a dense city holds tens of thousands of buildings, so it belongs to
 * the quiet after arrival, never to the first frame of a wheel gesture. A layer the tile does not have costs nothing to ask for. */
const PREBUILD: [group: 'poly' | 'line' | 'border', kind: string, grouped: boolean][] = [
  ...['ice', 'landuse', 'farm', 'sand', 'wood', 'park', 'airport', 'apron', 'water', 'building'].map((k) => ['poly', k, true] as ['poly', string, boolean]),
  ['line', 'stream', true], ['line', 'river', true], ['line', 'stream:t', false], ['line', 'river:t', false],
  ['line', 'rail', true], ['line', 'subway', true], ['line', 'taxiway', true], ['line', 'runway', true],
  ...['path', 'service', 'street', 'tertiary', 'secondary', 'primary', 'motorway'].flatMap((k) => [['line', `${k}:t`, false], ['line', k, true], ['line', `${k}:b`, true]] as ['line', string, boolean][]),
  ['border', 'region', true], ['border', 'country', true],
];
const prebuildQ: { t: VTile; i: number }[] = [];
let preIdle: number | ReturnType<typeof setTimeout> = 0;
function schedulePrebuild() {
  if (!prebuildQ.length || preIdle) return;
  preIdle = typeof requestIdleCallback === 'function' ? requestIdleCallback(pumpPrebuild, { timeout: 500 }) : setTimeout(pumpPrebuild, 120);
}
function pumpPrebuild() {
  preIdle = 0;
  const t0 = performance.now();
  while (prebuildQ.length && performance.now() - t0 < 8) {
    const j = prebuildQ.shift()!;
    if (cache.get(j.t.key) === j.t) { const [g, k, gd] = PREBUILD[j.i]; tileCells(j.t, g, k, gd); }
  }
  schedulePrebuild();
}
/** A tile has arrived: queue its shapes to be built a slice of idle time at a time, so that the first picture of the tile (or the ten-thousandth building of it) never
 * costs a gesture a frame. */
function prebuild(t: VTile) {
  if (typeof Path2D === 'undefined') return;
  for (let i = 0; i < PREBUILD.length; i++) prebuildQ.push({ t, i });
  schedulePrebuild();
}

// ---- decoding off the main thread ------------------------------------------------------------------------------------------------------

let worker: Worker | null | undefined;
let jobId = 0;
const waiting = new Map<number, { ok: (t: VTile) => void; fail: (e: Error) => void }>();
/** The decoder: a worker where there is one (the page), the main thread where there is not (tests, very old browsers). */
function decoder(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return null;
  try {
    const w = new TileDecoder();
    w.onmessage = (e: MessageEvent<{ id: number; tile?: VTile; error?: string }>) => {
      const j = waiting.get(e.data.id);
      if (!j) return;
      waiting.delete(e.data.id);
      if (e.data.tile) { e.data.tile.paths = new Map(); e.data.tile.cells = new Map(); j.ok(e.data.tile); } else j.fail(new Error(e.data.error ?? 'decode failed'));
    };
    w.onerror = () => { worker = null; for (const j of waiting.values()) j.fail(new Error('decoder died')); waiting.clear(); };
    worker = w;
  } catch { worker = null; }
  return worker;
}
function decode(key: string, z: number, x: number, y: number, buf: ArrayBuffer | null): Promise<VTile> {
  const w = decoder();
  if (!w) return Promise.resolve(buildTile(key, z, x, y, buf ? decodeMvt(new Uint8Array(buf), (n) => WANTED_LAYERS.has(n)) : {}));
  return new Promise((ok, fail) => { const id = ++jobId; waiting.set(id, { ok, fail }); w.postMessage({ id, key, z, x, y, buf }, buf ? [buf] : []); });
}

async function fetchTile(z: number, x: number, y: number): Promise<VTile> {
  const url = (await tileTemplate()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    const key = keyOf(z, x, y);
    if (r.status === 404 || r.status === 204) return decode(key, z, x, y, null); // no data there: open sea, ice, desert
    if (!r.ok) throw new Error(`tile answered ${r.status}`);
    return await decode(key, z, x, y, await r.arrayBuffer());
  } finally { clearTimeout(timer); }
}

/** Where each view is looking (the middle of its window, as fractions of the world): the tiles nearest to any of them are fetched first. Every view has a focus of its own —
 *  with one shared focus the last view to look decided the order for all, and a workspace of many maps fetched in an order nobody asked for. */
type Focus = { x: number; y: number; z: number };
const foci = new Map<unknown, Focus>();
export const setTileFocus = (x: number, y: number, z: number, owner: unknown = foci) => { foci.set(owner, { x, y, z }); };
/** A view has gone: its focus goes with it. */
export const dropTileFocus = (owner: unknown) => { foci.delete(owner); };
/** How soon a queued tile is wanted: its distance from the nearest focus in tiles of its own size, the tiles of other zoom levels after the ones of the zoom being looked at. */
const urgency = (j: { z: number; x: number; y: number }) => {
  const n = 2 ** j.z;
  let best = Infinity;
  if (!foci.size) return 0;
  for (const focus of foci.values()) {
    let dx = Math.abs((j.x + 0.5) / n - focus.x); if (dx > 0.5) dx = 1 - dx;
    const u = Math.hypot(dx, Math.abs((j.y + 0.5) / n - focus.y)) * n + Math.abs(j.z - dataZoom(focus.z)) * 64;
    if (u < best) best = u;
  }
  return best;
};

function pump() {
  while (active < MAX_ACTIVE && queue.length) {
    let best = 0, bu = Infinity;
    for (let i = 0; i < queue.length; i++) { const u = urgency(queue[i]); if (u < bu) { bu = u; best = i; } }
    const job = queue.splice(best, 1)[0];
    if (!onlineServices()) { cache.delete(job.key); continue; } // switched off while it waited
    if (Date.now() - (stamp.get(job.key) ?? 0) > 4000) { cache.delete(job.key); continue; } // nobody looks at it any more
    active++;
    fetchTile(job.z, job.x, job.y).then(
      (t) => { cache.set(job.key, t); prebuild(t); },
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
export const clearTiles = () => { cache.clear(); stamp.clear(); failedAt.clear(); queue.length = 0; prebuildQ.length = 0; };
