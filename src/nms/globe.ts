// NMS — the globe renderer. The same system as the Map, seen from space: it holds no street data, only what a planet shows: coastlines, country
// borders, rivers and lakes, mountain ranges and the names of oceans, countries and natural features. In the four modes:
//   street     the program's wire-frame: thin white lines on black
//   night      a filled night map: deep blue land, teal oceans, glowing coasts
//   satellite  Copernicus Sentinel-2 imagery wrapped round the sphere
//   terrain    relief: elevation colours and hill shade wrapped round the sphere
// The filled modes paint a texture of the whole planet (equirectangular) and look every pixel of the sphere up in it.
import { clamp, orthographic, type Place } from '../core/geo';
import type { Lang } from '../i18n';
import { worldBase, worldCities, worldCountries, worldFeatures } from './base';
import { drawLabels, twoLines, type Cand } from './render';
import { terrainTile, tileFailed, tileImage, satelliteSource, TERRAIN_SOURCE, rasterCredit } from './raster';
import { ACCENT, RIVER_BLUE, paletteFor, type Mode } from './style';

export interface GlobeOpts {
  place?: Place; borders?: boolean; grid?: boolean; marker?: boolean; spin?: boolean; mode: Mode; labels: boolean; lang: Lang; font: string;
  /** the globe is in motion (turning, dragged, gliding to a place): the sphere is painted at a lower resolution, and sharp again when it rests */
  fast?: boolean;
  /** the marker will pulse again (so the picture without it is kept to draw it over); a globe that rests does not keep a second copy of itself */
  keep?: boolean;
  /** the globe of a node in the workspace (not the window): a lighter sphere, and the finished picture is shared with every other node that looks the same */
  node?: boolean;
}
export interface GlobeFacing { lat: number; lon: number; k: number }
export interface GlobeStatus { busy: boolean; credit: string }

const INK = '255,255,255';
// the texture of the planet: 2048 × 1024 (about 0.18° a pixel), twice what it was, so that coasts stay sharp when the globe is zoomed in
const TW = 2048, TH = 1024;

interface Tex { canvas: HTMLCanvasElement; data: Uint32Array | null; version: number; done: boolean; have: number; uid: number }
const textures = new Map<string, Tex>();
let texSeq = 0;

function vectorTexture(mode: Mode): Tex {
  const key = `vec:${mode}`;
  let t = textures.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = TW; c.height = TH;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const pal = paletteFor(mode);
  g.fillStyle = pal.water; g.fillRect(0, 0, TW, TH);
  const b = worldBase();
  const X = (lon: number) => ((lon + 180) / 360) * TW, Y = (lat: number) => ((90 - lat) / 180) * TH;
  const fill = (rings: Float32Array[], color: string) => {
    g.beginPath();
    for (const r of rings) { for (let i = 0; i < r.length; i += 2) { if (i === 0) g.moveTo(X(r[i]), Y(r[i + 1])); else g.lineTo(X(r[i]), Y(r[i + 1])); } g.closePath(); }
    g.fillStyle = color; g.fill();
  };
  fill(b.land, pal.land);
  // ice caps: the polygons of Antarctica end at the pole line
  g.fillStyle = pal.land; g.fillRect(0, Y(-89), TW, TH - Y(-89));
  fill(b.lakes, pal.water);
  t = { canvas: c, data: null, version: 1, done: true, have: 0, uid: texSeq++ };
  textures.set(key, t);
  return t;
}

/** The Sentinel-2 or relief texture, assembled from the few tiles that cover the planet at a low zoom. Rebuilt as tiles arrive. */
/** Ask for the imagery of a picture globe at once — the first frame used to be what asked for it, a moment later than it had to. */
export function warmRaster(mode: 'satellite' | 'terrain') { rasterTexture(mode); }

function rasterTexture(mode: 'satellite' | 'terrain'): { tex: Tex; busy: boolean } {
  const key = `ras:${mode}:${mode === 'satellite' ? satelliteSource().id : ''}`;
  let t = textures.get(key);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = TW; c.height = TH;
    t = { canvas: c, data: null, version: 0, done: false, have: -1, uid: texSeq++ };
    textures.set(key, t);
  }
  if (t.done) return { tex: t, busy: false };
  const z = mode === 'satellite' ? 3 : 2, n = 2 ** z;
  const src = mode === 'satellite' ? satelliteSource() : TERRAIN_SOURCE;
  const imgs: (CanvasImageSource | null)[] = [];
  let have = 0, failed = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const img = mode === 'terrain' ? terrainTile(z, x, y) : tileImage(src, z, x, y);
    imgs.push(img);
    if (img) have++; else if (tileFailed(src, z, x, y)) failed++;
  }
  t.done = have + failed === n * n;
  if (have === t.have && !t.done) return { tex: t, busy: true };
  t.have = have;
  const mosaic = (mosaicCanvas ??= document.createElement('canvas'));
  mosaic.width = mosaic.height = 256 * n;
  const mg = mosaic.getContext('2d')!;
  mg.fillStyle = paletteFor(mode).bg; mg.fillRect(0, 0, mosaic.width, mosaic.height);
  imgs.forEach((img, i) => { if (img) mg.drawImage(img, (i % n) * 256, Math.floor(i / n) * 256, 256, 256); });
  const g = t.canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = mode === 'terrain' ? '#f4f6f8' : '#dfe6ee'; g.fillRect(0, 0, TW, TH);
  // equirectangular rows from the Web Mercator mosaic
  for (let row = 0; row < TH; row++) {
    const lat = 90 - ((row + 0.5) / TH) * 180;
    if (Math.abs(lat) > 85.05) continue;
    const sn = Math.sin((lat * Math.PI) / 180);
    const my = (0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * mosaic.height;
    g.drawImage(mosaic, 0, clamp(my, 0, mosaic.height - 1), mosaic.width, 1, 0, row, TW, 1);
  }
  t.data = null; t.version++;
  return { tex: t, busy: !t.done };
}
let mosaicCanvas: HTMLCanvasElement | null = null;

const pix = (t: Tex): Uint32Array => {
  if (!t.data) { const g = t.canvas.getContext('2d', { willReadFrequently: true })!; t.data = new Uint32Array(g.getImageData(0, 0, TW, TH).data.buffer.slice(0)); }
  return t.data;
};

/** The finished pictures of resting node globes, shared: a hundred nodes that show the same place in the same way cost one drawing and a hundred blits. The least recently used
 *  go first when the pictures together pass the budget (about 24 MB). */
const stills = new Map<string, HTMLCanvasElement>();
let stillPx = 0;
const STILL_PX = 6_000_000;
function stillGet(key: string) { const c = stills.get(key); if (c) { stills.delete(key); stills.set(key, c); } return c; }
function stillPut(key: string, c: HTMLCanvasElement) {
  const old = stills.get(key); if (old) { stillPx -= old.width * old.height; stills.delete(key); }
  stills.set(key, c); stillPx += c.width * c.height;
  for (const [k, v] of stills) { if (stillPx <= STILL_PX || stills.size <= 1) break; if (v === c) continue; stills.delete(k); stillPx -= v.width * v.height; }
}
/** the one sphere canvas every node globe paints into (a globe on a node keeps no sphere of its own) */
const SCRATCH = typeof document !== 'undefined' ? document.createElement('canvas') : (null as unknown as HTMLCanvasElement);
/** the biggest sphere (in device pixels) painted for a node: a node is small, and the pixels above this are not seen */
const NODE_SPHERE = 320;

/** The last sphere painted on a canvas: a globe that only has its marker pulsing re-uses it instead of looking every pixel up again. */
const painted = new WeakMap<HTMLCanvasElement, { key: string; img: HTMLCanvasElement }>();
/** The last whole picture on a canvas — everything but the marker: at rest the marker's pulse is the only thing that changes, so the next frame composites this and draws the marker over it. */
const scenes = new WeakMap<HTMLCanvasElement, { key: string; img: HTMLCanvasElement }>();

/** The marker of the place: the one part of the picture that moves with time. */
function drawMarker(g: CanvasRenderingContext2D, pl: Place | undefined, marker: boolean | undefined, P: (lat: number, lon: number) => { x: number; y: number; z: number }, t: number) {
  if (!pl || marker === false) return;
  const p = P(pl.lat, pl.lon);
  if (p.z <= 0) return;
  const pulse = (t % 2400) / 2400;
  g.strokeStyle = `rgba(${INK},${0.8 * (1 - pulse)})`; g.lineWidth = 1.3;
  g.beginPath(); g.arc(p.x, p.y, 4 + pulse * 12, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#fff'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(p.x - 11, p.y); g.lineTo(p.x - 5, p.y); g.moveTo(p.x + 5, p.y); g.lineTo(p.x + 11, p.y); g.moveTo(p.x, p.y - 11); g.lineTo(p.x, p.y - 5); g.moveTo(p.x, p.y + 5); g.lineTo(p.x, p.y + 11); g.stroke();
  g.beginPath(); g.arc(p.x, p.y, 3, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1; g.stroke();
}

/** What does not change with the turn of the globe, for a size: where each pixel is on the unit disc and how it is lit. Looking a pixel up in the texture then costs two
 *  trigonometric calls, not the dozen it did. */
interface Sph { size: number; xx: Float32Array; yy: Float32Array; zz: Float32Array; lit: Float32Array }
const sphTables = new Map<number, Sph>();
function sphereTable(size: number): Sph {
  let t = sphTables.get(size);
  if (t) { sphTables.delete(size); sphTables.set(size, t); return t; }
  const r = size / 2, xx = new Float32Array(size * size), yy = new Float32Array(size * size), zz = new Float32Array(size * size).fill(-1), lit = new Float32Array(size * size);
  const lightX = -0.45, lightY = 0.5;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const X = (x + 0.5 - r) / r, Y = -(y + 0.5 - r) / r, rho2 = X * X + Y * Y;
    if (rho2 > 1) continue;
    const Z = Math.sqrt(1 - rho2), i = y * size + x;
    xx[i] = X; yy[i] = Y; zz[i] = Z;
    // the light comes from the upper left; the limb is darker
    lit[i] = clamp(0.55 + 0.45 * (X * lightX + Y * lightY + Z * 0.75) / 0.9, 0.35, 1.08) * (0.6 + 0.4 * Math.sqrt(Z));
  }
  t = { size, xx, yy, zz, lit };
  sphTables.set(size, t);
  while (sphTables.size > 4) sphTables.delete(sphTables.keys().next().value as number);
  return t;
}

/** Paints the sphere of a filled mode: every pixel looked up in the texture. */
function paintSphere(g: CanvasRenderingContext2D, tex: Tex, cx: number, cy: number, R: number, f: GlobeFacing, dpr: number, owner0: HTMLCanvasElement, mode: Mode, fast: boolean, node = false) {
  const owner = node ? SCRATCH : owner0;
  const size = Math.max(2, Math.min(Math.ceil(R * 2 * dpr), node ? NODE_SPHERE : fast ? 480 : 900));
  const key = `${mode}|${tex.version}|${size}|${f.lat.toFixed(3)}|${f.lon.toFixed(3)}`;
  const prev = painted.get(owner);
  if (prev && prev.key === key) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(prev.img, cx - R, cy - R, R * 2, R * 2); return; }
  const mine = prev?.img ?? document.createElement('canvas');
  if (mine.width !== size || mine.height !== size) { mine.width = size; mine.height = size; }
  const sg = mine.getContext('2d', { willReadFrequently: true })!;
  const img = sg.createImageData(size, size);
  const out = new Uint32Array(img.data.buffer);
  const src = pix(tex);
  const T = sphereTable(size), { xx, zz, lit } = T, yyT = T.yy;
  const la0 = (f.lat * Math.PI) / 180, sl = Math.sin(la0), cl = Math.cos(la0);
  const lon0 = f.lon * Math.PI / 180;
  const uMax = TW - 1, vMax = TH - 1, TAU = Math.PI * 2, kU = TW / TAU, kV = TH / Math.PI;
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x, z = zz[i];
      if (z < 0) continue;
      const yy = yyT[i];
      const lat = Math.asin(clamp(z * sl + yy * cl, -1, 1));
      let lon = lon0 + Math.atan2(xx[i], z * cl - yy * sl);
      lon = ((lon + Math.PI * 3) % TAU) - Math.PI;
      const u = Math.min(uMax, Math.floor((lon + Math.PI) * kU)), v = Math.min(vMax, Math.floor((Math.PI / 2 - lat) * kV));
      const c = src[v * TW + u], l = lit[i];
      const rr = Math.min(255, (c & 255) * l), gg = Math.min(255, ((c >> 8) & 255) * l), bb = Math.min(255, ((c >> 16) & 255) * l);
      out[i] = (255 << 24) | (bb << 16) | (gg << 8) | rr;
    }
  }
  sg.putImageData(img, 0, 0);
  painted.set(owner, { key, img: mine });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(mine, cx - R, cy - R, R * 2, R * 2);
}

/** The points of a line as unit vectors on the sphere (x, y, z), worked out once: turning the globe is then a few multiplications a point, with nothing allocated. */
const unitCache = new WeakMap<object, Float32Array>();
function unitVectors(pts: ArrayLike<number> | [number, number][], flat: boolean): Float32Array {
  let u = unitCache.get(pts as object);
  if (u) return u;
  const n = flat ? (pts as ArrayLike<number>).length / 2 : (pts as [number, number][]).length;
  u = new Float32Array(n * 3);
  const D = Math.PI / 180;
  for (let k = 0; k < n; k++) {
    const lo = (flat ? (pts as ArrayLike<number>)[2 * k] : (pts as [number, number][])[k][0]) * D, la = (flat ? (pts as ArrayLike<number>)[2 * k + 1] : (pts as [number, number][])[k][1]) * D;
    const c = Math.cos(la);
    u[3 * k] = c * Math.cos(lo); u[3 * k + 1] = c * Math.sin(lo); u[3 * k + 2] = Math.sin(la);
  }
  unitCache.set(pts as object, u);
  return u;
}

export function drawGlobe(cv: HTMLCanvasElement, w: number, h: number, f: GlobeFacing, o: GlobeOpts, t: number, dpr: number): GlobeStatus {
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  if (!g) return { busy: false, credit: '' };
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const mode = o.mode;
  const pal = paletteFor(mode);
  const R = (Math.min(w, h) / 2 - 3) * f.k, cx = w / 2, cy = h / 2;
  const P = (lat: number, lon: number) => { const q = orthographic(lat, lon, f.lat, f.lon); return { x: cx + q.x * R, y: cy - q.y * R, z: q.z }; };
  g.lineJoin = 'round'; g.lineCap = 'round';
  let busy = false;
  const wire = mode === 'street';
  // the sphere
  let tex: Tex | null = null;
  if (wire) {
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = '#000'; g.fill();
  } else if (mode === 'night') {
    tex = vectorTexture('night');
  } else {
    const r = rasterTexture(mode); tex = r.tex; busy = r.busy;
  }
  const credit = mode === 'satellite' || mode === 'terrain' ? rasterCredit(mode) : '';
  const pl = o.place;
  const key = `${w}x${h}x${dpr}|${o.fast ? 'f' : 's'}|${mode}|${tex ? `${tex.uid}:${tex.version}` : 'wire'}|${f.lat.toFixed(4)}|${f.lon.toFixed(4)}|${f.k.toFixed(4)}|${o.grid !== false}|${o.borders !== false}|${o.labels !== false}|${o.lang}|${o.font}|${pl ? `${pl.lat},${pl.lon},${pl.outline?.length ?? 0},${pl.lines?.length ?? 0}` : ''}`;
  const prev = scenes.get(cv);
  // a node globe at rest (it does not turn or pulse): the picture, marker and all, is the same for every node that looks the same
  const shareable = o.node === true && !o.spin && o.keep === false && !busy;
  const sk = shareable ? `${key}|${o.marker !== false}` : '';
  if (shareable) {
    const hit = stillGet(sk);
    if (hit) { g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(hit, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0); return { busy, credit }; }
  }
  if (prev && prev.key === key) {
    // the picture is already there: lay it down and draw the marker over it — the coastlines, the grid and the names are not looked at again
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(prev.img, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMarker(g, pl, o.marker, P, t);
    return { busy, credit };
  }
  if (tex) {
    // the glow of the atmosphere, then the planet
    if (mode === 'night' || mode === 'satellite') {
      const gr = g.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.08);
      gr.addColorStop(0, mode === 'night' ? 'rgba(70,150,210,.45)' : 'rgba(120,170,230,.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 1.08, 0, Math.PI * 2); g.fill();
    }
    paintSphere(g, tex, cx, cy, R, f, dpr, cv, mode, o.fast === true, o.node === true);
  }
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  // the turn of the globe as a few numbers: a point is placed by three multiplications and no allocation (see unitVectors)
  const sφ = Math.sin((f.lat * Math.PI) / 180), cφ = Math.cos((f.lat * Math.PI) / 180), sλ = Math.sin((f.lon * Math.PI) / 180), cλ = Math.cos((f.lon * Math.PI) / 180);
  const path = (pts: ArrayLike<number> | [number, number][], close = false, flat = false) => {
    g.beginPath();
    const u = unitVectors(pts, flat), n = u.length / 3;
    let pen = false, have = false;
    for (let k = 0; k < n; k++) {
      const ux = u[3 * k], uy = u[3 * k + 1], uz = u[3 * k + 2], wv = ux * cλ + uy * sλ;
      if (sφ * uz + cφ * wv > 0) {
        const x = cx + (uy * cλ - ux * sλ) * R, y = cy - (cφ * uz - sφ * wv) * R;
        if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; have = true; }
      } else pen = false;
    }
    if (close && pen && have) g.closePath();
  };
  const b = worldBase();
  const ink = wire ? `rgba(${INK},` : '';
  if (o.grid !== false) {
    g.strokeStyle = wire ? `${ink}0.16)` : mode === 'terrain' ? 'rgba(60,50,40,.18)' : 'rgba(255,255,255,.12)'; g.lineWidth = 0.8;
    for (let lat = -60; lat <= 60; lat += 30) { const pts: [number, number][] = []; for (let lo = -180; lo <= 180; lo += 5) pts.push([lo, lat]); path(pts); g.stroke(); }
    for (let lon = -180; lon < 180; lon += 30) { const pts: [number, number][] = []; for (let la = -90; la <= 90; la += 5) pts.push([lon, la]); path(pts); g.stroke(); }
  }
  const stroke = (lines: ArrayLike<number>[], style: string, width: number, jump = true) => {
    g.beginPath();
    for (const l of lines) {
      const u = unitVectors(l, true), n = u.length / 3;
      let pen = false;
      for (let k = 0; k < n; k++) {
        if (jump && k > 0 && Math.abs(l[2 * k] - l[2 * k - 2]) > 180) pen = false;
        const ux = u[3 * k], uy = u[3 * k + 1], uz = u[3 * k + 2], wv = ux * cλ + uy * sλ;
        if (sφ * uz + cφ * wv > 0) {
          const x = cx + (uy * cλ - ux * sλ) * R, y = cy - (cφ * uz - sφ * wv) * R;
          if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
        } else pen = false;
      }
    }
    g.strokeStyle = style; g.lineWidth = width; g.stroke();
  };
  // natural features: rivers and lakes, then borders, then the coast
  stroke(b.rivers, RIVER_BLUE, wire ? 0.7 : 0.9);
  if (wire || mode === 'night') stroke(b.lakes, wire ? `${ink}0.6)` : 'rgba(60,150,200,.8)', 0.7);
  if (o.borders !== false) stroke(b.borders, wire ? `${ink}0.32)` : pal.boundary, wire ? 0.7 : 0.8);
  if (wire) stroke(b.land, `${ink}0.92)`, 1.1, false);
  else if (mode === 'night') { stroke(b.land, 'rgba(80,170,230,.35)', 3); stroke(b.land, 'rgba(120,200,255,.9)', 0.9, false); }
  else if (mode === 'satellite') stroke(b.land, 'rgba(255,255,255,.25)', 0.7, false);
  const feats = worldFeatures(); // (the ranges are named, not drawn: no ridge symbols)
  // the place: the outline of an area
  if (pl && o.marker !== false) {
    if (pl.outline) { g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.fillStyle = `rgba(${INK},0.22)`; for (const r of pl.outline) { path(r, true); g.fill(); g.stroke(); } }
    if (pl.lines) { g.strokeStyle = ACCENT; g.lineWidth = 2.2; for (const l of pl.lines) { path(l); g.stroke(); } }
  }
  g.restore();
  // the rim
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.strokeStyle = wire ? `rgba(${INK},0.95)` : mode === 'night' ? 'rgba(120,200,255,.7)' : 'rgba(255,255,255,.55)'; g.lineWidth = wire ? 1.4 : 1; g.stroke();

  // names: oceans, countries, ranges, rivers, cities, as the globe is zoomed in
  if (o.labels) {
    const cand: Cand[] = [];
    const lab = (en: string, hans: string, hant: string) => (o.lang === 'zh-Hans' ? hans : o.lang === 'zh-Hant' ? hant : en);
    const col = wire ? 'rgba(255,255,255,.85)' : pal.placeLabel;
    const dim = wire ? 'rgba(255,255,255,.6)' : pal.dim;
    for (const ft of feats) {
      if (ft.kind === 'v' && f.k < 2.4) continue;
      if ((ft.kind === 'd' || ft.kind === 'p') && f.k < 2) continue;
      if (ft.kind === 'r' && f.k < 1.35) continue;
      const p = P(ft.lat, ft.lon);
      if (p.z < 0.25) continue;
      const water = ft.kind === 'o' || ft.kind === 's' || ft.kind === 'g';
      if ((ft.kind === 's' || ft.kind === 'g') && f.k < 1.6) continue;
      cand.push({ text: lab(ft.en, ft.hans, ft.hant), sub: '', x: p.x, y: p.y + (ft.kind === 'r' ? 10 : 0), size: ft.kind === 'o' ? 11 : 10, prio: ft.kind === 'o' ? 60 : 30, color: water ? (mode === 'night' ? '#6fb4dd' : wire ? 'rgba(160,200,230,.8)' : '#8fb6d4') : dim, upper: ft.kind === 'o' && o.lang === 'en' });
    }
    // the countries: at the middle of each country (never at its capital), in English and in the country's own script
    if (f.k >= 1.2) for (const c of worldCountries()) {
      if ((c.rank ?? 5) > (f.k < 1.6 ? 3 : f.k < 2.2 ? 5 : 9)) continue;
      const p = P(c.lat, c.lon);
      if (p.z < 0.3) continue;
      const nm = twoLines(lab(c.name, c.hans, c.hant), c.local, c.name, o.lang);
      cand.push({ text: nm.text, sub: nm.sub, x: p.x, y: p.y, size: 10, prio: 50 - (c.rank ?? 5) * 0.5, color: col, upper: o.lang === 'en' });
    }
    if (f.k >= 2.6) for (const c of worldCities()) {
      if (c.pop < (f.k >= 5 ? 5e5 : 2e6)) break;
      const p = P(c.lat, c.lon);
      if (p.z < 0.4) continue;
      g.fillStyle = col; g.beginPath(); g.arc(p.x, p.y, 1.6, 0, Math.PI * 2); g.fill();
      cand.push({ text: lab(c.name, c.hans, c.hant), sub: '', x: p.x, y: p.y - 7, size: 10, prio: 40, color: col });
    }
    drawLabels(g, cand, w, h, { mode, lang: o.lang, labels: true, light: false, font: o.font, dpr }, wire ? { ...pal, halo: '#000' } : pal);
  }

  // keep the picture for the pulses to come — a spinning globe changes every frame, there is nothing worth keeping
  if (!o.spin && o.keep !== false) {
    const img = prev?.img ?? document.createElement('canvas');
    const Wd = Math.round(w * dpr), Hd = Math.round(h * dpr);
    if (img.width !== Wd || img.height !== Hd) { img.width = Wd; img.height = Hd; }
    const ig = img.getContext('2d')!;
    ig.setTransform(1, 0, 0, 1, 0, 0);
    ig.clearRect(0, 0, Wd, Hd);
    ig.drawImage(cv, 0, 0);
    scenes.set(cv, { key, img });
  } else scenes.delete(cv);
  // the marker
  drawMarker(g, pl, o.marker, P, t);
  if (shareable) {
    const c = document.createElement('canvas');
    c.width = cv.width; c.height = cv.height;
    const cg = c.getContext('2d');
    if (cg) { cg.drawImage(cv, 0, 0); stillPut(sk, c); }
  }
  return { busy, credit };
}
