// NES values for variables. A Variables module can hold a NES object (a fraction, a root, a matrix, a vector, a quantity with units, any
// expression NES can write) instead of a plain number or text. The value is kept as the same structured object that travels on every `nes`
// pin (see nesobject.ts), never as its text, so a matrix stays a matrix and a fraction stays a fraction all the way to the pins it feeds.
// This file is the one place that turns what a variable holds (typed text with its stored structure, a signal that arrived, a list) into
// that object, and that reads a NES value back as a number or a piece of text when it is used inside a setting by name.
import { fromPlain } from '../nes/convert';
import { decodeRows } from '../nes/store';
import { num as numNode, type Row } from '../nes/model';
import { fromList, gridOf, isNesObject, isObjectRow, matrixObject, nesObject, objectText, vectorObject } from './nesobject';
import { parseMatrix, parseVector } from './linalg';
import { exactOfRow } from './linearalgebra';
import { toExactText } from './util';
import type { EquationData } from './equation';

export { isNesObject };

/** A matrix or a vector written as text, [[1, 2], [3, 4]] or [1, 2, 3], as the object it is. Undefined for any other text. */
function objectFromText(text: string): EquationData | undefined {
  const t = text.trim();
  if (!/^\[[\s\S]*\]$/.test(t)) return undefined;
  if (/^\[\s*\[/.test(t)) { const m = parseMatrix(t); return m.ok && m.value.length ? matrixObject(m.value) : undefined; }
  const v = parseVector(t);
  return v.ok && v.value.length ? vectorObject(v.value) : undefined;
}

/** The NES object a variable of type NES holds, from the expressions typed into its editor (text, with the stored structure if there is one).
 *  Undefined when nothing was written. */
export function nesFromEditor(text: string, json?: unknown): EquationData | undefined {
  const rows = decodeRows(text, json).filter((r) => r.length > 0).slice(0, 1);
  if (!rows.length) return undefined;
  // text that spells a matrix or a vector (an older project, a pasted value) becomes that object; structure from the editor is kept as it is
  if (!isObjectRow(rows[0])) { const o = objectFromText(text); if (o) return o; }
  return nesObject(rows, objectText(rows));
}

/** What arrives on a variable's pin, as a NES object: an object stays as it is, a list of numbers becomes a matrix or a vector, and a number,
 *  a boolean or a text is read as the expression it spells. Undefined when it cannot be read (so the variable keeps its value). */
export function nesFromValue(v: unknown): EquationData | undefined {
  if (v === undefined || v === null) return undefined;
  if (isNesObject(v)) return v;
  if (Array.isArray(v)) return fromList(v);
  const text = (typeof v === 'string' ? v : toExactText(v)).trim();
  if (!text) return undefined;
  const o = objectFromText(text);
  if (o) return o;
  const row = fromPlain(text.slice(0, 2000)).row;
  return row.length ? nesObject([row], objectText([row])) : undefined;
}

/** A plain number as a NES object: how an empty or invalid NES variable starts. */
export const nesZero = (): EquationData => nesObject([[numNode('0')]], ['0']);

/** The expression a NES object shows on a face: its first expression. */
export function nesRowOf(v: unknown): Row | undefined {
  return isNesObject(v) && Array.isArray(v.nes) && v.nes.length ? v.nes[0] : undefined;
}

/** The plain text of a NES value (a matrix as [[1, 2], [3, 4]], a fraction as 3/4). */
export const nesPlain = (v: unknown): string => (isNesObject(v) ? (v.exprs ?? []).join('; ') : '');

/** A NES value used inside a setting by its name. A number it is exactly (3/4, 2·5, 12) is that number; a matrix or a vector is its text,
 *  [[1, 2], [3, 4]]; anything else is its text, in brackets when it is a sum or a difference so it keeps its meaning in the text around it. */
export function nesForSetting(v: EquationData): number | string {
  const row = nesRowOf(v);
  if (!row) return nesPlain(v);
  if (!gridOf(v)) {
    try {
      const q = exactOfRow(row);
      if (q) {
        const n = Number(q.n) / Number(q.d);
        if (Number.isFinite(n)) return q.d === 1n && !Number.isSafeInteger(n) ? q.n.toString() : n;
      }
    } catch { /* not a plain number: use its text */ }
  }
  const text = nesPlain(v);
  return !gridOf(v) && /.[+\-−]/.test(text) ? `(${text})` : text;
}
