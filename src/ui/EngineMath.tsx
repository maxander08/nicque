// The one place that decides how large, and where, the mathematics of an Engine face is set. Both Engines (Calculus and Linear Algebra)
// use it, so the same equation is the same size and sits in the same place on either face:
//
//   ENGINE_GEOM       the face geometry the sizing needs (the node's chrome, the stepper row, the button gutter, the divider gaps)
//   ENGINE_EQ_SIZES   the single type-size ladder, largest first; every Engine picks the largest rung at which its equation fits
//   engineExprBox()   the room the expression pane has, from the node's size
//   EngineLines       the Calculus expression lines, set at one shared size (the largest rung at which they all fit) and centred in the pane
//
// Everything is typeset by NES (typeset() / NesView): the same Mono font, the same geometry. Nothing here scales an SVG to make it fit.
import { memo, useMemo } from 'react';
import { NesPair, NesView } from '../nes/NesUI';
import { typeset } from '../nes/typeset';
import { op, type Row } from '../nes/model';
import { EQUATION_SIZE } from '../nes/sizes';

/** Face geometry shared with nes.css “Engine faces”: chrome around the content region, stepper row, the button gutter (kept on BOTH sides of
 *  the expression pane, so what is centred in the pane is centred on the face), the gaps around the divider and the graph's share. */
export const ENGINE_GEOM = { CHROME_W: 27, CHROME_H: 47, GUTTER: 28, CTL_ROW: 24, GAP: 8, RULE: 1, GRAPH_SHARE: 0.52, AIR: 4 } as const;

/** The type sizes an Engine expression is tried at, largest first: the one ladder of both Engines. Its top rung is the Equation node's own size (nes/sizes.ts), so an expression is never set larger than in an Equation node; it only steps down when the pane is too small. */
export const ENGINE_EQ_SIZES: number[] = [EQUATION_SIZE, 12, 11, 10];
/** The smallest size an expression is ever shrunk to (in half-point steps below the ladder), before it is clipped. */
export const ENGINE_EQ_MIN = 6;
/** The smallest size at which all the lines of a stack are still set together; below it, fewer lines are shown instead of smaller ones. */
export const ENGINE_EQ_FLOOR = 8;
/** The smallest size at which a stack of several lines is still preferred to fewer, larger lines. */
export const ENGINE_LINES_MIN = 12;
/** Space between two stacked expression lines. */
export const ENGINE_LINE_GAP = 6;

/** The ladder continued below its last rung in half-point steps down to ENGINE_EQ_MIN. */
export function engineLadder(sizes: number[] = ENGINE_EQ_SIZES): number[] {
  const last = sizes[sizes.length - 1];
  return [...sizes, ...Array.from({ length: Math.max(0, Math.floor((last - ENGINE_EQ_MIN) * 2)) }, (_, k) => last - 0.5 * (k + 1))];
}

/** The room the expression pane has for its content, from the node's outer size.
 *  `graph` is true when a graph pane sits above it (it then takes its share, and the divider with its gaps comes out of the height). */
export function engineExprBox(width: number, height: number | undefined, o: { ro: boolean; graph: boolean }): { availW: number; availH: number | undefined } {
  const { CHROME_W, CHROME_H, GUTTER, CTL_ROW, GAP, RULE, GRAPH_SHARE, AIR } = ENGINE_GEOM;
  const availW = width - CHROME_W - 2 * GUTTER;
  const free = height === undefined ? undefined : height - CHROME_H - (o.ro ? 0 : CTL_ROW);
  const availH = free === undefined ? undefined : Math.max(40, o.graph ? free - Math.round(free * GRAPH_SHARE) - 2 * GAP - RULE : free - AIR);
  return { availW, availH };
}

/** The size at which `rows` (one per line) fit `availW` × `availH`, and how many of them are shown. All the lines share one size, and the
 *  order of preference is: every line at the largest rung ≥ ENGINE_LINES_MIN; every line at a smaller rung, down to ENGINE_EQ_FLOOR; as many
 *  lines as fit at ENGINE_LINES_MIN (the rest is counted as “+n”); the first line alone at the largest size that fits it, down to ENGINE_EQ_MIN. */
export function fitLines(rows: Row[], availW: number, availH: number | undefined): { size: number; shown: number } {
  const n = rows.length;
  if (!n) return { size: ENGINE_EQ_SIZES[0], shown: 0 };
  const dims = (size: number) => rows.map((r) => { const b = typeset(r, size).box, pad = Math.max(2, size * 0.12); return { w: b.w + 2 * pad, h: b.a + b.d + 2 * pad }; });
  /** How many of the leading lines fit the width and the height at this size. */
  const room = (d: { w: number; h: number }[]) => {
    let used = 0, k = 0;
    for (const x of d) { const next = used + (k ? ENGINE_LINE_GAP : 0) + x.h; if (x.w > availW || (availH !== undefined && next > availH)) break; used = next; k++; }
    return k;
  };
  const ladder = engineLadder();
  for (const s of ladder) { if (s < ENGINE_EQ_FLOOR) break; if (room(dims(s)) === n) return { size: s, shown: n }; }
  for (const s of ladder) { if (s < ENGINE_LINES_MIN) break; const k = room(dims(s)); if (k >= 1) return { size: s, shown: k }; }
  for (const s of ladder) { if (room(dims(s).slice(0, 1)) === 1) return { size: s, shown: 1 }; }
  return { size: ladder[ladder.length - 1], shown: 1 };
}

/** The expression lines of the Calculus Engine, one NES view per line, all at the shared fitted size, each centred in the pane.
 *  `rows` are the lines as shown. With `parts` (the operation, the result and the relation joining them) each line is drawn as one equation whose result
 *  half has the Engines' result colour (as on the Linear Algebra face); with `tone="result"` the lines are results alone, drawn in that colour too. */
export const EngineLines = memo(function EngineLines({ rows, availW, availH, cap, parts, tone }: { rows: Row[]; availW: number; availH: number | undefined; cap: number; parts?: { lhs: Row[]; rhs: Row[]; rel: string[] }; tone?: 'result' }) {
  const lines = useMemo(() => rows.slice(0, cap), [rows, cap]);
  const fit = useMemo(() => fitLines(lines, availW, availH), [lines, availW, availH]);
  const hidden = rows.length - fit.shown;
  const pair = (i: number) => (parts && parts.lhs[i] && parts.rhs[i] ? { lhs: parts.lhs[i], rhs: [op(parts.rel[i] ?? '='), ...parts.rhs[i]] as Row } : null);
  return (
    <>
      {lines.slice(0, fit.shown).map((r, i) => {
        const p = pair(i);
        return (
          <div className={`calc-line${tone === 'result' ? ' res' : ''}`} key={i}>
            {p ? <NesPair lhs={p.lhs} rhs={p.rhs} size={fit.size} lhsClass="calc-lhs" rhsClass="calc-rhs eng-res" /> : <NesView row={r} size={fit.size} />}
          </div>
        );
      })}
      {hidden > 0 && <div className="calc-more">+{hidden}</div>}
    </>
  );
});
