// The Calculus Engine written out as on paper, one line per expression: d/dx (x³ − 3x) = 3x² − 3, ∫₀¹ x² dx = 1/3, lim x→0 sin(x)/x = 1 …
// Each line is a NES row, drawn on the module's face next to the graph. A line has two halves: what is being worked out (the expression
// with its operation) and what it gives (the result); the module's View setting shows both, or just one of them.
import { fromPlain } from '../nes/convert';
import { big, cst, deriv, fn, group, id, lim, num, op, type Row } from '../nes/model';
import type { CalcSpec } from './calculus';

export interface CalcSource { src: string; nes?: Row }
const fr = (s: string): Row => fromPlain(s).row;
const numRow = (v: number | null | undefined): Row => (v === null || v === undefined ? [id('DNE')] : Number.isFinite(v) ? fr(String(Number(v.toPrecision(7)))) : v > 0 ? [cst('∞')] : [op('−'), cst('∞')]);

/** The lines in three forms: each in full (expression = result), the expressions alone, and the results alone. */
/** `rel` is the relation each line is joined by (“=” or “≈”), so a face can draw the two halves in their own colours and still join them. */
export interface CalcShow { full: Row[]; lhs: Row[]; rhs: Row[]; rel: string[] }
const EMPTY: CalcShow = { full: [], lhs: [], rhs: [], rel: [] };

export function calcShowParts(spec: CalcSpec, mvOp: string, sources: CalcSource[], r: { values: (number | null)[]; value: number | null; exprs: string[] }): CalcShow {
  const used = sources.filter((s) => s.src.trim() !== '');
  const f = (s: CalcSource): Row => (s.nes && s.nes.length ? s.nes : fr(s.src.replace(/^\s*y\s*=\s*/i, '')));
  const out: CalcShow = { full: [], lhs: [], rhs: [], rel: [] };
  const put = (l: Row, rel: string, rhs: Row) => { out.full.push([...l, op(rel), ...rhs]); out.lhs.push(l); out.rhs.push(rhs); out.rel.push(rel); };
  try {
    if (spec.mode === 'multivar') {
      const args: Row = used.flatMap((s, i) => (i ? [op(','), ...f(s)] : f(s)));
      const rhs: Row = r.value !== null && r.value !== undefined ? numRow(r.value) : [group(r.exprs.filter(Boolean).flatMap((e, i) => (i ? [op(','), ...fr(e)] : fr(e))))];
      put([fn(mvOp), group(args)], '=', rhs);
      return out;
    }
    used.forEach((s, k) => {
      const e = r.exprs[k] ?? '', v = r.values[k];
      switch (spec.mode) {
        case 'derivative': {
          const order = Math.max(1, Math.round(spec.order));
          put([deriv('d', f(s), fr(spec.wrt.trim() || 'x'), order > 1 ? [num(String(order))] : [])], '=', e ? fr(e) : numRow(v));
          break;
        }
        case 'integral': put([big('int', f(s), fr(spec.lower), fr(spec.upper))], '=', numRow(v)); break;
        case 'limit': put([lim([id('x')], fr(spec.to), f(s))], '=', numRow(v)); break;
        case 'series':
          if (spec.kind === 'sum') put([big('sum', f(s), [id('n'), op('='), ...numRow(spec.start)], spec.infinite ? [cst('∞')] : numRow(spec.start + Math.max(1, spec.terms) - 1))], '=', numRow(v));
          else put(f(s), '≈', e ? fr(e) : numRow(v));
          break;
        default: put([id('y')], '=', f(s));
      }
    });
  } catch { return EMPTY; }
  return out;
}

export const calcShow = (spec: CalcSpec, mvOp: string, sources: CalcSource[], r: { values: (number | null)[]; value: number | null; exprs: string[] }): Row[] => calcShowParts(spec, mvOp, sources, r).full;
