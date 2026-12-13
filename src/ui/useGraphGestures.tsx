// Dragging, panning, zooming and resetting for the full-size 2D and 3D graphs (the Calculus Engine's curves and surfaces, the vectors of the
// Linear Algebra Engine). One implementation for all of them, so they all behave the same:
//   mouse   drag turns a 3D graph and pans a 2D one; shift-drag, right-drag or middle-drag pans a 3D one; the wheel zooms about the pointer
//   touch   one finger turns (3D) or pans (2D); two fingers pinch to zoom and pan together
//   keys    arrows turn or pan, + and − zoom, 0 or Home resets;  double-click or double-tap resets
// The graph keeps the pointer (pointer capture), the page never scrolls or zooms underneath it (touch-action: none, a non-passive wheel
// listener that also keeps the workspace behind it from zooming), and every listener is removed when the graph goes away.
import { createContext, useContext, useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';
import { tr } from '../i18n';
import { Button } from './glass/kit';

export interface GestureHandlers {
  /** Turns the graph (3D only): pixels dragged. Without it a drag pans. */
  rotate?: (dx: number, dy: number) => void;
  /** Moves the graph: pixels dragged. */
  pan: (dx: number, dy: number) => void;
  /** Zooms by a factor (above 1 zooms in) about a point of the screen. */
  zoom: (factor: number, clientX: number, clientY: number) => void;
  reset: () => void;
}
export const KEY_STEP = 24;
export const clampZoom = (z: number, lo = 0.2, hi = 40) => Math.min(hi, Math.max(lo, z));

export function useGraphGestures(ref: RefObject<Element | null>, handlers: GestureHandlers, enabled = true) {
  const h = useRef(handlers);
  h.current = handlers;
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const pts = new Map<number, { x: number; y: number }>();
    let lastDist = 0, lastMid = { x: 0, y: 0 }, mode: 'rotate' | 'pan' = 'pan';
    const pair = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; };
    const down = (e: Event) => {
      const ev = e as PointerEvent;
      if (ev.pointerType === 'mouse' && ev.button > 2) return;
      try { (el as Element).setPointerCapture(ev.pointerId); } catch { /* not capturable */ }
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pts.size === 1) mode = h.current.rotate && ev.button === 0 && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey ? 'rotate' : 'pan';
      if (pts.size === 2) { const p = pair(); lastDist = p.d; lastMid = p.mid; }
      el.classList.add('grabbing');
      ev.preventDefault();
    };
    const move = (e: Event) => {
      const ev = e as PointerEvent, p = pts.get(ev.pointerId);
      if (!p) return;
      const dx = ev.clientX - p.x, dy = ev.clientY - p.y;
      p.x = ev.clientX; p.y = ev.clientY;
      if (pts.size === 1) { if (mode === 'rotate' && h.current.rotate) h.current.rotate(dx, dy); else h.current.pan(dx, dy); return; }
      const { d, mid } = pair();
      if (lastDist > 0 && d > 0) h.current.zoom(d / lastDist, mid.x, mid.y);
      h.current.pan(mid.x - lastMid.x, mid.y - lastMid.y);
      lastDist = d; lastMid = mid;
    };
    const up = (e: Event) => {
      const ev = e as PointerEvent;
      pts.delete(ev.pointerId);
      try { (el as Element).releasePointerCapture(ev.pointerId); } catch { /* already released */ }
      if (pts.size < 2) lastDist = 0;
      if (!pts.size) el.classList.remove('grabbing');
    };
    const wheel = (e: Event) => {
      const ev = e as WheelEvent;
      ev.preventDefault();
      ev.stopPropagation(); // the workspace behind the graph must not zoom or scroll as well
      const dy = ev.deltaY * (ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1);
      h.current.zoom(Math.exp(-dy * (ev.ctrlKey ? 0.012 : 0.0016)), ev.clientX, ev.clientY);
    };
    const dbl = (e: Event) => { e.preventDefault(); h.current.reset(); };
    const ctx = (e: Event) => e.preventDefault();
    const key = (e: Event) => {
      const ev = e as KeyboardEvent;
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const move2 = (dx: number, dy: number) => { if (h.current.rotate) h.current.rotate(dx, dy); else h.current.pan(-dx, -dy); };
      switch (ev.key) {
        case 'ArrowLeft': move2(-KEY_STEP, 0); break;
        case 'ArrowRight': move2(KEY_STEP, 0); break;
        case 'ArrowUp': move2(0, -KEY_STEP); break;
        case 'ArrowDown': move2(0, KEY_STEP); break;
        case '+': case '=': h.current.zoom(1.25, cx, cy); break;
        case '-': case '_': h.current.zoom(0.8, cx, cy); break;
        case '0': case 'Home': h.current.reset(); break;
        default: return;
      }
      ev.preventDefault();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('dblclick', dbl);
    el.addEventListener('contextmenu', ctx);
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up); el.removeEventListener('lostpointercapture', up); el.removeEventListener('wheel', wheel);
      el.removeEventListener('dblclick', dbl); el.removeEventListener('contextmenu', ctx); el.removeEventListener('keydown', key);
      el.classList.remove('grabbing');
    };
  }, [ref, enabled]);
}

/** Where the graph controls are drawn: a row of its own under the graph window (see MeterWindow). Without one they stay inside the graph. */
export const GraphToolsSlot = createContext<HTMLElement | null>(null);

/** The zoom in, zoom out and reset buttons of a full-size graph, with the one-line hint of what the mouse and the fingers do.
 *  They sit outside the graph window, at its far right, so they never cover the drawing. */
export function GraphTools({ onZoom, onReset, three }: { onZoom: (factor: number) => void; onReset: () => void; three?: boolean }) {
  const slot = useContext(GraphToolsSlot);
  const bar = (
    <div className={`gv-tools${slot ? ' outside' : ''}`} data-interactive>
      <Button type="button" variant="ghost" size="icon" aria-label={tr('Zoom in')} title={tr('Zoom in')} onClick={() => onZoom(1.25)}><Icon name="plus" size={15} /></Button>
      <Button type="button" variant="ghost" size="icon" aria-label={tr('Zoom out')} title={tr('Zoom out')} onClick={() => onZoom(0.8)}><Icon name="minus" size={15} /></Button>
      <Button type="button" variant="ghost" size="icon" aria-label={tr('Reset the view')} title={tr('Reset the view')} onClick={onReset}><Icon name="focus" size={15} /></Button>
      <span className="gv-hint">{three ? tr('Drag to turn · shift-drag or two fingers to pan · scroll or pinch to zoom · double-click to reset') : tr('Drag to pan · scroll or pinch to zoom · double-click to reset')}</span>
    </div>
  );
  return slot ? createPortal(bar, slot) : bar;
}

/** The point of an SVG that is under a screen position, in the SVG's own coordinates (its viewBox units), plus how many screen pixels one unit is. */
export function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number; px: number } {
  const m = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
  if (!m) { const r = svg.getBoundingClientRect(); const vb = svg.viewBox.baseVal; const s = Math.min(r.width / (vb.width || 1), r.height / (vb.height || 1)) || 1; return { x: (clientX - r.left) / s, y: (clientY - r.top) / s, px: s }; }
  const i = m.inverse();
  return { x: i.a * clientX + i.c * clientY + i.e, y: i.b * clientX + i.d * clientY + i.f, px: Math.hypot(m.a, m.b) || 1 };
}
