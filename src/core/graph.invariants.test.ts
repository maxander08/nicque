// QA: structural invariants of the graph for EVERY registered module type.
import { describe, expect, it } from 'vitest';
import { addNode, checkConnection, connect, duplicateNodes, moveNodes, removeNodes, sanitizeGraph } from './graph';
import { MODULES, getDef, portList } from './registry';
import type { Graph } from './types';

const empty = (): Graph => ({ nodes: {}, edges: {} });
const dangling = (g: Graph) => Object.values(g.edges).filter((e) => !g.nodes[e.from] || !g.nodes[e.to]);

describe('every module type', () => {
  it('can be added, moved and removed without leaving a trace', () => {
    for (const m of MODULES) {
      const a = addNode(empty(), m.type, 40, 40);
      expect(a.graph.nodes[a.id].type).toBe(m.type);
      const mv = moveNodes(a.graph, { [a.id]: { x: 80, y: 120 } });
      expect([mv.nodes[a.id].x, mv.nodes[a.id].y]).toEqual([80, 120]);
      expect(removeNodes(mv, [a.id])).toEqual(empty());
    }
  });

  it('survives a sanitize round-trip with unchanged position and params', () => {
    for (const m of MODULES) {
      const a = addNode(empty(), m.type, 48, 72);
      const { graph, problems } = sanitizeGraph(JSON.parse(JSON.stringify(a.graph)), {});
      expect(problems, m.type).toEqual([]);
      expect(graph.nodes[a.id].params, m.type).toEqual(a.graph.nodes[a.id].params);
      expect([graph.nodes[a.id].x, graph.nodes[a.id].y]).toEqual([a.graph.nodes[a.id].x, a.graph.nodes[a.id].y]);
    }
  });

  it('wiring a Constant into any input agrees with checkConnection, never dangles, and is replaced (not duplicated) by a second driver', () => {
    for (const m of MODULES) {
      const def = getDef(m.type)!;
      for (const pin of portList(def, 'in')) {
        let g = addNode(empty(), 'constant', 0, 0, {}, undefined, 'src').graph;
        g = addNode(g, 'constant', 0, 100, {}, undefined, 'src2').graph;
        g = addNode(g, m.type, 300, 0, {}, undefined, 'dst').graph;
        const chk = checkConnection(g, 'src', 'out', 'dst', pin.id);
        const r = connect(g, 'src', 'out', 'dst', pin.id);
        if (!chk.ok) {
          expect(r.error, `${m.type}.${pin.id}`).toBeTruthy();
          expect(r.graph).toBe(g); // rejected connections leave the graph untouched
          continue;
        }
        expect(r.error, `${m.type}.${pin.id}`).toBeUndefined();
        expect(Object.keys(r.graph.edges)).toHaveLength(1);
        // a second driver replaces the first: an input has exactly one source
        const r2 = connect(r.graph, 'src2', 'out', 'dst', pin.id);
        expect(Object.values(r2.graph.edges).filter((e) => e.to === 'dst' && e.toPort === pin.id)).toHaveLength(1);
        // the same wire twice is rejected
        expect(connect(r2.graph, 'src2', 'out', 'dst', pin.id).error).toBeTruthy();
        // duplicating both ends re-wires the copies, not the originals
        const d = duplicateNodes(r.graph, ['src', 'dst']);
        expect(Object.keys(d.graph.edges)).toHaveLength(2);
        expect(dangling(d.graph)).toEqual([]);
        // deleting either end removes the wire
        expect(removeNodes(r.graph, ['dst']).edges).toEqual({});
        expect(dangling(removeNodes(r.graph, ['src']))).toEqual([]);
        // the wire survives sanitize (save → load)
        expect(Object.keys(sanitizeGraph(JSON.parse(JSON.stringify(r.graph)), {}).graph.edges), `${m.type}.${pin.id}`).toHaveLength(1);
      }
    }
  }, 120_000);
});
