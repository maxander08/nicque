// The Time editor: an NES expression for a span of time (2 h 40 min, 1h30m, 1:30:00) in which every unit is a symbol of its own class (`unit`).
// Typing letters is allowed: a run of letters that spells a unit of time (h, hr, min, s, ms, d, wk, yr, µs …) becomes one unit symbol as soon
// as it is complete, and goes back to letters while it is still half-typed (the m and i of min). The caret stays where the typist left it.
import { isTimeUnitWord } from '../core/duration';
import { unit, type Node, type Row } from './model';
import type { EState } from './editor';

/** A unit symbol made by typing (so it may be taken apart again), as opposed to one inserted by a key of the keyboard (which stays whole). */
const TYPED = { typed: 1 } as const;
const isLetter = (n: Node): boolean => n.t === 'id' && !!n.v && /^[\p{L}µ]$/u.test(n.v);
const isTyped = (n: Node): boolean => n.t === 'unit' && !!n.a?.typed;
const part = (n: Node): boolean => isLetter(n) || isTyped(n);

/** The row with every complete run of typed letters gathered into a unit, and the new place of each caret position (index `i` of the old row → `map[i]`). */
export function gatherUnits(row: Row): { row: Row; map: number[] } {
  const out: Row = [];
  const map: number[] = new Array(row.length + 1).fill(0);
  let i = 0;
  while (i < row.length) {
    if (!part(row[i])) { out.push(row[i]); i++; map[i] = out.length; continue; }
    let j = i;
    while (j < row.length && part(row[j])) j++;
    const text = row.slice(i, j).map((n) => n.v ?? '').join('');
    if (isTimeUnitWord(text)) {
      out.push(j === i + 1 && isTyped(row[i]) && row[i].v === text ? row[i] : { ...unit(text), a: { ...TYPED } });
      for (let k = i + 1; k <= j; k++) map[k] = out.length;
    } else {
      for (let k = i; k < j; k++) {
        const n = row[k];
        if (n.t === 'unit') for (const ch of Array.from(n.v ?? '')) out.push({ t: 'id', v: ch }); else out.push(n);
        map[k + 1] = out.length;
      }
    }
    i = j;
  }
  return { row: out, map };
}

/** The tidy-up of the Time editor: units are gathered at the top level of the expression, and the caret keeps its place. */
export function normalizeTime(st: EState): EState {
  const { row, map } = gatherUnits(st.root);
  const same = row.length === st.root.length && row.every((n, k) => n === st.root[k]);
  if (same) return st;
  if (st.caret.path.length) return { ...st, root: row };
  const at = (k: number) => map[Math.max(0, Math.min(st.root.length, k))];
  return { root: row, caret: { path: [], index: at(st.caret.index) }, anchor: st.anchor === null ? null : at(st.anchor) };
}

/** What the Time editor reads out of a row: the text a person would say (2h 40min). Units, letters, digits and the separators of a clock all count. */
export function spokenOf(row: Row): string {
  let s = '';
  for (const n of row) {
    if (n.t === 'num' || n.t === 'unit' || n.t === 'id') s += n.v ?? '';
    else if (n.t === 'op') s += n.v === '−' ? '-' : n.v === '×' || n.v === '·' ? '*' : n.v ?? '';
    else if (n.t === 'const') s += n.v ?? '';
    else return '';
    s += n.t === 'unit' ? ' ' : '';
  }
  return s.trim();
}
