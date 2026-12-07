// Pure support for the Control Flow section (Variables, If / Else, While, For): reading operands, comparing them and counting rows.
// No engine and no UI in here, so every rule is easy to test in Node.
import { nesFromValue } from './varnes';
import { isDec, packDec, toPlain, type Dec } from './decimal';
import * as D from './decmath';
import { toDec } from './decmath';
import { readNumber } from './basedata';
import { toBool, toExactText } from './util';

/** A count setting (how many variables, branches, conditions). It has a lower limit and no upper one. */
export const countOf = (v: unknown, lo: number, def: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, n) : def;
};

/** The relations a condition can test, as [setting value, label]. */
export const RELATIONS: [string, string][] = [
  ['eq', '='], ['ne', '≠'], ['gt', '>'], ['lt', '<'], ['ge', '≥'], ['le', '≤'],
  ['contains', 'contains'], ['starts', 'starts with'], ['ends', 'ends with'],
  ['istrue', 'is true'], ['isfalse', 'is false'], ['isempty', 'is empty'],
];
const SYMBOL: Record<string, string> = { eq: '=', ne: '≠', gt: '>', lt: '<', ge: '≥', le: '≤' };
/** Relations that only look at the left value. */
export const UNARY = new Set(['istrue', 'isfalse', 'isempty']);

/** What a typed value means: true / false are booleans, anything else stays text (a number is read from text when it is compared). */
export function readOperand(text: string): unknown {
  const t = text.trim().toLowerCase();
  if (t === 'true') return true;
  if (t === 'false') return false;
  return text;
}

const isBlank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
const norm = (v: unknown): unknown => (typeof v === 'string' && /^\s*(true|false)\s*$/i.test(v) ? v.trim().toLowerCase() === 'true' : v);

/** A total order on two values: booleans first, then exact numbers, otherwise text. */
function order(a0: unknown, b0: unknown): number {
  const a = norm(a0), b = norm(b0);
  if (typeof a === 'boolean' || typeof b === 'boolean') return (toBool(a) ? 1 : 0) - (toBool(b) ? 1 : 0);
  const blank = (v: unknown) => typeof v === 'string' && v.trim() === '';
  const da = blank(a) ? null : toDec(a), db = blank(b) ? null : toDec(b);
  if (da && db) return D.cmp(da, db);
  const x = toExactText(a), y = toExactText(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
const same = (a: unknown, b: unknown) => order(a, b) === 0;

/** Does `a op b` hold? Numbers are compared digit for digit, true/false as booleans, everything else as text. */
export function testRelation(a: unknown, b: unknown, op: string): boolean {
  if (op === 'istrue') return !isBlank(a) && toBool(norm(a));
  if (op === 'isfalse') return !isBlank(a) && !toBool(norm(a));
  if (op === 'isempty') return isBlank(a) || (typeof a === 'string' && a.trim() === '');
  if (op === 'contains' || op === 'starts' || op === 'ends') {
    if (Array.isArray(a) && op === 'contains') return a.some((x) => same(x, b));
    const x = toExactText(a), y = toExactText(b);
    return op === 'contains' ? x.includes(y) : op === 'starts' ? x.startsWith(y) : x.endsWith(y);
  }
  // Nothing to compare on the left: only “not equal” can hold.
  if (a === undefined) return op === 'ne';
  const k = order(a, b);
  switch (op) {
    case 'eq': return k === 0;
    case 'ne': return k !== 0;
    case 'gt': return k > 0;
    case 'lt': return k < 0;
    case 'ge': return k >= 0;
    case 'le': return k <= 0;
    default: return false;
  }
}

/** A value as it reads on a face: numbers with every digit, text as it is, a long one cut short. */
export function shortText(v: unknown, max = 14): string {
  const t = v === undefined ? '—' : typeof v === 'string' ? v : toExactText(v);
  const one = t.replace(/\s+/g, ' ');
  return one.length > max ? one.slice(0, max - 1) + '…' : one;
}

/** The symbol or words for a relation, as it reads on a face. */
export const relationText = (op: string, tr: (s: string) => string = (s) => s): string => SYMBOL[op] ?? tr(RELATIONS.find(([v]) => v === op)?.[1] ?? op);

export const VAR_TYPES: [string, string][] = [['auto', 'Automatic'], ['number', 'Number'], ['text', 'Text'], ['boolean', 'True / false'], ['nes', 'Math (NES)']];

/** Turn what arrives (or what was typed) into the value a variable of this type holds. Undefined when it can't be read as that type. */
export function coerceVar(v: unknown, type: string): unknown {
  if (v === undefined) return undefined;
  switch (type) {
    case 'number': {
      if (typeof v === 'boolean') return v ? 1 : 0;
      const d = typeof v === 'string' && v.trim() === '' ? null : toDec(v);
      return d ? packDec(d) : undefined;
    }
    case 'text': return toExactText(v);
    // A math value keeps its structure (a fraction, a matrix, a vector, units): what arrives is read as the NES object it is or spells.
    case 'nes': return nesFromValue(v);
    case 'boolean': return toBool(norm(v));
    default: {
      // Automatic: typed text is read for what it looks like; a signal keeps the type it came with.
      if (typeof v !== 'string') return v;
      const n = norm(v);
      if (typeof n === 'boolean') return n;
      return readNumber(v.trim()) ?? v;
    }
  }
}

/** A number or exact decimal as plain text. */
export const plain = (v: unknown): string => (isDec(v) ? toPlain(v) : toExactText(v));

/** The i-th value of a For loop from `from` towards `to`, going up or down by the size of `step`. `more` is false once it has passed `to`. Null when the step is 0. */
export function forValue(from: Dec, to: Dec, step: Dec, i: number): { value: Dec; more: boolean } | null {
  if (D.cmp(step, D.ZERO) === 0) return null;
  const up = D.cmp(to, from) >= 0;
  const mag = D.abs(step);
  const value = up ? D.add(from, D.mul(mag, D.fromInt(i))) : D.sub(from, D.mul(mag, D.fromInt(i)));
  const inside = up ? D.cmp(value, to) <= 0 : D.cmp(value, to) >= 0;
  return { value, more: inside };
}
