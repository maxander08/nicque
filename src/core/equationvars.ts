// The variables of an Equation node. Like the Algebra Engine, the Equation does not have one fixed “x” pin: the variables are *detected* in the
// equation (a·x + b has a, x and b; a² + b² has a and b), each gets one setting pin of its own, `var.<name>`, labelled with the name, and the
// y(…) output is named after them: y(a,x,b). A pin takes a number or an NES object (a fraction, a root, an exact decimal …).
//
// Nothing here is a list of names: the names come from the structure of the equation, in order of appearance. x is a variable like the others
// (its value is where y(x) is evaluated; the graph still runs along x), and t is not one (it is the simulation time).
import type { Row } from '../nes/model';
import { fromPlain } from '../nes/convert';
import * as A from './algebra';
import { CONSTANT_NAMES, analyseRow, compileRow } from './equation';
import { DecError, toDec } from './decmath';
import * as D from './decmath';
import type { Dec } from './decimal';
import { isNesObject, isObjectRow } from './nesobject';

export const EQ_VAR_PREFIX = A.VAR_PREFIX;
export const eqVarKey = A.varKey;
export const isEqVarKey = A.isVarKey;
export const eqVarName = A.nameOfKey;
/** The most variables an equation exposes setting pins for. */
export const EQ_MAX_VARS = A.MAX_VARS;

const RESERVED = new Set<string>([...CONSTANT_NAMES, 't', 'π', 'τ']);

const labelOnly = (lhs: Row): boolean => {
  if (lhs.length === 2 && lhs[0]!.t === 'id' && lhs[1]!.t === 'group') return true;
  return lhs.length > 0 && lhs.every((n) => n.t === 'id' || n.t === 'num') && lhs.map((n) => n.v ?? '').join('').toLowerCase() === 'y';
};
/** The right-hand side of “y = …” or “f(x) = …” (that left side is only a label); any other row as it is. */
function body(row: Row): Row {
  const rel = row.findIndex((n) => n.t === 'op' && n.v === '=');
  return rel > 0 && labelOnly(row.slice(0, rel)) ? row.slice(rel + 1) : row;
}

/** The names of one row, in order of appearance, and whether it is a curve. Constants, functions and the time t are never variables. */
function rowNames(row: Row): { names: string[]; curve: boolean } {
  const b = body(row);
  if (!b.length || isObjectRow(b)) return { names: [], curve: false };
  const info = analyseRow(row);
  if (info.kind === 'display' || info.kind === 'object') return { names: [], curve: false };
  let ordered: string[];
  try { ordered = A.namesOfRow(b as A.NesRow).names.filter((n) => !RESERVED.has(n) && !n.startsWith('__')); } catch { ordered = []; }
  if (info.kind !== 'curve') return { names: ordered, curve: false }; // being typed: the names as far as they can be read
  const c = info.compiled;
  if (!c.ok) return { names: ordered, curve: true };
  const want = new Set([...c.free, ...(c.usesX ? ['x'] : [])]);
  const out = ordered.filter((n) => want.has(n));
  for (const n of want) if (!out.includes(n)) out.push(n);
  return { names: out, curve: true };
}

export interface EquationVars {
  /** Every variable that gets a setting pin, in order of appearance. */
  names: string[];
  /** The variables of the first curve: the ones y(…) is a function of. */
  first: string[];
}

/** The variables of a list of equations (the rows as the node holds them). `skip` leaves out the names the user made references to Variables nodes. */
export function equationVariables(rows: readonly Row[], skip: readonly string[] = []): EquationVars {
  const names: string[] = [];
  let first: string[] | undefined;
  for (const r of rows) {
    const { names: found, curve } = rowNames(r);
    const n = found.filter((v) => !skip.includes(v));
    if (first === undefined && (curve || n.length)) first = n;
    for (const v of n) if (!names.includes(v)) names.push(v);
  }
  return { names: names.slice(0, EQ_MAX_VARS), first: (first ?? []).slice(0, EQ_MAX_VARS) };
}

/** The name of the y(…) output: y(a,x,b), or just y when the equation has no variable. */
export const outputName = (first: readonly string[]): string => (first.length ? `y(${first.join(',')})` : 'y');

/** What arrives on a variable's setting pin, or is typed into its setting, as an exact number: a number, an exact decimal, text such as 3/4 or 2π,
 *  or an NES object (its expression is worked out). Throws a DecError that says what was not a number. */
export function variableValue(raw: unknown): Dec {
  const fromRow = (row: Row): Dec => {
    if (!row.length) throw new DecError('is empty.');
    if (isObjectRow(row)) throw new DecError('is a matrix, a vector or a bar: it has to be one number.');
    const c = compileRow(row, { vars: false });
    if (!c.ok) throw new DecError(`is not a number (${c.error})`);
    return c.exact({ x: D.ZERO, t: D.ZERO });
  };
  if (isNesObject(raw)) {
    const row = raw.nes?.[0] ?? fromPlain(raw.exprs?.[0] ?? '').row;
    return fromRow(row);
  }
  if (Array.isArray(raw)) throw new DecError('is a list: it has to be one number.');
  const d = toDec(raw);
  if (d) return d;
  if (typeof raw === 'string' && raw.trim()) return fromRow(fromPlain(raw.trim().slice(0, 2000)).row);
  throw new DecError('is not a number.');
}
