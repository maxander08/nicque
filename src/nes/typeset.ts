// NES typesetting engine. Pure geometry: no DOM, no font loading, no measuring in the browser.
//
// MONO-ONLY RULE. Every character is drawn from the bundled Mono font (JetBrains Mono, family “Nicque Math Mono” in nes.css)
// and only when the font's own cmap says it holds the character (fontcoverage.generated.ts, read from the real woff2 files).
// A character the font lacks is NEVER handed to the browser (which would silently pick another font): it is drawn from
// geometric primitives (strokes and curves, see `geo`), or, if there is no construction for it, as a dashed “missing” box and
// reported. Because the font is monospaced the advance of every glyph is exactly ADV em, so layout needs no measuring.
//
// Coordinates: x grows right, y grows DOWN, the baseline of a row is y = 0; a Box has width w, ascent a (above the baseline)
// and descent d (below it). All lengths are in px for the size the layout was asked for.

import { MONO_FONT, MONO_RANGES } from './fontcoverage.generated';
import { DISPLAY_FN, isRefNode, isUnitNode, slotsOf, type Node, type Row } from './model';
import { SYM_BIN, SYM_REL, SYM_SETS } from './symbols';

export const MATH_FONT_FAMILY = '"Nicque Math Mono"';
const U = MONO_FONT.unitsPerEm;
/** Advance of every glyph (em), from the font's OS/2 table. */
export const ADV = MONO_FONT.advance / U;
/** Height of a line box above / below the baseline (em). */
export const ASC = 0.78;
export const DESC = 0.24;
/** The mathematical axis: where fraction bars and the centre of a minus sign sit (em above the baseline). */
export const AXIS = (MONO_FONT.xHeight / U) * 0.54;
const CAP = MONO_FONT.capHeight / U;
/** Stem thickness for strokes drawn geometrically, matched to the font's regular weight (em). */
export const STEM = 0.08;
/** Stroke of the drawn roots and integrals: a touch heavier than STEM, level with a stem of the regular Mono letters beside them (em). It was 0.125, which read as bold next to the Mono font. */
/** How much heavier every drawn stroke gets inside a bold node (a structural attribute, see `Node.a.b`). */
export const BOLD_STROKE = 1.35;
export const STEM_BOLD = 0.095;
/** Stroke of the overbar and the vector arrow, level with the weight of a Mono stem (em). */
export const STEM_ACCENT = 0.09;

/** Does the Mono font itself hold this code point? */
export function covered(cp: number): boolean {
  let lo = 0, hi = MONO_RANGES.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1, [a, b] = MONO_RANGES[m];
    if (cp < a) hi = m - 1; else if (cp > b) lo = m + 1; else return true;
  }
  return false;
}

export type PathStep = { i: number; slot: string };
export type Item =
  | { k: 't'; s: string; x: number; y: number; z: number; b?: boolean; /** A unit symbol: set extra bold and in a lighter colour (see Node.a.u). */ u?: boolean; /** A reference to a variable (Node.a.ref): tinted like the references in the plain fields. */ r?: boolean }
  | { k: 'p'; d: string; w: number; fill?: boolean }
  | { k: 'r'; x: number; y: number; w: number; h: number; dashed?: boolean };
export interface Stop { path: PathStep[]; index: number; x: number; y0: number; y1: number }
export interface Box { w: number; a: number; d: number; items: Item[]; stops: Stop[] }
/** `bold` is inherited down the tree: a node with the attribute `b` makes everything inside it (scripts, fractions, matrix cells …) bold. */
export interface Ctx { size: number; fd: number; path: PathStep[] | null; edit: boolean; miss: Set<string>; bold?: boolean; /** Inside a unit (Node.a.u): inherited down the tree like bold. */ unit?: boolean; /** A variable reference (Node.a.ref). */ ref?: boolean }

const f = (n: number) => String(Math.round(n * 1000) / 1000);
const empty = (): Box => ({ w: 0, a: 0, d: 0, items: [], stops: [] });
const SCRIPT = 0.7;

function put(dst: Box, src: Box, dx: number, dy: number) {
  for (const it of src.items) {
    if (it.k === 't') dst.items.push({ ...it, x: it.x + dx, y: it.y + dy });
    else if (it.k === 'r') dst.items.push({ ...it, x: it.x + dx, y: it.y + dy });
    else dst.items.push({ ...it, d: shiftPath(it.d, dx, dy) });
  }
  for (const s of src.stops) dst.stops.push({ ...s, x: s.x + dx, y0: s.y0 + dy, y1: s.y1 + dy });
  dst.a = Math.max(dst.a, src.a - dy);
  dst.d = Math.max(dst.d, dy + src.d);
  dst.w = Math.max(dst.w, dx + src.w);
}
/** Translates an absolute path made only of M, L, C, Q, A, H?, V? commands written with explicit coordinates. */
function shiftPath(d: string, dx: number, dy: number): string {
  // every path built here uses only absolute M/L/C/Q/Z/A commands with numeric pairs, so a token-wise shift is exact
  const t = d.split(/\s+/);
  const out: string[] = [];
  let cmd = '', argi = 0;
  for (const tok of t) {
    if (/^[MLCQZA]$/i.test(tok)) { cmd = tok.toUpperCase(); argi = 0; out.push(tok); continue; }
    const v = Number(tok);
    if (cmd === 'A') { // rx ry rot large sweep x y
      out.push(argi === 5 ? f(v + dx) : argi === 6 ? f(v + dy) : tok); argi = (argi + 1) % 7;
    } else { out.push(argi % 2 === 0 ? f(v + dx) : f(v + dy)); argi++; }
  }
  return out.join(' ');
}

// ---- geometric glyphs --------------------------------------------------------------------------------------------------------
type Geo = { glyph?: string; /** Strike the glyph a second time this far to the right (em): the double stem of the number sets. */ dbl?: number; paths: string[]; fill?: boolean };
/** Constructions for characters the Mono font lacks. Coordinates are in em inside one 0.6 em cell; v is height above the baseline. */
function geo(ch: string, x: number, s: number): Geo | undefined {
  const P = (cmd: string, ...uv: number[]) => `${cmd} ${uv.map((n, i) => f(i % 2 === 0 ? x + n * s : -n * s)).join(' ')}`;
  const path = (...parts: string[]) => parts.join(' ');
  const cshape = path(P('M', 0.5, 0.62), P('L', 0.3, 0.62), P('C', 0.14, 0.62, 0.1, 0.5, 0.1, 0.38), P('C', 0.1, 0.26, 0.14, 0.14, 0.3, 0.14), P('L', 0.5, 0.14));
  const slash = path(P('M', 0.1, 0.06), P('L', 0.5, 0.7));
  const cshapeR = path(P('M', 0.1, 0.62), P('L', 0.3, 0.62), P('C', 0.46, 0.62, 0.5, 0.5, 0.5, 0.38), P('C', 0.5, 0.26, 0.46, 0.14, 0.3, 0.14), P('L', 0.1, 0.14));
  const wave = (v: number) => path(P('M', 0.06, v), P('C', 0.16, v + 0.14, 0.24, v + 0.14, 0.3, v + 0.04), P('C', 0.36, v - 0.06, 0.44, v - 0.06, 0.54, v + 0.08));
  const ring = (cu: number, cv: number, r: number) => `M ${f(x + (cu + r) * s)} ${f(-cv * s)} A ${f(r * s)} ${f(r * s)} 0 1 0 ${f(x + (cu - r) * s)} ${f(-cv * s)} A ${f(r * s)} ${f(r * s)} 0 1 0 ${f(x + (cu + r) * s)} ${f(-cv * s)}`;
  /** A dot: a stroke as short as it is thick. */
  const dot = (u: number, v: number) => path(P('M', u, v - 0.045), P('L', u, v + 0.045));
  switch (ch) {
    case '≤': return { paths: [path(P('M', 0.5, 0.62), P('L', 0.1, 0.46), P('L', 0.5, 0.3)), path(P('M', 0.1, 0.12), P('L', 0.5, 0.12))] };
    case '≥': return { paths: [path(P('M', 0.1, 0.62), P('L', 0.5, 0.46), P('L', 0.1, 0.3)), path(P('M', 0.1, 0.12), P('L', 0.5, 0.12))] };
    case '≠': return { glyph: '=', paths: [path(P('M', 0.14, 0.08), P('L', 0.46, 0.64))] };
    case '≈': return { paths: [path(P('M', 0.06, 0.46), P('C', 0.16, 0.6, 0.24, 0.6, 0.3, 0.5), P('C', 0.36, 0.4, 0.44, 0.4, 0.54, 0.54)), path(P('M', 0.06, 0.26), P('C', 0.16, 0.4, 0.24, 0.4, 0.3, 0.3), P('C', 0.36, 0.2, 0.44, 0.2, 0.54, 0.34))] };
    case '∞': return { paths: [path(P('M', 0.3, 0.3), P('C', 0.38, 0.46, 0.56, 0.46, 0.56, 0.3), P('C', 0.56, 0.14, 0.38, 0.14, 0.3, 0.3), P('C', 0.22, 0.46, 0.04, 0.46, 0.04, 0.3), P('C', 0.04, 0.14, 0.22, 0.14, 0.3, 0.3))] };
    case '∂': return { paths: [path(P('M', 0.46, 0.4), P('C', 0.46, 0.2, 0.36, 0.06, 0.26, 0.06), P('C', 0.12, 0.06, 0.07, 0.2, 0.07, 0.32), P('C', 0.07, 0.46, 0.15, 0.56, 0.27, 0.56), P('C', 0.38, 0.56, 0.46, 0.48, 0.46, 0.4), P('C', 0.46, 0.62, 0.42, 0.74, 0.26, 0.76))] };
    case '∇': return { paths: [path(P('M', 0.05, 0.72), P('L', 0.55, 0.72), P('L', 0.3, 0.04), P('Z'))] };
    case '→': return { paths: [path(P('M', 0.04, 0.34), P('L', 0.56, 0.34)), path(P('M', 0.4, 0.5), P('L', 0.56, 0.34), P('L', 0.4, 0.18))] };
    case '⇒': return { paths: [path(P('M', 0.04, 0.44), P('L', 0.5, 0.44)), path(P('M', 0.04, 0.24), P('L', 0.5, 0.24)), path(P('M', 0.38, 0.6), P('L', 0.56, 0.34), P('L', 0.38, 0.08))] };
    case '∈': return { paths: [cshape, path(P('M', 0.1, 0.38), P('L', 0.46, 0.38))] };
    case '∉': return { paths: [cshape, path(P('M', 0.1, 0.38), P('L', 0.46, 0.38)), slash] };
    case '⊂': return { paths: [cshape] };
    case '⊆': return { paths: [cshape, path(P('M', 0.1, 0.04), P('L', 0.5, 0.04))] };
    case '∪': return { paths: [path(P('M', 0.08, 0.64), P('L', 0.08, 0.34), P('C', 0.08, 0.1, 0.52, 0.1, 0.52, 0.34), P('L', 0.52, 0.64))] };
    case '∩': return { paths: [path(P('M', 0.08, 0.04), P('L', 0.08, 0.34), P('C', 0.08, 0.58, 0.52, 0.58, 0.52, 0.34), P('L', 0.52, 0.04))] };
    case '∅': return { paths: [path(P('M', 0.5, 0.34), `A ${f(0.2 * s)} ${f(0.2 * s)} 0 1 0 ${f(x + 0.1 * s)} ${f(-0.34 * s)} A ${f(0.2 * s)} ${f(0.2 * s)} 0 1 0 ${f(x + 0.5 * s)} ${f(-0.34 * s)}`), slash] };
    case '∀': return { paths: [path(P('M', 0.06, 0.7), P('L', 0.3, 0.04), P('L', 0.54, 0.7)), path(P('M', 0.15, 0.44), P('L', 0.45, 0.44))] };
    case '∃': return { paths: [path(P('M', 0.1, 0.7), P('L', 0.5, 0.7), P('L', 0.5, 0.04), P('L', 0.1, 0.04)), path(P('M', 0.1, 0.37), P('L', 0.5, 0.37))] };
    case '∣': return { paths: [path(P('M', 0.3, 0.8), P('L', 0.3, -0.12))] };
    case '‖': return { paths: [path(P('M', 0.22, 0.8), P('L', 0.22, -0.12)), path(P('M', 0.38, 0.8), P('L', 0.38, -0.12))] };
    case '′': return { paths: [path(P('M', 0.34, 0.74), P('L', 0.26, 0.5))] };
    case '√': return { paths: [path(P('M', 0.04, 0.36), P('L', 0.14, 0.4), P('L', 0.28, 0.02), P('L', 0.5, 0.74), P('L', 0.6, 0.74))] };
    case '∫': return { paths: [path(P('M', 0.14, -0.1), P('C', 0.2, -0.18, 0.3, -0.14, 0.32, 0.02), P('L', 0.36, 0.6), P('C', 0.38, 0.76, 0.46, 0.82, 0.52, 0.76))] };
    // ---- the extended symbols (symbols.ts) ----
    case '≡': return { paths: [0.5, 0.33, 0.16].map((v) => path(P('M', 0.08, v), P('L', 0.52, v))) };
    case '∼': return { paths: [wave(0.36)] };
    case '≅': return { paths: [wave(0.5), path(P('M', 0.08, 0.3), P('L', 0.52, 0.3)), path(P('M', 0.08, 0.14), P('L', 0.52, 0.14))] };
    case '∝': return { paths: [path(P('M', 0.54, 0.46), P('C', 0.42, 0.46, 0.36, 0.3, 0.26, 0.22), P('C', 0.18, 0.16, 0.08, 0.16, 0.08, 0.3), P('C', 0.08, 0.44, 0.18, 0.44, 0.26, 0.38), P('C', 0.36, 0.3, 0.42, 0.14, 0.54, 0.14))] };
    case '≪': return { paths: [path(P('M', 0.3, 0.56), P('L', 0.06, 0.36), P('L', 0.3, 0.16)), path(P('M', 0.54, 0.56), P('L', 0.3, 0.36), P('L', 0.54, 0.16))] };
    case '≫': return { paths: [path(P('M', 0.06, 0.56), P('L', 0.3, 0.36), P('L', 0.06, 0.16)), path(P('M', 0.3, 0.56), P('L', 0.54, 0.36), P('L', 0.3, 0.16))] };
    case '⊃': return { paths: [cshapeR] };
    case '⊇': return { paths: [cshapeR, path(P('M', 0.1, 0.04), P('L', 0.5, 0.04))] };
    case '⊄': return { paths: [cshape, slash] };
    case '∋': return { paths: [cshapeR, path(P('M', 0.14, 0.38), P('L', 0.5, 0.38))] };
    case '←': return { paths: [path(P('M', 0.56, 0.34), P('L', 0.04, 0.34)), path(P('M', 0.2, 0.5), P('L', 0.04, 0.34), P('L', 0.2, 0.18))] };
    case '↔': return { paths: [path(P('M', 0.04, 0.34), P('L', 0.56, 0.34)), path(P('M', 0.2, 0.5), P('L', 0.04, 0.34), P('L', 0.2, 0.18)), path(P('M', 0.4, 0.5), P('L', 0.56, 0.34), P('L', 0.4, 0.18))] };
    case '↦': return { paths: [path(P('M', 0.06, 0.5), P('L', 0.06, 0.18)), path(P('M', 0.06, 0.34), P('L', 0.56, 0.34)), path(P('M', 0.4, 0.5), P('L', 0.56, 0.34), P('L', 0.4, 0.18))] };
    case '⇐': return { paths: [path(P('M', 0.1, 0.44), P('L', 0.56, 0.44)), path(P('M', 0.1, 0.24), P('L', 0.56, 0.24)), path(P('M', 0.22, 0.6), P('L', 0.04, 0.34), P('L', 0.22, 0.08))] };
    case '⇔': return { paths: [path(P('M', 0.1, 0.44), P('L', 0.5, 0.44)), path(P('M', 0.1, 0.24), P('L', 0.5, 0.24)), path(P('M', 0.2, 0.6), P('L', 0.03, 0.34), P('L', 0.2, 0.08)), path(P('M', 0.4, 0.6), P('L', 0.57, 0.34), P('L', 0.4, 0.08))] };
    case '∧': return { paths: [path(P('M', 0.08, 0.1), P('L', 0.3, 0.64), P('L', 0.52, 0.1))] };
    case '∨': return { paths: [path(P('M', 0.08, 0.64), P('L', 0.3, 0.1), P('L', 0.52, 0.64))] };
    case '¬': return { paths: [path(P('M', 0.08, 0.46), P('L', 0.5, 0.46), P('L', 0.5, 0.2))] };
    case '⊕': return { paths: [ring(0.3, 0.34, 0.22), path(P('M', 0.3, 0.12), P('L', 0.3, 0.56)), path(P('M', 0.08, 0.34), P('L', 0.52, 0.34))] };
    case '⊗': return { paths: [ring(0.3, 0.34, 0.22), path(P('M', 0.145, 0.185), P('L', 0.455, 0.495)), path(P('M', 0.145, 0.495), P('L', 0.455, 0.185))] };
    case '∄': return { paths: [path(P('M', 0.1, 0.7), P('L', 0.5, 0.7), P('L', 0.5, 0.04), P('L', 0.1, 0.04)), path(P('M', 0.1, 0.37), P('L', 0.5, 0.37)), slash] };
    case '∖': return { paths: [path(P('M', 0.1, 0.64), P('L', 0.5, 0.08))] };
    case '⊤': return { paths: [path(P('M', 0.08, 0.66), P('L', 0.52, 0.66)), path(P('M', 0.3, 0.66), P('L', 0.3, 0.04))] };
    case '⊥': return { paths: [path(P('M', 0.08, 0.04), P('L', 0.52, 0.04)), path(P('M', 0.3, 0.04), P('L', 0.3, 0.66))] };
    case '⊢': return { paths: [path(P('M', 0.1, 0.66), P('L', 0.1, 0.04)), path(P('M', 0.1, 0.35), P('L', 0.5, 0.35))] };
    case '∴': return { paths: [dot(0.3, 0.6), dot(0.12, 0.2), dot(0.48, 0.2)] };
    case '∵': return { paths: [dot(0.12, 0.6), dot(0.48, 0.6), dot(0.3, 0.2)] };
    case '⋯': return { paths: [dot(0.08, 0.3), dot(0.3, 0.3), dot(0.52, 0.3)] };
    case '∘': return { paths: [ring(0.3, 0.42, 0.13)] };
    case '∗': return { paths: [path(P('M', 0.3, 0.62), P('L', 0.3, 0.18)), path(P('M', 0.11, 0.51), P('L', 0.49, 0.29)), path(P('M', 0.11, 0.29), P('L', 0.49, 0.51))] };
    case '∠': return { paths: [path(P('M', 0.5, 0.56), P('L', 0.08, 0.06), P('L', 0.54, 0.06))] };
    case '∥': return { paths: [path(P('M', 0.22, 0.7), P('L', 0.22, -0.04)), path(P('M', 0.38, 0.7), P('L', 0.38, -0.04))] };
    case 'ℕ': case 'ℤ': case 'ℚ': case 'ℝ': case 'ℂ': return { glyph: SYM_SETS.find((q) => q.ch === ch)!.base, dbl: 0.07, paths: [] };
    case '∑': case '∏': return undefined; // drawn as the Mono glyphs Σ and Π (see bigOperator)
    default: return undefined;
  }
}

function textBox(str: string, ctx: Ctx, size = ctx.size): Box {
  const chars = Array.from(str);
  const b: Box = { w: chars.length * ADV * size, a: ASC * size, d: DESC * size, items: [], stops: [] };
  let run = '', runX = 0;
  const flush = () => { if (run) { b.items.push({ k: 't', s: run, x: runX, y: 0, z: size, ...(ctx.bold ? { b: true } : {}), ...(ctx.unit ? { u: true } : {}), ...(ctx.ref ? { r: true } : {}) }); run = ''; } };
  chars.forEach((ch, i) => {
    const x = i * ADV * size;
    const cp = ch.codePointAt(0)!;
    if (covered(cp)) { if (!run) runX = x; run += ch; return; }
    flush();
    const g = geo(ch, x, size);
    if (g) {
      if (g.glyph) { const bb = { ...(ctx.bold ? { b: true } : {}), ...(ctx.unit ? { u: true } : {}), ...(ctx.ref ? { r: true } : {}) }; b.items.push({ k: 't', s: g.glyph, x, y: 0, z: size, ...bb }); if (g.dbl) b.items.push({ k: 't', s: g.glyph, x: x + g.dbl * size, y: 0, z: size, ...bb }); }
      for (const d of g.paths) b.items.push({ k: 'p', d, w: (ch === '√' || ch === '∫' ? STEM_BOLD : STEM) * size });
    } else { ctx.miss.add(ch); b.items.push({ k: 'r', x: x + 0.06 * size, y: -CAP * size, w: (ADV - 0.12) * size, h: CAP * size, dashed: true }); }
  });
  flush();
  return b;
}

// ---- delimiters (glyph when the content is one line high, drawn when it is taller) --------------------------------------------
function delimBox(ch: string, left: boolean, a: number, d: number, ctx: Ctx): Box {
  const s = ctx.size, H = a + d;
  const single = H <= (ASC + DESC) * s * 1.2;
  if (single && '()[]{}|'.includes(ch)) return textBox(ch, ctx);
  const w = ch === '|' ? 0.2 * s : ch === '‖' ? 0.3 * s : 0.34 * s;
  const top = -a, bot = d, mid = (top + bot) / 2;
  const x0 = left ? 0 : w;      // the side the arc's tips sit on
  const tip = left ? w * 0.85 : w * 0.15, bulge = left ? w * 0.1 : w * 0.9;
  let paths: string[] = [];
  const o = left ? 1 : -1;
  const L = (a1: number) => (left ? a1 : w - a1);
  void x0;
  switch (ch) {
    case '(': case ')': paths = [`M ${f(tip)} ${f(top)} Q ${f(bulge - o * w * 0.35)} ${f(mid)} ${f(tip)} ${f(bot)}`]; break;
    case '[': case ']': paths = [`M ${f(L(w * 0.85))} ${f(top)} L ${f(L(w * 0.15))} ${f(top)} L ${f(L(w * 0.15))} ${f(bot)} L ${f(L(w * 0.85))} ${f(bot)}`]; break;
    case '{': case '}': {
      const c = L(w * 0.45), e = L(w), z = L(0);
      paths = [`M ${f(e)} ${f(top)} Q ${f(c)} ${f(top)} ${f(c)} ${f(top + 0.14 * H)} L ${f(c)} ${f(mid - 0.1 * H)} Q ${f(c)} ${f(mid)} ${f(z)} ${f(mid)} Q ${f(c)} ${f(mid)} ${f(c)} ${f(mid + 0.1 * H)} L ${f(c)} ${f(bot - 0.14 * H)} Q ${f(c)} ${f(bot)} ${f(e)} ${f(bot)}`]; break;
    }
    case '|': paths = [`M ${f(w / 2)} ${f(top)} L ${f(w / 2)} ${f(bot)}`]; break;
    case '‖': paths = [`M ${f(w * 0.3)} ${f(top)} L ${f(w * 0.3)} ${f(bot)}`, `M ${f(w * 0.7)} ${f(top)} L ${f(w * 0.7)} ${f(bot)}`]; break;
    default: return textBox(ch, ctx);
  }
  return { w, a, d, items: paths.map((d2) => ({ k: 'p' as const, d: d2, w: STEM * s })), stops: [] };
}

// ---- rows and nodes --------------------------------------------------------------------------------------------------------------
const REL = new Set(['=', '≠', '<', '>', '≤', '≥', '≈', '→', '⇒', '∈', '∉', '⊂', '⊆', ':']);
const ARITH = new Set(['+', '−', '±', '×', '·', '÷', '∪', '∩']);
const sub1 = (ctx: Ctx, i: number, slot: string, scale = 1, fd = ctx.fd): Ctx => ({ ...ctx, size: ctx.size * scale, fd, path: ctx.path ? [...ctx.path, { i, slot }] : null });
const cache = new WeakMap<Row, Map<string, Box>>();

export function layoutRow(row: Row, ctx: Ctx, forcePh = true): Box {
  const key = `${f(ctx.size)}|${ctx.fd}|${forcePh ? 1 : 0}|${ctx.bold ? 'b' : ''}${ctx.unit ? 'u' : ''}${ctx.ref ? 'r' : ''}`;
  if (!ctx.path && !ctx.edit && row.length) { const hit = cache.get(row)?.get(key); if (hit) { void hit; /* cached boxes carry no stops, safe to reuse */ return hit; } }
  const s = ctx.size;
  const b: Box = { w: 0, a: ASC * s, d: DESC * s, items: [], stops: [] };
  const mine: Stop[] = [];
  const stop = (index: number, x: number, y0 = -ASC * s, y1 = DESC * s) => { if (ctx.path) { const st = { path: ctx.path, index, x, y0, y1 }; mine.push(st); b.stops.push(st); } };
  if (row.length === 0) {
    if (forcePh || ctx.edit) {
      b.w = 0.55 * s;
      b.items.push({ k: 'r', x: 0.04 * s, y: -CAP * s, w: 0.47 * s, h: CAP * s, dashed: true });
    }
    // an empty slot is a box one cap-height tall: its caret is that tall (a little over), centred in the box, not a full text line
    stop(0, b.w / 2, -(CAP + 0.08) * s, 0.08 * s);
    return b;
  }
  let x = 0;
  stop(0, 0);
  row.forEach((n, i) => {
    const prev = row[i - 1];
    let pre = 0, post = 0;
    if (n.t === 'op' && n.v) {
      const unary = (n.v === '−' || n.v === '+' || n.v === '±') && (!prev || prev.t === 'op' && prev.v !== '!');
      if (REL.has(n.v) || SYM_REL.has(n.v)) pre = post = 0.28 * s; else if ((ARITH.has(n.v) || SYM_BIN.has(n.v)) && !unary && i < row.length - 1) pre = post = 0.2 * s; else if (n.v === ',' || n.v === ';') post = 0.18 * s;
    }
    if (n.t === 'fn') post = 0.06 * s;
    // A unit stands apart from the number it measures (2 h 40 min) without a space being typed: the gap is drawn, not stored.
    if (n.t === 'unit' && prev && (prev.t === 'num' || prev.t === 'unit')) pre = 0.3 * s;
    else if (n.t === 'num' && prev && prev.t === 'unit') pre = 0.3 * s;
    x += pre;
    // A bold node makes its whole subtree bold (its text in the bold face, its drawn strokes heavier); inside one already, nothing more is added.
    const own = !!n.a?.b && !ctx.bold;
    // A unit symbol (Node.a.u) is set in its own style, and so is everything inside it (its exponent).
    const inUnit = isUnitNode(n) && !ctx.unit;
    const isRef = isRefNode(n) && !ctx.ref;
    const nb = layoutNode(n, i, own || inUnit || isRef ? { ...ctx, ...(own || inUnit ? { bold: true } : {}), ...(inUnit ? { unit: true } : {}), ...(isRef ? { ref: true } : {}) } : ctx);
    if (own) nb.items = nb.items.map((it) => (it.k === 'p' ? { ...it, w: it.w * BOLD_STROKE } : it));
    put(b, nb, x, 0);
    x += nb.w;
    b.w = Math.max(b.w, x);
    stop(i + 1, x);
    x += post;
  });
  b.w = x;
  // The caret of a row is as tall as the row: taller after a matrix, a fraction or a root than after plain text, and level with the selection.
  for (const st of mine) { st.y0 = -b.a; st.y1 = b.d; }
  if (!ctx.path && !ctx.edit) { let m = cache.get(row); if (!m) cache.set(row, (m = new Map())); m.set(key, b); }
  return b;
}

function slot(n: Node, k: string): Row { return n.s?.[k] ?? []; }

function layoutNode(n: Node, i: number, ctx: Ctx): Box {
  const s = ctx.size;
  const rowAt = (k: string, scale = 1, fd = ctx.fd) => layoutRow(slot(n, k), sub1(ctx, i, k, scale, fd));
  switch (n.t) {
    case 'num': case 'id': case 'const': case 'unit': return textBox(n.v ?? '', ctx);
    case 'op': return textBox(n.v === '-' ? '−' : n.v === '*' ? '×' : (n.v ?? ''), ctx);
    case 'fn': return textBox(DISPLAY_FN[n.v ?? ''] ?? n.v ?? '', ctx);
    case 'frac': {
      const fs = ctx.fd > 0 ? 0.8 : 1;
      const nb = rowAt('n', fs, ctx.fd + 1), db = rowAt('d', fs, ctx.fd + 1);
      const pad = 0.12 * s, w = Math.max(nb.w, db.w) + 2 * pad, gap = 0.1 * s, th = STEM * s * 0.8;
      const axis = AXIS * s;
      const out: Box = { w, a: 0, d: 0, items: [], stops: [] };
      out.items.push({ k: 'p', d: `M ${f(0.04 * s)} ${f(-axis)} L ${f(w - 0.04 * s)} ${f(-axis)}`, w: th });
      put(out, nb, pad + (w - 2 * pad - nb.w) / 2, -(axis + gap + nb.d));
      put(out, db, pad + (w - 2 * pad - db.w) / 2, -axis + gap + db.a);
      out.a = Math.max(out.a, axis + 0.02 * s); out.d = Math.max(out.d, 0);
      return out;
    }
    case 'pow': case 'sub': {
      const isPow = n.t === 'pow';
      const bb = rowAt('b');
      const es = s * SCRIPT * (ctx.fd > 1 ? 0.9 : 1);
      const eb = layoutRow(slot(n, isPow ? 'e' : 'i'), { ...sub1(ctx, i, isPow ? 'e' : 'i'), size: es, fd: ctx.fd });
      const out = empty();
      put(out, bb, 0, 0);
      const dy = isPow ? -Math.max(0.36 * s, bb.a - 0.39 * es, eb.d + 0.14 * s) : Math.max(0.2 * s, eb.a - 0.8 * (MONO_FONT.xHeight / U) * s);
      put(out, eb, bb.w + 0.02 * s, dy);
      out.w += 0.04 * s;
      return out;
    }
    case 'root': {
      const cb = rowAt('x');
      const hasN = !!n.s?.n;
      const nb = hasN ? layoutRow(slot(n, 'n'), { ...sub1(ctx, i, 'n'), size: s * 0.5 }) : empty();
      const top = -(cb.a + 0.14 * s), bot = cb.d + 0.04 * s, H = bot - top;
      const pl = 0.06 * s; // breathing room between the sign and whatever comes before it
      const lead = Math.max(0.58 * s, hasN ? nb.w + 0.2 * s : 0);
      const w = pl + lead + cb.w + 0.08 * s;
      const out: Box = { w, a: cb.a + 0.14 * s + STEM_BOLD * s, d: bot, items: [], stops: [] };
      const tx = pl + lead - 0.58 * s;
      out.items.push({ k: 'p', d: `M ${f(tx)} ${f(top + 0.58 * H)} L ${f(tx + 0.12 * s)} ${f(top + 0.52 * H)} L ${f(tx + 0.3 * s)} ${f(bot)} L ${f(tx + 0.58 * s)} ${f(top)} L ${f(w)} ${f(top)}`, w: STEM_BOLD * s });
      put(out, cb, pl + lead, 0);
      // the index sits above the sign's tick, its right edge clear of the rising stroke
      if (hasN) put(out, nb, pl + Math.max(0, lead - 0.58 * s + 0.4 * s - nb.w), top + 0.45 * H - nb.d - 0.02 * s);
      return out;
    }
    case 'group': {
      const cb = rowAt('x');
      const o = String(n.a?.o ?? '('), c = String(n.a?.c ?? ')');
      const a = Math.max(cb.a, ASC * s) + 0.04 * s, d = Math.max(cb.d, DESC * s) + 0.04 * s;
      const lb = delimBox(o, true, a, d, ctx), rb = delimBox(c, false, a, d, ctx);
      const out = empty();
      // A group that wraps a single matrix, det( [..] ), keeps a little clearance so its round delimiters do not touch the matrix's own brackets.
      const lone = (n.s?.x?.length === 1 && n.s.x[0].t === 'matrix') ? 0.14 * s : 0;
      put(out, lb, 0, 0); put(out, cb, lb.w + lone, 0); put(out, rb, lb.w + cb.w + 2 * lone, 0);
      out.a = Math.max(out.a, a); out.d = Math.max(out.d, d); out.w = lb.w + cb.w + rb.w + 2 * lone;
      return out;
    }
    case 'big': return bigOperator(n, i, ctx);
    case 'lim': {
      const word = textBox('lim', ctx);
      const ss = s * SCRIPT;
      const vb = layoutRow(slot(n, 'v'), { ...sub1(ctx, i, 'v'), size: ss }), tb = layoutRow(slot(n, 'to'), { ...sub1(ctx, i, 'to'), size: ss });
      const arrow = textBox('→', { ...ctx, size: ss });
      const under = empty();
      put(under, vb, 0, 0); put(under, arrow, vb.w, 0); put(under, tb, vb.w + arrow.w, 0);
      const W = Math.max(word.w, under.w);
      const out: Box = { w: W, a: 0, d: 0, items: [], stops: [] };
      put(out, word, (W - word.w) / 2, 0);
      put(out, under, (W - under.w) / 2, word.d + under.a + 0.04 * s);
      const body = rowAt('x');
      put(out, body, W + 0.2 * s, 0);
      out.w = W + 0.2 * s + body.w;
      return out;
    }
    case 'deriv': {
      const partial = n.v === '∂';
      const ks = layoutRow(slot(n, 'k'), { ...sub1(ctx, i, 'k'), size: s * SCRIPT });
      const kMirror = layoutRow(slot(n, 'k'), { ...ctx, path: null, edit: false, size: s * SCRIPT });
      const sym = textBox(partial ? '∂' : 'd', ctx);
      const fb = rowAt('f'), xb = rowAt('x');
      const top = empty(), bot = empty();
      put(top, sym, 0, 0); if (slot(n, 'k').length || ctx.edit) put(top, ks, sym.w, -Math.max(0.36 * s, 0.39 * s)); const tw = sym.w + (slot(n, 'k').length || ctx.edit ? ks.w : 0);
      put(top, fb, tw + 0.1 * s, 0);
      put(bot, sym, 0, 0); put(bot, xb, sym.w, 0); if (slot(n, 'k').length || ctx.edit) put(bot, kMirror, sym.w + xb.w, -0.36 * s);
      const pad = 0.1 * s, w = Math.max(top.w, bot.w) + 2 * pad, axis = AXIS * s, gap = 0.1 * s;
      const out: Box = { w, a: axis, d: 0, items: [{ k: 'p', d: `M ${f(0.04 * s)} ${f(-axis)} L ${f(w - 0.04 * s)} ${f(-axis)}`, w: STEM * s * 0.8 }], stops: [] };
      put(out, top, pad + (w - 2 * pad - top.w) / 2, -(axis + gap + top.d));
      put(out, bot, pad + (w - 2 * pad - bot.w) / 2, -axis + gap + bot.a);
      return out;
    }
    case 'matrix': return matrixBox(n, i, ctx);
    case 'over': {
      // An overbar (x̄) or a vector arrow (v⃗) above its content. The accent sits just over the ink: the cap height for plain text,
      // the top of the content otherwise, so x̄ and X̄ and (a + b)‾ each get the same clearance.
      const cb = rowAt('x');
      const vec = n.v === 'vec';
      const top = cb.a <= ASC * s + 1e-6 ? CAP * s : cb.a - 0.04 * s;
      const th = STEM_ACCENT * s, gap = (vec ? 0.15 : 0.11) * s;
      const y = -(top + gap);
      const x0 = 0.04 * s, x1 = Math.max(cb.w - 0.04 * s, x0 + 0.24 * s);
      const out = empty();
      put(out, cb, 0, 0);
      out.items.push({ k: 'p', d: `M ${f(x0)} ${f(y)} L ${f(x1)} ${f(y)}`, w: th });
      if (vec) out.items.push({ k: 'p', d: `M ${f(x1 - 0.12 * s)} ${f(y - 0.09 * s)} L ${f(x1)} ${f(y)} L ${f(x1 - 0.12 * s)} ${f(y + 0.09 * s)}`, w: th });
      out.a = Math.max(out.a, top + gap + th);
      out.w = cb.w;
      return out;
    }
    case 'cases': {
      const cnt = Number(n.a?.n ?? 0);
      const rows: { v: Box; c: Box }[] = [];
      for (let r = 0; r < cnt; r++) rows.push({ v: rowAt(`v${r}`), c: rowAt(`c${r}`) });
      const vw = Math.max(0, ...rows.map((r) => r.v.w)), gapx = 1.2 * s;
      const out: Box = { w: 0, a: 0, d: 0, items: [], stops: [] };
      const hs = rows.map((r) => Math.max(r.v.a, r.c.a) + Math.max(r.v.d, r.c.d) + 0.2 * s);
      const total = hs.reduce((a, b) => a + b, 0);
      let y = -(total / 2) + AXIS * s;
      const inner = empty();
      rows.forEach((r, k) => {
        const base = y + Math.max(r.v.a, r.c.a) + 0.1 * s;
        put(inner, r.v, 0, base); put(inner, textBox('if', ctx), vw + 0.6 * s, base); put(inner, r.c, vw + gapx + 0.9 * s, base);
        y += hs[k];
      });
      const brace = delimBox('{', true, inner.a + 0.04 * s, inner.d + 0.04 * s, ctx);
      put(out, brace, 0, 0); put(out, inner, brace.w + 0.1 * s, 0);
      return out;
    }
    default: {
      // An unknown construct: kept intact, drawn as a labelled box (never silently dropped).
      const label = textBox(String(n.t), { ...ctx, size: s * 0.6 });
      const out: Box = { w: label.w + 0.3 * s, a: ASC * s, d: DESC * s, items: [{ k: 'r', x: 0.02 * s, y: -ASC * s, w: label.w + 0.26 * s, h: (ASC + DESC) * s, dashed: true }], stops: [] };
      put(out, label, 0.15 * s, -0.1 * s);
      for (const k of slotsOf(n)) { const sb = layoutRow(slot(n, k), sub1(ctx, i, k, 0.6)); put(out, sb, out.w + 0.1 * s, 0); }
      return out;
    }
  }
}

function matrixBox(n: Node, i: number, ctx: Ctx): Box {
  const s = ctx.size;
  const R = Math.max(1, Number(n.a?.r ?? 1)), C = Math.max(1, Number(n.a?.c ?? 1));
  const cells: Box[][] = [];
  for (let r = 0; r < R; r++) { cells.push([]); for (let c = 0; c < C; c++) cells[r].push(layoutRow(slot(n, `${r},${c}`), sub1(ctx, i, `${r},${c}`))); }
  const colW = Array.from({ length: C }, (_, c) => Math.max(...cells.map((row) => row[c].w)));
  const rowA = cells.map((row) => Math.max(...row.map((b) => b.a))), rowD = cells.map((row) => Math.max(...row.map((b) => b.d)));
  const gx = 0.9 * s, gy = 0.22 * s;
  const innerW = colW.reduce((a, b) => a + b, 0) + gx * (C - 1);
  const innerH = rowA.reduce((a, b) => a + b, 0) + rowD.reduce((a, b) => a + b, 0) + gy * (R - 1);
  const inner: Box = { w: innerW, a: 0, d: 0, items: [], stops: [] };
  // The matrix is centred on the maths axis (the line a fraction bar and an "=" sit on, AXIS above the baseline), like the fraction above.
  let y = -(innerH / 2) - AXIS * s;
  for (let r = 0; r < R; r++) {
    const base = y + rowA[r];
    let x = 0;
    for (let c = 0; c < C; c++) { put(inner, cells[r][c], x + (colW[c] - cells[r][c].w) / 2, base); x += colW[c] + gx; }
    y += rowA[r] + rowD[r] + gy;
  }
  const o = String(n.a?.d ?? '['), cl = o === '(' ? ')' : o === '[' ? ']' : o === '{' ? '}' : o === '|' ? '|' : o === '‖' ? '‖' : '';
  const a = inner.a + 0.1 * s, d = inner.d + 0.1 * s;
  const out = empty();
  if (!cl) { put(out, inner, 0, 0); return out; }
  const stretched = { ...ctx };
  const lb = delimBox(o === '[' && a + d <= (ASC + DESC) * s * 1.2 ? o : o, true, Math.max(a, (ASC + 0.1) * s), Math.max(d, (DESC + 0.1) * s), stretched), rb = delimBox(cl, false, Math.max(a, (ASC + 0.1) * s), Math.max(d, (DESC + 0.1) * s), stretched);
  put(out, lb, 0, 0); put(out, inner, lb.w + 0.2 * s, 0); put(out, rb, lb.w + 0.4 * s + inner.w, 0);
  out.w = lb.w + rb.w + inner.w + 0.4 * s;
  return out;
}

const INT_KINDS: Record<string, number> = { int: 1, oint: 1, iint: 2, iiint: 3 };
function bigOperator(n: Node, i: number, ctx: Ctx): Box {
  const s = ctx.size, kind = String(n.v);
  const ss = s * SCRIPT;
  const lo = layoutRow(slot(n, 'lo'), { ...sub1(ctx, i, 'lo'), size: ss }), hi = layoutRow(slot(n, 'hi'), { ...sub1(ctx, i, 'hi'), size: ss });
  const showBounds = (r: Row) => r.length > 0 || ctx.edit;
  const body = layoutRow(slot(n, 'x'), sub1(ctx, i, 'x'));
  const out = empty();
  let x = 0;
  const axis = AXIS * s;
  if (kind === 'sum' || kind === 'prod') {
    // Σ and Π are Mono glyphs (Greek capital letters of the same font), drawn at a larger size and centred on the axis.
    const Z = 1.5;
    const sym = textBox(kind === 'sum' ? 'Σ' : 'Π', ctx, s * Z);
    const symW = sym.w, capH = CAP * s * Z, base = -(axis - capH / 2) * -1; // baseline below the axis by capH/2
    const by = capH / 2 - axis;
    const W = Math.max(symW, showBounds(slot(n, 'hi')) ? hi.w : 0, showBounds(slot(n, 'lo')) ? lo.w : 0) + 0.1 * s;
    void base;
    put(out, sym, (W - symW) / 2, by);
    const symTop = by - capH, symBot = by;
    if (showBounds(slot(n, 'hi'))) put(out, hi, (W - hi.w) / 2, symTop - 0.1 * s - hi.d);
    if (showBounds(slot(n, 'lo'))) put(out, lo, (W - lo.w) / 2, symBot + 0.12 * s + lo.a);
    x = W + 0.12 * s;
  } else {
    const count = INT_KINDS[kind] ?? 1;
    const H = 2.0 * s, wI = 0.46 * s;
    const pl = 0.06 * s; // breathing room between the sign and whatever comes before it (a dx, a letter)
    const top = -(axis + H / 2 - 0.04 * s) , bot = top + H;
    // The integral sign: a slanted S drawn with one cubic stroke (a glyph the Mono font does not have), repeated for double / triple.
    for (let k = 0; k < count; k++) {
      const x0 = pl + k * 0.3 * s;
      out.items.push({ k: 'p', d: `M ${f(x0 + 0.02 * wI)} ${f(bot - 0.1 * H * 0.5)} C ${f(x0 + 0.1 * wI)} ${f(bot + 0.01 * H)} ${f(x0 + 0.42 * wI)} ${f(bot + 0.01 * H)} ${f(x0 + 0.46 * wI)} ${f(bot - 0.18 * H)} L ${f(x0 + 0.74 * wI)} ${f(top + 0.18 * H)} C ${f(x0 + 0.78 * wI)} ${f(top - 0.01 * H)} ${f(x0 + 1.1 * wI)} ${f(top - 0.01 * H)} ${f(x0 + 1.18 * wI)} ${f(top + 0.05 * H)}`, w: STEM_BOLD * s });
    }
    if (kind === 'oint') out.items.push({ k: 'p', d: `M ${f(pl + 0.9 * wI)} ${f(-axis)} A ${f(0.42 * wI)} ${f(0.22 * s)} 0 1 0 ${f(pl + 0.06 * wI)} ${f(-axis)} A ${f(0.42 * wI)} ${f(0.22 * s)} 0 1 0 ${f(pl + 0.9 * wI)} ${f(-axis)}`, w: STEM_BOLD * s * 0.6 });
    const lastX = pl + (count - 1) * 0.3 * s, symW = lastX + 1.18 * wI;
    out.a = Math.max(out.a, -top); out.d = Math.max(out.d, bot); out.w = symW;
    // The limits sit beside the sign like scripts and never touch its strokes: the upper one to the right of the top hook with its top
    // level with the top of the sign, the lower one to the right of the bottom hook (clear of the stem) with its bottom level with the sign's.
    const hiOn = showBounds(slot(n, 'hi')), loOn = showBounds(slot(n, 'lo'));
    const hiX = symW + 0.05 * s, loX = lastX + 0.46 * wI + 0.12 * s;
    if (hiOn) put(out, hi, hiX, top + hi.a);
    if (loOn) put(out, lo, loX, bot - lo.d);
    x = Math.max(symW, hiOn ? hiX + hi.w : 0, loOn ? loX + lo.w : 0) + 0.1 * s;
  }
  put(out, body, x, 0);
  x += body.w;
  if (n.s?.v) {
    const dd = textBox('d', ctx);
    const vb = layoutRow(slot(n, 'v'), sub1(ctx, i, 'v'));
    x += 0.15 * s;
    put(out, dd, x, 0); put(out, vb, x + dd.w, 0);
    x += dd.w + vb.w;
  }
  out.w = x;
  return out;
}

// ---- entry points ---------------------------------------------------------------------------------------------------------------
export interface Typeset { box: Box; missing: string[] }
/** Lays out an expression at `size` px. `edit` adds a visible empty slot to an empty top-level row and caret stops with paths. */
export function typeset(row: Row, size = 16, opts: { edit?: boolean } = {}): Typeset {
  const miss = new Set<string>();
  const edit = !!opts.edit;
  const box = layoutRow(row, { size, fd: 0, path: edit ? [] : null, edit, miss }, edit);
  return { box, missing: [...miss] };
}
/** Every character a layout hands to the Mono font (for verification: all must be `covered`). */
export function glyphChars(box: Box): string[] { const out: string[] = []; for (const it of box.items) if (it.k === 't') out.push(...Array.from(it.s)); return out; }
