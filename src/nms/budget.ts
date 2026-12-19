// NMS — the budget every Map, Globe and 3D Graph shares.
//
// One Map is cheap; a workspace of a hundred of them used to cost a hundred times that, because every view drew, animated and kept its own picture as if it were the
// only one on the page. This module is the one place that says how much of the machine the views may take *together*:
//   • the frame gate    — drawing work of all views in one frame shares a few milliseconds (`gateOpen`, `gateSpend`); what does not fit waits for the next frame;
//   • one observer      — a single IntersectionObserver for every view (`useVisible`), instead of one each;
//   • the animation set — only the few views nearest the middle of the screen pulse or turn (`useAnimAllowed`); the rest rest on a still picture (`quality` can change it);
//   • one pulse ticker  — the locators of all maps are drawn by one loop (`usePulse`), not one loop a map;
//   • still pictures    — a view that has finished drawing leaves a bitmap of itself (`snapGet` / `snapPut`) and gives its working canvases back.
// Nothing here knows what a map is; the views ask. `quality` is the node setting “Performance”: auto (this budget), full (no limit on animation), light (stills only).
import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';

export type Quality = 'auto' | 'full' | 'light';
export const asQuality = (v: unknown): Quality => (v === 'full' || v === 'light' ? v : 'auto');

// ---- the machine -------------------------------------------------------------------------------------------------------------------

const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as (Navigator & { deviceMemory?: number }) | undefined;
/** A phone or tablet: a coarse pointer or a narrow screen. Everything below is stricter there. */
export const isSmallDevice = (): boolean => typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || matchMedia('(max-width: 720px)').matches);
const cores = Math.max(2, nav?.hardwareConcurrency ?? 4);
const memory = nav?.deviceMemory ?? 4;
/** How many views may pulse or turn at once: more on a strong machine, fewer on a phone. */
export const animCap = (): number => Math.max(2, Math.min(12, Math.round((cores >= 8 ? 10 : cores >= 4 ? 7 : 4) * (memory <= 2 ? 0.5 : 1) * (isSmallDevice() ? 0.5 : 1))));

// ---- the frame gate ----------------------------------------------------------------------------------------------------------------

/** What all the views together may spend drawing in one frame (ms). The browser keeps the rest of the 16 for itself. */
const FRAME_MS = 7;
let gateStamp = -1, gateSpent = 0;
/** May this view draw now? `now` is the frame's timestamp (the same for every callback of a frame). The first work of a frame is always allowed, so nothing starves. */
export function gateOpen(now: number): boolean {
  if (now !== gateStamp) { gateStamp = now; gateSpent = 0; }
  return gateSpent < FRAME_MS;
}
/** Tell the gate what a piece of drawing cost. */
export function gateSpend(ms: number) { gateSpent += ms; }

// ---- one observer for all ----------------------------------------------------------------------------------------------------------

type Watch = (on: boolean) => void;
const watchers = new WeakMap<Element, Set<Watch>>();
let io: IntersectionObserver | null = null;
const observer = () => (io ??= new IntersectionObserver((es) => { for (const e of es) watchers.get(e.target)?.forEach((w) => w(e.isIntersecting)); }, { rootMargin: '200px' }));
function watch(el: Element, w: Watch): () => void {
  let set = watchers.get(el);
  if (!set) { set = new Set(); watchers.set(el, set); observer().observe(el); }
  set.add(w);
  return () => { set.delete(w); if (!set.size) { watchers.delete(el); observer().unobserve(el); } };
}

/** Whether the element is on screen (with a margin). `onShow` runs when it comes back into view. Where there is no observer (tests), everything is on screen. */
export function useVisible(ref: RefObject<HTMLElement | null>, onShow: () => void) {
  const vis = useRef(typeof IntersectionObserver === 'undefined');
  const cb = useRef(onShow);
  cb.current = onShow;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    return watch(el, (on) => { const was = vis.current; vis.current = on; if (on && !was) cb.current(); });
  }, [ref]);
  return vis;
}

// ---- who may animate ---------------------------------------------------------------------------------------------------------------

interface Anim { el: HTMLElement; interactive: boolean; quality: () => Quality; allowed: boolean; on: boolean; set: (allowed: boolean) => void }
const anims = new Set<Anim>();
let animTimer = 0, animSweep = 0;

function sweep() {
  animTimer = 0;
  const cap = animCap(), vh = typeof innerHeight === 'number' ? innerHeight : 800, vw = typeof innerWidth === 'number' ? innerWidth : 1200;
  const cand: { a: Anim; d: number }[] = [];
  for (const a of anims) {
    const q = a.quality();
    let allow = false;
    if (a.interactive) allow = true;
    else if (q === 'full') allow = a.on;
    else if (q === 'auto' && a.on) {
      const r = a.el.getBoundingClientRect();
      // a view too small to see its animation (a workspace zoomed far out) stays still; the rest compete by how near the middle of the screen they are
      if (r.width >= 36 && r.height >= 36 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw) { cand.push({ a, d: Math.hypot(r.left + r.width / 2 - vw / 2, r.top + r.height / 2 - vh / 2) - (a.allowed ? 60 : 0) }); continue; }
    }
    if (allow !== a.allowed) { a.allowed = allow; a.set(allow); }
  }
  cand.sort((x, y) => x.d - y.d);
  cand.forEach(({ a }, i) => { const allow = i < cap; if (allow !== a.allowed) { a.allowed = allow; a.set(allow); } });
  // while there are more candidates than places, the winners change as the workspace is panned: look again now and then, and never otherwise
  if (animSweep) { clearInterval(animSweep); animSweep = 0; }
  if (cand.length > cap) animSweep = window.setInterval(queueSweep, 600);
}
function queueSweep() { if (!animTimer) animTimer = window.setTimeout(sweep, 120); }

/** A ref that says whether this view may animate (pulse, turn) right now. `onChange` runs when the answer changes. */
export function useAnimAllowed(ref: RefObject<HTMLElement | null>, interactive: boolean, quality: Quality, onChange: (allowed: boolean) => void) {
  const allowed = useRef(true);
  const q = useRef(quality); q.current = quality;
  const cb = useRef(onChange); cb.current = onChange;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a: Anim = { el, interactive, quality: () => q.current, allowed: true, on: typeof IntersectionObserver === 'undefined', set: (v) => { allowed.current = v; cb.current(v); } };
    anims.add(a);
    const off = typeof IntersectionObserver === 'undefined' ? () => undefined : watch(el, (on) => { a.on = on; queueSweep(); });
    queueSweep();
    return () => { off(); anims.delete(a); if (!anims.size && animSweep) { clearInterval(animSweep); animSweep = 0; } };
  }, [ref, interactive]);
  useEffect(() => { queueSweep(); }, [quality]);
  return allowed;
}

// ---- one pulse ticker --------------------------------------------------------------------------------------------------------------

interface Pulse { every: number; last: number; allowed: () => boolean; visible: () => boolean; draw: (now: number, still: boolean) => void; stilled: boolean }
const pulses = new Set<Pulse>();
let pulseRaf = 0;
function pulseFrame(now: number) {
  pulseRaf = 0;
  if (!pulses.size) return;
  for (const p of pulses) {
    if (!p.visible()) continue;
    if (!p.allowed()) { if (!p.stilled) { p.stilled = true; p.draw(now, true); } continue; }
    p.stilled = false;
    if (now - p.last < p.every) continue;
    if (!gateOpen(now)) break; // the rest wait for the next frame
    p.last = now;
    const t0 = performance.now();
    p.draw(now, false);
    gateSpend(performance.now() - t0);
  }
  pulseRaf = requestAnimationFrame(pulseFrame);
}
/** The locators of every map are drawn by one loop: `draw(now, still)` is called every `every` ms while the view is visible and allowed, and once with `still` when it is not. */
export function usePulse(every: number, visible: () => boolean, allowed: () => boolean, draw: (now: number, still: boolean) => void, enabled: boolean) {
  const d = useRef(draw); d.current = draw;
  const v = useRef(visible); v.current = visible;
  const a = useRef(allowed); a.current = allowed;
  useEffect(() => {
    if (!enabled) return;
    const p: Pulse = { every, last: 0, allowed: () => a.current(), visible: () => v.current(), draw: (n, s) => d.current(n, s), stilled: false };
    pulses.add(p);
    if (!pulseRaf) pulseRaf = requestAnimationFrame(pulseFrame);
    return () => { pulses.delete(p); };
  }, [enabled, every]);
}

// ---- still pictures ----------------------------------------------------------------------------------------------------------------

export interface Snap { canvas: HTMLCanvasElement; /** drawn before everything it shows had arrived: look again when more arrives */ partial: boolean }
const snaps = new Map<string, Snap>();
/** All the stills together may hold this many pixels (about 100 MB): the least recently used go first. */
const SNAP_PIXELS = 26_000_000;
let snapPixels = 0;
const px = (s: Snap) => s.canvas.width * s.canvas.height;

export function snapGet(key: string): Snap | undefined {
  const s = snaps.get(key);
  if (s) { snaps.delete(key); snaps.set(key, s); } // most recent last
  return s;
}
export function snapPut(key: string, s: Snap) {
  const old = snaps.get(key);
  if (old && old !== s) { snapPixels -= px(old); snaps.delete(key); }
  else if (old) snapPixels -= px(old);
  snaps.set(key, s); snapPixels += px(s);
  for (const [k, v] of snaps) {
    if (snapPixels <= SNAP_PIXELS || snaps.size <= 1) break;
    if (v === s) continue;
    snaps.delete(k); snapPixels -= px(v);
  }
}
export const snapClear = () => { snaps.clear(); snapPixels = 0; };
/** Number of stills held. */
export const snapCount = () => snaps.size;

/** Copy a still onto a canvas of the view (sized to it). */
export function paintSnap(to: HTMLCanvasElement, s: Snap) {
  if (to.width !== s.canvas.width || to.height !== s.canvas.height) { to.width = s.canvas.width; to.height = s.canvas.height; }
  const g = to.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, to.width, to.height);
  g.drawImage(s.canvas, 0, 0);
}

// ---- zoomed far out ----------------------------------------------------------------------------------------------------------------
// A workspace zoomed far out shows every node a few dozen pixels wide, so a node's Map, Globe or 3D Graph is a speck: drawing it (and keeping a canvas for it) is wasted
// work. The workspace says when it is that far out (`setFarZoom`, with a little hysteresis so a view resting on the edge does not flicker) and the views of the nodes
// show a plain stand-in instead of a picture. Nothing is lost: the stills and the data are untouched, the picture is back the moment the workspace is zoomed in.
const FAR_BELOW = 0.3, FAR_ABOVE = 0.34;
let far = false;
const farSubs = new Set<() => void>();
/** The zoom of the workspace changed. */
export function setFarZoom(k: number) {
  const next = far ? k < FAR_ABOVE : k < FAR_BELOW;
  if (next === far) return;
  far = next;
  farSubs.forEach((f) => f());
}
export const isFarZoom = () => far;
const subFar = (f: () => void) => { farSubs.add(f); return () => { farSubs.delete(f); }; };
/** Whether the workspace is zoomed so far out that a node's picture is only a speck. */
export function useFarZoom(): boolean { return useSyncExternalStore(subFar, isFarZoom, isFarZoom); }
