// The pictures of the Map and the Globe modules, drawn by NMS (the Nicque Mapping System, src/nms). Both are used twice: small and still on the node,
// and big and draggable in the full-size window (`interactive`).
//   MapView   — the NMS map in one of four modes (Street, Night, Satellite, Terrain), with the Globe's locator (and a pin) on the exact spot, the border of an
//               administrative area in the accent colour and the line of a road laid over it (core/geo.ts has the tile arithmetic). Dragging moves the picture without
//               drawing it again: the picture is a grid of small canvases (mapScene.ts); a drag moves the grid and only the chunks that come into view are drawn.
//   GlobeView — the NMS globe in the same four modes: coastlines, borders, rivers, lakes, mountains and names, no street data.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_ZOOM, clamp, fromPixel, placeLabel, toPixel, unproject, wrapLon, zoomFor, type Place } from '../core/geo';
import { getLang, tr } from '../i18n';
import { useStore } from '../state/store';
import { drawGlobe, warmRaster, type GlobeFacing } from '../nms/globe';
import type { MapOpts, MapStatus } from '../nms/render';
import { MapScene } from './mapScene';
import { drawLocator, LOCATOR } from '../nms/overlay';
import { isReducedMotion } from './motion';
import { onFontLoad } from '../nms/fonts';
import { onRasterLoad } from '../nms/raster';
import { isMode, type Mode } from '../nms/style';
import { onTileLoad } from '../nms/tiles';
import { onTransitLoad } from '../nms/transit';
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

/** The zoom at which a place fits, with the view centred on the place's own point (the pin): the box that has to fit is the place's box mirrored about the pin, so a place whose pin is
 *  not in the middle of its box (a road, a country with an overseas territory) is still wholly in view. For a place whose pin is the middle of its box this is the plain fit. */
function homeZoom(place: Place, fit: boolean, zoom: number, w: number, h: number): number {
  const b = place.bbox;
  const dLat = Math.min(85, Math.max(Math.abs(b[0] - place.lat), Math.abs(b[2] - place.lat)));
  const dLon = Math.min(180, Math.max(Math.abs(b[1] - place.lon), Math.abs(b[3] - place.lon)));
  const box: [number, number, number, number] = [place.lat - dLat, place.lon - dLon, place.lat + dLat, place.lon + dLon];
  return zoomFor({ ...place, bbox: box }, fit, zoom, w, h);
}

export function MapView({ place, fit = true, zoom = 16, marker = true, style = 'dark', interactive = false, mode: modeProp = 'street', labels = true, transit = true }: MapProps) {
  const [ref, size] = useSize();
  const lang = useStore((s) => s.settings.language);
  const mode: Mode = isMode(modeProp) ? modeProp : 'street';
  const light = (mode === 'street' && style === 'light') || mode === 'terrain';
  const sized = size.w > 0 && size.h > 0;
  // By default the view is centred on the locator pin: the place's own point, whatever the place is (a city, a road, a station).
  const home = useMemo<MapState | null>(() => {
    if (!place || !sized) return null;
    return { lat: place.lat, lon: place.lon, z: homeZoom(place, fit, zoom, size.w, size.h) };
  }, [place, fit, zoom, sized, size.w, size.h]);
  const [moved, setMoved] = useState<{ home: MapState | null; v: MapState } | null>(null);
  const v = moved && moved.home === home ? moved.v : home; // a new place (or setting) puts the view back on it
  const set = (n: MapState) => setMoved({ home, v: n });
  const drag = useRef<{ x: number; y: number; px: number; py: number; z: number; moved: boolean } | null>(null);
  const pan = useRef<HTMLDivElement>(null);
  const layersEl = useRef<HTMLDivElement>(null);
  const mk = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<MapStatus>({ busy: false, failed: false, credit: '' });
  // the setting “Show online map services”, and whether the metro lines of the view could not be had (every mirror failed, or none gave their geometry)
  const online = useStore((s) => s.settings.onlineMaps !== false);
  const [transitDown, setTransitDown] = useState(false);

  // The view being looked at. While a finger or the mouse drags, it runs ahead of React: nothing but the position of the layers changes, so a drag costs no render at all.
  const cur = useRef<MapState | null>(v);
  if (!drag.current) cur.current = v;

  // NMS draws the picture as a grid of small canvases (see mapScene.ts): a drag moves the grid, and what comes into view is drawn chunk by chunk.
  const scene = useRef<MapScene | null>(null);
  const raf = useRef(0);
  const wake = useRef(0);
  const font = useRef('');
  const tickRef = useRef<() => void>(() => undefined);
  const request = useCallback(() => { if (!raf.current) raf.current = requestAnimationFrame(() => tickRef.current()); }, []);
  const visible = useVisible(ref, request);

  /** The locator rests on the spot of the place, in the picture. */
  const placeLocator = () => {
    const m = mk.current, s = scene.current, c0 = cur.current;
    if (!m) return;
    if (!place || !marker || !s || !c0 || !sized) { m.style.display = 'none'; return; }
    const d = dprNow();
    if (m.width !== Math.round(LOCATOR.w * d)) { m.width = Math.round(LOCATOR.w * d); m.height = Math.round(LOCATOR.h * d); }
    const p = toPixel(place.lat, place.lon, c0.z), Wd = 256 * 2 ** c0.z;
    let x = p.x - s.vx;
    while (x < size.w / 2 - Wd / 2) x += Wd;
    while (x > size.w / 2 + Wd / 2) x -= Wd;
    m.style.display = '';
    m.style.left = `${Math.round((x - LOCATOR.ax) * d) / d}px`; m.style.top = `${Math.round((p.y - s.vy - LOCATOR.ay) * d) / d}px`;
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

  tickRef.current = () => {
    raf.current = 0;
    const s = scene.current, v0 = cur.current;
    if (!s || !v0 || !sized || !visible.current) return;
    if (!font.current) font.current = fontOf(ref.current);
    const opts: MapOpts = { mode, lang, labels, light: style === 'light', font: font.current, dpr: dprNow() };
    s.setView(v0, size.w, size.h, { opts, lightUi: light, place, transit, margin: interactive ? 128 : 0 });
    const r = s.step(performance.now());
    placeLocator();
    if (r.more) request();
    else if (r.wake) { clearTimeout(wake.current); wake.current = window.setTimeout(request, r.wake); }
  };
  useEffect(() => {
    const s = new MapScene(layersEl.current!, {
      onStatus: (st, down) => { setStatus((p) => (p.busy === st.busy && p.credit === st.credit && p.failed === st.failed ? p : st)); setTransitDown((p) => (p === down ? p : down)); },
    });
    scene.current = s;
    request();
    return () => { s.destroy(); scene.current = null; cancelAnimationFrame(raf.current); raf.current = 0; clearTimeout(wake.current); };
  }, [request]);
  useEffect(() => { font.current = ''; }, [lang]);
  useEffect(() => { request(); }, [request, v?.lat, v?.lon, v?.z, size.w, size.h, mode, lang, labels, style, place, marker, transit, interactive]);
  useEffect(() => {
    const ask = (f: () => void) => () => { f(); request(); };
    const a = onTileLoad((tz, tx, ty) => { scene.current?.tileLoaded(tz, tx, ty); request(); });
    const b = onRasterLoad(ask(() => scene.current?.markGround()));
    const c = onFontLoad(ask(() => scene.current?.markLabels()));
    const t = onTransitLoad(ask(() => scene.current?.markLabels()));
    const o = onOnlineChange(ask(() => scene.current?.markGround()));
    return () => { a(); b(); c(); t(); o(); };
  }, [request]);
  // While data is still on its way the picture is asked again now and then, so that a name or a street that arrives is never left out.
  useEffect(() => {
    if (!status.busy) return;
    const t = setInterval(() => { if (visible.current && !drag.current) { scene.current?.refreshBusy(); request(); } }, 700);
    return () => clearInterval(t);
  }, [status.busy, request, visible]);
  // The locator spreads its ring a few times a second while the map is on screen; only its own small canvas is drawn.
  useEffect(() => {
    if (!sized || !place || !marker) return;
    let r = 0, last = 0;
    const tick = (now: number) => { r = requestAnimationFrame(tick); if (!visible.current || now - last < (interactive ? 50 : 90)) return; last = now; drawMkRef.current(now); };
    r = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(r);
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

  // dragging: the pointer moves the view, the layers follow it by position alone, and the chunks that come into view are drawn a few a frame
  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    scene.current?.setDragging(false);
    if (d?.moved && cur.current) set(cur.current); // React learns where the view ended up
    request();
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
          if (!d.moved) scene.current?.setDragging(true);
          d.moved = true;
          const c = fromPixel(d.px - (e.clientX - d.x), d.py - (e.clientY - d.y), d.z);
          cur.current = { lat: clamp(c.lat, -85, 85), lon: wrapLon(c.lon), z: d.z };
          request();
        },
        onPointerUp: endDrag, onPointerCancel: endDrag,
        onDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); zoomBy(1, e.clientX - r.left, e.clientY - r.top); },
      } : {})}>
      <div ref={pan} className="mapv-pan">
        <canvas className="mapv-canvas" width={1} height={1} role="img" aria-label={place ? placeLabel(place, getLang()) : tr('Map')} />
        <div ref={layersEl} className="mapv-layers" />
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
  useEffect(() => {
    // A picture globe's imagery starts downloading at mount, not when the first frame gets around to asking for it.
    if (mode === 'satellite' || mode === 'terrain') warmRaster(mode);
  }, [mode]);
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
