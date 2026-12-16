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
import { renderMap, sceneOrigin, type MapStatus } from '../nms/render';
import { drawLocator, drawPlaceLines, LOCATOR } from '../nms/overlay';
import { isReducedMotion } from './motion';
import { onFontLoad } from '../nms/fonts';
import { onRasterLoad } from '../nms/raster';
import { isMode, type Mode } from '../nms/style';
import { onTileLoad } from '../nms/tiles';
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

interface MapProps { place?: Place; fit?: boolean; zoom?: number; marker?: boolean; style?: string; interactive?: boolean; mode?: string; labels?: boolean }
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

export function MapView({ place, fit = true, zoom = 16, marker = true, style = 'dark', interactive = false, mode: modeProp = 'street', labels = true }: MapProps) {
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

  // The view being looked at. While a finger or the mouse drags, it runs ahead of React: nothing but the position of the picture changes, so a drag costs no render at all.
  const cur = useRef<MapState | null>(v);
  if (!drag.current) cur.current = v;
  // What is painted on the canvas: its zoom and the world pixel of its top-left corner.
  const scene = useRef<{ z: number; ox: number; oy: number } | null>(null);
  const pad = interactive && sized ? scenePad(size.w, size.h, dprNow()) : 0;
  const sw = size.w + 2 * pad, sh = size.h + 2 * pad;

  // NMS draws the picture; it is drawn again when the view, the mode or the language changes, when data or imagery arrives, and when a drag nears the edge of the picture.
  const visible = useVisible(ref, () => schedule());
  const paint = useRef<() => void>(() => undefined);
  paint.current = () => {
    const c = cv.current, v0 = cur.current;
    if (!c || !v0 || !sized || !visible.current) return;
    const d = dprNow();
    let st: MapStatus;
    try { st = renderMap(c, sw, sh, v0, { mode, lang, labels, light: style === 'light', font: fontOf(ref.current), dpr: d }); } catch { st = { busy: false, failed: true, credit: '' }; } // a canvas that cannot draw leaves the locator in place
    const { W, ox, oy } = sceneOrigin(v0, sw, sh);
    scene.current = { z: v0.z, ox, oy };
    const g = place && !st.failed ? c.getContext('2d') : null;
    if (g && place) { g.setTransform(d, 0, 0, d, 0, 0); try { drawPlaceLines(g, place, { W, ox, oy, w: sw, h: sh }, light); } catch { /* the map stays without its border */ } }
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
  /** Data that arrives while the map is being dragged does not draw it again at once: at most ten times a second. */
  const scheduleData = useCallback(() => {
    if (!drag.current) { schedule(); return; }
    const wait = 100 - (performance.now() - lastPaint.current);
    if (wait <= 0) schedule(); else window.setTimeout(() => { if (drag.current) schedule(); }, wait);
  }, [schedule]);
  useEffect(() => { schedule(); }, [schedule, v?.lat, v?.lon, v?.z, size.w, size.h, mode, lang, labels, style, place, marker]);
  useEffect(() => {
    const a = onTileLoad(scheduleData), b = onRasterLoad(scheduleData), c = onFontLoad(scheduleData);
    return () => { a(); b(); c(); if (frame.current) cancelAnimationFrame(frame.current); frame.current = 0; };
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
        <canvas ref={mk} className="mapv-locator" width={LOCATOR.w} height={LOCATOR.h} aria-hidden="true" style={{ display: 'none' }} />
      </div>
      <span className="mapv-credit">
        {interactive
          ? <><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" title="© OpenStreetMap contributors">OSM</a> · NMS{status.credit ? ` · ${status.credit}` : ''}</>
          : 'OSM · NMS'}
      </span>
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
