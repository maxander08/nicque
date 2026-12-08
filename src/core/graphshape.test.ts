// The square-shape toggle of the 2D and 3D graph nodes: the same square as the Calculus Engine's, restored exactly, and saved with the project.
import { describe, expect, it } from 'vitest';
import { addNode, emptyGraph } from './graph';
import { getDef, isSquare, nodeDims, nodeSize, squareSize } from './registry';
import { newProject, parseProjectJSON, serializeProject } from './project';
import { ENGINE_DIM, ENGINE_SQUARE } from './modules/engines';

const calc = getDef('engine-calculus')!;
// The default shape is the square size grown to hold the setting pins on the node's left edge (placeSettingPins):
// 10 default pins on graph2d ((10+1)×24 → 264 px), 6 on graph3d (168 px). This is the size the nodes were already deployed at.
const DEFAULT: Record<string, { w: number; h: number }> = { graph2d: { w: 144, h: 264 }, graph3d: { w: 144, h: 168 } };
for (const type of ['graph2d', 'graph3d']) {
  describe(`${type} shape toggle`, () => {
    const def = getDef(type)!;
    it('is squarable, keeps its default size, and the square is the Calculus Engine square', () => {
      expect(def.squarable).toBe(true);
      expect(nodeSize(def)).toEqual(DEFAULT[type]);               // default shape and dimensions unchanged (pins included)
      expect(squareSize(def)).toEqual(squareSize(calc));           // exactly the Calculus Engine's square (its own shape button)
      expect(squareSize(def)).toEqual(ENGINE_SQUARE);
      expect(ENGINE_SQUARE.w).toBe(ENGINE_SQUARE.h);               // equal outer width and height
      expect(ENGINE_SQUARE.w).toBe(Math.max(ENGINE_DIM.w, ENGINE_DIM.h));
    });
    it('toggles original → square → original → square without drift', () => {
      const g = addNode(emptyGraph(), type, 0, 0).graph;
      let n = Object.values(g.nodes)[0]!;
      const sizes: { w: number; h: number }[] = [];
      for (let i = 0; i < 6; i++) {
        sizes.push(nodeDims(n, def));
        n = isSquare(n, def) ? (({ sq: _s, ...r }) => r)(n as typeof n & { sq?: boolean }) as typeof n : { ...n, sq: true } as typeof n;
      }
      expect(sizes[0]).toEqual(DEFAULT[type]);
      expect(sizes[1]).toEqual(ENGINE_SQUARE);
      expect(sizes[2]).toEqual(DEFAULT[type]);
      expect(sizes[4]).toEqual(DEFAULT[type]);
      expect(sizes[5]).toEqual(ENGINE_SQUARE);
    });
    it('is saved with the workspace and restored, and the default shape stores nothing', () => {
      let g = addNode(emptyGraph(), type, 12, 24, {}, undefined, 'g').graph;
      const plain = serializeProject({ ...newProject('t'), graph: g });
      expect(parseProjectJSON(plain).project!.graph.nodes.g!.sq).toBeUndefined();
      g = { ...g, nodes: { ...g.nodes, g: { ...g.nodes.g!, sq: true } } };
      const back = parseProjectJSON(serializeProject({ ...newProject('t'), graph: g })).project!;
      expect(back.graph.nodes.g!.sq).toBe(true);
      expect(nodeDims(back.graph.nodes.g, def)).toEqual(ENGINE_SQUARE);
    });
  });
}
