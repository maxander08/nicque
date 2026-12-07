// Keeps a floating list attached to the box it belongs to (a text field, an expression editor).
// The list is `position: fixed`, and its place is worked out from the anchor's real rectangle on every frame while it is open, so it follows
// scrolling (of the page, the inspector or any scroll area around the field), resizing, zooming (browser zoom, pinch zoom, the zoomed
// workspace), the on-screen keyboard and any layout that moves the field by itself. It sits flush against the anchor (the two borders overlap by one
// pixel, so there is no gap), on the side that has room, never outside the visible window, and is hidden while the anchor is scrolled out of sight.
import { useEffect, useState } from 'react';

export interface Box { left: number; top: number; right: number; bottom: number }

/** How tall a list is allowed to be, and how much room it is given at the least before it tries the other side. */
export const MENU_MAX = 240;
const MENU_MIN = 96;
const EDGE = 8;
const OVERLAP = 1;

export interface Placement {
  side: 'below' | 'above';
  left: number;
  width: number;
  /** The edge that touches the anchor, as a distance from the top of the window (below) or from the bottom of the window (above). */
  edge: number;
  maxHeight: number;
}

/**
 * Where a list goes: directly under the anchor when it fits (or when there is more room below than above), directly above it otherwise.
 * `view` is the part of the window that can be seen (the visual viewport), `layoutHeight` the height `position: fixed` is measured against.
 */
export function placeMenu(anchor: Box, view: Box, wanted: number, layoutHeight: number, minWidth = 220): Placement {
  const room = Math.max(0, view.right - view.left - 2 * EDGE);
  const width = Math.min(Math.max(anchor.right - anchor.left, minWidth), room || minWidth);
  const left = Math.max(view.left + EDGE, Math.min(anchor.left, view.right - EDGE - width));
  const below = view.bottom - anchor.bottom - EDGE, above = anchor.top - view.top - EDGE;
  const useBelow = below >= Math.min(wanted, MENU_MAX) || below >= above;
  const space = useBelow ? below : above;
  const maxHeight = Math.max(MENU_MIN, Math.min(MENU_MAX, space));
  return useBelow
    ? { side: 'below', left, width, edge: anchor.bottom - OVERLAP, maxHeight }
    : { side: 'above', left, width, edge: layoutHeight - (anchor.top + OVERLAP), maxHeight };
}

/** The part of an element that can really be seen: its box cut down by every scrolling or clipping ancestor. Null when none of it shows. */
export function visibleBox(el: Element, r: Box = el.getBoundingClientRect()): Box | null {
  let { left, top, right, bottom } = r;
  for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
    const s = getComputedStyle(a);
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.contain.includes('paint') || s.clipPath !== 'none') {
      const q = a.getBoundingClientRect();
      const sx = (a as HTMLElement).offsetWidth ? q.width / (a as HTMLElement).offsetWidth : 1, sy = (a as HTMLElement).offsetHeight ? q.height / (a as HTMLElement).offsetHeight : 1;
      if (s.overflowX !== 'visible') { left = Math.max(left, q.left + a.clientLeft * sx); right = Math.min(right, q.left + (a.clientLeft + a.clientWidth) * sx); }
      if (s.overflowY !== 'visible') { top = Math.max(top, q.top + a.clientTop * sy); bottom = Math.min(bottom, q.top + (a.clientTop + a.clientHeight) * sy); }
    }
    if (s.position === 'fixed') break;
  }
  return right - left > 0.5 && bottom - top > 0.5 ? { left, top, right, bottom } : null;
}

/** The part of the window that can be seen right now (it shrinks under pinch zoom and the on-screen keyboard). */
export function viewBox(): Box {
  const vv = window.visualViewport;
  if (vv) return { left: vv.offsetLeft, top: vv.offsetTop, right: vv.offsetLeft + vv.width, bottom: vv.offsetTop + vv.height };
  return { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight };
}

export interface Anchored { placement: Placement; hidden: boolean }

const same = (a: Anchored | null, b: Anchored) => !!a && a.hidden === b.hidden && a.placement.side === b.placement.side && a.placement.edge === b.placement.edge
  && a.placement.left === b.placement.left && a.placement.width === b.placement.width && a.placement.maxHeight === b.placement.maxHeight;

/** Measure now: where the list goes for this anchor, and whether the anchor is out of sight. Null when the anchor is gone. */
export function measure(anchor: Element, wanted: number): Anchored | null {
  if (!anchor.isConnected) return null;
  const r = anchor.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return null;
  const vis = visibleBox(anchor, r);
  const seen = vis ? ((vis.right - vis.left) * (vis.bottom - vis.top)) / (r.width * r.height) : 0;
  const rounded = (n: number) => Math.round(n * 2) / 2;
  const box: Box = { left: rounded(r.left), top: rounded(r.top), right: rounded(r.right), bottom: rounded(r.bottom) };
  return { placement: placeMenu(box, viewBox(), wanted, document.documentElement.clientHeight), hidden: seen < 0.5 };
}

/** The place of a list for an anchor, kept current every frame while `active`. */
export function useAnchored(anchor: Element | null, active: boolean, wanted: number): Anchored | null {
  const [state, setState] = useState<Anchored | null>(null);
  useEffect(() => {
    if (!active || !anchor) { setState(null); return; }
    let raf = 0;
    const tick = () => {
      const m = measure(anchor, wanted);
      setState((cur) => (m === null ? (cur === null ? cur : null) : same(cur, m) ? cur : m));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [anchor, active, wanted]);
  return state;
}
