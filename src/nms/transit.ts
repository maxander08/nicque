// NMS — the metro lines. Every city that has a metro, a subway, an underground, an MRT, a U-Bahn or a light-rail line shows it on the Map in the colours of the lines themselves
// (the Taipei Metro, the Hong Kong MTR, the Singapore MRT, the London Underground, the Berlin U-Bahn, the Paris Metro, the New York City Subway, the Amsterdam Metro, …).
//
// OpenStreetMap holds every line as a route relation with the colour the operator gives it (`colour=#E3002C`). The vector tiles carry the track but not the colour, so the
// lines come from Overpass, one small cell of the map at a time (a cell is a tile of zoom 10): the route relations that touch the cell (`rel[...](bbox)`), with their whole
// geometry (`out geom;`: tags come with it), kept in memory and, per cell, in localStorage for a week. A cell is asked for once; the picture of the map draws what is there
// and is drawn again when more arrives. Both directions of a line are one line.
//
// Three things make the answers dependable. (1) The query is `out geom;`: on some Overpass mirrors `out tags geom(bbox)` answers the relations with no members at all, and a map
// that accepted any JSON would silently draw no line. (2) An answer is checked: relations without member geometry are a failure of that mirror and the next one is asked; an
// empty answer is believed only when two mirrors give it. (3) What is found is kept (see `loadCell` / `saveCell`), so a reload, or a view without a connection, has the lines.
import { overpass, type OvElement, type OvResult, type Verdict } from './overpass';
import { onlineServices } from './online';
import { browserKV, type KV } from './persist';

export interface TransitSeg { id: string; color: string; ref: string; name: string; xy: Float64Array; box: [number, number, number, number] }
/** The zoom from which the lines are looked for. A place is fitted at this zoom or above it (a node fits a city at z 8, a window at z 9 or 10), so typing a name draws its
 *  metro without zooming in first; below it the map is too far out for a line to be read. */
export const TRANSIT_MIN_Z = 8;
/** The most cells one view asks for. A view fitted to a city covers a few dozen; a country view covers hundreds — it draws the lines that are already here and asks for
 *  nothing new, so that one zoomed-out frame cannot ask Overpass for the whole country. */
const TRANSIT_MAX_VIEW_CELLS = 144;
const CELL_Z = 10;
export const METRO_KINDS = 'subway|light_rail|monorail';

const merc = (lat: number) => { const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
/** Every colour name CSS knows: operators write `colour=darkorange` or `colour=lightgrey` in OpenStreetMap, and a canvas draws all of them. */
const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
  'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey ' +
  'dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
  'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid ' +
  'mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise ' +
  'palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal ' +
  'thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '));

/** Is this a colour the canvas takes as it is? (A hex colour of 3, 4, 6 or 8 digits, `rgb()`/`rgba()`/`hsl()`, or a CSS colour name.) */
export function isCssColor(c: string): boolean {
  return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) || /^(rgb|hsl)a?\([\d\s,.%/-]+\)$/i.test(c) || NAMED.has(c.toLowerCase());
}

/** The colour of a line as the canvas can use it. A line without a colour gets a steady one made from its reference, so that it still tells its neighbours apart. */
export function lineColor(t: Record<string, string>): string {
  const raw = (t.colour || t.color || '').trim();
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(raw)) return raw;
  if (/^[0-9a-f]{6}$/i.test(raw)) return `#${raw}`;
  if (isCssColor(raw)) return NAMED.has(raw.toLowerCase()) ? raw.toLowerCase() : raw;
  const seed = `${t.network ?? ''}|${t.ref ?? ''}|${t.name ?? ''}`;
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 70% 55%)`;
}

/** “Taipei Metro Bannan Line: Dingpu => Taipei Nangang Exhibition Center” → “Taipei Metro Bannan Line”. */
export const lineTitle = (name: string) => name.replace(/\s*[:：(（].*$/, '').replace(/\s*[=\-]+>.*$/, '').trim();

export interface MetroRoute { id: number; tags: Record<string, string>; ways: { ref: number; pts: [number, number][] }[] }

/** The members of a route relation that are not track: the platforms and stops of its stations (OpenStreetMap lists them in the same relation as the rails). */
const NOT_TRACK = /^(platform|stop|entry|exit)/;

/** Reads the route relations of an Overpass answer. Only the track is kept: a platform or a stop position listed in the relation is not part of the line, and a point without a position is left out. */
export function readRoutes(els: OvElement[]): MetroRoute[] {
  const out: MetroRoute[] = [];
  for (const e of els) {
    if (e.type !== 'relation' || !e.tags || !e.members) continue;
    const ways: MetroRoute['ways'] = [];
    for (const m of e.members) {
      if (m.type !== 'way' || !m.geometry || NOT_TRACK.test(m.role ?? '')) continue;
      const pts: [number, number][] = [];
      for (const p of m.geometry as ({ lat: number; lon: number } | null)[]) if (p && Number.isFinite(p.lon) && Number.isFinite(p.lat)) pts.push([p.lon, p.lat]);
      if (pts.length > 1) ways.push({ ref: m.ref, pts });
    }
    if (ways.length) out.push({ id: e.id, tags: e.tags, ways });
  }
  return out;
}

/** The segments of a set of routes: a way that two routes (the two directions) share is one segment. */
export function segmentsOf(routes: MetroRoute[]): TransitSeg[] {
  const seen = new Set<string>();
  const out: TransitSeg[] = [];
  for (const r of routes) {
    const color = lineColor(r.tags);
    const ref = r.tags.ref ?? '';
    const name = lineTitle(r.tags['name:en'] || r.tags.name || '');
    for (const w of r.ways) {
      const k = `${w.ref}|${color}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const xy = new Float64Array(w.pts.length * 2);
      let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
      w.pts.forEach(([lo, la], i) => {
        const x = (lo + 180) / 360, y = merc(la);
        xy[2 * i] = x; xy[2 * i + 1] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      });
      out.push({ id: k, color, ref, name, xy, box: [x0, y0, x1, y1] });
    }
  }
  return out;
}

/** Bump when the query or the shape of what is stored changes: the key of every stored cell carries it, so older cells are never read (and are removed). */
export const TRANSIT_QUERY_VERSION = 2;
export const TRANSIT_TTL = 7 * 24 * 3600 * 1000;

export const transitQuery = (s: number, w: number, n: number, e: number) => {
  const b = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;
  return `[out:json][timeout:50];rel["route"~"^(${METRO_KINDS})$"](${b});out geom;`;
};

/** The verdict for the answer to a transit query: no relation is empty; a relation with a member that has geometry is good; relations with none are a mirror that left them out. */
export function transitCheck(r: OvResult): Verdict {
  if (!r.elements.length) return 'empty';
  return r.elements.some((e) => e.members?.some((m) => m.geometry && m.geometry.length > 0)) ? 'ok' : 'bad';
}

// ---- keeping the cells -------------------------------------------------------------------------------------------------------------

const KEY_PREFIX = 'ns:transit:';
const INDEX_KEY = `${KEY_PREFIX}index`;
const VERSION_PREFIX = `${KEY_PREFIX}q${TRANSIT_QUERY_VERSION}:`;
const MAX_STORED = 24;
const MAX_ENTRY = 1_200_000;
const KEEP_TAGS = ['colour', 'color', 'ref', 'name', 'name:en', 'network'];
const Q = 1e6;

let kv: KV | null | undefined;
const store = (): KV | null => (kv === undefined ? (kv = browserKV()) : kv);
/** Replaces the storage (tests); `undefined` goes back to the browser's. */
export const setTransitStore = (s: KV | null | undefined) => { kv = s; };

/** The routes of a cell as small whole numbers: the tags a drawing needs and every way as its id and the steps between its points, in millionths of a degree. */
export function packRoutes(routes: MetroRoute[]): unknown[] {
  return routes.map((r) => {
    const tags: Record<string, string> = {};
    for (const k of KEEP_TAGS) if (r.tags[k]) tags[k] = r.tags[k];
    return [r.id, tags, r.ways.map((w) => {
      const a: number[] = [w.ref];
      let px = 0, py = 0;
      for (const [lo, la] of w.pts) { const x = Math.round(lo * Q), y = Math.round(la * Q); a.push(x - px, y - py); px = x; py = y; }
      return a;
    })];
  });
}

/** The inverse of `packRoutes`; null when what was stored is not that (damaged or hand-edited storage). */
export function unpackRoutes(v: unknown): MetroRoute[] | null {
  if (!Array.isArray(v)) return null;
  const out: MetroRoute[] = [];
  for (const r of v) {
    if (!Array.isArray(r) || typeof r[0] !== 'number' || !r[1] || typeof r[1] !== 'object' || !Array.isArray(r[2])) return null;
    const ways: MetroRoute['ways'] = [];
    for (const a of r[2] as unknown[]) {
      if (!Array.isArray(a) || a.length < 5 || a.length % 2 === 0 || a.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return null;
      const pts: [number, number][] = [];
      let x = 0, y = 0;
      for (let i = 1; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; pts.push([x / Q, y / Q]); }
      ways.push({ ref: a[0], pts });
    }
    out.push({ id: r[0], tags: r[1] as Record<string, string>, ways });
  }
  return out;
}

const cellKey = (cell: string) => `${VERSION_PREFIX}${cell}`;
const readIndex = (s: KV): Record<string, number> => {
  try { const v = JSON.parse(s.get(INDEX_KEY) ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
};

/** The routes stored for a cell (`x/y` of zoom 10), when they are there, of this query version, and not older than a week. */
export function loadCell(cell: string, now = Date.now()): MetroRoute[] | null {
  const s = store();
  if (!s) return null;
  const k = cellKey(cell);
  const raw = s.get(k);
  if (!raw) return null;
  const drop = () => { s.remove(k); const idx = readIndex(s); delete idx[k]; s.set(INDEX_KEY, JSON.stringify(idx)); return null; };
  try {
    const e = JSON.parse(raw) as { t?: unknown; r?: unknown };
    if (typeof e.t !== 'number' || now - e.t >= TRANSIT_TTL || e.t > now + 3600_000) return drop();
    return unpackRoutes(e.r) ?? drop();
  } catch { return drop(); }
}

/** Stores the routes of a cell (an empty list too: a cell without a metro is not asked for again for a week). Never throws; the oldest cells make room. */
export function saveCell(cell: string, routes: MetroRoute[], now = Date.now()): boolean {
  const s = store();
  if (!s) return false;
  const text = JSON.stringify({ t: now, r: packRoutes(routes) });
  if (text.length > MAX_ENTRY) return false;
  const k = cellKey(cell);
  const idx = readIndex(s);
  // cells of an older query version are of no use any more
  for (const o of s.keys(KEY_PREFIX)) if (o !== INDEX_KEY && !o.startsWith(VERSION_PREFIX)) { s.remove(o); delete idx[o]; }
  const dropOldest = (n: number) => { for (const o of Object.keys(idx).sort((a, b) => idx[a] - idx[b]).slice(0, n)) { s.remove(o); delete idx[o]; } };
  let ok = s.set(k, text);
  if (!ok) { dropOldest(6); ok = s.set(k, text); }   // the storage is full: the oldest cells go, and it is tried once more
  if (!ok) { s.set(INDEX_KEY, JSON.stringify(idx)); return false; }
  idx[k] = now;
  if (Object.keys(idx).length > MAX_STORED) dropOldest(Object.keys(idx).length - MAX_STORED);
  s.set(INDEX_KEY, JSON.stringify(idx));
  return true;
}

const cells = new Map<string, TransitSeg[] | 'loading' | 'failed'>();
const stamp = new Map<string, number>();
const failedAt = new Map<string, number>();
const subs = new Set<() => void>();
export const onTransitLoad = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const MAX_CELLS = 120;

function cellBox(x: number, y: number): [number, number, number, number] {
  const n = 2 ** CELL_Z;
  const lat = (yy: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return [lat(y + 1), (x / n) * 360 - 180, lat(y), ((x + 1) / n) * 360 - 180];
}

/** At most this many cells are fetched from Overpass at once: a workspace of a hundred maps used to start hundreds of 70-second queries together, which the mirrors answer with errors. */
const NET_SLOTS = 3;
/** A cell nobody has looked at for this long (ms) is not fetched when its turn comes. */
const NET_STALE = 20000;
let netActive = 0;
const netWait: (() => void)[] = [];
const netTake = () => new Promise<void>((res) => { if (netActive < NET_SLOTS) { netActive++; res(); } else netWait.push(() => { netActive++; res(); }); });
const netFree = () => { netActive--; netWait.shift()?.(); };

/** Fills a cell: from what is stored when that is fresh, otherwise from Overpass (and then stored). */
async function fill(key: string, x: number, y: number): Promise<void> {
  const cached = await Promise.resolve().then(() => loadCell(key));
  if (cached) { cells.set(key, segmentsOf(cached)); return; }
  const [s, w, n, e] = cellBox(x, y);
  await netTake();
  try {
    if (Date.now() - (stamp.get(key) ?? 0) > NET_STALE) { cells.delete(key); return; } // nobody looks at it any more: asked for again when somebody does
    const r = await overpass(transitQuery(s, w, n, e), 70000, {}, { check: transitCheck, confirmEmpty: 2 });
    const routes = readRoutes(r.elements);
    cells.set(key, segmentsOf(routes));
    saveCell(key, routes);
  } catch { cells.set(key, 'failed'); failedAt.set(key, Date.now()); }
  finally { netFree(); }
}

function ask(key: string, x: number, y: number) {
  cells.set(key, 'loading');
  fill(key, x, y).finally(() => {
    if (cells.size > MAX_CELLS) for (const k of [...cells.keys()].sort((a, b) => (stamp.get(a) ?? 0) - (stamp.get(b) ?? 0)).slice(0, 30)) if (cells.get(k) !== 'loading') cells.delete(k);
    subs.forEach((f) => f());
  });
}

export interface TransitView { segs: TransitSeg[]; /** a cell under the view could not be had (every mirror failed, or none gave geometry) */ failed: boolean }

/**
 * The metro segments of a view: the cells under it are asked for (the nearest first, at most a dozen — and none at all when the view covers more of the map than lines could
 * be read on, see TRANSIT_MAX_VIEW_CELLS), the ones that are here are returned, and `failed` says whether a cell under the view could not be had. `w`, `h` are the size of
 * the picture, (ox, oy) its world pixel at zoom `z`. Nothing is asked while the online services are off.
 */
/** The z10 cells a view covers, nearest first, and whether the view is too wide for their lines to be read at all (see `TRANSIT_MAX_VIEW_CELLS`). */
function wantOf(z: number, ox: number, oy: number, w: number, h: number): { want: { key: string; x: number; y: number; d: number }[]; flood: boolean } | null {
  if (z < TRANSIT_MIN_Z || typeof fetch === 'undefined' || !onlineServices()) return null;
  const W = 256 * 2 ** z, n = 2 ** CELL_Z, size = W / n;
  const x0 = Math.floor(ox / size), x1 = Math.floor((ox + w) / size), y0 = Math.max(0, Math.floor(oy / size)), y1 = Math.min(n - 1, Math.floor((oy + h) / size));
  const want: { key: string; x: number; y: number; d: number }[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const wx = ((x % n) + n) % n;
    want.push({ key: `${wx}/${y}`, x: wx, y, d: Math.hypot((x + 0.5) * size - ox - w / 2, (y + 0.5) * size - oy - h / 2) });
  }
  want.sort((a, b) => a.d - b.d);
  return { want, flood: want.length > TRANSIT_MAX_VIEW_CELLS };
}

/** The first picture of a map must not race the transit cells for the pipe. Held, the cells are read from the store as before — a line that is cached still
 * arrives with the first picture — but none is asked for over the network. */
let held = false;
const holders = new Set<unknown>();
/** Several views may hold the cells back at once (a workspace of maps): they are asked for when the last of them lets go, not when the first does. */
export const setTransitHold = (v: boolean, owner: unknown = holders) => { if (v) holders.add(owner); else holders.delete(owner); held = holders.size > 0; };

export function transitView(z: number, ox: number, oy: number, w: number, h: number): TransitView {
  const wf = wantOf(z, ox, oy, w, h);
  if (!wf) return { segs: [], failed: false };
  const { want, flood } = wf;
  const out: TransitSeg[] = [];
  // a way that crosses the edge of a cell is in both cells: it is drawn once
  const seen = new Set<string>();
  let asked = 0, failed = false;
  for (const c of want) {
    stamp.set(c.key, Date.now());
    let hit = cells.get(c.key);
    if (hit === undefined) {
      // The store is read on the spot, not through the filling of a cell: a view that has been seen before brings its lines with the first picture of it, instead of a
      // turn of the labels later — which is what made them arrive late.
      const cached = loadCell(c.key);
      if (cached) { hit = segmentsOf(cached); cells.set(c.key, hit); }
    }
    if (Array.isArray(hit)) { for (const sg of hit) if (!seen.has(sg.id)) { seen.add(sg.id); out.push(sg); } continue; }
    if (hit === 'loading') continue;
    if (hit === 'failed') { failed = true; if (Date.now() - (failedAt.get(c.key) ?? 0) < 60000) continue; }
    if (!held && !flood && asked < 12) { ask(c.key, c.x, c.y); asked++; }
  }
  return { segs: out, failed };
}
/**
 * Starts the cells of a view being had the moment the view exists — instead of when the first picture of it has been laid out — so that the lines have the whole time the
 * map takes to draw themselves to arrive. Draws nothing; the next `transitView` finds what this began.
 */
export function transitWarm(z: number, ox: number, oy: number, w: number, h: number): void {
  if (held) return;
  const wf = wantOf(z, ox, oy, w, h);
  if (!wf || wf.flood) return;
  let asked = 0;
  for (const c of wf.want) {
    if (cells.has(c.key)) continue; // here, on its way, or failed — nothing to start
    stamp.set(c.key, Date.now());
    const cached = loadCell(c.key);
    if (cached) { cells.set(c.key, segmentsOf(cached)); continue; }
    if (asked >= 12) break;
    ask(c.key, c.x, c.y); asked++;
  }
}
/** The segments alone (see `transitView`). */
export const transitIn = (z: number, ox: number, oy: number, w: number, h: number): TransitSeg[] => transitView(z, ox, oy, w, h).segs;
/** Is a cell still on its way? */
export const transitBusy = () => [...cells.values()].some((v) => v === 'loading');
export const clearTransit = () => { cells.clear(); stamp.clear(); failedAt.clear(); };

/** How much of its full width a metro line has on the Map of a node. */
export const THIN_TRANSIT = 0.6;

/** Draws metro segments over a picture: a dark (or pale) edge, then the colour of the line. The width follows the zoom. */
export function drawTransit(g: CanvasRenderingContext2D, segs: TransitSeg[], f: { W: number; ox: number; oy: number; w: number; h: number; z: number }, light: boolean, thin = false): void {
  if (!segs.length) return;
  // `thin`: the Map on a node in the workspace — the lines are drawn lighter (about 60 %) so they do not drown the roads, buildings and names; the full-size window keeps the full weight
  const wd = (f.z >= 17 ? 6 : f.z >= 15 ? 4.6 : f.z >= 13 ? 3.4 : 2.6) * (thin ? THIN_TRANSIT : 1);
  const shifts = f.ox < 0 || f.ox + f.w > f.W ? [-f.W, 0, f.W] : [0];
  const lod = 0.5, pad = wd + 4;
  const byColor = new Map<string, Path2D>();
  for (const s of segs) {
    for (const shift of shifts) {
      const b = s.box;
      if (b[2] * f.W - f.ox + shift < -pad || b[0] * f.W - f.ox + shift > f.w + pad || b[3] * f.W - f.oy < -pad || b[1] * f.W - f.oy > f.h + pad) continue;
      let p = byColor.get(s.color);
      if (!p) { p = new Path2D(); byColor.set(s.color, p); }
      const xy = s.xy, n = xy.length;
      let lx = xy[0] * f.W - f.ox + shift, ly = xy[1] * f.W - f.oy;
      p.moveTo(lx, ly);
      for (let i = 2; i < n; i += 2) {
        const x = xy[i] * f.W - f.ox + shift, y = xy[i + 1] * f.W - f.oy;
        if (i < n - 2 && Math.abs(x - lx) + Math.abs(y - ly) < lod) continue;
        p.lineTo(x, y); lx = x; ly = y;
      }
    }
  }
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = light ? 'rgba(255,255,255,.85)' : 'rgba(0,0,0,.8)'; g.lineWidth = wd + (thin ? 1.2 : 2);
  for (const p of byColor.values()) g.stroke(p);
  g.lineWidth = wd;
  for (const [c, p] of byColor) { g.strokeStyle = c; g.stroke(p); }
  g.restore();
}
