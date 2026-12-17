// The pictures of the Map and the Globe modules, drawn by NMS (the Nicque Mapping System, src/nms). Both are used twice: small and still on the node,
// and big and draggable in the full-size window (`interactive`).
//   MapView   — the NMS map in one of four modes (Street, Night, Satellite, Terrain), with the Globe's locator (and a pin) on the exact spot, the border of an
//               administrative area in the accent colour and the line of a road laid over it (core/geo.ts has the tile arithmetic). Dragging moves the picture without
//               drawing it again: it is drawn bigger than the window and drawn again only when the window nears its edge.
//   GlobeView — the NMS globe in the same four modes: coastlines, borders, rivers, lakes, mountains and names, no street data.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_ZOOM, clamp, fromPixel, placeLabel, toPixel, unproject, wrapLon, zoomFor, type Place } from '../core/geo';
import { getLang, tr } from '../i18n';
import { useStore } from '../state/store';
import { drawGlobe, type GlobeFacing } from '../nms/globe';
import { renderGeometry, renderLabels, sceneOrigin, type MapOpts, type MapStatus, type Rect } from '../nms/render';
import { drawLocator, drawPlaceLines, LOCATOR } from '../nms/overlay';
import { isReducedMotion } from './motion';
import { onFontLoad } from '../nms/fonts';
import { onRasterLoad } from '../nms/raster';
import { isMode, type Mode } from '../nms/style';
import { dataZoom, onTileLoad } from '../nms/tiles';
import { drawTransit, onTransitLoad, transitView } from '../nms/transit';
import { onOnlineChange } from '../nms/online';
import { Icon } from './icons';

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Whether the element is on screen (with a margin). A map or globe that is scrolled or panned out of view does not draw, so a workspace of a hundred of them
 *  costs what the few in view cost; `onShow` draws it again when it comes back. */
function useVisible(ref: React.RefObject<HTMLElement | null>, onShow: () => void) {
  const vis = useRef(typeof IntersectionObserver === 'undefined');
  const cb = useRef(onShow);
  cb.current = onShow;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => {
      for (const e of es) { const was = vis.current; vis.current = e.isIntersecting; if (e.isIntersecting && !was) cb.current(); }
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return vis;
}

// ---- Map -----------------------------------------------------------------------------------------------------------------------

interface MapProps { place?: Place; fit?: boolean; zoom?: number; marker?: boolean; style?: string; interactive?: boolean; mode?: string; labels?: boolean; transit?: boolean }
interface MapState { lat: number; lon: number; z: number }

/** The font stack of the surrounding interface, for the names NMS writes on a canvas. */
const fontOf = (el: HTMLElement | null) => (el ? getComputedStyle(el).fontFamily : '') || 'sans-serif';
const dprNow = () => Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);

/** How far past the edge of the window the picture of an interactive map is drawn. Dragging only moves that picture (the browser does it, with no drawing at all); it is drawn
 *  again, once, when the window is about to reach its edge. The bigger the margin, the rarer the drawing, the more it costs: a fifth of the window, kept under 12 million pixels. */
function scenePad(w: number, h: number, dpr: number): number {
  let pad = Math.round(Math.min(220, Math.max(48, Math.min(w, h) * 0.22)));
  while (pad > 24 && (w + 2 * pad) * (h + 2 * pad) * dpr * dpr > 12e6) pad -= 12;
  return pad;
}

export function MapView({ place, fit = true, zoom = 16, marker = true, style = 'dark', interactive = false, mode: modeProp = 'street', labels = true, transit = true }: MapProps) {
  const [ref, size] = useSize();
  const lang = useStore((s) => s.settings.language);
  const mode: Mode = isMode(modeProp) ? modeProp : 'street';
  const light = (mode === 'street' && style === 'light') || mode === 'terrain';
  const sized = size.w > 0 && size.h > 0;
  const home = useMemo<MapState | null>(() => {
    if (!place || !sized) return null;
    const b = place.bbox;
    const centre = place.outline || place.lines ? { lat: (b[0] + b[2]) / 2, lon: (b[1] + b[3]) / 2 } : place;
    return { lat: centre.lat, lon: centre.lon, z: zoomFor(place, fit, zoom, size.w, size.h) };
  }, [place, fit, zoom, sized, size.w, size.h]);
  const [moved, setMoved] = useState<{ home: MapState | null; v: MapState } | null>(null);
  const v = moved && moved.home === home ? moved.v : home; // a new place (or setting) puts the view back on it
  const set = (n: MapState) => setMoved({ home, v: n });
  const drag = useRef<{ x: number; y: number; px: number; py: number; z: number; moved: boolean } | null>(null);
  const pan = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const mk = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<MapStatus>({ busy: false, failed: false, credit: '' });
  // the setting “Show online map services”, and whether the metro lines of the view could not be had (every mirror failed, or none gave their geometry)
  const online = useStore((s) => s.settings.onlineMaps !== false);
  const [transitDown, setTransitDown] = useState(false);

  // The view being looked at. While a finger or the mouse drags, it runs ahead of React: nothing but the position of the picture changes, so a drag costs no render at all.
  const cur = useRef<MapState | null>(v);
  if (!drag.current) cur.current = v;
  // What is painted on the canvas: its zoom and the world pixel of its top-left corner.
  const scene = useRef<{ z: number; ox: number; oy: number } | null>(null);
  const pad = interactive && sized ? scenePad(size.w, size.h, dprNow()) : 0;
  const sw = size.w + 2 * pad, sh = size.h + 2 * pad;

  // NMS draws the picture in two layers: the ground (streets, buildings, water, imagery) on one canvas and the names, the border and the road of the place on another one on top.
  // The ground keeps its pixels: a drag shifts them and draws only the strip that has come into view, a tile that arrives is drawn in its own place, and nothing else is drawn
  // again. The names are laid out again each time, because what fits beside what depends on the whole view.
  const visible = useVisible(ref, () => { dirtyAll.current = true; schedule(); });
  const lv = useRef<HTMLCanvasElement>(null);
  /** What the ground canvas shows: the settings it was drawn with, its zoom and the world pixel of its top-left corner, and the view it was drawn for. */
  const ground = useRef<{ key: string; z: number; ox: number; oy: number; view: MapState; opts: MapOpts; sw: number; sh: number } | null>(null);
  /** Places of the ground to draw again (world pixels at the zoom of the ground), or all of it. */
  const dirty = useRef<{ x0: number; y0: number; x1: number; y1: number }[]>([]);
  const dirtyAll = useRef(true);
  const lastLabels = useRef(0);
  /** Blocks of the picture (canvas pixels) that are still to be drawn: a strip a drag has uncovered, or the place of a tile that has arrived, is cut into small blocks and drawn a few per frame,
   *  the ones nearest the window first, so that no single frame has to draw a whole strip of buildings. */
  const pending = useRef<Rect[]>([]);
  const drainer = useRef(0);
  const batchN = useRef(2);
  const lastDrain = useRef(0);
  const labelFrame = useRef(0);
  const labelTimer = useRef(0);
  const labelScene = useRef<{ ox: number; oy: number } | null>(null);
  const failedRef = useRef(false);
  const paint = useRef<() => void>(() => undefined);
  /** The part of a rectangle, cut into blocks of about 96 px (their edges on whole device pixels, so that blocks next to each other leave no seam). */
  const blocksOf = (r: Rect, d: number, out: Rect[]) => {
    const x0 = Math.max(0, r.x0), y0 = Math.max(0, r.y0), x1 = Math.min(sw, r.x1), y1 = Math.min(sh, r.y1);
    if (x1 - x0 < 1 / d || y1 - y0 < 1 / d) return;
    const nx = Math.max(1, Math.round((x1 - x0) / 96)), ny = Math.max(1, Math.round((y1 - y0) / 96));
    const edge = (a: number, b: number, i: number, n: number) => (i === 0 ? a : i === n ? b : Math.round((a + ((b - a) * i) / n) * d) / d);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push({ x0: edge(x0, x1, i, nx), x1: edge(x0, x1, i + 1, nx), y0: edge(y0, y1, j, ny), y1: edge(y0, y1, j + 1, ny) });
  };
  /** The next few blocks to draw: the ones nearest the middle of the window now. */
  const takeBatch = (): Rect[] => {
    const gr = ground.current, c0 = cur.current;
    if (!gr || !c0) return [];
    const C = toPixel(c0.lat, c0.lon, gr.z), fx = C.x - gr.ox, fy = C.y - gr.oy;
    const dist = (r: Rect) => Math.hypot((r.x0 + r.x1) / 2 - fx, (r.y0 + r.y1) / 2 - fy);
    pending.current.sort((p, q) => dist(p) - dist(q));
    return pending.current.splice(0, batchN.current);
  };
  const drain = () => {
    drainer.current = 0;
    const gr = ground.current, c = cv.current;
    if (!gr || !c || !pending.current.length) return;
    if (!visible.current) { pending.current = []; dirtyAll.current = true; return; }
    const now = performance.now(), dt = now - lastDrain.current;
    lastDrain.current = now;
    // as many blocks a frame as the frames can stand: more while they are quick, fewer when they are slow
    batchN.current = dt < 17.5 ? Math.min(batchN.current + 1, 10) : dt >= 19 ? 1 : batchN.current;
    try { renderGeometry(c, gr.sw, gr.sh, gr.view, gr.opts, takeBatch()); } catch { pending.current = []; }
    if (pending.current.length) drainer.current = requestAnimationFrame(drain);
  };
  /** The names, the border of the place and the metro lines, laid out for the view the ground was drawn for. */
  const labelsPass = useRef<() => void>(() => undefined);
  labelsPass.current = () => {
    if (labelFrame.current) { cancelAnimationFrame(labelFrame.current); labelFrame.current = 0; }
    if (labelTimer.current) { clearTimeout(labelTimer.current); labelTimer.current = 0; }
    const l = lv.current, gr = ground.current;
    if (!l || !gr) return;
    const d = gr.opts.dpr, light2 = gr.opts.light;
    let down = false;
    try {
      renderLabels(l, gr.sw, gr.sh, gr.view, gr.opts, true, transit ? (g3, f3) => { const tv = transitView(f3.z, f3.ox, f3.oy, f3.w, f3.h); down = tv.failed; drawTransit(g3, tv.segs, f3, light2); } : undefined);
      setTransitDown((p) => (p === down ? p : down));
      const g = place && !failedRef.current ? l.getContext('2d') : null;
      if (g && place) { g.setTransform(d, 0, 0, d, 0, 0); try { drawPlaceLines(g, place, { W: 256 * 2 ** gr.z, ox: gr.ox, oy: gr.oy, w: gr.sw, h: gr.sh }, light); } catch { /* the map stays without its border */ } }
    } catch { /* a canvas that cannot draw leaves the locator in place */ }
    labelScene.current = { ox: gr.ox, oy: gr.oy };
    l.style.transform = '';
    lastLabels.current = performance.now();
  };
  /** Lays the names out again at most a few times a second: what fits beside what is measured anew every time, and a map that is scrolling, dragging or receiving tiles
   *  must not pay for that measurement on every frame. The trailing timer makes sure that the last change always lands. */
  const scheduleLabels = () => {
    if (labelFrame.current || labelTimer.current) return;
    const wait = 150 - (performance.now() - lastLabels.current);
    if (wait <= 0) labelFrame.current = requestAnimationFrame(() => labelsPass.current());
    else labelTimer.current = window.setTimeout(() => { labelTimer.current = 0; scheduleLabels(); }, wait);
  };
  paint.current = () => {
    const c = cv.current, l = lv.current, v0 = cur.current;
    if (!c || !l || !v0 || !sized || !visible.current) return;
    const d = dprNow();
    const opts: MapOpts = { mode, lang, labels, light: style === 'light', font: fontOf(ref.current), dpr: d };
    const key = `${mode}|${lang}|${style}|${labels}|${sw}x${sh}|${d}`;
    const t0 = performance.now();
    const view: MapState = { lat: v0.lat, lon: v0.lon, z: v0.z };
    const { ox, oy } = sceneOrigin(v0, sw, sh);
    const gr = ground.current;
    let regions: Rect[] | null = null;
    if (gr && !dirtyAll.current && gr.key === key && gr.z === v0.z) {
      const dx = gr.ox - ox, dy = gr.oy - oy;
      regions = [];
      if (dx || dy) {
        const g2 = c.getContext('2d');
        if (Math.abs(dx) >= sw || Math.abs(dy) >= sh || !g2 || !Number.isInteger(dx * d) || !Number.isInteger(dy * d)) regions = null;
        else {
          // the picture moves with the view: its pixels are shifted, and only the strips that were not there are drawn
          g2.save(); g2.setTransform(1, 0, 0, 1, 0, 0); g2.globalCompositeOperation = 'copy'; g2.drawImage(c, dx * d, dy * d); g2.restore();
          // the blocks that are still to be drawn move with the picture
          pending.current = pending.current.map((r) => ({ x0: r.x0 + dx, y0: r.y0 + dy, x1: r.x1 + dx, y1: r.y1 + dy })).filter((r) => r.x1 > 0 && r.y1 > 0 && r.x0 < sw && r.y0 < sh);
          if (dx > 0) regions.push({ x0: 0, y0: 0, x1: dx, y1: sh }); else if (dx < 0) regions.push({ x0: sw + dx, y0: 0, x1: sw, y1: sh });
          if (dy > 0) regions.push({ x0: 0, y0: 0, x1: sw, y1: dy }); else if (dy < 0) regions.push({ x0: 0, y0: sh + dy, x1: sw, y1: sh });
        }
      }
      // tiles that arrived and have not been drawn yet
      if (regions) for (const q of dirty.current) regions.push({ x0: q.x0 - ox, y0: q.y0 - oy, x1: q.x1 - ox, y1: q.y1 - oy });
    }
    dirty.current = [];
    const full = regions === null;
    let st: MapStatus;
    ground.current = { key, z: v0.z, ox, oy, view, opts, sw, sh };
    // The canvas starts at the browser's default size: size it before the first draw, so that even the first picture goes on block by block instead of one frame drawing all of it.
    if (c.width !== Math.round(sw * d) || c.height !== Math.round(sh * d)) { c.width = Math.round(sw * d); c.height = Math.round(sh * d); }
    try {
      let batch: Rect[];
      if (regions) { const blocks: Rect[] = []; for (const r of regions) blocksOf(r, d, blocks); pending.current.push(...blocks); batch = takeBatch(); }
      else {
        // the whole picture, cut into blocks: a frame draws a few of them, the middle of the window first, so that no single frame has to draw a whole map at once
        pending.current = [];
        blocksOf({ x0: 0, y0: 0, x1: sw, y1: sh }, d, pending.current);
        batch = takeBatch();
      }
      st = renderGeometry(c, sw, sh, view, opts, batch);
    } catch { st = { busy: false, failed: true, credit: '' }; } // a canvas that cannot draw leaves the locator in place
    failedRef.current = st.failed;
    dirtyAll.current = false;
    scene.current = { z: v0.z, ox, oy };
    if (pending.current.length && !drainer.current) drainer.current = requestAnimationFrame(drain);
    if (full || !labelScene.current) labelsPass.current();
    else {
      // the names follow in a moment; until then the old ones are held where they belong
      const ls = labelScene.current;
      l.style.transform = ls.ox !== ox || ls.oy !== oy ? `translate(${ls.ox - ox}px,${ls.oy - oy}px)` : '';
      // while a drag runs the whole layer moves with the picture: the names are laid out again when it ends, not on every strip it uncovers
      if (!drag.current) scheduleLabels();
    }
    const perf = (globalThis as { __nmsPerf?: number[] }).__nmsPerf;
    if (perf) perf.push(performance.now() - t0);
    setStatus((p) => (p.busy === st.busy && p.credit === st.credit && p.failed === st.failed ? p : st));
    placeLocator();
    shift();
  };
  /** The locator rests on the spot of the place, in the picture. */
  const placeLocator = () => {
    const m = mk.current, s = scene.current;
    if (!m) return;
    if (!place || !marker || !s) { m.style.display = 'none'; return; }
    const d = dprNow();
    if (m.width !== Math.round(LOCATOR.w * d)) { m.width = Math.round(LOCATOR.w * d); m.height = Math.round(LOCATOR.h * d); }
    const p = toPixel(place.lat, place.lon, s.z), Wd = 256 * 2 ** s.z;
    let x = p.x - s.ox;
    while (x < sw / 2 - Wd / 2) x += Wd;
    while (x > sw / 2 + Wd / 2) x -= Wd;
    m.style.display = '';
    m.style.left = `${x - LOCATOR.ax}px`; m.style.top = `${p.y - s.oy - LOCATOR.ay}px`;
    drawMk(performance.now());
  };
  const drawMk = (t: number) => {
    const m = mk.current, g = m?.getContext('2d');
    if (!m || !g || m.style.display === 'none') return;
    const d = dprNow();
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, LOCATOR.w, LOCATOR.h);
    drawLocator(g, t, LOCATOR.ax, LOCATOR.ay, { light, pin: true, still: isReducedMotion() });
  };
  const drawMkRef = useRef(drawMk);
  drawMkRef.current = drawMk;
  /** Moves the picture to where the view is now (a whole number of device pixels); returns how far from its place it is. */
  const shift = (): number => {
    const s = scene.current, v0 = cur.current, p = pan.current;
    if (!s || !v0 || !p || v0.z !== s.z) return 0;
    const C = toPixel(v0.lat, v0.lon, s.z), d = dprNow();
    const dx = Math.round((s.ox + sw / 2 - C.x) * d) / d, dy = Math.round((s.oy + sh / 2 - C.y) * d) / d;
    p.style.transform = dx || dy ? `translate3d(${dx}px,${dy}px,0)` : '';
    return Math.max(Math.abs(dx), Math.abs(dy));
  };
  const frame = useRef(0);
  const lastPaint = useRef(0);
  const schedule = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => { frame.current = 0; lastPaint.current = performance.now(); paint.current(); });
  }, []);
  /** A tile that arrives is drawn in its own place on the ground; the names are laid out again, while dragging at most ten times a second. */
  const scheduleData = useCallback((tz?: number, tx?: number, ty?: number) => {
    const s = ground.current;
    if (!s || !visible.current) dirtyAll.current = true;
    else if (tz === undefined || tx === undefined || ty === undefined) dirtyAll.current = true;
    else if (tz === dataZoom(s.z)) {
      const W = 256 * 2 ** s.z, size = W / 2 ** tz;
      for (const k of [-W, 0, W]) dirty.current.push({ x0: tx * size + k, y0: ty * size, x1: (tx + 1) * size + k, y1: (ty + 1) * size });
      if (dirty.current.length > 64) dirtyAll.current = true;
    } else if (tz > dataZoom(s.z)) { /* a tile nobody looks at any more */ return; }
    if (!drag.current) { schedule(); return; }
    const wait = 100 - (performance.now() - lastPaint.current);
    if (wait <= 0) schedule(); else window.setTimeout(() => { if (drag.current) schedule(); }, wait);
  }, [schedule, visible]);
  useEffect(() => { schedule(); }, [schedule, v?.lat, v?.lon, v?.z, size.w, size.h, mode, lang, labels, style, place, marker, transit]);
  useEffect(() => {
    const a = onTileLoad(scheduleData), b = onRasterLoad(() => { dirtyAll.current = true; scheduleData(); }), c = onFontLoad(() => scheduleData(0, 0, 0)), t = onTransitLoad(() => scheduleData(0, 0, 0)), o = onOnlineChange(() => scheduleData());
    return () => { a(); b(); c(); t(); o(); if (frame.current) cancelAnimationFrame(frame.current); frame.current = 0; if (drainer.current) cancelAnimationFrame(drainer.current); drainer.current = 0; if (labelFrame.current) cancelAnimationFrame(labelFrame.current); labelFrame.current = 0; if (labelTimer.current) clearTimeout(labelTimer.current); labelTimer.current = 0; };
  }, [scheduleData]);
  // While data is still on its way the picture is asked again now and then, so that a name or a street that arrives is never left out.
  useEffect(() => {
    if (!status.busy) return;
    const t = setInterval(() => { if (visible.current && !drag.current) schedule(); }, 700);
    return () => clearInterval(t);
  }, [status.busy, schedule, visible]);
  // The locator spreads its ring a few times a second while the map is on screen; only its own small canvas is drawn.
  useEffect(() => {
    if (!sized || !place || !marker) return;
    let raf = 0, last = 0;
    const tick = (now: number) => { raf = requestAnimationFrame(tick); if (!visible.current || now - last < (interactive ? 50 : 90)) return; last = now; drawMkRef.current(now); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sized, place, marker, interactive, visible]);

  const zoomBy = (dz: number, cx = size.w / 2, cy = size.h / 2) => {
    const c0 = cur.current;
    if (!c0) return;
    const z = clamp(c0.z + dz, 1, MAX_ZOOM);
    if (z === c0.z) return;
    const C = toPixel(c0.lat, c0.lon, c0.z);
    const under = fromPixel(C.x - size.w / 2 + cx, C.y - size.h / 2 + cy, c0.z);
    const u = toPixel(under.lat, under.lon, z);
    const c = fromPixel(u.x - (cx - size.w / 2), u.y - (cy - size.h / 2), z);
    set({ lat: clamp(c.lat, -85, 85), lon: wrapLon(c.lon), z });
  };
  const wheel = useRef(zoomBy);
  wheel.current = zoomBy;
  useEffect(() => {
    const el = ref.current;
    if (!el || !interactive) return;
    let acc = 0;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      acc += e.deltaY;
      if (Math.abs(acc) < 40) return;
      const r = el.getBoundingClientRect();
      wheel.current(acc < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
      acc = 0;
    };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [interactive, ref]);

  // dragging: the pointer moves the view, the picture follows it by position alone, and is drawn again only when it has moved most of the way to its margin
  const dragTick = useRef(0);
  const follow = () => {
    if (dragTick.current) return;
    dragTick.current = requestAnimationFrame(() => {
      dragTick.current = 0;
      if (!drag.current) return;
      if (shift() > pad * 0.6) { lastPaint.current = performance.now(); paint.current(); }
    });
  };
  useEffect(() => () => { if (dragTick.current) cancelAnimationFrame(dragTick.current); }, []);
  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && cur.current) set(cur.current); // React learns where the view ended up
  };

  // one line over the corner of the picture when something the map would show is missing, and why
  const notice = !online ? tr('Online map services are off. Showing the built-in map only.') : transit && transitDown ? tr('Metro lines unavailable') : '';

  return (
    <div ref={ref} className={`mapv ${light ? 'light' : 'dark'} mode-${mode} ${interactive ? 'live' : ''}`}
      {...(interactive ? {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
          if ((e.target as HTMLElement).closest('.place-ctl, .mapv-credit')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const c0 = cur.current;
          if (c0) { const C = toPixel(c0.lat, c0.lon, c0.z); drag.current = { x: e.clientX, y: e.clientY, px: C.x, py: C.y, z: c0.z, moved: false }; }
        },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
          const d = drag.current;
          if (!d) return;
          if (!d.moved && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 2) return;
          d.moved = true;
          const c = fromPixel(d.px - (e.clientX - d.x), d.py - (e.clientY - d.y), d.z);
          cur.current = { lat: clamp(c.lat, -85, 85), lon: wrapLon(c.lon), z: d.z };
          follow();
        },
        onPointerUp: endDrag, onPointerCancel: endDrag,
        onDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); zoomBy(1, e.clientX - r.left, e.clientY - r.top); },
      } : {})}>
      <div ref={pan} className="mapv-pan" style={{ left: -pad, top: -pad, width: sw, height: sh }}>
        <canvas ref={cv} className="mapv-canvas" role="img" aria-label={place ? placeLabel(place, getLang()) : tr('Map')} />
        <canvas ref={lv} className="mapv-canvas mapv-names" aria-hidden="true" />
        <canvas ref={mk} className="mapv-locator" width={LOCATOR.w} height={LOCATOR.h} aria-hidden="true" style={{ display: 'none' }} />
      </div>
      <span className="mapv-credit">
        {interactive
          ? <>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · NMS{status.credit ? ` · ${status.credit}` : ''}</>
          : '© OpenStreetMap contributors · NMS'}
      </span>
      {notice && <span className="mapv-status" role="status" title={notice}>{notice}</span>}
      {interactive && (
        <div className="place-ctls">
          <button type="button" className="place-ctl" aria-label={tr('Zoom in')} title={tr('Zoom in')} disabled={!v || v.z >= MAX_ZOOM} onClick={() => zoomBy(1)}><Icon name="plus" size={15} /></button>
          <button type="button" className="place-ctl" aria-label={tr('Zoom out')} title={tr('Zoom out')} disabled={!v || v.z <= 1} onClick={() => zoomBy(-1)}><Icon name="minus" size={15} /></button>
          <button type="button" className="place-ctl" aria-label={tr('Back to the place')} title={tr('Back to the place')} disabled={!home} onClick={() => setMoved(null)}><Icon name="focus" size={15} /></button>
        </div>
      )}
    </div>
  );
}

// ---- Globe ---------------------------------------------------------------------------------------------------------------------

interface GlobeProps { place?: Place; borders?: boolean; grid?: boolean; marker?: boolean; spin?: boolean; interactive?: boolean; mode?: string; labels?: boolean }
type Facing = GlobeFacing;


export function GlobeView({ place, borders = true, grid = true, marker = true, spin = false, interactive = false, mode: modeProp = 'street', labels = true }: GlobeProps) {
  const [ref, size] = useSize();
  const lang = useStore((s) => s.settings.language);
  const mode: Mode = isMode(modeProp) ? modeProp : 'street';
  const [credit, setCredit] = useState('');
  const cv = useRef<HTMLCanvasElement>(null);
  const facing = useRef<Facing>({ lat: 20, lon: 0, k: 1 });
  const goal = useRef<Facing | null>(null);
  const drag = useRef<{ x: number; y: number; lat: number; lon: number } | null>(null);
  const opts = useRef<GlobeProps>({});
  opts.current = { place, borders, grid, marker, spin, mode, labels };
  const dirty = useRef(true);
  const langRef = useRef(lang);
  langRef.current = lang;
  useEffect(() => { dirty.current = true; }, [mode, labels, lang, borders, grid, marker]);
  useEffect(() => onRasterLoad(() => { dirty.current = true; }), []);
  useEffect(() => onFontLoad(() => { dirty.current = true; }), []);
  useEffect(() => onOnlineChange(() => { dirty.current = true; }), []);
  const online = useStore((s) => s.settings.onlineMaps !== false);
  const onScreen = useVisible(ref, () => { dirty.current = true; });

  // A new place: turn to face it (an area is looked at from further away than a point).
  useEffect(() => {
    if (!place) return;
    const span = Math.max(place.bbox[2] - place.bbox[0], place.bbox[3] - place.bbox[1]);
    goal.current = { lat: clamp(place.lat, -80, 80), lon: place.lon, k: interactive ? 1 : clamp(1 + Math.log2(Math.max(1, 40 / Math.max(span, 1))) * 0.35, 1, 1.9) };
    dirty.current = true;
  }, [place, interactive]);

  useEffect(() => {
    if (!size.w || !size.h) return;
    let raf = 0, last = performance.now(), pulsed = 0, lastBusy = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(64, now - last); last = now;
      if (!onScreen.current) return; // out of view: nothing is drawn, nothing is turned
      const f = facing.current, g = goal.current;
      if (g) {
        const dl = ((g.lon - f.lon + 540) % 360) - 180;
        f.lon = wrapLon(f.lon + dl * Math.min(1, dt / 160)); f.lat += (g.lat - f.lat) * Math.min(1, dt / 160); f.k += (g.k - f.k) * Math.min(1, dt / 160);
        if (Math.abs(dl) < 0.05 && Math.abs(g.lat - f.lat) < 0.05 && Math.abs(g.k - f.k) < 0.003) goal.current = null;
        dirty.current = true;
      }
      if (opts.current.spin && !drag.current && !goal.current) { f.lon = wrapLon(f.lon + dt * 0.012); dirty.current = true; }
      // The marker pulses while it faces us, so the picture is redrawn a few times a second even at rest.
      if (opts.current.place && opts.current.marker !== false && now - pulsed > (interactive ? 66 : 90)) { dirty.current = true; pulsed = now; }
      if (dirty.current && cv.current) {
        dirty.current = false;
        const o = opts.current;
        let st: { busy: boolean; credit: string };
        try { st = drawGlobe(cv.current, size.w, size.h, f, { place: o.place, borders: o.borders, grid: o.grid, marker: o.marker, spin: o.spin, mode: isMode(o.mode) ? o.mode : 'street', labels: o.labels !== false, lang: langRef.current, font: fontOf(ref.current) }, now, Math.min(2, window.devicePixelRatio || 1)); } catch { st = { busy: false, credit: '' }; }
        if (st.busy) dirty.current = now - lastBusy > 300 ? ((lastBusy = now), true) : false;
        setCredit((c) => (c === st.credit ? c : st.credit));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size.w, size.h, interactive, onScreen]);

  const radius = () => (Math.min(size.w, size.h) / 2 - 3) * facing.current.k;
  const turn = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const k = (180 / Math.PI) / radius();
    facing.current = { ...facing.current, lon: wrapLon(d.lon - (e.clientX - d.x) * k), lat: clamp(d.lat + (e.clientY - d.y) * k, -85, 85) };
    goal.current = null; dirty.current = true;
  };
  const home = useCallback(() => {
    if (place) goal.current = { lat: clamp(place.lat, -80, 80), lon: place.lon, k: 1 };
  }, [place]);
  const zoom = (d: number) => { goal.current = { ...(goal.current ?? facing.current), k: clamp((goal.current ?? facing.current).k * d, 0.6, 8) }; };
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const el = ref.current;
    if (!el || !interactive) return;
    const h = (e: WheelEvent) => { e.preventDefault(); zoomRef.current(e.deltaY < 0 ? 1.18 : 1 / 1.18); };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [interactive, ref]);

  return (
    <div ref={ref} className={`globev ${interactive ? 'live' : ''}`}
      {...(interactive ? {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { if ((e.target as HTMLElement).closest('.place-ctl')) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, lat: facing.current.lat, lon: facing.current.lon }; },
        onPointerMove: turn, onPointerUp: () => { drag.current = null; }, onPointerCancel: () => { drag.current = null; },
        onDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => {
          const r = e.currentTarget.getBoundingClientRect(), R = radius();
          const q = unproject((e.clientX - r.left - size.w / 2) / R, -(e.clientY - r.top - size.h / 2) / R, facing.current.lat, facing.current.lon);
          if (q) goal.current = { lat: clamp(q.lat, -80, 80), lon: q.lon, k: facing.current.k };
        },
      } : {})}>
      <canvas ref={cv} role="img" aria-label={place ? tr('Globe showing {place}', { place: placeLabel(place, getLang()) }) : tr('Globe')} />
      {credit && <span className="mapv-credit globe-credit">{credit}</span>}
      {!online && (mode === 'satellite' || mode === 'terrain') && <span className="mapv-status" role="status" title={tr('Online map services are off. Showing the built-in map only.')}>{tr('Online map services are off. Showing the built-in map only.')}</span>}
      {interactive && (
        <div className="place-ctls">
          <button type="button" className="place-ctl" aria-label={tr('Zoom in')} title={tr('Zoom in')} onClick={() => zoom(1.3)}><Icon name="plus" size={15} /></button>
          <button type="button" className="place-ctl" aria-label={tr('Zoom out')} title={tr('Zoom out')} onClick={() => zoom(1 / 1.3)}><Icon name="minus" size={15} /></button>
          <button type="button" className="place-ctl" aria-label={tr('Back to the place')} title={tr('Back to the place')} disabled={!place} onClick={home}><Icon name="focus" size={15} /></button>
        </div>
      )}
    </div>
  );
}
