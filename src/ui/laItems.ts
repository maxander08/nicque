// Shared by the Linear Algebra Engine's inspector section and the + / − buttons on the module: one way to add a matrix or a vector,
// one way to write the list back into the module's settings.
import type { Row } from '../nes/model';
import { defaultItem, itemName, writeItem, type Item } from '../core/linalgop';
import { useStore } from '../state/store';

/** The list with one more matrix or vector, named and sized the way the inspector's “Add” buttons do. */
export function withNewItem(items: Item[], vec: boolean): Item[] {
  const name = itemName(items.length + 1, vec, items.map((i) => i.name));
  const cells: Row[] = ['1', '0', '0', '1'].map((s) => [{ t: 'num', v: s }]);
  return [...items, vec ? { name, rows: 2, cols: 1, vec: true, cells: [[], []] } : { ...defaultItem(3), name, rows: 2, cols: 2, cells }];
}

/** Index of the last matrix (vec = false) or the last vector (vec = true), or -1. */
export function lastOfKind(items: Item[], vec: boolean): number {
  for (let k = items.length - 1; k >= 0; k--) if (!!items[k].vec === vec) return k;
  return -1;
}

/** Writes the whole list back as the module's settings (the count and one setting per item). */
export function commitItems(nodeId: string, next: Item[]): void {
  const patch: Record<string, unknown> = { mn: next.length };
  next.forEach((it, k) => { patch[`m${k + 1}`] = writeItem(it); });
  useStore.getState().setNodeParams(nodeId, patch, 'mn');
}
