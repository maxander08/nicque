// NES structured editor: pure state transitions over the expression tree, plus a small controller with undo / redo.
// The caret lives in a row of the tree (a path of slots) at an index; a selection is a range inside that row.
// Nothing here knows about the DOM or about fonts, so it is fully testable in Node.

import {
  CONSTRUCTS, FUNCTION_LIST, GREEK_NAMES, big, cases, cst, deriv, frac, fn, group, id, isAtom, isBlank, isBoldNode, lim, matrix, num, op, over, pow, root, setBold, slotsOf, sub, unit,
  type BigKind, type Node, type Row,
  refId,
} from './model';
import type { PathStep } from './typeset';

export interface Caret { path: PathStep[]; index: number }
export interface EState { root: Row; caret: Caret; anchor: number | null }

export const initialState = (root: Row = []): EState => ({ root, caret: { path: [], index: root.length }, anchor: null });

// ---- tree access ----------------------------------------------------------------------------------------------------------------
export function rowAt(root: Row, path: PathStep[]): Row {
  let row = root;
  for (const st of path) { const n = row[st.i]; const next = n?.s?.[st.slot]; if (!next) return []; row = next; }
  return row;
}
function setRowAt(root: Row, path: PathStep[], next: Row, depth = 0): Row {
  if (depth === path.length) return next;
  const st = path[depth];
  const n = root[st.i];
  if (!n || !n.s || !n.s[st.slot]) return root;
  const child = setRowAt(n.s[st.slot], path, next, depth + 1);
  const copy = root.slice();
  copy[st.i] = { ...n, s: { ...n.s, [st.slot]: child } };
  return copy;
}
const nodeAt = (root: Row, path: PathStep[]): Node | undefined => { const parent = rowAt(root, path.slice(0, -1)); return parent[path[path.length - 1]?.i]; };
const sel = (st: EState): [number, number] | null => (st.anchor !== null && st.anchor !== st.caret.index ? [Math.min(st.anchor, st.caret.index), Math.max(st.anchor, st.caret.index)] : null);
const withRow = (st: EState, row: Row, index: number): EState => ({ root: setRowAt(st.root, st.caret.path, row), caret: { path: st.caret.path, index }, anchor: null });

// ---- insertion ------------------------------------------------------------------------------------------------------------------
/** Slot the cursor enters first, and the slot a selection is wrapped into. */
const WRAP: Record<string, string> = { big: 'x', lim: 'x', deriv: 'f', root: 'x', over: 'x', group: 'x', frac: 'n', pow: 'b', sub: 'b' };

function removeSelection(st: EState): EState {
  const r = sel(st);
  if (!r) return { ...st, anchor: null };
  const row = rowAt(st.root, st.caret.path);
  return withRow(st, [...row.slice(0, r[0]), ...row.slice(r[1])], r[0]);
}

/** Inserts a node at the caret. A selection is moved into the node (into its first slot). The caret then enters the first empty slot. */
export function insertNode(st0: EState, node: Node): EState {
  const r = sel(st0);
  const row = rowAt(st0.root, st0.caret.path);
  let node2 = node;
  let st = st0, at = st0.caret.index;
  let slotName = slotsOf(node)[0];
  if (r) {
    const taken = row.slice(r[0], r[1]);
    const into = WRAP[node.t];
    if (node.s && into && into in node.s) {
      node2 = { ...node, s: { ...node.s, [into]: taken } };
      const order = slotsOf(node2);
      slotName = order[order.indexOf(into) + 1];
    }
    st = removeSelection(st0); at = r[0];
  }
  const cur = rowAt(st.root, st.caret.path);
  const next = [...cur.slice(0, at), node2, ...cur.slice(at)];
  const root = setRowAt(st.root, st.caret.path, next);
  if (!slotName || isAtom(node2)) return { root, caret: { path: st.caret.path, index: at + 1 }, anchor: null };
  return { root, caret: { path: [...st.caret.path, { i: at, slot: slotName }], index: 0 }, anchor: null };
}

const isUnitBreak = (n: Node) => n.t === 'op' && n.v !== '!';
/** The preceding "unit": for a function call the name and its argument group together, otherwise the single atom before the caret. */
function unitStart(row: Row, idx: number): number {
  if (idx <= 0) return idx;
  const last = row[idx - 1];
  if (isUnitBreak(last)) return idx;
  if (last.t === 'group' && idx >= 2 && row[idx - 2].t === 'fn') return idx - 2;
  if (last.t === 'op' && last.v === '!' && idx >= 2) return idx - 2;
  return idx - 1;
}
/** The numerator for a typed “/”: everything back to the previous operator. */
function termStart(row: Row, idx: number): number { let j = idx; while (j > 0 && !isUnitBreak(row[j - 1])) j--; return j; }

export function insertScript(st0: EState, kind: 'pow' | 'sub'): EState {
  const st = removeSelection(st0);
  const row = rowAt(st.root, st.caret.path);
  const idx = st.caret.index;
  const start = unitStart(row, idx);
  const base = row.slice(start, idx);
  const node = kind === 'pow' ? pow(base, []) : sub(base, []);
  const root = setRowAt(st.root, st.caret.path, [...row.slice(0, start), node, ...row.slice(idx)]);
  return { root, caret: { path: [...st.caret.path, { i: start, slot: base.length ? (kind === 'pow' ? 'e' : 'i') : 'b' }], index: 0 }, anchor: null };
}
export function insertFraction(st0: EState): EState {
  if (sel(st0)) return insertNode(st0, frac([], []));
  const row = rowAt(st0.root, st0.caret.path);
  const idx = st0.caret.index;
  const start = termStart(row, idx);
  let top = row.slice(start, idx);
  if (top.length === 1 && top[0].t === 'group' && top[0].a?.o === '(') top = top[0].s!.x;
  const root = setRowAt(st0.root, st0.caret.path, [...row.slice(0, start), frac(top, []), ...row.slice(idx)]);
  return { root, caret: { path: [...st0.caret.path, { i: start, slot: top.length ? 'd' : 'n' }], index: 0 }, anchor: null };
}

// ---- variable references ---------------------------------------------------------------------------------------------------------
/** The name being typed just before the caret: the letters (and digits after the first letter) of ordinary identifiers, nothing else. It must end at the
 *  caret: when a letter or a digit follows, the caret is inside a longer name and there is nothing to complete. */
export function wordBeforeCaret(st: EState): { start: number; end: number; word: string } | null {
  if (st.anchor !== null) return null;
  const row = rowAt(st.root, st.caret.path), end = st.caret.index;
  const isLetter = (n: Node | undefined) => !!n && n.t === 'id' && !n.a?.ref && !n.a?.u && Array.from(n.v ?? '').length === 1 && /[\p{L}_]/u.test(n.v ?? '');
  const isDigits = (n: Node | undefined) => !!n && n.t === 'num' && /^\d+$/.test(n.v ?? '');
  if (isLetter(row[end]) || isDigits(row[end])) return null;
  let start = end;
  while (start > 0 && (isLetter(row[start - 1]) || isDigits(row[start - 1]))) start--;
  while (start < end && !isLetter(row[start])) start++; // a name does not start with a digit: 2x is 2 times x
  if (start >= end) return null;
  return { start, end, word: row.slice(start, end).map((n) => n.v).join('') };
}

/** Use the variable: the typed letters become one reference node (the name of the variable), with the caret after it. */
export function referenceVariable(st: EState, start: number, end: number, name: string): EState {
  const row = rowAt(st.root, st.caret.path);
  return withRow(st, [...row.slice(0, start), refId(name), ...row.slice(end)], start + 1);
}

const KNOWN_WORDS = ['arcsin', 'arccos', 'arctan', ...FUNCTION_LIST, 'sqrt', 'abs', 'pi', 'tau'].sort((a, b) => b.length - a.length);
const canonFn = (w: string) => ({ arcsin: 'asin', arccos: 'acos', arctan: 'atan' } as Record<string, string>)[w] ?? w;
function autoConvert(st: EState): EState {
  const row = rowAt(st.root, st.caret.path), idx = st.caret.index;
  let tail = '';
  for (let j = idx - 1; j >= 0 && row[j].t === 'id' && (row[j].v ?? '').length === 1 && tail.length < 8; j--) tail = row[j].v + tail;
  const word = KNOWN_WORDS.find((w) => tail.endsWith(w));
  if (!word) return st;
  const start = idx - word.length;
  const before = row.slice(0, start), after = row.slice(idx);
  if (word === 'pi' || word === 'tau') return withRow(st, [...before, cst(word === 'pi' ? 'π' : 'τ'), ...after], start + 1);
  const node = word === 'sqrt' ? root([]) : word === 'abs' ? group([], '|', '|') : null;
  if (node) return { root: setRowAt(st.root, st.caret.path, [...before, node, ...after]), caret: { path: [...st.caret.path, { i: start, slot: 'x' }], index: 0 }, anchor: null };
  const g = group([]);
  return { root: setRowAt(st.root, st.caret.path, [...before, fn(canonFn(word)), g, ...after]), caret: { path: [...st.caret.path, { i: start + 1, slot: 'x' }], index: 0 }, anchor: null };
}

const REL_COMBINE: Record<string, Record<string, string>> = { '<': { '=': '≤' }, '>': { '=': '≥' }, '!': { '=': '≠' } };
/** Typing a character: digits join the number before the caret, letters are variables (and complete function names become functions). */
export function typeChar(st0: EState, ch: string): EState {
  // “sin(” — the argument group was already made when “sin” completed, so the typed “(” opens nothing new
  if (ch === '(' && st0.caret.path.length && rowAt(st0.root, st0.caret.path).length === 0) {
    const owner = nodeAt(st0.root, st0.caret.path), parent = rowAt(st0.root, st0.caret.path.slice(0, -1)), at = st0.caret.path[st0.caret.path.length - 1].i;
    if (owner && ((owner.t === 'group' && (parent[at - 1]?.t === 'fn' || owner.a?.o === '|')) || (owner.t === 'root' && st0.caret.path[st0.caret.path.length - 1].slot === 'x'))) return { ...st0, anchor: null };
  }
  if (ch === '(' || ch === '[' || ch === '|') return insertNode(st0, group([], ch, ch === '(' ? ')' : ch === '[' ? ']' : '|'));
  if (ch === '{') return insertNode(st0, group([], '{', '}'));
  if (ch === ')' || ch === ']' || ch === '}') return exitGroup(st0);
  if (ch === '/') return insertFraction(st0);
  if (ch === '^') return insertScript(st0, 'pow');
  if (ch === '_') return insertScript(st0, 'sub');
  const st = removeSelection(st0);
  const row = rowAt(st.root, st.caret.path), idx = st.caret.index;
  const prev = row[idx - 1];
  const put = (n: Node): EState => withRow(st, [...row.slice(0, idx), n, ...row.slice(idx)], idx + 1);
  if (/[0-9]/.test(ch) || (ch === '.' && !(prev?.t === 'num' && prev.v!.includes('.')))) {
    if (prev?.t === 'num') return withRow(st, [...row.slice(0, idx - 1), { ...prev, v: prev.v + ch }, ...row.slice(idx)], idx);
    return put(num(ch === '.' ? '0.' : ch));
  }
  if (ch === '=' || ch === '≤') {
    const comb = prev?.t === 'op' ? REL_COMBINE[prev.v ?? '']?.[ch] : undefined;
    if (comb) return withRow(st, [...row.slice(0, idx - 1), op(comb), ...row.slice(idx)], idx);
  }
  if (/\p{L}/u.test(ch)) return autoConvert(put(id(ch)));
  const map: Record<string, string> = { '-': '−', '*': '×' };
  if ('+-*,=<>!%;:±×÷·−'.includes(ch)) return put(op(map[ch] ?? ch));
  return put(id(ch));
}

function exitGroup(st0: EState): EState {
  const st = removeSelection(st0);
  for (let k = st.caret.path.length; k > 0; k--) {
    const path = st.caret.path.slice(0, k);
    const n = nodeAt(st.root, path);
    if (n?.t === 'group') return { root: st.root, caret: { path: path.slice(0, -1), index: path[k - 1].i + 1 }, anchor: null };
  }
  return st;
}

export const insertFunction = (st: EState, name: string): EState => {
  const s = removeSelection(st);
  const row = rowAt(s.root, s.caret.path), idx = s.caret.index;
  const start = idx;
  return { root: setRowAt(s.root, s.caret.path, [...row.slice(0, start), fn(name), group([]), ...row.slice(idx)]), caret: { path: [...s.caret.path, { i: start + 1, slot: 'x' }], index: 0 }, anchor: null };
};
/** A letter typed where only a unit can follow a number (the Time editor): it is kept as a plain letter, never turned into a function (m·i·n is not min(…)) or a constant. */
export function typeLetter(st: EState, ch: string): EState {
  const s = removeSelection(st);
  const row = rowAt(s.root, s.caret.path), idx = s.caret.index;
  return withRow(s, [...row.slice(0, idx), id(ch), ...row.slice(idx)], idx + 1);
}
export const insertAtom = (st: EState, n: Node): EState => { const s = removeSelection(st); const row = rowAt(s.root, s.caret.path); return withRow(s, [...row.slice(0, s.caret.index), n, ...row.slice(s.caret.index)], s.caret.index + 1); };

// ---- movement -------------------------------------------------------------------------------------------------------------------
type Dir = 'left' | 'right' | 'up' | 'down' | 'home' | 'end';
export function move(st: EState, dir: Dir, extend = false): EState {
  const { path, index } = st.caret;
  const row = rowAt(st.root, path);
  if (extend) {
    const anchor = st.anchor ?? index;
    const i = dir === 'left' ? Math.max(0, index - 1) : dir === 'right' ? Math.min(row.length, index + 1) : dir === 'home' ? 0 : dir === 'end' ? row.length : index;
    return { ...st, caret: { path, index: i }, anchor };
  }
  const range = sel(st);
  if (range && (dir === 'left' || dir === 'right')) return { ...st, caret: { path, index: dir === 'left' ? range[0] : range[1] }, anchor: null };
  const base = { ...st, anchor: null };
  if (dir === 'home') return { ...base, caret: { path, index: 0 } };
  if (dir === 'end') return { ...base, caret: { path, index: row.length } };
  if (dir === 'left') {
    if (index > 0) {
      const n = row[index - 1], sl = slotsOf(n);
      if (sl.length) { const last = sl[sl.length - 1]; return { ...base, caret: { path: [...path, { i: index - 1, slot: last }], index: n.s![last].length } }; }
      return { ...base, caret: { path, index: index - 1 } };
    }
    if (!path.length) return base;
    const step = path[path.length - 1], parent = path.slice(0, -1);
    const n = rowAt(st.root, parent)[step.i], sl = slotsOf(n), cur = sl.indexOf(step.slot);
    if (cur > 0) return { ...base, caret: { path: [...parent, { i: step.i, slot: sl[cur - 1] }], index: n.s![sl[cur - 1]].length } };
    return { ...base, caret: { path: parent, index: step.i } };
  }
  if (dir === 'right') {
    if (index < row.length) {
      const n = row[index], sl = slotsOf(n);
      if (sl.length) return { ...base, caret: { path: [...path, { i: index, slot: sl[0] }], index: 0 } };
      return { ...base, caret: { path, index: index + 1 } };
    }
    if (!path.length) return base;
    const step = path[path.length - 1], parent = path.slice(0, -1);
    const n = rowAt(st.root, parent)[step.i], sl = slotsOf(n), cur = sl.indexOf(step.slot);
    if (cur >= 0 && cur < sl.length - 1) return { ...base, caret: { path: [...parent, { i: step.i, slot: sl[cur + 1] }], index: 0 } };
    return { ...base, caret: { path: parent, index: step.i + 1 } };
  }
  // up / down: the neighbouring slot of the nearest construct that has one
  const d: -1 | 1 = dir === 'up' ? -1 : 1;
  for (let k = path.length; k > 0; k--) {
    const here = path.slice(0, k), step = here[k - 1];
    const n = nodeAt(st.root, here);
    if (!n) continue;
    let target: string | undefined;
    if (n.t === 'matrix') {
      const [r, c] = step.slot.split(',').map(Number);
      const key = `${r + d},${c}`;
      if (n.s && key in n.s) target = key;
    } else target = CONSTRUCTS.get(n.t)?.vertical?.(n, step.slot, d);
    if (target && n.s?.[target]) {
      const x = k === path.length ? index : 0;
      return { ...base, caret: { path: [...here.slice(0, -1), { i: step.i, slot: target }], index: Math.min(x, n.s[target].length) } };
    }
  }
  return base;
}

// ---- deletion -------------------------------------------------------------------------------------------------------------------
export function backspace(st: EState): EState {
  if (sel(st)) return removeSelection(st);
  const { path, index } = st.caret;
  const row = rowAt(st.root, path);
  if (index > 0) {
    const n = row[index - 1];
    if (isAtom(n)) {
      if (n.t === 'num' && (n.v ?? '').length > 1) return withRow(st, [...row.slice(0, index - 1), { ...n, v: n.v!.slice(0, -1) }, ...row.slice(index)], index);
      return withRow(st, [...row.slice(0, index - 1), ...row.slice(index)], index - 1);
    }
    if (isBlank(n)) return withRow(st, [...row.slice(0, index - 1), ...row.slice(index)], index - 1);
    return move(st, 'left');
  }
  if (!path.length) return st;
  const step = path[path.length - 1], parentPath = path.slice(0, -1);
  const parent = rowAt(st.root, parentPath), n = parent[step.i];
  if (isBlank(n)) return { root: setRowAt(st.root, parentPath, [...parent.slice(0, step.i), ...parent.slice(step.i + 1)]), caret: { path: parentPath, index: step.i }, anchor: null };
  return move(st, 'left');
}
export function deleteForward(st: EState): EState {
  if (sel(st)) return removeSelection(st);
  const { path, index } = st.caret;
  const row = rowAt(st.root, path);
  if (index < row.length) {
    const n = row[index];
    if (isAtom(n) || isBlank(n)) return withRow(st, [...row.slice(0, index), ...row.slice(index + 1)], index);
    return move(st, 'right');
  }
  if (!path.length) return st;
  const step = path[path.length - 1], parentPath = path.slice(0, -1);
  const parent = rowAt(st.root, parentPath), n = parent[step.i];
  if (isBlank(n)) return { root: setRowAt(st.root, parentPath, [...parent.slice(0, step.i), ...parent.slice(step.i + 1)]), caret: { path: parentPath, index: step.i }, anchor: null };
  return move(st, 'right');
}
export const selectAll = (st: EState): EState => ({ root: st.root, caret: { path: [], index: st.root.length }, anchor: 0 });
export const clearAll = (): EState => initialState([]);
/** Puts the caret at a stop found by the view (mouse click), optionally extending a selection inside the same row. */
export function placeCaret(st: EState, path: PathStep[], index: number, extend = false): EState {
  const same = JSON.stringify(path) === JSON.stringify(st.caret.path);
  return { root: st.root, caret: { path, index }, anchor: extend && same ? (st.anchor ?? st.caret.index) : null };
}

// ---- matrices -------------------------------------------------------------------------------------------------------------------
/** Adds or removes rows / columns of the matrix the caret is in. */
export function resizeMatrix(st: EState, dr: number, dc: number): EState {
  for (let k = st.caret.path.length; k > 0; k--) {
    const here = st.caret.path.slice(0, k), n = nodeAt(st.root, here);
    if (n?.t !== 'matrix') continue;
    const R = Math.max(1, Number(n.a!.r) + dr), C = Math.max(1, Number(n.a!.c) + dc);
    const cells: Row[] = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) cells.push(n.s![`${r},${c}`] ?? []);
    const parentPath = here.slice(0, -1), parent = rowAt(st.root, parentPath), at = here[k - 1].i;
    const next = [...parent.slice(0, at), matrix(R, C, cells, String(n.a!.d)), ...parent.slice(at + 1)];
    const cur = here[k - 1].slot.split(',').map(Number);
    const slot = `${Math.min(cur[0], R - 1)},${Math.min(cur[1], C - 1)}`;
    return { root: setRowAt(st.root, parentPath, next), caret: { path: [...parentPath, { i: at, slot }], index: 0 }, anchor: null };
  }
  return st;
}

// ---- templates (what the keyboard buttons insert) -------------------------------------------------------------------------------------
const bigAt = (k: BigKind) => (st: EState) => insertNode(st, big(k));
/** Bold on or off for the selected nodes (or, with no selection, the node just before the caret): all of them are made bold unless every one already is. */
export function toggleBold(st: EState): EState {
  const row = rowAt(st.root, st.caret.path), r = sel(st);
  const [from, to] = r ?? [Math.max(0, st.caret.index - 1), st.caret.index];
  const picked = row.slice(from, to);
  if (!picked.length) return st;
  const on = !picked.every(isBoldNode);
  return withRow(st, [...row.slice(0, from), ...picked.map((n) => setBold(n, on)), ...row.slice(to)], st.caret.index);
}
export const TEMPLATES: Record<string, (st: EState) => EState> = {
  bold: toggleBold,
  frac: insertFraction, pow: (s) => insertScript(s, 'pow'), sub: (s) => insertScript(s, 'sub'),
  square: (s) => { const t = insertScript(s, 'pow'); return typeChar(t, '2'); },
  bar: (s) => insertNode(s, over('bar')), vec: (s) => insertNode(s, over('vec')),
  sqrt: (s) => insertNode(s, root([])), nroot: (s) => insertNode(s, root([], [])),
  paren: (s) => insertNode(s, group([])), bracket: (s) => insertNode(s, group([], '[', ']')), brace: (s) => insertNode(s, group([], '{', '}')),
  abs: (s) => insertNode(s, group([], '|', '|')), norm: (s) => insertNode(s, group([], '‖', '‖')),
  sum: bigAt('sum'), prod: bigAt('prod'), int: bigAt('int'), iint: bigAt('iint'), iiint: bigAt('iiint'), oint: bigAt('oint'),
  lim: (s) => insertNode(s, lim([], [], [])),
  deriv: (s) => insertNode(s, deriv('d')), partial: (s) => insertNode(s, deriv('∂')),
  matrix2: (s) => insertNode(s, matrix(2, 2)), matrix3: (s) => insertNode(s, matrix(3, 3)), vector2: (s) => insertNode(s, matrix(2, 1)), vector3: (s) => insertNode(s, matrix(3, 1)),
  det2: (s) => insertNode(s, matrix(2, 2, undefined, '|')), cases2: (s) => insertNode(s, cases(2)),
  addRow: (s) => resizeMatrix(s, 1, 0), addCol: (s) => resizeMatrix(s, 0, 1), delRow: (s) => resizeMatrix(s, -1, 0), delCol: (s) => resizeMatrix(s, 0, -1),
  left: (s) => move(s, 'left'), right: (s) => move(s, 'right'), up: (s) => move(s, 'up'), down: (s) => move(s, 'down'),
  backspace, delete: deleteForward, clear: clearAll, selectAll,
};
/** Runs a keyboard token: a template id, `fn:sin`, `const:π`, `op:≤`, `id:α`, or a literal character. */
export function runToken(st: EState, token: string): EState {
  if (token in TEMPLATES) return TEMPLATES[token](st);
  const [kind, ...rest] = token.split(':');
  const v = rest.join(':');
  if (kind === 'fn') return insertFunction(st, v);
  if (kind === 'const') return insertAtom(st, cst(v));
  if (kind === 'op') return insertAtom(st, op(v));
  if (kind === 'id') return insertAtom(st, id(v));
  if (kind === 'unit') return insertAtom(st, unit(v));
  if (kind === 'char') return typeChar(st, v);
  return typeChar(st, token);
}
export const GREEK_GLYPHS = Object.values(GREEK_NAMES);

// ---- controller (history) ---------------------------------------------------------------------------------------------------------
/** How an editor treats what is typed. `normalize` tidies the expression after every change (the caret follows); `unitLetters` makes letters plain letters
 *  that `normalize` can gather into units, and ignores the space bar (the gap between an amount and its unit is drawn, not typed). */
export interface EditorOptions { normalize?: (s: EState) => EState; unitLetters?: boolean }

export class NesEditor {
  state: EState;
  private undos: EState[] = [];
  private redos: EState[] = [];
  private subs = new Set<() => void>();
  private opts: EditorOptions;
  constructor(root: Row = [], opts: EditorOptions = {}) { this.state = initialState(root); this.opts = opts; }
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  getState = () => this.state;
  private emit() { this.subs.forEach((f) => f()); }
  /** Applies a transition and records it for undo when the expression changed. */
  apply(f: (s: EState) => EState) {
    const prev = this.state;
    let next = f(prev);
    if (next === prev) return;
    if (this.opts.normalize && next.root !== prev.root) next = this.opts.normalize(next);
    if (next.root !== prev.root) { this.undos.push(prev); if (this.undos.length > 500) this.undos.shift(); this.redos = []; }
    this.state = next; this.emit();
  }
  token(t: string) { this.apply((s) => runToken(s, t)); }
  undo() { const p = this.undos.pop(); if (p) { this.redos.push(this.state); this.state = p; this.emit(); } }
  redo() { const n = this.redos.pop(); if (n) { this.undos.push(this.state); this.state = n; this.emit(); } }
  canUndo = () => this.undos.length > 0;
  canRedo = () => this.redos.length > 0;
  /** Replaces the expression from outside (a loaded workspace, an undo of the whole app); keeps the caret at the end. */
  setRoot(root: Row) { this.state = initialState(root); this.undos = []; this.redos = []; this.emit(); }
  /** Keyboard handling shared by every NES editor. Returns true when the key was used. */
  key(e: { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): boolean {
    const mod = !!(e.ctrlKey || e.metaKey);
    if (mod) {
      const k = e.key.toLowerCase();
      if (k === 'z') { if (e.shiftKey) this.redo(); else this.undo(); return true; }
      if (k === 'y') { this.redo(); return true; }
      if (k === 'a') { this.apply(selectAll); return true; }
      return false;
    }
    if (e.altKey) return false;
    const nav: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end' };
    if (nav[e.key]) { this.apply((s) => move(s, nav[e.key], !!e.shiftKey)); return true; }
    if (e.key === 'Backspace') { this.apply(backspace); return true; }
    if (e.key === 'Delete') { this.apply(deleteForward); return true; }
    if (e.key === 'Escape') { this.apply((s) => ({ ...s, anchor: null })); return false; }
    if (this.opts.unitLetters) {
      if (e.key === ' ') return true;
      if (/^\p{L}$/u.test(e.key)) { this.apply((s) => typeLetter(s, e.key)); return true; }
    }
    if (e.key.length === 1) { this.apply((s) => typeChar(s, e.key)); return true; }
    return false;
  }
}
