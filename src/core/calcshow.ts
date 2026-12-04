// The Calculus Engine written out as on paper, one line per expression: d/dx (x³ − 3x) = 3x² − 3, ∫₀¹ x² dx = 1/3, lim x→0 sin(x)/x = 1 …
// Each line is a NES row, drawn on the module's face next to the graph.
import { fromPlain } from '../nes/convert';
import { big, cst, deriv, fn, group, id, lim, num, op, type Row } from '../nes/model';
import type { CalcSpec } from './calculus';

export interface CalcSource { src: string; nes?: Row }
const fr = (s: string): Row => fromPlain(s).row;
const numRow = (v: number | null | undefined): Row => (v === null || v === undefined ? [id('DNE')] : Number.isFinite(v) ? fr(String(Number(v.toPrecision(7)))) : v > 0 ? [cst('∞')] : [op('−'), cst('∞')]);

export function calcShow(spec: CalcSpec, mvOp: string, sources: CalcSource[], r: { values: (number | null)[]; value: number | null; exprs: string[] }): Row[] {
  const used = sources.filter((s) => s.src.trim() !== '');
  const f = (s: CalcSource): Row => (s.nes && s.nes.length ? s.nes : fr(s.src.replace(/^\s*y\s*=\s*/i, '')));
  const out: Row[] = [];
  try {
    if (spec.mode === 'multivar') {
      const args: Row = used.flatMap((s, i) => (i ? [op(','), ...f(s)] : f(s)));
      const rhs: Row = r.value !== null && r.value !== undefined ? numRow(r.value) : [group(r.exprs.filter(Boolean).flatMap((e, i) => (i ? [op(','), ...fr(e)] : fr(e))))];
      return [[fn(mvOp), group(args), op('='), ...rhs]];
    }
    used.forEach((s, k) => {
      const e = r.exprs[k] ?? '', v = r.values[k];
      switch (spec.mode) {
        case 'derivative': {
          const order = Math.max(1, Math.round(spec.order));
          out.push([deriv('d', f(s), fr(spec.wrt.trim() || 'x'), order > 1 ? [num(String(order))] : []), op('='), ...(e ? fr(e) : numRow(v))]);
          break;
        }
        case 'integral': out.push([big('int', f(s), fr(spec.lower), fr(spec.upper)), op('='), ...numRow(v)]); break;
        case 'limit': out.push([lim([id('x')], fr(spec.to), f(s)), op('='), ...numRow(v)]); break;
        case 'series':
          if (spec.kind === 'sum') out.push([big('sum', f(s), [id('n'), op('='), ...numRow(spec.start)], spec.infinite ? [cst('∞')] : numRow(spec.start + Math.max(1, spec.terms) - 1)), op('='), ...numRow(v)]);
          else out.push([...f(s), op('≈'), ...(e ? fr(e) : numRow(v))]);
          break;
        default: out.push([id('y'), op('='), ...f(s)]);
      }
    });
  } catch { return []; }
  return out;
}
