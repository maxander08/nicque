// Live size of a module while it grows into (or shrinks back from) its square shape.
// The module's own element is tweened by NodeView; the canvas reads the same numbers here so that the wires and the pins
// follow the edge of the module frame by frame instead of jumping to the final size.
const live = new Map<string, { w: number; h: number }>();
const subs = new Set<() => void>();

export const shapeLive = (id: string) => live.get(id);
export const setShapeLive = (id: string, dims: { w: number; h: number } | null) => {
  if (dims) live.set(id, dims); else live.delete(id);
  subs.forEach((f) => f());
};
export const subscribeShape = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
