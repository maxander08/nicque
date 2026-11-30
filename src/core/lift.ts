import type { ModuleDef, PortDef, PortType } from './types';

export const MAX_LANES = 10000;
export const MAX_DEPTH = 8;

const SCALAR_TYPES: ReadonlySet<PortType> = new Set<PortType>(['num', 'bool', 'text', 'image']);

export const isList = (v: unknown): v is unknown[] => Array.isArray(v);

export const liftable = (def: ModuleDef): boolean => !def.delaying;

export const isOperand = (def: ModuleDef, port: PortDef): boolean => SCALAR_TYPES.has(port.type) || !!def.operands?.includes(port.id);

export const liftsPort = (def: ModuleDef, port: PortDef, value: unknown): boolean => isList(value) && liftable(def) && isOperand(def, port);

export function deepSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (isList(a) && isList(b)) return a.length === b.length && a.every((x, i) => deepSame(x, b[i]));
  return false;
}

export function laneCount(lengths: number[]): { n: number; mismatch: boolean } {
  const fixed = lengths.filter((l) => l !== 1);
  if (fixed.length === 0) return { n: 1, mismatch: false };
  const n = Math.min(...fixed);
  return { n, mismatch: fixed.some((l) => l !== n) };
}

export interface LaneLeaf {
  kind: 'leaf';
  out: Record<string, { v: unknown; s: number; ev: boolean }>;
}
export interface LaneBranch {
  kind: 'branch';
  kids: LaneTree[];
}
export type LaneTree = LaneLeaf | LaneBranch;

export function treeValue(t: LaneTree, port: string): { v: unknown; s: number; ev: boolean } | undefined {
  if (t.kind === 'leaf') return t.out[port];
  const items = t.kids.map((k) => treeValue(k, port));
  if (items.every((x) => x === undefined) && t.kids.length > 0) return undefined;
  let s = 0, ev = false;
  for (const x of items) if (x) { if (x.s > s) s = x.s; if (x.ev) ev = true; }
  return { v: items.map((x) => (x ? x.v : null)), s: s || 1, ev };
}
