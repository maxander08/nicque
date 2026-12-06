// How a setting stores NES expressions. A node keeps its legacy text setting (the plain form, what older saved projects hold) and a
// hidden companion setting with the versioned structure. The structure is trusted only while it still agrees with the text:
// if the text was changed some other way (a setting pin, an old project, a hand edit) the text is parsed again, so a saved
// workspace is never reinterpreted silently and an old one keeps its meaning.

import { fromPlain, toPlain } from './convert';
import { NES_VERSION, migrateUnits, type Row } from './model';

export interface Encoded { text: string; json: string }
export function encodeRows(rows: Row[]): Encoded {
  return { text: rows.map(toPlain).join('\n'), json: JSON.stringify({ nes: NES_VERSION, rows }) };
}

const cleanRows = (v: unknown): Row[] | null => {
  if (!Array.isArray(v)) return null;
  for (const r of v) if (!Array.isArray(r)) return null;
  return v as Row[];
};
/** The expressions held by (text, structure). Lines of text that are blank are kept as empty expressions. */
export function decodeRows(text: string, json?: unknown): Row[] {
  const lines = String(text ?? '').split('\n');
  if (typeof json === 'string' && json) {
    try {
      const d = JSON.parse(json) as { nes?: number; rows?: unknown };
      const rows = typeof d.nes === 'number' && d.nes >= 1 && d.nes <= NES_VERSION ? cleanRows(d.rows) : null;
      if (rows && rows.length === lines.length && rows.every((r, i) => toPlain(r) === lines[i])) return rows.map(migrateUnits);
    } catch { /* fall through to the text */ }
  }
  const rows = lines.map((l) => (l.trim() === '' ? [] : fromPlain(l.replace(/\/\/.*$/, '')).row));
  return rows.length ? rows : [[]];
}
/** Non-blank expressions only (what evaluators receive), with the text each one reads as. */
export function liveRows(text: string, json?: unknown): { rows: Row[]; plain: string[] } {
  const rows = decodeRows(text, json).filter((r) => r.length > 0);
  return { rows, plain: rows.map(toPlain) };
}
