// The pictures of the Map and the Globe modules, drawn by NMS (the Nicque Mapping System, src/nms). Both are used twice: small and still on the node,
// and big and draggable in the full-size window (`interactive`).
//   MapView   — the NMS map in one of four modes (Street, Night, Satellite, Terrain), with a pin on the exact spot, the outline of an area and the
//               highlight of a road laid over it by hand (core/geo.ts has the tile arithmetic).
//   GlobeView — the NMS globe in the same four modes: coastlines, borders, rivers, lakes, mountains and names, no street data.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_ZOOM, clamp, fromPixel, placeLabel, toPixel, unproject, wrapLon, zoomFor, type Place } from '../core/geo';
import { getLang, tr } from '../i18n';
import { useStore } from '../state/store';
import { drawGlobe, type GlobeFacing } from '../nms/globe';
import { renderMap, type MapStatus } from '../nms/render';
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
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<MapStatus>({ busy: false, failed: false, credit: '' });

  // NMS draws the picture; it is drawn again when the view, the mode or the language changes and when data or imagery arrives.
  const redraw = useRef<() => void>(() => undefined);
  const visible = useRef<{ current: boolean }>({ current: true });
  redraw.current = () => {
    const c = cv.current;
    if (!c || !v || !sized || !visible.current.current) return;
    let st: MapStatus;
    try { st = renderMap(c, size.w, size.h, v, { mode, lang, labels, light: style === 'light', font: fontOf(ref.current), dpr: Math.min(2, window.devicePixelRatio || 1) }); } catch { st = { busy: false, failed: true, credit: '' }; } // a canvas that cannot draw leaves the pin and the highlight in place
    setStatus((p) => (p.busy === st.busy && p.credit === st.credit && p.failed === st.failed ? p : st));
  };
  const frame = useRef(0);
  const schedule = useCallback(() => { if (frame.current) return; frame.current = requestAnimationFrame(() => { frame.current = 0; redraw.current(); }); }, []);
  visible.current = useVisible(ref, schedule);
  useEffect(() => { schedule(); }, [schedule, v?.lat, v?.lon, v?.z, size.w, size.h, mode, lang, labels, style]);
  useEffect(() => {
    const a = onTileLoad(schedule), b = onRasterLoad(schedule), c = onFontLoad(schedule);
    return () => { a(); b(); c(); if (frame.current) cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [schedule]);
  // While data is still on its way the picture is asked again now and then, so that a name or a street that arrives is never left out.
  useEffect(() => {
    if (!status.busy) return;
    const t = setInterval(() => { if (visible.current.current) schedule(); }, 700);
    return () => clearInterval(t);
  }, [status.busy, schedule]);

  let pin: { x: number; y: number } | null = null;
  let rings: string[] = [];
  let roads: string[] = [];
  let ox = 0, oy = 0;
  if (v && sized) {
    const c = toPixel(v.lat, v.lon, v.z);
    ox = c.x - size.w / 2; oy = c.y - size.h / 2;
    if (place) {
      const p = toPixel(place.lat, place.lon, v.z);
      pin = { x: p.x - ox, y: p.y - oy };
      const trace = (r: [number, number][]) => r.map(([lo, la]) => { const q = toPixel(la, lo, v.z); return `${(q.x - ox).toFixed(1)} ${(q.y - oy).toFixed(1)}`; }).join('L');
      rings = (place.outline ?? []).map((r) => 'M' + trace(r) + 'Z');
      roads = (place.lines ?? []).map((r) => 'M' + trace(r));
    }
  }

  const zoomBy = (dz: number, cx = size.w / 2, cy = size.h / 2) => {
    if (!v) return;
    const z = clamp(v.z + dz, 1, MAX_ZOOM);
    if (z === v.z) return;
    const under = fromPixel(ox + cx, oy + cy, v.z);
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

  const credit = status.credit ? `© OpenStreetMap contributors · NMS · ${status.credit}` : '© OpenStreetMap contributors · NMS';
  return (
    <div ref={ref} className={`mapv ${light ? 'light' : 'dark'} mode-${mode} ${interactive ? 'live' : ''}`}
      {...(interactive ? {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { if ((e.target as HTMLElement).closest('.place-ctl, .mapv-credit')) return; e.currentTarget.setPointerCapture(e.pointerId); if (v) drag.current = { x: e.clientX, y: e.clientY, px: toPixel(v.lat, v.lon, v.z).x, py: toPixel(v.lat, v.lon, v.z).y }; },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => { const d = drag.current; if (!d || !v) return; const c = fromPixel(d.px - (e.clientX - d.x), d.py - (e.clientY - d.y), v.z); set({ lat: clamp(c.lat, -85, 85), lon: wrapLon(c.lon), z: v.z }); },
        onPointerUp: () => { drag.current = null; }, onPointerCancel: () => { drag.current = null; },
        onDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); zoomBy(1, e.clientX - r.left, e.clientY - r.top); },
      } : {})}>
      <div className="mapv-tiles"><canvas ref={cv} className="mapv-canvas" role="img" aria-label={place ? placeLabel(place, getLang()) : tr('Map')} /></div>
      {sized && (rings.length > 0 || roads.length > 0 || pin) && (
        <svg className="mapv-over" width={size.w} height={size.h} aria-hidden="true">
          {rings.map((d, i) => <path key={i} d={d} className="mapv-area" />)}
          {roads.map((d, i) => <path key={`r${i}`} d={d} className="mapv-road" />)}
          {pin && marker && (
            <g transform={`translate(${pin.x} ${pin.y})`}>
              <circle r="4" className="mapv-spot" />
              <path d="M0 0C-6 -8 -8.5 -12 -8.5 -16a8.5 8.5 0 1 1 17 0c0 4 -2.5 8 -8.5 16z" className="mapv-pin" />
              <circle cy="-16" r="3" className="mapv-pin-dot" />
            </g>
          )}
        </svg>
      )}
      <span className="mapv-credit">
        {interactive
          ? <><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · NMS{status.credit ? ` · ${status.credit}` : ''}</>
          : credit}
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
