// NMS — the map renderer. Draws one view of the world (centre, zoom) on a canvas, in the style of a mode, from NMS's own layers: the baked world base (which
// is there at once, before any data has arrived), the OpenStreetMap vector tiles (see tiles.ts: z 0–14, drawn bigger above that, so streets stay sharp at any
// zoom) and the raster layers of satellite and terrain. Every name is written in two lines: the name in the interface language (English by default) and,
// under it, the name in the place's own script (Xi'an / 西安, Riyadh / الرياض). The renderer draws; the Map node (PlaceViews.tsx) owns the view, the pin and the
// highlight of a road or an area, which it lays over this canvas in the accent colour.
import { clamp } from '../core/geo';
import type { Lang } from '../i18n';
import { worldBase, worldCities, worldCountries, worldFeatures, type Line as BaseLine } from './base';
import { fontStack, needFonts, onFontLoad } from './fonts';
import { fold } from './script';
import { localName, pickName, type Tags } from './names';
import { drawRaster, rasterCredit } from './raster';
import { onlineServices, onOnlineChange } from './online';
import { paletteFor, type Mode, type Palette } from './style';
import { dataZoom, getTile, peekTile, tileCells, tileState, type LineKind, type PolyKind, type VTile } from './tiles';

export interface MapOpts { mode: Mode; lang: Lang; labels: boolean; light: boolean; font: string; dpr: number }
export interface MapStatus { busy: boolean; failed: boolean; credit: string }
export interface View { lat: number; lon: number; z: number }
/** The world pixel (at the view's zoom) of the top-left corner of a picture w × h that is centred on the view. It is a whole pixel, so the picture is crisp and a map that is only
 *  moved (see PlaceViews.tsx) can be shifted by whole pixels without being drawn again. */
export function sceneOrigin(view: View, w: number, h: number): { W: number; ox: number; oy: number } {
  const W = 256 * 2 ** view.z;
  return { W, ox: Math.round(((view.lon + 180) / 360) * W - w / 2), oy: Math.round(merc(view.lat) * W - h / 2) };
}

const merc = (lat: number) => { const s = Math.sin((clamp(lat, -85.0511, 85.0511) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };

export interface Frame { W: number; ox: number; oy: number; w: number; h: number; z: number }
const px = (f: Frame, lon: number) => ((lon + 180) / 360) * f.W - f.ox;
const py = (f: Frame, lat: number) => merc(lat) * f.W - f.oy;

// ---- the baked base --------------------------------------------------------------------------------------------------------------------

const boxes = new WeakMap<ArrayLike<number>, [number, number, number, number]>();
function boxOf(r: ArrayLike<number>): [number, number, number, number] {
  let b = boxes.get(r);
  if (b) return b;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) { const x = r[i], y = r[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  b = [x0, y0, x1, y1];
  boxes.set(r, b);
  return b;
}
/** Is the lon/lat box of a ring in view (at the world offset `shift`)? Decided from its corners, without touching its points. */
function inView(f: Frame, r: ArrayLike<number>, shift: number): boolean {
  const b = boxOf(r);
  const xa = px(f, b[0]) + shift, xb = px(f, b[2]) + shift, ya = py(f, b[3]), yb = py(f, b[1]);
  return !(xb < -4 || xa > f.w + 4 || yb < -4 || ya > f.h + 4);
}

/** A path of the base layer. Points closer than half a pixel to the last one are left out: a world outline at zoom 2 does not need 100 000 points. */
function trace(g: CanvasRenderingContext2D, f: Frame, rings: ArrayLike<number>[], shift: number, close: boolean) {
  for (const r of rings) {
    if (!inView(f, r, shift)) continue;
    let lx = 0, ly = 0, pen = false;
    for (let i = 0; i < r.length; i += 2) {
      // lines of the baked layer that jump across the antimeridian are cut there
      if (!close && i > 0 && Math.abs(r[i] - r[i - 2]) > 180) pen = false;
      const x = px(f, r[i]) + shift, y = py(f, r[i + 1]);
      if (!pen) { g.moveTo(x, y); pen = true; lx = x; ly = y; continue; }
      if (Math.abs(x - lx) + Math.abs(y - ly) < 0.6 && i < r.length - 2) continue;
      g.lineTo(x, y); lx = x; ly = y;
    }
    if (close) g.closePath();
  }
}

function drawBase(g: CanvasRenderingContext2D, f: Frame, pal: Palette, mode: Mode, z: number, light: boolean) {
  const b = worldBase();
  const shifts = f.ox < 0 || f.ox + f.w > f.W ? [-f.W, 0, f.W] : [0];
  g.lineJoin = 'round';
  g.beginPath();
  for (const s of shifts) trace(g, f, b.land as BaseLine[], s, true);
  g.fillStyle = pal.land; g.fill();
  g.strokeStyle = pal.coast; g.lineWidth = 1; g.stroke();
  g.beginPath();
  for (const s of shifts) trace(g, f, b.lakes as BaseLine[], s, true);
  g.fillStyle = pal.water; g.fill();
  if (z < 9) {
    g.beginPath();
    for (const s of shifts) trace(g, f, b.rivers as BaseLine[], s, false);
    g.strokeStyle = mode === 'street' && !light ? '#2c3136' : pal.river; g.lineWidth = z < 4 ? 0.6 : 1; g.stroke();
  }
  if (z < 12 && mode !== 'satellite') {
    g.beginPath();
    for (const s of shifts) trace(g, f, b.borders as BaseLine[], s, false);
    g.strokeStyle = pal.boundary; g.lineWidth = 0.9; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]);
  }
}

// ---- the vector tiles ------------------------------------------------------------------------------------------------------------------

interface Placed { t: VTile; tx: number; ty: number; size: number; scale: number }
const NONE: Path2D[] = [];
const ROAD_ORDER: LineKind[] = ['path', 'service', 'street', 'tertiary', 'secondary', 'primary', 'motorway'];
const MIN_ROAD_Z: Record<string, number> = { motorway: 4.5, primary: 7.5, secondary: 10, tertiary: 11.5, street: 12.5, service: 14, path: 15 };
const POLY_ORDER: PolyKind[] = ['ice', 'landuse', 'farm', 'sand', 'wood', 'park', 'airport', 'apron', 'water'];

/** The tiles that cover the view, each from the cache; where one has not arrived, the nearest ancestor that has stands in for it. */
function cover(f: Frame, dz: number): { exact: Placed[]; under: Placed[]; waiting: boolean; failed: boolean; bare: boolean } {
  const n = 2 ** dz, size = f.W / n;
  const exact: Placed[] = [], under = new Map<string, Placed>();
  let waiting = false, failed = false, bare = false;
  const y0 = Math.max(0, Math.floor(f.oy / size)), y1 = Math.min(n - 1, Math.floor((f.oy + f.h) / size));
  const x0 = Math.floor(f.ox / size), x1 = Math.floor((f.ox + f.w) / size);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const wx = ((tx % n) + n) % n;
      const t = getTile(dz, wx, ty);
      if (t) { exact.push({ t, tx, ty, size, scale: size / t.extent }); continue; }
      waiting = onlineServices(); // with the online services off nothing is on its way: the baked base stands in
      if (tileState(dz, wx, ty) === 'failed') failed = true;
      let stood = false;
      for (let d = 1; d <= 6 && dz - d >= 0; d++) {
        const m = 2 ** d, p = peekTile(dz - d, Math.floor(wx / m), Math.floor(ty / m));
        if (!p) continue;
        stood = true;
        const ptx = Math.floor(tx / m), key = `${p.z}/${ptx}/${p.y}`;
        if (!under.has(key)) under.set(key, { t: p, tx: ptx, ty: p.y, size: size * m, scale: (size * m) / p.extent });
        break;
      }
      if (!stood) bare = true;
      // Google's pyramid: while the finest tiles travel, one coarse rung of the ladder is asked for as well — tiny files that give the view its streets
      // without waiting for the detail. Skipped when a stand-in already stands (nothing to gain) or when the map is local only.
      if (!stood && onlineServices() && dz >= 7) getTile(dz - 3, Math.floor(wx / 8), Math.floor(ty / 8));
    }
  }
  return { exact, under: [...under.values()].sort((a, b) => a.t.z - b.t.z), waiting, failed, bare };
}

/** Runs `fn` with the context set to the space of a tile (tile units), so that a layer is one fill or stroke of its cached path. */
function inTile(g: CanvasRenderingContext2D, f: Frame, p: Placed, fn: (scale: number) => void) {
  g.save();
  g.translate(p.tx * p.size - f.ox, p.ty * p.size - f.oy);
  g.scale(p.scale, p.scale);
  fn(p.scale);
  g.restore();
}

/** A rectangle of the picture, in CSS pixels. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

function drawTiles(g: CanvasRenderingContext2D, f: Frame, all: Placed[], pal: Palette, o: MapOpts, ground: boolean, box?: Rect) {
  const z = f.z, mode = o.mode;
  // only the tiles that touch the part being drawn
  const tiles = box ? all.filter((p) => { const x = p.tx * p.size - f.ox, y = p.ty * p.size - f.oy; return x < box.x1 && x + p.size > box.x0 && y < box.y1 && y + p.size > box.y0; }) : all;
  if (!tiles.length) return;
  // Only the cells of a tile that touch the part being drawn are filled or stroked (margin: half the width of the stroke, in pixels). A layer whose colour is not opaque is kept
  // whole, since strokes that are drawn one after the other would show where they cross.
  const view: Rect = box ?? { x0: 0, y0: 0, x1: f.w, y1: f.h };
  const solid = (c: string) => !/rgba|transparent/.test(c);
  const vis = (p: Placed, group: 'poly' | 'line' | 'border', kind: string, margin: number, grouped: boolean): Path2D[] => {
    const cells = tileCells(p.t, group, kind, grouped);
    if (!cells.length) return NONE;
    const ox = p.tx * p.size - f.ox, oy = p.ty * p.size - f.oy, s = p.scale, out: Path2D[] = [];
    for (const c of cells) if (ox + c.x1 * s + margin >= view.x0 && ox + c.x0 * s - margin <= view.x1 && oy + c.y1 * s + margin >= view.y0 && oy + c.y0 * s - margin <= view.y1) out.push(c.path);
    return out;
  };
  const wantRoads = mode === 'street' || mode === 'night' || (mode === 'satellite' && o.labels) || mode === 'terrain';
  if (ground) for (const p of tiles) { g.fillStyle = pal.land; g.fillRect(p.tx * p.size - f.ox - 0.5, p.ty * p.size - f.oy - 0.5, p.size + 1, p.size + 1); }
  // areas, from the ground up
  if (mode !== 'satellite') {
    for (const kind of POLY_ORDER) {
      const color = kind === 'ice' ? pal.landuse : pal[kind as 'water'];
      if (!color || color === 'transparent') continue;
      g.fillStyle = color;
      const ok = solid(color);
      for (const p of tiles) { const ps = vis(p, 'poly', kind, 2, ok); if (ps.length) inTile(g, f, p, () => { for (const q of ps) g.fill(q, 'evenodd'); }); }
    }
  }
  // waterways
  const wc = mode === 'satellite' ? 'rgba(120,180,255,.5)' : pal.river;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [k, wd, minZ] of [['stream', 0.7, 13], ['river', 1.8, 7]] as [string, number, number][]) {
    if (z < minZ) continue;
    g.strokeStyle = wc;
    for (const p of tiles) for (const v of [k, `${k}:t`]) {
      const ps = vis(p, 'line', v, 8, solid(wc) && !v.endsWith(':t'));
      if (ps.length) inTile(g, f, p, (s) => { g.lineWidth = (wd * clamp(2 ** ((z - 12) * 0.5), 0.6, 4)) / s; g.globalAlpha = v.endsWith(':t') ? 0.4 : 1; for (const q of ps) g.stroke(q); g.globalAlpha = 1; });
    }
  }
  // buildings
  if (mode !== 'terrain' && mode !== 'satellite' && z >= 14.5) {
    g.fillStyle = pal.building; g.strokeStyle = pal.buildingEdge;
    // The outline of a house is a hairline in nearly the tone of its fill. Stroking tens of thousands of them doubles the cost of a dense neighbourhood, and below street level it is
    // not seen: from zoom 17 on (a few hundred houses in view) the outline is drawn, before that the fill alone — the houses are the same, drawn a little lighter.
    const edge = z >= 17;
    const ok = solid(pal.building) && solid(pal.buildingEdge);
    for (const p of tiles) { const ps = vis(p, 'poly', 'building', 2, ok); if (ps.length) inTile(g, f, p, (s) => { g.lineWidth = 0.8 / s; for (const q of ps) { g.fill(q, 'evenodd'); if (edge) g.stroke(q); } }); }
  }
  // runways, rails
  if (wantRoads && z >= 11) {
    g.strokeStyle = pal.rail;
    for (const p of tiles) for (const k of ['rail', 'subway']) {
      const ps = vis(p, 'line', k, 6, solid(pal.rail));
      if (ps.length) inTile(g, f, p, (s) => { g.lineWidth = (z >= 14 ? 1.2 : 0.8) / s; g.setLineDash([5 / s, 3 / s]); for (const q of ps) g.stroke(q); g.setLineDash([]); });
    }
    // Airfield: taxiways and runways are not roads. They are drawn as wide as they are on the ground (a runway about 45 m, a taxiway about 20 m), so that an airport at street zoom
    // shows its runways as broad bars with the narrower taxiways between them, and at lower zoom as the thin lines they would be.
    const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (f.oy + f.h / 2)) / f.W)));
    const mpp = (40075016.686 * Math.cos(lat)) / f.W; // metres in one pixel
    const tw = Math.max(z >= 13 ? 1.3 : 0.8, 20 / mpp), rw = Math.max(z >= 13 ? 2.6 : 1.5, 45 / mpp);
    for (const [kind, width, color, edge] of [['taxiway', tw, pal.taxiway, 0], ['runway', rw, pal.runway, 1]] as [string, number, string, number][]) {
      for (const p of tiles) {
        const ps = vis(p, 'line', kind, width + 4, solid(color) && solid(pal.road.secondary.casing));
        if (!ps.length) continue;
        inTile(g, f, p, (s) => {
          g.lineCap = 'butt'; g.lineJoin = 'round';
          if (edge && width > 5) { g.strokeStyle = pal.road.secondary.casing; g.lineWidth = (width + 1.2) / s; for (const q of ps) g.stroke(q); }
          g.strokeStyle = color; g.lineWidth = width / s; for (const q of ps) g.stroke(q);
          // the centre line of a runway, when the runway is wide enough to show one
          if (edge && width > 9) { g.strokeStyle = pal.apron === 'transparent' ? 'rgba(0,0,0,.4)' : pal.land; g.lineWidth = 1 / s; g.setLineDash([14 / s, 12 / s]); for (const q of ps) g.stroke(q); g.setLineDash([]); }
          g.lineCap = 'round';
        });
      }
    }
  }
  // roads, small to big: the casing of a class first, then its fill; tunnels are drawn fainter, bridges on top
  if (wantRoads) {
    const scale = clamp(2 ** ((z - 14) * 0.62), 0.28, 7);
    for (const k of ROAD_ORDER) {
      if (z < MIN_ROAD_Z[k] || (mode === 'terrain' && (k === 'path' || k === 'service' || k === 'street'))) continue;
      const style = pal.road[k as keyof Palette['road']];
      const lw = Math.max(0.5, style.w * scale);
      for (const variant of ['t', '', 'b']) {
        const id = variant ? `${k}:${variant}` : k;
        const ok = variant !== 't' && solid(style.fill) && solid(style.casing || '#000');
        const paths = tiles.map((p) => [p, vis(p, 'line', id, lw + 4, ok)] as const).filter((e) => e[1].length);
        if (!paths.length) continue;
        g.globalAlpha = variant === 't' ? 0.45 : 1;
        if (style.casing && lw > 1.6) { g.strokeStyle = style.casing; for (const [p, ps] of paths) inTile(g, f, p, (s) => { g.lineWidth = (lw + 1.4) / s; for (const q of ps) g.stroke(q); }); }
        g.strokeStyle = style.fill;
        for (const [p, ps] of paths) inTile(g, f, p, (s) => { g.lineWidth = lw / s; for (const q of ps) g.stroke(q); });
        g.globalAlpha = 1;
      }
    }
  }
  // borders (below the labels, above the roads)
  if (mode !== 'satellite' && z < 12) {
    g.strokeStyle = pal.boundary; g.setLineDash([4, 3]);
    for (const [kind, width] of [['region', 0.6], ['country', 1]] as [string, number][]) {
      for (const p of tiles) { const ps = vis(p, 'border', kind, 6, solid(pal.boundary)); if (ps.length) inTile(g, f, p, (s) => { g.lineWidth = width / s; g.setLineDash([4 / s, 3 / s]); for (const q of ps) g.stroke(q); }); }
    }
    g.setLineDash([]);
  }
}

// ---- names ----------------------------------------------------------------------------------------------------------------------------

export interface Cand { text: string; sub: string; x: number; y: number; size: number; prio: number; color: string; angle?: number; upper?: boolean }

/** The two lines of a name: in the interface language, and in the place's own script (or, for a Chinese interface, in English) when that is different. */
const nameCache = new WeakMap<Tags, Map<string, { text: string; sub: string }>>();
export function nameLines(t: Tags, lang: Lang): { text: string; sub: string } {
  // the names of a feature do not change while it is on the map, and they are asked for again at every picture: they are worked out once per language
  let per = nameCache.get(t);
  if (!per) { per = new Map(); nameCache.set(t, per); }
  let r = per.get(lang);
  if (!r) { r = nameLinesOf(t, lang); per.set(lang, r); }
  return r;
}
function nameLinesOf(t: Tags, lang: Lang): { text: string; sub: string } {
  const text = pickName(t, lang);
  if (!text) return { text: '', sub: '' };
  let sub = localName(t, text);
  if (!sub && lang !== 'en') { const en = t['name:en'] || t['name:latin']; if (en && fold(en) !== fold(text)) sub = en; }
  return { text, sub };
}
/** The two lines of a country or a baked name. */
export function twoLines(shown: string, local: string | undefined, english: string, lang: Lang): { text: string; sub: string } {
  let sub = local && fold(local) !== fold(shown) ? local : '';
  if (!sub && lang !== 'en' && english && fold(english) !== fold(shown)) sub = english;
  return { text: shown, sub };
}

const lineBoxes = new WeakMap<number[], [number, number, number, number]>();
function lineBox(a: number[]): [number, number, number, number] {
  let b = lineBoxes.get(a);
  if (b) return b;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < a.length; i += 2) { if (a[i] < x0) x0 = a[i]; if (a[i] > x1) x1 = a[i]; if (a[i + 1] < y0) y0 = a[i + 1]; if (a[i + 1] > y1) y1 = a[i + 1]; }
  b = [x0, y0, x1, y1];
  lineBoxes.set(a, b);
  return b;
}

const PT_STYLE: Record<string, { size: number; prio: number; minZ: number; upper?: boolean }> = {
  continent: { size: 13, prio: 96, minZ: 0 },
  state: { size: 11, prio: 66, minZ: 4 },
  city: { size: 15, prio: 100, minZ: 3 },
  town: { size: 13, prio: 80, minZ: 7 },
  village: { size: 11.5, prio: 60, minZ: 10 },
  suburb: { size: 11, prio: 50, minZ: 11.5 },
  island: { size: 11, prio: 45, minZ: 5 },
  station: { size: 10.5, prio: 42, minZ: 14.5 },
  poi: { size: 10.5, prio: 30, minZ: 15 },
  peak: { size: 10.5, prio: 33, minZ: 10 },
  airport: { size: 10.5, prio: 35, minZ: 9 },
  ocean: { size: 13, prio: 40, minZ: 0, upper: true },
  water: { size: 11, prio: 28, minZ: 8 },
  park: { size: 11, prio: 18, minZ: 14.5 },
};
const LINE_LABEL_Z: Record<string, number> = { motorway: 10.5, primary: 12, secondary: 13, tertiary: 14, street: 14.5, service: 16.5, path: 16.5, river: 9 };

function addNames(cand: Cand[], tiles: Placed[], f: Frame, pal: Palette, o: MapOpts, seenPts: Set<string>) {
  const z = f.z, w = f.w, h = f.h;
  const waterColor = o.mode === 'night' ? '#6fb4dd' : o.mode === 'street' && !o.light ? '#7f8a93' : pal.dim;
  const sorted = tiles.slice().sort((a, b) => b.t.z - a.t.z); // the most detailed tile speaks first
  for (const p of sorted) {
    for (const pt of p.t.pts) {
      if (pt.k === 'country') continue; // countries are labelled from the baked list, at the middle of the country
      const st = PT_STYLE[pt.k];
      if (!st || z < st.minZ) continue;
      if (pt.k === 'continent' && z >= 3) continue;
      if (pt.k === 'city' && z < 7 && pt.rank > Math.max(1, z - 1.5)) continue;
      const x = p.tx * p.size - f.ox + pt.x * p.scale, y = p.ty * p.size - f.oy + pt.y * p.scale;
      if (x < -60 || x > w + 60 || y < -20 || y > h + 20) continue;
      if (pt.k === 'park' && Number(pt.iso) * p.scale < 70) continue;
      const nm = nameLines(pt.t, o.lang);
      if (!nm.text) continue;
      const key = `${pt.k}|${fold(nm.text)}`;
      if (seenPts.has(key)) continue;
      seenPts.add(key);
      const color = pt.k === 'ocean' || pt.k === 'water' ? waterColor : pt.k === 'poi' || pt.k === 'station' || pt.k === 'peak' || pt.k === 'airport' || pt.k === 'park' || pt.k === 'state' || pt.k === 'island' || pt.k === 'continent' ? pal.dim : pal.placeLabel;
      const lift = pt.k === 'city' || pt.k === 'town' ? 1 : 0;
      cand.push({ text: nm.text, sub: nm.sub, x, y: y - lift * 7, size: st.size, prio: st.prio + (9 - Math.min(9, pt.rank)) * 0.1, color, upper: st.upper && o.lang === 'en' ? true : pt.k === 'continent' && o.lang === 'en' });
    }
    // the names of roads and rivers, laid along the line
    {
      const placedAt = new Map<string, [number, number][]>();
      for (const l of p.t.names) {
        const minZ = LINE_LABEL_Z[l.k];
        if (minZ === undefined || z < minZ || (o.mode === 'terrain' && l.k !== 'river')) continue;
        // a line that lies wholly outside the picture can carry no name in it
        const bb = lineBox(l.p), lx0 = p.tx * p.size - f.ox, ly0 = p.ty * p.size - f.oy;
        if (lx0 + bb[2] * p.scale < 0 || lx0 + bb[0] * p.scale > w || ly0 + bb[3] * p.scale < 0 || ly0 + bb[1] * p.scale > h) continue;
        const nm = l.t.name || l.t['name:en'] ? nameLines(l.t, o.lang) : { text: l.ref ?? '', sub: '' };
        if (!nm.text) continue;
        // the stretch of the line that is in view, from its middle
        const pts: number[] = [];
        for (let i = 0; i < l.p.length; i += 2) pts.push(p.tx * p.size - f.ox + l.p[i] * p.scale, p.ty * p.size - f.oy + l.p[i + 1] * p.scale);
        let len = 0;
        const seg: number[] = [];
        for (let i = 0; i + 3 < pts.length; i += 2) { const d = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]); seg.push(d); len += d; }
        if (len < 60) continue;
        const at = (dist: number): [number, number] => {
          let acc = 0;
          for (let i = 0; i < seg.length; i++) {
            if (acc + seg[i] >= dist || i === seg.length - 1) { const u = seg[i] ? Math.min(1, Math.max(0, (dist - acc) / seg[i])) : 0; return [pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * u, pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * u]; }
            acc += seg[i];
          }
          return [pts[0], pts[1]];
        };
        // the part of the line that is on screen: take the midpoint of its visible run
        let bestMid = len / 2, bestRun = 0, runStart = -1;
        const step = Math.max(8, len / 40);
        for (let d = 0; d <= len; d += step) {
          const [x, y] = at(d);
          const vis = x > 12 && x < w - 12 && y > 8 && y < h - 8;
          if (vis && runStart < 0) runStart = d;
          if ((!vis || d + step > len) && runStart >= 0) { const end = vis ? d : d - step; if (end - runStart > bestRun) { bestRun = end - runStart; bestMid = (runStart + end) / 2; } runStart = -1; }
        }
        if (bestRun < 50) continue;
        const half = Math.min(30, bestRun / 2);
        const [mx, my] = at(bestMid), [ax, ay] = at(bestMid - half), [bx, by] = at(bestMid + half);
        let ang = Math.atan2(by - ay, bx - ax);
        if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
        const key = `${l.k}|${fold(nm.text)}`;
        const near = placedAt.get(key) ?? [];
        if (near.some(([qx, qy]) => Math.hypot(qx - mx, qy - my) < 230)) continue;
        const list = placedAt.get(key) ?? [];
        list.push([mx, my]); placedAt.set(key, list);
        const size = l.k === 'motorway' || l.k === 'primary' ? 11.5 : 10.5;
        cand.push({ text: nm.text, sub: nm.sub, x: mx, y: my, size, prio: l.k === 'river' ? 26 : 22 + ROAD_ORDER.indexOf(l.k), color: l.k === 'river' ? '#6fa6c8' : pal.label, angle: ang, upper: false });
      }
    }
  }
}

/** The country names, at the middle of each country (never at its capital), in English and in the country's own script. */
function addCountries(cand: Cand[], f: Frame, pal: Palette, o: MapOpts) {
  const z = f.z;
  if (z >= 7.5) return;
  const maxRank = z < 2.5 ? 2 : z < 3.5 ? 3 : z < 4.5 ? 4 : z < 5.5 ? 5 : 9;
  for (const c of worldCountries()) {
    if ((c.rank ?? 5) > maxRank) continue;
    const x = px(f, c.lon), y = py(f, c.lat);
    if (x < -50 || x > f.w + 50 || y < -20 || y > f.h + 20) continue;
    const shown = o.lang === 'zh-Hans' ? c.hans : o.lang === 'zh-Hant' ? c.hant : c.name;
    const nm = twoLines(shown, c.local, c.name, o.lang);
    cand.push({ text: nm.text, sub: nm.sub, x, y, size: z < 3 ? 10 : 12, prio: (z < 6.5 ? 105 : 90) - (c.rank ?? 5) * 0.5, color: pal.dim, upper: o.lang === 'en' });
  }
}

export interface GeoStatus extends MapStatus { }

/**
 * The ground of a view: the baked base, the imagery and the vector tiles, without any name. With `regions` only those rectangles (CSS pixels) of a picture that is
 * already there are drawn again: that is how a map that is dragged gets its new edge, and how a tile that has just arrived gets its place, without the whole picture
 * being drawn again. A canvas of another size is always drawn whole.
 */
export function renderGeometry(cv: HTMLCanvasElement, w: number, h: number, view: View, o: MapOpts, regions: Rect[] | null = null): GeoStatus {
  const dpr = o.dpr;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); regions = null; }
  const g = cv.getContext('2d', { alpha: false });
  if (!g) return { busy: false, failed: true, credit: '' };
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pal = paletteFor(o.mode, o.light);
  const z = view.z;
  const { W, ox, oy } = sceneOrigin(view, w, h);
  const f: Frame = { W, ox, oy, w, h, z };
  const rmode = o.mode === 'satellite' || o.mode === 'terrain' ? o.mode : null;
  const raster = rmode !== null;
  // the tiles that cover the view (every one of them is asked for, the ones beyond the edge too, so that a drag finds them there)
  const cov = cover(f, dataZoom(z));
  let busy = cov.waiting;
  let box: Rect | undefined;
  g.save();
  if (regions) {
    if (!regions.length) { g.restore(); return { busy, failed: cov.failed && !cov.exact.length, credit: rmode ? rasterCredit(rmode) : '' }; }
    box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    g.beginPath();
    for (const r of regions) { g.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); box.x0 = Math.min(box.x0, r.x0); box.y0 = Math.min(box.y0, r.y0); box.x1 = Math.max(box.x1, r.x1); box.y1 = Math.max(box.y1, r.y1); }
    g.clip();
  }
  g.fillStyle = raster ? pal.bg : pal.water;
  g.fillRect(0, 0, w, h);
  // the baked base is drawn at once, and stays wherever no tile (nor one of its ancestors) has arrived, or when the data cannot be reached
  if (cov.bare || raster || !cov.exact.length) drawBase(g, f, pal, o.mode, z, o.light);
  if (rmode) busy = drawRaster(g, rmode, f.ox, f.oy, w, h, z) || busy;
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (cov.under.length) drawTiles(g, f, cov.under, pal, o, !raster, box);
  if (cov.exact.length) drawTiles(g, f, cov.exact, pal, o, !raster, box);
  g.restore();
  return { busy, failed: cov.failed && !cov.exact.length, credit: rmode ? rasterCredit(rmode) : '' };
}


/**
 * One square chunk of the ground: `cs` × `cs` CSS pixels whose top-left corner is the world pixel (ox, oy) at zoom `z`, drawn whole on a canvas of its own. The map is a grid of
 * these (see ui/mapScene.ts): a drag only moves the grid, and what comes into view is drawn chunk by chunk, so no frame ever draws, copies or uploads more than a few small
 * bitmaps. `exact` says that every tile the chunk needs was there (a chunk that is not is drawn again when the tile arrives).
 */
export function renderChunk(cv: HTMLCanvasElement, cs: number, z: number, ox: number, oy: number, o: MapOpts): GeoStatus & { exact: boolean } {
  const D = Math.max(1, Math.round(cs * o.dpr));
  if (cv.width !== D || cv.height !== D) { cv.width = D; cv.height = D; }
  const g = cv.getContext('2d', { alpha: false });
  if (!g) return { busy: false, failed: true, credit: '', exact: false };
  const k = D / cs;
  g.setTransform(k, 0, 0, k, 0, 0);
  const pal = paletteFor(o.mode, o.light);
  const f: Frame = { W: 256 * 2 ** z, ox, oy, w: cs, h: cs, z };
  const rmode = o.mode === 'satellite' || o.mode === 'terrain' ? o.mode : null;
  const raster = rmode !== null;
  const cov = cover(f, dataZoom(z));
  let busy = cov.waiting;
  g.save();
  g.fillStyle = raster ? pal.bg : pal.water;
  g.fillRect(0, 0, cs, cs);
  if (cov.bare || raster || !cov.exact.length) drawBase(g, f, pal, o.mode, z, o.light);
  if (rmode) busy = drawRaster(g, rmode, f.ox, f.oy, cs, cs, z) || busy;
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (cov.under.length) drawTiles(g, f, cov.under, pal, o, !raster);
  if (cov.exact.length) drawTiles(g, f, cov.exact, pal, o, !raster);
  g.restore();
  return { busy, failed: cov.failed && !cov.exact.length, credit: rmode ? rasterCredit(rmode) : '', exact: !cov.waiting && !cov.bare };
}

/** A name that has found its place (see `layoutLabels`). */
export interface PlacedLabel { c: Cand; main: string; stack: string; wt: number; r: [number, number, number, number] }
export interface LabelLayout { items: PlacedLabel[]; dots: [number, number][]; pal: Palette }

let measureCtx: CanvasRenderingContext2D | null = null;
const measurer = () => (measureCtx ??= document.createElement('canvas').getContext('2d')!);

/** Decides which names a picture shows and where (the part of the work that depends on the whole view), without drawing any of them. */
export function* layoutLabelsSteps(f: Frame, o: MapOpts): Generator<void, LabelLayout, void> {
  const { w, h, z } = f;
  const pal = paletteFor(o.mode, o.light);
  const cov = cover(f, dataZoom(z));
  const cand: Cand[] = [];
  const dots: [number, number][] = [];
  addCountries(cand, f, pal, o);
  // one tile at a time, the most detailed first (it speaks first), so that the work can be cut between frames
  const seen = new Set<string>();
  for (const p of [...cov.under, ...cov.exact].sort((a, b) => b.t.z - a.t.z)) { addNames(cand, [p], f, pal, o, seen); yield; }
  const bare = cov.waiting || !cov.exact.length;
  if (bare) {
    const minPop = z < 3 ? 5e6 : z < 4 ? 2e6 : z < 5 ? 8e5 : z < 6 ? 4e5 : z < 7 ? 2e5 : z < 8 ? 1e5 : z < 10 ? 4e4 : 1e4;
    let n = 0;
    const have = new Set(cand.map((c) => fold(c.text)));
    for (const c of worldCities()) {
      if (c.pop < minPop) break;
      const x = px(f, c.lon), y = py(f, c.lat);
      if (x < 0 || x > w || y < 0 || y > h || n > 60) continue;
      const shown = o.lang === 'zh-Hans' ? c.hans : o.lang === 'zh-Hant' ? c.hant : c.name;
      if (have.has(fold(shown))) continue;
      n++;
      cand.push({ text: shown, sub: '', x, y: y - 6, size: 11.5, prio: 70 + Math.log10(c.pop), color: pal.placeLabel });
      dots.push([x, y]);
    }
  }
  if (z < 8) for (const ft of worldFeatures()) {
    const sea = ft.kind === 'o' || ft.kind === 's' || ft.kind === 'g';
    if (ft.kind === 'v' || (sea && !bare) || (z >= 6 && sea)) continue;
    const x = px(f, ft.lon), y = py(f, ft.lat);
    if (x < 0 || x > w || y < 0 || y > h) continue;
    cand.push({ text: o.lang === 'zh-Hans' ? ft.hans : o.lang === 'zh-Hant' ? ft.hant : ft.en, sub: '', x, y, size: ft.kind === 'o' ? 13 : 11, prio: 40, color: sea ? (o.mode === 'night' ? '#6fb4dd' : '#7f9db3') : pal.dim, upper: ft.kind === 'o' });
  }
  yield;
  const items = yield* placeLabelsSteps(measurer(), cand, w, h);
  return { items, dots, pal };
}

/** Paints names that were laid out, translated by (-dx, -dy): a chunk of the names canvas shows the part of the layout that lies under it. */
export function paintLabelItems(g: CanvasRenderingContext2D, items: PlacedLabel[], dots: [number, number][], pal: Palette, dx: number, dy: number) {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.fillStyle = pal.placeLabel;
  for (const [x, y] of dots) { g.beginPath(); g.arc(x - dx, y - dy, 2, 0, Math.PI * 2); g.fill(); }
  for (const it of items) {
    const c = it.c;
    g.save();
    g.translate(c.x - dx, c.y - dy);
    if (c.angle) g.rotate(c.angle);
    g.strokeStyle = pal.halo; g.lineWidth = 3; g.fillStyle = c.color;
    g.font = `${it.wt} ${c.size}px ${it.stack}`;
    const yy = c.sub ? -c.size * 0.55 : 0;
    g.strokeText(it.main, 0, yy); g.fillText(it.main, 0, yy);
    if (c.sub) { g.font = `400 ${c.size - 1.5}px ${it.stack}`; g.globalAlpha = 0.85; g.strokeText(c.sub, 0, c.size * 0.65); g.fillText(c.sub, 0, c.size * 0.65); }
    g.restore();
  }
}

/** The names of a view, drawn on their own transparent canvas (or, with `clear` off, over the ground on the same one). */
export function renderLabels(cv: HTMLCanvasElement, w: number, h: number, view: View, o: MapOpts, clear = true, under?: (g: CanvasRenderingContext2D, f: { W: number; ox: number; oy: number; w: number; h: number; z: number }) => void): void {
  const dpr = o.dpr;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (clear) g.clearRect(0, 0, w, h);
  const z = view.z;
  const { W, ox, oy } = sceneOrigin(view, w, h);
  const f: Frame = { W, ox, oy, w, h, z };
  if (under) under(g, f); // what lies between the ground and the names: the metro lines
  if (!o.labels) return;
  const pal = paletteFor(o.mode, o.light);
  const cov = cover(f, dataZoom(z));
  g.lineCap = 'round'; g.lineJoin = 'round';
  const cand: Cand[] = [];
  addCountries(cand, f, pal, o);
  addNames(cand, [...cov.under, ...cov.exact], f, pal, o, new Set());
  // the baked cities and natural features: wherever the tiles have not given theirs yet
  const bare = cov.waiting || !cov.exact.length;
  if (bare) {
    const minPop = z < 3 ? 5e6 : z < 4 ? 2e6 : z < 5 ? 8e5 : z < 6 ? 4e5 : z < 7 ? 2e5 : z < 8 ? 1e5 : z < 10 ? 4e4 : 1e4;
    let n = 0;
    const have = new Set(cand.map((c) => fold(c.text)));
    for (const c of worldCities()) {
      if (c.pop < minPop) break;
      const x = px(f, c.lon), y = py(f, c.lat);
      if (x < 0 || x > w || y < 0 || y > h || n > 60) continue;
      const shown = o.lang === 'zh-Hans' ? c.hans : o.lang === 'zh-Hant' ? c.hant : c.name;
      if (have.has(fold(shown))) continue;
      n++;
      cand.push({ text: shown, sub: '', x, y: y - 6, size: 11.5, prio: 70 + Math.log10(c.pop), color: pal.placeLabel });
      g.fillStyle = pal.placeLabel; g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
    }
  }
  if (z < 8) for (const ft of worldFeatures()) {
    const sea = ft.kind === 'o' || ft.kind === 's' || ft.kind === 'g';
    if (ft.kind === 'v' || (sea && !bare) || (z >= 6 && sea)) continue;
    const x = px(f, ft.lon), y = py(f, ft.lat);
    if (x < 0 || x > w || y < 0 || y > h) continue;
    cand.push({ text: o.lang === 'zh-Hans' ? ft.hans : o.lang === 'zh-Hant' ? ft.hant : ft.en, sub: '', x, y, size: ft.kind === 'o' ? 13 : 11, prio: 40, color: sea ? (o.mode === 'night' ? '#6fb4dd' : '#7f9db3') : pal.dim, upper: ft.kind === 'o' });
  }
  drawLabels(g, cand, w, h, o, pal);
}

/** The whole picture on one canvas: ground and names. */
export function renderMap(cv: HTMLCanvasElement, w: number, h: number, view: View, o: MapOpts): MapStatus {
  const st = renderGeometry(cv, w, h, view, o, null);
  if (!st.failed || o.labels) renderLabels(cv, w, h, view, o, false);
  return st;
}

const stacks = new Map<string, { stack: string; done: boolean }>();
// switched on again: the faces the labels could not ask for are asked for now
onOnlineChange(() => { stacks.clear(); });
/** The font list of a text, worked out once (it only depends on the scripts in the text); the faces it needs are asked for until they are here. */
function stackFor(text: string): string {
  let e = stacks.get(text);
  if (!e) { if (stacks.size > 4000) stacks.clear(); e = { stack: fontStack(text), done: false }; stacks.set(text, e); }
  if (!e.done) e.done = !needFonts(text);
  return e.stack;
}
const widths = new Map<string, number>();
// a face that has just arrived changes the width of every text written in it
onFontLoad(() => { widths.clear(); });
/** The width of a text in a font: measured once, since the same names are laid out again at every picture. */
function textWidth(g: CanvasRenderingContext2D, font: string, text: string): number {
  const key = `${font}|${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    if (widths.size > 6000) widths.clear();
    g.font = font; w = Math.max(g.measureText(text).width, 0); widths.set(key, w);
  }
  return w;
}

/** The collision pass of the names: which candidates are shown, in priority order, with the room each takes. */
export function placeLabels(g: CanvasRenderingContext2D, cand: Cand[], w: number, h: number): PlacedLabel[] {
  const it = placeLabelsSteps(g, cand, w, h);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}
/** `placeLabels`, giving the turn back every few dozen candidates. */
function* placeLabelsSteps(g: CanvasRenderingContext2D, cand: Cand[], w: number, h: number): Generator<void, PlacedLabel[], void> {
  cand.sort((a, b) => b.prio - a.prio);
  const placed: [number, number, number, number][] = [];
  const out: PlacedLabel[] = [];
  const limit = Math.min(cand.length, 420);
  for (let n = 0; n < limit; n++) {
    if (n % 24 === 23) yield;
    const c = cand[n];
    if (out.length > 140) break;
    const main = c.upper ? c.text.toUpperCase() : c.text;
    // the typeface follows the script of the text: Instrument Sans for Latin, a Noto face for any other script
    const stack = stackFor(main + c.sub);
    const wt = c.prio >= 70 ? 600 : 500;
    const tw = textWidth(g, `${wt} ${c.size}px ${stack}`, main);
    const sw = c.sub ? textWidth(g, `400 ${c.size - 1.5}px ${stack}`, c.sub) : 0;
    const bw = Math.max(tw, sw) + 6, bh = c.size * (c.sub ? 2.5 : 1.35);
    const rot = c.angle ? Math.abs(Math.sin(c.angle)) : 0;
    const ew = bw * (1 - rot) + bh * rot, eh = bh * (1 - rot) + bw * rot;
    const r: [number, number, number, number] = [c.x - ew / 2, c.y - eh / 2, c.x + ew / 2, c.y + eh / 2];
    if (r[2] < 0 || r[0] > w || r[3] < 0 || r[1] > h) continue;
    let hit = false;
    for (const p of placed) if (r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1]) { hit = true; break; }
    if (hit) continue;
    placed.push(r);
    out.push({ c, main, stack, wt, r });
  }
  return out;
}

export function drawLabels(g: CanvasRenderingContext2D, cand: Cand[], w: number, h: number, _o: Pick<MapOpts, 'mode' | 'lang' | 'labels' | 'light' | 'font' | 'dpr'>, pal: Palette) {
  paintLabelItems(g, placeLabels(g, cand, w, h), [], pal, 0, 0);
}
