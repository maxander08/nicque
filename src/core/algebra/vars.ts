// Variable analysis for the Algebra Engine: which symbolic variables an expression has, and which of them are the *unknowns* of the
// operation (solved for, differentiated by …) rather than inputs that need a value.
//
// Nothing here is a list of names. The variables come from the parsed NES structure (rowToExpr → freeSyms), so the constants (π, e, i),
// the functions (sin, max, exp …) and the operators are never variables, a name is always a whole identifier (x is not found in max, exp or
// x1), repeated names count once, and multi-character names (rate, x1, theta, x_1) are single variables. The order is the order in
// which the names first appear, which makes the generated setting pins deterministic.
import * as X from './expr';
import { rowToExpr, symbolName, type NesRow, type NesNode } from './nes';

/** The most variables an expression exposes setting pins for (every further one is reported, never silently dropped). */
export const MAX_VARS = 32;
/** The settings that hold a variable's value are named `var.<name>`; the name is the symbol the engine uses (alpha for α). */
export const VAR_PREFIX = 'var.';
export const varKey = (name: string): string => VAR_PREFIX + name;
export const isVarKey = (key: string): boolean => key.startsWith(VAR_PREFIX) && key.length > VAR_PREFIX.length;
export const nameOfKey = (key: string): string => key.slice(VAR_PREFIX.length);

const internal = (n: string) => n.startsWith('__');

/** When an expression cannot be parsed yet (it is being typed: “x + ”), the names are read from the structure alone, by the same rules the parser
 *  uses: constants and function names (a name of more than one letter followed by a bracket) are not variables. */
export function looseNames(rows: readonly NesRow[], funcs: readonly string[] = []): string[] {
  const out: string[] = [];
  const add = (n: string) => { if (n && !internal(n) && !funcs.includes(n) && !out.includes(n)) out.push(n); };
  const walk = (row: readonly NesNode[]) => {
    row.forEach((n, i) => {
      if (n.t === 'id') {
        const name = symbolName(n.v ?? '');
        const ref = !!n.a?.ref;
        const next = row[i + 1];
        const grouped = !!next && next.t === 'group' && (next.a?.o ?? '(') === '(';
        const constant = !ref && (name === 'i' || name === 'e' || name === 'π');
        const call = grouped && !ref && (name.length > 1 || funcs.includes(name));
        if (!constant && !call) add(name);
      } else if (n.t === 'sub') {
        const text = (r: readonly NesNode[] | undefined) => ((r ?? []).every((x) => x.t === 'num' || x.t === 'id') ? (r ?? []).map((x) => x.v ?? '').join('') : '');
        const b = text(n.s?.b), s = text(n.s?.i);
        if (b && s) add(`${b}_${s}`);
      } else if (n.s) Object.values(n.s).forEach(walk);
    });
  };
  rows.forEach((r) => walk(r));
  return out;
}

/** The variables of one expression, in order of appearance. `exact` is false when the expression could not be parsed and the loose reading was used. */
export function namesOfRow(row: NesRow, funcs: readonly string[] = []): { names: string[]; exact: boolean } {
  try {
    const e = rowToExpr(row, { funcs: [...funcs] });
    return { names: [...X.freeSyms(e)].filter((n) => !internal(n) && !funcs.includes(n)), exact: true };
  } catch {
    return { names: looseNames([row], funcs), exact: false };
  }
}

/** What an operation needs to know about its own settings to tell its unknowns from its inputs. */
export interface UnknownSpec { needsVar: boolean; needsVars: boolean; ode: boolean; explicit: readonly string[]; dep: string }

/**
 * The names an operation works *on*: they are never given a value from outside, because the operation is about them.
 *   • Solve, Zeros, Factor … (one Variable): the variable of the setting; when it is empty x, or the only variable there is, in each expression.
 *   • A system (Unknowns): the unknowns of the setting; when it is empty every variable of the system.
 *   • A differential equation: its variable (x unless set); the unknown function is a function, not a variable.
 * `perRow` is the list of names of each expression (and of the second expression), in the same order as it is written.
 */
export function unknownsOf(spec: UnknownSpec, perRow: readonly (readonly string[])[]): Set<string> {
  const out = new Set<string>();
  if (spec.ode) { out.add(spec.dep); out.add(spec.explicit[0] ?? 'x'); return out; }
  if (spec.needsVars) {
    if (spec.explicit.length) spec.explicit.forEach((n) => out.add(n));
    else perRow.forEach((r) => r.forEach((n) => out.add(n)));
    return out;
  }
  if (spec.needsVar) {
    if (spec.explicit[0]) { out.add(spec.explicit[0]); return out; }
    for (const r of perRow) { if (r.includes('x')) out.add('x'); else if (r.length === 1) out.add(r[0]!); }
  }
  return out;
}

/** Everything a variable analysis found: the variables that need a value (in order, at most MAX_VARS), the unknowns, and whether the reading was exact. */
export interface VariableAnalysis { inputs: string[]; unknowns: string[]; all: string[]; exact: boolean; truncated: boolean }

export function analyse(rows: readonly NesRow[], spec: UnknownSpec, funcs: readonly string[] = []): VariableAnalysis {
  const per = rows.map((r) => namesOfRow(r, funcs));
  const unknowns = unknownsOf(spec, per.map((x) => x.names));
  const all: string[] = [];
  for (const x of per) for (const n of x.names) if (!all.includes(n)) all.push(n);
  const inputs = all.filter((n) => !unknowns.has(n));
  return { inputs: inputs.slice(0, MAX_VARS), unknowns: [...unknowns], all, exact: per.every((x) => x.exact), truncated: inputs.length > MAX_VARS };
}
