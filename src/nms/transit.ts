// NMS — the metro lines. Every city that has a metro, a subway, an underground, an MRT, a U-Bahn or a light-rail line shows it on the Map in the colours of the lines themselves
// (the Taipei Metro, the Hong Kong MTR, the Singapore MRT, the London Underground, the Berlin U-Bahn, the Paris Metro, the New York City Subway, the Amsterdam Metro, …).
//
// OpenStreetMap holds every line as a route relation with the colour the operator gives it (`colour=#E3002C`). The vector tiles carry the track but not the colour, so the
// lines come from Overpass, one small cell of the map at a time (a cell is a tile of zoom 10), only for the part of the cell that is in it (`out geom(bbox)`), and are kept
// in memory. A cell is asked for once; the picture of the map draws what is there and is drawn again when more arrives. Both directions of a line are one line.
import { overpass, type OvElement } from './overpass';

export interface TransitSeg { color: string; ref: string; name: string; xy: Float64Array; box: [number, number, number, number] }
export const TRANSIT_MIN_Z = 11;
const CELL_Z = 10;
export const METRO_KINDS = 'subway|light_rail|monorail';

const merc = (lat: number) => { const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const NAMED = new Set(['red', 'blue', 'green', 'yellow', 'orange', 'purple', 'pink', 'brown', 'grey', 'gray', 'black', 'white', 'cyan', 'magenta', 'turquoise', 'violet', 'lime', 'gold', 'navy', 'teal', 'maroon', 'olive', 'silver', 'crimson', 'indigo', 'aqua', 'coral', 'salmon', 'khaki', 'beige', 'darkgreen', 'darkblue', 'lightblue', 'lightgreen', 'skyblue']);

/** The colour of a line as the canvas can use it. A line without a colour gets a steady one made from its reference, so that it still tells its neighbours apart. */
export function lineColor(t: Record<string, string>): string {
  const raw = (t.colour || t.color || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(raw) || /^#[0-9a-f]{3}$/i.test(raw)) return raw;
  if (/^[0-9a-f]{6}$/i.test(raw)) return `#${raw}`;
  if (NAMED.has(raw.toLowerCase())) return raw.toLowerCase();
  const seed = `${t.network ?? ''}|${t.ref ?? ''}|${t.name ?? ''}`;
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 70% 55%)`;
}

/** “Taipei Metro Bannan Line: Dingpu => Taipei Nangang Exhibition Center” → “Taipei Metro Bannan Line”. */
export const lineTitle = (name: string) => name.replace(/\s*[:：(（].*$/, '').replace(/\s*[=\-]+>.*$/, '').trim();

export interface MetroRoute { id: number; tags: Record<string, string>; ways: { ref: number; pts: [number, number][] }[] }

/** Reads the route relations of an Overpass answer. */
export function readRoutes(els: OvElement[]): MetroRoute[] {
  const out: MetroRoute[] = [];
  for (const e of els) {
    if (e.type !== 'relation' || !e.tags || !e.members) continue;
    const ways: MetroRoute['ways'] = [];
    for (const m of e.members) if (m.type === 'way' && m.geometry && m.geometry.length > 1) ways.push({ ref: m.ref, pts: m.geometry.map((p) => [p.lon, p.lat] as [number, number]) });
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
      out.push({ color, ref, name, xy, box: [x0, y0, x1, y1] });
    }
  }
  return out;
}

export const transitQuery = (s: number, w: number, n: number, e: number) => {
  const b = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;
  return `[out:json][timeout:50];rel["route"~"^(${METRO_KINDS})$"](${b});out tags geom(${b});`;
};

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

function ask(key: string, x: number, y: number) {
  cells.set(key, 'loading');
  const [s, w, n, e] = cellBox(x, y);
  overpass(transitQuery(s, w, n, e), 70000).then(
    (r) => { cells.set(key, segmentsOf(readRoutes(r.elements))); },
    () => { cells.set(key, 'failed'); failedAt.set(key, Date.now()); },
  ).finally(() => {
    if (cells.size > MAX_CELLS) for (const k of [...cells.keys()].sort((a, b) => (stamp.get(a) ?? 0) - (stamp.get(b) ?? 0)).slice(0, 30)) if (cells.get(k) !== 'loading') cells.delete(k);
    subs.forEach((f) => f());
  });
}

/**
 * The metro segments of a view: the cells under it are asked for (the nearest first, at most a dozen), the ones that are here are returned.
 * `w`, `h` are the size of the picture, (ox, oy) its world pixel at zoom `z`.
 */
export function transitIn(z: number, ox: number, oy: number, w: number, h: number): TransitSeg[] {
  if (z < TRANSIT_MIN_Z || typeof fetch === 'undefined') return [];
  const W = 256 * 2 ** z, n = 2 ** CELL_Z, size = W / n;
  const x0 = Math.floor(ox / size), x1 = Math.floor((ox + w) / size), y0 = Math.max(0, Math.floor(oy / size)), y1 = Math.min(n - 1, Math.floor((oy + h) / size));
  const want: { key: string; x: number; y: number; d: number }[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const wx = ((x % n) + n) % n;
    want.push({ key: `${wx}/${y}`, x: wx, y, d: Math.hypot((x + 0.5) * size - ox - w / 2, (y + 0.5) * size - oy - h / 2) });
  }
  want.sort((a, b) => a.d - b.d);
  const out: TransitSeg[] = [];
  let asked = 0;
  for (const c of want) {
    stamp.set(c.key, Date.now());
    const hit = cells.get(c.key);
    if (Array.isArray(hit)) { out.push(...hit); continue; }
    if (hit === 'loading') continue;
    if (hit === 'failed' && Date.now() - (failedAt.get(c.key) ?? 0) < 60000) continue;
    if (asked < 12) { ask(c.key, c.x, c.y); asked++; }
  }
  return out;
}
/** Is a cell still on its way? */
export const transitBusy = () => [...cells.values()].some((v) => v === 'loading');
export const clearTransit = () => { cells.clear(); stamp.clear(); failedAt.clear(); };

/** Draws metro segments over a picture: a dark (or pale) edge, then the colour of the line. The width follows the zoom. */
export function drawTransit(g: CanvasRenderingContext2D, segs: TransitSeg[], f: { W: number; ox: number; oy: number; w: number; h: number; z: number }, light: boolean): void {
  if (!segs.length) return;
  const wd = f.z >= 17 ? 6 : f.z >= 15 ? 4.6 : f.z >= 13 ? 3.4 : 2.6;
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
  g.strokeStyle = light ? 'rgba(255,255,255,.85)' : 'rgba(0,0,0,.8)'; g.lineWidth = wd + 2;
  for (const p of byColor.values()) g.stroke(p);
  g.lineWidth = wd;
  for (const [c, p] of byColor) { g.strokeStyle = c; g.stroke(p); }
  g.restore();
}
