// NMS — the map renderer. Draws one view of the world (centre, zoom) on a canvas, in the style of a mode, from NMS's own layers: the baked world
// base, the vector tiles of OpenStreetMap data, and the raster layers of satellite and terrain. Names are written in the interface language, with
// the name in the place's own language under it where that differs. The renderer draws; the Map node (PlaceViews.tsx) owns the view, the pin and
// the highlight of a road or an area, which it lays over this canvas in the accent colour.
import { clamp } from '../core/geo';
import type { Lang } from '../i18n';
import { worldBase, worldCities, worldCountries, worldFeatures, type Line as BaseLine } from './base';
import { localName, pickName, type Tags } from './names';
import { drawRaster, rasterCredit } from './raster';
import { paletteFor, type Mode, type Palette } from './style';
import { getTile, levelFor, peekTile, type Level, type NmsTile, type LineKind } from './tiles';

export interface MapOpts { mode: Mode; lang: Lang; labels: boolean; light: boolean; font: string; dpr: number }
export interface MapStatus { busy: boolean; failed: boolean; credit: string }
export interface View { lat: number; lon: number; z: number }

const merc = (lat: number) => { const s = Math.sin((clamp(lat, -85.0511, 85.0511) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };

interface Frame { W: number; ox: number; oy: number; w: number; h: number; z: number }
const px = (f: Frame, lon: number) => ((lon + 180) / 360) * f.W - f.ox;
const py = (f: Frame, lat: number) => merc(lat) * f.W - f.oy;

/** The world ring list as a path (lon/lat flat arrays), drawn at the world offset `shift` pixels. */
function tracePoly(g: CanvasRenderingContext2D, f: Frame, rings: ArrayLike<number>[], shift: number) {
  for (const r of rings) {
    // cull rings that are entirely outside of the view
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < r.length; i += 2) { const x = px(f, r[i]) + shift, y = py(f, r[i + 1]); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || x0 > f.w || y1 < 0 || y0 > f.h) continue;
    for (let i = 0; i < r.length; i += 2) { const x = px(f, r[i]) + shift, y = py(f, r[i + 1]); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }
    g.closePath();
  }
}
function traceLines(g: CanvasRenderingContext2D, f: Frame, lines: ArrayLike<number>[], shift: number) {
  for (const r of lines) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < r.length; i += 2) { const x = px(f, r[i]) + shift, y = py(f, r[i + 1]); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || x0 > f.w || y1 < 0 || y0 > f.h) continue;
    let pen = false;
    for (let i = 0; i < r.length; i += 2) {
      // lines of the baked layer that jump across the antimeridian are cut there
      if (i > 0 && Math.abs(r[i] - r[i - 2]) > 180) { pen = false; }
      const x = px(f, r[i]) + shift, y = py(f, r[i + 1]);
      if (!pen) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
    }
  }
}

function drawBase(g: CanvasRenderingContext2D, f: Frame, pal: Palette, mode: Mode, z: number, light: boolean) {
  const b = worldBase();
  const shifts = f.ox < 0 || f.ox + f.w > f.W ? [-f.W, 0, f.W] : [0];
  g.lineJoin = 'round';
  // land
  g.beginPath();
  for (const s of shifts) tracePoly(g, f, b.land as BaseLine[], s);
  g.fillStyle = pal.land; g.fill();
  g.strokeStyle = pal.coast; g.lineWidth = 1; g.stroke();
  // lakes
  g.beginPath();
  for (const s of shifts) tracePoly(g, f, b.lakes as BaseLine[], s);
  g.fillStyle = pal.water; g.fill();
  if (z < 9) {
    g.beginPath();
    for (const s of shifts) traceLines(g, f, b.rivers as BaseLine[], s);
    g.strokeStyle = mode === 'street' && !light ? '#2c3136' : pal.river; g.lineWidth = z < 4 ? 0.6 : 1; g.stroke();
  }
  if (z < 12 && mode !== 'satellite') {
    g.beginPath();
    for (const s of shifts) traceLines(g, f, b.borders as BaseLine[], s);
    g.strokeStyle = pal.boundary; g.lineWidth = 0.9; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]);
  }
}

export interface Cand { text: string; sub: string; x: number; y: number; size: number; prio: number; color: string; angle?: number; upper?: boolean }

const ROAD_ORDER: LineKind[] = ['path', 'service', 'street', 'tertiary', 'secondary', 'primary', 'motorway'];

/** The tiles that cover the view at a level, each from the cache (or the next best level that is already there). */
function coveringTiles(level: Level, dz: number, f: Frame, view: View): { tiles: NmsTile[]; waiting: boolean; failed: boolean } {
  const n = 2 ** dz, size = (f.W / n);
  const out: NmsTile[] = [];
  let waiting = false, failed = false;
  for (let ty = Math.max(0, Math.floor(f.oy / size)); ty <= Math.min(n - 1, Math.floor((f.oy + f.h) / size)); ty++) {
    for (let tx = Math.floor(f.ox / size); tx <= Math.floor((f.ox + f.w) / size); tx++) {
      const wx = ((tx % n) + n) % n;
      const t = getTile(level, dz, wx, ty);
      if (t) { out.push(t); continue; }
      waiting = true;
      // a coarser tile that is already here stands in for it
      const lon = ((tx + 0.5) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 0.5)) / n))) * 180) / Math.PI;
      for (const [lv, d] of [['mid', 12], ['major', 9]] as [Level, number][]) {
        if (lv === level || d >= dz) continue;
        const m = 2 ** d, cx = Math.floor(((lon + 180) / 360) * m), cy = Math.floor(merc(lat) * m);
        const c = peekTile(lv, d, cx, cy);
        if (c) { if (!out.includes(c)) out.push(c); break; }
      }
    }
  }
  void view;
  return { tiles: out, waiting, failed };
}

export function renderMap(cv: HTMLCanvasElement, w: number, h: number, view: View, o: MapOpts): MapStatus {
  const dpr = o.dpr;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  if (!g) return { busy: false, failed: true, credit: '' };
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pal = paletteFor(o.mode, o.light);
  const z = view.z;
  const W = 256 * 2 ** z;
  const f: Frame = { W, ox: ((view.lon + 180) / 360) * W - w / 2, oy: merc(view.lat) * W - h / 2, w, h, z };
  g.fillStyle = o.mode === 'satellite' || o.mode === 'terrain' ? pal.bg : pal.water;
  g.fillRect(0, 0, w, h);
  let busy = false;
  drawBase(g, f, pal, o.mode, z, o.light);
  if (o.mode === 'satellite' || o.mode === 'terrain') busy = drawRaster(g, o.mode, f.ox, f.oy, w, h, z) || busy;

  // ---- vector tiles ----
  const lv = levelFor(z);
  const cand: Cand[] = [];
  const toLabel = (t: Tags | undefined, x: number, y: number, size: number, prio: number, color: string, sub = true, angle?: number) => {
    if (!t) return;
    const text = pickName(t, o.lang);
    if (!text) return;
    cand.push({ text, sub: sub ? localName(t, text) : '', x, y, size, prio, color, angle });
  };
  if (lv) {
    const cov = coveringTiles(lv.level, lv.dz, f, view);
    busy = busy || cov.waiting;
    const tiles = cov.tiles;
    const wantRoads = o.mode === 'street' || o.mode === 'night' || (o.mode === 'satellite' && o.labels);
    const flatPoly = (p: { r: number[][] }) => p.r;
    // areas
    const order: [string, string][] = [['landuse', pal.landuse], ['farm', pal.farm], ['sand', pal.sand], ['wood', pal.wood], ['park', pal.park], ['airport', pal.airport], ['water', pal.water]];
    for (const [kind, color] of order) {
      if (color === 'transparent' || o.mode === 'satellite') continue;
      g.beginPath();
      for (const t of tiles) for (const p of t.polys) {
        if (p.k !== kind) continue;
        tracePoly(g, f, flatPoly(p), 0);
      }
      g.fillStyle = color; g.fill('evenodd');
      if (kind === 'water' && pal.waterEdge) { g.strokeStyle = pal.waterEdge; g.lineWidth = 0.8; g.stroke(); }
    }
    // waterways
    const wc = o.mode === 'satellite' ? 'rgba(120,180,255,.5)' : pal.river;
    for (const [k, wd] of [['stream', 0.7], ['river', 1.8]] as [LineKind, number][]) {
      g.beginPath();
      for (const t of tiles) for (const l of t.lines) if (l.k === k) traceLines(g, f, [l.p], 0);
      g.strokeStyle = wc; g.lineWidth = wd * clamp(2 ** ((z - 12) * 0.5), 0.6, 4); g.lineCap = 'round'; g.stroke();
    }
    if (o.mode !== 'terrain' && o.mode !== 'satellite') {
      // buildings (from zoom 15)
      if (z >= 15) {
        g.beginPath();
        for (const t of tiles) for (const p of t.polys) if (p.k === 'building') tracePoly(g, f, flatPoly(p), 0);
        g.fillStyle = pal.building; g.fill('evenodd'); g.strokeStyle = pal.buildingEdge; g.lineWidth = 0.8; g.stroke();
      }
    }
    // rails
    if (wantRoads && z >= 11) {
      g.beginPath();
      for (const t of tiles) for (const l of t.lines) if (l.k === 'rail' || l.k === 'subway') traceLines(g, f, [l.p], 0);
      g.strokeStyle = pal.rail; g.lineWidth = z >= 14 ? 1.2 : 0.8; g.setLineDash([5, 3]); g.stroke(); g.setLineDash([]);
    }
    // roads, small to big: the casing of a class first, then its fill
    if (wantRoads || o.mode === 'terrain') {
      const scale = clamp(2 ** ((z - 14) * 0.62), 0.28, 7);
      g.lineCap = 'round'; g.lineJoin = 'round';
      const minZ: Record<string, number> = { motorway: 6, primary: 8, secondary: 11, tertiary: 12, street: 13.5, service: 15, path: 16 };
      for (const k of ROAD_ORDER) {
        if (z < minZ[k] || (o.mode === 'terrain' && (k === 'path' || k === 'service' || k === 'street'))) continue;
        const style = pal.road[k as keyof Palette['road']];
        const lw = Math.max(0.5, style.w * scale);
        for (const pass of [0, 1]) {
          g.beginPath();
          for (const t of tiles) for (const l of t.lines) if (l.k === k && (pass === 1 || !l.tunnel)) traceLines(g, f, [l.p], 0);
          if (pass === 0) { if (style.casing && lw > 1.6) { g.strokeStyle = style.casing; g.lineWidth = lw + 1.4; g.stroke(); } } else { g.strokeStyle = style.fill; g.lineWidth = lw; g.stroke(); }
        }
      }
    }
    // names
    if (o.labels) {
      const seenPlace = new Set<string>();
      for (const t of tiles) {
        for (const p of t.pts) {
          const x = px(f, p.x), y = py(f, p.y);
          if (x < -40 || x > w + 40 || y < -20 || y > h + 20) continue;
          const key = (p.t.name ?? '') + p.k;
          if (seenPlace.has(key)) continue;
          seenPlace.add(key);
          if (p.k === 'poi' || p.k === 'station') { if (z >= 15.5) toLabel(p.t, x, y, 10.5, p.k === 'station' ? 42 : 30, pal.dim); continue; }
          const size = p.k === 'city' ? 15 : p.k === 'town' ? 13 : p.k === 'village' ? 11.5 : 11;
          toLabel(p.t, x, y, size, p.k === 'city' ? 100 : p.k === 'town' ? 80 : p.k === 'village' ? 60 : 50, pal.placeLabel);
        }
        if (z >= 12) for (const p of t.polys) {
          if (!p.t || (p.k !== 'water' && p.k !== 'park') || (p.k === 'park' && z < 15)) continue;
          const x = px(f, (p.b[0] + p.b[2]) / 2), y = py(f, (p.b[1] + p.b[3]) / 2);
          if (x < 0 || x > w || y < 0 || y > h) continue;
          const wid = Math.abs(px(f, p.b[2]) - px(f, p.b[0]));
          if (wid < 40) continue;
          toLabel(p.t, x, y, 11, p.k === 'water' ? 28 : 18, o.mode === 'night' ? '#6fb4dd' : o.mode === 'street' && !o.light ? '#7f8a93' : pal.dim);
        }
        if (wantRoads || o.mode === 'terrain') for (const l of t.lines) {
          if (!l.t || l.k === 'rail' || l.k === 'subway' || l.k === 'stream' || l.k === 'runway') continue;
          const minLabel: Record<string, number> = { motorway: 12, primary: 13, secondary: 14, tertiary: 14.5, street: 15.5, service: 17, path: 17.5, river: 11 };
          if (z < (minLabel[l.k] ?? 99) || (o.mode === 'terrain' && l.k !== 'river')) continue;
          // the longest stretch of the line that is in view
          let best = 0, bx = 0, by = 0, ba = 0;
          for (let i = 0; i + 3 < l.p.length; i += 2) {
            const x1 = px(f, l.p[i]), y1 = py(f, l.p[i + 1]), x2 = px(f, l.p[i + 2]), y2 = py(f, l.p[i + 3]);
            const len = Math.hypot(x2 - x1, y2 - y1), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
            if (len > best && mx > 0 && mx < w && my > 0 && my < h) { best = len; bx = mx; by = my; ba = Math.atan2(y2 - y1, x2 - x1); }
          }
          if (best < 50) continue;
          if (ba > Math.PI / 2) ba -= Math.PI; else if (ba < -Math.PI / 2) ba += Math.PI;
          const kindSize = l.k === 'motorway' || l.k === 'primary' ? 11.5 : 10.5;
          const text = pickName(l.t, o.lang);
          if (!text) continue;
          cand.push({ text, sub: '', x: bx, y: by, size: kindSize, prio: l.k === 'river' ? 26 : 22 + ROAD_ORDER.indexOf(l.k as LineKind), color: l.k === 'river' ? '#6fa6c8' : pal.label, angle: ba, upper: false });
        }
      }
    }
  }
  // the baked cities and countries where the street data is not drawn, or has not arrived
  if (o.labels && (z < 9 || busy)) {
    const minPop = z < 3 ? 5e6 : z < 4 ? 2e6 : z < 5 ? 8e5 : z < 6 ? 4e5 : z < 7 ? 2e5 : z < 8 ? 1e5 : 4e4;
    if (z < 6) for (const c of worldCountries()) {
      const x = px(f, c.lon), y = py(f, c.lat);
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const text = o.lang === 'zh-Hans' ? c.hans : o.lang === 'zh-Hant' ? c.hant : c.name;
      cand.push({ text, sub: '', x, y, size: z < 3 ? 10 : 12, prio: 90, color: pal.dim, upper: o.lang === 'en' });
    }
    let n = 0;
    for (const c of worldCities()) {
      if (c.pop < minPop) break;
      const x = px(f, c.lon), y = py(f, c.lat);
      if (x < 0 || x > w || y < 0 || y > h || n > 60) continue;
      n++;
      cand.push({ text: o.lang === 'zh-Hans' ? c.hans : o.lang === 'zh-Hant' ? c.hant : c.name, sub: '', x, y: y - 6, size: 11.5, prio: 70 + Math.log10(c.pop), color: pal.placeLabel });
      g.fillStyle = pal.placeLabel; g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
    }
    if (z < 8) for (const ft of worldFeatures()) {
      if (ft.kind === 'v' || (z >= 6 && (ft.kind === 'o' || ft.kind === 's'))) continue;
      const x = px(f, ft.lon), y = py(f, ft.lat);
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const water = ft.kind === 'o' || ft.kind === 's' || ft.kind === 'g';
      cand.push({ text: o.lang === 'zh-Hans' ? ft.hans : o.lang === 'zh-Hant' ? ft.hant : ft.en, sub: '', x, y, size: ft.kind === 'o' ? 13 : 11, prio: 40, color: water ? (o.mode === 'night' ? '#6fb4dd' : '#7f9db3') : pal.dim, upper: ft.kind === 'o' });
    }
  }
  if (o.labels) drawLabels(g, cand, w, h, o, pal);
  return { busy, failed: false, credit: o.mode === 'satellite' || o.mode === 'terrain' ? rasterCredit(o.mode) : '' };
}

export function drawLabels(g: CanvasRenderingContext2D, cand: Cand[], w: number, h: number, o: MapOpts, pal: Palette) {
  cand.sort((a, b) => b.prio - a.prio);
  const placed: [number, number, number, number][] = [];
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  let count = 0;
  for (const c of cand) {
    if (count > 140) break;
    const main = c.upper ? c.text.toUpperCase() : c.text;
    g.font = `${c.prio >= 70 ? 600 : 500} ${c.size}px ${o.font}`;
    const tw = Math.max(g.measureText(main).width, 0);
    let sw = 0;
    if (c.sub) { g.font = `400 ${c.size - 1.5}px ${o.font}`; sw = g.measureText(c.sub).width; }
    const bw = Math.max(tw, sw) + 6, bh = c.size * (c.sub ? 2.5 : 1.35);
    const rot = c.angle ? Math.abs(Math.sin(c.angle)) : 0;
    const ew = bw * (1 - rot) + bh * rot, eh = bh * (1 - rot) + bw * rot;
    const r: [number, number, number, number] = [c.x - ew / 2, c.y - eh / 2, c.x + ew / 2, c.y + eh / 2];
    if (r[2] < 0 || r[0] > w || r[3] < 0 || r[1] > h) continue;
    if (placed.some((p) => r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1])) continue;
    placed.push(r); count++;
    g.save();
    g.translate(c.x, c.y);
    if (c.angle) g.rotate(c.angle);
    g.strokeStyle = pal.halo; g.lineWidth = 3; g.fillStyle = c.color;
    g.font = `${c.prio >= 70 ? 600 : 500} ${c.size}px ${o.font}`;
    const dy = c.sub ? -c.size * 0.55 : 0;
    g.strokeText(main, 0, dy); g.fillText(main, 0, dy);
    if (c.sub) { g.font = `400 ${c.size - 1.5}px ${o.font}`; g.globalAlpha = 0.8; g.strokeText(c.sub, 0, c.size * 0.65); g.fillText(c.sub, 0, c.size * 0.65); }
    g.restore();
  }
}
