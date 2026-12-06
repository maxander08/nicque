// Where the labels of a graph go. Every label of a drawing (the names of the axes, the numbers on them, the name of a vector) is requested with a
// preferred place and a priority; the most important are placed first, each is kept inside the picture, and a label that would sit on one already
// placed (or on something the drawing says to avoid, such as the tip of a vector) is moved to the nearest free place or, when it is only a tick
// number, left out. The answer depends only on the request, so labels do not jump about while the graph is dragged or zoomed.
export type Anchor = 'start' | 'middle' | 'end';
export interface LabelReq { key: string; text: string; x: number; y: number; size: number; anchor: Anchor; /** 3 names a vector or curve, 2 an axis, 1 a tick number. */ prio: number; fill?: string }
export interface PlacedLabel extends LabelReq { hidden?: false }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** The width a label takes in the Mono font (every glyph is 0.6 em wide). */
export const labelWidth = (text: string, size: number) => Array.from(text).length * size * 0.6;
const boxOf = (text: string, size: number, x: number, y: number, anchor: Anchor): Rect => {
  const w = labelWidth(text, size), x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
  return { x0, x1: x0 + w, y0: y - size * 0.8, y1: y + size * 0.25 };
};
const hits = (a: Rect, b: Rect, pad = 1.5) => a.x0 < b.x1 + pad && a.x1 + pad > b.x0 && a.y0 < b.y1 + pad && a.y1 + pad > b.y0;

export function placeLabels(reqs: LabelReq[], bounds: { w: number; h: number }, avoid: Rect[] = []): PlacedLabel[] {
  const taken: Rect[] = [...avoid];
  const chosen = new Map<string, PlacedLabel>();
  const order = reqs.map((r, i) => ({ r, i })).sort((a, b) => b.r.prio - a.r.prio || a.i - b.i);
  for (const { r } of order) {
    const gap = r.size * 1.05, flip: Anchor = r.anchor === 'start' ? 'end' : r.anchor === 'end' ? 'start' : r.anchor;
    const fx = r.anchor === 'start' ? -1 : r.anchor === 'end' ? 1 : 0;
    const tries: [number, number, Anchor][] = [
      [0, 0, r.anchor], [0, -gap, r.anchor], [0, gap, r.anchor], [fx * r.size * 0.8, 0, flip], [fx * r.size * 0.8, -gap, flip], [fx * r.size * 0.8, gap, flip], [0, -2 * gap, r.anchor], [0, 2 * gap, r.anchor],
    ];
    let done: PlacedLabel | null = null, fallback: PlacedLabel | null = null;
    for (const [dx, dy, anchor] of tries) {
      let x = r.x + dx, y = r.y + dy, b = boxOf(r.text, r.size, x, y, anchor);
      // keep the label inside the picture
      const sx = b.x0 < 2 ? 2 - b.x0 : b.x1 > bounds.w - 2 ? bounds.w - 2 - b.x1 : 0, sy = b.y0 < 2 ? 2 - b.y0 : b.y1 > bounds.h - 2 ? bounds.h - 2 - b.y1 : 0;
      x += sx; y += sy; b = boxOf(r.text, r.size, x, y, anchor);
      const p: PlacedLabel = { ...r, x, y, anchor };
      if (!fallback) fallback = p;
      if (!taken.some((t) => hits(b, t))) { done = p; taken.push(b); break; }
    }
    // a name that cannot find a free place is still shown (in its preferred place); a tick number is left out rather than drawn over something
    if (!done && r.prio >= 2 && fallback) { done = fallback; taken.push(boxOf(r.text, r.size, fallback.x, fallback.y, fallback.anchor)); }
    if (done) chosen.set(r.key, done);
  }
  return reqs.map((r) => chosen.get(r.key)).filter((l): l is PlacedLabel => !!l);
}

/** The tick values whose labels fit one after another along an axis (no two closer than `minGap`), keeping the first and then every one that clears the last. */
export function thinTicks(vals: number[], pos: (v: number) => number, minGap: number): number[] {
  let last = -Infinity;
  return vals.filter((v) => { const p = pos(v); if (p - last >= minGap) { last = p; return true; } return false; });
}
