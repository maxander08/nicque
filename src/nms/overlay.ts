// NMS — what is laid over a map: the border of an administrative area (a country, a province, a city, a district) in the accent colour, the line of a road,
// and the locator that marks the place (the same pulsing locator the Globe uses).
//
// A border is drawn at the level of detail of the map itself. The outline of a place comes with the full detail of the OpenStreetMap geometry (core/geo.ts keeps it,
// geocoder.ts asks for it); here it is projected to the pixels of the picture and thinned to what those pixels can show (a point that lies less than half a pixel from the
// one before it adds nothing), so a border is as smooth as the streets and coasts under it at every zoom, and a country at zoom 3 costs a few hundred points, not forty thousand.
// A part of a border that is wholly outside the picture is not drawn at all.
import type { Place, Ring } from '../core/geo';
import { ACCENT } from './style';

export interface SceneFrame { W: number; ox: number; oy: number; w: number; h: number }

/** The part of a pixel under which a point of a border is left out (the level of detail of the picture). */
export const BORDER_LOD = 0.45;
/** A corner whose two segments are both longer than this (in pixels) is rounded: shorter ones are points of a dense outline and are joined as they are. */
const ROUND_MIN = 3;

const merc = (lat: number) => { const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };

interface Proj { xy: Float64Array; box: [number, number, number, number] }
const projected = new WeakMap<Ring, Proj>();
/** A ring in world units 0 … 1 (Web Mercator), worked out once. */
function project(r: Ring): Proj {
  let p = projected.get(r);
  if (p) return p;
  const xy = new Float64Array(r.length * 2);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < r.length; i++) {
    const x = (r[i][0] + 180) / 360, y = merc(r[i][1]);
    xy[2 * i] = x; xy[2 * i + 1] = y;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  p = { xy, box: [x0, y0, x1, y1] };
  projected.set(r, p);
  return p;
}

/** The path of a set of rings or lines in the pixels of a picture, thinned to its level of detail. Returns the number of points kept. */
export function tracePlace(path: Path2D, rings: Ring[], f: SceneFrame, smooth = false, lod = BORDER_LOD, pad = 12): number {
  const shifts = f.ox < 0 || f.ox + f.w > f.W ? [-f.W, 0, f.W] : [0];
  let kept = 0;
  // A stretch of the border that is on the picture. Where the picture is closer than the data is (zoomed in beyond the detail OpenStreetMap holds, so that its points lie far apart),
  // the corners are rounded through the middle of each segment, so that a border is smooth at every zoom and not a polygon; where the points are dense it is the polyline itself.
  const run: number[] = [];
  const flush = () => {
    const n = run.length / 2;
    if (n >= 2) {
      path.moveTo(run[0], run[1]);
      // Every corner is judged by itself, not the stretch it is in: a corner between two segments that are long enough to show as straight edges is rounded through the middle of
      // them, so a border is smooth however far the map is zoomed in, and it does not change its look as the view is moved; where the points lie close (a coast at street zoom) it is the polyline.
      let ax = run[0], ay = run[1];
      for (let i = 1; i < n - 1; i++) {
        const qx = run[2 * i - 2], qy = run[2 * i - 1], x = run[2 * i], y = run[2 * i + 1], nx = run[2 * i + 2], ny = run[2 * i + 3];
        if (smooth && Math.hypot(x - qx, y - qy) > ROUND_MIN && Math.hypot(nx - x, ny - y) > ROUND_MIN) {
          const sx = (qx + x) / 2, sy = (qy + y) / 2;
          if (ax !== sx || ay !== sy) path.lineTo(sx, sy);
          ax = (x + nx) / 2; ay = (y + ny) / 2;
          path.quadraticCurveTo(x, y, ax, ay);
        } else { path.lineTo(x, y); ax = x; ay = y; }
      }
      path.lineTo(run[2 * n - 2], run[2 * n - 1]);
      kept += n;
    }
    run.length = 0;
  };
  for (const ring of rings) {
    if (ring.length < 2) continue;
    const { xy, box } = project(ring);
    for (const shift of shifts) {
      // the whole ring is outside the picture
      if (box[2] * f.W - f.ox + shift < -pad || box[0] * f.W - f.ox + shift > f.w + pad || box[3] * f.W - f.oy < -pad || box[1] * f.W - f.oy > f.h + pad) continue;
      const code = (x: number, y: number) => (x < -pad ? 1 : x > f.w + pad ? 2 : 0) | (y < -pad ? 4 : y > f.h + pad ? 8 : 0);
      const n = xy.length;
      let px = xy[0] * f.W - f.ox + shift, py = xy[1] * f.W - f.oy, pc = code(px, py), down = false;
      for (let i = 2; i < n; i += 2) {
        const x = xy[i] * f.W - f.ox + shift, y = xy[i + 1] * f.W - f.oy;
        const last = i >= n - 2;
        if (!last && Math.abs(x - px) + Math.abs(y - py) < lod) continue; // closer than the picture can show
        const c = code(x, y);
        if (pc & c) { flush(); px = x; py = y; pc = c; down = false; continue; } // a stretch wholly outside, on the same side: not drawn
        if (!down) { run.push(px, py); down = true; }
        run.push(x, y);
        px = x; py = y; pc = c;
      }
      flush();
    }
  }
  return kept;
}

/** The border of an administrative area and the line of a road, over a picture of the map. `light` is a map with a pale ground. */
export function drawPlaceLines(g: CanvasRenderingContext2D, place: Place, f: SceneFrame, light: boolean): void {
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  const halo = light ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.5)';
  const stroke = (rings: Ring[], width: number, color: string, smooth: boolean) => {
    const path = new Path2D();
    if (!tracePlace(path, rings, f, smooth)) return;
    g.strokeStyle = halo; g.lineWidth = width + 2.4; g.stroke(path);
    g.strokeStyle = color; g.lineWidth = width; g.stroke(path);
  };
  // the border of an area is smoothed where the picture is closer than the data (see tracePlace); a road or a metro line follows its points exactly
  if (place.admin && place.outline?.length) stroke(place.outline, 2.2, ACCENT, true);
  if (place.lines?.length) stroke(place.lines, place.color ? 5 : 4.5, place.color ?? ACCENT, false);
  g.restore();
}

// ---- the locator --------------------------------------------------------------------------------------------------------------------------

const PIN = typeof Path2D === 'undefined' ? null : new Path2D('M0 0C-6 -8 -8.5 -12 -8.5 -16a8.5 8.5 0 1 1 17 0c0 4 -2.5 8 -8.5 16z');
/** The size of the canvas the locator is drawn on, and the spot of the place in it. */
export const LOCATOR = { w: 64, h: 64, ax: 32, ay: 44 };

/**
 * The locator of the Globe on a map: a ring that spreads out from the spot every 2.4 seconds, the crosshair and the dot, with the pin standing on the spot.
 * `t` is the time in ms; with `still` (reduced motion) the ring rests half way.
 */
export function drawLocator(g: CanvasRenderingContext2D, t: number, ax: number, ay: number, o: { light: boolean; pin: boolean; still: boolean }): void {
  const ink = o.light ? '0,0,0' : '255,255,255', solid = o.light ? '#000' : '#fff', edge = o.light ? '#fff' : '#000';
  const pulse = o.still ? 0.4 : (t % 2400) / 2400;
  g.save();
  g.translate(ax, ay);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = `rgba(${ink},${0.8 * (1 - pulse)})`; g.lineWidth = 1.3;
  g.beginPath(); g.arc(0, 0, 4 + pulse * 12, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = solid; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(-11, 0); g.lineTo(-5, 0); g.moveTo(5, 0); g.lineTo(11, 0); g.moveTo(0, -11); g.lineTo(0, -5); g.moveTo(0, 5); g.lineTo(0, 11); g.stroke();
  g.beginPath(); g.arc(0, 0, 3, 0, Math.PI * 2); g.fillStyle = solid; g.fill(); g.strokeStyle = edge; g.lineWidth = 1; g.stroke();
  if (o.pin && PIN) {
    g.fillStyle = o.light ? '#111' : '#fff'; g.strokeStyle = o.light ? '#fff' : '#000'; g.lineWidth = 1.3;
    g.fill(PIN); g.stroke(PIN);
    g.beginPath(); g.arc(0, -16, 3, 0, Math.PI * 2); g.fillStyle = o.light ? '#fff' : '#000'; g.fill();
  }
  g.restore();
}
