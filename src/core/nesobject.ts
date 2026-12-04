// NES objects: what travels on a pin of type `nes`. An object is a list of NES expressions (`nes`) with their plain-text form (`exprs`)
// and, for a graph, a plot window. A matrix or a vector is an expression made of one `matrix` node; a vector is the column matrix
// flagged `k: 'vec'`, so a vector, a matrix and a plain list of numbers stay three different things.
import { fromPlain, toPlain } from '../nes/convert';
import { matrix, walk, type Node, type Row } from '../nes/model';
import { isDec, toPlain as decPlain } from './decimal';
import { exactOfRow, floatOfRow } from './linearalgebra';
import { parseMatrix, parseVector, toMatrix, toVector, transpose, unitVector, type Cell, type Mat, type Vec } from './linalg';
import type { EquationData } from './equation';

export const nesObject = (rows: Row[], exprs: string[] = []): EquationData => ({
  kind: 'nes' as const, exprs, nes: rows, xMin: -10, xMax: 10, yMin: -1, yMax: 1, yAuto: true, samples: 200, t: 0,
});

export const isNesObject = (v: unknown): v is EquationData => !!v && typeof v === 'object' && ['nes', 'equation'].includes(String((v as { kind?: unknown }).kind)) && Array.isArray((v as { exprs?: unknown }).exprs);

const cellText = (x: Cell): string => (typeof x === 'number' ? (String(x).includes('e') ? x.toFixed(12).replace(/\.?0+$/, '') : String(x)) : isDec(x) ? decPlain(x) : String(x));
const cellRow = (x: Cell): Row => fromPlain(cellText(x)).row;

export function matrixObject(m: Mat): EquationData {
  const R = m.length, C = R ? m[0].length : 0;
  const text = `[${m.map((r) => `[${r.map(cellText).join(', ')}]`).join(', ')}]`;
  return nesObject([[matrix(R, C, m.flat().map(cellRow))]], [text]);
}
export function vectorObject(v: Vec): EquationData {
  const node = matrix(v.length, 1, v.map(cellRow));
  node.a = { ...node.a, k: 'vec' };
  return nesObject([[node]], [`[${v.map(cellText).join(', ')}]`]);
}

export const isVecNode = (n: Node | undefined) => n?.t === 'matrix' && n.a?.k === 'vec';
/** Matrices, vectors and anything else that has to be drawn rather than graphed. */
export function isObjectRow(row: Row): boolean { let hit = false; walk(row, (n) => { if (n.t === 'matrix' || n.t === 'over' || n.t === 'cases') hit = true; }); return hit; }

export interface Grid { rows: number; cols: number; cells: Row[]; vec: boolean }
/** The grid of an object that is one matrix or vector, or null. */
export function gridOf(v: unknown): Grid | null {
  if (!isNesObject(v) || !v.nes || v.nes.length !== 1 || v.nes[0].length !== 1) return null;
  const n = v.nes[0][0];
  if (n.t !== 'matrix') return null;
  const rows = Math.max(1, Number(n.a?.r ?? 1)), cols = Math.max(1, Number(n.a?.c ?? 1));
  const cells: Row[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push(n.s?.[`${r},${c}`] ?? []);
  return { rows, cols, cells, vec: isVecNode(n) };
}
/** One entry as a number written out (exact when it is a whole number), or null when it is not a number. */
export function numberText(row: Row): string | null {
  if (!row.length) return '0';
  if (row.length === 1 && row[0].t === 'num') return row[0].v ?? null;
  if (row.length === 2 && row[0].t === 'op' && (row[0].v === '−' || row[0].v === '-') && row[1].t === 'num') return `-${row[1].v}`;
  try { const q = exactOfRow(row); if (q && q.d === 1n) return String(q.n); } catch { /* fall through to doubles */ }
  try { return String(floatOfRow(row)); } catch { return null; }
}
/** The list form of a matrix (rows of numbers) or a vector (numbers): what the Base Data lists hold. Other objects have none. */
export function listOf(v: unknown): unknown[] | null {
  const g = gridOf(v);
  if (!g) return null;
  const nums = g.cells.map(numberText);
  if (nums.some((x) => x === null)) return null;
  const at = (r: number, c: number) => nums[r * g.cols + c] as string;
  if (g.vec) return Array.from({ length: g.rows }, (_, r) => at(r, 0));
  return Array.from({ length: g.rows }, (_, r) => Array.from({ length: g.cols }, (_, c) => at(r, c)));
}
/** A list read as an object: rows of numbers are a matrix, a flat list of numbers a vector. */
export function fromList(v: unknown): EquationData | undefined {
  if (!Array.isArray(v) || !v.length) return undefined;
  if (v.every((x) => Array.isArray(x))) { const m = toMatrix(v); return m.ok ? matrixObject(m.value) : undefined; }
  const x = toVector(v);
  return x.ok ? vectorObject(x.value) : undefined;
}

/** The plain text of each expression: a matrix or vector as [[1, 2], [3, 4]] / [1, 2], anything else in the canonical text form. */
export function objectText(rows: Row[]): string[] {
  return rows.map((r) => { const l = listOf(nesObject([r])); return l ? JSON.stringify(l).replace(/"/g, '').replace(/,/g, ', ') : toPlain(r); });
}
/** The matrix or vector a Base Data node holds, read from its settings (before it has run, or when nothing is connected). */
export function baseDataObject(type: 'matrix' | 'vector', p: Record<string, unknown>): EquationData | null {
  if (type === 'matrix') { const r = parseMatrix(String(p.values ?? '')); return r.ok && r.value.length ? matrixObject(p.transpose ? transpose(r.value) : r.value) : null; }
  const r = parseVector(String(p.items ?? ''));
  return r.ok && r.value.length ? vectorObject(p.normalize ? unitVector(r.value) : r.value) : null;
}
