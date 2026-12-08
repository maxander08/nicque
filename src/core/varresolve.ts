// Shared variable resolution for modules that read NES structure directly (the Linear Algebra Engine's matrix entries).
//
// The same policy as everywhere (core/globals.ts, algebra/resolve.ts):
//   • only a name the user accepted as a variable reference (a NES `id` node marked `a.ref`) is looked up: a name that merely matches is a symbol;
//   • a name that is an unknown of the operation (`keep`) is never replaced;
//   • a value is put in as the exact object it is (3/4 stays a fraction, 0.1 stays 1/10), never through a double;
//   • a value that does not fit where it goes (a matrix inside one entry of a matrix) is not forced in: the reference is left as it is and reported.
import { fromPlain } from '../nes/convert';
import { group, type Node, type Row } from '../nes/model';
import { isNesObject } from './nesobject';
import { isObjectRow } from './nesobject';
import { nesRowOf } from './varnes';
import { toExactText } from './util';

export type Lookup = (name: string) => { found: boolean; value: unknown };

export interface Substituted {
  row: Row;
  /** Every reference the row holds (found or not), so the module can follow the variable. */
  refs: string[];
  /** The ones that were replaced. */
  used: string[];
  /** The ones that have no value yet, or a value that cannot stand in an entry. */
  skipped: string[];
}

/** The NES row a variable's value stands for in an entry, or undefined when it cannot stand for one (a matrix, a vector). */
function valueRow(v: unknown): Row | undefined {
  if (isNesObject(v)) {
    const r = nesRowOf(v);
    return r && r.length && !isObjectRow(r) ? r : undefined;
  }
  if (typeof v === 'boolean' || v === undefined || v === null) return undefined;
  if (Array.isArray(v)) return undefined;
  const t = toExactText(v);
  if (!t.trim()) return undefined;
  const row = fromPlain(t).row;
  return row.length && !isObjectRow(row) ? row : undefined;
}

export function substituteRefs(row: Row, lookup: Lookup, keep: ReadonlySet<string> = new Set()): Substituted {
  const refs: string[] = [], used: string[] = [], skipped: string[] = [];
  const add = (l: string[], n: string) => { if (!l.includes(n)) l.push(n); };
  const walk = (r: Row): Row => r.map((n): Node | Node[] => {
    if (n.t === 'id' && n.a?.ref && n.v) {
      add(refs, n.v);
      if (keep.has(n.v)) return n;
      const got = lookup(n.v);
      const vr = got.found ? valueRow(got.value) : undefined;
      if (!vr) { add(skipped, n.v); return n; }
      add(used, n.v);
      // a plain number or name goes in as it is; anything longer is bracketed so it keeps its meaning among the other parts of the entry
      return vr.length === 1 && (vr[0]!.t === 'num' || vr[0]!.t === 'id' || vr[0]!.t === 'const') ? vr[0]! : group(vr);
    }
    if (!n.s) return n;
    const s: Record<string, Row> = {};
    for (const [k, child] of Object.entries(n.s)) s[k] = walk(child);
    return { ...n, s };
  }) as Row;
  const out = walk(row);
  return { row: out, refs, used, skipped };
}
