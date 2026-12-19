// NMS — the picture of a Map, as a grid of small canvases (chunks) instead of one big one.
//
// The map used to be one ground canvas and one names canvas, each a window and a margin big (~4.5 million pixels at 2× — 18 MB a canvas). A drag moved the canvases by CSS alone,
// but every time the margin ran out the whole canvas was copied (`drawImage` onto itself) and a strip drawn, and the names canvas was cleared and drawn again; the browser then
// had to hand both 18 MB bitmaps to the compositor. Measured (headless Chromium, software compositing): the JavaScript of a drag is a few milliseconds, the commit of those bitmaps
// is 50–105 ms. So here the picture is a grid of 256 × 256 px chunks, two canvases each (the ground, and the names with the metro lines and the border of the place) of about 1 MB:
//   • a drag only moves the layer that holds the grid (one transform) and creates, draws and discards the chunks that enter and leave the window: no pixel is copied, and a frame
//     commits one or two small bitmaps;
//   • a zoom builds a new layer for the new zoom while the old one stays, scaled by CSS, under it — the picture never goes blank or jumps, and the old layer goes when the new one
//     covers the window (the way every web map zooms);
//   • the names are laid out (what fits beside what) apart from the frame: only after the view has been still for a moment, and only the chunks whose names changed are drawn again;
//   • everything is cut into pieces that fit a frame: a few milliseconds of chunks a frame, the one in the middle of the window first.
import { toPixel, type Place } from '../core/geo';
import { drawPlaceLines } from '../nms/overlay';
import { layoutLabelsSteps, paintLabelItems, renderChunk, type Frame, type LabelLayout, type MapOpts, type MapStatus } from '../nms/render';
import { paletteFor } from '../nms/style';
import { dataZoom, dropTileFocus, onTileLoad, setTileFocus } from '../nms/tiles';
import { drawTransit, setTransitHold, transitView, transitWarm } from '../nms/transit';

/** Side of a chunk, in CSS pixels. */
export const CS = 256;

export interface SceneConfig {
  opts: MapOpts;
  /** a map with a pale ground, for the border of the place */
  lightUi: boolean;
  place?: Place;
  transit: boolean;
  /** how far past the window chunks are kept (drawn ahead of a drag) */
  margin: number;
}

interface Chunk {
  i: number; j: number;
  g: HTMLCanvasElement;
  painted: boolean; stale: boolean; /** drawn at the reduced resolution of a drag or a zoom burst */ low: boolean; exact: boolean; busy: boolean; failed: boolean;
  lsig: string;
}
interface Layer { z: number; key: string; el: HTMLDivElement; gd: HTMLDivElement; /** the names last laid out for this layer, which a chunk is drawn with */ lay: LabelJob | null; sox: number; soy: number; chunks: Map<string, Chunk>; showAt: number; shown: boolean }
interface Layout { gen: Generator<void, LabelLayout, void>; layer: Layer; f: Frame; seq: number; ver: string; t: number }
interface LabelJob { layer: Layer; f: Frame; layout: LabelLayout; segs: ReturnType<typeof transitView>['segs']; queue: Chunk[]; seq: number; ver: string }

/** The floor of what a frame may spend drawing chunks of the ground, and of the names (ms): a machine whose chunks cost little gets a bigger share of the frame (see `pacing`), one whose chunks cost much gets exactly this. */
const GROUND_BUDGET = 5;
const LABEL_BUDGET = 6;
/** The floor of what a frame may spend on the layout of the names (ms). */
const LAYOUT_SLICE = 4;
/** The view must have been still this long (ms) before names are laid out, and the layout is not repeated more often than every `LABEL_EVERY`. */
const QUIET = 90;
const LABEL_EVERY = 150;
/** The most a first picture may hold the transit cells back: a pipe that cannot finish the tiles asks for the lines at this point anyway */
const TRANSIT_HOLD = 2500;
const ZOOM_MS = 150;
/** One wheel step following another within this long (ms) is the same burst of zooming, even in the gap between them: nothing is drawn while it lasts — the layer under it
 * is scaled by the compositor — and the rebuild waits for it to end, instead of paying a whole new picture per step that the next step throws away. */
const ZOOM_ROLL = 300;
/** A zoom's new layer takes the old one's place only once the view has been still this long (ms) after the last step: the full-resolution picture is the one worth painting. */
const ZOOM_SETTLE = 250;

/** The rig reads `__nmsPerf` (one entry per piece of drawing work); `__nmsPerfTag` says which piece it was. */
const perf = (ms: number, tag = '') => {
  const g = globalThis as { __nmsPerf?: number[]; __nmsPerfTag?: string[] };
  if (g.__nmsPerf) { g.__nmsPerf.push(ms); g.__nmsPerfTag?.push(tag); }
};

export interface SceneHooks { onStatus: (s: MapStatus, transitDown: boolean) => void }

export class MapScene {
  private layers: Layer[] = [];
  private cfg!: SceneConfig;
  private ver = '';
  private pool: HTMLCanvasElement[] = [];
  private w = 0; private h = 0;
  private view = { lat: 0, lon: 0, z: 0 };
  /** the world pixel (at the zoom of the view) of the top-left corner of the window */
  vx = 0; vy = 0;
  private dragging = false;
  private lastMove = 0;
  /** when the last step of the zoom changed the zoom, and whether it followed another within `ZOOM_ROLL` (a roll of wheel steps) */
  private lastZoom = 0;
  private zoomRoll = false;
  private moveSeq = 0;
  private lastLabels = 0;
  private labelsDirty = true;
  private job: LabelJob | null = null;
  private lay: Layout | null = null;
  private status: MapStatus = { busy: false, failed: false, credit: '' };
  private transitDown = false;
  /** the map has drawn itself from its own tiles: from here on a view change may start its transit requests without competing with the first tiles */
  private coreSeen = false;
  private warmFallback: number | ReturnType<typeof setTimeout> = 0;
  private timer = 0;
  private retire = 0;
  /** the chunks are being drawn while the view moves: at one pixel to the CSS pixel, a quarter of the bytes for the compositor to take (full sharpness comes back when the view rests) */
  private low = false;
  /** What one chunk has cost to draw lately (ms), for each resolution: the machine saying how much room it has. Learns down fast and up slowly, so a cold first chunk cannot talk the budgets down for long. */
  private chunkMs = 4;
  private lowMs = 2;

  constructor(private root: HTMLElement, private hooks: SceneHooks) {
    // The hook for this existed but was never connected: a tile that lands used to wait for the next "busy" sweep — up to 700 ms — before its chunks were drawn again.
    this.offTiles = onTileLoad((z, x, y) => this.tileLoaded(z, x, y));
    setTransitHold(true, this); // released when the map has its own picture (or TRANSIT_HOLD has passed), so the first tiles have the pipe to themselves
  }
  private offTiles?: () => void;

  // ---- what the view shows -----------------------------------------------------------------------------------------------------------

  setDragging(on: boolean) { this.dragging = on; }
  /** Draw every chunk of the ground again (imagery or a font arrived, the services were switched). */
  markGround() { for (const L of this.layers) for (const c of L.chunks.values()) c.stale = true; this.labelsDirty = true; }
  /** Lay the names out again (more transit, a font, a place). */
  markLabels() { this.labelsDirty = true; }
  /** A tile has arrived (or failed): the chunks that were drawn without it are drawn again. */
  tileLoaded(tz: number, tx: number, ty: number) {
    for (const L of this.layers) {
      const W = 256 * 2 ** L.z, size = W / 2 ** tz, dz = dataZoom(L.z);
      if (tz > dz) continue; // a tile nobody looks at any more
      for (const c of L.chunks.values()) {
        if (tz < dz && c.exact) continue; // a coarser tile only matters to a chunk that is still drawn from stand-ins
        const x0 = c.i * CS, y0 = c.j * CS;
        if (y0 + CS <= ty * size || y0 >= (ty + 1) * size) continue;
        for (const k of [-W, 0, W]) if (x0 + CS > tx * size + k && x0 < (tx + 1) * size + k) { c.stale = true; this.labelsDirty = true; break; }
      }
    }
  }
  /** Chunks that were drawn while tiles were still on their way are drawn again (called now and then while the map is busy). */
  refreshBusy() { const L = this.cur(); if (L) for (const c of L.chunks.values()) if (c.painted && !c.exact) c.stale = true; }

  private cur(): Layer | undefined { return this.layers[this.layers.length - 1]; }

  /** How much a frame draws, sized by what a chunk actually costs here: cheap chunks (a fast machine) mean a whole window in a frame, expensive ones mean exactly the two (or six low) a frame this has always done — the pacing only ever goes faster, never slower than that. */
  private pacing(): { b: number; cap: number } {
    const m = this.low ? this.lowMs : this.chunkMs;
    if (m > 2.5) return { b: this.low ? 6 : GROUND_BUDGET, cap: this.low ? 6 : 2 };
    const b = Math.min(12, 16 - m * 1.5);
    return { b, cap: Math.min(14, Math.max(2, Math.floor(b / Math.max(0.5, m)))) };
  }

  /** The view and the settings it is drawn with. A change of what the ground looks like (mode, resolution, …) starts a new layer. */
  setView(v: { lat: number; lon: number; z: number }, w: number, h: number, cfg: SceneConfig) {
    const o = cfg.opts;
    const key = `${o.mode}|${o.light}|${o.labels}|${o.dpr}`;
    const ver = `${o.lang}|${o.font}|${o.labels}|${cfg.lightUi}|${cfg.transit}|${cfg.place ? `${cfg.place.query}|${cfg.place.lat}|${cfg.place.lon}|${cfg.place.outline?.length ?? 0}|${cfg.place.lines?.length ?? 0}` : ''}`;
    if (ver !== this.ver) { this.ver = ver; this.labelsDirty = true; }
    this.cfg = cfg;
    let moved = false;
    if (v.lat !== this.view.lat || v.lon !== this.view.lon || v.z !== this.view.z || w !== this.w || h !== this.h) { this.moveSeq++; this.lastMove = performance.now(); moved = true; }
    if (v.z !== this.view.z) {
      const nw = performance.now();
      this.zoomRoll = this.lastZoom > 0 && nw - this.lastZoom < ZOOM_ROLL;
      this.lastZoom = nw;
    }
    const pv = this.view;
    this.view = { lat: v.lat, lon: v.lon, z: v.z };
    this.w = w; this.h = h;
    const C = toPixel(v.lat, v.lon, v.z);
    this.vx = C.x - w / 2; this.vy = C.y - h / 2;
    setTileFocus(C.x / (256 * 2 ** v.z), C.y / (256 * 2 ** v.z), v.z, this);
    // the cells of a view start being had once the map has drawn itself from its own tiles — three slow requests must not race the first tiles for bandwidth.
    // The names lay their lines out later than that anyway, so nothing the user sees waits for the deferral (a cached line is read at layout as before); a
    // picture that will not finish asks for them at TRANSIT_HOLD regardless, so a slow pipe still gets its lines.
    if (moved && cfg.transit) {
      if (this.coreSeen) transitWarm(v.z, this.vx, this.vy, w, h);
      else if (!this.warmFallback) this.warmFallback = setTimeout(() => {
        this.warmFallback = 0;
        if (this.coreSeen) return;
        this.coreSeen = true;
        setTransitHold(false, this);
        if (this.cfg.transit) transitWarm(this.view.z, this.vx, this.vy, this.w, this.h);
      }, TRANSIT_HOLD);
    }
    const L = this.cur();
    // A zoom step multiplies the world pixels of the origin into the millions without the view going anywhere, so a jump is told from a zoom by where the middle of the
    // window looks — in fractions of the world a zoom does not move it and a teleport does. (The pixel distance alone called every step above z 13 a teleport, and threw
    // away the layer the zoom would have glided from — the whole picture repainted from nothing at every notch of the wheel in a dense city.)
    let far = false;
    if (L && Math.abs(this.vx - L.sox) > 2e6) {
      const n0 = 256 * 2 ** pv.z, n1 = 256 * 2 ** v.z;
      const a = toPixel(pv.lat, pv.lon, pv.z);
      far = Math.hypot(a.x / n0 - C.x / n1, a.y / n0 - C.y / n1) > 0.1;
    }
    if (!L || L.key !== key || L.z !== v.z || far) this.newLayer(key, v.z, !!L && !far && cfg.margin > 0 && L.z !== v.z);
  }

  private newLayer(key: string, z: number, animate: boolean) {
    const el = document.createElement('div'), gd = document.createElement('div');
    el.className = 'mapv-layer'; gd.className = 'mapv-ground';
    el.append(gd);
    const now = performance.now();
    const L: Layer = { z, key, el, gd, lay: null, sox: Math.floor(this.vx / CS) * CS, soy: Math.floor(this.vy / CS) * CS, chunks: new Map(), showAt: animate ? now + ZOOM_MS : 0, shown: !animate };
    // the layers that are being replaced glide to their new size (the zoom is animated by the compositor, not by a frame of ours)
    // a layer that never got a picture (a zoom burst moved on before it was drawn) is of no use as a backdrop
    for (const o of [...this.layers]) if (![...o.chunks.values()].some((c) => c.painted)) { this.dropLayer(o); this.layers.splice(this.layers.indexOf(o), 1); }
    animate = animate && this.layers.length > 0;
    L.shown = !animate; L.showAt = animate ? now + ZOOM_MS : 0;
    if (animate) el.style.visibility = 'hidden';
    const old = this.layers;
    if (animate) for (const o of old) o.el.style.transition = `transform ${ZOOM_MS}ms cubic-bezier(.2,.7,.3,1)`;
    else { for (const o of old) this.dropLayer(o); this.layers = []; }
    this.root.appendChild(el);
    this.layers.push(L);
    while (this.layers.length > 3) this.dropLayer(this.layers.shift()!);
    this.job = null;
    this.labelsDirty = true;
    if (animate) { clearTimeout(this.retire); this.retire = window.setTimeout(() => { for (const o of this.layers) o.el.style.transition = ''; }, ZOOM_MS + 60); }
  }

  private dropLayer(L: Layer) {
    for (const c of L.chunks.values()) this.free(c);
    L.chunks.clear();
    L.el.remove();
  }

  private free(c: Chunk) {
    c.g.remove();
    if (this.pool.length < 40) { c.g.width = 0; c.g.height = 0; this.pool.push(c.g); }
  }
  private canvas(): HTMLCanvasElement { return this.pool.pop() ?? document.createElement('canvas'); }

  // ---- the chunks of the window ------------------------------------------------------------------------------------------------------

  private range(L: Layer, margin: number) {
    const W = 256 * 2 ** L.z, jMax = Math.floor((W - 1) / CS);
    return {
      i0: Math.floor((this.vx - margin) / CS), i1: Math.floor((this.vx + this.w + margin) / CS),
      j0: Math.max(0, Math.floor((this.vy - margin) / CS)), j1: Math.min(jMax, Math.floor((this.vy + this.h + margin) / CS)),
    };
  }

  private ensureChunks(L: Layer) {
    const r = this.range(L, this.cfg.margin);
    let added = false;
    for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) {
      const k = `${i},${j}`;
      if (L.chunks.has(k)) continue;
      const g = this.canvas();
      g.className = 'mapv-ck';
      g.style.left = `${i * CS - L.sox}px`; g.style.top = `${j * CS - L.soy}px`;
      L.gd.appendChild(g);
      L.chunks.set(k, { i, j, g, painted: false, stale: true, low: false, exact: false, busy: false, failed: false, lsig: '' });
      added = true;
    }
    // chunks far from the window go (one chunk of slack, so that a drag that turns back finds what it left)
    const keep = this.range(L, this.cfg.margin + CS);
    for (const [k, c] of L.chunks) if (c.i < keep.i0 || c.i > keep.i1 || c.j < keep.j0 || c.j > keep.j1) { this.free(c); L.chunks.delete(k); }
    if (added) this.labelsDirty = true;
  }

  /** The layers are put where the view is now: the current one by whole device pixels, the old ones (smaller or bigger than the view) by the scale between their zoom and its. */
  private place() {
    const d = this.cfg.opts.dpr;
    for (const L of this.layers) {
      const s = 2 ** (this.view.z - L.z);
      let tx = s * L.sox - this.vx, ty = s * L.soy - this.vy;
      if (s === 1) { tx = Math.round(tx * d) / d; ty = Math.round(ty * d) / d; }
      L.el.style.transform = s === 1 ? `translate3d(${tx}px,${ty}px,0)` : `translate3d(${tx}px,${ty}px,0) scale(${s})`;
    }
  }

  // ---- drawing -----------------------------------------------------------------------------------------------------------------------

  /** One frame of work: put the layers in place, draw some chunks, and the names when the view has been still. Answers whether it wants another frame (or a wake-up in `wake` ms). */
  step(now: number): { more: boolean; wake: number } {
    const L = this.cur();
    if (!L) return { more: false, wake: 0 };
    this.ensureChunks(L);
    this.place();
    let more = false, wake = 0;
    const dpr = this.cfg.opts.dpr;
    this.low = dpr > 1 && (this.dragging || this.layers.length > 1 || now - this.lastMove < QUIET);
    if (!this.low && dpr > 1) { for (const c of L.chunks.values()) if (c.low && c.painted && !c.stale) c.stale = true; }
    else if (this.low && dpr > 1 && !this.dragging) { for (const c of L.chunks.values()) if (c.low) { wake = Math.max(wake, Math.ceil(QUIET - (now - this.lastMove)) + 1); break; } }
    // ground
    const todo: { c: Chunk; d: number }[] = [];
    const cx = this.vx + this.w / 2, cy = this.vy + this.h / 2;
    const core = this.range(L, 0);
    let coreWaiting = false, coreStandIn = false;
    for (const c of L.chunks.values()) {
      const inCore = c.i >= core.i0 && c.i <= core.i1 && c.j >= core.j0 && c.j <= core.j1;
      if (inCore && c.painted && !c.stale && !c.exact) coreStandIn = true; // the core still stands on a coarser picture: its own tiles are not in yet
      if (c.painted && !c.stale) continue;
      if (inCore && !c.painted) coreWaiting = true;
      todo.push({ c, d: Math.hypot(c.i * CS + CS / 2 - cx, c.j * CS + CS / 2 - cy) + (inCore ? 0 : 1e6) });
    }
    // while the view is still changing (a burst of wheel steps — one following another within ZOOM_ROLL keeps the burst alive in the gap between them) and an older layer
    // stands in, nothing is drawn: it would be thrown away by the next step. The layer under it is scaled by the compositor, which is the picture the whole time.
    const bEnd = Math.max(this.lastMove + QUIET, this.zoomRoll ? this.lastZoom + ZOOM_ROLL : 0);
    const burst = this.layers.length > 1 && now < bEnd;
    if (burst) { if (todo.length) wake = Math.ceil(bEnd - now); todo.length = 0; coreWaiting = true; }
    if (todo.length) {
      todo.sort((a, b) => a.d - b.d);
      const t0 = performance.now();
      const { b, cap } = this.pacing();
      let n = 0;
      for (const { c } of todo) {
        if (n > 0 && (performance.now() - t0 > b || n >= cap)) break; // the frame takes what a chunk costs here allows (see `pacing`), never less than it always could
        this.paintGround(L, c);
        n++;
      }
      perf(performance.now() - t0, `ground x${n}`);
      more = n < todo.length;
      // Everything the frame asked for has been drawn: nothing in the core is waiting any more. The test must be repeated even when the frame finishes the picture —
      // a stale "still waiting" would block the names forever and sleep the loop with them undrawn.
      coreWaiting = more ? todo.slice(n).some((e) => e.d < 1e6 && !e.c.painted) : false;
    }
    // a new layer is shown once the glide of the old one is over, and the old layers go once it covers the window — but never mid-roll: the full-resolution picture is
    // painted for a view that has settled (ZOOM_SETTLE after the last step), not for one the next wheel step would throw away
    if (!L.shown && now >= L.showAt) { L.shown = true; L.el.style.visibility = ''; }
    else if (!L.shown) { more = true; }
    if (L.shown && !coreWaiting && this.layers.length > 1) {
      if (now - this.lastZoom >= ZOOM_SETTLE) { for (const o of this.layers.slice(0, -1)) this.dropLayer(o); this.layers = [L]; }
      else { more = true; wake = Math.max(wake, Math.ceil(this.lastZoom + ZOOM_SETTLE - now)); }
    }
    this.updateStatus(L);
    // The map has its own picture — not the base standing in for it: from here a view change may fetch its transit cells at once again. The hold exists so the
    // three slow requests never race the first tiles; TRANSIT_HOLD is the other end of it, a pipe too slow to finish must not hold the lines for ever either.
    if (!this.coreSeen && L.shown && !coreWaiting && !coreStandIn) {
      this.coreSeen = true;
      if (this.warmFallback) { clearTimeout(this.warmFallback); this.warmFallback = 0; }
      setTransitHold(false, this);
      if (this.cfg.transit) transitWarm(this.view.z, this.vx, this.vy, this.w, this.h);
    }
    // names
    const lm = this.stepLabels(L, now, coreWaiting);
    more = more || lm.more;
    wake = Math.max(wake, lm.wake);
    return { more, wake };
  }

  private paintGround(L: Layer, c: Chunk) {
    const o = this.cfg.opts;
    const t0 = performance.now();
    try {
      const r = renderChunk(c.g, CS, L.z, c.i * CS, c.j * CS, this.low ? { ...o, dpr: 1 } : o);
      c.low = this.low;
      c.busy = r.busy; c.failed = r.failed; c.exact = r.exact;
      this.status.credit = r.credit;
    } catch { c.busy = false; c.failed = true; c.exact = false; c.painted = true; c.stale = false; return; }
    // what a chunk cost, learned: good draws count quickly, bad ones slowly (clamped, so one cold Path2D build cannot hold the pacing down)
    const dt = Math.min(40, Math.max(0.1, performance.now() - t0));
    if (this.low) this.lowMs += (dt - this.lowMs) * (dt < this.lowMs ? 0.4 : 0.1);
    else this.chunkMs += (dt - this.chunkMs) * (dt < this.chunkMs ? 0.4 : 0.1);
    // the names go on the same canvas (one canvas a chunk: every canvas costs the compositor a fixed time in every frame, whatever it shows), from the last layout
    const job = L.lay;
    if (job && c.i * CS >= job.f.ox && c.j * CS >= job.f.oy && (c.i + 1) * CS <= job.f.ox + job.f.w && (c.j + 1) * CS <= job.f.oy + job.f.h) { this.paintNames(job, c); }
    else c.lsig = '';
    if (!c.painted) this.labelsDirty = true;
    c.painted = true; c.stale = false;
  }

  private updateStatus(L: Layer) {
    let busy = false, painted = 0, failed = 0;
    for (const c of L.chunks.values()) { if (!c.painted) continue; painted++; if (c.busy) busy = true; if (c.failed) failed++; }
    const st: MapStatus = { busy, failed: painted > 0 && failed === painted, credit: this.status.credit };
    if (st.busy !== this.status.busy || st.failed !== this.status.failed || this.reported !== st.credit) { this.status = st; this.reported = st.credit; this.hooks.onStatus(st, this.transitDown); }
  }
  private reported = '';

  private stepLabels(L: Layer, now: number, coreWaiting: boolean): { more: boolean; wake: number } {
    const o = this.cfg.opts;
    if (this.job && (this.job.layer !== L || this.job.seq !== this.moveSeq || this.job.ver !== this.ver)) { this.job = null; this.labelsDirty = true; }
    // the chunks of an old layout are drawn, a few a frame
    if (this.job) {
      const t0 = performance.now();
      const { b, cap } = this.pacing();
      const lb = Math.max(LABEL_BUDGET, b);
      let n = 0;
      while (this.job.queue.length && (n === 0 || (n < cap && performance.now() - t0 < lb))) { const c = this.job.queue.shift()!; if (c.stale) continue; this.paintGround(L, c); n++; }
      perf(performance.now() - t0, `names x${n}`);
      if (!this.job.queue.length) this.job = null;
      return { more: !!this.job, wake: 0 };
    }
    if (!this.labelsDirty || this.dragging || coreWaiting || !L.shown) return { more: false, wake: 0 };
    const wait = Math.max(QUIET - (now - this.lastMove), LABEL_EVERY - (now - this.lastLabels));
    if (wait > 0) return { more: false, wake: Math.ceil(wait) };
    // lay the names out for the chunks that are here: a few milliseconds of it a frame (it is a generator), the view being still
    const t0 = performance.now();
    if (!this.lay) {
      const r = { i0: Infinity, i1: -Infinity, j0: Infinity, j1: -Infinity };
      for (const c of L.chunks.values()) { r.i0 = Math.min(r.i0, c.i); r.i1 = Math.max(r.i1, c.i); r.j0 = Math.min(r.j0, c.j); r.j1 = Math.max(r.j1, c.j); }
      if (r.i0 === Infinity) return { more: false, wake: 0 };
      const W = 256 * 2 ** L.z;
      const f: Frame = { W, ox: r.i0 * CS, oy: r.j0 * CS, w: (r.i1 - r.i0 + 1) * CS, h: (r.j1 - r.j0 + 1) * CS, z: L.z };
      const gen = o.labels ? layoutLabelsSteps(f, o) : (function* (): Generator<void, LabelLayout, void> { return { items: [], dots: [], pal: layoutPal(o) }; })();
      this.lay = { gen, layer: L, f, seq: this.moveSeq, ver: this.ver, t: 0 };
    }
    const ly = this.lay;
    if (ly.layer !== L || ly.seq !== this.moveSeq || ly.ver !== this.ver) { this.lay = null; return { more: false, wake: 1 }; }
    // the layout of a fast machine fits in a frame or two; anything else keeps the slice it has always had
    const slice = this.chunkMs <= 2.5 ? Math.min(14, 16 - this.chunkMs * 1.5) : LAYOUT_SLICE;
    let res: IteratorResult<void, LabelLayout>;
    try { do { res = ly.gen.next(); } while (!res.done && performance.now() - t0 < slice); } catch { res = { done: true, value: { items: [], dots: [], pal: layoutPal(o) } }; }
    ly.t += performance.now() - t0;
    perf(performance.now() - t0, 'layout');
    if (!res.done) return { more: true, wake: 0 };
    this.lay = null;
    const layout = res.value;
    const f = ly.f;
    let segs: LabelJob['segs'] = [], down = false;
    if (this.cfg.transit) { const tv = transitView(f.z, f.ox, f.oy, f.w, f.h); segs = tv.segs; down = tv.failed; }
    if (down !== this.transitDown) { this.transitDown = down; this.hooks.onStatus(this.status, down); }
    const t1 = performance.now();
    // only the chunks whose names changed are drawn again
    const job: LabelJob = { layer: L, f, layout, segs, queue: [], seq: this.moveSeq, ver: this.ver };
    const near = [...L.chunks.values()].sort((a, b) => Math.hypot(a.i * CS + CS / 2 - this.vx - this.w / 2, a.j * CS + CS / 2 - this.vy - this.h / 2) - Math.hypot(b.i * CS + CS / 2 - this.vx - this.w / 2, b.j * CS + CS / 2 - this.vy - this.h / 2));
    L.lay = job;
    for (const c of near) if (!c.painted) continue; else if (this.sigOf(job, c) !== c.lsig) job.queue.push(c);
    this.labelsDirty = false;
    this.lastLabels = performance.now();
    perf(performance.now() - t1, 'sigs');
    this.job = job.queue.length ? job : null;
    return { more: !!this.job, wake: 0 };
  }

  /** What a chunk of names shows, as a string: when it is the same as last time, the chunk is not drawn again. */
  private sigOf(job: LabelJob, c: Chunk): string {
    const x0 = c.i * CS - job.f.ox - 6, y0 = c.j * CS - job.f.oy - 6, x1 = x0 + CS + 12, y1 = y0 + CS + 12;
    let s = `${job.ver}|${job.segs.length}|${job.segs[0]?.id ?? ''}|`;
    for (const it of job.layout.items) { const r = it.r; if (r[2] >= x0 && r[0] <= x1 && r[3] >= y0 && r[1] <= y1) s += `${it.main}@${Math.round(it.c.x)},${Math.round(it.c.y)};`; }
    for (const [x, y] of job.layout.dots) if (x >= x0 && x <= x1 && y >= y0 && y <= y1) s += `d${Math.round(x)},${Math.round(y)};`;
    return s;
  }

  /** The names, the metro lines and the border of the place, drawn over the ground of a chunk that has just been drawn. */
  private paintNames(job: LabelJob, c: Chunk) {
    const o = this.cfg.opts, D = c.g.width;
    const g = c.g.getContext('2d');
    if (!g || !D) return;
    const k = D / CS;
    g.setTransform(k, 0, 0, k, 0, 0);
    const ox = c.i * CS, oy = c.j * CS;
    const f: Frame = { W: job.f.W, ox, oy, w: CS, h: CS, z: job.f.z };
    try {
      if (job.segs.length) drawTransit(g, job.segs, f, o.light, this.cfg.margin === 0);
      const x0 = ox - job.f.ox - 6, y0 = oy - job.f.oy - 6;
      const items = job.layout.items.filter((it) => it.r[2] >= x0 && it.r[0] <= x0 + CS + 12 && it.r[3] >= y0 && it.r[1] <= y0 + CS + 12);
      const dots = job.layout.dots.filter(([x, y]) => x >= x0 && x <= x0 + CS + 12 && y >= y0 && y <= y0 + CS + 12);
      paintLabelItems(g, items, dots, job.layout.pal, ox - job.f.ox, oy - job.f.oy);
      if (this.cfg.place && !this.status.failed) { g.setTransform(k, 0, 0, k, 0, 0); drawPlaceLines(g, this.cfg.place, f, this.cfg.lightUi); }
    } catch { /* a chunk that cannot draw its names stays without them */ }
    c.lsig = this.sigOf(job, c);
  }

  // ---- a finished picture, kept as one bitmap ------------------------------------------------------------------------------------------

  /** Whether the picture is whole: one layer, every chunk of the window drawn at full resolution with nothing still on its way, names laid out and drawn. `exact` says whether
   *  every chunk was drawn from its own tiles (not from the coarser stand-ins of a slow or absent connection). */
  settled(): { done: boolean; exact: boolean } {
    const L = this.cur();
    if (!L || !L.shown || this.layers.length > 1 || this.job || this.lay || this.labelsDirty || this.dragging || !L.chunks.size) return { done: false, exact: false };
    let exact = true;
    for (const c of L.chunks.values()) {
      if (!c.painted || c.stale || c.low || c.busy) return { done: false, exact: false };
      if (!c.exact || c.failed) exact = false;
    }
    return { done: true, exact };
  }

  /** Draws the window as it is onto `into` (one canvas the size of the view at the scene's pixel ratio): what a node keeps when its scene goes. */
  snapshot(into: HTMLCanvasElement): boolean {
    const L = this.cur(), d = this.cfg?.opts.dpr;
    if (!L || !d || !this.w || !this.h) return false;
    into.width = Math.round(this.w * d); into.height = Math.round(this.h * d);
    const g = into.getContext('2d');
    if (!g) return false;
    g.fillStyle = paletteFor(this.cfg.opts.mode, this.cfg.opts.light).bg;
    g.fillRect(0, 0, into.width, into.height);
    for (const c of L.chunks.values()) {
      if (!c.painted || !c.g.width) continue;
      g.drawImage(c.g, Math.round((c.i * CS - this.vx) * d), Math.round((c.j * CS - this.vy) * d), Math.round(CS * d), Math.round(CS * d));
    }
    return true;
  }

  destroy() {
    clearTimeout(this.retire); clearTimeout(this.timer);
    clearTimeout(this.warmFallback);
    setTransitHold(false, this);
    dropTileFocus(this);
    this.offTiles?.();
    for (const L of this.layers) this.dropLayer(L);
    this.layers = []; this.pool = []; this.job = null; this.lay = null;
  }
}

function layoutPal(o: MapOpts) { return paletteFor(o.mode, o.light); }
