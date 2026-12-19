// The 3D graph of the Calculus Engine: surfaces z = ƒ(x, y) on a grid, drawn as depth-sorted translucent quads in an orthographic view.
// It is drawn on one canvas (it carries no text at all, so no chart library's font is involved). It used to be an SVG with one polygon element for every cell of the grid —
// 1 600 of them on a node, 10 000 in the window, each a string built and a DOM node diffed every time the surface was turned — and a workspace of many 3D graphs was a
// workspace of hundreds of thousands of DOM nodes. Now every grid point is projected once, the cells are sorted by depth in a typed array and painted in one pass; a view
// that is not on screen draws nothing; while the surface is being turned the grid is drawn half as fine, and sharp again the moment it rests. A switch back to 2D just
// unmounts it (nothing is left running), and a gap in the data (a pole, a square root of a negative) stays a gap instead of being joined up.
// The full-size view turns, pans and zooms (see useGraphGestures); the one on the module's face is a still picture.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { SurfaceSet } from '../core/multivar';
import { CURVE_COLORS } from './EquationPlot';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import { GraphTools, clampZoom, useGraphGestures } from './useGraphGestures';
import { asQuality, gateOpen, gateSpend, snapGet, snapPut, useFarZoom, useVisible, type Quality } from '../nms/budget';
import '../nes/nes.css';

export interface Cam { az: number; el: number; zoom: number; ox: number; oy: number }
export const CAM0: Cam = { az: -0.62, el: 0.5, zoom: 1, ox: 0, oy: 0 };
export const clampEl = (e: number) => Math.max(-1.5, Math.min(1.5, e));

/** How the picture is placed in its frame: scaled about the middle of the frame by `k`, then moved by (dx, dy). */
interface Fit { k: number; dx: number; dy: number }
const NOFIT: Fit = { k: 1, dx: 0, dy: 0 };

/** The projection of the box of the surface (x, y, z) to the frame, for a camera. */
function projector(surf: SurfaceSet, cam: Cam, W: number, H: number, fit: Fit) {
  const { xMin, xMax, yMin, yMax, zMin, zMax } = surf;
  const ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
  const scale = Math.min(W, H) * 0.34 * cam.zoom;
  return (x: number, y: number, z: number): [number, number, number] => {
    const u = ((x - xMin) / (xMax - xMin)) * 2 - 1, v = ((y - yMin) / (yMax - yMin)) * 2 - 1, w = (((z - zMin) / (zMax - zMin)) * 2 - 1) * 0.8;
    const x1 = u * ca - v * sa, y1 = u * sa + v * ca;
    const rx = x1 * scale, ry = -(y1 * se + w * ce) * scale * 1.05 + scale * 0.05;
    return [W / 2 + rx * fit.k + fit.dx + cam.ox, H / 2 + ry * fit.k + fit.dy + cam.oy, y1 * ce - w * se];
  };
}

/**
 * Where to put the graph so that it is centred in its frame: the box that holds everything that is drawn (the surfaces and the three axes), seen from the
 * starting camera, is moved to the middle of the frame and scaled to fill it. It does not depend on what the surface looks like, so it is the same for a flat
 * plane and a tall wave, and the picture turns about that fixed centre when it is rotated.
 */
export function fitOf(surf: SurfaceSet, W: number, H: number): Fit {
  const P = projector(surf, CAM0, W, H, NOFIT);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (q: [number, number, number]) => { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; };
  const { xMin, xMax, yMin, yMax, zMin, zMax, nx, ny } = surf;
  add(P(xMin, yMin, zMin)); add(P(xMax, yMin, zMin)); add(P(xMin, yMax, zMin)); add(P(xMin, yMin, zMax));
  const sx = Math.max(1, Math.floor(nx / 24)), sy = Math.max(1, Math.floor(ny / 24));
  for (const sf of surf.surfaces) {
    for (let j = 0; j < ny; j += sy) for (let i = 0; i < nx; i += sx) {
      const z = sf.z[j * nx + i];
      if (Number.isNaN(z)) continue;
      add(P(xMin + ((xMax - xMin) * i) / (nx - 1), yMin + ((yMax - yMin) * j) / (ny - 1), z));
    }
  }
  const bw = x1 - x0, bh = y1 - y0;
  if (!(bw > 0) || !(bh > 0) || !Number.isFinite(bw + bh)) return NOFIT;
  const k = Math.max(0.4, Math.min(1.8, 0.88 * Math.min(W / bw, H / bh)));
  // the middle of the box, after the scaling about the middle of the frame, goes to the middle of the frame
  return { k, dx: -((x0 + x1) / 2 - W / 2) * k, dy: -((y0 + y1) / 2 - H / 2) * k };
}

/** Where a point of the screen is in the units of the drawing (W × H, fitted into the canvas the way an SVG's `meet` fits it). */
export function framePoint(r: { left: number; top: number; width: number; height: number }, W: number, H: number, clientX: number, clientY: number) {
  const s = Math.min(r.width / W, r.height / H) || 1;
  return { x: (clientX - r.left - (r.width - W * s) / 2) / s, y: (clientY - r.top - (r.height - H * s) / 2) / s, px: s };
}

const ALPHA_LEVELS = 16;

export interface PaintOpts {
  cam: Cam; W: number; H: number; fit: Fit; step: number;
  /** the canvas in CSS pixels, and the device pixel ratio it is drawn at */
  cssW: number; cssH: number; dpr: number; detail: boolean;
}

/** Draws the surface set on a canvas context. Returns how many cells were painted (for the tests and the performance note in the docs). */
export function paintSurface(g: CanvasRenderingContext2D, surf: SurfaceSet, o: PaintOpts): number {
  const { cam, W, H, fit, step, cssW, cssH, dpr } = o;
  const { xMin, xMax, yMin, yMax, zMin, zMax, nx, ny } = surf;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  // the drawing (W × H) fitted into the canvas, then the zoom and the pan of the camera about the middle of the frame — exactly what the SVG did with its viewBox and its one transform
  const s = Math.min(cssW / W, cssH / H) || 1, offX = (cssW - W * s) / 2, offY = (cssH - H * s) / 2;
  const zoom = cam.zoom;
  const a = dpr * s * zoom;
  const tx = dpr * (offX + s * ((1 - zoom) * (W / 2 + fit.dx) + cam.ox)), ty = dpr * (offY + s * ((1 - zoom) * (H / 2 + fit.dy) + cam.oy));
  g.save();
  g.beginPath(); g.rect(dpr * offX, dpr * offY, dpr * W * s, dpr * H * s); g.clip();
  g.setTransform(a, 0, 0, a, tx, ty);
  g.lineJoin = 'round';
  const ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
  const scale = Math.min(W, H) * 0.34;
  const lw = (o.detail ? 0.6 : 0.35) * dpr / a; // a stroke is a fixed number of screen pixels, whatever the zoom

  // one projection for every grid point (a cell used to project its four corners again)
  const idx: number[] = [];
  for (let i = 0; i < nx - 1; i += step) idx.push(i);
  idx.push(nx - 1);
  const jdx: number[] = [];
  for (let j = 0; j < ny - 1; j += step) jdx.push(j);
  jdx.push(ny - 1);
  const ni = idx.length, nj = jdx.length, nv = ni * nj;
  const U = idx.map((i) => (i / (nx - 1)) * 2 - 1), V = jdx.map((j) => (j / (ny - 1)) * 2 - 1);
  const px = new Float32Array(nv), py = new Float32Array(nv), pd = new Float32Array(nv);
  // the cells of every surface: four corners, a depth, a height and the surface they belong to, in flat arrays
  const maxCells = surf.surfaces.length * (ni - 1) * (nj - 1);
  const corner = new Float32Array(maxCells * 8), depth = new Float32Array(maxCells), tt = new Float32Array(maxCells), owner = new Uint8Array(maxCells);
  let cells = 0;
  surf.surfaces.forEach((sf, si) => {
    for (let jj = 0; jj < nj; jj++) for (let ii = 0; ii < ni; ii++) {
      const z = sf.z[jdx[jj] * nx + idx[ii]], k = jj * ni + ii;
      if (Number.isNaN(z)) { pd[k] = NaN; continue; }
      const w = (((z - zMin) / (zMax - zMin)) * 2 - 1) * 0.8;
      const x1 = U[ii] * ca - V[jj] * sa, y1 = U[ii] * sa + V[jj] * ca;
      px[k] = W / 2 + x1 * scale * fit.k + fit.dx;
      py[k] = H / 2 + (-(y1 * se + w * ce) * scale * 1.05 + scale * 0.05) * fit.k + fit.dy;
      pd[k] = y1 * ce - w * se;
    }
    for (let jj = 0; jj < nj - 1; jj++) for (let ii = 0; ii < ni - 1; ii++) {
      const k0 = jj * ni + ii, k1 = k0 + 1, k3 = k0 + ni, k2 = k3 + 1;
      if (Number.isNaN(pd[k0]) || Number.isNaN(pd[k1]) || Number.isNaN(pd[k2]) || Number.isNaN(pd[k3])) continue;
      const zc = (sf.z[jdx[jj] * nx + idx[ii]] + sf.z[jdx[jj] * nx + idx[ii + 1]] + sf.z[jdx[jj + 1] * nx + idx[ii + 1]] + sf.z[jdx[jj + 1] * nx + idx[ii]]) / 4;
      const o8 = cells * 8;
      corner[o8] = px[k0]; corner[o8 + 1] = py[k0]; corner[o8 + 2] = px[k1]; corner[o8 + 3] = py[k1]; corner[o8 + 4] = px[k2]; corner[o8 + 5] = py[k2]; corner[o8 + 6] = px[k3]; corner[o8 + 7] = py[k3];
      depth[cells] = (pd[k0] + pd[k1] + pd[k2] + pd[k3]) / 4;
      tt[cells] = Math.min(1, Math.max(0, (zc - zMin) / (zMax - zMin)));
      owner[cells] = si;
      cells++;
    }
  });
  const order = new Uint32Array(cells);
  for (let i = 0; i < cells; i++) order[i] = i;
  order.sort((p, q) => depth[q] - depth[p]); // far first
  let lastS = -1;
  g.lineWidth = lw;
  for (let n = 0; n < cells; n++) {
    const c = order[n], o8 = c * 8, si = owner[c];
    if (si !== lastS) { lastS = si; g.fillStyle = g.strokeStyle = CURVE_COLORS[si % CURVE_COLORS.length]; }
    g.beginPath();
    g.moveTo(corner[o8], corner[o8 + 1]); g.lineTo(corner[o8 + 2], corner[o8 + 3]); g.lineTo(corner[o8 + 4], corner[o8 + 5]); g.lineTo(corner[o8 + 6], corner[o8 + 7]); g.closePath();
    // the height tints the cell: sixteen steps of it (the eye cannot tell them from a smooth ramp)
    g.globalAlpha = 0.14 + (0.5 * Math.round(tt[c] * (ALPHA_LEVELS - 1))) / (ALPHA_LEVELS - 1);
    g.fill();
    g.globalAlpha = 0.55;
    g.stroke();
  }
  g.globalAlpha = 1;
  // the three axes are drawn as plain lines: no letters and no numbers on them
  const P = projector(surf, { az: cam.az, el: cam.el, zoom: 1, ox: 0, oy: 0 }, W, H, fit);
  const o3 = P(xMin, yMin, zMin);
  g.strokeStyle = '#8a8a8a'; g.globalAlpha = 0.7; g.lineWidth = dpr / a; g.beginPath();
  for (const e of [P(xMax, yMin, zMin), P(xMin, yMax, zMin), P(xMin, yMin, zMax)]) { g.moveTo(o3[0], o3[1]); g.lineTo(e[0], e[1]); }
  g.stroke();
  g.restore();
  return cells;
}

/** What a surface is called in the shared cache of still pictures: the same surface (nodes that draw the same equation share one) at the same size and grid. */
const surfIds = new WeakMap<object, number>();
let surfSeq = 0;
const surfId = (s: object) => { let i = surfIds.get(s); if (i === undefined) { i = ++surfSeq; surfIds.set(s, i); } return i; };

/** The 3D Graph of a node, or the full-size one. A node of a workspace zoomed so far out that the graph is a speck shows the plain outline of a surface instead (no canvas). */
export const Surface3D = memo(function Surface3D(props: { surf: SurfaceSet; detail?: boolean; quality?: string }) {
  const far = useFarZoom();
  if (far && !props.detail) {
    return <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={tr('3D graph of {title}', { title: props.surf.surfaces.map((s) => `z = ${s.expr}`).join(' ; ') })} data-i18n-exempt="math"><path d="M8 26 L34 12 L62 20 L90 8 M8 34 L34 22 L62 30 L90 18 M8 26 L8 34 M34 12 L34 22 M62 20 L62 30 M90 8 L90 18" fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" opacity=".45" /></svg>;
  }
  return <Surface3DImpl {...props} />;
});

const Surface3DImpl = memo(function Surface3DImpl({ surf, detail = false, quality: qualityProp = 'auto' }: { surf: SurfaceSet; detail?: boolean; quality?: string }) {
  useStore((s) => s.settings.language); // the accessible graph title changes with the interface language
  const quality: Quality = asQuality(qualityProp);
  const [cam, setCam] = useState<Cam>(CAM0);
  const cv = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = cv.current;
    if (!el) return;
    const measure = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // On the node the drawing is square and fitted, never stretched: the picture keeps the shape it has, whatever the shape of the node
  const W = detail ? 720 : 100, H = detail ? 440 : 100;
  const light = quality === 'light';
  // on a node the grid is drawn at about 22 cells across (a node is a hundred pixels wide; the data keeps every point, the full-size window draws up to a hundred)
  const step = Math.max(1, Math.ceil(surf.nx / (detail ? (light ? 64 : 100) : (light ? 14 : 22))));
  // the graph is centred in its frame (see fitOf), on the node and in the full-size window
  const fit = useMemo(() => fitOf(surf, W, H), [surf, W, H]);
  const { az, el, zoom, ox, oy } = cam;

  // drawing: once a frame at most, and only while the graph is on screen; the node's picture waits its turn with the other graphs of the page
  const raf = useRef(0), fine = useRef(0), camAt = useRef(0), prevCam = useRef(cam);
  const draw = useRef<(ts?: number, sharp?: boolean) => void>(() => undefined);
  const request = () => { if (!raf.current) raf.current = requestAnimationFrame((ts) => draw.current(ts)); };
  const visible = useVisible(cv, request);
  draw.current = (ts, sharp = false) => {
    raf.current = 0;
    const c = cv.current;
    if (!c || !box.w || !box.h || !visible.current) return;
    if (!detail && !gateOpen(ts ?? performance.now())) { request(); return; }
    const g = c.getContext('2d');
    if (!g) return;
    const t0 = performance.now();
    const dpr = Math.min(light ? 1 : 2, window.devicePixelRatio || 1);
    const cw = Math.min(4096, Math.round(box.w * dpr)), ch = Math.min(4096, Math.round(box.h * dpr));
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    // while the surface is being turned or dragged, the grid is half as fine; it is drawn sharp as soon as the camera has been still for a moment
    const moving = detail && !sharp && t0 - camAt.current < 150 && surf.nx / step > 36;
    // a node's picture is a still, and nodes that draw the same surface at the same size share it
    const sk = detail ? '' : `s3|${surfId(surf)}|${cw}x${ch}|${step}`;
    const hit = sk ? snapGet(sk) : undefined;
    if (hit) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch); g.drawImage(hit.canvas, 0, 0); return; }
    paintSurface(g, surf, { cam, W, H, fit, step: moving ? step * 2 : step, cssW: box.w, cssH: box.h, dpr: cw / box.w, detail });
    if (sk) { const sc = document.createElement('canvas'); sc.width = cw; sc.height = ch; const sg = sc.getContext('2d'); if (sg) { sg.drawImage(c, 0, 0); snapPut(sk, { canvas: sc, partial: false }); } }
    if (!detail) gateSpend(performance.now() - t0);
    clearTimeout(fine.current);
    if (moving) fine.current = window.setTimeout(() => draw.current(undefined, true), 170);
  };
  useEffect(() => {
    const was = prevCam.current;
    if (was !== cam) camAt.current = performance.now();
    prevCam.current = cam;
    request();
    return () => { clearTimeout(fine.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surf, cam, box.w, box.h, step, fit, quality, detail]);
  useEffect(() => () => { cancelAnimationFrame(raf.current); raf.current = 0; }, []);

  // The view in pixels of the screen: a drag of one pixel is 720 / width of the picture units, so the picture follows the pointer whatever size the window has.
  const unit = () => { const r = cv.current?.getBoundingClientRect(); return r && r.width ? Math.max(W / r.width, H / r.height) : 1; };
  const zoomBy = (f: number, cx?: number, cy?: number) => setCam((c) => {
    const zoom = clampZoom(c.zoom * f);
    if (cx === undefined || cy === undefined || !cv.current) return { ...c, zoom };
    const p = framePoint(cv.current.getBoundingClientRect(), W, H, cx, cy), k = zoom / c.zoom; // keep the point under the pointer where it is
    return { ...c, zoom, ox: p.x - (p.x - c.ox - W / 2) * k - W / 2, oy: p.y - (p.y - c.oy - H / 2) * k - H / 2 };
  });
  useGraphGestures(cv, {
    rotate: (dx, dy) => setCam((c) => ({ ...c, az: c.az + dx * 0.01, el: clampEl(c.el + dy * 0.01) })),
    pan: (dx, dy) => { const u = unit(); setCam((c) => ({ ...c, ox: c.ox + dx * u, oy: c.oy + dy * u })); },
    zoom: zoomBy,
    reset: () => setCam(CAM0),
  }, detail);
  const title = surf.surfaces.map((s) => `z = ${s.expr}`).join(' ; ');
  const canvas = (
    <canvas ref={cv} className={`art eqplot surf3d nes-graph${detail ? ' gv' : ''}`} role="img" aria-label={tr('3D graph of {title}', { title })} title={title} data-i18n-exempt="math"
      data-cam={`${az.toFixed(3)} ${el.toFixed(3)} ${zoom.toFixed(3)} ${ox.toFixed(1)} ${oy.toFixed(1)}`}
      tabIndex={detail ? 0 : undefined} data-interactive={detail ? '' : undefined} />
  );
  if (!detail) return canvas;
  return (
    <div className="gv-wrap">
      {canvas}
      <GraphTools three onZoom={(f) => zoomBy(f)} onReset={() => setCam(CAM0)} />
    </div>
  );
});
