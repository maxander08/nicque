// NMS — raster layers: the satellite picture and the terrain model.
//   • Satellite: Copernicus Sentinel-2. When a Copernicus Data Space Ecosystem (CDSE) Sentinel Hub configuration is set (an instance id from a free
//     CDSE account: localStorage key "nicque.cdse" = {"instance":"…","layer":"…"} or the build variable VITE_CDSE_INSTANCE_ID), NMS reads the CDSE WMTS
//     service itself. Without one it uses the Sentinel-2 cloudless mosaic, which is made from the same Copernicus Sentinel-2 data and needs no account.
//   • Terrain: Terrarium-encoded elevation tiles (Mapterhorn). NMS computes the colours and the shading of the relief itself.
import { clamp } from '../core/geo';
import { onlineServices } from './online';

export interface RasterSource {
  id: string;
  url: (z: number, x: number, y: number) => string;
  maxZoom: number;
  cors: boolean;
  credit: string;
}

interface Cdse { instance: string; layer: string }

function cdseConfig(): Cdse | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('nicque.cdse') : null;
    if (raw) { const j = JSON.parse(raw) as Partial<Cdse>; if (j.instance) return { instance: j.instance, layer: j.layer || 'TRUE-COLOR' }; }
  } catch { /* no storage */ }
  const env = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CDSE_INSTANCE_ID;
  return env ? { instance: env, layer: (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CDSE_LAYER || 'TRUE-COLOR' } : null;
}

export function satelliteSource(): RasterSource {
  const c = cdseConfig();
  if (c) {
    return {
      id: `cdse:${c.instance}`, maxZoom: 16, cors: false,
      url: (z, x, y) => `https://sh.dataspace.copernicus.eu/ogc/wmts/${c.instance}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${encodeURIComponent(c.layer)}&STYLE=default&TILEMATRIXSET=PopularWebMercator256&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`,
      credit: 'Contains modified Copernicus Sentinel data (Copernicus Data Space Ecosystem)',
    };
  }
  return {
    id: 's2cloudless', maxZoom: 14, cors: false,
    url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`,
    credit: 'Contains modified Copernicus Sentinel-2 data · Sentinel-2 cloudless by EOX',
  };
}

export const TERRAIN_SOURCE: RasterSource = {
  id: 'terrain', maxZoom: 12, cors: true,
  url: (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`,
  credit: 'Terrain: Mapterhorn · NMS relief',
};

// ---- images ---------------------------------------------------------------------------------------------------------------------------

type Slot = { img: HTMLImageElement | null; state: 'loading' | 'ready' | 'failed'; at: number };
const images = new Map<string, Slot>();
const MAX_IMAGES = 160;
const listeners = new Set<() => void>();
export const onRasterLoad = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** The picture of a tile when it has arrived (asking for it when it has not). */
export function tileImage(src: RasterSource, z: number, x: number, y: number): HTMLImageElement | null {
  const key = `${src.id}/${z}/${x}/${y}`;
  const s = images.get(key);
  if (s) { s.at = Date.now(); return s.state === 'ready' ? s.img : null; }
  if (typeof Image === 'undefined' || !onlineServices()) return null; // with “Show online map services” off no picture is asked for
  const slot: Slot = { img: null, state: 'loading', at: Date.now() };
  images.set(key, slot);
  const img = new Image();
  if (src.cors) img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = () => { slot.img = img; slot.state = 'ready'; listeners.forEach((f) => f()); };
  img.onerror = () => { slot.state = 'failed'; listeners.forEach((f) => f()); };
  img.src = src.url(z, x, y);
  if (images.size > MAX_IMAGES) {
    const old = [...images.entries()].filter(([, v]) => v.state !== 'loading').sort((a, b) => a[1].at - b[1].at).slice(0, 40);
    for (const [k] of old) { images.delete(k); shaded.delete(k); }
  }
  return null;
}
export const tileFailed = (src: RasterSource, z: number, x: number, y: number) => images.get(`${src.id}/${z}/${x}/${y}`)?.state === 'failed';

// ---- terrain ---------------------------------------------------------------------------------------------------------------------------

/** Elevation to colour: lowlands green, then sand, brown, grey rock and white snow. Metres → [r, g, b]. */
const RAMP: [number, [number, number, number]][] = [
  [0, [172, 208, 165]], [100, [189, 220, 170]], [300, [220, 228, 178]], [600, [236, 224, 170]], [1000, [221, 196, 144]], [1600, [200, 166, 124]],
  [2400, [184, 150, 126]], [3200, [198, 184, 176]], [4200, [226, 222, 220]], [5500, [250, 250, 250]],
];
const SEA: [number, number, number] = [150, 193, 219];
export function elevationColour(m: number): [number, number, number] {
  if (m <= 0) return SEA;
  for (let i = 1; i < RAMP.length; i++) {
    if (m <= RAMP[i][0]) { const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i]; const t = (m - a) / (b - a); return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t]; }
  }
  return RAMP[RAMP.length - 1][1];
}

/** Shades a Terrarium tile: elevation tint with a hill shade lit from the north-west. `mpp` is metres per pixel. */
export function shadeTerrain(data: Uint8ClampedArray, w: number, h: number, mpp: number, exaggeration = 1.6): Uint8ClampedArray {
  const el = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) el[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  const out = new Uint8ClampedArray(w * h * 4);
  const lx = -0.6, ly = -0.6, lz = 0.53; // towards the light: north-west, and up
  const norm = Math.hypot(lx, ly, lz);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const xl = el[y * w + Math.max(0, x - 1)], xr = el[y * w + Math.min(w - 1, x + 1)];
      const yu = el[Math.max(0, y - 1) * w + x], yd = el[Math.min(h - 1, y + 1) * w + x];
      const dzdx = ((xr - xl) / (2 * mpp)) * exaggeration, dzdy = ((yd - yu) / (2 * mpp)) * exaggeration;
      const nl = Math.hypot(dzdx, dzdy, 1);
      const shade = clamp(((-dzdx * lx - dzdy * ly + lz) / (nl * norm)), 0, 1);
      const m = el[i];
      const base = elevationColour(m);
      const k = m <= 0 ? 0.96 + shade * 0.06 : 0.5 + shade * 0.75; // the sea is left almost flat
      out[i * 4] = base[0] * k; out[i * 4 + 1] = base[1] * k; out[i * 4 + 2] = base[2] * k; out[i * 4 + 3] = 255;
    }
  }
  return out;
}

const shaded = new Map<string, HTMLCanvasElement>();
/** The shaded picture of an elevation tile, made once. Null while the tile is on its way. */
export function terrainTile(z: number, x: number, y: number): HTMLCanvasElement | null {
  const key = `${TERRAIN_SOURCE.id}/${z}/${x}/${y}`;
  const hit = shaded.get(key);
  if (hit) return hit;
  const img = tileImage(TERRAIN_SOURCE, z, x, y);
  if (!img) return null;
  try {
    const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h);
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z))) * 180) / Math.PI;
    const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z / (w / 256);
    d.data.set(shadeTerrain(d.data, w, h, Math.max(mpp, 1), z < 6 ? 6 : z < 9 ? 3 : 1.8));
    g.putImageData(d, 0, 0);
    shaded.set(key, c);
    return c;
  } catch { return null; }
}

/**
 * Draws one raster layer under a map view: for every tile that covers the view, the tile itself when it is there, otherwise its parent (blurred
 * but in place), so that panning and zooming never show a hole.
 */
export function drawRaster(g: CanvasRenderingContext2D, mode: 'satellite' | 'terrain', ox: number, oy: number, w: number, h: number, z: number): boolean {
  const src = mode === 'satellite' ? satelliteSource() : TERRAIN_SOURCE;
  const tz = clamp(Math.round(z), 0, src.maxZoom);
  const scale = 2 ** (z - tz);
  const size = 256 * scale;
  const n = 2 ** tz;
  let missing = false;
  const get = (zz: number, x: number, y: number): CanvasImageSource | null => (mode === 'terrain' ? terrainTile(zz, x, y) : tileImage(src, zz, x, y));
  for (let ty = Math.floor(oy / size); ty <= Math.floor((oy + h) / size); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(ox / size); tx <= Math.floor((ox + w) / size); tx++) {
      const wx = ((tx % n) + n) % n;
      const left = tx * size - ox, top = ty * size - oy;
      let img = get(tz, wx, ty);
      if (img) { g.drawImage(img, left, top, size + 0.5, size + 0.5); continue; }
      missing = onlineServices();
      for (let up = 1; up <= 4 && tz - up >= 0; up++) {
        const pz = tz - up, px = wx >> up, py = ty >> up;
        const cached = mode === 'terrain' ? shaded.get(`${src.id}/${pz}/${px}/${py}`) : (images.get(`${src.id}/${pz}/${px}/${py}`)?.img ?? null);
        if (cached) {
          const f = 2 ** up, sw = (cached as HTMLCanvasElement | HTMLImageElement).width / f || 256 / f;
          const sx = (wx % f) * sw, sy = (ty % f) * sw;
          g.drawImage(cached, sx, sy, sw, sw, left, top, size + 0.5, size + 0.5);
          break;
        }
      }
      if (tileFailed(src, tz, wx, ty) && tz > 0) img = null;
    }
  }
  return missing;
}
export const rasterCredit = (mode: 'satellite' | 'terrain') => (!onlineServices() ? '' : mode === 'satellite' ? satelliteSource().credit : TERRAIN_SOURCE.credit);
